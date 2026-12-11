import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { LLM_BASE_MODELS, resolveLLM } from '../src/skills/flagship.js';
import { EMBEDDING_MODEL } from '../src/shared/embeddingModel.js';
import { LLM_HUB_REVISIONS, hubFileUrl } from '../src/shared/hubRevisions.js';

// A language model is downloaded at a commit, never from a moving branch: a branch can serve other bytes under the
// catalog's file name, or none, and the owner's download then fails or holds something the catalog never named.
const root = new URL('..', import.meta.url).pathname;
const pinned = /^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/([0-9a-f]{40})\/(.+)$/;
const atItsCommit = (url, label) => {
  const match = String(url).match(pinned);
  assert.ok(match, `${label}: ${url} is not at a commit`);
  assert.equal(match[2], LLM_HUB_REVISIONS[match[1]], `${label}: ${match[1]} is not at its pinned commit`);
  return match;
};

test('every language model of the catalog, its projector and its draft, is downloaded at its pinned commit', () => {
  for (const [key, model] of Object.entries(LLM_BASE_MODELS)) for (const tier of Object.keys(model.tiers)) {
    const resolved = resolveLLM(key, tier);
    const [, repo, , file] = atItsCommit(resolved.url, `${key}.${tier}`);
    assert.equal(repo, model.tiers[tier].repo);
    assert.equal(file, model.tiers[tier].file);
    if (resolved.mmprojUrl) atItsCommit(resolved.mmprojUrl, `${key}.${tier} projector`);
    if (resolved.draftUrl) atItsCommit(resolved.draftUrl, `${key}.${tier} draft`);
  }
  atItsCommit(EMBEDDING_MODEL.url, 'embedding model');
});

test('the table pins each repository once, at a full commit, and refuses one it does not list', () => {
  for (const [repo, revision] of Object.entries(LLM_HUB_REVISIONS)) assert.match(revision, /^[0-9a-f]{40}$/, repo);
  assert.equal(hubFileUrl('unsloth/Qwen3-1.7B-GGUF', 'a.gguf'), `https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/${LLM_HUB_REVISIONS['unsloth/Qwen3-1.7B-GGUF']}/a.gguf`);
  assert.throws(() => hubFileUrl('someone/unlisted-GGUF', 'a.gguf'), /no pinned commit/);
});

// No Hugging Face file in the app's code comes from a branch: a language model's through this table, a media model's
// through the server's own (diffuser.py, HUB_REVISIONS), which pins its URLs before it downloads them.
test('no Hugging Face URL in the app code names a branch, unless the server pins its repository', () => {
  const server = readFileSync(join(root, 'src/server/diffuser.py'), 'utf8');
  const serverPins = new Set([...server.slice(server.indexOf('HUB_REVISIONS = {')).split('\n}')[0].matchAll(/"([^"]+\/[^"]+)":\s*"[0-9a-f]{40}"/g)].map((m) => m[1]));
  const files = [];
  const walk = (dir) => { for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (!['server', 'contracts', 'abi'].includes(name)) walk(path); }
    else if (/\.(js|mjs|ts|vue)$/.test(name)) files.push(path);
  } };
  walk(join(root, 'src'));
  const branches = [];
  for (const path of files) for (const match of readFileSync(path, 'utf8').matchAll(/huggingface\.co\/([^/'"`\s]+\/[^/'"`\s]+)\/resolve\/main\//g)) {
    if (!serverPins.has(match[1])) branches.push(`${relative(root, path)}: ${match[1]}`);
  }
  assert.deepEqual(branches, []);
});

// Two repositories keep their Q4 parts in a folder; the catalog named them at the top, where nothing answers.
test('a model whose parts sit in a folder is downloaded from that folder and kept under its own name', () => {
  for (const [key, folder] of [['kimi_k2_5', 'UD-Q4_K_XL/'], ['minimax_m2_5', 'UD-Q4_K_XL/']]) {
    const resolved = resolveLLM(key, 'q4');
    assert.ok(atItsCommit(resolved.url, key)[3].startsWith(folder), key);
    assert.ok(!resolved.filename.includes('/'), key);
    assert.equal(resolved.filename, resolved.filename.toLowerCase());
  }
});

// The pinned listing, as recorded from one model-info request per repository: each file the catalog names, every part.
const listing = JSON.parse(readFileSync(new URL('./fixtures/llm-pinned-files.json', import.meta.url), 'utf8')).repos;
const partsOf = (file) => {
  const match = file.match(/^(.+)-(\d{5})-of-(\d{5})(\.gguf)$/i);
  return match ? Array.from({ length: Number(match[3]) }, (_, index) => `${match[1]}-${String(index + 1).padStart(5, '0')}-of-${match[3]}${match[4]}`) : [file];
};

test('the recorded listing is the one of each pinned commit', () => {
  assert.deepEqual(Object.keys(listing).sort(), Object.keys(LLM_HUB_REVISIONS).sort());
  for (const [repo, { revision }] of Object.entries(listing)) assert.equal(revision, LLM_HUB_REVISIONS[repo], repo);
});

// A tier whose file is not in its repository at the pinned commit can only fail its download.
test('every tier and projector names files its repository holds at the pinned commit', () => {
  for (const [key, model] of Object.entries(LLM_BASE_MODELS)) {
    const specs = [...Object.entries(model.tiers), ...(model.mmprojSpec ? [['projector', model.mmprojSpec]] : [])];
    for (const [tier, spec] of specs) for (const part of partsOf(spec.file)) {
      assert.ok(part in (listing[spec.repo]?.files || {}), `${key}.${tier}: ${spec.repo}/${part} is not in the pinned listing`);
    }
  }
  assert.equal(listing['nomic-ai/nomic-embed-text-v1.5-GGUF'].files[EMBEDDING_MODEL.publishedFilename], EMBEDDING_MODEL.sizeBytes);
});

// The size is what the space check and the memory fit read: a catalog figure under the real one lets a download start
// on a disk that cannot hold it, and 2% of a 246 GB model is 5 GB (review 36). Each tier and projector says its parts'
// published bytes rounded up to the next hundredth of a GB: never below them, and less than 0.01 GB above.
test('every tier and projector says the published bytes of all its parts, rounded up to 0.01 GB', () => {
  for (const [key, model] of Object.entries(LLM_BASE_MODELS)) {
    const specs = [...Object.keys(model.tiers).map((tier) => [tier, model.tiers[tier], resolveLLM(key, tier).filesizeBytes]),
      ...(model.mmprojSpec ? [['projector', model.mmprojSpec, resolveLLM(key, Object.keys(model.tiers)[0]).mmprojBytes]] : [])];
    for (const [tier, spec, said] of specs) {
      const bytes = partsOf(spec.file).reduce((sum, part) => sum + listing[spec.repo].files[part], 0);
      const where = `${key}.${tier}: ${spec.size} GB in the catalog, ${bytes} bytes published`;
      assert.ok(said >= bytes, `${where}: never below`);
      assert.ok(said < bytes + 0.01e9, `${where}: less than 0.01 GB above`);
      assert.equal(spec.size, Math.round(spec.size * 100) / 100, `${where}: two decimals`);
    }
  }
});

// DeepSeek V4 Flash publishes no Q2: its light tier is the Q3_K_M, named so wherever it shows, under the same key.
test('the DeepSeek V4 Flash light tier is the published Q3_K_M, and a choice saved under the old name finds it', async () => {
  const { migrateModelPreference, selectPreferredModel } = await import('../src/config/modelDefaults.js');
  const light = resolveLLM('qwen3_5_9b_deepseek_v4_flash', 'q2');
  assert.equal(light.filename, 'qwen3.5-9b-deepseek-v4-flash-q3_k_m.gguf');
  assert.match(light.name, /Q3_K_M$/);
  assert.doesNotMatch(`${light.name} ${light.url}`, /Q2/);
  assert.equal(migrateModelPreference('qwen3.5-9b-deepseek-v4-flash-q2_k.gguf'), light.filename);
  assert.equal(selectPreferredModel([light], 'qwen3.5-9b-deepseek-v4-flash-q2_k.gguf'), light);
});

// Ornith's GGUF repositories declare their own licence on their cards (MIT, read at the pinned commits on 2026-12-11)
// and name no base model: the licence a tier links to is its own repository's, not a base repository under another
// owner's name.
test('an Ornith tier links to the licence its own repository declares', () => {
  for (const baseKey of ['ornith_1_0_9b', 'ornith_1_0_35b'])
    for (const tier of Object.keys(LLM_BASE_MODELS[baseKey].tiers)) {
      const model = resolveLLM(baseKey, tier);
      assert.equal(model.license, 'MIT', `${baseKey} ${tier}`);
      assert.equal(model.licenseUrl, `https://huggingface.co/${model.repo}`, `${baseKey} ${tier}`);
      assert.match(model.repo, /^ornith-ai\//);
    }
});
