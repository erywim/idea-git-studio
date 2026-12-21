import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  decideWorktreeOpenStrategy,
  getEditorCliCandidates,
  isPathOpenInOtherWindow,
  normalizeWorktreePath,
  pruneStaleOpenWindows,
} from '../../src/services/worktreeOpenStrategy';

describe('worktreeOpenStrategy (macOS nativeTabs / merged window detection)', () => {
  it('appends as native tab on macOS when window.nativeTabs is enabled in auto mode', () => {
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'darwin',
        nativeTabsEnabled: true,
        openMode: 'auto',
        isOpenInCurrentWindow: false,
        isOpenInOtherWindow: false,
      }),
      'appendNativeTab'
    );
  });

  it('opens a regular new window when window.nativeTabs is false in auto mode or on non-macOS', () => {
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'darwin',
        nativeTabsEnabled: false,
        openMode: 'auto',
        isOpenInCurrentWindow: false,
        isOpenInOtherWindow: false,
      }),
      'newWindow'
    );
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'linux',
        nativeTabsEnabled: true,
        openMode: 'auto',
        isOpenInCurrentWindow: false,
        isOpenInOtherWindow: false,
      }),
      'newWindow'
    );
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'darwin',
        nativeTabsEnabled: true,
        openMode: 'newWindow',
        isOpenInCurrentWindow: false,
        isOpenInOtherWindow: false,
      }),
      'newWindow'
    );
  });

  it('focuses existing window directly instead of creating an orphan empty tab when already open', () => {
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'darwin',
        nativeTabsEnabled: true,
        openMode: 'auto',
        isOpenInCurrentWindow: false,
        isOpenInOtherWindow: true,
      }),
      'focusExistingWindow'
    );
    assert.equal(
      decideWorktreeOpenStrategy({
        platform: 'darwin',
        nativeTabsEnabled: true,
        openMode: 'auto',
        isOpenInCurrentWindow: true,
        isOpenInOtherWindow: false,
      }),
      'alreadyCurrent'
    );
  });

  it('prunes dead PIDs and matches open folders across other active windows', () => {
    const pruned = pruneStaleOpenWindows(
      {
        s1: { pid: 1001, folders: ['/Users/dev/repo-a/'], updatedAt: 1 },
        s2: { pid: 9999, folders: ['/Users/dev/repo-stale'], updatedAt: 1 },
      },
      (pid) => pid === 1001
    );
    assert.deepEqual(Object.keys(pruned), ['s1']);
    assert.equal(
      isPathOpenInOtherWindow(pruned, 's-current', normalizeWorktreePath('/Users/dev/repo-a', 'darwin'), 'darwin'),
      true
    );
    assert.equal(
      isPathOpenInOtherWindow(pruned, 's1', normalizeWorktreePath('/Users/dev/repo-a', 'darwin'), 'darwin'),
      false
    );
  });

  it('resolves CLI candidates prioritizing the active editor uriScheme', () => {
    const vscodeBins = getEditorCliCandidates('/Applications/VSCode.app/Contents/Resources/app', 'vscode');
    assert.equal(vscodeBins[0], path.join('/Applications/VSCode.app/Contents/Resources/app', 'bin', 'code'));

    const cursorBins = getEditorCliCandidates('/Applications/Cursor.app/Contents/Resources/app', 'cursor');
    assert.equal(cursorBins[0], path.join('/Applications/Cursor.app/Contents/Resources/app', 'bin', 'cursor'));
  });
});
