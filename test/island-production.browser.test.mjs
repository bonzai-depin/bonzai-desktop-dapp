import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// The island a model writes when it means to be thorough, calling no helper: a floor of sand a hand under a blue sheet,
// a brown disc for land, thin boxes for paths, grey boxes for rocks, balls on sticks, and a blue disc laid on the ground for a pond.
const island=`setObjectInfo({title:'Quiet island',description:'A round island with a grove, a pond, a shelter, a ring of boulders and paths'});
 root.userData.worldScale=true;
 const seabed=new THREE.Mesh(new THREE.BoxGeometry(260,2,260),new THREE.MeshStandardMaterial({color:0xd9cfa8,roughness:1}));seabed.name='seabed';seabed.position.y=-1.06;root.add(seabed);
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(260,260),new THREE.MeshStandardMaterial({color:0x2a7fb8,roughness:.2,transparent:true,opacity:.85}));sea.name='sea';sea.rotation.x=-Math.PI/2;root.add(sea);
 const island=new THREE.Mesh(new THREE.CylinderGeometry(30,31,1.6,64),new THREE.MeshStandardMaterial({color:0x7a5a3a,roughness:.95}));island.name='island';island.position.y=.7;root.add(island);
 const top=1.5,pathMat=new THREE.MeshStandardMaterial({color:0x9a7a55,roughness:.9});
 for(const [x,z,w,d,turn] of [[0,6,2.4,26,0],[-6,-6,2.2,18,.7],[7,-7,2.2,18,-.6]]){const p=new THREE.Mesh(new THREE.BoxGeometry(w,.04,d),pathMat);p.name='path';p.position.set(x,top+.02,z);p.rotation.y=turn;root.add(p);}
 const rockMat=new THREE.MeshStandardMaterial({color:0x8a8478,roughness:.9});
 for(let i=0;i<18;i++){const a=i/18*Math.PI*2,r=new THREE.Mesh(new THREE.BoxGeometry(2.6,1.6,2),rockMat);r.name='rock_'+i;r.position.set(Math.cos(a)*27,top+.6,Math.sin(a)*27);r.rotation.set(.2,a,.15);r.scale.setScalar(.8+((i*37)%10)/14);root.add(r);}
 const trunkMat=new THREE.MeshStandardMaterial({color:0x6b4a2a}),leafMat=new THREE.MeshStandardMaterial({color:0x2f7f3a});
 for(const [x,z] of [[-12,-10],[-9,-13],[-14,-6],[-7,-9],[-11,-4],[-5,-13]]){const t=new THREE.Group(),a=new THREE.Mesh(new THREE.CylinderGeometry(.25,.35,3,8),trunkMat),b=new THREE.Mesh(new THREE.SphereGeometry(2,12,10),leafMat);a.position.y=1.5;b.position.y=4.2;t.add(a,b);t.position.set(x,top,z);root.add(t);}
 const pond=new THREE.Mesh(new THREE.CircleGeometry(4,40),new THREE.MeshStandardMaterial({color:0x35b5c4,roughness:.15,transparent:true,opacity:.8}));pond.name='pond';pond.rotation.x=-Math.PI/2;pond.position.set(-2,top+.03,-12);root.add(pond);
 const shelter=new THREE.Group();shelter.name='shelter';shelter.position.set(8,top,-14);
 for(const [x,z] of [[-2,-1.5],[2,-1.5],[-2,1.5],[2,1.5]]){const p=new THREE.Mesh(new THREE.BoxGeometry(.2,2.6,.2),trunkMat);p.position.set(x,1.3,z);shelter.add(p);}
 for(const s of [-1,1]){const r=new THREE.Mesh(new THREE.BoxGeometry(2.9,.1,4),new THREE.MeshStandardMaterial({color:0x6a4a3a}));r.name='roof';r.position.set(s*1.15,3,0);r.rotation.z=-s*.5;shelter.add(r);}
 root.add(shelter);
 const sign=new THREE.Mesh(new THREE.BoxGeometry(1.4,.7,.06),new THREE.MeshStandardMaterial({color:0xcfd4d8}));sign.name='sign';sign.position.set(10,top+1.3,10);root.add(sign);
 const post=new THREE.Mesh(new THREE.BoxGeometry(.1,1.3,.1),trunkMat);post.position.set(10,top+.65,10);root.add(post);
 root.userData.entry={x:0,y:top+1.7,z:18};`;
const game=`${island}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(0,top+1,18);root.add(hero);
 const session=GAME.create({title:'Island run',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});session.player(hero,{speed:5,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xf2d9c4}));shell.position.set(4,top+.3,14);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;
// A single object: a rock is what is itself called one; nothing here is a place to walk.
const cairn=`setObjectInfo({title:'Cairn',description:'A cairn of three stones on a slate'});
 const grey=new THREE.MeshStandardMaterial({color:0x8a8478,roughness:.9});
 const slate=new THREE.Mesh(new THREE.BoxGeometry(1.2,.06,1),new THREE.MeshStandardMaterial({color:0x4a4d52,roughness:.8}));slate.name='slate';slate.position.y=.03;root.add(slate);
 [[.5,.3,.45,.21],[.36,.24,.32,.48],[.22,.16,.2,.68]].forEach(([w,h,d,y],i)=>{const r=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),grey);r.name='rock_'+i;r.position.y=y;root.add(r);});
 const heap=new THREE.Group();heap.name='rocks';const block=new THREE.Mesh(new THREE.BoxGeometry(.2,.2,.2),grey);block.position.set(.45,.16,.3);heap.add(block);root.add(heap);`;
const instant=`setObjectInfo({title:'Island',description:'Island, medium'});
 root.userData.worldScale=true;
 root.add(await H.world({v:1,theme:'island',size:'medium',seed:11,title:'Island'},MAT));`;

test('an island written with stand-ins has an open sea, boulders and worked ground, as a level and a game; an object and a drawn style keep to their own rules',{skip:!url,timeout:240000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   const {waterUniforms}=await import('/src/components/gen3d/water.js');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
   const frames=count=>new Promise(resolve=>{const step=()=>--count>0?requestAnimationFrame(step):resolve();requestAnimationFrame(step);});
   // What a build is shown with, counted from the scene itself.
   window.shown=async(code,kind,brief='')=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(code),'replace',{kind});
    const root=v.scene.getObjectByName('GeneratedObject'),seen={horizon:0,retired:[],sea:null,pond:null,boulders:0,boxRocks:0,rockMaps:0,ground:[],paths:0,pathBoxes:0,tufts:0,stones:0,edging:0};
    root.traverse(n=>{
     if(n.userData.retired)seen.retired.push(`${n.name}:${n.userData.retired}`);
     if(n.name==='water_horizon')seen.horizon++;
     const u=n.isMesh&&n.name!=='water_horizon'?waterUniforms(n.material):null;
     if(u){const wide=n.geometry.boundingSphere?.radius>50;seen[wide?'sea':'pond']={bed:u.uWaterBed.value.w,shapes:u.uWaterTurns.value.filter(turn=>turn.z>0).length,radius:u.uWaterShapes.value[0].z};}
     if(n.isMesh&&n.geometry.userData?.rock&&n.userData.rockFrom){seen.boulders++;if(n.material.map)seen.rockMaps++;}
     if(n.isMesh&&n.visible&&/^rock_/.test(n.name)&&n.geometry.type==='BoxGeometry')seen.boxRocks++;
     if(n.userData.groundFrom)seen.ground.push(`${n.name}:${n.userData.groundFrom}`);
     if(n.userData.surfaceFrom==='path'&&n.geometry.userData?.path)seen.paths++;
     if(n.isMesh&&n.visible&&n.name==='path'&&n.geometry.type==='BoxGeometry')seen.pathBoxes++;
     if(n.isInstancedMesh&&n.parent?.name==='ground_cover')seen[n.name==='grass'?'tufts':'stones']+=n.count;
     if(n.parent?.name==='path_stones'&&n.isInstancedMesh)seen.edging+=n.count;
    });
    seen.waterPass=!!v._waterPass?.enabled;
    await frames(2);
    return seen;
   };
   // An orbiting camera pushed under the sea, a few frames later.
   window.dived=async()=>{const v=window.viewer;v.camera.position.set(60,-6,60);v.controls.target.set(0,1,0);await frames(4);return v.camera.position.y;};
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});

  const level=await page.evaluate(code=>window.shown(code,'level','A quiet island with a pond, boulders and paths'),island);
  // The sea: no pale square, no edge, shallows around the land.
  assert.deepEqual(level.retired.filter(entry=>entry.startsWith('seabed')),['seabed:seabed'],'the floor a hand under the surface is put out of sight');
  assert.equal(level.horizon,1,'the sea runs on to the horizon');
  assert.ok(level.waterPass);
  assert.ok(level.sea.bed>4&&level.sea.shapes===1,`sand shelves ${level.sea.bed} m out from the island`);
  assert.ok(Math.abs(level.sea.radius-30.94)<.1,`the shore is where the island meets the water: ${level.sea.radius}`);
  assert.ok(level.pond.bed<-.2,'the pond laid on the ground is deep in its middle');
  // Rocks: every grey box is a boulder of photographed stone.
  assert.equal(level.boulders,18); assert.equal(level.boxRocks,0); assert.equal(level.rockMaps,18);
  // Ground: earth under foot, things growing and lying on it, and paths worn into it.
  // Its own ground, and where it meets the open sea, a beach of sand.
  assert.deepEqual(level.ground,['island:earth','island_beach:sand']);
  assert.equal(level.paths,3); assert.equal(level.pathBoxes,0,'no path is a box lying on the ground');
  assert.ok(level.tufts>200&&level.stones>40,`${level.tufts} tufts and ${level.stones} stones lie on the island`);
  assert.ok(level.edging>10,'stones gather along the paths');
  const floor=await page.evaluate(()=>window.dived());
  assert.ok(floor>.4,`an orbiting camera is kept above the swell, not left in the murk under it (${floor})`);

  const played=await page.evaluate(code=>window.shown(code,'game','Collect a shell on a quiet island'),game);
  assert.equal(played.horizon,1); assert.ok(played.sea.bed>4); assert.ok(played.pond.bed<-.2);
  assert.equal(played.boulders,18); assert.deepEqual(played.ground,['island:earth','island_beach:sand']); assert.equal(played.paths,3); assert.ok(played.tufts>200);
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'the game still plays');

  const object=await page.evaluate(code=>window.shown(code,'object','A cairn of three stones'),cairn);
  assert.equal(object.boulders,3,'the three parts called rocks');
  assert.equal(object.horizon,0); assert.equal(object.tufts+object.stones+object.paths,0,'nothing is scattered on a single object');

  // The engine's own island already has its sea, its bed and its shore: none is supposed for it.
  const made=await page.evaluate(code=>window.shown(code,'level','Island'),instant);
  assert.equal(made.horizon,1); assert.equal(made.sea.bed,0); assert.deepEqual(made.retired.filter(entry=>entry.endsWith(':seabed')),[]);

  // A drawn style is the brief's decision: the same source is shown exactly as it was modelled.
  const drawn=await page.evaluate(code=>window.shown(code,'level','A low-poly island with a pond, boulders and paths'),island);
  assert.deepEqual([drawn.retired.length,drawn.horizon,drawn.boulders,drawn.ground.length,drawn.paths,drawn.tufts,drawn.stones],[0,0,0,0,0,0,0]);
  assert.equal(drawn.boxRocks,18); assert.equal(drawn.pathBoxes,3);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

test('the scene can be shown on the whole screen and brought back',{skip:!url,timeout:120000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:600px;width:900px"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});
  const button=page.locator('.viewer-fullscreen');
  assert.equal(await button.getAttribute('aria-label'),'Full screen');
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  const small=await page.evaluate(()=>window.viewer.renderer.domElement.clientWidth);
  await button.click();
  await page.waitForFunction(()=>document.fullscreenElement?.classList.contains('three-container'),{timeout:10000});
  // The picture fills the screen, and the way back is on it.
  await page.waitForFunction(width=>window.viewer.renderer.domElement.clientWidth>width,small,{timeout:10000});
  assert.equal(await button.getAttribute('aria-label'),'Exit full screen');
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  assert.ok(await button.isVisible());
  await button.click();
  await page.waitForFunction(()=>!document.fullscreenElement,{timeout:10000});
  await page.waitForFunction(width=>window.viewer.renderer.domElement.clientWidth===width,small,{timeout:10000});
  assert.equal(await button.getAttribute('aria-pressed'),'false');
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

test('Explore is a walk on the ground in first person: the mouse looks, the keys walk, and the shore is where it ends',{skip:!url,timeout:180000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
   // Where the eyes are, which way they look, and what the viewer says of the mouse.
   window.walker=()=>{const v=window.viewer,d=v.camera.getWorldDirection(v.camera.position.clone());return {x:v.camera.position.x,y:v.camera.position.y,z:v.camera.position.z,dx:d.x,dy:d.y,dz:d.z,
    mode:v.navigationMode,walking:v.navigationWalking,locked:v.navigationLocked,held:document.pointerLockElement===v.renderer.domElement,orbit:v.controls.enabled,
    hint:document.querySelector('.controls-hint')?.textContent.trim(),reticle:!!document.querySelector('.level-reticle')};};
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});
  await page.evaluate(async code=>{window.viewer.describeScene('A quiet island with a pond, boulders and paths');await window.viewer.applyModuleCode(window.normalize(code),'replace',{kind:'level'});},island);

  await page.getByRole('button',{name:'Explore',exact:true}).click();
  const start=await page.evaluate(()=>window.walker());
  // Standing at the level's entry, eyes 1.7 m over the ground there, looking level into the island.
  assert.ok(start.walking&&!start.orbit,'on foot');
  assert.ok(Math.abs(start.x)<.01&&Math.abs(start.z-18)<.01,`at the entry: ${start.x}, ${start.z}`);
  assert.ok(start.y>3.15&&start.y<3.3,`eye height above the island's top at 1.5 m: ${start.y}`);
  assert.ok(start.dz<-.95&&Math.abs(start.dy)<1e-6,'facing the middle of the island, head level');
  assert.match(start.hint,/Click the scene to look around/);
  assert.equal(start.reticle,false);

  // A click takes the mouse; from then on moving it turns the head with no button held.
  await page.locator('canvas').first().click({position:{x:640,y:400}});
  await page.waitForFunction(()=>window.walker().locked);
  const held=await page.evaluate(()=>window.walker());
  assert.ok(held.held,'the canvas holds the pointer');
  assert.match(held.hint,/Mouse to look.*Esc frees the mouse/); assert.ok(held.reticle,'the middle of the view is marked');
  await page.evaluate(()=>window.viewer.renderer.domElement.dispatchEvent(new PointerEvent('pointermove',{movementX:-300,movementY:0,bubbles:true})));
  const turned=await page.evaluate(()=>window.walker());
  assert.ok(turned.dx<-.5&&Math.abs(turned.dy)<1e-6,'turned to the left');
  await page.evaluate(()=>window.viewer.renderer.domElement.dispatchEvent(new PointerEvent('pointermove',{movementX:300,movementY:0,bubbles:true})));

  // W walks along the ground, not along the line of sight.
  await page.evaluate(()=>window.viewer.renderer.domElement.dispatchEvent(new PointerEvent('pointermove',{movementX:0,movementY:250,bubbles:true})));
  await page.keyboard.down('w');await page.waitForFunction(z=>window.walker().z<z-6,start.z,{timeout:20000});await page.keyboard.up('w');
  const walked=await page.evaluate(()=>window.walker());
  assert.ok(walked.dy<-.4,'looking down at the path');
  assert.ok(walked.y>3.1&&walked.y<3.35,`still at eye height: ${walked.y}`);

  // Turn round and run for the sea, straight down the island's axis where its top's faces meet.
  await page.evaluate(()=>{const v=window.viewer;v.camera.rotation.set(0,Math.PI,0,'YXZ');});
  await page.keyboard.down('Shift');await page.keyboard.down('w');
  await page.waitForFunction(()=>{const now=window.walker();window.lastZ??=[];window.lastZ.push(now.z);return window.lastZ.length>40&&Math.abs(now.z-window.lastZ.at(-30))<1e-4;},null,{timeout:30000,polling:50});
  await page.keyboard.up('w');await page.keyboard.up('Shift');
  const shore=await page.evaluate(()=>window.walker());
  // Down the bank and no further than its foot: the bank runs on under the waterline as a shore does, and the sea
  // has no floor to stand on beyond it. The walker wades at the land's edge and never goes under.
  assert.ok(shore.z>29.5&&shore.z<31.05,`stopped at the edge of the land: ${shore.z}`);
  assert.ok(shore.y>.9&&shore.y<3.3,`wading at the water's edge at most, head well above it: ${shore.y}`);

  // Esc gives the mouse back; Overview ends the walk.
  await page.evaluate(()=>document.exitPointerLock());
  await page.waitForFunction(()=>!window.walker().locked);
  assert.equal((await page.evaluate(()=>window.walker())).reticle,false);
  await page.getByRole('button',{name:'Overview',exact:true}).click();
  const over=await page.evaluate(()=>window.walker());
  assert.deepEqual([over.mode,over.orbit,over.walking],['orbit',true,false]);
  assert.match(over.hint,/Drag to orbit/);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});
