<script setup>
/**
 * The second step of taking something away, shared by both briefs. It opens below the first button,
 * in its own row, and its button names the act. For 400 ms after it opens it hears no click, so a
 * double click on the first button never carries the act out.
 *
 * An act taken under a name asks for it here: the field is the step's content, and `blocked` is the sentence that
 * says what is still missing. The button then carries nothing out and says why in its tip.
 */
import { ref, onMounted, onBeforeUnmount } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";

const props = defineProps({ label: { type: String, required: true }, note: { type: String, default: "" }, busy: Boolean, blocked: { type: String, default: "" } });
const emit = defineEmits(["confirm", "cancel"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const DEAF_MS = 400;
const ready = ref(false);
let timer;
onMounted(() => { timer = setTimeout(() => { ready.value = true; }, DEAF_MS); });
onBeforeUnmount(() => clearTimeout(timer));
const confirm = () => { if (ready.value && !props.busy && !props.blocked) emit("confirm"); };
</script>
<template>
  <div class="brief-second" role="group" :aria-label="label">
    <p v-if="note" class="brief-sub">{{ note }}</p>
    <slot />
    <div class="brief-actions">
      <button v-tip="blocked" class="bz-btn bz-btn--destructive bz-btn--sm" :disabled="busy" :aria-disabled="!ready || !!blocked" @click="confirm">{{ label }}</button>
      <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="emit('cancel')">{{ ui("Garder") }}</button>
    </div>
  </div>
</template>
