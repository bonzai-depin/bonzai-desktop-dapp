import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// A file the owner holds with other bytes than its pin is damaged: its row says it is downloaded again. A file from
// another revision works as it is: the update is offered on a row of its own, never counted in what a download needs,
// never in the way. In model management, Check files reads what is on this computer and ends in one line, offering
// the download or the update in place.
const url = process.env.BONZAI_UI_URL;
const page = '<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:16px;box-sizing:border-box;background:var(--bz-canvas)}#mount{max-width:900px;margin:auto}</style></head><body><div id="mount"></div></body></html>';

const themeIds = view => view.evaluate(async () => (await import('/src/services/theme.service.js')).themeService.list().map(theme => theme.id));
const setTheme = async (view, id) => {
  await view.evaluate(async id => (await import('/src/services/theme.service.js')).themeService.set(id), id);
  await view.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    .then(() => Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming?.().endTime))
      .map(animation => animation.finished.catch(() => {})))));
};
// Each given text below 4.5:1 against the surfaces it is painted on.
const unreadable = (view, selector) => view.evaluate(selector => {
  const context = document.createElement('canvas').getContext('2d');
  const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data]; };
  const luminance = channels => channels.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
  const found = [];
  for (const element of document.querySelectorAll(selector)) {
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    let surface = [255, 255, 255];
    for (const layer of layers) { const [r, g, b, a] = rgba(layer); surface = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255); }
    const [r, g, b, a] = rgba(getComputedStyle(element).color);
    const text = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255);
    const [high, low] = [luminance(text), luminance(surface)].sort((x, y) => y - x);
    const contrast = (high + 0.05) / (low + 0.05);
    if (contrast < 4.5) found.push(`"${element.textContent.trim().slice(0, 40)}" ${contrast.toFixed(2)}:1`);
  }
  return found;
}, selector);

async function open(browser, mount) {
  const view = await browser.newPage();
  await view.goto(new URL('/src/assets/tokens.css', url).href);
  await view.setContent(page);
  await view.evaluate(mount, await servedDepsVersion(url));
  return view;
}

test('a damaged file says so, and an update is offered without being needed', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser, async servedDeps => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: DownloadRequirement } = await import('/src/components/DownloadRequirement.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.clicks = { download: 0, update: 0 };
      window.card = reactive({
        category: 'image',
        items: [{ repo: 'test/damaged', category: 'image', bytes: 5e9, damaged: true }, { name: 'projector.gguf', category: 'image', bytes: 1e9 }],
        needBytes: 6e9, needKnown: true, freeBytes: 6.1e9, updateCount: 1, updateBytes: 300e6,
        onDownload: () => window.clicks.download++, onUpdate: () => window.clicks.update++,
      });
      createApp({ render: () => h(DownloadRequirement, window.card) }).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    });
    const card = view.locator('.bz-download-requirement');
    await card.waitFor();
    // Its words, beside an icon that carries the danger hue.
    assert.equal(await card.locator('.bz-download-requirement__damaged').evaluate(element => [...element.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join('').trim()), 'Damaged; download again');
    assert.equal(await card.locator('.bz-download-requirement__damaged .material-symbols-outlined').getAttribute('aria-hidden'), 'true');
    assert.equal(await card.locator('.bz-download-requirement__damaged').count(), 1, 'only the damaged row says so');
    // The update is its own row: the total and the space check hold only what is needed, 6.0 GB in 6.1 GB free.
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '6.0 GB');
    assert.equal(await card.locator('.bz-download-requirement__space').count(), 0);
    const update = card.locator('.bz-download-requirement__update');
    assert.equal(await update.locator('.bz-download-requirement__name').innerText(), 'Update available, 300 MB');
    assert.equal(await card.locator('.bz-btn--primary').count(), 1, 'one filled button: Download');
    assert.equal(await card.locator('.bz-btn--primary').innerText(), 'Download');
    await update.getByRole('button', { name: 'Update', exact: true }).click();
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    assert.deepEqual(await view.evaluate(() => window.clicks), { download: 1, update: 1 });

    // With nothing to download, the card is the update's, and Update is its one filled button.
    await view.evaluate(() => Object.assign(window.card, { items: [], needBytes: 0, freeBytes: 1e9 }));
    assert.equal(await card.locator('.bz-download-requirement__title').innerText(), 'Update available');
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '300 MB');
    assert.equal(await card.locator('.bz-download-requirement__update').count(), 0, 'said once, in the head');
    assert.deepEqual(await card.locator('button').allInnerTexts(), ['Update']);
    await card.getByRole('button', { name: 'Update', exact: true }).click();
    assert.equal(await view.evaluate(() => window.clicks.update), 2);
    // That update is all this card downloads: it is held against the free space.
    await view.evaluate(() => Object.assign(window.card, { freeBytes: 100e6 }));
    assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs 300 MB; 100 MB is free on this computer. Free up space to download.');
    assert.equal(await card.getByRole('button', { name: 'Update', exact: true }).getAttribute('aria-disabled'), 'true');
    await card.getByRole('button', { name: 'Update', exact: true }).dispatchEvent('click');
    assert.equal(await view.evaluate(() => window.clicks.update), 2, 'a blocked update does not start');

    // Readable in every theme.
    await view.evaluate(() => Object.assign(window.card, { items: [{ repo: 'test/damaged', category: 'image', bytes: 5e9, damaged: true }], needBytes: 5e9, freeBytes: 80e9 }));
    const failures = [];
    for (const theme of await themeIds(view)) {
      await setTheme(view, theme);
      for (const line of await unreadable(view, '.bz-download-requirement__damaged, .bz-download-requirement__update .bz-download-requirement__name')) failures.push(`${theme}: ${line}`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
});

test('Check files ends in one line, with the download or the update in place', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser, async servedDeps => {
      // The local server, answered here: every pipeline is installed, its check runs once and then ends in what the
      // test sets, and every download completes.
      window.requests = [];
      window.result = [];
      // A check stays half done until the test has seen its progress, then ends in `result`.
      window.held = false;
      const polls = {};
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      window.fetch = async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        const body = options.body ? JSON.parse(options.body) : null;
        window.requests.push({ path, method: options.method || 'GET', body });
        if (path === '/pipelines/plan') return json({ ok: true, plan: { repos_to_fetch: ['test/repo'], single_files: [] } });
        if (path === '/pipelines/verify') { polls[body.pipeline] = 0; return json({ pipeline: body.pipeline, status: 'running', files: [], bytes_done: 0, bytes_total: 100 }, 202); }
        if (path.startsWith('/pipelines/verify/')) {
          const pipeline = decodeURIComponent(path.split('/').pop());
          polls[pipeline] += 1;
          return json(polls[pipeline] === 1 || window.held ? { pipeline, status: 'running', files: [], bytes_done: 50, bytes_total: 100 }
            : { pipeline, status: 'done', files: window.result, bytes_done: 100, bytes_total: 100 });
        }
        // `window.running`: a plain download of these files is running and has fetched all it will.
        if (path === '/pipelines/prefetch' && window.running && body.update) return json({ ok: false, error: 'download_running', pipeline_id: 'download-0', message: 'A download is running; update after it finishes.' }, 409);
        if (path === '/pipelines/prefetch') return json({ ok: true, pipeline_id: 'download-1' }, 202);
        if (path.startsWith('/downloads/status/')) return json({ status: 'completed', total_progress: 100 });
        return json({}, 404);
      };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: ModelLicenses } = await import('/src/components/ModelLicenses.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp(ModelLicenses).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    });
    const row = view.locator('.bz-license__row').filter({ has: view.getByRole('button', { name: 'Check files', exact: true }) }).first();
    await row.waitFor();
    // Language models have no Check files: their files carry no pinned checksum here.
    assert.equal(await view.locator('.bz-license__row', { hasText: 'Text' }).getByRole('button', { name: 'Check files' }).count(), 0);
    const strip = () => view.locator('.bz-license__check').first();

    await view.evaluate(() => { window.held = true; window.result = [{ name: 'a', status: 'verified' }, { name: 'b', status: 'damaged' }, { name: 'c', status: 'damaged' }]; });
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Checking files… 50%' }).waitFor();
    assert.equal(await strip().locator('progress').count(), 1);
    await view.evaluate(() => { window.held = false; });
    await strip().locator('.bz-license__check-text', { hasText: '2 files damaged — download again' }).waitFor();
    assert.equal(await row.getByRole('button', { name: 'Check files', exact: true }).count(), 1, 'it can be checked again');
    assert.equal(await strip().getByRole('button', { name: 'Download', exact: true }).evaluate(el => el.__bzTip),
      'Downloads the damaged files again, as they were published');
    await strip().getByRole('button', { name: 'Download', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Downloaded and verified' }).waitFor();
    const downloads = await view.evaluate(() => window.requests.filter(request => request.path === '/pipelines/prefetch').map(request => request.body));
    assert.ok(downloads.length > 0 && downloads.every(body => body.update === undefined), 'damaged files come with a plain download');

    // Files from another revision: usable, and the update is offered in place.
    await view.evaluate(() => { window.requests = []; window.result = [{ name: 'a', status: 'verified' }, { name: 'b', status: 'other_revision' }]; });
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Files usable; an update is available' }).waitFor();
    await strip().getByRole('button', { name: 'Update', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Downloaded and verified' }).waitFor();
    const updates = await view.evaluate(() => window.requests.filter(request => request.path === '/pipelines/prefetch').map(request => request.body));
    assert.ok(updates.length > 0 && updates.every(body => body.update === true));

    // An update asked while a plain download runs is not reported done: it says to wait, and stays offered.
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Files usable; an update is available' }).waitFor();
    await view.evaluate(() => { window.running = true; });
    await strip().getByRole('button', { name: 'Update', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'A download is running; update after it finishes' }).waitFor();
    assert.equal(await strip().locator('.bz-license__check-text', { hasText: 'Downloaded and verified' }).count(), 0);
    await view.evaluate(() => { window.running = false; });
    await strip().getByRole('button', { name: 'Update', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'Downloaded and verified' }).waitFor();

    await view.evaluate(() => { window.result = [{ name: 'a', status: 'verified' }, { name: 'b', status: 'verified' }]; });
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: 'All files verified' }).waitFor();
    assert.equal(await strip().locator('button').count(), 0, 'nothing to do');

    await view.evaluate(() => { window.result = [{ name: 'a', status: 'damaged' }]; });
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    await strip().locator('.bz-license__check-text', { hasText: '1 file damaged — download again' }).waitFor();
    const failures = [];
    for (const theme of await themeIds(view)) {
      await setTheme(view, theme);
      for (const line of await unreadable(view, '.bz-license__check-text')) failures.push(`${theme}: ${line}`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
});

test('a row of several pipelines follows every download it starts, and names only the models whose update must wait', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser, async servedDeps => {
      // The local server, answered here: the check ends in another revision; an update of the OCR pipeline meets a
      // plain download that has fetched all it will (409), and the others start downloads that end after one poll.
      window.requests = [];
      const polls = {};
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      window.fetch = async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        const body = options.body ? JSON.parse(options.body) : null;
        window.requests.push({ path, body });
        if (path === '/pipelines/plan') return json({ ok: true, plan: { repos_to_fetch: ['test/repo'], single_files: [] } });
        if (path === '/pipelines/verify') return json({ pipeline: body.pipeline, status: 'running', files: [], bytes_done: 0, bytes_total: 100 }, 202);
        if (path.startsWith('/pipelines/verify/')) return json({ status: 'done', files: [{ name: 'a', status: 'other_revision' }], bytes_done: 100, bytes_total: 100 });
        if (path === '/pipelines/prefetch' && body.pipeline === 'ocr') return json({ ok: false, error: 'download_running', message: 'A download is running; update after it finishes.' }, 409);
        if (path === '/pipelines/prefetch') return json({ ok: true, pipeline_id: `download-${body.pipeline}` }, 202);
        if (path.startsWith('/downloads/status/')) {
          const id = decodeURIComponent(path.split('/').pop());
          polls[id] = (polls[id] || 0) + 1;
          return json(polls[id] === 1 ? { status: 'downloading', total_progress: 50 } : { status: 'completed', total_progress: 100 });
        }
        return json({}, 404);
      };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: ModelLicenses } = await import('/src/components/ModelLicenses.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp(ModelLicenses).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    });
    const row = view.locator('.bz-license__row').filter({ hasText: 'Qwen 3.5 0.8B Vision' }).filter({ has: view.getByRole('button', { name: 'Check files', exact: true }) }).first();
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    const strip = view.locator('.bz-license__check').first();
    await strip.locator('.bz-license__check-text', { hasText: 'Files usable; an update is available' }).waitFor();
    await view.evaluate(() => { window.requests = []; });
    await strip.getByRole('button', { name: 'Update', exact: true }).click();
    await strip.locator('.bz-license__check-text', { hasText: 'A download is running for Qwen 3.5 Vision OCR; update after it finishes' }).waitFor();
    const requests = await view.evaluate(() => window.requests);
    assert.deepEqual(requests.filter(request => request.path === '/pipelines/prefetch').map(request => request.body.pipeline).sort(), ['ocr', 'vision', 'vision_caption'],
      'every pipeline of the row is asked, after one must wait');
    const followed = requests.filter(request => request.path.startsWith('/downloads/status/')).map(request => request.path.split('/').pop());
    assert.deepEqual([...new Set(followed)].sort(), ['download-vision', 'download-vision_caption'], 'each download started is followed');
    assert.ok(followed.filter(id => id === 'download-vision').length >= 2, 'to its end');
    assert.equal(await strip.getByRole('button', { name: 'Update', exact: true }).count(), 1, 'the update stays offered for the one that waits');
  } finally {
    await browser.close();
  }
});

test('an update of the painting model told to wait again says why in the neutral tone, keeps Update, and logs no error', { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    view.on('pageerror', error => errors.push(error.message));
    view.on('console', message => { if (message.type() === 'error' && /download/i.test(message.text()) && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
    // The media service, answered here: the painting model is ready, with an update; every update meets a plain
    // download that has fetched all it will, and the one it follows ends at once.
    const asked = [];
    await view.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin === new URL(url).origin) return route.continue();
      if (request.port !== '65000') return route.abort();
      asked.push(request.pathname);
      const answer = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (request.pathname === '/pipelines/plan') return answer({ ok: true, updates: [{ repo: 'test/paint', name: 'paint.gguf', bytes: 2e9 }], free_bytes: 1e11 });
      if (request.pathname === '/pipelines/prefetch') return answer({ ok: false, error: 'download_running', pipeline_id: 'plain', message: 'A download is running; update after it finishes.' }, 409);
      if (request.pathname === '/downloads/status/plain') return answer({ status: 'completed', total_progress: 100, tasks: {} });
      return answer({}, 404);
    });
    await view.goto(new URL('/src/assets/tokens.css', url).href);
    await view.setContent(page);
    await view.evaluate(async servedDeps => {
      window.electronAPI = { store: { get: async (key, fallback) => fallback, set: async () => {} }, checkModel: async () => true, loadModel: async () => ({ success: true }), resetChat: async () => {}, getSystemInfo: async () => ({}) };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Generative3D } = await import('/src/components/Generative3D.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp(Generative3D).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    }, await servedDepsVersion(url));
    const card = view.locator('.three-download');
    await card.getByRole('button', { name: 'Update', exact: true }).click();
    const notice = card.locator('.bz-download-requirement__notice', { hasText: 'A download is running; update after it finishes' });
    await notice.waitFor();
    assert.equal(asked.filter(path => path === '/pipelines/prefetch').length, 2, 'it followed the running download, then asked again');
    assert.equal(await card.locator('.bz-download-requirement__error').count(), 0, 'no failure is reported');
    assert.equal(await card.evaluate(element => element.classList.contains('is-error')), false);
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await notice.evaluate(element => {
      const probe = Object.assign(document.createElement('span'), { style: 'color: var(--bz-fg)' });
      element.append(probe);
      const neutral = getComputedStyle(probe).color === getComputedStyle(element).color;
      probe.remove();
      return neutral;
    }), true, 'read in the text colour, not the danger hue');
    assert.equal(await card.getByRole('button', { name: 'Update', exact: true }).isEnabled(), true, 'Update stays offered');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// Every pipeline of a row is told apart: one whose files do not fit and one that must wait each have their line; a
// start the server refuses has its own, with the server's words only in its tip; a download that fails without words
// is said in the app's own sentence. What did start is followed to its end whatever the others met.
test('a row says what each pipeline met, follows every download that started, and words a failure that gave no reason', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser, async servedDeps => {
      window.requests = [];
      window.answers = {};
      const polls = {};
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      window.fetch = async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        const body = options.body ? JSON.parse(options.body) : null;
        window.requests.push({ path, body });
        if (path === '/pipelines/plan') return json({ ok: true, plan: { repos_to_fetch: ['test/repo'], single_files: [] } });
        if (path === '/pipelines/verify') return json({ pipeline: body.pipeline, status: 'running', files: [], bytes_done: 0, bytes_total: 100 }, 202);
        if (path.startsWith('/pipelines/verify/')) return json({ status: 'done', files: [{ name: 'a', status: 'other_revision' }], bytes_done: 100, bytes_total: 100 });
        if (path === '/pipelines/prefetch') {
          const answer = window.answers[body.pipeline];
          if (answer === 'full') return json({ ok: false, error: 'insufficient_space', download_bytes: 9e9, free_bytes: 1e9 }, 507);
          if (answer === 'running') return json({ ok: false, error: 'download_running', message: 'A download is running; update after it finishes.' }, 409);
          if (answer === 'refused') return json({ error: 'The model hub refused the request' }, 500);
          return json({ ok: true, pipeline_id: `download-${body.pipeline}` }, 202);
        }
        if (path.startsWith('/downloads/status/')) {
          const id = decodeURIComponent(path.split('/').pop());
          polls[id] = (polls[id] || 0) + 1;
          if (window.answers[id] === 'silent') return json({ status: 'failed', total_progress: 0, tasks: { a: { status: 'failed', error_message: '', error_code: 'no_reason' } } });
          return json(polls[id] < 3 ? { status: 'downloading', total_progress: 50 } : { status: 'completed', total_progress: 100 });
        }
        return json({}, 404);
      };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: ModelLicenses } = await import('/src/components/ModelLicenses.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp(ModelLicenses).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    });
    const row = view.locator('.bz-license__row').filter({ hasText: 'Qwen 3.5 0.8B Vision' }).filter({ has: view.getByRole('button', { name: 'Check files', exact: true }) }).first();
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    const strip = view.locator('.bz-license__check').first();
    const lines = () => strip.locator('.bz-license__check-text').allTextContents();
    const tipOf = text => strip.locator('.bz-license__check-text', { hasText: text }).evaluate(element =>
      (element.getAttribute('aria-describedby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim());
    const followed = async () => (await view.evaluate(() => window.requests)).filter(request => request.path.startsWith('/downloads/status/')).map(request => request.path.split('/').pop());
    await strip.locator('.bz-license__check-text', { hasText: 'Files usable; an update is available' }).waitFor();

    // One pipeline's files do not fit, one must wait, one starts: both lines, and the one that started is followed.
    await view.evaluate(() => { window.requests = []; window.answers = { vision: 'full', ocr: 'running' }; });
    await strip.getByRole('button', { name: 'Update', exact: true }).click();
    await strip.locator('.bz-license__check-text', { hasText: 'Not enough free space' }).waitFor();
    assert.deepEqual(await lines(), ['Not enough free space; free up space and try again', 'A download is running for Qwen 3.5 Vision OCR; update after it finishes'], 'both lines');
    assert.ok((await followed()).filter(id => id === 'download-vision_caption').length >= 3, 'the download that started is followed to its end');
    assert.equal(await strip.getByRole('button', { name: 'Update', exact: true }).count(), 1, 'the update stays offered for the one that waits');

    // One start is refused, one download fails without words, one completes: the refusal and the failure each say so,
    // the server's words and the app's sentence in their tips, and the one that completes is followed past the failure.
    await view.evaluate(() => { window.requests = []; window.answers = { vision_caption: 'refused', 'download-vision': 'silent' }; });
    await strip.getByRole('button', { name: 'Update', exact: true }).click();
    await strip.locator('.bz-license__check-text', { hasText: 'could not start' }).waitFor();
    assert.deepEqual(await lines(), ['The download could not start; try again', 'The download stopped; try again'], 'a refused start and a failed download, each said');
    assert.equal(await tipOf('could not start'), 'The model hub refused the request', 'the server\'s words are in the tip only');
    assert.equal(await tipOf('stopped'), 'The download failed and gave no reason', 'a failure without words is said in the app\'s sentence');
    assert.ok((await followed()).filter(id => id === 'download-ocr').length >= 3, 'a download that started is followed to its end past another\'s failure');
    assert.equal(await strip.locator('.bz-license__check.is-danger, .bz-license__check-line.is-danger').count() > 0, true);
  } finally {
    await browser.close();
  }
});

// A status read that fails once is not a stopped download (review 35): each download is read again, its line says so
// in its tip, and only the third failure in a row calls it stopped. Each download keeps its own count, so one the
// server stopped answering for does not end another's follow.
test('a download whose status cannot be read is read again, says so in its tip, and stops only after three failures in a row', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser, async servedDeps => {
      window.requests = [];
      window.answers = {};
      const polls = {};
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      window.fetch = async (input, options = {}) => {
        const path = new URL(String(input)).pathname;
        const body = options.body ? JSON.parse(options.body) : null;
        window.requests.push({ path, body });
        if (path === '/pipelines/plan') return json({ ok: true, plan: { repos_to_fetch: ['test/repo'], single_files: [] } });
        if (path === '/pipelines/verify') return json({ pipeline: body.pipeline, status: 'running', files: [], bytes_done: 0, bytes_total: 100 }, 202);
        if (path.startsWith('/pipelines/verify/')) return json({ status: 'done', files: [{ name: 'a', status: 'other_revision' }], bytes_done: 100, bytes_total: 100 });
        if (path === '/pipelines/prefetch') return json({ ok: true, pipeline_id: `download-${body.pipeline}` }, 202);
        if (path.startsWith('/downloads/status/')) {
          const id = decodeURIComponent(path.split('/').pop());
          polls[id] = (polls[id] || 0) + 1;
          // OCR's server never answers; Vision's fails twice and recovers; the caption's answers throughout.
          if (id === 'download-ocr') throw new TypeError('Failed to fetch');
          if (id === 'download-vision' && polls[id] <= 2) throw new TypeError('Failed to fetch');
          const done = polls[id] >= (id === 'download-vision' ? 4 : 3);
          return json(done ? { status: 'completed', total_progress: 100 } : { status: 'downloading', total_progress: 50 });
        }
        return json({}, 404);
      };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: ModelLicenses } = await import('/src/components/ModelLicenses.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp(ModelLicenses).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
    });
    const row = view.locator('.bz-license__row').filter({ hasText: 'Qwen 3.5 0.8B Vision' }).filter({ has: view.getByRole('button', { name: 'Check files', exact: true }) }).first();
    await row.getByRole('button', { name: 'Check files', exact: true }).click();
    const strip = view.locator('.bz-license__check').first();
    const text = strip.locator('.bz-license__check-text');
    const tip = locator => locator.evaluate(element => (element.getAttribute('aria-describedby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim());
    const followed = async id => (await view.evaluate(() => window.requests)).filter(request => request.path === `/downloads/status/${id}`).length;
    await text.filter({ hasText: 'Files usable; an update is available' }).waitFor();

    await strip.getByRole('button', { name: 'Update', exact: true }).click();
    // A failed read: the download is still downloading, and its tip says the status is read again.
    await view.waitForFunction(() => [...document.querySelectorAll('.bz-license__check-text')].some(element =>
      (element.getAttribute('aria-describedby') || '').split(/\s+/).some(id => document.getElementById(id)?.textContent.includes('retrying'))));
    assert.match(await text.first().textContent(), /Downloading/);
    assert.equal(await tip(text.first()), 'The download’s status could not be read; retrying');
    assert.equal(await text.first().getAttribute('tabindex'), '0', 'the tip is reached by keyboard');
    // OCR's third failure stops it, with why in its tip; Vision's two did not: it was followed to its end.
    await text.filter({ hasText: 'The download stopped; try again' }).waitFor({ timeout: 20000 });
    assert.deepEqual(await text.allTextContents(), ['The download stopped; try again']);
    assert.equal(await tip(text.first()), 'The download’s status could not be read three times in a row');
    assert.equal(await followed('download-ocr'), 3, 'read three times, then stopped');
    assert.equal(await followed('download-vision'), 4, 'two failures, then followed to its end');
    assert.equal(await followed('download-vision_caption'), 3);
  } finally {
    await browser.close();
  }
});
