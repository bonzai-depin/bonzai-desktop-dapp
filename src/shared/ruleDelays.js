/**
 * The delay of a standing instruction, counted on the calendar. `params.days` is a whole number of
 * days; with `params.working` they are Monday to Friday. Public holidays are not known to the
 * application: the screen says so wherever a rule counts working days.
 */
const DAY = 86400000;
function step(params, from, direction) {
  if (!params?.working) return from + direction * params.days * DAY;
  const d = new Date(from);
  for (let left = params.days; left > 0; ) {
    d.setDate(d.getDate() + direction);
    if (d.getDay() % 6) left--;
  }
  return d.getTime();
}
/** The instant the rule's delay ends, counted from `from`. */
export const delayAfter = (params, from) => step(params, from, 1);
/** The instant before which something is older than the rule's delay at `now`. */
export const delayBefore = (params, now) => step(params, now, -1);
/** Whether a record's amount is one the rule speaks of. A record with no amount is outside any amount condition. */
export const amountCovered = (params, cents) =>
  (params?.minCents == null || (Number.isSafeInteger(cents) && cents > params.minCents)) && (params?.maxCents == null || (Number.isSafeInteger(cents) && cents < params.maxCents));
