import type { Locale } from '../i18n';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Formats a Unix timestamp (seconds) using IntelliJ IDEA's relative date rules.
 * zh-CN examples:
 * - "刚刚" (< 1 min)
 * - "8 分钟之前" (< 60 min)
 * - "今天 14:30" (same calendar day)
 * - "昨天 12:30" (previous calendar day)
 * - "12月18日" (same year)
 * - "2024年12月18日" (earlier year)
 */
export function formatIdeaDate(
  timestampSec: number,
  locale: Locale = 'zh-CN',
  now: Date = new Date()
): string {
  const date = new Date(timestampSec * 1000);
  const diffMs = now.getTime() - date.getTime();
  const timeStr = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

  if (diffMs >= 0 && diffMs < 60 * 1000) {
    return locale === 'en' ? 'Just now' : '刚刚';
  }

  if (diffMs >= 0 && diffMs < 60 * 60 * 1000) {
    const mins = Math.floor(diffMs / (60 * 1000));
    return locale === 'en'
      ? `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`
      : `${mins} 分钟之前`;
  }

  const todayStart = startOfDay(now);
  const dateDayStart = startOfDay(date);
  const dayDiff = Math.round((todayStart - dateDayStart) / (24 * 60 * 60 * 1000));

  if (dayDiff === 0) {
    return locale === 'en' ? `Today ${timeStr}` : `今天 ${timeStr}`;
  }
  if (dayDiff === 1) {
    return locale === 'en' ? `Yesterday ${timeStr}` : `昨天 ${timeStr}`;
  }

  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (date.getFullYear() === now.getFullYear()) {
    if (locale === 'en') {
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${monthNames[date.getMonth()]} ${day}`;
    }
    return `${month}月${day}日`;
  }

  if (locale === 'en') {
    return `${date.getFullYear()}-${pad2(month)}-${pad2(day)}`;
  }
  return `${date.getFullYear()}年${month}月${day}日`;
}

export function formatFullDateTime(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
