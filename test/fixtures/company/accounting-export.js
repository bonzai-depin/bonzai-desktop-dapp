import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as billing from "../../../src/main/db/repos/companyBilling.js";
import * as accounting from "../../../src/main/db/repos/companyAccounting.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { FEC_FIELDS } from "../../../src/shared/salesEntries.js";

// An accounting package books what it is given, twice if given twice. So an invoice reaches the
// file only once it is sent, only once, and only for its own team.
const db = get().db, company = "accounting-test", other = "accounting-other";
for (const id of [company, other]) { companies.save({ ...makeCharter({ name: id, mission: "Isolated accounting" }), id, status: "paused" }); gmao.bootstrap(id); }
const client = ops.saveClient(company, { name: "Société Côté Nord" }), foreign = ops.saveClient(other, { name: "Private" });
const contract = ops.saveServiceContract(company, { name: "Monthly maintenance", clientId: client.id, vatRate: 20 });
const profile = billing.saveContractProfile(company, PROFILE(contract.id));
function PROFILE(serviceContractId) {
  return { name: "Validated contract", serviceContractId, issuer: { name: "Contractor", registration: "12345678900011" }, recipient: { name: "Client", registration: "11000201100044", serviceCode: "D04114W972" }, channel: "chorus", legalCommitment: "1234567890", cadence: "monthly", validatedBy: "Owner", evidenceReference: "CCAP approved" };
}
const month = (m, cents) => ({ clientId: client.id, profileId: profile.id, kind: "forfait", periodStart: Date.UTC(2026, m, 1), periodEnd: Date.UTC(2026, m + 1, 0), issuedAt: Date.UTC(2026, m + 1, 1, 12), dueAt: Date.UTC(2026, m + 1, 28), admissionReference: "Monthly acceptance", lines: [{ description: "Contract services", quantity: 1, unitCents: cents, vatRate: 20, admittedCents: cents }] });
const validate = (input) => { const i = billing.saveInvoice(company, input); return billing.transitionInvoice(company, i.id, { status: "validated", revision: i.revision, confirmed: true, recordedBy: "Owner" }); };
function send(invoice) {
  const html = billing.documentHtml(company, invoice.id), blob = blobs.write(Buffer.from("%PDF-fixture" + invoice.number), "pdf", { mimeType: "application/pdf", source: "billing", sourceId: company });
  let i = billing.attachDocument(company, invoice.id, { blobId: blob.id, blobExt: "pdf", filename: "invoice.pdf", version: createHash("sha256").update(html).digest("hex") });
  i = billing.attachEvidence(company, "invoice", i.id, { revision: i.revision, filename: "receipt.txt", base64: Buffer.from("Receipt " + i.number).toString("base64") });
  return billing.transitionInvoice(company, i.id, { attachmentId: i.attachments[0].id, confirmed: true, recordedBy: "Owner", reference: "REF-" + i.number, evidenceReference: "Stored receipt", status: "submitted", revision: i.revision });
}
const sent = send(validate(month(8, 20000))), onlyValidated = validate(month(9, 30000));
assert.equal(sent.status, "submitted");

// Nothing leaves before the accountant's accounts are saved, by a named person.
assert.throws(() => accounting.exportEntries(company, { exportedBy: "Owner" }), /Save the accounts/);
const accounts = { journalCode: "VE", journalLabel: "Ventes", customerAccount: "411000", customerLabel: "Clients", revenueAccount: "706000", revenueLabel: "Prestations de services", vat: [{ rate: 20, account: "445710", label: "TVA collectée" }], clients: { [client.id]: "CNORD", [foreign.id]: "LEAK" } };
assert.throws(() => accounting.saveSettings(company, accounts), /who is saving/);
let state = accounting.saveSettings(company, { ...accounts, savedBy: "Owner" });
// Another team's client is never kept in these settings.
assert.deepEqual(state.settings.clients, { [client.id]: "CNORD" });
// Only the sent invoice waits; the validated one can still return to a draft.
assert.deepEqual(state.waiting.map((w) => [w.number, w.issue]), [[sent.number, ""]]);

assert.throws(() => accounting.exportEntries(company, {}), /who is exporting/);
const file = accounting.exportEntries(company, { exportedBy: "Owner" });
const text = Buffer.from(file.bytes).toString("latin1"), rows = text.split("\r\n").slice(0, -1).map((r) => r.split("\t"));
assert.deepEqual(rows[0], [...FEC_FIELDS]);
assert.deepEqual(rows.slice(1).map((r) => [r[4], r[6], r[11], r[12]]), [["411000", "CNORD", "240,00", "0,00"], ["706000", "", "0,00", "200,00"], ["445710", "", "0,00", "40,00"]]);
assert.ok(rows.slice(1).every((r) => r[2] === sent.number && r[3] === "20261001"));
// Accented names survive as single bytes, readable as ANSI.
assert.ok(rows[1][7] === "Société Côté Nord" && file.bytes.length === text.length);
assert.deepEqual([file.invoices, file.lines, file.filename], [1, 3, "ecritures-ventes-20261001-20261001.txt"]);
assert.ok(!text.includes(onlyValidated.number));

// The same invoice is not given a second time, unless the owner asks for it by name.
assert.throws(() => accounting.exportEntries(company, { exportedBy: "Owner" }), /No invoice to export/);
assert.equal(accounting.exportEntries(company, { exportedBy: "Owner", again: [sent.id] }).invoices, 1);
state = accounting.state(company);
assert.deepEqual([state.waiting.length, state.exports.length, state.exports[0].createdBy, state.changed.length], [0, 2, "Owner", 0]);

// An invoice refused by the client after its export is pointed out: its entry is already booked.
const rejected = billing.transitionInvoice(company, sent.id, { confirmed: true, recordedBy: "Owner", reference: "REJ-1", evidenceReference: "Stored receipt", attachmentId: billing.snapshot(company).invoices.find((i) => i.id === sent.id).attachments[0].id, status: "rejected", reason: "Wrong period", revision: billing.snapshot(company).invoices.find((i) => i.id === sent.id).revision });
assert.equal(rejected.status, "rejected");
assert.deepEqual(accounting.state(company).changed.map((c) => [c.number, c.status]), [[sent.number, "rejected"]]);

// Each file and each change of accounts is in the journal; the other team sees none of it.
const actions = db.prepare("SELECT action FROM audit_entries WHERE company_id=? AND action LIKE 'accounting.%' ORDER BY ts").all(company).map((r) => r.action);
assert.deepEqual(actions, ["accounting.settingsSaved", "accounting.entriesExported", "accounting.entriesExported"]);
assert.deepEqual([accounting.state(other).settings, accounting.state(other).exports.length], [null, 0]);
assert.throws(() => accounting.state("nobody"), /Team not found/);
console.log("Accounting export passed");
