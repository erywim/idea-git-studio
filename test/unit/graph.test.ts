import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeCommitGraph } from '../../src/git/graph';

const c = (hash: string, parents: string[], isHead = false) => ({
  hash,
  parents,
  refs: isHead ? [{ type: 'head' as const, name: 'HEAD', fullName: 'HEAD', isCurrent: true }] : [],
});

describe('computeCommitGraph', () => {
  it('keeps linear history in column 0 with single color', () => {
    const rows = computeCommitGraph([
      c('c3', ['c2'], true),
      c('c2', ['c1']),
      c('c1', []),
    ]);

    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((r) => r.column), [0, 0, 0]);
    assert.deepEqual(rows.map((r) => r.colorIndex), [0, 0, 0]);
    assert.equal(rows[0].isHead, true);
    assert.equal(rows[2].isRoot, true);
    assert.equal(rows[2].outgoingEdges.length, 0);
  });

  it('lays out simple branch and merge cleanly', () => {
    const rows = computeCommitGraph([
      c('m1', ['c2', 'f1'], true),
      c('f1', ['c1']),
      c('c2', ['c1']),
      c('c1', []),
    ]);

    assert.equal(rows[0].column, 0);
    assert.equal(rows[0].isMerge, true);
    assert.equal(rows[0].outgoingEdges.length, 2);
    assert.equal(rows[1].column, 1);
    assert.notEqual(rows[1].colorIndex, rows[0].colorIndex);
    assert.equal(rows[2].column, 0);
    // Both lanes converge cleanly into c1 at col 0
    assert.equal(rows[3].column, 0);
    assert.equal(rows[3].incomingEdges.length, 2);
    assert.equal(rows[3].outgoingEdges.length, 0);
  });

  it('handles criss-cross merges without orphan lanes', () => {
    const rows = computeCommitGraph([
      c('tipA', ['a1', 'b1'], true),
      c('tipB', ['b1', 'a1']),
      c('b1', ['base']),
      c('a1', ['base']),
      c('base', []),
    ]);

    assert.equal(rows.length, 5);
    assert.equal(rows[4].column, 0);
    assert.equal(rows[4].outgoingEdges.length, 0);
    assert.ok(rows.every((r) => r.activeLaneCount <= 3));
  });

  it('handles octopus multi-parent merges (3 parents)', () => {
    const rows = computeCommitGraph([
      c('oct', ['p1', 'p2', 'p3'], true),
      c('p3', ['root']),
      c('p2', ['root']),
      c('p1', ['root']),
      c('root', []),
    ]);

    assert.equal(rows[0].isMerge, true);
    assert.equal(rows[0].outgoingEdges.length, 3);
    assert.deepEqual(
      rows[0].outgoingEdges.map((e) => e.toColumn).sort(),
      [0, 1, 2]
    );
    assert.equal(rows[4].column, 0);
    assert.equal(rows[4].incomingEdges.length, 3);
  });

  it('handles multiple independent root commits (orphan branch)', () => {
    const rows = computeCommitGraph([
      c('gh1', ['gh0']),
      c('gh0', []),
      c('m1', ['m0'], true),
      c('m0', []),
    ]);

    assert.equal(rows[1].isRoot, true);
    assert.equal(rows[1].outgoingEdges.length, 0);
    // After gh0 ends, lane 0 is reclaimed for m1
    assert.equal(rows[2].column, 0);
    assert.equal(rows[3].isRoot, true);
  });

  it('marks HEAD via headHash parameter even without ref decoration', () => {
    const rows = computeCommitGraph([c('a', ['b']), c('b', [])], 'b');
    assert.equal(rows[0].isHead, false);
    assert.equal(rows[1].isHead, true);
  });
});
