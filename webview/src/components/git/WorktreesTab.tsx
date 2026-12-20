import React, { useMemo, useState } from 'react';
import type { WorktreeInfo } from '@protocol/messages';
import {
  IconClose,
  IconCopy,
  IconExternal,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTarget,
  IconTrash,
  IconWorktree,
} from '../icons/IdeaIcons';

interface WorktreesTabProps {
  worktrees: WorktreeInfo[];
  loading: boolean;
  onOpenNewWindow: (worktree: WorktreeInfo) => void;
  onCreateWorktree: () => void;
  onRemoveWorktree: (worktree: WorktreeInfo) => void;
  onPruneWorktrees: () => void;
  onRefresh: () => void;
  onViewInLog: (branchName?: string, headHash?: string) => void;
  onCopyPath: (path: string) => void;
}

type ScopeFilter = 'all' | 'linked' | 'dirty' | 'prunable';

function getPathBaseName(wtPath: string): string {
  const cleaned = wtPath.replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

export const WorktreesTab: React.FC<WorktreesTabProps> = ({
  worktrees,
  loading,
  onOpenNewWindow,
  onCreateWorktree,
  onRemoveWorktree,
  onPruneWorktrees,
  onRefresh,
  onViewInLog,
  onCopyPath,
}) => {
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');

  const nonBare = useMemo(() => worktrees.filter((w) => !w.isBare), [worktrees]);
  const linkedCount = useMemo(() => nonBare.filter((w) => !w.isMain).length, [nonBare]);
  const dirtyCount = useMemo(
    () => nonBare.filter((w) => !w.prunable && (w.changedFilesCount ?? 0) > 0).length,
    [nonBare]
  );
  const prunableCount = useMemo(() => nonBare.filter((w) => w.prunable).length, [nonBare]);

  const sorted = useMemo(() => {
    const rank = (w: WorktreeInfo): number => {
      if (w.isCurrent) {
        return 0;
      }
      if (w.prunable) {
        return 3;
      }
      if (w.isMain) {
        return 1;
      }
      return 2;
    };
    return [...nonBare].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) {
        return ra - rb;
      }
      const labelA = a.branch || getPathBaseName(a.path);
      const labelB = b.branch || getPathBaseName(b.path);
      return labelA.localeCompare(labelB);
    });
  }, [nonBare]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sorted.filter((wt) => {
      if (scope === 'linked' && wt.isMain) {
        return false;
      }
      if (scope === 'dirty' && (wt.prunable || (wt.changedFilesCount ?? 0) === 0)) {
        return false;
      }
      if (scope === 'prunable' && !wt.prunable) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        (wt.branch?.toLowerCase().includes(q) ?? false) ||
        wt.path.toLowerCase().includes(q) ||
        wt.headHash.toLowerCase().includes(q) ||
        (wt.headSubject?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sorted, scope, search]);

  return (
    <div className="ig-worktrees-root">
      {/* Top Toolbar */}
      <div className="ig-wt-toolbar">
        <div className="ig-search-box" style={{ width: 240 }}>
          <IconSearch size={13} color="var(--ig-fg-muted)" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索分支、目录路径或提交..."
            aria-label="搜索工作树"
          />
          {search && (
            <button
              type="button"
              className="ig-search-toggle"
              title="清除搜索"
              onClick={() => setSearch('')}
            >
              <IconClose size={10} />
            </button>
          )}
        </div>

        <div className="ig-wt-scope-group">
          <button
            type="button"
            className={`ig-wt-scope-btn${scope === 'all' ? ' active' : ''}`}
            onClick={() => setScope('all')}
          >
            全部 ({nonBare.length})
          </button>
          {linkedCount > 0 && (
            <button
              type="button"
              className={`ig-wt-scope-btn${scope === 'linked' ? ' active' : ''}`}
              onClick={() => setScope('linked')}
            >
              链接工作树 ({linkedCount})
            </button>
          )}
          {dirtyCount > 0 && (
            <button
              type="button"
              className={`ig-wt-scope-btn${scope === 'dirty' ? ' active' : ''}`}
              onClick={() => setScope('dirty')}
            >
              有未提交更改 ({dirtyCount})
            </button>
          )}
          {prunableCount > 0 && (
            <button
              type="button"
              className={`ig-wt-scope-btn danger${scope === 'prunable' ? ' active' : ''}`}
              onClick={() => setScope('prunable')}
            >
              已失效 ({prunableCount})
            </button>
          )}
        </div>

        <div style={{ flex: 1 }} />

        {prunableCount > 0 && (
          <button
            type="button"
            className="ig-btn ig-btn-secondary ig-wt-toolbar-btn"
            onClick={onPruneWorktrees}
          >
            清理失效 ({prunableCount})
          </button>
        )}

        <button
          type="button"
          className="ig-btn ig-btn-primary ig-wt-toolbar-btn"
          onClick={onCreateWorktree}
        >
          <IconPlus size={12} />
          <span>新建 Worktree</span>
        </button>

        <button
          type="button"
          className="ig-icon-btn"
          title="刷新工作树状态"
          onClick={onRefresh}
          style={loading ? { opacity: 0.5 } : undefined}
        >
          <IconRefresh />
        </button>
      </div>

      {/* Worktree List */}
      <div className="ig-wt-list">
        {filtered.length === 0 ? (
          <div className="ig-empty-state">
            <div>{nonBare.length === 0 ? '未检测到任何 Git Worktree' : '没有匹配筛选条件的工作树'}</div>
          </div>
        ) : (
          filtered.map((wt) => {
            const folderName = getPathBaseName(wt.path);
            const title = wt.branch || `游离 HEAD (${wt.headHash.slice(0, 7)})`;
            const iconColor = wt.prunable
              ? 'var(--ig-status-conflict)'
              : wt.isCurrent
                ? 'var(--ig-ref-head)'
                : wt.isMain
                  ? 'var(--ig-ref-local)'
                  : 'var(--ig-focus)';

            return (
              <div
                key={wt.path}
                className={`ig-wt-row${wt.isCurrent ? ' current' : ''}${wt.prunable ? ' prunable' : ''}`}
                onDoubleClick={() => {
                  if (!wt.isCurrent && !wt.prunable) {
                    onOpenNewWindow(wt);
                  }
                }}
              >
                <div className="ig-wt-row-icon">
                  <IconWorktree size={15} color={iconColor} />
                </div>

                <div className="ig-wt-row-main">
                  <div className="ig-wt-row-top">
                    <span className="ig-wt-title" title={title}>
                      {title}
                    </span>
                    {wt.branch && folderName !== wt.branch && (
                      <span className="ig-wt-folder-hint" title={wt.path}>
                        ({folderName})
                      </span>
                    )}
                    {wt.isCurrent && <span className="ig-wt-badge current">当前窗口</span>}
                    {wt.isMain && <span className="ig-wt-badge main">主仓库</span>}
                    {wt.locked && (
                      <span className="ig-wt-badge warn" title={wt.lockReason || '已锁定'}>
                        已锁定
                      </span>
                    )}
                    {wt.prunable && (
                      <span className="ig-wt-badge danger" title={wt.prunableReason || '目录已不存在'}>
                        目录已失效
                      </span>
                    )}
                    {!wt.prunable && wt.changedFilesCount !== undefined && (
                      wt.changedFilesCount > 0 ? (
                        <span className="ig-wt-badge dirty">
                          {wt.changedFilesCount} 个未提交更改
                        </span>
                      ) : (
                        <span className="ig-wt-badge clean">干净</span>
                      )
                    )}
                  </div>

                  <div className="ig-wt-row-sub">
                    <span className="ig-wt-path" title={wt.path}>
                      {wt.path}
                    </span>
                    {wt.headHash && (
                      <span className="ig-wt-commit" title={wt.headSubject || wt.headHash}>
                        <span className="ig-wt-hash">{wt.headHash.slice(0, 7)}</span>
                        {wt.headSubject && <span className="ig-wt-subject">{wt.headSubject}</span>}
                        {wt.headDateFormatted && (
                          <span className="ig-wt-date">{wt.headDateFormatted}</span>
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="ig-wt-row-actions">
                  {!wt.isCurrent && !wt.prunable && (
                    <button
                      type="button"
                      className="ig-btn ig-btn-primary ig-wt-open-btn"
                      title={`在新 VS Code 窗口中打开 ${wt.path}`}
                      onClick={() => onOpenNewWindow(wt)}
                    >
                      <IconExternal size={12} />
                      <span>在新窗口打开</span>
                    </button>
                  )}
                  {wt.prunable && (
                    <button
                      type="button"
                      className="ig-btn ig-btn-secondary ig-wt-open-btn"
                      title="执行 git worktree prune 清理失效记录"
                      onClick={onPruneWorktrees}
                    >
                      清理记录
                    </button>
                  )}
                  <button
                    type="button"
                    className="ig-icon-btn"
                    title={wt.branch ? `在日志中筛选分支 ${wt.branch}` : `在日志中跳转到 ${wt.headHash.slice(0, 7)}`}
                    onClick={() => onViewInLog(wt.branch, wt.headHash)}
                  >
                    <IconTarget size={13} />
                  </button>
                  <button
                    type="button"
                    className="ig-icon-btn"
                    title="复制 Worktree 目录路径"
                    onClick={() => onCopyPath(wt.path)}
                  >
                    <IconCopy size={13} />
                  </button>
                  {!wt.isMain && !wt.isCurrent && (
                    <button
                      type="button"
                      className="ig-icon-btn ig-wt-del-btn"
                      title={wt.prunable ? '清理失效 Worktree' : '移除 Worktree'}
                      onClick={() => onRemoveWorktree(wt)}
                    >
                      <IconTrash size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}

        {linkedCount === 0 && nonBare.length > 0 && !search && scope === 'all' && (
          <div className="ig-wt-hint">
            当前仓库仅有主工作树。点击右上角「新建 Worktree」或在左侧分支树右键任意分支，即可快速创建链接工作树并在新窗口打开。
          </div>
        )}
      </div>
    </div>
  );
};
