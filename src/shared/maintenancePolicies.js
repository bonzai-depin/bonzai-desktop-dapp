/**
 * Standing instructions of a maintenance company, as fixed rules. A rule is a code and whole
 * numbers; the screen reads it back as a sentence built from those same numbers, and the check
 * below uses nothing else. No model interprets a policy at run time.
 */
export const POLICY_RULES = Object.freeze({
  // A corrective request is acknowledged within N hours of being received.
  acknowledge_within: { unit: "hours", min: 1, max: 720 },
  // A corrective request has a slot within N days of being received.
  schedule_within: { unit: "days", min: 1, max: 365 },
  // A preventive visit is done in the calendar month it is due.
  preventive_within_month: { unit: null },
  // The client is told the date of a planned visit at least N days before it.
  announce_before: { unit: "days", min: 1, max: 60 },
});
const HOUR = 3600000, DAY = 24 * HOUR;

export function normalizePolicy(input = {}) {
  const spec = POLICY_RULES[input.rule];
  if (!spec) throw new Error("Unknown policy rule.");
  const params = {};
  if (spec.unit) {
    const n = Number(input.params?.[spec.unit]);
    if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new Error(`Give a whole number of ${spec.unit} between ${spec.min} and ${spec.max}.`);
    params[spec.unit] = n;
  }
  // An instruction only watches until the owner tells it to act; acting starts when it is told to.
  if (input.params?.act === true) {
    params.act = true;
    if (Number(input.params.actAt) > 0) params.actAt = Number(input.params.actAt);
  }
  return { rule: input.rule, params };
}

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, six: 6, eight: 8, twelve: 12, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, six_: 6, huit: 8, douze: 12 };
const amount = (text) => {
  const m = text.match(/(\d{1,3})\s*(h\b|hours?|heures?|days?|jours?|j\b)/) || text.match(/\b(one|two|three|four|six|eight|twelve|une?|deux|trois|quatre|huit|douze)\s+(hours?|heures?|days?|jours?)/);
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : NUMBERS[m[1]];
  return { n, unit: /^(h|hour|heure)/.test(m[2]) ? "hours" : "days" };
};
/**
 * Reads a sentence the owner typed into a rule, by fixed patterns in French and English. It
 * returns null rather than guess: the owner then picks the rule from the list. Whatever it
 * returns is shown back as the rule's own sentence before anything is saved.
 */
export function parsePolicy(text) {
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const q = amount(t);
  try {
    if (/(preventi)/.test(t) && /(month|mois)/.test(t)) return normalizePolicy({ rule: "preventive_within_month" });
    if (!q) return null;
    if (/(acknowledg|accuse|prise? en compte|prendre en compte)/.test(t))
      return normalizePolicy({ rule: "acknowledge_within", params: { hours: q.unit === "hours" ? q.n : q.n * 24 } });
    if (/(announc|notif|inform|tell the client|preven|annonc|avert)/.test(t))
      return normalizePolicy({ rule: "announce_before", params: { days: q.unit === "days" ? q.n : Math.max(1, Math.ceil(q.n / 24)) } });
    if (/(schedul|slot|planifi|creneau|programm)/.test(t))
      return normalizePolicy({ rule: "schedule_within", params: { days: q.unit === "days" ? q.n : Math.max(1, Math.ceil(q.n / 24)) } });
  } catch {
    return null;
  }
  return null;
}

const plain = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Words a rule already says by itself, in French and English. Anything else in the sentence is a
// condition no rule carries (a priority, a site, a day of the week), and the owner is told so.
const SMALL = new Set("le la les l un une des de du d a au aux et ou en dans pour par sur sous avec the an of to for and or in on at by with within its their our nos notre vos votre ses son sa ce cette ces chaque tout toute tous toutes every each all any that which qui que qu est sont doit doivent etre must be is are get gets have has should shall never always toujours jamais ne pas n y il elle nous we it they them lui leur plus moins least most before avant apres after minimum maximum max min au as so us s t si if when quand lors des".split(" "));
const STEMS = ["demande", "request", "correcti", "preventi", "visit", "intervention", "client", "customer", "depann", "panne", "breakdown", "maintenance", "entretien", "nouvel", "nouveau", "new", "recu", "receiv", "recept", "recoi", "date", "acknowledg", "accus", "prise", "prendre", "compte", "announc", "notif", "inform", "tell", "preveni", "prevenu", "annonc", "avert", "schedul", "slot", "planifi", "creneau", "programm", "month", "mois", "contract", "contrat", "slip", "past", "depass", "hour", "heure", "day", "jour", "aussi", "also", "action", "ouvr", "open"];
const ACTING = /^(prepar|propos|draft|redig)/;
const NUMBER_WORD = /^(\d+|h|j|one|two|three|four|six|eight|twelve|un|une|deux|trois|quatre|huit|douze)$/;
/**
 * Reads the owner's sentence into everything it says: the rule, the client it names (among the
 * team's own clients), whether it also asks to prepare the action, and the words no rule carries.
 * A condition that is silently dropped would make the instruction wider than what was asked, so
 * `unused` lists those words as they were typed. Null when no rule is recognised.
 */
export function readInstruction(text, clients = []) {
  const policy = parsePolicy(text);
  if (!policy) return null;
  const words = [...String(text || "").matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ raw: m[0], key: plain(m[0]), at: m.index, used: false }));
  // A client is named when every word of its name appears, in order and together.
  const named = [];
  for (const c of clients) {
    const name = [...plain(c?.name).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]);
    if (!name.length || name.join("").length < 2) continue;
    for (let i = 0; i + name.length <= words.length; i++) {
      if (!name.every((w, k) => words[i + k].key === w)) continue;
      named.push({ id: c.id, from: i, size: name.length });
      break;
    }
  }
  // The longest name wins where one name contains another; two different clients are not chosen between.
  named.sort((a, b) => b.size - a.size);
  const kept = named.filter((n, i) => !named.slice(0, i).some((m) => n.from >= m.from && n.from + n.size <= m.from + m.size));
  for (const n of kept) for (let k = 0; k < n.size; k++) words[n.from + k].used = true;
  let act = false;
  for (const w of words) {
    if (w.used) continue;
    if (ACTING.test(w.key)) { act = true; w.used = true; }
    else if (SMALL.has(w.key) || NUMBER_WORD.test(w.key) || STEMS.some((s) => w.key.startsWith(s))) w.used = true;
  }
  const several = kept.length > 1;
  if (several) for (const n of kept) for (let k = 0; k < n.size; k++) words[n.from + k].used = false;
  // Unread words that follow one another are given back as one passage of the sentence.
  const unused = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i].used) continue;
    let j = i;
    while (j + 1 < words.length && !words[j + 1].used) j++;
    unused.push(String(text).slice(words[i].at, words[j].at + words[j].raw.length));
    i = j;
  }
  return { policy, clientId: !several && kept[0] ? kept[0].id : "", act, unused };
}

const open = (o) => !["completed", "cancelled"].includes(o.status);
// A rule about planning speaks of work still to be carried out: a job the technician finished breaks none.
const toDo = (o) => open(o) && o.status !== "restored";
const month = (ms) => { const d = new Date(ms); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
/** Whether one work order breaks one rule at `now`. Months are calendar months in UTC. */
export function breaks(policy, order, now) {
  if (!open(order)) return false;
  const received = order.receivedAt || order.reportedAt;
  switch (policy.rule) {
    case "acknowledge_within":
      return order.type !== "preventive" && order.status === "reported" && !order.acknowledgedAt && Number(received) > 0 && now - received > policy.params.hours * HOUR;
    case "schedule_within":
      return toDo(order) && order.type !== "preventive" && !order.scheduledAt && Number(received) > 0 && now - received > policy.params.days * DAY;
    case "preventive_within_month": {
      if (!toDo(order) || order.type !== "preventive" || !order.preventiveDueAt) return false;
      const due = month(order.preventiveDueAt);
      return month(now) > due || (!!order.scheduledAt && month(order.scheduledAt) > due);
    }
    case "announce_before":
      // Told means told this date: a visit moved since is announced again.
      return toDo(order) && Number(order.scheduledAt) > now && order.scheduledAt - now < policy.params.days * DAY && order.announcedFor !== order.scheduledAt;
    default:
      return false;
  }
}
/**
 * The work orders that break each enabled policy. A policy written for one client only looks at
 * that client's sites; one written for everyone looks at all of them.
 */
export function policyFindings(policies, orders, clientOfSite, now) {
  return policies
    .filter((p) => p.enabled !== false)
    .map((p) => ({ policy: p, orders: orders.filter((o) => (!p.clientId || clientOfSite.get(o.siteId) === p.clientId) && breaks(p, o, now)) }))
    .filter((f) => f.orders.length);
}

/** What an acting instruction prepares, by rule. */
export const POLICY_ACTIONS = Object.freeze({ acknowledge_within: "acknowledge", schedule_within: "slot", preventive_within_month: "visit", announce_before: "announce" });
/**
 * The action one instruction calls for on one work order at `now`, or null. An instruction acts
 * only when the owner told it to (`params.act`), and only on work that came in since then: turning
 * it on never reaches back into a register taken over from the past.
 */
export function actionFor(policy, order, now) {
  if (policy.enabled === false || policy.params?.act !== true || !open(order)) return null;
  const since = Number(policy.params.actAt) || 0, received = Number(order.receivedAt || order.reportedAt) || 0;
  switch (policy.rule) {
    case "acknowledge_within":
      // A follow-up the team opened itself has no requester to acknowledge.
      if (order.type === "preventive" || order.status !== "reported" || order.internal || !received || received < since) return null;
      return { kind: "acknowledge", deadline: received + policy.params.hours * HOUR };
    case "schedule_within":
      if (order.type === "preventive" || order.scheduledAt || !received || received < since) return null;
      return { kind: "slot", deadline: received + policy.params.days * DAY };
    case "preventive_within_month": {
      if (order.type !== "preventive" || !order.preventiveDueAt || order.scheduledAt) return null;
      const due = month(order.preventiveDueAt);
      // Proposed from the month before it is due, and for as long as it stays unplanned.
      if (due < month(since) || due > month(now) + 1) return null;
      return { kind: "visit", notBefore: Date.UTC(Math.floor(due / 12), due % 12, 1), deadline: Date.UTC(Math.floor(due / 12), (due % 12) + 1, 1) - 1 };
    }
    case "announce_before": {
      if (!(Number(order.scheduledAt) > now) || order.announcedFor === order.scheduledAt) return null;
      const deadline = order.scheduledAt - policy.params.days * DAY;
      // Prepared from a week before it is due, so turning the rule on does not draft a whole season at once.
      if (now < deadline - 7 * DAY) return null;
      return { kind: "announce", deadline, slot: order.scheduledAt };
    }
    default:
      return null;
  }
}
/** Whether a moment falls in the calendar month a preventive visit is due, as the rule counts months. */
export const inDueMonth = (order, ms) => month(ms) === month(order.preventiveDueAt);
