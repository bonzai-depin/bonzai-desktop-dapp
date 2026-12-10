import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_FACTS, EFFECTS, factsOf, missingFacts, withLedgerCurrency } from "../src/shared/actionFacts.js";
import { approvalCard } from "../src/services/company/approvalCard.js";
import { OPERATIONAL_ACTIONS } from "../src/services/company/operationalActions.js";
import { FINANCE_READ_ACTIONS } from "../src/services/company/finance/actions.js";
import { OUTFLOW_ACTIONS } from "../src/services/company/spendControls.js";
import { DISPATCHER_UNSUPPORTED, MANIFEST_ACTIONS, REAL_ACTION_TYPES, executes, sampleAction } from "./helpers/action-universe.mjs";

// The owner allows or denies an action on its card's word: what it does, whether anything leaves the device, whether
// it can be undone, and what it cannot run without. A card that says "Nothing is changed" for an action that writes
// another team's work order, or "Makes it public" for a draft, lets the owner decide on a false fact. One row per
// action, written from its executor, gives all of these, and this test holds every row to what runs.
const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];
const LOCAL_EXECUTORS = /^(?:team|gmao|field)\./;
const FINANCE_LOCAL = ["finance.reconcilePayouts", "finance.listEvidence", "finance.readEvidence"];

test("every action a team can request has one row, and the table holds no action nothing runs", () => {
  assert.deepEqual(REAL_ACTION_TYPES.filter((type) => !ACTION_FACTS[type]), [], "actions without a row");
  // A row describes what runs: a connector nobody wrote an executor for has none, and its manifest action is told so by
  // the card's "no way to carry this out". Only the dispatcher's own refusals keep a row, which says that.
  assert.deepEqual(Object.keys(ACTION_FACTS).filter((type) => !executes(type) && !DISPATCHER_UNSUPPORTED.includes(type)), [], "rows without an executor");
  for (const type of ["gads.createCampaign", "meta.uploadCreative", "printful.submitOrder", "calendly.shareLink", "clio.logTime", "esign.sendEnvelope", "doc.generateProposal", "permit.draftApplication"])
    assert.equal(factsOf(type).effect, "none", `${type} runs nothing`);
  for (const [type, row] of Object.entries(ACTION_FACTS)) {
    assert.ok(EFFECTS[row.effect], `${type}: a known effect`);
    if (row.leaves === true) assert.notEqual(row.undo, "yes", `${type}: what leaves cannot be called undoable`);
    // Anything that moves or commits money cannot be allowed without an amount and its currency, or, for a
    // subscription, the provider's price that sets them.
    if (row.money) for (const label of row.effect === "subscribe" ? ["customer", "price"] : ["amount", "currency"]) assert.ok(row.needs.some(([need]) => need === label), `${type}: needs its ${label}`);
  }
});

test("each row says what its executor does", () => {
  // What the dispatcher refuses does nothing, and says so.
  assert.deepEqual(Object.keys(ACTION_FACTS).filter((type) => ACTION_FACTS[type].effect === "none").sort(), [...DISPATCHER_UNSUPPORTED].sort());
  for (const [type, spec] of Object.entries(OPERATIONAL_ACTIONS)) {
    const row = factsOf(type);
    if (spec.read) assert.ok(["read", "portalRead"].includes(row.effect), `${type} reads`);
    // browser.close is listed with the portal's acts, but it only closes the page held on this device.
    else if (spec.external && type !== "browser.close") assert.equal(row.leaves, true, `${type} acts outside this device`);
    else assert.equal(row.leaves, false, `${type} stays on this device`);
  }
  for (const [type, manifest] of Object.entries(MANIFEST_ACTIONS)) {
    if (OPERATIONAL_ACTIONS[type] || !executes(type)) continue; // held to its operational definition above, or runs nothing
    if (LOCAL_EXECUTORS.test(type) || FINANCE_LOCAL.includes(type)) assert.equal(factsOf(type).leaves, false, `${type} runs on this device`);
    else if (manifest.connectors.length) assert.equal(factsOf(type).leaves, true, `${type} reaches ${manifest.connectors.join(", ")}`);
  }
  for (const type of FINANCE_READ_ACTIONS) assert.equal(factsOf(type).effect, "look", type);
  // The outflows the spending gate holds to the team's ledger currency are the rows that count in it.
  assert.deepEqual(Object.keys(ACTION_FACTS).filter((type) => ACTION_FACTS[type].ledger).sort(), [...OUTFLOW_ACTIONS].sort());
});

test("an amount counts in the currency the executor uses, and none is made up", () => {
  const teams = [{ id: "t", charter: { rules: { currency: "CHF" } } }];
  // Review 30: a ledger outflow is never lent its team's currency by the card, since its body would not carry it: it
  // waits, its currency missing, until the gate writes the team's into the action. Then the card says CHF.
  const bill = approvalCard({ type: "qbo.payBill", payload: { TotalAmt: 40 }, companyId: "t" }, { teams });
  assert.deepEqual(bill.missing, ["currency"]);
  assert.doesNotMatch(bill.args.find((a) => a.label === "Amount").value, /CHF/);
  const prepared = { type: "qbo.payBill", payload: { TotalAmt: 40 }, companyId: "t" };
  withLedgerCurrency(prepared, "CHF");
  assert.deepEqual(approvalCard(prepared, { teams }).missing, []);
  assert.match(approvalCard(prepared, { teams }).args.find((a) => a.label === "Amount").value, /CHF/);
  // An ad budget or a card charge counts in its own currency: the team's is not lent to it, and no symbol is shown.
  const charge = approvalCard({ type: "stripe.chargeOnFile", customerId: "cus_1", amount: 40, companyId: "t" }, { teams });
  assert.deepEqual(charge.missing, ["currency"]);
  assert.doesNotMatch(charge.args.find((a) => a.label === "Amount").value, /CHF|€|EUR/);
  // A token balance shows its exact figure and symbol, never rounded to cents.
  const withdrawal = approvalCard({ type: "smartAgent.withdrawEarnings", jobId: "7", amount: "0.000150000000000001", currency: "AGENT" }, { locale: "fr" });
  assert.equal(withdrawal.args.find((a) => a.label === "Montant").value, "0.000150000000000001 AGENT");
  // Where a known service is named, what leaves says where it goes.
  assert.equal(approvalCard({ type: "qbo.payBill", payload: { TotalAmt: 40 }, currency: "EUR" }).leaves.to, "QuickBooks");
  assert.match(approvalCard({ type: "tenders.searchNotices", recordId: "r" }).effect, /to BOAMP\./);
});

test("the effects the review found false now say what runs", () => {
  const card = (action, locale = "en") => approvalCard(action, { locale });
  // A result reported to another team writes that team's work order, on this device.
  assert.equal(factsOf("team.reportOutcome").effect, "teamWrite");
  assert.doesNotMatch(card({ type: "team.reportOutcome" }).effect, /Nothing is changed/);
  // A reply to a team, or shared evidence, goes to a team on this device: nothing leaves it.
  for (const type of ["team.reply", "records.shareEvidence"]) {
    assert.equal(card({ type }).leaves, null, type);
    assert.match(card({ type }).effect, /team on this device|on this device, which reads it/, type);
  }
  // The reports are saved as drafts: nothing is made public.
  for (const type of ["publishFinancialReport", "publishProductReport", "publishComplianceReport", "publishExperimentReport"]) {
    assert.match(card({ type, text: "x" }).effect, /draft/, type);
    assert.equal(card({ type, text: "x" }).leaves, null, type);
  }
  assert.match(card({ type: "twilio.placeCall", params: { to: "+33600000000", script: "Bonjour" } }).effect, /^Phones \+33600000000/);
  assert.match(card({ type: "twilio.broadcastSMS", params: { recipients: ["+33600000000"], body: "x" } }).effect, /every recipient listed/);
  // A search or a delivery check changes nothing: no undo line.
  for (const type of ["tenders.searchNotices", "records.checkDelivery", "sourcing.searchSuppliers"]) assert.equal(card({ type, recordId: "r" }).undo, null, type);
  // A workflow runs here; the owner's privacy switch decides whether its request may reach a provider.
  const kept = [{ id: "k", templateId: "maintenance_team", charter: { privacy: { providers: false } } }];
  assert.equal(approvalCard({ type: "runWorkflow", workflowId: "w" }, { teams: kept, team: "k" }).leaves, null);
  assert.ok(approvalCard({ type: "runWorkflow", workflowId: "w" }, { teams: [{ id: "m", templateId: "music-video-forge-v1.0.0" }], team: "m" }).leaves);
  // A payment cannot be allowed without an amount and its currency.
  for (const type of ["qbo.payBill", "stripe.chargeOnFile", "stripe.refund", "shopify.refundOrder"]) {
    assert.ok(factsOf(type).money, type);
    assert.ok(card({ type }).missing.includes("amount") && card({ type }).missing.includes("currency"), type);
  }
  // A subscription is billed at the price Stripe holds, each period until cancelled: the card names that price, and
  // a figure the agent wrote beside it, which is never sent, is not shown as if it were the charge.
  const subscription = card({ type: "stripe.createSubscription", customerId: "cus_1", priceId: "price_9", amount: 5, currency: "EUR", interval: "month" });
  assert.match(subscription.effect, /^Starts a recurring charge set by price price_9, repeated each period until cancelled\./);
  assert.deepEqual(subscription.args.map((a) => a.value).sort(), ["cus_1", "price_9"]);
  assert.deepEqual([subscription.missing, subscription.act, subscription.undo, subscription.once], [[], "pay", "no", true]);
  assert.deepEqual(card({ type: "stripe.createSubscription", customerId: "cus_1", amount: 5, currency: "EUR" }).missing, ["price"]);
});

test("required fields are read wherever the action carries them, and an incomplete action cannot be allowed", () => {
  // Top-level arguments, as the dispatcher passes them, count as much as params or a payload.
  for (const action of [
    { type: "qonto.sendInvoice", id: "inv-1", payload: { send_to: ["compta@client.example"], email_title: "Facture" } },
    { type: "stripe.sendInvoice", id: "in_1" }, { type: "qbo.sendInvoice", invoiceId: "42" },
    { type: "slack.dmUser", userId: "U1", text: "Bonjour" }, { type: "twilio.sendSMS", params: { to: "+33600000000", body: "Bonjour" } },
    { type: "records.shareEvidence", recordId: "r", input: { targetTeamId: "t2" } },
  ]) assert.deepEqual(missingFacts(action), [], action.type);
  // What each incomplete action lacks.
  for (const [action, lacks] of [
    [{ type: "stripe.refund", amount: 10, currency: "EUR" }, ["charge"]],
    [{ type: "stripe.chargeOnFile", amount: 10, currency: "EUR" }, ["customer"]],
    [{ type: "whatsapp.sendMessage", params: { to: "+33600000000" } }, ["text"]],
    [{ type: "slack.postMessage", params: { channel: "#ventes" } }, ["text"]],
    [{ type: "email.send", to: "a@b.c", subject: "Devis" }, ["text"]],
    [{ type: "twilio.broadcastSMS", params: { body: "x" } }, ["recipients"]],
    [{ type: "smartAgent.withdrawEarnings", jobId: "7" }, ["amount", "currency", "wallet"]],
  ]) {
    assert.deepEqual(missingFacts(action), lacks, action.type);
    assert.deepEqual(approvalCard(action).missing, lacks, action.type);
  }
  // Review 25: blank text is no value. A recipient, a text or a reference of spaces is missing, so the card keeps Allow
  // off, as main does, instead of sending an empty message or one to nobody.
  for (const [action, lacks] of [
    [{ type: "email.send", to: "  ", subject: "Devis", body: "Bonjour" }, ["recipient"]],
    [{ type: "slack.postMessage", params: { channel: "#ventes", text: " \n\t " } }, ["text"]],
    [{ type: "whatsapp.sendMessage", params: { to: "+33600000000", text: "   " } }, ["text"]],
    [{ type: "stripe.refund", chargeId: "   ", amount: 10, currency: "EUR" }, ["charge"]],
    [{ type: "twilio.broadcastSMS", params: { body: "x", recipients: [] } }, ["recipients"]],
  ]) {
    assert.deepEqual(missingFacts(action), lacks, JSON.stringify(action));
    assert.deepEqual(approvalCard(action).missing, lacks, JSON.stringify(action));
  }
  // A withdrawal shows the balance the owner was shown, in its token, and the wallet it is paid to.
  const wallet = `0x${"7".repeat(40)}`;
  const withdrawal = approvalCard({ type: "smartAgent.withdrawEarnings", jobId: "7", amount: "12.5", currency: "BNZ", amountUnits: "12500000000000000000", wallet });
  assert.deepEqual(withdrawal.missing, []);
  assert.match(withdrawal.effect, /whole balance in this currency/);
  assert.equal(withdrawal.leaves.to, wallet);
  // A Shopify refund names its transaction and its own currency: the team's ledger currency is not filled in for it,
  // since the executor sends the currency to the shop.
  const teams = [{ id: "shop", charter: { rules: { currency: "EUR" } } }];
  assert.deepEqual(approvalCard({ type: "shopify.refundOrder", companyId: "shop", orderId: "1", amount: 40 }, { teams, team: "shop" }).missing, ["transaction", "currency"]);
  assert.deepEqual(approvalCard({ type: "shopify.refundOrder", companyId: "shop", orderId: "1", transactionId: "t-1", amount: 40, currency: "EUR" }, { teams, team: "shop" }).missing, []);
  // A Stripe refund is a ledger outflow: it names its currency, or the gate gives it its team's (review 30).
  const refund = { type: "stripe.refund", companyId: "shop", chargeId: "ch_1", amount: 40 };
  assert.deepEqual(approvalCard(refund, { teams, team: "shop" }).missing, ["currency"]);
  assert.equal(withLedgerCurrency(refund, "EUR"), true);
  assert.deepEqual(approvalCard(refund, { teams, team: "shop" }).missing, [], "prepared in the ledger currency");
});

test("the effect, what leaves and the undo line come from one row, in every language", () => {
  for (const type of REAL_ACTION_TYPES) {
    const row = factsOf(type), action = sampleAction(type);
    const card = approvalCard(action, { teams: [{ id: "k", templateId: "maintenance_team" }], team: "k" });
    const leaves = row.leaves === "providers" ? false : row.leaves;
    assert.equal(!!card.leaves, leaves, `${type}: leaves`);
    assert.equal(card.undo, row.undo, `${type}: undo`);
    for (const locale of LOCALES) assert.ok(approvalCard(action, { locale }).effect, `${type} ${locale}`);
  }
});

// Review 22: requests whose service emails someone at once say so and name who. The calendar requests carry
// sendUpdates=all, the Shopify fulfilment notify_customer: true; read in the executors, not assumed.
test("a calendar or fulfilment request that emails someone says so, names who, and is allowed once", async () => {
  const { readFileSync } = await import("node:fs");
  const executors = readFileSync(new URL("../src/services/company/connectorExecutors.js", import.meta.url), "utf8");
  // Each executor's code, as the registry declares it (review 30).
  const body = (type) => { const at = executors.indexOf(`  "${type}": {`); assert.ok(at > 0, type); return executors.slice(at, executors.indexOf('\n  "', at + 4)); };
  for (const type of ["gcal.createEvent", "gcal.reschedule", "gcal.cancelEvent"]) assert.match(body(type), /sendUpdates=all/, `${type} emails its attendees`);
  assert.match(body("shopify.fulfillOrder"), /notify_customer:\s*true/);
  const cases = [
    [{ type: "gcal.createEvent", title: "Visite", attendees: ["a@x.test", "b@x.test"], start: "2026-12-14T09:00:00Z", end: "2026-12-14T10:00:00Z" }, /emails an invitation to each attendee/, "a@x.test, b@x.test"],
    [{ type: "gcal.reschedule", eventId: "ev1", start: "2026-12-15T09:00:00Z", end: "2026-12-15T10:00:00Z" }, /emails the new time to each of its attendees/, "the event’s attendees"],
    [{ type: "gcal.cancelEvent", eventId: "ev1" }, /emails the cancellation to each of its attendees/, "the event’s attendees"],
    [{ type: "shopify.fulfillOrder", orderId: "1001", trackingNumber: "1Z999", carrier: "UPS" }, /emails the shipment to the order’s customer/, "the order’s customer"],
  ];
  for (const [action, sentence, to] of cases) {
    const card = approvalCard(action, { locale: "en" });
    assert.match(card.effect, sentence, action.type);
    assert.deepEqual([card.leaves?.to, card.act, card.undo, card.once, card.forTask], [to, "send", "no", true, false], action.type);
    for (const locale of LOCALES.slice(1)) {
      const other = approvalCard(action, { locale });
      assert.notEqual(other.effect, card.effect, `${locale} ${action.type}`);
      if (action.type !== "gcal.createEvent") assert.notEqual(other.leaves.to, to, `${locale} ${action.type}: who receives it, in the owner's language`);
    }
  }
});

test("a market withdrawal shows its job as a job, never as a work order", () => {
  for (const locale of LOCALES) {
    const card = approvalCard({ type: "smartAgent.withdrawEarnings", agentId: "a", jobId: "0x01" }, { locale });
    const job = card.args.find((arg) => arg.value === "0x01");
    assert.ok(job, locale);
    assert.equal(job.label, { en: "Job", fr: "Mission", es: "Trabajo", ja: "ジョブ", ko: "작업", ru: "Работа", zh: "工作" }[locale], `${locale}: ${job.label}`);
  }
  // The field engine still reads jobId as its work order.
  assert.ok(approvalCard({ type: "field.followUp", jobId: "wo-7" }, { locale: "en" }).args.some((arg) => arg.label === "Work order" && arg.value === "wo-7"));
});
