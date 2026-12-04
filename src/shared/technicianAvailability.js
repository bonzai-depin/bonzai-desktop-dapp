/**
 * When a technician cannot be planned: dated absences and regular days off, as the owner entered
 * them. Nothing here guesses: a technician with no entry is available on every working day.
 */
export const ABSENCE_PARTS = Object.freeze(["day", "morning", "afternoon"]);
export const ABSENCE_LIMITS = Object.freeze({ rangeDays: 366, note: 200, perTeam: 500 });
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const fold = (v) => String(v ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
const real = (day) => DAY.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) && new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Checks what the owner typed. Throws with a reason a person can act on. */
export function normalizeAbsence(input = {}) {
  const technician = String(input.technician ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, 120);
  if (!technician) throw new Error("Name the technician.");
  const part = ABSENCE_PARTS.includes(input.part) ? input.part : "day", note = String(input.note ?? "").trim().slice(0, ABSENCE_LIMITS.note);
  if (input.kind === "weekly") {
    const weekday = Number(input.weekday);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 5) throw new Error("Choose a working day, Monday to Friday.");
    return { technician, kind: "weekly", weekday, fromDay: null, toDay: null, part, note };
  }
  const fromDay = String(input.fromDay ?? ""), toDay = String(input.toDay || input.fromDay || "");
  if (!real(fromDay) || !real(toDay) || toDay < fromDay) throw new Error("Give the first and last day of the absence.");
  if ((Date.parse(`${toDay}T12:00:00Z`) - Date.parse(`${fromDay}T12:00:00Z`)) / 86400000 > ABSENCE_LIMITS.rangeDays) throw new Error("An absence lasts at most a year.");
  return { technician, kind: "dates", weekday: null, fromDay, toDay, part, note };
}

/**
 * What a technician is away for on one day: null, "morning", "afternoon" or "day".
 * @param absences `[{ technician, kind, fromDay, toDay, weekday, part }]`
 */
export function offOn(absences, technician, day) {
  const who = fold(technician);
  if (!who) return null;
  let morning = false, afternoon = false;
  for (const a of absences) {
    if (fold(a.technician) !== who) continue;
    if (a.kind === "weekly" ? weekdayOf(day) !== a.weekday : !(a.fromDay <= day && day <= a.toDay)) continue;
    if (a.part !== "afternoon") morning = true;
    if (a.part !== "morning") afternoon = true;
  }
  return morning && afternoon ? "day" : morning ? "morning" : afternoon ? "afternoon" : null;
}
/** A lookup for the planning rules: `(technician, day) → null | part`. */
export const availability = (absences = []) => (technician, day) => offOn(absences, technician, day);
