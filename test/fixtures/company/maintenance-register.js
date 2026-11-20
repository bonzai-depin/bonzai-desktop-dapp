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
const client = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
for (const [name, trigram] of [["SITE NORD", "NRD"], ["SITE SUD", "SUD"]])
  gmao.saveSite(id, { name, trigram, clientId: client.id });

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
assert.equal(result.processed, chunks.length, JSON.stringify(result));
assert.equal(source.cursor, chunks.length);
assert.equal(source.status, "review");

// Open requests are live work orders carrying the client's order number.
const live = orders();
assert.deepEqual(
  live.map((o) => o.client_oi_number).sort(),
  ["OI_000100001", "OI_000100002"],
);
assert.ok(live.every((o) => o.source === "register_import"));
const fresh = live.find((o) => o.client_oi_number === "OI_000100001");
const quoteStage = live.find((o) => o.client_oi_number === "OI_000100002");
// Nothing done yet stays "received"; a dossier the contractor already examined is triaged.
assert.deepEqual([fresh.status, quoteStage.status], ["reported", "triaged"]);
// The request keeps its real age: received at the end of the day written in the register.
assert.equal(new Date(fresh.received_at).toISOString().slice(0, 10) >= "2026-10-28", true);
assert.ok(fresh.received_at < Date.parse("2026-10-30T00:00:00Z"));
// … but an imported backlog starts no contractual clock retroactively.
assert.deepEqual(
  [fresh.intervention_due_at, fresh.restoration_due_at, fresh.max_unavailability_at],
  [null, null, null],
);
assert.equal(fresh.location_detail, "NRD-BAT 0200 - BATIMENT ADMINISTRATIF");
assert.match(quoteStage.description, /DEVIS A FAIRE/);
// A register is not proof: no quote, purchase order, acceptance or invoice state is asserted.
assert.deepEqual(
  [quoteStage.quote_status, quoteStage.purchase_order, quoteStage.service_acceptance, quoteStage.completed_at],
  ["not_required", null, 0, null],
);
assert.equal(count("SELECT count(*) n FROM gmao_quotes WHERE company_id=?", id), 0);
assert.equal(count("SELECT count(*) n FROM gmao_invoices WHERE company_id=?", id), 0);
// What it declares is structured in the dossier, marked as declared.
const dossier = (order) => casework.snapshot(id, { workOrderId: order.id }).records;
const declared = dossier(quoteStage).find((r) => r.kind === "register");
assert.deepEqual(
  [declared.declared, declared.stage, declared.quoteNumber, declared.sheetNumbers, declared.visitedOn],
  [true, "awaiting_order", "D-0001-26", ["4101"], ["2026-11-12"]],
);
// The client ticket and the attachment sheet find the dossier again.
assert.deepEqual(
  dossier(quoteStage).filter((r) => r.kind === "reference").map((r) => r.type).sort(),
  ["BON", "EUREKA", "OI"],
);
// A second machine under the same order number joins the dossier instead of being refused.
assert.deepEqual(
  dossier(fresh).filter((r) => r.kind === "equipment").map((r) => r.task),
  ["Clim : Seconde unité à contrôler"],
);
assert.equal(dossier(fresh).filter((r) => r.kind === "register").length, 2);

// Each open request is handed over as queued work, to the role its stage calls for.
for (const order of live) {
  const followup = tasks().find((t) =>
    JSON.parse(t.labels).includes(`intake-followup:work_order:${order.id}`),
  );
  assert.ok(followup, `no dispatched task for ${order.client_oi_number}`);
  assert.equal(followup.assignee_role, "MaintenancePlanner");
  assert.equal(followup.assignee_companion, "planner");
  if (order === quoteStage) assert.match(followup.description, /^Declared stage: Awaiting purchase order/);
}
// Owed invoicing, contract invoices and unscheduled preventive visits are tasks too.
const titles = tasks().map((t) => t.title);
assert.ok(titles.includes("Préparer la facturation — OI_000100004"));
assert.ok(titles.includes("Rapprocher la facture FA000002 — ACME"));
assert.ok(titles.includes("Planifier : Maintenance préventive — NRD 0002 BUREAUX"));
assert.ok(titles.includes("Planifier : Maintenance préventive — NRD 0070 ATELIER"));

// Finished lines wait for a person: nothing is archived, and nothing is re-run as live work.
assert.equal(count("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND kind='archive'", id), 0);
const archives = source.actions.filter((a) => a.data.type === "maintenance_document");
assert.equal(archives.length, 5);
assert.ok(archives.every((a) => a.status === "review"));

// Rows that could not be written keep their reason.
const reasons = source.actions.filter((a) => a.status === "review" && a.error).map((a) => a.error);
for (const expected of [
  /annulée/,
  /État non reconnu/,
  /sans état/,
  // No order number: the existing duplicate guard asks for one.
  /work-order reference or an explicit visit time/,
  // Unknown site: the row is reported, the site is not invented.
  /ZZZ/,
])
  assert.ok(reasons.some((r) => expected.test(r)), `missing reason ${expected}: ${reasons.join(" | ")}`);
const unresolved = source.actions.filter((a) => a.status === "review");
assert.equal(
  source.actions.length,
  unresolved.length + source.actions.filter((a) => a.status === "applied").length,
);

// Once the missing site exists, the certain rows are retried together; held rows are untouched.
gmao.saveSite(id, { name: "SITE ANNEXE", trigram: "ZZZ", clientId: client.id });
const retried = intake.reapply(id, { sourceId: source.id });
assert.equal(retried.batch.retried, 1);
assert.equal(orders().length, 3);
assert.ok(retried.actions.some((a) => /annulée/.test(a.error || "") && a.status === "review"));

// Confirming a held row stays an individual decision, never part of a batch.
assert.throws(
  () => intake.reviewBatch(id, { sourceId: source.id, decision: "apply", confirmed: true, scope: "held" }),
  /one by one/,
);
const cancelled = retried.actions.find((a) => /annulée/.test(a.error || ""));
intake.review(id, { actionId: cancelled.id, revision: cancelled.revision, decision: "dismiss" });

// The proposals nobody objected to are validated in one decision: history only.
assert.throws(() => intake.reviewBatch(id, { sourceId: source.id, decision: "apply" }), /Confirm/);
const batch = intake.reviewBatch(id, { sourceId: source.id, decision: "apply", confirmed: true });
assert.equal(batch.batch.changed, 5);
assert.equal(count("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND kind='archive'", id), 5);
assert.equal(orders().length, 3);
const kept = casework.snapshot(id).records.filter((r) => r.kind === "archive").flatMap((r) => r.documents);
const invoiced = kept.find((d) => d.register?.invoiceNumber === "FA000001");
assert.deepEqual([invoiced.register.stage, invoiced.register.amountExclTaxCents], ["closed", 50000]);
// The one line still waiting had a reservation (visit recorded, no state).
assert.ok(batch.actions.filter((a) => a.status === "review").every((a) => a.error));

// Loading the same file again creates nothing.
const again = await load(trackingWorkbook("xlsx"));
assert.equal(again.source.duplicate, true);
assert.equal(orders().length, 3);

// ── The same register loaded as history must not start any current work ─────
const before = { orders: orders().length, tasks: tasks().length };
const historical = await load(trackingWorkbook("biff8"), "historical");
assert.equal(historical.result.processed, historical.chunks.length);
assert.deepEqual({ orders: orders().length, tasks: tasks().length }, before);
assert.ok(
  historical.source.actions
    .filter((a) => ["work_order", "task"].includes(a.data.type))
    .every((a) => a.status === "review" && a.error),
);

// ── Intervention report (.xls) ───────────────────────────────────────────────
const report = await load(reportWorkbook("biff8"));
assert.equal(report.result.processed, report.chunks.length);
assert.equal(orders().length, 3, "a field finding must wait for the owner");
const finding = report.source.actions.find((a) => a.data.type === "work_order");
assert.match(finding.error, /confirmez/);
intake.review(id, {
  actionId: finding.id,
  revision: finding.revision,
  decision: "apply",
  confirmed: true,
});
const opened = orders().find((o) => /^Prévoir le remplacement/.test(o.title));
assert.ok(opened, "the confirmed finding becomes a received work order");
assert.equal(opened.status, "reported");
assert.ok(
  tasks().some((t) => JSON.parse(t.labels).includes(`intake-followup:work_order:${opened.id}`)),
  "and is dispatched like any other request",
);
const slip = report.source.actions.find((a) => a.data.type === "maintenance_document");
intake.review(id, { actionId: slip.id, revision: slip.revision, decision: "apply", confirmed: true });
assert.equal(count("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND kind='archive'", id), 6);
assert.equal(
  count("SELECT count(*) n FROM gmao_case_references WHERE company_id=? AND type='BON' AND value='4200'", id),
  1,
);
// The slip answers the campaign line still blank in the register: the scheduling task says so.
const planned = tasks().find((t) => t.title === "Planifier : Maintenance préventive — NRD 0070 ATELIER");
assert.match(planned.description, /Passage archivé le 2026-11-10/);
assert.doesNotMatch(
  tasks().find((t) => t.title === "Planifier : Maintenance préventive — NRD 0002 BUREAUX").description,
  /Passage archivé/,
);

// Reference sheets wait for the owner, then go through the dedicated importers from here.
assert.equal(count("SELECT count(*) n FROM gmao_assets WHERE company_id=?", id), 0);
const sheetAction = (type) => intake.readSource(id, { id: report.source.id }).actions.find((a) => a.data.type === type);
const confirm = (a) => intake.review(id, { actionId: a.id, revision: a.revision, decision: "apply", confirmed: true });
// The checklist needs the machines of its building first.
let outcome = confirm(sheetAction("plan_import"));
assert.match(outcome.actions.find((a) => a.data.type === "plan_import").error, /validez d’abord le registre/);
outcome = confirm(sheetAction("inventory_import"));
assert.equal(outcome.actions.find((a) => a.data.type === "inventory_import").status, "applied");
assert.equal(count("SELECT count(*) n FROM gmao_assets WHERE company_id=?", id), 4);
outcome = confirm(sheetAction("plan_import"));
assert.equal(outcome.actions.find((a) => a.data.type === "plan_import").status, "applied", JSON.stringify(outcome.actions.find((a) => a.data.type === "plan_import")));
const plans = db.prepare("SELECT * FROM gmao_maintenance_plans WHERE company_id=?").all(id);
assert.equal(plans.length, 4);
// The first due date follows the last real visit: six months after the slip.
assert.ok(plans.every((p) => new Date(p.next_due_at).toISOString().slice(0, 10) === "2027-05-10"));

// States reached before the import are not announced to the client again.
assert.equal(db.prepare("SELECT COUNT(*) n FROM gmao_customer_notifications").get().n, 0);

console.log("Maintenance register import passed");
