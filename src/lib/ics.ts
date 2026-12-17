import ICAL from 'ical.js';
import type {
  CalendarEvent,
  CalendarSource,
  CalendarTask,
  EventAttendee,
  EventOccurrence,
  EventOrganizer,
  RecurrenceOverride,
} from '@/types/calendar';
import { dedupeAttendees, isValidEmail, normalizeEmail, normalizePartstat } from './attendeeUtils';
import { normalizeDanishText } from './davXml';
import {
  dateToIcalTimeInZone,
  getLocalTimeZone,
  getVtimezoneComponent,
  registerDefaultTimezones,
} from './timezoneUtils';

registerDefaultTimezones();

function formatIcalTime(dt: ICAL.Time | null | undefined, allDay: boolean): string {
  if (!dt) return new Date().toISOString();
  if (allDay) {
    const y = String(dt.year).padStart(4, '0');
    const m = String(dt.month).padStart(2, '0');
    const d = String(dt.day).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return dt.toJSDate().toISOString();
}

function parseYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function dateToYmd(dt: Date): string {
  const y = String(dt.getFullYear()).padStart(4, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseValarmMinutes(comp: ICAL.Component): number | null {
  const alarms = comp.getAllSubcomponents('valarm');
  if (!alarms.length) return null;
  for (const alarm of alarms) {
    const trig = alarm.getFirstPropertyValue('trigger');
    if (trig && typeof trig === 'object' && 'toSeconds' in trig && typeof trig.toSeconds === 'function') {
      const secs = Number(trig.toSeconds());
      if (Number.isFinite(secs)) {
        return Math.max(0, Math.round(-secs / 60));
      }
    }
  }
  return null;
}

function parseOrganizer(vevent: ICAL.Component): EventOrganizer | null {
  const prop = vevent.getFirstProperty('organizer');
  if (!prop) return null;
  const email = normalizeEmail(String(prop.getFirstValue() || ''));
  if (!isValidEmail(email)) return null;
  const rawCn = prop.getParameter('cn');
  const name = typeof rawCn === 'string' && rawCn.trim() ? normalizeDanishText(rawCn.trim()) : undefined;
  return { email, name };
}

function parseAttendees(vevent: ICAL.Component): EventAttendee[] {
  const list: EventAttendee[] = [];
  for (const prop of vevent.getAllProperties('attendee')) {
    const email = normalizeEmail(String(prop.getFirstValue() || ''));
    if (!isValidEmail(email)) continue;
    const rawCn = prop.getParameter('cn');
    const name = typeof rawCn === 'string' && rawCn.trim() ? normalizeDanishText(rawCn.trim()) : undefined;
    const status = normalizePartstat(prop.getParameter('partstat'));
    const rawRole = String(prop.getParameter('role') || 'REQ-PARTICIPANT').toUpperCase();
    const role: EventAttendee['role'] =
      rawRole === 'OPT-PARTICIPANT' || rawRole === 'CHAIR' || rawRole === 'NON-PARTICIPANT'
        ? rawRole
        : 'REQ-PARTICIPANT';
    const rawRsvp = String(prop.getParameter('rsvp') || 'TRUE').toUpperCase();
    list.push({
      email,
      name,
      status,
      role,
      rsvp: rawRsvp !== 'FALSE',
    });
  }
  return dedupeAttendees(list);
}

function resolveEndDate(startDate: ICAL.Time, rawEndDate: ICAL.Time | null | undefined, allDay: boolean): ICAL.Time {
  if (rawEndDate) return rawEndDate;
  const fallback = startDate.clone();
  if (allDay) {
    fallback.adjust(1, 0, 0, 0);
  } else {
    fallback.adjust(0, 1, 0, 0);
  }
  return fallback;
}

export interface ParsedIcsResult {
  events: CalendarEvent[];
  tasks: CalendarTask[];
}

export function parseIcs(
  rawIcs: string,
  calendarId: string,
  meta?: { caldavUrl?: string; etag?: string; preserveRaw?: boolean }
): ParsedIcsResult {
  const events: CalendarEvent[] = [];
  const tasks: CalendarTask[] = [];
  const nowIso = new Date().toISOString();

  const normalizedRaw = normalizeDanishText(rawIcs)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\r\n');

  let vcal: ICAL.Component;
  try {
    vcal = new ICAL.Component(ICAL.parse(normalizedRaw));
  } catch {
    return { events, tasks };
  }

  for (const vtz of vcal.getAllSubcomponents('vtimezone')) {
    const tzid = vtz.getFirstPropertyValue('tzid');
    if (typeof tzid === 'string' && tzid && !ICAL.TimezoneService.has(tzid)) {
      try {
        ICAL.TimezoneService.register(vtz);
      } catch {
        // Ignore duplicate/invalid VTIMEZONE
      }
    }
  }

  const vevents = vcal.getAllSubcomponents('vevent');
  const masterComps: Array<{ comp: ICAL.Component; ev: ICAL.Event }> = [];
  const exceptionComps: Array<{ comp: ICAL.Component; ev: ICAL.Event }> = [];

  for (const comp of vevents) {
    const ev = new ICAL.Event(comp);
    if (ev.isRecurrenceException()) {
      exceptionComps.push({ comp, ev });
    } else {
      masterComps.push({ comp, ev });
    }
  }

  const eventsByUid = new Map<string, CalendarEvent>();

  for (const { comp: vevent, ev } of masterComps) {
    const uid = ev.uid || `${calendarId}-${Math.random().toString(36).slice(2, 10)}`;
    const startDate = ev.startDate;
    if (!startDate) continue;

    const allDay = Boolean(startDate.isDate);
    const endDate = resolveEndDate(startDate, ev.endDate, allDay);

    const rruleVal = vevent.getFirstPropertyValue('rrule');
    const rrule = rruleVal ? String(rruleVal) : null;

    const exdates: string[] = [];
    for (const exProp of vevent.getAllProperties('exdate')) {
      const val = exProp.getFirstValue();
      if (val && typeof val === 'object' && 'year' in val) {
        exdates.push(formatIcalTime(val as ICAL.Time, allDay));
      }
    }

    const organizer = parseOrganizer(vevent);
    const attendees = parseAttendees(vevent);
    const dtStartProp = vevent.getFirstProperty('dtstart');
    const rawTzid = dtStartProp ? dtStartProp.getParameter('tzid') : undefined;
    const timeZone =
      !allDay && typeof rawTzid === 'string' && rawTzid.trim() && rawTzid.trim().toUpperCase() !== 'UTC'
        ? rawTzid.trim()
        : undefined;

    const parsedEvent: CalendarEvent = {
      id: `${calendarId}::${uid}`,
      uid,
      calendarId,
      title: normalizeDanishText((ev.summary || '').trim()) || '(Uden titel)',
      start: formatIcalTime(startDate, allDay),
      end: formatIcalTime(endDate, allDay),
      allDay,
      timeZone,
      description: ev.description ? normalizeDanishText(String(ev.description)) : undefined,
      location: ev.location ? normalizeDanishText(String(ev.location)) : undefined,
      rrule,
      exdates: exdates.length ? exdates : undefined,
      reminderMinutes: parseValarmMinutes(vevent),
      organizer,
      attendees: attendees.length ? attendees : undefined,
      caldavUrl: meta?.caldavUrl,
      etag: meta?.etag,
      rawIcs: meta?.preserveRaw && vevents.length === 1 ? rawIcs : undefined,
      updatedAt: nowIso,
    };

    events.push(parsedEvent);
    eventsByUid.set(uid, parsedEvent);
  }

  for (const { comp: vevent, ev } of exceptionComps) {
    const uid = ev.uid || `${calendarId}-${Math.random().toString(36).slice(2, 10)}`;
    const status = String(vevent.getFirstPropertyValue('status') || '').toUpperCase();
    const recIdTime = ev.recurrenceId;
    const master = eventsByUid.get(uid);

    if (master && recIdTime) {
      const recKey = formatIcalTime(recIdTime, master.allDay);
      if (status === 'CANCELLED') {
        const nextEx = Array.from(new Set([...(master.exdates || []), recKey]));
        master.exdates = nextEx;
        continue;
      }

      const startDate = ev.startDate;
      if (!startDate) continue;
      const ovAllDay = Boolean(startDate.isDate);
      const endDate = resolveEndDate(startDate, ev.endDate, ovAllDay);
      const ovOrganizer = parseOrganizer(vevent);
      const ovAttendees = parseAttendees(vevent);

      const override: RecurrenceOverride = {
        recurrenceId: recKey,
        title: normalizeDanishText((ev.summary || '').trim()) || '(Uden titel)',
        start: formatIcalTime(startDate, ovAllDay),
        end: formatIcalTime(endDate, ovAllDay),
        allDay: ovAllDay,
        location: ev.location ? normalizeDanishText(String(ev.location)) : undefined,
        description: ev.description ? normalizeDanishText(String(ev.description)) : undefined,
        reminderMinutes: parseValarmMinutes(vevent),
        organizer: ovOrganizer ?? undefined,
        attendees: ovAttendees.length ? ovAttendees : undefined,
      };

      const existingOverrides = master.recurrenceOverrides || [];
      const existingIdx = existingOverrides.findIndex((o) => o.recurrenceId === recKey);
      if (existingIdx >= 0) {
        existingOverrides[existingIdx] = override;
      } else {
        existingOverrides.push(override);
      }
      master.recurrenceOverrides = existingOverrides;
      continue;
    }

    if (status === 'CANCELLED') continue;
    const startDate = ev.startDate;
    if (!startDate) continue;
    const ovAllDay = Boolean(startDate.isDate);
    const endDate = resolveEndDate(startDate, ev.endDate, ovAllDay);
    const recKey = recIdTime ? formatIcalTime(recIdTime, ovAllDay) : formatIcalTime(startDate, ovAllDay);
    const attendees = parseAttendees(vevent);
    events.push({
      id: events.some((e) => e.uid === uid) ? `${calendarId}::${uid}::${recKey}` : `${calendarId}::${uid}`,
      uid,
      calendarId,
      title: normalizeDanishText((ev.summary || '').trim()) || '(Uden titel)',
      start: formatIcalTime(startDate, ovAllDay),
      end: formatIcalTime(endDate, ovAllDay),
      allDay: ovAllDay,
      description: ev.description ? normalizeDanishText(String(ev.description)) : undefined,
      location: ev.location ? normalizeDanishText(String(ev.location)) : undefined,
      rrule: null,
      reminderMinutes: parseValarmMinutes(vevent),
      organizer: parseOrganizer(vevent),
      attendees: attendees.length ? attendees : undefined,
      caldavUrl: meta?.caldavUrl,
      etag: meta?.etag,
      updatedAt: nowIso,
    });
  }

  const vtodos = vcal.getAllSubcomponents('vtodo');
  for (const vtodo of vtodos) {
    const uid = String(vtodo.getFirstPropertyValue('uid') || `${calendarId}-task-${Math.random().toString(36).slice(2, 10)}`);
    const summary = normalizeDanishText(String(vtodo.getFirstPropertyValue('summary') || '').trim()) || '(Uden titel)';
    const descriptionRaw = vtodo.getFirstPropertyValue('description');
    const dueVal = vtodo.getFirstPropertyValue('due');
    const statusRaw = String(vtodo.getFirstPropertyValue('status') || '').toUpperCase();
    const completedProp = vtodo.getFirstPropertyValue('completed');
    const priorityRaw = Number(vtodo.getFirstPropertyValue('priority') || 0);

    let due: string | null = null;
    if (dueVal && typeof dueVal === 'object' && 'year' in dueVal) {
      const dueTime = dueVal as ICAL.Time;
      due = formatIcalTime(dueTime, Boolean(dueTime.isDate));
    }

    let completedAt: string | null = null;
    if (completedProp && typeof completedProp === 'object' && 'year' in completedProp) {
      completedAt = formatIcalTime(completedProp as ICAL.Time, false);
    }

    tasks.push({
      id: `${calendarId}::${uid}`,
      uid,
      calendarId,
      title: summary,
      description: descriptionRaw ? normalizeDanishText(String(descriptionRaw)) : undefined,
      due,
      completed: statusRaw === 'COMPLETED' || Boolean(completedAt),
      completedAt,
      priority: Number.isFinite(priorityRaw) ? priorityRaw : 0,
      caldavUrl: meta?.caldavUrl,
      etag: meta?.etag,
      rawIcs: meta?.preserveRaw && vtodos.length === 1 ? rawIcs : undefined,
      updatedAt: nowIso,
    });
  }

  return { events, tasks };
}

function writeSchedulingProps(
  vevent: ICAL.Component,
  organizer?: EventOrganizer | null,
  attendees?: EventAttendee[]
) {
  if (organizer?.email && isValidEmail(organizer.email)) {
    const orgProp = new ICAL.Property('organizer');
    if (organizer.name?.trim()) orgProp.setParameter('cn', organizer.name.trim());
    orgProp.setValue(`mailto:${normalizeEmail(organizer.email)}`);
    vevent.addProperty(orgProp);
  }

  if (attendees?.length) {
    for (const att of dedupeAttendees(attendees)) {
      const attProp = new ICAL.Property('attendee');
      if (att.name?.trim()) attProp.setParameter('cn', att.name.trim());
      attProp.setParameter('role', att.role || 'REQ-PARTICIPANT');
      attProp.setParameter('partstat', att.status || 'NEEDS-ACTION');
      attProp.setParameter('rsvp', att.rsvp === false ? 'FALSE' : 'TRUE');
      attProp.setValue(`mailto:${att.email}`);
      vevent.addProperty(attProp);
    }
  }
}

function writeEventCoreProps(
  vevent: ICAL.Component,
  fields: {
    uid: string;
    title: string;
    start: string;
    end: string;
    allDay: boolean;
    location?: string;
    description?: string;
    reminderMinutes?: number | null;
    organizer?: EventOrganizer | null;
    attendees?: EventAttendee[];
  },
  tzid?: string
) {
  vevent.updatePropertyWithValue('uid', fields.uid);
  vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
  vevent.updatePropertyWithValue('summary', fields.title);

  if (fields.allDay) {
    const startYmd = fields.start.slice(0, 10);
    const endYmd = fields.end.slice(0, 10);
    const dtStart = ICAL.Time.fromDateString(startYmd);
    let dtEnd = ICAL.Time.fromDateString(endYmd);
    if (dtEnd.compare(dtStart) <= 0) {
      dtEnd = dtStart.clone();
      dtEnd.adjust(1, 0, 0, 0);
    }
    vevent.updatePropertyWithValue('dtstart', dtStart);
    vevent.updatePropertyWithValue('dtend', dtEnd);
  } else {
    const s = new Date(fields.start);
    const e = new Date(fields.end);
    const safeEnd = e.getTime() > s.getTime() ? e : new Date(s.getTime() + 3600_000);
    if (tzid) {
      const dtStartProp = vevent.updatePropertyWithValue('dtstart', dateToIcalTimeInZone(s, tzid));
      dtStartProp.setParameter('tzid', tzid);
      const dtEndProp = vevent.updatePropertyWithValue('dtend', dateToIcalTimeInZone(safeEnd, tzid));
      dtEndProp.setParameter('tzid', tzid);
    } else {
      vevent.updatePropertyWithValue('dtstart', ICAL.Time.fromJSDate(s, true));
      vevent.updatePropertyWithValue('dtend', ICAL.Time.fromJSDate(safeEnd, true));
    }
  }

  if (fields.location) vevent.updatePropertyWithValue('location', fields.location);
  if (fields.description) vevent.updatePropertyWithValue('description', fields.description);

  writeSchedulingProps(vevent, fields.organizer, fields.attendees);

  if (fields.reminderMinutes !== null && fields.reminderMinutes !== undefined && fields.reminderMinutes >= 0) {
    const valarm = new ICAL.Component('valarm');
    valarm.updatePropertyWithValue('action', 'DISPLAY');
    valarm.updatePropertyWithValue('description', fields.title);
    const mins = Math.round(fields.reminderMinutes);
    valarm.updatePropertyWithValue('trigger', ICAL.Duration.fromSeconds(-mins * 60));
    vevent.addSubcomponent(valarm);
  }
}

export function buildEventIcs(event: CalendarEvent): string {
  const comp = new ICAL.Component(['vcalendar', [], []]);
  comp.updatePropertyWithValue('version', '2.0');
  comp.updatePropertyWithValue('prodid', '-//Brogaard Suite//Brogaard Kalender//DA');

  let activeTzid: string | undefined;
  if (!event.allDay && (event.rrule || event.timeZone)) {
    const candidate = event.timeZone || getLocalTimeZone();
    const vtzComp = getVtimezoneComponent(candidate);
    if (vtzComp) {
      comp.addSubcomponent(vtzComp);
      activeTzid = candidate;
    }
  }

  const vevent = new ICAL.Component('vevent');
  writeEventCoreProps(vevent, event, activeTzid);

  if (event.rrule) {
    try {
      const recur = ICAL.Recur.fromString(event.rrule);
      vevent.updatePropertyWithValue('rrule', recur);
    } catch {
      // Skip invalid rule
    }
  }

  const overrideRecIds = new Set((event.recurrenceOverrides || []).map((ov) => ov.recurrenceId));

  if (event.exdates?.length) {
    for (const ex of event.exdates) {
      if (overrideRecIds.has(ex)) continue;
      try {
        if (event.allDay) {
          vevent.addPropertyWithValue('exdate', ICAL.Time.fromDateString(ex.slice(0, 10)));
        } else if (activeTzid) {
          const exProp = vevent.addPropertyWithValue('exdate', dateToIcalTimeInZone(new Date(ex), activeTzid));
          exProp.setParameter('tzid', activeTzid);
        } else {
          vevent.addPropertyWithValue('exdate', ICAL.Time.fromJSDate(new Date(ex), true));
        }
      } catch {
        // Ignore invalid exdate
      }
    }
  }

  comp.addSubcomponent(vevent);

  if (event.recurrenceOverrides?.length) {
    for (const ov of event.recurrenceOverrides) {
      try {
        const ovComp = new ICAL.Component('vevent');
        writeEventCoreProps(
          ovComp,
          {
            uid: event.uid,
            title: ov.title,
            start: ov.start,
            end: ov.end,
            allDay: ov.allDay,
            location: ov.location,
            description: ov.description,
            reminderMinutes: ov.reminderMinutes,
            organizer: ov.organizer ?? event.organizer,
            attendees: ov.attendees ?? event.attendees,
          },
          !ov.allDay ? activeTzid : undefined
        );
        if (event.allDay || ov.recurrenceId.length === 10) {
          ovComp.updatePropertyWithValue('recurrence-id', ICAL.Time.fromDateString(ov.recurrenceId.slice(0, 10)));
        } else if (activeTzid) {
          const recProp = ovComp.updatePropertyWithValue(
            'recurrence-id',
            dateToIcalTimeInZone(new Date(ov.recurrenceId), activeTzid)
          );
          recProp.setParameter('tzid', activeTzid);
        } else {
          ovComp.updatePropertyWithValue('recurrence-id', ICAL.Time.fromJSDate(new Date(ov.recurrenceId), true));
        }
        comp.addSubcomponent(ovComp);
      } catch {
        // Skip invalid override
      }
    }
  }

  return comp.toString();
}

export function buildTaskIcs(task: CalendarTask): string {
  const comp = new ICAL.Component(['vcalendar', [], []]);
  comp.updatePropertyWithValue('version', '2.0');
  comp.updatePropertyWithValue('prodid', '-//Brogaard Suite//Brogaard Kalender//DA');

  const vtodo = new ICAL.Component('vtodo');
  vtodo.updatePropertyWithValue('uid', task.uid);
  vtodo.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
  vtodo.updatePropertyWithValue('summary', task.title);
  if (task.description) vtodo.updatePropertyWithValue('description', task.description);
  if (task.priority > 0) vtodo.updatePropertyWithValue('priority', task.priority);

  if (task.due) {
    if (task.due.length === 10) {
      vtodo.updatePropertyWithValue('due', ICAL.Time.fromDateString(task.due));
    } else {
      vtodo.updatePropertyWithValue('due', ICAL.Time.fromJSDate(new Date(task.due), true));
    }
  }

  if (task.completed) {
    vtodo.updatePropertyWithValue('status', 'COMPLETED');
    const doneDate = task.completedAt ? new Date(task.completedAt) : new Date();
    vtodo.updatePropertyWithValue('completed', ICAL.Time.fromJSDate(doneDate, true));
  } else {
    vtodo.updatePropertyWithValue('status', 'NEEDS-ACTION');
  }

  comp.addSubcomponent(vtodo);
  return comp.toString();
}

export function exportCalendarIcs(events: CalendarEvent[], tasks: CalendarTask[], calendarName: string): string {
  const comp = new ICAL.Component(['vcalendar', [], []]);
  comp.updatePropertyWithValue('version', '2.0');
  comp.updatePropertyWithValue('prodid', '-//Brogaard Suite//Brogaard Kalender//DA');
  comp.updatePropertyWithValue('x-wr-calname', calendarName);

  for (const ev of events) {
    if (ev.deleted) continue;
    const single = new ICAL.Component(ICAL.parse(buildEventIcs(ev)));
    for (const sub of single.getAllSubcomponents('vevent')) {
      comp.addSubcomponent(sub);
    }
  }
  for (const task of tasks) {
    if (task.deleted) continue;
    const single = new ICAL.Component(ICAL.parse(buildTaskIcs(task)));
    for (const sub of single.getAllSubcomponents('vtodo')) {
      comp.addSubcomponent(sub);
    }
  }
  return comp.toString();
}

export function expandEvents(
  events: CalendarEvent[],
  calendarsMap: Map<string, CalendarSource>,
  rangeStart: Date,
  rangeEnd: Date
): EventOccurrence[] {
  const rangeStartMs = rangeStart.getTime();
  const rangeEndMs = rangeEnd.getTime();
  const out: EventOccurrence[] = [];

  for (const ev of events) {
    if (ev.deleted) continue;
    const cal = calendarsMap.get(ev.calendarId);
    if (cal && !cal.visible) continue;

    const color = cal?.color || '#2563eb';
    const calendarName = cal?.name || 'Kalender';
    const readOnly = Boolean(cal?.readOnly);

    const baseStartMs = ev.allDay ? parseYmdLocal(ev.start.slice(0, 10)).getTime() : new Date(ev.start).getTime();
    const rawEndMs = ev.allDay ? parseYmdLocal(ev.end.slice(0, 10)).getTime() : new Date(ev.end).getTime();
    const durationMs = Math.max(ev.allDay ? 86_400_000 : 1_800_000, rawEndMs - baseStartMs);
    const allDaySpanDays = ev.allDay ? Math.max(1, Math.round((rawEndMs - baseStartMs) / 86_400_000)) : 0;

    if (!ev.rrule) {
      if (baseStartMs + durationMs <= rangeStartMs || baseStartMs >= rangeEndMs) continue;
      out.push({
        instanceId: ev.id,
        masterId: ev.id,
        calendarId: ev.calendarId,
        title: ev.title,
        startMs: baseStartMs,
        endMs: baseStartMs + durationMs,
        startIso: ev.start,
        endIso: ev.end,
        allDay: ev.allDay,
        color,
        calendarName,
        location: ev.location,
        description: ev.description,
        reminderMinutes: ev.reminderMinutes,
        isRecurring: false,
        organizer: ev.organizer,
        attendees: ev.attendees,
        readOnly,
      });
      continue;
    }

    const overrideKeys = new Set<string>();
    const overrideYmds = new Set<string>();
    const overrideMinutes = new Set<number>();
    for (const ov of ev.recurrenceOverrides || []) {
      overrideKeys.add(ov.recurrenceId);
      if (ev.allDay || ov.recurrenceId.length === 10) {
        overrideYmds.add(ov.recurrenceId.slice(0, 10));
      } else {
        const ms = new Date(ov.recurrenceId).getTime();
        if (Number.isFinite(ms)) overrideMinutes.add(Math.round(ms / 60_000));
      }
    }

    try {
      const recur = ICAL.Recur.fromString(ev.rrule);
      let dtStart: ICAL.Time;
      if (ev.allDay) {
        dtStart = ICAL.Time.fromDateString(ev.start.slice(0, 10));
      } else {
        registerDefaultTimezones();
        const tzid = ev.timeZone || getLocalTimeZone();
        dtStart = ICAL.TimezoneService.has(tzid)
          ? dateToIcalTimeInZone(new Date(ev.start), tzid)
          : ICAL.Time.fromJSDate(new Date(ev.start), false);
      }
      const iterator = recur.iterator(dtStart);
      const exSet = new Set(ev.exdates || []);

      let guard = 0;
      let next: ICAL.Time | null;
      while ((next = iterator.next()) && guard < 1500) {
        guard++;
        const occStartDate = ev.allDay
          ? new Date(next.year, next.month - 1, next.day, 0, 0, 0, 0)
          : next.toJSDate();
        const occStartMs = occStartDate.getTime();
        if (occStartMs >= rangeEndMs) break;
        const occEndDate = ev.allDay
          ? new Date(occStartDate.getFullYear(), occStartDate.getMonth(), occStartDate.getDate() + allDaySpanDays, 0, 0, 0, 0)
          : new Date(occStartMs + durationMs);
        const occEndMs = occEndDate.getTime();
        if (occEndMs <= rangeStartMs) continue;

        const key = ev.allDay ? dateToYmd(occStartDate) : occStartDate.toISOString();
        const keyYmd = dateToYmd(occStartDate);
        if (exSet.has(key) || exSet.has(keyYmd)) continue;
        if (overrideKeys.has(key) || overrideYmds.has(keyYmd)) continue;
        if (!ev.allDay && overrideMinutes.has(Math.round(occStartMs / 60_000))) continue;

        out.push({
          instanceId: `${ev.id}::${key}`,
          masterId: ev.id,
          calendarId: ev.calendarId,
          title: ev.title,
          startMs: occStartMs,
          endMs: occEndMs,
          startIso: key,
          endIso: ev.allDay ? dateToYmd(occEndDate) : occEndDate.toISOString(),
          allDay: ev.allDay,
          color,
          calendarName,
          location: ev.location,
          description: ev.description,
          reminderMinutes: ev.reminderMinutes,
          isRecurring: true,
          recurrenceId: key,
          isRecurrenceOverride: false,
          organizer: ev.organizer,
          attendees: ev.attendees,
          readOnly,
        });
      }
    } catch {
      // Fallback to base occurrence if RRULE is malformed
      if (baseStartMs + durationMs > rangeStartMs && baseStartMs < rangeEndMs) {
        out.push({
          instanceId: ev.id,
          masterId: ev.id,
          calendarId: ev.calendarId,
          title: ev.title,
          startMs: baseStartMs,
          endMs: baseStartMs + durationMs,
          startIso: ev.start,
          endIso: ev.end,
          allDay: ev.allDay,
          color,
          calendarName,
          location: ev.location,
          description: ev.description,
          reminderMinutes: ev.reminderMinutes,
          isRecurring: true,
          recurrenceId: ev.start,
          isRecurrenceOverride: false,
          organizer: ev.organizer,
          attendees: ev.attendees,
          readOnly,
        });
      }
    }

    for (const ov of ev.recurrenceOverrides || []) {
      const ovStartMs = ov.allDay ? parseYmdLocal(ov.start.slice(0, 10)).getTime() : new Date(ov.start).getTime();
      const rawOvEndMs = ov.allDay ? parseYmdLocal(ov.end.slice(0, 10)).getTime() : new Date(ov.end).getTime();
      const ovDurationMs = Math.max(ov.allDay ? 86_400_000 : 1_800_000, rawOvEndMs - ovStartMs);
      const ovEndMs = ovStartMs + ovDurationMs;
      if (ovEndMs <= rangeStartMs || ovStartMs >= rangeEndMs) continue;

      out.push({
        instanceId: `${ev.id}::ov::${ov.recurrenceId}`,
        masterId: ev.id,
        calendarId: ev.calendarId,
        title: ov.title,
        startMs: ovStartMs,
        endMs: ovEndMs,
        startIso: ov.start,
        endIso: ov.end,
        allDay: ov.allDay,
        color,
        calendarName,
        location: ov.location,
        description: ov.description,
        reminderMinutes: ov.reminderMinutes,
        isRecurring: true,
        recurrenceId: ov.recurrenceId,
        isRecurrenceOverride: true,
        organizer: ov.organizer ?? ev.organizer,
        attendees: ov.attendees ?? ev.attendees,
        readOnly,
      });
    }
  }

  out.sort((a, b) => {
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.title.localeCompare(b.title, 'da');
  });

  return out;
}
