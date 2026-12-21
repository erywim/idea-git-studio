import fs from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { getGitErrorMessage, GitCli } from '../git/cli';
import { GitOperations, suggestWorktreePath, type OperationCallbacks } from '../git/operations';
import { RepoManager } from '../git/repoManager';
import { buildRemoteLink } from '../git/remoteUrl';
import { findMatchingRemoteBranches } from '../protocol/logFilter';
import type { BranchInfo, TagInfo, WorktreeInfo } from '../protocol/messages';
import { WorkspaceStateService } from './workspaceState';

export interface BranchPopupCallbacks {
  onMutated: () => Promise<void>;
  onCompareWithCurrent: (baseBranch: string, targetBranch: string) => void;
  onShowDiffWithWorking: (branchName: string) => void;
  onOpenPushDialog: () => void;
  openWorktreeFolder?: (worktreePath: string) => Promise<'opened' | 'alreadyCurrent'>;
  buildOpCallbacks: (repoRoot: string) => OperationCallbacks;
}

interface BranchQuickPickItem extends vscode.QuickPickItem {
  action?: 'newBranch' | 'fetch' | 'pull' | 'push' | 'switchRepo';
  branch?: BranchInfo;
  tag?: TagInfo;
  worktree?: WorktreeInfo;
}

export class BranchPopupService implements vscode.Disposable {
  private readonly statusBarItem: vscode.StatusBarItem;

  constructor(
    private readonly cli: GitCli,
    private readonly ops: GitOperations,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService,
    private readonly callbacks: BranchPopupCallbacks
  ) {
    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 98);
    this.statusBarItem.command = 'ideaGit.branchesPopup';
    this.statusBarItem.tooltip = 'IDEA Git 分支弹窗 (Ctrl+Shift+`)';
  }

  async updateStatusBar(): Promise<void> {
    const activeRepo = this.repoManager.getActiveRepo();
    if (!activeRepo) {
      this.statusBarItem.hide();
      return;
    }
    const snap = await this.repoManager.loadSnapshot(
      activeRepo.id,
      this.stateService.getFavorites(activeRepo.id),
      this.stateService.getRecentBranches(activeRepo.id)
    );
    if (!snap) {
      this.statusBarItem.hide();
      return;
    }

    const repos = this.repoManager.getRepos();
    const prefix = repos.length > 1 ? `${snap.repo.name}: ` : '';
    const syncParts: string[] = [];
    if (snap.repo.behind > 0) {
      syncParts.push(`↙${snap.repo.behind}`);
    }
    if (snap.repo.ahead > 0) {
      syncParts.push(`↗${snap.repo.ahead}`);
    }
    const opBadge = snap.repo.operationState ? ` (${snap.repo.operationState.label})` : '';
    const syncSuffix = syncParts.length > 0 ? ` ${syncParts.join(' ')}` : '';

    const displayBranch =
      snap.repo.isDetached &&
      snap.repo.operationState?.kind === 'rebase' &&
      snap.repo.operationState.branch
        ? snap.repo.operationState.branch
        : snap.repo.headBranch;

    this.statusBarItem.text = `$(git-branch) ${prefix}${displayBranch}${syncSuffix}${opBadge}`;
    this.statusBarItem.show();
  }

  async openPopup(): Promise<void> {
    const activeRepo = this.repoManager.getActiveRepo();
    if (!activeRepo) {
      vscode.window.showWarningMessage('当前工作区没有发现 Git 仓库。');
      return;
    }

    const snap = await this.repoManager.loadSnapshot(
      activeRepo.id,
      this.stateService.getFavorites(activeRepo.id),
      this.stateService.getRecentBranches(activeRepo.id)
    );
    if (!snap) {
      return;
    }

    const items: BranchQuickPickItem[] = [
      { label: '$(add) 新建分支...', action: 'newBranch', description: `基于 ${snap.repo.headBranch}` },
      { label: '$(cloud-download) 提取所有远程 (Fetch)', action: 'fetch' },
      { label: '$(repo-pull) 拉取 / 更新项目 (Pull)', action: 'pull' },
      { label: '$(repo-push) 推送 (Push)...', action: 'push' },
    ];

    if (this.repoManager.getRepos().length > 1) {
      items.push({
        label: '$(repo) 切换仓库...',
        action: 'switchRepo',
        description: `当前: ${snap.repo.name}`,
      });
    }

    const linkedWorktrees = snap.worktrees.filter((wt) => !wt.isCurrent && !wt.isBare);
    if (linkedWorktrees.length > 0) {
      items.push({ label: `工作树 Worktrees (${linkedWorktrees.length})`, kind: vscode.QuickPickItemKind.Separator });
      for (const wt of linkedWorktrees) {
        items.push({
          label: `$(window) ${wt.branch || `游离 HEAD (${wt.headHash.slice(0, 7)})`}`,
          description: wt.prunable ? `已失效 · ${wt.path}` : `新窗口打开 · ${path.basename(wt.path)}`,
          detail: wt.path,
          worktree: wt,
        });
      }
    }

    const favs = snap.branches.filter((b) => b.isFavorite);
    if (favs.length > 0) {
      items.push({ label: '收藏分支', kind: vscode.QuickPickItemKind.Separator });
      for (const b of favs) {
        items.push(toBranchPickItem(b, 'star-full'));
      }
    }

    const recent = snap.branches.filter((b) => b.isRecent && !b.isCurrent);
    if (recent.length > 0) {
      items.push({ label: '最近分支', kind: vscode.QuickPickItemKind.Separator });
      for (const b of recent) {
        items.push(toBranchPickItem(b, 'history'));
      }
    }

    const locals = snap.branches.filter((b) => b.type === 'local');
    items.push({ label: `本地分支 (${locals.length})`, kind: vscode.QuickPickItemKind.Separator });
    for (const b of locals) {
      items.push(toBranchPickItem(b, b.isCurrent ? 'check' : 'git-branch'));
    }

    const remotes = snap.branches.filter((b) => b.type === 'remote');
    if (remotes.length > 0) {
      items.push({ label: `远程分支 (${remotes.length})`, kind: vscode.QuickPickItemKind.Separator });
      for (const b of remotes) {
        items.push(toBranchPickItem(b, 'cloud'));
      }
    }

    if (snap.tags.length > 0) {
      items.push({ label: `标签 (${snap.tags.length})`, kind: vscode.QuickPickItemKind.Separator });
      for (const tag of snap.tags.slice(0, 30)) {
        items.push({
          label: `$(tag) ${tag.name}`,
          description: tag.hash.slice(0, 7),
          tag,
        });
      }
    }

    const picked = await vscode.window.showQuickPick(items, {
      title: `Git 分支 — ${snap.repo.name} (${snap.repo.headBranch})`,
      placeHolder: '搜索分支、标签或快捷操作...',
      matchOnDescription: true,
    });

    if (!picked) {
      return;
    }

    if (picked.action === 'fetch') {
      await vscode.commands.executeCommand('ideaGit.fetchAll');
      return;
    }
    if (picked.action === 'pull') {
      await vscode.commands.executeCommand('ideaGit.pull');
      return;
    }
    if (picked.action === 'push') {
      this.callbacks.onOpenPushDialog();
      return;
    }
    if (picked.action === 'newBranch') {
      await this.promptCreateBranch(activeRepo.id, activeRepo.rootPath, snap.repo.headBranch, false);
      return;
    }
    if (picked.action === 'switchRepo') {
      const repoPick = await vscode.window.showQuickPick(
        this.repoManager.getRepos().map((r) => ({ label: r.name, description: r.rootPath, id: r.id })),
        { title: '选择活动 Git 仓库' }
      );
      if (repoPick) {
        this.repoManager.setActiveRepo(repoPick.id);
        await this.callbacks.onMutated();
      }
      return;
    }

    if (picked.worktree) {
      await this.openWorktreeInNewWindow(activeRepo.rootPath, picked.worktree.path);
      return;
    }

    if (picked.branch) {
      await this.openBranchActionMenu(activeRepo.id, activeRepo.rootPath, snap.repo.headBranch, picked.branch);
      return;
    }

    if (picked.tag) {
      const tagAction = await vscode.window.showQuickPick(
        [
          { label: '$(git-branch) 签出标签 (游离 HEAD)', id: 'checkout' },
          { label: '$(add) 从标签新建分支...', id: 'newBranch' },
          { label: '$(copy) 复制标签名', id: 'copy' },
        ],
        { title: `标签: ${picked.tag.name}` }
      );
      if (!tagAction) {
        return;
      }
      if (tagAction.id === 'copy') {
        await vscode.env.clipboard.writeText(picked.tag.name);
      } else if (tagAction.id === 'checkout') {
        await this.ops.checkoutRevision(activeRepo.rootPath, picked.tag.name, this.callbacks.buildOpCallbacks(activeRepo.rootPath));
        await this.callbacks.onMutated();
      } else if (tagAction.id === 'newBranch') {
        await this.promptCreateBranch(activeRepo.id, activeRepo.rootPath, picked.tag.name, false);
      }
    }
  }

  private async openBranchActionMenu(
    repoId: string,
    repoRoot: string,
    currentBranch: string,
    branch: BranchInfo
  ): Promise<void> {
    const actions: Array<vscode.QuickPickItem & { id: string }> = [];

    if (branch.worktreePath) {
      actions.push({
        label: '$(window) 在新窗口中打开 Worktree',
        description: branch.worktreePath,
        id: 'openWorktree',
      });
    }
    if (branch.isCurrent) {
      actions.push({ label: '$(repo-pull) 更新 (拉取 / Rebase)...', id: 'update' });
      actions.push({ label: '$(repo-push) 推送 (Push)...', id: 'push' });
    }
    if (!branch.isCurrent) {
      actions.push({ label: '$(git-branch) 签出 (Checkout)', id: 'checkout' });
      if (!branch.worktreePath) {
        actions.push({ label: '$(new-folder) 创建 Worktree 并在新窗口打开...', id: 'createWorktree' });
      }
      if (branch.type === 'local') {
        actions.push({ label: `$(arrow-down) 更新 '${branch.name}' (不切换分支)`, id: 'updateSelected' });
      }
    }
    actions.push({ label: `$(add) 从 '${branch.name}' 新建分支...`, id: 'newBranchFrom' });
    if (!branch.isCurrent) {
      actions.push({ label: `$(git-compare) 与 '${currentBranch}' 进行比较`, id: 'compare' });
      actions.push({ label: '$(diff) 显示与工作树的差异', id: 'diffWorking' });
      actions.push({ label: `$(git-merge) 将 '${branch.name}' 合并到 '${currentBranch}'`, id: 'merge' });
      actions.push({ label: `$(git-pull-request) 将 '${currentBranch}' 变基到 '${branch.name}'`, id: 'rebase' });
      actions.push({ label: `$(sync) 签出并变基到 '${currentBranch}'`, id: 'checkoutAndRebase' });
    }
    if (branch.type === 'local') {
      actions.push({ label: '$(edit) 重命名...', id: 'rename' });
    }
    if (!branch.isCurrent) {
      actions.push({ label: '$(trash) 删除分支', id: 'delete' });
    }
    actions.push({
      label: branch.isFavorite ? '$(star-empty) 取消收藏' : '$(star-full) 标记为收藏',
      id: 'favorite',
    });
    actions.push({ label: '$(copy) 复制分支名', id: 'copy' });
    actions.push({ label: '$(globe) 在远程仓库中打开', id: 'openRemote' });

    const chosen = await vscode.window.showQuickPick(actions, {
      title: `${branch.name} (${branch.type === 'remote' ? '远程分支' : '本地分支'})`,
    });
    if (!chosen) {
      return;
    }

    const opCb = this.callbacks.buildOpCallbacks(repoRoot);
    try {
      switch (chosen.id) {
        case 'openWorktree':
          if (branch.worktreePath) {
            await this.openWorktreeInNewWindow(repoRoot, branch.worktreePath);
          }
          break;
        case 'createWorktree': {
          const defaultDir = suggestWorktreePath(repoRoot, branch.name);
          const targetPath = await vscode.window.showInputBox({
            title: `创建 Worktree (${branch.name})`,
            prompt: '输入新 Worktree 目录路径（创建完成后将在新 VS Code 窗口中打开）',
            value: defaultDir,
            ignoreFocusOut: true,
            validateInput: (v) => (!v.trim() ? '目录路径不能为空' : undefined),
          });
          if (targetPath?.trim()) {
            const createdPath = await this.ops.createWorktree(repoRoot, {
              targetPath: targetPath.trim(),
              branchName: branch.name,
              branchType: branch.type,
            });
            await this.callbacks.onMutated();
            await this.openWorktreeInNewWindow(repoRoot, createdPath);
          }
          break;
        }
        case 'update':
          await vscode.commands.executeCommand('ideaGit.pull');
          break;
        case 'updateSelected': {
          const result = await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `正在更新分支 ${branch.name}（不切换当前分支）...`,
            },
            () => this.ops.updateBranchWithoutCheckout(repoRoot, branch.name)
          );
          await this.callbacks.onMutated();
          if (result.status === 'updated') {
            const suffix = result.offlineFallback ? '（离线使用本地缓存）' : '';
            vscode.window.showInformationMessage(
              `已更新分支 ${branch.name} (${result.fromHash?.slice(0, 7)} → ${result.toHash?.slice(0, 7)})${suffix}。`
            );
          } else if (result.status === 'up-to-date') {
            const suffix = result.offlineFallback ? '（当前离线，基于本地缓存）' : '';
            vscode.window.showInformationMessage(`分支 ${branch.name} 已是最新${suffix}。`);
          } else if (result.status === 'ahead') {
            vscode.window.showInformationMessage(`分支 ${branch.name} 领先远程，无需更新。`);
          } else if (result.status === 'no-upstream') {
            vscode.window.showWarningMessage(`分支 ${branch.name} 未关联远程跟踪分支，无法直接更新。`);
          } else {
            vscode.window.showWarningMessage(
              `分支 ${branch.name} 与 ${result.remoteName}/${result.remoteBranch} 已分叉，请先签出后再拉取合并或变基。`
            );
          }
          break;
        }
        case 'push':
          this.callbacks.onOpenPushDialog();
          break;
        case 'checkout': {
          const target = await this.ops.checkoutBranch(repoRoot, branch.name, branch.type, opCb);
          await this.stateService.recordRecentBranch(repoId, 'local', target);
          await this.callbacks.onMutated();
          vscode.window.showInformationMessage(`已签出 ${target}。`);
          break;
        }
        case 'newBranchFrom':
          await this.promptCreateBranch(repoId, repoRoot, branch.name, branch.type === 'remote');
          break;
        case 'compare':
          this.callbacks.onCompareWithCurrent(currentBranch, branch.name);
          break;
        case 'diffWorking':
          this.callbacks.onShowDiffWithWorking(branch.name);
          break;
        case 'merge':
          await this.ops.mergeIntoCurrent(repoRoot, branch.name, opCb);
          await this.callbacks.onMutated();
          vscode.window.showInformationMessage(`已将 ${branch.name} 合并到 ${currentBranch}。`);
          break;
        case 'rebase':
          await this.ops.rebaseOnto(repoRoot, branch.name, opCb);
          await this.callbacks.onMutated();
          vscode.window.showInformationMessage(`已将 ${currentBranch} 变基到 ${branch.name}。`);
          break;
        case 'checkoutAndRebase':
          await this.ops.checkoutAndRebaseOntoCurrent(repoRoot, branch.name, branch.type, opCb);
          await this.callbacks.onMutated();
          break;
        case 'rename': {
          const nextName = await vscode.window.showInputBox({
            title: `重命名分支 ${branch.name}`,
            value: branch.name,
            ignoreFocusOut: true,
          });
          if (nextName && nextName.trim() !== branch.name) {
            await this.ops.renameBranch(repoRoot, branch.name, nextName.trim());
            await this.callbacks.onMutated();
          }
          break;
        }
        case 'delete': {
          if (branch.type === 'local') {
            const snap = await this.repoManager.loadSnapshot(repoId, [], []);
            const matchingRemotes = snap
              ? findMatchingRemoteBranches(branch, snap.branches)
              : [];
            const primaryRemote = matchingRemotes[0]?.name;
            if (primaryRemote) {
              const choice = await vscode.window.showWarningMessage(
                `确认删除本地分支 ${branch.name} 吗？检测到对应的远程分支 ${primaryRemote}。`,
                { modal: true },
                '仅删除本地分支',
                '同时删除远程分支'
              );
              if (choice === '仅删除本地分支') {
                await this.ops.deleteBranch(repoRoot, branch.name, 'local', opCb);
                await this.callbacks.onMutated();
                vscode.window.showInformationMessage(`已删除本地分支 ${branch.name}。`);
              } else if (choice === '同时删除远程分支') {
                await this.ops.deleteBranch(repoRoot, branch.name, 'local', opCb);
                try {
                  const remoteRes = await this.ops.deleteBranch(
                    repoRoot,
                    primaryRemote,
                    'remote',
                    opCb
                  );
                  await this.callbacks.onMutated();
                  vscode.window.showInformationMessage(
                    remoteRes.alreadyDeletedOnRemote
                      ? `已删除本地分支 ${branch.name}，并清理远端已不存在的 ${primaryRemote} 引用。`
                      : `已删除本地分支 ${branch.name} 及远程分支 ${primaryRemote}。`
                  );
                } catch (remoteErr) {
                  await this.callbacks.onMutated();
                  vscode.window.showErrorMessage(
                    `已删除本地分支 ${branch.name}，但删除远程分支 ${primaryRemote} 失败：${getGitErrorMessage(remoteErr)}`
                  );
                }
              }
              break;
            }
          }

          const confirm = await vscode.window.showWarningMessage(
            branch.type === 'remote'
              ? `确认删除远程分支 ${branch.name} 吗？此操作会推送删除到远程仓库。`
              : `确认删除本地分支 ${branch.name} 吗？`,
            { modal: true },
            '删除'
          );
          if (confirm === '删除') {
            const delRes = await this.ops.deleteBranch(repoRoot, branch.name, branch.type, opCb);
            await this.callbacks.onMutated();
            vscode.window.showInformationMessage(
              delRes.alreadyDeletedOnRemote
                ? `远程分支 ${branch.name} 在远端已不存在，已清理本地残留引用。`
                : `已删除分支 ${branch.name}。`
            );
          }
          break;
        }
        case 'favorite':
          await this.stateService.toggleFavorite(repoId, branch.type, branch.name);
          await this.callbacks.onMutated();
          break;
        case 'copy':
          await vscode.env.clipboard.writeText(branch.name);
          vscode.window.showInformationMessage(`已复制分支名: ${branch.name}`);
          break;
        case 'openRemote': {
          const res = await this.cli.exec(['remote', 'get-url', branch.remote || 'origin'], {
            cwd: repoRoot,
            silent: true,
            allowNonZero: true,
          });
          const shortName = branch.type === 'remote' ? branch.name.replace(/^[^/]+\//, '') : branch.name;
          const url = buildRemoteLink(res.stdout.trim(), 'branch', shortName);
          if (url) {
            await vscode.env.openExternal(vscode.Uri.parse(url));
          } else {
            vscode.window.showWarningMessage('未能解析远程仓库 Web 链接。');
          }
          break;
        }
      }
    } catch (err) {
      vscode.window.showErrorMessage(`操作失败：${getGitErrorMessage(err)}`);
      await this.callbacks.onMutated();
    }
  }

  async promptCreateBranch(
    repoId: string,
    repoRoot: string,
    baseRef: string,
    fromRemote: boolean
  ): Promise<void> {
    const suggested = fromRemote ? baseRef.replace(/^[^/]+\//, '') : '';
    const name = await vscode.window.showInputBox({
      title: `从 ${baseRef} 新建分支`,
      prompt: '输入新分支名称（创建后自动签出）',
      value: suggested,
      ignoreFocusOut: true,
      validateInput: (v) => (!v.trim() ? '分支名不能为空' : undefined),
    });
    if (!name) {
      return;
    }
    await this.ops.createBranch(
      repoRoot,
      { name: name.trim(), baseRef, checkout: true, fromRemote },
      this.callbacks.buildOpCallbacks(repoRoot)
    );
    await this.stateService.recordRecentBranch(repoId, 'local', name.trim());
    await this.callbacks.onMutated();
    vscode.window.showInformationMessage(`已创建并签出分支 ${name.trim()}。`);
  }

  private async openWorktreeInNewWindow(repoRoot: string, worktreePath: string): Promise<void> {
    const resolved = path.resolve(worktreePath);
    try {
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        throw new Error('not a directory');
      }
    } catch {
      const choice = await vscode.window.showWarningMessage(
        `Worktree 目录不存在：${resolved}。是否清理已失效的 Worktree 记录？`,
        '清理失效 Worktree'
      );
      if (choice === '清理失效 Worktree') {
        await this.ops.pruneWorktrees(repoRoot);
        await this.callbacks.onMutated();
      }
      return;
    }

    if (this.callbacks.openWorktreeFolder) {
      await this.callbacks.openWorktreeFolder(resolved);
      return;
    }

    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(resolved), {
      forceNewWindow: true,
    });
  }

  dispose(): void {
    this.statusBarItem.dispose();
  }
}

function toBranchPickItem(b: BranchInfo, icon: string): BranchQuickPickItem {
  const sync: string[] = [];
  if (b.behind > 0) {
    sync.push(`↙${b.behind}`);
  }
  if (b.ahead > 0) {
    sync.push(`↗${b.ahead}`);
  }
  return {
    label: `$(${icon}) ${b.name}`,
    description: [
      b.isCurrent ? '当前' : '',
      b.worktreePath ? (b.worktreePrunable ? 'Worktree (已失效)' : 'Worktree') : '',
      sync.join(' '),
      b.upstream ? `→ ${b.upstream}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    branch: b,
  };
}
