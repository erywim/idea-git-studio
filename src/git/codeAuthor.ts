import type { BlameLineInfo } from './blame';

export interface SymbolRangeInput {
  name: string;
  kind: string;
  /** 1-based start line of symbol body/declaration */
  startLine: number;
  /** 1-based end line of symbol body */
  endLine: number;
  /** 1-based line of the symbol identifier / signature (where author hint appears) */
  selectionLine: number;
}

export interface SymbolCommitSummary {
  hash: string;
  shortHash: string;
  author: string;
  authorMail: string;
  authorTime: number;
  summary: string;
  filename: string;
  lineCount: number;
  firstLine: number;
  isUncommitted: boolean;
}

export interface SymbolAuthorAttribution {
  symbolName: string;
  selectionLine: number;
  startLine: number;
  endLine: number;
  primaryAuthor: string;
  otherAuthorsCount: number;
  latestCommit: SymbolCommitSummary | null;
  commits: SymbolCommitSummary[];
  totalLines: number;
  hasUncommitted: boolean;
  /** Compact IntelliJ IDEA style label, e.g. `erywim` or `erywim +2` */
  label: string;
}

/**
 * Computes IntelliJ IDEA Code Vision author attribution for a symbol's line range:
 * - Primary author = author with the most committed lines in the symbol (tie-broken by latest authorTime).
 * - Other authors count = remaining distinct committed authors.
 * - Commits list = all distinct committed revisions touching lines in the symbol, newest first.
 */
export function computeSymbolAuthorAttribution(
  symbol: SymbolRangeInput,
  blameLines: readonly BlameLineInfo[]
): SymbolAuthorAttribution | null {
  const start = Math.max(1, symbol.startLine);
  const end = Math.max(start, symbol.endLine);

  const authorStats = new Map<string, { count: number; latestTime: number }>();
  const commitMap = new Map<string, SymbolCommitSummary>();
  let totalLines = 0;
  let hasUncommitted = false;

  for (const line of blameLines) {
    if (line.lineNumber < start || line.lineNumber > end) {
      continue;
    }
    totalLines++;
    if (line.isUncommitted) {
      hasUncommitted = true;
      continue;
    }

    const authorName = line.author.trim() || 'Unknown';
    const prevAuthor = authorStats.get(authorName);
    if (prevAuthor) {
      prevAuthor.count++;
      if (line.authorTime > prevAuthor.latestTime) {
        prevAuthor.latestTime = line.authorTime;
      }
    } else {
      authorStats.set(authorName, { count: 1, latestTime: line.authorTime });
    }

    const existingCommit = commitMap.get(line.hash);
    if (existingCommit) {
      existingCommit.lineCount++;
      if (line.lineNumber < existingCommit.firstLine) {
        existingCommit.firstLine = line.lineNumber;
      }
    } else {
      commitMap.set(line.hash, {
        hash: line.hash,
        shortHash: line.shortHash,
        author: authorName,
        authorMail: line.authorMail,
        authorTime: line.authorTime,
        summary: line.summary,
        filename: line.filename,
        lineCount: 1,
        firstLine: line.lineNumber,
        isUncommitted: false,
      });
    }
  }

  if (totalLines === 0) {
    return null;
  }

  const commits = [...commitMap.values()].sort((a, b) => {
    if (b.authorTime !== a.authorTime) {
      return b.authorTime - a.authorTime;
    }
    return b.lineCount - a.lineCount;
  });

  if (authorStats.size === 0) {
    return {
      symbolName: symbol.name,
      selectionLine: symbol.selectionLine,
      startLine: start,
      endLine: end,
      primaryAuthor: '本地修改',
      otherAuthorsCount: 0,
      latestCommit: null,
      commits: [],
      totalLines,
      hasUncommitted: true,
      label: '本地修改',
    };
  }

  const sortedAuthors = [...authorStats.entries()].sort((a, b) => {
    if (b[1].count !== a[1].count) {
      return b[1].count - a[1].count;
    }
    return b[1].latestTime - a[1].latestTime;
  });

  const primaryAuthor = sortedAuthors[0][0];
  const otherAuthorsCount = Math.max(0, sortedAuthors.length - 1);
  const label =
    otherAuthorsCount > 0 ? `${primaryAuthor} +${otherAuthorsCount}` : primaryAuthor;

  return {
    symbolName: symbol.name,
    selectionLine: symbol.selectionLine,
    startLine: start,
    endLine: end,
    primaryAuthor,
    otherAuthorsCount,
    latestCommit: commits[0] ?? null,
    commits,
    totalLines,
    hasUncommitted,
    label,
  };
}

/**
 * Formats a unix timestamp (seconds) as `YYYY/MM/DD` matching IntelliJ IDEA's gutter blame column.
 */
export function formatBlameGutterDate(timestampSec: number): string {
  if (!timestampSec) {
    return '';
  }
  const d = new Date(timestampSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

/**
 * Formats a unix timestamp (seconds) as `YYYY/MM/DD HH:mm` matching IntelliJ IDEA's inline blame detail.
 */
export function formatBlameDateTime(timestampSec: number): string {
  if (!timestampSec) {
    return '';
  }
  const d = new Date(timestampSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function charDisplayWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  return (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6)
    ? 2
    : 1;
}

export function getDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += charDisplayWidth(ch);
  }
  return width;
}

/**
 * Truncates text by terminal/UI display column width (CJK / fullwidth chars = 2, ASCII = 1)
 * so Chinese and English author names align neatly inside the IDEA blame gutter.
 */
export function truncateByDisplayWidth(text: string, maxCols: number): string {
  let width = 0;
  let out = '';
  for (const ch of text) {
    const w = charDisplayWidth(ch);
    if (width + w > maxCols) {
      return `${out}…`;
    }
    out += ch;
    width += w;
  }
  return out;
}

/**
 * Computes a snug, IDEA-matched blame gutter column width (in px for 12px UI font)
 * based on the longest formatted author name in the file, eliminating trailing dead space.
 */
export function computeBlameGutterWidthPx(authors: readonly string[], maxAuthorCols = 10): number {
  let longest = 4;
  for (const raw of authors) {
    const trimmed = truncateByDisplayWidth(raw.trim(), maxAuthorCols);
    const w = getDisplayWidth(trimmed);
    if (w > longest) {
      longest = w;
    }
  }
  // 64px (`YYYY/MM/DD`) + 5px gap + author width (~6.4px/col at 12px UI font) + 12px horizontal padding
  const rawPx = Math.ceil(64 + 5 + longest * 6.4 + 12);
  return Math.min(144, Math.max(106, rawPx));
}

/**
 * Lightweight regex fallback when a file's language server has not yet registered
 * a DocumentSymbolProvider (supports Go, TS/JS, Python, Rust, Java/Kotlin/C#).
 */
export function extractFallbackSymbols(text: string, languageId: string): SymbolRangeInput[] {
  const lines = text.split(/\r?\n/);
  const matches: Array<{ name: string; kind: string; line: number }> = [];

  const goFnRe = /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const goTypeRe = /^\s*type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:struct|interface)\b/;
  const tsFnRe =
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*[<(]/;
  const tsClassRe =
    /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/;
  const pyDefRe = /^\s*(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/;
  const rustRe = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)\b/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    if (languageId === 'go') {
      const mFn = line.match(goFnRe);
      if (mFn) {
        matches.push({ name: mFn[1], kind: 'Function', line: lineNum });
        continue;
      }
      const mType = line.match(goTypeRe);
      if (mType) {
        matches.push({ name: mType[1], kind: 'Struct', line: lineNum });
      }
      continue;
    }

    if (languageId === 'python') {
      const mPy = line.match(pyDefRe);
      if (mPy) {
        matches.push({ name: mPy[2], kind: mPy[1] === 'class' ? 'Class' : 'Function', line: lineNum });
      }
      continue;
    }

    if (languageId === 'rust') {
      const mRs = line.match(rustRe);
      if (mRs) {
        matches.push({ name: mRs[2], kind: mRs[1] === 'fn' ? 'Function' : 'Struct', line: lineNum });
      }
      continue;
    }

    const mTsFn = line.match(tsFnRe);
    if (mTsFn) {
      matches.push({ name: mTsFn[1], kind: 'Function', line: lineNum });
      continue;
    }
    const mTsClass = line.match(tsClassRe);
    if (mTsClass) {
      matches.push({ name: mTsClass[1], kind: 'Class', line: lineNum });
    }
  }

  return matches.map((m, idx) => ({
    name: m.name,
    kind: m.kind,
    startLine: m.line,
    endLine: idx + 1 < matches.length ? Math.max(m.line, matches[idx + 1].line - 1) : lines.length,
    selectionLine: m.line,
  }));
}
