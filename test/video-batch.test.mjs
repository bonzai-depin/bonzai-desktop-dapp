import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ethers } from 'ethers';
import { MAX_BATCH_SHOTS, videoBatch, validateWorkerInput, renderBatch, remoteParams, workerKey, workerGrantMessage, workerCallMessage } from '../src/services/agentWorkerProtocol.js';
import { serviceOffer } from '../src/services/agentServiceOffer.js';
import { createAgentWorkerHost } from '../src/main/agentWorkerHost.js';
import { createWorkerMedia } from '../src/main/agentWorkerMedia.js';
import { mediaHash } from '../src/main/agentWorkerHost.js';

// A production buys its shots left in one job: one funding, one run, one delivery. The provider
// renders the shots in order and delivers the clips in that order, which is how each lands at its shot.
const shot = (i) => ({ prompt: `Pan across scene ${i}`, image_base64: Buffer.from(`frame ${i}`).toString('base64'), params: { width: 512, height: 288, num_frames: 240, num_inference_steps: 8 } });
const SETTINGS = '512x288:240f:8s';
const offer = serviceOffer({ title: 'Shot rendering', outcome: 'Up to twelve shots rendered at these settings, delivered in order', price: '12.5', assets: [], rendering: { settings: SETTINGS, secondsPerShot: 95 } });

test('a batch is between one shot and what one delivery carries, each a prompt, a frame and its settings', () => {
  assert.equal(MAX_BATCH_SHOTS, 12, 'one delivery carries at most twelve files');
  assert.equal(videoBatch({ shots: [shot(1), shot(2)] }, SETTINGS).length, 2);
  assert.equal(videoBatch({ shots: Array.from({ length: 12 }, (_, i) => shot(i)) }, SETTINGS).length, 12);
  assert.throws(() => videoBatch({ shots: Array.from({ length: 13 }, (_, i) => shot(i)) }, SETTINGS), /between 1 and 12/);
  assert.throws(() => videoBatch({ shots: [] }, SETTINGS), /between 1 and 12/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), model: 'any' }] }, SETTINGS), /prompt, a frame and its settings/, 'a job cannot name its model');
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), image_base64: '/Users/me/frame.jpg' }] }, SETTINGS), /frame as image bytes/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), prompt: '' }] }, SETTINGS), /motion prompt/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), params: null }] }, SETTINGS), /render settings/);
  // The remote input rules hold inside a batch: no paths, no URLs.
  assert.ok(validateWorkerInput({ shots: [shot(1)] }));
  assert.throws(() => validateWorkerInput({ shots: [{ ...shot(1), prompt: 'see https://example.invalid/frame' }] }), /not private paths or external URLs/);
  assert.throws(() => validateWorkerInput({ shots: [{ ...shot(1), params: { ...shot(1).params, num_inference_steps: 500 } }] }), /worker limits/);
});

test('the clips of a batch are delivered in the order of the shots asked', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bonzai-video-batch-'));
  const blobs = { blobPath: (id, ext) => path.join(root, `${id}.${ext}`), async write(bytes, ext) { const id = mediaHash(bytes); await fs.writeFile(this.blobPath(id, ext), bytes); return { id }; } };
  const media = createWorkerMedia({ blobs, roots: [root] });
  try {
    const clips = [3, 1, 2].map((n) => Buffer.from(`clip of shot ${n}`));
    const result = await media.prepare({ text: '3 clip(s), in the order of the shots asked.', artifacts: clips.map((bytes) => ({ pipeline: 'video', payload: bytes.toString('base64'), meta: { payloadEncoding: 'base64' } })) }, {});
    assert.deepEqual(result.artifacts.map((a) => a.sha256), clips.map(mediaHash));
    assert.ok(result.artifacts.every((a) => a.pipeline === 'video'));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

// A batch is bought under a rendering offer that states its settings and the time a shot takes there.
// The price was set for that work: a shot asking for more frames, or for other settings, is more work
// than was paid for, and a buyer never accepts a model's terms on the provider's behalf.
test('a batch is held to its rendering offer: its settings, its four keys, every shot checked before any renders', async () => {
  assert.throws(() => videoBatch({ shots: [shot(1)] }), /only under a rendering offer/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), params: { ...shot(1).params, num_frames: 100000 } }] }, SETTINGS), /offer's settings/, 'frames are bounded by the offer');
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), params: { ...shot(1).params, guidance_scale: 9 } }] }, SETTINGS), /only its size, frames and steps/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), params: { ...shot(1).params, license_accepted: true } }] }, SETTINGS), /only its size, frames and steps/, 'a buyer cannot accept the terms');
  let rendered = 0;
  const render = async () => { rendered++; return { pipeline: 'video', payload: 'Y2xpcA==', meta: { payloadEncoding: 'base64' } }; };
  const off = { shots: [shot(1), shot(2), { ...shot(3), params: { ...shot(3).params, num_frames: 480 } }] };
  await assert.rejects(() => renderBatch({ input: off, offer, defaults: { license_accepted: true } }, render), /offer's settings/);
  assert.equal(rendered, 0, 'a shot off the offer refuses the batch before any shot renders');
  await assert.rejects(() => renderBatch({ input: { shots: [shot(1)] }, offer, defaults: {} }, render), /not accepted the MiniMax H3 terms/);
  await assert.rejects(() => renderBatch({ input: { shots: [shot(1)] }, offer: { ...offer, rendering: undefined }, defaults: { license_accepted: true } }, render), /only under a rendering offer/);
  assert.equal(rendered, 0);
  // What reaches the creation server: the offer's settings, the provider's acceptance, nothing else from the buyer.
  const sent = [];
  await renderBatch({ input: { shots: [shot(1)] }, offer, defaults: { license_accepted: true } }, async (action) => { sent.push(action); return render(); });
  assert.deepEqual(sent[0].params, { ...shot(1).params, image_base64: shot(1).image_base64, guidance_scale: 1, license_accepted: true });
  assert.equal(sent[0].mode, 'sota');
  // A single request outside a batch keeps the buyer's settings but never their acceptance.
  assert.deepEqual(remoteParams({ width: 512, license_accepted: true }), { width: 512 });
});

test("a failed shot leaves the others to render: the clips come with each shot's status", async () => {
  const render = async (action) => {
    if (action.prompt.endsWith('2')) throw new Error('Out of memory reading /Users/provider/models/h3.gguf');
    return { pipeline: 'video', payload: Buffer.from(`clip ${action.prompt}`).toString('base64'), meta: { payloadEncoding: 'base64' } };
  };
  const result = await renderBatch({ input: { shots: [shot(1), shot(2), shot(3)] }, offer, defaults: { license_accepted: true } }, render);
  assert.equal(result.artifacts.length, 2);
  assert.deepEqual(result.shots.map((s) => s.status), ['rendered', 'failed', 'rendered']);
  assert.ok(!result.shots[1].error.includes('/Users/'), 'a failure never tells the buyer where the provider keeps its files');
  await assert.rejects(() => renderBatch({ input: { shots: [shot(2)] }, offer, defaults: { license_accepted: true } }, render), /No shot rendered/);
  // Delivered, each rendered shot names its clip, so a clip lands at its own shot.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bonzai-video-batch-'));
  const blobs = { blobPath: (id, ext) => path.join(root, `${id}.${ext}`), async write(bytes, ext) { const id = mediaHash(bytes); await fs.writeFile(this.blobPath(id, ext), bytes); return { id }; } };
  try {
    const delivered = await createWorkerMedia({ blobs, roots: [root] }).prepare(result, {});
    assert.deepEqual(delivered.shots.map((s) => s.status), ['rendered', 'failed', 'rendered']);
    assert.equal(delivered.shots[0].sha256, mediaHash(Buffer.from(`clip ${shot(1).prompt}`)));
    assert.equal(delivered.shots[2].sha256, mediaHash(Buffer.from(`clip ${shot(3).prompt}`)));
    await assert.rejects(() => createWorkerMedia({ blobs, roots: [root] }).prepare({ ...result, shots: [{ status: 'rendered' }] }, {}), /do not match its clips/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('the provider refuses an off-offer batch before it records or charges anything', async () => {
  const owner = ethers.Wallet.createRandom(), state = new Map();
  let runs = 0;
  const grant = { version: 1, chainId: 4663, collection: ethers.Wallet.createRandom().address, tokenId: '1', epoch: '1',
    peerId: 'fixture-peer', expiresAt: Date.now() + 86400000, capabilities: ['video'], workflows: [], name: 'Rose', offer };
  const descriptor = { grant, signature: await owner.signMessage(workerGrantMessage(grant)) };
  const host = (defaults) => createAgentWorkerHost({ store: { get: (k, f) => state.get(k) ?? f, set: (k, v) => state.set(k, v) },
    mode: () => 'provider', peerId: () => grant.peerId, resolveIdentity: async () => ({ owner: owner.address, wallet: owner.address, epoch: '1' }),
    verifyJob: async () => {}, run: async () => { runs++; return { text: 'ok', artifacts: [] }; }, media: { prepare: async (v) => v } });
  const envelope = async (input, id = 'request') => {
    const call = { version: 1, action: 'execute', requestId: ethers.id(id), worker: workerKey(grant), expiresAt: Date.now() + 60000, capability: 'video', input };
    return { call, signature: await owner.signMessage(workerCallMessage(call)) };
  };
  const accepted = host();
  await accepted.publish(descriptor, { agentId: 'rose', defaults: { video: { license_accepted: true } } });
  await assert.rejects(async () => accepted.handle(await envelope({ shots: [shot(1), { ...shot(2), params: { ...shot(2).params, num_frames: 9000 } }] })), /offer's settings/);
  assert.equal(runs, 0);
  assert.equal(accepted.list().length, 0, 'nothing is recorded for a refused batch');
  assert.equal((await accepted.handle(await envelope({ shots: [shot(1)] }, 'ok'))).status, 'running');
  await accepted.publish(descriptor, { agentId: 'rose', defaults: {} });
  await assert.rejects(async () => accepted.handle(await envelope({ shots: [shot(1)] }, 'unaccepted')), /not accepted the MiniMax H3 terms/);
});
