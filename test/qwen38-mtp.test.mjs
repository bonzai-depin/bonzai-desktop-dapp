import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLLM, LLM_BASE_MODELS } from '../src/skills/flagship.js';
import { preferredModelFilename, selectPreferredModel, migrateModelPreference } from '../src/config/modelDefaults.js';
// Qwen3.8 LOW stays in the catalog and keeps its runtime profile after Inkling 2 Mini became the default.
const LOW_ID = 'qwen3_8_27b_low', LOW_TIER = 'q4';
const LOW_FILENAME = 'qwen3.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-low-mtp-iq4_xs.gguf';
import { buildArgs } from '../src/services/llamaServer.manager.js';
import { qwen38ContextPlan } from '../src/main/modelContext.js';

test('an explicit non-speculative fallback overrides inherited MTP and external draft settings',()=>{
 const model=resolveLLM(LOW_ID, LOW_TIER);
 const args=buildArgs({...model,specType:'none',draftPath:'/models/draft.gguf',modelPath:'/models/model.gguf',port:8080,parallelSlots:2,mmprojPath:'/models/vision.gguf'});
 assert.equal(args[args.indexOf('--spec-type')+1],'none');
 assert.equal(args[args.indexOf('-np')+1],'2');
 assert.ok(args.includes('--mmproj'));
 assert.ok(!args.includes('--spec-draft-n-max'));assert.ok(!args.includes('-md'));
});

test('the LOW model keeps embedded MTP and its 32K ceiling', () => {
  for (const [id, tier] of [[LOW_ID, LOW_TIER]]) {
    const model = resolveLLM(id, tier);
    assert.equal(model.filename, LOW_FILENAME);
    assert.match(model.url, /DavidAU\/.*\/resolve\/[0-9a-f]{40}\/.*-LOW-MTP-IQ4_XS.gguf$/);
    // Its published bytes rounded up to the next hundredth of a GB, never below them (review 36).
    assert.equal(model.filesizeBytes, 15.31e9);
    assert.equal(model.mtp, true);
    assert.equal(model.context, 32768);
    const args = buildArgs({ ...model, ctxSize: model.context, modelPath: '/models/' + model.filename, port: 8080, parallelSlots: 4 });
    const value = flag => args[args.indexOf(flag) + 1];
    assert.equal(value('--spec-type'), 'draft-mtp');
    assert.equal(value('--spec-draft-n-max'), '2');
    assert.equal(value('-np'), '1');
    assert.equal(value('-c'), '32768');
    assert.ok(!args.includes('-md'));
    assert.ok(!args.includes('--mmproj'));
  }
});

test('all offered tiers include MTP and legacy preferences migrate without changing unrelated selections', () => {
  for (const tier of Object.keys(LLM_BASE_MODELS.qwen3_8_27b.tiers)) {
    const model = resolveLLM('qwen3_8_27b', tier);
    assert.match(model.filename, /-mtp-/);
    assert.equal(model.filename, model.filename.toLowerCase());
    assert.equal(model.specType, 'draft-mtp');
    assert.equal(model.draftModel, null);
  }
  assert.equal(migrateModelPreference('qwen3.8-27b-ud-q4_k_xl.gguf'), LOW_FILENAME);
  assert.equal(migrateModelPreference('qwen3.8-27b-ud-q2_k_xl.gguf'), resolveLLM('qwen3_8_27b', 'q2').filename);
  assert.equal(migrateModelPreference('custom.gguf'), 'custom.gguf');
});

test('new Q4 weight size is accounted for on 32 GiB Apple Silicon', () => {
  const model = { ...resolveLLM(LOW_ID, LOW_TIER), kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' };
  const plan = qwen38ContextPlan(model, { ram: 32 * 1024 ** 3 }, { platform: 'darwin', arch: 'arm64' });
  assert.equal(plan.weights, 15.31e9);
  assert.ok(plan.context === 32768);
});

test('LOW filename stays capped at 32K even for callers requesting the native context',()=>{
 const model={...resolveLLM(LOW_ID, LOW_TIER),context:262144};
 const plan=qwen38ContextPlan(model,{ram:128*1024**3},{platform:'darwin',arch:'arm64'});
 assert.equal(plan.context,32768);
 assert.equal(migrateModelPreference(resolveLLM('qwen3_8_27b','q4').filename),LOW_FILENAME);
});

