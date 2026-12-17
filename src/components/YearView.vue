<script setup lang="ts">
import { computed } from 'vue';
import { useCalendarStore } from '@/stores/calendarStore';
import { addDays, isSameDay, startOfDay, toYmd } from '@/lib/dateUtils';

const store = useCalendarStore();
const year = computed(() => store.selectedDate.getFullYear());
const today = startOfDay(new Date());

const busyDays = computed(() => {
  const start = new Date(year.value, 0, 1);
  const end = new Date(year.value + 1, 0, 1);
  const set = new Set<string>();
  for (const occ of store.getOccurrences(start, end)) {
    const s = startOfDay(new Date(occ.startMs));
    const e = startOfDay(new Date(Math.max(occ.startMs, occ.endMs - 1)));
    for (let d = new Date(s); d.getTime() <= e.getTime(); d = addDays(d, 1)) {
      set.add(toYmd(d));
    }
  }
  return set;
});

const months = computed(() => {
  const out = [];
  for (let m = 0; m < 12; m++) {
    const first = new Date(year.value, m, 1);
    const label = new Intl.DateTimeFormat(store.settings.lang === 'en' ? 'en-US' : 'da-DK', {
      month: 'long',
    }).format(first);
    const daysInMonth = new Date(year.value, m + 1, 0).getDate();
    const offset = (first.getDay() - store.settings.weekStart + 7) % 7;
    const days: (Date | null)[] = Array.from({ length: offset }, () => null);
    for (let d = 1; d <= daysInMonth; d++) days.push(new Date(year.value, m, d));
    out.push({
      month: m,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      days,
    });
  }
  return out;
});

function openMonth(monthIdx: number) {
  store.selectedDate = new Date(year.value, monthIdx, 1);
  store.setView('month');
}
</script>

<template>
  <div class="max-w-4xl mx-auto p-3 pb-24 grid grid-cols-2 sm:grid-cols-3 gap-3">
    <button
      v-for="m in months"
      :key="m.month"
      type="button"
      class="brogaard-glass rounded-2xl border p-3 text-left hover:border-blue-500/50 transition"
      @click="openMonth(m.month)"
    >
      <div class="text-xs font-bold mb-2 text-blue-400">{{ m.label }}</div>
      <div class="grid grid-cols-7 gap-y-1 text-center text-[10px]">
        <template v-for="(d, idx) in m.days" :key="idx">
          <div v-if="!d" />
          <div
            v-else
            class="relative flex items-center justify-center h-5"
            :class="isSameDay(d, today) ? 'bg-blue-600 text-white rounded-full font-bold' : ''"
          >
            <span>{{ d.getDate() }}</span>
            <span
              v-if="busyDays.has(toYmd(d)) && !isSameDay(d, today)"
              class="absolute bottom-0 w-1 h-1 rounded-full bg-blue-400"
            />
          </div>
        </template>
      </div>
    </button>
  </div>
</template>
