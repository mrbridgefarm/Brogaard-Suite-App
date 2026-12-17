<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Trash2, X } from 'lucide-vue-next';
import { useCalendarStore } from '@/stores/calendarStore';

const store = useCalendarStore();

const title = ref('');
const due = ref('');
const priority = ref(0);
const calendarId = ref('');
const description = ref('');

const taskCalendars = computed(() =>
  store.calendars.filter((c) => !c.readOnly && c.supportsTasks)
);

watch(
  () => store.taskEditorState.open,
  (isOpen) => {
    if (!isOpen) return;
    const item = store.taskEditorState.task;
    if (item) {
      title.value = item.title;
      due.value = item.due ? item.due.slice(0, 10) : '';
      priority.value = item.priority || 0;
      calendarId.value = item.calendarId;
      description.value = item.description || '';
    } else {
      title.value = '';
      due.value = '';
      priority.value = 0;
      calendarId.value = store.getDefaultCalendarId('task');
      description.value = '';
    }
  }
);

async function submit() {
  if (!title.value.trim()) return;
  await store.saveTask({
    id: store.taskEditorState.task?.id,
    uid: store.taskEditorState.task?.uid,
    calendarId: calendarId.value,
    title: title.value,
    due: due.value || null,
    priority: priority.value,
    completed: store.taskEditorState.task?.completed ?? false,
    description: description.value,
  });
  store.closeTaskEditor();
}

async function remove() {
  const item = store.taskEditorState.task;
  if (!item) return;
  if (!window.confirm(store.t.editor.confirmDeleteTask)) return;
  await store.deleteTask(item.id);
  store.closeTaskEditor();
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.taskEditorState.open" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="fixed inset-0 bg-black/60 backdrop-blur-xs" @click="store.closeTaskEditor()" />

      <form
        class="relative brogaard-glass border w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 z-10 safe-bottom"
        @submit.prevent="submit"
      >
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-bold">
            {{ store.taskEditorState.task ? store.t.editor.editTask : store.t.editor.newTask }}
          </h2>
          <button type="button" class="p-1.5 rounded-xl hover:bg-white/10" @click="store.closeTaskEditor()">
            <X class="w-5 h-5" />
          </button>
        </div>

        <input
          v-model="title"
          type="text"
          required
          autofocus
          :placeholder="store.t.editor.taskPlaceholder"
          class="w-full rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 text-base font-medium outline-none focus:border-blue-500"
        />

        <div class="grid grid-cols-2 gap-3">
          <label class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.tasks.due }}</span>
            <input
              v-model="due"
              type="date"
              class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
          </label>

          <label class="space-y-1 text-xs">
            <span class="opacity-70">{{ store.t.tasks.priority }}</span>
            <select
              v-model="priority"
              class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
            >
              <option :value="0">{{ store.t.tasks.priorityNone }}</option>
              <option :value="1">{{ store.t.tasks.priorityHigh }}</option>
              <option :value="5">{{ store.t.tasks.priorityMedium }}</option>
              <option :value="9">{{ store.t.tasks.priorityLow }}</option>
            </select>
          </label>
        </div>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.editor.calendar }}</span>
          <select
            v-model="calendarId"
            class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            <option v-for="c in taskCalendars" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </label>

        <label class="block space-y-1 text-xs">
          <span class="opacity-70">{{ store.t.editor.description }}</span>
          <textarea
            v-model="description"
            rows="3"
            :placeholder="store.t.editor.descriptionPlaceholder"
            class="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-sm outline-none focus:border-blue-500 resize-none"
          />
        </label>

        <div class="flex items-center justify-between pt-2">
          <button
            v-if="store.taskEditorState.task"
            type="button"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-red-500/15"
            @click="remove"
          >
            <Trash2 class="w-4 h-4" />
            <span>{{ store.t.actions.delete }}</span>
          </button>
          <span v-else />

          <div class="flex gap-2">
            <button
              type="button"
              class="px-4 py-2 rounded-xl text-sm font-medium border border-white/15 hover:bg-white/10"
              @click="store.closeTaskEditor()"
            >
              {{ store.t.actions.cancel }}
            </button>
            <button
              type="submit"
              class="px-5 py-2 rounded-xl text-sm font-semibold bg-blue-600 text-white hover:bg-blue-500"
            >
              {{ store.t.actions.save }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </Teleport>
</template>
