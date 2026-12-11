import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;
// The view asks the local media server which models are present (POST localhost:65000/pipelines/plan). Here they are
// stood in as present: the request is answered on the page, so the view's own check agrees with the test whenever it
// lands, and no test page reaches a server running on this machine.
const modelsPresent = (page) => Promise.all(['**/pipelines/plan', '**/pipelines/prefetch'].map((pattern) => page.route(pattern, (route) => route.fulfill({ json: { ok: true } }))));
test('agent creation survives navigation, restores progress and automatically saves once', {skip: !url, timeout: 60000}, async () => {
 const browser = await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  await modelsPresent(page);
  await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed','true'));
  await page.goto(url);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'agent'})));
  await page.locator('.is-agent-management').waitFor();
  await page.evaluate(async () => {
   let instance = document.querySelector('.is-agent-management').__vueParentComponent;
   while (instance && !instance.setupState.generateCustomCompanion) instance = instance.parent;
   window.creator = instance;
   const compiled = await fetch('/src/components/skills/RoleplayChat.vue').then(r=>r.text());
   const path = compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1];
   const {roleplayCompanion} = await import(path);
   window.identityRuns = 0;
   roleplayCompanion.execution.generateCompanionProgressive = async ({onProgress}) => {
    window.identityRuns++;
    onProgress({phase:'identity',message:'Writing identity',companion:{id:'test-background',name:'Test Background Agent',age:30}});
    await new Promise(resolve=>window.finishIdentity=resolve);
    return {id:'test-background',name:'Test Background Agent',age:30,gender:'female',appearance:'Adult woman with brown eyes',personality:'Thoughtful',isCustom:true};
   };
   window.electronAPI ||= {};
   window.electronAPI.inferenceRequest = async () => {
    await new Promise(resolve=>window.finishPortrait=resolve);
    return {ok:true,result:{image:'/src/assets/companions/mai.webp'}};
   };
  });
  await page.waitForFunction(()=>window.creator.setupState.companionsLoaded);
  await page.evaluate(()=>{
   const state=window.creator.setupState;
   state.modelAvailability.llm_nemomix_12b_heretic=true; state.modelAvailability.image_quality=true; state.modelAvailabilityChecked=true;
   state.customCompanionPrompt='A thoughtful creative director';
   window.creation = state.generateCustomCompanion();
  });
  await page.waitForFunction(()=>typeof window.finishIdentity==='function');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'chat'})));
  await page.locator('.is-agent-management').waitFor({state:'detached'});
  await page.evaluate(()=>window.finishIdentity());
  await page.waitForFunction(()=>typeof window.finishPortrait==='function');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'agent'})));
  await page.locator('.is-agent-management').waitFor();
  await page.locator('.custom-companion-preview').getByText('Generating portrait...', {exact:true}).or(page.locator('.custom-companion-preview').getByText('Generating portrait',{exact:true})).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'chat'})));
  await page.locator('.is-agent-management').waitFor({state:'detached'});
  await page.evaluate(async()=>{window.finishPortrait(); await window.creation;});
  const result=await page.evaluate(async()=>{
   const compiled=await fetch('/src/components/skills/RoleplayChat.vue').then(r=>r.text());
   const path=compiled.match(/from ["']([^"']*roleplayStore\.service\.js[^"']*)["']/)[1];
   return (await (await import(path)).loadCompanions()).filter(a=>a.id==='test-background');
  });
  assert.equal(result.length,1); assert.equal(result[0].image,'/src/assets/companions/mai.webp');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'agent'})));
  await page.getByText('Saved on this device',{exact:true}).waitFor();
  assert.equal(await page.locator('.is-agent-management').getByRole('button',{name:'Save',exact:true}).count(),0);
  await page.getByRole('button',{name:'Regenerate portrait',exact:true}).waitFor();
  await page.screenshot({path:'/tmp/bonzai-agent-autosaved.png',fullPage:true});
  // A disk failure retains the finished work; retrying completion never reruns inference.
  await page.evaluate(() => {
   let instance=document.querySelector('.is-agent-management').__vueParentComponent;
   while(instance && !instance.setupState.generateCustomCompanion) instance=instance.parent;
   const state=instance.setupState;
   state.modelAvailability.llm_nemomix_12b_heretic=true; state.modelAvailability.image_quality=true; state.modelAvailabilityChecked=true;
   window.electronAPI.db={companions:{replaceRoster:async()=>{throw new Error('disk full');}}};
   window.finishIdentity=null;window.finishPortrait=null;
   window.creation=state.generateCustomCompanion();
  });
  await page.waitForFunction(()=>typeof window.finishIdentity==='function');
  await page.evaluate(()=>window.finishIdentity());
  await page.waitForFunction(()=>typeof window.finishPortrait==='function');
  await page.evaluate(async()=>{window.finishPortrait();await window.creation;});
  await page.getByRole('button',{name:'Retry completion',exact:true}).waitFor();
  await page.evaluate(()=>delete window.electronAPI.db);
  await page.getByRole('button',{name:'Retry completion',exact:true}).click();
  await page.getByText('Saved on this device',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.identityRuns),2);

 } finally { await browser.close(); }
});


// The view shown on return mirrors the creation record whole. A generation that fails after its owner left and came
// back drops what it began: no half-made name over "Nothing generated yet", no "$HALFMADE" in the launch step, and
// Generate leads again.
test('a failure that lands after leaving and returning clears the half-made agent', {skip: !url, timeout: 60000}, async () => {
 const browser = await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  await modelsPresent(page);
  await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed','true'));
  await page.goto(url);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'agent'})));
  await page.locator('.is-agent-management').waitFor();
  const creatorState = () => page.evaluate(() => {
   let instance = document.querySelector('.is-agent-management').__vueParentComponent;
   while (instance && !instance.setupState.generateCustomCompanion) instance = instance.parent;
   window.creator = instance;
   const state = instance.setupState;
   state.modelAvailability.llm_nemomix_12b_heretic=true; state.modelAvailability.image_quality=true; state.modelAvailabilityChecked=true;
  });
  await creatorState();
  await page.evaluate(async () => {
   const compiled = await fetch('/src/components/skills/RoleplayChat.vue').then(r=>r.text());
   const path = compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1];
   const {roleplayCompanion} = await import(path);
   // The identity is half written when the model fails.
   roleplayCompanion.execution.generateCompanionProgressive = async ({onProgress}) => {
    onProgress({phase:'identity',message:'Writing identity',companion:{id:'half-made',name:'Halfmade Agent',age:30}});
    await new Promise((_resolve, reject) => { window.failIdentity = reject; });
   };
  });
  await page.waitForFunction(()=>window.creator.setupState.companionsLoaded);
  await page.evaluate(()=>{
   window.creator.setupState.customCompanionPrompt='A thoughtful creative director';
   window.creation = window.creator.setupState.generateCustomCompanion();
  });
  await page.waitForFunction(()=>typeof window.failIdentity==='function');
  // The owner leaves while it is written, and comes back to it.
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'chat'})));
  await page.locator('.is-agent-management').waitFor({state:'detached'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'agent'})));
  const view = page.locator('.is-agent-management');
  await view.waitFor();
  await creatorState();
  await view.getByText('Halfmade Agent').first().waitFor();
  // Then the model fails.
  await page.evaluate(async()=>{ window.failIdentity(new Error('The local model stopped')); await window.creation; });
  await view.getByText('Your agent could not be completed. Try again.').waitFor();
  assert.equal(await view.getByText('Halfmade Agent').count(), 0, 'no half-made name is shown');
  assert.equal(await view.getByText('$HALFMADE').count(), 0, 'nor its symbol in the launch step');
  assert.equal(await view.locator('.agent-preview-state').textContent(), 'Nothing generated yet');
  assert.equal(await page.evaluate(()=>window.creator.setupState.customCompanion), null, 'the view mirrors the record');
  const generate = view.locator('.agent-generate');
  // Returning re-checks the models, which may answer after the failure is shown: Generate comes back once they do.
  await view.locator('.agent-generate:enabled').waitFor();
  assert.ok(await generate.isEnabled(), 'Generate can be pressed again');
  assert.match(await generate.getAttribute('class'), /bz-btn--agent-cta/, 'and leads again');
 } finally { await browser.close(); }
});

test('roleplay selects the first agent and stage and presents optional augmentations', {skip: !url, timeout: 45000}, async () => {
 const browser = await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  await modelsPresent(page);
  await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed','true'));
  await page.goto(url);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode',{detail:'roleplay'})));
  await page.locator('.roleplay-audience').waitFor();
  const selection = await page.locator('.roleplay-audience').evaluate(el => {
   let component=el.__vueParentComponent;
   while(component && !component.setupState.selectedScenario) component=component.parent;
   const state=component.setupState;
   return { agent:state.selectedCompanion.id, firstAgent:state.companions[0].id, stage:state.selectedScenario.id, firstStage:state.scenarios[0].id };
  });
  assert.equal(selection.agent,selection.firstAgent); assert.equal(selection.stage,selection.firstStage);
  assert.equal(await page.locator('.roleplay-audience').getByRole('button',{name:'Conversation',exact:true}).count(),0);
  for(const name of ['Out of Office','Smart Workflows','Social Networks']) assert.equal(await page.locator('.roleplay-audience').getByRole('button',{name:new RegExp(name)}).count(),1);
 } finally { await browser.close(); }
});
