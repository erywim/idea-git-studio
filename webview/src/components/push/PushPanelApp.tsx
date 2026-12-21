import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangedFile,
  ExtToPushPanelMessage,
  PushPanelToExtMessage,
  PushPreviewPayload,
} from '@protocol/messages';
import { applyEditorThemeCss } from '../../utils/editorTheme';
import { getVsCodeApi } from '../../vscodeApi';
import { FileTree } from '../common/FileTree';
import { GlobalTooltip } from '../common/GlobalTooltip';
import { SplitPane } from '../common/SplitPane';
import {
  IconBranch,
  IconClose,
  IconCollapseAll,
  IconDiff,
  IconExpandAll,
  IconFolder,
  IconPush,
  IconRefresh,
} from '../icons/IdeaIcons';

const vscode = getVsCodeApi();
const post = (msg: PushPanelToExtMessage) => vscode.postMessage(msg);

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);

interface PushLogState {
  command?: string;
  output: string;
  status: 'running' | 'success' | 'error' | 'cancelled';
}

function formatCommitDate(epochSeconds: number): string {
  if (!epochSeconds) {
    return '';
  }
  const d = new Date(epochSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const PushPanelApp: React.FC = () => {
  const [preview, setPreview] = useState<PushPreviewPayload | null>(null);
  const [busy, setBusy] = useState(true);
  const [busyMessage, setBusyMessage] = useState('正在加载待推送提交...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pushLog, setPushLog] = useState<PushLogState | null>(null);

  const [remoteName, setRemoteName] = useState('');
  const [remoteBranch, setRemoteBranch] = useState('');
  const [forceWithLease, setForceWithLease] = useState(false);
  const [pushTags, setPushTags] = useState(false);

  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [commitFilesCache, setCommitFilesCache] = useState<Record<string, ChangedFile[]>>({});
  const [selectedFilePath, setSelectedFilePath] = useState<string | undefined>(undefined);

  const [treeGrouped, setTreeGrouped] = useState(true);
  const [compactMiddlePackages, setCompactMiddlePackages] = useState(true);
  const [expandSignal, setExpandSignal] = useState(0);
  const [collapseSignal, setCollapseSignal] = useState(0);

  const initializedPrefsRef = useRef(false);
  const logBodyRef = useRef<HTMLPreElement>(null);

  const isPushing = pushLog?.status === 'running';

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtToPushPanelMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'previewLoaded':
          setPreview(msg.preview);
          setRemoteName(msg.preview.remoteName);
          setRemoteBranch(msg.preview.remoteBranch);
          setSelectedCommitHash(null);
          setSelectedFilePath(undefined);
          setCommitFilesCache({});
          setErrorMessage(null);
          setPushLog(null);
          setCompactMiddlePackages(msg.compactMiddlePackages);
          if (!initializedPrefsRef.current) {
            setTreeGrouped(msg.groupFilesByDirectory);
            initializedPrefsRef.current = true;
          }
          break;
        case 'commitFilesLoaded':
          setCommitFilesCache((prev) => ({ ...prev, [msg.hash]: msg.files }));
          break;
        case 'loading':
          setBusy(msg.busy);
          setBusyMessage(msg.busy ? (msg.message ?? '') : '');
          break;
        case 'pushLog':
          setPushLog({
            command: msg.command,
            output: msg.output,
            status: msg.status,
          });
          break;
        case 'error':
          setErrorMessage(msg.message);
          break;
        case 'editorThemeUpdated':
          applyEditorThemeCss(msg.css);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Auto-scroll live push/hook output log to bottom
  useEffect(() => {
    const el = logBodyRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [pushLog?.output, pushLog?.status]);

  const remoteOptions = useMemo(() => {
    if (!preview) {
      return [];
    }
    if (preview.availableRemotes.length === 0) {
      return remoteName ? [remoteName] : [];
    }
    return preview.availableRemotes.includes(remoteName)
      ? preview.availableRemotes
      : [remoteName, ...preview.availableRemotes];
  }, [preview, remoteName]);

  const activeFiles = useMemo(() => {
    if (!preview) {
      return [];
    }
    return selectedCommitHash ? (commitFilesCache[selectedCommitHash] ?? []) : preview.files;
  }, [preview, selectedCommitHash, commitFilesCache]);

  const activeCommit = useMemo(() => {
    if (!preview || !selectedCommitHash) {
      return null;
    }
    return preview.commits.find((c) => c.hash === selectedCommitHash) ?? null;
  }, [preview, selectedCommitHash]);

  const isLoadingCommitFiles = Boolean(
    selectedCommitHash && !(selectedCommitHash in commitFilesCache)
  );

  const selectCommit = useCallback(
    (hash: string | null) => {
      setSelectedCommitHash(hash);
      setSelectedFilePath(undefined);
      if (hash && !(hash in commitFilesCache)) {
        post({ type: 'loadCommitFiles', hash });
      }
    },
    [commitFilesCache]
  );

  const commitTargetChange = useCallback(
    (nextRemote: string, nextBranch: string) => {
      if (!preview) {
        return;
      }
      const cleanBranch = nextBranch.trim() || preview.localBranch;
      if (nextRemote !== preview.remoteName || cleanBranch !== preview.remoteBranch) {
        post({ type: 'refresh', remoteName: nextRemote, remoteBranch: cleanBranch });
      }
    },
    [preview]
  );

  const handleRefresh = useCallback(() => {
    if (busy) {
      return;
    }
    const cleanBranch = remoteBranch.trim() || preview?.localBranch;
    post({
      type: 'refresh',
      remoteName: remoteName || undefined,
      remoteBranch: cleanBranch || undefined,
    });
  }, [busy, preview?.localBranch, remoteBranch, remoteName]);

  const handleClose = useCallback(() => {
    post({ type: 'close' });
  }, []);

  const handleCancelOrClose = useCallback(() => {
    if (isPushing) {
      post({ type: 'cancelPush' });
    } else {
      post({ type: 'close' });
    }
  }, [isPushing]);

  const handlePush = useCallback(() => {
    if (!preview || busy) {
      return;
    }
    setErrorMessage(null);
    post({
      type: 'executePush',
      localBranch: preview.localBranch,
      remoteName: remoteName || preview.remoteName,
      remoteBranch: remoteBranch.trim() || preview.localBranch,
      forceWithLease,
      pushTags,
    });
  }, [busy, forceWithLease, preview, pushTags, remoteBranch, remoteName]);

  const openSelectedOrFirstDiff = useCallback(() => {
    if (activeFiles.length === 0) {
      return;
    }
    const idx = selectedFilePath
      ? Math.max(
          0,
          activeFiles.findIndex((f) => f.path === selectedFilePath)
        )
      : 0;
    post({
      type: 'openFileDiff',
      files: activeFiles,
      activeIndex: idx,
      commitHash: selectedCommitHash ?? undefined,
    });
  }, [activeFiles, selectedCommitHash, selectedFilePath]);

  // Global keyboard shortcuts: Esc aborts push or closes, Cmd/Ctrl+Enter pushes, Up/Down navigates commits
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancelOrClose();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handlePush();
        return;
      }

      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return;
      }

      if (!preview || preview.commits.length === 0) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items: Array<string | null> = [null, ...preview.commits.map((c) => c.hash)];
        const curIdx = items.indexOf(selectedCommitHash);
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(items.length - 1, curIdx + 1)
            : Math.max(0, curIdx - 1);
        if (nextIdx !== curIdx) {
          selectCommit(items[nextIdx]);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCancelOrClose, handlePush, preview, selectCommit, selectedCommitHash]);

  const pushButtonLabel = useMemo(() => {
    const count = preview?.commits.length ?? 0;
    if (isPushing) {
      return '推送中...';
    }
    if (forceWithLease) {
      return `安全强推 (${count})`;
    }
    return `推送 (${count})`;
  }, [forceWithLease, isPushing, preview?.commits.length]);

  const pushLogStatusText =
    pushLog?.status === 'running'
      ? '正在执行推送 / Git Hook...'
      : pushLog?.status === 'cancelled'
        ? '已强制中止'
        : pushLog?.status === 'error'
          ? '执行失败'
          : '执行完成';

  return (
    <div className="ig-push-backdrop">
      <div className="ig-push-dialog" role="dialog" aria-modal="true" aria-label="推送提交 (Push)">
        {/* Header */}
        <div className="ig-push-header">
          <div className="ig-push-header-title">
            <IconPush size={16} color="var(--ig-toolbar-push)" />
            <span>推送提交 (Push)</span>
            {preview && (
              <span className="ig-push-header-branch" title={preview.localBranch}>
                <IconBranch size={12} />
                {preview.localBranch}
              </span>
            )}
          </div>
          <div className="ig-push-header-actions">
            <span className="ig-push-shortcut-hint">
              {isPushing
                ? 'Esc 强制中止推送'
                : IS_MAC
                  ? '⌘↵ 推送 · Esc 关闭'
                  : 'Ctrl+Enter 推送 · Esc 关闭'}
            </span>
            <button
              type="button"
              className="ig-icon-btn"
              title="重新加载待推送提交"
              disabled={busy}
              onClick={handleRefresh}
            >
              <IconRefresh size={14} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title={isPushing ? '强制中止推送并关闭' : '关闭 (Esc)'}
              onClick={handleClose}
            >
              <IconClose size={14} />
            </button>
          </div>
          {busy && (
            <div className="ig-push-progress-overlay">
              <div className="ig-progress-track">
                <div className="ig-progress-bar" />
              </div>
            </div>
          )}
        </div>

        {/* Remote Target Selector */}
        {preview && (
          <div className="ig-push-target-bar">
            <div className="ig-push-target-route">
              <span className="ig-push-local-branch">
                <IconBranch size={13} color="var(--ig-ref-local)" />
                <span>{preview.localBranch}</span>
              </span>
              <span className="ig-push-arrow">→</span>
              <select
                className="ig-select ig-push-remote-select"
                value={remoteName}
                aria-label="选择目标远程仓库"
                disabled={busy}
                onChange={(e) => {
                  const nextRemote = e.target.value;
                  setRemoteName(nextRemote);
                  commitTargetChange(nextRemote, remoteBranch);
                }}
              >
                {remoteOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <span className="ig-push-arrow">/</span>
              <input
                className="ig-input ig-push-branch-input"
                value={remoteBranch}
                aria-label="目标远程分支名"
                disabled={busy}
                onChange={(e) => setRemoteBranch(e.target.value)}
                onBlur={() => commitTargetChange(remoteName, remoteBranch)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                    e.preventDefault();
                    commitTargetChange(remoteName, remoteBranch);
                  }
                }}
              />
              {preview.isNewRemoteBranch ? (
                <span className="ig-push-badge new-branch">新建远程分支</span>
              ) : (
                <span className="ig-push-badge compare">
                  对比 {preview.remoteName}/{preview.remoteBranch}
                </span>
              )}
            </div>
            <div className="ig-push-summary-stats">
              {preview.commits.length} 个提交 · {preview.files.length} 个文件
            </div>
          </div>
        )}

        {/* Inline Error Banner */}
        {errorMessage && (
          <div className="ig-push-error-banner" role="alert">
            <div className="ig-push-error-text">{errorMessage}</div>
            <button
              type="button"
              className="ig-icon-btn"
              title="关闭错误提示"
              onClick={() => setErrorMessage(null)}
            >
              <IconClose size={13} />
            </button>
          </div>
        )}

        {/* Main 2-Pane Split View */}
        <div className="ig-push-body">
          {!preview ? (
            <div className="ig-push-split-frame">
              <div className="ig-empty-state">
                {busy ? busyMessage || '正在加载待推送提交...' : '无法加载待推送预览，请点击右上角刷新重试。'}
              </div>
            </div>
          ) : (
            <div className="ig-push-split-frame">
              <SplitPane
                direction="horizontal"
                initialSize={430}
                minFirst={240}
                minSecond={240}
                first={
                  <div className="ig-push-pane">
                    <div className="ig-push-pane-header">
                      <span className="ig-push-pane-header-title">
                        待推送提交 ({preview.commits.length})
                      </span>
                    </div>
                    <div className="ig-push-commit-list">
                      <div
                        className={`ig-push-commit-row all-row${selectedCommitHash === null ? ' selected' : ''}`}
                        onClick={() => selectCommit(null)}
                      >
                        <span className="ig-push-commit-subject">
                          全部待推送更改 ({preview.files.length} 个文件)
                        </span>
                      </div>
                      {preview.commits.length === 0 ? (
                        <div className="ig-empty-state">没有新的待推送提交</div>
                      ) : (
                        preview.commits.map((c) => {
                          const isSel = selectedCommitHash === c.hash;
                          return (
                            <div
                              key={c.hash}
                              className={`ig-push-commit-row${isSel ? ' selected' : ''}`}
                              title={`${c.shortHash} ${c.subject} — ${c.authorName}`}
                              onClick={() => selectCommit(c.hash)}
                            >
                              <code className="ig-push-commit-hash">{c.shortHash}</code>
                              <span className="ig-push-commit-subject">{c.subject}</span>
                              <span className="ig-push-commit-author">{c.authorName}</span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                }
                second={
                  <div className="ig-push-pane">
                    <div className="ig-push-pane-header">
                      <span className="ig-push-pane-header-title">
                        {activeCommit
                          ? `${activeCommit.shortHash} 的文件更改 (${activeFiles.length})`
                          : `全部更改文件 (${activeFiles.length})`}
                      </span>
                      <div className="ig-push-pane-header-tools">
                        {activeFiles.length > 0 && (
                          <span className="ig-push-pane-hint">双击查看差异</span>
                        )}
                        <button
                          type="button"
                          className="ig-icon-btn"
                          style={{ width: 22, height: 22 }}
                          title="打开选中文件的 IDEA 差异视图"
                          disabled={activeFiles.length === 0}
                          onClick={openSelectedOrFirstDiff}
                        >
                          <IconDiff size={13} />
                        </button>
                        {treeGrouped && activeFiles.length > 0 && (
                          <>
                            <button
                              type="button"
                              className="ig-icon-btn"
                              style={{ width: 22, height: 22 }}
                              title="全部展开"
                              onClick={() => setExpandSignal((s) => s + 1)}
                            >
                              <IconExpandAll size={13} />
                            </button>
                            <button
                              type="button"
                              className="ig-icon-btn"
                              style={{ width: 22, height: 22 }}
                              title="全部折叠"
                              onClick={() => setCollapseSignal((s) => s + 1)}
                            >
                              <IconCollapseAll size={13} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className={`ig-icon-btn${treeGrouped ? ' active' : ''}`}
                          style={{ width: 22, height: 22 }}
                          title={treeGrouped ? '切换为平铺列表' : '按目录分组'}
                          onClick={() => setTreeGrouped((v) => !v)}
                        >
                          <IconFolder size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="ig-push-file-list">
                      {isLoadingCommitFiles ? (
                        <div className="ig-empty-state">加载文件列表...</div>
                      ) : (
                        <FileTree
                          files={activeFiles}
                          groupByDirectory={treeGrouped}
                          compactMiddlePackages={compactMiddlePackages}
                          selectedPath={selectedFilePath}
                          showStatusBadge
                          expandSignal={expandSignal}
                          collapseSignal={collapseSignal}
                          onSelectFile={(file) => setSelectedFilePath(file.path)}
                          onDoubleClickFile={(_file, idx) =>
                            post({
                              type: 'openFileDiff',
                              files: activeFiles,
                              activeIndex: idx,
                              commitHash: selectedCommitHash ?? undefined,
                            })
                          }
                          emptyText="没有文件更改"
                        />
                      )}
                    </div>

                    {activeCommit && (
                      <div className="ig-push-commit-meta">
                        <div className="ig-push-commit-meta-subject" title={activeCommit.subject}>
                          {activeCommit.subject}
                        </div>
                        {activeCommit.body.trim() && (
                          <div className="ig-push-commit-meta-body" title={activeCommit.body.trim()}>
                            {activeCommit.body.trim().split('\n')[0]}
                          </div>
                        )}
                        <div className="ig-push-commit-meta-sub">
                          <code className="ig-push-commit-meta-hash">{activeCommit.shortHash}</code>
                          <span>
                            {activeCommit.authorName}
                            {activeCommit.authorEmail ? ` <${activeCommit.authorEmail}>` : ''}
                          </span>
                          {activeCommit.authorDate > 0 && (
                            <span>{formatCommitDate(activeCommit.authorDate)}</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                }
              />
            </div>
          )}

          {/* Live Push & Git Hook Output Drawer */}
          {pushLog && (
            <div className={`ig-push-log-panel status-${pushLog.status}`}>
              <div className="ig-push-log-header">
                <div className="ig-push-log-title">
                  {pushLog.status === 'running' && <span className="ig-running-dot" />}
                  <span>推送与 Git Hook 实时输出</span>
                  <span className={`ig-push-log-status status-${pushLog.status}`}>
                    {pushLogStatusText}
                  </span>
                </div>
                {pushLog.command && (
                  <code className="ig-push-log-cmd" title={pushLog.command}>
                    $ {pushLog.command}
                  </code>
                )}
                {!isPushing && (
                  <button
                    type="button"
                    className="ig-icon-btn"
                    style={{ width: 20, height: 20 }}
                    title="收起日志"
                    onClick={() => setPushLog(null)}
                  >
                    <IconClose size={12} />
                  </button>
                )}
              </div>
              <pre ref={logBodyRef} className="ig-push-log-body">
                {pushLog.output ||
                  (pushLog.status === 'running'
                    ? '等待 Git / pre-push hook 输出...'
                    : '(无输出)')}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="ig-push-footer">
          <div className="ig-push-footer-options">
            <label className="ig-push-checkbox-label">
              <input
                type="checkbox"
                className="ig-checkbox"
                checked={pushTags}
                disabled={busy}
                onChange={(e) => setPushTags(e.target.checked)}
              />
              <span>推送标签</span>
            </label>
            <label className={`ig-push-checkbox-label${forceWithLease ? ' warn' : ''}`}>
              <input
                type="checkbox"
                className="ig-checkbox"
                checked={forceWithLease}
                disabled={busy}
                onChange={(e) => setForceWithLease(e.target.checked)}
              />
              <span>安全强推 (--force-with-lease)</span>
            </label>
          </div>
          <div className="ig-push-footer-actions">
            {busy && busyMessage && <span className="ig-push-busy-text">{busyMessage}</span>}
            {isPushing ? (
              <button
                type="button"
                className="ig-btn ig-btn-danger ig-push-abort-btn"
                title="强制终止正在运行的 Git Push 与 Git Hook 子进程 (Esc)"
                onClick={handleCancelOrClose}
              >
                <IconClose size={12} />
                <span>强制中止推送</span>
              </button>
            ) : (
              <button
                type="button"
                className="ig-btn ig-btn-secondary ig-push-cancel-btn"
                onClick={handleClose}
              >
                取消
              </button>
            )}
            <button
              type="button"
              className="ig-btn ig-btn-primary ig-push-submit-btn"
              disabled={busy || !preview}
              onClick={handlePush}
            >
              <IconPush size={13} />
              <span>{pushButtonLabel}</span>
            </button>
          </div>
        </div>
      </div>
      <GlobalTooltip />
    </div>
  );
};
