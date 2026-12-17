<script setup lang="ts">
import { computed, ref } from 'vue';
import { Search, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';
import { addDays } from '@/lib/dateUtils';

const store = useCalendarStore();
const query = ref('');

const matchingEvents = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return [];
  const start = addDays(new Date(), -365);
  const end = addDays(new Date(), 365);
  return store
    .getOccurrences(start, end)
    .filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        (o.location && o.location.toLowerCase().includes(q)) ||
        (o.description && o.description.toLowerCase().includes(q))
    )
    .slice(0, 40);
});
</script>

<template>
  <Teleport to="body">
    <div v-if="store.searchOpen" class="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 pt-12">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.searchOpen = false" />

      <div class="relative brogaard-glass border w-full max-w-lg rounded-3xl shadow-2xl z-10 overflow-hidden">
        <div class="flex items-center gap-2 px-4 py-3 border-b border-current/10">
          <Search class="w-4 h-4 opacity-60 shrink-0" />
          <input
            v-model="query"
            type="search"
            autofocus
            :placeholder="store.t.search.placeholder"
            class="flex-1 bg-transparent text-sm outline-none"
          />
          <button type="button" class="p-1.5 rounded-lg hover:bg-white/10" @click="store.searchOpen = false">
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="max-h-[60dvh] overflow-y-auto p-3 space-y-2">
          <div v-if="query.trim() && matchingEvents.length === 0" class="text-center text-xs opacity-60 py-6">
            {{ store.t.search.noResults }}
          </div>

          <div v-if="matchingEvents.length" class="space-y-1.5">
            <div class="text-[11px] font-bold uppercase tracking-wider opacity-60 px-1">
              {{ store.t.search.events }}
            </div>
            <button
              v-for="occ in matchingEvents"
              :key="occ.instanceId"
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-sm"
              @click="store.searchOpen = false; store.selectedOccurrence = occ"
            >
              <span class="truncate font-medium">{{ occ.title }}</span>
              <span class="text-xs opacity-60 shrink-0">{{ new Date(occ.startMs).toLocaleDateString() }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
