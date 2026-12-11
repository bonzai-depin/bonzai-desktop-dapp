<template>
  <div class="rewards-view" :aria-label="i18n.t('nav.rewards')">
    <div class="rewards-content bz-page-content">
      <header class="rewards-topline bz-page-header">
        <div><p class="bz-eyebrow">{{ i18n.t('rewards.eyebrow') }}</p><h1 class="bz-h1"><span class="material-symbols-outlined bz-title-icon" aria-hidden="true">workspace_premium</span> {{ i18n.t('nav.rewards') }}</h1></div>
        <button v-tip="i18n.t('rewards.guideTip')" class="bz-btn bz-btn--ghost bz-btn--sm" @click="openProtocolGuide('stake')">{{ i18n.t('rewards.guide') }}</button><span class="rewards-network"><span class="material-symbols-outlined" aria-hidden="true">language</span>{{ network.name }}</span>
      </header>

      <section class="rewards-hero" aria-labelledby="rewards-title">
        <div class="rewards-story">
          <div class="rewards-emblem" aria-hidden="true"><img src="../assets/logo.png" alt="" /><span>{{ i18n.t('rewards.emblem') }}</span></div>
          <h2 id="rewards-title">{{ i18n.t('rewards.heroTitle') }}<br /><span>{{ i18n.t('rewards.heroShare') }}</span></h2>
          <p class="rewards-lead">{{ i18n.t('rewards.heroLead') }}</p>
          <div class="rewards-promise">
            <div><span class="material-symbols-outlined" aria-hidden="true">layers</span><strong>{{ i18n.t('rewards.promiseMembership') }}</strong><span>{{ i18n.t('rewards.promiseLevels') }}</span></div>
            <div><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span><strong>{{ i18n.t('rewards.promiseBasket') }}</strong><span>{{ i18n.t('rewards.promiseCurrencies') }}</span></div>
          </div>
          <a v-tip="i18n.t('rewards.exploreTip')" class="rewards-text-link" href="#reward-levels" @click.prevent="scrollTo('reward-levels')">{{ i18n.t('rewards.explore') }} <span class="material-symbols-outlined" aria-hidden="true">south</span></a>
          <p class="rewards-fineprint">{{ i18n.t('rewards.heroFine') }}</p>
        </div>

        <section id="reward-stake" data-tour="rewards-membership" class="membership-panel" aria-labelledby="membership-title" :aria-busy="staking.isLoading || staking.isStaking">
          <div class="membership-heading"><h2 id="membership-title">{{ i18n.t('rewards.membershipTitle') }}</h2><span class="membership-status" :class="{ 'is-earning': wallet && staking.rewardActive }">{{ membershipStatus }}</span></div>
          <div class="membership-identity">
            <div><span class="rewards-caption">{{ wallet ? i18n.t('rewards.currentLevel') : i18n.t('rewards.startingPoint') }}</span><strong class="membership-level bz-metric">{{ i18n.t('rewards.levelPrefix') }}<span>{{ wallet ? (staking.isLoading || positionUnread ? '—' : position?.tier || 0) : 1 }}</span></strong></div>
            <svg class="membership-mark" viewBox="0 0 120 120" aria-hidden="true">
              <path v-for="(offset, index) in [0, 13, 26, 39, 52, 65]" :key="offset" :class="{ 'is-active': index < (wallet ? position?.tier || 0 : 1) }" :d="`M 15 ${28 + offset} L 60 ${8 + offset} L 105 ${28 + offset} L 60 ${48 + offset} Z`" />
            </svg>
          </div>
          <div class="membership-position"><span>{{ wallet ? i18n.t('rewards.staked') : i18n.t('rewards.forFirstLevel') }}</span><strong class="bz-metric">{{ wallet ? stakeDisplay : amountOf(tiers[0]?.amount || 0) }}</strong></div>
          <div class="membership-entry">
            <label for="rewards-stake-amount">{{ position?.amount ? i18n.t('rewards.addStake') : i18n.t('rewards.chooseStake') }}</label>
            <div class="stake-input"><input id="rewards-stake-amount" v-model="amount" @input="keepChoice" type="text" inputmode="decimal" autocomplete="off" :placeholder="amountOf(1000)" :disabled="busy || !!review" aria-describedby="stake-preview" /><span>{{ tokenSymbol }}</span></div>
            <p id="stake-preview" class="stake-preview" aria-live="polite">
              <template v-if="preview?.tier">{{ i18n.t('rewards.afterStaking') }} <strong class="bz-metric">{{ i18n.t('rewards.level', { n: preview.tier }) }}</strong><span> · {{ cumulativeText }}</span></template>
              <template v-else-if="amount">{{ preview ? i18n.t('rewards.reachFirst', { amount: amountOf(tiers[0]?.amount || 0) }) : i18n.t('rewards.amountInvalid') }}</template>
              <template v-else>{{ i18n.t('rewards.chooseLevelHint') }}</template>
            </p>
            <button v-if="!wallet" v-tip="i18n.t('rewards.connectTip')" class="bz-btn bz-btn--primary stake-primary" @click="requestConnection">{{ i18n.t('rewards.connectStart') }} <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
            <!-- While a review is open its Confirm is the one filled button. -->
            <button v-else v-tip="stakeTip" class="bz-btn stake-primary" :class="{ 'bz-btn--primary': !review }" :disabled="!canStake" @click="prepare('stake')">{{ staking.isStaking ? i18n.t('rewards.waitingConfirmation') : i18n.t('rewards.reviewStake') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
            <p class="rewards-fineprint">{{ i18n.t('rewards.exitNotice', { days: exitDays }) }}</p>
            <p v-if="!configured || !stakingConfigured" class="rewards-availability" role="status"><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ i18n.t('rewards.notConfigured', { network: network.name }) }}</p>
          </div>
          <div v-if="review" class="stake-review" role="region" :aria-label="i18n.t('rewards.reviewRegion')" aria-live="polite">
            <strong>{{ reviewTitle }}</strong>
            <p>{{ reviewDescription }}</p>
            <span class="rewards-fineprint">{{ network.name }} · {{ shortAddress(review.wallet) }}</span>
            <div><button v-tip="busy ? i18n.t('rewards.offBusy') : i18n.t('rewards.cancelReviewTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="review = null">{{ i18n.t('common.cancel') }}</button><button v-tip="busy ? i18n.t('rewards.offBusy') : i18n.t('rewards.confirmTip')" class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" @click="confirmAction">{{ busy ? i18n.t('rewards.confirming') : i18n.t('rewards.confirmInWallet') }}</button></div>
          </div>
          <div v-if="panelNotice" v-tip="panelNotice.detail ? { name: i18n.t('rewards.errorDetail'), text: panelNotice.detail } : ''" class="bz-notice bz-notice--danger rewards-notice" role="alert" :tabindex="panelNotice.detail ? 0 : undefined"><span>{{ panelText }}</span><button v-if="!failed && !busy" v-tip="i18n.t('rewards.retryTip')" class="rewards-text-link" @click="refreshPosition">{{ i18n.t('common.retry') }}</button></div>
          <p v-if="note" class="bz-notice rewards-notice" :class="`bz-notice--${note.tone}`" role="status">{{ noteText }}</p>
          <p v-if="transactionHash" class="rewards-transaction" role="status"><a v-tip="i18n.t('rewards.txLinkTip')" :href="`${network.explorer}/tx/${transactionHash}`" target="_blank" rel="noopener noreferrer">{{ i18n.t('rewards.viewTransaction') }} ↗</a><span v-if="pendingTransaction">{{ i18n.t('rewards.pendingNote') }}</span><button v-if="pendingTransaction" v-tip="i18n.t('rewards.checkConfirmationTip')" class="bz-btn bz-btn--sm" @click="checkTransaction">{{ i18n.t('rewards.checkConfirmation') }}</button></p>
          <details v-if="wallet && position?.amount" class="membership-manage">
            <summary>{{ i18n.t('rewards.manage') }} <span class="material-symbols-outlined" aria-hidden="true">expand_more</span></summary>
            <p v-if="staking.rewardExitAt">{{ i18n.t('basket.exitAt', { date: withdrawalDate }) }}</p>
            <div class="membership-actions">
              <button v-if="!staking.rewardActive && position.tier" v-tip="offReason({ configured: true }) || i18n.t('rewards.activateTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="!configured || busy || !!review" @click="prepare('activate')">{{ i18n.t('basket.enable') }}</button>
              <button v-if="staking.rewardActive" v-tip="offReason() || i18n.t('rewards.exitTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !!review" @click="prepare('exit')">{{ i18n.t('basket.requestExit') }}</button>
              <button v-else v-tip="offReason() || (canWithdraw ? i18n.t('rewards.withdrawTip') : i18n.t('rewards.offWithdraw'))" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="!canWithdraw || busy || !!review" @click="prepare('withdraw')">{{ i18n.t('rewards.withdrawStake') }}</button>
            </div>
          </details>
        </section>
      </section>

      <section class="rewards-flow" :aria-label="i18n.t('rewards.flowLabel')">
        <div class="rewards-flow-title"><p class="bz-eyebrow">{{ i18n.t('rewards.flowEyebrow') }}</p><h2>{{ i18n.t('rewards.flowTitle') }}<br />{{ i18n.t('rewards.flowShared') }}</h2></div>
        <article><span class="material-symbols-outlined" aria-hidden="true">automation</span><h3>{{ i18n.t('rewards.agentsTitle') }}</h3><p>{{ i18n.t('rewards.agentsText') }}</p></article>
        <article><span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span><h3>{{ i18n.t('rewards.creationsTitle') }}</h3><p>{{ i18n.t('rewards.creationsText') }}</p></article>
        <article><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span><h3>{{ i18n.t('rewards.basketTitle') }}</h3><p>{{ i18n.t('rewards.basketText') }}</p></article>
      </section>

      <section id="reward-levels" data-tour="rewards-levels" class="rewards-levels" aria-labelledby="levels-title">
        <div class="rewards-section-heading"><div><p class="bz-eyebrow">{{ i18n.t('rewards.levelsEyebrow') }}</p><h2 id="levels-title">{{ i18n.t('rewards.levelsTitle') }}</h2></div><p>{{ i18n.t('rewards.levelsMore') }}<br />{{ i18n.t('rewards.levelsWeight') }}</p></div>
        <div class="level-grid" role="group" :aria-label="i18n.t('rewards.levelsGroup')">
          <button v-for="(tier, index) in tiers" :key="tier.tier" v-tip="offReason() || i18n.t('rewards.levelTip', { n: tier.tier })" class="level-option" :class="{ 'is-selected': selectedLevel === tier.tier }" :aria-pressed="selectedLevel === tier.tier" :disabled="busy || !!review" @click="chooseLevel(tier)">
            <div class="level-option-top"><span class="bz-metric">{{ i18n.t('rewards.level', { n: tier.tier }) }}</span><span class="material-symbols-outlined" aria-hidden="true">{{ position?.tier === tier.tier && wallet ? 'verified' : levelIcons[index] }}</span></div>
            <strong class="level-threshold bz-metric">{{ amountOf(tier.amount) }}</strong><span class="level-unit">{{ i18n.t('rewards.staked') }}</span>
            <div class="level-allocation" aria-hidden="true"><span v-for="n in 6" :key="n" :class="{ 'is-filled': n <= tier.tier }"></span></div>
            <span class="level-grant">{{ levelRights[index] }}</span>
            <small>{{ allocationsText(tier.tier) }} <span v-if="wallet && position?.tier === tier.tier">· {{ i18n.t('rewards.yourLevel') }}</span></small>
          </button>
        </div>
        <div class="level-explanation"><span class="material-symbols-outlined" aria-hidden="true">layers</span><p><strong>{{ selectedLevel === 1 ? i18n.t('rewards.includesFirst') : i18n.t('rewards.includesUpTo', { n: selectedLevel }) }}</strong> {{ i18n.t('rewards.levelExplanation') }}</p><a v-tip="i18n.t('rewards.viewStakeTip')" class="bz-btn bz-btn--ghost bz-btn--sm" href="#reward-stake" @click.prevent="scrollTo('reward-stake')">{{ i18n.t('rewards.viewStake') }}<span class="material-symbols-outlined" aria-hidden="true">north_east</span></a></div>
        <p class="rewards-fineprint">{{ i18n.t('rewards.levelsFine') }}</p>
      </section>

      <section id="reward-basket" data-tour="rewards-basket" class="rewards-basket" aria-labelledby="basket-title" :aria-busy="loading">
        <div class="rewards-section-heading"><div><p class="bz-eyebrow">{{ i18n.t('rewards.basketEyebrow') }}</p><h2 id="basket-title">{{ i18n.t('rewards.basketHeading') }}</h2></div><button v-if="wallet && configured" v-tip="loading ? i18n.t('rewards.offRewardsLoading') : busy ? i18n.t('rewards.offBusy') : i18n.t('rewards.refreshTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="loading || busy" @click="refresh"><span class="material-symbols-outlined" aria-hidden="true">refresh</span>{{ i18n.t('common.refresh') }}</button></div>
        <p class="rewards-basket-intro">{{ i18n.t('rewards.basketIntro') }}</p>
        <div v-if="!wallet" class="basket-welcome"><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span><div><h3>{{ i18n.t('rewards.welcomeTitle') }}</h3><p>{{ i18n.t('rewards.welcomeText') }}</p></div><button v-tip="i18n.t('rewards.connectTip')" class="bz-btn bz-btn--ghost" @click="requestConnection">{{ i18n.t('common.connect') }}</button></div>
        <div v-else-if="!configured" class="basket-welcome" role="status"><span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span><div><h3>{{ i18n.t('rewards.unconfiguredTitle') }}</h3><p>{{ i18n.t('rewards.unconfiguredText', { network: network.name }) }}</p></div></div>
        <template v-else>
          <div class="basket-period"><span>{{ data?.end ? i18n.t('basket.periods', { start: data.start, end: data.end - 1 }) : i18n.t('rewards.closedPeriods') }}</span><button v-tip="loading ? i18n.t('rewards.offRewardsLoading') : busy ? i18n.t('rewards.offBusy') : !data?.start ? i18n.t('rewards.offFirstPeriods') : i18n.t('rewards.earlierTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="loading || busy || !data?.start" @click="load(data.start)">{{ i18n.t('basket.earlier') }}</button><button v-tip="loading ? i18n.t('rewards.offRewardsLoading') : busy ? i18n.t('rewards.offBusy') : !data || data.end >= data.currentEpoch ? i18n.t('rewards.offLatestPeriods') : i18n.t('rewards.newerTip')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="loading || busy || !data || data.end >= data.currentEpoch" @click="load(Math.min(data.currentEpoch, data.end + 8))">{{ i18n.t('basket.newer') }}</button></div>
          <div v-if="basketFailed" v-tip="basketFailed.detail ? { name: i18n.t('rewards.errorDetail'), text: basketFailed.detail } : ''" class="bz-notice bz-notice--danger rewards-notice" role="alert" :tabindex="basketFailed.detail ? 0 : undefined">{{ basketText }}</div>
          <p v-if="loading" class="basket-empty" role="status">{{ i18n.t('common.loading') }}</p>
          <div v-else-if="data?.rows.length" class="basket-currencies">
            <article v-for="row in data.rows" :key="row.address" class="basket-currency">
              <span class="currency-icon material-symbols-outlined" aria-hidden="true">{{ row.address === zeroAddress ? 'language' : 'token' }}</span>
              <div class="currency-identity"><strong>{{ row.symbol }}</strong><small v-tip="i18n.t('rewards.addressTip', { address: row.address })" class="bz-mono" tabindex="0">{{ row.address === zeroAddress ? network.name : shortAddress(row.address) }}</small></div>
              <div class="currency-value"><span v-if="!row.error" class="basket-amount bz-metric">{{ amountOf(row.amount) }}</span><span v-else v-tip="{ name: i18n.t('rewards.errorDetail'), text: row.error }" class="currency-error" role="status" tabindex="0">{{ i18n.t('rewards.failCurrency') }}</span><small v-if="!row.error">{{ i18n.t('rewards.availableToClaim') }}</small></div>
              <button v-tip="claimTip(row)" class="bz-btn bz-btn--sm" :disabled="busy || !!row.error || !row.claimEpochs.length" @click="claim(row)">{{ claiming === row.address ? i18n.t('rewards.confirming') : i18n.t('basket.claim', { symbol: row.symbol }) }}</button>
            </article>
          </div>
          <div v-else-if="!basketFailed" class="basket-welcome"><span class="material-symbols-outlined" aria-hidden="true">savings</span><div><h3>{{ data?.currentEpoch === 0 ? i18n.t('rewards.firstPeriodTitle') : i18n.t('rewards.nextChapterTitle') }}</h3><p>{{ data?.currentEpoch === 0 ? i18n.t('rewards.firstPeriodText') : i18n.t('rewards.noCurrenciesText') }}</p></div></div>
          <div v-if="data && data.currencyCount > 8" class="basket-pagination"><button v-tip="offReason({ loading: true }) || (!currencyOffset ? i18n.t('rewards.offFirstCurrencies') : i18n.t('rewards.previousCurrenciesTip'))" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="loading || busy || !currencyOffset" @click="changeCurrencies(-8)">{{ i18n.t('common.back') }}</button><span class="bz-metric">{{ currencyOffset + 1 }}–{{ Math.min(currencyOffset + 8, data.currencyCount) }} / {{ data.currencyCount }}</span><button v-tip="offReason({ loading: true }) || (currencyOffset + 8 >= data.currencyCount ? i18n.t('rewards.offLastCurrencies') : i18n.t('rewards.nextCurrenciesTip'))" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="loading || busy || currencyOffset + 8 >= data.currencyCount" @click="changeCurrencies(8)">{{ i18n.t('common.next') }}</button></div>
        </template>
        <div class="basket-footnotes"><p><span class="material-symbols-outlined" aria-hidden="true">schedule</span>{{ i18n.t('basket.periodNotice') }}</p><p><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ i18n.t('rewards.claimFootnote') }}</p></div>
      </section>
      <ProviderRewards />
      <ProtocolRecovery />
      <details v-if="CONFIG.mintPool?.contractAddress && wallet" class="rewards-legacy" @toggle="legacy = $event.target.open"><summary>{{ i18n.t('rewards.legacySummary') }}</summary><p>{{ i18n.t('rewards.legacyText') }}</p><LegacyRewardsModal v-if="legacy" embedded /></details>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { ethers } from 'ethers';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../config/web3.config.js';
import { web3Service } from '../services/web3.service.js';
import { bonzaiStakingService } from '../services/bonzaiStaking.service.js';
import { basketRewardsConfigured, fetchRewardBasket, claimBasketCurrency } from '../services/basketRewards.service.js';
import { rewardStakePreview, amountToReachLevel, rewardWithdrawalReady } from '../services/rewardMembership.js';
import { requestConnection } from '../services/connectionDialog.service.js';
import { walletFailure } from '../services/walletFailure.js';
import { amountText } from '../i18n/amountText.js';
import { useI18n } from '../i18n/index.js';
import { withTimeout } from '../utils/withTimeout.js';
import { openProtocolGuide } from '../services/protocolNavigation.js';
import ProviderRewards from './ProviderRewards.vue';
import ProtocolRecovery from './ProtocolRecovery.vue';
import LegacyRewardsModal from './LegacyRewardsModal.vue';

const i18n = useI18n();
const configured = computed(basketRewardsConfigured);
const stakingConfigured = bonzaiStakingService.isConfigured;
const wallet = computed(() => web3Service.state.walletAddress);
const staking = bonzaiStakingService.state;
const position = computed(() => staking.position);
const tiers = bonzaiStakingService.tiers;
const network = CONFIG.networks[ECONOMY_NETWORK_KEY];
const zeroAddress = ethers.ZeroAddress;
// The token's ticker, the same in every language.
const tokenSymbol = 'BONZAI';
const levelIcons = ['article', 'graphic_eq', 'image', 'movie', 'deployed_code', 'model_training'];
const levelRights = computed(() => ['rightText', 'rightAudio', 'rightImages', 'rightVideo', 'right3d', 'rightTraining'].map(key => i18n.t(`rewards.${key}`)));
const amount = ref(String(tiers.value[0]?.amount || ''));
// What failed and what happened are kept as catalog keys, said when drawn, so they follow a change of language.
const selectedLevel = ref(1), review = ref(null), failed = ref(null), note = ref(null);
const data = ref(null), basketFailed = ref(null), loading = ref(false), claiming = ref(''), legacy = ref(false), currencyOffset = ref(0);
const now = ref(Date.now() / 1000);
let requestId = 0, clock;
const transactionHash = ref(''), pendingTransaction = ref(false);
const busy = computed(() => staking.isStaking || !!claiming.value || pendingTransaction.value);
// The stake could not be read. A failed action leaves the stake it read, and is said as that action's failure.
const positionUnread = computed(() => !!(wallet.value && staking.error && !staking.position));

/**
 * A failed transaction's notice: a request declined in the wallet, or anything else as this step's sentence with the
 * raw words for the tooltip (src/services/walletFailure.js). One the network reverted says so; one still waiting
 * for its confirmation shows only the transaction line and its check.
 */
function transactionFailure(error, fallbackKey) {
  if (error?.confirmationPending) return null;
  if (error?.receipt && Number(error.receipt.status) === 0) return { key: 'rewards.txReverted', detail: null };
  return walletFailure(error, fallbackKey);
}
async function checkTransaction() {
  const account = wallet.value, hash = transactionHash.value;
  try {
    const receipt = await (await web3Service.getProvider(ECONOMY_NETWORK_KEY)).getTransactionReceipt(hash);
    if (account !== wallet.value || hash !== transactionHash.value) return;
    if (!receipt) { failed.value = null; note.value = { key: 'rewards.stillPending', tone: 'info' }; return; }
    pendingTransaction.value = false; review.value = null;
    failed.value = Number(receipt.status) === 0 ? { key: 'rewards.txReverted', detail: null } : null;
    note.value = Number(receipt.status) === 1 ? { key: 'rewards.txConfirmed', tone: 'success' } : null;
    await refresh();
  } catch (e) { if (account === wallet.value && hash === transactionHash.value) failed.value = walletFailure(e, 'rewards.failConfirmation'); }
}
const currentAmount = computed(() => position.value?.amountExact || String(position.value?.amount || 0));
const preview = computed(() => rewardStakePreview(amount.value, currentAmount.value, tiers.value));
const canStake = computed(() => wallet.value && configured.value && stakingConfigured.value && !busy.value && !staking.isLoading && !positionUnread.value && !review.value && preview.value?.tier > 0);
const canWithdraw = computed(() => !staking.isLoading && !positionUnread.value && rewardWithdrawalReady(staking, now.value));
const exitDays = computed(() => Math.ceil(staking.rewardExitDelay / 86400));
const stakeDisplay = computed(() => staking.isLoading ? '…' : positionUnread.value ? '—' : amountOf(currentAmount.value));
const membershipStatus = computed(() => i18n.t(!wallet.value ? 'rewards.statusOpen' : staking.isLoading ? 'rewards.statusLoading' : positionUnread.value ? 'rewards.statusUnavailable' : staking.rewardActive ? 'rewards.statusEarning' : staking.rewardExitAt ? 'rewards.statusExitRequested' : 'rewards.statusNotEarning'));
const withdrawalDate = computed(() => i18n.date(Math.max(staking.rewardExitAt, position.value?.lockedUntil || 0) * 1000, { dateStyle: 'medium' }));
const reviewTitle = computed(() => review.value && i18n.t({ stake: 'rewards.titleStake', activate: 'rewards.titleActivate', exit: 'rewards.titleExit', withdraw: 'rewards.titleWithdraw' }[review.value.type], { amount: amountOf(review.value.amount) }));
const reviewDescription = computed(() => review.value && i18n.t({ stake: 'rewards.descStake', activate: 'rewards.descActivate', exit: 'rewards.descExit', withdraw: 'rewards.descWithdraw' }[review.value.type], { total: amountOf(review.value.total), days: exitDays.value }));
const cumulativeText = computed(() => i18n.tc('rewards.cumulative', preview.value?.tier || 0));
const allocationsText = count => i18n.tc('rewards.allocations', count);
const panelNotice = computed(() => failed.value || (positionUnread.value ? { key: 'rewards.failPosition', detail: staking.error } : null));
const panelText = computed(() => panelNotice.value ? i18n.t(panelNotice.value.key) : '');
const basketText = computed(() => basketFailed.value ? i18n.t(basketFailed.value.key) : '');
const noteText = computed(() => note.value ? i18n.t(note.value.key, note.value.params) : '');

/** Why a control is off, said in its tooltip in place of what it does; empty when nothing holds it. */
function offReason({ configured: needsConfig = false, loading: needsData = false } = {}) {
  if (needsData && loading.value) return i18n.t('rewards.offRewardsLoading');
  if (busy.value) return i18n.t('rewards.offBusy');
  if (review.value) return i18n.t('rewards.offReview');
  if (needsConfig && !configured.value) return i18n.t('rewards.offNotConfigured');
  return '';
}
const stakeTip = computed(() => {
  if (canStake.value) return i18n.t('rewards.reviewStakeTip');
  if (busy.value || review.value) return offReason();
  if (staking.isLoading) return i18n.t('rewards.offLoading');
  if (positionUnread.value) return i18n.t('rewards.offPosition');
  if (!configured.value || !stakingConfigured.value) return i18n.t('rewards.offNotConfigured');
  return i18n.t('rewards.offAmount');
});
function claimTip(row) {
  if (busy.value) return i18n.t('rewards.offBusy');
  if (row.error) return i18n.t('rewards.failCurrency');
  if (!row.claimEpochs.length) return i18n.t('rewards.offNothingToClaim');
  return i18n.t('rewards.claimTip');
}

// Amounts in the owner's number format, every digit kept (src/i18n/amountText.js).
const amountOf = value => amountText(value, i18n.locale.value);
const shortAddress = value => value ? `${value.slice(0, 6)}…${value.slice(-4)}` : '';
function scrollTo(id) { document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); }
function selectLevel(tier) { selectedLevel.value = tier.tier; amount.value = amountToReachLevel(currentAmount.value, tier.amount).replace(/\.0$/, ''); }
// The level offered first: the lowest above the owner's, their own at the top, LVL1 while there is no stake to read.
// A level the owner picked, or an amount they typed, stays theirs until the wallet changes or reconnects.
let chosen = false;
const suggestedLevel = computed(() => {
  const known = wallet.value && !staking.isLoading && !positionUnread.value && position.value;
  const current = known ? position.value.tier || 0 : 0;
  return tiers.value.find(tier => tier.tier > current) || tiers.value.find(tier => tier.tier === current) || tiers.value[0];
});
function keepChoice() { chosen = true; }
function chooseLevel(tier) { keepChoice(); selectLevel(tier); }
watch([suggestedLevel, currentAmount], ([tier]) => { if (tier && !chosen) selectLevel(tier); }, { immediate: true });
function prepare(type) {
  if (busy.value || !wallet.value || (type === 'stake' && !canStake.value) || (type === 'withdraw' && !canWithdraw.value)) return;
  failed.value = null; note.value = null;
  review.value = { type, wallet: wallet.value, amount: type === 'withdraw' ? currentAmount.value : preview.value?.amount, total: preview.value?.total };
}
async function confirmAction() {
  const intent = review.value;
  if (!intent || busy.value) return;
  if (intent.wallet !== wallet.value) { review.value = null; return; }
  failed.value = null; note.value = null;
  const failKey = { stake: 'rewards.failStake', activate: 'rewards.failActivate', exit: 'rewards.failExit', withdraw: 'rewards.failWithdraw' }[intent.type];
  try {
    const result = await ({ stake: () => bonzaiStakingService.stakeForRewards(intent.amount), activate: () => bonzaiStakingService.activateRewards(), exit: () => bonzaiStakingService.requestRewardExit(), withdraw: () => bonzaiStakingService.unstake(intent.amount) })[intent.type]();
    if (intent.wallet !== wallet.value) return;
    if (!result.success) {
      failed.value = transactionFailure(result.cause || { message: result.error, confirmationPending: result.confirmationPending }, failKey);
      if (result.transactionHash) { transactionHash.value = result.transactionHash; pendingTransaction.value = true; }
      return;
    }
    transactionHash.value = result.txHash;
    note.value = { key: { stake: 'rewards.successStake', activate: 'rewards.successActivate', exit: 'rewards.successExit', withdraw: 'rewards.successWithdraw' }[intent.type], tone: 'success' };
    if (intent.type === 'stake') amount.value = '';
    review.value = null;
    await load();
  } catch (error) { if (intent.wallet === wallet.value) failed.value = transactionFailure(error, failKey); }
}
async function refreshPosition() { await bonzaiStakingService.fetchPosition(wallet.value); }
async function load(beforeEpoch) {
  const request = ++requestId;
  const address = wallet.value;
  basketFailed.value = null;
  if (!address || !configured.value) { data.value = null; loading.value = false; return; }
  loading.value = true;
  try {
    const next = await withTimeout(fetchRewardBasket(address, { beforeEpoch, currencyOffset: currencyOffset.value }), 15000, i18n.t('rcWorkflows.timeout'));
    if (request === requestId) data.value = next;
  } catch (error) { if (request === requestId) { basketFailed.value = walletFailure(error, 'rewards.failBasket'); data.value = null; } }
  finally { if (request === requestId) loading.value = false; }
}
async function refresh() { await Promise.all([load(data.value?.end), refreshPosition()]); }
async function claim(row) {
  if (busy.value) return;
  const address = wallet.value;
  claiming.value = row.address; basketFailed.value = null; note.value = null;
  try { const receipt = await claimBasketCurrency(row, address); if (address === wallet.value) { transactionHash.value = receipt.txHash; note.value = { key: 'rewards.successClaim', params: { symbol: row.symbol }, tone: 'success' }; await load(data.value?.end); } }
  catch (error) { if (address === wallet.value) { basketFailed.value = transactionFailure(error, 'rewards.failClaim'); if (error.transactionHash) { transactionHash.value = error.transactionHash; pendingTransaction.value = true; } } }
  finally { claiming.value = ''; }
}
function changeCurrencies(delta) { currencyOffset.value = Math.max(0, currencyOffset.value + delta); load(data.value?.end); }
watch(wallet, () => { chosen = false; selectLevel(suggestedLevel.value); transactionHash.value = ''; pendingTransaction.value = false; data.value = null; currencyOffset.value = 0; review.value = null; failed.value = null; note.value = null; load(); refreshPosition(); }, { immediate: true });
onMounted(() => { clock = setInterval(() => { now.value = Date.now() / 1000; }, 1000); });
onBeforeUnmount(() => { requestId++; clearInterval(clock); });
</script>

<style scoped>
/* Sizes are the type roles of src/assets/tokens.css. The hero title and the level figure are display sizes, kept as
   such; the page's gutter belongs to .bz-page-content and the header's layout to .bz-page-header. */
.rewards-view, .rewards-view * { box-sizing: border-box; }
.rewards-view { height: 100%; overflow-y: auto; overflow-x: hidden; color: var(--bz-fg); background: var(--bz-canvas); scroll-behavior: smooth; }
.rewards-view h1, .rewards-view h2, .rewards-view h3, .rewards-view p { margin: 0; color: inherit; }
.rewards-network, .membership-heading, .membership-position, .rewards-section-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--bz-space-4); }
.rewards-topline .bz-eyebrow { color: var(--bz-fg-mid); }
.rewards-network { justify-content: flex-end; font-size: var(--bz-type-meta); color: var(--bz-fg-mid); gap: var(--bz-space-2); }
.rewards-network .material-symbols-outlined { font-size: var(--bz-type-18); }
.rewards-hero { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(330px, .8fr); gap: clamp(var(--bz-space-5), 4vw, var(--bz-space-7)); padding: var(--bz-space-6) 0; align-items: start; }
.rewards-story { padding-top: var(--bz-space-4); }
.rewards-emblem { display: flex; align-items: center; gap: var(--bz-space-2); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); margin-bottom: var(--bz-space-6); }
.rewards-emblem img { width: 32px; height: 32px; object-fit: contain; }
.rewards-story h2 { font: 900 italic clamp(34px, 3.4vw, 48px)/1.12 var(--bz-font-metric); }
.rewards-story h2 > span { color: var(--bz-purple-100); }
.rewards-story .rewards-lead { color: var(--bz-fg-mid); font-size: var(--bz-type-lead); line-height: var(--bz-leading-lead); max-width: 520px; margin-top: var(--bz-space-5); }
.rewards-promise { display: flex; flex-wrap: wrap; gap: var(--bz-space-6); margin: var(--bz-space-7) 0; }
.rewards-promise > div { display: grid; grid-template-columns: 24px 1fr; gap: var(--bz-space-1) var(--bz-space-2); }
.rewards-promise .material-symbols-outlined { grid-row: span 2; color: var(--bz-purple-100); }
.rewards-promise strong { font-size: var(--bz-type-item-title); font-weight: 500; }
.rewards-promise div > span:last-child { color: var(--bz-fg-mid); font-size: var(--bz-type-label); }
.rewards-text-link { display: inline-flex; align-items: center; gap: var(--bz-space-2); color: var(--bz-purple-100); font-size: var(--bz-type-label); font-weight: 500; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: none; }
.rewards-text-link:hover { text-decoration: underline; color: var(--bz-fg); }
.rewards-text-link .material-symbols-outlined { font-size: var(--bz-type-18); }
.rewards-view .rewards-fineprint { font-size: var(--bz-type-meta); line-height: var(--bz-leading-body); color: var(--bz-fg-low); }
.rewards-story > .rewards-fineprint { max-width: 420px; margin-top: var(--bz-space-5); }
.membership-panel { min-width: 0; padding: var(--bz-space-6); border: 1px solid var(--bz-border-strong); border-top: 3px solid var(--bz-purple-300); border-radius: var(--bz-r-lg); background: var(--bz-panel); }
.membership-heading { gap: var(--bz-space-2); }
.membership-heading h2 { font-size: var(--bz-type-item-title); font-weight: 500; }
.membership-status { font-size: var(--bz-type-meta); color: var(--bz-fg-mid); padding: var(--bz-space-1) var(--bz-space-2); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-pill); text-align: center; }
.membership-status.is-earning { background: var(--bz-success-soft); color: var(--bz-fg); border-color: var(--bz-success); }
.membership-identity { display: flex; justify-content: space-between; align-items: center; padding: var(--bz-space-6) 0; }
.rewards-caption { display: block; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); }
.membership-level { display: block; font-size: var(--bz-type-28); line-height: 1; padding-top: var(--bz-space-2); }
.membership-level > span { font-size: 76px; margin-left: var(--bz-space-2); }
.membership-mark { width: 100px; height: 100px; overflow: visible; }
.membership-mark path { fill: var(--bz-panel); stroke: var(--bz-border-strong); stroke-width: 1.3; }
.membership-mark path.is-active { fill: var(--bz-purple-soft); stroke: var(--bz-purple-100); }
.membership-position { padding-bottom: var(--bz-space-5); border-bottom: 1px solid var(--bz-border); color: var(--bz-fg-mid); font-size: var(--bz-type-label); }
.membership-position strong { font-size: var(--bz-type-metric); color: var(--bz-fg); overflow-wrap: anywhere; text-align: right; }
.membership-entry { padding-top: var(--bz-space-5); }
.membership-entry label { display: block; font-size: var(--bz-type-label); margin-bottom: var(--bz-space-2); color: var(--bz-fg-mid); }
.stake-input { display: flex; align-items: center; padding: 0 var(--bz-space-3); background: var(--bz-canvas); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); min-width: 0; }
.stake-input:focus-within { outline: 2px solid var(--bz-purple-300); outline-offset: 2px; }
.stake-input input { width: 100%; min-width: 0; height: 52px; border: 0; outline: 0; background: none; color: var(--bz-fg); font: inherit; font-size: var(--bz-type-20); }
.stake-input > span { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); }
.stake-preview { min-height: 44px; padding: var(--bz-space-2) 0; color: var(--bz-fg-mid) !important; font-size: var(--bz-type-label); line-height: var(--bz-leading-body); }
.stake-preview strong { margin-left: var(--bz-space-1); color: var(--bz-fg); font-size: var(--bz-type-18); }
.stake-primary { width: 100%; justify-content: space-between; min-height: 44px; }
.membership-entry > .rewards-fineprint { margin-top: var(--bz-space-3); }
.rewards-availability { display: flex; gap: var(--bz-space-2); align-items: flex-start; padding-top: var(--bz-space-3); font-size: var(--bz-type-meta); color: var(--bz-fg-mid) !important; line-height: var(--bz-leading-body); }
.rewards-availability .material-symbols-outlined { font-size: var(--bz-type-18); flex-shrink: 0; }
.stake-review { display: grid; gap: var(--bz-space-2); border-block: 1px solid var(--bz-border-strong); margin-top: var(--bz-space-4); padding: var(--bz-space-4) 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.stake-review > div { display: flex; justify-content: flex-end; gap: var(--bz-space-2); flex-wrap: wrap; }
.rewards-notice { margin-top: var(--bz-space-4); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; justify-content: space-between; }
.rewards-transaction { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-2); margin-top: var(--bz-space-3) !important; font-size: var(--bz-type-label); color: var(--bz-fg-mid); }
.membership-manage { margin-top: var(--bz-space-5); padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.membership-manage summary { display: flex; justify-content: space-between; cursor: pointer; font-size: var(--bz-type-label); }
.membership-manage p { margin-block: var(--bz-space-3); font-size: var(--bz-type-meta); color: var(--bz-fg-mid); }
.membership-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); margin-top: var(--bz-space-3); }
.rewards-flow { display: grid; grid-template-columns: 1.2fr 1fr 1fr 1fr; gap: var(--bz-space-5); padding: var(--bz-space-7) 0; border-block: 1px solid var(--bz-border-strong); }
.rewards-flow-title .bz-eyebrow { margin-bottom: var(--bz-space-3); color: var(--bz-fg-low); }
.rewards-flow h2 { font: 900 italic var(--bz-type-24)/1.15 var(--bz-font-metric); }
.rewards-flow article { border-left: 1px solid var(--bz-border); padding-left: var(--bz-space-5); }
.rewards-flow article > .material-symbols-outlined { color: var(--bz-purple-100); font-size: var(--bz-type-24); margin-bottom: var(--bz-space-3); }
.rewards-flow h3 { font-size: var(--bz-type-item-title); font-weight: 500; margin-bottom: var(--bz-space-2); }
.rewards-flow article p { font-size: var(--bz-type-body); color: var(--bz-fg-mid); line-height: var(--bz-leading-body); }
.rewards-levels, .rewards-basket { padding: var(--bz-space-6) 0; scroll-margin-top: var(--bz-space-5); }
.rewards-section-heading { align-items: flex-end; margin-bottom: var(--bz-space-5); }
.rewards-section-heading .bz-eyebrow { color: var(--bz-fg-low); margin-bottom: var(--bz-space-2); }
.rewards-section-heading h2 { font: 900 italic var(--bz-type-24)/1.2 var(--bz-font-metric); }
.rewards-section-heading > p { font-size: var(--bz-type-body); color: var(--bz-fg-mid); line-height: var(--bz-leading-body); }
.level-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--bz-space-3); }
.level-option { display: flex; flex-direction: column; min-width: 0; font: inherit; padding: var(--bz-space-4) var(--bz-space-3); text-align: left; background: var(--bz-panel); color: var(--bz-fg); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); cursor: pointer; }
.level-option:hover { background: var(--bz-raised); }
.level-option.is-selected { border-color: var(--bz-control-selected-border); box-shadow: inset 0 0 0 1px var(--bz-control-selected-border); background: var(--bz-purple-soft); }
.level-option:disabled { cursor: default; }
.level-option-top { display: flex; justify-content: space-between; gap: var(--bz-space-2); align-items: center; margin-bottom: var(--bz-space-5); }
.level-option-top .bz-metric { font-size: var(--bz-type-20); }
.level-option-top .material-symbols-outlined { font-size: var(--bz-type-20); color: var(--bz-fg-mid); }
.level-threshold { font-size: var(--bz-type-metric); line-height: 1.1; overflow-wrap: anywhere; }
.level-unit, .level-option small { font-size: var(--bz-type-meta); color: var(--bz-fg-mid); margin-top: var(--bz-space-1); }
.level-allocation { display: flex; gap: var(--bz-space-1); margin: var(--bz-space-5) 0 var(--bz-space-4); }
.level-allocation span { height: 4px; flex: 1; background: var(--bz-border-strong); border-radius: var(--bz-r-pill); }
.level-allocation span.is-filled { background: var(--bz-purple-100); }
.level-grant { font-size: var(--bz-type-label); }
.level-explanation { display: flex; gap: var(--bz-space-3); align-items: flex-start; margin: var(--bz-space-5) 0 var(--bz-space-2); }
.level-explanation > span { color: var(--bz-purple-100); }
.level-explanation p { color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-reading); }
.level-explanation strong { color: var(--bz-fg); font-weight: 500; }
.level-explanation > a { flex-shrink: 0; }
.rewards-basket { border-top: 1px solid var(--bz-border-strong); }
.rewards-basket-intro { color: var(--bz-fg-mid) !important; font-size: var(--bz-type-body); line-height: var(--bz-leading-reading); max-width: 680px; margin-bottom: var(--bz-space-5) !important; }
.basket-welcome { display: flex; gap: var(--bz-space-5); align-items: center; padding: var(--bz-space-5); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-lg); background: var(--bz-panel); }
.basket-welcome > .material-symbols-outlined { font-size: var(--bz-type-28); color: var(--bz-purple-100); }
.basket-welcome > div { flex: 1; }
.basket-welcome h3 { font-size: var(--bz-type-item-title); font-weight: 500; margin-bottom: var(--bz-space-1); }
.basket-welcome p { font-size: var(--bz-type-body); color: var(--bz-fg-mid); line-height: var(--bz-leading-body); }
.basket-period, .basket-pagination { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-2); color: var(--bz-fg-mid); font-size: var(--bz-type-label); padding-bottom: var(--bz-space-3); }
.basket-period > span { flex: 1; }
.basket-currency { display: grid; grid-template-columns: 40px minmax(100px, 1fr) minmax(0, 2fr) auto; gap: var(--bz-space-4); align-items: center; padding: var(--bz-space-5) 0; border-top: 1px solid var(--bz-border); }
.currency-icon { display: grid; place-items: center; width: 40px; height: 40px; background: var(--bz-raised); border: 1px solid var(--bz-border); border-radius: 50%; color: var(--bz-purple-100); }
.currency-identity strong { font-size: var(--bz-type-item-title); overflow-wrap: anywhere; }
.currency-identity small, .currency-value small { display: block; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); margin-top: var(--bz-space-1); }
.currency-value { min-width: 0; text-align: right; }
.basket-amount { overflow-wrap: anywhere; font-size: var(--bz-type-metric); line-height: 1.2; }
.currency-error { color: var(--bz-danger); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); }
.basket-empty { padding: var(--bz-space-6) 0; color: var(--bz-fg-mid) !important; }
.basket-pagination { justify-content: flex-end; padding-top: var(--bz-space-4); }
.basket-footnotes { display: grid; gap: var(--bz-space-2); margin-top: var(--bz-space-5); }
.basket-footnotes p { display: flex; gap: var(--bz-space-2); font-size: var(--bz-type-meta); color: var(--bz-fg-low); line-height: var(--bz-leading-body); }
.basket-footnotes .material-symbols-outlined { font-size: var(--bz-type-16); flex-shrink: 0; }
.rewards-legacy { padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border); }
.rewards-legacy > summary { cursor: pointer; color: var(--bz-fg-mid); margin-bottom: var(--bz-space-4); font-size: var(--bz-type-label); }
.rewards-view button:focus-visible, .rewards-view a:focus-visible, .rewards-view summary:focus-visible, .rewards-view [tabindex="0"]:focus-visible { outline: 2px solid var(--bz-purple-100); outline-offset: 4px; }
@media (max-width: 1150px) { .level-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } .rewards-flow { grid-template-columns: repeat(3, minmax(0, 1fr)); } .rewards-flow-title { grid-column: 1/-1; } .rewards-flow article:first-of-type { padding-left: 0; border-left: 0; } }
@media (max-width: 850px) { .rewards-hero { grid-template-columns: 1fr; } .membership-panel { width: 100%; } .rewards-section-heading { flex-wrap: wrap; align-items: center; } .rewards-promise { margin: var(--bz-space-5) 0; } }
@media (max-width: 700px) { .level-explanation { flex-wrap: wrap; } .level-explanation p { flex: 1; min-width: 180px; } .level-explanation > a { margin-left: calc(var(--bz-type-24) + var(--bz-space-3)); } }
@media (max-width: 550px) {
  .membership-panel { padding: var(--bz-space-5); }
  .level-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rewards-flow { grid-template-columns: 1fr; gap: var(--bz-space-5); }
  .rewards-flow article { border-left: 0; border-top: 1px solid var(--bz-border); padding: var(--bz-space-4) 0 0; }
  .basket-currency { grid-template-columns: 32px minmax(0, 1fr); gap: var(--bz-space-3); }
  .currency-icon { width: 32px; height: 32px; font-size: var(--bz-type-18); }
  .currency-value, .basket-currency > button { grid-column: 2; text-align: left; justify-self: start; max-width: 100%; }
  .basket-welcome { flex-wrap: wrap; padding: var(--bz-space-4); gap: var(--bz-space-3); }
  .basket-welcome > div { flex-basis: calc(100% - var(--bz-space-7)); }
  .basket-welcome > button { margin-left: calc(var(--bz-type-28) + var(--bz-space-3)); }
}
@media (prefers-reduced-motion: reduce) { .rewards-view { scroll-behavior: auto; } }
</style>
