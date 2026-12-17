<script setup lang="ts">
import { computed, ref } from 'vue';
import { Plus, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import {
  addDays,
  formatTimeRange,
  formatWeekdayShort,
  getIsoWeekNumber,
  isSameDay,
  startOfDay,
  startOfWeek,
  toYmd,
} from '@/lib/dateUtils';
import { getEventAppearanceStyle, getSpanningEventAppearanceStyle } from '@/lib/eventAppearance';
import { layoutWeekEvents, type WeekEventBar } from '@/lib/monthWeekLayout';
import type { EventOccurrence } from '@/types/calendar';

const store = useCalendarStore();
const today = startOfDay(new Date());
const daySheetDate = ref<Date | null>(null);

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
    const next = new Date(store.selectedDate);
    next.setMonth(next.getMonth() + (dx < 0 ? 1 : -1));
    store.selectedDate = next;
  }
}

const gridStart = computed(() => {
  const firstOfMonth = new Date(store.selectedDate.getFullYear(), store.selectedDate.getMonth(), 1);
  return startOfWeek(firstOfMonth, store.settings.weekStart);
});

const cells = computed(() => {
  const list: Date[] = [];
  for (let i = 0; i < 42; i++) {
    list.push(addDays(gridStart.value, i));
  }
  return list;
});

const weeks = computed(() => {
  const out: { weekNum: number; days: Date[] }[] = [];
  for (let w = 0; w < 6; w++) {
    const slice = cells.value.slice(w * 7, w * 7 + 7);
    out.push({ weekNum: getIsoWeekNumber(slice[0]), days: slice });
  }
  return out;
});

const expandedWeeks = computed(() => {
  const activeMonth = store.selectedDate.getMonth();
  const six = weeks.value;
  if (six.length === 6 && six[5].days[0].getMonth() !== activeMonth) {
    return six.slice(0, 5);
  }
  return six;
});

const expandedWeekRows = computed(() =>
  expandedWeeks.value.map((wk) => ({
    weekNum: wk.weekNum,
    days: wk.days,
    layout: layoutWeekEvents(wk.days, monthOccurrences.value, 7),
  }))
);

function getBarStyle(bar: WeekEventBar, weekDays: Date[]): Record<string, string> {
  const appearance = getSpanningEventAppearanceStyle(
    bar.occ.color,
    store.settings.eventFillStyle,
    store.settings.eventCornerStyle,
    store.isLightTheme,
    store.isEventPast(bar.occ),
    bar.continuesBefore,
    bar.continuesAfter
  );
  const outOfMonth =
    !bar.isMultiDay && weekDays[bar.startCol]?.getMonth() !== store.selectedDate.getMonth();
  return {
    ...appearance,
    ...(outOfMonth ? { opacity: '0.55' } : {}),
    gridColumn: `${bar.startCol + 1} / span ${bar.span}`,
    gridRow: `${bar.lane + 1}`,
  };
}

function getOverflowStyle(colIdx: number, rowIndex: number): Record<string, string> {
  return {
    gridColumn: `${colIdx + 1} / span 1`,
    gridRow: `${rowIndex}`,
  };
}

const monthOccurrences = computed(() => {
  const start = gridStart.value;
  const end = addDays(start, 42);
  return store.getOccurrences(start, end);
});

const byDayMap = computed(() => {
  const map = new Map<string, EventOccurrence[]>();
  for (const occ of monthOccurrences.value) {
    const startDay = startOfDay(new Date(occ.startMs));
    const endDay = startOfDay(new Date(Math.max(occ.startMs, occ.endMs - 1)));
    for (let d = new Date(startDay); d.getTime() <= endDay.getTime(); d = addDays(d, 1)) {
      if (d.getTime() < gridStart.value.getTime()) continue;
      if (d.getTime() >= addDays(gridStart.value, 42).getTime()) break;
      const key = toYmd(d);
      const arr = map.get(key) || [];
      arr.push(occ);
      map.set(key, arr);
    }
  }
  return map;
});

const weekdayHeaders = computed(() => {
  const headers: string[] = [];
  for (let i = 0; i < 7; i++) {
    headers.push(formatWeekdayShort(addDays(gridStart.value, i), store.settings.lang));
  }
  return headers;
});

const selectedDayEvents = computed(() => byDayMap.value.get(toYmd(store.selectedDate)) || []);
const sheetEvents = computed(() => (daySheetDate.value ? byDayMap.value.get(toYmd(daySheetDate.value)) || [] : []));

function openDayCell(day: Date) {
  store.selectedDate = day;
  if (store.settings.monthLayout === 'expanded') {
    daySheetDate.value = day;
  }
}

function createEventOnSheetDay() {
  const d = daySheetDate.value;
  daySheetDate.value = null;
  store.openEventEditor(null, d || undefined);
}

function formatDayHeading(d: Date): string {
  const locale = store.settings.lang === 'en' ? 'en-US' : 'da-DK';
  const raw = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
</script>

<template>
  <!-- EXPANDED SUITE-STYLE MONTH VIEW (FULL HEIGHT WITH EVENTS INSIDE CELLS) -->
  <div
    v-if="store.settings.monthLayout === 'expanded'"
    class="h-full flex flex-col max-w-5xl mx-auto p-1 sm:p-2"
    @touchstart.passive="onTouchStart"
    @touchend.passive="onTouchEnd"
  >
    <!-- Full-height Month Grid -->
    <div class="brogaard-glass flex-1 min-h-0 rounded-2xl border flex flex-col overflow-hidden shadow-sm">
      <!-- Weekday Header -->
      <div
        class="grid border-b border-current/15 text-[0.625rem] font-semibold opacity-70 py-1 text-center shrink-0"
        :class="store.settings.showWeekNumbers ? 'grid-cols-[20px_repeat(7,minmax(0,1fr))]' : 'grid-cols-7'"
      >
        <div v-if="store.settings.showWeekNumbers">{{ store.t.views.weekAbbr }}</div>
        <div v-for="h in weekdayHeaders" :key="h" class="truncate px-0.5">{{ h }}</div>
      </div>

      <!-- 5 or 6 Week Rows fitting full viewport so multi-day bars span continuously and up to 7 lanes fit cleanly -->
      <div class="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div
          v-for="wk in expandedWeekRows"
          :key="wk.weekNum + toYmd(wk.days[0])"
          class="flex-1 min-h-[104px] grid border-b last:border-b-0 border-current/10 overflow-hidden"
          :class="store.settings.showWeekNumbers ? 'grid-cols-[20px_minmax(0,1fr)]' : 'grid-cols-1'"
        >
          <div
            v-if="store.settings.showWeekNumbers"
            class="flex items-start justify-center pt-1 text-[0.55rem] opacity-40 font-mono border-r border-current/10"
          >
            {{ wk.weekNum }}
          </div>

          <div class="relative min-w-0 min-h-0 flex flex-col">
            <!-- Clickable day column backdrop & dividers -->
            <div class="absolute inset-0 grid grid-cols-7">
              <div
                v-for="day in wk.days"
                :key="'bg-' + toYmd(day)"
                class="min-w-0 h-full border-r last:border-r-0 border-current/10 cursor-pointer transition"
                :class="isSameDay(day, store.selectedDate) ? 'bg-blue-600/15' : 'hover:bg-white/5'"
                @click="openDayCell(day)"
              />
            </div>

            <!-- Date header numbers + spanning multi-day & single-day bars -->
            <div class="relative z-10 flex-1 min-h-0 flex flex-col pointer-events-none overflow-hidden">
              <div class="grid grid-cols-7 pt-[2px] shrink-0">
                <div
                  v-for="day in wk.days"
                  :key="'hdr-' + toYmd(day)"
                  class="flex justify-center"
                  :class="day.getMonth() !== store.selectedDate.getMonth() ? 'opacity-40' : ''"
                >
                  <span
                    class="w-[1rem] h-[1rem] rounded-full flex items-center justify-center text-[0.6rem] font-semibold leading-none"
                    :class="isSameDay(day, today) ? 'bg-blue-600 text-white' : ''"
                  >
                    {{ day.getDate() }}
                  </span>
                </div>
              </div>

              <div class="grid grid-cols-7 gap-y-[1.5px] pt-[1.5px] pb-[2px] auto-rows-max overflow-hidden">
                <button
                  v-for="bar in wk.layout.bars"
                  :key="bar.key"
                  type="button"
                  class="pointer-events-auto min-w-0 text-left px-1 py-[0.5px] text-[0.58rem] font-semibold leading-[1.15] truncate shadow-2xs"
                  :class="[
                    bar.continuesBefore ? 'ml-0' : 'ml-[2px]',
                    bar.continuesAfter ? 'mr-0' : 'mr-[2px]',
                  ]"
                  :style="getBarStyle(bar, wk.days)"
                  @click.stop="store.selectedOccurrence = bar.occ"
                >
                  {{ bar.occ.title }}
                </button>

                <div
                  v-for="(count, colIdx) in wk.layout.overflowByCol"
                  v-show="count > 0"
                  :key="'ov-' + colIdx"
                  class="text-[0.55rem] font-semibold opacity-75 px-1 leading-none truncate"
                  :style="getOverflowStyle(colIdx, wk.layout.usedLanes + 1)"
                >
                  +{{ count }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Day Sheet Modal when tapping any day cell -->
    <Teleport to="body">
      <div v-if="daySheetDate" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="daySheetDate = null" />

        <div class="relative brogaard-glass border w-full sm:max-w-md max-h-[80dvh] flex flex-col rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3 z-10 safe-bottom">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-base font-bold truncate">{{ formatDayHeading(daySheetDate) }}</h2>
            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                class="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                @click="createEventOnSheetDay()"
              >
                <Plus class="w-3.5 h-3.5" />
                <span>{{ store.t.actions.newEvent }}</span>
              </button>
              <button type="button" class="p-1.5 rounded-xl hover:bg-white/10" @click="daySheetDate = null">
                <X class="w-5 h-5" />
              </button>
            </div>
          </div>

          <div v-if="sheetEvents.length === 0" class="text-sm opacity-65 py-4 text-center">
            {{ store.t.views.noEventsDay }}
          </div>

          <div v-else class="overflow-y-auto space-y-2 pr-0.5">
            <button
              v-for="occ in sheetEvents"
              :key="occ.instanceId"
              type="button"
              class="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition active:scale-[0.99]"
              :style="getEventAppearanceStyle(occ.color, store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, false, store.isEventPast(occ))"
              @click="daySheetDate = null; store.selectedOccurrence = occ"
            >
              <div class="min-w-0">
                <div class="text-sm font-semibold truncate">{{ occ.title }}</div>
                <div v-if="occ.location" class="text-xs opacity-85 truncate">{{ occ.location }}</div>
              </div>
              <span class="text-xs font-medium shrink-0 opacity-90">
                {{ occ.allDay ? store.t.agenda.allDay : formatTimeRange(occ.startMs, occ.endMs, store.settings.lang, store.settings.hour12) }}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>

  <!-- COMPACT MONTH VIEW (DOTS + LIST BELOW) -->
  <div v-else class="max-w-3xl mx-auto p-2.5 pb-20 space-y-2.5">

    <div class="brogaard-glass rounded-2xl border overflow-hidden shadow-sm">
      <div
        class="grid border-b border-current/10 text-[0.65rem] font-semibold opacity-65 py-2 text-center"
        :class="store.settings.showWeekNumbers ? 'grid-cols-[28px_repeat(7,1fr)]' : 'grid-cols-7'"
      >
        <div v-if="store.settings.showWeekNumbers">{{ store.t.views.weekAbbr }}</div>
        <div v-for="h in weekdayHeaders" :key="h">{{ h }}</div>
      </div>

      <div
        v-for="wk in weeks"
        :key="wk.weekNum + toYmd(wk.days[0])"
        class="grid border-b last:border-b-0 border-current/10"
        :class="store.settings.showWeekNumbers ? 'grid-cols-[28px_repeat(7,1fr)]' : 'grid-cols-7'"
      >
        <div
          v-if="store.settings.showWeekNumbers"
          class="flex items-start justify-center pt-2 text-[0.58rem] opacity-40 font-mono border-r border-current/10"
        >
          {{ wk.weekNum }}
        </div>

        <button
          v-for="day in wk.days"
          :key="toYmd(day)"
          type="button"
          class="min-h-14 p-1 flex flex-col items-center gap-1 border-r last:border-r-0 border-current/5 transition text-left"
          :class="[
            day.getMonth() !== store.selectedDate.getMonth() ? 'opacity-35' : '',
            isSameDay(day, store.selectedDate) ? 'bg-blue-600/20' : 'hover:bg-white/5',
          ]"
          @click="store.selectedDate = day"
        >
          <span
            class="w-[1.3rem] h-[1.3rem] rounded-full flex items-center justify-center text-[0.7rem] font-semibold leading-none"
            :class="isSameDay(day, today) ? 'bg-blue-600 text-white' : ''"
          >
            {{ day.getDate() }}
          </span>

          <div class="flex flex-wrap justify-center gap-0.5 max-w-full">
            <span
              v-for="occ in (byDayMap.get(toYmd(day)) || []).slice(0, 4)"
              :key="occ.instanceId"
              class="w-1.5 h-1.5 rounded-full"
              :style="{ backgroundColor: occ.color, opacity: store.isEventPast(occ) ? 0.4 : 1 }"
            />
          </div>
        </button>
      </div>
    </div>

    <div class="brogaard-glass rounded-2xl border p-3.5 space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold uppercase tracking-wider opacity-65">
          {{ formatDayHeading(store.selectedDate) }}
        </span>
        <button
          type="button"
          class="text-xs text-blue-400 font-semibold hover:underline"
          @click="store.openEventEditor(null, store.selectedDate)"
        >
          + {{ store.t.actions.newEvent }}
        </button>
      </div>

      <div v-if="selectedDayEvents.length === 0" class="text-sm opacity-60 py-2">
        {{ store.t.views.noEventsDay }}
      </div>

      <button
        v-for="occ in selectedDayEvents"
        :key="occ.instanceId"
        type="button"
        class="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition active:scale-[0.99]"
        :style="getEventAppearanceStyle(occ.color, store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, false, store.isEventPast(occ))"
        @click="store.selectedOccurrence = occ"
      >
        <div class="min-w-0">
          <div class="text-sm font-semibold truncate">{{ occ.title }}</div>
          <div v-if="occ.location" class="text-xs opacity-85 truncate">{{ occ.location }}</div>
        </div>
        <span class="text-xs font-medium shrink-0 opacity-90">
          {{ occ.allDay ? store.t.agenda.allDay : formatTimeRange(occ.startMs, occ.endMs, store.settings.lang, store.settings.hour12) }}
        </span>
      </button>
    </div>
  </div>
</template>
