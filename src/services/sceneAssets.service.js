// Makes what a 3D scene asked the other pipelines for: its painted surfaces and
// pictures (the turbo image model) and a game's soundtrack (the music model).
//
// The viewer says what the scene on show still wants (`pendingPaintings()`,
// `pendingSoundtrack()`); each is looked for among what this device already
// keeps, and made by the local pipeline only if it is not there. A scene never
// starts a download by itself: the image model is a requirement of painting
// that the workspace shows and the user fetches (`paintingModelStatus`,
// `fetchPaintingModel`), and without the music model the composed music plays.

import axios from 'axios';
import { paintAll, looksLikeScene, paintingFit, paintingSeconds, notePace, PAINT_BUDGET } from '../components/gen3d/generatedAssets.js';
import { routeFlaskRequest } from './inferenceRouter.service.js';

const DATABASE = 'bonzai-3d-generated', STORE = 'assets';
let opening = null;

function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('No local store'));
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = null; reject(request.error); };
  });
  return opening;
}
const run = async (mode, action) => {
  const store = (await database()).transaction(STORE, mode).objectStore(STORE);
  return new Promise((resolve, reject) => { const request = action(store); request.onsuccess = () => resolve(request.result ?? null); request.onerror = () => reject(request.error); });
};

/** What has been made for scenes on this device, by key: image and audio Blobs. */
export const assetStore = {
  get: key => run('readonly', store => store.get(key)).catch(() => null),
  put: (key, blob) => run('readwrite', store => store.put(blob, key)),
};

const coded = (message, code) => Object.assign(new Error(message), { code });
function blobOf(base64, type = 'image/webp') {
  const text = atob(String(base64).replace(/^data:[^;]+;base64,/, '')), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** The pipeline that paints for a scene, as the media service names it. */
export const PAINT_PIPELINE = 'image_turbo';

/** What a pipeline plan says is not on this device yet: model repositories and single files, the GGUF among them. */
export function missingFromPlan(plan) {
  const repos = (Array.isArray(plan?.repos) ? plan.repos : []).filter(repo => repo && (repo.ok === false || (Array.isArray(repo.missing) ? repo.missing.length : Number(repo.missing) || 0) > 0)).map(repo => ({ name: String(repo.repo ?? ''), category: 'image' }));
  const files = (Array.isArray(plan?.required_files) ? plan.required_files : []).filter(file => file && file.ok !== true).map(file => ({ name: String(file.path || file.name || '').split('/').pop(), category: 'image' }));
  const missing = [...repos, ...files].filter(item => item.name);
  // Not ready and nothing named: the model itself is what is missing.
  return missing.length || plan?.ok ? missing : [{ name: '', category: 'image' }];
}

/**
 * Whether the turbo image model is on this device, and what of it is not.
 * `known` is false when the media service could not be asked; nothing is
 * claimed missing then, so 3D generation is never held up by a service that
 * is not running.
 */
export async function paintingModelStatus({ serverUrl, http = axios }) {
  try {
    const { data, status } = await http.post(`${serverUrl}/pipelines/plan`, { pipeline: PAINT_PIPELINE, deep_validate: true }, { timeout: 10000, validateStatus: () => true });
    if (status < 200 || status >= 300) return { known: false, ready: true, missing: [] };
    return { known: true, ready: !!data?.ok, missing: missingFromPlan(data) };
  } catch { return { known: false, ready: true, missing: [] }; }
}

/**
 * Fetches the turbo image model, at the user's request. Reports each file as
 * it comes (`onProgress({ tasks, progress })`) and resolves when the media
 * service has finished: { ok, cancelled }. `cancelled()` stops it.
 */
export async function fetchPaintingModel({ serverUrl, onProgress = () => {}, cancelled = () => false, http = axios, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const started = await http.post(`${serverUrl}/pipelines/prefetch`, { pipeline: PAINT_PIPELINE, deep_validate: true }, { validateStatus: () => true });
  if (started.status !== 202) {
    if (started.status >= 200 && started.status < 300) return { ok: true, cancelled: false };
    throw coded(String(started.data?.error ?? `The media service answered ${started.status}`), started.status === 403 ? 'auth' : 'failed');
  }
  const listed = Array.isArray(started.data?.pipelines_started) ? started.data.pipelines_started : [], ids = listed.length ? listed : [started.data?.pipeline_id].filter(Boolean);
  if (!ids.length) throw coded('The media service started no download', 'failed');
  for (;;) {
    if (cancelled()) {
      await Promise.all(ids.map(id => http.post(`${serverUrl}/downloads/cancel/${id}`, {}, { validateStatus: () => true }).catch(() => null)));
      return { ok: false, cancelled: true };
    }
    const states = await Promise.all(ids.map(id => http.get(`${serverUrl}/downloads/status/${id}`, { validateStatus: () => true }).then(response => (response.status === 200 ? response.data : null)).catch(() => null)));
    const tasks = states.flatMap(state => Object.values(state?.tasks ?? {})).map(task => ({ ...task, category: 'image' }));
    onProgress({ tasks, progress: states.reduce((sum, state) => sum + (Number(state?.total_progress) || 0), 0) / states.length });
    if (states.every(state => !state || ['completed', 'failed', 'cancelled'].includes(state.status))) return { ok: states.every(state => state?.status === 'completed'), cancelled: false };
    await wait(1000);
  }
}

/**
 * One run of the turbo image pipeline for `job` ({ prompt, width, height, seed }).
 * Returns an image Blob. Throws with `code` 'unavailable' when the image model
 * is not installed here, and 'busy' while another image is being generated.
 * `signal`, once aborted, drops the request and tells the media service to
 * give the image up at its next step, so the model is free for what is asked
 * next and not held for minutes by a picture nobody is waiting for.
 */
// How long this device took over its paintings, kept from one session to the next: it decides the size of the next one.
const PACE = 'bonzai-3d-paint-pace';
let paced = null;
export const paintPace = {
  read() {
    if (paced) return paced;
    try { const kept = JSON.parse(globalThis.window?.localStorage?.getItem(PACE) ?? '[]'); paced = Array.isArray(kept) ? kept.filter(item => item?.pixels > 0 && item.seconds > 0) : []; }
    catch { paced = []; }
    return paced;
  },
  note(pixels, seconds) {
    paced = notePace(this.read(), pixels, seconds);
    try { globalThis.window?.localStorage?.setItem(PACE, JSON.stringify(paced)); } catch { /* kept for this session only */ }
  },
};

/** The longest one painting is waited for, in milliseconds, and never less than twice the time it was given. Past it the image model is told to stop. */
export const PAINT_WAIT = 30 * 60 * 1000;
const waitFor = budget => Math.max(PAINT_WAIT, budget * 2000);

/**
 * The size the image model on this device is asked for when a painting is to
 * be laid at `job`'s size and may take `budget` seconds, and how long that
 * should take (seconds, or null before the device has timed a painting).
 */
export function paintingAsk(job, pace = paintPace, budget = PAINT_BUDGET) {
  const [width, height] = paintingFit([job.width, job.height], pace.read(), budget);
  return { width, height, seconds: paintingSeconds(width * height, pace.read()) };
}

/**
 * Asks the image model for one painting. It is asked at the size this device
 * paints in a few minutes (`paintingAsk`), never blindly at the size it is
 * laid at: on most machines the model is carried from disk at every step, and
 * a 2048 px painting takes the better part of an hour there. The viewer draws
 * what comes back up to the size it is laid at. `budget` is the time the
 * person gives one painting, in seconds. A painting still not done after
 * `wait` is stopped on the server too, and the error says so.
 */
export async function requestPainting(job, { serverUrl, signal = null, http = axios, pace = paintPace, budget = PAINT_BUDGET, wait = waitFor(budget) }) {
  const giveUp = () => { void Promise.resolve(http.post(`${serverUrl}/image/cancel`, {}, { timeout: 5000, validateStatus: () => true })).catch(() => {}); };
  if (signal?.aborted) throw coded('cancelled', 'cancelled');
  // Another device paints as large as it is asked: the pace kept here is this device's own.
  const whole = { prompt: job.prompt, width: job.width, height: job.height, seed: job.seed, steps: 8, guidance_scale: 1.0, auto_download: false };
  const routed = await routeFlaskRequest('/image/turbo', whole);
  if (routed.handled) return pictured(routed.result);
  // Eight steps at guidance 1 is the pipeline's own turbo preset. Never a download: a scene must not start one by itself.
  const { width, height } = paintingAsk(job, pace, budget), payload = { ...whole, width, height };
  signal?.addEventListener?.('abort', giveUp, { once: true });
  try {
    const response = await http.post(`${serverUrl}/image/turbo`, payload, { timeout: wait, validateStatus: () => true, ...(signal ? { signal } : {}) });
    if (response.status === 412 || response.status === 202 || response.data?.error === 'assets_missing') throw coded('The image model is not installed on this device', 'unavailable');
    if (response.status === 409) throw coded('Another image is being generated', 'busy');
    if (response.status >= 400) throw coded(String(response.data?.message ?? response.data?.error ?? `The image pipeline answered ${response.status}`), response.status === 503 ? 'memory' : 'failed');
    const seconds = Number(response.data?.load_seconds) + Number(response.data?.inference_seconds);
    if (response.data?.image && seconds > 0) pace.note(width * height, seconds);
    return pictured(response.data);
  } catch (error) {
    // Nobody is waiting for it any more: the model is told to stop, or it would paint on and keep every other image out.
    if (error?.code !== 'ECONNABORTED' && error?.code !== 'ETIMEDOUT') throw error;
    giveUp();
    throw coded(`The image model on this device did not finish a ${width} by ${height} painting in ${Math.round(wait / 60000)} minutes, and was stopped`, 'slow');
  } finally { signal?.removeEventListener?.('abort', giveUp); }
}
function pictured(data) {
  if (!data?.image) throw coded(String(data?.error ?? 'The image pipeline returned no image'), 'failed');
  return blobOf(data.image, data.mime_type ?? data.mimeType ?? 'image/webp');
}

// Whether a painted surface is a surface: looked at small, where only its broad colours are left.
async function isSurface(blob, side = 96) {
  const image = await createImageBitmap(blob);
  try {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(side, side) : Object.assign(document.createElement('canvas'), { width: side, height: side });
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(image, 0, 0, side, side);
    return !looksLikeScene(pen.getImageData(0, 0, side, side).data, side, side);
  } finally { image.close?.(); }
}

// How many pixels a kept painting has; 0 when that cannot be told here.
async function pixelsOf(blob) {
  if (typeof createImageBitmap !== 'function') return 0;
  try { const image = await createImageBitmap(blob); try { return image.width * image.height; } finally { image.close?.(); } }
  catch { return 0; }
}

/**
 * Paints everything the scene on show still wants, or only `jobs` when they
 * are given. `reuseOnly` lays on what this device already holds and asks the
 * image model for nothing (a saved scene being opened). `budget` is the time
 * the person gives one painting, in seconds: a painting kept from when less
 * was given, smaller than this device would be asked for now, is painted
 * again at that size, and laid as it is if the larger one does not come.
 * Returns { painted, reused, skipped, unavailable }.
 */
export async function paintScene(viewer, { serverUrl, reuseOnly = false, jobs = viewer?.pendingPaintings?.() ?? [], onProgress = () => {}, cancelled = () => false, request = requestPainting, store = assetStore, accept = (job, blob) => job.kind !== 'surface' || isSurface(blob), budget = PAINT_BUDGET, pace = paintPace, measure = pixelsOf } = {}) {
  if (!jobs.length) return { painted: [], reused: [], skipped: [], unavailable: null };
  const apply = async (key, blob) => {
    const image = await createImageBitmap(blob);
    try { viewer.applyPainting(key, image); } finally { image.close?.(); }
  };
  const smaller = new Map();
  // `jobs` is what the viewer says is wanted, already kept to a scene's share, or the one surface the person asked to have painted again.
  const outcome = await paintAll({ jobs, onProgress, cancelled, accept, limit: jobs.length, apply,
    cached: async key => {
      const kept = await store.get(key), job = jobs.find(item => item.key === key);
      if (!kept || reuseOnly || !job) return kept;
      const ask = paintingAsk(job, pace, budget), pixels = await measure(kept);
      if (!(pixels > 0) || pixels >= ask.width * ask.height) return kept;
      smaller.set(key, kept);
      return null;
    },
    store: (key, blob) => store.put(key, blob),
    request: (job, { signal } = {}) => { if (reuseOnly) throw coded('Not painted while opening a saved scene', 'unavailable'); return request(job, { serverUrl, signal, budget, pace }); },
  });
  // The larger painting did not come (skipped, too slow, the model gone): the one already kept is what the scene wears.
  for (const [key, kept] of smaller) {
    if (outcome.painted.includes(key)) continue;
    try { await apply(key, kept); } catch { continue; }
    outcome.reused.push(key);
    outcome.skipped = outcome.skipped.filter(item => item.key !== key);
  }
  return outcome;
}

/**
 * One run of the music pipeline for `job` ({ prompt, duration, bpm, seed }).
 * Returns an audio Blob. Throws with `code` 'unavailable' when the music model
 * is not installed here, and 'busy' while something else is being generated.
 */
export async function requestSoundtrack(job, { serverUrl }) {
  const payload = { prompt: job.prompt, duration: job.duration, bpm: job.bpm, seed: job.seed, steps: 8, instrumental: true, auto_download: false };
  const routed = await routeFlaskRequest('/audio/music', payload);
  let data = routed.handled ? routed.result : null;
  if (!data) {
    const response = await axios.post(`${serverUrl}/audio/music`, payload, { timeout: 900000, validateStatus: () => true });
    if (response.status === 412 || response.status === 202 || response.data?.error === 'assets_missing') throw coded('The music model is not installed on this device', 'unavailable');
    if (response.status === 409) throw coded('Something else is being generated', 'busy');
    if (response.status >= 400) throw coded(String(response.data?.message ?? response.data?.error ?? `The music pipeline answered ${response.status}`), response.status === 503 ? 'memory' : 'failed');
    data = response.data;
  }
  if (data?.audio_base64) return blobOf(data.audio_base64, data.mime_type ?? 'audio/mpeg');
  const path = data?.audio_path_mp3 || data?.audio_path, url = data?.audio_url || (path ? `${serverUrl}/media/stream?path=${encodeURIComponent(path)}` : '');
  if (!url) throw coded(String(data?.error ?? 'The music pipeline returned no audio'), 'failed');
  const audio = await axios.get(url, { responseType: 'blob', timeout: 120000 });
  return audio.data;
}

/**
 * Gives the game on show its own soundtrack. Until it has one, and whenever
 * the music model is not installed, the engine's composed music plays.
 * `reuseOnly` uses a track this device already holds and makes none.
 * Returns { painted, reused, skipped, unavailable } as `paintScene` does.
 */
export async function scoreGame(viewer, { serverUrl, reuseOnly = false, onProgress = () => {}, cancelled = () => false, request = requestSoundtrack, store = assetStore } = {}) {
  const job = viewer?.pendingSoundtrack?.();
  if (!job) return { painted: [], reused: [], skipped: [], unavailable: null };
  return paintAll({ jobs: [job], onProgress, cancelled, limit: 1,
    cached: key => store.get(key),
    store: (key, blob) => store.put(key, blob),
    request: wanted => { if (reuseOnly) throw coded('Not composed while opening a saved game', 'unavailable'); return request(wanted, { serverUrl }); },
    apply: async (key, blob) => { await viewer.applySoundtrack(key, await blob.arrayBuffer()); },
  });
}
