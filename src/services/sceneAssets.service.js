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
import { paintAll, looksLikeScene, paintingAt, paintingSeconds, notePace, chosenResolution, PAINT_RESOLUTIONS } from '../components/gen3d/generatedAssets.js';
import { routeFlaskRequest } from './inferenceRouter.service.js';
import { planRows } from '../utils/downloadPresentation.js';
import { i18n } from '../i18n/index.js';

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

/**
 * What a pipeline plan says is not on this device yet: model repositories and single files, the GGUF among them,
 * read as every Download Required card reads a plan (planRows). Each carries its pinned size, null when the plan has
 * none (the card then says "Size not known"), and is marked damaged when the owner's copy is.
 */
export function missingFromPlan(plan) {
  const missing = planRows(plan, 'image').map(row => ({ name: row.repo || row.name, category: 'image', bytes: row.bytes, ...(row.damaged ? { damaged: true } : {}) }));
  // Not ready and nothing named: the model itself is what is missing.
  return missing.length || plan?.ok ? missing : [{ name: '', category: 'image' }];
}

/**
 * Whether the turbo image model is on this device, and what of it is not.
 * `plan` is the service's answer, for what the download takes and the free
 * space it must fit in.
 * `known` is false when the media service could not be asked; nothing is
 * claimed missing then, so 3D generation is never held up by a service that
 * is not running.
 */
export async function paintingModelStatus({ serverUrl, http = axios }) {
  try {
    const { data, status } = await http.post(`${serverUrl}/pipelines/plan`, { pipeline: PAINT_PIPELINE, deep_validate: true }, { timeout: 10000, validateStatus: () => true });
    if (status < 200 || status >= 300) return { known: false, ready: true, missing: [] };
    return { known: true, ready: !!data?.ok, missing: missingFromPlan(data), plan: data };
  } catch { return { known: false, ready: true, missing: [] }; }
}

/**
 * Fetches the turbo image model, at the user's request. Reports each file as
 * it comes (`onProgress({ tasks, progress })`) and resolves when the media
 * service has finished: { ok, cancelled }. `cancelled()` stops it. A download
 * that does not fit in the free space is refused before it starts: then
 * `noSpace` is the service's answer, with what it takes and what is free. With `update`, the files the owner holds
 * from another revision are replaced by the published ones: the optional update its plan offers. When a plain download
 * of the model is running and has fetched all it will, the service asks the update to wait: it follows that download,
 * then asks again.
 */
export async function fetchPaintingModel({ serverUrl, onProgress = () => {}, cancelled = () => false, update = false, http = axios, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const ask = () => http.post(`${serverUrl}/pipelines/prefetch`, { pipeline: PAINT_PIPELINE, deep_validate: true, ...(update ? { update: true } : {}) }, { validateStatus: () => true });
  async function follow(ids) {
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
  let started = await ask();
  if (update && started.status === 409 && started.data?.pipeline_id) {
    const before = await follow([started.data.pipeline_id]);
    if (before.cancelled) return before;
    started = await ask();
  }
  if (started.status !== 202) {
    if (started.status >= 200 && started.status < 300) return { ok: true, cancelled: false };
    if (started.status === 507) return { ok: false, cancelled: false, noSpace: started.data ?? {} };
    // Another plain download still runs after the one followed (the service answers 409 to an update alone): the
    // update waits for it, said in the owner's language, never as the service's code.
    if (started.status === 409) throw coded(i18n.t('rcLicenses.downloadRunning'), 'running');
    throw coded(String(started.data?.error ?? `The media service answered ${started.status}`), started.status === 403 ? 'auth' : 'failed');
  }
  const listed = Array.isArray(started.data?.pipelines_started) ? started.data.pipelines_started : [], ids = listed.length ? listed : [started.data?.pipeline_id].filter(Boolean);
  if (!ids.length) throw coded('The media service started no download', 'failed');
  return follow(ids);
}

// How long this device took over its paintings, kept from one session to the next: it is what a resolution is said to cost here.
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

// The resolution paintings are made at on this device, kept from one session to the next. Before it could be chosen,
// the time given to one painting was: that is read once, to keep the device at the size it was painting at.
const RESOLUTION = 'bonzai-3d-paint-size', TIME = 'bonzai-3d-paint-time';
let resolved = null;
export const paintResolution = {
  read() {
    if (resolved) return resolved;
    const kept = name => { try { return globalThis.window?.localStorage?.getItem(name) ?? null; } catch { return null; } };
    const stored = kept(RESOLUTION);
    resolved = chosenResolution({ resolution: stored, time: kept(TIME), pace: paintPace.read() });
    // Written down the first time it is worked out: what a device paints at changes when the person says so, and never by itself.
    if (Number(stored) !== resolved) this.choose(resolved);
    return resolved;
  },
  choose(resolution) {
    if (!PAINT_RESOLUTIONS.includes(Number(resolution))) return this.read();
    resolved = Number(resolution);
    try { globalThis.window?.localStorage?.setItem(RESOLUTION, String(resolved)); } catch { /* kept for this session only */ }
    return resolved;
  },
};

/** The least one painting is waited for, in milliseconds. Past its wait the image model is told to stop. */
export const PAINT_WAIT = 30 * 60 * 1000;
/**
 * How long one painting is waited for: twice what this device is expected to take over it, and never less than
 * PAINT_WAIT. Before the device has timed a painting, half an hour for each 1024 px square of it: two hours for a
 * 2048 px surface, which is what the person asked for and may well take most of one.
 */
export const paintingWait = ({ width, height, seconds = null }) => Math.max(PAINT_WAIT, seconds > 0 ? seconds * 2000 : PAINT_WAIT * width * height / (1024 * 1024));

/**
 * What the image model is asked for when `job` is painted at `resolution` (the one chosen on this device unless
 * another is given): its size in pixels, and how long this device should take over it (seconds, or null before it
 * has timed a painting). The time is told to the person; the size never depends on it.
 */
export function paintingAsk(job, resolution = paintResolution.read(), pace = paintPace) {
  const [width, height] = paintingAt([job.width, job.height], resolution);
  return { width, height, seconds: paintingSeconds(width * height, pace.read()) };
}

/**
 * One run of the turbo image pipeline for `job` ({ prompt, width, height, seed }),
 * at the resolution the person chose (`paintingAsk`): that size is asked of
 * whichever device paints, and nothing is drawn up to a larger one afterwards.
 * Returns an image Blob. Throws with `code` 'unavailable' when the image model
 * is not installed here, 'busy' while another image is being generated, and
 * 'slow' when the painting was still not done after `wait` and was stopped.
 * `signal`, once aborted, drops the request and tells the media service to
 * give the image up at its next step, so the model is free for what is asked
 * next and not held for minutes by a picture nobody is waiting for.
 */
export async function requestPainting(job, { serverUrl, signal = null, http = axios, pace = paintPace, resolution = paintResolution.read(), wait = null }) {
  const giveUp = () => { void Promise.resolve(http.post(`${serverUrl}/image/cancel`, {}, { timeout: 5000, validateStatus: () => true })).catch(() => {}); };
  if (signal?.aborted) throw coded('cancelled', 'cancelled');
  const ask = paintingAsk(job, resolution, pace), { width, height } = ask, patience = wait ?? paintingWait(ask);
  // Eight steps at guidance 1 is the pipeline's own turbo preset. Never a download: a scene must not start one by itself.
  const payload = { prompt: job.prompt, width, height, seed: job.seed, steps: 8, guidance_scale: 1.0, auto_download: false };
  const routed = await routeFlaskRequest('/image/turbo', payload);
  if (routed.handled) return pictured(routed.result);
  signal?.addEventListener?.('abort', giveUp, { once: true });
  try {
    const response = await http.post(`${serverUrl}/image/turbo`, payload, { timeout: patience, validateStatus: () => true, ...(signal ? { signal } : {}) });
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
    throw coded(`The image model on this device did not finish a ${width} by ${height} painting in ${Math.round(patience / 60000)} minutes, and was stopped`, 'slow');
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

// The resolution each painting was last made at in this session. A device that paints smaller than it is asked
// (another machine painting for this one) is not asked for the same painting over and over.
const madeAt = new Map();

/**
 * What the scene on show still wants of the image model at `resolution` (the one chosen on this device unless
 * another is given): what wears no painting yet, and what wears one made for a lower resolution. This is what the
 * viewer's edit mode offers to paint, since nothing is painted there until the person asks.
 */
export function awaitingPaint(viewer, resolution = paintResolution.read()) {
  return (viewer?.pendingPaintings?.({ resolution }) ?? []).filter(job => !(madeAt.get(job.key) >= resolution));
}

/**
 * Paints everything the scene on show still wants, or only `jobs` when they
 * are given, at `resolution` (the one chosen on this device unless another is
 * given). `reuseOnly` lays on what this device already holds and asks the
 * image model for nothing: a saved scene being opened, a thing built in the
 * viewer's edit mode. A painting kept smaller than the resolution asks for is
 * painted again at that size, and laid as it is if the larger one does not
 * come; one kept larger is laid at the resolution, so a scene never wears more
 * pixels than were chosen. Returns { painted, reused, skipped, unavailable }.
 */
export async function paintScene(viewer, { serverUrl, reuseOnly = false, resolution = paintResolution.read(), jobs = reuseOnly ? viewer?.pendingPaintings?.() ?? [] : awaitingPaint(viewer, resolution), onProgress = () => {}, cancelled = () => false, request = requestPainting, store = assetStore, accept = (job, blob) => job.kind !== 'surface' || isSurface(blob), pace = paintPace, measure = pixelsOf } = {}) {
  if (!jobs.length) return { painted: [], reused: [], skipped: [], unavailable: null };
  const apply = async (key, blob) => {
    const job = jobs.find(item => item.key === key);
    let image = await createImageBitmap(blob);
    try {
      const [width, height] = job ? paintingAt([job.width, job.height], resolution) : [image.width, image.height];
      // Kept from when more was chosen: it is laid at what is chosen now, and stays whole on this device.
      if (image.width > width || image.height > height) { const fitted = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' }); image.close?.(); image = fitted; }
      viewer.applyPainting(key, image);
    } finally { image.close?.(); }
  };
  const smaller = new Map();
  // `jobs` is what the viewer says is wanted, already kept to a scene's share, or the one surface the person asked to have painted again.
  const outcome = await paintAll({ jobs, onProgress, cancelled, accept, limit: jobs.length, apply,
    cached: async key => {
      const kept = await store.get(key), job = jobs.find(item => item.key === key);
      if (!kept || reuseOnly || !job) return kept;
      const ask = paintingAsk(job, resolution, pace), pixels = await measure(kept);
      if (!(pixels > 0) || pixels >= ask.width * ask.height || madeAt.get(key) >= resolution) return kept;
      smaller.set(key, kept);
      return null;
    },
    store: (key, blob) => store.put(key, blob),
    request: (job, { signal } = {}) => { if (reuseOnly) throw coded('Not painted: only what this device already holds is laid on', 'unavailable'); return request(job, { serverUrl, signal, resolution, pace }); },
  });
  for (const key of outcome.painted) madeAt.set(key, resolution);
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
