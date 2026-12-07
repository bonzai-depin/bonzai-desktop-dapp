<script setup>
/**
 * The second step of taking something away, shared by both briefs. It opens below the first button,
 * in its own row, and its button names the act. For 400 ms after it opens it hears no click, so a
 * double click on the first button never carries the act out.
 */
import { ref, onMounted, onBeforeUnmount } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";

const props = defineProps({ label: { type: String, required: true }, note: { type: String, default: "" }, busy: Boolean });
const emit = defineEmits(["confirm", "cancel"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const DEAF_MS = 400;
const ready = ref(false);
let timer;
onMounted(() => { timer = setTimeout(() => { ready.value = true; }, DEAF_MS); });
onBeforeUnmount(() => clearTimeout(timer));
const confirm = () => { if (ready.value && !props.busy) emit("confirm"); };
</script>
<template>
  <div class="brief-second" role="group" :aria-label="label">
    <p v-if="note" class="brief-sub">{{ note }}</p>
    <div class="brief-actions">
      <button class="bz-btn bz-btn--destructive bz-btn--sm" :disabled="busy" :aria-disabled="!ready" @click="confirm">{{ label }}</button>
      <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="emit('cancel')">{{ ui("Garder") }}</button>
    </div>
  </div>
</template>
