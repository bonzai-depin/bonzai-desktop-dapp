import test from 'node:test';
import assert from 'node:assert/strict';
import { walletFailure, isWalletDeclined, DECLINED_KEY } from '../src/services/walletFailure.js';
import { workflowFailureMessages } from '../src/i18n/workflow-failures.js';

// A failed wallet or network step, as the views that sign show it (src/services/walletFailure.js): a request the owner
// declined reads the same in every view, a refusal a service wrote for the owner reads in the owner's language with
// nothing behind it, and anything else is the view's own sentence with the raw words kept for the tooltip only.
test('a request declined in the wallet says so, in every view the same, with nothing behind it', () => {
  for (const error of [{ code: 'ACTION_REJECTED', shortMessage: 'user rejected action' }, { code: 4001 }, { info: { error: { code: 4001 } } }, { error: { code: 4001 } }]) {
    assert.ok(isWalletDeclined(error));
    assert.deepEqual(walletFailure(error, 'rewards.failStake'), { key: DECLINED_KEY, detail: null });
  }
  for (const locale of Object.keys(workflowFailureMessages)) assert.equal(typeof workflowFailureMessages[locale].workflowFailure.walletDeclined, 'string', locale);
  assert.deepEqual(walletFailure({ code: 4001 }, 'rewards.failStake', 'rewards.declined'), { key: 'rewards.declined', detail: null });
});

test('a refusal written for the owner keeps its own sentence; anything else is the step\'s, with its words for the tooltip', () => {
  const refusal = Object.assign(new Error('Job not found on this network.'), { catalogKey: 'protocolRecovery.errJobNotFound' });
  assert.deepEqual(walletFailure(refusal, 'protocolRecovery.failInspect'), { key: 'protocolRecovery.errJobNotFound', detail: null });
  assert.deepEqual(walletFailure(Object.assign(new Error('could not coalesce error'), { shortMessage: 'execution reverted: 0x7a1b' }), 'rewards.failClaim'), { key: 'rewards.failClaim', detail: 'execution reverted: 0x7a1b' });
  assert.deepEqual(walletFailure('Rewards RPC unavailable.', 'rewards.failBasket'), { key: 'rewards.failBasket', detail: 'Rewards RPC unavailable.' });
  assert.deepEqual(walletFailure(null, 'rewards.failBasket'), { key: 'rewards.failBasket', detail: null });
});
