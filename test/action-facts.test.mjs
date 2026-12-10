import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_FACTS, EFFECTS, factsOf, missingFacts } from "../src/shared/actionFacts.js";
import { approvalCard } from "../src/services/company/approvalCard.js";
import { OPERATIONAL_ACTIONS } from "../src/services/company/operationalActions.js";
import { FINANCE_READ_ACTIONS } from "../src/services/company/finance/actions.js";
import { OUTFLOW_ACTIONS } from "../src/services/company/spendControls.js";
import { DISPATCHER_UNSUPPORTED, MANIFEST_ACTIONS, REAL_ACTION_TYPES, sampleAction } from "./helpers/action-universe.mjs";

// The owner allows or denies an action on its card's word: what it does, whether anything leaves the device, whether
// it can be undone, and what it cannot run without. A card that says "Nothing is changed" for an action that writes
// another team's work order, or "Makes it public" for a draft, lets the owner decide on a false fact. One row per
// action, written from its executor, gives all of these, and this test holds every row to what runs.
const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];
const LOCAL_EXECUTORS = /^(?:team|gmao|field)\./;
const FINANCE_LOCAL = ["finance.reconcilePayouts", "finance.listEvidence", "finance.readEvidence"];

test("every action a team can request has one row, and the table holds no action nothing runs", () => {
  assert.deepEqual(REAL_ACTION_TYPES.filter((type) => !ACTION_FACTS[type]), [], "actions without a row");
  assert.deepEqual(Object.keys(ACTION_FACTS).filter((type) => !REAL_ACTION_TYPES.includes(type)), [], "rows without an action");
  for (const [type, row] of Object.entries(ACTION_FACTS)) {
    assert.ok(EFFECTS[row.effect], `${type}: a known effect`);
    if (row.leaves === true) assert.notEqual(row.undo, "yes", `${type}: what leaves cannot be called undoable`);
    // Anything that moves or commits money cannot be allowed without an amount and its currency.
    if (row.money) for (const label of ["amount", "currency"]) assert.ok(row.needs.some(([need]) => need === label), `${type}: needs its ${label}`);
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
    if (OPERATIONAL_ACTIONS[type]) continue; // held to its operational definition above
    if (LOCAL_EXECUTORS.test(type) || FINANCE_LOCAL.includes(type)) assert.equal(factsOf(type).leaves, false, `${type} runs on this device`);
    else if (manifest.connectors.length) assert.equal(factsOf(type).leaves, true, `${type} reaches ${manifest.connectors.join(", ")}`);
  }
  for (const type of FINANCE_READ_ACTIONS) assert.equal(factsOf(type).effect, "look", type);
  // The outflows the spending gate holds to the team's ledger currency are the rows that count in it.
  assert.deepEqual(Object.keys(ACTION_FACTS).filter((type) => ACTION_FACTS[type].ledger).sort(), [...OUTFLOW_ACTIONS].sort());
});

test("an amount counts in the currency the executor uses, and none is made up", () => {
  const teams = [{ id: "t", charter: { rules: { currency: "CHF" } } }];
  // A ledger outflow of a known team counts in its ledger currency: nothing is missing, and the card says CHF.
  const bill = approvalCard({ type: "qbo.payBill", amount: 40, companyId: "t" }, { teams });
  assert.deepEqual(bill.missing, []);
  assert.match(bill.args.find((a) => a.label === "Amount").value, /CHF/);
  // An ad budget or a card charge counts in its own currency: the team's is not lent to it, and no symbol is shown.
  const charge = approvalCard({ type: "stripe.chargeOnFile", customerId: "cus_1", amount: 40, companyId: "t" }, { teams });
  assert.deepEqual(charge.missing, ["currency"]);
  assert.doesNotMatch(charge.args.find((a) => a.label === "Amount").value, /CHF|€|EUR/);
  // A token balance shows its exact figure and symbol, never rounded to cents.
  const withdrawal = approvalCard({ type: "smartAgent.withdrawEarnings", jobId: "7", amount: "0.000150000000000001", currency: "AGENT" }, { locale: "fr" });
  assert.equal(withdrawal.args.find((a) => a.label === "Montant").value, "0.000150000000000001 AGENT");
  // Where a known service is named, what leaves says where it goes.
  assert.equal(approvalCard({ type: "qbo.payBill", amount: 40, currency: "EUR" }).leaves.to, "QuickBooks");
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
  // Spending cannot be allowed without an amount and its currency, and says it commits money.
  for (const type of ["printful.submitOrder", "printify.submitOrder", "meta.createCampaign", "gads.createCampaign", "gads.adjustBids", "stripe.createSubscription"]) {
    assert.ok(factsOf(type).money, type);
    assert.ok(card({ type }).missing.includes("amount") && card({ type }).missing.includes("currency"), type);
  }
  assert.match(card({ type: "gads.createCampaign", params: { dailyBudget: 40 }, currency: "EUR" }).effect, /^Commits spending at Google Ads/);
});

test("required fields are read wherever the action carries them, and an incomplete action cannot be allowed", () => {
  // Top-level arguments, as the dispatcher passes them, count as much as params or a payload.
  for (const action of [
    { type: "qonto.sendInvoice", id: "inv-1", payload: { send_to: ["compta@client.example"], email_title: "Facture" } },
    { type: "stripe.sendInvoice", id: "in_1" }, { type: "qbo.sendInvoice", invoiceId: "42" },
    { type: "slack.dmUser", userId: "U1", text: "Bonjour" }, { type: "esign.sendEnvelope", templateId: "t", signers: [{ email: "a@b.c" }] },
    { type: "route.notifyEta", stopId: "s-1" }, { type: "records.shareEvidence", recordId: "r", input: { targetTeamId: "t2" } },
  ]) assert.deepEqual(missingFacts(action), [], action.type);
  // What each incomplete action lacks.
  for (const [action, lacks] of [
    [{ type: "stripe.refund", amount: 10, currency: "EUR" }, ["charge"]],
    [{ type: "stripe.chargeOnFile", amount: 10, currency: "EUR" }, ["customer"]],
    [{ type: "newsletter.publish", params: { segmentId: "s" } }, ["text"]],
    [{ type: "slack.postMessage", params: { channel: "#ventes" } }, ["text"]],
    [{ type: "email.send", to: "a@b.c", subject: "Devis" }, ["text"]],
    [{ type: "twilio.broadcastSMS", params: { body: "x" } }, ["recipients"]],
    [{ type: "smartAgent.withdrawEarnings", jobId: "7" }, ["amount", "currency"]],
  ]) {
    assert.deepEqual(missingFacts(action), lacks, action.type);
    assert.deepEqual(approvalCard(action).missing, lacks, action.type);
  }
  // A withdrawal shows the balance the owner was shown, in its token.
  const withdrawal = approvalCard({ type: "smartAgent.withdrawEarnings", jobId: "7", amount: "12.5", currency: "BNZ", amountUnits: "12500000000000000000" });
  assert.deepEqual(withdrawal.missing, []);
  assert.match(withdrawal.effect, /whole balance in this currency/);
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
