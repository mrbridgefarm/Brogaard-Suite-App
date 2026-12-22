import ICAL from 'ical.js';

export const DEFAULT_TIMEZONE = 'Europe/Copenhagen';

const SUPPORTED_CET_ZONES = ['Europe/Copenhagen', 'Europe/Berlin'] as const;

export function buildEuCetVtimezoneIcs(tzid: string): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VTIMEZONE',
    `TZID:${tzid}`,
    `X-LIC-LOCATION:${tzid}`,
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+0100',
    'TZOFFSETTO:+0200',
    'TZNAME:CEST',
    'DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0100',
    'TZNAME:CET',
    'DTSTART:19701025T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
    'END:VCALENDAR',
  ].join('\r\n');
}

export const COPENHAGEN_VTIMEZONE_ICS = buildEuCetVtimezoneIcs(DEFAULT_TIMEZONE);

const ZONE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const UTC_ZONE_RE = /^(?:ETC\/)?(?:UTC|GMT|UCT|ZULU|Z)$/i;

function isUtcZone(tzid: string | null | undefined): boolean {
  if (!tzid) return true;
  return UTC_ZONE_RE.test(tzid.trim());
}

function getFormatterForZone(tzid: string): Intl.DateTimeFormat | null {
  const cached = ZONE_FORMATTERS.get(tzid);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tzid,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    ZONE_FORMATTERS.set(tzid, fmt);
    return fmt;
  } catch {
    return null;
  }
}

export function getLocalTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim() ? tz.trim() : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function registerDefaultTimezones(): void {
  for (const tzid of SUPPORTED_CET_ZONES) {
    if (ICAL.TimezoneService.has(tzid)) continue;
    try {
      const vcal = new ICAL.Component(ICAL.parse(buildEuCetVtimezoneIcs(tzid)));
      const vtz = vcal.getFirstSubcomponent('vtimezone');
      if (vtz) {
        ICAL.TimezoneService.register(vtz);
      }
    } catch {
      // Ignore if already registered
    }
  }
}

export function getVtimezoneComponent(tzid: string): ICAL.Component | null {
  registerDefaultTimezones();
  const tz = ICAL.TimezoneService.get(tzid);
  if (!tz || !tz.component) return null;
  try {
    return new ICAL.Component(JSON.parse(JSON.stringify(tz.component.toJSON())));
  } catch {
    return null;
  }
}

/**
 * Always resolves a non-UTC timezone for timed events, defaulting to `Europe/Copenhagen`
 * (and preserving `Europe/Berlin` or other registered non-UTC zones when explicitly set).
 */
export function resolveEventTimeZone(explicitTz?: string | null): string {
  registerDefaultTimezones();
  const cleanExplicit = explicitTz?.trim();
  if (cleanExplicit && !isUtcZone(cleanExplicit) && getVtimezoneComponent(cleanExplicit)) {
    return cleanExplicit;
  }
  const local = getLocalTimeZone();
  if (!isUtcZone(local) && getVtimezoneComponent(local)) {
    return local;
  }
  return DEFAULT_TIMEZONE;
}

export function dateToIcalTimeInZone(date: Date, tzid: string): ICAL.Time {
  registerDefaultTimezones();
  const tz = ICAL.TimezoneService.get(tzid);
  const fmt = tz ? getFormatterForZone(tzid) : null;
  if (!tz || !fmt) {
    return ICAL.Time.fromJSDate(date, true);
  }

  const parts = fmt.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value || '0');

  return new ICAL.Time(
    {
      year: pick('year'),
      month: pick('month'),
      day: pick('day'),
      hour: pick('hour') === 24 ? 0 : pick('hour'),
      minute: pick('minute'),
      second: pick('second'),
      isDate: false,
    },
    tz
  );
}
