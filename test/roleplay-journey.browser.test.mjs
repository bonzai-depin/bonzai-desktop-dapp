import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
import { roleplayPanelMessages } from '../src/i18n/roleplay-panels.js';
const url = process.env.BONZAI_UI_URL;
const [en, fr] = ['en', 'fr'].map((locale) => roleplayPanelMessages[locale].roleplayJourney);
test('relationship journal persists tracks, bond, quest evidence and scene continuity', { skip: !url, timeout: 90000 }, async () => {
 const browser = await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}));
 try {
  const page = await browser.newPage({viewport:{width:1280,height:950}}); page.setDefaultTimeout(10000); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/src/skills/flagship.js*',r=>r.fulfill({contentType:'application/javascript',body:`export async function generateRoleplayStory(){if(window.failStory)throw new Error('Story model unavailable');return JSON.stringify({complete:true,evidence:[{role:'user',quote:'I move the sculpture into the new alcove.'},{role:'assistant',quote:'We adjust the lights and the sculpture fits beautifully.'}],memory:'We found a place for the sculpture.'})}`}));
  await page.route(url+'/',r=>r.fulfill({contentType:'text/html',body:'<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;padding:16px;background:var(--bz-canvas);color:var(--bz-fg)"><div id="fixture"></div></body></html>'}));
  await page.goto(url);
  await page.evaluate(async(servedDeps)=>{
   const {createApp,h,reactive,ref}=await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);const {default:Journey}=await import('/src/components/roleplay/RelationshipJourney.vue');const compiled=await(await fetch('/src/components/roleplay/RelationshipJourney.vue')).text();const {i18n}=await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);window.i18n=i18n;const {vTip}=await import('/src/services/guide/tooltip.js');
   window.state=reactive({companion:{id:'sakura',name:'Sakura',personality:'Curious researcher'},scene:{id:'gallery',name:'Midnight gallery',metadata:{activities:['lighting tests','exhibition'],narrativeHooks:['A sculpture does not fit']}},editable:true,trackId:undefined});window.actions=[];
   createApp({setup(){const panel=ref(null);window.panel=panel;return()=>h(Journey,{...window.state,ref:panel,'onSelect-track':id=>{window.state.trackId=id},onAction:text=>window.actions.push(text)})}}).directive('tip',vTip).mount('#fixture');
  }, await servedDepsVersion(url));
  await page.getByText('A shared purpose in Midnight gallery',{exact:true}).waitFor();
  const first=await page.evaluate(()=>window.state.trackId);assert.ok(first);
  assert.equal(await page.getByRole('button',{name:'Gifts',exact:true}).count(),0);
  assert.ok(!/coins|Gift shop/.test(await page.locator('body').innerText()));
  await page.evaluate(()=>window.state.editable=false);
  await page.evaluate(async()=>{await window.panel.value.recordTurn('I move the sculpture into the new alcove.','We adjust the lights and the sculpture fits beautifully.','t1');await window.panel.value.recordTurn('I move the sculpture into the new alcove.','We adjust the lights and the sculpture fits beautifully.','t2');});
  await page.getByRole('status').filter({hasText:'completed'}).waitFor();
  await page.evaluate(()=>{window.state.editable=true;window.state.scene={id:'kitchen',name:'Kitchen'};});
  await page.getByRole('button',{name:'Quests',exact:true}).click();await page.getByRole('heading',{name:'Kitchen',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.state.trackId),first);
  await page.getByRole('button',{name:'Memories',exact:true}).click();await page.getByText('We found a place for the sculpture.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Start a new track'}).click();await page.getByLabel('New track name').fill('A different story');await page.getByRole('button',{name:'Create track',exact:true}).click();await page.getByText('Your shared experiences and completed quests will appear here, across every scene on this track.').waitFor();
  assert.notEqual(await page.evaluate(()=>window.state.trackId),first);
  await page.getByLabel('Relationship track').selectOption(first);await page.getByText('We found a place for the sculpture.',{exact:true}).waitFor();
  // An icon drawn before its font is its ligature word, as wide as a phrase: the fonts first, then the widths.
  await waitForFonts(page);
  for(const width of [1280,600,390]){await page.setViewportSize({width,height:950});await page.getByRole('button',{name:'Activities',exact:true}).click();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`overflow ${width}`);}
  await page.setViewportSize({width:1280,height:950});await page.getByRole('button',{name:'Quests',exact:true}).click();await page.evaluate(()=>window.failStory=true);await page.getByRole('button',{name:'Personalize story'}).click();
  // The chapter the model could not write says so in the panel's sentence; the model's own words are in its tip.
  const alert=page.getByRole('alert').filter({hasText:en.personalizeFailed});await alert.waitFor();
  assert.deepEqual(await alert.locator('.bz-notice__body').evaluate(el=>el.__bzTip),{name:'Details',text:'Story model unavailable'});
  // In French, the bond, the journal and its activities are French, and an activity is said as the owner's own words.
  await page.evaluate(()=>window.i18n.setLocale('fr'));
  await page.getByRole('alert').filter({hasText:fr.personalizeFailed}).waitFor();
  assert.ok([0,1,2,3,4,5,6].map(n=>fr[`bond${n}`]).includes((await page.locator('.journey__bond > span:last-child').textContent()).trim()));
  assert.equal(await page.getByRole('button',{name:fr.retry,exact:true}).evaluate(el=>el.__bzTip),fr.retryTip);
  await page.getByRole('button',{name:fr.tabActivities,exact:true}).click();
  const explore=page.getByRole('button',{name:fr.actExplore});
  assert.equal(await explore.isDisabled(),true,'not before the scene starts');
  assert.equal(await explore.evaluate(el=>el.__bzTip),fr.startScene);
  // An activity a single heart opens says so in the singular.
  assert.ok((await page.getByRole('button',{name:fr.actPractice}).textContent()).trim().endsWith(fr.requiresHearts.split('|')[0].trim().replace('{hearts}','1')));
  await page.evaluate(()=>{window.failStory=false;window.state.editable=false;});
  await explore.click();
  assert.equal(await page.evaluate(()=>window.actions.at(-1)),fr.doExplore);
  await page.evaluate(()=>window.i18n.setLocale('en'));
  assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
