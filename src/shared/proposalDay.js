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
 *
 * Review 32, MEDIUM-LOW 3: a team keeps its zone in its charter, the device's written there when it is formed or
 * first opened, and a contract that names UTC is read in UTC. A date the owner picks is sent as the calendar date
 * itself, "YYYY-MM-DD", never as an instant taken on the device: main keeps it as noon of that date in the company's
 * zone (noonOf), and a day field shows a kept day in that zone (dateIn).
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

/** The zone of this device, when Intl names one: what a team that keeps none is given, and says it keeps. */
export const deviceZone = () => validZone(Intl.DateTimeFormat().resolvedOptions().timeZone);

const utcOf = (year, month, day, hour = 0, minute = 0) => {
  const t = new Date(Date.UTC(2000, month - 1, day, hour, minute));
  t.setUTCFullYear(year);
  return t.getTime();
};
const CLOCKS = new Map();
/** The wall clock of an instant in a time zone: its date, hour and minute. */
function clockIn(ms, timeZone) {
  let format = CLOCKS.get(timeZone);
  if (!format) CLOCKS.set(timeZone, (format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23", era: "short" })));
  const part = Object.fromEntries(format.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { year: part.era === "BC" ? 1 - Number(part.year) : Number(part.year), month: Number(part.month), day: Number(part.day), hour: Number(part.hour), minute: Number(part.minute) };
}
/** A calendar date written "YYYY-MM-DD", as a count of days since 1970-01-01; NaN when it names no real date. */
export function dateDay(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof date === "string" ? date : "");
  if (!m) return NaN;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])], ms = utcOf(year, month, day), back = new Date(ms);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day ? Math.round(ms / DAY_MS) : NaN;
}
/** The calendar date of an instant in a time zone, written "YYYY-MM-DD": what a date field shows for a kept day. */
export function dateIn(ms, timeZone = "UTC") {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) return "";
  const c = clockIn(ms, zoneOf(timeZone)), two = (n) => String(n).padStart(2, "0");
  return c.year < 1 || c.year > 9999 ? "" : `${String(c.year).padStart(4, "0")}-${two(c.month)}-${two(c.day)}`;
}
/**
 * The calendar date of an instant in a time zone, in the reader's words: the day a date field shows (`dateIn`), said.
 * "" for no date. A day kept at noon in the team's zone is another date on a device far from it, so a list worded on
 * the device's clock disagreed with the form it opens (review 37): both now read the one day, in the one zone.
 */
export function dayWords(ms, locale, timeZone = "UTC", options = {}) {
  const date = dateIn(ms, timeZone);
  if (!date) return "";
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(utcOf(year, month, day)));
}
/** The instant a wall clock (a day count and the minutes into that day) names in a time zone. */
function instantOf(day, minutes, timeZone) {
  const wanted = day * DAY_MS + minutes * 60000;
  // How far the zone's clock is ahead of UTC at an instant.
  const ahead = (ms) => { const c = clockIn(ms, timeZone); return utcOf(c.year, c.month, c.day, c.hour, c.minute) - ms; };
  // The zone's offset at that moment, read twice so a change of offset that day is met.
  let ms = wanted;
  for (let i = 0; i < 2; i++) ms = wanted - ahead(ms);
  // A clock the zone skips (02:30 on the night its clocks go forward) names no instant: reading it this way gave
  // 03:30 east of Greenwich and 01:30 west of it. It is read on the offset in force the day before, which keeps it
  // as far past the change as it was written past the start of the missing hour: 03:30 everywhere (review 37).
  if (ms + ahead(ms) !== wanted) ms = wanted - ahead(wanted - DAY_MS);
  return ms;
}
/** Noon of a calendar date in a time zone, as an instant: the day kept for a date the owner chose. NaN for no date. */
export function noonOf(date, timeZone = "UTC") {
  const day = dateDay(date);
  return Number.isFinite(day) ? instantOf(day, 12 * 60, zoneOf(timeZone)) : NaN;
}
/**
 * The instant a kept calendar day begins in a time zone. A day a person typed is kept as its midnight in UTC (a
 * contract's first and last days, a plan's due day): it begins when that date does where the sites are, not at UTC
 * midnight, which is 20:00 the evening before in Fort-de-France and 13:00 the same day in Auckland. NaN for none.
 */
export function dayStartIn(ms, timeZone = "UTC") {
  return Number.isFinite(ms) ? instantOf(calendarDay(ms, "UTC"), 0, zoneOf(timeZone)) : NaN;
}

/**
 * Review 34, item 4. A slot is a time on the contract's clock: the technician keeps 09:00 where the site is, wherever
 * the owner reads it. A slot field shows that clock (clockAt) and what the owner types is read on it (instantAt),
 * never on the device's, which showed and sent another hour to an owner away from the contract.
 */
/** The wall clock of an instant in a time zone, written "YYYY-MM-DDTHH:MM": what a slot field shows. "" for none. */
export function clockAt(ms, timeZone = "UTC") {
  const date = dateIn(ms, timeZone);
  if (!date) return "";
  const c = clockIn(ms, zoneOf(timeZone)), two = (n) => String(n).padStart(2, "0");
  return `${date}T${two(c.hour)}:${two(c.minute)}`;
}
/** The instant of a wall clock "YYYY-MM-DDTHH:MM" in a time zone: the slot kept for a time the owner chose. NaN for none. */
export function instantAt(clock, timeZone = "UTC") {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(typeof clock === "string" ? clock : "");
  const day = m ? dateDay(m[1]) : NaN, hour = Number(m?.[2]), minute = Number(m?.[3]);
  return Number.isFinite(day) && hour < 24 && minute < 60 ? instantOf(day, hour * 60 + minute, zoneOf(timeZone)) : NaN;
}
/**
 * Review 37, item 12. A clock its zone never shows: 02:30 on the night the clocks go forward to 03:00. The slot is
 * kept past the change (instantOf), and the owner who typed it is told, instead of finding another hour booked:
 * what was asked and what is kept, each "YYYY-MM-DDTHH:MM", and the instant kept. null for a clock the zone shows.
 */
export function skippedClock(clock, timeZone = "UTC") {
  const ms = instantAt(clock, timeZone), kept = clockAt(ms, timeZone), asked = String(clock).slice(0, 16);
  return kept && kept !== asked ? { asked, kept, ms } : null;
}
/** A wall clock "YYYY-MM-DDTHH:MM" in the reader's words, as it is written: no zone moves it. "" for none. */
export function clockWords(clock, locale, options = shortTime(locale)) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(typeof clock === "string" ? clock : "");
  if (!m || !Number.isFinite(dateDay(`${m[1]}-${m[2]}-${m[3]}`)) || Number(m[4]) > 23 || Number(m[5]) > 59) return "";
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(utcOf(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))));
}
/** The zone a slot is read in: the one sent with it, else this device's. */
export const slotZone = (timeZone) => validZone(timeZone) || deviceZone() || "UTC";
const ZONE_NAMES = new Map();
/**
 * A zone as its owner reads it: the time of a place, in the reader's language ("heure de l’Atlantique", "Atlantic
 * Time"), never the identifier programs keep ("America/Martinique"), which reads as a path and breaks at its slash
 * (review 64, D1). The name is Intl's own generic long name for the zone, so it is the one the reader's system uses.
 * UTC is "UTC" in every language. Where Intl has no name (an engine without generic names), the place the identifier
 * ends on is said, in words: "St Johns". "" for what names no zone.
 */
export function zoneName(timeZone, locale) {
  const zone = validZone(timeZone);
  if (!zone) return "";
  if (zone === "UTC") return "UTC";
  const key = `${locale || ""}|${zone}`;
  if (ZONE_NAMES.has(key)) return ZONE_NAMES.get(key);
  let name = "";
  try { name = new Intl.DateTimeFormat(locale || undefined, { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value || ""; } catch { name = ""; }
  // An identifier given back as it was sent is no name.
  if (!name.trim() || name === zone) name = zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ");
  ZONE_NAMES.set(key, (name = name.trim()));
  return name;
}
/** A zone as it is said beside a time (`zoneName`), or "" when the device reads the same zone and the time needs no name. */
export const zoneNote = (timeZone, locale) => { const zone = slotZone(timeZone); return zone === deviceZone() ? "" : zoneName(zone, locale); };
/** A zone as it is written after a field's label, " (heure de l’Atlantique)", or "" when the device reads the same. */
export const zoneSuffix = (timeZone, locale) => { const note = zoneNote(timeZone, locale); return note ? ` (${note})` : ""; };
/**
 * Review 66. The one zone the hours of a view are read on, when every record it shows is on the same: the view names
 * it once, in its header (`zoneNote`), and each hour stands alone. Named under every hour, the same few words filled
 * each card of a month's narrow day. null when the records are on different zones (each hour keeps its own name) and
 * when the view shows no hour.
 */
export function sharedZone(zones) {
  const seen = new Set(Array.from(zones, slotZone));
  return seen.size === 1 ? [...seen][0] : null;
}
const SHORT_HOURS = new Map();
/**
 * Review 66. An hour and its minutes as the reader's language writes a short time, for Intl, beside a day's options:
 * "2:00 AM" in English and "02:00" in French. Asked as two digits everywhere, English read "02:00 AM", which no
 * clock shows; asked as a plain number everywhere, French read "2:00".
 */
export function shortTime(locale) {
  const key = locale || "";
  if (!SHORT_HOURS.has(key)) {
    let hour = "2-digit";
    try { hour = new Intl.DateTimeFormat(locale || undefined, { timeStyle: "short", timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2024, 0, 1, 6))).find((part) => part.type === "hour")?.value.length === 1 ? "numeric" : "2-digit"; } catch { hour = "2-digit"; }
    SHORT_HOURS.set(key, hour);
  }
  return { hour: SHORT_HOURS.get(key), minute: "2-digit" };
}
/**
 * Review 48. What a date-time field holds ("YYYY-MM-DDTHH:MM") as the instant to keep, read on its record's clock
 * (its contract's zone, else its company's, as main sends it), never the device's: a time typed in Auckland for a
 * site in Fort-de-France is the site's. null for none. A time written with its own offset (an ISO string, as a record
 * or another program gives it) is that instant.
 */
export function typedInstant(clock, timeZone = "UTC") {
  const text = typeof clock === "string" ? clock.trim() : "";
  const ms = /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? Date.parse(text) : instantAt(text, timeZone);
  return Number.isFinite(ms) ? ms : null;
}
/**
 * An instant in words on its zone's clock, named with the zone (`zoneName`) when the device reads another. null for what is no
 * instant (nothing, text, a number no calendar holds): the screen says the date is unknown, where wording it threw
 * "Invalid time value" and froze the line it was on, or read nothing as 1 January 1970 (review 37).
 * `named` false leaves the zone unsaid: for a line of a view whose header names it once (`sharedZone`).
 */
export function slotWords(ms, locale, timeZone, options = { dateStyle: "medium", timeStyle: "short" }, named = true) {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) return null;
  const words = new Intl.DateTimeFormat(locale, { ...options, timeZone: slotZone(timeZone) }).format(new Date(ms)), note = named ? zoneNote(timeZone, locale) : "";
  return note && (options.timeStyle || options.hour) ? `${words} (${note})` : words;
}

/**
 * What is wrong with a day, as the card's missing code: "date" (none, or before today), "far" (past a year), or null.
 * The day is an instant, read in the zone, or a calendar date "YYYY-MM-DD", which is that date wherever it is read.
 */
export function dayProblem(ms, now = Date.now(), timeZone = "UTC") {
  if (typeof ms === "string") {
    const day = dateDay(ms);
    if (!Number.isFinite(day) || !Number.isFinite(now)) return "date";
    const today = calendarDay(now, timeZone);
    return day < today ? "date" : day > today + LATEST_DAYS ? "far" : null;
  }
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
