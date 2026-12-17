import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { db } from '@/db/database';
import { detectDefaultLang, getMessages } from '@/i18n';
import { applyFontSizeToDom, applyThemeToDom, resolveThemeMeta } from '@/composables/useTheme';
import {
  canonicalCalendarKey,
  deleteCalendarObjectResilient,
  discoverCalendars,
  ensureTrailingSlash,
  fetchIcsSubscription,
  putCalendarObjectWithConflictRetry,
  syncCalendarDelta,
  type DeltaSyncResult,
} from '@/lib/caldav';
import { buildEventIcs, buildTaskIcs, expandEvents, exportCalendarIcs, parseIcs } from '@/lib/ics';
import { getHolidayOccurrencesInRange } from '@/lib/danishHolidays';
import { truncateRruleBeforeOccurrence } from '@/lib/rruleUtils';
import { getLocalTimeZone } from '@/lib/timezoneUtils';
import { dedupeAttendees, getAccountEmail, getConnectedUserEmails, normalizeEmail } from '@/lib/attendeeUtils';
import {
  addUpdateProgressListener,
  checkNativeAppUpdate,
  configureNativeBackgroundSync,
  configureNativeUpdater,
  consumeNativeLaunchAction,
  downloadAndInstallNativeUpdate,
  getNativeAppVersion,
  requestReminderPermission,
  saveNativeWidgetSnapshot,
  setNativeAppIconStyle,
  syncNativeReminders,
  type ReminderPayloadItem,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '@/lib/native';
import { FALLBACK_APP_VERSION } from '@/lib/updater';
import { buildWidgetSnapshot } from '@/lib/snapshot';
import type {
  AppIconStyle,
  AppSettings,
  AttendeeStatus,
  CalDavAccount,
  CalendarEvent,
  CalendarSource,
  CalendarTask,
  DefaultViewMode,
  EventOccurrence,
  Lang,
  RecurrenceOverride,
  RecurringEditScope,
  ServerPresetId,
  ThemeId,
  ViewMode,
  WeekStart,
} from '@/types/calendar';

function makeDefaultSettings(): AppSettings {
  return {
    id: 'singleton',
    lang: detectDefaultLang(),
    theme: 'classic-dark',
    view: 'month',
    defaultView: 'month',
    defaultCalendarId: null,
    defaultCalendarUrl: null,
    defaultCalendarName: null,
    dimPastEvents: true,
    hideWeekView: true,
    weekStart: 1,
    hour12: false,
    showWeekNumbers: true,
    showHolidays: true,
    defaultReminderMinutes: null,
    autoSyncMinutes: 15,
    syncHistoryDays: 90,
    monthLayout: 'expanded',
    eventCornerStyle: 'rounded',
    eventFillStyle: 'filled',
    fontSize: 'normal',
    onboarded: false,
    appIconStyle: 'classic',
    githubUpdateToken: '',
    lastUpdateCheckMs: 0,
  };
}

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function parseSlotMs(slotKey: string, allDay: boolean, fallbackMs: number): number {
  if (allDay || /^\d{4}-\d{2}-\d{2}$/.test(slotKey)) {
    const [y, m, d] = slotKey.slice(0, 10).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
  }
  const ms = new Date(slotKey).getTime();
  return Number.isFinite(ms) ? ms : fallbackMs;
}

const DEFAULT_CALENDAR_LS_KEY = 'brogaard_default_calendar_v1';

interface DefaultCalendarBackup {
  id?: string | null;
  url?: string | null;
  name?: string | null;
}

function readDefaultCalendarBackup(): DefaultCalendarBackup | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DEFAULT_CALENDAR_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DefaultCalendarBackup;
    if (!parsed || (!parsed.id && !parsed.url && !parsed.name)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeDefaultCalendarBackup(data: DefaultCalendarBackup): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!data.id && !data.url && !data.name) {
      localStorage.removeItem(DEFAULT_CALENDAR_LS_KEY);
      return;
    }
    localStorage.setItem(DEFAULT_CALENDAR_LS_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

export const useCalendarStore = defineStore('calendar', () => {
  const ready = ref(false);
  const syncing = ref(false);
  const loadingHistoryLabel = ref<string | null>(null);
  const syncError = ref<string | null>(null);
  const toastMessage = ref<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const inFlightYears = new Set<string>();
  let pendingQuietSync = false;

  const settings = ref<AppSettings>(makeDefaultSettings());
  const accounts = ref<CalDavAccount[]>([]);
  const calendars = ref<CalendarSource[]>([]);
  const events = ref<CalendarEvent[]>([]);
  const tasks = ref<CalendarTask[]>([]);

  const selectedDate = ref<Date>(new Date());
  const nowMs = ref<number>(Date.now());
  const appVersion = ref<string>(FALLBACK_APP_VERSION);
  const updateInfo = ref<UpdateCheckResult | null>(null);
  const checkingUpdate = ref(false);
  const downloadingUpdate = ref(false);
  const updateProgress = ref<UpdateProgressEvent | null>(null);
  const updateError = ref<string | null>(null);
  const updateBannerDismissed = ref(false);

  function refreshNow() {
    nowMs.value = Date.now();
  }

  function isEventPast(occ: EventOccurrence): boolean {
    return settings.value.dimPastEvents && occ.endMs <= nowMs.value;
  }

  // Modals / navigation state
  const drawerOpen = ref(false);
  const searchOpen = ref(false);
  const settingsOpen = ref(false);
  const settingsTab = ref<'accounts' | 'themes' | 'general'>('accounts');
  const accountModalOpen = ref(false);
  const selectedOccurrence = ref<EventOccurrence | null>(null);
  const eventEditorState = ref<{
    open: boolean;
    event?: CalendarEvent | null;
    initialDate?: Date;
    mode?: 'create' | 'edit' | 'duplicate';
    editScope?: RecurringEditScope;
    targetOccurrence?: EventOccurrence | null;
  }>({ open: false });
  const taskEditorState = ref<{ open: boolean; task?: CalendarTask | null }>({ open: false });

  const t = computed(() => getMessages(settings.value.lang));
  const isLightTheme = computed(() => Boolean(resolveThemeMeta(settings.value.theme).light));

  function showToast(text: string, kind: 'ok' | 'err' = 'ok') {
    toastMessage.value = { text, kind };
    setTimeout(() => {
      if (toastMessage.value?.text === text) {
        toastMessage.value = null;
      }
    }, 3200);
  }

  async function init() {
    if (ready.value) return;
    try {
      const savedSettings = await db.settings.get('singleton');
      if (savedSettings) {
        settings.value = { ...makeDefaultSettings(), ...savedSettings };
      } else {
        await db.settings.put(toPlain(settings.value));
      }

      if (settings.value.theme !== 'classic-dark' && settings.value.theme !== 'daylight') {
        settings.value.theme = 'classic-dark';
      }

      await applyThemeToDom(settings.value.theme);
      applyFontSizeToDom(settings.value.fontSize);

      if (
        (settings.value.defaultView as ViewMode) === 'tasks' ||
        (settings.value.hideWeekView && settings.value.defaultView === 'week')
      ) {
        settings.value.defaultView = 'month';
      }
      settings.value.view = settings.value.defaultView;

      accounts.value = await db.accounts.toArray();
      calendars.value = await db.calendars.toArray();
      events.value = await db.events.toArray();
      tasks.value = await db.tasks.toArray();

      // Remove legacy default local-personal calendar if present
      const legacyLocal = calendars.value.find((c) => c.id === 'local-personal' && c.accountId === null);
      if (legacyLocal) {
        calendars.value = calendars.value.filter((c) => c.id !== 'local-personal');
        events.value = events.value.filter((e) => e.calendarId !== 'local-personal');
        tasks.value = tasks.value.filter((t) => t.calendarId !== 'local-personal');
        await db.calendars.delete('local-personal');
        await db.events.where('calendarId').equals('local-personal').delete();
        await db.tasks.where('calendarId').equals('local-personal').delete();
      }

      if (accounts.value.length === 0) {
        settings.value.onboarded = false;
      }

      const backup = readDefaultCalendarBackup();
      if (!settings.value.defaultCalendarId && !settings.value.defaultCalendarUrl && backup) {
        settings.value.defaultCalendarId = backup.id ?? null;
        settings.value.defaultCalendarUrl = backup.url ?? null;
        settings.value.defaultCalendarName = backup.name ?? null;
        await db.settings.put(toPlain(settings.value));
      } else if (settings.value.defaultCalendarId) {
        const matchedCal = calendars.value.find((c) => c.id === settings.value.defaultCalendarId);
        let syncedMeta = false;
        if (matchedCal) {
          if (!settings.value.defaultCalendarUrl && matchedCal.url) {
            settings.value.defaultCalendarUrl = matchedCal.url;
            syncedMeta = true;
          }
          if (!settings.value.defaultCalendarName && matchedCal.name) {
            settings.value.defaultCalendarName = matchedCal.name;
            syncedMeta = true;
          }
        }
        writeDefaultCalendarBackup({
          id: settings.value.defaultCalendarId,
          url: settings.value.defaultCalendarUrl,
          name: settings.value.defaultCalendarName,
        });
        if (syncedMeta) {
          await db.settings.put(toPlain(settings.value));
        }
      }
    } catch (err) {
      console.error('Brogaard init failed:', err);
    } finally {
      ready.value = true;
    }

    try {
      appVersion.value = await getNativeAppVersion();
      await refreshNativeBridges();
      await handlePendingWidgetAction();
    } catch {
      // Ignore bridge errors during startup
    }
  }

  async function applyLaunchAction(launch: { action?: string; itemId?: string; dayMs?: number }) {
    if (!launch?.action) return;

    if (launch.dayMs) {
      selectedDate.value = new Date(launch.dayMs);
    }
    if (launch.action === 'new-event') {
      settings.value.view = 'month';
      await saveSettings();
      openEventEditor(null, launch.dayMs ? new Date(launch.dayMs) : selectedDate.value);
    } else if (launch.action === 'new-task') {
      settings.value.view = 'tasks';
      await saveSettings();
      openTaskEditor(null);
    } else if (launch.action === 'open-tasks') {
      settings.value.view = 'tasks';
      await saveSettings();
    } else if (launch.action === 'open-month' || launch.action === 'open-day') {
      settings.value.view = 'month';
      await saveSettings();
    } else if (launch.action === 'open-update') {
      settingsTab.value = 'general';
      settingsOpen.value = true;
      void checkForAppUpdate(false);
    } else if (launch.action === 'open-event' && launch.itemId) {
      settings.value.view = 'month';
      await saveSettings();
      const ev = events.value.find((e) => e.id === launch.itemId);
      if (ev) {
        const occs = getOccurrences(
          new Date(Date.now() - 86_400_000 * 30),
          new Date(Date.now() + 86_400_000 * 120)
        );
        const found = occs.find((o) => o.masterId === ev.id);
        if (found) selectedOccurrence.value = found;
      }
    }
  }

  async function handlePendingWidgetAction() {
    const launch = await consumeNativeLaunchAction();
    if (!launch?.action) return;
    await applyLaunchAction(launch);
  }

  async function saveSettings() {
    await db.settings.put(toPlain(settings.value));
  }

  async function setLang(lang: Lang) {
    settings.value.lang = lang;
    await saveSettings();
    await refreshNativeBridges();
  }

  async function setTheme(theme: ThemeId) {
    settings.value.theme = theme;
    await saveSettings();
    await applyThemeToDom(theme);
  }

  async function setAppIconStyle(style: AppIconStyle) {
    const normalized: AppIconStyle = style === 'minimal' ? 'minimal' : 'classic';
    settings.value.appIconStyle = normalized;
    await saveSettings();
    showToast(t.value.settings.appIconSwitching);
    await setNativeAppIconStyle(normalized);
  }

  async function setView(view: ViewMode) {
    if (settings.value.hideWeekView && view === 'week') {
      settings.value.view = 'month';
    } else {
      settings.value.view = view;
    }
    await saveSettings();
  }

  async function updateGeneralSettings(
    patch: Partial<
      Pick<
        AppSettings,
        | 'defaultView'
        | 'defaultCalendarId'
        | 'dimPastEvents'
        | 'hideWeekView'
        | 'weekStart'
        | 'hour12'
        | 'showWeekNumbers'
        | 'showHolidays'
        | 'defaultReminderMinutes'
        | 'autoSyncMinutes'
        | 'syncHistoryDays'
        | 'monthLayout'
        | 'eventCornerStyle'
        | 'eventFillStyle'
        | 'fontSize'
        | 'appIconStyle'
        | 'githubUpdateToken'
        | 'lastUpdateCheckMs'
      >
    >
  ) {
    const prevHistory = settings.value.syncHistoryDays;
    Object.assign(settings.value, patch);
    if ('defaultCalendarId' in patch) {
      const nextId = patch.defaultCalendarId ?? null;
      const chosenCal = nextId ? calendars.value.find((c) => c.id === nextId) : undefined;
      settings.value.defaultCalendarId = nextId;
      settings.value.defaultCalendarUrl = chosenCal?.url ?? null;
      settings.value.defaultCalendarName = chosenCal?.name ?? null;
      writeDefaultCalendarBackup({
        id: settings.value.defaultCalendarId,
        url: settings.value.defaultCalendarUrl,
        name: settings.value.defaultCalendarName,
      });
    }
    if (settings.value.hideWeekView) {
      if (settings.value.view === 'week') {
        settings.value.view = 'month';
      }
      if (settings.value.defaultView === 'week') {
        settings.value.defaultView = 'month' as DefaultViewMode;
      }
    }
    if (patch.fontSize !== undefined) {
      applyFontSizeToDom(settings.value.fontSize);
    }
    await saveSettings();
    await refreshNativeBridges();
    if (patch.syncHistoryDays !== undefined && patch.syncHistoryDays !== prevHistory && accounts.value.length > 0) {
      void syncAll(false, true);
    }
  }

  async function refreshNativeBridges() {
    const snap = buildWidgetSnapshot(events.value, tasks.value, calendars.value, settings.value);
    await saveNativeWidgetSnapshot(JSON.stringify(snap));

    const now = Date.now();
    const horizon = new Date(now + 14 * 86_400_000);
    const occs = getOccurrences(new Date(now - 3600_000), horizon);
    const reminders: ReminderPayloadItem[] = [];
    for (const occ of occs) {
      if (occ.reminderMinutes === null || occ.reminderMinutes === undefined) continue;
      const atMs = occ.startMs - occ.reminderMinutes * 60_000;
      if (atMs <= now - 60_000) continue;
      reminders.push({
        id: occ.instanceId,
        eventId: occ.masterId,
        title: occ.title,
        atMs,
        eventStartMs: occ.startMs,
        location: occ.location,
      });
    }
    await syncNativeReminders(reminders);

    const bgPayload = {
      intervalMinutes: settings.value.autoSyncMinutes,
      lang: settings.value.lang,
      hour12: settings.value.hour12,
      weekStart: settings.value.weekStart,
      showHolidays: settings.value.showHolidays,
      eventCornerStyle: settings.value.eventCornerStyle,
      eventFillStyle: settings.value.eventFillStyle,
      dimPastEvents: settings.value.dimPastEvents,
      accounts: accounts.value.map((acc) => ({
        id: acc.id,
        username: acc.username,
        password: acc.password,
        calendars: calendars.value
          .filter((c) => c.accountId === acc.id && c.visible && Boolean(c.url))
          .map((c) => ({
            id: c.id,
            name: c.name,
            url: c.url,
            color: c.color,
            supportsEvents: c.supportsEvents,
            supportsTasks: c.supportsTasks,
          })),
      })),
    };
    await configureNativeBackgroundSync(JSON.stringify(bgPayload));
    await configureNativeUpdater({
      token: settings.value.githubUpdateToken || '',
      lang: settings.value.lang,
    });
  }

  function getOccurrences(rangeStart: Date, rangeEnd: Date): EventOccurrence[] {
    const calMap = new Map(calendars.value.map((c) => [c.id, c]));
    const list = expandEvents(events.value, calMap, rangeStart, rangeEnd);
    if (settings.value.showHolidays) {
      list.push(...getHolidayOccurrencesInRange(rangeStart, rangeEnd, settings.value.lang));
      list.sort((a, b) => a.startMs - b.startMs);
    }
    return list;
  }

  function isOwnPersonalCalendar(cal: CalendarSource): boolean {
    if (cal.url && /\/Calendar\/personal\/?$/i.test(cal.url)) {
      return true;
    }
    const acc = cal.accountId ? accounts.value.find((a) => a.id === cal.accountId) : undefined;
    if (acc) {
      const calName = cal.name.trim().toLowerCase();
      const accName = acc.name.trim().toLowerCase();
      const userLocal = acc.username.split('@')[0]?.trim().toLowerCase();
      if (calName && (calName === accName || (userLocal && calName === userLocal))) {
        return true;
      }
    }
    return false;
  }

  function getDefaultCalendarId(kind: 'event' | 'task' = 'event'): string {
    const writable = calendars.value.filter(
      (c) => !c.readOnly && (kind === 'task' ? c.supportsTasks : c.supportsEvents)
    );

    const chosenId = settings.value.defaultCalendarId;
    if (chosenId) {
      const byId = writable.find((c) => c.id === chosenId);
      if (byId) return byId.id;
    }

    const chosenUrl = settings.value.defaultCalendarUrl;
    if (chosenUrl) {
      const targetKey = canonicalCalendarKey(chosenUrl);
      const byUrl = writable.find((c) => c.url && canonicalCalendarKey(c.url) === targetKey);
      if (byUrl) return byUrl.id;
    }

    const chosenName = settings.value.defaultCalendarName?.trim().toLowerCase();
    if (chosenName) {
      const byName = writable.find((c) => c.name.trim().toLowerCase() === chosenName);
      if (byName) return byName.id;
    }

    const isAuxiliaryName = (name: string) =>
      /fødselsdag|birthday|helligdag|holiday/i.test(name);
    const preferred =
      writable.find((c) => c.visible && !isAuxiliaryName(c.name) && isOwnPersonalCalendar(c)) ||
      writable.find((c) => !isAuxiliaryName(c.name) && isOwnPersonalCalendar(c)) ||
      writable.find((c) => c.visible && !isAuxiliaryName(c.name)) ||
      writable.find((c) => !isAuxiliaryName(c.name)) ||
      writable.find((c) => c.visible) ||
      writable[0] ||
      calendars.value[0];
    return preferred?.id || '';
  }

  function openEventEditor(
    event: CalendarEvent | null = null,
    initialDate?: Date,
    mode?: 'create' | 'edit' | 'duplicate',
    recurringContext?: { scope: RecurringEditScope; occurrence: EventOccurrence }
  ) {
    eventEditorState.value = {
      open: true,
      event,
      initialDate: initialDate || selectedDate.value,
      mode: mode ?? (event ? 'edit' : 'create'),
      editScope: recurringContext?.scope,
      targetOccurrence: recurringContext?.occurrence ?? null,
    };
  }

  function closeEventEditor() {
    eventEditorState.value = { open: false };
  }

  function openTaskEditor(task: CalendarTask | null = null) {
    taskEditorState.value = { open: true, task };
  }

  function closeTaskEditor() {
    taskEditorState.value = { open: false };
  }

  async function saveEvent(input: Omit<CalendarEvent, 'id' | 'uid' | 'updatedAt'> & { id?: string; uid?: string }) {
    const nowIso = new Date().toISOString();
    const existing = input.id ? events.value.find((e) => e.id === input.id) : undefined;
    const oldCal = existing ? calendars.value.find((c) => c.id === existing.calendarId) : undefined;
    const newCal = calendars.value.find((c) => c.id === input.calendarId);
    const isMovingCalendar = Boolean(existing && existing.calendarId !== input.calendarId);

    if (isMovingCalendar && existing) {
      // Mark old CalDAV object deleted so sync removes it from the source collection, or delete local immediately
      if (oldCal?.accountId && existing.caldavUrl) {
        const deletedOld: CalendarEvent = {
          ...existing,
          deleted: true,
          dirty: true,
          updatedAt: nowIso,
        };
        const oldIdx = events.value.findIndex((e) => e.id === existing.id);
        if (oldIdx >= 0) events.value[oldIdx] = deletedOld;
        await db.events.put(toPlain(deletedOld));
      } else {
        events.value = events.value.filter((e) => e.id !== existing.id);
        await db.events.delete(existing.id);
      }
    }

    // Use a fresh UID + collection URL when moving calendars so SOGo/CalDAV doesn't reject cross-collection UID collisions
    const uid = isMovingCalendar
      ? `${newId('ev')}@brogaardkalender.dk`
      : existing?.uid || input.uid || `${newId('ev')}@brogaardkalender.dk`;
    const id = isMovingCalendar
      ? `${input.calendarId}::${uid}`
      : existing?.id || `${input.calendarId}::${uid}`;
    const caldavUrl = isMovingCalendar
      ? newCal?.url
        ? `${ensureTrailingSlash(newCal.url)}${encodeURIComponent(uid)}.ics`
        : undefined
      : existing?.caldavUrl ||
        (newCal?.url ? `${ensureTrailingSlash(newCal.url)}${encodeURIComponent(uid)}.ics` : undefined);

    const saved: CalendarEvent = {
      id,
      uid,
      calendarId: input.calendarId,
      title: input.title.trim() || '(Uden titel)',
      start: input.start,
      end: input.end,
      allDay: input.allDay,
      timeZone: input.allDay
        ? undefined
        : input.timeZone || existing?.timeZone || (input.rrule ? getLocalTimeZone() : undefined),
      description: input.description?.trim() || undefined,
      location: input.location?.trim() || undefined,
      rrule: input.rrule || null,
      exdates: input.exdates,
      recurrenceOverrides: input.rrule ? input.recurrenceOverrides : undefined,
      reminderMinutes: input.reminderMinutes ?? null,
      organizer: input.organizer ?? null,
      attendees: input.attendees?.length ? dedupeAttendees(input.attendees) : undefined,
      caldavUrl,
      etag: isMovingCalendar ? undefined : existing?.etag,
      updatedAt: nowIso,
      dirty: Boolean(newCal?.accountId),
      deleted: false,
    };

    const idx = events.value.findIndex((e) => e.id === saved.id);
    if (idx >= 0) events.value[idx] = saved;
    else events.value.push(saved);

    await db.events.put(toPlain(saved));
    await refreshNativeBridges();

    if (saved.reminderMinutes !== null && saved.reminderMinutes !== undefined) {
      void requestReminderPermission();
    }

    if (newCal?.accountId || (isMovingCalendar && oldCal?.accountId)) {
      await syncAll(true);
    }
  }

  async function deleteEvent(eventId: string) {
    const idx = events.value.findIndex((e) => e.id === eventId);
    if (idx < 0) return;
    const ev = events.value[idx];
    const cal = calendars.value.find((c) => c.id === ev.calendarId);

    if (cal?.accountId && ev.caldavUrl) {
      const updated: CalendarEvent = { ...ev, deleted: true, dirty: true, updatedAt: new Date().toISOString() };
      events.value[idx] = updated;
      await db.events.put(toPlain(updated));
      await refreshNativeBridges();
      await syncAll(true);
    } else {
      events.value.splice(idx, 1);
      await db.events.delete(eventId);
      await refreshNativeBridges();
    }
  }

  async function deleteRecurringOccurrence(
    occ: EventOccurrence,
    scope: RecurringEditScope
  ) {
    const master = events.value.find((e) => e.id === occ.masterId);
    if (!master) return;

    if (scope === 'all' || !master.rrule) {
      await deleteEvent(master.id);
      return;
    }

    const slotKey = occ.recurrenceId || occ.startIso;
    const slotMs = parseSlotMs(slotKey, master.allDay, occ.startMs);

    if (scope === 'single') {
      const nextOverrides = (master.recurrenceOverrides || []).filter(
        (ov) => ov.recurrenceId !== slotKey
      );
      const nextExdates = Array.from(new Set([...(master.exdates || []), slotKey]));
      await saveEvent({
        id: master.id,
        uid: master.uid,
        calendarId: master.calendarId,
        title: master.title,
        start: master.start,
        end: master.end,
        allDay: master.allDay,
        description: master.description,
        location: master.location,
        rrule: master.rrule,
        exdates: nextExdates,
        recurrenceOverrides: nextOverrides.length ? nextOverrides : undefined,
        reminderMinutes: master.reminderMinutes ?? null,
        organizer: master.organizer ?? null,
        attendees: master.attendees,
      });
      return;
    }

    // scope === 'future': delete entire series if cutting on or before the very first occurrence
    const isAtOrBeforeStart = master.allDay
      ? slotKey.slice(0, 10) <= master.start.slice(0, 10)
      : slotMs <= new Date(master.start).getTime() + 1000;
    if (isAtOrBeforeStart) {
      await deleteEvent(master.id);
      return;
    }

    const truncatedRrule = truncateRruleBeforeOccurrence(master.rrule, slotMs, master.allDay);
    const keptOverrides = (master.recurrenceOverrides || []).filter(
      (ov) => parseSlotMs(ov.recurrenceId, master.allDay, 0) < slotMs
    );
    await saveEvent({
      id: master.id,
      uid: master.uid,
      calendarId: master.calendarId,
      title: master.title,
      start: master.start,
      end: master.end,
      allDay: master.allDay,
      description: master.description,
      location: master.location,
      rrule: truncatedRrule,
      exdates: master.exdates,
      recurrenceOverrides: keptOverrides.length ? keptOverrides : undefined,
      reminderMinutes: master.reminderMinutes ?? null,
      organizer: master.organizer ?? null,
      attendees: master.attendees,
    });
  }

  async function saveRecurringEventEdit(
    master: CalendarEvent,
    occ: EventOccurrence,
    scope: RecurringEditScope,
    input: Omit<CalendarEvent, 'id' | 'uid' | 'updatedAt'>
  ) {
    if (scope === 'all' || !master.rrule) {
      await saveEvent({
        ...input,
        id: master.id,
        uid: master.uid,
        exdates: input.rrule ? master.exdates : undefined,
        recurrenceOverrides: input.rrule ? master.recurrenceOverrides : undefined,
      });
      return;
    }

    const slotKey = occ.recurrenceId || occ.startIso;
    const slotMs = parseSlotMs(slotKey, master.allDay, occ.startMs);

    if (scope === 'single') {
      if (input.calendarId !== master.calendarId) {
        const nextOverrides = (master.recurrenceOverrides || []).filter(
          (ov) => ov.recurrenceId !== slotKey
        );
        const nextExdates = Array.from(new Set([...(master.exdates || []), slotKey]));
        await saveEvent({
          id: master.id,
          uid: master.uid,
          calendarId: master.calendarId,
          title: master.title,
          start: master.start,
          end: master.end,
          allDay: master.allDay,
          description: master.description,
          location: master.location,
          rrule: master.rrule,
          exdates: nextExdates,
          recurrenceOverrides: nextOverrides.length ? nextOverrides : undefined,
          reminderMinutes: master.reminderMinutes ?? null,
          organizer: master.organizer ?? null,
          attendees: master.attendees,
        });

        await saveEvent({
          ...input,
          rrule: null,
          exdates: undefined,
          recurrenceOverrides: undefined,
        });
        return;
      }

      const override: RecurrenceOverride = {
        recurrenceId: slotKey,
        title: input.title.trim() || '(Uden titel)',
        start: input.start,
        end: input.end,
        allDay: input.allDay,
        location: input.location?.trim() || undefined,
        description: input.description?.trim() || undefined,
        reminderMinutes: input.reminderMinutes ?? null,
        organizer: input.organizer ?? master.organizer ?? null,
        attendees: input.attendees?.length ? dedupeAttendees(input.attendees) : undefined,
      };
      const existingOverrides = [...(master.recurrenceOverrides || [])];
      const existingIdx = existingOverrides.findIndex((ov) => ov.recurrenceId === slotKey);
      if (existingIdx >= 0) existingOverrides[existingIdx] = override;
      else existingOverrides.push(override);

      const nextExdates = (master.exdates || []).filter((ex) => ex !== slotKey);
      await saveEvent({
        id: master.id,
        uid: master.uid,
        calendarId: master.calendarId,
        title: master.title,
        start: master.start,
        end: master.end,
        allDay: master.allDay,
        description: master.description,
        location: master.location,
        rrule: master.rrule,
        exdates: nextExdates.length ? nextExdates : undefined,
        recurrenceOverrides: existingOverrides,
        reminderMinutes: master.reminderMinutes ?? null,
        organizer: master.organizer ?? null,
        attendees: master.attendees,
      });
      return;
    }

    // scope === 'future'
    const isAtOrBeforeStart = master.allDay
      ? slotKey.slice(0, 10) <= master.start.slice(0, 10)
      : slotMs <= new Date(master.start).getTime() + 1000;
    if (isAtOrBeforeStart) {
      await saveEvent({
        ...input,
        id: master.id,
        uid: master.uid,
        exdates: input.rrule ? master.exdates : undefined,
        recurrenceOverrides: undefined,
      });
      return;
    }

    const truncatedRrule = truncateRruleBeforeOccurrence(master.rrule, slotMs, master.allDay);
    const keptOverrides = (master.recurrenceOverrides || []).filter(
      (ov) => parseSlotMs(ov.recurrenceId, master.allDay, 0) < slotMs
    );
    const keptExdates = (master.exdates || []).filter(
      (ex) => parseSlotMs(ex, master.allDay, 0) < slotMs
    );

    await saveEvent({
      id: master.id,
      uid: master.uid,
      calendarId: master.calendarId,
      title: master.title,
      start: master.start,
      end: master.end,
      allDay: master.allDay,
      description: master.description,
      location: master.location,
      rrule: truncatedRrule,
      exdates: keptExdates.length ? keptExdates : undefined,
      recurrenceOverrides: keptOverrides.length ? keptOverrides : undefined,
      reminderMinutes: master.reminderMinutes ?? null,
      organizer: master.organizer ?? null,
      attendees: master.attendees,
    });

    await saveEvent({
      ...input,
      exdates: undefined,
      recurrenceOverrides: undefined,
    });
  }

  async function respondToInvitation(occ: EventOccurrence, status: AttendeeStatus) {
    const master = events.value.find((e) => e.id === occ.masterId);
    if (!master) return;

    const myEmails = new Set(getConnectedUserEmails(accounts.value).map(normalizeEmail));
    if (myEmails.size === 0) return;

    const updateAttendees = (list: typeof master.attendees) =>
      (list || []).map((att) =>
        myEmails.has(normalizeEmail(att.email)) ? { ...att, status } : att
      );

    let updatedAttendees = occ.attendees;

    if (occ.isRecurrenceOverride && occ.recurrenceId && master.recurrenceOverrides?.length) {
      const nextOverrides = master.recurrenceOverrides.map((ov) => {
        if (ov.recurrenceId !== occ.recurrenceId) return ov;
        const sourceList = ov.attendees?.length ? ov.attendees : master.attendees;
        const nextList = updateAttendees(sourceList);
        updatedAttendees = nextList;
        return { ...ov, attendees: nextList };
      });
      await saveEvent({
        id: master.id,
        uid: master.uid,
        calendarId: master.calendarId,
        title: master.title,
        start: master.start,
        end: master.end,
        allDay: master.allDay,
        description: master.description,
        location: master.location,
        rrule: master.rrule,
        exdates: master.exdates,
        recurrenceOverrides: nextOverrides,
        reminderMinutes: master.reminderMinutes ?? null,
        organizer: master.organizer ?? null,
        attendees: master.attendees,
      });
    } else {
      const nextAttendees = updateAttendees(master.attendees);
      updatedAttendees = nextAttendees;
      await saveEvent({
        id: master.id,
        uid: master.uid,
        calendarId: master.calendarId,
        title: master.title,
        start: master.start,
        end: master.end,
        allDay: master.allDay,
        description: master.description,
        location: master.location,
        rrule: master.rrule,
        exdates: master.exdates,
        recurrenceOverrides: master.recurrenceOverrides,
        reminderMinutes: master.reminderMinutes ?? null,
        organizer: master.organizer ?? null,
        attendees: nextAttendees,
      });
    }

    if (selectedOccurrence.value?.instanceId === occ.instanceId && updatedAttendees) {
      selectedOccurrence.value = {
        ...selectedOccurrence.value,
        attendees: updatedAttendees,
      };
    }

    const label =
      status === 'ACCEPTED'
        ? t.value.editor.statusAccepted
        : status === 'TENTATIVE'
          ? t.value.editor.statusTentative
          : t.value.editor.statusDeclined;
    showToast(`${t.value.editor.responseSent}: ${label}`);
  }

  async function saveTask(input: Omit<CalendarTask, 'id' | 'uid' | 'updatedAt'> & { id?: string; uid?: string }) {
    const nowIso = new Date().toISOString();
    const existing = input.id ? tasks.value.find((x) => x.id === input.id) : undefined;
    const uid = existing?.uid || input.uid || `${newId('task')}@brogaardkalender.dk`;
    const id = existing?.id || `${input.calendarId}::${uid}`;
    const cal = calendars.value.find((c) => c.id === input.calendarId);
    const caldavUrl =
      existing?.caldavUrl || (cal?.url ? `${cal.url}${encodeURIComponent(uid)}.ics` : undefined);

    const saved: CalendarTask = {
      id,
      uid,
      calendarId: input.calendarId,
      title: input.title.trim() || '(Uden titel)',
      description: input.description?.trim() || undefined,
      due: input.due || null,
      completed: input.completed,
      completedAt: input.completed ? input.completedAt || nowIso : null,
      priority: input.priority || 0,
      caldavUrl,
      etag: existing?.etag,
      updatedAt: nowIso,
      dirty: Boolean(cal?.accountId),
      deleted: false,
    };

    const idx = tasks.value.findIndex((x) => x.id === saved.id);
    if (idx >= 0) tasks.value[idx] = saved;
    else tasks.value.push(saved);

    await db.tasks.put(toPlain(saved));
    await refreshNativeBridges();

    if (cal?.accountId) {
      await syncAll(true);
    }
  }

  async function toggleTaskCompleted(taskId: string) {
    const item = tasks.value.find((x) => x.id === taskId);
    if (!item) return;
    await saveTask({ ...item, completed: !item.completed });
  }

  async function deleteTask(taskId: string) {
    const idx = tasks.value.findIndex((x) => x.id === taskId);
    if (idx < 0) return;
    const item = tasks.value[idx];
    const cal = calendars.value.find((c) => c.id === item.calendarId);

    if (cal?.accountId && item.caldavUrl) {
      const updated: CalendarTask = { ...item, deleted: true, dirty: true, updatedAt: new Date().toISOString() };
      tasks.value[idx] = updated;
      await db.tasks.put(toPlain(updated));
      await refreshNativeBridges();
      await syncAll(true);
    } else {
      tasks.value.splice(idx, 1);
      await db.tasks.delete(taskId);
      await refreshNativeBridges();
    }
  }

  async function toggleCalendarVisibility(calId: string) {
    const cal = calendars.value.find((c) => c.id === calId);
    if (!cal) return;
    cal.visible = !cal.visible;
    await db.calendars.put(toPlain(cal));
    await refreshNativeBridges();
  }

  async function addLocalCalendar(name: string, color = '#2563eb') {
    const cal: CalendarSource = {
      id: newId('local'),
      accountId: null,
      name: name.trim() || 'Kalender',
      color,
      visible: true,
      readOnly: false,
      supportsEvents: true,
      supportsTasks: true,
    };
    calendars.value.push(cal);
    await db.calendars.put(toPlain(cal));
  }

  async function addIcsSubscription(name: string, subscriptionUrl: string, color = '#0891b2') {
    const raw = await fetchIcsSubscription(subscriptionUrl);
    const calId = newId('sub');
    const parsed = parseIcs(raw, calId);
    const cal: CalendarSource = {
      id: calId,
      accountId: null,
      name: name.trim() || 'Abonnement',
      color,
      visible: true,
      readOnly: true,
      subscriptionUrl: subscriptionUrl.trim(),
      supportsEvents: true,
      supportsTasks: false,
    };
    calendars.value.push(cal);
    await db.calendars.put(toPlain(cal));

    for (const ev of parsed.events) {
      events.value.push(ev);
      await db.events.put(toPlain(ev));
    }
    await refreshNativeBridges();
  }

  async function connectCalDavAccount(input: {
    preset: ServerPresetId;
    name: string;
    serverUrl: string;
    username: string;
    password: string;
  }) {
    const account: CalDavAccount = {
      id: newId('acc'),
      preset: input.preset,
      name: input.name.trim() || input.username.trim(),
      serverUrl: input.serverUrl.trim(),
      username: input.username.trim(),
      password: input.password,
      lastError: null,
    };

    const { calendars: discovered, principalUrl, calendarHomeUrl, userEmail } = await discoverCalendars(account);
    if (discovered.length === 0) {
      throw new Error(t.value.account.noCalendars);
    }

    account.principalUrl = principalUrl;
    account.calendarHomeUrl = calendarHomeUrl;
    account.email = userEmail || getAccountEmail(account) || undefined;
    account.lastSync = new Date().toISOString();

    accounts.value.push(account);
    await db.accounts.put(toPlain(account));

    for (const cal of discovered) {
      calendars.value.push(cal);
      await db.calendars.put(toPlain(cal));
    }

    settings.value.onboarded = true;
    await saveSettings();
    await syncAll(false, true);
    void requestReminderPermission();
    showToast(t.value.account.connectedOk);
  }

  async function updateCalDavAccountCredentials(
    accountId: string,
    input: {
      name?: string;
      username?: string;
      password?: string;
      serverUrl?: string;
    }
  ) {
    const account = accounts.value.find((a) => a.id === accountId);
    if (!account) return;

    const nextUsername = input.username?.trim() || account.username;
    const nextPassword = input.password ? input.password : account.password;
    const nextServerUrl = input.serverUrl?.trim() || account.serverUrl;
    const nextName = input.name?.trim() || nextUsername;

    const candidate: CalDavAccount = {
      ...account,
      name: nextName,
      username: nextUsername,
      password: nextPassword,
      serverUrl: nextServerUrl,
    };

    const { calendars: discovered, principalUrl, calendarHomeUrl, userEmail } =
      await discoverCalendars(candidate);
    if (discovered.length === 0) {
      throw new Error(t.value.account.noCalendars);
    }

    account.name = candidate.name;
    account.username = candidate.username;
    account.password = candidate.password;
    account.serverUrl = candidate.serverUrl;
    account.principalUrl = principalUrl;
    account.calendarHomeUrl = calendarHomeUrl;
    account.email = userEmail || getAccountEmail(candidate) || undefined;
    account.lastError = null;
    account.lastSync = new Date().toISOString();

    for (const remoteCal of discovered) {
      if (!remoteCal.url) continue;
      const key = canonicalCalendarKey(remoteCal.url);
      const localCal = calendars.value.find(
        (c) => c.accountId === accountId && c.url && canonicalCalendarKey(c.url) === key
      );
      if (localCal) {
        localCal.color = remoteCal.color;
        localCal.name = remoteCal.name;
        await db.calendars.put(toPlain(localCal));
      }
    }

    await db.accounts.put(toPlain(account));
    await refreshNativeBridges();
    await syncAll(true);
    showToast(t.value.account.updatedOk);
  }

  async function removeAccount(accountId: string) {
    accounts.value = accounts.value.filter((a) => a.id !== accountId);
    await db.accounts.delete(accountId);

    const calIds = calendars.value.filter((c) => c.accountId === accountId).map((c) => c.id);
    calendars.value = calendars.value.filter((c) => c.accountId !== accountId);
    for (const cid of calIds) {
      await db.calendars.delete(cid);
    }

    events.value = events.value.filter((e) => !calIds.includes(e.calendarId));
    tasks.value = tasks.value.filter((x) => !calIds.includes(x.calendarId));
    if (calIds.length > 0) {
      await db.events.where('calendarId').anyOf(calIds).delete();
      await db.tasks.where('calendarId').anyOf(calIds).delete();
    }
    let settingsChanged = false;
    if (settings.value.defaultCalendarId && calIds.includes(settings.value.defaultCalendarId)) {
      settings.value.defaultCalendarId = null;
      settings.value.defaultCalendarUrl = null;
      settings.value.defaultCalendarName = null;
      writeDefaultCalendarBackup({ id: null, url: null, name: null });
      settingsChanged = true;
    }
    if (accounts.value.length === 0) {
      settings.value.onboarded = false;
      settingsChanged = true;
    }
    if (settingsChanged) {
      await saveSettings();
    }
    await refreshNativeBridges();
  }

  async function applyDeltaToCache(delta: DeltaSyncResult) {
    if (delta.deletedEventIds.length > 0) {
      const delSet = new Set(delta.deletedEventIds);
      events.value = events.value.filter((e) => !delSet.has(e.id));
      await db.events.bulkDelete(delta.deletedEventIds);
    }
    for (const ev of delta.upsertedEvents) {
      const idx = events.value.findIndex((e) => e.id === ev.id);
      if (idx >= 0) events.value[idx] = ev;
      else events.value.push(ev);
      await db.events.put(toPlain(ev));
    }

    if (delta.deletedTaskIds.length > 0) {
      const delTaskSet = new Set(delta.deletedTaskIds);
      tasks.value = tasks.value.filter((x) => !delTaskSet.has(x.id));
      await db.tasks.bulkDelete(delta.deletedTaskIds);
    }
    for (const rt of delta.upsertedTasks) {
      const idx = tasks.value.findIndex((x) => x.id === rt.id);
      if (idx >= 0) tasks.value[idx] = rt;
      else tasks.value.push(rt);
      await db.tasks.put(toPlain(rt));
    }
  }

  async function syncAll(quiet = false, force = false) {
    if (syncing.value) {
      pendingQuietSync = true;
      return;
    }
    syncing.value = true;
    syncError.value = null;

    let updatedCount = 0;
    let deletedCount = 0;
    let resolvedConflicts = 0;
    let metadataChanged = false;

    try {
      const historyDays = settings.value.syncHistoryDays;
      const startUtc = historyDays > 0 ? new Date(Date.now() - historyDays * 86_400_000) : undefined;

      // 1. Push dirty creates/updates (PUT) across all accounts BEFORE deletes (DELETE)
      //    so moving an event across calendars/accounts never loses the source if PUT fails.
      for (const account of accounts.value) {
        const accountCalIds = new Set(
          calendars.value.filter((c) => c.accountId === account.id).map((c) => c.id)
        );
        const eventsToPut = events.value.filter(
          (e) => accountCalIds.has(e.calendarId) && e.dirty && !e.deleted && Boolean(e.caldavUrl)
        );
        for (const ev of eventsToPut) {
          if (!ev.caldavUrl) continue;
          try {
            const ics = buildEventIcs(ev);
            const res = await putCalendarObjectWithConflictRetry(account, ev.caldavUrl, ics, ev.etag);
            ev.dirty = false;
            if (res.etag) ev.etag = res.etag;
            if (res.resolvedConflict) resolvedConflicts++;
            await db.events.put(toPlain(ev));
          } catch (putErr) {
            syncError.value = putErr instanceof Error ? putErr.message : String(putErr);
          }
        }

        const tasksToPut = tasks.value.filter(
          (x) => accountCalIds.has(x.calendarId) && x.dirty && !x.deleted && Boolean(x.caldavUrl)
        );
        for (const task of tasksToPut) {
          if (!task.caldavUrl) continue;
          try {
            const ics = buildTaskIcs(task);
            const res = await putCalendarObjectWithConflictRetry(account, task.caldavUrl, ics, task.etag);
            task.dirty = false;
            if (res.etag) task.etag = res.etag;
            if (res.resolvedConflict) resolvedConflicts++;
            await db.tasks.put(toPlain(task));
          } catch (putErr) {
            syncError.value = putErr instanceof Error ? putErr.message : String(putErr);
          }
        }
      }

      // 2. Push dirty deletions (DELETE) across all accounts
      for (const account of accounts.value) {
        const accountCalIds = new Set(
          calendars.value.filter((c) => c.accountId === account.id).map((c) => c.id)
        );
        const eventsToDelete = events.value.filter(
          (e) => accountCalIds.has(e.calendarId) && e.dirty && e.deleted && Boolean(e.caldavUrl)
        );
        for (const ev of eventsToDelete) {
          if (!ev.caldavUrl) continue;
          try {
            const res = await deleteCalendarObjectResilient(account, ev.caldavUrl, ev.etag);
            if (res.resolvedConflict) resolvedConflicts++;
            events.value = events.value.filter((x) => x.id !== ev.id);
            await db.events.delete(ev.id);
          } catch (delErr) {
            syncError.value = delErr instanceof Error ? delErr.message : String(delErr);
          }
        }

        const tasksToDelete = tasks.value.filter(
          (x) => accountCalIds.has(x.calendarId) && x.dirty && x.deleted && Boolean(x.caldavUrl)
        );
        for (const task of tasksToDelete) {
          if (!task.caldavUrl) continue;
          try {
            const res = await deleteCalendarObjectResilient(account, task.caldavUrl, task.etag);
            if (res.resolvedConflict) resolvedConflicts++;
            tasks.value = tasks.value.filter((x) => x.id !== task.id);
            await db.tasks.delete(task.id);
          } catch (delErr) {
            syncError.value = delErr instanceof Error ? delErr.message : String(delErr);
          }
        }
      }

      // 3. Delta pull per calendar (ctag + ETag diff + calendar-multiget)
      for (const account of accounts.value) {
        const accountCals = calendars.value.filter((c) => c.accountId === account.id);
        let lastCalError: string | null = null;

        for (const cal of accountCals) {
          try {
            const calEvents = events.value.filter((e) => e.calendarId === cal.id);
            const calTasks = tasks.value.filter((x) => x.calendarId === cal.id);
            const forceCal = force || cal.syncedHistoryDays !== historyDays || calEvents.length === 0;

            const delta = await syncCalendarDelta(account, cal, calEvents, calTasks, {
              startUtc,
              force: forceCal,
              includeTasks: true,
            });

            let calMetaChanged = false;
            if (delta.color && delta.color !== cal.color) {
              cal.color = delta.color;
              calMetaChanged = true;
            }
            if (delta.displayName && delta.displayName !== cal.name) {
              cal.name = delta.displayName;
              calMetaChanged = true;
              if (cal.id === settings.value.defaultCalendarId) {
                settings.value.defaultCalendarName = delta.displayName;
                writeDefaultCalendarBackup({
                  id: settings.value.defaultCalendarId,
                  url: settings.value.defaultCalendarUrl,
                  name: settings.value.defaultCalendarName,
                });
                await saveSettings();
              }
            }

            if (!delta.skipped) {
              await applyDeltaToCache(delta);
              updatedCount += delta.upsertedEvents.length + delta.upsertedTasks.length;
              deletedCount += delta.deletedEventIds.length + delta.deletedTaskIds.length;
              cal.ctag = delta.ctag;
              cal.syncedHistoryDays = historyDays;
              calMetaChanged = true;
            }

            if (calMetaChanged) {
              metadataChanged = true;
              await db.calendars.put(toPlain(cal));
            }
          } catch (calErr) {
            lastCalError = calErr instanceof Error ? calErr.message : String(calErr);
          }
        }

        account.lastSync = new Date().toISOString();
        account.lastError = lastCalError;
        if (lastCalError) syncError.value = lastCalError;
        await db.accounts.put(toPlain(account));
      }

      // 4. Refresh .ics subscriptions
      for (const cal of calendars.value.filter((c) => Boolean(c.subscriptionUrl))) {
        if (!cal.subscriptionUrl) continue;
        try {
          const raw = await fetchIcsSubscription(cal.subscriptionUrl);
          const parsed = parseIcs(raw, cal.id);
          events.value = events.value.filter((e) => e.calendarId !== cal.id);
          await db.events.where('calendarId').equals(cal.id).delete();
          for (const ev of parsed.events) {
            events.value.push(ev);
            await db.events.put(toPlain(ev));
          }
          updatedCount += parsed.events.length;
        } catch {
          // Keep cached subscription events if temporarily offline
        }
      }

      await refreshNativeBridges();
      if (!quiet) {
        if (syncError.value) {
          showToast(syncError.value, 'err');
        } else if (resolvedConflicts > 0) {
          showToast(t.value.settings.syncConflictsResolved);
        } else if (updatedCount === 0 && deletedCount === 0 && !metadataChanged) {
          showToast(t.value.settings.syncNoChanges);
        } else if (updatedCount === 0 && deletedCount === 0 && metadataChanged) {
          showToast(settings.value.lang === 'en' ? 'Calendar colors updated' : 'Kalenderfarver opdateret');
        } else {
          const msg = settings.value.lang === 'en'
            ? `Synced (${updatedCount} updated, ${deletedCount} deleted)`
            : `Synkroniseret (${updatedCount} opdateret, ${deletedCount} slettet)`;
          showToast(msg);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      syncError.value = msg;
      if (!quiet) showToast(msg, 'err');
    } finally {
      syncing.value = false;
      if (pendingQuietSync) {
        pendingQuietSync = false;
        void syncAll(true);
      }
    }
  }

  async function ensureHistoryLoaded(targetDate: Date) {
    const historyDays = settings.value.syncHistoryDays;
    if (historyDays === 0 || accounts.value.length === 0) return;

    const regularStartMs = Date.now() - historyDays * 86_400_000;
    if (targetDate.getTime() >= regularStartMs) return;

    const year = targetDate.getFullYear();
    if (year < 1990) return;

    const calsToFetch = calendars.value.filter(
      (cal) =>
        cal.accountId &&
        cal.visible &&
        cal.url &&
        !(cal.loadedYears || []).includes(year) &&
        !inFlightYears.has(`${cal.id}:${year}`)
    );

    if (calsToFetch.length === 0) return;

    const yearStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const yearEnd = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0));
    loadingHistoryLabel.value = String(year);

    try {
      for (const cal of calsToFetch) {
        const key = `${cal.id}:${year}`;
        inFlightYears.add(key);
        try {
          const account = accounts.value.find((a) => a.id === cal.accountId);
          if (!account) continue;

          const calEvents = events.value.filter((e) => e.calendarId === cal.id);
          const delta = await syncCalendarDelta(account, cal, calEvents, [], {
            startUtc: yearStart,
            endUtc: yearEnd,
            force: true,
            includeTasks: false,
          });
          await applyDeltaToCache(delta);

          const nextYears = Array.from(new Set([...(cal.loadedYears || []), year])).sort();
          cal.loadedYears = nextYears;
          await db.calendars.put(toPlain(cal));
        } catch {
          // Keep UI smooth if offline when browsing history
        } finally {
          inFlightYears.delete(key);
        }
      }
      await refreshNativeBridges();
    } finally {
      if (loadingHistoryLabel.value === String(year)) {
        loadingHistoryLabel.value = null;
      }
    }
  }

  async function importIcsText(rawIcs: string, calendarId: string) {
    const parsed = parseIcs(rawIcs, calendarId);
    const cal = calendars.value.find((c) => c.id === calendarId);
    for (const ev of parsed.events) {
      ev.dirty = Boolean(cal?.accountId);
      if (cal?.url) ev.caldavUrl = `${cal.url}${encodeURIComponent(ev.uid)}.ics`;
      const idx = events.value.findIndex((e) => e.id === ev.id);
      if (idx >= 0) events.value[idx] = ev;
      else events.value.push(ev);
      await db.events.put(toPlain(ev));
    }
    for (const task of parsed.tasks) {
      task.dirty = Boolean(cal?.accountId);
      if (cal?.url) task.caldavUrl = `${cal.url}${encodeURIComponent(task.uid)}.ics`;
      const idx = tasks.value.findIndex((x) => x.id === task.id);
      if (idx >= 0) tasks.value[idx] = task;
      else tasks.value.push(task);
      await db.tasks.put(toPlain(task));
    }
    await refreshNativeBridges();
    if (cal?.accountId) await syncAll(true);
  }

  function exportAllIcs(): string {
    return exportCalendarIcs(events.value, tasks.value, 'Brogaard Kalender');
  }

  async function checkForAppUpdate(manual = false) {
    if (checkingUpdate.value) return;
    checkingUpdate.value = true;
    updateError.value = null;
    try {
      const result = await checkNativeAppUpdate(settings.value.githubUpdateToken);
      appVersion.value = result.currentVersion || appVersion.value;
      updateInfo.value = result;
      settings.value.lastUpdateCheckMs = Date.now();
      await saveSettings();
      if (result.updateAvailable) {
        updateBannerDismissed.value = false;
      } else if (manual) {
        showToast(`${t.value.settings.upToDate} (v${appVersion.value})`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateError.value = msg;
      if (manual) showToast(msg, 'err');
    } finally {
      checkingUpdate.value = false;
    }
  }

  async function installAvailableUpdate() {
    const info = updateInfo.value;
    if (!info?.apkDownloadUrl || downloadingUpdate.value) return;
    downloadingUpdate.value = true;
    updateError.value = null;
    updateProgress.value = { percent: 0, downloadedBytes: 0, totalBytes: info.apkSize || 0 };
    const removeListener = await addUpdateProgressListener((ev) => {
      updateProgress.value = ev;
    });
    try {
      const res = await downloadAndInstallNativeUpdate({
        apkDownloadUrl: info.apkDownloadUrl,
        apkApiUrl: info.apkApiUrl,
        token: settings.value.githubUpdateToken,
      });
      if (res.needsPermission) {
        showToast(t.value.settings.installPermissionHint);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateError.value = msg;
      showToast(msg, 'err');
    } finally {
      removeListener?.();
      downloadingUpdate.value = false;
    }
  }

  return {
    ready,
    syncing,
    loadingHistoryLabel,
    syncError,
    toastMessage,
    settings,
    accounts,
    calendars,
    events,
    tasks,
    selectedDate,
    nowMs,
    appVersion,
    updateInfo,
    checkingUpdate,
    downloadingUpdate,
    updateProgress,
    updateError,
    updateBannerDismissed,
    drawerOpen,
    searchOpen,
    settingsOpen,
    settingsTab,
    accountModalOpen,
    selectedOccurrence,
    eventEditorState,
    taskEditorState,
    t,
    isLightTheme,
    refreshNow,
    isEventPast,
    showToast,
    init,
    setLang,
    setTheme,
    setAppIconStyle,
    setView,
    updateGeneralSettings,
    refreshNativeBridges,
    getOccurrences,
    getDefaultCalendarId,
    openEventEditor,
    closeEventEditor,
    openTaskEditor,
    closeTaskEditor,
    saveEvent,
    saveRecurringEventEdit,
    respondToInvitation,
    deleteEvent,
    deleteRecurringOccurrence,
    saveTask,
    toggleTaskCompleted,
    deleteTask,
    toggleCalendarVisibility,
    addLocalCalendar,
    addIcsSubscription,
    connectCalDavAccount,
    updateCalDavAccountCredentials,
    removeAccount,
    syncAll,
    ensureHistoryLoaded,
    importIcsText,
    exportAllIcs,
    applyLaunchAction,
    handlePendingWidgetAction,
    checkForAppUpdate,
    installAvailableUpdate,
  };
});
