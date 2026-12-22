import { describe, expect, it } from 'vitest';
import { buildEventIcs, buildTaskIcs, expandEvents, parseIcs } from '../ics';
import type { CalendarEvent, CalendarSource, CalendarTask } from '@/types/calendar';

const sampleCal: CalendarSource = {
  id: 'cal-1',
  accountId: null,
  name: 'Personlig',
  color: '#2563eb',
  visible: true,
  readOnly: false,
  supportsEvents: true,
  supportsTasks: true,
};

describe('ics engine', () => {
  it('round-trips a VEVENT with reminder and location', () => {
    const ev: CalendarEvent = {
      id: 'cal-1::ev-1',
      uid: 'ev-1@brogaard',
      calendarId: 'cal-1',
      title: 'Team møde',
      start: '2026-09-20T10:00:00.000Z',
      end: '2026-09-20T11:30:00.000Z',
      allDay: false,
      location: 'Mødelokale A',
      description: 'Dagsorden og status',
      reminderMinutes: 15,
      updatedAt: '2026-09-01T00:00:00.000Z',
    };

    const raw = buildEventIcs(ev);
    expect(raw).toContain('PRODID:-//Brogaard Suite//Brogaard Kalender//DA');

    const parsed = parseIcs(raw, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].title).toBe('Team møde');
    expect(parsed.events[0].location).toBe('Mødelokale A');
    expect(parsed.events[0].reminderMinutes).toBe(15);
  });

  it('expands weekly RRULE and skips EXDATEs', () => {
    const ev: CalendarEvent = {
      id: 'cal-1::rec-1',
      uid: 'rec-1@brogaard',
      calendarId: 'cal-1',
      title: 'Ugentlig synkronisering',
      start: '2026-09-01',
      end: '2026-09-02',
      allDay: true,
      rrule: 'FREQ=WEEKLY',
      exdates: ['2026-09-08'],
      updatedAt: '2026-09-01T00:00:00.000Z',
    };

    const calMap = new Map([[sampleCal.id, sampleCal]]);
    const occs = expandEvents(
      [ev],
      calMap,
      new Date(2026, 8, 1, 0, 0, 0),
      new Date(2026, 8, 25, 0, 0, 0)
    );

    expect(occs.map((o) => o.startIso)).toEqual(['2026-09-01', '2026-09-15', '2026-09-22']);
  });

  it('round-trips a VTODO task with due date and priority', () => {
    const task: CalendarTask = {
      id: 'cal-1::t-1',
      uid: 't-1@brogaard',
      calendarId: 'cal-1',
      title: 'Send faktura',
      due: '2026-09-22',
      completed: false,
      priority: 1,
      updatedAt: '2026-09-01T00:00:00.000Z',
    };

    const raw = buildTaskIcs(task);
    const parsed = parseIcs(raw, 'cal-1');
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.tasks[0].title).toBe('Send faktura');
    expect(parsed.tasks[0].due).toBe('2026-09-22');
    expect(parsed.tasks[0].priority).toBe(1);
    expect(parsed.tasks[0].completed).toBe(false);
  });

  it('parses SOGo ICS with carriage returns and Danish characters/mojibake', () => {
    const sogoIcs =
      'BEGIN:VCALENDAR\rVERSION:2.0\rBEGIN:VEVENT\rUID:dk-1\rDTSTART:20260920T090000Z\rDTEND:20260920T100000Z\rSUMMARY:BestyrelsesmÃ¸de i Ã…lborg\rLOCATION:SÃ¸gade 12, Ã†rÃ¸skÃ¸bing\rEND:VEVENT\rEND:VCALENDAR';

    const parsed = parseIcs(sogoIcs, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].title).toBe('Bestyrelsesmøde i Ålborg');
    expect(parsed.events[0].location).toBe('Søgade 12, Ærøskøbing');
  });

  it('round-trips ORGANIZER, ATTENDEE statuses, and RECURRENCE-ID overrides cleanly', () => {
    const ev: CalendarEvent = {
      id: 'cal-1::series-1',
      uid: 'series-1@brogaard',
      calendarId: 'cal-1',
      title: 'Ugentligt statusmøde',
      start: '2026-09-01',
      end: '2026-09-02',
      allDay: true,
      rrule: 'FREQ=WEEKLY;UNTIL=20260922',
      organizer: { email: 'arrangoer@eksempel.dk', name: 'Arrangør' },
      attendees: [
        { email: 'anne@eksempel.dk', name: 'Anne', status: 'ACCEPTED', role: 'REQ-PARTICIPANT', rsvp: true },
        { email: 'bo@eksempel.dk', status: 'TENTATIVE', role: 'REQ-PARTICIPANT', rsvp: true },
      ],
      recurrenceOverrides: [
        {
          recurrenceId: '2026-09-08',
          title: 'Flyttet statusmøde',
          start: '2026-09-09',
          end: '2026-09-10',
          allDay: true,
          location: 'Lokale B',
          reminderMinutes: 10,
          organizer: { email: 'arrangoer@eksempel.dk', name: 'Arrangør' },
          attendees: [
            { email: 'anne@eksempel.dk', name: 'Anne', status: 'DECLINED', role: 'REQ-PARTICIPANT', rsvp: true },
          ],
        },
      ],
      updatedAt: '2026-09-01T00:00:00.000Z',
    };

    const raw = buildEventIcs(ev);
    expect(raw).toContain('ORGANIZER');
    expect(raw).toContain('ATTENDEE');
    expect(raw).toContain('RECURRENCE-ID');

    const parsed = parseIcs(raw, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    const master = parsed.events[0];
    expect(master.organizer?.email).toBe('arrangoer@eksempel.dk');
    expect(master.attendees?.map((a) => `${a.email}:${a.status}`)).toEqual([
      'anne@eksempel.dk:ACCEPTED',
      'bo@eksempel.dk:TENTATIVE',
    ]);
    expect(master.recurrenceOverrides).toHaveLength(1);
    expect(master.recurrenceOverrides?.[0].recurrenceId).toBe('2026-09-08');
    expect(master.recurrenceOverrides?.[0].title).toBe('Flyttet statusmøde');
    expect(master.recurrenceOverrides?.[0].attendees?.[0].status).toBe('DECLINED');

    const calMap = new Map([[sampleCal.id, sampleCal]]);
    const occs = expandEvents(
      [master],
      calMap,
      new Date(2026, 8, 1, 0, 0, 0),
      new Date(2026, 8, 25, 0, 0, 0)
    );

    expect(occs.map((o) => `${o.startIso}:${o.title}:${o.isRecurrenceOverride ? 'ov' : 'base'}`)).toEqual([
      '2026-09-01:Ugentligt statusmøde:base',
      '2026-09-09:Flyttet statusmøde:ov',
      '2026-09-15:Ugentligt statusmøde:base',
      '2026-09-22:Ugentligt statusmøde:base',
    ]);
  });

  it('converts STATUS:CANCELLED RECURRENCE-ID exceptions into excluded dates', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:cancel-rec-1',
      'DTSTART;VALUE=DATE:20261001',
      'DTEND;VALUE=DATE:20261002',
      'RRULE:FREQ=DAILY;COUNT=3',
      'SUMMARY:Dagligt tjek',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:cancel-rec-1',
      'RECURRENCE-ID;VALUE=DATE:20261002',
      'DTSTART;VALUE=DATE:20261002',
      'DTEND;VALUE=DATE:20261003',
      'STATUS:CANCELLED',
      'SUMMARY:Dagligt tjek',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseIcs(ics, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    const calMap = new Map([[sampleCal.id, sampleCal]]);
    const occs = expandEvents(
      parsed.events,
      calMap,
      new Date(2026, 9, 1, 0, 0, 0),
      new Date(2026, 9, 5, 0, 0, 0)
    );
    expect(occs.map((o) => o.startIso)).toEqual(['2026-10-01', '2026-10-03']);
  });

  it('keeps recurring Europe/Copenhagen wall-clock time constant across DST transition', () => {
    // 2026-03-22 is CET (UTC+1): 08:00Z = 09:00 CET
    // 2026-03-29 springs forward to CEST (UTC+2): 07:00Z = 09:00 CEST
    const ev: CalendarEvent = {
      id: 'cal-1::dst-1',
      uid: 'dst-1@brogaard',
      calendarId: 'cal-1',
      title: 'Fast morgenmøde kl. 09:00',
      start: '2026-03-22T08:00:00.000Z',
      end: '2026-03-22T09:00:00.000Z',
      allDay: false,
      timeZone: 'Europe/Copenhagen',
      rrule: 'FREQ=WEEKLY;COUNT=3',
      updatedAt: '2026-03-01T00:00:00.000Z',
    };

    const raw = buildEventIcs(ev);
    expect(raw).toContain('BEGIN:VTIMEZONE');
    expect(raw).toContain('TZID:Europe/Copenhagen');

    const parsed = parseIcs(raw, 'cal-1');
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].timeZone).toBe('Europe/Copenhagen');

    const calMap = new Map([[sampleCal.id, sampleCal]]);
    const occs = expandEvents(
      parsed.events,
      calMap,
      new Date('2026-03-20T00:00:00.000Z'),
      new Date('2026-04-10T00:00:00.000Z')
    );

    expect(occs.map((o) => o.startIso)).toEqual([
      '2026-03-22T08:00:00.000Z', // 09:00 CET
      '2026-03-29T07:00:00.000Z', // 09:00 CEST
      '2026-04-05T07:00:00.000Z', // 09:00 CEST
    ]);
  });

  it('always emits VTIMEZONE and Europe/Copenhagen TZID (never UTC Z) for non-recurring timed events', () => {
    const ev: CalendarEvent = {
      id: 'cal-1::single-tz-1',
      uid: 'single-tz-1@brogaard',
      calendarId: 'cal-1',
      title: 'Tandlæge',
      start: '2026-12-22T14:00:00.000Z', // 15:00 CET
      end: '2026-12-22T15:00:00.000Z', // 16:00 CET
      allDay: false,
      updatedAt: '2026-12-22T00:00:00.000Z',
    };

    const raw = buildEventIcs(ev);
    expect(raw).toContain('BEGIN:VTIMEZONE');
    expect(raw).toContain('TZID:Europe/Copenhagen');
    expect(raw).toContain('DTSTART;TZID=Europe/Copenhagen:20261222T150000');
    expect(raw).toContain('DTEND;TZID=Europe/Copenhagen:20261222T160000');

    const parsed = parseIcs(raw, 'cal-1');
    expect(parsed.events[0].timeZone).toBe('Europe/Copenhagen');
    expect(parsed.events[0].start).toBe('2026-12-22T14:00:00.000Z');
    expect(parsed.events[0].end).toBe('2026-12-22T15:00:00.000Z');

    // Explicit Europe/Berlin stays Europe/Berlin; explicit UTC falls back to Europe/Copenhagen
    const berlinRaw = buildEventIcs({ ...ev, timeZone: 'Europe/Berlin' });
    expect(berlinRaw).toContain('DTSTART;TZID=Europe/Berlin:20261222T150000');

    const utcFallbackRaw = buildEventIcs({ ...ev, timeZone: 'UTC' });
    expect(utcFallbackRaw).toContain('DTSTART;TZID=Europe/Copenhagen:20261222T150000');
  });
});
