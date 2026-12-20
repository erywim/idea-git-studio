import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MergeFilePayload } from '@protocol/messages';
import {
  applySideToChunk,
  canInsertRelativeForSide,
  computeThreePaneRatios,
  DEFAULT_MERGE_RATIOS,
  findNextConflictChunkId,
  initInteractiveChunks,
  reconcileManualEdit,
  type InteractiveMergeChunk,
  type MergeInsertPosition,
} from '../../utils/mergeState';
import { tokenizeSyntaxLine } from '../../utils/syntaxHighlight';
import { IconArrowDown, IconArrowUp, IconClose, IconExternal } from '../icons/IdeaIcons';

interface ThreePaneMergeViewProps {
  payload: MergeFilePayload | null;
  onSelectFile: (index: number) => void;
  onSaveAndMarkResolved: (content: string, nextAfter: boolean) => void;
  onAcceptSide: (side: 'yours' | 'theirs') => void;
  onOpenVscodeMergeEditor: () => void;
}

const GUTTER_TOTAL_WIDTH = 68; // 2 * 34px gutters

/** Crisp directional SVG glyph matching IDEA's merge gutter arrows (» / « / ↗ / ↘ / ↖ / ↙) */
const MergeArrowGlyph: React.FC<{ side: 'left' | 'right'; direction: MergeInsertPosition }> = ({
  side,
  direction,
}) => {
  if (direction === 'replace') {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        {side === 'left' ? (
          <path
            d="M3.5 4.2L7.3 8L3.5 11.8M8.7 4.2L12.5 8L8.7 11.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d="M12.5 4.2L8.7 8L12.5 11.8M7.3 4.2L3.5 8L7.3 11.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    );
  }

  if (side === 'left' && direction === 'above') {
    // ↗ insert above from left
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <path
          d="M3.5 12.5L12.5 3.5M7.2 3.5H12.5V8.8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (side === 'left' && direction === 'below') {
    // ↘ append below from left
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <path
          d="M3.5 3.5L12.5 12.5M7.2 12.5H12.5V7.2"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (side === 'right' && direction === 'above') {
    // ↖ insert above from right
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <path
          d="M12.5 12.5L3.5 3.5M8.8 3.5H3.5V8.8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  // ↙ append below from right
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
      <path
        d="M12.5 3.5L3.5 12.5M8.8 12.5H3.5V7.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const ThreePaneMergeView: React.FC<ThreePaneMergeViewProps> = ({
  payload,
  onSelectFile,
  onSaveAndMarkResolved,
  onAcceptSide,
  onOpenVscodeMergeEditor,
}) => {
  const [chunks, setChunks] = useState<InteractiveMergeChunk[]>([]);
  const [ratios, setRatios] = useState<[number, number, number]>([...DEFAULT_MERGE_RATIOS]);
  const [draggingDivider, setDraggingDivider] = useState<'left' | 'right' | null>(null);
  const [insertHints, setInsertHints] = useState<Record<string, 'above' | 'below'>>({});
  const [hoveredTarget, setHoveredTarget] = useState<{
    chunkId: string;
    pos: 'above' | 'below';
  } | null>(null);
  const [activeChunkId, setActiveChunkId] = useState<string | null>(null);
  const [lastResolvedChunkId, setLastResolvedChunkId] = useState<string | null>(null);
  const [dismissedDoneBanner, setDismissedDoneBanner] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const chunkElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    const initial = initInteractiveChunks(payload?.chunks ?? []);
    setChunks(initial);
    setInsertHints({});
    setHoveredTarget(null);
    setLastResolvedChunkId(null);
    setDismissedDoneBanner(false);
    const firstUnresolved = findNextConflictChunkId(initial, null, 1);
    setActiveChunkId(firstUnresolved);
    if (firstUnresolved) {
      requestAnimationFrame(() => {
        chunkElMapRef.current.get(firstUnresolved)?.scrollIntoView({ behavior: 'auto', block: 'center' });
      });
    }
  }, [payload]);

  const interactiveChunks = useMemo(
    () => chunks.filter((c) => c.kind !== 'equal'),
    [chunks]
  );

  const unresolvedCount = useMemo(
    () => chunks.filter((c) => c.kind !== 'equal' && !c.resolved).length,
    [chunks]
  );

  const nonConflictPendingCount = useMemo(
    () => chunks.filter((c) => (c.kind === 'yours' || c.kind === 'theirs') && !c.resolved).length,
    [chunks]
  );

  useEffect(() => {
    if (unresolvedCount > 0) {
      setDismissedDoneBanner(false);
    }
  }, [unresolvedCount]);

  const jumpToConflict = useCallback(
    (direction: 1 | -1, anchorId?: string | null) => {
      const targetId = findNextConflictChunkId(chunks, anchorId ?? activeChunkId, direction);
      if (!targetId) {
        return;
      }
      setActiveChunkId(targetId);
      const el = chunkElMapRef.current.get(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const textarea = el.querySelector<HTMLTextAreaElement>('.ig-merge-result-editor');
        textarea?.focus({ preventScroll: true });
      }
    },
    [chunks, activeChunkId]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F7') {
        e.preventDefault();
        jumpToConflict(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [jumpToConflict]);

  const handleSideAction = (
    chunkId: string,
    side: 'left' | 'right',
    mode: 'apply' | 'ignore',
    insertPos: MergeInsertPosition = 'below'
  ) => {
    setChunks((prev) =>
      prev.map((c) => {
        if (c.id !== chunkId) {
          return c;
        }
        const next = applySideToChunk(c, side, mode, insertPos);
        if (next.resolved) {
          setLastResolvedChunkId(chunkId);
        }
        return next;
      })
    );
    setActiveChunkId(chunkId);
    setHoveredTarget((cur) => (cur?.chunkId === chunkId ? null : cur));
  };

  const applyAllNonConflicting = () => {
    setChunks((prev) =>
      prev.map((c) => {
        if (c.resolved) {
          return c;
        }
        if (c.kind === 'yours') {
          return applySideToChunk(c, 'left', 'apply');
        }
        if (c.kind === 'theirs') {
          return applySideToChunk(c, 'right', 'apply');
        }
        return c;
      })
    );
  };

  const handleManualEdit = (chunkId: string, text: string) => {
    setChunks((prev) =>
      prev.map((c) => (c.id === chunkId ? reconcileManualEdit(c, text) : c))
    );
  };

  const syncCaretInsertHint = (chunkId: string, textarea: HTMLTextAreaElement) => {
    const pos = textarea.selectionStart ?? 0;
    const text = textarea.value;
    if (!text) {
      return;
    }
    const linesBefore = text.slice(0, pos).split('\n').length - 1;
    const totalLines = text.split('\n').length;
    const nextHint: 'above' | 'below' =
      totalLines <= 1
        ? pos <= Math.floor(text.length / 2)
          ? 'above'
          : 'below'
        : linesBefore < totalLines / 2
          ? 'above'
          : 'below';
    setInsertHints((prev) => (prev[chunkId] === nextHint ? prev : { ...prev, [chunkId]: nextHint }));
  };

  const handleGutterPointerMove = (
    chunk: InteractiveMergeChunk,
    side: 'left' | 'right',
    e: React.MouseEvent<HTMLElement>
  ) => {
    if (!canInsertRelativeForSide(chunk, side)) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const nextHint: 'above' | 'below' = e.clientY < midY ? 'above' : 'below';
    setInsertHints((prev) =>
      prev[chunk.id] === nextHint ? prev : { ...prev, [chunk.id]: nextHint }
    );
    setHoveredTarget({ chunkId: chunk.id, pos: nextHint });
  };

  const startDividerDrag = useCallback(
    (e: React.MouseEvent, divider: 'left' | 'right') => {
      if ((e.target as HTMLElement).closest('.ig-merge-arrow-btn')) {
        return;
      }
      e.preventDefault();
      const bodyEl = bodyRef.current;
      if (!bodyEl) {
        return;
      }
      const usableWidth = bodyEl.clientWidth - GUTTER_TOTAL_WIDTH;
      if (usableWidth < 180) {
        return;
      }
      const startX = e.clientX;
      const startRatios: [number, number, number] = [...ratios];

      setDraggingDivider(divider);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: MouseEvent) => {
        setRatios(computeThreePaneRatios(startRatios, divider, ev.clientX - startX, usableWidth));
      };
      const onUp = () => {
        setDraggingDivider(null);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [ratios]
  );

  const resetRatios = () => setRatios([...DEFAULT_MERGE_RATIOS]);

  const buildFinalContent = (): string => {
    const allLines: string[] = [];
    for (const c of chunks) {
      allLines.push(...c.resultLines);
    }
    return `${allLines.join('\n')}\n`;
  };

  if (!payload) {
    return (
      <div className="ig-merge-root">
        <div className="ig-empty-state">正在加载三栏合并编辑器...</div>
      </div>
    );
  }

  const gridVars = {
    '--ig-merge-left': `${ratios[0]}fr`,
    '--ig-merge-center': `${ratios[1]}fr`,
    '--ig-merge-right': `${ratios[2]}fr`,
  } as React.CSSProperties;

  return (
    <div
      className={`ig-merge-root${draggingDivider ? ` dragging-${draggingDivider}` : ''}`}
      style={gridVars}
    >
      {/* Top IDEA Merge Toolbar */}
      <div className="ig-merge-toolbar">
        <strong style={{ fontSize: 12 }}>{payload.path}</strong>

        {payload.conflictedFiles.length > 1 && (
          <select
            className="ig-select"
            value={payload.activeFileIndex}
            onChange={(e) => onSelectFile(Number(e.target.value))}
          >
            {payload.conflictedFiles.map((f, idx) => (
              <option key={f} value={idx}>
                {idx + 1}/{payload.conflictedFiles.length}: {f}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          className="ig-icon-btn"
          disabled={interactiveChunks.length === 0}
          title={unresolvedCount > 0 ? '上一处未解决冲突 (Shift+F7)' : '上一处变更 (Shift+F7)'}
          onClick={() => jumpToConflict(-1)}
        >
          <IconArrowUp size={13} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={interactiveChunks.length === 0}
          title={unresolvedCount > 0 ? '下一处未解决冲突 (F7)' : '下一处变更 (F7)'}
          onClick={() => jumpToConflict(1)}
        >
          <IconArrowDown size={13} />
        </button>

        <button
          type="button"
          className="ig-btn ig-btn-secondary"
          disabled={nonConflictPendingCount === 0}
          onClick={applyAllNonConflicting}
        >
          应用所有无冲突更改 ({nonConflictPendingCount})
        </button>

        <button
          type="button"
          className="ig-btn ig-btn-secondary"
          onClick={() => onAcceptSide('yours')}
        >
          全部接受本地 (Yours)
        </button>

        <button
          type="button"
          className="ig-btn ig-btn-secondary"
          onClick={() => onAcceptSide('theirs')}
        >
          全部接受传入 (Theirs)
        </button>

        <div style={{ flex: 1 }} />

        {unresolvedCount > 0 ? (
          <button
            type="button"
            className="ig-btn ig-btn-secondary ig-merge-next-btn"
            title="跳转到下一处未解决冲突 (F7)"
            onClick={() => jumpToConflict(1)}
          >
            <span>下一个冲突 (剩余 {unresolvedCount} 处)</span>
            <IconArrowDown size={12} />
          </button>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--ig-status-added)', fontWeight: 500 }}>
            全部更改已解决
          </span>
        )}

        <button
          type="button"
          className="ig-icon-btn"
          title="在 VS Code Merge Editor 中打开"
          onClick={onOpenVscodeMergeEditor}
        >
          <IconExternal />
        </button>
      </div>

      {/* Three-Pane Headers with Draggable Dividers */}
      <div className="ig-merge-headers">
        <div className="ig-merge-header-cell">{payload.yoursLabel}</div>
        <div
          className="ig-merge-header-divider left"
          title="拖动调整左/中栏宽度（双击恢复默认）"
          onMouseDown={(e) => startDividerDrag(e, 'left')}
          onDoubleClick={resetRatios}
        />
        <div className="ig-merge-header-cell">{payload.baseLabel}</div>
        <div
          className="ig-merge-header-divider right"
          title="拖动调整中/右栏宽度（双击恢复默认）"
          onMouseDown={(e) => startDividerDrag(e, 'right')}
          onDoubleClick={resetRatios}
        />
        <div className="ig-merge-header-cell">{payload.theirsLabel}</div>
      </div>

      {/* Three-Pane Chunks */}
      <div ref={bodyRef} className="ig-merge-body">
        {chunks.map((chunk) => {
          const isInteractive = chunk.kind !== 'equal';
          const isConflict = chunk.kind === 'conflict';
          const showLeftActions = isInteractive && (chunk.kind === 'yours' || isConflict) && !chunk.leftResolved;
          const showRightActions = isInteractive && (chunk.kind === 'theirs' || isConflict) && !chunk.rightResolved;

          const leftRelative = showLeftActions && canInsertRelativeForSide(chunk, 'left');
          const rightRelative = showRightActions && canInsertRelativeForSide(chunk, 'right');
          const hint = insertHints[chunk.id] ?? 'below';
          const leftDir: MergeInsertPosition = leftRelative ? hint : 'replace';
          const rightDir: MergeInsertPosition = rightRelative ? hint : 'replace';

          const leftTooltip =
            leftDir === 'above'
              ? '在上方插入本地更改 (Yours)'
              : leftDir === 'below'
                ? '在下方追加本地更改 (Yours)'
                : '接受本地更改 (Yours)';
          const rightTooltip =
            rightDir === 'above'
              ? '在上方插入传入更改 (Theirs)'
              : rightDir === 'below'
                ? '在下方追加传入更改 (Theirs)'
                : '接受传入更改 (Theirs)';

          const leftPaneCls = !isInteractive
            ? ''
            : chunk.leftResolved
              ? 'side-resolved'
              : isConflict
                ? 'conflict-bg'
                : chunk.kind === 'yours'
                  ? 'yours-changed'
                  : '';
          const rightPaneCls = !isInteractive
            ? ''
            : chunk.rightResolved
              ? 'side-resolved'
              : isConflict
                ? 'conflict-bg'
                : chunk.kind === 'theirs'
                  ? 'theirs-changed'
                  : '';
          const centerPaneCls = !isInteractive
            ? ''
            : chunk.resolved
              ? 'resolved-bg'
              : isConflict
                ? 'conflict-bg'
                : '';

          const insertLineCls =
            hoveredTarget?.chunkId === chunk.id
              ? hoveredTarget.pos === 'above'
                ? ' insert-preview-above'
                : ' insert-preview-below'
              : '';

          return (
            <div
              key={chunk.id}
              ref={(el) => {
                if (el) {
                  chunkElMapRef.current.set(chunk.id, el);
                } else {
                  chunkElMapRef.current.delete(chunk.id);
                }
              }}
              className={`ig-merge-chunk${isConflict ? ' conflict' : ''}${chunk.resolved ? ' resolved' : ''}${activeChunkId === chunk.id ? ' active-conflict' : ''}`}
            >
              {/* Left Pane: Yours */}
              <div className={`ig-merge-pane ${leftPaneCls}`}>
                {chunk.yoursLines.length > 0 ? (
                  chunk.yoursLines.map((line, i) => (
                    <div key={i} className="ig-merge-code-line">
                      <div className="ig-diff-lno">{chunk.yoursStartLine + i}</div>
                      <div className="ig-diff-code">{renderCode(line, payload.language)}</div>
                    </div>
                  ))
                ) : (
                  <div className="ig-merge-code-line" style={{ opacity: 0.45 }}>
                    <div className="ig-diff-lno">-</div>
                    <div className="ig-diff-code">(空)</div>
                  </div>
                )}
              </div>

              {/* Left Action Gutter (draggable splitter + sticky dynamic arrows) */}
              <div
                className="ig-merge-gutter left"
                onMouseDown={(e) => startDividerDrag(e, 'left')}
                onDoubleClick={resetRatios}
                onMouseMove={(e) => showLeftActions && handleGutterPointerMove(chunk, 'left', e)}
                onMouseLeave={() =>
                  setHoveredTarget((cur) => (cur?.chunkId === chunk.id ? null : cur))
                }
              >
                {showLeftActions && (
                  <div className="ig-merge-gutter-sticky">
                    <button
                      type="button"
                      className="ig-merge-arrow-btn"
                      data-side="left"
                      data-dir={leftDir}
                      data-tooltip={leftTooltip}
                      aria-label={leftTooltip}
                      onMouseMove={(e) => {
                        e.stopPropagation();
                        handleGutterPointerMove(chunk, 'left', e);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSideAction(chunk.id, 'left', 'apply', leftDir);
                      }}
                    >
                      <MergeArrowGlyph side="left" direction={leftDir} />
                    </button>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn ignore"
                      title="忽略本地更改 (Yours)"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSideAction(chunk.id, 'left', 'ignore');
                      }}
                    >
                      &times;
                    </button>
                  </div>
                )}
              </div>

              {/* Center Pane: Editable Result */}
              <div className={`ig-merge-pane ${centerPaneCls}${insertLineCls}`}>
                {isInteractive ? (
                  <>
                    <textarea
                      className="ig-merge-result-editor"
                      rows={Math.max(1, chunk.resultLines.length, chunk.yoursLines.length, chunk.theirsLines.length)}
                      value={chunk.resultLines.join('\n')}
                      onFocus={() => setActiveChunkId(chunk.id)}
                      onChange={(e) => {
                        handleManualEdit(chunk.id, e.target.value);
                        syncCaretInsertHint(chunk.id, e.currentTarget);
                      }}
                      onKeyUp={(e) => syncCaretInsertHint(chunk.id, e.currentTarget)}
                      onClick={(e) => syncCaretInsertHint(chunk.id, e.currentTarget)}
                      spellCheck={false}
                    />
                    {chunk.resolved && lastResolvedChunkId === chunk.id && unresolvedCount > 0 && (
                      <div className="ig-merge-inline-next">
                        <button
                          type="button"
                          className="ig-merge-next-pill"
                          title="跳转到下一处未解决冲突 (F7)"
                          onClick={() => jumpToConflict(1, chunk.id)}
                        >
                          <span>已解决 · 跳到下一个冲突</span>
                          <IconArrowDown size={11} />
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  chunk.resultLines.map((line, i) => (
                    <div key={i} className="ig-merge-code-line">
                      <div className="ig-diff-code">{renderCode(line, payload.language)}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Right Action Gutter (draggable splitter + sticky dynamic arrows) */}
              <div
                className="ig-merge-gutter right"
                onMouseDown={(e) => startDividerDrag(e, 'right')}
                onDoubleClick={resetRatios}
                onMouseMove={(e) => showRightActions && handleGutterPointerMove(chunk, 'right', e)}
                onMouseLeave={() =>
                  setHoveredTarget((cur) => (cur?.chunkId === chunk.id ? null : cur))
                }
              >
                {showRightActions && (
                  <div className="ig-merge-gutter-sticky">
                    <button
                      type="button"
                      className="ig-merge-arrow-btn"
                      data-side="right"
                      data-dir={rightDir}
                      data-tooltip={rightTooltip}
                      aria-label={rightTooltip}
                      onMouseMove={(e) => {
                        e.stopPropagation();
                        handleGutterPointerMove(chunk, 'right', e);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSideAction(chunk.id, 'right', 'apply', rightDir);
                      }}
                    >
                      <MergeArrowGlyph side="right" direction={rightDir} />
                    </button>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn ignore"
                      title="忽略传入更改 (Theirs)"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSideAction(chunk.id, 'right', 'ignore');
                      }}
                    >
                      &times;
                    </button>
                  </div>
                )}
              </div>

              {/* Right Pane: Theirs */}
              <div className={`ig-merge-pane ${rightPaneCls}`}>
                {chunk.theirsLines.length > 0 ? (
                  chunk.theirsLines.map((line, i) => (
                    <div key={i} className="ig-merge-code-line">
                      <div className="ig-diff-lno">{chunk.theirsStartLine + i}</div>
                      <div className="ig-diff-code">{renderCode(line, payload.language)}</div>
                    </div>
                  ))
                ) : (
                  <div className="ig-merge-code-line" style={{ opacity: 0.45 }}>
                    <div className="ig-diff-lno">-</div>
                    <div className="ig-diff-code">(空)</div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* IDEA Bottom All-Resolved Prompt Banner */}
      {interactiveChunks.length > 0 && unresolvedCount === 0 && !dismissedDoneBanner && (() => {
        const remainingOtherFiles = payload.conflictedFiles.filter((_, idx) => idx !== payload.activeFileIndex);
        const nextFile = remainingOtherFiles[0];
        const nextFileName = nextFile ? nextFile.split('/').pop() || nextFile : '';
        return (
          <div className="ig-merge-complete-banner">
            <span className="ig-merge-complete-icon">✓</span>
            <div className="ig-merge-complete-text">
              {remainingOtherFiles.length > 0 ? (
                <>
                  <strong>当前文件的所有冲突已解决。</strong>
                  <span>
                    还有 {remainingOtherFiles.length} 个冲突文件待处理（下一个：{nextFileName}）
                  </span>
                </>
              ) : (
                <>
                  <strong>所有更改均已处理完毕。</strong>
                  <span>保存更改并标记此文件为已解决，随后即可继续合并或变基。</span>
                </>
              )}
            </div>
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => onSaveAndMarkResolved(buildFinalContent(), true)}
            >
              {remainingOtherFiles.length > 0
                ? `保存并进入下一个文件 (${nextFileName}) →`
                : '保存更改并完成合并 (git add)'}
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              title="暂时关闭提示"
              onClick={() => setDismissedDoneBanner(true)}
            >
              <IconClose size={12} />
            </button>
          </div>
        );
      })()}

      {/* Footer Apply Actions */}
      <div className="ig-merge-footer">
        <span style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
          提示：点击箭头采纳（上下移动可切换插入上方 / 追加下方）；删除中间已应用内容将重新显示箭头；拖动分割栏调整栏宽
        </span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {unresolvedCount > 0 && (
            <button
              type="button"
              className="ig-btn ig-btn-secondary"
              title="跳转到下一处未解决冲突 (F7)"
              onClick={() => jumpToConflict(1)}
            >
              <span>下一个冲突 ({unresolvedCount})</span>
              <IconArrowDown size={12} />
            </button>
          )}
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => onSaveAndMarkResolved(buildFinalContent(), true)}
          >
            {unresolvedCount === 0 && payload.conflictedFiles.length > 1
              ? `应用并跳到下一个冲突文件 (剩余 ${payload.conflictedFiles.length - 1} 个)`
              : '应用并标记已解决 (git add)'}
          </button>
        </div>
      </div>
    </div>
  );
};

function renderCode(line: string, language: string): React.ReactNode {
  if (!line) {
    return '\u00A0';
  }
  return tokenizeSyntaxLine(line, language).map((tok, i) =>
    tok.className ? (
      <span key={i} className={tok.className}>
        {tok.text}
      </span>
    ) : (
      <React.Fragment key={i}>{tok.text}</React.Fragment>
    )
  );
}
