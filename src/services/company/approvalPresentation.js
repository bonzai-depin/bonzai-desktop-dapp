import { actionDisplayName } from "./actionLabels.js";
import { amountValue, argumentValue } from "./approvalArguments.js";
import { approvalRecordTarget, approvalRecordTitle } from "./approvalRecord.js";
import { operationText } from "../../i18n/operations.js";
import { factsOf, jsonOf } from "../../shared/actionFacts.js";
import { readable, sentAmount, unitsText } from "../../shared/sentAmounts.js";
const titles = {
  "team.requestWork": "Transmettre une demande à une équipe",
  "team.reply": "Répondre à une équipe",
  "team.updateProcurement": "Confirmer une opération achats",
  "team.requestInvoice": "Transmettre un dossier à la facturation",
  "team.requestQuote": "Transmettre un dossier pour devis",
  "team.acceptDossier": "Prendre en charge un dossier transmis",
  "team.reportOutcome": "Retourner un résultat à l’équipe d’origine",
  "gmao.recordServiceAcceptance": "Enregistrer le service fait client",
  "gmao.validateProcessStep": "Valider une étape du dossier",
  "gmao.updateProcurement": "Confirmer une opération achats",
  "gmao.recordAttachment": "Enregistrer le compte-rendu terrain",
  "gmao.transitionWorkOrder": "Confirmer l’avancement terrain",
  "gmao.updateQuote": "Enregistrer la décision client",
  "gmao.saveInvoice": "Préparer la facture",
  "gmao.notifyClient": "Préparer un message client",
  "email.send": "Envoyer un email",
  "twilio.sendSMS": "Envoyer un SMS",
  "field.completeJob": "Confirmer la réalisation terrain",
  runWorkflow: "Exécuter le workflow de l’agent",
  produce: "Créer un livrable",
  // Every action an agent can be stopped on reads in the owner's language: the veto classes, the
  // actions that always wait, and the types they are classified from. A creation names what it makes.
  "invoice.create": "Préparer une facture",
  "invoice.send": "Envoyer une facture",
  "gmao.export": "Exporter un registre",
  "produce.text": "Rédiger un texte",
  "produce.image": "Créer une image",
  "produce.audio": "Créer un fichier audio",
  "produce.video": "Créer une vidéo",
  "produce.3d": "Créer un modèle 3D",
  "produce.music": "Composer une musique",
  "produce.vision": "Analyser une image",
  "produce.fineTune": "Entraîner un modèle",
  "produce.skill": "Rédiger une compétence",
  publishContent: "Publier un contenu",
  broadcastChannel: "Diffuser sur un canal",
  scheduleBroadcast: "Programmer une diffusion",
  replyToInbox: "Répondre à un message reçu",
  "business.development": "Prospecter de nouveaux clients",
  "payment.collect": "Encaisser un paiement",
  "payment.reconcile": "Rapprocher un paiement",
  "accounting.sync": "Synchroniser la comptabilité",
  "accounting.closeBooks": "Clôturer les comptes",
  "process.map": "Décrire un processus",
  "process.improve": "Améliorer un processus",
  "gmao.createWorkOrder": "Créer une intervention",
  "gmao.updateStatus": "Mettre à jour l’avancement d’une intervention",
  "gmao.completeWorkOrder": "Clôturer une intervention",
  "gmao.createQuote": "Créer un devis",
  "gmao.procurement": "Mettre à jour un achat",
  "gmao.compliance": "Mettre à jour une conformité",
  "gmao.automation": "Lancer une automatisation",
  "gmao.runAutomation": "Lancer une automatisation",
  "gmao.recommendSchedule": "Proposer un planning",
  "gmao.reconcileBilling": "Rapprocher la facturation",
  // A spending class names its limit in the team's currency: "Payer moins de 50 €".
  "spend.under.10": "Payer moins de {limit}",
  "spend.under.50": "Payer moins de {limit}",
  "spend.under.250": "Payer moins de {limit}",
  "spend.over.250": "Payer {limit} ou plus",
  hire: "Recruter un agent",
  fire: "Retirer un agent de l’équipe",
  paySupplier: "Payer un fournisseur",
  transfer: "Effectuer un virement",
  executeBuyback: "Exécuter un rachat de jetons",
  sendCustomerOffer: "Envoyer une offre au client",
  retireOutput: "Retirer un livrable",
  "smartAgent.runWorker": "Confier un travail à un agent externe",
  "smartAgent.acceptJob": "Accepter une mission",
  "smartAgent.submitResult": "Remettre un résultat",
  "smartAgent.withdrawEarnings": "Retirer les gains",
  "gmao.registerCompliance": "Enregistrer une conformité",
  "gmao.exportWeeklyRegister": "Exporter le registre de la semaine",
  proposeHire: "Proposer un recrutement",
  proposeFire: "Proposer de retirer un agent",
  proposeCharterAmendment: "Proposer une modification de la mission",
};
export function approvalSummary(
  action = {},
  gmao = {},
  locale = "en",
  teams = [],
) {
  const fields = [];
  // Each line notes the argument it was read from, with that argument's own value (`read`): the approval card then
  // leaves out only that same argument, never another that happens to read the same.
  const read = [];
  const add = (label, value, from, raw = from ? action[from] : undefined) => {
    if (value != null && value !== "") {
      fields.push({
        label: operationText(label, locale),
        value:
          typeof value === "object" ? jsonOf(value) : String(value),
      });
      if (from) read.push([from, raw]);
    }
  };
  // The first of these arguments the action carries, the one a line shows.
  const first = (...keys) => keys.find((key) => action[key] != null && action[key] !== "") || keys[0];
  const linkedRecord = approvalRecordTarget(action);
  if (linkedRecord) {
    add("Référence", linkedRecord.id, "recordId");
    add("Version", linkedRecord.revision, "revision", linkedRecord.revision);
  }
  const workOrder = (gmao?.workOrders || []).find(
    (w) => w.id === (action.workOrderId || action.jobId),
  );
  // A market job is a job; elsewhere jobId names a work order (the field engine reads either).
  const marketJob = /^smartAgent\./.test(action.type || "");
  if (marketJob) add("Job", action.jobId, "jobId");
  add(
    "Intervention",
    workOrder
      ? `${workOrder.clientOiNumber || workOrder.workOrderNumber} · ${workOrder.title}`
      : action.workOrderId || (marketJob ? null : action.jobId),
    action.workOrderId || marketJob ? "workOrderId" : "jobId",
  );
  if (action.targetTeamId)
    add(
      "Destinataire",
      teams.find((t) => t.id === action.targetTeamId)?.name ||
        action.targetTeamId,
      "targetTeamId",
    );
  if (action.targetRole) add("Intervenant", operationText(String(action.targetRole).replace(/([a-z])([A-Z])/g, "$1 $2"), locale), "targetRole");
  add("Référence", action.conversationId, "conversationId");
  add("Destinataire", action.recipient || action.to, first("recipient", "to"));
  add("Objet", action.subject || action.title, first("subject", "title"));
  add("Message", action.message || action.body, first("message", "body"));
  add("Fournisseur", action.supplierName, "supplierName");
  if (Array.isArray(action.items)) {
    add(
      "Articles",
      action.items
        .map((item) =>
          operationText(
            "{item} · {quantity} requested · {received} received",
            locale,
            {
              item: item.label || operationText("Article", locale),
              quantity: item.quantity ?? "?",
              received: item.received ?? 0,
            },
          ),
        )
        .join("\n"),
      "items",
    );
  }
  // An amount is shown with the currency it counts in (amountCurrency): a currency code formatted in the owner's
  // language, a token's symbol after its exact figure, and a plain figure when no currency is known.
  // An amount that is not plain digits is shown as written, marked unreadable (approvalArguments.amountValue).
  // An action whose executor sends an amount shows only the figure its reader reads, the one its request carries
  // (shared/sentAmounts.js, review 28), formatted in the very currency the reader read with it and sent in the body,
  // never the team's or another (review 30). A figure the reader cannot send (no currency, two currencies, a figure
  // it cannot read) is shown exactly as written, never formatted or rounded. Any other amount it carries is shown
  // under its own label by the card, and one that says another figure keeps it from being allowed. A balance whose
  // decimals cannot be known is shown in base units, as written.
  const sent = sentAmount(action.type, action);
  const topKey = sent?.read?.[0] && !sent.read[0].includes(".") ? sent.read[0] : null;
  const amountKey = sent ? topKey || "amount" : first("amountCents", "amount");
  const plain = (value) => (value != null && typeof value === "object" ? jsonOf(value) : String(value));
  const shownAmount = !sent
    ? (action[amountKey] != null && action[amountKey] !== "" ? amountValue(amountKey, action[amountKey], { locale, currency: amountCurrency(action, teams) }) : null)
    : readable(sent) ? amountValue("amount", unitsText(sent), { locale, currency: sent.decimals == null ? "" : sent.currency })
      // A document that only lacks its tax amount is not an unreadable figure: the card says what is needed instead.
      : sent.none || sent.held || sent.taxNeeded ? null
        : sent.unreadable && !sent.zero ? operationText("{value} · unreadable amount", locale, { value: plain(sent.value) }) : plain(sent.value);
  add("Montant", shownAmount, amountKey, sent ? (topKey ? action[topKey] : undefined) : action[amountKey]);
  // A currency the gate took from the team's ledger, because the action named none, says so (review 30).
  if (action.currencyFrom === "ledger" && action.currency) add("Devise", operationText("{currency}, la devise du grand livre de l’équipe", locale, { currency: action.currency }), "currency");
  add(
    "Référence",
    action.reference || action.orderReference || action.purchaseOrder,
    first("reference", "orderReference", "purchaseOrder"),
  );
  add("Preuve", action.evidenceReference || action.documentId, first("evidenceReference", "documentId"));
  add("Bon de réception", action.receiptReference, "receiptReference");
  add("Étape", operationText(({purchase_order_signed:"Valider le BC signé", purchase_order_returned:"Valider le retour du BC", service_acceptance_requested:"Demander le service fait", billing_requested:"Transmettre à la facturation", close:"Clôturer après accord client"})[action.step] || action.step || "", locale), "step");
  add("Reçu d’envoi", action.outboxId, "outboxId");
  add("État demandé", argumentValue("status", action.status, { locale }), "status");
  add("Signataire", action.customerSignatory || action.signer, first("customerSignatory", "signer"));
  add("Workflow", action.workflowId, "workflowId");
  add("Description", action.description || action.notes, first("description", "notes"));
  const limit = /^spend\.(?:under|over)\.(\d+)$/.exec(action.type || "")?.[1];
  return {
    title: approvalRecordTitle(action, locale) || operationText(
      (action.type === "produce" && Object.hasOwn(titles, `produce.${action.pipeline}`) && titles[`produce.${action.pipeline}`]) || (Object.hasOwn(titles, action.type) && titles[action.type]) || actionDisplayName(action, locale),
      locale,
      limit ? { limit: new Intl.NumberFormat(locale, { style: "currency", currency: teamCurrency(action, teams), maximumFractionDigits: 0 }).format(Number(limit)) } : {},
    ),
    fields,
    read,
  };
}

/** The currency a team counts in: the action's own, else its team's charter, else the euro. */
function teamCurrency(action, teams = []) {
  return action.currency || ledgerCurrency(action, teams) || "EUR";
}

/** The currency of the team's ledger, as its charter states it, or "" when the team is not known here. */
export function ledgerCurrency(action = {}, teams = []) {
  const team = (teams || []).find((t) => t && t.id && t.id === (action.companyId || action.teamId));
  return team?.charter?.rules?.currency || team?.rules?.currency || "";
}

/**
 * The currency an action's amount counts in. Its own when it names one. A ledger outflow (shared/actionFacts.js)
 * counts in its team's; another money row (an ad budget, a card charge, an agent's token) only in the one it names,
 * so none is ever made up for it. Anything else keeps the team's, else the euro, as before.
 */
export function amountCurrency(action = {}, teams = []) {
  if (action.currency) return String(action.currency);
  const row = factsOf(action.type);
  if (row.money) return row.ledger ? ledgerCurrency(action, teams) : "";
  return teamCurrency(action, teams);
}


/**
 * What an agent's waiting action asks the owner, as a sentence in the app's language: who asks, and
 * what it would do once approved. `role` is the role's display name, or empty when none is known.
 */
export function approvalSentence(action, role, locale = "en") {
  const what = approvalSummary(action && typeof action === "object" ? action : {}, {}, locale).title;
  return role
    ? operationText("{role} demande votre accord : {action}", locale, { role, action: what })
    : operationText("L’équipe demande votre accord : {action}", locale, { action: what });
}
