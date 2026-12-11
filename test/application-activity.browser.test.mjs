import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';
import { shellScreenMessages } from '../src/i18n/screen-shell.js';
const url=process.env.BONZAI_UI_URL;
test('global activity survives navigation, reconnects truthfully and controls away mode', {skip:!url,timeout:60000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}));
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/src/stores/generationStore.js')return route.fulfill({contentType:'application/javascript',body:`const listeners={};const socket={connected:true,on:(key,fn)=>{(listeners[key]||=[]).push(fn)},off:()=>{},emit:()=>{}};window.fireGeneration=(key,event)=>(listeners[key]||[]).forEach(fn=>fn(event));export const ensureGenerationSocket=()=>socket;`});
  if(path==='/src/stores/skillStore.js')return route.fulfill({contentType:'application/javascript',body:`export const useSkillStore=()=>window.fixtureSkills;`});
  if(path==='/src/stores/companyStore.js')return route.fulfill({contentType:'application/javascript',body:`export default {state:{activeStreams:{},runtimeError:null}};`});
  if(path==='/src/services/company.service.js')return route.fulfill({contentType:'application/javascript',body:`export const listCompanies=async()=>[{id:'team1',name:'Maintenance',status:'active'}];export const getAutomationStatus=async()=>({health:{level:'idle'}});export const pendingApprovals=async()=>[];`});
  if(path==='/downloads/list')return route.fulfill({json:{pipelines:[]}});
  if(new URL(route.request().url()).origin!==new URL(url).origin)return route.abort();
  return route.continue();
 });
 await page.goto(new URL('/src/assets/tokens.css',url).href);
 await page.setContent('<html data-theme="waveform"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;background:#07111f"><div id="fixture"></div></body></html>');
 await page.evaluate(async(servedDeps)=>{
  const {createApp,h,reactive}=await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
  window.fixtureSkills=reactive({autonomousMode:true,isGeneratingAutonomous:false,autonomousMessageCount:2,autonomousConfig:{idleTimeout:5,messageInterval:15,maxMessages:12},lastActiveTime:Date.now(),lastHeartbeatAt:Date.now(),autonomousSession:{sessionKey:'sakura',settings:{},companion:{name:'Sakura'}},toggleAutonomousMode(value){this.autonomousMode=value}});
  window.electronAPI={inferenceQueueSnapshot:async()=>[],onInferenceQueueChanged:callback=>{window.emitInference=callback;return()=>{}},getActiveDownloads:async()=>[],onDownloadProgress:callback=>{window.emitDownload=data=>callback(null,data);return()=>{}}};
  const {default:Bar}=await import('/src/components/ApplicationActivityBar.vue');
  const {default:Inspector}=await import('/src/components/GenerationInspector.vue');
  window.fixtureServer=reactive({type:'starting'});window.openedMode=null;
  const app=createApp({render:()=>h('div',{},[h(Inspector),h(Bar,{server:window.fixtureServer,onOpenMode:mode=>window.openedMode=mode}),h('div',{style:'padding:32px;color:white'},'Current workspace')])});
  app.config.globalProperties.$ui=text=>text;app.mount('#fixture');
 }, await servedDepsVersion(url));
 await page.getByRole('button',{name:/Local AI/}).click();
 assert.match(await page.locator('#application-activity-panel').innerText(),/Starting BonzAI/);
 await page.evaluate(()=>window.emitInference({id:'lyrics',kind:'llm',title:'Generating lyrics',status:'queued',revision:1,startedAt:Date.now(),updatedAt:Date.now()}));
 const lyrics = page.locator('[data-operation-id="inference:lyrics"]');
 assert.match(await lyrics.innerText(), /Generating lyrics/);
 assert.match(await lyrics.innerText(), /Waiting for the device/);
 await page.evaluate(()=>{
  window.emitInference({id:'lyrics',kind:'llm',title:'Generating lyrics',status:'running',revision:2,startedAt:Date.now(),updatedAt:Date.now()});
  window.emitInference({id:'lyrics',kind:'llm',title:'Generating lyrics',status:'queued',revision:1,startedAt:Date.now(),updatedAt:Date.now()});
 });
 assert.doesNotMatch(await lyrics.innerText(), /Waiting for the device/);
 await page.evaluate(()=>window.emitInference({id:'lyrics',kind:'llm',title:'Generating lyrics',status:'completed',revision:3,startedAt:Date.now(),updatedAt:Date.now()}));

 await page.evaluate(()=>{window.fixtureServer.type='ready';window.fireGeneration('gen_started',{generation_id:'video1',kind:'wan_video',meta:{prompt:'A fox crossing the snow',seed:42}});window.fireGeneration('gen_progress',{generation_id:'video1',stage:'denoising',step:3,total:4,pct:75});});
 assert.match(await page.locator('.app-activity__strip').innerText(),/75%/);
 await page.screenshot({path:'/tmp/bonzai-activity-running.png'});
 await page.getByRole('button',{name:'Pause Out of Office',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.fixtureSkills.autonomousMode),false);
 await page.getByLabel('Stop after').selectOption('6');
 assert.equal(await page.evaluate(()=>window.fixtureSkills.autonomousConfig.maxMessages),6);
 await page.getByRole('button',{name:'Resume Out of Office',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.fixtureSkills.autonomousMode),true);
 assert.equal(await page.locator('.app-activity__heartbeat').count(),1);
 const video = page.locator('[data-operation-id="generation:video1"]');
 await video.getByRole('button',{name:'Info',exact:true}).click();
 await page.getByRole('complementary').waitFor();
 assert.match(await page.getByRole('complementary').innerText(), /A fox crossing the snow/);
 assert.match(await page.getByRole('complementary').innerText(), /42/);
 await page.getByRole('button',{name:'Close inspector'}).click();
 assert.equal(await page.locator('#application-activity-panel').isVisible(),true);

 assert.equal(await page.evaluate(()=>window.fixtureSkills.autonomousSession.companion.name),'Sakura');
 await page.locator('.app-activity__item').filter({hasText:'Generating video'}).getByRole('button',{name:'Open',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.openedMode),'video');
 assert.match(await page.locator('.app-activity__strip').innerText(),/75%/);
 await page.evaluate(()=>window.fireGeneration('disconnect'));
 await page.getByRole('button',{name:'Activity',exact:true}).first().click();
 assert.match(await page.locator('#application-activity-panel').innerText(),/Reconnecting/);
 await page.evaluate(()=>window.fireGeneration('gen_snapshot',{operations:[{generation_id:'video1',kind:'wan_video',stage:'encoding',status:'running',pct:0}]}));
 assert.match(await page.locator('#application-activity-panel').innerText(),/Encoding/);
 await page.evaluate(()=>window.fireGeneration('gen_finished',{generation_id:'video1'}));
 assert.match(await page.locator('#application-activity-panel').innerText(),/Recent activity/);
 await page.evaluate(()=>window.emitDownload({filename:'test.gguf',percent:1}));
 assert.match(await page.locator('.app-activity__strip').innerText(),/100%/);
 assert.match(await page.locator('.app-activity__strip').innerText(),/Downloading model/);
 await page.evaluate(()=>window.emitDownload({filename:'test.gguf',percent:1,status:'failed',error:'Checksum mismatch'}));
 assert.match(await page.locator('#application-activity-panel').innerText(),/Checksum mismatch/);
 await page.locator('.app-activity__item').filter({hasText:'Checksum mismatch'}).getByRole('button',{name:'Logs',exact:true}).click();
 assert.match(await page.getByRole('dialog').innerText(),/Checksum mismatch/);
 await page.screenshot({path:'/tmp/bonzai-activity-terminal.png'});
 await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 assert.equal(await page.locator('#application-activity-panel').isVisible(),true);

 await page.locator('.app-activity__item').filter({hasText:'Checksum mismatch'}).getByRole('button',{name:'Dismiss'}).click();
 assert.equal(await page.locator('#application-activity-panel').getByText('Checksum mismatch').count(),0);
 await page.screenshot({path:'/tmp/bonzai-activity-desktop.png'});
 for(const width of [720,390]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok(await page.locator('.app-activity__panel').evaluate(el=>el.getBoundingClientRect().left >= 0));
  assert.equal(await page.locator('.app-activity__strip').evaluate(el=>Math.round(el.getBoundingClientRect().height)),53);
 }
 await page.screenshot({path:'/tmp/bonzai-activity-mobile.png'});
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

// An agent being made, in the reader's language. Its record names the title, the step and how it ended by the catalog's
// keys, so the bar says them in French while it runs, as it saves, once it is saved and when it fails, and again in
// English when the reader switches. An operation that gives text only, as most do, reads as given.
test('the activity bar says an agent being made in the reader’s language, and a text-only operation as given', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/src/stores/generationStore.js') return route.fulfill({ contentType: 'application/javascript', body: 'const socket={connected:true,on:()=>{},off:()=>{},emit:()=>{}};export const ensureGenerationSocket=()=>socket;' });
      if (path === '/src/stores/skillStore.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useSkillStore=()=>window.fixtureSkills;' });
      if (path === '/src/stores/companyStore.js') return route.fulfill({ contentType: 'application/javascript', body: 'export default {state:{activeStreams:{},runtimeError:null}};' });
      if (path === '/src/services/company.service.js') return route.fulfill({ contentType: 'application/javascript', body: "export const listCompanies=async()=>[];export const getAutomationStatus=async()=>({health:{level:'idle'}});export const pendingApprovals=async()=>[];" });
      if (path === '/downloads/list') return route.fulfill({ json: { pipelines: [] } });
      if (new URL(route.request().url()).origin !== new URL(url).origin) return route.abort();
      return route.continue();
    });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html data-theme="waveform"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body style="margin:0;background:#07111f"><div id="fixture"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      window.fixtureSkills = reactive({ autonomousMode: false, isGeneratingAutonomous: false, autonomousMessageCount: 0, autonomousConfig: { idleTimeout: 5, messageInterval: 15, maxMessages: 12 }, lastActiveTime: Date.now(), autonomousSession: null, toggleAutonomousMode() {} });
      window.electronAPI = { inferenceQueueSnapshot: async () => [], onInferenceQueueChanged: () => () => {}, getActiveDownloads: async () => [], onDownloadProgress: () => () => {} };
      // The record and the bar share one activity store and one catalog: the modules at the URLs the bar imports.
      const compiled = await (await fetch('/src/components/ApplicationActivityBar.vue')).text();
      const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
      const { i18n } = await import(from('/i18n/index\\.js'));
      window.activity = await import(from('/stores/activityStore\\.js'));
      window.record = await import('/src/stores/agentCreation.js');
      window.setLocale = (locale) => i18n.setLocale(locale);
      const { default: Bar } = await import('/src/components/ApplicationActivityBar.vue');
      createApp({ render: () => h(Bar, { server: { type: 'ready' } }) }).mount('#fixture');
      i18n.setLocale('fr');
    }, await servedDepsVersion(url));
    const [agents, shell] = ['fr', 'en'].map((locale) => agentScreenMessages[locale].agentScreen);
    const frShell = shellScreenMessages.fr.shellScreen;
    const fill = (line, values) => Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), line);
    await page.locator('.app-activity__overview').click();
    // The operation's title, stage and error line, as the panel shows them.
    const read = (id) => page.evaluate((id) => {
      const item = document.querySelector(`[data-operation-id="${id}"]`);
      return item && { title: item.querySelector('strong').textContent.trim(), stage: item.querySelector('.app-activity__stage span').textContent.trim(),
        error: item.querySelector('.app-activity__error')?.textContent.trim() ?? null };
    }, id);
    const shows = async (id, expected) => {
      await page.waitForFunction(({ id, expected }) => {
        const item = document.querySelector(`[data-operation-id="${id}"]`);
        return item?.querySelector('.app-activity__stage span')?.textContent.trim() === expected.stage;
      }, { id, expected });
      assert.deepEqual(await read(id), expected);
    };
    const update = (patch) => page.evaluate((patch) => window.record.updateAgentCreation(patch), patch);

    // Begun, written step by step, saved: each in French.
    const first = await page.evaluate(() => { window.record.beginAgentCreation('A cartographer who maps coastlines'); return window.record.agentCreation.id; });
    await shows(first, { title: agents.activityCreating, stage: agents.progressStart, error: null });
    await update({ stage: 'Creating identity...', step: 'agentScreen.progressIdentity', preview: { name: 'Mira Sol' } });
    await shows(first, { title: fill(agents.activityAgentNamed, { name: 'Mira Sol' }), stage: agents.progressIdentity, error: null });
    await update({ stage: 'Saving agent', pendingSave: true });
    await shows(first, { title: fill(agents.activityAgentNamed, { name: 'Mira Sol' }), stage: agents.progressSaving, error: null });
    await update({ status: 'completed', pendingSave: false, stage: 'Agent saved · Regenerate portrait to add an image', preview: { name: 'Mira Sol' } });
    await shows(first, { title: fill(agents.activityAgentNamed, { name: 'Mira Sol' }), stage: agents.agentSavedNoPortrait, error: null });

    // A second one that fails: the shell's own words for its state, and the catalog's sentence for what failed.
    const second = await page.evaluate(() => { window.record.beginAgentCreation('A night-market cook'); return window.record.agentCreation.id; });
    await shows(second, { title: agents.activityCreating, stage: agents.progressStart, error: null });
    await update({ status: 'failed', stage: 'Needs attention', error: 'Your agent could not be completed. Please try again.', errorKey: 'agentScreen.errorIncomplete', errorDetail: 'socket hang up' });
    await shows(second, { title: agents.activityCreating, stage: frShell.needsAttention, error: agents.errorIncomplete });

    // An operation with text only reads as given.
    await page.evaluate(() => window.activity.reportOperation({ id: 'export:archive', source: 'export', title: 'Packing the archive', status: 'running', stage: 'Copying files' }));
    await shows('export:archive', { title: 'Packing the archive', stage: 'Copying files', error: null });

    // The reader switches to English: the agents' words follow.
    await page.evaluate(() => window.setLocale('en'));
    await shows(first, { title: fill(shell.activityAgentNamed, { name: 'Mira Sol' }), stage: shell.agentSavedNoPortrait, error: null });
    await shows(second, { title: shell.activityCreating, stage: shellScreenMessages.en.shellScreen.needsAttention, error: shell.errorIncomplete });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
