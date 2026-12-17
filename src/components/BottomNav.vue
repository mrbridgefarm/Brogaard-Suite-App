<script setup lang="ts">
import { computed, type Component } from 'vue';
import { Calendar, CalendarDays, CalendarRange, Grid3X3, ListTodo, Plus } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import type { ViewMode } from '@/types/calendar';

const store = useCalendarStore();

const tabs: { id: ViewMode; labelKey: keyof typeof store.t.nav; icon: Component }[] = [
  { id: 'agenda', labelKey: 'agenda', icon: ListTodo },
  { id: 'day', labelKey: 'day', icon: Calendar },
  { id: 'week', labelKey: 'week', icon: CalendarRange },
  { id: 'month', labelKey: 'month', icon: CalendarDays },
  { id: 'year', labelKey: 'year', icon: Grid3X3 },
];

const visibleTabs = computed(() =>
  tabs.filter((tab) => !(store.settings.hideWeekView && tab.id === 'week'))
);

function onFabClick() {
  store.openEventEditor(null, store.selectedDate);
}
</script>

<template>
  <div class="relative shrink-0 z-20">
    <!-- Compact Floating + action button -->
    <button
      type="button"
      class="fixed right-3 bottom-[52px] z-30 w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 text-white shadow-lg shadow-blue-950/50 flex items-center justify-center border border-white/20 transition"
      :title="store.t.actions.newEvent"
      @click="onFabClick"
    >
      <Plus class="w-4 h-4" />
    </button>

    <!-- Slim Bottom Tab Bar (Agenda, Day, optional Week, Month, Year) -->
    <nav class="brogaard-glass border-t safe-bottom">
      <div
        class="grid h-11 max-w-2xl mx-auto"
        :class="visibleTabs.length === 4 ? 'grid-cols-4' : 'grid-cols-5'"
      >
        <button
          v-for="tab in visibleTabs"
          :key="tab.id"
          type="button"
          class="flex flex-col items-center justify-center gap-0.5 text-[10px] leading-none font-medium transition"
          :class="store.settings.view === tab.id
            ? 'text-blue-400'
            : 'opacity-65 hover:opacity-100'"
          @click="store.setView(tab.id)"
        >
          <component :is="tab.icon" class="w-4 h-4" />
          <span class="truncate max-w-full px-1">{{ store.t.nav[tab.labelKey] }}</span>
        </button>
      </div>
    </nav>
  </div>
</template>
