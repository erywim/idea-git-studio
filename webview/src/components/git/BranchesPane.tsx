import React, { useMemo, useRef, useState } from 'react';
import type { BranchInfo, TagInfo } from '@protocol/messages';
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCollapseAll,
  IconCompare,
  IconExpandAll,
  IconFetch,
  IconFolder,
  IconHistory,
  IconPlus,
  IconRefTag,
  IconSearch,
  IconSettings,
  IconStar,
  IconTarget,
  IconTrash,
} from '../icons/IdeaIcons';
import { Popover } from '../common/Popover';
import type { ContextMenuEntry } from '../common/ContextMenu';

interface BranchesPaneProps {
  branches: BranchInfo[];
  tags: TagInfo[];
  headBranch: string;
  isDetached: boolean;
  selectedBranch: BranchInfo | null;
  groupByDirectory: boolean;
  showBranchesPane: boolean;
  onToggleShowBranches: () => void;
  onSelectBranch: (branch: BranchInfo | null) => void;
  onFilterByBranch: (branchName: string) => void;
  onNavigateToHash: (hash: string) => void;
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
      | 'fetch'
      | 'toggleFavorite'
      | 'compareWithCurrent'
      | 'showDiffWithWorking',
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

interface BranchTreeNode {
  id: string;
  kind: 'folder' | 'branch';
  label: string;
  children: BranchTreeNode[];
  branch?: BranchInfo;
}

function buildBranchTree(branches: BranchInfo[], groupByDir: boolean, prefix: string): BranchTreeNode[] {
  if (!groupByDir) {
    return [...branches]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ id: `${prefix}:${b.name}`, kind: 'branch', label: b.name, children: [], branch: b }));
  }

  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    leaves: BranchInfo[];
  }

  const root: MutableDir = { name: '', path: '', dirs: new Map(), leaves: [] };
  for (const b of branches) {
    const parts = b.name.split('/').filter(Boolean);
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const p = cur.path ? `${cur.path}/${seg}` : seg;
      let next = cur.dirs.get(seg);
      if (!next) {
        next = { name: seg, path: p, dirs: new Map(), leaves: [] };
        cur.dirs.set(seg, next);
      }
      cur = next;
    }
    cur.leaves.push(b);
  }

  const convert = (dir: MutableDir): BranchTreeNode[] => {
    const folderNodes: BranchTreeNode[] = [...dir.dirs.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({
        id: `${prefix}:dir:${d.path}`,
        kind: 'folder' as const,
        label: d.name,
        children: convert(d),
      }));

    const leafNodes: BranchTreeNode[] = [...dir.leaves]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => {
        const segs = b.name.split('/').filter(Boolean);
        return {
          id: `${prefix}:br:${b.name}`,
          kind: 'branch' as const,
          label: segs[segs.length - 1] || b.name,
          children: [],
          branch: b,
        };
      });

    return [...folderNodes, ...leafNodes];
  };

  return convert(root);
}

export const BranchesPane: React.FC<BranchesPaneProps> = ({
  branches,
  tags,
  headBranch,
  isDetached,
  selectedBranch,
  groupByDirectory,
  showBranchesPane,
  onToggleShowBranches,
  onSelectBranch,
  onFilterByBranch,
  onNavigateToHash,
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
    setCollapsed(new Set(['group:favorites', 'group:recent', 'group:local', 'group:remote', 'group:tags']));

  const openBranchMenu = (e: React.MouseEvent, b: BranchInfo) => {
    e.preventDefault();
    onSelectBranch(b);
    const items: ContextMenuEntry[] = [
      ...(!b.isCurrent
        ? [{ id: 'checkout', label: '签出 (Checkout)', onClick: () => onBranchAction('checkout', b) }]
        : []),
      {
        id: 'newBranchFrom',
        label: `从 '${b.name}' 新建分支...`,
        onClick: () => onBranchAction('newBranchFrom', b),
      },
      ...(!b.isCurrent
        ? [
            {
              id: 'checkoutAndRebase',
              label: `签出并变基到 '${headBranch}'`,
              onClick: () => onBranchAction('checkoutAndRebase', b),
            },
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
            { id: 'pull', label: '更新 / 拉取 (Pull)', onClick: () => onBranchAction('pull', b) },
            { id: 'push', label: '推送 (Push)...', onClick: () => onBranchAction('push', b) },
          ]
        : []),
      ...(b.type === 'local'
        ? [{ id: 'rename', label: '重命名...', onClick: () => onBranchAction('rename', b) }]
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

  const renderBranchLeaf = (b: BranchInfo, label: string, depth: number, keyPrefix: string) => {
    const isSel = selectedBranch?.fullName === b.fullName;
    const tagColor = b.isCurrent
      ? 'var(--ig-ref-head)'
      : b.type === 'remote'
        ? 'var(--ig-ref-remote)'
        : 'var(--ig-ref-local)';

    return (
      <div
        key={`${keyPrefix}:${b.fullName}`}
        className={`ig-branch-row${isSel ? ' selected' : ''}${b.isCurrent ? ' current-branch' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        title={`${b.name}${b.upstream ? ` → ${b.upstream}` : ''}`}
        onClick={() => onSelectBranch(b)}
        onDoubleClick={() => onNavigateToHash(b.hash)}
        onContextMenu={(e) => openBranchMenu(e, b)}
      >
        <IconRefTag size={12} color={tagColor} />
        <span className="ig-tree-name">{label}</span>
        <span className="ig-branch-sync">
          {b.ahead > 0 && <span className="ig-ahead">↑{b.ahead}</span>}
          {b.behind > 0 && <span className="ig-behind">↓{b.behind}</span>}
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
              className="ig-branch-row"
              style={{ paddingLeft: 18 }}
              title={`筛选 HEAD (${headBranch})`}
              onClick={() => onFilterByBranch('HEAD')}
            >
              <span className="ig-tree-name">
                HEAD({isDetached ? headBranch : `当前分支: ${headBranch}`})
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
