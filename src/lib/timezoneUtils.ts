import ICAL from 'ical.js';

export const DEFAULT_TIMEZONE = 'Europe/Copenhagen';

export const COPENHAGEN_VTIMEZONE_ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Copenhagen',
  'X-LIC-LOCATION:Europe/Copenhagen',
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

const ZONE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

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
    return tz && tz.trim() ? tz : DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function registerDefaultTimezones(): void {
  if (ICAL.TimezoneService.has(DEFAULT_TIMEZONE)) return;
  try {
    const vcal = new ICAL.Component(ICAL.parse(COPENHAGEN_VTIMEZONE_ICS));
    const vtz = vcal.getFirstSubcomponent('vtimezone');
    if (vtz) {
      ICAL.TimezoneService.register(vtz);
    }
  } catch {
    // Ignore if already registered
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
