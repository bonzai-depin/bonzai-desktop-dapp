<script setup>
import "./company-design.css";
import { getAvailableAgentWorkflows } from '../../services/agentWorkflows.js';
import CompanyBusinessDemo from './CompanyBusinessDemo.vue';
import {computed,ref,watch,onMounted,onUnmounted,inject} from 'vue';
import {guideReadiness,teamGettingStarted,teamDemoKinds,TEAM_FAQ,BUSINESS_FAQ} from '../../services/company/gettingStarted.js';
import {teamMastery} from '../../services/company/teamMastery.js';
import {formatRoleTitle} from '../../services/company/presentation.js';
import {operationText} from '../../i18n/operations.js';
import {i18n} from '../../i18n/index.js';
const props=defineProps({charter:{type:Object,required:true},views:{type:Array,default:()=>[]},state:{type:Object,default:()=>({})}});
defineEmits(['open-view']);
const workflow=ref(null);
const isWorkflow=computed(()=>Boolean(props.charter.workspace?.executionWorkflowId));
const guide=computed(()=>teamGettingStarted(props.charter,workflow.value));
const demoKinds=computed(()=>teamDemoKinds(props.charter));
const overview=ref({}),error=ref('');let off;
const teams=ref([]),copied=ref('');
async function loadTeams(){const id=props.charter.id;try{const list=await window.electronAPI?.db?.teams?.directory?.(id);if(props.charter.id===id)teams.value=list||[];}catch{ /* Collaboration then shows as not set up. */ }}

async function load(){const id=props.charter.id;try{const api=window.electronAPI?.db?.companyWorkspace;if(api && !isWorkflow.value){const result=await api.overview(id);if(props.charter.id===id)overview.value=result;}}catch(e){if(props.charter.id===id)error.value=e.message;}}
async function loadWorkflow(){ const id=props.charter.workspace?.executionWorkflowId;if(!id)return;try{const found=(await getAvailableAgentWorkflows()).find(item=>item.id===id)||null;if(props.charter.workspace?.executionWorkflowId===id)workflow.value=found;}catch{ /* The ID-specific guide remains available when the catalog cannot load. */ } }
watch(()=>[props.charter.id,props.charter.workspace?.executionWorkflowId],()=>{workflow.value=null;overview.value={};teams.value=[];error.value='';load();loadWorkflow();loadTeams();},{immediate:true});
onMounted(()=>{off=window.electronAPI?.db?.issues?.onChanged?.(e=>{if(e.companyId===props.charter.id)load();});});onUnmounted(()=>off?.());
const readiness=title=>guideReadiness(title,overview.value,{...props.state,mission:props.charter.mission});
const query=ref('');
const faqs=computed(()=>isWorkflow.value ? guide.value.faq : [...(guide.value.faq || BUSINESS_FAQ[guide.value.profile] || []),...TEAM_FAQ.filter(f=>(f[2]!=='grants'||guide.value.profile==='grants') && !guide.value.faq?.some(item=>item[0]===f[0]))]);
// Guide copy is either a reviewed catalog string or an [English, French] pair.
const tx=value=>Array.isArray(value)?(i18n.state.locale.startsWith('fr')?value[1]:operationText(value[0],i18n.state.locale)):operationText(value,i18n.state.locale);
const mastery=computed(()=>isWorkflow.value?null:teamMastery(props.charter,overview.value,{teams:teams.value,views:props.views.map(v=>v.key),roleTitle:role=>formatRoleTitle(role,i18n.state.locale)}));
const stepState=s=>s.done===true?'done':mastery.value?.next?.key===s.key?'next':s.done===false?'todo':'open';
const stateLabel=s=>({done:tx(['Recorded','Fait']),next:tx(['Do this next','À faire maintenant']),todo:tx(['Not started','À faire']),open:''})[stepState(s)];
const flowState=f=>f.state==='ready'?tx(['Ready with','Prêt avec'])+' '+f.partner:f.state==='inside'?tx(['Handled inside this team','Traité dans cette équipe']):tx(['No such team yet: create it from Teams','Aucune équipe de ce type : créez-la depuis Équipes']);
async function copy(text){const clean=tx(text).replace(/^[“«"]\s*|\s*[”»"]$/g,'');try{await navigator.clipboard.writeText(clean);copied.value=clean;setTimeout(()=>{if(copied.value===clean)copied.value='';},2500);}catch{copied.value='';}}
// Every guided tour of the team, with what was seen: provided by the dashboard.
const guided=inject('companyTours',null);
const destinations=computed(()=>props.views.filter(v=>!v.utility && v.key!=='getting-started'));
</script>
<template>
 <section class="team-guide company-screen" data-i18n-skip>
  <header class="guide-header" data-tour="getting-started-header">
   <div><h2 class="fira-sans-condensed-black-italic">{{ mastery ? tx(['Master your team','Maîtrisez votre équipe']) : $ui('Your first result') }}</h2><p>{{ mastery ? tx(['What the team does alone, what it keeps for you, and the next thing to do. Progress below is read from your records.','Ce que l’équipe fait seule, ce qu’elle vous réserve, et la prochaine chose à faire. La progression ci-dessous est lue dans vos enregistrements.']) : $ui(guide.introduction || 'Follow these steps in order. Each step opens the workspace where the work happens.') }}</p></div>
   <div v-if="mastery?.level.total" class="guide-level" role="img" :aria-label="mastery.level.done+' / '+mastery.level.total"><strong class="bz-metric">{{ mastery.level.done }}<small>/{{ mastery.level.total }}</small></strong><span>{{ tx(['steps recorded','étapes réalisées']) }}</span><span class="guide-meter"><i v-for="n in mastery.level.total" :key="n" :class="{on:n<=mastery.level.done}"></i></span></div>
  </header>
  <p v-if="error" role="alert">{{ $ui(error) }}</p>
  <template v-if="mastery">
   <div v-if="mastery.waiting.length" class="guide-waiting"><span class="company-caption">{{ tx(['Waiting for you','En attente de vous']) }}</span><button v-for="w in mastery.waiting" :key="w.label[0]" class="bz-btn" @click="$emit('open-view',w.view)"><strong>{{ w.count }}</strong> {{ tx(w.label) }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button></div>
   <section v-if="mastery.next" class="guide-next" aria-live="polite" data-tour="getting-started-next">
    <span class="company-caption">{{ tx(['Do this next','À faire maintenant']) }}</span>
    <h3>{{ tx(mastery.next.title) }}</h3><p>{{ tx(mastery.next.body) }}</p>
    <div class="guide-next-actions"><button v-if="mastery.next.view" class="bz-btn bz-btn--primary" @click="$emit('open-view',mastery.next.view)">{{ $ui('Open workspace') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button><button class="bz-btn" @click="$emit('open-view','command')">{{ tx(['Ask the team in Chat','Demander à l’équipe dans le Chat']) }}</button></div>
    <p class="guide-ask"><span>{{ tx(['Or say:','Ou dites :']) }}</span> {{ tx(mastery.next.ask) }} <button class="bz-btn bz-btn--ghost bz-btn--sm" @click="copy(mastery.next.ask)">{{ copied && tx(mastery.next.ask).includes(copied) ? tx(['Copied','Copié']) : tx(['Copy','Copier']) }}</button></p>
   </section>
   <section><h2 class="fira-sans-condensed-black-italic">{{ tx(['How your team works','Comment travaille votre équipe']) }}</h2>
    <ol class="guide-loop"><li v-for="beat in mastery.loop" :key="beat.icon"><span class="material-symbols-outlined" aria-hidden="true">{{ beat.icon }}</span><h3>{{ tx(beat.title) }}</h3><p>{{ tx(beat.body) }}</p></li></ol>
   </section>
  </template>
  <section v-if="guided?.tours.value.length" class="guide-tours" data-tour="getting-started-tours">
   <h2 class="fira-sans-condensed-black-italic">{{ $ui('Visites guidées') }}</h2>
   <p>{{ $ui('Chaque écran de l’équipe a sa visite : elle montre ses éléments un par un et dit à quoi ils servent. Rejouez-les quand vous voulez.') }}</p>
   <ul class="company-tour-list">
    <li v-for="tour in guided.tours.value" :key="tour.id">
     <div><strong>{{ $ui(tour.title) }}</strong><small>{{ $ui(tour.intro) }}</small></div>
     <span class="company-tour-list__state" :class="{ 'is-seen': guided.seen(tour.id) === 'seen' }">{{ guided.seen(tour.id) === 'seen' ? $ui('Vue') : $ui('Pas encore vue') }}</span>
     <button type="button" class="bz-btn bz-btn--sm" @click="guided.run(tour.id)"><span class="material-symbols-outlined" aria-hidden="true">explore</span>{{ guided.seen(tour.id) === 'seen' ? $ui('Revoir') : $ui('Lancer') }}</button>
    </li>
   </ul>
  </section>
  <div class="guide-layout">
   <section class="guide-path" data-tour="getting-started-path">
  <h2 v-if="mastery" class="fira-sans-condensed-black-italic">{{ tx(['Your path, step by step','Votre parcours, étape par étape']) }}</h2>
  <ol v-if="mastery" class="guide-steps">
   <li v-for="(s,i) in mastery.path" :key="s.key" :class="['is-'+stepState(s),{'is-recorded':s.done===true}]"><span class="guide-number bz-metric">{{ i+1 }}</span><div><h3>{{ tx(s.title) }} <small v-if="stateLabel(s)">{{ stateLabel(s) }}<template v-if="s.count"> · {{ s.count }}</template></small></h3><p>{{ tx(s.body) }}</p><p class="guide-ask"><span>{{ tx(['Ask the team:','Demandez à l’équipe :']) }}</span> {{ tx(s.ask) }}</p></div><div class="guide-step-actions"><button v-if="s.view" class="bz-btn" @click="$emit('open-view',s.view)">{{ $ui('Open workspace') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button><button class="bz-btn bz-btn--ghost bz-btn--sm" @click="copy(s.ask)">{{ copied && tx(s.ask).includes(copied) ? tx(['Copied','Copié']) : tx(['Copy the request','Copier la demande']) }}</button></div></li>
  </ol>
  <ol v-else class="guide-steps">
   <li :class="{'is-recorded':readiness(title)?.recorded}" v-for="([title,target,body],i) in guide.steps" :key="i"><span class="guide-number bz-metric">{{ i+1 }}</span><div><h3>{{ $ui(title) }} <small v-if="readiness(title)">{{ $ui(readiness(title).recorded ? 'Recorded' : 'Not started') }}<template v-if="readiness(title).count !== undefined"> · {{ readiness(title).count }}</template></small></h3><p>{{ $ui(body) }}</p></div><button class="bz-btn" @click="$emit('open-view',target)">{{ $ui('Open workspace') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button></li>
  </ol>
   </section>
   <aside class="guide-outcomes">
    <span class="company-caption">{{ $ui('What you get') }}</span>
    <ul><li v-for="outcome in guide.outcomes" :key="outcome"><span class="material-symbols-outlined" aria-hidden="true">check</span><span>{{ $ui(outcome) }}</span></li></ul>
    <button class="bz-btn" @click="$emit('open-view','deliverables')">{{ $ui('Results') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
   </aside>
  </div>
  <template v-if="mastery">
   <section v-if="mastery.members.length"><h2 class="fira-sans-condensed-black-italic">{{ tx(['Who does what','Qui fait quoi']) }}</h2>
    <ul class="guide-members"><li v-for="m in mastery.members" :key="m.role"><h3>{{ m.title }}<small v-if="m.name">{{ m.name }}</small></h3><p>{{ tx(m.does) }}</p><p class="guide-ask"><span>{{ tx(['Ask:','Demandez :']) }}</span> {{ tx(m.ask) }}</p></li></ul>
   </section>
   <section v-if="mastery.collaboration.length"><h2 class="fira-sans-condensed-black-italic">{{ tx(['Working with your other teams','Travailler avec vos autres équipes']) }}</h2>
    <p>{{ tx(['A team never reads another team’s records. It receives one dossier, explicitly shared, and what it does with it comes back to the dossier.','Une équipe ne lit jamais les enregistrements d’une autre. Elle reçoit un dossier, partagé explicitement, et ce qu’elle en fait revient dans ce dossier.']) }}</p>
    <ul class="guide-flows"><li v-for="f in mastery.collaboration" :key="f.key" :class="'is-'+f.state"><div><h3>{{ tx(f.title) }}</h3><p>{{ tx(f.body) }}</p><small>{{ flowState(f) }}</small></div><button v-if="f.view && f.state!=='missing'" class="bz-btn" @click="$emit('open-view',f.view)">{{ $ui('Open workspace') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button></li></ul>
   </section>
   <section><h2 class="fira-sans-condensed-black-italic">{{ tx(['What the team decides, and what you decide','Ce que l’équipe décide, et ce que vous décidez']) }}</h2>
    <div class="guide-autonomy">
     <div><h3><span class="material-symbols-outlined" aria-hidden="true">bolt</span>{{ tx(['Done without asking','Fait sans vous solliciter']) }}</h3><ul><li v-for="line in mastery.autonomy.automatic" :key="line[0]">{{ tx(line) }}</li></ul></div>
     <div><h3><span class="material-symbols-outlined" aria-hidden="true">fact_check</span>{{ tx(['Prepared, then you validate','Préparé, puis vous validez']) }}</h3><ul><li v-for="line in mastery.autonomy.review" :key="line[0]">{{ tx(line) }}</li></ul></div>
     <div><h3><span class="material-symbols-outlined" aria-hidden="true">lock</span>{{ tx(['Never without your approval','Jamais sans votre accord']) }}</h3><ul><li v-for="line in mastery.autonomy.approval" :key="line[0]">{{ tx(line) }}</li></ul></div>
    </div>
   </section>
  </template>
  <CompanyBusinessDemo v-if="demoKinds.length && charter.demoResult" :key="charter.id" :saved-result="charter.demoResult" />
  <section><h2 class="fira-sans-condensed-black-italic">{{ $ui('Explore this workflow') }}</h2><div class="guide-shortcuts"><button v-for="view in destinations" :key="view.key" class="bz-btn" @click="$emit('open-view',view.key)"><span class="material-symbols-outlined" aria-hidden="true">{{ view.icon }}</span>{{ $ui(view.label) }}</button></div></section>
  <section><h2 class="fira-sans-condensed-black-italic">{{ $ui('Questions and answers') }}</h2><input v-model="query" :placeholder="$ui('Search help')" :aria-label="$ui('Search help')" class="input"/><details v-for="[question,answer,target] in faqs.filter(f=>!query || ($ui(f[0])+' '+$ui(f[1])).toLocaleLowerCase().includes(query.toLocaleLowerCase()))" :key="question"><summary>{{ $ui(question) }}</summary><p>{{ $ui(answer) }}</p><button class="bz-btn" @click="$emit('open-view',target)">{{ $ui('Open workspace') }}</button></details><p v-if="query && !faqs.some(f=>($ui(f[0])+' '+$ui(f[1])).toLocaleLowerCase().includes(query.toLocaleLowerCase()))">{{ $ui('No matching questions. Clear the search or ask the team in Chat.') }}</p></section>
 </section>
</template>
<style scoped>
.team-guide {display:grid;gap:40px;width:100%;min-width:0;margin:0;color:var(--bz-fg);}
.team-guide h2 {font-size:24px;margin:0 0 12px;}
.team-guide h3 small{font:400 13px var(--bz-font-ui);color:var(--bz-fg-mid);margin-left:12px;}
.team-guide h3 {font-size:17px;margin:0 0 8px;}
.team-guide p {line-height:1.65;color:var(--bz-fg-mid);margin:0;}
.guide-steps {list-style:none;padding:0;margin:0;display:grid;gap:12px;}
.guide-steps li {display:grid;grid-template-columns:40px minmax(0,1fr) auto;gap:20px;align-items:start;padding:24px 0;border:0;border-bottom:1px solid var(--bz-border);border-radius:0;background:transparent;}
.guide-number {font-size:28px;color:var(--bz-accent);}
.guide-shortcuts {display:flex;gap:8px;flex-wrap:wrap;}
.team-guide details {padding:20px 0;border-bottom:1px solid var(--bz-border);}
.team-guide summary {cursor:pointer;font-weight:600;line-height:1.5;}
.team-guide details p {margin:16px 0;}
.team-guide input {display:block;width:100%;max-width:480px;min-height:44px;margin:8px 0;padding:10px 14px;border:1px solid var(--bz-border);border-radius:10px;background:var(--bz-panel);color:var(--bz-fg);font:inherit;outline:none;box-shadow:none;}
.team-guide input:focus {border-color:var(--bz-accent);}
.team-guide input::placeholder {color:var(--bz-fg-mid);}
.team-guide ul {padding-left:20px;line-height:1.65;color:var(--bz-fg-mid);}
@media(max-width:650px){.guide-steps li{grid-template-columns:28px minmax(0,1fr);padding:18px;gap:12px}.guide-steps .bz-btn{grid-column:2;justify-self:start}.team-guide h2{font-size:24px}}
.guide-layout{display:grid;grid-template-columns:minmax(0,2fr) minmax(240px,1fr);gap:32px;align-items:start}.guide-outcomes{border-left:1px solid var(--bz-border);padding:0 0 0 24px;min-width:0}.guide-outcomes ul{list-style:none;padding:0;display:grid;gap:18px;margin:20px 0 24px}.guide-outcomes li{display:flex;align-items:start;gap:12px;font-size:14px}.guide-outcomes .material-symbols-outlined{font-size:19px;margin-top:3px;color:var(--bz-fg-low)}.guide-steps .is-recorded .guide-number{color:var(--bz-success)}.guide-steps li:first-child{padding-top:0}.team-guide>section:last-child{border-top:1px solid var(--bz-border);padding-top:32px}.team-guide details{max-width:none}.team-guide summary{font-weight:500;padding:4px 0}
@media(max-width:1000px){.guide-layout{grid-template-columns:1fr}.guide-outcomes{max-width:none;border-left:0;border-top:1px solid var(--bz-border);padding:24px 0 0}.guide-outcomes ul{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}}
.team-guide .bz-btn { min-height: 42px; height: auto; white-space: normal; line-height: 1.4; }
.team-guide :is(h2,h3,p,li,summary) { overflow-wrap: anywhere; }
.team-guide summary:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 4px; }
.guide-header{display:flex;flex-wrap:wrap;gap:var(--bz-space-5);justify-content:space-between;align-items:end}.guide-header>div:first-child{flex:1 1 320px;min-width:0}
.guide-level{display:grid;gap:4px;justify-items:end;color:var(--bz-fg-mid);font-size:var(--bz-size-caption)}.guide-level strong{font-size:32px;color:var(--bz-fg);line-height:1}.guide-level small{font-size:16px;color:var(--bz-fg-mid)}
.guide-meter{display:flex;gap:4px}.guide-meter i{width:28px;height:4px;border-radius:var(--bz-radius-pill);background:var(--bz-border)}.guide-meter i.on{background:var(--bz-success)}
.guide-waiting{display:flex;flex-wrap:wrap;gap:var(--bz-space-2);align-items:center}
.guide-next{display:grid;gap:var(--bz-space-3);padding:var(--bz-space-5);border:1px solid var(--bz-border-brand);border-radius:var(--bz-radius-lg);background:var(--bz-surface)}
.guide-next h3{font-size:20px;margin:0}.guide-next-actions,.guide-step-actions{display:flex;flex-wrap:wrap;gap:var(--bz-space-2)}.guide-step-actions{flex-direction:column;align-items:stretch}
.team-guide p.guide-ask{margin-top:var(--bz-space-2);color:var(--bz-fg)}.guide-ask>span{color:var(--bz-fg-mid)}
.guide-loop,.guide-members,.guide-flows{list-style:none;padding:0;margin:0;display:grid;gap:var(--bz-space-4)}
.guide-loop{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}.guide-loop li{display:grid;gap:var(--bz-space-2);align-content:start;padding-top:var(--bz-space-3);border-top:2px solid var(--bz-border)}.guide-loop .material-symbols-outlined{color:var(--bz-accent)}.guide-loop h3{font-size:15px;margin:0}
.guide-members{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.guide-members li{padding:var(--bz-space-4);border:1px solid var(--bz-border);border-radius:var(--bz-radius-md)}
.guide-flows li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--bz-space-4);align-items:start;padding:var(--bz-space-4) 0;border-bottom:1px solid var(--bz-border)}.guide-flows small{display:block;margin-top:var(--bz-space-2);color:var(--bz-fg-mid)}.guide-flows .is-ready small{color:var(--bz-success)}.guide-flows .is-missing small{color:var(--bz-warning)}
.guide-autonomy{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:var(--bz-space-5)}.guide-autonomy h3{display:flex;gap:var(--bz-space-2);align-items:center;font-size:15px}.guide-autonomy .material-symbols-outlined{font-size:20px;color:var(--bz-fg-mid)}
.guide-steps .is-next .guide-number{color:var(--bz-accent)}.guide-steps .is-todo .guide-number,.guide-steps .is-open .guide-number{color:var(--bz-fg-low)}.guide-steps .is-next h3 small{color:var(--bz-accent)}.guide-steps .is-done h3 small{color:var(--bz-success)}
@media(max-width:650px){.guide-step-actions{grid-column:2;flex-direction:row}.guide-flows li{grid-template-columns:1fr}.guide-level{justify-items:start}}
</style>
