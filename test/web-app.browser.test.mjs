// The web app, walked as a visitor would: arrive, sign in with OpenRouter, choose a model, chat.
// OpenRouter is mocked at the network: no account is used and nothing is spent.
// Run: npm run start:web, then BONZAI_WEB_URL=http://localhost:5180 node --test test/web-app.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { cleanAddress } from './helpers/local-host.mjs';
import { guardLocalServers, isLocalServer } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_WEB_URL && cleanAddress(process.env.BONZAI_WEB_URL);
const launch = async () => guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
const MODELS = { data: [{ id: 'lab/chat', name: 'Lab Chat', context_length: 32000, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: [] }] };
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const sse = text => [...text.match(/.{1,6}/gs).map(chunk => `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`), `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 5, cost: 0.0001 } })}\n\n`, 'data: [DONE]\n\n'].join('');

export async function openWeb(browser, { viewport = { width: 1280, height: 860 } } = {}) {
  const page = await browser.newPage({ viewport });
  const seen = { errors: [], local: [], chats: [], images: [], elsewhere: [] };
  page.on('pageerror', error => seen.errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), at = new URL(request.url());
    if (at.origin === new URL(url).origin || at.protocol === 'data:' || at.protocol === 'blob:') return route.continue();
    if (isLocalServer(at)) { seen.local.push(request.url()); return route.abort(); }
    if (at.hostname !== 'openrouter.ai') { seen.elsewhere.push(request.url()); return route.abort(); }
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    // The approval page: the visitor says yes, OpenRouter sends them back with a one-time code.
    if (at.pathname === '/auth') return route.fulfill({ status: 302, headers: { location: `${at.searchParams.get('callback_url')}?code=one-time&state=${at.searchParams.get('state')}` } });
    if (at.pathname.endsWith('/auth/keys')) return json({ key: 'sk-or-test' });
    if (at.pathname.endsWith('/key')) return json({ data: { limit: 10, limit_remaining: 9.5, usage: 0.5 } });
    if (at.pathname.endsWith('/chat/completions')) { seen.chats.push(JSON.parse(request.postData())); return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: sse('Hello from the model.') }); }
    if (at.pathname.endsWith('/images/models')) return json({ data: [{ id: 'lab/image', name: 'Lab Image', architecture: { input_modalities: ['text'] } }] });
    if (at.pathname.endsWith('/images')) { seen.images.push(JSON.parse(request.postData())); return json({ data: [{ b64_json: PIXEL, media_type: 'image/png' }] }); }
    if (at.pathname.endsWith('/audio/speech')) return route.fulfill({ status: 200, contentType: 'audio/mpeg', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]) });
    if (at.pathname.endsWith('/models')) return json(at.searchParams.has('output_modalities') ? { data: [{ id: 'lab/voice', name: 'Lab Voice', supported_voices: ['ada'] }] } : MODELS);
    return json({ data: [] });
  });
  await page.goto(`${url}${process.env.BONZAI_WEB_PAGE || '/web.html'}`);
  await page.waitForSelector('.bz-sidebar__item', { timeout: 60000 });
  return { page, seen };
}

/** Sign in through the mocked approval page and choose the chat model. */
export async function signIn(page, { media = false } = {}) {
  await page.locator('.chat-source[data-source="account"] button').click();
  await page.locator('.remote-signin').click();
  await page.waitForURL(address => !new URL(address).search, { timeout: 30000 });
  await page.waitForSelector('.bz-sidebar__item', { timeout: 60000 });
  await page.getByRole('button', { name: 'Choose a model' }).first().click();
  await page.locator('select[aria-label="Language model"]').selectOption('lab/chat');
  if (media) {
    await page.locator('select[aria-label="Images"]').selectOption('lab/image');
    await page.locator('select[aria-label="Speech"]').selectOption('lab/voice');
    await page.getByPlaceholder('Provider voice ID').fill('ada');
  }
  await page.locator('.remote-consent input').check();
  await page.getByRole('button', { name: 'Use OpenRouter' }).click();
  await page.getByText('Inference source saved.').waitFor();
  await page.keyboard.press('Escape');
}

test('a visitor arrives, signs in with OpenRouter, chooses a model and chats, with no local engine', { skip: !url, timeout: 180000 }, async () => {
  const browser = await launch();
  try {
    const { page, seen } = await openWeb(browser);
    // Nothing on arrival speaks of downloads or of views a browser cannot run.
    assert.equal(await page.getByText('Download Required').count(), 0);
    assert.equal(await page.locator('.bz-sidebar__item', { hasText: /^Tune$/ }).count(), 0);
    // The chat screen offers both ways, side by side: on this device, or with the OpenRouter account.
    assert.equal(await page.locator('.chat-source[data-source="device"]').getByText('Chat on this device').first().isVisible(), true);
    assert.equal(await page.locator('.chat-source[data-source="account"]').getByRole('button', { name: 'Sign in with OpenRouter' }).isVisible(), true);
    assert.match(await page.locator('.chat-source[data-source="device"]').innerText(), /WebGPU/);

    await signIn(page);
    assert.equal(await page.locator('.bz-text-chat__setup .chat-sources').count(), 0, 'a source is chosen: the choice leaves the chat screen');

    const box = page.locator('textarea').first();
    await box.fill('Say hello');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('Hello from the model.').first().waitFor({ timeout: 30000 });
    assert.equal(seen.chats.length, 1);
    assert.equal(seen.chats[0].model, 'lab/chat');
    assert.equal(seen.chats[0].messages.at(-1).content.includes('Say hello'), true);

    assert.deepEqual(seen.local, [], 'a browser never looks for the desktop\'s local servers');
    assert.deepEqual(seen.errors, []);
  } finally { await browser.close(); }
});

test('an image is made by the chosen OpenRouter model, and a generated sound still plays after a reload', { skip: !url, timeout: 180000 }, async () => {
  const browser = await launch();
  try {
    const { page, seen } = await openWeb(browser);
    await signIn(page, { media: true });

    await page.locator('.bz-sidebar__item', { hasText: 'Image' }).first().click();
    assert.equal(await page.locator('.bz-download-requirement').count(), 0, 'a chosen model leaves nothing to ask for');
    await page.getByPlaceholder(/Describe your image/).fill('a bonsai under snow');
    await page.getByRole('button', { name: 'Generate', exact: true }).last().click();
    await page.locator('img[src^="data:image/png"], img[src^="blob:"]').first().waitFor({ timeout: 30000 });
    assert.equal(seen.images[0].model, 'lab/image');
    assert.match(seen.images[0].prompt, /bonsai under snow/);

    // Speech is saved in this browser: the address it is given answers now, and after a reload.
    const speech = await page.evaluate(() => window.electronAPI.inferenceRequest('audio_turbo', { text: 'Bonjour' }));
    assert.equal(speech.ok, true, speech.error);
    assert.match(speech.result.audio_url, /^\/web-media\/[\w-]+\.mp3$/);
    const played = address => page.evaluate(async a => { const r = await fetch(a); return { status: r.status, type: r.headers.get('content-type'), bytes: (await r.arrayBuffer()).byteLength }; }, address);
    assert.deepEqual(await played(speech.result.audio_url), { status: 200, type: 'audio/mpeg', bytes: 8 });
    await page.reload();
    await page.waitForSelector('.bz-sidebar__item', { timeout: 60000 });
    assert.deepEqual(await played(speech.result.audio_url), { status: 200, type: 'audio/mpeg', bytes: 8 });
    // The key was not kept: the reload signed the visitor out, and nothing was sent since.
    assert.equal((await page.evaluate(() => window.electronAPI.openRouter.status())).connected, false);

    assert.deepEqual(seen.local, []);
    assert.deepEqual(seen.errors, []);
  } finally { await browser.close(); }
});

test('a workflow team is created on the web, lives in this browser across a reload, and leaves as a file the desktop imports', { skip: !url && 'set BONZAI_WEB_URL to a running npm run start:web', timeout: 240000 }, async () => {
  const browser = await launch();
  try {
    const { page, seen } = await openWeb(browser);
    await signIn(page);
    // The team is made as on the desktop: template, name, open the workspace.
    await page.locator('.bz-sidebar__item', { hasText: 'Smart Workflows' }).click();
    await page.getByRole('button', { name: 'Use this template' }).first().click();
    await page.getByPlaceholder('Business name').fill('Web Walk HVAC');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Open workspace' }).click();
    await page.getByRole('heading', { name: 'Today' }).waitFor({ timeout: 60000 });
    const teams = () => page.evaluate(async () => (await window.electronAPI.db.companies.list()).map(team => ({ id: team.id, name: team.name })));
    const [team] = await teams();
    assert.match(team.name, /^Web Walk HVAC/);
    // The team's own request is never sent to the account the visitor signed in with.
    const held = await page.evaluate(id => window.electronAPI.zhcChatStream({ streamId: 't', prompt: 'client ledger', team: id, origin: 'company' }).then(() => 'answered', error => error.code), team.id);
    assert.equal(held, 'device_only');
    assert.equal(seen.chats.length, 0, 'nothing of the team reached OpenRouter');
    // Its records are in this browser: they are there after a reload.
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForSelector('.bz-sidebar__item', { timeout: 60000 });
    assert.deepEqual(await teams(), [team]);
    // "Export team" gives the file BonzAI Desktop imports: the same code reads it back here.
    const copy = await page.evaluate(async id => {
      const api = window.electronAPI.db, bundle = await api.companyPortability.export(id, { includePayloads: true });
      const imported = await api.companyPortability.import(JSON.parse(JSON.stringify(bundle)), {});
      return { warnings: bundle.warnings, tables: Object.keys(bundle.tables).length, name: imported.name, fresh: imported.id !== id };
    }, team.id);
    assert.deepEqual([copy.warnings, copy.fresh], [[], true]);
    assert.match(copy.name, /^Web Walk HVAC/);
    assert.ok(copy.tables > 5);
    assert.deepEqual(seen.errors, []);
    assert.deepEqual(seen.local, []);
  } finally { await browser.close(); }
});
