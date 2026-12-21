import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli, isGitCommandCancelledError, isMergeConflictError } from '../git/cli';
import { loadCommitDetails, loadFileDiff, loadRefRangeFiles } from '../git/details';
import { findCommitIndexInLog, loadCommitLog, loadDistinctAuthors, loadFileHistory } from '../git/log';
import { GitOperations, suggestWorktreePath, type OperationCallbacks } from '../git/operations';
import { loadEnrichedWorktrees } from '../git/refs';
import { buildRemoteLink } from '../git/remoteUrl';
import { RepoManager } from '../git/repoManager';
import {
  DEFAULT_LOG_FILTER,
  type BranchInfo,
  type ExtToGitPanelMessage,
  type GitPanelToExtMessage,
  type LogFilter,
} from '../protocol/messages';
import { pruneStaleBranchFilter } from '../protocol/logFilter';
import { BlameController } from '../services/blameController';
import { promptUpdateStrategy } from '../services/pullPrompt';
import { WorkspaceStateService } from '../services/workspaceState';
import { DiffPanelManager } from './diffPanelManager';
import { buildWebviewHtml } from './html';
import { MergePanelManager } from './mergePanelManager';
import { buildRevisionUri, openNativeVscodeDiff } from './revisionContentProvider';

export interface GitPanelHostHooks {
  onMutated: () => Promise<void>;
  onUndoCommitPrefill: (message: string) => void;
  onOpenPushDialog?: (override?: { remoteName?: string; remoteBranch?: string }) => Promise<void>;
  openWorktreeFolder?: (worktreePath: string) => Promise<'opened' | 'alreadyCurrent'>;
  buildOpCallbacks: (repoRoot: string) => OperationCallbacks;
  restorePendingOpStashes?: (
    repoId: string,
    repoRoot: string,
    mode: 'completed' | 'aborted'
  ) => Promise<{ restored: boolean; conflict: boolean; keptInStashCount: number }>;
}

export class GitPanelProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = 'ideaGit.gitView';

  private view: vscode.WebviewView | undefined;
  private isReady = false;
  private pendingMessages: ExtToGitPanelMessage[] = [];
  private currentFilter: LogFilter = { ...DEFAULT_LOG_FILTER };
  private currentLimit = 500;
  private activeTabId = 'log-1';
  private consoleUnsub: (() => void) | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly diffManager: DiffPanelManager,
    private readonly mergeManager: MergePanelManager,
    private readonly blameController: BlameController,
    private readonly hooks: GitPanelHostHooks
  ) {
    this.currentLimit = this.stateService.getMaxLogCount();
    this.consoleUnsub = this.cli.onConsoleEntry((entry) => {
      if (this.isReady) {
        this.post({ type: 'consoleEntry', entry });
      }
    });
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    this.isReady = false;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')],
    };

    webviewView.webview.html = buildWebviewHtml(
      webviewView.webview,
      this.extensionUri,
      'gitPanel',
      'Git'
    );

    webviewView.webview.onDidReceiveMessage((msg: GitPanelToExtMessage) => {
      void this.handleMessage(msg);
    });

    webviewView.onDidDispose(() => {
      this.view = undefined;
      this.isReady = false;
    });
  }

  isResolved(): boolean {
    return Boolean(this.view);
  }

  async reveal(preserveFocus = false): Promise<void> {
    if (this.view) {
      if (this.view.visible && preserveFocus) {
        return;
      }
      this.view.show(preserveFocus);
      return;
    }
    await vscode.commands.executeCommand('ideaGit.gitView.focus');
  }

  async openFileHistory(filePath: string, startLine?: number, endLine?: number): Promise<void> {
    await this.reveal();
    this.sendOrQueue({ type: 'openFileHistoryTab', path: filePath, startLine, endLine });
  }

  async openBranchCompare(baseBranch: string, targetBranch: string): Promise<void> {
    await this.reveal();
    this.sendOrQueue({ type: 'openCompareTab', baseBranch, targetBranch });
  }

  async focusCommit(
    hash: string,
    filePath?: string,
    repoId?: string,
    preserveFocus = false
  ): Promise<void> {
    if (repoId && this.repoManager.getActiveRepo()?.id !== repoId) {
      if (this.repoManager.setActiveRepo(repoId)) {
        await this.hooks.onMutated();
      }
    }
    await this.reveal(preserveFocus);

    const repo = this.repoManager.getActiveRepo();
    let resetFilter = false;

    if (repo) {
      // Locate the commit's exact depth in the full log (NEVER filtering by hash in the search box!)
      // so surrounding commits and graph context remain intact, just like IntelliJ IDEA.
      const currentQuery = this.currentFilter.query.trim();
      const currentIsHashOnly =
        /^[0-9a-f]{4,40}$/i.test(currentQuery) && !this.currentFilter.isRegex;
      let targetFilter = currentIsHashOnly ? { ...DEFAULT_LOG_FILTER } : this.currentFilter;
      if (currentIsHashOnly) {
        resetFilter = true;
      }

      let idx = await findCommitIndexInLog(this.cli, repo.rootPath, targetFilter, hash);

      if (idx < 0 && !resetFilter) {
        const unfiltered = { ...DEFAULT_LOG_FILTER };
        const unfilteredIdx = await findCommitIndexInLog(this.cli, repo.rootPath, unfiltered, hash);
        if (unfilteredIdx >= 0) {
          targetFilter = unfiltered;
          idx = unfilteredIdx;
          resetFilter = true;
        }
      }

      if (idx >= 0) {
        const neededLimit = Math.min(25000, Math.max(this.currentLimit, idx + 100));
        if (this.isReady) {
          if (resetFilter || neededLimit > this.currentLimit || this.activeTabId !== 'log-1') {
            await this.pushLog('log-1', targetFilter, neededLimit, false);
          }
        } else {
          this.activeTabId = 'log-1';
          this.currentFilter = targetFilter;
          this.currentLimit = neededLimit;
        }
      }
    }

    this.sendOrQueue({ type: 'focusCommit', hash, filePath, resetFilter });
  }

  async openPushDialog(override?: { remoteName?: string; remoteBranch?: string }): Promise<void> {
    if (this.hooks.onOpenPushDialog) {
      await this.hooks.onOpenPushDialog(override);
      return;
    }
    await this.reveal();
    const repo = this.repoManager.getActiveRepo();
    if (!repo) {
      return;
    }
    const snap = await this.repoManager.loadSnapshot(
      repo.id,
      this.stateService.getFavorites(repo.id),
      this.stateService.getRecentBranches(repo.id)
    );
    if (!snap) {
      return;
    }
    const remoteNames = new Set(snap.remotes.map((r) => r.name));
    const preview = await this.ops.getPushPreview(repo.id, repo.rootPath, remoteNames, override);
    this.sendOrQueue({ type: 'pushPreviewLoaded', preview });
  }

  async refreshAll(): Promise<void> {
    if (!this.isReady) {
      return;
    }
    await this.pushFullState(this.activeTabId, this.currentFilter, this.currentLimit);
  }

  private sendOrQueue(msg: ExtToGitPanelMessage): void {
    if (this.isReady && this.view) {
      this.post(msg);
    } else {
      this.pendingMessages.push(msg);
    }
  }

  private post(msg: ExtToGitPanelMessage): void {
    void this.view?.webview.postMessage(msg);
  }

  private async pushFullState(tabId: string, filter: LogFilter, limit: number): Promise<void> {
    const activeRepo = this.repoManager.getActiveRepo();
    const repos = await this.repoManager.loadAllRepoInfos((id) => ({
      favorites: this.stateService.getFavorites(id),
      recent: this.stateService.getRecentBranches(id),
    }));

    if (!activeRepo) {
      this.post({
        type: 'init',
        repos: [],
        activeRepoId: '',
        preferences: this.stateService.getPreferences(),
        consoleEntries: this.cli.getConsoleEntries(),
        users: [],
      });
      return;
    }

    const [snap, users] = await Promise.all([
      this.repoManager.loadSnapshot(
        activeRepo.id,
        this.stateService.getFavorites(activeRepo.id),
        this.stateService.getRecentBranches(activeRepo.id)
      ),
      loadDistinctAuthors(this.cli, activeRepo.rootPath),
    ]);

    this.post({
      type: 'init',
      repos,
      activeRepoId: activeRepo.id,
      preferences: this.stateService.getPreferences(),
      consoleEntries: this.cli.getConsoleEntries(),
      users,
    });

    if (!snap) {
      return;
    }

    this.post({
      type: 'refsUpdated',
      branches: snap.branches,
      tags: snap.tags,
      remotes: snap.remotes,
      worktrees: snap.worktrees,
      repo: snap.repo,
    });

    await this.pushLog(tabId, filter, limit, false, snap);
  }

  private async pushLog(
    tabId: string,
    filter: LogFilter,
    limit: number,
    append: boolean,
    preloadedSnap?: Awaited<ReturnType<RepoManager['loadSnapshot']>>
  ): Promise<void> {
    const activeRepo = this.repoManager.getActiveRepo();
    if (!activeRepo) {
      return;
    }
    this.activeTabId = tabId;
    this.currentFilter = filter;
    this.currentLimit = limit;

    this.post({ type: 'loading', tabId, busy: true });
    try {
      const snap =
        preloadedSnap ??
        (await this.repoManager.loadSnapshot(
          activeRepo.id,
          this.stateService.getFavorites(activeRepo.id),
          this.stateService.getRecentBranches(activeRepo.id)
        ));
      if (!snap) {
        return;
      }
      const validRefNames = new Set([
        ...snap.branches.map((b) => b.name),
        ...snap.tags.map((t) => t.name),
      ]);
      const pruned = pruneStaleBranchFilter(filter, validRefNames);
      const effectiveFilter = pruned.filter;
      if (pruned.changed) {
        this.currentFilter = effectiveFilter;
      }

      const remoteNames = new Set(snap.remotes.map((r) => r.name));
      const { rows, hasMore } = await loadCommitLog(this.cli, activeRepo.rootPath, effectiveFilter, limit, {
        headHash: snap.repo.headHash,
        remoteNames,
        locale: this.stateService.getLocale(),
        currentUserEmail: snap.repo.currentUserEmail,
        currentUserName: snap.repo.currentUserName,
      });

      this.post({
        type: 'logLoaded',
        tabId,
        rows,
        hasMore,
        totalLoaded: rows.length,
        append,
      });
    } finally {
      this.post({ type: 'loading', tabId, busy: false });
    }
  }

  private async handleMessage(msg: GitPanelToExtMessage): Promise<void> {
    const repo = this.repoManager.getActiveRepo();
    const isTrackedAsyncOp =
      msg.type === 'fetchAll' ||
      msg.type === 'pullCurrent' ||
      msg.type === 'executePush' ||
      msg.type === 'branchAction' ||
      msg.type === 'deleteBranch' ||
      msg.type === 'commitAction' ||
      msg.type === 'resetBranch' ||
      msg.type === 'createBranch' ||
      msg.type === 'executeInteractiveRebase' ||
      msg.type === 'operationControl' ||
      msg.type === 'worktreeAction';

    if (isTrackedAsyncOp) {
      this.post({ type: 'loading', busy: true });
    }

    try {
      switch (msg.type) {
        case 'ready': {
          this.isReady = true;
          await this.pushFullState(this.activeTabId, this.currentFilter, this.currentLimit);
          for (const queued of this.pendingMessages.splice(0)) {
            this.post(queued);
          }
          break;
        }
        case 'selectRepo': {
          if (this.repoManager.setActiveRepo(msg.repoId)) {
            await this.hooks.onMutated();
          }
          break;
        }
        case 'refresh': {
          await this.pushFullState(msg.tabId, msg.filter, msg.limit);
          break;
        }
        case 'loadLog': {
          await this.pushLog(msg.tabId, msg.filter, msg.limit, Boolean(msg.append));
          break;
        }
        case 'loadCommitDetails': {
          if (!repo) {
            return;
          }
          const snap = await this.repoManager.loadSnapshot(repo.id, [], []);
          const remoteNames = new Set(snap?.remotes.map((r) => r.name) ?? []);
          const details = await loadCommitDetails(this.cli, repo.rootPath, msg.hashes, remoteNames);
          this.post({ type: 'commitDetailsLoaded', tabId: msg.tabId, details });
          break;
        }
        case 'loadEmbeddedDiff': {
          if (!repo) {
            return;
          }
          const targetRepo = this.repoManager.getRepoById(msg.source.repoId) ?? repo;
          const diff = await loadFileDiff(
            this.cli,
            targetRepo.rootPath,
            msg.source,
            msg.file,
            msg.whitespaceMode
          );
          this.post({ type: 'embeddedDiffLoaded', tabId: msg.tabId, diff });
          break;
        }
        case 'openDiffPanel': {
          await this.diffManager.openDiff({
            source: msg.source,
            files: msg.files,
            activeIndex: msg.activeIndex,
            title: msg.title,
            whitespaceMode: msg.whitespaceMode,
            preserveFocus: msg.preserveFocus,
          });
          break;
        }
        case 'openNativeDiff': {
          if (!repo) {
            return;
          }
          const targetRepo = this.repoManager.getRepoById(msg.source.repoId) ?? repo;
          const diff = await loadFileDiff(this.cli, targetRepo.rootPath, msg.source, msg.file);
          await openNativeVscodeDiff(
            this.cli,
            targetRepo.rootPath,
            diff.leftRef,
            diff.isWorkingTree && !diff.staged ? undefined : diff.rightRef,
            msg.file.path,
            msg.file.oldPath,
            `${path.basename(msg.file.path)} (${diff.leftLabel} ↔ ${diff.rightLabel})`,
            diff.isWorkingTree
          );
          break;
        }
        case 'openFile': {
          if (!repo) {
            return;
          }
          const uri = vscode.Uri.file(path.join(repo.rootPath, msg.path));
          await vscode.window.showTextDocument(uri, { preview: false });
          break;
        }
        case 'openRepoVersion': {
          if (!repo) {
            return;
          }
          const uri = buildRevisionUri(repo.rootPath, msg.hash, msg.path);
          const doc = await vscode.workspace.openTextDocument(uri);
          await vscode.window.showTextDocument(doc, { preview: true });
          break;
        }
        case 'showFileHistory': {
          this.post({ type: 'openFileHistoryTab', path: msg.path });
          break;
        }
        case 'loadFileHistory': {
          if (!repo) {
            return;
          }
          const snap = await this.repoManager.loadSnapshot(repo.id, [], []);
          const remoteNames = new Set(snap?.remotes.map((r) => r.name) ?? []);
          const { rows, hasMore } = await loadFileHistory(this.cli, repo.rootPath, msg.path, msg.limit, {
            headHash: snap?.repo.headHash ?? '',
            remoteNames,
            locale: this.stateService.getLocale(),
            currentUserEmail: snap?.repo.currentUserEmail,
            currentUserName: snap?.repo.currentUserName,
            upToHash: msg.upToHash,
            startLine: msg.startLine,
            endLine: msg.endLine,
          });
          this.post({
            type: 'fileHistoryLoaded',
            payload: {
              tabId: msg.tabId,
              repoId: repo.id,
              path: msg.path,
              upToHash: msg.upToHash,
              startLine: msg.startLine,
              endLine: msg.endLine,
              commits: rows,
              hasMore,
            },
          });
          break;
        }
        case 'toggleBlame': {
          if (!repo) {
            return;
          }
          await this.blameController.showForFile(path.join(repo.rootPath, msg.path));
          break;
        }
        case 'copyText': {
          await vscode.env.clipboard.writeText(msg.text);
          this.post({ type: 'toast', level: 'info', message: msg.label ? `已复制 ${msg.label}` : '已复制到剪贴板' });
          break;
        }
        case 'openOnRemote': {
          if (!repo) {
            return;
          }
          const res = await this.cli.exec(['remote', 'get-url', 'origin'], {
            cwd: repo.rootPath,
            silent: true,
            allowNonZero: true,
          });
          const url = buildRemoteLink(res.stdout.trim(), msg.kind, msg.value);
          if (url) {
            await vscode.env.openExternal(vscode.Uri.parse(url));
          } else {
            this.post({ type: 'toast', level: 'warning', message: '未找到可用的远程仓库 URL' });
          }
          break;
        }
        case 'updatePreferences': {
          await this.stateService.updatePreferences(msg.patch);
          break;
        }
        case 'clearConsole': {
          this.cli.clearConsole();
          this.post({ type: 'consoleCleared' });
          break;
        }
        case 'killConsoleCommand': {
          const killed = this.cli.killCommand(msg.id);
          if (killed) {
            this.post({ type: 'toast', level: 'warning', message: '正在强制终止命令及相关 Git Hook...' });
          }
          break;
        }
        case 'fetchAll': {
          if (!repo) {
            return;
          }
          const abortController = new AbortController();
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: '正在提取所有远程...',
              cancellable: true,
            },
            (_progress, token) => {
              token.onCancellationRequested(() => abortController.abort());
              return this.ops.fetchAll(repo.rootPath, { signal: abortController.signal });
            }
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: '已提取所有远程分支。' });
          break;
        }
        case 'pullCurrent': {
          if (!repo) {
            return;
          }
          let isRebase = msg.rebase;
          if (isRebase === undefined) {
            const currentBranch = await this.ops.getCurrentBranch(repo.rootPath);
            const strategy = await promptUpdateStrategy(currentBranch || undefined, this.stateService);
            if (!strategy) {
              return;
            }
            isRebase = strategy === 'rebase';
          } else {
            await this.stateService.updatePreferences({
              updateStrategy: isRebase ? 'rebase' : 'merge',
            });
          }
          const abortController = new AbortController();
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: isRebase ? '正在变基拉取 (Pull --rebase)...' : '正在拉取并合并 (Pull)...',
              cancellable: true,
            },
            (_progress, token) => {
              token.onCancellationRequested(() => abortController.abort());
              return this.ops.pull(
                repo.rootPath,
                isRebase,
                this.hooks.buildOpCallbacks(repo.rootPath),
                { signal: abortController.signal }
              );
            }
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: isRebase ? '变基拉取完成。' : '拉取合并完成。' });
          break;
        }
        case 'openPushDialog': {
          await this.openPushDialog(
            msg.remoteName || msg.remoteBranch
              ? { remoteName: msg.remoteName, remoteBranch: msg.remoteBranch }
              : undefined
          );
          break;
        }
        case 'loadPushCommitFiles': {
          if (!repo) {
            return;
          }
          const details = await loadCommitDetails(this.cli, repo.rootPath, [msg.hash], new Set());
          this.post({
            type: 'pushCommitFilesLoaded',
            hash: msg.hash,
            files: details?.files ?? [],
          });
          break;
        }
        case 'executePush': {
          if (!repo) {
            return;
          }
          const abortController = new AbortController();
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `正在推送 ${msg.localBranch}...`,
              cancellable: true,
            },
            (_progress, token) => {
              token.onCancellationRequested(() => abortController.abort());
              return this.ops.push(repo.rootPath, {
                remoteName: msg.remoteName,
                localBranch: msg.localBranch,
                remoteBranch: msg.remoteBranch,
                forceWithLease: msg.forceWithLease,
                pushTags: msg.pushTags,
                setUpstream: true,
                signal: abortController.signal,
              });
            }
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已推送到 ${msg.remoteName}/${msg.remoteBranch}。` });
          break;
        }
        case 'createBranch': {
          if (!repo) {
            return;
          }
          await this.ops.createBranch(
            repo.rootPath,
            {
              name: msg.name,
              baseRef: msg.baseRef,
              checkout: msg.checkout,
              fromRemote: msg.fromRemote,
              overwrite: msg.overwrite,
            },
            this.hooks.buildOpCallbacks(repo.rootPath)
          );
          if (msg.checkout) {
            await this.stateService.recordRecentBranch(repo.id, 'local', msg.name.trim());
          }
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已创建分支 ${msg.name.trim()}。` });
          break;
        }
        case 'deleteBranch': {
          if (!repo) {
            return;
          }
          const opCb = this.hooks.buildOpCallbacks(repo.rootPath);
          const delRes = await this.ops.deleteBranch(
            repo.rootPath,
            msg.branch.name,
            msg.branch.type,
            opCb
          );

          if (msg.branch.type === 'local' && msg.deleteRemoteBranch) {
            try {
              const remoteRes = await this.ops.deleteBranch(
                repo.rootPath,
                msg.deleteRemoteBranch,
                'remote',
                opCb
              );
              await this.hooks.onMutated();
              this.post({
                type: 'toast',
                level: 'info',
                message: remoteRes.alreadyDeletedOnRemote
                  ? `已删除本地分支 ${msg.branch.name}，并清理远端已不存在的 ${msg.deleteRemoteBranch} 引用。`
                  : `已删除本地分支 ${msg.branch.name} 及远程分支 ${msg.deleteRemoteBranch}。`,
              });
            } catch (remoteErr) {
              await this.hooks.onMutated();
              const errMsg = `已删除本地分支 ${msg.branch.name}，但删除远程分支 ${msg.deleteRemoteBranch} 失败：${getGitErrorMessage(remoteErr)}`;
              this.post({ type: 'toast', level: 'error', message: errMsg });
              vscode.window.showErrorMessage(`IDEA Git: ${errMsg}`);
            }
            break;
          }

          await this.hooks.onMutated();
          this.post({
            type: 'toast',
            level: 'info',
            message: delRes.alreadyDeletedOnRemote
              ? `远程分支 ${msg.branch.name} 在远端已不存在，已清理本地残留引用。`
              : `已删除分支 ${msg.branch.name}。`,
          });
          break;
        }
        case 'branchAction': {
          if (!repo) {
            return;
          }
          await this.handleBranchAction(repo.id, repo.rootPath, msg);
          break;
        }
        case 'openWorktree': {
          await this.openWorktreeInNewWindow(msg.path);
          break;
        }
        case 'loadWorktrees': {
          if (!repo) {
            return;
          }
          await this.pushEnrichedWorktrees(repo.rootPath);
          break;
        }
        case 'worktreeAction': {
          if (!repo) {
            return;
          }
          if (msg.action === 'openNewWindow' && msg.worktree) {
            await this.openWorktreeInNewWindow(msg.worktree.path);
          } else if (msg.action === 'prune') {
            await this.ops.pruneWorktrees(repo.rootPath);
            await this.hooks.onMutated();
            await this.pushEnrichedWorktrees(repo.rootPath);
            this.post({ type: 'toast', level: 'info', message: '已清理失效的工作树记录。' });
          } else if (msg.action === 'remove' && msg.worktree) {
            await this.promptRemoveWorktree(
              repo.rootPath,
              msg.worktree.path,
              msg.worktree.branch || path.basename(msg.worktree.path),
              msg.worktree.prunable
            );
          } else if (msg.action === 'create') {
            await this.promptCreateWorktree(repo.id, repo.rootPath);
          }
          break;
        }
        case 'createTag': {
          if (!repo) {
            return;
          }
          await this.ops.createTag(repo.rootPath, msg.hash, msg.name, msg.message);
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已创建标签 ${msg.name}。` });
          break;
        }
        case 'tagAction': {
          if (!repo) {
            return;
          }
          const opCb = this.hooks.buildOpCallbacks(repo.rootPath);
          if (msg.action === 'checkout') {
            await this.ops.checkoutRevision(repo.rootPath, msg.tag.name, opCb);
            await this.hooks.onMutated();
          } else if (msg.action === 'delete') {
            const confirm = await vscode.window.showWarningMessage(
              `确认删除标签 ${msg.tag.name} 吗？`,
              { modal: true },
              '仅删除本地',
              '同时删除远程'
            );
            if (confirm === '仅删除本地') {
              await this.ops.deleteTag(repo.rootPath, msg.tag.name);
              await this.hooks.onMutated();
            } else if (confirm === '同时删除远程') {
              await this.ops.deleteTag(repo.rootPath, msg.tag.name, 'origin');
              await this.hooks.onMutated();
            }
          } else if (msg.action === 'push') {
            await this.ops.pushTag(repo.rootPath, 'origin', msg.tag.name);
            this.post({ type: 'toast', level: 'info', message: `已推送标签 ${msg.tag.name}。` });
          } else if (msg.action === 'newBranchFrom') {
            const name = await vscode.window.showInputBox({
              title: `从标签 ${msg.tag.name} 新建分支`,
              prompt: '输入新分支名称',
              ignoreFocusOut: true,
            });
            if (name?.trim()) {
              await this.ops.createBranch(
                repo.rootPath,
                { name: name.trim(), baseRef: msg.tag.name, checkout: true },
                opCb
              );
              await this.hooks.onMutated();
            }
          }
          break;
        }
        case 'manageRemotes': {
          if (!repo) {
            return;
          }
          if (msg.action === 'add' && msg.name && msg.url) {
            await this.ops.addRemote(repo.rootPath, msg.name, msg.url);
          } else if (msg.action === 'edit' && msg.name && msg.url) {
            await this.ops.setRemoteUrl(repo.rootPath, msg.name, msg.url);
          } else if (msg.action === 'remove' && msg.name) {
            await this.ops.removeRemote(repo.rootPath, msg.name);
          }
          await this.hooks.onMutated();
          break;
        }
        case 'commitAction': {
          if (!repo) {
            return;
          }
          await this.handleCommitAction(repo.id, repo.rootPath, msg);
          break;
        }
        case 'resetBranch': {
          if (!repo) {
            return;
          }
          if (msg.mode === 'hard') {
            const confirm = await vscode.window.showWarningMessage(
              `硬重置 (Hard Reset) 到 ${msg.hash.slice(0, 7)} 会将工作区重置到目标提交（若存在未提交的已跟踪修改，将先自动安全备份至「储藏」）。确认继续吗？`,
              { modal: true },
              '确认硬重置'
            );
            if (confirm !== '确认硬重置') {
              return;
            }
          }
          const resetRes = await this.ops.resetBranch(repo.rootPath, msg.hash, msg.mode);
          await this.hooks.onMutated();
          this.post({
            type: 'toast',
            level: 'info',
            message: resetRes.safetyBackupHash
              ? `已重置 (${msg.mode}) 到 ${msg.hash.slice(0, 7)}（原本地修改已安全备份至「储藏」）。`
              : `已重置 (${msg.mode}) 到 ${msg.hash.slice(0, 7)}。`,
          });
          break;
        }
        case 'compareCommits': {
          if (!repo) {
            return;
          }
          this.post({ type: 'openCompareTab', baseBranch: msg.baseHash, targetBranch: msg.targetHash });
          break;
        }
        case 'compareBranches': {
          if (!repo) {
            return;
          }
          const snap = await this.repoManager.loadSnapshot(repo.id, [], []);
          const remoteNames = new Set(snap?.remotes.map((r) => r.name) ?? []);
          const payload = await this.ops.compareBranches(
            repo.id,
            repo.rootPath,
            msg.baseBranch,
            msg.targetBranch,
            {
              headHash: snap?.repo.headHash ?? '',
              remoteNames,
              locale: this.stateService.getLocale(),
              currentUserEmail: snap?.repo.currentUserEmail,
              currentUserName: snap?.repo.currentUserName,
            }
          );
          this.post({
            type: 'branchCompareLoaded',
            tabId: `compare:${msg.baseBranch}..${msg.targetBranch}`,
            payload,
          });
          break;
        }
        case 'loadInteractiveRebase': {
          if (!repo) {
            return;
          }
          const entries = await this.ops.loadInteractiveRebaseEntries(repo.rootPath, msg.baseHash);
          this.post({ type: 'interactiveRebaseLoaded', baseHash: msg.baseHash, entries });
          break;
        }
        case 'executeInteractiveRebase': {
          if (!repo) {
            return;
          }
          await this.ops.executeInteractiveRebase(
            repo.rootPath,
            msg.baseHash,
            msg.entries,
            this.hooks.buildOpCallbacks(repo.rootPath)
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: '交互式变基已完成。' });
          break;
        }
        case 'fileCommitAction': {
          if (!repo) {
            return;
          }
          if (msg.action === 'revertChanges') {
            await this.ops.revertFileChangesFromCommit(repo.rootPath, msg.hash, msg.path);
            this.post({ type: 'toast', level: 'info', message: `已还原 ${path.basename(msg.path)} 的提交更改到工作区。` });
          } else {
            await this.ops.cherryPickFileChangesFromCommit(repo.rootPath, msg.hash, msg.path);
            this.post({ type: 'toast', level: 'info', message: `已优选 ${path.basename(msg.path)} 的更改到工作区。` });
          }
          await this.hooks.onMutated();
          break;
        }
        case 'applyPatch': {
          await vscode.commands.executeCommand('ideaGit.applyPatch');
          break;
        }
        case 'diffHunkAction': {
          if (!repo || msg.source.kind !== 'working') {
            return;
          }
          await this.ops.applyWorkingHunkAction(
            repo.rootPath,
            msg.path,
            msg.hunk,
            msg.action,
            msg.source.staged
          );
          await this.hooks.onMutated();
          break;
        }
        case 'operationControl': {
          if (!repo) {
            return;
          }
          const snap = await this.repoManager.loadSnapshot(repo.id, [], []);
          const opState = snap?.repo.operationState;
          if (msg.action === 'resolveConflicts') {
            await this.mergeManager.openMergeForRepo(repo.id);
          } else if (opState && msg.action === 'continue') {
            const res = await this.ops.continueOperation(
              repo.rootPath,
              opState.kind,
              this.hooks.buildOpCallbacks(repo.rootPath)
            );
            if (res.outcome === 'completed') {
              const afterSnap = await this.repoManager.loadSnapshot(repo.id, [], []);
              let restoreRes = { restored: false, conflict: false, keptInStashCount: 0 };
              if (!afterSnap?.repo.operationState && this.hooks.restorePendingOpStashes) {
                restoreRes = await this.hooks.restorePendingOpStashes(
                  repo.id,
                  repo.rootPath,
                  'completed'
                );
              }
              await this.hooks.onMutated();
              const baseMsg = res.skippedEmpty
                ? `已自动跳过空提交并完成 ${opState.label}`
                : `已完成 ${opState.label}`;
              this.post({
                type: 'toast',
                level: restoreRes.conflict ? 'warning' : 'info',
                message: restoreRes.conflict
                  ? `${baseMsg}，恢复储藏的本地修改时发生冲突（原始修改仍保留在「储藏」中）。`
                  : restoreRes.restored
                    ? `${baseMsg}，并已自动恢复本地修改。`
                    : `${baseMsg}。`,
              });
            } else {
              await this.hooks.onMutated();
            }
          } else if (opState && msg.action === 'abort') {
            const abortBtn = `中止 ${opState.label}`;
            const confirm = await vscode.window.showWarningMessage(
              `确认中止正在进行的 ${opState.label} 吗？将回退到 ${opState.label} 开始前的状态并自动恢复之前储藏的本地修改（若中途有未暂存改动也会先安全备份到「储藏」）。`,
              { modal: true },
              abortBtn
            );
            if (confirm !== abortBtn) {
              return;
            }
            const abortRes = await this.ops.abortOperation(repo.rootPath, opState.kind);
            this.mergeManager.closeIfRepo(repo.id);
            const restoreRes = this.hooks.restorePendingOpStashes
              ? await this.hooks.restorePendingOpStashes(repo.id, repo.rootPath, 'aborted')
              : { restored: false, conflict: false, keptInStashCount: 0 };
            await this.hooks.onMutated();
            const keptTotal = restoreRes.keptInStashCount + (abortRes.safetyBackupHash ? 1 : 0);
            const parts = [`已中止 ${opState.label}`];
            if (restoreRes.restored) {
              parts.push('已无损恢复开始前的本地修改');
            }
            if (keptTotal > 0) {
              parts.push(`中途产生的 ${keptTotal} 份临时修改已安全保存在「储藏」中`);
            }
            this.post({ type: 'toast', level: 'info', message: `${parts.join('，')}。` });
          }
          break;
        }
      }
    } catch (err) {
      const text = getGitErrorMessage(err);
      if (isGitCommandCancelledError(err)) {
        this.post({ type: 'toast', level: 'warning', message: '已强制中止操作及相关 Git Hook。' });
      } else if (isMergeConflictError(err)) {
        this.post({ type: 'toast', level: 'warning', message: '检测到合并冲突，请在顶部横幅打开三栏合并编辑器解决。' });
      } else {
        this.post({ type: 'toast', level: 'error', message: text });
        vscode.window.showErrorMessage(`IDEA Git: ${text}`);
      }
      await this.hooks.onMutated();
    } finally {
      if (isTrackedAsyncOp) {
        this.post({ type: 'loading', busy: false });
      }
    }
  }

  private async handleBranchAction(
    repoId: string,
    repoRoot: string,
    msg: Extract<GitPanelToExtMessage, { type: 'branchAction' }>
  ): Promise<void> {
    const opCb = this.hooks.buildOpCallbacks(repoRoot);
    const { branch, action } = msg;

    switch (action) {
      case 'checkout': {
        const target = await this.ops.checkoutBranch(repoRoot, branch.name, branch.type, opCb);
        await this.stateService.recordRecentBranch(repoId, 'local', target);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已签出 ${target}。` });
        break;
      }
      case 'newBranchFrom': {
        const suggested = branch.type === 'remote' ? branch.name.replace(/^[^/]+\//, '') : '';
        const newName = await vscode.window.showInputBox({
          title: `从 ${branch.name} 新建分支`,
          prompt: '输入新分支名（创建后自动签出）',
          value: suggested,
          ignoreFocusOut: true,
        });
        if (!newName?.trim()) {
          return;
        }
        await this.ops.createBranch(
          repoRoot,
          { name: newName.trim(), baseRef: branch.name, checkout: true, fromRemote: branch.type === 'remote' },
          opCb
        );
        await this.stateService.recordRecentBranch(repoId, 'local', newName.trim());
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已创建并签出 ${newName.trim()}。` });
        break;
      }
      case 'checkoutAndRebase': {
        await this.ops.checkoutAndRebaseOntoCurrent(repoRoot, branch.name, branch.type, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已签出 ${branch.name} 并变基到当前分支。` });
        break;
      }
      case 'rebaseOnto': {
        await this.ops.rebaseOnto(repoRoot, branch.name, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已变基到 ${branch.name}。` });
        break;
      }
      case 'mergeIntoCurrent': {
        const current = await this.ops.getCurrentBranch(repoRoot);
        const confirm = await vscode.window.showWarningMessage(
          `确认将 ${branch.name} 合并到当前分支 ${current} 吗？`,
          { modal: true },
          '合并'
        );
        if (confirm !== '合并') {
          return;
        }
        await this.ops.mergeIntoCurrent(repoRoot, branch.name, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已将 ${branch.name} 合并到 ${current}。` });
        break;
      }
      case 'rename': {
        const nextName = await vscode.window.showInputBox({
          title: `重命名分支 ${branch.name}`,
          value: branch.name,
          ignoreFocusOut: true,
        });
        if (!nextName?.trim() || nextName.trim() === branch.name) {
          return;
        }
        await this.ops.renameBranch(repoRoot, branch.name, nextName.trim());
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已重命名为 ${nextName.trim()}。` });
        break;
      }
      case 'delete': {
        const confirm = await vscode.window.showWarningMessage(
          branch.type === 'remote'
            ? `确认删除远程分支 ${branch.name} 吗？此操作将推送到远程仓库。`
            : `确认删除本地分支 ${branch.name} 吗？`,
          { modal: true },
          '删除'
        );
        if (confirm !== '删除') {
          return;
        }
        const delRes = await this.ops.deleteBranch(repoRoot, branch.name, branch.type, opCb);
        await this.hooks.onMutated();
        this.post({
          type: 'toast',
          level: 'info',
          message: delRes.alreadyDeletedOnRemote
            ? `远程分支 ${branch.name} 在远端已不存在，已清理本地残留引用。`
            : `已删除分支 ${branch.name}。`,
        });
        break;
      }
      case 'push': {
        await this.openPushDialog();
        break;
      }
      case 'pull': {
        const strategy = await promptUpdateStrategy(branch.name, this.stateService);
        if (!strategy) {
          return;
        }
        const isRebase = strategy === 'rebase';
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: isRebase ? '正在变基拉取 (Pull --rebase)...' : '正在拉取并合并 (Pull)...',
          },
          () => this.ops.pull(repoRoot, isRebase, opCb)
        );
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: isRebase ? '变基拉取完成。' : '拉取合并完成。' });
        break;
      }
      case 'update': {
        if (branch.isCurrent) {
          const strategy = await promptUpdateStrategy(branch.name, this.stateService);
          if (!strategy) {
            return;
          }
          const isRebase = strategy === 'rebase';
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: isRebase ? '正在变基拉取 (Pull --rebase)...' : '正在拉取并合并 (Pull)...',
            },
            () => this.ops.pull(repoRoot, isRebase, opCb)
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: isRebase ? '变基拉取完成。' : '拉取合并完成。' });
          break;
        }

        if (branch.type === 'remote') {
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `正在提取远程分支 ${branch.name}...`,
            },
            () => this.ops.fetchRemoteBranch(repoRoot, branch.name)
          );
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已更新远程分支 ${branch.name}。` });
          break;
        }

        const result = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `正在更新分支 ${branch.name}（不切换当前分支）...`,
          },
          () => this.ops.updateBranchWithoutCheckout(repoRoot, branch.name)
        );
        await this.hooks.onMutated();

        if (result.status === 'updated') {
          const suffix = result.offlineFallback ? '（离线使用本地缓存）' : '';
          this.post({
            type: 'toast',
            level: 'info',
            message: `已更新分支 ${branch.name} (${result.fromHash?.slice(0, 7)} → ${result.toHash?.slice(0, 7)})${suffix}。`,
          });
        } else if (result.status === 'up-to-date') {
          const suffix = result.offlineFallback ? '（当前离线，基于本地缓存）' : '';
          this.post({
            type: 'toast',
            level: 'info',
            message: `分支 ${branch.name} 已是最新 (${result.remoteName}/${result.remoteBranch})${suffix}。`,
          });
        } else if (result.status === 'ahead') {
          this.post({
            type: 'toast',
            level: 'info',
            message: `分支 ${branch.name} 领先于 ${result.remoteName}/${result.remoteBranch}，无需更新。`,
          });
        } else if (result.status === 'no-upstream') {
          this.post({
            type: 'toast',
            level: 'warning',
            message: `分支 ${branch.name} 未关联远程跟踪分支，无法直接更新。`,
          });
        } else {
          const msgText = `分支 ${branch.name} 与 ${result.remoteName}/${result.remoteBranch} 已分叉，无法在不切换分支的情况下快进更新。`;
          this.post({ type: 'toast', level: 'warning', message: msgText });
          const actionChoice = await vscode.window.showWarningMessage(msgText, '签出并更新...');
          if (actionChoice === '签出并更新...') {
            await this.ops.checkoutBranch(repoRoot, branch.name, 'local', opCb);
            await this.stateService.recordRecentBranch(repoId, 'local', branch.name);
            const strategy = await promptUpdateStrategy(branch.name, this.stateService);
            if (strategy) {
              const isRebase = strategy === 'rebase';
              await vscode.window.withProgress(
                {
                  location: vscode.ProgressLocation.Notification,
                  title: isRebase ? '正在变基拉取 (Pull --rebase)...' : '正在拉取并合并 (Pull)...',
                },
                () => this.ops.pull(repoRoot, isRebase, opCb)
              );
              this.post({
                type: 'toast',
                level: 'info',
                message: `已签出并更新 ${branch.name}。`,
              });
            }
            await this.hooks.onMutated();
          }
        }
        break;
      }
      case 'fetch': {
        await this.ops.fetchAll(repoRoot);
        await this.hooks.onMutated();
        break;
      }
      case 'toggleFavorite': {
        await this.stateService.toggleFavorite(repoId, branch.type, branch.name);
        await this.hooks.onMutated();
        break;
      }
      case 'compareWithCurrent': {
        const current = (await this.ops.getCurrentBranch(repoRoot)) || 'HEAD';
        this.post({ type: 'openCompareTab', baseBranch: current, targetBranch: branch.name });
        break;
      }
      case 'showDiffWithWorking': {
        const files = await loadRefRangeFiles(this.cli, repoRoot, branch.name, 'HEAD');
        if (files.length === 0) {
          this.post({ type: 'toast', level: 'info', message: `工作区与 ${branch.name} 没有差异。` });
          return;
        }
        await this.diffManager.openDiff({
          source: { kind: 'working', repoId, staged: false, againstRef: branch.name },
          files,
          activeIndex: 0,
          title: `与 ${branch.name} 的工作树差异`,
        });
        break;
      }
      case 'openWorktree': {
        if (!branch.worktreePath) {
          this.post({ type: 'toast', level: 'warning', message: `分支 ${branch.name} 当前未关联其他 Worktree。` });
          return;
        }
        await this.openWorktreeInNewWindow(branch.worktreePath);
        break;
      }
      case 'createWorktree': {
        await this.promptCreateWorktree(repoId, repoRoot, branch);
        break;
      }
      case 'removeWorktree': {
        if (!branch.worktreePath) {
          return;
        }
        await this.promptRemoveWorktree(
          repoRoot,
          branch.worktreePath,
          branch.name,
          branch.worktreePrunable
        );
        break;
      }
    }
  }

  private async pushEnrichedWorktrees(repoRoot: string): Promise<void> {
    const worktrees = await loadEnrichedWorktrees(this.cli, repoRoot, this.stateService.getLocale());
    this.post({ type: 'worktreesLoaded', worktrees });
  }

  private async openWorktreeInNewWindow(worktreePath: string): Promise<void> {
    const resolved = path.resolve(worktreePath);
    try {
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        throw new Error('not a directory');
      }
    } catch {
      const choice = await vscode.window.showWarningMessage(
        `Worktree 目录不存在：${resolved}。是否清理已失效的 Worktree 记录 (git worktree prune)？`,
        '清理失效 Worktree'
      );
      if (choice === '清理失效 Worktree') {
        const repo = this.repoManager.getActiveRepo();
        if (repo) {
          await this.ops.pruneWorktrees(repo.rootPath);
          await this.hooks.onMutated();
          await this.pushEnrichedWorktrees(repo.rootPath);
          this.post({ type: 'toast', level: 'info', message: '已清理失效的工作树记录。' });
        }
      }
      return;
    }

    if (this.hooks.openWorktreeFolder) {
      await this.hooks.openWorktreeFolder(resolved);
      return;
    }

    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(resolved), {
      forceNewWindow: true,
    });
  }

  private async promptCreateWorktree(
    repoId: string,
    repoRoot: string,
    preselectedBranch?: BranchInfo
  ): Promise<void> {
    let branchName = preselectedBranch?.name ?? '';
    let branchType: 'local' | 'remote' = preselectedBranch?.type ?? 'local';
    let createNewBranch: string | undefined;

    if (!preselectedBranch) {
      const snap = await this.repoManager.loadSnapshot(
        repoId,
        this.stateService.getFavorites(repoId),
        this.stateService.getRecentBranches(repoId)
      );
      if (!snap) {
        return;
      }

      const items: Array<vscode.QuickPickItem & { mode: 'new' | 'branch'; branch?: BranchInfo }> = [
        {
          label: '$(add) 基于当前 HEAD 新建分支并创建 Worktree...',
          description: snap.repo.headBranch,
          mode: 'new',
        },
        ...snap.branches
          .filter((b) => !(b.type === 'local' && (b.isCurrent || b.worktreePath)))
          .map((b) => ({
            label: `${b.type === 'remote' ? '$(cloud)' : '$(git-branch)'} ${b.name}`,
            description: b.type === 'remote' ? '远程分支' : '本地分支',
            mode: 'branch' as const,
            branch: b,
          })),
      ];

      const picked = await vscode.window.showQuickPick(items, {
        title: '新建 Worktree — 选择目标分支',
        placeHolder: '选择已有分支，或新建分支创建工作树...',
      });
      if (!picked) {
        return;
      }

      if (picked.mode === 'new') {
        const newName = await vscode.window.showInputBox({
          title: '新建 Worktree — 新分支名称',
          prompt: `将基于 ${snap.repo.headBranch} 创建新分支`,
          ignoreFocusOut: true,
          validateInput: (v) => (!v.trim() ? '分支名不能为空' : undefined),
        });
        if (!newName?.trim()) {
          return;
        }
        createNewBranch = newName.trim();
        branchName = snap.repo.headBranch || 'HEAD';
        branchType = 'local';
      } else if (picked.branch) {
        branchName = picked.branch.name;
        branchType = picked.branch.type;
      }
    }

    const defaultDir = suggestWorktreePath(repoRoot, createNewBranch || branchName);
    const targetPath = await vscode.window.showInputBox({
      title: `创建 Worktree (${createNewBranch || branchName})`,
      prompt: '输入新 Worktree 目录路径（创建完成后将在新 VS Code 窗口中打开）',
      value: defaultDir,
      ignoreFocusOut: true,
      validateInput: (v) => (!v.trim() ? '目录路径不能为空' : undefined),
    });
    if (!targetPath?.trim()) {
      return;
    }

    const createdPath = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `正在创建 Worktree (${createNewBranch || branchName})...`,
      },
      () =>
        this.ops.createWorktree(repoRoot, {
          targetPath: targetPath.trim(),
          branchName,
          branchType,
          createNewBranch,
        })
    );

    await this.hooks.onMutated();
    await this.pushEnrichedWorktrees(repoRoot);
    this.post({ type: 'toast', level: 'info', message: `已创建 Worktree：${createdPath}` });
    await this.openWorktreeInNewWindow(createdPath);
  }

  private async promptRemoveWorktree(
    repoRoot: string,
    worktreePath: string,
    label: string,
    prunable?: boolean
  ): Promise<void> {
    if (prunable) {
      await this.ops.pruneWorktrees(repoRoot);
      await this.hooks.onMutated();
      await this.pushEnrichedWorktrees(repoRoot);
      this.post({ type: 'toast', level: 'info', message: `已清理失效工作树 ${label}。` });
      return;
    }

    const confirm = await vscode.window.showWarningMessage(
      `确认移除工作树 "${label}" (${worktreePath}) 吗？\n\n若工作树中存在未提交更改，Git 将拒绝移除以防止代码丢失。`,
      { modal: true },
      '移除工作树'
    );
    if (confirm !== '移除工作树') {
      return;
    }

    try {
      await this.ops.removeWorktree(repoRoot, worktreePath, false);
      await this.hooks.onMutated();
      await this.pushEnrichedWorktrees(repoRoot);
      this.post({ type: 'toast', level: 'info', message: `已移除工作树 ${label}。` });
    } catch (err) {
      const msg = getGitErrorMessage(err);
      const choice = await vscode.window.showWarningMessage(
        `无法安全移除工作树 "${label}"：${msg}`,
        '在新窗口打开检查',
        '强制移除 (丢弃未提交更改)'
      );
      if (choice === '在新窗口打开检查') {
        await this.openWorktreeInNewWindow(worktreePath);
      } else if (choice === '强制移除 (丢弃未提交更改)') {
        await this.ops.removeWorktree(repoRoot, worktreePath, true);
        await this.hooks.onMutated();
        await this.pushEnrichedWorktrees(repoRoot);
        this.post({ type: 'toast', level: 'info', message: `已强制移除工作树 ${label}。` });
      }
    }
  }

  private async handleCommitAction(
    repoId: string,
    repoRoot: string,
    msg: Extract<GitPanelToExtMessage, { type: 'commitAction' }>
  ): Promise<void> {
    if (msg.hashes.length === 0) {
      return;
    }
    const opCb = this.hooks.buildOpCallbacks(repoRoot);
    const primary = msg.hashes[0];

    switch (msg.action) {
      case 'cherryPick':
        await this.ops.cherryPick(repoRoot, msg.hashes, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已优选 ${msg.hashes.length} 个提交。` });
        break;
      case 'checkoutRevision':
        await this.ops.checkoutRevision(repoRoot, primary, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已签出修订 ${primary.slice(0, 7)} (游离 HEAD)。` });
        break;
      case 'revert':
        await this.ops.revertCommits(repoRoot, msg.hashes, opCb);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: `已还原 ${msg.hashes.length} 个提交。` });
        break;
      case 'undoCommit': {
        const confirm = await vscode.window.showWarningMessage(
          '确认撤销最近一次提交吗？更改将保留在本地暂存区中。',
          { modal: true },
          '撤销提交'
        );
        if (confirm !== '撤销提交') {
          return;
        }
        const prevMsg = await this.ops.undoLastCommit(repoRoot);
        this.hooks.onUndoCommitPrefill(prevMsg);
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: '已撤销提交，更改已回到提交面板。' });
        break;
      }
      case 'dropCommit': {
        const shortHash = primary.slice(0, 7);
        const choice = await vscode.window.showWarningMessage(
          `确认从历史中丢弃提交 ${shortHash} (Drop Commit) 吗？\n\n•「移除提交并保留更改」：从提交历史中移除，但将该提交的改动还原到工作区。\n•「彻底丢弃提交」：从历史中完全移除该提交（当前未提交的本地更改会自动暂存保护）。`,
          { modal: true },
          '移除提交并保留更改',
          '彻底丢弃提交'
        );
        if (!choice) {
          return;
        }
        const keepChanges = choice === '移除提交并保留更改';
        const res = await this.ops.dropCommit(repoRoot, primary, { keepChanges }, opCb);
        await this.hooks.onMutated();
        this.post({
          type: 'toast',
          level: res.patchSavedToStash ? 'warning' : 'info',
          message: keepChanges
            ? res.patchSavedToStash
              ? `已移除提交 ${shortHash}，部分改动应用时存在冲突，请检查工作区。`
              : `已移除提交 ${shortHash}，更改已保留在工作区。`
            : `已从历史中丢弃提交 ${shortHash}。`,
        });
        break;
      }
      case 'editMessage': {
        const curMsg = await this.cli.exec(['log', '-n', '1', '--format=%B', primary], {
          cwd: repoRoot,
          silent: true,
        });
        const edited = await vscode.window.showInputBox({
          title: '编辑提交消息 (Amend)',
          value: curMsg.stdout.trim(),
          ignoreFocusOut: true,
        });
        if (!edited?.trim()) {
          return;
        }
        await this.ops.amendCommitMessage(repoRoot, edited.trim());
        await this.hooks.onMutated();
        this.post({ type: 'toast', level: 'info', message: '已更新提交消息。' });
        break;
      }
      case 'createPatch': {
        const patch = await this.ops.createPatchFromCommit(repoRoot, primary);
        const targetUri = await vscode.window.showSaveDialog({
          defaultUri: vscode.Uri.file(path.join(repoRoot, `${primary.slice(0, 7)}.patch`)),
          filters: { 'Patch Files': ['patch', 'diff'] },
        });
        if (targetUri) {
          await fs.writeFile(targetUri.fsPath, patch, 'utf8');
          this.post({ type: 'toast', level: 'info', message: `已保存补丁到 ${path.basename(targetUri.fsPath)}` });
        }
        break;
      }
      case 'compareWithLocal': {
        const files = await loadRefRangeFiles(this.cli, repoRoot, primary, 'HEAD');
        if (files.length === 0) {
          this.post({ type: 'toast', level: 'info', message: '本地与所选提交没有差异。' });
          return;
        }
        await this.diffManager.openDiff({
          source: { kind: 'working', repoId, staged: false, againstRef: primary },
          files,
          activeIndex: 0,
          title: `本地与 ${primary.slice(0, 7)} 比较`,
        });
        break;
      }
    }
  }

  refreshEditorTheme(css: string): void {
    if (this.view && this.isReady) {
      this.post({ type: 'editorThemeUpdated', css });
    }
  }

  dispose(): void {
    this.consoleUnsub?.();
  }
}
