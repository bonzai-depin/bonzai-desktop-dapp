import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as noticed from "../../../src/main/db/repos/gmaoNotices.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { deviceZone } from "../../../src/shared/proposalDay.js";
import { companyZone, workOrderZone } from "../../../src/main/db/repos/companyZone.js";

const { db } = get();
const id = "history";
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
const HOUR = 3600000, DAY = 24 * HOUR, now = new Date(2026, 10, 18, 10).getTime(); // a Wednesday morning
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
const t = Date.now();
db.prepare("INSERT INTO gmao_assets(id,company_id,site_id,asset_code,equipment_type,created_at,updated_at) VALUES('cta',?,?,'CTA-01','Centrale de traitement d’air',?,?)").run(id, north.id, t, t);
const make = (site, title, fields = {}) => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, title });
  const set = { reported_at: now - 10 * DAY, received_at: now - 10 * DAY, ...fields };
  db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(set).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(set), o.id);
  return o;
};
const found = (clientId = null) => Object.fromEntries(noticed.notices(id, { now, clientId }).filter((n) => ["repeat_failures", "deadline_drift", "late_acknowledgements"].includes(n.code)).map((n) => [n.code, n]));
// With no history there is nothing to find.
assert.deepEqual(found(), {});

// ── The same machine failed three times in six months ────────────────────────
const closed = (days, ackHours) => ({ status: "completed", received_at: now - days * DAY, reported_at: now - days * DAY, acknowledged_at: now - days * DAY + ackHours * HOUR, completed_at: now - days * DAY + 2 * DAY, asset_id: "cta" });
const f1 = make(north, "Courroie cassée", closed(20, 30)), f2 = make(north, "Fuite sur batterie", closed(60, 9)), f3 = make(north, "Moteur en défaut", closed(150, 26));
make(north, "Ancienne panne", closed(300, 1));
let n = found();
assert.deepEqual(n.repeat_failures.refs.map((r) => [r.type, r.name, r.count, r.days, r.onSite, r.orders.map((o) => o.id)]), [["repeat", "CTA-01", 3, 180, false, [f1.id, f2.id, f3.id]]]);

// ── Late against the owner's own instruction, and only then ──────────────────
assert.equal(n.late_acknowledgements, undefined); // no instruction: nothing to be late against
const [policy] = automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 4 }, clientId: acme.id, approvedBy: "Owner", confirmed: true });
n = found();
// Two of the three failures above were acknowledged within ninety days and late; one more makes a habit.
assert.equal(n.late_acknowledgements, undefined);
const f4 = make(north, "Bruit anormal", { ...closed(5, 12), asset_id: null });
n = found();
const late = n.late_acknowledgements.refs[0];
assert.deepEqual([late.type, late.label, late.late, late.total, late.hours, late.days, late.acting, late.policy.id, late.orders.map((o) => o.id)], ["late_ack", "ACME", 3, 3, 4, 90, false, policy.id, [f4.id, f1.id, f2.id]]);
// ZETA has the same lateness and no instruction: it is not reported.
for (const d of [3, 6, 9]) make(south, `Panne ${d}`, { status: "completed", received_at: now - d * DAY, reported_at: now - d * DAY, acknowledged_at: now - d * DAY + 40 * HOUR });
assert.deepEqual(found().late_acknowledgements.refs.map((r) => r.label), ["ACME"]);

// ── A deadline tomorrow with no visit before it ──────────────────────────────
const drift = make(north, "Groupe froid à l’arrêt", { received_at: now - 2 * HOUR, reported_at: now - 2 * HOUR, intervention_due_at: now + 30 * HOUR });
const planned = make(north, "Vanne bloquée", { received_at: now - 2 * HOUR, reported_at: now - 2 * HOUR, intervention_due_at: now + 30 * HOUR, scheduled_at: now + 20 * HOUR });
const tooLate = make(south, "Thermostat", { received_at: now - 2 * HOUR, reported_at: now - 2 * HOUR, intervention_due_at: now + 5 * HOUR });
n = found();
const tomorrowNine = new Date(2026, 10, 19, 9).getTime();
assert.deepEqual(n.deadline_drift.refs.map((r) => [r.id, r.type, r.hoursLeft, r.planned, r.slot]), [[tooLate.id, "drift", 5, null, null], [drift.id, "drift", 30, null, tomorrowNine]]);
assert.ok(!n.deadline_drift.refs.some((r) => r.id === planned.id));
// Finding changes nothing: no slot was set, no notice prepared.
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(drift.id).scheduled_at, null);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n, 0);

// ── One client's view holds only that client's history ───────────────────────
const zetaView = found(zeta.id);
assert.deepEqual([Object.keys(zetaView), zetaView.deadline_drift.refs.map((r) => r.id)], [["deadline_drift"], [tooLate.id]]);
// The brief carries them among the points to watch, counted from those records.
const watch = Object.fromEntries(brief(id, { now }).sections.watch.map((l) => [l.code, l.count]));
assert.deepEqual([watch.repeat_failures, watch.deadline_drift, watch.late_acknowledgements], [1, 2, 1]);
// Once the instruction prepares the acknowledgements, the finding says so instead of offering it again.
automation.savePolicy(id, { id: policy.id, rule: "acknowledge_within", params: { hours: 4, act: true }, clientId: acme.id, approvedBy: "Owner", confirmed: true });
assert.equal(found().late_acknowledgements.refs[0].acting, true);

// ── Review 25: the slot offered is decided on the approval card, in main ─────
// Set aside with the owner's reason (none without one): it is not offered again for that work order, and nothing is
// planned. Fixed: the work order takes that slot, and the client is told nothing.
const fix = (input, order = drift, at = now) => noticed.decideDriftSlot(id, { workOrderId: order.id, slot: tomorrowNine, confirmed: true, decidedBy: "Owner", ...input }, gmao.updateWorkOrder, { now: at });
assert.throws(() => fix({ decision: "dismiss" }), /Give the reason/);
assert.throws(() => fix({ decision: "accept", decidedBy: "" }), /Name who decides/);
// Review 28, item 7: only the slot offered is fixed, by the day rule every proposal follows.
assert.throws(() => fix({ decision: "accept", slot: tomorrowNine + HOUR }), /no longer offered/, "a slot changed off the brief");
assert.throws(() => fix({ decision: "accept", slot: now - 2 * DAY }), /Choose a slot in the future/);
assert.throws(() => fix({ decision: "accept", slot: now + 400 * DAY }), /within a year/);
assert.throws(() => fix({ decision: "accept" }, drift, tomorrowNine + 2 * DAY), /Choose a slot in the future/, "a slot offered once is past two days on");
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(drift.id).scheduled_at, null);
assert.deepEqual(fix({ decision: "dismiss", reason: "Le client ferme jeudi." }), { setAside: true });
assert.equal(found().deadline_drift.refs.find((r) => r.id === drift.id).slot, null, "a slot set aside is not offered again");
assert.deepEqual(JSON.parse(db.prepare("SELECT result FROM gmao_actions WHERE company_id=? AND kind='drift_slot'").get(id).result), { reason: "Le client ferme jeudi." });
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(drift.id).scheduled_at, null);
// A slot set aside is no longer offered: it cannot be fixed afterwards. Another work order's offered slot can.
assert.throws(() => fix({ decision: "accept" }), /no longer offered/);
const drift2 = make(north, "Pompe de relevage en défaut", { received_at: now - HOUR, reported_at: now - HOUR, intervention_due_at: now + 30 * HOUR });
const offered = found().deadline_drift.refs.find((r) => r.id === drift2.id).slot;
assert.ok(Number.isFinite(offered));
fix({ decision: "accept", slot: offered }, drift2);
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(drift2.id).scheduled_at, offered);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n, 0, "the client is told nothing");
// ── Review 30, item 14: a slot is still to come by the clock, in the zone its offer carries ──────────────
// A visit earlier today is no remedy now: main refuses it before anything else, though the day is today.
assert.throws(() => fix({ decision: "accept", slot: now - HOUR }), /Choose a slot in the future/);
assert.throws(() => fix({ decision: "accept" }, drift, tomorrowNine + HOUR), /Choose a slot in the future/, "the slot's hour has passed, the same day");
// The zone the offer carries, which the card applies as main does: the contract's when it names one, else the
// company's charter's, else UTC. The card never reads the device's.
const drift3 = make(south, "Groupe froid en défaut", { received_at: now - HOUR, reported_at: now - HOUR, intervention_due_at: now + 30 * HOUR });
const zone = () => found().deadline_drift.refs.find((r) => r.id === drift3.id).timeZone;
// Review 32: a contract made with no zone named takes the company's, and for a company that keeps none (this one was
// written straight into the database), this device's, written on the contract where the owner sees it. Never a silent UTC.
const contractZone = (companyId) => db.prepare("SELECT timezone FROM gmao_contracts WHERE company_id=?").get(companyId).timezone;
assert.equal(contractZone(id), deviceZone() || "UTC");
assert.equal(zone(), deviceZone() || "UTC", "the contract's zone, as it was made");
// A contract that names UTC is read in UTC, whatever the company keeps: before, "UTC" was read as none named.
const charter = JSON.parse(db.prepare("SELECT charter FROM companies WHERE id=?").get(id).charter);
db.prepare("UPDATE companies SET charter=? WHERE id=?").run(JSON.stringify({ ...charter, experience: { ...charter.experience, timezone: "Europe/Paris" } }), id);
db.prepare("UPDATE gmao_contracts SET timezone='UTC' WHERE company_id=?").run(id);
assert.equal(zone(), "UTC", "a contract that names UTC");
// Review 48. The view's date-time fields read the clock main reads: the snapshot carries, with each site and work
// order, the zone workOrderZone gives it, and the company's own for a record not made yet. A time typed for a visit
// is then read on the clock the visit is judged by, wherever the device is.
const stamped = (why, orders, company = "Europe/Paris") => {
  const s = gmao.snapshot(id, now);
  assert.equal(s.timeZone, company, `${why}: the company's own`);
  assert.equal(s.timeZone, companyZone(id));
  assert.ok(s.workOrders.length > 3 && s.sites.length === 2);
  for (const w of s.workOrders) { assert.equal(w.timeZone, orders, `${why}: ${w.title}`); assert.equal(w.timeZone, workOrderZone(id, w.id), w.title); }
  for (const site of s.sites) assert.equal(site.timeZone, orders, `${why}: ${site.name}`);
};
stamped("a contract that names UTC", "UTC");
// A name that is no zone is none named: the company's applies.
db.prepare("UPDATE gmao_contracts SET timezone='Nowhere/Land' WHERE company_id=?").run(id);
assert.equal(zone(), "Europe/Paris", "the company's zone, its contract naming none");
stamped("a contract naming no zone", "Europe/Paris");
db.prepare("UPDATE gmao_contracts SET timezone='America/Martinique' WHERE company_id=?").run(id);
assert.equal(zone(), "America/Martinique", "the contract's zone first");
stamped("the contract's zone first", "America/Martinique");
{
  // A work order that names no contract reads its site's, and one whose site names none either, the company's.
  const of = (orderId) => gmao.snapshot(id, now).workOrders.find((w) => w.id === orderId).timeZone;
  const held = db.prepare("SELECT contract_id FROM gmao_work_orders WHERE id=?").get(drift3.id).contract_id;
  db.prepare("UPDATE gmao_work_orders SET contract_id=NULL WHERE id=?").run(drift3.id);
  assert.equal(of(drift3.id), "America/Martinique", "its site's contract");
  db.prepare("UPDATE gmao_sites SET contract_id=NULL WHERE id=?").run(south.id);
  assert.equal(of(drift3.id), "Europe/Paris", "neither names a contract: the company's");
  assert.equal(of(drift3.id), workOrderZone(id, drift3.id));
  assert.equal(gmao.snapshot(id, now).sites.find((s) => s.id === south.id).timeZone, "Europe/Paris");
  assert.equal(gmao.snapshot(id, now).sites.find((s) => s.id === north.id).timeZone, "America/Martinique");
  db.prepare("UPDATE gmao_sites SET contract_id=? WHERE id=?").run(held, south.id);
  db.prepare("UPDATE gmao_work_orders SET contract_id=? WHERE id=?").run(held, drift3.id);
  stamped("put back", "America/Martinique");
}
// A company that keeps a zone gives it to the contract made for it, not this device's or UTC.
companies.save({ ...makeCharter({ name: "Froid Pacifique", mission: "Maintain client sites" }), id: "kiritimati", status: "active", experience: { timezone: "Pacific/Kiritimati" } });
gmao.saveSite("kiritimati", { name: "SITE EST", trigram: "EST", clientId: ops.saveClient("kiritimati", { name: "OCÉAN", email: "contact@ocean.example" }).id });
assert.equal(contractZone("kiritimati"), "Pacific/Kiritimati");
assert.equal(brief(id, { now }).sections.watch.find((l) => l.code === "deadline_drift").refs.find((r) => r.id === drift3.id).timeZone, "America/Martinique", "the brief carries it to the card");
console.log("Maintenance history passed");
