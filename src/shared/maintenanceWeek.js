/**
 * A proposed week of visits, laid out by fixed rules and by nothing else. Work goes on Monday to
 * Friday of the coming week, between 08:00 and 17:00 with a break from 12:00 to 13:00; half an hour
 * is kept between two visits on different sites. A technician is free when no planned visit of
 * theirs overlaps and the owner recorded no absence or day off for that time (see
 * technicianAvailability.js); with nothing recorded, none is assumed. Corrective requests go
 * first, by priority then contractual deadline, on the earliest day; preventive visits due by the
 * end of the week are spread over the least loaded days. A day that already takes the same
 * technician to the same site is preferred. No model picks a day, a time or a technician; the same
 * rules check what the owner changed before anything is written.
 *
 * Travel between two sites is whatever the caller can estimate on this device (see siteTravel.js);
 * with nothing known it is the flat half hour. A day that keeps a technician close to where they
 * already are is preferred, after a day that takes them to the very same site.
 *
 * Every day and hour here is read on one named clock, the sites' (`zone`, which gmaoWeek.js gives), never on the
 * device's: the week's Monday starts at 00:00 on site, a visit at 08:00 is at 08:00 on site whoever lays it out, and
 * a visit already planned stands on the day it is on site. With no zone given, the clock is the device's, as before.
 */
import { clockAt, dateIn, instantAt, slotZone } from "./proposalDay.js";

export const WEEK_RULES = Object.freeze({ dayStart: 8 * 60, dayEnd: 17 * 60, breakStart: 12 * 60, breakEnd: 13 * 60, travel: 30 });
const pad = (n) => String(n).padStart(2, "0");
// On a clock: the calendar day an instant falls on, its minutes into that day, and the instant of a day and a time
// of day. And the day `n` days after one, by the calendar alone.
const dayOf = (ms, zone) => dateIn(ms, slotZone(zone));
const minutesOf = (ms, zone) => { const [h, m] = clockAt(ms, slotZone(zone)).slice(11).split(":").map(Number); return h * 60 + m; };
const dayMs = (day, minutes, zone) => instantAt(`${day}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`, slotZone(zone));
const plusDays = (day, n) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const rank = (p) => ({ P1: 1, P2: 2, P3: 3, P4: 4 })[p] || 5;

/**
 * Work that is no longer to be carried out: the technician finished it ("restored": the equipment
 * is back in service and the dossier waits for acceptance or its invoice), or it is closed or
 * cancelled. None of it is offered a slot or counted as waiting for one.
 */
export const CARRIED_OUT = Object.freeze(["restored", "completed", "cancelled"]);
export const stillToDo = (status) => !CARRIED_OUT.includes(status);
export const CARRIED_OUT_SQL = CARRIED_OUT.map((s) => `'${s}'`).join(",");

/** The coming week on a clock: its Monday at 00:00 there, its five working days, and the end of its Friday. */
export function comingWeek(now = Date.now(), zone) {
  const today = dayOf(now, zone), [y, m, d] = today.split("-").map(Number), weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const monday = plusDays(today, ((8 - weekday) % 7) || 7), days = [0, 1, 2, 3, 4].map((i) => plusDays(monday, i));
  return { start: dayMs(monday, 0, zone), end: dayMs(plusDays(monday, 5), 0, zone), days, key: days[0] };
}

// The board of one week: what each technician already has each day, and where a visit still fits.
function board(week, existing, travel, off = () => null, zone) {
  const busy = new Map(), slotsOf = (technician, day) => busy.get(`${technician}|${day}`) || [];
  const put = (technician, day, start, end, siteId) => {
    const key = `${technician}|${day}`;
    busy.set(key, [...slotsOf(technician, day), { start, end, siteId }].sort((a, b) => a.start - b.start));
  };
  for (const v of existing) {
    const day = dayOf(v.at, zone);
    if (week.days.includes(day)) put(v.technician || "", day, minutesOf(v.at, zone), minutesOf(v.at, zone) + (v.durationMinutes || 60), v.siteId);
  }
  // The earliest start that leaves the break free, keeps travel time around other sites and ends by the close of day.
  const fit = (technician, day, duration, siteId) => {
    const R = WEEK_RULES, taken = slotsOf(technician, day), long = duration > R.breakStart - R.dayStart, away = off(technician, day);
    if (away === "day") return null;
    // Half a day away closes that half: nothing starts in it or runs into it.
    const closed = away === "morning" ? [R.dayStart, R.breakEnd] : away === "afternoon" ? [R.breakStart, R.dayEnd] : null;
    if (duration > R.dayEnd - R.dayStart - (R.breakEnd - R.breakStart)) return null;
    // Travel to each visit of the day is the same whatever the start: worked out once, not per quarter hour.
    const gaps = taken.map((o) => travel(o.siteId, siteId));
    for (let start = R.dayStart; start < R.dayEnd; start += 15) {
      let end = start + duration;
      if (start >= R.breakStart && start < R.breakEnd) continue;
      if (start < R.breakStart && end > R.breakStart) { if (!long) continue; end += R.breakEnd - R.breakStart; }
      if (end > R.dayEnd) return null;
      if (closed && start < closed[1] && end > closed[0]) continue;
      if (taken.every((o, i) => end + gaps[i] <= o.start || start >= o.end + gaps[i])) return { start, end };
    }
    return null;
  };
  const sameSite = (technician, day, siteId) => slotsOf(technician, day).some((o) => o.siteId === siteId);
  // How far the closest visit of that day is; a day with nothing planned is neither near nor far.
  const nearest = (technician, day, siteId) => { const list = slotsOf(technician, day); return list.length ? Math.min(...list.map((o) => travel(o.siteId, siteId))) : null; };
  const load = (technician, day) => slotsOf(technician, day).reduce((n, o) => n + o.end - o.start, 0);
  const weekLoad = (technician) => week.days.reduce((n, day) => n + load(technician, day), 0);
  const away = (technician, day) => off(technician, day) === "day";
  return { fit, put, sameSite, nearest, load, weekLoad, away };
}
const ordered = (orders) => [...orders].sort((a, b) =>
  (a.nature === "preventive") - (b.nature === "preventive") ||
  (a.nature === "preventive" ? (a.dueAt || 0) - (b.dueAt || 0) : rank(a.priority) - rank(b.priority) || (a.deadline || Infinity) - (b.deadline || Infinity) || (a.receivedAt || 0) - (b.receivedAt || 0)) ||
  String(a.id).localeCompare(String(b.id)));
const flat = (a, b) => (a === b ? 0 : WEEK_RULES.travel);
const why = (o, week, at, same, near) => [
  same && "same_site",
  !same && near != null && near <= 15 && "near",
  o.nature !== "preventive" && rank(o.priority) <= 2 && "priority",
  o.nature !== "preventive" && o.deadline && o.deadline < week.end && "deadline",
  o.nature === "preventive" && o.dueAt && (o.dueAt < week.start ? "overdue" : "due"),
  o.deadline && at > o.deadline && "late",
].filter(Boolean);

/**
 * Proposes the coming week.
 * @param orders      open work with no slot: `[{ id, siteId, nature, priority, deadline, dueAt, receivedAt, durationMinutes, technician }]`
 * @param existing    visits already planned that week: `[{ id, at, durationMinutes, technician, siteId }]`
 * @param technicians names the team plans with; with none, one unnamed crew is planned
 * @param off         `(technician, day) → null | "morning" | "afternoon" | "day"`: when someone is away
 * @param zone        the sites' clock, which the week, its days and its hours are read on
 * @returns `{ week, placed: [{ orderId, day, at, technician, reasons }], left: [{ orderId, code }] }`
 */
export function proposeWeek({ now = Date.now(), orders = [], existing = [], technicians = [], travel = flat, off = () => null, zone } = {}) {
  const week = comingWeek(now, zone), b = board(week, existing, travel, off, zone), crew = technicians.length ? technicians : [""];
  const placed = [], left = [];
  for (const o of ordered(orders)) {
    const duration = o.durationMinutes || 60, people = o.technician ? [o.technician] : crew;
    const options = week.days.flatMap((day, index) => people.map((technician) => ({ day, index, technician, slot: b.fit(technician, day, duration, o.siteId), same: b.sameSite(technician, day, o.siteId), near: b.nearest(technician, day, o.siteId), dayLoad: b.load(technician, day), weekLoad: b.weekLoad(technician) })).filter((x) => x.slot));
    // An empty day costs the flat half hour: it never beats a day close by, never loses to a day far away.
    const far = (x) => x.near ?? WEEK_RULES.travel;
    const best = options.sort((x, y) => (y.same - x.same) || (o.nature === "preventive" ? far(x) - far(y) || x.dayLoad - y.dayLoad || x.weekLoad - y.weekLoad || x.index - y.index : x.index - y.index || far(x) - far(y) || x.weekLoad - y.weekLoad) || x.technician.localeCompare(y.technician))[0];
    // Work that waits for one person who is away all week is said to wait for them, not for room.
    if (!best) { left.push({ orderId: o.id, code: duration > WEEK_RULES.dayEnd - WEEK_RULES.dayStart - 60 ? "too_long" : people.every((t) => t && week.days.every((day) => b.away(t, day))) ? "technician_away" : "no_capacity" }); continue; }
    b.put(best.technician, best.day, best.slot.start, best.slot.end, o.siteId);
    const at = dayMs(best.day, best.slot.start, zone);
    placed.push({ orderId: o.id, day: best.day, at, technician: best.technician, travelMinutes: best.near, reasons: why(o, week, at, best.same, best.near) });
  }
  return { week, placed, left };
}

/**
 * Lays out the days and technicians the owner chose, by the same rules. Every pick must be one of
 * the plannable orders, on a working day of that week, and fit that technician's day.
 * @param picks `[{ orderId, day, technician }]`
 * @returns `{ ok, placed: [{ orderId, day, at, technician, reasons }], problems: [{ orderId, code }] }`
 */
export function layOutWeek({ now = Date.now(), orders = [], existing = [], technicians = [], picks = [], travel = flat, off = () => null, zone } = {}) {
  const week = comingWeek(now, zone), b = board(week, existing, travel, off, zone), byId = new Map(orders.map((o) => [o.id, o])), seen = new Set();
  const placed = [], problems = [], choice = new Map();
  for (const p of Array.isArray(picks) ? picks : []) {
    const id = p?.orderId, o = byId.get(id), technician = String(p?.technician ?? "");
    if (!o) problems.push({ orderId: String(id ?? ""), code: "not_plannable" });
    else if (seen.has(id)) problems.push({ orderId: id, code: "duplicate" });
    else if (!week.days.includes(p.day)) problems.push({ orderId: id, code: "not_a_working_day" });
    else if (technician ? !technicians.includes(technician) && technician !== o.technician : technicians.length > 0) problems.push({ orderId: id, code: "unknown_technician" });
    else choice.set(id, { day: p.day, technician });
    if (o) seen.add(id);
  }
  for (const o of ordered(orders.filter((x) => choice.has(x.id)))) {
    const { day, technician } = choice.get(o.id), same = b.sameSite(technician, day, o.siteId), near = b.nearest(technician, day, o.siteId), slot = b.fit(technician, day, o.durationMinutes || 60, o.siteId);
    if (!slot) { problems.push({ orderId: o.id, code: off(technician, day) ? "away" : "no_capacity" }); continue; }
    b.put(technician, day, slot.start, slot.end, o.siteId);
    const at = dayMs(day, slot.start, zone);
    placed.push({ orderId: o.id, day, at, technician, travelMinutes: near, reasons: why(o, week, at, same, near) });
  }
  return { ok: !problems.length && placed.length > 0, placed, problems };
}
