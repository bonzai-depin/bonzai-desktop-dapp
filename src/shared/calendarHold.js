/**
 * What the team's calendar is asked to hold for one planned visit, and the three requests that keep it there.
 * Fixed rules, no model. The event says where and when the team goes and for whom; it invites nobody and notifies
 * nobody (no attendee, `sendUpdates=none`): a client hears of a visit by the message the owner approved, never by a
 * calendar. The event's identifier is chosen here, so a request asked twice writes one event.
 */
export const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
export const HOLD_STATUSES = Object.freeze(["held", "failed", "released"]);
/** A failed write is tried again with the team's next change, no sooner than this. */
export const HOLD_RETRY_MS = 15 * 60000;
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The calendar an instruction names: the account's own ("primary") unless the owner wrote another. */
export function calendarName(value) {
  const id = String(value ?? "").trim() || "primary";
  if (id.length > 200 || /[\s/?#\\]/.test(id)) throw new Error("Calendar not recognised.");
  return id;
}

/** The event for a visit: number and subject, the site and its address, the client and the technician, the slot. */
export function visitEvent(visit = {}) {
  const start = Number(visit.scheduledAt);
  if (!Number.isFinite(start) || start <= 0) throw new Error("A visit needs its slot.");
  const minutes = Math.min(Math.max(Math.round(Number(visit.durationMinutes) || 60), 15), 24 * 60);
  return {
    summary: text([visit.number, visit.title].filter(Boolean).join(" · "), 250),
    location: text([visit.siteName, visit.address, visit.commune].filter(Boolean).join(", "), 250),
    description: [text(visit.clientName, 120), text(visit.technician, 120)].filter(Boolean).join("\n"),
    start: { dateTime: new Date(start).toISOString() },
    end: { dateTime: new Date(start + minutes * 60000).toISOString() },
  };
}

/** One request to the calendar: `insert` a visit, `patch` the one it holds, `delete` it. */
export function holdRequest(action, { calendarId, eventId, event } = {}) {
  // Base32hex, as the calendar requires of an identifier a client chooses.
  if (!/^[0-9a-v]{5,1024}$/.test(String(eventId || ""))) throw new Error("Event not recognised.");
  const events = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarName(calendarId))}/events`, quiet = "?sendUpdates=none";
  const json = { "Content-Type": "application/json" };
  if (action === "insert") return { url: events + quiet, method: "POST", headers: json, body: JSON.stringify({ id: eventId, ...event }) };
  if (action === "patch") return { url: `${events}/${eventId}${quiet}`, method: "PATCH", headers: json, body: JSON.stringify(event) };
  if (action === "delete") return { url: `${events}/${eventId}${quiet}`, method: "DELETE" };
  throw new Error("Unknown calendar request.");
}
