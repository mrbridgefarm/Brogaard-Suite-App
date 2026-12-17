import type { EventOccurrence, Lang } from '@/types/calendar';

export interface HolidayItem {
  dateYmd: string;
  nameDa: string;
  nameEn: string;
}

/** Gauss / Meeus anonymous Gregorian algorithm for Easter Sunday. */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

function addDays(base: Date, delta: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta, 0, 0, 0, 0);
  return copy;
}

export function formatYmd(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDanishHolidaysForYear(year: number): HolidayItem[] {
  const easter = easterSunday(year);
  return [
    { dateYmd: `${year}-01-01`, nameDa: 'Nytårsdag', nameEn: "New Year's Day" },
    { dateYmd: formatYmd(addDays(easter, -3)), nameDa: 'Skærtorsdag', nameEn: 'Maundy Thursday' },
    { dateYmd: formatYmd(addDays(easter, -2)), nameDa: 'Langfredag', nameEn: 'Good Friday' },
    { dateYmd: formatYmd(easter), nameDa: 'Påskedag', nameEn: 'Easter Sunday' },
    { dateYmd: formatYmd(addDays(easter, 1)), nameDa: '2. påskedag', nameEn: 'Easter Monday' },
    { dateYmd: formatYmd(addDays(easter, 39)), nameDa: 'Kristi Himmelfartsdag', nameEn: 'Ascension Day' },
    { dateYmd: formatYmd(addDays(easter, 49)), nameDa: 'Pinsedag', nameEn: 'Whit Sunday' },
    { dateYmd: formatYmd(addDays(easter, 50)), nameDa: '2. pinsedag', nameEn: 'Whit Monday' },
    { dateYmd: `${year}-06-05`, nameDa: 'Grundlovsdag', nameEn: 'Constitution Day' },
    { dateYmd: `${year}-12-24`, nameDa: 'Juleaftensdag', nameEn: 'Christmas Eve' },
    { dateYmd: `${year}-12-25`, nameDa: '1. juledag', nameEn: 'Christmas Day' },
    { dateYmd: `${year}-12-26`, nameDa: '2. juledag', nameEn: 'Boxing Day' },
  ];
}

export function getHolidayOccurrencesInRange(rangeStart: Date, rangeEnd: Date, lang: Lang): EventOccurrence[] {
  const startYear = rangeStart.getFullYear();
  const endYear = rangeEnd.getFullYear();
  const startMs = rangeStart.getTime();
  const endMs = rangeEnd.getTime();
  const items: EventOccurrence[] = [];

  for (let year = startYear; year <= endYear; year++) {
    for (const h of getDanishHolidaysForYear(year)) {
      const [yy, mm, dd] = h.dateYmd.split('-').map(Number);
      const dayStart = new Date(yy, mm - 1, dd, 0, 0, 0, 0);
      const dayEnd = new Date(yy, mm - 1, dd + 1, 0, 0, 0, 0);
      if (dayEnd.getTime() <= startMs || dayStart.getTime() >= endMs) continue;
      items.push({
        instanceId: `holiday:${h.dateYmd}`,
        masterId: `holiday:${h.dateYmd}`,
        calendarId: '__holidays__',
        title: lang === 'en' ? h.nameEn : h.nameDa,
        startMs: dayStart.getTime(),
        endMs: dayEnd.getTime(),
        startIso: h.dateYmd,
        endIso: formatYmd(dayEnd),
        allDay: true,
        color: '#0d9488',
        calendarName: lang === 'en' ? 'Danish holidays' : 'Danske helligdage',
        isRecurring: false,
        isHoliday: true,
        readOnly: true,
      });
    }
  }
  return items;
}
