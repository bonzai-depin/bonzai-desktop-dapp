import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compileStyle} from '@vue/compiler-sfc';
import {chromium} from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url=process.env.BONZAI_UI_URL;
const LOCAL='Qwen3.5 27B MTP', REMOTE='openai/gpt-remote-test';

test('chat shell preserves gutters; training icons retain their accent', {skip:!url},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}));
 try {
 const page=await browser.newPage();
 await page.goto(url+'/src/assets/tokens.css');
 const source=fs.readFileSync('src/components/GenerativeText.vue','utf8');
 let header=source.match(/<div class="bz-text-chat__head bz-page-header">[\s\S]*?<\/template>/)[0].replace('</template>','').replace(/{{[\s\S]*?}}/g,'Label').replace(/\s(?:v-[\w:-]+|:[\w-]+|@[\w.-]+)="[^"]*"/g,'');
 const css=['GenerativeText.vue','GenerativeTraining.vue','SmartAgent.vue','chat/ChatLayout.vue'].flatMap(file=>[...fs.readFileSync('src/components/'+file,'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>compileStyle({source:m[1],id:'data-v-review',scoped:true}).code)).join('\n');
 await page.setContent(`<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>${css}body{margin:0}</style>${header}<header class="bz-page-header bz-train__hero"><div><h1 class="bz-train__title"><span class="bz-title-icon">training</span>Tune</h1></div></header>`);
 await page.locator('*').evaluateAll(nodes=>nodes.forEach(n=>n.setAttribute('data-v-review','')));
 for(const theme of ['midnight','light']) {
 await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
 for(const width of [1440,600,375]) {
 await page.setViewportSize({width,height:900});
 const layout=await page.evaluate(()=>{const h=document.querySelector('.bz-text-chat__head'),title=h.querySelector('h1'),icon=document.querySelector('.bz-train__title .bz-title-icon');return {padding:parseFloat(getComputedStyle(h).paddingLeft),title:title.getBoundingClientRect().x,iconColor:getComputedStyle(icon).color,iconFill:getComputedStyle(icon).webkitTextFillColor,overflow:document.documentElement.scrollWidth>innerWidth+1};});
 assert.ok(layout.padding>=20);assert.ok(layout.title>=80);assert.equal(layout.iconColor,layout.iconFill);assert.equal(layout.overflow,false,JSON.stringify({width,...layout}));
 }
 }
 await page.screenshot({path:'/tmp/bonzai-chat-header-check.png'});
 }finally{await browser.close()}
});

// A generation screen never names the model it runs: the sidebar does, once, for the whole app.
test('the chat title stands alone and no model name appears in the header, the empty state or an answer', {skip:!url,timeout:90000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}));
 try {
  for(const remote of [false,true]){
   const page=await browser.newPage({viewport:{width:1280,height:900}});
   await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.fulfill({json:{ok:true,pipelines:[]}}));
   await page.goto(new URL('/src/assets/tokens.css',url).href);
   await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><div id="fixture"></div>');
   const seen=await page.evaluate(async([{remote,LOCAL,REMOTE}, servedDeps])=>{
    window.electronAPI={
     store:{get:async(_k,fallback)=>fallback,set:async()=>true},checkModel:async()=>true,checkMmproj:async()=>false,
     getLoadedModel:async()=>({filename:'qwen3.5-27b-mtp-q4_k_m.gguf',modelname:LOCAL}),
     openRouter:{status:async()=>({active:remote,connected:remote,model:remote?REMOTE:''}),onChanged:()=>{}},
    };
    const {createApp,h}=await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const {createPinia}=await import(`/node_modules/.vite/deps/pinia.js?v=${servedDeps}`);
    const {createI18nPlugin}=await import('/src/i18n/index.js');
    const {vTip}=await import('/src/services/guide/tooltip.js');
    const {default:View}=await import('/src/components/GenerativeText.vue');
    View.components={...View.components,AccessRequirements:{emits:['access-changed'],mounted(){this.$emit('access-changed',true);},render:()=>null}};
    let failure=null;
    const app=createApp({render:()=>h(View)});
    app.config.errorHandler=error=>{failure ||= error.stack;};
    app.directive('tip',vTip);
    app.use(createPinia()).use(createI18nPlugin()).mount('#fixture');
    const until=async test=>{for(let i=0;i<100&&!test();i++) await new Promise(r=>setTimeout(r,50));};
    await until(()=>document.querySelector('.bz-empty-chat'));
    const head=document.querySelector('.bz-text-chat__head-left');
    const empty=document.querySelector('.bz-empty-chat');
    return {failure,
     titleAlone:head?.children.length===1&&head.children[0].tagName==='H1',
     title:head?.querySelector('h1')?.lastChild?.textContent.trim(),
     header:document.querySelector('.bz-text-chat__head')?.textContent||'',
     empty:empty?.textContent||'',
     headline:empty?.querySelector('h1')?.textContent.trim(),
     remoteNote:document.querySelector('.bz-text-chat__remote')?.textContent.trim()||'',
    };
   },[{remote,LOCAL,REMOTE}, await servedDepsVersion(url)]);
   assert.equal(seen.failure,null,seen.failure);
   assert.ok(seen.titleAlone,'something sits beside the Chat title');
   assert.equal(seen.title,'Chat');
   assert.ok(seen.empty,'the empty state did not appear');
   assert.equal(seen.headline,'What are we making today?');
   for(const name of [LOCAL,REMOTE,'OpenRouter ·','Currently loaded']){
    assert.ok(!seen.header.includes(name),`the header says "${name}"`);
    assert.ok(!seen.empty.includes(name),`the empty state says "${name}"`);
   }
   // Over OpenRouter the chat says where messages go, without naming the model.
   if(remote) assert.equal(seen.remoteNote,'cloudRemote chat: this conversation and its attachments are sent to OpenRouter.');
   else assert.equal(seen.remoteNote,'');
   await page.screenshot({path:`/tmp/bonzai-chat-${remote?'remote':'local'}-empty.png`});
   await page.close();
  }
  const message=fs.readFileSync('src/components/chat/ChatMessage.vue','utf8');
  assert.doesNotMatch(message,/\bmodel:\s*\{\s*type/,'an answer still takes a model name to show');
 }finally{await browser.close()}
});
