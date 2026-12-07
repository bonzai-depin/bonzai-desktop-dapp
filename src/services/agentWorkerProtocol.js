import { ethers } from 'ethers';
import { validateServiceOffer } from './agentServiceOffer.js';
import { shotSettings } from '../shared/renderEstimate.js';

export const WORKER_VERSION = 1;
export const WORKER_CAPABILITIES = Object.freeze(['text', 'image', 'audio', 'music', 'video', 'vision', '3d', 'skill', 'fineTune', 'workflow', 'assets']);
export const sameAddress = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/**
 * Workflows that are never offered to another party, whoever signs the grant: the market-research
 * workflows (brokerage council, prediction-market positions and proposals, chart forecasts) and
 * French paperwork. The rule holds where a grant is validated and where a call is executed, not
 * only in the screen. Ids are compared without their version suffix.
 */
export const NEVER_GRANTED_WORKFLOWS = Object.freeze(['robinhood-portfolio-council', 'polymarket-top-performers', 'prediction-market-maker', 'chart-forecaster']);
export function grantableWorkflow(id) {
  const base = String(id ?? '').trim().toLowerCase().replace(/-v\d.*$/, '');
  return Boolean(base) && !NEVER_GRANTED_WORKFLOWS.includes(base) && !/^paperasse(?:[_-]|$)/.test(base);
}
const digest = value => ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(value)));
export const workerKey = ref => `${ref.chainId}:${String(ref.collection).toLowerCase()}:${ref.tokenId}`;
export const workerGrantMessage = grant => `BonzAI worker delegation v1\n${digest(grant)}`;
export const workerCallMessage = call => `BonzAI worker request v1\n${digest(call)}`;
export function validateWorkerGrant(grant, now = Date.now()) {
  if (grant?.version !== WORKER_VERSION || !Number.isSafeInteger(grant.chainId) || grant.chainId <= 0
    || !ethers.isAddress(grant.collection) || !/^\d+$/.test(String(grant.tokenId))
    || String(grant.tokenId).length > 78 || !/^\d{1,78}$/.test(String(grant.epoch)) || typeof grant.peerId !== 'string' || grant.peerId.length > 160 || !grant.peerId
    || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= now || grant.expiresAt > now + 31 * 86400000
    || !Array.isArray(grant.capabilities) || !grant.capabilities.length || grant.capabilities.length > WORKER_CAPABILITIES.length
    || grant.capabilities.some(c => !WORKER_CAPABILITIES.includes(c))
    || !Array.isArray(grant.workflows) || grant.workflows.length > 100 || grant.workflows.some(w => typeof w !== 'string' || w.length > 160)
    || typeof grant.name !== 'string' || grant.name.length > 100) throw new Error('Invalid or expired worker delegation.');
  // Workflows are granted one by one: the capability alone grants none, and some are never granted.
  if (grant.workflows.some(id => !grantableWorkflow(id))) throw new Error('Market research and French paperwork workflows are never offered to others.');
  if (grant.capabilities.includes('workflow') && !grant.workflows.length) throw new Error('Choose each workflow this worker offers.');
  if (grant.offer) validateServiceOffer(grant.offer, grant);
  return grant;
}
export async function verifyWorkerGrant(descriptor, resolveIdentity, peerId, now = Date.now(), verifySignature) {
  const grant = validateWorkerGrant(descriptor.grant, now);
  if (peerId && grant.peerId !== peerId) throw new Error('Delegation belongs to another provider peer.');
  const identity = await resolveIdentity(grant);
  const valid = verifySignature
    ? await verifySignature({ signer: identity.owner, message: workerGrantMessage(grant), signature: descriptor.signature })
    : sameAddress(ethers.verifyMessage(workerGrantMessage(grant), descriptor.signature), identity.owner);
  if (!valid || String(identity.epoch) !== String(grant.epoch)) throw new Error('Worker delegation was revoked or NFT ownership changed.');
  return { grant, identity };
}
export function parseWorkerCall(raw, now = Date.now()) {
  if (BufferByteLength(JSON.stringify(raw)) > 2 * 1024 * 1024) throw new Error('Worker input exceeds 2 MiB.');
  const call = raw?.call;
  if (!call || call.version !== WORKER_VERSION || !['execute', 'status', 'media'].includes(call.action)
    || !ethers.isHexString(call.requestId, 32) || typeof call.worker !== 'string' || call.worker.length > 240
    || !Number.isSafeInteger(call.expiresAt) || call.expiresAt <= now || call.expiresAt > now + 3600000) throw new Error('Invalid or expired worker request.');
  if (typeof raw.signature !== 'string' || raw.signature.length > 16384) throw new Error('Invalid signature.');
  const caller = raw.signer || ethers.verifyMessage(workerCallMessage(call), raw.signature);
  if (!ethers.isAddress(caller)) throw new Error('Invalid request signer.');
  const { expiresAt: _expiry, ...operation } = call;
  return { call, caller, fingerprint: digest(operation) };
}
function BufferByteLength(value) { return new TextEncoder().encode(value).length; }

/**
 * A batch of shots in one paid video job: one funding, one run, one delivery for a production. At most
 * as many shots as one delivery may carry, each a prompt, the frame's bytes and its render settings.
 * A batch is held to the rendering offer it was bought under: every shot at the offer's settings, with
 * only the four settings an offer states, and the whole batch checked before any shot renders. The
 * provider renders the shots in order and delivers the clips in that order, with each shot's status.
 */
export const MAX_BATCH_SHOTS = 12;
const SHOT_KEYS = ['prompt', 'image_base64', 'params'];
export const SHOT_PARAMS = Object.freeze(['width', 'height', 'num_frames', 'num_inference_steps']);
export function videoBatch(input, settings) {
  if (typeof settings !== 'string' || !settings) throw new Error('Shots are rendered only under a rendering offer.');
  const shots = input?.shots;
  if (!Array.isArray(shots) || !shots.length || shots.length > MAX_BATCH_SHOTS) throw new Error(`Send between 1 and ${MAX_BATCH_SHOTS} shots in one job.`);
  for (const shot of shots) {
    if (!shot || typeof shot !== 'object' || Array.isArray(shot) || Object.keys(shot).some(key => !SHOT_KEYS.includes(key))) throw new Error('Each shot is a prompt, a frame and its settings.');
    if (typeof shot.prompt !== 'string' || !shot.prompt.trim() || shot.prompt.length > 2000) throw new Error('Each shot needs a motion prompt under 2,000 characters.');
    if (typeof shot.image_base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(shot.image_base64)) throw new Error('Each shot needs its frame as image bytes.');
    if (!shot.params || typeof shot.params !== 'object' || Array.isArray(shot.params)) throw new Error('Each shot needs its render settings.');
    if (Object.keys(shot.params).some(key => !SHOT_PARAMS.includes(key))) throw new Error('A shot states only its size, frames and steps.');
    let stated;
    try { stated = shotSettings(shot.params); } catch { throw new Error('Each shot needs its render settings.'); }
    if (stated !== settings) throw new Error(`Every shot renders at the offer's settings (${settings}).`);
  }
  return shots;
}

/** What a buyer sends as render settings, without the licence acceptance: only the provider's owner accepts a model's terms. */
export function remoteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return {};
  const { license_accepted: _buyerAcceptance, ...rest } = params;
  return rest;
}

const provenance = (message) => String(message || 'Not rendered.').replace(/(?:file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)[^\s'"]*/g, '…').slice(0, 200);
/**
 * Renders a batch under a rendering offer: refused whole, before any shot renders, when the provider's
 * owner has not accepted the model's terms in their own rendering defaults or a shot is off the offer;
 * then each shot rendered in turn, a failed shot leaving the others to render. Each shot comes back with
 * its status, and the clips that rendered come in the order of their shots. None rendered is a failure.
 */
export async function renderBatch({ input, offer, defaults }, render) {
  if (defaults?.license_accepted !== true) throw new Error('The provider has not accepted the MiniMax H3 terms for its rendering offer.');
  const shots = videoBatch(input, offer?.rendering?.settings);
  const artifacts = [], status = [];
  for (const [index, shot] of shots.entries()) {
    try {
      artifacts.push(await render({ type: 'produce', pipeline: 'video', mode: 'sota', prompt: shot.prompt,
        params: { ...shot.params, image_base64: shot.image_base64, guidance_scale: 1, license_accepted: true } }));
      status.push({ index, status: 'rendered' });
    } catch (error) { status.push({ index, status: 'failed', error: provenance(error?.message) }); }
  }
  if (!artifacts.length) throw new Error(`No shot rendered: ${status[0].error}`);
  return { text: `${artifacts.length} of ${shots.length} clip(s) rendered, in the order of the shots asked.`, artifacts, shots: status };
}

// Remote callers supply values, never file paths, URLs, arbitrary IPC names or credentials.
export function validateWorkerInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Missing worker inputs.');
  const walk = (value, depth = 0) => {
    if (depth > 12) throw new Error('Worker inputs are too deeply nested.');
    if (typeof value === 'string' && /(?:file:|https?:\/\/|bonzai-blob:|(?:^|\s)(?:\/Users\/|\/home\/|[a-z]:\\))/i.test(value)) throw new Error('Send media bytes, not private paths or external URLs.');
    if (typeof value === 'string' && /^(?:[\/\\]|[a-z]:[\/\\]|~[\/\\]|\.{1,2}[\/\\])/i.test(value.trim())) throw new Error('Remote inputs cannot reference local files.');
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
      if (/(?:path|url|secret|credential|api.?key|access.?token|dataset|base_model|__proto__|constructor|prototype)/i.test(key)) throw new Error('This input requires local owner configuration.');
      const limits = { width: 2048, height: 2048, steps: 100, num_inference_steps: 100, duration: 600, max_tokens: 8192, batch_size: 1, num_images_per_prompt: 1 };
      if (Object.hasOwn(limits, key) && (typeof child !== 'number' || !Number.isFinite(child) || child <= 0 || child > limits[key])) throw new Error('Generation parameters exceed worker limits.');
      walk(child, depth + 1);
    }
  };
  walk(input);
  return input;
}
