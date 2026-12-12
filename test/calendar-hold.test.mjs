// The maintenance team's connected calendar (recorded connector road). A planned visit is written there on the
// owner's standing instruction, so the team's day is in the place the owner already looks; the calendar is a copy
// of the plan, never a way to tell a client. These are the fixed rules of what is written and how it is asked.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visitEvent, holdRequest, calendarName, CALENDAR_API, HOLD_RETRY_MS } from "../src/shared/calendarHold.js";

const visit = { number: "OT-2026-00012", title: "Panne  climatisation\nsalle serveur", scheduledAt: Date.UTC(2026, 11, 15, 13, 0), durationMinutes: 90,
  siteName: "Siège", address: "12 rue Bleue", commune: "Fort-de-France", clientName: "ACME", technician: "A. Martin" };

test("a planned visit's event says where, when and for whom, and invites nobody", () => {
  const e = visitEvent(visit);
  assert.deepEqual(e, {
    summary: "OT-2026-00012 · Panne climatisation salle serveur",
    location: "Siège, 12 rue Bleue, Fort-de-France",
    description: "ACME\nA. Martin",
    start: { dateTime: "2026-12-15T13:00:00.000Z" },
    end: { dateTime: "2026-12-15T14:30:00.000Z" },
  });
  // No attendee, ever: a client hears of a visit by the message the owner approved, never by a calendar.
  assert.equal("attendees" in e, false);
  // A visit with no length on record takes an hour; none is shorter than a quarter of an hour or longer than a day.
  const minutes = (d) => (Date.parse(visitEvent({ ...visit, durationMinutes: d }).end.dateTime) - visit.scheduledAt) / 60000;
  assert.deepEqual([minutes(undefined), minutes(0), minutes(5), minutes(100000)], [60, 60, 15, 1440]);
  // What is not on record is left out, not invented.
  assert.deepEqual([visitEvent({ scheduledAt: visit.scheduledAt, number: "OT-1" }).summary, visitEvent({ scheduledAt: visit.scheduledAt }).location, visitEvent({ scheduledAt: visit.scheduledAt }).description], ["OT-1", "", ""]);
  assert.equal(visitEvent({ ...visit, title: "x".repeat(400) }).summary.length, 250);
  for (const scheduledAt of [null, undefined, 0, "demain", NaN]) assert.throws(() => visitEvent({ ...visit, scheduledAt }), /needs its slot/);
});

test("every request to the calendar is about one event the team named, and notifies nobody", () => {
  const event = visitEvent(visit), eventId = "7c129e80d15b52943f2a15a1e2cda3873584e7ef";
  const insert = holdRequest("insert", { calendarId: "primary", eventId, event }), patch = holdRequest("patch", { calendarId: "primary", eventId, event }), remove = holdRequest("delete", { calendarId: "primary", eventId });
  assert.deepEqual([insert.method, insert.url, patch.method, patch.url, remove.method, remove.url, remove.body], [
    "POST", `${CALENDAR_API}/calendars/primary/events?sendUpdates=none`,
    "PATCH", `${CALENDAR_API}/calendars/primary/events/${eventId}?sendUpdates=none`,
    "DELETE", `${CALENDAR_API}/calendars/primary/events/${eventId}?sendUpdates=none`, undefined]);
  // The identifier is the team's, so an insert asked twice writes one event; an update never renames it.
  assert.deepEqual([JSON.parse(insert.body).id, JSON.parse(insert.body).summary, "id" in JSON.parse(patch.body)], [eventId, event.summary, false]);
  assert.ok(new URL(insert.url).hostname === "www.googleapis.com" && new URL(insert.url).protocol === "https:");
  // A team calendar is named by its address, carried as one path segment.
  assert.equal(holdRequest("delete", { calendarId: "equipe@group.calendar.google.com", eventId }).url, `${CALENDAR_API}/calendars/equipe%40group.calendar.google.com/events/${eventId}?sendUpdates=none`);
  assert.deepEqual([calendarName(""), calendarName(null), calendarName("  primary ")], ["primary", "primary", "primary"]);
  for (const bad of ["a/b", "a?b", "a#b", "a b", "a\\b", "x".repeat(201)]) assert.throws(() => calendarName(bad), /not recognised/);
  // Only an identifier the calendar accepts from a client, and only the three requests.
  for (const bad of ["", "abc", "ABCDEF", "abcdez", "abc/../def", "abcde?x=1"]) assert.throws(() => holdRequest("patch", { calendarId: "primary", eventId: bad, event }), /Event not recognised/);
  assert.throws(() => holdRequest("list", { calendarId: "primary", eventId, event }), /Unknown calendar request/);
  assert.equal(HOLD_RETRY_MS, 15 * 60000);
});

test("the stand-in transport holds a request to the hosts the app's main process allows, over https", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const standIn = readFileSync(new URL("./fixtures/company/stand-in-providers.js", import.meta.url), "utf8");
  // Each table as it is written: `kind: ["host", …],` one a line.
  const hostsOf = (source, from, to) => Object.fromEntries([...source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from))).matchAll(/^\s*([a-z_]+): \[([^\]]*)\],$/gm)].map((m) => [m[1], m[2].split(",").map((h) => h.trim().replace(/^"|"$/g, ""))]));
  const allowed = hostsOf(main, "const CONNECTOR_HOSTS = Object.freeze({", "});"), stood = hostsOf(standIn, "export const PROVIDER_HOSTS = Object.freeze({", "});");
  assert.deepEqual(Object.keys(stood).sort(), ["gmail", "google_calendar", "sendgrid", "twilio"]);
  for (const [kind, hosts] of Object.entries(stood)) assert.deepEqual(hosts, allowed[kind], kind);
  assert.match(main, /if \(target\.protocol !== "https:" \|\| !connectorHostAllowed\(kind, target\.hostname, accountIdentifier\)\)/);
  assert.match(standIn, /if \(target\.protocol !== "https:" \|\| !\(PROVIDER_HOSTS\[kind\] \|\| \[\]\)\.includes\(target\.hostname\)\) throw/);
  // The stand-ins listen on this machine only, and nothing in them names another address.
  assert.match(standIn, /server\.listen\(0, "127\.0\.0\.1", resolve\)/);
  assert.deepEqual([...standIn.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]), ["http://127.0.0.1"]);
});

test("the calendar is asked after each change to the team's plan, and the instruction is the owner's alone", () => {
  const ipc = readFileSync(new URL("../src/main/ipc/db.js", import.meta.url), "utf8");
  // A visit planned by any road reaches the calendar: a change to the work, an approved proposal, an accepted week.
  const wrapper = ipc.slice(ipc.indexOf("const gmaoMutation = (operation)"), ipc.indexOf("const gmaoMutation = (operation)") + 700);
  assert.match(wrapper, /holdVisits\(companyId\);/);
  assert.match(ipc.slice(ipc.indexOf('ipcMain.handle("db:gmao:actions"'), ipc.indexOf('ipcMain.handle("db:gmao:actions"') + 700), /holdVisits\(companyId\);/);
  assert.match(ipc.slice(ipc.indexOf('ipcMain.handle("db:gmao:week"'), ipc.indexOf('ipcMain.handle("db:gmao:week"') + 400), /holdVisits\(companyId\);/);
  const handler = ipc.slice(ipc.indexOf('ipcMain.handle("db:gmao:calendar"'), ipc.indexOf('ipcMain.handle("db:gmao:calendar"') + 500);
  assert.match(handler, /if \(!\["state", "save", "remove"\]\.includes\(method\)\) throw new Error\("Unknown maintenance action\."\);/);
  assert.match(handler, /if \(method === "save"\) holdVisits\(companyId\)/);
  // A rehearsal is said wherever it is kept: on the outbox row and in the work order's journal.
  const view = readFileSync(new URL("../src/components/company/CompanyGmao.vue", import.meta.url), "utf8");
  assert.match(view, /<p v-if="m\.receipt\?\.standIn" class="tone-warning" data-part="stand-in">\{\{ i18n\.t\("companyScreen\.standInRun"\) \}\}<\/p>/);
  assert.match(view, /<p v-if="e\.evidence\?\.standIn" class="tone-warning" data-part="stand-in">\{\{ i18n\.t\("companyScreen\.standInRun"\) \}\}<\/p>/);
  const delivery = readFileSync(new URL("../src/main/gmao/delivery.js", import.meta.url), "utf8");
  assert.equal((delivery.match(/\.\.\.\(result\.standIn \? \{ standIn: true \} : \{\}\),/g) || []).length, 2);
});
