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
