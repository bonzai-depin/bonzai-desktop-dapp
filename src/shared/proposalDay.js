/**
 * The day an owner sets on a proposal (a sales follow-up day, a maintenance slot) is today or a later day, and within
 * a year. Main refuses any other (teamStanding.decide, gmaoActions.decide, gmaoNotices.decideDriftSlot), whether or
 * not the owner changed the day, and the approval card keeps Allow off for it, from this one rule (review 25): a day
 * the card lets through is a day main accepts.
 *
 * Review 28, item 8: days are calendar dates in the company's time zone, not instants. A follow-up day saved at local
 * noon stayed "to come" only until noon; today is now valid all day, and a year ahead is 366 calendar days.
 *
 * Review 30, item 14: a slot is an instant, a visit at a time, so it is still to come or it is refused (slotProblem):
 * a visit at 9:00 is no remedy at 15:00 the same day. Days and slots are read in the contract's time zone where the
 * work order has one, else in the company's (its charter's experience.timezone), else UTC: never the device's, which
 * main and the card could each read differently. Main sends the zone with each proposal, and both apply it.
 */
export const DAY_MS = 86400000;
export const LATEST_DAYS = 366;
// The span a Date can hold (ECMAScript): a figure past it is no day at all.
const MAX_MS = 8.64e15;

/** The zone named, when it is a time zone Intl knows, else "". */
export function validZone(value) {
  const zone = String(value || "").trim();
  if (!zone || zone.length > 64) return "";
  try { return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone; } catch { return ""; }
}
/** The first valid zone among those named, most specific first (the contract's, then the company's), else UTC. */
export const zoneOf = (...zones) => zones.map(validZone).find(Boolean) || "UTC";

const FORMATS = new Map();
/** The calendar date of an instant in a time zone, as a count of days since 1970-01-01. */
export function calendarDay(ms, timeZone = "UTC") {
  timeZone = zoneOf(timeZone);
  let format = FORMATS.get(timeZone);
  if (!format) FORMATS.set(timeZone, (format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", era: "short" })));
  const part = Object.fromEntries(format.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const year = part.era === "BC" ? 1 - Number(part.year) : Number(part.year);
  const day = new Date(Date.UTC(2000, Number(part.month) - 1, Number(part.day)));
  day.setUTCFullYear(year);
  return Math.round(day.getTime() / DAY_MS);
}

/** What is wrong with a day, as the card's missing code: "date" (none, or before today), "far" (past a year), or null. */
export function dayProblem(ms, now = Date.now(), timeZone = "UTC") {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return "date";
  if (Math.abs(ms) > MAX_MS) return ms > now ? "far" : "date";
  const day = calendarDay(ms, timeZone), today = calendarDay(now, timeZone);
  if (day < today) return "date";
  if (day > today + LATEST_DAYS) return "far";
  return null;
}

/** What is wrong with a slot, as the card's missing code: "date" (none), "slotPast" (not after now), "far", or null. */
export function slotProblem(ms, now = Date.now(), timeZone = "UTC") {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return "date";
  if (ms <= now) return "slotPast";
  return dayProblem(ms, now, timeZone);
}
