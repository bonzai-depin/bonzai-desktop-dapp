import test from 'node:test';
import assert from 'node:assert/strict';
import { notePace } from '../src/components/gen3d/generatedAssets.js';
import { planRows } from '../src/utils/downloadPresentation.js';

// The service speaks the owner's language: the catalog reads the saved one on load, and node may define localStorage
// with no storage behind it.
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} }, configurable: true, writable: true });
const { PAINT_PIPELINE, PAINT_WAIT, awaitingPaint, fetchPaintingModel, missingFromPlan, paintResolution, paintScene, paintingAsk, paintingModelStatus, paintingWait, requestPainting } = await import('../src/services/sceneAssets.service.js');

// What this device kept before a resolution could be chosen: a quarter of an hour for one painting, and the 512 px
// painting that took it 280 s. The workspace reads its settings from here, as it does in the app.
const shelf = new Map([['bonzai-3d-paint-time', '900'], ['bonzai-3d-paint-pace', JSON.stringify([{ pixels: 512 * 512, seconds: 280 }])]]);
globalThis.window = { localStorage: { getItem: name => shelf.get(name) ?? null, setItem: (name, value) => { shelf.set(name, String(value)); } } };

// What a device remembers of its own paintings, as the workspace keeps it between sessions.
const remembered = () => { let kept = []; return { read: () => kept, note: (pixels, seconds) => { kept = notePace(kept, pixels, seconds); } }; };

// First of all the tests here: it is about the first time the setting is read.
test('the painting time kept on a device becomes the resolution it was painting at, once, and then only the person changes it', async () => {
  // A quarter of an hour bought 1024 px on this device: that is what it goes on painting at, with nothing to set again.
  assert.equal(shelf.has('bonzai-3d-paint-size'), false);
  assert.equal(paintResolution.read(), 1024);
  assert.equal(shelf.get('bonzai-3d-paint-size'), '1024', 'written down the first time it is worked out');
  assert.equal(shelf.get('bonzai-3d-paint-time'), '900', 'what an earlier version of the app reads is left alone');
  // A painting asked for with nothing said of its size is asked at the resolution chosen here.
  const job = { prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, asked = [];
  const http = { post: async (url, body) => { asked.push([body.width, body.height]); return { status: 201, data: { image: 'AAAA' } }; } };
  await requestPainting(job, { serverUrl: 'http://media', http, pace: remembered() });
  // The person chooses another: it is kept, and it is what is asked from then on. A size that is not offered changes nothing.
  assert.equal(paintResolution.choose(2048), 2048);
  assert.equal(paintResolution.choose(700), 2048);
  await requestPainting(job, { serverUrl: 'http://media', http, pace: remembered() });
  assert.deepEqual(asked, [[1024, 1024], [2048, 2048]]);
  assert.deepEqual([shelf.get('bonzai-3d-paint-size'), paintResolution.read(), paintingAsk(job).width], ['2048', 2048, 2048]);
  paintResolution.choose(1024);
});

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
  // A part the plan does not size has no size: its row on the card says "Size not known", never a figure.
  assert.deepEqual(missingFromPlan(NOTHING_HERE), [{ name: 'Qwen/Qwen-Image-2.1-Turbo', category: 'image', bytes: null }, { name: 'qwen-image-2.1-turbo-q4_k_m.gguf', category: 'image', bytes: null }]);
  // Read as every Download Required card reads a plan: the pinned sizes, an older answer's 0 as unknown, and the
  // owner's damaged copy said so on its row.
  const sized = { ok: false, repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: false, missing: 2, bytes: 5e9 }, { repo: 'a/older', ok: false, missing: 1, bytes: 0 }],
    required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', ok: false, expected_size: 3e9, damaged: true }] };
  assert.deepEqual(missingFromPlan(sized), [{ name: 'Qwen/Qwen-Image-2.1-Turbo', category: 'image', bytes: 5e9 }, { name: 'a/older', category: 'image', bytes: null },
    { name: 'qwen-image-2.1-turbo-q4_k_m.gguf', category: 'image', bytes: 3e9, damaged: true }]);
  assert.deepEqual(missingFromPlan(sized).map(({ name, bytes }) => [name, bytes]), planRows(sized, 'image').map(row => [row.repo || row.name, row.bytes]));
  // A file that is there but cut short is not there.
  assert.deepEqual(missingFromPlan({ ok: false, repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: true, missing: [] }], required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', exists: true, ok: false, reason: 'size_mismatch:10!=20' }] }),
    [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', category: 'image', bytes: null }]);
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
  assert.deepEqual(here, { known: true, ready: true, missing: [], plan: { ok: true, repos: [], required_files: [] } });
  assert.equal(status.plan, NOTHING_HERE, 'the answer is kept for what the download takes');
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
  // A download that cannot fit is refused before it starts: what it takes and what is free come back, not a failure.
  const full = { ok: false, error: 'insufficient_space', download_bytes: 9e9, download_bytes_known: true, free_bytes: 2e9 };
  assert.deepEqual(await fetchPaintingModel({ serverUrl, http: service({ 'POST /pipelines/prefetch': { status: 507, data: full } }), wait: async () => {} }), { ok: false, cancelled: false, noSpace: full });
  await assert.rejects(fetchPaintingModel({ serverUrl, http: service({ 'POST /pipelines/prefetch': { status: 202, data: {} } }), wait: async () => {} }), /started no download/);
});

test('an update asked while a plain download of the model runs follows it, then replaces the other revision', async () => {
  // The service tells an update to wait when the running download has already fetched all it will: it is not lost.
  let asked = 0;
  const http = service({
    'POST /pipelines/prefetch': () => (++asked === 1
      ? { status: 409, data: { ok: false, error: 'download_running', pipeline_id: 'plain', message: 'A download is running; update after it finishes.' } }
      : { status: 202, data: { pipeline_id: 'update' } }),
    'GET /downloads/status/plain': { status: 200, data: { status: 'completed', total_progress: 100, tasks: {} } },
    'GET /downloads/status/update': { status: 200, data: { status: 'completed', total_progress: 100, tasks: {} } },
  });
  assert.deepEqual(await fetchPaintingModel({ serverUrl, http, update: true, wait: async () => {} }), { ok: true, cancelled: false });
  const order = http.asked.map(call => `${call.method} ${call.path}`);
  assert.deepEqual(order, ['POST /pipelines/prefetch', 'GET /downloads/status/plain', 'POST /pipelines/prefetch', 'GET /downloads/status/update']);
  assert.deepEqual(http.asked[2].body, { pipeline: 'image_turbo', deep_validate: true, update: true }, 'the second ask is still the update');
});

test('an update that must wait again says so in the owner\'s words, never as the service\'s code', async () => {
  // Another plain download began while the first was followed: the second answer is a 409 too.
  const running = { status: 409, data: { ok: false, error: 'download_running', pipeline_id: 'plain', message: 'A download is running; update after it finishes.' } };
  const http = service({
    'POST /pipelines/prefetch': running,
    'GET /downloads/status/plain': { status: 200, data: { status: 'completed', total_progress: 100, tasks: {} } },
  });
  await assert.rejects(fetchPaintingModel({ serverUrl, http, update: true, wait: async () => {} }),
    error => error.code === 'running' && error.message === 'A download is running; update after it finishes' && !/download_running/.test(error.message));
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

test('the resolution chosen is what the image model is asked for, on a slow device as on a quick one', async () => {
  // The size used to follow the clock: a device that took five minutes over 512 px was never asked for more, whatever
  // the person wanted, and one that had timed nothing was asked for the least. Now the choice is the size.
  const job = { prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, asked = [];
  const device = seconds => ({ post: async (url, body, options) => { asked.push([body.width, body.height, body.auto_download, options.timeout]); return { status: 201, data: { image: 'AAAA', mime_type: 'image/webp', load_seconds: seconds * .1, inference_seconds: seconds * .9 } }; } });
  const slow = remembered(), quick = remembered(), fresh = remembered();
  slow.note(512 * 512, 280); quick.note(512 * 512, 8);
  for (const resolution of [512, 1024, 2048]) for (const pace of [slow, quick, fresh]) {
    assert.equal(paintingAsk(job, resolution, pace).width, resolution);
    asked.length = 0;
    await requestPainting(job, { serverUrl: 'http://media', http: device(60), pace, resolution });
    assert.deepEqual(asked[0].slice(0, 3), [resolution, resolution, false], 'at that size, and never with a download');
  }
  // A picture is asked at the same share of its own size, in its own shape.
  assert.deepEqual([512, 1024, 2048].map(resolution => { const { width, height } = paintingAsk({ width: 1936, height: 1088 }, resolution, fresh); return [width, height]; }), [[912, 512], [976, 544], [1936, 1088]]);
  // What it costs is told from what this device took before, and each painting corrects it; it decides nothing.
  assert.deepEqual(paintingAsk(job, 512, remembered()), { width: 512, height: 512, seconds: null });
  const learning = remembered(); learning.note(512 * 512, 280);
  assert.deepEqual(paintingAsk(job, 1024, learning), { width: 1024, height: 1024, seconds: 700 });
  await requestPainting(job, { serverUrl: 'http://media', http: device(900), pace: learning, resolution: 1024 });
  assert.deepEqual(paintingAsk(job, 1024, learning), { width: 1024, height: 1024, seconds: 900 });
});

test('a large painting is waited for as long as this device needs, and one that never comes is stopped and said in words', async () => {
  // The person chose the size knowing its cost: 2048 px is not given up at half an hour on a device that needs forty
  // minutes. Left alone past its wait, the model would paint on for nobody and answer "busy" to every image after it.
  const job = { prompt: 'mossy rock', width: 2048, height: 2048, seed: 1 }, slow = remembered();
  slow.note(512 * 512, 280);
  assert.equal(paintingWait(paintingAsk(job, 512, slow)), PAINT_WAIT, 'never less than half an hour');
  assert.equal(paintingWait(paintingAsk(job, 2048, slow)), 2 * 2380 * 1000, 'twice what it should take');
  assert.equal(paintingWait(paintingAsk(job, 2048, remembered())), 4 * PAINT_WAIT, 'two hours before anything was timed');
  assert.equal(paintingWait(paintingAsk(job, 1024, remembered())), PAINT_WAIT);
  const calls = [];
  const http = { post: async (url, body, options = {}) => {
    calls.push([url.replace('http://media', ''), options.timeout]);
    if (url.endsWith('/image/cancel')) return { status: 200, data: { cancelling: true } };
    throw Object.assign(new Error(`timeout of ${options.timeout}ms exceeded`), { code: 'ECONNABORTED' });
  } };
  const error = await requestPainting(job, { serverUrl: 'http://media', http, pace: remembered(), resolution: 512 }).then(() => null, error => error);
  assert.deepEqual(calls, [['/image/turbo', PAINT_WAIT], ['/image/cancel', 5000]]);
  assert.equal(error.code, 'slow');
  assert.match(error.message, /did not finish a 512 by 512 painting in 30 minutes, and was stopped/);
  assert.doesNotMatch(error.message, /ms exceeded/);
});

// A scene with one painting kept on this device, and a viewer that says what was laid on it and at what size.
const kept = (blob) => { const held = new Map([['ground', blob]]), laid = [], asked = []; return { held, laid, asked, store: { get: async key => held.get(key) ?? null, put: async (key, image) => { held.set(key, image); } }, viewer: { applyPainting: (key, image) => laid.push([key, image.width]) } }; };
// Images as this test knows them: a blob says how wide it is, and a bitmap can be made smaller.
const pictured = side => Object.assign(new Blob([`${side}`]), { side });
const bitmaps = async (source, options) => ({ width: options?.resizeWidth ?? source.side ?? source.width, height: options?.resizeHeight ?? source.side ?? source.height, close() {} });

test('a painting kept at a lower resolution is painted again at the one chosen, and worn as it is when that does not come', async () => {
  // Otherwise the choice changes nothing the person can see: the ground of the next scene is the one already kept.
  const job = { key: 'ground', kind: 'surface', description: 'meadow grass', prompt: 'meadow grass', width: 2048, height: 2048, seed: 1 }, slow = remembered();
  slow.note(512 * 512, 280);
  const small = pictured(512), large = pictured(1024), real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = bitmaps;
  try {
    const shared = { serverUrl: 'http://media', jobs: [job], pace: slow, accept: async () => true, measure: async blob => blob.side * blob.side };
    // 512 px chosen: what is kept is what would be painted. Nothing is asked.
    let scene = kept(small);
    let outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, resolution: 512, request: async () => { scene.asked.push('asked'); return large; } });
    assert.deepEqual([outcome.reused, outcome.painted, scene.asked], [['ground'], [], []]);
    // 1024 px chosen: it is painted again at that resolution, and the larger one is kept in its place.
    scene = kept(small);
    outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, resolution: 1024, request: async (asked, { resolution }) => { scene.asked.push(resolution); return large; } });
    assert.deepEqual([outcome.painted, scene.asked, scene.held.get('ground') === large, scene.laid], [['ground'], [1024], true, [['ground', 1024]]]);
    // The larger one does not come: the scene wears the one it had, which stays kept, and nothing is reported missing.
    scene = kept(small);
    outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, resolution: 1024, request: async () => { throw Object.assign(new Error('did not finish'), { code: 'slow' }); } });
    assert.deepEqual([outcome.painted, outcome.reused, outcome.skipped, scene.held.get('ground') === small, scene.laid], [[], ['ground'], [], true, [['ground', 512]]]);
  } finally { globalThis.createImageBitmap = real; }
});

test('a scene wears no more pixels than were chosen: a painting kept larger is laid at the resolution, and stays whole on the device', async () => {
  // The resolution is also what the graphics card carries: 2048 px is sixteen times the memory of 512 px, for every
  // surface. Someone who chose less for a smoother scene must not get the large painting because it happened to be kept.
  const job = { key: 'ground', kind: 'surface', description: 'meadow grass', prompt: 'meadow grass', width: 2048, height: 2048, seed: 1 };
  const whole = pictured(2048), real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = bitmaps;
  try {
    const shared = { serverUrl: 'http://media', jobs: [job], pace: remembered(), accept: async () => true, measure: async blob => blob.side * blob.side, request: async () => { throw new Error('nothing should be asked'); } };
    for (const [resolution, width] of [[512, 512], [1024, 1024], [2048, 2048]]) {
      const scene = kept(whole), outcome = await paintScene(scene.viewer, { ...shared, store: scene.store, resolution });
      assert.deepEqual([outcome.reused, scene.laid, scene.held.get('ground') === whole], [['ground'], [['ground', width]], true], `${resolution} px`);
    }
  } finally { globalThis.createImageBitmap = real; }
});

test('a thing built in edit mode is not painted: what this device holds is laid on, and the image model is never asked', async () => {
  // Building a thing took a painting of several minutes with it, each time, while the person was still trying things.
  // An edit lays on what is already painted and leaves the rest waiting until they ask.
  const jobs = ['ground', 'tower wall'].map(key => ({ key, kind: 'surface', description: key, prompt: key, width: 2048, height: 2048, seed: 1 }));
  const small = pictured(512), real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = bitmaps;
  try {
    const scene = kept(small);
    // Whatever resolution is chosen, however small the kept painting is beside it: nothing is asked.
    const outcome = await paintScene(scene.viewer, { serverUrl: 'http://media', jobs, pace: remembered(), accept: async () => true, measure: async blob => blob.side * blob.side, store: scene.store,
      resolution: 2048, reuseOnly: true, request: async () => { scene.asked.push('asked'); return pictured(2048); } });
    assert.deepEqual(scene.asked, [], 'the image model is not run');
    assert.deepEqual([outcome.reused, outcome.painted, scene.laid], [['ground'], [], [['ground', 512]]], 'what was painted before is worn again');
    assert.deepEqual(outcome.skipped.map(item => item.key), ['tower wall'], 'the new thing waits in its own material');
    assert.equal(scene.held.has('tower wall'), false);
    // The viewer is asked for what is not laid yet, not for what could be painted larger: laying on is not an upgrade.
    const seen = [];
    await paintScene({ pendingPaintings: options => { seen.push(options); return []; } }, { serverUrl: 'http://media', resolution: 2048, reuseOnly: true });
    await paintScene({ pendingPaintings: options => { seen.push(options); return []; } }, { serverUrl: 'http://media', resolution: 2048 });
    assert.deepEqual(seen, [undefined, { resolution: 2048 }]);
  } finally { globalThis.createImageBitmap = real; }
});

test('what edit mode offers to paint is what the person would get something for: unpainted surfaces, and ones painted for a lower resolution', async () => {
  // The count on the Paint button is a promise of work worth minutes: it must not name surfaces that are done, nor ask
  // for the same painting again and again of a device that paints smaller than it is asked.
  const job = key => ({ key, kind: 'surface', description: key, prompt: key, width: 2048, height: 2048, seed: 1 });
  // The viewer as the workspace sees it: one surface never painted, one wearing a 512 px painting.
  const laid = new Map([['wall', 512]]), viewer = { applyPainting: (key, image) => { laid.set(key, image.width); },
    pendingPaintings: ({ resolution = 0 } = {}) => ['roof', 'wall'].filter(key => !laid.has(key) || laid.get(key) < resolution).map(job) };
  assert.deepEqual(awaitingPaint(viewer, 512).map(item => item.key), ['roof']);
  assert.deepEqual(awaitingPaint(viewer, 1024).map(item => item.key), ['roof', 'wall']);
  const real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = bitmaps;
  try {
    // A device that paints 512 px whatever it is asked. Both are painted once at 1024 px, and are then no longer offered.
    const held = new Map(), store = { get: async key => held.get(key) ?? null, put: async (key, blob) => { held.set(key, blob); } }, asked = [];
    const shared = { serverUrl: 'http://media', pace: remembered(), accept: async () => true, measure: async blob => blob.side * blob.side, store, request: async (wanted, { resolution }) => { asked.push([wanted.key, resolution]); return pictured(512); } };
    const outcome = await paintScene(viewer, { ...shared, resolution: 1024 });
    assert.deepEqual([outcome.painted, asked], [['roof', 'wall'], [['roof', 1024], ['wall', 1024]]]);
    assert.deepEqual(awaitingPaint(viewer, 1024), [], 'done for this resolution, however small the device painted');
    await paintScene(viewer, { ...shared, resolution: 1024 });
    assert.equal(asked.length, 2, 'and not asked again');
    // A higher resolution is another matter: they wait for it.
    assert.deepEqual(awaitingPaint(viewer, 2048).map(item => item.key), ['roof', 'wall']);
  } finally { globalThis.createImageBitmap = real; }
});
