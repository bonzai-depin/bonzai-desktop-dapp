import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// A token is worth what its owner can do with it away from BonzAI. What a 3D mint
// publishes is built here exactly as the mint builds it, then used the way a
// stranger would: the model read as plain glTF, the page played inside a locked
// frame on somebody else's site, with the network closed.
const game=`setObjectInfo({title:'Market day',description:'A calm stroll to the bakery'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(40,1,40),new THREE.MeshStandardMaterial({color:0x5fa043,roughness:.95}));ground.position.y=-.5;ground.name='ground';root.add(ground);
 const wall=new THREE.Mesh(new THREE.BoxGeometry(6,3,.4),new THREE.MeshStandardMaterial({color:0x6f9fc0,roughness:.9}));wall.name='wall';wall.position.set(0,1.5,-4);root.add(wall);
 const sign=new THREE.Mesh(new THREE.BoxGeometry(1.6,.8,.05),new THREE.MeshStandardMaterial({color:0x6b4a2a}));sign.name='bakery_sign';sign.position.set(0,2.2,-3.77);root.add(sign);
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(0,.9,6);root.add(hero);
 const session=GAME.create({title:'Market day',description:'A calm stroll to the bakery',objectives:[{id:'loaves',type:'collect',tag:'loaf',target:1,label:'Collect a loaf'}]});session.player(hero,{speed:5,camera:false});
 const loaf=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xd9a45a}));loaf.position.set(0,.5,2);root.add(loaf);
 session.actor('loaf',loaf,{tags:['loaf']});session.trigger('pick',loaf,{radius:.7,onEnter:g=>g.collect('loaf',1,'loaf')});session.start();`;

test('what a 3D mint publishes is used with no BonzAI: the model is whole glTF and the page plays in a locked frame on another site',{skip:!url,timeout:600000},async t=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']}));
 let html='';
 // Two addresses: where the page is kept (a gateway, to a visitor) and the site that shows it.
 const gateway=http.createServer((request,response)=>{response.writeHead(200,{'content-type':'text/html; charset=utf-8'});response.end(html);});
 const site=http.createServer((request,response)=>{response.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  response.end(`<!doctype html><title>Somebody's site</title><body style="margin:0"><iframe id="play" sandbox="allow-scripts allow-pointer-lock" allow="fullscreen" style="border:0;width:100vw;height:100vh" src="http://127.0.0.1:${gateway.address().port}/"></iframe>`);});
 await Promise.all([gateway,site].map(server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html><head><base href="${url}/"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>`);
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.portable=await import('/src/services/portableAsset.service.js');
   window.glb=await import('/src/components/gen3d/glbExport.js');
   window.assets=await import('/src/services/sceneAssets.service.js');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});

  const made=await page.evaluate(async code=>{
   const v=window.viewer,module=window.normalize(code);
   // The workspace painted the sign once; the picture is kept on this device and nowhere in the code.
   await v.applyModuleCode(module,'replace',{kind:'game'});
   const [job]=v.pendingPaintings(),canvas=document.createElement('canvas');canvas.width=job.width;canvas.height=job.height;
   const g=canvas.getContext('2d');g.fillStyle='#e9dcc0';g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle='#b3261e';g.fillRect(60,60,canvas.width-120,canvas.height-120);
   await window.assets.assetStore.put(job.key,await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.9)));
   const shown=v.scene.getObjectByName('GeneratedObject');
   // The mint builds the record by itself, off screen, and leaves the scene on show alone.
   const out=await window.portable.buildPortableAsset({code:module,title:'Market day',kind:'game',brief:'A calm stroll to the bakery'});
   const view=new DataView(out.glb.buffer,out.glb.byteOffset,out.glb.byteLength),json=JSON.parse(new TextDecoder().decode(out.glb.subarray(20,20+view.getUint32(12,true))));
   return {facts:out.facts,again:window.glb.glbFacts(out.glb),kind:out.kind,engine:out.engine,pageName:out.pageName,parts:out.parts,pageBytes:out.page.byteLength,
    images:(json.images??[]).map(image=>image.mimeType),names:(json.nodes??[]).map(node=>node.name).filter(Boolean),
    points:(json.meshes??[]).flatMap(mesh=>mesh.primitives).filter(primitive=>primitive.mode===0).length,
    untouched:v.scene.getObjectByName('GeneratedObject')===shown,hosts:document.querySelectorAll('[aria-hidden="true"][style*="-10000px"]').length,
    html:new TextDecoder().decode(out.page)};
  },game);
  assert.deepEqual(errors,[]);
  t.diagnostic(`model ${(made.facts.bytes/1048576).toFixed(1)} MB: ${made.facts.meshes} meshes, ${made.facts.textures} textures (${[...new Set(made.images)].join(', ')}); page ${(made.pageBytes/1048576).toFixed(1)} MB: ${made.parts.scans} scans, ${made.parts.paintings} painting`);
  assert.equal(made.kind,'game'); assert.match(made.engine,/^three\.js r\d+$/); assert.equal(made.pageName,'market-day.html');
  assert.equal(made.untouched,true,'the scene on show is not replaced'); assert.equal(made.hosts,0,'and the off-screen viewer is gone');

  // The model: one file any 3D tool opens, with every texture inside it.
  assert.deepEqual(made.again,made.facts);
  assert.equal(made.facts.selfContained,true,'no texture or buffer outside the file');
  assert.ok(made.facts.meshes>=4,`ground, wall, sign, hero and loaf are in it (${made.facts.meshes} meshes)`);
  assert.ok(made.facts.textures>=4,`with the photographed surfaces and the painted sign (${made.facts.textures} textures)`);
  assert.ok(made.images.includes('image/jpeg'),'opaque textures are JPEG, so a level is tens of megabytes, not hundreds');
  assert.ok(made.facts.bytes>1e5&&made.facts.bytes<80e6,`a model of ${(made.facts.bytes/1048576).toFixed(1)} MB`);
  assert.ok(made.names.some(name=>/ground/i.test(name))&&made.names.some(name=>/sign/i.test(name)),'parts keep their names');
  // What the engine grew and set loose on the ground belongs to the level and is in its model; the dust in its air is an effect, and is not.
  assert.ok(made.names.includes('ground_cover')&&made.names.includes('grass'),`plants are shapes (${made.names.join(', ')})`);
  assert.ok(!made.names.includes('air_motes')&&made.points===0,'motes of dust are left to the page, which moves them');

  // The page: the whole game, the painting included, pointing at nothing.
  assert.equal(made.parts.paintings,1,'the picture painted for the sign travels with the page');
  assert.ok(made.parts.scans>=3);
  assert.doesNotMatch(made.html,/(src|href)=["'](?!data:)/,'it points at nothing outside itself');
  assert.ok(made.pageBytes>5e6&&made.pageBytes<60e6,`a page of ${(made.pageBytes/1048576).toFixed(1)} MB`);
  await page.close();

  // Somebody else's site shows it in a frame that may run scripts and nothing more: no storage, no parent, no network.
  html=made.html;
  const visitor=await browser.newPage({viewport:{width:1280,height:800}});const failures=[],requests=[];
  visitor.on('pageerror',e=>failures.push(e.message));visitor.on('console',m=>{if(m.type()==='error')failures.push(m.text().slice(0,200));});
  await visitor.route('**/*',route=>{const address=route.request().url();if(address.startsWith('http://127.0.0.1:'))return route.continue();requests.push(address.slice(0,120));return route.abort();});
  await visitor.goto(`http://127.0.0.1:${site.address().port}/`);
  const frame=visitor.frameLocator('#play');
  await frame.locator('.bonzai-player-cover__play:not([disabled])').waitFor({timeout:90000});
  assert.match(await frame.locator('.bonzai-player-cover').innerText(),/Market day[\s\S]*Play/);
  await frame.locator('.bonzai-player-cover__play').click();
  const inner=visitor.frames().find(f=>f!==visitor.mainFrame());
  await inner.waitForFunction(()=>document.querySelector('.bonzai-player-cover')?.hidden||document.querySelector('.bonzai-player-cover__note')?.dataset.failed,null,{timeout:120000});
  const state=await inner.evaluate(()=>({failed:document.querySelector('.bonzai-player-cover__note')?.dataset.failed?document.querySelector('.bonzai-player-cover__note').textContent:null,
   hud:document.querySelector('.bonzai-game-hud')?.innerText?.replace(/\s+/g,' ')??'',locked:(()=>{try{return !window.localStorage;}catch{return true;}})(),origin:window.origin}));
  assert.equal(state.failed,null);
  assert.equal(state.origin,'null','the frame has no origin of its own');
  assert.equal(state.locked,true,'and no storage: the page needs none');
  assert.match(state.hud,/Market day/); assert.match(state.hud,/Collect a loaf/);
  assert.deepEqual(requests,[],'it asked the network for nothing');
  assert.deepEqual([...new Set(failures)],[]);
 } finally { await browser.close(); gateway.close(); site.close(); }
});

// A scene changed in the viewer's edit mode keeps its changes in its source. What is minted is the scene as it was left.
const cove=`setObjectInfo({title:'Quiet cove',description:'A hut on a green'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(60,1,60),MAT.surface('grass'));ground.position.y=-.5;ground.name='ground';root.add(ground);
 const hut=new THREE.Mesh(new THREE.BoxGeometry(5,3,4),new THREE.MeshStandardMaterial({color:0xb9a58a,roughness:.9}));hut.name='hut';hut.position.set(0,1.5,-6);root.add(hut);`;
const tower=`const shaft=new THREE.Mesh(new THREE.BoxGeometry(2,7,2),new THREE.MeshStandardMaterial({color:0x8a8f96,roughness:.8}));shaft.name='watchtower_shaft';shaft.position.y=3.5;root.add(shaft);`;
const range=`const peak=new THREE.Mesh(new THREE.ConeGeometry(40,30,8),new THREE.MeshStandardMaterial({color:0x6f7f6a,roughness:1}));peak.name='mountain';peak.position.set(0,15,-120);root.add(peak);`;

test('an edited level is minted as it was left: the thing built again, the new surroundings and the surface painted again',{skip:!url,timeout:600000},async t=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html><head><base href="${url}/"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>`);
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.portable=await import('/src/services/portableAsset.service.js');
   window.edits=await import('/src/components/gen3d/sceneEdits.js');
   window.surfaces=await import('/src/components/gen3d/paintedSurfaces.js');
   window.assets=await import('/src/services/sceneAssets.service.js');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});
  const made=await page.evaluate(async({cove,tower,range})=>{
   const v=window.viewer,{replacePart,replaceBackground,repaintSurface,readSceneEdits}=window.edits;
   // The three edits, written into the source the way the workspace writes them.
   let code=window.normalize(cove);
   await v.applyModuleCode(code,'replace',{kind:'level'});
   const shown=v.scene.getObjectByName('GeneratedObject'),land=shown.getObjectByName('ground'),said=window.surfaces.surfaceSaid(land,land.material,'ground');
   const before=v.pendingPaintings().map(job=>job.key);
   code=replacePart(code,{title:'Watchtower',target:'hut',size:[5,3,4],seed:'edit:hut',code:tower}).code;
   code=replaceBackground(code,{title:'Mountain range',seed:'background:1',code:range}).code;
   code=repaintSurface(code,{kind:said.kind,description:said.description,match:said.match,seed:77});
   code=window.normalize(code);
   // The workspace painted the ground again: the picture is on this device under the key of the new seed.
   await v.applyModuleCode(code,'replace',{kind:'level'});
   const wanted=v.pendingPaintings(),fresh=wanted.filter(job=>!before.includes(job.key));
   for(const job of wanted){const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const g=canvas.getContext('2d');g.fillStyle='#4f8a3a';g.fillRect(0,0,256,256);g.fillStyle='#5b9a44';for(let i=0;i<40;i++)g.fillRect((i*53)%256,(i*97)%256,9,9);
    await window.assets.assetStore.put(job.key,await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.9)));}
   const out=await window.portable.buildPortableAsset({code,title:'Quiet cove',kind:'level',brief:'A hut on a green'});
   const view=new DataView(out.glb.buffer,out.glb.byteOffset,out.glb.byteLength),json=JSON.parse(new TextDecoder().decode(out.glb.subarray(20,20+view.getUint32(12,true))));
   const node=name=>(json.nodes??[]).find(item=>item.name===name);
   const html=new TextDecoder().decode(out.page);
   return {edits:(({pieces,repaints})=>({pieces:pieces.map(piece=>[piece.title,!!piece.background]),repaints:repaints.map(entry=>entry.seed)}))(readSceneEdits(code)),
    fresh:fresh.length,wanted:wanted.length,paintings:out.parts.paintings,kind:out.kind,facts:out.facts,
    shaft:node('watchtower_shaft')?.mesh!==undefined,mountain:node('mountain')?.mesh!==undefined,hut:node('hut')?{drawn:node('hut').mesh!==undefined}:null,
    unlit:(json.extensionsUsed??[]).includes('KHR_materials_unlit'),
    carries:{pieces:html.includes('watchtower_shaft')&&html.includes('mountain'),repaint:html.includes('H.repaint')}};
  },{cove,tower,range});
  assert.deepEqual(errors,[]);
  assert.deepEqual(made.edits,{pieces:[['Watchtower',false],['Mountain range',true]],repaints:[77]},'the source holds the three edits');
  assert.ok(made.fresh>=1,'the surface painted again waits for a painting of its own');
  // The model: the tower stands where the hut stood, the mountains surround the level, and the hut's sketch is gone.
  assert.equal(made.kind,'level'); assert.equal(made.facts.selfContained,true);
  assert.equal(made.shaft,true,'the thing built again is in the model'); assert.equal(made.mountain,true,'and so is what surrounds the level');
  assert.deepEqual(made.hut,{drawn:false},'what it replaced holds its place and is not drawn');
  assert.equal(made.unlit,false,'no switched-off material was written out as a shape');
  // The page: the same source, and every painting it asks for, the new one among them.
  assert.deepEqual(made.carries,{pieces:true,repaint:true});
  assert.equal(made.paintings,made.wanted,`the page carries the paintings the edited scene asks for (${made.paintings} of ${made.wanted})`);
  t.diagnostic(`edited level: model ${(made.facts.bytes/1048576).toFixed(1)} MB, ${made.facts.meshes} meshes; ${made.paintings} paintings in the page`);
 } finally { await browser.close(); }
});
