import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as attestations from "../../../src/main/db/repos/gmaoAttestations.js";
import { ATTESTATION_WORDS } from "../../../src/shared/maintenanceAttestation.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// The owner owes the client an attestation after each two-year maintenance. The team prepares it from the last
// completed preventive work order of the equipment: what it says must be what that dossier holds, an equipment
// with no completed maintenance must be named and not passed for maintained, and preparing it sends nothing.
const { db } = get();
const id = "attest", DAY = 86400000, at = (day, hour = 10) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
for (const [team, name] of [[id, "Atelier Froid"], ["attest-other", "Autre"]]) companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: team, name, status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", address: "5 avenue Exemple, 13000 Marseille" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id, address: "12 rue des Ateliers", commune: "Lille" }), south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD" });
const asset = (site, assetCode, equipmentType, powerKw, more = {}) => gmao.saveAsset(id, { siteId: site.id, assetCode, equipmentType, powerKw, ...more });
const pac = asset(north, "NRD-001", "Pompe à chaleur", 12, { brand: "Marque", modelReference: "PAC-12", serialNumber: "SN-0042", buildingName: "Bâtiment A", location: "Toiture" }), roof = asset(north, "NRD-002", "Rooftop", 35), split = asset(south, "SUD-001", "Split", 8);
const unknown = asset(south, "SUD-002", "Climatiseur", null), big = asset(north, "NRD-003", "Groupe d’eau glacée", 120);
// A work order as the product leaves it once completed (or not).
let planned = 0;
const order = (a, site, title, fields = {}, extra = {}) => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, assetId: a.id, title, type: "preventive", ...(extra.type === "corrective" ? {} : { preventiveDueAt: at("2023-01-01") + ++planned * DAY }), ...extra });
  db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(fields).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(fields), o.id);
  return o;
};
const done = (day, technician, notes, hour) => ({ status: "completed", completed_at: at(day, hour), assignee_human: technician, result: JSON.stringify({ notes, photoRefs: [] }) });
const old = order(pac, north, "Entretien 2023", done("2023-05-10", "B. Leroy", "Filtres changés."));
const last = order(pac, north, "Entretien 2025", done("2025-03-12", "A. Martin", "Nettoyage des échangeurs. Pressions relevées : conformes."));
const stale = order(roof, north, "Entretien 2024", done("2024-06-01", "A. Martin", "Courroies remplacées."));
const blind = order(unknown, south, "Entretien", done("2026-01-15", "", ""));
// None of these is a completed maintenance: still open, cancelled, a repair, a visit on no equipment.
order(split, south, "Entretien en cours", { status: "on_site" });
order(split, south, "Entretien annulé", { status: "cancelled", completed_at: at("2026-02-01") });
order(split, south, "Dépannage", done("2026-03-01", "A. Martin", "Carte remplacée."), { type: "corrective" });
db.prepare("UPDATE gmao_work_orders SET asset_id=NULL WHERE id=?").run(order(split, south, "Visite du site", done("2026-04-01", "A. Martin", "Tour du site.")).id);

const now = at("2026-12-12");
const s = attestations.standing(id, { now });
assert.equal(s.today, "2026-12-12");
// Listed: what the rule may cover (4 to 70 kW, or no power on record). The 120 kW group is not.
assert.deepEqual(s.rows.map((r) => [r.site, r.equipment, r.powerKw, r.scope, r.last?.workOrderId || null, r.last?.date || null, r.dueDate, r.late]), [
  ["SITE NORD", "NRD-001 · Pompe à chaleur · Marque · PAC-12 · n° SN-0042", 12, "in", last.id, "2025-03-12", "2027-03-12", false],
  ["SITE NORD", "NRD-002 · Rooftop", 35, "in", stale.id, "2024-06-01", "2026-06-01", true],
  // No completed maintenance on record: named, with no date and no "up to date".
  ["SITE SUD", "SUD-001 · Split", 8, "in", null, null, "", null],
  // No power on record: listed apart, not taken as inside or outside the rule.
  ["SITE SUD", "SUD-002 · Climatiseur", null, "unknown", blind.id, "2026-01-15", "2028-01-15", false],
]);
const row = s.rows[0];
assert.deepEqual([row.client, row.clientAddress, row.last.order, row.last.technician, row.last.notes, row.earlier], ["ACME", "5 avenue Exemple, 13000 Marseille", last.clientOiNumber || last.workOrderNumber, "A. Martin", "Nettoyage des échangeurs. Pressions relevées : conformes.", [{ workOrderId: old.id, order: old.clientOiNumber || old.workOrderNumber, date: "2023-05-10" }]]);
// The items of the attestation the dossier holds: where the system is, what it is, and the day it is owed by.
assert.deepEqual([row.siteAddress, row.room, row.brand, row.model, row.serial, row.attestBy, row.prepared], ["12 rue des Ateliers, Lille", "Bâtiment A, Toiture", "Marque", "PAC-12", "SN-0042", "2025-03-27", null]);
assert.deepEqual([s.rows[2].client, s.rows[2].siteAddress, s.rows[2].room, s.rows[2].brand, s.rows[2].attestBy, s.rows[2].earlier], ["", "", "", "", "", []]);
// The day is the site's: a visit ended at 23:30 in Paris on the 12th is the 12th, though UTC reads 22:30.
db.prepare("UPDATE gmao_work_orders SET completed_at=? WHERE id=?").run(Date.parse("2025-03-12T22:30:00Z"), last.id);
assert.equal(attestations.standing(id, { now }).rows[0].last.date, "2025-03-12");
db.prepare("UPDATE gmao_work_orders SET completed_at=? WHERE id=?").run(Date.parse("2025-03-12T23:30:00Z"), last.id);
assert.equal(attestations.standing(id, { now }).rows[0].last.date, "2025-03-13", "00:30 in Paris is the next day");
db.prepare("UPDATE gmao_work_orders SET completed_at=? WHERE id=?").run(at("2025-03-12"), last.id);
// Another team reads none of it.
assert.deepEqual(attestations.standing("attest-other", { now }).rows, []);
assert.throws(() => attestations.standing("nobody"), /Team not found/);

// ── Preparing the attestation ──────────────────────────────────────────────────────────────────────────────
const words = Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, `[${key}]`]));
const operator = { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012" };
const state = () => JSON.stringify(db.prepare("SELECT id, status, updated_at, result FROM gmao_work_orders WHERE company_id=? ORDER BY id").all(id)) + db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n;
const logged = () => db.prepare("SELECT status, note, extra FROM audit_entries WHERE company_id=? AND action='gmao.attestationPrepared' ORDER BY rowid").all(id).map((e) => { const x = JSON.parse(e.extra); return [e.status, e.note, x.assetId, x.workOrderId, x.actor]; });
const before = state();
// Refused, and nothing logged: no name, an equipment with no completed maintenance, one of another team, a bad SIRET.
assert.throws(() => attestations.prepare(id, { assetId: pac.id, operator, words, lang: "fr", now }), /Name who prepares/);
assert.throws(() => attestations.prepare(id, { assetId: pac.id, operator, words, lang: "fr", preparedBy: "  ", now }), /Name who prepares/);
assert.throws(() => attestations.prepare(id, { assetId: split.id, operator, words, lang: "fr", preparedBy: "Owner", now }), /No completed maintenance is on record/);
assert.throws(() => attestations.prepare(id, { assetId: big.id, operator, words, lang: "fr", preparedBy: "Owner", now }), /Equipment not found in this team/);
assert.throws(() => attestations.prepare("attest-other", { assetId: pac.id, operator, words, lang: "fr", preparedBy: "Owner", now }), /Equipment not found in this team/);
assert.throws(() => attestations.prepare(id, { assetId: pac.id, operator: { ...operator, siret: "123" }, words, lang: "fr", preparedBy: "Owner", now }), /14 digits/);
assert.throws(() => attestations.prepare(id, { assetId: pac.id, operator, words: { ...words, title: "" }, lang: "fr", preparedBy: "Owner", now }), /lacks its words: title/);
// The page alone writes nothing: the log entry waits for the print.
const unprinted = attestations.page(id, { assetId: pac.id, operator, words, lang: "fr", preparedBy: "Camille Durand", now });
assert.deepEqual([unprinted.order, unprinted.assetId, unprinted.workOrderId, unprinted.by, logged()], [row.last.order, pac.id, last.id, "Camille Durand", []]);
// The typeface the view hands over is carried in the page main prints; an address is not taken for one.
const face = `data:font/ttf;base64,${Buffer.from("a typeface file").toString("base64")}`, with_ = (font) => attestations.page(id, { assetId: pac.id, operator, words, lang: "fr", preparedBy: "Camille Durand", now, font }).html;
assert.deepEqual([with_(face).includes(`src:url(${face}) format('truetype')`), with_("https://fonts.example/f.ttf") === unprinted.html, unprinted.html.includes("@font-face")], [true, true, false]);
assert.equal(state(), before);
const made = attestations.prepare(id, { assetId: pac.id, operator, words, lang: "fr", preparedBy: " Camille Durand ", now });
assert.deepEqual([made.order, made.date, made.filename], [row.last.order, "2025-03-12", `maintenance-attestation-${row.last.order.replace(/[^\w-]+/g, "_")}.pdf`]);
// The page says what that dossier holds, in the reader's date format, and what falls due next.
for (const text of ["[title]", "Atelier Froid, 1 rue de l’Exemple, 75000 Paris", "12345678900012", "ACME, 5 avenue Exemple, 13000 Marseille", "SITE NORD, 12 rue des Ateliers, Lille", "Bâtiment A, Toiture", "NRD-001 · Pompe à chaleur", "<td>Marque</td>", "PAC-12", "SN-0042", "12 kW", "12 mars 2025",
  `<td>${row.last.order}</td>`, "<td>A. Martin</td>", "Nettoyage des échangeurs. Pressions relevées : conformes.", "<th>[previous]</th><td>10 mai 2023</td>", "12 mars 2027", '<div class="box"><b>[checks]</b></div>', "[sign]"])
  assert.ok(made.html.includes(text), text);
assert.ok(!made.html.includes("Filtres changés"), "the earlier maintenance's report is not this attestation's");
// From then on the list says it was prepared here, when and by whom; the latest preparation is the one shown.
assert.deepEqual(attestations.standing(id, { now }).rows.map((r) => r.prepared && r.prepared.by), ["Camille Durand", null, null, null]);
assert.match(attestations.standing(id, { now }).rows[0].prepared.date, /^\d{4}-\d{2}-\d{2}$/);
// In another language the dates follow; a language tag that is not one falls back instead of failing.
assert.ok(attestations.prepare(id, { assetId: pac.id, operator, words, lang: "en", preparedBy: "Owner", now }).html.includes("March 12, 2025"));
assert.ok(attestations.prepare(id, { assetId: pac.id, operator, words, lang: "../x", preparedBy: "Owner", now }).html.includes("12 mars 2025"));
// Logged under the name, with the equipment and the dossier; nothing else changed and nothing is queued to leave.
assert.deepEqual(logged(), [["prepared", row.last.order, pac.id, last.id, "Camille Durand"], ["prepared", row.last.order, pac.id, last.id, "Owner"], ["prepared", row.last.order, pac.id, last.id, "Owner"]]);
assert.equal(attestations.standing(id, { now }).rows[0].prepared.by, "Owner");
assert.equal(state(), before);
console.log("Maintenance attestations passed");
