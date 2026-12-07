<template>
  <Teleport to="body">
    <div v-if="open" class="bz-confirmation-backdrop" aria-hidden="true"></div>
    <Transition name="bz-confirm">
      <div
        v-if="open"
        ref="box"
        class="bz-confirm"
        role="alertdialog"
        :aria-labelledby="askId"
        @focusin="focusIn"
        @focusout="focusOut"
        @pointerenter="hover(true)"
        @pointerleave="hover(false)"
      >
        <span class="material-symbols-outlined bz-confirm__icon" aria-hidden="true">{{ icon }}</span>
        <p :id="askId" class="bz-confirm__ask">{{ shown.message }}</p>
        <div class="bz-confirm__actions">
          <button ref="cancelButton" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="$emit('cancel')">
            {{ shown.cancelLabel }}
          </button>
          <button type="button" class="bz-btn bz-btn--destructive bz-btn--sm" v-tip="shown.confirmTip" @click="$emit('confirm')">
            {{ shown.confirmLabel }}
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
/**
 * The question asked before something is deleted, shared by the generation views.
 *
 * - It is an alert dialog: a screen reader reads the question as soon as it opens.
 * - Focus goes to Cancel, so Enter or Space never deletes by accident, and returns to the control
 *   that asked once the question is answered.
 * - Escape cancels.
 * - It withdraws itself after `timeout` ms, but only while neither focus nor the pointer is on it:
 *   a person reading or about to answer is never interrupted.
 */
import { ref, reactive, watch, watchEffect, nextTick, onBeforeUnmount } from "vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  /** The question, in the person's language. */
  message: { type: String, default: "" },
  confirmLabel: { type: String, required: true },
  cancelLabel: { type: String, required: true },
  /** What confirming does, when the label alone does not say it. */
  confirmTip: { type: String, default: "" },
  icon: { type: String, default: "delete" },
  /** Milliseconds the question waits, unattended, before it withdraws. 0 keeps it until answered. */
  timeout: { type: Number, default: 7000 },
});
const emit = defineEmits(["confirm", "cancel"]);

// The words stay as they were while the question fades out, after its view has let go of them.
const shown = reactive({ message: "", confirmLabel: "", cancelLabel: "", confirmTip: "" });
watchEffect(() => {
  if (!props.open) return;
  Object.assign(shown, { message: props.message, confirmLabel: props.confirmLabel, cancelLabel: props.cancelLabel, confirmTip: props.confirmTip });
});

const askId = `bz-confirm-${Math.random().toString(36).slice(2, 9)}`;
const box = ref(null);
const cancelButton = ref(null);
let timer = 0, focused = false, hovered = false, returnTo = null;

function arm() {
  clearTimeout(timer);
  if (!props.open || focused || hovered || !props.timeout) return;
  timer = setTimeout(() => emit("cancel"), props.timeout);
}
function focusIn() { focused = true; arm(); }
function focusOut(event) { focused = Boolean(box.value?.contains(event.relatedTarget)); arm(); }
function hover(on) { hovered = on; arm(); }
function onKey(event) { if (event.key === "Escape") emit("cancel"); }

watch(() => props.open, async (open, was) => {
  if (open && !was) {
    returnTo = document.activeElement;
    document.addEventListener("keydown", onKey);
    await nextTick();
    cancelButton.value?.focus();
    arm();
    return;
  }
  if (!open && was) {
    clearTimeout(timer);
    focused = hovered = false;
    document.removeEventListener("keydown", onKey);
    // Back to the control that asked, if it is still there and focus has not gone elsewhere.
    const active = document.activeElement;
    const here = !active || active === document.body || Boolean(box.value?.contains(active));
    if (here && returnTo?.isConnected) returnTo.focus();
    returnTo = null;
  }
}, { immediate: true });

onBeforeUnmount(() => {
  clearTimeout(timer);
  document.removeEventListener("keydown", onKey);
});
</script>

<style scoped>
.bz-confirm {
  position: fixed;
  right: max(var(--bz-space-5), env(safe-area-inset-right));
  bottom: max(var(--bz-space-5), env(safe-area-inset-bottom));
  z-index: var(--bz-z-toast);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bz-space-3);
  box-sizing: border-box;
  max-width: min(calc(var(--bz-measure) * 0.7), calc(100vw - 2 * var(--bz-space-4)));
  padding: var(--bz-space-3) var(--bz-space-4);
  background: var(--bz-panel);
  border: 1px solid var(--bz-border-strong);
  border-radius: var(--bz-r);
  box-shadow: var(--bz-shadow-lg);
  color: var(--bz-fg);
}
.bz-confirm__icon {
  color: var(--bz-danger);
}
.bz-confirm__ask {
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  color: var(--bz-fg);
  font-size: var(--bz-type-body);
  line-height: var(--bz-leading-body);
}
/* The answers sit under the question, so it reads in a line or two at any width. */
.bz-confirm__actions {
  flex: 1 0 100%;
  display: flex;
  justify-content: flex-end;
  gap: var(--bz-space-2);
}
.bz-confirm-enter-active,
.bz-confirm-leave-active {
  transition:
    opacity var(--bz-dur-base) var(--bz-ease-out),
    transform var(--bz-dur-base) var(--bz-ease-out);
}
.bz-confirm-enter-from,
.bz-confirm-leave-to {
  opacity: 0;
  transform: translateY(var(--bz-space-2));
}
</style>
