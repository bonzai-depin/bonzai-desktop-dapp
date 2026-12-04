import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { get, BEFORE } from "./connection-upgrade.js";
import { runMigrations } from "../../../src/main/db/migrate.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as clientLinks from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import * as approvals from "../../../src/main/db/repos/gmaoQuoteApprovals.js";
import * as manuals from "../../../src/main/db/repos/gmaoManuals.js";
import * as accounting from "../../../src/main/db/repos/companyAccounting.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import { exportClientView } from "../../../src/main/db/repos/gmaoClientPortal.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// The owner's real data goes through exactly this on the next launch: a database that stopped at
// 0031, holding clients, sites, work orders, a quote, a client link and files waiting for review,
// takes every later migration through the app's own runner. A migration that fails here would
// stop their app from starting; a row that reads differently afterwards would lose their work.
const { db } = get(), now = Date.UTC(2026, 10, 18, 9), id = "upgrade";
const tables = () => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
assert.ok(!tables().has("gmao_technician_links") && !tables().has("gmao_policies"), "the starting schema is the one before the revamp");

// Rows written for the old schema: named values, and whatever else that schema demanded.
const put = (table, values) => {
  const row = {};
  for (const c of db.prepare(`PRAGMA table_info(${table})`).all()) {
    if (Object.hasOwn(values, c.name)) row[c.name] = values[c.name];
    else if (c.pk) row[c.name] = randomUUID();
    else if (c.notnull && c.dflt_value == null) row[c.name] = /INT|REAL|NUM/i.test(c.type) ? now : "x";
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")})`).run(...names.map((n) => row[n]));
  return row;
};
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
gmao.bootstrap(id);
const acme = ops.saveClient(id, { name: "ACME" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
// Written as that version wrote it: today's code files a work order with columns it did not have.
const order = put("gmao_work_orders", { company_id: id, site_id: north.id, work_order_number: "OT-2026-00001", type: "corrective", status: "reported", priority: "P2", title: "Fuite groupe froid", source: "manual", reported_at: now, received_at: now, client_oi_number: "PO-9", assignee_human: "A. Martin", quote_status: "not_required", on_call: 0, service_acceptance: 0, created_at: now, updated_at: now });
const token = "T".repeat(43);
put("gmao_client_links", { company_id: id, client_id: acme.id, token_hash: createHash("sha256").update(token).digest("hex"), created_by: "Owner", created_at: now, expires_at: now + 30 * 86400000, revoked_at: null, revoked_by: null, last_access_at: null });
const source = put("company_intake_sources", { company_id: id, fingerprint: "f1", name: "Bon d’intervention.pdf", data: "{}", status: "review", created_at: now, updated_at: now });
const columns = db.prepare("PRAGMA table_info(company_intake_actions)").all().map((c) => c.name);
put("company_intake_actions", { company_id: id, source_id: source.id, ...(columns.includes("data") ? { data: "{}" } : {}), ...(columns.includes("status") ? { status: "proposed" } : {}), ...(columns.includes("type") ? { type: "maintenance_document" } : {}) });
const before = { orders: db.prepare("SELECT * FROM gmao_work_orders WHERE company_id=?").all(id), links: db.prepare("SELECT * FROM gmao_client_links").all(), actions: db.prepare("SELECT * FROM company_intake_actions").all(), clients: db.prepare("SELECT * FROM gmao_clients").all() };
assert.deepEqual([before.orders.length, before.links.length, before.actions.length], [1, 1, 1]);

// The app's own runner, over the real migration files.
const here = path.dirname(fileURLToPath(import.meta.url));
fs.rmSync(path.join(here, "migrations"), { force: true });
fs.symlinkSync(path.resolve("src/main/db/migrations"), path.join(here, "migrations"));
const files = fs.readdirSync(path.resolve("src/main/db/migrations")).filter((n) => n.endsWith(".sql")).sort();
const ran = runMigrations();
assert.deepEqual(ran.applied, files.filter((n) => n >= BEFORE), "every later migration applies, in order");
assert.deepEqual(ran.skipped, files.filter((n) => n < BEFORE), "nothing already applied is run again");
assert.deepEqual(runMigrations().applied, [], "a second launch applies nothing");
assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

// Nothing the owner had was changed: every old column of every old row reads as before.
const same = (table, rows) => { for (const old of rows) { const cur = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(old.id); for (const k of Object.keys(old)) assert.deepEqual(cur[k], old[k], `${table}.${k}`); } };
// A team that already had work is not shown the first-steps guide after the upgrade.
assert.ok(db.prepare("SELECT dismissed_at FROM gmao_first_run WHERE company_id=?").get(id)?.dismissed_at > 0);
same("gmao_work_orders", before.orders); same("gmao_client_links", before.links); same("company_intake_actions", before.actions); same("gmao_clients", before.clients);

// And everything built since reads that data: the old link opens, with none of the new rights.
const link = clientLinks.resolve(token, now + 1000);
assert.deepEqual([link.clientId, !!link.canRequest, !!link.canApprove], [acme.id, false, false]);
assert.equal(clientLinks.submitRequest(link, { subject: "Panne" }, now), null);
assert.equal(approvals.submitApproval(link, { quote: "x", name: "C. Petit", agree: true }, now), null);
assert.ok(exportClientView(id, acme.id, { locale: "fr" }).html.includes("Fuite groupe froid"));
assert.ok(gmao.snapshot(id, now).workOrders.some((o) => o.id === order.id));
assert.ok(brief(id, { now }).sections);
assert.ok(intake.snapshot(id));
assert.deepEqual([manuals.list(id).manuals.length, accounting.state(id).settings, technicians.listLinks(id).length], [0, null, 0]);
// New work starts on the upgraded data: a technician link for the name already on the work order.
const made = technicians.createLink(id, { technician: "A. Martin", approvedBy: "Owner", confirmed: true, days: 7 }, now);
assert.deepEqual(technicians.jobs(technicians.resolve(made.token, now), now).jobs.map((j) => j.title), ["Fuite groupe froid"]);
assert.deepEqual([technicians.listLinks(id)[0].refusedCount, technicians.listLinks(id)[0].pending], [0, 0]);
console.log("Schema upgrade passed");
