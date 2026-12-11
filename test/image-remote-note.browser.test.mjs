import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import {servedDepsVersion} from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url=process.env.BONZAI_UI_URL;

// Over OpenRouter, Image says what leaves this device. Editing sends the reference image as well as the prompt
// (openrouterMedia.js puts it in input_references), so the note says so in Edit mode.
test('the remote note names the reference image when editing',{skip:!url,timeout:60000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}));
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.fulfill({json:{}}));
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}#app{height:100vh}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 window.electronAPI={store:{get:async(_k,d)=>d,set:async()=>true},getSettings:async()=>({})};
 const {createApp}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createPinia}=await import('/node_modules/.vite/deps/pinia.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {remoteInference}=await import('/src/stores/remoteInference.js');
 Object.assign(remoteInference,{active:true,connected:true,model:'remote/test',mediaModels:{image:'remote/image-test'}});
 const {default:Image}=await import('/src/components/GenerativeImage.vue');
 createApp(Image).use(createPinia()).use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 },hash);
 const note=page.locator('.bz-image-remote');
 // The note's words, without the ligature of its cloud icon.
 const said=()=>note.evaluate(el=>[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim());
 await note.waitFor();
 assert.equal(await said(),'Remote images: your prompt is sent to OpenRouter.');
 await page.getByRole('button',{name:/^Edit\b/}).first().click();
 await page.waitForFunction(()=>/reference image/.test(document.querySelector('.bz-image-remote')?.innerText||''));
 assert.equal(await said(),'Remote images: your prompt and the reference image are sent to OpenRouter.');
 }finally{await browser.close()}
});
