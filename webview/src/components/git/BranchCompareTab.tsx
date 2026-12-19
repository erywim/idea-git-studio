import React, { useEffect, useState } from 'react';
import type {
  BranchComparePayload,
  ChangedFile,
  DiffFilePayload,
  DiffLayoutMode,
  DiffWhitespaceMode,
} from '@protocol/messages';
import { FileTree } from '../common/FileTree';
import { SplitPane } from '../common/SplitPane';
import { IdeaDiffView } from '../diff/IdeaDiffView';

interface BranchCompareTabProps {
  compare: BranchComparePayload | null;
  diff: DiffFilePayload | null;
  diffLayout: DiffLayoutMode;
  groupFilesByDirectory: boolean;
  onChangeDiffLayout: (layout: DiffLayoutMode) => void;
  onLoadFileDiff: (file: ChangedFile, whitespace: DiffWhitespaceMode) => void;
  onOpenStandaloneDiff: (file: ChangedFile, index: number) => void;
  onJumpToCommit: (hash: string) => void;
}

export const BranchCompareTab: React.FC<BranchCompareTabProps> = ({
  compare,
  diff,
  diffLayout,
  groupFilesByDirectory,
  onChangeDiffLayout,
  onLoadFileDiff,
  onOpenStandaloneDiff,
  onJumpToCommit,
}) => {
  const [subTab, setSubTab] = useState<'files' | 'commits'>('files');
  const [selectedFile, setSelectedFile] = useState<ChangedFile | null>(null);
  const [whitespace, setWhitespace] = useState<DiffWhitespaceMode>('none');

  useEffect(() => {
    if (compare && compare.files.length > 0) {
      setSelectedFile(compare.files[0]);
      onLoadFileDiff(compare.files[0], whitespace);
    }
  }, [compare?.baseBranch, compare?.targetBranch, compare?.files.length]);

  if (!compare) {
    return <div className="ig-empty-state">正在计算分支差异...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="ig-details-toolbar" style={{ gap: 8 }}>
        <span style={{ fontWeight: 600 }}>
          {compare.baseBranch} ↔ {compare.targetBranch}
        </span>
        <button
          type="button"
          className={`ig-filter-chip${subTab === 'files' ? ' active' : ''}`}
          onClick={() => setSubTab('files')}
        >
          文件差异 ({compare.files.length})
        </button>
        <button
          type="button"
          className={`ig-filter-chip${subTab === 'commits' ? ' active' : ''}`}
          onClick={() => setSubTab('commits')}
        >
          提交差异 (+{compare.commitsOnlyInTarget.length} / -{compare.commitsOnlyInBase.length})
        </button>
      </div>

      {subTab === 'files' ? (
        <SplitPane
          direction="horizontal"
          initialSize={300}
          minFirst={180}
          minSecond={280}
          first={
            <FileTree
              files={compare.files}
              groupByDirectory={groupFilesByDirectory}
              selectedPath={selectedFile?.path}
              onSelectFile={(file) => {
                setSelectedFile(file);
                onLoadFileDiff(file, whitespace);
              }}
              onDoubleClickFile={onOpenStandaloneDiff}
              emptyText="两个分支的文件内容完全一致"
            />
          }
          second={
            <IdeaDiffView
              diff={diff}
              layout={diffLayout}
              compact
              onChangeLayout={onChangeDiffLayout}
              onChangeWhitespace={(next) => {
                setWhitespace(next);
                if (selectedFile) {
                  onLoadFileDiff(selectedFile, next);
                }
              }}
            />
          }
        />
      ) : (
        <SplitPane
          direction="horizontal"
          initialSize={420}
          minFirst={200}
          minSecond={200}
          first={
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="ig-details-toolbar" style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
                仅在 {compare.targetBranch} 中的提交 ({compare.commitsOnlyInTarget.length})
              </div>
              <div style={{ flex: 1, overflow: 'auto' }}>
                {compare.commitsOnlyInTarget.length === 0 ? (
                  <div className="ig-empty-state">无独有提交</div>
                ) : (
                  compare.commitsOnlyInTarget.map((c) => (
                    <div
                      key={c.hash}
                      className="ig-commit-row"
                      style={{ paddingLeft: 10 }}
                      onClick={() => onJumpToCommit(c.hash)}
                    >
                      <span className="ig-commit-hash" style={{ width: 64, paddingLeft: 0 }}>
                        {c.shortHash}
                      </span>
                      <span className="ig-commit-subject">{c.subject}</span>
                      <span className="ig-commit-date" style={{ width: 84 }}>
                        {c.dateFormatted}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          }
          second={
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="ig-details-toolbar" style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
                仅在 {compare.baseBranch} 中的提交 ({compare.commitsOnlyInBase.length})
              </div>
              <div style={{ flex: 1, overflow: 'auto' }}>
                {compare.commitsOnlyInBase.length === 0 ? (
                  <div className="ig-empty-state">无独有提交</div>
                ) : (
                  compare.commitsOnlyInBase.map((c) => (
                    <div
                      key={c.hash}
                      className="ig-commit-row"
                      style={{ paddingLeft: 10 }}
                      onClick={() => onJumpToCommit(c.hash)}
                    >
                      <span className="ig-commit-hash" style={{ width: 64, paddingLeft: 0 }}>
                        {c.shortHash}
                      </span>
                      <span className="ig-commit-subject">{c.subject}</span>
                      <span className="ig-commit-date" style={{ width: 84 }}>
                        {c.dateFormatted}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          }
        />
      )}
    </div>
  );
};
