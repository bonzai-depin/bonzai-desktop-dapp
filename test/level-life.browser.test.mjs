import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// What ground carries and what lives in a level, as the viewer shows them: run against the renderer dev server
// (BONZAI_UI_URL), in a real browser, on the GLSL renderer and on the node renderer where the machine has one.
const url=process.env.BONZAI_UI_URL;
const M=(c,r=.95)=>`new THREE.MeshStandardMaterial({color:${c},roughness:${r}})`;
// A level as a model writes one that knows the engine: every ground from MAT.surface, a flat disc for a pond, a sheet for the sea.
const valley=`setObjectInfo({title:'Lake meadow',description:'A meadow with a pond, by the sea'});root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(120,3,100),MAT.surface('grass'));ground.name='terrain';ground.position.set(0,-1.5,0);root.add(ground);
 const shore=new THREE.Mesh(new THREE.BoxGeometry(40,2.6,100),MAT.surface('sand'));shore.name='shore';shore.position.set(78,-1.6,0);root.add(shore);
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(420,420),new THREE.MeshStandardMaterial({color:0x2a6f9a,roughness:.2,transparent:true,opacity:.85}));sea.name='sea';sea.rotation.x=-Math.PI/2;sea.position.set(0,-1.2,0);root.add(sea);
 const pond=new THREE.Mesh(new THREE.CircleGeometry(7,40),new THREE.MeshStandardMaterial({color:0x3a7fa8,roughness:.15,transparent:true,opacity:.8}));pond.name='pond';pond.rotation.x=-Math.PI/2;pond.position.set(20,.05,-10);root.add(pond);
 const hut=new THREE.Mesh(new THREE.BoxGeometry(6,4,5),${M('0xb9a58a')});hut.name='hut';hut.position.set(-10,2,10);root.add(hut);
 root.add(H.trees('broadleaf',[[-40,0,20],[-30,0,-22],[10,0,36]],{height:8}));
 root.userData.entry={x:0,y:1.7,z:30};`;
const played=`${valley}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),${M('0xd94f3a')});hero.position.set(0,.85,20);root.add(hero);
 const session=GAME.create({title:'Across the meadow',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});
 session.ground(.85);session.solid('ground',ground);session.player(hero,{speed:6,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),${M('0xf2d9c4')});shell.position.set(-40,1.1,35);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;
// One thing shown as an object, which holds a patch of ground and a pool.
const diorama=`setObjectInfo({title:'Diorama',description:'A tree on a patch of grass'});
 const base=new THREE.Mesh(new THREE.CylinderGeometry(3,3,.4,48),MAT.surface('grass'));base.name='grass_ground';base.position.y=-.2;root.add(base);
 root.add(H.trees('broadleaf',[[0,0,0]],{height:3}));`;
// One thing with no ground at all.
const lamp=`setObjectInfo({title:'Desk lamp',description:'A lamp'});
 const foot=new THREE.Mesh(new THREE.CylinderGeometry(.5,.55,.08,32),${M('0x2f6f3a',.6)});foot.name='base';root.add(foot);
 const arm=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,1.4,16),${M('0x333333',.4)});arm.position.y=.7;root.add(arm);`;
// A hall under the ground: its floor is earth, and it is still indoors.
const cave=`setObjectInfo({title:'Cavern',description:'A cave'});root.userData.worldScale=true;root.userData.atmosphere='cave';
 const floor=new THREE.Mesh(new THREE.BoxGeometry(60,2,60),MAT.surface('dirt'));floor.name='cave_ground';floor.position.y=-1;root.add(floor);
 const pool=new THREE.Mesh(new THREE.CircleGeometry(5,32),new THREE.MeshStandardMaterial({color:0x2a5f7a,roughness:.15,transparent:true,opacity:.8}));pool.name='pool';pool.rotation.x=-Math.PI/2;pool.position.set(10,.05,0);root.add(pool);
 const wall=new THREE.Mesh(new THREE.BoxGeometry(60,12,2),${M('0x555049')});wall.name='wall';wall.position.set(0,6,-30);root.add(wall);`;

const launch=()=>chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-webgpu']}).then((browser) => guardLocalServers(browser));
async function open(browser,graphics){
 const page=await browser.newPage({viewport:{width:1280,height:800}});page.problems=[];
 page.on('pageerror',e=>page.problems.push(e.message));page.on('console',m=>{if((m.type()==='error'&&/shader|GLSL|WebGL|WGSL|NaN/i.test(m.text()))||/update callback disabled/.test(m.text()))page.problems.push(m.text().slice(0,400));});
 await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 await page.goto(`${url}/src/assets/tokens.css`);
 await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
 await page.evaluate(async graphics=>{
  const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
  const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
  window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
  window.viewer=createApp(Viewer,{enablePhysics:false,graphics}).mount('#app');
  const places=lot=>{const m=new lot.matrix.constructor(),all=[];for(let i=0;i<lot.count;i++){lot.getMatrixAt(i,m);const e=m.clone().premultiply(lot.matrixWorld).elements;all.push([e[12],e[13],e[14]]);}return all;};
  // What the engine added to a scene, by who added it: { cover: { flowers: n, … }, wildlife: { fish: n, … }, dust: n }.
  window.life=()=>{
   const v=window.viewer,root=v.scene.getObjectByName('GeneratedObject'),found={cover:{},wildlife:{},dust:0,ground:{},draws:0};
   root.traverse(n=>{if(n.isMesh&&n.userData.groundFrom)found.ground[n.name]=[n.userData.groundFrom,n.material.name];});
   for(const lot of root.getObjectByName('ground_cover')?.children??[])found.cover[lot.name]=(found.cover[lot.name]??0)+lot.count;
   const wild=root.getObjectByName('wildlife');found.marked=[root.getObjectByName('ground_cover')?.userData.generatedBy??null,wild?.userData.generatedBy??null];
   for(const lot of wild?.children??[]){found.wildlife[lot.name]=lot.count;found.draws++;}
   const motes=root.getObjectByName('air_motes');found.dust=motes?.geometry.attributes.position.count??0;found.motes=motes?.userData.motes??null;
   return found;
  };
  window.where=()=>{const out={},wild=window.viewer.scene.getObjectByName('GeneratedObject').getObjectByName('wildlife');for(const lot of wild?.children??[])out[lot.name]=places(lot);
   const motes=window.viewer.scene.getObjectByName('GeneratedObject').getObjectByName('air_motes');if(motes){const at=motes.geometry.attributes.position;out.motes=Array.from({length:Math.min(40,at.count)},(_,i)=>[at.getX(i),at.getY(i),at.getZ(i)]);}return out;};
  window.build=async(code,brief,kind='level')=>{const v=window.viewer;v.describeScene(brief);await v.applyModuleCode(window.normalize(code),'replace',{kind});return {backend:v.backend,...window.life()};};
 },graphics);
 await page.waitForFunction(()=>window.viewer?.isReady,{timeout:60000});
 return page;
}
const far=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
// A level's first seconds on the node renderer go to building its shaders, and no picture is drawn in them: whether
// anything moves is asked once twenty pictures have come one after another.
const flowing=page=>page.evaluate(()=>new Promise(done=>{let last=performance.now(),run=0;const tick=()=>{const now=performance.now();run=now-last<120?run+1:0;last=now;if(run>=20)done();else requestAnimationFrame(tick);};requestAnimationFrame(tick);}));

test('ground drawn by a scene carries plants, the air over it dust, and the level its animals, which move',{skip:!url,timeout:420000},async t=>{
 const browser=await launch();
 try {
  for(const graphics of ['webgl','webgpu']){
   const page=await open(browser,graphics);
   if(graphics==='webgpu'&&!await page.evaluate(async()=>!!(navigator.gpu&&await navigator.gpu.requestAdapter().catch(()=>null)))){t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried');continue;}
   const level=await page.evaluate(code=>window.build(code,'A meadow with a pond by the sea'),valley);
   assert.equal(level.backend,graphics);
   // The ground the scene drew with MAT.surface is ground: it wears its photograph, and is known for what it is.
   assert.deepEqual(level.ground.terrain,['grass','scanned:leafy_grass'],JSON.stringify(level.ground));assert.equal(level.ground.shore[0],'sand');
   // So it grows what belongs on it: grass and stones as before, and flowers, ferns, reeds round the pond, shells on the sand.
   assert.ok(level.cover.grass>2000&&level.cover.stones>100,JSON.stringify(level.cover));
   assert.ok(level.cover.flowers>200&&level.cover.ferns>10&&level.cover.reeds>30&&level.cover.shells>50&&level.cover.twigs>10,`${graphics}: ${JSON.stringify(level.cover)}`);
   assert.deepEqual(level.marked,['cover','wildlife']);
   // The air over it carries pollen.
   assert.equal(level.dust,420);assert.equal(level.motes,'pollen');
   // And it is lived in: fish in the water, animals on the meadow, birds over it. A breed is its body and what moves
   // on it (legs, a head that grazes, a tail, wings), so a dozen breeds are two dozen draws and no more.
   for(const kind of ['fish','rabbit','fox','deer','butterfly','bird','gull'])assert.ok(level.wildlife[kind]>=1,`${graphics}: no ${kind} in ${JSON.stringify(level.wildlife)}`);
   assert.ok(level.draws<=28,`${level.draws} draws of wildlife`);
   // Between two looks a second apart, they have moved, and so has the air round whoever stands in the meadow.
   await page.evaluate(()=>{const v=window.viewer;v.controls.enabled=false;v.camera.position.set(6,2.2,34);v.camera.lookAt(0,1,10);});await flowing(page);
   const before=await page.evaluate(()=>window.where());await page.waitForTimeout(1100);const after=await page.evaluate(()=>window.where());
   for(const kind of ['fish','bird','gull','butterfly','fish_tails','bird_wings'])assert.ok(Math.max(...before[kind].map((at,i)=>far(at,after[kind][i])))>.05,`${graphics}: ${kind} stood still`);
   assert.ok(['rabbit','fox','deer'].some(kind=>Math.max(...before[kind].map((at,i)=>far(at,after[kind][i])))>.05),`${graphics}: nothing on the ground moved`);
   assert.ok(before.motes.some((at,i)=>at[1]>-1e5&&far(at,after.motes[i])>.005&&far(at,after.motes[i])<3),`${graphics}: the air stood still`);
   for(const [kind,places] of Object.entries(after))for(const at of places)assert.ok(at.every(Number.isFinite),`${kind} is nowhere`);
   // Fish are in water: the pond or the sea, never over the meadow.
   for(const at of after.fish)assert.ok(Math.hypot(at[0]-20,at[2]+10)<7.2||Math.abs(at[0])>60||Math.abs(at[2])>50||at[1]<-1.2,`a fish on dry land at ${at.map(n=>n.toFixed(1))}`);
   // A frame is drawn with all of it, and nothing fails doing so.
   assert.ok((await page.screenshot()).length>20000);

   // A game is lived in the same way, and none of it gets in the way of playing.
   const game=await page.evaluate(async code=>{const made=await window.build(code,'A meadow with a pond by the sea','game');const session=window.viewer._activeEngine.GAME.active;return {...made,phase:session.phase,solids:[...session.solids.keys()],actors:[...session.actors.keys()]};},played);
   assert.ok(game.cover.flowers>200&&game.wildlife.rabbit>=1&&game.wildlife.bird>=4&&game.dust===420,`${graphics}: ${JSON.stringify([game.cover,game.wildlife,game.dust])}`);
   assert.deepEqual(game.solids,['ground']);assert.deepEqual(game.actors.sort(),['player','shell'],'no animal is a piece of the game');
   await flowing(page);
   const a=await page.evaluate(()=>window.where());await page.waitForTimeout(700);const b=await page.evaluate(()=>window.where());
   assert.ok(Math.max(...a.bird.map((at,i)=>far(at,b.bird[i])))>.05,`${graphics}: the birds of a game stood still`);

   // An object that holds a patch of ground has what a patch that size carries; one that holds none is left as it is.
   const patch=await page.evaluate(code=>window.build(code,'A tree on a patch of grass','object'),diorama);
   assert.equal(patch.ground.grass_ground?.[0],'grass',JSON.stringify(patch.ground));
   assert.ok(patch.cover.grass>10&&patch.cover.grass<400,`${graphics}: ${JSON.stringify(patch.cover)}`);
   assert.equal(patch.dust,0,'a thing on a bench has no weather of its own');assert.ok(!patch.wildlife.deer&&!patch.wildlife.fox&&!patch.wildlife.bird,JSON.stringify(patch.wildlife));
   const thing=await page.evaluate(code=>window.build(code,'A desk lamp','object'),lamp);
   assert.deepEqual([thing.cover,thing.wildlife,thing.dust],[{},{},0],'a lamp with a green foot is a lamp');

   // Indoors nothing grows, nothing lives and nothing hangs in the air, whatever the floor was drawn with.
   const hall=await page.evaluate(code=>window.build(code,'A cave with a pool'),cave);
   assert.deepEqual([hall.cover,hall.wildlife,hall.dust],[{},{},0],JSON.stringify(hall));
   assert.deepEqual(page.problems,[],graphics);
   await page.close();
  }
 } finally { await browser.close(); }
});
