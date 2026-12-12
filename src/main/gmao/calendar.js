import * as gmao from "../db/repos/gmao.js";
import * as calendar from "../db/repos/gmaoCalendar.js";
import { holdRequest } from "../../shared/calendarHold.js";

/**
 * Writes the team's planned visits in its connected calendar, under the owner's standing instruction
 * (repos/gmaoCalendar.js), after each change to the team's work. One pass a team at a time. The event's identifier
 * is the work order's, so a write that is asked twice, or whose answer was lost, ends as one event: an insert the
 * calendar already has is followed by an update. A failure stays on the hold with its reason, is said in the
 * brief, and is tried again later; nothing here retries by itself.
 */
const publicError = (err) => (err?.status ? `The calendar refused the request (HTTP ${err.status}).` : err?.notSent ? "The calendar could not be reached." : "The connection to the calendar was interrupted.");
export function createCalendarService({ request }) {
  const running = new Set();
  async function holdVisits(companyId, { now = Date.now() } = {}) {
    const out = { held: 0, released: 0, failed: 0 };
    if (running.has(companyId)) return out;
    running.add(companyId);
    try {
      for (const job of calendar.due(companyId, now)) {
        const base = { companyId, connectorId: job.link.connectorId, connectorKind: "google_calendar", accountIdentifier: job.link.account || "" };
        const ask = (action) => request({ ...base, ...holdRequest(action, { calendarId: job.link.calendarId, eventId: job.eventId, event: job.event }), idempotencyKey: `calendar-${action}-${job.eventId}-${job.version || "release"}` });
        let result;
        try {
          if (job.action === "release") {
            // An event a person already removed from the calendar is released all the same.
            try { result = await ask("delete"); } catch (err) { if (![404, 410].includes(err?.status)) throw err; result = { status: err.status }; }
          } else if (job.known) result = await ask("patch");
          else {
            // The calendar already has this identifier: an earlier insert reached it. The visit is brought up to date.
            try { result = await ask("insert"); } catch (err) { if (err?.status !== 409) throw err; result = await ask("patch"); }
          }
        } catch (err) {
          calendar.record(companyId, job, { ok: false, httpStatus: err?.status ?? null, error: publicError(err) }, now);
          out.failed++;
          continue;
        }
        calendar.record(companyId, job, { ok: true, httpStatus: result?.status ?? null, standIn: !!result?.standIn }, now);
        const stood = result?.standIn ? { standIn: true } : {};
        if (job.action === "release") {
          gmao.addEvent(companyId, job.workOrderId, { eventType: "calendar_released", evidence: { eventId: job.eventId, calendarId: job.link.calendarId, ...stood } });
          out.released++;
        } else {
          gmao.addEvent(companyId, job.workOrderId, { eventType: job.moved ? "calendar_moved" : job.known ? "calendar_updated" : "calendar_held", evidence: { eventId: job.eventId, calendarId: job.link.calendarId, startsAt: job.startsAt, endsAt: job.endsAt, ...stood } });
          out.held++;
        }
      }
    } finally {
      running.delete(companyId);
    }
    return out;
  }
  return { holdVisits };
}
