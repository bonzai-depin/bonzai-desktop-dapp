import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parse } from 'acorn';
import { listAllLLMs } from '../src/skills/flagship.js';

// A multi-part GGUF is kept as published, and the catalog knows it by its first part (Qwen4 35B A3B:
// "...-00001-of-00002.gguf"). Its progress was sent under the joined name the parts were once merged into, which is no
// model's filename: every screen matching progress by the model's filename showed nothing for two parts and 36 GB,
// the active download was listed under a name no screen knew, and Cancel found no download to stop.
const source = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
const declaration = name => {
  const node = tree.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  assert.ok(node, `${name} is in main.js`);
  return source.slice(node.start, node.end);
};
// Values made in the vm's realm compared as plain data.
const plain = value => JSON.parse(JSON.stringify(value));
const NAMES = ['normalizeModelFilename', 'parseMultiPartGGUF', 'generateMultiPartFilenames', 'generatePartUrl', 'multiPartPaths', 'downloadMultiPartModel'];

function load({ cancelAtPart = 0, cancelAfterPart = 0 } = {}) {
  const sent = [];
  const seen = [];
  const started = [];
  class CancelError extends Error {}
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    path, MODEL_DIR: '/models', fs: { existsSync: () => false }, CancelError,
    activeDownloads: new Map(), activeDownloadItems: new Map(),
    win: { setProgressBar() {}, webContents: { send: (channel, data) => sent.push([channel, data]) } },
    download: async (_win, url, options) => {
      const part = Number(url.match(/-(\d{5})-of-/)[1]);
      started.push(part);
      const item = { done: false, cancelled: false, cancel() { if (!this.done) this.cancelled = true; } };
      options.onStarted(item);
      options.onProgress({ percent: 0.5 });
      // What a screen would find while the part downloads: the list main answers and the item Cancel stops.
      seen.push({ active: [...context.activeDownloads.keys()], items: [...context.activeDownloadItems.keys()] });
      if (part === cancelAtPart) throw new CancelError('cancelled');
      item.done = true;
      // Cancel pressed once this part has finished, before the next starts: what the screen's Cancel reaches.
      if (part === cancelAfterPart) context.activeDownloadItems.get([...context.activeDownloadItems.keys()][0]).cancel();
      return { getSavePath: () => path.join('/models', options.filename) };
    },
  });
  vm.runInContext(NAMES.map(declaration).join('\n'), context);
  return { context, sent, seen, started };
}

const qwen4 = () => {
  const model = listAllLLMs().find(entry => entry.shards > 1 && /qwen4/i.test(entry.filename));
  assert.ok(model, 'Qwen4 35B A3B is a multi-part model of the catalog');
  return model;
};

test('a multi-part model reports its progress under the filename the catalog knows it by', async () => {
  const model = qwen4();
  const { context, sent, seen } = load();
  const multiPart = context.parseMultiPartGGUF(model.filename);
  assert.equal(multiPart.totalParts, 2);
  const result = await context.downloadMultiPartModel(context.win, model.url, model.filename, multiPart);
  assert.equal(result.isMultiPart, true);
  const progress = plain(sent.filter(([channel]) => channel === 'download-progress').map(([, data]) => data));
  assert.ok(progress.length >= 3, 'each part and the end are reported');
  assert.deepEqual([...new Set(progress.map(data => data.filename))], [model.filename]);
  assert.deepEqual(progress.at(-1), { filename: model.filename, percent: 1, status: 'completed' });
  // Halfway through each part: one figure for the whole model, never per part.
  assert.deepEqual(progress.filter(data => data.partPercent === 0.5).map(data => data.percent), [0.25, 0.75]);
  for (const found of seen) assert.deepEqual(found, { active: [model.filename], items: [model.filename] }, 'listed and cancellable by its filename');
  assert.equal(context.activeDownloads.size, 0);
  assert.equal(context.activeDownloadItems.size, 0);
});

test('a multi-part model already downloading is not started twice, and a cancel clears it by its filename', async () => {
  const model = qwen4();
  const { context } = load({ cancelAtPart: 2 });
  const multiPart = context.parseMultiPartGGUF(model.filename);
  context.activeDownloads.set(model.filename, { status: 'downloading' });
  assert.deepEqual(plain(await context.downloadMultiPartModel(context.win, model.url, model.filename, multiPart)), { error: 'This model is already downloading' });
  context.activeDownloads.clear();
  assert.deepEqual(plain(await context.downloadMultiPartModel(context.win, model.url, model.filename, multiPart)), { canceled: true, isMultiPart: true });
  assert.equal(context.activeDownloads.size, 0);
  assert.equal(context.activeDownloadItems.size, 0);
});

test('a cancel between two parts stops the model: the next part never starts', async () => {
  const model = qwen4();
  const { context, sent, started } = load({ cancelAfterPart: 1 });
  const multiPart = context.parseMultiPartGGUF(model.filename);
  assert.deepEqual(plain(await context.downloadMultiPartModel(context.win, model.url, model.filename, multiPart)), { canceled: true, isMultiPart: true });
  assert.deepEqual(started, [1], 'part 2 is never asked for');
  const last = plain(sent.filter(([channel]) => channel === 'download-progress').at(-1)[1]);
  assert.deepEqual([last.filename, last.status], [model.filename, 'canceled'], 'the screen hears it was cancelled');
  assert.equal(context.activeDownloads.size, 0);
  assert.equal(context.activeDownloadItems.size, 0);
});
