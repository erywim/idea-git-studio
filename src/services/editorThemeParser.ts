export interface TokenPalette {
  keyword: string;
  control: string;
  string: string;
  number: string;
  comment: string;
  commentItalic: boolean;
  type: string;
  fn: string;
  variable: string;
  prop: string;
  tag: string;
}

export interface TextMateRule {
  scope?: string | string[];
  settings?: {
    foreground?: string;
    fontStyle?: string;
  };
}

export const VSCODE_DARK_MODERN_PALETTE: TokenPalette = {
  keyword: '#569cd6',
  control: '#c586c0',
  string: '#ce9178',
  number: '#b5cea8',
  comment: '#6a9955',
  commentItalic: false,
  type: '#4ec9b0',
  fn: '#dcdcaa',
  variable: '#9cdcfe',
  prop: '#9cdcfe',
  tag: '#569cd6',
};

export const VSCODE_LIGHT_MODERN_PALETTE: TokenPalette = {
  keyword: '#0000ff',
  control: '#af00db',
  string: '#a31515',
  number: '#098658',
  comment: '#008000',
  commentItalic: false,
  type: '#267f99',
  fn: '#795e26',
  variable: '#001080',
  prop: '#001080',
  tag: '#800000',
};

/**
 * Strips // comments, block comments, and trailing commas from JSONC theme files
 * while preserving strings (including URLs containing //).
 */
export function stripJsonCommentsAndTrailingCommas(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n') {
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

/**
 * Computes pixel line height using VS Code's `editor.lineHeight` formula.
 */
export function computeEditorLineHeight(fontSize: number, lineHeightSetting: number): number {
  const safeFont = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 14;
  if (!Number.isFinite(lineHeightSetting) || lineHeightSetting <= 0) {
    return Math.max(16, Math.round(safeFont * 1.5));
  }
  if (lineHeightSetting < 8) {
    return Math.max(16, Math.round(safeFont * lineHeightSetting));
  }
  return Math.max(16, Math.round(lineHeightSetting));
}

function normalizeScopes(scope: string | string[] | undefined): string[] {
  if (!scope) {
    return [];
  }
  if (Array.isArray(scope)) {
    return scope.flatMap((s) => s.split(',').map((p) => p.trim()).filter(Boolean));
  }
  return scope.split(',').map((p) => p.trim()).filter(Boolean);
}

export function matchBestTextMateRule(
  rules: TextMateRule[],
  candidates: string[]
): TextMateRule['settings'] | undefined {
  let bestScore = -1;
  let bestSettings: TextMateRule['settings'] | undefined;

  for (const rule of rules) {
    if (!rule.settings?.foreground) {
      continue;
    }
    const scopes = normalizeScopes(rule.scope);
    for (const s of scopes) {
      for (let idx = 0; idx < candidates.length; idx++) {
        const target = candidates[idx];
        const basePriority = (candidates.length - idx) * 10;
        let score = -1;
        if (s === target) {
          score = basePriority + 5;
        } else if (target.startsWith(`${s}.`)) {
          score = basePriority + 2;
        } else if (s.startsWith(`${target}.`)) {
          score = basePriority + 1;
        }
        if (score >= bestScore && score > 0) {
          bestScore = score;
          bestSettings = rule.settings;
        }
      }
    }
  }
  return bestSettings;
}

export function extractTokenPalette(rules: TextMateRule[], isLight: boolean): TokenPalette {
  const fallback = isLight ? VSCODE_LIGHT_MODERN_PALETTE : VSCODE_DARK_MODERN_PALETTE;

  const commentRule = matchBestTextMateRule(rules, ['comment', 'comment.line', 'comment.block']);
  const keywordRule = matchBestTextMateRule(rules, ['storage.type', 'keyword', 'storage', 'constant.language']);
  const controlRule = matchBestTextMateRule(rules, ['keyword.control', 'keyword.control.flow', 'keyword']);
  const stringRule = matchBestTextMateRule(rules, ['string', 'string.quoted']);
  const numberRule = matchBestTextMateRule(rules, ['constant.numeric', 'constant']);
  const typeRule = matchBestTextMateRule(rules, ['entity.name.type', 'support.type', 'entity.name.class', 'support.class']);
  const fnRule = matchBestTextMateRule(rules, ['entity.name.function', 'support.function']);
  const varRule = matchBestTextMateRule(rules, ['variable', 'variable.other', 'variable.parameter']);
  const propRule = matchBestTextMateRule(rules, ['variable.other.property', 'support.type.property-name', 'variable']);
  const tagRule = matchBestTextMateRule(rules, ['entity.name.tag', 'keyword']);

  const commentStyle = commentRule?.fontStyle ?? '';

  return {
    keyword: keywordRule?.foreground ?? fallback.keyword,
    control: controlRule?.foreground ?? keywordRule?.foreground ?? fallback.control,
    string: stringRule?.foreground ?? fallback.string,
    number: numberRule?.foreground ?? fallback.number,
    comment: commentRule?.foreground ?? fallback.comment,
    commentItalic: commentStyle.includes('italic'),
    type: typeRule?.foreground ?? fallback.type,
    fn: fnRule?.foreground ?? fallback.fn,
    variable: varRule?.foreground ?? fallback.variable,
    prop: propRule?.foreground ?? varRule?.foreground ?? fallback.prop,
    tag: tagRule?.foreground ?? fallback.tag,
  };
}
