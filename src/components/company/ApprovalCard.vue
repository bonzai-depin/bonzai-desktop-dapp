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
      <li v-if="card.undo"><span class="material-symbols-outlined" aria-hidden="true">{{ card.undo === "yes" ? "edit_note" : "block" }}</span><span>{{ t(card.undo === "yes" ? "companyScreen.approvalCanChange" : "companyScreen.approvalCannotUndo") }}</span></li>
      <li><span class="material-symbols-outlined" aria-hidden="true">{{ card.leaves ? "upload" : "devices" }}</span><span>{{ leavesText }}</span></li>
    </ul>
    <!-- A draft a model prepared cites the records its values come from, or says none does. -->
    <CompanySourced v-if="sent" :numbers="sources" :sent="sent" @open="$emit('open-cited', $event)" />
    <!-- What the model was given when it prepared this action: the owner opens it from the draft. -->
    <CompanyContextSent v-if="sent" :sent="sent" />
    <slot />
    <footer class="approval-card__decide">
      <p v-for="line in missingText" :key="line" class="approval-card__missing" role="status">{{ line }}</p>
      <p v-if="!missingText.length && card.once && (card.act || card.leaves || card.undo === 'no')" class="approval-card__note">{{ t("companyScreen.approvalOnceNote") }}</p>
      <p v-if="error" class="approval-card__error" role="alert">{{ error }}</p>
      <template v-if="denying">
        <label class="approval-card__reason"><span>{{ t("companyScreen.approvalReason") }}</span><textarea v-model="reason" rows="3" maxlength="1000" :disabled="busy" /></label>
        <div class="approval-card__buttons">
          <button v-tip="t(busy ? 'companyScreen.approvalWaitStep' : reason.trim() ? 'companyScreen.approvalDenyTip' : 'companyScreen.approvalReasonFirst')" type="button" class="bz-btn bz-btn--destructive" :disabled="busy || !reason.trim()" @click="$emit('deny', reason.trim())">{{ t("companyScreen.approvalConfirmDeny") }}</button>
          <button type="button" class="bz-btn bz-btn--ghost" @click="denying = false">{{ t("companyScreen.approvalCancel") }}</button>
        </div>
      </template>
      <div v-else class="approval-card__buttons">
        <button v-tip="onceTipText" type="button" class="bz-btn bz-btn--primary" :disabled="!!why" @click="$emit('allow', 'once')">
          <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ t(busy ? "companyScreen.approvalSaving" : "companyScreen.approvalAllowOnce") }}
        </button>
        <button v-if="card.forTask" v-tip="taskTipText" type="button" class="bz-btn bz-btn--ghost" :disabled="!!why" @click="$emit('allow', 'task')">{{ t("companyScreen.approvalAllowTask") }}</button>
        <button v-tip="t(busy ? 'companyScreen.approvalWaitStep' : 'companyScreen.approvalDenyTip')" type="button" class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="denying" @click="denying = true">{{ t("companyScreen.approvalDeny") }}</button>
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
 * where it differs from running the action. Both are keys of the company screen catalog (screen-company.js).
 */
import CompanyContextSent from "./CompanyContextSent.vue";
import CompanySourced from "./CompanySourced.vue";
import { computed, ref } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";

const props = defineProps({
  card: { type: Object, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: "" },
  blocked: { type: String, default: "" },
  onceTip: { type: String, default: "" },
  // The list of what the model call that prepared this action was given (contextSelection.js `sentList`).
  sent: { type: Object, default: null },
  // The numbers of the items in `sent` the action's values come from, as its step recorded them.
  sources: { type: Array, default: null },
});
defineEmits(["allow", "deny", "open-cited"]);
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
// A view shows one card per action and keys it by the action, so a reason being typed survives a refresh of the card.
const denying = ref(false), reason = ref("");

// What a waiting action lacks of what its row in the fact table requires (shared/actionFacts.js), as catalog keys.
const MISSING = {
  amount: "companyScreen.approvalNoAmount",
  currency: "companyScreen.approvalNoCurrency",
  recipient: "companyScreen.approvalNoRecipient",
  recipients: "companyScreen.approvalNoRecipients",
  text: "companyScreen.approvalNoText",
  charge: "companyScreen.approvalNoCharge",
  customer: "companyScreen.approvalNoCustomer",
  invoice: "companyScreen.approvalNoInvoice",
  record: "companyScreen.approvalNoRecord",
  job: "companyScreen.approvalNoJob",
  figures: "companyScreen.approvalNoFigure",
};
const missingText = computed(() => (props.card.missing || []).map((m) => t(MISSING[m] || MISSING.figures)));
const leavesText = computed(() => !props.card.leaves ? t("companyScreen.approvalNothingLeaves")
  : props.card.leaves.to ? t("companyScreen.approvalLeavesTo", { to: props.card.leaves.to }) : t("companyScreen.approvalLeaves"));
// Why Allow is not available now, as a catalog key; empty when it is.
const why = computed(() => props.card.missing?.length ? MISSING[props.card.missing[0]] || MISSING.figures
  : props.blocked || (props.busy ? "companyScreen.approvalWaitStep" : ""));
const onceTipText = computed(() => t(why.value || props.onceTip || "companyScreen.approvalOnceTip"));
const taskTipText = computed(() => t(why.value || "companyScreen.approvalTaskTip"));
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
