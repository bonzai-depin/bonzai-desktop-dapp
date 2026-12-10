/**
 * What a waiting action does beyond its own team's records, read now from the records it acts on. Two kinds of work
 * that look internal are not:
 *   - a sale linked to another team's request reports a proposal, an acceptance or a loss, with its amount, on that
 *     team's dossier (companySales.js put → recordLinkedOutcome);
 *   - work that moves a work order whose contract holds a standing approval for status messages sends the client
 *     that status at once (gmao.js transitionWorkOrder → delivery.js sendStatusMails), whatever the action is called.
 * The approval card says so, and "Allow for this task" never covers them: approvals.js refuses such a grant.
 */
import { get } from "../connection.js";
import { normalizeStatusPolicy, statusUpdateEvent } from "../../../shared/statusUpdates.js";
import { CLIENT_MESSAGES } from "../../../shared/clientMessages.js";


const json = (text) => { try { return JSON.parse(text || "{}"); } catch { return {}; } };

/** `{ writesTo: { teamId, name } }`, `{ emails: { client, channels, status } }`, or null when the action stays in its team. */
export function consequencesOf(companyId, action = {}) {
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
  if (message?.workOrderId && message.status) {
    const row = db.prepare(`SELECT c.name AS client, sc.settings FROM gmao_work_orders w JOIN gmao_sites s ON s.id = w.site_id
      JOIN gmao_clients c ON c.id = s.client_id JOIN gmao_service_contracts sc ON sc.id = s.service_contract_id
      WHERE w.id = ? AND w.company_id = ?`).get(String(message.workOrderId), companyId);
    const policy = row ? normalizeStatusPolicy(json(row.settings).statusMail) : null;
    const event = statusUpdateEvent(message.status);
    if (policy?.auto && policy.approvedAt && event && policy.events.includes(event)) return { emails: { client: row.client, channels: policy.channels, status: message.status } };
  }
  return null;
}
