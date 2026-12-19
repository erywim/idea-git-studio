import React, { useEffect, useMemo, useState } from 'react';
import type { MergeChunk, MergeFilePayload } from '@protocol/messages';
import { tokenizeSyntaxLine } from '../../utils/syntaxHighlight';
import { IconExternal } from '../icons/IdeaIcons';

interface ThreePaneMergeViewProps {
  payload: MergeFilePayload | null;
  onSelectFile: (index: number) => void;
  onSaveAndMarkResolved: (content: string, nextAfter: boolean) => void;
  onAcceptSide: (side: 'yours' | 'theirs') => void;
  onOpenVscodeMergeEditor: () => void;
}

export const ThreePaneMergeView: React.FC<ThreePaneMergeViewProps> = ({
  payload,
  onSelectFile,
  onSaveAndMarkResolved,
  onAcceptSide,
  onOpenVscodeMergeEditor,
}) => {
  const [chunks, setChunks] = useState<MergeChunk[]>([]);

  useEffect(() => {
    setChunks(payload?.chunks ?? []);
  }, [payload]);

  const unresolvedCount = useMemo(
    () => chunks.filter((c) => c.kind !== 'equal' && !c.resolved).length,
    [chunks]
  );

  const nonConflictPendingCount = useMemo(
    () => chunks.filter((c) => (c.kind === 'yours' || c.kind === 'theirs') && !c.resolved).length,
    [chunks]
  );

  const applyChunkAction = (
    chunkId: string,
    mode: 'yours' | 'theirs' | 'append-yours' | 'append-theirs' | 'ignore'
  ) => {
    setChunks((prev) =>
      prev.map((c) => {
        if (c.id !== chunkId) {
          return c;
        }
        if (mode === 'yours') {
          return { ...c, resultLines: [...c.yoursLines], resolved: true, resolution: 'yours' };
        }
        if (mode === 'theirs') {
          return { ...c, resultLines: [...c.theirsLines], resolved: true, resolution: 'theirs' };
        }
        if (mode === 'append-yours') {
          return {
            ...c,
            resultLines: [...c.resultLines, ...c.yoursLines],
            resolved: true,
            resolution: 'both-ty',
          };
        }
        if (mode === 'append-theirs') {
          return {
            ...c,
            resultLines: [...c.resultLines, ...c.theirsLines],
            resolved: true,
            resolution: 'both-yt',
          };
        }
        return { ...c, resultLines: [...c.baseLines], resolved: true, resolution: 'ignored' };
      })
    );
  };

  const applyAllNonConflicting = () => {
    setChunks((prev) =>
      prev.map((c) => {
        if (c.resolved) {
          return c;
        }
        if (c.kind === 'yours') {
          return { ...c, resultLines: [...c.yoursLines], resolved: true, resolution: 'yours' };
        }
        if (c.kind === 'theirs') {
          return { ...c, resultLines: [...c.theirsLines], resolved: true, resolution: 'theirs' };
        }
        return c;
      })
    );
  };

  const updateManualResult = (chunkId: string, text: string) => {
    const lines = text === '' ? [] : text.split('\n');
    setChunks((prev) =>
      prev.map((c) =>
        c.id === chunkId ? { ...c, resultLines: lines, resolved: true, resolution: 'manual' } : c
      )
    );
  };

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

  return (
    <div className="ig-merge-root">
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

        <span style={{ fontSize: 12, color: unresolvedCount > 0 ? 'var(--ig-status-conflict)' : 'var(--ig-status-added)' }}>
          {unresolvedCount > 0 ? `剩余 ${unresolvedCount} 处未处理` : '全部更改已解决'}
        </span>

        <button
          type="button"
          className="ig-icon-btn"
          title="在 VS Code Merge Editor 中打开"
          onClick={onOpenVscodeMergeEditor}
        >
          <IconExternal />
        </button>
      </div>

      {/* Three-Pane Headers */}
      <div className="ig-merge-headers">
        <div className="ig-merge-header-cell">{payload.yoursLabel}</div>
        <div />
        <div className="ig-merge-header-cell">{payload.baseLabel}</div>
        <div />
        <div className="ig-merge-header-cell">{payload.theirsLabel}</div>
      </div>

      {/* Three-Pane Chunks */}
      <div className="ig-merge-body">
        {chunks.map((chunk) => {
          const isInteractive = chunk.kind !== 'equal';
          const isConflict = chunk.kind === 'conflict';
          const leftPaneCls = !isInteractive
            ? ''
            : isConflict && !chunk.resolved
              ? 'conflict-bg'
              : chunk.kind === 'yours' || isConflict
                ? 'yours-changed'
                : '';
          const rightPaneCls = !isInteractive
            ? ''
            : isConflict && !chunk.resolved
              ? 'conflict-bg'
              : chunk.kind === 'theirs' || isConflict
                ? 'theirs-changed'
                : '';
          const centerPaneCls = !isInteractive
            ? ''
            : chunk.resolved
              ? 'resolved-bg'
              : isConflict
                ? 'conflict-bg'
                : '';

          return (
            <div
              key={chunk.id}
              className={`ig-merge-chunk${isConflict ? ' conflict' : ''}${chunk.resolved ? ' resolved' : ''}`}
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

              {/* Left Action Gutter */}
              <div className="ig-merge-gutter">
                {isInteractive && (chunk.kind === 'yours' || isConflict) && (
                  <>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn"
                      title={chunk.resolved ? '追加本地更改 (Yours)' : '接受本地更改 (Yours)'}
                      onClick={() =>
                        applyChunkAction(chunk.id, chunk.resolved ? 'append-yours' : 'yours')
                      }
                    >
                      &raquo;
                    </button>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn ignore"
                      title="忽略此更改"
                      onClick={() => applyChunkAction(chunk.id, 'ignore')}
                    >
                      &times;
                    </button>
                  </>
                )}
              </div>

              {/* Center Pane: Editable Result */}
              <div className={`ig-merge-pane ${centerPaneCls}`}>
                {isInteractive ? (
                  <textarea
                    className="ig-merge-result-editor"
                    rows={Math.max(1, chunk.resultLines.length, chunk.yoursLines.length, chunk.theirsLines.length)}
                    value={chunk.resultLines.join('\n')}
                    onChange={(e) => updateManualResult(chunk.id, e.target.value)}
                    spellCheck={false}
                  />
                ) : (
                  chunk.resultLines.map((line, i) => (
                    <div key={i} className="ig-merge-code-line">
                      <div className="ig-diff-code">{renderCode(line, payload.language)}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Right Action Gutter */}
              <div className="ig-merge-gutter">
                {isInteractive && (chunk.kind === 'theirs' || isConflict) && (
                  <>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn"
                      title={chunk.resolved ? '追加传入更改 (Theirs)' : '接受传入更改 (Theirs)'}
                      onClick={() =>
                        applyChunkAction(chunk.id, chunk.resolved ? 'append-theirs' : 'theirs')
                      }
                    >
                      &laquo;
                    </button>
                    <button
                      type="button"
                      className="ig-merge-arrow-btn ignore"
                      title="忽略此更改"
                      onClick={() => applyChunkAction(chunk.id, 'ignore')}
                    >
                      &times;
                    </button>
                  </>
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

      {/* Footer Apply Actions */}
      <div className="ig-merge-footer">
        <span style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
          提示：点击 &raquo; / &laquo; 采纳单侧更改，或直接在中间结果栏自由编辑
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => onSaveAndMarkResolved(buildFinalContent(), true)}
          >
            应用并标记已解决 (git add)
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
