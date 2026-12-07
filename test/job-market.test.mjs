import test from 'node:test';
import assert from 'node:assert/strict';
import { MARKET_ACTIONS, marketConfigured, marketServes } from '../src/shared/jobMarket.js';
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
