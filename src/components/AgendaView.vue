<script setup lang="ts">
import { computed } from 'vue';
import { useCalendarStore } from '@/stores/calendarStore';
import {
  addDays,
  formatMonthShort,
  formatTimeRange,
  formatWeekdayShort,
  startOfDay,
  startOfWeek,
  toYmd,
} from '@/lib/dateUtils';
import { getEventAppearanceStyle } from '@/lib/eventAppearance';
import type { EventOccurrence } from '@/types/calendar';

const store = useCalendarStore();

const todayStart = computed(() => startOfDay(new Date()));

const upcomingOccurrences = computed(() => {
  const start = todayStart.value;
  const end = addDays(start, 90);
  return store.getOccurrences(start, end);
});

const todayEvents = computed(() => {
  const s = todayStart.value.getTime();
  const e = addDays(todayStart.value, 1).getTime();
  return upcomingOccurrences.value.filter((occ) => occ.startMs < e && occ.endMs > s);
});

interface DayGroup {
  day: Date;
  ymd: string;
  weekday: string;
  dayNum: number;
  items: EventOccurrence[];
}

interface WeekGroup {
  weekKey: string;
  label: string;
  days: DayGroup[];
}

const weekGroups = computed<WeekGroup[]>(() => {
  const tomorrow = addDays(todayStart.value, 1);
  const weekMap = new Map<string, { start: Date; days: Map<string, DayGroup> }>();

  for (const occ of upcomingOccurrences.value) {
    const startDate = startOfDay(new Date(Math.max(occ.startMs, tomorrow.getTime())));
    const endDate = startOfDay(new Date(Math.max(occ.startMs, occ.endMs - 1)));

    for (let cursor = new Date(startDate); cursor.getTime() <= endDate.getTime(); cursor = addDays(cursor, 1)) {
      if (cursor.getTime() < tomorrow.getTime()) continue;
      if (cursor.getTime() >= addDays(todayStart.value, 90).getTime()) break;

      const wkStart = startOfWeek(cursor, store.settings.weekStart);
      const wkKey = toYmd(wkStart);
      let wk = weekMap.get(wkKey);
      if (!wk) {
        wk = { start: wkStart, days: new Map() };
        weekMap.set(wkKey, wk);
      }

      const ymd = toYmd(cursor);
      let dayGroup = wk.days.get(ymd);
      if (!dayGroup) {
        dayGroup = {
          day: new Date(cursor),
          ymd,
          weekday: formatWeekdayShort(cursor, store.settings.lang),
          dayNum: cursor.getDate(),
          items: [],
        };
        wk.days.set(ymd, dayGroup);
      }
      dayGroup.items.push(occ);
    }
  }

  const out: WeekGroup[] = [];
  for (const [weekKey, wk] of weekMap) {
    const wkEnd = addDays(wk.start, 6);
    const sameMonth = wk.start.getMonth() === wkEnd.getMonth();
    const label = sameMonth
      ? `${wk.start.getDate()}.–${wkEnd.getDate()}. ${formatMonthShort(wkEnd, store.settings.lang)}`
      : `${wk.start.getDate()}. ${formatMonthShort(wk.start, store.settings.lang)}–${wkEnd.getDate()}. ${formatMonthShort(wkEnd, store.settings.lang)}`;

    const days = Array.from(wk.days.values()).sort((a, b) => a.day.getTime() - b.day.getTime());
    out.push({ weekKey, label, days });
  }
  out.sort((a, b) => a.weekKey.localeCompare(b.weekKey));
  return out;
});

function formatMetaLine(occ: EventOccurrence): string {
  const parts: string[] = [];
  if (!occ.allDay) {
    parts.push(formatTimeRange(occ.startMs, occ.endMs, store.settings.lang, store.settings.hour12));
  }
  if (occ.location) {
    parts.push(occ.location);
  }
  return parts.join(' · ');
}
</script>

<template>
  <div class="max-w-2xl mx-auto p-3 sm:p-4 pb-24 space-y-4">
    <!-- Today section matching the Schedule design -->
    <div class="brogaard-glass rounded-2xl border p-3.5 shadow-sm">
      <div class="flex items-start gap-3">
        <div class="w-11 shrink-0 flex flex-col items-center">
          <div class="w-10 h-10 rounded-full bg-blue-500/20 border border-blue-400/50 text-blue-300 flex flex-col items-center justify-center leading-none">
            <span class="text-[10px] font-bold uppercase">
              {{ formatWeekdayShort(todayStart, store.settings.lang).slice(0, 1) }}
            </span>
            <span class="text-sm font-extrabold">{{ todayStart.getDate() }}</span>
          </div>
        </div>

        <div class="flex-1 min-w-0 space-y-2 pt-1">
          <div v-if="todayEvents.length === 0" class="text-sm opacity-65 py-1">
            {{ store.t.agenda.noEventsToday }}
          </div>
          <button
            v-for="occ in todayEvents"
            :key="occ.instanceId"
            type="button"
            class="w-full text-left px-3.5 py-2 transition active:scale-[0.99] shadow-xs"
            :style="getEventAppearanceStyle(occ.color, store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, false, store.isEventPast(occ))"
            @click="store.selectedOccurrence = occ"
          >
            <div class="text-sm font-semibold truncate">{{ occ.title }}</div>
            <div v-if="formatMetaLine(occ)" class="text-xs opacity-90 truncate">
              {{ formatMetaLine(occ) }}
            </div>
          </button>
        </div>
      </div>
    </div>

    <!-- Upcoming weeks & days -->
    <div v-if="weekGroups.length === 0" class="text-center text-sm opacity-60 py-10">
      {{ store.t.agenda.noUpcoming }}
    </div>

    <div v-for="wk in weekGroups" :key="wk.weekKey" class="space-y-2.5">
      <div class="flex items-center gap-3 px-1">
        <div class="w-11 shrink-0" />
        <div class="text-xs font-semibold opacity-65 tracking-wide">{{ wk.label }}</div>
      </div>

      <div v-for="day in wk.days" :key="day.ymd" class="flex items-start gap-3 px-1">
        <div class="w-11 shrink-0 flex flex-col items-center pt-1 leading-tight">
          <span class="text-[11px] opacity-65">{{ day.weekday }}</span>
          <span class="text-base font-bold">{{ day.dayNum }}</span>
        </div>

        <div class="flex-1 min-w-0 space-y-1.5">
          <button
            v-for="occ in day.items"
            :key="`${day.ymd}:${occ.instanceId}`"
            type="button"
            class="w-full text-left px-3.5 py-2.5 transition active:scale-[0.99] shadow-xs"
            :style="getEventAppearanceStyle(occ.color, store.settings.eventFillStyle, store.settings.eventCornerStyle, store.isLightTheme, false, store.isEventPast(occ))"
            @click="store.selectedOccurrence = occ"
          >
            <div class="text-sm font-semibold truncate">{{ occ.title }}</div>
            <div v-if="formatMetaLine(occ)" class="text-xs opacity-90 truncate mt-0.5">
              {{ formatMetaLine(occ) }}
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
