import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { GitCli } from '../git/cli';
import { GitOperations, type RemoteRefsDiff } from '../git/operations';
import { RepoManager, type DiscoveredRepo } from '../git/repoManager';

const INITIAL_DELAY_MS = 6_000;
const FETCH_TIMEOUT_MS = 45_000;
const MIN_INTERVAL_SECONDS = 30;
const MAX_INTERVAL_SECONDS = 3_600;
const DEFAULT_INTERVAL_SECONDS = 180;

const LOCK_OR_OP_MARKERS = [
  'index.lock',
  'MERGE_HEAD',
  'REBASE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'rebase-merge',
  'rebase-apply',
];

async function hasActiveOperationOrLock(gitDir: string): Promise<boolean> {
  for (const marker of LOCK_OR_OP_MARKERS) {
    try {
      await fs.access(path.join(gitDir, marker));
      return true;
    } catch {
      // not present
    }
  }
  return false;
}

function formatAutoFetchSummary(diff: RemoteRefsDiff): string {
  const sections: string[] = [];
  if (diff.updatedRefs.length > 0) {
    sections.push(`更新 (${diff.updatedRefs.length}): ${diff.updatedRefs.slice(0, 8).join(', ')}${diff.updatedRefs.length > 8 ? ' ...' : ''}`);
  }
  if (diff.addedRefs.length > 0) {
    sections.push(`新增 (${diff.addedRefs.length}): ${diff.addedRefs.slice(0, 8).join(', ')}${diff.addedRefs.length > 8 ? ' ...' : ''}`);
  }
  if (diff.prunedRefs.length > 0) {
    sections.push(`清理已删 (${diff.prunedRefs.length}): ${diff.prunedRefs.slice(0, 8).join(', ')}${diff.prunedRefs.length > 8 ? ' ...' : ''}`);
  }
  return sections.join('\n');
}

/**
 * IntelliJ IDEA-style periodic background remote fetcher (`git fetch --all --prune`):
 * - Keeps `refs/remotes/*` and `.git/objects` up to date across all branches automatically
 *   without touching HEAD, local branches, or the working tree.
 * - Enables inspecting incoming remote commits immediately AND recovering/syncing from
 *   cached remote commits even when later disconnected from the network.
 * - Automatically prunes stale remote-tracking branches deleted on the server.
 */
export class AutoFetchService implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly inFlightCommonDirs = new Set<string>();
  private readonly activeControllers = new Set<AbortController>();
  private initialTimer: ReturnType<typeof setTimeout> | undefined;
  private intervalTimer: ReturnType<typeof setInterval> | undefined;
  private lastRunAt = 0;
  private disposed = false;

  constructor(
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly onRemoteRefsChanged: () => Promise<void>
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration('ideaGit.autoFetch') ||
          e.affectsConfiguration('ideaGit.autoFetchIntervalSeconds')
        ) {
          this.reschedule();
        }
      }),
      vscode.window.onDidChangeWindowState((state) => {
        if (state.focused) {
          this.maybeTriggerOnFocus();
        }
      })
    );
    this.reschedule(true);
  }

  private getConfig(): { enabled: boolean; intervalMs: number } {
    const cfg = vscode.workspace.getConfiguration('ideaGit');
    const enabled = cfg.get<boolean>('autoFetch', true);
    const rawSeconds = cfg.get<number>('autoFetchIntervalSeconds', DEFAULT_INTERVAL_SECONDS);
    const clampedSeconds = Math.max(
      MIN_INTERVAL_SECONDS,
      Math.min(MAX_INTERVAL_SECONDS, Number.isFinite(rawSeconds) ? rawSeconds : DEFAULT_INTERVAL_SECONDS)
    );
    return { enabled, intervalMs: clampedSeconds * 1000 };
  }

  private clearTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = undefined;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = undefined;
    }
  }

  private reschedule(runInitial = false): void {
    this.clearTimers();
    if (this.disposed) {
      return;
    }
    const { enabled, intervalMs } = this.getConfig();
    if (!enabled) {
      return;
    }

    if (runInitial) {
      this.initialTimer = setTimeout(() => {
        this.initialTimer = undefined;
        void this.fetchAllRepos();
      }, INITIAL_DELAY_MS);
    }

    this.intervalTimer = setInterval(() => {
      void this.fetchAllRepos();
    }, intervalMs);
  }

  private maybeTriggerOnFocus(): void {
    if (this.disposed) {
      return;
    }
    const { enabled, intervalMs } = this.getConfig();
    if (!enabled) {
      return;
    }
    const minFocusGapMs = Math.max(30_000, Math.floor(intervalMs / 2));
    if (Date.now() - this.lastRunAt >= minFocusGapMs) {
      void this.fetchAllRepos();
    }
  }

  async fetchAllRepos(): Promise<void> {
    if (this.disposed || this.cli.hasRunningCommands()) {
      return;
    }
    const repos = this.repoManager.getRepos();
    if (repos.length === 0) {
      return;
    }

    this.lastRunAt = Date.now();

    // Deduplicate worktrees sharing the same gitCommonDir so we only fetch once per shared repo
    const uniqueRepos: DiscoveredRepo[] = [];
    const seenCommon = new Set<string>();
    for (const repo of repos) {
      if (!seenCommon.has(repo.gitCommonDir)) {
        seenCommon.add(repo.gitCommonDir);
        uniqueRepos.push(repo);
      }
    }

    let anyChanged = false;
    for (const repo of uniqueRepos) {
      if (this.disposed) {
        break;
      }
      const changed = await this.fetchSingleRepo(repo);
      if (changed) {
        anyChanged = true;
      }
    }

    if (anyChanged && !this.disposed) {
      await this.onRemoteRefsChanged();
    }
  }

  private async fetchSingleRepo(repo: DiscoveredRepo): Promise<boolean> {
    if (this.inFlightCommonDirs.has(repo.gitCommonDir)) {
      return false;
    }
    if (await hasActiveOperationOrLock(repo.gitDir)) {
      return false;
    }

    this.inFlightCommonDirs.add(repo.gitCommonDir);
    const controller = new AbortController();
    this.activeControllers.add(controller);
    const timeoutTimer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const diff = await this.ops.fetchAllSilent(repo.rootPath, controller.signal);
      if (diff.changed) {
        this.cli.recordSyntheticEntry(
          repo.rootPath,
          '[Auto-Fetch] git fetch --all --prune',
          formatAutoFetchSummary(diff),
          0
        );
        return true;
      }
      return false;
    } catch {
      // Silently ignore offline / transient auth / timeout errors in background polling;
      // previously fetched remote commits remain safely cached in local .git/objects.
      return false;
    } finally {
      clearTimeout(timeoutTimer);
      this.activeControllers.delete(controller);
      this.inFlightCommonDirs.delete(repo.gitCommonDir);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    for (const controller of this.activeControllers) {
      controller.abort();
    }
    this.activeControllers.clear();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
