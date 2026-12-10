import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {servedDepsVersion} from './helpers/served-deps.mjs';
const url=process.env.BONZAI_UI_URL;
// An answer becomes a token once. After that its Tokenized mark says so and opens nothing: a second mint
// form would ask the person to sign and pay for a token they already own.
test('an answer that is already a token cannot open the mint form again',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:600}});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/guide.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 window.mints=[];
 const {createApp,h,ref}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {default:ChatMessage}=await import('/src/components/chat/ChatMessage.vue');
 window.minted=ref(false);
 createApp({render:()=>h(ChatMessage,{role:'assistant',content:'An answer.',mintable:true,minted:window.minted.value,onMint:()=>window.mints.push(1)})})
  .use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 },hash);
 const offer=page.getByRole('button',{name:'Tokenize'});
 await page.hover('.bz-msg');
 await offer.click();
 assert.equal(await page.evaluate(()=>window.mints.length),1,'an answer that is not a token yet cannot be minted');
 await page.evaluate(()=>{window.minted.value=true});
 const done=page.getByRole('button',{name:'Already tokenized'});
 await done.waitFor();
 assert.equal(await done.isDisabled(),true,'the Tokenized mark is still a button that opens the mint form');
 await done.click({force:true});
 assert.equal(await page.evaluate(()=>window.mints.length),1,'a minted answer asked for the mint form again');
 // Both views that offer it refuse an inference that is already a token, whatever calls them.
 for(const file of ['src/components/GenerativeText.vue','src/components/GenerativeImage.vue']){
  const open=fs.readFileSync(file,'utf8').match(/const openMint = \(inference\) => \{([\s\S]*?)mintTarget\.value =/)[1];
  assert.match(open,/if \(inference\?\.nft\) return;/,`${file} opens the mint form for an inference that is already a token`);
 }
 }finally{await browser.close()}
});
