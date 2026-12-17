<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useCalendarStore } from '@/stores/calendarStore';
import {
  addDays,
  formatTime,
  formatTimeRange,
  formatWeekdayShort,
  isSameDay,
  startOfDay,
  startOfWeek,
  toYmd,
} from '@/lib/dateUtils';
import { getEventAppearanceStyle } from '@/lib/eventAppearance';
import { layoutDayEvents, type PositionedDayEvent } from '@/lib/eventLayout';
import type { EventOccurrence } from '@/types/calendar';

const store = useCalendarStore();
const today = startOfDay(new Date());
const span = ref<1 | 3 | 7>(store.settings.hideWeekView || store.settings.view === 'day' ? 1 : 7);

const spanOptions = computed<{ n: 1 | 3 | 7; label: string }[]>(() => [
  { n: 1, label: store.t.views.day1 },
  { n: 3, label: store.t.views.days3 },
  { n: 7, label: store.t.views.days7 },
]);

watch(
  [() => store.settings.view, () => store.settings.hideWeekView],
  ([v, hideWeek]) => {
    if (hideWeek || v === 'day') span.value = 1;
    else if (v === 'week') span.value = 7;
  },
  { immediate: true }
);

let touchStartX = 0;
let touchStartY = 0;

function onTouchStart(e: TouchEvent) {
  touchStartX = e.touches[0]?.clientX ?? 0;
  touchStartY = e.touches[0]?.clientY ?? 0;
}

function onTouchEnd(e: TouchEvent) {
  const endX = e.changedTouches[0]?.clientX ?? touchStartX;
  const endY = e.changedTouches[0]?.clientY ?? touchStartY;
  const dx = endX - touchStartX;
  const dy = endY - touchStartY;
  if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    store.selectedDate = addDays(store.selectedDate, (dx < 0 ? 1 : -1) * span.value);
  }
}

const days = computed(() => {
  const base = span.value === 7
    ? startOfWeek(store.selectedDate, store.settings.weekStart)
    : startOfDay(store.selectedDate);
  const out: Date[] = [];
  for (let i = 0; i < span.value; i++) out.push(addDays(base, i));
  return out;
});

const occurrences = computed(() => {
  const start = days.value[0];
  const end = addDays(days.value[days.value.length - 1], 1);
  return store.getOccurrences(start, end);
});

const allDayForDay = (day: Date): EventOccurrence[] => {
  const s = day.getTime();
  const e = addDays(day, 1).getTime();
  return occurrences.value.filter((o) => o.allDay && o.startMs < e && o.endMs > s);
};

const positionedTimedForDay = (day: Date): PositionedDayEvent[] => {
  const s = day.getTime();
  const e = addDays(day, 1).getTime();
  const list = occurrences.value.filter((o) => !o.allDay && o.startMs < e && o.endMs > s);
  return layoutDayEvents(list, s, e);
};

const hours = Array.from({ length: 24 }, (_, i) => i);
const ROW_H = 48;

const nowLineTopPx = computed(() => {
  const now = new Date();
  return (now.getHours() + now.getMinutes() / 60) * ROW_H;
});

function eventStyle(item: PositionedDayEvent) {
  const { occ, startHours, durHours, col, colSpan, totalCols } = item;
  const leftPct = (col / totalCols) * 100;
  const widthPct = (colSpan / totalCols) * 100;
  const gap = span.value === 7 ? 1 : 2;
  const appearance = getEventAppearanceStyle(
    occ.color,
    store.settings.eventFillStyle,
    store.settings.eventCornerStyle,
    store.isLightTheme,
    span.value === 7,
    store.isEventPast(occ)
  );
  return {
    top: `${startHours * ROW_H}px`,
    height: `${durHours * ROW_H}px`,
    left: `calc(${leftPct}% + ${gap}px)`,
    width: `calc(${widthPct}% - ${gap * 2}px)`,
    ...appearance,
  };
}

function createAtHour(day: Date, hour: number) {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0);
  store.openEventEditor(null, d);
}
</script>

<template>
  <div
    class="h-full flex flex-col max-w-4xl mx-auto p-2 sm:p-3 gap-2"
    @touchstart.passive="onTouchStart"
    @touchend.passive="onTouchEnd"
  >
    <!-- Day-count switch (hidden when week view is disabled) -->
    <div v-if="!store.settings.hideWeekView" class="flex justify-end gap-1.5 shrink-0">
      <button
        v-for="opt in spanOptions"
        :key="opt.n"
        type="button"
        class="px-3 py-1 rounded-full text-xs font-semibold border transition"
        :class="span === opt.n ? 'bg-blue-600 text-white border-blue-500' : 'border-white/15 opacity-75'"
        @click="span = opt.n; store.setView(opt.n === 1 ? 'day' : 'week')"
      >
        {{ opt.label }}
      </button>
    </div>

    <div class="brogaard-glass flex-1 min-h-0 rounded-2xl border flex flex-col overflow-hidden">
      <!-- Header Days -->
      <div class="grid border-b border-current/10 shrink-0" :style="{ gridTemplateColumns: `46px repeat(${days.length}, minmax(0, 1fr))` }">
        <div class="border-r border-current/10" />
        <button
          v-for="d in days"
          :key="toYmd(d)"
          type="button"
          class="py-2 text-center border-r last:border-r-0 border-current/10"
          @click="store.selectedDate = d"
        >
          <div class="text-[0.65rem] uppercase opacity-60">{{ formatWeekdayShort(d, store.settings.lang) }}</div>
          <div
            class="inline-flex w-6 h-6 items-center justify-center rounded-full text-xs font-bold mt-0.5"
            :class="isSameDay(d, today) ? 'bg-blue-600 text-white' : ''"
          >
            {{ d.getDate() }}
          </div>
        </button>
      </div>

      <!-- All-day strip -->
      <div class="grid border-b border-current/10 bg-white/5 shrink-0" :style="{ gridTemplateColumns: `46px repeat(${days.length}, minmax(0, 1fr))` }">
        <div class="border-r border-current/10 text-[0.6rem] opacity-50 flex items-center justify-center p-1">
          {{ store.t.agenda.allDay }}
        </div>
        <div
          v-for="d in days"
          :key="`all-${toYmd(d)}`"
          class="p-1 space-y-1 border-r last:border-r-0 border-current/10 min-h-7"
        >
          <button
            v-for="occ in allDayForDay(d)"
            :key="occ.instanceId"
            type="button"
            class="w-full text-left text-[0.65rem] font-semibold px-1.5 py-0.5 truncate block"
            :style="getEventAppearanceStyle(occ.color, store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, true, store.isEventPast(occ))"
            @click="store.selectedOccurrence = occ"
          >
            {{ occ.title }}
          </button>
        </div>
      </div>

      <!-- Time grid -->
      <div class="flex-1 min-h-0 overflow-y-auto">
        <div class="grid relative" :style="{ gridTemplateColumns: `46px repeat(${days.length}, minmax(0, 1fr))` }">
          <!-- Hour labels -->
          <div class="border-r border-current/10">
            <div
              v-for="h in hours"
              :key="h"
              class="text-[0.65rem] opacity-50 pr-1.5 text-right border-b border-current/5"
              :style="{ height: `${ROW_H}px` }"
            >
              {{ String(h).padStart(2, '0') }}:00
            </div>
          </div>

          <!-- Day columns -->
          <div
            v-for="d in days"
            :key="`col-${toYmd(d)}`"
            class="relative border-r last:border-r-0 border-current/10"
          >
            <button
              v-for="h in hours"
              :key="h"
              type="button"
              class="block w-full border-b border-current/5 hover:bg-white/5"
              :style="{ height: `${ROW_H}px` }"
              @click="createAtHour(d, h)"
            />

            <!-- Current time indicator -->
            <div
              v-if="isSameDay(d, today)"
              class="pointer-events-none absolute left-0 right-0 z-10 flex items-center"
              :style="{ top: `${nowLineTopPx}px` }"
            >
              <span class="w-2 h-2 rounded-full bg-red-500 -ml-1 shrink-0" />
              <div class="flex-1 h-[2px] bg-red-500/80" />
            </div>

            <button
              v-for="item in positionedTimedForDay(d)"
              :key="item.occ.instanceId"
              type="button"
              class="absolute box-border px-1.5 py-0.5 text-left overflow-hidden shadow-xs"
              :style="eventStyle(item)"
              @click.stop="store.selectedOccurrence = item.occ"
            >
              <div class="text-[0.72rem] font-semibold leading-tight truncate">{{ item.occ.title }}</div>
              <div class="text-[0.62rem] opacity-85 truncate">
                {{
                  span === 1
                    ? formatTimeRange(item.occ.startMs, item.occ.endMs, store.settings.lang, store.settings.hour12)
                    : formatTime(item.occ.startMs, store.settings.lang, store.settings.hour12)
                }}
                <template v-if="span === 1 && item.occ.location"> · {{ item.occ.location }}</template>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
