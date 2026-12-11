import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// A single renderer turn observes one coherent layout, including asynchronous
// model-readiness changes that can expand the panel during navigation.
function sampleCreationLayout(requireReady) {
  const root = document.querySelector('.is-agent-management');
  const elements = {
    panel: root?.querySelector('.agent-creation-requirements .bz-download-requirement'),
    layout: root?.querySelector('.agent-creation-layout'),
    editor: root?.querySelector('.companion-creation-editor'),
    preview: root?.querySelector('.custom-companion-preview'),
    token: root?.querySelector('.agent-launch-section'),
  };
  if (Object.values(elements).some(element => !element)) return requireReady ? false : { missing: true };
  const bounds = Object.fromEntries(Object.entries(elements).map(([key, element]) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [key, { x, y, width, height }];
  }));
  const names = [...elements.panel.querySelectorAll('.bz-download-requirement__name')].map(element => element.textContent.toLowerCase());
  const { panel, layout, editor, preview } = bounds;
  const result = {
    ...bounds,
    outsideEditor: !elements.panel.closest('.companion-creation-editor'),
    fullWidth: Math.abs(panel.x - layout.x) <= 1 && Math.abs(panel.width - layout.width) <= 1,
    aboveColumns: panel.y + panel.height <= Math.min(editor.y, preview.y) + 1,
    // A missing model is listed by its part, never its file: the language model, and the files the portrait plan names.
    requirementsReady: names.includes('language model') && names.includes('supporting files') && !names.some(name => /\.gguf$|\//.test(name)),
  };
  return requireReady && !(result.outsideEditor && result.fullWidth && result.aboveColumns && result.requirementsReady) ? false : result;
}

test('agent creation places the shared download panel above both columns at full width with CREATE typography and controls', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.route('**/pipelines/plan', async route => {
      const quality = route.request().postDataJSON()?.pipeline === 'image_quality';
      await route.fulfill({ json: {
        ok: false,
        repos: [{ repo: quality ? 'Tongyi-MAI/Z-Image-Turbo' : 'Black-Forest-Labs/FLUX.2-Klein-4b', missing: 1, ok: false }],
        required_files: quality ? [{ name: 'z-image-turbo-Q4_K_M.gguf', ok: false, exists: false }] : [],
      } });
    });
    await page.route('**/downloads/list', route => route.fulfill({ json: { pipelines: [] } }));
    await page.goto(url);

    const visualStyles = locator => locator.evaluate(panel => {
      const selectors = ['', ' .bz-download-requirement__head', ' .bz-download-requirement__title', ' .bz-download-requirement__list', ' .bz-download-requirement__name', ' button'];
      const properties = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'lineHeight', 'padding', 'margin', 'borderRadius', 'gap'];
      return selectors.map(selector => {
        const style = getComputedStyle(selector ? panel.querySelector(selector.trim()) : panel);
        // Placement owns the panel's outer margin; its internal spacing and controls stay shared.
        return Object.fromEntries(properties.filter(property => selector || property !== 'margin').map(property => [property, style[property]]));
      });
    });

    for (const theme of ['default', 'light']) {
      await page.evaluate(async theme => {
        const { themeService } = await import('/src/services/theme.service.js');
        themeService.set(theme);
      }, theme);
      for (const width of [1280, 800]) {
        await page.setViewportSize({ width, height: 900 });
        await page.getByRole('button', { name: 'Image', exact: true }).click();
        const createPanel = page.locator('.bz-image-panel .bz-download-requirement');
        await createPanel.waitFor();
        const createStyle = await visualStyles(createPanel);

        await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
        const agentPanel = page.locator('.is-agent-management .agent-creation-requirements .bz-download-requirement');
        await agentPanel.waitFor();
        let geometry;
        try {
          const sample = await page.waitForFunction(sampleCreationLayout, true, { timeout: 10000 });
          geometry = await sample.jsonValue();
          await sample.dispose();
        } catch (error) {
          const finalBounds = await page.evaluate(sampleCreationLayout, false);
          throw new Error(`${theme}/${width}: creation layout did not settle: ${JSON.stringify(finalBounds)}`, { cause: error });
        }
        const details = `${theme}/${width}: ${JSON.stringify(geometry)}`;
        if (width >= 1280) {
          // With room for them, the three stages stand side by side at one height across the whole workspace.
          assert.ok(Math.abs(geometry.editor.height - geometry.preview.height) <= 1 && Math.abs(geometry.preview.height - geometry.token.height) <= 1, `All three stages have equal height: ${details}`);
          assert.ok(geometry.token.x >= geometry.preview.x + geometry.preview.width, 'Social token is the third column');
          assert.ok(Math.abs(geometry.token.x + geometry.token.width - geometry.layout.x - geometry.layout.width) <= 1, 'The stages use the entire workspace width');
          assert.ok(Math.abs(geometry.editor.y - geometry.preview.y) <= 1, `Form and card stand beside each other. ${details}`);
          assert.ok(geometry.preview.x >= geometry.editor.x + geometry.editor.width, `The optional rail cannot squeeze creation into an implicit column. ${details}`);
        } else {
          // Under 900 pixels of room the stages stack in their order, each across the whole layout.
          assert.ok(geometry.editor.y + geometry.editor.height <= geometry.preview.y + 1 && geometry.preview.y + geometry.preview.height <= geometry.token.y + 1, `The stages stack in order. ${details}`);
          for (const stage of ['editor', 'preview', 'token']) assert.ok(Math.abs(geometry[stage].width - geometry.layout.width) <= 1, `${stage} spans the layout. ${details}`);
        }
        assert.equal(geometry.outsideEditor, true, `Downloads sit outside the editor column. ${details}`);
        assert.equal(geometry.fullWidth, true, `Downloads span the entire creation layout. ${details}`);
        assert.equal(geometry.aboveColumns, true, `Downloads precede both the form and agent card. ${details}`);
        assert.deepEqual(await visualStyles(agentPanel), createStyle, `${theme}/${width}: shared download typography, spacing and controls match CREATE`);
        const download = agentPanel.getByRole('button', { name: 'Download', exact: true });
        assert.equal(await download.isDisabled(), true, 'A browser without the model bridge cannot offer an LLM download');
        // A disabled Download says why it is off: its description is the sentence that sends the reader to the desktop app.
        const why = await download.evaluate(element => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent || '').join(' '));
        assert.match(why, /BonzAI Desktop/, `${theme}/${width}: the disabled Download names its reason: ${why}`);
        // Rows name their part, never a file or repository: those are model names, which the form never shows.
        const names = await agentPanel.locator('.bz-download-requirement__name').allTextContents();
        assert.ok(names.includes('Language model') && names.includes('Supporting files'), `The language model and the portrait plan's files are listed: ${names}`);
        assert.ok(names.every(name => !/\.gguf|\/|\.safetensors/i.test(name)), `No file or repository name is shown: ${names}`);
        // What the rows stand for: the plan answers Flux for every pipeline but the portrait's, so Flux here would mean
        // a scene model was asked for.
        const files = await agentPanel.evaluate(element => element.__vueParentComponent.setupState.entries.flatMap(row => row.names));
        assert.ok(files.includes('tongyi-mai/z-image-turbo') && files.some(name => /\.gguf$/.test(name) && !name.includes('z-image')), `The portrait pipeline and the language model are what download: ${files}`);
        assert.ok(files.every(name => !/flux/.test(name)), `Creating a profile and portrait downloads no scene image or video model: ${files}`);
        assert.ok((await agentPanel.locator('.bz-download-requirement__meta').allTextContents()).some(size => /GB|MB/.test(size)), 'Keep available sizes beside their rows');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: creation fits the viewport`);
      }
    }
  } finally { await browser.close(); }
});

test('finishing the missing LLM download enables agent generation without leaving the creator', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route('**/pipelines/plan', route => route.fulfill({ json: { ok: true } }));
    await page.route('**/downloads/list', route => route.fulfill({ json: { pipelines: [] } }));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="agent-download-test"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      window.fixtureLLMReady = false;
      window.fixtureModelChecks = 0;
      window.electronAPI = {
        checkModel: async filename => {
          if (!filename.includes('nemomix')) return true;
          window.fixtureModelChecks++;
          return window.fixtureLLMReady;
        },
        downloadModel: async (_url, filename) => {
          window.fixtureDownloadedFilename = filename;
          window.fixtureLLMReady = true;
          return true;
        },
        onDownloadProgress: () => () => {},
        getActiveDownloads: async () => [],
        store: { get: async (_key, fallback) => fallback, set: async () => true },
      };
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { createPinia } = await import(`/node_modules/.vite/deps/pinia.js?v=${servedDeps}`);
      const { default: SmartAgent } = await import('/src/components/SmartAgent.vue');
      const { createI18nPlugin } = await import('/src/i18n/index.js');
      const source = await (await fetch('/src/components/SmartAgent.vue')).text();
      const storeUrl = source.match(/import \{ useSkillStore \} from ["']([^"']+)/)[1];
      const { useSkillStore } = await import(storeUrl);
      const pinia = createPinia();
      await useSkillStore(pinia).initialize();
      window.downloadAgentFixture = createApp({ render: () => h(SmartAgent) }).use(pinia).use(createI18nPlugin());
      window.downloadAgentFixture.mount('#agent-download-test');
    }, await servedDepsVersion(url));
    const creator = page.locator('.is-agent-management');
    await creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true }).fill('An art director for product campaigns.');
    const download = creator.getByRole('button', { name: 'Download', exact: true });
    await download.waitFor();
    // While the model is missing, its Download leads and Generate waits, drawn as secondary (one filled button per state).
    const generate = creator.locator('.agent-generate-actions > .agent-generate');
    assert.equal(await generate.isDisabled(), true);
    assert.match(await generate.getAttribute('class'), /\bbz-btn--secondary\b/);
    const checksBefore = await page.evaluate(() => window.fixtureModelChecks);
    await download.click();
    await page.waitForFunction(() => !document.querySelector('.is-agent-management .agent-generate-actions > .agent-generate').disabled);
    assert.match(await generate.getAttribute('class'), /\bbz-btn--agent-cta\b/, 'downloaded, Generate leads');
    assert.ok(await page.evaluate(count => window.fixtureModelChecks > count, checksBefore), 'The creator rechecks model availability after the native LLM download');
    assert.match(await page.evaluate(() => window.fixtureDownloadedFilename), /nemomix/);
    assert.equal(await creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true }).inputValue(), 'An art director for product campaigns.');
    await page.evaluate(() => window.downloadAgentFixture.unmount());
  } finally { await browser.close(); }
});

// The real renderer must stop the queue as well as its current native transfer.
test('cancelling agent downloads stops native work and prevents queued pipeline prefetch', { skip: !url, timeout: 60000 }, async () => {
 const browser = await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}), STOPPED);
 try {
  const page = await browser.newPage();
  let prefetches = 0;
  await page.route('**/pipelines/plan', route => route.fulfill({json:{ok:false,repos:[],required_files:[]}}));
  await page.route('**/pipelines/prefetch', route => { prefetches++; return route.fulfill({status:202,json:{pipeline_id:'unexpected'}}); });
  await page.route('**/downloads/list', route => route.fulfill({json:{pipelines:[]}}));
  await page.addInitScript(() => {
   localStorage.setItem('bonzai.onboarding.v4.completed','true');
   window.electronAPI = {
    checkModel: async () => false,
    getActiveDownloads: async () => [],
    onDownloadProgress: () => () => {},
    downloadModel: async (_url, filename) => { window.startedFilename=filename; return new Promise(resolve => {window.finishCancelledDownload=resolve;}); },
    cancelModelDownload: async filename => {window.cancelledFilename=filename; window.finishCancelledDownload(false); return true;},
    store: {get:async (_key,fallback)=>fallback,set:async()=>true},
   };
  });
  await page.goto(url);
  await page.getByRole('button',{name:'Smart Agents',exact:true}).click();
  const panel = page.locator('.is-agent-management .bz-download-requirement');
  await panel.getByRole('button',{name:'Download',exact:true}).click();
  await page.waitForFunction(()=>window.startedFilename);
  assert.equal(await panel.getByText('downloading',{exact:true}).count(),0);
  await panel.getByRole('button',{name:'Cancel',exact:true}).click();
  await panel.getByRole('button',{name:'Download',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.cancelledFilename===window.startedFilename),true);
  assert.equal(prefetches,0);
  assert.equal(await panel.getByRole('progressbar').count(),0);
 } finally { await browser.close(); }
});

test('cancelling during pipeline startup cancels the late pipeline and keeps the queue stopped', { skip: !url, timeout: 60000 }, async () => {
 const browser = await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}), STOPPED);
 try {
  const page = await browser.newPage();
  let releasePrefetch;
  let prefetches = 0;
  const cancelled = [];
  await page.route('**/pipelines/plan', route => route.fulfill({json:{ok:false,repos:[],required_files:[]}}));
  await page.route('**/pipelines/prefetch', async route => {
    prefetches++;
    await new Promise(resolve => { releasePrefetch = resolve; });
    await route.fulfill({status:202,json:{pipeline_id:'late-image'}});
  });
  await page.route('**/downloads/cancel/*', route => {cancelled.push(route.request().url().split('/').pop()); return route.fulfill({json:{ok:true}});});
  await page.route('**/downloads/list', route => route.fulfill({json:{pipelines:[]}}));
  await page.addInitScript(() => {
   localStorage.setItem('bonzai.onboarding.v4.completed','true');
   window.electronAPI = { checkModel: async () => true, getActiveDownloads: async () => [], onDownloadProgress: () => () => {}, downloadModel: async () => true, store: {get:async (_key,fallback)=>fallback,set:async()=>true} };
  });
  await page.goto(url);
  await page.getByRole('button',{name:'Smart Agents',exact:true}).click();
  const panel = page.locator('.is-agent-management .bz-download-requirement');
  const started = page.waitForRequest('**/pipelines/prefetch');
  await panel.getByRole('button',{name:'Download',exact:true}).click();
  await started;
  await panel.getByRole('button',{name:'Cancel',exact:true}).click();
  await panel.getByRole('button',{name:'Download',exact:true}).waitFor();
  const stopped = page.waitForResponse('**/downloads/cancel/late-image');
  releasePrefetch();
  await stopped;
  assert.deepEqual(cancelled,['late-image']);
  assert.equal(prefetches,1);
  assert.equal(await panel.getByRole('progressbar').count(),0);
 } finally { await browser.close(); }
});

// A batch that downloads a language model, then has a pipeline refused for space, once stayed on "Downloading" for
// good: nothing cleared it. The refusal ends the batch, the card says what it needs and what is free as the server
// counted, and nothing reads as a failure.
test('a pipeline refused for space after a language model download ends the batch and says why', { skip: !url, timeout: 60000 }, async () => {
 const browser = await guardLocalServers(await chromium.launch({headless:true,channel:'chrome'}), STOPPED);
 try {
  const page = await browser.newPage();
  const prefetched = [];
  await page.route('**/pipelines/plan', route => route.fulfill({json:{ok:false,repos:[],required_files:[]}}));
  await page.route('**/pipelines/prefetch', route => { prefetched.push(route.request().postDataJSON().pipeline); return route.fulfill({status:507,json:{ok:false,error:'insufficient_space',message:'This download does not fit in the free space on this computer.',download_bytes:12.4e9,download_bytes_known:true,free_bytes:3.2e9}}); });
  await page.route('**/downloads/list', route => route.fulfill({json:{pipelines:[]}}));
  await page.addInitScript(() => {
   localStorage.setItem('bonzai.onboarding.v4.completed','true');
   window.electronAPI = { checkModel: async () => false, getActiveDownloads: async () => [], onDownloadProgress: () => () => {},
    downloadModel: async (_url, filename) => { window.downloaded = filename; return true; }, store: {get:async (_key,fallback)=>fallback,set:async()=>true} };
  });
  await page.goto(url);
  await page.getByRole('button',{name:'Smart Agents',exact:true}).click();
  const panel = page.locator('.is-agent-management .bz-download-requirement');
  await panel.getByRole('button',{name:'Download',exact:true}).click();
  const space = panel.locator('.bz-download-requirement__space');
  await space.waitFor();
  assert.ok(await page.evaluate(() => window.downloaded), 'the language model was not downloaded first');
  assert.ok(prefetched.length > 0, 'no pipeline was asked for');
  assert.match(await space.innerText(), /12\.4 GB[\s\S]*3\.2 GB/);
  assert.equal(await panel.getByRole('progressbar').count(), 0, 'the card stayed on Downloading');
  assert.equal(await panel.locator('.bz-download-requirement__error').count(), 0, 'a refusal for space reads as a failure');
  assert.equal(await panel.getByRole('button',{name:'Download',exact:true}).getAttribute('aria-disabled'), 'true');
 } finally { await browser.close(); }
});
