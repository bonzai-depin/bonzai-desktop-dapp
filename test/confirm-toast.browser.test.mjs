import {chromium} from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {servedDepsVersion} from './helpers/served-deps.mjs';
const url=process.env.BONZAI_UI_URL;

// Deleting from a generation view asks first. The question must reach a screen reader at once, must not delete on a
// stray Enter, must not vanish while the person reads or answers it, and must hand focus back to where they were.
test('the delete confirmation is an alert dialog that waits for an answer while attended',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:500}});
 await page.goto(url+'/src/assets/tokens.css');
 await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="app"></div>');
 const hash=await servedDepsVersion(url);
 await page.evaluate(async hash=>{
 const {createApp,h,ref}=await import('/node_modules/.vite/deps/vue.js?v='+hash);
 const {vTip}=await import('/src/services/guide/tooltip.js');
 const {default:ConfirmToast}=await import('/src/components/generative/ConfirmToast.vue');
 window.open_=ref(false);window.events=[];
 createApp({render:()=>[
  h('button',{id:'opener',onClick:()=>{window.open_.value=true}},'Delete'),
  h(ConfirmToast,{open:window.open_.value,message:'Delete this message?',confirmLabel:'Delete',cancelLabel:'Cancel',timeout:400,
   onConfirm:()=>{window.events.push('confirm');window.open_.value=false},onCancel:()=>{window.events.push('cancel');window.open_.value=false}}),
 ]}).directive('tip',vTip).mount('#app');
 },hash);
 const dialog=page.getByRole('alertdialog',{name:'Delete this message?'});
 const opener=page.locator('#opener');
 const focused=()=>page.evaluate(()=>document.activeElement===document.body?'nothing':document.activeElement?.id||document.activeElement?.textContent.trim());

 // Opened from the keyboard: Cancel holds focus, so Enter cancels; the question stays while focus is on it.
 await opener.focus();await page.keyboard.press('Enter');
 await dialog.waitFor();
 assert.equal(await focused(),'Cancel','focus is not on Cancel');
 await page.waitForTimeout(900);
 assert.equal(await dialog.isVisible(),true,'the question withdrew while its Cancel had focus');
 await page.keyboard.press('Enter');
 await dialog.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.events),['cancel'],'Enter on the opened question did not cancel');
 assert.equal(await focused(),'opener','focus did not return to the control that asked');

 // Escape cancels.
 await page.keyboard.press('Enter');await dialog.waitFor();
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.events),['cancel','cancel'],'Escape did not cancel');

 // Left alone, with focus and pointer elsewhere, it withdraws; while the pointer rests on it, it waits.
 await opener.click();await dialog.waitFor();
 await dialog.hover();
 await page.evaluate(()=>document.activeElement.blur());
 await page.waitForTimeout(900);
 assert.equal(await dialog.isVisible(),true,'the question withdrew under the pointer');
 await page.mouse.move(5,480);
 await dialog.waitFor({state:'detached',timeout:3000});
 assert.deepEqual(await page.evaluate(()=>window.events),['cancel','cancel','cancel']);

 // Confirming is a click on Delete, never the default.
 await opener.click();await dialog.waitFor();
 await dialog.getByRole('button',{name:'Delete'}).click();
 await dialog.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.events).then(e=>e.at(-1)),'confirm');
 }finally{await browser.close()}
});

// Chat and Image ask through that one confirmation. Chat's Clear no longer opens the browser's own dialog, and is off,
// saying why, when there is no conversation to delete.
test('Chat and Image delete through the shared confirmation',()=>{
 for(const file of ['src/components/GenerativeText.vue','src/components/GenerativeImage.vue']){
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/<ConfirmToast[\s\S]*?:open="!!pendingDelete"/,`${file} has its own confirmation`);
  assert.doesNotMatch(source,/(?<![\w.])confirm\(|window\.confirm\(/,`${file} still calls the browser's confirm()`);
  assert.doesNotMatch(source,/pendingDeleteTimer/,`${file} still withdraws the question on its own timer`);
 }
 const chat=fs.readFileSync('src/components/GenerativeText.vue','utf8');
 const clear=chat.match(/<button[^>]*chatScreen\.clearName[^>]*>/)[0];
 assert.match(clear,/:disabled="!inferences \|\| inferences\.length === 0"/,'Clear is on with nothing to delete');
 assert.match(clear,/chatScreen\.clearEmpty/,'Clear does not say why it is off');
});
