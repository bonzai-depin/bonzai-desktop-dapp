<template>
  <ol v-if="tasks.length" class="bz-tasks" :aria-label="t('levelEditor.taskListLabel')">
    <li v-for="task in tasks" :key="task.id" class="bz-tasks__row" :class="`bz-tasks__row--${task.status}`" :data-task="task.id" :data-status="task.status">
      <span class="material-symbols-outlined bz-tasks__icon" aria-hidden="true">{{ icon(task) }}</span>
      <div class="bz-tasks__body">
        <p class="bz-tasks__title" :title="task.prompt || task.title">{{ task.title || task.prompt }}</p>
        <p class="bz-tasks__state" role="status">{{ state(task) }}</p>
      </div>
      <div v-if="task.status !== 'running'" class="bz-tasks__actions">
        <button type="button" class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" :title="busy ? t('levelEditor.taskBusyHint') : ''" @click="$emit('resume', task)">
          {{ task.status === 'failed' || task.restart ? t('levelEditor.taskRetry') : t('levelEditor.taskResume') }}
        </button>
        <button type="button" class="bz-iconbtn" :title="t('levelEditor.taskDismiss')" :aria-label="t('levelEditor.taskDismiss')" @click="$emit('dismiss', task)">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
    </li>
  </ol>
</template>

<script>
// The unfinished tasks of one kind of work, shown at the head of its history: what is running now, what was cut
// short (by a refresh, or by leaving its view) and what failed. A task is here from the moment it starts, so one that
// never reached its end is still found, with its prompt, and can be taken up again (stores/taskJournal.js).
import { useI18n } from '../i18n/index.js';

export default {
  name: 'TaskHistoryRows',
  props: {
    // Tasks from the journal, newest first.
    tasks: { type: Array, default: () => [] },
    // True while the view is at work on something: a task cannot be taken up until that ends.
    busy: { type: Boolean, default: false },
  },
  emits: ['resume', 'dismiss'],
  setup() {
    const { t } = useI18n();
    const icon = task => (task.status === 'running' ? 'progress_activity' : task.status === 'failed' ? 'error' : 'pause_circle');
    const state = task => {
      if (task.status === 'running') return [t('levelEditor.taskRunning'), task.stage, task.tokens ? t('levelEditor.taskTokens', { count: task.tokens }) : ''].filter(Boolean).join(' · ');
      if (task.status === 'failed') return t('levelEditor.taskFailed', { reason: task.error || t('levelEditor.taskNoReason') });
      if (task.checkpoint?.code) return t('levelEditor.taskReady');
      return task.stage ? t('levelEditor.taskInterruptedAt', { stage: task.stage }) : t('levelEditor.taskInterrupted');
    };
    return { t, icon, state };
  },
};
</script>

<style scoped>
.bz-tasks {
  list-style: none;
  margin: 0 0 var(--bz-space-4);
  padding: 0;
  display: grid;
  gap: var(--bz-space-2);
}
.bz-tasks__row {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
  padding: var(--bz-space-3) var(--bz-space-4);
  border: 1px solid var(--bz-border-strong);
  border-radius: var(--bz-radius-md);
  background: var(--bz-surface);
  min-width: 0;
}
.bz-tasks__row--failed { border-color: var(--bz-danger); background: var(--bz-danger-soft); }
.bz-tasks__row--interrupted { border-color: var(--bz-warning); background: var(--bz-warning-soft); }
.bz-tasks__icon { flex: none; color: var(--bz-text-muted); }
.bz-tasks__row--running .bz-tasks__icon { color: var(--bz-accent); animation: bz-tasks-turn 1.1s linear infinite; }
.bz-tasks__row--failed .bz-tasks__icon { color: var(--bz-danger); }
.bz-tasks__row--interrupted .bz-tasks__icon { color: var(--bz-warning); }
.bz-tasks__body { flex: 1 1 0; min-width: 0; }
.bz-tasks__title {
  margin: 0;
  color: var(--bz-text);
  font-weight: 600;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.bz-tasks__state { margin: var(--bz-space-1) 0 0; color: var(--bz-text-muted); overflow-wrap: anywhere; }
.bz-tasks__actions { flex: none; display: flex; align-items: center; gap: var(--bz-space-2); }
@keyframes bz-tasks-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .bz-tasks__row--running .bz-tasks__icon { animation: none; } }
@media (max-width: 560px) {
  .bz-tasks__row { flex-wrap: wrap; }
  .bz-tasks__actions { width: 100%; justify-content: flex-end; }
}
</style>
