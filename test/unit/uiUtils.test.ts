import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_LOG_FILTER, type BranchInfo, type ContainedBranchInfo } from '../../src/protocol/messages';
import {
  applyBranchFilter,
  clearFilterDimension,
  didBranchFilterChange,
  findMatchingRemoteBranches,
  isBranchFilterActive,
  pruneStaleBranchFilter,
  resolveSelectedBranchForFilter,
  selectVisibleContainedBranches,
  shouldReloadCommitDetailsOnLogLoaded,
} from '../../src/protocol/logFilter';
import {
  computeEditorLineHeight,
  extractTokenPalette,
  stripJsonCommentsAndTrailingCommas,
} from '../../src/services/editorThemeParser';
import { buildBranchTree } from '../../webview/src/utils/branchTree';
import { buildFileTree, collectFilePaths, collectFolderIds } from '../../webview/src/utils/fileTree';
import {
  applySideToChunk,
  canInsertRelativeForSide,
  computeThreePaneRatios,
  DEFAULT_MERGE_RATIOS,
  findNextConflictChunkId,
  initInteractiveChunks,
  reconcileManualEdit,
} from '../../webview/src/utils/mergeState';
import { tokenizeSyntaxLine } from '../../webview/src/utils/syntaxHighlight';

describe('branchTree ordering', () => {
  const mkBranch = (name: string, isCurrent = false, isFavorite = false): BranchInfo => ({
    name,
    fullName: `refs/heads/${name}`,
    type: 'local',
    isCurrent,
    isFavorite,
    isRecent: false,
    ahead: 0,
    behind: 0,
    hash: 'abc1234',
  });

  it('pins the current branch at position 0 above all folders in directory-grouped mode', () => {
    const branches = [
      mkBranch('backup/old'),
      mkBranch('feat/alpha'),
      mkBranch('main', true),
      mkBranch('test'),
    ];
    const tree = buildBranchTree(branches, true, 'local');
    assert.equal(tree[0].kind, 'branch');
    assert.equal(tree[0].label, 'main');
    assert.equal(tree[1].kind, 'folder');
    assert.equal(tree[1].label, 'backup');
  });

  it('pins a slash-nested current branch at position 0 in both grouped and flat modes', () => {
    const branches = [
      mkBranch('alpha'),
      mkBranch('feat/sub/current-work', true),
      mkBranch('feat/other'),
      mkBranch('main'),
    ];
    const grouped = buildBranchTree(branches, true, 'local');
    assert.equal(grouped[0].kind, 'branch');
    assert.equal(grouped[0].label, 'feat/sub/current-work');

    const flat = buildBranchTree(branches, false, 'local');
    assert.equal(flat[0].label, 'feat/sub/current-work');
  });
});

describe('fileTree utility', () => {
  const sample = [
    { path: 'src/git/graph/layout.ts', status: 'M' as const },
    { path: 'src/git/graph/colors.ts', status: 'A' as const },
    { path: 'src/extension.ts', status: 'M' as const },
    { path: 'README.md', status: 'D' as const },
  ];

  it('compacts single-child middle directory chains like IntelliJ IDEA', () => {
    const tree = buildFileTree(sample, { groupByDirectory: true, compactMiddlePackages: true });
    assert.equal(tree.length, 2); // folder "src", file "README.md"
    assert.equal(tree[0].kind, 'folder');
    assert.equal(tree[0].name, 'src');
    assert.equal(tree[0].fileCount, 3);

    const compacted = tree[0].children[0];
    assert.equal(compacted.kind, 'folder');
    assert.equal(compacted.name, 'git/graph');
    assert.equal(compacted.children.length, 2);

    const folderIds = collectFolderIds(tree);
    assert.equal(folderIds.length, 2);
    assert.deepEqual(collectFilePaths(compacted).sort(), [
      'src/git/graph/colors.ts',
      'src/git/graph/layout.ts',
    ]);
  });

  it('returns sorted flat list when groupByDirectory is false', () => {
    const flat = buildFileTree(sample, { groupByDirectory: false, compactMiddlePackages: true });
    assert.equal(flat.length, 4);
    assert.equal(flat[0].name, 'README.md');
    assert.equal(flat[2].name, 'colors.ts');
    assert.equal(flat[3].name, 'layout.ts');
  });
});

describe('syntaxHighlight tokenizer', () => {
  it('tokenizes TypeScript keywords, strings, comments, numbers, and function calls', () => {
    const tokens = tokenizeSyntaxLine('const count = compute(42, "hello"); // note', 'typescript');
    assert.ok(tokens.some((t) => t.text === 'const' && t.className === 'tok-keyword'));
    assert.ok(tokens.some((t) => t.text === 'compute' && t.className === 'tok-fn'));
    assert.ok(tokens.some((t) => t.text === '42' && t.className === 'tok-number'));
    assert.ok(tokens.some((t) => t.text === '"hello"' && t.className === 'tok-string'));
    assert.ok(tokens.some((t) => t.text === '// note' && t.className === 'tok-comment'));
  });

  it('handles Python comments and SQL keywords cleanly', () => {
    const py = tokenizeSyntaxLine('def run(): # comment', 'python');
    assert.ok(py.some((t) => t.text === 'def' && t.className === 'tok-keyword'));
    assert.ok(py.some((t) => t.text === '# comment' && t.className === 'tok-comment'));

    const sql = tokenizeSyntaxLine("select id from users -- all", 'sql');
    assert.ok(sql.some((t) => t.text === 'select' && t.className === 'tok-keyword'));
    assert.ok(sql.some((t) => t.text === '-- all' && t.className === 'tok-comment'));

    const go = tokenizeSyntaxLine('if err != nil { return parse(url) }', 'go');
    assert.ok(go.some((t) => t.text === 'if' && t.className === 'tok-control'));
    assert.ok(go.some((t) => t.text === 'return' && t.className === 'tok-control'));
    assert.ok(go.some((t) => t.text === 'nil' && t.className === 'tok-keyword'));
    assert.ok(go.some((t) => t.text === 'parse' && t.className === 'tok-fn'));
  });
});

describe('editorThemeParser (VS Code theme & font sync)', () => {
  it('strips JSONC comments and trailing commas without corrupting URLs', () => {
    const raw = `{
      // line comment
      "name": "Custom", /* block */
      "url": "https://example.com/theme",
      "tokenColors": [
        { "scope": "comment", "settings": { "foreground": "#778899", }, },
      ],
    }`;
    const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
    assert.equal(parsed.url, 'https://example.com/theme');
    assert.equal(parsed.tokenColors[0].settings.foreground, '#778899');
  });

  it('computes VS Code editor line height accurately', () => {
    assert.equal(computeEditorLineHeight(14, 0), 21);
    assert.equal(computeEditorLineHeight(12, 0), 18);
    assert.equal(computeEditorLineHeight(14, 1.6), 22);
    assert.equal(computeEditorLineHeight(14, 24), 24);
  });

  it('extracts TextMate palette colors with Dark/Light Modern fallbacks', () => {
    const palette = extractTokenPalette(
      [
        { scope: ['comment'], settings: { foreground: '#6a9955', fontStyle: 'italic' } },
        { scope: 'keyword.control', settings: { foreground: '#ff79c6' } },
        { scope: 'entity.name.function', settings: { foreground: '#50fa7b' } },
      ],
      false
    );
    assert.equal(palette.comment, '#6a9955');
    assert.equal(palette.commentItalic, true);
    assert.equal(palette.control, '#ff79c6');
    assert.equal(palette.fn, '#50fa7b');
    assert.equal(palette.string, '#ce9178');
  });
});

describe('mergeState (IDEA per-side resolution, re-appear on delete, 3-pane split)', () => {
  it('hides applied side arrow, allows inserting other side above/below, and restores arrow when deleted in center', () => {
    const [chunk] = initInteractiveChunks([
      {
        id: 'c1',
        kind: 'conflict',
        baseLines: [],
        yoursLines: ['migration_a.sql h1:aaa'],
        theirsLines: ['migration_b.sql h1:bbb'],
        resultLines: [],
        yoursStartLine: 153,
        theirsStartLine: 153,
        resolved: false,
        resolution: 'none',
      },
    ]);
    assert.equal(chunk.leftResolved, false);
    assert.equal(chunk.rightResolved, false);

    // 1. Apply left -> left arrow disappears, right arrow stays & supports above/below insertion
    const afterLeft = applySideToChunk(chunk, 'left', 'apply');
    assert.equal(afterLeft.leftResolved, true);
    assert.equal(afterLeft.rightResolved, false);
    assert.equal(afterLeft.resolved, false);
    assert.deepEqual(afterLeft.resultLines, ['migration_a.sql h1:aaa']);
    assert.equal(canInsertRelativeForSide(afterLeft, 'right'), true);

    // 2. Apply right above -> prepends right above left; both arrows disappear & chunk resolves
    const afterBoth = applySideToChunk(afterLeft, 'right', 'apply', 'above');
    assert.equal(afterBoth.leftResolved, true);
    assert.equal(afterBoth.rightResolved, true);
    assert.equal(afterBoth.resolved, true);
    assert.deepEqual(afterBoth.resultLines, ['migration_b.sql h1:bbb', 'migration_a.sql h1:aaa']);

    // 3. Delete left's line in center -> ONLY left arrow reappears; right remains resolved
    const afterDeleteLeft = reconcileManualEdit(afterBoth, 'migration_b.sql h1:bbb');
    assert.equal(afterDeleteLeft.leftResolved, false);
    assert.equal(afterDeleteLeft.rightResolved, true);
    assert.equal(afterDeleteLeft.resolved, false);

    // 4. Delete right's line too -> both arrows reappear
    const afterClearAll = reconcileManualEdit(afterDeleteLeft, '');
    assert.equal(afterClearAll.leftResolved, false);
    assert.equal(afterClearAll.rightResolved, false);
    assert.equal(afterClearAll.resolved, false);
  });

  it('ignores one side without wiping out the already-applied opposite side', () => {
    const [chunk] = initInteractiveChunks([
      {
        id: 'c2',
        kind: 'conflict',
        baseLines: ['base'],
        yoursLines: ['yours'],
        theirsLines: ['theirs'],
        resultLines: ['base'],
        yoursStartLine: 1,
        theirsStartLine: 1,
        resolved: false,
        resolution: 'none',
      },
    ]);
    const afterLeft = applySideToChunk(chunk, 'left', 'apply');
    const afterIgnoreRight = applySideToChunk(afterLeft, 'right', 'ignore');
    assert.deepEqual(afterIgnoreRight.resultLines, ['yours']);
    assert.equal(afterIgnoreRight.resolved, true);
  });

  it('clamps 3-pane merge divider drag ratios cleanly while preserving total width', () => {
    const afterLeftDrag = computeThreePaneRatios(DEFAULT_MERGE_RATIOS, 'left', 100, 1000);
    assert.ok(Math.abs(afterLeftDrag[0] + afterLeftDrag[1] + afterLeftDrag[2] - 1) < 1e-6);
    assert.ok(afterLeftDrag[0] > DEFAULT_MERGE_RATIOS[0]);
    assert.equal(afterLeftDrag[2], DEFAULT_MERGE_RATIOS[2]);

    const extremeRight = computeThreePaneRatios(DEFAULT_MERGE_RATIOS, 'right', 900, 1000);
    assert.ok(extremeRight[2] >= 0.12 - 1e-6);
    assert.ok(Math.abs(extremeRight[0] + extremeRight[1] + extremeRight[2] - 1) < 1e-6);
  });

  it('jumps strictly to the next/prev unresolved conflict chunk and wraps cleanly', () => {
    const chunks = initInteractiveChunks([
      {
        id: 'eq1',
        kind: 'equal',
        baseLines: ['a'],
        yoursLines: ['a'],
        theirsLines: ['a'],
        resultLines: ['a'],
        yoursStartLine: 1,
        theirsStartLine: 1,
        resolved: true,
        resolution: 'none',
      },
      {
        id: 'c1',
        kind: 'conflict',
        baseLines: ['b'],
        yoursLines: ['b1'],
        theirsLines: ['b2'],
        resultLines: ['b'],
        yoursStartLine: 2,
        theirsStartLine: 2,
        resolved: true,
        resolution: 'yours',
      },
      {
        id: 'c2',
        kind: 'conflict',
        baseLines: ['c'],
        yoursLines: ['c1'],
        theirsLines: ['c2'],
        resultLines: ['c'],
        yoursStartLine: 3,
        theirsStartLine: 3,
        resolved: false,
        resolution: 'none',
      },
      {
        id: 'c3',
        kind: 'conflict',
        baseLines: ['d'],
        yoursLines: ['d1'],
        theirsLines: ['d2'],
        resultLines: ['d'],
        yoursStartLine: 4,
        theirsStartLine: 4,
        resolved: false,
        resolution: 'none',
      },
    ]);

    // Skips already-resolved c1 -> lands on c2
    assert.equal(findNextConflictChunkId(chunks, 'c1', 1), 'c2');
    assert.equal(findNextConflictChunkId(chunks, 'c2', 1), 'c3');
    // Wraps from last unresolved c3 back to first unresolved c2
    assert.equal(findNextConflictChunkId(chunks, 'c3', 1), 'c2');
    // Reverse jumps cleanly
    assert.equal(findNextConflictChunkId(chunks, 'c2', -1), 'c3');
  });
});

describe('logFilter helpers (auto-filter, clear chip, stale branch pruning)', () => {
  const mkBranch = (name: string, type: 'local' | 'remote' = 'local'): BranchInfo => ({
    name,
    fullName: type === 'local' ? `refs/heads/${name}` : `refs/remotes/${name}`,
    type,
    isCurrent: false,
    isFavorite: false,
    isRecent: false,
    ahead: 0,
    behind: 0,
    hash: 'abc1234',
  });

  it('auto-filters on branch click and avoids redundant reload on repeat click', () => {
    const first = applyBranchFilter(DEFAULT_LOG_FILTER, 'fix/web-base-image-mirror');
    assert.equal(first.changed, true);
    assert.equal(first.filter.branchPreset, 'custom');
    assert.deepEqual(first.filter.branches, ['fix/web-base-image-mirror']);
    assert.equal(isBranchFilterActive(first.filter), true);

    const repeat = applyBranchFilter(first.filter, 'fix/web-base-image-mirror');
    assert.equal(repeat.changed, false);

    const head = applyBranchFilter(first.filter, 'HEAD');
    assert.equal(head.changed, true);
    assert.equal(head.filter.branchPreset, 'head');
    assert.deepEqual(head.filter.branches, []);
    assert.equal(applyBranchFilter(head.filter, 'HEAD').changed, false);
  });

  it('clears each filter dimension independently via clearFilterDimension', () => {
    const active = {
      ...DEFAULT_LOG_FILTER,
      branchPreset: 'custom' as const,
      branches: ['codex/fix-signed-tool-id-fallback'],
      users: ['yuhang'],
      datePreset: 'custom' as const,
      dateAfter: '2026-12-01',
      dateBefore: '2026-12-20',
      paths: ['src/git'],
    };

    const clearedBranch = clearFilterDimension(active, 'branch');
    assert.equal(clearedBranch.branchPreset, 'all');
    assert.deepEqual(clearedBranch.branches, []);
    assert.deepEqual(clearedBranch.users, ['yuhang']);
    assert.equal(isBranchFilterActive(clearedBranch), false);
    assert.equal(didBranchFilterChange(active, clearedBranch), true);

    const clearedUser = clearFilterDimension(active, 'user');
    assert.deepEqual(clearedUser.users, []);
    assert.equal(didBranchFilterChange(active, clearedUser), false);

    const clearedDate = clearFilterDimension(active, 'date');
    assert.equal(clearedDate.datePreset, 'all');
    assert.equal(clearedDate.dateAfter, undefined);
    assert.equal(clearedDate.dateBefore, undefined);

    const clearedPath = clearFilterDimension(active, 'path');
    assert.deepEqual(clearedPath.paths, []);
  });

  it('syncs selected branch with single-branch filter and prunes deleted branches', () => {
    const branches = [mkBranch('main'), mkBranch('fix/web-base-image-mirror'), mkBranch('origin/main', 'remote')];
    const filtered = applyBranchFilter(DEFAULT_LOG_FILTER, 'fix/web-base-image-mirror').filter;

    assert.equal(resolveSelectedBranchForFilter(filtered, branches)?.name, 'fix/web-base-image-mirror');
    assert.equal(resolveSelectedBranchForFilter(DEFAULT_LOG_FILTER, branches), null);
    assert.equal(
      resolveSelectedBranchForFilter({ ...DEFAULT_LOG_FILTER, branchPreset: 'head' }, branches),
      null
    );

    const pruned = pruneStaleBranchFilter(filtered, new Set(['main', 'origin/main']));
    assert.equal(pruned.changed, true);
    assert.equal(pruned.filter.branchPreset, 'all');
    assert.deepEqual(pruned.filter.branches, []);
  });

  it('balances local and remote branches in collapsed preview and expands all on toggle', () => {
    const locals: ContainedBranchInfo[] = Array.from({ length: 21 }, (_, i) => ({
      name: i === 0 ? 'main' : `fix/local-${i}`,
      fullName: `refs/heads/${i === 0 ? 'main' : `fix/local-${i}`}`,
      type: 'local',
      isCurrent: i === 0,
    }));
    const remotes: ContainedBranchInfo[] = Array.from({ length: 9 }, (_, i) => ({
      name: i === 0 ? 'origin/main' : `origin/fix/remote-${i}`,
      fullName: `refs/remotes/${i === 0 ? 'origin/main' : `origin/fix/remote-${i}`}`,
      type: 'remote',
      remote: 'origin',
    }));
    const all = [...locals, ...remotes];

    const collapsed = selectVisibleContainedBranches(all, false, 12);
    assert.equal(collapsed.visible.length, 12);
    assert.equal(collapsed.hiddenCount, 18);
    assert.equal(collapsed.visible.filter((b) => b.type === 'local').length, 8);
    assert.equal(collapsed.visible.filter((b) => b.type === 'remote').length, 4);
    assert.equal(collapsed.visible[0].name, 'main');
    assert.equal(collapsed.visible[8].name, 'origin/main');

    const expanded = selectVisibleContainedBranches(all, true, 12);
    assert.equal(expanded.visible.length, 30);
    assert.equal(expanded.hiddenCount, 0);

    // When local count is smaller than budget, extra slots go to remote
    const fewLocals = selectVisibleContainedBranches([...locals.slice(0, 3), ...remotes], false, 12);
    assert.equal(fewLocals.visible.length, 12);
    assert.equal(fewLocals.hiddenCount, 0);
  });

  it('reloads commit details on full log refresh even when selected commit hash stays the same', () => {
    // Regression: after merging a branch into current branch, the selected commit stays in the log
    // with the same hash, but its `containedInBranches` now includes the current branch!
    assert.equal(shouldReloadCommitDetailsOnLogLoaded(['096ff369'], ['096ff369'], false), true);
    assert.equal(shouldReloadCommitDetailsOnLogLoaded(['096ff369'], ['newhead1'], false), true);
    assert.equal(shouldReloadCommitDetailsOnLogLoaded(['096ff369'], [], false), false);

    // Pagination (`append: true`) should NOT redundantly reload when selection didn't change
    assert.equal(shouldReloadCommitDetailsOnLogLoaded(['096ff369'], ['096ff369'], true), false);
    assert.equal(shouldReloadCommitDetailsOnLogLoaded([], ['096ff369'], true), true);
  });

  it('finds matching remote branches for a local branch (upstream first, then origin, then other remotes)', () => {
    const localWithUpstream: BranchInfo = {
      ...mkBranch('fix/foo', 'local'),
      upstream: 'upstream/fix/foo-custom',
    };
    const localWithoutUpstream: BranchInfo = mkBranch('feat/bar', 'local');
    const localOnly: BranchInfo = mkBranch('wip/local-only', 'local');

    const remoteOriginFoo: BranchInfo = { ...mkBranch('origin/fix/foo', 'remote'), remote: 'origin' };
    const remoteUpstreamCustom: BranchInfo = {
      ...mkBranch('upstream/fix/foo-custom', 'remote'),
      remote: 'upstream',
    };
    const remoteForkBar: BranchInfo = { ...mkBranch('fork/feat/bar', 'remote'), remote: 'fork' };
    const remoteOriginBar: BranchInfo = { ...mkBranch('origin/feat/bar', 'remote'), remote: 'origin' };

    const all = [
      localWithUpstream,
      localWithoutUpstream,
      localOnly,
      remoteForkBar,
      remoteOriginFoo,
      remoteUpstreamCustom,
      remoteOriginBar,
    ];

    // Upstream comes first, followed by same-name origin remote
    assert.deepEqual(
      findMatchingRemoteBranches(localWithUpstream, all).map((b) => b.name),
      ['upstream/fix/foo-custom', 'origin/fix/foo']
    );
    // Without upstream, origin comes before other remotes
    assert.deepEqual(
      findMatchingRemoteBranches(localWithoutUpstream, all).map((b) => b.name),
      ['origin/feat/bar', 'fork/feat/bar']
    );
    // Local-only branch has no matching remote
    assert.deepEqual(findMatchingRemoteBranches(localOnly, all), []);
    // Remote branch itself never returns remote matches
    assert.deepEqual(findMatchingRemoteBranches(remoteOriginBar, all), []);
  });
});
