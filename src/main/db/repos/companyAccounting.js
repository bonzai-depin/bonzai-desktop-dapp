import { randomUUID, createHash } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import { normalizeAccounting, invoiceEntry, entriesText, entriesBytes, entryDay, BOOKABLE_STATES } from "../../../shared/salesEntries.js";

/**
 * Sales entries for the team's accounting package. Only invoices already sent are booked, each
 * once: a file names the invoices it carried, and a later file leaves them out unless asked.
 * Nothing is sent anywhere: the owner downloads the file and imports it themselves.
 */
const company = (companyId) => { if (!get().db.prepare("SELECT id FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const name = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

function settingsOf(companyId) {
  const r = get().db.prepare("SELECT * FROM company_accounting_settings WHERE company_id=?").get(companyId);
  return r ? { ...JSON.parse(r.data), updatedBy: r.updated_by, updatedAt: r.updated_at } : null;
}
function invoicesOf(companyId) {
  return get().db.prepare("SELECT i.*, c.name AS client_name FROM company_billing_invoices i JOIN gmao_clients c ON c.id=i.client_id WHERE i.company_id=? AND i.number IS NOT NULL ORDER BY i.number").all(companyId)
    .map((r) => ({ ...JSON.parse(r.data || "{}"), id: r.id, clientId: r.client_id, clientName: r.client_name, number: r.number, status: r.status, currency: r.currency, totalCents: r.total_cents }));
}
function exportsOf(companyId) {
  return get().db.prepare("SELECT * FROM company_accounting_exports WHERE company_id=? ORDER BY created_at DESC").all(companyId)
    .map((r) => ({ id: r.id, createdAt: r.created_at, createdBy: r.created_by, filename: r.filename, lines: r.line_count, invoices: JSON.parse(r.invoices) }));
}

/** What the owner sees: the settings, what waits to be exported, and what changed after a file. */
export function state(companyId) {
  company(companyId);
  const settings = settingsOf(companyId), exports = exportsOf(companyId), invoices = invoicesOf(companyId);
  const carried = new Map();
  for (const e of [...exports].reverse()) for (const i of e.invoices) carried.set(i.id, { ...i, exportedAt: e.createdAt });
  const row = (i, extra = {}) => ({ id: i.id, number: i.number, client: i.clientName, issuedAt: i.issuedAt, totalCents: i.totalCents, ...extra });
  const waiting = invoices.filter((i) => BOOKABLE_STATES.includes(i.status) && !carried.has(i.id)).map((i) => row(i, { issue: settings ? invoiceEntry(i, settings, i.clientName).issue : "" }));
  // Already in the accounting package, then changed here: the entry there is the owner's to correct.
  const changed = invoices.filter((i) => carried.has(i.id) && (carried.get(i.id).totalCents !== i.totalCents || !BOOKABLE_STATES.includes(i.status))).map((i) => row(i, { exportedTotalCents: carried.get(i.id).totalCents, exportedAt: carried.get(i.id).exportedAt, status: i.status }));
  return {
    settings,
    clients: get().db.prepare("SELECT id,name FROM gmao_clients WHERE company_id=? ORDER BY name").all(companyId),
    waiting, changed,
    exports: exports.slice(0, 10).map((e) => ({ id: e.id, createdAt: e.createdAt, createdBy: e.createdBy, filename: e.filename, lines: e.lines, invoices: e.invoices.length })),
  };
}

export function saveSettings(companyId, input = {}) {
  company(companyId);
  const by = name(input.savedBy);
  if (!by) throw new Error("Say who is saving these accounts.");
  const settings = normalizeAccounting(input), db = get().db;
  const known = new Set(db.prepare("SELECT id FROM gmao_clients WHERE company_id=?").all(companyId).map((c) => c.id));
  for (const id of Object.keys(settings.clients)) if (!known.has(id)) delete settings.clients[id];
  db.prepare("INSERT INTO company_accounting_settings(company_id,data,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET data=excluded.data, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(companyId, JSON.stringify(settings), by, Date.now());
  audit.append(companyId, { kind: "action", action: "accounting.settingsSaved", status: "saved", note: `${settings.journalCode} ${settings.customerAccount} ${settings.revenueAccount}`, actor: by });
  return state(companyId);
}

/**
 * Produces the file and records which invoices it carried. `again` lists invoice ids to carry a
 * second time, for a file the accounting package never received.
 */
export function exportEntries(companyId, input = {}) {
  company(companyId);
  const by = name(input.exportedBy), settings = settingsOf(companyId), db = get().db;
  if (!by) throw new Error("Say who is exporting these entries.");
  if (!settings) throw new Error("Save the accounts before exporting.");
  const again = new Set(Array.isArray(input.again) ? input.again : []);
  const carried = new Set(exportsOf(companyId).flatMap((e) => e.invoices.map((i) => i.id)));
  const from = /^\d{8}$/.test(input.from || "") ? input.from : "", to = /^\d{8}$/.test(input.to || "") ? input.to : "";
  const lines = [], booked = [], skipped = [];
  for (const i of invoicesOf(companyId)) {
    if (!BOOKABLE_STATES.includes(i.status) || (carried.has(i.id) && !again.has(i.id))) continue;
    const day = Number.isFinite(i.issuedAt) ? entryDay(i.issuedAt) : "";
    if ((from && day < from) || (to && day > to)) continue;
    const entry = invoiceEntry(i, settings, i.clientName);
    if (entry.issue) { skipped.push({ id: i.id, number: i.number, issue: entry.issue }); continue; }
    lines.push(...entry.lines);
    booked.push({ id: i.id, number: i.number, totalCents: i.totalCents, day });
  }
  if (!booked.length) throw new Error("No invoice to export.");
  const text = entriesText(lines, settings.separator), bytes = entriesBytes(text), now = Date.now();
  const days = booked.map((b) => b.day).sort(), filename = `ecritures-ventes-${days[0]}-${days.at(-1)}.txt`;
  db.transaction(() => {
    db.prepare("INSERT INTO company_accounting_exports(id,company_id,created_at,created_by,filename,sha256,line_count,invoices) VALUES(?,?,?,?,?,?,?,?)")
      .run(randomUUID(), companyId, now, by, filename, createHash("sha256").update(bytes).digest("hex"), lines.length, JSON.stringify(booked.map(({ id, number, totalCents }) => ({ id, number, totalCents }))));
    audit.append(companyId, { kind: "action", action: "accounting.entriesExported", status: "exported", note: filename, records: booked.length, actor: by });
  })();
  return { filename, bytes, lines: lines.length, invoices: booked.length, skipped, state: state(companyId) };
}
