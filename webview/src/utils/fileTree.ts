import type { ChangedFile } from '../../../src/protocol/messages';

export interface FileTreeNode {
  id: string;
  kind: 'folder' | 'file';
  name: string;
  fullPath: string;
  children: FileTreeNode[];
  file?: ChangedFile;
  fileCount: number;
}

/**
 * Builds an IntelliJ IDEA-style directory tree from ChangedFile[].
 * Supports compacting single-child middle directory chains (e.g. "src/git/graph").
 */
export function buildFileTree(
  files: ChangedFile[],
  options: { groupByDirectory: boolean; compactMiddlePackages: boolean }
): FileTreeNode[] {
  if (!options.groupByDirectory) {
    return [...files]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((file) => {
        const parts = file.path.split('/');
        return {
          id: `file:${file.path}`,
          kind: 'file',
          name: parts[parts.length - 1] || file.path,
          fullPath: file.path,
          children: [],
          file,
          fileCount: 1,
        };
      });
  }

  interface MutableFolder {
    name: string;
    fullPath: string;
    folders: Map<string, MutableFolder>;
    files: ChangedFile[];
  }

  const root: MutableFolder = { name: '', fullPath: '', folders: new Map(), files: [] };

  for (const file of files) {
    const segments = file.path.split('/').filter(Boolean);
    let cursor = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      const nextPath = cursor.fullPath ? `${cursor.fullPath}/${seg}` : seg;
      let child = cursor.folders.get(seg);
      if (!child) {
        child = { name: seg, fullPath: nextPath, folders: new Map(), files: [] };
        cursor.folders.set(seg, child);
      }
      cursor = child;
    }
    cursor.files.push(file);
  }

  const convert = (folder: MutableFolder): FileTreeNode[] => {
    const folderNodes: FileTreeNode[] = [...folder.folders.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((sub) => {
        let current = sub;
        let label = sub.name;
        if (options.compactMiddlePackages) {
          while (current.files.length === 0 && current.folders.size === 1) {
            const [onlyChild] = current.folders.values();
            label = `${label}/${onlyChild.name}`;
            current = onlyChild;
          }
        }
        const children = convert(current);
        const fileCount = children.reduce((acc, ch) => acc + ch.fileCount, 0);
        return {
          id: `dir:${current.fullPath}`,
          kind: 'folder' as const,
          name: label,
          fullPath: current.fullPath,
          children,
          fileCount,
        };
      });

    const fileNodes: FileTreeNode[] = [...folder.files]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((file) => {
        const segs = file.path.split('/');
        return {
          id: `file:${file.path}`,
          kind: 'file' as const,
          name: segs[segs.length - 1] || file.path,
          fullPath: file.path,
          children: [],
          file,
          fileCount: 1,
        };
      });

    return [...folderNodes, ...fileNodes];
  };

  return convert(root);
}

export function collectFolderIds(nodes: FileTreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: FileTreeNode[]) => {
    for (const node of list) {
      if (node.kind === 'folder') {
        ids.push(node.id);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function collectFilePaths(node: FileTreeNode): string[] {
  if (node.kind === 'file' && node.file) {
    return [node.file.path];
  }
  const paths: string[] = [];
  for (const child of node.children) {
    paths.push(...collectFilePaths(child));
  }
  return paths;
}
