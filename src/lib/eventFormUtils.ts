import { addDays, toLocalDateTimeInput, toYmd } from './dateUtils';

export const DEFAULT_EVENT_DURATION_MS = 60 * 60 * 1000;
const DAY_MS = 86_400_000;

/**
 * Computes the matching end datetime string (`YYYY-MM-DDTHH:mm`) for a timed event
 * when its start input changes, preserving `durationMs` (defaulting to 60 minutes).
 */
export function computeAutoEndDateTime(
  startLocalStr: string,
  durationMs: number = DEFAULT_EVENT_DURATION_MS
): string | null {
  if (!startLocalStr) return null;
  const start = new Date(startLocalStr);
  if (Number.isNaN(start.getTime())) return null;
  const safeDuration = durationMs > 0 ? durationMs : DEFAULT_EVENT_DURATION_MS;
  return toLocalDateTimeInput(new Date(start.getTime() + safeDuration));
}

/**
 * Computes the inclusive end date (`YYYY-MM-DD`) for an all-day event when its
 * start date changes, preserving the day span.
 */
export function computeAutoEndAllDay(startYmd: string, spanDays: number = 0): string | null {
  const baseStr = startYmd.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseStr)) return null;
  const start = new Date(`${baseStr}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const safeSpan = Number.isFinite(spanDays) && spanDays > 0 ? Math.round(spanDays) : 0;
  return toYmd(addDays(start, safeSpan));
}

/**
 * Computes the number of whole days between two `YYYY-MM-DD` strings (returns `null` if invalid or inverted).
 */
export function computeAllDaySpanDays(startYmd: string, endYmd: string): number | null {
  const startBase = startYmd.slice(0, 10);
  const endBase = endYmd.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startBase) || !/^\d{4}-\d{2}-\d{2}$/.test(endBase)) return null;
  const start = new Date(`${startBase}T00:00:00`);
  const end = new Date(`${endBase}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diff = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  return diff >= 0 ? diff : null;
}

/**
 * Normalizes form start/end strings into persisted `CalendarEvent` start/end values,
 * guaranteeing timed events always have an end strictly after start (default +60 min).
 */
export function normalizeEventRange(
  allDay: boolean,
  startStr: string,
  endStr: string,
  fallbackDurationMs: number = DEFAULT_EVENT_DURATION_MS
): { start: string; end: string } {
  if (allDay) {
    const startBase = startStr.slice(0, 10);
    const startDate = new Date(`${startBase}T00:00:00`);
    const endBase = (endStr || startBase).slice(0, 10);
    const rawEnd = new Date(`${endBase}T00:00:00`);
    const endInclusive =
      Number.isNaN(rawEnd.getTime()) || rawEnd.getTime() < startDate.getTime() ? startDate : rawEnd;
    return {
      start: startBase,
      end: toYmd(addDays(endInclusive, 1)),
    };
  }

  const startDate = new Date(startStr);
  const rawEndDate = new Date(endStr);
  const safeDuration = fallbackDurationMs > 0 ? fallbackDurationMs : DEFAULT_EVENT_DURATION_MS;
  const endDate =
    Number.isNaN(rawEndDate.getTime()) || rawEndDate.getTime() <= startDate.getTime()
      ? new Date(startDate.getTime() + safeDuration)
      : rawEndDate;

  return {
    start: startDate.toISOString(),
    end: endDate.toISOString(),
  };
}
