import { execFile, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConsoleEntry } from '../protocol/messages';

const execFileAsync = promisify(execFile);

export interface GitExecOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  maxBuffer?: number;
  silent?: boolean;
  allowNonZero?: boolean;
  signal?: AbortSignal;
  onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
  displayCommand?: string;
}

export interface GitExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export class GitCommandError extends Error {
  readonly args: string[];
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly cancelled: boolean;

  constructor(
    args: string[],
    stdout: string,
    stderr: string,
    exitCode: number,
    message?: string,
    cancelled = false
  ) {
    super(
      message ||
        stderr.trim() ||
        stdout.trim() ||
        `git ${args[0] ?? ''} failed (exit ${exitCode})`
    );
    this.name = cancelled ? 'GitCommandCancelledError' : 'GitCommandError';
    this.args = args;
    this.stdout = stdout;
    this.stderr = stderr;
    this.exitCode = exitCode;
    this.cancelled = cancelled;
  }
}

export class GitCommandCancelledError extends GitCommandError {
  constructor(args: string[], stdout = '', stderr = '', message = '操作已强制中止') {
    super(args, stdout, stderr, 130, message, true);
    this.name = 'GitCommandCancelledError';
  }
}

export function isGitCommandCancelledError(error: unknown): boolean {
  if (error instanceof GitCommandCancelledError) {
    return true;
  }
  if (error instanceof GitCommandError && error.cancelled) {
    return true;
  }
  return error instanceof Error && error.name === 'AbortError';
}

export type ConsoleListener = (entry: ConsoleEntry) => void;
export type OutputChunkListener = (info: {
  id: string;
  repoName: string;
  command: string;
  stream: 'stdout' | 'stderr' | 'lifecycle';
  text: string;
}) => void;

const MAX_CONSOLE_ENTRIES = 500;
const DEFAULT_MAX_BUFFER = 64 * 1024 * 1024;
const MAX_DISPLAY_CHARS = 64_000;
const STREAM_EMIT_INTERVAL_MS = 55;

const ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const ANSI_SINGLE_RE = /\x1b[@-Z\\-_]/g;

export function stripAnsiCodes(text: string): string {
  return text
    .replace(ANSI_OSC_RE, '')
    .replace(ANSI_CSI_RE, '')
    .replace(ANSI_SINGLE_RE, '');
}

/**
 * Incremental terminal text buffer that strips ANSI codes, applies `\r`
 * in-place line overwrites cleanly (for git progress & hook spinners),
 * and retains the latest `maxChars` tail so long hook logs stay live.
 */
export class TerminalOutputBuffer {
  private lines: string[] = [''];
  private totalChars = 0;
  private pendingCR = false;
  private truncated = false;

  constructor(private readonly maxChars = MAX_DISPLAY_CHARS) {}

  append(rawChunk: string): string {
    const cleaned = stripAnsiCodes(rawChunk);
    if (!cleaned) {
      return '';
    }

    const tokens = cleaned.split(/(\r\n|\r|\n)/);
    for (const tok of tokens) {
      if (!tok) {
        continue;
      }
      if (tok === '\r\n' || tok === '\n') {
        this.pendingCR = false;
        this.lines.push('');
        this.totalChars += 1;
      } else if (tok === '\r') {
        this.pendingCR = true;
      } else {
        if (this.pendingCR) {
          const prevLen = this.lines[this.lines.length - 1].length;
          this.totalChars -= prevLen;
          this.lines[this.lines.length - 1] = '';
          this.pendingCR = false;
        }
        this.lines[this.lines.length - 1] += tok;
        this.totalChars += tok.length;
      }
    }

    while (this.totalChars > this.maxChars && this.lines.length > 1) {
      const removed = this.lines.shift()!;
      this.totalChars -= removed.length + 1;
      this.truncated = true;
    }

    if (this.lines.length === 1 && this.lines[0].length > this.maxChars) {
      this.lines[0] = this.lines[0].slice(-this.maxChars);
      this.totalChars = this.lines[0].length;
      this.truncated = true;
    }

    return cleaned;
  }

  toString(): string {
    const body = this.lines.join('\n').trimEnd();
    if (!body) {
      return '';
    }
    return this.truncated ? `... (早期日志已截断，仅保留最新输出)\n${body}` : body;
  }
}

/**
 * Force-terminates a spawned git process AND its entire subprocess tree
 * (including pre-push / pre-commit hooks, shells, test runners, build tools).
 */
export function killProcessTree(child: ChildProcess, forceImmediate = false): void {
  const pid = child.pid;
  if (!pid) {
    return;
  }

  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      killer.unref();
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // already exited
      }
    }
    return;
  }

  // On POSIX (macOS/Linux), child was spawned with detached: true so PGID === pid.
  // Negative PID signals the entire process group (git + hook shell + all descendants).
  const sendToGroup = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        child.kill(sig);
      } catch {
        // already exited
      }
    }
  };

  if (forceImmediate) {
    sendToGroup('SIGKILL');
    return;
  }

  sendToGroup('SIGTERM');
  const killTimer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      sendToGroup('SIGKILL');
    }
  }, 250);
  killTimer.unref();
  child.once('exit', () => clearTimeout(killTimer));
}

interface ActiveCommandHandle {
  child: ChildProcess;
  cancel: (forceImmediate?: boolean) => void;
}

export class GitCli {
  private readonly entries: ConsoleEntry[] = [];
  private readonly listeners = new Set<ConsoleListener>();
  private readonly chunkListeners = new Set<OutputChunkListener>();
  private readonly runningCommands = new Map<string, ActiveCommandHandle>();
  private seq = 0;

  onConsoleEntry(listener: ConsoleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onOutputChunk(listener: OutputChunkListener): () => void {
    this.chunkListeners.add(listener);
    return () => this.chunkListeners.delete(listener);
  }

  getConsoleEntries(): ConsoleEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  clearConsole(): void {
    // Keep currently-running entries visible so the user can still watch or kill them
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i].status !== 'running') {
        this.entries.splice(i, 1);
      }
    }
  }

  killCommand(id: string): boolean {
    const active = this.runningCommands.get(id);
    if (!active) {
      return false;
    }
    active.cancel(false);
    return true;
  }

  killAllRunning(): void {
    for (const active of this.runningCommands.values()) {
      active.cancel(true);
    }
    this.runningCommands.clear();
  }

  hasRunningCommands(): boolean {
    return this.runningCommands.size > 0;
  }

  /**
   * Records a synthetic console entry for non-CLI mutating actions
   * (e.g. IDEA shelf patch writes or deleting untracked files from disk).
   */
  recordSyntheticEntry(
    cwd: string,
    command: string,
    output: string,
    exitCode = 0
  ): ConsoleEntry {
    const entry: ConsoleEntry = {
      id: `cmd-${++this.seq}-${Date.now()}`,
      timestamp: Date.now(),
      repoName: path.basename(cwd) || cwd,
      command,
      stdout: exitCode === 0 ? output.trimEnd() : '',
      stderr: exitCode !== 0 ? output.trimEnd() : '',
      output: output.trimEnd(),
      exitCode,
      durationMs: 0,
      status: exitCode === 0 ? 'success' : 'error',
    };
    this.pushEntry(entry);
    this.emitEntry(entry);
    this.emitChunk({
      id: entry.id,
      repoName: entry.repoName,
      command: entry.command,
      stream: 'lifecycle',
      text: `[${entry.repoName}] $ ${entry.command}${entry.output ? `\n${entry.output}` : ''}`,
    });
    return entry;
  }

  private pushEntry(entry: ConsoleEntry): void {
    this.entries.push(entry);
    if (this.entries.length > MAX_CONSOLE_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_CONSOLE_ENTRIES);
    }
  }

  private emitEntry(entry: ConsoleEntry): void {
    const snapshot: ConsoleEntry = { ...entry };
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private emitChunk(info: Parameters<OutputChunkListener>[0]): void {
    for (const listener of this.chunkListeners) {
      listener(info);
    }
  }

  private buildEnv(extraEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_FLUSH: '1',
      PYTHONUNBUFFERED: '1',
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      LC_ALL: 'C.UTF-8',
      LANG: 'C.UTF-8',
      ...extraEnv,
    };
  }

  async exec(args: string[], options: GitExecOptions): Promise<GitExecResult> {
    // Fast path for pure silent background queries without cancellation or streaming callbacks
    if (options.silent && !options.signal && !options.onOutput) {
      return this.execSilentFast(args, options);
    }
    return this.runStreamingSpawn(args, undefined, options);
  }

  private async execSilentFast(args: string[], options: GitExecOptions): Promise<GitExecResult> {
    const started = Date.now();
    const fullArgs = ['-c', 'core.quotepath=false', ...args];
    const env = this.buildEnv(options.env);

    try {
      const { stdout, stderr } = await execFileAsync('git', fullArgs, {
        cwd: options.cwd,
        env,
        maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
        encoding: 'utf8',
      });
      return { stdout, stderr, exitCode: 0, durationMs: Date.now() - started };
    } catch (error) {
      const durationMs = Date.now() - started;
      const err = error as NodeJS.ErrnoException & {
        stdout?: string;
        stderr?: string;
        code?: number | string;
      };
      const stdout = typeof err.stdout === 'string' ? err.stdout : '';
      const stderr = typeof err.stderr === 'string' ? err.stderr : (err.message ?? '');
      const exitCode = typeof err.code === 'number' ? err.code : 1;

      if (options.allowNonZero) {
        return { stdout, stderr, exitCode, durationMs };
      }
      throw new GitCommandError(args, stdout, stderr, exitCode);
    }
  }

  async execBuffer(args: string[], options: GitExecOptions): Promise<Buffer> {
    const fullArgs = ['-c', 'core.quotepath=false', ...args];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      ...options.env,
    };
    const { stdout } = await execFileAsync('git', fullArgs, {
      cwd: options.cwd,
      env,
      maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
      encoding: 'buffer',
    });
    return stdout;
  }

  async execWithStdin(
    args: string[],
    stdin: string,
    options: GitExecOptions
  ): Promise<GitExecResult> {
    return this.runStreamingSpawn(args, stdin, options);
  }

  private runStreamingSpawn(
    args: string[],
    stdin: string | undefined,
    options: GitExecOptions
  ): Promise<GitExecResult> {
    const started = Date.now();
    const fullArgs = ['-c', 'core.quotepath=false', ...args];
    const env = this.buildEnv(options.env);
    const repoName = path.basename(options.cwd) || options.cwd;
    const commandLabel =
      options.displayCommand || `git ${args.map(formatArgForDisplay).join(' ')}`;

    if (options.signal?.aborted) {
      return Promise.reject(new GitCommandCancelledError(args));
    }

    let entry: ConsoleEntry | undefined;
    if (!options.silent) {
      entry = {
        id: `cmd-${++this.seq}-${Date.now()}`,
        timestamp: started,
        repoName,
        command: commandLabel,
        stdout: '',
        stderr: '',
        output: '',
        exitCode: -1,
        durationMs: 0,
        status: 'running',
      };
      this.pushEntry(entry);
      this.emitEntry(entry);
      this.emitChunk({
        id: entry.id,
        repoName,
        command: commandLabel,
        stream: 'lifecycle',
        text: `[${repoName}] $ ${commandLabel}`,
      });
    }

    return new Promise<GitExecResult>((resolve, reject) => {
      const useDetachedGroup = process.platform !== 'win32';
      const child = spawn('git', fullArgs, {
        cwd: options.cwd,
        env,
        detached: useDetachedGroup,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const outChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      const outBuf = new TerminalOutputBuffer();
      const errBuf = new TerminalOutputBuffer();
      const combinedBuf = new TerminalOutputBuffer();

      let settled = false;
      let cancelled = false;
      let emitTimer: ReturnType<typeof setTimeout> | undefined;
      let forceSettleTimer: ReturnType<typeof setTimeout> | undefined;

      const syncEntryFields = () => {
        if (!entry) {
          return;
        }
        entry.stdout = outBuf.toString();
        entry.stderr = errBuf.toString();
        entry.output = combinedBuf.toString();
        entry.durationMs = Date.now() - started;
      };

      const scheduleEmit = () => {
        if (!entry || emitTimer) {
          return;
        }
        emitTimer = setTimeout(() => {
          emitTimer = undefined;
          if (!settled && entry) {
            syncEntryFields();
            this.emitEntry(entry);
          }
        }, STREAM_EMIT_INTERVAL_MS);
      };

      const cleanupListeners = () => {
        if (emitTimer) {
          clearTimeout(emitTimer);
          emitTimer = undefined;
        }
        if (forceSettleTimer) {
          clearTimeout(forceSettleTimer);
          forceSettleTimer = undefined;
        }
        if (entry) {
          this.runningCommands.delete(entry.id);
        }
        if (options.signal) {
          options.signal.removeEventListener('abort', onSignalAbort);
        }
      };

      const finalize = (code: number | null, errObj?: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanupListeners();

        const durationMs = Date.now() - started;
        const rawStdout = Buffer.concat(outChunks).toString('utf8');
        const rawStderr = errObj
          ? `${Buffer.concat(errChunks).toString('utf8')}\n${errObj.message}`.trim()
          : Buffer.concat(errChunks).toString('utf8');

        if (cancelled) {
          combinedBuf.append('\n[IDEA Git] 已强制中止命令及关联的 Git Hook 子进程。\n');
        }

        const exitCode = cancelled ? 130 : (code ?? 1);

        if (entry) {
          syncEntryFields();
          entry.durationMs = durationMs;
          entry.exitCode = exitCode;
          entry.status = cancelled ? 'cancelled' : exitCode === 0 ? 'success' : 'error';
          this.emitEntry(entry);
          this.emitChunk({
            id: entry.id,
            repoName,
            command: commandLabel,
            stream: 'lifecycle',
            text: `[${repoName}] ${cancelled ? 'CANCELLED' : exitCode === 0 ? 'OK' : `EXIT ${exitCode}`} (${durationMs}ms)`,
          });
        }

        if (cancelled) {
          reject(
            new GitCommandCancelledError(
              args,
              rawStdout,
              rawStderr,
              '操作已强制中止（Git 命令及相关 Hook 进程已终止）'
            )
          );
          return;
        }

        if (errObj) {
          reject(new GitCommandError(args, rawStdout, rawStderr, 1, errObj.message));
          return;
        }

        if (exitCode !== 0 && !options.allowNonZero) {
          reject(new GitCommandError(args, rawStdout, rawStderr, exitCode));
          return;
        }

        resolve({ stdout: rawStdout, stderr: rawStderr, exitCode, durationMs });
      };

      const cancelProcess = (forceImmediate = false) => {
        if (settled || cancelled) {
          return;
        }
        cancelled = true;
        killProcessTree(child, forceImmediate);

        // Guard against any lingering pipe FD preventing 'close' after SIGKILL
        forceSettleTimer = setTimeout(() => {
          if (!settled) {
            killProcessTree(child, true);
            try {
              child.stdout?.destroy();
              child.stderr?.destroy();
              child.stdin?.destroy();
            } catch {
              // ignore
            }
            finalize(130);
          }
        }, forceImmediate ? 250 : 600);
        forceSettleTimer.unref();
      };

      const onSignalAbort = () => cancelProcess(false);

      if (options.signal) {
        options.signal.addEventListener('abort', onSignalAbort, { once: true });
      }
      if (entry) {
        this.runningCommands.set(entry.id, { child, cancel: cancelProcess });
      }

      const handleData = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
        if (stream === 'stdout') {
          outChunks.push(chunk);
        } else {
          errChunks.push(chunk);
        }

        const text = chunk.toString('utf8');
        if (stream === 'stdout') {
          outBuf.append(text);
        } else {
          errBuf.append(text);
        }
        const cleaned = combinedBuf.append(text);

        if (cleaned) {
          options.onOutput?.(cleaned, stream);
          if (entry) {
            this.emitChunk({
              id: entry.id,
              repoName,
              command: commandLabel,
              stream,
              text: cleaned,
            });
          }
        }
        scheduleEmit();
      };

      child.stdout?.on('data', (chunk: Buffer) => handleData('stdout', chunk));
      child.stderr?.on('data', (chunk: Buffer) => handleData('stderr', chunk));

      child.on('error', (err) => {
        finalize(1, err);
      });

      child.on('close', (code) => {
        finalize(code);
      });

      if (stdin !== undefined) {
        child.stdin?.write(stdin, 'utf8');
      }
      child.stdin?.end();
    });
  }
}

function formatArgForDisplay(arg: string): string {
  if (/[\s"'$`\\]/.test(arg)) {
    return JSON.stringify(arg);
  }
  return arg;
}

export function getGitErrorMessage(error: unknown, fallback = 'Git command failed'): string {
  if (
    error instanceof GitCommandCancelledError ||
    (error instanceof GitCommandError && error.cancelled)
  ) {
    return error.message || '操作已强制中止';
  }
  if (error instanceof GitCommandError) {
    return error.stderr.trim() || error.stdout.trim() || error.message || fallback;
  }
  if (error instanceof Error) {
    return error.message || fallback;
  }
  return String(error || fallback);
}

export function isUntrackedOverwriteError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    text.includes('untracked working tree files would be overwritten') ||
    text.includes('未跟踪的文件将会因为检出操作而被覆盖')
  );
}

export function isLocalChangesOverwriteError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    text.includes('Your local changes to the following files would be overwritten') ||
    text.includes('您对下列文件的本地修改将被') ||
    text.includes('Please commit your changes or stash them before you') ||
    text.includes('Please commit or stash them') ||
    text.includes('You have unstaged changes') ||
    text.includes('Your index contains uncommitted changes') ||
    text.includes('cannot pull with rebase') ||
    text.includes('cannot rebase:') ||
    text.includes('请在合并前提交或储藏您的修改') ||
    text.includes('would be overwritten by merge')
  );
}

export function isMergeConflictError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    text.includes('CONFLICT') ||
    text.includes('Automatic merge failed') ||
    text.includes('Merge conflict') ||
    text.includes('could not apply') ||
    text.includes('Applying autostash resulted in conflicts') ||
    text.includes('合并冲突') ||
    text.includes('自动合并失败') ||
    text.includes('fix conflicts')
  );
}

export function isRebaseNoChangesError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    text.includes("No changes - did you forget to use 'git add'?") ||
    text.includes('The previous cherry-pick is now empty') ||
    text.includes('nothing to commit, working tree clean')
  );
}

export function isRemoteRefMissingError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    /remote ref does not exist/i.test(text) ||
    /couldn't find remote ref/i.test(text) ||
    /dst refspec .* does not match any/i.test(text) ||
    text.includes('远程引用不存在') ||
    text.includes('无法找到远程引用')
  );
}

export function isNetworkError(error: unknown): boolean {
  const text = getGitErrorMessage(error, '');
  return (
    /Could not resolve host/i.test(text) ||
    /Could not resolve hostname/i.test(text) ||
    /Could not read from remote repository/i.test(text) ||
    /Failed to connect/i.test(text) ||
    /Connection timed out/i.test(text) ||
    /Operation timed out/i.test(text) ||
    /Connection refused/i.test(text) ||
    /Connection reset/i.test(text) ||
    /Network is unreachable/i.test(text) ||
    /No route to host/i.test(text) ||
    /Temporary failure in name resolution/i.test(text) ||
    /nodename nor servname provided/i.test(text) ||
    /Unable to access/i.test(text) ||
    /does not appear to be a git repository/i.test(text) ||
    text.includes('无法解析主机') ||
    text.includes('无法连接到') ||
    text.includes('网络连接不可达')
  );
}

export function parseUntrackedOverwriteFiles(error: unknown): string[] {
  const text = getGitErrorMessage(error, '');
  const files: string[] = [];
  let collecting = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      line.includes('untracked working tree files would be overwritten') ||
      line.includes('未跟踪的文件将会因为检出操作而被覆盖')
    ) {
      collecting = true;
      continue;
    }
    if (!collecting || !line) {
      continue;
    }
    if (
      line.startsWith('Please ') ||
      line.startsWith('Aborting') ||
      line.startsWith('请') ||
      line.startsWith('正在终止')
    ) {
      break;
    }
    files.push(line.replace(/^"|"$/g, ''));
  }
  return files;
}
