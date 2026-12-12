import { RECORDING_TYPES, heardText } from "../../../shared/callRecording.js";
import { unchangedStreak } from "../../../shared/earnedRule.js";
import { randomUUID, createHash } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import { denialReason } from "../../../shared/denialReason.js";
import {
  sanitizeIntakeAction,
  modelIntakeAction,
  groundedIntakeAction,
} from "../../../shared/companyIntake.js";
import { tableIntakeActions, sheetSummary, stampSheetRoles, applyLayouts, unmappedSheets, rowOrigin } from "../../../shared/intakeTables.js";
import { SHEET_ROLES } from "../../../shared/maintenanceRegister.js";
import { FILE_DELETED_NOTE } from "../../../shared/taskOrigin.js";
import { captureMetadata, captureActions } from "../../../shared/fieldCapture.js";
import { dateIn } from "../../../shared/proposalDay.js";
import * as blobs from "../blobs.js";
import * as issues from "./issues.js";
import * as automation from "./gmaoAutomation.js";
/** Known layouts first, then what the owner said of each tab. */
const prepared = (id, chunks, roles) => stampSheetRoles(applyLayouts(chunks, automation.layouts(id)), roles);
import {
  applyIntakeRecord,
  intakeContext,
  intakeRecord,
} from "./intakeRecords.js";
const db = () => get().db;
const hash = (v) => createHash("sha256").update(v).digest("hex");
const transaction =
  (fn) =>
  (...args) =>
    db().transaction(() => fn(...args))();
function company(id, active = false) {
  const c = db().prepare("SELECT charter FROM companies WHERE id=?").get(id);
  if (!c) throw new Error("Team not found.");
  const value = JSON.parse(c.charter);
  if (active && value.status !== "active") throw new Error("Team is paused.");
  return value;
}
function read(id, key) {
  company(id);
  const r = db()
    .prepare("SELECT * FROM company_intake_sources WHERE company_id=? AND id=?")
    .get(id, key);
  if (!r) throw new Error("Source not found in this team.");
  return { ...r, data: JSON.parse(r.data) };
}
const actionRow = (r) => ({
  ...r,
  data: JSON.parse(r.data),
  result: r.result ? JSON.parse(r.result) : null,
});
function actions(id, key) {
  return db()
    .prepare(
      "SELECT * FROM company_intake_actions WHERE company_id=? AND source_id=? ORDER BY ordinal",
    )
    .all(id, key)
    .map(actionRow);
}
function event(id, source, status, note, extra = {}) {
  audit.append(id, {
    kind: "intake",
    action: "intake.process",
    status,
    note,
    sourceId: source,
    ...extra,
  });
}
export function snapshot(id, { limit = 50, offset = 0, query = "" } = {}) {
  company(id);
  const take = Math.max(1, Math.min(Number(limit) || 50, 500)),
    skip = Math.max(0, Number(offset) || 0),
    search = String(query).slice(0, 250);
  return {
    batches: db().prepare('SELECT id,data FROM company_intake_batches WHERE company_id=? ORDER BY created_at DESC LIMIT 10').all(id).map(r=>({...JSON.parse(r.data),id:r.id})),
    sources: db()
      .prepare(
        "SELECT id,name,status,cursor,error,created_at AS createdAt,updated_at AS updatedAt FROM company_intake_sources WHERE company_id=? AND instr(lower(name),lower(?))>0 ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
      )
      .all(id, search, take, skip),
    total: db()
      .prepare(
        "SELECT count(*) n FROM company_intake_sources WHERE company_id=? AND instr(lower(name),lower(?))>0",
      )
      .get(id, search).n,
    counts: db()
      .prepare(
        "SELECT status,count(*) AS count FROM company_intake_sources WHERE company_id=? GROUP BY status",
      )
      .all(id),
    mailboxes: db()
      .prepare("SELECT * FROM company_intake_mailboxes WHERE company_id=?")
      .all(id)
      .map((r) => ({ id: r.id, ...JSON.parse(r.data) })),
  };
}
/**
 * The photos a technician sent with a report, for the owner who reviews it: read from this team's
 * source and nowhere else, so a blob id alone never opens an image.
 */
export function fieldPhotos(id, { id: key } = {}) {
  const capture = captureMetadata(read(id, key).data.metadata?.capture);
  if (capture?.kind !== "field_report") return [];
  return capture.photos.flatMap((p) => {
    const mimeType = p.ext === "jpg" ? "image/jpeg" : "image/png";
    try { return [{ role: p.role, mimeType, url: `data:${mimeType};base64,${blobs.read(p.blobId, p.ext).toString("base64")}` }]; }
    catch { return [{ role: p.role, mimeType, url: "", missing: true }]; }
  });
}
export function readSource(id, { id: key }) {
  const r = read(id, key);
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    cursor: r.cursor,
    error: r.error,
    chunkCount: r.data.chunks.length,
    pages: r.data.pages || [],
    metadata: r.data.metadata || {},
    blobId: r.data.blobId,
    ext: r.data.ext,
    text: r.data.chunks.join("\n\n"),
    sheets: sheetSummary(r.data.chunks),
    unmapped: unmappedSheets(r.data.chunks),
    // Each record says where it comes from in the file's own words, not as a stored row.
    actions: actions(id, key).map((a) => ({ ...a, origin: rowOrigin(a.data?.evidence, r.data.chunks) })),
    untrusted: true,
  };
}
export function readRecord(id, { actionId, recordId }) {
  company(id);
  const row = db()
    .prepare(
      "SELECT result FROM company_intake_actions WHERE company_id=? AND id=?",
    )
    .get(id, actionId);
  const receipt = JSON.parse(row?.result || "[]").find(
    (r) => r.id === recordId,
  );
  if (!receipt) throw new Error("Record is not linked to this import.");
  return intakeRecord(id, receipt);
}
function analysisText(id, data, cursor) {
  const chunk = data.chunks[cursor];
  if (!data.metadata?.parentId) return chunk;
  const parent = read(id, data.metadata.parentId);
  return `Related email (untrusted business evidence):\n${parent.data.chunks.join("\n").slice(0, 6000)}\n\nAttachment:\n${chunk}`;
}
/** The owner's meaning of each tab: only known meanings, bounded. */
function sheetRoles(value) {
  const roles = {};
  for (const [name, role] of Object.entries(value && typeof value === "object" ? value : {}).slice(0, 200))
    if (Object.hasOwn(SHEET_ROLES, role)) roles[String(name).slice(0, 250)] = role;
  return roles;
}
function assertChunks(chunks) {
  if (
    !Array.isArray(chunks) ||
    !chunks.length ||
    chunks.length > 2000 ||
    chunks.some((c) => typeof c !== "string" || c.length > 18000) ||
    chunks.join("").length > 8000000
  )
    throw new Error("Extracted text exceeds intake limits. Split the file.");
}
/**
 * `check` is set by this device alone, when it receives a technician's report and reads the work order's plan
 * (ingestFieldReport). A capture that comes from a window can never say it was checked.
 */
function fieldCapture(id, input, check = null) {
  const site = db().prepare("SELECT id,name FROM gmao_sites WHERE company_id=? AND id=?").get(id, String(input?.siteId || ""));
  if (!site) throw new Error("Choose the site of this capture.");
  const order = ["note", "field_report"].includes(input?.kind) ? db().prepare("SELECT id,title FROM gmao_work_orders WHERE company_id=? AND id=? AND site_id=?").get(id, String(input.workOrderId || ""), site.id) : null;
  // Names are read from the records, never from the form.
  const capture = captureMetadata({ ...input, site: site.name, siteId: site.id, workOrder: order?.title || "", checked: !!check, photoRequired: check?.photoRequired === true,
    receivedAt: check?.receivedAt, openedAt: check?.openedAt, zone: check?.zone, late: check?.late });
  if (!capture || (capture.kind !== "nameplate" && !order)) throw new Error(input?.kind !== "nameplate" ? "Choose the work order and the day of this note." : "Say what kind of machine this nameplate belongs to.");
  return capture;
}
/** What a window, a mailbox or an import adds to the queue. Whatever else is passed, nothing here is said checked. */
export const ingest = transaction((id, input = {}) => ingestSource(id, input, null));
/**
 * A technician's report as this device receives it (gmaoTechnicianLinks.submit), with what its work order's plan
 * asks: the one way a report is checked against its contract. Main only: it is not among the operations a window
 * may call (shared/companyOperations.js), so no window can have a report filed unread.
 */
export const ingestFieldReport = transaction((id, input = {}, check = {}) => ingestSource(id, input, { photoRequired: check?.photoRequired === true, receivedAt: check?.receivedAt, openedAt: check?.openedAt, zone: check?.zone, late: check?.late }));
function ingestSource(id, input, check) {
  company(id);
  if (input.parentId) read(id, input.parentId); // Only the owning team's saved email can supply context.
  const chunks = input.chunks;
  if (
    !Array.isArray(chunks) ||
    !chunks.length ||
    chunks.length > 2000 ||
    chunks.some((c) => typeof c !== "string" || c.length > 18000) ||
    chunks.join("").length > 8000000
  )
    throw new Error(
      "Source must contain bounded text chunks (maximum 8 million characters).",
    );
  const name = String(input.name || "")
    .trim()
    .slice(0, 250);
  if (!name) throw new Error("Source name is required.");
  // Byte hash when available; text hash deduplicates pasted/re-delivered messages.
  // A capture from the field names its own place: the site or work order must be this team's.
  const capture = input.capture ? fieldCapture(id, input.capture, check) : null;
  // The same note about two work orders is two captures.
  const identity = capture ? JSON.stringify([input.blobId || chunks, capture]) : input.blobId || JSON.stringify([input.connectorId || "", input.messageId || "", chunks]);
  // An archive and a current request have different effects. Keep legacy current hashes.
  const fingerprint = hash(input.mode === 'historical' ? JSON.stringify(['historical', identity]) : identity);
  const old = db()
    .prepare(
      "SELECT id FROM company_intake_sources WHERE company_id=? AND fingerprint=?",
    )
    .get(id, fingerprint);
  if (old) return { ...readSource(id, old), duplicate: true };
  if (
    input.blobId &&
    !db().prepare("SELECT id FROM blobs WHERE id=?").get(input.blobId)
  )
    throw new Error("Source file must be saved first.");
  // A recording is only ever the saved sound file itself, never text that claims to be one.
  const recording = input.recording === true;
  if (recording && (!input.blobId || !Object.hasOwn(RECORDING_TYPES, String(input.ext || "")) || capture)) throw new Error("A recording must be a saved sound file.");
  const key = randomUUID(),
    now = Date.now();
  const metadata = {
    mode: input.mode === 'historical' ? 'historical' : 'current',
    batchId: String(input.batchId || '').slice(0,100),
    relativePath: String(input.relativePath || '').slice(0,1000),
    channel: input.channel === "email" ? "email" : "file",
    sender: String(input.sender || "").slice(0, 300),
    messageId: String(input.messageId || "").slice(0, 300),
    // When the mail provider received the message: the date a proposal found in it cites.
    receivedAt: Number(input.receivedAt) > 0 ? Number(input.receivedAt) : null,
    connectorId: input.connectorId || null,
    sheets: sheetRoles(input.sheets),
    route: input.route?.id ? { id: String(input.route.id).slice(0, 100), documentType: String(input.route.documentType || "other").slice(0, 40) } : null,
    parentId: input.parentId || null,
    ...(capture ? { capture } : {}),
    ...(recording ? { recording: { state: "to_hear" } } : {}),
    attachmentNames: (Array.isArray(input.attachmentNames)
      ? input.attachmentNames
      : []
    )
      .slice(0, 40)
      .map((n) => String(n).slice(0, 250)),
  };
  db()
    .prepare(
      "INSERT INTO company_intake_sources(id,company_id,fingerprint,name,data,status,created_at,updated_at,error) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .run(
      key,
      id,
      fingerprint,
      name,
      JSON.stringify({
        chunks: prepared(id, chunks, metadata.sheets),
        extracted: input.needsExtraction !== true && !recording,
        blobId: input.blobId || null,
        ext: input.ext || null,
        metadata,
      }),
      input.error || recording ? "review" : "queued",
      now,
      now,
      input.error || null,
    );
  event(id, key, recording ? "to_hear" : "queued", name);
  // A technician's report is typed field by field: its proposal is ready at once, with no reading
  // by the team and no model. Complete against its contract, it is filed here; otherwise it waits for the owner.
  if (capture?.kind === "field_report" && input.needsExtraction !== true && !input.error) finishChunk(id, read(id, key), { actions: [] });
  return readSource(id, { id: key });
}
/**
 * A person listened to a recording. Either they wrote down what it says, and that text is analysed
 * like any message; or there is nothing to do with it, and it is closed with their name.
 * Nothing is created here: what the text leads to still waits for the owner's review.
 */
export const hearRecording = transaction((id, input = {}) => {
  const s = read(id, input.id), state = s.data.metadata?.recording;
  if (!state) throw new Error("This source is not a recording.");
  if (state.state !== "to_hear") throw new Error("This recording was already listened to.");
  const now = Date.now(), by = String(input.heardBy || "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 120);
  if (input.nothing === true) {
    if (!by) throw new Error("Say who listened to the recording.");
    s.data.metadata.recording = { state: "nothing", heardBy: by, heardAt: now };
    db().prepare("UPDATE company_intake_sources SET data=?,status='completed',cursor=1,error=NULL,updated_at=? WHERE id=?").run(JSON.stringify(s.data), now, s.id);
    event(id, s.id, "heard_nothing", s.name, { actor: by });
    return readSource(id, { id: s.id });
  }
  const text = heardText({ text: input.text, heardBy: by, sender: s.data.metadata.sender, name: s.name });
  const chunks = [];
  for (let i = 0; i < text.length; i += 12000) chunks.push(text.slice(i, i + 12000));
  s.data.chunks = prepared(id, chunks, []);
  s.data.extracted = true;
  s.data.metadata.recording = { state: "written", heardBy: by, heardAt: now, method: "person" };
  db().prepare("UPDATE company_intake_sources SET data=?,status='queued',cursor=0,attempts=0,error=NULL,next_at=0,lease=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(JSON.stringify(s.data), now, s.id);
  event(id, s.id, "heard", s.name, { actor: by });
  return readSource(id, { id: s.id });
});
export const claim = transaction((id) => {
  company(id, true);
  const now = Date.now();
  const row = db()
    .prepare(
      "SELECT * FROM company_intake_sources WHERE company_id=? AND ((status='queued' AND next_at<=?) OR (status='processing' AND lease_until<?)) ORDER BY created_at LIMIT 1",
    )
    .get(id, now, now);
  if (!row) return null;
  if (row.attempts >= 3) {
    db()
      .prepare(
        "UPDATE company_intake_sources SET status='review',error='Analysis interrupted repeatedly. Retry when the local model is available.' WHERE id=?",
      )
      .run(row.id);
    return null;
  }
  const lease = randomUUID(),
    data = JSON.parse(row.data);
  db()
    .prepare(
      "UPDATE company_intake_sources SET status='processing',lease=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE id=?",
    )
    .run(lease, now + 12 * 60000, now, row.id);
  return {
    id: row.id,
    name: row.name,
    lease,
    cursor: row.cursor,
    extracted: data.extracted !== false,
    blobId: data.blobId,
    ext: data.ext,
    chunk: analysisText(id, data, row.cursor),
    tableChunk: data.chunks[row.cursor],
    pages: data.pages || [],
    metadata: data.metadata,
    context: intakeContext(id, analysisText(id, data, row.cursor)),
  };
});
function assertLease(id, input, active = true) {
  const s = read(id, input.id);
  if (
    s.status !== "processing" ||
    s.lease !== input.lease ||
    s.lease_until <= Date.now()
  )
    throw new Error(
      "Intake lease expired. The current worker owns this source.",
    );
  company(id, active);
  return s;
}
export const renew = transaction((id, input) => {
  const s = assertLease(id, input);
  db()
    .prepare("UPDATE company_intake_sources SET lease_until=? WHERE id=?")
    .run(Date.now() + 12 * 60000, s.id);
  return { ok: true };
});
export const checkpoint = transaction((id,input)=>{
  const s=assertLease(id,input), p=input.page;
  if(s.data.extracted!==false || !p || !Number.isInteger(p.page) || p.page<1 || p.page>40 || typeof p.text!=='string' || p.text.length>200000 || !['text','ocr'].includes(p.method)) throw new Error('Page extraite invalide.');
  const pages=[...(s.data.pages||[]).filter(v=>v.page!==p.page),{page:p.page,total:p.total,text:p.text,method:p.method}].sort((a,b)=>a.page-b.page);
  db().prepare('UPDATE company_intake_sources SET data=?,updated_at=? WHERE id=?').run(JSON.stringify({...s.data,pages}),Date.now(),s.id);
  return {ok:true};
});
export const extracted = transaction((id, input) => {
  const s = assertLease(id, input);
  if (s.data.extracted !== false || s.cursor !== 0)
    throw new Error("Source text is already saved.");
  assertChunks(input.chunks);
  db()
    .prepare(
      "UPDATE company_intake_sources SET data=?,status='queued',lease=NULL,lease_until=NULL,attempts=0,next_at=0,error=NULL,updated_at=? WHERE id=?",
    )
    .run(
      JSON.stringify({ ...s.data, chunks: prepared(id, input.chunks, s.data.metadata?.sheets), extracted: true }),
      Date.now(),
      s.id,
    );
  return { ok: true };
});
const REMOVABLE = { work_order: "gmao_work_orders", task: "issues", equipment: "gmao_assets", site: "gmao_sites", client: "gmao_clients" };
const top = () => Object.fromEntries(Object.entries(REMOVABLE).map(([type, table]) => [type, db().prepare(`SELECT COALESCE(MAX(rowid),0) n FROM ${table}`).get().n]));
/** Remembers on the import which records it brought into being, so deleting it can undo exactly that. */
function remember(id, s, before) {
  const row = db().prepare("SELECT data FROM company_intake_sources WHERE id=?").get(s.id),
    data = JSON.parse(row.data),
    created = data.created || {};
  let changed = false;
  for (const [type, table] of Object.entries(REMOVABLE)) {
    const ids = db().prepare(`SELECT id FROM ${table} WHERE company_id=? AND rowid>?`).all(id, before[type]).map((r) => r.id);
    if (!ids.length) continue;
    created[type] = [...new Set([...(created[type] || []), ...ids])];
    changed = true;
  }
  if (changed) db().prepare("UPDATE company_intake_sources SET data=? WHERE id=?").run(JSON.stringify({ ...data, created }), s.id);
}
/** The records one proposal brought into being, kept on the proposal so that exactly those can be undone. */
function createdSince(id, before) {
  const out = {};
  for (const [type, table] of Object.entries(REMOVABLE)) {
    const ids = db().prepare(`SELECT id FROM ${table} WHERE company_id=? AND rowid>?`).all(id, before[type]).map((r) => r.id);
    if (ids.length) out[type] = ids;
  }
  return out;
}
/**
 * `decision` says who decided: "reader" (a recognised sheet), "confident" (a grounded, certain
 * proposal), "owner_unchanged" / "owner_edited" (a review), or "auto" (a kind the owner chose to
 * have filed without review).
 */
/**
 * Whose reading a row is when it is filed (review 37): the owner's when the owner decided it, code's when a reader
 * took it from the owner's own table or capture, the intake model's otherwise. A row stored before rows said who read
 * them is the model's: an unknown reading is never a person's.
 */
/** The decision recorded on a report filed because code found it complete against its contract. */
export const COMPLETE_REPORT = "complete_report";
const byModel = (data, decision) => !String(decision).startsWith("owner_") && data.readBy !== "code";
function apply(id, a, s, reviewed = false, decision = reviewed ? "owner_unchanged" : fromReader(a.data) ? "reader" : "confident") {
  try {
    const before = top();
    const result = db().transaction(() =>
      applyIntakeRecord(
        id,
        a.data,
        { id: s.id, actionId: a.id, name: s.name, chunks: s.data.chunks, capture: s.data.metadata?.capture || null },
        reviewed,
        byModel(a.data, decision),
      ),
    )();
    db()
      .prepare(
        "UPDATE company_intake_actions SET status='applied',result=?,error=NULL,revision=revision+1,decision=?,created_records=?,decided_at=?,undone_at=NULL WHERE id=?",
      )
      .run(JSON.stringify(result), decision, JSON.stringify(createdSince(id, before)), Date.now(), a.id);
    remember(id, s, before);
    event(id, s.id, "applied", s.name, {
      intakeActionId: a.id,
      recordType: a.data.type,
      records: result,
    });
  } catch (e) {
    db()
      .prepare(
        "UPDATE company_intake_actions SET status='review',error=?,revision=revision+1 WHERE id=?",
      )
      .run(String(e.message).slice(0, 1000), a.id);
  }
}
function summarize(id, s) {
  const current = read(id, s.id);
  if (current.cursor < current.data.chunks.length) return;
  const pending = actions(id, s.id).some((a) => a.status === "review");
  db()
    .prepare(
      "UPDATE company_intake_sources SET status=?,updated_at=? WHERE id=?",
    )
    .run(pending ? "review" : "completed", Date.now(), s.id);
}
export const finish = transaction((id, input) => finishChunk(id, assertLease(id, input), input));
function finishChunk(id, s, input) {
  if (s.data.extracted === false)
    throw new Error("Read the file before analysis.");
  if (!Array.isArray(input.actions) || input.actions.length > 80)
    throw new Error("Expected at most 80 extracted records per chunk.");
  const text = analysisText(id, s.data, s.cursor),
    base = s.cursor * 100;
  // Main process recomputes recognized tables: model output cannot omit rows or change facts.
  // A capture is rebuilt here from the stored text: what a model added stands only if the text carries it.
  const capture = captureMetadata(s.data.metadata?.capture);
  // A report this device checked against its contract and found complete needs nobody's reading.
  // One that arrived after its work order was closed or given to someone else is kept for the owner's reading,
  // complete or not: the office already decided something about that order, and code does not decide over it.
  const complete = capture?.kind === "field_report" && capture.checked && capture.missing.length === 0 && !capture.late;
  const mapped = capture ? captureActions(capture, s.data.chunks[s.cursor], input.capture) : tableIntakeActions(s.data.chunks[s.cursor]);
  const order = [
    "client",
    "site",
    "inventory_import",
    "equipment",
    "plan_import",
    "work_order",
    "proforma",
    "invoice",
    "grant",
    "sales",
    "task",
  ];
  (mapped || input.actions.map(modelIntakeAction))
    .map(sanitizeIntakeAction)
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
    .forEach((raw, index) => {
      // Each row says who read it: code, from a recognised table or a capture, or the model.
      const data = { ...sanitizeIntakeAction(raw), readBy: mapped ? "code" : "model" },
        key = randomUUID();
      const supported =
        data.evidence.trim().length >= 8 && text.includes(data.evidence);
      const error = s.data.metadata?.mode === 'historical' && !pastOnly(data)
        ? 'Une archive ne peut pas déclencher une opération courante.' : !supported
        ? "Extracted evidence does not match the source."
        : mapped
          ? data.reason || (capture && !complete ? "A capture from the field waits for your reading." : null)
          : groundedIntakeAction(data, text);
      db()
        .prepare(
          "INSERT INTO company_intake_actions(id,company_id,source_id,ordinal,data,error,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          key,
          id,
          s.id,
          base + index,
          JSON.stringify(data),
          error,
          Date.now(),
        );
      if (!error && data.confidence >= 0.9 && !waitsForReview(data) && (s.data.metadata?.mode !== 'historical' || (data.type === 'work_order' && pastOnly(data)))) apply(id, { id: key, data }, s, NEEDS_REVIEW.includes(data.type));
      // A complete report from the field: checked by code against its contract, filed as the owner would file it.
      // If it cannot be filed (its dossier moved meanwhile), it waits for the owner with the reason.
      else if (!error && complete && data.type === "maintenance_document") apply(id, { id: key, data }, s, true, COMPLETE_REPORT);
      // A kind the owner chose to have filed without review. Never an archive, never a held row.
      else if (!error && !mapped && s.data.metadata?.mode !== 'historical' && autonomous(id, data, s)) apply(id, { id: key, data }, s, true, "auto");
    });
  db()
    .prepare(
      "UPDATE company_intake_sources SET cursor=cursor+1,status='queued',lease=NULL,lease_until=NULL,attempts=0,error=NULL,next_at=0,updated_at=? WHERE id=?",
    )
    .run(Date.now(), s.id);
  // Once the whole file is read, rows that waited on another sheet of it (a checklist on its
  // machines, a line on its site) are tried again in dependency order.
  if (s.cursor + 1 >= (s.data.chunks?.length || 0)) retryCertain(id, s, true);
  summarize(id, s);
  if (capture && !mapped.length)
    db().prepare("UPDATE company_intake_sources SET status='review',error=?,updated_at=? WHERE id=?")
      .run(capture.kind === "nameplate" ? "No serial number could be read on this photo. Enter the equipment by hand." : "This note could not be read.", Date.now(), s.id);
  return readSource(id, { id: s.id });
}
const busy = (s) => s.status === "processing" && s.lease_until > Date.now();
/**
 * Reads the recognised tabs of a workbook at once. This is deterministic and local, so it does not
 * wait for the team's next cycle and works on a paused team. It stops at the first tab that needs
 * the model, which stays queued for the team.
 */
export const readTables = transaction((id, { id: key }) => {
  let s = read(id, key);
  if (busy(s) || s.data.extracted === false) return readSource(id, { id: key });
  let done = 0;
  while (s.cursor < s.data.chunks.length && done < 2000) {
    if (!tableIntakeActions(s.data.chunks[s.cursor])) break;
    finishChunk(id, s, { actions: [] });
    s = read(id, key);
    done++;
  }
  if (done) event(id, key, "read", s.name, { chunks: done });
  return { ...readSource(id, { id: key }), read: done };
});
/** Saves a workbook's tabs read by the application itself (no lease, no model) and reads them. */
export const saveWorkbook = transaction((id, { id: key, chunks }) => {
  const s = read(id, key);
  if (busy(s)) throw new Error("Analysis is running.");
  if (s.data.extracted !== false || s.cursor !== 0) return readSource(id, { id: key });
  assertChunks(chunks);
  db()
    .prepare("UPDATE company_intake_sources SET data=?,status='queued',lease=NULL,lease_until=NULL,attempts=0,next_at=0,error=NULL,updated_at=? WHERE id=?")
    .run(JSON.stringify({ ...s.data, chunks: prepared(id, chunks, s.data.metadata?.sheets), extracted: true }), Date.now(), key);
  return readTables(id, { id: key });
});
/** Reads a workbook again with the meaning the owner gives each tab. Refused once it created records. */
export const rereadTables = transaction((id, { id: key, sheets }) => {
  const s = read(id, key);
  if (busy(s)) throw new Error("Analysis is running.");
  if (s.data.extracted === false) throw new Error("Read the file before analysis.");
  if (actions(id, key).some((a) => a.status === "applied"))
    throw new Error("This import already created records. Delete the import with its records, then import the file again.");
  const roles = { ...(s.data.metadata?.sheets || {}), ...sheetRoles(sheets) };
  db().prepare("DELETE FROM company_intake_actions WHERE company_id=? AND source_id=?").run(id, key);
  db()
    .prepare("UPDATE company_intake_sources SET data=?,cursor=0,status='queued',lease=NULL,lease_until=NULL,attempts=0,next_at=0,error=NULL,updated_at=? WHERE id=?")
    .run(JSON.stringify({ ...s.data, chunks: prepared(id, s.data.chunks, roles), metadata: { ...s.data.metadata, sheets: roles } }), Date.now(), key);
  return readTables(id, { id: key });
});
/** Records this import created and no other import touched. Matched, older records are never listed. */
function createdBy(id, s) {
  const others = new Set();
  for (const r of db().prepare("SELECT result FROM company_intake_actions WHERE company_id=? AND source_id<>? AND result IS NOT NULL").all(id, s.id))
    for (const x of [].concat(JSON.parse(r.result) || [])) if (x?.id) others.add(x.id);
  for (const r of db().prepare("SELECT data FROM company_intake_sources WHERE company_id=? AND id<>?").all(id, s.id))
    for (const ids of Object.values(JSON.parse(r.data).created || {})) for (const x of ids) others.add(x);
  const out = { work_order: [], task: [], equipment: [], site: [], client: [] };
  for (const [type, table] of Object.entries(REMOVABLE))
    for (const rid of s.data.created?.[type] || [])
      if (!others.has(rid) && db().prepare(`SELECT 1 FROM ${table} WHERE company_id=? AND id=?`).get(id, rid)) out[type].push(rid);
  return out;
}
const kept = ["invoice", "grant", "sales", "proforma", "part"];
function removal(id, key) {
  const s = read(id, key), list = actions(id, key), created = createdBy(id, s);
  return {
    s,
    created,
    preview: {
      id: key,
      name: s.name,
      proposals: list.length,
      applied: list.filter((a) => a.status === "applied").length,
      // The file's archived readings, which go with it whatever is kept.
      documents: db().prepare("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND source_id=? AND (kind='archive' OR work_order_id IS NULL)").get(id, key).n,
      workOrders: created.work_order.length,
      tasks: created.task.length,
      equipment: created.equipment.length,
      sites: created.site.length,
      clients: created.client.length,
      // Created here but confirmed by another import since: they stay.
      shared: Object.values(s.data.created || {}).flat().length - Object.values(created).flat().length,
      // Money records are never removed with an import: they are cancelled where they live.
      financial: list.flatMap((a) => [].concat(a.result || [])).filter((x) => kept.includes(x?.type)).length,
    },
  };
}
export function removalPreview(id, { id: key }) {
  return removal(id, key).preview;
}
/**
 * Deletes an import. With `records`, also deletes what it created and nothing else: a record another
 * import or later work depends on is kept and counted. Destructive, so the owner confirms it.
 */
export const removeSource = transaction((id, { id: key, records = false, confirmed = false }) => {
  if (confirmed !== true) throw new Error("Deleting an import must be confirmed.");
  const { s, created, preview } = removal(id, key);
  if (busy(s)) throw new Error("Analysis is running.");
  const deleted = { workOrders: 0, tasks: 0, equipment: 0, sites: 0, clients: 0, documents: 0 };
  const attempt = (fn) => { try { db().transaction(fn)(); return true; } catch { return false; } };
  const n = (sql, ...args) => db().prepare(sql).get(id, ...args).n;
  db().prepare("DELETE FROM company_intake_actions WHERE company_id=? AND source_id=?").run(id, key);
  if (records) {
    for (const t of created.task) if (attempt(() => issues.remove(id, t))) deleted.tasks++;
    for (const w of created.work_order)
      if (attempt(() => {
        // Its register line and its reference numbers only index this dossier. Anything else filed on
        // it (a report, a document from another source) still holds it back.
        db().prepare("DELETE FROM gmao_case_records WHERE company_id=? AND work_order_id=? AND (source_id=? OR kind IN ('reference','register'))").run(id, w, key);
        db().prepare("DELETE FROM gmao_work_orders WHERE company_id=? AND id=?").run(id, w);
      })) deleted.workOrders++;
    // Deleting a site or a machine cascades, so each goes only when nothing is left under it.
    for (const a of created.equipment)
      if (!n("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND asset_id=?", a) &&
        attempt(() => db().prepare("DELETE FROM gmao_assets WHERE company_id=? AND id=?").run(id, a))) deleted.equipment++;
    for (const site of created.site)
      if (!n("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND site_id=?", site) &&
        !n("SELECT count(*) n FROM gmao_assets WHERE company_id=? AND site_id=?", site) &&
        attempt(() => {
          db().prepare("DELETE FROM gmao_case_records WHERE company_id=? AND site_id=? AND source_id=?").run(id, site, key);
          db().prepare("DELETE FROM gmao_sites WHERE company_id=? AND id=?").run(id, site);
        })) deleted.sites++;
    for (const c of created.client)
      if (!n("SELECT count(*) n FROM gmao_sites WHERE company_id=? AND client_id=?", c) &&
        attempt(() => db().prepare("DELETE FROM gmao_clients WHERE company_id=? AND id=?").run(id, c))) deleted.clients++;
  }
  // A work order that stays keeps what the file said about it: its register line (which states its
  // stage, to the owner and to its client), its references, its machines. They are detached from
  // the file, not deleted with it: tidying the list of files must not send a job backwards.
  const detached = db().prepare("UPDATE gmao_case_records SET source_id=NULL WHERE company_id=? AND source_id=? AND kind<>'archive' AND work_order_id IS NOT NULL").run(id, key).changes;
  // A task that stays is told once that its file is gone, so nobody is sent to read what no
  // longer exists; the line's values it carries are its evidence from now on.
  let tasksTold = 0;
  const fromFile = db().prepare("SELECT id FROM issues WHERE company_id=? AND json_extract(origin,'$.sourceId')=?").all(id, key).map((r) => r.id);
  for (const t of new Set([...created.task, ...fromFile])) {
    const row = db().prepare("SELECT description,origin FROM issues WHERE company_id=? AND id=?").get(id, t);
    if (!row) continue;
    const origin = row.origin ? JSON.parse(row.origin) : null, told = String(row.description || "").includes(FILE_DELETED_NOTE);
    db().prepare("UPDATE issues SET description=?,origin=?,updated_at=? WHERE company_id=? AND id=?")
      .run(told ? row.description : `${FILE_DELETED_NOTE}\n\n${row.description || ""}`.trim(), origin ? JSON.stringify({ ...origin, fileDeleted: true }) : null, Date.now(), id, t);
    tasksTold++;
  }
  // Archived readings exist only as evidence of this file; they cannot outlive it.
  deleted.documents = db().prepare("DELETE FROM gmao_case_records WHERE company_id=? AND source_id=?").run(id, key).changes;
  db().prepare("DELETE FROM company_intake_sources WHERE company_id=? AND id=?").run(id, key);
  audit.append(id, { kind: "intake", action: "intake.remove", status: "deleted", note: s.name, sourceId: key, records: !!records, deleted, detached, tasksTold });
  return { ok: true, name: s.name, records: !!records, deleted, keptRecords: records ? {
    workOrders: preview.workOrders - deleted.workOrders, tasks: preview.tasks - deleted.tasks, equipment: preview.equipment - deleted.equipment,
    sites: preview.sites - deleted.sites, clients: preview.clients - deleted.clients, financial: preview.financial } : null };
});
/** `readerOnly`: the automatic pass never retries what a model proposed; that stays a person's decision. */
function retryCertain(id, s, readerOnly = false) {
  let retried = 0;
  const last = (a) => Number(a.data.type === 'plan_import');
  for (const a of actions(id, s.id).sort((x, y) => last(x) - last(y))) {
    if (a.status !== 'review' || !a.error || a.data.reason || a.data.confidence < 0.9) continue;
    if (waitsForReview(a.data) || (readerOnly && !fromReader(a.data))) continue;
    if (s.data.metadata?.mode === 'historical' && !(a.data.type === 'work_order' && pastOnly(a.data))) continue;
    apply(id, a, s, NEEDS_REVIEW.includes(a.data.type));
    if (db().prepare("SELECT status FROM company_intake_actions WHERE id=?").get(a.id).status === 'applied') retried++;
  }
  return retried;
}
export const fail = transaction((id, input) => {
  const s = assertLease(id, input, false);
  db()
    .prepare(
      "UPDATE company_intake_sources SET status=?,error=?,lease=NULL,lease_until=NULL,next_at=?,updated_at=? WHERE id=?",
    )
    .run(
      s.attempts >= 3 ? "review" : "queued",
      String(input.error || "Analysis failed.").slice(0, 1000),
      Date.now() + Math.min(s.attempts * 60000, 5 * 60000),
      Date.now(),
      s.id,
    );
  event(id, s.id, "retry", s.name);
  return { status: "retry" };
});
export const retry = transaction((id, { id: key }) => {
  const s = read(id, key);
  if (s.status === "processing") throw new Error("Analysis is running.");
  if (s.cursor >= s.data.chunks.length)
    throw new Error("Analysis is complete; review the remaining records.");
  db()
    .prepare(
      "UPDATE company_intake_sources SET status='queued',attempts=0,next_at=0,error=NULL WHERE id=?",
    )
    .run(key);
  return { ok: true };
});
export const prepareArchive = transaction((id, {id:key}) => {
  const source=read(id,key);
  if(source.status==='processing') throw new Error('Attendez la fin de l’analyse en cours.');
  if(!source.data.blobId) throw new Error('Joignez le document original avant la saisie.');
  const existing=actions(id,key).find(a=>a.data.type==='maintenance_document' && a.status!=='dismissed');
  if(!existing) {
    const ordinal=db().prepare('SELECT COALESCE(MAX(ordinal),-1)+1 n FROM company_intake_actions WHERE source_id=?').get(key).n;
    const action=sanitizeIntakeAction({type:'maintenance_document',confidence:0,evidence:'Saisie manuelle à vérifier sur le document original.',data:{title:source.name,site:'',references:[],equipment:[],visits:[],parts:[],fluids:[],blockers:[],signatures:[]}});
    db().prepare('INSERT INTO company_intake_actions(id,company_id,source_id,ordinal,data,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(),id,key,ordinal,JSON.stringify(action),Date.now());
  }
  db().prepare("UPDATE company_intake_sources SET status='review',cursor=?,lease=NULL,lease_until=NULL,error=NULL,updated_at=? WHERE id=?").run(source.data.chunks.length,Date.now(),key);
  event(id,key,'manual_review',source.name);
  return readSource(id,{id:key});
});
const HISTORY_ONLY = ['maintenance_document','site','client','equipment'];
// Past work stays past: a dossier the register closed or cancelled starts nothing current.
const pastOnly = (data) => HISTORY_ONLY.includes(data.type) || (data.type === 'work_order' && !!data.data?.registerStatus);
// Read by fixed rules from the workbook's own columns: applied without waiting for a person.
const NEEDS_REVIEW = ['maintenance_document', 'inventory_import', 'plan_import'];
// A model can emit neither a `register` line nor a whole-sheet import, so these come from the workbook reader alone.
const fromReader = (data) => data.confidence === 1 && (!!data.data?.register || ['inventory_import', 'plan_import'].includes(data.type));
const waitsForReview = (data) => NEEDS_REVIEW.includes(data.type) && !fromReader(data);
/**
 * One decision for every proposal of a source that waits with no objection (archives of
 * finished work, reference sheets). Held rows keep their individual review.
 */
// Review 28, item 10: the rows a source proposes are the owner's own imported rows, so setting one aside needs no
// reason; one given is kept with it. The trail says who set it aside either way.
/** The decision kept on the proposals of a report its technician sent again before the owner decided it. */
export const REPLACED_REPORT = "replaced_report";
/**
 * A technician's report that the same technician sent again for the same work order, to complete it, before the
 * owner decided it: its proposals leave the review, where the later report stands in its place. Nothing is
 * deleted: the source, its original and its photos stay in the history, and the trail says which report took its
 * place. Only a report nobody has decided: one the owner filed, set aside or undid, or that code filed, stays as
 * it is and the later send is one more report. Main only (called when the later report is received,
 * gmaoTechnicianLinks.submit): it is not among the operations a window may call.
 * @returns whether it was replaced
 */
export const replaceReport = transaction((id, sourceId, bySourceId) => {
  const s = read(id, sourceId);
  if (s.data.metadata?.capture?.kind !== "field_report") return false;
  const rows = actions(id, s.id);
  if (!rows.length || rows.some((a) => a.status !== "review" || a.decision)) return false;
  db().prepare("UPDATE company_intake_actions SET status='dismissed',revision=revision+1,decision=?,reason=NULL,decided_at=? WHERE company_id=? AND source_id=?").run(REPLACED_REPORT, Date.now(), id, s.id);
  summarize(id, s);
  event(id, s.id, "dismissed", s.name, { replacedBy: String(bySourceId || ""), reason: "Replaced by a later report from the same technician" });
  return true;
});
export const OWNER_DISMISSED = "Dismissed by the owner";
export const OWNER_RESTORED = "Brought back by the owner";
const optionalReason = (value) => String(value ?? "").trim().slice(0, 1000) || null;
export const reviewBatch = transaction((id, input = {}) => {
  company(id);
  const reason = input.decision === 'dismiss' ? optionalReason(input.reason) : null;
  const s = read(id, input.sourceId);
  if (!['apply', 'dismiss'].includes(input.decision)) throw new Error('Choose to confirm or dismiss.');
  if (input.decision === 'apply' && input.confirmed !== true) throw new Error('Confirm the extracted fields.');
  const types = Array.isArray(input.types) && input.types.length ? input.types : null,
    held = input.scope === 'held';
  if (held && input.decision === 'apply') throw new Error('Held rows are confirmed one by one.');
  let changed = 0;
  // A checklist is attached to machines: the equipment register of the same file goes first.
  const last = (a) => Number(a.data.type === 'plan_import');
  for (const a of actions(id, s.id).sort((x, y) => last(x) - last(y))) {
    if (a.status !== 'review' || !!a.error !== held) continue;
    if (types && !types.includes(a.data.type)) continue;
    if (input.decision === 'dismiss')
      db().prepare("UPDATE company_intake_actions SET status='dismissed',revision=revision+1,decision='owner_dismissed',reason=?,decided_at=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) WHERE id=?").run(reason, a.id);
    else {
      if (s.data.metadata?.mode === 'historical' && !pastOnly(a.data)) continue;
      apply(id, a, s, true);
    }
    changed++;
  }
  summarize(id, s);
  event(id, s.id, input.decision === 'dismiss' ? 'dismissed' : 'reviewed', s.name, { batch: true, count: changed, ...(input.decision === 'dismiss' ? { reason: reason || OWNER_DISMISSED } : {}) });
  return { ...readSource(id, { id: s.id }), batch: { changed } };
});
/**
 * Proposals waiting for the owner, grouped so they are decided by exception: one line per kind of
 * record instead of one confirmation per row. Clean groups can be confirmed together after looking
 * at a sample; rows the application could not place are listed apart with their reason.
 */
const groupOf = (a) => {
  const d = a.data, nature = d.type === 'work_order' ? (d.data?.kind || d.data?.type || 'corrective') : '';
  const reason = a.error ? String(a.error).replace(/[:：].*$/s, '').replace(/[0-9]+/g, '#').slice(0, 120) : '';
  return { type: d.type, nature, reader: fromReader(d), held: !!a.error, reason, key: hash(JSON.stringify([d.type, nature, fromReader(d), reason])).slice(0, 16) };
};
function pendingRows(id) {
  return db()
    .prepare("SELECT a.*, s.name AS source_name FROM company_intake_actions a JOIN company_intake_sources s ON s.id=a.source_id WHERE a.company_id=? AND a.status='review' AND NOT (s.status='processing' AND s.lease_until>?) ORDER BY a.created_at, a.ordinal")
    .all(id, Date.now())
    .map((r) => ({ ...actionRow(r), sourceName: r.source_name }));
}
/**
 * Reports technicians sent from the field that wait to be read. They are named by their work
 * order and their author: the owner reads each one, so they are never a row of an anonymous group.
 */
export function fieldReportsWaiting(id) {
  company(id);
  return db()
    .prepare("SELECT a.id, a.source_id, a.created_at, s.data FROM company_intake_actions a JOIN company_intake_sources s ON s.id=a.source_id WHERE a.company_id=? AND a.status='review' AND json_extract(s.data,'$.metadata.capture.kind')='field_report' ORDER BY a.created_at")
    .all(id)
    .flatMap((r) => {
      const c = captureMetadata(JSON.parse(r.data).metadata?.capture);
      return c ? [{ actionId: r.id, sourceId: r.source_id, receivedAt: r.created_at, workOrderId: c.workOrderId, workOrder: c.workOrder, siteId: c.siteId, site: c.site, technician: c.technician, day: c.report.day, photos: c.photos.filter((p) => p.role === "photo").length, signed: !!c.report.signature?.signed,
        // What the receiving device found lacking against the contract; a report it found complete waits only if it could not be filed.
        checked: c.checked, missing: c.missing, end: c.report.end, openedOn: c.openedAt && c.zone ? dateIn(c.openedAt, c.zone) : "", late: c.late || null }] : [];
    });
}
/** Reports from the field filed at receipt because code found them complete against their contract. */
export function fieldReportsFiled(id, since = 0) {
  company(id);
  return db()
    .prepare("SELECT a.id, a.source_id, a.decided_at, s.data FROM company_intake_actions a JOIN company_intake_sources s ON s.id=a.source_id WHERE a.company_id=? AND a.status='applied' AND a.decision=? AND a.decided_at>=? ORDER BY a.decided_at")
    .all(id, COMPLETE_REPORT, since)
    .flatMap((r) => {
      const c = captureMetadata(JSON.parse(r.data).metadata?.capture);
      return c ? [{ actionId: r.id, sourceId: r.source_id, filedAt: r.decided_at, workOrderId: c.workOrderId, workOrder: c.workOrder, siteId: c.siteId, site: c.site, technician: c.technician, day: c.report.day, photos: c.photos.filter((p) => p.role === "photo").length }] : [];
    });
}
export function reviewGroups(id, { withoutFieldReports = false } = {}) {
  company(id);
  const groups = new Map(), apart = withoutFieldReports ? new Set(fieldReportsWaiting(id).map((f) => f.actionId)) : null;
  for (const a of pendingRows(id)) {
    if (apart?.has(a.id)) continue;
    const g = groupOf(a), seen = groups.get(g.key) || { ...g, count: 0, lowestConfidence: 1, sources: [], samples: [], items: [] };
    seen.count++;
    // Every row of the group by its name: a decision for the whole group is shown with each thing it decides.
    seen.items.push({ actionId: a.id, title: String(a.data.data?.title || a.data.data?.name || a.data.data?.reference || a.sourceName).slice(0, 200) });
    seen.lowestConfidence = Math.min(seen.lowestConfidence, Number(a.data.confidence) || 0);
    if (!seen.sources.some((x) => x.id === a.source_id) && seen.sources.length < 20) seen.sources.push({ id: a.source_id, name: a.sourceName });
    // A sample is the evidence the owner checks before deciding for the whole group.
    if (seen.samples.length < 5)
      seen.samples.push({ actionId: a.id, sourceId: a.source_id, title: String(a.data.data?.title || a.data.data?.name || a.data.data?.reference || a.sourceName).slice(0, 200), evidence: String(a.data.evidence || '').slice(0, 300), error: a.error || null });
    groups.set(g.key, seen);
  }
  // What can be decided at once comes first, the largest group at the top.
  return [...groups.values()].sort((x, y) => Number(x.held) - Number(y.held) || y.count - x.count);
}
/** Decides a whole group. `expected` is the count the owner saw: a group that changed since is refused. */
export const decideGroup = transaction((id, input = {}) => {
  company(id);
  if (!['apply', 'dismiss'].includes(input.decision)) throw new Error('Choose to confirm or dismiss.');
  if (input.confirmed !== true) throw new Error('Confirm the decision for the whole group.');
  const rows = pendingRows(id).filter((a) => groupOf(a).key === input.key);
  if (!rows.length) throw new Error('Nothing is waiting in this group any more.');
  if (rows.length !== Number(input.expected)) throw new Error('This group changed since it was shown. Look at it again.');
  if (input.decision === 'apply' && rows.some((a) => a.error)) throw new Error('Held rows are confirmed one by one.');
  // Dismissing a whole group takes one reason, kept with each of its rows (review 25): there is none without one.
  const reason = input.decision === 'dismiss' ? denialReason(input.reason) : null;
  const sources = new Map();
  let applied = 0, dismissed = 0, left = 0;
  const last = (a) => Number(a.data.type === 'plan_import');
  for (const a of rows.sort((x, y) => last(x) - last(y))) {
    const s = sources.get(a.source_id) || read(id, a.source_id);
    sources.set(a.source_id, s);
    if (input.decision === 'dismiss') {
      db().prepare("UPDATE company_intake_actions SET status='dismissed',revision=revision+1,decision='owner_dismissed',reason=?,decided_at=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) WHERE id=?").run(reason, a.id);
      dismissed++;
    } else if (s.data.metadata?.mode === 'historical' && !pastOnly(a.data)) left++;
    else {
      apply(id, a, s, true);
      db().prepare("SELECT status FROM company_intake_actions WHERE id=?").get(a.id).status === 'applied' ? applied++ : left++;
    }
  }
  for (const s of sources.values()) summarize(id, s);
  audit.append(id, { kind: 'intake', action: 'intake.group', status: input.decision === 'apply' ? 'reviewed' : 'dismissed', note: reason ? `${rows[0].data.type} · ${reason}` : rows[0].data.type, group: input.key, applied, dismissed, left, sources: [...sources.keys()] });
  return { applied, dismissed, left, groups: reviewGroups(id) };
});
/**
 * Earned autonomy. Only reference records that are internal and reversible qualify; a work order,
 * an invoice, a purchase or anything sent to a client always waits for the owner. A kind is offered
 * once the owner confirmed it unchanged many times in a row, and nothing is filed automatically
 * until the owner turns that kind on.
 */
export const AUTONOMY_KINDS = Object.freeze(["client", "site", "equipment", "work_order"]);
export const AUTONOMY_STREAK = 20;
const AUTONOMY_FLOOR = 0.5, WORK_ORDER_FLOOR = 0.7;
/**
 * Whether the owner allowed this proposal to be filed without review. A work order qualifies only
 * when its message came in through one of the owner's mail routes, reads above a higher floor, and
 * is filed as a plain request: a state beyond "reported" would prepare a notice to the client, and
 * nothing client-facing is ever automatic.
 */
function autonomous(id, data, s) {
  if (!AUTONOMY_KINDS.includes(data.type)) return false;
  const routed = (routeId) => !!routeId && !!db().prepare("SELECT 1 FROM company_mail_routes WHERE company_id=? AND id=? AND enabled=1").get(id, routeId);
  if (data.type === "work_order" && (!routed(s.data.metadata?.route?.id) || data.confidence < WORK_ORDER_FLOOR || (data.data?.status || "reported") !== "reported")) return false;
  if (data.confidence < AUTONOMY_FLOOR) return false;
  return !!db().prepare("SELECT 1 FROM gmao_autonomy WHERE company_id=? AND kind=?").get(id, data.type);
}
/** Refuses unless a work order filed automatically is exactly as the filing left it. */
function untouchedOrder(id, order, sourceId, since, used) {
  const n = (sql, ...args) => db().prepare(sql).get(id, order, ...args).n;
  const row = db().prepare("SELECT status, updated_at FROM gmao_work_orders WHERE company_id=? AND id=?").get(id, order);
  if (!row) return;
  if (row.status !== "reported" || row.updated_at > since) throw new Error(used);
  for (const table of ["gmao_outbox", "gmao_customer_notifications", "gmao_quotes", "gmao_procurements", "gmao_invoices", "gmao_billing_lines", "gmao_attachment_sheets", "gmao_documents", "gmao_penalties", "gmao_client_requests"])
    if (n(`SELECT count(*) n FROM ${table} WHERE company_id=? AND work_order_id=?`)) throw new Error(used);
  if (n("SELECT count(*) n FROM gmao_work_order_events WHERE company_id=? AND work_order_id=? AND happened_at>?", since)) throw new Error(used);
  if (n("SELECT count(*) n FROM gmao_case_records WHERE company_id=? AND work_order_id=? AND NOT (source_id IS ? OR kind IN ('reference','register'))", sourceId)) throw new Error(used);
}
export function autonomy(id) {
  company(id);
  const enabled = new Map(db().prepare("SELECT * FROM gmao_autonomy WHERE company_id=?").all(id).map((r) => [r.kind, r]));
  return AUTONOMY_KINDS.map((kind) => {
    // The streak is the owner's most recent decisions on this kind, newest first, until one was not "confirmed unchanged".
    const decisions = db()
      .prepare("SELECT decision FROM company_intake_actions WHERE company_id=? AND json_extract(data,'$.type')=? AND json_extract(data,'$.imported') IS NULL AND decision IN ('owner_unchanged','owner_edited','owner_dismissed','undone') ORDER BY decided_at DESC, rowid DESC LIMIT 200")
      .all(id, kind);
    const streak = unchangedStreak(decisions);
    const row = enabled.get(kind);
    // Filed without asking here: one imported with a restored copy was filed in the original.
    const filed = db()
      .prepare("SELECT id, source_id, data, decided_at FROM company_intake_actions WHERE company_id=? AND json_extract(data,'$.type')=? AND decision='auto' AND status='applied' AND json_extract(data,'$.imported') IS NULL ORDER BY decided_at DESC LIMIT 50")
      .all(id, kind)
      .map((r) => ({ actionId: r.id, sourceId: r.source_id, decidedAt: r.decided_at, title: String(JSON.parse(r.data).data?.name || JSON.parse(r.data).data?.title || JSON.parse(r.data).data?.assetCode || kind).slice(0, 200) }));
    return { kind, enabled: !!row, enabledAt: row?.enabled_at || null, enabledBy: row?.enabled_by || null, streak, needed: AUTONOMY_STREAK, offered: !row && streak >= AUTONOMY_STREAK, filed };
  });
}
const named = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };
export const setAutonomy = transaction((id, input = {}) => {
  company(id);
  if (!AUTONOMY_KINDS.includes(input.kind)) throw new Error("This kind of record always waits for your review.");
  // Switching a permission off is a person's act like granting it: the log names who ended it.
  if (!input.enabled) {
    const by = named(input.approvedBy);
    db().prepare("DELETE FROM gmao_autonomy WHERE company_id=? AND kind=?").run(id, input.kind);
    audit.append(id, { kind: "intake", action: "intake.autonomy", status: "disabled", note: input.kind, approvedBy: by });
    return autonomy(id);
  }
  const who = String(input.approvedBy || "").trim().slice(0, 120);
  if (input.confirmed !== true || !who) throw new Error("Name who approves automatic filing and confirm it.");
  if (autonomy(id).find((k) => k.kind === input.kind).streak < AUTONOMY_STREAK)
    throw new Error("Automatic filing is offered after 20 confirmations in a row without a correction.");
  db().prepare("INSERT INTO gmao_autonomy(company_id,kind,enabled_at,enabled_by) VALUES(?,?,?,?) ON CONFLICT(company_id,kind) DO UPDATE SET enabled_at=excluded.enabled_at,enabled_by=excluded.enabled_by").run(id, input.kind, Date.now(), who);
  audit.append(id, { kind: "intake", action: "intake.autonomy", status: "enabled", note: input.kind, approvedBy: who });
  return autonomy(id);
});
/**
 * Undoes one automatic filing: the records it created are removed and the proposal returns to the
 * owner's review. It is all or nothing — once such a record is in use, it is corrected where it
 * lives. Undoing also turns automatic filing off for that kind: the trust it rested on was wrong.
 *
 * It removes records and ends a permission, so it is taken under a name: with none, the log said nobody did either.
 */
export const undoAction = transaction((id, input = {}) => {
  company(id);
  if (input.confirmed !== true) throw new Error("Confirm the undo.");
  const by = named(input.decidedBy);
  const row = db().prepare("SELECT * FROM company_intake_actions WHERE company_id=? AND id=?").get(id, input.actionId);
  if (!row) throw new Error("Intake action not found.");
  const a = actionRow(row);
  if (a.status !== "applied" || a.decision !== "auto") throw new Error("Only an automatic filing can be undone here.");
  const created = JSON.parse(row.created_records || "{}"), n = (sql, ...args) => db().prepare(sql).get(id, ...args).n;
  const used = "This record is already in use. Correct it where it lives.";
  if (a.data.type === "work_order") {
    // An order this filing only matched was not created by it: there is nothing of its own to take back.
    if (!(created.work_order || []).length) throw new Error(used);
    for (const task of created.task || []) {
      const t = db().prepare("SELECT status, updated_at FROM issues WHERE company_id=? AND id=?").get(id, task);
      if (t && (t.updated_at > row.decided_at || ["in_progress", "done", "completed"].includes(t.status))) throw new Error(used);
    }
    for (const order of created.work_order) {
      untouchedOrder(id, order, a.source_id, row.decided_at, used);
      // The request leaves with its index lines; its deadline clock and exceptions go with the row.
      db().prepare("DELETE FROM gmao_case_records WHERE company_id=? AND work_order_id=?").run(id, order);
      db().prepare("DELETE FROM gmao_work_orders WHERE company_id=? AND id=?").run(id, order);
    }
  }
  for (const asset of created.equipment || []) {
    if (n("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND asset_id=?", asset)) throw new Error(used);
    db().prepare("DELETE FROM gmao_assets WHERE company_id=? AND id=?").run(id, asset);
  }
  for (const site of created.site || []) {
    if (n("SELECT count(*) n FROM gmao_work_orders WHERE company_id=? AND site_id=?", site) || n("SELECT count(*) n FROM gmao_assets WHERE company_id=? AND site_id=?", site)) throw new Error(used);
    db().prepare("DELETE FROM gmao_sites WHERE company_id=? AND id=?").run(id, site);
  }
  for (const client of created.client || []) {
    if (n("SELECT count(*) n FROM gmao_sites WHERE company_id=? AND client_id=?", client)) throw new Error(used);
    try { db().prepare("DELETE FROM gmao_clients WHERE company_id=? AND id=?").run(id, client); } catch { throw new Error(used); }
  }
  for (const task of created.task || []) issues.remove(id, task);
  db().prepare("UPDATE company_intake_actions SET status='review',result=NULL,created_records=NULL,decision='undone',decided_at=?,undone_at=?,revision=revision+1 WHERE id=?").run(Date.now(), Date.now(), a.id);
  db().prepare("DELETE FROM gmao_autonomy WHERE company_id=? AND kind=?").run(id, a.data.type);
  const s = read(id, a.source_id);
  db().prepare("UPDATE company_intake_sources SET status='review',updated_at=? WHERE id=?").run(Date.now(), s.id);
  audit.append(id, { kind: "intake", action: "intake.undo", status: "undone", note: a.data.type, intakeActionId: a.id, sourceId: s.id, removed: created, approvedBy: by });
  return { ok: true, autonomy: autonomy(id) };
});
/** Try again the rows that were certain but could not be written (site or client added since). */
export const reapply = transaction((id, input = {}) => {
  company(id);
  const s = read(id, input.sourceId);
  const retried = retryCertain(id, s);
  summarize(id, s);
  const after = readSource(id, { id: s.id });
  event(id, s.id, 'reviewed', s.name, { batch: true, retried });
  return { ...after, batch: { retried } };
});
export const review = transaction((id, input) => {
  company(id);
  const row = db()
    .prepare("SELECT * FROM company_intake_actions WHERE company_id=? AND id=?")
    .get(id, input.actionId);
  if (!row) throw new Error("Intake action not found.");
  const a = actionRow(row),
    s = read(id, a.source_id);
  if (a.status !== "review") return readSource(id, { id: s.id });
  if (input.revision !== a.revision)
    throw new Error("This record changed. Refresh before reviewing.");
  if (input.decision === "dismiss")
    db()
      .prepare(
        "UPDATE company_intake_actions SET status='dismissed',revision=revision+1,decision='owner_dismissed',reason=?,decided_at=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER) WHERE id=?",
      )
      .run(optionalReason(input.reason), a.id);
  else {
    if (input.confirmed !== true)
      throw new Error("Confirm the extracted fields.");
    if(s.data.metadata?.mode === 'historical' && !pastOnly(a.data)) throw new Error('Cette archive ne peut pas créer une opération courante.');
    const data = sanitizeIntakeAction({
      ...a.data,
      data: input.data || a.data.data,
    });
    db()
      .prepare("UPDATE company_intake_actions SET data=? WHERE id=?")
      .run(JSON.stringify(data), a.id);
    apply(id, { ...a, data }, s, true, JSON.stringify(data.data) === JSON.stringify(a.data.data) ? "owner_unchanged" : "owner_edited");
  }
  summarize(id, s);
  event(
    id,
    s.id,
    input.decision === "dismiss" ? "dismissed" : "reviewed",
    s.name,
    { intakeActionId: a.id, ...(input.decision === "dismiss" ? { reason: optionalReason(input.reason) || OWNER_DISMISSED } : {}) },
  );
  return readSource(id, { id: s.id });
});
/**
 * Review 30, item 7: a row the owner set aside (one by one or with its batch) is brought back to their review from the
 * source's history, as it was, and the trail says so. Only a row they set aside: one a check refused, or filed, is not.
 * As it was before it was set aside (review 32): an automatic filing the owner undid comes back undone, so that undo
 * still counts against filing that kind without asking; any other comes back with no decision.
 */
export const restoreDismissed = transaction((id, input = {}) => {
  company(id);
  const row = db().prepare("SELECT * FROM company_intake_actions WHERE company_id=? AND id=?").get(id, input.actionId);
  if (!row) throw new Error("Intake action not found.");
  const a = actionRow(row), s = read(id, a.source_id);
  if (a.status !== "dismissed" || a.decision !== "owner_dismissed") throw new Error("Only a row you set aside can be brought back.");
  if (input.revision !== a.revision) throw new Error("This record changed. Refresh before reviewing.");
  db().prepare("UPDATE company_intake_actions SET status='review',revision=revision+1,decision=CASE WHEN undone_at IS NULL THEN NULL ELSE 'undone' END,reason=NULL,decided_at=undone_at WHERE id=?").run(a.id);
  summarize(id, s);
  event(id, s.id, "restored", s.name, { intakeActionId: a.id, reason: OWNER_RESTORED });
  return readSource(id, { id: s.id });
});
export const saveMailbox = transaction((id, input) => {
  company(id);
  const conn = db()
    .prepare(
      "SELECT id,kind FROM connectors WHERE id=? AND company_id=? AND status='active'",
    )
    .get(input.connectorId, id);
  if (!conn || !["gmail", "outlook_mail"].includes(conn.kind))
    throw new Error("Connect an active Gmail or Outlook mailbox first.");
  const old = db()
      .prepare(
        "SELECT * FROM company_intake_mailboxes WHERE id=? AND company_id=?",
      )
      .get(conn.id, id),
    previous = old ? JSON.parse(old.data) : {};
  const data = {
    ...previous,
    revision: randomUUID(),
    connectorId: conn.id,
    kind: conn.kind,
    enabled: input.enabled === true,
    filter: String(input.filter || "").slice(0, 500),
    since: previous.since || Date.now(),
    cursor: previous.cursor || null,
  };
  if (data.filter !== previous.filter) {
    data.cursor = null;
    data.since = Date.now();
  }
  db()
    .prepare(
      "INSERT INTO company_intake_mailboxes VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at",
    )
    .run(conn.id, id, JSON.stringify(data), Date.now());
  event(id, null, data.enabled ? "enabled" : "paused", "Mailbox intake", {
    connectorId: conn.id,
  });
  return data;
});
export const mailboxCheckpoint = transaction((id, input) => {
  company(id);
  const r = db()
    .prepare(
      "SELECT * FROM company_intake_mailboxes WHERE id=? AND company_id=?",
    )
    .get(input.connectorId, id);
  if (!r) throw new Error("Mailbox not found.");
  const old = JSON.parse(r.data);
  if (!old.enabled || input.revision !== old.revision) return old;
  const data = {
    ...old,
    ...(input.error
      ? {
          error: String(input.error).slice(0, 500),
          retryAt: Date.now() + 120000,
        }
      : {
          cursor: input.cursor || null,
          since: input.since || old.since,
          lastSync: Date.now(),
          retryAt: null,
          error: null,
        }),
  };
  db()
    .prepare(
      "UPDATE company_intake_mailboxes SET data=?,updated_at=? WHERE id=? AND company_id=?",
    )
    .run(JSON.stringify(data), Date.now(), r.id, id);
  return data;
});
