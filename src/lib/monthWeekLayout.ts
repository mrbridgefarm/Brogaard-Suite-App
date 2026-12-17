import type { EventOccurrence } from '@/types/calendar';
import { startOfDay } from './dateUtils';

const DAY_MS = 86_400_000;

export interface WeekEventBar {
  key: string;
  occ: EventOccurrence;
  lane: number;
  startCol: number; // 0..6
  endCol: number; // 0..6
  span: number; // 1..7
  isMultiDay: boolean;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface WeekLayoutResult {
  bars: WeekEventBar[];
  overflowByCol: number[];
  usedLanes: number;
}

interface RawSegment {
  occ: EventOccurrence;
  startCol: number;
  endCol: number;
  span: number;
  isMultiDay: boolean;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * Lays out occurrences inside a 7-day week row so multi-day events span
 * continuously across day columns and stack tightly in numbered lanes.
 */
export function layoutWeekEvents(
  weekDays: Date[],
  occurrences: EventOccurrence[],
  maxLanes = 7
): WeekLayoutResult {
  const overflowByCol = [0, 0, 0, 0, 0, 0, 0];
  if (weekDays.length < 7) {
    return { bars: [], overflowByCol, usedLanes: 0 };
  }

  const weekStartMs = startOfDay(weekDays[0]).getTime();
  const weekEndMs = startOfDay(weekDays[6]).getTime();

  const segments: RawSegment[] = [];
  for (const occ of occurrences) {
    const occStartDayMs = startOfDay(new Date(occ.startMs)).getTime();
    const occEndDayMs = startOfDay(new Date(Math.max(occ.startMs, occ.endMs - 1))).getTime();
    if (occEndDayMs < weekStartMs || occStartDayMs > weekEndMs) {
      continue;
    }

    const continuesBefore = occStartDayMs < weekStartMs;
    const continuesAfter = occEndDayMs > weekEndMs;
    const startCol = continuesBefore
      ? 0
      : Math.max(0, Math.min(6, Math.round((occStartDayMs - weekStartMs) / DAY_MS)));
    const endCol = continuesAfter
      ? 6
      : Math.max(startCol, Math.min(6, Math.round((occEndDayMs - weekStartMs) / DAY_MS)));

    segments.push({
      occ,
      startCol,
      endCol,
      span: endCol - startCol + 1,
      isMultiDay: occEndDayMs > occStartDayMs,
      continuesBefore,
      continuesAfter,
    });
  }

  segments.sort((a, b) => {
    const multiDiff = Number(b.isMultiDay) - Number(a.isMultiDay);
    if (multiDiff !== 0) return multiDiff;
    const allDayDiff = Number(b.occ.allDay) - Number(a.occ.allDay);
    if (allDayDiff !== 0) return allDayDiff;
    if (a.startCol !== b.startCol) return a.startCol - b.startCol;
    if (b.span !== a.span) return b.span - a.span;
    if (a.occ.startMs !== b.occ.startMs) return a.occ.startMs - b.occ.startMs;
    return a.occ.title.localeCompare(b.occ.title, 'da');
  });

  const occupied: boolean[][] = Array.from({ length: maxLanes }, () => Array(7).fill(false));
  const bars: WeekEventBar[] = [];

  for (const seg of segments) {
    let placedLane = -1;
    for (let lane = 0; lane < maxLanes; lane++) {
      let free = true;
      for (let col = seg.startCol; col <= seg.endCol; col++) {
        if (occupied[lane][col]) {
          free = false;
          break;
        }
      }
      if (free) {
        placedLane = lane;
        break;
      }
    }

    if (placedLane >= 0) {
      for (let col = seg.startCol; col <= seg.endCol; col++) {
        occupied[placedLane][col] = true;
      }
      bars.push({
        key: `${seg.occ.instanceId}::${seg.startCol}-${seg.endCol}`,
        occ: seg.occ,
        lane: placedLane,
        startCol: seg.startCol,
        endCol: seg.endCol,
        span: seg.span,
        isMultiDay: seg.isMultiDay,
        continuesBefore: seg.continuesBefore,
        continuesAfter: seg.continuesAfter,
      });
    } else {
      for (let col = seg.startCol; col <= seg.endCol; col++) {
        overflowByCol[col] += 1;
      }
    }
  }

  const usedLanes = bars.reduce((max, b) => Math.max(max, b.lane + 1), 0);
  return { bars, overflowByCol, usedLanes };
}
