import React, { useMemo, useRef, useState } from 'react';
import type { BranchInfo, RepoOperationState, TagInfo, WorktreeInfo } from '@protocol/messages';
import {
  IconBranch,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCollapseAll,
  IconCompare,
  IconExpandAll,
  IconExternal,
  IconFetch,
  IconFolder,
  IconHistory,
  IconIncomingArrow,
  IconOutgoingArrow,
  IconPlus,
  IconPull,
  IconRefTag,
  IconSearch,
  IconSettings,
  IconStar,
  IconTarget,
  IconTrash,
  IconWorktree,
} from '../icons/IdeaIcons';
import { Popover } from '../common/Popover';
import type { ContextMenuEntry } from '../common/ContextMenu';
import { buildBranchTree, type BranchTreeNode } from '../../utils/branchTree';

interface BranchesPaneProps {
  branches: BranchInfo[];
  tags: TagInfo[];
  worktrees: WorktreeInfo[];
  headBranch: string;
  isDetached: boolean;
  operationState?: RepoOperationState;
  selectedBranch: BranchInfo | null;
  isHeadFiltered?: boolean;
  groupByDirectory: boolean;
  showBranchesPane: boolean;
  onToggleShowBranches: () => void;
  onSelectBranch: (branch: BranchInfo | null) => void;
  onFilterByBranch: (branchName: string) => void;
  onNavigateToHash: (hash: string) => void;
  onOpenWorktree: (worktreePath: string) => void;
  onWorktreeAction: (action: 'openNewWindow' | 'remove' | 'prune' | 'create', worktree?: WorktreeInfo) => void;
  onOpenWorktreesTab: () => void;
  onBranchAction: (
    action:
      | 'checkout'
      | 'newBranchFrom'
      | 'checkoutAndRebase'
      | 'rebaseOnto'
      | 'mergeIntoCurrent'
      | 'rename'
      | 'delete'
      | 'push'
      | 'pull'
      | 'update'
      | 'fetch'
      | 'toggleFavorite'
      | 'compareWithCurrent'
      | 'showDiffWithWorking'
      | 'openWorktree'
      | 'createWorktree'
      | 'removeWorktree',
    branch: BranchInfo
  ) => void;
  onTagAction: (action: 'checkout' | 'newBranchFrom' | 'delete' | 'push', tag: TagInfo) => void;
  onNewBranchClick: () => void;
  onFetchAll: () => void;
  onToggleGroupByDirectory: () => void;
  onOpenContextMenu: (x: number, y: number, items: ContextMenuEntry[]) => void;
  onCopyText: (text: string, label?: string) => void;
  onOpenOnRemote: (kind: 'branch', value: string) => void;
  onManageRemotes: () => void;
}

export const BranchesPane: React.FC<BranchesPaneProps> = ({
  branches,
  tags,
  worktrees,
  headBranch,
  isDetached,
  operationState,
  selectedBranch,
  isHeadFiltered = false,
  groupByDirectory,
  showBranchesPane,
  onToggleShowBranches,
  onSelectBranch,
  onFilterByBranch,
  onNavigateToHash,
  onOpenWorktree,
  onWorktreeAction,
  onOpenWorktreesTab,
  onBranchAction,
  onTagAction,
  onNewBranchClick,
  onFetchAll,
  onToggleGroupByDirectory,
  onOpenContextMenu,
  onCopyText,
  onOpenOnRemote,
  onManageRemotes,
}) => {
  const [search, setSearch] = useState('');
  const [onlyMineOrFav, setOnlyMineOrFav] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(['group:tags']));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);

  const normalizedQuery = search.trim().toLowerCase();

  const matchesSearch = (name: string) =>
    !normalizedQuery || name.toLowerCase().includes(normalizedQuery);

  const filteredBranches = useMemo(
    () =>
      branches.filter((b) => {
        if (!matchesSearch(b.name)) {
          return false;
        }
        if (onlyMineOrFav && !b.isFavorite && !b.isCurrent) {
          return false;
        }
        return true;
      }),
    [branches, normalizedQuery, onlyMineOrFav]
  );

  const favorites = useMemo(() => filteredBranches.filter((b) => b.isFavorite), [filteredBranches]);
  const recent = useMemo(
    () => filteredBranches.filter((b) => b.isRecent && !b.isCurrent),
    [filteredBranches]
  );
  const localBranches = useMemo(
    () => filteredBranches.filter((b) => b.type === 'local'),
    [filteredBranches]
  );
  const remoteBranches = useMemo(
    () => filteredBranches.filter((b) => b.type === 'remote'),
    [filteredBranches]
  );
  const filteredTags = useMemo(
    () => tags.filter((t) => matchesSearch(t.name)),
    [tags, normalizedQuery]
  );
  const linkedWorktrees = useMemo(
    () =>
      worktrees.filter(
        (wt) =>
          !wt.isBare &&
          !wt.isCurrent &&
          (!normalizedQuery ||
            (wt.branch?.toLowerCase().includes(normalizedQuery) ?? false) ||
            wt.path.toLowerCase().includes(normalizedQuery))
      ),
    [worktrees, normalizedQuery]
  );
  const totalLinkedWorktrees = useMemo(
    () => worktrees.filter((wt) => !wt.isBare && !wt.isCurrent).length,
    [worktrees]
  );

  const localTree = useMemo(
    () => buildBranchTree(localBranches, groupByDirectory, 'local'),
    [localBranches, groupByDirectory]
  );
  const remoteTree = useMemo(
    () => buildBranchTree(remoteBranches, groupByDirectory, 'remote'),
    [remoteBranches, groupByDirectory]
  );

  const toggleGroup = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () =>
    setCollapsed(
      new Set(['group:favorites', 'group:recent', 'group:local', 'group:remote', 'group:worktrees', 'group:tags'])
    );

  const openBranchMenu = (e: React.MouseEvent, b: BranchInfo) => {
    e.preventDefault();
    onSelectBranch(b);
    const items: ContextMenuEntry[] = [
      ...(b.worktreePath
        ? [
            {
              id: 'openWorktree',
              label: b.worktreePrunable ? '清理失效 Worktree...' : '在新窗口中打开 Worktree',
              onClick: () => onBranchAction('openWorktree', b),
            },
            {
              id: 'copyWorktreePath',
              label: '复制 Worktree 路径',
              onClick: () => onCopyText(b.worktreePath!, 'Worktree 路径'),
            },
            { type: 'separator' as const },
          ]
        : []),
      ...(!b.isCurrent && !b.worktreePath
        ? [{ id: 'checkout', label: '签出 (Checkout)', onClick: () => onBranchAction('checkout', b) }]
        : []),
      {
        id: 'newBranchFrom',
        label: `从 '${b.name}' 新建分支...`,
        onClick: () => onBranchAction('newBranchFrom', b),
      },
      ...(!b.isCurrent && !b.worktreePath
        ? [
            {
              id: 'createWorktree',
              label: '创建 Worktree 并在新窗口打开...',
              onClick: () => onBranchAction('createWorktree', b),
            },
          ]
        : []),
      ...(!b.isCurrent
        ? [
            ...(!b.worktreePath
              ? [
                  {
                    id: 'checkoutAndRebase',
                    label: `签出并变基到 '${headBranch}'`,
                    onClick: () => onBranchAction('checkoutAndRebase', b),
                  },
                ]
              : []),
            { type: 'separator' as const },
            {
              id: 'compare',
              label: `与 '${headBranch}' 进行比较`,
              onClick: () => onBranchAction('compareWithCurrent', b),
            },
            {
              id: 'diffWorking',
              label: '显示与工作树的差异',
              onClick: () => onBranchAction('showDiffWithWorking', b),
            },
            { type: 'separator' as const },
            {
              id: 'rebaseOnto',
              label: `将 '${headBranch}' 变基到 '${b.name}'`,
              onClick: () => onBranchAction('rebaseOnto', b),
            },
            {
              id: 'merge',
              label: `将 '${b.name}' 合并到 '${headBranch}'`,
              onClick: () => onBranchAction('mergeIntoCurrent', b),
            },
          ]
        : []),
      { type: 'separator' },
      ...(b.isCurrent
        ? [
            { id: 'pull', label: `更新 '${b.name}' (拉取 / Rebase)...`, onClick: () => onBranchAction('pull', b) },
            { id: 'push', label: '推送 (Push)...', onClick: () => onBranchAction('push', b) },
          ]
        : b.type === 'local'
          ? [
              { id: 'update', label: `更新 '${b.name}'`, onClick: () => onBranchAction('update', b) },
            ]
          : [
              { id: 'update', label: `提取 '${b.name}' (Fetch)`, onClick: () => onBranchAction('update', b) },
            ]),
      ...(b.type === 'local'
        ? [{ id: 'rename', label: '重命名...', onClick: () => onBranchAction('rename', b) }]
        : []),
      ...(b.worktreePath
        ? [
            {
              id: 'removeWorktree',
              label: b.worktreePrunable ? '清理失效 Worktree' : '移除 Worktree...',
              danger: true,
              onClick: () => onBranchAction('removeWorktree', b),
            },
          ]
        : []),
      ...(!b.isCurrent
        ? [
            {
              id: 'delete',
              label: b.type === 'remote' ? '删除远程分支...' : '删除分支',
              danger: true,
              onClick: () => onBranchAction('delete', b),
            },
          ]
        : []),
      { type: 'separator' },
      {
        id: 'filter',
        label: '在日志中筛选此分支',
        onClick: () => onFilterByBranch(b.name),
      },
      {
        id: 'nav',
        label: '在日志中导航到分支 Head',
        onClick: () => onNavigateToHash(b.hash),
      },
      {
        id: 'fav',
        label: b.isFavorite ? '取消收藏' : '标记为收藏项',
        onClick: () => onBranchAction('toggleFavorite', b),
      },
      {
        id: 'copy',
        label: '复制分支名',
        onClick: () => onCopyText(b.name, '分支名'),
      },
      {
        id: 'remote',
        label: '在远程仓库中打开',
        onClick: () =>
          onOpenOnRemote(
            'branch',
            b.type === 'remote' ? b.name.replace(/^[^/]+\//, '') : b.name
          ),
      },
    ];
    onOpenContextMenu(e.clientX, e.clientY, items);
  };

  const openWorktreeMenu = (e: React.MouseEvent, wt: WorktreeInfo) => {
    e.preventDefault();
    onOpenContextMenu(e.clientX, e.clientY, [
      {
        id: 'openWt',
        label: wt.prunable ? '清理失效 Worktree...' : '在新窗口中打开 Worktree',
        onClick: () => onOpenWorktree(wt.path),
      },
      ...(wt.branch
        ? [{ id: 'filterWt', label: '在日志中筛选此分支', onClick: () => onFilterByBranch(wt.branch!) }]
        : []),
      ...(wt.headHash
        ? [{ id: 'navWt', label: '在日志中导航到 Head', onClick: () => onNavigateToHash(wt.headHash) }]
        : []),
      { type: 'separator' },
      { id: 'copyWt', label: '复制 Worktree 路径', onClick: () => onCopyText(wt.path, 'Worktree 路径') },
      { id: 'manageWt', label: '打开 Worktree 管理页', onClick: onOpenWorktreesTab },
      ...(!wt.isMain && !wt.isCurrent
        ? [
            { type: 'separator' as const },
            {
              id: 'removeWt',
              label: wt.prunable ? '清理失效 Worktree' : '移除 Worktree...',
              danger: true,
              onClick: () => onWorktreeAction('remove', wt),
            },
          ]
        : []),
    ]);
  };

  const openTagMenu = (e: React.MouseEvent, tag: TagInfo) => {
    e.preventDefault();
    onOpenContextMenu(e.clientX, e.clientY, [
      { id: 'nav', label: '在日志中导航到标签', onClick: () => onNavigateToHash(tag.hash) },
      { id: 'checkout', label: '签出标签 (游离 HEAD)', onClick: () => onTagAction('checkout', tag) },
      { id: 'newBr', label: `从 '${tag.name}' 新建分支...`, onClick: () => onTagAction('newBranchFrom', tag) },
      { type: 'separator' },
      { id: 'push', label: '推送标签到远程', onClick: () => onTagAction('push', tag) },
      { id: 'copy', label: '复制标签名', onClick: () => onCopyText(tag.name, '标签名') },
      { id: 'del', label: '删除标签...', danger: true, onClick: () => onTagAction('delete', tag) },
    ]);
  };

  const formatCount = (n: number) => (n > 99 ? '99+' : String(n));

  const renderBranchLeaf = (b: BranchInfo, label: string, depth: number, keyPrefix: string) => {
    const isSel = selectedBranch?.fullName === b.fullName;
    const iconColor = b.isCurrent
      ? 'var(--ig-ref-head)'
      : b.type === 'remote'
        ? 'var(--ig-ref-remote)'
        : 'var(--ig-fg-muted)';

    return (
      <div
        key={`${keyPrefix}:${b.fullName}`}
        className={`ig-branch-row${isSel ? ' selected' : ''}${b.isCurrent ? ' current-branch' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        title={`${b.name}${b.upstream ? ` → ${b.upstream}` : ''}${b.worktreePath ? ` · Worktree: ${b.worktreePath}` : ''}`}
        onClick={() => {
          onSelectBranch(b);
          onFilterByBranch(b.name);
        }}
        onDoubleClick={() => onNavigateToHash(b.hash)}
        onContextMenu={(e) => openBranchMenu(e, b)}
      >
        {b.isCurrent ? (
          <IconRefTag size={13} color={iconColor} outlined />
        ) : b.worktreePath ? (
          <IconWorktree
            size={13}
            color={b.worktreePrunable ? 'var(--ig-status-conflict)' : 'var(--ig-focus)'}
          />
        ) : (
          <IconBranch size={13} color={iconColor} />
        )}
        <span className="ig-tree-name">{label}</span>
        {(b.behind > 0 || b.ahead > 0) && (
          <span className="ig-branch-sync-inline">
            {b.behind > 0 && (
              <span className="ig-sync-badge ig-behind" title={`落后远程 ${b.behind} 个提交`}>
                <IconIncomingArrow size={11} />
                <span>{formatCount(b.behind)}</span>
              </span>
            )}
            {b.ahead > 0 && (
              <span className="ig-sync-badge ig-ahead" title={`领先远程 ${b.ahead} 个提交`}>
                <IconOutgoingArrow size={11} />
                <span>{formatCount(b.ahead)}</span>
              </span>
            )}
          </span>
        )}
        <span className="ig-branch-row-trailing">
          {b.worktreePath && (
            <button
              type="button"
              className={`ig-branch-wt-btn${b.worktreePrunable ? ' prunable' : ''}`}
              title={
                b.worktreePrunable
                  ? `Worktree 目录已失效 (${b.worktreePath})，点击清理`
                  : `在新窗口中打开 Worktree (${b.worktreePath})`
              }
              onClick={(e) => {
                e.stopPropagation();
                onOpenWorktree(b.worktreePath!);
              }}
            >
              <IconExternal size={11} />
            </button>
          )}
          <button
            type="button"
            className={`ig-branch-fav-btn${b.isFavorite ? ' starred' : ''}`}
            title={b.isFavorite ? '取消收藏' : '收藏分支'}
            onClick={(e) => {
              e.stopPropagation();
              onBranchAction('toggleFavorite', b);
            }}
          >
            <IconStar size={11} filled={b.isFavorite} />
          </button>
        </span>
      </div>
    );
  };

  const renderNodes = (nodes: BranchTreeNode[], depth: number, keyPrefix: string): React.ReactNode =>
    nodes.map((node) => {
      if (node.kind === 'folder') {
        const isCol = !normalizedQuery && collapsed.has(node.id);
        return (
          <React.Fragment key={node.id}>
            <div
              className="ig-branch-row"
              style={{ paddingLeft: 6 + depth * 14 }}
              onClick={() => toggleGroup(node.id)}
            >
              <span className="ig-tree-chevron">
                {isCol ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
              </span>
              <IconFolder size={13} color="var(--ig-fg-muted)" />
              <span className="ig-tree-name">{node.label}</span>
            </div>
            {!isCol && renderNodes(node.children, depth + 1, keyPrefix)}
          </React.Fragment>
        );
      }
      return renderBranchLeaf(node.branch!, node.label, depth, keyPrefix);
    });

  const canDeleteSelected = Boolean(selectedBranch && !selectedBranch.isCurrent);
  const canCompareSelected = Boolean(selectedBranch && !selectedBranch.isCurrent);

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%', minWidth: 0 }}>
      {/* Far-Left Vertical Action Toolbar matching IDEA 2025.3 */}
      <div className="ig-branch-vbar">
        <button
          type="button"
          className="ig-icon-btn"
          title={showBranchesPane ? '隐藏 Git 分支' : '显示 Git 分支'}
          onClick={onToggleShowBranches}
        >
          {showBranchesPane ? <IconChevronLeft size={14} /> : <IconChevronRight size={14} />}
        </button>
        <button type="button" className="ig-icon-btn" title="新分支" onClick={onNewBranchClick}>
          <IconPlus size={14} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!canDeleteSelected}
          title="删除所选分支"
          onClick={() => selectedBranch && onBranchAction('delete', selectedBranch)}
        >
          <IconTrash size={14} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!canCompareSelected}
          title="与当前分支进行比较"
          onClick={() => selectedBranch && onBranchAction('compareWithCurrent', selectedBranch)}
        >
          <IconCompare size={14} />
        </button>
        <button
          type="button"
          className={`ig-icon-btn${onlyMineOrFav ? ' active' : ''}`}
          title="仅显示收藏和当前分支"
          onClick={() => setOnlyMineOrFav((v) => !v)}
        >
          <IconSearch size={14} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!selectedBranch}
          title={selectedBranch ? `更新所选分支 (${selectedBranch.name})` : '更新所选分支'}
          onClick={() => selectedBranch && onBranchAction('update', selectedBranch)}
        >
          <IconPull size={14} />
        </button>
        <button type="button" className="ig-icon-btn" title="提取所有远程 (Fetch)" onClick={onFetchAll}>
          <IconFetch size={14} />
        </button>
        <button
          type="button"
          className={`ig-icon-btn${selectedBranch?.isFavorite ? ' active' : ''}`}
          disabled={!selectedBranch}
          title="标记/取消标记为收藏项"
          onClick={() => selectedBranch && onBranchAction('toggleFavorite', selectedBranch)}
        >
          <IconStar size={14} filled={selectedBranch?.isFavorite} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!selectedBranch}
          title="在日志中导航到所选分支 Head"
          onClick={() => selectedBranch && onNavigateToHash(selectedBranch.hash)}
        >
          <IconTarget size={14} />
        </button>

        <div className="ig-vbar-sep" />

        <button
          ref={settingsBtnRef}
          type="button"
          className="ig-icon-btn"
          title="分支窗格设置"
          onClick={() => setSettingsOpen((v) => !v)}
        >
          <IconSettings size={14} />
        </button>
        <button type="button" className="ig-icon-btn" title="全部展开" onClick={expandAll}>
          <IconExpandAll size={14} />
        </button>
        <button type="button" className="ig-icon-btn" title="全部收起" onClick={collapseAll}>
          <IconCollapseAll size={14} />
        </button>

        <Popover
          anchorEl={settingsBtnRef.current}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
        >
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => {
              onToggleGroupByDirectory();
              setSettingsOpen(false);
            }}
          >
            <span>{groupByDirectory ? '✓' : ' '}</span>
            <span>按目录分组 (/)</span>
          </button>
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => {
              expandAll();
              setSettingsOpen(false);
            }}
          >
            <span> </span>
            <span>全部展开</span>
          </button>
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => {
              collapseAll();
              setSettingsOpen(false);
            }}
          >
            <span> </span>
            <span>全部收起</span>
          </button>
          <div className="ig-ctx-sep" />
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => {
              setSettingsOpen(false);
              onManageRemotes();
            }}
          >
            <span> </span>
            <span>管理远程仓库...</span>
          </button>
        </Popover>
      </div>

      {/* Branches Tree Column */}
      {showBranchesPane && (
        <div className="ig-branches-pane" style={{ flex: 1 }}>
          <div className="ig-pane-search">
            <IconSearch size={13} color="var(--ig-fg-muted)" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索"
              aria-label="搜索分支"
            />
            {search && (
              <button
                type="button"
                className="ig-icon-btn"
                title="清除搜索"
                style={{ width: 18, height: 18 }}
                onClick={() => setSearch('')}
              >
                <IconClose size={11} />
              </button>
            )}
          </div>

          <div className="ig-branch-tree">
            {/* HEAD (Current Branch) quick filter row - exact IDEA 2025.3 */}
            <div
              className={`ig-branch-row${isHeadFiltered ? ' selected' : ''}`}
              style={{ paddingLeft: 18 }}
              title={`筛选 HEAD (${operationState?.kind === 'rebase' && operationState.branch ? `${operationState.branch} @ ${headBranch}` : headBranch})`}
              onClick={() => {
                onSelectBranch(null);
                onFilterByBranch('HEAD');
              }}
            >
              <span className="ig-tree-name">
                HEAD(
                {isDetached
                  ? operationState?.kind === 'rebase' && operationState.branch
                    ? `变基中: ${operationState.branch} @ ${headBranch}`
                    : headBranch
                  : `当前分支: ${headBranch}`}
                )
              </span>
            </div>

            {/* Favorites */}
            {favorites.length > 0 && (
              <>
                <div
                  className="ig-branch-row"
                  style={{ paddingLeft: 4 }}
                  onClick={() => toggleGroup('group:favorites')}
                >
                  <span className="ig-tree-chevron">
                    {collapsed.has('group:favorites') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                  </span>
                  <IconStar size={12} filled color="var(--ig-ref-head)" />
                  <span className="ig-branch-group-label">收藏 ({favorites.length})</span>
                </div>
                {!collapsed.has('group:favorites') &&
                  favorites.map((b) => renderBranchLeaf(b, b.name, 1, 'fav'))}
              </>
            )}

            {/* Recent */}
            {recent.length > 0 && (
              <>
                <div
                  className="ig-branch-row"
                  style={{ paddingLeft: 4 }}
                  onClick={() => toggleGroup('group:recent')}
                >
                  <span className="ig-tree-chevron">
                    {collapsed.has('group:recent') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                  </span>
                  <IconHistory size={12} color="var(--ig-fg-muted)" />
                  <span className="ig-branch-group-label">最近 ({recent.length})</span>
                </div>
                {!collapsed.has('group:recent') &&
                  recent.map((b) => renderBranchLeaf(b, b.name, 1, 'rec'))}
              </>
            )}

            {/* Local */}
            <div
              className="ig-branch-row"
              style={{ paddingLeft: 4 }}
              onClick={() => toggleGroup('group:local')}
            >
              <span className="ig-tree-chevron">
                {collapsed.has('group:local') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
              </span>
              <span className="ig-branch-group-label">本地</span>
              <span className="ig-tree-dir-hint">{localBranches.length}</span>
            </div>
            {!collapsed.has('group:local') && renderNodes(localTree, 1, 'local')}

            {/* Remote */}
            <div
              className="ig-branch-row"
              style={{ paddingLeft: 4 }}
              onClick={() => toggleGroup('group:remote')}
            >
              <span className="ig-tree-chevron">
                {collapsed.has('group:remote') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
              </span>
              <span className="ig-branch-group-label">远程</span>
              <span className="ig-tree-dir-hint">{remoteBranches.length}</span>
            </div>
            {!collapsed.has('group:remote') && renderNodes(remoteTree, 1, 'remote')}

            {/* Worktrees (shown whenever linked worktrees exist) */}
            {totalLinkedWorktrees > 0 && (
              <>
                <div
                  className="ig-branch-row"
                  style={{ paddingLeft: 4 }}
                  onClick={() => toggleGroup('group:worktrees')}
                >
                  <span className="ig-tree-chevron">
                    {collapsed.has('group:worktrees') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
                  </span>
                  <IconWorktree size={12} color="var(--ig-focus)" />
                  <span className="ig-branch-group-label">工作树</span>
                  <span className="ig-tree-dir-hint">{linkedWorktrees.length}</span>
                  <button
                    type="button"
                    className="ig-branch-manage-btn"
                    title="打开 Worktree 管理页"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenWorktreesTab();
                    }}
                  >
                    管理
                  </button>
                </div>
                {!collapsed.has('group:worktrees') &&
                  linkedWorktrees.map((wt) => {
                    const wtLabel = wt.branch || `游离 HEAD (${wt.headHash.slice(0, 7)})`;
                    return (
                      <div
                        key={`wt:${wt.path}`}
                        className="ig-branch-row"
                        style={{ paddingLeft: 24 }}
                        title={`${wtLabel} · ${wt.path}${wt.prunable ? ' (目录已失效)' : ''}`}
                        onClick={() => {
                          if (wt.branch) {
                            const matched = branches.find((b) => b.type === 'local' && b.name === wt.branch) ?? null;
                            onSelectBranch(matched);
                            onFilterByBranch(wt.branch);
                          } else if (wt.headHash) {
                            onNavigateToHash(wt.headHash);
                          }
                        }}
                        onDoubleClick={() => onOpenWorktree(wt.path)}
                        onContextMenu={(e) => openWorktreeMenu(e, wt)}
                      >
                        <IconWorktree
                          size={12}
                          color={wt.prunable ? 'var(--ig-status-conflict)' : 'var(--ig-focus)'}
                        />
                        <span className="ig-tree-name">{wtLabel}</span>
                        <span className="ig-branch-row-trailing">
                          <button
                            type="button"
                            className={`ig-branch-wt-btn${wt.prunable ? ' prunable' : ''}`}
                            title={
                              wt.prunable
                                ? `Worktree 目录已失效 (${wt.path})，点击清理`
                                : `在新窗口中打开 Worktree (${wt.path})`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenWorktree(wt.path);
                            }}
                          >
                            <IconExternal size={11} />
                          </button>
                        </span>
                      </div>
                    );
                  })}
              </>
            )}

            {/* Tags */}
            <div
              className="ig-branch-row"
              style={{ paddingLeft: 4 }}
              onClick={() => toggleGroup('group:tags')}
            >
              <span className="ig-tree-chevron">
                {collapsed.has('group:tags') ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
              </span>
              <span className="ig-branch-group-label">标签</span>
              <span className="ig-tree-dir-hint">{filteredTags.length}</span>
            </div>
            {!collapsed.has('group:tags') &&
              filteredTags.map((tag) => (
                <div
                  key={`tag:${tag.name}`}
                  className="ig-branch-row"
                  style={{ paddingLeft: 24 }}
                  title={tag.message ? `${tag.name}: ${tag.message}` : tag.name}
                  onDoubleClick={() => onNavigateToHash(tag.hash)}
                  onContextMenu={(e) => openTagMenu(e, tag)}
                >
                  <IconRefTag size={12} color="var(--ig-ref-tag)" />
                  <span className="ig-tree-name">{tag.name}</span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
