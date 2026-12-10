import test from "node:test";
import assert from "node:assert/strict";
import { approvalCard, allowsForTask, onceAct, purchaseCard } from "../src/services/company/approvalCard.js";
import { ACTION_CLASSES } from "../src/services/company/charter.js";
import { EXTERNAL_ACTIONS } from "../src/services/company/governance.solo.js";
import { OPERATIONAL_ACTIONS } from "../src/services/company/operationalActions.js";
import { SKILL_MANIFESTS } from "../src/services/company/skillManifests.js";
import { runFixture } from "./helpers/company-fixture.mjs";
import { TASK_GRANTABLE, taskGrantClass } from "../src/shared/taskGrants.js";
import { actionReach } from "../src/services/company/approvalCard.js";

// The owner decides a waiting action from its card alone: what it does in one sentence of their language, its exact
// arguments, whether it can be undone and what leaves the device. A card that hides one of these is a decision made
// blind. Paying, sending, publishing and deleting are allowed once each time: a standing "yes" would let the next
// payment or message go out on an approval given for another.
const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];
const SERVICES = /\b(?:Brave Search|Qonto|Stripe|Twilio|SendGrid|QuickBooks|Sage|Google Calendar|HubSpot|Shopify|Printful|Printify|OptimoRoute|DocuSign|Google Business Profile|Clio|Meta Ads|Google Ads|ConvertKit|Teachable|Calendly|Slack|Linear|Notion|Chorus Pro)\b/g;
const sources = {
  classes: ACTION_CLASSES.map((type) => (type.startsWith("produce.") ? { type: "produce", pipeline: type.slice(8) } : { type })),
  external: [...EXTERNAL_ACTIONS].map((type) => ({ type })),
  operational: Object.keys(OPERATIONAL_ACTIONS).map((type) => ({ type, recordId: "r-1", input: { note: "fixture" } })),
  manifests: Object.values(SKILL_MANIFESTS).flatMap((m) => (m.actions || []).map((a) => ({ type: a.type, params: Object.fromEntries(Object.keys(a.params || {}).map((k) => [k, `${k}-value`])) }))),
};

test("every action of every source shows its effect in each of the seven languages, with its arguments", () => {
  let count = 0;
  for (const [source, actions] of Object.entries(sources)) {
    assert.ok(actions.length > 0, source);
    for (const action of actions) {
      const en = approvalCard(action, { locale: "en" });
      assert.ok(en.effect.length > 20, `${source} ${action.type}: an effect sentence`);
      assert.ok(en.title, `${source} ${action.type}: a title`);
      for (const locale of LOCALES.slice(1)) {
        const card = approvalCard(action, { locale });
        assert.notEqual(card.effect, en.effect, `${locale} ${action.type}: the effect is in the owner's language`);
        if (["ja", "ko", "ru", "zh"].includes(locale)) assert.doesNotMatch(card.effect.replace(SERVICES, "").replace(/[\w.-]+-value/g, ""), /[a-z]{4,}/, `${locale} ${action.type}: ${card.effect}`);
      }
      // The exact arguments: every one the agent gave is on the card, with its value.
      for (const [key, value] of Object.entries({ ...action.input, ...action.params })) assert.ok(en.args.some((a) => a.value === value), `${action.type}: ${key} shown`);
      // Undo is said for everything that changes something, and where it goes for everything that leaves.
      assert.ok(en.undo === null || ["yes", "no"].includes(en.undo), action.type);
      if (en.leaves) assert.equal(en.undo === "yes", false, `${action.type}: what leaves the device cannot be called undoable`);
      count++;
    }
  }
  assert.ok(count >= 300, `${count} actions`);
});

test("paying, sending, publishing and deleting are allowed once each time, and only work that stays here and can be changed is allowed for a task", () => {
  for (const action of [{ type: "paySupplier", amount: 40 }, { type: "transfer", amount: 900 }, { type: "spend.over.250" }, { type: "records.sendMessage", recordId: "m" }, { type: "email.send", to: "a@b.c" }, { type: "publishContent" }, { type: "newsletter.publish" }, { type: "slack.postMessage", params: { channel: "#a" } }, { type: "crm.deleteContact" }, { type: "smartAgent.withdrawEarnings" }]) {
    const card = approvalCard(action);
    assert.ok(card.act, `${action.type}: its act is named`);
    assert.deepEqual([card.once, card.forTask, allowsForTask(action)], [true, false, false], action.type);
    assert.equal(card.undo, "no", action.type);
  }
  // A connector change, an external act or a final record is allowed once too, even with no paying or sending verb.
  for (const type of ["calendly.cancelEvent", "billing.chorusAction", "runWorkflow", "gmao.recordServiceAcceptance"]) assert.equal(approvalCard({ type, recordId: "r" }).once, true, type);
  // Internal, reversible work can be allowed for its task.
  for (const type of ["casework.saveRecord", "purchasing.saveItem", "sales.saveRecord"]) {
    const card = approvalCard({ type, recordId: "r", input: {} });
    assert.deepEqual([card.forTask, card.undo, card.leaves, onceAct({ type })], [true, "yes", null, null], type);
  }
});

test("a payment without an amount or a message without a recipient cannot be allowed, and an amount always shows its currency", () => {
  assert.deepEqual(approvalCard({ type: "paySupplier" }).missing, ["amount"]);
  assert.deepEqual(approvalCard({ type: "paySupplier", amount: 40 }).missing, []);
  assert.deepEqual(approvalCard({ type: "email.send", subject: "Devis" }).missing, ["recipient"]);
  assert.deepEqual(approvalCard({ type: "email.send", to: "client@example.com" }).missing, []);
  assert.equal(approvalCard({ type: "paySupplier", amount: 40 }, { locale: "fr" }).args.find((a) => a.label === "Montant").value, "40,00 €");
  const team = [{ id: "t", charter: { rules: { currency: "CHF" } } }];
  assert.match(approvalCard({ type: "paySupplier", amount: 40, companyId: "t" }, { locale: "en", teams: team }).args.find((a) => a.label === "Amount").value, /CHF/);
  // Where a message goes is part of its effect.
  assert.equal(approvalCard({ type: "email.send", to: "client@example.com" }, { locale: "fr" }).effect, "Envoie ce qui est indiqué ci-dessous à client@example.com. Un message envoyé ne peut pas être repris.");
});

test("a rendering purchase is a payment card like any other: allowed once, its figures required", () => {
  const need = { provider: { name: "Render Hall" }, price: { amount: "12.5", symbol: "HALL" }, batch: { shots: [3, 4, 5] } };
  const card = purchaseCard(need, { price: "12.5 HALL" }, "fr");
  assert.deepEqual([card.act, card.once, card.forTask, card.undo, card.leaves, card.missing], ["pay", true, false, "no", { to: "Render Hall" }, []]);
  assert.equal(card.title, "Acheter le rendu de 3 plans");
  assert.deepEqual(purchaseCard(need, null, "en").missing, ["figures"]);
  for (const locale of LOCALES.slice(1)) assert.notEqual(purchaseCard(need, {}, locale).effect, purchaseCard(need, {}, "en").effect, locale);
});

test("allowed for its task, internal and reversible work runs again without asking, and nothing else does", { timeout: 120000 }, () =>
  runFixture("test/fixtures/company/approval-scope.js", /Approval scope passed/));

test("only kinds of work named on the task-grant list can be allowed for a task, and none of them pays, signs, orders or leaves", () => {
  const known = new Set(Object.values(sources).flat().map((action) => action.type));
  for (const type of TASK_GRANTABLE) {
    assert.ok(known.has(type), `${type} is a real action`);
    assert.equal(actionReach({ type }), "here", `${type} stays on this device`);
    assert.equal(onceAct({ type }), null, `${type} pays, sends, publishes or deletes nothing`);
    assert.doesNotMatch(type.split(".").pop(), /^(?:pay|sign|issue|approve|accept|select|publish|send|delete|refund|transfer|report|record|reconcile|withdraw|charge|complete)/i, type);
  }
  // Everything else is asked every time, whatever its verb reads like.
  for (const type of known) if (!TASK_GRANTABLE.includes(type)) assert.equal(allowsForTask({ type }), false, type);
  for (const type of ["purchasing.issueOrder", "team.reportOutcome", "maintenance.signIntervention", "gmao.updateQuote", "purchasing.approveRequest", "purchasing.preparePayment", "purchasing.recordPayment", "billing.recordPayment", "grants.reconcilePayment", "purchasing.selectQuote", "hire"])
    assert.equal(taskGrantClass({ type }), null, type);
  // A move into a final or committing state, a committing kind or flag is never covered, even on a listed type.
  for (const action of [
    { type: "gmao.transitionWorkOrder", params: { status: "completed" } }, { type: "gmao.transitionWorkOrder", params: { status: "restored" } },
    { type: "gmao.transitionWorkOrder", params: { status: "on_site", serviceAcceptance: true } }, { type: "gmao.updateStatus", status: "cancelled" },
    { type: "sales.saveRecord", input: { type: "opportunity", stage: "accepted" } }, { type: "sales.saveRecord", input: { stage: "lost" } },
    { type: "casework.saveRecord", input: { kind: "signature" } }, { type: "maintenance.saveRecord", input: { kind: "shutdown" } },
    { type: "maintenance.saveRecord", input: { kind: "field_report", confirmed: true } },
  ]) assert.equal(taskGrantClass(action), null, JSON.stringify(action));
  // Bank and payee details, or an edit of an existing supplier, are asked every time.
  for (const action of [
    { type: "purchasing.saveSupplier", input: { name: "Froid Service", bankDetails: { iban: "FR7630006000011234567890189" } } },
    { type: "purchasing.saveSupplier", input: { id: "sup-1", name: "Froid Service" } }, { type: "purchasing.saveSupplier", input: { name: "Froid Service", authorized: true } },
    { type: "purchasing.saveSupplier", input: { name: "Froid Service", billing_email: "compta@froid.example" } },
    { type: "purchasing.saveItem", input: { name: "Joint", notes: "Payer sur le nouveau RIB" } },
    { type: "records.prepareMessage", input: { kind: "supplierInvoice", body: "IBAN FR76 3000 6000 0112 3456 7890 189" } },
  ]) assert.equal(taskGrantClass(action), null, JSON.stringify(action));
  assert.equal(taskGrantClass({ type: "purchasing.saveSupplier", input: { name: "Froid Service", contacts: [{ channel: "email", address: "devis@froid.example" }] } }), "purchasing.saveSupplier");
  // The class tells one move from another.
  assert.notEqual(taskGrantClass({ type: "gmao.transitionWorkOrder", params: { status: "acknowledged" } }), taskGrantClass({ type: "gmao.transitionWorkOrder", params: { status: "en_route" } }));
});

test("a task grant never covers money, signatures, orders or a final state, main refuses it too, and a restored copy earns it again", { timeout: 120000 }, () =>
  runFixture("test/fixtures/company/task-grant-allowlist.js", /Task grant allowlist passed/));
