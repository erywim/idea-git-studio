import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli } from '../git/cli';
import { loadFileDiff } from '../git/details';
import { GitOperations } from '../git/operations';
import { RepoManager } from '../git/repoManager';
import type {
  ChangedFile,
  DiffLayoutMode,
  DiffNavigationPayload,
  DiffSource,
  DiffViewerToExtMessage,
  DiffWhitespaceMode,
  ExtToDiffViewerMessage,
} from '../protocol/messages';
import { WorkspaceStateService } from '../services/workspaceState';
import { buildWebviewHtml } from './html';
import { openNativeVscodeDiff } from './revisionContentProvider';

interface DiffSessionState {
  repoRoot: string;
  source: DiffSource;
  files: ChangedFile[];
  activeIndex: number;
  title: string;
  whitespaceMode: DiffWhitespaceMode;
  layout: DiffLayoutMode;
}

export class DiffPanelManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private state: DiffSessionState | undefined;
  private panelReady = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly onWorkingTreeMutated: () => Promise<void>
  ) {}

  async openDiff(params: {
    source: DiffSource;
    files: ChangedFile[];
    activeIndex: number;
    title: string;
    whitespaceMode?: DiffWhitespaceMode;
    preserveFocus?: boolean;
  }): Promise<void> {
    const repo = this.repoManager.getRepoById(params.source.repoId) ?? this.repoManager.getActiveRepo();
    if (!repo || params.files.length === 0) {
      return;
    }

    const safeIndex = Math.min(Math.max(0, params.activeIndex), params.files.length - 1);
    const prefs = this.stateService.getPreferences();

    this.state = {
      repoRoot: repo.rootPath,
      source: params.source,
      files: params.files,
      activeIndex: safeIndex,
      title: params.title,
      whitespaceMode: params.whitespaceMode ?? 'none',
      layout: prefs.diffLayout,
    };

    const activeFile = params.files[safeIndex];
    const tabTitle = `差异: ${path.basename(activeFile.path)}`;
    const preserveFocus = Boolean(params.preserveFocus);

    if (!this.panel) {
      this.panelReady = false;
      this.panel = vscode.window.createWebviewPanel(
        'ideaGit.diffViewer',
        tabTitle,
        { viewColumn: vscode.ViewColumn.Active, preserveFocus },
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')],
        }
      );

      this.panel.webview.html = buildWebviewHtml(
        this.panel.webview,
        this.extensionUri,
        'diffViewer',
        tabTitle
      );

      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.panelReady = false;
      });

      this.panel.webview.onDidReceiveMessage((msg: DiffViewerToExtMessage) => {
        void this.handleMessage(msg);
      });
    } else {
      this.panel.title = tabTitle;
      this.panel.reveal(vscode.ViewColumn.Active, preserveFocus);
    }

    if (this.panelReady) {
      await this.pushCurrentDiff();
    }
  }

  private async handleMessage(msg: DiffViewerToExtMessage): Promise<void> {
    if (!this.state) {
      return;
    }

    switch (msg.type) {
      case 'ready':
        this.panelReady = true;
        await this.pushCurrentDiff();
        break;
      case 'selectFile': {
        const nextIdx = Math.min(Math.max(0, msg.index), this.state.files.length - 1);
        this.state.activeIndex = nextIdx;
        this.state.whitespaceMode = msg.whitespaceMode;
        if (this.panel) {
          this.panel.title = `差异: ${path.basename(this.state.files[nextIdx].path)}`;
        }
        await this.pushCurrentDiff();
        break;
      }
      case 'changeWhitespace':
        this.state.whitespaceMode = msg.whitespaceMode;
        await this.pushCurrentDiff();
        break;
      case 'changeLayout':
        this.state.layout = msg.layout;
        await this.stateService.updatePreferences({ diffLayout: msg.layout });
        break;
      case 'openFile': {
        const uri = vscode.Uri.file(path.join(this.state.repoRoot, msg.path));
        const doc = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(doc, { preview: false });
        if (msg.line && msg.line > 0) {
          const pos = new vscode.Position(Math.min(msg.line - 1, doc.lineCount - 1), 0);
          editor.selection = new vscode.Selection(pos, pos);
          editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
        }
        break;
      }
      case 'openNativeDiff': {
        const file = this.state.files[this.state.activeIndex];
        const diff = await loadFileDiff(
          this.cli,
          this.state.repoRoot,
          this.state.source,
          file,
          this.state.whitespaceMode
        );
        await openNativeVscodeDiff(
          this.cli,
          this.state.repoRoot,
          diff.leftRef,
          diff.isWorkingTree && !diff.staged ? undefined : diff.rightRef,
          file.path,
          file.oldPath,
          `${path.basename(file.path)} (${diff.leftLabel} ↔ ${diff.rightLabel})`,
          diff.isWorkingTree
        );
        break;
      }
      case 'hunkAction': {
        if (this.state.source.kind !== 'working') {
          return;
        }
        const file = this.state.files[this.state.activeIndex];
        try {
          await this.ops.applyWorkingHunkAction(
            this.state.repoRoot,
            file.path,
            msg.hunk,
            msg.action,
            this.state.source.staged
          );
          await this.onWorkingTreeMutated();
          await this.pushCurrentDiff();
        } catch (err) {
          vscode.window.showErrorMessage(`代码块操作失败：${getGitErrorMessage(err)}`);
        }
        break;
      }
    }
  }

  private async pushCurrentDiff(): Promise<void> {
    if (!this.panel || !this.state) {
      return;
    }
    const file = this.state.files[this.state.activeIndex];
    const diff = await loadFileDiff(
      this.cli,
      this.state.repoRoot,
      this.state.source,
      file,
      this.state.whitespaceMode
    );
    const payload: DiffNavigationPayload = {
      title: this.state.title,
      files: this.state.files,
      activeIndex: this.state.activeIndex,
      diff,
      layout: this.state.layout,
    };
    const msg: ExtToDiffViewerMessage = {
      type: 'loadDiff',
      payload,
      language: this.stateService.getLocale(),
    };
    await this.panel.webview.postMessage(msg);
  }

  refreshEditorTheme(css: string): void {
    if (this.panel && this.panelReady) {
      void this.panel.webview.postMessage({ type: 'editorThemeUpdated', css } satisfies ExtToDiffViewerMessage);
    }
  }

  dispose(): void {
    this.panel?.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
