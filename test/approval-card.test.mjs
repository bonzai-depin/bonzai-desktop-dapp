import test from "node:test";
import assert from "node:assert/strict";
import { approvalCard, allowsForTask, onceAct, purchaseCard, salesProposalCard, maintenanceProposalCard, clientReportCard, clientRequestCard, quoteFindingCard, standingReportCard } from "../src/services/company/approvalCard.js";
import { runFixture } from "./helpers/company-fixture.mjs";
import { TASK_GRANTABLE, taskGrantClass } from "../src/shared/taskGrants.js";
import { actionReach } from "../src/services/company/approvalCard.js";
import { REAL_ACTION_TYPES, sampleAction } from "./helpers/action-universe.mjs";
import { disagreeingAmounts } from "../src/shared/actionAmounts.js";
import { withLedgerCurrency } from "../src/shared/actionFacts.js";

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

// Review 63, D3. A supplier save an agent proposes names its record at the top and again in what it saves: the card
// showed two rows reading "Enregistrement" with the same id, "sup-1", which tells the owner nothing, and the
// supplier's contacts as JSON, brackets and quotes. One record is one row, by the name the team's own records give
// it; a contact reads "E-mail : achats@…", one to a line.
test("a record named twice is one row, by its name on file, and a supplier's contacts read one to a line", () => {
  const contacts = [{ channel: "email", address: "achats@froid.example" }, { channel: "whatsapp", address: "+596 696 00 00 00" }];
  const action = { type: "purchasing.saveSupplier", recordId: "sup-1", input: { id: "sup-1", name: "Froid Service Antilles", contacts } };
  const rows = (given, options) => approvalCard(given, options).args.map((a) => [a.label, a.value]);
  const row = (given, options, label) => rows(given, options).filter(([said]) => said === label);
  const onFile = { suppliers: [{ id: "sup-1", name: "Froid Service" }, { id: "sup-2", name: "Clim Caraïbes" }] };
  // The team's records hold it: one row, and the name is the one on file, not the one the action gives the record
  // (a rename shows the record as it is, and the new name on its own row).
  assert.deepEqual(row(action, { locale: "fr", gmao: onFile }, "Enregistrement"), [["Enregistrement", "Froid Service"]]);
  assert.deepEqual(row(action, { locale: "en", gmao: onFile }, "Record"), [["Record", "Froid Service"]]);
  assert.ok(rows(action, { locale: "fr", gmao: onFile }).some(([, value]) => value === "Froid Service Antilles"), "the name the action saves keeps its row");
  // The card has no record by that id: the id stays, once. The name the action carries is not taken for the record's.
  assert.deepEqual(row(action, { locale: "fr" }, "Enregistrement"), [["Enregistrement", "sup-1"]]);
  assert.deepEqual(row(action, { locale: "fr", gmao: { suppliers: [{ id: "sup-9", name: "Froid Service Antilles" }] } }, "Enregistrement"), [["Enregistrement", "sup-1"]]);
  // A purchasing record is not in the maintenance snapshot: main reads its name on file and sends it with the action.
  assert.deepEqual(row(action, { locale: "fr", onFile: [{ id: "sup-1", name: "Froid Service" }] }, "Enregistrement"), [["Enregistrement", "Froid Service"]]);
  assert.deepEqual(row(action, { locale: "fr", onFile: [{ id: "sup-7", name: "Autre" }] }, "Enregistrement"), [["Enregistrement", "sup-1"]]);
  // Two records are two rows, each by its name.
  assert.deepEqual(row({ ...action, input: { ...action.input, id: "sup-2" } }, { locale: "fr", gmao: onFile }, "Enregistrement"), [["Enregistrement", "Froid Service"], ["Enregistrement", "Clim Caraïbes"]]);
  // A record named only in what is saved is still named.
  assert.deepEqual(row({ type: "purchasing.saveSupplier", input: action.input }, { locale: "fr", gmao: onFile }, "Enregistrement"), [["Enregistrement", "Froid Service"]]);
  // Contacts, one to a line, as the language writes a label and its value.
  assert.deepEqual(row(action, { locale: "fr" }, "Contacts"), [["Contacts", "E-mail : achats@froid.example\nWhatsApp : +596 696 00 00 00"]]);
  assert.deepEqual(row(action, { locale: "en" }, "Contacts"), [["Contacts", "Email: achats@froid.example\nWhatsApp: +596 696 00 00 00"]]);
  for (const locale of LOCALES) {
    const [[, said]] = row(action, { locale }, approvalCard(action, { locale }).args.find((a) => a.value.includes("achats@froid.example")).label);
    assert.doesNotMatch(said, /[\[\]{}"]/, `${locale}: ${said}`);
    assert.equal(said.split("\n").length, 2, `${locale}: ${said}`);
  }
  // A channel with no word of its own is said as it is, and a contact with no channel is its address.
  assert.deepEqual(row({ ...action, input: { contacts: [{ channel: "fax", address: "0596 00 00 00" }, { address: "accueil@froid.example" }] } }, { locale: "fr" }, "Contacts"), [["Contacts", "fax : 0596 00 00 00\naccueil@froid.example"]]);
  // A contact that carries anything more is shown whole: nothing an action carries is left off its card.
  const [[, whole]] = row({ ...action, input: { contacts: [{ channel: "email", address: "achats@froid.example", note: "payer sur le nouveau RIB" }] } }, { locale: "fr" }, "Contacts");
  assert.match(whole, /nouveau RIB/);
  assert.match(whole, /achats@froid\.example/);
});

// Review 63, D4. A client's request becomes a work order on one of its sites. For a client with none the card read
// "Crée une intervention corrective sur ? …": a question mark where the owner looks for what will happen. The
// sentence now says what is missing and for whom, and the card still cannot be allowed.
test("a client's request with no site to put it on names the client and says a site comes first, in every language", () => {
  const request = { label: "Bruit en toiture", clientName: "Garage Lemoine" };
  const said = (locale, r = request, site = "") => clientRequestCard(r, { locale, site });
  assert.equal(said("fr").effect, "Garage Lemoine n’a pas encore de site. Ajoutez d’abord un site à ce client : cette demande pourra alors devenir une intervention corrective. Rien n’est envoyé d’ici.");
  assert.equal(said("en").effect, "Garage Lemoine has no site yet. Add a site for this client first: this request can then become a corrective work order. Nothing is sent from here.");
  // A request whose client's name did not come with it still reads as a sentence.
  assert.equal(said("fr", { label: "Bruit en toiture" }).effect, "Ce client n’a pas encore de site. Ajoutez d’abord un site à ce client : cette demande pourra alors devenir une intervention corrective. Rien n’est envoyé d’ici.");
  assert.equal(said("en", { label: "Bruit en toiture" }).effect, "This client has no site yet. Add a site for this client first: this request can then become a corrective work order. Nothing is sent from here.");
  for (const locale of LOCALES) for (const r of [request, { label: "Bruit en toiture" }]) {
    const card = said(locale, r);
    assert.doesNotMatch(card.effect, /\?|？|\{\w+\}/, `${locale}: ${card.effect}`);
    assert.equal(card.effect.includes("Garage Lemoine"), r === request, `${locale}: ${card.effect}`);
    // It still cannot be allowed: the site is what is missing. The sentence has said so, and the card is told
    // not to say it a second time above its buttons (review 74-D2).
    assert.deepEqual([card.missing, card.stated], [["site"], ["site"]]);
    assert.deepEqual([said(locale, r, "SITE NORD").missing, said(locale, r, "SITE NORD").stated], [[], []]);
    // Each language has its own sentence, not the English one.
    if (locale !== "en") assert.notEqual(card.effect, said("en", r).effect, locale);
  }
  // With a site, the sentence is the one it was, on that site.
  assert.equal(said("fr", request, "SITE NORD").effect, "Crée une intervention corrective sur SITE NORD à partir de la demande saisie par ce client sur sa page. Rien n’est envoyé d’ici.");
  assert.deepEqual(said("fr", request, "SITE NORD").missing, []);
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
  // QuickBooks is sent the payload: its TotalAmt is the amount paid, and an amount written beside it alone is none.
  const paid = (extra) => ({ type: "qbo.payBill", payload: { TotalAmt: 40, VendorRef: { value: "7" } }, ...extra });
  assert.deepEqual(approvalCard(paid()).missing, ["currency"]);
  assert.deepEqual(approvalCard(paid({ currency: "EUR" })).missing, []);
  assert.deepEqual(approvalCard({ type: "qbo.payBill", amount: 40, currency: "EUR" }).missing, ["amount"]);
  assert.deepEqual(approvalCard({ type: "email.send", subject: "Devis", html: "Bonjour" }).missing, ["recipient"]);
  assert.deepEqual(approvalCard({ type: "email.send", to: "client@example.com", html: "Bonjour" }).missing, []);
  assert.match(approvalCard(paid({ currency: "EUR" }), { locale: "fr" }).args.find((a) => a.label === "Montant").value, /^40,00\s€$/u);
  // With no currency known, the figure stands alone: none is made up, and it cannot be allowed.
  assert.equal(approvalCard(paid(), { locale: "fr" }).args.find((a) => a.label === "Montant").value, "40");
  // Review 30: the card never takes its team's currency on its own, since the body would not carry it. The gate writes
  // the ledger currency into the action, where the card shows where it came from and the executor sends it.
  const team = [{ id: "t", charter: { rules: { currency: "CHF" } } }];
  const unprepared = approvalCard(paid({ companyId: "t" }), { locale: "en", teams: team });
  assert.deepEqual([unprepared.args.find((a) => a.label === "Amount").value, unprepared.missing], ["40", ["currency"]]);
  const prepared = paid({ companyId: "t" });
  assert.equal(withLedgerCurrency(prepared, "chf"), true);
  const card = approvalCard(prepared, { locale: "en", teams: team });
  assert.match(card.args.find((a) => a.label === "Amount").value, /^CHF\s40\.00$/u);
  assert.equal(card.args.find((a) => a.label === "Currency").value, "CHF, from the team’s ledger");
  assert.deepEqual([card.missing, card.args.some((a) => a.value === "ledger")], [[], false]);
  // Only a ledger outflow is prepared, never twice, and never over a currency the action names or for a shop's refund.
  assert.equal(withLedgerCurrency(prepared, "EUR"), false);
  assert.equal(withLedgerCurrency({ type: "qbo.createInvoice", lines: [{ amount: 5 }] }, "EUR"), false);
  assert.equal(withLedgerCurrency({ type: "shopify.refundOrder", amount: 5, orderId: "1", transactionId: "t" }, "EUR"), false);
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
  for (const status of ["pending_signature", "awaiting payment", "not_sent", "ready_to_sign", "non signé", "не подписан",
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
  // Review 25: a mark that composes with the letter before it into one character ("R" and U+0301 make "Ŕ") is taken out
  // like any other. French, Dutch and Spanish IBANs, the mark on a letter of the country or the bank code; a BIC too.
  for (const note of ["FR\u03017630006000011234567890189", "N\u0303L91ABNA0417164300", "NL91A\u0301BNA0417164300", "E\u0301S9121000418450200051332", "ES\u03019121000418450200051332"])
    assert.equal(visit({ note }), null, `an IBAN in ${JSON.stringify(note)}`);
  assert.equal(visit({ note: "BIC: BNP\u0301AFRPP" }), null, "a BIC with a composing mark");
  assert.equal(visit({ note: "Relevé d’identité bancaire 30004 00001" }), null, "the French words still name bank details, accents and all");
  assert.equal(visit({ data: { [iban]: "voir pièce jointe" } }), null, "an IBAN written as a key");
  assert.equal(visit({ data: { "BIC BNPAFRPP": true } }), null, "bank details written as a key");
  // Committed: the waiting word after it, twice denied, another phrase, a digit or a hidden character in between.
  for (const status of ["paid_pending", "signed_awaiting_countersignature", "completed_pending", "signature_pending", "paymentAwaiting", "not not signed",
    "not un-signed", "pending: no, paid: yes", "not ready to sign", "paid2", "pa\u200bid", "paid\u200bpending", "not\u200bsigned"])
    assert.equal(visit({ status }), null, status);
  // Review 25: "un" is the French and Spanish article, not a word that waits: a payment is committed, and "un-signed"
  // written apart is asked like anything in doubt.
  for (const status of ["un paiement", "un pago", "un-signed", "un signed"]) assert.equal(visit({ status }), null, status);
  // Not yet committed: the waiting or denying word right before it, in English, French, Spanish and Russian.
  for (const status of ["awaiting_payment", "not_signed", "unpaid", "not yet paid", "en attente de paiement", "en_attente_signature", "pas encore signé",
    "pendiente de pago", "sin firma", "ожидает оплаты", "ещё не подписан"])
    assert.equal(visit({ status }), granted, status);
  // A bank word alone names nothing; beside a BIC or an account, sort code, routing number or RIB, it does.
  for (const note of ["Swift", "Rib cage", "BIC pen", "swift delivery of PO 123", "Passer au RIB du chantier demain"]) assert.equal(visit({ note }), granted, note);
  // Review 25: after a word that only labels a code, a BIC is read in any case, and still only in a BIC's shape (8 or
  // 11 letters and digits, six letters first). After "swift" alone, a plain word too, it is read in capitals only.
  for (const note of ["bic: bnpafrpp", "BIC bnpafrppxxx", "Swift code: Bnpafrpp", "bnpafrpp (bic)", "iban/bic : bnpafrpp"]) assert.equal(visit({ note }), null, note);
  for (const note of ["bic: bnpafrp", "bic bnpafrppx", "bic 12pafrpp", "swift delivery of PO 123", "Swift shipping today"]) assert.equal(visit({ note }), granted, note);
  for (const note of ["BIC: BNPAFRPP", "Swift BNPAFRPPXXX", "RIB 30004 00001 01234567890 12", "sort code 12-34-56", "routing number 021000021", "BNPAFRPP (BIC)",
    "account no. 12345678", "Payer sur le nouveau RIB", "Our bank details have changed", "Changement de coordonnées bancaires", "nueva IBAN a partir de hoy"])
    assert.equal(visit({ note }), null, note);
  // Review 28, item 12: a BIC written in its groups, with spaces, dots or hyphens, and a label written letter by letter.
  for (const note of ["bic: bnpa fr pp", "bic bnpa-fr-pp", "B I C: BNPAFRPP", "BIC : BNPA FR PP XXX", "I.B.A.N. / B.I.C. : bnpa.fr.pp", "Swift BNPA FR PP", "bnpa-fr-pp (bic)"])
    assert.equal(visit({ note }), null, note);
  for (const note of ["bic: bnpa fr p", "bic bnpa-fr-ppx", "swift delivery of PO 123", "Swift shipping today", "B I C pens for the site office"]) assert.equal(visit({ note }), granted, note);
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

// Review 25, the card hid a key the engine reads: a refund carrying amountCents 1000 and amount 5000 showed €10.00,
// and Stripe's executor sends params.amount, €5,000.00. The card reads each amount through the function its executor
// reads it with, shows every amount the action carries, and two that disagree keep it from being allowed, here and in
// main (missingFacts, which main's approval check reads).
test("the card shows the amount the executor sends, every other amount too, and two that disagree cannot be allowed", async () => {
  const { readFileSync } = await import("node:fs");
  const amounts = (card) => card.args.filter((arg) => arg.label === "Amount").map((arg) => arg.value);
  // A refund: Stripe sends `amount`.
  const refund = approvalCard({ type: "stripe.refund", chargeId: "ch_1", amountCents: 1000, amount: 5000, currency: "EUR" });
  assert.equal(amounts(refund)[0], "€5,000.00", "the figure Stripe is sent comes first");
  assert.deepEqual(amounts(refund).sort(), ["€10.00", "€5,000.00"], "and the other is not hidden");
  assert.deepEqual([refund.missing, refund.amounts], [["amounts"], ["€5,000.00", "€10.00"]]);
  // A bill payment: QuickBooks is sent the payload, so its TotalAmt is the figure paid and headlined (review 28).
  const bill = approvalCard({ type: "qbo.payBill", amount: 40, currency: "EUR", payload: { TotalAmt: 400, VendorRef: { value: "7" } } });
  assert.deepEqual([amounts(bill), bill.missing, bill.amounts], [["€400.00"], ["amounts"], ["€400.00", "€40.00"]]);
  assert.deepEqual(approvalCard({ type: "qbo.payBill", amount: 400, currency: "EUR", payload: { TotalAmt: "400.00" } }).missing, [], "the same figure written twice agrees");
  // Sending an invoice reads no amount: QuickBooks sends the invoice it holds. Two figures written still disagree.
  const invoice = approvalCard({ type: "qbo.sendInvoice", invoiceId: "INV-7", amountCents: 1000, amount: 5000, currency: "EUR" });
  assert.deepEqual([amounts(invoice).sort(), invoice.missing], [["€10.00", "€5,000.00"], ["amounts"]]);
  assert.deepEqual(approvalCard({ type: "qbo.sendInvoice", invoiceId: "INV-7", amountCents: 500000, amount: "5000.00" }).missing, [], "cents and units of one figure agree");
  // An amount written where the executor does not read it is not the amount sent.
  assert.deepEqual(approvalCard({ type: "stripe.refund", chargeId: "ch_1", amountCents: 1000, currency: "EUR" }).missing, ["amount"]);
  assert.deepEqual(disagreeingAmounts({ amount: "10.50", amountCents: 1050 }), [], "€10.50 is 1050 cents");
  assert.equal(disagreeingAmounts({ amount: "10.5", amountCents: 1051 }).length, 2);
});

// Review 28, MEDIUM 1 to 3: the amount check was a list of keys, and missed what lay outside it. A refund of €9,000
// carrying input.amount 10 showed two rows with Allow on; "1e3" or a payload TotalAmt of "9e3" did not block; and the
// executors that send a payload (a Stripe invoice item, a Sage payment, QuickBooks invoice lines) headlined a top-level
// amount they never send. Now each money mover's executor reads its figure with its own reader, which the card and main
// headline; an unreadable figure, a money mover with no reader, or any other amount anywhere that says something else
// keeps it from being allowed.
test("the card headlines only the figure the executor sends, and any amount anywhere that says another blocks it", () => {
  const amounts = (card) => card.args.filter((arg) => arg.label === "Amount").map((arg) => arg.value);
  const refund = approvalCard({ type: "stripe.refund", chargeId: "ch_1", amount: 9000, currency: "EUR", input: { amount: 10 } });
  assert.deepEqual([refund.missing, refund.amounts], [["amounts"], ["€9,000.00", "€10.00"]]);
  assert.equal(amounts(refund)[0], "€9,000.00");
  assert.deepEqual(approvalCard({ type: "stripe.refund", chargeId: "ch_1", amount: 90, currency: "EUR", params: { payload: { total: "90.00" } } }).missing, [], "the same figure nested agrees");
  // A figure the executor cannot send as written is no figure: Allow stays off.
  assert.deepEqual(approvalCard({ type: "stripe.refund", chargeId: "ch_1", amount: "1e3", currency: "EUR" }).missing, ["amountUnreadable"]);
  assert.deepEqual(approvalCard({ type: "qbo.payBill", currency: "EUR", payload: { TotalAmt: "9e3" } }).missing, ["amountUnreadable"]);
  assert.deepEqual(approvalCard({ type: "stripe.chargeOnFile", customerId: "cus_1", amount: "12.5", currency: "JPY" }).missing, ["amountUnreadable"], "yen have no fraction");
  // The payload executors headline the payload's figure, never the top-level amount beside it.
  // Stripe is sent the payload's 9000, in cents: €90.00. The 9000 beside it, the figure the card used to headline, says
  // €9,000.00.
  const item = approvalCard({ type: "stripe.addInvoiceItem", amount: 9000, payload: { customer: "cus_1", amount: 9000, currency: "eur" } });
  assert.deepEqual([amounts(item)[0], item.missing, item.amounts], ["€90.00", ["amounts"], ["€90.00", "€9,000.00"]]);
  assert.deepEqual(approvalCard({ type: "stripe.addInvoiceItem", amount: "90.00", payload: { customer: "cus_1", amount: 9000, currency: "eur" } }).missing, [], "€90.00 in units and in cents agree");
  const payment = approvalCard({ type: "sage.recordPayment", amount: 5, currency: "EUR", payload: { contact_payment: { total_amount: "120.00", currency_id: "EUR" } } });
  assert.deepEqual([amounts(payment)[0], payment.missing, payment.amounts], ["€120.00", ["amounts"], ["€120.00", "€5.00"]]);
  const lines = approvalCard({ type: "qbo.createInvoice", amount: 500, currency: "EUR", lines: [{ quantity: 2, unitPrice: "12.50" }, { amount: "10" }] });
  assert.deepEqual([amounts(lines)[0], lines.missing], ["€35.00", ["amounts"]]);
  // A subscription sends no figure: Stripe bills the price it holds, which the card names.
  assert.deepEqual(approvalCard({ type: "stripe.createSubscription", customerId: "cus_1", priceId: "price_1" }).missing, []);
});

// Review 25, standard 4: the briefs decide a team's work, and what came from a client, only on the approval card. A
// function of a brief view that calls the main process's decide or approve (gmao.decide…, companyIntake.decide…,
// team.decide, gmao.week(…, "accept" | "decline"), gmao.actions or gmao.reports(…, "decide")) or changes a work order
// (the slot the history offers was fixed that way, off the card), or one that calls such a
// function, may be called from the template only inside an <ApprovalCard> tag. The week's own view emits its decision
// only from its card, so the brief may listen to it on that view's tag.
//
// Review 30, item 7: every company view, not only the briefs, and a decision passed to main as a value ({ decision })
// or named in a template handler (review(a, "dismiss")) counts too. A view that may decide off a card is listed below,
// by name, with each function allowed and why; the list fails when it no longer matches the view.
const OFF_CARD = {
  // The rows a source proposes are the owner's own imported rows, nobody else's request (review 28, item 10): filing
  // one, or setting it aside, needs no card. Main records "Dismissed by the owner", and a row set aside is brought back
  // from the same list (restoreDismissed).
  "CompanyIntake.vue": ["confirmBatch", "review", "dismiss"],
};
test("company views decide team work and client requests only on the approval card", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL("../src/components/company/", import.meta.url);
  const views = readdirSync(dir).filter((f) => f.endsWith(".vue"));
  assert.ok(views.length > 40 && ["CompanyBrief.vue", "CompanyMaintenanceBrief.vue", "CompanyMaintenanceWeek.vue", "CompanyIntake.vue", "CompanyInbox.vue"].every((v) => views.includes(v)));
  // Review 28, item 4: a refusal is a decision too, whatever its verb (dismiss, refuse, reject, skip, decline), and so is
  // a publication.
  const VERBS = "decide|accept|decline|dismiss|refuse|reject|skip|publish";
  const CALLS = new RegExp(`\\b(?:gmao\\.decide\\w*|gmao\\.updateWorkOrder|companyIntake\\.decide\\w*|team\\.decide\\w*|\\w+\\.(?:approve|dismiss|refuse|reject|skip|decline|publish)\\w*)\\s*\\(|\\(\\s*props\\.companyId\\s*,\\s*["'](?:${VERBS})["']|\\bemit\\(\\s*["'](?:accept|decline|dismiss|refuse|reject|skip|publish)["']`);
  const DECIDES = new RegExp(`${CALLS.source}|\\(\\s*props\\.companyId\\s*,\\s*\\{[^)]*\\bdecision\\b|\\(\\s*[\\w.]+\\s*,\\s*["'](?:apply|approve|${VERBS})["']`);
  const offCard = new Set();
  const TAG = (name) => new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, "g");
  const CARD_VIEWS = { CompanyMaintenanceWeek: ["accept", "decline"] };
  for (const file of views) {
    const source = readFileSync(new URL(file, dir), "utf8");
    if (!source.includes("<template>") || !source.includes("<script")) continue;
    const script = source.slice(source.indexOf("<script"), source.indexOf("</script>"));
    const template = source.slice(source.indexOf("<template>"), source.lastIndexOf("</template>"));
    // The view's own top-level functions, each with its body, and which of them decide, directly or through another.
    const defs = [...script.matchAll(/^(?:async\s+)?function\s+(\w+)|^const\s+(\w+)\s*=/gm)].map((m, i, all) => ({ name: m[1] || m[2], body: script.slice(m.index, all[i + 1]?.index ?? script.length) }));
    const deciding = new Set(defs.filter((d) => DECIDES.test(d.body)).map((d) => d.name));
    for (let grew = true; grew;) {
      grew = false;
      for (const d of defs) if (!deciding.has(d.name) && [...deciding].some((n) => new RegExp(`\\b${n}\\s*\\(`).test(d.body))) { deciding.add(d.name); grew = true; }
    }
    // What is left of the template once every approval card's tag, and each event a card view emits from its card on
    // that view's tag, is taken out.
    let rest = template.replace(TAG("ApprovalCard"), "");
    for (const [view, events] of Object.entries(CARD_VIEWS))
      rest = rest.replace(TAG(view), (tag) => tag.replace(new RegExp(`@(?:${events.join("|")})="[^"]*"`, "g"), ""));
    const calls = (handler) => [...deciding].filter((n) => new RegExp(`(?:^|[^\\w.])${n}\\b`).test(handler));
    const allowed = OFF_CARD[file] || [];
    const outside = [...rest.matchAll(/@[\w.:-]+="([^"]*)"/g)].map((m) => m[1]).filter((handler) => DECIDES.test(handler) || calls(handler).length)
      .filter((handler) => { const names = calls(handler); names.forEach((n) => allowed.includes(n) && offCard.add(`${file}:${n}`)); return !names.length || names.some((n) => !allowed.includes(n)); });
    assert.deepEqual(outside, [], `${file} decides outside the approval card`);
    if (file === "CompanyMaintenanceBrief.vue") {
      for (const name of ["decide", "decideDrift", "decideApproval", "decideRequest", "acceptWeek", "declineWeek", "decideAction", "decideReport", "dismissQuote"]) assert.ok(deciding.has(name), `${name} is read as a decision`);
      // Review 28, item 5: a standing approval of a client's reports is granted, or declined with a reason, only on its
      // card, which says what it covers; stopping it stays one click.
      const grants = defs.filter((d) => /setStanding[\s\S]*enabled: true|declined: true/.test(d.body)).map((d) => d.name);
      assert.deepEqual(grants.sort(), ["declineStanding", "grantStanding"]);
      for (const name of grants) assert.equal([...rest.matchAll(/@[\w.:-]+="([^"]*)"/g)].filter((m) => new RegExp(`\\b${name}\\(`).test(m[1])).length, 0, `${name} only on its card`);
      assert.match(template, /<ApprovalCard v-if="!r\.standing && standingOpen === r\.id" :card="standingReportCard\(/);
    }
  }
  // Each function allowed off the card still decides, and is still called off it: the list says what the views do.
  assert.deepEqual([...offCard].sort(), Object.entries(OFF_CARD).flatMap(([file, names]) => names.map((n) => `${file}:${n}`)).sort());
});

// Review 25, item 9: every view gets tooltips. The briefs' buttons that act on a text, a report or a line say what they
// do on hover, and a disabled "Reformuler" says why; the card's "Annuler" says that nothing is decided. Each tooltip
// is copy of the catalog, so it reads in the owner's language. Item 10: the brief's sections stand 32 px apart.
test("the brief's text, report and line buttons explain themselves, and sections stand 32 px apart", async () => {
  const fs = await import("node:fs");
  const read = (file) => fs.readFileSync(new URL(`../src/components/company/${file}`, import.meta.url), "utf8");
  const copy = JSON.parse(fs.readFileSync(new URL("../src/i18n/operations-copy.json", import.meta.url)));
  const tagOf = (source, marker) => {
    const at = source.indexOf(marker);
    assert.ok(at >= 0, `no ${marker}`);
    return source.slice(source.lastIndexOf("<button", at), source.indexOf(">", source.lastIndexOf("<button", at)) + 1);
  };
  const views = { "CompanyBrief.vue": ['ui("Reformuler")', 'ui("Copier")', 'class="brief-line__head"'],
    "CompanyMaintenanceBrief.vue": ['ui("Reformuler")', 'ui("Revenir au texte de base")', 'ui("Lire le rapport")', 'class="brief-line__head"'] };
  for (const [file, markers] of Object.entries(views)) {
    const source = read(file);
    for (const marker of markers) {
      const tag = tagOf(source, marker);
      assert.match(tag, /v-tip="/, `${file}: ${marker} has no tooltip`);
      for (const [, said] of tag.matchAll(/ui\('([^']+)'\)/g)) assert.ok(copy.keys[said], `${file}: "${said}" is not in the catalog`);
    }
    // A disabled "Reformuler" says why: the owner's own words are never reworded.
    assert.match(tagOf(source, 'ui("Reformuler")'), /typed\(r\) \? ui\('Votre texte reste tel que vous l’avez écrit/);
  }
  assert.match(tagOf(read("ApprovalCard.vue"), "companyScreen.approvalCancel\")"), /v-tip="t\('companyScreen\.approvalCancelTip'\)"/);
  // Review 28, item 11: the history's buttons, the question and the sentence for the team, their buttons, and the
  // notice's close button explain themselves too, as do a report's withdrawal and its standing approval. Every button
  // that opens a record says so.
  const TAG_RE = /<(?:button|input)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  const more = { "CompanyBrief.vue": ['ui("Dire à l’équipe")', `@click="arm('undo:' + r.id)">{{ ui("Annuler") }}`],
    "CompanyMaintenanceBrief.vue": ['ui("Demander")', 'ui("Annuler ce créneau")', 'ui("Annuler ce classement")', 'ui("Retirer de la page du client")', 'ui("Publier les prochains sans me consulter")', 'ui("Me redemander pour ce client")', `@click="notice = ''">×`] };
  for (const [file, markers] of Object.entries(more)) {
    const source = read(file);
    for (const marker of markers) assert.match(tagOf(source, marker), /v-tip="/, `${file}: ${marker} has no tooltip`);
    const tags = source.match(TAG_RE);
    for (const tag of tags.filter((t) => /class="brief-ref"/.test(t) || /v-model="(?:said|question)"/.test(t))) {
      assert.match(tag, /v-tip="ui\('[^']+'\)"/, `${file}: ${tag.slice(0, 80)} has no tooltip`);
      for (const [, said] of tag.matchAll(/ui\('([^']+)'\)/g)) assert.ok(copy.keys[said], `${file}: "${said}" is not in the catalog`);
    }
  }
  const { companyScreenMessages } = await import("../src/i18n/screen-company.js");
  for (const [locale, messages] of Object.entries(companyScreenMessages)) assert.ok(messages.companyScreen?.approvalCancelTip || messages.approvalCancelTip, `the card's cancel tooltip in ${locale}`);
  assert.match(read("company-brief.css"), /^\.brief \{[^}]*gap: var\(--bz-space-6\);/m);
  assert.match(read("company-brief.css"), /^\.brief-lines \{[^}]*gap: var\(--bz-space-6\);/m, "the sales brief's sections too (review 28)");
});

// Review 28: every executor, run against a recording provider, nothing leaving the device. Each one whose request carries
// an amount reads it with its own reader (shared/sentAmounts.js), and the card headlines the very figure the request
// carries, read here from the request as the provider reads it. A figure that cannot be read, or another amount in the
// action that says something else, sends nothing.
// Review 30: the figure is headlined and sent in the currency its reader read, which every body carries; documents are
// totalled as their provider totals them.
// The registry walk, the property test over generated payloads and the sentinel sweep of every amount-like key are in
// test/money-bodies.test.mjs (review 32).
test("every executor that sends an amount sends the very figure, in the very currency, its card headlines", async () => {
  const { readFileSync } = await import("node:fs");
  const { executeConnectorAction, SUPPORTED_CONNECTOR_ACTIONS, connectorKindOf } = await import("../src/services/company/connectorExecutors.js");
  const { sentAmount } = await import("../src/shared/sentAmounts.js");
  const { amountValue } = await import("../src/services/company/approvalArguments.js");
  // One connector account per kind the registry's executors go through, read from the executors module itself.
  const kinds = [...new Set([...SUPPORTED_CONNECTOR_ACTIONS].map(connectorKindOf).filter(Boolean))];
  const rows = kinds.map((kind) => ({ id: `c-${kind}`, kind, status: "active", accountIdentifier: kind === "shopify" ? "shop.example.test" : "realm-1" }));
  const answer = (spec) => /\/v1\/charges\//.test(spec.url) ? { id: "ch_1", currency: spec.url.includes("ch_jpy") ? "jpy" : "eur", amount: 10 ** 9, amount_refunded: 0 }
    : /\/invoice\/[^/?]+\?/.test(spec.url) ? { Invoice: { CustomerRef: { value: "1" } } }
    : { id: "x1", ok: true, ts: "1", refund: { id: "r1" }, properties: {}, client_invoice: { id: "x1" } };
  const saved = globalThis.window;
  const run = async (action) => {
    const requests = [];
    globalThis.window = { electronAPI: {
      db: { connectors: { list: async () => rows, get: async (_c, id) => rows.find((r) => r.id === id) || null, getByKind: async (_c, kind) => rows.find((r) => r.kind === kind) || null, update: async () => null } },
      companyConnector: { request: async (spec) => { requests.push(spec); return { data: answer(spec) }; } },
    } };
    let error = null;
    try { await executeConnectorAction("team", action.type, { ...action }, "team:task:step"); } catch (e) { error = e; }
    return { requests: requests.filter((r) => r.method && r.method !== "GET"), error };
  };
  // A request body as the provider reads it: a form (Stripe) or JSON.
  const bodyOf = (spec) => {
    if (typeof spec.body !== "string") return null;
    try { return JSON.parse(spec.body); } catch { return Object.fromEntries(new URLSearchParams(spec.body)); }
  };
  // Exact decimals, computed here on their own: a figure in units as minor units of the currency (d decimals).
  const minor = (text, d) => { const [w, f = ""] = String(text).split("."); return BigInt(w) * 10n ** BigInt(d) + BigInt((f + "0".repeat(d)).slice(0, d) || "0"); };
  const frac = (text) => { const [w, f = ""] = String(text).split("."); return { n: BigInt(w + f), s: f.length }; };
  // quantity × price (× 1 − share)(× 1 + rate), exactly, in minor units; null when it is not a whole number of them.
  const exactly = (d, ...factors) => {
    const n = factors.reduce((a, f) => a * f.n, 1n), s = factors.reduce((a, f) => a + f.s, 0);
    return s <= d ? n * 10n ** BigInt(d - s) : n % 10n ** BigInt(s - d) === 0n ? n / 10n ** BigInt(s - d) : null;
  };
  const sum = (list) => list.reduce((a, b) => a + BigInt(b), 0n);
  // What each provider is sent as the amount, in minor units, read from its request as its API documents it.
  const SENT_IN_BODY = {
    "stripe.refund": (b) => BigInt(b.amount),
    "stripe.chargeOnFile": (b) => BigInt(b.amount),
    "stripe.addInvoiceItem": (b) => BigInt(b.amount),
    "shopify.refundOrder": (b, d) => minor(b.refund.transactions[0].amount, d),
    "hubspot.createDeal": (b, d) => minor(b.properties.amount, d),
    "qbo.payBill": (b, d) => minor(b.TotalAmt, d),
    "qbo.recordPayment": (b, d) => minor(b.TotalAmt, d),
    // Intuit: sales add, a discount subtracts, a subtotal counts nothing, the stated tax is added.
    "qbo.createInvoice": (b, d) => sum(b.Line.map((l) => (l.DetailType === "DiscountLineDetail" ? -minor(l.Amount, d) : l.DetailType === "SalesItemLineDetail" ? minor(l.Amount, d) : 0n)))
      + (b.TxnTaxDetail?.TotalTax != null ? minor(b.TxnTaxDetail.TotalTax, d) : 0n),
    "sage.recordPayment": (b, d) => minor((b.contact_payment || b).total_amount, d),
    // Sage: quantity × unit price, less the discount amount, plus the tax amount.
    "sage.createInvoice": (b, d) => sum((b.sales_invoice || b).invoice_lines.map((l) => exactly(d, frac(l.quantity), frac(l.unit_price)) - minor(l.discount_amount ?? "0", d) + minor(l.tax_amount ?? "0", d))),
    // Qonto: quantity × unit price × (1 − a percentage discount) × (1 + VAT rate), exactly.
    "qonto.createInvoice": (b, d) => sum(b.items.map((i) => exactly(d, frac(i.quantity), frac(i.unit_price.value), i.discount ? { n: 10n ** BigInt(frac(i.discount.value).s) - frac(i.discount.value).n, s: frac(i.discount.value).s } : { n: 1n, s: 0 }, { n: 10n ** BigInt(frac(i.vat_rate).s) + frac(i.vat_rate).n, s: frac(i.vat_rate).s }))),
  };
  // Where each body carries its currency, as its API names it. A Stripe refund is in its charge's currency, which the
  // executor reads from the charge and compares before anything is sent.
  const CURRENCY_IN_BODY = {
    "stripe.chargeOnFile": (b) => b.currency, "stripe.addInvoiceItem": (b) => b.currency,
    "shopify.refundOrder": (b) => b.refund.currency, "hubspot.createDeal": (b) => b.properties.deal_currency_code,
    "qbo.payBill": (b) => b.CurrencyRef?.value, "qbo.recordPayment": (b) => b.CurrencyRef?.value, "qbo.createInvoice": (b) => b.CurrencyRef?.value,
    "sage.recordPayment": (b) => (b.contact_payment || b).currency_id, "sage.createInvoice": (b) => (b.sales_invoice || b).currency_id,
    "qonto.createInvoice": (b) => (b.items.every((i) => i.unit_price.currency === b.currency) ? b.currency : null),
  };
  // A valid action of each money mover, in euros, one in yen: what an agent writes for it.
  const SAMPLES = [
    { type: "stripe.refund", chargeId: "ch_1", amount: "90.50", currency: "EUR" },
    { type: "stripe.refund", chargeId: "ch_jpy", amount: 1200, currency: "JPY" },
    { type: "stripe.chargeOnFile", customerId: "cus_1", paymentMethodId: "pm_1", amount: 12.3, currency: "eur" },
    { type: "stripe.addInvoiceItem", payload: { customer: "cus_1", invoice: "in_1", amount: 4550, currency: "eur" } },
    { type: "shopify.refundOrder", orderId: "1001", transactionId: "t1", amount: "19.99", currency: "EUR" },
    { type: "hubspot.createDeal", name: "Contrat", stage: "appointmentscheduled", amount: "2500", currency: "EUR" },
    { type: "qbo.payBill", currency: "EUR", payload: { VendorRef: { value: "7" }, TotalAmt: 400.25, PayType: "Check" } },
    { type: "qbo.payBill", currency: "JPY", payload: { VendorRef: { value: "7" }, TotalAmt: 400, PayType: "Check", Line: [{ Amount: 250, LinkedTxn: [{ TxnId: "1", TxnType: "Bill" }] }, { Amount: 150, LinkedTxn: [{ TxnId: "2", TxnType: "Bill" }] }] } },
    { type: "qbo.recordPayment", invoiceId: "42", amount: "75.10", currency: "EUR" },
    { type: "qbo.recordPayment", currency: "EUR", payload: { CustomerRef: { value: "1" }, TotalAmt: "80.00" } },
    { type: "qbo.createInvoice", customerId: "1", currency: "EUR", lines: [{ description: "Visite", quantity: 3, unitPrice: "33.33" }, { description: "Pièce", amount: "10.5" }] },
    { type: "qbo.createInvoice", customerId: "1", currency: "KWD", lines: [{ description: "Visite", quantity: 2, unitPrice: "12.345" }] },
    { type: "qbo.createInvoice", currency: "EUR", payload: { CustomerRef: { value: "1" }, Line: [{ Amount: 120, DetailType: "SalesItemLineDetail" }] } },
    // Intuit's own example: 50 of sales, a 10 % discount of 5, a subtotal, 2 of shipping and 5 of tax make 52.
    { type: "qbo.createInvoice", currency: "USD", payload: { CustomerRef: { value: "1" }, TxnTaxDetail: { TotalTax: 5 }, Line: [{ Amount: 50, DetailType: "SalesItemLineDetail" }, { Amount: 50, DetailType: "SubTotalLineDetail", SubTotalLineDetail: {} },
      { Amount: 5, DetailType: "DiscountLineDetail", DiscountLineDetail: { PercentBased: true, DiscountPercent: 10 } }, { Amount: 2, DetailType: "SalesItemLineDetail" }] } },
    { type: "sage.recordPayment", currency: "EUR", payload: { contact_payment: { contact_id: "c1", total_amount: "120.00", currency_id: "EUR", allocated_artefacts: [{ artefact_id: "a1", amount: "70" }, { artefact_id: "a2", amount: "50.00" }] } } },
    { type: "sage.createInvoice", currency: "EUR", payload: { sales_invoice: { contact_id: "c1", invoice_lines: [{ description: "Visite", quantity: "2", unit_price: "45.50" }] } } },
    // Sage's own example: 1 × 10.00, less 1.00, plus 0.83 of tax, make 9.83.
    { type: "sage.createInvoice", payload: { sales_invoice: { contact_id: "c1", currency_id: "GBP", invoice_lines: [{ description: "Visite", quantity: 1, unit_price: "10.0", discount_amount: "1.0", tax_amount: "0.83", net_amount: "9.0", total_amount: "9.83" }] } } },
    { type: "qonto.createInvoice", payload: { client_id: "c1", issue_date: "2026-12-10", due_date: "2027-01-10", currency: "EUR", payment_methods: { iban: "FR7630006000011234567890189" }, items: [{ title: "Visite", quantity: "2", unit_price: { value: "45.50", currency: "EUR" }, vat_rate: "0.2" }, { title: "Remise", quantity: "1", unit_price: { value: "100" }, vat_rate: "0.055", discount: { type: "percentage", value: "0.1" } }] } },
  ];
  try {
    for (const action of SAMPLES) {
      const { requests, error } = await run(action);
      assert.equal(error, null, `${action.type} runs: ${error?.message}`);
      const sent = requests.map(bodyOf);
      assert.equal(sent.length, 1, `${action.type} sends one request`);
      const read = sentAmount(action.type, action);
      assert.equal(String(SENT_IN_BODY[action.type](sent[0], read.decimals)), read.minor, `${action.type}: the request carries the reader's figure`);
      // The body carries the currency the figure was read in (none leaves without it).
      if (action.type !== "stripe.refund") assert.equal(String(CURRENCY_IN_BODY[action.type](sent[0])).toUpperCase(), read.currency, `${action.type}: the body carries the currency it was read in`);
      // The card headlines that figure, in that currency, as the owner reads it.
      const shown = approvalCard(action).args.find((arg) => arg.label === "Amount")?.value;
      const units = read.decimals ? `${read.minor.padStart(read.decimals + 1, "0").slice(0, -read.decimals)}.${read.minor.padStart(read.decimals + 1, "0").slice(-read.decimals)}` : read.minor;
      assert.equal(shown, amountValue("amount", units, { currency: read.currency }), `${action.type}: the card headlines what is sent`);
      assert.deepEqual(approvalCard(action).missing, [], `${action.type} can be allowed`);
      // Another amount beside it that says something else, or a figure that cannot be read: nothing leaves.
      for (const wrong of [{ ...action, input: { amount: 1 } }, { ...action, params: { payload: { total: "0.01" } } }]) {
        const refused = await run(wrong);
        assert.deepEqual([refused.requests.length, /disagree/.test(refused.error?.message)], [0, true], `${action.type}: disagreeing amounts send nothing`);
        assert.ok(approvalCard(wrong).missing.includes("amounts"), `${action.type}: and the card says so`);
      }
    }
    // An agent's withdrawal is sent the balance its reader reads (the dispatcher's own case), checked against the market.
    const dispatcher = readFileSync(new URL("../src/services/company/dispatcher.js", import.meta.url), "utf8");
    assert.match(dispatcher, /expectedUnits: sendable\(action\.type, action\)\.minor/);
    assert.deepEqual(sentAmount("smartAgent.withdrawEarnings", { amountUnits: "1500000000000000000", amount: "1.5", currency: "AGENT" }).minor, "1500000000000000000");
    // The team's own prepared actions (a reply, a slot, a visit, an announcement, a follow-up offer) move no money.
    const gmaoActions = readFileSync(new URL("../src/main/db/repos/gmaoActions.js", import.meta.url), "utf8");
    assert.match(gmaoActions, /ACTION_KINDS = Object\.freeze\(\["acknowledge", "slot", "visit", "announce"\]\)/, "a new prepared action kind says whether it moves money");
    assert.match(gmaoActions, /DRAFT_ONLY = Object\.freeze\(\["followup_offer"\]\)/);
  } finally {
    globalThis.window = saved;
  }
});

// Review 30, items 1 to 3 and 8 to 11: the card never formats a figure in a currency the body does not carry. A bill of
// 400.25 counted in yen was shown "¥400" and sent 400.25 with Allow on. Each amount is read with its own currency or
// refused; it is sent in that currency, exact past 2^53; a payment of 0 is refused; a figure the currency cannot hold is
// shown as written; and the lines of a payment that add up to it agree with it.
test("an amount is shown and sent in the currency its body carries, or nothing can be allowed and nothing leaves", async () => {
  const { executeConnectorAction, quickBooksInvoice, jsonBody } = await import("../src/services/company/connectorExecutors.js");
  const { sentAmount } = await import("../src/shared/sentAmounts.js");
  const rows = ["quickbooks", "stripe", "hubspot", "sage_accounting", "shopify", "qonto"].map((kind) => ({ id: `c-${kind}`, kind, status: "active", accountIdentifier: kind === "shopify" ? "shop.example.test" : "realm-1" }));
  const saved = globalThis.window;
  const send = async (action) => {
    const bodies = [];
    globalThis.window = { electronAPI: {
      db: { connectors: { list: async () => rows, get: async (_c, id) => rows.find((r) => r.id === id) || null, getByKind: async (_c, kind) => rows.find((r) => r.kind === kind) || null, update: async () => null } },
      companyConnector: { request: async (spec) => { if (spec.method !== "GET") bodies.push(spec.body); return { data: /\/invoice\/[^/?]+\?/.test(spec.url) ? { Invoice: { CustomerRef: { value: "1" } } } : { id: "x1", refund: { id: "r1" } } }; } },
    } };
    let error = null;
    try { await executeConnectorAction("t1", action.type, { ...action }, "t1:task:step"); } catch (e) { error = e.message; }
    return { bodies, error };
  };
  const amount = (card) => card.args.find((a) => a.label === "Amount")?.value;
  const yen = [{ id: "t1", charter: { rules: { currency: "JPY" } } }];
  try {
    // The reviewer's case: no currency on the action, a ledger in yen. The card does not borrow it; nothing is sent.
    const bill = { type: "qbo.payBill", companyId: "t1", payload: { VendorRef: { value: "7" }, TotalAmt: 400.25 } };
    assert.deepEqual([amount(approvalCard(bill, { teams: yen })), approvalCard(bill, { teams: yen }).missing], ["400.25", ["currency"]]);
    assert.match((await send(bill)).error, /NOT_SENT: the amount has no currency/);
    // Named in yen, 400.25 is no figure yen can hold: shown as written, never "¥400", and refused.
    const inYen = { ...bill, currency: "JPY" };
    assert.deepEqual([amount(approvalCard(inYen)), approvalCard(inYen).missing], ["400.25 · unreadable amount", ["amountUnreadable"]]);
    assert.deepEqual((await send(inYen)).bodies, []);
    // The same for a payment recorded, an invoice and a deal: every money action names its currency.
    for (const action of [{ type: "qbo.recordPayment", invoiceId: "42", amount: "75.10" }, { type: "qbo.createInvoice", customerId: "1", lines: [{ amount: "10" }] }, { type: "hubspot.createDeal", name: "Contrat", amount: "2500" }]) {
      assert.deepEqual(approvalCard(action, { teams: yen }).missing, ["currency"], action.type);
      assert.deepEqual((await send(action)).bodies, [], action.type);
    }
    // Two currencies where the executor reads one, or a line in another currency than its invoice, disagree.
    for (const action of [{ ...bill, currency: "JPY", payload: { ...bill.payload, CurrencyRef: { value: "EUR" } } },
      { type: "qonto.createInvoice", payload: { currency: "EUR", items: [{ title: "Visite", quantity: "1", unit_price: { value: "5", currency: "USD" }, vat_rate: "0" }] } }]) {
      assert.deepEqual(approvalCard(action).missing, ["currencies"], action.type);
      assert.match((await send(action)).error, /two currencies disagree/, action.type);
    }
    // The currency read is the one sent: QuickBooks' CurrencyRef, HubSpot's deal_currency_code, Sage's currency_id.
    assert.equal(JSON.parse((await send({ ...bill, currency: "JPY", payload: { ...bill.payload, TotalAmt: 400 } })).bodies[0]).CurrencyRef.value, "JPY");
    assert.equal(JSON.parse((await send({ type: "hubspot.createDeal", name: "Contrat", amount: "2500", currency: "eur" })).bodies[0]).properties.deal_currency_code, "EUR");
    assert.equal(JSON.parse((await send({ type: "sage.recordPayment", currency: "GBP", payload: { contact_payment: { total_amount: "12.00" } } })).bodies[0]).contact_payment.currency_id, "GBP");
    // Item 2: the executor builds each line with the reader's line function and the currency's decimals: 3 in dinars.
    const dinars = { type: "qbo.createInvoice", customerId: "1", currency: "KWD", lines: [{ quantity: 2, unitPrice: "12.345" }, { amount: "0.005" }] };
    assert.equal(jsonBody(quickBooksInvoice(dinars)).match(/"Amount":([\d.]+)/g).join(" "), '"Amount":24.690 "Amount":0.005');
    assert.equal(sentAmount(dinars.type, dinars).minor, "24695");
    // Item 8: minor units past 2^53 reach Stripe digit for digit.
    assert.match((await send({ type: "stripe.chargeOnFile", customerId: "cus_1", amount: "90071992547409.93", currency: "EUR" })).bodies[0], /^amount=9007199254740993&/);
    // Item 9: a charge, a refund or a payment of 0 is refused, and its card says so.
    for (const action of [{ type: "stripe.refund", chargeId: "ch_1", amount: "0", currency: "EUR" }, { type: "stripe.chargeOnFile", customerId: "cus_1", amount: 0, currency: "EUR" },
      { type: "qbo.payBill", currency: "EUR", payload: { TotalAmt: "0.00" } }, { type: "shopify.refundOrder", orderId: "1", transactionId: "t1", amount: "0", currency: "EUR" },
      { type: "sage.recordPayment", currency: "EUR", payload: { total_amount: 0 } }, { type: "smartAgent.withdrawEarnings", jobId: "1", amountUnits: "0", amount: "0", currency: "AGENT" }]) {
      assert.ok(approvalCard(action).missing.includes("amountZero"), action.type);
      if (action.type !== "smartAgent.withdrawEarnings") assert.match((await send(action)).error, /an amount of 0 is not sent/, action.type);
    }
    // Item 10: a figure with more decimals than its currency counts is shown as written, never rounded.
    assert.equal(amount(approvalCard({ type: "qbo.payBill", currency: "EUR", payload: { TotalAmt: "10.505" } }, { locale: "en" })), "10.505 · unreadable amount");
    // Item 11: the lines of a payment, or a Sage payment's allocations, that add up to it agree with it; others do not.
    const lines = (a, b) => ({ type: "qbo.recordPayment", currency: "EUR", payload: { CustomerRef: { value: "1" }, TotalAmt: "80", Line: [{ Amount: a }, { Amount: b }] } });
    assert.deepEqual([approvalCard(lines(50, "30.00")).missing, approvalCard(lines(50, 20)).missing], [[], ["amounts"]]);
    const allocated = (a, b) => ({ type: "sage.recordPayment", currency: "EUR", payload: { contact_payment: { total_amount: "80.00", allocated_artefacts: [{ artefact_id: "a", amount: a }, { artefact_id: "b", amount: b }] } } });
    assert.deepEqual([approvalCard(allocated("50", "30")).missing, approvalCard(allocated("50", "20")).missing], [[], ["amounts"]]);
    // Item 4: documents are totalled as their provider totals them, and one the reader cannot total cannot be allowed.
    const qbo = (Line, extra = {}) => ({ type: "qbo.createInvoice", currency: "EUR", payload: { CustomerRef: { value: "1" }, Line, ...extra } });
    assert.equal(sentAmount("qbo.createInvoice", qbo([{ DetailType: "SalesItemLineDetail", Amount: 100 }, { DetailType: "DiscountLineDetail", Amount: 15 }, { DetailType: "SubTotalLineDetail", Amount: 100 }])).minor, "8500");
    // A sale QuickBooks would tax on its own says which figure is needed (review 34), where it said "unreadable".
    assert.deepEqual(approvalCard(qbo([{ DetailType: "SalesItemLineDetail", Amount: 100, SalesItemLineDetail: { TaxCodeRef: { value: "TAX" } } }])).missing, ["taxAmount"]);
    for (const action of [qbo([{ DetailType: "ShippingLineDetail", Amount: 5 }]),
      qbo([{ DetailType: "SalesItemLineDetail", Amount: 100 }, { DetailType: "DiscountLineDetail", Amount: 15, DiscountLineDetail: { PercentBased: true, DiscountPercent: 10 } }]),
      { type: "sage.createInvoice", currency: "EUR", payload: { invoice_lines: [{ quantity: 1, unit_price: "10", discount_percentage: "10" }] } },
      { type: "sage.createInvoice", currency: "EUR", payload: { invoice_lines: [{ quantity: 1, unit_price: "10", unit_price_includes_tax: true }] } },
      { type: "qonto.createInvoice", payload: { currency: "EUR", items: [{ quantity: "3", unit_price: { value: "33.33", currency: "EUR" }, vat_rate: "0.2" }] } },
      { type: "qonto.createInvoice", payload: { currency: "EUR", discount: { type: "absolute", value: "5" }, items: [{ quantity: "1", unit_price: { value: "50", currency: "EUR" }, vat_rate: "0.2" }] } }]) {
      assert.deepEqual(approvalCard(action).missing, ["amountUnreadable"], JSON.stringify(action.payload).slice(0, 90));
    }
    // A Sage invoice whose stated total says another figure than its lines disagrees with them.
    assert.deepEqual(approvalCard({ type: "sage.createInvoice", currency: "EUR", payload: { sales_invoice: { total_amount: "100", invoice_lines: [{ quantity: 2, unit_price: "45.50" }] } } }).missing, ["amounts"]);
  } finally {
    globalThis.window = saved;
  }
});

// Review 28, items 4 and 5: a finding that calls for a quote, and a standing approval of a client's reports, are decided
// on their cards. The finding's says what Allow does (a draft quote nothing sends, or the finding added to the case
// the team that sells has open); the standing approval's says its scope in words, and that it can be stopped.
test("a finding to quote and a standing approval of reports say what allowing them does, and what they cover", async () => {
  const finding = { label: "OI-2026-0042 · Fuite groupe froid", findings: [{ label: "Groupe froid GF-1" }, { label: "Détendeur D-1" }] };
  const quote = quoteFindingCard(finding, { locale: "fr" });
  assert.match(quote.effect, /^Prépare un brouillon de devis sur OI-2026-0042 · Fuite groupe froid.*Rien n’est envoyé/);
  assert.deepEqual([quote.once, quote.forTask, quote.leaves, quote.undo, quote.missing], [true, false, null, "yes", []]);
  assert.deepEqual(quote.args.map((a) => a.value), ["OI-2026-0042 · Fuite groupe froid", "Groupe froid GF-1, Détendeur D-1"]);
  assert.match(quoteFindingCard({ ...finding, sales: { state: "open", team: "Ventes Froid" } }, { locale: "fr" }).effect, /^Ajoute ce constat au dossier client que Ventes Froid a ouvert/);
  const standing = standingReportCard({ client: "ACME" }, { locale: "fr" });
  assert.match(standing.effect, /prochains rapports mensuels de ACME.*sans vous consulter/);
  assert.equal(standing.args.find((a) => a.label === "Périmètre").value, "Les rapports mensuels de ACME seulement : les rapports des autres clients, et tout le reste, vous attendent toujours.");
  // Review 30, item 6: a standing approval, not a one-time one. Its card neither says once nor what cannot be undone;
  // the line under it says where it is stopped, in the owner's language.
  assert.deepEqual([standing.leaves, standing.undo, standing.forTask, standing.once, standing.standing], [{ to: "ACME" }, null, false, false, true]);
  const vue = (await import("node:fs")).readFileSync(new URL("../src/components/company/ApprovalCard.vue", import.meta.url), "utf8");
  assert.match(vue, /card\.standing \? "companyScreen\.approvalAllowStanding" : "companyScreen\.approvalAllowOnce"/);
  assert.match(vue, /v-if="!card\.missing\?\.length && card\.standing"[^>]*>\{\{ t\("companyScreen\.approvalStandingNote"\) \}\}/);
  const { companyScreenMessages } = await import("../src/i18n/screen-company.js");
  assert.deepEqual([companyScreenMessages.fr.companyScreen.approvalAllowStanding, companyScreenMessages.fr.companyScreen.approvalStandingNote], ["Autoriser pour ce client", "Vous pouvez l’arrêter à tout moment depuis le rapport de ce client."]);
  for (const locale of LOCALES) assert.doesNotMatch(`${standingReportCard({ client: "ACME" }, { locale }).effect}`, /stop it|l’arrêter|detenerlo|停止|중지|остановить/, `${locale}: the stop line is under the card, not in the effect`);
  for (const locale of LOCALES.slice(1)) {
    assert.notEqual(quoteFindingCard(finding, { locale }).effect, quoteFindingCard(finding, { locale: "en" }).effect, locale);
    assert.notEqual(standingReportCard({ client: "ACME" }, { locale }).effect, standingReportCard({ client: "ACME" }, { locale: "en" }).effect, locale);
  }
});

// Review 30, item 14: a slot is a visit at a time, so it is still to come by the clock or it cannot be allowed, and
// days and slots are read in the zone main sends with the proposal (the contract's, else the company's, else UTC),
// never the device's: main and the card could each read a different one.
test("a slot is still to come by the clock, and a day is read in the zone main sends, never the device's", async () => {
  const { dayProblem, slotProblem, zoneOf } = await import("../src/shared/proposalDay.js");
  const now = Date.UTC(2026, 11, 10, 14); // 15:00 in Paris, 10:00 in Martinique
  const nineParis = Date.UTC(2026, 11, 10, 8);
  assert.equal(dayProblem(nineParis, now, "Europe/Paris"), null, "the day is today");
  assert.equal(slotProblem(nineParis, now, "Europe/Paris"), "slotPast", "but 9:00 has passed at 15:00");
  assert.equal(slotProblem(now, now, "Europe/Paris"), "slotPast", "now is not to come");
  assert.equal(slotProblem(now + 60000, now, "Europe/Paris"), null);
  const slot = (scheduledAt, timeZone) => maintenanceProposalCard({ kind: "slot", label: "OI · Panne", timeZone }, { scheduledAt, now, locale: "fr" }).missing;
  assert.deepEqual(slot(nineParis, "Europe/Paris"), ["slotPast"]);
  assert.deepEqual(slot(null, "Europe/Paris"), ["date"]);
  // A year ahead is counted in the zone sent: 23:30 in Martinique on the last allowed day is the next day in Paris.
  const lastMartinique = Date.UTC(2027, 11, 12, 3, 30);
  assert.deepEqual([slot(lastMartinique, "America/Martinique"), slot(lastMartinique, "Europe/Paris")], [[], ["far"]]);
  // A follow-up day early on 10 December in Paris is still 9 December in Martinique, so already past there.
  const early = Date.UTC(2026, 11, 10, 3);
  const followUp = (timeZone) => salesProposalCard({ kind: "plan_followup", label: "Offre", nextAt: early, timeZone }, { now }).missing;
  assert.deepEqual([followUp("Europe/Paris"), followUp("America/Martinique"), followUp(undefined)], [[], ["date"], []]);
  // The contract's zone first, then the company's; an unknown name is none; nothing named is UTC.
  assert.deepEqual([zoneOf("America/Martinique", "Europe/Paris"), zoneOf("", "Europe/Paris"), zoneOf("Nowhere/Land", ""), zoneOf()], ["America/Martinique", "Europe/Paris", "UTC", "UTC"]);
  // Run on devices at both ends of the clock, the same rule gives the same answers: the device's zone is not read.
  const { execFileSync } = await import("node:child_process");
  const code = `import { dayProblem, slotProblem, calendarDay } from ${JSON.stringify(new URL("../src/shared/proposalDay.js", import.meta.url).href)};
    const now = ${now}; console.log(JSON.stringify([calendarDay(now - 13 * 3600000), dayProblem(now - 13 * 3600000, now), dayProblem(now + 10 * 3600000, now), slotProblem(now + 1, now), slotProblem(${early}, now, "America/Martinique")]));`;
  const answers = ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Europe/Paris"].map((TZ) => execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ }, encoding: "utf8" }).trim());
  assert.equal(new Set(answers).size, 1, answers.join(" | "));
  // The card's line says the slot has passed and asks for one to come: nothing of "today or later".
  const { companyScreenMessages } = await import("../src/i18n/screen-company.js");
  assert.equal(companyScreenMessages.fr.companyScreen.approvalSlotPast, "Ce créneau est passé : choisissez un créneau à venir.");
  const { operationError } = await import("../src/i18n/operations.js");
  assert.equal(operationError("Choose a slot in the future.", "fr"), "Choisissez un créneau à venir.");
  const { readFileSync } = await import("node:fs");
  for (const file of ["gmaoActions.js", "gmaoNotices.js"]) assert.doesNotMatch(readFileSync(new URL(`../src/main/db/repos/${file}`, import.meta.url), "utf8"), /today or later/, file);
});

// Review 32, MEDIUM-LOW 3: the brief sends the calendar date the owner picked, "YYYY-MM-DD", never an instant taken on
// the device. Main keeps it as noon of that date in the company's zone; the card says it as that date and judges it in
// the zone main sent, so an owner whose device sits elsewhere than the company sees and sets the day they meant.
test("a follow-up date is the calendar date the owner picked, kept and said in the company's zone whatever the device's", async () => {
  const { dayProblem, noonOf, dateIn, dateDay, calendarDay } = await import("../src/shared/proposalDay.js");
  const now = Date.UTC(2026, 11, 10, 14); // 15:00 in Paris, 10:00 in Martinique, 04:00 on 11 December in Kiritimati
  for (const zone of ["Europe/Paris", "America/Martinique", "Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]) {
    const kept = noonOf("2026-12-24", zone);
    assert.equal(dateIn(kept, zone), "2026-12-24", zone);
    assert.equal(calendarDay(kept, zone), dateDay("2026-12-24"), zone);
  }
  // The days the clocks change keep their date too.
  for (const date of ["2026-03-29", "2026-10-25"]) assert.equal(dateIn(noonOf(date, "Europe/Paris"), "Europe/Paris"), date);
  // A date that is no date is refused, never read as another.
  for (const date of ["2026-02-30", "2026-13-01", "10/12/2026", ""]) assert.equal(dayProblem(date, now, "Europe/Paris"), "date", date);
  assert.ok(Number.isNaN(noonOf("2026-02-30", "UTC")));
  // Today is today in the company's zone: 10 December is still to come in Martinique, and past in Kiritimati.
  assert.deepEqual(["America/Martinique", "Pacific/Kiritimati"].map((zone) => dayProblem("2026-12-10", now, zone)), [null, "date"]);
  assert.equal(dayProblem("2027-12-12", now, "America/Martinique"), "far");
  // The card judges the date the field holds, in the zone main sent with the proposal, and says that date.
  const proposed = { kind: "plan_followup", label: "Offre", nextAt: noonOf("2026-12-20", "UTC") };
  const card = (nextAt, timeZone) => salesProposalCard({ ...proposed, timeZone }, { now, nextAt, locale: "en" });
  assert.deepEqual([card("2026-12-10", "America/Martinique").missing, card("2026-12-10", "Pacific/Kiritimati").missing, card(null, "UTC").missing], [[], ["date"], ["date"]]);
  // On devices at both ends of the clock, a picked date and a kept day read the same: the device's zone is not read.
  const { execFileSync } = await import("node:child_process");
  const code = `import { salesProposalCard } from ${JSON.stringify(new URL("../src/services/company/approvalCard.js", import.meta.url).href)};
    import { noonOf, dateIn } from ${JSON.stringify(new URL("../src/shared/proposalDay.js", import.meta.url).href)};
    const kept = noonOf("2026-12-24", "Pacific/Kiritimati"), r = { kind: "plan_followup", label: "Offre", nextAt: kept, timeZone: "Pacific/Kiritimati" };
    console.log(JSON.stringify([salesProposalCard(r, { now: ${now}, locale: "en" }).effect, salesProposalCard(r, { now: ${now}, nextAt: "2026-12-28", locale: "en" }).effect, dateIn(kept, "Pacific/Kiritimati")]));`;
  const answers = ["Pacific/Kiritimati", "Pacific/Pago_Pago"].map((TZ) => execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ }, encoding: "utf8" }).trim());
  assert.equal(answers[0], answers[1], answers.join(" | "));
  const [keptSaid, pickedSaid, field] = JSON.parse(answers[0]);
  assert.match(keptSaid, /December 24, 2026/);
  assert.match(pickedSaid, /December 28, 2026/);
  assert.equal(field, "2026-12-24");
});

// Review 32: an action's type comes from a model or a connector, so it can be any text. One named like a built-in of
// every object ("constructor", "__proto__", "toString") is an action nothing carries out: before, each table looked
// up by type answered with the built-in, the card threw and the owner saw no card at all.
test("an action named like a built-in is one nothing carries out: its card shows, and nothing covers it for a task", async () => {
  const { factsOf } = await import("../src/shared/actionFacts.js");
  const { taskGrantClass, grantClassPlace } = await import("../src/shared/taskGrants.js");
  const { amountArgument } = await import("../src/shared/actionAmounts.js");
  const { actionDisplayName } = await import("../src/services/company/actionLabels.js");
  const { executeOperationalAction } = await import("../src/services/company/operationalActions.js");
  const { intakeLabel } = await import("../src/shared/companyIntake.js");
  const { approvalSentence } = await import("../src/services/company/approvalPresentation.js");
  const unknown = approvalCard({ type: "no.suchAction", amount: "10", currency: "EUR" }, { locale: "en" }).effect;
  for (const type of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "__defineGetter__"]) {
    const action = { type, amount: "10", currency: "EUR", to: "client@example.invalid", input: { kind: "visit" } };
    for (const locale of ["en", "fr"]) {
      const card = approvalCard(action, { locale });
      assert.equal(card.effect, approvalCard({ ...action, type: "no.suchAction" }, { locale }).effect, `${type} ${locale}: said as an action nothing carries out`);
      assert.deepEqual([card.forTask, card.once], [false, true], type);
      assert.doesNotMatch(`${card.title} ${approvalSentence({ action }, locale)}`, /native code|\[object/, type);
    }
    assert.equal(approvalCard(action, { locale: "en" }).effect, unknown);
    assert.equal(actionReach(action), actionReach({ ...action, type: "no.suchAction" }), `${type}: acts where an unknown action acts`);
    assert.equal(factsOf(type).unknown, true, type);
    assert.deepEqual([taskGrantClass(action), grantClassPlace(type), allowsForTask(action), amountArgument(type, { amount: 1 })], [null, null, false, null], type);
    assert.doesNotMatch(actionDisplayName(action), /native code|\[object/, type);
    assert.equal(intakeLabel(type), type);
    await assert.rejects(executeOperationalAction("team", type, {}), /Unknown operational action/, type);
  }
});

// Review 32, MEDIUM-LOW 3: the zone days are read in is the team's own, written in its charter when it is formed or
// first opened and shown in its settings. Before, a team that named none was read in UTC without a word, while the
// settings field showed the device's zone as if it were kept.
test("a team keeps its time zone in its charter from the day it is formed or first opened, never a silent UTC", async () => {
  const { withZone, zoneToKeep } = await import("../src/services/company/teamZone.js");
  assert.equal(withZone({ name: "A" }, "America/Martinique").experience.timezone, "America/Martinique", "formed: this device's");
  assert.equal(withZone({ experience: { timezone: "Asia/Tokyo", tone: "direct" } }, "Europe/Paris").experience.timezone, "Asia/Tokyo", "the zone it names");
  assert.equal(withZone({ experience: { tone: "direct" } }, "Europe/Paris").experience.tone, "direct", "the rest of its experience stays");
  assert.equal(withZone({}, "").experience.timezone, "UTC", "a device naming none: UTC, written where the owner sees it");
  // Opening: a team that keeps a real zone, and a demo, are left as they are; any other is given the device's, said in its trail.
  assert.equal(zoneToKeep({ id: "a", experience: { timezone: "Asia/Tokyo" } }, "Europe/Paris"), null);
  assert.equal(zoneToKeep({ id: "d", demoRun: true, experience: {} }, "Europe/Paris"), null);
  const opened = zoneToKeep({ id: "b", experience: { tone: "direct" } }, "Europe/Paris");
  assert.deepEqual([opened.charter.experience, opened.note], [{ tone: "direct", timezone: "Europe/Paris" }, "the team now keeps the time zone Europe/Paris, this device's"]);
  assert.match(zoneToKeep({ id: "c", experience: { timezone: "Paris" } }, "Europe/Paris").note, /^"Paris" names no time zone: the team now keeps Europe\/Paris/);
  // Where it applies: a team is formed with it, opened through it, and its settings refuse a name that is none.
  const { readFileSync } = await import("node:fs");
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("src/services/company.service.js"), /withZone\(operationalCharter\(makeCharter/);
  assert.match(read("src/stores/companyStore.js"), /await svc\.keepZone\(id\)/);
  const dashboard = read("src/components/company/CompanyDashboard.vue");
  assert.match(dashboard, /const zone = validZone\(charterDraft\.timezone\);\s*if \(!zone\) throw/);
  assert.match(dashboard, /timezone: zone,/);
  // The brief sends the date picked and shows a kept day in the company's zone: no instant taken on the device.
  const brief = read("src/components/company/CompanyBrief.vue");
  assert.doesNotMatch(brief, /T12:00:00`\)\.getTime\(\)/);
  assert.match(brief, /dateIn\(r\.nextAt, r\.timeZone\)/);
  const { companyScreenMessages } = await import("../src/i18n/screen-company.js");
  assert.equal(companyScreenMessages.fr.companyScreen.zoneUnknown, "\u00ab\u202f{zone}\u202f\u00bb n\u2019est pas un fuseau horaire. Saisissez un nom comme Europe/Paris ou America/Martinique.");
});
