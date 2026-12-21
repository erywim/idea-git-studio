export type FileStatusCode = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | '?';

export type DiffWhitespaceMode = 'none' | 'trim' | 'ignore-all' | 'ignore-all-and-empty';

export type DiffLayoutMode = 'side-by-side' | 'unified';

export type RefBadgePosition = 'right' | 'left';

export interface RepoOperationState {
  kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert';
  label: string;
  conflictedCount: number;
  branch?: string;
  step?: number;
  totalSteps?: number;
}

export interface RepoInfo {
  id: string;
  name: string;
  rootPath: string;
  headBranch: string;
  isDetached: boolean;
  headHash: string;
  upstream?: string;
  ahead: number;
  behind: number;
  operationState?: RepoOperationState;
  currentUserName?: string;
  currentUserEmail?: string;
}

export interface WorktreeInfo {
  path: string;
  headHash: string;
  branch?: string;
  isDetached: boolean;
  isMain: boolean;
  isCurrent: boolean;
  isBare?: boolean;
  locked?: boolean;
  lockReason?: string;
  prunable?: boolean;
  prunableReason?: string;
  headSubject?: string;
  headDateFormatted?: string;
  changedFilesCount?: number;
}

export interface BranchInfo {
  name: string;
  fullName: string;
  type: 'local' | 'remote';
  isCurrent: boolean;
  isFavorite: boolean;
  isRecent: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  hash: string;
  remote?: string;
  lastCommitTimestamp?: number;
  worktreePath?: string;
  worktreePrunable?: boolean;
}

export interface TagInfo {
  name: string;
  hash: string;
  message?: string;
  isAnnotated: boolean;
  timestamp?: number;
}

export interface RemoteInfo {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface CommitRef {
  type: 'head' | 'local' | 'remote' | 'tag' | 'stash';
  name: string;
  fullName: string;
  isCurrent?: boolean;
  remote?: string;
}

export interface CommitRecord {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: number;
  committerName: string;
  committerEmail: string;
  committerDate: number;
  subject: string;
  body: string;
  refs: CommitRef[];
}

export interface GraphEdge {
  fromColumn: number;
  toColumn: number;
  colorIndex: number;
  kind: 'pass' | 'branch' | 'merge';
}

export interface GraphRow {
  hash: string;
  column: number;
  colorIndex: number;
  isMerge: boolean;
  isHead: boolean;
  isRoot: boolean;
  incomingEdges: GraphEdge[];
  outgoingEdges: GraphEdge[];
  activeLaneCount: number;
}

export interface LogRow extends CommitRecord {
  graph: GraphRow;
  dateFormatted: string;
  dateFull: string;
  isMine: boolean;
}

export interface LogFilter {
  query: string;
  isRegex: boolean;
  matchCase: boolean;
  branches: string[];
  branchPreset: 'all' | 'head' | 'local' | 'remote' | 'custom';
  users: string[];
  datePreset: 'all' | '24h' | '7d' | '30d' | 'custom';
  dateAfter?: string;
  dateBefore?: string;
  paths: string[];
  sortOrder: 'topo' | 'date';
  firstParentOnly: boolean;
}

export const DEFAULT_LOG_FILTER: LogFilter = {
  query: '',
  isRegex: false,
  matchCase: false,
  branches: [],
  branchPreset: 'all',
  users: [],
  datePreset: 'all',
  paths: [],
  sortOrder: 'topo',
  firstParentOnly: false,
};

export interface ChangedFile {
  path: string;
  oldPath?: string;
  status: FileStatusCode;
  additions?: number;
  deletions?: number;
  isBinary?: boolean;
  staged?: boolean;
  unstaged?: boolean;
  changelistId?: string;
}

export interface ContainedBranchInfo {
  name: string;
  fullName: string;
  type: 'local' | 'remote';
  isCurrent?: boolean;
  remote?: string;
}

export interface CommitDetails {
  commit: CommitRecord;
  dateFull: string;
  committerDateFull: string;
  files: ChangedFile[];
  containedInBranches: string[];
  containedInBranchRefs?: ContainedBranchInfo[];
  containedInTags: string[];
  totalAdditions: number;
  totalDeletions: number;
  multiCommitHashes?: string[];
}

export interface InlineSegment {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  type: 'context' | 'added' | 'deleted' | 'modified' | 'empty';
  leftLineNumber?: number;
  rightLineNumber?: number;
  leftText?: string;
  rightText?: string;
  leftSegments?: InlineSegment[];
  rightSegments?: InlineSegment[];
}

export interface DiffHunk {
  id: string;
  kind: 'added' | 'deleted' | 'modified';
  leftStart: number;
  leftCount: number;
  rightStart: number;
  rightCount: number;
  rowStart: number;
  rowEnd: number;
}

export type DiffSource =
  | { kind: 'commit'; repoId: string; hashes: string[] }
  | { kind: 'working'; repoId: string; staged: boolean; againstRef?: string }
  | { kind: 'branch-compare'; repoId: string; baseRef: string; targetRef: string }
  | { kind: 'stash'; repoId: string; stashIndex: number }
  | { kind: 'shelf'; repoId: string; shelfId: string }
  | { kind: 'file-history'; repoId: string; hash: string; parentHash?: string };

export interface DiffFilePayload {
  repoId: string;
  path: string;
  oldPath?: string;
  status: FileStatusCode;
  leftLabel: string;
  rightLabel: string;
  leftRef?: string;
  rightRef?: string;
  isBinary: boolean;
  binaryMessage?: string;
  language: string;
  lines: DiffLine[];
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
  isWorkingTree: boolean;
  staged?: boolean;
  whitespaceMode: DiffWhitespaceMode;
  source: DiffSource;
}

export interface DiffNavigationPayload {
  title: string;
  files: ChangedFile[];
  activeIndex: number;
  diff: DiffFilePayload;
  layout: DiffLayoutMode;
}

export interface MergeChunk {
  id: string;
  kind: 'equal' | 'yours' | 'theirs' | 'both-same' | 'conflict';
  baseLines: string[];
  yoursLines: string[];
  theirsLines: string[];
  resultLines: string[];
  resolved: boolean;
  resolution: 'none' | 'yours' | 'theirs' | 'both-yt' | 'both-ty' | 'ignored' | 'manual';
  yoursStartLine: number;
  theirsStartLine: number;
}

export interface MergeFilePayload {
  repoId: string;
  path: string;
  language: string;
  yoursLabel: string;
  baseLabel: string;
  theirsLabel: string;
  chunks: MergeChunk[];
  remainingConflicts: number;
  conflictedFiles: string[];
  activeFileIndex: number;
}

export interface Changelist {
  id: string;
  name: string;
  comment?: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface WorkingStatusPayload {
  repo: RepoInfo;
  mode: 'changelists' | 'staging';
  stagedFiles: ChangedFile[];
  unstagedFiles: ChangedFile[];
  untrackedFiles: ChangedFile[];
  conflictedFiles: ChangedFile[];
  changelists: Changelist[];
  lastCommitMessage: string;
  commitHistory: string[];
  outgoingCount: number;
}

export interface StashEntry {
  index: number;
  ref: string;
  branch: string;
  message: string;
  timestamp: number;
  dateFormatted: string;
  files?: ChangedFile[];
}

export interface ShelfEntry {
  id: string;
  name: string;
  createdAt: number;
  dateFormatted: string;
  baseBranch: string;
  files: ChangedFile[];
  source?: 'idea' | 'legacy';
}

export interface ConsoleEntry {
  id: string;
  timestamp: number;
  repoName: string;
  command: string;
  stdout: string;
  stderr: string;
  /** Chronologically interleaved stdout + stderr (ANSI-cleaned) */
  output?: string;
  exitCode: number;
  durationMs: number;
  status?: 'running' | 'success' | 'error' | 'cancelled';
}

export interface BranchComparePayload {
  repoId: string;
  baseBranch: string;
  targetBranch: string;
  commitsOnlyInTarget: LogRow[];
  commitsOnlyInBase: LogRow[];
  files: ChangedFile[];
}

export interface FileHistoryPayload {
  tabId: string;
  repoId: string;
  path: string;
  upToHash?: string;
  startLine?: number;
  endLine?: number;
  commits: LogRow[];
  hasMore: boolean;
}

export interface InteractiveRebaseEntry {
  hash: string;
  shortHash: string;
  subject: string;
  authorName: string;
  action: 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop';
  newMessage?: string;
}

export interface PushPreviewPayload {
  repoId: string;
  localBranch: string;
  remoteName: string;
  remoteBranch: string;
  availableRemotes: string[];
  isNewRemoteBranch: boolean;
  commits: CommitRecord[];
  files: ChangedFile[];
}

export interface UiPreferences {
  language: 'zh-CN' | 'en';
  diffLayout: DiffLayoutMode;
  refBadgePosition: RefBadgePosition;
  compactRefs: boolean;
  groupBranchesByDirectory: boolean;
  groupFilesByDirectory: boolean;
  compactMiddlePackages: boolean;
  showDiffPreview: boolean;
  showCommitDetails: boolean;
  showAuthorColumn?: boolean;
  showDateColumn?: boolean;
  showHashColumn: boolean;
  showBranchesPane: boolean;
  highlightMyCommits: boolean;
  showLongEdges: boolean;
  graphStyle?: 'angular' | 'curved';
  updateStrategy: 'merge' | 'rebase';
}

/* ================= Messages: Webview -> Extension ================= */

export type GitPanelToExtMessage =
  | { type: 'ready' }
  | { type: 'selectRepo'; repoId: string }
  | { type: 'refresh'; tabId: string; filter: LogFilter; limit: number }
  | { type: 'loadLog'; tabId: string; filter: LogFilter; limit: number; append?: boolean }
  | { type: 'loadCommitDetails'; tabId: string; hashes: string[] }
  | { type: 'loadEmbeddedDiff'; tabId: string; source: DiffSource; file: ChangedFile; whitespaceMode: DiffWhitespaceMode }
  | { type: 'openDiffPanel'; source: DiffSource; files: ChangedFile[]; activeIndex: number; title: string; whitespaceMode?: DiffWhitespaceMode; preserveFocus?: boolean }
  | { type: 'openNativeDiff'; source: DiffSource; file: ChangedFile }
  | { type: 'openFile'; path: string }
  | { type: 'openRepoVersion'; hash: string; path: string }
  | { type: 'showFileHistory'; path: string }
  | { type: 'loadFileHistory'; tabId: string; path: string; upToHash?: string; startLine?: number; endLine?: number; limit: number }
  | { type: 'toggleBlame'; path: string }
  | { type: 'copyText'; text: string; label?: string }
  | { type: 'openOnRemote'; kind: 'commit' | 'branch' | 'file'; value: string }
  | { type: 'updatePreferences'; patch: Partial<UiPreferences> }
  | { type: 'clearConsole' }
  | { type: 'killConsoleCommand'; id: string }
  /* Branch operations */
  | { type: 'branchAction'; action: 'checkout' | 'newBranchFrom' | 'checkoutAndRebase' | 'rebaseOnto' | 'mergeIntoCurrent' | 'rename' | 'delete' | 'push' | 'pull' | 'update' | 'fetch' | 'toggleFavorite' | 'compareWithCurrent' | 'showDiffWithWorking' | 'openWorktree' | 'createWorktree' | 'removeWorktree'; branch: BranchInfo }
  | { type: 'openWorktree'; path: string }
  | { type: 'loadWorktrees' }
  | { type: 'worktreeAction'; action: 'openNewWindow' | 'remove' | 'prune' | 'create'; worktree?: WorktreeInfo }
  | { type: 'fetchAll' }
  | { type: 'pullCurrent'; rebase?: boolean }
  | { type: 'openPushDialog'; remoteName?: string; remoteBranch?: string }
  | { type: 'loadPushCommitFiles'; hash: string }
  | { type: 'executePush'; localBranch: string; remoteName: string; remoteBranch: string; forceWithLease: boolean; pushTags: boolean }
  | { type: 'createBranch'; baseRef: string; name: string; checkout: boolean; fromRemote?: boolean; overwrite?: boolean }
  | { type: 'deleteBranch'; branch: BranchInfo; deleteRemoteBranch?: string }
  | { type: 'createTag'; hash: string; name: string; message?: string }
  | { type: 'tagAction'; action: 'checkout' | 'newBranchFrom' | 'delete' | 'push'; tag: TagInfo }
  | { type: 'manageRemotes'; action: 'list' | 'add' | 'edit' | 'remove'; name?: string; url?: string }
  /* Commit operations */
  | { type: 'commitAction'; action: 'cherryPick' | 'checkoutRevision' | 'revert' | 'undoCommit' | 'dropCommit' | 'editMessage' | 'createPatch' | 'compareWithLocal'; hashes: string[] }
  | { type: 'resetBranch'; hash: string; mode: 'soft' | 'mixed' | 'hard' | 'keep' }
  | { type: 'compareCommits'; baseHash: string; targetHash: string }
  | { type: 'loadInteractiveRebase'; baseHash: string }
  | { type: 'executeInteractiveRebase'; baseHash: string; entries: InteractiveRebaseEntry[] }
  | { type: 'fileCommitAction'; action: 'revertChanges' | 'cherryPickChanges'; hash: string; path: string }
  | { type: 'compareBranches'; baseBranch: string; targetBranch: string }
  | { type: 'applyPatch' }
  | { type: 'diffHunkAction'; action: 'revert' | 'stage' | 'unstage'; path: string; hunk: DiffHunk; source: DiffSource }
  | { type: 'operationControl'; action: 'continue' | 'abort' | 'resolveConflicts' };

export type ExtToGitPanelMessage =
  | { type: 'init'; repos: RepoInfo[]; activeRepoId: string; preferences: UiPreferences; consoleEntries: ConsoleEntry[]; users: string[] }
  | { type: 'refsUpdated'; branches: BranchInfo[]; tags: TagInfo[]; remotes: RemoteInfo[]; worktrees: WorktreeInfo[]; repo: RepoInfo }
  | { type: 'worktreesLoaded'; worktrees: WorktreeInfo[] }
  | { type: 'logLoaded'; tabId: string; rows: LogRow[]; hasMore: boolean; totalLoaded: number; append?: boolean }
  | { type: 'commitDetailsLoaded'; tabId: string; details: CommitDetails | null }
  | { type: 'embeddedDiffLoaded'; tabId: string; diff: DiffFilePayload | null }
  | { type: 'consoleEntry'; entry: ConsoleEntry }
  | { type: 'consoleCleared' }
  | { type: 'fileHistoryLoaded'; payload: FileHistoryPayload }
  | { type: 'openFileHistoryTab'; path: string; startLine?: number; endLine?: number }
  | { type: 'branchCompareLoaded'; tabId: string; payload: BranchComparePayload }
  | { type: 'openCompareTab'; baseBranch: string; targetBranch: string }
  | { type: 'interactiveRebaseLoaded'; baseHash: string; entries: InteractiveRebaseEntry[] }
  | { type: 'pushPreviewLoaded'; preview: PushPreviewPayload }
  | { type: 'pushCommitFilesLoaded'; hash: string; files: ChangedFile[] }
  | { type: 'focusCommit'; hash: string; filePath?: string; resetFilter?: boolean }
  | { type: 'loading'; tabId?: string; busy: boolean; message?: string }
  | { type: 'toast'; level: 'info' | 'warning' | 'error'; message: string }
  | { type: 'editorThemeUpdated'; css: string };

/* ================= Messages: Commit Panel ================= */

export type CommitPanelToExtMessage =
  | { type: 'ready' }
  | { type: 'selectRepo'; repoId: string }
  | { type: 'refresh' }
  | { type: 'pull' }
  | { type: 'push' }
  | { type: 'setViewMode'; mode: 'changelists' | 'staging' }
  | { type: 'stageFiles'; paths: string[] }
  | { type: 'unstageFiles'; paths: string[] }
  | { type: 'rollbackFiles'; paths: string[]; deleteAdded?: boolean; skipConfirm?: boolean }
  | { type: 'deleteUntracked'; paths: string[] }
  | { type: 'commit'; message: string; paths: string[]; amend: boolean; signOff: boolean; andPush: boolean; useStaging: boolean }
  | { type: 'openDiff'; file: ChangedFile; files: ChangedFile[]; activeIndex: number; staged: boolean; preserveFocus?: boolean }
  | { type: 'openNativeDiff'; file: ChangedFile; staged: boolean }
  | { type: 'loadEmbeddedDiff'; file: ChangedFile; staged: boolean; whitespaceMode: DiffWhitespaceMode }
  | { type: 'openFile'; path: string }
  | { type: 'openMergeEditor'; path: string }
  | { type: 'resolveConflictSide'; paths: string[]; side: 'ours' | 'theirs' }
  | { type: 'operationControl'; action: 'continue' | 'abort' | 'resolveConflicts' }
  /* Changelists */
  | { type: 'createChangelist'; name: string; comment?: string }
  | { type: 'renameChangelist'; id: string; name: string; comment?: string }
  | { type: 'deleteChangelist'; id: string }
  | { type: 'setActiveChangelist'; id: string }
  | { type: 'moveFilesToChangelist'; paths: string[]; changelistId: string }
  /* Stash */
  | { type: 'stashCreate'; message: string; includeUntracked: boolean; keepIndex: boolean; paths?: string[] }
  | { type: 'stashLoadFiles'; index: number }
  | { type: 'stashAction'; action: 'apply' | 'pop' | 'drop' | 'createBranch'; index: number; branchName?: string }
  | { type: 'openStashDiff'; stashIndex: number; file: ChangedFile; files: ChangedFile[]; activeIndex: number }
  /* Shelf */
  | { type: 'shelfCreate'; name: string; paths: string[] }
  | { type: 'shelfAction'; action: 'unshelve' | 'delete' | 'copyPatch' | 'exportPatch'; id: string; removeAfter?: boolean }
  | { type: 'shelfImportPatch' }
  | { type: 'openShelfDiff'; shelfId: string; file: ChangedFile; files: ChangedFile[]; activeIndex: number }
  /* Patch */
  | { type: 'createPatchFromWorking'; paths: string[]; copyToClipboard?: boolean }
  | { type: 'applyPatch' }
  | { type: 'updatePreferences'; patch: Partial<UiPreferences> };

export type ExtToCommitPanelMessage =
  | { type: 'init'; repos: RepoInfo[]; activeRepoId: string; status: WorkingStatusPayload; stashes: StashEntry[]; shelves: ShelfEntry[]; preferences: UiPreferences }
  | { type: 'statusUpdated'; status: WorkingStatusPayload; stashes: StashEntry[]; shelves: ShelfEntry[] }
  | { type: 'stashFilesLoaded'; index: number; files: ChangedFile[] }
  | { type: 'embeddedDiffLoaded'; diff: DiffFilePayload | null }
  | { type: 'prefillCommitMessage'; message: string }
  | { type: 'openConflictsModal' }
  | { type: 'loading'; busy: boolean }
  | { type: 'toast'; level: 'info' | 'warning' | 'error'; message: string };

/* ================= Messages: Standalone Diff Viewer ================= */

export type DiffViewerToExtMessage =
  | { type: 'ready' }
  | { type: 'selectFile'; index: number; whitespaceMode: DiffWhitespaceMode }
  | { type: 'changeWhitespace'; whitespaceMode: DiffWhitespaceMode }
  | { type: 'changeLayout'; layout: DiffLayoutMode }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'openNativeDiff' }
  | { type: 'hunkAction'; action: 'revert' | 'stage' | 'unstage'; hunk: DiffHunk };

export type ExtToDiffViewerMessage =
  | { type: 'loadDiff'; payload: DiffNavigationPayload; language: 'zh-CN' | 'en' }
  | { type: 'editorThemeUpdated'; css: string };

/* ================= Messages: Three-Pane Merge Editor ================= */

export type MergeEditorToExtMessage =
  | { type: 'ready' }
  | { type: 'selectFile'; index: number }
  | { type: 'saveAndMarkResolved'; content: string; nextAfter: boolean }
  | { type: 'acceptSide'; side: 'yours' | 'theirs' }
  | { type: 'openVscodeMergeEditor' };

export type ExtToMergeEditorMessage =
  | { type: 'loadMerge'; payload: MergeFilePayload; language: 'zh-CN' | 'en' }
  | { type: 'saved'; remainingFiles: string[] }
  | { type: 'editorThemeUpdated'; css: string };

/* ================= Messages: Standalone Push Panel ================= */

export type PushPanelToExtMessage =
  | { type: 'ready' }
  | { type: 'refresh'; remoteName?: string; remoteBranch?: string }
  | { type: 'loadCommitFiles'; hash: string }
  | {
      type: 'openFileDiff';
      files: ChangedFile[];
      activeIndex: number;
      commitHash?: string;
    }
  | {
      type: 'executePush';
      localBranch: string;
      remoteName: string;
      remoteBranch: string;
      forceWithLease: boolean;
      pushTags: boolean;
    }
  | { type: 'cancelPush' }
  | { type: 'close' };

export type ExtToPushPanelMessage =
  | {
      type: 'previewLoaded';
      preview: PushPreviewPayload;
      groupFilesByDirectory: boolean;
      compactMiddlePackages: boolean;
    }
  | { type: 'commitFilesLoaded'; hash: string; files: ChangedFile[] }
  | { type: 'loading'; busy: boolean; message?: string }
  | {
      type: 'pushLog';
      command?: string;
      output: string;
      status: 'running' | 'success' | 'error' | 'cancelled';
    }
  | { type: 'error'; message: string }
  | { type: 'editorThemeUpdated'; css: string };
