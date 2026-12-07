import { operationText } from "../../i18n/operations.js";
// Read-only navigation targets for approvals whose payload lives in a saved record.
// Preserve the approved ID and revision; never choose the first record in a list.
export function approvalRecordTarget(action = {}) {
  const kind = {
    "billing.chorusAction": "invoice",
    "records.sendMessage": "recordMessage",
    "purchasing.sendRfq": "rfq",
    "purchasing.approveRequest": "purchaseRequest",
    "purchasing.issueOrder": "purchaseRequest",
  }[action.type];
  if (!kind || typeof action.recordId !== "string" || !action.recordId.trim())
    return null;
  return {
    kind,
    id: action.recordId,
    revision: action.input?.revision ?? null,
  };
}
export function approvalRecordLabel(target, locale = "en") {
  const fr = String(locale).startsWith("fr");
  if (target?.kind === "recordMessage") return fr ? "Voir le message" : "View message";
  if (target?.kind === "purchaseRequest")
    return fr ? "Voir la demande d’achat" : "View purchase request";
  return target?.kind === "invoice"
    ? fr
      ? "Voir la facture"
      : "View invoice"
    : fr
      ? "Voir la demande fournisseur"
      : "View supplier request";
}
export function approvalRecordTitle(action, locale = "en") {
  // Each title is catalog copy, so it reads in every language of the app, not only English and French.
  const t = (source) => operationText(source, locale);
  if (action?.type === "records.sendMessage") return t("Envoyer le message validé");
  if (action?.type === "purchasing.approveRequest")
    return action.input?.decision === "rejected" ? t("Refuser la demande d’achat") : t("Valider la demande d’achat");
  if (action?.type === "purchasing.issueOrder") return t("Créer le bon de commande");
  if (action?.type === "purchasing.sendRfq") return t("Envoyer la demande fournisseur");
  if (action?.type === "billing.chorusAction")
    return t({ upload: "Transmettre le PDF à Chorus", submit: "Déposer la facture dans Chorus", status: "Consulter le statut Chorus" }[action.input?.operation] || "Action Chorus à valider");
  return null;
}
