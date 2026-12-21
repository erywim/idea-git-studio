import * as vscode from 'vscode';
import {
  computeSymbolAuthorAttribution,
  extractFallbackSymbols,
  formatBlameDateTime,
  type SymbolAuthorAttribution,
  type SymbolCommitSummary,
  type SymbolRangeInput,
} from '../git/codeAuthor';
import { BlameController } from './blameController';

const AUTHOR_SYMBOL_KINDS = new Set<vscode.SymbolKind>([
  vscode.SymbolKind.Function,
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Struct,
  vscode.SymbolKind.Enum,
]);

export interface CodeAuthorExpandArgs {
  uri: vscode.Uri;
  repoId: string;
  relPath: string;
  attribution: SymbolAuthorAttribution;
}

export interface CodeAuthorHistoryPickArgs {
  repoId: string;
  relPath: string;
  symbolName: string;
  commits: SymbolCommitSummary[];
}

function truncateText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function flattenDocumentSymbols(
  symbols: readonly vscode.DocumentSymbol[],
  out: SymbolRangeInput[]
): void {
  for (const sym of symbols) {
    if (AUTHOR_SYMBOL_KINDS.has(sym.kind)) {
      out.push({
        name: sym.name,
        kind: vscode.SymbolKind[sym.kind] ?? 'Symbol',
        startLine: sym.range.start.line + 1,
        endLine: sym.range.end.line + 1,
        selectionLine: sym.selectionRange.start.line + 1,
      });
    }
    if (sym.children && sym.children.length > 0) {
      flattenDocumentSymbols(sym.children, out);
    }
  }
}

async function resolveDocumentSymbols(doc: vscode.TextDocument): Promise<SymbolRangeInput[]> {
  try {
    const raw = await vscode.commands.executeCommand<
      Array<vscode.DocumentSymbol | vscode.SymbolInformation> | undefined
    >('vscode.executeDocumentSymbolProvider', doc.uri);

    if (Array.isArray(raw) && raw.length > 0) {
      const collected: SymbolRangeInput[] = [];
      const first = raw[0];
      if ('selectionRange' in first) {
        flattenDocumentSymbols(raw as vscode.DocumentSymbol[], collected);
      } else {
        for (const info of raw as vscode.SymbolInformation[]) {
          if (AUTHOR_SYMBOL_KINDS.has(info.kind)) {
            collected.push({
              name: info.name,
              kind: vscode.SymbolKind[info.kind] ?? 'Symbol',
              startLine: info.location.range.start.line + 1,
              endLine: info.location.range.end.line + 1,
              selectionLine: info.location.range.start.line + 1,
            });
          }
        }
      }
      if (collected.length > 0) {
        return collected;
      }
    }
  } catch {
    // Fallback to regex extraction when no symbol provider is ready yet
  }

  return extractFallbackSymbols(doc.getText(), doc.languageId);
}

/**
 * IntelliJ IDEA-style Code Vision "Code Author" provider:
 * - Shows `$(person) <author>` (or `<author> +N`) above every function, method, class, struct, interface.
 * - Click 1 on author -> expands Git Blame annotations on the file (left-side per-line date/author + active-line EOL summary)
 *   AND exposes clickable commit record lenses right on the method!
 * - Click 2 on a commit record (or pick from method commit history) -> opens Git Log, selects & scrolls to that exact commit,
 *   and highlights that exact file in the right-hand Commit Details file tree!
 */
export class CodeAuthorProvider implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly onDidChangeCodeLensesEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly blameController: BlameController) {
    this.disposables.push(
      this.onDidChangeCodeLensesEmitter,
      this.blameController.onDidBlameStateChange(() => {
        this.onDidChangeCodeLensesEmitter.fire();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('ideaGit.codeAuthorLens')) {
          this.onDidChangeCodeLensesEmitter.fire();
        }
      })
    );
  }

  refresh(): void {
    this.onDidChangeCodeLensesEmitter.fire();
  }

  async provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken
  ): Promise<vscode.CodeLens[]> {
    if (document.uri.scheme !== 'file' || document.lineCount === 0) {
      return [];
    }

    const enabled = vscode.workspace
      .getConfiguration('ideaGit')
      .get<boolean>('codeAuthorLens', true);
    if (!enabled) {
      return [];
    }

    const blame = await this.blameController.getBlameForDocument(document);
    if (token.isCancellationRequested || !blame || blame.lines.length === 0) {
      return [];
    }

    const symbols = await resolveDocumentSymbols(document);
    if (token.isCancellationRequested || symbols.length === 0) {
      return [];
    }

    const blameExpanded = this.blameController.isActiveForUri(document.uri);
    const lenses: vscode.CodeLens[] = [];
    const seenLines = new Set<number>();

    for (const sym of symbols) {
      const zeroLine = Math.max(0, Math.min(document.lineCount - 1, sym.selectionLine - 1));
      if (seenLines.has(zeroLine)) {
        continue;
      }

      const attribution = computeSymbolAuthorAttribution(sym, blame.lines);
      if (!attribution) {
        continue;
      }
      seenLines.add(zeroLine);

      const range = new vscode.Range(zeroLine, 0, zeroLine, 0);

      // Lens 1: Author badge (`$(person) erywim` or `$(person) erywim +2`)
      // Clicking expands Blame annotations (or toggles off when already expanded)
      lenses.push(
        new vscode.CodeLens(range, {
          title: `$(person) ${attribution.label}`,
          tooltip: blameExpanded
            ? `点击收起 Git Blame 注解（或点击右侧提交记录定位到 Git 日志）`
            : `点击展开 ${sym.name} 的 Git Blame 与提交记录`,
          command: 'ideaGit.codeAuthorToggleBlame',
          arguments: [
            {
              uri: document.uri,
              repoId: blame.repoId,
              relPath: blame.relPath,
              attribution,
            } satisfies CodeAuthorExpandArgs,
          ],
        })
      );

      // When Blame is expanded on this file, immediately expose clickable commit record(s)
      // right beside the author so the second click locates the exact commit & file in Git Log!
      if (blameExpanded && attribution.latestCommit) {
        const latest = attribution.latestCommit;
        const targetFile = latest.filename || blame.relPath;
        lenses.push(
          new vscode.CodeLens(range, {
            title: `$(git-commit) ${formatBlameDateTime(latest.authorTime)} · ${latest.shortHash} · ${truncateText(latest.summary, 48)}`,
            tooltip: `点击在 Git 日志中定位提交 ${latest.shortHash} 及文件 ${targetFile}`,
            command: 'ideaGit.showCommitInLog',
            arguments: [
              {
                repoId: blame.repoId,
                hash: latest.hash,
                filePath: targetFile,
              },
            ],
          })
        );

        if (attribution.commits.length > 1) {
          lenses.push(
            new vscode.CodeLens(range, {
              title: `$(history) 查看全部 ${attribution.commits.length} 条记录`,
              tooltip: `展开 ${sym.name} 的所有历史提交记录，点击任意一条即可定位到对应 Commit 与文件`,
              command: 'ideaGit.codeAuthorPickCommit',
              arguments: [
                {
                  repoId: blame.repoId,
                  relPath: blame.relPath,
                  symbolName: sym.name,
                  commits: attribution.commits,
                } satisfies CodeAuthorHistoryPickArgs,
              ],
            })
          );
        }
      }
    }

    return lenses;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

/**
 * Handles Click 1 on a method's author lens:
 * - If Blame is not yet expanded -> expands per-line Blame + active-line summary + clickable commit record lenses!
 * - If Blame is already expanded -> collapses Blame back cleanly.
 */
export async function handleCodeAuthorToggleBlame(
  blameController: BlameController,
  args?: CodeAuthorExpandArgs
): Promise<void> {
  const editor =
    (args?.uri &&
      vscode.window.visibleTextEditors.find(
        (e) => e.document.uri.toString() === args.uri.toString()
      )) ||
    vscode.window.activeTextEditor;

  if (!editor) {
    return;
  }

  if (blameController.isActiveForUri(editor.document.uri)) {
    blameController.disableForEditor(editor);
    return;
  }

  // Move cursor to the clicked method's signature line so the active-line inline blame highlights immediately
  if (args?.attribution) {
    const targetLine = Math.max(
      0,
      Math.min(editor.document.lineCount - 1, args.attribution.selectionLine - 1)
    );
    const pos = new vscode.Position(targetLine, 0);
    editor.selection = new vscode.Selection(pos, pos);
  }

  await blameController.enableForEditor(editor);
}

/**
 * Opens an interactive list of all commits touching a symbol so clicking any record
 * jumps directly to that commit AND highlights that exact file in Git Log.
 */
export async function handleCodeAuthorPickCommit(
  args?: CodeAuthorHistoryPickArgs
): Promise<void> {
  if (!args || args.commits.length === 0) {
    return;
  }

  const picked = await vscode.window.showQuickPick(
    args.commits.map((c) => ({
      label: `$(git-commit) ${c.shortHash}  ${c.summary}`,
      description: `${c.author} · ${formatBlameDateTime(c.authorTime)}`,
      detail: `${c.filename || args.relPath}（涉及 ${c.lineCount} 行，起始第 ${c.firstLine} 行）`,
      commit: c,
    })),
    {
      title: `${args.symbolName} — 提交记录 (${args.commits.length})`,
      placeHolder: '选择任意提交记录以在 Git 日志中定位该 Commit 及文件...',
      matchOnDescription: true,
      matchOnDetail: true,
    }
  );

  if (!picked) {
    return;
  }

  await vscode.commands.executeCommand('ideaGit.showCommitInLog', {
    repoId: args.repoId,
    hash: picked.commit.hash,
    filePath: picked.commit.filename || args.relPath,
  });
}
