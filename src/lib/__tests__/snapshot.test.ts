import { describe, expect, it } from 'vitest';
import { buildWidgetSnapshot } from '../snapshot';
import type { AppSettings, CalendarEvent, CalendarSource, CalendarTask } from '@/types/calendar';

describe('widget snapshot builder', () => {
  it('includes visible upcoming events and open tasks', () => {
    const now = new Date(2026, 8, 16, 12, 0, 0).getTime();

    const calendars: CalendarSource[] = [
      {
        id: 'c1',
        accountId: null,
        name: 'Arbejde',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
      {
        id: 'c2',
        accountId: null,
        name: 'Skjult',
        color: '#ef4444',
        visible: false,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
    ];

    const events: CalendarEvent[] = [
      {
        id: 'e1',
        uid: 'e1',
        calendarId: 'c1',
        title: 'Synlig aftale',
        start: '2026-09-20',
        end: '2026-09-21',
        allDay: true,
        updatedAt: '2026-09-16T00:00:00Z',
      },
      {
        id: 'e2',
        uid: 'e2',
        calendarId: 'c2',
        title: 'Skjult aftale',
        start: '2026-09-20',
        end: '2026-09-21',
        allDay: true,
        updatedAt: '2026-09-16T00:00:00Z',
      },
    ];

    const tasks: CalendarTask[] = [
      {
        id: 't1',
        uid: 't1',
        calendarId: 'c1',
        title: 'Åben opgave',
        completed: false,
        priority: 1,
        due: '2026-09-18',
        updatedAt: '2026-09-16T00:00:00Z',
      },
      {
        id: 't2',
        uid: 't2',
        calendarId: 'c1',
        title: 'Færdig opgave',
        completed: true,
        priority: 0,
        due: null,
        updatedAt: '2026-09-16T00:00:00Z',
      },
    ];

    const settings: AppSettings = {
      id: 'singleton',
      lang: 'da',
      theme: 'classic-dark',
      view: 'agenda',
      defaultView: 'month',
      dimPastEvents: true,
      hideWeekView: true,
      weekStart: 1,
      hour12: false,
      showWeekNumbers: true,
      showHolidays: false,
      defaultReminderMinutes: 15,
      autoSyncMinutes: 15,
      syncHistoryDays: 90,
      monthLayout: 'expanded',
      eventCornerStyle: 'rounded',
      eventFillStyle: 'filled',
      fontSize: 'normal',
      onboarded: true,
    };

    const snap = buildWidgetSnapshot(events, tasks, calendars, settings, now);
    expect(snap.events.map((e) => e.title)).toEqual(['Synlig aftale']);
    expect(snap.tasks.map((t) => t.title)).toEqual(['Åben opgave']);
    expect(snap.eventCornerStyle).toBe('rounded');
    expect(snap.eventFillStyle).toBe('filled');
    expect(snap.dimPastEvents).toBe(true);
  });
});
