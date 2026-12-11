<template>
  <article ref="root" class="approval-card" data-i18n-skip>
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
      <!-- The record this save writes holds a value the records disagree on (review 32): saving it settles nothing. -->
      <li v-if="disputedText" class="approval-card__disputed"><span class="material-symbols-outlined" aria-hidden="true">rule</span><span>{{ disputedText }}</span></li>
      <!-- A profile that bills as another SIREN changes the register this team reads (review 34). -->
      <li v-for="(line, i) in registerText" :key="`register-${i}`" class="approval-card__disputed approval-card__register"><span class="material-symbols-outlined" aria-hidden="true">account_tree</span><span>{{ line }}</span></li>
    </ul>
    <!-- A draft a model prepared cites the records its values come from, or says none does. -->
    <CompanySourced v-if="sent" :numbers="sources" :sent="sent" @open="$emit('open-cited', $event)" />
    <!-- What the model was given when it prepared this action: the owner opens it from the draft. -->
    <CompanyContextSent v-if="sent" :sent="sent" @open="$emit('open-cited', $event)" />
    <slot />
    <footer class="approval-card__decide">
      <p v-for="line in missingText" :key="line" class="approval-card__missing" role="status">{{ line }}</p>
      <p v-if="!missingText.length && card.once && (card.act || card.leaves || card.undo === 'no')" class="approval-card__note">{{ t("companyScreen.approvalOnceNote") }}</p>
      <!-- A standing approval is allowed for its scope, and says where it is stopped: nothing about once. -->
      <p v-if="!missingText.length && card.standing" class="approval-card__note">{{ t("companyScreen.approvalStandingNote") }}</p>
      <p v-if="error" class="approval-card__error" role="alert">{{ error }}</p>
      <template v-if="denying">
        <!-- The reason is required: the line under it says why Confirm is off, and is read with the field and the button. -->
        <label class="approval-card__reason"><span>{{ t("companyScreen.approvalReason") }}</span><textarea ref="reasonField" v-model="reason" rows="3" maxlength="1000" required aria-required="true" :aria-describedby="hintId" :disabled="busy" /></label>
        <p :id="hintId" class="approval-card__note">{{ denyHint }}</p>
        <div class="approval-card__buttons">
          <button v-tip="denyHint" type="button" class="bz-btn bz-btn--destructive" :aria-describedby="hintId" :disabled="!!denyWhy" @click="decided('deny', reason.trim())">{{ t("companyScreen.approvalConfirmDeny") }}</button>
          <button v-tip="t('companyScreen.approvalCancelTip')" type="button" class="bz-btn bz-btn--ghost" @click="cancelDeny">{{ t("companyScreen.approvalCancel") }}</button>
        </div>
      </template>
      <div v-else class="approval-card__buttons">
        <button v-tip="onceTipText" type="button" class="bz-btn bz-btn--primary" :disabled="!!why" @click="decided('allow', card.standing ? 'standing' : 'once')">
          <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ t(busy ? "companyScreen.approvalSaving" : card.standing ? "companyScreen.approvalAllowStanding" : "companyScreen.approvalAllowOnce") }}
        </button>
        <button v-if="card.forTask" v-tip="taskTipText" type="button" class="bz-btn bz-btn--ghost" :disabled="!!why" @click="decided('allow', 'task')">{{ t("companyScreen.approvalAllowTask") }}</button>
        <!-- Deny waits for what the decision is recorded under (a name), like Allow; only the reason is asked after it. -->
        <button ref="denyButton" v-tip="denyTip" type="button" class="bz-btn bz-btn--ghost" :disabled="busy || !!blocked" :aria-expanded="denying" @click="openDeny">{{ t("companyScreen.approvalDeny") }}</button>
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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";
import { FACT_KEYS } from "../../services/company/registerPresentation.js";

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
const emit = defineEmits(["allow", "deny", "open-cited"]);
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
// A view shows one card per action and keys it by the action, so a reason being typed survives a refresh of the card.
const denying = ref(false), reason = ref("");

// What a waiting action lacks of what its row in the fact table requires (shared/actionFacts.js), as catalog keys.
const MISSING = {
  amount: "companyScreen.approvalNoAmount",
  far: "companyScreen.approvalDayFar",
  slotPast: "companyScreen.approvalSlotPast",
  currency: "companyScreen.approvalNoCurrency",
  recipient: "companyScreen.approvalNoRecipient",
  recipients: "companyScreen.approvalNoRecipients",
  text: "companyScreen.approvalNoText",
  charge: "companyScreen.approvalNoCharge",
  customer: "companyScreen.approvalNoCustomer",
  invoice: "companyScreen.approvalNoInvoice",
  record: "companyScreen.approvalNoRecord",
  job: "companyScreen.approvalNoJob",
  price: "companyScreen.approvalNoPrice",
  transaction: "companyScreen.approvalNoTransaction",
  wallet: "companyScreen.approvalNoWallet",
  figures: "companyScreen.approvalNoFigure",
  // What the owner sets on the page of a prepared action (the briefs): a day to come, a flagged text read.
  date: "companyScreen.approvalNoDate",
  read: "companyScreen.approvalReadFirst",
  // A week with no work order left in it; a quote changed since the client agreed to it; a request with no site.
  week: "companyScreen.approvalWeekEmpty",
  changed: "companyScreen.approvalQuoteChanged",
  site: "companyScreen.approvalNoSite",
  checked: "companyScreen.approvalCheckListFirst",
  // Two arguments that say the same amount with different figures (card.amounts, as the owner reads them).
  amounts: "companyScreen.approvalAmountsDisagree",
  // The figure an executor would send cannot be read as written; an executor that moves money reads none (review 28).
  amountUnreadable: "companyScreen.approvalAmountUnreadable",
  amountReader: "companyScreen.approvalNoAmountReader",
  // Two currencies that disagree where the executor reads one; a payment, charge or refund of 0 (review 30).
  currencies: "companyScreen.approvalCurrenciesDisagree",
  amountZero: "companyScreen.approvalAmountZero",
  // A line names a tax rate or code and no tax amount: the accounting software would add tax to the amount shown.
  taxAmount: "companyScreen.approvalTaxAmountNeeded",
};
const missingLine = (m) => m === "amounts"
  ? t(MISSING.amounts, { first: props.card.amounts?.[0] || "?", second: props.card.amounts?.slice(1).join(", ") || "?" })
  : t(MISSING[m] || MISSING.figures);
const missingText = computed(() => (props.card.missing || []).map(missingLine));
// Each disputed fact as the register names it: its subject, then the fact in the owner's language.
const disputedText = computed(() => {
  const facts = (props.card.disputes || []).map((d) => `${d.subject} · ${Object.hasOwn(FACT_KEYS, d.fact) ? t(FACT_KEYS[d.fact]) : d.fact}`);
  return facts.length ? t("companyScreen.approvalDisputed", { facts: facts.join(", ") }) : "";
});
// What a new issuer SIREN does to the register: the teams it joins, the questions it closes, the register it leaves.
const listed = (values) => new Intl.ListFormat(i18n.state.locale, { type: "conjunction" }).format(values);
const registerText = computed(() => {
  const r = props.card.register;
  if (!r) return [];
  const out = [];
  if (r.joins?.length) out.push(t("companyScreen.approvalRegisterJoins", { teams: listed(r.joins) }));
  if (r.closes > 0) out.push(i18n.tc("companyScreen.approvalRegisterCloses", r.closes, { count: new Intl.NumberFormat(i18n.state.locale).format(r.closes), teams: listed(r.leaves || []) }));
  else if (r.leaves?.length) out.push(t("companyScreen.approvalRegisterLeaves", { teams: listed(r.leaves) }));
  if (!out.length) out.push(t("companyScreen.approvalRegisterSiren", { from: r.from || t("companyScreen.approvalRegisterNone"), to: r.to || t("companyScreen.approvalRegisterNone") }));
  return out;
});
const leavesText = computed(() => !props.card.leaves ? t("companyScreen.approvalNothingLeaves")
  : props.card.leaves.to ? t("companyScreen.approvalLeavesTo", { to: props.card.leaves.to }) : t("companyScreen.approvalLeaves"));
// Why Allow is not available now, as a catalog key; empty when it is.
const why = computed(() => props.card.missing?.length ? MISSING[props.card.missing[0]] || MISSING.figures
  : props.blocked || (props.busy ? "companyScreen.approvalWaitStep" : ""));
const missingFirst = computed(() => (props.card.missing?.length ? missingLine(props.card.missing[0]) : ""));
const onceTipText = computed(() => missingFirst.value || t(why.value || props.onceTip || "companyScreen.approvalOnceTip"));
const taskTipText = computed(() => missingFirst.value || t(why.value || "companyScreen.approvalTaskTip"));
// Why Confirm denial is off, as a catalog key; empty when it is on.
const denyWhy = computed(() => props.blocked || (props.busy ? "companyScreen.approvalWaitStep" : !reason.value.trim() ? "companyScreen.approvalReasonFirst" : ""));
const denyHint = computed(() => t(denyWhy.value || "companyScreen.approvalDenyTip"));
const denyTip = computed(() => t(props.blocked || (props.busy ? "companyScreen.approvalWaitStep" : "companyScreen.approvalDenyTip")));
const hintId = `approval-card-reason-${++cards}`;

// Focus never falls to the page. Deny opens on its reason, Cancel returns to Deny, and a decision that leaves the
// card standing (an error) comes back to its decision. A card that is gone hands focus to the card that follows it,
// or to the first control left in its place.
const root = ref(null), denyButton = ref(null), reasonField = ref(null);
let held = false, places = [];
const lost = () => !document.activeElement || document.activeElement === document.body;
const firstControl = (el) => el?.querySelector?.(FOCUSABLE) || null;
function openDeny() { denying.value = true; nextTick(() => reasonField.value?.focus()); }
function cancelDeny() { denying.value = false; nextTick(() => denyButton.value?.focus()); }
function decided(kind, value) { held = wanted = true; emit(kind, value); }
// While the decision is saved every button is off: the focus waits for the first one that comes back on.
let wanted = false;
function takeFocus() {
  if (!wanted || !root.value) return;
  if (!lost()) { wanted = false; return; }
  const target = denying.value ? reasonField.value : firstControl(root.value.querySelector(".approval-card__decide"));
  if (target && !target.disabled) { target.focus(); wanted = false; }
}
watch(() => props.busy, (now) => { if (!now) nextTick(takeFocus); });
onMounted(() => { if (handOff && Date.now() - handOff < 2000) { handOff = 0; wanted = true; takeFocus(); } });
onBeforeUnmount(() => {
  if (!held || !root.value || !(lost() || root.value.contains(document.activeElement))) return;
  handOff = Date.now();
  for (let el = root.value.parentElement; el && el !== document.body; el = el.parentElement) places.push(el);
  // No card mounted in its place: the first control of the nearest part of the page still there.
  setTimeout(() => {
    if (!handOff) return;
    handOff = 0;
    if (!lost()) return;
    const place = places.find((el) => el.isConnected && firstControl(el));
    firstControl(place?.querySelector(".approval-card") || place)?.focus();
    places = [];
  });
});
</script>
<script>
// Shared by every card: numbers for the reason hints, and the moment a decided card left holding the focus.
let cards = 0, handOff = 0;
const FOCUSABLE = "button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], summary, [tabindex]:not([tabindex='-1'])";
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
/* A disputed record is said on a line of its own, in the text colour: the warning hue is too light on latte to read. */
.approval-card__disputed { flex-basis: 100%; max-width: 64ch; color: var(--bz-fg); }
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
