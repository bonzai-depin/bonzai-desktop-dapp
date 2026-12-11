import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// What a model writes when asked for an island: a flat blue sheet, a green disc, balls on sticks. It calls no helper.
const island=`setObjectInfo({title:'Island',description:'A small island with trees and a dock'});
 root.userData.worldScale=true;root.userData.atmosphere='coast';
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(400,400),new THREE.MeshStandardMaterial({color:0x6fb7d6,roughness:.25,transparent:true,opacity:.85}));sea.rotation.x=-Math.PI/2;root.add(sea);
 const land=new THREE.Mesh(new THREE.CylinderGeometry(26,30,2.4,48),new THREE.MeshStandardMaterial({color:0x5fa043,roughness:.95}));land.position.y=.3;root.add(land);
 const trunkMat=new THREE.MeshStandardMaterial({color:0x7a5230,roughness:.9}),leafMat=new THREE.MeshStandardMaterial({color:0x2f8f3a,roughness:.8});
 for(const [x,z] of [[-14,-8],[-9,6],[3,12],[8,-6],[12,-14]]){
  const tree=new THREE.Group(),trunk=new THREE.Mesh(new THREE.CylinderGeometry(.25,.35,2.2,8),trunkMat),crown=new THREE.Mesh(new THREE.IcosahedronGeometry(1.7,1),leafMat);
  trunk.position.y=1.1;crown.position.y=3.3;tree.add(trunk,crown);tree.position.set(x,1.5,z);root.add(tree);
 }
 const wall=new THREE.Mesh(new THREE.BoxGeometry(4,2.4,.25),new THREE.MeshStandardMaterial({color:0x9a7b55,roughness:.8}));wall.position.set(0,2.7,-2);root.add(wall);`;
const game=`${island}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(14,2.5,8);root.add(hero);
 const session=GAME.create({title:'Island run',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});session.player(hero,{speed:5,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xf2d9c4}));shell.position.set(18,1.85,12);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;
const garden=`setObjectInfo({title:'Garden diorama',description:'A tabletop garden with a pond and two trees'});
 const tray=new THREE.Mesh(new THREE.BoxGeometry(1.6,.12,1.1),new THREE.MeshStandardMaterial({color:0x8a6a44,roughness:.8}));tray.position.y=.06;root.add(tray);
 const lawn=new THREE.Mesh(new THREE.BoxGeometry(1.48,.04,.98),new THREE.MeshStandardMaterial({color:0x5fa043,roughness:.95}));lawn.position.y=.14;root.add(lawn);
 const pond=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.01,40),new THREE.MeshStandardMaterial({color:0x4fa8d8,roughness:.2,transparent:true,opacity:.8}));pond.name='pond_water';pond.position.set(.35,.185,.1);root.add(pond);
 for(const [x,z] of [[-.45,-.2],[-.2,.25]]){
  const tree=new THREE.Group(),trunk=new THREE.Mesh(new THREE.CylinderGeometry(.02,.03,.3,8),new THREE.MeshStandardMaterial({color:0x7a5230})),crown=new THREE.Mesh(new THREE.SphereGeometry(.16,12,10),new THREE.MeshStandardMaterial({color:0x2f8f3a}));
  trunk.position.y=.15;crown.position.y=.4;tree.add(trunk,crown);tree.position.set(x,.16,z);root.add(tree);
 }`;

test('a scene written with stand-ins is shown with the engine\'s water, trees and ground, as a level, a game and an object',{skip:!url,timeout:180000},async()=>{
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
   // What a build is shown with, counted from the scene itself.
   window.shown=async(code,kind,brief='')=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(code),'replace',{kind});
    const root=v.scene.getObjectByName('GeneratedObject'),seen={hidden:0,trees:0,water:0,horizon:0,ground:[],bevelled:0,barkMaps:0,blobs:0,bounds:0};
    root.traverse(n=>{
     if(n.userData.retired)seen.hidden++;
     if(n.userData.trees)seen.trees+=n.userData.trees.count;
     if(n.userData.isWaterPlane)n.name==='water_horizon'?seen.horizon++:seen.water++;
     if(n.userData.groundFrom)seen.ground.push(n.userData.groundFrom);
     if(n.isMesh&&n.geometry.type==='RoundedBoxGeometry')seen.bevelled++;
     if(n.isInstancedMesh&&n.name.startsWith('tree_trunks')&&n.material.map)seen.barkMaps++;
     if(n.isMesh&&n.visible&&['IcosahedronGeometry','SphereGeometry'].includes(n.geometry.type)&&n.material.color?.getHex()===0x2f8f3a)seen.blobs++;
    });
    const framed=v._getHeroBounds?.(root);if(framed)seen.bounds=Math.max(framed.size.x,framed.size.z);
    seen.waterPass=!!v._waterPass?.enabled;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return seen;
   };
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});

  const level=await page.evaluate(code=>window.shown(code,'level','A small island with a dock'),island);
  assert.equal(level.trees,5,'every ball on a stick is a grown tree');
  assert.equal(level.blobs,0,'and no green ball is still drawn');
  assert.equal(level.water,1); assert.ok(level.waterPass,'the sheet is the see-through water, drawn in its own pass');
  assert.equal(level.horizon,1,'the sea does not stop in a square');
  assert.deepEqual(level.ground,['grass','sand'],'the green disc is photographed ground, with a beach where it meets the sea');
  assert.ok(level.barkMaps>=1,'bark has its scan before the first frame');
  assert.ok(level.bevelled>=1,'a wall in a level catches light on its edges');
  assert.ok(level.bounds>40&&level.bounds<120,`the camera frames the island, not ${level.bounds} m of sea`);

  const played=await page.evaluate(code=>window.shown(code,'game','Collect a shell on a small island'),game);
  assert.equal(played.trees,5); assert.equal(played.water,1); assert.equal(played.horizon,1); assert.deepEqual(played.ground,['grass','sand']);
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'the game still plays');

  const object=await page.evaluate(code=>window.shown(code,'object','A tabletop garden'),garden);
  assert.equal(object.trees,2); assert.equal(object.water,1); assert.equal(object.horizon,0,'a pond on a table has no horizon');
  assert.deepEqual(object.ground,['grass'],'the lawn of a small landscape is ground');

  // A drawn style is the brief's decision: the same source is shown exactly as it was modelled.
  const drawn=await page.evaluate(code=>window.shown(code,'level','A low-poly island with a dock'),island);
  assert.deepEqual([drawn.hidden,drawn.trees,drawn.water,drawn.ground.length,drawn.bevelled],[0,0,0,0,0]);
  assert.equal(drawn.blobs,5);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

// A model asked for an island reaches for a box: land with four straight sides and four right angles in a square of sea.
const boxIsland=`setObjectInfo({title:'Island',description:'An island with a hut'});
 root.userData.worldScale=true;
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(260,260),new THREE.MeshStandardMaterial({color:0x1e6fb0,roughness:.3}));sea.rotation.x=-Math.PI/2;sea.position.y=-.6;root.add(sea);
 const land=new THREE.Mesh(new THREE.BoxGeometry(90,4,90),new THREE.MeshStandardMaterial({color:0x4a7a3a,roughness:.95}));land.name='island';land.position.y=-1;root.add(land);
 const pond=new THREE.Mesh(new THREE.PlaneGeometry(16,16),new THREE.MeshStandardMaterial({color:0x2a6f9f,roughness:.3}));pond.name='pond';pond.rotation.x=-Math.PI/2;pond.position.set(-12,1.04,8);root.add(pond);
 const hut=new THREE.Mesh(new THREE.BoxGeometry(6,4,5),new THREE.MeshStandardMaterial({color:0xb9a58a,roughness:.9}));hut.name='hut';hut.position.set(38,3,38);root.add(hut);
 root.userData.entry={x:0,y:2.7,z:20};`;
const boxGame=`${boxIsland}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(0,2,20);root.add(hero);
 const session=GAME.create({title:'Island walk',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});session.player(hero,{speed:5,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xf2d9c4}));shell.position.set(6,1.3,24);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;

test('nothing natural is shown as a perfect square, unless a square was asked for',{skip:!url,timeout:180000},async()=>{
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
   // The land and the pond as they are shown: what each covers of the square it was drawn as, and whether its corners are still there.
   window.outlines=async(brief,kind='level')=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(window.code),'replace',{kind});
    const root=v.scene.getObjectByName('GeneratedObject');root.updateWorldMatrix(true,true);
    const cover=(node,side)=>{const at=node.geometry.attributes.position,index=node.geometry.index,count=(index?index.count:at.count)/3,point=i=>new v.camera.position.constructor().fromBufferAttribute(at,index?index.getX(i):i).applyMatrix4(node.matrixWorld);
     // Land with relief has no one level to its top: what it covers is the outline it was given.
     const drawn=node.geometry.userData?.outline;
     if(drawn){const P=[];for(let i=0;i+1<drawn.points.length;i+=2)P.push(new v.camera.position.constructor().setComponent(drawn.axes[0],drawn.points[i]).setComponent(drawn.axes[1],drawn.points[i+1]).applyMatrix4(node.matrixWorld));
      let around=0;for(let i=0,j=P.length-1;i<P.length;j=i++)around+=P[j].x*P[i].z-P[i].x*P[j].z;return +(Math.abs(around)/2/(side*side)).toFixed(3);}
     let top=-Infinity,area=0,corner=0;for(let i=0;i<at.count;i++)top=Math.max(top,point(i).y);
     for(let i=0;i<count;i++){const [a,b,c]=[point(i*3),point(i*3+1),point(i*3+2)];if(Math.min(a.y,b.y,c.y)<top-1e-3)continue;area+=Math.abs((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z))/2;}
     return +(area/(side*side)).toFixed(3);};
    const land=root.getObjectByName('island'),pond=root.getObjectByName('pond_surface');let horizon=0,tufts=0;
    root.traverse(n=>{if(n.name==='water_horizon')horizon++;if(n.isInstancedMesh&&n.name==='grass')tufts+=n.count;});
    land.geometry.computeBoundingBox();
    return {land:cover(land,90),pond:pond?cover(pond,16):null,shaped:[land.userData.outlined??null,pond?.userData.outlined??null],landform:land.userData.landform??null,points:land.geometry.attributes.position.count,ground:land.userData.groundFrom,scan:land.material.name,horizon,tufts,hut:!!root.getObjectByName('hut')};
   };
  });
  await page.waitForFunction(()=>window.viewer?.isReady,{timeout:60000});
  await page.evaluate(code=>{window.code=code;},boxIsland);
  // Asked for an island, the box is an island: its corners are gone, it wears its grass, the sea around it opens, and its pond has banks.
  const island=await page.evaluate(()=>window.outlines('An island with a hut and a pond'));
  assert.deepEqual(island.shaped,['land','water'],JSON.stringify(island));
  assert.ok(island.land>.6&&island.land<.9,`the land covers ${island.land} of its square`);
  assert.ok(island.pond>.5&&island.pond<.9,`the pond covers ${island.pond} of its square`);
  assert.deepEqual([island.ground,island.horizon,island.hut],['grass',1,true]);assert.match(island.scan,/^scanned:.*grass/);
  assert.ok(island.tufts>200,`grass grows on it: ${island.tufts} tufts`);
  // And it is land, not a table: its top is cut finely and given relief (terrain.js).
  assert.equal(island.landform,'grass');assert.ok(island.points>2000,`the island is made of ${island.points} points`);
  // A game is finished the same way.
  await page.evaluate(code=>{window.code=code;},boxGame);
  const played=await page.evaluate(()=>window.outlines('An island with a hut and a pond','game'));
  assert.deepEqual(played.shaped,['land','water'],JSON.stringify(played));
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'and still plays');
  await page.evaluate(code=>{window.code=code;},boxIsland);
  // Asked for a square island, it is the square it was drawn as; so is one asked for in a drawn style.
  for(const brief of ['A square island with a hut and a pond','A low-poly island with a hut and a pond']){
   const kept=await page.evaluate(brief=>window.outlines(brief),brief);
   // (All but the bevel a level gives the edges of a box.)
   assert.ok(kept.land>.99,`${brief}: ${JSON.stringify(kept)}`);assert.deepEqual(kept.shaped,[null,null],brief);
   // A square island is still land within its square; a drawn one is the box it was drawn as.
   assert.equal(kept.landform,/low-poly/.test(brief)?null:'grass',brief);
  }
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

// Water as models lay it when it is not one level sheet: a sea in tiles, a river down a hillside, a fall over a cliff.
const blue=`new THREE.MeshStandardMaterial({color:0x2a6f9f,roughness:.3})`,solid=c=>`new THREE.MeshStandardMaterial({color:${c},roughness:.95})`;
const tiledSea=`setObjectInfo({title:'Island',description:'An island'});root.userData.worldScale=true;
 const sea=new THREE.MeshStandardMaterial({color:0x2a7fc0,transparent:true,opacity:.85,roughness:.25});
 for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const t=new THREE.Mesh(new THREE.PlaneGeometry(60,60),sea);t.rotation.x=-Math.PI/2;t.position.set(i*60,0,j*60);root.add(t);}
 const land=new THREE.Mesh(new THREE.CylinderGeometry(34,40,5,48),${solid('0x4a7a3a')});land.name='island';root.add(land);
 root.userData.entry={x:0,y:4.2,z:14};`;
const hillRiver=`setObjectInfo({title:'Hillside',description:'A hillside'});root.userData.worldScale=true;const T=.16;
 const slope=new THREE.Mesh(new THREE.BoxGeometry(140,2,140),${solid('0x4a7a3a')});slope.name='ground';slope.rotation.x=T;slope.position.set(0,-Math.cos(T),-Math.sin(T));root.add(slope);
 const river=new THREE.Mesh(new THREE.PlaneGeometry(7,138),${blue});river.name='river';river.rotation.x=-Math.PI/2+T;river.position.set(0,.06,0);root.add(river);
 root.userData.entry={x:10,y:1.7,z:0};`;
const cliffFall=`setObjectInfo({title:'Waterfall',description:'A waterfall'});root.userData.worldScale=true;
 const top=new THREE.Mesh(new THREE.BoxGeometry(110,14,60),${solid('0x7a7468')});top.name='cliff';top.position.set(0,5,-30);root.add(top);
 const bed=new THREE.Mesh(new THREE.BoxGeometry(110,2,90),${solid('0x6b5a3a')});bed.name='lake_bed';bed.position.set(0,-3.5,45);root.add(bed);
 const river=new THREE.Mesh(new THREE.PlaneGeometry(9,60),${blue});river.name='river';river.rotation.x=-Math.PI/2;river.position.set(0,12.06,-30);root.add(river);
 const fall=new THREE.Mesh(new THREE.PlaneGeometry(9,12.6),new THREE.MeshStandardMaterial({color:0x9fd4f0,transparent:true,opacity:.8}));fall.name='waterfall';fall.position.set(0,5.8,.2);root.add(fall);
 const lake=new THREE.Mesh(new THREE.PlaneGeometry(110,90),${blue});lake.name='lake';lake.rotation.x=-Math.PI/2;lake.position.set(0,-.4,45);root.add(lake);
 root.userData.entry={x:26,y:1.7,z:30};`;
const fallGame=`${cliffFall}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(26,13,-30);root.add(hero);
 const session=GAME.create({title:'Over the falls',objectives:[{id:'shells',type:'collect',tag:'shell',target:1,label:'Collect a shell'}]});session.player(hero,{speed:5,camera:false});
 const shell=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xf2d9c4}));shell.position.set(20,12.4,-30);root.add(shell);
 session.actor('shell',shell,{tags:['shell']});session.trigger('pick',shell,{radius:.6,onEnter:g=>g.collect('shell',1,'shell')});session.start();`;

test('a sea laid in tiles, a river down a hillside and a fall over a cliff are shown as water, in a level and in a game',{skip:!url,timeout:180000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/shader|GLSL|WebGL: INVALID/i.test(m.text()))errors.push(m.text().slice(0,400));});
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.water=await import('/src/components/gen3d/water.js');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
   // What the scene shows as water once it has been built and a few frames have been drawn.
   window.waters=async(code,brief,kind='level',eye=null)=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(code),'replace',{kind});
    const root=v.scene.getObjectByName('GeneratedObject'),sheets=[],falls=[];let horizon=0;
    root.traverse(n=>{if(!n.isMesh||!n.visible)return;if(n.name==='water_horizon'){horizon++;return;}
     const u=window.water.waterUniforms(n.material);
     if(u&&n.userData.isWaterPlane)sheets.push({name:n.name,joined:n.userData.joined??0,flow:!!n.userData.flow,runs:u.uWaterFlow.value.toArray().map(x=>+x.toFixed(2)),churn:+u.uWaterChurn.value[0].z.toFixed(2),line:+u.uWaterChurnLine.value[0].z.toFixed(2)});
     if(n.userData.isWaterfall)falls.push({name:n.name,pool:!!n.userData.pool});});
    let lens=null;
    if(eye){v.camera.position.set(...eye);v.camera.lookAt(0,eye[1],0);v.controls?.update?.();v._updateUnderwater();lens=v._underwaterPass?.uniforms.get('uActive').value??0;}
    await new Promise(done=>setTimeout(done,600));
    return {sheets,falls,horizon,lens};
   };
  });
  await page.waitForFunction(()=>window.viewer?.isReady,{timeout:60000});
  // Twenty-five squares of sea are one sea, around the island and on to the horizon.
  const sea=await page.evaluate(code=>window.waters(code,'An island with palm trees'),tiledSea);
  assert.equal(sea.sheets.length,1,JSON.stringify(sea));assert.deepEqual([sea.sheets[0].joined,sea.horizon],[25,1],JSON.stringify(sea));
  // A river laid down the hill runs down it, and standing lower than its spring is not standing under water.
  const hill=await page.evaluate(code=>window.waters(code,'A hillside with a river running down it','level',[30,-6,50]),hillRiver);
  assert.equal(hill.sheets.length,1,JSON.stringify(hill));
  assert.ok(hill.sheets[0].flow&&hill.sheets[0].runs[1]>0&&hill.sheets[0].runs[3]===1,`it runs downhill: ${JSON.stringify(hill.sheets[0])}`);
  assert.equal(hill.lens,0,'the lens is dry beside the river');
  // An upright sheet over a cliff falls, and the lake is white all along its foot; the same in a game.
  for(const [code,kind] of [[cliffFall,'level'],[fallGame,'game']]){
   const falls=await page.evaluate(([code,kind])=>window.waters(code,'A waterfall over a cliff into a lake',kind),[code,kind]);
   assert.deepEqual(falls.falls,[{name:'waterfall_fall',pool:true}],`${kind}: ${JSON.stringify(falls)}`);
   const lake=falls.sheets.find(sheet=>sheet.name==='lake_surface'),river=falls.sheets.find(sheet=>sheet.name==='river_surface');
   assert.ok(lake?.churn>2&&lake.line===4.5,`${kind}: white along the nine metres of the fall: ${JSON.stringify(lake)}`);
   assert.ok(river&&river.churn===0,`${kind}: the river above is not`);
  }
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'and the game still plays');
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

// What a model writes when asked for a car in a street: a slab, a smaller slab on it, four cylinders. It calls no helper.
const boxStreet=(title,size=1)=>`setObjectInfo({title:${JSON.stringify(title)},description:'A street with a parked car'});${size===1?'root.userData.worldScale=true;':''}
 const S=${size},paint=new THREE.MeshStandardMaterial({color:0x7c1519,roughness:.4}),dark=new THREE.MeshStandardMaterial({color:0x15171a,roughness:.8});
 const road=new THREE.Mesh(new THREE.BoxGeometry(40*S,.2*S,16*S),new THREE.MeshStandardMaterial({color:0x3a3d42,roughness:.95}));road.name='road';road.position.y=-.1*S;root.add(road);
 const house=new THREE.Mesh(new THREE.BoxGeometry(8*S,6*S,5*S),new THREE.MeshStandardMaterial({color:0xb9a58a,roughness:.9}));house.name='house';house.position.set(-9*S,3*S,-5*S);root.add(house);
 const car=new THREE.Group();car.name='car_1';
 const body=new THREE.Mesh(new THREE.BoxGeometry(4.2*S,.7*S,1.8*S),paint);body.position.y=.65*S;car.add(body);
 const cabin=new THREE.Mesh(new THREE.BoxGeometry(2.2*S,.6*S,1.6*S),paint);cabin.position.set(-.3*S,1.3*S,0);car.add(cabin);
 for(const x of [-1.4,1.4])for(const z of [-.9,.9]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.33*S,.33*S,.25*S,16),dark);wheel.rotation.x=Math.PI/2;wheel.position.set(x*S,.33*S,z*S);car.add(wheel);}
 for(const z of [-.6,.6]){const lamp=new THREE.Mesh(new THREE.BoxGeometry(.06*S,.14*S,.3*S),new THREE.MeshStandardMaterial({color:0xfff2cc,emissive:0xfff2cc,emissiveIntensity:2}));lamp.position.set(2.1*S,.75*S,z*S);car.add(lamp);}
 car.position.set(5*S,0,3*S);root.add(car);`;
const streetGame=`${boxStreet('Street')}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(-4,.85,4);root.add(hero);
 const session=GAME.create({title:'Street',objectives:[{id:'far',type:'survive',target:30,label:'Stay on the street'}]});session.player(hero,{speed:5,camera:false});session.start();`;

test('a car stacked from boxes is shown as a car, where it stood and facing as it faced, in a level, a game and a diorama',{skip:!url,timeout:180000},async()=>{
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
   window.parked=async(code,kind,brief)=>{
    const v=window.viewer;v.describeScene(brief);
    await v.applyModuleCode(window.normalize(code),'replace',{kind});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const root=v.scene.getObjectByName('GeneratedObject'),stack=root.getObjectByName('car_1'),made=[];
    root.traverse(n=>{if(n.name==='vehicle'&&n.userData.vehicle)made.push(n);});
    const boxes=stack.children.filter(n=>n.isMesh&&!n.userData.vehicle),box=n=>{root.updateMatrixWorld(true);const b=n.geometry.boundingBox??(n.geometry.computeBoundingBox(),n.geometry.boundingBox);return b.clone().applyMatrix4(n.matrixWorld);};
    // Where the slab stood, in the world, and how long it was.
    const slab=box(boxes[0]),seen={made:made.length,retired:boxes.filter(n=>n.userData.retired&&!n.visible).length,boxes:boxes.length,backend:v.backend};
    if(made[0]){
     const car=made[0],own=slab.clone().makeEmpty();let triangles=0,drawn=0;
     car.traverse(n=>{if(!n.isMesh)return;let shown=true;for(let at=n;at&&at!==root.parent;at=at.parent)shown&&=at.visible;if(!shown)return;drawn++;own.union(box(n));triangles+=(n.geometry.index?.count??n.geometry.getAttribute('position').count)/3;});
     const way=car.getWorldDirection(car.position.clone());
     Object.assign(seen,{drawn,triangles,kind:car.userData.vehicle.kind,way:[+way.x.toFixed(2),+way.z.toFixed(2)],long:[own.max.x-own.min.x,slab.max.x-slab.min.x],
      off:[(own.min.x+own.max.x)/2-(slab.min.x+slab.max.x)/2,(own.min.z+own.max.z)/2-(slab.min.z+slab.max.z)/2],foot:own.min.y,floor:Math.min(...boxes.map(n=>box(n).min.y)),
      paint:car.userData.vehicle.paint??null,lit:car.userData.vehicle.lights});
    }
    return seen;
   };
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});
  const check=(seen,what)=>{
   assert.equal(seen.made,1,`${what}: the stack of boxes is still the car`);
   assert.equal(seen.retired,seen.boxes,`${what}: a box of the stack is still drawn beside the car`);
   assert.ok(seen.drawn>0&&seen.triangles>1500,`${what}: the car is ${seen.triangles} triangles`);
   // It is the car that was laid out: as long, on the same spot and floor, nose where the lamps were.
   assert.ok(Math.abs(seen.long[0]-seen.long[1])<seen.long[1]*.06,`${what}: ${seen.long[0].toFixed(2)} long where the stack was ${seen.long[1].toFixed(2)}`);
   assert.ok(Math.hypot(...seen.off)<seen.long[1]*.08,`${what}: it stands ${Math.hypot(...seen.off).toFixed(2)} from where it was put`);
   assert.ok(Math.abs(seen.foot-seen.floor)<seen.long[1]*.03,`${what}: its wheels are ${(seen.foot-seen.floor).toFixed(3)} off the road`);
   assert.deepEqual(seen.way,[1,0],`${what}: it faces away from its own head lamps`);
   assert.equal(seen.lit,'on',`${what}: its lamps were lit`);
  };
  const level=await page.evaluate(code=>window.parked(code,'level','A street with a parked car'),boxStreet('Street'));
  check(level,'level');
  const game=await page.evaluate(code=>window.parked(code,'game','Stay on the street'),streetGame);
  check(game,'game');
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'the game still plays');
  // A tabletop street a twentieth of the size: the car is a part of the object, not the object.
  const diorama=await page.evaluate(code=>window.parked(code,'object','A street corner diorama'),boxStreet('Street corner diorama',.05));
  check(diorama,'diorama');
  // A drawn style is the brief's decision: the same boxes are shown as they were modelled.
  const drawn=await page.evaluate(code=>window.parked(code,'level','A low-poly street with a parked car'),boxStreet('Street'));
  assert.deepEqual([drawn.made,drawn.retired],[0,0]);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});

