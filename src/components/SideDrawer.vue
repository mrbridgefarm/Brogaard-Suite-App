<script setup lang="ts">
import { CalendarDays, Check, LayoutGrid, Settings, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import type { MonthLayout } from '@/types/calendar';

const store = useCalendarStore();

function chooseMonthLayout(layout: MonthLayout) {
  void store.updateGeneralSettings({ monthLayout: layout });
  void store.setView('month');
  store.drawerOpen = false;
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.drawerOpen" class="fixed inset-0 z-40 flex">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.drawerOpen = false" />

      <aside class="relative brogaard-glass border-r w-80 max-w-[85vw] h-full flex flex-col safe-top safe-bottom shadow-2xl z-10 overflow-y-auto">
        <!-- Brand Header -->
        <div class="flex items-center justify-between px-4 py-4 border-b border-current/10">
          <div class="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" class="w-8 h-8 rounded-lg" />
            <div>
              <div class="font-bold text-sm leading-tight">{{ store.t.appName }}</div>
              <div class="text-[11px] opacity-60">Brogaard Suite</div>
            </div>
          </div>
          <button
            type="button"
            class="p-1.5 rounded-lg hover:bg-white/10"
            @click="store.drawerOpen = false"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Month Layout Switcher (moved from top bar for extra vertical space) -->
        <div class="p-4 space-y-2.5 border-b border-current/10">
          <div class="text-xs font-bold uppercase tracking-wider opacity-60">
            {{ store.t.drawer.monthLayout }}
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition"
              :class="store.settings.monthLayout === 'expanded'
                ? 'bg-blue-600 text-white border-blue-500'
                : 'border-white/15 hover:bg-white/5 opacity-80'"
              @click="chooseMonthLayout('expanded')"
            >
              <CalendarDays class="w-3.5 h-3.5" />
              <span>{{ store.t.views.monthExpanded }}</span>
            </button>
            <button
              type="button"
              class="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition"
              :class="store.settings.monthLayout === 'compact'
                ? 'bg-blue-600 text-white border-blue-500'
                : 'border-white/15 hover:bg-white/5 opacity-80'"
              @click="chooseMonthLayout('compact')"
            >
              <LayoutGrid class="w-3.5 h-3.5" />
              <span>{{ store.t.views.monthCompact }}</span>
            </button>
          </div>
        </div>

        <!-- Brogaard-Suite Calendars -->
        <div class="p-4 space-y-3 border-b border-current/10">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold uppercase tracking-wider opacity-60">
              {{ store.t.drawer.calendars }}
            </span>
          </div>

          <div class="space-y-1">
            <button
              v-for="cal in store.calendars"
              :key="cal.id"
              type="button"
              class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/5 transition text-left"
              @click="store.toggleCalendarVisibility(cal.id)"
            >
              <span
                class="w-4 h-4 rounded-md flex items-center justify-center border shrink-0 transition"
                :style="{
                  backgroundColor: cal.visible ? cal.color : 'transparent',
                  borderColor: cal.color,
                }"
              >
                <Check v-if="cal.visible" class="w-3 h-3 text-white stroke-[3]" />
              </span>
              <span class="text-sm truncate flex-1">{{ cal.name }}</span>
            </button>
          </div>
        </div>

        <!-- Footer Settings -->
        <div class="mt-auto p-3">
          <button
            type="button"
            class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 text-sm font-medium transition"
            @click="store.drawerOpen = false; store.settingsOpen = true"
          >
            <Settings class="w-5 h-5 opacity-80" />
            <span>{{ store.t.actions.settings }}</span>
          </button>
        </div>
      </aside>
    </div>
  </Teleport>
</template>
