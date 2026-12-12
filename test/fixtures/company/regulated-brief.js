import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as cases from "../../../src/main/db/repos/gmaoCasework.js";
import * as forms from "../../../src/main/db/repos/gmaoFluidForms.js";
import * as attestations from "../../../src/main/db/repos/gmaoAttestations.js";
import * as regulated from "../../../src/main/db/repos/gmaoRegulated.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { readableBrief } from "../../../src/shared/briefShape.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { dateIn, noonOf } from "../../../src/shared/proposalDay.js";

// The owner learns from the brief what the regulated outputs owe, read from the team's own records: a two-year
// maintenance that is late or falls due, an attestation still to hand over, a leak check past what its plate asks,
// and the figures the team lacks to tell. A due maintenance becomes a work order only on the owner's click, under
// their name; nothing is sent, declared or scheduled.
const { db } = get();
const id = "regulated", DAY = 86400000;
for (const [team, name] of [[id, "Atelier Froid"], ["regulated-other", "Autre"]]) companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: team, name, status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME" }), beta = ops.saveClient(id, { name: "BETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id }), south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: beta.id });
// The team's sites are in Martinique, four hours behind UTC: a day that starts at UTC midnight is the evening
// before there, so every day here is read on the sites' clock, as the product reads it. It is read from noon today
// on that clock: a number of days before or after it is then the same calendar day however clocks change.
gmao.bootstrap(id);
db.prepare("UPDATE gmao_contracts SET timezone='America/Martinique' WHERE company_id=?").run(id);
const zone = attestations.standing(id).zone, today = dateIn(Date.now(), zone), now = noonOf(today, zone), dayOf = (ms) => dateIn(ms, zone);
assert.deepEqual([zone, attestations.standing(id, { now }).today], ["America/Martinique", today]);
const asset = (site, assetCode, equipmentType, powerKw) => gmao.saveAsset(id, { siteId: site.id, assetCode, equipmentType, powerKw });
const late = asset(north, "NRD-001", "Pompe à chaleur", 12), soon = asset(north, "NRD-002", "Rooftop", 35), never = asset(south, "SUD-001", "Split", 8), fresh = asset(north, "NRD-003", "Climatiseur", 10);
const archive = asset(north, "NRD-004", "Climatiseur", 10), cold = asset(south, "SUD-002", "Groupe froid", null), door = asset(south, "SUD-003", "Porte automatique", null), big = asset(north, "NRD-005", "Groupe d’eau glacée", 120);
// A visit carried out through the product: its work order existed before it was completed. One filed afterwards
// from an archive is written now for a day long past.
let n = 0;
const visit = (a, site, daysAgo, { archived = false } = {}) => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, assetId: a.id, title: `Entretien ${a.assetCode}`, type: "preventive", preventiveDueAt: now - 900 * DAY + ++n * DAY });
  const completed = now - daysAgo * DAY;
  db.prepare("UPDATE gmao_work_orders SET status='completed', completed_at=?, created_at=?, assignee_human='A. Martin', result=? WHERE id=?").run(completed, archived ? now : completed - DAY, JSON.stringify({ notes: "Fait." }), o.id);
  return o;
};
const lateVisit = visit(late, north, 760), soonVisit = visit(soon, north, 700), freshVisit = visit(fresh, north, 3), archiveVisit = visit(archive, north, 40, { archived: true });
visit(big, north, 900);
const number = (o) => o.clientOiNumber || o.workOrderNumber;

const lines = (b, section) => Object.fromEntries(b.sections[section].filter((l) => l.refs.some((r) => r.type === "regulated")).map((l) => [l.code, l]));
const said = (l) => l.refs.map((r) => r.label);
let b = brief(id, { now });
assert.ok(Object.values(readableBrief(b).sections).flat().every((l) => !l.unreadable), "every line can be worded");
let decide = lines(b, "decide");
// What is due, each line naming its equipment and site, and the record it is read from.
assert.deepEqual(Object.keys(decide), ["maintenance_overdue", "maintenance_due_soon", "maintenance_unrecorded", "attestations_to_prepare", "attestations_late"]);
assert.deepEqual([said(decide.maintenance_overdue), said(decide.maintenance_due_soon), said(decide.maintenance_unrecorded)], [["NRD-001 · Pompe à chaleur · SITE NORD"], ["NRD-002 · Rooftop · SITE NORD"], ["SUD-001 · Split · SITE SUD"]]);
const overdue = decide.maintenance_overdue.refs[0];
assert.deepEqual([overdue.id, overdue.assetId, overdue.block, overdue.lastDate, overdue.lastOrder, overdue.planned, overdue.dueDate < today], [`maintenance_overdue:${late.id}`, late.id, "attestations", dayOf(now - 760 * DAY), number(lateVisit), null, true]);
assert.deepEqual([decide.maintenance_due_soon.refs[0].lastOrder, decide.maintenance_due_soon.refs[0].dueDate > today], [number(soonVisit), true]);
// The attestation of a visit carried out here three days ago is owed, until the fifteenth day after it.
assert.deepEqual([said(decide.attestations_to_prepare), decide.attestations_to_prepare.refs[0].workOrderId, decide.attestations_to_prepare.refs[0].attestBy], [["NRD-003 · Climatiseur · SITE NORD"], freshVisit.id, dayOf(now + 12 * DAY)]);
// The two older visits were carried out here and never attested here: past their fifteen days, the oldest first.
assert.deepEqual(said(decide.attestations_late), ["NRD-001 · Pompe à chaleur · SITE NORD", "NRD-002 · Rooftop · SITE NORD"]);
assert.ok(!JSON.stringify(decide).includes(archive.id) && !JSON.stringify(decide).includes(archiveVisit.id), "a visit filed from an archive is not chased");
assert.ok(!JSON.stringify(b.sections).includes(big.id), "120 kW is outside the rule");
assert.deepEqual(lines(b, "watch"), {}, "no plate on record: nothing is said of leak checks");

// ── Leak checks: read from the plate; an equipment a fluid record names with no plate is asked for it. ──────
const repair = gmao.createWorkOrder(id, { siteId: south.id, assetId: cold.id, title: "Recherche de fuite" });
const fluid = (assetId, date, data = {}) => cases.saveRecord(id, { workOrderId: repair.id, kind: "fluid", data: { assetId, circuit: "Circuit 1", refrigerant: "R-410A", technician: "A. Martin", date, operation: "leak_test", leakResult: "repaired", followup: "", ...data } });
fluid(cold.id, dayOf(now - 400 * DAY));
b = brief(id, { now });
let complete = lines(b, "decide").regulated_to_complete;
// The cold unit holds refrigerant (a record names it): its plate and its power are asked. The door has no power
// on record either, and nothing shows the rule may cover it: it is not asked.
assert.deepEqual(complete.refs.map((r) => [r.label, r.needs, r.block, r.missing]), [["SUD-002 · Groupe froid · SITE SUD", ["plate", "power"], "fluids", "co2e"]]);
assert.deepEqual(lines(b, "watch"), {}, "still no band: its checks are not judged");
// The block that takes the plate shows the equipment with the figure it lacks.
assert.ok(forms.year(id, {}).thresholds.some((e) => e.assetId === cold.id && e.missing === "co2e"));
forms.saveCharge(id, { assetId: cold.id, fluid: "R-410A", chargeKg: 30, co2eTonnes: 62.6 });
b = brief(id, { now });
// 62.6 t: every 6 months. The last check is 400 days old.
const leak = lines(b, "watch").leak_checks_overdue;
assert.deepEqual(leak.refs.map((r) => [r.label, r.lastDate, r.months, r.block, r.dueDate < today]), [["SUD-002 · Groupe froid · SITE SUD", dayOf(now - 400 * DAY), 6, "fluids", true]]);
assert.deepEqual(lines(b, "decide").regulated_to_complete.refs.map((r) => r.needs), [["power"]], "the plate is on record; the power is still asked");
// A charge added today is no leak check: the check is still late.
fluid(cold.id, today, { operation: "added", quantityKg: 1 });
assert.deepEqual(lines(brief(id, { now }), "watch").leak_checks_overdue.refs.map((r) => r.lastDate), [dayOf(now - 400 * DAY)]);
// A check made last month: nothing is late any more.
fluid(cold.id, dayOf(now - 30 * DAY));
assert.deepEqual(lines(brief(id, { now }), "watch"), {});
// An equipment with its plate and no check on record at all is named as such.
forms.saveCharge(id, { assetId: fresh.id, fluid: "R-32", chargeKg: 12, co2eTonnes: 8.1 });
assert.deepEqual(lines(brief(id, { now }), "watch").leak_checks_overdue.refs.map((r) => [r.label, r.lastDate, r.months]), [["NRD-003 · Climatiseur · SITE NORD", "", 12]]);
fluid(fresh.id, today);
// With no dated record, the year's block still sets the equipment against its threshold, in the current year.
forms.saveCharge("regulated-other", { assetId: gmao.saveAsset("regulated-other", { siteId: gmao.saveSite("regulated-other", { name: "AILLEURS", trigram: "AIL" }).id, assetCode: "AIL-001", equipmentType: "Split" }).id, fluid: "R-32", chargeKg: 2 });
const elsewhere = forms.year("regulated-other", { now });
assert.deepEqual([elsewhere.years, elsewhere.year, elsewhere.thresholds.length, elsewhere.thresholds[0].missing], [[], today.slice(0, 4), 1, "co2e"]);

// ── The power, entered where it is missing: kept on the equipment, and the rule is then read. ───────────────
assert.throws(() => attestations.savePower(id, { assetId: cold.id, powerKw: "beaucoup" }), /power is a number above zero/);
assert.throws(() => attestations.savePower(id, { assetId: cold.id, powerKw: 0 }), /power is a number above zero/);
assert.throws(() => attestations.savePower("regulated-other", { assetId: cold.id, powerKw: 9 }), /Equipment not found in this team/);
assert.deepEqual(attestations.savePower(id, { assetId: cold.id, powerKw: "9,5" }), { saved: true, powerKw: 9.5 });
b = brief(id, { now });
assert.equal(lines(b, "decide").regulated_to_complete, undefined, "nothing left to complete");
// 9.5 kW: inside the range, with no maintenance on record.
assert.deepEqual(said(lines(b, "decide").maintenance_unrecorded), ["SUD-001 · Split · SITE SUD", "SUD-002 · Groupe froid · SITE SUD"]);

// ── "Planifier l'entretien": a work order on the owner's click, under their name. ──────────────────────────
const orders = () => db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n;
const before = orders(), words = { title: "Entretien obligatoire · NRD-001 · Pompe à chaleur", description: "Entretien périodique d’un système de 4 à 70 kW, tous les deux ans." };
assert.throws(() => regulated.plan(id, { assetId: late.id, ...words }, now), /Name who plans this/);
assert.throws(() => regulated.plan(id, { assetId: late.id, plannedBy: "  ", ...words }, now), /Name who plans this/);
assert.throws(() => regulated.plan(id, { assetId: big.id, plannedBy: "Camille Durand", ...words }, now), /Equipment not found/, "outside the rule: nothing to plan");
assert.throws(() => regulated.plan(id, { assetId: door.id, plannedBy: "Camille Durand", ...words }, now), /Equipment not found/, "power unknown: the rule is not established");
assert.throws(() => regulated.plan("regulated-other", { assetId: late.id, plannedBy: "Camille Durand", ...words }, now), /Equipment not found/);
assert.throws(() => regulated.plan(id, { assetId: late.id, plannedBy: "Camille Durand" }, now), /objet de l'OT est obligatoire/, "the work order's words come from the owner's screen");
assert.equal(orders(), before, "a refusal creates nothing");
const made = regulated.plan(id, { assetId: late.id, plannedBy: " Camille Durand ", ...words }, now);
const row = db.prepare("SELECT * FROM gmao_work_orders WHERE id=?").get(made.workOrderId);
assert.deepEqual([made.existing, made.dueDate, row.type, row.status, row.asset_id, row.site_id, row.title, row.scheduled_at, dayOf(row.preventive_due_at), row.source, row.assignee_human],
  [false, overdue.dueDate, "preventive", "reported", late.id, north.id, words.title, null, overdue.dueDate, "regulated_maintenance", null]);
// Its day starts with the day on the sites' clock: 04:00 UTC, not UTC midnight, which is still the eve there.
assert.equal(new Date(row.preventive_due_at).toISOString(), `${overdue.dueDate}T04:00:00.000Z`);
const log = db.prepare("SELECT extra, note FROM audit_entries WHERE company_id=? AND action='gmao.maintenancePlanned'").all(id);
assert.deepEqual([log.length, JSON.parse(log[0].extra).actor, JSON.parse(log[0].extra).workOrderId, log[0].note], [1, "Camille Durand", made.workOrderId, `${made.number} · ${overdue.dueDate}`]);
// A second click creates nothing: the open work order is returned.
assert.deepEqual(regulated.plan(id, { assetId: late.id, plannedBy: "Camille Durand", ...words }, now), { workOrderId: made.workOrderId, number: made.number, existing: true });
assert.equal(orders(), before + 1);
// The brief now names that work order on the late maintenance, and offers nothing more to create.
b = brief(id, { now });
assert.deepEqual(lines(b, "decide").maintenance_overdue.refs[0].planned, { workOrderId: made.workOrderId, order: made.number });
// One not late yet leaves the brief once planned: the team has it in hand.
const second = regulated.plan(id, { assetId: soon.id, plannedBy: "Camille Durand", title: "Entretien obligatoire · NRD-002", description: "" }, now);
assert.equal(dayOf(db.prepare("SELECT preventive_due_at d FROM gmao_work_orders WHERE id=?").get(second.workOrderId).d), decide.maintenance_due_soon.refs[0].dueDate);
assert.equal(lines(brief(id, { now }), "decide").maintenance_due_soon, undefined);
// With no maintenance on record, the work order is due at the end of the notice the brief gives.
const third = regulated.plan(id, { assetId: never.id, plannedBy: "Camille Durand", title: "Entretien obligatoire · SUD-001", description: "" }, now);
assert.equal(third.dueDate, dayOf(now + 60 * DAY));
// Cancelled, the maintenance is proposed again and can be planned again.
db.prepare("UPDATE gmao_work_orders SET status='cancelled' WHERE id=?").run(third.workOrderId);
assert.ok(said(lines(brief(id, { now }), "decide").maintenance_unrecorded).includes("SUD-001 · Split · SITE SUD"));
assert.equal(regulated.plan(id, { assetId: never.id, plannedBy: "Camille Durand", title: "Entretien obligatoire · SUD-001", description: "" }, now).existing, false);

// ── An attestation prepared here is no longer owed. ───────────────────────────────────────────────────────
attestations.logPrepared(id, { order: number(freshVisit), assetId: fresh.id, workOrderId: freshVisit.id, by: "Camille Durand" });
assert.equal(lines(brief(id, { now }), "decide").attestations_to_prepare, undefined);

// ── Under a client's filter, only that client's sites. ────────────────────────────────────────────────────
const forBeta = brief(id, { now, clientId: beta.id });
assert.ok(Object.values({ ...lines(forBeta, "decide"), ...lines(forBeta, "watch") }).flatMap((l) => l.refs).every((r) => r.site === "SITE SUD"));
assert.ok(lines(brief(id, { now, clientId: acme.id }), "decide").maintenance_overdue.refs.every((r) => r.site === "SITE NORD"));
// Another team sees none of it.
assert.deepEqual([lines(brief("regulated-other", { now }), "decide").maintenance_overdue, regulated.due("regulated-other", { now }).lines.maintenance_overdue], [undefined, []]);

// ── Nothing was sent, scheduled or declared by any of this. ───────────────────────────────────────────────
assert.deepEqual([db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND scheduled_at IS NOT NULL").get(id).n], [0, 0]);
console.log("Regulated brief passed");
