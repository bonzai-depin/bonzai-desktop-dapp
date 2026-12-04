import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { readWorkbookNow } from "../../../src/main/gmao/readWorkbook.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { trackingWorkbook } from "./maintenance-workbooks.mjs";
import { interventionProgress } from "../../../src/services/company/gmaoProcess.js";
import { clientView } from "../../../src/main/db/repos/gmaoClientPortal.js";

const { db } = get();
const team = (id) => {
  // Paused: the owner imports before pressing Play, and the file must still be read.
  companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "paused",
    roles: { CEO: { companion: "a" }, MaintenancePlanner: { companion: "planner" } } });
  return id;
};
const count = (id, table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const types = (id) => Object.fromEntries(db.prepare("SELECT type, count(*) n FROM gmao_work_orders WHERE company_id=? GROUP BY type").all(id).map((r) => [r.type, r.n]));
async function load(id, sheets) {
  const file = trackingWorkbook("xlsx"),
    blob = blobs.write(file.bytes, "xlsx", { source: "company-intake", sourceId: id });
  // Exactly what the import screen sends: the saved file, no text, nothing analysed yet.
  const saved = intake.ingest(id, { name: file.name, blobId: blob.id, ext: "xlsx", chunks: [""], needsExtraction: true, sheets });
  return readWorkbookNow(id, saved);
}

// ── Read at import, on a paused team, both natures ───────────────────────────
const a = team("import-now");
const first = await load(a);
assert.equal(first.cursor, first.chunkCount, JSON.stringify([first.status, first.error, first.cursor, first.chunkCount]));
assert.deepEqual(first.sheets.map((s) => [s.name, s.detected]), [["SUIVI", "corrective"], ["MAINTENANCE", "preventive"]]);
const both = types(a);
assert.ok(both.corrective > 0 && both.preventive > 0, JSON.stringify(both));
assert.ok(count(a, "gmao_sites") > 0);
// The same file twice changes nothing.
assert.equal((await load(a)).duplicate, true);
assert.deepEqual(types(a), both);

// ── The owner states what each tab is ────────────────────────────────────────
const b = team("import-tabs");
const partial = await load(b, { MAINTENANCE: "ignore", Unknown: "corrective", SUIVI: "nonsense" });
assert.equal(partial.cursor, partial.chunkCount);
assert.deepEqual(partial.sheets.map((s) => [s.name, s.role]), [["SUIVI", "auto"], ["MAINTENANCE", "ignore"]]);
assert.ok(types(b).corrective > 0 && !types(b).preventive, JSON.stringify(types(b)));
// Once records exist, a different reading would contradict them: delete first.
assert.throws(() => intake.rereadTables(b, { id: partial.id, sheets: { MAINTENANCE: "preventive" } }), /already created records/);

// A tab read as nothing can be read again with its meaning.
const c = team("import-reread");
const none = await load(c, { SUIVI: "ignore", MAINTENANCE: "ignore" });
assert.equal(none.actions.length, 0);
assert.equal(count(c, "gmao_work_orders"), 0);
const again = intake.rereadTables(c, { id: none.id, sheets: { SUIVI: "corrective", MAINTENANCE: "preventive" } });
assert.equal(again.cursor, again.chunkCount);
assert.ok(types(c).corrective > 0 && types(c).preventive > 0, JSON.stringify(types(c)));

// ── Deleting an import ───────────────────────────────────────────────────────
assert.throws(() => intake.removeSource(a, { id: first.id, records: true }), /confirmed/);
assert.throws(() => intake.removeSource(b, { id: first.id, confirmed: true }), /not found/i);
const preview = intake.removalPreview(a, { id: first.id });
assert.equal(preview.workOrders, count(a, "gmao_work_orders"));
assert.ok(preview.sites > 0);
// Without its records: the file leaves the list, the work stays, and stays as it was. A register
// line states its dossier's stage ("accord client attendu"): if it went with the file, the owner's
// list and the client's page would show the job going backwards because a file list was tidied.
const states = () => {
  const snap = gmao.snapshot(b, Date.now());
  const owner = Object.fromEntries(snap.workOrders.map((w) => { const p = interventionProgress(w, snap); return [w.clientOiNumber || w.workOrderNumber, p.declared?.code || p.code]; }));
  const client = Object.fromEntries(db.prepare("SELECT id FROM gmao_clients WHERE company_id=?").all(b).flatMap((c) => clientView(b, c.id).workOrders.map((o) => [o.clientReference || o.reference, o.state])));
  return { owner, client };
};
const stagesBefore = states(), linesBefore = db.prepare("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND kind IN ('register','reference')").get(b).n;
assert.ok(Object.keys(stagesBefore.client).length > 0 && linesBefore > 0);
assert.ok(new Set(Object.values(stagesBefore.owner)).size > 1, "the register gives these dossiers different stages: " + JSON.stringify(stagesBefore.owner));
const kept = intake.removeSource(b, { id: partial.id, confirmed: true });
assert.deepEqual(states(), stagesBefore, "every kept work order shows the same state to the owner and to its client");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND kind IN ('register','reference')").get(b).n, linesBefore);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND source_id IS NOT NULL").get(b).n, 0, "nothing still points at the deleted file");
assert.equal(kept.keptRecords, null);
assert.equal(count(b, "company_intake_sources"), 0);
assert.ok(count(b, "gmao_work_orders") > 0);
// With its records: everything it created goes, and the file can be imported again.
const gone = intake.removeSource(a, { id: first.id, records: true, confirmed: true });
assert.equal(gone.deleted.workOrders, preview.workOrders, JSON.stringify(gone));
for (const table of ["company_intake_sources", "company_intake_actions", "gmao_work_orders", "gmao_sites", "gmao_assets", "gmao_case_records", "issues"])
  assert.equal(count(a, table), 0, table + " " + JSON.stringify(gone));
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='intake.remove'").get(a).n, 1);
const back = await load(a);
assert.ok(!back.duplicate && count(a, "gmao_work_orders") === preview.workOrders);

// A record that existed before the import, or that another import also touched, is never deleted.
const d = team("import-shared");
const filed = gmao.saveSite(d, { name: "SITE NORD", trigram: "NRD" });
const one = await load(d);
const chunk = db.prepare("SELECT data FROM company_intake_sources WHERE id=?").get(one.id).data;
// A second document (same register pasted as text) confirms the same dossiers.
const other = intake.ingest(d, { name: "copie.txt", chunks: JSON.parse(chunk).chunks });
intake.readTables(d, { id: other.id });
const confirmed = intake.readSource(d, { id: other.id }).actions.flatMap((x) => (x.status === "applied" ? x.result : [])).filter((r) => r.type === "work_order").map((r) => r.id);
assert.ok(confirmed.length > 0);
assert.ok(intake.removalPreview(d, { id: one.id }).shared >= new Set(confirmed).size);
const shared = intake.removeSource(d, { id: one.id, records: true, confirmed: true });
for (const w of confirmed) assert.ok(db.prepare("SELECT 1 FROM gmao_work_orders WHERE id=?").get(w), "a dossier another import confirmed is kept");
assert.equal(count(d, "gmao_work_orders"), new Set(confirmed).size, JSON.stringify(shared));
assert.ok(db.prepare("SELECT 1 FROM gmao_sites WHERE id=?").get(filed.id), "a site filed by hand outlives every import");
console.log("Import control passed");
