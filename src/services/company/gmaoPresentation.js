import { noonOf, slotZone, typedInstant } from "../../shared/proposalDay.js";

export const statusLabels = {
  reported: "À réceptionner",
  triaged: "À planifier",
  assigned: "Planifiée",
  acknowledged: "Confirmée",
  en_route: "En route",
  on_site: "Sur site",
  waiting_parts: "Pièces attendues",
  restored: "Terminée par le technicien",
  completed: "Clôturée",
  cancelled: "Annulée",
  draft: "Brouillon",
  ready: "À préparer",
  submitting: "Envoi en cours",
  submitted: "Accepté pour envoi",
  delivered: "Livré",
  failed: "Échec",
  unknown: "À vérifier",
  sent: "Transmis au fournisseur",
  requested: "Demande reçue",
  proforma_received: "Proforma reçue",
  ordered: "Commandée",
  partially_received: "Réception partielle",
  received: "Réceptionnée",
  accepted: "Accepté",
  rejected: "Refusé",
  purchase_order_received: "BC client reçu",
  to_review: "À relire",
};
export const statusLabel = (status) =>
  statusLabels[status] || status || "À renseigner";
export function statusTone(wo, now = Date.now()) {
  if (wo.status === "completed") return "success";
  if (wo.status === "cancelled") return "muted";
  if (
    wo.interventionDueAt < now &&
    wo.interventionDueAt &&
    !wo.interventionStartedAt
  )
    return "danger";
  if (wo.status === "waiting_parts" || wo.status === "restored")
    return "warning";
  if (["en_route", "on_site"].includes(wo.status)) return "accent";
  if (["assigned", "acknowledged"].includes(wo.status)) return "info";
  return "muted";
}
export function nextAction(wo, procurements = []) {
  if (wo.status === "waiting_parts")
    return procurements.some(
      (p) =>
        p.workOrderId === wo.id &&
        !["received", "cancelled"].includes(p.status),
    )
      ? "Suivre les achats"
      : "Replanifier";
  return (
    {
      reported: "Confirmer la réception",
      triaged: "Planifier",
      assigned: "Confirmer le créneau",
      acknowledged: "Signaler le départ",
      en_route: "Confirmer l’arrivée",
      on_site: "Saisir le compte-rendu",
      restored: "Enregistrer le service fait",
      completed:
        wo.billingStatus === "ready_to_invoice"
          ? "Préparer la facture"
          : "Voir le dossier",
      cancelled: "Voir le dossier",
    }[wo.status] || "Voir le dossier"
  );
}
/** The words of each step the process can ask for (gmaoProcess.js PROCESS_ACTIONS): one for every action. */
export const PROCESS_ACTION_LABELS = Object.freeze({
  purchase_order_signed: "Valider le BC signé",
  purchase_order_returned: "Valider le retour du BC",
  service_acceptance_requested: "Demander le service fait",
  billing_requested: "Transmettre à la facturation",
  close: "Clôturer après accord client",
  acceptance: "Enregistrer le service fait",
  quoteReview: "Ouvrir le devis",
  procurement: "Suivre la proforma",
});
/**
 * What the dossier's next-step banner names (review 67): the process's own step when it asks for one, else what the
 * work order's state calls for, "Préparer la facture" on completed work that is ready to invoice. Never the bare
 * "Continuer": that is the button's word, and a banner that read it beside the button named no step at all.
 */
export function nextStep(wo, process, procurements = []) {
  return PROCESS_ACTION_LABELS[process?.action] || nextAction(wo, procurements);
}
export function scopedOperations(data, clientId) {
  const sites = (data.sites || []).filter(
      (s) => !clientId || s.clientId === clientId,
    ),
    ids = new Set(sites.map((s) => s.id));
  const orders = (data.workOrders || []).filter((w) => ids.has(w.siteId)),
    woIds = new Set(orders.map((w) => w.id));
  const scoped = {
    ...data,
    sites,
    workOrders: orders,
    assets: (data.assets || []).filter((a) => ids.has(a.siteId)),
  };
  for (const k of [
    "procurements",
    "quotes",
    "invoices",
    "documents",
    "outbox",
    "events",
    "attachmentSheets",
    "handoffs",
    "notifications",
    "exceptions",
  ])
    scoped[k] = (data[k] || []).filter((r) => woIds.has(r.workOrderId));
  return scoped;
}
export function monthDays(date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(first);
    d.setDate(d.getDate() + i);
    return d;
  });
}
export const dayKey = (value) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The instant kept for a planned day typed as "YYYY-MM-DD": noon that day on the record's clock. Nothing for no day. */
const plannedDay = (day, timeZone) => { const noon = day ? noonOf(day, slotZone(timeZone)) : NaN; return Number.isFinite(noon) ? noon : undefined; };

// The shared editor also contains purchasing and completion fields. Only intake
// fields belong to a new work order; lifecycle state is owned by the repository.
export function workOrderIntakePayload(form, timeZone) {
  return {
    title: form.title,
    siteId: form.siteId,
    assetId: form.assetId || null,
    clientOiNumber: form.clientOiNumber,
    priority: form.priority,
    description: form.description,
    requestKey: form.requestKey,
    // The time the call was received is read on the record's clock (its contract's zone, else its company's), which
    // the view passes: typed in Auckland for a site in Fort-de-France, 09:00 is 09:00 there (review 48).
    receivedAt: typedInstant(form.receivedAt, slotZone(timeZone)),
    // Preventive or corrective, with the planned day: required for preventive work.
    type: form.type === "preventive" ? "preventive" : "corrective",
    // The planned day is a day where the site is: noon on the record's clock, which is that day from any device.
    // Read at the device's noon, the 1st typed in Auckland for Fort-de-France was the day before there, in the
    // month before, and a visit is due in its month.
    preventiveDueAt: plannedDay(form.plannedOn, timeZone),
  };
}

/**
 * The reference a job is known by: the one its client gave it, and the internal number only when
 * there is none. A dialog titled with another number than the list reads as another job.
 */
export const orderReference = (order) => String(order?.clientOiNumber || order?.workOrderNumber || "").trim();
