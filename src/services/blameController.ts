import path from 'node:path';
import * as vscode from 'vscode';
import { runGitBlame, type BlameLineInfo } from '../git/blame';
import { GitCli } from '../git/cli';
import {
  computeBlameGutterWidthPx,
  formatBlameDateTime,
  formatBlameGutterDate,
  truncateByDisplayWidth,
} from '../git/codeAuthor';
import { formatFullDateTime } from '../git/dateFormat';
import { RepoManager } from '../git/repoManager';
import { WorkspaceStateService } from './workspaceState';

// Subtle IntelliJ IDEA 2025 New UI age heat map (clean flat tint, zero harsh borders)
const DARK_HEAT_COLORS = [
  'rgba(78, 92, 114, 0.11)',
  'rgba(74, 108, 138, 0.13)',
  'rgba(66, 126, 146, 0.15)',
  'rgba(72, 144, 132, 0.16)',
  'rgba(96, 152, 104, 0.17)',
  'rgba(148, 152, 78, 0.18)',
  'rgba(194, 134, 62, 0.20)',
  'rgba(218, 106, 68, 0.22)',
];

const LIGHT_HEAT_COLORS = [
  'rgba(140, 156, 178, 0.08)',
  'rgba(116, 152, 184, 0.10)',
  'rgba(92, 158, 174, 0.11)',
  'rgba(86, 166, 146, 0.12)',
  'rgba(110, 172, 116, 0.14)',
  'rgba(176, 172, 86, 0.15)',
  'rgba(218, 150, 74, 0.17)',
  'rgba(232, 118, 82, 0.19)',
];

const GUTTER_BASE_CSS =
  'none; display: inline-block; vertical-align: top; height: 100%; line-height: inherit; font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; font-variant-numeric: tabular-nums; padding: 0 7px 0 5px; box-sizing: border-box; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; border-right: 1px solid rgba(128, 128, 128, 0.22);';

const INLINE_EOL_CSS =
  'none; font-size: 12.5px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;';

export interface DocumentBlameResult {
  repoId: string;
  repoRoot: string;
  relPath: string;
  lines: BlameLineInfo[];
  lineMap: Map<number, BlameLineInfo>;
}

interface CacheEntry {
  version: number;
  generation: number;
  result: DocumentBlameResult;
}

export class BlameController implements vscode.Disposable {
  private readonly activeDocs = new Set<string>();
  private readonly gutterDecorationTypes: vscode.TextEditorDecorationType[] = [];
  private readonly hoverRowDecorationType: vscode.TextEditorDecorationType;
  private readonly inlineDecorationType: vscode.TextEditorDecorationType;
  private readonly statusBarItem: vscode.StatusBarItem;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<DocumentBlameResult | null>>();
  private readonly onDidBlameStateChangeEmitter = new vscode.EventEmitter<vscode.Uri | undefined>();
  readonly onDidBlameStateChange = this.onDidBlameStateChangeEmitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private cacheGeneration = 0;
  private inlineUpdateTimer: ReturnType<typeof setTimeout> | undefined;
  private hoverClearTimer: ReturnType<typeof setTimeout> | undefined;
  private lastGutterClickKey = '';
  private lastGutterClickAt = 0;

  constructor(
    private readonly cli: GitCli,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService
  ) {
    for (let bucket = 0; bucket < 8; bucket++) {
      this.gutterDecorationTypes.push(
        vscode.window.createTextEditorDecorationType({
          isWholeLine: false,
          before: {
            margin: '0 8px 0 0',
            textDecoration: GUTTER_BASE_CSS,
          },
          dark: {
            before: {
              backgroundColor: DARK_HEAT_COLORS[bucket],
              color: 'rgba(182, 188, 200, 0.86)',
            },
          },
          light: {
            before: {
              backgroundColor: LIGHT_HEAT_COLORS[bucket],
              color: 'rgba(72, 78, 92, 0.86)',
            },
          },
        })
      );
    }

    // IntelliJ IDEA-style soft green full-row highlight when hovering or locking a blame line
    this.hoverRowDecorationType = vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      dark: {
        backgroundColor: 'rgba(98, 151, 85, 0.22)',
      },
      light: {
        backgroundColor: 'rgba(84, 158, 72, 0.14)',
      },
    });

    this.inlineDecorationType = vscode.window.createTextEditorDecorationType({
      isWholeLine: false,
      after: {
        margin: '0 0 0 28px',
        fontStyle: 'italic',
        textDecoration: INLINE_EOL_CSS,
      },
      dark: {
        after: {
          color: 'rgba(154, 160, 174, 0.65)',
        },
      },
      light: {
        after: {
          color: 'rgba(100, 108, 122, 0.72)',
        },
      },
    });

    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
    this.statusBarItem.name = 'IDEA Git Blame 定位';

    this.disposables.push(
      this.statusBarItem,
      this.onDidBlameStateChangeEmitter,
      vscode.languages.registerHoverProvider(
        { scheme: 'file' },
        {
          provideHover: (document, position) => {
            const key = document.uri.toString();
            if (!this.activeDocs.has(key)) {
              return undefined;
            }
            const editor = vscode.window.visibleTextEditors.find(
              (ed) => ed.document.uri.toString() === key
            );
            if (editor) {
              this.highlightHoveredRow(editor, position.line);
            }
            return undefined;
          },
        }
      ),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (!editor || editor.document.uri.scheme !== 'file') {
          this.statusBarItem.hide();
          return;
        }
        if (this.activeDocs.has(editor.document.uri.toString())) {
          void this.renderGutterForEditor(editor);
        }
        this.scheduleActiveLineInlineBlame(editor, 40);
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        const editor = e.textEditor;
        if (editor.document.uri.scheme !== 'file') {
          return;
        }
        const key = editor.document.uri.toString();

        // Always keep current-line inline blame updated (fast 0ms cache hit when just moving cursor)
        this.scheduleActiveLineInlineBlame(editor, 30);

        // When left Blame gutter is expanded, clicking anywhere on the left `YYYY/MM/DD author`
        // attachment places a Mouse empty selection at character 0 -> immediately lock/locate commit & file!
        if (
          this.activeDocs.has(key) &&
          e.kind === vscode.TextEditorSelectionChangeKind.Mouse &&
          e.selections.length === 1 &&
          e.selections[0].isEmpty &&
          e.selections[0].active.character === 0
        ) {
          void this.handleBlameGutterClick(editor, e.selections[0].active.line);
        }
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        const key = doc.uri.toString();
        this.cache.delete(key);
        for (const editor of vscode.window.visibleTextEditors) {
          if (editor.document.uri.toString() === key) {
            if (this.activeDocs.has(key)) {
              void this.renderGutterForEditor(editor);
            } else {
              this.scheduleActiveLineInlineBlame(editor, 60);
            }
          }
        }
        this.onDidBlameStateChangeEmitter.fire(doc.uri);
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        const key = doc.uri.toString();
        this.activeDocs.delete(key);
        this.cache.delete(key);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('ideaGit.inlineCurrentLineBlame')) {
          const active = vscode.window.activeTextEditor;
          if (active) {
            this.scheduleActiveLineInlineBlame(active, 0);
          }
        }
      })
    );

    // Activate always-on current-line inline blame for whichever editor is already open on startup
    if (vscode.window.activeTextEditor) {
      this.scheduleActiveLineInlineBlame(vscode.window.activeTextEditor, 250);
    }
  }

  private isInlineCurrentLineEnabled(): boolean {
    return vscode.workspace
      .getConfiguration('ideaGit')
      .get<boolean>('inlineCurrentLineBlame', true);
  }

  isActiveForUri(uri: vscode.Uri): boolean {
    return this.activeDocs.has(uri.toString());
  }

  invalidateCacheAndRefresh(): void {
    this.cacheGeneration++;
    this.cache.clear();
    for (const editor of vscode.window.visibleTextEditors) {
      if (this.activeDocs.has(editor.document.uri.toString())) {
        void this.renderGutterForEditor(editor);
      } else if (editor === vscode.window.activeTextEditor) {
        this.scheduleActiveLineInlineBlame(editor, 60);
      }
    }
    this.onDidBlameStateChangeEmitter.fire(undefined);
  }

  async getBlameForDocument(doc: vscode.TextDocument): Promise<DocumentBlameResult | null> {
    if (doc.uri.scheme !== 'file') {
      return null;
    }
    const filePath = doc.uri.fsPath;
    const repo = this.repoManager.findRepoForFile(filePath);
    if (!repo) {
      return null;
    }

    const key = doc.uri.toString();
    const cached = this.cache.get(key);
    if (cached && cached.version === doc.version && cached.generation === this.cacheGeneration) {
      return cached.result;
    }

    const flightKey = `${key}@${doc.version}@${this.cacheGeneration}`;
    const existing = this.inFlight.get(flightKey);
    if (existing) {
      return existing;
    }

    const relPath = path.relative(repo.rootPath, filePath).split(path.sep).join('/');
    const unsaved = doc.isDirty ? doc.getText() : undefined;
    const gen = this.cacheGeneration;
    const version = doc.version;

    const promise = (async (): Promise<DocumentBlameResult | null> => {
      try {
        const lines = await runGitBlame(this.cli, repo.rootPath, relPath, unsaved);
        const lineMap = new Map<number, BlameLineInfo>();
        for (const item of lines) {
          lineMap.set(item.lineNumber, item);
        }
        const result: DocumentBlameResult = {
          repoId: repo.id,
          repoRoot: repo.rootPath,
          relPath,
          lines,
          lineMap,
        };
        if (gen === this.cacheGeneration) {
          this.cache.set(key, { version, generation: gen, result });
        }
        return result;
      } finally {
        this.inFlight.delete(flightKey);
      }
    })();

    this.inFlight.set(flightKey, promise);
    return promise;
  }

  async enableForEditor(editor: vscode.TextEditor): Promise<DocumentBlameResult | null> {
    const key = editor.document.uri.toString();
    this.activeDocs.add(key);
    const data = await this.renderGutterForEditor(editor);
    this.onDidBlameStateChangeEmitter.fire(editor.document.uri);
    return data;
  }

  disableForEditor(editor: vscode.TextEditor): void {
    const key = editor.document.uri.toString();
    if (!this.activeDocs.has(key)) {
      return;
    }
    this.activeDocs.delete(key);
    this.clearGutterEditor(editor);
    // Keep always-on current-line inline blame active if enabled
    this.scheduleActiveLineInlineBlame(editor, 0);
    this.onDidBlameStateChangeEmitter.fire(editor.document.uri);
  }

  async toggleForEditor(editor?: vscode.TextEditor): Promise<void> {
    const target = editor ?? vscode.window.activeTextEditor;
    if (!target || target.document.uri.scheme !== 'file') {
      vscode.window.showInformationMessage('请先打开一个本地 Git 仓库中的文件再启用 Git Blame 注解。');
      return;
    }

    const key = target.document.uri.toString();
    if (this.activeDocs.has(key)) {
      this.disableForEditor(target);
      return;
    }

    await this.enableForEditor(target);
  }

  async showForFile(absPath: string): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(absPath));
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    await this.enableForEditor(editor);
  }

  private clearGutterEditor(editor: vscode.TextEditor): void {
    for (const dec of this.gutterDecorationTypes) {
      editor.setDecorations(dec, []);
    }
    editor.setDecorations(this.hoverRowDecorationType, []);
  }

  private highlightHoveredRow(editor: vscode.TextEditor, zeroLine: number, sticky = false): void {
    if (zeroLine < 0 || zeroLine >= editor.document.lineCount) {
      return;
    }
    const lineRange = editor.document.lineAt(zeroLine).range;
    editor.setDecorations(this.hoverRowDecorationType, [{ range: lineRange }]);

    if (this.hoverClearTimer) {
      clearTimeout(this.hoverClearTimer);
      this.hoverClearTimer = undefined;
    }
    if (!sticky) {
      // Gently clear transient hover highlight after mouse leaves the editor
      this.hoverClearTimer = setTimeout(() => {
        this.hoverClearTimer = undefined;
        if (this.activeDocs.has(editor.document.uri.toString())) {
          editor.setDecorations(this.hoverRowDecorationType, []);
        }
      }, 3500);
    }
  }

  private async handleBlameGutterClick(
    editor: vscode.TextEditor,
    zeroLine: number
  ): Promise<void> {
    this.highlightHoveredRow(editor, zeroLine, true);
    const data = await this.getBlameForDocument(editor.document);
    if (!data) {
      return;
    }
    const info = data.lineMap.get(zeroLine + 1);
    if (!info || info.isUncommitted) {
      return;
    }

    const clickKey = `${data.repoId}:${info.hash}:${zeroLine}`;
    const now = Date.now();
    if (clickKey === this.lastGutterClickKey && now - this.lastGutterClickAt < 250) {
      return;
    }
    this.lastGutterClickKey = clickKey;
    this.lastGutterClickAt = now;

    await vscode.commands.executeCommand('ideaGit.showCommitInLog', {
      repoId: data.repoId,
      hash: info.hash,
      filePath: info.filename || data.relPath,
      preserveFocus: true,
    });
  }

  private async renderGutterForEditor(
    editor: vscode.TextEditor
  ): Promise<DocumentBlameResult | null> {
    const data = await this.getBlameForDocument(editor.document);
    if (!data) {
      this.clearGutterEditor(editor);
      vscode.window.showWarningMessage('当前文件不在已发现的 Git 仓库中。');
      return null;
    }

    if (data.lines.length === 0) {
      this.clearGutterEditor(editor);
      vscode.window.showInformationMessage('此文件暂无 Git Blame 历史记录。');
      return data;
    }

    const locale = this.stateService.getLocale();
    const bucketed: vscode.DecorationOptions[][] = Array.from({ length: 8 }, () => []);
    const gutterWidthPx = computeBlameGutterWidthPx(
      data.lines.map((l) => (l.isUncommitted ? (locale === 'en' ? 'Local' : '本地修改') : l.author)),
      10
    );

    for (const info of data.lines) {
      const zeroLine = info.lineNumber - 1;
      if (zeroLine < 0 || zeroLine >= editor.document.lineCount) {
        continue;
      }
      const range = new vscode.Range(zeroLine, 0, zeroLine, 0);
      const text = formatGutterLabel(info, locale);
      const hover = buildBlameHover(info, data.repoId, info.filename || data.relPath, locale);

      bucketed[info.ageBucket].push({
        range,
        hoverMessage: hover,
        renderOptions: {
          before: {
            contentText: text,
            width: `${gutterWidthPx}px`,
            fontStyle: info.isUncommitted ? 'italic' : 'normal',
          },
        },
      });
    }

    for (let b = 0; b < 8; b++) {
      editor.setDecorations(this.gutterDecorationTypes[b], bucketed[b]);
    }

    await this.updateActiveLineInlineBlame(editor, data);
    return data;
  }

  private scheduleActiveLineInlineBlame(editor: vscode.TextEditor, delayMs: number): void {
    if (this.inlineUpdateTimer) {
      clearTimeout(this.inlineUpdateTimer);
      this.inlineUpdateTimer = undefined;
    }
    if (delayMs <= 0) {
      void this.updateActiveLineInlineBlame(editor);
      return;
    }
    this.inlineUpdateTimer = setTimeout(() => {
      this.inlineUpdateTimer = undefined;
      void this.updateActiveLineInlineBlame(editor);
    }, delayMs);
  }

  private async updateActiveLineInlineBlame(
    editor: vscode.TextEditor,
    preloaded?: DocumentBlameResult | null
  ): Promise<void> {
    const key = editor.document.uri.toString();
    const shouldShowInline = this.activeDocs.has(key) || this.isInlineCurrentLineEnabled();
    if (!shouldShowInline || editor.document.uri.scheme !== 'file') {
      editor.setDecorations(this.inlineDecorationType, []);
      if (vscode.window.activeTextEditor === editor) {
        this.statusBarItem.hide();
      }
      return;
    }

    const data = preloaded ?? (await this.getBlameForDocument(editor.document));
    if (!data || data.lines.length === 0) {
      editor.setDecorations(this.inlineDecorationType, []);
      if (vscode.window.activeTextEditor === editor) {
        this.statusBarItem.hide();
      }
      return;
    }

    const activeLineZero = editor.selection.active.line;
    if (activeLineZero < 0 || activeLineZero >= editor.document.lineCount) {
      editor.setDecorations(this.inlineDecorationType, []);
      return;
    }

    const info = data.lineMap.get(activeLineZero + 1);
    if (!info) {
      editor.setDecorations(this.inlineDecorationType, []);
      if (vscode.window.activeTextEditor === editor) {
        this.statusBarItem.hide();
      }
      return;
    }

    const locale = this.stateService.getLocale();
    const lineEndCol = editor.document.lineAt(activeLineZero).range.end.character;
    const eolRange = new vscode.Range(activeLineZero, lineEndCol, activeLineZero, lineEndCol);
    const targetFilePath = info.filename || data.relPath;
    const inlineText = info.isUncommitted
      ? '未提交的本地更改'
      : `${info.author}, ${formatBlameDateTime(info.authorTime)} • ${truncate(info.summary, 64)}`;

    editor.setDecorations(this.inlineDecorationType, [
      {
        range: eolRange,
        hoverMessage: buildBlameHover(info, data.repoId, targetFilePath, locale),
        renderOptions: {
          after: {
            contentText: inlineText,
          },
        },
      },
    ]);

    if (!info.isUncommitted && vscode.window.activeTextEditor === editor) {
      this.statusBarItem.text = `$(git-commit) ${info.author} · ${formatBlameDateTime(info.authorTime)} · ${truncate(info.summary, 36)}`;
      this.statusBarItem.tooltip = `点击在 Git 日志中定位提交 ${info.shortHash} 及文件 ${targetFilePath}`;
      this.statusBarItem.command = {
        command: 'ideaGit.showCommitInLog',
        title: '在 Git 日志中定位此提交与文件',
        arguments: [{ repoId: data.repoId, hash: info.hash, filePath: targetFilePath, preserveFocus: true }],
      };
      this.statusBarItem.show();
    } else if (vscode.window.activeTextEditor === editor) {
      this.statusBarItem.hide();
    }
  }

  dispose(): void {
    if (this.inlineUpdateTimer) {
      clearTimeout(this.inlineUpdateTimer);
    }
    if (this.hoverClearTimer) {
      clearTimeout(this.hoverClearTimer);
    }
    for (const d of this.gutterDecorationTypes) {
      d.dispose();
    }
    this.hoverRowDecorationType.dispose();
    this.inlineDecorationType.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

function formatGutterLabel(info: BlameLineInfo, locale: 'zh-CN' | 'en'): string {
  const dateStr = info.isUncommitted
    ? locale === 'en'
      ? 'Local'
      : '本地修改'
    : formatBlameGutterDate(info.authorTime);
  const authorShort = truncateByDisplayWidth(info.author, 10);
  return `${dateStr} ${authorShort}`;
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function buildBlameHover(
  info: BlameLineInfo,
  repoId: string,
  relPath: string,
  locale: 'zh-CN' | 'en'
): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = true;

  if (info.isUncommitted) {
    md.appendMarkdown(
      locale === 'en' ? '**Uncommitted local change**' : '**未提交的本地更改**'
    );
    return md;
  }

  const fullDate = formatFullDateTime(info.authorTime);
  const showLogArgs = encodeURIComponent(
    JSON.stringify([{ repoId, hash: info.hash, filePath: relPath, preserveFocus: true }])
  );
  const showDiffArgs = encodeURIComponent(
    JSON.stringify([{ repoId, hash: info.hash, path: relPath }])
  );
  const copyHashArgs = encodeURIComponent(JSON.stringify([info.hash]));

  md.appendMarkdown(`**${escapeMd(info.summary)}**\n\n`);
  md.appendMarkdown(`- **哈希**: \`${info.shortHash}\` (\`${info.hash}\`)\n`);
  md.appendMarkdown(`- **文件**: \`${escapeMd(relPath)}\`\n`);
  md.appendMarkdown(
    `- **作者**: ${escapeMd(info.author)} ${info.authorMail ? `<${escapeMd(info.authorMail)}>` : ''}\n`
  );
  md.appendMarkdown(`- **时间**: ${fullDate}\n\n`);
  md.appendMarkdown(
    `[$(git-commit) 定位到 Git 日志与文件](command:ideaGit.showCommitInLog?${showLogArgs}) &nbsp;|&nbsp; ` +
      `[$(diff) 查看提交差异](command:ideaGit.openDiffForCommitFile?${showDiffArgs}) &nbsp;|&nbsp; ` +
      `[$(copy) 复制哈希](command:ideaGit.copyCommitHash?${copyHashArgs})`
  );
  return md;
}

function escapeMd(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!]/g, '\\$&');
}
