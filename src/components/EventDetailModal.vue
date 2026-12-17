<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Calendar, Clock, Copy, ExternalLink, Mail, MapPin, Pencil, Trash2, Users, Video, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import { findMyAttendee, getConnectedUserEmails } from '@/lib/attendeeUtils';
import { formatTime, startOfDay } from '@/lib/dateUtils';
import { buildLocationHref, findMeetingUrl, splitTextWithLinks } from '@/lib/linkifyUtils';
import type { AttendeeStatus, CalendarEvent, RecurringEditScope } from '@/types/calendar';

const store = useCalendarStore();
const showRecurringDeletePrompt = ref(false);
const showRecurringEditPrompt = ref(false);
const respondingStatus = ref(false);

watch(
  () => store.selectedOccurrence,
  () => {
    showRecurringDeletePrompt.value = false;
    showRecurringEditPrompt.value = false;
  }
);

const myAttendee = computed(() =>
  findMyAttendee(store.selectedOccurrence?.attendees, getConnectedUserEmails(store.accounts))
);

const meetingUrl = computed(() =>
  findMeetingUrl(store.selectedOccurrence?.location, store.selectedOccurrence?.description)
);

const descriptionSegments = computed(() =>
  splitTextWithLinks(store.selectedOccurrence?.description || '')
);

function statusLabel(status: AttendeeStatus): string {
  switch (status) {
    case 'ACCEPTED':
      return store.t.editor.statusAccepted;
    case 'TENTATIVE':
      return store.t.editor.statusTentative;
    case 'DECLINED':
      return store.t.editor.statusDeclined;
    default:
      return store.t.editor.statusNeedsAction;
  }
}

function statusBadgeClass(status: AttendeeStatus): string {
  switch (status) {
    case 'ACCEPTED':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30';
    case 'TENTATIVE':
      return 'bg-amber-500/20 text-amber-300 border-amber-400/30';
    case 'DECLINED':
      return 'bg-red-500/20 text-red-300 border-red-400/30';
    default:
      return 'bg-white/10 opacity-75 border-white/15';
  }
}

async function respondStatus(status: AttendeeStatus) {
  const occ = store.selectedOccurrence;
  if (!occ || respondingStatus.value) return;
  respondingStatus.value = true;
  try {
    await store.respondToInvitation(occ, status);
  } finally {
    respondingStatus.value = false;
  }
}

const canDuplicate = computed(() => {
  const occ = store.selectedOccurrence;
  if (!occ) return false;
  const hasMaster = store.events.some((e) => e.id === occ.masterId);
  const hasWritable = store.calendars.some((c) => !c.readOnly && c.supportsEvents);
  return hasMaster && hasWritable;
});

function editSelected() {
  const occ = store.selectedOccurrence;
  if (!occ) return;
  if (occ.isRecurring) {
    showRecurringDeletePrompt.value = false;
    showRecurringEditPrompt.value = true;
    return;
  }
  const master = store.events.find((e) => e.id === occ.masterId);
  store.selectedOccurrence = null;
  if (master) store.openEventEditor(master, undefined, 'edit');
}

function confirmRecurringEdit(scope: RecurringEditScope) {
  const occ = store.selectedOccurrence;
  if (!occ) return;
  const master = store.events.find((e) => e.id === occ.masterId);
  showRecurringEditPrompt.value = false;
  store.selectedOccurrence = null;
  if (master) {
    store.openEventEditor(master, new Date(occ.startMs), 'edit', { scope, occurrence: occ });
  }
}

function duplicateSelected() {
  const occ = store.selectedOccurrence;
  if (!occ) return;
  const master = store.events.find((e) => e.id === occ.masterId);
  store.selectedOccurrence = null;
  if (!master) return;
  const seed: CalendarEvent = occ.isRecurring
    ? {
        ...master,
        title: occ.title,
        start: occ.startIso,
        end: occ.endIso,
        allDay: occ.allDay,
        location: occ.location,
        description: occ.description,
        reminderMinutes: occ.reminderMinutes,
        organizer: null,
        attendees: occ.attendees?.map((a) => ({ ...a, status: 'NEEDS-ACTION' as const })),
        rrule: null,
        exdates: undefined,
        recurrenceOverrides: undefined,
      }
    : master;
  store.openEventEditor(seed, new Date(occ.startMs), 'duplicate');
}

async function deleteSelected() {
  const occ = store.selectedOccurrence;
  if (!occ) return;
  if (occ.isRecurring) {
    showRecurringEditPrompt.value = false;
    showRecurringDeletePrompt.value = true;
    return;
  }
  if (!window.confirm(store.t.editor.confirmDeleteEvent)) return;
  store.selectedOccurrence = null;
  await store.deleteEvent(occ.masterId);
}

async function confirmRecurringDelete(scope: 'single' | 'future' | 'all') {
  const occ = store.selectedOccurrence;
  if (!occ) return;
  showRecurringDeletePrompt.value = false;
  store.selectedOccurrence = null;
  await store.deleteRecurringOccurrence(occ, scope);
}

function formatWhen() {
  const occ = store.selectedOccurrence;
  if (!occ) return '';
  const locale = store.settings.lang === 'en' ? 'en-US' : 'da-DK';
  const startDay = startOfDay(new Date(occ.startMs));
  const endDay = startOfDay(new Date(Math.max(occ.startMs, occ.endMs - 1)));
  const isMultiDay = endDay.getTime() > startDay.getTime();

  if (isMultiDay) {
    if (occ.allDay) {
      const startStr = new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(startDay);
      const endStr = new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(endDay);
      return `${startStr} – ${endStr} · ${store.t.agenda.allDay}`;
    }
    const fmtDateTime = (ms: number) =>
      `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(ms))} ${formatTime(ms, store.settings.lang, store.settings.hour12)}`;
    return `${fmtDateTime(occ.startMs)} – ${fmtDateTime(occ.endMs)}`;
  }

  const dateStr = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(occ.startMs));

  if (occ.allDay) return `${dateStr} · ${store.t.agenda.allDay}`;
  return `${dateStr} · ${formatTime(occ.startMs, store.settings.lang, store.settings.hour12)} – ${formatTime(occ.endMs, store.settings.lang, store.settings.hour12)}`;
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.selectedOccurrence" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.selectedOccurrence = null" />

      <div class="relative brogaard-glass border w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 z-10 safe-bottom">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-2.5 min-w-0">
            <span
              class="w-3.5 h-3.5 rounded-full shrink-0"
              :style="{ backgroundColor: store.selectedOccurrence.color }"
            />
            <h2 class="text-lg font-bold leading-snug break-words">
              {{ store.selectedOccurrence.title }}
            </h2>
          </div>

          <button
            type="button"
            class="p-1.5 rounded-xl hover:bg-white/10 shrink-0"
            @click="store.selectedOccurrence = null"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <div class="space-y-2.5 text-sm">
          <div class="flex items-center gap-2.5 opacity-85">
            <Clock class="w-4 h-4 shrink-0 text-blue-400" />
            <span>{{ formatWhen() }}</span>
          </div>

          <div v-if="store.selectedOccurrence.location" class="flex items-center gap-2.5 opacity-90">
            <MapPin class="w-4 h-4 shrink-0 text-blue-400" />
            <a
              :href="buildLocationHref(store.selectedOccurrence.location)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-blue-400 hover:underline break-words"
              :title="store.t.editor.openInMaps"
            >
              <span>{{ store.selectedOccurrence.location }}</span>
              <ExternalLink class="w-3.5 h-3.5 shrink-0 opacity-75" />
            </a>
          </div>

          <div v-if="meetingUrl" class="flex items-center gap-2.5">
            <Video class="w-4 h-4 shrink-0 text-emerald-400" />
            <a
              :href="meetingUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-500/30 transition"
            >
              <span>{{ store.t.editor.joinMeeting }}</span>
              <ExternalLink class="w-3 h-3 shrink-0" />
            </a>
          </div>

          <div class="flex items-center gap-2.5 opacity-75">
            <Calendar class="w-4 h-4 shrink-0 text-blue-400" />
            <span>{{ store.selectedOccurrence.calendarName }}</span>
          </div>

          <div v-if="store.selectedOccurrence.organizer?.email" class="flex items-center gap-2.5 opacity-80">
            <Mail class="w-4 h-4 shrink-0 text-blue-400" />
            <span class="truncate">
              {{ store.t.editor.organizer }}:
              {{
                store.selectedOccurrence.organizer.name
                  ? `${store.selectedOccurrence.organizer.name} (${store.selectedOccurrence.organizer.email})`
                  : store.selectedOccurrence.organizer.email
              }}
            </span>
          </div>

          <div
            v-if="store.selectedOccurrence.attendees?.length"
            class="rounded-2xl bg-black/15 border border-white/10 p-3 space-y-2"
          >
            <div class="flex items-center gap-2 text-xs font-semibold opacity-80">
              <Users class="w-3.5 h-3.5 text-blue-400" />
              <span>{{ store.t.editor.attendeesHeading }} ({{ store.selectedOccurrence.attendees.length }})</span>
            </div>
            <div class="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
              <div
                v-for="att in store.selectedOccurrence.attendees"
                :key="att.email"
                class="flex items-center justify-between gap-2 text-xs"
              >
                <span class="truncate opacity-90">
                  {{ att.name ? `${att.name} (${att.email})` : att.email }}
                </span>
                <span
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0"
                  :class="statusBadgeClass(att.status)"
                >
                  {{ statusLabel(att.status) }}
                </span>
              </div>
            </div>
          </div>

          <div
            v-if="myAttendee && !store.selectedOccurrence.readOnly"
            class="rounded-2xl bg-blue-950/35 border border-blue-400/25 p-3 space-y-2"
          >
            <div class="text-xs font-semibold opacity-90">{{ store.t.editor.yourResponse }}</div>
            <div class="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                :disabled="respondingStatus"
                class="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition"
                :class="
                  myAttendee.status === 'ACCEPTED'
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-white/10 border-white/15 hover:bg-white/20'
                "
                @click="respondStatus('ACCEPTED')"
              >
                {{ store.t.editor.rsvpAccepted }}
              </button>
              <button
                type="button"
                :disabled="respondingStatus"
                class="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition"
                :class="
                  myAttendee.status === 'TENTATIVE'
                    ? 'bg-amber-600 text-white border-amber-400'
                    : 'bg-white/10 border-white/15 hover:bg-white/20'
                "
                @click="respondStatus('TENTATIVE')"
              >
                {{ store.t.editor.rsvpTentative }}
              </button>
              <button
                type="button"
                :disabled="respondingStatus"
                class="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition"
                :class="
                  myAttendee.status === 'DECLINED'
                    ? 'bg-red-600 text-white border-red-400'
                    : 'bg-white/10 border-white/15 hover:bg-white/20'
                "
                @click="respondStatus('DECLINED')"
              >
                {{ store.t.editor.rsvpDeclined }}
              </button>
            </div>
          </div>

          <div
            v-if="store.selectedOccurrence.description"
            class="rounded-2xl bg-black/20 border border-white/10 p-3 text-sm whitespace-pre-wrap opacity-90 break-words"
          >
            <template v-for="(seg, idx) in descriptionSegments" :key="idx">
              <a
                v-if="seg.href"
                :href="seg.href"
                target="_blank"
                rel="noopener noreferrer"
                class="text-blue-400 underline break-all hover:text-blue-300"
              >{{ seg.text }}</a>
              <template v-else>{{ seg.text }}</template>
            </template>
          </div>
        </div>

        <div
          v-if="showRecurringEditPrompt"
          class="rounded-2xl bg-blue-950/40 border border-blue-500/35 p-3.5 space-y-2.5"
        >
          <div class="text-xs font-bold text-blue-200">
            {{ store.t.editor.editRecurringTitle }}
          </div>
          <div class="flex flex-col gap-1.5">
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 transition"
              @click="confirmRecurringEdit('single')"
            >
              {{ store.t.editor.editOnlyThis }}
            </button>
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 transition"
              @click="confirmRecurringEdit('future')"
            >
              {{ store.t.editor.editThisAndFuture }}
            </button>
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-blue-200 bg-blue-500/25 hover:bg-blue-500/35 transition"
              @click="confirmRecurringEdit('all')"
            >
              {{ store.t.editor.editEntireSeries }}
            </button>
            <button
              type="button"
              class="w-full text-center px-3 py-1.5 rounded-xl text-xs opacity-75 hover:bg-white/10 transition"
              @click="showRecurringEditPrompt = false"
            >
              {{ store.t.actions.cancel }}
            </button>
          </div>
        </div>

        <div
          v-else-if="showRecurringDeletePrompt"
          class="rounded-2xl bg-red-950/40 border border-red-500/35 p-3.5 space-y-2.5"
        >
          <div class="text-xs font-bold text-red-200">
            {{ store.t.editor.deleteRecurringTitle }}
          </div>
          <div class="flex flex-col gap-1.5">
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 transition"
              @click="confirmRecurringDelete('single')"
            >
              {{ store.t.editor.deleteOnlyThis }}
            </button>
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 transition"
              @click="confirmRecurringDelete('future')"
            >
              {{ store.t.editor.deleteThisAndFuture }}
            </button>
            <button
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-red-300 bg-red-500/20 hover:bg-red-500/30 transition"
              @click="confirmRecurringDelete('all')"
            >
              {{ store.t.editor.deleteEntireSeries }}
            </button>
            <button
              type="button"
              class="w-full text-center px-3 py-1.5 rounded-xl text-xs opacity-75 hover:bg-white/10 transition"
              @click="showRecurringDeletePrompt = false"
            >
              {{ store.t.actions.cancel }}
            </button>
          </div>
        </div>

        <div
          v-else-if="!store.selectedOccurrence.readOnly || canDuplicate"
          class="flex flex-wrap items-center justify-end gap-2 pt-2"
        >
          <button
            v-if="!store.selectedOccurrence.readOnly"
            type="button"
            class="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-red-500/15 transition"
            @click="deleteSelected"
          >
            <Trash2 class="w-4 h-4" />
            <span>{{ store.t.actions.delete }}</span>
          </button>
          <button
            v-if="canDuplicate"
            type="button"
            class="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-white/15 hover:bg-white/10 transition"
            @click="duplicateSelected"
          >
            <Copy class="w-4 h-4" />
            <span>{{ store.t.actions.duplicate }}</span>
          </button>
          <button
            v-if="!store.selectedOccurrence.readOnly"
            type="button"
            class="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 transition"
            @click="editSelected"
          >
            <Pencil class="w-4 h-4" />
            <span>{{ store.t.actions.edit }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
