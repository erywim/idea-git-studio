export function applyEditorThemeCss(css: string): void {
  let el = document.getElementById('ig-vscode-editor-theme');
  if (!el) {
    el = document.createElement('style');
    el.id = 'ig-vscode-editor-theme';
    document.head.appendChild(el);
  }
  el.textContent = css;
  window.dispatchEvent(new CustomEvent('ig-editor-theme-changed'));
}

export function readEditorRowHeight(): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--ig-diff-row-height')
    .trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed >= 16 ? parsed : 21;
}
