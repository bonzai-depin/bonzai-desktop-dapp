import test from 'node:test';
import assert from 'node:assert/strict';
import { PAINT_PIPELINE, PAINT_WAIT, fetchPaintingModel, missingFromPlan, paintScene, paintingAsk, paintingModelStatus, requestPainting } from '../src/services/sceneAssets.service.js';
import { notePace } from '../src/components/gen3d/generatedAssets.js';

const serverUrl = 'http://media.test';
// The media service as the workspace sees it: answers by method and path, and keeps what it was asked.
function service(answers) {
  const asked = [];
  const answer = (method, url, body) => {
    const path = url.replace(serverUrl, '');
    asked.push({ method, path, body });
    const found = answers[`${method} ${path}`];
    if (found === undefined) throw new Error('connect ECONNREFUSED');
    return Promise.resolve(typeof found === 'function' ? found(body) : found);
  };
  return { asked, post: (url, body) => answer('POST', url, body), get: url => answer('GET', url) };
}

// What /pipelines/plan answers for the turbo image model when only its adapter has been fetched: the repository and the GGUF are still to come.
const NOTHING_HERE = { ok: false, repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: false, missing: ['vae/diffusion_pytorch_model.safetensors', 'text_encoder/model.safetensors'] }],
  required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', path: '/models/qwen-image-2.1-turbo-q4_k_m.gguf', exists: false, ok: false }, { name: 'qwen-image-2.1-lora.safetensors', path: '/models/qwen-image-2.1-lora.safetensors', exists: true, ok: true }] };

test('painting names everything the turbo image model still needs, the GGUF among it', () => {
  assert.deepEqual(missingFromPlan(NOTHING_HERE), [{ name: 'Qwen/Qwen-Image-2.1-Turbo', category: 'image' }, { name: 'qwen-image-2.1-turbo-q4_k_m.gguf', category: 'image' }]);
  // A file that is there but cut short is not there.
  assert.deepEqual(missingFromPlan({ ok: false, repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: true, missing: [] }], required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', exists: true, ok: false, reason: 'size_mismatch:10!=20' }] }),
    [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', category: 'image' }]);
  assert.deepEqual(missingFromPlan({ ok: true, repos: [{ repo: 'a/b', ok: true, missing: 0 }], required_files: [{ path: 'x.gguf', ok: true }] }), []);
  // Not ready and nothing named is still not ready: the requirement is shown, not dropped.
  assert.deepEqual(missingFromPlan({ ok: false }), [{ name: '', category: 'image' }]);
  assert.deepEqual(missingFromPlan({ ok: true }), []);
});

test('the model is a requirement only when the media service says it is missing', async () => {
  const http = service({ 'POST /pipelines/plan': { status: 200, data: NOTHING_HERE } });
  const status = await paintingModelStatus({ serverUrl, http });
  assert.equal(status.known, true);
  assert.equal(status.ready, false);
  assert.equal(status.missing.length, 2);
  assert.deepEqual(http.asked[0].body, { pipeline: PAINT_PIPELINE, deep_validate: true }, 'asked of the files themselves, not of a list of names');
  assert.equal(PAINT_PIPELINE, 'image_turbo');

  const here = await paintingModelStatus({ serverUrl, http: service({ 'POST /pipelines/plan': { status: 200, data: { ok: true, repos: [], required_files: [] } } }) });
  assert.deepEqual(here, { known: true, ready: true, missing: [] });
  // A service that is starting, signed out or not running says nothing about the model: 3D generation is not held up by it.
  for (const answers of [{}, { 'POST /pipelines/plan': { status: 503, data: {} } }, { 'POST /pipelines/plan': { status: 403, data: { error: 'auth' } } }]) {
    assert.deepEqual(await paintingModelStatus({ serverUrl, http: service(answers) }), { known: false, ready: true, missing: [] });
  }
});

test('fetching the model is one request the user made, followed file by file until the service is done', async () => {
  let polls = 0;
  const http = service({
    'POST /pipelines/prefetch': { status: 202, data: { pipelines_started: ['dl-1'] } },
    'GET /downloads/status/dl-1': () => {
      polls++;
      return { status: 200, data: { status: polls < 3 ? 'downloading' : 'completed', total_progress: polls < 3 ? polls * 30 : 100,
        tasks: { a: { task_id: 'a', filename: 'diffusion_pytorch_model.safetensors', status: 'downloading', progress: polls * 30 }, b: { task_id: 'b', filename: 'qwen-image-2.1-turbo-q4_k_m.gguf', status: 'queued', progress: 0 } } } };
    },
  });
  const seen = [];
  const done = await fetchPaintingModel({ serverUrl, http, wait: async () => {}, onProgress: update => seen.push(update) });
  assert.deepEqual(done, { ok: true, cancelled: false });
  assert.deepEqual(http.asked[0], { method: 'POST', path: '/pipelines/prefetch', body: { pipeline: 'image_turbo', deep_validate: true } });
  assert.equal(http.asked.filter(call => call.path === '/pipelines/prefetch').length, 1);
  assert.deepEqual(seen.map(update => update.progress), [30, 60, 100]);
  assert.deepEqual(seen[0].tasks.map(task => [task.filename, task.category]), [['diffusion_pytorch_model.safetensors', 'image'], ['qwen-image-2.1-turbo-q4_k_m.gguf', 'image']], 'each file shows in the download list as an image model');
});

test('a download the user stops is cancelled at the service, and one that fails is not reported as done', async () => {
  let stop = false;
  const http = service({
    'POST /pipelines/prefetch': { status: 202, data: { pipeline_id: 'dl-2' } },
    'GET /downloads/status/dl-2': () => { stop = true; return { status: 200, data: { status: 'downloading', total_progress: 10, tasks: {} } }; },
    'POST /downloads/cancel/dl-2': { status: 200, data: {} },
  });
  assert.deepEqual(await fetchPaintingModel({ serverUrl, http, wait: async () => {}, cancelled: () => stop }), { ok: false, cancelled: true });
  assert.ok(http.asked.some(call => call.method === 'POST' && call.path === '/downloads/cancel/dl-2'));

  const failing = service({ 'POST /pipelines/prefetch': { status: 202, data: { pipeline_id: 'dl-3' } }, 'GET /downloads/status/dl-3': { status: 200, data: { status: 'failed', total_progress: 40, tasks: {} } } });
  assert.deepEqual(await fetchPaintingModel({ serverUrl, http: failing, wait: async () => {} }), { ok: false, cancelled: false });
  // Already on the device: nothing to wait for.
  assert.deepEqual(await fetchPaintingModel({ serverUrl, http: service({ 'POST /pipelines/prefetch': { status: 200, data: { ok: true } } }), wait: async () => {} }), { ok: true, cancelled: false });
  await assert.rejects(fetchPaintingModel({ serverUrl, http: service({ 'POST /pipelines/prefetch': { status: 403, data: { error: 'Sign in first' } } }), wait: async () => {} }), error => error.code === 'auth' && /Sign in first/.test(error.message));
  await assert.rejects(fetchPaintingModel({ serverUrl, http: service({ 'POST /pipelines/prefetch': { status: 202, data: {} } }), wait: async () => {} }), /started no download/);
});

test('skipping a painting drops the request and frees the image model on this device', async () => {
  // Without this the model paints on for minutes for nobody, and answers "busy" to whatever is asked next.
  globalThis.window ??= {};
  const calls = [], control = new AbortController();
  const http = { post: (url, body, options = {}) => {
    calls.push(url.replace('http://media', ''));
    if (url.endsWith('/image/cancel')) return Promise.resolve({ status: 200, data: { cancelling: true } });
    return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' }))));
  } };
  const asked = requestPainting({ prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, { serverUrl: 'http://media', signal: control.signal, http });
  await new Promise(resolve => setTimeout(resolve, 10));
  control.abort();
  await assert.rejects(asked);
  assert.deepEqual(calls, ['/image/turbo', '/image/cancel']);

  // A painting that is never skipped asks for nothing to be cancelled.
  calls.length = 0;
  const image = await requestPainting({ prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, { serverUrl: 'http://media', signal: new AbortController().signal,
    http: { post: async url => { calls.push(url.replace('http://media', '')); return { status: 201, data: { image: 'AAAA', mime_type: 'image/webp' } }; } } });
  assert.equal(image.type, 'image/webp');
  assert.deepEqual(calls, ['/image/turbo']);
});

// What a device remembers of its own paintings, as the workspace keeps it between sessions.
const remembered = () => { let kept = []; return { read: () => kept, note: (pixels, seconds) => { kept = notePace(kept, pixels, seconds); } }; };

test('a surface is asked at the size this device can paint, and each painting teaches it the next size', async () => {
  // "timeout of 600000ms exceeded": a 2048 px surface was asked of a Mac that needs most of an hour for one.
  globalThis.window ??= {};
  const job = { prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, asked = [];
  const device = seconds => ({ post: async (url, body) => { asked.push([body.width, body.height, body.auto_download]); return { status: 201, data: { image: 'AAAA', mime_type: 'image/webp', load_seconds: seconds * .1, inference_seconds: seconds * .9 } }; } });

  // One that carries the model from disk: 512 px first, and 512 px again once that took nearly five minutes.
  const slow = remembered();
  assert.deepEqual(paintingAsk(job, slow), { width: 512, height: 512, seconds: null });
  await requestPainting(job, { serverUrl: 'http://media', http: device(280), pace: slow });
  await requestPainting(job, { serverUrl: 'http://media', http: device(280), pace: slow });
  assert.deepEqual(asked, [[512, 512, false], [512, 512, false]]);
  assert.deepEqual(paintingAsk(job, slow), { width: 512, height: 512, seconds: 280 });

  // One with room for the model: the first painting shows it, and the next is the whole surface.
  asked.length = 0;
  const quick = remembered();
  await requestPainting(job, { serverUrl: 'http://media', http: device(8), pace: quick });
  await requestPainting(job, { serverUrl: 'http://media', http: device(60), pace: quick });
  assert.deepEqual(asked.map(([width]) => width), [512, 2048]);
});

test('a painting that never comes is stopped on the device and said in words', async () => {
  // Left alone, the model paints on for nobody and answers "busy" to every image asked after it.
  globalThis.window ??= {};
  const calls = [];
  const http = { post: async (url, body, options = {}) => {
    calls.push([url.replace('http://media', ''), options.timeout]);
    if (url.endsWith('/image/cancel')) return { status: 200, data: { cancelling: true } };
    throw Object.assign(new Error(`timeout of ${options.timeout}ms exceeded`), { code: 'ECONNABORTED' });
  } };
  const error = await requestPainting({ prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, { serverUrl: 'http://media', http, pace: remembered() }).then(() => null, error => error);
  assert.deepEqual(calls, [['/image/turbo', PAINT_WAIT], ['/image/cancel', 5000]]);
  assert.equal(error.code, 'slow');
  assert.match(error.message, /did not finish a 512 by 512 painting in 30 minutes, and was stopped/);
  assert.doesNotMatch(error.message, /ms exceeded/);
});

test('more time for one painting is a larger painting, and the wait grows with it', async () => {
  // Time is size on a device that carries the model from disk: the person chooses how long, the device says how large.
  globalThis.window ??= {};
  const job = { prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, slow = remembered(), asked = [];
  slow.note(512 * 512, 280);
  const http = { post: async (url, body, options) => { asked.push([body.width, options.timeout]); return { status: 201, data: { image: 'AAAA' } }; } };
  for (const budget of [300, 900, 3600]) await requestPainting(job, { serverUrl: 'http://media', http, pace: slow, budget });
  assert.deepEqual(asked, [[512, PAINT_WAIT], [1024, PAINT_WAIT], [2048, 7200000]]);
  assert.deepEqual([300, 900, 3600].map(budget => paintingAsk(job, slow, budget).width), [512, 1024, 2048]);
});

test('a painting kept from when less time was given is painted again larger, and worn as it is when that does not come', async () => {
  // Otherwise the choice changes nothing the person can see: the ground of the next scene is the one already kept.
  globalThis.window ??= {};
  const job = { key: 'ground', kind: 'surface', description: 'meadow grass', prompt: 'meadow grass', width: 2048, height: 2048, seed: 1 }, slow = remembered();
  slow.note(512 * 512, 280);
  const small = new Blob(['small']), large = new Blob(['large']);
  const fixture = () => { const kept = new Map([['ground', small]]), laid = [], asked = []; return { kept, laid, asked, store: { get: async key => kept.get(key) ?? null, put: async (key, blob) => { kept.set(key, blob); } }, viewer: { applyPainting: key => laid.push(key) } }; };
  const real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async blob => ({ blob, close() {} });
  try {
    const shared = { serverUrl: 'http://media', jobs: [job], pace: slow, accept: async () => true, measure: async blob => (blob === small ? 512 * 512 : 1024 * 1024) };
    // Five minutes: what is kept is what this device would paint. Nothing is asked.
    let scene = fixture();
    let outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, budget: 300, request: async () => { scene.asked.push('asked'); return large; } });
    assert.deepEqual([outcome.reused, outcome.painted, scene.asked], [['ground'], [], []]);
    // A quarter of an hour: it is painted again, and the larger one is kept in its place.
    scene = fixture();
    outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, budget: 900, request: async (asked, { budget }) => { scene.asked.push(budget); return large; } });
    assert.deepEqual([outcome.painted, scene.asked, scene.kept.get('ground') === large, scene.laid], [['ground'], [900], true, ['ground']]);
    // The larger one does not come: the scene wears the one it had, which stays kept, and nothing is reported missing.
    scene = fixture();
    outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, budget: 900, request: async () => { throw Object.assign(new Error('did not finish'), { code: 'slow' }); } });
    assert.deepEqual([outcome.painted, outcome.reused, outcome.skipped, scene.kept.get('ground') === small, scene.laid], [[], ['ground'], [], true, ['ground']]);
    // A saved scene being opened asks the image model for nothing, however much time is given.
    scene = fixture();
    outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, budget: 3600, reuseOnly: true, request: async () => { scene.asked.push('asked'); return large; } });
    assert.deepEqual([outcome.reused, scene.asked], [['ground'], []]);
  } finally { globalThis.createImageBitmap = real; }
});
