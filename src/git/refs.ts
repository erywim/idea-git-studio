import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BranchInfo,
  RemoteInfo,
  RepoInfo,
  RepoOperationState,
  TagInfo,
} from '../protocol/messages';
import { GitCli } from './cli';
import { parseUnmergedLsFilesOutput } from './operations';

const FIELD_SEP = '\x1f';

export interface RefsSnapshot {
  repo: RepoInfo;
  branches: BranchInfo[];
  tags: TagInfo[];
  remotes: RemoteInfo[];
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

  const [branchRes, tagRes, remoteRes, headHashRes, headBranchRes, gitDirRes, userNameRes, userEmailRes] =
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
      cli.exec(['rev-parse', '--verify', 'HEAD'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['symbolic-ref', '--short', 'HEAD'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['rev-parse', '--git-dir'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['config', '--get', 'user.name'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      cli.exec(['config', '--get', 'user.email'], { cwd: repoRoot, silent: true, allowNonZero: true }),
    ]);

  const branches = parseBranchesOutput(branchRes.stdout, favorites, recent);
  const tags = parseTagsOutput(tagRes.stdout);
  const remotes = parseRemotesOutput(remoteRes.stdout);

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

  return { repo, branches, tags, remotes };
}
