import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSingleHunkPatch,
  computeFileDiff,
  computeInlineWordDiff,
  computeThreeWayMerge,
  detectLanguage,
  parseConflictMarkers,
} from '../../src/git/diffEngine';

describe('diffEngine', () => {
  it('computes additions, deletions, and paired modifications with word-level inline diff', () => {
    const left = ['const a = 1;', 'const b = foo(oldName);', 'const c = 3;', 'old line'].join('\n');
    const right = ['const a = 1;', 'const b = foo(newName);', 'const c = 3;', 'new line 1', 'new line 2'].join('\n');

    const diff = computeFileDiff(left, right);
    assert.equal(diff.additions, 3);
    assert.equal(diff.deletions, 2);
    assert.equal(diff.hunks.length, 2);

    const modLine = diff.lines[1];
    assert.equal(modLine.type, 'modified');
    assert.ok(modLine.leftSegments?.some((s) => s.changed && s.text === 'oldName'));
    assert.ok(modLine.rightSegments?.some((s) => s.changed && s.text === 'newName'));
  });

  it('respects all whitespace comparison modes', () => {
    const left = '  const x = 1;\n\nconst y = 2;\n';
    const right = 'const x = 1;\nconst y =   2;\n';

    assert.ok(computeFileDiff(left, right, 'none').hunks.length > 0);
    assert.equal(computeFileDiff('  abc  ', 'abc', 'trim').hunks.length, 0);
    assert.equal(computeFileDiff('const y = 2;', 'const y =   2;', 'ignore-all').hunks.length, 0);
    assert.equal(computeFileDiff(left, right, 'ignore-all-and-empty').hunks.length, 0);
  });

  it('computes clean inline word diff for Chinese and ASCII identifiers', () => {
    const { leftSegments, rightSegments } = computeInlineWordDiff('你好 世界 hello', '你好 IDEA hello');
    assert.ok(leftSegments.some((s) => s.changed && s.text === '世界'));
    assert.ok(rightSegments.some((s) => s.changed && s.text === 'IDEA'));
  });

  it('builds a valid single-hunk unified patch', () => {
    const left = ['line1', 'line2', 'line3', 'line4', 'line5'].join('\n');
    const right = ['line1', 'line2-mod', 'line3', 'line4', 'line5-mod'].join('\n');
    const diff = computeFileDiff(left, right);
    assert.equal(diff.hunks.length, 2);

    const patch = buildSingleHunkPatch('demo.txt', left, right, diff.hunks[0], false);
    assert.ok(patch.includes('--- a/demo.txt'));
    assert.ok(patch.includes('+++ b/demo.txt'));
    assert.ok(patch.includes('-line2'));
    assert.ok(patch.includes('+line2-mod'));
    assert.ok(!patch.includes('line5-mod'));
  });

  it('performs 3-way merge distinguishing yours, theirs, both-same, and conflict chunks', () => {
    const base = ['a', 'b', 'c', 'mid', 'd', 'e', 'f'].join('\n');
    const yours = ['a-yours', 'b', 'c-same', 'mid', 'd', 'e-yours', 'f'].join('\n');
    const theirs = ['a', 'b', 'c-same', 'mid', 'd-theirs', 'e-theirs', 'f'].join('\n');

    const chunks = computeThreeWayMerge(base, yours, theirs);
    const kinds = chunks.map((ch) => ch.kind);
    assert.ok(kinds.includes('yours'));
    assert.ok(kinds.includes('both-same'));
    assert.ok(kinds.includes('conflict'));

    const conflict = chunks.find((ch) => ch.kind === 'conflict')!;
    assert.equal(conflict.resolved, false);
    assert.deepEqual(conflict.yoursLines, ['d', 'e-yours']);
    assert.deepEqual(conflict.theirsLines, ['d-theirs', 'e-theirs']);
  });

  it('parses raw Git conflict markers including diff3 base section', () => {
    const content = [
      'top',
      '<<<<<<< HEAD',
      'ours',
      '||||||| base',
      'orig',
      '=======',
      'theirs',
      '>>>>>>> feature',
      'bottom',
    ].join('\n');

    const chunks = parseConflictMarkers(content);
    assert.equal(chunks.length, 3);
    assert.equal(chunks[1].kind, 'conflict');
    assert.deepEqual(chunks[1].yoursLines, ['ours']);
    assert.deepEqual(chunks[1].baseLines, ['orig']);
    assert.deepEqual(chunks[1].theirsLines, ['theirs']);
  });

  it('detects common languages by file extension', () => {
    assert.equal(detectLanguage('src/App.tsx'), 'typescript');
    assert.equal(detectLanguage('Main.java'), 'java');
    assert.equal(detectLanguage('Dockerfile'), 'dockerfile');
    assert.equal(detectLanguage('README.md'), 'markdown');
  });
});
