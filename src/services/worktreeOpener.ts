import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import {
  decideWorktreeOpenStrategy,
  getEditorCliCandidates,
  isPathOpenInOtherWindow,
  normalizeWorktreePath,
  pruneStaleOpenWindows,
  type OpenWindowsRegistry,
  type WorktreeOpenMode,
} from './worktreeOpenStrategy';

const execFileAsync = promisify(execFile);

const OPEN_WINDOWS_KEY = 'ideaGit.openWindowsRegistry';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // EPERM means the process exists under another user/sandbox; ESRCH means dead.
    return code === 'EPERM';
  }
}

async function resolveCanonicalPath(targetPath: string): Promise<string> {
  const resolved = path.resolve(targetPath);
  try {
    return await fs.realpath(resolved);
  } catch {
    return resolved;
  }
}

async function findEditorCliBinary(): Promise<string | undefined> {
  const candidates = getEditorCliCandidates(vscode.env.appRoot, vscode.env.uriScheme);
  for (const candidate of candidates) {
    try {
      await fs.access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // try next candidate
    }
  }
  return undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitUntilWindowUnfocused(timeoutMs: number): Promise<void> {
  if (!vscode.window.state.focused) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let done = false;
    let sub: vscode.Disposable | undefined;
    const finish = () => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      sub?.dispose();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    sub = vscode.window.onDidChangeWindowState((state) => {
      if (!state.focused) {
        finish();
      }
    });
  });
}

export class WorktreeWindowOpener implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly sessionId = vscode.env.sessionId;

  constructor(private readonly globalState: vscode.Memento) {
    void this.registerCurrentWindow();
    this.disposables.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.registerCurrentWindow();
      })
    );
  }

  private getRegistry(): OpenWindowsRegistry {
    const raw = this.globalState.get<OpenWindowsRegistry>(OPEN_WINDOWS_KEY, {});
    return pruneStaleOpenWindows(raw, isPidAlive);
  }

  async registerCurrentWindow(): Promise<void> {
    const folders = await Promise.all(
      (vscode.workspace.workspaceFolders ?? []).map((f) => resolveCanonicalPath(f.uri.fsPath))
    );
    const registry = this.getRegistry();
    registry[this.sessionId] = {
      pid: process.pid,
      folders,
      updatedAt: Date.now(),
    };
    await this.globalState.update(OPEN_WINDOWS_KEY, registry);
  }

  async unregisterCurrentWindow(): Promise<void> {
    const registry = this.getRegistry();
    if (this.sessionId in registry) {
      delete registry[this.sessionId];
      await this.globalState.update(OPEN_WINDOWS_KEY, registry);
    }
  }

  /**
   * Opens a worktree directory:
   * - If already open in the current window -> returns `'alreadyCurrent'`.
   * - If already open in another VS Code window/tab -> focuses that window directly.
   * - If macOS `window.nativeTabs` ("合并窗口") is enabled (in `auto` mode) or `nativeTab` mode
   *   -> appends the worktree as a new native tab at the RIGHT END of the current window's tab bar.
   * - Otherwise -> opens in a regular new VS Code window.
   */
  async open(worktreePath: string): Promise<'opened' | 'alreadyCurrent'> {
    const canonical = await resolveCanonicalPath(worktreePath);
    const normalizedTarget = normalizeWorktreePath(canonical);

    const currentFolders = await Promise.all(
      (vscode.workspace.workspaceFolders ?? []).map((f) => resolveCanonicalPath(f.uri.fsPath))
    );
    const isOpenInCurrentWindow = currentFolders.some(
      (f) => normalizeWorktreePath(f) === normalizedTarget
    );

    const registry = this.getRegistry();
    const isOpenInOtherWindow = isPathOpenInOtherWindow(
      registry,
      this.sessionId,
      normalizedTarget
    );

    const nativeTabsEnabled =
      vscode.workspace.getConfiguration('window').get<boolean>('nativeTabs') === true;
    const openMode = vscode.workspace
      .getConfiguration('ideaGit')
      .get<WorktreeOpenMode>('worktreeOpenMode', 'auto');

    const strategy = decideWorktreeOpenStrategy({
      platform: process.platform,
      nativeTabsEnabled,
      openMode,
      isOpenInCurrentWindow,
      isOpenInOtherWindow,
    });

    if (strategy === 'alreadyCurrent') {
      vscode.window.showInformationMessage('该 Worktree 已在当前窗口中打开。');
      return 'alreadyCurrent';
    }

    if (strategy === 'appendNativeTab') {
      await this.openAppendedNativeTab(canonical);
      return 'opened';
    }

    // 'focusExistingWindow' or 'newWindow'
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(canonical), {
      forceNewWindow: true,
    });
    return 'opened';
  }

  private async openAppendedNativeTab(canonicalPath: string): Promise<void> {
    const cliPath = await findEditorCliBinary();
    if (!cliPath) {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(canonicalPath), {
        forceNewWindow: true,
      });
      await this.tryMergeAllWindowTabs();
      return;
    }

    // Start observing focus loss BEFORE creating the new native tab
    const waitForBlur = waitUntilWindowUnfocused(900);

    try {
      // Appends a brand-new native tab at the RIGHT END of the current window's tab bar
      // via Electron's `lastActiveWindow.addTabbedWindow(newWindow)` without moving/resizing.
      await vscode.commands.executeCommand('workbench.action.newWindowTab');
    } catch {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(canonicalPath), {
        forceNewWindow: true,
      });
      await this.tryMergeAllWindowTabs();
      return;
    }

    // Wait for Electron main to register focus on the newly appended right-most tab
    await waitForBlur;
    await delay(150);

    try {
      const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
      delete cleanEnv.VSCODE_IPC_HOOK_CLI;
      await execFileAsync(cliPath, ['--reuse-window', canonicalPath], {
        env: cleanEnv,
        timeout: 10000,
      });
    } catch {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(canonicalPath), {
        forceNewWindow: true,
      });
      await this.tryMergeAllWindowTabs();
    }
  }

  private async tryMergeAllWindowTabs(): Promise<void> {
    try {
      await delay(250);
      await vscode.commands.executeCommand('workbench.action.mergeAllWindowTabs');
    } catch {
      // ignore if command is unavailable
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    void this.unregisterCurrentWindow();
  }
}
