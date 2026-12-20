import * as vscode from 'vscode';
import { resolveLocale, type Locale } from '../i18n';
import type { Changelist, DiffLayoutMode, RefBadgePosition, UiPreferences } from '../protocol/messages';
import type { StoredBranchPref } from '../git/refs';

const FAVORITES_KEY = 'ideaGit.favoritesByRepo';
const RECENT_KEY = 'ideaGit.recentByRepo';
const CHANGELISTS_KEY = 'ideaGit.changelistsByRepo';
const FILE_CHANGELIST_MAP_KEY = 'ideaGit.fileChangelistMapByRepo';
const COMMIT_HISTORY_KEY = 'ideaGit.commitHistoryByRepo';
const COMMIT_MODE_KEY = 'ideaGit.commitModeByRepo';
const UI_PREFS_KEY = 'ideaGit.uiPrefs';
const PENDING_OP_STASH_KEY = 'ideaGit.pendingOpStashByRepo';

export interface PendingOpStashState {
  /** Saved BEFORE the operation started (based on orig-head); safe to auto-pop on both success and abort. */
  preOpHash?: string;
  /** Saved DURING a paused rebase (based on intermediate detached HEAD); safe to pop on finish, kept in Stash on abort. */
  midOpHashes?: string[];
}

const RECENT_LIMIT = 12;
const COMMIT_HISTORY_LIMIT = 30;

export class WorkspaceStateService {
  constructor(private readonly state: vscode.Memento) {}

  getLocale(): Locale {
    const cfg = vscode.workspace.getConfiguration('ideaGit');
    return resolveLocale(cfg.get<string>('language'), vscode.env.language);
  }

  getMaxLogCount(): number {
    const cfg = vscode.workspace.getConfiguration('ideaGit');
    const val = cfg.get<number>('maxLogCount', 500);
    return Math.min(10000, Math.max(100, val));
  }

  getPreferences(): UiPreferences {
    const cfg = vscode.workspace.getConfiguration('ideaGit');
    const saved = this.state.get<Partial<UiPreferences>>(UI_PREFS_KEY, {});
    return {
      language: this.getLocale(),
      diffLayout: saved.diffLayout ?? cfg.get<DiffLayoutMode>('diffLayout', 'side-by-side'),
      refBadgePosition: saved.refBadgePosition ?? cfg.get<RefBadgePosition>('refBadgePosition', 'right'),
      compactRefs: saved.compactRefs ?? cfg.get<boolean>('compactRefs', true),
      groupBranchesByDirectory:
        saved.groupBranchesByDirectory ?? cfg.get<boolean>('groupBranchesByDirectory', true),
      groupFilesByDirectory:
        saved.groupFilesByDirectory ?? cfg.get<boolean>('groupFilesByDirectory', true),
      compactMiddlePackages: saved.compactMiddlePackages ?? true,
      showDiffPreview: saved.showDiffPreview ?? cfg.get<boolean>('showDiffPreview', false),
      showCommitDetails: saved.showCommitDetails ?? true,
      showAuthorColumn: saved.showAuthorColumn ?? true,
      showDateColumn: saved.showDateColumn ?? true,
      showHashColumn: saved.showHashColumn ?? false,
      showBranchesPane: saved.showBranchesPane ?? true,
      highlightMyCommits: saved.highlightMyCommits ?? false,
      showLongEdges: saved.showLongEdges ?? true,
      graphStyle: saved.graphStyle ?? 'angular',
      updateStrategy: saved.updateStrategy ?? 'merge',
    };
  }

  async updatePreferences(patch: Partial<UiPreferences>): Promise<UiPreferences> {
    const current = this.state.get<Partial<UiPreferences>>(UI_PREFS_KEY, {});
    await this.state.update(UI_PREFS_KEY, { ...current, ...patch });
    return this.getPreferences();
  }

  /* ==================== Favorites & Recent Branches ==================== */

  getFavorites(repoId: string): StoredBranchPref[] {
    const map = this.state.get<Record<string, StoredBranchPref[]>>(FAVORITES_KEY, {});
    return map[repoId] ?? [];
  }

  async toggleFavorite(repoId: string, type: 'local' | 'remote', name: string): Promise<boolean> {
    const map = { ...this.state.get<Record<string, StoredBranchPref[]>>(FAVORITES_KEY, {}) };
    const list = [...(map[repoId] ?? [])];
    const idx = list.findIndex((b) => b.type === type && b.name === name);
    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({ type, name });
      added = true;
    }
    map[repoId] = list;
    await this.state.update(FAVORITES_KEY, map);
    return added;
  }

  getRecentBranches(repoId: string): StoredBranchPref[] {
    const map = this.state.get<Record<string, StoredBranchPref[]>>(RECENT_KEY, {});
    return map[repoId] ?? [];
  }

  async recordRecentBranch(repoId: string, type: 'local' | 'remote', name: string): Promise<void> {
    const map = { ...this.state.get<Record<string, StoredBranchPref[]>>(RECENT_KEY, {}) };
    const filtered = (map[repoId] ?? []).filter((b) => !(b.type === type && b.name === name));
    map[repoId] = [{ type, name }, ...filtered].slice(0, RECENT_LIMIT);
    await this.state.update(RECENT_KEY, map);
  }

  /* ==================== Commit Mode & History ==================== */

  getCommitMode(repoId: string): 'changelists' | 'staging' {
    const map = this.state.get<Record<string, 'changelists' | 'staging'>>(COMMIT_MODE_KEY, {});
    return map[repoId] ?? 'changelists';
  }

  async setCommitMode(repoId: string, mode: 'changelists' | 'staging'): Promise<void> {
    const map = { ...this.state.get<Record<string, 'changelists' | 'staging'>>(COMMIT_MODE_KEY, {}) };
    map[repoId] = mode;
    await this.state.update(COMMIT_MODE_KEY, map);
  }

  getCommitHistory(repoId: string): string[] {
    const map = this.state.get<Record<string, string[]>>(COMMIT_HISTORY_KEY, {});
    return map[repoId] ?? [];
  }

  async pushCommitHistory(repoId: string, message: string): Promise<void> {
    const clean = message.trim();
    if (!clean) {
      return;
    }
    const map = { ...this.state.get<Record<string, string[]>>(COMMIT_HISTORY_KEY, {}) };
    const list = (map[repoId] ?? []).filter((m) => m !== clean);
    map[repoId] = [clean, ...list].slice(0, COMMIT_HISTORY_LIMIT);
    await this.state.update(COMMIT_HISTORY_KEY, map);
  }

  /* ==================== IDEA Changelists ==================== */

  getChangelists(repoId: string): Changelist[] {
    const map = this.state.get<Record<string, Changelist[]>>(CHANGELISTS_KEY, {});
    const existing = map[repoId];
    if (existing && existing.length > 0) {
      return existing;
    }
    return [
      {
        id: 'default',
        name: '更改',
        isDefault: true,
        isActive: true,
      },
    ];
  }

  async saveChangelists(repoId: string, lists: Changelist[]): Promise<void> {
    const map = { ...this.state.get<Record<string, Changelist[]>>(CHANGELISTS_KEY, {}) };
    map[repoId] = lists;
    await this.state.update(CHANGELISTS_KEY, map);
  }

  getFileChangelistMap(repoId: string): Record<string, string> {
    const map = this.state.get<Record<string, Record<string, string>>>(FILE_CHANGELIST_MAP_KEY, {});
    return map[repoId] ?? {};
  }

  async setFileChangelist(repoId: string, paths: string[], changelistId: string): Promise<void> {
    const map = {
      ...this.state.get<Record<string, Record<string, string>>>(FILE_CHANGELIST_MAP_KEY, {}),
    };
    const repoMap = { ...(map[repoId] ?? {}) };
    for (const p of paths) {
      repoMap[p] = changelistId;
    }
    map[repoId] = repoMap;
    await this.state.update(FILE_CHANGELIST_MAP_KEY, map);
  }

  /* ==================== Operation Auto-Stash Tracking (IDEA GitChangesSaver) ==================== */

  getPendingOpStash(repoId: string): PendingOpStashState {
    const map = this.state.get<Record<string, PendingOpStashState>>(PENDING_OP_STASH_KEY, {});
    return map[repoId] ?? {};
  }

  async setPreOpStashHash(repoId: string, hash: string | undefined): Promise<void> {
    const map = { ...this.state.get<Record<string, PendingOpStashState>>(PENDING_OP_STASH_KEY, {}) };
    const cur = { ...(map[repoId] ?? {}) };
    if (hash) {
      cur.preOpHash = hash;
    } else {
      delete cur.preOpHash;
    }
    if (!cur.preOpHash && (!cur.midOpHashes || cur.midOpHashes.length === 0)) {
      delete map[repoId];
    } else {
      map[repoId] = cur;
    }
    await this.state.update(PENDING_OP_STASH_KEY, map);
  }

  async addMidOpStashHash(repoId: string, hash: string): Promise<void> {
    const map = { ...this.state.get<Record<string, PendingOpStashState>>(PENDING_OP_STASH_KEY, {}) };
    const cur = { ...(map[repoId] ?? {}) };
    const existing = cur.midOpHashes ?? [];
    if (!existing.includes(hash)) {
      cur.midOpHashes = [...existing, hash];
    }
    map[repoId] = cur;
    await this.state.update(PENDING_OP_STASH_KEY, map);
  }

  async clearPendingOpStash(repoId: string): Promise<PendingOpStashState> {
    const map = { ...this.state.get<Record<string, PendingOpStashState>>(PENDING_OP_STASH_KEY, {}) };
    const prev = map[repoId] ?? {};
    delete map[repoId];
    await this.state.update(PENDING_OP_STASH_KEY, map);
    return prev;
  }
}
