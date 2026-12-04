import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as localBlobs from "../blobs.js";
import * as embeddings from "./embeddings.js";
import { MANUAL_KINDS, MANUAL_LIMITS, modelList, coversModel, searchPages, passages, mergeResults } from "../../../shared/manualSearch.js";
import { EMBEDDING_MODEL, asStoredText, asQuestion } from "../../../shared/embeddingModel.js";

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

// Passages are also handed to the app's local embedding worker, so a question can be compared by
// meaning. A passage is named by its document, page and place on the page; with no model on this
// device they simply wait, and the search compares words.
const PASSAGES = "gmao_manual_passage";
const passageId = (manualId, page, index) => `${manualId}|${page}|${index}`;
function index(manualId) {
  const rows = db().prepare("SELECT page, text FROM gmao_manual_pages WHERE manual_id=? ORDER BY page").all(manualId);
  return embeddings.enqueueMany(rows.flatMap((p) => passages(p.text).map((text, i) => ({ sourceTable: PASSAGES, sourceId: passageId(manualId, p.page, i), sourceText: asStoredText(text) }))));
}
function unindex(manualId) {
  for (const r of db().prepare("SELECT source_id FROM embedding_meta WHERE source_table=? AND source_id LIKE ?").all(PASSAGES, `${manualId}|%`)) embeddings.drop({ sourceTable: PASSAGES, sourceId: r.source_id });
  db().prepare("DELETE FROM embedding_queue WHERE source_table=? AND source_id LIKE ?").run(PASSAGES, `${manualId}|%`);
}
const waiting = (manualId) => db().prepare("SELECT count(*) n FROM embedding_queue WHERE source_table=? AND source_id LIKE ?").get(PASSAGES, `${manualId}|%`).n;
const indexed = (manualId) => !!db().prepare("SELECT 1 FROM embedding_meta WHERE source_table=? AND source_id LIKE ? LIMIT 1").get(PASSAGES, `${manualId}|%`);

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
  try { index(id); } catch { /* The search by words does not depend on this. */ }
  return view(db().prepare("SELECT * FROM gmao_manuals WHERE id=?").get(id), assetsOf(companyId));
}

/** Removes a document and its index, and releases its file so local storage can drop it. */
export function remove(companyId, manualId, { removedBy } = {}) {
  team(companyId);
  const m = db().prepare("SELECT * FROM gmao_manuals WHERE id=? AND company_id=?").get(manualId, companyId);
  if (!m) throw new Error("Document not found in this team.");
  db().transaction(() => {
    unindex(m.id);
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
function scoped(companyId, { manualId, assetId } = {}) {
  team(companyId);
  let manuals = db().prepare("SELECT * FROM gmao_manuals WHERE company_id=?").all(companyId), scope = { kind: "all" };
  if (manualId) { manuals = manuals.filter((m) => m.id === manualId); scope = { kind: "document" }; }
  else if (assetId) {
    const asset = db().prepare("SELECT id, model_reference, brand FROM gmao_assets WHERE id=? AND company_id=?").get(assetId, companyId);
    if (!asset) throw new Error("Equipment not found in this team.");
    manuals = manuals.filter((m) => coversModel(parse(m.models), asset.model_reference));
    scope = { kind: "equipment", model: asset.model_reference || "" };
  }
  return { manuals, scope };
}
const shown = (m, r) => ({ manualId: r.manualId, title: m.title, kind: m.kind, page: r.page, pageCount: m.page_count, excerpt: r.excerpt, matched: r.matched || [], blobId: m.blob_id, ext: m.blob_ext, originalName: m.original_name || "" });
export function search(companyId, { question, manualId, assetId, limit = 5 } = {}) {
  const { manuals, scope } = scoped(companyId, { manualId, assetId });
  if (!manuals.length) return { results: [], scope, reason: "no_document" };
  const byId = new Map(manuals.map((m) => [m.id, m]));
  const pages = db().prepare(`SELECT manual_id AS manualId, page, text FROM gmao_manual_pages WHERE manual_id IN (${manuals.map(() => "?").join(",")}) ORDER BY manual_id, page`).all(...manuals.map((m) => m.id));
  const results = searchPages(question, pages, { limit: Math.max(1, Math.min(Number(limit) || 5, 10)) }).map((r) => ({ manualId: r.manualId, title: byId.get(r.manualId).title, kind: byId.get(r.manualId).kind, page: r.page, pageCount: byId.get(r.manualId).page_count, excerpt: r.excerpt, matched: r.matched, blobId: byId.get(r.manualId).blob_id, ext: byId.get(r.manualId).blob_ext, originalName: byId.get(r.manualId).original_name || "" }));
  return { results, scope, documents: manuals.length, ...(results.length ? {} : { reason: "no_match" }) };
}

/**
 * The same search, also by meaning when this device has the embedding model: a question worded
 * differently from the document, or in another language, still finds the page. Passages found by
 * words and by meaning are merged; each is still an excerpt of the document with its page.
 * Without the model the answer is the search by words, with the model named as what is missing.
 * @param tools `{ embedQuery(text) → number[] | null, hasAdapter() → boolean }` from the app's embedding worker
 */
export async function searchByMeaning(companyId, input = {}, { embedQuery, hasAdapter } = {}) {
  const words = search(companyId, input), limit = Math.max(1, Math.min(Number(input.limit) || 5, 10));
  if (words.reason === "no_document") return { ...words, understanding: "words" };
  const requirement = { filename: EMBEDDING_MODEL.filename, url: EMBEDDING_MODEL.url, sizeBytes: EMBEDDING_MODEL.sizeBytes };
  if (!hasAdapter?.()) return { ...words, understanding: "words", requirement };
  const { manuals, scope } = scoped(companyId, input), byId = new Map(manuals.map((m) => [m.id, m]));
  // Documents imported before this search existed are handed to the worker the first time they are asked about.
  for (const m of manuals) if (!indexed(m.id) && !waiting(m.id)) try { index(m.id); } catch { /* words still answer */ }
  const indexing = manuals.reduce((n, m) => n + waiting(m.id), 0);
  let vector = null;
  try { vector = await embedQuery(asQuestion(String(input.question ?? "").slice(0, MANUAL_LIMITS.question))); } catch { vector = null; }
  if (!vector) return { ...words, understanding: "words", indexing };
  const pageText = db().prepare("SELECT text FROM gmao_manual_pages WHERE manual_id=? AND page=?");
  const near = embeddings.search(vector, { sourceTable: PASSAGES, k: 100 }).flatMap((n) => {
    const [manualId, page, at] = String(n.sourceId).split("|"), m = byId.get(manualId);
    if (!m) return [];
    const text = passages(pageText.get(manualId, Number(page))?.text || "")[Number(at)];
    return text ? [{ manualId, page: Number(page), excerpt: text.length > 500 ? `${text.slice(0, 500).trimEnd()}…` : text, matched: [], distance: n.distance }] : [];
  }).slice(0, limit);
  const results = mergeResults(words.results, near.map((r) => shown(byId.get(r.manualId), r)), limit);
  return { results, scope, documents: manuals.length, understanding: "meaning", indexing, ...(results.length ? {} : { reason: "no_match" }) };
}
