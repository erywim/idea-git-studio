import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BlameLineInfo } from '../../src/git/blame';
import {
  computeBlameGutterWidthPx,
  computeSymbolAuthorAttribution,
  extractFallbackSymbols,
  formatBlameDateTime,
  formatBlameGutterDate,
  getDisplayWidth,
  truncateByDisplayWidth,
} from '../../src/git/codeAuthor';

function mkLine(
  lineNumber: number,
  hash: string,
  author: string,
  authorTime: number,
  summary: string,
  filename = 'src/git/dateFormat.ts',
  isUncommitted = false
): BlameLineInfo {
  return {
    lineNumber,
    hash,
    shortHash: isUncommitted ? '未提交' : hash.slice(0, 7),
    isUncommitted,
    author,
    authorMail: `${author}@example.com`,
    authorTime,
    summary,
    filename,
    ageBucket: 5,
    isGroupStart: true,
  };
}

describe('codeAuthor attribution & fallback symbol extractor', () => {
  it('computes single-author and multi-author attribution with newest-first commit records', () => {
    const tOld = 1766000000;
    const tNew = 1766154720;
    const blameLines: BlameLineInfo[] = [
      mkLine(21, '406671a300000000000000000000000000000000', 'erywim', tOld, 'feat(git): initial CLI'),
      mkLine(22, '406671a300000000000000000000000000000000', 'erywim', tOld, 'feat(git): initial CLI'),
      mkLine(23, '406671a300000000000000000000000000000000', 'erywim', tOld, 'feat(git): initial CLI'),
      mkLine(24, '9988776600000000000000000000000000000000', 'alice', tNew, 'fix(date): handle edge case'),
      mkLine(25, '0000000000000000000000000000000000000000', '未提交的更改', 0, '本地修改', 'src/git/dateFormat.ts', true),
    ];

    const attr = computeSymbolAuthorAttribution(
      { name: 'formatIdeaDate', kind: 'Function', startLine: 21, endLine: 25, selectionLine: 21 },
      blameLines
    );
    assert.ok(attr);
    // erywim touched 3 lines vs alice 1 line -> primary is erywim, +1 other contributor
    assert.equal(attr.primaryAuthor, 'erywim');
    assert.equal(attr.otherAuthorsCount, 1);
    assert.equal(attr.label, 'erywim +1');
    assert.equal(attr.hasUncommitted, true);
    // Latest commit is alice's newer commit; commits sorted newest-first
    assert.equal(attr.commits.length, 2);
    assert.equal(attr.latestCommit?.shortHash, '9988776');
    assert.equal(attr.commits[0].author, 'alice');
    assert.equal(attr.commits[1].author, 'erywim');
    assert.equal(attr.commits[1].lineCount, 3);
  });

  it('handles uncommitted-only symbols cleanly', () => {
    const blameLines: BlameLineInfo[] = [
      mkLine(1, '0000000000000000000000000000000000000000', '未提交的更改', 0, '本地修改', 'new.ts', true),
      mkLine(2, '0000000000000000000000000000000000000000', '未提交的更改', 0, '本地修改', 'new.ts', true),
    ];
    const attr = computeSymbolAuthorAttribution(
      { name: 'draftFn', kind: 'Function', startLine: 1, endLine: 2, selectionLine: 1 },
      blameLines
    );
    assert.ok(attr);
    assert.equal(attr.label, '本地修改');
    assert.equal(attr.latestCommit, null);
    assert.deepEqual(attr.commits, []);
  });

  it('extracts fallback symbols for Go methods/structs and TypeScript functions/classes', () => {
    const goCode = [
      'package config',
      '',
      'type Feishu struct {',
      '  AppID string',
      '}',
      '',
      '// approvalEnabled comment',
      'func (f Feishu) approvalEnabled() bool {',
      '  return true',
      '}',
      '',
      'func (f Feishu) validateApproval() error {',
      '  return nil',
      '}',
    ].join('\n');

    const goSyms = extractFallbackSymbols(goCode, 'go');
    assert.deepEqual(
      goSyms.map((s) => [s.name, s.selectionLine]),
      [
        ['Feishu', 3],
        ['approvalEnabled', 8],
        ['validateApproval', 12],
      ]
    );

    const tsCode = [
      'export interface Demo {}',
      'export function formatIdeaDate(ts: number): string {',
      '  return String(ts);',
      '}',
    ].join('\n');
    const tsSyms = extractFallbackSymbols(tsCode, 'typescript');
    assert.deepEqual(
      tsSyms.map((s) => [s.name, s.selectionLine]),
      [
        ['Demo', 1],
        ['formatIdeaDate', 2],
      ]
    );
  });

  it('formats IDEA blame gutter date, inline datetime, and CJK-aware author widths cleanly', () => {
    const ts = Math.floor(new Date(2026, 11, 19, 22, 32, 0).getTime() / 1000);
    assert.equal(formatBlameGutterDate(ts), '2026/12/19');
    assert.equal(formatBlameDateTime(ts), '2026/12/19 22:32');
    assert.equal(truncateByDisplayWidth('yuhang', 10), 'yuhang');
    assert.equal(truncateByDisplayWidth('李国鑫', 10), '李国鑫');
    assert.equal(truncateByDisplayWidth('veryLongAuthorName', 10), 'veryLongAu…');
    assert.equal(truncateByDisplayWidth('一个非常长的中文名字', 10), '一个非常长…');
    assert.equal(getDisplayWidth('yuhang'), 6);
    assert.equal(getDisplayWidth('李国鑫'), 6);
    assert.equal(computeBlameGutterWidthPx(['yuhang', '李国鑫']), 120);
    assert.equal(computeBlameGutterWidthPx(['veryLongAuthorName']), 144);
  });
});
