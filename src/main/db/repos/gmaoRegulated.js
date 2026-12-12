import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as attestations from "./gmaoAttestations.js";
import * as fluids from "./gmaoFluidForms.js";
import { createWorkOrder } from "./gmao.js";
import { regulatedDue, REGULATED_LINES, MAINTENANCE_SOON_DAYS } from "../../../shared/regulatedDue.js";
import { daysLater } from "../../../shared/maintenanceAttestation.js";
import { instantAt } from "../../../shared/proposalDay.js";

/**
 * What the regulated outputs owe today, for the owner's brief (regulatedDue.js), and the one thing the brief
 * offers about it: a preventive work order for a maintenance that is due, created on the owner's click, under
 * their name. Everything else is read from the dossiers; nothing is sent, declared or planned on its own.
 */
const db = () => get().db;
const STILL_OPEN = "status NOT IN ('completed','cancelled')";
const numberOf = (w) => w.client_oi_number || w.work_order_number;
const openFor = (companyId) => db().prepare(`SELECT id, asset_id, work_order_number, client_oi_number FROM gmao_work_orders
  WHERE company_id=? AND type='preventive' AND ${STILL_OPEN} AND asset_id IS NOT NULL ORDER BY COALESCE(scheduled_at, preventive_due_at), created_at, rowid`).all(companyId)
  .map((w) => ({ assetId: w.asset_id, workOrderId: w.id, order: numberOf(w) }));

/** The brief's lines: `{ today, lines: { code: [line] } }`, each line `{ code, count, params, refs }`. */
export function due(companyId, { now = Date.now(), siteIds = null } = {}) {
  const { rows, today } = attestations.standing(companyId, { now });
  const owed = regulatedDue({ rows, holders: fluids.holders(companyId), open: openFor(companyId), today });
  const lines = {};
  for (const code of REGULATED_LINES) {
    // Under a client filter, only that client's sites.
    const kept = owed[code].filter((e) => !siteIds || siteIds.includes(e.siteId));
    lines[code] = kept.length ? [{ code, count: kept.length, params: {}, refs: kept.slice(0, 50).map((e) => ({ type: "regulated", id: `${code}:${e.assetId}`, label: [e.equipment, e.site].filter(Boolean).join(" · ").slice(0, 160), ...e })) }] : [];
  }
  return { today, lines };
}

/**
 * Opens the preventive work order of a maintenance that is due, on its equipment, with the day it is due by on
 * the sites' clock. Only for an equipment inside the rule's range, and only one at a time: with a work order
 * already open for it, that one is returned and nothing is created. The title and description are the window's
 * words, in the owner's language. Nothing is scheduled: the week's proposal places it like any other.
 */
export function plan(companyId, input = {}, now = Date.now()) {
  const by = String(input.plannedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who plans this.");
  return db().transaction(() => {
    const { rows, today, zone } = attestations.standing(companyId, { now });
    const row = rows.find((r) => r.assetId === input.assetId && r.scope === "in");
    if (!row) throw new Error("Equipment not found in this team.");
    const existing = openFor(companyId).find((o) => o.assetId === row.assetId);
    if (existing) return { workOrderId: existing.workOrderId, number: existing.order, existing: true };
    const asset = db().prepare("SELECT id, site_id, criticality FROM gmao_assets WHERE id=? AND company_id=?").get(row.assetId, companyId);
    // Two years after the last visit; with none on record, the end of the notice the brief gives.
    const dueDate = row.last ? row.dueDate : daysLater(today, MAINTENANCE_SOON_DAYS), dueAt = instantAt(`${dueDate}T00:00`, zone);
    const created = createWorkOrder(companyId, { siteId: asset.site_id, assetId: asset.id, type: "preventive", priority: asset.criticality, title: String(input.title || "").trim().slice(0, 160),
      description: String(input.description || "").trim().slice(0, 600), source: "regulated_maintenance", scheduledAt: null, preventiveDueAt: dueAt, interventionDueAt: dueAt, restorationDueAt: null });
    const number = created.clientOiNumber || created.workOrderNumber;
    audit.append(companyId, { kind: "gmao", action: "gmao.maintenancePlanned", status: "created", note: `${number} · ${dueDate}`, assetId: asset.id, workOrderId: created.id, actor: by });
    return { workOrderId: created.id, number, dueDate, existing: false };
  })();
}
