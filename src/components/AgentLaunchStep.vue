<template>
  <section class="agent-launch-section agent-next" :aria-label="$t('agentScreen.launchSection')" :data-tour-variant="!agent || generating ? 'pending' : undefined" data-i18n-skip>
    <header><span class="agent-stage-label">03 / {{ $t('agentScreen.launchStage') }}</span><h2 class="fira-sans-condensed-black-italic">{{ $t('agentScreen.launchSection') }}</h2></header>
    <ol class="agent-next__steps">
      <li><span class="agent-next__number fira-sans-condensed-black-italic">1</span><div><h3>{{ $t('agentScreen.launchSlotTitle') }}</h3>
        <p v-if="attached">{{ network }} · #{{ agent.tokenId }}</p>
        <template v-else>
          <p>{{ $t('agentScreen.launchSlotText') }}</p>
          <button v-if="!connected" class="bz-btn bz-btn--secondary" v-tip="$t('agentScreen.launchConnectTip')" @click="connect">{{ $t('agentScreen.launchConnect') }}</button>
          <div v-else class="agent-next__slot">
            <select v-model="slotId" :disabled="!!off.pick" :aria-label="$t('agentScreen.launchSlotLabel')" v-tip="off.pick || $t('agentScreen.launchSlotPickTip')"><option value="">{{ $t('agentScreen.launchSlotPick') }}</option><option v-for="slot in slots" :key="slot.tokenId" :value="slot.tokenId">#{{ slot.tokenId }}{{ slot.name ? ' · ' + slot.name : '' }}</option></select>
            <button class="bz-btn bz-btn--secondary" :disabled="!!off.find" v-tip="off.find || $t('agentScreen.launchFindTip')" @click="refresh">{{ $t('agentScreen.launchFind') }}</button>
          </div>
          <button v-if="slotId" class="bz-btn" :class="lead === 'attach' ? 'bz-btn--primary' : 'bz-btn--secondary'" :disabled="!!off.busy" v-tip="off.busy || $t('agentScreen.launchAttachTip')" @click="perform(() => attach(slotId), 'agentScreen.launchFailAttach')">{{ $t('agentScreen.launchAttach') }}</button>
          <button v-if="connected && configured" class="bz-btn bz-btn--ghost" :disabled="!!off.review" v-tip="off.review || $t('agentScreen.launchReviewTip')" @click="reviewSlot">{{ $t('agentScreen.launchReview') }}</button>
          <div v-if="sale" class="agent-slot-review" :aria-label="$t('agentScreen.launchReviewLabel')">
            <p>{{ $t('agentScreen.launchSalePrice', { price: sale.priceDisplay, reserve: sale.reserveDisplay, network }) }}</p>
            <p>{{ sale.reason || $t('agentScreen.launchSaleNote') }}</p>
            <button class="bz-btn" :class="lead === 'buy' ? 'bz-btn--primary' : 'bz-btn--secondary'" :disabled="!!off.buy" v-tip="off.buy || $t('agentScreen.launchBuyTip')" @click="buySlot">{{ $t('agentScreen.launchBuy') }}</button>
            <button class="bz-btn bz-btn--ghost" :disabled="!!off.busy" v-tip="off.busy || $t('agentScreen.launchCancelTip')" @click="sale = null">{{ $t('agentScreen.launchCancel') }}</button>
          </div>
          <p v-if="inWallet && !purchasePending" role="status">{{ $t('agentScreen.launchInWallet') }}</p>
          <button v-if="walletStuck" class="bz-btn bz-btn--ghost" v-tip="$t('agentScreen.launchStopWaitingTip')" @click="stopWaiting">{{ $t('agentScreen.launchStopWaiting') }}</button>
          <p v-if="purchase" role="status"><a :href="`${explorer}/tx/${purchase.hash}`" target="_blank" rel="noopener noreferrer" v-tip="$t('agentScreen.launchTxTip')">{{ $t('agentScreen.launchTxLink') }}</a> · <span class="agent-slot-status" :tabindex="purchasePending ? 0 : null" v-tip="purchasePending ? $t('agentScreen.launchTxPendingTip') : ''">{{ $t(purchaseStatus) }}</span></p>
          <button v-if="purchasePending" class="bz-btn bz-btn--ghost" :disabled="!!off.busy" v-tip="off.busy || $t('agentScreen.launchCheckTip')" @click="checkSlot">{{ $t('agentScreen.launchCheck') }}</button>
          <p v-if="searched && !slots.length">{{ $t('agentScreen.launchNoSlots') }}</p>
        </template>
      </div></li>
      <li><span class="agent-next__number fira-sans-condensed-black-italic">2</span><div><h3>{{ $t('agentScreen.launchIdentityTitle') }}</h3><p>{{ $t('agentScreen.launchIdentityText') }}</p>
        <button class="bz-btn bz-btn--secondary" :disabled="!!off.publish" v-tip="off.publish || $t('agentScreen.launchIdentityTip')" @click="publish(agent)">{{ $t('agentScreen.launchIdentityTitle') }}</button>
        <small v-if="ready && !token">{{ $t('agentScreen.launchIdentityReady') }}</small>
        <small v-if="token">{{ $t('agentScreen.launchIdentityLocked') }}</small>
      </div></li>
      <li><span class="agent-next__number fira-sans-condensed-black-italic">3</span><div><h3>{{ $t('agentScreen.launchTokenTitle') }}</h3><p>{{ $t('agentScreen.launchPair', { token: symbol ? '$' + symbol : $t('agentScreen.launchTokenFallback'), network }) }}</p><p>{{ $t('agentScreen.launchTokenText') }}</p>
        <button v-if="pending" class="bz-btn bz-btn--secondary" :disabled="!!off.check" v-tip="off.check || $t('agentScreen.launchCheckIssuanceTip')" @click="check(agent)">{{ $t('agentScreen.launchCheckIssuance') }}</button>
        <button v-else-if="!token" class="bz-btn" :class="lead === 'launch' ? 'bz-btn--primary' : 'bz-btn--secondary'" :disabled="!!off.launch" v-tip="off.launch || $t('agentScreen.launchTokenTip')" @click="launch(agent)">{{ launching ? $t('agentScreen.launchWaiting') : $t('agentScreen.launchTokenTitle') }}</button>
        <p v-else class="agent-next__success">{{ $t('agentScreen.launchTokenDone') }}</p>
      </div></li>
    </ol>
    <p v-if="error" role="alert" class="agent-next__error" :tabindex="errorDetail ? 0 : undefined" v-tip="errorDetail ? { name: $t('agentScreen.launchErrorDetail'), text: errorDetail } : ''">{{ error }}</p>
    <p v-if="!configured" class="agent-next__hint">{{ $t('agentScreen.launchNotConfigured') }}</p>
    <footer><span>{{ $t('agentScreen.launchOr') }}</span><button class="bz-btn" :class="lead === 'roleplay' ? 'bz-btn--primary' : 'bz-btn--secondary'" :disabled="!!off.roleplay" v-tip="off.roleplay || $t('agentScreen.launchRoleplayTip')" @click="perform(startRoleplay, 'agentScreen.launchFailRoleplay')"><span class="material-symbols-outlined" aria-hidden="true">chat_bubble</span>{{ $t('agentScreen.launchRoleplay') }}</button><small>{{ $t('agentScreen.launchRoleplayNote') }}</small></footer>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { web3Service } from '../services/web3.service.js';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../config/web3.config.js';
import { readSlotSale, mintAgentSlot, slotPurchaseFor, pendingSlotPurchase, checkSlotPurchases, slotPurchase, slotCheckFailure, slotKind, slotPurchaseInWallet, stopWaitingForWallet, WALLET_PATIENCE } from '../services/agentSlotMint.js';
import { companionTokenService } from '../services/companionToken.service.js';
import { i18n } from '../i18n/index.js';
import { screenError, failureText, failureDetail } from './skills/serviceError.js';
const props = defineProps({agent:Object, network:String,symbol:String, attached:Boolean,owned:Boolean,ready:Boolean,token:String,pending:Boolean,configured:Boolean,launching:Boolean,generating:Boolean,connected:Boolean,connect:Function,attach:Function,publish:Function,launch:Function,check:Function,startRoleplay:Function,loadSlots:{type:Function,default:()=>companionTokenService.getOwnedAgentSlots()}});
const sale=ref(null);
// The slot purchase shown is the journal's, kept on this device: it outlives navigation and restarts. Only the connected
// account's shows, as only its own blocks its next. One awaiting confirmation is shown whichever agent it is for; else
// the one a check was just asked about, which may have been journaled without its agent; else this agent's latest.
// inWallet: another purchase is in the wallet's hands, not yet journaled, so there is nothing to show but that.
const journal=ref(0),checkedHash=ref(''),inWallet=ref(false),journalChanged=()=>{journal.value++;inWallet.value=false;};
// A purchase in the wallet's hands has no timeout, as the wallet may still answer; after WALLET_PATIENCE the owner may
// stop waiting for it, once their wallet is checked. The journal's guard still finds a purchase the wallet sent.
const now=ref(Date.now());let clock;
onMounted(()=>{window.addEventListener('bonzai:protocol-transactions',journalChanged);clock=setInterval(()=>{now.value=Date.now();},1000);});
onBeforeUnmount(()=>{window.removeEventListener('bonzai:protocol-transactions',journalChanged);clearInterval(clock);});
// The clock is read first: the hold is not reactive, so the clock is what makes this look again.
const walletStuck=computed(()=>{const at=now.value;void journal.value;const hold=slotPurchaseInWallet(web3Service.state.walletAddress);return !!hold&&at-hold.since>=WALLET_PATIENCE;});
const stopWaiting=()=>{stopWaitingForWallet(web3Service.state.walletAddress);inWallet.value=false;journal.value++;};
const purchase=computed(()=>{
  void journal.value;
  const account=web3Service.state.walletAddress,checked=slotPurchase(checkedHash.value);
  return pendingSlotPurchase(account)||(account&&checked?.from?.toLowerCase()===account.toLowerCase()?checked:null)||slotPurchaseFor(props.agent?.id,account);
});
const purchasePending=computed(()=>purchase.value?.status==='pending');
const PURCHASE_STATUS={pending:'agentScreen.launchTxPending',confirmed:'agentScreen.launchTxDone',reverted:'agentScreen.launchReverted',replaced:'agentScreen.launchTxReplaced',cancelled:'agentScreen.launchTxCancelled'};
// A transaction to the slot collection that this device journaled without saying what it was for, and whose calldata a
// check could not read: it is said as unknown, never as a slot minted.
const purchaseStatus=computed(()=>slotKind(purchase.value)==='unknown'?(purchasePending.value?'agentScreen.launchTxUnknownPending':'agentScreen.launchTxUnknown'):PURCHASE_STATUS[purchase.value?.status]||PURCHASE_STATUS.pending);
// The step is busy for the account that started an action: another account, once connected, is not held by it, as
// the wallet's hold on a purchase is the account's (review 36).
// shallowRef: the run is compared by identity, which a reactive proxy would break.
const busyRun=shallowRef(null),busy=computed(()=>!!busyRun.value&&busyRun.value.account===web3Service.state.walletAddress);
const error=ref(''),errorDetail=ref(null),slots=ref([]),slotId=ref(''),searched=ref(false);
const explorer=CONFIG.networks[ECONOMY_NETWORK_KEY].explorer;
// Why each control is off, in the reader's language, or '' while it is on: the first reason that holds.
const first = (...reasons) => { const hit = reasons.find(([holds]) => holds); return hit ? i18n.t(`agentScreen.${hit[1]}`) : ''; };
const off = computed(() => {
  const wait = [busy.value, 'launchWhyBusy'], openTx = [purchasePending.value, 'launchWhyTxOpen'];
  return {
    busy: first(wait),
    pick: first([!slots.value.length, 'launchWhyNoSlots'], wait),
    find: first([!props.agent, 'launchWhyNoAgent'], wait),
    review: first(openTx, wait),
    buy: sale.value?.reason || first(openTx, wait),
    publish: first([!!props.token, 'launchIdentityLocked'], [!props.owned, 'launchWhyNotOwned'], [props.launching, 'launchWhyLaunching'], wait),
    launch: first([!props.owned, 'launchWhyNotOwned'], [!props.ready, 'launchWhyNotReady'], [props.launching, 'launchWhyLaunching'], wait),
    check: first([props.launching, 'launchWhyLaunching'], wait),
    roleplay: first([!props.agent, 'launchWhyNoAgent'], [props.generating, 'launchWhyGenerating'], [props.launching, 'launchWhyLaunching'], wait),
  };
});
// One filled button per state: the step's next usable action. Launch once the slot is attached and the identity
// published; else the slot being bought or attached; else Start roleplay once the agent is saved. Until then the
// creator leads, and nothing here is filled.
const lead = computed(() => {
  const o = off.value;
  if (!props.token && !props.pending && !o.launch) return 'launch';
  if (!props.attached && sale.value && !o.buy) return 'buy';
  if (!props.attached && slotId.value && !o.busy) return 'attach';
  return o.roleplay ? '' : 'roleplay';
});
const reviewSlot=()=>perform(async()=>{if(purchasePending.value)throw screenError('agentScreen.launchWhyTxOpen');sale.value=await readSlotSale();},'agentScreen.launchFailSale');
// Awaiting confirmation is not a failure, and is never passed over in silence: a purchase the journal has shows its
// pending line, and one still in the wallet's hands says so.
const buySlot=()=>perform(async()=>{
  if(!sale.value || sale.value.reason || purchasePending.value)return;
  const account=web3Service.state.walletAddress;
  try{await mintAgentSlot(sale.value,{agentId:props.agent?.id});if(account===web3Service.state.walletAddress)sale.value=null;}
  catch(e){if(account!==web3Service.state.walletAddress||e.stoppedWaiting)return;if(!e.confirmationPending)throw e;journal.value++;inWallet.value=!purchasePending.value;}
},'agentScreen.launchFailBuy');
// A receipt the network would not give is a failed check, its reason in the tip; the purchase stays pending.
const checkSlot=()=>perform(async()=>{
  const row=purchase.value;checkedHash.value=row?.originalHash||'';
  await checkSlotPurchases();journal.value++;
  if(purchasePending.value){const reason=slotCheckFailure(row);throw reason?Object.assign(screenError('agentScreen.launchFailCheck'),{detail:reason}):screenError('agentScreen.launchAwaiting');}
  sale.value=null;
  if(purchase.value?.status==='confirmed'&&props.connected){slots.value=await props.loadSlots();searched.value=true;}
},'agentScreen.launchFailCheck');
watch(()=>web3Service.state.walletAddress,()=>{sale.value=null;slots.value=[];slotId.value='';searched.value=false;checkedHash.value='';inWallet.value=false;});
// A step that fails says so in the screen's words; what the wallet or network said waits in a tip.
async function perform(action, failKey){const run={account:web3Service.state.walletAddress};busyRun.value=run;error.value='';errorDetail.value=null;inWallet.value=false;try{await action();}catch(e){if(run.account===web3Service.state.walletAddress){error.value=failureText(e, failKey);errorDetail.value=failureDetail(e);}}finally{if(busyRun.value===run)busyRun.value=null;}}
const refresh=()=>perform(async()=>{slots.value=await props.loadSlots();searched.value=true;slotId.value='';},'agentScreen.launchFailSlots');
</script>
<style scoped>
.agent-next{display:flex;flex-direction:column;gap:var(--bz-space-5);min-width:0;color:var(--bz-fg)}
.agent-next h2{margin:var(--bz-space-2) 0 0;font-size:var(--bz-size-h1);line-height:var(--bz-leading-view-title)}
.agent-next h3{margin:0 0 var(--bz-space-2);font-size:var(--bz-type-item-title);font-weight:var(--bz-weight-strong);line-height:var(--bz-leading-item-title)}
.agent-next__steps{list-style:none;padding:0;margin:0;display:grid;gap:var(--bz-space-6)}
/* The accent read 2.1:1 on the panel as link text: links here are the text colour, underlined, as across the app. */
.agent-next a{color:var(--bz-fg);text-decoration:underline;text-underline-offset:.15em}
.agent-next__steps li{display:grid;grid-template-columns:var(--bz-space-6) minmax(0,1fr);gap:var(--bz-space-3)}
/* Large text, so 3:1 is the floor; the accent fell below it in the warm theme. */
.agent-next__number{color:var(--bz-fg-mid);font-size:var(--bz-type-metric);line-height:var(--bz-leading-view-title)}
.agent-next p,.agent-next small{color:var(--bz-muted);font-size:var(--bz-size-data);line-height:var(--bz-leading-reading);margin:0 0 var(--bz-space-3);overflow-wrap:anywhere}
.agent-next small{display:block;margin:var(--bz-space-2) 0 0}
.agent-next__slot{display:flex;flex-wrap:wrap;gap:var(--bz-space-2);margin-bottom:var(--bz-space-3)}
.agent-next select{flex:1;min-width:calc(var(--bz-space-8) + var(--bz-space-6));max-width:100%;min-height:calc(var(--bz-space-6) + var(--bz-space-2));padding:0 var(--bz-space-6) 0 var(--bz-space-3);border:1px solid var(--bz-border);border-radius:var(--bz-r-sm);background:var(--bz-panel);color:var(--bz-fg)}
.agent-next .bz-btn{white-space:normal;height:auto;min-height:calc(var(--bz-space-6) + var(--bz-space-2))}
.agent-next footer{margin-top:auto;border-top:1px solid var(--bz-border);padding-top:var(--bz-space-5);display:grid;gap:var(--bz-space-2);text-align:center}
.agent-next footer>span{color:var(--bz-muted);font-size:var(--bz-size-data)}
.agent-next .agent-next__error{color:var(--bz-danger)}
.agent-next .agent-next__success{color:var(--bz-success)}
</style>
