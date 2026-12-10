import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MARKET_ACTIONS, MARKET_LIMITS, NAMED_MODEL_LIMIT, SELLING_ACTIONS, marketConfigured, marketLimit, marketServes, roleMarketActions, workerRunAllowed } from '../src/shared/jobMarket.js';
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

test('what the market cannot buy is said, never proposed, and only where the market exists', async () => {
  // Speech captions: no provider transcribes speech, and a request carries only about thirty seconds of sound. Paid viewer requests:
  // no settlement. A named model: a job cannot name its model.
  assert.equal(marketLimit({ templateId: 'video-captioning-v1.0.0' }, configured), MARKET_LIMITS['video-captioning']);
  assert.equal(marketLimit({ charter: { template: { id: 'live-streaming-v1.0.0' } } }, configured), MARKET_LIMITS['live-streaming']);
  assert.match(MARKET_LIMITS['video-captioning'], /parole/);
  // Said as it is: a request can carry sound, about thirty seconds of it (2 MiB); what is missing is a transcription.
  assert.match(MARKET_LIMITS['video-captioning'], /transcrit la parole/);
  assert.match(MARKET_LIMITS['video-captioning'], /trente secondes/);
  assert.doesNotMatch(MARKET_LIMITS['video-captioning'], /ne peut pas transporter/);
  const { operationText } = await import('../src/i18n/operations.js');
  assert.match(operationText(MARKET_LIMITS['video-captioning'], 'en'), /no provider transcribes speech, and a request carries only about thirty seconds/);
  for (const locale of ['es', 'ja', 'ko', 'ru', 'zh']) assert.match(operationText(MARKET_LIMITS['video-captioning'], locale), /2 (MiB|МиБ)/, `${locale}: the same sentence`);
  assert.match(NAMED_MODEL_LIMIT, /nommer son modèle/);
  for (const templateId of ['video-captioning-v1.0.0', 'live-streaming-v1.0.0']) {
    assert.equal(marketLimit({ templateId }, unset), null, `${templateId}: no market wording where there is no market`);
    assert.equal(marketServes({ templateId }, configured), false, `${templateId} gets no proposal`);
  }
  for (const id of MEDIA_WORKFLOW_IDS) assert.equal(marketLimit({ templateId: id }, configured), null, id);
  assert.equal(marketLimit({ templateId: 'maintenance' }, configured), null);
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
