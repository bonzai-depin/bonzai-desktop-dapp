import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as audit from "./audit.js";
import * as companyRegister from "./companyRegister.js";
import * as blobs from "../blobs.js";
import { clientView } from "./gmaoClientPortal.js";
import { reportPeriod, clientReport, clientReportHtml, clientLocale } from "../../../shared/clientPortal.js";
import { denialReason } from "../../../shared/denialReason.js";

/**
 * A monthly report per client, made on this device from the client's allow-listed view by fixed
 * rules. It is a proposal until the owner approves it; approving freezes the page as a document
 * and lists it on that client's own page, behind its revocable link. A client the owner let go
 * gets the next months without asking, and only after one report was approved for that client by
 * hand. Nothing is e-mailed from here, and withdrawing a report takes it off the page at once.
 */
export const REPORT_KIND = "report";
const db = () => get().db;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
const who = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };
const keyOf = (clientId, period) => `report:${clientId}:${period.key}`;
const rowOf = (companyId, id) => {
  const r = db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND id=? AND kind=?").get(companyId, id, REPORT_KIND);
  if (!r) throw new Error("Proposed action not found.");
  return r;
};
const standingRow = (companyId, clientId) => db().prepare("SELECT * FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id=?").get(companyId, REPORT_KIND, clientId) || null;
const shape = (r) => {
  const p = parse(r.payload, {}), result = parse(r.result, null);
  return { id: r.id, clientId: r.client_id, client: p.client, period: p.period, counts: p.counts, status: r.status, decision: r.decision, decidedBy: r.decided_by, decidedAt: r.decided_at, published: r.status === "done", imported: p.imported === true, locale: result?.locale || null, standing: !!standingRow(r.company_id, r.client_id) };
};

/** What a published report says, as its reader reads it: its text without markup. */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " " };
const wordsOf = (html) => String(html).replace(/<[^>]+>/g, " ").replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, e) => ENTITIES[e]).replace(/\s+/g, " ");
function freeze(companyId, row, by, decision, locale, now) {
  const p = parse(row.payload, {}), lang = clientLocale(locale), view = clientView(companyId, row.client_id, now);
  // The published list is not part of a report: the document is the period's work and nothing else.
  const html = clientReportHtml({ ...view, reports: [] }, p.period, lang), report = clientReport(view, p.period);
  // A report whose words state a value the company register holds back is not published (review 14 R3).
  companyRegister.check(companyId, { report: wordsOf(html) });
  const blob = blobs.write(Buffer.from(html, "utf8"), "html", { mimeType: "text/html", source: "gmao-client-report", sourceId: companyId, originalName: `rapport-${p.period.key}.html` });
  const result = { blobId: blob.id, ext: "html", locale: lang, counts: report.counts, generatedOn: view.generatedOn };
  db().prepare("UPDATE gmao_actions SET status='done', decision=?, decided_by=?, decided_at=?, result=?, payload=?, updated_at=? WHERE id=?")
    .run(decision, by, now, JSON.stringify(result), JSON.stringify({ ...p, counts: report.counts }), now, row.id);
  audit.append(companyId, { kind: "gmao", action: "gmao.clientReport", status: decision, note: `${p.client} ${p.period.key}`, actionId: row.id, approvedBy: by });
  return result;
}

/**
 * Keeps the proposals in step with the calendar: one report per client for the month just ended,
 * when that month has something to say. A client under a standing approval has it published at
 * once. Deterministic; safe to run as often as the brief is opened.
 */
export function propose(companyId, { now = Date.now() } = {}) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
  const period = reportPeriod(now);
  for (const client of db().prepare("SELECT c.id, c.name FROM gmao_clients c WHERE c.company_id=? AND EXISTS (SELECT 1 FROM gmao_sites s WHERE s.client_id=c.id AND s.company_id=c.company_id) ORDER BY c.name").all(companyId)) {
    const key = keyOf(client.id, period);
    let row = db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND request_key=?").get(companyId, key);
    if (row && row.status !== "proposed") continue;
    const counts = clientReport(clientView(companyId, client.id, now), period).counts;
    // A month with nothing requested, finished or open has no report.
    if (!counts.requested && !counts.finished && !counts.open) { if (row) db().prepare("DELETE FROM gmao_actions WHERE id=?").run(row.id); continue; }
    const payload = JSON.stringify({ client: client.name, period, counts });
    if (row) db().prepare("UPDATE gmao_actions SET payload=?, updated_at=? WHERE id=?").run(payload, now, row.id);
    else {
      const id = randomUUID();
      db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,client_id,payload,grounded,status,created_at,updated_at) VALUES(?,?,?,?,?,?,1,'proposed',?,?)").run(id, companyId, REPORT_KIND, key, client.id, payload, now, now);
      row = db().prepare("SELECT * FROM gmao_actions WHERE id=?").get(id);
    }
    const standing = standingRow(companyId, client.id);
    // Only reports prepared after the owner's permission go without asking.
    // One whose words state a value the company register holds back waits for the owner.
    if (standing && row.created_at >= standing.enabled_at) {
      const lang = lastLocale(companyId, client.id);
      const words = wordsOf(clientReportHtml({ ...clientView(companyId, client.id, now), reports: [] }, period, clientLocale(lang)));
      if (!companyRegister.hold(companyId, { report: words })) freeze(companyId, row, standing.enabled_by, "auto", lang, now);
    }
  }
  return list(companyId);
}
const lastLocale = (companyId, clientId) => parse(db().prepare("SELECT result FROM gmao_actions WHERE company_id=? AND kind=? AND client_id=? AND status='done' ORDER BY decided_at DESC LIMIT 1").get(companyId, REPORT_KIND, clientId)?.result, {})?.locale || "fr";

/** Reports waiting for a decision and those published, newest period first. */
export function list(companyId, { clientId = null } = {}) {
  return db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND kind=? AND status IN ('proposed','done') AND (? IS NULL OR client_id=?) ORDER BY request_key DESC LIMIT 200").all(companyId, REPORT_KIND, clientId, clientId).map(shape);
}

/** The report as it would be published now (a proposal) or as it was frozen (a published one). */
export function preview(companyId, { id, locale = "fr" } = {}) {
  const row = rowOf(companyId, id), p = parse(row.payload, {}), result = parse(row.result, null);
  if (row.status === "done" && result?.blobId) return { html: blobs.read(result.blobId, result.ext).toString("utf8"), frozen: true };
  return { html: clientReportHtml({ ...clientView(companyId, row.client_id), reports: [] }, p.period, clientLocale(locale)), frozen: false };
}

/** The owner publishes a report on its client's page, or declines it. */
export function decide(companyId, { id, decision, confirmed, decidedBy, reason, locale = "fr", now = Date.now() } = {}) {
  const row = rowOf(companyId, id);
  if (row.status !== "proposed") throw new Error("This proposal was already decided.");
  if (!["approve", "dismiss"].includes(decision)) throw new Error("Unknown maintenance action.");
  const by = who(decidedBy);
  // Declining keeps the owner's reason with the decision and in the trail; there is none without one.
  if (decision === "dismiss") {
    const why = denialReason(reason);
    db().prepare("UPDATE gmao_actions SET status='dismissed', decision='owner_dismissed', decided_by=?, decided_at=?, result=?, updated_at=? WHERE id=?").run(by, now, JSON.stringify({ reason: why }), now, row.id);
    audit.append(companyId, { kind: "gmao", action: "gmao.clientReport", status: "dismissed", note: parse(row.payload, {}).period?.key, actionId: row.id, approvedBy: by, reason: why });
    return { published: false };
  }
  if (confirmed !== true) throw new Error("Confirmation is required.");
  return db().transaction(() => ({ published: true, ...freeze(companyId, row, by, "owner_approved", locale, now) }))();
}

/** Takes a published report off the client's page. Withdrawing also ends that client's standing approval. */
export function withdraw(companyId, { id, decidedBy, now = Date.now() } = {}) {
  const row = rowOf(companyId, id), by = who(decidedBy);
  if (row.status !== "done") throw new Error("This report is not published.");
  return db().transaction(() => {
    db().prepare("UPDATE gmao_actions SET status='dismissed', decision='owner_withdrawn', decided_by=?, decided_at=?, updated_at=? WHERE id=?").run(by, now, now, row.id);
    const ended = db().prepare("DELETE FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id=?").run(companyId, REPORT_KIND, row.client_id).changes > 0;
    audit.append(companyId, { kind: "gmao", action: "gmao.clientReport", status: "withdrawn", note: parse(row.payload, {}).period?.key, actionId: row.id, approvedBy: by, standingEnded: ended });
    return { withdrawn: true, standingEnded: ended };
  })();
}

/** Lets one client's monthly report be published without asking, or asks again. */
export function setStanding(companyId, { clientId, enabled, confirmed, enabledBy, declined = false, reason, now = Date.now() } = {}) {
  const client = owned("gmao_clients", companyId, clientId);
  // Declined on its approval card (review 28): nothing changes, and the owner's reason is kept in the trail.
  if (!enabled && declined) {
    const why = denialReason(reason), by = who(enabledBy);
    audit.append(companyId, { kind: "gmao", action: "gmao.clientReport.standing", status: "declined", note: client.name, approvedBy: by, reason: why });
    return { standing: !!standingRow(companyId, client.id), declined: true };
  }
  // Stopped from the client's report (review 30): under the name of whoever stopped it, like its grant.
  if (!enabled) {
    const by = who(enabledBy);
    db().prepare("DELETE FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id=?").run(companyId, REPORT_KIND, client.id);
    audit.append(companyId, { kind: "gmao", action: "gmao.clientReport.standing", status: "disabled", note: client.name, approvedBy: by });
    return { standing: false };
  }
  const by = who(enabledBy);
  if (confirmed !== true) throw new Error("Confirmation is required.");
  // The owner has to have seen and approved one report for this client before letting the next ones go.
  if (!db().prepare("SELECT 1 FROM gmao_actions WHERE company_id=? AND kind=? AND client_id=? AND status='done' AND decision='owner_approved' AND json_extract(payload,'$.imported') IS NULL").get(companyId, REPORT_KIND, client.id))
    throw new Error("Approve one report for this client before letting the next ones go.");
  db().prepare("INSERT INTO gmao_action_autonomy(company_id,kind,client_id,enabled_at,enabled_by) VALUES(?,?,?,?,?) ON CONFLICT(company_id,kind,client_id) DO UPDATE SET enabled_at=excluded.enabled_at, enabled_by=excluded.enabled_by").run(companyId, REPORT_KIND, client.id, now, by);
  audit.append(companyId, { kind: "gmao", action: "gmao.clientReport.standing", status: "enabled", note: client.name, approvedBy: by });
  return { standing: true };
}

/** The frozen page of one published report of this client, or null: what a link may serve. */
export function publishedPage(companyId, clientId, key) {
  if (!/^\d{4}-\d{2}$/.test(String(key || ""))) return null;
  const row = db().prepare("SELECT result FROM gmao_actions WHERE company_id=? AND kind=? AND client_id=? AND request_key=? AND status='done'").get(companyId, REPORT_KIND, clientId, `report:${clientId}:${key}`), result = parse(row?.result, null);
  if (!result?.blobId || !blobs.exists(result.blobId, result.ext)) return null;
  return blobs.read(result.blobId, result.ext);
}
