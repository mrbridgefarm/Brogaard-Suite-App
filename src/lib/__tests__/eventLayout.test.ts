import { describe, expect, it } from 'vitest';
import { formatTimeRange } from '../dateUtils';
import { layoutDayEvents } from '../eventLayout';
import type { EventOccurrence } from '@/types/calendar';

function makeOcc(id: string, startHour: number, startMin: number, endHour: number, endMin: number): EventOccurrence {
  const base = new Date(2026, 8, 9, 0, 0, 0, 0).getTime();
  const startMs = base + (startHour * 60 + startMin) * 60_000;
  const endMs = base + (endHour * 60 + endMin) * 60_000;
  return {
    instanceId: id,
    masterId: id,
    calendarId: 'cal-1',
    title: `Event ${id}`,
    startMs,
    endMs,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    allDay: false,
    color: '#2563eb',
    calendarName: 'Arbejde',
    isRecurring: false,
    readOnly: false,
  };
}

const dayStart = new Date(2026, 8, 9, 0, 0, 0, 0).getTime();
const dayEnd = new Date(2026, 8, 10, 0, 0, 0, 0).getTime();

describe('layoutDayEvents & formatTimeRange', () => {
  it('places a single event at full width', () => {
    const res = layoutDayEvents([makeOcc('a', 9, 0, 10, 0)], dayStart, dayEnd);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ col: 0, colSpan: 1, totalCols: 1, startHours: 9, durHours: 1 });
  });

  it('places simultaneous overlapping events side by side', () => {
    const events = [makeOcc('a', 9, 0, 10, 0), makeOcc('b', 9, 30, 11, 0)];
    const res = layoutDayEvents(events, dayStart, dayEnd);
    expect(res).toHaveLength(2);
    expect(res.every((r) => r.totalCols === 2)).toBe(true);
    expect(res.map((r) => r.col).sort()).toEqual([0, 1]);
  });

  it('expands events rightwards across free columns in staggered clusters', () => {
    // 09:00-12:00 (A), 09:00-10:00 (B), 10:00-11:00 (C), 10:00-11:00 (D)
    // Cluster has 3 columns: A stays col 0 (1 col), B occupies col 1 from 09-10 -> expands into col 2 (colSpan=2)
    const events = [
      makeOcc('a', 9, 0, 12, 0),
      makeOcc('b', 9, 0, 10, 0),
      makeOcc('c', 10, 0, 11, 0),
      makeOcc('d', 10, 0, 11, 0),
    ];
    const res = layoutDayEvents(events, dayStart, dayEnd);
    const b = res.find((r) => r.occ.instanceId === 'b');
    expect(b?.totalCols).toBe(3);
    expect(b?.col).toBe(1);
    expect(b?.colSpan).toBe(2);
  });

  it('places short back-to-back events (< 30m) side by side to avoid visual overlap', () => {
    const events = [makeOcc('s1', 9, 0, 9, 10), makeOcc('s2', 9, 15, 9, 25)];
    const res = layoutDayEvents(events, dayStart, dayEnd);
    expect(res[0].totalCols).toBe(2);
    expect(res.map((r) => r.col).sort()).toEqual([0, 1]);
  });

  it('formats start-end time ranges cleanly', () => {
    const start = new Date(2026, 8, 9, 9, 0).getTime();
    const end = new Date(2026, 8, 9, 10, 30).getTime();
    const range = formatTimeRange(start, end, 'da', false);
    expect(range).toMatch(/09[.:]00–10[.:]30/);

    const instant = formatTimeRange(start, start, 'da', false);
    expect(instant).toMatch(/09[.:]00$/);
  });
});
