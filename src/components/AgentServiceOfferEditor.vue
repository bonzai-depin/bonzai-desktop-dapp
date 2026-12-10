<template>
  <Teleport to="body"><div class="bz-modal-overlay" @click.self="close">
    <section ref="dialog" class="bz-modal service-editor" role="dialog" aria-modal="true" :aria-label="$t('agentScreen.offerTitle')" data-i18n-skip>
      <header class="bz-modal__header"><div><p class="bz-eyebrow">{{ $t('agentScreen.offerProvider') }}</p><h2 class="bz-h2">{{ $t('agentScreen.offerTitle') }}</h2></div><BzCloseButton :disabled="busy" @click="close" /></header>
      <form @submit.prevent="publish">
        <label>{{ $t('agentScreen.offerAgent') }}<select v-model="agentId" required :disabled="busy || !!initialAgentId"><option value="">{{ $t('agentScreen.offerChooseAgent') }}</option><option v-for="agent in agents" :key="agent.id" :value="agent.id">{{ agent.name }}</option></select></label>
        <p v-if="!agents.length" class="bz-meta">{{ $t('agentScreen.offerNoAgents') }}</p>
        <fieldset class="service-editor__kind" :disabled="busy"><legend>{{ $t('agentScreen.offerWhat') }}</legend>
          <label><input v-model="kind" type="radio" name="service-kind" value="expertise" /><span>{{ $t('agentScreen.offerExpertise') }}</span></label>
          <label><input v-model="kind" type="radio" name="service-kind" value="rendering" /><span>{{ $t('agentScreen.offerRendering') }}</span></label>
        </fieldset>
        <div class="service-editor__pair"><label>{{ $t('agentScreen.offerServiceTitle') }}<input v-model="draft.title" maxlength="100" required :placeholder="$t('agentScreen.offerTitlePlaceholder')" /></label><label>{{ $t('agentScreen.offerPrice') }}<input v-model="draft.price" required inputmode="decimal" placeholder="100" /></label></div>
        <label>{{ $t('agentScreen.offerReceives') }}<textarea v-model="draft.outcome" maxlength="600" required :placeholder="kind === 'rendering' ? $t('agentScreen.offerRenderOutcome') : $t('agentScreen.offerExpertiseOutcome')" /></label>
        <template v-if="kind === 'rendering'">
          <label>{{ $t('agentScreen.offerSettings') }}<select v-model="renderSettings" required :disabled="busy || !measured.length"><option v-for="r in measured" :key="r.settings" :value="r.settings">{{ settingsLabel(r.settings) }}</option></select></label>
          <p v-if="!measured.length" class="service-editor__empty">{{ $t('agentScreen.offerRenderFirst') }}</p>
          <p v-else-if="chosenRendering" class="bz-meta">{{ $tc('agentScreen.offerMeasured', chosenRendering.measured, { seconds: chosenRendering.secondsPerShot }) }}</p>
          <label class="service-editor__consent"><input v-model="h3Accepted" type="checkbox" required /><span>{{ $t('agentScreen.offerH3Accept') }} <a href="https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">{{ $t('agentScreen.h3License') }}</a></span></label>
          <p class="bz-meta">{{ $t('agentScreen.offerRenderNote') }}</p>
        </template>
        <template v-else>
        <div class="service-editor__heading"><h3 class="bz-h3">{{ $t('agentScreen.offerTokenized') }}</h3><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" v-tip="$t(busy ? 'agentScreen.busy' : 'agentScreen.refreshAssetsTip')" @click="loadAssets">{{ $t('agentScreen.offerRefresh') }}</button></div>
        <p class="bz-meta">{{ $t('agentScreen.offerSelect') }}</p>
        <p v-if="!inventory.length" class="service-editor__empty">{{ $t('agentScreen.offerNoAssets') }}</p>
        <div class="service-editor__assets">
          <article v-for="item in inventory" :key="item.id" :class="{chosen:choices[item.id]}">
            <button type="button" class="service-asset-choice" :aria-pressed="!!choices[item.id]" :disabled="busy || !!inspecting" v-tip="$t(busy || inspecting ? 'agentScreen.busy' : choices[item.id] ? 'agentScreen.assetRemoveTip' : 'agentScreen.assetAddTip')" @click="choose(item)">
              <span class="material-symbols-outlined" aria-hidden="true">{{ choices[item.id] ? 'check_circle' : item.contentType==='training' ? 'neurology' : 'library_books' }}</span>
              <span><strong>{{ sources[item.id]?.title || item.title || $t(item.contentType==='training' ? 'agentScreen.offerModel' : 'agentScreen.offerContent') }}</strong><small>{{ item.contentType }} · #{{ item.tokenId }}</small></span><span v-if="inspecting===item.id">{{ $t('agentScreen.offerChecking') }}</span>
            </button>
            <template v-if="choices[item.id]"><label>{{ $t('agentScreen.offerAccess') }}<select v-model="choices[item.id].use"><option v-for="use in sources[item.id].uses" :key="use" :value="use">{{ $t(useLabels[use]) }}</option></select></label><label>{{ $t('agentScreen.offerLicense') }}<input v-model="choices[item.id].license" required maxlength="1000" :placeholder="$t('agentScreen.offerLicensePlaceholder')" /></label></template>
          </article>
        </div>
        <label>{{ $t('agentScreen.offerCapability') }}<select v-model="capability"><option v-for="cap in capabilities" :key="cap.id" :value="cap.id">{{ $t(cap.label) }}</option></select></label>
        <label class="service-editor__consent"><input type="checkbox" v-model="draft.rightsConfirmed" required /> <span>{{ $t('agentScreen.offerRights') }}</span></label>
        <p class="bz-meta">{{ $t('agentScreen.offerAccessNote') }}</p>
        </template>
        <p v-if="error" class="service-editor__error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ $t(notice) }}</p>
        <footer><button type="button" class="bz-btn bz-btn--ghost" :disabled="busy || !agentId" v-tip="$t(busy ? 'agentScreen.busy' : !agentId ? 'agentScreen.whyAgent' : 'agentScreen.saveDraftTip')" @click="save">{{ $t('agentScreen.offerSave') }}</button><button class="bz-btn bz-btn--primary" :disabled="busy || !!inspecting || !agentId || !!missing" v-tip="$t(busy || inspecting ? 'agentScreen.busy' : !agentId ? 'agentScreen.whyAgent' : missing ? `agentScreen.${missing}` : 'agentScreen.publishTip')">{{ $t(busy ? 'agentScreen.offerCheckingPackage' : 'agentScreen.offerSign') }}</button></footer>
      </form>
    </section>
  </div></Teleport>
</template>
<script setup>
import {ref,reactive,computed,watch,onMounted} from 'vue';
import BzCloseButton from './BzCloseButton.vue';
import {useModalAccessibility} from '../composables/useModalAccessibility.js';
import {publishWorker} from '../services/agentWorkers.service.js';
import {renderingOfferDraft} from '../services/agentServiceOffer.js';
import {RENDER_TIMINGS_KEY,measuredRendering,settingsParts} from '../shared/renderEstimate.js';
import {operationError,operationText} from '../i18n/operations.js';
import {useI18n} from '../i18n/index.js';
const props=defineProps({agents:{type:Array,default:()=>[]},initialAgentId:{type:String,default:''}}),emit=defineEmits(['close','published']);
const i18n=useI18n();
const dialog=ref(null),agentId=ref(''),busy=ref(false),inspecting=ref(''),error=ref(''),notice=ref(''),inventory=ref([]),sources=reactive({}),choices=reactive({}),capability=ref('text');
const draft=reactive({title:'',outcome:'',price:'',rightsConfirmed:false});
// A rendering offer states only what this device measured: the settings a shot rendered at here and the median time it took.
const kind=ref('expertise'),renderTimings=ref({}),renderSettings=ref(''),h3Accepted=ref(false);
const measured=computed(()=>measuredRendering(renderTimings.value));
const chosenRendering=computed(()=>measured.value.find(r=>r.settings===renderSettings.value)||null);
watch(measured,list=>{if(!list.some(r=>r.settings===renderSettings.value))renderSettings.value=list[0]?.settings||'';},{immediate:true});
const missing=computed(()=>kind.value==='rendering'?(!measured.value.length?'whyMeasured':!h3Accepted.value?'whyH3':''):(!selected.value.length?'whyAsset':''));
const settingsLabel=settings=>{const p=settingsParts(settings);return p?operationText('{width}×{height} · {frames} frames · {steps} steps',i18n.locale.value,p):settings;};
async function loadTimings(){try{renderTimings.value=(await window.electronAPI.store.get(RENDER_TIMINGS_KEY))||{};}catch{renderTimings.value={};}}
const useLabels={knowledge:'agentScreen.offerUseKnowledge',model:'agentScreen.offerUseModel',delivery:'agentScreen.offerUseDelivery'};
const selected=computed(()=>Object.entries(choices).filter(([,v])=>v).map(([id,v])=>({id,...v})));
const capabilities=computed(()=> selected.value.some(a=>a.use==='delivery') ? [{id:'assets',label:'agentScreen.offerCapAssets'}] : selected.value.some(a=>a.use==='model') ? [{id:'text',label:'agentScreen.offerCapText'},{id:'3d',label:'agentScreen.offerCap3d'},{id:'skill',label:'agentScreen.offerCapSkill'}] : [
  {id:'text',label:'agentScreen.offerCapText'},...(selected.value.some(a=>a.use==='knowledge')?[{id:'image',label:'agentScreen.offerCapImage'},{id:'audio',label:'agentScreen.offerCapAudio'},{id:'music',label:'agentScreen.offerCapMusic'},{id:'video',label:'agentScreen.offerCapVideo'},{id:'3d',label:'agentScreen.offerCap3d'},{id:'skill',label:'agentScreen.offerCapSkill'}]:[]),
  ...(selected.value.some(a=>a.use==='delivery')?[{id:'assets',label:'agentScreen.offerCapAssets'}]:[])]);
watch(capabilities,list=>{if(!list.some(c=>c.id===capability.value))capability.value=list[0].id;});
const close=()=>{if(!busy.value)emit('close');};useModalAccessibility(dialog,{onClose:close});
async function loadAssets(){try{inventory.value=await window.electronAPI.agentServiceAssets();}catch(e){error.value=operationError(e,i18n.locale.value);}}
async function choose(item){if(choices[item.id]){delete choices[item.id];return;}const selectedAgent=agentId.value;inspecting.value=item.id;error.value='';try{const source=await window.electronAPI.agentServiceAssetInspect(item.id);if(agentId.value!==selectedAgent)return;sources[item.id]=source;choices[item.id]={use:sources[item.id].uses[0],license:''};}catch(e){error.value=operationError(e,i18n.locale.value);}finally{inspecting.value='';}}
async function save(){error.value='';try{await window.electronAPI.store.set(`agentServiceDraft:${agentId.value}`,JSON.parse(JSON.stringify({...draft,assets:selected.value,capability:capability.value,kind:kind.value,renderSettings:renderSettings.value})));notice.value='agentScreen.offerSaved';}catch(e){error.value=operationError(e,i18n.locale.value);}}
watch(agentId,async id=>{Object.keys(choices).forEach(k=>delete choices[k]);Object.assign(draft,{title:'',outcome:'',price:'',rightsConfirmed:false});notice.value='';if(!id)return;try{const saved=await window.electronAPI.store.get(`agentServiceDraft:${id}`);if(id!==agentId.value)return;if(saved){Object.assign(draft,{title:saved.title,outcome:saved.outcome,price:saved.price,rightsConfirmed:false});for(const asset of saved.assets||[]){if(id!==agentId.value)return;const item=inventory.value.find(i=>i.id===asset.id);if(item){await choose(item);if(choices[item.id])Object.assign(choices[item.id],{use:asset.use,license:asset.license});}}capability.value=saved.capability||'text';kind.value=saved.kind==='rendering'?'rendering':'expertise';if(measured.value.some(r=>r.settings===saved.renderSettings))renderSettings.value=saved.renderSettings;}}catch(e){error.value=operationError(e,i18n.locale.value);}});
async function publish(){busy.value=true;error.value='';try{
  if(kind.value==='rendering'){
    // The figures are read again from what this device measured, at the moment the offer is signed.
    await loadTimings();
    const offer=renderingOfferDraft({timings:renderTimings.value,settings:renderSettings.value,accepted:h3Accepted.value,title:draft.title,outcome:draft.outcome,price:draft.price});
    const descriptor=await publishWorker(props.agents.find(a=>a.id===agentId.value),offer.capabilities,[],offer.defaults,null,offer.service);emit('published',descriptor);emit('close');return;
  }
  const assets=selected.value;
  if(capability.value!=='assets' && assets.some(a=>a.use==='delivery')) throw new Error('Choose original delivery as the service capability, or remove download access from this offer.');
  if(capability.value==='assets' && assets.some(a=>a.use!=='delivery')) throw new Error('An original delivery offer may contain only assets licensed for delivery.');
  const descriptor=await publishWorker(props.agents.find(a=>a.id===agentId.value),[capability.value],[],{},null,{...draft,assets});await save();emit('published',descriptor);emit('close');
}catch(e){error.value=operationError(e,i18n.locale.value);}finally{busy.value=false;}}
onMounted(async()=>{await Promise.all([loadAssets(),loadTimings()]);agentId.value=props.initialAgentId;});
</script>
<style scoped>
/* The model's licence: a link that reads at 4.5:1 and looks like one in every theme. */
.service-editor__consent a{color:var(--bz-fg);text-decoration:underline;text-underline-offset:.15em}
.service-editor{width:min(820px,calc(100vw - 32px));max-height:calc(100dvh - 32px);display:flex;flex-direction:column;overflow:hidden;color:var(--bz-fg)}
.service-editor h2,.service-editor h3,.service-editor p{margin:0}.service-editor form{overflow:auto;padding:24px;display:grid;gap:20px}.service-editor label{display:grid;gap:8px;color:var(--bz-fg-mid);font-size:13px}.service-editor input:not([type=checkbox]),.service-editor select,.service-editor textarea{box-sizing:border-box;width:100%;min-width:0;background-color:var(--bz-canvas);color:var(--bz-fg);border:1px solid var(--bz-border-strong);border-radius:var(--bz-r);padding:12px;font:inherit}.service-editor select{padding-right:40px}.service-editor textarea{min-height:90px;resize:vertical}.service-editor__pair{display:grid;grid-template-columns:2fr 1fr;gap:16px}.service-editor__heading,footer{display:flex;align-items:center;justify-content:space-between;gap:16px}.service-editor__assets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.service-editor__assets article{border:1px solid var(--bz-border);border-radius:var(--bz-r-md);padding:16px;display:grid;gap:12px;align-content:start}.service-editor__assets article.chosen{border-color:var(--bz-accent)}.service-asset-choice{display:flex;align-items:center;gap:12px;width:100%;border:0;background:none;text-align:left;color:var(--bz-fg);cursor:pointer;padding:0}.service-asset-choice span{min-width:0}.service-asset-choice strong{display:block;overflow-wrap:anywhere}.service-asset-choice small{display:block;color:var(--bz-fg-mid);margin-top:4px}.service-asset-choice>.material-symbols-outlined{color:var(--bz-accent)}.service-editor label.service-editor__consent{display:flex;align-items:center;gap:12px}.service-editor__empty{padding:24px;border:1px dashed var(--bz-border);border-radius:var(--bz-r);color:var(--bz-fg-mid)}.service-editor__error{color:var(--bz-danger)}.service-editor__kind{display:flex;flex-wrap:wrap;gap:var(--bz-space-2);border:0;padding:0;margin:0}.service-editor__kind legend{padding:0;margin-bottom:var(--bz-space-2);color:var(--bz-fg-mid);font-size:var(--bz-type-13)}.service-editor__kind label{display:flex;align-items:center;gap:var(--bz-space-2);padding:var(--bz-space-2) var(--bz-space-4);border:1px solid var(--bz-border-strong);border-radius:var(--bz-r);color:var(--bz-fg);cursor:pointer}.service-editor__kind label:has(input:checked){border-color:var(--bz-accent);background:var(--bz-accent-soft)}.service-editor__kind input{accent-color:var(--bz-accent)}footer{padding-top:8px;border-top:1px solid var(--bz-border)}@media(max-width:600px){.service-editor form{padding:16px}.service-editor__pair,.service-editor__assets{grid-template-columns:1fr}.service-editor footer{flex-wrap:wrap}}
</style>
