import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangedFile,
  CommitPanelToExtMessage,
  ExtToCommitPanelMessage,
  RepoInfo,
  RepoOperationState,
  ShelfEntry,
  StashEntry,
  UiPreferences,
  WorkingStatusPayload,
} from '@protocol/messages';
import { getVsCodeApi } from '../../vscodeApi';
import { ContextMenu, type ContextMenuEntry, type ContextMenuState } from '../common/ContextMenu';
import { FileTree } from '../common/FileTree';
import { GlobalTooltip } from '../common/GlobalTooltip';
import { Modal } from '../common/Modal';
import { Popover } from '../common/Popover';
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconCollapseAll,
  IconCompare,
  IconDoubleChevronRight,
  IconExpandAll,
  IconEye,
  IconHistory,
  IconPlus,
  IconPull,
  IconPush,
  IconRefreshDual,
  IconRevert,
  IconShelve,
  IconStash,
  IconWarningTriangle,
} from '../icons/IdeaIcons';

const vscode = getVsCodeApi();
const post = (msg: CommitPanelToExtMessage) => vscode.postMessage(msg);

function formatOperationLabel(op: RepoOperationState, isEn: boolean): string {
  const progress = op.step && op.totalSteps ? ` (${op.step}/${op.totalSteps})` : '';
  const branch = op.branch ? ` ${op.branch}` : '';
  switch (op.kind) {
    case 'rebase':
      return isEn ? `Rebasing${branch}${progress}` : `正在变基${branch}${progress}`;
    case 'merge':
      return isEn ? `Merging${branch}` : `正在合并${branch}`;
    case 'cherry-pick':
      return isEn ? 'Cherry-picking' : '正在拣选 (Cherry-Pick)';
    case 'revert':
      return isEn ? 'Reverting' : '正在还原 (Revert)';
  }
}

export const CommitPanelApp: React.FC = () => {
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [activeRepoId, setActiveRepoId] = useState('');
  const [status, setStatus] = useState<WorkingStatusPayload | null>(null);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [shelves, setShelves] = useState<ShelfEntry[]>([]);
  const [groupByDir, setGroupByDir] = useState(true);
  const [compactMiddlePackages, setCompactMiddlePackages] = useState(true);
  const [language, setLanguage] = useState<'zh-CN' | 'en'>('zh-CN');

  const [activeTab, setActiveTab] = useState<'commit' | 'shelf' | 'stash'>('commit');
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  const [selectedFile, setSelectedFile] = useState<{ file: ChangedFile; staged: boolean } | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [expandSig, setExpandSig] = useState(0);
  const [collapseSig, setCollapseSig] = useState(0);

  // Toolbar view options popover
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false);
  const viewOptionsBtnRef = useRef<HTMLButtonElement>(null);

  // Composer state
  const [commitMessage, setCommitMessage] = useState('');
  const [amend, setAmend] = useState(false);
  const [signOff, setSignOff] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyBtnRef = useRef<HTMLButtonElement>(null);

  // Stash / Shelf / Changelist UI state
  const [expandedStashes, setExpandedStashes] = useState<Set<number>>(new Set());
  const [expandedShelves, setExpandedShelves] = useState<Set<string>>(new Set());
  const [stashModalOpen, setStashModalOpen] = useState(false);
  const [stashMsg, setStashMsg] = useState('');
  const [stashIncludeUntracked, setStashIncludeUntracked] = useState(true);
  const [stashKeepIndex, setStashKeepIndex] = useState(false);

  const [shelfModalOpen, setShelfModalOpen] = useState(false);
  const [shelfName, setShelfName] = useState('');

  const [changelistModalOpen, setChangelistModalOpen] = useState(false);
  const [newClName, setNewClName] = useState('');
  const [conflictsModalOpen, setConflictsModalOpen] = useState(false);
  const [rollbackModal, setRollbackModal] = useState<{
    title: string;
    files: ChangedFile[];
    checked: Set<string>;
    deleteAdded: boolean;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<{ level: 'info' | 'warning' | 'error'; message: string } | null>(null);
  const [opBusy, setOpBusy] = useState(false);
  const [showProgressBar, setShowProgressBar] = useState(false);
  const progressStartRef = useRef<number>(0);
  const progressHideTimerRef = useRef<number | undefined>(undefined);
  const toastTimerRef = useRef<number | undefined>(undefined);

  const isEn = language === 'en';
  const formatSectionCount = (n: number) => (isEn ? `${n} ${n === 1 ? 'FILE' : 'FILES'}` : `${n} 个文件`);
  const formatFolderCount = (n: number) => (isEn ? `${n} ${n === 1 ? 'file' : 'files'}` : `${n} 个文件`);

  const showToast = (level: 'info' | 'warning' | 'error', message: string) => {
    setToast({ level, message });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtToCommitPanelMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'init':
          setRepos(msg.repos);
          setActiveRepoId(msg.activeRepoId);
          setStatus(msg.status);
          setStashes(msg.stashes);
          setShelves(msg.shelves);
          setGroupByDir(msg.preferences.groupFilesByDirectory);
          setCompactMiddlePackages(msg.preferences.compactMiddlePackages);
          setLanguage(msg.preferences.language);
          // Default-check all tracked changed files (IDEA Commit default behavior)
          setCheckedPaths(
            new Set([
              ...msg.status.stagedFiles.map((f) => f.path),
              ...msg.status.unstagedFiles.map((f) => f.path),
            ])
          );
          break;
        case 'statusUpdated':
          setStatus(msg.status);
          setStashes(msg.stashes);
          setShelves(msg.shelves);
          setCheckedPaths((prev) => {
            const valid = new Set([
              ...msg.status.stagedFiles.map((f) => f.path),
              ...msg.status.unstagedFiles.map((f) => f.path),
              ...msg.status.untrackedFiles.map((f) => f.path),
            ]);
            const next = new Set<string>();
            for (const p of prev) {
              if (valid.has(p)) {
                next.add(p);
              }
            }
            // Auto-check newly modified tracked files if none currently checked
            if (next.size === 0) {
              for (const f of [...msg.status.stagedFiles, ...msg.status.unstagedFiles]) {
                next.add(f.path);
              }
            }
            return next;
          });
          break;
        case 'stashFilesLoaded':
          setStashes((prev) =>
            prev.map((s) => (s.index === msg.index ? { ...s, files: msg.files } : s))
          );
          break;
        case 'prefillCommitMessage':
          setCommitMessage(msg.message);
          break;
        case 'openConflictsModal':
          setActiveTab('commit');
          setConflictsModalOpen(true);
          break;
        case 'loading':
          setOpBusy(msg.busy);
          break;
        case 'toast':
          showToast(msg.level, msg.message);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Combined tracked changed files for IDEA Changelist mode
  useEffect(() => {
    if (opBusy) {
      window.clearTimeout(progressHideTimerRef.current);
      if (!showProgressBar) {
        progressStartRef.current = Date.now();
        setShowProgressBar(true);
      }
      return;
    }
    if (showProgressBar) {
      const elapsed = Date.now() - progressStartRef.current;
      const remain = Math.max(0, 450 - elapsed);
      progressHideTimerRef.current = window.setTimeout(() => setShowProgressBar(false), remain);
    }
  }, [opBusy, showProgressBar]);

  const combinedTrackedFiles = useMemo(() => {
    if (!status) {
      return [];
    }
    const map = new Map<string, ChangedFile>();
    for (const f of status.stagedFiles) {
      map.set(f.path, { ...f, staged: true });
    }
    for (const f of status.unstagedFiles) {
      const existing = map.get(f.path);
      if (existing) {
        map.set(f.path, { ...existing, unstaged: true });
      } else {
        map.set(f.path, { ...f, unstaged: true });
      }
    }
    return [...map.values()];
  }, [status]);

  const toggleCheck = (paths: string[], checked: boolean) => {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (checked) {
          next.add(p);
        } else {
          next.delete(p);
        }
      }
      return next;
    });
  };

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleAmendToggle = (checked: boolean) => {
    setAmend(checked);
    if (checked && !commitMessage.trim() && status?.lastCommitMessage) {
      setCommitMessage(status.lastCommitMessage);
    }
  };

  const handleCommit = (andPush: boolean) => {
    if (!status || !commitMessage.trim()) {
      showToast('warning', '请先填写提交消息');
      return;
    }
    const useStaging = status.mode === 'staging';
    const paths = [...checkedPaths];
    if (!useStaging && paths.length === 0 && !amend) {
      showToast('warning', '请至少勾选一个要提交的文件');
      return;
    }
    if (useStaging && status.stagedFiles.length === 0 && !amend) {
      showToast('warning', '暂存区没有文件，请先暂存更改');
      return;
    }

    post({
      type: 'commit',
      message: commitMessage.trim(),
      paths,
      amend,
      signOff,
      andPush,
      useStaging,
    });
    setCommitMessage('');
    setAmend(false);
  };

  const openFileMenu = (e: React.MouseEvent, file: ChangedFile, list: ChangedFile[], idx: number, staged: boolean) => {
    const items: ContextMenuEntry[] = [
      ...(file.status === 'U'
        ? [
            {
              id: 'mergeThreePane',
              label: '三栏合并编辑器 (Merge)...',
              onClick: () => post({ type: 'openMergeEditor', path: file.path }),
            },
            {
              id: 'acceptYours',
              label: '接受本地更改 (Accept Yours)',
              onClick: () => post({ type: 'resolveConflictSide', paths: [file.path], side: 'ours' }),
            },
            {
              id: 'acceptTheirs',
              label: '接受传入更改 (Accept Theirs)',
              onClick: () => post({ type: 'resolveConflictSide', paths: [file.path], side: 'theirs' }),
            },
            { type: 'separator' as const },
          ]
        : []),
      {
        id: 'diff',
        label: '显示差异 (IDEA Diff)',
        shortcut: '⌘D',
        onClick: () => post({ type: 'openDiff', file, files: list, activeIndex: idx, staged }),
      },
      {
        id: 'nativeDiff',
        label: '在 VS Code 原生 Diff 中打开',
        onClick: () => post({ type: 'openNativeDiff', file, staged }),
      },
      { id: 'open', label: '编辑源文件', onClick: () => post({ type: 'openFile', path: file.path }) },
      { type: 'separator' },
      ...(status?.mode === 'staging' || status?.repo.operationState
        ? staged
          ? [{ id: 'unstage', label: '取消暂存 (Unstage)', onClick: () => post({ type: 'unstageFiles', paths: [file.path] }) }]
          : [
              {
                id: 'stage',
                label: file.status === 'U' ? '标记冲突已解决 (git add)' : '暂存文件 (git add)',
                onClick: () => post({ type: 'stageFiles', paths: [file.path] }),
              },
            ]
        : []),
      ...(status?.mode === 'changelists' && file.status !== '?' && status.changelists.length > 1
        ? status.changelists
            .filter((cl) => cl.id !== file.changelistId)
            .map((cl) => ({
              id: `move-${cl.id}`,
              label: `移动到更改列表 '${cl.name}'`,
              onClick: () =>
                post({ type: 'moveFilesToChangelist', paths: [file.path], changelistId: cl.id }),
            }))
        : []),
      {
        id: 'shelve',
        label: '搁置此文件更改...',
        onClick: () => {
          setCheckedPaths(new Set([file.path]));
          setShelfName(`搁置 ${file.path.split('/').pop()}`);
          setShelfModalOpen(true);
        },
      },
      {
        id: 'copyPatch',
        label: '复制为 Patch 到剪贴板',
        onClick: () =>
          post({ type: 'createPatchFromWorking', paths: [file.path], copyToClipboard: true }),
      },
      {
        id: 'patch',
        label: '创建补丁文件...',
        onClick: () => post({ type: 'createPatchFromWorking', paths: [file.path] }),
      },
      { type: 'separator' },
      {
        id: 'rollback',
        label: file.status === '?' ? '删除未跟踪文件...' : '回滚更改 (Rollback)...',
        danger: true,
        onClick: () => openRollbackModal([file.path], file.status === '?' ? '删除未跟踪文件' : undefined),
      },
    ];
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const openRollbackModal = (paths: string[], title?: string) => {
    if (!status || paths.length === 0) {
      return;
    }
    const byPath = new Map<string, ChangedFile>();
    for (const f of [
      ...status.conflictedFiles,
      ...status.stagedFiles,
      ...status.unstagedFiles,
      ...status.untrackedFiles,
    ]) {
      if (!byPath.has(f.path)) {
        byPath.set(f.path, f);
      }
    }
    const uniquePaths = [...new Set(paths)];
    const files: ChangedFile[] = uniquePaths
      .map((p) => byPath.get(p))
      .filter((f): f is ChangedFile => Boolean(f));
    if (files.length === 0) {
      return;
    }
    const allUntracked = files.every((f) => f.status === '?');
    setRollbackModal({
      title: title || (isEn ? 'Rollback Changes' : '回滚更改 (Rollback)'),
      files,
      checked: new Set(files.map((f) => f.path)),
      deleteAdded: allUntracked,
    });
  };

  const openFolderMenu = (
    e: React.MouseEvent,
    folderLabel: string,
    descendantPaths: string[],
    staged: boolean
  ) => {
    if (descendantPaths.length === 0) {
      return;
    }
    const items: ContextMenuEntry[] = [
      ...(staged
        ? [
            {
              id: 'unstageFolder',
              label: `取消暂存目录 (${descendantPaths.length} 个文件)`,
              onClick: () => post({ type: 'unstageFiles', paths: descendantPaths }),
            },
          ]
        : [
            {
              id: 'stageFolder',
              label: `暂存目录 (${descendantPaths.length} 个文件)`,
              onClick: () => post({ type: 'stageFiles', paths: descendantPaths }),
            },
          ]),
      {
        id: 'shelveFolder',
        label: `搁置目录更改...`,
        onClick: () => {
          setCheckedPaths(new Set(descendantPaths));
          setShelfName(`搁置 ${folderLabel}`);
          setShelfModalOpen(true);
        },
      },
      { type: 'separator' },
      {
        id: 'rollbackFolder',
        label: `回滚目录 '${folderLabel}' (${descendantPaths.length} 个文件)...`,
        danger: true,
        onClick: () => openRollbackModal(descendantPaths, `回滚目录 — ${folderLabel}`),
      },
    ];
    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  if (!status) {
    return (
      <div className="ig-commit-shell">
        <div className="ig-empty-state">未在当前工作区检测到 Git 仓库</div>
      </div>
    );
  }

  const totalChanged =
    combinedTrackedFiles.length + status.untrackedFiles.length + status.conflictedFiles.length;

  const allDiffableFiles = [...combinedTrackedFiles, ...status.untrackedFiles];

  const handleOpenSelectedDiff = () => {
    if (selectedFile) {
      const list = selectedFile.staged ? status.stagedFiles : allDiffableFiles;
      const idx = Math.max(
        0,
        list.findIndex((f) => f.path === selectedFile.file.path)
      );
      post({
        type: 'openDiff',
        file: selectedFile.file,
        files: list.length > 0 ? list : [selectedFile.file],
        activeIndex: idx,
        staged: selectedFile.staged,
      });
      return;
    }
    if (allDiffableFiles.length > 0) {
      post({
        type: 'openDiff',
        file: allDiffableFiles[0],
        files: allDiffableFiles,
        activeIndex: 0,
        staged: false,
      });
    }
  };

  const handleShelveOrStashQuickAction = () => {
    if (status.mode === 'changelists' && checkedPaths.size > 0) {
      setShelfName('');
      setShelfModalOpen(true);
    } else if (totalChanged > 0) {
      setStashMsg('');
      setStashModalOpen(true);
    }
  };

  const opState = status.repo.operationState;

  return (
    <div className="ig-commit-shell">
      {/* Segmented Pill Top Tabs: Commit | Shelf | Stash */}
      <div className="ig-commit-tabs">
        <button
          type="button"
          className={`ig-commit-tab${activeTab === 'commit' ? ' active' : ''}`}
          onClick={() => setActiveTab('commit')}
        >
          <span>{isEn ? 'Commit' : '提交'}</span>
        </button>
        <button
          type="button"
          className={`ig-commit-tab${activeTab === 'shelf' ? ' active' : ''}`}
          onClick={() => setActiveTab('shelf')}
        >
          <span>{isEn ? 'Shelf' : '搁置'}</span>
          {shelves.length > 0 && <span className="ig-commit-tab-badge">{shelves.length}</span>}
        </button>
        <button
          type="button"
          className={`ig-commit-tab${activeTab === 'stash' ? ' active' : ''}`}
          onClick={() => setActiveTab('stash')}
        >
          <span>{isEn ? 'Stash' : '储藏'}</span>
          {stashes.length > 0 && <span className="ig-commit-tab-badge">{stashes.length}</span>}
        </button>

        <div style={{ flex: 1 }} />

        {repos.length > 1 && (
          <select
            className="ig-select"
            style={{ maxWidth: 112, height: 24 }}
            value={activeRepoId}
            onChange={(e) => post({ type: 'selectRepo', repoId: e.target.value })}
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {showProgressBar && (
        <div className="ig-progress-track" aria-label="正在执行 Git 操作">
          <div className="ig-progress-bar" />
        </div>
      )}

      {/* Operation Banner (Rebase / Merge / Cherry-pick in progress) */}
      {opState && (
        <div className="ig-commit-op-banner">
          <IconWarningTriangle size={16} />
          <span className="ig-commit-op-text" title={formatOperationLabel(opState, isEn)}>
            {formatOperationLabel(opState, isEn)}
          </span>
          <div className="ig-commit-op-actions">
            <button
              type="button"
              className="ig-op-sq-btn continue"
              disabled={opState.conflictedCount > 0}
              title={
                opState.conflictedCount > 0
                  ? isEn
                    ? 'Resolve all conflicts before continuing'
                    : '请先解决所有冲突后再继续'
                  : isEn
                    ? 'Continue'
                    : '继续 (Continue)'
              }
              onClick={() => post({ type: 'operationControl', action: 'continue' })}
            >
              <IconDoubleChevronRight size={14} />
            </button>
            <button
              type="button"
              className="ig-op-sq-btn abort"
              title={isEn ? 'Abort' : '中止 (Abort)'}
              onClick={() => post({ type: 'operationControl', action: 'abort' })}
            >
              <IconClose size={13} />
            </button>
          </div>
        </div>
      )}

      {activeTab === 'commit' && (
        <>
          {/* Compact JetBrains-Style Action Toolbar */}
          <div className="ig-commit-toolbar">
            <button
              type="button"
              className="ig-icon-btn"
              title={isEn ? 'Refresh' : '刷新状态'}
              onClick={() => post({ type: 'refresh' })}
            >
              <IconRefreshDual size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={checkedPaths.size === 0 && !selectedFile}
              title={isEn ? 'Rollback changes...' : '回滚更改 (Rollback)...'}
              onClick={() => {
                const targets =
                  checkedPaths.size > 0
                    ? [...checkedPaths]
                    : selectedFile
                      ? [selectedFile.file.path]
                      : [];
                openRollbackModal(targets);
              }}
            >
              <IconRevert size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={totalChanged === 0}
              title={
                status.mode === 'changelists' && checkedPaths.size > 0
                  ? isEn
                    ? 'Shelve selected changes'
                    : '搁置已勾选更改 (Shelve)'
                  : isEn
                    ? 'Stash changes'
                    : '储藏当前更改 (Stash)'
              }
              onClick={handleShelveOrStashQuickAction}
            >
              <IconShelve size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={allDiffableFiles.length === 0 && !selectedFile}
              title={isEn ? 'Show Diff' : '显示差异 (IDEA Diff)'}
              onClick={handleOpenSelectedDiff}
            >
              <IconCompare size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn ig-pull-btn"
              title={
                status.repo.behind > 0
                  ? isEn
                    ? `Pull / Update Project (${status.repo.behind} behind)`
                    : `拉取 / 更新项目 (落后 ${status.repo.behind} 个提交)`
                  : isEn
                    ? 'Pull / Update Project'
                    : '拉取 / 更新项目 (Pull)'
              }
              onClick={() => post({ type: 'pull' })}
            >
              <IconPull size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn ig-push-btn"
              title={
                status.repo.ahead > 0
                  ? isEn
                    ? `Push (${status.repo.ahead} outgoing)`
                    : `推送 (${status.repo.ahead} 个待推送提交)`
                  : isEn
                    ? 'Push'
                    : '推送 (Push)'
              }
              onClick={() => post({ type: 'push' })}
            >
              <IconPush size={15} />
            </button>

            <div style={{ flex: 1 }} />

            <button
              ref={viewOptionsBtnRef}
              type="button"
              className={`ig-icon-btn${viewOptionsOpen ? ' active' : ''}`}
              title={isEn ? 'View Options' : '视图与模式选项'}
              onClick={() => setViewOptionsOpen((v) => !v)}
            >
              <IconEye size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title={isEn ? 'Expand All' : '全部展开'}
              onClick={() => {
                setCollapsedSections(new Set());
                setExpandSig((n) => n + 1);
              }}
            >
              <IconExpandAll size={15} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title={isEn ? 'Collapse All' : '全部收起'}
              onClick={() => setCollapseSig((n) => n + 1)}
            >
              <IconCollapseAll size={15} />
            </button>

            <Popover
              anchorEl={viewOptionsBtnRef.current}
              open={viewOptionsOpen}
              onClose={() => setViewOptionsOpen(false)}
              align="right"
            >
              <div className="ig-popover-section-label">{isEn ? 'Group By' : '显示选项'}</div>
              <button
                type="button"
                className="ig-popover-item"
                onClick={() => {
                  const next = !groupByDir;
                  setGroupByDir(next);
                  post({
                    type: 'updatePreferences',
                    patch: { groupFilesByDirectory: next } as Partial<UiPreferences>,
                  });
                }}
              >
                <span className="ig-popover-check">{groupByDir ? <IconCheck size={12} /> : null}</span>
                <span>{isEn ? 'Directory' : '按目录分组'}</span>
              </button>
              <button
                type="button"
                className="ig-popover-item"
                disabled={!groupByDir}
                onClick={() => {
                  const next = !compactMiddlePackages;
                  setCompactMiddlePackages(next);
                  post({
                    type: 'updatePreferences',
                    patch: { compactMiddlePackages: next } as Partial<UiPreferences>,
                  });
                }}
              >
                <span className="ig-popover-check">
                  {compactMiddlePackages ? <IconCheck size={12} /> : null}
                </span>
                <span>{isEn ? 'Compact Middle Packages' : '压缩空中间目录'}</span>
              </button>

              <div className="ig-ctx-sep" />
              <div className="ig-popover-section-label">{isEn ? 'Commit Mode' : '提交模式'}</div>
              <button
                type="button"
                className="ig-popover-item"
                onClick={() => {
                  post({ type: 'setViewMode', mode: 'changelists' });
                  setViewOptionsOpen(false);
                }}
              >
                <span className="ig-popover-check">
                  {status.mode === 'changelists' ? <IconCheck size={12} /> : null}
                </span>
                <span>{isEn ? 'Changelists' : '更改列表 (Changelists)'}</span>
              </button>
              <button
                type="button"
                className="ig-popover-item"
                onClick={() => {
                  post({ type: 'setViewMode', mode: 'staging' });
                  setViewOptionsOpen(false);
                }}
              >
                <span className="ig-popover-check">
                  {status.mode === 'staging' ? <IconCheck size={12} /> : null}
                </span>
                <span>{isEn ? 'Staging Area' : '暂存区 (Staging Area)'}</span>
              </button>

              <div className="ig-ctx-sep" />
              <div className="ig-popover-section-label">{isEn ? 'Actions' : '快捷操作'}</div>
              {status.mode === 'changelists' && (
                <button
                  type="button"
                  className="ig-popover-item"
                  onClick={() => {
                    setViewOptionsOpen(false);
                    setNewClName('');
                    setChangelistModalOpen(true);
                  }}
                >
                  <span className="ig-popover-check">
                    <IconPlus size={12} color="var(--ig-fg-muted)" />
                  </span>
                  <span>{isEn ? 'New Changelist...' : '新建更改列表...'}</span>
                </button>
              )}
              <button
                type="button"
                className="ig-popover-item"
                disabled={totalChanged === 0}
                onClick={() => {
                  setViewOptionsOpen(false);
                  setStashMsg('');
                  setStashModalOpen(true);
                }}
              >
                <span className="ig-popover-check">
                  <IconStash size={12} color="var(--ig-fg-muted)" />
                </span>
                <span>{isEn ? 'Stash Changes...' : '储藏当前更改 (Stash)...'}</span>
              </button>
              <button
                type="button"
                className="ig-popover-item"
                disabled={checkedPaths.size === 0}
                onClick={() => {
                  setViewOptionsOpen(false);
                  setShelfName('');
                  setShelfModalOpen(true);
                }}
              >
                <span className="ig-popover-check">
                  <IconShelve size={12} color="var(--ig-fg-muted)" />
                </span>
                <span>{isEn ? 'Shelve Selected...' : '搁置已勾选更改 (Shelve)...'}</span>
              </button>
            </Popover>
          </div>

          {/* Changes Tree Area */}
          <div className="ig-commit-tree-scroll">
            {/* Conflicted Files */}
            {status.conflictedFiles.length > 0 && (
              <div className="ig-section-block conflict-block">
                <div
                  className="ig-section-header"
                  onClick={() => toggleSection('conflicts')}
                >
                  <input
                    type="checkbox"
                    className="ig-checkbox"
                    checked={false}
                    disabled
                    title={isEn ? 'Resolve conflicts before committing' : '请先解决冲突后再提交'}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => {}}
                  />
                  <span className="ig-section-chevron">
                    {collapsedSections.has('conflicts') ? (
                      <IconChevronRight size={12} />
                    ) : (
                      <IconChevronDown size={12} />
                    )}
                  </span>
                  <span className="ig-section-title">
                    {isEn ? 'MERGE CONFLICTS' : '合并冲突'}
                  </span>
                  <span className="ig-section-count">
                    {formatSectionCount(status.conflictedFiles.length)}
                  </span>
                  <button
                    type="button"
                    className="ig-section-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConflictsModalOpen(true);
                    }}
                  >
                    {isEn ? 'RESOLVE' : '解决冲突'}
                  </button>
                </div>
                {!collapsedSections.has('conflicts') && (
                  <FileTree
                    variant="commit"
                    files={status.conflictedFiles}
                    groupByDirectory={groupByDir}
                    compactMiddlePackages={compactMiddlePackages}
                    selectedPath={selectedFile?.file.path}
                    showStatusBadge
                    formatFileCount={formatFolderCount}
                    onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                    onDoubleClickFile={(f) => post({ type: 'openMergeEditor', path: f.path })}
                    onContextMenuFile={(e, f, idx) =>
                      openFileMenu(e, f, status.conflictedFiles, idx, false)
                    }
                    onContextMenuFolder={(e, folderLabel, paths) =>
                      openFolderMenu(e, folderLabel, paths, false)
                    }
                    renderFileActions={(f) => (
                      <>
                        <button
                          type="button"
                          className="ig-mini-btn"
                          title={isEn ? 'Mark as resolved (git add)' : '标记为已解决 (git add)'}
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'stageFiles', paths: [f.path] });
                          }}
                        >
                          {isEn ? 'Mark Resolved' : '已解决'}
                        </button>
                        <button
                          type="button"
                          className="ig-mini-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'openMergeEditor', path: f.path });
                          }}
                        >
                          {isEn ? 'Resolve' : '解决'}
                        </button>
                      </>
                    )}
                    expandSignal={expandSig}
                    collapseSignal={collapseSig}
                  />
                )}
              </div>
            )}

            {opState ? (
              /* During Rebase / Merge / Cherry-Pick / Revert: always split Staged vs Unstaged vs Untracked
                 so users can immediately see which files will be included in the current commit vs block continue. */
              <>
                <div className="ig-section-block">
                  <div className="ig-section-header" onClick={() => toggleSection('op-staged')}>
                    <span className="ig-section-chevron">
                      {collapsedSections.has('op-staged') ? (
                        <IconChevronRight size={12} />
                      ) : (
                        <IconChevronDown size={12} />
                      )}
                    </span>
                    <span
                      className="ig-section-title"
                      title={
                        isEn
                          ? 'Staged files that will be committed when continuing'
                          : '继续后将编入当前提交的已暂存更改'
                      }
                    >
                      {isEn ? 'STAGED' : '已暂存'}
                    </span>
                    <span className="ig-section-count">
                      {formatSectionCount(status.stagedFiles.length)}
                    </span>
                    {status.stagedFiles.length > 0 && (
                      <div className="ig-section-actions">
                        <button
                          type="button"
                          className="ig-section-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'unstageFiles', paths: status.stagedFiles.map((f) => f.path) });
                          }}
                        >
                          {isEn ? 'UNSTAGE ALL' : '全部取消'}
                        </button>
                      </div>
                    )}
                  </div>
                  {!collapsedSections.has('op-staged') && (
                    <FileTree
                      variant="commit"
                      files={status.stagedFiles}
                      groupByDirectory={groupByDir}
                      compactMiddlePackages={compactMiddlePackages}
                      selectedPath={selectedFile?.staged ? selectedFile.file.path : undefined}
                      showStatusBadge
                      formatFileCount={formatFolderCount}
                      onSelectFile={(f) => setSelectedFile({ file: f, staged: true })}
                      onClickFile={(f, idx) =>
                        post({
                          type: 'openDiff',
                          file: f,
                          files: status.stagedFiles,
                          activeIndex: idx,
                          staged: true,
                          preserveFocus: true,
                        })
                      }
                      onDoubleClickFile={(f, idx) =>
                        post({
                          type: 'openDiff',
                          file: f,
                          files: status.stagedFiles,
                          activeIndex: idx,
                          staged: true,
                          preserveFocus: false,
                        })
                      }
                      onContextMenuFile={(e, f, idx) => openFileMenu(e, f, status.stagedFiles, idx, true)}
                      onContextMenuFolder={(e, folderLabel, paths) =>
                        openFolderMenu(e, folderLabel, paths, true)
                      }
                      renderFileActions={(f) => (
                        <button
                          type="button"
                          className="ig-mini-btn"
                          title={isEn ? 'Unstage' : '取消暂存'}
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'unstageFiles', paths: [f.path] });
                          }}
                        >
                          −
                        </button>
                      )}
                      emptyText={isEn ? 'No staged changes' : '暂无已暂存更改'}
                      expandSignal={expandSig}
                      collapseSignal={collapseSig}
                    />
                  )}
                </div>

                {(status.unstagedFiles.length > 0 || status.mode === 'staging') && (
                  <div className="ig-section-block">
                    <div className="ig-section-header" onClick={() => toggleSection('op-unstaged')}>
                      <span className="ig-section-chevron">
                        {collapsedSections.has('op-unstaged') ? (
                          <IconChevronRight size={12} />
                        ) : (
                          <IconChevronDown size={12} />
                        )}
                      </span>
                      <span className="ig-section-title">{isEn ? 'UNSTAGED' : '未暂存'}</span>
                      <span className="ig-section-count">
                        {formatSectionCount(status.unstagedFiles.length)}
                      </span>
                      {opState.kind === 'rebase' && status.unstagedFiles.length > 0 && (
                        <span
                          className="ig-section-warn-pill"
                          title={
                            isEn
                              ? 'Will be automatically stashed on continue and restored once rebase finishes (stage them first if they belong to the current commit)'
                              : '点击继续时会自动临时储藏并在 Rebase 完成后恢复（若属于当前提交请先点暂存）'
                          }
                        >
                          {isEn ? 'auto-stash' : '自动储藏'}
                        </span>
                      )}
                      {status.unstagedFiles.length > 0 && (
                        <div className="ig-section-actions">
                          {opState.kind === 'rebase' && (
                            <button
                              type="button"
                              className="ig-section-link"
                              title={
                                isEn
                                  ? 'Stash unstaged changes while keeping staged files (git stash --keep-index)'
                                  : '保留已暂存文件，仅将未暂存修改存入 Stash (git stash --keep-index)'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                post({
                                  type: 'stashCreate',
                                  message: `Rebase WIP (${opState.branch || status.repo.headBranch})`,
                                  includeUntracked: false,
                                  keepIndex: true,
                                });
                              }}
                            >
                              {isEn ? 'STASH' : '储藏'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="ig-section-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              post({
                                type: 'stageFiles',
                                paths: status.unstagedFiles.map((f) => f.path),
                              });
                            }}
                          >
                            {isEn ? 'STAGE ALL' : '全部暂存'}
                          </button>
                        </div>
                      )}
                    </div>
                    {!collapsedSections.has('op-unstaged') && (
                      <FileTree
                        variant="commit"
                        files={status.unstagedFiles}
                        groupByDirectory={groupByDir}
                        compactMiddlePackages={compactMiddlePackages}
                        selectedPath={selectedFile && !selectedFile.staged ? selectedFile.file.path : undefined}
                        showStatusBadge
                        formatFileCount={formatFolderCount}
                        onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                        onClickFile={(f, idx) =>
                          post({
                            type: 'openDiff',
                            file: f,
                            files: status.unstagedFiles,
                            activeIndex: idx,
                            staged: false,
                            preserveFocus: true,
                          })
                        }
                        onDoubleClickFile={(f, idx) =>
                          post({
                            type: 'openDiff',
                            file: f,
                            files: status.unstagedFiles,
                            activeIndex: idx,
                            staged: false,
                            preserveFocus: false,
                          })
                        }
                        onContextMenuFile={(e, f, idx) =>
                          openFileMenu(e, f, status.unstagedFiles, idx, false)
                        }
                        onContextMenuFolder={(e, folderLabel, paths) =>
                          openFolderMenu(e, folderLabel, paths, false)
                        }
                        renderFileActions={(f) => (
                          <button
                            type="button"
                            className="ig-mini-btn"
                            title={isEn ? 'Stage file (git add)' : '暂存文件 (git add)'}
                            onClick={(e) => {
                              e.stopPropagation();
                              post({ type: 'stageFiles', paths: [f.path] });
                            }}
                          >
                            +
                          </button>
                        )}
                        emptyText={isEn ? 'No unstaged changes' : '无未暂存更改'}
                        expandSignal={expandSig}
                        collapseSignal={collapseSig}
                      />
                    )}
                  </div>
                )}

                {status.untrackedFiles.length > 0 && (
                  <div className="ig-section-block">
                    <div className="ig-section-header" onClick={() => toggleSection('op-untracked')}>
                      <span className="ig-section-chevron">
                        {collapsedSections.has('op-untracked') ? (
                          <IconChevronRight size={12} />
                        ) : (
                          <IconChevronDown size={12} />
                        )}
                      </span>
                      <span className="ig-section-title">
                        {isEn ? 'UNVERSIONED FILES' : '未版本控制的文件'}
                      </span>
                      <span className="ig-section-count">
                        {formatSectionCount(status.untrackedFiles.length)}
                      </span>
                    </div>
                    {!collapsedSections.has('op-untracked') && (
                      <FileTree
                        variant="commit"
                        files={status.untrackedFiles}
                        groupByDirectory={groupByDir}
                        compactMiddlePackages={compactMiddlePackages}
                        selectedPath={selectedFile && !selectedFile.staged ? selectedFile.file.path : undefined}
                        showStatusBadge
                        formatFileCount={formatFolderCount}
                        onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                        onClickFile={(f, idx) =>
                          post({
                            type: 'openDiff',
                            file: f,
                            files: status.untrackedFiles,
                            activeIndex: idx,
                            staged: false,
                            preserveFocus: true,
                          })
                        }
                        onDoubleClickFile={(f, idx) =>
                          post({
                            type: 'openDiff',
                            file: f,
                            files: status.untrackedFiles,
                            activeIndex: idx,
                            staged: false,
                            preserveFocus: false,
                          })
                        }
                        onContextMenuFile={(e, f, idx) =>
                          openFileMenu(e, f, status.untrackedFiles, idx, false)
                        }
                        onContextMenuFolder={(e, folderLabel, paths) =>
                          openFolderMenu(e, folderLabel, paths, false)
                        }
                        renderFileActions={(f) => (
                          <button
                            type="button"
                            className="ig-mini-btn"
                            title={isEn ? 'Stage file (git add)' : '暂存文件 (git add)'}
                            onClick={(e) => {
                              e.stopPropagation();
                              post({ type: 'stageFiles', paths: [f.path] });
                            }}
                          >
                            +
                          </button>
                        )}
                        expandSignal={expandSig}
                        collapseSignal={collapseSig}
                      />
                    )}
                  </div>
                )}
              </>
            ) : status.mode === 'changelists' ? (
              /* IDEA Changelists Mode */
              <>
                {status.changelists.map((cl) => {
                  const filesInCl = combinedTrackedFiles.filter((f) => f.changelistId === cl.id);
                  const clPaths = filesInCl.map((f) => f.path);
                  const checkedInCl = clPaths.filter((p) => checkedPaths.has(p)).length;
                  const allChecked = clPaths.length > 0 && checkedInCl === clPaths.length;
                  const someChecked = checkedInCl > 0 && !allChecked;
                  const isCol = collapsedSections.has(`cl:${cl.id}`);
                  const displayName = cl.isDefault && isEn ? 'Changes' : cl.name;

                  return (
                    <div key={cl.id} className="ig-section-block">
                      <div
                        className="ig-section-header"
                        onClick={() => toggleSection(`cl:${cl.id}`)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          const items: ContextMenuEntry[] = [
                            {
                              id: 'active',
                              label: '设为活动更改列表',
                              disabled: cl.isActive,
                              onClick: () => post({ type: 'setActiveChangelist', id: cl.id }),
                            },
                            {
                              id: 'shelveCl',
                              label: '搁置此列表更改...',
                              disabled: clPaths.length === 0,
                              onClick: () => {
                                setCheckedPaths(new Set(clPaths));
                                setShelfName(cl.name);
                                setShelfModalOpen(true);
                              },
                            },
                            {
                              id: 'patchCl',
                              label: '为此列表创建补丁...',
                              disabled: clPaths.length === 0,
                              onClick: () => post({ type: 'createPatchFromWorking', paths: clPaths }),
                            },
                            ...(!cl.isDefault
                              ? [
                                  { type: 'separator' as const },
                                  {
                                    id: 'delCl',
                                    label: '删除更改列表',
                                    danger: true,
                                    onClick: () => post({ type: 'deleteChangelist', id: cl.id }),
                                  },
                                ]
                              : []),
                          ];
                          setContextMenu({ x: e.clientX, y: e.clientY, items });
                        }}
                      >
                        <input
                          type="checkbox"
                          className="ig-checkbox"
                          checked={allChecked}
                          ref={(el) => {
                            if (el) {
                              el.indeterminate = someChecked;
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => toggleCheck(clPaths, e.target.checked)}
                        />
                        <span className="ig-section-chevron">
                          {isCol ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                        </span>
                        <span className={`ig-section-title${cl.isActive ? '' : ' inactive-cl'}`}>
                          {displayName}
                        </span>
                        <span className="ig-section-count">{formatSectionCount(filesInCl.length)}</span>
                      </div>
                      {!isCol && filesInCl.length > 0 && (
                        <FileTree
                          variant="commit"
                          files={filesInCl}
                          groupByDirectory={groupByDir}
                          compactMiddlePackages={compactMiddlePackages}
                          selectedPath={selectedFile?.file.path}
                          showCheckboxes
                          showStatusBadge
                          formatFileCount={formatFolderCount}
                          checkedPaths={checkedPaths}
                          onToggleCheck={toggleCheck}
                          onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                          onClickFile={(f, idx) =>
                            post({
                              type: 'openDiff',
                              file: f,
                              files: filesInCl,
                              activeIndex: idx,
                              staged: false,
                              preserveFocus: true,
                            })
                          }
                          onDoubleClickFile={(f, idx) =>
                            post({
                              type: 'openDiff',
                              file: f,
                              files: filesInCl,
                              activeIndex: idx,
                              staged: false,
                              preserveFocus: false,
                            })
                          }
                          onContextMenuFile={(e, f, idx) => openFileMenu(e, f, filesInCl, idx, false)}
                          onContextMenuFolder={(e, folderLabel, paths) =>
                            openFolderMenu(e, folderLabel, paths, false)
                          }
                          expandSignal={expandSig}
                          collapseSignal={collapseSig}
                        />
                      )}
                    </div>
                  );
                })}

                {/* Untracked Files */}
                {status.untrackedFiles.length > 0 && (() => {
                  const uPaths = status.untrackedFiles.map((f) => f.path);
                  const checkedU = uPaths.filter((p) => checkedPaths.has(p)).length;
                  const allU = checkedU === uPaths.length;
                  const someU = checkedU > 0 && !allU;
                  const isCol = collapsedSections.has('untracked');
                  return (
                    <div className="ig-section-block">
                      <div className="ig-section-header" onClick={() => toggleSection('untracked')}>
                        <input
                          type="checkbox"
                          className="ig-checkbox"
                          checked={allU}
                          ref={(el) => {
                            if (el) {
                              el.indeterminate = someU;
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => toggleCheck(uPaths, e.target.checked)}
                        />
                        <span className="ig-section-chevron">
                          {isCol ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                        </span>
                        <span className="ig-section-title">
                          {isEn ? 'UNVERSIONED FILES' : '未版本控制的文件'}
                        </span>
                        <span className="ig-section-count">
                          {formatSectionCount(status.untrackedFiles.length)}
                        </span>
                      </div>
                      {!isCol && (
                        <FileTree
                          variant="commit"
                          files={status.untrackedFiles}
                          groupByDirectory={groupByDir}
                          compactMiddlePackages={compactMiddlePackages}
                          selectedPath={selectedFile?.file.path}
                          showCheckboxes
                          showStatusBadge
                          formatFileCount={formatFolderCount}
                          checkedPaths={checkedPaths}
                          onToggleCheck={toggleCheck}
                          onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                          onClickFile={(f, idx) =>
                            post({
                              type: 'openDiff',
                              file: f,
                              files: status.untrackedFiles,
                              activeIndex: idx,
                              staged: false,
                              preserveFocus: true,
                            })
                          }
                          onDoubleClickFile={(f, idx) =>
                            post({
                              type: 'openDiff',
                              file: f,
                              files: status.untrackedFiles,
                              activeIndex: idx,
                              staged: false,
                              preserveFocus: false,
                            })
                          }
                          onContextMenuFile={(e, f, idx) =>
                            openFileMenu(e, f, status.untrackedFiles, idx, false)
                          }
                          onContextMenuFolder={(e, folderLabel, paths) =>
                            openFolderMenu(e, folderLabel, paths, false)
                          }
                          expandSignal={expandSig}
                          collapseSignal={collapseSig}
                        />
                      )}
                    </div>
                  );
                })()}
              </>
            ) : (
              /* Git Staging Area Mode */
              <>
                <div className="ig-section-block">
                  <div className="ig-section-header" onClick={() => toggleSection('staged')}>
                    <span className="ig-section-chevron">
                      {collapsedSections.has('staged') ? (
                        <IconChevronRight size={12} />
                      ) : (
                        <IconChevronDown size={12} />
                      )}
                    </span>
                    <span className="ig-section-title">{isEn ? 'STAGED' : '已暂存的更改'}</span>
                    <span className="ig-section-count">
                      {formatSectionCount(status.stagedFiles.length)}
                    </span>
                    {status.stagedFiles.length > 0 && (
                      <div className="ig-section-actions">
                        <button
                          type="button"
                          className="ig-section-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'unstageFiles', paths: status.stagedFiles.map((f) => f.path) });
                          }}
                        >
                          {isEn ? 'UNSTAGE ALL' : '全部取消'}
                        </button>
                      </div>
                    )}
                  </div>
                  {!collapsedSections.has('staged') && (
                    <FileTree
                      variant="commit"
                      files={status.stagedFiles}
                      groupByDirectory={groupByDir}
                      compactMiddlePackages={compactMiddlePackages}
                      selectedPath={selectedFile?.staged ? selectedFile.file.path : undefined}
                      showStatusBadge
                      formatFileCount={formatFolderCount}
                      onSelectFile={(f) => setSelectedFile({ file: f, staged: true })}
                      onClickFile={(f, idx) =>
                        post({
                          type: 'openDiff',
                          file: f,
                          files: status.stagedFiles,
                          activeIndex: idx,
                          staged: true,
                          preserveFocus: true,
                        })
                      }
                      onDoubleClickFile={(f, idx) =>
                        post({
                          type: 'openDiff',
                          file: f,
                          files: status.stagedFiles,
                          activeIndex: idx,
                          staged: true,
                          preserveFocus: false,
                        })
                      }
                      onContextMenuFile={(e, f, idx) => openFileMenu(e, f, status.stagedFiles, idx, true)}
                      onContextMenuFolder={(e, folderLabel, paths) =>
                        openFolderMenu(e, folderLabel, paths, true)
                      }
                      renderFileActions={(f) => (
                        <button
                          type="button"
                          className="ig-mini-btn"
                          title="取消暂存"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'unstageFiles', paths: [f.path] });
                          }}
                        >
                          −
                        </button>
                      )}
                      emptyText="暂存区为空"
                      expandSignal={expandSig}
                      collapseSignal={collapseSig}
                    />
                  )}
                </div>

                <div className="ig-section-block">
                  <div className="ig-section-header" onClick={() => toggleSection('unstaged')}>
                    <span className="ig-section-chevron">
                      {collapsedSections.has('unstaged') ? (
                        <IconChevronRight size={12} />
                      ) : (
                        <IconChevronDown size={12} />
                      )}
                    </span>
                    <span className="ig-section-title">{isEn ? 'UNSTAGED' : '未暂存的更改'}</span>
                    <span className="ig-section-count">
                      {formatSectionCount(status.unstagedFiles.length + status.untrackedFiles.length)}
                    </span>
                    {status.unstagedFiles.length + status.untrackedFiles.length > 0 && (
                      <div className="ig-section-actions">
                        <button
                          type="button"
                          className="ig-section-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({
                              type: 'stageFiles',
                              paths: [
                                ...status.unstagedFiles.map((f) => f.path),
                                ...status.untrackedFiles.map((f) => f.path),
                              ],
                            });
                          }}
                        >
                          {isEn ? 'STAGE ALL' : '全部暂存'}
                        </button>
                      </div>
                    )}
                  </div>
                  {!collapsedSections.has('unstaged') && (
                    <FileTree
                      variant="commit"
                      files={[...status.unstagedFiles, ...status.untrackedFiles]}
                      groupByDirectory={groupByDir}
                      compactMiddlePackages={compactMiddlePackages}
                      selectedPath={selectedFile && !selectedFile.staged ? selectedFile.file.path : undefined}
                      showStatusBadge
                      formatFileCount={formatFolderCount}
                      onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                      onClickFile={(f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        post({
                          type: 'openDiff',
                          file: f,
                          files: all,
                          activeIndex: idx,
                          staged: false,
                          preserveFocus: true,
                        });
                      }}
                      onDoubleClickFile={(f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        post({
                          type: 'openDiff',
                          file: f,
                          files: all,
                          activeIndex: idx,
                          staged: false,
                          preserveFocus: false,
                        });
                      }}
                      onContextMenuFile={(e, f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        openFileMenu(e, f, all, idx, false);
                      }}
                      onContextMenuFolder={(e, folderLabel, paths) =>
                        openFolderMenu(e, folderLabel, paths, false)
                      }
                      renderFileActions={(f) => (
                        <button
                          type="button"
                          className="ig-mini-btn"
                          title="暂存文件"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'stageFiles', paths: [f.path] });
                          }}
                        >
                          +
                        </button>
                      )}
                      emptyText="工作区干净"
                      expandSignal={expandSig}
                      collapseSignal={collapseSig}
                    />
                  )}
                </div>
              </>
            )}

            {totalChanged === 0 && (
              <div className="ig-empty-state" style={{ height: 120 }}>
                当前分支 <strong>{status.repo.headBranch}</strong> 工作区干净，没有本地更改
              </div>
            )}
          </div>

          {/* Bottom Commit Message Composer */}
          <div className="ig-commit-composer">
            <div className="ig-composer-opts">
              <label>
                <input
                  type="checkbox"
                  className="ig-checkbox"
                  checked={amend}
                  onChange={(e) => handleAmendToggle(e.target.checked)}
                />
                <span>{isEn ? 'Amend' : '修订 (Amend)'}</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  className="ig-checkbox"
                  checked={signOff}
                  onChange={(e) => setSignOff(e.target.checked)}
                />
                <span>Sign-off</span>
              </label>

              <div style={{ flex: 1 }} />

              <button
                ref={historyBtnRef}
                type="button"
                className="ig-icon-btn"
                title={isEn ? 'Commit message history' : '提交消息历史'}
                onClick={() => setHistoryOpen((v) => !v)}
              >
                <IconHistory size={14} />
              </button>

              <Popover
                anchorEl={historyBtnRef.current}
                open={historyOpen}
                onClose={() => setHistoryOpen(false)}
                align="right"
              >
                <div className="ig-popover-section-label">
                  {isEn ? 'Recent Messages' : '最近提交消息'}
                </div>
                {status.commitHistory.length === 0 ? (
                  <div style={{ padding: 8, fontSize: 11, color: 'var(--ig-fg-muted)' }}>
                    {isEn ? 'No history yet' : '暂无历史消息'}
                  </div>
                ) : (
                  status.commitHistory.map((m, i) => (
                    <button
                      key={i}
                      type="button"
                      className="ig-popover-item"
                      onClick={() => {
                        setCommitMessage(m);
                        setHistoryOpen(false);
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m}
                      </span>
                    </button>
                  ))
                )}
              </Popover>
            </div>

            <textarea
              className="ig-composer-textarea"
              placeholder={isEn ? 'Commit message (⌘+Enter to commit)' : '提交消息 (⌘+Enter 提交)'}
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleCommit(e.altKey);
                }
              }}
            />

            <div className="ig-composer-actions">
              <button
                type="button"
                className="ig-btn ig-btn-primary"
                style={{ flex: 1 }}
                disabled={!commitMessage.trim()}
                onClick={() => handleCommit(false)}
              >
                {amend ? (isEn ? 'Amend Commit' : '修订提交') : isEn ? 'Commit' : '提交'}
              </button>
              <button
                type="button"
                className="ig-btn ig-btn-secondary"
                disabled={!commitMessage.trim()}
                onClick={() => handleCommit(true)}
              >
                {isEn ? 'Commit and Push...' : '提交并推送...'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Shelf Tab (IDEA Patch-Based Shelf) */}
      {activeTab === 'shelf' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="ig-commit-toolbar">
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              style={{ height: 23, padding: '0 9px', borderRadius: 5 }}
              disabled={checkedPaths.size === 0}
              onClick={() => {
                setShelfName('');
                setShelfModalOpen(true);
              }}
            >
              + 搁置已勾选 ({checkedPaths.size})
            </button>
            <button
              type="button"
              className="ig-mini-btn"
              style={{ marginLeft: 4, height: 23 }}
              onClick={() => post({ type: 'shelfImportPatch' })}
            >
              导入补丁...
            </button>
            <button
              type="button"
              className="ig-mini-btn"
              style={{ marginLeft: 4, height: 23 }}
              onClick={() => post({ type: 'applyPatch' })}
            >
              应用补丁...
            </button>
            <div style={{ flex: 1 }} />
            <button type="button" className="ig-icon-btn" title="刷新" onClick={() => post({ type: 'refresh' })}>
              <IconRefreshDual size={15} />
            </button>
          </div>
          <div style={{ flex: 1, overflow: 'auto' }}>
            {shelves.length === 0 ? (
              <div className="ig-empty-state">暂无搁置更改 (IDEA Shelf)</div>
            ) : (
              shelves.map((sh) => {
                const isExp = expandedShelves.has(sh.id);
                return (
                  <div key={sh.id} className="ig-stash-card">
                    <div
                      className="ig-stash-card-head"
                      onClick={() =>
                        setExpandedShelves((prev) => {
                          const next = new Set(prev);
                          if (next.has(sh.id)) {
                            next.delete(sh.id);
                          } else {
                            next.add(sh.id);
                          }
                          return next;
                        })
                      }
                    >
                      {isExp ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                      <strong>{sh.name}</strong>
                    </div>
                    <div className="ig-stash-card-meta">
                      <span>{sh.files.length} 个文件</span>
                      <span>· {sh.baseBranch}</span>
                      <span>· {sh.dateFormatted}</span>
                    </div>
                    <div className="ig-stash-card-actions">
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() =>
                          post({ type: 'shelfAction', action: 'unshelve', id: sh.id, removeAfter: true })
                        }
                      >
                        取消搁置并移除
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() =>
                          post({ type: 'shelfAction', action: 'unshelve', id: sh.id, removeAfter: false })
                        }
                      >
                        仅应用
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() => post({ type: 'shelfAction', action: 'copyPatch', id: sh.id })}
                      >
                        复制 Patch
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() => post({ type: 'shelfAction', action: 'exportPatch', id: sh.id })}
                      >
                        导出...
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn danger"
                        onClick={() => post({ type: 'shelfAction', action: 'delete', id: sh.id })}
                      >
                        删除
                      </button>
                    </div>
                    {isExp && (
                      <div style={{ marginTop: 6, paddingLeft: 6 }}>
                        <FileTree
                          variant="commit"
                          files={sh.files}
                          groupByDirectory={false}
                          showStatusBadge
                          onSelectFile={() => {}}
                          onDoubleClickFile={(f, idx) =>
                            post({
                              type: 'openShelfDiff',
                              shelfId: sh.id,
                              file: f,
                              files: sh.files,
                              activeIndex: idx,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Stash Tab */}
      {activeTab === 'stash' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="ig-commit-toolbar">
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              style={{ height: 23, padding: '0 9px', borderRadius: 5 }}
              disabled={totalChanged === 0}
              onClick={() => {
                setStashMsg('');
                setStashModalOpen(true);
              }}
            >
              + 储藏当前更改
            </button>
            <div style={{ flex: 1 }} />
            <button type="button" className="ig-icon-btn" title="刷新" onClick={() => post({ type: 'refresh' })}>
              <IconRefreshDual size={15} />
            </button>
          </div>
          <div style={{ flex: 1, overflow: 'auto' }}>
            {stashes.length === 0 ? (
              <div className="ig-empty-state">暂无储藏 (Git Stash)</div>
            ) : (
              stashes.map((s) => {
                const isExp = expandedStashes.has(s.index);
                return (
                  <div key={s.ref} className="ig-stash-card">
                    <div
                      className="ig-stash-card-head"
                      onClick={() => {
                        setExpandedStashes((prev) => {
                          const next = new Set(prev);
                          if (next.has(s.index)) {
                            next.delete(s.index);
                          } else {
                            next.add(s.index);
                            if (!s.files) {
                              post({ type: 'stashLoadFiles', index: s.index });
                            }
                          }
                          return next;
                        });
                      }}
                    >
                      {isExp ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.message}
                      </strong>
                    </div>
                    <div className="ig-stash-card-meta">
                      <span>{s.ref}</span>
                      {s.branch && <span>· {s.branch}</span>}
                      <span>· {s.dateFormatted}</span>
                    </div>
                    <div className="ig-stash-card-actions">
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() => post({ type: 'stashAction', action: 'apply', index: s.index })}
                      >
                        应用
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() => post({ type: 'stashAction', action: 'pop', index: s.index })}
                      >
                        弹出 (Pop)
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={() => post({ type: 'stashAction', action: 'createBranch', index: s.index })}
                      >
                        建分支
                      </button>
                      <button
                        type="button"
                        className="ig-mini-btn danger"
                        onClick={() => post({ type: 'stashAction', action: 'drop', index: s.index })}
                      >
                        删除
                      </button>
                    </div>
                    {isExp && s.files && (
                      <div style={{ marginTop: 6, paddingLeft: 6 }}>
                        <FileTree
                          variant="commit"
                          files={s.files}
                          groupByDirectory={false}
                          showStatusBadge
                          onSelectFile={() => {}}
                          onDoubleClickFile={(f, idx) =>
                            post({
                              type: 'openStashDiff',
                              stashIndex: s.index,
                              file: f,
                              files: s.files!,
                              activeIndex: idx,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal
        open={stashModalOpen}
        title="储藏更改 (Git Stash)"
        onClose={() => setStashModalOpen(false)}
        footer={
          <>
            <button type="button" className="ig-btn ig-btn-secondary" onClick={() => setStashModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => {
                post({
                  type: 'stashCreate',
                  message: stashMsg,
                  includeUntracked: stashIncludeUntracked,
                  keepIndex: stashKeepIndex,
                });
                setStashModalOpen(false);
              }}
            >
              创建储藏
            </button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            className="ig-input"
            autoFocus
            placeholder="储藏说明（可选）"
            value={stashMsg}
            onChange={(e) => setStashMsg(e.target.value)}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
            <input
              type="checkbox"
              className="ig-checkbox"
              checked={stashIncludeUntracked}
              onChange={(e) => setStashIncludeUntracked(e.target.checked)}
            />
            <span>包含未跟踪的文件 (-u)</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
            <input
              type="checkbox"
              className="ig-checkbox"
              checked={stashKeepIndex}
              onChange={(e) => setStashKeepIndex(e.target.checked)}
            />
            <span>保留暂存区内容 (--keep-index)</span>
          </label>
        </div>
      </Modal>

      <Modal
        open={shelfModalOpen}
        title="搁置更改 (Shelve Changes)"
        onClose={() => setShelfModalOpen(false)}
        footer={
          <>
            <button type="button" className="ig-btn ig-btn-secondary" onClick={() => setShelfModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => {
                post({ type: 'shelfCreate', name: shelfName, paths: [...checkedPaths] });
                setShelfModalOpen(false);
              }}
            >
              搁置 ({checkedPaths.size} 个文件)
            </button>
          </>
        }
      >
        <input
          className="ig-input"
          style={{ width: '100%' }}
          autoFocus
          placeholder="输入搁置名称..."
          value={shelfName}
          onChange={(e) => setShelfName(e.target.value)}
        />
      </Modal>

      <Modal
        open={changelistModalOpen}
        title="新建更改列表 (New Changelist)"
        onClose={() => setChangelistModalOpen(false)}
        footer={
          <>
            <button type="button" className="ig-btn ig-btn-secondary" onClick={() => setChangelistModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              disabled={!newClName.trim()}
              onClick={() => {
                post({ type: 'createChangelist', name: newClName.trim() });
                setChangelistModalOpen(false);
              }}
            >
              创建
            </button>
          </>
        }
      >
        <input
          className="ig-input"
          style={{ width: '100%' }}
          autoFocus
          placeholder="更改列表名称（例如：重构准备）"
          value={newClName}
          onChange={(e) => setNewClName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newClName.trim()) {
              post({ type: 'createChangelist', name: newClName.trim() });
              setChangelistModalOpen(false);
            }
          }}
        />
      </Modal>

      <Modal
        open={Boolean(rollbackModal)}
        title={rollbackModal?.title ?? '回滚更改 (Rollback)'}
        width={480}
        onClose={() => setRollbackModal(null)}
        footer={
          rollbackModal ? (
            <>
              <button
                type="button"
                className="ig-btn ig-btn-secondary"
                onClick={() => setRollbackModal(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="ig-btn ig-btn-danger"
                disabled={rollbackModal.checked.size === 0}
                onClick={() => {
                  const targets = [...rollbackModal.checked];
                  post({
                    type: 'rollbackFiles',
                    paths: targets,
                    deleteAdded: rollbackModal.deleteAdded,
                    skipConfirm: true,
                  });
                  setRollbackModal(null);
                }}
              >
                回滚 ({rollbackModal.checked.size})
              </button>
            </>
          ) : null
        }
      >
        {rollbackModal && (() => {
          const hasAddedOrUntracked = rollbackModal.files.some(
            (f) => rollbackModal.checked.has(f.path) && (f.status === 'A' || f.status === '?')
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>
                选择要回滚的文件（已跟踪文件的本地修改将被还原到 HEAD）：
              </div>
              <div
                style={{
                  maxHeight: 240,
                  overflow: 'auto',
                  border: '1px solid var(--ig-border)',
                  borderRadius: 4,
                  padding: '4px 0',
                }}
              >
                <FileTree
                  variant="commit"
                  files={rollbackModal.files}
                  groupByDirectory={groupByDir}
                  compactMiddlePackages={compactMiddlePackages}
                  showCheckboxes
                  showStatusBadge
                  checkedPaths={rollbackModal.checked}
                  onToggleCheck={(paths, checked) => {
                    setRollbackModal((prev) => {
                      if (!prev) {
                        return null;
                      }
                      const next = new Set(prev.checked);
                      for (const p of paths) {
                        if (checked) {
                          next.add(p);
                        } else {
                          next.delete(p);
                        }
                      }
                      return { ...prev, checked: next };
                    });
                  }}
                  onSelectFile={() => {}}
                />
              </div>
              {hasAddedOrUntracked && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 12 }}>
                  <input
                    type="checkbox"
                    className="ig-checkbox"
                    checked={rollbackModal.deleteAdded}
                    onChange={(e) =>
                      setRollbackModal((prev) =>
                        prev ? { ...prev, deleteAdded: e.target.checked } : null
                      )
                    }
                  />
                  <span>同时删除新增 / 未跟踪文件的本地副本</span>
                </label>
              )}
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={conflictsModalOpen}
        title={isEn ? `Conflicts (${status.conflictedFiles.length})` : `合并冲突列表 (${status.conflictedFiles.length})`}
        width={580}
        onClose={() => setConflictsModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="ig-btn ig-btn-secondary"
              disabled={status.conflictedFiles.length === 0}
              onClick={() =>
                post({
                  type: 'resolveConflictSide',
                  paths: status.conflictedFiles.map((f) => f.path),
                  side: 'ours',
                })
              }
            >
              全部接受本地 (Yours)
            </button>
            <button
              type="button"
              className="ig-btn ig-btn-secondary"
              disabled={status.conflictedFiles.length === 0}
              onClick={() =>
                post({
                  type: 'resolveConflictSide',
                  paths: status.conflictedFiles.map((f) => f.path),
                  side: 'theirs',
                })
              }
            >
              全部接受传入 (Theirs)
            </button>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => setConflictsModalOpen(false)}
            >
              关闭
            </button>
          </>
        }
      >
        {status.conflictedFiles.length === 0 ? (
          <div style={{ padding: 16, textAlign: 'center', color: 'var(--ig-status-added)', fontSize: 12 }}>
            所有冲突均已解决！
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflow: 'auto' }}>
            {status.conflictedFiles.map((cf) => (
              <div
                key={cf.path}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 8px',
                  borderRadius: 4,
                  border: '1px solid var(--ig-border)',
                  background: 'var(--ig-surface)',
                }}
              >
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontSize: 12,
                    color: 'var(--ig-status-conflict)',
                  }}
                  title={cf.path}
                >
                  {cf.path}
                </span>
                <button
                  type="button"
                  className="ig-mini-btn"
                  onClick={() => post({ type: 'resolveConflictSide', paths: [cf.path], side: 'ours' })}
                >
                  接受本地
                </button>
                <button
                  type="button"
                  className="ig-mini-btn"
                  onClick={() => post({ type: 'resolveConflictSide', paths: [cf.path], side: 'theirs' })}
                >
                  接受传入
                </button>
                <button
                  type="button"
                  className="ig-btn ig-btn-primary"
                  style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                  onClick={() => {
                    post({ type: 'openMergeEditor', path: cf.path });
                    setConflictsModalOpen(false);
                  }}
                >
                  三栏合并
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
      {toast && <div className={`ig-toast ${toast.level}`}>{toast.message}</div>}
      <GlobalTooltip />
    </div>
  );
};
