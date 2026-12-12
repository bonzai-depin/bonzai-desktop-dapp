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

/**
 * Revocable links that let one technician see the work orders assigned to them and send back what
 * they did, from a phone. This is a write path from outside into this device, so it is narrower
 * than the client's page in every way that matters:
 *  - a link opens only the open work orders whose technician is the link's technician;
 *  - what is sent is bounded, typed and checked, then kept as an original file and a proposal in
 *    the ordinary review; nothing a technician sends files itself, reaches a client or touches money;
 *  - each entry carries a key chosen by the phone, so one queued without signal and sent twice is
 *    kept once;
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
  const assets = new Map(db().prepare("SELECT id, asset_code, equipment_type, brand, model_reference FROM gmao_assets WHERE company_id=?").all(link.companyId).map((a) => [a.id, a]));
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
 * Takes one entry from a technician's phone. Returns `{ status }`: "received" the first time,
 * "duplicate" when that key was already taken (an entry queued offline and sent again), or throws
 * with the reason. The entry becomes an original file and one proposal in the review.
 */
export function submit(link, input = {}, now = Date.now()) {
  const key = String(input.entryKey || "");
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) throw bad("invalid", "This entry carries no valid key.");
  const known = db().prepare("SELECT id FROM gmao_field_entries WHERE link_id=? AND entry_key=?").get(link.id, key);
  if (known) return { status: "duplicate" };
  if (db().prepare("SELECT count(*) n FROM gmao_field_entries WHERE link_id=? AND received_at>?").get(link.id, now - 3600000).n >= MAX_ENTRIES_PER_HOUR) throw bad("too_many", "Too many entries in an hour. Try again later.");
  // A link holds a bounded amount waiting for review; past it the phone keeps the entry.
  if (pendingCount(link.id) >= MAX_PENDING_PER_LINK) { noteRefusal(link, "pending", now); throw bad("held", "Too many entries are waiting to be reviewed."); }
  // Scope: the work order must be open and assigned to this link's technician at the moment of receipt.
  const order = assigned(link).find((o) => o.id === String(input.job || ""));
  if (!order) throw bad("not_assigned", "This work order is not assigned to you any more.");
  const recordedAt = Number.isFinite(Number(input.recordedAt)) ? Math.min(Number(input.recordedAt), now) : null;
  const keep = (kind, source) => {
    db().prepare("INSERT INTO gmao_field_entries(id,company_id,link_id,work_order_id,entry_key,kind,source_id,recorded_at,received_at) VALUES(?,?,?,?,?,?,?,?,?)").run(randomUUID(), link.companyId, link.id, order.id, key, kind, source.id, recordedAt, now);
    db().prepare("UPDATE gmao_technician_links SET last_access_at=? WHERE id=?").run(now, link.id);
    return { status: "received" };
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
  let report;
  try { report = normalizeFieldReport(input.report); } catch (error) { throw bad("invalid", error.message); }
  const images = [...(Array.isArray(input.photos) ? input.photos.slice(0, FIELD_LIMITS.photos) : []).map((p) => image(p, "photo")), ...(report.signature.signed && input.signatureImage ? [image(input.signatureImage, "signature")] : [])];
  return db().transaction(() => {
    const photos = images.map((i) => ({ blobId: blobs.write(i.bytes, i.ext, { mimeType: i.ext === "jpg" ? "image/jpeg" : "image/png", source: "gmao-field-entry", sourceId: link.companyId }).id, ext: i.ext, role: i.role }));
    const capture = { kind: "field_report", siteId: order.site_id, site: order.site_name, workOrderId: order.id, workOrder: order.title, technician: link.technician, timezone: String(input.timezone || "").slice(0, 60), linkId: link.id, report, photos };
    const text = fieldReportText({ ...capture, workOrder: `${order.client_oi_number || order.work_order_number} · ${order.title}` });
    const original = blobs.write(Buffer.from(`${text}\n\nClé d’envoi : ${key}\n`, "utf8"), "txt", { mimeType: "text/plain", source: "gmao-field-entry", sourceId: link.companyId, originalName: `compte-rendu-${report.day}.txt` });
    // Checked here against what the work order asks: the photo where its maintenance plan asks for one, and the
    // site's signature. What the phone says about that is not read: the plan is this device's record.
    const source = intake.ingestFieldReport(link.companyId, { name: `Compte rendu de terrain · ${link.technician} · ${report.day}`.slice(0, 240), blobId: original.id, ext: "txt", chunks: [text], capture }, { photoRequired: planAsks(order).includes("photo") });
    const filed = source.actions.length > 0 && source.actions.every((a) => a.status === "applied"), lacks = source.metadata?.capture?.missing || [];
    trail(link.companyId, filed ? "gmao.fieldEntry.filed" : "gmao.fieldEntry.received", filed ? `Compte rendu de terrain reçu de ${link.technician} ; complet, classé sans lecture.`
      : `Compte rendu de terrain reçu de ${link.technician} ; en attente de votre lecture${lacks.length ? ` (manque : ${lacks.join(", ")})` : ""}.`, { workOrderId: order.id, sourceId: source.id, ...(lacks.length ? { missing: lacks } : {}) });
    return keep("field_report", source);
  })();
}
