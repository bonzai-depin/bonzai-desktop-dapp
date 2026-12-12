import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLLM, listAllLLMs, LLM_BASE_MODELS } from '../src/skills/flagship.js';
import { LLM_HUB_REVISIONS } from '../src/shared/hubRevisions.js';
import { DEFAULT_LLM_ID, DEFAULT_LLM_TIER, DEFAULT_LLM_FILENAME, DEFAULT_3D_LLM_ID, DEFAULT_3D_LLM_TIER, DEFAULT_3D_LLM_TIERS, DEFAULT_3D_LLM_FILENAME, preferredModelFilename, selectPreferredModel } from '../src/config/modelDefaults.js';
import { pick3dLlmTier, recommendFirstRunModel } from '../src/services/modelRecommendation.js';
import { buildArgs, thinkingKwargs, thinkingRequest, createReasoningJoiner, THINKING_OFF_BUDGET } from '../src/services/llamaServer.manager.js';
import { isInkling2, INKLING2_RUNTIME, inkling2Runtime, VISION_REVIEW_CONTEXT, generalContextPlan } from '../src/main/modelContext.js';
import { readFileSync } from 'node:fs';
import { visualReviewPrompt } from '../src/components/gen3d/visualQuality.js';

const mac = gib => ({ platform: 'darwin', gpu: 'Apple M4 Max', memBudget: gib * 1024 ** 3 * 0.7 });
const value = (args, flag) => args[args.indexOf(flag) + 1];

test('each quant downloads the mainline llama.cpp layout and is stored as a loadable lowercase .gguf', () => {
  assert.deepEqual(Object.keys(LLM_BASE_MODELS.inkling_2_mini.tiers), ['q2', 'q4', 'q8']);
  for (const [tier, quant, bytes] of [['q2', 'Q2_K_XL', 9.14e9], ['q4', 'Q4_K_XL', 17.63e9], ['q8', 'Q8_K_XL', 22.87e9]]) {
    const model = resolveLLM('inkling_2_mini', tier);
    // The root files of the repository use a layout mainline llama.cpp cannot read.
    assert.equal(model.url, `https://huggingface.co/unsloth/Inkling-2-Mini-GGUF/resolve/${LLM_HUB_REVISIONS['unsloth/Inkling-2-Mini-GGUF']}/Mainline_Support/Inkling-2-Mini-UD-${quant}.gguf_file`);
    assert.equal(model.filename, `inkling-2-mini-ud-${quant.toLowerCase()}.gguf`);
    assert.equal(model.filesizeBytes, bytes);
    assert.equal(model.isMoE, true);
    assert.equal(model.license, 'Apache-2.0');
    assert.ok(isInkling2(model.filename));
  }
});

test('chat starts on Q2_K_XL and keeps an explicit choice', () => {
  const model = resolveLLM(DEFAULT_LLM_ID, DEFAULT_LLM_TIER);
  assert.equal(model.filename, DEFAULT_LLM_FILENAME);
  assert.equal(model.filename, 'inkling-2-mini-ud-q2_k_xl.gguf');
  assert.equal(preferredModelFilename({ getItem: () => null }), model.filename);
  assert.equal(preferredModelFilename({ getItem: key => key.endsWith('.default') ? DEFAULT_LLM_FILENAME : 'custom-local.gguf' }), 'custom-local.gguf');
  const other = resolveLLM('qwen3_5_9b', 'q4');
  assert.equal(selectPreferredModel([other, model]), model);
  assert.equal(selectPreferredModel([other, model], other.filename), other);
});

test('3D picks the best quant the device fits and falls back to the chat file', () => {
  const models = listAllLLMs();
  assert.equal(DEFAULT_3D_LLM_ID, 'inkling_2_mini');
  assert.deepEqual([...DEFAULT_3D_LLM_TIERS], ['q8', 'q4', 'q2']);
  assert.equal(resolveLLM(DEFAULT_3D_LLM_ID, DEFAULT_3D_LLM_TIER).filename, DEFAULT_3D_LLM_FILENAME);
  assert.equal(DEFAULT_3D_LLM_FILENAME, DEFAULT_LLM_FILENAME, 'unknown hardware reuses the chat download');
  assert.equal(pick3dLlmTier(models, null), 'q2');
  assert.equal(pick3dLlmTier(models, {}), 'q2');
  assert.equal(pick3dLlmTier(models, mac(8)), 'q2', 'nothing fits: smallest quant, never a larger one');
  assert.equal(pick3dLlmTier(models, mac(16)), 'q2');
  assert.equal(pick3dLlmTier(models, mac(24)), 'q2');
  assert.equal(pick3dLlmTier(models, mac(32)), 'q4');
  assert.equal(pick3dLlmTier(models, mac(48)), 'q8');
  // Discrete GPUs report VRAM in MiB; the weights must fit the card.
  const pc = vramMiB => ({ platform: 'win32', gpu: 'NVIDIA GeForce RTX', vram: vramMiB, memBudget: 64 * 1024 ** 3 * 0.8 });
  assert.equal(pick3dLlmTier(models, pc(12 * 1024)), 'q2');
  assert.equal(pick3dLlmTier(models, pc(24 * 1024)), 'q4');
  assert.equal(pick3dLlmTier(models, pc(32 * 1024)), 'q8');
});

test('onboarding recommends the chat default only where it fits', () => {
  const models = listAllLLMs();
  assert.equal(recommendFirstRunModel(models, mac(32)).model.filename, DEFAULT_LLM_FILENAME);
  assert.equal(recommendFirstRunModel(models, mac(16)).model.filename, DEFAULT_LLM_FILENAME);
  assert.equal(recommendFirstRunModel(models, mac(8)).model.baseKey, 'qwen3_5_4b');
});

test('llama-server launches with the recommended sampling and reasoning-effort control', () => {
  const model = { ...resolveLLM('inkling_2_mini', 'q2'), ...INKLING2_RUNTIME };
  const args = buildArgs({ ...model, modelPath: '/models/' + model.filename, port: 8080, ctxSize: 32768 });
  assert.equal(value(args, '--temp'), '1');
  assert.equal(value(args, '--top-p'), '1');
  assert.equal(value(args, '--top-k'), '0');
  assert.equal(value(args, '--min-p'), '0');
  assert.equal(value(args, '--reasoning-format'), 'auto');
  assert.deepEqual(JSON.parse(value(args, '--chat-template-kwargs')), { enable_thinking: false, reasoning_effort: 'none' });
  assert.ok(!args.includes('--spec-type') && !args.includes('-md') && !args.includes('--mmproj'));
  assert.deepEqual(thinkingKwargs(true, model), { enable_thinking: true, reasoning_effort: 'high' });
  // Other templates give reasoning_effort a different meaning and must not receive it.
  const qwen = buildArgs({ ...resolveLLM('qwen3_5_9b', 'q4'), modelPath: '/models/q.gguf', port: 8080 });
  assert.deepEqual(JSON.parse(value(qwen, '--chat-template-kwargs')), { enable_thinking: false });
  assert.equal(value(qwen, '--reasoning-format'), 'none');
  assert.ok(!qwen.includes('--temp') && !qwen.includes('--top-k'));
});

test('thinking off bounds reasoning so the answer always arrives', () => {
  // Inkling 2 reasons even at effort 0. Unbounded, a 3D build spent its whole
  // output on hidden reasoning; with a zero budget it reopened empty reasoning
  // blocks until the limit. Both returned no code. A short budget avoids both.
  const model = { ...INKLING2_RUNTIME };
  const off = { chat_template_kwargs: { enable_thinking: false, reasoning_effort: 'none' }, thinking_budget_tokens: THINKING_OFF_BUDGET };
  assert.ok(THINKING_OFF_BUDGET > 0 && THINKING_OFF_BUDGET <= 256);
  assert.deepEqual(thinkingRequest(false, model), off);
  assert.deepEqual(thinkingRequest(undefined, model), off, 'a request with no choice follows the model default, which is off');
  // The budget is per request so the reasoning toggle can still turn thinking on.
  assert.deepEqual(thinkingRequest(true, model), { chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'high' } });
  assert.deepEqual(thinkingRequest(undefined, { ...model, enableThinking: true }), { chat_template_kwargs: { enable_thinking: true, reasoning_effort: 'high' } });
  assert.ok(!buildArgs({ modelPath: '/m/inkling-2-mini-ud-q2_k_xl.gguf', port: 3002, ...model }).includes('--reasoning-budget'));
  // Other models keep their existing request shape.
  assert.deepEqual(thinkingRequest(false, {}), { chat_template_kwargs: { enable_thinking: false } });
  assert.deepEqual(thinkingRequest(undefined, {}), {});
});

test('the budgeted preamble is not shown when thinking is off', () => {
  const hidden = createReasoningJoiner({ reasoningFormat: 'auto' }, { discard: true });
  assert.equal(hidden.push('orienting', '') + hidden.push('', 'answer') + hidden.close(), 'answer');
});

test('split reasoning is returned inside think tags so it never mixes into the answer', () => {
  const split = createReasoningJoiner({ reasoningFormat: 'auto' });
  assert.equal(split.push('plan', '') + split.push(' more', '') + split.push('', 'answer') + split.push('', '!') + split.close(), '<think>plan more</think>answer!');
  const cut = createReasoningJoiner({ reasoningFormat: 'auto' });
  assert.equal(cut.push('unfinished') + cut.close(), '<think>unfinished</think>');
  const inline = createReasoningJoiner({ reasoningFormat: 'none' });
  assert.equal(inline.push('a', 'b') + inline.close(), 'ab');
  assert.equal(createReasoningJoiner(null).push(undefined, 'text'), 'text');
});

test('Inkling keeps flash attention and the 8-bit cache on every platform, a Mac included', () => {
  // Upstream Metal had no flash-attention kernel for Inkling's indexed bias: with flash attention
  // each attention pass ran on the CPU (6.5 tokens/s), and without it llama-server reserved a 4.9 GB
  // attention buffer at 32K that put Q4 into swap on a 32 GB Mac (2-3 tokens/s in a 3D run).
  // The bundled llama.cpp applies the bias inside Metal's kernels, so nothing is traded away.
  const asked = { filename: 'inkling-2-mini-ud-q4_k_xl.gguf', kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0' }; // what 3D asks for
  for (const platform of ['darwin', 'linux', 'win32']) {
    const model = { ...asked, ...inkling2Runtime(platform) };
    const args = buildArgs({ ...model, modelPath: '/m/' + model.filename, port: 1, ctxSize: 32768, flashAttention: model.flashAttention !== false });
    assert.equal(value(args, '-fa'), 'on', platform);
    assert.equal(value(args, '-ctk'), 'q8_0', platform);
    assert.equal(value(args, '-ctv'), 'q8_0', platform);
  }
  // The Mac binary is built with the patch that carries the kernel; without it the profile above is slow.
  const patch = readFileSync(new URL('../scripts/llama-patches/0001-metal-flash-attn-indexed-bias.patch', import.meta.url), 'utf8');
  assert.match(patch, /FC_flash_attn_ext_has_ibias/);
  assert.match(patch, /FC_flash_attn_ext_vec_has_ibias/);
  const marker = JSON.parse(readFileSync(new URL('../bin/macos-arm64/.llama-source.json', import.meta.url), 'utf8'));
  assert.ok(marker.patches?.some(entry => entry.name === '0001-metal-flash-attn-indexed-bias.patch'), 'the bundled Mac llama-server carries the patch');
  // Every load path takes the same profile, the company pool included.
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /isInkling2\(incomingFilename\)\) currentModel = \{ \.\.\.currentModel, \.\.\.inkling2Runtime\(\) \}/);
  const pool = readFileSync(new URL('../src/services/llamaServer.pool.js', import.meta.url), 'utf8');
  assert.match(pool, /"-fa", isInkling2\(path\.basename\(spec\.modelPath\)\) && inkling2Runtime\(\)\.flashAttention === false \? "off" : "on"/);
});

test('the 3D visual review fits the vision model\'s context with a long brief', () => {
  // A review of 5,156 tokens failed against a 4,096-token context and the scene went unreviewed.
  const brief = 'A walled harbour town at dusk with fishing boats, a lighthouse, market stalls and stone stairs. '.repeat(60);
  const prompt = visualReviewPrompt(brief, true, 'level') + '\nView: detail. This is one inspection angle of the same asset.';
  const textTokens = Math.ceil(prompt.length / 3); // a generous count: English runs nearer 4 characters a token
  const imageTokens = 2116; // the projector's cap
  const answer = 900; // the review's own output limit
  assert.ok(textTokens + imageTokens + answer <= VISION_REVIEW_CONTEXT, `${textTokens + imageTokens + answer} tokens`);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /ctxSize: VISION_REVIEW_CONTEXT,/);
});

test('Inkling Q4 keeps the 32K 3D asks for on a 32 GB Mac', () => {
  // Sized as a generic MoE of its size (100 KB a token at 16 bits), Q4 got 16K with a 16-bit cache,
  // and a level's prompt had to be cut. llama-server reports 32 KB a token for the 8 slots that
  // span the context, and 240 MB for the 40 that keep a 1,024-token window.
  assert.equal(INKLING2_RUNTIME.kvBytesPerToken16, 8 * 8 * 128 * 2 * 2);
  const system = { ram: 32 * 1024 ** 3, ramAvailable: 32 * 1024 ** 3 * .4, vram: 0 };
  const q4 = { ...resolveLLM('inkling_2_mini', 'q4'), context: 32768, kvCacheTypeK: 'q8_0', kvCacheTypeV: 'q8_0', ...inkling2Runtime('darwin') };
  assert.equal(generalContextPlan(q4, system, { platform: 'darwin' }).context, 32768);
  // Q8 does not fit beside its own weights there; 3D offers it only where it fits.
  const q8 = { ...resolveLLM('inkling_2_mini', 'q8'), context: 32768, ...inkling2Runtime('darwin') };
  assert.ok(generalContextPlan(q8, system, { platform: 'darwin' }).context < 4096);
});
