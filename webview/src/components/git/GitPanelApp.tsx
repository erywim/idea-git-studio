import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LOG_FILTER,
  type BranchComparePayload,
  type BranchInfo,
  type ChangedFile,
  type CommitDetails,
  type ConsoleEntry,
  type DiffFilePayload,
  type DiffWhitespaceMode,
  type ExtToGitPanelMessage,
  type FileHistoryPayload,
  type GitPanelToExtMessage,
  type InteractiveRebaseEntry,
  type LogFilter,
  type LogRow,
  type PushPreviewPayload,
  type RemoteInfo,
  type RepoInfo,
  type TagInfo,
  type UiPreferences,
  type WorktreeInfo,
} from '@protocol/messages';
import {
  applyBranchFilter,
  didBranchFilterChange,
  findMatchingRemoteBranches,
  pruneStaleBranchFilter,
  resolveSelectedBranchForFilter,
  shouldReloadCommitDetailsOnLogLoaded,
} from '@protocol/logFilter';
import { getVsCodeApi } from '../../vscodeApi';
import { ContextMenu, type ContextMenuEntry, type ContextMenuState } from '../common/ContextMenu';
import { GlobalTooltip } from '../common/GlobalTooltip';
import { SplitPane } from '../common/SplitPane';
import { applyEditorThemeCss } from '../../utils/editorTheme';
import { IdeaDiffView } from '../diff/IdeaDiffView';
import {
  IconClose,
  IconCompare,
  IconConsole,
  IconFetch,
  IconHistory,
  IconPlus,
  IconPull,
  IconPush,
  IconWorktree,
} from '../icons/IdeaIcons';
import { BranchCompareTab } from './BranchCompareTab';
import { BranchesPane } from './BranchesPane';
import { CommitDetailsPane } from './CommitDetailsPane';
import { CommitTable } from './CommitTable';
import { ConsoleTab } from './ConsoleTab';
import { FileHistoryTab } from './FileHistoryTab';
import {
  DeleteBranchModal,
  InteractiveRebaseModal,
  NewBranchModal,
  NewTagModal,
  PushDialogModal,
  RemotesModal,
  ResetModal,
  UpdateProjectModal,
} from './GitModals';
import { LogToolbar } from './LogToolbar';
import { WorktreesTab } from './WorktreesTab';

const vscode = getVsCodeApi();
const post = (msg: GitPanelToExtMessage) => vscode.postMessage(msg);

const DEFAULT_PREFS: UiPreferences = {
  language: 'zh-CN',
  diffLayout: 'side-by-side',
  refBadgePosition: 'right',
  compactRefs: true,
  groupBranchesByDirectory: true,
  groupFilesByDirectory: true,
  compactMiddlePackages: true,
  showDiffPreview: false,
  showCommitDetails: true,
  showAuthorColumn: true,
  showDateColumn: true,
  showHashColumn: false,
  showBranchesPane: true,
  highlightMyCommits: false,
  showLongEdges: true,
  graphStyle: 'angular',
  updateStrategy: 'merge',
};

type PanelTab =
  | { id: string; kind: 'log'; title: string; filter: LogFilter; limit: number }
  | { id: 'worktrees'; kind: 'worktrees'; title: string }
  | { id: 'console'; kind: 'console'; title: string }
  | { id: string; kind: 'history'; title: string; path: string; upToHash?: string; startLine?: number; endLine?: number }
  | { id: string; kind: 'compare'; title: string; baseBranch: string; targetBranch: string };

interface LogTabData {
  rows: LogRow[];
  hasMore: boolean;
  loading: boolean;
  selectedHashes: string[];
  details: CommitDetails | null;
  selectedFile: ChangedFile | null;
  embeddedDiff: DiffFilePayload | null;
  scrollToIndex?: number;
}

const emptyTabData = (): LogTabData => ({
  rows: [],
  hasMore: false,
  loading: false,
  selectedHashes: [],
  details: null,
  selectedFile: null,
  embeddedDiff: null,
});

export const GitPanelApp: React.FC = () => {
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [activeRepoId, setActiveRepoId] = useState('');
  const [activeRepo, setActiveRepo] = useState<RepoInfo | null>(null);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [worktreesLoading, setWorktreesLoading] = useState(false);
  const [users, setUsers] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<UiPreferences>(DEFAULT_PREFS);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<BranchInfo | null>(null);

  const [tabs, setTabs] = useState<PanelTab[]>([
    { id: 'log-1', kind: 'log', title: '日志', filter: { ...DEFAULT_LOG_FILTER }, limit: 500 },
    { id: 'worktrees', kind: 'worktrees', title: '工作树' },
    { id: 'console', kind: 'console', title: '控制台' },
  ]);
  const [activeTabId, setActiveTabId] = useState('log-1');
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const logSeqRef = useRef(1);

  const [logDataMap, setLogDataMap] = useState<Record<string, LogTabData>>({
    'log-1': emptyTabData(),
  });
  const [historyMap, setHistoryMap] = useState<Record<string, FileHistoryPayload>>({});
  const [compareMap, setCompareMap] = useState<Record<string, BranchComparePayload>>({});
  const [tabDiffMap, setTabDiffMap] = useState<Record<string, DiffFilePayload | null>>({});

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<{ level: 'info' | 'warning' | 'error'; message: string } | null>(null);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [showProgressBar, setShowProgressBar] = useState(false);
  const progressStartRef = useRef<number>(0);
  const progressHideTimerRef = useRef<number | undefined>(undefined);
  const [diffWhitespace, setDiffWhitespace] = useState<DiffWhitespaceMode>('none');

  // Modals state
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [resetModal, setResetModal] = useState<{ hash: string; subject: string } | null>(null);
  const [newBranchModal, setNewBranchModal] = useState<{ baseRef: string; fromRemote?: boolean } | null>(null);
  const [deleteBranchModal, setDeleteBranchModal] = useState<BranchInfo | null>(null);
  const [newTagModal, setNewTagModal] = useState<{ hash: string } | null>(null);
  const [remotesModalOpen, setRemotesModalOpen] = useState(false);
  const [rebaseModal, setRebaseModal] = useState<{ baseHash: string; entries: InteractiveRebaseEntry[] } | null>(null);
  const [pushPreview, setPushPreview] = useState<PushPreviewPayload | null>(null);
  const [pushCommitFilesCache, setPushCommitFilesCache] = useState<Record<string, ChangedFile[]>>({});

  const toastTimerRef = useRef<number | undefined>(undefined);
  const searchDebounceRef = useRef<number | undefined>(undefined);
  const pendingFocusRef = useRef<{
    hash: string;
    filePath?: string;
    stage: 'initial' | 'unfiltered' | 'hash-query';
  } | null>(null);
  const pendingHighlightFileRef = useRef<{ hash: string; filePath: string } | null>(null);

  const showToast = useCallback((level: 'info' | 'warning' | 'error', message: string) => {
    setToast({ level, message });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const updatePrefs = useCallback((patch: Partial<UiPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
    post({ type: 'updatePreferences', patch });
  }, []);

  const openFileHistoryTab = useCallback(
    (filePath: string, startLine?: number, endLine?: number, upToHash?: string) => {
      const id = `history:${filePath}:${upToHash ?? ''}:${startLine ?? ''}:${endLine ?? ''}`;
      const shortName = filePath.split('/').pop() || filePath;
      const title = upToHash
        ? `历史: ${shortName} @ ${upToHash.slice(0, 7)}`
        : startLine
          ? `历史: ${shortName} (${startLine}-${endLine})`
          : `历史: ${shortName}`;
      setTabs((prev) =>
        prev.some((t) => t.id === id)
          ? prev
          : [...prev, { id, kind: 'history', title, path: filePath, upToHash, startLine, endLine }]
      );
      setActiveTabId(id);
      post({ type: 'loadFileHistory', tabId: id, path: filePath, upToHash, startLine, endLine, limit: 300 });
    },
    []
  );

  const openCompareTab = useCallback((baseBranch: string, targetBranch: string) => {
    const id = `compare:${baseBranch}..${targetBranch}`;
    const title = `比较: ${baseBranch} ↔ ${targetBranch}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id) ? prev : [...prev, { id, kind: 'compare', title, baseBranch, targetBranch }]
    );
    setActiveTabId(id);
    post({ type: 'compareBranches', baseBranch, targetBranch });
  }, []);

  // Message handler from Extension Host
  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtToGitPanelMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'init':
          setRepos(msg.repos);
          setActiveRepoId(msg.activeRepoId);
          setActiveRepo(msg.repos.find((r) => r.id === msg.activeRepoId) ?? msg.repos[0] ?? null);
          setPrefs(msg.preferences);
          setConsoleEntries(msg.consoleEntries);
          setUsers(msg.users);
          break;
        case 'refsUpdated': {
          const validRefNames = new Set([
            ...msg.branches.map((b) => b.name),
            ...msg.tags.map((t) => t.name),
          ]);
          setBranches(msg.branches);
          setTags(msg.tags);
          setRemotes(msg.remotes);
          setWorktrees((prev) => {
            const byPath = new Map(prev.map((w) => [w.path, w]));
            return msg.worktrees.map((w) => {
              const old = byPath.get(w.path);
              return old
                ? {
                    ...w,
                    headSubject: old.headSubject,
                    headDateFormatted: old.headDateFormatted,
                    changedFilesCount: old.changedFilesCount,
                  }
                : w;
            });
          });
          setActiveRepo(msg.repo);
          if (activeTabIdRef.current === 'worktrees') {
            post({ type: 'loadWorktrees' });
          }
          setSelectedBranch((cur) =>
            cur ? (msg.branches.find((b) => b.fullName === cur.fullName) ?? null) : null
          );
          if (validRefNames.size > 0) {
            setTabs((prev) => {
              let anyChanged = false;
              const next = prev.map((t) => {
                if (t.kind !== 'log') {
                  return t;
                }
                const pruned = pruneStaleBranchFilter(t.filter, validRefNames);
                if (!pruned.changed) {
                  return t;
                }
                anyChanged = true;
                return { ...t, filter: pruned.filter };
              });
              return anyChanged ? next : prev;
            });
          }
          break;
        }
        case 'logLoaded':
          setLogDataMap((prev) => {
            const cur = prev[msg.tabId] ?? emptyTabData();
            let nextSelected: string[];
            let nextScrollToIndex = cur.scrollToIndex;

            const pending = msg.tabId === 'log-1' ? pendingFocusRef.current : null;
            if (pending) {
              const foundIdx = msg.rows.findIndex(
                (r) => r.hash === pending.hash || r.hash.startsWith(pending.hash)
              );
              if (foundIdx >= 0) {
                const targetHash = msg.rows[foundIdx].hash;
                pendingFocusRef.current = null;
                pendingHighlightFileRef.current = pending.filePath
                  ? { hash: targetHash, filePath: pending.filePath }
                  : null;
                nextSelected = [targetHash];
                nextScrollToIndex = foundIdx;
                post({ type: 'loadCommitDetails', tabId: msg.tabId, hashes: [targetHash] });
              } else {
                const stillSelected = cur.selectedHashes.filter((h) =>
                  msg.rows.some((r) => r.hash === h)
                );
                nextSelected =
                  stillSelected.length > 0 ? stillSelected : msg.rows[0] ? [msg.rows[0].hash] : [];
                if (pending.stage === 'initial') {
                  pendingFocusRef.current = { ...pending, stage: 'unfiltered' };
                  const cleanFilter = { ...DEFAULT_LOG_FILTER };
                  setSelectedBranch(null);
                  setTabs((tPrev) =>
                    tPrev.map((t) =>
                      t.id === 'log-1' && t.kind === 'log' ? { ...t, filter: cleanFilter } : t
                    )
                  );
                  post({ type: 'loadLog', tabId: 'log-1', filter: cleanFilter, limit: 1000 });
                } else if (pending.stage === 'unfiltered') {
                  pendingFocusRef.current = { ...pending, stage: 'hash-query' };
                  const hashFilter = { ...DEFAULT_LOG_FILTER, query: pending.hash.slice(0, 12) };
                  setSelectedBranch(null);
                  setTabs((tPrev) =>
                    tPrev.map((t) =>
                      t.id === 'log-1' && t.kind === 'log' ? { ...t, filter: hashFilter } : t
                    )
                  );
                  post({ type: 'loadLog', tabId: 'log-1', filter: hashFilter, limit: 50 });
                } else {
                  pendingFocusRef.current = null;
                }
              }
            } else {
              const stillSelected = cur.selectedHashes.filter((h) =>
                msg.rows.some((r) => r.hash === h)
              );
              nextSelected =
                stillSelected.length > 0 ? stillSelected : msg.rows[0] ? [msg.rows[0].hash] : [];
              if (
                shouldReloadCommitDetailsOnLogLoaded(
                  cur.selectedHashes,
                  nextSelected,
                  Boolean(msg.append)
                )
              ) {
                post({ type: 'loadCommitDetails', tabId: msg.tabId, hashes: nextSelected });
              }
            }

            return {
              ...prev,
              [msg.tabId]: {
                ...cur,
                rows: msg.rows,
                hasMore: msg.hasMore,
                loading: false,
                selectedHashes: nextSelected,
                scrollToIndex: nextScrollToIndex,
                ...(nextSelected.length === 0
                  ? { details: null, selectedFile: null, embeddedDiff: null }
                  : {}),
              },
            };
          });
          break;
        case 'commitDetailsLoaded':
          setLogDataMap((prev) => {
            const cur = prev[msg.tabId] ?? emptyTabData();
            const loadedHash = msg.details?.commit.hash ?? '';

            let highlightedFile: ChangedFile | null = null;
            const pendingFile = pendingHighlightFileRef.current;
            if (
              pendingFile &&
              msg.details &&
              (loadedHash === pendingFile.hash || loadedHash.startsWith(pendingFile.hash))
            ) {
              const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '');
              const targetNorm = norm(pendingFile.filePath);
              const targetBase = targetNorm.split('/').pop() ?? targetNorm;
              highlightedFile =
                msg.details.files.find(
                  (f) => norm(f.path) === targetNorm || (f.oldPath && norm(f.oldPath) === targetNorm)
                ) ??
                msg.details.files.find((f) => (norm(f.path).split('/').pop() ?? '') === targetBase) ??
                null;
              pendingHighlightFileRef.current = null;
            }

            const samePrimaryCommit =
              Boolean(cur.details?.commit.hash) &&
              cur.details?.commit.hash === loadedHash;
            const preservedFile =
              !highlightedFile && samePrimaryCommit && cur.selectedFile
                ? (msg.details?.files.find((f) => f.path === cur.selectedFile?.path) ?? null)
                : null;
            const nextSelectedFile = highlightedFile ?? preservedFile ?? msg.details?.files[0] ?? null;
            return {
              ...prev,
              [msg.tabId]: {
                ...cur,
                details: msg.details,
                selectedFile: nextSelectedFile,
                embeddedDiff: preservedFile && !highlightedFile ? cur.embeddedDiff : null,
              },
            };
          });
          break;
        case 'embeddedDiffLoaded':
          if (msg.tabId.startsWith('log-')) {
            setLogDataMap((prev) => {
              const cur = prev[msg.tabId] ?? emptyTabData();
              return { ...prev, [msg.tabId]: { ...cur, embeddedDiff: msg.diff } };
            });
          } else {
            setTabDiffMap((prev) => ({ ...prev, [msg.tabId]: msg.diff }));
          }
          break;
        case 'consoleEntry':
          setConsoleEntries((prev) => {
            const idx = prev.findIndex((item) => item.id === msg.entry.id);
            if (idx >= 0) {
              const next = prev.slice();
              next[idx] = msg.entry;
              return next;
            }
            return [...prev.slice(-499), msg.entry];
          });
          break;
        case 'consoleCleared':
          setConsoleEntries((prev) => prev.filter((item) => item.status === 'running'));
          break;
        case 'worktreesLoaded':
          setWorktrees(msg.worktrees);
          setWorktreesLoading(false);
          break;
        case 'openFileHistoryTab':
          openFileHistoryTab(msg.path, msg.startLine, msg.endLine);
          break;
        case 'fileHistoryLoaded':
          setHistoryMap((prev) => ({ ...prev, [msg.payload.tabId]: msg.payload }));
          break;
        case 'openCompareTab':
          openCompareTab(msg.baseBranch, msg.targetBranch);
          break;
        case 'branchCompareLoaded':
          setCompareMap((prev) => ({ ...prev, [msg.tabId]: msg.payload }));
          break;
        case 'interactiveRebaseLoaded':
          setRebaseModal({ baseHash: msg.baseHash, entries: msg.entries });
          break;
        case 'pushPreviewLoaded':
          setPushPreview(msg.preview);
          setPushCommitFilesCache({});
          break;
        case 'pushCommitFilesLoaded':
          setPushCommitFilesCache((prev) => ({ ...prev, [msg.hash]: msg.files }));
          break;
        case 'focusCommit': {
          setActiveTabId('log-1');
          setLogDataMap((prev) => {
            const cur = prev['log-1'] ?? emptyTabData();
            const idx = cur.rows.findIndex((r) => r.hash === msg.hash || r.hash.startsWith(msg.hash));
            if (idx >= 0) {
              const target = cur.rows[idx].hash;
              pendingFocusRef.current = null;
              pendingHighlightFileRef.current = msg.filePath
                ? { hash: target, filePath: msg.filePath }
                : null;
              post({ type: 'loadCommitDetails', tabId: 'log-1', hashes: [target] });
              return {
                ...prev,
                'log-1': { ...cur, selectedHashes: [target], scrollToIndex: idx },
              };
            }

            // Commit is not in currently loaded rows (e.g. filtered out, older than 500, or panel still booting)
            if (cur.rows.length > 0) {
              pendingFocusRef.current = {
                hash: msg.hash,
                filePath: msg.filePath,
                stage: 'unfiltered',
              };
              const cleanFilter = { ...DEFAULT_LOG_FILTER };
              setSelectedBranch(null);
              setTabs((tPrev) =>
                tPrev.map((t) =>
                  t.id === 'log-1' && t.kind === 'log' ? { ...t, filter: cleanFilter } : t
                )
              );
              post({ type: 'loadLog', tabId: 'log-1', filter: cleanFilter, limit: 1000 });
            } else {
              pendingFocusRef.current = {
                hash: msg.hash,
                filePath: msg.filePath,
                stage: 'initial',
              };
            }
            return prev;
          });
          break;
        }
        case 'loading':
          if (msg.tabId) {
            setLogDataMap((prev) => {
              const cur = prev[msg.tabId!] ?? emptyTabData();
              return { ...prev, [msg.tabId!]: { ...cur, loading: msg.busy } };
            });
          } else {
            setGlobalBusy(msg.busy);
          }
          break;
        case 'toast':
          showToast(msg.level, msg.message);
          break;
        case 'editorThemeUpdated':
          applyEditorThemeCss(msg.css);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, [openCompareTab, openFileHistoryTab, showToast]);

  // Auto-load embedded diff when showDiffPreview is on and selectedFile changes
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeLogData = activeTab.kind === 'log' ? (logDataMap[activeTab.id] ?? emptyTabData()) : null;
  const isAnyLoading = globalBusy || Boolean(activeLogData?.loading) || worktreesLoading;

  useEffect(() => {
    if (isAnyLoading) {
      window.clearTimeout(progressHideTimerRef.current);
      if (!showProgressBar) {
        progressStartRef.current = Date.now();
        setShowProgressBar(true);
      }
      return;
    }
    if (showProgressBar) {
      const elapsed = Date.now() - progressStartRef.current;
      const remain = Math.max(0, 450 - elapsed);
      progressHideTimerRef.current = window.setTimeout(() => setShowProgressBar(false), remain);
    }
  }, [isAnyLoading, showProgressBar]);

  useEffect(() => {
    if (
      activeTab.kind === 'log' &&
      prefs.showDiffPreview &&
      activeLogData?.selectedFile &&
      activeLogData.details &&
      activeRepoId
    ) {
      post({
        type: 'loadEmbeddedDiff',
        tabId: activeTab.id,
        source: {
          kind: 'commit',
          repoId: activeRepoId,
          hashes: activeLogData.details.multiCommitHashes ?? [activeLogData.details.commit.hash],
        },
        file: activeLogData.selectedFile,
        whitespaceMode: diffWhitespace,
      });
    }
  }, [
    activeTab.id,
    activeTab.kind,
    prefs.showDiffPreview,
    activeLogData?.selectedFile?.path,
    activeLogData?.details?.commit.hash,
    activeRepoId,
    diffWhitespace,
  ]);

  const updateLogFilter = (tabId: string, nextFilter: LogFilter, immediate = false) => {
    let targetLimit = 500;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id === tabId && t.kind === 'log') {
          targetLimit = t.limit;
          return { ...t, filter: nextFilter };
        }
        return t;
      })
    );
    window.clearTimeout(searchDebounceRef.current);
    const run = () => post({ type: 'loadLog', tabId, filter: nextFilter, limit: targetLimit });
    if (immediate) {
      run();
    } else {
      searchDebounceRef.current = window.setTimeout(run, 220);
    }
  };

  const addNewLogTab = () => {
    const num = ++logSeqRef.current;
    const id = `log-${num}`;
    const newTab: PanelTab = {
      id,
      kind: 'log',
      title: `日志 ${num}`,
      filter: { ...DEFAULT_LOG_FILTER },
      limit: 500,
    };
    setTabs((prev) => {
      const worktreesIdx = prev.findIndex((t) => t.id === 'worktrees');
      const consoleIdx = prev.findIndex((t) => t.id === 'console');
      const insertAt = worktreesIdx >= 0 ? worktreesIdx : consoleIdx;
      if (insertAt >= 0) {
        const copy = [...prev];
        copy.splice(insertAt, 0, newTab);
        return copy;
      }
      return [...prev, newTab];
    });
    setLogDataMap((prev) => ({ ...prev, [id]: emptyTabData() }));
    setActiveTabId(id);
    setSelectedBranch(null);
    post({ type: 'loadLog', tabId: id, filter: newTab.filter, limit: newTab.limit });
  };

  const closeTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) {
        const fallback = next[0];
        setActiveTabId(fallback?.id ?? 'log-1');
        if (fallback?.kind === 'log') {
          setSelectedBranch(resolveSelectedBranchForFilter(fallback.filter, branches));
        }
      }
      return next;
    });
  };

  const navigateToHashOrRef = (tabId: string, target: string) => {
    const data = logDataMap[tabId];
    if (!data) {
      return;
    }
    const lower = target.toLowerCase();
    const idx = data.rows.findIndex(
      (r) =>
        r.hash.toLowerCase().startsWith(lower) ||
        r.refs.some((ref) => ref.name.toLowerCase() === lower)
    );
    if (idx >= 0) {
      const hash = data.rows[idx].hash;
      setLogDataMap((prev) => ({
        ...prev,
        [tabId]: { ...prev[tabId], selectedHashes: [hash], scrollToIndex: idx },
      }));
      post({ type: 'loadCommitDetails', tabId, hashes: [hash] });
    } else {
      showToast('warning', `未在当前日志中找到 "${target}"`);
    }
  };

  const openCommitMenu = (e: React.MouseEvent, row: LogRow, hashes: string[]) => {
    const isSingle = hashes.length === 1;
    const isHead = row.hash === activeRepo?.headHash;

    const items: ContextMenuEntry[] = [
      {
        id: 'copyHash',
        label: '复制修订号 (完整哈希)',
        onClick: () => post({ type: 'copyText', text: hashes.join('\n'), label: '修订号' }),
      },
      {
        id: 'copyMsg',
        label: '复制提交消息',
        onClick: () =>
          post({
            type: 'copyText',
            text: row.body ? `${row.subject}\n\n${row.body}` : row.subject,
            label: '提交消息',
          }),
      },
      { type: 'separator' },
      {
        id: 'cherryPick',
        label: hashes.length > 1 ? `优选 (Cherry-Pick ${hashes.length} 个提交)` : '优选 (Cherry-Pick)',
        onClick: () => post({ type: 'commitAction', action: 'cherryPick', hashes }),
      },
      ...(isSingle
        ? [
            {
              id: 'checkoutRev',
              label: `签出修订 '${row.shortHash}'`,
              onClick: () => post({ type: 'commitAction', action: 'checkoutRevision', hashes: [row.hash] }),
            },
            {
              id: 'compareLocal',
              label: '与本地进行比较',
              onClick: () => post({ type: 'commitAction', action: 'compareWithLocal', hashes: [row.hash] }),
            },
          ]
        : []),
      ...(hashes.length === 2
        ? [
            {
              id: 'compareTwo',
              label: '比较所选的两个提交',
              onClick: () => post({ type: 'compareCommits', baseHash: hashes[1], targetHash: hashes[0] }),
            },
          ]
        : []),
      { type: 'separator' },
      ...(isSingle
        ? [
            {
              id: 'reset',
              label: '将当前分支重置到此处...',
              onClick: () => setResetModal({ hash: row.hash, subject: row.subject }),
            },
          ]
        : []),
      {
        id: 'revert',
        label: '还原提交 (Revert)',
        onClick: () => post({ type: 'commitAction', action: 'revert', hashes }),
      },
      ...(isSingle && isHead
        ? [
            {
              id: 'undo',
              label: '撤销提交 (Undo Commit)',
              onClick: () => post({ type: 'commitAction', action: 'undoCommit', hashes: [row.hash] }),
            },
            {
              id: 'editMsg',
              label: '编辑提交消息...',
              onClick: () => post({ type: 'commitAction', action: 'editMessage', hashes: [row.hash] }),
            },
          ]
        : []),
      ...(isSingle
        ? [
            {
              id: 'dropCommit',
              label: '丢弃提交 (Drop Commit)...',
              danger: true,
              onClick: () => post({ type: 'commitAction', action: 'dropCommit', hashes: [row.hash] }),
            },
            {
              id: 'interRebase',
              label: '交互式变基从此开始...',
              onClick: () => post({ type: 'loadInteractiveRebase', baseHash: row.hash }),
            },
            { type: 'separator' as const },
            {
              id: 'newBranch',
              label: '新建分支...',
              onClick: () => setNewBranchModal({ baseRef: row.hash }),
            },
            {
              id: 'newTag',
              label: '新建标签...',
              onClick: () => setNewTagModal({ hash: row.hash }),
            },
            {
              id: 'patch',
              label: '从提交创建补丁...',
              onClick: () => post({ type: 'commitAction', action: 'createPatch', hashes: [row.hash] }),
            },
            {
              id: 'remote',
              label: '在远程仓库中打开',
              onClick: () => post({ type: 'openOnRemote', kind: 'commit', value: row.hash }),
            },
          ]
        : []),
    ];

    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const openWorktreesTab = useCallback(() => {
    setActiveTabId('worktrees');
    setWorktreesLoading(true);
    post({ type: 'loadWorktrees' });
  }, []);

  const linkedWorktreesCount = worktrees.filter((w) => !w.isBare && !w.isMain).length;

  if (repos.length === 0 && !activeRepo) {
    return (
      <div className="ig-git-shell">
        <div className="ig-empty-state">
          <div style={{ fontSize: 13, fontWeight: 500 }}>未在当前工作区检测到 Git 仓库</div>
          <div>请打开一个包含 .git 目录的项目文件夹</div>
        </div>
      </div>
    );
  }

  return (
    <div className="ig-git-shell">
      {/* Top IDEA Git Tool Window Tab Strip */}
      <div className="ig-tabs-bar">
        <span className="ig-window-title">Git</span>
        <div className="ig-tab-list">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const closable = tab.id !== 'log-1' && tab.id !== 'worktrees' && tab.id !== 'console';
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className={`ig-tab${isActive ? ' active' : ''}`}
                onClick={() => {
                  setActiveTabId(tab.id);
                  if (tab.kind === 'log') {
                    setSelectedBranch(resolveSelectedBranchForFilter(tab.filter, branches));
                    const existingCount = logDataMap[tab.id]?.rows.length ?? 0;
                    post({
                      type: 'loadLog',
                      tabId: tab.id,
                      filter: tab.filter,
                      limit: Math.max(500, existingCount),
                    });
                  } else if (tab.kind === 'worktrees') {
                    setWorktreesLoading(true);
                    post({ type: 'loadWorktrees' });
                  }
                }}
              >
                {tab.kind === 'worktrees' && <IconWorktree size={13} />}
                {tab.kind === 'console' && <IconConsole size={13} />}
                {tab.kind === 'history' && <IconHistory size={13} />}
                {tab.kind === 'compare' && <IconCompare size={13} />}
                <span>{tab.title}</span>
                {tab.kind === 'worktrees' && linkedWorktreesCount > 0 && (
                  <span className="ig-tab-badge">{linkedWorktreesCount}</span>
                )}
                {tab.kind === 'console' &&
                  consoleEntries.some((entry) => entry.status === 'running') && (
                    <span className="ig-console-running-dot" title="有 Git 命令正在运行" />
                  )}
                {closable && (
                  <span
                    className="ig-tab-close"
                    title="关闭标签页"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                  >
                    <IconClose size={11} />
                  </span>
                )}
              </div>
            );
          })}

          <button
            type="button"
            className="ig-icon-btn"
            title="打开新的 Git 日志标签页"
            onClick={addNewLogTab}
          >
            <IconPlus size={13} />
          </button>
        </div>

        <div style={{ flex: 1 }} />

        {/* Multi-Repo Switcher */}
        {repos.length > 1 && (
          <select
            className="ig-select"
            style={{ maxWidth: 180, marginRight: 4 }}
            value={activeRepoId}
            title="切换 Git 仓库"
            onChange={(e) => post({ type: 'selectRepo', repoId: e.target.value })}
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.headBranch})
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          className="ig-icon-btn"
          title="提取所有远程 (Fetch)"
          onClick={() => post({ type: 'fetchAll' })}
        >
          <IconFetch size={14} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          title="更新项目 (拉取 / Rebase)..."
          onClick={() => setUpdateModalOpen(true)}
        >
          <IconPull size={14} />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          title="推送 (Push)..."
          onClick={() => post({ type: 'openPushDialog' })}
        >
          <IconPush size={14} />
        </button>
      </div>

      {/* IDEA-style Top Indeterminate Progress Bar */}
      {showProgressBar && (
        <div className="ig-progress-track" aria-label="正在执行 Git 操作">
          <div className="ig-progress-bar" />
        </div>
      )}

      {/* Active Merge / Rebase / Cherry-pick Operation Banner */}
      {activeRepo?.operationState && (
        <div className="ig-op-banner">
          <span className="ig-op-banner-title">
            正在进行 {activeRepo.operationState.label}
            {activeRepo.operationState.conflictedCount > 0
              ? ` · 存在 ${activeRepo.operationState.conflictedCount} 个冲突文件`
              : ' · 冲突已解决，可继续完成'}
          </span>
          {activeRepo.operationState.conflictedCount > 0 && (
            <button
              type="button"
              className="ig-btn ig-btn-primary"
              onClick={() => post({ type: 'operationControl', action: 'resolveConflicts' })}
            >
              解决冲突 (三栏合并编辑器)
            </button>
          )}
          <button
            type="button"
            className="ig-btn ig-btn-secondary"
            disabled={activeRepo.operationState.conflictedCount > 0}
            onClick={() => post({ type: 'operationControl', action: 'continue' })}
          >
            继续
          </button>
          <button
            type="button"
            className="ig-btn ig-btn-danger"
            onClick={() => post({ type: 'operationControl', action: 'abort' })}
          >
            中止
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {activeTab.kind === 'worktrees' ? (
          <WorktreesTab
            worktrees={worktrees}
            loading={worktreesLoading}
            onOpenNewWindow={(wt) => post({ type: 'worktreeAction', action: 'openNewWindow', worktree: wt })}
            onCreateWorktree={() => post({ type: 'worktreeAction', action: 'create' })}
            onRemoveWorktree={(wt) => post({ type: 'worktreeAction', action: 'remove', worktree: wt })}
            onPruneWorktrees={() => post({ type: 'worktreeAction', action: 'prune' })}
            onRefresh={() => {
              setWorktreesLoading(true);
              post({ type: 'loadWorktrees' });
            }}
            onViewInLog={(branchName, headHash) => {
              setActiveTabId('log-1');
              const log1 = tabs.find((t) => t.id === 'log-1');
              if (branchName && log1 && log1.kind === 'log') {
                const matched = branches.find((b) => b.type === 'local' && b.name === branchName) ?? null;
                setSelectedBranch(matched);
                const res = applyBranchFilter(log1.filter, branchName);
                if (res.changed) {
                  updateLogFilter('log-1', res.filter, true);
                }
              } else if (headHash) {
                navigateToHashOrRef('log-1', headHash);
              }
            }}
            onCopyPath={(p) => post({ type: 'copyText', text: p, label: 'Worktree 路径' })}
          />
        ) : activeTab.kind === 'console' ? (
          <ConsoleTab
            entries={consoleEntries}
            onClear={() => post({ type: 'clearConsole' })}
            onCopy={(text, label) => post({ type: 'copyText', text, label })}
            onKillCommand={(id) => post({ type: 'killConsoleCommand', id })}
          />
        ) : activeTab.kind === 'history' ? (
          <FileHistoryTab
            history={historyMap[activeTab.id] ?? null}
            diff={tabDiffMap[activeTab.id] ?? null}
            diffLayout={prefs.diffLayout}
            onChangeDiffLayout={(layout) => updatePrefs({ diffLayout: layout })}
            onLoadDiff={(commit, ws) =>
              post({
                type: 'loadEmbeddedDiff',
                tabId: activeTab.id,
                source: { kind: 'file-history', repoId: activeRepoId, hash: commit.hash },
                file: { path: activeTab.path, status: 'M' },
                whitespaceMode: ws,
              })
            }
            onOpenStandaloneDiff={(commit) =>
              post({
                type: 'openDiffPanel',
                source: { kind: 'file-history', repoId: activeRepoId, hash: commit.hash },
                files: [{ path: activeTab.path, status: 'M' }],
                activeIndex: 0,
                title: `文件历史: ${activeTab.path} (${commit.shortHash})`,
              })
            }
            onOpenFile={(p) => post({ type: 'openFile', path: p })}
            onOpenRepoVersion={(hash, p) => post({ type: 'openRepoVersion', hash, path: p })}
            onShowInGitLog={(hash) => {
              setActiveTabId('log-1');
              navigateToHashOrRef('log-1', hash);
            }}
            onCopyHash={(hash) => post({ type: 'copyText', text: hash, label: '提交哈希' })}
            onOpenContextMenu={(x, y, items) => setContextMenu({ x, y, items })}
            onRefresh={() =>
              post({
                type: 'loadFileHistory',
                tabId: activeTab.id,
                path: activeTab.path,
                upToHash: activeTab.upToHash,
                startLine: activeTab.startLine,
                endLine: activeTab.endLine,
                limit: 300,
              })
            }
          />
        ) : activeTab.kind === 'compare' ? (
          <BranchCompareTab
            compare={compareMap[activeTab.id] ?? null}
            diff={tabDiffMap[activeTab.id] ?? null}
            diffLayout={prefs.diffLayout}
            groupFilesByDirectory={prefs.groupFilesByDirectory}
            onChangeDiffLayout={(layout) => updatePrefs({ diffLayout: layout })}
            onLoadFileDiff={(file, ws) =>
              post({
                type: 'loadEmbeddedDiff',
                tabId: activeTab.id,
                source: {
                  kind: 'branch-compare',
                  repoId: activeRepoId,
                  baseRef: activeTab.baseBranch,
                  targetRef: activeTab.targetBranch,
                },
                file,
                whitespaceMode: ws,
              })
            }
            onOpenStandaloneDiff={(_file, idx) => {
              const cmp = compareMap[activeTab.id];
              if (!cmp) {
                return;
              }
              post({
                type: 'openDiffPanel',
                source: {
                  kind: 'branch-compare',
                  repoId: activeRepoId,
                  baseRef: cmp.baseBranch,
                  targetRef: cmp.targetBranch,
                },
                files: cmp.files,
                activeIndex: idx,
                title: `分支比较: ${cmp.baseBranch} ↔ ${cmp.targetBranch}`,
              });
            }}
            onJumpToCommit={(hash) => {
              setActiveTabId('log-1');
              navigateToHashOrRef('log-1', hash);
            }}
          />
        ) : (
          /* Primary IDEA Git Log 3-Pane (+ Optional 4th Diff Preview Pane) */
          (() => {
            const tabData = logDataMap[activeTab.id] ?? emptyTabData();
            const commitSource = tabData.details
              ? {
                  kind: 'commit' as const,
                  repoId: activeRepoId,
                  hashes: tabData.details.multiCommitHashes ?? [tabData.details.commit.hash],
                }
              : null;

            const detailsSection = (
              <CommitDetailsPane
                details={tabData.details}
                selectedFile={tabData.selectedFile}
                preferences={prefs}
                onSelectFile={(file) =>
                  setLogDataMap((prev) => ({
                    ...prev,
                    [activeTab.id]: { ...(prev[activeTab.id] ?? emptyTabData()), selectedFile: file },
                  }))
                }
                onOpenDiff={(_file, idx, preserveFocus) => {
                  if (!commitSource || !tabData.details) {
                    return;
                  }
                  post({
                    type: 'openDiffPanel',
                    source: commitSource,
                    files: tabData.details.files,
                    activeIndex: idx,
                    title: `${tabData.details.commit.shortHash}: ${tabData.details.commit.subject}`,
                    preserveFocus,
                  });
                }}
                onOpenNativeDiff={(file) => {
                  if (!commitSource) {
                    return;
                  }
                  post({ type: 'openNativeDiff', source: commitSource, file });
                }}
                onOpenFile={(p) => post({ type: 'openFile', path: p })}
                onOpenRepoVersion={(hash, p) => post({ type: 'openRepoVersion', hash, path: p })}
                onShowFileHistory={(p) => openFileHistoryTab(p)}
                onShowFileHistoryUpTo={(hash, p) => openFileHistoryTab(p, undefined, undefined, hash)}
                onToggleBlame={(p) => post({ type: 'toggleBlame', path: p })}
                onRevertFileChanges={(hash, p) =>
                  post({ type: 'fileCommitAction', action: 'revertChanges', hash, path: p })
                }
                onCherryPickFileChanges={(hash, p) =>
                  post({ type: 'fileCommitAction', action: 'cherryPickChanges', hash, path: p })
                }
                onJumpToCommit={(hash) => navigateToHashOrRef(activeTab.id, hash)}
                onCopyText={(text, label) => post({ type: 'copyText', text, label })}
                onUpdatePreferences={updatePrefs}
                onOpenContextMenu={(x, y, items) => setContextMenu({ x, y, items })}
              />
            );

            const rightRegion = prefs.showDiffPreview ? (
              <SplitPane
                direction="horizontal"
                initialSize={260}
                minFirst={200}
                minSecond={280}
                first={detailsSection}
                second={
                  <IdeaDiffView
                    diff={tabData.embeddedDiff}
                    layout={prefs.diffLayout}
                    compact
                    onChangeLayout={(layout) => updatePrefs({ diffLayout: layout })}
                    onChangeWhitespace={setDiffWhitespace}
                    onOpenSource={(p) => post({ type: 'openFile', path: p })}
                    onOpenNativeDiff={
                      commitSource && tabData.selectedFile
                        ? () => post({ type: 'openNativeDiff', source: commitSource, file: tabData.selectedFile! })
                        : undefined
                    }
                  />
                }
              />
            ) : (
              detailsSection
            );

            const centerAndRight = (
              <SplitPane
                direction="horizontal"
                initialSize={prefs.showDiffPreview ? 640 : 340}
                sizeSecond
                minFirst={280}
                minSecond={230}
                first={
                  <div className="ig-log-pane">
                    <LogToolbar
                      filter={activeTab.filter}
                      branches={branches}
                      users={users}
                      currentUserName={activeRepo?.currentUserName}
                      preferences={prefs}
                      canCherryPick={tabData.selectedHashes.length > 0}
                      loading={tabData.loading}
                      onChangeFilter={(next) => {
                        if (didBranchFilterChange(activeTab.filter, next)) {
                          setSelectedBranch(resolveSelectedBranchForFilter(next, branches));
                        }
                        updateLogFilter(
                          activeTab.id,
                          next,
                          next.query === activeTab.filter.query || next.query === ''
                        );
                      }}
                      onRefresh={() =>
                        post({
                          type: 'refresh',
                          tabId: activeTab.id,
                          filter: activeTab.filter,
                          limit: activeTab.limit,
                        })
                      }
                      onCherryPick={() =>
                        post({ type: 'commitAction', action: 'cherryPick', hashes: tabData.selectedHashes })
                      }
                      onUpdatePreferences={updatePrefs}
                      onGoToRef={(q) => navigateToHashOrRef(activeTab.id, q)}
                    />
                    <CommitTable
                      rows={tabData.rows}
                      headHash={activeRepo?.headHash ?? ''}
                      selectedHashes={tabData.selectedHashes}
                      hasMore={tabData.hasMore}
                      loading={tabData.loading}
                      preferences={prefs}
                      scrollToIndex={tabData.scrollToIndex}
                      onSelectHashes={(hashes) => {
                        setLogDataMap((prev) => ({
                          ...prev,
                          [activeTab.id]: {
                            ...(prev[activeTab.id] ?? emptyTabData()),
                            selectedHashes: hashes,
                            scrollToIndex: undefined,
                          },
                        }));
                        post({ type: 'loadCommitDetails', tabId: activeTab.id, hashes });
                      }}
                      onLoadMore={() => {
                        const nextLimit = Math.min(10000, activeTab.limit + 500);
                        setTabs((prev) =>
                          prev.map((t) => (t.id === activeTab.id && t.kind === 'log' ? { ...t, limit: nextLimit } : t))
                        );
                        post({
                          type: 'loadLog',
                          tabId: activeTab.id,
                          filter: activeTab.filter,
                          limit: nextLimit,
                          append: true,
                        });
                      }}
                      onCommitContextMenu={openCommitMenu}
                    />
                  </div>
                }
                second={rightRegion}
              />
            );

            return (
              <SplitPane
                direction="horizontal"
                initialSize={225}
                lockedFirstSize={prefs.showBranchesPane ? undefined : 28}
                minFirst={150}
                maxFirst={420}
                minSecond={420}
                first={
                  <BranchesPane
                    branches={branches}
                    tags={tags}
                    worktrees={worktrees}
                    headBranch={activeRepo?.headBranch ?? ''}
                    isDetached={Boolean(activeRepo?.isDetached)}
                    operationState={activeRepo?.operationState}
                    selectedBranch={selectedBranch}
                    isHeadFiltered={
                      activeTab.filter.branchPreset === 'head' &&
                      activeTab.filter.branches.length === 0 &&
                      !selectedBranch
                    }
                    groupByDirectory={prefs.groupBranchesByDirectory}
                    showBranchesPane={prefs.showBranchesPane}
                    onToggleShowBranches={() =>
                      updatePrefs({ showBranchesPane: !prefs.showBranchesPane })
                    }
                    onSelectBranch={setSelectedBranch}
                    onFilterByBranch={(branchName) => {
                      const res = applyBranchFilter(activeTab.filter, branchName);
                      if (res.changed) {
                        updateLogFilter(activeTab.id, res.filter, true);
                      }
                    }}
                    onNavigateToHash={(hash) => navigateToHashOrRef(activeTab.id, hash)}
                    onOpenWorktree={(p) => post({ type: 'openWorktree', path: p })}
                    onWorktreeAction={(action, worktree) =>
                      post({ type: 'worktreeAction', action, worktree })
                    }
                    onOpenWorktreesTab={openWorktreesTab}
                    onBranchAction={(action, branch) => {
                      if (action === 'pull' || (action === 'update' && branch.isCurrent)) {
                        setUpdateModalOpen(true);
                        return;
                      }
                      if (action === 'delete') {
                        setDeleteBranchModal(branch);
                        return;
                      }
                      post({ type: 'branchAction', action, branch });
                    }}
                    onTagAction={(action, tag) => post({ type: 'tagAction', action, tag })}
                    onNewBranchClick={() =>
                      setNewBranchModal({
                        baseRef: selectedBranch?.name || activeRepo?.headBranch || 'HEAD',
                        fromRemote: selectedBranch?.type === 'remote',
                      })
                    }
                    onFetchAll={() => post({ type: 'fetchAll' })}
                    onToggleGroupByDirectory={() =>
                      updatePrefs({ groupBranchesByDirectory: !prefs.groupBranchesByDirectory })
                    }
                    onOpenContextMenu={(x, y, items) => setContextMenu({ x, y, items })}
                    onCopyText={(text, label) => post({ type: 'copyText', text, label })}
                    onOpenOnRemote={(kind, value) => post({ type: 'openOnRemote', kind, value })}
                    onManageRemotes={() => setRemotesModalOpen(true)}
                  />
                }
                second={centerAndRight}
              />
            );
          })()
        )}
      </div>

      {/* Portal Context Menu, Modals & Toast */}
      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />

      <UpdateProjectModal
        open={updateModalOpen}
        branchName={activeRepo?.headBranch ?? 'HEAD'}
        upstream={activeRepo?.upstream}
        defaultStrategy={prefs.updateStrategy}
        onClose={() => setUpdateModalOpen(false)}
        onConfirm={(rebase) => {
          updatePrefs({ updateStrategy: rebase ? 'rebase' : 'merge' });
          post({ type: 'pullCurrent', rebase });
        }}
      />

      <ResetModal
        open={Boolean(resetModal)}
        targetHash={resetModal?.hash ?? ''}
        targetSubject={resetModal?.subject ?? ''}
        onClose={() => setResetModal(null)}
        onConfirm={(mode) => {
          if (resetModal) {
            post({ type: 'resetBranch', hash: resetModal.hash, mode });
          }
        }}
      />

      <NewBranchModal
        open={Boolean(newBranchModal)}
        baseRef={newBranchModal?.baseRef ?? 'HEAD'}
        fromRemote={newBranchModal?.fromRemote}
        existingLocalBranches={branches.filter((b) => b.type === 'local').map((b) => b.name)}
        onClose={() => setNewBranchModal(null)}
        onCreate={(name, checkout, overwrite) => {
          if (newBranchModal) {
            post({
              type: 'createBranch',
              baseRef: newBranchModal.baseRef,
              name,
              checkout,
              fromRemote: newBranchModal.fromRemote,
              overwrite,
            });
          }
        }}
      />

      <DeleteBranchModal
        branch={deleteBranchModal}
        matchingRemotes={
          deleteBranchModal ? findMatchingRemoteBranches(deleteBranchModal, branches) : []
        }
        onClose={() => setDeleteBranchModal(null)}
        onConfirm={(branch, deleteRemoteBranch) => {
          post({ type: 'deleteBranch', branch, deleteRemoteBranch });
        }}
      />

      <NewTagModal
        open={Boolean(newTagModal)}
        targetHash={newTagModal?.hash ?? ''}
        onClose={() => setNewTagModal(null)}
        onCreate={(name, message) => {
          if (newTagModal) {
            post({ type: 'createTag', hash: newTagModal.hash, name, message });
          }
        }}
      />

      <RemotesModal
        open={remotesModalOpen}
        remotes={remotes}
        onClose={() => setRemotesModalOpen(false)}
        onAdd={(name, url) => post({ type: 'manageRemotes', action: 'add', name, url })}
        onRemove={(name) => post({ type: 'manageRemotes', action: 'remove', name })}
      />

      <InteractiveRebaseModal
        open={Boolean(rebaseModal)}
        baseHash={rebaseModal?.baseHash ?? ''}
        initialEntries={rebaseModal?.entries ?? []}
        onClose={() => setRebaseModal(null)}
        onExecute={(entries) => {
          if (rebaseModal) {
            post({ type: 'executeInteractiveRebase', baseHash: rebaseModal.baseHash, entries });
          }
        }}
      />

      <PushDialogModal
        preview={pushPreview}
        commitFilesCache={pushCommitFilesCache}
        groupFilesByDirectory={prefs.groupFilesByDirectory}
        onClose={() => setPushPreview(null)}
        onChangeTarget={(remoteName, remoteBranch) =>
          post({ type: 'openPushDialog', remoteName, remoteBranch })
        }
        onRequestCommitFiles={(hash) => post({ type: 'loadPushCommitFiles', hash })}
        onOpenFileDiff={(files, activeIndex, commitHash) => {
          if (!pushPreview || files.length === 0) {
            return;
          }
          if (commitHash) {
            const c = pushPreview.commits.find((x) => x.hash === commitHash);
            post({
              type: 'openDiffPanel',
              source: { kind: 'commit', repoId: pushPreview.repoId, hashes: [commitHash] },
              files,
              activeIndex,
              title: c ? `${c.shortHash}: ${c.subject}` : commitHash.slice(0, 7),
            });
            return;
          }
          const baseRef = !pushPreview.isNewRemoteBranch
            ? `${pushPreview.remoteName}/${pushPreview.remoteBranch}`
            : pushPreview.commits[pushPreview.commits.length - 1]?.parents[0] ||
              '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
          post({
            type: 'openDiffPanel',
            source: {
              kind: 'branch-compare',
              repoId: pushPreview.repoId,
              baseRef,
              targetRef: pushPreview.localBranch,
            },
            files,
            activeIndex,
            title: `待推送差异: ${pushPreview.localBranch} → ${pushPreview.remoteName}/${pushPreview.remoteBranch}`,
          });
        }}
        onPush={(opts) => post({ type: 'executePush', ...opts })}
      />

      {toast && <div className={`ig-toast ${toast.level}`}>{toast.message}</div>}
      <GlobalTooltip />
    </div>
  );
};
