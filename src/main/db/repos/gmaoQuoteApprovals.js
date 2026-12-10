import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as audit from "./audit.js";
import * as companyRegister from "./companyRegister.js";
import { denialReason } from "../../../shared/denialReason.js";

/**
 * A client agreeing to a quote on its own page. This is a write from a client, so it is off for
 * every link until the owner switches it on for that link, by name. What the client gives is a
 * statement: who, when, for which quote and which total. It changes nothing by itself. The quote
 * is accepted only when the owner accepts the agreement, and even then it is an accepted quote,
 * never a purchase order.
 */
export const MAX_APPROVALS_PER_HOUR = 10;
const db = () => get().db;
const isoDay = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().slice(0, 10) : null);
const trail = (companyId, action, note, extra = {}) => audit.append(companyId, { kind: "action", role: "Owner", action, status: "executed", note: String(note).slice(0, 500), ...extra });

export function setLinkApprovals(companyId, linkId, input = {}) {
  const row = owned("gmao_client_links", companyId, linkId), by = String(input.approvedBy || "").trim().slice(0, 120);
  if (input.enabled && (input.confirmed !== true || !by)) throw new Error("Name who lets this client approve quotes on its page, and confirm.");
  db().prepare("UPDATE gmao_client_links SET can_approve=? WHERE id=?").run(input.enabled ? 1 : 0, linkId);
  trail(companyId, "gmao.clientLink.approvals", `Accord sur devis par lien ${input.enabled ? `autorisé par ${by}` : "désactivé"} (${owned("gmao_clients", companyId, row.client_id).name}).`);
  return { canApprove: !!input.enabled };
}

const sent = (companyId, clientId, now) => db().prepare(`SELECT q.id, q.quote_number, q.subtotal_cents, q.vat_cents, q.total_cents, q.valid_until, q.sent_at, o.title, o.work_order_number, o.client_oi_number, s.name AS site
  FROM gmao_quotes q JOIN gmao_work_orders o ON o.id=q.work_order_id JOIN gmao_sites s ON s.id=o.site_id
  WHERE q.company_id=? AND s.client_id=? AND q.status='sent' AND (q.valid_until IS NULL OR q.valid_until>=?) ORDER BY q.sent_at DESC LIMIT 50`).all(companyId, clientId, now);

/**
 * The quotes this client was sent and has not answered: what a link allowed to approve shows.
 * Allow-listed: the number on the document, the dossier it is for, its totals and its validity.
 */
export function openQuotes(companyId, clientId, now = Date.now()) {
  const given = new Map(db().prepare("SELECT quote_id, signer, created_at FROM gmao_client_quote_approvals WHERE company_id=? AND client_id=? AND status='received'").all(companyId, clientId).map((a) => [a.quote_id, a]));
  const currency = db().prepare("SELECT currency FROM gmao_contracts WHERE company_id=? LIMIT 1").get(companyId)?.currency || "EUR";
  return sent(companyId, clientId, now).map((q) => ({
    currency,
    number: q.quote_number, title: q.title, reference: q.client_oi_number || q.work_order_number, site: q.site, subtotalCents: q.subtotal_cents, vatCents: q.vat_cents, totalCents: q.total_cents,
    sentOn: isoDay(q.sent_at), validUntil: isoDay(q.valid_until), approval: given.has(q.id) ? { name: given.get(q.id).signer, on: isoDay(given.get(q.id).created_at) } : null,
  }));
}

/** Stores a client's agreement. Returns null when refused, without saying why to the outside. */
export function submitApproval(link, input = {}, now = Date.now()) {
  if (!link?.canApprove) return null;
  // A form the client's own page would not have sent, or sent twice: said plainly, never taken for an attack.
  if (input.agree !== true) return { refused: "invalid" };
  const signer = String(input.name ?? "").normalize("NFKC").replace(/[\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (signer.length < 2) return { refused: "invalid" };
  const quote = sent(link.companyId, link.clientId, now).find((q) => q.quote_number === String(input.quote || ""));
  if (!quote) return { refused: "invalid" };
  if (db().prepare("SELECT 1 FROM gmao_client_quote_approvals WHERE quote_id=? AND status='received'").get(quote.id)) return { refused: "already" };
  if (db().prepare("SELECT count(*) n FROM gmao_client_quote_approvals WHERE link_id=? AND created_at>?").get(link.id, now - 3600000).n >= MAX_APPROVALS_PER_HOUR) return { refused: "later" };
  const id = randomUUID();
  db().prepare("INSERT INTO gmao_client_quote_approvals(id,company_id,client_id,link_id,quote_id,signer,total_cents,status,created_at) VALUES(?,?,?,?,?,?,?,'received',?)").run(id, link.companyId, link.clientId, link.id, quote.id, signer, quote.total_cents, now);
  trail(link.companyId, "gmao.quoteApproval.received", `Accord client reçu par lien pour le devis ${quote.quote_number} ; en attente de votre acceptation.`, { quoteId: quote.id });
  return { id };
}

/** Agreements waiting for the owner, oldest first, each with what the client had in front of them. */
export function waiting(companyId, { clientId = null } = {}) {
  return db().prepare(`SELECT a.*, q.quote_number, q.total_cents AS current_cents, q.status AS quote_status, o.id AS work_order_id, o.title, o.work_order_number, o.client_oi_number
    FROM gmao_client_quote_approvals a JOIN gmao_quotes q ON q.id=a.quote_id JOIN gmao_work_orders o ON o.id=q.work_order_id
    WHERE a.company_id=? AND a.status='received' AND (? IS NULL OR a.client_id=?) ORDER BY a.created_at LIMIT 200`).all(companyId, clientId, clientId)
    .map((a) => ({ id: a.id, clientId: a.client_id, quoteId: a.quote_id, workOrderId: a.work_order_id, quoteNumber: a.quote_number, label: `${a.quote_number} · ${a.client_oi_number || a.work_order_number} · ${a.title}`.slice(0, 200),
      signer: a.signer, givenAt: a.created_at, totalCents: a.total_cents, changed: a.current_cents !== a.total_cents || a.quote_status !== "sent", untrusted: true }));
}

/**
 * The owner accepts a client's agreement, or declines it. Accepting marks the quote accepted with
 * the agreement as its evidence; it does not record a purchase order. An agreement given for
 * another total, or for a quote that is no longer waiting, cannot be accepted.
 */
export function decide(companyId, input = {}, updateQuote, now = Date.now()) {
  const row = owned("gmao_client_quote_approvals", companyId, input.id), by = String(input.decidedBy || "").trim().slice(0, 120);
  if (row.status !== "received") throw new Error("This proposal was already decided.");
  if (!["accept", "decline"].includes(input.decision) || input.confirmed !== true || !by) throw new Error("Name who decides, and confirm.");
  // Not retaining what a client agreed to on its page is said with a reason (review 25): there is none without one.
  const reason = input.decision === "decline" ? denialReason(input.reason) : null;
  return db().transaction(() => {
    let quote = null;
    if (input.decision === "accept") {
      const current = db().prepare("SELECT status, total_cents, quote_number FROM gmao_quotes WHERE id=? AND company_id=?").get(row.quote_id, companyId);
      if (!current || current.status !== "sent" || current.total_cents !== row.total_cents) throw new Error("This quote changed since the client agreed to it. Send it again.");
      // A quote accepted on a value the company register holds back waits for the owner's choice (review 14 R3).
      companyRegister.check(companyId, { quote: db().prepare("SELECT * FROM gmao_quotes WHERE id=? AND company_id=?").get(row.quote_id, companyId), signer: row.signer });
      quote = updateQuote(companyId, row.quote_id, { status: "accepted", evidenceReference: `Accord donné sur la page client par ${row.signer} le ${isoDay(row.created_at)}, accepté par ${by}`.slice(0, 400), note: "Devis accepté sur accord du client donné par lien" });
    }
    db().prepare("UPDATE gmao_client_quote_approvals SET status=?, decided_at=?, decided_by=?, reason=? WHERE id=?").run(input.decision === "accept" ? "accepted" : "declined", now, by, reason, row.id);
    trail(companyId, "gmao.quoteApproval.decided", `Accord client ${input.decision === "accept" ? "accepté" : `non retenu : ${reason}`} par ${by}.`, { quoteId: row.quote_id });
    return { accepted: input.decision === "accept", quote };
  })();
}
