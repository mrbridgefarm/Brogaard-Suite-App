export const GITHUB_REPO = 'mrbridgefarm/Brogaard-Suite-App';
export const FALLBACK_APP_VERSION = '0.3.3';

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  url: string;
  browser_download_url: string;
}

export function normalizeVersion(raw: string | null | undefined): string {
  if (!raw) return '0.0.0';
  const trimmed = raw
    .trim()
    .replace(/^[vV]/, '')
    .split(/[-+]/)[0]
    .trim();
  return trimmed || '0.0.0';
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.');
  const pb = normalizeVersion(b).split('.');
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = parseInt((pa[i] || '0').replace(/[^0-9]/g, '') || '0', 10);
    const nb = parseInt((pb[i] || '0').replace(/[^0-9]/g, '') || '0', 10);
    if (na !== nb) return na > nb ? 1 : -1;
  }
  return 0;
}

export function isUpdateAvailable(currentVersion: string, latestTagOrVersion: string): boolean {
  return compareSemver(latestTagOrVersion, currentVersion) > 0;
}

export function selectReleaseApkAsset(assets: readonly GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const exact = assets.find((a) => a.name.toLowerCase() === 'brogaard-kalender-release.apk');
  if (exact) return exact;
  return (
    assets.find((a) => {
      const lower = a.name.toLowerCase();
      return lower.endsWith('.apk') && !lower.includes('debug') && !lower.includes('unsigned');
    }) || null
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
