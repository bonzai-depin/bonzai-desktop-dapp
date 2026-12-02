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
    if (/(schedul|slot|planifi|creneau|programm)/.test(t))
      return normalizePolicy({ rule: "schedule_within", params: { days: q.unit === "days" ? q.n : Math.max(1, Math.ceil(q.n / 24)) } });
  } catch {
    return null;
  }
  return null;
}

const open = (o) => !["completed", "cancelled"].includes(o.status);
const month = (ms) => { const d = new Date(ms); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
/** Whether one work order breaks one rule at `now`. Months are calendar months in UTC. */
export function breaks(policy, order, now) {
  if (!open(order)) return false;
  const received = order.receivedAt || order.reportedAt;
  switch (policy.rule) {
    case "acknowledge_within":
      return order.type !== "preventive" && order.status === "reported" && !order.acknowledgedAt && Number(received) > 0 && now - received > policy.params.hours * HOUR;
    case "schedule_within":
      return order.type !== "preventive" && !order.scheduledAt && Number(received) > 0 && now - received > policy.params.days * DAY;
    case "preventive_within_month": {
      if (order.type !== "preventive" || !order.preventiveDueAt) return false;
      const due = month(order.preventiveDueAt);
      return month(now) > due || (!!order.scheduledAt && month(order.scheduledAt) > due);
    }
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
