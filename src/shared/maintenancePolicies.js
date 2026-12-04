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
