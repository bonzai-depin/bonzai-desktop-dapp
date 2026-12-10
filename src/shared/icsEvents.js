/**
 * The events of an iCalendar file (RFC 5545), read on this device: summary, start, end, location, organizer and
 * attendees. Folded lines are unfolded. A date-only start is that day at noon UTC. A UTC time is read as UTC;
 * any other time is read as this device's local wall time, which is how the owner's own calendar export
 * writes the owner's own zone (no zone database is shipped for the others).
 */
const unfold = (text) => String(text || "").replace(/\r?\n[ \t]/g, "");
const unescape = (v) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();

function when(name, value) {
  const params = name.split(";").slice(1);
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return 0;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined) return Date.UTC(+y, +mo - 1, +d, 12);
  if (z || params.some((p) => /^TZID=(?:UTC|Etc\/UTC|GMT)$/i.test(p))) return Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0));
  return new Date(+y, +mo - 1, +d, +h, +mi, +(s || 0)).getTime();
}

export function icsEvents(text) {
  const events = [];
  let event = null;
  for (const line of unfold(text).split(/\r?\n/)) {
    if (/^BEGIN:VEVENT$/i.test(line)) { event = { attendees: [] }; continue; }
    if (/^END:VEVENT$/i.test(line)) { if (event?.start) events.push(event); event = null; continue; }
    if (!event) continue;
    const at = line.indexOf(":");
    if (at < 1) continue;
    const name = line.slice(0, at), value = line.slice(at + 1), key = name.split(";")[0].toUpperCase();
    const cn = name.match(/;CN="?([^";:]+)"?/i)?.[1];
    if (key === "UID") event.uid = value.trim();
    else if (key === "SUMMARY") event.summary = unescape(value);
    else if (key === "LOCATION") event.location = unescape(value);
    else if (key === "DESCRIPTION") event.description = unescape(value).slice(0, 2000);
    else if (key === "DTSTART") event.start = when(name, value.trim());
    else if (key === "DTEND") event.end = when(name, value.trim());
    else if (key === "STATUS") event.status = value.trim().toUpperCase();
    else if (key === "ORGANIZER") event.organizer = cn || value.replace(/^mailto:/i, "").trim();
    else if (key === "ATTENDEE") event.attendees.push(cn || value.replace(/^mailto:/i, "").trim());
  }
  return events;
}
