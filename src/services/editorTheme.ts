import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  computeEditorLineHeight,
  extractTokenPalette,
  matchBestTextMateRule,
  stripJsonCommentsAndTrailingCommas,
  type TextMateRule,
  type TokenPalette,
} from './editorThemeParser';

export interface EditorThemeSnapshot {
  css: string;
  rowHeight: number;
  fontSize: number;
  tabSize: number;
}

interface RawThemeJson {
  include?: string;
  tokenColors?: TextMateRule[];
}

function loadThemeRulesRecursive(filePath: string, depth = 0, visited = new Set<string>()): TextMateRule[] {
  if (depth > 5) {
    return [];
  }
  const resolved = path.resolve(filePath);
  if (visited.has(resolved)) {
    return [];
  }
  visited.add(resolved);

  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(raw)) as RawThemeJson;
    const inherited = parsed.include
      ? loadThemeRulesRecursive(path.resolve(path.dirname(resolved), parsed.include), depth + 1, visited)
      : [];
    const own = Array.isArray(parsed.tokenColors) ? parsed.tokenColors : [];
    return [...inherited, ...own];
  } catch {
    return [];
  }
}

function findActiveThemeFile(themeName: string): string | undefined {
  for (const ext of vscode.extensions.all) {
    const themes = (ext.packageJSON as { contributes?: { themes?: Array<{ id?: string; label?: string; path?: string }> } })
      ?.contributes?.themes;
    if (!Array.isArray(themes)) {
      continue;
    }
    for (const theme of themes) {
      if ((theme.id === themeName || theme.label === themeName) && theme.path) {
        return path.join(ext.extensionPath, theme.path);
      }
    }
  }
  return undefined;
}

function applyUserTokenOverrides(palette: TokenPalette, themeName: string): TokenPalette {
  const editorCfg = vscode.workspace.getConfiguration('editor');
  const custom = editorCfg.get<Record<string, unknown>>('tokenColorCustomizations');
  if (!custom || typeof custom !== 'object') {
    return palette;
  }

  const themeBlock = custom[`[${themeName}]`];
  const layers = [
    custom,
    ...(themeBlock && typeof themeBlock === 'object' ? [themeBlock as Record<string, unknown>] : []),
  ];

  const out: TokenPalette = { ...palette };
  for (const layer of layers) {
    if (typeof layer.comments === 'string') out.comment = layer.comments;
    if (typeof layer.strings === 'string') out.string = layer.strings;
    if (typeof layer.keywords === 'string') {
      out.keyword = layer.keywords;
      out.control = layer.keywords;
    }
    if (typeof layer.numbers === 'string') out.number = layer.numbers;
    if (typeof layer.types === 'string') out.type = layer.types;
    if (typeof layer.functions === 'string') out.fn = layer.functions;
    if (typeof layer.variables === 'string') {
      out.variable = layer.variables;
      out.prop = layer.variables;
    }
    if (Array.isArray(layer.textMateRules)) {
      const customRules = layer.textMateRules as TextMateRule[];
      const overridePalette = extractTokenPalette(customRules, false);
      if (matchBestTextMateRule(customRules, ['comment'])) out.comment = overridePalette.comment;
      if (matchBestTextMateRule(customRules, ['string'])) out.string = overridePalette.string;
      if (matchBestTextMateRule(customRules, ['storage.type', 'keyword'])) out.keyword = overridePalette.keyword;
      if (matchBestTextMateRule(customRules, ['keyword.control'])) out.control = overridePalette.control;
      if (matchBestTextMateRule(customRules, ['constant.numeric'])) out.number = overridePalette.number;
      if (matchBestTextMateRule(customRules, ['entity.name.type', 'support.type'])) out.type = overridePalette.type;
      if (matchBestTextMateRule(customRules, ['entity.name.function'])) out.fn = overridePalette.fn;
      if (matchBestTextMateRule(customRules, ['variable'])) out.variable = overridePalette.variable;
    }
  }
  return out;
}

/**
 * Reads the user's live VS Code editor settings and active color theme,
 * generating a CSS block so diff & merge webviews visually match the VS Code editor.
 */
export function buildEditorThemeSnapshot(): EditorThemeSnapshot {
  const editorCfg = vscode.workspace.getConfiguration('editor');
  const workbenchCfg = vscode.workspace.getConfiguration('workbench');

  const fontSize = editorCfg.get<number>('fontSize', 14);
  const lineHeightSetting = editorCfg.get<number>('lineHeight', 0);
  const tabSize = editorCfg.get<number>('tabSize', 4);
  const fontLigatures = editorCfg.get<boolean | string>('fontLigatures', false);
  const themeName = workbenchCfg.get<string>('colorTheme', '');

  const kind = vscode.window.activeColorTheme.kind;
  const isLight = kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight;
  const rowHeight = computeEditorLineHeight(fontSize, lineHeightSetting);

  const themeFile = themeName ? findActiveThemeFile(themeName) : undefined;
  const rules = themeFile ? loadThemeRulesRecursive(themeFile) : [];
  const basePalette = extractTokenPalette(rules, isLight);
  const palette = applyUserTokenOverrides(basePalette, themeName);

  const ligaturesCss = fontLigatures === false ? 'none' : 'normal';

  const css = [
    ':root {',
    `  --ig-editor-font-size: ${fontSize}px;`,
    `  --ig-diff-row-height: ${rowHeight}px;`,
    `  --ig-editor-tab-size: ${tabSize};`,
    `  --ig-editor-ligatures: ${ligaturesCss};`,
    `  --ig-tok-keyword: ${palette.keyword};`,
    `  --ig-tok-control: ${palette.control};`,
    `  --ig-tok-string: ${palette.string};`,
    `  --ig-tok-number: ${palette.number};`,
    `  --ig-tok-comment: ${palette.comment};`,
    `  --ig-tok-comment-style: ${palette.commentItalic ? 'italic' : 'normal'};`,
    `  --ig-tok-type: ${palette.type};`,
    `  --ig-tok-fn: ${palette.fn};`,
    `  --ig-tok-variable: ${palette.variable};`,
    `  --ig-tok-prop: ${palette.prop};`,
    `  --ig-tok-tag: ${palette.tag};`,
    '}',
  ].join('\n');

  return { css, rowHeight, fontSize, tabSize };
}
