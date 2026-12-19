import * as vscode from 'vscode';
import { GitCli } from '../git/cli';

export const REVISION_SCHEME = 'idea-git-revision';

export interface RevisionUriQuery {
  repoRoot: string;
  ref: string;
  filePath: string;
}

export function buildRevisionUri(repoRoot: string, ref: string, filePath: string): vscode.Uri {
  const query = encodeURIComponent(JSON.stringify({ repoRoot, ref, filePath }));
  return vscode.Uri.from({
    scheme: REVISION_SCHEME,
    path: `/${filePath}`,
    query,
  });
}

export class RevisionContentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly cli: GitCli) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    try {
      const parsed = JSON.parse(decodeURIComponent(uri.query)) as RevisionUriQuery;
      if (!parsed.ref || parsed.ref === '__EMPTY__') {
        return '';
      }
      const res = await this.cli.exec(['show', `${parsed.ref}:${parsed.filePath}`], {
        cwd: parsed.repoRoot,
        silent: true,
        allowNonZero: true,
      });
      return res.exitCode === 0 ? res.stdout : '';
    } catch {
      return '';
    }
  }
}

export async function openNativeVscodeDiff(
  cli: GitCli,
  repoRoot: string,
  leftRef: string | undefined,
  rightRef: string | undefined,
  filePath: string,
  oldPath: string | undefined,
  title: string,
  isWorkingTree: boolean
): Promise<void> {
  const leftPath = oldPath || filePath;
  let resolvedLeftRef = leftRef;

  if (!resolvedLeftRef && rightRef && !isWorkingTree) {
    const parentRes = await cli.exec(['rev-parse', '--verify', `${rightRef}^`], {
      cwd: repoRoot,
      silent: true,
      allowNonZero: true,
    });
    resolvedLeftRef = parentRes.exitCode === 0 ? parentRes.stdout.trim() : '__EMPTY__';
  }

  const leftUri = buildRevisionUri(repoRoot, resolvedLeftRef || '__EMPTY__', leftPath);
  const rightUri =
    isWorkingTree && !rightRef
      ? vscode.Uri.file(`${repoRoot}/${filePath}`)
      : buildRevisionUri(repoRoot, rightRef || 'HEAD', filePath);

  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
}
