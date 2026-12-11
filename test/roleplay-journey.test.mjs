import test from 'node:test';
import assert from 'node:assert/strict';
import { newTrack, sceneChapter, reduceJourney, hearts, journeyContext, validateQuestPlan, loadJourneys, saveJourney, importJourneys, expandSceneChapter, validateJourney } from '../src/services/roleplayJourney.js';
const companion = { id: 'sakura', name: 'Sakura', personality: 'Curious, creative' };
const scene = { id: 'gallery', name: 'Midnight gallery', metadata: { activities: ['lighting tests', 'an exhibition'], narrativeHooks: ['A sculpture does not fit'] } };
function track() { const t = newTrack('sakura', 'Our story', 'one'); t.scenes.gallery = sceneChapter(scene, companion); return t; }
function turns(t, suffix = '') { for (let i = 0; i < 2; i++) t = reduceJourney(t, { type: 'turn', sceneId: 'gallery', id: `turn${suffix}${i}`, user: 'I move the sculpture into the new alcove.', assistant: 'We adjust the lights and the sculpture fits beautifully.' }); return t; }
function completion(id = 'arrival') { return { type: 'complete', id: `q:${id}`, sceneId: 'gallery', questId: id, evidence: [{role:'user',quote:'I move the sculpture into the new alcove.'},{role:'assistant',quote:'We adjust the lights and the sculpture fits beautifully.'}], memory:'We found a place for the sculpture.' }; }
test('scene objectives use its real activities and hooks', () => { const c = sceneChapter(scene, companion); assert.match(c.quests[1].objective,/lighting tests/); assert.match(c.quests[2].objective,/sculpture does not fit/); assert.equal(c.quests.length,18); });
test('chatting alone earns nothing, grounded completion rewards once', () => { let t=turns(track()); assert.equal(t.points,0); t=reduceJourney(t,completion()); assert.equal(t.points,15); assert.equal(t.coins,undefined); assert.deepEqual(reduceJourney(t,completion()),t); assert.equal(t.journal.length,1); });
test('unearned, out-of-order, fabricated, or reused evidence cannot unlock quests', () => { assert.throws(()=>reduceJourney(track(),completion())); let t=turns(track()); assert.throws(()=>reduceJourney(t,completion('challenge'))); const bad=completion();bad.evidence[0].quote='I did a completely different thing.';assert.throws(()=>reduceJourney(t,bad));t=reduceJourney(t,completion());assert.throws(()=>reduceJourney(t,completion('discovery'))); });
test('retired gift actions cannot award bond or spend saved currency',()=>{const t={...track(),coins:30,inventory:{tea:1}};for(const type of ['buy','give'])assert.throws(()=>reduceJourney(t,{type,id:type,sceneId:'gallery',giftId:'tea'}),/Unknown journey action/);assert.equal(t.points,0);assert.equal(t.coins,30);});
test('all six hearts are reachable, carry across scenes, fresh tracks are isolated',()=>{let t=track();for(let i=0;i<6;i++){t=turns(t,String(i));t=reduceJourney(t,completion(t.scenes.gallery.quests[i].id));}assert.equal(t.points,90);assert.equal(hearts(t),3);t.scenes.kitchen=sceneChapter({id:'kitchen',name:'Kitchen'},companion);assert.match(journeyContext(t,'kitchen'),/sculpture/);assert.equal(hearts({...t,points:280}),6);assert.equal(hearts({...t,points:900}),6);const fresh=newTrack('sakura','New story','two');assert.equal(hearts(fresh),0);assert.equal(fresh.journal.length,0);assert.equal(t.journal.length,6);});
test('model plans cannot alter reward amounts or inject arbitrary quest ids',()=>{const fallback=sceneChapter(scene,companion);const raw=JSON.stringify({quests:fallback.quests.map(q=>({...q,points:999,coins:999,id:'cheat'}))});const c=validateQuestPlan(raw,fallback);assert.equal(c.quests[0].points,15);assert.equal(c.quests[0].id,'arrival');assert.throws(()=>validateQuestPlan('{"quests":[]}',fallback));});
test('local journal persists all tracks and rejects corrupt data without overwrite',async()=>{const data=new Map();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};await Promise.all([saveJourney(track()),saveJourney(newTrack('other','Another','two'))]);assert.equal((await loadJourneys()).tracks.length,2);data.set('roleplayJourneysV1','{"version":99}');await assert.rejects(()=>saveJourney(track()));assert.equal(data.get('roleplayJourneysV1'),'{"version":99}');delete globalThis.localStorage;});

test('session journal imports preserve existing progress and reject altered rewards', async()=>{const data=new Map();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};const existing=turns(track());await saveJourney(existing);await importJourneys([track()]);assert.equal((await loadJourneys()).tracks[0].scenes.gallery.turns.length,2);const bad=track();bad.id='bad';bad.scenes.gallery.quests[0].points=999;await assert.rejects(()=>importJourneys([bad]));assert.equal((await loadJourneys()).tracks.length,1);delete globalThis.localStorage;});

test('existing chapters gain twelve quests without changing earned progress or personalized originals', () => {
 const t=reduceJourney(turns(track()),completion());
 const legacy={...t.scenes.gallery,quests:t.scenes.gallery.quests.slice(0,6)};
 const upgraded=expandSceneChapter(legacy,scene,companion);
 assert.equal(upgraded.quests.length,18);
 assert.deepEqual(upgraded.quests.slice(0,6),legacy.quests);
 assert.deepEqual(upgraded.completed,legacy.completed);
 assert.equal(new Set(upgraded.quests.map(q=>q.id)).size,18);
 assert.deepEqual(expandSceneChapter(upgraded,scene,companion),upgraded);
 validateJourney({...t,scenes:{gallery:legacy}});
 validateJourney({...t,scenes:{gallery:upgraded}});
});

test('a scene’s quests are worded from the catalog: the English is the story’s own, and each language words the same quests', async () => {
 const { roleplayPanelMessages } = await import('../src/i18n/roleplay-panels.js');
 const english = sceneChapter(scene, companion);
 // Saved chapters keep matching what a new one says, so the panel can tell a quest still in its own words.
 assert.equal(english.quests[0].title, 'A shared purpose in Midnight gallery');
 assert.equal(english.quests[10].objective, 'Respond together to this new complication: your first solution no longer works under changed conditions. Try a different approach and show its outcome.');
 for (const [locale, { roleplayJourney }] of Object.entries(roleplayPanelMessages)) {
  const say = (key, params = {}) => roleplayJourney[key].replace(/\{(\w+)\}/g, (hole, name) => params[name] ?? hole);
  const read = sceneChapter(scene, companion, say);
  assert.deepEqual(read.quests.map(q => [q.id, q.points]), english.quests.map(q => [q.id, q.points]), locale);
  for (const q of read.quests) assert.ok(!/\{\w+\}/.test(q.title + q.objective), `${locale} ${q.id} fills every hole`);
  if (locale !== 'en') assert.ok(read.quests.every((q, i) => q.objective !== english.quests[i].objective), `${locale} words every objective`);
  // An activity and a hook the owner wrote stay in their words inside the sentence.
  assert.match(read.quests[1].objective, /lighting tests/, locale);
  assert.match(read.quests[2].objective, /A sculpture does not fit/, locale);
 }
});
