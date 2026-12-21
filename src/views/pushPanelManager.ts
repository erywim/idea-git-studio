import * as vscode from 'vscode';
import {
  getGitErrorMessage,
  GitCli,
  isGitCommandCancelledError,
  TerminalOutputBuffer,
} from '../git/cli';
import { loadCommitDetails } from '../git/details';
import { GitOperations } from '../git/operations';
import { RepoManager } from '../git/repoManager';
import type {
  ExtToPushPanelMessage,
  PushPanelToExtMessage,
  PushPreviewPayload,
} from '../protocol/messages';
import { WorkspaceStateService } from '../services/workspaceState';
import { DiffPanelManager } from './diffPanelManager';
import { buildWebviewHtml } from './html';

/**
 * Displays a bottom-right VS Code notification that automatically closes after `durationMs`,
 * even when `editor.accessibilitySupport` is enabled (where `showInformationMessage` stays pinned).
 */
function showAutoDismissNotification(message: string, durationMs = 3500): void {
  void vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: message,
      cancellable: false,
    },
    async (progress) => {
      progress.report({ increment: 100 });
      await new Promise<void>((resolve) => setTimeout(resolve, durationMs));
    }
  );
}

export class PushPanelManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private panelReady = false;
  private currentPreview: PushPreviewPayload | undefined;
  private pendingOverride: { remoteName?: string; remoteBranch?: string } | undefined;
  private activePushAbort: AbortController | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly diffManager: DiffPanelManager,
    private readonly onMutated: () => Promise<void>
  ) {}

  private abortActivePush(): boolean {
    if (!this.activePushAbort) {
      return false;
    }
    const controller = this.activePushAbort;
    this.activePushAbort = undefined;
    controller.abort();
    return true;
  }

  async open(override?: { remoteName?: string; remoteBranch?: string }): Promise<void> {
    const repo = this.repoManager.getActiveRepo();
    if (!repo) {
      vscode.window.showWarningMessage('当前工作区没有检测到 Git 仓库。');
      return;
    }

    this.pendingOverride = override;
    const title = `推送提交 (Push) — ${repo.name}`;

    if (!this.panel) {
      this.panelReady = false;
      this.panel = vscode.window.createWebviewPanel(
        'ideaGit.pushPanel',
        title,
        vscode.ViewColumn.Active,
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')],
        }
      );
      this.panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'git-panel.svg');
      this.panel.webview.html = buildWebviewHtml(
        this.panel.webview,
        this.extensionUri,
        'pushPanel',
        title
      );

      this.panel.onDidDispose(() => {
        // Closing the Push panel while pushing MUST also force-terminate git push & hooks
        this.abortActivePush();
        this.panel = undefined;
        this.panelReady = false;
        this.currentPreview = undefined;
        this.pendingOverride = undefined;
      });

      this.panel.webview.onDidReceiveMessage((msg: PushPanelToExtMessage) => {
        void this.handleMessage(msg);
      });
    } else {
      this.panel.title = title;
      this.panel.reveal(vscode.ViewColumn.Active);
    }

    if (this.panelReady && !this.activePushAbort) {
      await this.loadPreview(override);
    }
  }

  refreshEditorTheme(css: string): void {
    if (this.panel && this.panelReady) {
      this.post({ type: 'editorThemeUpdated', css });
    }
  }

  private post(msg: ExtToPushPanelMessage): void {
    void this.panel?.webview.postMessage(msg);
  }

  private async loadPreview(override?: { remoteName?: string; remoteBranch?: string }): Promise<void> {
    const repo = this.repoManager.getActiveRepo();
    if (!repo) {
      this.post({ type: 'error', message: '未检测到活动的 Git 仓库。' });
      return;
    }

    this.post({ type: 'loading', busy: true, message: '正在加载待推送提交...' });
    try {
      const snap = await this.repoManager.loadSnapshot(
        repo.id,
        this.stateService.getFavorites(repo.id),
        this.stateService.getRecentBranches(repo.id)
      );
      const remoteNames = new Set(snap?.remotes.map((r) => r.name) ?? []);
      const preview = await this.ops.getPushPreview(repo.id, repo.rootPath, remoteNames, override);
      this.currentPreview = preview;
      if (this.panel) {
        this.panel.title = `推送提交 (Push) — ${preview.localBranch}`;
      }
      const prefs = this.stateService.getPreferences();
      this.post({
        type: 'previewLoaded',
        preview,
        groupFilesByDirectory: prefs.groupFilesByDirectory,
        compactMiddlePackages: prefs.compactMiddlePackages,
      });
    } catch (err) {
      this.post({ type: 'error', message: getGitErrorMessage(err) });
    } finally {
      this.post({ type: 'loading', busy: false });
    }
  }

  private async handleMessage(msg: PushPanelToExtMessage): Promise<void> {
    const repo = this.repoManager.getActiveRepo();

    switch (msg.type) {
      case 'ready': {
        this.panelReady = true;
        const override = this.pendingOverride;
        this.pendingOverride = undefined;
        await this.loadPreview(override);
        break;
      }
      case 'refresh': {
        if (this.activePushAbort) {
          return;
        }
        await this.loadPreview(
          msg.remoteName || msg.remoteBranch
            ? { remoteName: msg.remoteName, remoteBranch: msg.remoteBranch }
            : undefined
        );
        break;
      }
      case 'loadCommitFiles': {
        if (!repo) {
          return;
        }
        const details = await loadCommitDetails(this.cli, repo.rootPath, [msg.hash], new Set());
        this.post({
          type: 'commitFilesLoaded',
          hash: msg.hash,
          files: details?.files ?? [],
        });
        break;
      }
      case 'openFileDiff': {
        const preview = this.currentPreview;
        if (!preview || msg.files.length === 0) {
          return;
        }
        if (msg.commitHash) {
          const c = preview.commits.find((x) => x.hash === msg.commitHash);
          await this.diffManager.openDiff({
            source: { kind: 'commit', repoId: preview.repoId, hashes: [msg.commitHash] },
            files: msg.files,
            activeIndex: msg.activeIndex,
            title: c ? `${c.shortHash}: ${c.subject}` : msg.commitHash.slice(0, 7),
          });
          return;
        }
        const baseRef = !preview.isNewRemoteBranch
          ? `${preview.remoteName}/${preview.remoteBranch}`
          : preview.commits[preview.commits.length - 1]?.parents[0] ||
            '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
        await this.diffManager.openDiff({
          source: {
            kind: 'branch-compare',
            repoId: preview.repoId,
            baseRef,
            targetRef: preview.localBranch,
          },
          files: msg.files,
          activeIndex: msg.activeIndex,
          title: `待推送差异: ${preview.localBranch} → ${preview.remoteName}/${preview.remoteBranch}`,
        });
        break;
      }
      case 'executePush': {
        if (!repo || this.activePushAbort) {
          return;
        }
        const abortController = new AbortController();
        this.activePushAbort = abortController;

        const refspec =
          msg.remoteBranch && msg.remoteBranch !== msg.localBranch
            ? `${msg.localBranch}:${msg.remoteBranch}`
            : msg.localBranch;
        const cmdDisplay = [
          'git push --progress',
          msg.forceWithLease ? '--force-with-lease' : '',
          this.currentPreview?.isNewRemoteBranch ? '-u' : '',
          msg.remoteName,
          refspec,
          msg.pushTags ? '&& git push --tags' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const logBuffer = new TerminalOutputBuffer();
        let emitTimer: ReturnType<typeof setTimeout> | undefined;

        const flushLog = (status: 'running' | 'success' | 'error' | 'cancelled') => {
          if (emitTimer) {
            clearTimeout(emitTimer);
            emitTimer = undefined;
          }
          this.post({
            type: 'pushLog',
            command: cmdDisplay,
            output: logBuffer.toString(),
            status,
          });
        };

        this.post({ type: 'loading', busy: true, message: `正在推送 ${msg.localBranch}...` });
        flushLog('running');

        try {
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `正在推送 ${msg.localBranch} → ${msg.remoteName}/${msg.remoteBranch}...`,
              cancellable: true,
            },
            (progress, token) => {
              token.onCancellationRequested(() => {
                this.abortActivePush();
              });
              return this.ops.push(repo.rootPath, {
                remoteName: msg.remoteName,
                localBranch: msg.localBranch,
                remoteBranch: msg.remoteBranch,
                forceWithLease: msg.forceWithLease,
                pushTags: msg.pushTags,
                setUpstream: this.currentPreview?.isNewRemoteBranch,
                signal: abortController.signal,
                onOutput: (chunk) => {
                  logBuffer.append(chunk);
                  const latestLine = logBuffer
                    .toString()
                    .split('\n')
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .pop();
                  if (latestLine) {
                    progress.report({
                      message: latestLine.length > 80 ? `${latestLine.slice(0, 77)}...` : latestLine,
                    });
                  }
                  if (!emitTimer) {
                    emitTimer = setTimeout(() => {
                      emitTimer = undefined;
                      this.post({
                        type: 'pushLog',
                        command: cmdDisplay,
                        output: logBuffer.toString(),
                        status: 'running',
                      });
                    }, 60);
                  }
                },
              });
            }
          );

          if (this.activePushAbort === abortController) {
            this.activePushAbort = undefined;
          }
          flushLog('success');
          this.panel?.dispose();
          showAutoDismissNotification(
            `✓ 已推送 ${msg.localBranch} 到 ${msg.remoteName}/${msg.remoteBranch}。`,
            3500
          );
          await this.onMutated();
        } catch (err) {
          const wasAborted =
            isGitCommandCancelledError(err) || abortController.signal.aborted;
          if (this.activePushAbort === abortController) {
            this.activePushAbort = undefined;
          }

          if (wasAborted) {
            logBuffer.append('\n[IDEA Git] 已强制中止推送及正在执行的 Git Hook 子进程。\n');
            flushLog('cancelled');
            this.post({ type: 'loading', busy: false });
            this.post({ type: 'error', message: '已强制中止推送及正在执行的 Git Hook。' });
            showAutoDismissNotification('已强制中止推送及 Git Hook。', 3500);
            return;
          }

          const text = getGitErrorMessage(err);
          if (!logBuffer.toString().trim() && text) {
            logBuffer.append(text);
          }
          flushLog('error');
          this.post({ type: 'error', message: text });
          this.post({ type: 'loading', busy: false });
          vscode.window.showErrorMessage(`IDEA Git 推送失败：${text}`);
        } finally {
          if (emitTimer) {
            clearTimeout(emitTimer);
            emitTimer = undefined;
          }
          if (this.activePushAbort === abortController) {
            this.activePushAbort = undefined;
          }
        }
        break;
      }
      case 'cancelPush': {
        if (this.abortActivePush()) {
          this.post({ type: 'loading', busy: true, message: '正在强制终止推送及 Hook...' });
        }
        break;
      }
      case 'close': {
        this.abortActivePush();
        this.panel?.dispose();
        break;
      }
    }
  }

  dispose(): void {
    this.abortActivePush();
    this.panel?.dispose();
  }
}
