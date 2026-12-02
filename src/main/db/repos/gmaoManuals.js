import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as localBlobs from "../blobs.js";
import { MANUAL_KINDS, MANUAL_LIMITS, modelList, coversModel, searchPages } from "../../../shared/manualSearch.js";

/**
 * The technical documents of a team: files the owner imported, kept page by page, tied to the
 * models of equipment they cover. A search answers with passages, each naming its document and
 * page. Nothing here reaches the network, and nothing is added that the owner did not import.
 */
const db = () => get().db;
const clean = (v, n) => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, n);
const parse = (v) => { try { return JSON.parse(v) || []; } catch { return []; } };
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const assetsOf = (companyId) => db().prepare("SELECT a.id, a.asset_code, a.equipment_type, a.brand, a.model_reference, a.site_id, s.name AS site FROM gmao_assets a JOIN gmao_sites s ON s.id=a.site_id WHERE a.company_id=? AND a.model_reference IS NOT NULL AND a.model_reference!=''").all(companyId);
const view = (m, assets) => {
  const models = parse(m.models);
  return { id: m.id, title: m.title, kind: m.kind, brand: m.brand || "", models, blobId: m.blob_id, ext: m.blob_ext, originalName: m.original_name || "", pageCount: m.page_count, unreadPages: parse(m.unread_pages), addedBy: m.added_by, createdAt: m.created_at, equipment: assets.filter((a) => coversModel(models, a.model_reference)).length };
};

/** The documents, and the brands and models the equipment register knows (to tie a document to them). */
export function list(companyId) {
  team(companyId);
  const assets = assetsOf(companyId);
  return {
    manuals: db().prepare("SELECT * FROM gmao_manuals WHERE company_id=? ORDER BY created_at DESC").all(companyId).map((m) => view(m, assets)),
    models: [...new Set(assets.map((a) => a.model_reference.trim()))].sort((a, b) => a.localeCompare(b)).slice(0, 500),
    brands: [...new Set(assets.map((a) => (a.brand || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 200),
    equipment: assets.map((a) => ({ id: a.id, label: [a.asset_code, a.equipment_type, a.brand, a.model_reference].filter(Boolean).join(" · ").slice(0, 200), site: a.site, model: a.model_reference })).slice(0, 2000),
  };
}

/**
 * Keeps a document the owner imported. `pages` is the text read from the file on this device,
 * one entry per page; pages with no text are listed so the screen can say they are not searched.
 */
export function save(companyId, input = {}) {
  team(companyId);
  const title = clean(input.title, MANUAL_LIMITS.title), addedBy = clean(input.addedBy, 120), kind = MANUAL_KINDS.includes(input.kind) ? input.kind : "manual";
  if (!title) throw new Error("Give the document a title.");
  if (!addedBy) throw new Error("Say who adds this document.");
  if (!/^[a-f0-9]{64}$/.test(input.blobId || "") || !/^[a-z0-9]{1,8}$/.test(input.ext || "") || !db().prepare("SELECT 1 FROM blobs WHERE id=?").get(input.blobId)) throw new Error("Source file must be saved first.");
  const pageCount = Number(input.pageCount);
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MANUAL_LIMITS.pages) throw new Error("A document holds 1 to 800 pages. Split a longer one.");
  const pages = new Map();
  for (const p of Array.isArray(input.pages) ? input.pages : []) {
    const n = Number(p?.page), text = String(p?.text ?? "").normalize("NFKC").replace(/\u0000/g, "").trim().slice(0, MANUAL_LIMITS.pageChars);
    if (Number.isInteger(n) && n >= 1 && n <= pageCount && text.length >= 20) pages.set(n, text);
  }
  if (!pages.size) throw new Error("No page of this document carries text to search. A scanned document must be converted to text first.");
  if ([...pages.values()].reduce((n, t) => n + t.length, 0) > MANUAL_LIMITS.totalChars) throw new Error("This document is too long to index. Split it.");
  const models = modelList(input.models), unread = [];
  for (let n = 1; n <= pageCount; n++) if (!pages.has(n)) unread.push(n);
  if (db().prepare("SELECT 1 FROM gmao_manuals WHERE company_id=? AND blob_id=?").get(companyId, input.blobId)) throw new Error("This file is already among the documents.");
  const id = randomUUID(), now = Date.now();
  db().transaction(() => {
    db().prepare("INSERT INTO gmao_manuals(id,company_id,title,kind,brand,models,blob_id,blob_ext,original_name,page_count,unread_pages,added_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, companyId, title, kind, clean(input.brand, 80) || null, JSON.stringify(models), input.blobId, input.ext, clean(input.originalName, 250) || null, pageCount, JSON.stringify(unread), addedBy, now);
    const insert = db().prepare("INSERT INTO gmao_manual_pages(manual_id,page,text) VALUES(?,?,?)");
    for (const [n, text] of pages) insert.run(id, n, text);
    audit.append(companyId, { kind: "gmao", action: "gmao.manualAdded", status: "added", note: title, records: pages.size, actor: addedBy });
  })();
  return view(db().prepare("SELECT * FROM gmao_manuals WHERE id=?").get(id), assetsOf(companyId));
}

/** Removes a document and its index, and releases its file so local storage can drop it. */
export function remove(companyId, manualId, { removedBy } = {}) {
  team(companyId);
  const m = db().prepare("SELECT * FROM gmao_manuals WHERE id=? AND company_id=?").get(manualId, companyId);
  if (!m) throw new Error("Document not found in this team.");
  db().transaction(() => {
    db().prepare("DELETE FROM gmao_manual_pages WHERE manual_id=?").run(m.id);
    db().prepare("DELETE FROM gmao_manuals WHERE id=?").run(m.id);
    localBlobs.unref(m.blob_id);
    audit.append(companyId, { kind: "gmao", action: "gmao.manualRemoved", status: "removed", note: m.title, actor: clean(removedBy, 120) || null });
  })();
  return { removed: true };
}

/**
 * Passages that answer a question, each with its document and page.
 * Scope: one document, the documents covering one piece of equipment, or all of them.
 * @returns `{ results, scope, reason }`; reason is "no_document" or "no_match" when results is empty
 */
export function search(companyId, { question, manualId, assetId, limit = 5 } = {}) {
  team(companyId);
  const assets = assetsOf(companyId);
  let manuals = db().prepare("SELECT * FROM gmao_manuals WHERE company_id=?").all(companyId), scope = { kind: "all" };
  if (manualId) { manuals = manuals.filter((m) => m.id === manualId); scope = { kind: "document" }; }
  else if (assetId) {
    const asset = db().prepare("SELECT id, model_reference, brand FROM gmao_assets WHERE id=? AND company_id=?").get(assetId, companyId);
    if (!asset) throw new Error("Equipment not found in this team.");
    manuals = manuals.filter((m) => coversModel(parse(m.models), asset.model_reference));
    scope = { kind: "equipment", model: asset.model_reference || "" };
  }
  if (!manuals.length) return { results: [], scope, reason: "no_document" };
  const byId = new Map(manuals.map((m) => [m.id, m]));
  const pages = db().prepare(`SELECT manual_id AS manualId, page, text FROM gmao_manual_pages WHERE manual_id IN (${manuals.map(() => "?").join(",")}) ORDER BY manual_id, page`).all(...manuals.map((m) => m.id));
  const results = searchPages(question, pages, { limit: Math.max(1, Math.min(Number(limit) || 5, 10)) }).map((r) => ({ manualId: r.manualId, title: byId.get(r.manualId).title, kind: byId.get(r.manualId).kind, page: r.page, pageCount: byId.get(r.manualId).page_count, excerpt: r.excerpt, matched: r.matched, blobId: byId.get(r.manualId).blob_id, ext: byId.get(r.manualId).blob_ext, originalName: byId.get(r.manualId).original_name || "" }));
  return { results, scope, documents: manuals.length, ...(results.length ? {} : { reason: "no_match" }) };
}
