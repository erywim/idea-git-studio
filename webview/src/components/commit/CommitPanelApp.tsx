import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangedFile,
  CommitPanelToExtMessage,
  ExtToCommitPanelMessage,
  RepoInfo,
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
  IconChevronDown,
  IconChevronRight,
  IconCollapseAll,
  IconDiff,
  IconExpandAll,
  IconFolder,
  IconHistory,
  IconPlus,
  IconRefresh,
  IconRevert,
  IconStash,
} from '../icons/IdeaIcons';

const vscode = getVsCodeApi();
const post = (msg: CommitPanelToExtMessage) => vscode.postMessage(msg);

export const CommitPanelApp: React.FC = () => {
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [activeRepoId, setActiveRepoId] = useState('');
  const [status, setStatus] = useState<WorkingStatusPayload | null>(null);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [shelves, setShelves] = useState<ShelfEntry[]>([]);
  const [groupByDir, setGroupByDir] = useState(true);

  const [activeTab, setActiveTab] = useState<'commit' | 'stash' | 'shelf'>('commit');
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  const [selectedFile, setSelectedFile] = useState<{ file: ChangedFile; staged: boolean } | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [expandSig, setExpandSig] = useState(0);
  const [collapseSig, setCollapseSig] = useState(0);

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

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<{ level: 'info' | 'warning' | 'error'; message: string } | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);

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
      ...(status?.mode === 'staging'
        ? staged
          ? [{ id: 'unstage', label: '取消暂存 (Unstage)', onClick: () => post({ type: 'unstageFiles', paths: [file.path] }) }]
          : [{ id: 'stage', label: '暂存文件 (Stage)', onClick: () => post({ type: 'stageFiles', paths: [file.path] }) }]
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
        id: 'patch',
        label: '创建补丁...',
        onClick: () => post({ type: 'createPatchFromWorking', paths: [file.path] }),
      },
      { type: 'separator' },
      {
        id: 'rollback',
        label: file.status === '?' ? '删除未跟踪文件...' : '撤销本地更改 (Rollback)...',
        danger: true,
        onClick: () =>
          post({
            type: file.status === '?' ? 'deleteUntracked' : 'rollbackFiles',
            paths: [file.path],
          }),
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

  return (
    <div className="ig-commit-shell">
      {/* Commit Panel Top Tabs: 提交 | 储藏 | 搁置 */}
      <div className="ig-commit-tabs">
        <button
          type="button"
          className={`ig-tab${activeTab === 'commit' ? ' active' : ''}`}
          onClick={() => setActiveTab('commit')}
        >
          提交 {totalChanged > 0 ? `(${totalChanged})` : ''}
        </button>
        <button
          type="button"
          className={`ig-tab${activeTab === 'stash' ? ' active' : ''}`}
          onClick={() => setActiveTab('stash')}
        >
          储藏 {stashes.length > 0 ? `(${stashes.length})` : ''}
        </button>
        <button
          type="button"
          className={`ig-tab${activeTab === 'shelf' ? ' active' : ''}`}
          onClick={() => setActiveTab('shelf')}
        >
          搁置 {shelves.length > 0 ? `(${shelves.length})` : ''}
        </button>

        <div style={{ flex: 1 }} />

        {repos.length > 1 && (
          <select
            className="ig-select"
            style={{ maxWidth: 115, height: 22 }}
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

      {/* Operation Banner (Merge / Rebase / Cherry-pick in progress) */}
      {status.repo.operationState && (
        <div className="ig-op-banner">
          <span className="ig-op-banner-title">
            {status.repo.operationState.label} 进行中
          </span>
          {status.repo.operationState.conflictedCount > 0 && (
            <button
              type="button"
              className="ig-mini-btn"
              onClick={() => post({ type: 'operationControl', action: 'resolveConflicts' })}
            >
              解决冲突
            </button>
          )}
          <button
            type="button"
            className="ig-mini-btn"
            disabled={status.repo.operationState.conflictedCount > 0}
            onClick={() => post({ type: 'operationControl', action: 'continue' })}
          >
            继续
          </button>
          <button
            type="button"
            className="ig-mini-btn danger"
            onClick={() => post({ type: 'operationControl', action: 'abort' })}
          >
            中止
          </button>
        </div>
      )}

      {activeTab === 'commit' && (
        <>
          {/* IDEA Commit Toolbar */}
          <div className="ig-commit-toolbar">
            <button type="button" className="ig-icon-btn" title="刷新状态" onClick={() => post({ type: 'refresh' })}>
              <IconRefresh size={13} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={checkedPaths.size === 0}
              title="撤销已勾选更改 (Rollback)"
              onClick={() => post({ type: 'rollbackFiles', paths: [...checkedPaths] })}
            >
              <IconRevert size={13} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={!selectedFile}
              title="显示差异 (IDEA Diff)"
              onClick={() => {
                if (selectedFile) {
                  post({
                    type: 'openDiff',
                    file: selectedFile.file,
                    files: [selectedFile.file],
                    activeIndex: 0,
                    staged: selectedFile.staged,
                  });
                }
              }}
            >
              <IconDiff size={13} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={totalChanged === 0}
              title="储藏更改 (Stash)"
              onClick={() => {
                setStashMsg('');
                setStashModalOpen(true);
              }}
            >
              <IconStash size={13} />
            </button>
            {status.mode === 'changelists' && (
              <button
                type="button"
                className="ig-icon-btn"
                title="新建更改列表 (Changelist)"
                onClick={() => {
                  setNewClName('');
                  setChangelistModalOpen(true);
                }}
              >
                <IconPlus size={13} />
              </button>
            )}
            <button
              type="button"
              className={`ig-icon-btn${groupByDir ? ' active' : ''}`}
              title="按目录分组"
              onClick={() => {
                const next = !groupByDir;
                setGroupByDir(next);
                post({ type: 'updatePreferences', patch: { groupFilesByDirectory: next } as Partial<UiPreferences> });
              }}
            >
              <IconFolder size={13} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title="全部展开"
              onClick={() => {
                setCollapsedSections(new Set());
                setExpandSig((n) => n + 1);
              }}
            >
              <IconExpandAll size={13} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title="全部收起"
              onClick={() => setCollapseSig((n) => n + 1)}
            >
              <IconCollapseAll size={13} />
            </button>

            <div style={{ flex: 1 }} />

            <select
              className="ig-select"
              style={{ height: 21, fontSize: 11 }}
              value={status.mode}
              title="切换 IDEA 更改列表模式 / Git 暂存区模式"
              onChange={(e) =>
                post({ type: 'setViewMode', mode: e.target.value as 'changelists' | 'staging' })
              }
            >
              <option value="changelists">更改列表</option>
              <option value="staging">暂存区</option>
            </select>
          </div>

          {/* Changes Tree Area */}
          <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
            {/* Conflicted Files */}
            {status.conflictedFiles.length > 0 && (
              <div>
                <div
                  className="ig-section-header conflict"
                  onClick={() => toggleSection('conflicts')}
                >
                  {collapsedSections.has('conflicts') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                  <span>合并冲突</span>
                  <span className="ig-section-count">{status.conflictedFiles.length}</span>
                  <div className="ig-section-actions">
                    <button
                      type="button"
                      className="ig-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        post({ type: 'operationControl', action: 'resolveConflicts' });
                      }}
                    >
                      三栏合并
                    </button>
                  </div>
                </div>
                {!collapsedSections.has('conflicts') && (
                  <FileTree
                    files={status.conflictedFiles}
                    groupByDirectory={groupByDir}
                    selectedPath={selectedFile?.file.path}
                    onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                    onDoubleClickFile={(f) => post({ type: 'openMergeEditor', path: f.path })}
                    renderFileActions={(f) => (
                      <button
                        type="button"
                        className="ig-mini-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          post({ type: 'openMergeEditor', path: f.path });
                        }}
                      >
                        解决
                      </button>
                    )}
                  />
                )}
              </div>
            )}

            {status.mode === 'changelists' ? (
              /* IDEA Changelists Mode */
              <>
                {status.changelists.map((cl) => {
                  const filesInCl = combinedTrackedFiles.filter((f) => f.changelistId === cl.id);
                  const clPaths = filesInCl.map((f) => f.path);
                  const checkedInCl = clPaths.filter((p) => checkedPaths.has(p)).length;
                  const allChecked = clPaths.length > 0 && checkedInCl === clPaths.length;
                  const someChecked = checkedInCl > 0 && !allChecked;
                  const isCol = collapsedSections.has(`cl:${cl.id}`);

                  return (
                    <div key={cl.id}>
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
                        {isCol ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                        <input
                          type="checkbox"
                          checked={allChecked}
                          ref={(el) => {
                            if (el) {
                              el.indeterminate = someChecked;
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => toggleCheck(clPaths, e.target.checked)}
                        />
                        <span style={{ fontWeight: cl.isActive ? 600 : 400 }}>{cl.name}</span>
                        <span className="ig-section-count">{filesInCl.length} 个文件</span>
                      </div>
                      {!isCol && filesInCl.length > 0 && (
                        <FileTree
                          files={filesInCl}
                          groupByDirectory={groupByDir}
                          selectedPath={selectedFile?.file.path}
                          showCheckboxes
                          checkedPaths={checkedPaths}
                          onToggleCheck={toggleCheck}
                          onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                          onClickFile={(f, idx) =>
                            post({ type: 'openDiff', file: f, files: filesInCl, activeIndex: idx, staged: false, preserveFocus: true })
                          }
                          onDoubleClickFile={(f, idx) =>
                            post({ type: 'openDiff', file: f, files: filesInCl, activeIndex: idx, staged: false, preserveFocus: false })
                          }
                          onContextMenuFile={(e, f, idx) => openFileMenu(e, f, filesInCl, idx, false)}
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
                    <div>
                      <div className="ig-section-header" onClick={() => toggleSection('untracked')}>
                        {isCol ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                        <input
                          type="checkbox"
                          checked={allU}
                          ref={(el) => {
                            if (el) {
                              el.indeterminate = someU;
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => toggleCheck(uPaths, e.target.checked)}
                        />
                        <span>未版本控制的文件</span>
                        <span className="ig-section-count">{status.untrackedFiles.length} 个文件</span>
                      </div>
                      {!isCol && (
                        <FileTree
                          files={status.untrackedFiles}
                          groupByDirectory={groupByDir}
                          selectedPath={selectedFile?.file.path}
                          showCheckboxes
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
                <div>
                  <div className="ig-section-header" onClick={() => toggleSection('staged')}>
                    {collapsedSections.has('staged') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                    <span>已暂存的更改</span>
                    <span className="ig-section-count">{status.stagedFiles.length}</span>
                    {status.stagedFiles.length > 0 && (
                      <div className="ig-section-actions">
                        <button
                          type="button"
                          className="ig-mini-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            post({ type: 'unstageFiles', paths: status.stagedFiles.map((f) => f.path) });
                          }}
                        >
                          全部取消
                        </button>
                      </div>
                    )}
                  </div>
                  {!collapsedSections.has('staged') && (
                    <FileTree
                      files={status.stagedFiles}
                      groupByDirectory={groupByDir}
                      selectedPath={selectedFile?.staged ? selectedFile.file.path : undefined}
                      onSelectFile={(f) => setSelectedFile({ file: f, staged: true })}
                      onClickFile={(f, idx) =>
                        post({ type: 'openDiff', file: f, files: status.stagedFiles, activeIndex: idx, staged: true, preserveFocus: true })
                      }
                      onDoubleClickFile={(f, idx) =>
                        post({ type: 'openDiff', file: f, files: status.stagedFiles, activeIndex: idx, staged: true, preserveFocus: false })
                      }
                      onContextMenuFile={(e, f, idx) => openFileMenu(e, f, status.stagedFiles, idx, true)}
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
                          -
                        </button>
                      )}
                      emptyText="暂存区为空"
                    />
                  )}
                </div>

                <div>
                  <div className="ig-section-header" onClick={() => toggleSection('unstaged')}>
                    {collapsedSections.has('unstaged') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                    <span>未暂存的更改</span>
                    <span className="ig-section-count">
                      {status.unstagedFiles.length + status.untrackedFiles.length}
                    </span>
                    {status.unstagedFiles.length + status.untrackedFiles.length > 0 && (
                      <div className="ig-section-actions">
                        <button
                          type="button"
                          className="ig-mini-btn"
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
                          全部暂存
                        </button>
                      </div>
                    )}
                  </div>
                  {!collapsedSections.has('unstaged') && (
                    <FileTree
                      files={[...status.unstagedFiles, ...status.untrackedFiles]}
                      groupByDirectory={groupByDir}
                      selectedPath={selectedFile && !selectedFile.staged ? selectedFile.file.path : undefined}
                      onSelectFile={(f) => setSelectedFile({ file: f, staged: false })}
                      onClickFile={(f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        post({ type: 'openDiff', file: f, files: all, activeIndex: idx, staged: false, preserveFocus: true });
                      }}
                      onDoubleClickFile={(f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        post({ type: 'openDiff', file: f, files: all, activeIndex: idx, staged: false, preserveFocus: false });
                      }}
                      onContextMenuFile={(e, f, idx) => {
                        const all = [...status.unstagedFiles, ...status.untrackedFiles];
                        openFileMenu(e, f, all, idx, false);
                      }}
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
                  checked={amend}
                  onChange={(e) => handleAmendToggle(e.target.checked)}
                />
                <span>修订 (Amend)</span>
              </label>
              <label>
                <input
                  type="checkbox"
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
                title="提交消息历史"
                onClick={() => setHistoryOpen((v) => !v)}
              >
                <IconHistory size={13} />
              </button>

              <Popover
                anchorEl={historyBtnRef.current}
                open={historyOpen}
                onClose={() => setHistoryOpen(false)}
                align="right"
              >
                <div style={{ fontSize: 11, color: 'var(--ig-fg-muted)', padding: '2px 6px 4px' }}>
                  最近提交消息
                </div>
                {status.commitHistory.length === 0 ? (
                  <div style={{ padding: 8, fontSize: 11, color: 'var(--ig-fg-muted)' }}>暂无历史消息</div>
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
              placeholder="提交消息 (⌘+Enter 提交)"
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
                {amend ? '修订提交' : '提交'}
              </button>
              <button
                type="button"
                className="ig-btn ig-btn-secondary"
                disabled={!commitMessage.trim()}
                onClick={() => handleCommit(true)}
              >
                提交并推送...
              </button>
            </div>
          </div>
        </>
      )}

      {/* Stash Tab */}
      {activeTab === 'stash' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="ig-commit-toolbar">
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              style={{ height: 22, padding: '0 8px' }}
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
              <IconRefresh size={13} />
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
                      <div style={{ marginTop: 6, paddingLeft: 12 }}>
                        <FileTree
                          files={s.files}
                          groupByDirectory={false}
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

      {/* Shelf Tab (IDEA Patch-Based Shelf) */}
      {activeTab === 'shelf' && (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div className="ig-commit-toolbar">
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              style={{ height: 22, padding: '0 8px' }}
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
              style={{ marginLeft: 4 }}
              onClick={() => post({ type: 'applyPatch' })}
            >
              应用补丁...
            </button>
            <div style={{ flex: 1 }} />
            <button type="button" className="ig-icon-btn" title="刷新" onClick={() => post({ type: 'refresh' })}>
              <IconRefresh size={13} />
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
                        className="ig-mini-btn danger"
                        onClick={() => post({ type: 'shelfAction', action: 'delete', id: sh.id })}
                      >
                        删除
                      </button>
                    </div>
                    {isExp && (
                      <div style={{ marginTop: 6, paddingLeft: 12 }}>
                        <FileTree
                          files={sh.files}
                          groupByDirectory={false}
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
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={stashIncludeUntracked}
              onChange={(e) => setStashIncludeUntracked(e.target.checked)}
            />
            <span>包含未跟踪的文件 (-u)</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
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

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
      {toast && <div className={`ig-toast ${toast.level}`}>{toast.message}</div>}
      <GlobalTooltip />
    </div>
  );
};
