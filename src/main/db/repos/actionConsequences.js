/**
 * What a waiting action does beyond its own team's records, read now from the records it acts on. Two kinds of work
 * that look internal are not:
 *   - a sale linked to another team's request reports a proposal, an acceptance or a loss, with its amount, on that
 *     team's dossier (companySales.js put → recordLinkedOutcome);
 *   - work that moves a work order whose contract holds a standing approval for status messages sends the client
 *     that status at once (gmao.js transitionWorkOrder → delivery.js sendStatusMails), whatever the action is called.
 *   - an agent's save of a record that holds a value of a disputed fact of the company register (review 32): it does
 *     not settle the question, which stays with the record whatever the save renames or rewrites (companyRegister.js).
 *   - an agent's contract profile that bills as another SIREN (review 34): it moves the team out of the register it
 *     shares, closing the questions asked across it, or into another business's, whose records the team then reads.
 * The approval card says so, and "Allow for this task" never covers them: approvals.js refuses such a grant.
 */
import { get } from "../connection.js";
import { disputedFor, registrationChange } from "./companyRegister.js";
import { savedProfileId } from "./companyBilling.js";
import { normalizeStatusPolicy, statusUpdateEvent } from "../../../shared/statusUpdates.js";
import { CLIENT_MESSAGES } from "../../../shared/clientMessages.js";


const json = (text) => { try { return JSON.parse(text || "{}"); } catch { return {}; } };

/**
 * `{ writesTo: { teamId, name } }`, `{ emails: { client, channels, status } }`, either with `disputes`, `{ disputes }`
 * alone, or null when the action stays in its team and touches no disputed record.
 */
export function consequencesOf(companyId, action = {}) {
  const reach = reachOf(companyId, action), disputes = disputesOf(companyId, action), register = registerOf(companyId, action);
  const out = { ...(reach || {}), ...(disputes ? { disputes } : {}), ...(register ? { register } : {}) };
  return Object.keys(out).length ? out : null;
}

/**
 * What a contract profile saved with a new issuer registration does to the registers (companyRegister.js
 * registrationChange), or null. A save that leaves the issuer out keeps the profile's own.
 */
export function registerOf(companyId, action = {}) {
  if (action?.type !== "billing.saveContractProfile") return null;
  const input = action.input && typeof action.input === "object" ? action.input : {};
  if (!Object.hasOwn(input, "issuer")) return null;
  // The profile is the one the save writes (companyBilling.js savedProfileId): with no id in the input the save makes
  // a new profile beside the team's own, so the team bills as both SIRENs and leaves no register (review 37).
  try { return registrationChange(companyId, { profileId: savedProfileId(input), registration: input.issuer?.registration ?? null }); }
  catch (e) { if (e?.message === "Team not found.") return null; throw e; }
}

// The records an agent's save writes, as the company register cites them.
const REGISTER_RECORDS = {
  "purchasing.saveSupplier": { kinds: ["supplier", "supplier_agent"], id: (a) => a.recordId || a.input?.id },
  "billing.saveCustomer": { kinds: ["client", "client_agent"], id: (a) => a.input?.id || a.recordId },
  "billing.saveContractProfile": { kinds: ["billing_profile"], id: (a) => savedProfileId(a.input) },
};
/**
 * The disputed facts of this team's register a value of which the record this action saves holds, `[{ subject, fact }]`,
 * or null. A demonstration run reads no register.
 */
export function disputesOf(companyId, action = {}) {
  const spec = Object.hasOwn(REGISTER_RECORDS, action?.type) ? REGISTER_RECORDS[action.type] : null;
  const id = spec ? String(spec.id(action) || "") : "";
  if (!id) return null;
  let facts;
  try { facts = disputedFor(companyId); } catch (e) { if (e?.message === "Team not found.") return null; throw e; }
  const held = facts.filter((f) => f.values.some((v) => v.sources.some((s) => s.teamId === companyId && s.id === id && spec.kinds.includes(s.kind))));
  return held.length ? held.slice(0, 12).map((f) => ({ subject: f.subject, fact: f.fact })) : null;
}

/**
 * The purchasing records a waiting action names, by the name each is filed under: `[{ id, name }]`, or null. The card
 * then says "Froid Express", not the record's id (review 63, D3). Read from this team's records, never from the
 * action: a save that renames a supplier shows the supplier as it is on file. It is not a consequence: it changes
 * nothing about how the action may be allowed. Maintenance records are named from the snapshot the card already holds.
 */
export function onFileOf(companyId, action = {}) {
  if (!String(action?.type || "").startsWith("purchasing.")) return null;
  const ids = [...new Set([action.recordId, action.input?.id].filter((v) => typeof v === "string" || typeof v === "number").map(String).filter(Boolean))];
  if (!ids.length) return null;
  const { db } = get(), read = db.prepare("SELECT data FROM purchasing_records WHERE id = ? AND company_id = ?");
  const named = ids.map((id) => { const d = json(read.get(id, companyId)?.data); return { id, name: String(d.name || d.title || "").trim() }; }).filter((r) => r.name);
  return named.length ? named : null;
}

function reachOf(companyId, action) {
  const { db } = get();
  // The engine reads the sale from the input; a stage of proposal, acceptance or loss is what it reports.
  if (action?.type === "sales.saveRecord" && ["proposal", "accepted", "lost"].includes(action.input?.stage || "enquiry")) {
    const id = action.input?.id;
    const row = id ? db.prepare("SELECT data FROM company_sales_records WHERE company_id = ? AND id = ?").get(companyId, id) : null;
    const link = row ? json(row.data).teamRequest : null;
    const thread = link?.conversationId ? db.prepare("SELECT source_company_id, source_team_name FROM team_threads WHERE id = ?").get(link.conversationId) : null;
    if (thread) {
      const name = db.prepare("SELECT name FROM companies WHERE id = ?").get(thread.source_company_id)?.name || thread.source_team_name;
      return { writesTo: { teamId: thread.source_company_id, name } };
    }
  }
  const message = Object.hasOwn(CLIENT_MESSAGES, action?.type) ? CLIENT_MESSAGES[action.type](action) : null;
  const mail = message?.workOrderId && message.status ? standingMailOf(companyId, message.workOrderId, message.status) : null;
  return mail ? { emails: { ...mail, status: message.status } } : null;
}

/**
 * `{ client, channels }` when a notification of this type about this work order leaves at once under its contract's
 * standing approval for status messages (delivery.js sendStatusMails), or null when it waits in the outbox for a
 * person. Read before the channel is checked: a contract that covers the moment is said to send it.
 */
export function standingMailOf(companyId, workOrderId, notificationType) {
  const event = statusUpdateEvent(notificationType);
  if (!workOrderId || !event) return null;
  const row = get().db.prepare(`SELECT c.name AS client, sc.settings FROM gmao_work_orders w JOIN gmao_sites s ON s.id = w.site_id
    JOIN gmao_clients c ON c.id = s.client_id JOIN gmao_service_contracts sc ON sc.id = s.service_contract_id
    WHERE w.id = ? AND w.company_id = ?`).get(String(workOrderId), companyId);
  const policy = row ? normalizeStatusPolicy(json(row.settings).statusMail) : null;
  return policy?.auto && policy.approvedAt && policy.events.includes(event) ? { client: row.client, channels: policy.channels } : null;
}
