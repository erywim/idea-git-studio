import React, { useMemo, useRef, useState } from 'react';
import type { CommitRef, LogRow, UiPreferences } from '@protocol/messages';
import type { ContextMenuEntry } from '../common/ContextMenu';
import { VirtualList } from '../common/VirtualList';
import { IconRefTag } from '../icons/IdeaIcons';
import { CommitGraphSvg, ROW_HEIGHT } from './CommitGraphSvg';

interface CommitTableProps {
  rows: LogRow[];
  headHash: string;
  selectedHashes: string[];
  hasMore: boolean;
  loading: boolean;
  preferences: UiPreferences;
  scrollToIndex?: number;
  onSelectHashes: (hashes: string[]) => void;
  onLoadMore: () => void;
  onCommitContextMenu: (e: React.MouseEvent, row: LogRow, activeHashes: string[]) => void;
}

interface DisplayRefBadge {
  key: string;
  label: string;
  color: string;
  secondColor?: string;
  isHead: boolean;
  tooltip: string;
}

function formatRefBadges(refs: CommitRef[], compact: boolean): DisplayRefBadge[] {
  if (refs.length === 0) {
    return [];
  }

  const consumedRemotes = new Set<string>();
  const badges: DisplayRefBadge[] = [];

  // Sort: current HEAD/branch first, then local, remote, tag, stash
  const rank = (r: CommitRef) =>
    r.isCurrent ? 0 : r.type === 'head' ? 1 : r.type === 'local' ? 2 : r.type === 'remote' ? 3 : r.type === 'tag' ? 4 : 5;
  const sorted = [...refs].sort((a, b) => rank(a) - rank(b));

  const remoteByShort = new Map<string, CommitRef[]>();
  for (const r of sorted) {
    if (r.type === 'remote') {
      const short = r.name.replace(/^[^/]+\//, '');
      const list = remoteByShort.get(short) ?? [];
      list.push(r);
      remoteByShort.set(short, list);
    }
  }

  for (const r of sorted) {
    if (r.type === 'remote' && consumedRemotes.has(r.fullName)) {
      continue;
    }

    if (compact && r.type === 'local') {
      const matchingRemotes = remoteByShort.get(r.name) ?? [];
      if (matchingRemotes.length > 0) {
        matchingRemotes.forEach((mr) => consumedRemotes.add(mr.fullName));
        const remoteLabels = matchingRemotes.map((mr) => mr.name).join(', ');
        badges.push({
          key: `${r.fullName}+${remoteLabels}`,
          label: r.name,
          color: r.isCurrent ? 'var(--ig-ref-head)' : 'var(--ig-ref-local)',
          secondColor: 'var(--ig-ref-remote)',
          isHead: Boolean(r.isCurrent),
          tooltip: `${r.name} & ${remoteLabels}`,
        });
        continue;
      }
    }

    const color = r.isCurrent || r.type === 'head'
      ? 'var(--ig-ref-head)'
      : r.type === 'local'
        ? 'var(--ig-ref-local)'
        : r.type === 'remote'
          ? 'var(--ig-ref-remote)'
          : r.type === 'tag'
            ? 'var(--ig-ref-tag)'
            : 'var(--ig-ref-stash)';

    badges.push({
      key: r.fullName,
      label: r.name,
      color,
      isHead: Boolean(r.isCurrent || r.type === 'head'),
      tooltip: r.fullName,
    });
  }

  return badges;
}

export const CommitTable: React.FC<CommitTableProps> = ({
  rows,
  selectedHashes,
  hasMore,
  loading,
  preferences,
  scrollToIndex,
  onSelectHashes,
  onLoadMore,
  onCommitContextMenu,
}) => {
  const [authorWidth, setAuthorWidth] = useState(115);
  const [dateWidth, setDateWidth] = useState(96);
  const [hashWidth, setHashWidth] = useState(72);
  const lastClickedIdxRef = useRef<number>(-1);

  const selectedSet = useMemo(() => new Set(selectedHashes), [selectedHashes]);
  const maxLanes = useMemo(
    () => Math.max(1, ...rows.map((r) => r.graph.activeLaneCount)),
    [rows]
  );

  const startResize = (
    e: React.MouseEvent,
    initial: number,
    setter: React.Dispatch<React.SetStateAction<number>>,
    min: number,
    max: number
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const onMove = (ev: MouseEvent) => {
      // Dragging left edge increases right-aligned column width
      const next = Math.max(min, Math.min(max, initial + (ev.clientX - startX)));
      setter(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleRowClick = (e: React.MouseEvent, row: LogRow, index: number) => {
    if (e.shiftKey && lastClickedIdxRef.current >= 0) {
      const from = Math.min(lastClickedIdxRef.current, index);
      const to = Math.max(lastClickedIdxRef.current, index);
      const rangeHashes = rows.slice(from, to + 1).map((r) => r.hash);
      onSelectHashes(rangeHashes);
      return;
    }

    if (e.metaKey || e.ctrlKey) {
      const next = selectedSet.has(row.hash)
        ? selectedHashes.filter((h) => h !== row.hash)
        : [row.hash, ...selectedHashes];
      lastClickedIdxRef.current = index;
      onSelectHashes(next.length > 0 ? next : [row.hash]);
      return;
    }

    lastClickedIdxRef.current = index;
    onSelectHashes([row.hash]);
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (e) => {
    if (rows.length === 0) {
      return;
    }
    const curIdx = selectedHashes[0] ? rows.findIndex((r) => r.hash === selectedHashes[0]) : -1;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(rows.length - 1, curIdx + 1);
      lastClickedIdxRef.current = next;
      onSelectHashes([rows[next].hash]);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
      lastClickedIdxRef.current = next;
      onSelectHashes([rows[next].hash]);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="ig-empty-state">
        {loading ? '正在加载提交日志...' : '没有符合当前筛选条件的提交记录'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {/* Resizable Column Headers */}
      <div className="ig-log-header">
        <div className="ig-log-header-cell" style={{ flex: 1 }}>
          主题
        </div>
        <div className="ig-log-header-cell" style={{ width: authorWidth, flexShrink: 0 }}>
          作者
          <div
            className="ig-col-resize"
            onMouseDown={(e) => startResize(e, authorWidth, setAuthorWidth, 65, 240)}
          />
        </div>
        <div className="ig-log-header-cell" style={{ width: dateWidth, flexShrink: 0, justifyContent: 'flex-end' }}>
          日期
          <div
            className="ig-col-resize"
            onMouseDown={(e) => startResize(e, dateWidth, setDateWidth, 70, 180)}
          />
        </div>
        {preferences.showHashColumn && (
          <div className="ig-log-header-cell" style={{ width: hashWidth, flexShrink: 0 }}>
            哈希
            <div
              className="ig-col-resize"
              onMouseDown={(e) => startResize(e, hashWidth, setHashWidth, 58, 120)}
            />
          </div>
        )}
      </div>

      <VirtualList
        items={rows}
        rowHeight={ROW_HEIGHT}
        scrollToIndex={scrollToIndex}
        onKeyDown={handleKeyDown}
        footer={
          hasMore ? (
            <div className="ig-load-more">
              <button type="button" className="ig-btn ig-btn-secondary" onClick={onLoadMore} disabled={loading}>
                {loading ? '正在加载...' : `加载更多提交 (当前已加载 ${rows.length} 条)`}
              </button>
            </div>
          ) : undefined
        }
        renderRow={(row, index) => {
          const isSelected = selectedSet.has(row.hash);
          const badges = formatRefBadges(row.refs, preferences.compactRefs);
          const visibleBadges = badges.slice(0, 3);
          const overflowCount = badges.length - visibleBadges.length;

          const refsEl = badges.length > 0 && (
            <span className="ig-refs-strip">
              {visibleBadges.map((b) => (
                <span
                  key={b.key}
                  className={`ig-ref-chip${b.isHead ? ' head' : ''}`}
                  title={b.tooltip}
                >
                  <IconRefTag size={11} color={b.color} secondColor={b.secondColor} />
                  <span>{b.label}</span>
                </span>
              ))}
              {overflowCount > 0 && (
                <span
                  className="ig-ref-chip"
                  title={badges.slice(3).map((b) => b.tooltip).join('\n')}
                >
                  +{overflowCount}
                </span>
              )}
            </span>
          );

          return (
            <div
              key={row.hash}
              className={`ig-commit-row${isSelected ? ' selected' : ''}${preferences.highlightMyCommits && row.isMine && !isSelected ? ' mine' : ''}`}
              onClick={(e) => handleRowClick(e, row, index)}
              onContextMenu={(e) => {
                e.preventDefault();
                const active = selectedSet.has(row.hash) ? selectedHashes : [row.hash];
                if (!selectedSet.has(row.hash)) {
                  onSelectHashes(active);
                }
                onCommitContextMenu(e, row, active);
              }}
            >
              <div className="ig-commit-main-cell">
                <div className="ig-graph-cell">
                  <CommitGraphSvg graph={row.graph} maxLanes={maxLanes} />
                </div>
                {preferences.refBadgePosition === 'left' && refsEl}
                <span
                  className={`ig-commit-subject${row.graph.isHead ? ' head-subject' : ''}`}
                  title={row.subject}
                >
                  {row.subject}
                </span>
                {preferences.refBadgePosition === 'right' && refsEl}
              </div>

              <div className="ig-commit-author" style={{ width: authorWidth }} title={`${row.authorName} <${row.authorEmail}>`}>
                {row.authorName}
              </div>
              <div className="ig-commit-date" style={{ width: dateWidth }} title={row.dateFull}>
                {row.dateFormatted}
              </div>
              {preferences.showHashColumn && (
                <div className="ig-commit-hash" style={{ width: hashWidth }} title={row.hash}>
                  {row.shortHash}
                </div>
              )}
            </div>
          );
        }}
      />
    </div>
  );
};

export type CommitMenuBuilder = (row: LogRow, hashes: string[]) => ContextMenuEntry[];
