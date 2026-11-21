import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import { createDeliveryService } from "../../../src/main/gmao/delivery.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "maintenance";
companies.save({ ...makeCharter({ name: id, mission: id }), id, name: id, status: "active" });
const client = ops.saveClient(id, { name: "ACME", email: "contact@acme.example", address: "1 rue Exemple" });
const contract = ops.saveServiceContract(id, { clientId: client.id, name: "Contrat ACME", vatRate: 8.5 });
const site = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: client.id, serviceContractId: contract.id });
let n = 0;
const imported = (stage, data = {}) => {
  let order = gmao.createWorkOrder(id, { siteId: site.id, title: "Dossier " + stage, clientOiNumber: "OI_00010000" + ++n });
  order = gmao.transitionWorkOrder(id, order.id, "triaged", { notifyCustomer: false });
  casework.saveRecord(id, { kind: "register", workOrderId: order.id, data: { sheet: "SUIVI", row: n, stage, state: stage.toUpperCase(), ...data } });
  return order;
};
const process = (order) => ops.getDossier(id, order.id).process;

// A register line colours the dossier as declared; it proves nothing by itself.
const toQuote = imported("quote_to_do");
assert.deepEqual([process(toQuote).code, process(toQuote).declared.code], ["received", "quote_needed"]);
assert.throws(() => gmao.confirmRegisterStage(id, toQuote.id, {}), /Confirmez/);
gmao.confirmRegisterStage(id, toQuote.id, { confirmed: true });
assert.deepEqual([process(toQuote).code, process(toQuote).declared, process(toQuote).action], ["quote_needed", null, "procurement"]);

// A quote said to be sent needs its number, amount and the sent document or its reference.
const awaiting = imported("awaiting_order", { quoteNumber: "D-0002-26", amountExclTaxCents: 100000 });
assert.equal(process(awaiting).declared.code, "approval");
assert.throws(() => gmao.confirmRegisterStage(id, awaiting.id, { confirmed: true, quoteNumber: "D-0002-26", amountExclTaxCents: 100000 }), /référence de son envoi/);
gmao.confirmRegisterStage(id, awaiting.id, { confirmed: true, quoteNumber: "D-0002-26", amountExclTaxCents: 100000, evidenceReference: "Courriel du 12/10/2026" });
const quote = db.prepare("SELECT * FROM gmao_quotes WHERE work_order_id=?").get(awaiting.id);
assert.deepEqual([quote.status, quote.subtotal_cents, quote.vat_cents, quote.total_cents], ["sent", 100000, 8500, 108500]);
assert.deepEqual([process(awaiting).code, process(awaiting).declared], ["approval", null]);
// Confirming twice changes nothing, and a dossier that already has a quote continues from it.
gmao.confirmRegisterStage(id, awaiting.id, { confirmed: true, quoteNumber: "D-0009-26", amountExclTaxCents: 1, evidenceReference: "x" });
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmao_quotes WHERE work_order_id=?").get(awaiting.id).n, 1);

// A received purchase order lands on the step where it must be signed and returned.
const ordered = imported("works_to_schedule", { quoteNumber: "D-0003-26", purchaseOrder: "EJ_0000000003", amountExclTaxCents: 50000 });
assert.throws(() => gmao.confirmRegisterStage(id, ordered.id, { confirmed: true, quoteNumber: "D-0003-26", amountExclTaxCents: 50000, evidenceReference: "Courriel" }), /bon de commande/);
gmao.confirmRegisterStage(id, ordered.id, { confirmed: true, quoteNumber: "D-0003-26", amountExclTaxCents: 50000, purchaseOrder: "EJ_0000000003", evidenceReference: "Courriel du 02/11/2026" });
assert.deepEqual([process(ordered).code, process(ordered).action, gmao.getWorkOrder(id, ordered.id).purchaseOrder], ["order", "purchase_order_signed", "EJ_0000000003"]);

// Work under way is confirmed by the technician's report, not by a declaration.
const running = imported("in_progress");
assert.equal(process(running).declared.code, "working");
assert.throws(() => gmao.confirmRegisterStage(id, running.id, { confirmed: true }), /compte-rendu/);
// Taking a dossier over tells the client nothing.
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmao_customer_notifications").get().n, 0);

// Status messages: prepared at every validation, sent without review only under a named standing approval.
const requests = [];
const delivery = createDeliveryService({
  request: async (spec) => { requests.push(spec); return { status: 202, headers: { "x-message-id": "msg-" + requests.length }, data: {} }; },
  printPdf: async () => Buffer.from(""),
});
db.prepare("INSERT INTO connectors(id,company_id,kind,auth_type,status,created_at,updated_at) VALUES('sg',?,'sendgrid','api_key','active',1,1)").run(id);
const fresh = gmao.createWorkOrder(id, { siteId: site.id, title: "Nouvelle demande", clientOiNumber: "OI_000200001" });
gmao.transitionWorkOrder(id, fresh.id, "triaged", {});
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
assert.equal(requests.length, 0, "no approval, nothing leaves");

assert.throws(() => ops.saveServiceContract(id, { ...contract, clientId: client.id, settings: { statusMail: { auto: true, sender: "sav@example.test", approvedBy: "R. Martin" } } }), /Confirmez/);
assert.throws(() => ops.saveServiceContract(id, { ...contract, clientId: client.id, statusMailValidated: true, settings: { statusMail: { auto: true, sender: "sav", approvedBy: "R. Martin" } } }), /adresse/);
// A channel is only offered with its connector: SMS cannot be approved without the SMS account.
assert.throws(() => ops.saveServiceContract(id, { ...contract, clientId: client.id, statusMailValidated: true, settings: { statusMail: { auto: true, channels: ["sms"], smsSender: "+33100000000", approvedBy: "R. Martin" } } }), /Twilio/);
await new Promise((r) => setTimeout(r, 5));
const approved = ops.saveServiceContract(id, { ...contract, clientId: client.id, statusMailValidated: true, settings: { statusMail: { auto: true, sender: "sav@example.test", approvedBy: "R. Martin" } } });
const policy = JSON.parse(db.prepare("SELECT settings FROM gmao_service_contracts WHERE id=?").get(approved.id).settings).statusMail;
assert.ok(policy.approvedAt);
// Messages prepared before the approval still wait for a person.
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
await new Promise((r) => setTimeout(r, 5));
gmao.transitionWorkOrder(id, fresh.id, "assigned", { assigneeHuman: "A. Durand", scheduledAt: Date.now() + 3600000 });
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 1, held: 0 });
const payload = JSON.parse(requests[0].body);
assert.deepEqual([payload.personalizations[0].to[0].email, payload.from.email, payload.attachments], ["contact@acme.example", "sav@example.test", undefined]);
const mail = db.prepare("SELECT * FROM gmao_outbox WHERE work_order_id=?").get(fresh.id);
assert.equal(mail.status, "submitted");
const trace = db.prepare("SELECT evidence FROM gmao_work_order_events WHERE work_order_id=? AND event_type='status_mail_sent'").get(fresh.id);
assert.equal(JSON.parse(trace.evidence).standingApproval.approvedBy, "R. Martin");
// Nothing is sent twice, and saving the contract unchanged keeps the approval as given.
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
const kept = ops.saveServiceContract(id, { ...approved, clientId: client.id, settings: { statusMail: { auto: true, sender: "sav@example.test", approvedBy: "R. Martin" } } });
assert.equal(JSON.parse(db.prepare("SELECT settings FROM gmao_service_contracts WHERE id=?").get(kept.id).settings).statusMail.approvedAt, policy.approvedAt);
// A message addressed elsewhere than the client's recorded address is never covered.
gmao.saveNotification(id, { workOrderId: fresh.id, notificationType: "manual-other", recipient: "someone@else.example", message: "x" });
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
// A refusal by the provider is attempted once and left to a person.
requests.length = 0;
const refusing = createDeliveryService({ request: async () => ({ status: 401, headers: {}, data: {} }), printPdf: async () => Buffer.from("") });
gmao.transitionWorkOrder(id, fresh.id, "acknowledged", {});
assert.deepEqual(await refusing.sendStatusMails(id), { sent: 0, held: 1 });
assert.deepEqual(await refusing.sendStatusMails(id), { sent: 0, held: 0 });

// The contract chooses which moments are announced and on which channels.
db.prepare("INSERT INTO connectors(id,company_id,kind,auth_type,account_identifier,status,created_at,updated_at) VALUES('tw',?,'twilio','api_key',?,'active',1,1)").run(id, "AC" + "0".repeat(32));
ops.saveClient(id, { ...client, phone: "+33600000000" });
const selective = ops.saveServiceContract(id, { ...approved, clientId: client.id, statusMailValidated: true, settings: { statusMail: { auto: true, channels: ["email", "sms"], events: ["finished"], sender: "sav@example.test", smsSender: "+33100000000", approvedBy: "R. Martin" } } });
assert.deepEqual(JSON.parse(db.prepare("SELECT settings FROM gmao_service_contracts WHERE id=?").get(selective.id).settings).statusMail.events, ["finished"]);
const both = [];
const multi = createDeliveryService({ request: async (spec) => { both.push(spec.url); return { status: 201, headers: { "x-message-id": "m" + both.length }, data: { sid: "SM" + both.length } }; }, printPdf: async () => Buffer.from("") });
await new Promise((r) => setTimeout(r, 5));
const chosen = gmao.createWorkOrder(id, { siteId: site.id, title: "Climatisation en panne", clientOiNumber: "OI_000400001" });
// "Acknowledged" was not chosen: the message is prepared and waits for a person.
gmao.transitionWorkOrder(id, chosen.id, "triaged", {});
assert.deepEqual(await multi.sendStatusMails(id), { sent: 0, held: 0 });
// "Finished" was chosen on both channels: one email and one SMS leave.
gmao.saveNotification(id, { workOrderId: chosen.id, notificationType: "restored-test", message: "Travaux terminés." });
assert.deepEqual(await multi.sendStatusMails(id), { sent: 2, held: 0 });
assert.deepEqual(both.map((u) => (/sendgrid/.test(u) ? "email" : "sms")).sort(), ["email", "sms"]);
assert.deepEqual(await multi.sendStatusMails(id), { sent: 0, held: 0 });

// A report brought back by the technician is entered from the desk with its file and real times.
const visit = gmao.createWorkOrder(id, { siteId: site.id, title: "Fuite local technique", clientOiNumber: "OI_000300001" });
gmao.transitionWorkOrder(id, visit.id, "triaged", { notifyCustomer: false });
const report = { technicianName: "A. Durand", workPerformed: "Remplacement du flexible", diagnosis: "Flexible percé", resolved: true, startedAt: Date.now() - 7200000, endedAt: Date.now() - 3600000 };
assert.throws(() => gmao.recordReturnedReport(id, visit.id, { ...report, reportDocumentId: "missing" }));
const blob = blobs.write(Buffer.from("%PDF-1.4 report"), "pdf", { mimeType: "application/pdf", source: "gmao", sourceId: id });
const file = gmao.addDocument(id, { workOrderId: visit.id, siteId: site.id, category: "field_report", filename: "bon-0001.pdf", mimeType: "application/pdf", blobId: blob.id, blobExt: "pdf" });
assert.throws(() => gmao.recordReturnedReport(id, visit.id, { ...report, reportDocumentId: file.id }), /Planifiez/);
gmao.transitionWorkOrder(id, visit.id, "assigned", { assigneeHuman: "A. Durand", scheduledAt: Date.now() - 7200000, notifyCustomer: false });
assert.throws(() => gmao.recordReturnedReport(id, visit.id, { ...report, endedAt: Date.now() + 60000, reportDocumentId: file.id }), /passées/);
const before = db.prepare("SELECT COUNT(*) n FROM gmao_customer_notifications WHERE work_order_id=?").get(visit.id).n;
const done = gmao.recordReturnedReport(id, visit.id, { ...report, reportDocumentId: file.id });
assert.deepEqual([done.status, done.interventionStartedAt], ["restored", report.startedAt]);
const sheet = db.prepare("SELECT * FROM gmao_attachment_sheets WHERE work_order_id=?").get(visit.id);
assert.deepEqual([sheet.started_at, sheet.ended_at, sheet.resolved], [report.startedAt, report.endedAt, 1]);
assert.equal(JSON.parse(db.prepare("SELECT evidence FROM gmao_work_order_events WHERE work_order_id=? AND event_type='returned_report_recorded'").get(visit.id).evidence).documentId, file.id);
// The client hears the result once, not each catch-up step.
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmao_customer_notifications WHERE work_order_id=?").get(visit.id).n, before + 1);
assert.equal(process(done).code, "finished");

console.log("Register takeover passed");
