/**
 * Where a visit can go, by fixed rules: working days are Monday to Friday, a visit starts at 09:00
 * local time, never today. A day that already takes the team to the same site is preferred; then
 * the earliest day, or the least loaded one when the work is not urgent. No model picks a date.
 */
const at = (base, offset, hour) => { const d = new Date(base); d.setDate(d.getDate() + offset); d.setHours(hour, 0, 0, 0); return d.getTime(); };
const working = (ms) => ![0, 6].includes(new Date(ms).getDay());
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

/**
 * @param visits   what is already planned: `[{ at, siteId }]`
 * @param deadline the last moment the visit may start, or null
 * @param prefer   "earliest" for a request someone is waiting on, "even" to spread planned work
 * @param fits     an extra rule a day must pass to count as in time
 * @returns `{ at, late, load, sameSite }` — `late` when no working day is left before the deadline
 */
export function proposeSlot({ now, notBefore = 0, deadline = null, visits = [], siteId = null, prefer = "earliest", hour = 9, horizonDays = 60, fits = () => true }) {
  const days = [];
  for (let i = 1; i <= horizonDays; i++) {
    const slot = at(now, i, hour);
    if (slot < notBefore || !working(slot)) continue;
    const today = visits.filter((v) => v.at && sameDay(v.at, slot));
    days.push({ at: slot, load: today.length, sameSite: siteId ? today.filter((v) => v.siteId === siteId).length : 0 });
  }
  if (!days.length) return null;
  const inTime = days.filter((d) => (deadline == null || d.at <= deadline) && fits(d.at));
  // Past its deadline, the only honest proposal is the first working day, said to be late.
  if (!inTime.length) return { ...days[0], late: true };
  const best = [...inTime].sort((a, b) => (b.sameSite > 0) - (a.sameSite > 0) || (prefer === "even" ? a.load - b.load : 0) || a.at - b.at)[0];
  return { ...best, late: false };
}
