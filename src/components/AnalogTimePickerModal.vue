<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  clockPointerToHour,
  clockPointerToMinute,
  formatClockTime,
  parseClockTime,
} from '@/lib/analogClockUtils';
import { useCalendarStore } from '@/stores/calendarStore';

const props = defineProps<{
  open: boolean;
  modelValue: string;
  title: string;
  hour12: boolean;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [value: string];
}>();

const store = useCalendarStore();

const DIAL_SIZE = 248;
const CENTER = 124;
const OUTER_R = 94;
const INNER_R = 59;

const mode = ref<'hours' | 'minutes'>('hours');
const selectedHour = ref(9);
const selectedMinute = ref(0);
const dialRef = ref<HTMLDivElement | null>(null);
const dragging = ref(false);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    const parsed = parseClockTime(props.modelValue);
    selectedHour.value = parsed.hour;
    selectedMinute.value = parsed.minute;
    mode.value = 'hours';
    dragging.value = false;
  },
  { immediate: true }
);

const isPm = computed(() => selectedHour.value >= 12);

const displayHourText = computed(() => {
  if (props.hour12) {
    const h12 = selectedHour.value % 12 || 12;
    return String(h12).padStart(2, '0');
  }
  return String(selectedHour.value).padStart(2, '0');
});

const displayMinuteText = computed(() => String(selectedMinute.value).padStart(2, '0'));

const outerHours = computed(() =>
  [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((val, idx) => {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    const actualHour = props.hour12
      ? (isPm.value ? 12 : 0) + (val === 12 ? 0 : val)
      : val;
    return {
      val,
      actualHour,
      label: String(val),
      x: CENTER + OUTER_R * Math.sin(rad),
      y: CENTER - OUTER_R * Math.cos(rad),
    };
  })
);

const innerHours = computed(() =>
  [0, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((val, idx) => {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    return {
      val,
      label: val === 0 ? '00' : String(val),
      x: CENTER + INNER_R * Math.sin(rad),
      y: CENTER - INNER_R * Math.cos(rad),
    };
  })
);

const minuteMarks = computed(() =>
  [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((val, idx) => {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    return {
      val,
      label: String(val).padStart(2, '0'),
      x: CENTER + OUTER_R * Math.sin(rad),
      y: CENTER - OUTER_R * Math.cos(rad),
    };
  })
);

const handGeometry = computed(() => {
  const isHours = mode.value === 'hours';
  const deg = isHours ? (selectedHour.value % 12) * 30 : selectedMinute.value * 6;
  const isInner = isHours && !props.hour12 && (selectedHour.value === 0 || selectedHour.value > 12);
  const r = isInner ? INNER_R : OUTER_R;
  const rad = (deg * Math.PI) / 180;
  return {
    tipX: CENTER + r * Math.sin(rad),
    tipY: CENTER - r * Math.cos(rad),
    tipRadius: isInner ? 14 : 16,
  };
});

function setAmPm(pm: boolean) {
  if (pm && selectedHour.value < 12) {
    selectedHour.value += 12;
  } else if (!pm && selectedHour.value >= 12) {
    selectedHour.value -= 12;
  }
}

function updateFromPointer(e: PointerEvent) {
  const el = dialRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);

  if (mode.value === 'hours') {
    selectedHour.value = clockPointerToHour(dx, dy, rect.width / 2, props.hour12, isPm.value);
  } else {
    selectedMinute.value = clockPointerToMinute(dx, dy);
  }
}

function onPointerDown(e: PointerEvent) {
  const el = dialRef.value;
  if (!el) return;
  dragging.value = true;
  if (typeof el.setPointerCapture === 'function') {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }
  }
  updateFromPointer(e);
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return;
  updateFromPointer(e);
}

function onPointerUp(e: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  updateFromPointer(e);
  if (mode.value === 'hours') {
    mode.value = 'minutes';
  }
}

function confirmSelection() {
  emit('confirm', formatClockTime(selectedHour.value, selectedMinute.value));
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div class="fixed inset-0 bg-black/65 backdrop-blur-xs" @click="emit('close')" />

      <div class="relative brogaard-glass border w-full max-w-[320px] rounded-3xl p-5 shadow-2xl space-y-4 z-10">
        <div class="text-xs font-bold uppercase tracking-wider opacity-70">
          {{ title }}
        </div>

        <!-- Digital HH : MM Readout + AM/PM toggle -->
        <div class="flex items-center justify-center gap-2">
          <button
            type="button"
            class="px-3.5 py-2 rounded-2xl text-3xl font-bold tabular-nums transition border"
            :class="mode === 'hours'
              ? 'bg-blue-600/30 border-blue-500 text-blue-300'
              : 'bg-white/10 border-white/15 opacity-75 hover:opacity-100'"
            :aria-label="store.t.editor.hours"
            @click="mode = 'hours'"
          >
            {{ displayHourText }}
          </button>

          <span class="text-2xl font-bold opacity-60 pb-0.5">:</span>

          <button
            type="button"
            class="px-3.5 py-2 rounded-2xl text-3xl font-bold tabular-nums transition border"
            :class="mode === 'minutes'
              ? 'bg-blue-600/30 border-blue-500 text-blue-300'
              : 'bg-white/10 border-white/15 opacity-75 hover:opacity-100'"
            :aria-label="store.t.editor.minutes"
            @click="mode = 'minutes'"
          >
            {{ displayMinuteText }}
          </button>

          <div v-if="hour12" class="flex flex-col gap-1 ml-1">
            <button
              type="button"
              class="px-2 py-1 rounded-lg text-[11px] font-bold border transition"
              :class="!isPm ? 'bg-blue-600 text-white border-blue-500' : 'border-white/15 opacity-65'"
              @click="setAmPm(false)"
            >
              AM
            </button>
            <button
              type="button"
              class="px-2 py-1 rounded-lg text-[11px] font-bold border transition"
              :class="isPm ? 'bg-blue-600 text-white border-blue-500' : 'border-white/15 opacity-65'"
              @click="setAmPm(true)"
            >
              PM
            </button>
          </div>
        </div>

        <!-- Analog Clock Face -->
        <div class="flex justify-center">
          <div
            ref="dialRef"
            class="relative rounded-full bg-black/25 border border-white/10 touch-none select-none cursor-pointer"
            :style="{ width: `${DIAL_SIZE}px`, height: `${DIAL_SIZE}px` }"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="dragging = false"
          >
            <svg
              class="absolute inset-0 pointer-events-none"
              :width="DIAL_SIZE"
              :height="DIAL_SIZE"
              :viewBox="`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`"
            >
              <line
                :x1="CENTER"
                :y1="CENTER"
                :x2="handGeometry.tipX"
                :y2="handGeometry.tipY"
                stroke="#2563eb"
                stroke-width="2.5"
                stroke-linecap="round"
              />
              <circle
                :cx="handGeometry.tipX"
                :cy="handGeometry.tipY"
                :r="handGeometry.tipRadius"
                fill="#2563eb"
              />
              <circle :cx="CENTER" :cy="CENTER" r="4" fill="#2563eb" />
            </svg>

            <template v-if="mode === 'hours'">
              <span
                v-for="item in outerHours"
                :key="'oh-' + item.val"
                class="absolute pointer-events-none text-sm font-semibold tabular-nums -translate-x-1/2 -translate-y-1/2"
                :class="selectedHour === item.actualHour ? 'text-white font-bold' : 'opacity-90'"
                :style="{ left: `${item.x}px`, top: `${item.y}px` }"
              >
                {{ item.label }}
              </span>

              <template v-if="!hour12">
                <span
                  v-for="item in innerHours"
                  :key="'ih-' + item.val"
                  class="absolute pointer-events-none text-xs font-medium tabular-nums -translate-x-1/2 -translate-y-1/2"
                  :class="selectedHour === item.val ? 'text-white font-bold' : 'opacity-65'"
                  :style="{ left: `${item.x}px`, top: `${item.y}px` }"
                >
                  {{ item.label }}
                </span>
              </template>
            </template>

            <template v-else>
              <span
                v-for="item in minuteMarks"
                :key="'mm-' + item.val"
                class="absolute pointer-events-none text-sm font-semibold tabular-nums -translate-x-1/2 -translate-y-1/2"
                :class="selectedMinute === item.val ? 'text-white font-bold' : 'opacity-90'"
                :style="{ left: `${item.x}px`, top: `${item.y}px` }"
              >
                {{ item.label }}
              </span>
            </template>
          </div>
        </div>

        <div class="flex items-center justify-between pt-1 text-xs">
          <div class="flex gap-1.5 opacity-70">
            <button
              type="button"
              class="px-2 py-1 rounded-lg hover:bg-white/10"
              :class="mode === 'hours' ? 'underline font-semibold text-blue-400' : ''"
              @click="mode = 'hours'"
            >
              {{ store.t.editor.hours }}
            </button>
            <button
              type="button"
              class="px-2 py-1 rounded-lg hover:bg-white/10"
              :class="mode === 'minutes' ? 'underline font-semibold text-blue-400' : ''"
              @click="mode = 'minutes'"
            >
              {{ store.t.editor.minutes }}
            </button>
          </div>

          <div class="flex gap-2">
            <button
              type="button"
              class="px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 hover:bg-white/10"
              @click="emit('close')"
            >
              {{ store.t.actions.cancel }}
            </button>
            <button
              type="button"
              class="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500"
              @click="confirmSelection"
            >
              {{ store.t.actions.ok }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
