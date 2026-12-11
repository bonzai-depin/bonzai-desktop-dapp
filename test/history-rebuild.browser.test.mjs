import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// An island park as a model writes it when it follows half the contract: grown trees and photographed grass from the
// helpers, and for the sea a see-through blue slab kept in a group called `terrain`. Asked only for "an island", it
// titles its own work "Low-poly island park" and calls it stylized.
const park=`setObjectInfo({title:'Low-poly island park',description:'A stylized island with a lawn, a plaza, a path and a jetty'});
 root.userData.worldScale=true;
 const terrain=new THREE.Group();terrain.name='terrain';root.add(terrain);
 const sea=new THREE.Mesh(new THREE.BoxGeometry(160,6,160),new THREE.MeshStandardMaterial({color:0x1e6fb0,transparent:true,opacity:.7,roughness:.25}));sea.position.y=-3;terrain.add(sea);
 const island=new THREE.Mesh(new THREE.CylinderGeometry(30,30,7,48),new THREE.MeshStandardMaterial({color:0x6b5a3a,roughness:.95}));island.name='island';island.position.y=-2.5;terrain.add(island);
 const lawn=new THREE.Mesh(new THREE.PlaneGeometry(56,56),new THREE.MeshStandardMaterial({color:0x4a7a3a,roughness:.95}));lawn.name='lawn';lawn.rotation.x=-Math.PI/2;lawn.position.y=1.02;terrain.add(lawn);
 const plaza=new THREE.Mesh(new THREE.CylinderGeometry(6,6,.06,40),new THREE.MeshStandardMaterial({color:0x2a2c33,roughness:.9}));plaza.name='plaza';plaza.position.set(-2,1.06,-8);root.add(plaza);
 const field=new THREE.Mesh(new THREE.BoxGeometry(14,.05,11),new THREE.MeshStandardMaterial({color:0x4a3526,roughness:1}));field.name='field';field.position.set(14,1.05,6);root.add(field);
 const jetty=new THREE.Mesh(new THREE.BoxGeometry(12,.2,8),new THREE.MeshStandardMaterial({color:0x8a7a5a,roughness:.9}));jetty.name='jetty';jetty.position.set(-20,-1,31);root.add(jetty);
 root.add(H.trees('broadleaf',[[8,1,-18],[12,1,-15],[15,1,-19],[11,1,-21]],{height:9}));
 root.userData.entry={x:0,y:2.7,z:16};`;

// A picture that is plainly not of this scene: what the card showed before. Large enough to be shown: a card leaves
// out a picture of a few pixels.
const stale='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="72"><rect width="128" height="72" fill="#b33"/></svg>');

test('a stored result is built again with the engine as it is, and its card shows the picture of that',{skip:!url,timeout:300000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body style="margin:0;background:var(--bz-bg)"><div id="app"></div></body></html>');
  await page.evaluate(async({code,stale})=>{
   const source=await fetch('/src/components/Generative3D.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   await import('/src/App.vue?vue&type=style&index=0&lang.css');
   const {createApp}=await import(runtime);const {default:Component,normalizeLLMCode}=await import('/src/components/Generative3D.vue');
   const {createI18nPlugin}=await import('/src/i18n/index.js');
   const entry=(id,prompt,body,extra={})=>({id,type:'object',timestamp:Date.now()-60000,createdAt:new Date().toISOString(),nft:null,prompt,code:normalizeLLMCode(body),mode:'level',assetKind:'level',success:true,model:'test-model',
    thumbnail:stale,screenshots:[{name:'preview',label:'Preview',dataUrl:stale,quality:'ultra'}],...extra});
   window.saved={unifiedObjectInferences:[
    entry('yard','A paved yard',"const g=new THREE.Mesh(new THREE.BoxGeometry(20,1,20),MAT.stone);g.position.y=-.5;g.name='ground';root.add(g);root.userData.worldScale=true;"),
    entry('island','An island with a park and a jetty',code,{designSignature:'kept',notes:'kept'}),
   ]};
   // A result whose code no longer builds: it names a helper that does not exist.
   window.saved.unifiedObjectInferences.unshift(entry('broken','A lighthouse','root.add(H.noSuchHelper());'));
   window.chatCalls=0;
   window.electronAPI={store:{get:async(k,f)=>window.saved[k]??f,set:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v));}},checkModel:async()=>true,loadModel:async()=>({success:true}),resetChat:async()=>{},chat:async()=>{window.chatCalls++;return {text:''};},getSystemInfo:async()=>({})};
   const stores=await import('/src/stores/inferenceStore.js');await stores.loadObjectInferences();
   window.app=createApp(Component).use(createI18nPlugin());window.vm=window.app.mount('#app');
  },{code:park,stale});
  await page.waitForFunction(()=>window.vm.threeViewer?.isReady,{timeout:60000});
  await page.waitForSelector('.history-item');
  const cards=page.locator('.history-item');
  assert.equal(await cards.count(),3);
  // Newest first: the island is the first card. Every action a card has can be reached without scrolling it sideways.
  const island=cards.first(),before=await island.locator('.three-history-preview img').getAttribute('src');
  assert.equal(before,stale);
  const reach=await island.locator('.bz-gen-action').evaluateAll(nodes=>{const row=nodes[0].parentElement.getBoundingClientRect();return nodes.map(node=>{const r=node.getBoundingClientRect();return {label:node.getAttribute('aria-label'),inside:r.left>=row.left-1&&r.right<=row.right+1&&r.width>0};});});
  assert.deepEqual(reach.filter(action=>!action.inside),[],'no action is cut off');
  assert.ok(reach.some(action=>action.label==='Rebuild')&&reach.some(action=>action.label==='Retry'));

  await island.getByRole('button',{name:'Rebuild',exact:true}).click();
  await page.waitForFunction(()=>/preview is updated|Could not rebuild/.test(document.querySelector('.bz-3d-rebuild')?.textContent||''),null,{timeout:120000});
  assert.match(await page.locator('.bz-3d-rebuild').textContent(),/Rebuilt with the current engine\. The preview is updated\./);
  assert.deepEqual(errors,[]);

  const after=await page.evaluate(()=>{
   const v=window.vm.threeViewer,root=v.scene.getObjectByName('GeneratedObject');let horizon=0,surfaces=0,slab=null;
   root.traverse(node=>{if(node.name==='water_horizon')horizon++;else if(node.isMesh&&node.material?.waterUniforms&&node.visible)surfaces++;if(node.isMesh&&node.userData.retired==='water')slab=node;});
   const records=window.saved.unifiedObjectInferences,island=records.find(item=>item.id==='island'),yard=records.find(item=>item.id==='yard');
   return {horizon,surfaces,slabShown:slab?.visible,slabWide:slab&&Math.round(new v.camera.position.constructor().copy(slab.geometry.boundingBox.max).sub(slab.geometry.boundingBox.min).x),count:records.length,ids:records.map(item=>item.id),
    thumb:island.thumbnail.slice(0,island.thumbnail.indexOf(',')+1),bytes:island.thumbnail.length,shots:island.screenshots.map(shot=>[shot.label,shot.dataUrl===island.thumbnail]),previewed:island.previewedAt>0,
    kept:[island.prompt,island.designSignature,island.notes,island.model,island.mode],sameCode:island.code.includes("terrain.name='terrain'"),yard:yard.thumbnail.slice(0,24),yardPreviewed:yard.previewedAt??null,chat:window.chatCalls};
  });
  // The scene on show is the island as the engine builds it now: its slab of sea is water that runs to the horizon,
  // though its model called it low-poly and kept its sea in a group called terrain.
  assert.deepEqual([after.horizon,after.surfaces,after.slabShown,after.slabWide],[1,1,false,160]);
  // The card shows that picture, and it is what was stored.
  const shown=await island.locator('.three-history-preview img').getAttribute('src');
  // A picture of the scene, and one small enough to keep: the history is written whole each time it is saved, so a
  // full canvas as a PNG of megabytes in every entry is what made pictures go missing.
  assert.ok(shown.startsWith('data:image/jpeg;base64,')&&shown.length>20000&&shown.length<1500000,`a rendered picture, ${shown.length} characters`);
  assert.equal(after.thumb,'data:image/jpeg;base64,'); assert.equal(after.bytes,shown.length); assert.ok(after.previewed);
  assert.deepEqual(after.shots,[['Preview',true]]);
  // Nothing else about the result changed, no other result was touched, none was added, and no model was asked.
  assert.deepEqual(after.kept,['An island with a park and a jetty','kept','kept','test-model','level']); assert.ok(after.sameCode);
  assert.deepEqual([after.count,after.ids,after.yard,after.yardPreviewed,after.chat],[3,['broken','yard','island'],stale.slice(0,24),null,0]);
  // The picture is of an open sea: blue water reaches the top corners of the frame, where the old square sea left sky.
  const sea=await page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const g=canvas.getContext('2d');g.drawImage(image,0,0);
   const at=(x,y)=>[...g.getImageData(Math.round(image.width*x),Math.round(image.height*y),1,1).data].slice(0,3);return {left:at(.04,.7),right:at(.96,.7),bottom:at(.5,.95)};},shown);
  for(const [where,[r,,b]] of Object.entries(sea))assert.ok(b>r+25,`water at the ${where} edge of the picture: ${sea[where]}`);

  // A result that can no longer be built says so and keeps the picture it had.
  const broken=cards.nth(2);
  await broken.getByRole('button',{name:'Rebuild',exact:true}).click();
  await page.waitForFunction(()=>/Could not rebuild/.test(document.querySelector('.bz-3d-rebuild')?.textContent||''),null,{timeout:60000});
  assert.equal(await broken.locator('.three-history-preview img').getAttribute('src'),stale);
  assert.equal(await page.evaluate(()=>window.saved.unifiedObjectInferences.find(item=>item.id==='broken').previewedAt??null),null);
  assert.ok(await island.getByRole('button',{name:'Rebuild',exact:true}).isEnabled(),'and the next rebuild can start');
 } finally { await browser.close(); }
});

// What the model answers a retry with: the same island, built differently each time it is asked.
const retried=n=>`setObjectInfo({title:'Island ${n}',description:'An island with a park and a jetty'});
 root.userData.worldScale=true;
 const sea=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0x1f6f9f,roughness:.2}));sea.name='sea';sea.rotation.x=-Math.PI/2;sea.position.y=-.4;root.add(sea);
 const island=new THREE.Mesh(new THREE.CylinderGeometry(${22+n*3},${26+n*3},6,${40+n*4}),new THREE.MeshStandardMaterial({color:0x6b5a3a,roughness:.95}));island.name='island_${n}';island.position.y=-2;root.add(island);
 for(let i=0;i<${n+2};i++){const hut=new THREE.Mesh(new THREE.BoxGeometry(3,${2+n},3),new THREE.MeshStandardMaterial({color:0x8a6a4a,roughness:.9}));hut.name='hut_'+i;hut.position.set(-8+i*6,${2+n/2},-4);root.add(hut);}
 root.userData.entry={x:0,y:2.7,z:10};`;

test('Retry puts the new result in the place of the one it was asked from',{skip:!url,timeout:420000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body style="margin:0;background:var(--bz-bg)"><div id="app"></div></body></html>');
  await page.evaluate(async({code,stale,replies})=>{
   const source=await fetch('/src/components/Generative3D.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   await import('/src/App.vue?vue&type=style&index=0&lang.css');
   const {createApp}=await import(runtime);const {default:Component,normalizeLLMCode}=await import('/src/components/Generative3D.vue');
   const {createI18nPlugin}=await import('/src/i18n/index.js');
   const entry=(id,prompt,body,extra={})=>({id,type:'object',timestamp:Date.now()-60000,createdAt:new Date().toISOString(),nft:null,prompt,code:normalizeLLMCode(body),mode:'level',assetKind:'level',success:true,model:'test-model',
    thumbnail:stale,screenshots:[{name:'preview',label:'Preview',dataUrl:stale,quality:'ultra'}],...extra});
   window.saved={unifiedObjectInferences:[
    entry('yard','A paved yard',"const g=new THREE.Mesh(new THREE.BoxGeometry(20,1,20),MAT.stone);g.position.y=-.5;g.name='ground';root.add(g);root.userData.worldScale=true;"),
    entry('island','An island with a park and a jetty',code),
    entry('lagoon','A lagoon at dusk',"const g=new THREE.Mesh(new THREE.CylinderGeometry(12,12,1,32),MAT.stone);g.position.y=-.5;g.name='ground';root.add(g);root.userData.worldScale=true;",{nft:{tokenId:'7',contractAddress:'0x0000000000000000000000000000000000000001',transactionHash:'0x01'}}),
   ]};
   window.asked=0;window.round=-1;window.fail=false;window.replies=replies;
   window.electronAPI={store:{get:async(k,f)=>window.saved[k]??f,set:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v));}},checkModel:async()=>true,loadModel:async()=>({success:true}),resetChat:async()=>{},getSystemInfo:async()=>({}),
    analyzeLocalImage:async()=>({response:JSON.stringify({score:.9,silhouette:.9,proportions:.9,materials:.9,criticalDetails:.9,verdict:'pass',defects:[]})}),
    chat:async prompt=>{
     if(window.fail)throw new Error('Local model unavailable');
     if(prompt.startsWith('Design a coherent functional assembly'))return {text:'not JSON'};
     window.asked++;return {text:window.replies[window.round]};
    }};
   const stores=await import('/src/stores/inferenceStore.js');await stores.loadObjectInferences();
   window.app=createApp(Component).use(createI18nPlugin());window.vm=window.app.mount('#app');
  },{code:park,stale,replies:[1,2,3,4].map(retried)});
  await page.waitForFunction(()=>window.vm.threeViewer?.isReady&&window.vm.isModel,null,{timeout:60000});
  await page.waitForSelector('.history-item');
  const cards=page.locator('.history-item');
  // Newest first: the lagoon, the island, the yard.
  assert.equal(await cards.count(),3);
  const state=()=>page.evaluate(()=>{const records=window.saved.unifiedObjectInferences,shown=records.filter(item=>item.success!==false),project=window.vm.gameProject;
   return {ids:shown.map(item=>item.id),prompts:shown.map(item=>item.prompt),titles:shown.map(item=>item.code.match(/title:'([^']+)'/)?.[1]??''),thumbs:shown.map(item=>item.thumbnail.slice(0,item.thumbnail.indexOf(',')+1)),failed:records.length-shown.length,
    minted:shown.map(item=>!!item.nft),levels:project.levels.map(level=>[level.title,level.sourceInferenceId,level.code.match(/title:'([^']+)'/)?.[1]??'']),order:project.levelOrder.length,status:window.vm.lastStatus,loading:window.vm.isLoading,prompt:window.vm.form.prompt};});
  const retry=async(card,settled)=>{const asked=await page.evaluate(()=>{window.round++;return window.asked;});await card.getByRole('button',{name:'Retry',exact:true}).click();
   await page.waitForFunction(({asked,settled})=>(settled||window.asked>asked)&&!window.vm.isLoading&&!window.vm.threeViewer.isGenerating,{asked,settled},{timeout:150000});};
  assert.match(await cards.nth(1).getByRole('button',{name:'Retry',exact:true}).getAttribute('title'),/replace this result/);

  await retry(cards.nth(1));
  let now=await state();
  // Still three results, in the same order: the island's place holds the new one, and the old one is gone.
  assert.equal(await cards.count(),3,JSON.stringify(now));
  assert.deepEqual([now.ids[0],now.ids[2],now.ids.includes('island'),now.ids.length],['yard','lagoon',false,3],JSON.stringify(now));
  assert.deepEqual([now.prompts[1],now.titles[1],now.thumbs[1]],['An island with a park and a jetty','Island 1','data:image/jpeg;base64,']);
  const first=now.ids[1],shown=await cards.nth(1).locator('.three-history-preview img').getAttribute('src');
  assert.ok(shown.startsWith('data:image/jpeg;base64,')&&shown.length>20000,`the card shows the picture of the new result: ${shown.length} characters of ${shown.slice(0,30)}`);
  // The others are as they were, and the level the game has is the new one.
  assert.deepEqual([now.thumbs[0],now.thumbs[2]],[stale.slice(0,24),stale.slice(0,24)]);
  assert.deepEqual(now.levels,[['An island with a park and a jetty',first,'Island 1']]);

  // Asked again, it replaces again: one result and one level, not one more of each.
  await retry(cards.nth(1));
  now=await state();
  assert.equal(await cards.count(),3,JSON.stringify(now));
  assert.deepEqual([now.ids[0],now.ids[2],now.ids.includes(first),now.titles[1]],['yard','lagoon',false,'Island 2'],JSON.stringify(now));
  const second=now.ids[1];
  assert.deepEqual([now.levels,now.order],[[['An island with a park and a jetty',second,'Island 2']],1]);

  // A retry that fails leaves the result it was asked from where it is.
  await page.evaluate(()=>{window.fail=true;});
  await retry(cards.nth(1),true);
  now=await state();
  assert.equal(await cards.count(),3,JSON.stringify(now));
  assert.deepEqual([now.ids,now.titles[1]],[['yard',second,'lagoon'],'Island 2'],JSON.stringify(now));
  assert.deepEqual(now.levels.map(level=>level[1]),[second]);
  await page.evaluate(()=>{window.fail=false;window.round--;});

  // A tokenized result is what its token points at: it is kept, and the new result is added beside it.
  assert.match(await cards.first().getByRole('button',{name:'Retry',exact:true}).getAttribute('title'),/tokenized/);
  await retry(cards.first());
  now=await state();
  assert.equal(await cards.count(),4,JSON.stringify(now));
  assert.deepEqual([now.ids.slice(0,3),now.minted,now.prompts[3]],[['yard',second,'lagoon'],[false,false,true,false],'A lagoon at dusk'],JSON.stringify(now));
  assert.deepEqual(errors,[]);
 } finally { await browser.close(); }
});
