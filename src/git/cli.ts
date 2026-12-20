import { execFile, spawn } from 'node:child_process';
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

  constructor(args: string[], stdout: string, stderr: string, exitCode: number, message?: string) {
    super(message || stderr.trim() || stdout.trim() || `git ${args[0] ?? ''} failed (exit ${exitCode})`);
    this.name = 'GitCommandError';
    this.args = args;
    this.stdout = stdout;
    this.stderr = stderr;
    this.exitCode = exitCode;
  }
}

export type ConsoleListener = (entry: ConsoleEntry) => void;

const MAX_CONSOLE_ENTRIES = 500;
const DEFAULT_MAX_BUFFER = 64 * 1024 * 1024;

export class GitCli {
  private readonly entries: ConsoleEntry[] = [];
  private readonly listeners = new Set<ConsoleListener>();
  private seq = 0;

  onConsoleEntry(listener: ConsoleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getConsoleEntries(): ConsoleEntry[] {
    return [...this.entries];
  }

  clearConsole(): void {
    this.entries.length = 0;
  }

  private recordEntry(
    cwd: string,
    args: string[],
    stdout: string,
    stderr: string,
    exitCode: number,
    durationMs: number
  ): void {
    const entry: ConsoleEntry = {
      id: `cmd-${++this.seq}-${Date.now()}`,
      timestamp: Date.now(),
      repoName: path.basename(cwd) || cwd,
      command: `git ${args.map(formatArgForDisplay).join(' ')}`,
      stdout: truncateOutput(stdout),
      stderr: truncateOutput(stderr),
      exitCode,
      durationMs,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_CONSOLE_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_CONSOLE_ENTRIES);
    }
    for (const listener of this.listeners) {
      listener(entry);
    }
  }

  async exec(args: string[], options: GitExecOptions): Promise<GitExecResult> {
    const started = Date.now();
    const fullArgs = ['-c', 'core.quotepath=false', ...args];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C.UTF-8',
      LANG: 'C.UTF-8',
      ...options.env,
    };

    try {
      const { stdout, stderr } = await execFileAsync('git', fullArgs, {
        cwd: options.cwd,
        env,
        maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
        encoding: 'utf8',
      });
      const durationMs = Date.now() - started;
      if (!options.silent) {
        this.recordEntry(options.cwd, args, stdout, stderr, 0, durationMs);
      }
      return { stdout, stderr, exitCode: 0, durationMs };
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

      if (!options.silent) {
        this.recordEntry(options.cwd, args, stdout, stderr, exitCode, durationMs);
      }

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

  async execWithStdin(args: string[], stdin: string, options: GitExecOptions): Promise<GitExecResult> {
    const started = Date.now();
    const fullArgs = ['-c', 'core.quotepath=false', ...args];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C.UTF-8',
      LANG: 'C.UTF-8',
      ...options.env,
    };

    return new Promise<GitExecResult>((resolve, reject) => {
      const child = spawn('git', fullArgs, { cwd: options.cwd, env });
      const outChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];

      child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
      child.on('error', (err) => {
        const durationMs = Date.now() - started;
        if (!options.silent) {
          this.recordEntry(options.cwd, args, '', err.message, 1, durationMs);
        }
        reject(new GitCommandError(args, '', err.message, 1, err.message));
      });
      child.on('close', (code) => {
        const durationMs = Date.now() - started;
        const exitCode = code ?? 1;
        const stdout = Buffer.concat(outChunks).toString('utf8');
        const stderr = Buffer.concat(errChunks).toString('utf8');
        if (!options.silent) {
          this.recordEntry(options.cwd, args, stdout, stderr, exitCode, durationMs);
        }
        if (exitCode !== 0 && !options.allowNonZero) {
          reject(new GitCommandError(args, stdout, stderr, exitCode));
          return;
        }
        resolve({ stdout, stderr, exitCode, durationMs });
      });

      child.stdin.write(stdin, 'utf8');
      child.stdin.end();
    });
  }
}

function formatArgForDisplay(arg: string): string {
  if (/[\s"'$`\\]/.test(arg)) {
    return JSON.stringify(arg);
  }
  return arg;
}

function truncateOutput(text: string): string {
  const MAX_LEN = 12000;
  if (text.length <= MAX_LEN) {
    return text.trimEnd();
  }
  return `${text.slice(0, MAX_LEN)}\n... (truncated ${text.length - MAX_LEN} chars)`;
}

export function getGitErrorMessage(error: unknown, fallback = 'Git command failed'): string {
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
