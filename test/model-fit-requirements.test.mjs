import test from 'node:test';
import assert from 'node:assert/strict';
import { listAllLLMs } from '../src/skills/flagship.js';
import { readFileSync } from 'node:fs';
import { composerWaits, deviceFit, modelFamily, smallerThatFits, splitByFit, withRoleModel } from '../src/services/company/workerModels.js';
import { agentModelOverride } from '../src/services/company/teamCapabilities.js';

// "Download Required" lists only what fits this device: a model that does not fit is said as such,
// with the smaller version that does, computed by the fit service. Fixture hardware only.
const catalog = listAllLLMs().filter(model => !model.draft);
const spec = key => catalog.find(model => model.key === key);
const laptop = { memBudget: 16e9, vram: 0, platform: 'darwin', gpu: 'Apple M2' };
const workstation = { memBudget: 256e9, vram: 0, platform: 'darwin', gpu: 'Apple M3 Ultra' };

test('a model of one line keeps its family whatever its size', () => {
  assert.equal(modelFamily(spec('llm_qwen3_5_0_8b')), 'qwen3_5');
  assert.equal(modelFamily(catalog.find(model => model.baseKey === 'qwen3_5_35b_a3b')), 'qwen3_5');
  assert.equal(modelFamily(catalog.find(model => model.baseKey === 'gemma_3_12b')), modelFamily(catalog.find(model => model.baseKey === 'gemma_3_1b')));
  assert.notEqual(modelFamily(catalog.find(model => model.baseKey === 'gemma_3_12b')), modelFamily(catalog.find(model => model.baseKey === 'gemma_4_31b_it')));
});

test('a model too large for this device is not offered for download, and its smaller version is named by the fit service', () => {
  const large = catalog.find(model => model.baseKey === 'qwen3_5_122b_a10b' && model.tier === 'q4');
  const small = spec('llm_qwen3_5_4b');
  assert.equal(deviceFit(large, laptop).fit.tier, 3, 'the fixture model does not fit a 16 GB laptop');
  const { fit, tooLarge } = splitByFit([large, small], catalog, laptop);
  assert.deepEqual(fit.map(model => model.key), [small.key]);
  assert.equal(tooLarge.length, 1);
  const smaller = tooLarge[0].smaller;
  assert.ok(smaller, 'a smaller version of the family fits');
  assert.equal(modelFamily(smaller), 'qwen3_5');
  assert.ok(smaller.parameters < large.parameters || smaller.tier !== large.tier);
  assert.ok(deviceFit(smaller, laptop).fit.tier < 3, 'the smaller version does fit');
  // The largest that fits: nothing bigger in the family fits.
  for (const other of catalog.filter(model => modelFamily(model) === 'qwen3_5' && model.parameters > smaller.parameters && model.key !== large.key))
    if (other.parameters < large.parameters) assert.equal(deviceFit(other, laptop).fit.tier, 3, other.key);
  // On a device that holds it, the same model is simply a download.
  assert.equal(splitByFit([large], catalog, workstation).tooLarge.length, 0);
});

test('when the device cannot tell, nothing is withheld and no smaller version is invented', () => {
  const large = catalog.find(model => model.baseKey === 'qwen3_5_122b_a10b' && model.tier === 'q4');
  assert.equal(splitByFit([large], catalog, null).fit.length, 1);
  assert.equal(smallerThatFits(large, catalog, null), null);
});

test('using the smaller version moves only the custom agents on that model', () => {
  const charter = { roles: { CEO: { companion: 'custom', llm: 'llm_big' }, Writer: { companion: 'builtin', llm: 'llm_big' }, Editor: { companion: 'custom', llm: 'llm_other' } } };
  const next = withRoleModel(charter, 'llm_big', 'llm_small', id => id === 'custom');
  assert.deepEqual(Object.fromEntries(Object.entries(next.roles).map(([key, role]) => [key, role.llm])), { CEO: 'llm_small', Writer: 'llm_big', Editor: 'llm_other' });
  assert.equal(charter.roles.CEO.llm, 'llm_big', 'the team is not changed until saved');
});

test('a built-in member never makes its team wait on a model, and the composer waits only for what the owner can do', () => {
  // A built-in member brings its own model: its role's model is never run, so it is never asked for. Before this,
  // the goal room listed it as needed, its smaller version moved nothing, and the composer stayed blocked.
  const agents = [{ id: 'custom', isCustom: true }, { id: 'builtin' }];
  const charter = { roles: { CEO: { companion: 'builtin', llm: 'llm_big' }, Writer: { companion: 'custom', llm: 'llm_other' } } };
  assert.equal(agentModelOverride(charter, 'CEO', agents), null, 'the built-in member runs on its own model');
  assert.equal(agentModelOverride(charter, 'Writer', agents), 'llm_other');
  const room = readFileSync('src/components/company/CompanyGoalRoom.vue', 'utf8');
  assert.match(room, /missing: Boolean\(agentModelOverride\(props\.charter, key, smartAgentCatalog\.agents\) && /, 'the goal room asks only for models a member runs on');
  // The composer waits for a download or for the smaller version that fits, never for nothing.
  assert.equal(composerWaits([], []), false);
  assert.equal(composerWaits([{ key: 'llm_other' }], []), true, 'a download the owner can start');
  assert.equal(composerWaits([], [{ key: 'llm_big', smaller: { key: 'llm_small' } }]), true, 'a smaller version the owner can choose');
  assert.equal(composerWaits([], [{ key: 'llm_big', smaller: null }]), false, 'too large with nothing smaller: said, and nothing blocked');
  assert.equal(room.match(/\(!replyThread && composerWaits\)/g)?.length, 2, 'the field and the send button both follow it');
});

test('nothing is offered for download before the device\'s memory is read', () => {
  // Before the read, every model looks like one that fits: a model too large for the device could be fetched.
  // Once read (or when the device cannot tell, as above), the fit decides.
  for (const [file, download, card] of [
    ['src/components/company/CompanyGoalRoom.vue', 'async function downloadMissingModels() {', /:disabled="!hardwareRead"/],
    ['src/components/company/CompanyDashboard.vue', 'async function downloadMissingRoleModels() {', /:disabled="isCancellingRoleDownloads \|\| !hardwareRead"/],
  ]) {
    const view = readFileSync(file, 'utf8');
    assert.match(view, /hardwareRead = ref\(false\)/, `${file}: unread at first`);
    assert.match(view, /systemInformation\?\.\(\)\)\.catch\(\(\) => null\) \|\| null; hardwareRead\.value = true; \}\);/, `${file}: read once the device answers or cannot`);
    const start = view.indexOf(download);
    assert.match(view.slice(start, view.indexOf('\n', view.indexOf('\n', start) + 1)), /!hardwareRead\.value\) return;/, `${file}: the download itself waits`);
    assert.ok((view.match(new RegExp(card.source, 'g')) || []).length >= 1, `${file}: the button says it waits`);
    assert.equal((view.match(/:disabled-reason="hardwareRead \? '' : \$t\('companyScreen\.fitReading'\)"/g) || []).length, (view.match(/!hardwareRead"/g) || []).length, `${file}: every held button says why`);
  }
  const catalog = readFileSync('src/i18n/screen-company.js', 'utf8');
  const row = catalog.match(/fitReading: \[(.*)\],/)?.[1];
  assert.ok(row, 'the reason is in the catalog');
  assert.equal(JSON.parse(`[${row}]`).filter((text) => text.trim()).length, 7, 'in all seven languages');
});
