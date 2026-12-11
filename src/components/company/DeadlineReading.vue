<script setup>
import { computed } from "vue";
import { deadlineWords } from "../../services/company/deadlineWords.js";

/**
 * One contract deadline of an intervention, read against who was on duty: when it falls due on the team's clock,
 * whether it is met, missed or running, and who held it. The reading is computed by fixed rules
 * (shared/dutyHours.js) from the hours and the on-call periods the owner entered; this only words it.
 */
const props = defineProps({ deadline: { type: Object, required: true }, zone: { type: String, default: "" } });
const words = computed(() => deadlineWords(props.deadline, props.zone));
</script>

<template>
  <p class="duty-read" :data-deadline="deadline.kind" :data-outcome="deadline.outcome" :data-tone="words.tone">
    <span class="duty-read__due">{{ words.due }}</span>
    <strong class="duty-read__state"><span class="duty-read__dot" aria-hidden="true"></span>{{ words.state }}</strong>
    <span v-if="words.detail" class="duty-read__detail">{{ words.detail }}</span>
  </p>
</template>

<style scoped>
.duty-read { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-1) var(--bz-space-4); align-items: baseline; margin: 0; padding: var(--bz-space-3) 0; border-top: 1px solid var(--bz-border); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg); }
.duty-read__due { min-width: 0; overflow-wrap: anywhere; }
.duty-read__state { display: inline-flex; align-items: center; gap: var(--bz-space-2); font-weight: var(--bz-weight-strong); white-space: nowrap; }
.duty-read__dot { width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--bz-info); flex: none; }
.duty-read[data-tone="success"] .duty-read__dot { background: var(--bz-success); }
.duty-read[data-tone="danger"] .duty-read__dot { background: var(--bz-danger); }
.duty-read[data-tone="warning"] .duty-read__dot { background: var(--bz-warning); }
.duty-read__detail { grid-column: 1 / -1; color: var(--bz-fg-mid); min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .duty-read { grid-template-columns: minmax(0, 1fr); }
  .duty-read__state { white-space: normal; }
}
</style>
