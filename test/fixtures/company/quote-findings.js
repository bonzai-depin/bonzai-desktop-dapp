import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import * as quotes from "../../../src/main/db/repos/gmaoQuoteDrafts.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import { brief as teamBrief } from "../../../src/main/db/repos/teamBrief.js";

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
// A technician's report reaches the dossier only once the owner files it.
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
assert.throws(() => quotes.dismiss(id, { workOrderId: order.id }), /Name who approves/);
assert.throws(() => quotes.dismiss(id, { workOrderId: calm.id, decidedBy: "Owner" }), /not found/);
quotes.dismiss(id, { workOrderId: order.id, decidedBy: "Owner", now });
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
// A newer finding on the same dossier asks again, as it does after a finding was set aside.
confirm(file(third, [{ ...fault, nextAction: "Fuite aggravée : remplacement sous huit jours" }], "2026-11-25"));
assert.equal(quotes.waiting(id).length, 1);
console.log("Quote findings passed");
