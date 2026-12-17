import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EVENT_DURATION_MS,
  computeAllDaySpanDays,
  computeAutoEndAllDay,
  computeAutoEndDateTime,
  normalizeEventRange,
} from '../eventFormUtils';

describe('eventFormUtils', () => {
  it('defaults timed end time to +60 minutes when start time is set (e.g. 13:00 -> 14:00)', () => {
    expect(DEFAULT_EVENT_DURATION_MS).toBe(3_600_000);
    expect(computeAutoEndDateTime('2026-09-20T13:00')).toBe('2026-09-20T14:00');
  });

  it('wraps timed end time smoothly across midnight', () => {
    expect(computeAutoEndDateTime('2026-09-20T23:30')).toBe('2026-09-21T00:30');
  });

  it('preserves custom timed durations when start time shifts', () => {
    const ninetyMinMs = 90 * 60_000;
    expect(computeAutoEndDateTime('2026-09-20T13:00', ninetyMinMs)).toBe('2026-09-20T14:30');
    // Falls back to 60 minutes if duration is 0 or negative
    expect(computeAutoEndDateTime('2026-09-20T13:00', 0)).toBe('2026-09-20T14:00');
    expect(computeAutoEndDateTime('')).toBeNull();
  });

  it('computes and preserves all-day date spans', () => {
    expect(computeAllDaySpanDays('2026-09-20', '2026-09-20')).toBe(0);
    expect(computeAllDaySpanDays('2026-09-20', '2026-09-22')).toBe(2);
    expect(computeAllDaySpanDays('2026-09-22', '2026-09-20')).toBeNull();

    expect(computeAutoEndAllDay('2026-09-25', 0)).toBe('2026-09-25');
    expect(computeAutoEndAllDay('2026-09-25', 2)).toBe('2026-09-27');
  });

  it('normalizes event ranges and clamps end <= start to +60 minutes or same all-day', () => {
    const timed = normalizeEventRange(false, '2026-09-20T13:00', '2026-09-20T12:00');
    expect(new Date(timed.end).getTime() - new Date(timed.start).getTime()).toBe(3_600_000);

    const allDayInverted = normalizeEventRange(true, '2026-09-20', '2026-09-18');
    expect(allDayInverted).toEqual({ start: '2026-09-20', end: '2026-09-21' });

    const allDayMulti = normalizeEventRange(true, '2026-09-20', '2026-09-22');
    expect(allDayMulti).toEqual({ start: '2026-09-20', end: '2026-09-23' });
  });
});
