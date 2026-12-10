<template>
  <article class="approval-card" data-i18n-skip>
    <p class="approval-card__effect">{{ card.effect }}</p>
    <!-- The exact arguments, as the agent gave them. A view with its own figures (a purchase) puts them here. -->
    <slot name="args">
      <dl v-if="card.args.length" class="approval-card__args">
        <div v-for="(arg, index) in card.args" :key="index">
          <dt :class="{ 'approval-card__key': arg.key }">{{ arg.label }}</dt>
          <dd>{{ arg.value }}</dd>
        </div>
      </dl>
    </slot>
    <!-- What leaves, listed by a view that knows it item by item (a purchase's shots), before the facts that sum it up. -->
    <slot name="leaves" />
    <ul class="approval-card__facts">
      <li v-if="card.undo"><span class="material-symbols-outlined" aria-hidden="true">{{ card.undo === "yes" ? "edit_note" : "block" }}</span><span>{{ ui(card.undo === "yes" ? "Can be changed afterwards" : "Cannot be undone") }}</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">{{ card.leaves ? "upload" : "devices" }}</span><span>{{ leavesText }}</span></li>
    </ul>
    <slot />
    <footer class="approval-card__decide">
      <p v-for="line in missingText" :key="line" class="approval-card__missing" role="status">{{ line }}</p>
      <p v-if="!missingText.length && card.once && (card.act || card.leaves || card.undo === 'no')" class="approval-card__note">{{ ui("Allowed once each time: it leaves this device or cannot be undone.") }}</p>
      <p v-if="error" class="approval-card__error" role="alert">{{ error }}</p>
      <template v-if="denying">
        <label class="approval-card__reason"><span>{{ ui("Your reason, read by the team") }}</span><textarea v-model="reason" rows="3" maxlength="1000" :disabled="busy" /></label>
        <div class="approval-card__buttons">
          <button v-tip="ui(busy ? 'Wait for the current step to finish.' : reason.trim() ? 'Stops this action. The team reads your reason.' : 'Write your reason first.')" type="button" class="bz-btn bz-btn--destructive" :disabled="busy || !reason.trim()" @click="$emit('deny', reason.trim())">{{ ui("Confirm denial") }}</button>
          <button type="button" class="bz-btn bz-btn--ghost" @click="denying = false">{{ ui("Cancel") }}</button>
        </div>
      </template>
      <div v-else class="approval-card__buttons">
        <button v-tip="ui(why || onceTip || 'Runs this action once. The next one asks you again.')" type="button" class="bz-btn bz-btn--primary" :disabled="!!why" @click="$emit('allow', 'once')">
          <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ busy ? ui("Saving…") : ui("Allow once") }}
        </button>
        <button v-if="card.forTask" v-tip="ui(why || 'Lets the team repeat this kind of action in this task without asking again. Only for work that stays here and can be changed.')" type="button" class="bz-btn bz-btn--ghost" :disabled="!!why" @click="$emit('allow', 'task')">{{ ui("Allow for this task") }}</button>
        <button v-tip="ui(busy ? 'Wait for the current step to finish.' : 'Stops this action. The team reads your reason.')" type="button" class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="denying" @click="denying = true">{{ ui("Deny") }}</button>
      </div>
    </footer>
  </article>
</template>
<script setup>
/**
 * The one approval card of every waiting action, whatever its source (see approvalCard.js): its effect in one
 * sentence, its exact arguments, whether it can be undone and what leaves the device, then Allow once, Allow for
 * this task (internal, reversible work only) and Deny with a reason. While a figure is missing, nothing can be
 * allowed. `blocked` names another reason to wait (a name to write first); `onceTip` says what allowing does
 * where it differs from running the action.
 */
import { computed, ref } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";

const props = defineProps({
  card: { type: Object, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: "" },
  blocked: { type: String, default: "" },
  onceTip: { type: String, default: "" },
});
defineEmits(["allow", "deny"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
// A view shows one card per action and keys it by the action, so a reason being typed survives a refresh of the card.
const denying = ref(false), reason = ref("");

const MISSING = {
  amount: "This payment has no amount: it cannot be allowed.",
  recipient: "This message has no recipient: it cannot be allowed.",
  figures: "A figure of this proposal is missing: it cannot be allowed.",
};
const missingText = computed(() => (props.card.missing || []).map((m) => ui(MISSING[m] || MISSING.figures)));
const leavesText = computed(() => !props.card.leaves ? ui("Nothing leaves this device.")
  : props.card.leaves.to ? ui("Leaves this device for {to}: what is shown above.", { to: props.card.leaves.to }) : ui("Leaves this device: what is shown above."));
// Why Allow is not available now, in the source language of the tooltip; empty when it is.
const why = computed(() => props.card.missing?.length ? MISSING[props.card.missing[0]] || MISSING.figures
  : props.blocked || (props.busy ? "Wait for the current step to finish." : ""));
</script>
<style scoped>
.approval-card { display: grid; gap: var(--bz-space-5); min-width: 0; overflow-wrap: anywhere; }
.approval-card__effect { margin: 0; max-width: 64ch; color: var(--bz-fg); font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-body) var(--bz-font-body); }
.approval-card__args { display: grid; gap: var(--bz-space-4); margin: 0; }
.approval-card__args > div { display: grid; grid-template-columns: minmax(96px, 160px) minmax(0, 1fr); gap: var(--bz-space-5); }
.approval-card__args dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); padding-top: 2px; }
.approval-card__args dd { margin: 0; min-width: 0; color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); white-space: pre-wrap; }
.approval-card__key { font-family: var(--bz-font-mono); }
.approval-card__facts { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--bz-space-3) var(--bz-space-6); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.approval-card__facts li { display: flex; align-items: flex-start; gap: var(--bz-space-2); min-width: 0; }
.approval-card__facts .material-symbols-outlined { font-size: var(--bz-type-body); line-height: var(--bz-leading-label); }
/* The decision closes the card under a hairline, on the page's own ground. */
.approval-card__decide { display: grid; justify-items: start; gap: var(--bz-space-4); padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.approval-card__buttons { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.approval-card__note, .approval-card__missing, .approval-card__error { margin: 0; max-width: 64ch; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.approval-card__note { color: var(--bz-fg-mid); }
.approval-card__missing { color: var(--bz-warning); }
.approval-card__error { color: var(--bz-danger); }
.approval-card__reason { display: grid; gap: var(--bz-space-2); width: 100%; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.approval-card__reason textarea { padding: var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-canvas); color: var(--bz-fg); font: inherit; line-height: var(--bz-leading-body); resize: vertical; }
@media (max-width: 700px) {
  .approval-card__args > div { grid-template-columns: minmax(0, 1fr); gap: var(--bz-space-1); }
}
</style>
