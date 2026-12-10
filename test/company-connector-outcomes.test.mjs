import test from 'node:test';
import assert from 'node:assert/strict';
import { executeConnectorAction } from '../src/services/company/connectorExecutors.js';
import { createTaskExecution, runTaskExecution } from '../src/services/company/taskExecution.js';

function provider({ connectors, respond }) {
  const rows = structuredClone(connectors), requests = [];
  globalThis.window = { electronAPI: {
    db: { connectors: {
      list: async () => rows,
      get: async (_company, id) => rows.find(row => row.id === id) || null,
      getByKind: async (_company, kind) => rows.find(row => row.kind === kind && row.status === 'active') || null,
      update: async (_company, id, patch) => Object.assign(rows.find(row => row.id === id), patch),
    } },
    companyConnector: { request: async spec => { requests.push(spec); return { data: await respond(spec, requests.length) }; } },
  } };
  return { rows, requests };
}
const twilio = { id: 'sms', kind: 'twilio', status: 'active', accountIdentifier: 'AC-test' };
const runStep = async (action, dispatch) => (await runTaskExecution({ execution: createTaskExecution([action]), save: async () => {}, gate: async () => ({ pass: true }), dispatch })).steps[0];

test('an error before any provider request stays correctable; one after a request needs owner review', async () => {
  // Business reason: a missing sender number or disconnected tool sent nothing, so
  // the agent may fix the input. Only a request that may have been accepted is uncertain.
  const { requests } = provider({ connectors: [twilio], respond: async () => { throw new Error('socket hang up'); } });
  const invalid = await runStep({ type: 'twilio.sendSMS', to: '+33100000000', body: 'Hello' },
    action => executeConnectorAction('team', action.type, action, 'team:task:step1'));
  assert.equal(requests.length, 0);
  assert.equal(invalid.status, 'failed');
  assert.equal(invalid.safeToRevise, true);

  const lost = await runStep({ type: 'twilio.sendSMS', to: '+33100000000', from: '+33200000000', body: 'Hello' },
    action => executeConnectorAction('team', action.type, action, 'team:task:step1'));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].idempotencyKey, 'team:task:step1');
  assert.equal(lost.status, 'unknown', 'a lost connection after sending is never treated as “not sent”');
  assert.notEqual(lost.safeToRevise, true);

  // Offline, or refused outright by the provider: the single request did nothing.
  for (const message of ['NOT_SENT: The provider could not be reached (ENOTFOUND). Nothing was sent; check the network connection.', 'HTTP 422: recipient is not a valid number']) {
    provider({ connectors: [twilio], respond: async () => { throw new Error(`Error invoking remote method 'company-connector:request': Error: ${message}`); } });
    const refused = await runStep({ type: 'twilio.sendSMS', to: '+33100000000', from: '+33200000000', body: 'Hello' },
      action => executeConnectorAction('team', action.type, action, 'key'));
    assert.equal(refused.status, 'failed', message);
    assert.equal(refused.safeToRevise, true, message);
  }
  for (const message of ['HTTP 500: upstream error', 'HTTP 429: slow down', 'The operation was aborted due to timeout']) {
    provider({ connectors: [twilio], respond: async () => { throw new Error(message); } });
    const uncertain = await runStep({ type: 'twilio.sendSMS', to: '+33100000000', from: '+33200000000', body: 'Hello' },
      action => executeConnectorAction('team', action.type, action, 'key'));
    assert.equal(uncertain.status, 'unknown', message);
  }

  provider({ connectors: [], respond: async () => ({}) });
  const disconnected = await runStep({ type: 'slack.postMessage', channel: '#ops', text: 'Hi' },
    action => executeConnectorAction('team', action.type, action, 'key'));
  assert.equal(disconnected.status, 'failed');
  assert.equal(disconnected.safeToRevise, true);
  assert.match(disconnected.error, /slack connector is not active/);
});

test('WhatsApp templates are addressed on the WhatsApp channel', async () => {
  const { requests } = provider({ connectors: [twilio], respond: async () => ({ sid: 'SM1', status: 'queued' }) });
  await executeConnectorAction('team', 'whatsapp.sendTemplate', { to: '+33100000000', from: '+33200000000', templateId: 'HX1', vars: { 1: 'Ada' } }, 'key');
  const form = new URLSearchParams(requests[0].body);
  assert.equal(form.get('To'), 'whatsapp:+33100000000');
  assert.equal(form.get('From'), 'whatsapp:+33200000000');
  assert.equal(form.get('ContentSid'), 'HX1');
});

test('a partly failed SMS broadcast reports who was reached so nobody is messaged twice', async () => {
  provider({ connectors: [twilio], respond: async (spec, count) => {
    if (count === 2) throw new Error('HTTP 400: invalid number');
    return { sid: `SM${count}`, status: 'queued' };
  } });
  const result = await executeConnectorAction('team', 'twilio.broadcastSMS', { from: '+33200000000', body: 'Closed Monday', recipients: ['+331', 'bad', '+333'] }, 'key');
  assert.deepEqual(result.delivered, ['+331', '+333']);
  assert.deepEqual(result.failed.map(item => item.to), ['bad']);
  assert.match(result.summary, /2 messages accepted.*1 not sent \(bad\)/);
});

test('QuickBooks receives its own invoice and payment objects, never the raw action', async () => {
  // Business reason: an invoice the accounting system rejects is not an invoice.
  const qbo = { id: 'books', kind: 'quickbooks', status: 'active', accountIdentifier: '123' };
  const { requests } = provider({ connectors: [qbo], respond: async spec => spec.method === 'GET'
    ? { Invoice: { Id: '77', CustomerRef: { value: 'C9' } } } : spec.url.includes('/invoice') ? { Invoice: { Id: '77', DocNumber: '1001' } } : { Payment: { Id: 'P1' } } });
  const action = { type: 'qbo.createInvoice', stepId: 'step1', reason: 'bill the visit', customerId: 'C9', dueDate: '2026-12-01', currency: 'EUR',
    lines: [{ description: 'Maintenance visit', quantity: 2, unitPrice: 60 }, { description: 'Filter', amount: 15.5, itemId: '4' }] };
  const invoice = await executeConnectorAction('team', action.type, action, 'team:task:step1');
  assert.equal(invoice.id, '77');
  const body = JSON.parse(requests[0].body);
  // Review 30: the invoice carries the currency its figure was read in.
  assert.deepEqual(Object.keys(body).sort(), ['CurrencyRef', 'CustomerRef', 'DueDate', 'Line']);
  assert.deepEqual(body.CurrencyRef, { value: 'EUR' });
  assert.deepEqual(body.Line.map(line => line.Amount), [120, 15.5]);
  assert.deepEqual(body.Line[1].SalesItemLineDetail.ItemRef, { value: '4' });
  assert.match(requests[0].url, /requestid=[0-9a-f]{40}$/);
  await executeConnectorAction('team', 'qbo.createInvoice', action, 'team:task:step1');
  assert.equal(requests[1].url, requests[0].url, 'a repeat of the same step carries the same QuickBooks request id');

  await executeConnectorAction('team', 'qbo.recordPayment', { type: 'qbo.recordPayment', invoiceId: '77', amount: 135.5, currency: 'EUR', method: 'transfer' }, 'team:task:step2');
  const payment = JSON.parse(requests.at(-1).body);
  assert.deepEqual([payment.TotalAmt, payment.Line[0].Amount, payment.CurrencyRef], [135.5, 135.5, { value: 'EUR' }]);
  assert.deepEqual(payment.CustomerRef, { value: 'C9' }, 'the customer comes from the invoice, not from a guess');
  assert.deepEqual(payment.Line[0].LinkedTxn, [{ TxnId: '77', TxnType: 'Invoice' }]);
  await assert.rejects(executeConnectorAction('team', 'qbo.createInvoice', { customerId: 'C9', lines: [] }, 'k'), error => error.beforeDispatch === true && /at least one line/.test(error.message));
});

// Review 32: a Stripe refund reads its charge before it writes the refund. The read changes nothing, so a refund
// refused after it, by the check of the charge here or outright by Stripe, did nothing and can be corrected; only a
// refund request that may have been accepted is uncertain.
test('a refund refused after reading its charge stays correctable; one that may have been accepted needs review', async () => {
  const stripe = { id: 'stripe', kind: 'stripe', status: 'active', accountIdentifier: 'acct_1' };
  const refund = { type: 'stripe.refund', chargeId: 'ch_1', amount: 40, currency: 'EUR' };
  const charge = (currency) => ({ id: 'ch_1', amount: 5000, amount_refunded: 0, currency });
  const run = async (respond) => {
    const { requests } = provider({ connectors: [stripe], respond });
    const step = await runStep(refund, (action) => executeConnectorAction('team', action.type, action, 'team:task:refund'));
    return { step, sent: requests.map((r) => r.method || 'GET') };
  };
  const answers = (write) => async (spec) => ((spec.method || 'GET') === 'GET' ? charge('eur') : write());
  // The charge is in dollars: the check refuses before anything is written.
  const mismatch = await run(async () => charge('usd'));
  assert.deepEqual([mismatch.sent, mismatch.step.status, mismatch.step.safeToRevise], [['GET'], 'failed', true]);
  // Stripe refuses the refund outright, or cannot be reached: the only write did nothing.
  for (const message of ['HTTP 400: Charge ch_1 has already been refunded.', 'NOT_SENT: The provider could not be reached (ENOTFOUND). Nothing was sent; check the network connection.']) {
    const refused = await run(answers(async () => { throw new Error(message); }));
    assert.deepEqual([refused.sent, refused.step.status, refused.step.safeToRevise], [['GET', 'POST'], 'failed', true], message);
  }
  // The charge could not be read: nothing was written, whatever the reason.
  const unread = await run(async () => { throw new Error('The operation was aborted due to timeout'); });
  assert.deepEqual([unread.sent, unread.step.status, unread.step.safeToRevise], [['GET'], 'failed', true]);
  // The refund request was sent and its answer lost or failed: Stripe may have accepted it.
  for (const message of ['The operation was aborted due to timeout', 'HTTP 500: upstream error', 'HTTP 429: slow down']) {
    const lost = await run(answers(async () => { throw new Error(message); }));
    assert.equal(lost.step.status, 'unknown', message);
    assert.notEqual(lost.step.safeToRevise, true, message);
  }
  const done = await run(answers(async () => ({ id: 're_1', status: 'succeeded' })));
  assert.equal(done.step.status, 'completed');
});

test('only a rejected credential disconnects a tool', async () => {
  // Business reason: "card expired" or a 403 rate limit must not disable every
  // later action of the team until someone reconnects the tool by hand.
  for (const [message, status] of [['HTTP 402: Your card has expired.', 'active'], ['HTTP 403: rate limit exceeded', 'active'],
    ['HTTP 404: Invoice 401 not found', 'active'], ['HTTP 401: Unauthorized', 'expired'], ['HTTP 400: invalid_grant', 'expired']]) {
    const { rows } = provider({ connectors: [twilio], respond: async () => { throw new Error(message); } });
    await assert.rejects(executeConnectorAction('team', 'twilio.sendSMS', { to: '+331', from: '+332', body: 'x' }, 'key'));
    assert.equal(rows[0].status, status, message);
  }
});

test('a provider that was never reached is reported as not sent; a timeout is not', async () => {
  const { connectorFetch } = await import('../src/main/connectors/http.js');
  const unreachable = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  await assert.rejects(connectorFetch('https://api.example.invalid/x', { method: 'POST' }, async () => { throw unreachable; }), /NOT_SENT: .*ENOTFOUND/);
  const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  await assert.rejects(connectorFetch('https://api.example.invalid/x', { method: 'POST' }, async () => { throw timeout; }), error => !/NOT_SENT/.test(error.message));
});

test('a Shopify refund sends the currency the owner approved, and goes nowhere without it or its transaction', async () => {
  // Business reason: the shop refunds in the order's currency. A refund approved as "40 €" must reach Shopify as
  // 40 EUR, never as a bare 40 the shop reads in its own currency; without the original transaction nothing leaves.
  const shop = { id: 'shop', kind: 'shopify', status: 'active', accountIdentifier: 'atelier.myshopify.com' };
  const { requests } = provider({ connectors: [shop], respond: async () => ({ refund: { id: 9 } }) });
  await assert.rejects(executeConnectorAction('team', 'shopify.refundOrder', { orderId: '1', amount: 40, currency: 'EUR' }, 'key'), /transaction ID is required/);
  // Review 30: the currency is read with the amount, and none is sent without it.
  await assert.rejects(executeConnectorAction('team', 'shopify.refundOrder', { orderId: '1', transactionId: 't-1', amount: 40 }, 'key'), /NOT_SENT: the amount has no currency/);
  assert.equal(requests.length, 0);
  await executeConnectorAction('team', 'shopify.refundOrder', { orderId: '1', transactionId: 't-1', amount: 40, currency: 'eur' }, 'key');
  const sent = JSON.parse(requests[0].body).refund;
  // Review 28: the figure sent is the one the card headlined, read by the refund's reader, at the euro's two decimals.
  assert.deepEqual([sent.currency, sent.transactions[0].amount, sent.transactions[0].parent_id], ['EUR', '40.00', 't-1']);
});
