import type { CalDavAccount, CalendarEvent, CalendarSource, CalendarTask, ServerPresetId } from '@/types/calendar';
import { getAccountEmail } from './attendeeUtils';
import { parseMultistatus } from './davXml';
import { parseIcs } from './ics';
import { nativeDavRequest } from './native';

export interface ServerPreset {
  id: ServerPresetId;
  label: string;
  url: string;
}

export const BROGAARD_DAV_URL = 'https://post2ko.bridgefarm.dk/SOGo/dav';

export const SERVER_PRESETS: readonly ServerPreset[] = [
  {
    id: 'brogaard',
    label: 'Brogaard-Suite',
    url: BROGAARD_DAV_URL,
  },
  {
    id: 'zoho',
    label: 'Zoho Calendar',
    url: 'https://calendar.zoho.eu/caldav',
  },
  {
    id: 'google',
    label: 'Google Kalender',
    url: 'https://apidata.googleusercontent.com/caldav/v2',
  },
  {
    id: 'custom',
    label: 'Yderligere CalDAV-server',
    url: '',
  },
] as const;

const PALETTE = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2'];

export function ensureTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^webcal:\/\//i.test(trimmed)) return trimmed.replace(/^webcal:\/\//i, 'https://');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function canonicalCalendarKey(rawUrl: string): string {
  try {
    const u = new URL(ensureTrailingSlash(rawUrl.trim()));
    const decodedPath = u.pathname
      .split('/')
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join('/');
    return `${u.origin.toLowerCase()}${decodedPath.toLowerCase()}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function isInternalCollection(rawUrl: string): boolean {
  let decoded = rawUrl;
  try {
    decoded = decodeURIComponent(rawUrl);
  } catch {
    // Keep raw
  }
  return (
    /\/Calendar\/$/i.test(decoded) ||
    /\/(?:calendar-proxy-read|calendar-proxy-write|inbox|outbox|freebusy|notifications|trash)(?:\/|$)/i.test(decoded)
  );
}

function resolveHref(baseUrl: string, href: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

const PROPFIND_PRINCIPAL = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:current-user-principal/>
  </d:prop>
</d:propfind>`;

const PROPFIND_HOMESET = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <c:calendar-home-set/>
    <c:calendar-user-address-set/>
  </d:prop>
</d:propfind>`;

const PROPFIND_CALENDARS = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <c:supported-calendar-component-set/>
    <a:calendar-color/>
    <cs:getctag/>
    <d:current-user-privilege-set/>
  </d:prop>
</d:propfind>`;

const PROPFIND_CTAG = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/">
  <d:prop>
    <cs:getctag/>
    <a:calendar-color/>
    <d:displayname/>
  </d:prop>
</d:propfind>`;

export function formatCalDavUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTimeRangeAttr(startUtc?: Date, endUtc?: Date): string {
  if (!startUtc && !endUtc) return '';
  const attrs: string[] = [];
  if (startUtc) attrs.push(`start="${formatCalDavUtc(startUtc)}"`);
  if (endUtc) attrs.push(`end="${formatCalDavUtc(endUtc)}"`);
  return `<c:time-range ${attrs.join(' ')}/>`;
}

export function buildEtagQuery(component: 'VEVENT' | 'VTODO', startUtc?: Date, endUtc?: Date): string {
  const timeRange = component === 'VEVENT' ? buildTimeRangeAttr(startUtc, endUtc) : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="${component}">${timeRange}</c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}

export function buildCalendarDataQuery(component: 'VEVENT' | 'VTODO', startUtc?: Date, endUtc?: Date): string {
  const timeRange = component === 'VEVENT' ? buildTimeRangeAttr(startUtc, endUtc) : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="${component}">${timeRange}</c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}

export function buildMultigetQuery(hrefs: string[]): string {
  const hrefXml = hrefs.map((h) => `<d:href>${escapeXml(h)}</d:href>`).join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  ${hrefXml}
</c:calendar-multiget>`;
}

export class CalDavHttpError extends Error {
  readonly status: number;
  readonly method: string;

  constructor(status: number, method: string, message: string) {
    super(message);
    this.name = 'CalDavHttpError';
    this.status = status;
    this.method = method;
  }
}

async function davCall(
  method: string,
  url: string,
  creds: { username: string; password: string },
  options?: { depth?: string; contentType?: string; body?: string; etag?: string }
) {
  const headers: Record<string, string> = {};
  if (options?.depth) headers.Depth = options.depth;
  if (options?.contentType) headers['Content-Type'] = options.contentType;
  if (options?.etag) headers['If-Match'] = `"${options.etag.replace(/^"+|"+$/g, '')}"`;

  const res = await nativeDavRequest({
    method,
    url,
    username: creds.username,
    password: creds.password,
    headers,
    body: options?.body,
  });

  if (res.status === 401 || res.status === 403) {
    throw new CalDavHttpError(
      res.status,
      method,
      `HTTP ${res.status}: Adgang nægtet. Kontrollér brugernavn og adgangskode.`
    );
  }
  if (res.status >= 400) {
    throw new CalDavHttpError(res.status, method, `CalDAV HTTP ${res.status} (${method})`);
  }
  return res;
}

export async function discoverCalendars(account: CalDavAccount): Promise<{
  calendars: CalendarSource[];
  principalUrl?: string;
  calendarHomeUrl?: string;
  userEmail?: string;
}> {
  const baseUrl = normalizeServerUrl(account.serverUrl);
  const creds = { username: account.username, password: account.password };
  let principalUrl = account.principalUrl;
  let calendarHomeUrl = account.calendarHomeUrl;
  let userEmail = getAccountEmail(account) || undefined;

  if (!principalUrl) {
    const candidates = [baseUrl];
    try {
      const origin = new URL(baseUrl).origin;
      candidates.push(`${origin}/.well-known/caldav`);
    } catch {
      // Ignore
    }

    for (const candidate of candidates) {
      try {
        const res = await davCall('PROPFIND', candidate, creds, {
          depth: '0',
          contentType: 'application/xml; charset=utf-8',
          body: PROPFIND_PRINCIPAL,
        });
        const entries = parseMultistatus(res.body);
        const found = entries.find((e) => e.currentUserPrincipalHref);
        if (found?.currentUserPrincipalHref) {
          principalUrl = resolveHref(res.url || candidate, found.currentUserPrincipalHref);
          break;
        }
      } catch (err) {
        if (String(err).includes('HTTP 401')) throw err;
      }
    }
  }

  if (!calendarHomeUrl && principalUrl) {
    try {
      const res = await davCall('PROPFIND', principalUrl, creds, {
        depth: '0',
        contentType: 'application/xml; charset=utf-8',
        body: PROPFIND_HOMESET,
      });
      const entries = parseMultistatus(res.body);
      const found = entries.find((e) => e.calendarHomeSetHref);
      if (found?.calendarHomeSetHref) {
        calendarHomeUrl = resolveHref(res.url || principalUrl, found.calendarHomeSetHref);
      }
      const foundEmail = entries.find((e) => e.calendarUserEmails?.length)?.calendarUserEmails?.[0];
      if (foundEmail) {
        userEmail = foundEmail;
      }
    } catch {
      // Fallback below
    }
  }

  if (!calendarHomeUrl) {
    // Direct SOGo or Zoho fallback
    if (/\/SOGo\/dav\/?$/i.test(baseUrl)) {
      calendarHomeUrl = `${ensureTrailingSlash(baseUrl)}${account.username.trim()}/Calendar/`;
    } else {
      calendarHomeUrl = ensureTrailingSlash(baseUrl);
    }
  }

  const listRes = await davCall('PROPFIND', calendarHomeUrl, creds, {
    depth: '1',
    contentType: 'application/xml; charset=utf-8',
    body: PROPFIND_CALENDARS,
  });

  const entries = parseMultistatus(listRes.body);
  const seen = new Set<string>();
  const calendars: CalendarSource[] = [];

  for (const entry of entries) {
    if (!entry.isCalendar) continue;
    const fullUrl = ensureTrailingSlash(resolveHref(listRes.url || calendarHomeUrl, entry.href));
    if (isInternalCollection(fullUrl)) continue;
    const key = canonicalCalendarKey(fullUrl);
    if (seen.has(key)) continue;
    seen.add(key);

    const idx = calendars.length;
    calendars.push({
      id: `caldav:${account.id}:${key}`,
      accountId: account.id,
      name: entry.displayName || 'Kalender',
      color: entry.color || PALETTE[idx % PALETTE.length],
      visible: true,
      readOnly: entry.readOnly,
      url: fullUrl,
      supportsEvents: entry.supportsEvents,
      supportsTasks: entry.supportsTasks,
    });
  }

  return { calendars, principalUrl, calendarHomeUrl, userEmail };
}

function canonicalObjectKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    return `${u.origin.toLowerCase()}${decodeURIComponent(u.pathname)}`;
  } catch {
    return rawUrl.trim();
  }
}

function toRequestHref(fullUrl: string): string {
  try {
    return new URL(fullUrl).pathname;
  } catch {
    return fullUrl;
  }
}

function eventStartTimeMs(ev: CalendarEvent): number {
  if (ev.allDay) {
    const [y, m, d] = ev.start.slice(0, 10).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
  }
  const ms = new Date(ev.start).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export interface DeltaSyncOptions {
  startUtc?: Date;
  endUtc?: Date;
  force?: boolean;
  includeTasks?: boolean;
}

export interface CalendarMeta {
  ctag?: string;
  color?: string;
  displayName?: string;
}

export interface DeltaSyncResult {
  skipped: boolean;
  ctag?: string;
  color?: string;
  displayName?: string;
  upsertedEvents: CalendarEvent[];
  deletedEventIds: string[];
  upsertedTasks: CalendarTask[];
  deletedTaskIds: string[];
}

export async function fetchCalendarMeta(
  account: CalDavAccount,
  calendarUrl: string
): Promise<CalendarMeta> {
  try {
    const res = await davCall(
      'PROPFIND',
      calendarUrl,
      { username: account.username, password: account.password },
      {
        depth: '0',
        contentType: 'application/xml; charset=utf-8',
        body: PROPFIND_CTAG,
      }
    );
    const entries = parseMultistatus(res.body);
    return {
      ctag: entries.find((e) => e.ctag)?.ctag,
      color: entries.find((e) => e.color)?.color,
      displayName: entries.find((e) => e.displayName)?.displayName,
    };
  } catch {
    return {};
  }
}

export async function fetchCalendarCtag(
  account: CalDavAccount,
  calendarUrl: string
): Promise<string | undefined> {
  const meta = await fetchCalendarMeta(account, calendarUrl);
  return meta.ctag;
}

export async function syncCalendarDelta(
  account: CalDavAccount,
  calendar: CalendarSource,
  existingEvents: CalendarEvent[],
  existingTasks: CalendarTask[],
  options: DeltaSyncOptions = {}
): Promise<DeltaSyncResult> {
  if (!calendar.url) {
    return {
      skipped: true,
      ctag: calendar.ctag,
      upsertedEvents: [],
      deletedEventIds: [],
      upsertedTasks: [],
      deletedTaskIds: [],
    };
  }

  const creds = { username: account.username, password: account.password };
  let remoteCtag = calendar.ctag;
  let remoteColor: string | undefined;
  let remoteDisplayName: string | undefined;

  // Check lightweight ctag + color + displayName when doing normal sync (never skip historical year loads or forced syncs)
  if (!options.endUtc) {
    const meta = await fetchCalendarMeta(account, calendar.url);
    remoteColor = meta.color;
    remoteDisplayName = meta.displayName;
    if (meta.ctag) {
      if (!options.force && calendar.ctag && meta.ctag === calendar.ctag) {
        return {
          skipped: true,
          ctag: meta.ctag,
          color: remoteColor,
          displayName: remoteDisplayName,
          upsertedEvents: [],
          deletedEventIds: [],
          upsertedTasks: [],
          deletedTaskIds: [],
        };
      }
      remoteCtag = meta.ctag;
    }
  }

  const fetchChangedObjects = async (
    component: 'VEVENT' | 'VTODO',
    existingMap: Map<string, string | undefined>
  ): Promise<{
    parsedEvents: CalendarEvent[];
    parsedTasks: CalendarTask[];
    remoteUrlKeys: Set<string>;
  }> => {
    const etagRes = await davCall('REPORT', calendar.url!, creds, {
      depth: '1',
      contentType: 'application/xml; charset=utf-8',
      body: buildEtagQuery(component, options.startUtc, options.endUtc),
    });

    const etagEntries = parseMultistatus(etagRes.body);
    const remoteUrlKeys = new Set<string>();
    const changedHrefs: string[] = [];

    for (const entry of etagEntries) {
      if (entry.href.endsWith('/')) continue;
      const fullUrl = resolveHref(calendar.url!, entry.href);
      const key = canonicalObjectKey(fullUrl);
      remoteUrlKeys.add(key);

      if (!existingMap.has(key) || !entry.etag || existingMap.get(key) !== entry.etag) {
        changedHrefs.push(toRequestHref(fullUrl));
      }
    }

    const parsedEvents: CalendarEvent[] = [];
    const parsedTasks: CalendarTask[] = [];

    if (changedHrefs.length === 0) {
      return { parsedEvents, parsedTasks, remoteUrlKeys };
    }

    // Fetch changed objects in batches via calendar-multiget
    let usedFallback = false;
    try {
      for (let i = 0; i < changedHrefs.length; i += 40) {
        const batch = changedHrefs.slice(i, i + 40);
        const mgRes = await davCall('REPORT', calendar.url!, creds, {
          depth: '1',
          contentType: 'application/xml; charset=utf-8',
          body: buildMultigetQuery(batch),
        });
        const entries = parseMultistatus(mgRes.body);
        for (const entry of entries) {
          if (!entry.calendarData) continue;
          const objUrl = resolveHref(calendar.url!, entry.href);
          const parsed = parseIcs(entry.calendarData, calendar.id, {
            caldavUrl: objUrl,
            etag: entry.etag,
            preserveRaw: true,
          });
          parsedEvents.push(...parsed.events);
          parsedTasks.push(...parsed.tasks);
        }
      }
    } catch {
      usedFallback = true;
    }

    // Fallback to full range REPORT if server rejects calendar-multiget
    if (usedFallback || (parsedEvents.length === 0 && parsedTasks.length === 0)) {
      const fullRes = await davCall('REPORT', calendar.url!, creds, {
        depth: '1',
        contentType: 'application/xml; charset=utf-8',
        body: buildCalendarDataQuery(component, options.startUtc, options.endUtc),
      });
      for (const entry of parseMultistatus(fullRes.body)) {
        if (!entry.calendarData) continue;
        const objUrl = resolveHref(calendar.url!, entry.href);
        const parsed = parseIcs(entry.calendarData, calendar.id, {
          caldavUrl: objUrl,
          etag: entry.etag,
          preserveRaw: true,
        });
        parsedEvents.push(...parsed.events);
        parsedTasks.push(...parsed.tasks);
      }
    }

    return { parsedEvents, parsedTasks, remoteUrlKeys };
  };

  const eventsById = new Map<string, CalendarEvent>();
  const deletedEventIds: string[] = [];

  if (calendar.supportsEvents !== false) {
    const existingEventEtags = new Map<string, string | undefined>();
    for (const ev of existingEvents) {
      if (ev.caldavUrl && !ev.deleted) {
        existingEventEtags.set(canonicalObjectKey(ev.caldavUrl), ev.etag);
      }
    }

    const { parsedEvents, remoteUrlKeys } = await fetchChangedObjects('VEVENT', existingEventEtags);
    for (const ev of parsedEvents) eventsById.set(ev.id, ev);

    const startMs = options.startUtc?.getTime();
    const endMs = options.endUtc?.getTime();
    for (const ev of existingEvents) {
      if (ev.deleted || ev.dirty || !ev.caldavUrl) continue;
      if (remoteUrlKeys.has(canonicalObjectKey(ev.caldavUrl))) continue;

      const evMs = eventStartTimeMs(ev);
      if (startMs !== undefined && evMs < startMs) continue;
      if (endMs !== undefined && evMs >= endMs) continue;
      if (startMs !== undefined && ev.rrule) continue;
      deletedEventIds.push(ev.id);
    }
  }

  const tasksById = new Map<string, CalendarTask>();
  const deletedTaskIds: string[] = [];

  if (options.includeTasks !== false && calendar.supportsTasks) {
    try {
      const existingTaskEtags = new Map<string, string | undefined>();
      for (const task of existingTasks) {
        if (task.caldavUrl && !task.deleted) {
          existingTaskEtags.set(canonicalObjectKey(task.caldavUrl), task.etag);
        }
      }
      const { parsedTasks, remoteUrlKeys } = await fetchChangedObjects('VTODO', existingTaskEtags);
      for (const t of parsedTasks) tasksById.set(t.id, t);
      for (const task of existingTasks) {
        if (task.deleted || task.dirty || !task.caldavUrl) continue;
        if (!remoteUrlKeys.has(canonicalObjectKey(task.caldavUrl))) {
          deletedTaskIds.push(task.id);
        }
      }
    } catch {
      // Some calendars reject VTODO REPORT even when listed
    }
  }

  return {
    skipped: false,
    ctag: remoteCtag,
    color: remoteColor,
    displayName: remoteDisplayName,
    upsertedEvents: Array.from(eventsById.values()),
    deletedEventIds,
    upsertedTasks: Array.from(tasksById.values()),
    deletedTaskIds,
  };
}

export async function fetchCalendarObjects(
  account: CalDavAccount,
  calendar: CalendarSource
): Promise<{ events: CalendarEvent[]; tasks: CalendarTask[] }> {
  const res = await syncCalendarDelta(account, calendar, [], [], { force: true, includeTasks: true });
  return { events: res.upsertedEvents, tasks: res.upsertedTasks };
}

export async function putCalendarObject(
  account: CalDavAccount,
  objectUrl: string,
  icsBody: string,
  etag?: string
): Promise<string | undefined> {
  const res = await davCall(
    'PUT',
    objectUrl,
    { username: account.username, password: account.password },
    {
      contentType: 'text/calendar; charset=utf-8',
      body: icsBody,
      etag,
    }
  );
  const headerEtag = res.headers['etag'] || res.headers['ETag'];
  return headerEtag ? headerEtag.replace(/^"+|"+$/g, '') : undefined;
}

export async function deleteCalendarObject(
  account: CalDavAccount,
  objectUrl: string,
  etag?: string
): Promise<void> {
  await davCall(
    'DELETE',
    objectUrl,
    { username: account.username, password: account.password },
    { etag }
  );
}

export async function putCalendarObjectWithConflictRetry(
  account: CalDavAccount,
  objectUrl: string,
  icsBody: string,
  etag?: string
): Promise<{ etag?: string; resolvedConflict: boolean }> {
  try {
    const newEtag = await putCalendarObject(account, objectUrl, icsBody, etag);
    return { etag: newEtag, resolvedConflict: false };
  } catch (err) {
    if (err instanceof CalDavHttpError && err.status === 412 && etag) {
      const retryEtag = await putCalendarObject(account, objectUrl, icsBody, undefined);
      return { etag: retryEtag, resolvedConflict: true };
    }
    throw err;
  }
}

export async function deleteCalendarObjectResilient(
  account: CalDavAccount,
  objectUrl: string,
  etag?: string
): Promise<{ resolvedConflict: boolean }> {
  try {
    await deleteCalendarObject(account, objectUrl, etag);
    return { resolvedConflict: false };
  } catch (err) {
    if (err instanceof CalDavHttpError) {
      if (err.status === 404 || err.status === 410) {
        return { resolvedConflict: false };
      }
      if (err.status === 412 && etag) {
        try {
          await deleteCalendarObject(account, objectUrl, undefined);
          return { resolvedConflict: true };
        } catch (retryErr) {
          if (retryErr instanceof CalDavHttpError && (retryErr.status === 404 || retryErr.status === 410)) {
            return { resolvedConflict: true };
          }
          throw retryErr;
        }
      }
    }
    throw err;
  }
}

export async function fetchIcsSubscription(rawUrl: string): Promise<string> {
  const url = normalizeServerUrl(rawUrl);
  const res = await nativeDavRequest({
    method: 'GET',
    url,
    username: '',
    password: '',
    headers: { Accept: 'text/calendar, text/plain, */*' },
  });
  if (res.status >= 400) {
    throw new Error(`Kunne ikke hente .ics-kalender (HTTP ${res.status})`);
  }
  return res.body;
}
