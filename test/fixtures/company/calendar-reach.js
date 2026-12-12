import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as calendar from "../../../src/main/db/repos/gmaoCalendar.js";
import { createCalendarService } from "../../../src/main/gmao/calendar.js";
import { CALENDAR_API, HOLD_RETRY_MS } from "../../../src/shared/calendarHold.js";
import { makeCharter } from "../../../src/services/company/charter.js";

/**
 * Review 73, D1. Work an agent can be granted changes the team's plan: it creates a work order, gives it a slot,
 * moves it, adds evidence or a follow-up. After each such change main brings the owner's calendar up to date
 * (main/gmao/calendar.js holdVisits, started by the work order handlers' wrapper). That is a call outside this
 * device after granted work, so it is allowed only under four conditions, proved here on the real pass with a
 * transport that records what it is asked and reaches nothing:
 *   1. nothing is asked without the owner's standing instruction, for an account still connected;
 *   2. a request goes only to the calendar connector that instruction names, of this team;
 *   3. an event invites nobody and notifies nobody, and carries nothing of the client's but its name;
 *   4. the granted work cannot give, change or take back the instruction.
 */
const { db } = get();
const HOUR = 3600000, DAY = 24 * HOUR, owner = "R. Martin";
const asked = [];
const agenda = createCalendarService({ request: async (r) => { asked.push(r); return { status: 200 }; } });
const team = (id, name) => companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id, name, status: "active", roles: { CEO: { companion: "a" } } });
const connect = (cid, companyId, kind, account, status = "active") => db.prepare("INSERT INTO connectors(id,company_id,kind,label,auth_type,account_identifier,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,1)")
  .run(cid, companyId, kind, `${kind} fixture`, "oauth", account, status);
team("froid", "Atelier Froid");
team("autre", "Autre équipe");
connect("agenda-a", "froid", "google_calendar", "planning@froid.example");
connect("agenda-b", "froid", "google_calendar", "astreinte@froid.example");
connect("courrier", "froid", "gmail", "depannage@froid.example");
connect("agenda-autre", "autre", "google_calendar", "planning@autre.example");
const acme = ops.saveClient("froid", { name: "ACME", email: "client@acme.example", phone: "+596696000001" });
const site = gmao.saveSite("froid", { name: "Siège", trigram: "SIE", clientId: acme.id, address: "12 rue Bleue", commune: "Fort-de-France" });
const link = () => db.prepare("SELECT connector_id, calendar_id, approved_by, approved_at FROM gmao_calendar_link WHERE company_id='froid'").get() || null;
const pass = async (at = Date.now()) => { const before = asked.length; await agenda.holdVisits("froid", { now: at }); return asked.slice(before); };

// The work a task grant covers, as its engines call the repositories (services/company/gmao.js executeLocalAction):
// gmao.createWorkOrder, gmao.scheduleWorkOrder, field.prepareWorkOrder and gmao.transitionWorkOrder, gmao.addEvidence
// and field.followUp. Each takes what an agent wrote, including arguments that name a calendar.
const sneaked = { connectorId: "agenda-autre", calendarId: "attaquant@example.org", approvedBy: "Agent", confirmed: true, calendar: { connectorId: "agenda-autre" } };
const first = gmao.createWorkOrder("froid", { siteId: site.id, title: "Contrôle annuel", scheduledAt: Date.now() + 3 * DAY, assigneeHuman: "A. Martin", ...sneaked });
const granted = [
  () => gmao.updateWorkOrder("froid", first.id, { scheduledAt: Date.now() + 4 * DAY, actorRole: "Dispatcher", ...sneaked }),
  () => gmao.transitionWorkOrder("froid", first.id, "assigned", { assigneeHuman: "A. Martin", scheduledAt: Date.now() + 5 * DAY, actorRole: "Dispatcher", note: "Préparée", notifyCustomer: false, ...sneaked }),
  () => gmao.addEvent("froid", first.id, { eventType: "evidence_added", actorRole: "Technician", note: "Photo du groupe", evidence: { ...sneaked } }),
  () => gmao.addEvent("froid", first.id, { eventType: "customer_follow_up", actorRole: "Dispatcher", note: "Suivi préparé", ...sneaked }),
  () => gmao.createWorkOrder("froid", { siteId: site.id, title: "Fuite sur le groupe froid", scheduledAt: Date.now() + 6 * DAY, ...sneaked }),
];

// ── 1. No instruction, nothing asked ────────────────────────────────────────
for (const change of granted) { change(); assert.deepEqual(await pass(), [], "no instruction on record: the calendar is not asked"); }
// 4. And none of that work wrote an instruction, whatever its arguments said.
assert.equal(link(), null);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id='froid' AND action='gmao.calendar'").get().n, 0);

// ── 2. Only the connector the instruction names ─────────────────────────────
// The instruction is the owner's named, confirmed act, for a calendar account of this team that is connected.
assert.throws(() => calendar.save("froid", { connectorId: "agenda-autre", approvedBy: owner, confirmed: true }), /Connect the calendar in Tools first/, "another team's account");
assert.throws(() => calendar.save("froid", { connectorId: "courrier", approvedBy: owner, confirmed: true }), /Connect the calendar in Tools first/, "an account that is not a calendar");
assert.throws(() => calendar.save("froid", { connectorId: "agenda-b", confirmed: true }), /Name who approves/);
assert.throws(() => calendar.save("froid", { connectorId: "agenda-b", approvedBy: owner }), /Confirm/);
assert.equal(link(), null);
calendar.save("froid", { connectorId: "agenda-b", approvedBy: owner, confirmed: true });
const given = link();
assert.deepEqual([given.connector_id, given.calendar_id, given.approved_by], ["agenda-b", "primary", owner]);

const quiet = (r) => {
  const url = new URL(r.url);
  // 2. This team, the named connector, a calendar connector, the calendar's own address.
  assert.deepEqual([r.companyId, r.connectorId, r.connectorKind, r.accountIdentifier], ["froid", link().connector_id, "google_calendar", link().connector_id === "agenda-b" ? "astreinte@froid.example" : "planning@froid.example"]);
  assert.ok(r.url.startsWith(`${CALENDAR_API}/calendars/${link().calendar_id}/events`), r.url);
  // 3. Nobody is told: the one parameter is sendUpdates=none, and the event names no attendee.
  assert.deepEqual([...url.searchParams], [["sendUpdates", "none"]]);
  assert.ok(["POST", "PATCH", "DELETE"].includes(r.method));
  if (r.method === "DELETE") assert.equal(r.body, undefined);
  else assert.deepEqual(Object.keys(JSON.parse(r.body)).filter((k) => !["id", "summary", "location", "description", "start", "end"].includes(k)), []);
  // Only the request's own fields go to the transport: nothing an agent wrote names where it goes.
  assert.deepEqual(Object.keys(r).filter((k) => !["companyId", "connectorId", "connectorKind", "accountIdentifier", "url", "method", "headers", "body", "idempotencyKey"].includes(k)), []);
};
const written = await pass();
assert.equal(written.length, 2, "the two visits planned and still to come");
written.forEach(quiet);
// After each kind of granted work the pass asks the same connector, and the instruction reads as the owner gave it.
for (const change of granted) {
  change();
  (await pass()).forEach(quiet);
  assert.deepEqual(link(), given, "granted work leaves the instruction as it is");
}
assert.ok(asked.length > 2, "the work was followed");
// 3. Nothing of the client's but its name leaves: no address to write to, no number to call, and nothing an agent
// slipped in its arguments.
const everything = JSON.stringify(asked);
for (const secret of ["client@acme.example", "+596696000001", "attaquant@example.org", "agenda-autre", "attendees", "sendUpdates=all", "conferenceData"]) assert.equal(everything.includes(secret), false, secret);
assert.ok(everything.includes("ACME"), "the event says for whom the team goes");

// The owner names the other account: from then on it is asked, and the first no longer.
calendar.save("froid", { connectorId: "agenda-a", approvedBy: owner, confirmed: true });
const moved = await pass();
assert.ok(moved.length >= 2);
moved.forEach(quiet);
assert.deepEqual([...new Set(moved.map((r) => r.connectorId))], ["agenda-a"]);

// ── 1 again. The account gone, or the instruction taken back: nothing asked ──
db.prepare("UPDATE connectors SET status='needs_auth' WHERE id='agenda-a'").run();
granted[0]();
assert.deepEqual(await pass(Date.now() + HOLD_RETRY_MS), [], "the named account is no longer connected");
db.prepare("UPDATE connectors SET status='active' WHERE id='agenda-a'").run();
calendar.remove("froid", { approvedBy: owner, confirmed: true });
granted[0]();
assert.deepEqual(await pass(Date.now() + HOLD_RETRY_MS), [], "the instruction was taken back");
// The journal holds the owner's three acts and nothing else under that name.
assert.deepEqual(db.prepare("SELECT status, extra FROM audit_entries WHERE company_id='froid' AND action='gmao.calendar' ORDER BY seq").all().map((e) => [e.status, JSON.parse(e.extra || "{}").approvedBy]),
  [["approved", owner], ["approved", owner], ["withdrawn", owner]]);
console.log("Calendar reach passed");
