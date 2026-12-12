import { pendingNotifications } from "./notificationPresentation.js";
import { approvalSummary } from "./approvalPresentation.js";
import { approvalCard } from "./approvalCard.js";
import { needsMessageReview } from "./workspaceNavigation.js";
import { statusLabel } from "./gmaoPresentation.js";
import { statedSent } from "./sendFailure.js";
import { companyScreenRows } from "../../i18n/screen-company.js";
import { operationText } from "../../i18n/operations.js";
import { visibleText } from "../../shared/visibleText.js";

const SCREEN_LOCALES = ["en", "zh", "ko", "ja", "es", "fr", "ru"];
/** A message the owner said left reads as their statement, as on the outbox, never as the provider's acceptance. */
const statedBy = (name, locale) => {
  const row = companyScreenRows.sendStatedSent, at = SCREEN_LOCALES.indexOf(String(locale).slice(0, 2));
  return String(row[at < 0 ? 0 : at] || row[0]).replace("{name}", name);
};

export function inboxItems(state = {}, locale = "en", includeHistory = false) {
  const ui = (source) => operationText(source, locale),
    gmao = state.gmao || {};
  const items = (state.approvals || []).map((record) => {
    const summary = approvalSummary(
      record.action,
      gmao,
      locale,
      state.companies,
    );
    return {
      kind: "approval",
      record,
      title: summary.title,
      subtitle:
        record.action?.subject ||
        record.action?.description ||
        record.requestedBy ||
        "",
      fields: summary.fields,
      card: approvalCard(record.action, { locale, teams: state.companies, gmao, inTask: !!record.issueId, consequences: record.consequences, onFile: record.onFile }),
      status: ui("Approval required"),
      pending: true,
    };
  });
  for (const record of gmao.documentIntake || [])
    if (record.status === "to_review") {
      items.push({
        kind: "document",
        record,
        title: record.originalName || ui("Document"),
        subtitle:
          record.error || ui("Check extracted fields and link the document."),
        status: ui("To review"),
        pending: true,
      });
    }
  for (const record of gmao.outbox || [])
    if (includeHistory || needsMessageReview(record)) {
      items.push({
        kind: "message",
        record,
        title:
          record.subject || ui(record.channel === "sms" ? "SMS" : "Message"),
        subtitle: record.recipient || "",
        status: statedSent(record) ? statedBy(record.receipt.statedBy, locale) : ui(statusLabel(record.status)),
        pending: needsMessageReview(record),
      });
    }
  // The same thing to tell the same client is one line, however many times it was queued.
  for (const record of pendingNotifications(gmao.notifications))
    {
      items.push({
        kind: "notification",
        record,
        title: record.subject || ui("Notification"),
        subtitle: record.recipient || "",
        status: ui("To prepare"),
        pending: true,
      });
    }
  return items
    .map((item) => ({
      ...item,
      id: item.record.id,
      key: `${item.kind}:${item.record.id}`,
      title: visibleText(item.title),
      subtitle: visibleText(item.subtitle),
      timestamp: item.record.requestedAt || item.record.createdAt || 0,
    }))
    .sort(
      (a, b) =>
        Number(b.pending) - Number(a.pending) ||
        a.timestamp - b.timestamp ||
        a.key.localeCompare(b.key),
    );
}
