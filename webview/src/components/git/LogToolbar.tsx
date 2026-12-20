import React, { useRef, useState } from 'react';
import type { BranchInfo, LogFilter, UiPreferences } from '@protocol/messages';
import {
  clearFilterDimension,
  isBranchFilterActive,
  type ClearableFilterDimension,
} from '@protocol/logFilter';
import {
  IconCherryPick,
  IconChevronDown,
  IconClose,
  IconEye,
  IconGraphSort,
  IconRefresh,
  IconSearch,
} from '../icons/IdeaIcons';
import { Popover } from '../common/Popover';

interface LogToolbarProps {
  filter: LogFilter;
  branches: BranchInfo[];
  users: string[];
  currentUserName?: string;
  preferences: UiPreferences;
  canCherryPick: boolean;
  loading: boolean;
  onChangeFilter: (next: LogFilter) => void;
  onRefresh: () => void;
  onCherryPick: () => void;
  onUpdatePreferences: (patch: Partial<UiPreferences>) => void;
  onGoToRef: (query: string) => void;
}

export const LogToolbar: React.FC<LogToolbarProps> = ({
  filter,
  branches,
  users,
  currentUserName,
  preferences,
  canCherryPick,
  loading,
  onChangeFilter,
  onRefresh,
  onCherryPick,
  onUpdatePreferences,
  onGoToRef,
}) => {
  const [openMenu, setOpenMenu] = useState<
    null | 'branch' | 'user' | 'date' | 'path' | 'graph' | 'view' | 'goto'
  >(null);

  const branchChipRef = useRef<HTMLDivElement>(null);
  const userChipRef = useRef<HTMLDivElement>(null);
  const dateChipRef = useRef<HTMLDivElement>(null);
  const pathChipRef = useRef<HTMLDivElement>(null);
  const graphBtnRef = useRef<HTMLButtonElement>(null);
  const viewBtnRef = useRef<HTMLButtonElement>(null);
  const gotoBtnRef = useRef<HTMLButtonElement>(null);

  const [branchSearch, setBranchSearch] = useState('');
  const [userInput, setUserInput] = useState('');
  const [pathInput, setPathInput] = useState(filter.paths.join(', '));
  const [customAfter, setCustomAfter] = useState(filter.dateAfter ?? '');
  const [customBefore, setCustomBefore] = useState(filter.dateBefore ?? '');
  const [gotoInput, setGotoInput] = useState('');

  const branchLabel =
    filter.branches.length > 0
      ? `分支: ${filter.branches.length === 1 ? filter.branches[0] : `${filter.branches.length}项`}`
      : filter.branchPreset === 'head'
        ? '分支: HEAD'
        : filter.branchPreset === 'local'
          ? '分支: 本地'
          : filter.branchPreset === 'remote'
            ? '分支: 远程'
            : '分支';

  const userLabel =
    filter.users.length > 0 ? `用户: ${filter.users.join(', ')}` : '用户';

  const dateLabel =
    filter.datePreset === '24h'
      ? '日期: 24小时'
      : filter.datePreset === '7d'
        ? '日期: 7天'
        : filter.datePreset === '30d'
          ? '日期: 30天'
          : filter.datePreset === 'custom'
            ? `日期: ${filter.dateAfter || '...'}~${filter.dateBefore || '...'}`
            : '日期';

  const pathLabel =
    filter.paths.length > 0 ? `路径: ${filter.paths[0]}${filter.paths.length > 1 ? ` +${filter.paths.length - 1}` : ''}` : '路径';

  const branchActive = isBranchFilterActive(filter);
  const userActive = filter.users.length > 0;
  const dateActive = filter.datePreset !== 'all';
  const pathActive = filter.paths.length > 0;

  const branchTooltip =
    filter.branches.length > 0 ? `分支: ${filter.branches.join(', ')}` : branchLabel;
  const pathTooltip =
    filter.paths.length > 0 ? `路径: ${filter.paths.join(', ')}` : pathLabel;

  const toggleMenu = (key: NonNullable<typeof openMenu>) =>
    setOpenMenu((prev) => (prev === key ? null : key));

  const clearFilter = (dim: ClearableFilterDimension) => {
    onChangeFilter(clearFilterDimension(filter, dim));
    if (dim === 'branch') {
      setBranchSearch('');
    } else if (dim === 'user') {
      setUserInput('');
    } else if (dim === 'date') {
      setCustomAfter('');
      setCustomBefore('');
    } else if (dim === 'path') {
      setPathInput('');
    }
    if (openMenu === dim) {
      setOpenMenu(null);
    }
  };

  return (
    <div className="ig-log-toolbar">
      {/* Search Input with inline .* and Cc buttons (exact IDEA 2025.3) */}
      <div className="ig-search-box">
        <IconSearch size={13} color="var(--ig-fg-muted)" />
        <input
          value={filter.query}
          onChange={(e) => onChangeFilter({ ...filter, query: e.target.value })}
          placeholder="文本或哈希"
          aria-label="搜索提交文本或哈希"
        />
        {filter.query && (
          <button
            type="button"
            className="ig-search-toggle"
            title="清除搜索"
            onClick={() => onChangeFilter({ ...filter, query: '' })}
          >
            <IconClose size={10} />
          </button>
        )}
        <button
          type="button"
          className={`ig-search-toggle${filter.isRegex ? ' active' : ''}`}
          title="正则表达式"
          onClick={() => onChangeFilter({ ...filter, isRegex: !filter.isRegex })}
        >
          .*
        </button>
        <button
          type="button"
          className={`ig-search-toggle${filter.matchCase ? ' active' : ''}`}
          title="区分大小写"
          onClick={() => onChangeFilter({ ...filter, matchCase: !filter.matchCase })}
        >
          Cc
        </button>
      </div>

      {/* Branch Filter */}
      <div
        ref={branchChipRef}
        className={`ig-filter-chip${branchActive ? ' active' : ''}`}
      >
        <button
          type="button"
          className="ig-filter-chip-trigger"
          data-tooltip={branchActive ? branchTooltip : undefined}
          onClick={() => toggleMenu('branch')}
        >
          <span className="ig-filter-chip-label">{branchLabel}</span>
          <IconChevronDown size={11} />
        </button>
        {branchActive && (
          <button
            type="button"
            className="ig-filter-chip-clear"
            title="清除分支筛选"
            aria-label="清除分支筛选"
            onClick={(e) => {
              e.stopPropagation();
              clearFilter('branch');
            }}
          >
            <IconClose size={10} />
          </button>
        )}
      </div>

      {/* User Filter */}
      <div
        ref={userChipRef}
        className={`ig-filter-chip${userActive ? ' active' : ''}`}
      >
        <button
          type="button"
          className="ig-filter-chip-trigger"
          data-tooltip={userActive ? userLabel : undefined}
          onClick={() => toggleMenu('user')}
        >
          <span className="ig-filter-chip-label">{userLabel}</span>
          <IconChevronDown size={11} />
        </button>
        {userActive && (
          <button
            type="button"
            className="ig-filter-chip-clear"
            title="清除用户筛选"
            aria-label="清除用户筛选"
            onClick={(e) => {
              e.stopPropagation();
              clearFilter('user');
            }}
          >
            <IconClose size={10} />
          </button>
        )}
      </div>

      {/* Date Filter */}
      <div
        ref={dateChipRef}
        className={`ig-filter-chip${dateActive ? ' active' : ''}`}
      >
        <button
          type="button"
          className="ig-filter-chip-trigger"
          data-tooltip={dateActive ? dateLabel : undefined}
          onClick={() => toggleMenu('date')}
        >
          <span className="ig-filter-chip-label">{dateLabel}</span>
          <IconChevronDown size={11} />
        </button>
        {dateActive && (
          <button
            type="button"
            className="ig-filter-chip-clear"
            title="清除日期筛选"
            aria-label="清除日期筛选"
            onClick={(e) => {
              e.stopPropagation();
              clearFilter('date');
            }}
          >
            <IconClose size={10} />
          </button>
        )}
      </div>

      {/* Path Filter */}
      <div
        ref={pathChipRef}
        className={`ig-filter-chip${pathActive ? ' active' : ''}`}
      >
        <button
          type="button"
          className="ig-filter-chip-trigger"
          data-tooltip={pathActive ? pathTooltip : undefined}
          onClick={() => {
            setPathInput(filter.paths.join(', '));
            toggleMenu('path');
          }}
        >
          <span className="ig-filter-chip-label">{pathLabel}</span>
          <IconChevronDown size={11} />
        </button>
        {pathActive && (
          <button
            type="button"
            className="ig-filter-chip-clear"
            title="清除路径筛选"
            aria-label="清除路径筛选"
            onClick={(e) => {
              e.stopPropagation();
              clearFilter('path');
            }}
          >
            <IconClose size={10} />
          </button>
        )}
      </div>

      {/* Graph Options */}
      <button
        ref={graphBtnRef}
        type="button"
        className={`ig-icon-btn${filter.firstParentOnly || filter.sortOrder === 'date' ? ' active' : ''}`}
        title="图选项"
        onClick={() => toggleMenu('graph')}
      >
        <IconGraphSort />
      </button>

      <div style={{ flex: 1 }} />

      {/* Right Action Buttons (exact IDEA 2025.3 order) */}
      <button
        type="button"
        className="ig-icon-btn"
        title="刷新"
        onClick={onRefresh}
        style={loading ? { opacity: 0.5 } : undefined}
      >
        <IconRefresh />
      </button>
      <button
        type="button"
        className="ig-icon-btn"
        disabled={!canCherryPick}
        title="优选 (Cherry-Pick)"
        onClick={onCherryPick}
      >
        <IconCherryPick />
      </button>
      <button
        ref={viewBtnRef}
        type="button"
        className="ig-icon-btn"
        title="视图选项"
        onClick={() => toggleMenu('view')}
      >
        <IconEye />
      </button>
      <button
        ref={gotoBtnRef}
        type="button"
        className="ig-icon-btn"
        title="转到哈希/分支/标记"
        onClick={() => toggleMenu('goto')}
      >
        <IconSearch />
      </button>

      {/* Branch Popover */}
      <Popover anchorEl={branchChipRef.current} open={openMenu === 'branch'} onClose={() => setOpenMenu(null)}>
        <input
          className="ig-input"
          style={{ width: '100%', marginBottom: 6 }}
          placeholder="搜索分支..."
          value={branchSearch}
          onChange={(e) => setBranchSearch(e.target.value)}
        />
        {(['all', 'head', 'local', 'remote'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            className={`ig-popover-item${filter.branches.length === 0 && filter.branchPreset === preset ? ' selected' : ''}`}
            onClick={() => {
              onChangeFilter({ ...filter, branchPreset: preset, branches: [] });
              setOpenMenu(null);
            }}
          >
            {preset === 'all' ? '全部分支' : preset === 'head' ? 'HEAD (当前分支)' : preset === 'local' ? '所有本地分支' : '所有远程分支'}
          </button>
        ))}
        <div className="ig-ctx-sep" />
        <div style={{ maxHeight: 190, overflow: 'auto' }}>
          {branches
            .filter((b) => !branchSearch || b.name.toLowerCase().includes(branchSearch.toLowerCase()))
            .map((b) => {
              const checked = filter.branches.includes(b.name);
              return (
                <button
                  key={b.fullName}
                  type="button"
                  className={`ig-popover-item${checked ? ' selected' : ''}`}
                  onClick={() => {
                    const next = checked
                      ? filter.branches.filter((x) => x !== b.name)
                      : [...filter.branches, b.name];
                    onChangeFilter({
                      ...filter,
                      branchPreset: next.length > 0 ? 'custom' : 'all',
                      branches: next,
                    });
                  }}
                >
                  <span>{checked ? '✓' : ' '}</span>
                  <span>{b.name}</span>
                </button>
              );
            })}
        </div>
      </Popover>

      {/* User Popover */}
      <Popover anchorEl={userChipRef.current} open={openMenu === 'user'} onClose={() => setOpenMenu(null)}>
        <button
          type="button"
          className={`ig-popover-item${filter.users.length === 0 ? ' selected' : ''}`}
          onClick={() => {
            onChangeFilter({ ...filter, users: [] });
            setOpenMenu(null);
          }}
        >
          全部用户
        </button>
        {currentUserName && (
          <button
            type="button"
            className={`ig-popover-item${filter.users.includes(currentUserName) ? ' selected' : ''}`}
            onClick={() => {
              onChangeFilter({ ...filter, users: [currentUserName] });
              setOpenMenu(null);
            }}
          >
            我 ({currentUserName})
          </button>
        )}
        <div className="ig-ctx-sep" />
        <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
          <input
            className="ig-input"
            style={{ flex: 1 }}
            placeholder="搜索或输入作者名..."
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && userInput.trim()) {
                onChangeFilter({ ...filter, users: [userInput.trim()] });
                setOpenMenu(null);
              }
            }}
          />
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => {
              if (userInput.trim()) {
                onChangeFilter({ ...filter, users: [userInput.trim()] });
                setOpenMenu(null);
              }
            }}
          >
            应用
          </button>
        </div>
        <div style={{ maxHeight: 170, overflow: 'auto' }}>
          {(() => {
            const q = userInput.trim().toLowerCase();
            const matched = users.filter((u) => !q || u.toLowerCase().includes(q));
            if (matched.length === 0) {
              return (
                <div style={{ padding: '6px 8px', fontSize: 11, color: 'var(--ig-fg-muted)' }}>
                  {q ? '无精确匹配，按 Enter 直接筛选' : '暂无作者记录'}
                </div>
              );
            }
            return matched.map((u) => (
              <button
                key={u}
                type="button"
                className={`ig-popover-item${filter.users.includes(u) ? ' selected' : ''}`}
                onClick={() => {
                  onChangeFilter({ ...filter, users: [u] });
                  setOpenMenu(null);
                }}
              >
                {u}
              </button>
            ));
          })()}
        </div>
      </Popover>

      {/* Date Popover */}
      <Popover anchorEl={dateChipRef.current} open={openMenu === 'date'} onClose={() => setOpenMenu(null)}>
        {(['all', '24h', '7d', '30d'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            className={`ig-popover-item${filter.datePreset === preset ? ' selected' : ''}`}
            onClick={() => {
              onChangeFilter({ ...filter, datePreset: preset, dateAfter: undefined, dateBefore: undefined });
              setOpenMenu(null);
            }}
          >
            {preset === 'all' ? '全部时间' : preset === '24h' ? '最近 24 小时' : preset === '7d' ? '最近 7 天' : '最近 30 天'}
          </button>
        ))}
        <div className="ig-ctx-sep" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 4 }}>
          <label style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
            起始日期
            <input
              type="date"
              className="ig-input"
              style={{ width: '100%', marginTop: 2 }}
              value={customAfter}
              onChange={(e) => setCustomAfter(e.target.value)}
            />
          </label>
          <label style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
            截止日期
            <input
              type="date"
              className="ig-input"
              style={{ width: '100%', marginTop: 2 }}
              value={customBefore}
              onChange={(e) => setCustomBefore(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => {
              onChangeFilter({
                ...filter,
                datePreset: customAfter || customBefore ? 'custom' : 'all',
                dateAfter: customAfter || undefined,
                dateBefore: customBefore || undefined,
              });
              setOpenMenu(null);
            }}
          >
            应用自定义日期
          </button>
        </div>
      </Popover>

      {/* Path Popover */}
      <Popover anchorEl={pathChipRef.current} open={openMenu === 'path'} onClose={() => setOpenMenu(null)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 4, width: 250 }}>
          <div style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
            按文件或目录路径过滤（多个路径用逗号分隔）
          </div>
          <input
            className="ig-input"
            placeholder="例如: src/git, package.json"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const paths = pathInput
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                onChangeFilter({ ...filter, paths });
                setOpenMenu(null);
              }
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="ig-btn ig-btn-secondary"
              onClick={() => {
                setPathInput('');
                onChangeFilter({ ...filter, paths: [] });
                setOpenMenu(null);
              }}
            >
              清除
            </button>
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => {
                const paths = pathInput
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                onChangeFilter({ ...filter, paths });
                setOpenMenu(null);
              }}
            >
              应用
            </button>
          </div>
        </div>
      </Popover>

      {/* Graph Options Popover */}
      <Popover anchorEl={graphBtnRef.current} open={openMenu === 'graph'} onClose={() => setOpenMenu(null)}>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => {
            onChangeFilter({ ...filter, sortOrder: 'topo' });
            setOpenMenu(null);
          }}
        >
          <span>{filter.sortOrder === 'topo' ? '✓' : ' '}</span>
          <span>IntelliSort (拓扑顺序)</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => {
            onChangeFilter({ ...filter, sortOrder: 'date' });
            setOpenMenu(null);
          }}
        >
          <span>{filter.sortOrder === 'date' ? '✓' : ' '}</span>
          <span>按提交日期排序</span>
        </button>
        <div className="ig-ctx-sep" />
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => {
            onChangeFilter({ ...filter, firstParentOnly: !filter.firstParentOnly });
            setOpenMenu(null);
          }}
        >
          <span>{filter.firstParentOnly ? '✓' : ' '}</span>
          <span>仅显示第一父级 (--first-parent)</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => {
            onUpdatePreferences({ highlightMyCommits: !preferences.highlightMyCommits });
            setOpenMenu(null);
          }}
        >
          <span>{preferences.highlightMyCommits ? '✓' : ' '}</span>
          <span>高亮我的提交</span>
        </button>
      </Popover>

      {/* View Options Popover */}
      <Popover
        anchorEl={viewBtnRef.current}
        open={openMenu === 'view'}
        onClose={() => setOpenMenu(null)}
        align="right"
      >
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => onUpdatePreferences({ showCommitDetails: !preferences.showCommitDetails })}
        >
          <span>{preferences.showCommitDetails ? '✓' : ' '}</span>
          <span>显示提交详细信息</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => {
            onUpdatePreferences({ showDiffPreview: !preferences.showDiffPreview });
            setOpenMenu(null);
          }}
        >
          <span>{preferences.showDiffPreview ? '✓' : ' '}</span>
          <span>显示差异预览窗格</span>
        </button>
        <div className="ig-ctx-sep" />
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => onUpdatePreferences({ compactRefs: !preferences.compactRefs })}
        >
          <span>{preferences.compactRefs ? '✓' : ' '}</span>
          <span>紧凑分支标签 (合并本地与远程)</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() =>
            onUpdatePreferences({
              refBadgePosition: preferences.refBadgePosition === 'right' ? 'left' : 'right',
            })
          }
        >
          <span>{preferences.refBadgePosition === 'right' ? '✓' : ' '}</span>
          <span>分支标签右对齐 (JetBrains 默认)</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() =>
            onUpdatePreferences({
              graphStyle: (preferences.graphStyle ?? 'angular') === 'angular' ? 'curved' : 'angular',
            })
          }
        >
          <span>{(preferences.graphStyle ?? 'angular') === 'angular' ? '✓' : ' '}</span>
          <span>IDEA 折线风格分支图</span>
        </button>
        <div className="ig-ctx-sep" />
        <button
          type="button"
          className="ig-popover-item"
          onClick={() =>
            onUpdatePreferences({ showAuthorColumn: preferences.showAuthorColumn === false })
          }
        >
          <span>{preferences.showAuthorColumn !== false ? '✓' : ' '}</span>
          <span>显示作者列</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() =>
            onUpdatePreferences({ showDateColumn: preferences.showDateColumn === false })
          }
        >
          <span>{preferences.showDateColumn !== false ? '✓' : ' '}</span>
          <span>显示日期列</span>
        </button>
        <button
          type="button"
          className="ig-popover-item"
          onClick={() => onUpdatePreferences({ showHashColumn: !preferences.showHashColumn })}
        >
          <span>{preferences.showHashColumn ? '✓' : ' '}</span>
          <span>显示哈希列</span>
        </button>
      </Popover>

      {/* Go to Hash / Branch / Tag Popover */}
      <Popover
        anchorEl={gotoBtnRef.current}
        open={openMenu === 'goto'}
        onClose={() => setOpenMenu(null)}
        align="right"
      >
        <div style={{ display: 'flex', gap: 5, padding: 4, width: 240 }}>
          <input
            className="ig-input"
            style={{ flex: 1 }}
            placeholder="输入哈希 / 分支 / 标签..."
            value={gotoInput}
            autoFocus
            onChange={(e) => setGotoInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && gotoInput.trim()) {
                onGoToRef(gotoInput.trim());
                setOpenMenu(null);
              }
            }}
          />
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => {
              if (gotoInput.trim()) {
                onGoToRef(gotoInput.trim());
                setOpenMenu(null);
              }
            }}
          >
            跳转
          </button>
        </div>
      </Popover>
    </div>
  );
};
