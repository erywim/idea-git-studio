import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ChangedFile,
  CommitDetails,
  ContainedBranchInfo,
  DiffFilePayload,
  DiffSource,
  DiffWhitespaceMode,
  FileStatusCode,
  MergeFilePayload,
} from '../protocol/messages';
import { GitCli } from './cli';
import { formatFullDateTime } from './dateFormat';
import {
  computeFileDiff,
  computeThreeWayMerge,
  detectLanguage,
  parseConflictMarkers,
} from './diffEngine';
import { parseLogOutput } from './log';
import { readShelfPatch } from './status';

function mapStatusChar(ch: string): FileStatusCode {
  switch (ch) {
    case 'A':
    case 'M':
    case 'D':
    case 'R':
    case 'C':
    case 'T':
    case 'U':
      return ch;
    default:
      return 'M';
  }
}

const CONTAINED_BRANCH_SEP = '\x1f';

export function parseContainedBranchesOutput(
  stdout: string,
  remoteNames: ReadonlySet<string> = new Set(['origin'])
): ContainedBranchInfo[] {
  const locals: ContainedBranchInfo[] = [];
  const remotes: ContainedBranchInfo[] = [];
  const seen = new Set<string>();
  const sortedRemoteNames = [...remoteNames].sort((a, b) => b.length - a.length);

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      continue;
    }
    const [refNameRaw, headMarkerRaw = ''] = rawLine.split(CONTAINED_BRANCH_SEP);
    const refName = refNameRaw.trim();
    if (!refName || refName.endsWith('/HEAD') || seen.has(refName)) {
      continue;
    }

    if (refName.startsWith('refs/heads/')) {
      const name = refName.slice('refs/heads/'.length);
      if (!name) {
        continue;
      }
      seen.add(refName);
      locals.push({
        name,
        fullName: refName,
        type: 'local',
        isCurrent: headMarkerRaw.trim() === '*',
      });
    } else if (refName.startsWith('refs/remotes/')) {
      const name = refName.slice('refs/remotes/'.length);
      if (!name || name.endsWith('/HEAD')) {
        continue;
      }
      seen.add(refName);
      const matchedRemote = sortedRemoteNames.find((r) => name.startsWith(`${r}/`));
      const remote = matchedRemote ?? (name.includes('/') ? name.slice(0, name.indexOf('/')) : undefined);
      remotes.push({
        name,
        fullName: refName,
        type: 'remote',
        remote,
      });
    }
  }

  const primaryRank = (branchShort: string): number => {
    if (branchShort === 'main') {
      return 0;
    }
    if (branchShort === 'master') {
      return 1;
    }
    return 2;
  };

  locals.sort((a, b) => {
    if (Boolean(a.isCurrent) !== Boolean(b.isCurrent)) {
      return a.isCurrent ? -1 : 1;
    }
    const ra = primaryRank(a.name);
    const rb = primaryRank(b.name);
    if (ra !== rb) {
      return ra - rb;
    }
    return a.name.localeCompare(b.name);
  });

  const currentLocalName = locals.find((b) => b.isCurrent)?.name;
  const remoteRank = (b: ContainedBranchInfo): number => {
    const short = b.remote && b.name.startsWith(`${b.remote}/`)
      ? b.name.slice(b.remote.length + 1)
      : b.name;
    const originBonus = b.remote === 'origin' ? 0 : 10;
    if (currentLocalName && short === currentLocalName) {
      return originBonus;
    }
    return originBonus + 1 + primaryRank(short);
  };

  remotes.sort((a, b) => {
    const ra = remoteRank(a);
    const rb = remoteRank(b);
    if (ra !== rb) {
      return ra - rb;
    }
    return a.name.localeCompare(b.name);
  });

  return [...locals, ...remotes];
}

export function parseNameStatusAndNumstat(
  nameStatusOut: string,
  numstatOut: string
): ChangedFile[] {
  const stats = new Map<string, { additions?: number; deletions?: number; isBinary?: boolean }>();

  for (const rawLine of numstatOut.split(/\r?\n/)) {
    if (!rawLine) {
      continue;
    }
    const parts = rawLine.split('\t');
    if (parts.length < 3) {
      continue;
    }
    const addRaw = parts[0];
    const delRaw = parts[1];
    // For renames, numstat may output "{old => new}" or separate path in -z; normalize via last segment
    const filePath = parts[parts.length - 1];
    const isBinary = addRaw === '-' || delRaw === '-';
    stats.set(filePath, {
      additions: isBinary ? undefined : Number(addRaw),
      deletions: isBinary ? undefined : Number(delRaw),
      isBinary,
    });
  }

  const files: ChangedFile[] = [];
  const seenPaths = new Set<string>();
  for (const rawLine of nameStatusOut.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      continue;
    }
    const parts = rawLine.split('\t');
    const statusChar = parts[0]?.[0] ?? 'M';
    const status = mapStatusChar(statusChar);

    if ((status === 'R' || status === 'C') && parts.length >= 3) {
      const oldPath = parts[1];
      const newPath = parts[2];
      if (seenPaths.has(newPath)) {
        continue;
      }
      seenPaths.add(newPath);
      const stat = stats.get(newPath) ?? stats.get(`${oldPath} => ${newPath}`);
      files.push({
        path: newPath,
        oldPath,
        status,
        ...stat,
      });
    } else if (parts.length >= 2) {
      const filePath = parts[1];
      if (seenPaths.has(filePath)) {
        continue;
      }
      seenPaths.add(filePath);
      const stat = stats.get(filePath);
      files.push({
        path: filePath,
        status,
        ...stat,
      });
    }
  }
  return files;
}

export async function loadCommitDetails(
  cli: GitCli,
  repoRoot: string,
  hashes: string[],
  remoteNames: Set<string>
): Promise<CommitDetails | null> {
  if (hashes.length === 0) {
    return null;
  }

  const primaryHash = hashes[0];
  const logFmt = [
    '%H', '%h', '%P', '%aN', '%aE', '%at', '%cN', '%cE', '%ct', '%D', '%s', '%b',
  ].join('\x1f') + '\x1e';

  const commitRes = await cli.exec(['log', '-n', '1', `--format=${logFmt}`, primaryHash], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  const parsed = parseLogOutput(commitRes.stdout, remoteNames);
  const commit = parsed[0];
  if (!commit) {
    return null;
  }

  let files: ChangedFile[] = [];
  if (hashes.length === 1) {
    const baseRef = commit.parents[0] || '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
    const [nsRes, numRes] = await Promise.all([
      cli.exec(['diff', '--name-status', '-M', baseRef, primaryHash], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      cli.exec(['diff', '--numstat', '-M', baseRef, primaryHash], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
    ]);
    files = parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout);
  } else {
    // Combine changed files across multiple selected commits
    const oldest = hashes[hashes.length - 1];
    const newest = hashes[0];
    const baseCheck = await cli.exec(['rev-parse', '--verify', `${oldest}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const baseRef = baseCheck.exitCode === 0 ? `${oldest}^` : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
    const [nsRes, numRes] = await Promise.all([
      cli.exec(['diff', '--name-status', '-M', baseRef, newest], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      cli.exec(['diff', '--numstat', '-M', baseRef, newest], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
    ]);
    files = parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout);
  }

  const [branchesRes, tagsRes] = await Promise.all([
    cli.exec(['branch', '-a', '--contains', primaryHash, `--format=%(refname)${CONTAINED_BRANCH_SEP}%(HEAD)`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
    cli.exec(['tag', '--contains', primaryHash], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
  ]);

  const containedInBranchRefs = parseContainedBranchesOutput(branchesRes.stdout, remoteNames);
  const containedInBranches = containedInBranchRefs.map((b) => b.name);

  const containedInTags = tagsRes.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let totalAdditions = 0;
  let totalDeletions = 0;
  for (const f of files) {
    totalAdditions += f.additions ?? 0;
    totalDeletions += f.deletions ?? 0;
  }

  return {
    commit,
    dateFull: formatFullDateTime(commit.authorDate),
    committerDateFull: formatFullDateTime(commit.committerDate),
    files,
    containedInBranches,
    containedInBranchRefs,
    containedInTags,
    totalAdditions,
    totalDeletions,
    multiCommitHashes: hashes.length > 1 ? hashes : undefined,
  };
}

export async function loadRefRangeFiles(
  cli: GitCli,
  repoRoot: string,
  baseRef: string,
  targetRef: string
): Promise<ChangedFile[]> {
  const [nsRes, numRes] = await Promise.all([
    cli.exec(['diff', '--name-status', '-M', baseRef, targetRef], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
    cli.exec(['diff', '--numstat', '-M', baseRef, targetRef], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
  ]);
  return parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout);
}

function isBinaryBuffer(buf: Buffer): boolean {
  const checkLen = Math.min(buf.length, 8192);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) {
      return true;
    }
  }
  return false;
}

async function readGitBlob(
  cli: GitCli,
  repoRoot: string,
  spec: string
): Promise<{ exists: boolean; content: string; isBinary: boolean; byteLength: number }> {
  try {
    const buf = await cli.execBuffer(['show', spec], { cwd: repoRoot, silent: true });
    if (isBinaryBuffer(buf)) {
      return { exists: true, content: '', isBinary: true, byteLength: buf.length };
    }
    return { exists: true, content: buf.toString('utf8'), isBinary: false, byteLength: buf.length };
  } catch {
    return { exists: false, content: '', isBinary: false, byteLength: 0 };
  }
}

async function readWorkingFile(
  repoRoot: string,
  relPath: string
): Promise<{ exists: boolean; content: string; isBinary: boolean; byteLength: number }> {
  try {
    const buf = await fs.readFile(path.join(repoRoot, relPath));
    if (isBinaryBuffer(buf)) {
      return { exists: true, content: '', isBinary: true, byteLength: buf.length };
    }
    return { exists: true, content: buf.toString('utf8'), isBinary: false, byteLength: buf.length };
  } catch {
    return { exists: false, content: '', isBinary: false, byteLength: 0 };
  }
}

export async function loadFileDiff(
  cli: GitCli,
  repoRoot: string,
  source: DiffSource,
  file: ChangedFile,
  whitespaceMode: DiffWhitespaceMode = 'none'
): Promise<DiffFilePayload> {
  const oldPath = file.oldPath || file.path;
  const newPath = file.path;

  let leftBlob = { exists: false, content: '', isBinary: false, byteLength: 0 };
  let rightBlob = { exists: false, content: '', isBinary: false, byteLength: 0 };
  let leftLabel = '';
  let rightLabel = '';
  let leftRef: string | undefined;
  let rightRef: string | undefined;
  let isWorkingTree = false;
  let staged: boolean | undefined;

  if (source.kind === 'commit') {
    const targetHash = source.hashes[0];
    const oldestHash = source.hashes[source.hashes.length - 1];
    const parentRes = await cli.exec(['rev-parse', '--verify', `${oldestHash}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const parentHash = parentRes.exitCode === 0 ? parentRes.stdout.trim() : '';
    leftRef = parentHash || undefined;
    rightRef = targetHash;
    leftLabel = parentHash ? `${parentHash.slice(0, 7)} (父提交)` : '空文件 (初始提交)';
    rightLabel = targetHash.slice(0, 7);

    if (parentHash && file.status !== 'A') {
      leftBlob = await readGitBlob(cli, repoRoot, `${parentHash}:${oldPath}`);
    }
    if (file.status !== 'D') {
      rightBlob = await readGitBlob(cli, repoRoot, `${targetHash}:${newPath}`);
    }
  } else if (source.kind === 'file-history') {
    const targetHash = source.hash;
    let parentHash = source.parentHash;
    if (!parentHash) {
      const parentRes = await cli.exec(['rev-parse', '--verify', `${targetHash}^`], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
      parentHash = parentRes.exitCode === 0 ? parentRes.stdout.trim() : undefined;
    }
    leftRef = parentHash;
    rightRef = targetHash;
    leftLabel = parentHash ? `${parentHash.slice(0, 7)} (上一版本)` : '初始版本';
    rightLabel = targetHash.slice(0, 7);
    if (parentHash) {
      leftBlob = await readGitBlob(cli, repoRoot, `${parentHash}:${oldPath}`);
    }
    rightBlob = await readGitBlob(cli, repoRoot, `${targetHash}:${newPath}`);
  } else if (source.kind === 'branch-compare') {
    leftRef = source.baseRef;
    rightRef = source.targetRef;
    leftLabel = source.baseRef;
    rightLabel = source.targetRef;
    if (file.status !== 'A') {
      leftBlob = await readGitBlob(cli, repoRoot, `${source.baseRef}:${oldPath}`);
    }
    if (file.status !== 'D') {
      rightBlob = await readGitBlob(cli, repoRoot, `${source.targetRef}:${newPath}`);
    }
  } else if (source.kind === 'stash') {
    const stashRef = `stash@{${source.stashIndex}}`;
    leftRef = `${stashRef}^1`;
    rightRef = stashRef;
    leftLabel = `${stashRef} (基准)`;
    rightLabel = stashRef;
    leftBlob = await readGitBlob(cli, repoRoot, `${stashRef}^1:${oldPath}`);
    rightBlob = await readGitBlob(cli, repoRoot, `${stashRef}:${newPath}`);
    if (!rightBlob.exists) {
      // Untracked file stored in 3rd parent of stash commit
      rightBlob = await readGitBlob(cli, repoRoot, `${stashRef}^3:${newPath}`);
    }
  } else if (source.kind === 'shelf') {
    const shelfData = await readShelfPatch(cli, repoRoot, source.shelfId);
    leftLabel = '基准版本';
    rightLabel = `搁置: ${shelfData?.meta.name ?? source.shelfId}`;
    const patchText = shelfData?.patch ?? '';
    const extracted = extractSingleFileFromPatch(patchText, newPath);
    leftBlob = { exists: true, content: extracted.left, isBinary: false, byteLength: extracted.left.length };
    rightBlob = { exists: true, content: extracted.right, isBinary: false, byteLength: extracted.right.length };
  } else {
    // Working tree diff
    isWorkingTree = true;
    staged = source.staged;
    if (source.againstRef) {
      leftRef = source.againstRef;
      leftLabel = source.againstRef;
      rightLabel = '工作区 (本地)';
      leftBlob = await readGitBlob(cli, repoRoot, `${source.againstRef}:${oldPath}`);
      rightBlob = await readWorkingFile(repoRoot, newPath);
    } else if (source.staged) {
      leftRef = 'HEAD';
      rightRef = ':0';
      leftLabel = 'HEAD';
      rightLabel = '暂存区 (Index)';
      leftBlob = await readGitBlob(cli, repoRoot, `HEAD:${oldPath}`);
      rightBlob = await readGitBlob(cli, repoRoot, `:0:${newPath}`);
    } else {
      leftRef = 'HEAD';
      leftLabel = file.status === '?' ? '新文件 (未跟踪)' : '暂存区 / HEAD';
      rightLabel = '工作区 (本地)';
      if (file.status !== '?') {
        leftBlob = await readGitBlob(cli, repoRoot, `:0:${oldPath}`);
        if (!leftBlob.exists) {
          leftBlob = await readGitBlob(cli, repoRoot, `HEAD:${oldPath}`);
        }
      }
      rightBlob = await readWorkingFile(repoRoot, newPath);
    }
  }

  const isBinary = Boolean(file.isBinary || leftBlob.isBinary || rightBlob.isBinary);
  if (isBinary) {
    return {
      repoId: source.repoId,
      path: newPath,
      oldPath: file.oldPath,
      status: file.status,
      leftLabel,
      rightLabel,
      leftRef,
      rightRef,
      isBinary: true,
      binaryMessage: `二进制文件 (${formatBytes(leftBlob.byteLength)} → ${formatBytes(rightBlob.byteLength)})`,
      language: detectLanguage(newPath),
      lines: [],
      hunks: [],
      additions: 0,
      deletions: 0,
      isWorkingTree,
      staged,
      whitespaceMode,
      source,
    };
  }

  const computed = computeFileDiff(leftBlob.content, rightBlob.content, whitespaceMode);

  return {
    repoId: source.repoId,
    path: newPath,
    oldPath: file.oldPath,
    status: file.status,
    leftLabel,
    rightLabel,
    leftRef,
    rightRef,
    isBinary: false,
    language: detectLanguage(newPath),
    lines: computed.lines,
    hunks: computed.hunks,
    additions: computed.additions,
    deletions: computed.deletions,
    isWorkingTree,
    staged,
    whitespaceMode,
    source,
  };
}

export async function loadWorkingPairContents(
  cli: GitCli,
  repoRoot: string,
  filePath: string,
  staged: boolean
): Promise<{ left: string; right: string }> {
  if (staged) {
    const [leftBlob, rightBlob] = await Promise.all([
      readGitBlob(cli, repoRoot, `HEAD:${filePath}`),
      readGitBlob(cli, repoRoot, `:0:${filePath}`),
    ]);
    return { left: leftBlob.content, right: rightBlob.content };
  }

  const indexBlob = await readGitBlob(cli, repoRoot, `:0:${filePath}`);
  const leftBlob = indexBlob.exists
    ? indexBlob
    : await readGitBlob(cli, repoRoot, `HEAD:${filePath}`);
  const rightBlob = await readWorkingFile(repoRoot, filePath);
  return { left: leftBlob.content, right: rightBlob.content };
}

export async function loadThreeWayMergeFile(
  cli: GitCli,
  repoId: string,
  repoRoot: string,
  filePath: string,
  conflictedFiles: string[]
): Promise<MergeFilePayload> {
  const [baseBlob, yoursBlob, theirsBlob, workBlob] = await Promise.all([
    readGitBlob(cli, repoRoot, `:1:${filePath}`),
    readGitBlob(cli, repoRoot, `:2:${filePath}`),
    readGitBlob(cli, repoRoot, `:3:${filePath}`),
    readWorkingFile(repoRoot, filePath),
  ]);

  const chunks =
    yoursBlob.exists || theirsBlob.exists
      ? computeThreeWayMerge(baseBlob.content, yoursBlob.content, theirsBlob.content)
      : parseConflictMarkers(workBlob.content);

  const remainingConflicts = chunks.filter((c) => !c.resolved).length;
  const activeFileIndex = Math.max(0, conflictedFiles.indexOf(filePath));

  return {
    repoId,
    path: filePath,
    language: detectLanguage(filePath),
    yoursLabel: '本地更改 (Yours / HEAD)',
    baseLabel: '合并结果 (Result)',
    theirsLabel: '传入更改 (Theirs)',
    chunks,
    remainingConflicts,
    conflictedFiles: conflictedFiles.length > 0 ? conflictedFiles : [filePath],
    activeFileIndex,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractSingleFileFromPatch(
  patch: string,
  targetPath: string
): { left: string; right: string } {
  const sections = patch.split(/^diff --git /m);
  for (const section of sections) {
    if (!section.includes(`b/${targetPath}`)) {
      continue;
    }
    const leftLines: string[] = [];
    const rightLines: string[] = [];
    let inHunk = false;
    for (const line of section.split(/\r?\n/)) {
      if (line.startsWith('@@ ')) {
        inHunk = true;
        continue;
      }
      if (!inHunk) {
        continue;
      }
      if (line.startsWith('+')) {
        rightLines.push(line.slice(1));
      } else if (line.startsWith('-')) {
        leftLines.push(line.slice(1));
      } else if (line.startsWith(' ')) {
        leftLines.push(line.slice(1));
        rightLines.push(line.slice(1));
      }
    }
    return { left: leftLines.join('\n'), right: rightLines.join('\n') };
  }
  return { left: '', right: '' };
}
