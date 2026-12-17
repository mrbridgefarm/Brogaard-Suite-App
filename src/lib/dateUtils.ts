import type { Lang, WeekStart } from '@/types/calendar';

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function addDays(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0, 0, 0, 0);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function toYmd(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getIsoWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export function startOfWeek(date: Date, weekStart: WeekStart): Date {
  const d = startOfDay(date);
  const diff = (d.getDay() - weekStart + 7) % 7;
  return addDays(d, -diff);
}

export function formatMonthYear(date: Date, lang: Lang): string {
  const raw = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'da-DK', {
    month: 'long',
    year: 'numeric',
  }).format(date);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function formatMonthShort(date: Date, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'da-DK', {
    month: 'short',
  }).format(date);
}

export function formatWeekdayShort(date: Date, lang: Lang): string {
  const raw = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'da-DK', {
    weekday: 'short',
  }).format(date);
  const clean = raw.replace(/\.$/, '');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function formatTime(ms: number, lang: Lang, hour12: boolean): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'da-DK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  }).format(new Date(ms));
}

export function formatTimeRange(startMs: number, endMs: number, lang: Lang, hour12: boolean): string {
  const startStr = formatTime(startMs, lang, hour12);
  if (endMs > startMs) {
    return `${startStr}–${formatTime(endMs, lang, hour12)}`;
  }
  return startStr;
}

export function contrastTextForHex(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.65 ? '#0f172a' : '#ffffff';
}
