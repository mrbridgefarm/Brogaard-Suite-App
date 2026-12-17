<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Clock, Plus, Users, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import { dedupeAttendees, parseAttendeeInput, resolveOrganizerForSave } from '@/lib/attendeeUtils';
import { addDays, formatTime, toLocalDateTimeInput, toYmd } from '@/lib/dateUtils';
import {
  DEFAULT_EVENT_DURATION_MS,
  computeAllDaySpanDays,
  computeAutoEndAllDay,
  computeAutoEndDateTime,
  normalizeEventRange,
} from '@/lib/eventFormUtils';
import { parseClockTime } from '@/lib/analogClockUtils';
import {
  buildDetailedRruleString,
  parseRruleDetails,
  type RepeatFreq,
  type WeekdayCode,
} from '@/lib/rruleUtils';
import type { EventAttendee, EventOrganizer, RecurringEditScope } from '@/types/calendar';
import AnalogTimePickerModal from './AnalogTimePickerModal.vue';

const store = useCalendarStore();

const title = ref('');
const allDay = ref(false);
const startStr = ref('');
const endStr = ref('');
const calendarId = ref('');
const location = ref('');
const description = ref('');
const repeatFreq = ref<RepeatFreq>('');
const repeatInterval = ref(1);
const repeatByDay = ref<WeekdayCode[]>([]);
const repeatUntil = ref('');
const repeatExtraParts = ref<string[]>([]);
const reminderMinutes = ref<number | null>(null);
const attendees = ref<EventAttendee[]>([]);
const organizer = ref<EventOrganizer | null>(null);
const attendeeInput = ref('');
const attendeeError = ref('');
const saving = ref(false);
const durationMs = ref(DEFAULT_EVENT_DURATION_MS);
const allDaySpanDays = ref(0);
const clockTarget = ref<'start' | 'end' | null>(null);
let suppressTimeSync = false;

const writableCalendars = computed(() =>
  store.calendars.filter((c) => !c.readOnly && c.supportsEvents)
);

const editorMode = computed<'create' | 'edit' | 'duplicate'>(
  () => store.eventEditorState.mode ?? (store.eventEditorState.event ? 'edit' : 'create')
);

const editScope = computed<RecurringEditScope>(
  () => store.eventEditorState.editScope ?? 'all'
);

const targetOccurrence = computed(
  () => store.eventEditorState.targetOccurrence ?? null
);

const isSingleOccurrenceEdit = computed(
  () => editorMode.value === 'edit' && editScope.value === 'single' && Boolean(targetOccurrence.value)
);

const isFutureOccurrenceEdit = computed(
  () => editorMode.value === 'edit' && editScope.value === 'future' && Boolean(targetOccurrence.value)
);

function addAttendeeFromInput(): boolean {
  const raw = attendeeInput.value.trim();
  if (!raw) {
    attendeeError.value = '';
    return true;
  }
  const parsed = parseAttendeeInput(raw);
  if (!parsed) {
    attendeeError.value = store.t.editor.invalidEmail;
    return false;
  }
  attendees.value = dedupeAttendees([...attendees.value, parsed]);
  attendeeInput.value = '';
  attendeeError.value = '';
  return true;
}

function removeAttendee(email: string) {
  attendees.value = attendees.value.filter((a) => a.email !== email);
}

const orderedWeekdays = computed<{ code: WeekdayCode; label: string }[]>(() => {
  const isEn = store.settings.lang === 'en';
  const monFirst: { code: WeekdayCode; label: string }[] = [
    { code: 'MO', label: isEn ? 'Mon' : 'Man' },
    { code: 'TU', label: isEn ? 'Tue' : 'Tir' },
    { code: 'WE', label: isEn ? 'Wed' : 'Ons' },
    { code: 'TH', label: isEn ? 'Thu' : 'Tor' },
    { code: 'FR', label: isEn ? 'Fri' : 'Fre' },
    { code: 'SA', label: isEn ? 'Sat' : 'Lør' },
    { code: 'SU', label: isEn ? 'Sun' : 'Søn' },
  ];
  if (store.settings.weekStart === 0) {
    return [monFirst[6], ...monFirst.slice(0, 6)];
  }
  return monFirst;
});

const repeatIntervalUnitLabel = computed(() => {
  const plural = repeatInterval.value !== 1;
  switch (repeatFreq.value) {
    case 'DAILY':
      return plural ? store.t.editor.unitDays : store.t.editor.unitDay;
    case 'WEEKLY':
      return plural ? store.t.editor.unitWeeks : store.t.editor.unitWeek;
    case 'MONTHLY':
      return plural ? store.t.editor.unitMonths : store.t.editor.unitMonth;
    case 'YEARLY':
      return plural ? store.t.editor.unitYears : store.t.editor.unitYear;
    default:
      return '';
  }
});

function toggleRepeatWeekday(code: WeekdayCode) {
  if (repeatByDay.value.includes(code)) {
    repeatByDay.value = repeatByDay.value.filter((c) => c !== code);
  } else {
    repeatByDay.value = [...repeatByDay.value, code];
  }
}

watch(repeatFreq, (nextFreq) => {
  if (nextFreq !== 'WEEKLY') {
    repeatByDay.value = [];
  }
});

const modalTitle = computed(() => {
  if (editorMode.value === 'duplicate') return store.t.editor.duplicateEvent;
  if (editorMode.value === 'edit' && store.eventEditorState.event) return store.t.editor.editEvent;
  return store.t.editor.newEvent;
});

const STANDARD_REMINDERS = new Set<number>([0, 10, 15, 30, 60, 1440]);
const extraReminderOption = computed<number | null>(() => {
  const val = reminderMinutes.value;
  if (val === null || val === undefined || STANDARD_REMINDERS.has(val)) return null;
  return val;
});

const startDatePart = computed({
  get: () => startStr.value.slice(0, 10),
  set: (ymd: string) => {
    if (!ymd) return;
    startStr.value = allDay.value ? ymd : `${ymd}T${startStr.value.slice(11, 16) || '09:00'}`;
  },
});

const startTimePart = computed({
  get: () => startStr.value.slice(11, 16) || '09:00',
  set: (hhmm: string) => {
    if (!hhmm || allDay.value) return;
    startStr.value = `${startStr.value.slice(0, 10)}T${hhmm}`;
  },
});

const endDatePart = computed({
  get: () => endStr.value.slice(0, 10),
  set: (ymd: string) => {
    if (!ymd) return;
    endStr.value = allDay.value ? ymd : `${ymd}T${endStr.value.slice(11, 16) || '10:00'}`;
  },
});

const endTimePart = computed({
  get: () => endStr.value.slice(11, 16) || '10:00',
  set: (hhmm: string) => {
    if (!hhmm || allDay.value) return;
    endStr.value = `${endStr.value.slice(0, 10)}T${hhmm}`;
  },
});

function formatTimeButtonLabel(hhmm: string): string {
  const { hour, minute } = parseClockTime(hhmm);
  const sample = new Date(2026, 0, 1, hour, minute, 0, 0).getTime();
  return formatTime(sample, store.settings.lang, store.settings.hour12);
}

const clockInitialValue = computed(() =>
  clockTarget.value === 'end' ? endTimePart.value : startTimePart.value
);

const clockModalTitle = computed(() =>
  clockTarget.value === 'end' ? store.t.editor.ends : store.t.editor.starts
);

function onClockConfirm(hhmm: string) {
  if (clockTarget.value === 'start') {
    startTimePart.value = hhmm;
  } else if (clockTarget.value === 'end') {
    endTimePart.value = hhmm;
  }
  clockTarget.value = null;
}

watch(
  () => store.eventEditorState.open,
  (isOpen) => {
    if (!isOpen) {
      clockTarget.value = null;
      return;
    }
    suppressTimeSync = true;
    attendeeInput.value = '';
    attendeeError.value = '';
    try {
      const ev = store.eventEditorState.event;
      const occ =
        editorMode.value === 'edit' && editScope.value !== 'all' ? targetOccurrence.value : null;

      if (ev) {
        const sourceTitle = occ ? occ.title : ev.title;
        const sourceAllDay = occ ? occ.allDay : ev.allDay;
        const sourceStart = occ ? occ.startIso : ev.start;
        const sourceEnd = occ ? occ.endIso : ev.end;
        const sourceLocation = occ ? occ.location : ev.location;
        const sourceDescription = occ ? occ.description : ev.description;
        const sourceReminder = occ ? occ.reminderMinutes : ev.reminderMinutes;
        const sourceOrganizer = occ ? (occ.organizer ?? ev.organizer ?? null) : (ev.organizer ?? null);
        const sourceAttendees = occ ? (occ.attendees ?? ev.attendees ?? []) : (ev.attendees ?? []);

        title.value = sourceTitle;
        allDay.value = sourceAllDay;
        if (sourceAllDay) {
          const startBase = sourceStart.slice(0, 10);
          const startDate = new Date(`${startBase}T00:00:00`);
          const endDate = new Date(`${sourceEnd.slice(0, 10)}T00:00:00`);
          const inclusiveEnd = addDays(endDate, -1);
          const validEnd =
            inclusiveEnd.getTime() >= startDate.getTime() ? toYmd(inclusiveEnd) : startBase;
          startStr.value = startBase;
          endStr.value = validEnd;
          allDaySpanDays.value = computeAllDaySpanDays(startBase, validEnd) ?? 0;
          durationMs.value = DEFAULT_EVENT_DURATION_MS;
        } else {
          const startDate = new Date(sourceStart);
          const endDate = new Date(sourceEnd);
          const diff = endDate.getTime() - startDate.getTime();
          durationMs.value = diff > 0 ? diff : DEFAULT_EVENT_DURATION_MS;
          allDaySpanDays.value = 0;
          startStr.value = toLocalDateTimeInput(startDate);
          endStr.value = toLocalDateTimeInput(
            diff > 0 ? endDate : new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS)
          );
        }
        calendarId.value = writableCalendars.value.some((c) => c.id === ev.calendarId)
          ? ev.calendarId
          : store.getDefaultCalendarId('event');
        location.value = sourceLocation || '';
        description.value = sourceDescription || '';

        if (isSingleOccurrenceEdit.value) {
          repeatFreq.value = '';
          repeatInterval.value = 1;
          repeatByDay.value = [];
          repeatUntil.value = '';
          repeatExtraParts.value = [];
        } else {
          const parsedRule = parseRruleDetails(ev.rrule);
          repeatFreq.value = parsedRule.freq;
          repeatInterval.value = parsedRule.interval;
          repeatByDay.value = parsedRule.byDay;
          repeatUntil.value = parsedRule.untilYmd;
          repeatExtraParts.value = parsedRule.extraParts;
        }

        reminderMinutes.value = sourceReminder ?? null;
        if (editorMode.value === 'duplicate') {
          organizer.value = null;
          attendees.value = sourceAttendees.map((a) => ({ ...a, status: 'NEEDS-ACTION' as const }));
        } else {
          organizer.value = sourceOrganizer;
          attendees.value = sourceAttendees.map((a) => ({ ...a }));
        }
      } else {
        const base = store.eventEditorState.initialDate
          ? new Date(store.eventEditorState.initialDate)
          : new Date();
        if (base.getHours() === 0 && base.getMinutes() === 0) {
          base.setHours(9, 0, 0, 0);
        }
        durationMs.value = DEFAULT_EVENT_DURATION_MS;
        allDaySpanDays.value = 0;
        const end = new Date(base.getTime() + DEFAULT_EVENT_DURATION_MS);
        title.value = '';
        allDay.value = false;
        startStr.value = toLocalDateTimeInput(base);
        endStr.value = toLocalDateTimeInput(end);
        calendarId.value = store.getDefaultCalendarId('event');
        location.value = '';
        description.value = '';
        repeatFreq.value = '';
        repeatInterval.value = 1;
        repeatByDay.value = [];
        repeatUntil.value = '';
        repeatExtraParts.value = [];
        organizer.value = null;
        attendees.value = [];
        // New events strictly default to no reminder ("Ingen påmindelse")
        reminderMinutes.value = null;
      }
    } finally {
      suppressTimeSync = false;
    }
  }
);

watch(
  allDay,
  (isAllDay, prev) => {
    if (suppressTimeSync || isAllDay === prev || !startStr.value) return;
    suppressTimeSync = true;
    try {
      if (isAllDay) {
        const nextStart = startStr.value.slice(0, 10);
        const rawEnd = (endStr.value || nextStart).slice(0, 10);
        const nextEnd = rawEnd >= nextStart ? rawEnd : nextStart;
        startStr.value = nextStart;
        endStr.value = nextEnd;
        allDaySpanDays.value = computeAllDaySpanDays(nextStart, nextEnd) ?? 0;
      } else {
        durationMs.value = DEFAULT_EVENT_DURATION_MS;
        const baseDay = startStr.value.slice(0, 10);
        const endDay = (endStr.value || baseDay).slice(0, 10);
        startStr.value = `${baseDay}T09:00`;
        endStr.value = `${endDay >= baseDay ? endDay : baseDay}T10:00`;
      }
    } finally {
      suppressTimeSync = false;
    }
  },
  { flush: 'sync' }
);

watch(
  startStr,
  (nextStart) => {
    if (suppressTimeSync || !nextStart) return;
    suppressTimeSync = true;
    try {
      if (allDay.value) {
        const autoEnd = computeAutoEndAllDay(nextStart, allDaySpanDays.value);
        if (autoEnd) endStr.value = autoEnd;
      } else {
        const autoEnd = computeAutoEndDateTime(nextStart, durationMs.value);
        if (autoEnd) endStr.value = autoEnd;
      }
    } finally {
      suppressTimeSync = false;
    }
  },
  { flush: 'sync' }
);

watch(
  endStr,
  (nextEnd) => {
    if (suppressTimeSync || !nextEnd || !startStr.value) return;
    if (allDay.value) {
      const span = computeAllDaySpanDays(startStr.value, nextEnd);
      if (span !== null) allDaySpanDays.value = span;
    } else {
      const startMs = new Date(startStr.value).getTime();
      const endMs = new Date(nextEnd).getTime();
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
        durationMs.value = endMs - startMs;
      }
    }
  },
  { flush: 'sync' }
);

async function submit() {
  if (!title.value.trim() || saving.value) return;
  if (attendeeInput.value.trim() && !addAttendeeFromInput()) return;

  saving.value = true;
  try {
    const { start: startVal, end: endVal } = normalizeEventRange(
      allDay.value,
      startStr.value,
      endStr.value,
      DEFAULT_EVENT_DURATION_MS
    );

    const isEdit = editorMode.value === 'edit' && Boolean(store.eventEditorState.event);
    const serializedRrule = isSingleOccurrenceEdit.value
      ? null
      : buildDetailedRruleString({
          freq: repeatFreq.value,
          interval: repeatInterval.value,
          byDay: repeatByDay.value,
          untilYmd: repeatUntil.value,
          allDay: allDay.value,
          extraParts: repeatExtraParts.value,
        });

    const selectedCal = store.calendars.find((c) => c.id === calendarId.value);
    const owningAccount = selectedCal?.accountId
      ? store.accounts.find((a) => a.id === selectedCal.accountId)
      : store.accounts[0];
    const finalAttendees = attendees.value.length ? dedupeAttendees(attendees.value) : undefined;
    const resolvedOrganizer = resolveOrganizerForSave(
      organizer.value,
      finalAttendees || [],
      owningAccount
    );

    if (isEdit && editScope.value !== 'all' && targetOccurrence.value && store.eventEditorState.event) {
      await store.saveRecurringEventEdit(
        store.eventEditorState.event,
        targetOccurrence.value,
        editScope.value,
        {
          calendarId: calendarId.value,
          title: title.value,
          allDay: allDay.value,
          start: startVal,
          end: endVal,
          location: location.value,
          description: description.value,
          rrule: serializedRrule,
          reminderMinutes: reminderMinutes.value,
          organizer: resolvedOrganizer,
          attendees: finalAttendees,
        }
      );
    } else {
      await store.saveEvent({
        id: isEdit ? store.eventEditorState.event?.id : undefined,
        uid: isEdit ? store.eventEditorState.event?.uid : undefined,
        calendarId: calendarId.value,
        title: title.value,
        allDay: allDay.value,
        start: startVal,
        end: endVal,
        location: location.value,
        description: description.value,
        rrule: serializedRrule,
        exdates: isEdit && serializedRrule ? store.eventEditorState.event?.exdates : undefined,
        recurrenceOverrides:
          isEdit && serializedRrule ? store.eventEditorState.event?.recurrenceOverrides : undefined,
        reminderMinutes: reminderMinutes.value,
        organizer: resolvedOrganizer,
        attendees: finalAttendees,
      });
    }
    store.closeEventEditor();
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.eventEditorState.open" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.closeEventEditor()" />

      <form
        class="relative brogaard-glass border w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 z-10 safe-bottom"
        @submit.prevent="submit"
      >
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-bold">
            {{ modalTitle }}
          </h2>
          <button type="button" class="p-1.5 rounded-xl hover:bg-white/10" @click="store.closeEventEditor()">
            <X class="w-5 h-5" />
          </button>
        </div>

        <div
          v-if="isSingleOccurrenceEdit || isFutureOccurrenceEdit"
          class="rounded-xl bg-blue-500/15 border border-blue-400/30 px-3 py-2 text-xs text-blue-200 font-medium"
        >
          {{ isSingleOccurrenceEdit ? store.t.editor.editingSingleBanner : store.t.editor.editingFutureBanner }}
        </div>

        <input
          v-model="title"
          type="text"
          required
          autofocus
          :placeholder="store.t.editor.titlePlaceholder"
          class="w-full rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-base font-medium outline-none focus:border-blue-500"
        />

        <label class="flex items-center justify-between px-1 py-1 text-sm cursor-pointer">
          <span>{{ store.t.editor.allDay }}</span>
          <input v-model="allDay" type="checkbox" class="w-4 h-4 accent-blue-600 rounded" />
        </label>

        <div class="grid grid-cols-1 gap-3">
          <div class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.starts }}</span>
            <div class="flex gap-2">
              <input
                v-model="startDatePart"
                type="date"
                required
                class="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
              <button
                v-if="!allDay"
                type="button"
                class="flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm font-medium tabular-nums hover:border-blue-500 transition shrink-0"
                @click="clockTarget = 'start'"
              >
                <Clock class="w-4 h-4 text-blue-400" />
                <span>{{ formatTimeButtonLabel(startTimePart) }}</span>
              </button>
            </div>
          </div>

          <div class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.ends }}</span>
            <div class="flex gap-2">
              <input
                v-model="endDatePart"
                type="date"
                required
                class="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
              <button
                v-if="!allDay"
                type="button"
                class="flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm font-medium tabular-nums hover:border-blue-500 transition shrink-0"
                @click="clockTarget = 'end'"
              >
                <Clock class="w-4 h-4 text-blue-400" />
                <span>{{ formatTimeButtonLabel(endTimePart) }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3" :class="{ 'sm:grid-cols-2': !isSingleOccurrenceEdit }">
          <label class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.calendar }}</span>
            <select
              v-model="calendarId"
              class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            >
              <option
                v-for="c in writableCalendars"
                :key="c.id"
                :value="c.id"
                :selected="c.id === calendarId"
              >
                {{ c.name }}
              </option>
            </select>
          </label>

          <label v-if="!isSingleOccurrenceEdit" class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.repeat }}</span>
            <select
              v-model="repeatFreq"
              class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            >
              <option value="">{{ store.t.editor.repeatNone }}</option>
              <option value="DAILY">{{ store.t.editor.repeatDaily }}</option>
              <option value="WEEKLY">{{ store.t.editor.repeatWeekly }}</option>
              <option value="MONTHLY">{{ store.t.editor.repeatMonthly }}</option>
              <option value="YEARLY">{{ store.t.editor.repeatYearly }}</option>
            </select>
          </label>
        </div>

        <div v-if="!isSingleOccurrenceEdit && repeatFreq" class="space-y-3 rounded-2xl bg-black/15 border border-white/10 p-3">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="opacity-75">{{ store.t.editor.repeatEvery }}</span>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="w-7 h-7 rounded-lg bg-white/10 border border-white/15 hover:bg-white/20 text-sm font-bold"
                @click="repeatInterval = Math.max(1, repeatInterval - 1)"
              >
                -
              </button>
              <span class="w-7 text-center text-sm font-semibold tabular-nums">{{ repeatInterval }}</span>
              <button
                type="button"
                class="w-7 h-7 rounded-lg bg-white/10 border border-white/15 hover:bg-white/20 text-sm font-bold"
                @click="repeatInterval = Math.min(30, repeatInterval + 1)"
              >
                +
              </button>
              <span class="text-xs opacity-80 min-w-[3.2rem]">{{ repeatIntervalUnitLabel }}</span>
            </div>
          </div>

          <div v-if="repeatFreq === 'WEEKLY'" class="space-y-1.5 text-xs">
            <span class="opacity-70">{{ store.t.editor.repeatOnDays }}</span>
            <div class="grid grid-cols-7 gap-1">
              <button
                v-for="wd in orderedWeekdays"
                :key="wd.code"
                type="button"
                class="py-1.5 rounded-lg text-[11px] font-semibold border transition"
                :class="
                  repeatByDay.includes(wd.code)
                    ? 'bg-blue-600 text-white border-blue-400'
                    : 'bg-white/10 border-white/15 opacity-75 hover:bg-white/20'
                "
                @click="toggleRepeatWeekday(wd.code)"
              >
                {{ wd.label }}
              </button>
            </div>
          </div>

          <label class="block space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.repeatUntil }}</span>
            <div class="flex items-center gap-2">
              <input
                v-model="repeatUntil"
                type="date"
                :min="startDatePart"
                class="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
              <button
                v-if="repeatUntil"
                type="button"
                class="p-2 rounded-xl border border-white/15 hover:bg-white/10 shrink-0"
                @click="repeatUntil = ''"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </label>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.reminder }}</span>
            <select
              v-model="reminderMinutes"
              class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            >
              <option :value="null">{{ store.t.editor.reminderNone }}</option>
              <option :value="0">{{ store.t.editor.reminderAtTime }}</option>
              <option :value="10">{{ store.t.editor.reminder10 }}</option>
              <option :value="15">{{ store.t.editor.reminder15 }}</option>
              <option :value="30">{{ store.t.editor.reminder30 }}</option>
              <option :value="60">{{ store.t.editor.reminder60 }}</option>
              <option :value="1440">{{ store.t.editor.reminder1440 }}</option>
              <option v-if="extraReminderOption !== null" :value="extraReminderOption">
                {{ extraReminderOption }} min
              </option>
            </select>
          </label>

          <label class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.editor.location }}</span>
            <input
              v-model="location"
              type="text"
              :placeholder="store.t.editor.locationPlaceholder"
              class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
          </label>
        </div>

        <div class="space-y-1.5 text-xs">
          <div class="flex items-center gap-1.5 opacity-70">
            <Users class="w-3.5 h-3.5" />
            <span>{{ store.t.editor.attendees }}</span>
          </div>
          <div class="flex gap-2">
            <input
              v-model="attendeeInput"
              type="text"
              inputmode="email"
              autocomplete="email"
              :placeholder="store.t.editor.attendeePlaceholder"
              class="flex-1 min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
              @input="attendeeError = ''"
              @keydown.enter.prevent="addAttendeeFromInput"
            />
            <button
              type="button"
              class="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 border border-white/15 hover:bg-white/20 transition shrink-0"
              @click="addAttendeeFromInput"
            >
              <Plus class="w-3.5 h-3.5" />
              <span>{{ store.t.actions.add }}</span>
            </button>
          </div>
          <p v-if="attendeeError" class="text-[11px] text-red-400">
            {{ attendeeError }}
          </p>
          <div v-if="attendees.length > 0" class="flex flex-wrap gap-1.5 pt-1">
            <span
              v-for="att in attendees"
              :key="att.email"
              class="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 border border-blue-400/35 px-2.5 py-1 text-[11px]"
            >
              <span class="truncate max-w-[200px]">
                {{ att.name ? `${att.name} (${att.email})` : att.email }}
              </span>
              <button
                type="button"
                class="p-0.5 rounded-full hover:bg-white/20"
                @click="removeAttendee(att.email)"
              >
                <X class="w-3 h-3" />
              </button>
            </span>
          </div>
          <p v-if="attendees.length > 0" class="text-[11px] opacity-65">
            {{ store.t.editor.attendeeInviteHint }}
          </p>
        </div>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.editor.description }}</span>
          <textarea
            v-model="description"
            rows="3"
            :placeholder="store.t.editor.descriptionPlaceholder"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500 resize-none"
          />
        </label>

        <div class="flex justify-end gap-2 pt-2">
          <button
            type="button"
            class="px-4 py-2 rounded-xl text-sm font-medium border border-white/15 hover:bg-white/10"
            @click="store.closeEventEditor()"
          >
            {{ store.t.actions.cancel }}
          </button>
          <button
            type="submit"
            :disabled="saving"
            class="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {{ store.t.actions.save }}
          </button>
        </div>
      </form>

      <AnalogTimePickerModal
        :open="clockTarget !== null"
        :model-value="clockInitialValue"
        :title="clockModalTitle"
        :hour12="store.settings.hour12"
        @close="clockTarget = null"
        @confirm="onClockConfirm"
      />
    </div>
  </Teleport>
</template>
