export type Locale = 'zh-CN' | 'en';

export function resolveLocale(configured: string | undefined, vscodeLanguage: string): Locale {
  if (configured === 'en') {
    return 'en';
  }
  if (configured === 'zh-CN') {
    return 'zh-CN';
  }
  return vscodeLanguage.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export function t(locale: Locale, zh: string, en: string, vars?: Record<string, string | number>): string {
  const template = locale === 'en' ? en : zh;
  if (!vars) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}
