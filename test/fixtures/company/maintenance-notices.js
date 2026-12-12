import assert from "node:assert/strict";
import { reportHtml, reportBlocks } from "../../../src/shared/interventionReport.js";
import { Readable } from "node:stream";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as links from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as blobs from "../../../src/main/db/blobs.js";
import * as noticed from "../../../src/main/db/repos/gmaoNotices.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "notices";
companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } } });
const DAY = 86400000, now = new Date(2026, 10, 20, 12).getTime();
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
const set = (w, fields) => db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(fields).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(fields), w.id);
const make = (site, title, fields = {}, extra = {}) => { const w = gmao.createWorkOrder(id, { siteId: site.id, title, ...extra }); set(w, { reported_at: now - 10 * DAY, received_at: now - 10 * DAY, ...fields }); return w; };
const codes = (list) => Object.fromEntries(list.map((n) => [n.code, n.count]));

// ── It notices what nobody asked about ───────────────────────────────────────
const signed = make(north, "Fuite groupe froid", {}, { clientOiNumber: "OI_000100001" });
// A signed slip normally arrives with its scanned proof; the record alone is what the notice reads.
db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES('sig-1',?,?,?,'signature',?,NULL,1,?,?)")
  .run(id, signed.id, north.id, JSON.stringify({ role: "site_representative", status: "present", name: "Mme Cliente", date: "2026-11-12" }), now, now);
const done = make(north, "Entretien centrale", {});
const finding = casework.saveRecord(id, { kind: "equipment", workOrderId: done.id, data: { label: "Centrale CTA-01", outcome: "degraded", nextAction: "Remplacer la courroie sous six mois" } });
casework.saveRecord(id, { kind: "equipment", workOrderId: done.id, data: { label: "Split B", outcome: "operational" } });
db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES('visit-1',?,?,?,'visit',?,NULL,1,?,?)")
  .run(id, done.id, north.id, JSON.stringify({ date: "2026-11-10", technicians: ["Technicien A"], diagnosis: "Courroie usée", workPerformed: "Tension reprise" }), now - 5 * DAY, now - 5 * DAY);
set(done, { status: "completed", completed_at: now - 2 * DAY });
const twinA = make(north, "Télécommande perdue"), twinB = make(north, "télécommande  PERDUE");
make(south, "Bruit ventilation");
ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", endsAt: now + 20 * DAY });
ops.saveServiceContract(id, { clientId: zeta.id, name: "Contrat ZETA", endsAt: now + 300 * DAY });

let seen = noticed.notices(id, { now });
assert.deepEqual(codes(seen), { report_closes_dossier: 1, followup_needed: 1, duplicates_suspected: 2, contract_lapsing: 1, client_without_contact: 1 });
assert.equal(seen.find((n) => n.code === "report_closes_dossier").refs[0].id, signed.id);
assert.deepEqual(seen.find((n) => n.code === "duplicates_suspected").refs.map((r) => r.id).sort(), [twinA.id, twinB.id].sort());
assert.equal(seen.find((n) => n.code === "client_without_contact").refs[0].label, "ZETA");
// One client's notices never name another client's records.
assert.deepEqual(codes(noticed.notices(id, { now, clientId: zeta.id })), { client_without_contact: 1 });
// They reach the brief, which is where the owner reads them.
assert.ok(brief(id, { now }).sections.watch.some((l) => l.code === "followup_needed"));
// Noticing changes nothing.
assert.equal(db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(signed.id).status, "reported");

// A finding becomes a drafted follow-up, once, when the owner asks — and the client is told nothing.
assert.throws(() => noticed.prepareFollowup(id, { recordId: finding.id }), /Confirm/);
const follow = noticed.prepareFollowup(id, { recordId: finding.id, confirmed: true });
assert.match(follow.title, /Suite à donner : Centrale CTA-01/);
assert.match(follow.description, /Remplacer la courroie sous six mois/);
assert.equal(noticed.prepareFollowup(id, { recordId: finding.id, confirmed: true }).id, follow.id);
assert.equal(codes(noticed.notices(id, { now })).followup_needed, undefined);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n + db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n, 0);

// ── It writes the report from what was recorded, word for word ───────────────
const report = noticed.draftReport(id, { workOrderId: done.id });
assert.equal(report.draft, true);
assert.deepEqual(report.sections.map((s) => s.title), ["Passages", "Équipements"]);
for (const fact of ["2026-11-10", "Technicien A", "Courroie usée", "Tension reprise", "Centrale CTA-01", "dégradé", "Remplacer la courroie sous six mois", "Split B", "en service"]) assert.ok(report.text.includes(fact), fact);
// Nothing recorded, nothing written: a draft never invents a visit.
assert.equal(noticed.draftReport(id, { workOrderId: twinA.id }).empty, true);
// Kept in the dossier, the draft is a draft: its own category, the records it came from, and a
// revision that names the one before. It sends nothing and is never offered as a purchasing piece.
const outboxBefore = db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n;
assert.throws(() => noticed.saveReportDraft(id, { workOrderId: twinA.id }), /Nothing is recorded/);
assert.throws(() => noticed.saveReportDraft("other", { workOrderId: done.id }));
const kept = noticed.saveReportDraft(id, { workOrderId: done.id, savedBy: "Owner" });
const keptRow = () => db.prepare("SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='report_draft' ORDER BY rowid").all(id, done.id);
assert.deepEqual([kept.revision, kept.unchanged, keptRow().length, keptRow()[0].status], [1, false, 1, "draft"]);
assert.deepEqual(JSON.parse(keptRow()[0].metadata).sourceRecordIds, report.recordIds);
assert.equal(blobs.read(keptRow()[0].blob_id, "txt").toString("utf8"), report.text);
// The same text twice is the same revision; a dossier that changed makes the next one.
assert.deepEqual([noticed.saveReportDraft(id, { workOrderId: done.id }).unchanged, keptRow().length], [true, 1]);
db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES('part-1',?,?,?,'part',?,NULL,1,?,?)")
  .run(id, done.id, north.id, JSON.stringify({ name: "Courroie", reference: "CR-12", quantity: 1, unit: "u" }), Date.now(), Date.now());
const next = noticed.saveReportDraft(id, { workOrderId: done.id });
assert.deepEqual([next.revision, JSON.parse(keptRow()[1].metadata).supersedes, keptRow().length], [2, keptRow()[0].id, 2]);
assert.match(blobs.read(keptRow()[1].blob_id, "txt").toString("utf8"), /Courroie/);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, outboxBefore);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.reportDraft'").get(id).n, 2);
assert.throws(() => noticed.draftReport("other", { workOrderId: done.id }));

// The report a client reads is printed from the saved draft, word for word, and filed as a
// document of the dossier. Producing it sends nothing, and a dossier that moved on since the save
// is refused: the client never receives a report the owner has not read in its last state.
// What a technician's filed report holds (one record with its visit, machine, parts and signatures)
// reads as the same lines: a dossier whose only content came from the field is not an empty report.
db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES('arch-1',?,?,?,'archive',?,NULL,1,?,?)")
  .run(id, twinA.id, north.id, JSON.stringify({ title: "Compte rendu de terrain", documents: [{ occurredOn: "2026-11-03", visits: [{ date: "2026-11-03", technician: "A. Martin", workPerformed: "Brasure reprise" }], equipment: [{ label: "GF-1", outcome: "degraded", nextAction: "Remplacer le compresseur", estimate: { hours: 8, parts: [{ name: "Compresseur", reference: "ZR-61" }] } }], parts: [{ name: "Joint", quantity: 2 }], signatures: [{ role: "site_representative", status: "present", name: "R. Site", date: "2026-11-03" }] }] }), Date.now(), Date.now());
const field = noticed.draftReport(id, { workOrderId: twinA.id });
for (const said of ["Brasure reprise", "GF-1", "dégradé", "Remplacer le compresseur", "Joint", "Représentant du site · R. Site · 2026-11-03 · signé"]) assert.ok(field.text.includes(said), said);
assert.ok(!field.text.includes("ZR-61") && !field.text.includes("8 h"), "what the technician estimated stays with the quote, not in the client's report");
db.prepare("DELETE FROM gmao_case_records WHERE id='arch-1'").run();
assert.throws(() => noticed.reportSource(id, { workOrderId: twinA.id }), /Save the report draft/);
assert.throws(() => noticed.reportSource("other", { workOrderId: done.id }));
const printed = noticed.reportSource(id, { workOrderId: done.id });
assert.deepEqual([printed.revision, printed.draftId, printed.existing], [2, keptRow()[1].id, null]);
const sheet = reportHtml(printed);
assert.ok(sheet.includes("Courroie") && sheet.includes("Compte-rendu d’intervention") && !sheet.includes("<script") && !/https?:/.test(sheet));
for (const item of reportBlocks(printed.text).flatMap((b) => b.items || [])) assert.ok(printed.text.includes(`- ${item}`));
const filed = noticed.attachReport(id, { workOrderId: done.id, draftId: printed.draftId, bytes: Buffer.from("%PDF-1.4 test"), version: "v", producedBy: "Owner" });
const reportRow = () => db.prepare("SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='intervention_report'").all(id, done.id);
assert.deepEqual([filed.revision, filed.unchanged, reportRow().length, reportRow()[0].status, JSON.parse(reportRow()[0].metadata).fromDraft], [2, false, 1, "valid", printed.draftId]);
assert.match(filed.filename, /^compte-rendu-.*-r2\.pdf$/);
assert.deepEqual([noticed.attachReport(id, { workOrderId: done.id, draftId: printed.draftId, bytes: Buffer.from("x") }).unchanged, reportRow().length], [true, 1]);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, outboxBefore);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.reportDocument'").get(id).n, 1);
db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES('part-2',?,?,?,'part',?,NULL,1,?,?)")
  .run(id, done.id, north.id, JSON.stringify({ name: "Filtre", reference: "F-7", quantity: 2, unit: "u" }), Date.now(), Date.now());
assert.throws(() => noticed.reportSource(id, { workOrderId: done.id }), /changed since this draft was saved/);
assert.throws(() => noticed.attachReport(id, { workOrderId: done.id, draftId: printed.draftId, bytes: Buffer.from("x") }), /changed since this draft was saved/);
assert.equal(reportRow().length, 1);
db.prepare("DELETE FROM gmao_case_records WHERE id='part-2'").run();

// ── It can be asked, and every figure is the records it cites ────────────────
const check = (question, expected) => {
  const a = noticed.ask(id, { question, now });
  assert.equal(a.count, a.recordIds.length, question);
  assert.deepEqual([...a.recordIds].sort(), [...expected].map((w) => w.id).sort(), question);
  return a;
};
const visit = gmao.createWorkOrder(id, { siteId: north.id, title: "Visite trimestrielle", type: "preventive", preventiveDueAt: now - 5 * DAY });
check("Combien d'interventions préventives sont en retard ?", [visit]);
check("How many corrective work orders are open for ACME?", [signed, twinA, twinB, follow]);
check("interventions clôturées ce mois", [done]);
assert.equal(check("visites en retard chez ZETA", []).understood.client, "ZETA");
assert.equal(noticed.ask(id, { question: "Quel temps fera-t-il demain ?", now }).understood, null);
assert.equal(noticed.ask(id, { question: "Quel temps fera-t-il demain ?", now }).count, null);

// ── Costs, parts, contracts and equipment: a described query, run by fixed code ──
const t = Date.now();
const quote = (key, order, status, total, at) => db.prepare("INSERT INTO gmao_quotes(id,company_id,work_order_id,quote_number,status,parts_cents,labor_cents,total_cents,accepted_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
  .run(key, id, order.id, `DV-${key}`, status, total - 1000, 1000, total, status === "accepted" ? at : null, at, t);
quote("q1", signed, "accepted", 125050, now - 3 * DAY);
quote("q2", twinA, "accepted", 40000, now - 2 * DAY);
quote("q3", twinB, "sent", 99900, now - 2 * DAY);
quote("q4", visit, "accepted", 70000, now - 400 * DAY);
const zetaOrder = make(south, "Remplacement vanne");
quote("q5", zetaOrder, "accepted", 30000, now - DAY);
const part = (key, order, status, amount, supplier) => db.prepare("INSERT INTO gmao_procurements(id,company_id,work_order_id,request_type,supplier_name,description,status,requested_at,amount_cents,created_at,updated_at) VALUES(?,?,?,'part',?,?,?,?,?,?,?)")
  .run(key, id, order.id, supplier, `Pièce ${key}`, status, now - 4 * DAY, amount, t, t);
part("p1", signed, "ordered", 20000, "FROID SERVICE");
part("p2", twinA, "received", 5000, "FROID SERVICE");
part("p3", zetaOrder, "requested", 7500, "THERMO PRO");
db.prepare("INSERT INTO gmao_assets(id,company_id,site_id,asset_code,equipment_type,operational,created_at,updated_at) VALUES('as-1',?,?,'CTA-01','Centrale de traitement d’air',0,?,?)").run(id, north.id, t, t);
db.prepare("INSERT INTO gmao_assets(id,company_id,site_id,asset_code,equipment_type,operational,created_at,updated_at) VALUES('as-2',?,?,'GF-02','Groupe froid',1,?,?)").run(id, south.id, t, t);
set(signed, { asset_id: "as-1" });
set(twinA, { asset_id: "as-1" });
db.prepare("INSERT INTO gmao_service_contracts(id,company_id,client_id,name,ends_at,created_at,updated_at) VALUES('ct-1',?,?,'Maintenance CVC',?,?,?)").run(id, acme.id, now - DAY, t, t);
db.prepare("INSERT INTO gmao_service_contracts(id,company_id,client_id,name,ends_at,created_at,updated_at) VALUES('ct-2',?,?,'Maintenance froid',?,?,?)").run(id, zeta.id, now + 90 * DAY, t, t);

// Whatever is asked, the figure is recomputed here from the records the answer cites.
const figure = (a) => {
  assert.equal(a.count, a.recordIds.length);
  assert.equal(a.count, a.refs.length);
  if (a.sum != null) assert.equal(a.sum, a.refs.reduce((n, r) => n + r.value, 0));
  if (a.groups) {
    assert.equal(a.groups.reduce((n, g) => n + g.count, 0), a.count);
    if (a.sum != null) assert.equal(a.groups.reduce((n, g) => n + g.sum, 0), a.sum);
  }
  return a;
};
const keys = (a) => a.refs.map((r) => r.key).sort();
// Word patterns alone, with no model.
let a = figure(noticed.ask(id, { question: "Montant des devis acceptés ce mois chez ACME", now }));
assert.deepEqual([a.understood.via, a.understood.entity, a.understood.measure, a.understood.state, a.understood.refs.client, a.sum, a.unit, keys(a)], ["words", "quotes", "sum", "accepted", "ACME", 165050, "cents", ["q1", "q2"]]);
a = figure(noticed.ask(id, { question: "Total des devis acceptés par client", now }));
assert.deepEqual(a.groups.map((g) => [g.label, g.count, g.sum]), [["ACME", 3, 235050], ["ZETA", 1, 30000]]);
a = figure(noticed.ask(id, { question: "Pièces en attente", now }));
assert.deepEqual(keys(a), ["p1", "p3"]);
a = figure(noticed.ask(id, { question: "Historique de la CTA-01", now }));
assert.deepEqual([a.understood.entity, a.understood.refs.equipment, a.recordIds.slice().sort()], ["work_orders", "CTA-01", [signed.id, twinA.id].sort()]);
assert.deepEqual(keys(figure(noticed.ask(id, { question: "Contrats terminés", now }))), ["ct-1"]);
assert.deepEqual(keys(figure(noticed.ask(id, { question: "équipements hors service", now }))), ["as-1"]);
// A record opens on the work order it belongs to; one that has none opens nothing it does not own.
assert.deepEqual(figure(noticed.ask(id, { question: "devis envoyés", now })).refs.map((r) => [r.type, r.id]), [["work_order", twinB.id]]);

// A description from a model is validated like any other input, then run by the same code.
a = figure(noticed.ask(id, { question: "what did we spend at Froid Service?", now, query: { entity: "parts", measure: "sum", field: "amount", state: null, where: { supplier: "froid service" }, period: null, groupBy: null } }));
assert.deepEqual([a.understood.via, a.sum, keys(a)], ["model", 25000, ["p1", "p2"]]);
a = figure(noticed.ask(id, { question: "x", now, query: { entity: "quotes", measure: "sum", field: "total", state: "accepted", where: { client: "acme" }, period: { field: "accepted", from: "2026-11-18", to: "2026-11-18" } } }));
assert.deepEqual([a.sum, keys(a), a.understood.period.fromDay], [40000, ["q2"], "2026-11-18"]);
// Whatever a model adds beside the description is ignored: the figure never comes from it.
a = figure(noticed.ask(id, { question: "x", now, query: { entity: "quotes", measure: "sum", field: "total", sum: 999999, count: 42, answer: "999 999 €" } }));
assert.deepEqual([a.sum, a.count], [364950, 5]);
// Outside the schema, or naming what this company does not have: refused with the reason, no figure.
const refused = (query) => { const r = noticed.ask(id, { question: "x", now, query }); assert.deepEqual([r.understood, r.count, r.sum, r.recordIds], [null, null, undefined, []]); return [r.refused.code, r.refused.field]; };
assert.deepEqual(refused({ entity: "employees" }), ["unknown_entity", "entity"]);
assert.deepEqual(refused({ entity: "quotes", measure: "sum", field: "margin" }), ["no_such_amount", "field"]);
assert.deepEqual(refused({ entity: "quotes", measure: "average", field: "total" }), ["unknown_measure", "measure"]);
assert.deepEqual(refused({ entity: "quotes", where: { client: "OMEGA" } }), ["unknown_name", "client"]);
assert.deepEqual(refused({ entity: "quotes", where: { "x; DROP TABLE gmao_quotes": 1 } }), ["unknown_filter", "x; DROP TABLE gmao_quotes"]);
assert.deepEqual(refused({ entity: "quotes", state: "paid" }), ["unknown_state", "state"]);
assert.deepEqual(refused({ entity: "quotes", period: { field: "accepted", from: "2026-13-40", to: "2026-11-18" } }), ["unknown_period", "period"]);
assert.deepEqual(refused({ entity: "quotes", groupBy: "supplier" }), ["unknown_grouping", "groupBy"]);
assert.deepEqual(refused({ cannot: "weather" }), ["outside_schema", null]);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_quotes WHERE company_id=?").get(id).n, 5);
// Another company's names and records are not reachable.
companies.save({ ...makeCharter({ name: "other", mission: "Maintain other sites" }), id: "other-team", name: "other", status: "active", roles: { CEO: { companion: "a" } } });
assert.deepEqual([noticed.ask("other-team", { question: "Montant des devis acceptés", now }).sum, noticed.ask("other-team", { question: "x", now, query: { entity: "quotes", where: { client: "ACME" } } }).refused.code], [0, "unknown_name"]);

// ── A client may submit a request only through a link allowed to ─────────────
const portal = createClientPortal({ log: {} });
const call = async (url, { method = "GET", body = "", type = "application/x-www-form-urlencoded", at = now } = {}) => {
  const res = { headers: null, status: 0, body: null, headersSent: false, writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true; }, end(b) { this.body = b; } };
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url, headers: { "content-type": type } });
  await portal.handle(req, res, at);
  return res;
};
const form = (fields) => new URLSearchParams(fields).toString();
const readOnly = links.createLink(id, acme.id, { confirmed: true, approvedBy: "Owner", days: 30 }, now);
// By default a link reads: no form on the page, and a post is refused like any unknown address.
assert.ok(!(await call(`/c/${readOnly.token}/`)).body.includes('action="request"'));
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "Panne" }) })).status, 404);
assert.throws(() => links.setLinkRequests(id, readOnly.link.id, { enabled: true }), /qui autorise/);
links.setLinkRequests(id, readOnly.link.id, { enabled: true, confirmed: true, approvedBy: "Owner" });
const page = await call(`/c/${readOnly.token}/`);
assert.ok(page.body.includes('<form method="post" action="request"') && /form-action 'self'/.test(page.headers["Content-Security-Policy"]));
const orders = () => db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n, before = orders();
const sent = await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "Climatisation en panne <script>", details: "Salle 3, depuis ce matin.", site: "SITE NORD" }) });
assert.deepEqual([sent.status, sent.headers.Location], [303, `/c/${readOnly.token}/?sent=1`]);
// Received is not accepted: no work order exists until the owner decides.
assert.equal(orders(), before);
const [waiting] = links.clientRequests(id);
assert.deepEqual([waiting.subject, waiting.status, waiting.untrusted, waiting.clientId], ["Climatisation en panne <script>", "received", true, acme.id]);
assert.equal(brief(id, { now }).sections.decide.find((l) => l.code === "client_requests").count, 1);
// The request comes with its client's name: the card names the client when it has no site to put the request on.
assert.deepEqual(brief(id, { now }).sections.decide.find((l) => l.code === "client_requests").refs.map((r) => [r.clientId, r.clientName]), [[acme.id, "ACME"]]);
// Untrusted input is bounded: wrong type, oversized or empty posts are refused, and so is a flood.
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: '{"subject":"Panne"}', type: "application/json" })).status, 404);
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "x".repeat(9000) }) })).status, 404);
// A subject too short, or one request too many, comes back to the page with its reason: nothing is kept.
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "ab" }) })).headers.Location, `/c/${readOnly.token}/?notice=invalid`);
for (let i = 0; i < 4; i++) assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: `Demande ${i}` }), at: now + 120000 + i })).status, 303);
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "Une de trop" }), at: now + 180000 })).headers.Location, `/c/${readOnly.token}/?notice=later`);
assert.equal(links.clientRequests(id).length, 5);
// The owner accepts onto one of that client's own sites, or rejects; both are named and audited.
assert.throws(() => links.decideRequest(id, { id: waiting.id, decision: "accept", siteId: north.id }, gmao.createWorkOrder), /qui décide/);
assert.throws(() => links.decideRequest(id, { id: waiting.id, decision: "accept", siteId: south.id, confirmed: true, decidedBy: "Owner" }, gmao.createWorkOrder), /n’appartient pas/);
const accepted = links.decideRequest(id, { id: waiting.id, decision: "accept", siteId: north.id, confirmed: true, decidedBy: "Owner" }, gmao.createWorkOrder);
assert.deepEqual([accepted.request.status, accepted.workOrder.title, orders()], ["accepted", "Climatisation en panne <script>", before + 1]);
assert.throws(() => links.decideRequest(id, { id: waiting.id, decision: "reject", confirmed: true, decidedBy: "Owner" }, gmao.createWorkOrder), /déjà été traitée/);
const other = links.clientRequests(id)[0];
assert.equal(links.decideRequest(id, { id: other.id, decision: "reject", reason: "Demande en double.", confirmed: true, decidedBy: "Owner" }, gmao.createWorkOrder).request.status, "rejected");
assert.equal(orders(), before + 1);
// The page escapes what a client typed; turning the capability off closes the door again.
links.setLinkRequests(id, readOnly.link.id, { enabled: false });
assert.equal((await call(`/c/${readOnly.token}/request`, { method: "POST", body: form({ subject: "Encore" }), at: now + 2 * 3600000 })).status, 404);
const after = await call(`/c/${readOnly.token}/`, { at: now + 2 * 3600000 });
assert.ok(after.body.includes("Climatisation en panne &lt;script&gt;") && !after.body.includes("<script>") && !after.body.includes('action="request"'));
// ── A contract's days are calendar days: it runs to the end of its last day on the sites' clock (review 64) ──
// Its days were read as instants at UTC midnight. In Fort-de-France a contract ending on 31 January read "ended",
// and its notice "lapsed", from 20:00 on the 30th; one starting on 1 February read "active" from 20:00 on the 31st.
{
  const days = "contract-days", FDF = "America/Martinique";
  companies.save({ ...makeCharter({ name: "Atelier Antilles", mission: "Maintain client sites" }), id: days, name: "Atelier Antilles", status: "active", roles: { CEO: { companion: "a" } }, experience: { timezone: FDF } });
  const client = ops.saveClient(days, { name: "ACME", email: "contact@acme.example" });
  gmao.saveSite(days, { name: "SITE LAMENTIN", trigram: "LAM", clientId: client.id });
  // As the contract's form keeps a day: its midnight in UTC.
  const ending = ops.saveServiceContract(days, { clientId: client.id, name: "Contrat janvier", endsAt: Date.UTC(2027, 0, 31) });
  const starting = ops.saveServiceContract(days, { clientId: client.id, name: "Contrat février", startsAt: Date.UTC(2027, 1, 1), endsAt: Date.UTC(2028, 0, 31) });
  const lapsing = (at, contract = ending) => noticed.notices(days, { now: at }).find((n) => n.code === "contract_lapsing")?.refs.find((r) => r.id === contract.id);
  const said = (at, words) => keys(figure(noticed.ask(days, { question: words, now: at })));
  // 30 January, 20:30 on site: the 31st has begun in UTC, and the contract has a whole day left.
  const eveningBefore = Date.UTC(2027, 0, 31, 0, 30);
  assert.deepEqual([lapsing(eveningBefore).endsOn, lapsing(eveningBefore).lapsed], ["2027-01-31", false]);
  assert.deepEqual([said(eveningBefore, "Contrats terminés"), said(eveningBefore, "Contrats en cours"), said(eveningBefore, "Contrats à venir")], [[], [ending.id], [starting.id]]);
  // 31 January, 23:00 on site: its last day is not over, and the next contract has not started.
  const lastEvening = Date.UTC(2027, 1, 1, 3);
  assert.equal(lapsing(lastEvening).lapsed, false);
  assert.deepEqual([said(lastEvening, "Contrats terminés"), said(lastEvening, "Contrats en cours"), said(lastEvening, "Contrats à venir")], [[], [ending.id], [starting.id]]);
  // 1 February, 00:30 on site: one is over, the other has started.
  const nextMorning = Date.UTC(2027, 1, 1, 4, 30);
  assert.equal(lapsing(nextMorning).lapsed, true);
  assert.deepEqual([said(nextMorning, "Contrats terminés"), said(nextMorning, "Contrats en cours"), said(nextMorning, "Contrats à venir")], [[ending.id], [starting.id], []]);
  // The notice counts days on site: it is raised from 60 days before the last day, to 30 days after it.
  const noon = (y, m, d) => Date.UTC(y, m, d, 16);
  assert.deepEqual([lapsing(noon(2026, 11, 2)), !!lapsing(noon(2026, 11, 3)), !!lapsing(noon(2027, 2, 2)), lapsing(noon(2027, 2, 3))], [undefined, true, true, undefined]);
}
console.log("Maintenance notices passed");
