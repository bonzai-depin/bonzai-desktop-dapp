/**
 * Work found in the owner's mail and calendar (TEAM_OUTCOMES standard 7), by code on this device: a quote
 * asked for, a breakdown or a complaint to answer, an invoice or a payment reminder received, a meeting asked
 * for, an appointment coming up. Each proposal names its source (the message or the event, who sent it and
 * when) and does nothing: the owner hands it to the team or sets it aside.
 */
import { icsEvents } from "./icsEvents.js";

const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Each kind of work by the words that ask for it, in French, English and Spanish, matched as word starts.
const KINDS = [
  ["breakdown", ["panne", "en panne", "fuite", "ne fonctionne plus", "ne marche plus", "depannage", "breakdown", "broken", "leak", "not working", "out of order", "averia", "fuga", "no funciona"]],
  ["complaint", ["reclamation", "plainte", "mecontent", "pas satisfait", "complaint", "dissatisfied", "unhappy", "reclamacion", "queja"]],
  ["reminder", ["relance de paiement", "impaye", "retard de paiement", "rappel de paiement", "mise en demeure", "overdue", "payment reminder", "past due", "factura vencida", "recordatorio de pago"]],
  ["invoice", ["facture", "invoice", "factura"]],
  ["quote", ["devis", "demande de prix", "cotation", "quote", "quotation", "estimate", "pricing", "presupuesto", "cotizacion"]],
  ["meeting", ["rendez-vous", "rdv", "reunion", "meeting", "appointment", "call with", "cita"]],
];
// What the owner reads first: what stops a customer, then what costs money, then new business.
const URGENCY = ["breakdown", "complaint", "reminder", "quote", "meeting", "invoice"];
const said = (text, word) => new RegExp(`(?:^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text);
// An appointment that is the team's work by what it names, in French, English and Spanish.
const FIELD_WORK = ["visite", "intervention", "installation", "entretien", "maintenance", "chantier", "livraison", "depannage", "inspection", "mise en service",
  "visit", "site visit", "service call", "delivery", "commissioning", "visita", "instalacion", "mantenimiento", "entrega", "obra"];
// Mail that carries no work: what a machine sends, and what a list sends.
const NO_WORK = /\b(?:no-?reply|ne-?pas-?repondre|newsletter|mailer-daemon|notifications?)@/i;
const UNSUBSCRIBE = /(?:unsubscribe|se desinscrire|desabonner|darse de baja)/;
const address = (sender) => (String(sender).match(/<([^>]+)>/)?.[1] || String(sender)).trim().toLowerCase();
const display = (sender) => String(sender).replace(/<[^>]+>/, "").replace(/"/g, "").trim() || address(sender);

/** Who a message or an event is from, as the register knows them: a customer or a supplier by email or name. */
function whoOf(people, { email, name, text }) {
  const byEmail = email && people.find((p) => p.emails.includes(email));
  if (byEmail) return byEmail.name;
  const words = fold(`${name || ""} ${text || ""}`);
  return people.find((p) => p.key.length > 3 && said(words, p.key))?.name || "";
}

/**
 * mails: [{ id, subject, sender, text, at, attachments }]; calendars: [{ id, text, at }] (iCalendar text);
 * people: [{ name, emails: [address], key: folded name }] from the register; own: the team's own addresses.
 * Returns proposals: { id, kind, who, title?, at?, source: { type, id, title, from, at } }.
 */
export function findWork({ mails = [], calendars = [], people = [], own = [], now = Date.now(), horizonDays = 14 } = {}) {
  const out = [];
  const ownAddresses = new Set(own.map((a) => String(a).toLowerCase()));
  for (const mail of mails) {
    const email = address(mail.sender);
    if (!email || ownAddresses.has(email) || NO_WORK.test(email)) continue;
    const head = fold(mail.subject), body = fold(String(mail.text || "").slice(0, 3000));
    if (UNSUBSCRIBE.test(body)) continue;
    // The subject decides first; the body only when the subject says nothing.
    const kind = KINDS.find(([, words]) => words.some((w) => said(head, w)))?.[0] || KINDS.find(([, words]) => words.some((w) => said(body, w)))?.[0];
    if (!kind) continue;
    // An invoice is work only when one came with it or the message says it is attached.
    if (kind === "invoice" && !(mail.attachments || []).length && !/(?:ci-joint|en piece jointe|attached|adjunt)/.test(body)) continue;
    const who = whoOf(people, { email, name: display(mail.sender) }) || display(mail.sender);
    out.push({ id: `mail:${mail.id}:${kind}`, kind, who, source: { type: "mail", id: mail.id, title: mail.subject || "", from: display(mail.sender), at: mail.at || 0 } });
  }
  for (const calendar of calendars) {
    for (const event of icsEvents(calendar.text)) {
      if (event.status === "CANCELLED" || event.start < now || event.start > now + horizonDays * 86_400_000) continue;
      const who = whoOf(people, { name: event.location, text: `${event.summary || ""} ${(event.attendees || []).join(" ")}` });
      // The owner's own diary is not the team's work: an event is, with a party the register knows or work it names.
      if (!who && !FIELD_WORK.some((w) => said(fold(`${event.summary || ""} ${event.description || ""}`), w))) continue;
      const key = event.uid || `${event.start}:${event.summary || ""}`;
      out.push({ id: `event:${calendar.id}:${key}`, kind: who ? "visit" : "event", who, title: event.summary || "", at: event.start,
        source: { type: "event", id: calendar.id, title: event.summary || "", from: event.organizer || "", at: event.start } });
    }
  }
  // Coming appointments first, soonest first; then mail, the most urgent kind first, newest first.
  const urgency = (p) => URGENCY.indexOf(p.kind);
  return out.sort((a, b) => (b.source.type === "event") - (a.source.type === "event")
    || (a.source.type === "event" ? a.at - b.at : urgency(a) - urgency(b) || b.source.at - a.source.at || a.id.localeCompare(b.id)));
}

// The role a kind of found work goes to, in the team's own roles: the first the team has, else its first role.
const ROLE_FOR = {
  quote: ["BusinessDevelopment", "CSO", "MaintenanceContractManager", "ClientSuccess", "CEO"],
  breakdown: ["DispatchCoordinator", "MaintenancePlanner", "FieldTech", "COO", "CEO"],
  complaint: ["ClientSuccess", "QHSEManager", "COO", "CEO"],
  invoice: ["AccountingSpecialist", "PaymentsSpecialist", "BillingController", "CFO", "CEO"],
  reminder: ["PaymentsSpecialist", "AccountingSpecialist", "CFO", "CEO"],
  meeting: ["CEO", "ClientSuccess", "BusinessDevelopment"],
  visit: ["MaintenancePlanner", "DispatchCoordinator", "FieldTech", "CEO"],
  event: ["CEO", "COO"],
};
export const WORK_KINDS = Object.keys(ROLE_FOR);
export function roleFor(kind, roles = []) {
  return (ROLE_FOR[kind] || []).find((r) => roles.includes(r)) || roles[0] || "CEO";
}
