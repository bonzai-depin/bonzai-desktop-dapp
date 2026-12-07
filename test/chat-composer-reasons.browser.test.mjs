import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const url=process.env.BONZAI_UI_URL;
const hash=()=>JSON.parse(fs.readFileSync('node_modules/.vite/deps/_metadata.json','utf8')).browserHash;

async function composer(browser,{speech,disabled,remote=false}){
 const page=await browser.newPage({viewport:{width:1440,height:400}});
 if(!speech) await page.addInitScript(()=>{delete window.SpeechRecognition;delete window.webkitSpeechRecognition;});
 else await page.addInitScript(()=>{window.webkitSpeechRecognition=class{start(){}stop(){}abort(){}};});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="app"></div>');
 await page.evaluate(async([hash,props])=>{
 const {createApp,h}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {default:ChatInput}=await import('/src/components/chat/ChatInput.vue');
 createApp({render:()=>h(ChatInput,{modelValue:'Hello',...props})}).use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 },[hash(),{disabled,remote}]);
 return page;
}
const tipOf=async(page,locator)=>{await locator.hover({force:true});const tip=page.locator('#bz-tip');await tip.waitFor({state:'visible'});return (await tip.innerText()).replace(/\s+/g,' ').trim();};

// A microphone button that can only fail is noise: dictation is offered only where speech recognition exists.
test('dictation is offered only where the browser can recognise speech',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const speech of [false,true]){
  const page=await composer(browser,{speech,disabled:false});
  await page.locator('.bz-input__submit').waitFor();
  assert.equal(await page.getByRole('button',{name:/dictation/i}).count(),speech?1:0,`speech recognition ${speech?'present':'absent'}`);
  await page.close();
 }
 }finally{await browser.close()}
});

// With no model ready, Send and dictation are off. Their tooltips say what to do first, on this device and over OpenRouter.
test('a composer with no model ready says what to do first',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const [remote,why] of [[false,'Load or download a model first.'],[true,'Connect OpenRouter and choose a model first.']]){
  const page=await composer(browser,{speech:true,disabled:true,remote});
  const send=page.locator('.bz-input__submit'), mic=page.getByRole('button',{name:'Start dictation'});
  assert.equal(await send.isDisabled(),true);
  assert.equal(await mic.isDisabled(),true);
  assert.equal(await tipOf(page,send),why,'Send does not say why it is off');
  await page.mouse.move(0,0);
  assert.match(await tipOf(page,mic),new RegExp(why.replace('.','\\.')),'dictation does not say why it is off');
  await page.close();
 }
 }finally{await browser.close()}
});
