/** Commercial evidence remains with Sales. A receiving team explicitly accepts a scoped handoff. */
import { randomUUID } from 'node:crypto';
import { get } from '../connection.js';
import * as issues from './issues.js';
import * as audit from './audit.js';
import * as teams from './teamCommunication.js';
import * as gmao from './gmao.js';
import * as gmaoOps from './gmaoOperations.js';
import { recordLinkedOutcome } from './teamDossiers.js';
import { orderOf } from './findingCases.js';
import { noonOf } from '../../../shared/proposalDay.js';
import { companyZone } from './companyZone.js';
const db = () => get().db;
const decode = r => r && ({...JSON.parse(r.data),id:r.id,revision:r.revision,createdAt:r.created_at,updatedAt:r.updated_at});
function company(id) { if (!db().prepare('SELECT id FROM companies WHERE id=?').get(id)) throw new Error('Team not found.'); }
function read(id,key) { company(id); const r=decode(db().prepare('SELECT * FROM company_sales_records WHERE company_id=? AND id=?').get(id,key)); if(!r) throw new Error('Sales record not found.'); return r; }
function put(id,value,old) {
 const key=old?.id || randomUUID(), ts=Date.now();
 db().prepare('INSERT INTO company_sales_records VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,revision=excluded.revision,updated_at=excluded.updated_at').run(key,id,JSON.stringify(value),(old?.revision||0)+1,ts,ts);
 audit.append(id,{kind:'action',action:'sales.save',status:value.stage,note:value.title,recordId:key});
 // A quote requested by another team reports its progress to the dossier it came from.
 const outcome={proposal:'quote_prepared',accepted:'quote_accepted',lost:'quote_lost'}[value.stage];
 if(value.teamRequest && outcome && old?.stage!==value.stage) recordLinkedOutcome(id,value.teamRequest,{status:outcome,reference:value.evidenceReference||key,amountCents:value.amountCents});
 return read(id,key);
}
const required=(v,label)=>{const s=String(v||'').trim();if(!s || s.length>20000)throw new Error(`${label} is required (maximum 20,000 characters).`);return s;};
/** Whether a team can turn accepted work into a work order: it keeps work orders, by its template, its workspace or the sites it already has. */
export function takesWork(id) {
 const row=db().prepare('SELECT charter,status FROM companies WHERE id=?').get(id); if(!row) return false;
 const charter=JSON.parse(row.charter||'{}');
 // A team that is running and whose home is the maintenance brief: only there does received work have a line. A paused or
 // archived team takes nothing on, and a sales team that happens to own a site is not a team that carries work out.
 return (row.status||charter.status||'active')==='active' && (charter.template?.id==='hvac_residential' || (charter.workspace?.channels||[]).some(c=>c.view==='gmao'));
}
const fold=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
/** A work order as it stands in the team that created it: null once deleted or cancelled. */
function liveWork(teamId,workId){const w=workId&&db().prepare('SELECT id,status,work_order_number FROM gmao_work_orders WHERE id=? AND company_id=?').get(workId,teamId);return w&&w.status!=='cancelled'?w:null;}
/** Whether a hand-over still has someone at the other end: the receiving team and the conversation that carries it both exist. */
function receiverGone(h){return !db().prepare('SELECT 1 FROM companies WHERE id=?').get(h.targetTeamId)||!db().prepare('SELECT 1 FROM team_threads WHERE id=?').get(h.conversationId);}
/**
 * A case as the brief and the outcome read it: a hand-over is looked at where it went. `handoff.gone` when the receiving
 * team was dissolved before it took the work on, `handoff.workOrderGone` when the work order it created was cancelled or
 * deleted since. Neither is stored: both are read each time.
 */
function live(r) {
 const h=r.handoff; if(!h) return r;
 const work=liveWork(h.targetTeamId,h.workOrderId);
 if(work) return {...r,handoff:{...h,workOrderNumber:h.workOrderNumber||work.work_order_number||null}};
 if(receiverGone(h)) return {...r,handoff:{...h,gone:true}};
 return h.workOrderId?{...r,handoff:{...h,workOrderGone:true}}:r;
}
/** A code of three characters no site of this team uses yet, from the customer's name. */
function freeTrigram(id,name) {
 const taken=new Set(db().prepare('SELECT trigram FROM gmao_sites WHERE company_id=?').all(id).map(r=>r.trigram));
 const plain=String(name).normalize('NFD').replace(/\p{M}/gu,'').toUpperCase(), letters=plain.replace(/[^A-Z0-9]/g,''), words=plain.split(/[^A-Z0-9]+/).filter(Boolean);
 const tries=[letters.slice(0,3), words.length>1?words[0][0]+words[1].slice(0,2):'', words.length>1?words[0].slice(0,2)+words[1][0]:'', words.map(w=>w[0]).join('').slice(0,3)];
 for(let i=1;i<letters.length-1;i++) tries.push(letters[0]+letters.slice(i,i+2));
 for(let n=2;n<1000;n++) tries.push((letters.slice(0,2)||'S')+n);
 return tries.find(t=>t.length>=2 && !taken.has(t));
}
/**
 * Accepted work another team handed to this one, not yet turned into a work order: what was
 * accepted, for whom, for how much and on what proof, as the sales team recorded it.
 */
export function received(id) {
 return db().prepare('SELECT id,source_company_id,source_team_name,subject,context,created_at FROM team_threads WHERE target_company_id=? ORDER BY created_at').all(id).flatMap(t=>{
  const key=JSON.parse(t.context||'{}').salesId; if(!key) return [];
  const source=decode(db().prepare('SELECT * FROM company_sales_records WHERE company_id=? AND id=?').get(t.source_company_id,key));
  if(!source || source.handoff?.conversationId!==t.id || liveWork(id,source.handoff.workOrderId)) return [];
  const back=originOrder(source);
  return [{id:t.id,team:t.source_team_name,subject:t.subject,customer:source.customer,scope:source.scope,amountCents:source.amountCents??null,evidenceReference:source.evidenceReference||'',handedAt:t.created_at,...(back?.teamId===id?{workOrderId:back.id,workOrderNumber:back.work_order_number||null}:{})}];
 });
}
export function snapshot(id) {
 company(id);
 return {clients:db().prepare('SELECT id,name FROM gmao_clients WHERE company_id=? ORDER BY name').all(id),records:db().prepare('SELECT * FROM company_sales_records WHERE company_id=? ORDER BY updated_at DESC').all(id).map(decode).map(live),
 incoming:received(id),
 // The zone its days are kept in: a follow-up day shows as that zone's date.
 timeZone:companyZone(id),
 teams:teams.directory(id).map(t=>({...t,takesWork:takesWork(t.id)}))};
}
// The origin of a case (the owner's own sentence) is written only by the brief, through saveFromSentence. saveRecord is also
// reachable by an agent's action, so it never takes an origin from its input: an agent cannot label a case as the owner's words.
export const saveRecord=(id,input)=>save(id,input,null);
export const saveFromSentence=(id,input,text)=>save(id,input,{kind:'sentence',text});
/** A case opened from another team's finding, on the owner's click there: the finding's words and where it was made are kept as its origin. Not reachable by an agent's action. */
export const saveFromFinding=(id,input,from)=>save(id,input,{kind:'finding',text:from.text,team:from.team,teamId:from.teamId,reference:from.reference});
function save(id,input,from) { return db().transaction(()=>{
 const old=input.id?read(id,input.id):null;
 if(old && input.revision!==old.revision) throw new Error('Record changed. Refresh before saving.');
 if(old?.handoff && !(receiverGone(old.handoff) && !liveWork(old.handoff.targetTeamId,old.handoff.workOrderId))) throw new Error('Accepted scope has been handed off. Continue in the shared conversation.');
 const client=input.clientId?db().prepare('SELECT id,name FROM gmao_clients WHERE company_id=? AND id=?').get(id,input.clientId):null;
 if(input.clientId && !client)throw new Error('Customer not found in this team.');
 const stage=input.stage||'enquiry';
 if(!['enquiry','qualified','proposal','accepted','lost','closed'].includes(stage))throw new Error('Unknown sales stage.');
 if(!['opportunity','renewal','complaint','satisfaction'].includes(input.type))throw new Error('Choose a case type.');
 if(['complaint','satisfaction'].includes(input.type) && !['enquiry','qualified','closed'].includes(stage))throw new Error('Customer feedback uses enquiry, qualified or closed status.');
 if(['proposal','accepted'].includes(stage) && (!Number.isSafeInteger(input.amountCents)||input.amountCents<0))throw new Error('A valid quoted amount is required.');
 if(input.amountCents!=null && (!Number.isSafeInteger(input.amountCents)||input.amountCents<0))throw new Error('A valid quoted amount is required.');
 const evidence=['accepted','lost','closed'].includes(stage)?required(input.evidenceReference,'Customer decision evidence'):String(input.evidenceReference||'').trim();
 // A day the owner picks arrives as the date itself, "YYYY-MM-DD", and is kept as noon of it in the team's zone (review 34):
 // an instant taken on the device moved the day back on each save where the device runs ahead of UTC by twelve hours or more.
 const nextAt=typeof input.nextAt==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(input.nextAt.trim())?noonOf(input.nextAt.trim(),companyZone(id)):input.nextAt?Number(input.nextAt):null;
 if(nextAt!==null && (!Number.isFinite(nextAt)||nextAt<=0)) throw new Error('Invalid follow-up date.');
 return put(id,{type:input.type,stage,title:required(input.title,'Subject'),customer:required(client?.name||input.customer,'Customer'),clientId:client?.id||null,scope:required(input.scope,'Scope / customer request'),amountCents:input.amountCents??null,...(['ht','ttc','unsaid'].includes(input.amountBasis)&&input.amountCents!=null?{amountBasis:input.amountBasis}:{}),currency:'EUR',nextAt,evidenceReference:evidence,...(old?.teamRequest?{teamRequest:old.teamRequest}:{}),...(old?.messages?{messages:old.messages}:{}),...((old?.origin||from)?{origin:old?.origin||origin(from)}:{}),history:[...(old?.history||[]),{stage,at:Date.now(),evidenceReference:evidence}]},old);
})(); }
// Where a case came from, when it was read from the owner's sentence: the words, kept as evidence.
const origin = o => ({kind:String(o?.kind||'sentence').slice(0,40),text:String(o?.text||'').slice(0,4000),...(o?.team?{team:String(o.team).slice(0,160),teamId:String(o.teamId||'').slice(0,80),reference:String(o.reference||'').slice(0,160)}:{}),at:Date.now()});
/**
 * Adds what a technician filed since to the case opened from their dossier: the words go at the end of the scope, dated.
 * The stage, the price and the proof stay as the salesperson left them. Reached only from the owner's click in the team that made the finding.
 */
export function addFinding(id,key,text) { return db().transaction(()=>{
 const sale=read(id,key);
 if(sale.origin?.kind!=='finding') throw new Error('This case was not opened from a finding.');
 if(sale.handoff||['lost','closed'].includes(sale.stage)) throw new Error('This case is no longer followed here.');
 return put(id,{...sale,scope:`${sale.scope}\n${required(text,'Finding')}`.slice(0,20000),history:[...(sale.history||[]),{stage:sale.stage,at:Date.now(),evidenceReference:sale.evidenceReference||'',findingAdded:true}]},sale);
})(); }
/** The dossier a case opened from a finding goes back to once accepted: the work order the finding was made on, in the team that made it, while it stands. */
function originOrder(sale) {
 if(sale.origin?.kind!=='finding') return null;
 const work=liveWork(sale.origin.teamId,orderOf(sale.origin.teamId,sale.id));
 return work&&work.status!=='completed'?{teamId:sale.origin.teamId,...work}:null;
}
/** The team accepted work on this case goes back to, when it was opened from a finding whose work order still stands and that team still carries work out. */
export const returnsTo=sale=>{const back=originOrder(sale);return back&&takesWork(back.teamId)?back.teamId:null;};
/** Sets or clears the next follow-up date and nothing else: the one change a standing instruction may make by itself. */
export function planFollowup(id,{id:key,nextAt,expected}) { return db().transaction(()=>{
 const sale=read(id,key);
 if(sale.handoff||['lost','closed'].includes(sale.stage)) throw new Error('This case is no longer followed here.');
 if(expected!==undefined && (sale.nextAt??null)!==(expected??null)) throw new Error('The follow-up date was changed since: correct it in the case.');
 if(nextAt!==null && (!Number.isFinite(nextAt)||nextAt<=0)) throw new Error('Invalid follow-up date.');
 return put(id,{...sale,nextAt},sale);
})(); }
/** Files a text prepared for the customer with the case. Nothing is sent: the owner sends it themself. */
export function fileMessage(id,{id:key,kind,subject,text,by,grounded}) { return db().transaction(()=>{
 const sale=read(id,key);
 return put(id,{...sale,messages:[...(sale.messages||[]),{kind,subject:String(subject||'').slice(0,300),text:required(text,'Message'),by:String(by||'').slice(0,120),grounded:!!grounded,at:Date.now()}].slice(-50)},sale);
})(); }
/** Set once by teamDossiers.acceptDossier; never from a form. */
export function linkTeamRequest(id,key,link) { const sale=read(id,key); return put(id,{...sale,teamRequest:{conversationId:link.conversationId,sourceTeam:link.sourceTeam,workOrderNumber:link.workOrderNumber}},sale); }
export function handoff(id,input) { return db().transaction(()=>{
 const sale=read(id,input.id);
 // A hand-over whose receiving team was dissolved before taking the work on reaches nobody: the work can be handed again.
 const stale=sale.handoff && !liveWork(sale.handoff.targetTeamId,sale.handoff.workOrderId) && receiverGone(sale.handoff);
 if(sale.handoff && !stale) {if(sale.handoff.targetTeamId!==input.targetTeamId)throw new Error('Work was already shared with another team.');return sale;}
 if(input.revision!==sale.revision)throw new Error('Record changed.');
 if(sale.stage!=='accepted'||!['opportunity','renewal'].includes(sale.type))throw new Error('Record customer acceptance before handing work to maintenance.');
 if(input.confirmed!==true)throw new Error('Confirm sharing the accepted scope.');
 // Accepted work goes to a team that can take it on: one that keeps work orders.
 if(!takesWork(input.targetTeamId))throw new Error('This team keeps no work orders and cannot take accepted work on.');
 // Work accepted on a technician's finding goes back to the dossier the finding was made on: that team already has the work order.
 const back=originOrder(sale);
 if(back && back.teamId!==input.targetTeamId && takesWork(back.teamId))throw new Error('This work comes from a finding: it goes back to the team that made it.');
 const thread=teams.request(id,{targetTeamId:input.targetTeamId,targetRole:input.targetRole,subject:sale.title.slice(0,200),body:`Accepted customer work / Travaux acceptés\n${sale.customer}\n${sale.scope}\nEUR ${sale.amountCents/100}\nEvidence / Justificatif: ${sale.evidenceReference}\nUse sales.acceptHandoff with this conversation ID and a site owned by the receiving team.`,requestKey:`sales:${sale.id}:${sale.revision}`});
 db().prepare('UPDATE team_threads SET context=? WHERE id=?').run(JSON.stringify({salesId:sale.id}),thread.id);
 return put(id,{...sale,handoff:{conversationId:thread.id,targetTeamId:input.targetTeamId}},sale);
})(); }
/** The receiving team turns accepted work into a work order on one of its sites. An agent's action reaches this; it never creates a site. */
export const acceptHandoff=(id,input)=>accept(id,{...input,createSite:false});
/** The same, on the owner's click in the receiving team's brief: with no site to choose, one is created for this customer. Not reachable by an agent's action. */
export const takeOnHandoff=(id,input)=>accept(id,input);
function accept(id,input) { return db().transaction(()=>{
 if(input.confirmed!==true)throw new Error('Confirm the site and accepted scope.');
 const thread=teams.read(id,input.conversationId);
 if(thread.target_company_id!==id)throw new Error('Only the receiving team can accept work.');
 const source=read(thread.source_company_id,thread.context.salesId);
 if(source.handoff?.conversationId!==thread.id)throw new Error('This handoff is no longer active.');
 // Taken on already: the same work order is given back, with its number. One cancelled or deleted since is not one: the work is taken on again.
 const existing=liveWork(id,source.handoff.workOrderId);
 if(existing) return {workOrderId:existing.id,workOrderNumber:source.handoff.workOrderNumber||existing.work_order_number||null};
 // Accepted on a finding of this team: the work order the finding was made on carries the work. No second one is created.
 const back=originOrder(source);
 if(back?.teamId===id) {
  const number=back.work_order_number||null;
  put(thread.source_company_id,{...source,handoff:{...source.handoff,workOrderId:back.id,workOrderNumber:number,takenAt:Date.now(),sameOrder:true}},source);
  audit.append(id,{kind:'gmao',action:'gmao.acceptedWorkReturned',status:'executed',note:`${source.customer} · ${source.title}`.slice(0,500),workOrderId:back.id});
  teams.reply(id,{conversationId:thread.id,body:`Work goes back to its work order / Travaux repris sur l’intervention d’origine: ${number || back.id}`,requestKey:`sales-work:${source.id}:${back.id}`});
  return {workOrderId:back.id,workOrderNumber:number,sameOrder:true};
 }
 let siteId=input.siteId;
 if(!siteId && input.createSite===true) {
  const name=String(source.customer||'').trim().slice(0,160);
  // The same customer whatever its capitals and accents: "HÔTEL DU PARC" is "Hôtel du Parc".
  const client=db().prepare('SELECT id,name FROM gmao_clients WHERE company_id=?').all(id).find(c=>fold(c.name)===fold(name)) || gmaoOps.saveClient(id,{name});
  siteId=(db().prepare('SELECT id,name FROM gmao_sites WHERE company_id=? AND client_id=?').all(id,client.id).find(x=>fold(x.name)===fold(name)) || gmao.saveSite(id,{name,clientId:client.id,trigram:freeTrigram(id,name)})).id;
 }
 if(!siteId)throw new Error('Choose the site where the work is carried out.');
 const work=gmao.createWorkOrder(id,{siteId,title:source.title,description:source.scope,type:'corrective'});
 const number=work.workOrderNumber||work.work_order_number||null;
 put(thread.source_company_id,{...source,handoff:{...source.handoff,workOrderId:work.id,workOrderNumber:number,takenAt:Date.now()}},source);
 teams.reply(id,{conversationId:thread.id,body:`Work order created / Intervention créée: ${number || work.id}`,requestKey:`sales-work:${source.id}:${work.id}`});
 return {workOrderId:work.id,workOrderNumber:number,siteId};
})(); }
export function runReview(id, {now=Date.now()}={}) { return db().transaction(()=>{
 company(id);
 const charter=JSON.parse(db().prepare('SELECT charter FROM companies WHERE id=?').get(id).charter);
 const role=charter.roles?.BusinessDevelopment?.companion?'BusinessDevelopment':'CEO';
 const created=[];
 for(const r of snapshot(id).records) {
  if(!r.nextAt || r.nextAt>now || ['lost','closed'].includes(r.stage) || r.handoff)continue;
  const key=`sales-followup:${r.id}:${r.nextAt}`;
  const exists=db().prepare("SELECT id FROM issues WHERE company_id=? AND EXISTS(SELECT 1 FROM json_each(issues.labels) WHERE value=?)").get(id,key);
  if(exists)continue;
  created.push(issues.create(id,{title:r.title,description:`Customer follow-up / Suivi client: ${r.customer}. Read sales.snapshot for record ${r.id}; review the actual customer response and prepare the next action. External contact requires approval.`,assigneeRole:role,assigneeCompanion:typeof charter.roles?.[role]?.companion==='object'?charter.roles[role].companion.id:charter.roles?.[role]?.companion,labels:[key,'workspace:pipeline'],createdBy:'sales-review'}));
 }
 return created;
})(); }
