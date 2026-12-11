import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import {servedDepsVersion} from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url=process.env.BONZAI_UI_URL;

// When an image is not made, the notice says what to do in the person's language: a missing file is a download,
// anything else a retry. The service's own words, which can name paths and libraries, are never shown or put in a
// tooltip; they wait in the inspector for whoever asks for them.
test('a failed image is worded by its cause, and the service text reaches only the inspector',{skip:!url,timeout:90000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}));
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const answers=[
  {status:412,json:{error:'assets_missing',message:'missing /Users/someone/models/repos/org__image-model'}},
  {status:500,json:{error:'CUDA error at /opt/torch/lib/kernel.cu:42'}},
 ];
 await page.route('**/*',route=>{
  const req=route.request(), u=new URL(req.url());
  if(u.origin===new URL(url).origin) return route.continue();
  if(u.pathname.endsWith('/pipelines/plan')) return route.fulfill({json:{ok:true,repos:[],required_files:[]}});
  if(req.method()==='POST'&&u.pathname.startsWith('/image/')){const a=answers.shift();return route.fulfill({status:a.status,json:a.json});}
  return route.fulfill({json:{}});
 });
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}#app{height:100vh}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 window.electronAPI={store:{get:async(_k,d)=>d,set:async()=>true},getSettings:async()=>({})};
 const {createApp}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createPinia}=await import('/node_modules/.vite/deps/pinia.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {inspector}=await import('/src/services/generationInspector.service.js');
 window.inspector=inspector;
 const {default:Image}=await import('/src/components/GenerativeImage.vue');
 createApp(Image).use(createPinia()).use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 },hash);
 const prompt=page.locator('textarea').first();
 const notice=page.locator('.bz-img-notice--danger');
 const raw=/\/Users\/|\/opt\/|assets_missing|CUDA|kernel/;
 for(const expected of [/Download Required/,/The image was not made/]){
  await prompt.fill('A lighthouse at dusk');
  await prompt.press(process.platform==='darwin'?'Meta+Enter':'Control+Enter');
  await notice.waitFor({timeout:20000});
  await page.waitForFunction(re=>new RegExp(re).test(document.querySelector('.bz-img-notice--danger')?.innerText||''),expected.source);
  const text=await notice.innerText();
  assert.match(text,expected);
  assert.doesNotMatch(text,raw,'the notice shows the service text');
  const tips=await notice.evaluate(el=>[...el.querySelectorAll('*')].map(n=>JSON.stringify(n.__bzTip||'')).join(' '));
  assert.doesNotMatch(tips,raw,'a tooltip in the notice holds the service text');
  await notice.getByRole('button',{name:'Inspect'}).click();
  const shown=await page.evaluate(()=>({open:window.inspector.state.open,error:window.inspector.state.generation?.errorMessage}));
  assert.equal(shown.open,true,'Inspect did not open the inspector');
  assert.match(shown.error,raw,'the inspector does not carry the service text');
 }
 }finally{await browser.close()}
});
