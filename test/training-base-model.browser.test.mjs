import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import {servedDepsVersion} from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url=process.env.BONZAI_UI_URL;
// A fine-tune reads its base model from this device. A missing one is listed under Download Required in the
// training view, holds the run, and is fetched only when the person presses Download there.
test('a base model that is not on this device is listed under Download Required and fetched only from there',{skip:!url,timeout:60000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 let ready=false;const posts=[];
 page.on('request',r=>{if(r.method()==='POST')posts.push([new URL(r.url()).pathname,r.postData()])});
 await page.route('**/training/info',r=>r.fulfill({json:{supported_llm_models:[{key:'sample',name:'Sample model',repo:'sample/model',pipeline:'llm_training_sample',ready}],capabilities:{},abliteration_models:[]}}));
 await page.route('**/training/models',r=>r.fulfill({json:{models:[]}}));
 await page.route('**/pipelines/prefetch',r=>r.fulfill({status:202,json:{pipelines_started:['p1']}}));
 await page.route('**/downloads/status/p1',r=>{ready=true;r.fulfill({json:{status:'completed',total_progress:100,tasks:{}}})});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}#app{height:100vh}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 window.saved={};window.electronAPI={store:{get:async(k,d)=>window.saved[k]??d,set:async(k,v)=>{window.saved[k]=v}},getSettings:async()=>({})};
 const {createApp}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createPinia}=await import('/node_modules/.vite/deps/pinia.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {default:Training}=await import('/src/components/GenerativeTraining.vue');
 createApp(Training,{mode:'tune'}).use(createPinia()).use(createI18nPlugin()).mount('#app');
 },hash);
 await page.locator('.bz-train__model-catalog button').click();
 const card=page.locator('.bz-download-requirement');
 await card.waitFor();
 assert.match(await card.innerText(),/model/);
 assert.equal(await page.getByRole('button',{name:'Start training',exact:true}).isEnabled(),false,'a run can start without its base model');
 assert.deepEqual(posts,[],'something was asked before the person pressed Download');
 await card.getByRole('button',{name:'Download',exact:true}).click();
 await card.waitFor({state:'detached'});
 assert.deepEqual(posts.map(([path])=>path),['/pipelines/prefetch']);
 assert.equal(JSON.parse(posts[0][1]).pipeline,'llm_training_sample');
 }finally{await browser.close()}
});

// A base model takes minutes to hours to download: the person can stop it from the same card, and a stopped
// download is not reported as a failure. The card offers Download again.
test('a base model download can be stopped from its card, and stopping is not a failure',{skip:!url,timeout:60000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 let cancelled=false;const posts=[];
 page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)});
 await page.route('**/training/info',r=>r.fulfill({json:{supported_llm_models:[{key:'sample',name:'Sample model',repo:'sample/model',pipeline:'llm_training_sample',ready:false}],capabilities:{},abliteration_models:[]}}));
 await page.route('**/training/models',r=>r.fulfill({json:{models:[]}}));
 await page.route('**/pipelines/prefetch',r=>r.fulfill({status:202,json:{pipelines_started:['p2']}}));
 await page.route('**/downloads/status/p2',r=>r.fulfill({json:cancelled?{status:'cancelled',total_progress:10,tasks:{}}:{status:'downloading',total_progress:10,tasks:{t:{name:'sample/model',status:'downloading',progress:10}}}}));
 await page.route('**/downloads/cancel/p2',r=>{cancelled=true;r.fulfill({json:{ok:true,pipeline_id:'p2',status:'cancelled'}})});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}#app{height:100vh}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 window.saved={};window.electronAPI={store:{get:async(k,d)=>window.saved[k]??d,set:async(k,v)=>{window.saved[k]=v}},getSettings:async()=>({})};
 const {createApp}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createPinia}=await import('/node_modules/.vite/deps/pinia.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {default:Training}=await import('/src/components/GenerativeTraining.vue');
 createApp(Training,{mode:'tune'}).use(createPinia()).use(createI18nPlugin()).mount('#app');
 },hash);
 await page.locator('.bz-train__model-catalog button').click();
 const card=page.locator('.bz-download-requirement');
 await card.getByRole('button',{name:'Download',exact:true}).click();
 const cancel=card.getByRole('button',{name:'Cancel',exact:true});
 await cancel.waitFor();
 await cancel.click();
 await card.getByRole('button',{name:'Download',exact:true}).waitFor();
 assert.deepEqual(posts,['/pipelines/prefetch','/downloads/cancel/p2']);
 assert.equal(await card.locator('.bz-download-requirement__error').count(),0,'a stopped download is shown as a failure');
 }finally{await browser.close()}
});

// A base model is gigabytes: its card says how many, from the repository's pinned listing, and one that does not fit
// in the free space is not started. Before the listing was pinned it said nothing, and the space check counted nothing.
test('the base model card says what its download takes, and holds one that does not fit',{skip:!url,timeout:60000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 let free=1_000_000_000;const posts=[];
 page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)});
 await page.route('**/training/info',r=>r.fulfill({json:{supported_llm_models:[{key:'sample',name:'Sample model',repo:'sample/model',pipeline:'llm_training_sample',ready:false,bytes:1_770_000_000}],free_bytes:free,capabilities:{},abliteration_models:[]}}));
 await page.route('**/training/models',r=>r.fulfill({json:{models:[]}}));
 await page.route('**/pipelines/prefetch',r=>r.fulfill({status:507,json:{ok:false,error:'insufficient_space',download_bytes:1_770_000_000,download_bytes_known:true,free_bytes:1_500_000_000}}));
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}#app{height:100vh}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 const mount=async()=>page.evaluate(async hash=>{
 document.querySelector('#app')?.__vue_app__?.unmount();
 window.saved={};window.electronAPI={store:{get:async(k,d)=>window.saved[k]??d,set:async(k,v)=>{window.saved[k]=v}},getSettings:async()=>({})};
 const {createApp}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createPinia}=await import('/node_modules/.vite/deps/pinia.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {default:Training}=await import('/src/components/GenerativeTraining.vue');
 createApp(Training,{mode:'tune'}).use(createPinia()).use(createI18nPlugin()).mount('#app');
 },hash);
 await mount();
 await page.locator('.bz-train__model-catalog button').click();
 const card=page.locator('.bz-download-requirement');
 await card.waitFor();
 assert.match(await card.innerText(),/1\.8 GB/,'the card does not say what the download takes');
 // Both figures carry the card's decimals: "1 GB" beside "1.8 GB" read as a rounder, larger room than there is.
 assert.match(await card.locator('.bz-download-requirement__space').innerText(),/Needs 1\.8 GB; 1\.0 GB is free/);
 const download=card.getByRole('button',{name:'Download',exact:true});
 assert.equal(await download.getAttribute('aria-disabled'),'true');
 await download.click({force:true});
 assert.deepEqual(posts,[],'a download that does not fit was started');
 // Enough room on this device, but not by the server's count: the refusal's own figures are shown, nothing started.
 free=10_000_000_000;
 await mount();
 await page.locator('.bz-train__model-catalog button').click();
 await card.getByRole('button',{name:'Download',exact:true}).click();
 await card.locator('.bz-download-requirement__space').waitFor();
 assert.match(await card.locator('.bz-download-requirement__space').innerText(),/1\.8 GB.*1\.5 GB/s);
 assert.equal(await card.locator('.bz-download-requirement__error').count(),0,'a refusal for space is shown as a failure');
 }finally{await browser.close()}
});
