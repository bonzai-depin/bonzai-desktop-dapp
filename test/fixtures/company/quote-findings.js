import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import * as quotes from "../../../src/main/db/repos/gmaoQuoteDrafts.js";
import * as actions from "../../../src/main/db/repos/gmaoActions.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import { brief as teamBrief } from "../../../src/main/db/repos/teamBrief.js";
import { breaksRule } from "../../../src/shared/salesDesk.js";
import * as soldWork from "../../../src/main/db/repos/soldWork.js";
import * as blobs from "../../../src/main/db/blobs.js";

const { db } = get();
const id = "quotes", now = Date.parse("2026-11-18T09:00:00Z");
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" }), other = ops.saveClient(id, { name: "BETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const order = gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid" });
const calm = gmao.createWorkOrder(id, { siteId: north.id, title: "Contrôle annuel" });
for (const o of [order, calm]) db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(o.id);
const link = technicians.resolve(technicians.createLink(id, { technician: "A. Martin", confirmed: true, approvedBy: "Owner" }, now).token, now);
let n = 0;
// These reports carry no signature from the site: each waits for the owner, and reaches the dossier once filed.
const file = (job, equipment, day = "2026-11-18") => {
  technicians.submit(link, { entryKey: `key-${String(++n).padStart(16, "0")}`, job: job.id, kind: "field_report", report: { day, start: "09:00", end: "10:00", workPerformed: "Diagnostic sur place.", equipment } }, now + n);
  const a = db.prepare("SELECT id, revision FROM company_intake_actions WHERE company_id=? AND status='review' ORDER BY rowid DESC LIMIT 1").get(id);
  return a;
};
const confirm = (a) => assert.equal(intake.review(id, { actionId: a.id, revision: a.revision, confirmed: true }).actions.find((x) => x.id === a.id).status, "applied");
const fault = { label: "Groupe froid GF-1", outcome: "degraded", finding: "fault", measurements: [{ name: "BP", value: "2,1", unit: "bar" }], nextAction: "Remplacer le compresseur, prévoir 4 h à deux",
  // What the follow-up needs, as the technician said it on the phone: a price typed there is not kept.
  estimate: { hours: "8", parts: [{ name: "Compresseur scroll", quantity: "1", reference: "ZR-61", price: "1200", unitCostCents: 120000 }, { name: "Huile POE", quantity: "" }, { name: "" }] } };
const lines = () => brief(id, { now }).sections.decide.filter((l) => l.code === "quotes_to_prepare");

// A report that waits for the owner proposes nothing: only what is on file counts.
const waitingReport = file(order, [fault]);
assert.deepEqual(quotes.waiting(id), []);
confirm(waitingReport);
// A visit that found nothing to do asks for no quote, and neither does a fault with nothing said to follow.
confirm(file(calm, [{ label: "CTA-2", outcome: "operational", finding: "no_fault", nextAction: "Prochain contrôle dans un an" }]));
confirm(file(calm, [{ label: "CTA-3", outcome: "degraded", finding: "fault", nextAction: "" }]));

// The finding is put to the owner with its own words and where they come from, and no figure.
const [item] = quotes.waiting(id);
assert.equal(quotes.waiting(id).length, 1);
assert.equal(item.workOrderId, order.id);
assert.deepEqual(item.findings.map((f) => [f.label, f.outcome, f.finding, f.nextAction, f.on, f.by]), [["Groupe froid GF-1", "degraded", "fault", "Remplacer le compresseur, prévoir 4 h à deux", "2026-11-18", "A. Martin"]]);
assert.match(item.findings[0].measurements, /BP 2,1 bar/);
// The estimate comes with the finding, as the technician's statement: hours and quantities, a part
// with no quantity left without one, and no price even if the phone sent one.
assert.deepEqual(item.findings[0].estimate, { hours: 8, parts: [{ name: "Compresseur scroll", quantity: 1, reference: "ZR-61" }, { name: "Huile POE", quantity: null, reference: "" }] });
assert.doesNotMatch(JSON.stringify(item), /cents|price|total|€/i);
assert.equal(lines()[0].count, 1);
assert.equal(lines()[0].refs[0].type, "quote_needed");
// It belongs to its client's brief and to no other's.
assert.equal(quotes.waiting(id, { clientId: acme.id }).length, 1);
assert.equal(quotes.waiting(id, { clientId: other.id }).length, 0);
// Looking at it creates nothing: no quote, no message, no change to the dossier.
assert.equal(db.prepare("SELECT count(*) n FROM gmao_quotes WHERE company_id=?").get(id).n, 0);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, 0);
assert.equal(db.prepare("SELECT quote_status FROM gmao_work_orders WHERE id=?").get(order.id).quote_status, "not_required");

// Setting it aside is a named decision; a newer finding on the same dossier asks again.
assert.throws(() => quotes.dismiss(id, { workOrderId: order.id, reason: "Déjà chiffré" }), /Name who approves/);
assert.throws(() => quotes.dismiss(id, { workOrderId: calm.id, decidedBy: "Owner", reason: "Déjà chiffré" }), /not found/);
// Review 28, item 4: setting it aside is decided on its approval card, with a reason the brief's history shows.
assert.throws(() => quotes.dismiss(id, { workOrderId: order.id, decidedBy: "Owner", reason: "  " }), /Give the reason/);
assert.equal(quotes.waiting(id).length, 1, "a refusal without its reason leaves the finding waiting");
quotes.dismiss(id, { workOrderId: order.id, decidedBy: "Owner", reason: "Le client remplace le groupe lui-même.", now });
assert.deepEqual(actions.declined(id).map((d) => [d.kind, d.workOrderId, d.declined.reason, d.declined.by]), [["quote", order.id, "Le client remplace le groupe lui-même.", "Owner"]]);
assert.deepEqual([quotes.waiting(id), lines()], [[], []]);
confirm(file(order, [{ ...fault, outcome: "out_of_service", nextAction: "Compresseur bloqué : remplacement urgent" }], "2026-11-20"));
assert.equal(quotes.waiting(id)[0].findings[0].nextAction, "Compresseur bloqué : remplacement urgent");
assert.equal(quotes.waiting(id)[0].findings.length, 2);

// Once the owner has started the quote, the finding has its answer.
gmao.createQuote(id, order.id, { partsCents: 120000, laborCents: 40000, travelCents: 5000, accessCents: 0 });
assert.deepEqual([quotes.waiting(id), lines()], [[], []]);
assert.equal(db.prepare("SELECT status FROM gmao_quotes WHERE work_order_id=?").get(order.id).status, "draft");

// ── Selling is the sales team's work: a finding goes there as a case, on the owner's click ──
// An owner who also runs a sales team does not have to retype what the technician found. The
// finding opens a case there with its own words; the dossier stays in maintenance, no amount is
// invented, and the finding is not put to the owner twice.
companies.save({ ...makeCharter({ name: "Ventes Froid", mission: "Sell" }), id: "ventes", name: "Ventes Froid", status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile: "revenue", channels: [{ key: "pipeline", view: "sales" }] } });
companies.save({ ...makeCharter({ name: "Support", mission: "Help" }), id: "helpdesk", name: "Support", status: "active", roles: { CEO: { companion: "a" } } });
assert.deepEqual(quotes.salesTeams(id), [{ id: "ventes", name: "Ventes Froid" }], "only a team that keeps customer cases can take a finding");
const third = gmao.createWorkOrder(id, { siteId: north.id, title: "Bruit anormal en toiture" });
db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(third.id);
confirm(file(third, [fault], "2026-11-21"));
const ask = { workOrderId: third.id, targetTeamId: "ventes", decidedBy: "Owner", confirmed: true, now };
assert.throws(() => quotes.proposeToSales(id, { ...ask, decidedBy: "" }), /Name who approves/);
assert.throws(() => quotes.proposeToSales(id, { ...ask, confirmed: undefined }), /Confirm/);
assert.throws(() => quotes.proposeToSales(id, { ...ask, targetTeamId: "helpdesk" }), /no customer cases/);
assert.throws(() => quotes.proposeToSales(id, { ...ask, targetTeamId: id }), /no customer cases/, "never to itself");
assert.equal(sales.snapshot("ventes").records.length, 0, "a refusal writes nothing");
const handed = quotes.proposeToSales(id, ask);
assert.deepEqual([handed.teamId, handed.team], ["ventes", "Ventes Froid"]);
const [opened] = sales.snapshot("ventes").records;
assert.deepEqual([opened.id, opened.type, opened.stage, opened.customer, opened.amountCents], [handed.caseId, "opportunity", "enquiry", "ACME", null], "an enquiry for the client, with no amount: none is on record");
// The technician's words, the site and what the follow-up needs reach the salesperson; nothing is reworded.
assert.match(opened.scope, /SITE NORD/);
assert.match(opened.scope, /Groupe froid GF-1 : Remplacer le compresseur, prévoir 4 h à deux/);
assert.match(opened.scope, /8 h/);
assert.match(opened.scope, /Compresseur scroll/);
assert.doesNotMatch(opened.scope, /1200|120000/, "a price typed on the phone is still not kept");
assert.deepEqual([opened.origin.kind, opened.origin.team, opened.origin.teamId], ["finding", "Atelier Froid", id]);
// The sales team's brief shows the case as arrived, with where it came from.
const arrived = teamBrief("ventes", { now: Date.now() }).sections.arrived.find((l) => l.code === "cases_opened");
assert.equal(arrived.refs[0].from.team, "Atelier Froid");
// The dossier stays in maintenance, untouched, and the finding is not proposed again.
assert.equal(db.prepare("SELECT quote_status FROM gmao_work_orders WHERE id=?").get(third.id).quote_status, "not_required");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_quotes WHERE work_order_id=?").get(third.id).n, 0);
assert.deepEqual([quotes.waiting(id), lines()], [[], []]);
assert.throws(() => quotes.proposeToSales(id, ask), /not found/);
assert.equal(sales.snapshot("ventes").records.length, 1);
// Both teams keep the trace, with the owner's name.
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.quoteFromFinding' AND status='handed'").get(id).n, 1);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id='ventes' AND action='sales.caseFromFinding'").get().n, 1);

// ── One dossier, one sales case ──
// A salesperson who finds two cases for one fault prices it twice, and a customer who never asked
// anything must not be told "we received your request". What follows is read back from the case.
const stage = (teamId, caseId, more) => { const r = sales.snapshot(teamId).records.find((x) => x.id === caseId); return sales.saveRecord(teamId, { ...r, ...more }); };
// The customer asked nothing: an instruction to answer requests within a day leaves this case alone.
const answer = { rule: "answer_within", params: { days: 1 } };
assert.equal(breaksRule(answer, opened, Date.now() + 3 * 86400000), false, "a finding is not a customer's request");
assert.equal(breaksRule(answer, { ...opened, origin: { kind: "sentence", text: "x" } }, Date.now() + 3 * 86400000), true);
// Only a running team whose workspace has the sales view is offered: not a paused or archived one, nor a team that once recorded a complaint.
for (const [key, status] of [["ventes-pause", "paused"], ["ventes-archive", "archived"]])
  companies.save({ ...makeCharter({ name: key, mission: "Sell" }), id: key, name: key, status, roles: { CEO: { companion: "a" } }, workspace: { profile: "revenue", channels: [{ key: "pipeline", view: "sales" }] } });
sales.saveRecord("helpdesk", { type: "complaint", stage: "enquiry", title: "Bruit", customer: "ACME", scope: "Le client se plaint du bruit." });
assert.deepEqual(quotes.salesTeams(id), [{ id: "ventes", name: "Ventes Froid" }]);
assert.throws(() => quotes.proposeToSales(id, { ...ask, targetTeamId: "ventes-pause" }), /not found/);
// While the case is followed, the price is set there and nowhere else.
assert.throws(() => gmao.createQuote(id, third.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 }), /Ventes Froid/);
// The maintenance team reads the case back: not priced yet.
const atSales = () => brief(id, { now: Date.now() }).sections.watch.find((l) => l.code === "findings_at_sales")?.refs.map((r) => [r.workOrderId, r.team, r.stage, r.amountCents]);
assert.deepEqual(atSales(), [[third.id, "Ventes Froid", "enquiry", null]]);
// Missing 3. The dossier's own view is told the same, with the rest of its records: who sets its price, and that nothing is agreed yet.
const held = () => { const s = gmao.snapshot(id).soldWork; return [s.pricing.map((p) => [p.workOrderId, p.team, p.stage, p.amountCents]), s.agreed.map((a) => [a.workOrderId, a.team, a.amountCents, a.amountBasis, a.evidenceReference, a.fromFinding])]; };
assert.deepEqual(held(), [[[third.id, "Ventes Froid", "enquiry", null]], []]);
assert.equal(soldWork.invoiceBase(id, third.id), null, "an enquiry is no price");
// A report for an earlier visit, filed after the proposal, is newer on file: it is offered, to add to the same case.
confirm(file(third, [{ ...fault, label: "Vanne V3V-1", nextAction: "Vanne grippée : à remplacer avec le compresseur" }], "2026-11-19"));
const [more] = quotes.waiting(id);
assert.deepEqual([more.workOrderId, more.sales.state, more.sales.caseId, more.findings.map((f) => f.label)], [third.id, "open", handed.caseId, ["Vanne V3V-1"]], "only what was filed since, for the case already open");
const added = quotes.proposeToSales(id, { ...ask, targetTeamId: undefined });
assert.deepEqual([added.caseId, added.added], [handed.caseId, true]);
assert.equal(sales.snapshot("ventes").records.length, 1, "no second case for the same dossier");
const grown = sales.snapshot("ventes").records[0];
assert.match(grown.scope, /Groupe froid GF-1 : Remplacer le compresseur/);
assert.match(grown.scope, /2026-11-19 · Vanne V3V-1 : Vanne grippée/);
assert.equal(grown.stage, "enquiry");
assert.deepEqual(quotes.waiting(id), []);
// Priced, then accepted: maintenance sees each state with the amount.
stage("ventes", handed.caseId, { stage: "proposal", amountCents: 480000 });
assert.deepEqual(atSales(), [[third.id, "Ventes Froid", "proposal", 480000]]);
const won = stage("ventes", handed.caseId, { stage: "accepted", amountCents: 480000, evidenceReference: "Bon pour accord du 02/12" });
assert.deepEqual(atSales(), [[third.id, "Ventes Froid", "accepted", 480000]]);
// Accepted there is not yet work to carry out here: until it is taken back, the dossier has a price in view and nothing to invoice.
assert.deepEqual(held(), [[[third.id, "Ventes Froid", "accepted", 480000]], []]);
assert.equal(soldWork.invoiceBase(id, third.id), null);
// Accepted work goes back to the dossier the finding was made on: the team that made it, and its work order.
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } }, workspace: { channels: [{ key: "maintenance", view: "gmao" }] } });
companies.save({ ...makeCharter({ name: "Autre atelier", mission: "Maintain" }), id: "autre", name: "Autre atelier", status: "active", roles: { CEO: { companion: "a" } }, workspace: { channels: [{ key: "maintenance", view: "gmao" }] } });
assert.equal(teamBrief("ventes", { now: Date.now() }).sections.decide.find((l) => l.code === "accepted_to_hand_over").refs[0].backTo, id);
assert.throws(() => sales.handoff("ventes", { id: won.id, revision: won.revision, targetTeamId: "autre", targetRole: "CEO", confirmed: true }), /goes back to the team that made it/);
const shared = sales.handoff("ventes", { id: won.id, revision: won.revision, targetTeamId: id, targetRole: "CEO", confirmed: true });
const [incoming] = sales.received(id);
assert.deepEqual([incoming.workOrderId, incoming.amountCents], [third.id, 480000]);
const ordersBefore = db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n;
const taken = sales.takeOnHandoff(id, { conversationId: shared.handoff.conversationId, confirmed: true });
assert.deepEqual([taken.workOrderId, taken.sameOrder], [third.id, true], "the work order the finding was made on carries the work");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n, ordersBefore, "no second work order");
assert.deepEqual(sales.received(id), []);
assert.equal(atSales(), undefined);
assert.deepEqual(brief(id, { now: Date.now() }).sections.done.find((l) => l.code === "findings_sold").refs.map((r) => [r.workOrderId, r.amountCents]), [[third.id, 480000]]);
assert.throws(() => gmao.createQuote(id, third.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 }), /Ventes Froid/, "one fault, one price");
assert.deepEqual(quotes.waiting(id), [], "the sold work is answered");
// ── Missing 3: the price the customer agreed to is on the work order the work came back to ──
// The owner who invoices this work order must not retype a price that is on record in another team: a figure typed
// twice is how an invoice comes to differ from what the customer signed. The amount, what it is (before tax) and the
// proof the salesperson recorded are read from the case, and the invoice starts from them.
assert.deepEqual(held(), [[], [[third.id, "Ventes Froid", 480000, "ht", "Bon pour accord du 02/12", true]]]);
assert.deepEqual([soldWork.invoiceBase(id, third.id).cents, soldWork.invoiceBase(id, third.id).sales.map((x) => x.caseId)], [480000, [handed.caseId]]);
assert.equal(soldWork.invoiceBase(id, order.id), null, "a dossier nothing was sold on starts from its own quote, as before");
// An invoice comes after the client's acceptance of the work, as for any work order.
assert.throws(() => gmao.saveInvoice(id, { workOrderId: third.id }), /service fait/);
// Review 5, 3. A finding filed once the sold work came back is not that sale's: the case was handed over and takes nothing
// more. It is offered again, alone, for a new case; the sold case keeps its scope and its price.
confirm(file(third, [{ ...fault, label: "Détendeur D-1", nextAction: "Détendeur à remplacer" }], "2026-12-03"));
const [after] = quotes.waiting(id);
assert.deepEqual([after.workOrderId, after.sales.state, after.sales.caseId, after.findings.map((f) => f.label)], [third.id, "settled", handed.caseId, ["Détendeur D-1"]]);
const fresh = quotes.proposeToSales(id, ask);
assert.deepEqual([fresh.added, fresh.caseId !== handed.caseId, sales.snapshot("ventes").records.length], [undefined, true, 2], "a new case, never added to the one handed over");
assert.doesNotMatch(sales.snapshot("ventes").records.find((r) => r.id === handed.caseId).scope, /Détendeur/);
assert.match(sales.snapshot("ventes").records.find((r) => r.id === fresh.caseId).scope, /Détendeur D-1 : Détendeur à remplacer/);
assert.doesNotMatch(sales.snapshot("ventes").records.find((r) => r.id === fresh.caseId).scope, /Vanne V3V-1/, "only what the sold case did not hold");
assert.deepEqual(quotes.waiting(id), []);
assert.throws(() => gmao.createQuote(id, third.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 }), /Ventes Froid/, "the new case prices it");

// A case lost puts the finding back in front of the owner, who may propose it again or set it aside.
const fourth = gmao.createWorkOrder(id, { siteId: north.id, title: "Condenseur encrassé" });
db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(fourth.id);
confirm(file(fourth, [{ ...fault, label: "Condenseur C-2", nextAction: "Nettoyage chimique à prévoir" }], "2026-11-26"));
const first = quotes.proposeToSales(id, { ...ask, workOrderId: fourth.id });
assert.equal(quotes.waiting(id).length, 0);
stage("ventes", first.caseId, { stage: "lost", evidenceReference: "Refus par courriel du 03/12" });
assert.deepEqual(quotes.waiting(id).map((x) => [x.workOrderId, x.sales.state, x.findings.length]), [[fourth.id, "lost", 1]]);
assert.equal(lines()[0].refs[0].sales.state, "lost");
const second = quotes.proposeToSales(id, { ...ask, workOrderId: fourth.id });
assert.notEqual(second.caseId, first.caseId);
assert.equal(quotes.waiting(id).length, 0);
// A case nobody can follow any more (deleted, or its team archived) does the same; setting the finding aside then holds.
db.prepare("DELETE FROM company_sales_records WHERE id=?").run(second.caseId);
assert.deepEqual(quotes.waiting(id).map((x) => x.sales.state), ["gone"]);
gmao.createQuote(id, fourth.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 });
assert.deepEqual(quotes.waiting(id), []);
// A case closed there answers what it saw, and a finding filed since is priced here, by a maintenance quote.
const fifth = gmao.createWorkOrder(id, { siteId: north.id, title: "Pompe de relevage" });
db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(fifth.id);
confirm(file(fifth, [{ ...fault, label: "Pompe P-1", nextAction: "Garniture à changer" }], "2026-12-01"));
const closing = quotes.proposeToSales(id, { ...ask, workOrderId: fifth.id });
stage("ventes", closing.caseId, { stage: "closed", evidenceReference: "Le client fait faire les travaux par son prestataire" });
assert.deepEqual(quotes.waiting(id), []);
assert.throws(() => gmao.createQuote(id, fifth.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 }), /Ventes Froid/, "nothing new: the closed case answered it");
confirm(file(fifth, [{ ...fault, label: "Clapet C-4", nextAction: "Clapet anti-retour à remplacer" }], "2026-12-04"));
assert.deepEqual(quotes.waiting(id).map((x) => [x.workOrderId, x.sales.state, x.findings.map((f) => f.label)]), [[fifth.id, "settled", ["Clapet C-4"]]]);
assert.throws(() => sales.addFinding("ventes", closing.caseId, "Clapet"), /no longer followed/);
gmao.createQuote(id, fifth.id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 });
assert.deepEqual(quotes.waiting(id), []);
// ── The sold work, carried out: closing it leads to its invoice, which starts from the agreed price ──
// The work is carried out and accepted on site. A work order with no purchase order of its own is covered by its
// contract and closes as not billable; this one was sold, so closing it leads to its invoice instead of ending there.
const carryOut = (o) => {
  for (const status of ["triaged", "assigned", "acknowledged", "on_site"]) gmao.transitionWorkOrder(id, o.id, status, { assigneeHuman: "A. Martin" });
  const photo = blobs.write(Buffer.from("photo fixture"), "png", { source: "gmao", sourceId: id });
  const shown = gmao.addDocument(id, { workOrderId: o.id, category: "field_photo", mimeType: "image/png", blobId: photo.id, blobExt: "png", originalName: "photo.png" });
  gmao.recordAttachmentSheet(id, o.id, { technicianName: "A. Martin", workPerformed: "Travaux réalisés et contrôlés", photoRefs: [shown.id], resolved: true });
  return gmao.transitionWorkOrder(id, o.id, "completed", { serviceAcceptance: true, customerSignatory: "M. Durand, ACME" });
};
assert.deepEqual([carryOut(calm).billingStatus, carryOut(third).billingStatus], ["not_billable", "ready_to_invoice"]);
// The rate of its tax is on no record: no quote was made here for sold work, and this site has no contract. Saved at
// 0 % for want of a rate, the invoice would be wrong and look right. Main asks for the rate and writes nothing.
const invoicesOf = (o) => db.prepare("SELECT COUNT(*) AS n FROM gmao_invoices WHERE work_order_id=?").get(o).n;
assert.throws(() => gmao.saveInvoice(id, { workOrderId: third.id }), /Saisissez le taux de TVA/);
assert.deepEqual([invoicesOf(third.id), gmao.getWorkOrder(id, third.id).billingStatus], [0, "ready_to_invoice"]);
// A contract on the site gives the rate, as it does for a quote made here: the invoice of sold work takes it.
const contract = ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", vatRate: 8.5 });
db.prepare("UPDATE gmao_sites SET service_contract_id=? WHERE id=?").run(contract.id, north.id);
// The invoice then starts from the agreed price, and the work order moves on from "to invoice".
const bill = gmao.saveInvoice(id, { workOrderId: third.id });
assert.equal(gmao.getWorkOrder(id, third.id).billingStatus, "invoice_draft");
assert.deepEqual([bill.subtotalCents, bill.quoteId, bill.status], [480000, null, "draft"]);
assert.deepEqual([bill.vatRate, bill.vatCents, bill.totalCents], [8.5, 40800, 520800]);
db.prepare("UPDATE gmao_sites SET service_contract_id=NULL WHERE id=?").run(north.id);
// The owner's own figure stays the owner's: one typed on the invoice is kept as typed.
assert.equal(gmao.saveInvoice(id, { id: bill.id, subtotalCents: 500000 }).subtotalCents, 500000);
assert.equal(gmao.saveInvoice(id, { id: bill.id, notes: "Relu" }).subtotalCents, 500000, "and a later save does not put the agreed price back");
// ── Work sold with no finding behind it is read the same way, and a price said with tax is not turned into one before tax ──
// Accepted work handed over by the sales team becomes a work order here; what the customer agreed to is read from the
// case for that order too. An amount the case says includes tax, or says nothing about, is shown as it is: the
// invoice's before-tax amount is then the owner's to enter, not a division nobody asked for.
const plain = sales.saveRecord("ventes", { type: "opportunity", stage: "enquiry", title: "Remplacement de la CTA", customer: "ACME", scope: "Remplacer la centrale de traitement d’air du hall" });
const agreedTtc = stage("ventes", plain.id, { stage: "accepted", amountCents: 120000, amountBasis: "ttc", evidenceReference: "Devis signé le 05/12" });
const sent = sales.handoff("ventes", { id: agreedTtc.id, revision: agreedTtc.revision, targetTeamId: id, targetRole: "CEO", confirmed: true });
const made = sales.takeOnHandoff(id, { conversationId: sent.handoff.conversationId, siteId: north.id, confirmed: true });
assert.equal(made.sameOrder, undefined, "a new work order: no finding was made on one");
assert.deepEqual(held()[1].filter((a) => a[0] === made.workOrderId), [[made.workOrderId, "Ventes Froid", 120000, "ttc", "Devis signé le 05/12", false]]);
assert.deepEqual([soldWork.invoiceBase(id, made.workOrderId).cents, soldWork.invoiceBase(id, made.workOrderId).sales.length], [null, 1]);
db.prepare("UPDATE gmao_work_orders SET service_acceptance=1, service_acceptance_received_at=? WHERE id=?").run(Date.now(), made.workOrderId);
// With no contract on the site again, the rate is the owner's to enter here too; the one typed is the one kept.
assert.throws(() => gmao.saveInvoice(id, { workOrderId: made.workOrderId }), /Saisissez le taux de TVA/);
assert.throws(() => gmao.saveInvoice(id, { workOrderId: made.workOrderId, vatRate: null }), /Saisissez le taux de TVA/);
const typed = gmao.saveInvoice(id, { workOrderId: made.workOrderId, vatRate: 20 });
assert.deepEqual([typed.subtotalCents, typed.vatRate], [0, 20], "no before-tax figure is invented from a price said with tax");
// A rate of 0 % the owner enters is a rate: reverse charge is invoiced so.
assert.equal(gmao.saveInvoice(id, { id: typed.id, vatRate: 0 }).vatRate, 0);
// Work nothing was sold on is invoiced as before: its rate is its quote's, and with no quote the one the form sends.
assert.equal(gmao.saveInvoice(id, { workOrderId: calm.id, subtotalCents: 10000 }).vatRate, 0);
// A record that lost its amount is no price: nothing is read from it, and no invoice starts from "not a number".
const kept = db.prepare("SELECT data FROM company_sales_records WHERE id=?").get(plain.id).data;
db.prepare("UPDATE company_sales_records SET data=json_remove(data,'$.amountCents') WHERE id=?").run(plain.id);
assert.deepEqual([held()[1].filter((a) => a[0] === made.workOrderId), soldWork.invoiceBase(id, made.workOrderId)], [[], null]);
db.prepare("UPDATE company_sales_records SET data=? WHERE id=?").run(kept, plain.id);
assert.equal(held()[1].filter((a) => a[0] === made.workOrderId).length, 1);
// A work order cancelled since carries nothing to invoice, and a case deleted leaves no record to cite.
db.prepare("UPDATE gmao_work_orders SET status='cancelled' WHERE id=?").run(made.workOrderId);
assert.deepEqual(held()[1].filter((a) => a[0] === made.workOrderId), []);
db.prepare("DELETE FROM company_sales_records WHERE id=?").run(handed.caseId);
assert.equal(soldWork.invoiceBase(id, third.id), null);
// The dossiers priced now, at the end of this story: the third (a new case for its later finding) and the fifth, whose
// closed case answered all it saw until a newer finding was priced here. The fourth's case is gone: it prices nothing.
assert.deepEqual(held()[0].map(([workOrderId, , stage]) => [workOrderId, stage]), [[third.id, "enquiry"]]);
console.log("Quote findings passed");
