<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ArrowDownToLine, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import OnboardingView from './components/OnboardingView.vue';
import TopBar from './components/TopBar.vue';
import SideDrawer from './components/SideDrawer.vue';
import BottomNav from './components/BottomNav.vue';
import AgendaView from './components/AgendaView.vue';
import MonthView from './components/MonthView.vue';
import WeekDayView from './components/WeekDayView.vue';
import YearView from './components/YearView.vue';
import TasksView from './components/TasksView.vue';
import EventDetailModal from './components/EventDetailModal.vue';
import EventEditorModal from './components/EventEditorModal.vue';
import TaskEditorModal from './components/TaskEditorModal.vue';
import AccountModal from './components/AccountModal.vue';
import SettingsModal from './components/SettingsModal.vue';
import SearchModal from './components/SearchModal.vue';

const store = useCalendarStore();

let removeAppListener: (() => void) | null = null;
let autoSyncTimer: ReturnType<typeof setInterval> | null = null;
let nowTimer: ReturnType<typeof setInterval> | null = null;

function hasSyncTargets() {
  return store.accounts.length > 0 || store.calendars.some((c) => Boolean(c.subscriptionUrl));
}

function resetAutoSyncTimer() {
  if (autoSyncTimer) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
  const mins = store.settings.autoSyncMinutes;
  if (mins > 0) {
    autoSyncTimer = setInterval(() => {
      if (store.ready && hasSyncTargets()) {
        void store.syncAll(true);
      }
    }, mins * 60_000);
  }
}

function onOnline() {
  if (store.ready && hasSyncTargets()) {
    void store.syncAll(true);
  }
}

watch(() => store.settings.autoSyncMinutes, resetAutoSyncTimer);
watch(
  [() => store.selectedDate, () => store.settings.view],
  () => {
    if (store.ready && store.accounts.length > 0) {
      void store.ensureHistoryLoaded(store.selectedDate);
    }
  }
);

onMounted(async () => {
  await store.init();
  store.refreshNow();
  nowTimer = setInterval(() => store.refreshNow(), 60_000);
  resetAutoSyncTimer();
  window.addEventListener('online', onOnline);

  if (hasSyncTargets()) {
    void store.syncAll(true);
  }

  if (Capacitor.isNativePlatform()) {
    const checkDueUpdate = () => {
      const lastCheck = store.settings.lastUpdateCheckMs || 0;
      if (Date.now() - lastCheck > 24 * 3_600_000) {
        void store.checkForAppUpdate(false);
      }
    };

    const handle = await CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        store.refreshNow();
        void store.handlePendingWidgetAction();
        checkDueUpdate();
        if (hasSyncTargets()) {
          void store.syncAll(true);
        }
      }
    });
    removeAppListener = () => handle.remove();

    checkDueUpdate();
  }
});

onUnmounted(() => {
  if (autoSyncTimer) clearInterval(autoSyncTimer);
  if (nowTimer) clearInterval(nowTimer);
  window.removeEventListener('online', onOnline);
  removeAppListener?.();
});
</script>

<template>
  <div v-if="!store.ready" class="min-h-dvh flex items-center justify-center bg-[#0f172a]">
    <div class="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
  </div>

  <OnboardingView v-else-if="!store.settings.onboarded" />

  <div v-else class="brogaard-backdrop h-dvh flex flex-col overflow-hidden">
    <TopBar />

    <div
      v-if="store.updateInfo && store.updateInfo.updateAvailable && !store.updateBannerDismissed"
      class="px-3 py-1.5 bg-blue-600/95 text-white text-xs flex items-center justify-between gap-2 shrink-0 border-b border-blue-400/30"
    >
      <div class="flex items-center gap-2 min-w-0">
        <ArrowDownToLine class="w-3.5 h-3.5 shrink-0" />
        <span class="truncate font-medium">
          {{ store.t.settings.updateBannerText }}: v{{ store.updateInfo.latestVersion }}
        </span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          :disabled="store.downloadingUpdate"
          class="px-2.5 py-0.5 rounded-lg bg-white text-blue-700 font-bold hover:bg-blue-50 disabled:opacity-60"
          @click="store.installAvailableUpdate()"
        >
          {{
            store.downloadingUpdate
              ? `${store.updateProgress?.percent || 0}%`
              : store.t.settings.updateNow
          }}
        </button>
        <button
          type="button"
          class="p-0.5 rounded-md hover:bg-white/20"
          @click="store.updateBannerDismissed = true"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <main class="flex-1 overflow-y-auto">
      <AgendaView v-if="store.settings.view === 'agenda'" />
      <MonthView v-else-if="store.settings.view === 'month'" />
      <WeekDayView v-else-if="store.settings.view === 'week' || store.settings.view === 'day'" />
      <YearView v-else-if="store.settings.view === 'year'" />
      <TasksView v-else-if="store.settings.view === 'tasks'" />
    </main>

    <BottomNav />
    <SideDrawer />
  </div>

  <!-- Global Modals -->
  <EventDetailModal />
  <EventEditorModal />
  <TaskEditorModal />
  <AccountModal />
  <SettingsModal />
  <SearchModal />

  <!-- Toast -->
  <div
    v-if="store.toastMessage"
    class="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full text-xs font-semibold shadow-xl border"
    :class="store.toastMessage.kind === 'err'
      ? 'bg-red-900/95 border-red-500/50 text-red-100'
      : 'bg-slate-900/95 border-blue-500/40 text-slate-100'"
  >
    {{ store.toastMessage.text }}
  </div>
</template>
