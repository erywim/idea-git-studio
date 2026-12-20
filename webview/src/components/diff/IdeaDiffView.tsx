import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangedFile,
  DiffFilePayload,
  DiffHunk,
  DiffLayoutMode,
  DiffLine,
  DiffWhitespaceMode,
  InlineSegment,
} from '@protocol/messages';
import { readEditorRowHeight } from '../../utils/editorTheme';
import { tokenizeSyntaxLine } from '../../utils/syntaxHighlight';
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconCollapseAll,
  IconExpandAll,
  IconExternal,
  IconFile,
  IconRevert,
  IconSplitLayout,
  IconUnifiedLayout,
  IconWrap,
} from '../icons/IdeaIcons';

interface IdeaDiffViewProps {
  diff: DiffFilePayload | null;
  layout: DiffLayoutMode;
  onChangeLayout: (layout: DiffLayoutMode) => void;
  onChangeWhitespace: (mode: DiffWhitespaceMode) => void;
  files?: ChangedFile[];
  activeFileIndex?: number;
  onSelectFile?: (index: number) => void;
  onOpenSource?: (path: string, line?: number) => void;
  onOpenNativeDiff?: () => void;
  onHunkAction?: (action: 'revert' | 'stage' | 'unstage', hunk: DiffHunk) => void;
  compact?: boolean;
}

type RenderBlock =
  | { kind: 'row'; rowIndex: number; line: DiffLine }
  | { kind: 'collapsed'; id: string; startRow: number; endRow: number; count: number };

const GUTTER_WIDTH = 28;
const COLLAPSE_BAR_HEIGHT = 24;
const CONTEXT_PADDING = 5;
const MIN_COLLAPSE_SIZE = 7;

export const IdeaDiffView: React.FC<IdeaDiffViewProps> = ({
  diff,
  layout,
  onChangeLayout,
  onChangeWhitespace,
  files,
  activeFileIndex = 0,
  onSelectFile,
  onOpenSource,
  onOpenNativeDiff,
  onHunkAction,
  compact = false,
}) => {
  const [collapseUnchanged, setCollapseUnchanged] = useState(false);
  const [expandedRanges, setExpandedRanges] = useState<Set<string>>(new Set());
  const [wordWrap, setWordWrap] = useState(false);
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [rowHeight, setRowHeight] = useState<number>(() => readEditorRowHeight());
  const bodyRef = useRef<HTMLDivElement>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const centerPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const scrollingSideRef = useRef<'left' | 'right' | null>(null);
  const scrollTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const syncRowHeight = () => setRowHeight(readEditorRowHeight());
    syncRowHeight();
    window.addEventListener('ig-editor-theme-changed', syncRowHeight);
    return () => {
      window.removeEventListener('ig-editor-theme-changed', syncRowHeight);
      window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setExpandedRanges(new Set());
    setActiveHunkIdx(0);
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
    if (leftPaneRef.current) {
      leftPaneRef.current.scrollTop = 0;
      leftPaneRef.current.scrollLeft = 0;
    }
    if (centerPaneRef.current) {
      centerPaneRef.current.scrollTop = 0;
    }
    if (rightPaneRef.current) {
      rightPaneRef.current.scrollTop = 0;
      rightPaneRef.current.scrollLeft = 0;
    }
  }, [diff?.path, diff?.leftLabel, diff?.rightLabel, diff?.whitespaceMode]);

  const handleSidePaneScroll = useCallback((source: 'left' | 'right') => {
    if (scrollingSideRef.current && scrollingSideRef.current !== source) {
      return;
    }
    scrollingSideRef.current = source;
    window.clearTimeout(scrollTimerRef.current);

    const src = source === 'left' ? leftPaneRef.current : rightPaneRef.current;
    const dst = source === 'left' ? rightPaneRef.current : leftPaneRef.current;
    if (src) {
      if (dst) {
        if (dst.scrollTop !== src.scrollTop) {
          dst.scrollTop = src.scrollTop;
        }
        if (dst.scrollLeft !== src.scrollLeft) {
          dst.scrollLeft = src.scrollLeft;
        }
      }
      if (centerPaneRef.current && centerPaneRef.current.scrollTop !== src.scrollTop) {
        centerPaneRef.current.scrollTop = src.scrollTop;
      }
    }

    scrollTimerRef.current = window.setTimeout(() => {
      scrollingSideRef.current = null;
    }, 60);
  }, []);

  const handleCenterWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const target = rightPaneRef.current ?? leftPaneRef.current;
    if (!target) {
      return;
    }
    if (e.deltaY !== 0) {
      target.scrollTop += e.deltaY;
    }
    if (e.deltaX !== 0) {
      target.scrollLeft += e.deltaX;
    }
  }, []);

  const isAddedFile = Boolean(diff && (diff.status === 'A' || diff.status === '?'));

  const blocks = useMemo<RenderBlock[]>(() => {
    if (!diff || diff.isBinary) {
      return [];
    }
    const { lines, hunks } = diff;
    if (isAddedFile || !collapseUnchanged || hunks.length === 0) {
      return lines.map((line, rowIndex) => ({ kind: 'row', rowIndex, line }));
    }

    const visible = new Uint8Array(lines.length);
    for (const h of hunks) {
      const from = Math.max(0, h.rowStart - CONTEXT_PADDING);
      const to = Math.min(lines.length - 1, h.rowEnd + CONTEXT_PADDING);
      for (let i = from; i <= to; i++) {
        visible[i] = 1;
      }
    }

    const out: RenderBlock[] = [];
    let i = 0;
    while (i < lines.length) {
      if (visible[i]) {
        out.push({ kind: 'row', rowIndex: i, line: lines[i] });
        i++;
        continue;
      }
      const start = i;
      while (i < lines.length && !visible[i]) {
        i++;
      }
      const end = i - 1;
      const count = end - start + 1;
      const id = `col-${start}-${end}`;
      if (count < MIN_COLLAPSE_SIZE || expandedRanges.has(id)) {
        for (let k = start; k <= end; k++) {
          out.push({ kind: 'row', rowIndex: k, line: lines[k] });
        }
      } else {
        out.push({ kind: 'collapsed', id, startRow: start, endRow: end, count });
      }
    }
    return out;
  }, [diff, isAddedFile, collapseUnchanged, expandedRanges]);

  // Map original rowIndex -> visual y offset for SVG Bezier hunk connectors
  const rowToVisualY = useMemo(() => {
    const map = new Map<number, number>();
    let y = 0;
    for (const b of blocks) {
      if (b.kind === 'row') {
        map.set(b.rowIndex, y);
        y += rowHeight;
      } else {
        y += COLLAPSE_BAR_HEIGHT;
      }
    }
    return { map, totalHeight: y };
  }, [blocks, rowHeight]);

  // Lookup hunk by rowStart for quick gutter action button placement
  const hunkByRowStart = useMemo(() => {
    const map = new Map<number, { hunk: DiffHunk; idx: number }>();
    diff?.hunks.forEach((hunk, idx) => map.set(hunk.rowStart, { hunk, idx }));
    return map;
  }, [diff]);

  const jumpToHunk = useCallback(
    (nextIdx: number) => {
      if (!diff || diff.hunks.length === 0) {
        return;
      }
      const wrapped = ((nextIdx % diff.hunks.length) + diff.hunks.length) % diff.hunks.length;
      setActiveHunkIdx(wrapped);
      const targetRow = diff.hunks[wrapped].rowStart;
      const y = rowToVisualY.map.get(targetRow);
      if (y !== undefined) {
        const top = Math.max(0, y - 60);
        if (leftPaneRef.current && rightPaneRef.current) {
          leftPaneRef.current.scrollTo({ top, behavior: 'smooth' });
          rightPaneRef.current.scrollTo({ top, behavior: 'smooth' });
          centerPaneRef.current?.scrollTo({ top, behavior: 'smooth' });
        } else if (bodyRef.current) {
          bodyRef.current.scrollTo({ top, behavior: 'smooth' });
        }
      }
    },
    [diff, rowToVisualY]
  );

  // Keyboard shortcuts: F7 / Shift+F7 for next/prev diff hunk
  useEffect(() => {
    if (compact) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F7') {
        e.preventDefault();
        jumpToHunk(e.shiftKey ? activeHunkIdx - 1 : activeHunkIdx + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compact, activeHunkIdx, jumpToHunk]);

  const startSplitDrag = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.ig-hunk-gutter-btn')) {
      return;
    }
    e.preventDefault();
    const bodyEl = bodyRef.current;
    if (!bodyEl) {
      return;
    }
    const rect = bodyEl.getBoundingClientRect();
    const usableWidth = rect.width - GUTTER_WIDTH;
    if (usableWidth < 120) {
      return;
    }
    setDraggingSplit(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const relX = ev.clientX - rect.left - GUTTER_WIDTH / 2;
      const nextRatio = Math.max(0.15, Math.min(0.85, relX / usableWidth));
      setSplitRatio(nextRatio);
    };
    const onUp = () => {
      setDraggingSplit(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  if (!diff) {
    return (
      <div className="ig-diff-root">
        <div className="ig-empty-state">选择文件以查看差异</div>
      </div>
    );
  }

  const hasFileNav = Boolean(files && files.length > 1 && onSelectFile);
  const splitStyle = {
    '--ig-diff-left-fr': `${splitRatio}fr`,
    '--ig-diff-right-fr': `${1 - splitRatio}fr`,
    '--ig-diff-ratio': String(splitRatio),
  } as React.CSSProperties;

  return (
    <div className={`ig-diff-root${draggingSplit ? ' dragging-split' : ''}`} style={splitStyle}>
      {/* Diff Toolbar */}
      <div className="ig-diff-toolbar">
        {hasFileNav && (
          <>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={activeFileIndex <= 0}
              title="上一个文件"
              onClick={() => onSelectFile?.(activeFileIndex - 1)}
            >
              <IconChevronLeft />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={activeFileIndex >= (files?.length ?? 1) - 1}
              title="下一个文件"
              onClick={() => onSelectFile?.(activeFileIndex + 1)}
            >
              <IconChevronRight />
            </button>
            <select
              className="ig-select"
              style={{ maxWidth: 240 }}
              value={activeFileIndex}
              onChange={(e) => onSelectFile?.(Number(e.target.value))}
            >
              {files!.map((f, i) => (
                <option key={`${f.path}-${i}`} value={i}>
                  [{f.status}] {f.path}
                </option>
              ))}
            </select>
            <span className="ig-diff-counter">
              {activeFileIndex + 1}/{files!.length}
            </span>
            <div className="ig-diff-toolbar-sep" />
          </>
        )}

        {!hasFileNav && (
          <div className="ig-diff-file-title" title={diff.path}>
            <IconFile size={13} className={`ig-file-${diff.status}`} />
            <span>{diff.oldPath ? `${diff.oldPath} → ${diff.path}` : diff.path}</span>
          </div>
        )}

        <span className="ig-diff-counter">
          <span className="ig-stat-add">+{diff.additions}</span>
          {!isAddedFile && (
            <>
              {' '}
              <span className="ig-stat-del">-{diff.deletions}</span>
            </>
          )}
        </span>

        {!isAddedFile && (
          <>
            <div className="ig-diff-toolbar-sep" />

            {/* Hunk Navigation */}
            <button
              type="button"
              className="ig-icon-btn"
              disabled={diff.hunks.length === 0}
              title="上一处差异 (Shift+F7)"
              onClick={() => jumpToHunk(activeHunkIdx - 1)}
            >
              <IconArrowUp />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={diff.hunks.length === 0}
              title="下一处差异 (F7)"
              onClick={() => jumpToHunk(activeHunkIdx + 1)}
            >
              <IconArrowDown />
            </button>
            <span className="ig-diff-counter">
              {diff.hunks.length > 0 ? `${activeHunkIdx + 1}/${diff.hunks.length} 处变更` : '无差异'}
            </span>

            <div className="ig-diff-toolbar-sep" />

            {/* Side-by-side vs Unified */}
            <button
              type="button"
              className={`ig-icon-btn${layout === 'side-by-side' ? ' active' : ''}`}
              title="并排查看器 (Side-by-Side)"
              onClick={() => onChangeLayout('side-by-side')}
            >
              <IconSplitLayout />
            </button>
            <button
              type="button"
              className={`ig-icon-btn${layout === 'unified' ? ' active' : ''}`}
              title="统一查看器 (Unified)"
              onClick={() => onChangeLayout('unified')}
            >
              <IconUnifiedLayout />
            </button>

            {/* Collapse unchanged */}
            <button
              type="button"
              className={`ig-icon-btn${collapseUnchanged ? ' active' : ''}`}
              title={collapseUnchanged ? '展开全部未更改代码' : '折叠未更改的片段'}
              onClick={() => setCollapseUnchanged((v) => !v)}
            >
              {collapseUnchanged ? <IconExpandAll /> : <IconCollapseAll />}
            </button>
          </>
        )}

        {/* Word wrap */}
        <button
          type="button"
          className={`ig-icon-btn${wordWrap ? ' active' : ''}`}
          title="自动换行"
          onClick={() => setWordWrap((v) => !v)}
        >
          <IconWrap />
        </button>

        {/* Whitespace dropdown */}
        {!isAddedFile && (
          <select
            className="ig-select"
            value={diff.whitespaceMode}
            title="空白忽略选项"
            onChange={(e) => onChangeWhitespace(e.target.value as DiffWhitespaceMode)}
          >
            <option value="none">不忽略空白</option>
            <option value="trim">修剪首尾空白</option>
            <option value="ignore-all">忽略所有空白</option>
            <option value="ignore-all-and-empty">忽略空白和空行</option>
          </select>
        )}

        <div style={{ flex: 1 }} />

        {onOpenSource && (
          <button
            type="button"
            className="ig-icon-btn"
            title="在编辑器中打开源文件"
            onClick={() => onOpenSource(diff.path, diff.hunks[activeHunkIdx]?.rightStart)}
          >
            <IconFile />
          </button>
        )}

        {onOpenNativeDiff && (
          <button
            type="button"
            className="ig-icon-btn"
            title="在 VS Code 原生 Diff 编辑器中打开"
            onClick={onOpenNativeDiff}
          >
            <IconExternal />
          </button>
        )}
      </div>

      {/* Revision Headers */}
      <div className={`ig-diff-headers${isAddedFile || layout === 'unified' ? ' unified' : ''}`}>
        {isAddedFile ? (
          <div className="ig-diff-pane-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="ig-diff-added-pill">新增文件</span>
              <span>{diff.rightLabel}</span>
            </span>
            <span style={{ opacity: 0.7 }}>{diff.path}</span>
          </div>
        ) : layout === 'side-by-side' ? (
          <>
            <div className="ig-diff-pane-header">
              <span>{diff.leftLabel}</span>
              <span style={{ opacity: 0.7 }}>{diff.oldPath || diff.path}</span>
            </div>
            <div
              className="ig-diff-header-divider"
              title="拖动调整左右栏宽（双击恢复 50/50）"
              onMouseDown={startSplitDrag}
              onDoubleClick={() => setSplitRatio(0.5)}
            />
            <div className="ig-diff-pane-header">
              <span>{diff.rightLabel}</span>
              <span style={{ opacity: 0.7 }}>{diff.path}</span>
            </div>
          </>
        ) : (
          <div className="ig-diff-pane-header">
            <span>
              {diff.leftLabel} → {diff.rightLabel}
            </span>
            <span style={{ opacity: 0.7 }}>{diff.path}</span>
          </div>
        )}
      </div>

      {/* Diff Body */}
      <div
        ref={bodyRef}
        className={`ig-diff-body${!isAddedFile && layout === 'side-by-side' && !wordWrap ? ' sbs-split-host' : ''}`}
      >
        {diff.isBinary ? (
          <div className="ig-empty-state">{diff.binaryMessage || '二进制文件无法显示文本差异'}</div>
        ) : diff.lines.length === 0 ? (
          <div className="ig-empty-state">文件内容为空</div>
        ) : isAddedFile ? (
          /* Single-Pane Full-Width View for Newly Added Files */
          <div className={`ig-diff-single${wordWrap ? ' wrap' : ''}`}>
            {blocks.map((block) => {
              if (block.kind !== 'row') {
                return null;
              }
              const { line, rowIndex } = block;
              const text = line.rightText ?? line.leftText ?? '';
              return (
                <div key={rowIndex} className="ig-diff-single-row added">
                  <div className="ig-diff-lno">{line.rightLineNumber ?? rowIndex + 1}</div>
                  <div className="ig-diff-added-bar" />
                  <div className="ig-diff-code">
                    {renderDiffCode(text, undefined, diff.language, 'right', 'added')}
                  </div>
                </div>
              );
            })}
          </div>
        ) : layout === 'side-by-side' && !wordWrap ? (
          /* 3-Column Side-by-Side with Independent Horizontal Scroll & Synced Vertical Scroll */
          <div className="ig-diff-sbs-3col">
            {/* Left Pane (Before) */}
            <div
              ref={leftPaneRef}
              className="ig-diff-side-pane left"
              onScroll={() => handleSidePaneScroll('left')}
            >
              <div className="ig-diff-side-content">
                {blocks.map((block) => {
                  if (block.kind === 'collapsed') {
                    return (
                      <div key={block.id} className="ig-diff-collapse-bar side">
                        <span className="ig-diff-collapse-sticky">
                          <span>已折叠 {block.count} 行未更改代码</span>
                          <button
                            type="button"
                            className="ig-diff-collapse-btn"
                            onClick={() =>
                              setExpandedRanges((prev) => new Set(prev).add(block.id))
                            }
                          >
                            展开
                          </button>
                        </span>
                      </div>
                    );
                  }
                  const { line, rowIndex } = block;
                  const hunkEntry = hunkByRowStart.get(rowIndex);
                  const isActiveHunkStart = hunkEntry?.idx === activeHunkIdx;
                  const leftClass =
                    line.type === 'deleted'
                      ? 'deleted'
                      : line.type === 'modified'
                        ? 'modified'
                        : line.type === 'added'
                          ? 'empty'
                          : '';
                  return (
                    <div
                      key={rowIndex}
                      className={`ig-diff-cell ig-diff-side-row ${leftClass}${isActiveHunkStart ? ' active-hunk-start' : ''}`}
                    >
                      <div className="ig-diff-lno">{line.leftLineNumber ?? ''}</div>
                      <div className="ig-diff-code">
                        {renderDiffCode(line.leftText, line.leftSegments, diff.language, 'left', line.type)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Center Gutter (Draggable Splitter + Synced Bezier Connectors + Hunk Actions) */}
            <div
              ref={centerPaneRef}
              className="ig-diff-center-pane"
              onMouseDown={startSplitDrag}
              onDoubleClick={() => setSplitRatio(0.5)}
              onWheel={handleCenterWheel}
            >
              <div
                className="ig-diff-center-inner"
                style={{ height: Math.max(1, rowToVisualY.totalHeight) }}
              >
                {diff.hunks.length > 0 && (
                  <svg
                    className="ig-diff-center-svg"
                    width={GUTTER_WIDTH}
                    height={rowToVisualY.totalHeight}
                    viewBox={`0 0 ${GUTTER_WIDTH} ${Math.max(1, rowToVisualY.totalHeight)}`}
                    preserveAspectRatio="none"
                  >
                    {diff.hunks.map((hunk) => {
                      const yStart = rowToVisualY.map.get(hunk.rowStart);
                      const yEndRow = rowToVisualY.map.get(hunk.rowEnd);
                      if (yStart === undefined || yEndRow === undefined) {
                        return null;
                      }
                      const leftH = Math.max(2, hunk.leftCount * rowHeight);
                      const rightH = Math.max(2, hunk.rightCount * rowHeight);
                      const y1 = yStart;
                      const y1End = yStart + leftH;
                      const y2 = yStart;
                      const y2End = yStart + rightH;
                      const fill =
                        hunk.kind === 'added'
                          ? 'var(--ig-diff-add-bg)'
                          : hunk.kind === 'deleted'
                            ? 'var(--ig-diff-del-bg)'
                            : 'var(--ig-diff-mod-bg)';
                      const stroke =
                        hunk.kind === 'added'
                          ? 'var(--ig-diff-add-gutter)'
                          : hunk.kind === 'deleted'
                            ? 'var(--ig-diff-del-gutter)'
                            : 'var(--ig-diff-mod-gutter)';
                      const pathD = `M 0 ${y1} C 14 ${y1}, 14 ${y2}, 28 ${y2} L 28 ${y2End} C 14 ${y2End}, 14 ${y1End}, 0 ${y1End} Z`;
                      return (
                        <g key={hunk.id}>
                          <path d={pathD} fill={fill} />
                          <path d={`M 0 ${y1} C 14 ${y1}, 14 ${y2}, 28 ${y2}`} fill="none" stroke={stroke} strokeOpacity={0.55} strokeWidth="1" />
                          <path d={`M 0 ${y1End} C 14 ${y1End}, 14 ${y2End}, 28 ${y2End}`} fill="none" stroke={stroke} strokeOpacity={0.55} strokeWidth="1" />
                        </g>
                      );
                    })}
                  </svg>
                )}

                {diff.isWorkingTree &&
                  onHunkAction &&
                  diff.hunks.map((hunk) => {
                    const yStart = rowToVisualY.map.get(hunk.rowStart);
                    if (yStart === undefined) {
                      return null;
                    }
                    return (
                      <button
                        key={hunk.id}
                        type="button"
                        className="ig-hunk-gutter-btn floating"
                        style={{ top: yStart + Math.max(0, (rowHeight - 18) / 2) }}
                        title={
                          diff.staged
                            ? '取消暂存此更改块'
                            : '还原此更改块 (Revert Hunk)'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onHunkAction(diff.staged ? 'unstage' : 'revert', hunk);
                        }}
                      >
                        <IconRevert size={11} />
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Right Pane (After) */}
            <div
              ref={rightPaneRef}
              className="ig-diff-side-pane right"
              onScroll={() => handleSidePaneScroll('right')}
            >
              <div className="ig-diff-side-content">
                {blocks.map((block) => {
                  if (block.kind === 'collapsed') {
                    return (
                      <div key={block.id} className="ig-diff-collapse-bar side">
                        <span className="ig-diff-collapse-sticky">
                          <span>已折叠 {block.count} 行未更改代码</span>
                          <button
                            type="button"
                            className="ig-diff-collapse-btn"
                            onClick={() =>
                              setExpandedRanges((prev) => new Set(prev).add(block.id))
                            }
                          >
                            展开
                          </button>
                        </span>
                      </div>
                    );
                  }
                  const { line, rowIndex } = block;
                  const hunkEntry = hunkByRowStart.get(rowIndex);
                  const isActiveHunkStart = hunkEntry?.idx === activeHunkIdx;
                  const rightClass =
                    line.type === 'added'
                      ? 'added'
                      : line.type === 'modified'
                        ? 'modified'
                        : line.type === 'deleted'
                          ? 'empty'
                          : '';
                  return (
                    <div
                      key={rowIndex}
                      className={`ig-diff-cell ig-diff-side-row ${rightClass}${isActiveHunkStart ? ' active-hunk-start' : ''}`}
                    >
                      <div className="ig-diff-lno">{line.rightLineNumber ?? ''}</div>
                      <div className="ig-diff-code">
                        {renderDiffCode(line.rightText, line.rightSegments, diff.language, 'right', line.type)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : layout === 'side-by-side' ? (
          /* Wrapped Side-by-Side Row Grid (keeps multi-line wrapped rows aligned) */
          <div className="ig-diff-sbs-container wrap">
            {/* IDEA Bezier Hunk Connectors in Center Gutter (aligned dynamically to splitRatio & rowHeight) */}
            {!wordWrap && diff.hunks.length > 0 && (
              <svg
                className="ig-diff-connector-svg"
                height={rowToVisualY.totalHeight}
                viewBox={`0 0 ${GUTTER_WIDTH} ${Math.max(1, rowToVisualY.totalHeight)}`}
                preserveAspectRatio="none"
              >
                {diff.hunks.map((hunk) => {
                  const yStart = rowToVisualY.map.get(hunk.rowStart);
                  const yEndRow = rowToVisualY.map.get(hunk.rowEnd);
                  if (yStart === undefined || yEndRow === undefined) {
                    return null;
                  }
                  const leftH = Math.max(2, hunk.leftCount * rowHeight);
                  const rightH = Math.max(2, hunk.rightCount * rowHeight);
                  const y1 = yStart;
                  const y1End = yStart + leftH;
                  const y2 = yStart;
                  const y2End = yStart + rightH;
                  const fill =
                    hunk.kind === 'added'
                      ? 'var(--ig-diff-add-bg)'
                      : hunk.kind === 'deleted'
                        ? 'var(--ig-diff-del-bg)'
                        : 'var(--ig-diff-mod-bg)';
                  const stroke =
                    hunk.kind === 'added'
                      ? 'var(--ig-diff-add-gutter)'
                      : hunk.kind === 'deleted'
                        ? 'var(--ig-diff-del-gutter)'
                        : 'var(--ig-diff-mod-gutter)';
                  const pathD = `M 0 ${y1} C 14 ${y1}, 14 ${y2}, 28 ${y2} L 28 ${y2End} C 14 ${y2End}, 14 ${y1End}, 0 ${y1End} Z`;
                  return (
                    <g key={hunk.id}>
                      <path d={pathD} fill={fill} />
                      <path d={`M 0 ${y1} C 14 ${y1}, 14 ${y2}, 28 ${y2}`} fill="none" stroke={stroke} strokeOpacity={0.55} strokeWidth="1" />
                      <path d={`M 0 ${y1End} C 14 ${y1End}, 14 ${y2End}, 28 ${y2End}`} fill="none" stroke={stroke} strokeOpacity={0.55} strokeWidth="1" />
                    </g>
                  );
                })}
              </svg>
            )}

            {blocks.map((block) => {
              if (block.kind === 'collapsed') {
                return (
                  <div key={block.id} className="ig-diff-collapse-bar">
                    <span>已折叠 {block.count} 行未更改代码</span>
                    <button
                      type="button"
                      className="ig-diff-collapse-btn"
                      onClick={() =>
                        setExpandedRanges((prev) => new Set(prev).add(block.id))
                      }
                    >
                      展开
                    </button>
                  </div>
                );
              }

              const { line, rowIndex } = block;
              const hunkEntry = hunkByRowStart.get(rowIndex);
              const isActiveHunkStart = hunkEntry?.idx === activeHunkIdx;

              const leftClass =
                line.type === 'deleted'
                  ? 'deleted'
                  : line.type === 'modified'
                    ? 'modified'
                    : line.type === 'added'
                      ? 'empty'
                      : '';
              const rightClass =
                line.type === 'added'
                  ? 'added'
                  : line.type === 'modified'
                    ? 'modified'
                    : line.type === 'deleted'
                      ? 'empty'
                      : '';

              return (
                <div
                  key={rowIndex}
                  className={`ig-diff-row${isActiveHunkStart ? ' active-hunk-start' : ''}`}
                >
                  {/* Left Cell */}
                  <div className={`ig-diff-cell ${leftClass}`}>
                    <div className="ig-diff-lno">{line.leftLineNumber ?? ''}</div>
                    <div className="ig-diff-code">
                      {renderDiffCode(line.leftText, line.leftSegments, diff.language, 'left', line.type)}
                    </div>
                  </div>

                  {/* Draggable Center Gutter (also hosts working-tree hunk revert/unstage button) */}
                  <div
                    className="ig-diff-gutter-col"
                    onMouseDown={startSplitDrag}
                    onDoubleClick={() => setSplitRatio(0.5)}
                  >
                    {hunkEntry && diff.isWorkingTree && onHunkAction && (
                      <button
                        type="button"
                        className="ig-hunk-gutter-btn"
                        title={
                          diff.staged
                            ? '取消暂存此更改块'
                            : '还原此更改块 (Revert Hunk)'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onHunkAction(diff.staged ? 'unstage' : 'revert', hunkEntry.hunk);
                        }}
                      >
                        <IconRevert size={11} />
                      </button>
                    )}
                  </div>

                  {/* Right Cell */}
                  <div className={`ig-diff-cell ${rightClass}`}>
                    <div className="ig-diff-lno">{line.rightLineNumber ?? ''}</div>
                    <div className="ig-diff-code">
                      {renderDiffCode(line.rightText, line.rightSegments, diff.language, 'right', line.type)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Unified Diff Layout */
          <div className={`ig-diff-unified${wordWrap ? ' wrap' : ''}`}>
            {blocks.map((block) => {
              if (block.kind === 'collapsed') {
                return (
                  <div key={block.id} className="ig-diff-collapse-bar">
                    <span>已折叠 {block.count} 行未更改代码</span>
                    <button
                      type="button"
                      className="ig-diff-collapse-btn"
                      onClick={() =>
                        setExpandedRanges((prev) => new Set(prev).add(block.id))
                      }
                    >
                      展开
                    </button>
                  </div>
                );
              }

              const { line, rowIndex } = block;
              if (line.type === 'modified') {
                return (
                  <React.Fragment key={rowIndex}>
                    <div className="ig-diff-unified-row deleted">
                      <div className="ig-diff-lno">{line.leftLineNumber ?? ''}</div>
                      <div className="ig-diff-lno" />
                      <div className="ig-diff-unified-sign">-</div>
                      <div className="ig-diff-code">
                        {renderDiffCode(line.leftText, line.leftSegments, diff.language, 'left', 'deleted')}
                      </div>
                    </div>
                    <div className="ig-diff-unified-row added">
                      <div className="ig-diff-lno" />
                      <div className="ig-diff-lno">{line.rightLineNumber ?? ''}</div>
                      <div className="ig-diff-unified-sign">+</div>
                      <div className="ig-diff-code">
                        {renderDiffCode(line.rightText, line.rightSegments, diff.language, 'right', 'added')}
                      </div>
                    </div>
                  </React.Fragment>
                );
              }

              const rowClass = line.type === 'added' ? 'added' : line.type === 'deleted' ? 'deleted' : '';
              const sign = line.type === 'added' ? '+' : line.type === 'deleted' ? '-' : ' ';
              const text = line.type === 'deleted' ? line.leftText : (line.rightText ?? line.leftText);

              return (
                <div key={rowIndex} className={`ig-diff-unified-row ${rowClass}`}>
                  <div className="ig-diff-lno">{line.leftLineNumber ?? ''}</div>
                  <div className="ig-diff-lno">{line.rightLineNumber ?? ''}</div>
                  <div className="ig-diff-unified-sign">{sign}</div>
                  <div className="ig-diff-code">
                    {renderDiffCode(text, undefined, diff.language, line.type === 'deleted' ? 'left' : 'right', line.type)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

function renderDiffCode(
  text: string | undefined,
  segments: InlineSegment[] | undefined,
  language: string,
  side: 'left' | 'right',
  lineType: DiffLine['type']
): React.ReactNode {
  if (text === undefined) {
    return null;
  }
  if (text === '') {
    return '\u00A0';
  }

  if (segments && segments.length > 0) {
    const wordCls =
      lineType === 'deleted'
        ? 'ig-diff-word-del'
        : lineType === 'added'
          ? 'ig-diff-word-add'
          : side === 'left'
            ? 'ig-diff-word-del'
            : 'ig-diff-word-add';

    // Tokenize the full line first so strings/comments keep accurate colors across word-diff boundaries.
    const syntaxTokens = tokenizeSyntaxLine(text, language);
    const charClasses: Array<string | undefined> = [];
    for (const tok of syntaxTokens) {
      for (let k = 0; k < tok.text.length; k++) {
        charClasses.push(tok.className);
      }
    }

    let offset = 0;
    return segments.map((seg, i) => {
      const start = offset;
      offset += seg.text.length;
      const runs: Array<{ text: string; cls?: string }> = [];
      for (let j = 0; j < seg.text.length; j++) {
        const cls = charClasses[start + j];
        const prev = runs[runs.length - 1];
        if (prev && prev.cls === cls) {
          prev.text += seg.text[j];
        } else {
          runs.push({ text: seg.text[j], cls });
        }
      }
      const children = runs.map((r, ri) =>
        r.cls ? (
          <span key={ri} className={r.cls}>
            {r.text}
          </span>
        ) : (
          <React.Fragment key={ri}>{r.text}</React.Fragment>
        )
      );
      return seg.changed ? (
        <span key={i} className={wordCls}>
          {children}
        </span>
      ) : (
        <React.Fragment key={i}>{children}</React.Fragment>
      );
    });
  }

  return renderSyntaxTokens(text, language);
}

function renderSyntaxTokens(text: string, language: string): React.ReactNode {
  const tokens = tokenizeSyntaxLine(text, language);
  return tokens.map((tok, idx) =>
    tok.className ? (
      <span key={idx} className={tok.className}>
        {tok.text}
      </span>
    ) : (
      <React.Fragment key={idx}>{tok.text}</React.Fragment>
    )
  );
}
