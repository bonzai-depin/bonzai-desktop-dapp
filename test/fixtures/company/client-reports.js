import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as links from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as reports from "../../../src/main/db/repos/gmaoClientReports.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { clientView } from "../../../src/main/db/repos/gmaoClientPortal.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { clientReport, reportPeriod, CLIENT_LOCALES, clientReportHtml } from "../../../src/shared/clientPortal.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "reports";
companies.save({ ...makeCharter({ name: "CLIM EXEMPLE", mission: id }), id, name: "CLIM EXEMPLE", status: "active" });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example", address: "1 rue Exemple" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example", address: "2 rue Exemple" });
const quiet = ops.saveClient(id, { name: "SANS ACTIVITE", email: "contact@quiet.example", address: "3 rue Exemple" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
gmao.saveSite(id, { name: "SITE VIDE", trigram: "VID", clientId: quiet.id });
const at = (y, m, d) => new Date(y, m - 1, d, 10).getTime(), now = at(2026, 12, 2);
const make = (site, title, fields = {}, input = {}) => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, title, description: "NOTE INTERNE MARGE 40 %", requesterName: "Mme Interne", ...input });
  db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(fields).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(fields), o.id);
  return o;
};
make(north, "Fuite bureau", { received_at: at(2026, 11, 5), reported_at: at(2026, 11, 5) });
make(north, "Panne ancienne réglée", { received_at: at(2026, 10, 20), reported_at: at(2026, 10, 20), restored_at: at(2026, 11, 12), completed_at: at(2026, 11, 14), status: "completed" });
make(north, "Demande de décembre", { received_at: at(2026, 12, 1), reported_at: at(2026, 12, 1) });
make(north, "Visite de janvier", { received_at: at(2026, 9, 1), reported_at: at(2026, 9, 1), preventive_due_at: at(2027, 1, 15) }, { type: "preventive", preventiveDueAt: at(2027, 1, 15) });
make(south, "DOSSIER ZETA", { received_at: at(2026, 11, 8), reported_at: at(2026, 11, 8) }, { clientOiNumber: "OI_000200001" });

// ── The report is the previous month of the allow-listed view; every count is its list ──
const period = reportPeriod(now);
assert.deepEqual(period, { key: "2026-11", from: "2026-11-01", to: "2026-11-30" });
assert.deepEqual(reportPeriod(at(2027, 1, 3)).key, "2026-12");
const view = clientView(id, acme.id, now), facts = clientReport(view, period);
assert.deepEqual(facts.lists.requested.map((o) => o.title), ["Fuite bureau"]);
assert.deepEqual(facts.lists.finished.map((o) => o.title), ["Panne ancienne réglée"]);
assert.deepEqual(facts.lists.open.map((o) => o.title).sort(), ["Fuite bureau", "Visite de janvier"]);
assert.deepEqual(facts.lists.next.map((o) => o.title), ["Visite de janvier"]);
for (const [k, list] of Object.entries(facts.lists)) assert.equal(facts.counts[k], list.length);
const SECRETS = ["NOTE INTERNE", "Mme Interne", "ZETA", "SITE SUD", "OI_000200001", north.id, acme.id, "contact@acme.example"];
const clean = (text, what) => { for (const secret of SECRETS) assert.ok(!String(text).includes(secret), `${what}: not exposed: ${secret}`); };
for (const locale of CLIENT_LOCALES) {
  const html = clientReportHtml(view, period, locale);
  clean(html, `report ${locale}`);
  assert.ok(html.includes(`<html lang="${locale}">`) && !/<script|javascript:|\son[a-z]+=|https?:\/\/|<form/i.test(html));
  // The figures of the opening sentence are the lengths of the lists, in every language.
  assert.deepEqual(html.match(/<p class="lead">(.*?)<\/p>/)[1].match(/\d+/g).map(Number).sort(), [1, 1, 2]);
}
assert.equal(new Set(CLIENT_LOCALES.map((l) => clientReportHtml(view, period, l).match(/<h2>(.*?) ·/)[1])).size, 7);

// ── Proposed once a month per client with something to say; nothing shows before approval ──
let listed = reports.propose(id, { now });
assert.deepEqual(listed.map((r) => [r.client, r.period.key, r.published]).sort(), [["ACME", "2026-11", false], ["ZETA", "2026-11", false]]);
assert.equal(reports.propose(id, { now }).length, 2, "proposing again creates nothing");
const mine = listed.find((r) => r.client === "ACME"), theirs = listed.find((r) => r.client === "ZETA");
assert.deepEqual(mine.counts, facts.counts);
assert.deepEqual(clientView(id, acme.id, now).reports, []);
const portal = createClientPortal({ log: {} });
const call = async (url, t = now) => {
  const res = { headers: null, status: 0, body: null, headersSent: false, writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true; }, end(b) { this.body = b; } };
  await portal.handle(Object.assign(Readable.from([]), { method: "GET", url, headers: {} }), res, t);
  return res;
};
const link = links.createLink(id, acme.id, { confirmed: true, approvedBy: "Owner", days: 60 }, now);
const zetaLink = links.createLink(id, zeta.id, { confirmed: true, approvedBy: "Owner", days: 60 }, now);
assert.equal((await call(`/c/${link.token}/report-2026-11.html`)).status, 404);
assert.ok(!(await call(`/c/${link.token}/`)).body.includes("report-2026-11.html"));
// The brief carries the decision, scoped per client.
const line = (code, clientId = null) => [...brief(id, { now, clientId }).sections.decide, ...brief(id, { now, clientId }).sections.done].find((l) => l.code === code);
assert.equal(line("reports_proposed").count, 2);
assert.deepEqual(line("reports_proposed", acme.id).refs.map((r) => r.label), ["ACME · 2026-11"]);

// ── Approval needs a name and a confirmation; it freezes the page and lists it for that client only ──
assert.throws(() => reports.decide(id, { id: mine.id, decision: "approve", confirmed: true }), /Name who approves/);
assert.throws(() => reports.decide(id, { id: mine.id, decision: "approve", decidedBy: "Owner" }), /Confirmation is required/);
assert.throws(() => reports.setStanding(id, { clientId: acme.id, enabled: true, confirmed: true, enabledBy: "Owner" }), /Approve one report/);
assert.match(reports.preview(id, { id: mine.id, locale: "fr" }).html, /Rapport de maintenance/);
const done = reports.decide(id, { id: mine.id, decision: "approve", confirmed: true, decidedBy: "Owner", locale: "fr", now });
assert.equal(done.published, true);
assert.deepEqual(clientView(id, acme.id, now).reports, [{ key: "2026-11" }]);
assert.deepEqual(clientView(id, zeta.id, now).reports, []);
assert.match((await call(`/c/${link.token}/`)).body, /Rapports : <a href="report-2026-11\.html">novembre 2026<\/a>/);
const served = await call(`/c/${link.token}/report-2026-11.html`);
assert.equal(served.status, 200);
assert.match(served.body.toString("utf8"), /Fuite bureau/);
clean(served.body.toString("utf8"), "served report");
// Another client's link never opens it, and an unpublished month does not exist.
assert.equal((await call(`/c/${zetaLink.token}/report-2026-11.html`)).status, 404);
assert.equal((await call(`/c/${link.token}/report-2026-10.html`)).status, 404);
// What was approved is what is served: later changes to the register do not rewrite it.
make(north, "Ajout rétroactif", { received_at: at(2026, 11, 20), reported_at: at(2026, 11, 20) });
assert.ok(!(await call(`/c/${link.token}/report-2026-11.html`)).body.toString("utf8").includes("Ajout rétroactif"));
assert.equal(reports.preview(id, { id: mine.id }).frozen, true);
assert.throws(() => reports.decide(id, { id: mine.id, decision: "approve", confirmed: true, decidedBy: "Owner" }), /already decided/);
assert.equal(line("reports_published").refs[0].label, "ACME · 2026-11");

// ── A declined report is never published, and is not proposed again ──
// Declining a report carries the owner's reason, kept with the decision and in the trail; without one it is refused.
assert.throws(() => reports.decide(id, { id: theirs.id, decision: "dismiss", decidedBy: "Owner", now }), /Give the reason for this denial/);
reports.decide(id, { id: theirs.id, decision: "dismiss", decidedBy: "Owner", reason: "Période de rodage, pas de rapport.", now });
assert.equal(JSON.parse(db.prepare("SELECT result FROM gmao_actions WHERE id=?").get(theirs.id).result).reason, "Période de rodage, pas de rapport.");
assert.deepEqual(reports.propose(id, { now }).filter((r) => r.client === "ZETA"), []);
assert.equal((await call(`/c/${zetaLink.token}/report-2026-11.html`)).status, 404);

// ── Standing approval: only after one approval by hand, only for that client, only for later reports ──
// Review 28, item 5: it is decided on its card. Declined there, nothing changes, and the owner's reason is kept.
assert.throws(() => reports.setStanding(id, { clientId: acme.id, enabled: false, declined: true, enabledBy: "Owner", reason: " " }), /Give the reason/);
assert.deepEqual(reports.setStanding(id, { clientId: acme.id, enabled: false, declined: true, enabledBy: "Owner", reason: "Je relis encore chaque mois." }), { standing: false, declined: true });
assert.ok(audit.all(id).some((e) => e.action === "gmao.clientReport.standing" && e.status === "declined" && /Je relis encore chaque mois\./.test(JSON.stringify(e.extra)) && /Owner/.test(JSON.stringify(e.extra))));
reports.setStanding(id, { clientId: acme.id, enabled: true, confirmed: true, enabledBy: "Owner", now: now + 1000 });
const january = at(2027, 1, 4);
listed = reports.propose(id, { now: january });
const december = (name) => listed.find((r) => r.client === name && r.period.key === "2026-12");
assert.deepEqual([december("ACME").published, december("ACME").decision, december("ACME").decidedBy], [true, "auto", "Owner"]);
assert.equal(december("ZETA").published, false, "another client still waits for the owner");
assert.equal((await call(`/c/${link.token}/report-2026-12.html`, january)).status, 200);
assert.equal((await call(`/c/${zetaLink.token}/report-2026-12.html`, january)).status, 404);
assert.ok(audit.all(id).some((e) => e.action === "gmao.clientReport" && e.status === "auto"));
assert.equal(brief(id, { now: january }).sections.done.find((l) => l.code === "reports_published").refs.some((r) => r.auto), true);

// Review 30, item 13: stopping it is recorded under a name, like granting it; then the next report waits again.
assert.throws(() => reports.setStanding(id, { clientId: acme.id, enabled: false }), /Name who approves this/);
assert.deepEqual(reports.setStanding(id, { clientId: acme.id, enabled: false, enabledBy: "Camille" }), { standing: false });
assert.ok(audit.all(id).some((e) => e.action === "gmao.clientReport.standing" && e.status === "disabled" && /Camille/.test(JSON.stringify(e.extra))), "who stopped it is kept");
reports.setStanding(id, { clientId: acme.id, enabled: true, confirmed: true, enabledBy: "Owner", now: now + 1000 });

// ── Withdrawing takes it off the page at once and ends the standing approval ──
assert.deepEqual(reports.withdraw(id, { id: december("ACME").id, decidedBy: "Owner", now: january }), { withdrawn: true, standingEnded: true });
assert.equal((await call(`/c/${link.token}/report-2026-12.html`, january)).status, 404);
assert.deepEqual(clientView(id, acme.id, january).reports, [{ key: "2026-11" }]);
const february = at(2027, 2, 3);
make(north, "Demande de janvier", { received_at: at(2027, 1, 10), reported_at: at(2027, 1, 10) });
assert.equal(reports.propose(id, { now: february }).find((r) => r.client === "ACME" && r.period.key === "2027-01").published, false);
assert.throws(() => reports.decide("another-company", { id: mine.id, decision: "approve", confirmed: true, decidedBy: "X" }));
assert.equal(audit.verify(id).firstBrokenSeq, null);

// ── A restored copy keeps the original's published reports as history, and says none as published here ──
// (A team without client links: a copy restored beside an original that has links is a separate question.)
const solo = "reports-solo";
companies.save({ ...makeCharter({ name: "CLIM SOLO", mission: solo }), id: solo, name: "CLIM SOLO", status: "active" });
const omega = ops.saveClient(solo, { name: "OMEGA", email: "contact@omega.example", address: "4 rue Exemple" });
const omegaSite = gmao.saveSite(solo, { name: "SITE OMEGA", trigram: "OMG", clientId: omega.id });
const omegaOrder = gmao.createWorkOrder(solo, { siteId: omegaSite.id, title: "Fuite atelier" });
db.prepare("UPDATE gmao_work_orders SET received_at=?, reported_at=? WHERE id=?").run(at(2026, 11, 6), at(2026, 11, 6), omegaOrder.id);
const omegaReport = reports.propose(solo, { now }).find((r) => r.client === "OMEGA");
reports.decide(solo, { id: omegaReport.id, decision: "approve", confirmed: true, decidedBy: "Owner", now });
assert.equal(brief(solo, { now }).sections.done.find((l) => l.code === "reports_published").refs[0].label, "OMEGA · 2026-11");
const copy = portability.importBundle(portability.exportBundle(solo));
assert.deepEqual(reports.list(copy.id).map((r) => [r.client, r.period.key, r.published, r.imported]), [["OMEGA", "2026-11", true, true]]);
assert.equal(brief(copy.id, { now }).sections.done.some((l) => l.code === "reports_published"), false);

// ── A report whose words state a value the company register holds back waits for the owner (review 14 R3) ──
// Maintenance and sales of one business keep two addresses for one client, and a request is titled with one of them.
const held = "reports-held", heldSales = "reports-held-sales";
for (const [tid, name] of [[held, "CLIM TENU"], [heldSales, "VENTES TENU"]]) companies.save({ ...makeCharter({ name, mission: tid }), id: tid, name, status: "active" });
register.join(held, { teamId: heldSales, joinedBy: "Owner" });
const kappa = ops.saveClient(held, { name: "KAPPA", address: "5 rue Exemple" });
ops.saveClient(heldSales, { name: "KAPPA", address: "5 bis rue Exemple" });
const kappaSite = gmao.saveSite(held, { name: "SITE KAPPA", trigram: "KAP", clientId: kappa.id });
const kappaOrder = (title, day) => { const o = gmao.createWorkOrder(held, { siteId: kappaSite.id, title }); db.prepare("UPDATE gmao_work_orders SET received_at=?, reported_at=? WHERE id=?").run(day, day, o.id); };
kappaOrder("Fuite au 5 rue Exemple", at(2026, 11, 6));
const kappaNov = reports.propose(held, { now }).find((r) => r.client === "KAPPA");
assert.throws(() => reports.decide(held, { id: kappaNov.id, decision: "approve", confirmed: true, decidedBy: "Owner", now }), /Waiting for the owner: the address of KAPPA is disputed/);
assert.equal(reports.list(held).find((r) => r.id === kappaNov.id).published, false, "not published");
// Once the owner chose, the report is published, and the next ones may go without asking.
register.answer(held, { key: register.read(held).facts.find((f) => f.subject === "KAPPA" && f.fact === "address").key, value: "5 rue Exemple", answeredBy: "Owner" });
assert.equal(reports.decide(held, { id: kappaNov.id, decision: "approve", confirmed: true, decidedBy: "Owner", now }).published, true);
reports.setStanding(held, { clientId: kappa.id, enabled: true, confirmed: true, enabledBy: "Owner", now: now + 1000 });
// The sales record changes: the question comes back, and the standing approval publishes no report that states either value.
ops.saveClient(heldSales, { id: register.read(held).facts.find((f) => f.subject === "KAPPA" && f.fact === "address").values.flatMap((v) => v.sources).find((s) => s.teamId === heldSales).id, name: "KAPPA", address: "5 ter rue Exemple" });
kappaOrder("Contrôle au 5 rue Exemple", at(2026, 12, 3));
const kappaDec = reports.propose(held, { now: at(2027, 1, 4) }).find((r) => r.client === "KAPPA" && r.period.key === "2026-12");
assert.deepEqual([kappaDec.published, kappaDec.status], [false, "proposed"], "the standing approval does not publish a disputed address");
kappaOrder("Rien à signaler", at(2027, 1, 5));
console.log("Client reports passed");
