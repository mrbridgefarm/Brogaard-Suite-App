import type {
  AppSettings,
  CalendarEvent,
  CalendarSource,
  CalendarTask,
  WidgetSnapshot,
} from '@/types/calendar';
import { getHolidayOccurrencesInRange } from './danishHolidays';
import { expandEvents } from './ics';

export function buildWidgetSnapshot(
  events: CalendarEvent[],
  tasks: CalendarTask[],
  calendars: CalendarSource[],
  settings: AppSettings,
  nowMs: number = Date.now()
): WidgetSnapshot {
  const calMap = new Map(calendars.map((c) => [c.id, c]));
  const startDay = new Date(nowMs);
  startDay.setHours(0, 0, 0, 0);
  startDay.setDate(startDay.getDate() - 1);

  const endDay = new Date(nowMs);
  endDay.setHours(23, 59, 59, 999);
  endDay.setDate(endDay.getDate() + 90);

  const occurrences = expandEvents(events, calMap, startDay, endDay);
  if (settings.showHolidays) {
    occurrences.push(...getHolidayOccurrencesInRange(startDay, endDay, settings.lang));
    occurrences.sort((a, b) => a.startMs - b.startMs);
  }

  const snapEvents = occurrences.map((occ) => ({
    id: occ.masterId,
    title: occ.title,
    start: occ.startMs,
    end: occ.endMs,
    allDay: occ.allDay,
    color: occ.color,
    location: occ.location,
  }));

  const snapTasks = tasks
    .filter((t) => !t.deleted && !t.completed)
    .filter((t) => {
      const cal = calMap.get(t.calendarId);
      return !cal || cal.visible;
    })
    .map((t) => {
      let dueMs: number | null = null;
      if (t.due) {
        if (t.due.length === 10) {
          const [y, m, d] = t.due.split('-').map(Number);
          dueMs = new Date(y, m - 1, d, 23, 59, 0, 0).getTime();
        } else {
          const parsed = new Date(t.due).getTime();
          dueMs = Number.isFinite(parsed) ? parsed : null;
        }
      }
      const cal = calMap.get(t.calendarId);
      return {
        id: t.id,
        title: t.title,
        due: dueMs,
        priority: t.priority,
        color: cal?.color || '#2563eb',
      };
    })
    .sort((a, b) => {
      if (a.due !== null && b.due !== null && a.due !== b.due) return a.due - b.due;
      if (a.due !== null && b.due === null) return -1;
      if (a.due === null && b.due !== null) return 1;
      const pa = a.priority === 0 ? 99 : a.priority;
      const pb = b.priority === 0 ? 99 : b.priority;
      return pa - pb;
    });

  return {
    version: 1,
    generatedAt: nowMs,
    lang: settings.lang,
    hour12: settings.hour12,
    weekStart: settings.weekStart,
    eventCornerStyle: settings.eventCornerStyle,
    eventFillStyle: settings.eventFillStyle,
    dimPastEvents: settings.dimPastEvents,
    events: snapEvents,
    tasks: snapTasks,
  };
}
