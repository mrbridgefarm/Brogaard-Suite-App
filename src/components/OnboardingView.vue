<script setup lang="ts">
import { computed, ref } from 'vue';
import { Calendar, Info, LogIn } from 'lucide-vue-next';
import { normalizeServerUrl, SERVER_PRESETS } from '@/lib/caldav';
import { useCalendarStore } from '@/stores/calendarStore';
import type { ServerPresetId } from '@/types/calendar';

const store = useCalendarStore();
const todayNum = new Date().getDate();

const preset = ref<ServerPresetId>('brogaard');
const customUrl = ref('');
const username = ref('');
const password = ref('');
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

async function login() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const resolvedUrl =
      preset.value === 'custom'
        ? normalizeServerUrl(customUrl.value)
        : activePreset.value.url;
    await store.connectCalDavAccount({
      preset: preset.value,
      name: preset.value === 'custom' ? store.t.account.customPreset : activePreset.value.label,
      serverUrl: resolvedUrl,
      username: username.value,
      password: password.value,
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="brogaard-backdrop min-h-dvh flex flex-col items-center justify-center p-5 safe-top safe-bottom">
    <form
      class="brogaard-glass w-full max-w-md rounded-3xl border p-6 shadow-2xl space-y-5"
      @submit.prevent="login"
    >
      <!-- Language switcher (Dansk / English) -->
      <div class="flex justify-end gap-1.5">
        <button
          type="button"
          class="px-3 py-1 rounded-full text-xs font-semibold transition border"
          :class="store.settings.lang === 'da'
            ? 'bg-blue-600 text-white border-blue-500'
            : 'border-white/15 opacity-75 hover:opacity-100'"
          @click="store.setLang('da')"
        >
          Dansk
        </button>
        <button
          type="button"
          class="px-3 py-1 rounded-full text-xs font-semibold transition border"
          :class="store.settings.lang === 'en'
            ? 'bg-blue-600 text-white border-blue-500'
            : 'border-white/15 opacity-75 hover:opacity-100'"
          @click="store.setLang('en')"
        >
          English
        </button>
      </div>

      <!-- Bridgefarm-Suite dynamic date logo -->
      <div class="flex flex-col items-center text-center space-y-2.5">
        <div class="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-600 to-blue-800 shadow-lg shadow-blue-900/40 flex flex-col items-center justify-center border border-white/25">
          <Calendar class="w-11 h-11 text-white/30 absolute" />
          <span class="relative text-3xl font-extrabold text-white tracking-tight">{{ todayNum }}</span>
        </div>
        <h1 class="text-xl font-bold tracking-tight">{{ store.t.onboarding.welcome }}</h1>
        <p class="text-xs leading-relaxed opacity-80">
          {{ store.t.onboarding.subtitle }}
        </p>
      </div>

      <!-- CalDAV Provider Dropdown + Credentials -->
      <div class="space-y-3">
        <label class="block space-y-1 text-xs">
          <span class="opacity-75">{{ store.t.account.serverPreset }}</span>
          <select
            v-model="preset"
            class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            <option v-for="opt in presetOptions" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </label>

        <div
          v-if="preset !== 'brogaard'"
          class="flex items-start gap-2 rounded-xl bg-blue-500/15 border border-blue-500/30 p-3 text-xs text-blue-200"
        >
          <Info class="w-4 h-4 shrink-0 mt-0.5" />
          <span v-if="preset === 'zoho'">{{ store.t.account.zohoHint }}</span>
          <span v-else-if="preset === 'google'">{{ store.t.account.googleNotice }}</span>
          <span v-else>{{ store.t.account.customHint }}</span>
        </div>

        <label v-if="preset === 'custom'" class="block space-y-1 text-xs">
          <span class="opacity-75">{{ store.t.account.serverUrl }}</span>
          <input
            v-model="customUrl"
            type="url"
            required
            placeholder="https://dav.example.dk/"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-75">{{ store.t.account.username }}</span>
          <input
            v-model="username"
            type="text"
            required
            autocomplete="username"
            placeholder="bruger@eksempel.dk"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          />
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-75">{{ store.t.account.password }}</span>
          <input
            v-model="password"
            type="password"
            required
            autocomplete="current-password"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
          />
        </label>
      </div>

      <div
        v-if="error"
        class="rounded-xl bg-red-500/15 border border-red-500/35 p-3 text-xs text-red-200 break-words"
      >
        {{ error }}
      </div>

      <button
        type="submit"
        :disabled="busy"
        class="w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white font-semibold py-3.5 px-4 shadow-lg shadow-blue-900/30 transition disabled:opacity-50"
      >
        <LogIn class="w-5 h-5" />
        <span>{{ busy ? store.t.onboarding.loggingIn : store.t.onboarding.loginButton }}</span>
      </button>
    </form>
  </div>
</template>
