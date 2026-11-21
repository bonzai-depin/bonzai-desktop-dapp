/**
 * Status updates a client can receive about its interventions. A contract chooses
 * which moments are announced and on which channel; a channel is only usable when
 * its connector is configured for the team.
 */
export const STATUS_UPDATE_EVENTS = Object.freeze({
  received: { label: ["Request acknowledged", "Prise en compte"], types: ["triaged", "receipt_confirmed"] },
  scheduled: { label: ["Visit scheduled", "Visite planifiée"], types: ["assigned", "acknowledged"] },
  on_the_way: { label: ["Technician on the way or on site", "Technicien en route ou sur site"], types: ["en_route", "on_site"] },
  waiting: { label: ["Work on hold", "Intervention en attente"], types: ["waiting_parts", "visit-waiting"] },
  finished: { label: ["Work finished", "Travaux terminés"], types: ["restored", "intervention_completed"] },
  paperwork: { label: ["Quote, order and service acceptance steps", "Étapes devis, commande et service fait"], types: ["process_", "service-acceptance", "quote_sent", "invoice_sent"] },
  closed: { label: ["Work order closed or cancelled", "Dossier clôturé ou annulé"], types: ["completed", "cancelled"] },
});
export const STATUS_UPDATE_CHANNELS = Object.freeze({ email: "sendgrid", sms: "twilio" });

/** The moment a prepared notification announces, from its type. */
export function statusUpdateEvent(notificationType) {
  const type = String(notificationType || "");
  return (
    Object.entries(STATUS_UPDATE_EVENTS).find(([, e]) =>
      e.types.some((t) => type === t || type.startsWith(t.endsWith("_") ? t : `${t}-`)),
    )?.[0] || null
  );
}

/** What a contract's standing approval covers, in a fixed, validated shape. */
export function normalizeStatusPolicy(policy = {}) {
  const channels = [...new Set((policy.channels || ["email"]).filter((c) => STATUS_UPDATE_CHANNELS[c]))];
  const events = [...new Set((policy.events || Object.keys(STATUS_UPDATE_EVENTS)).filter((e) => STATUS_UPDATE_EVENTS[e]))];
  return {
    auto: policy.auto === true,
    channels,
    events,
    sender: String(policy.sender || "").trim(),
    smsSender: String(policy.smsSender || "").trim(),
    approvedBy: String(policy.approvedBy || "").trim(),
    approvedAt: policy.approvedAt || null,
  };
}
