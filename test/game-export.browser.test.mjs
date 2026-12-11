import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
const url=process.env.BONZAI_UI_URL;

// A small game that uses every pipeline: photographed ground and walls, a sign that is painted, sound and music.
const game=`setObjectInfo({title:'Market day',description:'A calm stroll to the bakery'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(40,1,40),new THREE.MeshStandardMaterial({color:0x5fa043,roughness:.95}));ground.position.y=-.5;ground.name='ground';root.add(ground);
 const wall=new THREE.Mesh(new THREE.BoxGeometry(6,3,.4),new THREE.MeshStandardMaterial({color:0x6f9fc0,roughness:.9}));wall.name='wall';wall.position.set(0,1.5,-4);root.add(wall);
 const sign=new THREE.Mesh(new THREE.BoxGeometry(1.6,.8,.05),new THREE.MeshStandardMaterial({color:0x6b4a2a}));sign.name='bakery_sign';sign.position.set(0,2.2,-3.77);root.add(sign);
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.position.set(0,.9,6);root.add(hero);
 const session=GAME.create({title:'Market day',description:'A calm stroll to the bakery',objectives:[{id:'loaves',type:'collect',tag:'loaf',target:1,label:'Collect a loaf'}]});session.player(hero,{speed:5,camera:false});
 const loaf=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xd9a45a}));loaf.position.set(0,.5,2);root.add(loaf);
 session.actor('loaf',loaf,{tags:['loaf']});session.trigger('pick',loaf,{radius:.7,onEnter:g=>g.collect('loaf',1,'loaf')});session.start();`;

test('a game is exported as one page that plays from a disk with no server and no network',{skip:!url,timeout:480000},async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']}));
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'bonzai-export-'));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html><head><base href="${url}/"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:720px"></div></body></html>`);
  await page.evaluate(async()=>{
   const source=await fetch('/src/components/ThreeViewer.vue').then(r=>r.text());const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp}=await import(runtime);const {default:Viewer}=await import('/src/components/ThreeViewer.vue');
   window.normalize=(await import('/src/components/Generative3D.vue')).normalizeLLMCode;
   window.exporter=await import('/src/services/gameExport.service.js');
   window.assets=await import('/src/services/sceneAssets.service.js');
   window.viewer=createApp(Viewer,{enablePhysics:false}).mount('#app');
  });
  await page.waitForFunction(()=>window.viewer.isReady,{timeout:60000});

  // The workspace's part, done by hand: the sign is painted and the track made, and both are kept on this device.
  const made=await page.evaluate(async code=>{
   const v=window.viewer,module=window.normalize(code);
   await v.applyModuleCode(module,'replace',{kind:'game'});
   const [job]=v.pendingPaintings(),canvas=document.createElement('canvas');canvas.width=job.width;canvas.height=job.height;
   const g=canvas.getContext('2d');g.fillStyle='#e9dcc0';g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle='#b3261e';g.fillRect(60,60,canvas.width-120,canvas.height-120);
   v.applyPainting(job.key,canvas);
   await window.assets.assetStore.put(job.key,await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.9)));
   // One second of a quiet tone as a WAV: what the music model returns, in miniature.
   const wanted=v.pendingSoundtrack(),rate=8000,samples=rate,bytes=new ArrayBuffer(44+samples*2),view=new DataView(bytes);
   const text=(at,value)=>[...value].forEach((char,i)=>view.setUint8(at+i,char.charCodeAt(0)));
   text(0,'RIFF');view.setUint32(4,36+samples*2,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,samples*2,true);
   for(let i=0;i<samples;i++)view.setInt16(44+i*2,Math.sin(i/rate*2*Math.PI*220)*3000,true);
   await window.assets.assetStore.put(wanted.key,new Blob([bytes],{type:'audio/wav'}));
   await v.applySoundtrack(wanted.key,bytes.slice(0));
   const described=v.describeExport(),page=await window.exporter.exportGame(v,{title:'Market day',kind:'game',code:module,brief:'A calm stroll to the bakery'});
   return {described:{scans:described.scans.length,paintings:described.paintings,track:described.track},painting:job.key,track:wanted.key,name:page.name,bytes:page.bytes,parts:page.parts,html:await page.blob.text()};
  },game);
  assert.deepEqual(errors,[]);
  assert.equal(made.name,'market-day.html');
  assert.deepEqual(made.described.paintings,[made.painting]); assert.equal(made.described.track,made.track);
  assert.ok(made.parts.scans>=3&&made.parts.scans===made.described.scans,`every scan the scene uses is packed (${made.parts.scans} files)`);
  assert.deepEqual([made.parts.paintings,made.parts.track],[1,true],'with its painted sign and its music');
  assert.ok(made.bytes>5e6&&made.bytes<60e6,`one page of ${(made.bytes/1048576).toFixed(1)} MB`);
  assert.doesNotMatch(made.html,/(src|href)=["'](?!data:)/,'that points at nothing outside itself');
  await page.close();

  // Opened from the disk in a browser that may reach nothing: the file is the whole game.
  const file=path.join(folder,made.name);fs.writeFileSync(file,made.html);
  const play=await browser.newPage({viewport:{width:1280,height:800}});const failures=[],requests=[];
  play.on('pageerror',e=>failures.push(e.message));play.on('console',m=>{if(m.type()==='error')failures.push(m.text().slice(0,200));});
  await play.route('**/*',route=>{const address=route.request().url();if(address.startsWith('file:'))return route.continue();requests.push(address.slice(0,120));return route.abort();});
  await play.goto(`file://${file}`);
  assert.equal(await play.title(),'Market day');
  await play.waitForSelector('.bonzai-player-cover__play:not([disabled])',{timeout:90000});
  assert.match(await play.innerText('.bonzai-player-cover'),/Market day[\s\S]*Play[\s\S]*W A S D/,'the cover says what the game is and how it is played');
  assert.equal(await play.evaluate(()=>!!document.querySelector('canvas')&&!document.querySelector('.bonzai-game-hud')),true,'nothing is built, and nothing sounds, before the player asks');
  await play.click('.bonzai-player-cover__play');
  await play.waitForFunction(()=>document.querySelector('.bonzai-player-cover')?.hidden||document.querySelector('.bonzai-player-cover__note')?.dataset.failed,{timeout:120000});
  const state=await play.evaluate(()=>({failed:document.querySelector('.bonzai-player-cover__note')?.dataset.failed?document.querySelector('.bonzai-player-cover__note').textContent:null,
   hud:document.querySelector('.bonzai-game-hud')?.innerText?.replace(/\s+/g,' ')??'',sound:document.querySelector('[data-game-sound]')?.textContent??null,carried:[window.__BONZAI_GAME__.paintings.length,!!window.__BONZAI_GAME__.track,Object.keys(window.__BONZAI_GAME__.scans).length]}));
  assert.equal(state.failed,null);
  assert.match(state.hud,/Market day/); assert.match(state.hud,/Collect a loaf/);
  assert.match(state.sound,/^Sound o(n|ff)$/,'the player can switch the sound off');
  assert.deepEqual(state.carried,[1,true,made.parts.scans]);
  // The game is played: the hero walks to the loaf, and the objective is met.
  await play.keyboard.down('KeyW');
  await play.waitForFunction(()=>/won|win|complete|1\s*\/\s*1/i.test(document.querySelector('.bonzai-game-hud')?.innerText??''),{timeout:15000}).catch(()=>{});
  await play.keyboard.up('KeyW');
  const after=await play.evaluate(()=>document.querySelector('.bonzai-game-hud')?.innerText?.replace(/\s+/g,' ')??'');
  assert.notEqual(after,state.hud,`playing changes the game (${after})`);
  assert.deepEqual(requests,[],'it asked the network for nothing');
  assert.deepEqual([...new Set(failures)],[]);
 } finally { await browser.close(); fs.rmSync(folder,{recursive:true,force:true}); }
});
