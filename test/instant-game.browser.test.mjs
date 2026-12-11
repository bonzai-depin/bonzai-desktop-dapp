import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// The real Generative3D view and WebGL viewer with only the Electron bridge replaced.
// No model is installed in this bridge: every step must work without inference.
async function mount(browser,viewport){
 const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 await page.goto(`${url}/src/assets/tokens.css`);
 await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/page-layout.css"></head><body><div id="app"></div></body></html>');
 await page.evaluate(async()=>{
  const source=await fetch('/src/components/Generative3D.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
  const {createApp}=await import(runtime);const {default:Component}=await import('/src/components/Generative3D.vue');const {createI18nPlugin}=await import('/src/i18n/index.js');
  window.saved={};window.chatCalls=0;
  window.electronAPI={store:{get:async(k,f)=>window.saved[k]??f,set:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v));}},checkModel:async()=>false,loadModel:async()=>({success:false}),resetChat:async()=>{},chat:async()=>{window.chatCalls++;return '';}};
  window.app=createApp(Component).use(createI18nPlugin());window.vm=window.app.mount('#app');
 });
 await page.waitForFunction(()=>window.vm.threeViewer?.isReady&&window.vm.threeViewer.scene.getObjectByName('GeneratedObject'),{timeout:60000});
 return {page,errors};
}
const game=page=>page.evaluate(()=>{const g=window.vm.threeViewer._activeEngine?.GAME?.active;if(!g)return null;const p=g.actors.get('player').object.position;return{phase:g.phase,score:g.state.score,health:g.state.health,solids:g.solids.size,x:p.x,y:p.y,z:p.z,level:g.activeLevelId};});

test('one click builds a playable game without a model, and it can then be edited and extended by hand',{skip:!url,timeout:240000},async t=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try{
  const {page,errors}=await mount(browser,{width:1440,height:1000});
  await page.getByRole('button',{name:'Game',exact:true}).click();
  // The brief stays editable although the code model is missing.
  await page.locator('textarea').first().fill('a haunted castle dungeon');
  assert.equal(await page.getByRole('button',{name:'Generate game',exact:true}).isDisabled(),true);
  const tally=()=>page.evaluate(()=>({backend:window.vm.threeViewer.backend,...window.vm.threeViewer.shaderTally()}));
  const had=await tally(),started=Date.now();
  await page.getByRole('button',{name:'Build and play',exact:true}).click();
  // Playable is when the game runs and the viewer has stopped preparing it: on WebGPU every surface is built before
  // play (the first capture of the level's light, then a look round), behind a notice, so that none is built during it.
  await page.waitForFunction(()=>{const v=window.vm.threeViewer;return window.vm.isPlaytesting&&v._activeEngine?.GAME?.active?.phase==='running'&&!v.isPreparing&&!(v._probeDue>0);},{timeout:90000});
  const elapsed=Date.now()-started;
  // Seconds, not the minutes a model-written game takes: about four on WebGPU at High on Apple silicon, where it was
  // thirteen to eighteen while every material was a shader of its own. The limit leaves a loaded machine twice that.
  assert.ok(elapsed<10000,`click to playable took ${elapsed} ms`);
  // On WebGPU that wait is the node renderer building shaders. Surfaces dressed alike are one shader (gen3d/gpu.js):
  // this dungeon was 345 of them, a tenth of a second each, and is 130 to 190, a few hundredths of a second each.
  const has=await tally(),built={backend:has.backend,count:has.built-had.built,ms:Math.round(has.ms-had.ms)};
  t.diagnostic(`playable ${elapsed} ms after the click on ${built.backend}${built.backend==='webgpu'?`: ${built.count} shaders built in ${built.ms} ms`:''}`);
  if(built.backend==='webgpu'){
   assert.ok(built.count<=230,`${built.count} shaders were built before play`);
   assert.ok(built.ms<5000,`building shaders took ${built.ms} ms before play`);
  }
  assert.equal(await page.locator('.loading-overlay').count(),0,'the notice is taken down when play starts');
  assert.equal(await page.evaluate(()=>window.chatCalls),0,'no inference call is made');
  const start=await game(page);
  assert.ok(start.solids>=20);
  assert.equal(await page.evaluate(()=>window.vm.gameProject.instant.blueprint.theme),'dungeon');
  assert.equal(await page.evaluate(()=>['ground','grid'].some(key=>window.vm.threeViewer._sceneObjects.get(key)?.visible)),false,'the display floor must not show through the level');
  assert.ok((await page.locator('.bonzai-game-hud').boundingBox()).y>=(await page.locator('.playtest-bar').boundingBox()).y+(await page.locator('.playtest-bar').boundingBox()).height-1,'the HUD is not covered by the playtest bar');

  // Real keyboard input: walk until a wall stops the player, then jump.
  await page.locator('.viewer-wrapper canvas').first().click({position:{x:500,y:400}});
  // The first seconds of play are watched: what a lamp casts, and how long each frame took to come.
  await page.evaluate(()=>{const v=window.vm.threeViewer,lamps=()=>{const out=[];v.scene.traverse(n=>{if(n.isPointLight||n.isSpotLight)out.push(n.castShadow?1:0);});return out.join('');};
   const seen=window.firstSeconds={frames:0,longest:0,lamps:lamps(),changed:0,backend:v.backend};let last=performance.now();
   const tick=()=>{if(seen.over)return;const now=performance.now();seen.frames++;seen.longest=Math.max(seen.longest,now-last);last=now;if(lamps()!==seen.lamps){seen.changed++;seen.lamps=lamps();}requestAnimationFrame(tick);};requestAnimationFrame(tick);});
  await page.keyboard.down('KeyA');await page.waitForTimeout(9000);await page.keyboard.up('KeyA');
  const first=await page.evaluate(()=>{window.firstSeconds.over=true;return{...window.firstSeconds,budget:window.vm.threeViewer.shadowBudget?.()};});
  // A game is played from its first second. A surface built by the renderer in play holds a frame for a tenth of a
  // second, a level's worth of them for seconds: this walk once drew fifty frames, some of them two seconds apart.
  assert.ok(first.frames>=200,`${first.frames} frames were drawn in the first nine seconds on ${first.backend}`);
  assert.ok(first.longest<600,`a frame took ${Math.round(first.longest)} ms to come on ${first.backend}`);
  // A lamp given its shadow, or losing it, once play has started has every lit surface built again.
  assert.equal(first.changed,0,'the lamps that cast shadows changed during play');
  if(first.backend==='webgpu')assert.equal(first.budget?.settled,true,'the shadows were not shared out before play');
  const walked=await game(page);
  assert.ok(walked.x<start.x-1,'the player moved');
  assert.equal(await page.evaluate(()=>{const g=window.vm.threeViewer._activeEngine.GAME.active,p=g.actors.get('player').object.position;return [...g.solids.values()].some(s=>p.x>s.bounds.min.x&&p.x<s.bounds.max.x&&p.z>s.bounds.min.z&&p.z<s.bounds.max.z);}),false,'the player is not inside a wall');
  assert.ok(Math.abs(walked.x)<26,'the player is still inside the map');
  await page.keyboard.press('Space');await page.waitForTimeout(220);
  assert.ok((await game(page)).y>0.4,'Space jumps');

  // Touching every crystal and the portal wins; R replays.
  await page.evaluate(async()=>{const g=window.vm.threeViewer._activeEngine.GAME.active,p=g.actors.get('player').object,level=window.vm.activeLevel,wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   for(const item of level.placements.filter(x=>x.role==='collectible')){p.position.set(item.position.x,item.position.y,item.position.z);await wait();}
   const goal=level.placements.find(x=>x.role==='goal');p.position.set(goal.position.x,goal.position.y,goal.position.z);await wait();});
  await page.waitForFunction(()=>window.vm.threeViewer._activeEngine.GAME.active.phase==='won');
  assert.match(await page.locator('.bonzai-game-hud__message').innerText(),/Press R/);
  await page.keyboard.press('KeyR');
  assert.equal((await game(page)).phase,'running');
  assert.equal((await game(page)).score,0);

  // Edit: the same project opens in the level editor with its pieces in the palette.
  await page.getByRole('button',{name:'Back to Build',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.isPlaytesting&&window.vm.editorRevision>0&&!window.vm.editorBusy);
  const before=await page.evaluate(()=>({crystals:window.vm.activeLevel.placements.filter(x=>x.role==='collectible').length,objects:window.vm.gameProject.objects.length}));
  await page.getByRole('button',{name:'Add game pieces',exact:true}).click();
  assert.ok(await page.evaluate(()=>window.vm.gameProject.objects.length)>before.objects);
  assert.equal(await page.getByRole('button',{name:'Add game pieces',exact:true}).count(),0,'pieces are offered once');
  await page.getByRole('button',{name:'Crystal',exact:true}).click();
  const box=await page.locator('.viewer-wrapper canvas').first().boundingBox();
  // An edit builds the level again and lights it again, and nothing moves while the node renderer builds its
  // surfaces: the longest wait for a frame is how long the editor stood still under the hand that placed the piece.
  await page.evaluate(()=>{const seen=window.editFrames={longest:0};let last=performance.now();
   const tick=()=>{if(seen.over)return;const now=performance.now();seen.longest=Math.max(seen.longest,now-last);last=now;requestAnimationFrame(tick);};requestAnimationFrame(tick);});
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await page.waitForFunction(count=>!window.vm.editorBusy&&window.vm.activeLevel.placements.filter(x=>x.role==='collectible').length===count+1,before.crystals);
  await page.waitForFunction(()=>!(window.vm.threeViewer._probeDue>0));
  await page.waitForTimeout(500);
  const stood=await page.evaluate(()=>{window.editFrames.over=true;return{longest:window.editFrames.longest,backend:window.vm.threeViewer.backend};});
  t.diagnostic(`placing a piece held the editor for ${Math.round(stood.longest)} ms at most on ${stood.backend}`);
  // It was ten seconds on WebGPU, a level's worth of shaders built twice over for the capture and once more for the eye.
  assert.ok(stood.longest<3000,`the editor stood still for ${Math.round(stood.longest)} ms after a piece was placed on ${stood.backend}`);
  // A hand-added rule, with no model call.
  await page.locator('.level-editor__tabs').getByRole('button',{name:'Rules & Goals'}).click();
  await page.locator('.game-rules__presets button').nth(2).click();
  await page.getByRole('button',{name:'Add objective',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.clearConditions.at(-1).type==='survive');
  assert.equal(await page.evaluate(()=>window.chatCalls),0);

  // Building again extends the project with a second level instead of replacing it.
  await page.getByRole('button',{name:'Generate',exact:true}).click();
  await page.getByRole('button',{name:'Game',exact:true}).click();
  await page.locator('textarea').first().fill('snowy forest');
  await page.getByLabel('Game rules').selectOption({label:'Reach the exit'});
  await page.getByRole('button',{name:'Build and play',exact:true}).click();
  await page.waitForFunction(()=>window.vm.isPlaytesting&&window.vm.gameProject.levels.length===2&&window.vm.threeViewer._activeEngine?.GAME?.active?.phase==='running',{timeout:60000});
  assert.equal(await page.evaluate(()=>window.vm.gameProject.title),'a haunted castle dungeon');
  assert.equal(await page.evaluate(()=>window.vm.gameProject.levels[1].clearConditions.map(c=>c.type).join()),'reach','the chosen rules are used');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('an instant level is built from the brief, saved to history and fits a narrow window',{skip:!url,timeout:120000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try{
  const {page,errors}=await mount(browser,{width:720,height:1000});
  await page.getByRole('button',{name:'Level',exact:true}).click();
  await page.locator('textarea').first().fill('petite forêt enneigée');
  await page.getByRole('button',{name:'Build level',exact:true}).click();
  await page.waitForFunction(()=>window.vm.instantStatus,{timeout:60000});
  const state=await page.evaluate(async()=>{const {inspectScene}=await import('/src/components/gen3d/sceneInspection.js');const v=window.vm.threeViewer,root=v.scene.getObjectByName('GeneratedObject'),report=inspectScene(root);
   return{status:window.vm.instantStatus,isLevel:v.isLevelScene,world:root.children.find(c=>c.userData.world)?.userData.world.blueprint,history:window.vm.objectInferences.map(i=>({kind:i.assetKind,model:i.model,thumb:!!i.thumbnail})),levels:window.vm.gameProject.levels.length,errors:report.errors,warnings:report.warnings,drawCalls:report.drawCalls,textured:report.texturedMeshes,overflow:document.documentElement.scrollWidth>innerWidth};});
  assert.match(state.status,/^Level built in \d+\.\d s/);
  assert.equal(state.isLevel,true);
  assert.deepEqual([state.world.theme,state.world.size],['snow','small']);
  assert.deepEqual(state.history,[{kind:'level',model:'instant',thumb:true}]);
  assert.equal(state.levels,1,'the level is available to the Build tab');
  assert.deepEqual([state.errors,state.warnings],[[],[]]);
  assert.ok(state.drawCalls<=24&&state.textured>=4,`${state.drawCalls} draw calls, ${state.textured} textured meshes with the real scanned materials`);
  assert.equal(state.overflow,false);
  assert.equal(await page.getByRole('button',{name:'Edit level',exact:true}).isVisible(),true);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
