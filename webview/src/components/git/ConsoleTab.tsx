import React, { useEffect, useRef } from 'react';
import type { ConsoleEntry } from '@protocol/messages';
import { IconCopy, IconTrash } from '../icons/IdeaIcons';

interface ConsoleTabProps {
  entries: ConsoleEntry[];
  onClear: () => void;
  onCopy: (text: string, label?: string) => void;
}

export const ConsoleTab: React.FC<ConsoleTabProps> = ({ entries, onClear, onCopy }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length]);

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return d.toTimeString().slice(0, 8);
  };

  return (
    <div className="ig-console-root">
      <div className="ig-details-toolbar">
        <span style={{ fontSize: 12, fontWeight: 500, padding: '0 6px' }}>
          Git 命令控制台 ({entries.length})
        </span>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="ig-icon-btn"
          title="复制全部输出"
          disabled={entries.length === 0}
          onClick={() =>
            onCopy(
              entries
                .map((e) => `[${formatTime(e.timestamp)}] ${e.command}\n${e.stdout}\n${e.stderr}`.trim())
                .join('\n\n'),
              '控制台日志'
            )
          }
        >
          <IconCopy />
        </button>
        <button
          type="button"
          className="ig-icon-btn"
          title="清空控制台"
          disabled={entries.length === 0}
          onClick={onClear}
        >
          <IconTrash />
        </button>
      </div>

      <div ref={scrollRef} className="ig-console-body">
        {entries.length === 0 ? (
          <div className="ig-empty-state">执行 Git 操作后，命令及完整输出将实时显示在此处</div>
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className="ig-console-entry">
              <div className="ig-console-cmd">
                <span style={{ color: 'var(--ig-fg-subtle)', fontSize: 11 }}>
                  {formatTime(entry.timestamp)}
                </span>
                <span style={{ color: 'var(--ig-fg-muted)', fontSize: 11 }}>[{entry.repoName}]</span>
                <span>{entry.command}</span>
                <span
                  style={{
                    marginLeft: 'auto',
                    fontSize: 10.5,
                    color: entry.exitCode === 0 ? 'var(--ig-status-added)' : 'var(--ig-status-conflict)',
                  }}
                >
                  {entry.exitCode === 0 ? `OK (${entry.durationMs}ms)` : `EXIT ${entry.exitCode} (${entry.durationMs}ms)`}
                </span>
              </div>
              {entry.stdout && <pre className="ig-console-out">{entry.stdout}</pre>}
              {entry.stderr && <pre className="ig-console-err">{entry.stderr}</pre>}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
