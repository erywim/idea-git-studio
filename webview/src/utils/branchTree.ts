import type { BranchInfo } from '../../../src/protocol/messages';

export interface BranchTreeNode {
  id: string;
  kind: 'folder' | 'branch';
  label: string;
  children: BranchTreeNode[];
  branch?: BranchInfo;
}

function compareBranches(a: BranchInfo, b: BranchInfo): number {
  if (a.isCurrent !== b.isCurrent) {
    return a.isCurrent ? -1 : 1;
  }
  if (a.isFavorite !== b.isFavorite) {
    return a.isFavorite ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}

/**
 * Builds the branch tree for the IDEA Branches pane.
 * Invariant: the currently checked-out branch (`isCurrent`) is ALWAYS pinned first,
 * above all folders and other branches (even when its name contains `/`).
 */
export function buildBranchTree(
  branches: BranchInfo[],
  groupByDir: boolean,
  prefix: string
): BranchTreeNode[] {
  if (!groupByDir) {
    return [...branches]
      .sort(compareBranches)
      .map((b) => ({
        id: `${prefix}:${b.name}`,
        kind: 'branch',
        label: b.name,
        children: [],
        branch: b,
      }));
  }

  const pinnedCurrent: BranchTreeNode[] = [];
  const rest: BranchInfo[] = [];

  for (const b of branches) {
    if (b.isCurrent) {
      pinnedCurrent.push({
        id: `${prefix}:current:${b.name}`,
        kind: 'branch',
        label: b.name,
        children: [],
        branch: b,
      });
    } else {
      rest.push(b);
    }
  }

  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    leaves: BranchInfo[];
  }

  const root: MutableDir = { name: '', path: '', dirs: new Map(), leaves: [] };
  for (const b of rest) {
    const parts = b.name.split('/').filter(Boolean);
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const p = cur.path ? `${cur.path}/${seg}` : seg;
      let next = cur.dirs.get(seg);
      if (!next) {
        next = { name: seg, path: p, dirs: new Map(), leaves: [] };
        cur.dirs.set(seg, next);
      }
      cur = next;
    }
    cur.leaves.push(b);
  }

  const convert = (dir: MutableDir): BranchTreeNode[] => {
    const folderNodes: BranchTreeNode[] = [...dir.dirs.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({
        id: `${prefix}:dir:${d.path}`,
        kind: 'folder' as const,
        label: d.name,
        children: convert(d),
      }));

    const leafNodes: BranchTreeNode[] = [...dir.leaves]
      .sort(compareBranches)
      .map((b) => {
        const segs = b.name.split('/').filter(Boolean);
        return {
          id: `${prefix}:br:${b.name}`,
          kind: 'branch' as const,
          label: segs[segs.length - 1] || b.name,
          children: [],
          branch: b,
        };
      });

    return [...folderNodes, ...leafNodes];
  };

  return [...pinnedCurrent, ...convert(root)];
}
