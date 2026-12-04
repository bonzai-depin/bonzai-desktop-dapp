import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as manuals from "../../../src/main/db/repos/gmaoManuals.js";
import * as blobs from "../../../src/main/db/blobs.js";
import * as embeddings from "../../../src/main/db/repos/embeddings.js";
import { EMBEDDING_MODEL } from "../../../src/shared/embeddingModel.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// The manual of a machine is only useful where the machine is: a document the owner imports is
// tied to the model references of the equipment register, and a search from one piece of
// equipment looks only in the documents that cover it. Every answer names its page.
const { db } = get();
const id = "manuals";
for (const [team, name] of [[id, "Atelier Froid"], ["manuals-other", "Autre"]]) companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: team, name, status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME" }), site = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const asset = (extra) => gmao.saveAsset(id, { siteId: site.id, equipmentType: "Groupe extérieur", ...extra });
const split = asset({ brand: "Marque A", modelReference: "RXS-35 L3V1B", serialNumber: "SN-1" });
const wall = asset({ brand: "Marque A", modelReference: "FTXS35K2V1B", serialNumber: "SN-2" });
const boiler = asset({ equipmentType: "Chaudière", brand: "Marque B", modelReference: "CH-200", serialNumber: "SN-3" });
const file = (seed) => blobs.write(Buffer.from(`%PDF-fixture-${seed}`), "pdf", { mimeType: "application/pdf", source: "gmao_manual", sourceId: id });
const pagesA = [
  { page: 1, text: "Notice d’installation et d’entretien. Groupe extérieur série RXS." },
  { page: 2, text: "  " },
  { page: 3, text: "Codes défaut.\n\nE4 : protection haute pression. Vérifier l’encrassement du condenseur et le ventilateur extérieur." },
];

// ── Importing is the owner's act, on a saved file, with text to search ───────
const a = file("a");
assert.throws(() => manuals.save(id, { blobId: a.id, ext: "pdf", pageCount: 3, pages: pagesA, addedBy: "Owner" }), /title/);
assert.throws(() => manuals.save(id, { title: "Notice RXS", blobId: a.id, ext: "pdf", pageCount: 3, pages: pagesA }), /who adds/);
assert.throws(() => manuals.save(id, { title: "Notice RXS", blobId: "f".repeat(64), ext: "pdf", pageCount: 3, pages: pagesA, addedBy: "Owner" }), /saved first/);
assert.throws(() => manuals.save(id, { title: "Notice RXS", blobId: a.id, ext: "pdf", pageCount: 3, pages: [{ page: 1, text: " " }], addedBy: "Owner" }), /No page of this document carries text/);
assert.throws(() => manuals.save(id, { title: "Notice RXS", blobId: a.id, ext: "pdf", pageCount: 5000, pages: pagesA, addedBy: "Owner" }), /1 to 800 pages/);
const notice = manuals.save(id, { title: "Notice RXS", brand: "Marque A", models: "RXS35L3V1B, RXS50*", blobId: a.id, ext: "pdf", originalName: "notice.pdf", pageCount: 3, pages: pagesA, addedBy: "Owner" });
// The page with no text is named: the owner knows it is not searched.
assert.deepEqual([notice.pageCount, notice.unreadPages, notice.models, notice.equipment], [3, [2], ["RXS35L3V1B", "RXS50*"], 1]);
assert.throws(() => manuals.save(id, { title: "Encore", blobId: a.id, ext: "pdf", pageCount: 3, pages: pagesA, addedBy: "Owner" }), /already among the documents/);
const wiring = manuals.save(id, { title: "Schéma FTXS", kind: "diagram", models: ["FTXS*"], blobId: file("b").id, ext: "pdf", pageCount: 1, pages: [{ page: 1, text: "Bornier X1 : L, N, PE. Bus de communication sur les bornes S1 et S2. Protection haute pression câblée sur CN4." }], addedBy: "Owner" });
const general = manuals.save(id, { title: "Procédure de consignation", kind: "procedure", blobId: file("c").id, ext: "pdf", pageCount: 1, pages: [{ page: 1, text: "Avant toute intervention : couper, condamner, vérifier l’absence de tension, signaler." }], addedBy: "Owner" });
const listed = manuals.list(id);
assert.deepEqual(listed.manuals.map((m) => [m.title, m.kind, m.equipment]).sort(), [["Notice RXS", "manual", 1], ["Procédure de consignation", "procedure", 0], ["Schéma FTXS", "diagram", 1]]);
assert.deepEqual(listed.models, ["CH-200", "FTXS35K2V1B", "RXS-35 L3V1B"]);

// ── A search answers with the page, within the documents of the machine ──────
let r = manuals.search(id, { question: "protection haute pression", assetId: split.id });
assert.deepEqual(r.results.map((x) => [x.title, x.page, x.pageCount]), [["Notice RXS", 3, 3]]);
assert.match(r.results[0].excerpt, /E4 : protection haute pression/);
assert.deepEqual(r.scope, { kind: "equipment", model: "RXS-35 L3V1B" });
// The same words from the wall unit look in its own diagram, not in the other machine's notice.
assert.deepEqual(manuals.search(id, { question: "protection haute pression", assetId: wall.id }).results.map((x) => [x.title, x.page]), [["Schéma FTXS", 1]]);
// Across all documents both are found, each with its page.
assert.deepEqual(manuals.search(id, { question: "protection haute pression" }).results.map((x) => x.title).sort(), ["Notice RXS", "Schéma FTXS"]);
// A machine no document covers says so, instead of answering from another machine's manual.
r = manuals.search(id, { question: "protection haute pression", assetId: boiler.id });
assert.deepEqual([r.results, r.reason, r.scope.model], [[], "no_document", "CH-200"]);
// A question the documents do not answer says so.
r = manuals.search(id, { question: "couple de serrage du compresseur", manualId: notice.id });
assert.deepEqual([r.results, r.reason], [[], "no_match"]);

// ── Teams are closed to one another ──────────────────────────────────────────
assert.deepEqual(manuals.list("manuals-other").manuals, []);
assert.deepEqual(manuals.search("manuals-other", { question: "protection haute pression" }).reason, "no_document");
assert.deepEqual(manuals.search("manuals-other", { question: "protection haute pression", manualId: notice.id }).reason, "no_document");
assert.throws(() => manuals.search("manuals-other", { question: "pression", assetId: split.id }), /Equipment not found/);
assert.throws(() => manuals.remove("manuals-other", notice.id), /not found in this team/);

// ── A question in other words, or another language, still finds the page ─────
// A technician asks as they speak, not as the manufacturer wrote. By words alone this question
// finds nothing; with the local embedding model it finds the page, and the page is still cited.
const asked = "The unit stops on a high pressure fault, could it be a dirty coil?";
assert.equal(manuals.search(id, { question: asked }).reason, "no_match");
// Without the model on this device the answer is the search by words, and the model is named as what is missing.
const plain = await manuals.searchByMeaning(id, { question: asked }, { hasAdapter: () => false });
assert.deepEqual([plain.understanding, plain.reason, plain.requirement.filename], ["words", "no_match", EMBEDDING_MODEL.filename]);
assert.equal(EMBEDDING_MODEL.filename, EMBEDDING_MODEL.filename.toLowerCase());
// A stand-in for the model: texts about the same thing land close together, whatever their words.
const CONCEPTS = [["haute pression", "high pressure"], ["condenseur", "coil"], ["encrassement", "dirty"], ["bornier", "wiring", "câblage"], ["entretien", "maintenance"]];
const vector = (text) => { const v = new Float32Array(768); v[767] = 0.05; CONCEPTS.forEach((words, i) => { if (words.some((w) => text.toLowerCase().includes(w))) v[i] = 1; }); return v; };
const tools = { hasAdapter: () => true, embedQuery: async (text) => { assert.match(text, /^search_query: /); return Array.from(vector(text)); } };
const queued = () => db.prepare("SELECT source_id, source_text FROM embedding_queue WHERE source_table='gmao_manual_passage'").all();
// Importing a document handed its passages to the worker; until it has read them the search says so.
assert.ok(queued().length >= 3 && queued().every((q) => q.source_text.startsWith("search_document: ")));
const early = await manuals.searchByMeaning(id, { question: asked }, tools);
assert.deepEqual([early.understanding, early.results.length, early.indexing > 0], ["meaning", 0, true]);
for (const q of queued()) { embeddings.upsert({ sourceTable: "gmao_manual_passage", sourceId: q.source_id, embedding: vector(q.source_text) }); db.prepare("DELETE FROM embedding_queue WHERE source_table='gmao_manual_passage' AND source_id=?").run(q.source_id); }
const meant = await manuals.searchByMeaning(id, { question: asked }, tools);
assert.deepEqual([meant.understanding, meant.indexing, meant.results[0].title, meant.results[0].page, meant.results[0].by], ["meaning", 0, "Notice RXS", 3, "meaning"]);
// What comes back is the document's own lines, not a rewording.
assert.ok(pagesA[2].text.includes(meant.results[0].excerpt.split("\n")[0]));
// Asked in the document's words, the passage found both ways comes first.
assert.equal((await manuals.searchByMeaning(id, { question: "protection haute pression condenseur" }, tools)).results[0].by, "both");
// The scope still holds: another machine's documents only, and never another team's.
for (const r of (await manuals.searchByMeaning(id, { question: asked, assetId: wall.id }, tools)).results) assert.notEqual(r.title, "Notice RXS");
assert.equal((await manuals.searchByMeaning("manuals-other", { question: asked }, tools)).reason, "no_document");
// A model that fails to answer leaves the search by words standing.
assert.equal((await manuals.searchByMeaning(id, { question: "protection haute pression" }, { hasAdapter: () => true, embedQuery: async () => { throw new Error("down"); } })).results[0].page, 3);
const vectorsOf = (m) => db.prepare("SELECT count(*) n FROM embedding_meta WHERE source_table='gmao_manual_passage' AND source_id LIKE ?").get(`${m.id}|%`).n;
assert.ok(vectorsOf(wiring) > 0);

// ── Removing a document removes its pages from every answer ──────────────────
assert.deepEqual(manuals.remove(id, wiring.id, { removedBy: "Owner" }), { removed: true });
assert.equal(db.prepare("SELECT count(*) n FROM gmao_manual_pages WHERE manual_id=?").get(wiring.id).n, 0);
assert.equal(vectorsOf(wiring), 0, "its passages leave the search by meaning too");
assert.equal(manuals.search(id, { question: "protection haute pression", assetId: wall.id }).reason, "no_document");
assert.deepEqual(db.prepare("SELECT action, note FROM audit_entries WHERE company_id=? AND action LIKE 'gmao.manual%' ORDER BY ts, rowid").all(id).map((e) => [e.action, e.note]), [["gmao.manualAdded", "Notice RXS"], ["gmao.manualAdded", "Schéma FTXS"], ["gmao.manualAdded", "Procédure de consignation"], ["gmao.manualRemoved", "Schéma FTXS"]]);
assert.ok(general.id);
console.log("Equipment manuals passed");
