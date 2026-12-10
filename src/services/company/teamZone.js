/**
 * A team keeps its time zone in its charter (review 32, MEDIUM-LOW 3). Its days and slots are read in that zone, by main
 * and by the approval card, so it is written where the owner sees it, in the team's settings: the zone the team names,
 * else this device's, when the team is formed or first opened. Never a silent UTC: "UTC" is kept only when the device
 * names no zone, and then it is written too.
 */
import { validZone, deviceZone } from "../../shared/proposalDay.js";

/** The charter with the zone it keeps: its own when it names a real one, else `device`'s, else "UTC". */
export function withZone(charter = {}, device = deviceZone()) {
  return { ...charter, experience: { ...(charter.experience || {}), timezone: validZone(charter.experience?.timezone) || validZone(device) || "UTC" } };
}

/**
 * What opening a team writes: null when it keeps a real zone, or is a demo shown as it is; otherwise the charter with
 * the device's zone and the line its trail keeps, naming a name that was no zone.
 */
export function zoneToKeep(charter, device = deviceZone()) {
  if (!charter || charter.demoRun || validZone(charter.experience?.timezone)) return null;
  const next = withZone(charter, device), was = charter.experience?.timezone;
  const note = was
    ? `"${was}" names no time zone: the team now keeps ${next.experience.timezone}, this device's`
    : `the team now keeps the time zone ${next.experience.timezone}, this device's`;
  return { charter: next, note };
}
