import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
test('peer worker view stays readable in light/dark themes and constrained widths', { skip: !url, timeout: 60000 }, async () => {
 const browser=await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}));
 try {
  const page=await browser.newPage({viewport:{width:1280,height:900}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
  await page.goto(new URL('/src/assets/tokens.css',url).href);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;padding:16px;background:var(--bz-canvas);color:var(--bz-fg)"><div id="fixture"></div></body></html>');
  await page.evaluate(async()=>{
   // Hana already offers Podcast Studio (and an old grant that lists a market workflow); Rose offers nothing yet.
   const offers={'4663:0x1111111111111111111111111111111111111111:2':{capabilities:['text','workflow'],workflows:['podcast-studio-v1.0.0','polymarket-top-performers-v1.0.0'],expiresAt:Date.now()+86400000}};
   window.electronAPI={store:{get:async key=>key==='roleplayCompanions'?[{id:'worker-fixture',name:'Rose Kanagawa',chainId:4663,contractAddress:'0x1111111111111111111111111111111111111111',tokenId:'1'},{id:'worker-offering',name:'Hana Sato',chainId:4663,contractAddress:'0x1111111111111111111111111111111111111111',tokenId:'2'},{id:'worker-unreadable',name:'Mei Arai',chainId:4663,contractAddress:'0x1111111111111111111111111111111111111111',tokenId:'3'}]:null},agentWorkerPeers:async()=>[],agentWorkerRuns:async()=>[],agentWorkerGrant:async key=>{if(key.endsWith(':3'))throw new Error('Grant store unavailable');return offers[key]??null;}};
   const source=await(await fetch('/src/components/AgentWorkersPanel.vue')).text(); const {createApp,h}=await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
   const {default:Panel}=await import('/src/components/AgentWorkersPanel.vue');
   const {createI18nPlugin,i18n}=await import('/src/i18n/index.js');
   createApp({render:()=>h(Panel,{companyId:'fixture'})}).use(createI18nPlugin(i18n)).mount('#fixture');
  });
  await page.getByText('Expertise You Can Hire',{exact:true}).waitFor();
  await page.getByText('Advanced provider controls',{exact:true}).click();
  await page.locator('.worker-owner select').selectOption('worker-fixture');
  await page.getByRole('button',{name:'Authorize worker',exact:true}).waitFor();
  await page.getByText('Delegate to another device',{exact:true}).click();
  await page.getByText('Ownership and execution wallet',{exact:true}).click();
  assert.equal(await page.getByRole('switch').count(),10);
  // Ticking the workflow capability offers no workflow: each one is ticked by name, and the market-research ones are not listed.
  await page.getByRole('switch').nth(8).check();
  const offered=page.getByRole('group',{name:'Workflows offered'});
  await offered.waitFor();
  assert.ok(await page.getByRole('button',{name:'Authorize worker',exact:true}).isDisabled(),'no workflow chosen, nothing to authorize');
  assert.equal(await offered.getByRole('checkbox',{checked:true}).count(),0);
  const names=(await offered.locator('label').allTextContents()).join('|');
  assert.match(names,/Podcast/);
  assert.doesNotMatch(names,/Robinhood|Polymarket|Chart Forecaster|Prediction Market/i);
  await offered.getByRole('checkbox').first().check();
  assert.ok(await page.getByRole('button',{name:'Authorize worker',exact:true}).isEnabled());
  // An agent that already offers work opens on its current offer: withdrawing one workflow is one untick.
  await page.locator('.worker-owner select').selectOption('worker-offering');
  await page.waitForFunction(()=>document.querySelectorAll('.worker-workflows input:checked').length===1);
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.worker-scopes input:checked')].map(i=>i.value)),['text','workflow']);
  assert.match(await offered.locator('label',{has:page.locator('input:checked')}).textContent(),/Podcast/);
  await offered.locator('input:checked').uncheck();
  assert.ok(await page.getByRole('button',{name:'Authorize worker',exact:true}).isDisabled(),'nothing left to offer, nothing to authorize');
  await page.locator('.worker-owner select').selectOption('worker-fixture');
  await page.waitForFunction(()=>!document.querySelector('.worker-workflows'));
  await page.getByRole('switch').nth(8).check();
  assert.equal(await offered.getByRole('checkbox',{checked:true}).count(),0,'another agent never inherits the offer');
  // An agent whose grant cannot be read opens on nothing selected: Hana's capabilities are never authorized for Mei.
  await page.locator('.worker-owner select').selectOption('worker-offering');
  await page.waitForFunction(()=>document.querySelectorAll('.worker-workflows input:checked').length===1);
  await page.locator('.worker-owner select').selectOption('worker-unreadable');
  await page.getByRole('alert').filter({hasText:'Grant store unavailable'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.worker-scopes input:checked')].map(i=>i.value)),[],'no capability carried over');
  assert.ok(await page.getByRole('button',{name:'Authorize worker',exact:true}).isDisabled(),'nothing to authorize until the owner chooses');
  await page.locator('.worker-owner select').selectOption('worker-fixture');
  await page.waitForFunction(()=>document.querySelectorAll('.worker-scopes input:checked').length===3);
  await page.getByRole('switch').nth(8).check();
  if(process.env.BONZAI_SHOTS)for(const theme of ['default','light'])for(const width of [1280,360]){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await page.setViewportSize({width,height:900});await offered.scrollIntoViewIfNeeded();await page.screenshot({path:`${process.env.BONZAI_SHOTS}/worker-workflows-${theme}-${width}.png`});}
  await page.setViewportSize({width:1280,height:900});
  for(const theme of ['default','light']) for(const width of [1280,360]) {
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   await page.setViewportSize({width,height:900});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(width===1280)await page.screenshot({path:`/tmp/bonzai-peer-workers-${theme}.png`});
  }
  assert.deepEqual(errors,[]);
 } finally {await browser.close();}
});
