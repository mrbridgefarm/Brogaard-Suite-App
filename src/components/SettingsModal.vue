<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDownToLine, Bell, Download, KeyRound, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-vue-next';
import { BROGAARD_THEMES, getThemeLabel } from '@/composables/useTheme';
import { SERVER_PRESETS } from '@/lib/caldav';
import { formatWeekdayShort } from '@/lib/dateUtils';
import { getEventAppearanceStyle } from '@/lib/eventAppearance';
import { formatBytes } from '@/lib/updater';
import type {
  AppIconStyle,
  DefaultViewMode,
  EventCornerStyle,
  EventFillStyle,
  FontSizeScale,
} from '@/types/calendar';
import {
  checkReminderPermission,
  getNativeBackgroundSyncStatus,
  requestReminderPermission,
  sendTestReminderNotification,
  triggerNativeBackgroundSyncNow,
  type BackgroundSyncStatus,
} from '@/lib/native';
import { useCalendarStore } from '@/stores/calendarStore';

const store = useCalendarStore();
const tab = computed({
  get: () => store.settingsTab,
  set: (v: 'accounts' | 'themes' | 'general') => {
    store.settingsTab = v;
  },
});
const fileInput = ref<HTMLInputElement | null>(null);
const notifGranted = ref(true);
const bgStatus = ref<BackgroundSyncStatus | null>(null);

const editAccountId = ref<string | null>(null);
const editAccName = ref('');
const editAccUsername = ref('');
const editAccPassword = ref('');
const editAccServerUrl = ref('');
const editAccSaving = ref(false);
const editAccError = ref('');

function openAccountEdit(acc: {
  id: string;
  name: string;
  username: string;
  serverUrl: string;
}) {
  if (editAccountId.value === acc.id) {
    editAccountId.value = null;
    return;
  }
  editAccountId.value = acc.id;
  editAccName.value = acc.name;
  editAccUsername.value = acc.username;
  editAccPassword.value = '';
  editAccServerUrl.value = acc.serverUrl;
  editAccError.value = '';
}

async function submitAccountEdit(accountId: string) {
  if (editAccSaving.value) return;
  editAccSaving.value = true;
  editAccError.value = '';
  try {
    await store.updateCalDavAccountCredentials(accountId, {
      name: editAccName.value,
      username: editAccUsername.value,
      password: editAccPassword.value || undefined,
      serverUrl: editAccServerUrl.value || undefined,
    });
    editAccountId.value = null;
    editAccPassword.value = '';
  } catch (err) {
    editAccError.value = err instanceof Error ? err.message : String(err);
  } finally {
    editAccSaving.value = false;
  }
}

const cornerOptions = computed<{ id: EventCornerStyle; label: string }[]>(() => [
  { id: 'sharp', label: store.t.settings.cornerSharp },
  { id: 'rounded', label: store.t.settings.cornerRounded },
  { id: 'round', label: store.t.settings.cornerRound },
]);

const fillOptions = computed<{ id: EventFillStyle; label: string }[]>(() => [
  { id: 'filled', label: store.t.settings.styleFilled },
  { id: 'tonal', label: store.t.settings.styleTonal },
  { id: 'soft', label: store.t.settings.styleSoft },
  { id: 'outline', label: store.t.settings.styleOutline },
]);

const fontOptions = computed<{ id: FontSizeScale; label: string }[]>(() => [
  { id: 'small', label: store.t.settings.fontSmall },
  { id: 'normal', label: store.t.settings.fontNormal },
  { id: 'large', label: store.t.settings.fontLarge },
  { id: 'xlarge', label: store.t.settings.fontXLarge },
]);

const todayPreviewNum = computed(() => new Date().getDate());
const todayPreviewWeekdayUpper = computed(() =>
  formatWeekdayShort(new Date(), store.settings.lang).toUpperCase()
);
const activeIconStyle = computed<AppIconStyle>(() =>
  store.settings.appIconStyle === 'minimal' ? 'minimal' : 'classic'
);

const defaultViewOptions = computed<{ id: DefaultViewMode; label: string }[]>(() => {
  const opts: { id: DefaultViewMode; label: string }[] = [
    { id: 'agenda', label: store.t.nav.agenda },
    { id: 'day', label: store.t.nav.day },
  ];
  if (!store.settings.hideWeekView) {
    opts.push({ id: 'week', label: store.t.nav.week });
  }
  opts.push(
    { id: 'month', label: store.t.nav.month },
    { id: 'year', label: store.t.nav.year }
  );
  return opts;
});

const defaultViewModel = computed<DefaultViewMode>({
  get: () => store.settings.defaultView,
  set: (value: DefaultViewMode) => {
    void store.updateGeneralSettings({ defaultView: value });
  },
});

const writableEventCalendars = computed(() =>
  store.calendars.filter((c) => !c.readOnly && c.supportsEvents)
);

const defaultCalendarModel = computed<string>({
  get: () => store.getDefaultCalendarId('event'),
  set: (value: string) => {
    if (!value) return;
    const cal = writableEventCalendars.value.find((c) => c.id === value);
    void store.updateGeneralSettings({ defaultCalendarId: value });
    if (cal) {
      store.showToast(`${store.t.settings.defaultCalendar}: ${cal.name}`);
    }
  },
});

function onGithubTokenChange(e: Event) {
  const value = (e.target as HTMLInputElement).value.trim();
  void store.updateGeneralSettings({ githubUpdateToken: value });
}

watch(
  () => store.settingsOpen,
  async (open) => {
    if (open) {
      notifGranted.value = await checkReminderPermission();
      bgStatus.value = await getNativeBackgroundSyncStatus();
    } else {
      editAccountId.value = null;
      editAccError.value = '';
    }
  }
);

async function testBgSync() {
  const ok = await triggerNativeBackgroundSyncNow();
  if (ok) {
    store.showToast(store.t.settings.bgSyncTriggered);
    setTimeout(async () => {
      bgStatus.value = await getNativeBackgroundSyncStatus();
    }, 3000);
  }
}

async function askNotifPermission() {
  notifGranted.value = await requestReminderPermission();
}

async function testNotification() {
  const res = await sendTestReminderNotification(
    store.t.appName,
    store.settings.lang === 'en'
      ? 'Test reminder — notifications are working!'
      : 'Testpåmindelse — notifikationer virker!'
  );
  notifGranted.value = res.granted;
  if (res.sent) {
    store.showToast(store.t.settings.notificationsTestSent);
  } else {
    store.showToast(store.t.settings.notificationsDenied, 'err');
  }
}

function accountSubtitle(acc: { preset: string; username: string; serverUrl: string }): string {
  if (acc.preset !== 'custom') {
    const label = SERVER_PRESETS.find((p) => p.id === acc.preset)?.label;
    if (label) return `${label} · ${acc.username}`;
  }
  return acc.serverUrl;
}

function triggerExport() {
  const ics = store.exportAllIcs();
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `brogaard-kalender-${new Date().toISOString().slice(0, 10)}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const text = await file.text();
  const targetId = store.getDefaultCalendarId('event');
  if (!targetId) return;
  await store.importIcsText(text, targetId);
  store.showToast(`${file.name} importeret`);
  input.value = '';
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.settingsOpen" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.settingsOpen = false" />

      <div class="relative brogaard-glass border w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 safe-bottom overflow-hidden">
        <!-- Header -->
        <div class="flex items-center justify-between px-5 py-4 border-b border-current/10">
          <h2 class="text-lg font-bold">{{ store.t.settings.title }}</h2>
          <button type="button" class="p-1.5 rounded-xl hover:bg-white/10" @click="store.settingsOpen = false">
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Tabs -->
        <div class="grid grid-cols-3 border-b border-current/10 text-xs font-semibold">
          <button
            type="button"
            class="py-3 border-b-2 transition"
            :class="tab === 'accounts' ? 'border-blue-500 text-blue-400' : 'border-transparent opacity-65'"
            @click="tab = 'accounts'"
          >
            {{ store.t.settings.tabAccounts }}
          </button>
          <button
            type="button"
            class="py-3 border-b-2 transition"
            :class="tab === 'themes' ? 'border-blue-500 text-blue-400' : 'border-transparent opacity-65'"
            @click="tab = 'themes'"
          >
            {{ store.t.settings.tabThemes }}
          </button>
          <button
            type="button"
            class="py-3 border-b-2 transition"
            :class="tab === 'general' ? 'border-blue-500 text-blue-400' : 'border-transparent opacity-65'"
            @click="tab = 'general'"
          >
            {{ store.t.settings.tabGeneral }}
          </button>
        </div>

        <!-- Body -->
        <div class="p-5 overflow-y-auto space-y-5 flex-1">
          <!-- Tab: Accounts & Sync -->
          <template v-if="tab === 'accounts'">
            <div class="space-y-3">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-bold uppercase tracking-wider opacity-65">
                  {{ store.t.settings.accountsHeading }}
                </h3>
                <button
                  type="button"
                  class="flex items-center gap-1 text-xs font-semibold text-blue-400 hover:underline"
                  @click="store.accountModalOpen = true"
                >
                  <Plus class="w-3.5 h-3.5" />
                  <span>{{ store.t.settings.addAccount }}</span>
                </button>
              </div>

              <div v-if="store.accounts.length === 0" class="rounded-2xl bg-black/20 border border-white/10 p-4 text-xs opacity-75">
                {{ store.t.settings.noAccounts }}
              </div>

              <div
                v-for="acc in store.accounts"
                :key="acc.id"
                class="rounded-2xl bg-black/20 border border-white/10 p-3.5 space-y-3"
              >
                <div class="flex items-center justify-between gap-3">
                  <div class="min-w-0">
                    <div class="text-sm font-semibold truncate">{{ acc.name }}</div>
                    <div class="text-xs opacity-60 truncate">{{ accountSubtitle(acc) }}</div>
                    <div class="text-[11px] opacity-50 mt-0.5">
                      {{ store.t.settings.lastSync }}:
                      {{ acc.lastSync ? new Date(acc.lastSync).toLocaleString() : store.t.settings.neverSynced }}
                    </div>
                    <div v-if="acc.lastError" class="text-[11px] text-red-400 mt-0.5 break-all">
                      {{ acc.lastError }}
                    </div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      class="p-2 rounded-xl hover:bg-white/10"
                      :title="store.t.account.editAccount"
                      @click="openAccountEdit(acc)"
                    >
                      <KeyRound class="w-4 h-4 text-blue-400" />
                    </button>
                    <button
                      type="button"
                      class="p-2 rounded-xl hover:bg-white/10"
                      :title="store.t.settings.syncNow"
                      @click="store.syncAll(false)"
                    >
                      <RefreshCw class="w-4 h-4" :class="{ 'animate-spin text-blue-400': store.syncing }" />
                    </button>
                    <button
                      type="button"
                      class="p-2 rounded-xl text-red-400 hover:bg-red-500/15"
                      :title="store.t.settings.removeAccount"
                      @click="store.removeAccount(acc.id)"
                    >
                      <Trash2 class="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <form
                  v-if="editAccountId === acc.id"
                  class="space-y-2.5 pt-2.5 border-t border-white/10 text-xs"
                  @submit.prevent="submitAccountEdit(acc.id)"
                >
                  <label class="block space-y-1">
                    <span class="opacity-70">{{ store.t.account.displayName }}</span>
                    <input
                      v-model="editAccName"
                      type="text"
                      class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-sm outline-none focus:border-blue-500"
                    />
                  </label>

                  <label class="block space-y-1">
                    <span class="opacity-70">{{ store.t.account.username }}</span>
                    <input
                      v-model="editAccUsername"
                      type="text"
                      required
                      class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-sm outline-none focus:border-blue-500"
                    />
                  </label>

                  <label class="block space-y-1">
                    <span class="opacity-70">{{ store.t.account.password }}</span>
                    <input
                      v-model="editAccPassword"
                      type="password"
                      :placeholder="store.t.account.newPasswordOptional"
                      class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-sm outline-none focus:border-blue-500"
                    />
                  </label>

                  <label v-if="acc.preset === 'custom'" class="block space-y-1">
                    <span class="opacity-70">{{ store.t.account.serverUrl }}</span>
                    <input
                      v-model="editAccServerUrl"
                      type="url"
                      required
                      class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-sm outline-none focus:border-blue-500"
                    />
                  </label>

                  <div v-if="editAccError" class="text-[11px] text-red-400 break-words">
                    {{ editAccError }}
                  </div>

                  <div class="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      class="px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/10"
                      @click="editAccountId = null"
                    >
                      {{ store.t.actions.cancel }}
                    </button>
                    <button
                      type="submit"
                      :disabled="editAccSaving"
                      class="px-3.5 py-1.5 rounded-xl font-semibold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {{ editAccSaving ? store.t.account.savingAccount : store.t.account.saveAndTest }}
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <div class="space-y-3 pt-2 border-t border-current/10">
              <label class="flex items-center justify-between gap-4 text-sm">
                <span>{{ store.t.settings.autoSync }}</span>
                <select
                  :value="store.settings.autoSyncMinutes"
                  class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                  @change="store.updateGeneralSettings({ autoSyncMinutes: Number(($event.target as HTMLSelectElement).value) })"
                >
                  <option :value="0">{{ store.t.settings.autoSyncOff }}</option>
                  <option :value="5">{{ store.t.settings.autoSync5 }}</option>
                  <option :value="15">{{ store.t.settings.autoSync15 }}</option>
                  <option :value="30">{{ store.t.settings.autoSync30 }}</option>
                  <option :value="60">{{ store.t.settings.autoSync60 }}</option>
                </select>
              </label>

              <div class="space-y-1">
                <label class="flex items-center justify-between gap-4 text-sm">
                  <span>{{ store.t.settings.syncHistory }}</span>
                  <select
                    :value="store.settings.syncHistoryDays"
                    class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                    @change="store.updateGeneralSettings({ syncHistoryDays: Number(($event.target as HTMLSelectElement).value) })"
                  >
                    <option :value="30">{{ store.t.settings.history30 }}</option>
                    <option :value="60">{{ store.t.settings.history60 }}</option>
                    <option :value="90">{{ store.t.settings.history90 }}</option>
                    <option :value="180">{{ store.t.settings.history180 }}</option>
                    <option :value="365">{{ store.t.settings.history365 }}</option>
                    <option :value="0">{{ store.t.settings.historyAll }}</option>
                  </select>
                </label>
                <p class="text-[11px] opacity-60 leading-snug">
                  {{ store.t.settings.syncHistoryHint }}
                </p>
              </div>

              <div v-if="bgStatus" class="rounded-2xl bg-black/20 border border-white/10 p-3 flex items-center justify-between gap-2 text-xs">
                <div class="min-w-0 space-y-0.5">
                  <div class="font-semibold">{{ store.t.settings.bgSyncHeading }}</div>
                  <div :class="bgStatus.enabled ? 'text-emerald-400' : 'opacity-65'">
                    {{ bgStatus.enabled ? store.t.settings.bgSyncActive : store.t.settings.bgSyncDisabled }}
                  </div>
                  <div v-if="bgStatus.lastRunMs > 0" class="opacity-60">
                    {{ store.t.settings.lastSync }}: {{ new Date(bgStatus.lastRunMs).toLocaleTimeString() }} · {{ bgStatus.lastEvents }} / {{ bgStatus.lastTasks }}
                  </div>
                  <div v-if="bgStatus.lastError" class="text-red-400 break-all">{{ bgStatus.lastError }}</div>
                </div>
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/10 font-semibold shrink-0"
                  @click="testBgSync"
                >
                  {{ store.t.settings.bgSyncTest }}
                </button>
              </div>
            </div>

            <div class="space-y-3 pt-2 border-t border-current/10">
              <h3 class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.importExportHeading }}
              </h3>
              <div class="flex flex-wrap gap-2">
                <input
                  ref="fileInput"
                  type="file"
                  accept=".ics,text/calendar"
                  class="hidden"
                  @change="onImportFile"
                />
                <button
                  type="button"
                  class="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 hover:bg-white/10"
                  @click="fileInput?.click()"
                >
                  <Upload class="w-4 h-4" />
                  <span>{{ store.t.actions.importIcs }}</span>
                </button>
                <button
                  type="button"
                  class="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 hover:bg-white/10"
                  @click="triggerExport"
                >
                  <Download class="w-4 h-4" />
                  <span>{{ store.t.actions.exportIcs }}</span>
                </button>
              </div>
            </div>
          </template>

          <!-- Tab: Appearance & Themes -->
          <template v-else-if="tab === 'themes'">
            <!-- Live Preview -->
            <div class="space-y-2">
              <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.appearancePreview }}
              </div>
              <div class="rounded-2xl bg-black/20 border border-white/10 p-3 space-y-1.5">
                <div
                  class="px-3 py-1.5 text-xs font-semibold truncate"
                  :style="getEventAppearanceStyle('#64748b', store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, false, store.settings.dimPastEvents)"
                >
                  {{ store.t.settings.previewPastEvent }}
                </div>
                <div
                  class="px-3 py-1.5 text-xs font-semibold truncate"
                  :style="getEventAppearanceStyle('#2563eb', store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme)"
                >
                  09:00 · Brogaard Suite møde
                </div>
                <div
                  class="px-3 py-1.5 text-xs font-semibold truncate"
                  :style="getEventAppearanceStyle('#059669', store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme)"
                >
                  Frokost i byen
                </div>
              </div>
            </div>

            <!-- Event Corner Style -->
            <div class="space-y-2">
              <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.eventCorners }}
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="opt in cornerOptions"
                  :key="opt.id"
                  type="button"
                  class="py-2 px-2 rounded-xl text-xs font-semibold border transition"
                  :class="store.settings.eventCornerStyle === opt.id
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'border-white/15 hover:bg-white/10 opacity-80'"
                  @click="store.updateGeneralSettings({ eventCornerStyle: opt.id })"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <!-- Event Fill Style -->
            <div class="space-y-2">
              <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.eventStyle }}
              </div>
              <div class="grid grid-cols-4 gap-1.5">
                <button
                  v-for="opt in fillOptions"
                  :key="opt.id"
                  type="button"
                  class="py-2 px-1.5 rounded-xl text-xs font-semibold border transition truncate"
                  :class="store.settings.eventFillStyle === opt.id
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'border-white/15 hover:bg-white/10 opacity-80'"
                  @click="store.updateGeneralSettings({ eventFillStyle: opt.id })"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <!-- Font Size -->
            <div class="space-y-2">
              <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.fontSize }}
              </div>
              <div class="grid grid-cols-4 gap-1.5">
                <button
                  v-for="opt in fontOptions"
                  :key="opt.id"
                  type="button"
                  class="py-2 px-1.5 rounded-xl text-xs font-semibold border transition truncate"
                  :class="store.settings.fontSize === opt.id
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'border-white/15 hover:bg-white/10 opacity-80'"
                  @click="store.updateGeneralSettings({ fontSize: opt.id })"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <!-- Dim Past Events -->
            <label class="flex items-center justify-between gap-4 text-sm pt-1">
              <span>{{ store.t.settings.dimPastEvents }}</span>
              <input
                type="checkbox"
                :checked="store.settings.dimPastEvents"
                class="w-4 h-4 accent-blue-600"
                @change="store.updateGeneralSettings({ dimPastEvents: ($event.target as HTMLInputElement).checked })"
              />
            </label>

            <div class="space-y-2 pt-2 border-t border-current/10">
              <h3 class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.themesHeading }}
              </h3>
              <p class="text-xs opacity-70">{{ store.t.settings.themesSub }}</p>
            </div>

            <div class="grid grid-cols-2 gap-2.5">
              <button
                v-for="th in BROGAARD_THEMES"
                :key="th.id"
                type="button"
                class="relative rounded-2xl border overflow-hidden h-20 text-left p-2.5 flex flex-col justify-end transition"
                :class="store.settings.theme === th.id ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-white/15 hover:border-white/35'"
                :style="{
                  backgroundColor: th.swatch,
                  backgroundImage: th.wallpaper ? `linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0.15)), url(${th.wallpaper})` : undefined,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }"
                @click="store.setTheme(th.id)"
              >
                <span
                  class="text-xs font-bold leading-tight drop-shadow-xs"
                  :class="th.light ? 'text-slate-900' : 'text-white'"
                >
                  {{ getThemeLabel(th, store.settings.lang) }}
                </span>
              </button>
            </div>

            <!-- App Icon Style Switcher -->
            <div class="space-y-2 pt-3 border-t border-current/10">
              <h3 class="text-xs font-bold uppercase tracking-wider opacity-65">
                {{ store.t.settings.appIconHeading }}
              </h3>
              <div class="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  class="rounded-2xl border p-3 flex items-center gap-3 text-left transition"
                  :class="activeIconStyle === 'classic'
                    ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-600/15'
                    : 'border-white/15 hover:border-white/35 bg-black/15'"
                  @click="store.setAppIconStyle('classic')"
                >
                  <div class="w-12 h-12 rounded-[14px] shrink-0 overflow-hidden bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-700 shadow-md flex flex-col items-center justify-between py-1">
                    <div class="w-full flex justify-center gap-3 pt-0.5">
                      <span class="w-1 h-1.5 rounded-full bg-white" />
                      <span class="w-1 h-1.5 rounded-full bg-white" />
                    </div>
                    <span class="text-white font-bold text-base leading-none">{{ todayPreviewNum }}</span>
                    <div class="flex gap-1 pb-0.5">
                      <span class="w-1 h-1 rounded-full bg-sky-400" />
                      <span class="w-1 h-1 rounded-full bg-emerald-400" />
                      <span class="w-1 h-1 rounded-full bg-pink-400" />
                    </div>
                  </div>
                  <span class="text-xs font-semibold leading-tight">{{ store.t.settings.appIconClassic }}</span>
                </button>

                <button
                  type="button"
                  class="rounded-2xl border p-3 flex items-center gap-3 text-left transition"
                  :class="activeIconStyle === 'minimal'
                    ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-600/15'
                    : 'border-white/15 hover:border-white/35 bg-black/15'"
                  @click="store.setAppIconStyle('minimal')"
                >
                  <div class="w-12 h-12 rounded-[14px] shrink-0 overflow-hidden bg-white shadow-md flex flex-col items-center justify-center border border-slate-200/80">
                    <span class="text-[9px] font-bold tracking-wider leading-tight text-[#FF3B30]">{{ todayPreviewWeekdayUpper }}</span>
                    <span class="text-2xl font-light leading-none text-black">{{ todayPreviewNum }}</span>
                  </div>
                  <span class="text-xs font-semibold leading-tight">{{ store.t.settings.appIconMinimal }}</span>
                </button>
              </div>
              <p class="text-[11px] opacity-60 leading-snug">
                {{ store.t.settings.appIconHint }}
              </p>
            </div>
          </template>

          <!-- Tab: General -->
          <template v-else>
            <div class="space-y-4 text-sm">
              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.language }}</span>
                <select
                  :value="store.settings.lang"
                  class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                  @change="store.setLang(($event.target as HTMLSelectElement).value as 'da' | 'en')"
                >
                  <option value="da">Dansk</option>
                  <option value="en">English</option>
                </select>
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.defaultView }}</span>
                <select
                  v-model="defaultViewModel"
                  class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                >
                  <option
                    v-for="opt in defaultViewOptions"
                    :key="opt.id"
                    :value="opt.id"
                    :selected="opt.id === defaultViewModel"
                  >
                    {{ opt.label }}
                  </option>
                </select>
              </label>

              <label
                v-if="writableEventCalendars.length > 0"
                class="flex items-center justify-between gap-4"
              >
                <span>{{ store.t.settings.defaultCalendar }}</span>
                <select
                  v-model="defaultCalendarModel"
                  class="max-w-[55%] truncate rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                >
                  <option
                    v-for="cal in writableEventCalendars"
                    :key="cal.id"
                    :value="cal.id"
                    :selected="cal.id === defaultCalendarModel"
                  >
                    {{ cal.name }}
                  </option>
                </select>
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.hideWeekView }}</span>
                <input
                  type="checkbox"
                  :checked="store.settings.hideWeekView"
                  class="w-4 h-4 accent-blue-600"
                  @change="store.updateGeneralSettings({ hideWeekView: ($event.target as HTMLInputElement).checked })"
                />
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.weekStart }}</span>
                <select
                  :value="store.settings.weekStart"
                  class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                  @change="store.updateGeneralSettings({ weekStart: Number(($event.target as HTMLSelectElement).value) as 1 | 0 })"
                >
                  <option :value="1">{{ store.t.settings.monday }}</option>
                  <option :value="0">{{ store.t.settings.sunday }}</option>
                </select>
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.timeFormat }}</span>
                <select
                  :value="store.settings.hour12 ? '12' : '24'"
                  class="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1.5 text-sm"
                  @change="store.updateGeneralSettings({ hour12: ($event.target as HTMLSelectElement).value === '12' })"
                >
                  <option value="24">{{ store.t.settings.hour24 }}</option>
                  <option value="12">{{ store.t.settings.hour12 }}</option>
                </select>
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.showWeekNumbers }}</span>
                <input
                  type="checkbox"
                  :checked="store.settings.showWeekNumbers"
                  class="w-4 h-4 accent-blue-600"
                  @change="store.updateGeneralSettings({ showWeekNumbers: ($event.target as HTMLInputElement).checked })"
                />
              </label>

              <label class="flex items-center justify-between gap-4">
                <span>{{ store.t.settings.showHolidays }}</span>
                <input
                  type="checkbox"
                  :checked="store.settings.showHolidays"
                  class="w-4 h-4 accent-blue-600"
                  @change="store.updateGeneralSettings({ showHolidays: ($event.target as HTMLInputElement).checked })"
                />
              </label>

              <div class="pt-4 border-t border-current/10 space-y-2.5">
                <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                  {{ store.t.settings.notificationsHeading }}
                </div>
                <div class="flex items-center justify-between gap-2 text-xs">
                  <span :class="notifGranted ? 'text-emerald-400' : 'text-amber-400'">
                    {{ notifGranted ? store.t.settings.notificationsGranted : store.t.settings.notificationsDenied }}
                  </span>
                  <div class="flex gap-2">
                    <button
                      v-if="!notifGranted"
                      type="button"
                      class="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-semibold"
                      @click="askNotifPermission"
                    >
                      {{ store.t.settings.notificationsRequest }}
                    </button>
                    <button
                      type="button"
                      class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/10 font-semibold"
                      @click="testNotification"
                    >
                      <Bell class="w-3.5 h-3.5" />
                      <span>{{ store.t.settings.notificationsTest }}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div class="pt-4 border-t border-current/10 space-y-3">
                <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                  {{ store.t.settings.updatesHeading }}
                </div>

                <div class="rounded-2xl bg-black/20 border border-white/10 p-3 space-y-2.5 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <div>
                      <div class="opacity-70">{{ store.t.settings.currentVersion }}</div>
                      <div class="font-semibold text-sm">v{{ store.appVersion }}</div>
                    </div>
                    <button
                      type="button"
                      :disabled="store.checkingUpdate || store.downloadingUpdate"
                      class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/10 font-semibold disabled:opacity-50"
                      @click="store.checkForAppUpdate(true)"
                    >
                      <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin text-blue-400': store.checkingUpdate }" />
                      <span>{{ store.checkingUpdate ? store.t.settings.checkingUpdates : store.t.settings.checkUpdates }}</span>
                    </button>
                  </div>

                  <div v-if="store.updateError" class="text-red-400 break-words">
                    {{ store.updateError }}
                  </div>

                  <div
                    v-else-if="store.updateInfo && store.updateInfo.updateAvailable"
                    class="rounded-xl bg-blue-600/15 border border-blue-500/35 p-2.5 space-y-2"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-semibold text-blue-300">
                        {{ store.t.settings.updateAvailable }}: v{{ store.updateInfo.latestVersion }}
                      </span>
                      <span v-if="store.updateInfo.apkSize > 0" class="opacity-70">
                        {{ formatBytes(store.updateInfo.apkSize) }}
                      </span>
                    </div>

                    <p v-if="store.updateInfo.releaseNotes" class="text-[11px] opacity-80 whitespace-pre-line line-clamp-4">
                      {{ store.updateInfo.releaseNotes }}
                    </p>

                    <div v-if="store.downloadingUpdate" class="space-y-1">
                      <div class="flex justify-between text-[11px] opacity-80">
                        <span>{{ store.t.settings.downloadingUpdate }}</span>
                        <span>{{ store.updateProgress?.percent || 0 }}%</span>
                      </div>
                      <div class="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          class="h-full bg-blue-500 transition-all duration-150"
                          :style="{ width: `${store.updateProgress?.percent || 0}%` }"
                        />
                      </div>
                    </div>

                    <button
                      v-else
                      type="button"
                      class="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-500 font-semibold transition"
                      @click="store.installAvailableUpdate()"
                    >
                      <ArrowDownToLine class="w-4 h-4" />
                      <span>{{ store.t.settings.downloadAndInstall }}</span>
                    </button>
                  </div>

                  <div v-else-if="store.updateInfo && !store.updateInfo.updateAvailable" class="text-emerald-400">
                    {{ store.t.settings.upToDate }}
                  </div>

                  <details class="pt-1 border-t border-white/10">
                    <summary class="cursor-pointer opacity-70 hover:opacity-100 select-none">
                      {{ store.t.settings.privateRepoToken }}
                    </summary>
                    <div class="mt-2 space-y-1.5">
                      <input
                        type="password"
                        :value="store.settings.githubUpdateToken || ''"
                        :placeholder="store.t.settings.privateRepoTokenPlaceholder"
                        autocomplete="off"
                        class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs outline-none focus:border-blue-500"
                        @change="onGithubTokenChange"
                      />
                      <p class="text-[11px] opacity-60 leading-snug">
                        {{ store.t.settings.privateRepoTokenHint }}
                      </p>
                    </div>
                  </details>
                </div>
              </div>

              <div class="pt-4 border-t border-current/10 space-y-1">
                <div class="text-xs font-bold uppercase tracking-wider opacity-65">
                  {{ store.t.settings.aboutHeading }}
                </div>
                <p class="text-xs opacity-75 leading-relaxed">
                  {{ store.t.settings.aboutText }}
                </p>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
