import type { BranchInfo, ContainedBranchInfo, LogFilter } from './messages';

export type ClearableFilterDimension = 'branch' | 'user' | 'date' | 'path';

export function isBranchFilterActive(filter: LogFilter): boolean {
  return filter.branchPreset !== 'all' || filter.branches.length > 0;
}

export function didBranchFilterChange(prev: LogFilter, next: LogFilter): boolean {
  if (prev.branchPreset !== next.branchPreset) {
    return true;
  }
  if (prev.branches.length !== next.branches.length) {
    return true;
  }
  for (let i = 0; i < prev.branches.length; i++) {
    if (prev.branches[i] !== next.branches[i]) {
      return true;
    }
  }
  return false;
}

export function applyBranchFilter(
  filter: LogFilter,
  branchName: string
): { filter: LogFilter; changed: boolean } {
  if (branchName === 'HEAD') {
    if (filter.branchPreset === 'head' && filter.branches.length === 0) {
      return { filter, changed: false };
    }
    return {
      filter: { ...filter, branchPreset: 'head', branches: [] },
      changed: true,
    };
  }

  if (
    filter.branchPreset === 'custom' &&
    filter.branches.length === 1 &&
    filter.branches[0] === branchName
  ) {
    return { filter, changed: false };
  }

  return {
    filter: { ...filter, branchPreset: 'custom', branches: [branchName] },
    changed: true,
  };
}

export function clearFilterDimension(
  filter: LogFilter,
  dim: ClearableFilterDimension
): LogFilter {
  switch (dim) {
    case 'branch':
      return { ...filter, branchPreset: 'all', branches: [] };
    case 'user':
      return { ...filter, users: [] };
    case 'date':
      return { ...filter, datePreset: 'all', dateAfter: undefined, dateBefore: undefined };
    case 'path':
      return { ...filter, paths: [] };
  }
}

export function pruneStaleBranchFilter(
  filter: LogFilter,
  validRefNames: ReadonlySet<string>
): { filter: LogFilter; changed: boolean } {
  if (filter.branches.length === 0 || validRefNames.size === 0) {
    return { filter, changed: false };
  }
  const surviving = filter.branches.filter((name) => validRefNames.has(name));
  if (surviving.length === filter.branches.length) {
    return { filter, changed: false };
  }
  return {
    filter: {
      ...filter,
      branches: surviving,
      branchPreset: surviving.length > 0 ? 'custom' : 'all',
    },
    changed: true,
  };
}

export function resolveSelectedBranchForFilter(
  filter: LogFilter,
  branches: readonly BranchInfo[]
): BranchInfo | null {
  if (filter.branchPreset === 'custom' && filter.branches.length === 1) {
    return branches.find((b) => b.name === filter.branches[0]) ?? null;
  }
  return null;
}

export function selectVisibleContainedBranches(
  refs: readonly ContainedBranchInfo[],
  expanded: boolean,
  maxCollapsed = 12
): { visible: ContainedBranchInfo[]; hiddenCount: number } {
  if (expanded || refs.length <= maxCollapsed) {
    return { visible: [...refs], hiddenCount: 0 };
  }

  const locals = refs.filter((b) => b.type === 'local');
  const remotes = refs.filter((b) => b.type === 'remote');

  if (locals.length === 0 || remotes.length === 0) {
    return {
      visible: refs.slice(0, maxCollapsed),
      hiddenCount: refs.length - maxCollapsed,
    };
  }

  const targetRemote = Math.min(remotes.length, Math.max(2, Math.floor(maxCollapsed / 3)));
  const targetLocal = Math.min(locals.length, maxCollapsed - targetRemote);
  const remaining = maxCollapsed - targetLocal - targetRemote;
  const finalRemote = Math.min(remotes.length, targetRemote + remaining);
  const finalLocal = Math.min(locals.length, maxCollapsed - finalRemote);

  const visible = [
    ...locals.slice(0, finalLocal),
    ...remotes.slice(0, finalRemote),
  ];

  return {
    visible,
    hiddenCount: refs.length - visible.length,
  };
}

/**
 * Determines whether Commit Details (containing branches, tags, changed files, refs)
 * must be reloaded after a `logLoaded` event.
 * - On any full refresh (`append === false`), always reload when a commit is selected
 *   even if the selected hash did not change (e.g. after merging another branch into
 *   current branch, pushing, tagging, or renaming branches, `containedInBranches` changes!).
 * - On pagination (`append === true`), only reload if selection actually changed.
 */
export function shouldReloadCommitDetailsOnLogLoaded(
  prevSelectedHashes: readonly string[],
  nextSelectedHashes: readonly string[],
  append: boolean
): boolean {
  if (nextSelectedHashes.length === 0) {
    return false;
  }
  if (!append) {
    return true;
  }
  if (prevSelectedHashes.length !== nextSelectedHashes.length) {
    return true;
  }
  return nextSelectedHashes.some((h, idx) => h !== prevSelectedHashes[idx]);
}

/**
 * Finds remote-tracking branches corresponding to a local branch:
 * 1. Explicit upstream tracking branch (`branch.upstream`), if present in `allBranches`.
 * 2. Any remote branch `<remote>/<branch.name>` matching the same short name (preferring `origin` first).
 */
export function findMatchingRemoteBranches(
  branch: BranchInfo,
  allBranches: readonly BranchInfo[]
): BranchInfo[] {
  if (branch.type !== 'local') {
    return [];
  }
  const remotes = allBranches.filter((b) => b.type === 'remote');
  const matched: BranchInfo[] = [];
  const seen = new Set<string>();

  if (branch.upstream) {
    const upstreamMatch = remotes.find((r) => r.name === branch.upstream);
    if (upstreamMatch) {
      matched.push(upstreamMatch);
      seen.add(upstreamMatch.name);
    }
  }

  const sameNameMatches = remotes
    .filter((r) => {
      if (seen.has(r.name)) {
        return false;
      }
      if (r.remote) {
        return r.name === `${r.remote}/${branch.name}`;
      }
      const slash = r.name.indexOf('/');
      return slash > 0 && r.name.slice(slash + 1) === branch.name;
    })
    .sort((a, b) => {
      if (a.remote === 'origin' && b.remote !== 'origin') {
        return -1;
      }
      if (b.remote === 'origin' && a.remote !== 'origin') {
        return 1;
      }
      return a.name.localeCompare(b.name);
    });

  for (const m of sameNameMatches) {
    matched.push(m);
    seen.add(m.name);
  }
  return matched;
}
