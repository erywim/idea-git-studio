import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli, isGitCommandCancelledError, isMergeConflictError } from '../git/cli';
import { loadFileDiff } from '../git/details';
import { GitOperations, type OperationCallbacks } from '../git/operations';
import { RepoManager } from '../git/repoManager';
import { loadShelves, loadStashes, loadStashFiles, loadWorkingTreeStatus } from '../git/status';
import type {
  ChangedFile,
  CommitPanelToExtMessage,
  ExtToCommitPanelMessage,
  WorkingStatusPayload,
} from '../protocol/messages';
import { WorkspaceStateService } from '../services/workspaceState';
import { DiffPanelManager } from './diffPanelManager';
import { buildWebviewHtml } from './html';
import { MergePanelManager } from './mergePanelManager';
import { openNativeVscodeDiff } from './revisionContentProvider';

export interface CommitViewHostHooks {
  onMutated: () => Promise<void>;
  onBecomeVisible?: () => void;
  buildOpCallbacks: (repoRoot: string) => OperationCallbacks;
  restorePendingOpStashes?: (
    repoId: string,
    repoRoot: string,
    mode: 'completed' | 'aborted'
  ) => Promise<{ restored: boolean; conflict: boolean; keptInStashCount: number }>;
}

export class CommitViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = 'ideaGit.commitView';

  private view: vscode.WebviewView | undefined;
  private isReady = false;
  private pendingPrefill: string | undefined;
  private pendingOpenConflicts = false;
  private lastAutoOpenAt = 0;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly diffManager: DiffPanelManager,
    private readonly mergeManager: MergePanelManager,
    private readonly hooks: CommitViewHostHooks
  ) {}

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
      'commitPanel',
      '提交'
    );

    webviewView.webview.onDidReceiveMessage((msg: CommitPanelToExtMessage) => {
      void this.handleMessage(msg);
    });

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        this.notifyVisible();
      }
    });

    webviewView.onDidDispose(() => {
      this.view = undefined;
      this.isReady = false;
    });

    if (webviewView.visible) {
      this.notifyVisible();
    }
  }

  private notifyVisible(): void {
    const now = Date.now();
    if (now - this.lastAutoOpenAt < 250) {
      return;
    }
    this.lastAutoOpenAt = now;
    const autoOpen = vscode.workspace
      .getConfiguration('ideaGit')
      .get<boolean>('autoOpenGitPanel', true);
    if (autoOpen) {
      this.hooks.onBecomeVisible?.();
    }
  }

  async reveal(): Promise<void> {
    await vscode.commands.executeCommand('ideaGit.commitView.focus');
  }

  async toggle(): Promise<void> {
    if (this.view?.visible) {
      await vscode.commands.executeCommand('workbench.action.closeSidebar');
      return;
    }
    await vscode.commands.executeCommand('ideaGit.commitView.focus');
  }

  focusIfVisible(): void {
    if (this.view?.visible) {
      this.view.show(false);
    }
  }

  prefillCommitMessage(message: string): void {
    if (this.isReady && this.view) {
      this.post({ type: 'prefillCommitMessage', message });
    } else {
      this.pendingPrefill = message;
    }
  }

  async openConflictsModal(): Promise<void> {
    if (this.isReady && this.view) {
      await this.refreshAll();
      this.post({ type: 'openConflictsModal' });
    } else {
      this.pendingOpenConflicts = true;
    }
  }

  async refreshAll(): Promise<void> {
    await this.updateBadgeOnly();
    if (!this.isReady || !this.view) {
      return;
    }
    const payload = await this.buildInitOrUpdateData();
    if (!payload) {
      return;
    }
    this.post({
      type: 'statusUpdated',
      status: payload.status,
      stashes: payload.stashes,
      shelves: payload.shelves,
    });
  }

  async updateBadgeOnly(): Promise<void> {
    const repo = this.repoManager.getActiveRepo();
    if (!repo || !this.view) {
      return;
    }
    const status = await loadWorkingTreeStatus(this.cli, repo.rootPath);
    const uniquePaths = new Set([
      ...status.stagedFiles.map((f) => f.path),
      ...status.unstagedFiles.map((f) => f.path),
      ...status.untrackedFiles.map((f) => f.path),
      ...status.conflictedFiles.map((f) => f.path),
    ]);
    const count = uniquePaths.size;
    this.view.badge =
      count > 0
        ? { value: count, tooltip: `${count} 个更改的文件` }
        : undefined;
  }

  private post(msg: ExtToCommitPanelMessage): void {
    void this.view?.webview.postMessage(msg);
  }

  private async buildInitOrUpdateData(): Promise<{
    repos: Awaited<ReturnType<RepoManager['loadAllRepoInfos']>>;
    activeRepoId: string;
    status: WorkingStatusPayload;
    stashes: Awaited<ReturnType<typeof loadStashes>>;
    shelves: Awaited<ReturnType<typeof loadShelves>>;
  } | null> {
    const repo = this.repoManager.getActiveRepo();
    const repos = await this.repoManager.loadAllRepoInfos((id) => ({
      favorites: this.stateService.getFavorites(id),
      recent: this.stateService.getRecentBranches(id),
    }));
    if (!repo) {
      return null;
    }

    const locale = this.stateService.getLocale();
    const [snap, rawStatus, stashes, shelves, lastMsgRes, recentMsgsRes] = await Promise.all([
      this.repoManager.loadSnapshot(repo.id, [], []),
      loadWorkingTreeStatus(this.cli, repo.rootPath),
      loadStashes(this.cli, repo.rootPath, locale),
      loadShelves(this.cli, repo.rootPath, locale),
      this.cli.exec(['log', '-n', '1', '--format=%B', 'HEAD'], {
        cwd: repo.rootPath,
        silent: true,
        allowNonZero: true,
      }),
      this.cli.exec(['log', '-n', '15', '--format=%s'], {
        cwd: repo.rootPath,
        silent: true,
        allowNonZero: true,
      }),
    ]);

    if (!snap) {
      return null;
    }

    const clMap = this.stateService.getFileChangelistMap(repo.id);
    const changelists = this.stateService.getChangelists(repo.id);
    const activeClId = changelists.find((c) => c.isActive)?.id ?? 'default';
    const validClIds = new Set(changelists.map((c) => c.id));

    const tagCl = (files: ChangedFile[]): ChangedFile[] =>
      files.map((f) => ({
        ...f,
        changelistId: clMap[f.path] && validClIds.has(clMap[f.path]) ? clMap[f.path] : activeClId,
      }));

    const storedHistory = this.stateService.getCommitHistory(repo.id);
    const gitHistory = recentMsgsRes.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedHistory = [...new Set([...storedHistory, ...gitHistory])].slice(0, 30);

    const status: WorkingStatusPayload = {
      repo: snap.repo,
      mode: this.stateService.getCommitMode(repo.id),
      stagedFiles: tagCl(rawStatus.stagedFiles),
      unstagedFiles: tagCl(rawStatus.unstagedFiles),
      untrackedFiles: rawStatus.untrackedFiles,
      conflictedFiles: rawStatus.conflictedFiles,
      changelists,
      lastCommitMessage: lastMsgRes.exitCode === 0 ? lastMsgRes.stdout.trim() : '',
      commitHistory: mergedHistory,
      outgoingCount: snap.repo.ahead,
    };

    return { repos, activeRepoId: repo.id, status, stashes, shelves };
  }

  private async handleMessage(msg: CommitPanelToExtMessage): Promise<void> {
    const repo = this.repoManager.getActiveRepo();
    const isTrackedAsyncOp =
      msg.type === 'refresh' ||
      msg.type === 'pull' ||
      msg.type === 'push' ||
      msg.type === 'commit' ||
      msg.type === 'rollbackFiles' ||
      msg.type === 'deleteUntracked' ||
      msg.type === 'stashCreate' ||
      msg.type === 'stashAction' ||
      msg.type === 'shelfCreate' ||
      msg.type === 'shelfAction' ||
      msg.type === 'shelfImportPatch' ||
      msg.type === 'operationControl' ||
      msg.type === 'resolveConflictSide';

    if (isTrackedAsyncOp) {
      this.post({ type: 'loading', busy: true });
    }

    try {
      switch (msg.type) {
        case 'ready': {
          this.isReady = true;
          const data = await this.buildInitOrUpdateData();
          if (data) {
            this.post({
              type: 'init',
              repos: data.repos,
              activeRepoId: data.activeRepoId,
              status: data.status,
              stashes: data.stashes,
              shelves: data.shelves,
              preferences: this.stateService.getPreferences(),
            });
            await this.updateBadgeOnly();
          }
          if (this.pendingPrefill) {
            this.post({ type: 'prefillCommitMessage', message: this.pendingPrefill });
            this.pendingPrefill = undefined;
          }
          if (this.pendingOpenConflicts) {
            this.post({ type: 'openConflictsModal' });
            this.pendingOpenConflicts = false;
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
          await this.refreshAll();
          break;
        }
        case 'pull': {
          await vscode.commands.executeCommand('ideaGit.pull');
          break;
        }
        case 'push': {
          await vscode.commands.executeCommand('ideaGit.push');
          break;
        }
        case 'setViewMode': {
          if (!repo) {
            return;
          }
          await this.stateService.setCommitMode(repo.id, msg.mode);
          await this.refreshAll();
          break;
        }
        case 'stageFiles': {
          if (!repo) {
            return;
          }
          await this.ops.stageFiles(repo.rootPath, msg.paths);
          await this.hooks.onMutated();
          break;
        }
        case 'unstageFiles': {
          if (!repo) {
            return;
          }
          await this.ops.unstageFiles(repo.rootPath, msg.paths);
          await this.hooks.onMutated();
          break;
        }
        case 'rollbackFiles': {
          if (!repo || msg.paths.length === 0) {
            return;
          }
          if (!msg.skipConfirm) {
            const confirm = await vscode.window.showWarningMessage(
              `确认撤销 ${msg.paths.length} 个文件的本地更改吗？此操作无法恢复。`,
              { modal: true },
              '撤销更改'
            );
            if (confirm !== '撤销更改') {
              return;
            }
          }
          await this.ops.rollbackFiles(repo.rootPath, msg.paths, {
            deleteAdded: msg.deleteAdded,
          });
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已回滚 ${msg.paths.length} 个文件的更改。` });
          break;
        }
        case 'deleteUntracked': {
          if (!repo || msg.paths.length === 0) {
            return;
          }
          const confirm = await vscode.window.showWarningMessage(
            `确认删除 ${msg.paths.length} 个未跟踪文件吗？`,
            { modal: true },
            '删除'
          );
          if (confirm !== '删除') {
            return;
          }
          await this.ops.rollbackFiles(repo.rootPath, msg.paths);
          await this.hooks.onMutated();
          break;
        }
        case 'commit': {
          if (!repo) {
            return;
          }
          const abortController = new AbortController();
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: msg.amend ? '正在修订提交 (Commit --amend)...' : '正在提交 (Commit)...',
              cancellable: true,
            },
            (_progress, token) => {
              token.onCancellationRequested(() => abortController.abort());
              return this.ops.commit(repo.rootPath, {
                message: msg.message,
                paths: msg.paths,
                amend: msg.amend,
                signOff: msg.signOff,
                useStaging: msg.useStaging,
                signal: abortController.signal,
              });
            }
          );
          await this.stateService.pushCommitHistory(repo.id, msg.message);
          await this.hooks.onMutated();
          if (msg.andPush) {
            this.post({ type: 'toast', level: 'info', message: '提交成功，正在打开推送确认面板...' });
            await vscode.commands.executeCommand('ideaGit.push');
          } else {
            this.post({
              type: 'toast',
              level: 'info',
              message: '提交成功。',
            });
          }
          break;
        }
        case 'openDiff': {
          if (!repo) {
            return;
          }
          await this.diffManager.openDiff({
            source: { kind: 'working', repoId: repo.id, staged: msg.staged },
            files: msg.files,
            activeIndex: msg.activeIndex,
            title: msg.staged ? '暂存区差异' : '本地更改差异',
            preserveFocus: msg.preserveFocus,
          });
          break;
        }
        case 'openNativeDiff': {
          if (!repo) {
            return;
          }
          await openNativeVscodeDiff(
            this.cli,
            repo.rootPath,
            'HEAD',
            msg.staged ? ':0' : undefined,
            msg.file.path,
            msg.file.oldPath,
            `${path.basename(msg.file.path)} (HEAD ↔ ${msg.staged ? '暂存区' : '工作区'})`,
            !msg.staged
          );
          break;
        }
        case 'loadEmbeddedDiff': {
          if (!repo) {
            return;
          }
          const diff = await loadFileDiff(
            this.cli,
            repo.rootPath,
            { kind: 'working', repoId: repo.id, staged: msg.staged },
            msg.file,
            msg.whitespaceMode
          );
          this.post({ type: 'embeddedDiffLoaded', diff });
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
        case 'openMergeEditor': {
          if (!repo) {
            return;
          }
          await this.mergeManager.openMergeForRepo(repo.id, msg.path);
          break;
        }
        case 'resolveConflictSide': {
          if (!repo || msg.paths.length === 0) {
            return;
          }
          await this.ops.resolveConflictSide(repo.rootPath, msg.paths, msg.side);
          await this.hooks.onMutated();
          this.post({
            type: 'toast',
            level: 'info',
            message:
              msg.side === 'ours'
                ? `已接受本地更改 (Yours) 并标记 ${msg.paths.length} 个文件为已解决。`
                : `已接受传入更改 (Theirs) 并标记 ${msg.paths.length} 个文件为已解决。`,
          });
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
        /* Changelists */
        case 'createChangelist': {
          if (!repo) {
            return;
          }
          const lists = this.stateService.getChangelists(repo.id);
          const id = `cl-${Date.now()}`;
          lists.push({ id, name: msg.name.trim(), comment: msg.comment, isDefault: false, isActive: false });
          await this.stateService.saveChangelists(repo.id, lists);
          await this.refreshAll();
          break;
        }
        case 'renameChangelist': {
          if (!repo) {
            return;
          }
          const lists = this.stateService
            .getChangelists(repo.id)
            .map((c) => (c.id === msg.id ? { ...c, name: msg.name.trim(), comment: msg.comment } : c));
          await this.stateService.saveChangelists(repo.id, lists);
          await this.refreshAll();
          break;
        }
        case 'deleteChangelist': {
          if (!repo) {
            return;
          }
          const lists = this.stateService
            .getChangelists(repo.id)
            .filter((c) => c.isDefault || c.id !== msg.id);
          if (!lists.some((c) => c.isActive) && lists[0]) {
            lists[0].isActive = true;
          }
          await this.stateService.saveChangelists(repo.id, lists);
          await this.refreshAll();
          break;
        }
        case 'setActiveChangelist': {
          if (!repo) {
            return;
          }
          const lists = this.stateService
            .getChangelists(repo.id)
            .map((c) => ({ ...c, isActive: c.id === msg.id }));
          await this.stateService.saveChangelists(repo.id, lists);
          await this.refreshAll();
          break;
        }
        case 'moveFilesToChangelist': {
          if (!repo) {
            return;
          }
          await this.stateService.setFileChangelist(repo.id, msg.paths, msg.changelistId);
          await this.refreshAll();
          break;
        }
        /* Stash */
        case 'stashCreate': {
          if (!repo) {
            return;
          }
          await this.ops.createStash(repo.rootPath, {
            message: msg.message,
            includeUntracked: msg.includeUntracked,
            keepIndex: msg.keepIndex,
            paths: msg.paths,
          });
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: '已储藏当前更改。' });
          break;
        }
        case 'stashLoadFiles': {
          if (!repo) {
            return;
          }
          const files = await loadStashFiles(this.cli, repo.rootPath, msg.index);
          this.post({ type: 'stashFilesLoaded', index: msg.index, files });
          break;
        }
        case 'stashAction': {
          if (!repo) {
            return;
          }
          if (msg.action === 'apply') {
            await this.ops.applyStash(
              repo.rootPath,
              msg.index,
              false,
              this.hooks.buildOpCallbacks(repo.rootPath)
            );
          } else if (msg.action === 'pop') {
            await this.ops.applyStash(
              repo.rootPath,
              msg.index,
              true,
              this.hooks.buildOpCallbacks(repo.rootPath)
            );
          } else if (msg.action === 'drop') {
            const confirm = await vscode.window.showWarningMessage(
              `确认删除 stash@{${msg.index}} 吗？`,
              { modal: true },
              '删除'
            );
            if (confirm !== '删除') {
              return;
            }
            await this.ops.dropStash(repo.rootPath, msg.index);
          } else if (msg.action === 'createBranch') {
            const name =
              msg.branchName ||
              (await vscode.window.showInputBox({
                title: `从 stash@{${msg.index}} 创建分支`,
                prompt: '输入新分支名称',
                ignoreFocusOut: true,
              }));
            if (name?.trim()) {
              await this.ops.createBranchFromStash(repo.rootPath, msg.index, name.trim());
            }
          }
          await this.hooks.onMutated();
          break;
        }
        case 'openStashDiff': {
          if (!repo) {
            return;
          }
          await this.diffManager.openDiff({
            source: { kind: 'stash', repoId: repo.id, stashIndex: msg.stashIndex },
            files: msg.files,
            activeIndex: msg.activeIndex,
            title: `储藏 stash@{${msg.stashIndex}}`,
          });
          break;
        }
        /* Shelf */
        case 'shelfCreate': {
          if (!repo) {
            return;
          }
          await this.ops.shelveChanges(repo.rootPath, msg.name, msg.paths);
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: '已搁置所选更改到 .idea/shelf。' });
          break;
        }
        case 'shelfImportPatch': {
          if (!repo) {
            return;
          }
          const picked = await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: { 'Patch Files': ['patch', 'diff'] },
            openLabel: '导入到搁置 (Shelf)',
          });
          if (!picked?.[0]) {
            return;
          }
          const patchText = await fs.readFile(picked[0].fsPath, 'utf8');
          const defaultName = path.basename(picked[0].fsPath).replace(/\.(patch|diff)$/i, '');
          await this.ops.importPatchToShelf(repo.rootPath, defaultName, patchText);
          await this.hooks.onMutated();
          this.post({ type: 'toast', level: 'info', message: `已导入补丁 "${defaultName}" 到搁置。` });
          break;
        }
        case 'shelfAction': {
          if (!repo) {
            return;
          }
          if (msg.action === 'unshelve') {
            await this.ops.unshelveChanges(
              repo.rootPath,
              msg.id,
              Boolean(msg.removeAfter),
              this.hooks.buildOpCallbacks(repo.rootPath)
            );
            this.post({ type: 'toast', level: 'info', message: '已取消搁置并恢复更改到工作区。' });
            await this.hooks.onMutated();
          } else if (msg.action === 'copyPatch') {
            const data = await this.ops.getShelfPatch(repo.rootPath, msg.id);
            if (data?.patch) {
              await vscode.env.clipboard.writeText(data.patch);
              this.post({ type: 'toast', level: 'info', message: `已将 "${data.name}" 的补丁复制到剪贴板。` });
            }
          } else if (msg.action === 'exportPatch') {
            const data = await this.ops.getShelfPatch(repo.rootPath, msg.id);
            if (data?.patch) {
              const safeName = data.name.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]+/g, '_') || 'shelf';
              const uri = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.file(path.join(repo.rootPath, `${safeName}.patch`)),
                filters: { 'Patch Files': ['patch', 'diff'] },
              });
              if (uri) {
                await fs.writeFile(uri.fsPath, data.patch, 'utf8');
                this.post({ type: 'toast', level: 'info', message: `已导出补丁到 ${uri.fsPath}` });
              }
            }
          } else {
            await this.ops.deleteShelf(repo.rootPath, msg.id);
            this.post({ type: 'toast', level: 'info', message: '已删除搁置项。' });
            await this.hooks.onMutated();
          }
          break;
        }
        case 'openShelfDiff': {
          if (!repo) {
            return;
          }
          await this.diffManager.openDiff({
            source: { kind: 'shelf', repoId: repo.id, shelfId: msg.shelfId },
            files: msg.files,
            activeIndex: msg.activeIndex,
            title: '搁置差异',
          });
          break;
        }
        case 'createPatchFromWorking': {
          if (!repo) {
            return;
          }
          const patch = await this.ops.createPatchFromWorking(repo.rootPath, msg.paths);
          if (!patch.trim()) {
            this.post({ type: 'toast', level: 'warning', message: '没有可生成补丁的更改内容。' });
            return;
          }
          if (msg.copyToClipboard) {
            await vscode.env.clipboard.writeText(patch);
            this.post({ type: 'toast', level: 'info', message: '已将所选更改复制为 Patch 到剪贴板。' });
            return;
          }
          const uri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(repo.rootPath, 'changes.patch')),
            filters: { 'Patch Files': ['patch', 'diff'] },
          });
          if (uri) {
            await fs.writeFile(uri.fsPath, patch, 'utf8');
            this.post({ type: 'toast', level: 'info', message: `已保存补丁到 ${path.basename(uri.fsPath)}` });
          }
          break;
        }
        case 'applyPatch': {
          await vscode.commands.executeCommand('ideaGit.applyPatch');
          break;
        }
        case 'updatePreferences': {
          await this.stateService.updatePreferences(msg.patch);
          break;
        }
      }
    } catch (err) {
      const text = getGitErrorMessage(err);
      if (isGitCommandCancelledError(err)) {
        this.post({
          type: 'toast',
          level: 'warning',
          message: '已强制中止操作及正在执行的 Git Hook。',
        });
      } else if (isMergeConflictError(err)) {
        this.post({
          type: 'toast',
          level: 'warning',
          message: '检测到新的合并冲突，请打开三栏合并编辑器解决。',
        });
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

  dispose(): void {}
}
