import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  scrollToken?: number;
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

const DEFAULT_AUTHOR_W = 115;
const DEFAULT_DATE_W = 98;
const DEFAULT_HASH_W = 72;
const ROW_RIGHT_PADDING = 4;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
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
  scrollToken,
  onSelectHashes,
  onLoadMore,
  onCommitContextMenu,
}) => {
  const [authorWidth, setAuthorWidth] = useState(DEFAULT_AUTHOR_W);
  const [dateWidth, setDateWidth] = useState(DEFAULT_DATE_W);
  const [hashWidth, setHashWidth] = useState(DEFAULT_HASH_W);
  const [draggingCol, setDraggingCol] = useState<'author' | 'date' | 'hash' | null>(null);
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const lastClickedIdxRef = useRef<number>(-1);

  const selectedSet = useMemo(() => new Set(selectedHashes), [selectedHashes]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) {
      return;
    }
    const updateScrollbar = () => {
      const scrollEl = wrap.querySelector('.ig-commit-scroll') as HTMLElement | null;
      if (scrollEl) {
        setScrollbarWidth(Math.max(0, wrap.clientWidth - scrollEl.clientWidth));
      }
    };
    updateScrollbar();
    const ro = new ResizeObserver(updateScrollbar);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [rows.length]);

  const startDividerResize = (e: React.MouseEvent, boundary: 'author' | 'date' | 'hash') => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startAuthor = authorWidth;
    const startDate = dateWidth;
    const startHash = hashWidth;

    setDraggingCol(boundary);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      if (boundary === 'author') {
        // Left edge of Author column: dragging left widens Author, dragging right widens Subject
        setAuthorWidth(clamp(startAuthor - dx, 56, 360));
      } else if (boundary === 'date') {
        // Left edge of Date column: tracks cursor 1:1, resizing Date & Author adjacently
        const nextDate = clamp(startDate - dx, 64, 280);
        const appliedDelta = nextDate - startDate;
        const nextAuthor = clamp(startAuthor - appliedDelta, 56, 360);
        setDateWidth(nextDate);
        setAuthorWidth(nextAuthor);
      } else {
        // Left edge of Hash column: tracks cursor 1:1, resizing Hash & Date adjacently
        const nextHash = clamp(startHash - dx, 54, 160);
        const appliedDelta = nextHash - startHash;
        const nextDate = clamp(startDate - appliedDelta, 64, 280);
        setHashWidth(nextHash);
        setDateWidth(nextDate);
      }
    };

    const onUp = () => {
      setDraggingCol(null);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resetWidths = () => {
    setAuthorWidth(DEFAULT_AUTHOR_W);
    setDateWidth(DEFAULT_DATE_W);
    setHashWidth(DEFAULT_HASH_W);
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

  const showAuthor = preferences.showAuthorColumn !== false;
  const showDate = preferences.showDateColumn !== false;
  const hashOffset = preferences.showHashColumn ? hashWidth : 0;
  const dateOffset = showDate ? dateWidth : 0;
  const baseRight = scrollbarWidth + ROW_RIGHT_PADDING;
  const authorDividerRight = baseRight + hashOffset + dateOffset + authorWidth - 3;
  const dateDividerRight = baseRight + hashOffset + dateWidth - 3;
  const hashDividerRight = baseRight + hashWidth - 3;

  return (
    <div ref={wrapRef} className="ig-commit-table-wrap">
      <VirtualList
        className="ig-commit-scroll"
        items={rows}
        rowHeight={ROW_HEIGHT}
        scrollToIndex={scrollToIndex}
        scrollToken={scrollToken}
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
                  <CommitGraphSvg graph={row.graph} styleMode={preferences.graphStyle ?? 'angular'} />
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

              {showAuthor && (
                <div className="ig-commit-author" style={{ width: authorWidth }} title={`${row.authorName} <${row.authorEmail}>`}>
                  {row.authorName}
                </div>
              )}
              {showDate && (
                <div className="ig-commit-date" style={{ width: dateWidth }} title={row.dateFull}>
                  {row.dateFormatted}
                </div>
              )}
              {preferences.showHashColumn && (
                <div className="ig-commit-hash" style={{ width: hashWidth }} title={row.hash}>
                  {row.shortHash}
                </div>
              )}
            </div>
          );
        }}
      />

      {/* Invisible full-height IDEA-style column resizers (hover reveals col-resize cursor & hairline) */}
      {showAuthor && (
        <div
          className={`ig-col-divider${draggingCol === 'author' ? ' dragging' : ''}`}
          style={{ right: authorDividerRight }}
          onMouseDown={(e) => startDividerResize(e, 'author')}
          onDoubleClick={resetWidths}
        />
      )}
      {showDate && (
        <div
          className={`ig-col-divider${draggingCol === 'date' ? ' dragging' : ''}`}
          style={{ right: dateDividerRight }}
          onMouseDown={(e) => startDividerResize(e, 'date')}
          onDoubleClick={resetWidths}
        />
      )}
      {preferences.showHashColumn && (
        <div
          className={`ig-col-divider${draggingCol === 'hash' ? ' dragging' : ''}`}
          style={{ right: hashDividerRight }}
          onMouseDown={(e) => startDividerResize(e, 'hash')}
          onDoubleClick={resetWidths}
        />
      )}
    </div>
  );
};

export type CommitMenuBuilder = (row: LogRow, hashes: string[]) => ContextMenuEntry[];
