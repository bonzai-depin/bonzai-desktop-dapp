import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAX_BATCH_SHOTS, videoBatch, validateWorkerInput } from '../src/services/agentWorkerProtocol.js';
import { createWorkerMedia } from '../src/main/agentWorkerMedia.js';
import { mediaHash } from '../src/main/agentWorkerHost.js';

// A production buys its shots left in one job: one funding, one run, one delivery. The provider
// renders the shots in order and delivers the clips in that order, which is how each lands at its shot.
const shot = (i) => ({ prompt: `Pan across scene ${i}`, image_base64: Buffer.from(`frame ${i}`).toString('base64'), params: { width: 512, height: 288, num_frames: 240, num_inference_steps: 8 } });

test('a batch is between one shot and what one delivery carries, each a prompt, a frame and its settings', () => {
  assert.equal(MAX_BATCH_SHOTS, 12, 'one delivery carries at most twelve files');
  assert.equal(videoBatch({ shots: [shot(1), shot(2)] }).length, 2);
  assert.equal(videoBatch({ shots: Array.from({ length: 12 }, (_, i) => shot(i)) }).length, 12);
  assert.throws(() => videoBatch({ shots: Array.from({ length: 13 }, (_, i) => shot(i)) }), /between 1 and 12/);
  assert.throws(() => videoBatch({ shots: [] }), /between 1 and 12/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), model: 'any' }] }), /prompt, a frame and its settings/, 'a job cannot name its model');
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), image_base64: '/Users/me/frame.jpg' }] }), /frame as image bytes/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), prompt: '' }] }), /motion prompt/);
  assert.throws(() => videoBatch({ shots: [{ ...shot(1), params: null }] }), /render settings/);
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
