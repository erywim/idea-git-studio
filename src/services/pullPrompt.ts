import * as vscode from 'vscode';

export type UpdateStrategy = 'merge' | 'rebase';

export async function promptUpdateStrategy(branchName?: string): Promise<UpdateStrategy | undefined> {
  const title = branchName ? `更新项目 / 分支 (${branchName})` : '更新项目 (Update Project)';
  const picked = await vscode.window.showQuickPick<vscode.QuickPickItem & { strategy: UpdateStrategy }>(
    [
      {
        label: '$(git-merge) 拉取并合并 (Pull / Merge)',
        description: 'git pull --no-rebase --autostash',
        detail: '将远程传入更改合并到当前分支，自动临时储藏并恢复本地未提交更改',
        strategy: 'merge',
      },
      {
        label: '$(git-pull-request) 变基拉取 (Rebase)',
        description: 'git pull --rebase --autostash',
        detail: '将当前分支的本地提交变基到远程传入更改之上，自动临时储藏并恢复本地未提交更改',
        strategy: 'rebase',
      },
    ],
    {
      title,
      placeHolder: '选择更新方式：拉取合并 (Merge) 或 变基 (Rebase)',
    }
  );
  return picked?.strategy;
}
