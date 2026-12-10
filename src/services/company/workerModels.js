import { computeMemoryRequirements, computeFitTier } from '../modelFit.service.js';
import { WORKER_ROLE_PROFILES, WORKER_PROFILES, workerModelEvidence } from './workerModelEvidence.js';

// Provisional starting points, not measured winners. See the dated publisher
// evidence and per-role business requirements in workerModelEvidence.js.
export function workerModelProfile(role = '') {
  const id = Object.hasOwn(WORKER_ROLE_PROFILES, role) ? WORKER_ROLE_PROFILES[role] : 'unknown';
  return { id, ...WORKER_PROFILES[id] };
}

export const canonicalWorkerModelKey = key => typeof key === 'string' ? key.replace(/_q4$/, '') : null;
// systeminformation reports dedicated VRAM in MiB; other callers already use
// bytes. Normalize at this boundary without changing the shared IPC contract.
export function workerModelHardware(info) {
  if (!info) return null;
  const vram = Number(info.vram) || 0;
  return { ...info, vram: vram > 0 && vram < 1048576 ? vram * 1024 ** 2 : vram };
}
export function workerModelFiles(model) {
  if (!model?.filename) return [];
  const files = [];
  const count = Number(model.shards) || 1;
  for (let n = 1; n <= count; n++) {
    const shard = value => value?.replace(/-00001-of-\d{5}/, `-${String(n).padStart(5, '0')}-of-${String(count).padStart(5, '0')}`);
    const filename = shard(model.filename).toLowerCase();
    files.push({ filename, url: shard(model.url), downloadId: filename.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/, '') });
  }
  if (model.mmproj) files.push({ filename: model.mmproj.toLowerCase(), url: model.mmprojUrl });
  if (model.draftModel) files.push({ filename: model.draftModel.toLowerCase(), url: model.draftUrl });
  return files;
}

// What the device can tell: a memory budget, and a GPU or unified memory.
const hardwareKnown = hardware => Number(hardware?.memBudget) > 0 && (hardware.platform === 'darwin' || hardware.vram > 0 || hardware.gpu !== 'Unknown');

/**
 * How a model fits this device, by the fit service: `fit.tier` 0 comfortable, 1 tight, 2 runs with
 * offload, 3 does not fit. Unknown hardware gives the service's "unknown" (tier 1), never "does not fit".
 */
export function deviceFit(model, hardware) {
  hardware = workerModelHardware(hardware);
  const knownHardware = hardwareKnown(hardware);
  const estimated = computeMemoryRequirements(model);
  // Prefer real download size as a floor: XL quants can be larger than the
  // generic parameter estimate. Reserve KV + scratch for the working context.
  const weights = Math.max(estimated.modelWeightsBytes || 0, model.filesizeBytes || 0);
  const sharedMemory = !hardware?.vram || hardware.platform === 'darwin' || /apple|m[1-9]/i.test(hardware.gpu || '');
  const memory = { ...estimated, modelWeightsBytes: weights,
    vram: Math.max(estimated.vram || 0, model.isMoE && !sharedMemory ? estimated.vram : (weights + estimated.kvCacheGB * 1e9) * 1.1) };
  const fit = computeFitTier(memory, knownHardware ? hardware : null);
  const cpuOnly = knownHardware && !hardware.vram && hardware.platform !== 'darwin' && !/apple|m[1-9]/i.test(hardware.gpu || '');
  if (cpuOnly && memory.vram <= hardware.memBudget * .65 && weights <= hardware.memBudget * .65) fit.tier = 0;
  // CPU-only and unified-memory devices must fit weights AND runtime memory.
  if (knownHardware && memory.vram > hardware.memBudget && (!hardware.vram || hardware.platform === 'darwin')) fit.tier = 3;
  return { fit, memory, cpuOnly, knownHardware };
}

const TIER_RANK = { q2: 1, q4: 2, q8: 3 };
// "0_8b" for 0.8 B parameters, "35b" for 35 B: the size token a model's key carries.
const sizeToken = parameters => `${String(Math.round(Number(parameters) / 1e8) / 10).replace('.', '_')}b`;
/** The family of a model: its key without its size, so 0.8 B, 4 B and 35 B-A3B of one line are one family. */
export function modelFamily(model) {
  const base = String(model?.baseKey || model?.key || '');
  if (!(Number(model?.parameters) > 0)) return base;
  const sized = base.replace(new RegExp(`_${sizeToken(model.parameters)}(?=_|$)`), '');
  return sized === base ? base : sized.replace(/_a\d+(?:_\d+)?b(?=_|$)/, '');
}

/**
 * The smaller version of a model that fits this device, computed by the fit service: the same model
 * at a lighter quantisation first, else a smaller model of its family; the largest that fits. Null
 * when none fits or the device cannot tell.
 */
export function smallerThatFits(model, catalog = [], hardware) {
  if (!model || !hardwareKnown(workerModelHardware(hardware))) return null;
  const family = modelFamily(model), size = Number(model.parameters) || 0, rank = TIER_RANK[model.tier] || 2;
  const smaller = catalog.filter(candidate => !candidate.draft && candidate.key !== model.key && (
    (candidate.baseKey === model.baseKey && (TIER_RANK[candidate.tier] || 2) < rank)
    || (modelFamily(candidate) === family && (Number(candidate.parameters) || 0) < size)));
  return smaller.filter(candidate => deviceFit(candidate, hardware).fit.tier < 3)
    .sort((a, b) => (Number(b.parameters) || 0) - (Number(a.parameters) || 0) || (TIER_RANK[b.tier] || 2) - (TIER_RANK[a.tier] || 2))[0] || null;
}

/**
 * Splits models a team needs into what fits this device, to download, and what does not, each with
 * the smaller version that fits. A model that does not fit is never offered for download.
 */
export function splitByFit(models = [], catalog = [], hardware) {
  const fit = [], tooLarge = [];
  for (const model of models) {
    if (deviceFit(model, hardware).fit.tier < 3) fit.push(model);
    else tooLarge.push({ model, smaller: smallerThatFits(model, catalog, hardware) });
  }
  return { fit, tooLarge };
}

/**
 * Whether a team's composer waits on its models: only for what the owner can do about them, a download or
 * the smaller version that fits. A model too large with no smaller version is said, and blocks nothing.
 */
export function composerWaits(missing = [], tooLarge = []) {
  return missing.length + tooLarge.filter((item) => item?.smaller).length > 0;
}

/** The team with every custom agent's role on `from` moved to `to`. Other roles are left as they are. */
export function withRoleModel(charter, from, to, isCustom = () => true) {
  const next = JSON.parse(JSON.stringify(charter));
  for (const role of Object.values(next.roles || {}))
    if (role?.llm && canonicalWorkerModelKey(role.llm) === canonicalWorkerModelKey(from) && isCustom(role.companion)) role.llm = to;
  return next;
}

export function rankWorkerModels({ models = [], role, hardware, availability = {} }) {
  hardware = workerModelHardware(hardware);
  const profile = workerModelProfile(role);
  const knownHardware = hardwareKnown(hardware);
  const entries = models.filter(model => !model.draft && !/_draft(?:_|$)/.test(model.baseKey || model.key || '')).map(model => {
    const { fit, memory, cpuOnly } = deviceFit(model, hardware);
    const files = workerModelFiles(model);
    const ready = files.length > 0 && files.every(file => availability[file.filename] === true);
    const checked = files.every(file => typeof availability[file.filename] === 'boolean');
    const suitability = model.tier === 'q4' ? profile.models.indexOf(model.baseKey) : -1;
    return { ...model, key: canonicalWorkerModelKey(model.key), fit, memory, ready, checked, suitability, files, cpuOnly, evidence: workerModelEvidence(model) };
  });
  // Never trade device headroom for a larger model. Installed status breaks ties
  // only; it must not make an unsuitable model the recommendation.
  const candidates = entries.filter(model => knownHardware && model.fit.tier === 0 && model.suitability >= 0)
    .sort((a, b) => a.suitability - b.suitability || Number(b.ready) - Number(a.ready));
  return { profile, knownHardware, recommended: candidates[0] || null,
    models: entries.sort((a,b) => a.fit.tier-b.fit.tier || Number(b.ready)-Number(a.ready) || a.name.localeCompare(b.name)) };
}

/** Verify all files before saving an assignment. A cancelled/partial download
 * never changes the worker, and choosing a model never loads/swaps the engine. */
export async function prepareWorkerModel(model, api, { signal, onFile = () => {} } = {}) {
  if (!api?.checkModel) throw new Error('Model availability could not be checked.');
  const files = workerModelFiles(model);
  if (!model?.key || !files.length) throw new Error('This model is not available on this device.');
  for (const file of files) {
    signal?.throwIfAborted();
    if (await api.checkModel(file.filename)) continue;
    if (!file.url || !api.downloadModel) throw new Error('This model is not available on this device.');
    onFile(file);
    const result = await api.downloadModel(file.url, file.filename);
    signal?.throwIfAborted();
    if (result?.canceled || result?.cancelled) throw new Error('Download cancelled. Your previous model is unchanged.');
    if (result?.error || !(await api.checkModel(file.filename))) throw new Error('Download failed. Your previous model is unchanged.');
  }
  signal?.throwIfAborted();
  return canonicalWorkerModelKey(model.key);
}
