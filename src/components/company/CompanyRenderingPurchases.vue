<template>
  <section v-if="items.length || searching" class="purchases" :aria-label="ui('Rendering purchases')">
    <!-- Weighing a production asks peers and reads a quote on chain: said while it runs, gone when it ends. -->
    <p v-if="searching" class="purchase__note purchases__searching" role="status"><span class="material-symbols-outlined" aria-hidden="true">travel_explore</span>{{ ui('Looking for a provider for the shots left…') }}</p>
    <article v-for="item in items" :key="item.action.id" class="purchase">
      <header class="purchase__head">
        <span class="material-symbols-outlined" aria-hidden="true">{{ item.toFund ? 'account_balance_wallet' : 'shopping_cart' }}</span>
        <div class="purchase__title">
          <h4>{{ ui(item.toFund ? 'Approved: fund the rendering of {count} [[count|one=shot|other=shots]]' : 'Buy the rendering of {count} [[count|one=shot|other=shots]]', { count: item.need.batch.shots.length }) }}</h4>
          <p>{{ ui('The {left} [[left|one=shot|other=shots]] left would take {time} on this device, over your limit of {limit}.', { left: item.need.shotsLeft, time: span(item.need.estimateSeconds), limit: span(limit * 60) }) }}</p>
        </div>
      </header>
      <!-- A purchase to decide is an approval card like any other: its effect, every figure, what leaves, Allow once or Deny. -->
      <ApprovalCard v-if="!item.toFund" :card="purchaseCard(item.need, item.figures, i18n.state.locale)" :busy="busy" :error="errors[item.action.id] || ''"
        :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'" once-tip="companyScreen.approvalPurchaseTip"
        @allow="decide(item, 'approve')" @deny="decide(item, 'dismiss', $event)">
        <template #args><dl class="purchase__figures"><div v-for="f in figureRows(item.need)" :key="f.label" class="purchase__figure"><dd><b v-if="f.metric != null" class="bz-metric">{{ f.metric }}</b>{{ f.metric != null && f.text ? ' ' : '' }}{{ f.text }}</dd><dt>{{ ui(f.label) }}</dt></div></dl></template>
        <template #leaves><div class="purchase__leaves"><h5>{{ ui('What leaves this device') }}</h5><ul><li v-for="shot in item.need.batch.shots" :key="shot">{{ leavesOf(item.need, shot) }}</li></ul><p class="purchase__note">{{ ui('One request of {size}, with the job terms you write when you fund it.', { size: size(item.need.batch.requestBytes) }) }}</p></div></template>
        <label v-if="!ownerKnown" class="purchase__field"><span>{{ ui('Your name, for the log') }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="name" /></label>
        <p v-if="!wallet" class="purchase__note">{{ ui('No wallet is connected: approving records your decision, and funding the job will need a wallet.') }}</p>
      </ApprovalCard>
      <template v-else>
        <dl class="purchase__figures"><div v-for="f in figureRows(item.need)" :key="f.label" class="purchase__figure"><dd><b v-if="f.metric != null" class="bz-metric">{{ f.metric }}</b>{{ f.metric != null && f.text ? ' ' : '' }}{{ f.text }}</dd><dt>{{ ui(f.label) }}</dt></div></dl>
        <div class="purchase__leaves"><h5>{{ ui('What leaves this device') }}</h5><ul><li v-for="shot in item.need.batch.shots" :key="shot">{{ leavesOf(item.need, shot) }}</li></ul><p class="purchase__note">{{ ui('One request of {size}, with the job terms you write when you fund it.', { size: size(item.need.batch.requestBytes) }) }}</p></div>
        <p v-if="!wallet" class="purchase__note">{{ ui('No wallet is connected: connect one to fund this job. Nothing is paid until you confirm it in your wallet.') }}</p>
        <p v-if="looking === item.action.id" class="purchase__note" role="status">{{ ui('Looking for the provider on the network…') }}</p>
        <p v-if="errors[item.action.id]" class="purchase__error" role="alert">{{ errors[item.action.id] }}</p>
        <div class="purchase__actions">
          <button v-if="wallet" v-tip="ui(busy ? 'Wait for the current step to finish.' : 'Opens the funding of this job at the provider, offer and price you approved.')" class="bz-btn bz-btn--primary" :disabled="busy" @click="fund(item)">{{ ui('Fund this job') }}</button>
          <button v-else v-tip="ui('Connects the wallet that will fund this job.')" class="bz-btn bz-btn--primary" :disabled="busy" @click="connect">{{ ui('Connect a wallet') }}</button>
        </div>
      </template>
    </article>
    <SmartAgentHireModal v-if="funding" :agent="funding.agent" :company-id="companyId" :execution="funding.execution" :funding="funding.terms" @hired="funded" @close="funding = null" />
  </section>
</template>
<script setup>
/**
 * The rendering purchases of a production team, where its owner decides them: in the studio beside the
 * production, and in the Review inbox. Every figure is the proposal's own, built by code; Approve sends
 * those figures back, so an approval holds only for what was on the screen. An approved purchase is
 * funded here at the provider, offer, token and price approved, and the job it funded is recorded.
 */
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import ApprovalCard from "./ApprovalCard.vue";
import SmartAgentHireModal from "../SmartAgentHireModal.vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";
import { operationError, operationText } from "../../i18n/operations.js";
import { checkNeed, shownFigures } from "../../shared/renderingProposal.js";
import { purchaseCard } from "../../services/company/approvalCard.js";
import { decide as decideAction, marketProposals, onBriefChanged, recordFunding } from "../../services/company/teamBrief.js";
import { onSearching, searchingFor } from "../../services/company/providerSearch.js";
import { web3Service } from "../../services/web3.service.js";
import { requestConnection } from "../../services/connectionDialog.service.js";

const props = defineProps({ companyId: { type: String, required: true }, productionKey: { type: String, default: "" } });
const emit = defineEmits(["count"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const data = ref({ proposals: [], toFund: [], limit: null }), busy = ref(false), looking = ref(""), funding = ref(null);
const errors = reactive({});
const owner = ref("");
try { owner.value = localStorage.getItem("bz.owner.name") || ""; } catch { /* private mode */ }
watch(owner, (v) => { try { localStorage.setItem("bz.owner.name", v); } catch { /* private mode */ } });
const ownerKnown = ref(!!owner.value.trim());
const wallet = computed(() => web3Service.state.walletAddress);
const limit = computed(() => data.value.limit);

// A proposal shows only with every figure: one that fails the main process's own check, or has no limit, cannot be approved.
const figuresOf = (need) => { try { checkNeed(need); return limit.value > 0 ? shownFigures(need, limit.value) : null; } catch { return null; } };
const items = computed(() => [...data.value.proposals.map((action) => ({ action, toFund: false })), ...data.value.toFund.map((action) => ({ action, toFund: true }))]
  .map((item) => ({ ...item, need: item.action.payload?.need }))
  .filter((item) => item.need?.batch && item.need?.provider && item.need?.price && (!props.productionKey || item.need.productionKey === props.productionKey))
  .map((item) => ({ ...item, figures: figuresOf(item.need) })));
watch(() => items.value.filter((i) => !i.toFund).length, (n) => emit("count", n), { immediate: true });

let revision = 0;
async function load() {
  const at = ++revision;
  try { const next = await marketProposals(props.companyId); if (at === revision) data.value = { proposals: next?.proposals || [], toFund: next?.toFund || [], limit: next?.limit ?? null }; }
  catch { if (at === revision) data.value = { proposals: [], toFund: [], limit: null }; }
}
watch(() => props.companyId, load, { immediate: true });
let stop = onBriefChanged(props.companyId, load);
watch(() => props.companyId, (id) => { stop?.(); stop = onBriefChanged(id, load); });
// Whether a provider is being looked for now, for this production (or any of the team's, in the Review inbox).
const searchTick = ref(0);
const searching = computed(() => (searchTick.value, searchingFor(props.companyId, props.productionKey)));
const stopSearching = onSearching(() => { searchTick.value++; });
onBeforeUnmount(() => { revision++; stop?.(); stopSearching(); });

const number = (value, options) => new Intl.NumberFormat(i18n.state.locale, options).format(value);
const seconds = (value) => number(Math.round(Number(value) || 0), { style: "unit", unit: "second", unitDisplay: "narrow" });
function span(total) {
  const minutes = Math.max(1, Math.round((Number(total) || 0) / 60));
  return minutes < 60 ? number(minutes, { style: "unit", unit: "minute", unitDisplay: "short" })
    : ui("{hours} h {minutes} min", { hours: number(Math.floor(minutes / 60)), minutes: String(minutes % 60).padStart(2, "0") });
}
const size = (bytes) => bytes >= 1e6 ? number(bytes / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 }) : number(Math.max(1, Math.round(bytes / 1e3)), { style: "unit", unit: "kilobyte" });
// Every figure the owner approves, value over its label: the provider, the price as posted, the shots, the times.
const figureRows = (need) => [
  { label: "Provider", text: need.provider.name },
  { label: "Price as posted", metric: need.price.amount, text: need.price.symbol },
  { label: "Shots in this job", metric: need.batch.shots.length },
  { label: "Per shot, measured here", metric: seconds(need.perShotSeconds) },
  { label: "Per shot, stated by the provider", metric: seconds(need.provider.secondsPerShot) },
];
function leavesOf(need, shot) {
  const frame = need.leaves.find((l) => l.shot === shot && l.what === "frame"), prompt = need.leaves.find((l) => l.shot === shot && l.what === "prompt");
  return ui("Shot {n}: its frame as a JPEG of {size}, and its motion prompt of {chars} characters", { n: shot + 1, size: size(frame?.bytes || 0), chars: prompt?.chars || 0 });
}

async function run(id, fn) {
  if (busy.value) return;
  busy.value = true; errors[id] = "";
  try { await fn(); } catch (error) { errors[id] = operationError(error, i18n.state.locale); } finally { busy.value = false; }
}
// Allowed, the decision carries the figures on the screen; denied, it carries the owner's reason.
const decide = (item, decision, reason = "") => run(item.action.id, async () => {
  await decideAction(props.companyId, { id: item.action.id, decision, confirmed: true, decidedBy: owner.value, ...(decision === "approve" ? { shown: JSON.parse(JSON.stringify(item.figures)) } : { reason }) });
  ownerKnown.value = true; await load();
});
const connect = () => requestConnection();
// Funding reaches the network: finding the provider is said while it runs, and nothing is paid before the wallet confirms.
const fund = (item) => run(item.action.id, async () => {
  const terms = item.action.result?.funding;
  if (!terms) throw new Error("Only an approved purchase is funded here.");
  looking.value = item.action.id;
  try {
    const [{ approvedProvider, batchExecution, defaultMarketDeps }, { discoverWorkers }] = await Promise.all([import("../../services/company/renderingMarket.js"), import("../../services/agentWorkers.service.js")]);
    const worker = await approvedProvider(terms, discoverWorkers);
    if (!worker) throw new Error("The provider you approved is not reachable now. Try again later.");
    const execution = await batchExecution(terms, await defaultMarketDeps());
    funding.value = { action: item.action, terms, execution,
      agent: { id: worker.key, peerId: worker.peerId, offer: worker.grant.offer, name: worker.grant.name, chainId: worker.grant.chainId, contractAddress: worker.grant.collection, tokenId: worker.grant.tokenId, tokenAddress: worker.identity?.token } };
  } finally { looking.value = ""; }
});
async function funded(result) {
  const current = funding.value;
  if (!current || !result?.jobId || !result?.txHash) return;
  try { await recordFunding(props.companyId, { id: current.action.id, jobId: String(result.jobId), txHash: result.txHash }); await load(); }
  catch (error) { errors[current.action.id] = operationError(error, i18n.state.locale); }
}
</script>
<style scoped>
.purchases, .purchases * { box-sizing: border-box; }
/* Purchases sit a section apart from what came before; each is a group, its figures items. */
.purchases { display: grid; gap: var(--bz-space-6); min-width: 0; margin-top: var(--bz-space-6); }
.purchase { display: grid; gap: var(--bz-space-5); min-width: 0; padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border); color: var(--bz-fg); }
.purchase :is(h4, h5, p, dl, dd, ul) { margin: 0; }
.purchase__head { display: flex; align-items: start; gap: var(--bz-space-3); }
.purchase__head > .material-symbols-outlined { flex-shrink: 0; font-size: var(--bz-type-24); color: var(--bz-warning); }
.purchase__title { display: grid; gap: var(--bz-space-2); min-width: 0; }
.purchase h4 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.purchase__title p, .purchase__note { max-width: var(--bz-measure); color: var(--bz-fg-mid); }
/* The search for a provider, said while it runs: one quiet line, its icon beside it. */
.purchases__searching { display: flex; align-items: center; gap: var(--bz-space-2); margin: 0; }
.purchases__searching > .material-symbols-outlined { flex-shrink: 0; font-size: var(--bz-type-20); color: var(--bz-accent); }
.purchase__error { max-width: var(--bz-measure); color: var(--bz-danger); overflow-wrap: anywhere; }
/* Figures side by side, no frame and no rule between them (a rule would start a wrapped row): the value over its label. */
.purchase__figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-6); }
.purchase__figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; }
.purchase__figure dd { color: var(--bz-fg); overflow-wrap: anywhere; }
.purchase__figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); white-space: nowrap; }
.purchase__figure dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.purchase__leaves { display: grid; gap: var(--bz-space-2); min-width: 0; }
.purchase h5 { font-family: var(--bz-font-body); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-regular); }
.purchase ul { display: grid; gap: var(--bz-space-1); padding-inline-start: var(--bz-space-5); max-height: 240px; overflow: auto; overflow-wrap: anywhere; }
.purchase__field { display: grid; gap: var(--bz-space-2); max-width: 360px; color: var(--bz-fg-mid); font-size: var(--bz-type-label); }
.purchase__field input { min-width: 0; padding: var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); background: var(--bz-canvas); color: var(--bz-fg); font: inherit; }
.purchase__actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); }
.purchase :is(.bz-btn, input):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
</style>
