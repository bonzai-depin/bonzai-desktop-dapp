import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as billing from "../../../src/main/db/repos/companyBilling.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import * as teams from "../../../src/main/db/repos/teamCommunication.js";
import * as dossiers from "../../../src/main/db/repos/teamDossiers.js";
import * as issues from "../../../src/main/db/repos/issues.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { requiresOwnerApproval } from "../../../src/services/company/governance.solo.js";

const { db } = get();
const team = (id, roles) =>
  companies.save({
    ...makeCharter({ name: id, mission: id }),
    id,
    name: id,
    status: "active",
    roles: Object.fromEntries(roles.map((r) => [r, { companion: `${id}-${r}`, companionName: r }])),
    // Accepted work goes only to a team whose home is the maintenance view.
    ...(id === "maintenance" ? { workspace: { profile: "hvac", channels: [{ key: "gmao", view: "gmao" }] } } : {}),
  });
team("maintenance", ["CEO", "MaintenancePlanner"]);
team("billing", ["CEO", "BillingController"]);
team("sales", ["CEO", "BusinessDevelopment"]);
team("other", ["CEO"]);

// A maintenance dossier with what a register declared about its commercial chain.
const client = ops.saveClient("maintenance", { name: "ACME", email: "contact@acme.example", address: "1 rue Exemple" });
const site = gmao.saveSite("maintenance", { name: "SITE NORD", trigram: "NRD", clientId: client.id });
const order = gmao.createWorkOrder("maintenance", {
  siteId: site.id,
  title: "Remplacement clim",
  clientOiNumber: "OI_000100004",
  locationDetail: "NRD-BAT 0320 - Local technique",
});
casework.saveRecord("maintenance", {
  kind: "register",
  workOrderId: order.id,
  data: {
    sheet: "SUIVI",
    row: 6,
    state: "FACTURER",
    stage: "to_invoice",
    quoteNumber: "D-0002-26",
    purchaseOrder: "EJ_0000000001",
    serviceAcceptance: "SF_00000001",
    amountExclTaxCents: 100000,
    taxCents: 8500,
    amountInclTaxCents: 108500,
    visitedOn: ["2026-09-30"],
    work: "Remplacement 12000 BTU",
  },
});
const events = () =>
  db.prepare("SELECT event_type,note,evidence FROM gmao_work_order_events WHERE work_order_id=? ORDER BY happened_at,rowid").all(order.id);

// Handing a dossier over is a local message between the owner's teams; returning a result is reviewed.
assert.equal(requiresOwnerApproval({ type: "team.requestInvoice" }), false);
assert.equal(requiresOwnerApproval({ type: "team.acceptDossier" }), false);
assert.equal(requiresOwnerApproval({ type: "team.reportOutcome" }), true);

// ── Maintenance → billing ────────────────────────────────────────────────────
const sent = dossiers.requestDossier("maintenance", { workOrderId: order.id, purpose: "invoice", targetTeamId: "billing" }, { role: "MaintenancePlanner" });
// The request lands in the billing controller's queue, not on the CEO by default.
const queued = issues.list("billing").find((t) => t.labels.includes(sent.id));
assert.equal(queued.assigneeRole, "BillingController");
assert.match(queued.description, /team\.readDossier/);
// Asking twice does not open a second conversation.
assert.equal(dossiers.requestDossier("maintenance", { workOrderId: order.id, purpose: "invoice", targetTeamId: "billing", note: "relance" }).id, sent.id);
assert.ok(events().some((e) => e.event_type === "team_request"));
// A team cannot share a work order it does not own.
assert.throws(() => dossiers.requestDossier("sales", { workOrderId: order.id, purpose: "invoice", targetTeamId: "billing" }), /no longer available/);

// Billing reads that dossier only, with declared facts marked apart from recorded evidence.
const shared = dossiers.readDossier("billing", sent.id);
assert.equal(shared.dossier.clientOrderNumber, "OI_000100004");
assert.deepEqual(
  [shared.dossier.declared.quoteNumber, shared.dossier.declared.amountExclTaxCents, shared.dossier.recorded.purchaseOrder],
  ["D-0002-26", 100000, null],
);
assert.throws(() => dossiers.readDossier("other", sent.id), /not shared with this team/);
// Only the receiving team accepts, and only on confirmation.
assert.throws(() => dossiers.acceptDossier("maintenance", { conversationId: sent.id, confirmed: true }), /receiving team/);
assert.throws(() => dossiers.acceptDossier("billing", { conversationId: sent.id }), /Confirm/);

const accepted = dossiers.acceptDossier("billing", { conversationId: sent.id, confirmed: true }, { role: "BillingController" });
assert.equal(accepted.type, "invoice");
assert.deepEqual(dossiers.acceptDossier("billing", { conversationId: sent.id, confirmed: true }), accepted, "accepting twice creates one invoice");
let invoice = billing.snapshot("billing").invoices.find((i) => i.id === accepted.id);
// A draft only: the declared amount is carried for checking, nothing is numbered or issued.
assert.deepEqual([invoice.status, invoice.number, invoice.subtotalCents, invoice.totalCents], ["draft", null, 100000, 108500]);
assert.match(invoice.notes, /Devis déclaré : D-0002-26/);
assert.match(invoice.notes, /EJ_0000000001 \(déclaré\)/);
// The customer exists in the billing team under its own record; maintenance's is untouched.
const billed = db.prepare("SELECT * FROM gmao_clients WHERE company_id='billing'").all();
assert.deepEqual(billed.map((c) => c.name), ["ACME"]);
assert.notEqual(billed[0].id, client.id);
// The billing controller, an agent, accepted: the customer it created is an agent's record (review 34). The company
// register cites it as written by an agent, so it agrees or disagrees with a person's record and never stands for one.
assert.deepEqual([billed[0].written_by, billed[0].person_values], ["agent", null]);
const email = register.read("billing").facts.find((f) => f.kind === "customer" && f.subject === "ACME" && f.fact === "email");
assert.deepEqual(email.values.flatMap((v) => v.sources.filter((x) => x.teamId === "billing").map((x) => x.kind)), ["client_agent"]);
// The work order shows who took it, and its own evidence gates were not bypassed.
assert.ok(events().some((e) => e.event_type === "team_update" && /Dossier pris en charge/.test(e.note)));
let source = gmao.getWorkOrder("maintenance", order.id);
assert.deepEqual([source.status, source.billingStatus, source.purchaseOrder], ["reported", "not_billable", null]);

// Validating the invoice in billing returns to the dossier without anyone relaying it.
invoice = billing.saveInvoice("billing", {
  ...invoice,
  parties: { issuer: { name: "Contractor", registration: "123456789" }, recipient: { name: "ACME" } },
  issuedAt: Date.parse("2026-11-18T10:00:00Z"),
  dueAt: Date.parse("2026-12-18T10:00:00Z"),
});
assert.equal(invoice.teamRequest.conversationId, sent.id, "editing the draft keeps its origin");
invoice = billing.transitionInvoice("billing", invoice.id, { status: "validated", revision: invoice.revision, confirmed: true, recordedBy: "Owner" });
const validated = events().find((e) => /Facture validée/.test(e.note || ""));
assert.ok(validated, JSON.stringify(events()));
assert.equal(JSON.parse(validated.evidence).amountCents, 108500);
assert.match(teams.read("maintenance", sent.id).messages.at(-1).body, /Facture validée/);
const listed = dossiers.listDossiers("maintenance")[0];
assert.deepEqual([listed.direction, listed.purpose, listed.outcome.status], ["outgoing", "invoice", "invoice_validated"]);
assert.equal(dossiers.listDossiers("billing")[0].direction, "incoming");

// ── Maintenance → sales ──────────────────────────────────────────────────────
const quote = dossiers.requestDossier("maintenance", { workOrderId: order.id, purpose: "quote", targetTeamId: "sales" });
assert.equal(issues.list("sales").find((t) => t.labels.includes(quote.id)).assigneeRole, "BusinessDevelopment");
const opened = dossiers.acceptDossier("sales", { conversationId: quote.id, confirmed: true });
assert.equal(opened.type, "sales");
let record = sales.snapshot("sales").records.find((r) => r.id === opened.id);
assert.deepEqual([record.stage, record.customer, record.teamRequest.workOrderNumber], ["enquiry", "ACME", "OI_000100004"]);
// Quote progress in sales reaches the work order as it happens.
record = sales.saveRecord("sales", { ...record, stage: "proposal", amountCents: 120000 });
assert.ok(events().some((e) => /Devis préparé/.test(e.note || "") && JSON.parse(e.evidence).amountCents === 120000));
record = sales.saveRecord("sales", { ...record, stage: "accepted", amountCents: 120000, evidenceReference: "BC-2026-044" });
assert.ok(events().some((e) => /Devis accepté par le client/.test(e.note || "") && /BC-2026-044/.test(e.note)));
// The accepted quote is evidence held by sales: maintenance still records its own purchase order.
source = gmao.getWorkOrder("maintenance", order.id);
assert.deepEqual([source.quoteStatus, source.purchaseOrder], ["not_required", null]);

// The existing sales → maintenance handoff is unchanged.
const lead = sales.saveRecord("sales", { type: "opportunity", stage: "accepted", title: "Contrat annexe", customer: "ACME", scope: "Entretien annuel", amountCents: 50000, evidenceReference: "BC-1" });
const handed = sales.handoff("sales", { id: lead.id, revision: lead.revision, targetTeamId: "maintenance", targetRole: "MaintenancePlanner", confirmed: true });
const work = sales.acceptHandoff("maintenance", { conversationId: handed.handoff.conversationId, siteId: site.id, confirmed: true });
assert.ok(gmao.getWorkOrder("maintenance", work.workOrderId));

// The same acceptance on the owner's click is a person's record: nothing marks it.
const beta = ops.saveClient("maintenance", { name: "BETA", email: "contact@beta.example" });
const south = gmao.saveSite("maintenance", { name: "SITE SUD", trigram: "SUD", clientId: beta.id });
const repair = gmao.createWorkOrder("maintenance", { siteId: south.id, title: "Dépannage groupe froid", clientOiNumber: "OI_000100005" });
const second = dossiers.requestDossier("maintenance", { workOrderId: repair.id, purpose: "invoice", targetTeamId: "billing" }, { role: "MaintenancePlanner" });
// This dossier declares no tax. Accepted with no rate, its draft would have billed at 0 % and nobody was told: it is
// refused with the reason, and nothing is made of it, neither invoice nor customer. A rate that is given is used,
// and an explicit 0 is a rate.
const drafts = () => billing.snapshot("billing").invoices.length, before = drafts();
assert.throws(() => dossiers.acceptDossier("billing", { conversationId: second.id, confirmed: true, amountExclTaxCents: 50000 }, { role: "BillingController" }), /Chaque ligne doit indiquer son taux de TVA\./);
assert.deepEqual([drafts(), db.prepare("SELECT COUNT(*) AS n FROM gmao_clients WHERE company_id='billing' AND name='BETA'").get().n], [before, 0]);
const rated = dossiers.acceptDossier("billing", { conversationId: second.id, confirmed: true, amountExclTaxCents: 50000, vatRate: 8.5 }, { role: "owner" });
assert.deepEqual([drafts(), ((i) => [i.subtotalCents, i.vatCents, i.totalCents])(billing.snapshot("billing").invoices.find((i) => i.id === rated.id))], [before + 1, [50000, 4250, 54250]]);
const exempt = gmao.createWorkOrder("maintenance", { siteId: south.id, title: "Visite hors taxe", clientOiNumber: "OI_000100006" });
const third = dossiers.requestDossier("maintenance", { workOrderId: exempt.id, purpose: "invoice", targetTeamId: "billing" }, { role: "MaintenancePlanner" });
const zero = dossiers.acceptDossier("billing", { conversationId: third.id, confirmed: true, amountExclTaxCents: 30000, vatRate: 0 }, { role: "owner" });
assert.deepEqual(((i) => [i.subtotalCents, i.vatCents, i.totalCents])(billing.snapshot("billing").invoices.find((i) => i.id === zero.id)), [30000, 0, 30000]);
assert.deepEqual(db.prepare("SELECT written_by FROM gmao_clients WHERE company_id='billing' AND name='BETA'").all(), [{ written_by: null }]);

console.log("Team dossiers passed");
