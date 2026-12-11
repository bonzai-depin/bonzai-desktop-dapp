import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import { brief, markSeen } from "../../../src/main/db/repos/gmaoBrief.js";
import { exportClientView } from "../../../src/main/db/repos/gmaoClientPortal.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "brief";
companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } } });
const DAY = 86400000, now = Date.now();
const count = (table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const codes = (b, section) => Object.fromEntries(b.sections[section].map((l) => [l.code, l.count]));

// A team that has nothing yet has nothing to be told.
assert.equal(brief(id).empty, true);

// ── Two clients; each only ever sees its own work ────────────────────────────
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
const late = gmao.createWorkOrder(id, { siteId: north.id, title: "Visite trimestrielle", type: "preventive", preventiveDueAt: now - 10 * DAY });
const soon = gmao.createWorkOrder(id, { siteId: north.id, title: "Visite annuelle", type: "preventive", preventiveDueAt: now + 5 * DAY });
const leak = gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid", clientOiNumber: "OI_000100001", assigneeHuman: "TECHNICIEN-SECRET", description: "NOTE-INTERNE-SECRETE" });
gmao.createWorkOrder(id, { siteId: south.id, title: "PANNE-AUTRE-CLIENT", clientOiNumber: "OI_000200002" });
// The corrective request has been waiting for a slot for three days.
db.prepare("UPDATE gmao_work_orders SET reported_at=?, received_at=? WHERE id=?").run(now - 3 * DAY, now - 3 * DAY, leak.id);

const all = brief(id, { now });
assert.deepEqual(codes(all, "watch"), { preventive_overdue: 1, corrective_unplanned: 1, preventive_next_30_days: 1 });
// Every figure can be opened: the line carries the records it counted.
assert.deepEqual(all.sections.watch[0].refs.map((r) => r.id), [late.id]);
assert.equal(all.sections.watch.find((l) => l.code === "preventive_next_30_days").refs[0].id, soon.id);
// Filtered on a client, the brief counts that client's work only: the other client sees nothing of it.
assert.deepEqual(codes(brief(id, { now, clientId: acme.id }), "watch"), { preventive_overdue: 1, corrective_unplanned: 1, preventive_next_30_days: 1 });
assert.deepEqual(codes(brief(id, { now, clientId: zeta.id }), "watch"), {});
assert.throws(() => brief("other-team", { clientId: acme.id }));

// The client's own page: its brief is made of its allow-listed work and nothing else.
const page = exportClientView(id, acme.id);
assert.deepEqual(Object.fromEntries(page.brief.lines.map((l) => [l.code, l.count])), { waiting: 0, overdue: 1, planned: 1, ongoing: 0, done: 0 });
assert.deepEqual([page.brief.open.total, page.brief.open.preventive, page.brief.open.corrective], [3, 2, 1]);
assert.match(page.brief.sentence, /3 intervention\(s\) ouverte\(s\) : 1 corrective\(s\), 2 préventive\(s\) ; 1 en retard ; 1 prévue/);
assert.match(page.html, /Visite trimestrielle/);
const everything = JSON.stringify(page);
for (const secret of ["TECHNICIEN-SECRET", "NOTE-INTERNE-SECRETE", "PANNE-AUTRE-CLIENT", "ZETA", "SITE SUD", "OI_000200002", "contact@acme.example"])
  assert.ok(!everything.includes(secret), `the client page must not carry ${secret}`);

// ── Proposals are decided by exception, never before the owner says so ───────
function propose(text, actions) {
  const body = text + "\n" + actions.map((a) => JSON.stringify(a.data)).join("\n");
  const s = intake.ingest(id, { name: text, chunks: [body] }), job = intake.claim(id);
  return intake.finish(id, { id: s.id, lease: job.lease, actions: actions.map((a) => ({ confidence: 0.6, ...a, evidence: body })) });
}
const clients = count("gmao_clients");
propose("Liste de clients", ["ALPHA", "BRAVO", "CHARLIE"].map((name) => ({ type: "client", data: { name, email: `info@${name.toLowerCase()}.example`, address: "1 rue Exemple" } })));
propose("Autre client", [{ type: "client", data: { name: "DELTA", email: "info@delta.example", address: "2 rue Exemple" } }]);
// Uncertain proposals wait: nothing was written.
assert.equal(count("gmao_clients"), clients);
const groups = intake.reviewGroups(id);
assert.deepEqual(groups.map((g) => [g.type, g.count, g.held, g.sources.length]), [["client", 4, false, 2]]);
assert.ok(groups[0].samples.length === 4 && groups[0].samples[0].evidence.includes("ALPHA"));
const told = brief(id, { now: Date.now() });
// The four open orders without a slot are also laid out as a proposed week: one more decision, counted from the same records.
assert.deepEqual(codes(told, "decide"), { proposals_ready: 4, week_proposed: 4 });
assert.equal(codes(told, "arrived").documents_received, 2);
assert.deepEqual(told.sections.decide[0].group.expected, 4);
// Review 25: the group's card lists every item it decides, not only the sample.
assert.deepEqual(told.sections.decide[0].group.items.map((x) => x.actionId).sort(), groups[0].items.map((x) => x.actionId).sort());
assert.equal(told.sections.decide[0].group.items.length, 4);
// One decision for the group — explicit, and only for what the owner was shown.
const key = groups[0].key;
assert.throws(() => intake.decideGroup(id, { key, decision: "apply", expected: 4 }), /Confirm/);
assert.throws(() => intake.decideGroup(id, { key, decision: "apply", confirmed: true, expected: 3 }), /changed since/);
assert.equal(count("gmao_clients"), clients);
const decided = intake.decideGroup(id, { key, decision: "apply", confirmed: true, expected: 4 });
assert.deepEqual([decided.applied, decided.left, decided.groups.length], [4, 0, 0]);
assert.equal(count("gmao_clients"), clients + 4);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='intake.group'").get(id).n, 1);
assert.equal(codes(brief(id, { now: Date.now() }), "decide").proposals_ready, undefined);
assert.throws(() => intake.decideGroup(id, { key, decision: "apply", confirmed: true, expected: 4 }), /Nothing is waiting/);

// What cannot be placed is listed apart with its reason, and is never confirmed in bulk.
propose("Homonyme", [{ type: "client", confidence: 0.99, data: { name: "ECHO" } }]);
const held = intake.reviewGroups(id);
assert.deepEqual(held.map((g) => [g.held, g.count]), [[true, 1]]);
assert.equal(brief(id, { now: Date.now() }).sections.unplaced[0].code, "proposals_held");
assert.throws(() => intake.decideGroup(id, { key: held[0].key, decision: "apply", confirmed: true, expected: 1 }), /one by one/);
// Review 25: a group is dismissed with one reason, kept with each of its rows; there is no dismissal without one.
assert.throws(() => intake.decideGroup(id, { key: held[0].key, decision: "dismiss", reason: "  ", confirmed: true, expected: 1 }), /Give the reason/);
assert.equal(intake.decideGroup(id, { key: held[0].key, decision: "dismiss", reason: "Homonyme déjà connu.", confirmed: true, expected: 1 }).dismissed, 1);
assert.deepEqual(db.prepare("SELECT result, reason FROM company_intake_actions WHERE id=?").get(held[0].samples[0].actionId), { result: null, reason: "Homonyme déjà connu." });

// ── Automatic filing is earned, chosen by the owner, and can be undone ───────
const kindOf = (kind) => intake.autonomy(id).find((k) => k.kind === kind);
// The dismissal above broke the streak: nothing is offered, and it cannot be forced.
assert.deepEqual([kindOf("client").streak, kindOf("client").offered, kindOf("client").enabled], [0, false, false]);
assert.throws(() => intake.setAutonomy(id, { kind: "client", enabled: true, confirmed: true, approvedBy: "Owner" }), /20 confirmations/);
// Work orders, invoices and anything sent out never qualify.
assert.throws(() => intake.setAutonomy(id, { kind: "invoice", enabled: true, confirmed: true, approvedBy: "Owner" }), /always waits/);
assert.throws(() => intake.setAutonomy(id, { kind: "task", enabled: true, confirmed: true, approvedBy: "Owner" }), /always waits/);
const twenty = Array.from({ length: 20 }, (_, i) => ({ type: "client", data: { name: `CLIENT ${i + 1}`, email: `c${i + 1}@clients.example`, address: `${i + 1} rue Exemple` } }));
propose("Vingt clients", twenty);
const batch = intake.reviewGroups(id)[0];
intake.decideGroup(id, { key: batch.key, decision: "apply", confirmed: true, expected: 20 });
assert.deepEqual([kindOf("client").streak, kindOf("client").offered], [20, true]);
assert.equal(brief(id, { now: Date.now() }).sections.decide.find((l) => l.code === "autonomy_offered").autonomy.kind, "client");
// Offered is not enabled: the next uncertain proposal still waits.
let waiting = propose("Encore un", [{ type: "client", data: { name: "FOXTROT", email: "info@foxtrot.example", address: "3 rue Exemple" } }]);
assert.equal(waiting.actions[0].status, "review");
intake.decideGroup(id, { key: intake.reviewGroups(id)[0].key, decision: "apply", confirmed: true, expected: 1 });
assert.throws(() => intake.setAutonomy(id, { kind: "client", enabled: true }), /Name who approves/);
intake.setAutonomy(id, { kind: "client", enabled: true, confirmed: true, approvedBy: "Owner" });
assert.equal(kindOf("client").enabled, true);
// From now on that kind is filed at once; a row that cannot be placed still waits.
const golf = propose("Client suivant", [{ type: "client", data: { name: "GOLF", email: "info@golf.example", address: "4 rue Exemple" } }]);
assert.deepEqual([golf.actions[0].status, golf.actions[0].decision], ["applied", "auto"]);
assert.equal(propose("Sans coordonnées", [{ type: "client", confidence: 0.99, data: { name: "HOTEL" } }]).actions[0].status, "review");
intake.decideGroup(id, { key: intake.reviewGroups(id)[0].key, decision: "dismiss", reason: "Pas un client.", confirmed: true, expected: 1 });
// A site of an autonomous kind is not concerned: only the kind that was turned on.
const filedLine = brief(id, { now: Date.now() }).sections.done.find((l) => l.code === "auto_filed");
assert.deepEqual([filedLine.count, filedLine.refs[0].label], [1, "GOLF"]);
// A restored copy shows nothing as filed without asking: that filing was the original's.
const copy = portability.importBundle(portability.exportBundle(id));
assert.deepEqual(intake.autonomy(copy.id).flatMap((k) => k.filed.map((f) => f.title)), []);
assert.equal(brief(copy.id, { now: Date.now() }).sections.done.some((l) => l.code === "auto_filed"), false);
const golfId = golf.actions[0].result[0].id;
// Once the record is in use, it is corrected where it lives, not undone.
const used = gmao.saveSite(id, { name: "SITE GOLF", trigram: "GLF", clientId: golfId });
assert.throws(() => intake.undoAction(id, { actionId: golf.actions[0].id, confirmed: true, decidedBy: "Camille Durand" }), /already in use/);
assert.ok(db.prepare("SELECT 1 FROM gmao_clients WHERE id=?").get(golfId));
db.prepare("DELETE FROM gmao_sites WHERE id=?").run(used.id);
assert.throws(() => intake.undoAction(id, { actionId: golf.actions[0].id }), /Confirm/);
// It removes a record and ends a permission: a person's act. With no name the record stays, filed, and the
// permission stands. (An undo by nobody left the log saying nobody removed the client and nobody ended the filing.)
for (const nobody of [undefined, "", "   "]) assert.throws(() => intake.undoAction(id, { actionId: golf.actions[0].id, confirmed: true, decidedBy: nobody }), /Name who approves this/);
assert.ok(db.prepare("SELECT 1 FROM gmao_clients WHERE id=?").get(golfId));
assert.deepEqual([intake.readSource(id, { id: golf.id }).actions[0].status, kindOf("client").enabled], ["applied", true]);
const undone = intake.undoAction(id, { actionId: golf.actions[0].id, confirmed: true, decidedBy: "  Camille Durand " });
assert.equal(db.prepare("SELECT 1 FROM gmao_clients WHERE id=?").get(golfId), undefined);
assert.deepEqual(db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action='intake.undo'").all(id).map((e) => JSON.parse(e.extra).approvedBy), ["Camille Durand"]);
// The proposal is back with the owner, and automatic filing is off for that kind until earned again.
assert.equal(intake.readSource(id, { id: golf.id }).actions[0].status, "review");
assert.deepEqual([undone.autonomy.find((k) => k.kind === "client").enabled, kindOf("client").streak], [false, 0]);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action IN ('intake.autonomy','intake.undo')").get(id).n, 2);
// A confirmed record is not an automatic filing: it cannot be undone from here.
assert.throws(() => intake.undoAction(id, { actionId: waiting.actions[0].id, confirmed: true, decidedBy: "Camille Durand" }), /Only an automatic filing/);
// Review 32, item 10: the undone proposal set aside, then brought back, is back as it stood: undone. The owner's undo
// still breaks the streak, so filing that kind without asking is not offered again on the strength of older decisions.
{
  const undoneRow = () => db.prepare("SELECT status, decision, decided_at, undone_at FROM company_intake_actions WHERE id=?").get(golf.actions[0].id);
  const before = undoneRow();
  let row = intake.readSource(id, { id: golf.id }).actions[0];
  intake.review(id, { actionId: row.id, revision: row.revision, decision: "dismiss" });
  row = intake.readSource(id, { id: golf.id }).actions[0];
  intake.restoreDismissed(id, { actionId: row.id, revision: row.revision });
  assert.deepEqual(undoneRow(), { ...before, status: "review" });
  assert.equal(kindOf("client").streak, 0);
}

// ── Work orders: earned the same way, from routed mail only, and taken back whole ──
const [route] = automation.saveMailRoute(id, { conditions: { senderDomain: "acme.example" }, outcome: { action: "import", documentType: "request" } });
function request(title, { routed = true, confidence = 0.8, ...extra } = {}) {
  const body = `${title}\nSITE NORD`;
  const s = intake.ingest(id, { name: title, chunks: [body], channel: "email", ...(routed ? { route: { id: route.id, documentType: "request" } } : {}) }), job = intake.claim(id);
  return intake.finish(id, { id: s.id, lease: job.lease, actions: [{ type: "work_order", confidence, evidence: body, data: { site: "SITE NORD", title, ...extra } }] });
}
const ordersNow = () => count("gmao_work_orders");
assert.throws(() => intake.setAutonomy(id, { kind: "work_order", enabled: true, confirmed: true, approvedBy: "Owner" }), /20 confirmations/);
for (let i = 1; i <= 20; i++) {
  assert.equal(request(`Demande de dépannage numéro ${i}`).actions[0].status, "review");
  const g = intake.reviewGroups(id).find((x) => x.type === "work_order");
  intake.decideGroup(id, { key: g.key, decision: "apply", confirmed: true, expected: 1 });
}
assert.equal(kindOf("work_order").offered, true);
// A restored copy says none of these work orders as filed here: the original filed them, and the copy keeps them as history.
const filedCodes = (company) => brief(company, { now: Date.now() }).sections.done.filter((l) => /^filed_/.test(l.code)).map((l) => l.code);
assert.deepEqual(filedCodes(id), ["filed_corrective"]);
const restored = portability.importBundle(portability.exportBundle(id));
const copiedFilings = db.prepare("SELECT result, created_at FROM company_intake_actions WHERE company_id=? AND status='applied' AND result IS NOT NULL").all(restored.id);
const copiedOrders = copiedFilings.flatMap((r) => [].concat(JSON.parse(r.result) || [])).filter((x) => x?.type === "work_order").map((x) => x.id);
assert.ok(copiedOrders.length >= 20 && copiedOrders.every((o) => db.prepare("SELECT 1 FROM gmao_work_orders WHERE company_id=? AND id=?").get(restored.id, o)), "the copy keeps the filings, on its own work orders");
assert.ok(copiedFilings.every((r) => r.created_at >= Date.now() - DAY), "within the brief's window");
assert.deepEqual(filedCodes(restored.id), []);
intake.setAutonomy(id, { kind: "work_order", enabled: true, confirmed: true, approvedBy: "Owner" });
const dismissWaiting = () => { const g = intake.reviewGroups(id).find((x) => x.type === "work_order"); intake.decideGroup(id, { key: g.key, decision: "dismiss", reason: "Déjà traité.", confirmed: true, expected: g.count }); };
// Not through a route of the owner's, read with less assurance, or already past "reported" (which
// would prepare a notice to the client): each still waits.
const baseOrders = ordersNow();
for (const [title, options] of [["Demande hors règle de tri", { routed: false }], ["Demande lue avec peu d’assurance", { confidence: 0.6 }], ["Demande déjà qualifiée", { status: "triaged" }]])
  assert.equal(request(title, options).actions[0].status, "review", title);
assert.equal(ordersNow(), baseOrders);
// Switching the permission off is a person's act like granting it: no name, and it stands; named, the log says who.
for (const nobody of [undefined, "", "   "]) assert.throws(() => intake.setAutonomy(id, { kind: "work_order", enabled: false, approvedBy: nobody }), /Name who approves this/);
assert.equal(kindOf("work_order").enabled, true);
intake.setAutonomy(id, { kind: "work_order", enabled: false, approvedBy: "  Camille Durand " });
assert.equal(kindOf("work_order").enabled, false);
assert.deepEqual(db.prepare("SELECT status, extra FROM audit_entries WHERE company_id=? AND action='intake.autonomy' AND note='work_order' ORDER BY seq").all(id).map((e) => [e.status, JSON.parse(e.extra).approvedBy]).at(-1), ["disabled", "Camille Durand"]);
dismissWaiting();
db.prepare("INSERT INTO gmao_autonomy(company_id,kind,enabled_at,enabled_by) VALUES(?,?,?,?)").run(id, "work_order", Date.now(), "Owner");
// A route the owner removed or disabled no longer vouches for a message.
const [, spare] = automation.saveMailRoute(id, { conditions: { senderDomain: "zeta.example" }, outcome: { action: "import", documentType: "request" } });
automation.removeMailRoute(id, { id: spare.id, confirmed: true, decidedBy: "Owner" });
const orphan = intake.ingest(id, { name: "Demande d’une règle supprimée", chunks: ["Demande d’une règle supprimée\nSITE NORD"], channel: "email", route: { id: spare.id, documentType: "request" } });
assert.equal(intake.finish(id, { id: orphan.id, lease: intake.claim(id).lease, actions: [{ type: "work_order", confidence: 0.8, evidence: "Demande d’une règle supprimée\nSITE NORD", data: { site: "SITE NORD", title: "Demande d’une règle supprimée" } }] }).actions[0].status, "review");
db.prepare("DELETE FROM gmao_autonomy WHERE company_id=? AND kind='work_order'").run(id); dismissWaiting();
db.prepare("INSERT INTO gmao_autonomy(company_id,kind,enabled_at,enabled_by) VALUES(?,?,?,?)").run(id, "work_order", Date.now(), "Owner");
const beforeOrders = ordersNow(), beforeOutbox = count("gmao_outbox"), beforeNotices = count("gmao_customer_notifications");
const filed = request("Climatisation en panne salle serveur");
assert.deepEqual([filed.actions[0].status, filed.actions[0].decision, ordersNow()], ["applied", "auto", beforeOrders + 1]);
// Filing a request tells the client nothing.
assert.deepEqual([count("gmao_outbox"), count("gmao_customer_notifications")], [beforeOutbox, beforeNotices]);
const filedOrder = filed.actions[0].result.find((r) => r.type === "work_order").id;
// Once someone acted on it, it is corrected where it lives.
const second = request("Fuite sur réseau eau glacée");
const secondOrder = second.actions[0].result.find((r) => r.type === "work_order").id;
gmao.transitionWorkOrder(id, secondOrder, "triaged", { notifyCustomer: false });
assert.throws(() => intake.undoAction(id, { actionId: second.actions[0].id, confirmed: true, decidedBy: "Camille Durand" }), /already in use/);
assert.ok(db.prepare("SELECT 1 FROM gmao_work_orders WHERE id=?").get(secondOrder));
// Untouched, it is taken back whole: no order, no planner task, no deadline exception, no notice.
intake.undoAction(id, { actionId: filed.actions[0].id, confirmed: true, decidedBy: "Camille Durand" });
assert.equal(db.prepare("SELECT 1 FROM gmao_work_orders WHERE id=?").get(filedOrder), undefined);
assert.deepEqual([ordersNow(), count("gmao_outbox"), count("gmao_customer_notifications")], [beforeOrders + 1, beforeOutbox, beforeNotices]);
assert.equal(db.prepare("SELECT count(*) n FROM issues WHERE company_id=? AND EXISTS (SELECT 1 FROM json_each(issues.labels) WHERE value=?)").get(id, `intake-followup:work_order:${filedOrder}`).n, 0);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_exceptions WHERE work_order_id=?").get(filedOrder).n, 0);
assert.deepEqual([intake.readSource(id, { id: filed.id }).actions[0].status, kindOf("work_order").enabled], ["review", false]);
dismissWaiting();

// ── "Since you last looked", and nothing hidden silently ─────────────────────
const t0 = Date.now();
// Never looked, or looked a moment ago: the window is the last 24 hours.
assert.equal(brief(id, { now: t0 }).since, t0 - DAY);
markSeen(id, t0 - 3 * DAY);
// Back after a long weekend: the brief reaches to the last look, not only to yesterday.
assert.equal(brief(id, { now: t0 }).since, t0 - 3 * DAY);
markSeen(id, t0 - 90 * DAY);
assert.equal(brief(id, { now: t0 }).since, t0 - 30 * DAY);
const filtered = brief(id, { now: t0, clientId: acme.id });
assert.equal(filtered.sections.arrived.length, 0);
assert.ok(filtered.hidden.documents > 0 && filtered.hidden.proposals > 0, JSON.stringify(filtered.hidden));
assert.equal(brief(id, { now: t0 }).hidden, null);
console.log("Maintenance brief passed");
