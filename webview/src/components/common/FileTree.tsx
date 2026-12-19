import React, { useMemo, useState } from 'react';
import type { ChangedFile } from '@protocol/messages';
import { buildFileTree, collectFilePaths, collectFolderIds, type FileTreeNode } from '../../utils/fileTree';
import { IconChevronDown, IconChevronRight, IconFile, IconFolder } from '../icons/IdeaIcons';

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
  renderFileActions?: (file: ChangedFile, index: number) => React.ReactNode;
  emptyText?: string;
  expandSignal?: number;
  collapseSignal?: number;
}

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
  renderFileActions,
  emptyText = '没有更改的文件',
  expandSignal,
  collapseSignal,
}) => {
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
    const indent = 6 + depth * 14;

    if (node.kind === 'folder') {
      const isCollapsed = collapsedIds.has(node.id);
      const descendantPaths = showCheckboxes ? collectFilePaths(node) : [];
      const checkedCount =
        showCheckboxes && checkedPaths
          ? descendantPaths.filter((p) => checkedPaths.has(p)).length
          : 0;
      const allChecked = descendantPaths.length > 0 && checkedCount === descendantPaths.length;
      const someChecked = checkedCount > 0 && !allChecked;

      return (
        <React.Fragment key={node.id}>
          <div
            className="ig-tree-row"
            style={{ paddingLeft: indent }}
            onClick={() => toggleFolder(node.id)}
          >
            <span className="ig-tree-chevron">
              {isCollapsed ? <IconChevronRight size={12} /> : <IconChevronDown size={12} />}
            </span>
            {showCheckboxes && (
              <input
                type="checkbox"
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
            <IconFolder size={14} color="var(--ig-fg-muted)" />
            <span className="ig-tree-name">{node.name}</span>
            <span className="ig-tree-dir-hint">{node.fileCount}</span>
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

    return (
      <div
        key={node.id}
        className={`ig-tree-row${isSelected ? ' selected' : ''}`}
        style={{ paddingLeft: indent + (groupByDirectory ? 14 : 4) }}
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
            checked={Boolean(checkedPaths?.has(file.path))}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onToggleCheck?.([file.path], e.target.checked)}
          />
        )}
        <IconFile size={13} className={`ig-file-${file.status}`} />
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
          {renderFileActions?.(file, idx)}
        </span>
      </div>
    );
  };

  return <div className="ig-file-tree">{tree.map((node) => renderNode(node, 0))}</div>;
};
