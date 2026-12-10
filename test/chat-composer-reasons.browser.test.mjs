import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {servedDepsVersion} from './helpers/served-deps.mjs';
const url=process.env.BONZAI_UI_URL;
const hash=()=>servedDepsVersion(url);

async function composer(browser,{disabled,remote=false}){
 const page=await browser.newPage({viewport:{width:1440,height:400}});
 // The browser's own recognizer, present as it is in Chrome and Electron.
 await page.addInitScript(()=>{window.recognizers=0;window.webkitSpeechRecognition=window.SpeechRecognition=class{constructor(){window.recognizers++}start(){}stop(){}abort(){}};});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="app"></div>');
 await page.evaluate(async([hash,props])=>{
 const {createApp,h}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');i18n.setLocale('en');
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {default:ChatInput}=await import('/src/components/chat/ChatInput.vue');
 createApp({render:()=>h(ChatInput,{modelValue:'Hello',...props})}).use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 },[await hash(),{disabled,remote}]);
 return page;
}
const tipOf=async(page,locator)=>{await locator.hover({force:true});const tip=page.locator('#bz-tip');await tip.waitFor({state:'visible'});return (await tip.innerText()).replace(/\s+/g,' ').trim();};

// The browser's speech recognition streams the microphone to Google without saying so. What the person says stays on
// this device: the composer offers no dictation until a local recognizer exists, even where the browser has one.
test('the composer never offers the browser speech recognition',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await composer(browser,{disabled:false});
 await page.locator('.bz-input__submit').waitFor();
 assert.equal(await page.getByRole('button',{name:/dictat|microphone|voice/i}).count(),0,'a dictation button is offered');
 assert.equal(await page.locator('.bz-input .material-symbols-outlined',{hasText:/^mic/}).count(),0,'a microphone is shown');
 assert.equal(await page.evaluate(()=>window.recognizers),0,'a browser recognizer was created');
 await page.close();
 const source=fs.readFileSync('src/components/chat/ChatInput.vue','utf8');
 assert.doesNotMatch(source,/SpeechRecognition|getUserMedia/,'the composer still reaches for the browser recognizer or the microphone');
 }finally{await browser.close()}
});

// With no model ready, Send is off. Its tooltip says what to do first, on this device and over OpenRouter.
test('a composer with no model ready says what to do first',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const [remote,why] of [[false,'Load or download a model first.'],[true,'Connect OpenRouter and choose a model first.']]){
  const page=await composer(browser,{disabled:true,remote});
  const send=page.locator('.bz-input__submit');
  assert.equal(await send.isDisabled(),true);
  assert.equal(await tipOf(page,send),why,'Send does not say why it is off');
  await page.close();
 }
 }finally{await browser.close()}
});
