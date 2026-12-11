import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;
test('level editor selects, moves, places, regenerates, undoes and saves without starting a game',{skip:!url,timeout:180000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']}));
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});page.setDefaultTimeout(15000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body style="margin:0;background:var(--bz-bg)"><div id="app"></div></body></html>');
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/Generative3D.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   await import('/src/App.vue?vue&type=style&index=0&lang.css');
   const {createApp}=await import(runtime);const {default:Component}=await import('/src/components/Generative3D.vue');
   const {createI18nPlugin}=await import('/src/i18n/index.js');
   const {createGameProject,addLevel,addObjectAsset}=await import('/src/components/gen3d/gameProject.js');
   const project=createGameProject({title:'Courtyard'});
   addLevel(project,{title:'Courtyard',code:`
    const ground=new THREE.Mesh(new THREE.BoxGeometry(18,1,18),MAT.stone);ground.name='Ground';ground.position.y=-.5;root.add(ground);
    const platform=new THREE.Mesh(new THREE.BoxGeometry(5,2,5),MAT.stone);platform.name='Platform';platform.position.set(4,1,0);root.add(platform);
    const tower=new THREE.Group();tower.name='Tower';tower.position.set(-4,0,0);
    const base=new THREE.Mesh(new THREE.CylinderGeometry(1,1,3,24),MAT.copper);base.position.y=1.5;base.position.z=Math.random();base.name='Tower base';tower.add(base);
    const cap=new THREE.Mesh(new THREE.ConeGeometry(1.4,2,24),MAT.gold);cap.position.y=4;cap.name='Tower roof';tower.add(cap);root.add(tower);
    const trees=new THREE.InstancedMesh(new THREE.ConeGeometry(.6,2,12),MAT.clay,3);trees.name='Trees';for(let i=0;i<3;i++)trees.setMatrixAt(i,new THREE.Matrix4().makeTranslation(i*2,1,-5));root.add(trees);
   `});
   addObjectAsset(project,{title:'Lantern',code:`const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),MAT.gold);mesh.position.y=1;root.add(mesh);`});
   localStorage.setItem('bonzai-game-project',JSON.stringify(project));
   window.saved={};window.chatCalls=[];window.reply='root.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1,1),MAT.gold));';
   window.electronAPI={store:{get:async(k,f)=>window.saved[k]??f,set:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v));}},checkModel:async()=>true,loadModel:async()=>({success:true}),resetChat:async()=>{},chat:async prompt=>{window.chatCalls.push(prompt);return {text:window.reply};},getSystemInfo:async()=>({})};
   window.app=createApp(Component).use(createI18nPlugin());window.vm=window.app.mount('#app');
  });
  await page.waitForFunction(()=>window.vm.threeViewer?.isReady&&window.vm.threeViewer.scene.getObjectByName('GeneratedObject'),{timeout:60000});
  const previewLayout=await page.evaluate(async()=>{const {normalizeLLMCode}=await import('/src/components/Generative3D.vue');await window.vm.threeViewer.applyModuleCode(normalizeLLMCode(window.vm.activeLevel.code),'replace',{kind:'level'});return window.vm.threeViewer.scene.getObjectByName('Tower base').position.z;});
  await page.locator('.three-workspace-tabs').getByRole('button',{name:'Build',exact:true}).click();
  await page.waitForFunction(()=>window.vm.editorRevision>0&&!window.vm.editorBusy);
  await page.locator('.level-editor__bar').getByRole('button',{name:'Scene objects',exact:true}).click();
  await page.locator('[data-object-key]').filter({hasText:'Tower base'}).waitFor();
  const chooseObject=async key=>{const browse=page.getByRole('button',{name:'Browse scene objects',exact:true});if(await browse.count() && await browse.getAttribute('aria-expanded')==='false')await browse.click();await page.locator(`[data-object-key="${key}"]`).click();};
  const openRedesign=async()=>{if(await page.locator('.level-editor__regeneration').getAttribute('open')===null)await page.locator('.level-editor__regeneration summary').click();};
  assert.equal(await page.evaluate(()=>window.vm.threeViewer.scene.getObjectByName('Tower base').position.z),previewLayout,'opening the editor must preserve the generation preview layout');
  assert.equal(await page.getByRole('button',{name:'Explore',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer._activeEngine?.GAME?.active),false);
  assert.equal(await page.getByRole('button',{name:'Playtest',exact:true}).isEnabled(),true,'unfinished levels remain playable');
  const workspace=await page.evaluate(()=>{const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height};};return{canvas:rect('.viewer-wrapper'),inspector:rect('.level-editor__inspector'),tools:rect('.level-editor__bar'),assets:rect('.level-editor__library')};});
  assert.ok(workspace.inspector.x>workspace.canvas.x && workspace.inspector.right<=workspace.canvas.right,'inspector overlays the right of the full-width canvas');
  assert.ok(workspace.inspector.bottom<=workspace.canvas.bottom && workspace.inspector.y>=workspace.canvas.y,'inspector stays within the viewport');
  assert.ok(workspace.tools.bottom<=workspace.canvas.y+1,'tools stay above the canvas');
  assert.ok(workspace.assets.y>=workspace.canvas.bottom-1,'assets sit directly below the canvas');
  assert.equal(await page.locator('.level-editor__regenerate').count(),0,'no inactive AI form without an object');
  await page.locator('.viewer-container').screenshot({path:'/tmp/bonzai-editor-overview.png'});

  await page.locator('.level-editor__tabs').getByRole('button',{name:'Rules & Goals',exact:true}).click();
  await page.getByRole('button',{name:'Survive',exact:true}).click();
  await page.getByLabel('Seconds to survive').fill('20');
  await page.getByRole('button',{name:'Add objective',exact:true}).click();
  await page.waitForFunction(()=>window.vm.activeLevel.clearConditions.some(rule=>rule.type==='survive'&&rule.target===20));
  await page.locator('.viewer-container').screenshot({path:'/tmp/bonzai-game-rules.png'});
  await page.getByLabel('Describe gameplay',{exact:true}).scrollIntoViewIfNeeded();
  assert.equal(await page.getByLabel('Describe gameplay',{exact:true}).isVisible(),true);
  const designBox=await page.getByLabel('Describe gameplay',{exact:true}).boundingBox();
  assert.ok(designBox.width>=380 && designBox.height>=160,'design briefs get a usable multiline editor');
  await page.locator('.viewer-container').screenshot({path:'/tmp/bonzai-game-design.png'});
  await page.getByRole('button',{name:'Remove Survive 20 seconds',exact:true}).click();
  await page.locator('.level-editor__tabs').getByRole('button',{name:'Scene objects',exact:true}).click();
  await page.getByLabel('Find an object…',{exact:true}).fill('tower');
  assert.equal(await page.locator('[data-object-key]').count(),3);
  await page.getByLabel('Find an object…',{exact:true}).fill('not-an-object');
  assert.equal(await page.getByText('No matching objects.',{exact:true}).count(),1);
  await page.getByLabel('Find an object…',{exact:true}).fill('');
  await page.locator('.level-editor__assets').getByRole('button',{name:'Lantern',exact:true}).click();
  assert.equal(await page.getByText('Click a surface to place your asset.',{exact:true}).count(),1);
  await page.getByRole('button',{name:'Cancel placement',exact:true}).click();
  await page.getByLabel('Level options',{exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Move earlier',exact:true}).isVisible(),true);
  await page.getByLabel('Level options',{exact:true}).click();
  await page.getByRole('button',{name:'Close inspector',exact:true}).click();
  // Click the actual tower in the viewport, then drag its X handle.
  await page.locator('.viewer-wrapper canvas').first().scrollIntoViewIfNeeded();
  const clickPoint=await page.evaluate(()=>{const v=window.vm.threeViewer,r=v.renderer.domElement.getBoundingClientRect(),p=v.scene.getObjectByName('Tower base').position.clone();v.scene.getObjectByName('Tower').localToWorld(p);p.project(v.camera);return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};});
  await page.mouse.click(clickPoint.x,clickPoint.y);
  await page.waitForFunction(()=>window.vm.levelEditor.getSelection()?.title==='Tower');
  const handle=await page.evaluate(()=>{const v=window.vm.threeViewer,r=v.renderer.domElement.getBoundingClientRect(),helper=v.scene.children.find(n=>n.isTransformControlsRoot),g=helper?.controls;window.testGizmo=g;
   const mesh=g._gizmo.picker.translate.children.find(n=>n.name==='X');mesh.geometry.computeBoundingBox();const p=mesh.geometry.boundingBox.getCenter(mesh.position.clone());mesh.localToWorld(p);p.project(v.camera);return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};});
  await page.mouse.move(handle.x,handle.y);await page.mouse.down();await page.mouse.move(handle.x+50,handle.y,{steps:8});await page.mouse.up();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.partEdits?.['node:2']?.transform.position.x!==undefined);
  assert.notEqual(await page.evaluate(()=>window.vm.activeLevel.partEdits['node:2'].transform.position.x),-4,'drag handles must change geometry');

  const before=await page.evaluate(()=>({revision:window.vm.editorRevision,root:window.vm.threeViewer.scene.getObjectByName('GeneratedObject').uuid,camera:window.vm.threeViewer.camera.position.toArray(),source:window.vm.activeLevel.code}));
  await page.getByRole('spinbutton',{name:'Position X',exact:true}).fill('-3');await page.getByRole('spinbutton',{name:'Position X',exact:true}).press('Tab');
  await page.waitForFunction(()=>!window.vm.editorBusy&&Object.values(window.vm.activeLevel.partEdits||{}).some(edit=>edit.transform.position.x===-3));
  assert.ok((await page.evaluate(()=>window.vm.threeViewer.camera.position.toArray())).every((value,index)=>Math.abs(value-before.camera[index])<.05),'recompilation retains the camera framing');
  assert.equal(await page.evaluate(()=>window.vm.activeLevel.code),before.source);
  assert.equal(await page.evaluate(()=>window.vm.editorRevision),before.revision,'transform commits must not rebuild the scene');
  assert.equal(await page.evaluate(()=>window.vm.threeViewer.scene.getObjectByName('GeneratedObject').uuid),before.root,'editing preserves the existing scene graph');
  // Place a reusable asset on an elevated surface using the actual canvas drop handler.
  const drop=await page.evaluate(()=>{const v=window.vm.threeViewer,r=v.renderer.domElement.getBoundingClientRect(),p=v.scene.getObjectByName('Platform').position.clone();p.y=2;p.project(v.camera);return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2,id:window.vm.buildObjectLibrary[0].libraryId};});
  await page.locator('.viewer-wrapper canvas').first().dispatchEvent('drop',{clientX:drop.x,clientY:drop.y,dataTransfer:await page.evaluateHandle(id=>{const dt=new DataTransfer();dt.setData('application/x-bonzai-asset',id);return dt;},drop.id)});
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements.length===1);
  assert.ok(Math.abs(await page.evaluate(()=>window.vm.activeLevel.placements[0].position.y)-2)<.001);
  await page.waitForFunction(()=>window.vm.levelEditor?.getSelection()?.target.placementId===window.vm.activeLevel.placements[0].id);
  // An enemy shows on the ground how far off it notices the player and where its attack lands, so a level is laid
  // out against what the game will do. Nothing else in the level is given marks.
  const reach=()=>page.evaluate(()=>{const v=window.vm.threeViewer,id=window.vm.activeLevel.placements[0].id;let node=null;v.scene.traverse(n=>{if(n.userData.bonzaiPart?.placementId===id)node=n;});
   const at=node.getWorldPosition(node.position.clone()),way=node.getWorldDirection(node.position.clone());
   return v.scene.children.filter(n=>n.name==='reach').map(marks=>{const ring=marks.getObjectByName('reach_sight'),edge=ring.geometry.getAttribute('position');let sight=0;for(let i=0;i<edge.count;i++)sight=Math.max(sight,Math.hypot(edge.getX(i),edge.getZ(i))*marks.scale.x);
    return{parts:marks.children.map(n=>n.name).filter(name=>name!=='reach_area'),off:Math.hypot(marks.position.x-at.x,marks.position.z-at.z),turned:marks.rotation.y-Math.atan2(way.x,way.z),sight,strength:ring.material.opacity,seen:marks.visible&&ring.visible};});});
  assert.deepEqual(await reach(),[],'a prop has no reach to draw');
  await page.evaluate(()=>window.vm.commitSelectedPlacement('enemy'));
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements[0].role==='enemy'&&window.vm.threeViewer.scene.children.some(n=>n.name==='reach'));
  let marks=await reach();
  assert.deepEqual(marks.map(mark=>mark.parts),[['reach_sight']],'an enemy that only chases has a circle and no fan');
  assert.ok(marks[0].off<.01&&Math.abs(marks[0].sight-11)<1e-4&&marks[0].seen,JSON.stringify(marks));
  // The gameplay brief gives it an attack and shorter sight: the marks are the new numbers without the level being built again.
  const built=await page.evaluate(()=>window.vm.editorRevision);
  await page.evaluate(async()=>{const {applyGameplayPatch}=await import('/src/components/gen3d/gameProject.js');applyGameplayPatch(window.vm.gameProject,{placementUpdates:[{placementId:window.vm.activeLevel.placements[0].id,settings:{attack:'strike',range:6}}]});});
  await page.waitForFunction(()=>window.vm.threeViewer.scene.children.some(n=>n.name==='reach'&&n.getObjectByName('reach_attack')));
  marks=await reach();
  assert.deepEqual(marks.map(mark=>mark.parts),[['reach_sight','reach_attack']]);
  assert.ok(Math.abs(marks[0].sight-6)<1e-4,'the circle is the sight the game is given');
  assert.equal(await page.evaluate(()=>window.vm.editorRevision),built,'a setting must not rebuild the scene');
  // Turned in the editor, it looks and swings the other way, and the marks turn with it.
  await page.getByRole('spinbutton',{name:'Rotation Y',exact:true}).fill('90');await page.getByRole('spinbutton',{name:'Rotation Y',exact:true}).press('Tab');
  await page.waitForFunction(()=>!window.vm.editorBusy&&Math.abs(window.vm.activeLevel.placements[0].rotation.y-Math.PI/2)<1e-6);
  marks=await reach();
  assert.ok(Math.abs(marks[0].turned)<1e-4&&marks[0].off<.01,`the marks face ${marks[0].turned.toFixed(2)} rad away from the enemy`);
  assert.ok(marks[0].strength>.8,'the enemy in hand is drawn at full strength');
  await page.locator('.viewer-container').screenshot({path:'/tmp/bonzai-editor-reach.png'});
  // A second copy must retain its original asset when the first is regenerated.
  await page.evaluate(()=>window.vm.placeEditorAsset({asset:window.vm.buildObjectLibrary[0],position:{x:0,y:0,z:3}}));
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements.length===2);
  await chooseObject('node:2');
  assert.ok((await reach())[0].strength<.5,'with something else in hand the reach stays, drawn faintly');
  const ids=await page.evaluate(()=>window.vm.activeLevel.placements.map(p=>({id:p.id,objectId:p.objectId})));
  await chooseObject(`placement:${ids[0].id}`);
  await openRedesign();
  await page.getByLabel('Regenerate selection',{exact:true}).fill('An ornate brass lantern');
  await page.getByRole('button',{name:'Regenerate selection',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements[0].objectId!==window.vm.activeLevel.placements[1].objectId);
  // A band of light runs once up what was just built again, and only that: the other copy stayed as it was.
  const swept=await page.evaluate(()=>{const v=window.vm.threeViewer,bands=v.scene.children.filter(n=>n.name==='sweep'),id=window.vm.activeLevel.placements[0].id;let node=null;v.scene.traverse(n=>{if(n.userData.bonzaiPart?.placementId===id)node=n;});
   const at=node.getWorldPosition(node.position.clone());return{bands:bands.length,off:bands[0]?Math.hypot(bands[0].position.x-at.x,bands[0].position.z-at.z):null};});
  assert.equal(swept.bands,1,'the replaced object is not shown to the eye');
  assert.ok(swept.off<.75,`the band stands ${swept.off?.toFixed(2)} m from what it shows`);
  await page.waitForFunction(()=>!window.vm.threeViewer.scene.children.some(n=>n.name==='sweep'),null,{timeout:5000});
  assert.deepEqual((await reach()).map(mark=>mark.parts),[['reach_sight','reach_attack']],'built again, the enemy still shows its reach');
  assert.equal(await page.evaluate(()=>window.vm.activeLevel.placements[1].objectId),ids[1].objectId);
  assert.ok((await page.evaluate(()=>window.chatCalls[0])).includes('Replace only this selected level object'));
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements[0].objectId===window.vm.activeLevel.placements[1].objectId);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.placements[0].objectId!==window.vm.activeLevel.placements[1].objectId);
  const validDraft=await page.evaluate(()=>JSON.stringify(window.vm.gameProject));
  await page.evaluate(()=>window.reply='throw new Error("Replacement fixture failed");');
  await openRedesign();
  await page.getByLabel('Regenerate selection',{exact:true}).fill('Invalid replacement test');
  await page.getByRole('button',{name:'Regenerate selection',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.chatCalls.length>=3);
  assert.notEqual(await page.evaluate(()=>window.vm.projectStatus),'Changes saved on this device');
  assert.equal(await page.evaluate(()=>JSON.stringify(window.vm.gameProject)),validDraft,'failed generation keeps the prior draft');
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer.scene.getObjectByName('GeneratedObject')),true);
  // Cancelling a model response must retain the scene and its draft.
  await page.evaluate(()=>{window.electronAPI.chat=()=>new Promise(resolve=>window.resolveChat=resolve);window.electronAPI.abortChatStream=async()=>window.resolveChat({text:'root.add(new THREE.Mesh(new THREE.BoxGeometry(),MAT.gold));'});});
  await openRedesign();
  await page.getByLabel('Regenerate selection',{exact:true}).fill('Cancellation test');
  await page.getByRole('button',{name:'Regenerate selection',exact:true}).click();
  await page.waitForFunction(()=>!!window.resolveChat);
  await page.getByRole('button',{name:'Cancel generation',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy);
  assert.equal(await page.evaluate(()=>JSON.stringify(window.vm.gameProject)),validDraft);
  await page.evaluate(()=>window.electronAPI.chat=async()=>({text:'root.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1,1),MAT.gold));'}));
  await chooseObject('node:2');
  await openRedesign();
  await page.getByLabel('Regenerate selection',{exact:true}).fill('Brass watchtower');
  await page.getByRole('button',{name:'Regenerate selection',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&!!window.vm.activeLevel.partEdits['node:2'].replacement);
  assert.equal(await page.evaluate(()=>window.vm.threeViewer.scene.getObjectByName('Platform').position.y),1);
  // Individual instances remain independently selectable after a transform.
  await chooseObject('node:3');
  await page.locator('.level-editor__instance input').fill('2');await page.locator('.level-editor__instance input').press('Tab');
  await page.getByRole('spinbutton',{name:'Position Z',exact:true}).fill('-6');await page.getByRole('spinbutton',{name:'Position Z',exact:true}).press('Tab');
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.activeLevel.partEdits['node:3@1']?.transform.position.z===-6);
  assert.equal(await page.locator('.level-editor__instance input').getAttribute('max'),'3');
  await page.getByRole('button',{name:'Save level',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&window.vm.objectInferences.some(item=>item.levelProject));
  assert.equal(await page.evaluate(()=>window.vm.objectInferences.at(-1).levelProject.level.placements.length),2);
  assert.equal(await page.evaluate(()=>window.saved.unifiedObjectInferences.at(-1).levelProject.level.placements.length),2,'the snapshot must reach durable storage');
  const exportResult=await page.evaluate(async()=>{const {exportObjectGLB}=await import('/src/components/gen3d/glbExport.js');const bytes=await exportObjectGLB(window.vm.threeViewer.scene.getObjectByName('GeneratedObject'));return bytes.length;});assert.ok(exportResult>1000);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('bonzai-game-project')).levels[0].placements.length),2);
  for(const theme of ['default','light','amber']){
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   for(const width of [1440,480]){
    await page.setViewportSize({width,height:1100});
    await page.locator('.viewer-container').screenshot({path:`/tmp/bonzai-level-editor-${theme}-${width}.png`});
    if(width===1440)await page.locator('.viewer-container').screenshot({path:`/tmp/bonzai-level-editor-scene-${theme}.png`});
    assert.equal(await page.locator('.viewer-container').evaluate(el=>el.scrollWidth>el.clientWidth+1),false, JSON.stringify(await page.locator('.viewer-container').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,children:[...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>el.getBoundingClientRect().right).map(n=>({cls:n.className,width:n.clientWidth,text:n.textContent.slice(0,40)}))}))));
   }
  }
  // Reload the component from the stored project and history, without reseeding.
  await page.evaluate(async()=>{window.app.unmount();const source=await fetch('/src/components/Generative3D.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];const {createApp}=await import(runtime);const {default:Component}=await import('/src/components/Generative3D.vue');const {createI18nPlugin}=await import('/src/i18n/index.js');window.app=createApp(Component).use(createI18nPlugin());window.vm=window.app.mount('#app');});
  await page.waitForFunction(()=>window.vm.threeViewer?.scene?.getObjectByName('GeneratedObject'));
  await page.locator('.three-workspace-tabs').getByRole('button',{name:'Build',exact:true}).click();
  await page.waitForFunction(()=>window.vm.editorRevision>0&&!window.vm.editorBusy);
  assert.equal(await page.evaluate(()=>window.vm.activeLevel.placements.length),2);
  assert.equal(await page.evaluate(()=>window.vm.activeLevel.partEdits['node:3@1'].transform.position.z),-6);
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer.scene.getObjectByName('Brass watchtower')),true);
  assert.equal(await page.evaluate(()=>window.vm.objectInferences.at(-1).levelProject.level.placements.length),2);
  await page.evaluate(async()=>{const {addClearCondition}=await import('/src/components/gen3d/gameProject.js');const level=window.vm.activeLevel;level.placements[0].role='player';addClearCondition(window.vm.gameProject,level.id,{type:'reach',label:'Reach lantern',targetPlacementId:level.placements[1].id});});
  await page.getByRole('button',{name:'Playtest',exact:true}).click();
  await page.waitForFunction(()=>window.vm.isPlaytesting && window.vm.threeViewer._activeEngine?.GAME?.active);
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer._activeEngine.GAME.active),true);
  await page.setViewportSize({width:1440,height:1100});
  await page.locator('.viewer-wrapper').screenshot({path:'/tmp/bonzai-playtest-third.png'});
  const cameraDistance=await page.evaluate(()=>{const v=window.vm.threeViewer,g=v._activeEngine.GAME.active;return v.camera.position.distanceTo(g.actors.get('player').object.getWorldPosition(v.camera.position.clone()));});
  assert.ok(cameraDistance>1 && cameraDistance<12,'playtest camera starts close to the player, not at the editor orbit');
  await page.getByRole('button',{name:'First person',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.vm.threeViewer._activeEngine.GAME.active.cameraMode),'first');
  await page.locator('.viewer-wrapper').screenshot({path:'/tmp/bonzai-playtest-first.png'});
  await page.getByRole('button',{name:'Third person',exact:true}).click();
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer.scene.getObjectByName('Brass watchtower')),true);
  await page.locator('.playtest-bar').getByRole('button',{name:'Back to Build',exact:true}).click();
  await page.waitForFunction(()=>!window.vm.editorBusy&&!window.vm.isPlaytesting);
  assert.equal(await page.evaluate(()=>!!window.vm.threeViewer._activeEngine.GAME.active),false);
  const tracking=await page.evaluate(async()=>{
    const g=await import('/src/stores/generationStore.js');
    g.resetGeneration('image');g.resetGeneration('audio');
    const first=g.startGeneration('image'),second=g.startGeneration('audio');
    const queued=g.generationStore.state.audio.stage;
    g.stopGeneration('audio');const stillBusy=!g.canStartGeneration();
    g.stopGeneration('image');return {first,second,queued,stillBusy,idle:g.canStartGeneration()};
  });
  assert.deepEqual(tracking,{first:true,second:true,queued:'queued',stillBusy:true,idle:true});
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>window.app.unmount());
 }finally{await browser.close();}
});
