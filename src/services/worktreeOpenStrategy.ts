import path from 'node:path';

export type WorktreeOpenMode = 'auto' | 'nativeTab' | 'newWindow';

export type WorktreeOpenStrategy =
  | 'alreadyCurrent'
  | 'focusExistingWindow'
  | 'appendNativeTab'
  | 'newWindow';

export interface OpenWindowRecord {
  pid: number;
  folders: string[];
  updatedAt: number;
}

export type OpenWindowsRegistry = Record<string, OpenWindowRecord>;

/**
 * Decides how a worktree folder should be opened:
 * - Already open in current window -> no-op notify
 * - Already open in another VS Code window/tab -> focus that existing window directly
 * - On macOS with `window.nativeTabs` enabled (in `auto` mode) or `nativeTab` mode
 *   -> append as a new native tab at the right end of the current window's tab bar
 * - Otherwise -> open in a regular new VS Code window
 */
export function decideWorktreeOpenStrategy(input: {
  platform: NodeJS.Platform;
  nativeTabsEnabled: boolean;
  openMode: WorktreeOpenMode;
  isOpenInCurrentWindow: boolean;
  isOpenInOtherWindow: boolean;
}): WorktreeOpenStrategy {
  if (input.isOpenInCurrentWindow) {
    return 'alreadyCurrent';
  }
  if (input.isOpenInOtherWindow) {
    return 'focusExistingWindow';
  }
  if (input.platform === 'darwin') {
    if (input.openMode === 'nativeTab') {
      return 'appendNativeTab';
    }
    if (input.openMode === 'auto' && input.nativeTabsEnabled) {
      return 'appendNativeTab';
    }
  }
  return 'newWindow';
}

export function normalizeWorktreePath(targetPath: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = path.resolve(targetPath);
  const stripped = resolved.length > 1 ? resolved.replace(/[\\/]+$/, '') : resolved;
  return platform === 'win32' || platform === 'darwin' ? stripped.toLowerCase() : stripped;
}

export function getEditorCliCandidates(appRoot: string, uriScheme?: string): string[] {
  const binDir = path.join(appRoot, 'bin');
  const schemeMap: Record<string, string> = {
    vscode: 'code',
    'vscode-insiders': 'code-insiders',
    'vscode-exploration': 'code-exploration',
    vscodium: 'codium',
    cursor: 'cursor',
    windsurf: 'windsurf',
    trae: 'trae',
  };

  const names: string[] = [];
  if (uriScheme) {
    const mapped = schemeMap[uriScheme.toLowerCase()];
    if (mapped) {
      names.push(mapped);
    }
    names.push(uriScheme);
  }
  names.push('code', 'code-insiders', 'cursor', 'codium', 'windsurf');

  const uniqueNames = [...new Set(names.filter(Boolean))];
  return uniqueNames.map((name) => path.join(binDir, name));
}

export function pruneStaleOpenWindows(
  registry: OpenWindowsRegistry,
  isPidAlive: (pid: number) => boolean
): OpenWindowsRegistry {
  const next: OpenWindowsRegistry = {};
  for (const [sessionId, record] of Object.entries(registry)) {
    if (
      record &&
      typeof record.pid === 'number' &&
      record.pid > 0 &&
      Array.isArray(record.folders) &&
      isPidAlive(record.pid)
    ) {
      next[sessionId] = record;
    }
  }
  return next;
}

export function isPathOpenInOtherWindow(
  registry: OpenWindowsRegistry,
  currentSessionId: string,
  normalizedTargetPath: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  for (const [sessionId, record] of Object.entries(registry)) {
    if (sessionId === currentSessionId) {
      continue;
    }
    if (record.folders.some((f) => normalizeWorktreePath(f, platform) === normalizedTargetPath)) {
      return true;
    }
  }
  return false;
}
