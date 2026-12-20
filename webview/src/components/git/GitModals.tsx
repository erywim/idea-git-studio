import React, { useEffect, useState } from 'react';
import type { InteractiveRebaseEntry, PushPreviewPayload, RemoteInfo } from '@protocol/messages';
import { Modal } from '../common/Modal';
import { IconArrowDown, IconArrowUp, IconTrash } from '../icons/IdeaIcons';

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
  onClose: () => void;
  onPush: (opts: {
    localBranch: string;
    remoteName: string;
    remoteBranch: string;
    forceWithLease: boolean;
    pushTags: boolean;
  }) => void;
}> = ({ preview, onClose, onPush }) => {
  const [remoteBranch, setRemoteBranch] = useState(preview?.remoteBranch ?? '');
  const [forceWithLease, setForceWithLease] = useState(false);
  const [pushTags, setPushTags] = useState(false);

  useEffect(() => {
    setRemoteBranch(preview?.remoteBranch ?? '');
    setForceWithLease(false);
    setPushTags(false);
  }, [preview]);

  if (!preview) {
    return null;
  }

  return (
    <Modal
      open={Boolean(preview)}
      title={`推送提交 (Push) — ${preview.localBranch}`}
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
                remoteName: preview.remoteName,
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <strong>{preview.localBranch}</strong>
        <span>→</span>
        <span>{preview.remoteName} /</span>
        <input
          className="ig-input"
          value={remoteBranch}
          onChange={(e) => setRemoteBranch(e.target.value)}
          style={{ width: 180 }}
        />
        {preview.isNewRemoteBranch && (
          <span style={{ fontSize: 11, color: 'var(--ig-status-added)' }}>(新建远程分支)</span>
        )}
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)', marginBottom: 6 }}>
        待推送提交 ({preview.commits.length}):
      </div>
      <div
        style={{
          maxHeight: 190,
          overflow: 'auto',
          border: '1px solid var(--ig-border)',
          borderRadius: 4,
          marginBottom: 10,
        }}
      >
        {preview.commits.length === 0 ? (
          <div style={{ padding: 12, textAlign: 'center', color: 'var(--ig-fg-muted)' }}>
            没有新的待推送提交
          </div>
        ) : (
          preview.commits.map((c) => (
            <div key={c.hash} className="ig-commit-row" style={{ paddingLeft: 8 }}>
              <code style={{ width: 62, color: 'var(--ig-fg-muted)', fontSize: 11 }}>{c.shortHash}</code>
              <span className="ig-commit-subject">{c.subject}</span>
              <span className="ig-commit-author" style={{ width: 90 }}>
                {c.authorName}
              </span>
            </div>
          ))
        )}
      </div>

      {preview.files.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--ig-fg-muted)' }}>
          涉及 {preview.files.length} 个文件更改
        </div>
      )}
    </Modal>
  );
};

/* ==================== New Branch / New Tag / Manage Remotes Modals ==================== */

export const NewBranchModal: React.FC<{
  open: boolean;
  baseRef: string;
  fromRemote?: boolean;
  onClose: () => void;
  onCreate: (name: string, checkout: boolean) => void;
}> = ({ open, baseRef, fromRemote, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [checkout, setCheckout] = useState(true);

  useEffect(() => {
    setName(fromRemote ? baseRef.replace(/^[^/]+\//, '') : '');
    setCheckout(true);
  }, [open, baseRef, fromRemote]);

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
            disabled={!name.trim()}
            onClick={() => {
              onCreate(name.trim(), checkout);
              onClose();
            }}
          >
            创建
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
              if (e.key === 'Enter' && name.trim()) {
                onCreate(name.trim(), checkout);
                onClose();
              }
            }}
          />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={checkout} onChange={(e) => setCheckout(e.target.checked)} />
          <span>创建后自动签出 (Checkout branch)</span>
        </label>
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
