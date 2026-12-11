<template>
  <section class="provider-rewards" data-tour="rewards-provider" :aria-label="i18n.t('rewards.providerTitle')">
    <h3 class="rewards-section-title"><span class="material-symbols-outlined" aria-hidden="true">memory</span>{{ i18n.t('rewards.providerTitle') }}</h3>
    <p>{{ i18n.t('rewards.providerIntro') }}</p>
    <button v-tip="i18n.t('rewards.providerGuideTip')" class="bz-btn bz-btn--ghost" @click="openProtocolGuide('provider')">{{ i18n.t('rewards.providerGuide') }}</button>
    <p v-if="!configured">{{ i18n.t('rewards.providerNotConfigured', { network: network.name }) }}</p>
    <p v-else-if="!wallet">{{ i18n.t('rewards.providerConnect') }}</p>
    <template v-else>
      <div class="provider-rewards__tools"><label>{{ i18n.t('rewards.rewardPeriod') }}<input v-model="period" v-tip="i18n.t('rewards.periodTip')" type="number" min="0" step="1" :max="data?.current" :placeholder="i18n.t('rewards.latestClosed')" :disabled="busy" /></label><button v-tip="busy ? i18n.t('rewards.offProviderBusy') : i18n.t('rewards.checkProviderTip')" class="bz-btn bz-btn--ghost" :disabled="busy" @click="refresh">{{ busy ? i18n.t('rewards.providerLoading') : i18n.t('rewards.checkProvider') }}</button></div>
      <template v-if="data"><p v-if="data.paused">{{ i18n.t('rewards.providerPaused') }}</p><p v-else-if="!data.finalized">{{ i18n.t('rewards.providerNotFinal') }}</p><p v-else>{{ i18n.t('rewards.providerPeriod', { epoch: data.epoch }) }}</p>
        <div v-for="row in data.rows" :key="row.pool" class="provider-rewards__row"><strong>{{ poolName(row) }}</strong><span>{{ i18n.t('rewards.verifiedSeconds', { seconds: i18n.number(Number(row.seconds)) }) }}</span><span>{{ row.claimed ? i18n.t('rewards.claimed') : `${amountText(row.amount, i18n.locale.value)} ${network.currency.symbol}` }}</span><button v-tip="claimTip(row)" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !row.canClaim || pending" @click="claim(row)">{{ i18n.t('rewards.claim') }}</button></div>
      </template>
    </template>
    <div v-if="failed" v-tip="failed.detail ? { name: i18n.t('rewards.errorDetail'), text: failed.detail } : ''" class="bz-notice bz-notice--danger provider-rewards__notice" role="alert" :tabindex="failed.detail ? 0 : undefined">{{ failedText }}</div>
    <p v-if="transaction" role="status"><a v-tip="i18n.t('rewards.txLinkTip')" :href="`${network.explorer}/tx/${transaction}`" target="_blank" rel="noopener noreferrer">{{ pending ? i18n.t('rewards.viewSubmitted') : i18n.t('rewards.viewConfirmed') }} ↗</a></p>
  </section>
</template>
<script setup>
import { ref, computed, watch } from 'vue';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../config/web3.config.js';
import { web3Service } from '../services/web3.service.js';
import { fetchProviderRewards, claimProviderRewards, isConfigured } from '../services/serviceTime.service.js';
import { openProtocolGuide } from '../services/protocolNavigation.js';
import { walletFailure } from '../services/walletFailure.js';
import { amountText } from '../i18n/amountText.js';
import { useI18n } from '../i18n/index.js';
const i18n = useI18n();
const network = CONFIG.networks[ECONOMY_NETWORK_KEY], configured = isConfigured() && Boolean(CONFIG.mintPool?.contractAddress);
// A failure is kept as its catalog key, said when drawn (src/services/walletFailure.js).
const wallet = computed(() => web3Service.state.walletAddress), period = ref(''), data = ref(null), failed = ref(null), busy = ref(false), transaction = ref(''), pending = ref(false);
const failedText = computed(() => failed.value ? i18n.t(failed.value.key) : '');
// The six provider pools, in the order of serviceTime.service.js, by the names Protocol Recovery gives them.
const poolKeys = ['poolText', 'poolAudio', 'poolImage', 'poolVideo', 'pool3d', 'poolTraining'];
const poolName = row => poolKeys[row.pool] ? i18n.t(`protocolRecovery.${poolKeys[row.pool]}`) : row.label;
function claimTip(row) {
  if (busy.value) return i18n.t('rewards.offProviderBusy');
  if (pending.value) return i18n.t('rewards.offProviderPending');
  if (!row.canClaim) return data.value?.paused ? i18n.t('rewards.providerPaused') : !data.value?.finalized ? i18n.t('rewards.providerNotFinal') : i18n.t('rewards.offProviderClaim');
  return i18n.t('rewards.providerClaimTip');
}
let revision = 0;
async function refresh() {
  if (!wallet.value || !configured || busy.value) return;
  const request = ++revision; busy.value = true; failed.value = null;
  try { if (pending.value && transaction.value) { const receipt = await (await web3Service.getProvider(ECONOMY_NETWORK_KEY)).getTransactionReceipt(transaction.value); if (request !== revision) return; if (receipt) { pending.value = false; if (Number(receipt.status) === 0) failed.value = { key: 'rewards.txReverted', detail: null }; } } const result = await fetchProviderRewards(wallet.value, period.value === '' ? undefined : Number(period.value)); if (request === revision) { data.value = result; period.value = result.epoch; } }
  catch (e) { if (request === revision) { data.value = null; failed.value = walletFailure(e, 'rewards.failProvider'); } }
  finally { if (request === revision) busy.value = false; }
}
async function claim(row) {
  if (busy.value || pending.value || !row.canClaim) return;
  const expectedWallet = wallet.value; let confirmed = false; busy.value = true; failed.value = null;
  try { const receipt = await claimProviderRewards(data.value.epoch, row.pool, expectedWallet); if (wallet.value === expectedWallet) { transaction.value = receipt.hash; confirmed = true; } }
  catch (e) {
    if (wallet.value === expectedWallet) {
      // Submitted and not yet confirmed: the transaction's link says so, and Check Provider Rewards reads it again.
      if (e.transactionHash) { transaction.value = e.transactionHash; pending.value = true; }
      else failed.value = e?.receipt && Number(e.receipt.status) === 0 ? { key: 'rewards.txReverted', detail: null } : walletFailure(e, 'rewards.failClaim');
    }
  }
  finally { busy.value = false; }
  if (confirmed) await refresh();
}
watch(wallet, () => { ++revision; busy.value = false; data.value = null; failed.value = null; transaction.value = ''; pending.value = false; });
</script>
<style scoped>
.provider-rewards { margin: var(--bz-space-6) 0; border-top: 1px solid var(--bz-border); padding: var(--bz-space-5) 0; }
.provider-rewards p { max-width: 85ch; margin: var(--bz-space-3) 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.provider-rewards > p:first-of-type { margin-bottom: var(--bz-space-4); }
.provider-rewards__tools, .provider-rewards__row { display: flex; flex-wrap: wrap; gap: var(--bz-space-4); align-items: center; padding: var(--bz-space-3) 0; }
.provider-rewards__tools label { display: grid; gap: var(--bz-space-2); font-size: var(--bz-type-label); color: var(--bz-fg-mid); }
.provider-rewards input { box-sizing: border-box; padding: var(--bz-space-2); width: 160px; color: var(--bz-fg); background: var(--bz-panel); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); font-size: var(--bz-type-body); }
.provider-rewards__row { border-bottom: 1px solid var(--bz-border); font-size: var(--bz-type-body); }
.provider-rewards__row strong { min-width: 80px; }
.provider-rewards__row button { margin-left: auto; }
.provider-rewards__notice { margin-top: var(--bz-space-4); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.provider-rewards [tabindex="0"]:focus-visible { outline: 2px solid var(--bz-purple-100); outline-offset: 4px; }
.rewards-section-title { display: flex; align-items: center; gap: var(--bz-space-3); font-family: var(--bz-font-metric); font-weight: 900; font-style: italic; font-size: var(--bz-type-24); line-height: 1.2; margin: 0 0 var(--bz-space-4); }
.rewards-section-title > span { font-size: var(--bz-type-24); color: var(--bz-accent); font-variation-settings: 'wght' 200; }
@media (max-width: 600px) { .rewards-section-title { font-size: var(--bz-type-20); } }
</style>
