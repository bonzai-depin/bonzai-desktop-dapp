import assert from "node:assert/strict";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import { clientView, exportClientView } from "../../../src/main/db/repos/gmaoClientPortal.js";
import { CLIENT_EXPORT_COLUMNS, CLIENT_LOCALES, CLIENT_STATES, chooseClientLocale, clientLocale, clientPortalHtml } from "../../../src/shared/clientPortal.js";
import { applyIntakeRecord } from "../../../src/main/db/repos/intakeRecords.js";
import { get } from "./connection.js";
import { generatedAssetCode, outwardEquipment } from "../../../src/shared/equipmentLabel.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "maintenance";
companies.save({ ...makeCharter({ name: "CLIM EXEMPLE", mission: id }), id, name: "CLIM EXEMPLE", status: "active" });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example", address: "1 rue Exemple" });
const other = ops.saveClient(id, { name: "AUTRE CLIENT", email: "contact@autre.example", address: "2 rue Exemple" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: other.id });
const day = (iso) => Date.parse(iso + "T08:00:00Z");

const visit = gmao.createWorkOrder(id, { siteId: north.id, type: "preventive", title: "Visite semestrielle", preventiveDueAt: day("2027-01-15"), locationDetail: "BAT 0070 - LOCAL 2" });
const later = gmao.createWorkOrder(id, { siteId: north.id, type: "preventive", title: "Visite annuelle", preventiveDueAt: day("2027-06-30") });
const leak = gmao.createWorkOrder(id, { siteId: north.id, title: "=FUITE, \"split\" bureau", clientOiNumber: "OI_000100001", description: "NOTE INTERNE MARGE 40 %", requesterName: "Mme Interne" });
const undated = gmao.createWorkOrder(id, { siteId: north.id, title: "Bruit anormal" });
gmao.transitionWorkOrder(id, undated.id, "triaged", { notifyCustomer: false });
casework.saveRecord(id, { kind: "register", workOrderId: undated.id, data: { sheet: "SUIVI", row: 4, stage: "awaiting_order", state: "ATTENTE BDEC", amountExclTaxCents: 123456 } });
gmao.createWorkOrder(id, { siteId: south.id, title: "DOSSIER D’UN AUTRE CLIENT", clientOiNumber: "OI_000200001" });
gmao.createWorkOrder(id, { siteId: south.id, type: "preventive", title: "VISITE D’UN AUTRE CLIENT", preventiveDueAt: day("2027-02-01") });

// A client sees its own sites only: nothing of another client of the same company.
const view = clientView(id, acme.id, day("2026-11-20"));
assert.deepEqual(view.sites, [{ name: "SITE NORD", code: "NRD" }]);
assert.equal(view.workOrders.length, 4);
assert.ok(!JSON.stringify(view).includes("AUTRE CLIENT") && !JSON.stringify(view).includes("SUD"), "another client's data stays out");

// The planning is the preventive work, always dated, soonest first; corrective work may have no date.
assert.deepEqual(view.planning.map((o) => [o.title, o.type, o.plannedOn]), [["Visite semestrielle", "preventive", "2027-01-15"], ["Visite annuelle", "preventive", "2027-06-30"]]);
const row = (order) => view.workOrders.find((o) => o.reference === order.workOrderNumber);
assert.deepEqual([row(leak).type, row(leak).plannedOn, row(leak).state], ["corrective", null, "received"]);
assert.equal(row(undated).state, "approval", "a stage taken over from the register is shown");
assert.equal(row(visit).location, "BAT 0070 - LOCAL 2");

// Only the listed fields leave: no internal note, requester, price or identifier.
assert.deepEqual(Object.keys(row(leak)).sort(), ["clientReference", "closedOn", "equipment", "finishedOn", "location", "plannedOn", "reference", "requestedOn", "site", "siteCode", "state", "timeline", "title", "type"]);
const out = exportClientView(id, acme.id, { locale: "fr" });
const everything = JSON.stringify(out);
for (const secret of ["NOTE INTERNE", "Mme Interne", "123456", leak.id, north.id, acme.id, "contact@acme.example"])
  assert.ok(!everything.includes(secret), "not exposed: " + secret);

// The page is self-contained and inert: it can be shown, served or archived without running anything.
assert.match(out.html, /Planning préventif/);
assert.match(out.html, /Prise en compte/);
assert.ok(!/<script|javascript:|\son[a-z]+=|https?:\/\//i.test(out.html), "no script, handler or outside address");
assert.ok(out.html.includes("=FUITE, &quot;split&quot; bureau"), "text is escaped");

// A client abroad reads the same limited page in their own language: every language of the
// application has its own wording, and none of them lets anything else through.
assert.deepEqual(CLIENT_LOCALES, ["en", "fr", "zh", "ko", "ja", "es", "ru"]);
for (const row of [...Object.values(CLIENT_STATES), ...CLIENT_EXPORT_COLUMNS.map(([, labels]) => labels)]) assert.ok(row.length === 7 && row.every((x) => x && typeof x === "string"));
const pages = Object.fromEntries(CLIENT_LOCALES.map((locale) => [locale, exportClientView(id, acme.id, { locale })]));
for (const locale of CLIENT_LOCALES) {
  const page = pages[locale], text = JSON.stringify(page);
  assert.ok(page.html.includes(`<html lang="${locale}">`));
  for (const secret of ["NOTE INTERNE", "Mme Interne", "123456", leak.id, north.id, acme.id, "contact@acme.example"]) assert.ok(!text.includes(secret), `${locale}: not exposed: ${secret}`);
  assert.ok(!/<script|javascript:|\son[a-z]+=|https?:\/\//i.test(page.html));
  // The client's own words are never translated, and the fixed vocabularies stay stable.
  assert.ok(page.html.includes("=FUITE, &quot;split&quot; bureau"));
  assert.ok(page.files.workOrdersCsv.csv.includes("corrective,received,"));
  // The counts of the brief sentence are the same figures in every language.
  assert.deepEqual(page.brief.sentence.match(/\d+/g).filter((n) => n !== "30"), pages.fr.brief.sentence.match(/\d+/g).filter((n) => n !== "30"));
}
// No language falls back on another's wording.
assert.equal(new Set(CLIENT_LOCALES.map((l) => pages[l].brief.sentence)).size, 7);
assert.equal(new Set(CLIENT_LOCALES.map((l) => pages[l].html.match(/<h2>(.*?)<\/h2>/)[1])).size, 7);
assert.match(pages.ja.html, /予防点検計画/);
assert.match(pages.ru.files.workOrdersCsv.csv, /Принята/);
// Which language a remote visitor gets: their choice on the page, else their browser's order of
// preference, else French when the browser states nothing and English when it states only others.
assert.equal(chooseClientLocale("ko", "fr-FR,fr;q=0.9"), "ko");
assert.equal(chooseClientLocale("xx", "fr-FR,fr;q=0.9"), "fr");
assert.equal(chooseClientLocale("", "de-DE, ja;q=0.8, en;q=0.9"), "en");
assert.equal(chooseClientLocale("", "de-DE, ja;q=0.9, en;q=0.8"), "ja");
assert.equal(chooseClientLocale("", "zh-Hans-CN"), "zh");
assert.equal(chooseClientLocale("", "en;q=0, es"), "es");
assert.equal(chooseClientLocale("", ""), "fr");
assert.equal(chooseClientLocale("", "de, it"), "en");
assert.equal(chooseClientLocale("", "<script>, ru"), "ru");
assert.deepEqual([clientLocale("pt-BR"), clientLocale(undefined), clientLocale("es-MX")], ["en", "fr", "es"]);
// The choice is offered as plain links, and follows the visitor to the files and back from the form.
const remote = clientPortalHtml(pages.es.view, "es", { downloads: true, request: true, languages: true, chosen: "es" });
assert.ok(remote.includes('href="?lang=ja"') && !remote.includes('href="?lang=es"') && remote.includes('href="planning.csv?lang=es"') && remote.includes('name="lang" value="es"'));
assert.ok(!clientPortalHtml(pages.es.view, "es", { downloads: true, languages: true, chosen: "<x>" }).includes("<x>"));
assert.ok(!pages.es.html.includes("?lang="), "the in-app preview offers no remote link");

// The files carry stable column keys, ISO dates and fixed vocabularies a third-party CMMS can map once.
const lines = out.files.workOrdersCsv.csv.replace(/^﻿/, "").trim().split("\r\n");
assert.equal(lines[0], CLIENT_EXPORT_COLUMNS.map(([key]) => key).join(","));
assert.equal(lines.length, 5);
const leakLine = lines.find((l) => l.includes("OI_000100001"));
assert.ok(leakLine.includes(`corrective,received,Prise en compte,NRD,SITE NORD`));
assert.ok(leakLine.includes(`"'=FUITE, ""split"" bureau"`), "a formula is neutralised and quotes are doubled");
assert.equal(out.files.planningCsv.csv.trim().split("\r\n").length, 3);
assert.deepEqual(out.files.workbook.sheets.map((s) => [s.name, s.rows.length]), [["Planning préventif", 3], ["Interventions", 5]]);
assert.match(out.files.workbook.filename, /^suivi-acme-\d{4}-\d{2}-\d{2}\.xlsx$/);

// A cancelled visit leaves the planning but stays in the list with its state.
gmao.transitionWorkOrder(id, later.id, "cancelled", { notifyCustomer: false, reason: "Bâtiment fermé" });
const after = clientView(id, acme.id);
assert.equal(after.planning.length, 1);
assert.equal(after.workOrders.find((o) => o.reference === later.workOrderNumber).state, "cancelled");

// An unknown client, or one of another company, is refused.
assert.throws(() => clientView(id, "missing"));
assert.throws(() => clientView("another-company", acme.id));
assert.deepEqual(clientView(id, ops.saveClient(id, { name: "SANS SITE", email: "a@b.example", address: "3 rue Exemple" }).id).workOrders, []);

// Register lines create the sites they name: a code already taken is never reused for another place,
// and a site first met by its code takes its full name when a later file spells it out.
let rowNo = 10;
const line = (site, reference, title, extra = {}) =>
  applyIntakeRecord(id, { type: "work_order", data: { site, reference, title, register: { sheet: "SUIVI", row: ++rowNo, client: "ACME" }, ...extra } }, register);
const register = intake.ingest(id, { name: "registre.xlsx", blobId: blobs.write(Buffer.from("registre"), "xlsx", { source: "company-intake", sourceId: id }).id, ext: "xlsx", chunks: ["registre"] });
const siteOf = (trigram) => db.prepare("SELECT * FROM gmao_sites WHERE company_id=? AND trigram=?").get(id, trigram);
line("NORMANDIE DEPOT", "OI_000300001", "Climatiseur en panne");
assert.equal(db.prepare("SELECT trigram FROM gmao_sites WHERE company_id=? AND name=?").get(id, "NORMANDIE DEPOT").trigram, "NOR");
line("NRD ANNEXE", "OI_000300002", "Fuite");
assert.ok(db.prepare("SELECT trigram FROM gmao_sites WHERE company_id=? AND name=?").get(id, "NRD ANNEXE").trigram !== "NRD");
line("QDB", "OI_000300003", "Entretien");
line("QUAI DES BRUMES", "OI_000300004", "Dépannage");
assert.equal(siteOf("QDB").name, "QUAI DES BRUMES");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND site_id=?").get(id, siteOf("QDB").id).n, 2);

// One order number covering two machines: the second line joins the dossier even once it is closed.
line("QDB", "OI_000300005", "Remplacement compresseur", { registerStatus: "completed", closedOn: "2026-03-02" });
line("QDB", "OI_000300005", "Remplacement ventilateur", { registerStatus: "completed", closedOn: "2026-03-02" });
const closedOrders = db.prepare("SELECT * FROM gmao_work_orders WHERE company_id=? AND client_oi_number='OI_000300005'").all(id);
assert.deepEqual(closedOrders.map((o) => o.status), ["completed"]);
assert.equal(casework.snapshot(id, { workOrderId: closedOrders[0].id }).records.filter((r) => r.kind === "equipment").length, 1);
// Outside a register takeover, a closed dossier stays read-only.
assert.throws(() => casework.saveRecord(id, { kind: "equipment", workOrderId: closedOrders[0].id, data: { label: "X", outcome: "unknown" } }), /lecture seule/);

// A register's preventive visit that gives no request date was not "requested" on the day the file
// was imported: a client reading "requested on (today)" beside a visit of last August reads a
// falsehood. The date stays empty on the page and in every export.
line("QDB", "OI_000300006", "Visite préventive été", { kind: "preventive", dueOn: "2026-08-14", timezone: "Europe/Paris" });
line("QDB", "OI_000300007", "Fuite signalée", { requestedOn: "2026-10-28", timezone: "Europe/Paris" });
const quay = clientView(id, acme.id, Date.now()).workOrders;
const shownAs = (ref) => quay.find((o) => o.clientReference === ref);
assert.equal(shownAs("OI_000300006").requestedOn, null, "no request date is invented from the import");
assert.ok(!shownAs("OI_000300006").timeline.some((s) => s.step === "requested"));
assert.equal(shownAs("OI_000300007").requestedOn, "2026-10-28", "a date the register gives is kept");
const exportedRow = exportClientView(id, acme.id, { locale: "fr" }).files.workOrdersCsv.csv.split(/\r?\n/).find((l) => l.includes("OI_000300006"));
assert.ok(exportedRow && !exportedRow.includes(new Date().toISOString().slice(0, 10)), exportedRow);
// A dossier filed before the mark existed is recognised by its dates: no request follows its own visit.
db.prepare("UPDATE gmao_work_orders SET request_date_unknown=0, scheduled_at=? WHERE company_id=? AND client_oi_number='OI_000300006'").run(day("2026-08-14"), id);
assert.equal(clientView(id, acme.id, Date.now()).workOrders.find((o) => o.clientReference === "OI_000300006").requestedOn, null);
// Work the owner entered by hand keeps the day it was entered: that is when it was asked for.
assert.ok(clientView(id, acme.id, Date.now()).workOrders.find((o) => o.title === "Bruit anormal").requestedOn);

// A client knows the company, not this application's name for the kind of team: a team named
// "business · template" at creation shows the business alone on the page a client opens.
db.prepare("UPDATE companies SET name=? WHERE id=?").run("CLIM EXEMPLE · Gestion de maintenance assistée par ordinateur (GMAO)", id);
assert.equal(clientView(id, acme.id, Date.now()).provider, "CLIM EXEMPLE");
assert.ok(!clientPortalHtml(clientView(id, acme.id, Date.now()), "fr").includes("GMAO"));
db.prepare("UPDATE companies SET name=? WHERE id=?").run("CLIM · FROID DU NORD", id);
assert.equal(clientView(id, acme.id, Date.now()).provider, "CLIM · FROID DU NORD", "a name the owner wrote is kept whole");
db.prepare("UPDATE companies SET name=? WHERE id=?").run("CLIM EXEMPLE", id);

// A machine filed without a code gets one made here from its record ("QDB-ST1-456E51"). A client
// never wrote that code and a technician cannot read it on a nameplate: outside the company the
// machine is named by what it is, with the client's own code when there is one.
line("QDB", "OI_000300008", "Climatiseur bruyant", { equipmentLabel: "Clim bureau 12" });
const noisy = db.prepare("SELECT a.* FROM gmao_work_orders w JOIN gmao_assets a ON a.id=w.asset_id WHERE w.company_id=? AND w.client_oi_number='OI_000300008'").get(id);
assert.match(noisy.asset_code, /^QDB-ST1-[0-9A-F]{6}$/, "the made-up code still files the machine inside");
assert.ok(generatedAssetCode(noisy));
assert.equal(clientView(id, acme.id, Date.now()).workOrders.find((o) => o.clientReference === "OI_000300008").equipment, "Clim bureau 12");
assert.ok(!clientPortalHtml(clientView(id, acme.id, Date.now()), "fr").includes(noisy.asset_code));
const owned = gmao.saveAsset(id, { siteId: siteOf("QDB").id, equipmentType: "Split mural", assetCode: "CLI-0042", brand: "Marque A", modelReference: "RX-35" });
const ownedRow = db.prepare("SELECT * FROM gmao_assets WHERE id=?").get(owned.id);
assert.equal(outwardEquipment(ownedRow), "CLI-0042 · Split mural", "the client's own code is theirs to read");
assert.equal(outwardEquipment(ownedRow, { detail: true }), "CLI-0042 · Split mural · Marque A · RX-35");
assert.equal(outwardEquipment({ ...noisy, brand: "Marque B" }, { detail: true }), "Clim bureau 12 · Marque B", "a technician reads the machine, its brand and model");

// The summary counts work that is open; the tile "En cours" counts work being carried out. With
// the same words for both, a client read "8 en cours" above a tile saying 0.
for (const locale of CLIENT_LOCALES) {
  const html = clientPortalHtml(clientView(id, acme.id, Date.now()), locale);
  const lead = html.match(/<p class="lead">([^<]*)/)?.[1] || "";
  const tile = { en: "In progress", fr: "En cours", zh: "进行中", ko: "진행 중", ja: "進行中", es: "En curso", ru: "В работе" }[locale];
  assert.ok(lead && !lead.toLowerCase().includes(tile.toLowerCase()), `${locale}: ${lead}`);
}
console.log("Client portal passed");
