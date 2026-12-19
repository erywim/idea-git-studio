import path from 'node:path';
import type {
  DiffHunk,
  DiffLine,
  DiffWhitespaceMode,
  InlineSegment,
  MergeChunk,
} from '../protocol/messages';

export interface ComputedDiff {
  lines: DiffLine[];
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

interface RawEditOp {
  kind: 'equal' | 'delete' | 'insert';
  leftIndex?: number;
  rightIndex?: number;
}

export function splitLines(content: string): string[] {
  if (content === '') {
    return [];
  }
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function normalizeForComparison(line: string, mode: DiffWhitespaceMode): string {
  switch (mode) {
    case 'none':
      return line;
    case 'trim':
      return line.trim();
    case 'ignore-all':
    case 'ignore-all-and-empty':
      return line.replace(/\s+/g, '');
  }
}

/**
 * Myers O(ND) diff algorithm on string arrays.
 * Falls back to prefix/suffix trim + simple diff if edit distance exceeds guard threshold
 * so giant generated files never freeze the extension host.
 */
function myersDiff(leftKeys: string[], rightKeys: string[]): RawEditOp[] {
  const n = leftKeys.length;
  const m = rightKeys.length;

  // Strip common prefix and suffix for speed
  let prefix = 0;
  while (prefix < n && prefix < m && leftKeys[prefix] === rightKeys[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    leftKeys[n - 1 - suffix] === rightKeys[m - 1 - suffix]
  ) {
    suffix++;
  }

  const ops: RawEditOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ kind: 'equal', leftIndex: i, rightIndex: i });
  }

  const midN = n - prefix - suffix;
  const midM = m - prefix - suffix;

  if (midN === 0) {
    for (let j = 0; j < midM; j++) {
      ops.push({ kind: 'insert', rightIndex: prefix + j });
    }
  } else if (midM === 0) {
    for (let i = 0; i < midN; i++) {
      ops.push({ kind: 'delete', leftIndex: prefix + i });
    }
  } else {
    const maxD = Math.min(midN + midM, 4000);
    const offset = maxD;
    const v = new Int32Array(2 * maxD + 1);
    const trace: Int32Array[] = [];
    let foundD = -1;

    for (let d = 0; d <= maxD; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x: number;
        if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
          x = v[offset + k + 1];
        } else {
          x = v[offset + k - 1] + 1;
        }
        let y = x - k;
        while (x < midN && y < midM && leftKeys[prefix + x] === rightKeys[prefix + y]) {
          x++;
          y++;
        }
        v[offset + k] = x;
        if (x >= midN && y >= midM) {
          foundD = d;
          break;
        }
      }
      if (foundD !== -1) {
        break;
      }
    }

    if (foundD === -1) {
      // Fallback for extremely large edit distances
      for (let i = 0; i < midN; i++) {
        ops.push({ kind: 'delete', leftIndex: prefix + i });
      }
      for (let j = 0; j < midM; j++) {
        ops.push({ kind: 'insert', rightIndex: prefix + j });
      }
    } else {
      const midOps: RawEditOp[] = [];
      let x = midN;
      let y = midM;

      for (let d = foundD; d > 0; d--) {
        const prevV = trace[d];
        const k = x - y;
        let prevK: number;
        if (k === -d || (k !== d && prevV[offset + k - 1] < prevV[offset + k + 1])) {
          prevK = k + 1;
        } else {
          prevK = k - 1;
        }
        const prevX = prevV[offset + prevK];
        const prevY = prevX - prevK;

        while (x > prevX && y > prevY) {
          midOps.push({
            kind: 'equal',
            leftIndex: prefix + x - 1,
            rightIndex: prefix + y - 1,
          });
          x--;
          y--;
        }

        if (x === prevX) {
          midOps.push({ kind: 'insert', rightIndex: prefix + prevY });
        } else {
          midOps.push({ kind: 'delete', leftIndex: prefix + prevX });
        }
        x = prevX;
        y = prevY;
      }

      while (x > 0 && y > 0) {
        midOps.push({
          kind: 'equal',
          leftIndex: prefix + x - 1,
          rightIndex: prefix + y - 1,
        });
        x--;
        y--;
      }

      midOps.reverse();
      ops.push(...midOps);
    }
  }

  for (let s = 0; s < suffix; s++) {
    ops.push({
      kind: 'equal',
      leftIndex: n - suffix + s,
      rightIndex: m - suffix + s,
    });
  }

  return ops;
}

/**
 * Tokenizes a single line into words, whitespace runs, and punctuation
 * for clean IDEA-style intra-line diff highlighting.
 */
function tokenizeLine(line: string): string[] {
  const tokens = line.match(/[A-Za-z0-9_$\u4e00-\u9fff]+|\s+|[^\sA-Za-z0-9_$\u4e00-\u9fff]/g);
  return tokens ?? [];
}

function mergeSegments(segments: InlineSegment[]): InlineSegment[] {
  const merged: InlineSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) {
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev && prev.changed === seg.changed) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export function computeInlineWordDiff(
  leftText: string,
  rightText: string
): { leftSegments: InlineSegment[]; rightSegments: InlineSegment[] } {
  if (leftText === rightText) {
    return {
      leftSegments: leftText ? [{ text: leftText, changed: false }] : [],
      rightSegments: rightText ? [{ text: rightText, changed: false }] : [],
    };
  }
  // Guard very long minified lines
  if (leftText.length > 2000 || rightText.length > 2000) {
    return {
      leftSegments: leftText ? [{ text: leftText, changed: true }] : [],
      rightSegments: rightText ? [{ text: rightText, changed: true }] : [],
    };
  }

  const leftTokens = tokenizeLine(leftText);
  const rightTokens = tokenizeLine(rightText);
  const ops = myersDiff(leftTokens, rightTokens);

  const leftSegments: InlineSegment[] = [];
  const rightSegments: InlineSegment[] = [];

  for (const op of ops) {
    if (op.kind === 'equal') {
      const tok = leftTokens[op.leftIndex!];
      leftSegments.push({ text: tok, changed: false });
      rightSegments.push({ text: tok, changed: false });
    } else if (op.kind === 'delete') {
      leftSegments.push({ text: leftTokens[op.leftIndex!], changed: true });
    } else {
      rightSegments.push({ text: rightTokens[op.rightIndex!], changed: true });
    }
  }

  return {
    leftSegments: mergeSegments(leftSegments),
    rightSegments: mergeSegments(rightSegments),
  };
}

/**
 * Computes full IDEA-style side-by-side & hunk-structured diff between left and right text.
 */
export function computeFileDiff(
  leftContent: string,
  rightContent: string,
  whitespaceMode: DiffWhitespaceMode = 'none'
): ComputedDiff {
  const leftLines = splitLines(leftContent);
  const rightLines = splitLines(rightContent);

  if (whitespaceMode === 'ignore-all-and-empty') {
    return computeIgnoreEmptyDiff(leftLines, rightLines);
  }

  const leftKeys = leftLines.map((l) => normalizeForComparison(l, whitespaceMode));
  const rightKeys = rightLines.map((l) => normalizeForComparison(l, whitespaceMode));
  const ops = myersDiff(leftKeys, rightKeys);

  return assembleRowsAndHunks(ops, leftLines, rightLines);
}

function computeIgnoreEmptyDiff(leftLines: string[], rightLines: string[]): ComputedDiff {
  const leftNonEmptyIdx: number[] = [];
  const leftKeys: string[] = [];
  for (let i = 0; i < leftLines.length; i++) {
    const key = leftLines[i].replace(/\s+/g, '');
    if (key.length > 0) {
      leftNonEmptyIdx.push(i);
      leftKeys.push(key);
    }
  }

  const rightNonEmptyIdx: number[] = [];
  const rightKeys: string[] = [];
  for (let j = 0; j < rightLines.length; j++) {
    const key = rightLines[j].replace(/\s+/g, '');
    if (key.length > 0) {
      rightNonEmptyIdx.push(j);
      rightKeys.push(key);
    }
  }

  const compactOps = myersDiff(leftKeys, rightKeys);
  const expandedOps: RawEditOp[] = [];
  let li = 0;
  let ri = 0;

  const flushBlankLines = (targetL: number, targetR: number): void => {
    while (li < targetL && ri < targetR) {
      expandedOps.push({ kind: 'equal', leftIndex: li++, rightIndex: ri++ });
    }
    while (li < targetL) {
      expandedOps.push({ kind: 'equal', leftIndex: li++, rightIndex: undefined });
    }
    while (ri < targetR) {
      expandedOps.push({ kind: 'equal', leftIndex: undefined, rightIndex: ri++ });
    }
  };

  for (const op of compactOps) {
    if (op.kind === 'equal') {
      const targetL = leftNonEmptyIdx[op.leftIndex!];
      const targetR = rightNonEmptyIdx[op.rightIndex!];
      flushBlankLines(targetL, targetR);
      expandedOps.push({ kind: 'equal', leftIndex: li++, rightIndex: ri++ });
    } else if (op.kind === 'delete') {
      const targetL = leftNonEmptyIdx[op.leftIndex!];
      flushBlankLines(targetL, ri);
      expandedOps.push({ kind: 'delete', leftIndex: li++ });
    } else {
      const targetR = rightNonEmptyIdx[op.rightIndex!];
      flushBlankLines(li, targetR);
      expandedOps.push({ kind: 'insert', rightIndex: ri++ });
    }
  }
  flushBlankLines(leftLines.length, rightLines.length);

  return assembleRowsAndHunks(expandedOps, leftLines, rightLines);
}

function assembleRowsAndHunks(
  ops: RawEditOp[],
  leftLines: string[],
  rightLines: string[]
): ComputedDiff {
  const lines: DiffLine[] = [];
  const hunks: DiffHunk[] = [];
  let additions = 0;
  let deletions = 0;

  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.kind === 'equal') {
      lines.push({
        type: 'context',
        leftLineNumber: op.leftIndex !== undefined ? op.leftIndex + 1 : undefined,
        rightLineNumber: op.rightIndex !== undefined ? op.rightIndex + 1 : undefined,
        leftText: op.leftIndex !== undefined ? leftLines[op.leftIndex] : undefined,
        rightText: op.rightIndex !== undefined ? rightLines[op.rightIndex] : undefined,
      });
      idx++;
      continue;
    }

    // Group contiguous deletes & inserts into one change block (hunk)
    const deletedIndices: number[] = [];
    const insertedIndices: number[] = [];
    while (idx < ops.length && ops[idx].kind !== 'equal') {
      if (ops[idx].kind === 'delete') {
        deletedIndices.push(ops[idx].leftIndex!);
      } else {
        insertedIndices.push(ops[idx].rightIndex!);
      }
      idx++;
    }

    deletions += deletedIndices.length;
    additions += insertedIndices.length;

    const rowStart = lines.length;
    const isModifiedBlock = deletedIndices.length > 0 && insertedIndices.length > 0;
    const pairedCount = Math.max(deletedIndices.length, insertedIndices.length);

    for (let k = 0; k < pairedCount; k++) {
      const lIdx = deletedIndices[k];
      const rIdx = insertedIndices[k];

      if (lIdx !== undefined && rIdx !== undefined) {
        const lText = leftLines[lIdx];
        const rText = rightLines[rIdx];
        const { leftSegments, rightSegments } = computeInlineWordDiff(lText, rText);
        lines.push({
          type: 'modified',
          leftLineNumber: lIdx + 1,
          rightLineNumber: rIdx + 1,
          leftText: lText,
          rightText: rText,
          leftSegments,
          rightSegments,
        });
      } else if (lIdx !== undefined) {
        lines.push({
          type: 'deleted',
          leftLineNumber: lIdx + 1,
          leftText: leftLines[lIdx],
        });
      } else if (rIdx !== undefined) {
        lines.push({
          type: 'added',
          rightLineNumber: rIdx + 1,
          rightText: rightLines[rIdx],
        });
      }
    }

    const rowEnd = lines.length - 1;
    const leftStart =
      deletedIndices.length > 0
        ? deletedIndices[0] + 1
        : findAnchorLine(lines, rowStart, 'left');
    const rightStart =
      insertedIndices.length > 0
        ? insertedIndices[0] + 1
        : findAnchorLine(lines, rowStart, 'right');

    hunks.push({
      id: `hunk-${hunks.length + 1}`,
      kind: isModifiedBlock
        ? 'modified'
        : insertedIndices.length > 0
          ? 'added'
          : 'deleted',
      leftStart,
      leftCount: deletedIndices.length,
      rightStart,
      rightCount: insertedIndices.length,
      rowStart,
      rowEnd,
    });
  }

  return { lines, hunks, additions, deletions };
}

function findAnchorLine(lines: DiffLine[], rowStart: number, side: 'left' | 'right'): number {
  for (let i = rowStart - 1; i >= 0; i--) {
    const num = side === 'left' ? lines[i].leftLineNumber : lines[i].rightLineNumber;
    if (num !== undefined) {
      return num + 1;
    }
  }
  return 1;
}

/**
 * Generates a valid unified diff patch targeting a single DiffHunk so users can
 * stage, unstage, or revert individual change blocks right from IDEA Diff View.
 */
export function buildSingleHunkPatch(
  filePath: string,
  leftContent: string,
  rightContent: string,
  hunk: DiffHunk,
  reverse = false
): string {
  const leftLines = splitLines(leftContent);
  const rightLines = splitLines(rightContent);

  const CONTEXT = 3;
  const oldStart0 = hunk.leftCount > 0 ? hunk.leftStart - 1 : Math.max(0, hunk.leftStart - 1);
  const newStart0 = hunk.rightCount > 0 ? hunk.rightStart - 1 : Math.max(0, hunk.rightStart - 1);

  const ctxBefore = Math.min(CONTEXT, oldStart0, newStart0);
  const oldEnd0 = oldStart0 + hunk.leftCount;
  const newEnd0 = newStart0 + hunk.rightCount;
  const ctxAfter = Math.min(CONTEXT, leftLines.length - oldEnd0, rightLines.length - newEnd0);

  const body: string[] = [];
  for (let i = oldStart0 - ctxBefore; i < oldStart0; i++) {
    body.push(` ${leftLines[i]}`);
  }

  if (!reverse) {
    for (let i = oldStart0; i < oldEnd0; i++) {
      body.push(`-${leftLines[i]}`);
    }
    for (let j = newStart0; j < newEnd0; j++) {
      body.push(`+${rightLines[j]}`);
    }
  } else {
    for (let j = newStart0; j < newEnd0; j++) {
      body.push(`-${rightLines[j]}`);
    }
    for (let i = oldStart0; i < oldEnd0; i++) {
      body.push(`+${leftLines[i]}`);
    }
  }

  for (let i = oldEnd0; i < oldEnd0 + ctxAfter; i++) {
    body.push(` ${leftLines[i]}`);
  }

  const aStart = reverse ? newStart0 - ctxBefore + 1 : oldStart0 - ctxBefore + 1;
  const aCount = (reverse ? hunk.rightCount : hunk.leftCount) + ctxBefore + ctxAfter;
  const bStart = reverse ? oldStart0 - ctxBefore + 1 : newStart0 - ctxBefore + 1;
  const bCount = (reverse ? hunk.leftCount : hunk.rightCount) + ctxBefore + ctxAfter;

  const headerA = aCount === 0 ? `${Math.max(0, aStart - 1)},0` : `${aStart},${aCount}`;
  const headerB = bCount === 0 ? `${Math.max(0, bStart - 1)},0` : `${bStart},${bCount}`;

  return [
    `diff --git a/${filePath} b/${filePath}`,
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${headerA} +${headerB} @@`,
    ...body,
    '',
  ].join('\n');
}

/* ==================== Three-Way Merge Engine ==================== */

interface BaseRegionChange {
  baseStart: number;
  baseEnd: number;
  lines: string[];
}

function extractChangesAgainstBase(baseLines: string[], sideLines: string[]): BaseRegionChange[] {
  const ops = myersDiff(baseLines, sideLines);
  const changes: BaseRegionChange[] = [];
  let i = 0;
  let baseCursor = 0;

  while (i < ops.length) {
    if (ops[i].kind === 'equal') {
      baseCursor = ops[i].leftIndex! + 1;
      i++;
      continue;
    }

    const startBase = baseCursor;
    let endBase = baseCursor;
    const inserted: string[] = [];

    while (i < ops.length && ops[i].kind !== 'equal') {
      if (ops[i].kind === 'delete') {
        endBase = ops[i].leftIndex! + 1;
      } else {
        inserted.push(sideLines[ops[i].rightIndex!]);
      }
      i++;
    }
    baseCursor = endBase;
    changes.push({ baseStart: startBase, baseEnd: endBase, lines: inserted });
  }
  return changes;
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

/**
 * Performs a 3-way merge of (base, yours, theirs) into IntelliJ IDEA Three-Pane MergeChunks.
 */
export function computeThreeWayMerge(
  baseText: string,
  yoursText: string,
  theirsText: string
): MergeChunk[] {
  const baseLines = splitLines(baseText);
  const yoursLines = splitLines(yoursText);
  const theirsLines = splitLines(theirsText);

  const yChanges = extractChangesAgainstBase(baseLines, yoursLines);
  const tChanges = extractChangesAgainstBase(baseLines, theirsLines);

  // Merge overlapping/touching base intervals from both sides
  interface Interval {
    baseStart: number;
    baseEnd: number;
    hasYours: boolean;
    hasTheirs: boolean;
  }

  const rawIntervals: Interval[] = [
    ...yChanges.map((c) => ({
      baseStart: c.baseStart,
      baseEnd: c.baseEnd,
      hasYours: true,
      hasTheirs: false,
    })),
    ...tChanges.map((c) => ({
      baseStart: c.baseStart,
      baseEnd: c.baseEnd,
      hasYours: false,
      hasTheirs: true,
    })),
  ].sort((a, b) => a.baseStart - b.baseStart || a.baseEnd - b.baseEnd);

  const mergedIntervals: Interval[] = [];
  for (const iv of rawIntervals) {
    const prev = mergedIntervals[mergedIntervals.length - 1];
    if (prev && iv.baseStart <= prev.baseEnd) {
      prev.baseEnd = Math.max(prev.baseEnd, iv.baseEnd);
      prev.hasYours = prev.hasYours || iv.hasYours;
      prev.hasTheirs = prev.hasTheirs || iv.hasTheirs;
    } else {
      mergedIntervals.push({ ...iv });
    }
  }

  const reconstructSide = (
    changes: BaseRegionChange[],
    baseStart: number,
    baseEnd: number
  ): string[] => {
    const out: string[] = [];
    let cursor = baseStart;
    for (const c of changes) {
      if (c.baseEnd < baseStart || (c.baseEnd === baseStart && c.baseStart < baseStart)) {
        continue;
      }
      if (c.baseStart > baseEnd || (c.baseStart === baseEnd && c.baseEnd > baseEnd)) {
        break;
      }
      if (c.baseStart > cursor) {
        out.push(...baseLines.slice(cursor, c.baseStart));
      }
      out.push(...c.lines);
      cursor = c.baseEnd;
    }
    if (cursor < baseEnd) {
      out.push(...baseLines.slice(cursor, baseEnd));
    }
    return out;
  };

  const chunks: MergeChunk[] = [];
  let basePos = 0;
  let yoursLineNo = 1;
  let theirsLineNo = 1;
  let chunkSeq = 0;

  for (const iv of mergedIntervals) {
    if (iv.baseStart > basePos) {
      const eqLines = baseLines.slice(basePos, iv.baseStart);
      chunks.push({
        id: `mc-${++chunkSeq}`,
        kind: 'equal',
        baseLines: eqLines,
        yoursLines: eqLines,
        theirsLines: eqLines,
        resultLines: [...eqLines],
        resolved: true,
        resolution: 'none',
        yoursStartLine: yoursLineNo,
        theirsStartLine: theirsLineNo,
      });
      yoursLineNo += eqLines.length;
      theirsLineNo += eqLines.length;
    }

    const bSlice = baseLines.slice(iv.baseStart, iv.baseEnd);
    const ySlice = reconstructSide(yChanges, iv.baseStart, iv.baseEnd);
    const tSlice = reconstructSide(tChanges, iv.baseStart, iv.baseEnd);

    let kind: MergeChunk['kind'];
    let resultLines: string[];
    let resolved = false;
    let resolution: MergeChunk['resolution'] = 'none';

    if (arraysEqual(ySlice, tSlice)) {
      kind = 'both-same';
      resultLines = [...ySlice];
      resolved = true;
      resolution = 'yours';
    } else if (iv.hasYours && !iv.hasTheirs) {
      kind = 'yours';
      resultLines = [...bSlice];
    } else if (!iv.hasYours && iv.hasTheirs) {
      kind = 'theirs';
      resultLines = [...bSlice];
    } else {
      kind = 'conflict';
      resultLines = [...bSlice];
    }

    chunks.push({
      id: `mc-${++chunkSeq}`,
      kind,
      baseLines: bSlice,
      yoursLines: ySlice,
      theirsLines: tSlice,
      resultLines,
      resolved,
      resolution,
      yoursStartLine: yoursLineNo,
      theirsStartLine: theirsLineNo,
    });

    yoursLineNo += ySlice.length;
    theirsLineNo += tSlice.length;
    basePos = iv.baseEnd;
  }

  if (basePos < baseLines.length) {
    const eqLines = baseLines.slice(basePos);
    chunks.push({
      id: `mc-${++chunkSeq}`,
      kind: 'equal',
      baseLines: eqLines,
      yoursLines: eqLines,
      theirsLines: eqLines,
      resultLines: [...eqLines],
      resolved: true,
      resolution: 'none',
      yoursStartLine: yoursLineNo,
      theirsStartLine: theirsLineNo,
    });
  }

  return chunks;
}

/**
 * Fallback parser for raw files containing Git conflict markers (<<<<<<< / ======= / >>>>>>>).
 */
export function parseConflictMarkers(content: string): MergeChunk[] {
  const lines = splitLines(content);
  const chunks: MergeChunk[] = [];
  let i = 0;
  let yoursLineNo = 1;
  let theirsLineNo = 1;
  let seq = 0;
  let equalBuf: string[] = [];

  const flushEqual = (): void => {
    if (equalBuf.length === 0) {
      return;
    }
    chunks.push({
      id: `mc-${++seq}`,
      kind: 'equal',
      baseLines: equalBuf,
      yoursLines: equalBuf,
      theirsLines: equalBuf,
      resultLines: [...equalBuf],
      resolved: true,
      resolution: 'none',
      yoursStartLine: yoursLineNo,
      theirsStartLine: theirsLineNo,
    });
    yoursLineNo += equalBuf.length;
    theirsLineNo += equalBuf.length;
    equalBuf = [];
  };

  while (i < lines.length) {
    if (lines[i].startsWith('<<<<<<<')) {
      flushEqual();
      i++;
      const yours: string[] = [];
      const base: string[] = [];
      const theirs: string[] = [];
      let section: 'yours' | 'base' | 'theirs' = 'yours';

      while (i < lines.length && !lines[i].startsWith('>>>>>>>')) {
        if (lines[i].startsWith('|||||||')) {
          section = 'base';
        } else if (lines[i].startsWith('=======')) {
          section = 'theirs';
        } else if (section === 'yours') {
          yours.push(lines[i]);
        } else if (section === 'base') {
          base.push(lines[i]);
        } else {
          theirs.push(lines[i]);
        }
        i++;
      }
      if (i < lines.length && lines[i].startsWith('>>>>>>>')) {
        i++;
      }

      chunks.push({
        id: `mc-${++seq}`,
        kind: 'conflict',
        baseLines: base,
        yoursLines: yours,
        theirsLines: theirs,
        resultLines: [...base],
        resolved: false,
        resolution: 'none',
        yoursStartLine: yoursLineNo,
        theirsStartLine: theirsLineNo,
      });
      yoursLineNo += yours.length;
      theirsLineNo += theirs.length;
    } else {
      equalBuf.push(lines[i]);
      i++;
    }
  }
  flushEqual();
  return chunks;
}

export function detectLanguage(filePath: string): string {
  const base = path.basename(filePath).toLowerCase();
  if (base === 'dockerfile') {
    return 'dockerfile';
  }
  if (base === 'makefile') {
    return 'makefile';
  }
  const ext = path.extname(base).slice(1);
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    java: 'java',
    kt: 'kotlin',
    kts: 'kotlin',
    go: 'go',
    py: 'python',
    rs: 'rust',
    json: 'json',
    jsonc: 'json',
    css: 'css',
    scss: 'css',
    less: 'css',
    html: 'html',
    htm: 'html',
    xml: 'xml',
    svg: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    md: 'markdown',
    mdx: 'markdown',
    sql: 'sql',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    c: 'cpp',
    h: 'cpp',
    cpp: 'cpp',
    hpp: 'cpp',
    cc: 'cpp',
    cs: 'java',
    toml: 'yaml',
    ini: 'yaml',
    properties: 'yaml',
    gradle: 'java',
    groovy: 'java',
  };
  return map[ext] ?? 'plaintext';
}
