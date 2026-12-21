import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { GitCli, isGitCommandCancelledError } from '../../src/git/cli';
import { loadCommitDetails, loadFileDiff } from '../../src/git/details';
import { loadCommitLog } from '../../src/git/log';
import { GitOperations } from '../../src/git/operations';
import { loadRefsSnapshot } from '../../src/git/refs';
import { loadShelves, loadWorkingTreeStatus } from '../../src/git/status';
import { DEFAULT_LOG_FILTER } from '../../src/protocol/messages';
import { buildBranchTree } from '../../webview/src/utils/branchTree';

describe('Edge Cases: Empty Repo, Detached HEAD, Binary Diff, Single-Hunk Revert, Remote Branch Ops', () => {
  let tmpDir: string;
  const cli = new GitCli();
  const ops = new GitOperations(cli);

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'idea-git-edge-'));
  });

  after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('gracefully handles an empty Git repository with zero commits', async () => {
    const emptyRepo = path.join(tmpDir, 'empty');
    await fs.mkdir(emptyRepo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: emptyRepo });

    const snap = await loadRefsSnapshot(cli, 'empty', emptyRepo, [], []);
    assert.equal(snap.repo.headHash, '');
    assert.equal(snap.branches.length, 0);

    const log = await loadCommitLog(cli, emptyRepo, DEFAULT_LOG_FILTER, 100, {
      headHash: '',
      remoteNames: new Set(),
      locale: 'zh-CN',
    });
    assert.equal(log.rows.length, 0);
    assert.equal(log.hasMore, false);
  });

  it('handles detached HEAD, binary diff detection, and single-hunk working tree revert', async () => {
    const repo = path.join(tmpDir, 'work');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Edge Tester'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'edge@test.com'], { cwd: repo });

    const initialLines = Array.from({ length: 14 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
    await fs.writeFile(path.join(repo, 'multi.ts'), initialLines, 'utf8');
    await fs.writeFile(path.join(repo, 'img.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init binary and multi'], { cwd: repo });

    const snap1 = await loadRefsSnapshot(cli, 'w', repo, [], []);
    const c1 = snap1.repo.headHash;

    // Modify two separate hunks in multi.ts
    const modifiedLines = initialLines
      .replace('line 2', 'line 2 MODIFIED')
      .replace('line 13', 'line 13 MODIFIED');
    await fs.writeFile(path.join(repo, 'multi.ts'), modifiedLines, 'utf8');

    const diffBefore = await loadFileDiff(
      cli,
      repo,
      { kind: 'working', repoId: 'w', staged: false },
      { path: 'multi.ts', status: 'M' }
    );
    assert.equal(diffBefore.hunks.length, 2);

    // Revert ONLY the first hunk!
    await ops.applyWorkingHunkAction(repo, 'multi.ts', diffBefore.hunks[0], 'revert', false);
    const afterText = await fs.readFile(path.join(repo, 'multi.ts'), 'utf8');
    assert.ok(afterText.includes('line 2\n'));
    assert.ok(afterText.includes('line 13 MODIFIED'));

    // Check binary diff detection
    const details = await loadCommitDetails(cli, repo, [c1], new Set());
    const binFile = details!.files.find((f) => f.path === 'img.bin')!;
    const binDiff = await loadFileDiff(
      cli,
      repo,
      { kind: 'commit', repoId: 'w', hashes: [c1] },
      binFile
    );
    assert.equal(binDiff.isBinary, true);

    // Check detached HEAD
    await ops.rollbackFiles(repo, ['multi.ts']);
    await ops.checkoutRevision(repo, c1);
    const detachedSnap = await loadRefsSnapshot(cli, 'w', repo, [], []);
    assert.equal(detachedSnap.repo.isDetached, true);
  });

  it('creates branch from remote with --no-track and cleanly deletes remote branch + prunes ref', async () => {
    const bareRemote = path.join(tmpDir, 'remote.git');
    const localRepo = path.join(tmpDir, 'local-remote-test');
    await cli.exec(['init', '--bare', '-b', 'main', bareRemote], { cwd: tmpDir });
    await cli.exec(['clone', bareRemote, localRepo], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'Remote Tester'], { cwd: localRepo });
    await cli.exec(['config', 'user.email', 'remote@test.com'], { cwd: localRepo });

    await fs.writeFile(path.join(localRepo, 'a.txt'), 'hello\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: localRepo });
    await cli.exec(['commit', '-m', 'init'], { cwd: localRepo });
    await cli.exec(['branch', '-M', 'main'], { cwd: localRepo });
    await ops.push(localRepo, { remoteName: 'origin', localBranch: 'main', setUpstream: true });

    // Create & push a remote feature branch
    await ops.createBranch(localRepo, { name: 'feature/demo', baseRef: 'main', checkout: true });
    await ops.push(localRepo, { remoteName: 'origin', localBranch: 'feature/demo', setUpstream: true });
    await ops.checkoutBranch(localRepo, 'main', 'local');

    // Create a new local branch from origin/feature/demo -> must NOT track origin/feature/demo!
    await ops.createBranch(localRepo, {
      name: 'my-local-copy',
      baseRef: 'origin/feature/demo',
      checkout: true,
      fromRemote: true,
    });
    const upstreamCheck = await cli.exec(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', 'my-local-copy@{u}'],
      { cwd: localRepo, silent: true, allowNonZero: true }
    );
    assert.notEqual(upstreamCheck.exitCode, 0);

    // Delete remote branch and verify local tracking ref is also gone
    await ops.deleteBranch(localRepo, 'origin/feature/demo', 'remote');
    assert.equal(await ops.hasRemoteTrackingBranch(localRepo, 'origin/feature/demo'), false);
  });

  it('returns deduplicated first-parent changed files on merge commits modifying the same file on both sides', async () => {
    const repo = path.join(tmpDir, 'merge-dedup');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Merge Tester'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'merge@test.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'shared.go'), 'line1\nline2\nline3\nline4\nline5\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'base'], { cwd: repo });

    await cli.exec(['checkout', '-b', 'feat'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.go'), 'line1\nline2\nline3\nline4\nline5-feat\n', 'utf8');
    await fs.writeFile(path.join(repo, 'only-feat.go'), 'package feat\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'feat change'], { cwd: repo });

    await cli.exec(['checkout', 'main'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.go'), 'line1-main\nline2\nline3\nline4\nline5\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'main change'], { cwd: repo });

    await cli.exec(['merge', '--no-ff', 'feat', '-m', 'Merge feat into main'], { cwd: repo });
    const mergeSnap = await loadRefsSnapshot(cli, 'm', repo, [], []);
    const details = await loadCommitDetails(cli, repo, [mergeSnap.repo.headHash], new Set());
    assert.ok(details);

    const paths = details.files.map((f) => f.path);
    const uniquePaths = new Set(paths);
    assert.equal(paths.length, uniquePaths.size, `duplicate file paths in merge commit: ${paths.join(', ')}`);
    assert.ok(uniquePaths.has('shared.go'));
    assert.ok(uniquePaths.has('only-feat.go'));
  });

  it('supports both merge pull (--no-rebase) and rebase pull (--rebase) explicitly', async () => {
    const bare = path.join(tmpDir, 'pull-remote.git');
    const cloneA = path.join(tmpDir, 'pull-a');
    const cloneB = path.join(tmpDir, 'pull-b');
    await cli.exec(['init', '--bare', '-b', 'main', bare], { cwd: tmpDir });
    await cli.exec(['clone', bare, cloneA], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'A'], { cwd: cloneA });
    await cli.exec(['config', 'user.email', 'a@test.com'], { cwd: cloneA });
    await fs.writeFile(path.join(cloneA, 'base.txt'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'init'], { cwd: cloneA });
    await cli.exec(['branch', '-M', 'main'], { cwd: cloneA });
    await cli.exec(['push', '-u', 'origin', 'main'], { cwd: cloneA });

    await cli.exec(['clone', bare, cloneB], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'B'], { cwd: cloneB });
    await cli.exec(['config', 'user.email', 'b@test.com'], { cwd: cloneB });

    // Diverge: A pushes remote-1, B commits local-1
    await fs.writeFile(path.join(cloneA, 'remote1.txt'), 'r1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'remote-1'], { cwd: cloneA });
    await cli.exec(['push'], { cwd: cloneA });

    await fs.writeFile(path.join(cloneB, 'local1.txt'), 'l1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneB });
    await cli.exec(['commit', '-m', 'local-1'], { cwd: cloneB });

    // 1. Rebase pull with dirty unstaged changes -> autostashes, rebases linearly, and restores dirty changes
    await fs.writeFile(path.join(cloneB, 'base.txt'), 'v1\ndirty-unstaged-edit\n', 'utf8');
    await ops.pull(cloneB, true);
    const afterRebase = await loadCommitLog(
      cli,
      cloneB,
      { ...DEFAULT_LOG_FILTER, branchPreset: 'head' },
      5,
      { headHash: '', remoteNames: new Set(['origin']), locale: 'zh-CN' }
    );
    assert.equal(afterRebase.rows[0].subject, 'local-1');
    assert.equal(afterRebase.rows[0].parents.length, 1);
    assert.equal(await fs.readFile(path.join(cloneB, 'base.txt'), 'utf8'), 'v1\ndirty-unstaged-edit\n');
    await cli.exec(['checkout', '--', 'base.txt'], { cwd: cloneB });
    await cli.exec(['push'], { cwd: cloneB });

    // 2. Diverge again and run Merge pull with dirty unstaged changes -> autostashes, merges, and restores
    await cli.exec(['pull', '--rebase'], { cwd: cloneA });
    await fs.writeFile(path.join(cloneA, 'remote2.txt'), 'r2\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'remote-2'], { cwd: cloneA });
    await cli.exec(['push'], { cwd: cloneA });

    await fs.writeFile(path.join(cloneB, 'local2.txt'), 'l2\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneB });
    await cli.exec(['commit', '-m', 'local-2'], { cwd: cloneB });
    await fs.writeFile(path.join(cloneB, 'base.txt'), 'v1\ndirty-for-merge\n', 'utf8');

    await ops.pull(cloneB, false);
    const afterMerge = await loadCommitLog(
      cli,
      cloneB,
      { ...DEFAULT_LOG_FILTER, branchPreset: 'head' },
      5,
      { headHash: '', remoteNames: new Set(['origin']), locale: 'zh-CN' }
    );
    assert.equal(afterMerge.rows[0].parents.length, 2);
    assert.equal(await fs.readFile(path.join(cloneB, 'base.txt'), 'utf8'), 'v1\ndirty-for-merge\n');
  });

  it('updates a non-current local branch without switching HEAD or touching dirty working tree', async () => {
    const bare = path.join(tmpDir, 'upd-bare.git');
    const cloneA = path.join(tmpDir, 'upd-a');
    const cloneB = path.join(tmpDir, 'upd-b');

    await cli.exec(['init', '--bare', '-b', 'main', bare], { cwd: tmpDir });
    await cli.exec(['clone', bare, cloneA], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'A'], { cwd: cloneA });
    await cli.exec(['config', 'user.email', 'a@test.com'], { cwd: cloneA });
    await fs.writeFile(path.join(cloneA, 'app.txt'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'init'], { cwd: cloneA });
    await cli.exec(['branch', '-M', 'main'], { cwd: cloneA });
    await cli.exec(['push', '-u', 'origin', 'main'], { cwd: cloneA });

    // Create and push feature-sync branch
    await cli.exec(['checkout', '-b', 'feature-sync'], { cwd: cloneA });
    await fs.writeFile(path.join(cloneA, 'feat.txt'), 'f1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'feat-1'], { cwd: cloneA });
    await cli.exec(['push', '-u', 'origin', 'feature-sync'], { cwd: cloneA });

    // Clone B tracks feature-sync, then switches back to main with dirty uncommitted changes
    await cli.exec(['clone', bare, cloneB], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'B'], { cwd: cloneB });
    await cli.exec(['config', 'user.email', 'b@test.com'], { cwd: cloneB });
    await cli.exec(['checkout', '-b', 'feature-sync', '--track', 'origin/feature-sync'], { cwd: cloneB });
    await cli.exec(['checkout', '-b', 'local-only'], { cwd: cloneB });
    await cli.exec(['checkout', 'main'], { cwd: cloneB });
    await fs.writeFile(path.join(cloneB, 'app.txt'), 'dirty uncommitted work on main\n', 'utf8');

    // Clone A pushes a new commit to feature-sync
    await fs.writeFile(path.join(cloneA, 'feat.txt'), 'f1\nf2\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'feat-2'], { cwd: cloneA });
    await cli.exec(['push', 'origin', 'feature-sync'], { cwd: cloneA });
    const expectedHash = (await cli.exec(['rev-parse', 'HEAD'], { cwd: cloneA })).stdout.trim();

    // Update feature-sync from cloneB while staying on dirty main!
    const res = await ops.updateBranchWithoutCheckout(cloneB, 'feature-sync');
    assert.equal(res.status, 'updated');
    assert.equal(res.toHash, expectedHash);
    assert.equal(await ops.getCurrentBranch(cloneB), 'main');
    assert.equal(await fs.readFile(path.join(cloneB, 'app.txt'), 'utf8'), 'dirty uncommitted work on main\n');

    // Verify both local branch and remote-tracking ref point to expectedHash (0 behind, 0 ahead)
    const snap = await loadRefsSnapshot(cli, 'upd-b', cloneB, [], []);
    const featBranch = snap.branches.find((b) => b.type === 'local' && b.name === 'feature-sync');
    assert.ok(featBranch);
    assert.equal(featBranch.hash, expectedHash);
    assert.equal(featBranch.behind, 0);
    assert.equal(featBranch.ahead, 0);

    // Calling again reports up-to-date
    const second = await ops.updateBranchWithoutCheckout(cloneB, 'feature-sync');
    assert.equal(second.status, 'up-to-date');

    // Branch without upstream reports no-upstream
    const noUp = await ops.updateBranchWithoutCheckout(cloneB, 'local-only');
    assert.equal(noUp.status, 'no-upstream');

    // Diverged branch reports diverged safely without losing commits or leaving main
    await cli.exec(['checkout', 'feature-sync'], { cwd: cloneB });
    await fs.writeFile(path.join(cloneB, 'local-div.txt'), 'local\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneB });
    await cli.exec(['commit', '-m', 'local-div'], { cwd: cloneB });
    await cli.exec(['checkout', 'main'], { cwd: cloneB });

    await fs.writeFile(path.join(cloneA, 'remote-div.txt'), 'remote\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: cloneA });
    await cli.exec(['commit', '-m', 'remote-div'], { cwd: cloneA });
    await cli.exec(['push', 'origin', 'feature-sync'], { cwd: cloneA });

    const divRes = await ops.updateBranchWithoutCheckout(cloneB, 'feature-sync');
    assert.equal(divRes.status, 'diverged');
    assert.equal(await ops.getCurrentBranch(cloneB), 'main');
  });

  it('keeps the rebasing branch marked isCurrent and pinned at position 0 during a conflicted rebase', async () => {
    const repo = path.join(tmpDir, 'rebase-pin');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Tester'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'tester@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'shared.txt'), 'base\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'base'], { cwd: repo });

    // Create a branch under "backup/" (alphabetically earlier than "main") and a feature branch to rebase onto
    await cli.exec(['branch', 'backup/old'], { cwd: repo });
    await cli.exec(['checkout', '-b', 'upstream-target'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.txt'), 'from upstream-target\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'upstream change'], { cwd: repo });

    // Make a conflicting commit on main and start rebasing main onto upstream-target
    await cli.exec(['checkout', 'main'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.txt'), 'from main\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'main change'], { cwd: repo });

    const rebaseRes = await cli.exec(['rebase', 'upstream-target'], {
      cwd: repo,
      allowNonZero: true,
    });
    assert.notEqual(rebaseRes.exitCode, 0, 'expected rebase conflict');

    const snap = await loadRefsSnapshot(cli, 'rebase-pin', repo, [], []);
    assert.equal(snap.repo.isDetached, true);
    assert.equal(snap.repo.operationState?.kind, 'rebase');
    assert.equal(snap.repo.operationState?.branch, 'main');
    assert.equal(snap.repo.operationState?.step, 1);
    assert.equal(snap.repo.operationState?.totalSteps, 1);
    assert.equal(snap.repo.operationState?.conflictedCount, 1);

    const localBranches = snap.branches.filter((b) => b.type === 'local');
    const mainBranch = localBranches.find((b) => b.name === 'main');
    assert.equal(mainBranch?.isCurrent, true);

    const tree = buildBranchTree(localBranches, true, 'local');
    assert.equal(tree[0].kind, 'branch');
    assert.equal(tree[0].label, 'main');
    assert.equal(tree[1].kind, 'folder');
    assert.equal(tree[1].label, 'backup');

    await cli.exec(['rebase', '--abort'], { cwd: repo });
  });

  it('supports cancel, stash --keep-index, and stage choices when continuing rebase with unstaged changes', async () => {
    const setupConflictedRebase = async (name: string): Promise<string> => {
      const repo = path.join(tmpDir, name);
      await fs.mkdir(repo, { recursive: true });
      await cli.exec(['init', '-b', 'main'], { cwd: repo });
      await cli.exec(['config', 'user.name', 'Tester'], { cwd: repo });
      await cli.exec(['config', 'user.email', 'tester@example.com'], { cwd: repo });

      await fs.writeFile(path.join(repo, 'shared.txt'), 'base\n', 'utf8');
      await fs.writeFile(path.join(repo, 'helper.txt'), 'v1\n', 'utf8');
      await cli.exec(['add', '.'], { cwd: repo });
      await cli.exec(['commit', '-m', 'base'], { cwd: repo });

      await cli.exec(['checkout', '-b', 'upstream-branch'], { cwd: repo });
      await fs.writeFile(path.join(repo, 'shared.txt'), 'upstream\n', 'utf8');
      await cli.exec(['add', '.'], { cwd: repo });
      await cli.exec(['commit', '-m', 'upstream'], { cwd: repo });

      await cli.exec(['checkout', 'main'], { cwd: repo });
      await fs.writeFile(path.join(repo, 'shared.txt'), 'main\n', 'utf8');
      await cli.exec(['add', '.'], { cwd: repo });
      await cli.exec(['commit', '-m', 'main'], { cwd: repo });

      const rebaseRes = await cli.exec(['rebase', 'upstream-branch'], {
        cwd: repo,
        allowNonZero: true,
      });
      assert.notEqual(rebaseRes.exitCode, 0);

      // Resolve and stage the conflicted file -> 0 unmerged entries remain
      await fs.writeFile(path.join(repo, 'shared.txt'), 'merged\n', 'utf8');
      await ops.stageFiles(repo, ['shared.txt']);
      assert.deepEqual(await ops.getUnmergedFiles(repo), []);
      return repo;
    };

    // 1. Test 'cancel' + 'stage' path (includes unstaged tracked edits into the rebased commit, ignores untracked)
    const stageRepo = await setupConflictedRebase('rebase-unstaged-stage');
    await fs.writeFile(path.join(stageRepo, 'shared.txt'), 'merged-formatted\n', 'utf8');
    await fs.writeFile(path.join(stageRepo, 'helper.txt'), 'v2\n', 'utf8');
    await fs.writeFile(path.join(stageRepo, 'scratch.tmp'), 'keep untracked\n', 'utf8');

    let promptedFiles: string[] = [];
    const cancelled = await ops.continueOperation(stageRepo, 'rebase', {
      resolveUnstagedBeforeContinue: async (files) => {
        promptedFiles = files;
        return 'cancel';
      },
    });
    assert.equal(cancelled.outcome, 'cancelled');
    assert.deepEqual(promptedFiles.sort(), ['helper.txt', 'shared.txt']);

    const stagedRes = await ops.continueOperation(stageRepo, 'rebase', {
      resolveUnstagedBeforeContinue: async (files) => {
        assert.deepEqual(files.sort(), ['helper.txt', 'shared.txt']);
        return 'stage';
      },
    });
    assert.equal(stagedRes.outcome, 'completed');
    assert.equal(stagedRes.stashedWip, false);

    const afterStageSnap = await loadRefsSnapshot(cli, 'rebase-unstaged-stage', stageRepo, [], []);
    assert.equal(afterStageSnap.repo.operationState, undefined);
    assert.equal(afterStageSnap.repo.headBranch, 'main');
    assert.equal(await fs.readFile(path.join(stageRepo, 'shared.txt'), 'utf8'), 'merged-formatted\n');

    const trackedCheck = await cli.exec(['ls-files', '--error-unmatch', 'scratch.tmp'], {
      cwd: stageRepo,
      allowNonZero: true,
    });
    assert.notEqual(trackedCheck.exitCode, 0);

    // 2. Test default zero-prompt IDEA behavior: silently auto-stashes WIP with --keep-index,
    //    continues rebase with NO modal prompt, and restores exact WIP by hash once rebase finishes!
    const stashRepo = await setupConflictedRebase('rebase-unstaged-auto-stash');
    await fs.writeFile(path.join(stashRepo, 'helper.txt'), 'unrelated-wip\n', 'utf8');

    let savedStashHash: string | undefined;
    const autoStashedRes = await ops.continueOperation(stashRepo, 'rebase', {
      onMidOpStashSaved: async (hash) => {
        savedStashHash = hash;
      },
    });
    assert.equal(autoStashedRes.outcome, 'completed');
    assert.equal(autoStashedRes.stashedWip, true);
    assert.ok(savedStashHash);
    assert.equal(autoStashedRes.stashedHash, savedStashHash);

    const afterStashSnap = await loadRefsSnapshot(cli, 'rebase-unstaged-auto-stash', stashRepo, [], []);
    assert.equal(afterStashSnap.repo.operationState, undefined);
    assert.equal(afterStashSnap.repo.headBranch, 'main');
    // Committed HEAD must NOT contain the unrelated WIP edit
    assert.equal(
      (await cli.exec(['show', 'HEAD:helper.txt'], { cwd: stashRepo })).stdout,
      'v1\n'
    );
    assert.equal(
      (await cli.exec(['show', 'HEAD:shared.txt'], { cwd: stashRepo })).stdout,
      'merged\n'
    );
    // Restoring by exact stash hash brings the unrelated WIP cleanly back!
    const restored = await ops.restoreStashByHash(stashRepo, savedStashHash!);
    assert.equal(restored, 'restored');
    assert.equal(await fs.readFile(path.join(stashRepo, 'helper.txt'), 'utf8'), 'unrelated-wip\n');
  });

  it('guarantees zero-conflict restore of pre-rebase local work on abort and archives dirty work before reset --hard', async () => {
    const repo = path.join(tmpDir, 'idea-never-lose-code');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Tester'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'tester@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'shared.txt'), 'base\n', 'utf8');
    await fs.writeFile(path.join(repo, 'gateway.go'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'base'], { cwd: repo });
    const baseHash = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    // Upstream modifies BOTH shared.txt (conflict) and gateway.go (same file user has local WIP in!)
    await cli.exec(['checkout', '-b', 'upstream'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.txt'), 'upstream-shared\n', 'utf8');
    await fs.writeFile(path.join(repo, 'gateway.go'), 'upstream-gateway\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'upstream'], { cwd: repo });

    await cli.exec(['checkout', 'main'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'shared.txt'), 'main-shared\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'main'], { cwd: repo });

    // Local uncommitted work on gateway.go BEFORE starting rebase
    await fs.writeFile(path.join(repo, 'gateway.go'), 'my-precious-local-wip\n', 'utf8');

    let preOpHash: string | undefined;
    let conflictDetected = false;
    await assert.rejects(async () => {
      await ops.rebaseOnto(repo, 'upstream', {
        onPreOpStashSaved: async (h) => {
          preOpHash = h;
        },
        onConflictsDetected: async () => {
          conflictDetected = true;
        },
      });
    });
    assert.ok(preOpHash, 'expected pre-op stash to be saved before rebase');
    assert.equal(conflictDetected, true);
    // During rebase pause, gateway.go is NOT dirty in the conflict working tree
    assert.equal(await fs.readFile(path.join(repo, 'gateway.go'), 'utf8'), 'upstream-gateway\n');

    // Abort rebase and restore ONLY preOpHash (same base commit = orig-head) -> 0 conflicts!
    await ops.abortOperation(repo, 'rebase');
    const restoreRes = await ops.restoreStashByHash(repo, preOpHash!, {}, { tryIndex: true });
    assert.equal(restoreRes, 'restored');
    assert.deepEqual(await ops.getUnmergedFiles(repo), []);
    assert.equal(await fs.readFile(path.join(repo, 'gateway.go'), 'utf8'), 'my-precious-local-wip\n');

    // Now test `reset --hard`: must archive local uncommitted changes into Stash so code is never lost!
    const resetRes = await ops.resetBranch(repo, baseHash, 'hard');
    assert.ok(resetRes.safetyBackupHash, 'expected safety stash before reset --hard');
    assert.equal(await fs.readFile(path.join(repo, 'gateway.go'), 'utf8'), 'v1\n');

    // Safety stash restores the exact pre-reset code cleanly
    const recoverRes = await ops.restoreStashByHash(repo, resetRes.safetyBackupHash!);
    assert.equal(recoverRes, 'restored');
    assert.equal(await fs.readFile(path.join(repo, 'gateway.go'), 'utf8'), 'my-precious-local-wip\n');
  });

  it('rolls back staged newly-added files safely (with/without deleting disk copy) and reverts added files from commits', async () => {
    const repo = path.join(tmpDir, 'rollback-staged-added');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'base.txt'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init'], { cwd: repo });

    // 1. Staged newly added file rolled back with deleteAdded: false -> unstaged, file stays on disk
    await fs.writeFile(path.join(repo, 'brand-new.txt'), 'keep me\n', 'utf8');
    await ops.stageFiles(repo, ['brand-new.txt']);
    await ops.rollbackFiles(repo, ['brand-new.txt'], { deleteAdded: false });
    const st1 = await loadWorkingTreeStatus(cli, repo);
    assert.equal(st1.stagedFiles.length, 0);
    assert.equal(st1.untrackedFiles.some((f) => f.path === 'brand-new.txt'), true);
    assert.equal(await fs.readFile(path.join(repo, 'brand-new.txt'), 'utf8'), 'keep me\n');

    // 2. Staged newly added file rolled back with deleteAdded: true -> unstaged & deleted from disk
    await ops.stageFiles(repo, ['brand-new.txt']);
    await ops.rollbackFiles(repo, ['brand-new.txt'], { deleteAdded: true });
    const st2 = await loadWorkingTreeStatus(cli, repo);
    assert.equal(st2.stagedFiles.length, 0);
    assert.equal(st2.untrackedFiles.length, 0);
    await assert.rejects(() => fs.access(path.join(repo, 'brand-new.txt')));

    // 3. Revert file newly added in a commit -> removes file cleanly without pathspec error
    await fs.writeFile(path.join(repo, 'added-in-commit.txt'), 'hello\n', 'utf8');
    await cli.exec(['add', 'added-in-commit.txt'], { cwd: repo });
    await cli.exec(['commit', '-m', 'add file'], { cwd: repo });
    const addedCommitHash = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await ops.revertFileChangesFromCommit(repo, addedCommitHash, 'added-in-commit.txt');
    await assert.rejects(() => fs.access(path.join(repo, 'added-in-commit.txt')));
  });

  it('computes multi-remote push preview dynamically when switching between origin and fork', async () => {
    const bareOrigin = path.join(tmpDir, 'push-bare-origin.git');
    const bareFork = path.join(tmpDir, 'push-bare-fork.git');
    const repo = path.join(tmpDir, 'push-multi-remote');
    await fs.mkdir(bareOrigin, { recursive: true });
    await fs.mkdir(bareFork, { recursive: true });
    await fs.mkdir(repo, { recursive: true });

    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bareOrigin });
    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bareFork });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });
    await cli.exec(['remote', 'add', 'origin', bareOrigin], { cwd: repo });
    await cli.exec(['remote', 'add', 'fork', bareFork], { cwd: repo });

    await fs.writeFile(path.join(repo, 'a.txt'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c1'], { cwd: repo });
    await cli.exec(['push', '-u', 'origin', 'main'], { cwd: repo });
    await cli.exec(['push', 'fork', 'main'], { cwd: repo });

    // Commit c2 pushed only to origin, NOT fork
    await fs.writeFile(path.join(repo, 'b.txt'), 'v2\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c2'], { cwd: repo });
    await cli.exec(['push', 'origin', 'main'], { cwd: repo });

    const originPreview = await ops.getPushPreview('r1', repo, new Set(['origin', 'fork']));
    assert.equal(originPreview.remoteName, 'origin');
    assert.deepEqual(originPreview.availableRemotes.sort(), ['fork', 'origin']);
    assert.equal(originPreview.commits.length, 0);
    assert.equal(originPreview.isNewRemoteBranch, false);

    const forkPreview = await ops.getPushPreview('r1', repo, new Set(['origin', 'fork']), {
      remoteName: 'fork',
      remoteBranch: 'main',
    });
    assert.equal(forkPreview.remoteName, 'fork');
    assert.equal(forkPreview.commits.length, 1);
    assert.equal(forkPreview.commits[0].subject, 'c2');
    assert.equal(forkPreview.files.some((f) => f.path === 'b.txt'), true);
  });

  it('drops historical commits cleanly both discarding changes and preserving changes in working tree', async () => {
    const repo = path.join(tmpDir, 'drop-commit-repo');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'base.txt'), 'base\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c1: base'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'drop-me.txt'), 'to-drop\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c2: drop me'], { cwd: repo });
    const c2Hash = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await fs.writeFile(path.join(repo, 'keep-work.txt'), 'keep-change\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c3: drop with keepChanges'], { cwd: repo });
    const c3Hash = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await fs.writeFile(path.join(repo, 'top.txt'), 'top\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c4: top'], { cwd: repo });

    // Drop c3 while preserving its changes in working tree
    await ops.dropCommit(repo, c3Hash, { keepChanges: true });
    const logAfterKeep = await loadCommitLog(cli, repo, { ...DEFAULT_LOG_FILTER, branchPreset: 'head' }, 10, {
      headHash: '',
      remoteNames: new Set(),
      locale: 'zh-CN',
    });
    assert.deepEqual(
      logAfterKeep.rows.map((r) => r.subject),
      ['c4: top', 'c2: drop me', 'c1: base']
    );
    assert.equal(await fs.readFile(path.join(repo, 'keep-work.txt'), 'utf8'), 'keep-change\n');

    // Clean keep-work.txt, then drop c2 completely
    await fs.rm(path.join(repo, 'keep-work.txt'), { force: true });
    await ops.dropCommit(repo, c2Hash, { keepChanges: false });
    const logAfterDiscard = await loadCommitLog(cli, repo, { ...DEFAULT_LOG_FILTER, branchPreset: 'head' }, 10, {
      headHash: '',
      remoteNames: new Set(),
      locale: 'zh-CN',
    });
    assert.deepEqual(
      logAfterDiscard.rows.map((r) => r.subject),
      ['c4: top', 'c1: base']
    );
    await assert.rejects(() => fs.access(path.join(repo, 'drop-me.txt')));
  });

  it('stores shelves in IntelliJ IDEA .idea/shelf format without polluting git status and imports patches', async () => {
    const repo = path.join(tmpDir, 'idea-shelf-repo');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'app.ts'), 'export const n = 1;\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'app.ts'), 'export const n = 42;\n', 'utf8');
    await ops.shelveChanges(repo, 'IDEA Shelf Demo', ['app.ts']);

    // Verify .idea/shelf XML + shelved.patch exist and git status remains completely clean
    const xmlFiles = (await fs.readdir(path.join(repo, '.idea', 'shelf'))).filter((f) => f.endsWith('.xml'));
    assert.equal(xmlFiles.length, 1);
    const clean = await loadWorkingTreeStatus(cli, repo);
    assert.equal(clean.unstagedFiles.length, 0);
    assert.equal(clean.untrackedFiles.length, 0);

    const shelves = await loadShelves(cli, repo, 'zh-CN');
    assert.equal(shelves.length, 1);
    assert.equal(shelves[0].source, 'idea');
    assert.equal(shelves[0].name, 'IDEA Shelf Demo');
    assert.equal(shelves[0].files[0].path, 'app.ts');

    // Copy/export patch and import into a second shelf entry
    const exported = await ops.getShelfPatch(repo, shelves[0].id);
    assert.ok(exported?.patch.includes('+export const n = 42;'));

    const importedId = await ops.importPatchToShelf(repo, 'Imported Patch', exported!.patch);
    const shelvesAfterImport = await loadShelves(cli, repo, 'zh-CN');
    assert.equal(shelvesAfterImport.length, 2);

    await ops.unshelveChanges(repo, importedId, true);
    assert.equal(await fs.readFile(path.join(repo, 'app.ts'), 'utf8'), 'export const n = 42;\n');
  });

  it('resolves merge conflicts with Accept Yours / Accept Theirs including modify/delete conflicts', async () => {
    const repo = path.join(tmpDir, 'resolve-conflict-sides');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'f1.txt'), 'base\n', 'utf8');
    await fs.writeFile(path.join(repo, 'f2.txt'), 'base\n', 'utf8');
    await fs.writeFile(path.join(repo, 'del.txt'), 'base\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'base'], { cwd: repo });

    await cli.exec(['checkout', '-b', 'incoming'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'f1.txt'), 'theirs-1\n', 'utf8');
    await fs.writeFile(path.join(repo, 'f2.txt'), 'theirs-2\n', 'utf8');
    await fs.rm(path.join(repo, 'del.txt'));
    await cli.exec(['add', '-A'], { cwd: repo });
    await cli.exec(['commit', '-m', 'incoming'], { cwd: repo });

    await cli.exec(['checkout', 'main'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'f1.txt'), 'ours-1\n', 'utf8');
    await fs.writeFile(path.join(repo, 'f2.txt'), 'ours-2\n', 'utf8');
    await fs.writeFile(path.join(repo, 'del.txt'), 'ours-modified\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'ours'], { cwd: repo });

    const mergeRes = await cli.exec(['merge', 'incoming'], { cwd: repo, allowNonZero: true });
    assert.notEqual(mergeRes.exitCode, 0);

    await ops.resolveConflictSide(repo, ['f1.txt'], 'ours');
    await ops.resolveConflictSide(repo, ['f2.txt'], 'theirs');
    await ops.resolveConflictSide(repo, ['del.txt'], 'theirs');

    assert.deepEqual(await ops.getUnmergedFiles(repo), []);
    assert.equal(await fs.readFile(path.join(repo, 'f1.txt'), 'utf8'), 'ours-1\n');
    assert.equal(await fs.readFile(path.join(repo, 'f2.txt'), 'utf8'), 'theirs-2\n');
    await assert.rejects(() => fs.access(path.join(repo, 'del.txt')));
  });

  it('supports overwrite option in createBranch without deleting history silently', async () => {
    const repo = path.join(tmpDir, 'overwrite-branch-repo');
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });

    await fs.writeFile(path.join(repo, 'a.txt'), '1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c1'], { cwd: repo });
    const c1 = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await ops.createBranch(repo, { name: 'dev', baseRef: c1, checkout: false });
    await fs.writeFile(path.join(repo, 'a.txt'), '2\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'c2'], { cwd: repo });
    const c2 = (await cli.exec(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await assert.rejects(() => ops.createBranch(repo, { name: 'dev', baseRef: c2, checkout: false }));
    await ops.createBranch(repo, { name: 'dev', baseRef: c2, checkout: false, overwrite: true });
    const devHash = (await cli.exec(['rev-parse', 'refs/heads/dev'], { cwd: repo })).stdout.trim();
    assert.equal(devHash, c2);
  });

  it('streams pre-push hook output live to console entries while running and before completion', async () => {
    const bare = path.join(tmpDir, 'hook-stream-bare.git');
    const repo = path.join(tmpDir, 'hook-stream-repo');
    await fs.mkdir(bare, { recursive: true });
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bare });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });
    await cli.exec(['remote', 'add', 'origin', bare], { cwd: repo });

    await fs.writeFile(path.join(repo, 'a.txt'), 'hello\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init'], { cwd: repo });

    const hookPath = path.join(repo, '.git', 'hooks', 'pre-push');
    await fs.writeFile(
      hookPath,
      '#!/bin/sh\necho "[pre-push] step 1: linting"\nsleep 0.15\necho "[pre-push] step 2: done" >&2\nexit 0\n',
      { mode: 0o755 }
    );

    const localCli = new GitCli();
    const localOps = new GitOperations(localCli);
    const seenStatuses: string[] = [];
    let sawHookWhileRunning = false;
    const liveChunks: string[] = [];

    const unsub = localCli.onConsoleEntry((entry) => {
      if (entry.command.includes('push')) {
        if (entry.status) {
          seenStatuses.push(entry.status);
        }
        if (entry.status === 'running' && (entry.output ?? '').includes('[pre-push] step 1')) {
          sawHookWhileRunning = true;
        }
      }
    });

    try {
      await localOps.push(repo, {
        remoteName: 'origin',
        localBranch: 'main',
        remoteBranch: 'main',
        setUpstream: true,
        onOutput: (chunk) => liveChunks.push(chunk),
      });
    } finally {
      unsub();
    }

    assert.equal(seenStatuses[0], 'running');
    assert.equal(seenStatuses[seenStatuses.length - 1], 'success');
    assert.equal(sawHookWhileRunning, true);
    const combinedLive = liveChunks.join('');
    assert.ok(combinedLive.includes('[pre-push] step 1: linting'));
    assert.ok(combinedLive.includes('[pre-push] step 2: done'));

    const lastEntry = localCli.getConsoleEntries().at(-1);
    assert.equal(lastEntry?.status, 'success');
    assert.ok((lastEntry?.output ?? '').includes('[pre-push] step 1: linting'));
    assert.ok((lastEntry?.output ?? '').includes('[pre-push] step 2: done'));
  });

  it('force-terminates git push AND its pre-push hook subprocess tree immediately on cancel', async () => {
    const bare = path.join(tmpDir, 'hook-abort-bare.git');
    const repo = path.join(tmpDir, 'hook-abort-repo');
    await fs.mkdir(bare, { recursive: true });
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bare });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });
    await cli.exec(['remote', 'add', 'origin', bare], { cwd: repo });

    await fs.writeFile(path.join(repo, 'b.txt'), 'abort-test\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init'], { cwd: repo });

    const pidFile = path.join(tmpDir, 'hook-grandchild.pid');
    const hookPath = path.join(repo, '.git', 'hooks', 'pre-push');
    // Hook ignores SIGTERM briefly? No, spawns a 30s grandchild sleep and waits on it.
    await fs.writeFile(
      hookPath,
      [
        '#!/bin/sh',
        'trap "" TERM',
        'sleep 30 &',
        'CHILD_PID=$!',
        `echo "$CHILD_PID" > ${JSON.stringify(pidFile)}`,
        'echo "[pre-push] RUNNING_LONG_HOOK"',
        'wait "$CHILD_PID"',
        'exit 0',
      ].join('\n'),
      { mode: 0o755 }
    );

    const localCli = new GitCli();
    const localOps = new GitOperations(localCli);
    const abortController = new AbortController();
    const startedAt = Date.now();

    await assert.rejects(
      () =>
        localOps.push(repo, {
          remoteName: 'origin',
          localBranch: 'main',
          remoteBranch: 'main',
          signal: abortController.signal,
          onOutput: (chunk) => {
            if (chunk.includes('RUNNING_LONG_HOOK') && !abortController.signal.aborted) {
              abortController.abort();
            }
          },
        }),
      (err) => {
        assert.equal(isGitCommandCancelledError(err), true);
        return true;
      }
    );

    const elapsedMs = Date.now() - startedAt;
    assert.ok(elapsedMs < 5000, `Expected fast force-kill, took ${elapsedMs}ms`);

    // Verify the grandchild sleep process spawned by the hook is actually dead (even though hook trapped SIGTERM!)
    const rawPid = (await fs.readFile(pidFile, 'utf8')).trim();
    const grandchildPid = Number(rawPid);
    assert.ok(Number.isFinite(grandchildPid) && grandchildPid > 0);
    // Give kernel a brief tick after SIGKILL to reap process table entry
    await new Promise((r) => setTimeout(r, 80));
    let stillAlive = true;
    try {
      process.kill(grandchildPid, 0);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ESRCH') {
        stillAlive = false;
      }
    }
    assert.equal(stillAlive, false, `Expected grandchild PID ${grandchildPid} to be force-killed`);

    // Verify console entry shows cancelled status AND preserved live hook output
    const lastEntry = localCli.getConsoleEntries().at(-1);
    assert.equal(lastEntry?.status, 'cancelled');
    assert.ok((lastEntry?.output ?? '').includes('RUNNING_LONG_HOOK'));

    // Verify bare remote never received the push
    const remoteRefs = await cli.exec(['for-each-ref', 'refs/heads'], { cwd: bare, silent: true });
    assert.equal(remoteRefs.stdout.trim(), '');
  });

  it('gracefully prunes stale remote-tracking branch when remote ref was already deleted on server', async () => {
    const bare = path.join(tmpDir, 'stale-del-bare.git');
    const repo = path.join(tmpDir, 'stale-del-repo');
    await fs.mkdir(bare, { recursive: true });
    await fs.mkdir(repo, { recursive: true });
    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bare });
    await cli.exec(['init', '-b', 'main'], { cwd: repo });
    await cli.exec(['config', 'user.name', 'Test'], { cwd: repo });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repo });
    await cli.exec(['remote', 'add', 'origin', bare], { cwd: repo });

    await fs.writeFile(path.join(repo, 'a.txt'), 'init\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repo });
    await cli.exec(['commit', '-m', 'init'], { cwd: repo });
    await cli.exec(['push', '-u', 'origin', 'main'], { cwd: repo });

    // Create & push fix/base-image-mirror, then delete it directly on bare server (simulating PR auto-delete)
    await cli.exec(['checkout', '-b', 'fix/base-image-mirror'], { cwd: repo });
    await cli.exec(['push', 'origin', 'fix/base-image-mirror'], { cwd: repo });
    await cli.exec(['checkout', 'main'], { cwd: repo });
    await cli.exec(['branch', '-D', 'refs/heads/fix/base-image-mirror'], {
      cwd: bare,
      allowNonZero: true,
    });
    await cli.exec(['update-ref', '-d', 'refs/heads/fix/base-image-mirror'], { cwd: bare });

    // Local still has stale refs/remotes/origin/fix/base-image-mirror
    assert.equal(await ops.hasRemoteTrackingBranch(repo, 'origin/fix/base-image-mirror'), true);

    // Deleting via ops.deleteBranch must NOT throw "remote ref does not exist", and must prune local tracking ref
    const delRes = await ops.deleteBranch(repo, 'origin/fix/base-image-mirror', 'remote');
    assert.equal(delRes.alreadyDeletedOnRemote, true);
    assert.equal(await ops.hasRemoteTrackingBranch(repo, 'origin/fix/base-image-mirror'), false);
  });

  it('auto-fetches all remote branches silently and allows offline recovery from cached remote refs', async () => {
    const bare = path.join(tmpDir, 'autofetch-bare.git');
    const peer = path.join(tmpDir, 'autofetch-peer');
    const local = path.join(tmpDir, 'autofetch-local');
    await fs.mkdir(bare, { recursive: true });
    await fs.mkdir(peer, { recursive: true });
    await fs.mkdir(local, { recursive: true });

    await cli.exec(['init', '--bare', '-b', 'main'], { cwd: bare });
    await cli.exec(['init', '-b', 'main'], { cwd: peer });
    await cli.exec(['config', 'user.name', 'Peer'], { cwd: peer });
    await cli.exec(['config', 'user.email', 'peer@example.com'], { cwd: peer });
    await cli.exec(['remote', 'add', 'origin', bare], { cwd: peer });

    await fs.writeFile(path.join(peer, 'f.txt'), 'v1\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: peer });
    await cli.exec(['commit', '-m', 'c1'], { cwd: peer });
    await cli.exec(['push', '-u', 'origin', 'main'], { cwd: peer });
    await cli.exec(['checkout', '-b', 'dev'], { cwd: peer });
    await cli.exec(['push', '-u', 'origin', 'dev'], { cwd: peer });

    // Clone into local
    await cli.exec(['clone', bare, local], { cwd: tmpDir });
    await cli.exec(['config', 'user.name', 'Local'], { cwd: local });
    await cli.exec(['config', 'user.email', 'local@example.com'], { cwd: local });
    await cli.exec(['checkout', '-b', 'dev', '--track', 'origin/dev'], { cwd: local });
    await cli.exec(['checkout', 'main'], { cwd: local });

    // Peer pushes new commits to BOTH main and dev, plus a brand-new remote branch feat/offline-inspect
    await cli.exec(['checkout', 'main'], { cwd: peer });
    await fs.writeFile(path.join(peer, 'f.txt'), 'v2-main\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: peer });
    await cli.exec(['commit', '-m', 'remote main commit'], { cwd: peer });
    await cli.exec(['push', 'origin', 'main'], { cwd: peer });

    await cli.exec(['checkout', 'dev'], { cwd: peer });
    await fs.writeFile(path.join(peer, 'dev.txt'), 'v2-dev\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: peer });
    await cli.exec(['commit', '-m', 'remote dev commit'], { cwd: peer });
    await cli.exec(['push', 'origin', 'dev'], { cwd: peer });

    await cli.exec(['checkout', '-b', 'feat/offline-inspect'], { cwd: peer });
    await fs.writeFile(path.join(peer, 'feat.txt'), 'feature\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: peer });
    await cli.exec(['commit', '-m', 'remote feature commit'], { cwd: peer });
    await cli.exec(['push', 'origin', 'feat/offline-inspect'], { cwd: peer });

    // Background silent auto-fetch pulls all remote commits without moving HEAD or working tree
    const diff = await ops.fetchAllSilent(local);
    assert.equal(diff.changed, true);
    assert.ok(diff.updatedRefs.includes('origin/main'));
    assert.ok(diff.updatedRefs.includes('origin/dev'));
    assert.ok(diff.addedRefs.includes('origin/feat/offline-inspect'));
    assert.equal(await fs.readFile(path.join(local, 'f.txt'), 'utf8'), 'v1\n');

    // Simulate going OFFLINE by pointing origin to an unreachable non-existent path
    await cli.exec(['remote', 'set-url', 'origin', path.join(tmpDir, 'offline-missing.git')], {
      cwd: local,
    });

    // 1. Offline non-current branch update fast-forwards `dev` from locally cached `origin/dev`
    const updRes = await ops.updateBranchWithoutCheckout(local, 'dev');
    assert.equal(updRes.status, 'updated');
    assert.equal(updRes.offlineFallback, true);

    // 2. Offline pull recovers cached `origin/main` commit onto `main` when user confirms
    let offlinePromptCalled = false;
    await ops.pull(local, false, {
      confirmOfflineApplyCachedRemote: async (remoteRef, count) => {
        offlinePromptCalled = true;
        assert.equal(remoteRef, 'origin/main');
        assert.equal(count, 1);
        return true;
      },
    });
    assert.equal(offlinePromptCalled, true);
    assert.equal(await fs.readFile(path.join(local, 'f.txt'), 'utf8'), 'v2-main\n');
  });
});
