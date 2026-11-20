import test from 'node:test';
import assert from 'node:assert/strict';
import {teamGettingStarted,BUSINESS_FAQ,TEAM_FAQ} from '../src/services/company/gettingStarted.js';
import {buildWorkspaceBlueprint,hydrateWorkspaceChannels} from '../src/services/company/workspaceBlueprints.js';
import {workspaceNavigation,resolveWorkspaceDestination} from '../src/services/company/workspaceNavigation.js';

test('every business has a reachable guide and working instructions without unrelated billing',()=>{
 for(const profile of ['grants','hvac','purchasing','finance','hospitality','revenue','creative','commerce','legal','product','knowledge','support','generic']) {
  const channels=hydrateWorkspaceChannels(buildWorkspaceBlueprint({profile}));
  assert.ok(workspaceNavigation(channels).some(v=>v.key==='getting-started'));
  assert.equal(resolveWorkspaceDestination('getting-started',channels).value,'getting-started');
  const guide=teamGettingStarted({workspace:{profile}});
  assert.ok(guide.steps.length>=3);
  assert.ok(guide.outcomes.length>=2, `${profile} identifies its expected deliverables`);
  for(const [title,target,body] of guide.steps) {
   assert.ok(title && body);
   assert.equal(resolveWorkspaceDestination(target,channels,profile==='hvac').key,typeof target === 'string' ? target : target.view);
   if(target?.section)assert.equal(resolveWorkspaceDestination(target,channels,profile==='hvac').section,target.section);
  }
  for(const [question,answer,target] of BUSINESS_FAQ[profile] || []) {
   assert.ok(question && answer);
   assert.equal(resolveWorkspaceDestination(target,channels,profile==='hvac').key,typeof target === 'string' ? target : target.view);
   if(target?.section)assert.equal(resolveWorkspaceDestination(target,channels,profile==='hvac').section,target.section);
  }
  if(profile!=='hvac') assert.ok(!guide.steps.some(s=>s[1]==='billing'));
 }
});
test('specialized financial dossiers expose their own required deliverables',()=>{
 for(const id of ['paperasse_personal_tax','paperasse_notarial','paperasse_property']) {
  assert.equal(teamGettingStarted({template:{id}}).outcomes.length,3);
 }
});
test('help distinguishes preparation from verified external completion',()=>{
 assert.ok(TEAM_FAQ.some(f=>f[1].includes('not yet validated end to end')));
 assert.ok(BUSINESS_FAQ.grants.some(f=>f[1].includes('importing rows does not submit')));
});


test('personal workflow help describes the actual result instead of unrelated business intake',()=>{
 const guide=teamGettingStarted({name:'Quiet evenings',workspace:{executionWorkflowId:'meditation-forge-v1.0.0'}});
 assert.deepEqual(guide.outcomes,['Guided narration','Meditation script','Scene artwork']);
 assert.ok(guide.steps[0][2].includes('intention'));
 assert.ok(guide.faq.some(([question,answer])=>question==='What is Review for?' && answer.includes('not an email inbox')));
 assert.ok(!guide.steps.some(([,target])=>target==='intake'));
 assert.ok(!guide.faq.some(([,answer])=>answer.includes('customer records')));
 assert.equal(teamGettingStarted({workspace:{executionWorkflowId:'video-captioning-v1.0.0'}}).outcomes[0],'SRT visual captions');
});


test('built-in workflow guidance is translated in every supported non-English locale', async()=>{
 const {workflowTeamPresets}=await import('../src/services/company/workflowTeams.js');
 const {smartWorkflowOutcomeMessages}=await import('../src/i18n/smartWorkflowOutcomeMessages.js');
 const ids=['meditation-forge','video-captioning','finger-frame-director','live-streaming','tcg-analysis','mass-chat','robinhood-portfolio-council','polymarket-top-performers','chart-forecaster','prediction-market-maker'];
 for(const preset of workflowTeamPresets(ids.map(id=>({id})))) {
  for(const text of [preset.outcome,preset.firstValue,preset.review,...preset.deliverables]) {
   for(const locale of ['fr','es','ja','ko','zh','ru']) assert.ok(smartWorkflowOutcomeMessages[locale][text], `${locale}: ${text}`);
  }
 }
});

test('the mastery guide tells an owner what is done, what is next and who does it, from records only', async()=>{
 const {teamMastery}=await import('../src/services/company/teamMastery.js');
 const charter={workspace:{profile:'hvac'},roles:{CEO:{companion:'a'},MaintenancePlanner:{companion:'b',companionName:'Priya'},BillingController:{companion:null}}};
 // An empty team: nothing is claimed as done, and the first step is the next one.
 let guide=teamMastery(charter,{});
 assert.deepEqual([guide.level.done,guide.level.total,guide.next.key],[0,6,'sites']);
 // Only staffed roles are presented, each with what it does and a request that works.
 assert.deepEqual(guide.members.map(m=>m.role),['CEO','MaintenancePlanner']);
 assert.ok(guide.members.every(m=>m.does[0] && m.does[1] && m.ask[0] && m.ask[1]));
 // Progress follows the records: sites and an import exist, rows still wait for review.
 guide=teamMastery(charter,{sites:2,imports:1,intakeReviews:1,workOrders:12});
 assert.deepEqual([guide.level.done,guide.next.key],[2,'review']);
 assert.deepEqual(guide.waiting.map(w=>[w.view,w.count]),[['intake',1]]);
 guide=teamMastery(charter,{sites:2,imports:1,intakeReviews:0,equipment:4,workOrders:12,completed:1,dossiersOut:1});
 assert.deepEqual([guide.level.done,guide.next],[6,null]);
 // Every path step, loop beat and collaboration link opens a real workspace of that team.
 for(const profile of ['hvac','revenue','finance','grants','generic']) {
  const channels=hydrateWorkspaceChannels(buildWorkspaceBlueprint({profile}));
  const m=teamMastery({workspace:{profile},roles:{CEO:{companion:'a'}}},{});
  assert.ok(m.path.length>=3 && m.loop.length===5, profile);
  for(const item of [...m.path,...m.loop,...m.collaboration]) {
   if(!item.view) continue;
   const target=resolveWorkspaceDestination(item.view,channels,profile==='hvac');
   assert.ok(target?.key || target?.value, `${profile}: ${JSON.stringify(item.view)}`);
  }
  for(const s of m.path) assert.ok(s.ask?.[0] && s.ask?.[1], `${profile}: every step has a request to give the team`);
 }
});
test('the guide shows which of the owner’s teams can take a quote or an invoice, and says when none can',async()=>{
 const {teamMastery}=await import('../src/services/company/teamMastery.js');
 const cmms={workspace:{profile:'hvac'},roles:{MaintenancePlanner:{companion:'b'}}};
 const alone=teamMastery(cmms,{},{teams:[]});
 assert.deepEqual(alone.collaboration.map(f=>[f.key,f.state]),[['invoice','missing'],['quote','missing'],['accepted','missing'],['parts','missing']]);
 const withTeams=teamMastery(cmms,{},{teams:[{id:'b',name:'Facturation',roles:['BillingController']},{id:'s',name:'Ventes',templateId:'sales_team',roles:['BusinessDevelopment']}]});
 const flow=key=>withTeams.collaboration.find(f=>f.key===key);
 assert.deepEqual([flow('invoice').state,flow('invoice').partner],['ready','Facturation']);
 assert.deepEqual([flow('quote').state,flow('quote').partner],['ready','Ventes']);
 assert.equal(flow('parts').state,'missing');
 // A maintenance team with its own billing controller invoices inside the team.
 assert.equal(teamMastery({...cmms,roles:{...cmms.roles,BillingController:{companion:'c'}}},{}).collaboration[0].state,'inside');
 // The sales team sees the same flows from its side.
 const sales=teamMastery({workspace:{profile:'revenue'},roles:{BusinessDevelopment:{companion:'m'}}},{dossiersIn:2,dossiersWaiting:2},{teams:[{id:'m',name:'Maintenance',roles:['MaintenancePlanner']}]});
 assert.deepEqual(sales.collaboration.map(f=>[f.key,f.direction,f.state]),[['quote','incoming','ready'],['accepted','outgoing','ready']]);
 assert.deepEqual(sales.waiting.map(w=>[w.view,w.count]),[['sales',2]]);
 // Rules of autonomy are stated in both languages.
 for(const group of Object.values(sales.autonomy)) for(const line of group) assert.ok(line[0] && line[1]);
});
