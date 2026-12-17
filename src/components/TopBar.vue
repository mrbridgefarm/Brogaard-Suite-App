<script setup lang="ts">
import { computed } from 'vue';
import { ChevronLeft, ChevronRight, Menu, RefreshCw, Search } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import { addDays, formatMonthYear } from '@/lib/dateUtils';

const store = useCalendarStore();
const todayDay = new Date().getDate();

const titleText = computed(() => {
  if (store.settings.view === 'tasks') return store.t.nav.tasks;
  if (store.settings.view === 'year') return String(store.selectedDate.getFullYear());
  if (store.settings.view === 'day') {
    const raw = new Intl.DateTimeFormat(store.settings.lang === 'en' ? 'en-US' : 'da-DK', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(store.selectedDate);
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return formatMonthYear(store.selectedDate, store.settings.lang);
});

function shiftDate(dir: -1 | 1) {
  const d = new Date(store.selectedDate);
  switch (store.settings.view) {
    case 'year':
      d.setFullYear(d.getFullYear() + dir);
      break;
    case 'month':
      d.setMonth(d.getMonth() + dir);
      break;
    case 'week':
      store.selectedDate = addDays(d, dir * 7);
      return;
    case 'day':
      store.selectedDate = addDays(d, dir);
      return;
    default:
      d.setMonth(d.getMonth() + dir);
  }
  store.selectedDate = d;
}

function goToday() {
  store.selectedDate = new Date();
}
</script>

<template>
  <header class="brogaard-glass border-b safe-top shrink-0 z-20">
    <div class="flex items-center justify-between px-2.5 h-11 gap-1.5">
      <div class="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          class="p-2 rounded-xl hover:bg-white/10 transition shrink-0"
          :aria-label="store.t.drawer.calendars"
          @click="store.drawerOpen = true"
        >
          <Menu class="w-5 h-5" />
        </button>

        <h1 class="text-base sm:text-lg font-bold truncate tracking-tight">
          {{ titleText }}
        </h1>

        <div v-if="store.settings.view !== 'tasks' && store.settings.view !== 'agenda'" class="flex items-center ml-1">
          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-white/10 transition"
            @click="shiftDate(-1)"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>
          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-white/10 transition"
            @click="shiftDate(1)"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <span
          v-if="store.loadingHistoryLabel"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-semibold shrink-0"
        >
          <RefreshCw class="w-3 h-3 animate-spin" />
          <span>{{ store.t.settings.loadingHistory }} {{ store.loadingHistoryLabel }}…</span>
        </span>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          class="w-8 h-8 rounded-lg border border-current/25 flex items-center justify-center text-xs font-bold hover:bg-white/10 transition"
          :title="store.t.actions.today"
          @click="goToday"
        >
          {{ todayDay }}
        </button>

        <button
          type="button"
          class="p-2 rounded-xl hover:bg-white/10 transition"
          :title="store.t.actions.search"
          @click="store.searchOpen = true"
        >
          <Search class="w-5 h-5" />
        </button>

        <button
          type="button"
          class="p-2 rounded-xl hover:bg-white/10 transition"
          :title="store.t.actions.sync"
          :disabled="store.syncing"
          @click="store.syncAll(false)"
        >
          <RefreshCw class="w-5 h-5" :class="{ 'animate-spin text-blue-400': store.syncing }" />
        </button>
      </div>
    </div>
  </header>
</template>
