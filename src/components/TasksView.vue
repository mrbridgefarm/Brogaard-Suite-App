<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, Plus } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';

const store = useCalendarStore();
const quickTitle = ref('');
const showCompleted = ref(false);

const visibleTasks = computed(() =>
  store.tasks
    .filter((x) => !x.deleted)
    .filter((x) => (showCompleted.value ? x.completed : !x.completed))
    .sort((a, b) => {
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return a.title.localeCompare(b.title, 'da');
    })
);

async function quickAdd() {
  if (!quickTitle.value.trim()) return;
  const targetCalId = store.getDefaultCalendarId('task');
  if (!targetCalId) return;
  await store.saveTask({
    calendarId: targetCalId,
    title: quickTitle.value,
    completed: false,
    priority: 0,
    due: null,
  });
  quickTitle.value = '';
}
</script>

<template>
  <div class="max-w-2xl mx-auto p-3 sm:p-4 pb-24 space-y-4">
    <!-- Quick add form -->
    <form class="brogaard-glass rounded-2xl border p-2 flex items-center gap-2" @submit.prevent="quickAdd">
      <input
        v-model="quickTitle"
        type="text"
        :placeholder="store.t.tasks.addPlaceholder"
        class="flex-1 bg-transparent px-3 py-2 text-sm outline-none"
      />
      <button
        type="submit"
        class="p-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-500 transition shrink-0"
      >
        <Plus class="w-4 h-4" />
      </button>
    </form>

    <!-- Active / Completed Tabs -->
    <div class="flex gap-2">
      <button
        type="button"
        class="px-3.5 py-1.5 rounded-full text-xs font-semibold border transition"
        :class="!showCompleted ? 'bg-blue-600 text-white border-blue-500' : 'border-white/15 opacity-75'"
        @click="showCompleted = false"
      >
        {{ store.t.tasks.active }}
      </button>
      <button
        type="button"
        class="px-3.5 py-1.5 rounded-full text-xs font-semibold border transition"
        :class="showCompleted ? 'bg-blue-600 text-white border-blue-500' : 'border-white/15 opacity-75'"
        @click="showCompleted = true"
      >
        {{ store.t.tasks.completed }}
      </button>
    </div>

    <div v-if="visibleTasks.length === 0" class="text-center text-sm opacity-60 py-10">
      {{ store.t.tasks.empty }}
    </div>

    <div class="space-y-2">
      <div
        v-for="task in visibleTasks"
        :key="task.id"
        class="brogaard-glass rounded-2xl border px-3.5 py-3 flex items-center gap-3"
      >
        <button
          type="button"
          class="w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition"
          :class="task.completed ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-blue-400/70 hover:bg-blue-500/20'"
          @click="store.toggleTaskCompleted(task.id)"
        >
          <Check v-if="task.completed" class="w-3.5 h-3.5 stroke-[3]" />
        </button>

        <button
          type="button"
          class="flex-1 min-w-0 text-left"
          @click="store.openTaskEditor(task)"
        >
          <div class="text-sm font-medium truncate" :class="{ 'line-through opacity-55': task.completed }">
            {{ task.title }}
          </div>
          <div v-if="task.due" class="text-xs opacity-65 mt-0.5">
            {{ store.t.tasks.due }}: {{ task.due.slice(0, 10) }}
          </div>
        </button>

        <span
          v-if="task.priority > 0 && task.priority <= 4"
          class="w-2 h-2 rounded-full bg-red-400 shrink-0"
        />
      </div>
    </div>
  </div>
</template>
