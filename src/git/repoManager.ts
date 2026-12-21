import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { RepoInfo } from '../protocol/messages';
import { GitCli } from './cli';
import { loadRefsSnapshot, type RefsSnapshot, type StoredBranchPref } from './refs';

export interface DiscoveredRepo {
  id: string;
  name: string;
  rootPath: string;
  gitDir: string;
  gitCommonDir: string;
}

export class RepoManager implements vscode.Disposable {
  private repos: DiscoveredRepo[] = [];
  private activeRepoId = '';
  private readonly watchers: vscode.FileSystemWatcher[] = [];
  private readonly onDidChangeEmitter = new vscode.EventEmitter<{ repoId: string; reason: string }>();
  readonly onDidChange = this.onDidChangeEmitter.event;
  private debounceTimers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly cli: GitCli) {}

  async discover(): Promise<DiscoveredRepo[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const seenRoots = new Set<string>();
    const discovered: DiscoveredRepo[] = [];

    const probeDir = async (dirPath: string): Promise<void> => {
      const res = await this.cli.exec(['rev-parse', '--show-toplevel'], {
        cwd: dirPath,
        silent: true,
        allowNonZero: true,
      });
      if (res.exitCode !== 0) {
        return;
      }
      const root = path.resolve(res.stdout.trim());
      if (seenRoots.has(root)) {
        return;
      }
      seenRoots.add(root);

      const [gitDirRes, commonDirRes] = await Promise.all([
        this.cli.exec(['rev-parse', '--git-dir'], {
          cwd: root,
          silent: true,
          allowNonZero: true,
        }),
        this.cli.exec(['rev-parse', '--git-common-dir'], {
          cwd: root,
          silent: true,
          allowNonZero: true,
        }),
      ]);
      const rawGitDir = gitDirRes.exitCode === 0 ? gitDirRes.stdout.trim() : '.git';
      const rawCommonDir = commonDirRes.exitCode === 0 ? commonDirRes.stdout.trim() : rawGitDir;
      const gitDir = path.isAbsolute(rawGitDir) ? path.resolve(rawGitDir) : path.resolve(root, rawGitDir);
      const gitCommonDir = path.isAbsolute(rawCommonDir)
        ? path.resolve(rawCommonDir)
        : path.resolve(root, rawCommonDir);

      discovered.push({
        id: root,
        name: path.basename(root) || root,
        rootPath: root,
        gitDir,
        gitCommonDir,
      });
    };

    for (const folder of folders) {
      const rootDir = folder.uri.fsPath;
      await probeDir(rootDir);

      // Also scan immediate child directories for multi-repo folder workspaces
      try {
        const entries = await fs.readdir(rootDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') {
            continue;
          }
          const childPath = path.join(rootDir, entry.name);
          const gitMarker = path.join(childPath, '.git');
          try {
            await fs.access(gitMarker);
            await probeDir(childPath);
          } catch {
            // not a nested repo
          }
        }
      } catch {
        // ignore unreadable folder
      }
    }

    this.repos = discovered;
    if (!this.repos.some((r) => r.id === this.activeRepoId)) {
      this.activeRepoId = this.repos[0]?.id ?? '';
    }

    this.setupWatchers();
    return this.repos;
  }

  getRepos(): DiscoveredRepo[] {
    return [...this.repos];
  }

  getActiveRepo(): DiscoveredRepo | undefined {
    return this.repos.find((r) => r.id === this.activeRepoId) ?? this.repos[0];
  }

  getRepoById(id: string): DiscoveredRepo | undefined {
    return this.repos.find((r) => r.id === id);
  }

  findRepoForFile(filePath: string): DiscoveredRepo | undefined {
    const resolved = path.resolve(filePath);
    // Longest matching root wins for nested repos
    let best: DiscoveredRepo | undefined;
    for (const repo of this.repos) {
      if (resolved === repo.rootPath || resolved.startsWith(`${repo.rootPath}${path.sep}`)) {
        if (!best || repo.rootPath.length > best.rootPath.length) {
          best = repo;
        }
      }
    }
    return best;
  }

  setActiveRepo(repoId: string): boolean {
    if (this.repos.some((r) => r.id === repoId)) {
      this.activeRepoId = repoId;
      return true;
    }
    return false;
  }

  async loadAllRepoInfos(
    getPrefs: (repoId: string) => { favorites: StoredBranchPref[]; recent: StoredBranchPref[] }
  ): Promise<RepoInfo[]> {
    const snapshots = await Promise.all(
      this.repos.map((r) => {
        const prefs = getPrefs(r.id);
        return loadRefsSnapshot(this.cli, r.id, r.rootPath, prefs.favorites, prefs.recent);
      })
    );
    return snapshots.map((s) => s.repo);
  }

  async loadSnapshot(
    repoId: string,
    favorites: StoredBranchPref[],
    recent: StoredBranchPref[]
  ): Promise<RefsSnapshot | null> {
    const repo = this.getRepoById(repoId) ?? this.getActiveRepo();
    if (!repo) {
      return null;
    }
    return loadRefsSnapshot(this.cli, repo.id, repo.rootPath, favorites, recent);
  }

  private setupWatchers(): void {
    this.disposeWatchers();

    for (const repo of this.repos) {
      const watchDir = (dirPath: string, glob: string) => {
        const pattern = new vscode.RelativePattern(vscode.Uri.file(dirPath), glob);
        const watcher = vscode.workspace.createFileSystemWatcher(pattern);
        const notify = (reason: string) => this.scheduleChange(repo.id, reason);
        watcher.onDidChange(() => notify('git-change'));
        watcher.onDidCreate(() => notify('git-create'));
        watcher.onDidDelete(() => notify('git-delete'));
        this.watchers.push(watcher);
      };

      // In linked worktrees, `<root>/.git` is a file pointing to `<common>/.git/worktrees/<name>`,
      // while branch refs live in `<common>/.git/refs/**` and `packed-refs`. Watch both!
      watchDir(
        repo.gitDir,
        '{HEAD,index,FETCH_HEAD,MERGE_HEAD,REBASE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,packed-refs,refs/**,logs/HEAD}'
      );
      if (repo.gitCommonDir !== repo.gitDir) {
        watchDir(repo.gitCommonDir, '{packed-refs,refs/**,worktrees/*/HEAD}');
      }
    }
  }

  private scheduleChange(repoId: string, reason: string): void {
    const existing = this.debounceTimers.get(repoId);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.debounceTimers.delete(repoId);
      this.onDidChangeEmitter.fire({ repoId, reason });
    }, 300);
    this.debounceTimers.set(repoId, timer);
  }

  private disposeWatchers(): void {
    for (const w of this.watchers) {
      w.dispose();
    }
    this.watchers.length = 0;
  }

  dispose(): void {
    this.disposeWatchers();
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.onDidChangeEmitter.dispose();
  }
}
