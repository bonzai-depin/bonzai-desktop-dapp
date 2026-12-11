import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
import { roleplayPanelMessages } from '../src/i18n/roleplay-panels.js';
import { roleplayScenarioMessages } from '../src/i18n/roleplay-scenarios.js';
import { sceneChapter } from '../src/services/roleplayJourney.js';
import { DEFAULT_SCENARIOS } from '../src/skills/flagship.js';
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

// A quest the story gives is product copy: in French, a built-in scene's chapter, quests, activities, the quest a
// Continue sends and the memory it leaves read in French, while the story and the model keep the English. An owner's
// own activity stays in their words, and a chapter the model personalized is shown as it wrote it.
test('a built-in scene’s quests and memories read in the owner’s language, and the story keeps the English', { skip: !url, timeout: 90000 }, async () => {
 const browser = await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}));
 try {
  const page = await browser.newPage({viewport:{width:1280,height:950}}); page.setDefaultTimeout(10000); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  const evidence=JSON.stringify({complete:true,evidence:[{role:'user',quote:'I move the sculpture into the new alcove.'},{role:'assistant',quote:'We adjust the lights and the sculpture fits beautifully.'}],memory:'We found a place for the sculpture.'});
  await page.route('**/src/skills/flagship.js*',r=>r.fulfill({contentType:'application/javascript',body:`export async function generateRoleplayStory(prompt){if(prompt.startsWith('Design'))return JSON.stringify({quests:Array.from({length:18},(_,i)=>({title:'Quête '+(i+1),objective:'Un objectif que le modèle a écrit pour cette scène.'}))});return ${JSON.stringify(evidence)}}`}));
  await page.route(url+'/',r=>r.fulfill({contentType:'text/html',body:'<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;padding:16px;background:var(--bz-canvas);color:var(--bz-fg)"><div id="fixture"></div></body></html>'}));
  const builtIn=DEFAULT_SCENARIOS.find(s=>s.id==='art_gallery_after_dark');
  const scene={id:builtIn.id,name:builtIn.name,description:builtIn.description,metadata:{activities:builtIn.metadata.activities,narrativeHooks:builtIn.metadata.narrativeHooks}};
  const companion={id:'sakura',name:'Sakura',personality:'Curious researcher'};
  await page.goto(url);
  await page.evaluate(async({servedDeps,scene,companion})=>{
   const {createApp,h,reactive,ref}=await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);const {default:Journey}=await import('/src/components/roleplay/RelationshipJourney.vue');const compiled=await(await fetch('/src/components/roleplay/RelationshipJourney.vue')).text();const {i18n}=await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);window.i18n=i18n;const {vTip}=await import('/src/services/guide/tooltip.js');
   i18n.setLocale('fr');
   window.state=reactive({companion,scene,editable:true,trackId:undefined});window.actions=[];
   createApp({setup(){const panel=ref(null);window.panel=panel;return()=>h(Journey,{...window.state,ref:panel,'onSelect-track':id=>{window.state.trackId=id},onAction:text=>window.actions.push(text)})}}).directive('tip',vTip).mount('#fixture');
  }, {servedDeps:await servedDepsVersion(url),scene,companion});
  // The quests as the service words them with the French rows, the scene's own French and its English past the hooks the journey shows.
  const fill=(text,params={})=>text.replace(/\{(\w+)\}/g,(hole,name)=>params[name]??hole);
  const say=(key,params)=>fill(fr[key],params);
  const frScene=roleplayScenarioMessages.fr.roleplayScenarios[scene.id];
  const french=sceneChapter({...scene,name:frScene.name,description:frScene.description,metadata:{activities:[frScene.activity0,frScene.activity1,frScene.activity2,...scene.metadata.activities.slice(3)],narrativeHooks:[frScene.hook0,frScene.hook1,...scene.metadata.narrativeHooks.slice(2)]}},companion,say);
  const english=sceneChapter(scene,companion);
  const quests=()=>page.locator('.journey__quests li').evaluateAll(items=>items.map(li=>[li.querySelector('strong').textContent,li.querySelector('p').textContent]));
  await page.getByRole('heading',{name:frScene.name,exact:true}).waitFor();
  assert.equal(french.quests[0].title,'Un objectif commun (L’installation de minuit)');
  assert.equal(french.quests[1].title,'Mise en séquence des œuvres');
  assert.deepEqual(await quests(),french.quests.map(q=>[q.title,q.objective]));
  assert.ok(french.quests.every((q,i)=>q.objective!==english.quests[i].objective),'every objective is in French');
  assert.match(french.quests[2].objective,new RegExp(frScene.hook0));
  await page.getByRole('button',{name:fr.tabActivities,exact:true}).click();
  for(const name of [frScene.activity0,frScene.activity1,frScene.activity2]) await page.getByRole('button',{name}).waitFor();
  // Continue says the quest in the owner's words; the story the model reads keeps the English quest.
  await page.evaluate(()=>{window.state.editable=false;});
  await page.getByRole('button',{name:fr.tabQuests,exact:true}).click();
  await page.getByRole('button',{name:fr.continue,exact:true}).click();
  assert.equal(await page.evaluate(()=>window.actions.at(-1)),fill(fr.questAction,{objective:french.quests[0].objective}));
  const story=await page.evaluate(()=>window.panel.value.context());
  assert.ok(story.includes(`Current quest: ${english.quests[0].title}: ${english.quests[0].objective}`),story);
  assert.ok(!story.includes(frScene.name),'the model reads the English scene');
  // The finished quest and the memory it leaves are named in French; what the model wrote stays as written.
  await page.evaluate(async()=>{await window.panel.value.recordTurn('I move the sculpture into the new alcove.','We adjust the lights and the sculpture fits beautifully.','t1');await window.panel.value.recordTurn('I move the sculpture into the new alcove.','We adjust the lights and the sculpture fits beautifully.','t2');});
  await page.getByRole('status').filter({hasText:fill(fr.questDone,{title:french.quests[0].title})}).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('roleplayJourneysV1')).tracks[0].journal[0].title),english.quests[0].title,'the track keeps the English');
  await page.getByRole('button',{name:fr.tabMemories,exact:true}).click();
  const memory=()=>page.locator('.journey__memories li').first().evaluate(li=>[...li.children].map(el=>el.textContent));
  assert.deepEqual(await memory(),[french.quests[0].title,'We found a place for the sculpture.',frScene.name]);
  // An owner's scene keeps its own words inside the French sentence; a personalized chapter is shown as the model wrote it.
  await page.evaluate(()=>{window.state.scene={id:'atelier',name:'Atelier Lune',metadata:{activities:['tissage'],narrativeHooks:['Le fil casse']}};});
  await page.getByRole('button',{name:fr.tabQuests,exact:true}).click();
  await page.getByRole('heading',{name:'Atelier Lune',exact:true}).waitFor();
  const own=await quests();
  assert.deepEqual(own[1],['Tissage',fill(fr.questDiscoveryGoal,{activity:'tissage'})]);
  assert.equal(own[2][1],fill(fr.questChallengeGoal,{hook:'Le fil casse'}));
  await page.getByRole('button',{name:fr.personalize,exact:true}).click();
  await page.getByRole('status').filter({hasText:fr.personalized}).waitFor();
  assert.deepEqual((await quests()).slice(0,2),[['Quête 1','Un objectif que le modèle a écrit pour cette scène.'],['Quête 2','Un objectif que le modèle a écrit pour cette scène.']]);
  // The other scene's memory still reads in French, and back in English it is the story's own words.
  await page.getByRole('button',{name:fr.tabMemories,exact:true}).click();
  assert.deepEqual(await memory(),[french.quests[0].title,'We found a place for the sculpture.',frScene.name]);
  await page.evaluate(()=>window.i18n.setLocale('en'));
  await page.getByText(english.quests[0].title,{exact:true}).waitFor();
  assert.deepEqual(await memory(),[english.quests[0].title,'We found a place for the sculpture.',scene.name]);
  assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
