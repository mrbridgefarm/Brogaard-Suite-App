import { describe, expect, it } from 'vitest';
import { getCornerRadius, getEventAppearanceStyle } from '../eventAppearance';

describe('eventAppearance styles', () => {
  it('computes corner radii for sharp, rounded, and round presets', () => {
    expect(getCornerRadius('sharp', true)).toBe('0px');
    expect(getCornerRadius('rounded', true)).toBe('4px');
    expect(getCornerRadius('rounded', false)).toBe('10px');
    expect(getCornerRadius('round', true)).toBe('9999px');
    expect(getCornerRadius('round', false)).toBe('18px');
  });

  it('produces distinct styles for filled, tonal, soft, and outline', () => {
    const filled = getEventAppearanceStyle('#2563eb', 'filled', 'sharp', false);
    expect(filled.borderRadius).toBe('0px');
    expect(filled.backgroundColor).toBe('#2563eb');

    const tonal = getEventAppearanceStyle('#2563eb', 'tonal', 'rounded', false);
    expect(tonal.backgroundColor).toContain('rgba(37, 99, 235,');
    expect(tonal.border).toContain('rgba(37, 99, 235, 0.55)');

    const soft = getEventAppearanceStyle('#2563eb', 'soft', 'round', false);
    expect(soft.borderRadius).toBe('18px');
    expect(soft.borderLeft).toBe('4px solid #2563eb');

    const outline = getEventAppearanceStyle('#2563eb', 'outline', 'rounded', true);
    expect(outline.border).toBe('1.5px solid #2563eb');
    expect(outline.color).toBe('#0f172a');
    expect(outline.opacity).toBeUndefined();

    const dimmed = getEventAppearanceStyle('#2563eb', 'filled', 'rounded', false, false, true);
    expect(dimmed.opacity).toBe('0.45');
    expect(dimmed.filter).toBe('saturate(0.6)');
  });
});
