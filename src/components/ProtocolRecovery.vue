<template>
  <section class="protocol-recovery" :aria-label="t('protocolRecovery.title')" data-tour="rewards-recovery">
    <h3 class="rewards-section-title"><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>{{ t('protocolRecovery.title') }}</h3>
    <p>{{ t('protocolRecovery.intro') }}</p>
    <div class="recovery-tools">
      <button
        class="bz-btn bz-btn--ghost"
        :disabled="busy || !wallet"
        v-tip="offWallet || t('protocolRecovery.checkTip')"
        @click="load(false)"
      >
        {{ t('protocolRecovery.check') }}
      </button>
      <button
        v-if="more"
        class="bz-btn bz-btn--ghost"
        :disabled="busy"
        v-tip="offBusy || t('protocolRecovery.checkMoreTip')"
        @click="load(true)"
      >
        {{ t('protocolRecovery.checkMore') }}
      </button>
    </div>
    <p v-if="checked && !rows.length && !busy && !error" role="status">
      {{ more ? t('protocolRecovery.noneFoundSoFar') : t('protocolRecovery.noneFound') }}
    </p>
    <div v-for="row in rows" :key="key(row)" class="recovery-row">
      <div>
        <strong>{{ kindLabel(row.kind) }}</strong><small v-if="row.assetId">{{ row.assetId }}</small>
      </div>
      <span>{{ row.amount }} {{ row.symbol }}</span>
      <!-- Each row opens a review; the one filled button is the review's Confirm. -->
      <button
        class="bz-btn bz-btn--sm"
        :disabled="busy"
        v-tip="offBusy || t('protocolRecovery.reviewTip')"
        @click="
          selected = row;
          recipient = wallet;
        "
      >
        {{ row.kind === 'basket' ? t('protocolRecovery.reviewDeposit') : t('protocolRecovery.reviewClaim') }}
      </button>
    </div>
    <form v-if="selected" class="recovery-review" @submit.prevent="claim">
      <p>
        {{
          selected.kind === 'basket'
            ? t('protocolRecovery.depositText', { amount: selected.amount, symbol: selected.symbol })
            : t('protocolRecovery.claimText', { amount: selected.amount, symbol: selected.symbol })
        }}
      </p>
      <label v-if="selected.kind !== 'basket'">{{ t('protocolRecovery.receivingWallet') }}<input v-model="recipient" required placeholder="0x…" /></label>
      <div class="recovery-tools">
        <button class="bz-btn bz-btn--primary" :disabled="busy" v-tip="offBusy || t('protocolRecovery.confirmTip')">
          {{ selected.kind === 'basket' ? t('protocolRecovery.confirmDeposit') : t('protocolRecovery.confirmClaim') }}
        </button>
        <button
          type="button"
          class="bz-btn bz-btn--ghost"
          :disabled="busy"
          v-tip="offBusy || t('protocolRecovery.cancelTip')"
          @click="selected = null"
        >
          {{ t('protocolRecovery.cancel') }}
        </button>
      </div>
    </form>
    <details data-tour="rewards-deadlines">
      <summary>{{ t('protocolRecovery.jobsTitle') }}</summary>
      <p>{{ t('protocolRecovery.jobsIntro') }}</p>
      <div class="recovery-tools">
        <button
          class="bz-btn bz-btn--ghost"
          :disabled="busy || !wallet"
          v-tip="offWallet || t('protocolRecovery.findJobsTip')"
          @click="loadJobs(false)"
        >
          {{ t('protocolRecovery.findJobs') }}
        </button>
        <button
          v-if="jobsMore"
          class="bz-btn bz-btn--ghost"
          :disabled="busy"
          v-tip="offBusy || t('protocolRecovery.moreJobsTip')"
          @click="loadJobs(true)"
        >
          {{ t('protocolRecovery.moreJobs') }}
        </button>
      </div>
      <div v-for="job in jobs" :key="job.id" class="recovery-row">
        <div>
          <small>{{ job.id }}</small>
          <span v-if="job.deadline">{{ t('protocolRecovery.jobDeadline', { date: date(job.deadline * 1000) }) }}</span>
          <span v-else>{{ t('protocolRecovery.jobSettled') }}</span>
        </div>
        <button
          v-if="job.deadline"
          class="bz-btn bz-btn--ghost"
          :disabled="busy || !job.expired"
          v-tip="offBusy || (job.expired ? t('protocolRecovery.finalizeTip') : t('protocolRecovery.finalizeNotYet'))"
          @click="expire(job)"
        >
          {{ t('protocolRecovery.finalize') }}
        </button>
        <button
          class="bz-btn bz-btn--ghost"
          :disabled="busy"
          v-tip="offBusy || t('protocolRecovery.reviewJobTip')"
          @click="reviewRecovered(job)"
        >
          {{ t('protocolRecovery.reviewJob') }}
        </button>
      </div>
    </details>
    <details ref="settlementDetails">
      <summary>{{ t('protocolRecovery.settleTitle') }}</summary>
      <form @submit.prevent="inspectJob">
        <label>{{ t('protocolRecovery.jobId') }}<input v-model="lookupId" required placeholder="0x…" /></label>
        <button class="bz-btn bz-btn--ghost" :disabled="busy || !wallet" v-tip="offWallet || t('protocolRecovery.inspectTip')">
          {{ t('protocolRecovery.inspect') }}
        </button>
      </form>
      <div v-if="settlement" class="recovery-review">
        <p>{{ t('protocolRecovery.originalPayment', { amount: settlement.amount, symbol: settlement.symbol }) }}</p>
        <p class="bz-mono">{{ settlement.id }}</p>
        <div v-if="settlement.hasPendingRoyalties || settlement.hasPendingHolderRewards">
          <p>{{ t('protocolRecovery.routingIntro') }}</p>
          <p v-if="settlement.hasPendingRoyalties">
            {{ t('protocolRecovery.pendingRoyalties', { amount: settlement.pendingRoyalties, symbol: settlement.symbol, date: date(settlement.fallbackAt * 1000) }) }}
          </p>
          <p v-if="settlement.hasPendingHolderRewards">
            {{ t('protocolRecovery.pendingHolder', { amount: settlement.pendingHolderRewards, symbol: settlement.symbol }) }}
          </p>
          <div class="recovery-tools">
            <button
              v-if="settlement.hasPendingRoyalties"
              class="bz-btn"
              :disabled="busy"
              v-tip="offBusy || t('protocolRecovery.forwardRoyaltiesTip')"
              @click="routeFees('routeContribution')"
            >
              {{ t('protocolRecovery.forwardRoyalties') }}
            </button>
            <button
              v-if="settlement.canFallback"
              class="bz-btn bz-btn--ghost"
              :disabled="busy"
              v-tip="offBusy || t('protocolRecovery.fallbackTip')"
              @click="routeFees('distributeContributionFallback')"
            >
              {{ t('protocolRecovery.fallback') }}
            </button>
            <button
              v-if="settlement.hasPendingHolderRewards"
              class="bz-btn bz-btn--ghost"
              :disabled="busy"
              v-tip="offBusy || t('protocolRecovery.forwardHolderTip')"
              @click="routeFees('routeBasketFees')"
            >
              {{ t('protocolRecovery.forwardHolder') }}
            </button>
          </div>
        </div>
        <template v-if="[1, 2, 3, 6].includes(settlement.status)">
          <form
            v-if="settlement.isParty || (settlement.isArbitrator && settlement.canArbitrate)"
            @submit.prevent="settle(settlement.isParty ? 'proposeSettlement' : 'resolveDispute')"
          >
            <label>{{ t('protocolRecovery.workerShare') }}<input v-model.number="workerPercent" type="number" min="0" max="100" step="0.01" required /></label>
            <p>{{ t('protocolRecovery.split', { worker: percent(workerPercent), refund: percent(100 - Number(workerPercent)) }) }}</p>
            <p v-if="settlement.isParty">{{ t('protocolRecovery.proposeNote') }}</p>
            <p v-else>{{ t('protocolRecovery.arbitrateNote') }}</p>
            <!-- Filled unless the other party's split can be accepted below, which is then the one filled button. -->
            <button
              class="bz-btn"
              :class="{ 'bz-btn--primary': !canAccept }"
              :disabled="busy"
              v-tip="offBusy || (settlement.isParty ? t('protocolRecovery.confirmProposalTip') : t('protocolRecovery.confirmArbitrationTip'))"
            >
              {{ settlement.isParty ? t('protocolRecovery.confirmProposal') : t('protocolRecovery.confirmArbitration') }}
            </button>
          </form>
          <div v-if="settlement.proposer !== zeroAddress">
            <p>
              {{ t('protocolRecovery.currentProposal', { worker: percent(settlement.workerBps / 100), refund: percent((10000 - settlement.workerBps) / 100), proposer: settlement.proposer }) }}
            </p>
            <button
              v-if="canAccept"
              class="bz-btn bz-btn--primary"
              :disabled="busy"
              v-tip="offBusy || t('protocolRecovery.acceptTip')"
              @click="settle('acceptSettlement')"
            >
              {{ t('protocolRecovery.accept') }}
            </button>
          </div>
        </template>
        <p v-else>{{ t('protocolRecovery.alreadySettled') }}</p>
      </div>
    </details>
    <details v-if="CONFIG.mintPool.contractAddress">
      <summary>{{ t('protocolRecovery.nativeTitle') }}</summary>
      <form @submit.prevent="poolAction('receiver')">
        <p>{{ t('protocolRecovery.nativeIntro') }}</p>
        <label>{{ t('protocolRecovery.nativeWallet') }}<input v-model="nativeReceiver" required placeholder="0x…" /></label>
        <button class="bz-btn bz-btn--ghost" :disabled="busy || !wallet" v-tip="offWallet || t('protocolRecovery.confirmReceiverTip')">
          {{ t('protocolRecovery.confirmReceiver') }}
        </button>
      </form>
      <form @submit.prevent="poolAction('roll')">
        <p>{{ t('protocolRecovery.rollIntro') }}</p>
        <div class="recovery-tools">
          <label>{{ t('protocolRecovery.closedEpoch') }}<input v-model.number="emptyEpoch" type="number" min="0" required /></label>
          <label>{{ t('protocolRecovery.pool') }}<select v-model.number="emptyPool">
            <option v-for="(name, index) in pools" :key="index" :value="index">{{ name }}</option>
          </select></label>
          <label>{{ t('protocolRecovery.allocation') }}<select v-model="providerSide">
            <option :value="true">{{ t('protocolRecovery.providers') }}</option>
            <option :value="false">{{ t('protocolRecovery.holders') }}</option>
          </select></label>
        </div>
        <button class="bz-btn bz-btn--ghost" :disabled="busy || !wallet" v-tip="offWallet || t('protocolRecovery.rollTip')">
          {{ t('protocolRecovery.roll') }}
        </button>
      </form>
    </details>
    <!-- The view's own sentence; what the network or the wallet said is in its tooltip. -->
    <p
      v-if="error"
      role="alert"
      class="bz-notice bz-notice--danger recovery-error"
      :tabindex="errorDetail ? 0 : undefined"
      v-tip="errorDetail ? { name: t('protocolRecovery.errorDetail'), text: errorDetail } : ''"
    >
      {{ error }}
    </p>
    <details data-tour="rewards-receipts">
      <summary>{{ t('protocolRecovery.receiptsTitle') }} <span>{{ transactions.length }}</span></summary>
      <p>{{ t('protocolRecovery.receiptsIntro') }}</p>
      <div v-for="tx in transactions" :key="tx.originalHash" class="recovery-row">
        <a
          :href="`${network.explorer}/tx/${tx.hash}`"
          target="_blank"
          rel="noopener noreferrer"
          v-tip="t('protocolRecovery.receiptLinkTip')"
        >{{ tx.hash.slice(0, 12) }}…</a>
        <span>{{ statusText(tx.status) }}<small v-if="tx.storageWarning">{{ t('protocolRecovery.storageWarning') }}</small></span>
        <button
          v-if="tx.status === 'pending'"
          class="bz-btn bz-btn--ghost bz-btn--sm"
          :disabled="busy"
          v-tip="offBusy || t('protocolRecovery.checkConfirmationTip')"
          @click="check(tx)"
        >
          {{ t('protocolRecovery.checkConfirmation') }}
        </button>
      </div>
    </details>
  </section>
</template>
<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { ZeroAddress } from "ethers";
import { CONFIG, ECONOMY_NETWORK_KEY } from "../config/web3.config.js";
import { web3Service } from "../services/web3.service.js";
import { useI18n } from "../i18n/index.js";
import {
  discoverPayments,
  discoverRoyalties,
  claimRecovered,
  discoverWalletJobs,
  finalizeExpiredJob,
  setNativeRewardRecipient,
  rollEmptyRewards,
  inspectRecoveryJob,
  settleRecoveryJob,
  routeRecoveryFees,
} from "../services/protocolRecovery.js";
import {
  listTransactions,
  refreshTransaction,
} from "../services/transactionJournal.js";
const { t, date, number } = useI18n();
const network = CONFIG.networks[ECONOMY_NETWORK_KEY],
  wallet = computed(() => web3Service.state.walletAddress);
const settlementDetails = ref(null);
const zeroAddress = ZeroAddress,
  lookupId = ref(""),
  settlement = ref(null),
  workerPercent = ref(50);
const nativeReceiver = ref(""),
  emptyEpoch = ref(0),
  emptyPool = ref(0),
  providerSide = ref(true);
const jobs = ref([]),
  jobsMore = ref(false),
  jobsOffset = ref(0);
const rows = ref([]),
  transactions = ref([]),
  busy = ref(false),
  error = ref(""),
  errorDetail = ref(null),
  checked = ref(false),
  more = ref(false),
  offset = ref(0),
  selected = ref(null),
  recipient = ref("");
let revision = 0;
const key = (r) => `${r.kind}:${r.assetId || ""}:${r.currency}`;
// Why a control is off, said in its tooltip in place of what it does.
const offBusy = computed(() => (busy.value ? t("protocolRecovery.offBusy") : ""));
const offWallet = computed(() => offBusy.value || (wallet.value ? "" : t("protocolRecovery.offWallet")));
const kindLabel = (kind) =>
  kind === "payment"
    ? t("protocolRecovery.kindPayment")
    : kind === "treasury"
      ? t("protocolRecovery.kindTreasury")
      : kind === "basket"
        ? t("protocolRecovery.kindBasket")
        : t("protocolRecovery.kindRoyalty");
// The mint pool's pools, in the contract's order (its pool index).
const pools = computed(() => [
  t("protocolRecovery.poolText"),
  t("protocolRecovery.poolAudio"),
  t("protocolRecovery.poolImage"),
  t("protocolRecovery.poolVideo"),
  t("protocolRecovery.pool3d"),
  t("protocolRecovery.poolTraining"),
]);
const percent = (value) => number(Number(value) || 0, { maximumFractionDigits: 2 });
// The other party's split, which this wallet can accept to settle.
const canAccept = computed(
  () =>
    !!settlement.value?.isParty &&
    settlement.value.proposer !== zeroAddress &&
    settlement.value.proposer.toLowerCase() !== String(wallet.value || "").toLowerCase(),
);
// A receipt's status as the owner reads it; a status the journal does not write yet shows as it is.
const statusText = (status) => ({
  pending: t("protocolRecovery.statusPending"),
  confirmed: t("protocolRecovery.statusConfirmed"),
  reverted: t("protocolRecovery.statusReverted"),
  replaced: t("protocolRecovery.statusReplaced"),
  cancelled: t("protocolRecovery.statusCancelled"),
})[status] ?? status;
// What a step that failed says: a request declined in the wallet says so; a refusal the recovery service wrote for
// the owner is said in the owner's language; anything else is the step's own sentence, with the network's or the
// wallet's words kept for the tooltip, never shown.
const declined = (e) => e?.code === "ACTION_REJECTED" || e?.code === 4001 || e?.info?.error?.code === 4001;
function failure(e, fallbackKey) {
  if (declined(e)) return { text: t("protocolRecovery.walletDeclined"), detail: null };
  if (e?.recoveryKey) return { text: t(e.recoveryKey), detail: null };
  return { text: t(fallbackKey), detail: String(e?.shortMessage || e?.message || "").trim() || null };
}
function fail(e, fallbackKey) {
  const said = failure(e, fallbackKey);
  error.value = said.text;
  errorDetail.value = said.detail;
}
function say(key) {
  error.value = t(key);
  errorDetail.value = null;
}
function clear() {
  error.value = "";
  errorDetail.value = null;
}
function receipts() {
  transactions.value = listTransactions(
    CONFIG.contributionEconomy.chainId,
    wallet.value,
  );
}
async function load(next) {
  if (busy.value || !wallet.value) return;
  const rev = ++revision,
    account = wallet.value;
  busy.value = true;
  clear();
  if (!next) {
    rows.value = [];
    offset.value = 0;
    more.value = false;
  }
  const payments = CONFIG.contributionEconomy.jobEscrowAddress,
    router = CONFIG.stakingEconomy.revenueRouterAddress;
  try {
    const results = await Promise.allSettled([
      !next && payments ? discoverPayments(account) : [],
      router
        ? discoverRoyalties(account, offset.value)
        : { rows: [], next: 0, hasMore: false },
    ]);
    if (rev !== revision) return;
    const found = [];
    if (results[0].status === "fulfilled") found.push(...results[0].value);
    if (results[1].status === "fulfilled") {
      found.push(...results[1].value.rows);
      offset.value = results[1].value.next;
      more.value = results[1].value.hasMore;
    }
    // Either read may fail on its own: one sentence for each kind of failure, every detail in the tooltip.
    const failed = results.filter((r) => r.status === "rejected").map((r) => failure(r.reason, "protocolRecovery.failCheck"));
    if (failed.length) {
      error.value = [...new Set(failed.map((f) => f.text))].join(" ");
      errorDetail.value = failed.map((f) => f.detail).filter(Boolean).join(" ") || null;
    }
    rows.value = [
      ...new Map([...rows.value, ...found].map((r) => [key(r), r])).values(),
    ];
    checked.value = true;
    if (!payments && !router) say("protocolRecovery.notConfigured");
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failCheck");
  } finally {
    if (rev === revision) busy.value = false;
  }
}
async function loadJobs(next) {
  if (busy.value || !wallet.value) return;
  const rev = revision,
    account = wallet.value;
  busy.value = true;
  clear();
  try {
    const page = await discoverWalletJobs(account, next ? jobsOffset.value : 0);
    if (rev === revision) {
      jobs.value = next ? [...jobs.value, ...page.rows] : page.rows;
      jobsOffset.value = page.next;
      jobsMore.value = page.hasMore;
    }
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failJobs");
  } finally {
    if (rev === revision) busy.value = false;
  }
}
async function expire(job) {
  if (busy.value) return;
  const rev = revision,
    account = wallet.value;
  busy.value = true;
  clear();
  try {
    await finalizeExpiredJob(job.id, account);
    if (rev === revision) {
      jobs.value = jobs.value.filter((j) => j.id !== job.id);
    }
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failFinalize");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
}
async function reviewRecovered(job) {
  lookupId.value = job.id;
  if (settlementDetails.value) settlementDetails.value.open = true;
  await inspectJob();
}
async function routeFees(action) {
  if (busy.value || !wallet.value || !settlement.value) return;
  const rev = revision,
    account = wallet.value,
    id = settlement.value.id;
  busy.value = true;
  clear();
  try {
    await routeRecoveryFees(id, action, account);
    if (rev === revision) lookupId.value = id;
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failRoute");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
  if (rev === revision && !error.value) await inspectJob();
}
async function inspectJob() {
  if (busy.value || !wallet.value) return;
  const rev = revision,
    account = wallet.value,
    id = lookupId.value.trim();
  busy.value = true;
  clear();
  settlement.value = null;
  try {
    const job = await inspectRecoveryJob(id, account);
    if (rev === revision) settlement.value = job;
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failInspect");
  } finally {
    if (rev === revision) busy.value = false;
  }
}
async function settle(action) {
  if (busy.value || !wallet.value || !settlement.value) return;
  const rev = revision,
    account = wallet.value,
    job = settlement.value;
  const percentage = Number(workerPercent.value);
  if (
    action !== "acceptSettlement" &&
    (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
  ) {
    say("protocolRecovery.workerShareRange");
    return;
  }
  const bps =
    action === "acceptSettlement"
      ? job.workerBps
      : Math.round(percentage * 100);
  busy.value = true;
  clear();
  try {
    await settleRecoveryJob(job.id, action, bps, account);
    if (rev === revision) {
      settlement.value = null;
      lookupId.value = job.id;
    }
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failSettle");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
  if (rev === revision && !error.value) await inspectJob();
}
async function poolAction(action) {
  if (busy.value || !wallet.value) return;
  const rev = revision,
    account = wallet.value;
  busy.value = true;
  clear();
  try {
    if (action === "receiver")
      await setNativeRewardRecipient(account, nativeReceiver.value);
    else
      await rollEmptyRewards(
        account,
        emptyEpoch.value,
        emptyPool.value,
        providerSide.value,
      );
  } catch (e) {
    if (rev === revision) fail(e, action === "receiver" ? "protocolRecovery.failReceiver" : "protocolRecovery.failRoll");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
}
async function claim() {
  if (busy.value || !selected.value) return;
  const rev = revision,
    account = wallet.value,
    row = selected.value,
    receiver = recipient.value;
  busy.value = true;
  clear();
  try {
    await claimRecovered(row, account, receiver);
    if (rev === revision) {
      rows.value = rows.value.filter((r) => key(r) !== key(row));
      selected.value = null;
    }
  } catch (e) {
    if (rev === revision) fail(e, row.kind === "basket" ? "protocolRecovery.failDeposit" : "protocolRecovery.failClaim");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
}
async function check(tx) {
  if (busy.value || !wallet.value) return;
  const rev = revision;
  busy.value = true;
  clear();
  try {
    const receipt = await refreshTransaction(
      tx,
      await web3Service.getProvider(ECONOMY_NETWORK_KEY),
    );
    if (rev === revision && !receipt) say("protocolRecovery.confirmationUnknown");
  } catch (e) {
    if (rev === revision) fail(e, "protocolRecovery.failConfirmation");
  } finally {
    if (rev === revision) busy.value = false;
    receipts();
  }
}
watch(wallet, () => {
  ++revision;
  settlement.value = null;
  lookupId.value = "";
  nativeReceiver.value = "";
  recipient.value = "";
  jobs.value = [];
  jobsMore.value = false;
  jobsOffset.value = 0;
  rows.value = [];
  selected.value = null;
  checked.value = false;
  more.value = false;
  clear();
  busy.value = false;
  receipts();
});
onMounted(() => {
  receipts();
  window.addEventListener("bonzai:protocol-transactions", receipts);
});
onBeforeUnmount(() => {
  ++revision;
  window.removeEventListener("bonzai:protocol-transactions", receipts);
});
</script>
<style scoped>
.protocol-recovery {
  min-width: 0;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--bz-border);
  padding-block: var(--bz-space-6);
  margin-top: var(--bz-space-6);
}
.rewards-section-title {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
  font-family: var(--bz-font-metric);
  font-weight: 900;
  font-style: italic;
  font-size: var(--bz-type-24);
  line-height: 1.2;
  margin: 0 0 var(--bz-space-4);
}
.rewards-section-title > span {
  font-size: var(--bz-type-24);
  color: var(--bz-accent);
  font-variation-settings: "wght" 200;
}
.protocol-recovery p {
  color: var(--bz-fg-mid);
  line-height: 1.5;
  max-width: 85ch;
  margin: var(--bz-space-3) 0 var(--bz-space-4);
}
.protocol-recovery form {
  display: grid;
  gap: var(--bz-space-3);
  margin-block: var(--bz-space-3);
}
.protocol-recovery form > button {
  justify-self: start;
}
.recovery-tools,
.recovery-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bz-space-3);
  padding-block: var(--bz-space-3);
}
.recovery-row {
  border-bottom: 1px solid var(--bz-border);
}
.recovery-row > div {
  flex: 1;
  min-width: min(100%, 10rem);
}
.recovery-row small,
.recovery-row span {
  display: block;
  overflow-wrap: anywhere;
}
.protocol-recovery label {
  display: grid;
  gap: var(--bz-space-2);
}
input,
select {
  box-sizing: border-box;
  padding: var(--bz-space-3);
  background: var(--bz-panel);
  color: var(--bz-fg);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-radius-sm);
  width: 100%;
}
details {
  border-top: 1px solid var(--bz-border);
  padding-block: var(--bz-space-5);
  margin-top: var(--bz-space-4);
}
summary {
  cursor: pointer;
  font-weight: 600;
  font-size: var(--bz-type-item-title);
  padding-block: var(--bz-space-1) var(--bz-space-3);
}
.protocol-recovery .recovery-error {
  color: var(--bz-fg);
  margin-block: var(--bz-space-4);
}
@media (max-width: 600px) {
  .rewards-section-title {
    font-size: var(--bz-type-20);
  }
  details {
    padding-block: var(--bz-space-4);
  }
}
</style>
