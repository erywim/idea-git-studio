import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangedFile, CommitDetails, ContainedBranchInfo, UiPreferences } from '@protocol/messages';
import { selectVisibleContainedBranches } from '@protocol/logFilter';
import type { ContextMenuEntry } from '../common/ContextMenu';
import { FileTree } from '../common/FileTree';
import { Popover } from '../common/Popover';
import { SplitPane } from '../common/SplitPane';
import {
  IconCollapseAll,
  IconCopy,
  IconDiff,
  IconExpandAll,
  IconEye,
  IconRefTag,
  IconRevert,
} from '../icons/IdeaIcons';

interface CommitDetailsPaneProps {
  details: CommitDetails | null;
  selectedFile: ChangedFile | null;
  preferences: UiPreferences;
  onSelectFile: (file: ChangedFile, index: number) => void;
  onOpenDiff: (file: ChangedFile, index: number, preserveFocus?: boolean) => void;
  onOpenNativeDiff: (file: ChangedFile) => void;
  onOpenFile: (path: string) => void;
  onOpenRepoVersion: (hash: string, path: string) => void;
  onShowFileHistory: (path: string) => void;
  onShowFileHistoryUpTo?: (hash: string, path: string) => void;
  onToggleBlame: (path: string) => void;
  onRevertFileChanges: (hash: string, path: string) => void;
  onCherryPickFileChanges: (hash: string, path: string) => void;
  onJumpToCommit: (hash: string) => void;
  onCopyText: (text: string, label?: string) => void;
  onUpdatePreferences: (patch: Partial<UiPreferences>) => void;
  onOpenContextMenu: (x: number, y: number, items: ContextMenuEntry[]) => void;
}

const AVATAR_COLORS = ['#3574F0', '#57965C', '#E0861F', '#A571E6', '#3AA8B0', '#D1675A'];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

const URL_SPLIT_RE = /(https?:\/\/[^\s<>()[\]"']+)/g;

function renderTextWithLinks(text: string): React.ReactNode {
  const parts = text.split(URL_SPLIT_RE);
  if (parts.length === 1) {
    return text;
  }
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noreferrer"
          style={{ color: 'var(--ig-link)', textDecoration: 'underline' }}
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const CommitDetailsPane: React.FC<CommitDetailsPaneProps> = ({
  details,
  selectedFile,
  preferences,
  onSelectFile,
  onOpenDiff,
  onOpenNativeDiff,
  onOpenFile,
  onOpenRepoVersion,
  onShowFileHistory,
  onShowFileHistoryUpTo,
  onToggleBlame,
  onRevertFileChanges,
  onCherryPickFileChanges,
  onJumpToCommit,
  onCopyText,
  onUpdatePreferences,
  onOpenContextMenu,
}) => {
  const [expandSig, setExpandSig] = useState(0);
  const [collapseSig, setCollapseSig] = useState(0);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [branchesExpanded, setBranchesExpanded] = useState(false);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const viewBtnRef = useRef<HTMLButtonElement>(null);

  const primaryHash = details?.commit.hash ?? '';

  useEffect(() => {
    setBranchesExpanded(false);
    setTagsExpanded(false);
  }, [primaryHash]);

  const branchRefs = useMemo<ContainedBranchInfo[]>(() => {
    if (!details) {
      return [];
    }
    if (details.containedInBranchRefs && details.containedInBranchRefs.length > 0) {
      return details.containedInBranchRefs;
    }
    return details.containedInBranches.map((name) => ({
      name,
      fullName: `refs/heads/${name}`,
      type: 'local',
    }));
  }, [details]);

  const { visible: visibleBranches, hiddenCount: hiddenBranchCount } = useMemo(
    () => selectVisibleContainedBranches(branchRefs, branchesExpanded, 12),
    [branchRefs, branchesExpanded]
  );
  const localBranchCount = useMemo(
    () => branchRefs.filter((b) => b.type === 'local').length,
    [branchRefs]
  );
  const remoteBranchCount = branchRefs.length - localBranchCount;

  const openFileMenu = (e: React.MouseEvent, file: ChangedFile, index: number) => {
    onOpenContextMenu(e.clientX, e.clientY, [
      { id: 'diff', label: '显示差异 (IDEA Diff)', shortcut: '⌘D', onClick: () => onOpenDiff(file, index) },
      { id: 'nativeDiff', label: '在 VS Code 原生 Diff 中打开', onClick: () => onOpenNativeDiff(file) },
      { type: 'separator' },
      { id: 'edit', label: '编辑源文件', onClick: () => onOpenFile(file.path) },
      {
        id: 'repoVer',
        label: '打开仓库版本 (此提交)',
        disabled: file.status === 'D',
        onClick: () => onOpenRepoVersion(primaryHash, file.path),
      },
      { id: 'history', label: '显示文件历史', onClick: () => onShowFileHistory(file.path) },
      ...(onShowFileHistoryUpTo && primaryHash
        ? [
            {
              id: 'historyUpTo',
              label: '截至此提交的文件历史 (History Up to Here)',
              onClick: () => onShowFileHistoryUpTo(primaryHash, file.path),
            },
          ]
        : []),
      { id: 'blame', label: '使用 Git Blame 注解', onClick: () => onToggleBlame(file.path) },
      { type: 'separator' },
      {
        id: 'revertFile',
        label: '还原所选更改 (到工作区)',
        onClick: () => onRevertFileChanges(primaryHash, file.path),
      },
      {
        id: 'cpFile',
        label: '优选所选更改 (到工作区)',
        onClick: () => onCherryPickFileChanges(primaryHash, file.path),
      },
      { type: 'separator' },
      { id: 'copyPath', label: '复制相对路径', onClick: () => onCopyText(file.path, '文件路径') },
      {
        id: 'copyName',
        label: '复制文件名',
        onClick: () => onCopyText(file.path.split('/').pop() || file.path, '文件名'),
      },
    ]);
  };

  const filesPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* IDEA Changed Files Toolbar (matches IDEA 2025.3 screenshot!) */}
      <div className="ig-details-toolbar">
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!selectedFile}
          title="显示差异 (双击文件)"
          onClick={() => {
            if (selectedFile && details) {
              const idx = details.files.findIndex((f) => f.path === selectedFile.path);
              onOpenDiff(selectedFile, Math.max(0, idx));
            }
          }}
        >
          <IconDiff />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!selectedFile || !primaryHash}
          title="还原所选更改"
          onClick={() => selectedFile && primaryHash && onRevertFileChanges(primaryHash, selectedFile.path)}
        >
          <IconRevert />
        </button>
        <button
          ref={viewBtnRef}
          type="button"
          className={`ig-icon-btn${preferences.showDiffPreview ? ' active' : ''}`}
          title="视图选项"
          onClick={() => setViewMenuOpen((v) => !v)}
        >
          <IconEye />
        </button>

        {details && (
          <span style={{ fontSize: 11, color: 'var(--ig-fg-muted)', marginLeft: 4 }}>
            {details.multiCommitHashes
              ? `${details.multiCommitHashes.length} 个提交 · `
              : ''}
            {details.files.length} 个文件
            {(details.totalAdditions > 0 || details.totalDeletions > 0) && (
              <>
                {' '}
                <span className="ig-stat-add">+{details.totalAdditions}</span>{' '}
                <span className="ig-stat-del">-{details.totalDeletions}</span>
              </>
            )}
          </span>
        )}

        <div style={{ flex: 1 }} />

        <button
          type="button"
          className="ig-icon-btn"
          disabled={!details || details.files.length === 0}
          title="全部展开"
          onClick={() => setExpandSig((n) => n + 1)}
        >
          <IconExpandAll />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          disabled={!details || details.files.length === 0}
          title="全部收起"
          onClick={() => setCollapseSig((n) => n + 1)}
        >
          <IconCollapseAll />
        </button>

        <Popover
          anchorEl={viewBtnRef.current}
          open={viewMenuOpen}
          onClose={() => setViewMenuOpen(false)}
        >
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => onUpdatePreferences({ groupFilesByDirectory: !preferences.groupFilesByDirectory })}
          >
            <span>{preferences.groupFilesByDirectory ? '✓' : ' '}</span>
            <span>按目录分组</span>
          </button>
          <button
            type="button"
            className="ig-popover-item"
            onClick={() =>
              onUpdatePreferences({ compactMiddlePackages: !preferences.compactMiddlePackages })
            }
          >
            <span>{preferences.compactMiddlePackages ? '✓' : ' '}</span>
            <span>压缩空中间目录</span>
          </button>
          <div className="ig-ctx-sep" />
          <button
            type="button"
            className="ig-popover-item"
            onClick={() => onUpdatePreferences({ showDiffPreview: !preferences.showDiffPreview })}
          >
            <span>{preferences.showDiffPreview ? '✓' : ' '}</span>
            <span>显示右侧差异预览</span>
          </button>
        </Popover>
      </div>

      {!details ? (
        <div className="ig-empty-state">选择要查看更改的提交</div>
      ) : (
        <FileTree
          key={details.multiCommitHashes ? details.multiCommitHashes.join(',') : primaryHash}
          files={details.files}
          groupByDirectory={preferences.groupFilesByDirectory}
          compactMiddlePackages={preferences.compactMiddlePackages}
          selectedPath={selectedFile?.path}
          onSelectFile={onSelectFile}
          onClickFile={(file, idx) => {
            if (!preferences.showDiffPreview) {
              onOpenDiff(file, idx, true);
            }
          }}
          onDoubleClickFile={(file, idx) => onOpenDiff(file, idx, false)}
          onContextMenuFile={openFileMenu}
          emptyText="此提交没有文件更改"
          expandSignal={expandSig}
          collapseSignal={collapseSig}
        />
      )}
    </div>
  );

  const metaPanel = !details ? (
    <div className="ig-empty-state">提交详细信息</div>
  ) : (
    <div className="ig-commit-meta">
      <div className="ig-meta-subject">{renderTextWithLinks(details.commit.subject)}</div>
      {details.commit.body && <pre className="ig-meta-body">{renderTextWithLinks(details.commit.body)}</pre>}

      <div className="ig-meta-grid">
        <span>哈希</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="ig-meta-hash-btn"
            title="点击复制完整哈希"
            onClick={() => onCopyText(details.commit.hash, '提交哈希')}
          >
            <span>{details.commit.shortHash}</span>
            <IconCopy size={11} />
          </button>
          <span style={{ fontFamily: 'var(--ig-font-mono)', fontSize: 10.5, opacity: 0.7 }}>
            {details.commit.hash.slice(0, 16)}…
          </span>
        </div>

        <span>作者</span>
        <div className="ig-meta-author-row">
          <span className="ig-avatar" style={{ background: avatarColor(details.commit.authorName) }}>
            {(details.commit.authorName[0] || '?').toUpperCase()}
          </span>
          <span>
            {details.commit.authorName}
            {details.commit.authorEmail ? (
              <>
                {' <'}
                <a
                  href={`mailto:${details.commit.authorEmail}`}
                  style={{ color: 'var(--ig-link)', textDecoration: 'none' }}
                  title={`发送邮件给 ${details.commit.authorEmail}`}
                >
                  {details.commit.authorEmail}
                </a>
                {'>'}
              </>
            ) : null}
          </span>
        </div>

        <span>日期</span>
        <span style={{ color: 'var(--ig-fg)' }}>{details.dateFull}</span>

        {details.commit.committerName !== details.commit.authorName && (
          <>
            <span>提交者</span>
            <span style={{ color: 'var(--ig-fg)' }}>
              {details.commit.committerName} · {details.committerDateFull}
            </span>
          </>
        )}

        {details.commit.parents.length > 0 && (
          <>
            <span>父提交</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {details.commit.parents.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="ig-meta-hash-btn"
                  title={`跳转到父提交 ${p}`}
                  onClick={() => onJumpToCommit(p)}
                >
                  {p.slice(0, 7)}
                </button>
              ))}
            </div>
          </>
        )}

        {branchRefs.length > 0 && (
          <>
            <span>包含于</span>
            <div className="ig-meta-branches">
              {visibleBranches.map((br) => {
                const iconColor = br.isCurrent
                  ? 'var(--ig-ref-head)'
                  : br.type === 'remote'
                    ? 'var(--ig-ref-remote)'
                    : 'var(--ig-ref-local)';
                const tip =
                  br.type === 'remote'
                    ? `远程分支${br.remote ? ` (${br.remote})` : ''}: ${br.name}`
                    : br.isCurrent
                      ? `本地分支 (当前): ${br.name}`
                      : `本地分支: ${br.name}`;
                return (
                  <span
                    key={br.fullName}
                    className={`ig-ref-chip${br.isCurrent ? ' head' : ''}`}
                    title={tip}
                  >
                    <IconRefTag size={10} color={iconColor} />
                    <span className="ig-ref-chip-text">{br.name}</span>
                  </span>
                );
              })}
              {hiddenBranchCount > 0 && (
                <button
                  key="expand-branches"
                  type="button"
                  className="ig-ref-chip ig-ref-chip-toggle"
                  data-tooltip={
                    localBranchCount > 0 && remoteBranchCount > 0
                      ? `展开全部 ${branchRefs.length} 个分支（本地 ${localBranchCount} · 远程 ${remoteBranchCount}）`
                      : `展开全部 ${branchRefs.length} 个分支`
                  }
                  onClick={() => setBranchesExpanded(true)}
                >
                  +{hiddenBranchCount}
                </button>
              )}
              {branchesExpanded && branchRefs.length > 12 && (
                <button
                  key="collapse-branches"
                  type="button"
                  className="ig-ref-chip ig-ref-chip-toggle"
                  data-tooltip="收起分支列表"
                  onClick={() => setBranchesExpanded(false)}
                >
                  收起
                </button>
              )}
            </div>
          </>
        )}

        {details.containedInTags.length > 0 && (
          <>
            <span>标签</span>
            <div className="ig-meta-branches">
              {(tagsExpanded ? details.containedInTags : details.containedInTags.slice(0, 12)).map((tag) => (
                <span key={tag} className="ig-ref-chip" title={`标签: ${tag}`}>
                  <IconRefTag size={10} color="var(--ig-ref-tag)" />
                  <span className="ig-ref-chip-text">{tag}</span>
                </span>
              ))}
              {!tagsExpanded && details.containedInTags.length > 12 && (
                <button
                  key="expand-tags"
                  type="button"
                  className="ig-ref-chip ig-ref-chip-toggle"
                  data-tooltip={`展开全部 ${details.containedInTags.length} 个标签`}
                  onClick={() => setTagsExpanded(true)}
                >
                  +{details.containedInTags.length - 12}
                </button>
              )}
              {tagsExpanded && details.containedInTags.length > 12 && (
                <button
                  key="collapse-tags"
                  type="button"
                  className="ig-ref-chip ig-ref-chip-toggle"
                  data-tooltip="收起标签列表"
                  onClick={() => setTagsExpanded(false)}
                >
                  收起
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <SplitPane
      direction="vertical"
      initialSize={170}
      sizeSecond
      minFirst={90}
      minSecond={80}
      hideSecond={!preferences.showCommitDetails}
      first={filesPanel}
      second={metaPanel}
    />
  );
};
