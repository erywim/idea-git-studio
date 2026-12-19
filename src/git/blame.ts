import { GitCli } from './cli';

export interface BlameLineInfo {
  lineNumber: number; // 1-based
  hash: string;
  shortHash: string;
  isUncommitted: boolean;
  author: string;
  authorMail: string;
  authorTime: number; // unix seconds
  summary: string;
  previousHash?: string;
  filename: string;
  ageBucket: number; // 0 (oldest) .. 7 (newest)
  isGroupStart: boolean;
}

const ZERO_HASH = '0000000000000000000000000000000000000000';

/**
 * Parses `git blame --line-porcelain` output into rich per-line annotations
 * with IDEA-style age heat buckets (0..7) and commit-group start markers.
 */
export function parseBlamePorcelain(stdout: string): BlameLineInfo[] {
  if (!stdout) {
    return [];
  }

  const lines = stdout.split(/\r?\n/);
  const result: BlameLineInfo[] = [];

  interface CommitMeta {
    author: string;
    authorMail: string;
    authorTime: number;
    summary: string;
    previousHash?: string;
    filename: string;
  }

  const commitCache = new Map<string, CommitMeta>();
  let i = 0;

  while (i < lines.length) {
    const header = lines[i];
    const headerMatch = header.match(/^([0-9a-f]{40})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/);
    if (!headerMatch) {
      i++;
      continue;
    }

    const hash = headerMatch[1];
    const finalLine = Number(headerMatch[3]);
    i++;

    const meta: CommitMeta = commitCache.get(hash) ?? {
      author: '',
      authorMail: '',
      authorTime: 0,
      summary: '',
      filename: '',
    };

    while (i < lines.length && !lines[i].startsWith('\t')) {
      const line = lines[i];
      if (line.startsWith('author ')) {
        meta.author = line.slice('author '.length);
      } else if (line.startsWith('author-mail ')) {
        meta.authorMail = line.slice('author-mail '.length).replace(/^<|>$/g, '');
      } else if (line.startsWith('author-time ')) {
        meta.authorTime = Number(line.slice('author-time '.length)) || 0;
      } else if (line.startsWith('summary ')) {
        meta.summary = line.slice('summary '.length);
      } else if (line.startsWith('previous ')) {
        meta.previousHash = line.slice('previous '.length).split(' ')[0];
      } else if (line.startsWith('filename ')) {
        meta.filename = line.slice('filename '.length);
      }
      i++;
    }

    // Consume source line starting with \t
    if (i < lines.length && lines[i].startsWith('\t')) {
      i++;
    }

    commitCache.set(hash, meta);

    const isUncommitted = hash === ZERO_HASH;
    const prevEntry = result[result.length - 1];
    result.push({
      lineNumber: finalLine,
      hash,
      shortHash: isUncommitted ? '未提交' : hash.slice(0, 7),
      isUncommitted,
      author: isUncommitted ? '未提交的更改' : meta.author,
      authorMail: meta.authorMail,
      authorTime: meta.authorTime,
      summary: isUncommitted ? '本地工作区修改' : meta.summary,
      previousHash: meta.previousHash,
      filename: meta.filename,
      ageBucket: 0,
      isGroupStart: !prevEntry || prevEntry.hash !== hash,
    });
  }

  // Assign relative age buckets (0 = oldest, 7 = newest)
  const committedTimes = result
    .filter((r) => !r.isUncommitted && r.authorTime > 0)
    .map((r) => r.authorTime);

  if (committedTimes.length > 0) {
    const minT = Math.min(...committedTimes);
    const maxT = Math.max(...committedTimes);
    const span = Math.max(1, maxT - minT);

    for (const entry of result) {
      if (entry.isUncommitted) {
        entry.ageBucket = 7;
      } else {
        const ratio = (entry.authorTime - minT) / span;
        entry.ageBucket = Math.min(7, Math.max(0, Math.floor(ratio * 7.999)));
      }
    }
  }

  return result;
}

export async function runGitBlame(
  cli: GitCli,
  repoRoot: string,
  relativePath: string,
  unsavedContent?: string
): Promise<BlameLineInfo[]> {
  if (unsavedContent !== undefined) {
    const res = await cli.execWithStdin(
      ['blame', '--line-porcelain', '-w', '--contents', '-', '--', relativePath],
      unsavedContent,
      { cwd: repoRoot, silent: true, allowNonZero: true }
    );
    return res.exitCode === 0 ? parseBlamePorcelain(res.stdout) : [];
  }

  const res = await cli.exec(['blame', '--line-porcelain', '-w', '--', relativePath], {
    cwd: repoRoot,
    silent: true,
    allowNonZero: true,
  });
  return res.exitCode === 0 ? parseBlamePorcelain(res.stdout) : [];
}
