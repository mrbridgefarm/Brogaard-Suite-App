import type { EventOccurrence } from '@/types/calendar';

export interface PositionedDayEvent {
  occ: EventOccurrence;
  startHours: number;
  durHours: number;
  col: number;
  colSpan: number;
  totalCols: number;
}

const MIN_VISUAL_MS = 30 * 60_000;

interface InternalItem {
  occ: EventOccurrence;
  visualStart: number;
  visualEnd: number;
  startHours: number;
  durHours: number;
  col: number;
}

/**
 * Arranges overlapping timed events within a day into side-by-side columns
 * so no two concurrent events sit on top of each other.
 */
export function layoutDayEvents(
  events: EventOccurrence[],
  dayStartMs: number,
  dayEndMs: number
): PositionedDayEvent[] {
  const normalized: InternalItem[] = [];

  for (const occ of events) {
    const clampedStart = Math.max(occ.startMs, dayStartMs);
    const clampedEnd = Math.min(Math.max(occ.endMs, clampedStart), dayEndMs);
    if (clampedEnd <= clampedStart && occ.endMs > occ.startMs) continue;

    const visualEnd = Math.min(dayEndMs, Math.max(clampedEnd, clampedStart + MIN_VISUAL_MS));
    const startHours = (clampedStart - dayStartMs) / 3_600_000;
    const durHours = Math.max(0.5, (clampedEnd - clampedStart) / 3_600_000);

    normalized.push({
      occ,
      visualStart: clampedStart,
      visualEnd: Math.max(visualEnd, clampedStart + MIN_VISUAL_MS),
      startHours,
      durHours,
      col: 0,
    });
  }

  normalized.sort((a, b) => {
    if (a.visualStart !== b.visualStart) return a.visualStart - b.visualStart;
    const durDiff = b.visualEnd - b.visualStart - (a.visualEnd - a.visualStart);
    if (durDiff !== 0) return durDiff;
    return a.occ.instanceId.localeCompare(b.occ.instanceId);
  });

  // Partition into connected overlap clusters
  const clusters: InternalItem[][] = [];
  let currentCluster: InternalItem[] = [];
  let clusterMaxEnd = -Infinity;

  for (const item of normalized) {
    if (currentCluster.length > 0 && item.visualStart >= clusterMaxEnd) {
      clusters.push(currentCluster);
      currentCluster = [];
      clusterMaxEnd = -Infinity;
    }
    currentCluster.push(item);
    if (item.visualEnd > clusterMaxEnd) {
      clusterMaxEnd = item.visualEnd;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const positioned: PositionedDayEvent[] = [];

  for (const cluster of clusters) {
    const colEndTimes: number[] = [];

    for (const item of cluster) {
      let placedCol = -1;
      for (let c = 0; c < colEndTimes.length; c++) {
        if (colEndTimes[c] <= item.visualStart) {
          placedCol = c;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEndTimes.length;
        colEndTimes.push(item.visualEnd);
      } else {
        colEndTimes[placedCol] = item.visualEnd;
      }
      item.col = placedCol;
    }

    const totalCols = Math.max(1, colEndTimes.length);

    for (const item of cluster) {
      let colSpan = 1;
      while (item.col + colSpan < totalCols) {
        const nextCol = item.col + colSpan;
        const collides = cluster.some(
          (other) =>
            other !== item &&
            other.col === nextCol &&
            other.visualStart < item.visualEnd &&
            other.visualEnd > item.visualStart
        );
        if (collides) break;
        colSpan++;
      }

      positioned.push({
        occ: item.occ,
        startHours: item.startHours,
        durHours: item.durHours,
        col: item.col,
        colSpan,
        totalCols,
      });
    }
  }

  return positioned;
}
