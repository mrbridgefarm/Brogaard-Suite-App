import { describe, expect, it } from 'vitest';
import {
  clockPointerToHour,
  clockPointerToMinute,
  formatClockTime,
  parseClockTime,
} from '../analogClockUtils';

describe('analogClockUtils', () => {
  it('maps 24h outer and inner dial coordinates accurately', () => {
    const radius = 100;
    // Outer ring (12, 3, 6, 9)
    expect(clockPointerToHour(0, -90, radius, false, false)).toBe(12);
    expect(clockPointerToHour(90, 0, radius, false, false)).toBe(3);
    expect(clockPointerToHour(0, 90, radius, false, false)).toBe(6);
    expect(clockPointerToHour(-90, 0, radius, false, false)).toBe(9);

    // Inner ring (00, 15, 18, 21)
    expect(clockPointerToHour(0, -50, radius, false, false)).toBe(0);
    expect(clockPointerToHour(50, 0, radius, false, false)).toBe(15);
    expect(clockPointerToHour(0, 50, radius, false, false)).toBe(18);
    expect(clockPointerToHour(-50, 0, radius, false, false)).toBe(21);
  });

  it('maps 12h AM/PM coordinates accurately', () => {
    const radius = 100;
    expect(clockPointerToHour(0, -90, radius, true, false)).toBe(0); // 12 AM
    expect(clockPointerToHour(90, 0, radius, true, false)).toBe(3); // 3 AM
    expect(clockPointerToHour(0, -90, radius, true, true)).toBe(12); // 12 PM
    expect(clockPointerToHour(90, 0, radius, true, true)).toBe(15); // 3 PM
  });

  it('maps clock coordinates to 0..59 minutes cleanly', () => {
    expect(clockPointerToMinute(0, -90)).toBe(0);
    expect(clockPointerToMinute(90, 0)).toBe(15);
    expect(clockPointerToMinute(0, 90)).toBe(30);
    expect(clockPointerToMinute(-90, 0)).toBe(45);
  });

  it('formats and parses HH:mm safely', () => {
    expect(formatClockTime(13, 5)).toBe('13:05');
    expect(parseClockTime('13:45')).toEqual({ hour: 13, minute: 45 });
    expect(parseClockTime('invalid')).toEqual({ hour: 9, minute: 0 });
  });
});
