/**
 * A task as its owner reads it.
 *
 * A task filed from an imported document stores what it is about (shared/taskOrigin.js) beside a
 * description written for the agent. The card shows the first, in the owner's language: which
 * invoice or job, whose, and the line of which file said so. The agent's instructions, the
 * internal identifiers and the warnings addressed to a model never reach the card.
 */
import { operationText } from "../../i18n/operations.js";
import { legacyOutcome } from "../../shared/taskOrigin.js";

const FOLLOWUP = {
  work_order: "Intervention importée : vérifier la demande, son planning et ses contraintes, puis préparer l’étape suivante.",
  invoice: "Facture importée : vérifier ses totaux et ses justificatifs, puis préparer l’étape suivante.",
  grant: "Dossier d’aide importé : réunir les pièces et préparer la demande.",
  sales: "Demande commerciale importée : la qualifier et préparer la réponse.",
};

function about(o, ui) {
  if (o.kind === "invoice")
    return o.client
      ? ui("Facture {invoice} du client {client}, consignée dans le registre sans intervention associée. À rapprocher de la facturation de l’équipe, sans la réémettre.", { invoice: o.invoice, client: o.client })
      : ui("Facture {invoice}, consignée dans le registre sans intervention associée. À rapprocher de la facturation de l’équipe, sans la réémettre.", { invoice: o.invoice });
  if (o.kind === "billing")
    return ui("Intervention {reference} : le registre l’indique à facturer, sans numéro de facture. Devis, bon de commande et service fait sont à vérifier avant toute émission.", { reference: o.reference });
  if (o.kind === "followup") return FOLLOWUP[o.recordType] ? ui(FOLLOWUP[o.recordType]) : "";
  // A free request is shown in the words of the document it came from.
  return o.text || "";
}
function from(o, ui) {
  if (!o.file) return "";
  const where = o.sheet && o.row
    ? ui("Origine : {file}, feuille « {sheet} », ligne {row}.", { file: o.file, sheet: o.sheet, row: o.row })
    : ui("Origine : {file}.", { file: o.file });
  return o.fileDeleted ? `${where} ${ui("Ce fichier a été supprimé des imports ; les valeurs de sa ligne restent avec la tâche.")}` : where;
}

/** The text under a task's title, for a person. */
export function taskDescription(issue, locale = "en") {
  const ui = (source, params) => operationText(source, locale, params);
  const o = issue?.origin;
  if (o && typeof o === "object") return [about(o, ui), from(o, ui)].filter(Boolean).join("\n");
  const legacy = legacyOutcome(issue?.description);
  return legacy === null ? String(issue?.description || "") : legacy;
}
