import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { roleplayPanelMessages } from '../src/i18n/roleplay-panels.js';
const url=process.env.BONZAI_UI_URL;
const [en,fr]=['en','fr'].map(locale=>roleplayPanelMessages[locale].teamServices);
const fill=(line,values)=>Object.entries(values).reduce((text,[key,value])=>text.replaceAll(`{${key}}`,value),line);
test('roleplay offers only member teams and opens their real workflow brief',{skip:!url,timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${url}/src/assets/tokens.css`);
 await page.setContent('<html data-theme="amber"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;padding:24px;background:var(--bz-canvas);font-family:var(--bz-font-body)"><div id="app"></div></body></html>');
 await page.evaluate(async(servedDeps)=>{
  const team={id:'team',name:'Anime Studio',status:'active',workspace:{executionWorkflowId:'manga-to-anime-v1.0.0'},roles:{CEO:{companion:'agent'}}};
  const locked=()=>{if(window.failTeams)throw new Error('Team store is locked');};
  window.electronAPI={db:{companies:{listIds:async()=>{locked();return['team','other'];},get:async id=>id==='team'?team:{...team,id:'other',name:'Private team',roles:{CEO:{companion:'different-agent'}}}},companions:{list:async()=>[]}},store:{get:async()=>{locked();return[];}}};
  const {createApp}=await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
  const {default:View}=await import('/src/components/chat/AgentTeamServices.vue');
  const {mangaToAnime}=await import('/src/skills/mediaProduction.js');
  // The catalog at the URL the panel imports it from, so a hot update cannot split the panel's copy from this one.
  const compiled=await(await fetch('/src/components/chat/AgentTeamServices.vue')).text();
  const {createI18nPlugin,i18n}=await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);window.i18n=i18n;
  const {vTip}=await import('/src/services/guide/tooltip.js');
  window.workflowName=mangaToAnime.name;
  createApp(View,{agent:{id:'agent',name:'Aurore'},catalog:[mangaToAnime]}).use(createI18nPlugin()).directive('tip',vTip).mount('#app');
 }, await servedDepsVersion(url));
 await page.getByRole('button',{name:'New customer task'}).waitFor();
 assert.equal(await page.getByText('Private team',{exact:true}).count(),0);
 await page.locator('.agent-team-services').first().screenshot({path:'/tmp/bonzai-agent-workflows.png'});
 await page.setViewportSize({width:480,height:900});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
 await page.locator('.agent-team-services').first().screenshot({path:'/tmp/bonzai-agent-workflows-narrow.png'});
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 await page.locator('.agent-team-services').first().screenshot({path:'/tmp/bonzai-agent-workflows-light.png'});
 await page.getByRole('button',{name:'New customer task'}).click();
 await page.getByRole('dialog').waitFor();assert.match(await page.getByRole('dialog').innerText(),/Manga Panels/);
 await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 // Each action says what it opens, in the owner's language: the brief for this team's workflow, or the team itself.
 const tipOf=locator=>locator.evaluate(el=>el.__bzTip);const workflow=await page.evaluate(()=>window.workflowName);
 assert.equal(await tipOf(page.getByRole('button',{name:en.newTask})),fill(en.newTaskTip,{workflow,team:'Anime Studio'}));
 assert.deepEqual(await tipOf(page.getByRole('button',{name:en.refresh})),{name:en.refresh,text:en.refreshTip});
 await page.evaluate(()=>window.i18n.setLocale('fr'));
 await page.getByRole('heading',{name:fr.title}).waitFor();
 assert.equal(await tipOf(page.getByRole('button',{name:fr.openTeam})),fill(fr.openTeamTip,{team:'Anime Studio'}));
 await page.getByRole('button',{name:fr.addToTeam,exact:true}).click();
 await page.getByRole('region',{name:fr.chooseTeam}).waitFor();
 // Teams that could not be read say so in the panel's sentence; the store's own words are its detail.
 await page.evaluate(()=>window.failTeams=true);
 await page.getByRole('button',{name:fr.refresh}).click();
 const alert=page.getByRole('alert');await alert.waitFor();
 assert.equal((await alert.textContent()).trim(),fr.loadFailed);
 assert.deepEqual(await tipOf(alert),{name:'Détails',text:'Team store is locked'});
 await page.evaluate(()=>window.i18n.setLocale('en'));
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
