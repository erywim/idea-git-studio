import React, { useEffect, useMemo, useRef } from 'react';
import type { ConsoleEntry } from '@protocol/messages';
import { IconClose, IconCopy, IconTrash } from '../icons/IdeaIcons';

interface ConsoleTabProps {
  entries: ConsoleEntry[];
  onClear: () => void;
  onCopy: (text: string, label?: string) => void;
  onKillCommand: (id: string) => void;
}

export const ConsoleTab: React.FC<ConsoleTabProps> = ({
  entries,
  onClear,
  onCopy,
  onKillCommand,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  const runningCount = useMemo(
    () => entries.filter((e) => e.status === 'running').length,
    [entries]
  );

  // Trigger auto-scroll on new entries AND on streaming output growth
  const streamSignature = useMemo(() => {
    const last = entries[entries.length - 1];
    if (!last) {
      return '0';
    }
    return `${entries.length}:${last.id}:${last.status ?? ''}:${(last.output ?? '').length}:${last.stdout.length}:${last.stderr.length}`;
  }, [entries]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [streamSignature]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 48;
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return d.toTimeString().slice(0, 8);
  };

  const getCombinedText = (entry: ConsoleEntry) => {
    if (entry.output !== undefined && entry.output.length > 0) {
      return entry.output;
    }
    return [entry.stdout, entry.stderr].filter(Boolean).join('\n');
  };

  return (
    <div className="ig-console-root">
      <div className="ig-details-toolbar">
        <span style={{ fontSize: 12, fontWeight: 500, padding: '0 6px' }}>
          Git 命令控制台 ({entries.length})
        </span>
        {runningCount > 0 && (
          <span className="ig-console-running-pill">
            <span className="ig-console-running-dot" />
            {runningCount} 项执行中
          </span>
        )}
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="ig-icon-btn"
          title="复制全部输出"
          disabled={entries.length === 0}
          onClick={() =>
            onCopy(
              entries
                .map((e) => {
                  const body = getCombinedText(e);
                  return `[${formatTime(e.timestamp)}] [${e.repoName}] ${e.command}${body ? `\n${body}` : ''}`;
                })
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
          title="清空已完成日志"
          disabled={entries.length === 0 || entries.length === runningCount}
          onClick={onClear}
        >
          <IconTrash />
        </button>
      </div>

      <div ref={scrollRef} className="ig-console-body" onScroll={handleScroll}>
        {entries.length === 0 ? (
          <div className="ig-empty-state">执行 Git 操作后，命令及完整输出（含 Git Hook 实时日志）将立即显示在此处</div>
        ) : (
          entries.map((entry) => {
            const status =
              entry.status ?? (entry.exitCode === 0 ? 'success' : 'error');
            const isRunning = status === 'running';
            const isCancelled = status === 'cancelled';
            const isError = status === 'error';
            const combinedOutput = getCombinedText(entry);

            return (
              <div
                key={entry.id}
                className={`ig-console-entry${isRunning ? ' running' : ''}${isCancelled ? ' cancelled' : ''}`}
              >
                <div className="ig-console-cmd">
                  <span style={{ color: 'var(--ig-fg-subtle)', fontSize: 11, flexShrink: 0 }}>
                    {formatTime(entry.timestamp)}
                  </span>
                  <span style={{ color: 'var(--ig-fg-muted)', fontSize: 11, flexShrink: 0 }}>
                    [{entry.repoName}]
                  </span>
                  <span className="ig-console-cmd-text">{entry.command}</span>
                  <div className="ig-console-cmd-right">
                    {isRunning ? (
                      <>
                        <span className="ig-console-status running">
                          <span className="ig-console-running-dot" />
                          运行中...
                        </span>
                        <button
                          type="button"
                          className="ig-console-kill-btn"
                          title="强制终止此命令及关联的 Git Hook 子进程"
                          onClick={() => onKillCommand(entry.id)}
                        >
                          <IconClose size={11} />
                          <span>终止</span>
                        </button>
                      </>
                    ) : isCancelled ? (
                      <span className="ig-console-status cancelled">
                        已中止 ({entry.durationMs}ms)
                      </span>
                    ) : isError ? (
                      <span className="ig-console-status error">
                        EXIT {entry.exitCode} ({entry.durationMs}ms)
                      </span>
                    ) : (
                      <span className="ig-console-status ok">
                        OK ({entry.durationMs}ms)
                      </span>
                    )}
                  </div>
                </div>

                {combinedOutput ? (
                  <pre className={isError ? 'ig-console-err' : 'ig-console-out'}>
                    {combinedOutput}
                  </pre>
                ) : isRunning ? (
                  <div className="ig-console-waiting">正在执行，等待输出...</div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
