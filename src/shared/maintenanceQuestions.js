/**
 * Reads a question about the maintenance records into a fixed query: a nature, a state, a period,
 * a client and a site. Words select the query; they never produce a figure. A question nothing here
 * recognises is returned as not understood rather than answered approximately.
 */
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const DAY = 86400000;
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function parseQuestion(question, { clients = [], sites = [], now = Date.now() } = {}) {
  const q = ` ${norm(question)} `, has = (re) => re.test(q);
  const spec = { nature: null, state: null, period: null, clientId: null, siteId: null };
  if (has(/ (preventi\w*|visites?|visits?) /)) spec.nature = "preventive";
  else if (has(/ (correcti\w*|curati\w*|pannes?|depannages?|breakdowns?|repairs?) /)) spec.nature = "corrective";
  if (has(/ (en retard|retards?|overdue|late) /)) spec.state = "overdue";
  else if (has(/ (sans creneau|non planifi\w*|a planifier|unscheduled|unplanned|not scheduled) /)) spec.state = "unplanned";
  else if (has(/ (clotur\w*|termin\w*|closed|completed|finished|done) /)) spec.state = "closed";
  else if (has(/ (planifi\w*|prevu\w*|scheduled|planned) /)) spec.state = "planned";
  else if (has(/ (ouvert\w*|en cours|en attente|open|pending|ongoing) /)) spec.state = "open";
  const today = startOfDay(now), d = new Date(today), first = (y, m) => new Date(y, m, 1).getTime();
  const n = q.match(/ (\d{1,3}) (derniers jours|last days) /) || q.match(/ (?:last|past) (\d{1,3}) days /) || q.match(/ (\d{1,3}) derniers? jours? /);
  if (has(/ (aujourd hui|today) /)) spec.period = { code: "today", from: today, to: today + DAY };
  else if (has(/ (mois dernier|last month) /)) spec.period = { code: "last_month", from: first(d.getFullYear(), d.getMonth() - 1), to: first(d.getFullYear(), d.getMonth()) };
  else if (has(/ (ce mois|this month) /)) spec.period = { code: "this_month", from: first(d.getFullYear(), d.getMonth()), to: first(d.getFullYear(), d.getMonth() + 1) };
  else if (has(/ (cette semaine|this week) /)) { const monday = today - ((d.getDay() + 6) % 7) * DAY; spec.period = { code: "this_week", from: monday, to: monday + 7 * DAY }; }
  else if (has(/ (cette annee|this year) /)) spec.period = { code: "this_year", from: first(d.getFullYear(), 0), to: first(d.getFullYear() + 1, 0) };
  else if (n) spec.period = { code: "last_days", days: Number(n[1]), from: today - Number(n[1]) * DAY, to: today + DAY };
  // The longest name wins, so "ACME NORD" is not read as "ACME".
  const named = (list) => [...list].filter((x) => norm(x.name).length > 1 && q.includes(` ${norm(x.name)} `)).sort((a, b) => b.name.length - a.name.length)[0]?.id || null;
  spec.clientId = named(clients);
  spec.siteId = named(sites);
  return Object.values(spec).some(Boolean) ? spec : null;
}

/** The date a period applies to: when it was closed, when it is planned, or when it was requested. */
export const periodField = (spec) => (spec.state === "closed" ? "closed" : spec.state === "planned" || spec.nature === "preventive" ? "planned" : "requested");

/** Whether one work order answers the question. `clientOfSite` maps a site to its client. */
export function answers(spec, o, clientOfSite, now) {
  const closed = ["completed", "cancelled"].includes(o.status), planned = o.scheduledAt || o.preventiveDueAt;
  if (spec.nature && (o.type === "preventive" ? "preventive" : "corrective") !== spec.nature) return false;
  if (spec.siteId && o.siteId !== spec.siteId) return false;
  if (spec.clientId && clientOfSite.get(o.siteId) !== spec.clientId) return false;
  if (spec.state === "open" && closed) return false;
  if (spec.state === "closed" && o.status !== "completed") return false;
  if (spec.state === "overdue" && (closed || !planned || planned >= startOfDay(now))) return false;
  if (spec.state === "unplanned" && (closed || o.scheduledAt)) return false;
  if (spec.state === "planned" && (closed || !planned)) return false;
  if (spec.period) {
    const at = { closed: o.completedAt, planned, requested: o.receivedAt || o.reportedAt }[periodField(spec)];
    if (!at || at < spec.period.from || at >= spec.period.to) return false;
  }
  return true;
}
