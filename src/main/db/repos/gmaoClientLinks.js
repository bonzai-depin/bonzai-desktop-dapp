import { createHash, randomBytes, randomUUID } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as audit from "./audit.js";

/**
 * Revocable links that let one client read its own planning and work orders
 * from outside. A link is a 256-bit secret; only its SHA-256 is stored.
 */
export const DEFAULT_PORT = 47831;
export const MAX_DAYS = 366;
const DAY = 86400000;
const hash = (token) => createHash("sha256").update(String(token)).digest("hex");
const db = () => get().db;
const view = (r) => ({
  id: r.id, clientId: r.client_id, label: r.label || "", createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at,
  revokedAt: r.revoked_at, revokedBy: r.revoked_by, lastAccessAt: r.last_access_at, accessCount: r.access_count,
});
const trail = (companyId, action, note) => audit.append(companyId, { kind: "action", role: "Owner", action, status: "executed", note: String(note).slice(0, 500) });

export function portalSettings() {
  const row = db().prepare("SELECT * FROM gmao_client_portal WHERE id='portal'").get();
  return { port: row?.port || DEFAULT_PORT, publicUrl: row?.public_url || "" };
}
/** The public address is the owner's own tunnel or reverse proxy; it is only used to write the link. */
export function savePortalSettings(input = {}) {
  const port = Number(input.port ?? portalSettings().port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Le port doit être compris entre 1024 et 65535.");
  let publicUrl = String(input.publicUrl ?? "").trim().replace(/\/+$/, "");
  if (publicUrl) {
    let url;
    try { url = new URL(publicUrl); } catch { throw new Error("L’adresse publique n’est pas une adresse valide."); }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("L’adresse publique doit commencer par https://.");
    if (url.username || url.password || url.search || url.hash) throw new Error("L’adresse publique ne porte ni identifiant ni paramètre.");
    publicUrl = url.origin + url.pathname.replace(/\/+$/, "");
  }
  db().prepare("INSERT INTO gmao_client_portal (id, port, public_url, updated_at) VALUES ('portal', ?, ?, ?) ON CONFLICT(id) DO UPDATE SET port=excluded.port, public_url=excluded.public_url, updated_at=excluded.updated_at").run(port, publicUrl || null, Date.now());
  return portalSettings();
}
export const linkUrl = (token, settings = portalSettings()) => `${settings.publicUrl || `http://127.0.0.1:${settings.port}`}/c/${token}/`;

/** Opening remote access is the owner's explicit, named decision for one client. */
export function createLink(companyId, clientId, input = {}, now = Date.now()) {
  const client = owned("gmao_clients", companyId, clientId),
    days = Number(input.days ?? 90),
    by = String(input.approvedBy || "").trim().slice(0, 120);
  if (input.confirmed !== true) throw new Error("Confirmez l’ouverture d’un accès à distance pour ce client.");
  if (!by) throw new Error("Indiquez qui ouvre cet accès.");
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Error("La durée d’un lien va de 1 à 366 jours.");
  const token = randomBytes(32).toString("base64url"),
    id = randomUUID();
  db().prepare("INSERT INTO gmao_client_links (id, company_id, client_id, token_hash, label, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, companyId, clientId, hash(token), String(input.label || "").trim().slice(0, 120) || null, by, now, now + days * DAY);
  trail(companyId, "gmao.clientLink.create", `Accès à distance ouvert pour ${client.name} par ${by}, ${days} jour(s).`);
  // The secret leaves this function once and is never readable again.
  return { link: view(db().prepare("SELECT * FROM gmao_client_links WHERE id=?").get(id)), token, url: linkUrl(token) };
}
export function revokeLink(companyId, linkId, input = {}, now = Date.now()) {
  const row = owned("gmao_client_links", companyId, linkId),
    by = String(input.revokedBy || "Owner").trim().slice(0, 120);
  if (!row.revoked_at) {
    db().prepare("UPDATE gmao_client_links SET revoked_at=?, revoked_by=? WHERE id=?").run(now, by, linkId);
    trail(companyId, "gmao.clientLink.revoke", `Accès à distance révoqué pour ${owned("gmao_clients", companyId, row.client_id).name} par ${by}.`);
  }
  return view(db().prepare("SELECT * FROM gmao_client_links WHERE id=?").get(linkId));
}
export function listLinks(companyId, clientId) {
  owned("gmao_clients", companyId, clientId);
  return db().prepare("SELECT * FROM gmao_client_links WHERE company_id=? AND client_id=? ORDER BY created_at DESC").all(companyId, clientId).map(view);
}
/** Links still usable, across every team: the listener runs only while there is one. */
export const activeCount = (now = Date.now()) =>
  db().prepare("SELECT count(*) n FROM gmao_client_links WHERE revoked_at IS NULL AND expires_at > ?").get(now).n;

/** The link a secret opens, or nothing: unknown, expired and revoked are indistinguishable from outside. */
export function resolve(token, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(token || ""))) return null;
  const row = db().prepare("SELECT * FROM gmao_client_links WHERE token_hash=?").get(hash(token));
  if (!row || row.revoked_at || row.expires_at <= now) return null;
  return { id: row.id, companyId: row.company_id, clientId: row.client_id, lastAccessAt: row.last_access_at };
}
/** Every read is counted; the audit trail gets the first read of each day and every file taken. */
export function recordAccess(link, what, now = Date.now()) {
  db().prepare("UPDATE gmao_client_links SET last_access_at=?, access_count=access_count+1 WHERE id=?").run(now, link.id);
  const firstToday = !link.lastAccessAt || Math.floor(link.lastAccessAt / DAY) !== Math.floor(now / DAY);
  if (what !== "page" || firstToday) {
    const client = db().prepare("SELECT name FROM gmao_clients WHERE id=?").get(link.clientId);
    trail(link.companyId, "gmao.clientLink.access", `${what === "page" ? "Vue client consultée à distance" : `Export « ${what} » téléchargé à distance`} (${client?.name || "client"}).`);
  }
}
