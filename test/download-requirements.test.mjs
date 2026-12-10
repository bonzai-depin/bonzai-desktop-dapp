import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as vue from 'vue';
import { renderToString } from '@vue/server-renderer';
import { parse, compileScript } from '@vue/compiler-sfc';
import * as presentation from '../src/utils/downloadPresentation.js';
import { DEFAULT_LLM_FILENAME, MODEL_PREFERENCE_KEY, MODEL_PREFERENCE_DEFAULT_KEY, preferredModelFilename, savedModelPreference, saveModelPreference, selectPreferredModel, canAutoLoadSelection } from '../src/config/modelDefaults.js';
import { rcDownloadMessages } from '../src/i18n/rc-downloads.js';

const stored = (filename, marker = DEFAULT_LLM_FILENAME) => ({ getItem: key => key === MODEL_PREFERENCE_KEY ? filename : key === MODEL_PREFERENCE_DEFAULT_KEY ? marker : null });

test('first launch selects Inkling 2 Mini Q2_K_XL and keeps a choice made since', () => {
  assert.equal(preferredModelFilename(), DEFAULT_LLM_FILENAME);
  assert.equal(DEFAULT_LLM_FILENAME, 'inkling-2-mini-ud-q2_k_xl.gguf');
  assert.match(preferredModelFilename(stored('qwen3.8-27b-ud-q4_k_xl.gguf')), /^qwen3\.8-27b-.*-low-mtp-iq4_xs\.gguf$/);
  assert.equal(preferredModelFilename(stored('qwen3.5-9b-ud-q4_k_xl.gguf')), 'qwen3.5-9b-ud-q4_k_xl.gguf', 'choosing the previous default again keeps it');
  assert.equal(preferredModelFilename(stored('my-custom-model.gguf')), 'my-custom-model.gguf');
  assert.equal(preferredModelFilename(stored('')), DEFAULT_LLM_FILENAME);
  assert.equal(preferredModelFilename({ getItem: () => { throw Error('blocked'); } }), DEFAULT_LLM_FILENAME);
  const preferred = { filename: 'my-custom-model.gguf' };
  const fallback = { filename: DEFAULT_LLM_FILENAME };
  assert.equal(selectPreferredModel([fallback, preferred], 'MY-CUSTOM-MODEL.GGUF'), preferred);
  assert.equal(selectPreferredModel([preferred, fallback], 'removed-model.gguf'), fallback);
});

test('a preference saved before Inkling became the default gives way to it once', () => {
  // Onboarding saved its recommendation automatically, so existing installs all
  // hold a preference and would never see the new default otherwise.
  for (const legacy of ['qwen3.5-9b-ud-q4_k_xl.gguf', 'qwen3.5-27b-ud-q4_k_xl.gguf']) {
    assert.equal(preferredModelFilename(stored(legacy, null)), DEFAULT_LLM_FILENAME);
    assert.equal(savedModelPreference(stored(legacy, null)), '', 'onboarding may recommend again');
  }
  const data = new Map([[MODEL_PREFERENCE_KEY, 'qwen3.5-9b-ud-q4_k_xl.gguf']]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  assert.equal(preferredModelFilename(storage), DEFAULT_LLM_FILENAME);
  saveModelPreference(storage, 'qwen3.5-9b-ud-q4_k_xl.gguf');
  assert.equal(preferredModelFilename(storage), 'qwen3.5-9b-ud-q4_k_xl.gguf', 'a choice made afterwards sticks');
});

test('opening chat loads a downloaded selection and never downloads or replaces a model', () => {
  const model = { filename: DEFAULT_LLM_FILENAME };
  assert.equal(canAutoLoadSelection({ model, available: true }), true, 'no Load model step when the file is on disk');
  assert.equal(canAutoLoadSelection({ model, available: false }), false, 'a missing file still needs an explicit download');
  assert.equal(canAutoLoadSelection({ model, available: true, loaded: { filename: 'other.gguf' } }), false, 'a model in use is not swapped out');
  assert.equal(canAutoLoadSelection({ model, available: true, loading: true }), false);
  assert.equal(canAutoLoadSelection({ model, available: true, remote: true }), false, 'remote inference needs no local model');
  assert.equal(canAutoLoadSelection({ model: { ...model, isMultimodal: true }, available: true, mmprojReady: false }), false);
  assert.equal(canAutoLoadSelection({ available: true }), false);
});

test('selecting a default never reports a loaded runtime or starts a download', async () => {
  const previousWindow = globalThis.window;
  const calls = [];
  globalThis.window = { electronAPI: {
    getLoadedModel: async () => { calls.push('read loaded'); return null; },
    getAlwaysLoaded: async () => { calls.push('read setting'); return false; },
    loadModel: () => { throw Error('Unexpected load'); },
    downloadModel: () => { throw Error('Unexpected download'); },
  } };
  try {
    const { modelStore } = await import('../src/stores/modelStore.js');
    await modelStore.initialize();
    assert.equal(modelStore.state.current, null);
    assert.equal(modelStore.state.preferredFilename, DEFAULT_LLM_FILENAME);
    modelStore.setPreferred({ filename: 'chosen.gguf' });
    assert.equal(modelStore.state.preferredFilename, 'chosen.gguf');
    assert.equal(modelStore.state.current, null);
    assert.deepEqual(calls, ['read loaded', 'read setting']);
  } finally { globalThis.window = previousWindow; }
});

// A row says what a download is for (Image model, Text encoder…), never a repository path. The identifiers behind it
// stay lowercase, as model files are saved, and a size the static catalog wrote as text is never shown as measured.
test('a download row names the part it is, keeps identifiers lowercase, and never changes its source', () => {
  const source = { type: 'diffusion', repo: 'Black-Forest-Labs/FLUX.2-Klein', size: '5 GB', description: 'Hidden', url: 'https://example.org/MixedCase' };
  const rows = presentation.downloadItems([source, source, { filename: 'MODEL.GGUF', type: 'llm', size: '7 GB' }]);
  assert.deepEqual(rows.map(({ category, part, names, count, bytes }) => ({ category, part, names, count, bytes })), [
    { category: 'image', part: 'model', names: ['black-forest-labs/flux.2-klein'], count: 1, bytes: null },
    { category: 'language', part: 'model', names: ['model.gguf'], count: 1, bytes: null },
  ]);
  assert.equal(source.repo, 'Black-Forest-Labs/FLUX.2-Klein');
  assert.equal(source.url, 'https://example.org/MixedCase');
  assert.deepEqual(presentation.downloadItems(['SECRET.GGUF']).map(row => [row.category, row.names]), [['resources', ['secret.gguf']]]);
  assert.deepEqual(presentation.downloadTasks([{ filename: 'SECRET.GGUF', status: 'failed', progress: 20 }], [{ filename: 'SECRET.GGUF', type: 'llm' }]),
    [{ category: 'language', part: 'model', label: '', name: 'secret.gguf', status: 'failed', progress: 20 }]);
});

const dictionary = { ...rcDownloadMessages.en, common: { download: 'Download', cancel: 'Cancel' }, create: { downloading: 'Downloading', downloadRequired: 'Download Required' } };
// Fills {placeholders} as the app's i18n does, so a sentence is checked as a person reads it.
const translate = (key, params = {}) => String(key.split('.').reduce((value, field) => value?.[field], dictionary) || key)
  .replace(/\{(\w+)\}/g, (whole, name) => (name in params ? params[name] : whole));
const { descriptor } = parse(fs.readFileSync(new URL('../src/components/DownloadRequirement.vue', import.meta.url), 'utf8'));
const compiled = compileScript(descriptor, { id: 'download-requirement-test', inlineTemplate: true }).content
  .replace(/import \{([^}]+)\} from ['"]vue['"];?/g, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = vue;`)
  .replace(/import \{ useI18n \} from '[^']+';/, 'const useI18n = () => ({ t: translate, number: (value, options) => new Intl.NumberFormat("en", options).format(value) });')
  .replace(/import \{([^}]+)\} from '[^']*downloadPresentation\.js';/, 'const {$1} = presentation;')
  .replace('export default', 'return');
const component = new Function('vue', 'presentation', 'translate', compiled)(vue, presentation, translate);
const render = async props => {
  const app = vue.createSSRApp(component, props);
  app.config.globalProperties.$t = translate;
  return renderToString(app);
};

test('the shared requirement renders concise missing, disabled, progress and error states', async () => {
  const missing = await render({ items: [{ category: 'image', name: 'FLUX.2 Klein', description: 'Never show this model description' }] });
  assert.match(missing, /Download Required/);
  assert.match(missing, />Image model</, 'the row says what the download is for');
  assert.doesNotMatch(missing, /flux/i, 'not the file or the model it is');
  assert.match(missing, />Size not known</, 'no pinned size, no number');
  assert.match(missing, /inventory_2/);
  assert.doesNotMatch(missing, /Never show/);
  const blocked = await render({ items: [], disabled: true, error: 'Authentication needed' });
  // Off but still focusable, so the keyboard reaches the reason in its tip.
  assert.match(blocked, /aria-disabled="true"/);
  assert.doesNotMatch(blocked, /<button[^>]*\sdisabled/);
  assert.match(blocked, /Download failed/);
  const progress = await render({ active: true, cancellable: true, progress: 135, tasks: [{ filename: 'MODEL.GGUF', status: 'DOWNLOADING', progress: 34.6 }] });
  assert.match(progress, /value="100"/);
  assert.match(progress, />Model files</);
  assert.doesNotMatch(progress, /model\.gguf/i);

  assert.doesNotMatch(progress, />downloading</);
  assert.match(progress, /35%/);
  assert.match(progress, /Cancel/);
  assert.doesNotMatch(progress, />Download</);
});

// A size the screen does not know is "Size not known", never "0 MB"; a config of a few hundred bytes is not "0 MB"
// either. Beside the free space, the two figures never read the same: "Needs 68 GB; 68 GB is free" says nothing.
test('a size is never shown as 0 MB, and the space sentence tells its two figures apart', () => {
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  for (const nothing of [null, undefined, 0, -1, NaN]) assert.equal(presentation.downloadSize(nothing, english), '', String(nothing));
  assert.equal(presentation.downloadSize(300_000, english), '300 kB');
  assert.equal(presentation.downloadSize(1_234, english), '1.2 kB');
  assert.equal(presentation.downloadSize(40, english), '0.04 kB');
  assert.equal(presentation.downloadSize(2_504_012, english), '2.5 MB');
  assert.deepEqual(presentation.spaceSizes(68.4e9, 68.2e9, english), { size: '68.4 GB', free: '68.2 GB' });
  assert.deepEqual(presentation.spaceSizes(68.04e9, 68.01e9, english), { size: '68.04 GB', free: '68.01 GB' });
  assert.deepEqual(presentation.spaceSizes(1.77e9, 1e9, english), { size: '1.8 GB', free: '1.0 GB' });
  assert.deepEqual(presentation.spaceSizes(1.77e9, 30e6, english), { size: '1.8 GB', free: '30 MB' });
  assert.deepEqual(presentation.spaceSizes(250.4e9, 120.6e9, english), { size: '250 GB', free: '121 GB' });
  assert.deepEqual(presentation.spaceSizes(250.4e9, 250.1e9, english), { size: '250.4 GB', free: '250.1 GB' });
  // Nothing free is said in words by the sentence that shows it, never as "0 kB is free".
  assert.equal(presentation.spaceSizes(2e9, 0, english), null);
  assert.equal(presentation.spaceSizes(null, 1e9, english), null);
  assert.equal(presentation.spaceSizes(2e9, null, english), null);
  // Under 1 kB is nothing free too: "0.001 kB is free" says nothing a person can act on.
  for (const crumbs of [1, 40, 999]) assert.equal(presentation.spaceSizes(2e9, crumbs, english), null, String(crumbs));
  assert.deepEqual(presentation.spaceSizes(2e9, 1e3, english), { size: '2.0 GB', free: '1.0 kB' });
});

// The space line is the card's: it quotes the total's own figure, and when the need and the free space would read the
// same, the fewest decimals that read the need above the free space are taken by every figure on the card, so the
// total, its rows and "Needs N" stay one figure.
test('the space line quotes the card\'s total, and the decimals that tell need from free reach the total and its rows', async () => {
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  const card = (items, needBytes, freeBytes, needKnown = true) => {
    const read = presentation.downloadCard(items, { category: 'image', needBytes, needKnown, number: english, freeBytes });
    return { total: read.total, rows: read.rows, space: read.space };
  };
  let files = 0;
  const row = (bytes, label) => ({ name: `part-${files += 1}.gguf`, label, category: 'image', bytes });
  // The need is the total: the space line quotes it as it is.
  assert.deepEqual(card([row(120.4e9, 'Model'), row(3.4e9, 'Encoder')], 123.8e9, 100e9),
    { total: '123.8 GB', rows: ['120.4 GB', '3.4 GB'], space: { size: '123.8 GB', free: '100.0 GB' } });
  // 99.96 GB beside 99.95 GB free would read "100 GB" twice: two decimals, on the total and its row too.
  assert.deepEqual(card([row(99.96e9)], 99.96e9, 99.95e9), { total: '99.96 GB', rows: ['99.96 GB'], space: { size: '99.96 GB', free: '99.95 GB' } });
  // 120.4 GB and 9.95 MB, needing 120.41 GB beside 120.4 GB free: the total and the space line read 120.41 GB.
  assert.deepEqual(card([row(120.4e9), row(9.95e6)], 120.41e9, 120.4e9), { total: '120.41 GB', rows: ['120.41 GB'], space: { size: '120.41 GB', free: '120.40 GB' } });
  const labelled = card([row(120.4e9, 'Model'), row(9.95e6, 'Encoder')], 120.40995e9, 120.4e9);
  assert.deepEqual(labelled, { total: '120.41 GB', rows: ['120.40 GB', '10 MB'], space: { size: '120.41 GB', free: '120.40 GB' } });
  // 1.04 GB twice reads 1.1 GB + 1.0 GB = 2.1 GB by design, until the free space reads the same: then 1.04 + 1.04.
  assert.deepEqual(card([row(1.04e9, 'Model'), row(1.04e9, 'Encoder')], 2.08e9, 1e9).rows, ['1.1 GB', '1.0 GB']);
  assert.deepEqual(card([row(1.04e9, 'Model'), row(1.04e9, 'Encoder')], 2.08e9, 2.06e9),
    { total: '2.08 GB', rows: ['1.04 GB', '1.04 GB'], space: { size: '2.08 GB', free: '2.06 GB' } });
  // A need that fits, or nothing free, leaves the card at its own reading, and the words say the rest.
  assert.deepEqual(card([row(99.96e9)], 99.96e9, 200e9), { total: '100 GB', rows: ['100 GB'], space: null });
  assert.deepEqual(card([row(99.96e9)], 99.96e9, 0), { total: '100 GB', rows: ['100 GB'], space: null });
  // Never the same, never inverted: what is shown as needed is always more than what is shown as free.
  for (const [need, free] of [[99.96e9, 99.95e9], [120.41e9, 120.4e9], [2.08e9, 2.07e9], [10.04e9, 9.996e9], [1.0004e9, 999.9e6]]) {
    const { space } = card([row(need)], need, free);
    const bytes = text => Number(text.replace(/[^\d.]/g, '')) * (/GB/.test(text) ? 1e9 : /MB/.test(text) ? 1e6 : 1e3);
    assert.ok(bytes(space.size) > bytes(space.free), `${space.size} over ${space.free}`);
  }
  // Three more decimals still read a need a few bytes over the free space as the same figure: the line says the free
  // space is just under what is needed, without figures, and the card keeps its own decimals.
  assert.deepEqual(card([row(99.950000001e9)], 99.950000001e9, 99.95e9), { total: '100 GB', rows: ['100 GB'], space: { justUnder: true } });
  assert.equal(presentation.spaceSizes(99.950000001e9, 99.95e9, english), null);
  // The rendered card says it the same way: its total above, and "Needs 99.96 GB; 99.95 GB is free" below.
  const shown = await render({ category: 'image', items: [row(99.96e9)], needBytes: 99.96e9, freeBytes: 99.95e9 });
  assert.match(shown, /99\.96 GB/);
  assert.match(shown, /Needs 99\.96 GB; 99\.95 GB is free/);
  assert.doesNotMatch(shown, /\b100 GB/);
  // Roleplay's download button quotes the card with the same free space, so it reads what the card reads.
  const roleplay = fs.readFileSync(new URL('../src/components/skills/RoleplayChat.vue', import.meta.url), 'utf8');
  assert.match(roleplay.slice(roleplay.indexOf('const mediaSize'), roleplay.indexOf('const mediaRows')), /freeBytes: need\.freeBytes/);
});

// A figure is rounded once, as it is shown: the decimal is chosen from the rounding the reader sees. 9.95 MB shows
// as 10 MB, never "10.0 MB" because a decimal was chosen for the 9.9 that toFixed makes of it.
test('a size at a rounding midpoint reads as the next whole figure, the same wherever it is shown', () => {
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  assert.equal(presentation.downloadSize(9.95e6, english), '10 MB');
  assert.equal(presentation.downloadSize(9.95e3, english), '10 kB');
  assert.equal(presentation.downloadSize(99.95e9, english), '100 GB');
  assert.equal(presentation.downloadSize(9.94e6, english), '9.9 MB');
  assert.equal(presentation.rowSizes([9.95e6], english).total, '10 MB');
  assert.deepEqual(presentation.spaceSizes(9.95e6, 3e6, english), { size: '10 MB', free: '3.0 MB' });
});

// Every figure a card shows is read once, at the card's precision: the total's. "123.8 GB" above and "Needs 124 GB"
// below, or "124 GB" on the button that opens the card, is the same download told two ways.
test('every figure on a card for 120.4 GB and 3.4 GB reads 123.8 GB, and so does the button that quotes it', async () => {
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  const items = [{ name: 'model.gguf', label: 'Model', category: 'image', bytes: 120.4e9 },
    { name: 'encoder.gguf', label: 'Encoder', category: 'image', bytes: 3.4e9 }];
  const gigabytes = html => [...html.replace(/<!--.*?-->/g, '').matchAll(/(\d[\d.,]*)\s?GB/g)].map(found => found[1]);
  const full = await render({ category: 'image', items, needBytes: 123.8e9, freeBytes: 100e9 });
  assert.match(full, /Needs 123\.8 GB; 100\.0 GB is free/);
  assert.deepEqual(gigabytes(full).filter(figure => figure !== '100.0').sort(), ['120.4', '123.8', '123.8', '3.4']);
  // A row the plan could not size: the total is a lower bound, read the same way.
  const unsized = [...items, { name: 'extra.bin', label: 'Extra', category: 'image' }];
  const atLeast = await render({ category: 'image', items: unsized, needBytes: 123.8e9, needKnown: false, freeBytes: 100e9 });
  assert.match(atLeast, /At least 123\.8 GB/);
  assert.match(atLeast, /Needs at least 123\.8 GB; 100\.0 GB is free/);
  // A need above the rows' sum is read at the card's precision too: 124.5 GB, never 125 GB beside 120.4 GB and 3.4 GB.
  const above = await render({ category: 'image', items: unsized, needBytes: 124.5e9, needKnown: false, freeBytes: 100e9 });
  assert.match(above, /At least 124\.5 GB/);
  assert.doesNotMatch(full + atLeast + above, /\b12[45] GB/);
  // The button that opens a card quotes the card's own reading.
  const card = presentation.downloadCard(items, { category: 'image', needBytes: 123.8e9, number: english });
  assert.equal(card.total, '123.8 GB');
  assert.deepEqual(card.rows, ['120.4 GB', '3.4 GB']);
  const roleplay = fs.readFileSync(new URL('../src/components/skills/RoleplayChat.vue', import.meta.url), 'utf8');
  const mediaSize = roleplay.slice(roleplay.indexOf('const mediaSize'), roleplay.indexOf('const mediaRows'));
  assert.match(mediaSize, /downloadCard\(mediaRows\(media\)/, 'Roleplay\'s download button reads its card');
  assert.doesNotMatch(roleplay, /downloadSize\(/, 'no figure in Roleplay is read on its own');
});

// The 3D view's card for the image model it paints with: its rows come from missingFromPlan. A part the plan does not
// size says so in words, and the owner's damaged copy is said on its row, as on every other card.
test('the painting model\'s rows say "Size not known" for a part the plan does not size, and "Damaged" for a damaged copy', async () => {
  // The service speaks the owner's language: the catalog reads the saved one on load, and node may define
  // localStorage with no storage behind it.
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} }, configurable: true, writable: true });
  const { missingFromPlan } = await import('../src/services/sceneAssets.service.js');
  const items = missingFromPlan({ ok: false, repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: false, missing: 2 }],
    required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', ok: false, expected_size: 3e9, damaged: true }] });
  const html = await render({ category: 'image', items });
  assert.match(html, />Size not known</);
  assert.match(html, /3\.0 GB/);
  assert.match(html, /Damaged; download again/);
  assert.doesNotMatch(html, /qwen/i, 'the rows name their parts, not the model');
});

// One byte free reads as nothing free, in words.
test('a card with under 1 kB free says no space is free', async () => {
  const crumbs = await render({ category: 'image', items: [{ name: 'model.gguf', label: 'Model', bytes: 2e9 }], freeBytes: 1 });
  assert.match(crumbs, /Needs 2\.0 GB; no space is free on this computer/);
  assert.doesNotMatch(crumbs, /0\.001 kB|0 kB/);
});

test('a download shows what it takes before it starts, counting a shared repository once', () => {
  const kokoro = { repo: 'hexgrad/Kokoro-82M', ok: false, bytes: 400e6 };
  const voice = { ok: false, repos: [kokoro], required_files: [{ name: 'wheel.whl', ok: false, expected_size: 12e6 }], free_bytes: 80e9 };
  const persona = { ok: false, repos: [kokoro, { repo: 'ResembleAI/chatterbox', ok: false, bytes: 3e9 }], required_files: [], free_bytes: 80e9 };
  assert.deepEqual(presentation.downloadNeed(voice, persona), { needBytes: 3.412e9, needKnown: true, freeBytes: 80e9, updateCount: 0, updateBytes: 0 });
  // A file without a pinned size makes the total a lower bound, shown as "at least".
  const unpinned = { ok: false, repos: [], required_files: [{ name: 'q.gguf', ok: false, expected_size: 0 }], free_bytes: 80e9 };
  assert.equal(presentation.downloadNeed(voice, unpinned).needKnown, false);
  // A plan that is ready adds nothing; a refusal carries only its totals.
  assert.deepEqual(presentation.downloadNeed({ ok: true, free_bytes: 1 }), { needBytes: 0, needKnown: true, freeBytes: null, updateCount: 0, updateBytes: 0 });
  assert.deepEqual(presentation.downloadNeed({ ok: false, error: 'insufficient_space', download_bytes: 68e9, download_bytes_known: true, free_bytes: 40e9 }),
    { needBytes: 68e9, needKnown: true, freeBytes: 40e9, updateCount: 0, updateBytes: 0 });
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  assert.equal(presentation.downloadSize(67_913_297_628, english), '67.9 GB');
  assert.equal(presentation.downloadSize(2_504_012, english), '2.5 MB');
  assert.equal(presentation.downloadSize(NaN, english), '');
  for (const [locale, messages] of Object.entries(rcDownloadMessages)) {
    assert.match(messages.rcDownloads.totalAtLeast, /\{size\}/, locale);
    assert.match(messages.rcDownloads.noSpace, /\{size\}[\s\S]*\{free\}|\{free\}[\s\S]*\{size\}/, locale);
  }
});

test('a damaged file says so on its row, and an update is offered without being needed', () => {
  // At its pinned size, other bytes than the pin's are damage: the file is missing, and its row says why it is
  // downloaded again. A file from another revision is the owner's and usable: an optional update, never in the total.
  const plan = { ok: false, free_bytes: 80e9,
    repos: [{ repo: 'test/damaged', ok: false, missing: ['unet/model.safetensors (damaged)'], bytes: 5e9, damaged: true },
            { repo: 'test/whole', ok: true, missing: [], bytes: 0, updates: [{ name: 'vae/model.safetensors', bytes: 300e6 }] }],
    required_files: [{ name: 'projector.gguf', ok: false, expected_size: 1e9, remaining_bytes: 1e9, damaged: true }],
    updates: [{ repo: 'test/whole', name: 'vae/model.safetensors', bytes: 300e6, reason: 'other_revision' }] };
  const rows = presentation.planRows(plan, 'image');
  assert.deepEqual(rows.map(row => row.damaged), [true, true]);
  assert.equal(presentation.downloadItems([...rows, { name: 'other.gguf', bytes: 1 }], 'image').some(row => row.damaged), true);
  assert.deepEqual(presentation.downloadNeed(plan), { needBytes: 6e9, needKnown: true, freeBytes: 80e9, updateCount: 1, updateBytes: 300e6 });
  // A ready plan still offers its update, and two plans offering the same file count it once.
  const ready = { ok: true, updates: plan.updates };
  assert.deepEqual(presentation.downloadNeed(ready, ready), { needBytes: 0, needKnown: true, freeBytes: null, updateCount: 1, updateBytes: 300e6 });
  // Its free space is read for that update, never for a ready plan that offers none.
  assert.equal(presentation.downloadNeed({ ...ready, free_bytes: 1e9 }).freeBytes, 1e9);
  assert.equal(presentation.downloadNeed({ ok: true, free_bytes: 1e9 }).freeBytes, null);
  // An update of unknown size is still offered, without a figure.
  assert.deepEqual(presentation.downloadNeed({ ok: true, updates: [{ name: 'a.gguf', bytes: null }] }),
    { needBytes: 0, needKnown: true, freeBytes: null, updateCount: 1, updateBytes: 0 });
});

test('a check of a model\'s files ends in one line: damage first, then what could not be read, then updates', () => {
  const file = status => ({ name: status, status });
  assert.deepEqual(presentation.checkSummary([file('verified'), file('damaged'), file('damaged'), file('unreadable')]), { kind: 'damaged', count: 2 });
  assert.deepEqual(presentation.checkSummary([file('verified'), file('unreadable')]), { kind: 'unreadable', count: 1 });
  assert.deepEqual(presentation.checkSummary([file('verified'), file('other_revision')]), { kind: 'otherRevision', count: 1 });
  assert.deepEqual(presentation.checkSummary([file('verified'), file('verified')]), { kind: 'verified', count: 2 });
  assert.deepEqual(presentation.checkSummary([]), { kind: 'none', count: 0 });
});

test('a missing repository is never counted as nothing to download', () => {
  // A folder holding every pinned file but lacking its tokenizer is missing: the server counts the tokenizer's bytes,
  // or sends no figure when it cannot. A 0 from an older answer is read the same way, never as a known nothing.
  const tokenizer = { ok: false, free_bytes: 80e9, required_files: [],
    repos: [{ repo: 'test/tokenizer-less', ok: false, missing: ['tokenizer (tokenizer files)'], bytes: 35 }] };
  assert.deepEqual(presentation.downloadNeed(tokenizer), { needBytes: 35, needKnown: true, freeBytes: 80e9, updateCount: 0, updateBytes: 0 });
  assert.equal(presentation.planRows(tokenizer, 'image')[0].bytes, 35);
  for (const bytes of [0, null, undefined]) {
    const unsized = { ...tokenizer, repos: [{ ...tokenizer.repos[0], bytes }] };
    assert.deepEqual(presentation.downloadNeed(unsized), { needBytes: 0, needKnown: false, freeBytes: 80e9, updateCount: 0, updateBytes: 0 }, String(bytes));
    assert.equal(presentation.planRows(unsized, 'image')[0].bytes, null, String(bytes));
  }
  // A ready repository needs nothing, whatever it carries.
  assert.deepEqual(presentation.downloadNeed({ ...tokenizer, ok: true }), { needBytes: 0, needKnown: true, freeBytes: null, updateCount: 0, updateBytes: 0 });
});

// The total is what its rows add up to, so a person can check it. One row without a pinned size makes it a lower
// bound, never a smaller number said as exact. A download that cannot fit says so before it starts.
test('the card shows the total before a download, and says so instead of starting when it cannot fit', async () => {
  const items = [{ repo: 'Lightricks/LTX-2', category: 'video', bytes: 54e9 }, { name: 'ltx-2-19b-distilled-q3_k_s.gguf', category: 'video', bytes: 14e9 }];
  const fits = await render({ items, needBytes: 68e9, freeBytes: 400e9 });
  assert.match(fits, />Supporting files<[\s\S]*>54\.0 GB<[\s\S]*>Video model<[\s\S]*>14\.0 GB</);
  assert.match(fits, /bz-download-requirement__total[^>]*>68\.0 GB</);
  assert.doesNotMatch(fits, /hard_drive|aria-disabled/);
  const unpinned = [items[0], { name: 'ltx-2-19b-distilled-q3_k_s.gguf', category: 'video' }];
  const lowerBound = await render({ items: unpinned, needBytes: 22e9, needKnown: false, freeBytes: 400e9 });
  assert.match(lowerBound, />At least 54\.0 GB</, 'the rows it knows, not a smaller figure');
  const full = await render({ items, needBytes: 68e9, freeBytes: 40e9 });
  assert.match(full, /hard_drive/);
  assert.match(full, /is-blocked/);
  assert.match(full, /<button[^>]*aria-disabled="true"/);
  assert.match(full, /role="status"[^>]*>Needs 68\.0 GB; 40\.0 GB is free/);
  // While a download runs, it has already taken its space: no warning.
  assert.doesNotMatch(await render({ items, needBytes: 68e9, freeBytes: 40e9, active: true, progress: 10 }), /hard_drive|Needs/);
});

// A language model has no plan: its card's total is the published size of each one still to download, and a model
// with no published size makes that total a lower bound ("At least"), never a smaller number said as exact.
test('language model downloads total their published sizes, and say when that is a lower bound', () => {
  assert.deepEqual(presentation.publishedNeed([{ filesizeBytes: 4.5e9 }, { filesizeBytes: 2e9 }]), { needBytes: 6.5e9, needKnown: true, freeBytes: null });
  assert.deepEqual(presentation.publishedNeed([{ filesizeBytes: 4.5e9 }, {}]), { needBytes: 4.5e9, needKnown: false, freeBytes: null });
  assert.deepEqual(presentation.publishedNeed([]), { needBytes: 0, needKnown: true, freeBytes: null });
});

// Smart Agents lists a missing model's rows before and after its plan arrives. A pipeline's row once took the
// flagship's whole-model figure; a row says only what its plan pinned, or "Size not known".
test("a missing model's rows carry their pinned sizes, and a pipeline without a plan has no size", async () => {
  const { MODEL_REQUIREMENTS, getSkillModelRequirements } = await import('../src/skills/flagship.js');
  const music = { key: 'music', ...MODEL_REQUIREMENTS.music, filesizeBytes: 11.1e9 };
  // No plan yet: named, with no size, and the total is a lower bound.
  assert.deepEqual(presentation.requirementRows(music, {}).map(row => row.bytes), [null]);
  assert.equal(presentation.requirementNeed([music], {}).needKnown, false);
  // Its plan: each row at what is left of it, the total from the plan.
  const plan = { ok: false, repos: [{ repo: 'ACE-Step/Ace-Step1.5', ok: false, bytes: 8e9 }], required_files: [], free_bytes: 80e9 };
  const detail = { repos: [{ repo: 'ACE-Step/Ace-Step1.5', bytes: 8e9 }], files: [{ name: 'x.safetensors', bytes: null }], plan };
  assert.deepEqual(presentation.requirementRows(music, detail).map(row => [row.bytes, row.category]), [[8e9, 'audio'], [null, 'audio']]);
  assert.deepEqual(presentation.requirementNeed([music], { music: detail }), { needBytes: 8e9, needKnown: true, freeBytes: 80e9, updateCount: 0, updateBytes: 0 });
  // A language model is one file: its published size is its row's, and the total's.
  const lyrics = getSkillModelRequirements('music-video-forge-v1.0.0').find(model => model.parentKey === 'music_fast');
  assert.equal(lyrics.type, 'llm');
  assert.deepEqual(presentation.requirementRows(lyrics, {}).map(row => row.bytes), [lyrics.filesizeBytes]);
  assert.deepEqual(presentation.requirementNeed([lyrics, music], { music: detail }), { needBytes: 8e9 + lyrics.filesizeBytes, needKnown: true, freeBytes: 80e9, updateCount: 0, updateBytes: 0 });
  // Several files under one published figure: no row claims the whole of it.
  assert.deepEqual(presentation.requirementRows({ type: 'llm', filename: ['a.gguf', 'b.gguf'], filesizeBytes: 9e9 }, {}).map(row => row.bytes), [null, null]);
});

// A model with a plan is sized by the plan, which pins every file: a size written by hand beside it drifts (the Z-Image
// GGUF read "~5 GB" after its 3.85 GB upload was pinned). A pipeline's own GGUF is a file of its plan, never a row of
// its own: that row counted it twice, at no size, and fetched it outside the pipeline.
test('a model with a plan carries no size written by hand, and only a language model it does not fetch has its own row', async () => {
  const { MODEL_REQUIREMENTS, getSkillModelRequirements } = await import('../src/skills/flagship.js');
  const planned = Object.entries(MODEL_REQUIREMENTS).filter(([, model]) => model.pipeline);
  assert.ok(planned.length > 10);
  for (const [key, model] of planned) {
    assert.equal('size' in model, false, `${key} has a size the plan does not give`);
    for (const file of model.additionalFiles || []) assert.equal('size' in file, false, `${key}: ${file.name}`);
  }
  for (const [skill, pipeline] of [['chefs-table-v1.0.0', 'image_quality'], ['story-studio-v1.0.0', 'image_turbo']]) {
    const rows = getSkillModelRequirements(skill);
    assert.ok(rows.some(row => row.key === pipeline), `${skill} needs ${pipeline}`);
    assert.deepEqual(rows.filter(row => row.parentKey === pipeline).map(row => row.filename), [], `${skill}: ${pipeline}'s GGUF is a file of its plan`);
  }
  const lyrics = getSkillModelRequirements('music-video-forge-v1.0.0').filter(row => row.parentKey);
  assert.deepEqual(lyrics.map(row => [row.filename, row.type, row.filesizeBytes]), [['qwen3.5-4b-ud-q4_k_xl.gguf', 'llm', 2.8e9]]);
  assert.equal('size' in lyrics[0], false);
});

// The team cards name the language models a team lacks and pass their published total. They once read "Size not
// known" beside "At least 9.1 GB" for sizes the catalog knows, and several models merged into one row.
test("a team card's language models each have their own row at their published size", async () => {
  const { listAllLLMs } = await import('../src/skills/flagship.js');
  const [first, second] = listAllLLMs().filter(model => !model.draft && Number(model.filesizeBytes) > 1e9).slice(0, 2);
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  const size = bytes => presentation.downloadSize(bytes, english);
  const metas = html => [...html.matchAll(/__meta">([^<]*)</g)].map(match => match[1]);
  const total = html => html.match(/__total[^>]*>([^<]*)</)?.[1];
  const both = first.filesizeBytes + second.filesizeBytes;
  // Goal Room: one item per model by its file, the published total beside them.
  const room = await render({ category: 'language', items: [{ name: first.filename }, { name: second.filename }], needBytes: both, needKnown: true });
  const read = presentation.rowSizes([first.filesizeBytes, second.filesizeBytes], english);
  assert.deepEqual(metas(room), read.rows, 'two models became one row, or lost their size');
  assert.equal(total(room), read.total);
  assert.equal(read.total, size(both));
  assert.doesNotMatch(room, /Size not known|At least/);
  // The reader's state: one model by its file.
  const reader = await render({ category: 'language', items: [{ name: first.filename }], needBytes: first.filesizeBytes, needKnown: true });
  assert.deepEqual(metas(reader), [size(first.filesizeBytes)]);
  assert.doesNotMatch(reader, /Size not known|At least/);
  // A caller that knows only the kind of download (the team dashboard while no model file is known): one row, the published total.
  const dashboard = await render({ category: 'language', items: [{ category: 'language' }], needBytes: both, needKnown: true });
  assert.deepEqual(metas(dashboard), [size(both)]);
  assert.doesNotMatch(dashboard, /Size not known|At least/);
  // A total that is a lower bound sizes nothing it does not know.
  const unknown = await render({ category: 'language', items: [{ category: 'language' }], needBytes: both, needKnown: false });
  assert.match(unknown, /Size not known/);
  // Parts of one pipeline still share a row; a language model's file is never merged with another's.
  assert.equal(presentation.downloadItems([{ name: 'wan2.2_high_q5.gguf', bytes: 1 }, { name: 'wan2.2_low_q5.gguf', bytes: 2 }], 'video').length, 1);
});

// Every figure on a card follows one rule, and its rows add up to its total as they read: the rows in the total's unit
// are rounded to its last decimal by largest remainder. Rounded on their own, two files of 1.04 GB read
// "1 GB + 1 GB = 2.1 GB", and the Smart Agents card read "7.5 GB + 12.3 GB + 3.9 GB = 23.6 GB". No row shows more than
// its own size rounded up in its own unit: an 80 MB LoRA reads "80 MB", never "0.1 GB".
test("a card's rows add up to its total exactly as they read", async () => {
  const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
  const metas = html => [...html.matchAll(/__meta">([^<]*)</g)].map(match => match[1]);
  const total = html => html.match(/__total[^>]*>([^<]*)</)?.[1];
  const gigabytes = text => Math.round(Number.parseFloat(text) * 10);
  const card = async bytes => render({ category: 'image', items: bytes.map((size, index) => ({ name: `part-${index}.gguf`, label: `Part ${index}`, bytes: size })) });
  const pair = await card([1.04e9, 1.04e9]);
  assert.deepEqual(metas(pair), ['1.1 GB', '1.0 GB']);
  assert.equal(total(pair), '2.1 GB');
  const agents = await card([7.46e9, 12.26e9, 3.88e9]);
  assert.equal(total(agents), '23.6 GB');
  assert.equal(metas(agents).map(gigabytes).reduce((a, b) => a + b, 0), gigabytes(total(agents)), metas(agents).join(' + '));
  const image = await render({ category: 'image', items: [
    { name: 'qwen-image-2.1-q4_k_m.gguf', bytes: 11.8e9 }, { name: 'qwen/qwen-image-2.1', bytes: 11.8e9 }, { name: 'qwen-image-2.1-lora.safetensors', bytes: 80e6 }] });
  assert.deepEqual(metas(image), ['11.8 GB', '11.8 GB', '80 MB']);
  assert.equal(total(image), '23.7 GB');
  // The image card: its model beside the 80 MB LoRA. The GB row aims at the total less the LoRA's share.
  const lora = await render({ category: 'image', items: [
    { name: 'qwen-image-2.1-q4_k_m.gguf', bytes: 12e9 }, { name: 'qwen-image-2.1-lora.safetensors', bytes: 80e6 }] });
  assert.deepEqual(metas(lora), ['12.0 GB', '80 MB']);
  assert.equal(total(lora), '12.1 GB');
  // A card of megabytes only adds up in megabytes.
  const small = await card([300.6e6, 300.6e6, 2.5e6]);
  // A row under 10 MB keeps the card's decimal, so it is not read as less than it holds.
  assert.deepEqual(metas(small), ['300.6 MB', '300.6 MB', '2.5 MB']);
  assert.equal(total(small), '603.7 MB');
  const tiny = await card([4.44e6, 4.44e6]);
  assert.deepEqual(metas(tiny), ['4.5 MB', '4.4 MB']);
  assert.equal(total(tiny), '8.9 MB');
  // Rows under 1 GB on a card counted in GB read in megabytes, each as it is.
  assert.deepEqual(presentation.rowSizes([950e6, 90e6, 90e6], english), { total: '1.1 GB', rows: ['950 MB', '90 MB', '90 MB'] });
  // A row too small for the total's last decimal reads in its own unit; the decimal is kept under 100 GB.
  assert.deepEqual(presentation.rowSizes([23.597e9, 3e6], english), { total: '23.6 GB', rows: ['23.6 GB', '3.0 MB'] });
  assert.deepEqual(presentation.rowSizes([99.97e9], english), { total: '100 GB', rows: ['100 GB'] });
  assert.deepEqual(presentation.rowSizes([1e9, null], english), { total: '1.0 GB', rows: ['1.0 GB', ''] });
  assert.equal(presentation.downloadSize(8e9, english), '8.0 GB');
  // A rounding that reaches the next threshold is carried before the decimals are chosen.
  assert.equal(presentation.downloadSize(99.96e9, english), '100 GB');
  assert.equal(presentation.downloadSize(99.94e9, english), '99.9 GB');
  assert.equal(presentation.downloadSize(9.96e6, english), '10 MB');
  assert.equal(presentation.downloadSize(999.96e6, english), '1.0 GB');
  assert.equal(presentation.downloadSize(9.96e3, english), '10 kB');
  // While a row in the total's unit holds under 10 of it, the total and its rows keep one decimal, past 100 GB too.
  assert.deepEqual(presentation.rowSizes([120.4e9, 3.4e9], english), { total: '123.8 GB', rows: ['120.4 GB', '3.4 GB'] });
  assert.deepEqual(presentation.rowSizes([120.4e6, 3.4e6], english), { total: '123.8 MB', rows: ['120.4 MB', '3.4 MB'] });
  assert.deepEqual(presentation.rowSizes([120.4e9, 30.4e9], english).total, '151 GB', 'no small row: the rule for 100 GB and over');
  assert.deepEqual(presentation.rowSizes([120.4e9, 80e6], english), { total: '120 GB', rows: ['120 GB', '80 MB'] },
    'a row in its own unit is shown whole, so it needs no decimal of the total');
  assert.deepEqual(presentation.rowSizes([1.04e9, 1.04e9], english), { total: '2.1 GB', rows: ['1.1 GB', '1.0 GB'] });
  // In French as in English.
  const french = (value, options) => new Intl.NumberFormat('fr', options).format(value);
  const spaced = text => text.replace(/\s/g, ' ');
  assert.deepEqual(presentation.rowSizes([120.4e9, 3.4e9], french).rows.map(spaced), ['120,4 Go', '3,4 Go']);
  assert.equal(spaced(presentation.downloadSize(99.96e9, french)), '100 Go');
});

// A disk with nothing free says so in words.
test('a card on a full disk says no space is free, never "0 kB is free"', async () => {
  const full = await render({ category: 'image', items: [{ name: 'model.gguf', label: 'Model', bytes: 2e9 }], freeBytes: 0 });
  assert.match(full, /Needs 2\.0 GB; no space is free on this computer/);
  assert.doesNotMatch(full, /0 kB|0\.0 kB/);
  const atLeast = await render({ category: 'image', items: [{ name: 'model.gguf', label: 'Model' }], needBytes: 2e9, needKnown: false, freeBytes: 0 });
  assert.match(atLeast, /Needs at least 2\.0 GB; no space is free on this computer/);
  // The figure quoted is the one the check compared: the plan's need when it is larger than the rows' total.
  const larger = await render({ category: 'image', items: [{ name: 'model.gguf', label: 'Model', bytes: 2e9 }], needBytes: 3e9, freeBytes: 0 });
  assert.match(larger, /Needs 3\.0 GB; no space is free on this computer/);
  for (const [locale, messages] of Object.entries(rcDownloadMessages)) {
    for (const key of ['noSpaceNone', 'noSpaceNoneAtLeast']) {
      assert.match(messages.rcDownloads[key], /\{size\}/, `${locale} ${key}`);
      assert.doesNotMatch(messages.rcDownloads[key], /\{free\}/, `${locale} ${key}`);
    }
  }
});
