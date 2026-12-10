/**
 * The day an owner sets on a proposal (a sales follow-up day, a maintenance slot) is today or a later day, and within
 * a year. Main refuses any other (teamStanding.decide, gmaoActions.decide, gmaoNotices.decideDriftSlot), whether or
 * not the owner changed the day, and the approval card keeps Allow off for it, from this one rule (review 25): a day
 * the card lets through is a day main accepts.
 *
 * Review 28, item 8: days are calendar dates in the company's time zone, not instants. A follow-up day saved at local
 * noon stayed "to come" only until noon; today is now valid all day, and a year ahead is 366 calendar days.
 */
export const DAY_MS = 86400000;
export const LATEST_DAYS = 366;
// The span a Date can hold (ECMAScript): a figure past it is no day at all.
const MAX_MS = 8.64e15;

/** The company's time zone: the device's, where the company runs, unless a caller names one. */
export function companyTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

const FORMATS = new Map();
/** The calendar date of an instant in a time zone, as a count of days since 1970-01-01. */
export function calendarDay(ms, timeZone = companyTimeZone()) {
  let format = FORMATS.get(timeZone);
  if (!format) FORMATS.set(timeZone, (format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", era: "short" })));
  const part = Object.fromEntries(format.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const year = part.era === "BC" ? 1 - Number(part.year) : Number(part.year);
  const day = new Date(Date.UTC(2000, Number(part.month) - 1, Number(part.day)));
  day.setUTCFullYear(year);
  return Math.round(day.getTime() / DAY_MS);
}

/** What is wrong with a day, as the card's missing code: "date" (none, or before today), "far" (past a year), or null. */
export function dayProblem(ms, now = Date.now(), timeZone = companyTimeZone()) {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return "date";
  if (Math.abs(ms) > MAX_MS) return ms > now ? "far" : "date";
  const day = calendarDay(ms, timeZone), today = calendarDay(now, timeZone);
  if (day < today) return "date";
  if (day > today + LATEST_DAYS) return "far";
  return null;
}
