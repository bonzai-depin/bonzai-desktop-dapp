// An image that is asked for is in the image history from that moment, whatever becomes of the request. Only the
// local image service and the application store are simulated; the view, the journal of running tasks and the
// history are the app's own. The audio and video views share the same request wrapper and the same rows.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/media-task-history.browser.test.mjs
//
// What this guards: a request that failed, that was held back by a model still to download, or that the window was
// refreshed in the middle of, left nothing in the history: the prompt was gone with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const html = (view, servedDeps) => `<!doctype html><html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="app"></div><script type="module">
  const { createApp } = await import('/node_modules/.vite/deps/vue.js?v=${servedDeps}');
  const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
  const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
  const { createI18nPlugin } = await import('/src/i18n/index.js');
  const { default: View } = await import('/src/components/${view}.vue');
  const { vTip } = await import('/src/services/guide/tooltip.js');
  window.vm = createApp(View).use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#app');
</script></body></html>`;

async function open(browser, view = 'GenerativeImage', kind = 'image') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const service = { saved: {}, asked: [], next: [], problems: [] };
  page.on('pageerror', error => service.problems.push(error.message));
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  // The local image service: every request for an image is answered as the test says, or left unanswered.
  await page.route(/http:\/\/(?:127\.0\.0\.1|localhost):65000\//, async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (request.method() !== 'POST' || !(path === `/${kind}` || path.startsWith(`/${kind}/`))) return route.fulfill({ headers: CORS, json: { status: 'ready', downloaded: true, models: [], pipelines: [], available: true } });
    service.asked.push(request.postDataJSON()?.prompt ?? request.postDataJSON()?.text ?? '');
    const answer = service.next.shift();
    if (answer) return route.fulfill({ status: answer.status, headers: CORS, json: answer.json });
    // No answer: the service is still at work when the window goes away.
  });
  await page.exposeBinding('__main', async (_source, method, key, value) => { if (method === 'get') return service.saved[key] ?? null; service.saved[key] = value; return true; });
  await page.addInitScript(() => { window.electronAPI = { store: { get: async (key, fallback) => (await window.__main('get', key)) ?? fallback, set: async (key, value) => window.__main('set', key, JSON.parse(JSON.stringify(value))), has: async key => (await window.__main('get', key)) != null } }; });
  const servedDeps = await servedDepsVersion(url);
  await page.route('**/media-task-history.html', route => route.fulfill({ contentType: 'text/html', body: html(view, servedDeps) }));
  // The view as it stands once its model is installed and the person may use it: `load` brings the page up, and the
  // readiness check it starts is waited for before the view is told it may generate.
  const settle = () => page.evaluate(() => { window.vm.hasAccess = true; window.vm.readiness.ok = true; window.vm.readiness.authRequired = false; });
  const ready = async load => {
    const checked = page.waitForResponse(response => response.url().includes('/pipelines/plan'), { timeout: 60000 });
    await load(); await checked;
    await page.waitForFunction(() => window.vm?.readiness?.checking === false, null, { timeout: 60000 });
    await settle();
  };
  await ready(() => page.goto(`${url}/media-task-history.html`));
  return { page, service, ready, settle };
}
const rows = page => page.evaluate(() => [...document.querySelectorAll('[data-task]')].map(row => ({ status: row.dataset.status, title: row.querySelector('.bz-tasks__title').innerText.trim(), state: row.querySelector('.bz-tasks__state').innerText.trim(), buttons: [...row.querySelectorAll('button')].map(button => button.getAttribute('aria-label') || button.innerText.trim()) })));
const history = page => page.evaluate(() => window.vm.inferences.map(item => item.question));
const idle = page => page.waitForFunction(() => !window.vm.isLoading && !document.querySelector('[data-task][data-status="running"]'), null, { timeout: 30000 });

test('an image request that fails, is held back or is refreshed away stays in the history to be tried again', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, service, ready, settle } = await open(browser);

    // It fails: the prompt stays at the head of the history; the reason is kept out of the row and read from
    // the keyboard, in the tooltip of its state.
    service.next.push({ status: 500, json: { error: 'The image model ran out of memory.' } });
    await page.evaluate(() => window.vm.sendMessage('A lighthouse at dusk'));
    await idle(page);
    let [row] = await rows(page);
    assert.deepEqual([row.status, row.title, row.buttons], ['failed', 'A lighthouse at dusk', ['Try again', 'Remove from history']]);
    assert.equal(row.state, 'Stopped by an error');
    await page.focus('[data-task] .bz-tasks__title');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => { const tip = document.getElementById('bz-tip'); return tip && !tip.hidden && tip.textContent.trim().length > 0; }, null, { timeout: 5000 });
    assert.deepEqual(await history(page), []);

    // Tried again from the row, it is generated: the result is in the history and the row is gone.
    service.next.push({ status: 200, json: { image: PIXEL, width: 1, height: 1 } });
    await page.click('[data-task] .bz-btn');
    await page.waitForFunction(() => window.vm.inferences.length === 1, null, { timeout: 30000 });
    await idle(page);
    assert.deepEqual(await rows(page), []);
    assert.deepEqual(await history(page), ['A lighthouse at dusk']);
    assert.deepEqual(service.asked, ['A lighthouse at dusk', 'A lighthouse at dusk']);

    // Its model is not installed: nothing is generated, and what was asked waits for the download.
    service.next.push({ status: 409, json: { repo_status: { repo: 'example/image-model', missing: 1, exists: false } } });
    await page.evaluate(() => window.vm.sendMessage('A fox in snow'));
    await idle(page);
    [row] = await rows(page);
    assert.deepEqual([row.status, row.title, row.buttons[0]], ['interrupted', 'A fox in snow', 'Try again']);
    assert.match(row.state, /Waiting for its model/);

    // The window is refreshed while an image is being generated.
    await page.waitForFunction(() => window.vm.readiness.checking === false);
    await settle();
    await page.evaluate(() => { window.vm.sendMessage('A harbour in fog'); });
    await page.waitForSelector('[data-task][data-status="running"]', { timeout: 30000 });
    assert.deepEqual((await rows(page)).map(item => [item.title, item.status, item.buttons.length]), [['A harbour in fog', 'running', 0], ['A fox in snow', 'interrupted', 2]]);
    await page.waitForFunction(() => window.vm.isLoading);
    await ready(() => page.reload());
    await page.waitForSelector('[data-task]', { timeout: 30000 });
    assert.deepEqual((await rows(page)).map(item => [item.title, item.status, item.buttons[0]]), [['A harbour in fog', 'interrupted', 'Try again'], ['A fox in snow', 'interrupted', 'Try again']]);
    // What had been generated before is still there, and what the refresh interrupted is generated when asked again.
    await page.waitForFunction(() => window.vm.inferences.length === 1, null, { timeout: 30000 });
    service.next.push({ status: 200, json: { image: PIXEL, width: 1, height: 1 } });
    await page.click('[data-task] .bz-btn');
    await page.waitForFunction(() => window.vm.inferences.length === 2, null, { timeout: 30000 });
    await idle(page);
    assert.deepEqual(await history(page), ['A lighthouse at dusk', 'A harbour in fog']);
    assert.deepEqual((await rows(page)).map(item => item.title), ['A fox in snow']);

    // An entry the person no longer wants is removed.
    await page.click('[data-task] .bz-iconbtn');
    await page.waitForFunction(() => !document.querySelector('[data-task]'));
    assert.deepEqual(service.problems, []);
  } finally { await browser.close(); }
});

test('a sound or a video that fails is kept in its own history the same way', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    for (const [view, kind, prompt] of [['GenerativeAudio', 'audio', 'A calm voice reading the shipping forecast'], ['GenerativeVideo', 'video', 'Waves breaking on a breakwater']]) {
      const { page, service } = await open(browser, view, kind);
      service.next.push({ status: 500, json: { error: 'The model ran out of memory.' } });
      // A video from a prompt alone, on the model that needs no reference image.
      await page.evaluate(prompt => { const vm = window.vm; if ('videoModel' in vm) { vm.videoModel = 'fast'; vm.mode = 't2v'; } return vm.sendMessage(prompt); }, prompt);
      await idle(page);
      const [row] = await rows(page);
      assert.deepEqual([row?.status, row?.title, row?.buttons], ['failed', prompt, ['Try again', 'Remove from history']], view);
      assert.equal(service.asked.length, 1, `${view}: the request reached the ${kind} service`);
      // It is written where a refresh finds it, under its own kind.
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('bonzai.runningTasks.v1')));
      assert.deepEqual(stored.map(task => [task.kind, task.status, task.prompt]), [[kind, 'failed', prompt]], view);
      assert.deepEqual(service.problems, [], view);
      await page.context().clearCookies(); await page.evaluate(() => localStorage.clear()); await page.close();
    }
  } finally { await browser.close(); }
});

test('a question the window was refreshed in the middle of answering is still in the conversation history', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), saved = {}, problems = [];
    page.on('pageerror', error => problems.push(error.message));
    await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
    await page.exposeBinding('__main', async (_source, method, key, value) => { if (method === 'get') return saved[key] ?? null; saved[key] = value; return true; });
    // The model begins its answer and is still writing when the window goes away.
    await page.addInitScript(() => {
      const listeners = new Set();
      const known = { store: { get: async (key, fallback) => (await window.__main('get', key)) ?? fallback, set: async (key, value) => window.__main('set', key, JSON.parse(JSON.stringify(value))), has: async key => (await window.__main('get', key)) != null },
        onChatToken: heard => { listeners.add(heard); return () => listeners.delete(heard); },
        chatStream: async () => { for (const word of ['The ', 'tide ', 'is ']) { for (const heard of listeners) heard(word); await new Promise(resolve => setTimeout(resolve, 40)); } window.writing = true; await new Promise(() => {}); },
        abortChatStream: async () => false };
      window.electronAPI = new Proxy(known, { get: (target, key) => (key in target ? target[key] : typeof key === 'string' && key.startsWith('on') ? () => () => {} : async () => null) });
    });
    const servedDeps = await servedDepsVersion(url);
    await page.route('**/media-task-history.html', route => route.fulfill({ contentType: 'text/html', body: html('GenerativeText', servedDeps) }));
    await page.goto(`${url}/media-task-history.html`);
    await page.waitForFunction(() => window.vm?.sendMessage, null, { timeout: 60000 });
    await page.evaluate(() => { window.vm.hasAccess = true; window.vm.sendMessage('What is the tide today?'); });
    await page.waitForFunction(() => window.writing && window.vm.inferences.length === 1, null, { timeout: 30000 });
    // Written while the answer is still being given, not only once it ends.
    assert.deepEqual((saved.textInferences || []).map(item => item.question), ['What is the tide today?']);

    await page.reload();
    await page.waitForFunction(() => window.vm?.inferences?.length === 1, null, { timeout: 60000 });
    const found = await page.evaluate(() => window.vm.inferences.map(item => [item.question, item.error, item.errorMessage]));
    assert.deepEqual(found, [['What is the tide today?', true, 'Interrupted before the answer was finished. Send it again.']]);
    // It is listed in the history, where opening it shows the note and its Retry action (chat/ChatMessage.vue).
    assert.match(await page.locator('#app').innerText(), /What is the tide today\?/);
    assert.deepEqual(problems, []);
  } finally { await browser.close(); }
});
