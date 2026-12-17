import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  formatBytes,
  isUpdateAvailable,
  normalizeVersion,
  selectReleaseApkAsset,
} from '../updater';

describe('updater utilities', () => {
  it('normalizes version strings cleanly', () => {
    expect(normalizeVersion('v0.2.4')).toBe('0.2.4');
    expect(normalizeVersion('V1.0.2-beta.1')).toBe('1.0.2');
    expect(normalizeVersion(' 0.2.3+45 ')).toBe('0.2.3');
    expect(normalizeVersion('')).toBe('0.0.0');
  });

  it('compares semantic versions numerically including multi-digit segments', () => {
    expect(compareSemver('0.2.4', '0.2.3')).toBe(1);
    expect(compareSemver('v0.2.10', '0.2.9')).toBe(1);
    expect(compareSemver('0.2.4', 'v0.2.4')).toBe(0);
    expect(compareSemver('0.2.3', 'v0.2.4')).toBe(-1);

    expect(isUpdateAvailable('0.2.3', 'v0.2.4')).toBe(true);
    expect(isUpdateAvailable('0.2.9', 'v0.2.10')).toBe(true);
    expect(isUpdateAvailable('0.2.4', 'v0.2.4')).toBe(false);
    expect(isUpdateAvailable('0.3.0', 'v0.2.9')).toBe(false);
  });

  it('selects Brogaard-Kalender-release.apk over generic or debug APKs', () => {
    const chosen = selectReleaseApkAsset([
      {
        name: 'Brogaard-Kalender-debug.apk',
        size: 5_000_000,
        url: 'https://api.github.com/assets/1',
        browser_download_url: 'https://github.com/debug.apk',
      },
      {
        name: 'Brogaard-Kalender-release.aab',
        size: 2_400_000,
        url: 'https://api.github.com/assets/2',
        browser_download_url: 'https://github.com/release.aab',
      },
      {
        name: 'Brogaard-Kalender-release.apk',
        size: 1_400_000,
        url: 'https://api.github.com/assets/3',
        browser_download_url: 'https://github.com/release.apk',
      },
    ]);
    expect(chosen?.name).toBe('Brogaard-Kalender-release.apk');

    const fallback = selectReleaseApkAsset([
      {
        name: 'app-release-unsigned.apk',
        size: 1_000_000,
        url: 'u1',
        browser_download_url: 'd1',
      },
      {
        name: 'Brogaard-v2.apk',
        size: 1_500_000,
        url: 'u2',
        browser_download_url: 'd2',
      },
    ]);
    expect(fallback?.name).toBe('Brogaard-v2.apk');
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(1_425_461)).toBe('1.4 MB');
  });
});
