/**
 * Where a rendering production stands against the job market, measured on this device and filed as a
 * proposal when its shots left would take longer than the owner's limit. Every figure is computed by
 * code: the time from this device's own timings at the same settings, the provider from discovery and
 * its posted rendering offer, the price and its symbol exactly as posted and quoted, and each thing
 * that would leave, by name and size. Where the market does not serve the team, nothing is measured,
 * shown or filed. The local render never waits for any of it.
 */
import { marketServes } from '../../shared/jobMarket.js';
import { BATCH_SHOTS, REQUEST_BYTES, limitMinutes, needKey, rendersShots } from '../../shared/renderingProposal.js';
import { RENDER_TIMINGS_KEY, estimateShots, medianSeconds, overLimit } from '../../shared/renderEstimate.js';
import { shotParams, shotsLeft } from './mediaProduction.js';
import { lookingFor } from './providerSearch.js';

/** Room kept in a request for the call around the shots: its signature, ids and the funded job's terms. */
export const ENVELOPE_BYTES = 16 * 1024;
/** Whether a team's productions are weighed for the market at all: decided before anything reaches the network. */
export const weighsMarket = (charter) => marketServes({ charter }) && rendersShots(charter);
export const marketKey = (productionKey) => String(productionKey).replace(/^media-production\//, 'media-production-market/');
const utf8 = (text) => new TextEncoder().encode(text).length;

/** The input of one job for these shots: each a motion prompt, its frame's bytes and its settings. */
export function jobInput(workflowId, shots, frames) {
  return { shots: shots.map((shot) => ({ prompt: shot.prompt, image_base64: frames[shot.index].base64, params: shotParams(workflowId, shot.duration) })) };
}
/**
 * The shots one job carries: the shots left at the offer's settings, in order, at most twelve, and
 * as many as fit the request with their frames. The others stay to be rendered here.
 */
export function batchOf(workflowId, left, frames, settings) {
  const candidates = left.filter((shot) => shot.settings === settings && frames[shot.index]).slice(0, BATCH_SHOTS);
  const chosen = [];
  for (const shot of candidates) {
    const next = [...chosen, shot];
    if (utf8(JSON.stringify({ capability: 'video', input: jobInput(workflowId, next, frames) })) + ENVELOPE_BYTES > REQUEST_BYTES) break;
    chosen.push(shot);
  }
  return { shots: chosen, requestBytes: chosen.length ? utf8(JSON.stringify({ capability: 'video', input: jobInput(workflowId, chosen, frames) })) + ENVELOPE_BYTES : 0 };
}
/** A discovered provider for these settings: a rendering offer at them, faster than this device; the fastest stated first. */
export function providerFor(workers, settings, localSeconds) {
  return workers
    .filter((w) => !w.busy && w.grant?.capabilities?.length === 1 && w.grant.capabilities[0] === 'video' && w.grant.offer?.rendering?.settings === settings && w.grant.offer.rendering.secondsPerShot < localSeconds)
    .sort((a, b) => a.grant.offer.rendering.secondsPerShot - b.grant.offer.rendering.secondsPerShot || String(a.key).localeCompare(String(b.key)))[0] || null;
}

const queued = new Map();
/**
 * Weighs one production and keeps its proposal in step: filed (or refreshed) while the shots left are
 * over the limit and a provider offers them, withdrawn as soon as they are not. Returns what the studio
 * says: `{ status: 'unserved' | 'done' | 'unmeasured' | 'within' | 'no-provider' | 'proposed', … }`.
 * A production is weighed one at a time; a state that arrives meanwhile is weighed right after, so
 * the proposal always ends on the latest state (a shot rendered here is never left in a batch to buy).
 */
export function weighRendering(input, deps) {
  const key = input.productionKey, entry = queued.get(key);
  if (entry) { entry.latest = { input, deps }; return entry.done; }
  const next = { latest: { input, deps } };
  next.done = (async () => {
    let result, failure;
    while (next.latest) {
      const { input: now, deps: with_ } = next.latest;
      next.latest = null;
      try { result = await weighOnce(now, with_); failure = null; } catch (error) { failure = error; }
    }
    if (failure) throw failure;
    return result;
  })().finally(() => queued.delete(key));
  queued.set(key, next);
  return next.done;
}
async function weighOnce(input, deps) {
  // What the studio says is kept with the production's market journal: the status and its figures, never the frames' bytes.
  const result = await weigh(input, deps);
  if (result.status === 'unserved') return result;
  const key = input.productionKey, market = (await deps.store.get(marketKey(key), null)) || { frames: {} };
  const { status, estimate = null, limit = null, settings = null } = result;
  market.weighed = { status, estimate, limit, settings, at: Date.now() };
  await deps.store.set(marketKey(key), JSON.parse(JSON.stringify(market)));
  return result;
}
async function weigh({ charter, companyId, issueId, workflowId, productionKey, title = '', state }, deps) {
  if (!weighsMarket(charter)) return { status: 'unserved' };
  const subject = needKey(productionKey), withdraw = () => deps.withdrawNeed(companyId, { domain: 'market', key: subject }).catch(() => 0);
  const left = shotsLeft(state);
  if (!Array.isArray(state?.shots) || !state.shots.length) return { status: 'unmeasured', settings: [] };
  if (!left.length || state.status === 'completed') { await withdraw(); return { status: 'done' }; }
  const timings = (await deps.store.get(RENDER_TIMINGS_KEY, {})) || {};
  const estimate = estimateShots(timings, left);
  if (estimate.seconds == null) { await withdraw(); return { status: 'unmeasured', settings: estimate.unmeasured }; }
  const limit = limitMinutes(await deps.rules(companyId));
  if (!overLimit(estimate, limit)) { await withdraw(); return { status: 'within', estimate, limit }; }
  // The settings most of the shots left render at: the last shot of a song is often shorter.
  const counts = left.reduce((m, s) => m.set(s.settings, (m.get(s.settings) || 0) + 1), new Map());
  const settings = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0], local = medianSeconds(timings, settings);
  // Only here does weighing reach the network (peers' health, a quote on chain), and the studio says so meanwhile.
  const { worker, quote } = await lookingFor({ companyId, productionKey }, async () => {
    const found = providerFor(await deps.discover(), settings, local);
    if (!found) return {};
    try { return { worker: found, quote: await deps.quote(found) }; } catch { return {}; }
  });
  if (!worker || !quote) { await withdraw(); return { status: 'no-provider', estimate, limit }; }
  // Each frame is sent at the size it renders at, as a JPEG kept with the production: the job sends exactly these bytes.
  const market = (await deps.store.get(marketKey(productionKey), null)) || { frames: {} };
  const frames = {};
  for (const shot of left.filter((s) => s.settings === settings).slice(0, BATCH_SHOTS)) {
    const kept = market.frames[shot.index];
    if (kept?.source === shot.frame && kept.path) { frames[shot.index] = { ...kept, base64: await deps.readFrame(kept.path) }; continue; }
    const { width, height } = shotParams(workflowId, shot.duration);
    const base64 = await deps.encodeFrame(shot.frame, width, height);
    const path = await deps.keepFrame(base64);
    market.frames[shot.index] = { source: shot.frame, path, bytes: Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0) };
    frames[shot.index] = { ...market.frames[shot.index], base64 };
  }
  await deps.store.set(marketKey(productionKey), JSON.parse(JSON.stringify(market)));
  const batch = batchOf(workflowId, left, frames, settings);
  if (!batch.shots.length) { await withdraw(); return { status: 'no-provider', estimate, limit }; }
  const need = {
    productionKey, issueId, workflowId, title: String(title).slice(0, 160),
    shotsLeft: left.length, estimateSeconds: estimate.seconds, perShotSeconds: local, settings,
    batch: { shots: batch.shots.map((s) => s.index), requestBytes: batch.requestBytes },
    provider: { peerId: worker.peerId, worker: worker.key, name: String(worker.grant.offer.title || worker.identity?.name || 'Provider').slice(0, 120),
      offerHash: worker.grant.offer.hash, secondsPerShot: worker.grant.offer.rendering.secondsPerShot },
    price: { amount: worker.grant.offer.price, symbol: quote.symbol },
    leaves: batch.shots.flatMap((s) => [{ what: 'frame', shot: s.index, format: 'JPEG', bytes: frames[s.index].bytes }, { what: 'prompt', shot: s.index, chars: s.prompt.length }]),
  };
  const action = await deps.fileNeed(companyId, { domain: 'market', need });
  return action ? { status: 'proposed', estimate, limit, need, action } : { status: 'decided', estimate, limit, need };
}

/**
 * The job an approved purchase funds: the shots it bought, each with its motion prompt and the frame
 * kept when it was weighed, exactly the bytes the owner was told would leave. A frame that changed
 * since is refused: the production is weighed again instead.
 */
export async function batchExecution(funding, deps) {
  const state = await deps.store.get(funding.productionKey, null), market = await deps.store.get(marketKey(funding.productionKey), null);
  const shots = (Array.isArray(state?.shots) ? state.shots : []).filter((shot) => funding.shots.includes(shot.index));
  if (shots.length !== funding.shots.length) throw new Error('The shots of this purchase are no longer in the production.');
  const frames = {};
  for (const shot of shots) {
    const kept = market?.frames?.[shot.index];
    if (!kept?.path || kept.source !== shot.frame) throw new Error('A frame of this purchase changed since it was approved: it cannot be funded as approved.');
    frames[shot.index] = { base64: await deps.readFrame(kept.path) };
  }
  return { capability: 'video', input: jobInput(state.workflowId, shots, frames) };
}
/** The provider of an approved purchase as discovered now: the same worker, reached at the peer approved first. */
export async function approvedProvider(funding, discover) {
  const workers = (await discover()).filter((w) => w.key === funding.provider.worker);
  return workers.find((w) => w.peerId === funding.provider.peerId) || workers[0] || null;
}

/** This app's own ways to weigh a production: its store, the brief, discovery, the quote, and a canvas for frames. */
export async function defaultMarketDeps() {
  const api = window.electronAPI;
  const team = await import('./teamBrief.js');
  const bytesOf = async (path) => String(await api.readFileAsBase64(path)).replace(/^data:[^,]+,/, '');
  return {
    store: api.store,
    rules: (companyId) => team.rules(companyId),
    fileNeed: (companyId, input) => team.fileNeed(companyId, input),
    withdrawNeed: (companyId, input) => team.withdrawNeed(companyId, input),
    // The network's ways load only when a production is over the limit and a provider is looked for.
    discover: async () => (await import('../agentWorkers.service.js')).discoverWorkers(),
    quote: async (worker) => (await import('../smartAgentJobs.service.js')).fetchSmartAgentQuote({ tokenId: worker.grant.tokenId, contractAddress: worker.grant.collection, peerId: worker.peerId, offer: worker.grant.offer }),
    readFrame: bytesOf,
    async keepFrame(base64) { return (await api.mediaProduction.prepare({ source: base64, kind: 'image' })).path; },
    async encodeFrame(path, width, height) {
      const blob = await (await fetch(`data:image/png;base64,${await bytesOf(path)}`)).blob();
      const bitmap = await createImageBitmap(blob);
      // A frame keeps its whole picture at the size it renders at; only a wider one is cropped to the shot's frame.
      const scale = Math.min(width / bitmap.width, height / bitmap.height), cover = Math.abs(bitmap.width / bitmap.height - width / height) < 0.02;
      const w = cover ? width : Math.round(bitmap.width * scale), h = cover ? height : Math.round(bitmap.height * scale);
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
      const out = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
      let binary = '';
      for (let i = 0; i < out.length; i += 0x8000) binary += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(binary);
    },
  };
}
