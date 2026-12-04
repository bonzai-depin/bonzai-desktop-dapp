import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { extractIntakeFile } from "../../../src/services/company/intakeFiles.js";
import { processIntake } from "../../../src/services/company/intakeRunner.js";
import { trackingWorkbook, reportWorkbook } from "./maintenance-workbooks.mjs";

const { db } = get();
const id = "register-fixture";
const charter = {
  ...makeCharter({ name: id, mission: "Maintain client sites" }),
  id,
  name: id,
  status: "active",
  roles: { CEO: { companion: "a" }, MaintenancePlanner: { companion: "planner" } },
};
companies.save(charter);
// Only one of the register's sites is filed beforehand: the others must be created by the import.
const client = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: client.id });

// The renderer reaches the repositories through IPC; the fixture calls them directly.
globalThis.window = {};
const api = Object.fromEntries(
  ["claim", "renew", "checkpoint", "extracted", "finish", "fail"].map((name) => [
    name,
    async (...args) => intake[name](...args),
  ]),
);
const run = { check: async () => ({ ok: true }) };
const noModel = async () => {
  throw new Error("A recognised register must not be sent to a model.");
};
async function load(file, mode) {
  const ext = file.name.split(".").pop(),
    blob = blobs.write(file.bytes, ext, { source: "company-intake", sourceId: id }),
    chunks = await extractIntakeFile(file),
    source = intake.ingest(id, { name: file.name, blobId: blob.id, ext, chunks, mode });
  if (source.duplicate) return { source, chunks, result: null };
  const result = await processIntake(charter, run, noModel, api);
  return { source: intake.readSource(id, { id: source.id }), chunks, result };
}
const count = (sql, ...args) => db.prepare(sql).get(...args).n;
const orders = () => db.prepare("SELECT * FROM gmao_work_orders WHERE company_id=?").all(id);
const tasks = () => db.prepare("SELECT * FROM issues WHERE company_id=?").all(id);

// ── Tracking register ────────────────────────────────────────────────────────
const tracking = trackingWorkbook("xlsx");
const { source, chunks, result } = await load(tracking);
// A long register is read in one team cycle, not one chunk per cycle.
assert.equal(result.processed, chunks.length, JSON.stringify([result, source.status, source.error, source.cursor]));
assert.equal(source.cursor, chunks.length, JSON.stringify([result, source.status, source.error]));
// Nothing waits for a person except what cannot be a dossier at all (a line with no place).
const waiting = source.actions.filter((a) => a.status === "review");
assert.ok(waiting.every((a) => /sans site ni localisation/.test(a.data.reason || "")), JSON.stringify(waiting.map((a) => a.error)));
const byRef = (ref) => orders().find((o) => o.client_oi_number === ref);
// The person checking an import reads where each record comes from in the file's own words (the
// sheet, the row, each filled cell under its column heading), never as a stored row of data.
for (const a of source.actions) {
  assert.ok(a.origin && a.origin.sheet && a.origin.row > 1, `no readable origin for ${a.data.evidence.slice(0, 80)}`);
  assert.ok(a.origin.cells.length && a.origin.cells.every((c) => c.label && c.value && !/^[{\[]/.test(c.value)), JSON.stringify(a.origin));
  // What is stored and checked against the file is still the exact row.
  assert.deepEqual(a.origin.cells.map((c) => c.value), JSON.parse(a.data.evidence).cells.map((v) => String(v ?? "").replace(/[ \t]+/g, " ").trim()).filter(Boolean));
}
assert.ok(source.actions.some((a) => a.origin.cells.some((c) => /client/i.test(c.label))), "cells carry the register's own headings");
const all = orders();
assert.ok(all.every((o) => o.source === "register_import"));
// Every dossier is preventive or corrective, and says so.
assert.ok(all.every((o) => ["preventive", "corrective"].includes(o.type)));

// Sites the register names and the team had not filed are created, under the register's client.
const sites = db.prepare("SELECT * FROM gmao_sites WHERE company_id=?").all(id);
assert.deepEqual(sites.map((s) => s.trigram).sort(), ["NRD", "SUD", "ZZZ"]);
assert.ok(sites.every((s) => s.client_id === client.id), "created sites belong to the register's client");
// Buildings and rooms are kept as the site's places; machines are filed once.
const north = JSON.parse(sites.find((s) => s.trigram === "NRD").metadata);
assert.ok(north.buildings.some((b) => b.code === "0200" && b.rooms.includes("NRD-BAT 0200 - BATIMENT ADMINISTRATIF")));
const machines = db.prepare("SELECT * FROM gmao_assets WHERE company_id=?").all(id);
assert.ok(machines.length > 0 && machines.every((m) => JSON.parse(m.metadata).source === "register_import"));
assert.equal(new Set(machines.map((m) => JSON.parse(m.metadata).registerKey)).size, machines.length, JSON.stringify(machines.map((m) => JSON.parse(m.metadata).registerKey)));

// Open requests carry the client's order number and their real age, with no retroactive clock.
const fresh = byRef("OI_000100001"),
  quoteStage = byRef("OI_000100002");
assert.deepEqual([fresh.status, fresh.type, quoteStage.status], ["reported", "corrective", "triaged"]);
assert.ok(fresh.asset_id, "the machine named by the line is attached");
assert.ok(fresh.received_at < Date.parse("2026-10-30T00:00:00Z"));
assert.deepEqual([fresh.intervention_due_at, fresh.restoration_due_at, fresh.max_unavailability_at], [null, null, null]);
assert.equal(fresh.location_detail, "NRD-BAT 0200 - BATIMENT ADMINISTRATIF");
// A register is not proof: an open dossier asserts no quote, order or acceptance.
assert.deepEqual([quoteStage.quote_status, quoteStage.purchase_order, quoteStage.service_acceptance, quoteStage.completed_at], ["not_required", null, 0, null]);
assert.equal(count("SELECT count(*) n FROM gmao_quotes WHERE company_id=?", id), 0);
const dossier = (order) => casework.snapshot(id, { workOrderId: order.id }).records;
const declared = dossier(quoteStage).find((r) => r.kind === "register");
assert.deepEqual([declared.declared, declared.stage, declared.quoteNumber, declared.sheetNumbers, declared.visitedOn], [true, "awaiting_order", "D-0001-26", ["4101"], ["2026-11-12"]]);
// A second machine under the same order number joins the dossier instead of being refused.
assert.deepEqual(dossier(fresh).filter((r) => r.kind === "equipment").map((r) => r.task), ["Clim : Seconde unité à contrôler"]);

// Finished work is a closed dossier dated on its visit; nothing is re-run and nobody is told.
const done = byRef("OI_000100003");
assert.deepEqual([done.status, done.closure_status, new Date(done.completed_at).toISOString().slice(0, 10) <= "2026-11-07"], ["completed", "closed", true]);
assert.ok(db.prepare("SELECT 1 FROM gmao_work_order_events WHERE work_order_id=? AND event_type='history_imported'").get(done.id));
// Done but not invoiced: finished on site and owed to billing.
const owed = byRef("OI_000100004");
assert.deepEqual([owed.status, owed.billing_status], ["restored", "ready_to_invoice"]);
// Invoiced: the invoice exists with the register's number, day and amounts.
const invoices = db.prepare("SELECT i.*, w.status AS order_status, w.billing_status FROM gmao_invoices i JOIN gmao_work_orders w ON w.id=i.work_order_id WHERE i.company_id=?").all(id);
const paid = invoices.find((i) => i.invoice_number === "FA000001");
assert.deepEqual([paid.status, paid.subtotal_cents, paid.order_status, paid.billing_status], ["sent", 50000, "completed", "invoice_sent"]);
// Cancelled, unreadable and stateless lines are filed for what they are.
assert.equal(all.filter((o) => o.status === "cancelled").length, 1);
assert.ok(all.some((o) => /^État non reconnu dans le registre/.test(o.description || "")));
assert.ok(all.some((o) => /^Passage consigné sans état/.test(o.description || "") && o.status === "triaged"));

// Preventive campaign: every passage is preventive and has its day.
const preventive = all.filter((o) => o.type === "preventive");
assert.ok(preventive.length >= 3);
assert.ok(preventive.every((o) => o.preventive_due_at > 0), "a preventive dossier always has a date");
const remaining = preventive.find((o) => o.title === "Maintenance préventive — NRD 0002 BUREAUX");
assert.deepEqual([remaining.status, new Date(remaining.preventive_due_at).toISOString().slice(0, 7)], ["reported", "2026-12"]);
assert.equal(preventive.find((o) => o.title === "Maintenance préventive — NRD 0001 STOCKAGE").status, "completed");

// Each open request is handed over as queued work; closed ones leave nothing to prepare.
const followup = (order) => tasks().find((t) => JSON.parse(t.labels).includes(`intake-followup:work_order:${order.id}`));
for (const order of [fresh, quoteStage, remaining]) {
  assert.ok(followup(order), `no dispatched task for ${order.title}`);
  assert.equal(followup(order).assignee_companion, "planner");
}
assert.match(followup(quoteStage).description, /^Declared stage: Awaiting purchase order/);
assert.equal(followup(done), undefined);
const titles = tasks().map((t) => t.title);
assert.ok(titles.includes("Préparer la facturation — OI_000100004"));
assert.ok(titles.includes("Rapprocher la facture FA000002 — ACME"));

// Loading the same file again creates nothing; nor does the same register under another name.
const total = orders().length;
const again = await load(trackingWorkbook("xlsx"));
assert.equal(again.source.duplicate, true);
const renamed = trackingWorkbook("biff8");
await load(renamed);
assert.equal(orders().length, total, "the same lines are the same dossiers");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_invoices WHERE company_id=?").get(id).n, invoices.length);

// ── A register loaded as history files what is over and starts nothing current ──
const other = "register-history";
companies.save({ ...charter, id: other, name: other });
const past = intake.ingest(other, { name: "historique.xlsx", blobId: blobs.write(tracking.bytes, "xlsx", { source: "company-intake", sourceId: other }).id, ext: "xlsx", chunks: await extractIntakeFile(tracking), mode: "historical" });
await processIntake({ ...charter, id: other, name: other }, run, noModel, api);
const pastOrders = db.prepare("SELECT status FROM gmao_work_orders WHERE company_id=?").all(other);
assert.ok(pastOrders.length > 0 && pastOrders.every((o) => ["completed", "restored", "cancelled"].includes(o.status)), JSON.stringify(pastOrders));
assert.ok(intake.readSource(other, { id: past.id }).actions.some((a) => a.status === "review" && /opération courante/.test(a.error || "")));

// ── Intervention report (.xls) ───────────────────────────────────────────────
const report = await load(reportWorkbook("biff8"));
assert.equal(report.result.processed, report.chunks.length);
const outcome = (type) => report.source.actions.filter((a) => a.data.type === type);
// The slip is kept as the passage's document, the machines and their checklist are filed.
assert.deepEqual(outcome("maintenance_document").map((a) => a.status), ["applied"], JSON.stringify(outcome("maintenance_document")));
assert.equal(count("SELECT count(*) n FROM gmao_case_references WHERE company_id=? AND type='BON' AND value='4200'", id), 1);
assert.deepEqual(outcome("inventory_import").map((a) => a.status), ["applied"], JSON.stringify(outcome("inventory_import")));
assert.equal(count("SELECT count(*) n FROM gmao_assets WHERE company_id=? AND json_extract(metadata,'$.registerKey') IS NULL", id), 4);
assert.deepEqual(outcome("plan_import").map((a) => a.status), ["applied"], JSON.stringify(outcome("plan_import")));
const plans = db.prepare("SELECT * FROM gmao_maintenance_plans WHERE company_id=?").all(id);
assert.equal(plans.length, 4);
// The first due date follows the last real visit: six months after the slip.
assert.ok(plans.every((p) => new Date(p.next_due_at).toISOString().slice(0, 10) === "2027-05-10"));
// The action noted on the equipment sheet opens a corrective dossier for the planner.
const opened = orders().find((o) => /^Prévoir le remplacement/.test(o.title));
assert.deepEqual([opened.status, opened.type], ["reported", "corrective"]);
assert.ok(followup(opened), "and is dispatched like any other request");

// States reached before the import are not announced to the client again.
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmao_customer_notifications").get().n, 0);

console.log("Maintenance register import passed");
