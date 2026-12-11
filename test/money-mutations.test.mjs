// The money property (test/money-bodies.test.mjs) is worth what it catches. Review 34 wrote fifteen defects into the
// two files that build what leaves for a payment or accounting provider, and the property let four through: a Sage
// payment keeping the currency object beside its code, a line's own currency, a discount percentage beside the
// discount amount, a unit price sent as the agent wrote it. Each defect is kept here as a replacement applied when
// the source is loaded in a child run (test/helpers/mutate-load.mjs), never written to src, and the property must
// fail on every one. A replacement whose pattern is gone from the source fails too: it would prove nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const CE = "src/services/company/connectorExecutors.js", SA = "src/shared/sentAmounts.js";
const MUTATIONS = [
  ["a QuickBooks payload passed through, its currency added when it has none", CE, [
    ["let payload = params.payload ? sentBody(actionType, params) : null;", "let payload = params.payload ? { ...params.payload } : null;"],
    ["  const sent = sendable(actionType, params);\n  if (!payload && actionType === \"qbo.recordPayment\")", "  const sent = sendable(actionType, params);\n  if (payload && !payload.CurrencyRef) payload = { ...payload, CurrencyRef: { value: sent.currency } };\n  if (!payload && actionType === \"qbo.recordPayment\")"]]],
  ["QuickBooks keeps the agent's CurrencyRef when it is an object", CE, [
    ["let payload = params.payload ? sentBody(actionType, params) : null;", "let payload = params.payload ? sentBody(actionType, params) : null;\n  if (payload && params.payload?.CurrencyRef && typeof params.payload.CurrencyRef === 'object') payload.CurrencyRef = params.payload.CurrencyRef;"]]],
  ["QuickBooks keeps the agent's CurrencyRef when it has a value key", CE, [
    ["let payload = params.payload ? sentBody(actionType, params) : null;", "let payload = params.payload ? sentBody(actionType, params) : null;\n  if (payload && params.payload?.CurrencyRef && 'value' in Object(params.payload.CurrencyRef)) payload.CurrencyRef = { value: params.payload.CurrencyRef.value };"]]],
  ["a Sage payment keeps the currency object beside its code", SA, [
    ["    to.currency_id = sent.currency;\n    if (Array.isArray(from.allocated_artefacts))", "    to.currency_id = sent.currency;\n    if (from.currency) to.currency = from.currency;\n    if (Array.isArray(from.allocated_artefacts))"]]],
  ["a Sage payment's total as the agent wrote it", SA, [["to.total_amount = new Figure(unitsText(sent));", "to.total_amount = from.total_amount;"]]],
  ["a QuickBooks payment's total as the agent wrote it", SA, [["body.TotalAmt = new Figure(unitsText(sent));", "body.TotalAmt = a.payload.TotalAmt;"]]],
  ["a Qonto item in the currency the agent wrote", SA, [["currency: sent.currency };\n      out.vat_rate", "currency: (isObject(item.unit_price) && item.unit_price.currency) || sent.currency };\n      out.vat_rate"]]],
  ["a Stripe invoice item's amount as the agent wrote it", SA, [["({ ...bare(a.payload), amount: sent.minor,", "({ ...bare(a.payload), amount: a.payload.amount ?? sent.minor,"]]],
  ["a HubSpot deal's currency as the agent wrote it", CE, [["deal_currency_code: sent.currency }", "deal_currency_code: params.currency ?? sent.currency }"]]],
  ["a Shopify refund's currency as the agent wrote it", CE, [
    ["refund: { note: params.reason || \"BonzAI approved refund\", notify: true, currency: sent.currency,", "refund: { note: params.reason || \"BonzAI approved refund\", notify: true, currency: params.currency || sent.currency,"]]],
  ["a line's own currency code left in a document", SA, [
    ["const CURRENCY_LIKE = /^(?:currency|currency_?(?:id|code|iso)|currencyref)$/i;", "const CURRENCY_LIKE = /^(?:currency|currencyref)$/i;"]]],
  ["a Sage line keeps its discount percentage beside its discount amount", SA, [["      if (written(line.discount_amount)) delete out.discount_percentage;\n", ""]]],
  ["a QuickBooks invoice keeps the tax total as the agent wrote it", SA, [
    ["if (isObject(a.payload.TxnTaxDetail) && written(a.payload.TxnTaxDetail.TotalTax)) body.TxnTaxDetail.TotalTax = figureIn(a.payload.TxnTaxDetail.TotalTax, d);", "if (isObject(a.payload.TxnTaxDetail) && written(a.payload.TxnTaxDetail.TotalTax)) body.TxnTaxDetail.TotalTax = a.payload.TxnTaxDetail.TotalTax;"]]],
  ["a Stripe charge's amount as the agent wrote it", CE, [
    ["const body = encodeForm({ amount: sent.minor, currency: sent.currency.toLowerCase(), customer: params.customerId,", "const body = encodeForm({ amount: String(params.amount).replace('.', ''), currency: sent.currency.toLowerCase(), customer: params.customerId,"]]],
  ["a QuickBooks unit price as the agent wrote it", SA, [["out.SalesItemLineDetail.UnitPrice = plainFigure(detail.UnitPrice);", "out.SalesItemLineDetail.UnitPrice = detail.UnitPrice;"]]],
  // The two this review added to the readers: a document its accounting software would tax on its own.
  ["a Sage line that names a tax rate and no tax amount is sent at its net", SA, [["  if (written(line.tax_rate_id) && !written(line.tax_amount)) return TAX_NEEDED;\n", ""]]],
  ["a QuickBooks sale that names a tax code is sent with no tax stated", SA, [["    if (taxed && !(isObject(tax) && written(tax.TotalTax))) return TAX_NEEDED;\n", ""]]],
];

// A run started from inside the runner inherits NODE_TEST_CONTEXT and then reports nothing: the child gets none.
const { NODE_TEST_CONTEXT, ...env } = process.env;
function property(mutation) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", fileURLToPath(new URL("./helpers/mutate-register.mjs", import.meta.url)), "--test-reporter=tap", "test/money-bodies.test.mjs"],
      { cwd: root, env: { ...env, BONZAI_MUTATION: JSON.stringify(mutation) } });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { out += chunk; });
    child.on("close", (code) => resolve({ code, out, failed: (out.match(/^not ok \d+ - .*/gm) || []).map((line) => line.replace(/^not ok \d+ - /, "")) }));
  });
}

test("the money property passes on the sources as they are, when loaded through the mutation hook", { timeout: 120000 }, async () => {
  const run = await property({ file: SA, replacements: [] });
  assert.equal(run.code, 0, run.out.slice(-600));
  assert.match(run.out, /^# pass 6$/m, "the six tests of the file ran");
  assert.match(run.out, /^# fail 0$/m);
});

test("a replacement whose pattern is gone from the source is an error, never a mutation let through", { timeout: 120000 }, async () => {
  const run = await property({ file: SA, replacements: [["const NO_SUCH_LINE = 1;", ""]] });
  assert.notEqual(run.code, 0);
  assert.match(run.out, /MUTATION_PATTERN_MISSING in src\/shared\/sentAmounts\.js/);
});

test("every defect written into what leaves for a provider fails the money property", { timeout: 600000 }, async () => {
  assert.equal(MUTATIONS.length, 17, "review 34's fifteen, and the two tax rules");
  const results = new Array(MUTATIONS.length);
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < MUTATIONS.length) {
      const index = next; next += 1;
      const [name, file, replacements] = MUTATIONS[index];
      results[index] = { name, ...(await property({ file, replacements })) };
    }
  }));
  const gone = results.filter((r) => /MUTATION_PATTERN_MISSING/.test(r.out)).map((r) => `${r.name}: ${r.out.match(/MUTATION_PATTERN_MISSING[^\n]*/)[0]}`);
  assert.deepEqual(gone, [], "each replacement still applies to the source");
  const through = results.filter((r) => r.code === 0 || !r.failed.length).map((r) => r.name);
  assert.deepEqual(through, [], "the property lets none of them through");
  // What catches a defect in a body is the property itself, not a test beside it.
  const beside = results.filter((r) => !r.failed.some((title) => /^every money executor sends exactly the figure/.test(title))).map((r) => `${r.name}: ${r.failed.join(" | ")}`);
  assert.deepEqual(beside, [], "each is seen by the property over generated actions");
});
