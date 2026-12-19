export interface SyntaxToken {
  text: string;
  className?: string;
}

const CONTROL_KEYWORDS = new Set([
  'import', 'export', 'from', 'return', 'if', 'else', 'elif', 'for', 'while', 'do',
  'switch', 'case', 'default', 'break', 'continue', 'try', 'catch', 'except', 'finally',
  'throw', 'raise', 'await', 'yield', 'range', 'defer', 'go', 'select', 'match', 'loop',
  'when', 'with', 'pass', 'as', 'in', 'of',
]);

const BUILTIN_TYPES = new Set([
  'string', 'number', 'boolean', 'bool', 'byte', 'rune', 'int', 'int8', 'int16', 'int32',
  'int64', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'uintptr', 'float', 'float32',
  'float64', 'double', 'char', 'short', 'long', 'error', 'any', 'unknown', 'never', 'void',
  'object', 'usize', 'isize', 'str', 'u8', 'u16', 'u32', 'u64', 'i8', 'i16', 'i32', 'i64',
  'f32', 'f64',
]);

const KEYWORDS_BY_LANG: Record<string, Set<string>> = {
  typescript: new Set([
    'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function', 'return',
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try',
    'catch', 'finally', 'throw', 'new', 'class', 'extends', 'implements', 'interface',
    'type', 'enum', 'async', 'await', 'public', 'private', 'protected', 'readonly',
    'static', 'abstract', 'as', 'in', 'of', 'typeof', 'keyof', 'void', 'null', 'undefined',
    'true', 'false', 'this', 'super', 'declare', 'namespace',
  ]),
  javascript: new Set([
    'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function', 'return',
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try',
    'catch', 'finally', 'throw', 'new', 'class', 'extends', 'async', 'await', 'in', 'of',
    'typeof', 'void', 'null', 'undefined', 'true', 'false', 'this', 'super',
  ]),
  java: new Set([
    'package', 'import', 'public', 'private', 'protected', 'class', 'interface', 'enum',
    'record', 'extends', 'implements', 'static', 'final', 'abstract', 'void', 'return',
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue',
    'try', 'catch', 'finally', 'throw', 'throws', 'new', 'this', 'super', 'null', 'true',
    'false', 'var',
  ]),
  kotlin: new Set([
    'package', 'import', 'fun', 'val', 'var', 'class', 'object', 'interface', 'data',
    'sealed', 'override', 'open', 'private', 'public', 'internal', 'return', 'if', 'else',
    'when', 'for', 'while', 'try', 'catch', 'finally', 'throw', 'null', 'true', 'false',
    'is', 'in', 'as', 'suspend', 'companion', 'this', 'super',
  ]),
  go: new Set([
    'package', 'import', 'func', 'var', 'const', 'type', 'struct', 'interface', 'map',
    'chan', 'go', 'defer', 'return', 'if', 'else', 'for', 'range', 'switch', 'case',
    'default', 'break', 'continue', 'select', 'nil', 'true', 'false', 'make', 'new', 'len', 'cap', 'append',
  ]),
  python: new Set([
    'import', 'from', 'as', 'def', 'class', 'return', 'yield', 'if', 'elif', 'else',
    'for', 'while', 'break', 'continue', 'try', 'except', 'finally', 'raise', 'with',
    'pass', 'lambda', 'async', 'await', 'and', 'or', 'not', 'in', 'is', 'None', 'True', 'False',
  ]),
  rust: new Set([
    'fn', 'let', 'mut', 'const', 'pub', 'use', 'mod', 'struct', 'enum', 'impl', 'trait',
    'for', 'in', 'while', 'loop', 'if', 'else', 'match', 'return', 'break', 'continue',
    'async', 'await', 'where', 'type', 'as', 'ref', 'move', 'self', 'Self', 'true', 'false',
  ]),
  sql: new Set([
    'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
    'CREATE', 'TABLE', 'ALTER', 'DROP', 'INDEX', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON',
    'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'AND', 'OR', 'NOT', 'NULL', 'AS',
  ]),
  shell: new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'case', 'esac',
    'function', 'return', 'local', 'export', 'set', 'echo', 'exit', 'true', 'false',
  ]),
  cpp: new Set([
    'include', 'define', 'struct', 'class', 'namespace', 'using', 'template', 'typename',
    'public', 'private', 'protected', 'const', 'constexpr', 'static', 'virtual', 'override',
    'auto', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue',
    'nullptr', 'true', 'false',
  ]),
};

/**
 * Lightweight, fast single-line syntax tokenizer aligned with VS Code TextMate scopes.
 * Zero external dependencies and safely handles arbitrarily long lines.
 */
export function tokenizeSyntaxLine(line: string, language: string): SyntaxToken[] {
  if (!line || language === 'plaintext' || line.length > 1200) {
    return line ? [{ text: line }] : [];
  }

  const tokens: SyntaxToken[] = [];
  const keywords = KEYWORDS_BY_LANG[language];
  const isHashComment = language === 'python' || language === 'shell' || language === 'yaml' || language === 'dockerfile';
  const isSql = language === 'sql';
  const isXml = language === 'html' || language === 'xml';
  const isJson = language === 'json';

  const pattern = isXml
    ? /(<!--[\s\S]*?-->|<\/?[A-Za-z0-9_:-]+|\s+|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z0-9_-]+(?==)|.)/g
    : isHashComment
      ? /(#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_]*|\s+|.)/g
      : isSql
        ? /(--.*$|'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_]*|\s+|.)/g
        : /(\/\/.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b|[A-Za-z_$][A-Za-z0-9_$]*|\s+|.)/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    const text = match[0];
    let className: string | undefined;

    if (
      text.startsWith('//') ||
      text.startsWith('/*') ||
      text.startsWith('<!--') ||
      (isHashComment && text.startsWith('#')) ||
      (isSql && text.startsWith('--'))
    ) {
      className = 'tok-comment';
    } else if (
      (text.startsWith('"') && text.length >= 2) ||
      (text.startsWith("'") && text.length >= 2) ||
      (text.startsWith('`') && text.length >= 2)
    ) {
      if (isJson && /^\s*:/.test(line.slice(pattern.lastIndex))) {
        className = 'tok-prop';
      } else {
        className = 'tok-string';
      }
    } else if (/^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)$/.test(text)) {
      className = 'tok-number';
    } else if (isXml && text.startsWith('<')) {
      className = 'tok-tag';
    } else if (keywords && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text)) {
      const lookup = isSql ? text.toUpperCase() : text;
      const nextChar = line[pattern.lastIndex];
      if (!isSql && CONTROL_KEYWORDS.has(text) && keywords.has(lookup)) {
        className = 'tok-control';
      } else if (keywords.has(lookup)) {
        className = 'tok-keyword';
      } else if (!isSql && BUILTIN_TYPES.has(text)) {
        className = 'tok-type';
      } else if (nextChar === '(') {
        className = 'tok-fn';
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(text) && text.length > 1) {
        className = 'tok-type';
      } else if (!isSql) {
        className = 'tok-variable';
      }
    }

    const prev = tokens[tokens.length - 1];
    if (prev && prev.className === className) {
      prev.text += text;
    } else {
      tokens.push({ text, className });
    }
  }

  return tokens;
}
