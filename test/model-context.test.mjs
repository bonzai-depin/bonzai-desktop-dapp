import test from 'node:test';
import assert from 'node:assert/strict';
import { qwen38ContextPlan, generalContextPlan, kvCacheShare, completionBudget } from '../src/main/modelContext.js';
const model = { filename: 'qwen3.8-27b-ud-q4_k_xl.gguf', filesizeBytes: 17.6e9, context: 65536, kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' };
test('Qwen 3.8 Q4 fits 64K with Q8 KV on a 32 GiB Apple Silicon Mac, even when free memory is low', () => {
  for (const vram of [0, 32768]) {
    const plan = qwen38ContextPlan(model, { ram: 32 * 1024 ** 3, ramAvailable: 200 * 1024 ** 2, vram }, { platform: 'darwin', arch: 'arm64' });
    assert.equal(plan.context, 65536);
    assert.equal(plan.kvBytesPerToken, 34816);
    assert.equal(plan.unified, true);
  }
});
test('larger quantizations do not inherit the Q4 capacity and non-Qwen models retain their estimator', () => {
  assert.ok(qwen38ContextPlan({ ...model, filesizeBytes: 31.5e9 }, { ram: 32 * 1024 ** 3 }, { platform: 'darwin', arch: 'arm64' }).context < 8192);
  assert.equal(qwen38ContextPlan({ filename: 'llama.gguf' }, {}), null);
});
test('full precision KV is budgeted honestly and context never exceeds a lower user cap', () => {
  const system = { ram: 32 * 1024 ** 3 };
  const options = { platform: 'darwin', arch: 'arm64' };
  assert.equal(qwen38ContextPlan({ ...model, kvCacheTypeV: 'f16' }, system, options).context, 32768);
  assert.equal(qwen38ContextPlan({ ...model, context: 8192 }, system, options).context, 8192);
});
test('completion preflight reserves output against loaded context, not advertised model maximum', () => {
  assert.equal(completionBudget(65536, 20000, 16384).maxTokens, 16384);
  assert.equal(completionBudget(16384, 10000, 16384).maxTokens, 6128);
  assert.throws(() => completionBudget(8192, 8000, 16384), /loaded model has 8,192/);
});

// The 3D workspace loads its model with a q8_0 cache and asks for 32K. A level's prompt alone is about 12K tokens: in
// the 16K the estimate allowed, a scene had under 4K to be written in and was cut, carried on and retried for minutes.
const inkling = { filename: 'inkling-2-mini-ud-q4_k_xl.gguf', filesizeBytes: 17.63e9, parameters: 26.2e9, activeParameters: 5.4e9, isMoE: true, context: 32768 };
const mac32 = { ram: 32 * 1024 ** 3, ramAvailable: 300 * 1024 ** 2, vram: 0 };
test('a model loaded with a q8_0 cache is given the context its memory holds, not half of it', () => {
  const asLoadedBy3D = generalContextPlan({ ...inkling, kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' }, mac32, { platform: 'darwin' });
  const counted16Bit = generalContextPlan(inkling, mac32, { platform: 'darwin' });
  assert.equal(counted16Bit.context, 16384, 'what the same memory holds of a 16-bit cache');
  assert.equal(asLoadedBy3D.context, 32768);
  // The same memory is set aside either way: only what a token costs in it differs.
  assert.equal(asLoadedBy3D.availableForKvGB, counted16Bit.availableForKvGB);
  assert.equal(asLoadedBy3D.kvBytesPerToken, Math.round(counted16Bit.kvBytesPerToken * 34 / 64));
  assert.ok(asLoadedBy3D.capacity >= 32768 && asLoadedBy3D.context * asLoadedBy3D.kvBytesPerToken <= asLoadedBy3D.availableForKvGB * 0.85 * 1e9, 'the cache of the chosen context fits the margin kept for it');
});
test('the context is never more than was asked for, nor more than the memory holds', () => {
  const q8 = { kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' };
  // Asked for less: less is given.
  assert.equal(generalContextPlan({ ...inkling, ...q8, context: 8192 }, mac32, { platform: 'darwin' }).context, 8192);
  // A larger file leaves less for the cache, whatever its type.
  assert.ok(generalContextPlan({ ...inkling, ...q8, filesizeBytes: 19.5e9 }, mac32, { platform: 'darwin' }).context < 16384);
  // Weights that do not fit leave nothing: the smallest context, never a guess upward.
  assert.equal(generalContextPlan({ ...inkling, ...q8, filesizeBytes: 22.87e9 }, mac32, { platform: 'darwin' }).context, 512);
  // A discrete card is budgeted from its own memory and from free RAM, not from the total.
  const card = generalContextPlan({ ...inkling, ...q8, filesizeBytes: 9.14e9 }, { ram: 64 * 1024 ** 3, ramAvailable: 40 * 1024 ** 3, vram: 16 * 1024 }, { platform: 'linux' });
  assert.equal(card.unified, false);
  assert.ok(card.memBudgetGB <= 16 * 0.8 + 1e-9);
});
test('only a cache type that is known to be smaller counts as smaller', () => {
  assert.equal(kvCacheShare({ kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' }), 34 / 64);
  assert.equal(kvCacheShare({ kvCacheTypeK: 'q8_0' }), (34 / 64 + 1) / 2, 'half the cache quantized is half the saving');
  assert.equal(kvCacheShare({}), 1);
  assert.equal(kvCacheShare({ kvCacheTypeK: 'something-new', kvCacheTypeV: 'f16' }), 1);
});
