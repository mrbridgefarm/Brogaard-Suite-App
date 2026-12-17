import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { FontSizeScale, Lang, ThemeId } from '@/types/calendar';

export interface BrogaardThemeMeta {
  id: ThemeId;
  nameDa: string;
  nameEn: string;
  wallpaper: string | null;
  swatch: string;
  accent: string;
  light?: boolean;
}

export const BROGAARD_THEMES: readonly BrogaardThemeMeta[] = [
  { id: 'classic-dark', nameDa: 'Brogaard Dark', nameEn: 'Brogaard Dark', wallpaper: null, swatch: '#0f172a', accent: '#3b82f6' },
  { id: 'daylight', nameDa: 'Dagslys', nameEn: 'Daylight', wallpaper: null, swatch: '#f8fafc', accent: '#1d4ed8', light: true },
] as const;

export function getThemeLabel(theme: BrogaardThemeMeta, lang: Lang): string {
  return lang === 'en' ? theme.nameEn : theme.nameDa;
}

export function resolveThemeMeta(id: ThemeId | string): BrogaardThemeMeta {
  return id === 'daylight' ? BROGAARD_THEMES[1] : BROGAARD_THEMES[0];
}

export async function applyThemeToDom(id: ThemeId): Promise<void> {
  if (typeof document === 'undefined') return;
  const meta = resolveThemeMeta(id);
  const root = document.documentElement;
  const isLight = Boolean(meta.light);

  root.dataset.theme = meta.id;
  root.classList.toggle('theme-light', isLight);
  root.style.setProperty('--bg', isLight ? '#f1f5f9' : '#0b1220');
  root.style.setProperty('--surface', isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(15, 23, 42, 0.78)');
  root.style.setProperty('--surface-strong', isLight ? '#ffffff' : '#0f172a');
  root.style.setProperty('--border', isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.18)');
  root.style.setProperty('--text', isLight ? '#0f172a' : '#f1f5f9');
  root.style.setProperty('--text-muted', isLight ? '#475569' : '#94a3b8');
  root.style.setProperty('--accent', meta.accent);
  root.style.setProperty('--wallpaper-url', 'none');

  if (Capacitor.isNativePlatform()) {
    try {
      await StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark });
      await StatusBar.setBackgroundColor({ color: isLight ? '#f1f5f9' : '#0f172a' });
    } catch {
      // Ignore if StatusBar is unavailable
    }
  }
}

export function applyFontSizeToDom(scale: FontSizeScale): void {
  if (typeof document === 'undefined') return;
  const px =
    scale === 'small'
      ? '14px'
      : scale === 'large'
        ? '18px'
        : scale === 'xlarge'
          ? '20px'
          : '16px';
  document.documentElement.style.fontSize = px;
}
