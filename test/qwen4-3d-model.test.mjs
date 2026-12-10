import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLLM, listAllLLMs } from '../src/skills/flagship.js';
import { LLM_HUB_REVISIONS } from '../src/shared/hubRevisions.js';
import { THREE_D_MODEL_OPTIONS, threeDModelOption, saved3dModelChoice, save3dModelChoice, THREE_D_MODEL_KEY } from '../src/config/modelDefaults.js';
import { pick3dModelChoice, offers3dModel } from '../src/services/modelRecommendation.js';
import { buildArgs } from '../src/services/llamaServer.manager.js';
import { isQwen4, QWEN4_RUNTIME } from '../src/main/modelContext.js';

const mac = gib => ({ platform: 'darwin', gpu: 'Apple M1 Max', memBudget: gib * 1024 ** 3 * 0.7 });
const value = (args, flag) => args[args.indexOf(flag) + 1];
const storage = (entries = {}) => ({ getItem: key => entries[key] ?? null, setItem: (key, value) => { entries[key] = value; }, entries });

test('Qwen4 35B-A3B downloads Unsloth UD-Q4_K_XL as its two published parts', () => {
  const model = resolveLLM('qwen4_35b_a3b', 'q4');
  assert.equal(model.url, `https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/${LLM_HUB_REVISIONS['unsloth/Qwen4-35B-A3B-GGUF']}/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf`);
  // Lowercase on disk; the first part names the model, and llama.cpp finds the second beside it.
  assert.equal(model.filename, 'qwen4-35b-a3b-ud-q4_k_xl-00001-of-00002.gguf');
  assert.equal(model.shards, 2);
  // Weights 24,719,106,144 bytes plus the Engram table 11,520,258,240 bytes.
  assert.equal(model.filesizeBytes, 36.24e9);
  assert.ok(isQwen4(model.filename));
  // Its MTP heads are built in: no separate draft model is fetched.
  assert.equal(model.specType, 'draft-mtp');
  assert.equal(model.mtp, true);
  assert.equal(model.draftModel, null);
});

test('Qwen4 starts with MTP and reads its Engram from disk, so 4-bit fits a 32 GB Mac', () => {
  const args = buildArgs({ modelPath: '/models/qwen4-35b-a3b-ud-q4_k_xl-00001-of-00002.gguf', port: 1, ...QWEN4_RUNTIME, parallelSlots: 4 });
  assert.equal(value(args, '--spec-type'), 'draft-mtp');
  // The publisher's measured best depth: three and four draft tokens were slower.
  assert.equal(value(args, '--spec-draft-n-max'), '2');
  assert.equal(value(args, '-np'), '1', 'MTP decoding runs one slot');
  assert.equal(value(args, '--load-mode'), 'mmap');
  assert.equal(value(args, '--lazy-mode'), 'on');
  assert.equal(value(args, '-ot'), 'per_layer_token_embd=CPU');
  assert.equal(value(args, '--temp'), '1');
  assert.equal(value(args, '--top-p'), '0.95');
  assert.equal(value(args, '--top-k'), '20');
  // Only the weights count toward memory.
  assert.equal(QWEN4_RUNTIME.residentParts, 1);
});

test('other models launch without the on-disk table flags', () => {
  const args = buildArgs({ modelPath: '/models/inkling-2-mini-ud-q2_k_xl.gguf', port: 1 });
  for (const flag of ['--load-mode', '--lazy-mode', '-ot']) assert.equal(args.includes(flag), false, flag);
});

test('a multi-part model is kept as its parts and loaded from the first, never joined byte for byte', () => {
  // llama.cpp cannot read parts joined end to end: each part carries its own header.
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /mergeGGUFParts|createWriteStream\(outputPath\)/);
  assert.match(main, /if \(existingParts\.length === multiPart\.totalParts\) return true;/);
  assert.match(main, /modelPath = multiPartModelPath\(multiPart\);/);
  assert.match(main, /residentModelBytes\(modelPath, currentModel\.residentParts \|\| 0\)/);
  assert.match(main, /if \(isQwen4\(incomingFilename\)\)/);
});

test('3D offers Inkling Q2, Inkling Q4, Inkling Q8 where it fits, and Qwen4, each a real catalogue entry', () => {
  assert.deepEqual(THREE_D_MODEL_OPTIONS.map(option => option.label), ['Inkling Q2', 'Inkling Q4', 'Inkling Q8', 'Qwen4']);
  const expected = { inkling_q2: 'inkling-2-mini-ud-q2_k_xl.gguf', inkling_q4: 'inkling-2-mini-ud-q4_k_xl.gguf', inkling_q8: 'inkling-2-mini-ud-q8_k_xl.gguf', qwen4: 'qwen4-35b-a3b-ud-q4_k_xl-00001-of-00002.gguf' };
  for (const option of THREE_D_MODEL_OPTIONS) assert.equal(resolveLLM(option.baseKey, option.tier)?.filename, expected[option.id], option.id);
});

test('3D keeps the owner\'s choice, and otherwise starts on the best Inkling quant that fits', () => {
  const models = listAllLLMs();
  assert.equal(pick3dModelChoice(models, null), 'inkling_q2');
  assert.equal(pick3dModelChoice(models, mac(16)), 'inkling_q2');
  assert.equal(pick3dModelChoice(models, mac(32)), 'inkling_q4');
  // A device that fits Q8 starts on it, and is offered it.
  assert.equal(pick3dModelChoice(models, mac(64)), 'inkling_q8');
  const q8 = threeDModelOption('inkling_q8');
  assert.equal(offers3dModel(q8, models, mac(64)), true);
  // Q8 is not offered where it does not fit, or before the device is known; a saved Q8 falls back.
  assert.equal(offers3dModel(q8, models, mac(32)), false);
  assert.equal(offers3dModel(q8, models, null), false);
  assert.equal(pick3dModelChoice(models, mac(32), 'inkling_q8'), 'inkling_q4');
  assert.equal(pick3dModelChoice(models, mac(64), 'inkling_q8'), 'inkling_q8');
  // Every other option is always offered.
  for (const id of ['inkling_q2', 'inkling_q4', 'qwen4']) assert.equal(offers3dModel(threeDModelOption(id), models, mac(16)), true, id);
  // Qwen4 is used only when chosen, whatever the device.
  assert.equal(pick3dModelChoice(models, mac(16), 'qwen4'), 'qwen4');
  assert.equal(pick3dModelChoice(models, mac(64), 'unknown'), 'inkling_q8');

  const saved = storage();
  assert.equal(saved3dModelChoice(saved), '');
  save3dModelChoice(saved, 'qwen4');
  assert.equal(saved.entries[THREE_D_MODEL_KEY], 'qwen4');
  assert.equal(saved3dModelChoice(saved), 'qwen4');
  save3dModelChoice(saved, 'not-a-model');
  assert.equal(saved3dModelChoice(saved), 'qwen4');
  assert.equal(saved3dModelChoice(storage({ [THREE_D_MODEL_KEY]: 'q8' })), '');
  assert.equal(threeDModelOption('qwen4').baseKey, 'qwen4_35b_a3b');
});

test('the selector is translated, with a hint per option', async () => {
  const { levelEditorMessages } = await import('../src/i18n/level-editor.js');
  for (const locale of ['en', 'fr']) {
    const messages = levelEditorMessages[locale].levelEditor;
    assert.ok(messages.model, locale);
    for (const option of THREE_D_MODEL_OPTIONS) assert.match(messages[`modelHint_${option.id}`], /\{size\}/, `${locale} ${option.id}`);
  }
});
