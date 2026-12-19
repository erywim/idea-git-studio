import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locale } from '../i18n';
import type {
  ChangedFile,
  FileStatusCode,
  ShelfEntry,
  StashEntry,
} from '../protocol/messages';
import { GitCli } from './cli';
import { formatIdeaDate } from './dateFormat';

export interface ParsedWorkingTreeStatus {
  stagedFiles: ChangedFile[];
  unstagedFiles: ChangedFile[];
  untrackedFiles: ChangedFile[];
  conflictedFiles: ChangedFile[];
}

function mapPorcelainChar(ch: string): FileStatusCode {
  switch (ch) {
    case 'A':
      return 'A';
    case 'D':
      return 'D';
    case 'R':
      return 'R';
    case 'C':
      return 'C';
    case 'T':
      return 'T';
    case 'U':
      return 'U';
    case '?':
      return '?';
    default:
      return 'M';
  }
}

/**
 * Parses `git status --porcelain=v2 -z -uall` reliably across renames, conflicts,
 * staged/unstaged combinations, and UTF-8 / space-containing file paths.
 */
export function parsePorcelainV2Status(stdout: string): ParsedWorkingTreeStatus {
  const stagedFiles: ChangedFile[] = [];
  const unstagedFiles: ChangedFile[] = [];
  const untrackedFiles: ChangedFile[] = [];
  const conflictedFiles: ChangedFile[] = [];

  if (!stdout) {
    return { stagedFiles, unstagedFiles, untrackedFiles, conflictedFiles };
  }

  const tokens = stdout.split('\0');
  let i = 0;

  while (i < tokens.length) {
    const entry = tokens[i++];
    if (!entry) {
      continue;
    }

    if (entry.startsWith('1 ')) {
      // Ordinary changed entry: 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const fields = entry.split(' ');
      const xy = fields[1] ?? '..';
      const filePath = fields.slice(8).join(' ');
      const x = xy[0];
      const y = xy[1];

      if (x !== '.') {
        stagedFiles.push({ path: filePath, status: mapPorcelainChar(x), staged: true });
      }
      if (y !== '.') {
        unstagedFiles.push({ path: filePath, status: mapPorcelainChar(y), unstaged: true });
      }
    } else if (entry.startsWith('2 ')) {
      // Renamed/copied entry: 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>
      const fields = entry.split(' ');
      const xy = fields[1] ?? '..';
      const filePath = fields.slice(9).join(' ');
      const origPath = tokens[i++] ?? '';
      const x = xy[0];
      const y = xy[1];

      if (x !== '.') {
        stagedFiles.push({
          path: filePath,
          oldPath: origPath || undefined,
          status: mapPorcelainChar(x),
          staged: true,
        });
      }
      if (y !== '.') {
        unstagedFiles.push({
          path: filePath,
          oldPath: origPath || undefined,
          status: mapPorcelainChar(y),
          unstaged: true,
        });
      }
    } else if (entry.startsWith('u ')) {
      // Unmerged (conflicted) entry: u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const fields = entry.split(' ');
      const filePath = fields.slice(10).join(' ');
      conflictedFiles.push({ path: filePath, status: 'U', unstaged: true });
    } else if (entry.startsWith('? ')) {
      const filePath = entry.slice(2);
      untrackedFiles.push({ path: filePath, status: '?', unstaged: true });
    }
  }

  return { stagedFiles, unstagedFiles, untrackedFiles, conflictedFiles };
}

export async function loadWorkingTreeStatus(
  cli: GitCli,
  repoRoot: string
): Promise<ParsedWorkingTreeStatus> {
  const res = await cli.exec(['status', '--porcelain=v2', '-z', '-uall'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  if (res.exitCode !== 0) {
    return { stagedFiles: [], unstagedFiles: [], untrackedFiles: [], conflictedFiles: [] };
  }
  return parsePorcelainV2Status(res.stdout);
}

/* ==================== Stash Management ==================== */

const STASH_SEP = '\x1f';

export async function loadStashes(
  cli: GitCli,
  repoRoot: string,
  locale: Locale
): Promise<StashEntry[]> {
  const res = await cli.exec(
    ['stash', 'list', `--format=%gd${STASH_SEP}%ct${STASH_SEP}%gs`],
    { cwd: repoRoot, silent: true, allowNonZero: true }
  );
  if (res.exitCode !== 0 || !res.stdout.trim()) {
    return [];
  }

  const entries: StashEntry[] = [];
  let idx = 0;
  for (const line of res.stdout.split(/\r?\n/)) {
    if (!line) {
      continue;
    }
    const [ref, tsRaw, msgRaw = ''] = line.split(STASH_SEP);
    const ts = Number(tsRaw) || 0;
    const branchMatch = msgRaw.match(/^(?:WIP on|On)\s+([^:]+):\s*(.*)$/);
    const branch = branchMatch ? branchMatch[1] : '';
    const message = branchMatch ? branchMatch[2] || msgRaw : msgRaw;

    entries.push({
      index: idx++,
      ref: ref || `stash@{${idx - 1}}`,
      branch,
      message,
      timestamp: ts,
      dateFormatted: ts ? formatIdeaDate(ts, locale) : '',
    });
  }
  return entries;
}

export async function loadStashFiles(
  cli: GitCli,
  repoRoot: string,
  stashIndex: number
): Promise<ChangedFile[]> {
  const ref = `stash@{${stashIndex}}`;
  const [nameStatus, numstat] = await Promise.all([
    cli.exec(['stash', 'show', '--include-untracked', '--name-status', '-M', ref], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
    cli.exec(['stash', 'show', '--include-untracked', '--numstat', '-M', ref], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    }),
  ]);

  const statMap = new Map<string, { additions?: number; deletions?: number; isBinary?: boolean }>();
  for (const line of numstat.stdout.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length < 3) {
      continue;
    }
    const [add, del, filePath] = parts;
    const isBinary = add === '-' || del === '-';
    statMap.set(filePath, {
      additions: isBinary ? undefined : Number(add),
      deletions: isBinary ? undefined : Number(del),
      isBinary,
    });
  }

  const files: ChangedFile[] = [];
  for (const line of nameStatus.stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const parts = line.split('\t');
    const code = parts[0]?.[0] ?? 'M';
    if ((code === 'R' || code === 'C') && parts.length >= 3) {
      const stat = statMap.get(parts[2]);
      files.push({
        oldPath: parts[1],
        path: parts[2],
        status: mapPorcelainChar(code),
        ...stat,
      });
    } else if (parts.length >= 2) {
      const stat = statMap.get(parts[1]);
      files.push({
        path: parts[1],
        status: mapPorcelainChar(code),
        ...stat,
      });
    }
  }
  return files;
}

/* ==================== IDEA Patch-Based Shelf ==================== */

export interface StoredShelfMeta {
  id: string;
  name: string;
  createdAt: number;
  baseBranch: string;
  files: ChangedFile[];
  patchFile: string;
}

async function resolveShelfDir(cli: GitCli, repoRoot: string): Promise<string> {
  const gitDirRes = await cli.exec(['rev-parse', '--git-dir'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  const gitDirRaw = gitDirRes.stdout.trim() || '.git';
  const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoRoot, gitDirRaw);
  return path.join(gitDir, 'idea-git-shelf');
}

export async function loadShelves(
  cli: GitCli,
  repoRoot: string,
  locale: Locale
): Promise<ShelfEntry[]> {
  const dir = await resolveShelfDir(cli, repoRoot);
  const indexPath = path.join(dir, 'index.json');
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    const items = JSON.parse(raw) as StoredShelfMeta[];
    return items.map((item) => ({
      id: item.id,
      name: item.name,
      createdAt: item.createdAt,
      dateFormatted: formatIdeaDate(Math.floor(item.createdAt / 1000), locale),
      baseBranch: item.baseBranch,
      files: item.files,
    }));
  } catch {
    return [];
  }
}

export async function readShelfPatch(
  cli: GitCli,
  repoRoot: string,
  shelfId: string
): Promise<{ meta: StoredShelfMeta; patch: string } | null> {
  const dir = await resolveShelfDir(cli, repoRoot);
  const indexPath = path.join(dir, 'index.json');
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    const items = JSON.parse(raw) as StoredShelfMeta[];
    const meta = items.find((i) => i.id === shelfId);
    if (!meta) {
      return null;
    }
    const patch = await fs.readFile(path.join(dir, meta.patchFile), 'utf8');
    return { meta, patch };
  } catch {
    return null;
  }
}

export async function saveShelf(
  cli: GitCli,
  repoRoot: string,
  name: string,
  baseBranch: string,
  files: ChangedFile[],
  patchContent: string
): Promise<StoredShelfMeta> {
  const dir = await resolveShelfDir(cli, repoRoot);
  await fs.mkdir(dir, { recursive: true });
  const id = `shelf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const patchFile = `${id}.patch`;
  await fs.writeFile(path.join(dir, patchFile), patchContent, 'utf8');

  const indexPath = path.join(dir, 'index.json');
  let items: StoredShelfMeta[] = [];
  try {
    items = JSON.parse(await fs.readFile(indexPath, 'utf8')) as StoredShelfMeta[];
  } catch {
    items = [];
  }

  const meta: StoredShelfMeta = {
    id,
    name: name.trim() || `搁置更改 ${new Date().toLocaleTimeString()}`,
    createdAt: Date.now(),
    baseBranch,
    files,
    patchFile,
  };
  items.unshift(meta);
  await fs.writeFile(indexPath, JSON.stringify(items, null, 2), 'utf8');
  return meta;
}

export async function removeShelfEntry(
  cli: GitCli,
  repoRoot: string,
  shelfId: string
): Promise<void> {
  const dir = await resolveShelfDir(cli, repoRoot);
  const indexPath = path.join(dir, 'index.json');
  try {
    const items = JSON.parse(await fs.readFile(indexPath, 'utf8')) as StoredShelfMeta[];
    const target = items.find((i) => i.id === shelfId);
    const remaining = items.filter((i) => i.id !== shelfId);
    await fs.writeFile(indexPath, JSON.stringify(remaining, null, 2), 'utf8');
    if (target) {
      await fs.unlink(path.join(dir, target.patchFile)).catch(() => {});
    }
  } catch {
    // ignore missing shelf directory
  }
}
