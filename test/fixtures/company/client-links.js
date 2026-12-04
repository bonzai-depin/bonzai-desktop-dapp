import assert from "node:assert/strict";
import http from "node:http";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as links from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "maintenance";
companies.save({ ...makeCharter({ name: "CLIM EXEMPLE", mission: id }), id, name: "CLIM EXEMPLE", status: "active" });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example", address: "1 rue Exemple" });
const other = ops.saveClient(id, { name: "AUTRE CLIENT", email: "contact@autre.example", address: "2 rue Exemple" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: other.id });
gmao.createWorkOrder(id, { siteId: north.id, type: "preventive", title: "Visite semestrielle", preventiveDueAt: Date.parse("2027-01-15T08:00:00Z") });
gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite bureau", description: "NOTE INTERNE" });
gmao.createWorkOrder(id, { siteId: south.id, title: "DOSSIER D’UN AUTRE CLIENT" });

const portal = createClientPortal({ log: {} });
const call = async (url, { method = "GET", now = Date.now(), headers = {} } = {}) => {
  const res = { headers: null, status: 0, body: null, headersSent: false, writeHead(status, h) { this.status = status; this.headers = h; this.headersSent = true; }, end(body) { this.body = body; } };
  await portal.handle({ method, url, headers }, res, now);
  return res;
};

// Nothing listens until the owner opens access for a client, by name and on purpose.
assert.equal(links.activeCount(), 0);
assert.equal((await portal.sync()).listening, false);
assert.throws(() => links.createLink(id, acme.id, { approvedBy: "Mme Responsable" }), /Confirmez/);
assert.throws(() => links.createLink(id, acme.id, { confirmed: true }), /qui ouvre/);
assert.throws(() => links.createLink(id, acme.id, { confirmed: true, approvedBy: "Mme Responsable", days: 4000 }), /1 à 366/);
assert.throws(() => links.createLink("another-company", acme.id, { confirmed: true, approvedBy: "X" }));

const t0 = Date.parse("2026-11-20T10:00:00Z"), DAY = 86400000;
const made = links.createLink(id, acme.id, { confirmed: true, approvedBy: "Mme Responsable", days: 30 }, t0);
assert.match(made.token, /^[A-Za-z0-9_-]{43}$/);
assert.equal(made.link.expiresAt, t0 + 30 * DAY);
// The secret is not stored and never comes back.
const stored = JSON.stringify(db.prepare("SELECT * FROM gmao_client_links").all());
assert.ok(!stored.includes(made.token) && !JSON.stringify(links.listLinks(id, acme.id)).includes(made.token));
assert.ok(!("tokenHash" in links.listLinks(id, acme.id)[0]));

// The link opens its client's view and nothing else.
assert.equal((await call(`/c/${made.token}`, { now: t0 })).status, 308);
const page = await call(`/c/${made.token}/`, { now: t0 });
assert.equal(page.status, 200);
assert.match(page.body, /ACME/);
assert.match(page.body, /Visite semestrielle/);
assert.ok(!page.body.includes("AUTRE CLIENT") && !page.body.includes("SITE SUD") && !page.body.includes("NOTE INTERNE"));
assert.ok(!/<script/i.test(page.body) && page.body.includes('href="planning.csv"'));
assert.match(page.headers["Content-Security-Policy"], /default-src 'none'/);
assert.equal(page.headers["Cache-Control"], "no-store");
assert.equal(page.headers["Referrer-Policy"], "no-referrer");
assert.match((await call(`/c/${made.token}/`, { now: t0, headers: { "accept-language": "en-GB,en;q=0.9" } })).body, /Preventive planning/);
// The visitor's choice on the page wins over the browser, and an unknown one is ignored.
assert.match((await call(`/c/${made.token}/?lang=ja`, { now: t0, headers: { "accept-language": "en-GB,en;q=0.9" } })).body, /<html lang="ja">[\s\S]*予防点検計画/);
assert.match((await call(`/c/${made.token}/?lang=tlh`, { now: t0, headers: { "accept-language": "es-ES" } })).body, /<html lang="es">/);
assert.match((await call(`/c/${made.token}/`, { now: t0 })).body, /<html lang="fr">/);

const csv = await call(`/c/${made.token}/interventions.csv`, { now: t0 });
assert.equal(csv.status, 200);
assert.match(csv.headers["Content-Disposition"], /interventions\.csv/);
assert.equal(csv.body.toString("utf8").trim().split("\r\n").length, 3);
assert.equal((await call(`/c/${made.token}/planning.csv`, { now: t0 })).body.toString("utf8").trim().split("\r\n").length, 2);
const xlsx = await call(`/c/${made.token}/suivi.xlsx`, { now: t0 });
assert.equal(xlsx.body.subarray(0, 2).toString(), "PK");

// Everything else gets one and the same refusal, and writing is never possible.
const refusals = [`/`, `/c/`, `/c/${"A".repeat(43)}/`, `/c/${made.token}/../x`, `/c/${made.token}/gmao.db`, `/c/${made.token.slice(0, 42)}/`, `/snapshot`];
for (const url of refusals) {
  const r = await call(url, { now: t0 });
  assert.deepEqual([r.status, r.body], [404, "Lien inconnu ou expiré.\n"], url);
}
assert.equal((await call(`/c/${made.token}/`, { method: "POST", now: t0 })).status, 404);

// Reads are counted, and the audit trail keeps the opening, the day's first read and every file taken.
const row = links.listLinks(id, acme.id)[0];
assert.equal(row.accessCount, 8);
const trail = () => audit.all(id).map((e) => e.action).filter((a) => String(a).startsWith("gmao.clientLink"));
assert.deepEqual(trail().sort(), ["gmao.clientLink.access", "gmao.clientLink.access", "gmao.clientLink.access", "gmao.clientLink.access", "gmao.clientLink.create"]);
await call(`/c/${made.token}/`, { now: t0 + DAY });
assert.equal(trail().filter((a) => a === "gmao.clientLink.access").length, 5);
assert.equal(audit.verify(id).firstBrokenSeq, null, "the audit chain stays intact");

// A link expires by itself, and a second client's link never opens the first client's data.
assert.equal((await call(`/c/${made.token}/`, { now: t0 + 30 * DAY })).status, 404);
const second = links.createLink(id, other.id, { confirmed: true, approvedBy: "Mme Responsable", days: 1 }, t0);
const otherPage = await call(`/c/${second.token}/`, { now: t0 });
assert.ok(otherPage.body.includes("AUTRE CLIENT") && !otherPage.body.includes("ACME") && !otherPage.body.includes("SITE NORD"));

// Revocation is immediate and per link.
links.revokeLink(id, made.link.id, { revokedBy: "Mme Responsable" }, t0 + 1000);
assert.equal((await call(`/c/${made.token}/`, { now: t0 + 2000 })).status, 404);
assert.equal((await call(`/c/${second.token}/`, { now: t0 + 2000 })).status, 200);
assert.equal(links.listLinks(id, acme.id)[0].revokedBy, "Mme Responsable");
assert.throws(() => links.revokeLink(id, "missing"));

// Junk traffic never stops a valid link. Behind a tunnel every visitor shares one address, so a
// stranger who knows the hostname must not be able to shut the owner's clients out.
const t1 = t0 + 10 * 60000;
for (let i = 0; i < 200; i++) await call(`/c/${"B".repeat(43)}/`, { now: t1 });
assert.equal((await call(`/c/${second.token}/`, { now: t1 })).status, 200);
assert.equal((await call(`/c/${second.token}/planning.csv`, { now: t1 })).status, 200);
// Only requests that name no usable link are slowed, and only for a while.
assert.equal((await call(`/c/${"B".repeat(43)}/`, { now: t1 })).status, 429);
assert.equal((await call(`/t/${"B".repeat(43)}/`, { now: t1 })).status, 429);
assert.equal((await call(`/c/${"B".repeat(43)}/`, { now: t1 + 61000 })).status, 404);
// A usable link asking for a file that does not exist is answered plainly and is not a miss.
for (let i = 0; i < 60; i++) assert.equal((await call(`/c/${second.token}/nothing.txt`, { now: t1 + 120000 })).status, 404);
assert.equal((await call(`/c/${"B".repeat(43)}/`, { now: t1 + 120000 })).status, 404);

// The public address is the owner's tunnel: https only, no credentials.
assert.throws(() => links.savePortalSettings({ publicUrl: "http://suivi.exemple.fr" }), /https/);
assert.throws(() => links.savePortalSettings({ publicUrl: "https://user:pw@suivi.exemple.fr" }), /identifiant/);
assert.throws(() => links.savePortalSettings({ port: 80 }), /1024/);
assert.equal(links.savePortalSettings({ publicUrl: "https://suivi.exemple.fr/", port: 47999 }).publicUrl, "https://suivi.exemple.fr");
assert.equal(links.linkUrl("TOKEN"), "https://suivi.exemple.fr/c/TOKEN/");

// The listener runs only while a link is usable, and only on this computer.
const live = links.createLink(id, acme.id, { confirmed: true, approvedBy: "Mme Responsable", days: 1 });
const free = await new Promise((done) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); }); });
links.savePortalSettings({ port: free, publicUrl: "" });
const up = await portal.sync();
assert.deepEqual([up.listening, up.address], [true, `http://127.0.0.1:${free}`]);
const fetched = await fetch(`http://127.0.0.1:${free}/c/${live.token}/`);
assert.equal(fetched.status, 200);
assert.match(await fetched.text(), /ACME/);
assert.equal((await fetch(`http://127.0.0.1:${free}/c/${live.token}/`, { method: "DELETE" })).status, 404);
links.revokeLink(id, live.link.id);
links.revokeLink(id, second.link.id);
assert.equal(links.activeCount(), 0);
assert.equal((await portal.sync()).listening, false);
await assert.rejects(fetch(`http://127.0.0.1:${free}/c/${live.token}/`));
await portal.stop();
console.log("Client links passed");
