import test from 'node:test';
import assert from 'node:assert/strict';
import { LLM_BASE_MODELS, listAllLLMs } from '../src/skills/flagship.js';
import { computeMemoryRequirements } from '../src/services/modelFit.service.js';
import { deviceFit } from '../src/services/company/workerModels.js';

// The memory shown for a model is the fit service's estimate, from what the model is: its file, the projector loaded
// beside it and the context's KV cache. A typed figure per tier drifted from both (21 tiers said less than their own
// download), and the estimate from the parameter count alone said less than a larger quant's file.
const catalog = listAllLLMs();

test('no tier carries a typed memory figure', () => {
  for (const [baseKey, model] of Object.entries(LLM_BASE_MODELS))
    for (const [tier, spec] of Object.entries(model.tiers)) assert.equal('vram' in spec, false, `${baseKey} ${tier}`);
  for (const model of catalog) assert.equal('vram' in model, false, model.key);
});

test('the memory shown for every tier is at least its file and its projector', () => {
  assert.ok(catalog.length > 100, 'every tier is read');
  for (const model of catalog) {
    assert.ok(model.filesizeBytes > 0, `${model.key}: its size is published`);
    const memory = computeMemoryRequirements(model);
    assert.equal(memory.modelWeightsBytes, model.filesizeBytes, `${model.key}: the file is the weights`);
    assert.ok(memory.memoryGB * 1e9 >= model.filesizeBytes + model.mmprojBytes,
      `${model.key}: ${memory.memoryGB} GB shown for a ${model.size} file`);
    assert.ok(memory.memory >= memory.vram, `${model.key}: a GPU never holds more than the whole model`);
  }
});

test('the projector and the context are counted', () => {
  const vision = catalog.find(model => model.mmprojBytes > 0);
  assert.ok(vision, 'a multimodal tier is in the catalog');
  const without = computeMemoryRequirements({ ...vision, mmprojBytes: 0 });
  assert.ok(Math.abs(computeMemoryRequirements(vision).memory - without.memory - vision.mmprojBytes * 1.1) < 1, 'the projector, with the working overhead');
  const dense = catalog.find(model => !model.isMoE && model.context >= 8192);
  assert.ok(computeMemoryRequirements(dense, { contextSize: 8192 }).memory > computeMemoryRequirements(dense, { contextSize: 2048 }).memory, 'a longer context takes more');
});

test('a team\'s fit reads the same estimate', () => {
  const unified = { memBudget: 512e9, vram: 0, platform: 'darwin', gpu: 'Apple M3 Ultra' };
  const discrete = { memBudget: 512e9, vram: 48 * 1024, platform: 'linux', gpu: 'NVIDIA RTX' };
  const dense = catalog.find(model => !model.isMoE);
  const moe = catalog.find(model => model.isMoE);
  assert.equal(deviceFit(dense, discrete).memory.vram, computeMemoryRequirements(dense).memory, 'a dense model is held whole');
  assert.equal(deviceFit(moe, unified).memory.vram, computeMemoryRequirements(moe).memory, 'shared memory holds a MoE whole');
  assert.equal(deviceFit(moe, discrete).memory.vram, computeMemoryRequirements(moe).vram, 'a dedicated GPU holds its active part');
});
