import { addDays, startOfDay, toYmd } from './dateUtils';

export type RepeatFreq = '' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export type WeekdayCode = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export const WEEKDAY_CODES: readonly WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export interface ParsedRruleParts {
  freq: RepeatFreq;
  untilYmd: string;
  extraParts: string[];
}

export interface DetailedRruleParts {
  freq: RepeatFreq;
  interval: number;
  byDay: WeekdayCode[];
  untilYmd: string;
  extraParts: string[];
}

const VALID_WEEKDAYS = new Set<string>(WEEKDAY_CODES);

const VALID_FREQS = new Set<string>(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUntilUtc(date: Date): string {
  return (
    String(date.getUTCFullYear()).padStart(4, '0') +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    'T' +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    'Z'
  );
}

function parseUntilTokenToYmd(rawVal: string): string {
  const clean = rawVal.trim().toUpperCase();
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (m[4] !== undefined) {
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    const ss = Number(m[6]);
    const dt = m[7] === 'Z' ? new Date(Date.UTC(y, mo - 1, d, hh, mm, ss)) : new Date(y, mo - 1, d, hh, mm, ss);
    return toYmd(dt);
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function parseRruleParts(rrule: string | null | undefined): ParsedRruleParts {
  if (!rrule || !rrule.trim()) {
    return { freq: '', untilYmd: '', extraParts: [] };
  }
  let freq: RepeatFreq = '';
  let untilYmd = '';
  const extraParts: string[] = [];

  for (const part of rrule.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).toUpperCase();
    const val = trimmed.slice(eq + 1).trim();

    if (key === 'FREQ') {
      const upper = val.toUpperCase();
      if (VALID_FREQS.has(upper)) {
        freq = upper as RepeatFreq;
      }
    } else if (key === 'UNTIL') {
      untilYmd = parseUntilTokenToYmd(val);
    } else {
      extraParts.push(`${key}=${val}`);
    }
  }

  return { freq, untilYmd, extraParts };
}

export function buildRruleString(
  freq: RepeatFreq,
  untilYmd: string,
  allDay: boolean,
  extraParts: readonly string[] = []
): string | null {
  if (!freq) return null;
  const parts: string[] = [`FREQ=${freq}`];

  const cleanUntil = untilYmd.trim().slice(0, 10);
  const hasUntil = /^\d{4}-\d{2}-\d{2}$/.test(cleanUntil);

  for (const raw of extraParts) {
    const upper = raw.toUpperCase();
    if (upper.startsWith('FREQ=') || upper.startsWith('UNTIL=')) continue;
    if (hasUntil && upper.startsWith('COUNT=')) continue;
    parts.push(raw);
  }

  if (hasUntil) {
    if (allDay) {
      parts.push(`UNTIL=${cleanUntil.replace(/-/g, '')}`);
    } else {
      const [y, m, d] = cleanUntil.split('-').map(Number);
      const endOfLocalDay = new Date(y, m - 1, d, 23, 59, 59, 0);
      parts.push(`UNTIL=${formatUntilUtc(endOfLocalDay)}`);
    }
  }

  return parts.join(';');
}

export function parseRruleDetails(rrule: string | null | undefined): DetailedRruleParts {
  const base = parseRruleParts(rrule);
  let interval = 1;
  const byDay: WeekdayCode[] = [];
  const remainingExtra: string[] = [];

  for (const part of base.extraParts) {
    const eq = part.indexOf('=');
    const key = eq > 0 ? part.slice(0, eq).toUpperCase() : '';
    const val = eq > 0 ? part.slice(eq + 1).trim() : '';

    if (key === 'INTERVAL') {
      const parsed = Number.parseInt(val, 10);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 99) {
        interval = parsed;
      }
    } else if (key === 'BYDAY' && base.freq === 'WEEKLY') {
      const tokens = val.split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);
      const validSimple = tokens.length > 0 && tokens.every((t) => VALID_WEEKDAYS.has(t));
      if (validSimple) {
        for (const t of tokens) {
          if (!byDay.includes(t as WeekdayCode)) byDay.push(t as WeekdayCode);
        }
      } else {
        remainingExtra.push(part);
      }
    } else {
      remainingExtra.push(part);
    }
  }

  return {
    freq: base.freq,
    interval,
    byDay,
    untilYmd: base.untilYmd,
    extraParts: remainingExtra,
  };
}

export function buildDetailedRruleString(opts: {
  freq: RepeatFreq;
  interval?: number;
  byDay?: readonly WeekdayCode[];
  untilYmd?: string;
  allDay: boolean;
  extraParts?: readonly string[];
}): string | null {
  if (!opts.freq) return null;

  const extra: string[] = [];
  const interval = Math.max(1, Math.min(99, Math.round(opts.interval ?? 1)));
  if (interval > 1) {
    extra.push(`INTERVAL=${interval}`);
  }

  const cleanByDay =
    opts.freq === 'WEEKLY' && opts.byDay?.length
      ? WEEKDAY_CODES.filter((code) => opts.byDay!.includes(code))
      : [];
  if (cleanByDay.length > 0) {
    extra.push(`BYDAY=${cleanByDay.join(',')}`);
  }

  for (const raw of opts.extraParts || []) {
    const upper = raw.toUpperCase();
    if (upper.startsWith('INTERVAL=')) continue;
    if (cleanByDay.length > 0 && upper.startsWith('BYDAY=')) continue;
    extra.push(raw);
  }

  return buildRruleString(opts.freq, opts.untilYmd || '', opts.allDay, extra);
}

export function truncateRruleBeforeOccurrence(
  rrule: string,
  occStartMs: number,
  allDay: boolean
): string {
  const cleanParts = rrule
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => {
      const u = p.toUpperCase();
      return !u.startsWith('UNTIL=') && !u.startsWith('COUNT=');
    });

  if (allDay) {
    const prevDay = addDays(startOfDay(new Date(occStartMs)), -1);
    cleanParts.push(`UNTIL=${toYmd(prevDay).replace(/-/g, '')}`);
  } else {
    const cutoff = new Date(occStartMs - 1000);
    cleanParts.push(`UNTIL=${formatUntilUtc(cutoff)}`);
  }

  return cleanParts.join(';');
}
