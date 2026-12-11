import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// The land as the viewer shows it: run against the renderer dev server (BONZAI_UI_URL), in real WebGL.
const url=process.env.BONZAI_UI_URL;
const M=(c,r=.95)=>`new THREE.MeshStandardMaterial({color:${c},roughness:${r}})`;
// A level drawn the way models draw one: a green slab, a grey box behind it, a dark strip for the street and paler ones beside it.
const town=`setObjectInfo({title:'Quarry town',description:'A town under a cliff'});root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(180,3,150),${M('0x4a7a3a')});ground.name='ground';ground.position.set(0,-1.5,0);root.add(ground);
 const cliff=new THREE.Mesh(new THREE.BoxGeometry(110,12,30),${M('0x7a7468')});cliff.name='cliff';cliff.position.set(0,6,-55);root.add(cliff);
 const road=new THREE.Mesh(new THREE.BoxGeometry(8,.1,90),${M('0x33343a')});road.name='main_street';road.position.set(40,.05,10);root.add(road);
 const walk=new THREE.Mesh(new THREE.BoxGeometry(2.6,.22,60),${M('0x9a9a94')});walk.name='sidewalk';walk.position.set(34.7,.11,10);root.add(walk);
 const hut=new THREE.Mesh(new THREE.BoxGeometry(6,4,5),${M('0xb9a58a')});hut.name='hut';hut.position.set(-10,2,10);root.add(hut);
 const crate=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),${M('0x9a6a3a')});crate.name='crate';crate.position.set(-40,.5,40);root.add(crate);
 root.add(H.trees('broadleaf',[[-50,0,30],[-30,0,-12],[10,0,50]],{height:8}));
 root.userData.entry={x:0,y:1.7,z:40};`;
const walkGame=`${town}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),${M('0xd94f3a')});hero.position.set(0,.85,20);root.add(hero);
 const session=GAME.create({title:'Across the meadow',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});
 session.ground(.85);session.solid('ground',ground);session.player(hero,{speed:6,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),${M('0xf2d9c4')});shell.position.set(-60,1.1,55);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;
// One thing shown as an object, which holds a piece of ground.
const diorama=`setObjectInfo({title:'Diorama',description:'A tree on a patch of grass'});
 const base=new THREE.Mesh(new THREE.CylinderGeometry(3,3,.4,48),${M('0x4a7a3a')});base.name='grass_ground';base.position.y=-.2;root.add(base);
 root.add(H.trees('broadleaf',[[0,0,0]],{height:3}));`;

test('ground is shown as land, rock as rock and a street as a road: in a level, in a game and on an object',{skip:!url,timeout:240000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/shader|GLSL|WebGL/i.test(m.text()))errors.push(m.text().slice(0,400));});
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;window.terrain=await import('/src/components/gen3d/terrain.js');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
   window.land=async(code,brief,kind='level')=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(code),'replace',{kind});
    const root=v.scene.getObjectByName('GeneratedObject');root.updateWorldMatrix(true,true);
    const heights=node=>{const at=node.geometry.attributes.position,n=node.geometry.attributes.normal,ys=[];const p=new v.camera.position.constructor();for(let i=0;i<at.count;i++)if(n.getY(i)>.75){p.fromBufferAttribute(at,i).applyMatrix4(node.matrixWorld);ys.push(p.y);}return ys;};
    const forms={};let scree=0,kerbs=0,lines=0,tufts=0;
    root.traverse(n=>{if(n.isMesh&&n.userData.landform)forms[n.name]=n.userData.landform;if(n.name==='cliff_scree')n.traverse(m=>{if(m.isInstancedMesh)scree+=m.count;});if(n.name==='kerb')kerbs++;if(n.name==='road_markings')lines++;if(n.isInstancedMesh&&n.name==='grass')tufts+=n.count;});
    const ground=root.getObjectByName('ground')??root.getObjectByName('grass_ground'),ys=heights(ground),road=root.getObjectByName('main_street'),under=window.terrain.terrainUnder(root);
    return {forms,scree,kerbs,lines,tufts,relief:+(Math.max(...ys)-Math.min(...ys)).toFixed(2),points:ground.geometry.attributes.position.count,road:road?{made:!!road.geometry.userData.road,scan:road.material.name}:null,
     hut:under?+(under(-10,10)??NaN).toFixed(3):null,crate:under&&root.getObjectByName('crate')?+(root.getObjectByName('crate').position.y-.5-(under(-40,40)??NaN)).toFixed(3):null,
     paintings:v.pendingPaintings().map(job=>[job.width,job.height,job.description.split(',')[0]])};
   };
  });
  await page.waitForFunction(()=>window.viewer?.isReady,{timeout:60000});
  const level=await page.evaluate(code=>window.land(code,'A quarry town under a cliff'),town);
  // The slab is land: it rolls by more than a step, it is cut finely enough to carry that, and grass grows on it where it is.
  assert.equal(level.forms.ground,'grass',JSON.stringify(level));
  assert.ok(level.relief>1.2&&level.points>5000&&level.tufts>500,JSON.stringify(level));
  // What is built keeps level ground under it, and what is small rides the land.
  assert.ok(Math.abs(level.hut)<.02&&Math.abs(level.crate)<.05,`hut ground ${level.hut}, crate off the land by ${level.crate}`);
  // The grey box named a cliff is standing rock with a face of its own and stone fallen at its foot.
  assert.equal(level.forms.cliff,'rock');assert.equal(level.forms.cliff_cliff,'cliff');assert.ok(level.scree>10,`${level.scree} blocks of scree`);
  // The street is a made road with its line, and the pavement has its kerb.
  assert.deepEqual(level.road,{made:true,scan:'scanned:asphalt_01'});assert.equal(level.lines,1);assert.equal(level.kerbs,1);
  // And the scene asks, by itself, for its largest surfaces to be painted at 2048 px by the image model on this device.
  assert.ok(level.paintings.length>=2&&level.paintings.every(([w,h])=>w===2048&&h===2048),JSON.stringify(level.paintings));
  assert.ok(level.paintings.some(([,,said])=>/grass/i.test(said))&&level.paintings.some(([,,said])=>/rock/i.test(said)));

  // A game is finished the same way, and is played on the land: walking across the meadow, the player is carried over its rises.
  const game=await page.evaluate(async code=>{
   const made=await window.land(code,'A quarry town under a cliff','game');
   const v=window.viewer,session=v._activeEngine.GAME.active,hero=session.actors.get('player').object,under=window.terrain.terrainUnder(v.scene.getObjectByName('GeneratedObject'));
   const track=[],sample=()=>{const p=hero.getWorldPosition(new v.camera.position.constructor());const at=under(p.x,p.z)??NaN;track.push([+p.x.toFixed(2),+p.z.toFixed(2),+(p.y-.85-at).toFixed(3),+at.toFixed(2)]);};
   // The game runs in the viewer's own frames: hold a key down and watch where the player is carried.
   const press=type=>{for(const target of [window,document,v.renderer.domElement])target.dispatchEvent(new KeyboardEvent(type,{code:'KeyA',key:'a',bubbles:true}));};
   sample();press('keydown');
   for(let i=0;i<30;i++){await new Promise(done=>setTimeout(done,200));sample();}
   press('keyup');
   return {made,track,phase:session.phase};
  },walkGame);
  assert.equal(game.made.forms.ground,'grass',JSON.stringify(game.made));assert.equal(game.made.forms.cliff,'rock');
  const went=Math.hypot(game.track.at(-1)[0]-game.track[0][0],game.track.at(-1)[1]-game.track[0][1]),rose=game.track.map(step=>step[3]);
  assert.ok(went>20,`the player walked ${went.toFixed(1)} m: ${JSON.stringify(game.track.slice(0,4))}`);
  assert.ok(Math.max(...rose)-Math.min(...rose)>.3,`over land that rises and falls by ${(Math.max(...rose)-Math.min(...rose)).toFixed(2)} m`);
  for(const [x,z,off] of game.track)assert.ok(Math.abs(off)<.06,`feet on the land at ${x}, ${z}: off by ${off}`);

  // An object that holds a piece of ground has land too, at its own size.
  const object=await page.evaluate(code=>window.land(code,'A tree on a patch of grass','object'),diorama);
  assert.equal(object.forms.grass_ground,'grass',JSON.stringify(object));assert.ok(object.relief>.02&&object.relief<.6,`a patch six across rises by ${object.relief}`);
  // A drawn style keeps the slab it drew.
  const drawn=await page.evaluate(code=>window.land(code,'A low-poly quarry town under a cliff'),town);
  assert.deepEqual(drawn.forms,{});assert.equal(drawn.road.made,false);assert.deepEqual(drawn.paintings,[]);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});
