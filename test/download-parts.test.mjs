import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { knownDownloadPart, downloadPart } from '../src/utils/downloadParts.js';
import { downloadItems, downloadNeed, fileBytes, pinnedBytes, planRows } from '../src/utils/downloadPresentation.js';

// Every file and repository /pipelines/plan can list, read from the server's own plan builder.
const serverSources = () => Object.fromEntries(readdirSync('src/server').filter((file) => file.endsWith('.py')).map((file) => [file, readFileSync(`src/server/${file}`, 'utf8')]));
function plannedNames(server = serverSources()) {
  const all = Object.values(server).join('\n');
  const constant = (name) => all.match(new RegExp(`^${name}\\s*=\\s*f?"([^"]+)"`, 'm'))?.[1];
  const diffuser = server['diffuser.py'];
  const body = diffuser.slice(diffuser.indexOf('def _plan_for('), diffuser.indexOf('raise ValueError(f"Unknown pipeline'));
  const helpers = [...body.matchAll(/(_\w+_entry)\(\)/g)].map(([, name]) => diffuser.slice(diffuser.indexOf(`def ${name}(`)).split('\ndef ')[0]);
  const names = new Set();
  const add = (ident) => {
    if (ident === 'LLM_FINETUNE_MODELS') {
      const dict = diffuser.slice(diffuser.indexOf('LLM_FINETUNE_MODELS = {')).split('}')[0];
      for (const [, repo] of dict.matchAll(/:\s*"([^"]+)"/g)) names.add(repo);
    } else if (constant(ident)) names.add(constant(ident));
  };
  for (const [, list] of body.matchAll(/"repos_to_fetch":\s*\[([^\]]*\]?)\]/g)) for (const ident of list.match(/[A-Z][A-Z0-9_]+/g) || []) add(ident);
  for (const text of [body, ...helpers]) for (const [, ident] of text.matchAll(/_sf\(([A-Z][A-Z0-9_]+)/g)) add(ident);
  // A file named in place, _sf("name.gguf", ...), is planned as surely as one named by a constant.
  for (const text of [body, ...helpers]) for (const [, name] of text.matchAll(/_sf\(\s*f?"([^"]+)"/g)) names.add(name);
  // A "model:<name>" pipeline plans any mirrored file on its own (r2_models.MODEL_FILES).
  if (/startswith\("model:"\)/.test(body)) {
    const mirrored = server['r2_models.py'].slice(server['r2_models.py'].indexOf('MODEL_FILES = {'));
    for (const [, name] of mirrored.matchAll(/['"]([^'"]+)['"]:\s*\{\s*['"]sha256['"]/g)) names.add(name);
  }
  for (const [, file] of server['wan_adapters.py'].matchAll(/^\s*\("([^"]+)"/gm)) names.add(file);
  for (const [, ident] of server['video_enhance.py'].matchAll(/dict\(name=([A-Z][A-Z0-9_]+)/g)) add(ident);
  return [...names];
}

test('every file and repository a plan can download is named by its part, never by itself', () => {
  const names = plannedNames();
  assert.ok(names.length >= 35, `the plan builder was read (${names.length} names)`);
  const unnamed = names.filter((name) => !knownDownloadPart(name));
  assert.deepEqual(unnamed, [], 'each new planned file gets a row in src/utils/downloadParts.js');
  assert.deepEqual(knownDownloadPart('ACE-Step/acestep-v15-xl-turbo-diffusers'), { part: 'model', category: 'music' }, 'Music asks on the audio card and still says "Music model"');
  assert.equal(knownDownloadPart('meetara-vl-qwen3.5-0.8b.gguf').part, 'projector', 'the vision projector is not taken for the vision model');
  assert.equal(knownDownloadPart('vision/hand_landmarker.task').part, 'handTracker', 'a file listed under its folder is found by its name');
  assert.equal(downloadPart('my-custom-model.gguf').part, 'model', 'a language model outside the table is still a model of the card kind');
});

test('the scan reads a file a plan names in place and every file a "model:" download can fetch', () => {
  // A plan builder the scan has never seen: a file named by a literal, and a mirror list.
  const names = plannedNames({
    'diffuser.py': 'def _plan_for(pipeline):\n    if pipeline.startswith("model:"):\n        return {}\n    return {"repos_to_fetch": [], "single_files": [_sf("in-place-model.gguf", "")]}\n    raise ValueError(f"Unknown pipeline")\n',
    'r2_models.py': "MODEL_FILES = {'mirrored-adapter.safetensors': {'sha256': 'ab', 'size': 1}}\n",
    'wan_adapters.py': '',
    'video_enhance.py': '',
  });
  assert.deepEqual(names.sort(), ['in-place-model.gguf', 'mirrored-adapter.safetensors']);
});

test('rows that are the same part add up, and a size the plan did not pin is never shown', () => {
  const rows = downloadItems([
    { repo: 'Wan-AI/Wan2.2-I2V-A14B-Diffusers', bytes: 3e9 },
    { name: 'wan2.2_high_q5.gguf', bytes: 9.5e9 },
    { name: 'wan2.2_low_q5.gguf', bytes: 9.5e9 },
    { name: 'wan2.2_low_q5.gguf', bytes: 9.5e9 },
    { name: 'wan-lora-high.safetensors', expected_size: 2e8 },
    { name: 'wan-lora-low.safetensors', size: '~200 MB' },
  ], 'video');
  assert.deepEqual(rows.map(({ part, category, count, bytes }) => ({ part, category, count, bytes })), [
    { part: 'components', category: 'video', count: 1, bytes: 3e9 },
    { part: 'model', category: 'video', count: 2, bytes: 1.9e10 },
    { part: 'adapter', category: 'video', count: 2, bytes: null },
  ], 'a file listed twice counts once; a written size from the static catalog makes its row unknown, not that size');
  assert.equal(pinnedBytes({ size: '7.48 GB' }), null);
  assert.equal(pinnedBytes({ filesizeBytes: 7_480_000_000 }), 7_480_000_000, 'a language model file carries its published size');
  const music = downloadItems([{ repo: 'ACE-Step/acestep-v15-xl-turbo-diffusers', bytes: 1.1e10 }, { category: 'text', part: 'lyrics', bytes: 2.4e9 }], 'audio');
  assert.deepEqual(music.map(({ part, category }) => `${part}:${category}`), ['model:music', 'lyrics:language'], 'Music lists its model and its lyrics model as two rows');
});

test('a resumed download shows and needs only what it has not fetched yet', () => {
  // A restart resumes each file from its .part. The plan says how much is left: the card shows that, and the free
  // space must hold only that, or a resume that fits would be refused for the bytes it already wrote.
  const gguf = { name: 'ltx-2-19b-dev-q8_0.gguf', expected_size: 20e9, remaining_bytes: 5e9, ok: false };
  assert.equal(fileBytes(gguf), 5e9);
  assert.equal(fileBytes({ expected_size: 20e9 }), 20e9, 'a plan from before this field reads as the whole file');
  assert.equal(fileBytes({ expected_size: 20e9, remaining_bytes: null }), 20e9);
  assert.equal(fileBytes({ expected_size: 20e9, remaining_bytes: 30e9 }), 20e9, 'never more than the file');
  assert.equal(fileBytes({ remaining_bytes: 5e9 }), null, 'no pinned size: unknown, whatever else is said');
  assert.equal(pinnedBytes(gguf), 5e9);
  const plan = { ok: false, repos: [{ repo: 'Lightricks/LTX-2', ok: false, missing: ['a'], bytes: 4e9 }], required_files: [gguf] };
  assert.deepEqual(planRows(plan, 'video').map(row => row.bytes), [4e9, 5e9]);
  assert.equal(downloadNeed(plan).needBytes, 9e9, 'the space check counts what is left, as the server does');
});

test('every view sizes a file through fileBytes, never from its pinned size alone', () => {
  // A view that reads expected_size itself shows a resumed file whole, and asks the disk for bytes already written.
  const offenders = ['src/components', 'src/services', 'src/utils', 'src/composables']
    .flatMap((dir) => readdirSync(dir, { recursive: true }).map((file) => `${dir}/${file}`))
    .filter((path) => /\.(vue|js)$/.test(path) && path !== 'src/utils/downloadPresentation.js')
    .filter((path) => readFileSync(path, 'utf8').includes('expected_size'));
  assert.deepEqual(offenders, []);
});
