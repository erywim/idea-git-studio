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

async function resolveGitDir(cli: GitCli, repoRoot: string): Promise<string> {
  const gitDirRes = await cli.exec(['rev-parse', '--git-dir'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  const gitDirRaw = gitDirRes.stdout.trim() || '.git';
  return path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoRoot, gitDirRaw);
}

async function resolveLegacyShelfDir(cli: GitCli, repoRoot: string): Promise<string> {
  const gitDir = await resolveGitDir(cli, repoRoot);
  return path.join(gitDir, 'idea-git-shelf');
}

function resolveIdeaShelfDir(repoRoot: string): string {
  return path.join(repoRoot, '.idea', 'shelf');
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXmlAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function sanitizeIdeaShelfName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || `Shelved_${Date.now()}`;
}

export function parseFilesFromPatch(patchContent: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  const lines = patchContent.split(/\r?\n/);

  let curPath: string | null = null;
  let curOldPath: string | undefined;
  let curStatus: ChangedFile['status'] = 'M';
  let curAdd = 0;
  let curDel = 0;
  let inHunk = false;

  const flush = () => {
    if (!curPath) {
      return;
    }
    const clean = curPath.replace(/^[ab]\//, '');
    if (clean && !files.some((f) => f.path === clean)) {
      files.push({
        path: clean,
        oldPath: curOldPath ? curOldPath.replace(/^[ab]\//, '') : undefined,
        status: curStatus,
        additions: curAdd,
        deletions: curDel,
      });
    }
    curPath = null;
    curOldPath = undefined;
    curStatus = 'M';
    curAdd = 0;
    curDel = 0;
    inHunk = false;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flush();
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      if (match) {
        curOldPath = match[1] !== match[2] ? match[1] : undefined;
        curPath = match[2];
      }
      continue;
    }
    if (line.startsWith('Index: ')) {
      flush();
      curPath = line.slice('Index: '.length).trim();
      continue;
    }
    if (line.startsWith('new file mode ')) {
      curStatus = 'A';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      curStatus = 'D';
      continue;
    }
    if (line.startsWith('rename from ')) {
      curOldPath = line.slice('rename from '.length).trim();
      curStatus = 'R';
      continue;
    }
    if (line.startsWith('rename to ')) {
      curPath = line.slice('rename to '.length).trim();
      curStatus = 'R';
      continue;
    }
    if (line.startsWith('--- ')) {
      const target = line.slice(4).split('\t')[0].trim();
      if (target === '/dev/null') {
        curStatus = 'A';
      } else if (!curPath) {
        curPath = target.replace(/^a\//, '');
      }
      continue;
    }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).split('\t')[0].trim();
      if (target === '/dev/null') {
        curStatus = 'D';
      } else {
        curPath = target.replace(/^b\//, '');
      }
      continue;
    }
    if (line.startsWith('@@ ')) {
      inHunk = true;
      continue;
    }
    if (inHunk) {
      if (line.startsWith('+') && !line.startsWith('+++')) {
        curAdd++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        curDel++;
      }
    }
  }
  flush();
  return files;
}

async function ensureIdeaShelfExcluded(cli: GitCli, repoRoot: string): Promise<void> {
  try {
    const commonDirRes = await cli.exec(['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const raw = commonDirRes.stdout.trim();
    const commonDir = raw
      ? path.isAbsolute(raw)
        ? raw
        : path.resolve(repoRoot, raw)
      : await resolveGitDir(cli, repoRoot);
    const excludePath = path.join(commonDir, 'info', 'exclude');
    await fs.mkdir(path.dirname(excludePath), { recursive: true });
    let existing = '';
    try {
      existing = await fs.readFile(excludePath, 'utf8');
    } catch {
      existing = '';
    }
    if (!existing.split(/\r?\n/).some((l) => l.trim() === '.idea/shelf/')) {
      const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
      await fs.writeFile(excludePath, `${existing}${prefix}.idea/shelf/\n`, 'utf8');
    }
  } catch {
    // Non-fatal: .idea/shelf still works even if info/exclude is read-only
  }
}

async function loadIdeaShelves(repoRoot: string, locale: Locale): Promise<ShelfEntry[]> {
  const shelfDir = resolveIdeaShelfDir(repoRoot);
  let entries: string[];
  try {
    entries = await fs.readdir(shelfDir);
  } catch {
    return [];
  }

  const results: ShelfEntry[] = [];
  const xmlFiles = entries.filter((f) => f.endsWith('.xml'));

  for (const xmlName of xmlFiles) {
    const slug = xmlName.slice(0, -4);
    try {
      const xml = await fs.readFile(path.join(shelfDir, xmlName), 'utf8');
      if (/recycled="true"/i.test(xml)) {
        continue;
      }
      const descMatch = xml.match(/<option\s+name="DESCRIPTION"\s+value="([^"]*)"/i);
      const nameMatch = xml.match(/<changelist[^>]*\bname="([^"]*)"/i);
      const dateMatch = xml.match(/<changelist[^>]*\bdate="(\d+)"/i);
      const pathMatch = xml.match(/<option\s+name="PATH"\s+value="([^"]*)"/i);

      const displayName =
        (descMatch && unescapeXmlAttr(descMatch[1]).trim()) ||
        (nameMatch && unescapeXmlAttr(nameMatch[1]).trim()) ||
        slug;

      let patchPath = path.join(shelfDir, slug, 'shelved.patch');
      if (pathMatch?.[1]) {
        const rawOptPath = unescapeXmlAttr(pathMatch[1]).replace(/^\$PROJECT_DIR\$\/?/, '');
        const candidate = path.resolve(repoRoot, rawOptPath);
        if (candidate.startsWith(`${path.resolve(repoRoot)}${path.sep}`)) {
          patchPath = candidate;
        }
      }

      let patch = '';
      try {
        patch = await fs.readFile(patchPath, 'utf8');
      } catch {
        continue;
      }

      const stat = await fs.stat(patchPath).catch(() => null);
      const createdAt = dateMatch ? Number(dateMatch[1]) : (stat?.mtimeMs ?? Date.now());
      const files = parseFilesFromPatch(patch);

      results.push({
        id: `idea:${slug}`,
        name: displayName,
        createdAt,
        dateFormatted: formatIdeaDate(Math.floor(createdAt / 1000), locale),
        baseBranch: 'IDEA Shelf',
        files,
        source: 'idea',
      });
    } catch {
      // Skip malformed XML entries
    }
  }

  // Also detect standalone .patch files placed directly inside .idea/shelf/ (classic IDEA format)
  const knownSlugs = new Set(xmlFiles.map((f) => f.slice(0, -4)));
  for (const file of entries.filter((f) => f.endsWith('.patch'))) {
    const slug = file.slice(0, -6);
    if (knownSlugs.has(slug)) {
      continue;
    }
    try {
      const fullPath = path.join(shelfDir, file);
      const [patch, stat] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
      results.push({
        id: `idea-patch:${file}`,
        name: slug.replace(/_/g, ' '),
        createdAt: stat.mtimeMs,
        dateFormatted: formatIdeaDate(Math.floor(stat.mtimeMs / 1000), locale),
        baseBranch: 'IDEA Shelf',
        files: parseFilesFromPatch(patch),
        source: 'idea',
      });
    } catch {
      // ignore
    }
  }

  return results;
}

export async function loadShelves(
  cli: GitCli,
  repoRoot: string,
  locale: Locale
): Promise<ShelfEntry[]> {
  const ideaShelves = await loadIdeaShelves(repoRoot, locale);

  const legacyDir = await resolveLegacyShelfDir(cli, repoRoot);
  const indexPath = path.join(legacyDir, 'index.json');
  let legacyShelves: ShelfEntry[] = [];
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    const items = JSON.parse(raw) as StoredShelfMeta[];
    legacyShelves = items.map((item) => ({
      id: item.id,
      name: item.name,
      createdAt: item.createdAt,
      dateFormatted: formatIdeaDate(Math.floor(item.createdAt / 1000), locale),
      baseBranch: item.baseBranch,
      files: item.files,
      source: 'legacy',
    }));
  } catch {
    legacyShelves = [];
  }

  return [...ideaShelves, ...legacyShelves].sort((a, b) => b.createdAt - a.createdAt);
}

export async function readShelfPatch(
  cli: GitCli,
  repoRoot: string,
  shelfId: string
): Promise<{ meta: StoredShelfMeta; patch: string } | null> {
  if (shelfId.startsWith('idea:')) {
    const slug = shelfId.slice('idea:'.length);
    const shelfDir = resolveIdeaShelfDir(repoRoot);
    const xmlPath = path.join(shelfDir, `${slug}.xml`);
    try {
      const xml = await fs.readFile(xmlPath, 'utf8');
      const descMatch = xml.match(/<option\s+name="DESCRIPTION"\s+value="([^"]*)"/i);
      const dateMatch = xml.match(/<changelist[^>]*\bdate="(\d+)"/i);
      const pathMatch = xml.match(/<option\s+name="PATH"\s+value="([^"]*)"/i);

      let patchPath = path.join(shelfDir, slug, 'shelved.patch');
      if (pathMatch?.[1]) {
        const rawOptPath = unescapeXmlAttr(pathMatch[1]).replace(/^\$PROJECT_DIR\$\/?/, '');
        const candidate = path.resolve(repoRoot, rawOptPath);
        if (candidate.startsWith(`${path.resolve(repoRoot)}${path.sep}`)) {
          patchPath = candidate;
        }
      }
      const patch = await fs.readFile(patchPath, 'utf8');
      const files = parseFilesFromPatch(patch);
      return {
        meta: {
          id: shelfId,
          name: (descMatch && unescapeXmlAttr(descMatch[1]).trim()) || slug,
          createdAt: dateMatch ? Number(dateMatch[1]) : Date.now(),
          baseBranch: 'IDEA Shelf',
          files,
          patchFile: patchPath,
        },
        patch,
      };
    } catch {
      return null;
    }
  }

  if (shelfId.startsWith('idea-patch:')) {
    const fileName = shelfId.slice('idea-patch:'.length);
    const fullPath = path.join(resolveIdeaShelfDir(repoRoot), fileName);
    try {
      const [patch, stat] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
      return {
        meta: {
          id: shelfId,
          name: fileName.replace(/\.patch$/, ''),
          createdAt: stat.mtimeMs,
          baseBranch: 'IDEA Shelf',
          files: parseFilesFromPatch(patch),
          patchFile: fullPath,
        },
        patch,
      };
    } catch {
      return null;
    }
  }

  const dir = await resolveLegacyShelfDir(cli, repoRoot);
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

async function getUniqueIdeaShelfSlug(shelfDir: string, baseSlug: string): Promise<string> {
  let candidate = baseSlug;
  let counter = 1;
  while (true) {
    try {
      await fs.access(path.join(shelfDir, `${candidate}.xml`));
      candidate = `${baseSlug}_${counter}`;
      counter++;
    } catch {
      return candidate;
    }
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
  const shelfDir = resolveIdeaShelfDir(repoRoot);
  await fs.mkdir(shelfDir, { recursive: true });
  await ensureIdeaShelfExcluded(cli, repoRoot);

  const displayName = name.trim() || `搁置更改 ${new Date().toLocaleTimeString()}`;
  const slug = await getUniqueIdeaShelfSlug(shelfDir, sanitizeIdeaShelfName(displayName));
  const entryDir = path.join(shelfDir, slug);
  await fs.mkdir(entryDir, { recursive: true });

  const patchPath = path.join(entryDir, 'shelved.patch');
  await fs.writeFile(patchPath, patchContent, 'utf8');

  const createdAt = Date.now();
  const xmlContent = [
    `<changelist name="${escapeXmlAttr(slug)}" date="${createdAt}" recycled="false">`,
    `  <option name="PATH" value="$PROJECT_DIR$/.idea/shelf/${escapeXmlAttr(slug)}/shelved.patch" />`,
    `  <option name="DESCRIPTION" value="${escapeXmlAttr(displayName)}" />`,
    `</changelist>`,
    '',
  ].join('\n');
  await fs.writeFile(path.join(shelfDir, `${slug}.xml`), xmlContent, 'utf8');

  const parsedFiles = files.length > 0 ? files : parseFilesFromPatch(patchContent);
  return {
    id: `idea:${slug}`,
    name: displayName,
    createdAt,
    baseBranch: baseBranch || 'IDEA Shelf',
    files: parsedFiles,
    patchFile: patchPath,
  };
}

export async function removeShelfEntry(
  cli: GitCli,
  repoRoot: string,
  shelfId: string
): Promise<void> {
  if (shelfId.startsWith('idea:')) {
    const slug = shelfId.slice('idea:'.length);
    const shelfDir = resolveIdeaShelfDir(repoRoot);
    await fs.rm(path.join(shelfDir, slug), { recursive: true, force: true }).catch(() => {});
    await fs.unlink(path.join(shelfDir, `${slug}.xml`)).catch(() => {});
    return;
  }

  if (shelfId.startsWith('idea-patch:')) {
    const fileName = shelfId.slice('idea-patch:'.length);
    await fs.unlink(path.join(resolveIdeaShelfDir(repoRoot), fileName)).catch(() => {});
    return;
  }

  const dir = await resolveLegacyShelfDir(cli, repoRoot);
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
