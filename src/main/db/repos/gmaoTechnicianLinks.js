import { outwardEquipment } from "../../../shared/equipmentLabel.js";
import { providerName } from "../../../shared/providerName.js";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as audit from "./audit.js";
import * as blobs from "../blobs.js";
import * as intake from "./companyIntake.js";
import { linkUrl as clientLinkUrl, portalSettings, MAX_DAYS } from "./gmaoClientLinks.js";
import { normalizeFieldReport, fieldReportText, FIELD_LIMITS } from "../../../shared/fieldReport.js";
import { captureMetadata } from "../../../shared/fieldCapture.js";
import { powerScope } from "../../../shared/maintenanceAttestation.js";
import { validZone, instantAt } from "../../../shared/proposalDay.js";
import { sitesZone } from "./companyZone.js";

/**
 * Revocable links that let one technician see the work orders assigned to them and send back what
 * they did, from a phone. This is a write path from outside into this device, so it is narrower
 * than the client's page in every way that matters:
 *  - a link opens only the open work orders whose technician is the link's technician;
 *  - what is sent is bounded, typed and checked, then kept as an original file and a proposal in
 *    the ordinary review; nothing a technician sends files itself, reaches a client or touches money;
 *  - each entry carries a key chosen by the phone, so one queued without signal and sent twice is
 *    kept once;
 *  - a report is not lost because the office moved before the network did: one for a work order
 *    closed or given to someone else since, which its technician held when the visit took place,
 *    is kept for the owner's reading and never filed by code;
 *  - the phone is told what its own report lacks against its work order (keys only), so that the
 *    technician can complete it; a report sent again for the same work order before the owner
 *    decided the first takes its place in the review;
 *  - the link is a 256-bit secret of which only the SHA-256 is stored, and revoking it is immediate;
 *  - the link belongs to the first phone that uses it: a forwarded link opens nothing elsewhere
 *    until the owner, by name, releases it.
 */
const DAY = 86400000;
export const MAX_ENTRIES_PER_HOUR = 40;
/** What one link may have waiting for the owner's review. A leaked link cannot fill the disk past this. */
export const MAX_PENDING_PER_LINK = 60;
/** Below this, nothing more is taken from outside: the database and the app need room to keep working. */
export const MIN_FREE_BYTES = 300 * 1024 * 1024;
const hash = (token) => createHash("sha256").update(String(token)).digest("hex");
const db = () => get().db;
const same = (a, b) => String(a ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase() === String(b ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
const view = (r) => ({ id: r.id, technician: r.technician, createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at, revokedAt: r.revoked_at, revokedBy: r.revoked_by, lastAccessAt: r.last_access_at, accessCount: r.access_count, refusedCount: r.refused_count || 0, refusedAt: r.refused_at || null, boundAt: r.bound_at || null, otherDeviceCount: r.other_device_count || 0, otherDeviceAt: r.other_device_at || null, refusedReason: r.refused_reason || null });
// A refusal the phone can act on carries a code; anything else is a fault of this device and is retried.
const bad = (code, message) => Object.assign(new Error(message), { code });
const trail = (companyId, action, note, extra = {}) => audit.append(companyId, { kind: "action", role: "Owner", action, status: "executed", note: String(note).slice(0, 500), ...extra });

export const linkUrl = (token, settings = portalSettings()) => clientLinkUrl(token, settings).replace(/\/c\/([^/]+)\/$/, "/t/$1/");

/** Opening field access is the owner's explicit, named decision for one technician. */
export function createLink(companyId, input = {}, now = Date.now()) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
  const technician = String(input.technician || "").normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, 120), days = Number(input.days ?? 30), by = String(input.approvedBy || "").trim().slice(0, 120);
  if (!technician) throw new Error("Name the technician this link is for.");
  if (input.confirmed !== true) throw new Error("Confirm opening field access for this technician.");
  if (!by) throw new Error("Name who approves this.");
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error("A link lasts from 1 to 366 days.");
  const token = randomBytes(32).toString("base64url"), id = randomUUID();
  db().prepare("INSERT INTO gmao_technician_links (id, company_id, technician, token_hash, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)").run(id, companyId, technician, hash(token), by, now, now + days * DAY);
  trail(companyId, "gmao.technicianLink.create", `Accès terrain ouvert pour ${technician} par ${by}, ${days} jour(s).`);
  // The secret leaves this function once and is never readable again.
  return { link: view(db().prepare("SELECT * FROM gmao_technician_links WHERE id=?").get(id)), token, url: linkUrl(token) };
}
export function revokeLink(companyId, linkId, input = {}, now = Date.now()) {
  const row = owned("gmao_technician_links", companyId, linkId), by = String(input.revokedBy || "Owner").trim().slice(0, 120);
  if (!row.revoked_at) {
    db().prepare("UPDATE gmao_technician_links SET revoked_at=?, revoked_by=? WHERE id=?").run(now, by, linkId);
    trail(companyId, "gmao.technicianLink.revoke", `Accès terrain révoqué pour ${row.technician} par ${by}.`);
  }
  return view(db().prepare("SELECT * FROM gmao_technician_links WHERE id=?").get(linkId));
}
export function listLinks(companyId) {
  const entries = new Map(db().prepare("SELECT link_id, count(*) n, max(received_at) last FROM gmao_field_entries WHERE company_id=? GROUP BY link_id").all(companyId).map((r) => [r.link_id, r]));
  return db().prepare("SELECT * FROM gmao_technician_links WHERE company_id=? ORDER BY created_at DESC LIMIT 200").all(companyId).map((r) => ({ ...view(r), entries: entries.get(r.id)?.n || 0, lastEntryAt: entries.get(r.id)?.last || null, pending: pendingCount(r.id) }));
}
/** Entries of a link still waiting to be read or decided. */
export const pendingCount = (linkId) => db().prepare("SELECT count(*) n FROM gmao_field_entries e JOIN company_intake_sources s ON s.id=e.source_id WHERE e.link_id=? AND s.status IN ('queued','processing','review')").get(linkId).n;
/**
 * An entry this device did not take: "space" (disk nearly full) or "pending" (too many waiting).
 * Counted on the link for the owner, and written to the journal once a day per reason.
 */
export function noteRefusal(link, reason, now = Date.now()) {
  const row = db().prepare("SELECT refused_at, refused_reason FROM gmao_technician_links WHERE id=?").get(link.id);
  if (!row) return;
  db().prepare("UPDATE gmao_technician_links SET refused_count=refused_count+1, refused_at=?, refused_reason=? WHERE id=?").run(now, reason, link.id);
  if (row.refused_reason !== reason || !row.refused_at || Math.floor(row.refused_at / DAY) !== Math.floor(now / DAY))
    trail(link.companyId, "gmao.fieldEntry.refused", reason === "space" ? `Envoi de ${link.technician} non reçu : espace disque insuffisant sur cet appareil. Le téléphone le garde.` : `Envoi de ${link.technician} non reçu : trop d’envois attendent votre relecture. Le téléphone le garde.`);
}
/** Why an entry was not taken, as the owner is told (gmao_field_refusals.reason). */
export const REFUSAL_REASONS = Object.freeze(["closed", "reassigned", "unknown_order", "invalid", "photo"]);
/** How many refusals a link keeps: a phone that keeps sending cannot fill the table. */
export const MAX_REFUSALS_PER_LINK = 50;
/**
 * Notes an entry this device refused for good, once an entry: which work order it named and why. The phone is told
 * only that it was refused; the owner is told here, because the report is still on that phone and nowhere else.
 */
function refusal(link, key, reason, workOrderId, now) {
  if (db().prepare("SELECT 1 FROM gmao_field_refusals WHERE link_id=? AND entry_key=?").get(link.id, key)) return;
  db().prepare("INSERT INTO gmao_field_refusals(id,company_id,link_id,entry_key,work_order_id,reason,refused_at) VALUES(?,?,?,?,?,?,?)").run(randomUUID(), link.companyId, link.id, key, workOrderId || null, reason, now);
  db().prepare("DELETE FROM gmao_field_refusals WHERE link_id=? AND id NOT IN (SELECT id FROM gmao_field_refusals WHERE link_id=? ORDER BY refused_at DESC, rowid DESC LIMIT ?)").run(link.id, link.id, MAX_REFUSALS_PER_LINK);
  // Its own entry in the journal: "refused" there is an entry the device could not take yet and the phone sends again.
  trail(link.companyId, "gmao.fieldEntry.rejected", `Envoi de ${link.technician} refusé (${reason}). Il reste sur son téléphone.`, { ...(workOrderId ? { workOrderId } : {}), reason });
}
/**
 * The entries refused since `since`, newest last: who sent each, for which work order, and why. A work order that
 * is another technician's now is named with who holds it.
 */
export function refusals(companyId, since = 0) {
  return db().prepare(`SELECT r.id, r.work_order_id, r.reason, r.refused_at, l.technician, o.site_id, o.work_order_number, o.client_oi_number, o.title, o.status, o.assignee_human
    FROM gmao_field_refusals r JOIN gmao_technician_links l ON l.id=r.link_id LEFT JOIN gmao_work_orders o ON o.id=r.work_order_id AND o.company_id=r.company_id
    WHERE r.company_id=? AND r.refused_at>=? ORDER BY r.refused_at, r.rowid LIMIT 200`).all(companyId, since)
    .map((r) => ({ id: r.id, reason: REFUSAL_REASONS.includes(r.reason) ? r.reason : "invalid", refusedAt: r.refused_at, technician: r.technician, workOrderId: r.title ? r.work_order_id : null, siteId: r.site_id || null,
      workOrder: r.title ? `${r.client_oi_number || r.work_order_number} · ${r.title}` : "", status: r.status || "", assignee: r.assignee_human || "" }));
}
/** The names the team already plans with: what a link can be opened for without typing. */
export function technicians(companyId) {
  return db().prepare("SELECT DISTINCT assignee_human AS name FROM gmao_work_orders WHERE company_id=? AND assignee_human IS NOT NULL AND trim(assignee_human)!='' ORDER BY 1 LIMIT 200").all(companyId).map((r) => r.name.trim());
}
export const activeCount = (now = Date.now()) => db().prepare("SELECT count(*) n FROM gmao_technician_links WHERE revoked_at IS NULL AND expires_at > ?").get(now).n;

/** The link a secret opens, or nothing: unknown, expired and revoked are indistinguishable from outside. */
export function resolve(token, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(token || ""))) return null;
  const row = db().prepare("SELECT * FROM gmao_technician_links WHERE token_hash=?").get(hash(token));
  if (!row || row.revoked_at || row.expires_at <= now) return null;
  return { id: row.id, companyId: row.company_id, technician: row.technician, lastAccessAt: row.last_access_at, bound: !!row.device_hash };
}

const DEVICE = /^[A-Za-z0-9_-]{43}$/;
/** Whether the secret a request carries is the one of the phone this link belongs to. */
export function sameDevice(link, presented) {
  const row = db().prepare("SELECT device_hash FROM gmao_technician_links WHERE id=?").get(link.id);
  if (!row?.device_hash || !DEVICE.test(String(presented || ""))) return false;
  return timingSafeEqual(Buffer.from(hash(presented), "hex"), Buffer.from(row.device_hash, "hex"));
}
/** A secret for a phone that has none yet. Nothing is kept until the phone sends it back. */
export const newDeviceSecret = () => randomBytes(32).toString("base64url");
/**
 * Gives a link with no phone to the phone that presents its secret. Only a secret the phone sent
 * back binds: one handed out in an answer that never arrived binds nothing, so the phone can ask
 * again. A phone bound before a release presents the secret it kept, and what it queued still
 * sends. Returns false if another phone took the link first.
 */
export function bindDevice(link, presented, now = Date.now()) {
  if (!DEVICE.test(String(presented || ""))) return false;
  const done = db().prepare("UPDATE gmao_technician_links SET device_hash=?, bound_at=? WHERE id=? AND device_hash IS NULL").run(hash(presented), now, link.id);
  if (!done.changes) return sameDevice(link, presented);
  trail(link.companyId, "gmao.technicianLink.bind", `Lien terrain de ${link.technician} lié au téléphone qui vient de l’utiliser.`);
  return true;
}
/** Another device tried a link that has its phone: counted for the owner, noted once a day. */
export function noteOtherDevice(link, now = Date.now()) {
  const row = db().prepare("SELECT other_device_at FROM gmao_technician_links WHERE id=?").get(link.id);
  db().prepare("UPDATE gmao_technician_links SET other_device_count=other_device_count+1, other_device_at=? WHERE id=?").run(now, link.id);
  if (!row?.other_device_at || Math.floor(row.other_device_at / DAY) !== Math.floor(now / DAY))
    audit.append(link.companyId, { kind: "action", role: "Owner", action: "gmao.technicianLink.otherDevice", status: "refused", note: `Lien terrain de ${link.technician} essayé depuis un autre appareil que son téléphone : rien n’a été ouvert.` });
}
/** The owner, by name, lets a link take a new phone: the technician lost theirs, or cleared it. */
export function releaseLink(companyId, linkId, input = {}, now = Date.now()) {
  const row = owned("gmao_technician_links", companyId, linkId), by = String(input.releasedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  if (row.revoked_at || row.expires_at <= now) throw new Error("This link is no longer active.");
  if (row.device_hash) {
    db().prepare("UPDATE gmao_technician_links SET device_hash=NULL, bound_at=NULL, other_device_count=0, other_device_at=NULL WHERE id=?").run(linkId);
    trail(companyId, "gmao.technicianLink.release", `Lien terrain de ${row.technician} libéré de son téléphone par ${by} : le prochain téléphone qui l’utilise le prend.`);
  }
  return view(db().prepare("SELECT * FROM gmao_technician_links WHERE id=?").get(linkId));
}
export function recordAccess(link, now = Date.now()) {
  db().prepare("UPDATE gmao_technician_links SET last_access_at=?, access_count=access_count+1 WHERE id=?").run(now, link.id);
  if (!link.lastAccessAt || Math.floor(link.lastAccessAt / DAY) !== Math.floor(now / DAY)) trail(link.companyId, "gmao.technicianLink.access", `Page terrain consultée à distance (${link.technician}).`);
}

/** What the maintenance plan of a work order asks as evidence; nothing for an order with no plan. */
const planAsks = (order) => {
  if (!order.maintenance_plan_id) return [];
  try { const v = JSON.parse(db().prepare("SELECT evidence_requirements FROM gmao_maintenance_plans WHERE id=? AND company_id=?").get(order.maintenance_plan_id, order.company_id)?.evidence_requirements || "[]"); return Array.isArray(v) ? v.map(String) : []; }
  catch { return []; }
};
const isoDay = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().slice(0, 10) : null);
const assigned = (link) => db().prepare("SELECT o.*, s.name AS site_name, s.address AS site_address, s.commune AS site_commune FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id WHERE o.company_id=? AND o.status NOT IN ('completed','cancelled') AND o.assignee_human IS NOT NULL ORDER BY COALESCE(o.scheduled_at, o.preventive_due_at, o.received_at, o.reported_at) LIMIT 2000")
  .all(link.companyId).filter((o) => same(o.assignee_human, link.technician));

/**
 * What a technician sees: the open work orders assigned to them, with what is needed to get there
 * and do the job. No price, no client contract, no other technician's work, no internal identifier
 * beyond the opaque key a report is sent back with.
 */
/** The machine of one of this link's open jobs, or null when the job is not this technician's. */
export function jobAsset(link, key) {
  const order = assigned(link).find((o) => o.id === key);
  return order ? { assetId: order.asset_id || null } : null;
}
export function jobs(link, now = Date.now()) {
  const assets = new Map(db().prepare("SELECT id, asset_code, equipment_type, brand, model_reference, power_kw FROM gmao_assets WHERE company_id=?").all(link.companyId).map((a) => [a.id, a]));
  const plans = new Map(db().prepare("SELECT id, checklist FROM gmao_maintenance_plans WHERE company_id=?").all(link.companyId).map((p) => [p.id, p.checklist]));
  const checklist = (id) => { try { const v = JSON.parse(plans.get(id) || "[]"); return (Array.isArray(v) ? v : []).map((c) => String(typeof c === "string" ? c : c?.label || c?.name || "").trim().slice(0, 200)).filter(Boolean).slice(0, FIELD_LIMITS.checklist); } catch { return []; } };
  const sent = new Map(db().prepare("SELECT work_order_id, count(*) n FROM gmao_field_entries WHERE link_id=? GROUP BY work_order_id").all(link.id).map((r) => [r.work_order_id, r.n]));
  return {
    technician: link.technician,
    provider: providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(link.companyId)?.name),
    generatedAt: now,
    jobs: assigned(link).slice(0, 100).map((o) => {
      const a = assets.get(o.asset_id);
      return {
        key: o.id, reference: o.client_oi_number || o.work_order_number, type: o.type === "preventive" ? "preventive" : "corrective", priority: o.priority || "",
        title: o.title, description: String(o.description || "").slice(0, 2000), site: o.site_name, address: [o.site_address, o.site_commune].filter(Boolean).join(", "), location: o.location_detail || "",
        contact: [o.requester_name, o.requester_contact].filter(Boolean).join(" · "), equipment: outwardEquipment(a, { detail: true }),
        plannedAt: o.scheduled_at || null, dueOn: isoDay(o.preventive_due_at), checklist: checklist(o.maintenance_plan_id), reportsSent: sent.get(o.id) || 0,
        // What the work order's plan asks of its report, so that the phone can say what is missing before the
        // technician leaves the site, with no signal. This device checks again when the report arrives.
        asks: planAsks(o).filter((k) => k === "photo"),
        // A maintenance visit on a system of 4 to 70 kW: its report asks the six items the attestation must state.
        ...(o.type === "preventive" && powerScope(a?.power_kw) === "in" ? { annex: true } : {}),
      };
    }),
  };
}

const MAGIC = { jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) };
function image(value, role) {
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(value?.data || ""));
  if (!m) throw bad("photo", "A photo must be a JPEG or PNG image.");
  const ext = m[1] === "jpeg" ? "jpg" : "png", bytes = Buffer.from(m[2], "base64");
  if (!bytes.length || bytes.length > FIELD_LIMITS.photoBytes || !MAGIC[ext](bytes)) throw bad("photo", "A photo must be a JPEG or PNG image of at most 2.5 MB.");
  return { bytes, ext, role };
}

/**
 * Whether a technician held a work order at some moment between two instants, as the order's journal says. Each
 * entry that names who holds it (its creation, a slot, a state change) opens a period that the next such entry
 * closes; closing an order does not take it from its technician. An entry that changes the technician also says
 * who held the order until then, which covers an order opened before its journal named anyone. An order whose
 * journal never named anyone has been its present technician's since it was opened. Outside those periods nobody
 * is proven to have held it, and a report is refused.
 */
function heldDuring(order, technician, from, to) {
  const named = db().prepare("SELECT happened_at AS at, json_extract(evidence,'$.assigneeHuman') AS who, json_extract(evidence,'$.previousAssigneeHuman') AS was FROM gmao_work_order_events WHERE company_id=? AND work_order_id=? AND json_valid(evidence) AND json_type(evidence,'$.assigneeHuman') IS NOT NULL ORDER BY happened_at, rowid").all(order.company_id, order.id);
  const opened = Math.min(...[order.reported_at, order.created_at].map(Number).filter((v) => v > 0), Infinity);
  const periods = named.length ? [{ who: named[0].was, from: opened, to: named[0].at }, ...named.map((e, i) => ({ who: e.who, from: e.at, to: named[i + 1]?.at ?? Infinity }))]
    : [{ who: order.assignee_human, from: opened, to: Infinity }];
  return periods.some((p) => p.who && same(p.who, technician) && p.from <= to && p.to >= from);
}
/** When the visit a report tells took place, on the clock its times were typed on; null for a report that cannot be read. */
function visitOf(input, companyId) {
  try {
    const report = normalizeFieldReport(input.report), zone = validZone(input.timezone) || sitesZone(companyId);
    const from = instantAt(`${report.day}T${report.start}`, zone), to = instantAt(`${report.day}T${report.end}`, zone);
    return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : null;
  } catch { return null; }
}

/** What this device found a report to lack against its work order, worked out again from the report it kept. */
const gapsOf = (companyId, sourceId) => {
  const row = db().prepare("SELECT data FROM company_intake_sources WHERE company_id=? AND id=?").get(companyId, sourceId);
  let capture = null;
  try { capture = captureMetadata(JSON.parse(row?.data || "{}").metadata?.capture); } catch { capture = null; }
  return capture?.kind === "field_report" && capture.checked ? capture.missing : [];
};
/**
 * The reports this link sent for a work order that still wait for the owner, untouched: every proposal of theirs
 * is in the review and none was decided, filed or undone. Those are what a later send for the same order replaces.
 */
const waitingReports = (link, workOrderId) => db().prepare(`SELECT e.source_id AS sourceId, e.received_at AS receivedAt FROM gmao_field_entries e
  WHERE e.link_id=? AND e.work_order_id=? AND e.kind='field_report' AND EXISTS (SELECT 1 FROM company_intake_actions a WHERE a.source_id=e.source_id)
  AND NOT EXISTS (SELECT 1 FROM company_intake_actions a WHERE a.source_id=e.source_id AND (a.status<>'review' OR a.decision IS NOT NULL)) ORDER BY e.received_at`).all(link.id, workOrderId);

/**
 * Takes one entry from a technician's phone. Returns `{ status }`: "received" the first time,
 * "duplicate" when that key was already taken (an entry queued offline and sent again), or throws
 * with the reason. The entry becomes an original file and one proposal in the review.
 *
 * For a report the answer also carries `missing`: the keys of what this device found it to lack against its work
 * order (shared/fieldReport.js REPORT_GAPS), for this link's own report and nothing else, so that the phone can
 * say "received, complete" or what to complete. The same is answered for a report already taken.
 */
export function submit(link, input = {}, now = Date.now()) {
  const key = String(input.entryKey || "");
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) throw bad("invalid", "This entry carries no valid key.");
  const known = db().prepare("SELECT id, kind, source_id FROM gmao_field_entries WHERE link_id=? AND entry_key=?").get(link.id, key);
  if (known) return { status: "duplicate", ...(known.kind === "field_report" ? { missing: gapsOf(link.companyId, known.source_id) } : {}) };
  if (db().prepare("SELECT count(*) n FROM gmao_field_entries WHERE link_id=? AND received_at>?").get(link.id, now - 3600000).n >= MAX_ENTRIES_PER_HOUR) throw bad("too_many", "Too many entries in an hour. Try again later.");
  // A report this link already sent for the same work order, which the owner has not decided: the one arriving
  // takes its place, so it is not one more waiting and the link's bound does not count it.
  const replaced = input.kind === "nameplate" ? [] : waitingReports(link, String(input.job || ""));
  // A link holds a bounded amount waiting for review; past it the phone keeps the entry.
  if (!replaced.length && pendingCount(link.id) >= MAX_PENDING_PER_LINK) { noteRefusal(link, "pending", now); throw bad("held", "Too many entries are waiting to be reviewed."); }
  // Scope: the work order must be open and assigned to this link's technician at the moment of receipt. The phone
  // is told only that; the owner is told which work order and why, since the report is still on that phone.
  let order = assigned(link).find((o) => o.id === String(input.job || "")), late = null;
  if (!order) {
    const named = db().prepare("SELECT o.*, s.name AS site_name, s.address AS site_address, s.commune AS site_commune FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id WHERE o.id=? AND o.company_id=?").get(String(input.job || ""), link.companyId);
    const reason = !named ? "unknown_order" : ["completed", "cancelled"].includes(named.status) ? "closed" : "reassigned";
    // The office moved before the network did: the order was closed, or given to someone else, while the report
    // waited on a phone with no signal. If the order's journal says this technician held it when the visit took
    // place, the report is taken and kept for the owner's reading, with the reason. It is never filed by code and
    // changes nothing on the order. A technician who never held it, or a visit dated outside the time they did, is
    // refused as before; so is a nameplate, which is not the account of a visit.
    const visit = named && input.kind !== "nameplate" ? visitOf(input, link.companyId) : null;
    if (!visit || !heldDuring(named, link.technician, visit.from, visit.to)) {
      refusal(link, key, reason, named?.id, now);
      throw bad("not_assigned", "This work order is not assigned to you any more.");
    }
    order = named;
    // Who it went to is kept only for an order given to someone else (shared/fieldCapture.js captureMetadata).
    late = { reason, to: String(named.assignee_human || "") };
  }
  const recordedAt = Number.isFinite(Number(input.recordedAt)) ? Math.min(Number(input.recordedAt), now) : null;
  const keep = (kind, source, missing = null) => {
    db().prepare("INSERT INTO gmao_field_entries(id,company_id,link_id,work_order_id,entry_key,kind,source_id,recorded_at,received_at) VALUES(?,?,?,?,?,?,?,?,?)").run(randomUUID(), link.companyId, link.id, order.id, key, kind, source.id, recordedAt, now);
    db().prepare("UPDATE gmao_technician_links SET last_access_at=? WHERE id=?").run(now, link.id);
    // Sent again and taken (its work order given back to this technician): it is no longer a refusal.
    db().prepare("DELETE FROM gmao_field_refusals WHERE link_id=? AND entry_key=?").run(link.id, key);
    return { status: "received", ...(missing ? { missing } : {}) };
  };
  if (input.kind === "nameplate") {
    // A photo of a nameplate on the site of this work order: read later by the team, proposed as an equipment.
    const equipmentType = String(input.equipmentType || "").normalize("NFKC").trim().slice(0, 120);
    if (!equipmentType) throw bad("invalid", "Say what kind of machine this nameplate belongs to.");
    const plate = image(input.photo, "photo");
    return db().transaction(() => {
      const blob = blobs.write(plate.bytes, plate.ext, { mimeType: plate.ext === "jpg" ? "image/jpeg" : "image/png", source: "gmao-field-entry", sourceId: link.companyId });
      const source = intake.ingest(link.companyId, { name: `Plaque · ${order.site_name} · ${equipmentType}`.slice(0, 240), blobId: blob.id, ext: plate.ext, chunks: [""], needsExtraction: true, capture: { kind: "nameplate", siteId: order.site_id, site: order.site_name, equipmentType } });
      trail(link.companyId, "gmao.fieldEntry.received", `Photo de plaque reçue de ${link.technician} ; en attente de lecture.`, { workOrderId: order.id, sourceId: source.id });
      return keep("nameplate", source);
    })();
  }
  let report, images;
  try { report = normalizeFieldReport(input.report); } catch (error) { refusal(link, key, "invalid", order.id, now); throw bad("invalid", error.message); }
  try { images = [...(Array.isArray(input.photos) ? input.photos.slice(0, FIELD_LIMITS.photos) : []).map((p) => image(p, "photo")), ...(report.signature.signed && input.signatureImage ? [image(input.signatureImage, "signature")] : [])]; }
  catch (error) { refusal(link, key, "photo", order.id, now); throw error; }
  // The clock the technician typed the times on: the phone's own when it names one, else the sites'.
  const zone = validZone(input.timezone) || sitesZone(link.companyId);
  return db().transaction(() => {
    const photos = images.map((i) => ({ blobId: blobs.write(i.bytes, i.ext, { mimeType: i.ext === "jpg" ? "image/jpeg" : "image/png", source: "gmao-field-entry", sourceId: link.companyId }).id, ext: i.ext, role: i.role }));
    const capture = { kind: "field_report", siteId: order.site_id, site: order.site_name, workOrderId: order.id, workOrder: order.title, technician: link.technician, timezone: String(input.timezone || "").slice(0, 60), linkId: link.id, report, photos };
    const text = fieldReportText({ ...capture, workOrder: `${order.client_oi_number || order.work_order_number} · ${order.title}` });
    const original = blobs.write(Buffer.from(`${text}\n\nClé d’envoi : ${key}\n`, "utf8"), "txt", { mimeType: "text/plain", source: "gmao-field-entry", sourceId: link.companyId, originalName: `compte-rendu-${report.day}.txt` });
    // Checked here against what the work order asks: the photo where its maintenance plan asks for one, the
    // site's signature, and times in order against this device's own instants (received now, the work order
    // opened then). What the phone says about any of that is not read: the records are this device's.
    const source = intake.ingestFieldReport(link.companyId, { name: `Compte rendu de terrain · ${link.technician} · ${report.day}`.slice(0, 240), blobId: original.id, ext: "txt", chunks: [text], capture },
      { photoRequired: planAsks(order).includes("photo"), receivedAt: now, openedAt: Math.min(...[order.reported_at, order.created_at].map(Number).filter((v) => v > 0), now), zone, late });
    const filed = source.actions.length > 0 && source.actions.every((a) => a.status === "applied"), lacks = source.metadata?.capture?.missing || [];
    // Sent again to complete it: the report that waited, undecided, leaves the review and this one stands in its
    // place. Both receipts stay in the journal, and the earlier report in the history.
    const gone = replaced.filter((old) => old.sourceId !== source.id && intake.replaceReport(link.companyId, old.sourceId, source.id)).map((old) => old.sourceId);
    trail(link.companyId, filed ? "gmao.fieldEntry.filed" : "gmao.fieldEntry.received", `${filed ? `Compte rendu de terrain reçu de ${link.technician} ; complet, classé sans lecture.`
      : `Compte rendu de terrain reçu de ${link.technician} ; ${late ? `arrivé après ${late.reason === "closed" ? "la clôture de son intervention" : late.to ? `la réattribution de son intervention à ${late.to}` : "le retrait de son intervention"}, ` : ""}en attente de votre lecture${lacks.length ? ` (manque : ${lacks.join(", ")})` : ""}.`}${gone.length ? " Il remplace son envoi précédent pour cette intervention, que vous n’aviez pas encore décidé." : ""}`,
    { workOrderId: order.id, sourceId: source.id, ...(lacks.length ? { missing: lacks } : {}), ...(gone.length ? { replaces: gone } : {}), ...(late ? { late: late.reason } : {}) });
    return keep("field_report", source, lacks);
  })();
}
