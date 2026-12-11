import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MARKET_ACTIONS, NAMED_MODEL_LIMIT, SELLING_ACTIONS, marketConfigured, marketServes, roleMarketActions, workerRunAllowed } from '../src/shared/jobMarket.js';
import { MEDIA_WORKFLOW_IDS } from '../src/skills/mediaProduction.js';

// Fixture addresses only.
const configured = { contributionEconomy: { jobEscrowAddress: `0x${'4'.repeat(40)}` }, companionTokenFactory: { contractAddress: `0x${'5'.repeat(40)}` } };
const unset = { contributionEconomy: { jobEscrowAddress: null }, companionTokenFactory: { contractAddress: null } };

test('the market exists only where its escrow and token factory are configured on the network', () => {
  assert.equal(marketConfigured(unset), false, 'unset addresses are the default: no market');
  assert.equal(marketConfigured(configured), true);
  assert.equal(marketConfigured({ contributionEconomy: configured.contributionEconomy }), false, 'an escrow without its token factory cannot fund a job');
  assert.equal(marketConfigured({ ...unset, smartAgentIssuance: { factoryAddress: `0x${'6'.repeat(40)}` }, contributionEconomy: configured.contributionEconomy }), true);
});

test('only a media production team is ever served by the market; a records team never is', () => {
  for (const id of MEDIA_WORKFLOW_IDS) {
    assert.equal(marketServes({ templateId: id }, configured), true, id);
    assert.equal(marketServes({ templateId: id }, unset), false, `${id} without a configured market`);
  }
  for (const templateId of ['maintenance', 'sales', 'purchasing', 'grants', 'video-captioning-v1.0.0', '', undefined])
    assert.equal(marketServes({ templateId }, configured), false, `records team ${templateId}`);
  assert.deepEqual([...MARKET_ACTIONS].sort(), ['smartAgent.acceptJob', 'smartAgent.runWorker', 'smartAgent.submitResult', 'smartAgent.withdrawEarnings']);
});

test('what the market cannot buy is said where the owner meets it, and nothing is kept for teams no one can form', async () => {
  // A job cannot name its model: said beside the model's fit, where the owner chooses one, in their language.
  assert.match(NAMED_MODEL_LIMIT, /nommer son modèle/);
  const { operationText } = await import('../src/i18n/operations.js');
  const english = operationText(NAMED_MODEL_LIMIT, 'en');
  assert.match(english, /a job cannot name/);
  for (const locale of ['es', 'ja', 'ko', 'ru', 'zh']) {
    const said = operationText(NAMED_MODEL_LIMIT, locale);
    assert.ok(said && said !== NAMED_MODEL_LIMIT && said !== english, `${locale}: said in its language (${said})`);
  }
  assert.match(readFileSync('src/components/company/CompanyModelFit.vue', 'utf8'), /\$ui\(NAMED_MODEL_LIMIT\)/);
  // Review 49. Two more sentences, on speech captions and on paid viewer requests, were keyed on "video-captioning"
  // and "live-streaming". Those are companion skills, never a team's template: every skill that is not a media
  // production is formed as a records team, which the market does not serve. No owner could read them, so nothing
  // of them is kept. A limit a media team meets is written through the catalog, keyed on that team's template.
  const market = await import('../src/shared/jobMarket.js');
  assert.deepEqual(Object.keys(market).filter((name) => /limit/i.test(name)), ['NAMED_MODEL_LIMIT']);
  for (const templateId of ['video-captioning-v1.0.0', 'live-streaming-v1.0.0']) assert.equal(marketServes({ templateId }, configured), false, `${templateId} gets no proposal`);
  assert.doesNotMatch(readFileSync('src/components/company/CompanyDashboard.vue', 'utf8'), /marketLimit|team-agent-market__limit/);
  const copy = readFileSync('src/i18n/operations-copy.json', 'utf8');
  assert.doesNotMatch(copy, /sous-titres de la parole ne s’achètent pas|demandes payantes du public ne sont pas proposées/, 'no sentence waits in the catalog for a team that cannot exist');
});

test('a role sells nothing until the selling test exists, and buys only the batch the owner funded', () => {
  // A team sells once its "Delivered when" test passed ten times in a row unattended (TEAM_OUTCOMES); nothing
  // counts those passes yet, so taking a job and sending its result are never a role's to propose.
  assert.deepEqual([...SELLING_ACTIONS].sort(), ['smartAgent.acceptJob', 'smartAgent.submitResult']);
  assert.deepEqual(roleMarketActions().sort(), ['smartAgent.runWorker', 'smartAgent.withdrawEarnings']);
  assert.deepEqual(roleMarketActions({ sellingTestPassed: true }).sort(), [...MARKET_ACTIONS].sort());
  // Buying: the video batch of a purchase the owner filed, approved and funded, named by its funded job.
  const funded = ['7'];
  assert.equal(workerRunAllowed({ capability: 'video', job: { jobId: '7' } }, funded), true);
  assert.equal(workerRunAllowed({ capability: 'video', job: { jobId: 7 } }, funded), true, 'a job id read back as a number');
  assert.equal(workerRunAllowed({ capability: 'text', job: { jobId: '7' } }, funded), false, 'any other paid capability');
  assert.equal(workerRunAllowed({ capability: 'video', job: { jobId: '8' } }, funded), false, 'a job the owner did not fund');
  assert.equal(workerRunAllowed({ capability: 'video' }, funded), false, 'no job at all');
  assert.equal(workerRunAllowed({ capability: 'video', job: { jobId: '7' } }, []), false, 'nothing funded');
});

test('the dispatcher grants and runs the market only as the rules above allow, and records teams get no hire panel', () => {
  const dispatcher = readFileSync('src/services/company/dispatcher.js', 'utf8');
  assert.match(dispatcher, /allowed\.push\(\.\.\.roleMarketActions\(\)\)/, 'roles are granted the held list, not every market action');
  const run = dispatcher.slice(dispatcher.indexOf("case 'smartAgent.runWorker'"));
  assert.ok(run.indexOf('workerRunAllowed(') > 0 && run.indexOf('workerRunAllowed(') < run.indexOf('executeCompanyWorker('), 'checked before any job is sent');
  // Hiring sends the team's work to a provider: the panel follows the same rule as the dispatcher.
  const dashboard = readFileSync('src/components/company/CompanyDashboard.vue', 'utf8');
  assert.match(dashboard, /const marketReady = computed\(\(\) => marketServes\(/);
  assert.doesNotMatch(dashboard, /marketConfigured\(\)/);
});

// The owner approves an agent's withdrawal on the balance its card showed. The escrow withdraws the agent's whole
// balance in that currency, so if more has settled since, the same approval would move money the owner never saw:
// the withdrawal is refused before any signer is asked for, and only the approved balance goes to the wallet.
test('an agent withdrawal moves only the balance the owner approved', async () => {
  const { ethers } = await import('ethers');
  const { CONFIG } = await import('../src/config/web3.config.js');
  const { BonzaiJobEscrowABI } = await import('../src/contracts/abi/BonzaiJobEscrow.abi.js');
  const worker = `0x${'7'.repeat(40)}`, currency = `0x${'8'.repeat(40)}`, jobId = ethers.id('fixture job');
  Object.assign(CONFIG.contributionEconomy, configured.contributionEconomy);
  CONFIG.companionTokenFactory = { ...CONFIG.companionTokenFactory, ...configured.companionTokenFactory };
  const iface = new ethers.Interface([...BonzaiJobEscrowABI, 'function decimals() view returns(uint8)', 'function symbol() view returns(string)']);
  let balance = 150n, signerAsked = 0, sent = null;
  const call = async ({ data }) => {
    const method = iface.getFunction(data.slice(0, 10));
    if (method.name === 'jobs') return iface.encodeFunctionResult(method, [`0x${'6'.repeat(40)}`, worker, 1n, 150n, ethers.ZeroHash, ethers.ZeroHash, ethers.ZeroHash, 4]);
    if (method.name === 'jobTerms') return iface.encodeFunctionResult(method, [ethers.ZeroAddress, 0, 0, 0, 0, 0]);
    if (method.name === 'jobCurrency') return iface.encodeFunctionResult(method, [currency]);
    if (method.name === 'tokenWithdrawable') return iface.encodeFunctionResult(method, [balance]);
    if (method.name === 'decimals') return iface.encodeFunctionResult(method, [6]);
    if (method.name === 'symbol') return iface.encodeFunctionResult(method, ['AGENT']);
    throw new Error(`Unexpected call ${method.name}`);
  };
  const provider = { call, send: async () => ethers.toBeHex(Number(CONFIG.contributionEconomy.chainId || 1)) };
  globalThis.__withdrawalWeb3 = { state: { walletAddress: null }, getProvider: async () => provider };
  globalThis.__withdrawalWallets = { getAgentJobSigner: async () => { signerAsked++; return { provider, call, getAddress: async () => worker, sendTransaction: async (tx) => { sent = tx; throw new Error('Stopped at wallet review'); } }; } };
  const url = new URL('../src/services/smartAgentJobs.service.js', import.meta.url);
  let source = readFileSync(url, 'utf8')
    .replace(/^import \{ web3Service \} from .*;?$/m, 'const web3Service = globalThis.__withdrawalWeb3;')
    .replace(/^import \{ walletProviderService \} from .*;?$/m, 'const walletProviderService = globalThis.__withdrawalWallets;');
  source = source.replace(/from ['"]([^'"]+)['"]/g, (_, specifier) => `from '${specifier.startsWith('.') ? new URL(specifier, url).href : import.meta.resolve(specifier)}'`);
  const { withdrawAgentJobPayment, agentWithdrawalFigures } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const agent = { id: 'agent-1' };
  // The figure the card shows: the exact units, and the same balance in the token's own precision and symbol.
  assert.deepEqual(await agentWithdrawalFigures(jobId), { amountUnits: '150', amount: '0.00015', currency: 'AGENT', wallet: worker });
  // Approved at 100, 150 now: refused, and no signer is asked for.
  await assert.rejects(withdrawAgentJobPayment(agent, jobId, { approved: true, expectedUnits: '100', expectedWallet: worker }), /balance changed/);
  // The balance is the one approved, but not the wallet: refused too.
  await assert.rejects(withdrawAgentJobPayment(agent, jobId, { approved: true, expectedUnits: '150', expectedWallet: `0x${'9'.repeat(40)}` }), /another wallet/);
  await assert.rejects(withdrawAgentJobPayment(agent, jobId, { approved: true, expectedUnits: '150' }), /another wallet/);
  // An approval that named no balance is not an approval of this one.
  await assert.rejects(withdrawAgentJobPayment(agent, jobId, { approved: true }), /balance changed/);
  assert.equal(signerAsked, 0);
  // The balance approved is the balance there: the withdrawal goes to the wallet for review.
  await assert.rejects(withdrawAgentJobPayment(agent, jobId, { approved: true, expectedUnits: '150', expectedWallet: worker.toUpperCase().replace('0X', '0x') }), /Stopped at wallet review/);
  assert.equal(signerAsked, 1);
  assert.equal(iface.parseTransaction(sent).name, 'withdrawTokenPayments');
});

// A role may propose a withdrawal, but the figure on its card is read by code at the gate: what the agent wrote in
// the amount, currency or units fields is dropped, and an unreadable balance leaves none, so it cannot be allowed.
test('a role-proposed withdrawal carries the balance code read, never the one the agent wrote', async () => {
  const { withWithdrawalFigures } = await import('../src/services/company/dispatcher.js');
  const { approvalCard } = await import('../src/services/company/approvalCard.js');
  const worker = `0x${'7'.repeat(40)}`, agentWallet = `0x${'9'.repeat(40)}`;
  const proposed = { type: 'smartAgent.withdrawEarnings', agentId: 'a', jobId: '0x01', amount: '1', currency: 'BNZ', amountUnits: '1', wallet: agentWallet, params: { amount: '1', total: '1', wallet: agentWallet } };
  const read = await withWithdrawalFigures(proposed, async () => ({ amountUnits: '150000000000000000000', amount: '150.0', currency: 'BNZ', wallet: worker }));
  // Review 28: every amount the agent wrote is dropped, a total too, so none is left to disagree with the balance read.
  assert.deepEqual([read.amount, read.amountUnits, read.wallet, read.params], ['150.0', '150000000000000000000', worker, {}]);
  assert.deepEqual(approvalCard(read).missing, []);
  // The card names the wallet code read, not one the agent wrote.
  assert.equal(approvalCard(read).leaves.to, worker);
  const unread = await withWithdrawalFigures(proposed, async () => { throw new Error('market unreachable'); });
  assert.equal(unread.amount ?? unread.amountUnits ?? unread.wallet ?? unread.params.amount ?? unread.params.wallet, undefined);
  assert.deepEqual(approvalCard(unread).missing, ['amount', 'currency', 'wallet']);
  // Written deeper, where the card also reads, the agent's figures are dropped too: the balance and the wallet stay
  // missing and the withdrawal cannot be allowed.
  const buried = { ...proposed, input: { data: { amount: '9', currency: 'BNZ', wallet: agentWallet } }, params: { payload: { amount: '9', currency: 'BNZ', wallet: agentWallet, amountUnits: '9' } }, payload: { lines: [{ wallet: agentWallet }] } };
  const unreadBuried = await withWithdrawalFigures(buried, async () => { throw new Error('market unreachable'); });
  assert.doesNotMatch(JSON.stringify(unreadBuried), /"(?:amount|currency|amountUnits|wallet)"/, JSON.stringify(unreadBuried));
  assert.deepEqual(approvalCard(unreadBuried).missing, ['amount', 'currency', 'wallet']);
  const readBuried = await withWithdrawalFigures(buried, async () => ({ amountUnits: '150000000000000000000', amount: '150.0', currency: 'BNZ', wallet: worker }));
  assert.equal(approvalCard(readBuried).leaves.to, worker);
  assert.deepEqual([readBuried.input.data, readBuried.params.payload], [{}, {}]);
});
