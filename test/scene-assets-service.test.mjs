import test from 'node:test';
import assert from 'node:assert/strict';
import { PAINT_PIPELINE, fetchPaintingModel, missingFromPlan, paintingModelStatus } from '../src/services/sceneAssets.service.js';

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
