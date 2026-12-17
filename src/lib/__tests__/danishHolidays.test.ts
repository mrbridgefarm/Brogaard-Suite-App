import { describe, expect, it } from 'vitest';
import { getDanishHolidaysForYear } from '../danishHolidays';

describe('danishHolidays', () => {
  it('computes accurate Easter-based and fixed Danish holidays for 2026', () => {
    const holidays2026 = getDanishHolidaysForYear(2026);
    const byDate = new Map(holidays2026.map((h) => [h.dateYmd, h.nameDa]));

    expect(byDate.get('2026-01-01')).toBe('Nytårsdag');
    expect(byDate.get('2026-04-02')).toBe('Skærtorsdag');
    expect(byDate.get('2026-04-03')).toBe('Langfredag');
    expect(byDate.get('2026-04-05')).toBe('Påskedag');
    expect(byDate.get('2026-04-06')).toBe('2. påskedag');
    expect(byDate.get('2026-05-14')).toBe('Kristi Himmelfartsdag');
    expect(byDate.get('2026-05-24')).toBe('Pinsedag');
    expect(byDate.get('2026-06-05')).toBe('Grundlovsdag');
    expect(byDate.get('2026-12-25')).toBe('1. juledag');
  });
});
