import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { guardLocalServers, isLocalServer, takeRefused } from './helpers/local-servers.mjs';

// A browser test that mounts the app or Roleplay makes the app's calls to its own servers on this machine, where the
// owner may be running BonzAI (test/helpers/local-servers.mjs). None of these tests needs the dev server: their pages
// are served by the tests themselves.

test('the app\'s own servers are its two ports on each name this machine answers to, and nothing else', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) for (const port of [65000, 3002])
    assert.equal(isLocalServer(`http://${host}:${port}/health`), true, `${host}:${port}`);
  assert.equal(isLocalServer('ws://localhost:65000/socket.io/'), true, 'its sockets too');
  for (const address of ['http://localhost:5173/src/App.vue', 'http://127.0.0.1:65001/', 'http://example.com:65000/', 'http://localhost.example:3002/', 'file://localhost:65000/x', 'not an address'])
    assert.equal(isLocalServer(address), false, address);
});

test('a call the test answers is answered, wherever it routes it; one it leaves alone is refused, by name', { timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage();
    // A catch-all that lets on what it does not fulfil, as many tests have, then the test's own answers.
    await page.route('**/*', (route) => route.continue());
    await page.route('**/favicon.ico', (route) => route.fulfill({ status: 404, body: '' }));
    await page.route('http://127.0.0.1:65000/', (route) => route.fulfill({ contentType: 'text/html', body: '<p>served by the test</p>' }));
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: true } }));
    await page.goto('http://127.0.0.1:65000/');
    const answers = await page.evaluate(async () => {
      const read = (address, init) => fetch(address, init).then((response) => response.json()).then((body) => body.ok, () => 'refused');
      return {
        plan: await read('/pipelines/plan', { method: 'POST', body: '{}' }),
        health: await read('/health'),
        models: await read('http://localhost:3002/v1/models'),
      };
    });
    assert.deepEqual(answers, { plan: true, health: 'refused', models: 'refused' });

    // Sockets, which page.route never sees: socket.io opens one to the media server.
    await page.routeWebSocket('ws://127.0.0.1:3002/live', (socket) => socket.onMessage((message) => socket.send(`echo ${message}`)));
    const sockets = await page.evaluate(async () => {
      const talk = (address) => new Promise((resolve) => {
        const socket = new WebSocket(address);
        socket.onopen = () => socket.send('hello');
        socket.onmessage = (event) => { resolve(event.data); socket.close(); };
        socket.onclose = () => resolve('closed');
      });
      return { answered: await talk('ws://127.0.0.1:3002/live'), unanswered: await talk('ws://localhost:65000/training/?EIO=4&transport=websocket') };
    });
    assert.deepEqual(sockets, { answered: 'echo hello', unanswered: 'closed' });

    // A context of its own, answered on the context, with a page that has no handler.
    const context = await browser.newContext();
    await context.route('**/favicon.ico', (route) => route.fulfill({ status: 404, body: '' }));
    await context.route('http://localhost:3002/', (route) => route.fulfill({ contentType: 'text/html', body: '<p>served by the test</p>' }));
    const other = await context.newPage();
    await other.goto('http://localhost:3002/');
    assert.equal(await other.evaluate(() => fetch('http://[::1]:65000/downloads/status').then(() => 'answered', () => 'refused')), 'refused');

    assert.deepEqual(takeRefused().sort(), ['GET http://127.0.0.1:65000/health', 'GET http://[::1]:65000/downloads/status', 'GET http://localhost:3002/v1/models', 'WS ws://localhost:65000/training/']);
  } finally {
    await browser.close();
  }
});

test('the calls a test names as stopped are refused as BonzAI closed refuses them, and count against nothing', { timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), { stopped: ['/socket.io/', '/training/*'] });
  try {
    const page = await browser.newPage();
    // Through a catch-all that lets on what it does not fulfil, and a socket handler that connects every socket, too.
    await page.route('**/*', (route) => route.continue());
    await page.routeWebSocket(/.*/, (socket) => { try { socket.connectToServer(); } catch {} });
    await page.route('**/favicon.ico', (route) => route.fulfill({ status: 404, body: '' }));
    await page.route('http://localhost:65000/', (route) => route.fulfill({ contentType: 'text/html', body: '<p>served by the test</p>' }));
    await page.goto('http://localhost:65000/');
    const calls = await page.evaluate(async () => {
      const call = (address) => fetch(address).then(() => 'answered', () => 'refused');
      const socket = (address) => new Promise((resolve) => { const ws = new WebSocket(address); ws.onclose = () => resolve('closed'); });
      return {
        polling: await call('/socket.io/?EIO=4&transport=polling'),
        socket: await socket('ws://localhost:65000/socket.io/?EIO=4&transport=websocket'),
        connected: await socket('ws://localhost:65000/training/live'),
        info: await call('/training/info'),
        other: await call('/downloads/list'),
      };
    });
    assert.deepEqual(calls, { polling: 'refused', socket: 'closed', connected: 'closed', info: 'refused', other: 'refused' });
    assert.deepEqual(takeRefused(), ['GET http://localhost:65000/downloads/list'], 'only the call it did not name');
  } finally {
    await browser.close();
  }
});

test('a test whose page calls the media server unanswered fails naming the call, though the page caught the error', { timeout: 90000 }, () => {
  const env = { ...process.env };
  delete env.BONZAI_UI_URL;
  delete env.NODE_TEST_CONTEXT;
  const fixture = fileURLToPath(new URL('./fixtures/local-servers-unanswered.mjs', import.meta.url));
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=spec', fixture], { env, encoding: 'utf8', timeout: 80000 });
  const said = `${run.stdout}\n${run.stderr}`;
  assert.equal(run.status, 1, said);
  assert.match(said, /nothing in it answered: POST http:\/\/localhost:65000\/pipelines\/plan\./, said);
});
