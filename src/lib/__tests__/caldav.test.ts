import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SERVER_PRESETS,
  buildEtagQuery,
  buildMultigetQuery,
  canonicalCalendarKey,
  deleteCalendarObjectResilient,
  formatCalDavUtc,
  isInternalCollection,
  normalizeServerUrl,
  putCalendarObjectWithConflictRetry,
  syncCalendarDelta,
} from '../caldav';
import { normalizeCalendarColor, parseMultistatus } from '../davXml';
import type { CalDavAccount, CalendarEvent, CalendarSource } from '@/types/calendar';

const sampleAccount: CalDavAccount = {
  id: 'acc-1',
  preset: 'brogaard',
  name: 'Brogaard-Suite',
  serverUrl: 'https://post2ko.bridgefarm.dk/SOGo/dav',
  username: 'bruger@eksempel.dk',
  password: 'secret',
};

const sampleCal: CalendarSource = {
  id: 'cal-1',
  accountId: 'acc-1',
  name: 'Personlig',
  color: '#2563eb',
  visible: true,
  readOnly: false,
  url: 'https://post2ko.bridgefarm.dk/SOGo/dav/bruger@eksempel.dk/Calendar/personal/',
  ctag: 'ctag-100',
  supportsEvents: true,
  supportsTasks: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('caldav presets, xml parser, and delta sync', () => {
  it('provides Brogaard-Suite, Zoho, Google, and custom CalDAV presets', () => {
    expect(SERVER_PRESETS).toEqual([
      {
        id: 'brogaard',
        label: 'Brogaard-Suite',
        url: 'https://post2ko.bridgefarm.dk/SOGo/dav',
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
    ]);
  });

  it('normalizes webcal and bare hostnames and canonicalizes calendar keys', () => {
    expect(normalizeServerUrl('webcal://example.dk/cal.ics')).toBe('https://example.dk/cal.ics');
    expect(normalizeServerUrl('post2ko.bridgefarm.dk/SOGo/dav')).toBe('https://post2ko.bridgefarm.dk/SOGo/dav');
    expect(
      canonicalCalendarKey('https://post2ko.bridgefarm.dk/SOGo/dav/a%40b.dk/Calendar/personal')
    ).toBe('https://post2ko.bridgefarm.dk/sogo/dav/a@b.dk/calendar/personal/');
  });

  it('detects SOGo internal collections', () => {
    expect(isInternalCollection('/SOGo/dav/user/Calendar/')).toBe(true);
    expect(isInternalCollection('/SOGo/dav/user/Calendar/inbox/')).toBe(true);
    expect(isInternalCollection('/SOGo/dav/user/Calendar/personal/')).toBe(false);
  });

  it('formats CalDAV UTC time-range and calendar-multiget XML queries', () => {
    const start = new Date('2026-09-01T10:15:30.000Z');
    expect(formatCalDavUtc(start)).toBe('20260901T101530Z');

    const etagQ = buildEtagQuery('VEVENT', start);
    expect(etagQ).toContain('<d:getetag/>');
    expect(etagQ).not.toContain('<c:calendar-data/>');
    expect(etagQ).toContain('<c:time-range start="20260901T101530Z"/>');

    const mg = buildMultigetQuery(['/SOGo/dav/a/1.ics', '/SOGo/dav/a/2&3.ics']);
    expect(mg).toContain('<c:calendar-multiget');
    expect(mg).toContain('<d:href>/SOGo/dav/a/1.ics</d:href>');
    expect(mg).toContain('<d:href>/SOGo/dav/a/2&amp;3.ics</d:href>');
  });

  it('parses WebDAV multistatus calendar discovery response', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">
        <D:response>
          <D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/</D:href>
          <D:propstat>
            <D:prop>
              <D:displayname>Personlig</D:displayname>
              <A:calendar-color>#2563EBFF</A:calendar-color>
              <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
              <C:supported-calendar-component-set>
                <C:comp name="VEVENT"/>
                <C:comp name="VTODO"/>
              </C:supported-calendar-component-set>
            </D:prop>
            <D:status>HTTP/1.1 200 OK</D:status>
          </D:propstat>
        </D:response>
      </D:multistatus>`;

    const entries = parseMultistatus(xml);
    expect(entries).toHaveLength(1);
    expect(entries[0].isCalendar).toBe(true);
    expect(entries[0].displayName).toBe('Personlig');
    expect(entries[0].color).toBe('#2563EB');
    expect(entries[0].supportsEvents).toBe(true);
    expect(entries[0].supportsTasks).toBe(true);
  });

  it('decodes SOGo numeric entities and Danish mojibake in REPORT XML', () => {
    const sogoXml = `<?xml version="1.0" encoding="utf-8"?>
      <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
        <D:response>
          <D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/1.ics</D:href>
          <D:propstat>
            <D:prop>
              <D:displayname>F&#248;dselsdage &amp; M&#230;rkedage</D:displayname>
              <D:getetag>"abc-1"</D:getetag>
              <C:calendar-data>BEGIN:VCALENDAR&#13;
VERSION:2.0&#13;
BEGIN:VEVENT&#13;
UID:sogo-1&#13;
DTSTART:20260920T100000Z&#13;
DTEND:20260920T110000Z&#13;
SUMMARY:MÃ¸de med Ã…rhus &amp; Ã†rÃ¸&#13;
END:VEVENT&#13;
END:VCALENDAR</C:calendar-data>
            </D:prop>
            <D:status>HTTP/1.1 200 OK</D:status>
          </D:propstat>
        </D:response>
      </D:multistatus>`;

    const entries = parseMultistatus(sogoXml);
    expect(entries).toHaveLength(1);
    expect(entries[0].displayName).toBe('Fødselsdage & Mærkedage');
    expect(entries[0].calendarData).toContain('SUMMARY:Møde med Århus & Ærø');
  });

  it('skips full REPORT download when ctag matches cached ctag but still returns updated color and name', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        `<D:multistatus xmlns:D="DAV:" xmlns:cs="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/">
          <D:response>
            <D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/</D:href>
            <D:propstat><D:prop>
              <cs:getctag>ctag-100</cs:getctag>
              <A:calendar-color>#10B981FF</A:calendar-color>
              <D:displayname>Arbejde &amp; Privat</D:displayname>
            </D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>
          </D:response>
        </D:multistatus>`,
        { status: 207 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const delta = await syncCalendarDelta(sampleAccount, sampleCal, [], []);
    expect(delta.skipped).toBe(true);
    expect(delta.color).toBe('#10B981');
    expect(delta.displayName).toBe('Arbejde & Privat');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('normalizes CalDAV hex, alpha-hex, short-hex, and rgb calendar colors', () => {
    expect(normalizeCalendarColor('#2563eb')).toBe('#2563EB');
    expect(normalizeCalendarColor('#2563EBFF')).toBe('#2563EB');
    expect(normalizeCalendarColor('#f0a')).toBe('#FF00AA');
    expect(normalizeCalendarColor('059669')).toBe('#059669');
    expect(normalizeCalendarColor('rgb(16, 185, 129)')).toBe('#10B981');
    expect(normalizeCalendarColor('not-a-color')).toBeUndefined();
  });

  it('fetches only changed ETags via multiget and preserves cached historical 2024 events', async () => {
    const base = 'https://post2ko.bridgefarm.dk/SOGo/dav/bruger@eksempel.dk/Calendar/personal/';
    const cachedOld2024: CalendarEvent = {
      id: 'cal-1::old-2024',
      uid: 'old-2024',
      calendarId: 'cal-1',
      title: 'Gammel 2024 aftale',
      start: '2024-05-10',
      end: '2024-05-11',
      allDay: true,
      caldavUrl: `${base}old-2024.ics`,
      etag: 'etag-old',
      updatedAt: '2024-05-10T00:00:00Z',
    };
    const unchanged2026: CalendarEvent = {
      id: 'cal-1::same-2026',
      uid: 'same-2026',
      calendarId: 'cal-1',
      title: 'Uændret aftale',
      start: '2026-09-20',
      end: '2026-09-21',
      allDay: true,
      caldavUrl: `${base}same-2026.ics`,
      etag: 'etag-same',
      updatedAt: '2026-09-01T00:00:00Z',
    };
    const deletedOnServer2026: CalendarEvent = {
      id: 'cal-1::gone-2026',
      uid: 'gone-2026',
      calendarId: 'cal-1',
      title: 'Slettet på server',
      start: '2026-09-22',
      end: '2026-09-23',
      allDay: true,
      caldavUrl: `${base}gone-2026.ics`,
      etag: 'etag-gone',
      updatedAt: '2026-09-01T00:00:00Z',
    };

    const fetchMock = vi
      .fn()
      // 1. PROPFIND ctag -> changed!
      .mockResolvedValueOnce(
        new Response(
          `<D:multistatus xmlns:D="DAV:" xmlns:cs="http://calendarserver.org/ns/">
            <D:response><D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/</D:href>
            <D:propstat><D:prop><cs:getctag>ctag-101</cs:getctag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
          </D:multistatus>`,
          { status: 207 }
        )
      )
      // 2. REPORT ETag list (only same-2026 unchanged + new-2026 new)
      .mockResolvedValueOnce(
        new Response(
          `<D:multistatus xmlns:D="DAV:">
            <D:response><D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/same-2026.ics</D:href>
            <D:propstat><D:prop><D:getetag>"etag-same"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
            <D:response><D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/new-2026.ics</D:href>
            <D:propstat><D:prop><D:getetag>"etag-new"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
          </D:multistatus>`,
          { status: 207 }
        )
      )
      // 3. REPORT calendar-multiget only requests new-2026.ics
      .mockResolvedValueOnce(
        new Response(
          `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
            <D:response><D:href>/SOGo/dav/bruger@eksempel.dk/Calendar/personal/new-2026.ics</D:href>
            <D:propstat><D:prop><D:getetag>"etag-new"</D:getetag>
            <C:calendar-data>BEGIN:VCALENDAR&#13;
VERSION:2.0&#13;
BEGIN:VEVENT&#13;
UID:new-2026&#13;
DTSTART;VALUE=DATE:20260925&#13;
DTEND;VALUE=DATE:20260926&#13;
SUMMARY:Ny aftale&#13;
END:VEVENT&#13;
END:VCALENDAR</C:calendar-data>
            </D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
          </D:multistatus>`,
          { status: 207 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    const delta = await syncCalendarDelta(
      sampleAccount,
      sampleCal,
      [cachedOld2024, unchanged2026, deletedOnServer2026],
      [],
      { startUtc: new Date('2026-09-10T00:00:00Z') }
    );

    expect(delta.skipped).toBe(false);
    expect(delta.ctag).toBe('ctag-101');
    expect(delta.upsertedEvents.map((e) => e.uid)).toEqual(['new-2026']);
    expect(delta.deletedEventIds).toEqual(['cal-1::gone-2026']);
    // 3rd call (multiget) should contain ONLY new-2026.ics, not same-2026.ics
    const mgBody = String(fetchMock.mock.calls[2][1]?.body);
    expect(mgBody).toContain('new-2026.ics');
    expect(mgBody).not.toContain('same-2026.ics');
  });

  it('retries PUT/DELETE on HTTP 412 ETag conflicts and treats DELETE 404 as already removed', async () => {
    const fetchMock = vi
      .fn()
      // 1. PUT with stale etag -> 412
      .mockResolvedValueOnce(new Response('Precondition Failed', { status: 412 }))
      // 2. Retry PUT without If-Match -> 204 with fresh etag
      .mockResolvedValueOnce(new Response(null, { status: 204, headers: { ETag: '"etag-fresh"' } }))
      // 3. DELETE already removed -> 404
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }));

    vi.stubGlobal('fetch', fetchMock);

    const putRes = await putCalendarObjectWithConflictRetry(
      sampleAccount,
      'https://post2ko.bridgefarm.dk/SOGo/dav/bruger@eksempel.dk/Calendar/personal/1.ics',
      'BEGIN:VCALENDAR\r\nEND:VCALENDAR',
      'etag-stale'
    );
    expect(putRes).toEqual({ etag: 'etag-fresh', resolvedConflict: true });

    const delRes = await deleteCalendarObjectResilient(
      sampleAccount,
      'https://post2ko.bridgefarm.dk/SOGo/dav/bruger@eksempel.dk/Calendar/personal/1.ics',
      'etag-fresh'
    );
    expect(delRes).toEqual({ resolvedConflict: false });
  });
});
