/**
 * Client notifications waiting to be prepared, as a person is shown them.
 *
 * One state of one job is one thing to tell a client. Rows queued twice for it (the same work
 * order, the same state, the same channel and recipient) are shown as one line; nothing is removed
 * from the records, and preparing the line settles its twins with it.
 */

/** "OI OI-001" reads as a stutter: a reference that already says what it is stands alone. */
export function orderName(reference) {
  const ref = String(reference || "").trim();
  return /^(OI|OT|DI)(?![a-z])/i.test(ref) ? ref : `OI ${ref}`.trim();
}
/**
 * What a client is told when their intervention changes state (review 75-B): what happened, in one sentence, from
 * the record's own values (its reference, its object, its site). The notice said "état validé : annulée", which is
 * the team's vocabulary, not something that happened to the client. Nothing is added to the record's values: no
 * date, no reason, no apology, no promise. A notice is not sent again when a visit moves, so a date in it would be
 * the team's word to keep. French, as every notice a client receives is written.
 */
const STATE_NOTICES = {
  triaged: ["demande prise en compte", (it) => `Votre demande d’intervention ${it} a été prise en compte.`],
  assigned: ["intervention planifiée", (it) => `Votre intervention ${it} a été planifiée.`],
  acknowledged: ["intervention confirmée", (it) => `Votre intervention ${it} a été confirmée.`],
  en_route: ["technicien en route", (it) => `Le technicien est en route pour votre intervention ${it}.`],
  on_site: ["technicien sur site", (it) => `Le technicien est sur site pour votre intervention ${it}.`],
  waiting_parts: ["travaux en attente", (it) => `Les travaux de votre intervention ${it} sont en attente.`],
  restored: ["travaux terminés", (it) => `Le technicien a terminé les travaux de votre intervention ${it}.`],
  completed: ["intervention clôturée", (it) => `Votre intervention ${it} a été clôturée après votre accord.`],
  cancelled: ["intervention annulée", (it) => `Votre intervention ${it} a été annulée.`],
};
// A state this list does not know is never shown to a client as its code.
const OTHER_STATE = ["état mis à jour", (it) => `L’état de votre intervention ${it} a été mis à jour.`];
/** An object as a client reads it in a text message: on one line, cut at a word when it is long. */
function shortened(text, max = 80) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max), space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > max / 2 ? space : max).replace(/[\s,;:.]+$/, "")}…`;
}
export function stateNotice(order = {}, toStatus, siteName = "") {
  const name = orderName(order.clientOiNumber || order.workOrderNumber);
  const about = [shortened(order.title), shortened(siteName)].filter(Boolean).join(", ");
  const [what, said] = STATE_NOTICES[toStatus] || OTHER_STATE;
  return { subject: `${name} : ${what}`, message: said(about ? `${name} (${about})` : name) };
}
/** Mends a subject stored before the reference was named once. */
export const notificationTitle = (subject) => String(subject || "").replace(/\b(?:OI|OT|DI)\s+((?:OI|OT|DI)(?![a-z]))/gi, "$1");

const stateOf = (n) => String(n?.metadata?.status || String(n?.notificationType || "").replace(/-[0-9a-f-]{36}$/i, "") || "");
/** What makes two waiting notifications the same thing to tell the same person. */
export const notificationKey = (n) => [n.workOrderId, stateOf(n), n.channel || "email", String(n.recipient || "").toLowerCase(), notificationTitle(n.subject)].join("\u0001");

/** The notifications still to prepare, identical ones as one line (the latest), with how many it stands for. */
export function pendingNotifications(notifications = []) {
  const seen = new Map();
  for (const n of notifications) {
    if (n.deliveryStatus !== "ready") continue;
    const key = notificationKey(n), kept = seen.get(key);
    if (!kept) { seen.set(key, { ...n, subject: notificationTitle(n.subject), repeats: 1 }); continue; }
    const latest = (n.preparedAt || n.createdAt || 0) > (kept.preparedAt || kept.createdAt || 0) ? n : kept;
    seen.set(key, { ...latest, subject: notificationTitle(latest.subject), repeats: kept.repeats + 1 });
  }
  return [...seen.values()];
}
