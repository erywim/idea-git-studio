import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locale } from '../i18n';
import type {
  BranchInfo,
  RemoteInfo,
  RepoInfo,
  RepoOperationState,
  TagInfo,
  WorktreeInfo,
} from '../protocol/messages';
import { GitCli } from './cli';
import { formatIdeaDate } from './dateFormat';
import { parseUnmergedLsFilesOutput } from './operations';

const FIELD_SEP = '\x1f';

export interface RefsSnapshot {
  repo: RepoInfo;
  branches: BranchInfo[];
  tags: TagInfo[];
  remotes: RemoteInfo[];
  worktrees: WorktreeInfo[];
}

export interface StoredBranchPref {
  type: 'local' | 'remote';
  name: string;
}

export function parseUpstreamTrack(track: string): { ahead: number; behind: number } {
  let ahead = 0;
  let behind = 0;
  const aheadMatch = track.match(/ahead\s+(\d+)/);
  const behindMatch = track.match(/behind\s+(\d+)/);
  if (aheadMatch) {
    ahead = Number(aheadMatch[1]);
  }
  if (behindMatch) {
    behind = Number(behindMatch[1]);
  }
  return { ahead, behind };
}

export function parseBranchesOutput(
  stdout: string,
  favorites: StoredBranchPref[],
  recent: StoredBranchPref[]
): BranchInfo[] {
  const favSet = new Set(favorites.map((b) => `${b.type}:${b.name}`));
  const recentSet = new Set(recent.map((b) => `${b.type}:${b.name}`));
  const branches: BranchInfo[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine) {
      continue;
    }
    const parts = rawLine.split(FIELD_SEP);
    if (parts.length < 7) {
      continue;
    }
    const [refName, shortName, headMarker, objectName, upstreamShort, track, tsRaw] = parts;
    if (refName.endsWith('/HEAD') || shortName.endsWith('/HEAD')) {
      continue;
    }

    const isRemote = refName.startsWith('refs/remotes/');
    const type: 'local' | 'remote' = isRemote ? 'remote' : 'local';
    const remote = isRemote ? shortName.split('/')[0] : undefined;
    const { ahead, behind } = parseUpstreamTrack(track);
    const ts = Number(tsRaw);

    branches.push({
      name: shortName,
      fullName: refName,
      type,
      isCurrent: headMarker === '*',
      isFavorite: favSet.has(`${type}:${shortName}`),
      isRecent: recentSet.has(`${type}:${shortName}`),
      upstream: upstreamShort || undefined,
      ahead,
      behind,
      hash: objectName,
      remote,
      lastCommitTimestamp: Number.isFinite(ts) && ts > 0 ? ts : undefined,
    });
  }

  return branches;
}

export function parseTagsOutput(stdout: string): TagInfo[] {
  const tags: TagInfo[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    if (!rawLine) {
      continue;
    }
    const [name, objectType, objectName, peeledHash, subject, tsRaw] = rawLine.split(FIELD_SEP);
    if (!name) {
      continue;
    }
    const ts = Number(tsRaw);
    tags.push({
      name,
      hash: peeledHash || objectName,
      message: subject || undefined,
      isAnnotated: objectType === 'tag',
      timestamp: Number.isFinite(ts) && ts > 0 ? ts : undefined,
    });
  }
  return tags;
}

export function parseRemotesOutput(stdout: string): RemoteInfo[] {
  const map = new Map<string, RemoteInfo>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const match = rawLine.match(/^(\S+)\s+(.+?)\s+\((fetch|push)\)$/);
    if (!match) {
      continue;
    }
    const [, name, url, kind] = match;
    const existing = map.get(name) ?? { name, fetchUrl: url, pushUrl: url };
    if (kind === 'fetch') {
      existing.fetchUrl = url;
    } else {
      existing.pushUrl = url;
    }
    map.set(name, existing);
  }
  return [...map.values()];
}

export function parseWorktreesOutput(
  stdout: string,
  currentRepoRoot: string
): WorktreeInfo[] {
  const worktrees: WorktreeInfo[] = [];
  const normalizedCurrent = path.resolve(currentRepoRoot);
  const blocks = stdout.split(/\r?\n\r?\n/);

  for (const block of blocks) {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.replace(/\r$/, ''))
      .filter((l) => l.length > 0);
    if (lines.length === 0) {
      continue;
    }

    let wtPath = '';
    let headHash = '';
    let branch: string | undefined;
    let isDetached = false;
    let isBare = false;
    let locked = false;
    let lockReason: string | undefined;
    let prunable = false;
    let prunableReason: string | undefined;

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        wtPath = line.slice('worktree '.length);
      } else if (line.startsWith('HEAD ')) {
        headHash = line.slice('HEAD '.length).trim();
      } else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length).trim();
        branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
      } else if (line === 'detached') {
        isDetached = true;
      } else if (line === 'bare') {
        isBare = true;
      } else if (line === 'locked' || line.startsWith('locked ')) {
        locked = true;
        const r = line.slice('locked'.length).trim();
        if (r) {
          lockReason = r;
        }
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        prunable = true;
        const r = line.slice('prunable'.length).trim();
        if (r) {
          prunableReason = r;
        }
      }
    }

    if (!wtPath) {
      continue;
    }

    const resolvedWt = path.resolve(wtPath);
    const isMain = worktrees.length === 0;
    const isCurrent =
      process.platform === 'win32'
        ? resolvedWt.toLowerCase() === normalizedCurrent.toLowerCase()
        : resolvedWt === normalizedCurrent;

    worktrees.push({
      path: resolvedWt,
      headHash,
      branch,
      isDetached: isDetached || (!branch && !isBare),
      isMain,
      isCurrent,
      isBare: isBare || undefined,
      locked: locked || undefined,
      lockReason,
      prunable: prunable || undefined,
      prunableReason,
    });
  }

  return worktrees;
}

async function safeRealpath(p: string): Promise<string> {
  try {
    return await fs.realpath(p);
  } catch {
    return path.resolve(p);
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readTrimmed(p: string): Promise<string | undefined> {
  try {
    const val = (await fs.readFile(p, 'utf8')).trim();
    return val || undefined;
  } catch {
    return undefined;
  }
}

export async function detectOperationState(
  cli: GitCli,
  repoRoot: string,
  gitDir: string
): Promise<RepoOperationState | undefined> {
  const [isMerge, isRebaseMerge, isRebaseApply, isCherryPick, isRevert] = await Promise.all([
    exists(path.join(gitDir, 'MERGE_HEAD')),
    exists(path.join(gitDir, 'rebase-merge')),
    exists(path.join(gitDir, 'rebase-apply')),
    exists(path.join(gitDir, 'CHERRY_PICK_HEAD')),
    exists(path.join(gitDir, 'REVERT_HEAD')),
  ]);

  let kind: RepoOperationState['kind'] | undefined;
  let label = '';
  let branch: string | undefined;
  let step: number | undefined;
  let totalSteps: number | undefined;

  if (isRebaseMerge || isRebaseApply) {
    kind = 'rebase';
    label = 'Rebase';
    const rebaseDir = path.join(gitDir, isRebaseMerge ? 'rebase-merge' : 'rebase-apply');
    const [headName, stepRaw, totalRaw] = await Promise.all([
      readTrimmed(path.join(rebaseDir, 'head-name')),
      readTrimmed(path.join(rebaseDir, isRebaseMerge ? 'msgnum' : 'next')),
      readTrimmed(path.join(rebaseDir, isRebaseMerge ? 'end' : 'last')),
    ]);
    if (headName && headName !== 'detached HEAD') {
      branch = headName.replace(/^refs\/heads\//, '');
    }
    const parsedStep = stepRaw ? Number(stepRaw) : NaN;
    const parsedTotal = totalRaw ? Number(totalRaw) : NaN;
    if (Number.isFinite(parsedStep) && Number.isFinite(parsedTotal) && parsedTotal > 0) {
      step = parsedStep;
      totalSteps = parsedTotal;
    }
  } else if (isMerge) {
    kind = 'merge';
    label = 'Merge';
  } else if (isCherryPick) {
    kind = 'cherry-pick';
    label = 'Cherry-Pick';
  } else if (isRevert) {
    kind = 'revert';
    label = 'Revert';
  }

  if (!kind) {
    return undefined;
  }

  const unmerged = await cli.exec(['ls-files', '-u', '-z'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  const conflictedCount = parseUnmergedLsFilesOutput(unmerged.stdout).length;

  return { kind, label, conflictedCount, branch, step, totalSteps };
}

export async function loadRefsSnapshot(
  cli: GitCli,
  repoId: string,
  repoRoot: string,
  favorites: StoredBranchPref[],
  recent: StoredBranchPref[]
): Promise<RefsSnapshot> {
  const fmtBranch = [
    '%(refname)',
    '%(refname:short)',
    '%(HEAD)',
    '%(objectname)',
    '%(upstream:short)',
    '%(upstream:track)',
    '%(committerdate:unix)',
  ].join(FIELD_SEP);

  const fmtTag = [
    '%(refname:short)',
    '%(objecttype)',
    '%(objectname)',
    '%(*objectname)',
    '%(contents:subject)',
    '%(creatordate:unix)',
  ].join(FIELD_SEP);

  const [branchRes, tagRes, remoteRes, worktreeRes, headHashRes, headBranchRes, gitDirRes, userNameRes, userEmailRes] =
    await Promise.all([
      cli.exec(['for-each-ref', `--format=${fmtBranch}`, 'refs/heads', 'refs/remotes'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      cli.exec(['for-each-ref', '--sort=-creatordate', `--format=${fmtTag}`, 'refs/tags'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      cli.exec(['remote', '-v'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['worktree', 'list', '--porcelain'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['rev-parse', '--verify', 'HEAD'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['symbolic-ref', '--short', 'HEAD'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['rev-parse', '--git-dir'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['config', '--get', 'user.name'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['config', '--get', 'user.email'], { cwd: repoRoot, silent: true, allowNonZero: true }),
    ]);

  const branches = parseBranchesOutput(branchRes.stdout, favorites, recent);
  const tags = parseTagsOutput(tagRes.stdout);
  const remotes = parseRemotesOutput(remoteRes.stdout);
  const realRepoRoot = await safeRealpath(repoRoot);
  const worktrees = parseWorktreesOutput(worktreeRes.stdout, realRepoRoot);

  // Reconcile symlinked paths (e.g. /var vs /private/var on macOS) and missing directories
  await Promise.all(
    worktrees.map(async (wt) => {
      const wtExists = await exists(wt.path);
      if (!wtExists) {
        wt.prunable = true;
      } else {
        const realWt = await safeRealpath(wt.path);
        const same =
          process.platform === 'win32'
            ? realWt.toLowerCase() === realRepoRoot.toLowerCase()
            : realWt === realRepoRoot;
        if (same) {
          wt.isCurrent = true;
        }
      }
    })
  );

  // Annotate local branches that are checked out in another worktree
  const worktreeByBranch = new Map<string, WorktreeInfo>();
  for (const wt of worktrees) {
    if (wt.branch && !wt.isCurrent && !wt.isBare) {
      worktreeByBranch.set(wt.branch, wt);
    }
  }
  for (const b of branches) {
    if (b.type === 'local') {
      const wt = worktreeByBranch.get(b.name);
      if (wt) {
        b.worktreePath = wt.path;
        if (wt.prunable) {
          b.worktreePrunable = true;
        }
      }
    }
  }

  const headHash = headHashRes.exitCode === 0 ? headHashRes.stdout.trim() : '';
  const isDetached = headBranchRes.exitCode !== 0 && Boolean(headHash);
  const headBranch =
    headBranchRes.exitCode === 0
      ? headBranchRes.stdout.trim()
      : headHash
        ? headHash.slice(0, 7)
        : '(empty)';

  const gitDirRaw = gitDirRes.stdout.trim() || '.git';
  const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoRoot, gitDirRaw);
  const operationState = await detectOperationState(cli, repoRoot, gitDir);

  // During `git rebase`, Git detaches HEAD while replaying commits, so `for-each-ref %(HEAD)`
  // marks no branch as current. Restore `isCurrent` on the local branch being rebased so the
  // Branches pane keeps it pinned at position 0 above folders.
  if (!branches.some((b) => b.isCurrent) && operationState?.kind === 'rebase' && operationState.branch) {
    const rebasingLocal = branches.find(
      (b) => b.type === 'local' && b.name === operationState.branch
    );
    if (rebasingLocal) {
      rebasingLocal.isCurrent = true;
    }
  }

  const currentBranchInfo = branches.find((b) => b.isCurrent);

  const repo: RepoInfo = {
    id: repoId,
    name: path.basename(repoRoot) || repoRoot,
    rootPath: repoRoot,
    headBranch,
    isDetached,
    headHash,
    upstream: currentBranchInfo?.upstream,
    ahead: currentBranchInfo?.ahead ?? 0,
    behind: currentBranchInfo?.behind ?? 0,
    operationState,
    currentUserName: userNameRes.stdout.trim() || undefined,
    currentUserEmail: userEmailRes.stdout.trim() || undefined,
  };

  return { repo, branches, tags, remotes, worktrees };
}

export async function loadEnrichedWorktrees(
  cli: GitCli,
  repoRoot: string,
  locale: Locale
): Promise<WorktreeInfo[]> {
  const res = await cli.exec(['worktree', 'list', '--porcelain'], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  if (res.exitCode !== 0) {
    return [];
  }

  const realRepoRoot = await safeRealpath(repoRoot);
  const worktrees = parseWorktreesOutput(res.stdout, realRepoRoot);
  const now = new Date();

  await Promise.all(
    worktrees.map(async (wt) => {
      const wtExists = await exists(wt.path);
      if (!wtExists) {
        wt.prunable = true;
        return;
      }
      const realWt = await safeRealpath(wt.path);
      const same =
        process.platform === 'win32'
          ? realWt.toLowerCase() === realRepoRoot.toLowerCase()
          : realWt === realRepoRoot;
      if (same) {
        wt.isCurrent = true;
      }
      if (wt.isBare) {
        return;
      }

      const [logRes, statusRes] = await Promise.all([
        cli.exec(['log', '-n', '1', `--format=%s${FIELD_SEP}%at`], {
          cwd: wt.path,
          silent: true,
          allowNonZero: true,
        }),
        cli.exec(['status', '--porcelain=v1', '-z'], {
          cwd: wt.path,
          silent: true,
          allowNonZero: true,
        }),
      ]);

      if (logRes.exitCode === 0 && logRes.stdout.trim()) {
        const [subject, tsRaw] = logRes.stdout.trim().split(FIELD_SEP);
        wt.headSubject = subject || undefined;
        const ts = Number(tsRaw);
        if (Number.isFinite(ts) && ts > 0) {
          wt.headDateFormatted = formatIdeaDate(ts, locale, now);
        }
      }

      if (statusRes.exitCode === 0) {
        // Count changed entries in porcelain -z output (renames consume an extra NUL token)
        const tokens = statusRes.stdout.split('\0').filter(Boolean);
        let count = 0;
        for (let i = 0; i < tokens.length; i++) {
          const entry = tokens[i];
          count++;
          if (entry.length >= 2 && (entry[0] === 'R' || entry[0] === 'C' || entry[1] === 'R' || entry[1] === 'C')) {
            i++;
          }
        }
        wt.changedFilesCount = count;
      }
    })
  );

  return worktrees;
}
