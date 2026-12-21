import type { Locale } from '../i18n';
import type {
  CommitRecord,
  CommitRef,
  LogFilter,
  LogRow,
} from '../protocol/messages';
import { GitCli } from './cli';
import { formatFullDateTime, formatIdeaDate } from './dateFormat';
import { computeCommitGraph } from './graph';

const RECORD_SEP = '\x1e';
const FIELD_SEP = '\x1f';

const LOG_FORMAT = [
  '%H',  // full hash
  '%h',  // short hash
  '%P',  // parent hashes
  '%aN', // author name (respecting .mailmap)
  '%aE', // author email (respecting .mailmap)
  '%at', // author unix timestamp
  '%cN', // committer name (respecting .mailmap)
  '%cE', // committer email (respecting .mailmap)
  '%ct', // committer unix timestamp
  '%D',  // ref names
  '%s',  // subject
  '%b',  // body
].join(FIELD_SEP) + RECORD_SEP;

export function parseRefDecorations(raw: string, remoteNames: Set<string>): CommitRef[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }
  const refs: CommitRef[] = [];

  for (const tokenRaw of trimmed.split(',')) {
    const token = tokenRaw.trim();
    if (!token) {
      continue;
    }

    if (token.startsWith('HEAD -> ')) {
      const branch = token.slice('HEAD -> '.length).trim();
      refs.push({
        type: 'local',
        name: branch,
        fullName: `refs/heads/${branch}`,
        isCurrent: true,
      });
      continue;
    }

    if (token === 'HEAD') {
      refs.push({
        type: 'head',
        name: 'HEAD',
        fullName: 'HEAD',
        isCurrent: true,
      });
      continue;
    }

    if (token.startsWith('tag: ')) {
      const tagName = token.slice('tag: '.length).trim();
      refs.push({
        type: 'tag',
        name: tagName,
        fullName: `refs/tags/${tagName}`,
      });
      continue;
    }

    if (token === 'refs/stash') {
      refs.push({
        type: 'stash',
        name: 'stash',
        fullName: 'refs/stash',
      });
      continue;
    }

    if (token.endsWith('/HEAD')) {
      continue;
    }

    const slashIdx = token.indexOf('/');
    const maybeRemote = slashIdx > 0 ? token.slice(0, slashIdx) : '';
    if (maybeRemote && (remoteNames.has(maybeRemote) || token.startsWith('refs/remotes/'))) {
      const cleanName = token.replace(/^refs\/remotes\//, '');
      refs.push({
        type: 'remote',
        name: cleanName,
        fullName: `refs/remotes/${cleanName}`,
        remote: cleanName.split('/')[0],
      });
    } else {
      const cleanName = token.replace(/^refs\/heads\//, '');
      refs.push({
        type: 'local',
        name: cleanName,
        fullName: `refs/heads/${cleanName}`,
      });
    }
  }

  return refs;
}

export function parseLogOutput(stdout: string, remoteNames: Set<string> = new Set(['origin'])): CommitRecord[] {
  if (!stdout) {
    return [];
  }
  const commits: CommitRecord[] = [];
  const rawRecords = stdout.split(RECORD_SEP);

  for (const rawRecord of rawRecords) {
    const record = rawRecord.replace(/^\r?\n/, '');
    if (!record) {
      continue;
    }
    const fields = record.split(FIELD_SEP);
    if (fields.length < 11) {
      continue;
    }
    const [
      hash,
      shortHash,
      parentsRaw,
      authorName,
      authorEmail,
      authorDateRaw,
      committerName,
      committerEmail,
      committerDateRaw,
      refsRaw,
      subject,
      bodyRaw = '',
    ] = fields;

    const cleanHash = hash.trim();
    if (!cleanHash || cleanHash.length < 7) {
      continue;
    }

    commits.push({
      hash: cleanHash,
      shortHash: shortHash.trim() || cleanHash.slice(0, 7),
      parents: parentsRaw.trim() ? parentsRaw.trim().split(/\s+/) : [],
      authorName,
      authorEmail,
      authorDate: Number(authorDateRaw) || 0,
      committerName,
      committerEmail,
      committerDate: Number(committerDateRaw) || 0,
      subject,
      body: bodyRaw.trimEnd(),
      refs: parseRefDecorations(refsRaw, remoteNames),
    });
  }

  return commits;
}

export function buildLogArgs(filter: LogFilter, limit: number): string[] {
  const args: string[] = ['log', `--format=${LOG_FORMAT}`, `--max-count=${limit + 1}`];

  if (filter.sortOrder === 'topo') {
    args.push('--topo-order');
  } else {
    args.push('--date-order');
  }

  if (filter.firstParentOnly) {
    args.push('--first-parent');
  }

  // Branch scope
  if (filter.branches.length > 0) {
    for (const ref of filter.branches) {
      args.push(ref);
    }
  } else {
    switch (filter.branchPreset) {
      case 'head':
        args.push('HEAD');
        break;
      case 'local':
        args.push('--branches');
        break;
      case 'remote':
        args.push('--remotes');
        break;
      case 'all':
      default:
        args.push('--branches', '--remotes', '--tags', 'HEAD');
        break;
    }
  }

  // User filters
  for (const user of filter.users) {
    if (user.trim()) {
      args.push(`--author=${user.trim()}`);
    }
  }

  // Date filters
  const now = new Date();
  if (filter.datePreset === '24h') {
    args.push(`--after=${new Date(now.getTime() - 24 * 3600 * 1000).toISOString()}`);
  } else if (filter.datePreset === '7d') {
    args.push(`--after=${new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString()}`);
  } else if (filter.datePreset === '30d') {
    args.push(`--after=${new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString()}`);
  } else if (filter.datePreset === 'custom') {
    if (filter.dateAfter) {
      args.push(`--after=${filter.dateAfter}`);
    }
    if (filter.dateBefore) {
      args.push(`--before=${filter.dateBefore}`);
    }
  }

  // Text / Hash search
  const query = filter.query.trim();
  const isLikelyHash = /^[0-9a-f]{4,40}$/i.test(query) && !filter.isRegex;
  if (query && !isLikelyHash) {
    if (filter.isRegex) {
      args.push('--extended-regexp');
    } else {
      args.push('--fixed-strings');
    }
    if (!filter.matchCase) {
      args.push('--regexp-ignore-case');
    }
    args.push(`--grep=${query}`);
  }

  // Path filters
  const cleanPaths = filter.paths.map((p) => p.trim()).filter(Boolean);
  if (cleanPaths.length > 0) {
    args.push('--', ...cleanPaths);
  } else if (filter.branches.length > 0) {
    // Disambiguate branch names that collide with a directory/file path (e.g. branch "test" with "test/").
    args.push('--');
  }

  return args;
}

export function decorateLogRows(
  commits: CommitRecord[],
  headHash: string,
  locale: Locale,
  currentUserEmail?: string,
  currentUserName?: string,
  now: Date = new Date()
): LogRow[] {
  const graphRows = computeCommitGraph(commits, headHash);
  const emailLower = currentUserEmail?.toLowerCase();
  const nameLower = currentUserName?.toLowerCase();

  return commits.map((commit, idx) => {
    const isMine =
      (Boolean(emailLower) && commit.authorEmail.toLowerCase() === emailLower) ||
      (Boolean(nameLower) && commit.authorName.toLowerCase() === nameLower);
    return {
      ...commit,
      graph: graphRows[idx],
      dateFormatted: formatIdeaDate(commit.authorDate, locale, now),
      dateFull: formatFullDateTime(commit.authorDate),
      isMine,
    };
  });
}

export async function findCommitIndexInLog(
  cli: GitCli,
  repoRoot: string,
  filter: LogFilter,
  targetHash: string,
  maxScan = 25000
): Promise<number> {
  const cleanTarget = targetHash.trim().toLowerCase();
  if (!cleanTarget) {
    return -1;
  }
  const args = buildLogArgs(filter, maxScan - 1);
  // Swap format to hash-only (`%H`) for ultra-fast scan (~15-30ms for thousands of commits)
  const fmtIdx = args.findIndex((a) => a.startsWith('--format='));
  if (fmtIdx >= 0) {
    args[fmtIdx] = '--format=%H';
  }
  const res = await cli.exec(args, { cwd: repoRoot, silent: true, allowNonZero: true });
  if (res.exitCode !== 0 || !res.stdout) {
    return -1;
  }
  const lines = res.stdout.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].trim().toLowerCase();
    if (h && (h === cleanTarget || h.startsWith(cleanTarget))) {
      return i;
    }
  }
  return -1;
}

export async function loadCommitLog(
  cli: GitCli,
  repoRoot: string,
  filter: LogFilter,
  limit: number,
  options: {
    headHash: string;
    remoteNames: Set<string>;
    locale: Locale;
    currentUserEmail?: string;
    currentUserName?: string;
  }
): Promise<{ rows: LogRow[]; hasMore: boolean }> {
  const cappedLimit = Math.min(Math.max(limit, 50), 25000);
  const query = filter.query.trim();
  const isLikelyHash = /^[0-9a-f]{4,40}$/i.test(query) && !filter.isRegex;

  // If the search query looks like a commit hash, check direct hash lookup too
  let directHashCommit: CommitRecord | null = null;
  if (isLikelyHash) {
    const single = await cli.exec(['log', '-n', '1', `--format=${LOG_FORMAT}`, query], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (single.exitCode === 0) {
      const parsed = parseLogOutput(single.stdout, options.remoteNames);
      directHashCommit = parsed[0] ?? null;
    }
  }

  const args = buildLogArgs(
    isLikelyHash ? { ...filter, query: '' } : filter,
    cappedLimit
  );

  // If hash query didn't resolve as a direct rev, still grep commit messages for it
  if (isLikelyHash && !directHashCommit) {
    const hashGrepFilter = { ...filter };
    const grepArgs = buildLogArgs({ ...hashGrepFilter, isRegex: false }, cappedLimit);
    const grepIdx = grepArgs.indexOf('--');
    const grepFlags = ['--fixed-strings', '--regexp-ignore-case', `--grep=${query}`];
    if (grepIdx >= 0) {
      grepArgs.splice(grepIdx, 0, ...grepFlags);
    } else {
      grepArgs.push(...grepFlags);
    }
    const res = await cli.exec(grepArgs, { cwd: repoRoot, silent: true, allowNonZero: true });
    const parsed = parseLogOutput(res.stdout, options.remoteNames);
    const hasMore = parsed.length > cappedLimit;
    const sliced = hasMore ? parsed.slice(0, cappedLimit) : parsed;
    return {
      rows: decorateLogRows(
        sliced,
        options.headHash,
        options.locale,
        options.currentUserEmail,
        options.currentUserName
      ),
      hasMore,
    };
  }

  if (directHashCommit) {
    return {
      rows: decorateLogRows(
        [directHashCommit],
        options.headHash,
        options.locale,
        options.currentUserEmail,
        options.currentUserName
      ),
      hasMore: false,
    };
  }

  const res = await cli.exec(args, { cwd: repoRoot, silent: true, allowNonZero: true });
  if (res.exitCode !== 0) {
    // Empty repository (no commits yet) returns non-zero on git log
    return { rows: [], hasMore: false };
  }

  const parsed = parseLogOutput(res.stdout, options.remoteNames);
  const hasMore = parsed.length > cappedLimit;
  const sliced = hasMore ? parsed.slice(0, cappedLimit) : parsed;

  return {
    rows: decorateLogRows(
      sliced,
      options.headHash,
      options.locale,
      options.currentUserEmail,
      options.currentUserName
    ),
    hasMore,
  };
}

export async function loadFileHistory(
  cli: GitCli,
  repoRoot: string,
  filePath: string,
  limit: number,
  options: {
    headHash: string;
    remoteNames: Set<string>;
    locale: Locale;
    currentUserEmail?: string;
    currentUserName?: string;
    upToHash?: string;
    startLine?: number;
    endLine?: number;
  }
): Promise<{ rows: LogRow[]; hasMore: boolean }> {
  const cappedLimit = Math.min(Math.max(limit, 50), 5000);
  const args: string[] = ['log', `--format=${LOG_FORMAT}`, `--max-count=${cappedLimit + 1}`];

  if (options.startLine !== undefined && options.endLine !== undefined) {
    args.push('--no-patch', `-L`, `${options.startLine},${options.endLine}:${filePath}`);
    if (options.upToHash) {
      args.push(options.upToHash);
    }
  } else {
    if (options.upToHash) {
      args.push(options.upToHash);
    }
    args.push('--follow', '--', filePath);
  }

  const res = await cli.exec(args, { cwd: repoRoot, silent: true, allowNonZero: true });
  if (res.exitCode !== 0) {
    return { rows: [], hasMore: false };
  }
  const parsed = parseLogOutput(res.stdout, options.remoteNames);
  const hasMore = parsed.length > cappedLimit;
  const sliced = hasMore ? parsed.slice(0, cappedLimit) : parsed;
  return {
    rows: decorateLogRows(
      sliced,
      options.headHash,
      options.locale,
      options.currentUserEmail,
      options.currentUserName
    ),
    hasMore,
  };
}

export async function loadDistinctAuthors(cli: GitCli, repoRoot: string): Promise<string[]> {
  const res = await cli.exec(['log', '--branches', '--remotes', '--tags', 'HEAD', '--max-count=1000', '--format=%aN'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  if (res.exitCode !== 0) {
    return [];
  }
  const seen = new Set<string>();
  for (const line of res.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) {
      seen.add(trimmed);
    }
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}
