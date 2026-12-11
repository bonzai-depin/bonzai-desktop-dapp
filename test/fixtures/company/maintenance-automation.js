import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { readWorkbookNow } from "../../../src/main/gmao/readWorkbook.js";
import { parsePolicy, breaks, readInstruction } from "../../../src/shared/maintenancePolicies.js";
import { routeMessage } from "../../../src/shared/mailRouting.js";
import { syncMailbox } from "../../../src/services/company/mailIntake.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "automation";
companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "paused", roles: { CEO: { companion: "a" }, MaintenancePlanner: { companion: "planner" } } });
const HOUR = 3600000, DAY = 24 * HOUR, now = Date.UTC(2026, 10, 20, 12);
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
const order = (site, title, at, extra = {}) => {
  const w = gmao.createWorkOrder(id, { siteId: site.id, title, ...extra });
  db.prepare("UPDATE gmao_work_orders SET reported_at=?, received_at=? WHERE id=?").run(at, at, w.id);
  return w;
};

// ── A policy fires exactly as it reads ───────────────────────────────────────
// The owner's sentence becomes a rule, or nothing: it is never guessed.
assert.deepEqual(parsePolicy("Accuser réception des demandes correctives sous 2 heures"), { rule: "acknowledge_within", params: { hours: 2 } });
assert.deepEqual(parsePolicy("Corrective requests get a slot within 3 days"), { rule: "schedule_within", params: { days: 3 } });
assert.deepEqual(parsePolicy("Preventive visits never slip past the contract month"), { rule: "preventive_within_month", params: {} });
assert.deepEqual(parsePolicy("Prévenir le client 3 jours avant la visite"), { rule: "announce_before", params: { days: 3 } });
assert.deepEqual(parsePolicy("Tell the client 2 days before a visit"), { rule: "announce_before", params: { days: 2 } });
assert.equal(parsePolicy("Soyez aimables avec les clients"), null);
// A sentence is read whole. An instruction saved for every client when the owner named one, or
// saved as "watch only" when they asked to prepare the action, is not the instruction they gave.
const known = [{ id: "c-acme", name: "ACME" }, { id: "c-nord", name: "Hôpital du Nord" }];
assert.deepEqual(readInstruction("Planifier toute demande corrective sous 2 jours pour ACME et préparer le créneau", known), { policy: { rule: "schedule_within", params: { days: 2 } }, clientId: "c-acme", act: true, unused: [] });
assert.deepEqual(readInstruction("Corrective requests for hopital du nord get a slot within 3 days", known), { policy: { rule: "schedule_within", params: { days: 3 } }, clientId: "c-nord", act: false, unused: [] });
// A plain sentence names no client and prepares nothing.
assert.deepEqual(readInstruction("Prévenir le client 3 jours avant la visite", known), { policy: { rule: "announce_before", params: { days: 3 } }, clientId: "", act: false, unused: [] });
// A condition no rule carries is given back in the owner's words, so they know the rule is wider.
assert.deepEqual(readInstruction("Accuser réception des demandes urgentes sous 2 heures le week-end", known).unused, ["urgentes", "week-end"]);
// A client the team does not have is not guessed, and two clients are not chosen between.
assert.deepEqual(readInstruction("Planifier sous 2 jours pour Globex", known), { policy: { rule: "schedule_within", params: { days: 2 } }, clientId: "", act: false, unused: ["Globex"] });
assert.deepEqual(readInstruction("Planifier sous 2 jours pour ACME et Hôpital du Nord", known).unused, ["ACME", "Hôpital du Nord"]);
assert.equal(readInstruction("Soyez aimables avec les clients", known), null);
const rule = { rule: "acknowledge_within", params: { hours: 2 } }, fresh = { type: "corrective", status: "reported", receivedAt: now - 2 * HOUR };
// Two hours means two hours: at the limit it holds, one millisecond later it is broken.
assert.equal(breaks(rule, fresh, now), false);
assert.equal(breaks(rule, { ...fresh, receivedAt: now - 2 * HOUR - 1 }, now), true);
assert.equal(breaks(rule, { ...fresh, receivedAt: now - 9 * HOUR, status: "triaged" }, now), false);
assert.equal(breaks(rule, { ...fresh, receivedAt: now - 9 * HOUR, type: "preventive" }, now), false);
const monthly = { rule: "preventive_within_month", params: {} }, visit = { type: "preventive", status: "reported", preventiveDueAt: Date.UTC(2026, 10, 5) };
assert.equal(breaks(monthly, visit, Date.UTC(2026, 10, 30, 23)), false);
assert.equal(breaks(monthly, visit, Date.UTC(2026, 11, 1)), true);
// Planned in the following month: already a breach of "in the month it is due".
assert.equal(breaks(monthly, { ...visit, scheduledAt: Date.UTC(2026, 11, 3) }, Date.UTC(2026, 10, 10)), true);
assert.equal(breaks(monthly, { ...visit, status: "completed" }, Date.UTC(2027, 0, 1)), false);

const slowA = order(north, "Fuite groupe froid", now - 5 * HOUR);
order(north, "Demande récente", now - HOUR);
const slowZ = order(south, "Bruit ventilation", now - 5 * HOUR);
assert.throws(() => automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 2 }, approvedBy: "Owner" }), /confirm/i);
assert.throws(() => automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 0 }, approvedBy: "Owner", confirmed: true }), /whole number/);
assert.throws(() => automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 2 }, confirmed: true }), /Name who approves/);
assert.throws(() => automation.savePolicy(id, { rule: "send_everything", approvedBy: "Owner", confirmed: true }), /Unknown policy/);
// Written for one client, it looks at that client's work only.
const [policy] = automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 2 }, clientId: acme.id, approvedBy: "Owner", confirmed: true });
let found = automation.findings(id, { now });
assert.deepEqual(found.map((f) => [f.policy.id, f.orders.map((o) => o.id)]), [[policy.id, [slowA.id]]]);
const line = brief(id, { now }).sections.watch.find((l) => l.code === "policy_breach");
assert.deepEqual([line.count, line.params.rule, line.params.hours, line.refs[0].id], [1, "acknowledge_within", 2, slowA.id]);
// Written for everyone, it reaches every client.
automation.savePolicy(id, { id: policy.id, rule: "acknowledge_within", params: { hours: 2 }, approvedBy: "Owner", confirmed: true });
assert.deepEqual(automation.findings(id, { now })[0].orders.map((o) => o.id).sort(), [slowA.id, slowZ.id].sort());
// Acknowledging the request ends the breach; removing the rule ends the watch.
gmao.transitionWorkOrder(id, slowA.id, "triaged", { notifyCustomer: false });
assert.deepEqual(automation.findings(id, { now })[0].orders.map((o) => o.id), [slowZ.id]);
// Review 67: a standing instruction, a mail route and a learned layout are removed under a name, after a
// confirmation, checked in main and not only in the settings. Refused, the thing stays; done, the log says who.
const removedBy = (action) => db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action=? AND status='removed' ORDER BY seq").all(id, action).map((e) => JSON.parse(e.extra).actor);
const refusesRemoval = (remove, target) => {
  assert.throws(() => remove(id, { id: target, decidedBy: "Camille Durand" }), /Confirm the removal/);
  for (const nobody of [undefined, "", "   "]) assert.throws(() => remove(id, { id: target, confirmed: true, decidedBy: nobody }), /Name who approves this/);
};
refusesRemoval(automation.removePolicy, policy.id);
assert.equal(automation.policies(id).length, 1, "a refused removal removes nothing");
automation.removePolicy(id, { id: policy.id, confirmed: true, decidedBy: "  Camille Durand " });
assert.deepEqual(removedBy("gmao.policy"), ["Camille Durand"]);
assert.deepEqual(automation.findings(id, { now }), []);
// A policy watches and reports: it sent nothing and changed no record.
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, 0);

// ── Mail goes where the owner's rules say, decided on the envelope alone ─────
assert.throws(() => automation.saveMailRoute(id, { conditions: {}, outcome: { action: "import" } }), /at least one condition/);
assert.throws(() => automation.saveMailRoute(id, { conditions: { senderDomain: "pub.example" }, outcome: { action: "ignore" } }), /Confirm/);
automation.saveMailRoute(id, { conditions: { senderDomain: "@Pub.example" }, outcome: { action: "ignore" }, confirmed: true });
automation.saveMailRoute(id, { conditions: { recipient: "depannage@maintenance.example" }, outcome: { action: "import", documentType: "request" } });
automation.saveMailRoute(id, { conditions: { sender: "compta@acme.example", subjectContains: "Facture" }, outcome: { action: "import", documentType: "invoice", mode: "historical" } });
const routes = automation.mailRoutes(id);
const mail = (sender, subject, recipients = ["contact@maintenance.example"]) => ({ sender, subject, recipients });
assert.equal(routeMessage(routes, mail("Promo <news@pub.example>", "Offre")).action, "ignore");
assert.deepEqual(routeMessage(routes, mail("x@acme.example", "Panne", ["Dépannage <depannage@maintenance.example>"])).documentType, "request");
assert.deepEqual([routeMessage(routes, mail("compta@acme.example", "Facture novembre")).documentType, routeMessage(routes, mail("compta@acme.example", "Facture novembre")).mode], ["invoice", "historical"]);
// Every condition of a route must hold; nothing matching means the message is imported as before.
assert.deepEqual(routeMessage(routes, mail("compta@acme.example", "Bonjour")), { routeId: null, action: "import", documentType: "other", mode: "current" });
assert.equal(routeMessage(routes, mail("x@notpub.example", "pub.example")).routeId, null);
// The poller obeys: an ignored message is never stored, a routed one carries its route.
const stored = [], notes = [];
const page = { value: [
  { id: "m1", subject: "Offre spéciale", from: { emailAddress: { address: "news@pub.example" } }, toRecipients: [], body: { contentType: "text", content: "CONTENU-IGNORE" } },
  { id: "m2", subject: "Panne climatisation", from: { emailAddress: { address: "x@acme.example" } }, toRecipients: [{ emailAddress: { address: "depannage@maintenance.example" } }], body: { contentType: "text", content: "La climatisation ne démarre plus." } },
] };
await syncMailbox(id, { connectorId: "c1", revision: 1, since: Date.now() - DAY }, async () => ({ ok: true }), {
  api: { ingest: async (_c, input) => { stored.push(input); return { id: "s" }; }, mailboxCheckpoint: async () => ({ ok: true }) },
  getConnector: async () => ({ id: "c1", kind: "outlook_mail", status: "active" }),
  request: async () => page, routes, noteIgnored: async (n) => notes.push(n),
});
assert.deepEqual([stored.length, stored[0].name, stored[0].route.documentType, notes], [1, "Panne climatisation", "request", [1]]);
assert.ok(!JSON.stringify(stored).includes("CONTENU-IGNORE"));
automation.noteIgnoredMail(id, { count: 1 });
const kept = db.prepare("SELECT note, extra FROM audit_entries WHERE company_id=? AND action='intake.route' AND status='ignored'").get(id);
assert.ok(kept.note === "1" && !JSON.stringify(kept).includes("Offre"));

// ── A register layout is mapped once and recognised afterwards ───────────────
const book = (rows) => {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["Ticket", "Où", "Quoi", "Avancement", "Reçu le"], ...rows]), "Tickets");
  return XLSX.write(b, { type: "buffer", bookType: "xlsx" });
};
async function load(name, rows) {
  const blob = blobs.write(book(rows), "xlsx", { source: "company-intake", sourceId: id });
  return readWorkbookNow(id, intake.ingest(id, { name, blobId: blob.id, ext: "xlsx", chunks: [""], needsExtraction: true }));
}
const orders = () => db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n;
const before = orders();
const first = await load("tickets-novembre.xlsx", [["T-0001", "NRD 0001 - Hall", "Climatisation en panne", "EN COURS", "2026-11-02"]]);
// Unknown headers: nothing is created, and the sheet is offered for mapping.
assert.equal(orders(), before);
assert.deepEqual(first.unmapped.map((u) => [u.name, u.headers]), [["Tickets", ["Ticket", "Où", "Quoi", "Avancement", "Reçu le"]]]);
// Each column comes with the first cell found under it, so the owner maps from what the file says.
assert.equal(first.unmapped[0].samples.length, first.unmapped[0].headers.length);
assert.ok(first.unmapped[0].samples.every((x) => x));
const mapping = { headers: first.unmapped[0].headers, role: "corrective", columns: { reference: "Ticket", location: "Où", request: "Quoi", state: "Avancement", requestedOn: "Reçu le" } };
assert.throws(() => automation.saveLayout(id, { ...mapping, columns: { reference: "Ticket" } }), /at least the location/);
assert.throws(() => automation.saveLayout(id, { ...mapping, columns: { ...mapping.columns, location: "Colonne absente" } }), /not in this sheet/);
assert.throws(() => automation.saveLayout(id, { ...mapping, role: "inventory" }), /corrective register or a preventive/);
automation.saveLayout(id, mapping);
// The file already imported is read again with the mapping…
const reread = intake.rereadTables(id, { id: first.id, sheets: {} });
assert.equal(reread.cursor, reread.chunkCount);
assert.equal(orders(), before + 1);
// …and next month's file, same headers, needs nobody.
const second = await load("tickets-decembre.xlsx", [["T-0002", "NRD 0001 - Hall", "Fuite d’eau", "EN COURS", "2026-12-01"], ["T-0003", "NRD 0002 - Bureau", "Télécommande perdue", "EN COURS", "2026-12-02"]]);
assert.deepEqual([second.cursor === second.chunkCount, second.unmapped.length, orders()], [true, 0, before + 3]);
// The evidence still quotes the file as it was written.
assert.ok(second.actions.every((a) => a.status === "applied" && a.data.evidence.includes("T-000")), JSON.stringify(second.actions.map((a) => [a.status, a.error])));
// Another team's files are not read with this team's mapping.
assert.deepEqual(automation.layouts(id).length, 1);
// Forgetting it is the owner's act, under their name: the next file of this template is shown to them again.
const learned = automation.layouts(id)[0];
refusesRemoval(automation.removeLayout, learned.id);
assert.equal(automation.layouts(id).length, 1);
assert.deepEqual(automation.removeLayout(id, { id: learned.id, confirmed: true, decidedBy: "Camille Durand" }), []);
assert.deepEqual(db.prepare("SELECT note, extra FROM audit_entries WHERE company_id=? AND action='intake.layout' AND status='removed'").all(id).map((e) => [e.note, JSON.parse(e.extra).actor, JSON.parse(e.extra).layoutId]), [["corrective", "Camille Durand", learned.id]]);
// A mail route goes the same way, and the ones left keep their order.
const sorting = automation.mailRoutes(id), spare = sorting.at(-1);
refusesRemoval(automation.removeMailRoute, spare.id);
assert.equal(automation.mailRoutes(id).length, sorting.length);
assert.deepEqual(automation.removeMailRoute(id, { id: spare.id, confirmed: true, decidedBy: "Camille Durand" }).map((r) => r.id), sorting.slice(0, -1).map((r) => r.id));
assert.deepEqual(removedBy("intake.route"), ["Camille Durand"]);
console.log("Maintenance automation passed");
