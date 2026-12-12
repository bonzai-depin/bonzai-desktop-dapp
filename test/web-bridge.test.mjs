// BonzAI on the web runs the desktop renderer on a browser bridge. These tests hold the reasons it exists:
// no desktop member may be missing or silently fake on the web, the user's OpenRouter key stays in the tab
// unless they chose otherwise, and a team's records never leave for a provider just because the page is online.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bridgeShape } from '../scripts/bridge-shape.mjs';
import { classify, REASONS } from '../src/web/channels.js';
import { createWebBridge, WEB_EXTRAS } from '../src/web/bridge.js';
import { createOpenRouterAuth } from '../src/web/openrouterAuth.js';
import { createWebStore, memoryAdapter, SECRET_KEY } from '../src/web/store.js';
import { createMediaStore } from '../src/web/mediaStore.js';

const shape = await bridgeShape();
const at = (object, path) => path.replace(/=$/, '').split('.').reduce((node, part) => node?.[part], object);
const session = () => { const map = new Map(); return { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) }; };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const MODELS = { data: [{ id: 'lab/chat', name: 'Chat', context_length: 8000, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: {}, supported_parameters: [] }] };
const sse = chunks => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const chunk of chunks) c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`)); c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, cost: 0.001 } })}\n\ndata: [DONE]\n\n`)); c.close(); } }));

/** A page with a mocked OpenRouter: every request is recorded, none leaves the test. */
async function page({ limit = 10, saved = [], search = '', browserModel = null } = {}) {
  const adapter = memoryAdapter(saved);
  const store = await createWebStore(adapter);
  const calls = [], tab = session(), went = [];
  const location = { origin: 'https://bonzai.sh', pathname: '/', search };
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/keys')) return json({ key: 'sk-or-test' });
    if (String(url).endsWith('/key')) return json({ data: { limit, limit_remaining: limit, usage: 0 } });
    if (String(url).endsWith('/models')) return json(MODELS);
    if (String(url).endsWith('/chat/completions')) return sse(['Hel', 'lo']);
    return json({}, 404);
  };
  const bridge = createWebBridge({ shape, store, version: '9.9.9', fetchImpl, session: tab, location, history: { replaceState: (_s, _t, path) => { location.search = ''; location.pathname = path; } }, navigate: url => went.push(url), open: () => {}, clipboard: { writeText: async () => {} }, saveMedia: async () => ({ path: '/web-media/test.mp3', url: '/web-media/test.mp3' }), browserModel });
  return { bridge, store, adapter, calls, tab, went, location };
}
async function signedIn(options) {
  const p = await page(options);
  await p.bridge.openRouter.connect('sk-or-test');
  await p.bridge.openRouter.configure({ source: 'openrouter', model: 'lab/chat', maxTokens: 512, consent: true });
  return p;
}

test('every member of the desktop bridge is decided for the web, and exists there', async () => {
  const undecided = shape.filter(path => classify(path).kind === 'unclassified');
  assert.deepEqual(undecided, [], `decide these in src/web/channels.js: ${undecided.join(', ')}`);
  for (const path of shape) { const { kind, reason } = classify(path); if (kind === 'desktop') assert.ok(REASONS[reason], `${path} names no reason`); }
  const { bridge } = await page();
  for (const path of [...shape, ...WEB_EXTRAS]) {
    if (classify(path).kind === 'absent') assert.equal(at(bridge, path), undefined, `${path} must be missing so its service keeps records in the store`);
    else assert.notEqual(at(bridge, path), undefined, `${path} is missing on the web`);
  }
  assert.equal(bridge.platform, 'web');
  assert.equal(await bridge.getAppVersion(), '9.9.9');
});

test('what needs the desktop says so instead of pretending', async () => {
  const { bridge } = await page();
  await assert.rejects(bridge.downloadModel('u', 'f'), error => error.code === 'desktop_only' && error.reason === 'models' && /BonzAI Desktop/.test(error.message));
  await assert.rejects(bridge.db.gmao.actions('c'), error => error.code === 'desktop_only' && error.reason === 'company', 'without the in-tab database the records are the desktop\'s');
  assert.equal(bridge.companyRuntime, undefined, 'the team engine runs in the page, not in a hidden window');
  assert.equal(bridge.publicStorage, undefined, 'a mint is stored with the visitor\'s own storage key, held in this tab');
  await assert.rejects(bridge.walletCredentials.getOWS('c'), error => error.code === 'desktop_only' && error.reason === 'wallet', 'agent wallet keys stay in the desktop keychain');
  assert.equal(bridge.db.generations, undefined, 'history falls back to the browser store');
  assert.equal(typeof bridge.onDownloadProgress(() => {}), 'function');
  assert.equal(typeof bridge.robinhood.onState(() => {}), 'function');
  assert.deepEqual(await bridge.getActiveDownloads(), []);
  assert.equal(await bridge.checkModel('any.gguf'), false);
});

test('a clicked action that needs the desktop offers BonzAI Desktop; a background check or a query does not', async () => {
  const { bridge } = await page();
  const offered = [];
  const dispatch = globalThis.dispatchEvent;
  globalThis.dispatchEvent = event => { if (event.type === 'bonzai:desktop-only') offered.push(event.detail); return true; };
  const activation = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userActivation: { isActive: false } } });
    await assert.rejects(bridge.downloadModel('u', 'f'));
    assert.deepEqual(offered, [], 'a refused call no one clicked for stays quiet');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userActivation: { isActive: true } } });
    await assert.rejects(bridge.localExecutionStatus());
    assert.deepEqual(offered, [], 'a status a view reads when it opens is not the visitor asking for the desktop');
    await assert.rejects(bridge.walletCredentials.setOWS('c', {}));
    assert.deepEqual(offered, [{ reason: 'wallet', path: 'walletCredentials.setOWS' }]);
  } finally {
    globalThis.dispatchEvent = dispatch;
    if (activation) Object.defineProperty(globalThis, 'navigator', activation); else delete globalThis.navigator;
  }
});

test('sign-in sends a challenge, never the verifier, and only the tab that began it can finish', async () => {
  const tab = session();
  const auth = createOpenRouterAuth({ session: tab, fetchImpl: async () => json({ key: 'sk-or-test' }) });
  const url = new URL(await auth.begin({ callbackUrl: 'https://bonzai.sh/' }));
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('callback_url'), 'https://bonzai.sh/');
  assert.equal(url.searchParams.get('limit'), '10');
  const verifier = tab.getItem('bonzai.openrouter.verifier');
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
  assert.equal(url.searchParams.get('code_challenge'), digest);
  assert.ok(!url.href.includes(verifier));
  await assert.rejects(auth.finish({ code: 'c', state: 'forged' }), /could not be verified/);
  assert.equal(auth.pending(), false, 'a verifier is spent by one attempt');
  await assert.rejects(createOpenRouterAuth({ session: session(), fetchImpl: async () => json({ key: 'k' }) }).finish({ code: 'c', state: 's' }), /not started in this tab/);
});

test('coming back from OpenRouter connects the account and cleans the address', async () => {
  const p = await page();
  await p.bridge.openRouter.signIn();
  const sent = new URL(p.went[0]);
  p.location.search = `?code=abc&state=${sent.searchParams.get('state')}`;
  assert.equal(await p.bridge.openRouter.finishSignIn(), true);
  assert.equal(p.location.search, '');
  const exchange = p.calls.find(call => call.url.endsWith('/auth/keys'));
  assert.equal(JSON.parse(exchange.options.body).code, 'abc');
  assert.equal((await p.bridge.openRouter.status()).connected, true);
});

test('a code this tab did not ask for is left alone', async () => {
  const p = await page({ search: '?code=someone-elses' });
  assert.equal(await p.bridge.openRouter.finishSignIn(), false);
  assert.equal(p.location.search, '?code=someone-elses');
  assert.equal(p.calls.length, 0);
});

test('the key stays in the tab unless the user chose to stay signed in', async () => {
  const forgetful = await page();
  await forgetful.bridge.openRouter.connect('sk-or-test');
  assert.equal(forgetful.adapter.saved.has(SECRET_KEY), false);
  assert.equal((await (await page({ saved: [...forgetful.adapter.saved] })).bridge.openRouter.status()).connected, false, 'a reload signs out');

  const remembered = await page();
  await remembered.bridge.openRouter.connect('sk-or-test', { remember: true });
  assert.equal(remembered.adapter.saved.has(SECRET_KEY), true);
  assert.equal((await (await page({ saved: [...remembered.adapter.saved] })).bridge.openRouter.status()).connected, true);
  await remembered.bridge.openRouter.disconnect();
  assert.equal(remembered.adapter.saved.has(SECRET_KEY), false, 'signing out removes it from the browser');

  await assert.rejects(remembered.bridge.store.get(SECRET_KEY), /not available/);
  await assert.rejects(remembered.bridge.store.set('openrouter.settings', {}), /not available/);
});

test('a key with no spending limit is refused, as on the desktop', async () => {
  const p = await page({ limit: null });
  await p.bridge.openRouter.signIn();
  p.location.search = `?code=abc&state=${new URL(p.went[0]).searchParams.get('state')}`;
  assert.equal(await p.bridge.openRouter.finishSignIn(), false);
  const status = await p.bridge.openRouter.status();
  assert.equal(status.connected, false);
  assert.match(status.signInError, /spending limit/);
});

test('chat streams from OpenRouter with the user\'s key and remembers the conversation', async () => {
  const p = await signedIn();
  const tokens = [];
  const stop = p.bridge.onChatToken(chunk => tokens.push(chunk));
  assert.equal(await p.bridge.chatStream('Hi'), 'Hello');
  stop();
  assert.deepEqual(tokens, ['Hel', 'lo']);
  await p.bridge.chatStream('Again');
  const last = p.calls.filter(call => call.url.endsWith('/chat/completions')).at(-1);
  assert.equal(last.options.headers.Authorization, 'Bearer sk-or-test');
  assert.deepEqual(JSON.parse(last.options.body).messages.map(m => m.content), ['Hi', 'Hello', 'Again']);
  assert.ok(p.calls.every(call => call.url.startsWith('https://openrouter.ai/')), 'nothing is sent anywhere else');
});

test('without an account nothing is sent, and the page says what to do', async () => {
  const p = await page();
  await assert.rejects(p.bridge.chatStream('Hi'), /Sign in with OpenRouter/);
  assert.equal(p.calls.length, 0);
});

test('a team\'s request never leaves for a provider from the web', async () => {
  const p = await signedIn();
  const before = p.calls.length;
  await assert.rejects(p.bridge.zhcChatStream({ streamId: 's1', prompt: 'client ledger', team: 'team-1', origin: 'company' }), error => error.code === 'device_only');
  assert.equal((await p.bridge.inferenceRequest('image_turbo', {}, { origin: 'company' })).code, 'device_only');
  assert.equal(p.calls.length, before);
});

test('media with no model chosen is a choice to make, not a local fallback', async () => {
  const p = await signedIn();
  const answer = await p.bridge.inferenceRequest('image_turbo', { prompt: 'a tree' });
  assert.equal(answer.ok, false);
  assert.match(answer.error, /Choose an OpenRouter model for image/);
  assert.deepEqual(await p.bridge.inferenceRequest('llm', {}), { useLocal: true, transport: 'openrouter' });
});

test('a generated sound is kept in this browser under an address of this site, or for the tab when it cannot be', async () => {
  const kept = new Map();
  const caches = { open: async () => ({ put: async (address, response) => kept.set(address, response) }) };
  const save = createMediaStore({ caches, origin: 'https://bonzai.sh', controlled: () => true, uuid: () => 'abc' });
  const saved = await save(new Uint8Array([1, 2, 3]), 'mp3', 'audio/mpeg');
  assert.deepEqual(saved, { path: '/web-media/abc.mp3', url: '/web-media/abc.mp3', duration: undefined });
  assert.equal(kept.get('https://bonzai.sh/web-media/abc.mp3').headers.get('Content-Type'), 'audio/mpeg');
  const tabOnly = await createMediaStore({ caches, origin: 'https://bonzai.sh', controlled: () => false, objectUrl: () => 'blob:tab' })(new Uint8Array([1]), 'mp3', 'audio/mpeg');
  assert.equal(tabOnly.url, 'blob:tab');
});

/** A stand-in for the in-browser engine: one small model, downloaded when asked. */
function deviceModel() {
  const seen = { prepared: [], asked: [], cached: false };
  return { seen,
    describe: async () => ({ supported: true, reason: '', suggested: 'small', models: [{ id: 'small', name: 'Small', size: '1 GB', memory: '2 GB', fits: true, cached: seen.cached }] }),
    prepare: async (id, onProgress) => { onProgress('Downloading Model...', 40); seen.prepared.push(id); seen.cached = true; return true; },
    generate: async ({ id, messages, onToken }) => { seen.asked.push({ id, messages }); onToken?.('On '); onToken?.('device'); return 'On device'; },
    forget: async () => { seen.cached = false; return true; } };
}

test('chat on this device answers in the browser and sends nothing, with no account', async () => {
  const device = deviceModel();
  const { bridge, calls } = await page({ browserModel: device });
  assert.equal((await bridge.browserModel.describe()).supported, true);
  await assert.rejects(bridge.browserModel.use('small'), /Download this model/, 'a model is not used before this browser holds it');
  await assert.rejects(bridge.chat('hello'), /on this device, or with your OpenRouter account/);
  await bridge.browserModel.prepare('small');
  const state = await bridge.browserModel.use('small');
  assert.deepEqual([state.active, state.connected, state.model, state.provider, state.signedIn], [true, true, 'Small', 'browser', false]);
  const tokens = []; bridge.onChatToken(chunk => tokens.push(chunk));
  await bridge.setSystemPrompt('Be brief.');
  assert.equal(await bridge.chatStream('hello'), 'On device');
  assert.deepEqual(tokens, ['On ', 'device']);
  await bridge.chat('again');
  assert.deepEqual(device.seen.asked.at(-1).messages.map(turn => turn.role), ['system', 'user', 'assistant', 'user'], 'the conversation is carried');
  assert.deepEqual(calls, [], 'nothing left the browser');
  // Pictures still need the account: nothing pretends to make one here.
  assert.match((await bridge.inferenceRequest('image_turbo', { text: 'a tree' })).error, /Sign in with OpenRouter/);
});

test('the choice between this device and the account is the user\'s, and a team\'s request is answered in this browser only', async () => {
  const device = deviceModel();
  const { bridge, calls } = await signedIn({ browserModel: device });
  await bridge.browserModel.describe(); await bridge.browserModel.prepare('small'); await bridge.browserModel.use('small');
  assert.equal(await bridge.chat('hello'), 'On device');
  assert.equal(calls.filter(call => call.url.endsWith('/chat/completions')).length, 0);
  // A team's request is answered by the model in this browser: nothing is sent.
  assert.equal(await bridge.zhcChatStream({ streamId: 's', prompt: 'x', team: 'c1', origin: 'company' }), 'On device');
  assert.deepEqual(await bridge.inferenceRequest('chat', {}, { team: 'c1' }), { useLocal: true, transport: 'browser' });
  assert.equal((await bridge.inferenceRequest('image_turbo', {}, { team: 'c1' })).code, 'device_only');
  assert.equal(calls.filter(call => /chat\/completions|images|audio/.test(call.url)).length, 0);
  const back = await bridge.browserModel.use(null);
  assert.deepEqual([back.provider, back.model, back.browser.active], ['openrouter', 'lab/chat', false]);
  assert.equal(await bridge.chatStream('hello'), 'Hello');
  assert.equal(calls.filter(call => call.url.endsWith('/chat/completions')).length, 1);
  // With the account as the source, a team's request goes nowhere.
  await assert.rejects(bridge.zhcChatStream({ streamId: 's2', prompt: 'x', team: 'c1', origin: 'company' }), error => error.code === 'device_only');
  assert.equal(calls.filter(call => call.url.endsWith('/chat/completions')).length, 1);
  // Choosing OpenRouter in the settings also moves chat back to it.
  await bridge.browserModel.use('small');
  assert.equal((await bridge.openRouter.configure({ source: 'openrouter', model: 'lab/chat', maxTokens: 512, consent: true })).provider, 'openrouter');
});
