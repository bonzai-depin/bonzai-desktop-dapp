/**
 * Who was on duty while a contract deadline ran. A deadline counts every hour, nights and Sundays included; the team
 * does not work every hour. Its hours are the ones the owner entered (working days, opening and closing time, days
 * closed), read on the team's own clock; outside them the person on duty is whoever the owner entered on call for
 * that period. Nothing here guesses: until hours are entered a deadline is read as it always was, and outside the
 * hours with nobody entered on call the reading is "nobody on duty", never "met".
 */
import { clockAt, instantAt, zoneOf } from "./proposalDay.js";

const DAY = 86400000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const DUTY_LIMITS = Object.freeze({ closedDays: 366, windowDays: 400 });

const minutesOf = (clock) => {
  const m = /^(\d{2}):(\d{2})$/.exec(typeof clock === "string" ? clock : "");
  const minutes = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return m && Number(m[2]) < 60 && minutes <= 1440 ? minutes : null;
};
const realDay = (day) => DATE.test(day) && new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
const nextDay = (day) => new Date(Date.parse(`${day}T12:00:00Z`) + DAY).toISOString().slice(0, 10);
/** 1 Monday … 7 Sunday, for a calendar day "YYYY-MM-DD". */
export const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7;

/**
 * The team's hours as the owner typed them, checked: `{ days, opens, closes, closed }`. `days` are 1 Monday … 7
 * Sunday, `opens` and `closes` are "HH:MM" on the team's clock ("24:00" closes at midnight), `closed` lists the days
 * the team does not work though the week says it does (public holidays, a closure). Throws with a reason a person
 * can act on.
 */
export function normalizeHours(input = {}) {
  const days = [...new Set((Array.isArray(input.days) ? input.days : []).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  if (!days.length) throw new Error("Choose at least one working day.");
  const opens = minutesOf(input.opens), closes = minutesOf(input.closes);
  if (opens == null || closes == null || closes <= opens) throw new Error("Give an opening time and a later closing time.");
  const closed = [...new Set((Array.isArray(input.closed) ? input.closed : []).map(String))].filter(realDay).sort().slice(0, DUTY_LIMITS.closedDays);
  return { days, opens: input.opens, closes: input.closes, closed };
}

/**
 * The hours the team works between two instants, on its own clock: `[[start, end], …]`, clipped to the window.
 * A day is the team's day: 08:00 is 08:00 where the team is, whatever the season does to its offset.
 */
export function workingSpans(from, to, hours, zone) {
  if (!hours || !(to > from)) return [];
  const z = zoneOf(zone), out = [];
  const start = Math.max(from, to - DUTY_LIMITS.windowDays * DAY);
  // One day early: the team's day can begin on the eve of the instant's own UTC date.
  let day = clockAt(start - DAY, z).slice(0, 10);
  for (let i = 0; i < DUTY_LIMITS.windowDays + 3 && day; i++) {
    const opens = instantAt(`${day}T${hours.opens}`, z);
    if (opens >= to) break;
    const closes = hours.closes === "24:00" ? instantAt(`${nextDay(day)}T00:00`, z) : instantAt(`${day}T${hours.closes}`, z);
    if (hours.days.includes(weekdayOf(day)) && !(hours.closed || []).includes(day) && closes > start) out.push([Math.max(start, opens), Math.min(to, closes)]);
    day = nextDay(day);
  }
  return out;
}

/**
 * Who was on duty at any moment of a window: `{ team, onCall }` — the team when its hours cross the window, and the
 * names entered on call for a period that crosses it. A shift entered for one site covers that site only.
 */
export function dutyBetween(from, to, duty = {}, siteId = null) {
  const team = workingSpans(from, to, duty.hours, duty.zone).length > 0;
  const names = (duty.onCall || [])
    .filter((s) => s.status !== "cancelled" && s.startsAt < to && s.endsAt > from && (!s.siteId || s.siteId === siteId))
    .sort((a, b) => a.startsAt - b.startsAt)
    .map((s) => String(s.personName || "").trim())
    .filter(Boolean);
  return { team, onCall: [...new Set(names)] };
}

/**
 * One deadline read against who was on duty at the moment that decides it.
 *
 * Met: who was on duty when the work was done. Missed: who was on duty at the instant it fell due. Running: who is
 * on duty from now to the instant due — a deadline nobody is there to hold is said now, not once it has passed.
 * Work done in time outside the hours, with nobody entered on call, is therefore "nobody on duty" and not "met":
 * the record cannot say who held it until the owner enters the period.
 *
 * @param deadline `{ dueAt, doneAt, now, siteId }` — the instant due and the instant the work was done (null when
 *   it was not)
 * @param duty `{ hours, onCall, zone }` — the stored hours (null until entered), the rota, the team's clock
 * @returns null for no deadline, else `{ outcome: "met" | "missed" | "running", known, team, onCall, nobody }`;
 *   `known` is false until hours are entered, and `nobody` is never true with `team` or a name on call
 */
export function readDeadline({ dueAt, doneAt = null, now = Date.now(), siteId = null } = {}, duty = {}) {
  if (!(dueAt > 0)) return null;
  const done = doneAt > 0 ? doneAt : null;
  const outcome = done ? (done <= dueAt ? "met" : "missed") : now > dueAt ? "missed" : "running";
  if (!duty?.hours) return { outcome, known: false, team: false, onCall: [], nobody: false };
  const at = outcome === "met" ? done : dueAt;
  const who = outcome === "running" ? dutyBetween(now, Math.max(dueAt, now + 1), duty, siteId) : dutyBetween(at, at + 1, duty, siteId);
  return { outcome, known: true, ...who, nobody: !who.team && !who.onCall.length };
}

/**
 * The contract deadlines of a work order, each with its reading: the start of the intervention and the restoration,
 * where the contract sets one. A cancelled order has none.
 */
export function orderDeadlines(order, duty, now = Date.now()) {
  if (!order || order.status === "cancelled") return [];
  return [
    ["intervention", order.interventionDueAt, order.interventionStartedAt],
    ["restoration", order.restorationDueAt, order.restoredAt],
  ]
    .filter(([, dueAt]) => dueAt > 0)
    .map(([kind, dueAt, doneAt]) => ({ kind, dueAt, doneAt: doneAt > 0 ? doneAt : null, ...readDeadline({ dueAt, doneAt, now, siteId: order.siteId }, duty) }));
}
