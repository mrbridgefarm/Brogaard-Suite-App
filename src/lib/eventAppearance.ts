import type { EventCornerStyle, EventFillStyle } from '@/types/calendar';
import { contrastTextForHex } from './dateUtils';

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [37, 99, 235];
}

export function getCornerRadius(corner: EventCornerStyle, compact = false): string {
  switch (corner) {
    case 'sharp':
      return '0px';
    case 'round':
      return compact ? '9999px' : '18px';
    case 'rounded':
    default:
      return compact ? '4px' : '10px';
  }
}

export function getEventAppearanceStyle(
  color: string,
  fill: EventFillStyle,
  corner: EventCornerStyle,
  isLightTheme: boolean,
  compact = false,
  dimmed = false
): Record<string, string> {
  const safeColor = color || '#2563eb';
  const [r, g, b] = parseHexRgb(safeColor);
  const borderRadius = getCornerRadius(corner, compact);

  let style: Record<string, string>;
  switch (fill) {
    case 'tonal':
      style = {
        borderRadius,
        backgroundColor: `rgba(${r}, ${g}, ${b}, ${isLightTheme ? '0.22' : '0.34'})`,
        color: isLightTheme ? '#0f172a' : '#f8fafc',
        border: `1px solid rgba(${r}, ${g}, ${b}, 0.55)`,
      };
      break;
    case 'soft':
      style = {
        borderRadius,
        backgroundColor: `rgba(${r}, ${g}, ${b}, ${isLightTheme ? '0.13' : '0.18'})`,
        color: isLightTheme ? '#0f172a' : '#f8fafc',
        border: `1px solid rgba(${r}, ${g}, ${b}, 0.25)`,
        borderLeft: `${compact ? 3 : 4}px solid ${safeColor}`,
      };
      break;
    case 'outline':
      style = {
        borderRadius,
        backgroundColor: isLightTheme ? 'rgba(255, 255, 255, 0.72)' : 'rgba(15, 23, 42, 0.48)',
        color: isLightTheme ? '#0f172a' : '#f8fafc',
        border: `${compact ? 1 : 1.5}px solid ${safeColor}`,
      };
      break;
    case 'filled':
    default:
      style = {
        borderRadius,
        backgroundColor: safeColor,
        color: contrastTextForHex(safeColor),
        border: '1px solid transparent',
      };
      break;
  }

  if (dimmed) {
    return {
      ...style,
      opacity: '0.45',
      filter: 'saturate(0.6)',
    };
  }
  return style;
}

export function getSpanningEventAppearanceStyle(
  color: string,
  fill: EventFillStyle,
  corner: EventCornerStyle,
  isLightTheme: boolean,
  dimmed: boolean,
  continuesBefore: boolean,
  continuesAfter: boolean
): Record<string, string> {
  const base = getEventAppearanceStyle(color, fill, corner, isLightTheme, true, dimmed);
  if (!continuesBefore && !continuesAfter) return base;

  const next: Record<string, string> = { ...base };
  if (continuesBefore) {
    next.borderTopLeftRadius = '0px';
    next.borderBottomLeftRadius = '0px';
    if (fill === 'soft') {
      next.borderLeftWidth = '0px';
    }
  }
  if (continuesAfter) {
    next.borderTopRightRadius = '0px';
    next.borderBottomRightRadius = '0px';
  }
  return next;
}
