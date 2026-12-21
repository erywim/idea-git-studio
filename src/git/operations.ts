import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Locale } from '../i18n';
import type {
  BranchComparePayload,
  ChangedFile,
  DiffHunk,
  InteractiveRebaseEntry,
  PushPreviewPayload,
} from '../protocol/messages';
import {
  getGitErrorMessage,
  GitCli,
  GitCommandError,
  isLocalChangesOverwriteError,
  isMergeConflictError,
  isNetworkError,
  isRebaseNoChangesError,
  isRemoteRefMissingError,
  isUntrackedOverwriteError,
  parseUntrackedOverwriteFiles,
} from './cli';
import { loadRefRangeFiles, loadWorkingPairContents } from './details';
import { buildSingleHunkPatch } from './diffEngine';
import { decorateLogRows, parseLogOutput } from './log';
import { loadWorkingTreeStatus, readShelfPatch, removeShelfEntry, saveShelf } from './status';

export type SmartCheckoutChoice = 'backup' | 'stash' | 'cancel';

export type UnstagedBeforeContinueChoice = 'stash' | 'stage' | 'cancel';

export interface ContinueOperationResult {
  outcome: 'completed' | 'cancelled';
  stashedWip?: boolean;
  stashedHash?: string;
  skippedEmpty?: boolean;
}

export interface AbortOperationResult {
  safetyBackupHash?: string;
}

export interface ResetBranchResult {
  safetyBackupHash?: string;
}

export interface GitRunControl {
  signal?: AbortSignal;
  onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
}

export interface OperationCallbacks {
  confirmUntrackedBackup?: (files: string[]) => Promise<boolean>;
  confirmStashAndRetry?: (actionLabel: string) => Promise<boolean>;
  confirmForceDeleteBranch?: (branchName: string, reason: string) => Promise<boolean>;
  confirmOfflineApplyCachedRemote?: (
    remoteRef: string,
    incomingCount: number,
    isRebase: boolean
  ) => Promise<boolean>;
  resolveUnstagedBeforeContinue?: (
    files: string[],
    opLabel: string
  ) => Promise<UnstagedBeforeContinueChoice>;
  onPreOpStashSaved?: (stashHash: string) => Promise<void>;
  onPreOpStashConsumed?: () => Promise<void>;
  onMidOpStashSaved?: (stashHash: string) => Promise<void>;
  onConflictsDetected?: (conflictedFiles: string[]) => Promise<void>;
}

export function parseUnmergedLsFilesOutput(stdout: string): string[] {
  if (!stdout) {
    return [];
  }
  const unique = new Set<string>();
  for (const entry of stdout.split('\0')) {
    if (!entry) {
      continue;
    }
    const tabIdx = entry.indexOf('\t');
    const filePath = tabIdx >= 0 ? entry.slice(tabIdx + 1) : '';
    if (filePath) {
      unique.add(filePath);
    }
  }
  return [...unique];
}

export interface UpdateBranchResult {
  status: 'updated' | 'up-to-date' | 'ahead' | 'diverged' | 'no-upstream';
  branchName: string;
  remoteName?: string;
  remoteBranch?: string;
  fromHash?: string;
  toHash?: string;
  offlineFallback?: boolean;
}

export interface DeleteBranchResult {
  alreadyDeletedOnRemote?: boolean;
}

export interface RemoteRefsDiff {
  changed: boolean;
  updatedRefs: string[];
  addedRefs: string[];
  prunedRefs: string[];
}

export function parseRemoteRefsMap(stdout: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    if (tab <= 0) {
      continue;
    }
    const sha = line.slice(0, tab).trim();
    const ref = line.slice(tab + 1).trim();
    if (sha && ref && !ref.endsWith('/HEAD')) {
      map.set(ref.replace(/^refs\/remotes\//, ''), sha);
    }
  }
  return map;
}

export function diffRemoteRefsSnapshot(
  before: Map<string, string>,
  after: Map<string, string>
): RemoteRefsDiff {
  const updatedRefs: string[] = [];
  const addedRefs: string[] = [];
  const prunedRefs: string[] = [];

  for (const [ref, sha] of after) {
    const prev = before.get(ref);
    if (prev === undefined) {
      addedRefs.push(ref);
    } else if (prev !== sha) {
      updatedRefs.push(ref);
    }
  }
  for (const ref of before.keys()) {
    if (!after.has(ref)) {
      prunedRefs.push(ref);
    }
  }

  return {
    changed: updatedRefs.length > 0 || addedRefs.length > 0 || prunedRefs.length > 0,
    updatedRefs,
    addedRefs,
    prunedRefs,
  };
}

export function suggestWorktreePath(repoRoot: string, branchName: string): string {
  const resolvedRoot = path.resolve(repoRoot);
  const parentDir = path.dirname(resolvedRoot);
  const repoBase = path.basename(resolvedRoot) || 'repo';
  const sanitized = branchName
    .trim()
    .replace(/^refs\/(heads|remotes)\//, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'worktree';
  return path.join(parentDir, `${repoBase}-${sanitized}`);
}

export class GitOperations {
  constructor(private readonly cli: GitCli) {}

  async getCurrentBranch(repoRoot: string): Promise<string> {
    const res = await this.cli.exec(['branch', '--show-current'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    return res.stdout.trim();
  }

  async hasLocalBranch(repoRoot: string, branchName: string): Promise<boolean> {
    const res = await this.cli.exec(['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    return res.exitCode === 0;
  }

  async hasRemoteTrackingBranch(repoRoot: string, remoteBranch: string): Promise<boolean> {
    const res = await this.cli.exec(
      ['show-ref', '--verify', '--quiet', `refs/remotes/${remoteBranch}`],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    return res.exitCode === 0;
  }

  async getUnmergedFiles(repoRoot: string): Promise<string[]> {
    const res = await this.cli.exec(['ls-files', '-u', '-z'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    return parseUnmergedLsFilesOutput(res.stdout);
  }

  async resolveConflictSide(
    repoRoot: string,
    paths: string[],
    side: 'ours' | 'theirs'
  ): Promise<void> {
    if (paths.length === 0) {
      return;
    }
    const stage = side === 'ours' ? '2' : '3';
    for (const filePath of paths) {
      const stageExists = await this.cli.exec(['cat-file', '-e', `:${stage}:${filePath}`], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
      if (stageExists.exitCode === 0) {
        await this.cli.exec(['checkout', `--${side}`, '--', filePath], { cwd: repoRoot });
        await this.cli.exec(['add', '--', filePath], { cwd: repoRoot });
      } else {
        // Modify/delete conflict where the chosen side deleted the file
        await this.cli.exec(['rm', '-f', '--ignore-unmatch', '--', filePath], { cwd: repoRoot });
      }
    }
  }

  async fetchAll(repoRoot: string, control?: GitRunControl): Promise<void> {
    await this.cli.exec(['fetch', '--all', '--prune', '--progress'], {
      cwd: repoRoot,
      signal: control?.signal,
      onOutput: control?.onOutput,
    });
  }

  /**
   * Background silent fetch (`git fetch --all --prune`) that returns an exact diff
   * of updated, added, and pruned remote-tracking refs so callers only refresh UI
   * and log concise console entries when remote state actually changed.
   */
  async fetchAllSilent(repoRoot: string, signal?: AbortSignal): Promise<RemoteRefsDiff> {
    const readRefs = async (): Promise<Map<string, string>> => {
      const res = await this.cli.exec(
        ['for-each-ref', '--format=%(objectname)\t%(refname)', 'refs/remotes'],
        { cwd: repoRoot, silent: true, allowNonZero: true }
      );
      return parseRemoteRefsMap(res.stdout);
    };

    const before = await readRefs();
    await this.cli.exec(['fetch', '--all', '--prune'], {
      cwd: repoRoot,
      silent: true,
      signal,
    });
    const after = await readRefs();
    return diffRemoteRefsSnapshot(before, after);
  }

  /**
   * IntelliJ IDEA `GitPreservingProcess` + `GitStashChangesSaver`:
   * - Before any history-mutating operation (pull, rebase, merge, cherry-pick, revert),
   *   saves tracked local modifications into a visible Git Stash (NEVER Git's hidden `--autostash`)
   *   anchored on `orig-head`.
   * - If the operation succeeds immediately -> restores the stash cleanly (`pop --index` with fallback).
   * - If the operation pauses on conflicts -> keeps the stash safely persisted in `refs/stash`
   *   until the entire operation finishes OR aborts (on abort, HEAD returns to `orig-head` so
   *   restoring `preOpStash` is mathematically guaranteed 0-conflict!).
   * - If the operation fails for a non-conflict reason (e.g. network error) -> immediately restores
   *   the stash back onto `orig-head` so code is never stranded.
   */
  private async runWithPreservedChanges(
    repoRoot: string,
    label: string,
    action: () => Promise<void>,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    const status = await loadWorkingTreeStatus(this.cli, repoRoot);
    let preOpHash: string | undefined;

    if (
      status.conflictedFiles.length === 0 &&
      (status.stagedFiles.length > 0 || status.unstagedFiles.length > 0)
    ) {
      preOpHash = await this.saveChangesToStash(
        repoRoot,
        `IDEA Git: ${label} (${new Date().toISOString()})`,
        { includeUntracked: false, keepIndex: false }
      );
      if (preOpHash && callbacks.onPreOpStashSaved) {
        await callbacks.onPreOpStashSaved(preOpHash);
      }
    }

    const restorePreOp = async (): Promise<void> => {
      if (!preOpHash) {
        return;
      }
      const hash = preOpHash;
      preOpHash = undefined;
      if (callbacks.onPreOpStashConsumed) {
        await callbacks.onPreOpStashConsumed();
      }
      await this.restoreStashByHash(repoRoot, hash, callbacks, { tryIndex: true });
    };

    try {
      await action();
      await restorePreOp();
      return;
    } catch (error) {
      const unmerged = await this.getUnmergedFiles(repoRoot);
      if (unmerged.length > 0 || isMergeConflictError(error)) {
        // Leave `preOpHash` safely in Stash until continue completes or operation aborts!
        if (callbacks.onConflictsDetected) {
          await callbacks.onConflictsDetected(unmerged);
        }
        throw error;
      }

      if (isUntrackedOverwriteError(error)) {
        const files = parseUntrackedOverwriteFiles(error);
        if (files.length > 0 && callbacks.confirmUntrackedBackup) {
          const ok = await callbacks.confirmUntrackedBackup(files);
          if (ok) {
            await this.stashUntrackedFiles(repoRoot, files, label);
            try {
              await action();
              await restorePreOp();
              return;
            } catch (retryErr) {
              const retryUnmerged = await this.getUnmergedFiles(repoRoot);
              if (retryUnmerged.length > 0 || isMergeConflictError(retryErr)) {
                if (callbacks.onConflictsDetected) {
                  await callbacks.onConflictsDetected(retryUnmerged);
                }
              } else {
                await restorePreOp().catch(() => {});
              }
              throw retryErr;
            }
          }
        }
      }

      // Operation failed without pausing (e.g. network/auth error) -> restore pre-op stash immediately
      await restorePreOp().catch(() => {});
      throw error;
    }
  }

  async pull(
    repoRoot: string,
    rebase = false,
    callbacks: OperationCallbacks = {},
    control?: GitRunControl
  ): Promise<void> {
    const label = rebase ? 'Pull --rebase' : 'Pull';
    const args = rebase
      ? ['pull', '--progress', '--rebase']
      : ['pull', '--progress', '--no-rebase'];
    try {
      await this.runWithPreservedChanges(
        repoRoot,
        label,
        async () => {
          await this.cli.exec(args, {
            cwd: repoRoot,
            signal: control?.signal,
            onOutput: control?.onOutput,
          });
        },
        callbacks
      );
    } catch (error) {
      // Offline recovery: if network failed during pull, check whether earlier auto-fetch
      // already cached incoming commits locally under the upstream remote-tracking ref.
      if (isNetworkError(error) && callbacks.confirmOfflineApplyCachedRemote) {
        const upstreamRes = await this.cli.exec(
          ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
          { cwd: repoRoot, silent: true, allowNonZero: true }
        );
        const upstreamRef = upstreamRes.exitCode === 0 ? upstreamRes.stdout.trim() : '';
        if (upstreamRef) {
          const countRes = await this.cli.exec(['rev-list', '--count', `HEAD..${upstreamRef}`], {
            cwd: repoRoot,
            silent: true,
            allowNonZero: true,
          });
          const incomingCount = Number.parseInt(countRes.stdout.trim(), 10) || 0;
          if (incomingCount > 0) {
            const applyOffline = await callbacks.confirmOfflineApplyCachedRemote(
              upstreamRef,
              incomingCount,
              rebase
            );
            if (applyOffline) {
              await this.runWithPreservedChanges(
                repoRoot,
                `${label} (offline from ${upstreamRef})`,
                async () => {
                  await this.cli.exec([rebase ? 'rebase' : 'merge', upstreamRef], {
                    cwd: repoRoot,
                    signal: control?.signal,
                    onOutput: control?.onOutput,
                  });
                },
                callbacks
              );
              return;
            }
          }
        }
      }
      throw error;
    }
  }

  /**
   * IntelliJ IDEA "Update Selected" for a non-current local branch:
   * fetches its remote tracking branch and fast-forwards refs/heads/<branch>
   * without switching HEAD or modifying the working tree / index.
   */
  async updateBranchWithoutCheckout(
    repoRoot: string,
    branchName: string
  ): Promise<UpdateBranchResult> {
    const remoteRes = await this.cli.exec(
      ['config', '--get', `branch.${branchName}.remote`],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    const mergeRes = await this.cli.exec(
      ['config', '--get', `branch.${branchName}.merge`],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );

    let remoteName = remoteRes.exitCode === 0 ? remoteRes.stdout.trim() : '';
    let remoteBranch =
      mergeRes.exitCode === 0
        ? mergeRes.stdout.trim().replace(/^refs\/heads\//, '')
        : '';

    if (!remoteName || !remoteBranch) {
      // Fallback: match existing remote-tracking ref with same branch name
      const remotesOut = await this.cli.exec(['remote'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
      const remoteList = remotesOut.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const preferred = remoteList.includes('origin')
        ? ['origin', ...remoteList.filter((r) => r !== 'origin')]
        : remoteList;
      for (const rem of preferred) {
        const check = await this.cli.exec(
          ['show-ref', '--verify', '--quiet', `refs/remotes/${rem}/${branchName}`],
          { cwd: repoRoot, silent: true, allowNonZero: true }
        );
        if (check.exitCode === 0) {
          remoteName = rem;
          remoteBranch = branchName;
          break;
        }
      }
    }

    if (!remoteName || !remoteBranch) {
      return { status: 'no-upstream', branchName };
    }

    // 1. Fetch latest remote tip into refs/remotes/<remote>/<remoteBranch>
    // If offline/network fails but the remote-tracking ref is already cached locally
    // (e.g. via periodic auto-fetch), gracefully fall back to the cached ref!
    let offlineFallback = false;
    try {
      await this.cli.exec(
        ['fetch', '--progress', remoteName, `+refs/heads/${remoteBranch}:refs/remotes/${remoteName}/${remoteBranch}`],
        { cwd: repoRoot }
      );
    } catch (err) {
      if (
        isNetworkError(err) &&
        (await this.hasRemoteTrackingBranch(repoRoot, `${remoteName}/${remoteBranch}`))
      ) {
        offlineFallback = true;
      } else {
        throw err;
      }
    }

    const localHashRes = await this.cli.exec(['rev-parse', `refs/heads/${branchName}`], {
      cwd: repoRoot,
      silent: true,
    });
    const remoteHashRes = await this.cli.exec(
      ['rev-parse', `refs/remotes/${remoteName}/${remoteBranch}`],
      { cwd: repoRoot, silent: true }
    );
    const fromHash = localHashRes.stdout.trim();
    const toHash = remoteHashRes.stdout.trim();

    if (fromHash === toHash) {
      return {
        status: 'up-to-date',
        branchName,
        remoteName,
        remoteBranch,
        fromHash,
        toHash,
        offlineFallback,
      };
    }

    // 2. Check if local branch can be cleanly fast-forwarded
    const canFastForward = await this.cli.exec(
      ['merge-base', '--is-ancestor', fromHash, toHash],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    if (canFastForward.exitCode === 0) {
      // Local ref-to-ref fetch enforces fast-forward, updates reflog, and respects linked worktrees.
      await this.cli.exec(
        ['fetch', '.', `refs/remotes/${remoteName}/${remoteBranch}:refs/heads/${branchName}`],
        { cwd: repoRoot }
      );
      return {
        status: 'updated',
        branchName,
        remoteName,
        remoteBranch,
        fromHash,
        toHash,
        offlineFallback,
      };
    }

    // 3. Check if local branch is strictly ahead (no incoming commits)
    const isAheadOnly = await this.cli.exec(
      ['merge-base', '--is-ancestor', toHash, fromHash],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    if (isAheadOnly.exitCode === 0) {
      return {
        status: 'ahead',
        branchName,
        remoteName,
        remoteBranch,
        fromHash,
        toHash,
        offlineFallback,
      };
    }

    return {
      status: 'diverged',
      branchName,
      remoteName,
      remoteBranch,
      fromHash,
      toHash,
      offlineFallback,
    };
  }

  async fetchRemoteBranch(repoRoot: string, remoteFullName: string): Promise<void> {
    const slashIdx = remoteFullName.indexOf('/');
    if (slashIdx <= 0) {
      await this.fetchAll(repoRoot);
      return;
    }
    const remoteName = remoteFullName.slice(0, slashIdx);
    const remoteBranch = remoteFullName.slice(slashIdx + 1);
    await this.cli.exec(
      ['fetch', '--progress', remoteName, `+refs/heads/${remoteBranch}:refs/remotes/${remoteName}/${remoteBranch}`],
      { cwd: repoRoot }
    );
  }

  async push(
    repoRoot: string,
    options: {
      remoteName?: string;
      localBranch?: string;
      remoteBranch?: string;
      forceWithLease?: boolean;
      pushTags?: boolean;
      setUpstream?: boolean;
      signal?: AbortSignal;
      onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
    } = {}
  ): Promise<void> {
    const args = ['push', '--progress'];
    if (options.forceWithLease) {
      args.push('--force-with-lease');
    }
    if (options.setUpstream) {
      args.push('-u');
    }
    if (options.remoteName) {
      args.push(options.remoteName);
      if (options.localBranch) {
        const refspec =
          options.remoteBranch && options.remoteBranch !== options.localBranch
            ? `${options.localBranch}:${options.remoteBranch}`
            : options.localBranch;
        args.push(refspec);
      }
    }
    await this.cli.exec(args, {
      cwd: repoRoot,
      signal: options.signal,
      onOutput: options.onOutput,
    });

    if (options.pushTags) {
      await this.cli.exec(['push', '--progress', options.remoteName || 'origin', '--tags'], {
        cwd: repoRoot,
        signal: options.signal,
        onOutput: options.onOutput,
      });
    }
  }

  async getPushPreview(
    repoId: string,
    repoRoot: string,
    remoteNames: Set<string>,
    override?: { remoteName?: string; remoteBranch?: string }
  ): Promise<PushPreviewPayload> {
    const localBranch = (await this.getCurrentBranch(repoRoot)) || 'HEAD';
    const [remotesRes, upstreamRes, branchRemoteRes] = await Promise.all([
      this.cli.exec(['remote'], { cwd: repoRoot, silent: true, allowNonZero: true }),
      this.cli.exec(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      localBranch !== 'HEAD'
        ? this.cli.exec(['config', '--get', `branch.${localBranch}.remote`], {
            cwd: repoRoot,
            silent: true,
            allowNonZero: true,
          })
        : Promise.resolve({ exitCode: 1, stdout: '', stderr: '', durationMs: 0 }),
    ]);

    const liveRemotes = remotesRes.exitCode === 0
      ? remotesRes.stdout.split(/\r?\n/).map((r) => r.trim()).filter(Boolean)
      : [...remoteNames];
    const availableRemotes = liveRemotes.length > 0 ? liveRemotes : [...remoteNames];
    const activeRemoteSet = new Set(availableRemotes);

    let defaultRemote =
      (branchRemoteRes.exitCode === 0 && branchRemoteRes.stdout.trim()) ||
      (availableRemotes.includes('origin') ? 'origin' : availableRemotes[0]) ||
      'origin';
    let defaultBranch = localBranch;

    if (upstreamRes.exitCode === 0 && upstreamRes.stdout.trim()) {
      const upstream = upstreamRes.stdout.trim();
      const matchedRemote = availableRemotes
        .slice()
        .sort((a, b) => b.length - a.length)
        .find((r) => upstream.startsWith(`${r}/`));
      if (matchedRemote) {
        defaultRemote = matchedRemote;
        defaultBranch = upstream.slice(matchedRemote.length + 1);
      } else {
        const slashIdx = upstream.indexOf('/');
        if (slashIdx > 0) {
          defaultRemote = upstream.slice(0, slashIdx);
          defaultBranch = upstream.slice(slashIdx + 1);
        }
      }
    }

    const remoteName = override?.remoteName?.trim() || defaultRemote;
    const remoteBranch = override?.remoteBranch?.trim() || defaultBranch;

    const remoteTrackingRef = `${remoteName}/${remoteBranch}`;
    const trackingExists = await this.hasRemoteTrackingBranch(repoRoot, remoteTrackingRef);
    const isNewRemoteBranch = !trackingExists;
    const rangeSpec = trackingExists ? `${remoteTrackingRef}..${localBranch}` : localBranch;

    const fmt = [
      '%H', '%h', '%P', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%D', '%s', '%b',
    ].join('\x1f') + '\x1e';
    const logRes = await this.cli.exec(['log', '--max-count=100', `--format=${fmt}`, rangeSpec], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const commits = parseLogOutput(logRes.stdout, activeRemoteSet.size > 0 ? activeRemoteSet : remoteNames);

    let files: ChangedFile[] = [];
    if (!isNewRemoteBranch && commits.length > 0) {
      files = await loadRefRangeFiles(cliWith(this.cli), repoRoot, remoteTrackingRef, localBranch);
    } else if (commits.length > 0) {
      const oldest = commits[commits.length - 1];
      const baseRef = oldest.parents[0] || '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
      files = await loadRefRangeFiles(cliWith(this.cli), repoRoot, baseRef, localBranch);
    }

    return {
      repoId,
      localBranch,
      remoteName,
      remoteBranch,
      availableRemotes,
      isNewRemoteBranch,
      commits,
      files,
    };
  }

  /**
   * Saves conflicting untracked files into visible Git Stash (`git stash push -u -- <files>`)
   * so they are never lost and remain inspectable in the Stash tab (falls back to `.git/idea-git-backups`
   * only if git stash cannot run, e.g. unborn HEAD).
   */
  private async stashUntrackedFiles(
    repoRoot: string,
    files: string[],
    label: string
  ): Promise<void> {
    try {
      const saved = await this.saveChangesToStash(
        repoRoot,
        `IDEA Git backup (untracked before ${label}) ${new Date().toISOString()}`,
        { includeUntracked: true, keepIndex: false, paths: files }
      );
      if (saved) {
        return;
      }
    } catch {
      // Fallback to directory backup on repos where `git stash` cannot run (e.g. empty HEAD)
    }
    await this.backupUntrackedFiles(repoRoot, files);
  }

  private async backupUntrackedFiles(repoRoot: string, files: string[]): Promise<string> {
    const gitDirRes = await this.cli.exec(['rev-parse', '--git-dir'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const gitDirRaw = gitDirRes.stdout.trim() || '.git';
    const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(repoRoot, gitDirRaw);
    const backupDir = path.join(
      gitDir,
      'idea-git-backups',
      new Date().toISOString().replace(/[:.]/g, '-')
    );
    await fs.mkdir(backupDir, { recursive: true });

    const resolvedRoot = path.resolve(repoRoot);
    for (const file of files) {
      const source = path.resolve(resolvedRoot, file);
      if (!source.startsWith(`${resolvedRoot}${path.sep}`)) {
        throw new Error(`Refused to back up path outside repo: ${file}`);
      }
      const target = path.join(backupDir, file);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.rename(source, target);
    }
    return backupDir;
  }

  async runCheckoutWithSmartRetry(
    repoRoot: string,
    checkoutArgs: string[],
    actionLabel: string,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    try {
      await this.cli.exec(checkoutArgs, { cwd: repoRoot });
      return;
    } catch (error) {
      if (isUntrackedOverwriteError(error)) {
        const files = parseUntrackedOverwriteFiles(error);
        if (files.length > 0 && callbacks.confirmUntrackedBackup) {
          const ok = await callbacks.confirmUntrackedBackup(files);
          if (ok) {
            await this.stashUntrackedFiles(repoRoot, files, actionLabel);
            await this.cli.exec(checkoutArgs, { cwd: repoRoot });
            return;
          }
        }
        throw error;
      }

      if (isLocalChangesOverwriteError(error) && callbacks.confirmStashAndRetry) {
        const ok = await callbacks.confirmStashAndRetry(actionLabel);
        if (ok) {
          const stashHash = await this.saveChangesToStash(
            repoRoot,
            `IDEA Git smart checkout (${actionLabel}) ${new Date().toISOString()}`,
            { includeUntracked: false, keepIndex: false }
          );
          try {
            await this.cli.exec(checkoutArgs, { cwd: repoRoot });
          } catch (checkoutErr) {
            // Atomically restore stashed changes back onto the original branch if checkout itself failed!
            if (stashHash) {
              await this.restoreStashByHash(repoRoot, stashHash, callbacks, { tryIndex: true }).catch(
                () => {}
              );
            }
            throw checkoutErr;
          }
          if (stashHash) {
            await this.restoreStashByHash(repoRoot, stashHash, callbacks, { tryIndex: true });
          }
          return;
        }
      }

      throw error;
    }
  }

  async checkoutBranch(
    repoRoot: string,
    branchName: string,
    branchType: 'local' | 'remote',
    callbacks: OperationCallbacks = {}
  ): Promise<string> {
    if (branchType === 'remote') {
      const localName = branchName.replace(/^[^/]+\//, '');
      const existsLocally = await this.hasLocalBranch(repoRoot, localName);
      const args = existsLocally
        ? ['checkout', localName]
        : ['checkout', '--track', branchName];
      await this.runCheckoutWithSmartRetry(repoRoot, args, `签出 ${branchName}`, callbacks);
      return localName;
    }

    await this.runCheckoutWithSmartRetry(
      repoRoot,
      ['checkout', branchName],
      `签出 ${branchName}`,
      callbacks
    );
    return branchName;
  }

  async createBranch(
    repoRoot: string,
    options: {
      name: string;
      baseRef: string;
      checkout: boolean;
      fromRemote?: boolean;
      overwrite?: boolean;
    },
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    const cleanName = options.name.trim();
    await this.cli.exec(['check-ref-format', '--branch', cleanName], { cwd: repoRoot, silent: true });

    if (!options.overwrite && (await this.hasLocalBranch(repoRoot, cleanName))) {
      throw new Error(`本地分支 "${cleanName}" 已存在`);
    }

    if (options.checkout) {
      const flag = options.overwrite ? '-B' : '-b';
      const args = options.fromRemote
        ? ['checkout', '--no-track', flag, cleanName, options.baseRef]
        : ['checkout', flag, cleanName, options.baseRef];
      await this.runCheckoutWithSmartRetry(
        repoRoot,
        args,
        `从 ${options.baseRef} 新建分支 ${cleanName}`,
        callbacks
      );
    } else {
      const args = options.fromRemote
        ? ['branch', '--no-track', ...(options.overwrite ? ['-f'] : []), cleanName, options.baseRef]
        : ['branch', ...(options.overwrite ? ['-f'] : []), cleanName, options.baseRef];
      await this.cli.exec(args, { cwd: repoRoot });
    }

    // Ensure no accidental upstream tracking when creating from remote branch (matching jetBrains-git-branches)
    if (options.fromRemote) {
      const upstreamCheck = await this.cli.exec(
        ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${cleanName}@{u}`],
        { cwd: repoRoot, silent: true, allowNonZero: true }
      );
      if (upstreamCheck.exitCode === 0 && upstreamCheck.stdout.trim()) {
        await this.cli.exec(['branch', '--unset-upstream', cleanName], { cwd: repoRoot });
      }
    }
  }

  async renameBranch(repoRoot: string, oldName: string, newName: string): Promise<void> {
    const cleanNew = newName.trim();
    await this.cli.exec(['check-ref-format', '--branch', cleanNew], { cwd: repoRoot, silent: true });
    await this.cli.exec(['branch', '-m', oldName, cleanNew], { cwd: repoRoot });
  }

  async deleteBranch(
    repoRoot: string,
    branchName: string,
    branchType: 'local' | 'remote',
    callbacks: OperationCallbacks = {}
  ): Promise<DeleteBranchResult> {
    if (branchType === 'remote') {
      const remotesOut = await this.cli.exec(['remote'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
      const configuredRemotes = remotesOut.stdout
        .split(/\r?\n/)
        .map((r) => r.trim())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);

      let remote = configuredRemotes.find((r) => branchName.startsWith(`${r}/`)) ?? '';
      let shortBranch = remote ? branchName.slice(remote.length + 1) : '';
      if (!remote || !shortBranch) {
        const slashIdx = branchName.indexOf('/');
        if (slashIdx < 1 || slashIdx === branchName.length - 1) {
          throw new Error(`无法解析远程分支名称: ${branchName}`);
        }
        remote = branchName.slice(0, slashIdx);
        shortBranch = branchName.slice(slashIdx + 1);
      }

      let alreadyDeletedOnRemote = false;
      try {
        await this.cli.exec(['push', remote, '--delete', shortBranch], { cwd: repoRoot });
      } catch (err) {
        if (isRemoteRefMissingError(err)) {
          // Remote branch was already deleted on the server (e.g. after PR merge) —
          // prune stale local remote-tracking ref cleanly instead of failing!
          alreadyDeletedOnRemote = true;
        } else {
          throw err;
        }
      }

      await this.cli.exec(['fetch', remote, '--prune'], {
        cwd: repoRoot,
        allowNonZero: true,
      });

      // Explicitly ensure stale local tracking ref is removed even if fetch failed/offline
      if (await this.hasRemoteTrackingBranch(repoRoot, branchName)) {
        await this.cli.exec(['update-ref', '-d', `refs/remotes/${branchName}`], {
          cwd: repoRoot,
          allowNonZero: true,
        });
      }
      return { alreadyDeletedOnRemote };
    }

    try {
      await this.cli.exec(['branch', '-d', branchName], { cwd: repoRoot });
      return {};
    } catch (error) {
      const msg = error instanceof GitCommandError ? error.stderr || error.message : String(error);
      if (
        (msg.includes('not fully merged') || msg.includes('没有完全合并')) &&
        callbacks.confirmForceDeleteBranch
      ) {
        const forceOk = await callbacks.confirmForceDeleteBranch(branchName, msg);
        if (forceOk) {
          await this.cli.exec(['branch', '-D', branchName], { cwd: repoRoot });
          return {};
        }
      }
      throw error;
    }
  }

  async mergeIntoCurrent(
    repoRoot: string,
    branchName: string,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    await this.runWithPreservedChanges(
      repoRoot,
      `Merge ${branchName}`,
      async () => {
        await this.cli.exec(['merge', branchName], { cwd: repoRoot });
      },
      callbacks
    );
  }

  async rebaseOnto(
    repoRoot: string,
    targetBranch: string,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    await this.runWithPreservedChanges(
      repoRoot,
      `Rebase onto ${targetBranch}`,
      async () => {
        await this.cli.exec(['rebase', targetBranch], { cwd: repoRoot });
      },
      callbacks
    );
  }

  async checkoutAndRebaseOntoCurrent(
    repoRoot: string,
    branchName: string,
    branchType: 'local' | 'remote',
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    const currentBranch = await this.getCurrentBranch(repoRoot);
    if (!currentBranch) {
      throw new Error('当前处于游离 HEAD 状态，无法变基到当前分支');
    }
    await this.checkoutBranch(repoRoot, branchName, branchType, callbacks);
    await this.rebaseOnto(repoRoot, currentBranch, callbacks);
  }

  async cherryPick(
    repoRoot: string,
    hashes: string[],
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    // Git log lists newest first; cherry-pick oldest first to preserve chronological order
    const ordered = [...hashes].reverse();
    await this.runWithPreservedChanges(
      repoRoot,
      `Cherry-Pick ${ordered.length} commit(s)`,
      async () => {
        await this.cli.exec(['cherry-pick', ...ordered], { cwd: repoRoot });
      },
      callbacks
    );
  }

  async checkoutRevision(
    repoRoot: string,
    hash: string,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    await this.runCheckoutWithSmartRetry(
      repoRoot,
      ['checkout', '--detach', hash],
      `签出提交 ${hash.slice(0, 7)}`,
      callbacks
    );
  }

  async resetBranch(
    repoRoot: string,
    hash: string,
    mode: 'soft' | 'mixed' | 'hard' | 'keep'
  ): Promise<ResetBranchResult> {
    let safetyBackupHash: string | undefined;
    if (mode === 'hard') {
      // Safety net: never permanently destroy uncommitted tracked changes on `reset --hard` —
      // archive them into visible Git Stash first (at worst code goes into Stash, never lost!).
      const status = await loadWorkingTreeStatus(this.cli, repoRoot);
      if (
        status.conflictedFiles.length === 0 &&
        (status.stagedFiles.length > 0 || status.unstagedFiles.length > 0)
      ) {
        safetyBackupHash = await this.saveChangesToStash(
          repoRoot,
          `IDEA Git safety backup (before reset --hard ${hash.slice(0, 7)}) ${new Date().toISOString()}`,
          { includeUntracked: false, keepIndex: false }
        ).catch(() => undefined);
      }
    }
    await this.cli.exec(['reset', `--${mode}`, hash], { cwd: repoRoot });
    return { safetyBackupHash };
  }

  async revertCommits(
    repoRoot: string,
    hashes: string[],
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    await this.runWithPreservedChanges(
      repoRoot,
      `Revert ${hashes.length} commit(s)`,
      async () => {
        await this.cli.exec(['revert', '--no-edit', ...hashes], { cwd: repoRoot });
      },
      callbacks
    );
  }

  async undoLastCommit(repoRoot: string): Promise<string> {
    const msgRes = await this.cli.exec(['log', '-n', '1', '--format=%B', 'HEAD'], {
      cwd: repoRoot,
      silent: true,
    });
    const parentCheck = await this.cli.exec(['rev-parse', '--verify', 'HEAD~1'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (parentCheck.exitCode === 0) {
      await this.cli.exec(['reset', '--soft', 'HEAD~1'], { cwd: repoRoot });
    } else {
      // Undoing the very first commit
      await this.cli.exec(['update-ref', '-d', 'HEAD'], { cwd: repoRoot });
    }
    return msgRes.stdout.trim();
  }

  async dropCommit(
    repoRoot: string,
    hash: string,
    options: { keepChanges: boolean },
    callbacks: OperationCallbacks = {}
  ): Promise<{ patchSavedToStash?: boolean }> {
    const headRes = await this.cli.exec(['rev-parse', 'HEAD'], { cwd: repoRoot, silent: true });
    const headHash = headRes.stdout.trim();

    const ancestorCheck = await this.cli.exec(['merge-base', '--is-ancestor', hash, 'HEAD'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (ancestorCheck.exitCode !== 0) {
      throw new Error('只能丢弃当前分支历史中的提交。');
    }

    const parentsRes = await this.cli.exec(['rev-list', '--parents', '-n', '1', hash], {
      cwd: repoRoot,
      silent: true,
    });
    const parents = parentsRes.stdout.trim().split(/\s+/).slice(1);
    if (parents.length === 0) {
      throw new Error('无法丢弃仓库的初始根提交。');
    }
    if (parents.length > 1) {
      throw new Error('暂不支持直接丢弃合并提交，请使用重置或交互式变基。');
    }
    const parentHash = parents[0];

    if (hash === headHash) {
      if (options.keepChanges) {
        await this.cli.exec(['reset', '--mixed', 'HEAD~1'], { cwd: repoRoot });
        return {};
      }
      await this.runWithPreservedChanges(
        repoRoot,
        `Drop Commit ${hash.slice(0, 7)}`,
        async () => {
          await this.cli.exec(['reset', '--hard', 'HEAD~1'], { cwd: repoRoot });
        },
        callbacks
      );
      return {};
    }

    let commitPatch = '';
    if (options.keepChanges) {
      const diffRes = await this.cli.exec(['diff', '--binary', parentHash, hash], {
        cwd: repoRoot,
        silent: true,
      });
      commitPatch = diffRes.stdout;
    }

    await this.runWithPreservedChanges(
      repoRoot,
      `Drop Commit ${hash.slice(0, 7)}`,
      async () => {
        await this.cli.exec(['rebase', '--onto', parentHash, hash], { cwd: repoRoot });
      },
      callbacks
    );

    if (options.keepChanges && commitPatch.trim()) {
      const applyRes = await this.cli.execWithStdin(['apply', '--3way', '-'], commitPatch, {
        cwd: repoRoot,
        allowNonZero: true,
      });
      if (applyRes.exitCode !== 0) {
        await this.cli.execWithStdin(['apply', '--reject', '-'], commitPatch, {
          cwd: repoRoot,
          allowNonZero: true,
        });
        return { patchSavedToStash: true };
      }
    }

    return {};
  }

  async amendCommitMessage(repoRoot: string, newMessage: string): Promise<void> {
    await this.cli.execWithStdin(['commit', '--amend', '--only', '-F', '-'], newMessage, {
      cwd: repoRoot,
    });
  }

  /* ==================== Interactive Rebase (Programmatic) ==================== */

  async loadInteractiveRebaseEntries(
    repoRoot: string,
    baseHash: string
  ): Promise<InteractiveRebaseEntry[]> {
    const parentCheck = await this.cli.exec(['rev-parse', '--verify', `${baseHash}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const range = parentCheck.exitCode === 0 ? `${baseHash}^..HEAD` : 'HEAD';
    const res = await this.cli.exec(
      ['log', '--reverse', '--format=%H\x1f%h\x1f%an\x1f%s', range],
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    const entries: InteractiveRebaseEntry[] = [];
    for (const line of res.stdout.split(/\r?\n/)) {
      if (!line.trim()) {
        continue;
      }
      const [hash, shortHash, authorName, subject] = line.split('\x1f');
      if (hash) {
        entries.push({ hash, shortHash, authorName, subject, action: 'pick' });
      }
    }
    return entries;
  }

  async executeInteractiveRebase(
    repoRoot: string,
    baseHash: string,
    entries: InteractiveRebaseEntry[],
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'idea-git-rebase-'));
    try {
      const todoLines = entries.map((e) => `${e.action} ${e.hash} ${e.subject}`);
      const todoFile = path.join(tmpDir, 'todo.txt');
      await fs.writeFile(todoFile, `${todoLines.join('\n')}\n`, 'utf8');

      // Queue of custom messages for reword/squash commits
      const msgQueue = entries
        .filter((e) => (e.action === 'reword' || e.action === 'squash') && e.newMessage)
        .map((e) => e.newMessage!);
      const msgQueueFile = path.join(tmpDir, 'messages.json');
      await fs.writeFile(msgQueueFile, JSON.stringify(msgQueue), 'utf8');

      const seqEditorScript = path.join(tmpDir, 'seq-editor.js');
      await fs.writeFile(
        seqEditorScript,
        `const fs = require('fs'); fs.copyFileSync(${JSON.stringify(todoFile)}, process.argv[2]);\n`,
        'utf8'
      );

      const msgEditorScript = path.join(tmpDir, 'msg-editor.js');
      await fs.writeFile(
        msgEditorScript,
        [
          `const fs = require('fs');`,
          `const qPath = ${JSON.stringify(msgQueueFile)};`,
          `const q = JSON.parse(fs.readFileSync(qPath, 'utf8'));`,
          `if (q.length > 0) {`,
          `  const next = q.shift();`,
          `  fs.writeFileSync(qPath, JSON.stringify(q));`,
          `  fs.writeFileSync(process.argv[2], next + '\\n', 'utf8');`,
          `}`,
        ].join('\n'),
        'utf8'
      );

      const parentCheck = await this.cli.exec(['rev-parse', '--verify', `${baseHash}^`], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
      const args =
        parentCheck.exitCode === 0
          ? ['rebase', '-i', `${baseHash}^`]
          : ['rebase', '-i', '--root'];

      const nodeBin = process.execPath;
      await this.runWithPreservedChanges(
        repoRoot,
        'Interactive Rebase',
        async () => {
          await this.cli.exec(args, {
            cwd: repoRoot,
            env: {
              GIT_SEQUENCE_EDITOR: `"${nodeBin}" "${seqEditorScript}"`,
              GIT_EDITOR: `"${nodeBin}" "${msgEditorScript}"`,
            },
          });
        },
        callbacks
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /* ==================== Tags & Remotes ==================== */

  async createTag(repoRoot: string, hash: string, name: string, message?: string): Promise<void> {
    const clean = name.trim();
    if (message?.trim()) {
      await this.cli.exec(['tag', '-a', clean, hash, '-m', message.trim()], { cwd: repoRoot });
    } else {
      await this.cli.exec(['tag', clean, hash], { cwd: repoRoot });
    }
  }

  async deleteTag(repoRoot: string, name: string, deleteRemote?: string): Promise<void> {
    await this.cli.exec(['tag', '-d', name], { cwd: repoRoot });
    if (deleteRemote) {
      await this.cli.exec(['push', deleteRemote, '--delete', `refs/tags/${name}`], { cwd: repoRoot });
    }
  }

  async pushTag(repoRoot: string, remote: string, name: string): Promise<void> {
    await this.cli.exec(['push', remote, `refs/tags/${name}`], { cwd: repoRoot });
  }

  async addRemote(repoRoot: string, name: string, url: string): Promise<void> {
    await this.cli.exec(['remote', 'add', name.trim(), url.trim()], { cwd: repoRoot });
  }

  async setRemoteUrl(repoRoot: string, name: string, url: string): Promise<void> {
    await this.cli.exec(['remote', 'set-url', name.trim(), url.trim()], { cwd: repoRoot });
  }

  async removeRemote(repoRoot: string, name: string): Promise<void> {
    await this.cli.exec(['remote', 'remove', name.trim()], { cwd: repoRoot });
  }

  /* ==================== Working Tree, Commit, Hunks, File Revert/Cherry-Pick ==================== */

  async stageFiles(repoRoot: string, paths: string[]): Promise<void> {
    if (paths.length === 0) {
      return;
    }
    await this.cli.exec(['add', '-A', '--', ...paths], { cwd: repoRoot });
  }

  async unstageFiles(repoRoot: string, paths: string[]): Promise<void> {
    if (paths.length === 0) {
      return;
    }
    const headCheck = await this.cli.exec(['rev-parse', '--verify', 'HEAD'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (headCheck.exitCode === 0) {
      await this.cli.exec(['reset', 'HEAD', '--', ...paths], { cwd: repoRoot });
    } else {
      await this.cli.exec(['rm', '--cached', '-r', '--', ...paths], { cwd: repoRoot });
    }
  }

  async rollbackFiles(
    repoRoot: string,
    paths: string[],
    options: { deleteAdded?: boolean } = {}
  ): Promise<void> {
    if (paths.length === 0) {
      return;
    }
    const deleteAdded = options.deleteAdded ?? true;
    const status = await loadWorkingTreeStatus(this.cli, repoRoot);
    const untrackedSet = new Set(status.untrackedFiles.map((f) => f.path));
    const stagedByPath = new Map(status.stagedFiles.map((f) => [f.path, f]));

    const headCheck = await this.cli.exec(['rev-parse', '--verify', 'HEAD'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const hasHead = headCheck.exitCode === 0;

    const trackedInHeadPaths: string[] = [];
    const stagedAddedPaths: string[] = [];
    const renamedRestoreOldPaths: string[] = [];
    const diskDeletePaths: string[] = [];

    for (const rel of paths) {
      if (untrackedSet.has(rel)) {
        if (deleteAdded) {
          diskDeletePaths.push(rel);
        }
        continue;
      }

      const staged = stagedByPath.get(rel);
      if (!hasHead) {
        stagedAddedPaths.push(rel);
        if (deleteAdded) {
          diskDeletePaths.push(rel);
        }
        continue;
      }

      if (staged?.status === 'A') {
        // Newly staged file not present in HEAD: git checkout HEAD -- <file> would fail with pathspec error.
        stagedAddedPaths.push(rel);
        if (deleteAdded) {
          diskDeletePaths.push(rel);
        }
        continue;
      }

      if (staged?.status === 'R' && staged.oldPath) {
        stagedAddedPaths.push(rel);
        diskDeletePaths.push(rel);
        renamedRestoreOldPaths.push(staged.oldPath);
        continue;
      }

      trackedInHeadPaths.push(rel);
    }

    if (stagedAddedPaths.length > 0) {
      await this.cli.exec(['rm', '--cached', '-f', '--ignore-unmatch', '--', ...stagedAddedPaths], {
        cwd: repoRoot,
      });
    }

    const checkoutPaths = [...new Set([...trackedInHeadPaths, ...renamedRestoreOldPaths])];
    if (hasHead && checkoutPaths.length > 0) {
      await this.cli.exec(['checkout', 'HEAD', '--', ...checkoutPaths], { cwd: repoRoot });
    }

    const resolvedRoot = path.resolve(repoRoot);
    const deletedRelPaths: string[] = [];
    for (const rel of diskDeletePaths) {
      const abs = path.resolve(repoRoot, rel);
      if (abs.startsWith(`${resolvedRoot}${path.sep}`)) {
        await fs.rm(abs, { recursive: true, force: true });
        deletedRelPaths.push(rel);
      }
    }
    if (deletedRelPaths.length > 0) {
      this.cli.recordSyntheticEntry(
        repoRoot,
        `[Clean] 移除未跟踪/新增文件 (${deletedRelPaths.length})`,
        deletedRelPaths.join('\n')
      );
    }
  }

  async commit(
    repoRoot: string,
    options: {
      message: string;
      paths: string[];
      amend: boolean;
      signOff: boolean;
      useStaging: boolean;
      signal?: AbortSignal;
      onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
    }
  ): Promise<void> {
    const cleanMsg = options.message.trim();
    if (!cleanMsg) {
      throw new Error('提交消息不能为空');
    }

    const args = ['commit', '-F', '-'];
    if (options.amend) {
      args.push('--amend');
    }
    if (options.signOff) {
      args.push('--signoff');
    }

    if (options.useStaging) {
      await this.cli.execWithStdin(args, cleanMsg, {
        cwd: repoRoot,
        signal: options.signal,
        onOutput: options.onOutput,
      });
      return;
    }

    // IDEA Changelist mode: stage and commit only the checked paths
    if (options.paths.length > 0) {
      await this.stageFiles(repoRoot, options.paths);
      args.push('--only', '--', ...options.paths);
    } else if (!options.amend) {
      throw new Error('请至少勾选一个要提交的文件');
    }

    await this.cli.execWithStdin(args, cleanMsg, {
      cwd: repoRoot,
      signal: options.signal,
      onOutput: options.onOutput,
    });
  }

  async applyWorkingHunkAction(
    repoRoot: string,
    filePath: string,
    hunk: DiffHunk,
    action: 'revert' | 'stage' | 'unstage',
    isStagedView: boolean
  ): Promise<void> {
    const { left, right } = await loadWorkingPairContents(this.cli, repoRoot, filePath, isStagedView);

    if (action === 'stage') {
      const patch = buildSingleHunkPatch(filePath, left, right, hunk, false);
      await this.cli.execWithStdin(['apply', '--cached', '--unidiff-zero', '-'], patch, {
        cwd: repoRoot,
      });
    } else if (action === 'unstage') {
      const patch = buildSingleHunkPatch(filePath, left, right, hunk, true);
      await this.cli.execWithStdin(['apply', '--cached', '--unidiff-zero', '-'], patch, {
        cwd: repoRoot,
      });
    } else {
      const patch = buildSingleHunkPatch(filePath, left, right, hunk, true);
      if (isStagedView) {
        await this.cli.execWithStdin(['apply', '--cached', '--unidiff-zero', '-'], patch, {
          cwd: repoRoot,
        });
      }
      await this.cli.execWithStdin(['apply', '--unidiff-zero', '-'], patch, { cwd: repoRoot });
    }
  }

  async revertFileChangesFromCommit(repoRoot: string, hash: string, filePath: string): Promise<void> {
    const parentRes = await this.cli.exec(['rev-parse', '--verify', `${hash}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (parentRes.exitCode !== 0) {
      // File introduced in root commit -> remove it
      const abs = path.resolve(repoRoot, filePath);
      await fs.rm(abs, { force: true });
      return;
    }
    const parentHash = parentRes.stdout.trim();
    const existedInParent = await this.cli.exec(['cat-file', '-e', `${parentHash}:${filePath}`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (existedInParent.exitCode !== 0) {
      // File was newly added in this commit: remove cleanly without failing on pathspec/patch mismatch
      const abs = path.resolve(repoRoot, filePath);
      const resolvedRoot = path.resolve(repoRoot);
      if (abs.startsWith(`${resolvedRoot}${path.sep}`)) {
        await fs.rm(abs, { force: true });
      }
      return;
    }
    const diffRes = await this.cli.exec(['diff', hash, parentHash, '--', filePath], {
      cwd: repoRoot,
      silent: true,
    });
    if (diffRes.stdout.trim()) {
      await this.cli.execWithStdin(['apply', '--3way', '-'], diffRes.stdout, { cwd: repoRoot });
    }
  }

  async cherryPickFileChangesFromCommit(
    repoRoot: string,
    hash: string,
    filePath: string
  ): Promise<void> {
    const parentRes = await this.cli.exec(['rev-parse', '--verify', `${hash}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const baseRef = parentRes.exitCode === 0 ? parentRes.stdout.trim() : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
    const diffRes = await this.cli.exec(['diff', baseRef, hash, '--', filePath], {
      cwd: repoRoot,
      silent: true,
    });
    if (diffRes.stdout.trim()) {
      await this.cli.execWithStdin(['apply', '--3way', '-'], diffRes.stdout, { cwd: repoRoot });
    }
  }

  /* ==================== Stash, Shelf & Patch ==================== */

  async createStash(
    repoRoot: string,
    options: { message: string; includeUntracked: boolean; keepIndex: boolean; paths?: string[] }
  ): Promise<void> {
    const args = ['stash', 'push'];
    if (options.includeUntracked) {
      args.push('-u');
    }
    if (options.keepIndex) {
      args.push('--keep-index');
    }
    if (options.message.trim()) {
      args.push('-m', options.message.trim());
    }
    if (options.paths && options.paths.length > 0) {
      args.push('--', ...options.paths);
    }
    await this.cli.exec(args, { cwd: repoRoot });
  }

  async applyStash(
    repoRoot: string,
    index: number,
    pop = false,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    try {
      await this.cli.exec(['stash', pop ? 'pop' : 'apply', `stash@{${index}}`], { cwd: repoRoot });
    } catch (error) {
      const unmerged = await this.getUnmergedFiles(repoRoot);
      if ((unmerged.length > 0 || isMergeConflictError(error)) && callbacks.onConflictsDetected) {
        await callbacks.onConflictsDetected(unmerged);
      }
      throw error;
    }
  }

  async dropStash(repoRoot: string, index: number): Promise<void> {
    await this.cli.exec(['stash', 'drop', `stash@{${index}}`], { cwd: repoRoot });
  }

  async createBranchFromStash(repoRoot: string, index: number, branchName: string): Promise<void> {
    await this.cli.exec(['stash', 'branch', branchName.trim(), `stash@{${index}}`], { cwd: repoRoot });
  }

  async shelveChanges(repoRoot: string, name: string, paths: string[]): Promise<void> {
    if (paths.length === 0) {
      throw new Error('请选择要搁置的文件');
    }
    const status = await loadWorkingTreeStatus(this.cli, repoRoot);
    const untrackedSet = new Set(status.untrackedFiles.map((f) => f.path));

    // Temporarily add intent-to-add for untracked files so git diff captures them cleanly
    const untrackedSelected = paths.filter((p) => untrackedSet.has(p));
    if (untrackedSelected.length > 0) {
      await this.cli.exec(['add', '-N', '--', ...untrackedSelected], { cwd: repoRoot, silent: true });
    }

    const headCheck = await this.cli.exec(['rev-parse', '--verify', 'HEAD'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    const diffArgs =
      headCheck.exitCode === 0
        ? ['diff', 'HEAD', '--binary', '--', ...paths]
        : ['diff', '--binary', '--', ...paths];
    const diffRes = await this.cli.exec(diffArgs, { cwd: repoRoot, silent: true });
    if (!diffRes.stdout.trim()) {
      throw new Error('所选文件没有可搁置的差异内容');
    }

    const currentBranch = (await this.getCurrentBranch(repoRoot)) || 'HEAD';
    const fileMap = new Map<string, ChangedFile>();
    for (const f of [...status.stagedFiles, ...status.unstagedFiles, ...status.untrackedFiles]) {
      if (paths.includes(f.path)) {
        fileMap.set(f.path, f);
      }
    }

    await saveShelf(this.cli, repoRoot, name, currentBranch, [...fileMap.values()], diffRes.stdout);
    this.cli.recordSyntheticEntry(
      repoRoot,
      `[Shelf] 搁置更改: ${name} (${paths.length} 个文件)`,
      paths.join('\n')
    );

    // Revert shelved paths back to clean state
    if (untrackedSelected.length > 0) {
      await this.cli.exec(['reset', '--', ...untrackedSelected], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      });
    }
    await this.rollbackFiles(repoRoot, paths);
  }

  async unshelveChanges(
    repoRoot: string,
    shelfId: string,
    removeAfter = false,
    callbacks: OperationCallbacks = {}
  ): Promise<void> {
    const data = await readShelfPatch(this.cli, repoRoot, shelfId);
    if (!data) {
      throw new Error('找不到对应的搁置补丁');
    }
    try {
      const direct = await this.cli.execWithStdin(['apply', '-'], data.patch, {
        cwd: repoRoot,
        allowNonZero: true,
      });
      if (direct.exitCode !== 0) {
        await this.cli.execWithStdin(['apply', '--3way', '-'], data.patch, { cwd: repoRoot });
      }
      if (removeAfter) {
        await removeShelfEntry(this.cli, repoRoot, shelfId);
      }
    } catch (error) {
      const unmerged = await this.getUnmergedFiles(repoRoot);
      if ((unmerged.length > 0 || isMergeConflictError(error)) && callbacks.onConflictsDetected) {
        await callbacks.onConflictsDetected(unmerged);
      }
      throw error;
    }
  }

  async deleteShelf(repoRoot: string, shelfId: string): Promise<void> {
    await removeShelfEntry(this.cli, repoRoot, shelfId);
  }

  async getShelfPatch(repoRoot: string, shelfId: string): Promise<{ name: string; patch: string } | null> {
    const data = await readShelfPatch(this.cli, repoRoot, shelfId);
    if (!data) {
      return null;
    }
    return { name: data.meta.name, patch: data.patch };
  }

  async importPatchToShelf(repoRoot: string, name: string, patchContent: string): Promise<string> {
    if (!patchContent.trim()) {
      throw new Error('补丁文件内容为空');
    }
    const currentBranch = (await this.getCurrentBranch(repoRoot)) || 'IDEA Shelf';
    const meta = await saveShelf(this.cli, repoRoot, name, currentBranch, [], patchContent);
    return meta.id;
  }

  async createPatchFromCommit(repoRoot: string, hash: string): Promise<string> {
    const res = await this.cli.exec(['format-patch', '-1', '--stdout', hash], { cwd: repoRoot });
    return res.stdout;
  }

  async createPatchFromWorking(repoRoot: string, paths: string[]): Promise<string> {
    const args = ['diff', 'HEAD'];
    if (paths.length > 0) {
      args.push('--', ...paths);
    }
    const res = await this.cli.exec(args, { cwd: repoRoot });
    return res.stdout;
  }

  async applyPatchFile(repoRoot: string, patchFilePath: string): Promise<void> {
    const direct = await this.cli.exec(['apply', patchFilePath], {
      cwd: repoRoot,
      allowNonZero: true,
    });
    if (direct.exitCode !== 0) {
      await this.cli.exec(['apply', '--3way', patchFilePath], { cwd: repoRoot });
    }
  }

  /* ==================== Operation Control (Merge/Rebase/Cherry-pick/Revert) ==================== */

  /**
   * Creates a Git stash and returns its exact commit hash only when something was actually stashed.
   */
  async saveChangesToStash(
    repoRoot: string,
    message: string,
    options: { includeUntracked: boolean; keepIndex: boolean; paths?: string[] }
  ): Promise<string | undefined> {
    const beforeHash = (
      await this.cli.exec(['rev-parse', '--verify', 'refs/stash'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      })
    ).stdout.trim();

    await this.createStash(repoRoot, {
      message,
      includeUntracked: options.includeUntracked,
      keepIndex: options.keepIndex,
      paths: options.paths,
    });

    const afterHash = (
      await this.cli.exec(['rev-parse', '--verify', 'refs/stash'], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      })
    ).stdout.trim();

    return afterHash && afterHash !== beforeHash ? afterHash : undefined;
  }

  /**
   * Preserves unstaged tracked changes while keeping the staged index intact
   * (`git stash push --keep-index`), returning the created stash commit hash so it
   * can be restored accurately after a multi-step rebase finishes.
   */
  async autoStashUnstagedKeepIndex(
    repoRoot: string,
    message = `IDEA Git auto-stash (Rebase WIP) ${new Date().toISOString()}`
  ): Promise<string | undefined> {
    return this.saveChangesToStash(repoRoot, message, {
      includeUntracked: false,
      keepIndex: true,
    });
  }

  /**
   * Restores a specific stash entry identified by its commit hash (safe even if the user
   * created other manual stashes in the meantime). Mirrors IntelliJ IDEA's `GitStashChangesSaver.load`:
   * tries `pop --index` when requested, falls back to `pop` if index conflicts, and on working-tree
   * conflict keeps the stash entry intact in `refs/stash` and invokes `onConflictsDetected`.
   */
  async restoreStashByHash(
    repoRoot: string,
    stashHash: string,
    callbacks: OperationCallbacks = {},
    options: { tryIndex?: boolean } = {}
  ): Promise<'restored' | 'conflict' | 'missing'> {
    const listRes = await this.cli.exec(['stash', 'list', '--format=%gd\x1f%H'], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    if (listRes.exitCode !== 0 || !listRes.stdout.trim()) {
      return 'missing';
    }

    let targetRef: string | undefined;
    for (const line of listRes.stdout.split(/\r?\n/)) {
      const [ref, hash] = line.split('\x1f');
      if (ref && hash?.trim() === stashHash) {
        targetRef = ref.trim();
        break;
      }
    }
    if (!targetRef) {
      return 'missing';
    }

    const runPop = async (withIndex: boolean) => {
      const args = withIndex ? ['stash', 'pop', '--index', targetRef!] : ['stash', 'pop', targetRef!];
      await this.cli.exec(args, { cwd: repoRoot });
    };

    try {
      if (options.tryIndex) {
        try {
          await runPop(true);
          return 'restored';
        } catch (idxErr) {
          const msg = getGitErrorMessage(idxErr, '');
          if (msg.includes('Conflicts in index') || msg.includes('Try without --index')) {
            await runPop(false);
            return 'restored';
          }
          throw idxErr;
        }
      }
      await runPop(false);
      return 'restored';
    } catch (error) {
      const unmerged = await this.getUnmergedFiles(repoRoot);
      if (unmerged.length > 0 || isMergeConflictError(error)) {
        if (callbacks.onConflictsDetected) {
          await callbacks.onConflictsDetected(unmerged);
        }
        return 'conflict';
      }
      throw error;
    }
  }

  async continueOperation(
    repoRoot: string,
    kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert',
    callbacks: OperationCallbacks = {}
  ): Promise<ContinueOperationResult> {
    const unmerged = await this.getUnmergedFiles(repoRoot);
    if (unmerged.length > 0) {
      if (callbacks.onConflictsDetected) {
        await callbacks.onConflictsDetected(unmerged);
      }
      const preview = unmerged.slice(0, 3).join(', ');
      const suffix = unmerged.length > 3 ? ` 等 ${unmerged.length} 个文件` : '';
      throw new Error(
        `仍有未标记为已解决的冲突文件（${preview}${suffix}），请先解决冲突并暂存 (git add)。`
      );
    }

    let stashedWip = false;
    let stashedHash: string | undefined;
    if (kind === 'rebase') {
      // Git rejects `git rebase --continue` with the misleading message
      // "You must edit all merge conflicts and then mark them as resolved using git add"
      // whenever ANY tracked file has unstaged modifications — even with 0 unmerged conflicts.
      // Match IntelliJ IDEA's seamless default: silently preserve unstaged WIP via
      // `git stash push --keep-index` (keeping the resolved staged index intact), continue rebase,
      // and automatically restore the stashed WIP once the entire rebase finishes or aborts.
      const working = await loadWorkingTreeStatus(this.cli, repoRoot);
      const unstagedPaths = working.unstagedFiles.map((f) => f.path);
      if (unstagedPaths.length > 0) {
        const choice: UnstagedBeforeContinueChoice = callbacks.resolveUnstagedBeforeContinue
          ? await callbacks.resolveUnstagedBeforeContinue(unstagedPaths, 'Rebase')
          : 'stash';
        if (choice === 'cancel') {
          return { outcome: 'cancelled' };
        }
        if (choice === 'stash') {
          stashedHash = await this.autoStashUnstagedKeepIndex(repoRoot);
          stashedWip = Boolean(stashedHash);
          if (stashedHash && callbacks.onMidOpStashSaved) {
            await callbacks.onMidOpStashSaved(stashedHash);
          }
        } else {
          await this.stageFiles(repoRoot, unstagedPaths);
        }
      }
    }

    const env = { GIT_EDITOR: 'true' };
    try {
      if (kind === 'merge') {
        await this.cli.exec(['commit', '--no-edit'], { cwd: repoRoot, env });
      } else if (kind === 'rebase') {
        await this.cli.exec(['rebase', '--continue'], { cwd: repoRoot, env });
      } else if (kind === 'cherry-pick') {
        await this.cli.exec(['cherry-pick', '--continue'], { cwd: repoRoot, env });
      } else {
        await this.cli.exec(['revert', '--continue'], { cwd: repoRoot, env });
      }
      return { outcome: 'completed', stashedWip, stashedHash };
    } catch (error) {
      // Match IntelliJ IDEA GitRebaseProcess: if resolving conflicts made the rebased commit empty,
      // automatically run `git rebase --skip` instead of failing.
      if (kind === 'rebase' && isRebaseNoChangesError(error)) {
        const stillUnmerged = await this.getUnmergedFiles(repoRoot);
        if (stillUnmerged.length === 0) {
          try {
            await this.cli.exec(['rebase', '--skip'], { cwd: repoRoot, env });
            return { outcome: 'completed', stashedWip, stashedHash, skippedEmpty: true };
          } catch (skipErr) {
            const skipUnmerged = await this.getUnmergedFiles(repoRoot);
            if ((skipUnmerged.length > 0 || isMergeConflictError(skipErr)) && callbacks.onConflictsDetected) {
              await callbacks.onConflictsDetected(skipUnmerged);
            }
            throw skipErr;
          }
        }
      }

      const nextUnmerged = await this.getUnmergedFiles(repoRoot);
      if ((nextUnmerged.length > 0 || isMergeConflictError(error)) && callbacks.onConflictsDetected) {
        await callbacks.onConflictsDetected(nextUnmerged);
      }
      if (stashedHash && error instanceof GitCommandError) {
        // Surface stash hash on error object so callers can still track & restore it later
        (error as GitCommandError & { stashedHash?: string }).stashedHash = stashedHash;
      }
      throw error;
    }
  }

  async abortOperation(
    repoRoot: string,
    kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert'
  ): Promise<AbortOperationResult> {
    // Safety net: before `git <kind> --abort` resets the working tree back to `orig-head`,
    // if there are clean (non-conflicted) unstaged tracked edits made during the pause,
    // archive them safely into Stash so user work is NEVER permanently discarded.
    // (Note: `git stash` cannot run while unmerged entries exist, so we guard on conflictedFiles === 0.)
    let safetyBackupHash: string | undefined;
    const status = await loadWorkingTreeStatus(this.cli, repoRoot);
    if (status.conflictedFiles.length === 0 && status.unstagedFiles.length > 0) {
      safetyBackupHash = await this.autoStashUnstagedKeepIndex(
        repoRoot,
        `IDEA Git safety backup (before abort ${kind}) ${new Date().toISOString()}`
      ).catch(() => undefined);
    }

    if (kind === 'merge') {
      await this.cli.exec(['merge', '--abort'], { cwd: repoRoot });
    } else if (kind === 'rebase') {
      await this.cli.exec(['rebase', '--abort'], { cwd: repoRoot });
    } else if (kind === 'cherry-pick') {
      await this.cli.exec(['cherry-pick', '--abort'], { cwd: repoRoot });
    } else {
      await this.cli.exec(['revert', '--abort'], { cwd: repoRoot });
    }
    return { safetyBackupHash };
  }

  /* ==================== Branch Compare ==================== */

  async compareBranches(
    repoId: string,
    repoRoot: string,
    baseBranch: string,
    targetBranch: string,
    options: {
      headHash: string;
      remoteNames: Set<string>;
      locale: Locale;
      currentUserEmail?: string;
      currentUserName?: string;
    }
  ): Promise<BranchComparePayload> {
    const fmt = [
      '%H', '%h', '%P', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%D', '%s', '%b',
    ].join('\x1f') + '\x1e';

    const [inTargetRes, inBaseRes, files] = await Promise.all([
      this.cli.exec(['log', '--max-count=500', `--format=${fmt}`, `${baseBranch}..${targetBranch}`], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      this.cli.exec(['log', '--max-count=500', `--format=${fmt}`, `${targetBranch}..${baseBranch}`], {
        cwd: repoRoot,
        silent: true,
        allowNonZero: true,
      }),
      loadRefRangeFiles(this.cli, repoRoot, baseBranch, targetBranch),
    ]);

    const commitsOnlyInTarget = decorateLogRows(
      parseLogOutput(inTargetRes.stdout, options.remoteNames),
      options.headHash,
      options.locale,
      options.currentUserEmail,
      options.currentUserName
    );
    const commitsOnlyInBase = decorateLogRows(
      parseLogOutput(inBaseRes.stdout, options.remoteNames),
      options.headHash,
      options.locale,
      options.currentUserEmail,
      options.currentUserName
    );

    return {
      repoId,
      baseBranch,
      targetBranch,
      commitsOnlyInTarget,
      commitsOnlyInBase,
      files,
    };
  }

  /* ==================== Worktree Operations ==================== */

  async createWorktree(
    repoRoot: string,
    options: {
      targetPath: string;
      branchName: string;
      branchType: 'local' | 'remote';
      createNewBranch?: string;
    }
  ): Promise<string> {
    const resolvedTarget = path.isAbsolute(options.targetPath)
      ? path.resolve(options.targetPath)
      : path.resolve(repoRoot, options.targetPath);

    if (options.createNewBranch?.trim()) {
      await this.cli.exec(
        ['worktree', 'add', '-b', options.createNewBranch.trim(), resolvedTarget, options.branchName],
        { cwd: repoRoot }
      );
      return resolvedTarget;
    }

    if (options.branchType === 'remote') {
      const localName = options.branchName.replace(/^[^/]+\//, '');
      const localExists = await this.hasLocalBranch(repoRoot, localName);
      if (!localExists && localName) {
        await this.cli.exec(
          ['worktree', 'add', '--track', '-b', localName, resolvedTarget, options.branchName],
          { cwd: repoRoot }
        );
      } else {
        await this.cli.exec(['worktree', 'add', '--detach', resolvedTarget, options.branchName], {
          cwd: repoRoot,
        });
      }
      return resolvedTarget;
    }

    await this.cli.exec(['worktree', 'add', resolvedTarget, options.branchName], {
      cwd: repoRoot,
    });
    return resolvedTarget;
  }

  async removeWorktree(repoRoot: string, worktreePath: string, force = false): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) {
      args.push('--force');
    }
    args.push(path.resolve(worktreePath));
    await this.cli.exec(args, { cwd: repoRoot });
  }

  async pruneWorktrees(repoRoot: string): Promise<void> {
    await this.cli.exec(['worktree', 'prune'], { cwd: repoRoot });
  }
}

function cliWith(cli: GitCli): GitCli {
  return cli;
}
