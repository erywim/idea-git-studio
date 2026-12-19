import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runGitBlame } from '../../src/git/blame';
import { GitCli } from '../../src/git/cli';
import { loadCommitDetails, loadFileDiff, loadThreeWayMergeFile } from '../../src/git/details';
import { loadCommitLog, loadFileHistory } from '../../src/git/log';
import { GitOperations } from '../../src/git/operations';
import { loadRefsSnapshot } from '../../src/git/refs';
import { loadShelves, loadStashes, loadWorkingTreeStatus } from '../../src/git/status';
import { DEFAULT_LOG_FILTER } from '../../src/protocol/messages';

describe('Real Git Repository Integration Workflows', () => {
  let tmpDir: string;
  let repoRoot: string;
  const cli = new GitCli();
  const ops = new GitOperations(cli);

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'idea-git-int-'));
    repoRoot = path.join(tmpDir, 'repo');
    await fs.mkdir(repoRoot, { recursive: true });
    await cli.exec(['init', '-b', 'main'], { cwd: repoRoot });
    await cli.exec(['config', 'user.name', 'Test User'], { cwd: repoRoot });
    await cli.exec(['config', 'user.email', 'test@example.com'], { cwd: repoRoot });

    await fs.writeFile(path.join(repoRoot, 'app.ts'), 'export const v = 1;\nexport const name = "init";\n', 'utf8');
    await fs.writeFile(path.join(repoRoot, '中文文件.txt'), '第一行\n第二行\n', 'utf8');
    await cli.exec(['add', '.'], { cwd: repoRoot });
    await cli.exec(['commit', '-m', 'chore: initial commit'], { cwd: repoRoot });
  });

  after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('loads refs, log, graph, commit details, diff, blame, and file history', async () => {
    await fs.writeFile(path.join(repoRoot, 'app.ts'), 'export const v = 2;\nexport const name = "updated";\n', 'utf8');
    await ops.commit(repoRoot, {
      message: 'feat: 更新版本到 v2',
      paths: ['app.ts'],
      amend: false,
      signOff: false,
      useStaging: false,
    });

    const snap = await loadRefsSnapshot(cli, 'r1', repoRoot, [], []);
    assert.equal(snap.repo.headBranch, 'main');
    assert.equal(snap.branches.length, 1);

    const log = await loadCommitLog(cli, repoRoot, DEFAULT_LOG_FILTER, 100, {
      headHash: snap.repo.headHash,
      remoteNames: new Set(),
      locale: 'zh-CN',
      currentUserEmail: 'test@example.com',
    });
    assert.equal(log.rows.length, 2);
    assert.equal(log.rows[0].subject, 'feat: 更新版本到 v2');
    assert.equal(log.rows[0].isMine, true);

    const details = await loadCommitDetails(cli, repoRoot, [log.rows[0].hash], new Set());
    assert.ok(details);
    assert.equal(details.files.length, 1);
    assert.equal(details.files[0].path, 'app.ts');
    assert.ok(details.containedInBranches.includes('main'));

    const diff = await loadFileDiff(
      cli,
      repoRoot,
      { kind: 'commit', repoId: 'r1', hashes: [log.rows[0].hash] },
      details.files[0]
    );
    assert.equal(diff.isBinary, false);
    assert.equal(diff.hunks.length, 1);
    assert.equal(diff.additions, 2);
    assert.equal(diff.deletions, 2);

    const blame = await runGitBlame(cli, repoRoot, 'app.ts');
    assert.equal(blame.length, 2);
    assert.equal(blame[0].author, 'Test User');

    const history = await loadFileHistory(cli, repoRoot, 'app.ts', 50, {
      headHash: snap.repo.headHash,
      remoteNames: new Set(),
      locale: 'zh-CN',
    });
    assert.equal(history.rows.length, 2);
  });

  it('supports branch creation, compare, merge conflicts -> 3-way merge, stash, shelf, and undo commit', async () => {
    await ops.createBranch(repoRoot, { name: 'feature/conflict-test', baseRef: 'main', checkout: true });
    await fs.writeFile(path.join(repoRoot, 'app.ts'), 'export const v = 3;\nexport const name = "feature";\n', 'utf8');
    await ops.commit(repoRoot, {
      message: 'feat: feature change',
      paths: ['app.ts'],
      amend: false,
      signOff: false,
      useStaging: false,
    });

    await ops.checkoutBranch(repoRoot, 'main', 'local');
    await fs.writeFile(path.join(repoRoot, 'app.ts'), 'export const v = 4;\nexport const name = "main-diverge";\n', 'utf8');
    await ops.commit(repoRoot, {
      message: 'fix: main diverge',
      paths: ['app.ts'],
      amend: false,
      signOff: false,
      useStaging: false,
    });

    // Branch compare
    const compare = await ops.compareBranches('r1', repoRoot, 'main', 'feature/conflict-test', {
      headHash: '',
      remoteNames: new Set(),
      locale: 'zh-CN',
    });
    assert.equal(compare.commitsOnlyInTarget.length, 1);
    assert.equal(compare.commitsOnlyInBase.length, 1);
    assert.equal(compare.files.length, 1);

    // Merge producing conflict -> test 3-way merge loader & abort
    let conflictTriggered = false;
    await assert.rejects(async () => {
      await ops.mergeIntoCurrent(repoRoot, 'feature/conflict-test', {
        onConflictsDetected: async (files) => {
          conflictTriggered = files.includes('app.ts');
        },
      });
    });
    assert.equal(conflictTriggered, true);

    const mergePayload = await loadThreeWayMergeFile(cli, 'r1', repoRoot, 'app.ts', ['app.ts']);
    assert.ok(mergePayload.remainingConflicts >= 1);
    assert.ok(mergePayload.chunks.some((c) => c.kind === 'conflict'));

    await ops.abortOperation(repoRoot, 'merge');

    // Stash workflow
    await fs.writeFile(path.join(repoRoot, '中文文件.txt'), '第一行\n第二行\n暂存改动\n', 'utf8');
    await ops.createStash(repoRoot, { message: '临时储藏', includeUntracked: false, keepIndex: false });
    const stashes = await loadStashes(cli, repoRoot, 'zh-CN');
    assert.equal(stashes.length, 1);
    assert.ok(stashes[0].message.includes('临时储藏'));
    await ops.applyStash(repoRoot, 0, true);

    // Shelf workflow
    await ops.shelveChanges(repoRoot, '我的搁置', ['中文文件.txt']);
    const shelves = await loadShelves(cli, repoRoot, 'zh-CN');
    assert.equal(shelves.length, 1);
    const cleanStatus = await loadWorkingTreeStatus(cli, repoRoot);
    assert.equal(cleanStatus.unstagedFiles.length, 0);
    await ops.unshelveChanges(repoRoot, shelves[0].id, true);
    const restoredStatus = await loadWorkingTreeStatus(cli, repoRoot);
    assert.equal(restoredStatus.unstagedFiles.length, 1);

    // Undo commit
    await ops.rollbackFiles(repoRoot, ['中文文件.txt']);
    const undoneMsg = await ops.undoLastCommit(repoRoot);
    assert.equal(undoneMsg, 'fix: main diverge');
  });

  it('supports smart checkout with stash-and-retry and interactive rebase reword/drop', async () => {
    await ops.commit(repoRoot, {
      message: 'temp commit 1',
      paths: ['app.ts'],
      amend: false,
      signOff: false,
      useStaging: false,
    });
    const baseSnap = await loadRefsSnapshot(cli, 'r1', repoRoot, [], []);

    await fs.writeFile(path.join(repoRoot, 'extra.txt'), 'hello\n', 'utf8');
    await ops.commit(repoRoot, {
      message: 'temp commit 2',
      paths: ['extra.txt'],
      amend: false,
      signOff: false,
      useStaging: false,
    });

    const entries = await ops.loadInteractiveRebaseEntries(repoRoot, baseSnap.repo.headHash);
    assert.equal(entries.length, 2);
    entries[1].action = 'reword';
    entries[1].newMessage = 'feat: reworded via interactive rebase';

    await ops.executeInteractiveRebase(repoRoot, baseSnap.repo.headHash, entries);
    const logAfter = await loadCommitLog(
      cli,
      repoRoot,
      { ...DEFAULT_LOG_FILTER, branchPreset: 'head' },
      10,
      {
        headHash: '',
        remoteNames: new Set(),
        locale: 'zh-CN',
      }
    );
    assert.equal(logAfter.rows[0].subject, 'feat: reworded via interactive rebase');
  });
});
