import type { MergeChunk } from '../../../src/protocol/messages';

export type SideActionKind = 'applied' | 'ignored';
export type MergeInsertPosition = 'replace' | 'above' | 'below';

export interface InteractiveMergeChunk extends MergeChunk {
  leftResolved: boolean;
  rightResolved: boolean;
  leftAction?: SideActionKind;
  rightAction?: SideActionKind;
}

export const DEFAULT_MERGE_RATIOS: readonly [number, number, number] = [0.32, 0.36, 0.32];
const MIN_PANE_RATIO = 0.12;

export function initInteractiveChunks(chunks: MergeChunk[]): InteractiveMergeChunk[] {
  return chunks.map((c) => {
    if (c.kind === 'equal') {
      return { ...c, resolved: true, leftResolved: true, rightResolved: true };
    }
    if (c.kind === 'yours') {
      return {
        ...c,
        leftResolved: c.resolved,
        rightResolved: true,
        leftAction: c.resolved ? 'applied' : undefined,
      };
    }
    if (c.kind === 'theirs') {
      return {
        ...c,
        leftResolved: true,
        rightResolved: c.resolved,
        rightAction: c.resolved ? 'applied' : undefined,
      };
    }
    return {
      ...c,
      leftResolved: c.resolved,
      rightResolved: c.resolved,
      leftAction: c.resolved ? 'applied' : undefined,
      rightAction: c.resolved ? 'applied' : undefined,
    };
  });
}

export function containsLineBlock(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0) {
    return true;
  }
  if (needle.length > haystack.length) {
    return false;
  }
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

function hasAppliedSideContent(resultLines: string[], sideLines: string[], baseLines: string[]): boolean {
  if (sideLines.length > 0) {
    return containsLineBlock(resultLines, sideLines);
  }
  // Applied change was a deletion (sideLines empty)
  if (baseLines.length > 0 && containsLineBlock(resultLines, baseLines)) {
    return false;
  }
  return resultLines.length === 0;
}

export function canInsertRelativeForSide(
  chunk: InteractiveMergeChunk,
  side: 'left' | 'right'
): boolean {
  const otherApplied = side === 'left' ? chunk.rightAction === 'applied' : chunk.leftAction === 'applied';
  const sideLines = side === 'left' ? chunk.yoursLines : chunk.theirsLines;
  return (
    sideLines.length > 0 &&
    chunk.resultLines.length > 0 &&
    (otherApplied || chunk.resolution === 'manual')
  );
}

export function applySideToChunk(
  chunk: InteractiveMergeChunk,
  side: 'left' | 'right',
  mode: 'apply' | 'ignore',
  insertPos: MergeInsertPosition = 'below'
): InteractiveMergeChunk {
  if (mode === 'ignore') {
    const nextLeftResolved = side === 'left' ? true : chunk.leftResolved;
    const nextRightResolved = side === 'right' ? true : chunk.rightResolved;
    return {
      ...chunk,
      leftResolved: nextLeftResolved,
      rightResolved: nextRightResolved,
      leftAction: side === 'left' ? 'ignored' : chunk.leftAction,
      rightAction: side === 'right' ? 'ignored' : chunk.rightAction,
      resolved: nextLeftResolved && nextRightResolved,
      resolution: chunk.resolution === 'none' ? 'ignored' : chunk.resolution,
    };
  }

  const sideLines = side === 'left' ? chunk.yoursLines : chunk.theirsLines;
  const relative = canInsertRelativeForSide(chunk, side);
  let nextResultLines: string[];

  if (relative) {
    nextResultLines =
      insertPos === 'above'
        ? [...sideLines, ...chunk.resultLines]
        : [...chunk.resultLines, ...sideLines];
  } else {
    nextResultLines = [...sideLines];
  }

  const nextLeftResolved = side === 'left' ? true : chunk.leftResolved;
  const nextRightResolved = side === 'right' ? true : chunk.rightResolved;
  const nextLeftAction: SideActionKind | undefined = side === 'left' ? 'applied' : chunk.leftAction;
  const nextRightAction: SideActionKind | undefined = side === 'right' ? 'applied' : chunk.rightAction;

  let resolution: MergeChunk['resolution'];
  if (nextLeftAction === 'applied' && nextRightAction === 'applied') {
    resolution = side === 'right' && insertPos === 'above' ? 'both-ty' : 'both-yt';
  } else {
    resolution = side === 'left' ? 'yours' : 'theirs';
  }

  return {
    ...chunk,
    resultLines: nextResultLines,
    leftResolved: nextLeftResolved,
    rightResolved: nextRightResolved,
    leftAction: nextLeftAction,
    rightAction: nextRightAction,
    resolved: nextLeftResolved && nextRightResolved,
    resolution,
  };
}

export function reconcileManualEdit(
  chunk: InteractiveMergeChunk,
  newText: string
): InteractiveMergeChunk {
  const newLines = newText === '' ? [] : newText.split('\n');
  let nextLeftResolved = chunk.leftResolved;
  let nextLeftAction = chunk.leftAction;
  let nextRightResolved = chunk.rightResolved;
  let nextRightAction = chunk.rightAction;

  if (
    (chunk.kind === 'yours' || chunk.kind === 'conflict') &&
    chunk.leftAction === 'applied' &&
    !hasAppliedSideContent(newLines, chunk.yoursLines, chunk.baseLines)
  ) {
    nextLeftResolved = false;
    nextLeftAction = undefined;
  }

  if (
    (chunk.kind === 'theirs' || chunk.kind === 'conflict') &&
    chunk.rightAction === 'applied' &&
    !hasAppliedSideContent(newLines, chunk.theirsLines, chunk.baseLines)
  ) {
    nextRightResolved = false;
    nextRightAction = undefined;
  }

  const allResolved = nextLeftResolved && nextRightResolved;

  return {
    ...chunk,
    resultLines: newLines,
    leftResolved: nextLeftResolved,
    rightResolved: nextRightResolved,
    leftAction: nextLeftAction,
    rightAction: nextRightAction,
    resolved: allResolved,
    resolution: 'manual',
  };
}

export function computeThreePaneRatios(
  start: readonly [number, number, number],
  divider: 'left' | 'right',
  deltaPx: number,
  usableWidth: number
): [number, number, number] {
  if (usableWidth <= 0) {
    return [start[0], start[1], start[2]];
  }
  const deltaRatio = deltaPx / usableWidth;
  if (divider === 'left') {
    const pairSum = start[0] + start[1];
    const nextLeft = Math.max(MIN_PANE_RATIO, Math.min(pairSum - MIN_PANE_RATIO, start[0] + deltaRatio));
    return [nextLeft, pairSum - nextLeft, start[2]];
  }
  const pairSum = start[1] + start[2];
  const nextCenter = Math.max(MIN_PANE_RATIO, Math.min(pairSum - MIN_PANE_RATIO, start[1] + deltaRatio));
  return [start[0], nextCenter, pairSum - nextCenter];
}

/**
 * Finds the next or previous unresolved interactive chunk after `anchorChunkId`,
 * wrapping around cleanly. Falls back to all interactive chunks once all are resolved.
 */
export function findNextConflictChunkId(
  chunks: InteractiveMergeChunk[],
  anchorChunkId: string | null,
  direction: 1 | -1
): string | null {
  const unresolved = chunks.filter((c) => c.kind !== 'equal' && !c.resolved);
  const pool = unresolved.length > 0 ? unresolved : chunks.filter((c) => c.kind !== 'equal');
  if (pool.length === 0) {
    return null;
  }
  if (!anchorChunkId) {
    return direction === 1 ? pool[0].id : pool[pool.length - 1].id;
  }

  const anchorOrder = chunks.findIndex((c) => c.id === anchorChunkId);
  if (anchorOrder < 0) {
    return direction === 1 ? pool[0].id : pool[pool.length - 1].id;
  }

  if (direction === 1) {
    const after = pool.find((c) => chunks.findIndex((x) => x.id === c.id) > anchorOrder);
    return (after ?? pool[0]).id;
  }
  for (let i = pool.length - 1; i >= 0; i--) {
    if (chunks.findIndex((x) => x.id === pool[i].id) < anchorOrder) {
      return pool[i].id;
    }
  }
  return pool[pool.length - 1].id;
}
