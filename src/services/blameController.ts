import path from 'node:path';
import * as vscode from 'vscode';
import { runGitBlame, type BlameLineInfo } from '../git/blame';
import { GitCli } from '../git/cli';
import { formatBlameDateTime, formatBlameGutterDate } from '../git/codeAuthor';
import { formatFullDateTime } from '../git/dateFormat';
import { RepoManager } from '../git/repoManager';
import { WorkspaceStateService } from './workspaceState';

// 8-step IDEA-inspired commit age heat map (0 = oldest, 7 = newest)
const DARK_HEAT_COLORS = [
  'rgba(78, 92, 114, 0.22)',
  'rgba(74, 108, 138, 0.25)',
  'rgba(66, 126, 146, 0.28)',
  'rgba(72, 144, 132, 0.30)',
  'rgba(96, 152, 104, 0.32)',
  'rgba(148, 152, 78, 0.34)',
  'rgba(194, 134, 62, 0.36)',
  'rgba(218, 106, 68, 0.38)',
];

const LIGHT_HEAT_COLORS = [
  'rgba(140, 156, 178, 0.14)',
  'rgba(116, 152, 184, 0.16)',
  'rgba(92, 158, 174, 0.18)',
  'rgba(86, 166, 146, 0.20)',
  'rgba(110, 172, 116, 0.22)',
  'rgba(176, 172, 86, 0.24)',
  'rgba(218, 150, 74, 0.26)',
  'rgba(232, 118, 82, 0.28)',
];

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
  private readonly inlineDecorationType: vscode.TextEditorDecorationType;
  private readonly statusBarItem: vscode.StatusBarItem;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<DocumentBlameResult | null>>();
  private readonly onDidBlameStateChangeEmitter = new vscode.EventEmitter<vscode.Uri | undefined>();
  readonly onDidBlameStateChange = this.onDidBlameStateChangeEmitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private cacheGeneration = 0;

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
            margin: '0 14px 0 0',
            width: '166px',
          },
          dark: {
            before: {
              backgroundColor: DARK_HEAT_COLORS[bucket],
              color: 'rgba(220, 224, 232, 0.9)',
              border: '1px solid rgba(255, 255, 255, 0.05)',
            },
          },
          light: {
            before: {
              backgroundColor: LIGHT_HEAT_COLORS[bucket],
              color: 'rgba(32, 36, 44, 0.88)',
              border: '1px solid rgba(0, 0, 0, 0.05)',
            },
          },
        })
      );
    }

    this.inlineDecorationType = vscode.window.createTextEditorDecorationType({
      isWholeLine: false,
      after: {
        margin: '0 0 0 28px',
        fontStyle: 'italic',
      },
      dark: {
        after: {
          color: 'rgba(154, 160, 174, 0.68)',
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
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor && this.activeDocs.has(editor.document.uri.toString())) {
          void this.renderForEditor(editor);
        } else {
          this.statusBarItem.hide();
        }
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        const key = e.textEditor.document.uri.toString();
        if (this.activeDocs.has(key)) {
          void this.updateActiveLineInlineBlame(e.textEditor);
        }
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        const key = doc.uri.toString();
        this.cache.delete(key);
        if (this.activeDocs.has(key)) {
          for (const editor of vscode.window.visibleTextEditors) {
            if (editor.document.uri.toString() === key) {
              void this.renderForEditor(editor);
            }
          }
        }
        this.onDidBlameStateChangeEmitter.fire(doc.uri);
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        const key = doc.uri.toString();
        this.activeDocs.delete(key);
        this.cache.delete(key);
      })
    );
  }

  isActiveForUri(uri: vscode.Uri): boolean {
    return this.activeDocs.has(uri.toString());
  }

  invalidateCacheAndRefresh(): void {
    this.cacheGeneration++;
    this.cache.clear();
    for (const editor of vscode.window.visibleTextEditors) {
      if (this.activeDocs.has(editor.document.uri.toString())) {
        void this.renderForEditor(editor);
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
    const data = await this.renderForEditor(editor);
    this.onDidBlameStateChangeEmitter.fire(editor.document.uri);
    return data;
  }

  disableForEditor(editor: vscode.TextEditor): void {
    const key = editor.document.uri.toString();
    if (!this.activeDocs.has(key)) {
      return;
    }
    this.activeDocs.delete(key);
    this.clearEditor(editor);
    this.statusBarItem.hide();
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

  private clearEditor(editor: vscode.TextEditor): void {
    for (const dec of this.gutterDecorationTypes) {
      editor.setDecorations(dec, []);
    }
    editor.setDecorations(this.inlineDecorationType, []);
  }

  private async renderForEditor(editor: vscode.TextEditor): Promise<DocumentBlameResult | null> {
    const data = await this.getBlameForDocument(editor.document);
    if (!data) {
      this.clearEditor(editor);
      vscode.window.showWarningMessage('当前文件不在已发现的 Git 仓库中。');
      return null;
    }

    if (data.lines.length === 0) {
      this.clearEditor(editor);
      vscode.window.showInformationMessage('此文件暂无 Git Blame 历史记录。');
      return data;
    }

    const locale = this.stateService.getLocale();
    const bucketed: vscode.DecorationOptions[][] = Array.from({ length: 8 }, () => []);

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

  private async updateActiveLineInlineBlame(
    editor: vscode.TextEditor,
    preloaded?: DocumentBlameResult | null
  ): Promise<void> {
    const data = preloaded ?? (await this.getBlameForDocument(editor.document));
    if (!data || !this.activeDocs.has(editor.document.uri.toString())) {
      editor.setDecorations(this.inlineDecorationType, []);
      this.statusBarItem.hide();
      return;
    }

    const activeLineZero = editor.selection.active.line;
    if (activeLineZero < 0 || activeLineZero >= editor.document.lineCount) {
      editor.setDecorations(this.inlineDecorationType, []);
      this.statusBarItem.hide();
      return;
    }

    const info = data.lineMap.get(activeLineZero + 1);
    if (!info) {
      editor.setDecorations(this.inlineDecorationType, []);
      this.statusBarItem.hide();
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
        arguments: [{ repoId: data.repoId, hash: info.hash, filePath: targetFilePath }],
      };
      this.statusBarItem.show();
    } else {
      this.statusBarItem.hide();
    }
  }

  dispose(): void {
    for (const d of this.gutterDecorationTypes) {
      d.dispose();
    }
    this.inlineDecorationType.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

function formatGutterLabel(info: BlameLineInfo, locale: 'zh-CN' | 'en'): string {
  const dateStr = info.isUncommitted
    ? locale === 'en'
      ? 'Local     '
      : '本地修改  '
    : formatBlameGutterDate(info.authorTime);
  const authorShort = truncate(info.author, 10);
  return ` ${dateStr.padEnd(10, ' ')} ${authorShort.padEnd(10, ' ')}`;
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
    JSON.stringify([{ repoId, hash: info.hash, filePath: relPath }])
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
