import { describe, expect, it } from 'vitest';
import type { EventOccurrence } from '@/types/calendar';
import { addDays } from '../dateUtils';
import { layoutWeekEvents } from '../monthWeekLayout';

function makeWeek(startYmd: string): Date[] {
  const base = new Date(`${startYmd}T00:00:00`);
  return Array.from({ length: 7 }, (_, i) => addDays(base, i));
}

function makeAllDayOcc(id: string, title: string, startYmd: string, endExclusiveYmd: string): EventOccurrence {
  const start = new Date(`${startYmd}T00:00:00`);
  const end = new Date(`${endExclusiveYmd}T00:00:00`);
  return {
    instanceId: id,
    masterId: id,
    calendarId: 'cal-1',
    title,
    startMs: start.getTime(),
    endMs: end.getTime(),
    startIso: startYmd,
    endIso: endExclusiveYmd,
    allDay: true,
    color: '#2563eb',
    calendarName: 'Personlig',
    isRecurring: false,
    readOnly: false,
  };
}

function makeTimedOcc(id: string, title: string, startIso: string, endIso: string): EventOccurrence {
  return {
    instanceId: id,
    masterId: id,
    calendarId: 'cal-1',
    title,
    startMs: new Date(startIso).getTime(),
    endMs: new Date(endIso).getTime(),
    startIso,
    endIso,
    allDay: false,
    color: '#059669',
    calendarName: 'Arbejde',
    isRecurring: false,
    readOnly: false,
  };
}

describe('monthWeekLayout', () => {
  it('spans a multi-day event continuously across Mon-Fri and packs single-day events neatly', () => {
    const week = makeWeek('2026-12-21'); // Mon Dec 21 .. Sun Dec 27
    const holiday1 = makeAllDayOcc('hol-1', 'Juleferie', '2026-12-21', '2026-12-26'); // Mon..Fri
    const holiday2 = makeAllDayOcc('hol-2', 'Juleferie 2', '2026-12-21', '2026-12-26'); // Mon..Fri
    const monTimed = makeTimedOcc('t1', '7-12', '2026-12-21T07:00:00', '2026-12-21T12:00:00');
    const satEvent = makeAllDayOcc('sat1', '2. juledag', '2026-12-26', '2026-12-27');

    const res = layoutWeekEvents(week, [monTimed, satEvent, holiday1, holiday2], 7);
    const bar1 = res.bars.find((b) => b.occ.instanceId === 'hol-1');
    const bar2 = res.bars.find((b) => b.occ.instanceId === 'hol-2');
    const monBar = res.bars.find((b) => b.occ.instanceId === 't1');
    const satBar = res.bars.find((b) => b.occ.instanceId === 'sat1');

    expect(bar1).toMatchObject({
      startCol: 0,
      endCol: 4,
      span: 5,
      lane: 0,
      isMultiDay: true,
      continuesBefore: false,
      continuesAfter: false,
    });
    expect(bar2).toMatchObject({
      startCol: 0,
      endCol: 4,
      span: 5,
      lane: 1,
      isMultiDay: true,
    });
    // Monday single-day event drops below both multi-day lanes (lane 2)
    expect(monBar).toMatchObject({ startCol: 0, endCol: 0, span: 1, lane: 2, isMultiDay: false });
    // Saturday single-day event uses the free top lane (lane 0)
    expect(satBar).toMatchObject({ startCol: 5, endCol: 5, span: 1, lane: 0 });
  });

  it('clips multi-week events with continuesAfter in week 1 and continuesBefore in week 2', () => {
    const w1 = makeWeek('2026-11-30'); // Nov 30 .. Dec 6
    const w2 = makeWeek('2026-12-07'); // Dec 7 .. Dec 13
    const ferie = makeAllDayOcc('ferie', 'Ferie', '2026-12-04', '2026-12-09'); // Fri Dec 4 .. Tue Dec 8

    const r1 = layoutWeekEvents(w1, [ferie], 7);
    const r2 = layoutWeekEvents(w2, [ferie], 7);

    expect(r1.bars[0]).toMatchObject({
      startCol: 4,
      endCol: 6,
      span: 3,
      continuesBefore: false,
      continuesAfter: true,
      isMultiDay: true,
    });
    expect(r2.bars[0]).toMatchObject({
      startCol: 0,
      endCol: 1,
      span: 2,
      continuesBefore: true,
      continuesAfter: false,
      isMultiDay: true,
    });
  });

  it('tracks overflow counts per column when more than maxLanes events occur', () => {
    const week = makeWeek('2026-12-14');
    const occs: EventOccurrence[] = [];
    for (let i = 0; i < 9; i++) {
      occs.push(makeTimedOcc(`e-${i}`, `Aftale ${i}`, `2026-12-17T0${i % 9}:00:00`, `2026-12-17T1${i % 9}:00:00`));
    }

    const res = layoutWeekEvents(week, occs, 7);
    expect(res.bars).toHaveLength(7);
    expect(res.usedLanes).toBe(7);
    expect(res.overflowByCol).toEqual([0, 0, 0, 2, 0, 0, 0]);
  });
});
