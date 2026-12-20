import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli } from '../git/cli';
import { loadThreeWayMergeFile } from '../git/details';
import { GitOperations } from '../git/operations';
import { RepoManager } from '../git/repoManager';
import type {
  ExtToMergeEditorMessage,
  MergeEditorToExtMessage,
} from '../protocol/messages';
import { WorkspaceStateService } from '../services/workspaceState';
import { buildWebviewHtml } from './html';

interface MergeSessionState {
  repoId: string;
  repoRoot: string;
  conflictedFiles: string[];
  activeIndex: number;
}

export class MergePanelManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private state: MergeSessionState | undefined;
  private panelReady = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly onResolved: () => Promise<void>
  ) {}

  async openMergeForRepo(repoId?: string, initialFile?: string): Promise<void> {
    const repo = repoId
      ? this.repoManager.getRepoById(repoId)
      : this.repoManager.getActiveRepo();
    if (!repo) {
      return;
    }

    const unmerged = await this.ops.getUnmergedFiles(repo.rootPath);
    const files = unmerged.length > 0 ? unmerged : initialFile ? [initialFile] : [];
    if (files.length === 0) {
      vscode.window.showInformationMessage('当前仓库没有未解决的冲突文件。');
      return;
    }

    const activeIndex = initialFile ? Math.max(0, files.indexOf(initialFile)) : 0;
    this.state = {
      repoId: repo.id,
      repoRoot: repo.rootPath,
      conflictedFiles: files,
      activeIndex,
    };

    const title = `合并冲突: ${path.basename(files[activeIndex])}`;
    if (!this.panel) {
      this.panelReady = false;
      this.panel = vscode.window.createWebviewPanel(
        'ideaGit.mergeEditor',
        title,
        vscode.ViewColumn.Active,
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')],
        }
      );

      this.panel.webview.html = buildWebviewHtml(
        this.panel.webview,
        this.extensionUri,
        'mergeEditor',
        title
      );

      this.panel.onDidDispose(() => {
        this.panel = undefined;
        this.panelReady = false;
      });

      this.panel.webview.onDidReceiveMessage((msg: MergeEditorToExtMessage) => {
        void this.handleMessage(msg);
      });
    } else {
      this.panel.title = title;
      this.panel.reveal(vscode.ViewColumn.Active);
    }

    if (this.panelReady) {
      await this.pushCurrentFile();
    }
  }

  private async handleMessage(msg: MergeEditorToExtMessage): Promise<void> {
    if (!this.state) {
      return;
    }
    const currentFile = this.state.conflictedFiles[this.state.activeIndex];
    if (!currentFile) {
      return;
    }

    switch (msg.type) {
      case 'ready':
        this.panelReady = true;
        await this.pushCurrentFile();
        break;
      case 'selectFile':
        this.state.activeIndex = Math.min(Math.max(0, msg.index), this.state.conflictedFiles.length - 1);
        await this.pushCurrentFile();
        break;
      case 'saveAndMarkResolved': {
        try {
          const absPath = path.join(this.state.repoRoot, currentFile);
          await fs.writeFile(absPath, msg.content, 'utf8');
          await this.ops.stageFiles(this.state.repoRoot, [currentFile]);
          await this.onResolved();

          const remaining = await this.ops.getUnmergedFiles(this.state.repoRoot);
          this.state.conflictedFiles = remaining;
          if (remaining.length === 0) {
            const { repoId, repoRoot } = this.state;
            this.panel?.dispose();
            await this.promptContinueAfterAllResolved(repoId, repoRoot);
            return;
          }
          if (msg.nextAfter) {
            this.state.activeIndex = 0;
            await this.pushCurrentFile();
          } else {
            const resMsg: ExtToMergeEditorMessage = { type: 'saved', remainingFiles: remaining };
            await this.panel?.webview.postMessage(resMsg);
          }
        } catch (err) {
          vscode.window.showErrorMessage(`保存合并结果失败：${getGitErrorMessage(err)}`);
        }
        break;
      }
      case 'acceptSide': {
        try {
          const flag = msg.side === 'yours' ? '--ours' : '--theirs';
          await this.cli.exec(['checkout', flag, '--', currentFile], { cwd: this.state.repoRoot });
          await this.ops.stageFiles(this.state.repoRoot, [currentFile]);
          await this.onResolved();

          const remaining = await this.ops.getUnmergedFiles(this.state.repoRoot);
          this.state.conflictedFiles = remaining;
          if (remaining.length === 0) {
            const { repoId, repoRoot } = this.state;
            this.panel?.dispose();
            await this.promptContinueAfterAllResolved(repoId, repoRoot);
            return;
          }
          this.state.activeIndex = 0;
          await this.pushCurrentFile();
        } catch (err) {
          vscode.window.showErrorMessage(`接受更改失败：${getGitErrorMessage(err)}`);
        }
        break;
      }
      case 'openVscodeMergeEditor': {
        const uri = vscode.Uri.file(path.join(this.state.repoRoot, currentFile));
        try {
          await vscode.commands.executeCommand('git.openMergeEditor', uri);
        } catch {
          await vscode.window.showTextDocument(uri, { preview: false });
        }
        break;
      }
    }
  }

  private async promptContinueAfterAllResolved(repoId: string, repoRoot: string): Promise<void> {
    const snap = await this.repoManager.loadSnapshot(repoId, [], []);
    const opState = snap?.repo.operationState;
    if (!opState) {
      vscode.window.showInformationMessage('所有冲突文件已解决并暂存！');
      return;
    }

    const continueBtn = `继续 ${opState.label}`;
    void vscode.window
      .showInformationMessage(`所有冲突文件已解决并暂存！是否立即继续完成 ${opState.label}？`, continueBtn)
      .then(async (choice) => {
        if (choice !== continueBtn) {
          return;
        }
        try {
          await this.ops.continueOperation(repoRoot, opState.kind);
          await this.onResolved();
          vscode.window.showInformationMessage(`已完成 ${opState.label}。`);
        } catch (err) {
          await this.onResolved();
          const nextUnmerged = await this.ops.getUnmergedFiles(repoRoot);
          if (nextUnmerged.length > 0) {
            await this.openMergeForRepo(repoId, nextUnmerged[0]);
          } else {
            vscode.window.showErrorMessage(`继续 ${opState.label} 失败：${getGitErrorMessage(err)}`);
          }
        }
      });
  }

  private async pushCurrentFile(): Promise<void> {
    if (!this.panel || !this.state) {
      return;
    }
    const file = this.state.conflictedFiles[this.state.activeIndex];
    if (!file) {
      return;
    }
    this.panel.title = `合并冲突: ${path.basename(file)}`;
    const payload = await loadThreeWayMergeFile(
      this.cli,
      this.state.repoId,
      this.state.repoRoot,
      file,
      this.state.conflictedFiles
    );
    const msg: ExtToMergeEditorMessage = {
      type: 'loadMerge',
      payload,
      language: this.stateService.getLocale(),
    };
    await this.panel.webview.postMessage(msg);
  }

  closeIfRepo(repoId: string): void {
    if (this.panel && this.state?.repoId === repoId) {
      this.panel.dispose();
    }
  }

  refreshEditorTheme(css: string): void {
    if (this.panel && this.panelReady) {
      void this.panel.webview.postMessage({ type: 'editorThemeUpdated', css } satisfies ExtToMergeEditorMessage);
    }
  }

  dispose(): void {
    this.panel?.dispose();
  }
}
