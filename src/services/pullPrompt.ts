import * as vscode from 'vscode';
import type { WorkspaceStateService } from './workspaceState';

export type UpdateStrategy = 'merge' | 'rebase';

export async function promptUpdateStrategy(
  branchName?: string,
  stateService?: WorkspaceStateService
): Promise<UpdateStrategy | undefined> {
  const lastStrategy: UpdateStrategy = stateService?.getPreferences().updateStrategy ?? 'merge';
  const title = branchName ? `更新项目 / 分支 (${branchName})` : '更新项目 (Update Project)';

  const mergeItem = {
    label: '$(git-merge) 拉取并合并 (Pull / Merge)',
    description: lastStrategy === 'merge' ? 'git pull --no-rebase --autostash · 上次使用' : 'git pull --no-rebase --autostash',
    detail: '将远程传入更改合并到当前分支，自动临时储藏并恢复本地未提交更改',
    strategy: 'merge' as const,
  };
  const rebaseItem = {
    label: '$(git-pull-request) 变基拉取 (Rebase)',
    description: lastStrategy === 'rebase' ? 'git pull --rebase --autostash · 上次使用' : 'git pull --rebase --autostash',
    detail: '将当前分支的本地提交变基到远程传入更改之上，自动临时储藏并恢复本地未提交更改',
    strategy: 'rebase' as const,
  };

  const items = lastStrategy === 'rebase' ? [rebaseItem, mergeItem] : [mergeItem, rebaseItem];

  const picked = await vscode.window.showQuickPick<vscode.QuickPickItem & { strategy: UpdateStrategy }>(
    items,
    {
      title,
      placeHolder: '选择更新方式：拉取合并 (Merge) 或 变基 (Rebase)',
    }
  );
  if (picked && stateService) {
    await stateService.updatePreferences({ updateStrategy: picked.strategy });
  }
  return picked?.strategy;
}
