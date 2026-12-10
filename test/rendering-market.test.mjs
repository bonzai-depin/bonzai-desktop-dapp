import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config/web3.config.js';
import { readFileSync } from 'node:fs';
import { weighRendering, weighsMarket, batchOf, providerFor, marketKey, ENVELOPE_BYTES, batchExecution, approvedProvider } from '../src/services/company/renderingMarket.js';
import { onSearching, searchingFor } from '../src/services/company/providerSearch.js';
import { checkNeed, REQUEST_BYTES } from '../src/shared/renderingProposal.js';
import { withShotTime, RENDER_TIMINGS_KEY } from '../src/shared/renderEstimate.js';

// A production is weighed against the owner's limit from what this device measured, and a proposal is
// filed only where the market serves the team, with a provider faster than this device whose offer
// is at the same settings. Every figure comes from code; the frames are sent at their render size.
const MUSIC = 'music-video-forge-v1.0.0', FULL = '512x288:240f:8s', LAST = '512x288:124f:8s';
const charter = { id: 'forge', template: { id: MUSIC }, workspace: { executionWorkflowId: MUSIC } };
const shots = (n) => Array.from({ length: n }, (_, index) => ({ index, duration: index === n - 1 ? 3.3 : 10, settings: index === n - 1 ? LAST : FULL, prompt: `Slow pan across scene ${index}`, frame: `/frames/${index}.png` }));
const state = (n, done = 0) => ({ workflowId: MUSIC, status: 'running', shots: shots(n), stages: Object.fromEntries(Array.from({ length: done }, (_, i) => [`video-${i}`, { status: 'completed' }])) });
const HASH = `0x${'ab'.repeat(32)}`;
const offer = (secondsPerShot, settings = FULL) => ({ title: 'Render Hall', price: '12.5', hash: HASH, rendering: { settings, secondsPerShot } });
const worker = (key, secondsPerShot, settings) => ({ key, peerId: `peer-${key}`, busy: false, grant: { capabilities: ['video'], tokenId: '7', collection: `0x${'5'.repeat(40)}`, offer: offer(secondsPerShot, settings) } });
function deps({ timings = {}, rules = [], workers = [worker('a', 95)], frameBytes = 30000 } = {}) {
  const store = new Map([[RENDER_TIMINGS_KEY, timings]]), calls = { filed: [], withdrawn: 0, encoded: 0 };
  return { calls, store, value: {
    store: { get: async (k, d) => (store.has(k) ? structuredClone(store.get(k)) : d), set: async (k, v) => { store.set(k, structuredClone(v)); } },
    rules: async () => rules, discover: async () => workers, quote: async () => ({ symbol: 'HALL' }),
    encodeFrame: async () => { calls.encoded++; return 'A'.repeat(Math.ceil(frameBytes / 3) * 4); }, keepFrame: async () => `/kept/${calls.encoded}.jpg`, readFrame: async () => 'A'.repeat(Math.ceil(frameBytes / 3) * 4),
    fileNeed: async (_id, input) => { calls.filed.push(input.need); return { id: 'action-1', payload: { need: input.need } }; },
    withdrawNeed: async () => { calls.withdrawn++; return 1; },
  } };
}
const measured = (seconds, n = 3) => { let t = {}; for (let i = 0; i < n; i++) t = withShotTime(t, FULL, seconds); return withShotTime(t, LAST, seconds / 2); };
const input = (s) => ({ charter, companyId: 'forge', issueId: 'task', workflowId: MUSIC, productionKey: `media-production/forge/task/${MUSIC}`, title: 'Night Train', state: s });

test('nothing is weighed, shown or filed where the market does not serve the team', async () => {
  const d = deps({ timings: measured(300) });
  assert.deepEqual(await weighRendering(input(state(19)), d.value), { status: 'unserved' });
  assert.equal(d.calls.filed.length + d.calls.withdrawn + d.calls.encoded, 0);
  assert.equal(d.store.size, 1, 'no market journal is written');
});

test('a production is weighed from this device\'s timings and filed with the provider\'s figures as posted', async (t) => {
  CONFIG.contributionEconomy.jobEscrowAddress = `0x${'4'.repeat(40)}`; CONFIG.companionTokenFactory.contractAddress = `0x${'5'.repeat(40)}`;
  t.after(() => { CONFIG.contributionEconomy.jobEscrowAddress = null; CONFIG.companionTokenFactory.contractAddress = null; });
  let d = deps();
  assert.equal((await weighRendering(input(state(19)), d.value)).status, 'unmeasured', 'not measured on this device yet: nothing is proposed from a guess');
  assert.equal(d.calls.filed.length, 0);
  d = deps({ timings: measured(150) });
  const within = await weighRendering(input(state(19)), d.value);
  assert.equal(within.status, 'within', '18 shots at 150 s and one at 75 s is under an hour');
  d = deps({ timings: measured(300), rules: [{ rule: 'render_limit', params: { minutes: 120 } }] });
  assert.equal((await weighRendering(input(state(19)), d.value)).status, 'within', 'the owner\'s own limit is the one compared');
  d = deps({ timings: measured(300), workers: [worker('slow', 400), worker('other', 50, '1024x576:240f:8s')] });
  assert.equal((await weighRendering(input(state(19)), d.value)).status, 'no-provider', 'a provider slower than this device, or at other settings, is no answer');
  d = deps({ timings: measured(300), workers: [worker('b', 120), worker('a', 95)] });
  const proposed = await weighRendering(input(state(19, 2)), d.value);
  assert.equal(proposed.status, 'proposed');
  const need = d.calls.filed[0];
  assert.deepEqual(checkNeed(need), need, 'the need passes the main process\'s own check unchanged');
  assert.equal(need.provider.worker, 'a', 'the fastest stated time per shot');
  assert.equal(need.provider.offerHash, HASH, 'the purchase names the offer the provider signed');
  assert.equal(need.provider.secondsPerShot, 95, 'and the time per shot the provider states, which the owner is shown');
  assert.deepEqual(need.price, { amount: '12.5', symbol: 'HALL' }, 'the price as posted, with the token\'s own symbol');
  assert.equal(need.shotsLeft, 17);
  assert.equal(need.estimateSeconds, 16 * 300 + 150);
  assert.deepEqual(need.batch.shots, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 'at most twelve, at the offer\'s settings, in order');
  assert.deepEqual(need.leaves.slice(0, 2), [{ what: 'frame', shot: 2, format: 'JPEG', bytes: 30000 }, { what: 'prompt', shot: 2, chars: 'Slow pan across scene 2'.length }]);
  assert.ok(need.batch.requestBytes <= REQUEST_BYTES && need.batch.requestBytes > ENVELOPE_BYTES);
  const journal = d.store.get(marketKey(input().productionKey));
  assert.equal(journal.weighed.status, 'proposed');
  assert.equal(Object.keys(journal.frames).length, 12, 'the frames sent are kept: the job sends exactly these bytes');
  const encoded = d.calls.encoded;
  await weighRendering(input(state(19, 3)), d.value);
  assert.equal(d.calls.encoded, encoded + 1, 'a frame already kept is not encoded again');
  // Large frames: as many as fit the 2 MiB request; the others stay to be rendered here.
  d = deps({ timings: measured(300), frameBytes: 400000 });
  await weighRendering(input(state(19)), d.value);
  assert.equal(d.calls.filed[0].batch.shots.length, 3);
  // Rendered here meanwhile: the need is gone and its proposal withdrawn.
  d = deps({ timings: measured(300) });
  assert.equal((await weighRendering(input(state(19, 17)), d.value)).status, 'within');
  assert.equal(d.calls.withdrawn, 1);
  assert.equal((await weighRendering(input({ ...state(19, 19), status: 'completed' }), d.value)).status, 'done');
});

test('a batch and a provider are chosen by code alone', () => {
  const frames = Object.fromEntries(shots(19).map((s) => [s.index, { base64: 'A'.repeat(40000) }]));
  assert.equal(batchOf(MUSIC, shots(19), frames, FULL).shots.length, 12);
  assert.equal(batchOf(MUSIC, shots(19), frames, LAST).shots.length, 1);
  assert.equal(providerFor([{ ...worker('busy', 10), busy: true }], FULL, 300), null, 'a busy provider is not proposed');
  assert.equal(providerFor([{ ...worker('two', 10), grant: { ...worker('two', 10).grant, capabilities: ['video', 'image'] } }], FULL, 300), null);
});

test('the network is asked only for a team the market serves and a production over its limit, and the studio is told while it is', async (t) => {
  // Peers' health and a quote read on chain are network calls made in the background after a shot.
  const key = input(state(19)).productionKey;
  let asked = 0;
  const counting = (d, gate = null) => { d.value.discover = async () => { asked++; if (gate) await gate; return [worker('a', 95)]; }; return d; };
  assert.equal(weighsMarket(charter), false, 'no market configured on the network: never weighed');
  await weighRendering(input(state(19)), counting(deps({ timings: measured(300) })).value);
  assert.equal(asked, 0);
  CONFIG.contributionEconomy.jobEscrowAddress = `0x${'4'.repeat(40)}`; CONFIG.companionTokenFactory.contractAddress = `0x${'5'.repeat(40)}`;
  t.after(() => { CONFIG.contributionEconomy.jobEscrowAddress = null; CONFIG.companionTokenFactory.contractAddress = null; });
  assert.equal(weighsMarket(charter), true);
  assert.equal(weighsMarket({ id: 'cmms', template: { id: 'maintenance' } }), false, 'a records team is never weighed');
  await weighRendering(input(state(19)), counting(deps({ timings: measured(150) })).value);
  assert.equal(asked, 0, 'within the owner\'s limit: no provider is looked for');
  // Over the limit, the search is said while it runs and nowhere else, then the line goes.
  let release; const gate = new Promise((r) => { release = r; });
  const seen = [], off = onSearching(() => seen.push(searchingFor('forge', key)));
  t.after(off);
  const weighing = weighRendering(input(state(19)), counting(deps({ timings: measured(300) }), gate).value);
  for (let i = 0; i < 50 && !asked; i++) await new Promise((r) => setImmediate(r));
  assert.equal(asked, 1);
  assert.equal(searchingFor('forge', key), true, 'the studio of this production');
  assert.equal(searchingFor('forge'), true, 'and the team\'s Review inbox');
  assert.equal(searchingFor('forge', `media-production/forge/other/${MUSIC}`), false, 'not another production');
  assert.equal(searchingFor('other-team'), false, 'not another team');
  release();
  assert.equal((await weighing).status, 'proposed');
  assert.equal(searchingFor('forge'), false);
  assert.deepEqual(seen, [true, false]);
  // The app's own ways: the market check comes before anything is loaded, and the network code loads only to search.
  const production = readFileSync('src/services/company/mediaProduction.js', 'utf8');
  assert.ok(production.indexOf('if (!weighsMarket(charter)) return;') > 0 && production.indexOf('if (!weighsMarket(charter)) return;') < production.indexOf('await defaultMarketDeps()'));
  const ways = readFileSync('src/services/company/renderingMarket.js', 'utf8');
  const body = ways.slice(ways.indexOf('export async function defaultMarketDeps'));
  assert.match(body, /discover: async \(\) => \(await import\('\.\.\/agentWorkers\.service\.js'\)\)/);
  assert.match(body, /quote: async \(worker\) => \(await import\('\.\.\/smartAgentJobs\.service\.js'\)\)/);
  assert.doesNotMatch(body.slice(0, body.indexOf('return {')), /agentWorkers|smartAgentJobs/, 'nothing network-bound is loaded up front');
});

test('a production weighed again while it is being weighed ends on its latest state', async (t) => {
  CONFIG.contributionEconomy.jobEscrowAddress = `0x${'4'.repeat(40)}`; CONFIG.companionTokenFactory.contractAddress = `0x${'5'.repeat(40)}`;
  t.after(() => { CONFIG.contributionEconomy.jobEscrowAddress = null; CONFIG.companionTokenFactory.contractAddress = null; });
  const d = deps({ timings: measured(300) });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const discover = d.value.discover;
  d.value.discover = async () => { await gate; return discover(); };
  const first = weighRendering(input(state(19, 2)), d.value);
  // Fifteen more shots rendered here while the first state was being weighed.
  const second = weighRendering(input(state(19, 17)), d.value);
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(b.status, 'within', 'the latest state is weighed, not left behind the first');
  assert.equal(a.status, 'within', 'every caller hears the outcome of the latest state');
  assert.equal(d.calls.filed.length, 1);
  assert.equal(d.calls.withdrawn, 1, 'the proposal filed from the older state is withdrawn: a shot rendered here is never bought');
});

test('an approved purchase funds exactly the shots and frames the owner approved, from the provider approved', async () => {
  const productionKey = `media-production/forge/task/${MUSIC}`;
  const funding = { provider: { worker: 'a', peerId: 'peer-a', offerHash: HASH }, price: { amount: '12.5', symbol: 'HALL' }, shots: [2, 3], productionKey };
  const store = new Map([[productionKey, state(19, 2)], [marketKey(productionKey), { frames: { 2: { source: '/frames/2.png', path: '/kept/2.jpg' }, 3: { source: '/frames/3.png', path: '/kept/3.jpg' } } }]]);
  const read = [];
  const job = { store: { get: async (k, d) => structuredClone(store.get(k) ?? d) }, readFrame: async (path) => { read.push(path); return `bytes-of-${path}`; } };
  const execution = await batchExecution(funding, job);
  assert.equal(execution.capability, 'video');
  assert.deepEqual(execution.input.shots.map((s) => [s.prompt, s.image_base64]), [['Slow pan across scene 2', 'bytes-of-/kept/2.jpg'], ['Slow pan across scene 3', 'bytes-of-/kept/3.jpg']], 'the frames kept when it was weighed: the bytes the owner was told would leave');
  store.get(marketKey(productionKey)).frames[3].source = '/frames/3-redrawn.png';
  await assert.rejects(batchExecution(funding, job), /changed since it was approved/);
  await assert.rejects(batchExecution({ ...funding, shots: [2, 40] }, job), /no longer in the production/);
  const workers = [worker('b', 50), { ...worker('a', 95), peerId: 'peer-a2' }, worker('a', 95)];
  assert.equal((await approvedProvider(funding, async () => workers)).peerId, 'peer-a', 'the worker approved, at the peer approved first');
  assert.equal((await approvedProvider(funding, async () => workers.slice(0, 2))).peerId, 'peer-a2', 'the same worker reached at another peer');
  assert.equal(await approvedProvider(funding, async () => [worker('b', 50)]), null, 'another provider is never funded in its place');
});
