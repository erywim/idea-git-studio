import React, { useEffect, useState } from 'react';
import type { BranchInfo, ChangedFile, InteractiveRebaseEntry, PushPreviewPayload, RemoteInfo } from '@protocol/messages';
import { FileTree } from '../common/FileTree';
import { Modal } from '../common/Modal';
import { SplitPane } from '../common/SplitPane';
import { IconArrowDown, IconArrowUp, IconFolder, IconTrash } from '../icons/IdeaIcons';

/* ==================== Update Project (Pull / Rebase) Modal ==================== */

export const UpdateProjectModal: React.FC<{
  open: boolean;
  branchName: string;
  upstream?: string;
  defaultStrategy?: 'merge' | 'rebase';
  onClose: () => void;
  onConfirm: (rebase: boolean) => void;
}> = ({ open, branchName, upstream, defaultStrategy = 'merge', onClose, onConfirm }) => {
  const [strategy, setStrategy] = useState<'merge' | 'rebase'>(defaultStrategy);

  useEffect(() => {
    if (open) {
      setStrategy(defaultStrategy);
    }
  }, [open, defaultStrategy]);

  return (
    <Modal
      open={open}
      title={`更新项目 / 分支 (${branchName})`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => {
              onConfirm(strategy === 'rebase');
              onClose();
            }}
          >
            {strategy === 'rebase' ? '变基拉取 (Rebase)' : '拉取合并 (Merge)'}
          </button>
        </>
      }
    >
      <div style={{ marginBottom: 10, fontSize: 12, color: 'var(--ig-fg-muted)' }}>
        当前分支: <strong>{branchName}</strong>
        {upstream ? ` ← ${upstream}` : ''}
      </div>
      {(
        [
          [
            'merge',
            '拉取并合并 (Merge)',
            '将远程传入的更改合并到当前分支，自动临时储藏并恢复本地未提交更改 (git pull --no-rebase --autostash)。',
          ],
          [
            'rebase',
            '变基拉取 (Rebase)',
            '将当前分支的本地提交变基到远程传入更改之上，自动临时储藏并恢复本地未提交更改 (git pull --rebase --autostash)。',
          ],
        ] as const
      ).map(([val, label, desc]) => (
        <label
          key={val}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '7px 8px',
            borderRadius: 4,
            cursor: 'pointer',
            marginBottom: 4,
            background: strategy === val ? 'var(--ig-hover)' : 'transparent',
          }}
        >
          <input
            type="radio"
            name="updateStrategy"
            style={{ width: 14, height: 14, marginTop: 2 }}
            checked={strategy === val}
            onChange={() => setStrategy(val)}
          />
          <div>
            <div style={{ fontWeight: 600 }}>{label}</div>
            <div style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>{desc}</div>
          </div>
        </label>
      ))}
    </Modal>
  );
};

/* ==================== Reset Branch Modal ==================== */

export const ResetModal: React.FC<{
  open: boolean;
  targetHash: string;
  targetSubject: string;
  onClose: () => void;
  onConfirm: (mode: 'soft' | 'mixed' | 'hard' | 'keep') => void;
}> = ({ open, targetHash, targetSubject, onClose, onConfirm }) => {
  const [mode, setMode] = useState<'soft' | 'mixed' | 'hard' | 'keep'>('mixed');

  return (
    <Modal
      open={open}
      title={`将当前分支重置到 ${targetHash.slice(0, 7)}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className={mode === 'hard' ? 'ig-btn ig-btn-danger' : 'ig-btn ig-btn-primary'}
            onClick={() => {
              onConfirm(mode);
              onClose();
            }}
          >
            重置 ({mode.toUpperCase()})
          </button>
        </>
      }
    >
      <div style={{ marginBottom: 10, fontSize: 12, color: 'var(--ig-fg-muted)' }}>
        目标提交: <code>{targetHash.slice(0, 7)}</code> — {targetSubject}
      </div>
      {(
        [
          ['soft', 'Soft (软重置)', '文件不会更改，差异保留在暂存区 (Index) 中。'],
          ['mixed', 'Mixed (混合重置 · 默认)', '工作区文件不变，差异保留为未暂存更改。'],
          ['hard', 'Hard (硬重置 · 危险)', '永久丢弃所有未提交更改，工作区与暂存区完全回退到目标提交。'],
          ['keep', 'Keep (保留)', '保留本地未提交更改，如果与目标提交冲突则中止。'],
        ] as const
      ).map(([val, label, desc]) => (
        <label
          key={val}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '6px 8px',
            borderRadius: 4,
            cursor: 'pointer',
            marginBottom: 4,
            background: mode === val ? 'var(--ig-hover)' : 'transparent',
          }}
        >
          <input
            type="radio"
            name="resetMode"
            style={{ width: 14, height: 14, marginTop: 2 }}
            checked={mode === val}
            onChange={() => setMode(val)}
          />
          <div>
            <div style={{ fontWeight: 600, color: val === 'hard' ? 'var(--ig-status-conflict)' : undefined }}>
              {label}
            </div>
            <div style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>{desc}</div>
          </div>
        </label>
      ))}
    </Modal>
  );
};

/* ==================== Interactive Rebase Modal ==================== */

export const InteractiveRebaseModal: React.FC<{
  open: boolean;
  baseHash: string;
  initialEntries: InteractiveRebaseEntry[];
  onClose: () => void;
  onExecute: (entries: InteractiveRebaseEntry[]) => void;
}> = ({ open, baseHash, initialEntries, onClose, onExecute }) => {
  const [entries, setEntries] = useState<InteractiveRebaseEntry[]>(initialEntries);

  useEffect(() => {
    setEntries(initialEntries);
  }, [initialEntries]);

  const move = (idx: number, delta: number) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= entries.length) {
      return;
    }
    const copy = [...entries];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setEntries(copy);
  };

  return (
    <Modal
      open={open}
      title={`交互式变基 (Interactive Rebase from ${baseHash.slice(0, 7)})`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            disabled={entries.length === 0}
            onClick={() => {
              onExecute(entries);
              onClose();
            }}
          >
            开始变基
          </button>
        </>
      }
    >
      <div style={{ marginBottom: 8, fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>
        按从旧到新顺序执行；可调整提交顺序、改写提交消息 (reword)、合并 (squash/fixup) 或丢弃 (drop)。
      </div>
      <div className="ig-rebase-list">
        {entries.map((entry, idx) => (
          <div key={entry.hash} className={`ig-rebase-row${entry.action === 'drop' ? ' dropped' : ''}`}>
            <select
              className="ig-select"
              value={entry.action}
              onChange={(e) => {
                const action = e.target.value as InteractiveRebaseEntry['action'];
                setEntries((prev) =>
                  prev.map((it, i) =>
                    i === idx
                      ? { ...it, action, newMessage: action === 'reword' ? it.newMessage ?? it.subject : it.newMessage }
                      : it
                  )
                );
              }}
            >
              <option value="pick">pick</option>
              <option value="reword">reword</option>
              <option value="squash" disabled={idx === 0}>squash</option>
              <option value="fixup" disabled={idx === 0}>fixup</option>
              <option value="drop">drop</option>
            </select>

            <code style={{ fontSize: 11, color: 'var(--ig-fg-muted)', flexShrink: 0 }}>
              {entry.shortHash}
            </code>

            {entry.action === 'reword' || entry.action === 'squash' ? (
              <input
                className="ig-input"
                style={{ flex: 1 }}
                value={entry.newMessage ?? entry.subject}
                onChange={(e) =>
                  setEntries((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, newMessage: e.target.value } : it))
                  )
                }
                placeholder="输入新的提交消息..."
              />
            ) : (
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {entry.subject}
              </span>
            )}

            <button
              type="button"
              className="ig-icon-btn"
              disabled={idx === 0}
              title="上移"
              onClick={() => move(idx, -1)}
            >
              <IconArrowUp size={12} />
            </button>
            <button
              type="button"
              className="ig-icon-btn"
              disabled={idx === entries.length - 1}
              title="下移"
              onClick={() => move(idx, 1)}
            >
              <IconArrowDown size={12} />
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
};

/* ==================== Push Dialog Modal ==================== */

export const PushDialogModal: React.FC<{
  preview: PushPreviewPayload | null;
  commitFilesCache: Record<string, ChangedFile[]>;
  groupFilesByDirectory: boolean;
  onClose: () => void;
  onChangeTarget: (remoteName: string, remoteBranch: string) => void;
  onRequestCommitFiles: (hash: string) => void;
  onOpenFileDiff: (
    files: ChangedFile[],
    activeIndex: number,
    commitHash?: string
  ) => void;
  onPush: (opts: {
    localBranch: string;
    remoteName: string;
    remoteBranch: string;
    forceWithLease: boolean;
    pushTags: boolean;
  }) => void;
}> = ({
  preview,
  commitFilesCache,
  groupFilesByDirectory,
  onClose,
  onChangeTarget,
  onRequestCommitFiles,
  onOpenFileDiff,
  onPush,
}) => {
  const [remoteName, setRemoteName] = useState(preview?.remoteName ?? 'origin');
  const [remoteBranch, setRemoteBranch] = useState(preview?.remoteBranch ?? '');
  const [forceWithLease, setForceWithLease] = useState(false);
  const [pushTags, setPushTags] = useState(false);
  const [selectedCommitHash, setSelectedCommitHash] = useState<string | null>(null);
  const [treeGrouped, setTreeGrouped] = useState(groupFilesByDirectory);

  useEffect(() => {
    if (!preview) {
      return;
    }
    setRemoteName(preview.remoteName);
    setRemoteBranch(preview.remoteBranch);
    setSelectedCommitHash(null);
  }, [preview?.localBranch, preview?.remoteName, preview?.remoteBranch]);

  useEffect(() => {
    if (!preview) {
      setForceWithLease(false);
      setPushTags(false);
    }
  }, [Boolean(preview)]);

  if (!preview) {
    return null;
  }

  const remoteOptions =
    preview.availableRemotes.length > 0
      ? preview.availableRemotes.includes(remoteName)
        ? preview.availableRemotes
        : [remoteName, ...preview.availableRemotes]
      : [remoteName];

  const activeFiles = selectedCommitHash
    ? (commitFilesCache[selectedCommitHash] ?? [])
    : preview.files;
  const activeCommit = selectedCommitHash
    ? preview.commits.find((c) => c.hash === selectedCommitHash)
    : null;
  const isLoadingCommitFiles = Boolean(selectedCommitHash && !(selectedCommitHash in commitFilesCache));

  const commitTargetChange = (nextRemote: string, nextBranch: string) => {
    const cleanBranch = nextBranch.trim() || preview.localBranch;
    if (nextRemote !== preview.remoteName || cleanBranch !== preview.remoteBranch) {
      onChangeTarget(nextRemote, cleanBranch);
    }
  };

  return (
    <Modal
      open={Boolean(preview)}
      title={`推送提交 (Push) — ${preview.localBranch}`}
      width={760}
      onClose={onClose}
      footer={
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, marginRight: 'auto', fontSize: 12 }}>
            <input type="checkbox" checked={pushTags} onChange={(e) => setPushTags(e.target.checked)} />
            推送标签
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={forceWithLease}
              onChange={(e) => setForceWithLease(e.target.checked)}
            />
            安全强推 (--force-with-lease)
          </label>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            onClick={() => {
              onPush({
                localBranch: preview.localBranch,
                remoteName,
                remoteBranch: remoteBranch.trim() || preview.localBranch,
                forceWithLease,
                pushTags,
              });
              onClose();
            }}
          >
            推送 ({preview.commits.length})
          </button>
        </>
      }
    >
      {/* Multi-remote selector + independent target branch input */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        <strong>{preview.localBranch}</strong>
        <span style={{ color: 'var(--ig-fg-muted)' }}>→</span>
        <select
          className="ig-select"
          value={remoteName}
          aria-label="选择目标远程仓库"
          onChange={(e) => {
            const nextRemote = e.target.value;
            setRemoteName(nextRemote);
            commitTargetChange(nextRemote, remoteBranch);
          }}
        >
          {remoteOptions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <span style={{ color: 'var(--ig-fg-muted)' }}>/</span>
        <input
          className="ig-input"
          value={remoteBranch}
          aria-label="目标远程分支名"
          onChange={(e) => setRemoteBranch(e.target.value)}
          onBlur={() => commitTargetChange(remoteName, remoteBranch)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitTargetChange(remoteName, remoteBranch);
            }
          }}
          style={{ width: 210 }}
        />
        {preview.isNewRemoteBranch ? (
          <span style={{ fontSize: 11, color: 'var(--ig-status-added)' }}>(新建远程分支)</span>
        ) : (
          <span style={{ fontSize: 11, color: 'var(--ig-fg-muted)' }}>
            对比 {preview.remoteName}/{preview.remoteBranch}
          </span>
        )}
      </div>

      {/* Draggable 2-Pane Commit List + Changed Files Tree */}
      <div
        style={{
          height: 300,
          border: '1px solid var(--ig-border)',
          borderRadius: 4,
          overflow: 'hidden',
        }}
      >
        <SplitPane
          direction="horizontal"
          initialSize={350}
          minFirst={200}
          minSecond={200}
          first={
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>
              <div
                style={{
                  padding: '5px 8px',
                  fontSize: 11,
                  color: 'var(--ig-fg-muted)',
                  borderBottom: '1px solid var(--ig-border-subtle)',
                  background: 'var(--ig-surface)',
                }}
              >
                待推送提交 ({preview.commits.length})
              </div>
              <div style={{ flex: 1, overflow: 'auto' }}>
                <div
                  className={`ig-commit-row${selectedCommitHash === null ? ' selected' : ''}`}
                  style={{ paddingLeft: 8, fontWeight: 500 }}
                  onClick={() => setSelectedCommitHash(null)}
                >
                  <span className="ig-commit-subject">
                    全部待推送更改 ({preview.files.length} 个文件)
                  </span>
                </div>
                {preview.commits.length === 0 ? (
                  <div style={{ padding: 14, textAlign: 'center', color: 'var(--ig-fg-muted)', fontSize: 12 }}>
                    没有新的待推送提交
                  </div>
                ) : (
                  preview.commits.map((c) => {
                    const isSel = selectedCommitHash === c.hash;
                    return (
                      <div
                        key={c.hash}
                        className={`ig-commit-row${isSel ? ' selected' : ''}`}
                        style={{ paddingLeft: 8 }}
                        title={`${c.shortHash} ${c.subject}`}
                        onClick={() => {
                          setSelectedCommitHash(c.hash);
                          if (!(c.hash in commitFilesCache)) {
                            onRequestCommitFiles(c.hash);
                          }
                        }}
                      >
                        <code style={{ width: 58, fontSize: 11, opacity: 0.8, flexShrink: 0 }}>
                          {c.shortHash}
                        </code>
                        <span className="ig-commit-subject">{c.subject}</span>
                        <span className="ig-commit-author" style={{ width: 78 }}>
                          {c.authorName}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          }
          second={
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '3px 8px',
                  fontSize: 11,
                  color: 'var(--ig-fg-muted)',
                  borderBottom: '1px solid var(--ig-border-subtle)',
                  background: 'var(--ig-surface)',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeCommit
                    ? `${activeCommit.shortHash} 的文件更改 (${activeFiles.length})`
                    : `全部更改文件 (${activeFiles.length})`}
                </span>
                <button
                  type="button"
                  className={`ig-icon-btn${treeGrouped ? ' active' : ''}`}
                  style={{ width: 20, height: 20 }}
                  title={treeGrouped ? '切换为平铺列表' : '按目录分组'}
                  onClick={() => setTreeGrouped((v) => !v)}
                >
                  <IconFolder size={12} />
                </button>
              </div>
              <div style={{ flex: 1, overflow: 'auto', padding: '2px 0' }}>
                {isLoadingCommitFiles ? (
                  <div className="ig-empty-state">加载文件列表...</div>
                ) : (
                  <FileTree
                    files={activeFiles}
                    groupByDirectory={treeGrouped}
                    showStatusBadge
                    onSelectFile={() => {}}
                    onDoubleClickFile={(_file, idx) =>
                      onOpenFileDiff(activeFiles, idx, selectedCommitHash ?? undefined)
                    }
                    emptyText="没有文件更改"
                  />
                )}
              </div>
            </div>
          }
        />
      </div>
    </Modal>
  );
};

/* ==================== New Branch / New Tag / Manage Remotes Modals ==================== */

export const NewBranchModal: React.FC<{
  open: boolean;
  baseRef: string;
  fromRemote?: boolean;
  existingLocalBranches?: string[];
  onClose: () => void;
  onCreate: (name: string, checkout: boolean, overwrite: boolean) => void;
}> = ({ open, baseRef, fromRemote, existingLocalBranches = [], onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [checkout, setCheckout] = useState(true);
  const [overwrite, setOverwrite] = useState(false);

  useEffect(() => {
    setName(fromRemote ? baseRef.replace(/^[^/]+\//, '') : '');
    setCheckout(true);
    setOverwrite(false);
  }, [open, baseRef, fromRemote]);

  const trimmed = name.trim();
  const hasInvalidChars = Boolean(trimmed) && (/\s|\.\.|\^|~|:|\?|\*|\[|\\/.test(trimmed) || trimmed.startsWith('-') || trimmed.endsWith('/') || trimmed.endsWith('.lock'));
  const alreadyExists = Boolean(trimmed) && existingLocalBranches.includes(trimmed);
  const inlineError = hasInvalidChars
    ? '分支名称包含非法字符或空格。'
    : alreadyExists && !overwrite
      ? `本地分支 "${trimmed}" 已存在，请更换名称或勾选「覆盖已有分支」。`
      : '';
  const canSubmit = Boolean(trimmed) && !inlineError;

  return (
    <Modal
      open={open}
      title={`新建分支 (基于 ${baseRef})`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            disabled={!canSubmit}
            onClick={() => {
              if (!canSubmit) {
                return;
              }
              onCreate(trimmed, checkout, overwrite);
              onClose();
            }}
          >
            {alreadyExists && overwrite ? '覆盖并创建' : '创建'}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>分支名称</span>
          <input
            className="ig-input"
            autoFocus
            value={name}
            placeholder="例如: feature/idea-diff"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSubmit) {
                onCreate(trimmed, checkout, overwrite);
                onClose();
              }
            }}
          />
        </label>
        {inlineError && (
          <div style={{ fontSize: 11.5, color: 'var(--ig-status-conflict)' }}>{inlineError}</div>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={checkout} onChange={(e) => setCheckout(e.target.checked)} />
          <span>创建后自动签出 (Checkout branch)</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          <span>覆盖已有同名本地分支 (Overwrite existing branch)</span>
        </label>
      </div>
    </Modal>
  );
};

export const DeleteBranchModal: React.FC<{
  branch: BranchInfo | null;
  matchingRemotes: BranchInfo[];
  onClose: () => void;
  onConfirm: (branch: BranchInfo, deleteRemoteBranch?: string) => void;
}> = ({ branch, matchingRemotes, onClose, onConfirm }) => {
  const [alsoDeleteRemote, setAlsoDeleteRemote] = useState(false);
  const [selectedRemote, setSelectedRemote] = useState('');

  const matchingKey = matchingRemotes.map((r) => r.name).join(',');
  useEffect(() => {
    setAlsoDeleteRemote(false);
    setSelectedRemote(matchingRemotes[0]?.name ?? '');
  }, [branch?.fullName, matchingKey]);

  if (!branch) {
    return null;
  }

  const isLocal = branch.type === 'local';
  const hasMatchingRemote = isLocal && matchingRemotes.length > 0;
  const targetRemote = hasMatchingRemote ? selectedRemote || matchingRemotes[0].name : undefined;

  return (
    <Modal
      open={Boolean(branch)}
      title={isLocal ? '删除本地分支' : '删除远程分支'}
      width={460}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-danger"
            onClick={() => {
              onConfirm(branch, alsoDeleteRemote && targetRemote ? targetRemote : undefined);
              onClose();
            }}
          >
            {alsoDeleteRemote && targetRemote ? '删除本地及远程分支' : '删除'}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>
          {isLocal ? (
            <>
              确认删除本地分支 <strong>{branch.name}</strong> 吗？
            </>
          ) : (
            <>
              确认删除远程分支 <strong>{branch.name}</strong> 吗？此操作将推送删除到远程仓库。
            </>
          )}
        </div>

        {hasMatchingRemote && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 5,
              border: '1px solid var(--ig-border)',
              background: 'var(--ig-surface)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  className="ig-checkbox"
                  checked={alsoDeleteRemote}
                  onChange={(e) => setAlsoDeleteRemote(e.target.checked)}
                />
                <span>
                  同时删除远程分支
                  {matchingRemotes.length === 1 && (
                    <>
                      {' '}
                      <code style={{ color: 'var(--ig-ref-remote)' }}>{matchingRemotes[0].name}</code>
                    </>
                  )}
                </span>
              </label>
              {matchingRemotes.length > 1 && (
                <select
                  className="ig-select"
                  value={targetRemote}
                  disabled={!alsoDeleteRemote}
                  aria-label="选择要同步删除的远程分支"
                  onChange={(e) => setSelectedRemote(e.target.value)}
                >
                  {matchingRemotes.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {alsoDeleteRemote && targetRemote && (
              <div style={{ fontSize: 11, color: 'var(--ig-status-conflict)', paddingLeft: 21 }}>
                将同步推送删除远程仓库上的 {targetRemote}（若远端已删除则自动清理本地引用）。
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};

export const NewTagModal: React.FC<{
  open: boolean;
  targetHash: string;
  onClose: () => void;
  onCreate: (name: string, message?: string) => void;
}> = ({ open, targetHash, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setName('');
    setMessage('');
  }, [open]);

  return (
    <Modal
      open={open}
      title={`新建标签 (指向 ${targetHash.slice(0, 7)})`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ig-btn ig-btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            disabled={!name.trim()}
            onClick={() => {
              onCreate(name.trim(), message.trim() || undefined);
              onClose();
            }}
          >
            创建标签
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>标签名称</span>
          <input
            className="ig-input"
            autoFocus
            value={name}
            placeholder="例如: v1.0.0"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>附注说明（可选，留空创建轻量标签）</span>
          <textarea
            className="ig-input"
            style={{ height: 68, padding: 6, resize: 'vertical' }}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
};

export const RemotesModal: React.FC<{
  open: boolean;
  remotes: RemoteInfo[];
  onClose: () => void;
  onAdd: (name: string, url: string) => void;
  onRemove: (name: string) => void;
}> = ({ open, remotes, onClose, onAdd, onRemove }) => {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');

  return (
    <Modal open={open} title="Git 远程仓库管理" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {remotes.length === 0 ? (
          <div style={{ color: 'var(--ig-fg-muted)', padding: '8px 0' }}>暂无配置的远程仓库</div>
        ) : (
          remotes.map((r) => (
            <div key={r.name} className="ig-rebase-row">
              <strong style={{ width: 90 }}>{r.name}</strong>
              <span style={{ flex: 1, fontFamily: 'var(--ig-font-mono)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {r.fetchUrl}
              </span>
              <button type="button" className="ig-icon-btn" title="删除远程" onClick={() => onRemove(r.name)}>
                <IconTrash size={13} />
              </button>
            </div>
          ))
        )}

        <div className="ig-ctx-sep" />
        <div style={{ fontWeight: 500, fontSize: 12 }}>添加新远程仓库</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="ig-input"
            style={{ width: 100 }}
            placeholder="名称 (origin)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="ig-input"
            style={{ flex: 1 }}
            placeholder="仓库 URL (git@github.com:...)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button
            type="button"
            className="ig-btn ig-btn-primary"
            disabled={!name.trim() || !url.trim()}
            onClick={() => {
              onAdd(name.trim(), url.trim());
              setName('');
              setUrl('');
            }}
          >
            添加
          </button>
        </div>
      </div>
    </Modal>
  );
};
