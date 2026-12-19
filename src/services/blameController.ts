import path from 'node:path';
import * as vscode from 'vscode';
import { runGitBlame, type BlameLineInfo } from '../git/blame';
import { GitCli } from '../git/cli';
import { formatFullDateTime, formatIdeaDate } from '../git/dateFormat';
import { RepoManager } from '../git/repoManager';
import { WorkspaceStateService } from './workspaceState';

// 8-step IDEA-inspired commit age heat map (0 = oldest, 7 = newest)
const DARK_HEAT_COLORS = [
  'rgba(78, 92, 114, 0.24)',
  'rgba(74, 108, 138, 0.27)',
  'rgba(66, 126, 146, 0.30)',
  'rgba(72, 144, 132, 0.32)',
  'rgba(96, 152, 104, 0.34)',
  'rgba(148, 152, 78, 0.36)',
  'rgba(194, 134, 62, 0.38)',
  'rgba(218, 106, 68, 0.40)',
];

const LIGHT_HEAT_COLORS = [
  'rgba(140, 156, 178, 0.16)',
  'rgba(116, 152, 184, 0.18)',
  'rgba(92, 158, 174, 0.20)',
  'rgba(86, 166, 146, 0.22)',
  'rgba(110, 172, 116, 0.24)',
  'rgba(176, 172, 86, 0.26)',
  'rgba(218, 150, 74, 0.28)',
  'rgba(232, 118, 82, 0.30)',
];

export class BlameController implements vscode.Disposable {
  private readonly activeDocs = new Set<string>();
  private readonly decorationTypes: vscode.TextEditorDecorationType[] = [];
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly cli: GitCli,
    private readonly repoManager: RepoManager,
    private readonly stateService: WorkspaceStateService
  ) {
    for (let bucket = 0; bucket < 8; bucket++) {
      this.decorationTypes.push(
        vscode.window.createTextEditorDecorationType({
          isWholeLine: false,
          before: {
            margin: '0 14px 0 0',
            width: '210px',
          },
          dark: {
            before: {
              backgroundColor: DARK_HEAT_COLORS[bucket],
              color: 'rgba(220, 224, 232, 0.88)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
            },
          },
          light: {
            before: {
              backgroundColor: LIGHT_HEAT_COLORS[bucket],
              color: 'rgba(32, 36, 44, 0.88)',
              border: '1px solid rgba(0, 0, 0, 0.06)',
            },
          },
        })
      );
    }

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor && this.activeDocs.has(editor.document.uri.toString())) {
          void this.renderForEditor(editor);
        }
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        const key = doc.uri.toString();
        if (!this.activeDocs.has(key)) {
          return;
        }
        for (const editor of vscode.window.visibleTextEditors) {
          if (editor.document.uri.toString() === key) {
            void this.renderForEditor(editor);
          }
        }
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        this.activeDocs.delete(doc.uri.toString());
      })
    );
  }

  async toggleForEditor(editor?: vscode.TextEditor): Promise<void> {
    const target = editor ?? vscode.window.activeTextEditor;
    if (!target || target.document.uri.scheme !== 'file') {
      vscode.window.showInformationMessage('请先打开一个本地 Git 仓库中的文件再启用 Git Blame 注解。');
      return;
    }

    const key = target.document.uri.toString();
    if (this.activeDocs.has(key)) {
      this.activeDocs.delete(key);
      this.clearEditor(target);
      return;
    }

    this.activeDocs.add(key);
    await this.renderForEditor(target);
  }

  async showForFile(absPath: string): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(absPath));
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    this.activeDocs.add(doc.uri.toString());
    await this.renderForEditor(editor);
  }

  private clearEditor(editor: vscode.TextEditor): void {
    for (const dec of this.decorationTypes) {
      editor.setDecorations(dec, []);
    }
  }

  private async renderForEditor(editor: vscode.TextEditor): Promise<void> {
    const filePath = editor.document.uri.fsPath;
    const repo = this.repoManager.findRepoForFile(filePath);
    if (!repo) {
      this.clearEditor(editor);
      vscode.window.showWarningMessage('当前文件不在已发现的 Git 仓库中。');
      return;
    }

    const relPath = path.relative(repo.rootPath, filePath).split(path.sep).join('/');
    const unsaved = editor.document.isDirty ? editor.document.getText() : undefined;
    const lines = await runGitBlame(this.cli, repo.rootPath, relPath, unsaved);

    if (lines.length === 0) {
      this.clearEditor(editor);
      vscode.window.showInformationMessage('此文件暂无 Git Blame 历史记录。');
      return;
    }

    const locale = this.stateService.getLocale();
    const bucketed: vscode.DecorationOptions[][] = Array.from({ length: 8 }, () => []);

    for (const info of lines) {
      const zeroLine = info.lineNumber - 1;
      if (zeroLine < 0 || zeroLine >= editor.document.lineCount) {
        continue;
      }
      const range = new vscode.Range(zeroLine, 0, zeroLine, 0);
      const text = formatGutterLabel(info, locale);
      const hover = buildBlameHover(info, repo.id, relPath, locale);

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
      editor.setDecorations(this.decorationTypes[b], bucketed[b]);
    }
  }

  dispose(): void {
    for (const d of this.decorationTypes) {
      d.dispose();
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

function formatGutterLabel(info: BlameLineInfo, locale: 'zh-CN' | 'en'): string {
  if (!info.isGroupStart) {
    return ' ';
  }
  const dateStr = info.isUncommitted
    ? locale === 'en'
      ? 'Local'
      : '本地修改'
    : formatIdeaDate(info.authorTime, locale);
  const authorShort = truncate(info.author, 12);
  return ` ${dateStr.padEnd(10, ' ')} ${authorShort.padEnd(12, ' ')} ${info.shortHash}`;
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
      locale === 'en'
        ? '**Uncommitted local change**'
        : '**未提交的本地更改**'
    );
    return md;
  }

  const fullDate = formatFullDateTime(info.authorTime);
  const showLogArgs = encodeURIComponent(JSON.stringify([{ repoId, hash: info.hash }]));
  const showDiffArgs = encodeURIComponent(JSON.stringify([{ repoId, hash: info.hash, path: relPath }]));
  const copyHashArgs = encodeURIComponent(JSON.stringify([info.hash]));

  md.appendMarkdown(`**${escapeMd(info.summary)}**\n\n`);
  md.appendMarkdown(`- **哈希**: \`${info.shortHash}\` (\`${info.hash}\`)\n`);
  md.appendMarkdown(`- **作者**: ${escapeMd(info.author)} ${info.authorMail ? `<${escapeMd(info.authorMail)}>` : ''}\n`);
  md.appendMarkdown(`- **时间**: ${fullDate}\n\n`);
  md.appendMarkdown(
    `[$(git-commit) 在 Git 日志中查看](command:ideaGit.showCommitInLog?${showLogArgs}) &nbsp;|&nbsp; ` +
    `[$(diff) 查看提交差异](command:ideaGit.openDiffForCommitFile?${showDiffArgs}) &nbsp;|&nbsp; ` +
    `[$(copy) 复制哈希](command:ideaGit.copyCommitHash?${copyHashArgs})`
  );
  return md;
}

function escapeMd(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!]/g, '\\$&');
}
