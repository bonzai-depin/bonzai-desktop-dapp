import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;
// Card analysis never fetches a model itself: its files are listed under Download Required with the
// rest of the workflow's, and the screen unlocks once they are on this device.
test('card analysis offers no download of its own, asks for none, waits only for a missing file, and unlocks when the listed files are ready', {skip: !url, timeout: 60000}, async () => {
 const browser = await guardLocalServers(await chromium.launch({channel:'chrome',headless:true}));
 try {
  const page = await browser.newPage();
  const asked = [];
  await page.route('**/*', route => {
   const target = new URL(route.request().url());
   if (target.origin !== new URL(url).origin) return route.abort();
   if (/\/(pipelines|downloads)\//.test(target.pathname)) asked.push(target.pathname);
   return route.continue();
  });
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<div id="app"></div>');
  await page.evaluate(async () => {
   const source = await fetch('/src/components/skills/TCGScannerSkill.vue').then(r=>r.text());
   const runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
   const {createApp,h,reactive} = await import(runtime);
   const {createI18nPlugin,i18n} = await import(source.match(/from ["'](\/src\/i18n\/index\.js[^"']*)["']/)[1]);
   i18n.setLocale('en');
   const {default:View} = await import('/src/components/skills/TCGScannerSkill.vue');
   const state = window.fixture = reactive({ready:null});
   createApp({render:()=>h(View,{modelAvailable:state.ready})}).use(createI18nPlugin()).mount('#app');
  });
  // While the workflow still checks its files, the screen says so and holds nothing.
  await page.getByText('Checking which files are on this device…').waitFor();
  await page.getByRole('button',{name:/Choose a photo/}).waitFor();
  await page.evaluate(()=>window.fixture.ready=false);
  await page.getByText('The files listed under Download Required come first.').waitFor();
  assert.equal(await page.getByRole('button',{name:/Download/i}).count(),0, 'the screen offers a download of its own');
  assert.equal(await page.getByRole('button',{name:/Choose a photo/}).count(),0);
  await page.evaluate(()=>window.fixture.ready=true);
  await page.getByRole('button',{name:/Choose a photo/}).waitFor();
  await page.evaluate(()=>window.fixture.ready=false);
  await page.getByText('The files listed under Download Required come first.').waitFor();
  assert.equal(await page.getByRole('button',{name:/Download/i}).count(),0);
  assert.deepEqual(asked, [], 'the screen asked the local service for a download');
 } finally { await browser.close(); }
});
