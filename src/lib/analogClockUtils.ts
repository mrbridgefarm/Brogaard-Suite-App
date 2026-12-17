export function clockPointerToHour(
  dx: number,
  dy: number,
  radiusPx: number,
  hour12: boolean,
  isPm: boolean
): number {
  const angleDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const sector = Math.round(angleDeg / 30) % 12;

  if (hour12) {
    return (isPm ? 12 : 0) + sector;
  }

  const dist = Math.hypot(dx, dy);
  const innerRing = dist < radiusPx * 0.68;
  if (innerRing) {
    return sector === 0 ? 0 : 12 + sector;
  }
  return sector === 0 ? 12 : sector;
}

export function clockPointerToMinute(dx: number, dy: number): number {
  const angleDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  return Math.round(angleDeg / 6) % 60;
}

export function formatClockTime(hour: number, minute: number): string {
  const safeH = ((Math.floor(hour) % 24) + 24) % 24;
  const safeM = ((Math.floor(minute) % 60) + 60) % 60;
  return `${String(safeH).padStart(2, '0')}:${String(safeM).padStart(2, '0')}`;
}

export function parseClockTime(hhmm: string): { hour: number; minute: number } {
  const match = (hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hour: 9, minute: 0 };
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return { hour: 9, minute: 0 };
  }
  return { hour: h, minute: m };
}
