import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangedFile, FileStatusCode } from '@protocol/messages';
import { buildFileTree, collectFilePaths, collectFolderIds, type FileTreeNode } from '../../utils/fileTree';
import { FileTypeIcon } from '../icons/FileTypeIcon';
import { IconChevronDown, IconChevronRight, IconFolder } from '../icons/IdeaIcons';

interface FileTreeProps {
  files: ChangedFile[];
  groupByDirectory: boolean;
  compactMiddlePackages?: boolean;
  selectedPath?: string;
  showCheckboxes?: boolean;
  checkedPaths?: Set<string>;
  onToggleCheck?: (paths: string[], checked: boolean) => void;
  onSelectFile: (file: ChangedFile, index: number) => void;
  onClickFile?: (file: ChangedFile, index: number) => void;
  onDoubleClickFile?: (file: ChangedFile, index: number) => void;
  onContextMenuFile?: (e: React.MouseEvent, file: ChangedFile, index: number) => void;
  onContextMenuFolder?: (e: React.MouseEvent, folderLabel: string, descendantPaths: string[]) => void;
  renderFileActions?: (file: ChangedFile, index: number) => React.ReactNode;
  emptyText?: string;
  expandSignal?: number;
  collapseSignal?: number;
  variant?: 'default' | 'commit';
  showStatusBadge?: boolean;
  formatFileCount?: (count: number) => string;
}

const STATUS_TOOLTIPS: Record<FileStatusCode, string> = {
  M: '已修改 (Modified)',
  A: '已新增 (Added)',
  D: '已删除 (Deleted)',
  R: '已重命名 (Renamed)',
  C: '已复制 (Copied)',
  T: '类型变更 (Type Changed)',
  U: '合并冲突 (Conflicted)',
  '?': '未跟踪 (Untracked)',
};

export const FileTree: React.FC<FileTreeProps> = ({
  files,
  groupByDirectory,
  compactMiddlePackages = true,
  selectedPath,
  showCheckboxes = false,
  checkedPaths,
  onToggleCheck,
  onSelectFile,
  onClickFile,
  onDoubleClickFile,
  onContextMenuFile,
  onContextMenuFolder,
  renderFileActions,
  emptyText = '没有更改的文件',
  expandSignal,
  collapseSignal,
  variant = 'default',
  showStatusBadge,
  formatFileCount,
}) => {
  const isCommitVariant = variant === 'commit';
  const displayStatusBadge = showStatusBadge ?? isCommitVariant;

  const tree = useMemo(
    () => buildFileTree(files, { groupByDirectory, compactMiddlePackages }),
    [files, groupByDirectory, compactMiddlePackages]
  );

  const fileIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    files.forEach((f, idx) => map.set(f.path, idx));
    return map;
  }, [files]);

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (expandSignal) {
      setCollapsedIds(new Set());
    }
  }, [expandSignal]);

  React.useEffect(() => {
    if (collapseSignal) {
      setCollapsedIds(new Set(collectFolderIds(tree)));
    }
  }, [collapseSignal, tree]);

  // Auto-expand ancestor folders and scroll selected file into view (e.g. when locating from Blame)
  useEffect(() => {
    if (!selectedPath) {
      return;
    }
    const ancestorIds: string[] = [];
    const findAncestors = (nodes: FileTreeNode[]): boolean => {
      for (const n of nodes) {
        if (n.kind === 'file' && n.file?.path === selectedPath) {
          return true;
        }
        if (n.kind === 'folder' && findAncestors(n.children)) {
          ancestorIds.push(n.id);
          return true;
        }
      }
      return false;
    };
    if (findAncestors(tree) && ancestorIds.length > 0) {
      setCollapsedIds((prev) => {
        if (!ancestorIds.some((id) => prev.has(id))) {
          return prev;
        }
        const next = new Set(prev);
        for (const id of ancestorIds) {
          next.delete(id);
        }
        return next;
      });
    }
    requestAnimationFrame(() => {
      const selectedEl = rootRef.current?.querySelector('.ig-tree-file-row.selected');
      selectedEl?.scrollIntoView({ block: 'nearest' });
    });
  }, [selectedPath, tree]);

  const toggleFolder = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  if (files.length === 0) {
    return <div className="ig-empty-state">{emptyText}</div>;
  }

  const renderNode = (node: FileTreeNode, depth: number): React.ReactNode => {
    const step = isCommitVariant ? (showCheckboxes ? 20 : 18) : 14;
    const basePad = isCommitVariant ? 10 : 6;
    const indent = basePad + depth * step;

    if (node.kind === 'folder') {
      const isCollapsed = collapsedIds.has(node.id);
      const descendantPaths =
        showCheckboxes || onContextMenuFolder ? collectFilePaths(node) : [];
      const checkedCount =
        showCheckboxes && checkedPaths
          ? descendantPaths.filter((p) => checkedPaths.has(p)).length
          : 0;
      const allChecked = descendantPaths.length > 0 && checkedCount === descendantPaths.length;
      const someChecked = checkedCount > 0 && !allChecked;

      return (
        <React.Fragment key={node.id}>
          <div
            className="ig-tree-row ig-tree-folder-row"
            style={{ paddingLeft: indent }}
            onClick={() => toggleFolder(node.id)}
            onContextMenu={(e) => {
              if (!onContextMenuFolder) {
                return;
              }
              e.preventDefault();
              onContextMenuFolder(e, node.name, descendantPaths);
            }}
          >
            <span className="ig-tree-chevron">
              {isCollapsed ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
            </span>
            {showCheckboxes && (
              <input
                type="checkbox"
                className="ig-checkbox"
                checked={allChecked}
                ref={(el) => {
                  if (el) {
                    el.indeterminate = someChecked;
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onToggleCheck?.(descendantPaths, e.target.checked)}
              />
            )}
            <IconFolder size={isCommitVariant ? 15 : 14} color="var(--ig-fg-muted)" />
            <span className="ig-tree-name ig-tree-folder-name">{node.name}</span>
            <span className="ig-tree-dir-hint ig-tree-folder-count">
              {formatFileCount ? formatFileCount(node.fileCount) : node.fileCount}
            </span>
          </div>
          {!isCollapsed && node.children.map((ch) => renderNode(ch, depth + 1))}
        </React.Fragment>
      );
    }

    const file = node.file!;
    const idx = fileIndexMap.get(file.path) ?? 0;
    const isSelected = selectedPath === file.path;
    const lastSlash = file.path.lastIndexOf('/');
    const dirHint = !groupByDirectory && lastSlash > 0 ? file.path.slice(0, lastSlash) : '';
    const fileIndent = isCommitVariant
      ? groupByDirectory
        ? (showCheckboxes ? 30 : 28) + depth * step
        : showCheckboxes
          ? 28
          : 26
      : indent + (groupByDirectory ? 14 : 4);

    const actionsNode = renderFileActions?.(file, idx);

    return (
      <div
        key={node.id}
        className={`ig-tree-row ig-tree-file-row${isSelected ? ' selected' : ''}`}
        style={{ paddingLeft: fileIndent }}
        title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        onClick={() => {
          onSelectFile(file, idx);
          onClickFile?.(file, idx);
        }}
        onDoubleClick={() => onDoubleClickFile?.(file, idx)}
        onContextMenu={(e) => {
          if (onContextMenuFile) {
            e.preventDefault();
            onSelectFile(file, idx);
            onContextMenuFile(e, file, idx);
          }
        }}
      >
        {showCheckboxes && (
          <input
            type="checkbox"
            className="ig-checkbox"
            checked={Boolean(checkedPaths?.has(file.path))}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onToggleCheck?.([file.path], e.target.checked)}
          />
        )}
        <FileTypeIcon fileName={node.name} size={isCommitVariant ? 15 : 14} />
        <span className={`ig-tree-name ig-file-${file.status}`}>{node.name}</span>
        {file.oldPath && (
          <span className="ig-tree-dir-hint">← {file.oldPath.split('/').pop()}</span>
        )}
        {dirHint && <span className="ig-tree-dir-hint">{dirHint}</span>}
        <span className="ig-tree-stat">
          {file.additions !== undefined && file.additions > 0 && (
            <span className="ig-stat-add">+{file.additions}</span>
          )}
          {file.deletions !== undefined && file.deletions > 0 && (
            <span className="ig-stat-del">-{file.deletions}</span>
          )}
          {actionsNode && <span className="ig-tree-row-actions">{actionsNode}</span>}
          {displayStatusBadge && (
            <span
              className={`ig-tree-status-badge ig-file-${file.status}`}
              title={STATUS_TOOLTIPS[file.status]}
            >
              {file.status}
            </span>
          )}
        </span>
      </div>
    );
  };

  return (
    <div ref={rootRef} className={`ig-file-tree${isCommitVariant ? ' ig-file-tree-commit' : ''}`}>
      {tree.map((node) => renderNode(node, 0))}
    </div>
  );
};
