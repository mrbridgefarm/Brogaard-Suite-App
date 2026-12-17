<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Info, X } from 'lucide-vue-next';
import { normalizeServerUrl, SERVER_PRESETS } from '@/lib/caldav';
import { useCalendarStore } from '@/stores/calendarStore';
import type { ServerPresetId } from '@/types/calendar';

const store = useCalendarStore();

const preset = ref<ServerPresetId>('brogaard');
const customUrl = ref('');
const username = ref('');
const password = ref('');
const accountName = ref('');
const busy = ref(false);
const error = ref('');

const presetOptions = computed<{ id: ServerPresetId; label: string }[]>(() =>
  SERVER_PRESETS.map((p) => ({
    id: p.id,
    label: p.id === 'custom' ? store.t.account.customPreset : p.label,
  }))
);

const activePreset = computed(
  () => SERVER_PRESETS.find((p) => p.id === preset.value) || SERVER_PRESETS[0]
);

watch(
  () => store.accountModalOpen,
  (open) => {
    if (!open) return;
    preset.value = 'brogaard';
    customUrl.value = '';
    username.value = '';
    password.value = '';
    accountName.value = '';
    error.value = '';
  }
);

async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const resolvedUrl =
      preset.value === 'custom'
        ? normalizeServerUrl(customUrl.value)
        : activePreset.value.url;
    const defaultLabel =
      preset.value === 'custom' ? store.t.account.customPreset : activePreset.value.label;
    await store.connectCalDavAccount({
      preset: preset.value,
      name: accountName.value || defaultLabel,
      serverUrl: resolvedUrl,
      username: username.value,
      password: password.value,
    });
    store.accountModalOpen = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.accountModalOpen" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.accountModalOpen = false" />

      <form
        class="relative brogaard-glass border w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 z-10 safe-bottom"
        @submit.prevent="submit"
      >
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-bold">{{ store.t.account.title }}</h2>
          <button type="button" class="p-1.5 rounded-xl hover:bg-white/10" @click="store.accountModalOpen = false">
            <X class="w-5 h-5" />
          </button>
        </div>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.account.serverPreset }}</span>
          <select
            v-model="preset"
            class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            <option v-for="opt in presetOptions" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </label>

        <div class="flex items-start gap-2 rounded-xl bg-blue-500/15 border border-blue-500/30 p-3 text-xs text-blue-200">
          <Info class="w-4 h-4 shrink-0 mt-0.5" />
          <span v-if="preset === 'brogaard'">{{ store.t.account.brogaardHint }}</span>
          <span v-else-if="preset === 'zoho'">{{ store.t.account.zohoHint }}</span>
          <span v-else-if="preset === 'google'">{{ store.t.account.googleNotice }}</span>
          <span v-else>{{ store.t.account.customHint }}</span>
        </div>

        <label v-if="preset === 'custom'" class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.account.serverUrl }}</span>
          <input
            v-model="customUrl"
            type="url"
            required
            placeholder="https://dav.example.dk/"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.account.username }}</span>
          <input
            v-model="username"
            type="text"
            required
            autocomplete="username"
            placeholder="bruger@eksempel.dk"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.account.password }}</span>
          <input
            v-model="password"
            type="password"
            required
            autocomplete="current-password"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.account.displayName }}</span>
          <input
            v-model="accountName"
            type="text"
            :placeholder="preset === 'custom' ? store.t.account.customPreset : activePreset.label"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <div
          v-if="error"
          class="rounded-xl bg-red-500/15 border border-red-500/35 p-3 text-xs text-red-200"
        >
          {{ error }}
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button
            type="button"
            class="px-4 py-2 rounded-xl text-sm font-medium border border-white/15 hover:bg-white/10"
            @click="store.accountModalOpen = false"
          >
            {{ store.t.actions.cancel }}
          </button>
          <button
            type="submit"
            :disabled="busy"
            class="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {{ busy ? store.t.actions.connecting : store.t.actions.connect }}
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
