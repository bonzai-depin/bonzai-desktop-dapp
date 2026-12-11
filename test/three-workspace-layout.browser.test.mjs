import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/pipelines/plan', '/socket.io/'] };
const url=process.env.BONZAI_UI_URL;
const open=async(browser,width=1440)=>{
 const page=await browser.newPage({viewport:{width,height:1000}});
 await page.goto(url); await page.locator('.welcome-window').waitFor(); await page.keyboard.press('Escape');
 await page.locator('.bz-sidebar__item').and(page.getByRole('button',{name:'3D',exact:true})).click();
 await page.locator('.three-controls-layout').waitFor();
 return page;
};
// Labels that do not fit their control: a choice whose name is cut short cannot be read.
const cut=page=>page.locator('.three-controls-layout').evaluate(el=>[...el.querySelectorAll('.bz-3d-option, .bz-3d-option span:last-child, .bz-3d-switch__label, .bz-3d-mode button, .object-input-mode button, .bz-3d-control-head span')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent.trim()));

test('3D controls share a row and leave room for the scene; navigation is not sticky', {skip:!url,timeout:90000}, async()=>{
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try{
  const page=await open(browser);
  const bounds=await page.locator('.three-controls-layout').evaluate(el=>{const [a,b]=[...el.children].map(x=>x.getBoundingClientRect());return {sameRow:Math.abs(a.top-b.top)<2,sameHeight:Math.abs(a.height-b.height)<1,height:el.getBoundingClientRect().height};});
  // Two panels of one height, side by side, short enough that the scene is on the first screen: a prompt box a person
  // can write in, its settings under it, and no more.
  assert.equal(bounds.sameRow,true);assert.equal(bounds.sameHeight,true);assert.ok(bounds.height<=380,`controls are ${bounds.height} px tall`);
  assert.equal(await page.locator('.three-workspace-tabs').evaluate(el=>getComputedStyle(el).position),'relative');
  // A model still to download is told above both panels, for as long as it is missing: it is not part of the row, and
  // the room the row leaves the scene is measured without it.
  const notice=await page.locator('.three-download').boundingBox().catch(()=>null);
  if(notice){const row=await page.locator('.three-controls-layout').boundingBox();assert.ok(notice.y+notice.height<=row.y&&Math.abs(notice.width-row.width)<2,'the download notice spans the workspace above the panels');}
  const viewer=await page.locator('.viewer-container').boundingBox();const above=notice?viewer.y-(await page.locator('.three-controls-layout').boundingBox()).y+notice.y:viewer.y;
  assert.ok(above<700 && viewer.height>=280,`the scene starts at ${above} px and is ${viewer.height} px tall`);
  assert.deepEqual(await cut(page),[]);
  await page.screenshot({path:'/tmp/bonzai-three-layout.png'});
  for(const theme of ['default','light']){
   await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   for(const width of [980,700]){
    await page.setViewportSize({width,height:900});
    assert.ok(await page.locator('.three-controls-layout').evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${theme} at ${width} px`);
    assert.deepEqual(await cut(page),[],`${theme} at ${width} px`);
   }
  }
 }finally{await browser.close();}
});

test('what a generation makes is chosen beside the prompt; the other panel only changes how the scene on show is displayed', {skip:!url,timeout:120000}, async()=>{
 // Production stages and the texture resolution decide what the next generation makes and what it costs. They sat among
 // the lighting, weather and performance choices, which change the scene already on show and nothing a generation makes:
 // a person reading the panel could not tell a setting of the request from a toggle of the picture. Each kind now has
 // its own panel, named for what it does.
 const browser=await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}), STOPPED);
 try{
  const page=await open(browser);
  const generation=page.getByRole('group',{name:'Generation',exact:true}),display=page.getByRole('region',{name:'Scene display',exact:true});
  await page.locator('.bz-3d-mode button',{hasText:'Game'}).click();
  // Every generation setting is in the Generation panel: the kind of thing, the prompt, the stages and the resolution.
  for(const name of ['Detail objects','Paint textures','Sound'])assert.equal(await generation.getByRole('switch',{name,exact:true}).count(),1,name);
  assert.equal(await generation.locator('[data-paint-size] .bz-3d-option').count(),3);
  assert.equal(await generation.locator('textarea').count(),1);
  assert.equal(await generation.locator('.bz-3d-instant').count(),1);
  // The display panel holds the four choices of display, and nothing of the request.
  assert.deepEqual(await display.getByRole('group').evaluateAll(groups=>groups.map(g=>g.getAttribute('aria-label'))),['Presentation','Performance preset','Lighting preset','Weather preset']);
  assert.equal(await display.getByRole('switch').count(),0);assert.equal(await display.locator('[data-paint-size]').count(),0);
  // A stage is on or off: a switch that says which, and turning painting off leaves no resolution to choose.
  const paint=generation.getByRole('switch',{name:'Paint textures',exact:true});
  assert.equal(await paint.getAttribute('aria-checked'),'true');
  await paint.click();assert.equal(await paint.getAttribute('aria-checked'),'false');assert.equal(await page.locator('[data-paint-size]').count(),0);
  await paint.click();assert.equal(await page.locator('[data-paint-size]').count(),1);
  // Changing the display changes nothing of the request, and changing the request nothing of the display.
  const state=()=>page.locator('.three-controls-layout').evaluate(el=>{const vm=el.__vueParentComponent.proxy;return {request:JSON.stringify([vm.creationMode,vm.production,vm.paintResolution]),display:JSON.stringify([vm.presentation,vm.currentTime,vm.currentWeather,vm.currentPerformance])};});
  const before=await state();
  for(const [group,name] of [['Presentation','Environment'],['Lighting preset','Night'],['Weather preset','Rain'],['Performance preset','Medium']]){
   const option=display.getByRole('group',{name:group,exact:true}).getByRole('button',{name,exact:true});
   await option.click();assert.equal(await option.getAttribute('aria-pressed'),'true',`${group}: ${name}`);
  }
  const shown=await state();
  assert.equal(shown.request,before.request);assert.notEqual(shown.display,before.display);
  await generation.getByRole('switch',{name:'Sound',exact:true}).click();
  await generation.locator('[data-paint-size] .bz-3d-option').nth(0).click();
  const asked=await state();
  assert.notEqual(asked.request,shown.request);assert.equal(asked.display,shown.display);
  // The display choices keep their places whatever is being generated: they do not move under the pointer when the
  // kind of thing changes and the other panel grows.
  const places=()=>display.locator('.bz-3d-option').evaluateAll(options=>options.map(o=>{const r=o.getBoundingClientRect(),p=o.closest('.bz-3d-advanced').getBoundingClientRect();return [Math.round(r.x-p.x),Math.round(r.y-p.y),Math.round(r.width),Math.round(r.height)].join();}));
  const inGame=await places();
  await page.locator('.bz-3d-mode button',{hasText:'Object'}).click();
  assert.deepEqual(await places(),inGame);
  // The two panels end together in every kind.
  for(const kind of ['Object','Level','Game']){
   await page.locator('.bz-3d-mode button',{hasText:kind}).click();
   const [a,b]=await page.locator('.three-controls-layout').evaluate(el=>[...el.children].map(x=>x.getBoundingClientRect().height));
   assert.ok(Math.abs(a-b)<1,`${kind}: ${a} and ${b}`);assert.deepEqual(await cut(page),[],kind);
  }
 }finally{await browser.close();}
});
