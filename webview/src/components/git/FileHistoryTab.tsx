import React, { useEffect, useState } from 'react';
import type {
  DiffFilePayload,
  DiffLayoutMode,
  DiffWhitespaceMode,
  FileHistoryPayload,
  LogRow,
} from '@protocol/messages';
import { SplitPane } from '../common/SplitPane';
import { IdeaDiffView } from '../diff/IdeaDiffView';
import { IconDiff, IconFile, IconRefresh } from '../icons/IdeaIcons';

interface FileHistoryTabProps {
  history: FileHistoryPayload | null;
  diff: DiffFilePayload | null;
  diffLayout: DiffLayoutMode;
  onChangeDiffLayout: (layout: DiffLayoutMode) => void;
  onLoadDiff: (commit: LogRow, whitespace: DiffWhitespaceMode) => void;
  onOpenStandaloneDiff: (commit: LogRow) => void;
  onOpenFile: (path: string) => void;
  onOpenRepoVersion: (hash: string, path: string) => void;
  onRefresh: () => void;
}

export const FileHistoryTab: React.FC<FileHistoryTabProps> = ({
  history,
  diff,
  diffLayout,
  onChangeDiffLayout,
  onLoadDiff,
  onOpenStandaloneDiff,
  onOpenFile,
  onOpenRepoVersion,
  onRefresh,
}) => {
  const [selectedHash, setSelectedHash] = useState<string>('');
  const [whitespace, setWhitespace] = useState<DiffWhitespaceMode>('none');

  useEffect(() => {
    if (history && history.commits.length > 0) {
      const first = history.commits[0];
      setSelectedHash(first.hash);
      onLoadDiff(first, whitespace);
    }
  }, [history?.path, history?.commits.length]);

  const selectedCommit = history?.commits.find((c) => c.hash === selectedHash) ?? null;

  const listPane = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="ig-details-toolbar">
        <span style={{ fontSize: 12, fontWeight: 500, padding: '0 6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {history
            ? `${history.path}${history.startLine ? ` (第 ${history.startLine}-${history.endLine} 行)` : ''}`
            : '正在加载文件历史...'}
        </span>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!selectedCommit}
          title="独立标签页打开差异"
          onClick={() => selectedCommit && onOpenStandaloneDiff(selectedCommit)}
        >
          <IconDiff />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!history}
          title="打开当前文件"
          onClick={() => history && onOpenFile(history.path)}
        >
          <IconFile />
        </button>
        <button type="button" className="ig-icon-btn" title="刷新" onClick={onRefresh}>
          <IconRefresh />
        </button>
      </div>

      <div style={{ flex: 1, overflow: 'auto' }}>
        {!history || history.commits.length === 0 ? (
          <div className="ig-empty-state">暂无此文件的提交历史</div>
        ) : (
          history.commits.map((c) => {
            const isSel = c.hash === selectedHash;
            return (
              <div
                key={c.hash}
                className={`ig-commit-row${isSel ? ' selected' : ''}`}
                style={{ paddingLeft: 10 }}
                onClick={() => {
                  setSelectedHash(c.hash);
                  onLoadDiff(c, whitespace);
                }}
                onDoubleClick={() => onOpenStandaloneDiff(c)}
              >
                <span className="ig-commit-hash" style={{ width: 66, paddingLeft: 0 }}>
                  {c.shortHash}
                </span>
                <span className="ig-commit-subject" title={c.subject}>
                  {c.subject}
                </span>
                <span className="ig-commit-author" style={{ width: 96 }}>
                  {c.authorName}
                </span>
                <span className="ig-commit-date" style={{ width: 88 }} title={c.dateFull}>
                  {c.dateFormatted}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const diffPane = (
    <IdeaDiffView
      diff={diff}
      layout={diffLayout}
      compact
      onChangeLayout={onChangeDiffLayout}
      onChangeWhitespace={(next) => {
        setWhitespace(next);
        if (selectedCommit) {
          onLoadDiff(selectedCommit, next);
        }
      }}
      onOpenSource={(p) =>
        selectedCommit ? onOpenRepoVersion(selectedCommit.hash, p) : onOpenFile(p)
      }
    />
  );

  return (
    <SplitPane
      direction="horizontal"
      initialSize={440}
      minFirst={260}
      minSecond={280}
      first={listPane}
      second={diffPane}
    />
  );
};
