// Review 32: what a money executor sends is what its card headlines, whatever an agent wrote. Each executor writes the
// amount and currency fields of its body from its reader's answer, in the provider's own form, and overwrites whatever
// the payload held there (item 1); a payload that is no plain object is unreadable (item 4). A property test generates
// payloads of every shape for each money executor and reads each body as its provider documents it. A sentinel sweep
// walks the whole registry: a figure written under any amount-like key reaches a body only when the executor declares
// money and the card's amount says it, or as a price a card that moves no money shows (item 9).
import test from "node:test";
import assert from "node:assert/strict";

const { executeConnectorAction, SUPPORTED_CONNECTOR_ACTIONS, CONNECTOR_EXECUTORS, movesOf, connectorKindOf } = await import("../src/services/company/connectorExecutors.js");
const { FINANCE_ACTIONS } = await import("../src/services/company/finance/actions.js");
const { SENT_AMOUNT, sentAmount, sendable, unitsText } = await import("../src/shared/sentAmounts.js");
const { ACTION_FACTS, withLedgerCurrency } = await import("../src/shared/actionFacts.js");
const { approvalCard } = await import("../src/services/company/approvalCard.js");
const { amountValue } = await import("../src/services/company/approvalArguments.js");
const { PAYPAL_VARIANTS, PAYOUT_ACTION } = await import("./fixtures/company/paypal-payout.mjs");

// One connector account per kind the registry's executors go through.
const kinds = [...new Set([...SUPPORTED_CONNECTOR_ACTIONS].map(connectorKindOf).filter(Boolean))];
const rows = kinds.map((kind) => ({ id: `c-${kind}`, kind, status: "active", accountIdentifier: kind === "shopify" ? "shop.example.test" : "realm-1" }));
// The provider's answers: a Stripe charge in the currency the action names (Stripe refunds in the charge's currency, and
// the executor compares them before anything is sent), the invoice a QuickBooks payment reads its customer from.
const answer = (spec, action) => /\/v1\/charges\//.test(spec.url)
  ? { id: "ch_1", currency: String(action.currency ?? "eur").trim().toLowerCase(), amount: "999999999999999999", amount_refunded: 0 }
  : /\/invoice\/[^/?]+\?/.test(spec.url) ? { Invoice: { CustomerRef: { value: "1" } } }
    : { id: "x1", ok: true, ts: "1", refund: { id: "r1" }, properties: {}, client_invoice: { id: "x1" }, product: { id: "p1" } };
const mockWindow = (requests, action) => ({ electronAPI: {
  db: { connectors: { list: async () => rows, get: async (_c, id) => rows.find((r) => r.id === id) || null, getByKind: async (_c, kind) => rows.find((r) => r.kind === kind) || null, update: async () => null } },
  companyConnector: { request: async (spec) => { requests.push(spec); return { data: answer(spec, action) }; } },
} });
// Runs an action through the app's own executor, or through `executor` directly (a mutation the checks must catch).
async function run(action, executor = null) {
  const requests = [], saved = globalThis.window;
  globalThis.window = mockWindow(requests, action);
  let error = null;
  try {
    if (executor) await executor.run({ actionType: action.type, params: { ...action }, connector: { accountIdentifier: "realm-1" }, idempotencyKey: "t:task:step", call: async (spec) => { requests.push(spec); return answer(spec, action); } });
    else await executeConnectorAction("team", action.type, { ...action }, "team:task:step");
  } catch (e) { error = e; } finally { globalThis.window = saved; }
  return { requests: requests.filter((r) => r.method && r.method !== "GET"), error };
}

// ── A body read as its provider reads it, independently of the app's readers ──
// JSON with every number kept as the text it was written in ("#400.25"), so a figure past 2^53 is read whole and a
// figure sent as text ("400.25") is told apart from a JSON number.
function exactJSON(text) {
  let out = "", inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) { out += c; if (c === "\\") { out += text[i + 1]; i += 1; } else if (c === '"') inString = false; continue; }
    if (c === '"') { inString = true; out += c; continue; }
    const number = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (number && /[-\d]/.test(c)) { out += JSON.stringify(`#${number[0]}`); i += number[0].length - 1; continue; }
    out += c;
  }
  return JSON.parse(out);
}
const PLAIN = /^\d+(?:\.\d+)?$/;
const jsonNumber = (value) => { if (typeof value !== "string" || !value.startsWith("#") || !PLAIN.test(value.slice(1))) throw new Error(`not a plain JSON number: ${JSON.stringify(value)}`); return value.slice(1); };
const plainText = (value) => { if (typeof value !== "string" || !PLAIN.test(value)) throw new Error(`not a plain figure as text: ${JSON.stringify(value)}`); return value; };
const frac = (t) => { const [w, f = ""] = t.split("."); return { n: BigInt(w + f), s: f.length }; };
const times = (...fs) => ({ n: fs.reduce((a, f) => a * f.n, 1n), s: fs.reduce((a, f) => a + f.s, 0) });
// A figure in minor units of d decimals: exactly, or rounded half up where the provider rounds a product.
const exactIn = ({ n, s }, d) => { if (s <= d) return n * 10n ** BigInt(d - s); const u = 10n ** BigInt(s - d); if (n % u) throw new Error(`${n}e-${s} is no whole number of 10^-${d}`); return n / u; };
const halfUp = ({ n, s }, d) => { if (s <= d) return n * 10n ** BigInt(d - s); const u = 10n ** BigInt(s - d); return (n % u) * 2n >= u ? n / u + 1n : n / u; };
const ISO = /^[A-Z]{3}$/;
// ISO 4217 decimals as this runtime knows them; Stripe counts ISK and UGX in hundredths.
const decimalsOf = (code, stripe = false) => (stripe && ["ISK", "UGX"].includes(code) ? 2 : new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits);
const code = (value, { lower = false } = {}) => {
  if (typeof value !== "string" || (lower ? !/^[a-z]{3}$/.test(value) : !ISO.test(value))) throw new Error(`not a currency code as the provider reads it: ${JSON.stringify(value)}`);
  return value.toUpperCase();
};
const form = (body) => Object.fromEntries(new URLSearchParams(body));
const sum = (list) => list.reduce((a, b) => a + b, 0n);
// What each provider is sent, as its API documents it: { minor, currency } (null when the body names no amount).
// A document passed through states its currency once, where its provider reads it. A currency left anywhere else in
// it (an object beside the code, a line's or an allocation's own) is a second one the provider may read instead.
const CURRENCY_KEY = /^(?:currency|currency_?(?:id|code|iso)|currencyref)$/i;
function oneCurrency(body, ...allowed) {
  const found = [];
  (function walk(value, path) {
    if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}${index}.`));
    if (value == null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) { if (CURRENCY_KEY.test(key)) found.push(path + key); else walk(inner, `${path}${key}.`); }
  })(body, "");
  const extra = found.filter((path) => !allowed.some((ok) => (ok instanceof RegExp ? ok.test(path) : ok === path)));
  if (extra.length) throw new Error(`a second currency at ${extra.join(", ")}`);
}
const PROVIDER = {
  "stripe.refund": (raw, action) => { const b = form(raw); if (!/^\d+$/.test(b.amount)) throw new Error("amount"); return { minor: BigInt(b.amount), currency: code(String(action.currency ?? "").trim().toLowerCase(), { lower: true }) }; },
  "stripe.chargeOnFile": (raw) => { const b = form(raw); if (!/^\d+$/.test(b.amount)) throw new Error("amount"); return { minor: BigInt(b.amount), currency: code(b.currency, { lower: true }) }; },
  "stripe.addInvoiceItem": (raw) => {
    const b = form(raw);
    if (!/^\d+$/.test(b.amount) || Object.keys(b).some((k) => /unit_amount|price/.test(k))) throw new Error("amount");
    return { minor: BigInt(b.amount), currency: code(b.currency, { lower: true }) };
  },
  "shopify.refundOrder": (raw) => { const b = exactJSON(raw).refund, c = code(b.currency); return { minor: exactIn(frac(plainText(b.transactions[0].amount)), decimalsOf(c)), currency: c }; },
  "hubspot.createDeal": (raw) => {
    const p = exactJSON(raw).properties;
    if (p.amount == null && p.deal_currency_code == null) return { minor: null, currency: null };
    const c = code(p.deal_currency_code);
    return { minor: exactIn(frac(plainText(p.amount)), decimalsOf(c)), currency: c };
  },
  "qbo.payBill": (raw) => quickBooksPayment(exactJSON(raw)),
  "qbo.recordPayment": (raw) => quickBooksPayment(exactJSON(raw)),
  // Intuit: a sale adds its Amount (Qty × UnitPrice when it states them), a group its sales, a discount subtracts, a
  // subtotal counts nothing, the stated tax is added.
  "qbo.createInvoice": (raw) => {
    const b = exactJSON(raw), c = code(b.CurrencyRef?.value), d = decimalsOf(c);
    oneCurrency(b, "CurrencyRef");
    let taxed = false;
    const sale = (l) => {
      const amount = exactIn(frac(jsonNumber(l.Amount)), d), detail = l.SalesItemLineDetail || {};
      // A unit price is the JSON number QuickBooks multiplies: one sent as the text the agent wrote is not.
      if (detail.UnitPrice != null && halfUp(times(frac(jsonNumber(detail.Qty)), frac(jsonNumber(detail.UnitPrice))), d) !== amount) throw new Error("Amount is not Qty × UnitPrice");
      const tax = detail.TaxCodeRef?.value;
      if (tax != null && String(tax).trim() !== "" && String(tax).toUpperCase() !== "NON") taxed = true;
      return amount;
    };
    let total = 0n;
    for (const l of b.Line) {
      if (l.DetailType === "SalesItemLineDetail") total += sale(l);
      else if (l.DetailType === "GroupLineDetail") total += sum(l.GroupLineDetail.Line.map(sale));
      else if (l.DetailType === "DiscountLineDetail") total -= exactIn(frac(jsonNumber(l.Amount)), d);
      else if (l.Amount != null) throw new Error(`a ${l.DetailType} line carries an amount`);
    }
    if (b.TxnTaxDetail?.TotalTax != null) total += exactIn(frac(jsonNumber(b.TxnTaxDetail.TotalTax)), d);
    else if (taxed) throw new Error("QuickBooks would add the tax of a line's code to this total");
    return { minor: total, currency: c };
  },
  // Sage: quantity × unit price, less the discount amount, plus the tax amount, on each line; a payment's total, which
  // its allocations share out.
  "sage.recordPayment": (raw) => {
    const b = exactJSON(raw), doc = b.contact_payment || b, c = code(doc.currency_id), d = decimalsOf(c);
    oneCurrency(b, b.contact_payment ? "contact_payment.currency_id" : "currency_id");
    const minor = exactIn(frac(jsonNumber(doc.total_amount)), d);
    const parts = (doc.allocated_artefacts || []).filter((a) => a.amount != null).map((a) => exactIn(frac(jsonNumber(a.amount)), d));
    if (parts.length && sum(parts) !== minor) throw new Error("allocations do not make the total");
    return { minor, currency: c };
  },
  "sage.createInvoice": (raw) => {
    const b = exactJSON(raw), doc = b.sales_invoice || b, c = code(doc.currency_id), d = decimalsOf(c);
    oneCurrency(b, b.sales_invoice ? "sales_invoice.currency_id" : "currency_id");
    for (const l of doc.invoice_lines) {
      // Sage applies one discount to a line: a percentage beside the amount the reader counted is a second one.
      if (l.discount_percentage != null && l.discount_amount != null) throw new Error("a line states its discount twice");
      // Sage computes the VAT of a line's rate when the line states none: the total would be more than was read.
      // An empty id names no rate.
      if (l.tax_rate_id != null && String(l.tax_rate_id).trim() !== "" && l.tax_amount == null) throw new Error("Sage would add the tax of a line's rate to this total");
    }
    return { minor: sum(doc.invoice_lines.map((l) => halfUp(times(frac(jsonNumber(l.quantity)), frac(jsonNumber(l.unit_price))), d)
      - (l.discount_amount != null ? exactIn(frac(jsonNumber(l.discount_amount)), d) : 0n) + (l.tax_amount != null ? exactIn(frac(jsonNumber(l.tax_amount)), d) : 0n))), currency: c };
  },
  // Qonto: quantity × unit price × (1 − a percentage discount, or less an absolute one) × (1 + VAT rate), as text.
  "qonto.createInvoice": (raw) => {
    const b = exactJSON(raw), c = code(b.currency), d = decimalsOf(c);
    oneCurrency(b, "currency", /^items\.\d+\.unit_price\.currency$/);
    let total = { n: 0n, s: 0 };
    const add = (x, y) => { const s = Math.max(x.s, y.s); return { n: x.n * 10n ** BigInt(s - x.s) + y.n * 10n ** BigInt(s - y.s), s }; };
    for (const i of b.items) {
      if (code(i.unit_price.currency) !== c) throw new Error("an item in another currency");
      let net = times(frac(plainText(i.quantity)), frac(plainText(i.unit_price.value)));
      if (i.discount) {
        const v = frac(plainText(i.discount.value));
        net = i.discount.type === "percentage" ? times(net, { n: 10n ** BigInt(v.s) - v.n, s: v.s }) : add(net, { n: -v.n, s: v.s });
      }
      const r = frac(plainText(i.vat_rate));
      total = add(total, times(net, { n: 10n ** BigInt(r.s) + r.n, s: r.s }));
    }
    return { minor: exactIn(total, d), currency: c };
  },
};
function quickBooksPayment(b) {
  oneCurrency(b, "CurrencyRef");
  const c = code(b.CurrencyRef?.value), d = decimalsOf(c), minor = exactIn(frac(jsonNumber(b.TotalAmt)), d);
  const parts = (b.Line || []).filter((l) => l.Amount != null).map((l) => exactIn(frac(jsonNumber(l.Amount)), d));
  if (parts.length && sum(parts) !== minor) throw new Error("lines do not make the total");
  return { minor, currency: c };
}

// The labels a card blocks on for its amount.
const AMOUNT_LABELS = new Set(["amount", "currency", "currencies", "amountZero", "amountUnreadable", "taxAmount", "amounts", "amountReader"]);
const amountOf = (card) => card.args.find((a) => a.label === "Amount")?.value ?? null;

/**
 * Item 1's property, for one action: what leaves is what the reader read, exactly, in the provider's own form, and the
 * card headlines it; a card that can be allowed sends it; one blocked on its amount sends nothing. Returns the
 * problems found.
 */
async function judge(action, executor = null) {
  const sent = sentAmount(action.type, action), card = approvalCard(action), { requests, error } = await run(action, executor);
  const problems = [], tag = `${action.type} ${JSON.stringify(action).slice(0, 220)}`;
  const blockedOnAmount = card.missing.some((label) => AMOUNT_LABELS.has(label));
  if (requests.length > 1) problems.push(`${tag}: ${requests.length} requests`);
  if (requests.length && (blockedOnAmount || !sent || !(sent.minor != null || sent.none))) problems.push(`${tag}: sent though its card is blocked on ${card.missing.join(",")}`);
  if (!card.missing.length && !requests.length) problems.push(`${tag}: allowed, and the executor sent nothing: ${error?.message}`);
  if (requests.length && sent && (sent.minor != null || sent.none)) {
    let body;
    try { body = PROVIDER[action.type](requests[0].body, action); } catch (e) { problems.push(`${tag}: the body is not the provider's own form (${e.message}): ${requests[0].body.slice(0, 300)}`); }
    if (body) {
      const expected = sent.none ? [null, null] : [BigInt(sent.minor), sent.currency];
      if (String([body.minor, body.currency]) !== String(expected)) problems.push(`${tag}: the body sends ${body.minor} ${body.currency}, the reader read ${expected.join(" ")}: ${requests[0].body.slice(0, 300)}`);
    }
    if (!sent.none && amountOf(card) !== amountValue("amount", unitsText(sent), { currency: sent.currency })) problems.push(`${tag}: the card headlines ${amountOf(card)}`);
  }
  return problems;
}

// A valid action of each money mover: what an agent writes for it.
const SEEDS = {
  "stripe.refund": [{ chargeId: "ch_1", amount: "90.50", currency: "EUR" }, { chargeId: "ch_1", amount: 1200, currency: "JPY" }],
  "stripe.chargeOnFile": [{ customerId: "cus_1", paymentMethodId: "pm_1", amount: 12.3, currency: "eur" }],
  "stripe.addInvoiceItem": [{ payload: { customer: "cus_1", invoice: "in_1", amount: 4550, currency: "eur" } },
    // Minor units and a currency as an agent may write them: with spaces, in capitals.
    { payload: { customer: "cus_1", invoice: "in_1", amount: " 4550 ", currency: " EUR" } }],
  "shopify.refundOrder": [{ orderId: "1001", transactionId: "t1", amount: "19.99", currency: "EUR" }],
  "hubspot.createDeal": [{ name: "Contrat", stage: "appointmentscheduled", amount: "2500", currency: "EUR" }],
  "qbo.payBill": [{ currency: "EUR", payload: { VendorRef: { value: "7" }, TotalAmt: 400.25, PayType: "Check" } },
    { currency: "JPY", payload: { VendorRef: { value: "7" }, TotalAmt: 400, PayType: "Check", Line: [{ Amount: 250, LinkedTxn: [{ TxnId: "1", TxnType: "Bill" }] }, { Amount: 150, LinkedTxn: [{ TxnId: "2", TxnType: "Bill" }] }] } }],
  "qbo.recordPayment": [{ invoiceId: "42", amount: "75.10", currency: "EUR" }, { currency: "EUR", payload: { CustomerRef: { value: "1" }, TotalAmt: "80.00" } }],
  "qbo.createInvoice": [{ customerId: "1", currency: "EUR", lines: [{ description: "Visite", quantity: 3, unitPrice: "33.33" }, { description: "Pièce", amount: "10.5" }] },
    { currency: "EUR", payload: { CustomerRef: { value: "1" }, Line: [{ Amount: 120, DetailType: "SalesItemLineDetail", SalesItemLineDetail: { Qty: 2, UnitPrice: 60 } }] } },
    { currency: "USD", payload: { CustomerRef: { value: "1" }, TxnTaxDetail: { TotalTax: 5 }, Line: [{ Amount: 50, DetailType: "SalesItemLineDetail" }, { Amount: 50, DetailType: "SubTotalLineDetail", SubTotalLineDetail: {} },
      { Amount: 5, DetailType: "DiscountLineDetail", DiscountLineDetail: { PercentBased: true, DiscountPercent: 10 } }, { Amount: 2, DetailType: "SalesItemLineDetail" }] } },
    // A unit price and a quantity written as text, a line that names its own currency, a tax code with the tax stated.
    { currency: "EUR", payload: { CustomerRef: { value: "1" }, TxnTaxDetail: { TotalTax: "24.00" }, Line: [{ Amount: "120.00", DetailType: "SalesItemLineDetail", currency_code: "EUR",
      SalesItemLineDetail: { Qty: "2", UnitPrice: " 60.0 ", TaxCodeRef: { value: "TAX" } } }] } }],
  "sage.recordPayment": [{ currency: "EUR", payload: { contact_payment: { contact_id: "c1", total_amount: "120.00", currency_id: "EUR", allocated_artefacts: [{ artefact_id: "a1", amount: "70" }, { artefact_id: "a2", amount: "50.00" }] } } },
    // The currency as Sage returns it (an object) beside its code, and an allocation that names its own.
    { payload: { contact_id: "c1", total_amount: 80, currency_id: " eur ", currency: { id: "EUR", displayed_as: "Euro (EUR)" }, allocated_artefacts: [{ artefact_id: "a1", amount: "80.0", currency_id: "EUR" }] } }],
  "sage.createInvoice": [{ currency: "EUR", payload: { sales_invoice: { contact_id: "c1", invoice_lines: [{ description: "Visite", quantity: "2", unit_price: "45.50" }] } } },
    { payload: { sales_invoice: { contact_id: "c1", currency_id: "GBP", invoice_lines: [{ description: "Visite", quantity: 1, unit_price: "10.0", discount_amount: "1.0", tax_amount: "0.83", net_amount: "9.0", total_amount: "9.83" }] } } },
    // A discount stated as its percentage and its amount, a tax rate with its amount, a line that names its currency.
    { payload: { sales_invoice: { contact_id: "c1", currency_id: "EUR", currency: { id: "eur" }, invoice_lines: [{ description: "Contrat", quantity: "1", unit_price: "100", discount_percentage: "10",
      discount_amount: "10.00", tax_rate_id: "FR_STANDARD", tax_amount: "18.00", currency_id: "EUR" }] } } }],
  "qonto.createInvoice": [{ payload: { client_id: "c1", issue_date: "2026-12-10", due_date: "2027-01-10", currency: "EUR", payment_methods: { iban: "FR7630006000011234567890189" },
    items: [{ title: "Visite", quantity: "2", unit_price: { value: "45.50", currency: "EUR" }, vat_rate: "0.2" }, { title: "Remise", quantity: "1", unit_price: { value: "100" }, vat_rate: "0.055", discount: { type: "percentage", value: "0.1" } }] } }],
};

// ── The generator: a fixed seed, so a failure is the same failure on every run ──
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const CURRENCIES = ["EUR", "eur", " eur ", "Eur", "JPY", " jpy", "KWD", "USD", "usd", "GBP", "ISK", "", "  ", null, {}, { value: "" }, { value: "EUR" }, { value: " jpy " },
  { name: "US Dollar" }, { value: 978 }, ["EUR"], 978, "EURO", "XXX", "€", { id: "USD" }, { id: " eur " }];
const AMOUNTS = ["400", " 400 ", 400, 400.5, "400.50", "400.505", "0", 0, "0.00", "-5", "1e3", 1e21, "12,50", "", "  ", null, [400], { value: "400" }, "007", "9007199254740993.33",
  "0.005", "1200", 1200, "90071992547409.93", "120", 120, "80", "45.50", "70", "50", true];
const NOT_OBJECTS = ["x", "", [], 42, true, null];
const CURRENCY_PATHS = ["currency", "payload.currency", "payload.CurrencyRef", "payload.CurrencyRef.value", "payload.currency_id", "payload.contact_payment.currency_id", "payload.contact_payment.currency",
  "payload.sales_invoice.currency_id", "payload.sales_invoice.currency", "payload.items.0.unit_price.currency", "payload.items.1.unit_price.currency", "currencyFrom",
  "payload.sales_invoice.invoice_lines.0.currency_id", "payload.contact_payment.allocated_artefacts.0.currency_id", "payload.allocated_artefacts.0.currency_id", "payload.Line.0.currency_code",
  "payload.Line.0.CurrencyRef", "payload.currency_code"];
const AMOUNT_PATHS = ["amount", "payload.amount", "payload.TotalAmt", "payload.Line.0.Amount", "payload.Line.1.Amount", "payload.Line.0.SalesItemLineDetail.UnitPrice", "payload.Line.0.SalesItemLineDetail.Qty",
  "payload.TxnTaxDetail.TotalTax", "payload.total_amount", "payload.contact_payment.total_amount", "payload.contact_payment.allocated_artefacts.0.amount", "payload.sales_invoice.invoice_lines.0.unit_price",
  "payload.sales_invoice.invoice_lines.0.quantity", "payload.sales_invoice.invoice_lines.0.tax_amount", "payload.sales_invoice.invoice_lines.0.discount_amount", "payload.sales_invoice.total_amount",
  "payload.items.0.unit_price.value", "payload.items.0.unit_price", "payload.items.0.quantity", "payload.items.0.vat_rate", "payload.items.0.total_amount", "lines.0.amount", "lines.0.unitPrice",
  "lines.1.amount", "lines.1.quantity", "amountCents", "params.amount", "input.amount", "payload.unit_amount", "payload.price", "payload.Line.0.Total",
  "payload.sales_invoice.invoice_lines.0.discount_percentage"];
// What says "tax this line": a Sage tax rate, a QuickBooks tax code.
const TAX_PATHS = ["payload.sales_invoice.invoice_lines.0.tax_rate_id", "payload.invoice_lines.0.tax_rate_id", "payload.Line.0.SalesItemLineDetail.TaxCodeRef", "payload.Line.1.SalesItemLineDetail.TaxCodeRef"];
const TAXES = ["FR_STANDARD", "GB_ZERO", { value: "TAX" }, { value: "NON" }, { value: " non " }, "", null];
// The tax a document states, which an agent may leave out while its lines still say "tax this".
const STATED_TAX = ["payload.TxnTaxDetail.TotalTax", "payload.TxnTaxDetail", "payload.sales_invoice.invoice_lines.0.tax_amount"];
const STRUCTURES = ["payload", "payload.Line", "payload.items", "payload.contact_payment", "payload.sales_invoice", "payload.sales_invoice.invoice_lines", "lines", "payload.CurrencyRef", "payload.Line.0", "payload.items.0"];
function setPath(root, path, value) {
  const keys = path.split(".");
  let node = root;
  for (const key of keys.slice(0, -1)) {
    if (node[key] == null || typeof node[key] !== "object") node[key] = /^\d+$/.test(keys[keys.indexOf(key) + 1] || "") ? [] : {};
    node = node[key];
  }
  if (value === undefined) delete node[keys.at(-1)]; else node[keys.at(-1)] = value;
}
const pick = (next, list) => list[Math.floor(next() * list.length)];
function generate(type, next) {
  const action = { type, ...structuredClone(pick(next, SEEDS[type])) };
  for (let n = 1 + Math.floor(next() * 4); n > 0; n -= 1) {
    const roll = next();
    try {
      if (roll < 0.35) setPath(action, pick(next, CURRENCY_PATHS), structuredClone(pick(next, CURRENCIES)) ?? (next() < 0.5 ? undefined : null));
      else if (roll < 0.75) setPath(action, pick(next, AMOUNT_PATHS), structuredClone(pick(next, AMOUNTS)) ?? (next() < 0.5 ? undefined : null));
      else if (roll < 0.85) { const path = pick(next, STRUCTURES); setPath(action, path, next() < 0.5 ? structuredClone(pick(next, NOT_OBJECTS)) : [structuredClone(path.split(".").reduce((v, k) => v?.[k], action) ?? {})]); }
      else if (roll < 0.92) setPath(action, pick(next, [...CURRENCY_PATHS, ...AMOUNT_PATHS]), undefined);
      else if (roll < 0.945) setPath(action, pick(next, TAX_PATHS), structuredClone(pick(next, TAXES)) ?? undefined);
      else if (roll < 0.97) setPath(action, pick(next, STATED_TAX), undefined);
      // An agent that marks its currency as the ledger's (item 7): only the gate says so.
      else action.currencyFrom = "ledger";
    } catch { /* a path through a value that holds none */ }
  }
  // An agent's action arrives as JSON; the gate fills a ledger currency where it names none, before any card is shown.
  const parsed = JSON.parse(JSON.stringify(action));
  if (next() < 0.3) withLedgerCurrency(parsed, pick(next, ["JPY", "EUR", "KWD", null]));
  return parsed;
}

const MONEY = Object.keys(SEEDS);
const CASES = 600;

test("every money executor sends exactly the figure and currency its reader read, in its provider's own form, whatever the payload held", { timeout: 600000 }, async () => {
  assert.deepEqual(MONEY.filter((type) => movesOf(type) !== "money"), [], "each seeded type moves money");
  const byType = {};
  for (const [index, type] of MONEY.entries()) {
    const next = random(3200 + index);
    const problems = [];
    let allowed = 0, blocked = 0;
    for (let n = 0; n < CASES; n += 1) {
      const action = generate(type, next);
      problems.push(...await judge(action));
      if (approvalCard(action).missing.length) blocked += 1; else allowed += 1;
    }
    byType[type] = problems.slice(0, 3);
    // The generator reaches both sides: cards that can be allowed, and cards that cannot.
    assert.ok(allowed >= 40 && blocked >= 40, `${type}: ${allowed} allowed, ${blocked} blocked of ${CASES}`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(byType).filter(([, p]) => p.length)), {});
});

// The same property catches an executor that passes a payload's fields through, or sends the agent's amount as written
// after checking it: the mutations review 32 found, and the one it asked the checks to catch.
test("the property catches a payload passed through and a raw amount sent after the check", { timeout: 600000 }, async () => {
  const passThrough = { moves: "money", run: async ({ actionType, params, call }) => {
    const sent = sendable(actionType, params);
    let payload = params.payload;
    if (payload && !payload.CurrencyRef) payload = { ...payload, CurrencyRef: { value: sent.currency } };
    return call({ url: "https://quickbooks.api.intuit.com/v3/company/realm-1/billpayment", method: "POST", body: JSON.stringify(payload) });
  } };
  const rawAmount = { moves: "money", run: async ({ actionType, params, call }) => {
    const sent = sendable(actionType, params);
    return call({ url: "https://api.stripe.com/v1/payment_intents", method: "POST", body: new URLSearchParams({ amount: String(params.amount), currency: sent.currency.toLowerCase(), customer: params.customerId }).toString() });
  } };
  for (const [type, executor] of [["qbo.payBill", passThrough], ["stripe.chargeOnFile", rawAmount]]) {
    const next = random(77);
    let caught = 0;
    for (let n = 0; n < CASES; n += 1) caught += (await judge(generate(type, next), executor)).length ? 1 : 0;
    assert.ok(caught > 0, `${type}: the mutation is caught`);
  }
  // The reviewer's cases, each caught: an empty or partial CurrencyRef beside the action's currency, read with Allow on.
  for (const ref of [{}, { name: "US Dollar" }, { value: "" }]) {
    const action = { type: "qbo.payBill", currency: "EUR", payload: { VendorRef: { value: "7" }, TotalAmt: 400, CurrencyRef: ref } };
    assert.notDeepEqual(await judge(action, passThrough), [], JSON.stringify(ref));
    assert.deepEqual(await judge(action), [], JSON.stringify(ref));
    assert.equal(JSON.parse((await run(action)).requests[0].body).CurrencyRef.value, "EUR");
  }
});

// ── Item 9: a sentinel figure under every amount-like key, two runs apart ──
const S1 = "7654329", S2 = "7654331";
const KEYS = ["amount", "Amount", "total", "TotalAmt", "total_amount", "unit_amount", "unit_price", "UnitPrice", "unitPrice", "price", "amount_cents", "amountCents", "grand_total", "TotalTax", "tax_amount",
  "discount_amount", "net_amount", "value"];
// Every object an action holds, as a path (the action itself is "").
function objectPaths(value, path = "", depth = 0, out = [""]) {
  if (depth > 4 || value == null || typeof value !== "object") return out;
  for (const [key, inner] of Object.entries(value)) {
    if (inner == null || typeof inner !== "object") continue;
    const here = path ? `${path}.${key}` : key;
    out.push(here);
    objectPaths(inner, here, depth + 1, out);
  }
  return out;
}
// A filled action for any type the registry carries out: what an agent writes for it, or its seed when it moves money.
function fill(type) {
  if (SEEDS[type]) return { type, ...structuredClone(SEEDS[type][0]) };
  const required = FINANCE_ACTIONS[type]?.required || [];
  const payload = Object.fromEntries(required.map((key) => [key, key === "items" || key === "send_to" ? ["x@example.test"] : key === "currency" ? "eur" : "x"]));
  return { type, id: "x1", chargeId: "ch_1", customerId: "cus_1", priceId: "price_1", subscriptionId: "sub_1", invoiceId: "1", orderId: "1", transactionId: "t1", productId: "1", dealId: "1", contactId: "1",
    to: "+33100000000", from: "+33200000000", body: "Bonjour", text: "Bonjour", channel: "#ops", userId: "U1", subject: "Devis", html: "Bonjour", email: "client@example.test", name: "Client", title: "Note",
    start: "2026-12-14T09:00:00Z", end: "2026-12-14T10:00:00Z", eventId: "e1", query: "fournisseur", currency: "EUR", payload, ...(type === "sage.createContact" ? { payload: { contact: { name: "Client" } } } : {}) };
}
// The card as the owner reads it, less its amount headline.
const shownArgs = (card) => JSON.stringify(card.args.filter((a) => a.label !== "Amount"));

/**
 * Whether a sentinel under `key` at `path` reaches the body of `type` where it should not: for a money mover, it reaches
 * a body only when both cards can be allowed and the amount they headline moves with it; for anything else, only as a
 * price the card shows, never as an amount it headlines. `send` runs an action and returns its non-GET requests.
 */
async function leak(type, moves, base, path, key, send) {
  const at = (sentinel) => { const action = structuredClone(base); setPath(action, path ? `${path}.${key}` : key, sentinel); return action; };
  const [a, b] = [at(S1), at(S2)];
  const [ra, rb] = [await send(a), await send(b)];
  const bodies = (requests) => requests.map((r) => `${r.url} ${typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? null)}`).join("\n");
  if (bodies(ra) === bodies(rb)) return null;
  const [ca, cb] = [approvalCard(a), approvalCard(b)];
  const where = `${type} ${path ? `${path}.` : ""}${key}`;
  if (moves === "money") return !ca.missing.length && !cb.missing.length && amountOf(ca) !== amountOf(cb) ? null : `${where} reaches the body and the card's amount does not say it`;
  if (ca.money || amountOf(ca) !== amountOf(cb) || !/price/i.test(`${path}.${key}`)) return `${where} sends an amount and says it moves none`;
  return shownArgs(ca) === shownArgs(cb) ? `${where}: a price the card does not show` : null;
}
async function leaks(type, moves, send, base = fill(type)) {
  const out = [];
  for (const path of objectPaths(base)) for (const key of KEYS) {
    if (key === "value" && !/amount|price/i.test(path.split(".").pop() || "")) continue;
    const found = await leak(type, moves, base, path, key, send);
    if (found) out.push(found);
  }
  return out;
}

test("a figure under any amount-like key reaches a body only when the executor moves money and its card says it, or as a price its card shows", { timeout: 600000 }, async () => {
  const registry = [...SUPPORTED_CONNECTOR_ACTIONS].filter((type) => connectorKindOf(type)).map((type) => [type, movesOf(type)]);
  assert.ok(SUPPORTED_CONNECTOR_ACTIONS.size > 200 && registry.length > 60 && Object.keys(CONNECTOR_EXECUTORS).every((type) => SUPPORTED_CONNECTOR_ACTIONS.has(type)) && Object.keys(FINANCE_ACTIONS).every((type) => SUPPORTED_CONNECTOR_ACTIONS.has(type)), "the registry holds every executor");
  const problems = [];
  for (const [type, moves] of registry) {
    if (moves !== "money" && moves !== "none") { problems.push(`${type} does not declare whether it moves money`); continue; }
    if (moves === "money" && !Object.hasOwn(SENT_AMOUNT, type)) problems.push(`${type} moves money and declares no reader of the amount it sends`);
    if (moves === "money" && !SEEDS[type] && type !== "stripe.createSubscription") problems.push(`${type} moves money, and no seed above checks its request`);
    for (const base of SEEDS[type] ? SEEDS[type].map((seed) => ({ type, ...structuredClone(seed) })) : [fill(type)]) problems.push(...await leaks(type, moves, async (action) => (await run(action)).requests, base));
  }
  assert.deepEqual(problems, []);
  // A money-moving action type, wherever it runs, declares the reader its card and main read.
  for (const [type, facts] of Object.entries(ACTION_FACTS)) if (facts.money) assert.ok(Object.hasOwn(SENT_AMOUNT, type), `${type} moves money: it needs a reader`);
});

// A new executor is judged the same way: a PayPal payout that says nothing, moves money with no reader, or says it moves
// none while its body pays, fails; so does a product update whose amount is sent under another key than a price.
test("the sweep fails an executor that does not declare, has no reader, or pays while saying it moves none", async () => {
  const judgeVariant = async (executors) => {
    const problems = [];
    for (const [type, executor] of Object.entries(executors)) {
      if (executor.moves !== "money" && executor.moves !== "none") { problems.push(`${type} does not declare whether it moves money`); continue; }
      if (executor.moves === "money" && !Object.hasOwn(SENT_AMOUNT, type)) { problems.push(`${type} moves money and declares no reader of the amount it sends`); continue; }
      problems.push(...await leaks(type, executor.moves, async (action) => (await run(action, executor)).requests, structuredClone(PAYOUT_ACTION)));
    }
    return problems;
  };
  assert.deepEqual(await judgeVariant(PAYPAL_VARIANTS.undeclared), ["paypal.sendPayout does not declare whether it moves money"]);
  assert.deepEqual(await judgeVariant(PAYPAL_VARIANTS.noReader), ["paypal.sendPayout moves money and declares no reader of the amount it sends"]);
  assert.ok((await judgeVariant(PAYPAL_VARIANTS.saysNone)).includes("paypal.sendPayout amount sends an amount and says it moves none"));
  const payout = await run(PAYOUT_ACTION);
  assert.deepEqual([payout.requests.length, /NOT_SENT: paypal\.sendPayout does not declare whether it moves money/.test(payout.error?.message), payout.error?.beforeDispatch], [0, true, true]);
});

// Items 6 to 8.
test("a Stripe invoice item is checked by its reader alone, a ledger mark is the gate's alone, and the parts of a payment must make it", async () => {
  // Item 6: one validator. A figure in minor units as text is read and sent as such; 0 is refused on the card and by
  // the executor alike; ISK is sent in whole krónur.
  const item = (amount, currency = "eur") => ({ type: "stripe.addInvoiceItem", payload: { customer: "cus_1", invoice: "in_1", amount, currency } });
  assert.deepEqual([approvalCard(item("4550")).missing, form((await run(item(" 4550 "))).requests[0].body)], [[], { customer: "cus_1", invoice: "in_1", amount: "4550", currency: "eur" }]);
  for (const amount of [0, "0", "000"]) {
    assert.ok(approvalCard(item(amount)).missing.includes("amountZero"), String(amount));
    assert.deepEqual([(await run(item(amount))).requests.length, /an amount of 0 is not sent/.test((await run(item(amount))).error?.message)], [0, true]);
  }
  assert.deepEqual([approvalCard(item(1250, "isk")).missing, approvalCard(item(1200, "isk")).missing], [["amountUnreadable"], []]);
  // Item 7: an agent's "from the team's ledger" mark is taken out by the gate, unless it says what the gate would.
  const bill = (extra) => ({ type: "qbo.payBill", payload: { VendorRef: { value: "7" }, TotalAmt: 400 }, ...extra });
  const forged = bill({ currency: "EUR", currencyFrom: "ledger" });
  withLedgerCurrency(forged, "JPY");
  assert.equal(Object.hasOwn(forged, "currencyFrom"), false);
  assert.doesNotMatch(JSON.stringify(approvalCard(forged).args), /ledger/);
  const noLedger = bill({ currency: "EUR", currencyFrom: "ledger" });
  withLedgerCurrency(noLedger, null);
  assert.equal(Object.hasOwn(noLedger, "currencyFrom"), false);
  // The gate's own fill says so, and says so again when the same action is gated again.
  const filled = bill({});
  assert.equal(withLedgerCurrency(filled, "JPY"), true);
  withLedgerCurrency(filled, "JPY");
  assert.deepEqual([filled.currency, filled.currencyFrom], ["JPY", "ledger"]);
  assert.match(JSON.stringify(approvalCard(filled).args), /ledger/);
  // A mark beside a currency the payload names itself is no fill of the gate's.
  const named = bill({ currency: "JPY", currencyFrom: "ledger", payload: { TotalAmt: 400, CurrencyRef: { value: "JPY" } } });
  withLedgerCurrency(named, "JPY");
  assert.equal(Object.hasOwn(named, "currencyFrom"), false);
  // Item 8: lines and allocations make the total together; each saying the total is a disagreement.
  const lines = (...amounts) => ({ type: "qbo.recordPayment", currency: "EUR", payload: { CustomerRef: { value: "1" }, TotalAmt: "400", Line: amounts.map((Amount) => ({ Amount })) } });
  const allocated = (...amounts) => ({ type: "sage.recordPayment", currency: "EUR", payload: { contact_payment: { total_amount: "400", allocated_artefacts: amounts.map((amount, i) => ({ artefact_id: `a${i}`, amount })) } } });
  for (const make of [lines, allocated]) {
    assert.deepEqual([approvalCard(make(400, 400)).missing, approvalCard(make("250", 150)).missing, approvalCard(make("399.995", "0.005")).missing, approvalCard(make(400)).missing],
      [["amounts"], [], ["amounts"], []], make(1).type);
    assert.equal((await run(make(400, 400))).requests.length, 0);
  }
  // Item 4: a payload that is no plain object is no document: unreadable, and nothing leaves.
  for (const payload of ["x", [], [{ TotalAmt: 10 }], 42]) {
    const action = { type: "qbo.recordPayment", currency: "EUR", amount: "10", invoiceId: "42", payload };
    assert.deepEqual([approvalCard(action).missing, (await run(action)).requests.length], [["amountUnreadable"], 0], JSON.stringify(payload));
  }
  for (const payload of [{ contact_payment: [{ total_amount: "10" }], total_amount: "10" }, { sales_invoice: "x", invoice_lines: [{ quantity: 1, unit_price: "10" }] }]) {
    const action = { type: payload.contact_payment ? "sage.recordPayment" : "sage.createInvoice", currency: "EUR", payload };
    assert.deepEqual([approvalCard(action).missing, (await run(action)).requests.length], [["amountUnreadable"], 0], JSON.stringify(payload));
  }
});

// Review 34: a line that names a tax rate (Sage) or a tax code (QuickBooks) and states no tax is taxed by the accounting
// software itself. The owner would allow 91.00 and the customer be billed 109.20. Nothing leaves until the tax amount
// is stated, and the card says that this is what is missing.
test("a document its accounting software would tax on its own waits for its tax amount, and its card says so", async () => {
  const sage = (line) => ({ type: "sage.createInvoice", currency: "EUR", payload: { sales_invoice: { contact_id: "c1", invoice_lines: [{ description: "Visite", quantity: "2", unit_price: "45.50", ...line }] } } });
  const minor = (action) => sentAmount(action.type, action).minor ?? null;
  const taxed = sage({ tax_rate_id: "FR_STANDARD" }), tried = await run(taxed);
  assert.deepEqual(approvalCard(taxed).missing, ["taxAmount"]);
  assert.equal(amountOf(approvalCard(taxed)), null, "no figure is shown as the amount, and none as unreadable: the tax is what is missing");
  assert.deepEqual([tried.requests.length, /the tax amount is needed/.test(tried.error?.message)], [0, true]);
  // With its tax amount the document is its net and that tax, and leaves so, its rate kept for Sage's ledger.
  const stated = sage({ tax_rate_id: "FR_STANDARD", tax_amount: "18.20" });
  assert.deepEqual([approvalCard(stated).missing, minor(stated)], [[], "10920"]);
  const line = JSON.parse((await run(stated)).requests[0].body).sales_invoice.invoice_lines[0];
  assert.deepEqual([line.tax_rate_id, line.tax_amount, line.quantity, line.unit_price], ["FR_STANDARD", 18.2, 2, 45.5]);
  // A rate that adds nothing says so with 0; a line that names no rate is sent at its net, as before.
  assert.deepEqual([approvalCard(sage({ tax_rate_id: "FR_EXEMPT", tax_amount: 0 })).missing, minor(sage({ tax_rate_id: "FR_EXEMPT", tax_amount: 0 }))], [[], "9100"]);
  assert.deepEqual([approvalCard(sage({})).missing, minor(sage({})), approvalCard(sage({ tax_rate_id: "  " })).missing], [[], "9100", []]);
  // One taxed line among several holds the whole document; a line that cannot be read at all is said first.
  const two = sage({ tax_amount: "18.20", tax_rate_id: "FR_STANDARD" });
  two.payload.sales_invoice.invoice_lines.push({ description: "Pièce", quantity: 1, unit_price: "10", tax_rate_id: "FR_STANDARD" });
  assert.deepEqual(approvalCard(two).missing, ["taxAmount"]);
  assert.deepEqual(approvalCard(sage({ tax_rate_id: "FR_STANDARD", unit_price: "1e3" })).missing, ["amountUnreadable"]);
  // QuickBooks, the same rule on its tax code: "NON" taxes nothing, a stated total tax is the tax.
  const quickBooks = (code, tax) => ({ type: "qbo.createInvoice", currency: "EUR", payload: { CustomerRef: { value: "1" }, ...(tax == null ? {} : { TxnTaxDetail: { TotalTax: tax } }),
    Line: [{ Amount: 120, DetailType: "SalesItemLineDetail", SalesItemLineDetail: { Qty: 2, UnitPrice: 60, TaxCodeRef: { value: code } } }] } });
  assert.deepEqual([approvalCard(quickBooks("TAX")).missing, (await run(quickBooks("TAX"))).requests.length], [["taxAmount"], 0]);
  assert.deepEqual([approvalCard(quickBooks("NON")).missing, minor(quickBooks("NON")), approvalCard(quickBooks("TAX", "24.00")).missing, minor(quickBooks("TAX", "24.00"))], [[], "12000", [], "14400"]);
  // The card has the sentence for it, in the seven languages.
  const { readFileSync } = await import("node:fs");
  const { companyScreenRows } = await import("../src/i18n/screen-company.js");
  assert.match(readFileSync(new URL("../src/components/company/ApprovalCard.vue", import.meta.url), "utf8"), /taxAmount: "companyScreen\.approvalTaxAmountNeeded"/);
  assert.deepEqual([companyScreenRows.approvalTaxAmountNeeded.length, companyScreenRows.approvalTaxAmountNeeded.every((text) => text.trim()), new Set(companyScreenRows.approvalTaxAmountNeeded).size], [7, true, 7]);
});
