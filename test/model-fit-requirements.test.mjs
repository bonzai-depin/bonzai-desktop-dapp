import test from 'node:test';
import assert from 'node:assert/strict';
import { listAllLLMs } from '../src/skills/flagship.js';
import { deviceFit, modelFamily, smallerThatFits, splitByFit, withRoleModel } from '../src/services/company/workerModels.js';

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
