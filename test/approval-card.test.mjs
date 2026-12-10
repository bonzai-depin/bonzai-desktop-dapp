import test from "node:test";
import assert from "node:assert/strict";
import { approvalCard, allowsForTask, onceAct, purchaseCard, salesProposalCard, maintenanceProposalCard, clientReportCard } from "../src/services/company/approvalCard.js";
import { runFixture } from "./helpers/company-fixture.mjs";
import { TASK_GRANTABLE, taskGrantClass } from "../src/shared/taskGrants.js";
import { actionReach } from "../src/services/company/approvalCard.js";
import { REAL_ACTION_TYPES, sampleAction } from "./helpers/action-universe.mjs";

// The owner decides a waiting action from its card alone: what it does in one sentence of their language, its exact
// arguments, whether it can be undone and what leaves the device. A card that hides one of these is a decision made
// blind. Paying, sending, publishing and deleting are allowed once each time: a standing "yes" would let the next
// payment or message go out on an approval given for another.
const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];
const SERVICES = /\b(?:Brave Search|Qonto|Stripe|Twilio|SendGrid|QuickBooks|Sage|Google Calendar|HubSpot|Shopify|Printful|Printify|OptimoRoute|DocuSign|Google Business Profile|Clio|Meta Ads|Google Ads|ConvertKit|Teachable|Calendly|Slack|Linear|Notion|Chorus Pro|BonzAI)\b/g;

test("every action a team can request shows its effect in each of the seven languages, with its arguments", () => {
  for (const type of REAL_ACTION_TYPES) {
    const action = sampleAction(type);
    const en = approvalCard(action, { locale: "en" });
    assert.ok(en.effect.length > 20, `${type}: an effect sentence`);
    assert.ok(en.title, `${type}: a title`);
    for (const locale of LOCALES.slice(1)) {
      const card = approvalCard(action, { locale });
      assert.notEqual(card.effect, en.effect, `${locale} ${type}: the effect is in the owner's language`);
      if (["ja", "ko", "ru", "zh"].includes(locale)) assert.doesNotMatch(card.effect.replace(SERVICES, "").replace(/[\w.-]+-value/g, ""), /[a-z]{4,}/, `${locale} ${type}: ${card.effect}`);
    }
    // The exact arguments: every one the agent gave is on the card, with its value (a sample figure that is not
    // digits is shown as written, marked unreadable).
    for (const [key, value] of Object.entries({ ...action.input, ...action.params }))
      assert.ok(en.args.some((a) => a.value === value || a.value === `${value} · unreadable amount`), `${type}: ${key} shown`);
    // Undo is said for everything that changes something, and where it goes for everything that leaves.
    assert.ok(en.undo === null || ["yes", "no"].includes(en.undo), type);
    if (en.leaves) assert.equal(en.undo === "yes", false, `${type}: what leaves the device cannot be called undoable`);
  }
  assert.equal(REAL_ACTION_TYPES.length, 239, "the real action types, counted from their executors");
});

test("paying, sending, publishing and cancelling are allowed once each time, and only work that stays here and can be changed is allowed for a task", () => {
  for (const action of [{ type: "qbo.payBill", amount: 40, currency: "EUR" }, { type: "stripe.refund", params: { chargeId: "ch_1", amount: 9, currency: "EUR" } }, { type: "records.sendMessage", recordId: "m" },
    { type: "email.send", to: "a@b.c", html: "Bonjour" }, { type: "twilio.broadcastSMS", params: { recipients: ["+33600000000"], body: "x" } }, { type: "slack.postMessage", params: { channel: "#a", text: "x" } },
    { type: "gcal.cancelEvent", params: { eventId: "e" } }, { type: "smartAgent.withdrawEarnings", jobId: "1", amount: "4.5", currency: "BNZ", wallet: `0x${"7".repeat(40)}` }, { type: "shopify.createProduct" }]) {
    const card = approvalCard(action);
    assert.ok(card.act, `${action.type}: its act is named`);
    assert.deepEqual([card.once, card.forTask, allowsForTask(action)], [true, false, false], action.type);
    assert.equal(card.undo, "no", action.type);
  }
  // A connector change, a public portal submission, a workflow run or a final record is allowed once too.
  for (const type of ["hubspot.upsertContact", "billing.chorusAction", "runWorkflow", "gmao.recordServiceAcceptance"]) assert.equal(approvalCard({ type, recordId: "r" }).once, true, type);
  // Internal, reversible work can be allowed for its task.
  for (const type of ["casework.saveRecord", "purchasing.saveItem", "sales.saveRecord"]) {
    const card = approvalCard({ type, recordId: "r", input: {} });
    assert.deepEqual([card.forTask, card.undo, card.leaves, onceAct({ type })], [true, "yes", null, null], type);
  }
});

test("a payment without an amount and its currency, or a message without a recipient, cannot be allowed, and an amount always shows its currency", () => {
  assert.deepEqual(approvalCard({ type: "qbo.payBill" }).missing, ["amount", "currency"]);
  assert.deepEqual(approvalCard({ type: "qbo.payBill", amount: 40 }).missing, ["currency"]);
  assert.deepEqual(approvalCard({ type: "qbo.payBill", amount: 40, currency: "EUR" }).missing, []);
  assert.deepEqual(approvalCard({ type: "email.send", subject: "Devis", html: "Bonjour" }).missing, ["recipient"]);
  assert.deepEqual(approvalCard({ type: "email.send", to: "client@example.com", html: "Bonjour" }).missing, []);
  assert.match(approvalCard({ type: "qbo.payBill", amount: 40, currency: "EUR" }, { locale: "fr" }).args.find((a) => a.label === "Montant").value, /^40,00\s€$/u);
  // With no currency known, the figure stands alone: none is made up, and it cannot be allowed.
  assert.equal(approvalCard({ type: "qbo.payBill", amount: 40 }, { locale: "fr" }).args.find((a) => a.label === "Montant").value, "40");
  const team = [{ id: "t", charter: { rules: { currency: "CHF" } } }];
  assert.match(approvalCard({ type: "qbo.payBill", amount: 40, companyId: "t" }, { locale: "en", teams: team }).args.find((a) => a.label === "Amount").value, /CHF/);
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
  const known = new Set(REAL_ACTION_TYPES);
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
  assert.notEqual(taskGrantClass({ type: "gmao.transitionWorkOrder", status: "acknowledged" }), taskGrantClass({ type: "gmao.transitionWorkOrder", status: "en_route" }));
  // A class is read where its engine reads it, and the same key saying anything else elsewhere is asked.
  assert.equal(taskGrantClass({ type: "casework.saveRecord", kind: "visit", input: { kind: "signature" } }), null);
  assert.equal(taskGrantClass({ type: "sales.saveRecord", stage: "proposal", input: { type: "opportunity", stage: "accepted", evidenceReference: "x" } }), null);
  assert.equal(taskGrantClass({ type: "gmao.transitionWorkOrder", status: "en_route", params: { status: "acknowledged" } }), null);
  assert.equal(taskGrantClass({ type: "casework.saveRecord", kind: "visit" }), null, "a class given only where the engine does not read it asks");
  // An attached bank document, and an IBAN in any case, are asked every time.
  assert.equal(taskGrantClass({ type: "grants.attachDocument", input: { documentType: "bank_details" } }), null);
  assert.equal(taskGrantClass({ type: "casework.saveRecord", input: { kind: "visit", note: "virement fr76 3000 6000 0112 3456 7890 189" } }), null);
  // Committing words in the interface's languages, and flags at any depth.
  for (const stage of ["terminée", "clôturé", "gagné", "validée", "acceptée", "payé", "signées", "envoyé", "done", "finished", "pagado", "firmada", "оплачено", "已完成", "署名済み", "결제 완료"])
    assert.equal(taskGrantClass({ type: "sales.saveRecord", input: { type: "opportunity", stage } }), null, stage);
  assert.equal(taskGrantClass({ type: "casework.saveRecord", input: { kind: "visit", data: { x: [{ y: { confirmed: true } }] } } }), null);
});

// Review 22. Bank details are found however an agent writes them, and only real IBANs are: a reference that happens to
// pass mod-97 is not one. Every argument is read whole, or the grant is refused. A word that waits or denies beside a
// committing one ("pending_signature", "未承認") commits nothing; the review's committing words do.
test("an IBAN is found however it is written and only a real one is; every argument is read whole; waiting words commit nothing", () => {
  const visit = (input) => taskGrantClass({ type: "maintenance.saveRecord", input: { kind: "visit", ...input } });
  const iban = "FR7630006000011234567890189", german = "DE89370400440532013000";
  for (const note of [iban, german, iban.toLowerCase(), "FR76\u00a03000\u200b6000.0112-3456\u202f7890 189", "ＦＲ７６３０００６００００１１２３４５６７８９０１８９",
    `ibanFR7630006000011234567890189merci`, `ref_${german}_ok`, "DE89 3704 0044 0532 0130 00", "de89-3704-0044-0532-0130-00"])
    assert.equal(visit({ note }), null, `an IBAN in ${JSON.stringify(note)}`);
  for (const note of ["Compresseur RT11 pour test site nord", "OI_000100004 · DE12 hall B, FR12 rue des Lilas", "Commande PO-2026-0042 du 12/11", "SIRET 552 100 554 00025",
    "FR7630006000011234567890188", "XX7630006000011234567890189"])
    assert.equal(visit({ note }), "maintenance.saveRecord|kind=visit", `not an IBAN: ${note}`);
  // At any depth, each object once; too large or too deep to read whole, the grant is refused rather than given.
  const nested = (levels, leaf) => { const root = {}; let at = root; for (let i = 0; i < levels; i++) at = at.next = {}; Object.assign(at, leaf); return root; };
  assert.equal(visit({ data: nested(30, { status: "paid" }) }), null, "a state 30 levels down");
  assert.equal(visit({ data: nested(30, { confirmed: true }) }), null, "a flag 30 levels down");
  assert.equal(visit({ data: nested(30, { bankDetails: { iban } }) }), null, "bank details 30 levels down");
  assert.equal(visit({ data: nested(200, {}) }), null, "too deep to read whole");
  assert.equal(visit({ rows: Array.from({ length: 6000 }, (_, i) => ({ line: i })) }), null, "too large to read whole");
  const cycle = { note: "boucle" }; cycle.self = cycle;
  assert.equal(visit({ data: cycle }), "maintenance.saveRecord|kind=visit", "a cycle is read once");
  assert.equal(visit({ lines: [{ status: "shipped" }] }), null, "a state inside a list");
  // Waiting and denying words before the committing one, in every script the interface reads (review 23: a waiting
  // word after it no longer counts, except where Chinese, Japanese and Korean grammar puts it).
  for (const status of ["pending_signature", "awaiting payment", "not_sent", "ready_to_sign", "un-signed", "non signé", "не подписан",
    "待付款", "待签署", "未承認", "承認待ち", "미결제", "승인 대기"])
    assert.equal(visit({ status }), "maintenance.saveRecord|kind=visit", status);
  // The words review 22 added, after NFKC: full-width and invisible characters do not hide them.
  for (const status of ["shipped", "dispatched", "agreed", "booked", "ratified", "countersigned", "conclu", "accordé", "vendido", "pedido", "согласовано", "заключен",
    "已签约", "已下单", "発注済み", "合意", "합의", "낙찰", "ｓｈｉｐｐｅｄ", "si\u200bgned", "pending then paid"])
    assert.equal(visit({ status }), null, status);
  // A whole word only: a longer word that contains one commits nothing.
  for (const status of ["unsignedness", "presented_for_review", "paidia"]) assert.equal(visit({ status }), "maintenance.saveRecord|kind=visit", status);
  // A link whose engine requires confirmed:true can never run on a grant: it is not on the list.
  assert.ok(!TASK_GRANTABLE.includes("grants.linkDocument"));
});

// Review 23. An IBAN hidden by any invisible character, combining mark, script's digits or separator is still found,
// and so is one written as a key. A word that waits or denies counts only right before the committing word, once:
// anything else, or anything in doubt, is asked. Bank words name bank details only beside a code. A payload too
// long to read is refused before it is scanned.
test("hidden IBANs are found, waiting words count only before the committed word, and bank words need a code", () => {
  const visit = (input) => taskGrantClass({ type: "maintenance.saveRecord", input: { kind: "visit", ...input } });
  const granted = "maintenance.saveRecord|kind=visit";
  const iban = "FR7630006000011234567890189";
  for (const note of ["FR76\u034F3000\uFE0F6000\u{E0020}0112\u31643456 7890 189", "FR\u0667\u06663000\u200D6000011234567890189", "FR\u096D\u096C30006000011234567890189",
    "FR76/3000_6000,0112:3456+7890 189", "F\u0301R7630006000011234567890189"])
    assert.equal(visit({ note }), null, `an IBAN in ${JSON.stringify(note)}`);
  assert.equal(visit({ data: { [iban]: "voir pièce jointe" } }), null, "an IBAN written as a key");
  assert.equal(visit({ data: { "BIC BNPAFRPP": true } }), null, "bank details written as a key");
  // Committed: the waiting word after it, twice denied, another phrase, a digit or a hidden character in between.
  for (const status of ["paid_pending", "signed_awaiting_countersignature", "completed_pending", "signature_pending", "paymentAwaiting", "not not signed",
    "not un-signed", "pending: no, paid: yes", "not ready to sign", "paid2", "pa\u200bid", "paid\u200bpending", "not\u200bsigned"])
    assert.equal(visit({ status }), null, status);
  // Not yet committed: the waiting or denying word right before it, in English, French, Spanish and Russian.
  for (const status of ["awaiting_payment", "not_signed", "unpaid", "not yet paid", "en attente de paiement", "en_attente_signature", "pas encore signé",
    "pendiente de pago", "sin firma", "ожидает оплаты", "ещё не подписан"])
    assert.equal(visit({ status }), granted, status);
  // A bank word alone names nothing; beside a BIC or an account, sort code, routing number or RIB, it does.
  for (const note of ["Swift", "Rib cage", "BIC pen", "swift delivery of PO 123", "Passer au RIB du chantier demain"]) assert.equal(visit({ note }), granted, note);
  for (const note of ["BIC: BNPAFRPP", "Swift BNPAFRPPXXX", "RIB 30004 00001 01234567890 12", "sort code 12-34-56", "routing number 021000021", "BNPAFRPP (BIC)",
    "account no. 12345678", "Payer sur le nouveau RIB", "Our bank details have changed", "Changement de coordonnées bancaires", "nueva IBAN a partir de hoy"])
    assert.equal(visit({ note }), null, note);
  // Text past 64 KB is not read in part.
  assert.equal(visit({ note: "x".repeat(70 * 1024) }), null, "too long to read whole");
  assert.equal(visit({ note: "x".repeat(60 * 1024) }), granted);
});

test("a task grant never covers money, signatures, orders or a final state, main refuses it too, and a restored copy earns it again", { timeout: 120000 }, () =>
  runFixture("test/fixtures/company/task-grant-allowlist.js", /Task grant allowlist passed/));

test("a sale that writes on another team's dossier, or a move that emails the client, says so and is asked every time", { timeout: 120000 }, () =>
  runFixture("test/fixtures/company/grant-consequences.js", /Grant consequences passed/));

// Review 22 D5: a task-scope approval of an action with consequences is refused before the task's attempt starts, not
// after issues.resumeApproval has opened one that the refusal then leaves behind.
test("an action with consequences is refused for its task before an attempt starts", async () => {
  const { readFileSync } = await import("node:fs");
  const service = readFileSync(new URL("../src/services/company.service.js", import.meta.url), "utf8");
  const approve = service.slice(service.indexOf("export async function approveAction"));
  const check = approve.search(/if \(scope === 'task'\) \{[\s\S]*?pending\.consequences[\s\S]*?only be allowed once/);
  assert.ok(check > 0, "the task-scope check reads the consequences main attached");
  assert.ok(check < approve.indexOf("resumeApprovedTask(charter, pending, scope)"), "and refuses before the attempt starts");
});

// Review 13, the standard paths. What a team's standing instructions prepared is decided on the same card as any
// waiting action, in the brief where the owner reads it: a text filed in a case, a follow-up day, a message for a
// maintenance client, a slot, a monthly report on a client's page. Its effect says what leaves and when; Allow waits
// for what the page still needs (a day, a flagged text read); Deny asks a reason, which main keeps.
test("a prepared text, follow-up, client message, slot or report says what it does and is decided like any action", () => {
  const day = new Date(2026, 11, 14, 12).getTime();
  const cases = [
    [salesProposalCard, { kind: "followup", label: "Dupont", subject: "Votre devis", draft: "Bonjour", grounded: true }, {}, /Files this text in the case of Dupont\. Nothing is sent/, null, "no", null],
    [salesProposalCard, { kind: "plan_followup", label: "Dupont", nextAt: day, draft: null }, {}, /Sets the next follow-up of Dupont to Monday, December 14, 2026/, null, "yes", null],
    [maintenanceProposalCard, { kind: "announce", label: "OI-1", recipient: "a@acme.test", subject: "Visite", draft: "Bonjour", grounded: true, mails: { client: "ACME" } }, {}, /ACME’s contract sends it at once/, { to: "ACME" }, "no", "send"],
    [maintenanceProposalCard, { kind: "acknowledge", label: "OI-1", recipient: "a@acme.test", draft: "Bonjour", grounded: true, mails: null }, {}, /Marks the request as taken into account.*Nothing is sent/, null, "no", null],
    [maintenanceProposalCard, { kind: "slot", label: "OI-1", scheduledAt: new Date(2026, 11, 14, 9, 30).getTime(), draft: null }, {}, /Books this work order for Dec 14, 2026, 9:30 AM in the planning/, null, "yes", null],
    [clientReportCard, { client: "ACME", label: "ACME · 2026-11", period: { key: "2026-11" } }, {}, /on ACME’s page, where anyone holding that client’s link can read it\. Nothing is emailed/, { to: "ACME" }, null, "publish"],
  ];
  for (const [build, r, state, effect, leaves, undo, act] of cases) {
    const card = build(r, { locale: "en", ...state });
    assert.match(card.effect, effect, card.type);
    assert.deepEqual([card.leaves, card.undo, card.act, card.once, card.forTask, card.missing], [leaves, undo, act, true, false, []], card.type);
    assert.ok(card.args.every((arg) => arg.label && arg.value), card.type);
    for (const locale of LOCALES.slice(1)) {
      const other = build(r, { locale, ...state });
      assert.notEqual(other.effect, card.effect, `${locale} ${card.type}`);
      assert.ok(other.args.every((arg, i) => arg.label !== card.args[i].label || /^(?:Client)$/.test(arg.label)), `${locale} ${card.type}: labels in the owner's language`);
    }
  }
  // Allow waits for a day to come and for a flagged text to be read, or rewritten by the owner.
  assert.deepEqual(salesProposalCard({ kind: "plan_followup", label: "Dupont", nextAt: day, draft: null }, { nextAt: null }).missing, ["date"]);
  assert.deepEqual(maintenanceProposalCard({ kind: "slot", label: "OI-1", scheduledAt: day, draft: null }, { scheduledAt: null }).missing, ["date"]);
  for (const build of [salesProposalCard, maintenanceProposalCard]) {
    const flagged = { kind: "followup", label: "Dupont", draft: "Bonjour", grounded: false };
    assert.deepEqual(build(flagged).missing, ["read"]);
    assert.deepEqual(build(flagged, { read: true }).missing, []);
  }
});

test("the briefs and the goal room decide prepared work only on the card, and every denial sends its reason", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (name) => readFileSync(new URL(`../src/components/company/${name}.vue`, import.meta.url), "utf8");
  const brief = read("CompanyBrief"), maintenance = read("CompanyMaintenanceBrief"), room = read("CompanyGoalRoom");
  // Each decision of a prepared action, a report or a message is the card's Allow or Deny, its reason passed on.
  assert.match(brief, /<ApprovalCard :card="salesProposalCard\(r,[^"]*"[\s\S]*?@allow="decideAction\(r, 'approve'\)" @deny="decideAction\(r, 'dismiss', \$event\)"/);
  assert.match(maintenance, /<ApprovalCard v-if="!r\.published" :card="clientReportCard\(r,[\s\S]*?@allow="decideReport\(r, 'approve'\)" @deny="decideReport\(r, 'dismiss', \$event\)"/);
  assert.match(maintenance, /<ApprovalCard :card="maintenanceProposalCard\(r,[\s\S]*?@allow="decideAction\(r, 'approve'\)" @deny="decideAction\(r, 'dismiss', \$event\)"/);
  for (const [name, source] of [["CompanyBrief", brief], ["CompanyMaintenanceBrief", maintenance]]) {
    const calls = [...source.matchAll(/decide(?:Action|Report)\(r, '(approve|dismiss)'[^)]*\)/g)].map((m) => m[0]);
    assert.ok(calls.length >= 2, name);
    for (const call of calls) assert.ok(call.includes("approve") || call.endsWith("$event)"), `${name}: ${call} carries the reason typed on the card`);
    assert.match(source, /\.\.\.\(decision === "dismiss" \? \{ reason \} : \{\}\)/, `${name} sends the reason to main`);
  }
  // The goal room lists what waits and opens its card: no decision is taken there, nor a fixed reason written for the owner.
  assert.doesNotMatch(room, /companyStore\.(?:reject|approve)\(|Rejected by owner/);
  assert.match(room, /@click="\$emit\('open-view', 'approvals'\)">Review</);
  // What main found missing refuses the approval before a task attempt starts, as consequences do.
  const service = readFileSync(new URL("../src/services/company.service.js", import.meta.url), "utf8");
  const approve = service.slice(service.indexOf("export async function approveAction"));
  assert.ok(approve.indexOf("pending.missing?.length") > 0 && approve.indexOf("pending.missing?.length") < approve.indexOf("resumeApprovedTask(charter, pending, scope)"));
});
