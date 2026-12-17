import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { AppIconStyle } from '@/types/calendar';
import {
  FALLBACK_APP_VERSION,
  GITHUB_REPO,
  isUpdateAvailable,
  normalizeVersion,
  selectReleaseApkAsset,
  type GitHubReleaseAsset,
} from './updater';

export interface DavHttpRequest {
  method: string;
  url: string;
  username: string;
  password: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface DavHttpResponse {
  status: number;
  url: string;
  headers: Record<string, string>;
  body: string;
}

interface BrogaardDavPlugin {
  request(options: DavHttpRequest): Promise<DavHttpResponse>;
}

interface BrogaardRemindersPlugin {
  sync(options: { json: string }): Promise<void>;
  requestPermission(): Promise<{ granted: boolean }>;
  checkPermission(): Promise<{ granted: boolean }>;
  sendTestNotification(options?: { title?: string; body?: string }): Promise<{ sent: boolean; granted: boolean }>;
}

interface BrogaardWidgetsPlugin {
  saveSnapshot(options: { json: string }): Promise<void>;
  consumeLaunchAction(): Promise<{ action?: string; itemId?: string; dayMs?: number }>;
}

export interface BackgroundSyncStatus {
  enabled: boolean;
  intervalMinutes: number;
  lastRunMs: number;
  lastEvents: number;
  lastTasks: number;
  lastError?: string | null;
}

interface BrogaardSyncPlugin {
  configure(options: { json: string }): Promise<void>;
  triggerNow(): Promise<void>;
  getStatus(): Promise<BackgroundSyncStatus>;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  updateAvailable: boolean;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt: string;
  apkName: string;
  apkDownloadUrl: string;
  apkApiUrl: string;
  apkSize: number;
}

export interface UpdateProgressEvent {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

interface BrogaardUpdaterPlugin {
  getAppVersion(): Promise<{ versionName: string; versionCode: number }>;
  configure(options: { token?: string; lang?: string }): Promise<void>;
  checkForUpdate(options: { repo: string; token?: string }): Promise<UpdateCheckResult>;
  downloadAndInstallUpdate(options: {
    apkDownloadUrl: string;
    apkApiUrl?: string;
    token?: string;
  }): Promise<{ started: boolean; needsPermission: boolean }>;
  addListener(
    eventName: 'updateProgress',
    listenerFunc: (event: UpdateProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

interface BrogaardIconPlugin {
  getIconStyle(): Promise<{ style: AppIconStyle }>;
  setIconStyle(options: { style: AppIconStyle }): Promise<{ style: AppIconStyle }>;
}

const BrogaardDav = registerPlugin<BrogaardDavPlugin>('BrogaardDav');
const BrogaardReminders = registerPlugin<BrogaardRemindersPlugin>('BrogaardReminders');
const BrogaardWidgets = registerPlugin<BrogaardWidgetsPlugin>('BrogaardWidgets');
const BrogaardSync = registerPlugin<BrogaardSyncPlugin>('BrogaardSync');
const BrogaardUpdater = registerPlugin<BrogaardUpdaterPlugin>('BrogaardUpdater');
const BrogaardIcon = registerPlugin<BrogaardIconPlugin>('BrogaardIcon');

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function nativeDavRequest(req: DavHttpRequest): Promise<DavHttpResponse> {
  if (Capacitor.isNativePlatform()) {
    return BrogaardDav.request(req);
  }
  const headers: Record<string, string> = { ...(req.headers || {}) };
  if (req.username || req.password) {
    headers.Authorization = `Basic ${toBase64Utf8(`${req.username}:${req.password}`)}`;
  }
  const res = await fetch(req.url, {
    method: req.method,
    headers,
    body: req.body,
  });
  const resHeaders: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    resHeaders[key.toLowerCase()] = value;
  });
  return {
    status: res.status,
    url: res.url || req.url,
    headers: resHeaders,
    body: await res.text(),
  };
}

export interface ReminderPayloadItem {
  id: string;
  eventId: string;
  title: string;
  atMs: number;
  eventStartMs: number;
  location?: string;
}

export async function syncNativeReminders(items: ReminderPayloadItem[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BrogaardReminders.sync({ json: JSON.stringify(items) });
  } catch {
    // Ignore on web/unsupported environments
  }
}

export async function checkReminderPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const res = await BrogaardReminders.checkPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestReminderPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const res = await BrogaardReminders.requestPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function sendTestReminderNotification(title?: string, body?: string): Promise<{ sent: boolean; granted: boolean }> {
  if (!Capacitor.isNativePlatform()) return { sent: true, granted: true };
  try {
    return await BrogaardReminders.sendTestNotification({ title, body });
  } catch {
    return { sent: false, granted: false };
  }
}

export async function saveNativeWidgetSnapshot(snapshotJson: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BrogaardWidgets.saveSnapshot({ json: snapshotJson });
  } catch {
    // Ignore on web
  }
}

export async function consumeNativeLaunchAction(): Promise<{ action?: string; itemId?: string; dayMs?: number } | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await BrogaardWidgets.consumeLaunchAction();
    return res?.action ? res : null;
  } catch {
    return null;
  }
}

export async function configureNativeBackgroundSync(configJson: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BrogaardSync.configure({ json: configJson });
  } catch {
    // Ignore on web
  }
}

export async function triggerNativeBackgroundSyncNow(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await BrogaardSync.triggerNow();
    return true;
  } catch {
    return false;
  }
}

export async function getNativeBackgroundSyncStatus(): Promise<BackgroundSyncStatus | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await BrogaardSync.getStatus();
  } catch {
    return null;
  }
}

export async function getNativeAppVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return FALLBACK_APP_VERSION;
  try {
    const res = await BrogaardUpdater.getAppVersion();
    return res?.versionName || FALLBACK_APP_VERSION;
  } catch {
    return FALLBACK_APP_VERSION;
  }
}

export async function configureNativeUpdater(options: {
  token?: string;
  lang?: string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BrogaardUpdater.configure({
      token: options.token?.trim() || '',
      lang: options.lang || 'da',
    });
  } catch {
    // Ignore on web/unsupported environments
  }
}

export async function checkNativeAppUpdate(token?: string): Promise<UpdateCheckResult> {
  if (Capacitor.isNativePlatform()) {
    return BrogaardUpdater.checkForUpdate({
      repo: GITHUB_REPO,
      token: token?.trim() || undefined,
    });
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`GitHub HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    tag_name?: string;
    body?: string;
    html_url?: string;
    published_at?: string;
    assets?: GitHubReleaseAsset[];
  };
  const tagName = json.tag_name || '';
  const latestVersion = normalizeVersion(tagName);
  const chosen = selectReleaseApkAsset(json.assets || []);
  return {
    currentVersion: FALLBACK_APP_VERSION,
    latestVersion,
    tagName,
    updateAvailable: Boolean(tagName && chosen?.browser_download_url && isUpdateAvailable(FALLBACK_APP_VERSION, latestVersion)),
    releaseNotes: json.body || '',
    releaseUrl: json.html_url || '',
    publishedAt: json.published_at || '',
    apkName: chosen?.name || '',
    apkDownloadUrl: chosen?.browser_download_url || '',
    apkApiUrl: chosen?.url || '',
    apkSize: chosen?.size || 0,
  };
}

export async function downloadAndInstallNativeUpdate(options: {
  apkDownloadUrl: string;
  apkApiUrl?: string;
  token?: string;
}): Promise<{ started: boolean; needsPermission: boolean }> {
  if (!Capacitor.isNativePlatform()) {
    if (options.apkDownloadUrl && typeof window !== 'undefined') {
      window.open(options.apkDownloadUrl, '_blank', 'noopener');
    }
    return { started: true, needsPermission: false };
  }
  return BrogaardUpdater.downloadAndInstallUpdate({
    apkDownloadUrl: options.apkDownloadUrl,
    apkApiUrl: options.apkApiUrl || undefined,
    token: options.token?.trim() || undefined,
  });
}

export async function addUpdateProgressListener(
  cb: (event: UpdateProgressEvent) => void
): Promise<(() => void) | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const handle = await BrogaardUpdater.addListener('updateProgress', cb);
    return () => {
      void handle.remove();
    };
  } catch {
    return null;
  }
}

export async function getNativeAppIconStyle(): Promise<AppIconStyle> {
  if (!Capacitor.isNativePlatform()) return 'classic';
  try {
    const res = await BrogaardIcon.getIconStyle();
    return res?.style === 'minimal' ? 'minimal' : 'classic';
  } catch {
    return 'classic';
  }
}

export async function setNativeAppIconStyle(style: AppIconStyle): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BrogaardIcon.setIconStyle({ style });
  } catch {
    // Ignore on web/unsupported environments
  }
}
