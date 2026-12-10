// A PayPal payout executor, as a new connector would add it (PayPal Payouts v1: POST /v1/payments/payouts, each item's
// amount is { currency, value }), declared three ways for the registry walk in test/approval-card.test.mjs to judge
// (review 30): with no declaration, as a money mover with no reader, and as one that says it moves no money.
const payout = async ({ params, call }) => call({
  url: "https://api-m.paypal.com/v1/payments/payouts",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sender_batch_header: { sender_batch_id: "batch-1", email_subject: "Payment" },
    items: [{ recipient_type: "EMAIL", receiver: params.to, amount: { value: String(params.amount), currency: params.currency } }],
  }),
});

export const PAYOUT_ACTION = { type: "paypal.sendPayout", to: "supplier@example.test", amount: "120.00", currency: "EUR" };

export const PAYPAL_VARIANTS = Object.freeze({
  undeclared: { "paypal.sendPayout": { run: payout } },
  noReader: { "paypal.sendPayout": { moves: "money", run: payout } },
  saysNone: { "paypal.sendPayout": { moves: "none", run: payout } },
});
