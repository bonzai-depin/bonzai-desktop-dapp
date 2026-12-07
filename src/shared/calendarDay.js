/**
 * A day a person typed (needed by, promised, delivery note, due date, signature) is a calendar day:
 * it is stored and compared as "YYYY-MM-DD" in the device's zone, never as an instant. An instant
 * (a tender's deadline, the time printed on a platform's receipt) is typed in local time, stored in
 * UTC and shown back in local time. Comparing days as text keeps a request needed on 3 December
 * and received on 3 December at 09:00 on time in every zone.
 */
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
/** Whether a value is a calendar day that exists. */
export function isDay(value) {
  const m = typeof value === "string" ? value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}
/** The day of an instant, where the device is. */
export function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/**
 * The calendar day a stored value stands for, or null. A day is kept as it is. A number that is
 * exactly midnight UTC is what a date field stored before days were kept as days: its day is the
 * UTC one, whatever the zone it is read in. Any other number is an instant, and its day is local.
 */
export function dayOf(value) {
  if (isDay(value)) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return dayOf(Date.parse(value));
  const n = Number(value);
  if (value == null || value === "" || !Number.isFinite(n) || n <= 0) return null;
  return n % DAY === 0 ? new Date(n).toISOString().slice(0, 10) : localDay(n);
}
/** Noon of a day, local: the instant to hand to code that sorts or displays by time. */
export function dayNoon(day) {
  if (!isDay(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}
/** The day `n` calendar days after `day`. */
export function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d + n, 12).getTime());
}
/** The day `n` calendar months after `day`; the 31st of a shorter month falls on its last day. */
export function addMonths(day, n) {
  const [y, m, d] = day.split("-").map(Number), last = new Date(y, m - 1 + n + 1, 0, 12).getDate();
  return localDay(new Date(y, m - 1 + n, Math.min(d, last), 12).getTime());
}
/** Whole calendar days from `a` to `b` (negative when `b` is before `a`). */
export const daysBetween = (a, b) => Math.round((dayNoon(b) - dayNoon(a)) / DAY);
/** A typed local date and time ("2026-12-10T11:00", as a datetime-local field gives it) as its instant; null when it is none. */
export function instantOf(local) {
  const m = String(local ?? "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
  return Number.isFinite(t) ? t : null;
}
/** An instant as the value of a datetime-local field, in the device's zone. */
export function localInput(ms) {
  if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) return "";
  const d = new Date(Number(ms));
  return `${localDay(d.getTime())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
