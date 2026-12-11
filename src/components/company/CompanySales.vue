<template>
  <section v-if="!incomingOnly || state.incoming.length" class="sales company-screen" data-i18n-skip>
    <p v-if="error" role="alert">{{ error }}</p>
    <article v-for="handoff in state.incoming" :key="handoff.id" class="sales-card">
      <h3>{{ handoff.subject }}</h3><p>{{ handoff.team }} · {{ t('Accepted work', 'Travaux acceptés') }}</p>
      <label>{{ t('Receiving site', 'Site destinataire') }}<select v-model="siteIds[handoff.id]"><option value="">{{ t('Choose a site', 'Choisir un site') }}</option><option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option></select></label>
      <button class="bz-btn bz-btn--primary" :disabled="busy || !siteIds[handoff.id]" @click="accept(handoff)">{{ t('Create intervention', 'Créer l’intervention') }}</button>
    </article>
    <template v-if="!incomingOnly">
      <header class="sales-heading" data-tour="sales-heading"><h3>{{ t('Customers & sales', 'Clients et ventes') }}</h3><button class="bz-btn bz-btn--primary" @click="telling=!telling;heard=null">{{ t('New customer case', 'Nouveau dossier client') }}</button></header>
      <form v-if="telling && !heard" class="brief-ask sales-tell" data-tour="sales-tell" @submit.prevent="read">
        <label class="brief-ask__field"><span class="material-symbols-outlined" aria-hidden="true">edit_note</span><input v-model="said" type="text" maxlength="2000" :placeholder="ui('Dites-le en une phrase : qui, quoi, combien, quand relancer…')" :aria-label="ui('Le dossier en une phrase')" /></label>
        <button class="bz-btn bz-btn--primary" :disabled="busy || !said.trim()">{{ ui('Lire') }}</button>
        <button type="button" class="bz-btn bz-btn--ghost" @click="telling=false;edit(null)">{{ ui('Remplir la fiche à la main') }}</button>
      </form>
      <CompanyReaderState v-if="telling && !heard" :reader="reader" :waiting="ui('Sans modèle de texte chargé, l’équipe lit votre phrase avec ses règles fixes ; vérifiez chaque valeur proposée.')" @retry="read" />
      <CompanyProposal v-if="heard" class="sales-tell" :proposal="heard.proposal" :busy="busy" @confirm="file" @cancel="heard=null" />
      <CompanyMetricStrip data-tour="sales-metrics" :items="salesMetrics" @select="item=>caseFilter=caseFilter===item.id?'':item.id" />
      <div class="sales-grid">
        <aside data-tour="sales-case-list">
         <label class="company-search"><span class="material-symbols-outlined" aria-hidden="true">search</span><input v-model="query" :placeholder="ui('Search customer cases')" :aria-label="ui('Search customer cases')" /></label>
         <div v-if="caseFilter" class="sales-filter"><span class="company-caption">{{ salesMetrics.find(m=>m.id===caseFilter)?.label }}</span><button class="bz-btn bz-btn--ghost bz-btn--sm" @click="caseFilter=''">{{ ui('Clear filters') }}</button></div>
         <p v-if="!state.records.length" class="company-muted">{{ t('Start with an enquiry, renewal or customer feedback.', 'Commencez par une demande, un renouvellement ou un retour client.') }}</p>
         <p v-else-if="!filteredRecords.length" class="company-muted">{{ ui('No matching records.') }}</p>
         <button v-for="record in filteredRecords" :key="record.id" class="sales-card sales-select" :class="{selected:form?.id===record.id}" :aria-pressed="form?.id===record.id" @click="edit(record)"><strong>{{ record.title }}</strong><span>{{ record.customer }}</span><span class="sales-record-meta"><span>{{ stageName(record.stage) }}</span><small v-if="record.nextAt" :class="{'is-due':isDue(record)}">{{ t('Follow-up', 'Suivi') }} · {{ followupDay(record) }}</small></span></button>
        </aside>
        <form v-if="form" class="sales-card" data-tour="sales-case-form" @submit.prevent="save">
          <header class="sales-record-head"><span class="company-caption">{{ form.customer || t('New prospect','Nouveau prospect') }}</span><h3>{{ form.title || t('New customer case','Nouveau dossier client') }}</h3></header>
          <ol class="sales-progress"><li v-for="stage in visibleStages" :key="stage" :class="{selected:form.stage===stage}">{{ stageName(stage) }}</li></ol>
          <fieldset class="sales-fields" :disabled="!!form.handoff">
            <label>{{ t('Type', 'Type') }}<select v-model="form.type" @change="form.stage='enquiry'"><option v-for="type in types" :key="type[0]" :value="type[0]">{{ t(type[1],type[2]) }}</option></select></label>
            <label>{{ t('Status', 'État') }}<select v-model="form.stage"><option v-for="stage in visibleStages" :key="stage" :value="stage">{{ stageName(stage) }}</option></select></label>
            <label>{{ t('Subject', 'Objet') }}<input v-model="form.title" required /></label>
            <label>{{ t('Customer', 'Client') }}<select v-model="form.clientId" @change="form.customer=state.clients?.find(c=>c.id===form.clientId)?.name || form.customer"><option :value="null">{{ t('New prospect','Nouveau prospect') }}</option><option v-for="client in state.clients || []" :key="client.id" :value="client.id">{{ client.name }}</option></select></label><label v-if="!form.clientId">{{ t('Prospect name','Nom du prospect') }}<input v-model="form.customer" required /></label>
            <label class="sales-wide">{{ t('Request / agreed scope', 'Demande / périmètre convenu') }}<textarea v-model="form.scope" rows="5" required /></label>
            <label v-if="['opportunity','renewal'].includes(form.type)">{{ t('Quote excluding VAT (€)', 'Devis hors taxes (€)') }}<input v-model="amount" type="number" min="0" step="0.01" /></label>
            <label>{{ t('Next follow-up', 'Prochain suivi') }}<input v-model="followup" type="date" /></label>
            <label class="sales-wide">{{ t('Customer decision evidence', 'Justificatif de la décision client') }}<input v-model="form.evidenceReference" :required="['accepted','lost','closed'].includes(form.stage)" /></label>
          </fieldset>
          <button v-if="!form.handoff" class="bz-btn bz-btn--primary" :disabled="busy">{{ t('Save', 'Enregistrer') }}</button>
          <p v-else>{{ t('Scope shared with maintenance. Continue changes in the team chat.', 'Périmètre transmis à la maintenance. Poursuivez les échanges dans la discussion interéquipes.') }}</p>
          <div v-if="form.id && form.stage==='accepted' && !form.handoff" class="sales-handoff" data-tour="sales-handoff">
            <label>{{ t('Receiving team', 'Équipe destinataire') }}<select v-model="targetId" @change="targetRole='' "><option value="">{{ t('Select team', 'Choisir une équipe') }}</option><option v-for="team in state.teams.filter(t=>t.takesWork)" :key="team.id" :value="team.id">{{ team.name }}</option></select></label>
            <label>{{ t('Receiving member', 'Membre destinataire') }}<select v-model="targetRole"><option v-for="role in targetRoles" :key="role" :value="role">{{ roleLabel(role) }}</option></select></label>
            <button type="button" class="bz-btn bz-btn--ghost" :disabled="busy || !targetRole" @click="handoff">{{ t('Share accepted work', 'Transmettre les travaux acceptés') }}</button>
          </div>
        </form>
        <div v-else class="company-empty"><span class="material-symbols-outlined" aria-hidden="true">handshake</span><h3>{{ ui('Select a customer case') }}</h3><p>{{ ui('Review the request, prepare the proposal and track the next follow-up.') }}</p></div>
      </div>
    </template>
  </section>
</template>
<script setup>
import "./company-design.css";
import { useCompanyDraft } from "../../services/company/viewDrafts.js";
import {ref,reactive,computed,onMounted,onUnmounted} from 'vue';
import CompanyMetricStrip from './CompanyMetricStrip.vue';
import CompanyProposal from './CompanyProposal.vue';
import CompanyReaderState from './CompanyReaderState.vue';
import {useSentenceReader} from '../../services/company/sentenceReader.js';
import './company-brief.css';
import * as team from '../../services/company/teamBrief.js';
import {formatRoleTitle} from '../../services/company/presentation.js';
import {nothingText} from '../../services/company/teamCopy.js';
import {operationText,operationError} from '../../i18n/operations.js';
import {i18n} from '../../i18n/index.js';
import {dateIn,dayWords} from '../../shared/proposalDay.js';
const props=defineProps({companyId:String,incomingOnly:Boolean,sites:{type:Array,default:()=>[]},models:{type:Array,default:()=>[]}}), emit=defineEmits(['open-work-order']);
const ui=text=>operationText(text,i18n.state.locale);
const t=(en,fr)=>i18n.state.locale.startsWith('fr')?fr:operationText(en,i18n.state.locale);
const state=ref({records:[],incoming:[],teams:[],clients:[]}),form=ref(null),amount=ref(''),followup=ref(''),error=ref(''),busy=ref(false),targetId=ref(''),targetRole=ref(''),siteIds=reactive({});
useCompanyDraft(() => props.companyId + (props.incomingOnly ? ':sales-incoming' : ':sales'), {form, amount, followup, targetId, targetRole});
const query=ref(''),caseFilter=ref('');
// A new case starts from a sentence: the team reads it with the same reader as the brief (the model,
// held to the sentence; the team's rule decides in the main process whether the words may leave this
// device), shows where each value came from, and the owner confirms or corrects.
const telling=ref(false),said=ref(''),heard=ref(null);
const reader=useSentenceReader(()=>props.companyId,{models:()=>props.models});
async function read(){
 const text=said.value.trim();if(busy.value||!text)return;busy.value=true;error.value='';
 try{
  const got=await reader.read(text);
  // A failed or cancelled reading is said under the field; a late one for words since replaced is dropped.
  if(!['read','none'].includes(got.status)||said.value.trim()!==text)return;
  const r=await team.understand(props.companyId,{text,as:'record',reading:got.json});
  if(said.value.trim()!==text)return;
  /* An order to pay, send, publish or delete is refused here as on the brief: it is never opened as a case. */
  if(r.kind==='proposal')heard.value=r;else error.value=nothingText((source,params)=>operationText(source,i18n.state.locale,params),r).head;
 }catch(e){error.value=operationError(e,i18n.state.locale);}finally{busy.value=false;}
}
async function file(fields){await act(async()=>{const done=await team.fileProposal(props.companyId,{domain:'sales',fields,proposed:heard.value.proposal.fields,text:heard.value.text,confirmed:true});heard.value=null;said.value='';telling.value=false;await load();const saved=state.value.records.find(r=>r.id===done.ref.id);if(saved)edit(saved);});}
/* The follow-up day of a case, on the team's clock: the day its form shows and saves, wherever the list is read (review 37). */
const followupDay=r=>dayWords(r.nextAt,i18n.state.locale,state.value.timeZone);
const isDue=r=>r.nextAt && r.nextAt<=Date.now() && !['lost','closed'].includes(r.stage);
const filteredRecords=computed(()=>state.value.records.filter(r=>(!caseFilter.value || (caseFilter.value==='followup'?isDue(r):caseFilter.value==='active'?!['closed','lost'].includes(r.stage):r.stage===caseFilter.value)) && [r.title,r.customer,r.scope].some(v=>String(v||'').toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()))));
const salesMetrics=computed(()=>[
 {id:'active',label:t('Open cases','Dossiers ouverts'),value:state.value.records.filter(r=>!['closed','lost'].includes(r.stage)).length,icon:'folder_open',action:true,selected:caseFilter.value==='active'},
 {id:'followup',label:t('Follow-ups due','Relances à effectuer'),value:state.value.records.filter(isDue).length,icon:'event',action:true,tone:state.value.records.some(isDue)?'warning':null,selected:caseFilter.value==='followup'},
 {id:'proposal',label:t('Proposal','Devis'),value:state.value.records.filter(r=>r.stage==='proposal').length,icon:'request_quote',action:true,selected:caseFilter.value==='proposal'},
 {id:'accepted',label:t('Accepted','Accepté'),value:state.value.records.filter(r=>r.stage==='accepted').length,icon:'handshake',action:true,selected:caseFilter.value==='accepted'},
]);
const api=()=>{const value=window.electronAPI?.db?.companySales;if(!value)throw new Error(t('Restart BonzAI to enable Sales.', 'Redémarrez BonzAI pour activer les ventes.'));return value;};
const visibleStages=computed(()=>['complaint','satisfaction'].includes(form.value?.type)?['enquiry','qualified','closed']:['enquiry','qualified','proposal','accepted','lost','closed']);
const types=[['opportunity','Opportunity','Opportunité'],['renewal','Contract renewal','Renouvellement'],['complaint','Complaint','Réclamation'],['satisfaction','Customer feedback','Retour client']];
const stageName=s=>({enquiry:t('Enquiry','Demande'),qualified:t('Qualified','Qualifié'),proposal:t('Proposal','Devis'),accepted:t('Accepted','Accepté'),lost:t('Lost','Perdu'),closed:t('Closed','Clôturé')})[s];
const targetRoles=computed(()=>state.value.teams.find(t=>t.id===targetId.value)?.roles||[]);
const roleLabel=role=>formatRoleTitle(role,i18n.state.locale);
async function load(){try{state.value=await api().snapshot(props.companyId);}catch(e){error.value=operationError(e,i18n.state.locale);}}
function edit(r){form.value=r?JSON.parse(JSON.stringify(r)):{type:'opportunity',stage:'enquiry',title:'',customer:'',clientId:null,scope:'',evidenceReference:''};amount.value=r?.amountCents!=null?r.amountCents/100:'';followup.value=r?.nextAt?dateIn(r.nextAt,state.value.timeZone):'';}
async function act(fn){if(busy.value)return;busy.value=true;error.value='';try{await fn();await load();}catch(e){error.value=operationError(e,i18n.state.locale);}finally{busy.value=false;}}
async function save(){await act(async()=>{form.value=await api().saveRecord(props.companyId,{...JSON.parse(JSON.stringify(form.value)),amountCents:amount.value===''?null:Math.round(Number(amount.value)*100),nextAt:followup.value||null});});}
async function handoff(){await act(async()=>{form.value=await api().handoff(props.companyId,{id:form.value.id,revision:form.value.revision,targetTeamId:targetId.value,targetRole:targetRole.value,confirmed:true});});}
async function accept(h){await act(async()=>{const result=await api().acceptHandoff(props.companyId,{conversationId:h.id,siteId:siteIds[h.id],confirmed:true});emit('open-work-order',result.workOrderId);});}
let off;onMounted(()=>{load();off=window.electronAPI?.db?.companySales?.onChanged?.(e=>{if(e.companyId===props.companyId)load();});});onUnmounted(()=>off?.());
</script>
<style scoped>
.sales{padding:var(--bz-space-4) 0;color:var(--bz-fg)}.sales-tell{margin-bottom:var(--bz-space-5)}.sales-heading{display:flex;justify-content:space-between;align-items:center;gap:var(--bz-space-4);margin-bottom:var(--bz-space-5)}.sales-grid{display:grid;grid-template-columns:minmax(260px,1fr) minmax(0,2fr);gap:var(--bz-space-5)}.sales-card{border:1px solid var(--bz-border);border-radius:var(--bz-r-lg);padding:var(--bz-space-5);background:var(--bz-surface);margin-bottom:var(--bz-space-4)}.sales-select{width:100%;text-align:left;display:grid;gap:var(--bz-space-2);color:inherit;cursor:pointer}.selected{border-color:var(--bz-accent);background:var(--bz-raised)}.sales-fields{border:0;padding:0;min-width:0;display:grid;grid-template-columns:1fr 1fr;gap:var(--bz-space-4);margin:var(--bz-space-5) 0}.sales label{display:grid;gap:var(--bz-space-2)}.sales input,.sales textarea,.sales select{width:100%;min-width:0;padding:var(--bz-space-3);font:inherit;border:1px solid var(--bz-border);border-radius:var(--bz-r-sm);background:var(--bz-bg);color:inherit}.sales-wide{grid-column:1/-1}.sales-progress{list-style:none;display:flex;flex-wrap:wrap;gap:var(--bz-space-2);padding:0}.sales-progress li{padding:var(--bz-space-2) var(--bz-space-3);border-radius:var(--bz-r-sm);border:1px solid var(--bz-border)}.sales-handoff{display:grid;gap:var(--bz-space-4);margin-top:var(--bz-space-5);padding-top:var(--bz-space-5);border-top:1px solid var(--bz-border)}@media(max-width:800px){.sales-grid,.sales-fields{grid-template-columns:1fr}.sales-heading{align-items:flex-start;flex-direction:column}}
.sales-filter{display:flex;justify-content:space-between;align-items:center;padding:var(--bz-space-3) 0}.sales-record-head h3{font-size:var(--bz-type-section-title);line-height:var(--bz-leading-section-title);font-weight:var(--bz-weight-strong);margin:var(--bz-space-2) 0 var(--bz-space-5);overflow-wrap:anywhere}.sales-record-meta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:var(--bz-space-2)}.sales .sales-record-meta .is-due{color:var(--bz-warning)}
</style>
