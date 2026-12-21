import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli, isGitCommandCancelledError, isMergeConflictError } from './git/cli';
import { GitOperations, type OperationCallbacks } from './git/operations';
import { buildRemoteLink } from './git/remoteUrl';
import { RepoManager } from './git/repoManager';
import { AutoFetchService } from './services/autoFetchService';
import { BlameController } from './services/blameController';
import { BranchPopupService } from './services/branchPopup';
import {
  CodeAuthorProvider,
  handleCodeAuthorPickCommit,
  handleCodeAuthorToggleBlame,
  type CodeAuthorExpandArgs,
  type CodeAuthorHistoryPickArgs,
} from './services/codeAuthorProvider';
import { buildEditorThemeSnapshot } from './services/editorTheme';
import { promptUpdateStrategy } from './services/pullPrompt';
import { WorkspaceStateService } from './services/workspaceState';
import { WorktreeWindowOpener } from './services/worktreeOpener';
import { CommitViewProvider } from './views/commitViewProvider';
import { DiffPanelManager } from './views/diffPanelManager';
import { GitPanelProvider } from './views/gitPanelProvider';
import { MergePanelManager } from './views/mergePanelManager';
import { PushPanelManager } from './views/pushPanelManager';
import { REVISION_SCHEME, RevisionContentProvider } from './views/revisionContentProvider';

let activeWorktreeOpener: WorktreeWindowOpener | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('IDEA Git');
  const cli = new GitCli();
  const ops = new GitOperations(cli);
  const stateService = new WorkspaceStateService(context.workspaceState);
  const repoManager = new RepoManager(cli);
  const worktreeOpener = new WorktreeWindowOpener(context.globalState);
  activeWorktreeOpener = worktreeOpener;

  // Mirror live Git console command output to OutputChannel in real time
  const unsubLog = cli.onOutputChunk((chunk) => {
    if (chunk.stream === 'lifecycle') {
      output.appendLine(chunk.text);
    } else {
      output.append(chunk.text);
    }
  });

  await repoManager.discover();

  let gitPanelProvider: GitPanelProvider;
  let commitViewProvider: CommitViewProvider;
  let branchPopup: BranchPopupService;
  let blameController: BlameController;

  const refreshAllViews = async (): Promise<void> => {
    blameController?.invalidateCacheAndRefresh();
    await Promise.all([
      gitPanelProvider?.refreshAll(),
      commitViewProvider?.refreshAll(),
      branchPopup?.updateStatusBar(),
    ]);
  };

  const diffManager = new DiffPanelManager(
    context.extensionUri,
    cli,
    ops,
    repoManager,
    stateService,
    refreshAllViews
  );

  const restorePendingOpStashes = async (
    repoId: string,
    repoRoot: string,
    mode: 'completed' | 'aborted'
  ): Promise<{ restored: boolean; conflict: boolean; keptInStashCount: number }> => {
    const pending = await stateService.clearPendingOpStash(repoId);
    const opCb = buildOpCallbacks(repoRoot);
    let restored = false;
    let conflict = false;
    let keptInStashCount = 0;

    if (mode === 'aborted') {
      // Only auto-pop `preOpHash` (created at `orig-head` BEFORE the operation started).
      // Because `abort` returns HEAD to `orig-head`, restoring `preOpHash` is 0-conflict.
      // Any `midOpHashes` (created on intermediate detached HEAD) stay safely in Stash.
      keptInStashCount = pending.midOpHashes?.length ?? 0;
      if (pending.preOpHash) {
        const res = await ops.restoreStashByHash(repoRoot, pending.preOpHash, opCb, { tryIndex: true });
        if (res === 'restored') {
          restored = true;
        } else if (res === 'conflict') {
          conflict = true;
        }
      }
      return { restored, conflict, keptInStashCount };
    }

    const hashesToRestore: string[] = [];
    if (pending.preOpHash) {
      hashesToRestore.push(pending.preOpHash);
    }
    if (pending.midOpHashes && pending.midOpHashes.length > 0) {
      hashesToRestore.push(...pending.midOpHashes);
    }

    for (let i = 0; i < hashesToRestore.length; i++) {
      const res = await ops.restoreStashByHash(repoRoot, hashesToRestore[i], opCb, { tryIndex: true });
      if (res === 'restored') {
        restored = true;
      } else if (res === 'conflict') {
        conflict = true;
        keptInStashCount = hashesToRestore.length - i;
        break;
      }
    }
    return { restored, conflict, keptInStashCount };
  };

  const mergeManager = new MergePanelManager(
    context.extensionUri,
    cli,
    ops,
    repoManager,
    stateService,
    refreshAllViews,
    restorePendingOpStashes
  );

  blameController = new BlameController(cli, repoManager, stateService);
  const codeAuthorProvider = new CodeAuthorProvider(blameController);

  const buildOpCallbacks = (repoRoot: string): OperationCallbacks => ({
    confirmUntrackedBackup: async (files) => {
      const choice = await vscode.window.showWarningMessage(
        `有 ${files.length} 个未跟踪文件将被覆盖（例如 ${files[0]}）。是否先自动储藏 (Stash) 备份后再继续？`,
        { modal: true },
        '储藏备份并继续'
      );
      return choice === '储藏备份并继续';
    },
    confirmStashAndRetry: async (actionLabel) => {
      const choice = await vscode.window.showWarningMessage(
        `${actionLabel} 会覆盖当前本地未提交更改。是否临时储藏 (Stash) 本地更改，完成操作后自动恢复？`,
        { modal: true },
        '储藏并重试'
      );
      return choice === '储藏并重试';
    },
    confirmForceDeleteBranch: async (branchName, reason) => {
      const choice = await vscode.window.showWarningMessage(
        `分支 "${branchName}" 尚未完全合并：\n${reason}\n是否强制删除 (git branch -D)？`,
        { modal: true },
        '强制删除'
      );
      return choice === '强制删除';
    },
    confirmOfflineApplyCachedRemote: async (remoteRef, incomingCount, isRebase) => {
      const actionText = isRebase ? '离线变基恢复' : '离线合并恢复';
      const choice = await vscode.window.showWarningMessage(
        `网络连接失败，但后台定时拉取已在本地缓存了 ${remoteRef} 的 ${incomingCount} 个新提交。是否使用本地缓存执行${isRebase ? '变基 (Rebase)' : '合并 (Merge)'}？`,
        { modal: true },
        actionText
      );
      return choice === actionText;
    },
    onPreOpStashSaved: async (stashHash) => {
      const repo = repoManager.findRepoForFile(repoRoot) ?? repoManager.getActiveRepo();
      if (repo) {
        await stateService.setPreOpStashHash(repo.id, stashHash);
      }
    },
    onPreOpStashConsumed: async () => {
      const repo = repoManager.findRepoForFile(repoRoot) ?? repoManager.getActiveRepo();
      if (repo) {
        await stateService.setPreOpStashHash(repo.id, undefined);
      }
    },
    onMidOpStashSaved: async (stashHash) => {
      const repo = repoManager.findRepoForFile(repoRoot) ?? repoManager.getActiveRepo();
      if (repo) {
        await stateService.addMidOpStashHash(repo.id, stashHash);
      }
    },
    onConflictsDetected: async (conflictedFiles) => {
      // Refresh views immediately and show quick-action prompt WITHOUT blocking
      // withProgress — otherwise ignoring the toast leaves "正在变基拉取..." spinning forever.
      void refreshAllViews();
      void vscode.window
        .showWarningMessage(
          `检测到 ${conflictedFiles.length || 1} 个合并冲突文件。是否立即打开三栏合并编辑器解决冲突？`,
          '打开三栏合并编辑器',
          '打开 VS Code Merge Editor'
        )
        .then(async (choice) => {
          const repo = repoManager.findRepoForFile(repoRoot) ?? repoManager.getActiveRepo();
          if (choice === '打开三栏合并编辑器' && repo) {
            await mergeManager.openMergeForRepo(repo.id, conflictedFiles[0]);
          } else if (choice === '打开 VS Code Merge Editor' && conflictedFiles[0]) {
            const uri = vscode.Uri.file(path.join(repoRoot, conflictedFiles[0]));
            await vscode.commands.executeCommand('git.openMergeEditor', uri).then(
              () => {},
              () => vscode.window.showTextDocument(uri)
            );
          }
        });
    },
  });

  commitViewProvider = new CommitViewProvider(
    context.extensionUri,
    cli,
    ops,
    repoManager,
    stateService,
    diffManager,
    mergeManager,
    {
      onMutated: refreshAllViews,
      onBecomeVisible: () => {
        void (async () => {
          const wasResolved = gitPanelProvider?.isResolved() ?? false;
          await gitPanelProvider?.reveal(true);
          if (!wasResolved) {
            commitViewProvider.focusIfVisible();
          }
        })();
      },
      buildOpCallbacks,
      restorePendingOpStashes,
    }
  );

  const pushPanelManager = new PushPanelManager(
    context.extensionUri,
    cli,
    ops,
    repoManager,
    stateService,
    diffManager,
    refreshAllViews
  );

  gitPanelProvider = new GitPanelProvider(
    context.extensionUri,
    cli,
    ops,
    repoManager,
    stateService,
    diffManager,
    mergeManager,
    blameController,
    {
      onMutated: refreshAllViews,
      onUndoCommitPrefill: (message) => commitViewProvider.prefillCommitMessage(message),
      onOpenPushDialog: (override) => pushPanelManager.open(override),
      openWorktreeFolder: (worktreePath) => worktreeOpener.open(worktreePath),
      buildOpCallbacks,
      restorePendingOpStashes,
    }
  );

  branchPopup = new BranchPopupService(cli, ops, repoManager, stateService, {
    onMutated: refreshAllViews,
    onCompareWithCurrent: (base, target) => {
      void gitPanelProvider.openBranchCompare(base, target);
    },
    onShowDiffWithWorking: (branchName) => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      void (async () => {
        const { loadRefRangeFiles } = await import('./git/details');
        const files = await loadRefRangeFiles(cli, repo.rootPath, branchName, 'HEAD');
        if (files.length === 0) {
          vscode.window.showInformationMessage(`工作树与 ${branchName} 没有差异。`);
          return;
        }
        await diffManager.openDiff({
          source: { kind: 'working', repoId: repo.id, staged: false, againstRef: branchName },
          files,
          activeIndex: 0,
          title: `工作树与 ${branchName} 差异`,
        });
      })();
    },
    onOpenPushDialog: () => {
      void pushPanelManager.open();
    },
    openWorktreeFolder: (worktreePath) => worktreeOpener.open(worktreePath),
    buildOpCallbacks,
  });

  // Register virtual document provider for native diff fallback & repo version preview
  const revisionProvider = new RevisionContentProvider(cli);

  const resolveTargetFile = (uri?: vscode.Uri): { repoId: string; repoRoot: string; relPath: string } | null => {
    const fileUri = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!fileUri || fileUri.scheme !== 'file') {
      return null;
    }
    const repo = repoManager.findRepoForFile(fileUri.fsPath) ?? repoManager.getActiveRepo();
    if (!repo) {
      return null;
    }
    const relPath = path.relative(repo.rootPath, fileUri.fsPath).split(path.sep).join('/');
    return { repoId: repo.id, repoRoot: repo.rootPath, relPath };
  };

  const autoFetchService = new AutoFetchService(cli, ops, repoManager, refreshAllViews);

  context.subscriptions.push(
    output,
    { dispose: unsubLog },
    { dispose: () => cli.killAllRunning() },
    worktreeOpener,
    autoFetchService,
    repoManager,
    diffManager,
    mergeManager,
    pushPanelManager,
    blameController,
    codeAuthorProvider,
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, codeAuthorProvider),
    branchPopup,
    gitPanelProvider,
    commitViewProvider,
    vscode.workspace.registerTextDocumentContentProvider(REVISION_SCHEME, revisionProvider),
    vscode.window.registerWebviewViewProvider(GitPanelProvider.viewType, gitPanelProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.registerWebviewViewProvider(CommitViewProvider.viewType, commitViewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),

    // Watch .git & workspace changes
    repoManager.onDidChange(() => {
      void refreshAllViews();
    }),
    vscode.workspace.onDidSaveTextDocument(() => {
      void commitViewProvider.refreshAll();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(async () => {
      await repoManager.discover();
      await refreshAllViews();
    }),

    // Commands
    vscode.commands.registerCommand('ideaGit.openGitLog', () => gitPanelProvider.reveal()),
    vscode.commands.registerCommand('ideaGit.openCommitPanel', () => commitViewProvider.toggle()),
    vscode.commands.registerCommand('ideaGit.branchesPopup', () => branchPopup.openPopup()),
    vscode.commands.registerCommand('ideaGit.refresh', async () => {
      await repoManager.discover();
      await refreshAllViews();
    }),
    vscode.commands.registerCommand('ideaGit.fetchAll', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      const abortController = new AbortController();
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: '正在提取所有远程...',
            cancellable: true,
          },
          (_progress, token) => {
            token.onCancellationRequested(() => abortController.abort());
            return ops.fetchAll(repo.rootPath, { signal: abortController.signal });
          }
        );
        await refreshAllViews();
        vscode.window.showInformationMessage('已提取所有远程。');
      } catch (err) {
        if (isGitCommandCancelledError(err)) {
          vscode.window.showInformationMessage('已中止提取远程操作。');
        } else {
          vscode.window.showErrorMessage(`提取失败：${getGitErrorMessage(err)}`);
        }
      }
    }),
    vscode.commands.registerCommand('ideaGit.pull', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      const currentBranch = await ops.getCurrentBranch(repo.rootPath);
      const strategy = await promptUpdateStrategy(currentBranch || undefined, stateService);
      if (!strategy) {
        return;
      }
      const isRebase = strategy === 'rebase';
      const abortController = new AbortController();
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: isRebase ? '正在变基拉取 (Pull --rebase)...' : '正在拉取并合并 (Pull)...',
            cancellable: true,
          },
          (_progress, token) => {
            token.onCancellationRequested(() => abortController.abort());
            return ops.pull(repo.rootPath, isRebase, buildOpCallbacks(repo.rootPath), {
              signal: abortController.signal,
            });
          }
        );
        await refreshAllViews();
        vscode.window.showInformationMessage(isRebase ? '变基拉取完成。' : '拉取合并完成。');
      } catch (err) {
        if (isGitCommandCancelledError(err)) {
          vscode.window.showInformationMessage('已强制中止拉取操作。');
        } else if (!isMergeConflictError(err)) {
          vscode.window.showErrorMessage(`更新失败：${getGitErrorMessage(err)}`);
        }
        await refreshAllViews();
      }
    }),
    vscode.commands.registerCommand('ideaGit.push', () => pushPanelManager.open()),
    vscode.commands.registerCommand('ideaGit.newBranch', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      const head = (await ops.getCurrentBranch(repo.rootPath)) || 'HEAD';
      await branchPopup.promptCreateBranch(repo.id, repo.rootPath, head, false);
    }),
    vscode.commands.registerCommand('ideaGit.showFileHistory', async (uri?: vscode.Uri) => {
      const target = resolveTargetFile(uri);
      if (!target) {
        vscode.window.showWarningMessage('请选择 Git 仓库中的文件以查看文件历史。');
        return;
      }
      repoManager.setActiveRepo(target.repoId);
      await gitPanelProvider.openFileHistory(target.relPath);
    }),
    vscode.commands.registerCommand('ideaGit.showSelectionHistory', async () => {
      const editor = vscode.window.activeTextEditor;
      const target = resolveTargetFile(editor?.document.uri);
      if (!editor || !target) {
        vscode.window.showWarningMessage('请在编辑器中选中代码行后查看所选内容的历史。');
        return;
      }
      const startLine = editor.selection.start.line + 1;
      const endLine = editor.selection.end.line + 1;
      repoManager.setActiveRepo(target.repoId);
      await gitPanelProvider.openFileHistory(target.relPath, startLine, endLine);
    }),
    vscode.commands.registerCommand('ideaGit.toggleBlame', async () => {
      await blameController.toggleForEditor();
    }),
    vscode.commands.registerCommand('ideaGit.showWorkingDiff', async (uri?: vscode.Uri) => {
      const target = resolveTargetFile(uri);
      if (!target) {
        return;
      }
      await diffManager.openDiff({
        source: { kind: 'working', repoId: target.repoId, staged: false },
        files: [{ path: target.relPath, status: 'M' }],
        activeIndex: 0,
        title: `与 HEAD 比较: ${path.basename(target.relPath)}`,
      });
    }),
    vscode.commands.registerCommand('ideaGit.compareWithBranch', async (uri?: vscode.Uri) => {
      const target = resolveTargetFile(uri);
      if (!target) {
        return;
      }
      const snap = await repoManager.loadSnapshot(target.repoId, [], []);
      if (!snap) {
        return;
      }
      const picked = await vscode.window.showQuickPick(
        snap.branches.map((b) => ({ label: b.name, description: b.type === 'remote' ? '远程' : '本地' })),
        { title: `将 ${path.basename(target.relPath)} 与分支比较` }
      );
      if (!picked) {
        return;
      }
      await diffManager.openDiff({
        source: { kind: 'working', repoId: target.repoId, staged: false, againstRef: picked.label },
        files: [{ path: target.relPath, status: 'M' }],
        activeIndex: 0,
        title: `${path.basename(target.relPath)} (${picked.label} ↔ 本地)`,
      });
    }),
    vscode.commands.registerCommand('ideaGit.openMergeEditor', async (uri?: vscode.Uri) => {
      const target = resolveTargetFile(uri);
      if (target) {
        await mergeManager.openMergeForRepo(target.repoId, target.relPath);
      } else {
        await mergeManager.openMergeForRepo();
      }
    }),
    vscode.commands.registerCommand(
      'ideaGit.openMergeEditorFromSCM',
      async (resource?: vscode.SourceControlResourceState | vscode.Uri) => {
        const uri =
          resource instanceof vscode.Uri ? resource : resource?.resourceUri;
        const target = resolveTargetFile(uri);
        if (target) {
          await mergeManager.openMergeForRepo(target.repoId, target.relPath);
        } else {
          await mergeManager.openMergeForRepo();
        }
      }
    ),
    vscode.commands.registerCommand('ideaGit.openConflicts', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        vscode.window.showWarningMessage('当前工作区没有检测到 Git 仓库。');
        return;
      }
      const conflicted = await ops.getUnmergedFiles(repo.rootPath);
      if (conflicted.length === 0) {
        vscode.window.showInformationMessage('当前仓库没有待解决的合并冲突。');
        return;
      }
      await vscode.commands.executeCommand('ideaGit.commitView.focus');
      await commitViewProvider.openConflictsModal();
    }),
    vscode.commands.registerCommand('ideaGit.manageRemotes', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      const snap = await repoManager.loadSnapshot(repo.id, [], []);
      const items: Array<{ label: string; description?: string; id: string }> = [
        { label: '$(add) 添加远程仓库...', id: '__add__' },
        ...(snap?.remotes ?? []).map((r) => ({
          label: `$(remote) ${r.name}`,
          description: r.fetchUrl,
          id: r.name,
        })),
      ];
      const pick = await vscode.window.showQuickPick(items, { title: '管理 Git 远程仓库' });
      if (!pick) {
        return;
      }
      if (pick.id === '__add__') {
        const name = await vscode.window.showInputBox({ title: '远程仓库名称', value: 'origin' });
        const url = name ? await vscode.window.showInputBox({ title: '远程仓库 URL' }) : undefined;
        if (name && url) {
          await ops.addRemote(repo.rootPath, name, url);
          await refreshAllViews();
        }
      } else {
        const sub = await vscode.window.showQuickPick(
          [
            { label: '$(edit) 修改 URL', id: 'edit' },
            { label: '$(trash) 移除远程仓库', id: 'remove' },
          ],
          { title: `远程仓库: ${pick.id}` }
        );
        if (sub?.id === 'edit') {
          const url = await vscode.window.showInputBox({ title: `修改 ${pick.id} 的 URL`, value: pick.description });
          if (url) {
            await ops.setRemoteUrl(repo.rootPath, pick.id, url);
            await refreshAllViews();
          }
        } else if (sub?.id === 'remove') {
          await ops.removeRemote(repo.rootPath, pick.id);
          await refreshAllViews();
        }
      }
    }),
    vscode.commands.registerCommand('ideaGit.applyPatch', async () => {
      const repo = repoManager.getActiveRepo();
      if (!repo) {
        return;
      }
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'Patch Files': ['patch', 'diff'] },
        title: '选择要应用的补丁文件',
      });
      if (!picked?.[0]) {
        return;
      }
      try {
        await ops.applyPatchFile(repo.rootPath, picked[0].fsPath);
        await refreshAllViews();
        vscode.window.showInformationMessage(`已应用补丁 ${path.basename(picked[0].fsPath)}。`);
      } catch (err) {
        vscode.window.showErrorMessage(`应用补丁失败：${getGitErrorMessage(err)}`);
      }
    }),
    vscode.commands.registerCommand('ideaGit.openOnRemote', async (uri?: vscode.Uri) => {
      const target = resolveTargetFile(uri);
      if (!target) {
        return;
      }
      const [remoteRes, branch] = await Promise.all([
        cli.exec(['remote', 'get-url', 'origin'], { cwd: target.repoRoot, silent: true, allowNonZero: true }),
        ops.getCurrentBranch(target.repoRoot),
      ]);
      const url = buildRemoteLink(remoteRes.stdout.trim(), 'file', target.relPath, branch || 'HEAD');
      if (url) {
        await vscode.env.openExternal(vscode.Uri.parse(url));
      } else {
        vscode.window.showWarningMessage('未能解析远程仓库 Web 链接。');
      }
    }),
    vscode.commands.registerCommand(
      'ideaGit.codeAuthorToggleBlame',
      async (args?: CodeAuthorExpandArgs) => {
        await handleCodeAuthorToggleBlame(blameController, args);
      }
    ),
    vscode.commands.registerCommand(
      'ideaGit.codeAuthorPickCommit',
      async (args?: CodeAuthorHistoryPickArgs) => {
        await handleCodeAuthorPickCommit(args);
      }
    ),
    vscode.commands.registerCommand(
      'ideaGit.showCommitInLog',
      async (arg?: { repoId?: string; hash?: string; filePath?: string }) => {
        if (arg?.hash) {
          await gitPanelProvider.focusCommit(arg.hash, arg.filePath, arg.repoId);
        } else {
          if (arg?.repoId) {
            repoManager.setActiveRepo(arg.repoId);
          }
          await gitPanelProvider.reveal();
        }
      }
    ),
    vscode.commands.registerCommand(
      'ideaGit.openDiffForCommitFile',
      async (arg?: { repoId?: string; hash?: string; path?: string }) => {
        if (!arg?.hash || !arg.path) {
          return;
        }
        const repoId = arg.repoId ?? repoManager.getActiveRepo()?.id;
        if (!repoId) {
          return;
        }
        await diffManager.openDiff({
          source: { kind: 'commit', repoId, hashes: [arg.hash] },
          files: [{ path: arg.path, status: 'M' }],
          activeIndex: 0,
          title: `${path.basename(arg.path)} (${arg.hash.slice(0, 7)})`,
        });
      }
    ),
    vscode.commands.registerCommand('ideaGit.copyCommitHash', async (hash?: string) => {
      if (typeof hash === 'string' && hash) {
        await vscode.env.clipboard.writeText(hash);
        vscode.window.showInformationMessage(`已复制哈希: ${hash.slice(0, 7)}`);
      }
    })
  );

  const pushEditorTheme = () => {
    const { css } = buildEditorThemeSnapshot();
    diffManager.refreshEditorTheme(css);
    mergeManager.refreshEditorTheme(css);
    pushPanelManager.refreshEditorTheme(css);
    gitPanelProvider.refreshEditorTheme(css);
  };

  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(pushEditorTheme),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration('workbench.colorTheme') ||
        e.affectsConfiguration('editor.fontSize') ||
        e.affectsConfiguration('editor.fontFamily') ||
        e.affectsConfiguration('editor.lineHeight') ||
        e.affectsConfiguration('editor.tabSize') ||
        e.affectsConfiguration('editor.fontLigatures') ||
        e.affectsConfiguration('editor.tokenColorCustomizations')
      ) {
        pushEditorTheme();
      }
    })
  );

  await branchPopup.updateStatusBar();
}

export async function deactivate(): Promise<void> {
  await activeWorktreeOpener?.unregisterCurrentWindow();
  activeWorktreeOpener = undefined;
}
