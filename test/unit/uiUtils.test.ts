import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BranchInfo } from '../../src/protocol/messages';
import {
  computeEditorLineHeight,
  extractTokenPalette,
  stripJsonCommentsAndTrailingCommas,
} from '../../src/services/editorThemeParser';
import { buildBranchTree } from '../../webview/src/utils/branchTree';
import { buildFileTree, collectFilePaths, collectFolderIds } from '../../webview/src/utils/fileTree';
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
