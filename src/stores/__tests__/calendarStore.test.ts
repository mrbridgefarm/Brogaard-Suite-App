import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useCalendarStore } from '../calendarStore';
import { db } from '@/db/database';

describe('calendarStore IndexedDB startup & persistence', () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    await db.settings.clear();
    await db.accounts.clear();
    await db.calendars.clear();
    await db.events.clear();
    await db.tasks.clear();
  });

  it('initializes cleanly without legacy local-personal calendar and requires Brogaard-Suite login when no accounts exist', async () => {
    await db.calendars.put({
      id: 'local-personal',
      accountId: null,
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: true,
    });

    const store = useCalendarStore();
    expect(store.ready).toBe(false);

    await store.init();

    expect(store.ready).toBe(true);
    expect(store.calendars).toHaveLength(0);
    expect(store.settings.onboarded).toBe(false);
    expect(store.settings.monthLayout).toBe('expanded');
    expect(store.settings.syncHistoryDays).toBe(90);
    expect(store.settings.eventCornerStyle).toBe('rounded');
    expect(store.settings.eventFillStyle).toBe('filled');
    expect(store.settings.fontSize).toBe('normal');
    expect(store.settings.defaultView).toBe('month');
    expect(store.settings.dimPastEvents).toBe(true);
    expect(store.settings.hideWeekView).toBe(true);
    const persisted = await db.settings.get('singleton');
    expect(persisted?.id).toBe('singleton');
  });

  it('applies persisted defaultView on init and falls back from week when hideWeekView is true', async () => {
    const store = useCalendarStore();
    await store.init();
    await store.updateGeneralSettings({
      hideWeekView: false,
      defaultView: 'week',
    });
    await store.setView('week');
    expect(store.settings.view).toBe('week');
    expect(store.settings.defaultView).toBe('week');

    // Hiding week view resets both active view and defaultView back to month
    await store.updateGeneralSettings({ hideWeekView: true });
    expect(store.settings.view).toBe('month');
    expect(store.settings.defaultView).toBe('month');

    // Legacy removed wallpaper themes safely migrate to classic-dark
    await db.settings.put({
      id: 'singleton',
      lang: 'da',
      theme: 'vesterhavet' as never,
      view: 'month',
      defaultView: 'day',
      dimPastEvents: true,
      hideWeekView: true,
      weekStart: 1,
      hour12: false,
      showWeekNumbers: true,
      showHolidays: true,
      defaultReminderMinutes: 15,
      autoSyncMinutes: 15,
      syncHistoryDays: 90,
      monthLayout: 'expanded',
      eventCornerStyle: 'rounded',
      eventFillStyle: 'filled',
      fontSize: 'normal',
      onboarded: true,
    });
    setActivePinia(createPinia());
    const freshStore = useCalendarStore();
    await freshStore.init();
    expect(freshStore.settings.view).toBe('day');
    expect(freshStore.settings.theme).toBe('classic-dark');
  });

  it('persists language, theme, events (with arrays), and tasks cleanly', async () => {
    await db.calendars.put({
      id: 'caldav-brogaard-personal',
      accountId: 'acc-1',
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: true,
    });

    const store = useCalendarStore();
    await store.init();

    await store.setLang('en');
    await store.setTheme('daylight');
    await store.updateGeneralSettings({
      monthLayout: 'compact',
      eventCornerStyle: 'round',
      eventFillStyle: 'soft',
      fontSize: 'large',
      dimPastEvents: false,
      defaultView: 'agenda',
    });
    await store.saveEvent({
      calendarId: store.calendars[0].id,
      title: 'Test møde',
      allDay: true,
      start: '2026-09-20',
      end: '2026-09-21',
      exdates: ['2026-09-27'],
      reminderMinutes: 15,
    });
    await store.saveTask({
      calendarId: store.calendars[0].id,
      title: 'Test opgave',
      completed: false,
      priority: 1,
      due: '2026-09-22',
    });

    const settingsRow = await db.settings.get('singleton');
    expect(settingsRow?.lang).toBe('en');
    expect(settingsRow?.theme).toBe('daylight');
    expect(settingsRow?.monthLayout).toBe('compact');
    expect(settingsRow?.eventCornerStyle).toBe('round');
    expect(settingsRow?.eventFillStyle).toBe('soft');
    expect(settingsRow?.fontSize).toBe('large');
    expect(settingsRow?.dimPastEvents).toBe(false);
    expect(settingsRow?.defaultView).toBe('agenda');

    const storedEvents = await db.events.toArray();
    expect(storedEvents).toHaveLength(1);
    expect(storedEvents[0].exdates).toEqual(['2026-09-27']);

    const storedTasks = await db.tasks.toArray();
    expect(storedTasks).toHaveLength(1);
    expect(storedTasks[0].title).toBe('Test opgave');
  });

  it('moves a CalDAV event to a different calendar by marking the old CalDAV object deleted and creating a new one on target', async () => {
    await db.calendars.bulkPut([
      {
        id: 'cal-a',
        accountId: 'acc-1',
        name: 'Privat',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        url: 'https://example.invalid/cal-a/',
        supportsEvents: true,
        supportsTasks: true,
      },
      {
        id: 'cal-b',
        accountId: 'acc-1',
        name: 'Arbejde',
        color: '#059669',
        visible: true,
        readOnly: false,
        url: 'https://example.invalid/cal-b/',
        supportsEvents: true,
        supportsTasks: true,
      },
    ]);

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'cal-a',
      title: 'Flyt mig',
      allDay: false,
      start: '2026-09-20T09:00:00.000Z',
      end: '2026-09-20T10:00:00.000Z',
      etag: 'etag-old',
    });

    expect(store.events).toHaveLength(1);
    const original = store.events[0];
    expect(original.caldavUrl).toContain('https://example.invalid/cal-a/');

    // Move existing event to cal-b
    await store.saveEvent({
      id: original.id,
      uid: original.uid,
      calendarId: 'cal-b',
      title: original.title,
      allDay: original.allDay,
      start: original.start,
      end: original.end,
    });

    expect(store.events).toHaveLength(2);
    const oldMarked = store.events.find((e) => e.id === original.id);
    const movedNew = store.events.find((e) => e.id !== original.id);

    expect(oldMarked?.deleted).toBe(true);
    expect(oldMarked?.dirty).toBe(true);
    expect(oldMarked?.calendarId).toBe('cal-a');
    expect(oldMarked?.caldavUrl).toBe(original.caldavUrl);

    expect(movedNew).toBeDefined();
    expect(movedNew?.calendarId).toBe('cal-b');
    expect(movedNew?.deleted).toBe(false);
    expect(movedNew?.dirty).toBe(true);
    expect(movedNew?.etag).toBeUndefined();
    expect(movedNew?.uid).not.toBe(original.uid);
    expect(movedNew?.id).toBe(`cal-b::${movedNew?.uid}`);
    expect(movedNew?.caldavUrl).toBe(`https://example.invalid/cal-b/${encodeURIComponent(movedNew!.uid)}.ics`);

    const dbEvents = await db.events.toArray();
    expect(dbEvents).toHaveLength(2);
  });

  it('moves a local event cleanly between local calendars without leaving ghost records', async () => {
    await db.calendars.bulkPut([
      {
        id: 'local-1',
        accountId: null,
        name: 'Lokal 1',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
      {
        id: 'local-2',
        accountId: null,
        name: 'Lokal 2',
        color: '#059669',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
    ]);

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'local-1',
      title: 'Lokal aftale',
      allDay: true,
      start: '2026-09-20',
      end: '2026-09-21',
    });

    const original = store.events[0];
    await store.saveEvent({
      id: original.id,
      uid: original.uid,
      calendarId: 'local-2',
      title: original.title,
      allDay: original.allDay,
      start: original.start,
      end: original.end,
    });

    expect(store.events).toHaveLength(1);
    expect(store.events[0].calendarId).toBe('local-2');
    expect(store.events[0].id).not.toBe(original.id);
    const dbEvents = await db.events.toArray();
    expect(dbEvents).toHaveLength(1);
    expect(dbEvents[0].calendarId).toBe('local-2');
  });

  it('supports duplicating an event into a separate event on another day or calendar', async () => {
    await db.calendars.bulkPut([
      {
        id: 'cal-a',
        accountId: null,
        name: 'Privat',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
      {
        id: 'cal-b',
        accountId: null,
        name: 'Arbejde',
        color: '#059669',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
    ]);

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'cal-a',
      title: 'Kundemøde',
      allDay: false,
      start: '2026-09-20T13:00:00.000Z',
      end: '2026-09-20T14:00:00.000Z',
      location: 'Kontor',
    });

    const original = store.events[0];
    store.openEventEditor(original, new Date('2026-09-21T13:00:00.000Z'), 'duplicate');
    expect(store.eventEditorState.open).toBe(true);
    expect(store.eventEditorState.mode).toBe('duplicate');

    // Saving without id/uid as EventEditorModal does in duplicate mode creates an independent copy
    await store.saveEvent({
      calendarId: 'cal-b',
      title: original.title,
      allDay: original.allDay,
      start: '2026-09-21T13:00:00.000Z',
      end: '2026-09-21T14:00:00.000Z',
      location: original.location,
    });

    expect(store.events).toHaveLength(2);
    expect(store.events[0].id).toBe(original.id);
    expect(store.events[0].calendarId).toBe('cal-a');
    expect(store.events[1].id).not.toBe(original.id);
    expect(store.events[1].uid).not.toBe(original.uid);
    expect(store.events[1].calendarId).toBe('cal-b');
    expect(store.events[1].start).toBe('2026-09-21T13:00:00.000Z');
  });

  it('skips birthday calendars by default, persists user defaultCalendarId, and clears it on account removal', async () => {
    await db.accounts.put({
      id: 'acc-1',
      preset: 'custom',
      name: 'Bruger',
      serverUrl: 'https://example.invalid/dav/',
      username: 'bruger@eksempel.dk',
      password: 'secret',
    });
    await db.calendars.bulkPut([
      {
        id: 'cal-birthdays',
        accountId: 'acc-1',
        name: 'Fødselsdage',
        color: '#db2777',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: false,
      },
      {
        id: 'cal-personal',
        accountId: 'acc-1',
        name: 'Personlig',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
      {
        id: 'cal-work',
        accountId: 'acc-1',
        name: 'Arbejde',
        color: '#059669',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: true,
      },
    ]);

    const store = useCalendarStore();
    await store.init();

    // Even when Fødselsdage appears first, default resolution skips birthday calendars
    expect(store.settings.defaultCalendarId ?? null).toBeNull();
    expect(store.getDefaultCalendarId('event')).toBe('cal-personal');

    // User picks Arbejde as default calendar under Indstillinger -> Generelt
    await store.updateGeneralSettings({ defaultCalendarId: 'cal-work' });
    expect(store.getDefaultCalendarId('event')).toBe('cal-work');

    const stored = await db.settings.get('singleton');
    expect(stored?.defaultCalendarId).toBe('cal-work');

    // Reloading a fresh store preserves the chosen defaultCalendarId
    setActivePinia(createPinia());
    const reloaded = useCalendarStore();
    await reloaded.init();
    expect(reloaded.settings.defaultCalendarId).toBe('cal-work');
    expect(reloaded.getDefaultCalendarId('event')).toBe('cal-work');

    // Removing the owning account clears defaultCalendarId back to null
    await reloaded.removeAccount('acc-1');
    expect(reloaded.settings.defaultCalendarId).toBeNull();
    const afterRemove = await db.settings.get('singleton');
    expect(afterRemove?.defaultCalendarId).toBeNull();
  });

  it('persists optional GitHub update token locally in IndexedDB', async () => {
    const store = useCalendarStore();
    await store.init();
    expect(store.settings.githubUpdateToken).toBe('');

    await store.updateGeneralSettings({ githubUpdateToken: 'github_pat_test123' });
    const saved = await db.settings.get('singleton');
    expect(saved?.githubUpdateToken).toBe('github_pat_test123');

    setActivePinia(createPinia());
    const reloaded = useCalendarStore();
    await reloaded.init();
    expect(reloaded.settings.githubUpdateToken).toBe('github_pat_test123');
    expect(reloaded.settingsTab).toBe('accounts');
    reloaded.settingsTab = 'general';
    expect(reloaded.settingsTab).toBe('general');
  });

  it('always switches to month view when launched from a calendar widget', async () => {
    const store = useCalendarStore();
    await store.init();
    await store.setView('agenda');
    expect(store.settings.view).toBe('agenda');

    const targetMs = new Date(2026, 11, 24, 12, 0, 0).getTime();
    await store.applyLaunchAction({ action: 'open-month', dayMs: targetMs });
    expect(store.settings.view).toBe('month');
    expect(store.selectedDate.getTime()).toBe(targetMs);
    expect((await db.settings.get('singleton'))?.view).toBe('month');

    await store.setView('day');
    await store.applyLaunchAction({ action: 'open-day', dayMs: targetMs });
    expect(store.settings.view).toBe('month');

    await store.setView('agenda');
    await store.applyLaunchAction({ action: 'new-event', dayMs: targetMs });
    expect(store.settings.view).toBe('month');
    expect(store.eventEditorState.open).toBe(true);
    store.closeEventEditor();
  });

  it('persists appIconStyle (classic vs minimal) cleanly in IndexedDB', async () => {
    const store = useCalendarStore();
    await store.init();
    expect(store.settings.appIconStyle).toBe('classic');

    await store.setAppIconStyle('minimal');
    expect(store.settings.appIconStyle).toBe('minimal');

    const stored = await db.settings.get('singleton');
    expect(stored?.appIconStyle).toBe('minimal');

    setActivePinia(createPinia());
    const reloaded = useCalendarStore();
    await reloaded.init();
    expect(reloaded.settings.appIconStyle).toBe('minimal');
  });

  it('defaults reminderMinutes to null and supports deleting single, future, or all recurring occurrences', async () => {
    await db.calendars.put({
      id: 'local-1',
      accountId: null,
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: false,
    });

    const store = useCalendarStore();
    await store.init();
    expect(store.settings.defaultReminderMinutes).toBeNull();

    await store.saveEvent({
      calendarId: 'local-1',
      title: 'Fast møde',
      allDay: true,
      start: '2026-12-10',
      end: '2026-12-11',
      rrule: 'FREQ=DAILY;UNTIL=20261214',
      reminderMinutes: null,
    });

    const occs1 = store.getOccurrences(new Date(2026, 11, 9), new Date(2026, 11, 16));
    expect(occs1.filter((o) => !o.isHoliday).map((o) => o.startIso)).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ]);

    // Delete only Dec 11
    const dec11 = occs1.find((o) => o.startIso === '2026-12-11')!;
    await store.deleteRecurringOccurrence(dec11, 'single');
    const occs2 = store.getOccurrences(new Date(2026, 11, 9), new Date(2026, 11, 16));
    expect(occs2.filter((o) => !o.isHoliday).map((o) => o.startIso)).toEqual([
      '2026-12-10',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ]);

    // Delete Dec 13 and all future occurrences
    const dec13 = occs2.find((o) => o.startIso === '2026-12-13')!;
    await store.deleteRecurringOccurrence(dec13, 'future');
    const occs3 = store.getOccurrences(new Date(2026, 11, 9), new Date(2026, 11, 16));
    expect(occs3.filter((o) => !o.isHoliday).map((o) => o.startIso)).toEqual(['2026-12-10', '2026-12-12']);

    // Deleting this + future on the very first occurrence deletes the whole event
    const dec10 = occs3.find((o) => o.startIso === '2026-12-10')!;
    await store.deleteRecurringOccurrence(dec10, 'future');
    expect(store.events).toHaveLength(0);
  });

  it('edits or moves a single recurring occurrence via RECURRENCE-ID and splits future occurrences', async () => {
    await db.calendars.bulkPut([
      {
        id: 'local-1',
        accountId: null,
        name: 'Personlig',
        color: '#2563eb',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: false,
      },
      {
        id: 'local-2',
        accountId: null,
        name: 'Arbejde',
        color: '#059669',
        visible: true,
        readOnly: false,
        supportsEvents: true,
        supportsTasks: false,
      },
    ]);

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'local-1',
      title: 'Holdmøde',
      allDay: true,
      start: '2026-12-01',
      end: '2026-12-02',
      rrule: 'FREQ=WEEKLY;UNTIL=20261229',
    });

    const master = store.events[0];
    const occs = store.getOccurrences(new Date(2026, 11, 1), new Date(2026, 11, 31));
    const dec8 = occs.find((o) => o.startIso === '2026-12-08')!;

    // Move only Dec 8 -> Dec 9 on the same calendar (creates RECURRENCE-ID override)
    await store.saveRecurringEventEdit(master, dec8, 'single', {
      calendarId: 'local-1',
      title: 'Flyttet holdmøde',
      allDay: true,
      start: '2026-12-09',
      end: '2026-12-10',
      rrule: null,
      reminderMinutes: null,
    });

    expect(store.events).toHaveLength(1);
    expect(store.events[0].recurrenceOverrides).toHaveLength(1);

    const occsAfterMove = store.getOccurrences(new Date(2026, 11, 1), new Date(2026, 11, 31));
    expect(
      occsAfterMove.filter((o) => !o.isHoliday).map((o) => `${o.startIso}:${o.title}`)
    ).toEqual([
      '2026-12-01:Holdmøde',
      '2026-12-09:Flyttet holdmøde',
      '2026-12-15:Holdmøde',
      '2026-12-22:Holdmøde',
      '2026-12-29:Holdmøde',
    ]);

    // Move that overridden Dec 9 occurrence to a different calendar (excludes original slot + creates standalone event)
    const movedDec9 = occsAfterMove.find((o) => o.startIso === '2026-12-09')!;
    await store.saveRecurringEventEdit(store.events[0], movedDec9, 'single', {
      calendarId: 'local-2',
      title: 'Flyttet til arbejde',
      allDay: true,
      start: '2026-12-09',
      end: '2026-12-10',
      rrule: null,
      reminderMinutes: null,
    });

    expect(store.events).toHaveLength(2);
    expect(store.events[0].exdates).toContain('2026-12-08');
    expect(store.events[0].recurrenceOverrides).toBeUndefined();

    // Edit Dec 22 and all future occurrences
    const occsBeforeFuture = store.getOccurrences(new Date(2026, 11, 1), new Date(2026, 11, 31));
    const dec22 = occsBeforeFuture.find((o) => o.startIso === '2026-12-22')!;
    await store.saveRecurringEventEdit(store.events[0], dec22, 'future', {
      calendarId: 'local-1',
      title: 'Nyt holdmøde',
      allDay: true,
      start: '2026-12-23',
      end: '2026-12-24',
      rrule: 'FREQ=WEEKLY;UNTIL=20261230',
      reminderMinutes: null,
    });

    const finalOccs = store.getOccurrences(new Date(2026, 11, 1), new Date(2027, 0, 1));
    expect(
      finalOccs.filter((o) => !o.isHoliday).map((o) => `${o.startIso}:${o.title}`)
    ).toEqual([
      '2026-12-01:Holdmøde',
      '2026-12-09:Flyttet til arbejde',
      '2026-12-15:Holdmøde',
      '2026-12-23:Nyt holdmøde',
      '2026-12-30:Nyt holdmøde',
    ]);
  });

  it('updates current user attendee PARTSTAT when responding to an invitation', async () => {
    await db.accounts.put({
      id: 'acc-1',
      preset: 'brogaard',
      name: 'Carsten',
      serverUrl: 'https://example.invalid/dav',
      username: 'carsten@eksempel.dk',
      password: 'secret',
      email: 'carsten@eksempel.dk',
    });
    await db.calendars.put({
      id: 'local-1',
      accountId: null,
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: false,
    });

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'local-1',
      title: 'Invitation',
      allDay: false,
      start: '2026-12-20T10:00:00.000Z',
      end: '2026-12-20T11:00:00.000Z',
      organizer: { email: 'chef@eksempel.dk', name: 'Chef' },
      attendees: [
        { email: 'carsten@eksempel.dk', name: 'Carsten', status: 'NEEDS-ACTION' },
        { email: 'kollega@eksempel.dk', name: 'Kollega', status: 'ACCEPTED' },
      ],
    });

    const occ = store.getOccurrences(new Date(2026, 11, 19), new Date(2026, 11, 22)).find((o) => !o.isHoliday)!;
    store.selectedOccurrence = occ;

    await store.respondToInvitation(occ, 'ACCEPTED');
    expect(store.events[0].attendees?.find((a) => a.email === 'carsten@eksempel.dk')?.status).toBe('ACCEPTED');
    expect(store.events[0].attendees?.find((a) => a.email === 'kollega@eksempel.dk')?.status).toBe('ACCEPTED');
    expect(store.selectedOccurrence?.attendees?.find((a) => a.email === 'carsten@eksempel.dk')?.status).toBe(
      'ACCEPTED'
    );
  });

  it('updates existing CalDAV account password and username without removing calendars', async () => {
    await db.accounts.put({
      id: 'acc-1',
      preset: 'custom',
      name: 'Mit Konto',
      serverUrl: 'https://example.invalid/dav/',
      username: 'gammel@eksempel.dk',
      password: 'old-password',
      email: 'gammel@eksempel.dk',
    });
    await db.calendars.put({
      id: 'cal-1',
      accountId: 'acc-1',
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: false,
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'PROPFIND') {
        return new Response(
          `<?xml version="1.0" encoding="utf-8"?>
          <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
            <D:response>
              <D:href>/dav/ny@eksempel.dk/Calendar/personal/</D:href>
              <D:propstat>
                <D:prop>
                  <D:current-user-principal><D:href>/dav/ny@eksempel.dk/</D:href></D:current-user-principal>
                  <C:calendar-home-set><D:href>/dav/ny@eksempel.dk/Calendar/</D:href></C:calendar-home-set>
                  <C:calendar-user-address-set><D:href>mailto:ny@eksempel.dk</D:href></C:calendar-user-address-set>
                  <D:displayname>Personlig</D:displayname>
                  <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
                </D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
          </D:multistatus>`,
          { status: 207 }
        );
      }
      return new Response('', { status: 200 });
    }) as typeof fetch;

    try {
      const store = useCalendarStore();
      await store.init();

      await store.updateCalDavAccountCredentials('acc-1', {
        name: 'Opdateret Konto',
        username: 'ny@eksempel.dk',
        password: 'new-password',
      });

      expect(store.accounts).toHaveLength(1);
      expect(store.calendars).toHaveLength(1);
      expect(store.accounts[0].name).toBe('Opdateret Konto');
      expect(store.accounts[0].username).toBe('ny@eksempel.dk');
      expect(store.accounts[0].password).toBe('new-password');
      expect(store.accounts[0].email).toBe('ny@eksempel.dk');

      const stored = await db.accounts.get('acc-1');
      expect(stored?.password).toBe('new-password');
      expect(stored?.username).toBe('ny@eksempel.dk');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('prefers own /Calendar/personal/ over alphabetically earlier shared calendars and restores default calendar from localStorage backup across updates', async () => {
    const lsMap = new Map<string, string>();
    const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: (k: string) => (lsMap.has(k) ? lsMap.get(k)! : null),
        setItem: (k: string, v: string) => {
          lsMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          lsMap.delete(k);
        },
        clear: () => {
          lsMap.clear();
        },
      },
    });

    try {
      await db.accounts.put({
        id: 'acc-carsten',
        preset: 'brogaard',
        name: 'Carsten',
        serverUrl: 'https://example.invalid/SOGo/dav',
        username: 'carsten@eksempel.dk',
        password: 'secret',
      });
      // Insert Hector FIRST (and alphabetically earlier id) to simulate IndexedDB returning shared calendar first
      await db.calendars.bulkPut([
        {
          id: 'caldav:acc-carsten:https://example.invalid/sogo/dav/carsten@eksempel.dk/calendar/hector/',
          accountId: 'acc-carsten',
          name: 'Hector',
          color: '#059669',
          visible: true,
          readOnly: false,
          url: 'https://example.invalid/SOGo/dav/carsten@eksempel.dk/Calendar/hector/',
          supportsEvents: true,
          supportsTasks: false,
        },
        {
          id: 'caldav:acc-carsten:https://example.invalid/sogo/dav/carsten@eksempel.dk/calendar/personal/',
          accountId: 'acc-carsten',
          name: 'Carsten',
          color: '#2563eb',
          visible: true,
          readOnly: false,
          url: 'https://example.invalid/SOGo/dav/carsten@eksempel.dk/Calendar/personal/',
          supportsEvents: true,
          supportsTasks: false,
        },
      ]);

      const store = useCalendarStore();
      await store.init();

      // Without explicit choice, SOGo /Calendar/personal/ (Carsten) beats Hector
      expect(store.getDefaultCalendarId('event')).toContain('/calendar/personal/');

      // Choosing Carsten explicitly persists ID, URL, Name, and synchronous localStorage backup
      const hectorId = store.calendars.find((c) => c.name === 'Hector')!.id;
      const carstenId = store.calendars.find((c) => c.name === 'Carsten')!.id;
      await store.updateGeneralSettings({ defaultCalendarId: carstenId });
      expect(store.settings.defaultCalendarUrl).toBe(
        'https://example.invalid/SOGo/dav/carsten@eksempel.dk/Calendar/personal/'
      );
      expect(store.settings.defaultCalendarName).toBe('Carsten');

      // Simulate IndexedDB losing defaultCalendarId on update while localStorage backup survives
      const row = await db.settings.get('singleton');
      await db.settings.put({
        ...row!,
        defaultCalendarId: null,
        defaultCalendarUrl: null,
        defaultCalendarName: null,
      });

      setActivePinia(createPinia());
      const reloaded = useCalendarStore();
      await reloaded.init();
      expect(reloaded.settings.defaultCalendarId).toBe(carstenId);
      expect(reloaded.getDefaultCalendarId('event')).toBe(carstenId);

      // Even if calendar ID changes later, URL/name fallback still finds Carsten instead of Hector
      await reloaded.updateGeneralSettings({ defaultCalendarId: 'stale-old-id' });
      const row2 = await db.settings.get('singleton');
      await db.settings.put({
        ...row2!,
        defaultCalendarId: 'stale-old-id',
        defaultCalendarUrl: 'https://example.invalid/SOGo/dav/carsten@eksempel.dk/Calendar/personal/',
        defaultCalendarName: 'Carsten',
      });
      setActivePinia(createPinia());
      const migrated = useCalendarStore();
      await migrated.init();
      expect(migrated.getDefaultCalendarId('event')).toBe(carstenId);
      expect(migrated.getDefaultCalendarId('event')).not.toBe(hectorId);
    } finally {
      if (prevLsDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });

  it('refreshes calendar colors and names from server PROPFIND even when ctag is unchanged', async () => {
    await db.accounts.put({
      id: 'acc-1',
      preset: 'brogaard',
      name: 'Bruger',
      serverUrl: 'https://example.invalid/SOGo/dav',
      username: 'bruger@eksempel.dk',
      password: 'secret',
    });
    await db.calendars.put({
      id: 'cal-1',
      accountId: 'acc-1',
      name: 'Personlig',
      color: '#2563EB',
      visible: true,
      readOnly: false,
      url: 'https://example.invalid/SOGo/dav/bruger@eksempel.dk/Calendar/personal/',
      ctag: 'ctag-same',
      syncedHistoryDays: 90,
      supportsEvents: true,
      supportsTasks: false,
    });
    await db.events.put({
      id: 'cal-1::ev-1',
      uid: 'ev-1',
      calendarId: 'cal-1',
      title: 'Farvet møde',
      start: '2026-12-17',
      end: '2026-12-18',
      allDay: true,
      updatedAt: '2026-12-17T00:00:00.000Z',
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        `<D:multistatus xmlns:D="DAV:" xmlns:cs="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/">
          <D:response>
            <D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/</D:href>
            <D:propstat><D:prop>
              <cs:getctag>ctag-same</cs:getctag>
              <A:calendar-color>#DB2777FF</A:calendar-color>
              <D:displayname>Min Kalender</D:displayname>
            </D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
          </D:response>
        </D:multistatus>`,
        { status: 207 }
      )) as typeof fetch;

    try {
      const store = useCalendarStore();
      await store.init();
      await store.syncAll(true);

      expect(store.calendars[0].color).toBe('#DB2777');
      expect(store.calendars[0].name).toBe('Min Kalender');
      const storedCal = await db.calendars.get('cal-1');
      expect(storedCal?.color).toBe('#DB2777');
      expect(storedCal?.name).toBe('Min Kalender');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('assigns non-UTC Europe/Copenhagen timezone to newly saved non-recurring timed events', async () => {
    await db.calendars.put({
      id: 'local-1',
      accountId: null,
      name: 'Personlig',
      color: '#2563eb',
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: false,
    });

    const store = useCalendarStore();
    await store.init();

    await store.saveEvent({
      calendarId: 'local-1',
      title: 'Ny aftale',
      allDay: false,
      start: '2026-12-22T14:00:00.000Z',
      end: '2026-12-22T15:00:00.000Z',
      rrule: null,
    });

    expect(store.events[0].timeZone).toBeDefined();
    expect(store.events[0].timeZone).not.toMatch(/^(?:UTC|GMT|Etc\/UTC)$/i);
    expect(store.events[0].timeZone).toBe('Europe/Copenhagen');
  });
});
