import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// What a model writes when asked for a village: boxes for houses, dark rectangles pasted on for the door and windows,
// two thin slabs for a roof, a board on four discs for a cart, a brown plank for the tavern's sign. It calls no helper.
const village=`setObjectInfo({title:'Harbour village',description:'A village street with two houses, a market stall and a cart'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(60,1,60),new THREE.MeshStandardMaterial({color:0x7a7a72,roughness:.95}));ground.position.y=-.5;ground.name='ground';root.add(ground);
 const wallMat=new THREE.MeshStandardMaterial({color:0x6f9fc0,roughness:.9}),roofMat=new THREE.MeshStandardMaterial({color:0x8a3b2f,roughness:.8}),dark=new THREE.MeshStandardMaterial({color:0x151515,roughness:.8}),wood=new THREE.MeshStandardMaterial({color:0x6b4a2a,roughness:.8});
 function house(x,z,turn){const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=turn;
  const body=new THREE.Mesh(new THREE.BoxGeometry(7,3.2,6),wallMat);body.name='wall';body.position.y=1.6;g.add(body);
  const door=new THREE.Mesh(new THREE.BoxGeometry(1.1,2.1,.08),dark);door.position.set(0,1.05,3.03);g.add(door);
  for(const s of [-1,1]){const win=new THREE.Mesh(new THREE.BoxGeometry(1,1.1,.06),dark);win.position.set(s*2.2,1.9,3.03);g.add(win);}
  for(const s of [-1,1]){const slab=new THREE.Mesh(new THREE.BoxGeometry(4.4,.12,6.8),roofMat);slab.name='roof';slab.position.set(s*1.8,4.4,0);slab.rotation.z=-s*.6;g.add(slab);}
  root.add(g);return g;}
 house(-9,-4,.35);house(9,2,-.4);
 const stall=new THREE.Group();stall.name='market_stall';stall.position.set(-5,0,7);
 const counter=new THREE.Mesh(new THREE.BoxGeometry(2.6,.1,1.2),wood);counter.position.y=.9;stall.add(counter);
 const canopy=new THREE.Mesh(new THREE.BoxGeometry(3,.06,2.2),new THREE.MeshStandardMaterial({color:0xb03a2e}));canopy.name='canopy';canopy.position.y=2.25;stall.add(canopy);root.add(stall);
 const cart=new THREE.Group();cart.name='hay_cart';cart.position.set(5,0,-6);
 const bed=new THREE.Mesh(new THREE.BoxGeometry(2.2,.12,1.2),wood);bed.position.y=.7;cart.add(bed);
 for(const [x,z] of [[-.8,.7],[.8,.7],[-.8,-.7],[.8,-.7]]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.4,.4,.1,16),dark);wheel.rotation.x=Math.PI/2;wheel.position.set(x,.4,z);cart.add(wheel);}
 root.add(cart);
 const sign=new THREE.Mesh(new THREE.BoxGeometry(1.2,.6,.06),wood);sign.name='tavern_sign';sign.position.set(-3,2.4,-2);root.add(sign);
 root.userData.entry={x:0,y:1.7,z:16};`;
const game=`${village}
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(0,.9,12);root.add(hero);
 const session=GAME.create({title:'Market day',description:'A calm stroll through the village',objectives:[{id:'loaves',type:'collect',tag:'loaf',target:1,label:'Collect a loaf'}]});session.player(hero,{speed:5,camera:false});
 const loaf=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xd9a45a}));loaf.position.set(0,.5,9);root.add(loaf);
 session.actor('loaf',loaf,{tags:['loaf']});session.trigger('pick',loaf,{radius:.6,onEnter:g=>g.collect('loaf',1,'loaf')});session.start();`;
// A single thing: only what it names is taken for what it is.
const shed=`setObjectInfo({title:'Garden shed',description:'A small timber shed with a door, a window and a sign'});
 const planks=new THREE.MeshStandardMaterial({color:0x6b4a2a,roughness:.85}),dark=new THREE.MeshStandardMaterial({color:0x151515});
 const body=new THREE.Mesh(new THREE.BoxGeometry(2.4,2.2,1.8),planks);body.name='plank_walls';body.position.y=1.1;root.add(body);
 const door=new THREE.Mesh(new THREE.BoxGeometry(.8,1.8,.05),dark);door.name='door';door.position.set(-.5,.9,.92);root.add(door);
 const pane=new THREE.Mesh(new THREE.BoxGeometry(.6,.6,.05),dark);pane.name='window';pane.position.set(.6,1.4,.92);root.add(pane);
 const patch=new THREE.Mesh(new THREE.BoxGeometry(.5,.5,.05),dark);patch.position.set(0,1.4,-.92);root.add(patch);
 const roof=new THREE.Mesh(new THREE.BoxGeometry(2.9,.1,2.3),new THREE.MeshStandardMaterial({color:0x4a4a4a}));roof.name='roof';roof.position.y=2.3;root.add(roof);
 const board=new THREE.Mesh(new THREE.BoxGeometry(.9,.3,.04),new THREE.MeshStandardMaterial({color:0xd8c9a0}));board.name='sign';board.position.set(0,2.05,.93);root.add(board);`;
// A cart made on its own, the way the single-object pass makes one: more parts than the sketch, and its own proportions.
const cartPiece=`const planks=new THREE.MeshStandardMaterial({color:0x7a5a3a,roughness:.85});
 for(let i=0;i<9;i++){const plank=new THREE.Mesh(new THREE.BoxGeometry(2.4,.05,.14),planks);plank.name='wooden_plank';plank.position.set(0,.75,-.6+i*.15);root.add(plank);}
 for(const z of [-.68,.68]){const side=new THREE.Mesh(new THREE.BoxGeometry(2.4,.4,.05),planks);side.name='wooden_side';side.position.set(0,.98,z);root.add(side);}
 for(const [x,z] of [[-.8,.78],[.8,.78],[-.8,-.78],[.8,-.78]]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.08,24),planks);wheel.name='wooden_wheel';wheel.rotation.x=Math.PI/2;wheel.position.set(x,.42,z);root.add(wheel);}`;

const boot=async page=>{
 await page.goto(`${url}/src/assets/tokens.css`);
 await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>');
 await page.evaluate(async()=>{
  const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
  const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
  window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
  window.pieces=await import('/src/components/gen3d/setPieces.js');
  window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
  // What a build is shown with, counted from the scene itself.
  window.shown=async(code,kind,brief='')=>{
   const v=window.viewer;v.describeScene(brief);
   await v.applyModuleCode(window.normalize(code),'replace',{kind});
   const root=v.scene.getObjectByName('GeneratedObject'),seen={windows:0,doors:0,pasted:0,roofs:0,surfaces:{},glass:0,drawnDark:0,pieces:0};
   root.traverse(n=>{
    if(n.userData.opening?.kind==='window')seen.windows++;
    if(n.userData.opening?.kind==='door')seen.doors++;
    if(n.userData.retired==='window'||n.userData.retired==='door')seen.pasted++;
    if(n.userData.roofTrim)seen.roofs++;
    if(n.userData.surfaceFrom)seen.surfaces[n.userData.surfaceFrom]=(seen.surfaces[n.userData.surfaceFrom]??0)+1;
    if(n.userData.setPiece)seen.pieces++;
    if(n.isMesh&&n.material?.name==='window_glass')seen.glass++;
    let visible=n.isMesh;for(let at=n;at&&visible;at=at.parent)if(!at.visible)visible=false;
    if(visible&&n.geometry.type==='BoxGeometry'&&n.material.color?.getHex()===0x151515&&!n.material.map)seen.drawnDark++;
   });
   // What the scene asks to have painted: pictures (a sign, a poster), and the surfaces it shows most of.
   const jobs=v.pendingPaintings().map(job=>({key:job.key,kind:job.kind,width:job.width,height:job.height,prompt:job.prompt}));
   seen.paintings=jobs.filter(job=>job.kind!=='surface');seen.surfaced=jobs.filter(job=>job.kind==='surface');
   seen.candidates=v.describeSetPieces().candidates.map(item=>item.title);
   seen.report=v.describeSetPieces().report;
   seen.soundtrack=v.pendingSoundtrack();
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   return seen;
  };
 });
 await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});
};

test('a level written as boxes is shown built: joinery, roofs, real surfaces, painted signs and things made on their own — as a level, a game and an object',{skip:!url,timeout:240000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await boot(page);

  const level=await page.evaluate(code=>window.shown(code,'level','A harbour village street'),village);
  assert.equal(level.windows,4,'every dark rectangle on a wall is a made window');
  assert.equal(level.doors,2,'and the tall ones standing on the floor are doors');
  assert.equal(level.pasted,6,'the rectangles themselves are no longer drawn');
  assert.equal(level.drawnDark,0);
  assert.equal(level.glass,4,'each window is glazed: a dark mirror of the sky, not a black rectangle');
  assert.equal(level.roofs,4,'each roof slab has its edges closed');
  assert.equal(level.surfaces.plaster,2,'a wall painted blue is blue plaster');
  assert.equal(level.surfaces.roofing,4);
  assert.equal(level.surfaces.fabric,1,'a canopy is cloth');
  assert.ok(level.surfaces.wood>=2,'and what is brown and built is timber');
  assert.equal(level.paintings.length,1,'the tavern sign asks for a picture');
  assert.equal(level.paintings[0].kind,'picture');
  assert.match(level.paintings[0].prompt,/sign.*Tavern sign/i);
  assert.deepEqual([level.paintings[0].width,level.paintings[0].height],[2176,1088],'in the shape of the board it hangs on, and no smaller than full HD');
  assert.ok(level.surfaced.length>=2&&level.surfaced.length<=3,`the surfaces the street shows most of are painted without the model asking: ${level.surfaced.length}`);
  assert.ok(level.surfaced.every(job=>job.width===2048&&job.height===2048),'each as a seamless 2048 px surface');
  assert.deepEqual([...level.candidates].sort(),['Building','Building','Hay cart','Market stall'],'what stands in the level is found, the two unnamed houses included');
  assert.equal(level.soundtrack,null,'a level that is not a game asks for no music');

  // The sign is painted: the picture is laid on the board, and a rebuild finds it without asking again.
  const painted=await page.evaluate(async code=>{
   const v=window.viewer,pictures=()=>v.pendingPaintings().filter(job=>job.kind!=='surface'),[job]=pictures(),canvas=document.createElement('canvas');canvas.width=job.width;canvas.height=job.height;
   const g=canvas.getContext('2d');g.fillStyle='#e9dcc0';g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle='#b3261e';g.fillRect(80,60,canvas.width-160,canvas.height-120);
   const laid=v.applyPainting(job.key,canvas),sign=v.scene.getObjectByName('tavern_sign'),image=sign.material.map?.image;
   const left=pictures().length;
   await v.applyModuleCode(window.normalize(code),'replace',{kind:'level'});
   const again=v.scene.getObjectByName('tavern_sign'),root=v.scene.getObjectByName('GeneratedObject');
   return {laid,width:image?.width,left,rebuilt:pictures().length,kept:again.material.map?.image?.width,recorded:root.userData.generatedAssets,exported:v.describeExport().paintings,key:job.key};
  },village);
  assert.equal(painted.laid,1); assert.equal(painted.width,2176); assert.equal(painted.left,0);
  assert.deepEqual([painted.rebuilt,painted.kept],[0,2176],'a scene rebuilt keeps its paintings');
  assert.ok(painted.recorded.some(item=>item.key===painted.key)&&painted.recorded.every(item=>typeof item.key==='string'),'the scene records what it asked to have painted, as plain data');
  assert.deepEqual(painted.exported,[painted.key],'so an exported page can carry it');

  // The cart is made on its own and stood where the sketch was; the level source is carried unchanged.
  const detailed=await page.evaluate(async([code,piece])=>{
   const {composeSetPieces,splitSetPieces,planSetPieces}=window.pieces,v=window.viewer;
   const plan=planSetPieces(v.describeSetPieces().candidates,{entry:v.describeSetPieces().entry}),cart=plan.find(item=>item.title==='Hay cart');
   const whole=composeSetPieces(code,[{...cart,code:piece}]);
   const seen=await window.shown(whole,'level','A harbour village street');
   const root=v.scene.getObjectByName('GeneratedObject'),sketch=root.getObjectByName('hay_cart'),holder=sketch.children.find(child=>child.userData.setPiece);
   let sketched=0,made=0,scanned=0;
   sketch.traverse(n=>{if(!n.isMesh)return;let visible=true,inPiece=false;for(let at=n;at&&at!==root;at=at.parent){if(!at.visible)visible=false;if(at===holder)inPiece=true;}
    if(visible&&inPiece){made++;if(/^scanned:/.test(n.material.name))scanned++;}else if(visible)sketched++;});
   const box=v.scene.position.clone().constructor,bounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]},point=new box();
   holder.updateWorldMatrix(true,true);
   holder.traverse(n=>{if(!n.isMesh)return;const at=n.geometry.attributes.position;for(let i=0;i<at.count;i++){point.fromBufferAttribute(at,i).applyMatrix4(n.matrixWorld);point.toArray().forEach((value,axis)=>{bounds.min[axis]=Math.min(bounds.min[axis],value);bounds.max[axis]=Math.max(bounds.max[axis],value);});}});
   return {seen,plan:plan.map(item=>item.title),targets:cart.targets,same:splitSetPieces(whole).level.trim()===code.trim(),sketched,made,scanned,length:Math.max(bounds.max[0]-bounds.min[0],bounds.max[2]-bounds.min[2]),floor:bounds.min[1]};
  },[village,cartPiece]);
  assert.equal(detailed.plan[0],'Building','the largest things are detailed first');
  assert.deepEqual(detailed.targets,['hay_cart']);
  assert.ok(detailed.same,'the level a model is shown again is the level alone');
  assert.deepEqual(detailed.seen.report.map(item=>[item.title,item.ok,item.placed]),[['Hay cart',true,1]]);
  assert.equal(detailed.sketched,0,'the board on discs is no longer drawn');
  assert.ok(detailed.made>=15,`the cart made on its own stands in its place (${detailed.made} parts)`);
  assert.ok(detailed.scanned>=10,'and it has the finish a single object gets: its planks are photographed wood');
  assert.ok(Math.abs(detailed.length-2.4)<.05&&Math.abs(detailed.floor)<.05,`at the size and on the floor of the sketch (${detailed.length.toFixed(2)} m)`);
  assert.ok(!detailed.seen.candidates.includes('Hay cart'),'a thing already made is not made again');
  assert.equal(detailed.seen.windows,4,'and the rest of the level is as it was');

  const played=await page.evaluate(code=>window.shown(code,'game','A calm stroll through a harbour village'),game);
  assert.deepEqual([played.windows,played.doors,played.roofs,played.surfaces.plaster],[4,2,4,2],'a game is built to the standard of a level');
  assert.equal(played.paintings.length,0,'and finds the sign already painted');
  assert.ok(await page.evaluate(()=>!!window.viewer._activeEngine.GAME.active.actors.get('player')),'the game still plays');
  assert.equal(played.soundtrack?.kind,'music');
  assert.equal(played.soundtrack.mood,'calm','the music a game asks for is in the mood of its own words');
  assert.match(played.soundtrack.prompt,/Market day/);
  assert.ok(await page.evaluate(()=>!!document.querySelector('[data-game-sound]')),'and the player can switch its sound off');

  const object=await page.evaluate(code=>window.shown(code,'object','A small timber garden shed'),shed);
  assert.deepEqual([object.windows,object.doors],[1,1],'on a single object, what is named a window or a door is made one');
  assert.equal(object.pasted,2,'and a dark rectangle nobody named is left alone: it may be a vent, a screen or a label');
  assert.equal(object.roofs,1);
  assert.equal(object.surfaces.wood,1,'walls named for their planks are planked');
  assert.equal(object.paintings.length,1,'its sign asks for a picture too');

  // A drawn style is the brief's decision: the same source is shown exactly as it was modelled.
  const drawn=await page.evaluate(code=>window.shown(code,'level','A low-poly harbour village'),village);
  assert.deepEqual([drawn.windows,drawn.doors,drawn.pasted,drawn.roofs,Object.keys(drawn.surfaces).length,drawn.paintings.length,drawn.surfaced.length],[0,0,0,0,0,0,0]);
  assert.equal(drawn.drawnDark,6);
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});
