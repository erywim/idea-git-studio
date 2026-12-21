import * as vscode from 'vscode';
import {
  computeSymbolAuthorAttribution,
  extractFallbackSymbols,
  type SymbolAuthorAttribution,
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
 * - Shows a clean `$(person) <author>` (or `<author> +N`) declaration on every
 *   function, method, class, struct, and interface.
 * - Clicking toggles the left-side IDEA Git Blame gutter (`YYYY/MM/DD author`);
 *   clicking any row in the left Blame gutter locks/locates that exact commit & file in Git Log.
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

      lenses.push(
        new vscode.CodeLens(range, {
          title: `$(person) ${attribution.label}`,
          tooltip: blameExpanded
            ? '点击收起左侧 Git Blame 注解栏（点击左侧日期-作者可直接定位提交）'
            : `点击展开左侧 Git Blame 注解栏（${sym.name}）`,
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
 * Toggles the left-side IDEA Git Blame gutter column when clicking a method's author lens.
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

  if (args?.attribution) {
    const targetLine = Math.max(
      0,
      Math.min(editor.document.lineCount - 1, args.attribution.selectionLine - 1)
    );
    // Place cursor at end of signature line (not col 0) so immediately clicking this line's
    // left blame gutter (col 0) triggers selection change and locks onto the commit in Git Log!
    const lineEnd = editor.document.lineAt(targetLine).range.end.character;
    const pos = new vscode.Position(targetLine, Math.max(1, lineEnd));
    editor.selection = new vscode.Selection(pos, pos);
  }

  await blameController.enableForEditor(editor);
}
