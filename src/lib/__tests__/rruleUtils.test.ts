import { describe, expect, it } from 'vitest';
import type { CalendarEvent, CalendarSource } from '@/types/calendar';
import { buildEventIcs, expandEvents, parseIcs } from '../ics';
import {
  buildDetailedRruleString,
  buildRruleString,
  parseRruleDetails,
  parseRruleParts,
  truncateRruleBeforeOccurrence,
} from '../rruleUtils';

const TEST_CAL: CalendarSource = {
  id: 'cal-1',
  accountId: null,
  name: 'Personlig',
  color: '#2563eb',
  visible: true,
  readOnly: false,
  supportsEvents: true,
  supportsTasks: false,
};

describe('rruleUtils', () => {
  it('parses and builds RRULE strings with optional UNTIL end date', () => {
    expect(parseRruleParts(null)).toEqual({ freq: '', untilYmd: '', extraParts: [] });

    const allDayRule = buildRruleString('WEEKLY', '2026-12-31', true, ['INTERVAL=2']);
    expect(allDayRule).toBe('FREQ=WEEKLY;INTERVAL=2;UNTIL=20261231');

    const parsedAllDay = parseRruleParts(allDayRule);
    expect(parsedAllDay).toEqual({
      freq: 'WEEKLY',
      untilYmd: '2026-12-31',
      extraParts: ['INTERVAL=2'],
    });

    const timedRule = buildRruleString('DAILY', '2026-12-20', false);
    expect(timedRule).toMatch(/^FREQ=DAILY;UNTIL=\d{8}T\d{6}Z$/);
    expect(parseRruleParts(timedRule).untilYmd).toBe('2026-12-20');

    expect(buildRruleString('', '2026-12-20', true)).toBeNull();
  });

  it('round-trips UNTIL through buildEventIcs -> parseIcs -> expandEvents and stops on end date', () => {
    const rrule = buildRruleString('DAILY', '2026-12-18', true);
    const ev: CalendarEvent = {
      id: 'cal-1::ev-1',
      uid: 'ev-1@brogaardkalender.dk',
      calendarId: 'cal-1',
      title: 'Daglig ferie',
      allDay: true,
      start: '2026-12-16',
      end: '2026-12-17',
      rrule,
      reminderMinutes: null,
      updatedAt: new Date().toISOString(),
    };

    const ics = buildEventIcs(ev);
    const parsed = parseIcs(ics, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].reminderMinutes).toBeNull();

    const calMap = new Map([[TEST_CAL.id, TEST_CAL]]);
    const occs = expandEvents(
      parsed.events,
      calMap,
      new Date(2026, 11, 15, 0, 0, 0),
      new Date(2026, 11, 25, 0, 0, 0)
    );
    expect(occs.map((o) => o.startIso)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
  });

  it('truncates an existing series cleanly before a chosen occurrence', () => {
    const calMap = new Map([[TEST_CAL.id, TEST_CAL]]);
    const ev: CalendarEvent = {
      id: 'cal-1::ev-2',
      uid: 'ev-2@brogaardkalender.dk',
      calendarId: 'cal-1',
      title: 'Ugentligt møde',
      allDay: false,
      start: new Date(2026, 11, 1, 10, 0, 0).toISOString(),
      end: new Date(2026, 11, 1, 11, 0, 0).toISOString(),
      rrule: 'FREQ=WEEKLY',
      updatedAt: new Date().toISOString(),
    };

    const dec15Ms = new Date(2026, 11, 15, 10, 0, 0).getTime();
    const truncated = truncateRruleBeforeOccurrence('FREQ=WEEKLY', dec15Ms, false);
    const updatedEv = { ...ev, rrule: truncated };

    const occs = expandEvents(
      [updatedEv],
      calMap,
      new Date(2026, 11, 1, 0, 0, 0),
      new Date(2026, 11, 31, 0, 0, 0)
    );
    expect(occs).toHaveLength(2); // Dec 1 and Dec 8 only
  });

  it('parses and builds custom INTERVAL and weekly BYDAY weekday rules while preserving positional BYDAY', () => {
    const built = buildDetailedRruleString({
      freq: 'WEEKLY',
      interval: 2,
      byDay: ['FR', 'MO', 'WE'],
      untilYmd: '2026-12-31',
      allDay: true,
    });
    expect(built).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=20261231');

    expect(parseRruleDetails(built)).toEqual({
      freq: 'WEEKLY',
      interval: 2,
      byDay: ['MO', 'WE', 'FR'],
      untilYmd: '2026-12-31',
      extraParts: [],
    });

    // Monthly positional BYDAY (e.g. first Monday) stays preserved in extraParts
    const monthly = parseRruleDetails('FREQ=MONTHLY;INTERVAL=3;BYDAY=1MO');
    expect(monthly).toEqual({
      freq: 'MONTHLY',
      interval: 3,
      byDay: [],
      untilYmd: '',
      extraParts: ['BYDAY=1MO'],
    });
  });
});
