import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const url=process.env.BONZAI_UI_URL;
// A fine-tune reads its base model from this device. A missing one is listed under Download Required in the
// training view, holds the run, and is fetched only when the person presses Download there.
test('a base model that is not on this device is listed under Download Required and fetched only from there',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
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
 const hash=JSON.parse(fs.readFileSync('node_modules/.vite/deps/_metadata.json','utf8')).browserHash;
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
