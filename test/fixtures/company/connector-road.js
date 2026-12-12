import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { get } from "./connection.js";
import { startStandIns } from "./stand-in-providers.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as actions from "../../../src/main/db/repos/gmaoActions.js";
import * as calendar from "../../../src/main/db/repos/gmaoCalendar.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { createDeliveryService } from "../../../src/main/gmao/delivery.js";
import { createCalendarService } from "../../../src/main/gmao/calendar.js";
import { syncMailbox } from "../../../src/services/company/mailIntake.js";
import { HOLD_RETRY_MS } from "../../../src/shared/calendarHold.js";
import { makeCharter } from "../../../src/services/company/charter.js";

/**
 * The whole road of a client's request, on the product's own code, against stand-in providers on this machine:
 * a request arrives by mail, becomes a work order on the owner's approval, the team proposes a slot and an
 * acknowledgement, the approved message leaves by email and SMS, and the calendar holds the visit. Then what the
 * calendar owes when a visit moves, when a write fails or its answer is lost, and when a visit is cancelled.
 * The reading of the mail is given (a model reads it in the app); everything else is what the app runs.
 *
 * The run writes its record: each step, then every request as the product built it (method, the provider's real
 * address, body) with the stand-in's answer. It is compared with the one kept beside this file
 * (connector-road.record.md), so that a change in what the product asks of a provider shows as a diff in review.
 * What changes from run to run is written as a stable word: the port, the instants, the generated identifiers and
 * the credentials. To keep a new record after a deliberate change:
 *   BONZAI_RUN_RECORD=test/fixtures/company/connector-road.record.md \
 *     node --test --test-name-pattern="arrives by mail" test/maintenance-register.test.mjs
 */
const RECORD = path.resolve("test/fixtures/company/connector-road.record.md");
const { db } = get();
const HOUR = 3600000, DAY = 24 * HOUR;
const id = "road", owner = "R. Martin";
const standIns = await startStandIns();
const steps = [];
const said = (title, lines) => steps.push({ title, lines: lines.filter(Boolean) });
const seen = (r) => `${r.method} ${r.host}${r.path}${r.query} → ${r.status} (${r.auth}${r.idempotencyKey ? ", idempotency key" : ""})`;
// One request in full: the address the product built for the provider, what it sent, and what came back. The
// credential is never written: the scheme, and a fixed word in its place.
const block = (lang, text) => ["", "```" + lang, text, "```", ""];
const inFull = (r, n) => {
  const form = r.kind === "twilio" && r.body ? [...new URLSearchParams(r.body)].map(([k, v]) => `${k}: ${v}`).join("\n") : null;
  const json = (v) => JSON.stringify(v, null, 2);
  return [`### ${n}. ${r.method} https://${r.host}${r.path}${r.query}`, "",
    `- Authorization: ${r.auth} <credential>`, ...(r.idempotencyKey ? [`- Idempotency-Key: ${r.idempotencyKey}`] : []),
    ...(r.body ? ["- Body:", ...block(form ? "text" : "json", form || json(JSON.parse(r.body)))] : ["- Body: none"]),
    `- Answer: ${r.status}${r.answer?.headers ? ` (${Object.entries(r.answer.headers).map(([k, v]) => `${k}: ${v}`).join(", ")})` : ""}`,
    ...(r.answer?.data === undefined ? [""] : block("json", json(r.answer.data)))];
};
/**
 * The same record whatever the day, the machine and the run. Each generated value becomes a word numbered by its
 * first appearance, so that "the same event" and "the same key sent again" still read as such. An instant is named
 * the same way; one exactly an hour after another is written as that (a visit lasts an hour), and a planned slot
 * moved by whole days as that.
 */
function stable(text) {
  const names = new Map(), count = {};
  const name = (kind, value) => names.get(`${kind}:${value}`) || names.set(`${kind}:${value}`, `<${kind}-${(count[kind] = (count[kind] || 0) + 1)}>`).get(`${kind}:${value}`);
  const bases = [];
  const instant = (iso) => {
    const ms = Date.parse(iso), known = bases.find((b) => b.ms === ms);
    if (known) return known.name;
    const hour = bases.find((b) => ms - b.ms === HOUR), day = bases.find((b) => b.slot && ms > b.ms && (ms - b.ms) % DAY === 0 && ms - b.ms <= 7 * DAY);
    const said = hour ? hour.name.replace(">", "+1h>") : day ? day.name.replace(">", `+${(ms - day.ms) / DAY}d>`) : `<instant-${(count.instant = (count.instant || 0) + 1)}>`;
    // A slot is an instant on a whole minute (a planned time, on whatever clock the machine keeps); one taken from
    // the run's own clock carries its seconds, and is never the base of a day's move.
    bases.push({ ms, name: said, slot: !hour && /:00\.000Z$/.test(iso) });
    return said;
  };
  return text
    .replace(/127\.0\.0\.1:\d+/g, "127.0.0.1:<port>")
    .replace(/\bAC[0-9a-f]{32}\b/g, "<twilio-account>")
    .replace(/\bSM[0-9a-f]{32}\b/g, (v) => name("sms", v))
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (v) => name("id", v))
    .replace(/\b[0-9a-f]{64}\b/g, (v) => name("digest", v))
    .replace(/\b[0-9a-f]{40}\b/g, (v) => name("event", v))
    .replace(/(after|before)%3A\d{10}/g, "$1%3A<instant>")
    .replace(/"internalDate": "\d{13}"/g, '"internalDate": "<instant>"')
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, instant)
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "<today>")
    .replace(/\bOT-\d{4}-/g, "OT-<year>-");
}
try {
  // ── The team, its client and its accounts ───────────────────────────────────
  companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
  const acme = ops.saveClient(id, { name: "ACME", email: "client@acme.example", phone: "+596696000001" });
  const connect = (cid, kind, auth, account) => db.prepare("INSERT INTO connectors(id,company_id,kind,label,auth_type,account_identifier,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',1,1)").run(cid, id, kind, `${kind} stand-in`, auth, account);
  connect("mail-in", "gmail", "oauth", "depannage@froid.example");
  connect("mail-out", "sendgrid", "api_key", "sav@froid.example");
  connect("sms-out", "twilio", "basic", standIns.twilioAccount);
  connect("agenda", "google_calendar", "oauth", "planning@froid.example");
  // The contract lets two notices go by email and SMS once the owner approved them: the acknowledgement of a
  // request, and the notice that a work order is closed or cancelled.
  const contract = ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", vatRate: 20, statusMailValidated: true,
    settings: { statusMail: { auto: true, channels: ["email", "sms"], events: ["received", "closed"], sender: "sav@froid.example", smsSender: "+596596000000", approvedBy: owner } } });
  const site = gmao.saveSite(id, { name: "Siège", trigram: "SIE", clientId: acme.id, serviceContractId: contract.id, address: "12 rue Bleue", commune: "Fort-de-France" });
  automation.saveMailRoute(id, { conditions: { recipient: "depannage@froid.example" }, outcome: { action: "import", documentType: "request" } });
  for (const [rule, params] of [["acknowledge_within", { hours: 4, act: true }], ["schedule_within", { days: 2, act: true }]]) automation.savePolicy(id, { rule, params, approvedBy: owner, confirmed: true });
  const mailbox = intake.saveMailbox(id, { connectorId: "mail-in", enabled: true });
  const delivery = createDeliveryService({ request: standIns.request, printPdf: async () => Buffer.from("") });
  const agenda = createCalendarService({ request: standIns.request });
  const order = (oid) => db.prepare("SELECT * FROM gmao_work_orders WHERE id=?").get(oid);
  const hold = (oid) => db.prepare("SELECT * FROM gmao_calendar_holds WHERE work_order_id=?").get(oid);
  const events = (oid, like = "calendar_%") => db.prepare("SELECT event_type, evidence FROM gmao_work_order_events WHERE work_order_id=? AND event_type LIKE ? ORDER BY happened_at, rowid").all(oid, like).map((e) => [e.event_type, JSON.parse(e.evidence || "{}")]);
  const held = () => [...standIns.state.events.values()].filter((e) => e.status === "confirmed");

  // Before the owner says so, a planned visit is the team's own: the calendar is not asked.
  // Three days on, in the afternoon: the team proposes its slots at 9:00, and this technician's visit must not
  // overlap the request's when it is moved a day later, whatever the hour the run starts. Its seconds keep it from
  // reading as a planned slot in the record.
  const afternoon = new Date(Date.now() + 3 * DAY); afternoon.setHours(14, 0, 30, 0);
  const earlier = gmao.createWorkOrder(id, { siteId: site.id, title: "Contrôle annuel", scheduledAt: afternoon.getTime(), assigneeHuman: "A. Martin" });
  assert.deepEqual([await agenda.holdVisits(id), standIns.of("google_calendar").length], [{ held: 0, released: 0, failed: 0 }, 0]);
  // The instruction is a named, confirmed act, for an account that is connected.
  assert.throws(() => calendar.save(id, { connectorId: "agenda", confirmed: true }), /Name who approves/);
  assert.throws(() => calendar.save(id, { connectorId: "agenda", approvedBy: owner }), /Confirm/);
  assert.throws(() => calendar.save(id, { connectorId: "mail-out", approvedBy: owner, confirmed: true }), /Connect the calendar/);
  assert.equal(calendar.save(id, { connectorId: "agenda", approvedBy: owner, confirmed: true }).link.calendarId, "primary");
  // Given, it reaches the visits already planned and still to come.
  assert.deepEqual(await agenda.holdVisits(id), { held: 1, released: 0, failed: 0 });
  assert.equal(held()[0].summary, `${order(earlier.id).work_order_number} · Contrôle annuel`);

  // ── 1. A request arrives by mail ────────────────────────────────────────────
  const text = "Bonjour,\nLa climatisation de la salle serveur du Siège ne démarre plus depuis ce matin.\nMerci d'intervenir rapidement.\nJ. Durand, ACME";
  const mail = standIns.deliver({ subject: "Panne climatisation salle serveur", from: "J. Durand <client@acme.example>", to: "depannage@froid.example", text });
  await syncMailbox(id, mailbox, async () => ({ ok: true }), {
    api: { ingest: async (cid, input) => intake.ingest(cid, input), mailboxCheckpoint: async (cid, input) => intake.mailboxCheckpoint(cid, input) },
    getConnector: async () => ({ id: "mail-in", kind: "gmail", status: "active", accountIdentifier: "depannage@froid.example" }),
    request: async (cid, conn, spec) => (await standIns.request({ companyId: cid, connectorId: conn.id, connectorKind: conn.kind, accountIdentifier: conn.accountIdentifier, ...spec })).data,
    routes: automation.mailRoutes(id),
  });
  const source = db.prepare("SELECT id, data FROM company_intake_sources WHERE company_id=? ORDER BY rowid DESC").get(id), meta = JSON.parse(source.data).metadata;
  assert.deepEqual([meta.channel, meta.messageId, meta.route.documentType, meta.connectorId], ["email", mail.id, "request", "mail-in"]);
  assert.deepEqual(standIns.of("gmail").map((r) => [r.method, r.path, r.status, r.auth]), [["GET", "/gmail/v1/users/me/messages", 200, "Bearer"], ["GET", `/gmail/v1/users/me/messages/${mail.id}`, 200, "Bearer"]]);
  said("1. A request arrives by mail", [`Mail in the stand-in mailbox: "${mail.subject}", from ${mail.from}, to ${mail.to}.`, ...standIns.of("gmail").map(seen), `Kept as an incoming document (channel ${meta.channel}, mail rule: ${meta.route.documentType}).`]);

  // ── 2. It becomes a work order, on the owner's approval ─────────────────────
  // In the app the team's model reads the message; here its reading is given. It names only what the mail says.
  const job = intake.claim(id);
  assert.equal(job.id, source.id);
  const read = intake.finish(id, { id: job.id, lease: job.lease, actions: [{ type: "work_order", data: { site: "Siège", title: "Panne climatisation salle serveur", description: "La climatisation de la salle serveur ne démarre plus depuis ce matin." }, confidence: 0.92, evidence: text }] });
  assert.deepEqual([read.status, read.actions[0].status], ["review", "review"], JSON.stringify(read.actions[0]));
  assert.equal(db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n, 1, "nothing is opened before the owner reads it");
  const filed = intake.review(id, { actionId: read.actions[0].id, revision: read.actions[0].revision, confirmed: true });
  const request = order(filed.actions[0].result[0].id);
  assert.deepEqual([request.title, request.status, request.site_id, request.scheduled_at], ["Panne climatisation salle serveur", "reported", site.id, null]);
  said("2. It becomes a work order", ["The reading of the message is given in this run (in the app the team's local model reads it).", `Proposed to the owner as a work order; opened on approval: ${request.work_order_number} · ${request.title} · ${site.name}.`]);

  // ── 3. The team proposes an acknowledgement and a slot ──────────────────────
  let now = Date.now() + 1000;
  actions.propose(id, { now, locale: "fr" });
  const pending = (kind) => actions.waiting(id).find((a) => a.kind === kind && a.workOrderId === request.id);
  const ack = pending("acknowledge"), slot = pending("slot");
  assert.ok(ack?.grounded && ack.recipient === "client@acme.example" && slot?.scheduledAt > now, JSON.stringify([ack, slot]));
  assert.deepEqual([standIns.state.mails.length, standIns.state.sms.length, request.scheduled_at], [0, 0, null], "a proposal sends nothing and books nothing");
  said("3. A slot and an acknowledgement are proposed", [`Acknowledgement prepared for ${ack.recipient} (restates the record only).`, `Slot proposed: ${new Date(slot.scheduledAt).toISOString()}.`, "Nothing is sent and nothing is booked until the owner approves."]);

  // ── 4. The approved message goes out ────────────────────────────────────────
  assert.equal(actions.decide(id, { id: ack.id, decision: "approve", confirmed: true, decidedBy: owner }).decision, "owner_unchanged");
  assert.deepEqual(await delivery.sendStatusMails(id), { sent: 2, held: 0 });
  assert.deepEqual(standIns.state.mails.map((m) => [m.to, m.from, m.text]), [["client@acme.example", "sav@froid.example", ack.draft]]);
  assert.deepEqual(standIns.state.sms.map((m) => [m.to, m.from, m.text]), [["+596696000001", "+596596000000", ack.draft]]);
  assert.deepEqual([standIns.of("sendgrid").map((r) => [r.method, r.path, r.status, r.auth, !!r.idempotencyKey]), standIns.of("twilio").map((r) => [r.status, r.auth])],
    [[["POST", "/v3/mail/send", 202, "Bearer", true]], [[201, "Basic"]]]);
  // Recorded as any send is, and marked as a rehearsal wherever it is kept.
  const outbox = db.prepare("SELECT channel, status, provider_id, receipt FROM gmao_outbox WHERE company_id=? ORDER BY channel").all(id).map((o) => ({ ...o, receipt: JSON.parse(o.receipt) }));
  assert.deepEqual(outbox.map((o) => [o.channel, o.status, o.receipt.standIn, o.receipt.httpStatus]), [["email", "submitted", true, 202], ["sms", "submitted", true, 201]]);
  assert.ok(outbox[0].provider_id.startsWith("standin-mail-") && /^SM[a-f0-9]{32}$/.test(outbox[1].provider_id));
  assert.deepEqual(events(request.id, "message_submitted").map(([, e]) => e.standIn), [true, true]);
  assert.equal(order(request.id).status, "triaged");
  said("4. The approved message goes out", [`The owner approved the acknowledgement as prepared; the contract lets it go by email and SMS.`, ...standIns.of("sendgrid").map(seen), ...standIns.of("twilio").map(seen),
    `Outbox: ${outbox.map((o) => `${o.channel} ${o.status}, receipt ${o.provider_id}, marked stand-in`).join("; ")}.`]);

  // ── 5. The calendar holds the visit ─────────────────────────────────────────
  assert.equal(actions.decide(id, { id: slot.id, decision: "approve", confirmed: true, decidedBy: owner }).status, "done");
  assert.equal(order(request.id).scheduled_at, slot.scheduledAt);
  const before = standIns.of("google_calendar").length;
  assert.deepEqual(await agenda.holdVisits(id), { held: 1, released: 0, failed: 0 });
  const mine = held().find((e) => e.id === calendar.eventId(id, request.id));
  assert.deepEqual([mine.summary, mine.location, mine.description, mine.start.dateTime, mine.end.dateTime, mine.quiet, mine.attendees],
    [`${request.work_order_number} · Panne climatisation salle serveur`, "Siège, 12 rue Bleue, Fort-de-France", "ACME", new Date(slot.scheduledAt).toISOString(), new Date(slot.scheduledAt + HOUR).toISOString(), true, []]);
  assert.deepEqual([hold(request.id).status, hold(request.id).starts_at, JSON.parse(hold(request.id).receipt)], ["held", slot.scheduledAt, { httpStatus: 200, standIn: true }]);
  assert.deepEqual(events(request.id).map(([type, e]) => [type, e.standIn, e.startsAt]), [["calendar_held", true, slot.scheduledAt]]);
  // Nothing owed, nothing asked: the pass is safe to run after every change.
  assert.deepEqual([await agenda.holdVisits(id), standIns.of("google_calendar").length], [{ held: 0, released: 0, failed: 0 }, before + 1]);
  said("5. The calendar holds the visit", [`The owner approved the slot; the work order is planned for ${new Date(slot.scheduledAt).toISOString()}.`, ...standIns.of("google_calendar").slice(before).map(seen),
    `Event: "${mine.summary}", ${mine.location}; nobody invited, nobody notified.`, "Work order journal: calendar_held, marked stand-in."]);

  // ── The brief says it ────────────────────────────────────────────────────────
  const told = brief(id, { now: Date.now() + 1000, since: 0 }).sections;
  const line = (section, code) => told[section].find((l) => l.code === code);
  assert.deepEqual([line("done", "calendar_visits_held").count, line("done", "calendar_visits_held").refs.map((r) => [r.type, r.status, r.standIn]).at(0), line("watch", "calendar_writes_failed")], [2, ["calendar_hold", "held", true], undefined]);
  // Another client's view carries none of it.
  const other = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
  assert.equal(brief(id, { now: Date.now() + 1000, since: 0, clientId: other.id }).sections.done.some((l) => l.code === "calendar_visits_held"), false);

  // ── The visit moves, and the calendar follows ───────────────────────────────
  const moved = slot.scheduledAt + DAY;
  const beforeMove = standIns.of("google_calendar").length;
  gmao.updateWorkOrder(id, request.id, { scheduledAt: moved, actorName: owner });
  assert.deepEqual(await agenda.holdVisits(id), { held: 1, released: 0, failed: 0 });
  // The event the calendar holds is brought up to date in one request; it is not offered a second time.
  assert.equal(standIns.of("google_calendar").length, beforeMove + 1);
  assert.deepEqual([standIns.of("google_calendar").at(-1).method, held().find((e) => e.id === mine.id).start.dateTime, hold(request.id).starts_at, events(request.id).at(-1)[0]], ["PATCH", new Date(moved).toISOString(), moved, "calendar_moved"]);
  // The technician is named: the same slot, the event brought up to date.
  gmao.updateWorkOrder(id, request.id, { assigneeHuman: "A. Martin", actorName: owner });
  assert.deepEqual(await agenda.holdVisits(id), { held: 1, released: 0, failed: 0 });
  assert.deepEqual([held().find((e) => e.id === mine.id).description, events(request.id).at(-1)[0]], ["ACME\nA. Martin", "calendar_updated"]);

  // ── A refusal is kept, said, and tried again later, never at once ───────────
  const second = gmao.createWorkOrder(id, { siteId: site.id, title: "Fuite sur le groupe froid", scheduledAt: Date.now() + 2 * DAY });
  standIns.plan("google_calendar", 503);
  now = Date.now();
  assert.deepEqual(await agenda.holdVisits(id, { now }), { held: 0, released: 0, failed: 1 });
  assert.deepEqual([hold(second.id).status, hold(second.id).error, hold(second.id).held_at, events(second.id).length], ["failed", "The calendar refused the request (HTTP 503).", null, 0]);
  const watched = brief(id, { now: Date.now() + 1000, since: 0 }).sections.watch.find((l) => l.code === "calendar_writes_failed");
  assert.deepEqual([watched.count, watched.refs[0].workOrderId, watched.refs[0].status], [1, second.id, "failed"]);
  const asked = standIns.of("google_calendar").length;
  assert.deepEqual([await agenda.holdVisits(id, { now: now + HOLD_RETRY_MS - 1 }), standIns.of("google_calendar").length], [{ held: 0, released: 0, failed: 0 }, asked]);
  assert.deepEqual(await agenda.holdVisits(id, { now: now + HOLD_RETRY_MS }), { held: 1, released: 0, failed: 0 });
  assert.deepEqual([hold(second.id).status, hold(second.id).error, events(second.id).map(([type]) => type)], ["held", null, ["calendar_held"]]);

  // ── An answer that was lost leaves one event, not two ───────────────────────
  const third = gmao.createWorkOrder(id, { siteId: site.id, title: "Bruit ventilation", scheduledAt: Date.now() + 4 * DAY });
  standIns.plan("google_calendar", 500, { lost: true });
  assert.deepEqual(await agenda.holdVisits(id, { now }), { held: 0, released: 0, failed: 1 });
  assert.equal(held().filter((e) => e.id === calendar.eventId(id, third.id)).length, 1, "the calendar took it; the answer never came");
  assert.deepEqual(await agenda.holdVisits(id, { now: now + HOLD_RETRY_MS }), { held: 1, released: 0, failed: 0 });
  assert.deepEqual(standIns.of("google_calendar").slice(-2).map((r) => [r.method, r.status]), [["POST", 409], ["PATCH", 200]]);
  assert.deepEqual([held().filter((e) => e.id === calendar.eventId(id, third.id)).length, hold(third.id).status], [1, "held"]);

  // ── A cancelled visit leaves the calendar; one that took place stays ────────
  gmao.transitionWorkOrder(id, third.id, "cancelled", { actorRole: "Owner", actorName: owner, note: "Annulée par le client" });
  // What took place is history: the team no longer writes it, even when its record is completed afterwards.
  db.prepare("UPDATE gmao_work_orders SET status='completed', completed_at=?, assignee_human='B. Petit' WHERE id=?").run(Date.now(), second.id);
  assert.deepEqual(await agenda.holdVisits(id, { now: now + HOLD_RETRY_MS }), { held: 0, released: 1, failed: 0 });
  assert.deepEqual([standIns.of("google_calendar").at(-1).method, hold(third.id).status, hold(third.id).starts_at, hold(second.id).status, events(third.id).at(-1)[0]], ["DELETE", "released", null, "held", "calendar_released"]);
  assert.deepEqual(held().map((e) => e.summary.split(" · ")[1]).sort(), ["Contrôle annuel", "Fuite sur le groupe froid", "Panne climatisation salle serveur"]);
  // Every request to the calendar was quiet, signed, and about this team's events.
  assert.ok(standIns.of("google_calendar").every((r) => r.query === "?sendUpdates=none" && r.auth === "Bearer" && r.path.startsWith("/calendar/v3/calendars/primary/events")));

  // ── A provider refuses a message: said to the owner, nothing marked sent ────
  // The cancellation is announced to the client under the contract's standing approval. The mail provider refuses
  // the key (401) and the SMS provider is over its limit (429). Each message stays in the outbox as failed, with
  // the reason in the owner's words, and what to do about it: check the configuration, or wait. No receipt,
  // nothing delivered, and nothing tried again by itself. The work order's journal has each attempt that did not
  // go out, with its cause, under the name of the owner whose standing approval the pass goes under; no line of it
  // says the client was told.
  const outboxOf = (oid) => db.prepare("SELECT channel, status, error, provider_id, submitted_at, receipt FROM gmao_outbox WHERE company_id=? AND work_order_id=? ORDER BY channel").all(id, oid).map((o) => ({ ...o, receipt: JSON.parse(o.receipt || "{}") }));
  const messaged = (oid) => events(oid, "%").filter(([type]) => type === "status_mail_sent" || type === "message_submitted").length;
  const delivered = () => [standIns.state.mails.length, standIns.state.sms.length];
  const beforeRefusal = delivered(), askedBeforeRefusal = standIns.state.requests.length;
  standIns.plan("sendgrid", 401);
  standIns.plan("twilio", 429);
  assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 2 });
  const refusedOut = outboxOf(third.id);
  assert.deepEqual(refusedOut.map((o) => [o.channel, o.status, o.error, o.provider_id, o.submitted_at, o.receipt.httpStatus ?? null]), [
    ["email", "failed", "Le fournisseur a refusé la demande (HTTP 401). Vérifiez sa configuration.", null, null, null],
    ["sms", "failed", "Le fournisseur limite les envois pour le moment (HTTP 429). Rien n’est parti : réessayez plus tard.", null, null, null]]);
  assert.deepEqual([delivered(), messaged(third.id)], [beforeRefusal, 0]);
  const attempts = (oid) => db.prepare("SELECT actor_name, evidence FROM gmao_work_order_events WHERE work_order_id=? AND event_type='message_not_sent' ORDER BY rowid").all(oid).map((e) => { const v = JSON.parse(e.evidence); return [e.actor_name, v.channel, v.cause, v.httpStatus, v.standing]; });
  assert.deepEqual([attempts(third.id), refusedOut.map((o) => o.receipt.failure)], [[[owner, "email", "refused", 401, true], [owner, "sms", "limited", 429, true]], [{ cause: "refused", httpStatus: 401 }, { cause: "limited", httpStatus: 429 }]]);
  assert.deepEqual(standIns.state.requests.slice(askedBeforeRefusal).map((r) => [r.kind, r.method, r.status]), [["sendgrid", "POST", 401], ["twilio", "POST", 429]]);
  // They are not left for the owner to find: the day's brief puts them among what is theirs to decide, each with
  // its cause.
  const stayed = () => brief(id, { now: Date.now() + 1000, since: 0 }).sections.decide.filter((l) => /^messages_(failed|unconfirmed)$/.test(l.code)).map((l) => [l.code, l.count, l.refs.map((r) => [r.type, r.workOrderId, r.failure?.cause]).sort((a, b) => String(a[2]).localeCompare(String(b[2])))]);
  assert.deepEqual(stayed(), [["messages_failed", 2, [["message", third.id, "limited"], ["message", third.id, "refused"]]]]);
  // The owner reads the reason first: another pass asks the providers nothing.
  assert.deepEqual([await delivery.sendStatusMails(id), standIns.state.requests.length], [{ sent: 0, held: 0 }, askedBeforeRefusal + 2]);

  // ── Taken back, or the account gone: nothing more is written ────────────────
  assert.throws(() => calendar.remove(id, { confirmed: true }), /Name who approves/);
  const total = standIns.state.requests.length;
  calendar.remove(id, { approvedBy: owner, confirmed: true });
  gmao.updateWorkOrder(id, request.id, { scheduledAt: moved + DAY, actorName: owner });
  assert.deepEqual([await agenda.holdVisits(id), standIns.state.requests.length, calendar.state(id).link, calendar.state(id).held], [{ held: 0, released: 0, failed: 0 }, total, null, 3]);
  calendar.save(id, { connectorId: "agenda", approvedBy: owner, confirmed: true });
  // A copy of the team starts without the instruction and without holds: it earns the first again, and the
  // second describe a calendar account the copy is not connected to.
  const copy = portability.importBundle(portability.exportBundle(id));
  const count = (table, cid) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(cid).n;
  assert.deepEqual([count("gmao_calendar_link", id), count("gmao_calendar_holds", id), count("gmao_work_orders", id)], [1, 4, 4]);
  assert.deepEqual([count("gmao_calendar_link", copy.id), count("gmao_calendar_holds", copy.id), count("gmao_work_orders", copy.id)], [0, 0, 4]);
  db.prepare("UPDATE connectors SET status='needs_auth' WHERE id='agenda'").run();
  assert.deepEqual([await agenda.holdVisits(id), standIns.state.requests.length, calendar.state(id).connected], [{ held: 0, released: 0, failed: 0 }, total, false]);
  // The instruction goes with its account.
  db.prepare("DELETE FROM connectors WHERE id='agenda'").run();
  assert.equal(calendar.state(id).link, null);
  assert.deepEqual(db.prepare("SELECT status, extra FROM audit_entries WHERE company_id=? AND action='gmao.calendar' ORDER BY seq").all(id).map((e) => [e.status, JSON.parse(e.extra || "{}").approvedBy]), [["approved", owner], ["withdrawn", owner], ["approved", owner]]);

  // ── A mail whose answer is lost: not claimed as sent, and not sent twice ────
  // The provider takes the mail and answers 503. The product does not know whether it left, and says so: the
  // message is kept as unknown, and the owner is not told it was refused (it was not) but to check with the
  // provider before any new sending. It is not sent again.
  // The SMS of the same notice is its own message, and goes out.
  gmao.transitionWorkOrder(id, earlier.id, "cancelled", { actorRole: "Owner", actorName: owner, note: "Reportée à la demande du client" });
  const beforeLost = delivered(), askedBeforeLost = standIns.state.requests.length;
  standIns.plan("sendgrid", 503, { lost: true });
  assert.deepEqual(await delivery.sendStatusMails(id), { sent: 1, held: 1 });
  const lostOut = outboxOf(earlier.id);
  assert.deepEqual(lostOut.map((o) => [o.channel, o.status, o.error, !!o.provider_id, o.receipt.httpStatus ?? null]), [
    ["email", "unknown", "Le fournisseur n’a pas confirmé l’envoi (HTTP 503). Vérifiez auprès de lui avant tout nouvel envoi.", false, null],
    ["sms", "submitted", null, true, 201]]);
  // The stand-in holds the mail the product could not confirm, once; the client's journal names the SMS only.
  assert.deepEqual([delivered(), messaged(earlier.id)], [[beforeLost[0] + 1, beforeLost[1] + 1], 2]);
  assert.deepEqual([attempts(earlier.id), lostOut[0].receipt.failure], [[[owner, "email", "unconfirmed", 503, true]], { cause: "unconfirmed", httpStatus: 503 }]);
  assert.deepEqual(stayed().at(-1), ["messages_unconfirmed", 1, [["message", earlier.id, "unconfirmed"]]]);
  assert.deepEqual([await delivery.sendStatusMails(id), standIns.state.requests.length, delivered()], [{ sent: 0, held: 0 }, askedBeforeLost + 2, [beforeLost[0] + 1, beforeLost[1] + 1]]);

  // ── The last hop refuses a host that is not the connector's ─────────────────
  // Nothing in the product moves a provider's host. A call built for another one, with a connector's name on it,
  // is refused before anything is sent: no token leaves for it, and the stand-in hears nothing.
  const heard = standIns.state.requests.length;
  for (const [connectorKind, url] of [["sendgrid", "https://mail.example/v3/mail/send"], ["twilio", "https://api.sendgrid.com/v3/mail/send"], ["google_calendar", "http://www.googleapis.com/calendar/v3/calendars/primary/events"], ["gmail", `${standIns.base}/gmail.googleapis.com/gmail/v1/users/me/messages`]])
    await assert.rejects(standIns.request({ connectorKind, url, method: "POST", body: "{}" }), /Connector host is not allowed/, `${connectorKind} ${url}`);
  // The mailbox is read, never written: a send built for Gmail's own host is refused as well.
  await assert.rejects(standIns.request({ connectorKind: "gmail", url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", method: "POST", body: "{}" }));
  assert.equal(standIns.state.requests.length, heard);

  // Nothing left this machine: every request the run made is one the stand-in received.
  assert.ok(standIns.state.requests.every((r) => r.kind && r.status), "every request was answered here");
  {
    const byKind = Object.fromEntries(["gmail", "sendgrid", "twilio", "google_calendar"].map((k) => [k, standIns.of(k).length]));
    const record = stable([
      "# Connector road: recorded stand-in run", "",
      "Written by `test/fixtures/company/connector-road.js` and compared with it at every run: a change in what the product",
      "asks of a provider shows here as a diff. Generated values are written as stable words (`<event-1>`, `<instant-2>`,",
      "`<credential>`); what stands is what the product's own code built.", "",
      `Run against ${standIns.base} (this machine only). No real provider or account was contacted, and every credential was made up for the run.`,
      `Requests received by the stand-ins: ${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(", ")}.`, "",
      ...steps.flatMap((s) => [`## ${s.title}`, "", ...s.lines.map((l) => `- ${l}`), ""]),
      "## Afterwards (same run)", "",
      "- The visit moved by a day: the event was patched (calendar_moved). The technician was named: patched (calendar_updated).",
      "- A write the calendar refused (503) stayed on the hold as failed, was said in the brief, and was written on the next pass after the wait.",
      "- A write whose answer was lost (500 after the calendar took it) ended as one event: the next insert got 409 and was followed by a patch.",
      "- A cancelled visit was deleted from the calendar; a completed one stayed.",
      "- With the instruction taken back, or the account disconnected, nothing more was asked of the calendar.",
      `- A cancellation notice the providers refused (mail 401, SMS 429) stayed in the outbox as ${refusedOut[0].status}, each with its reason for the owner: "${refusedOut[0].error}" and "${refusedOut[1].error}" Nothing was marked sent; the work order's journal has both attempts as not sent, with their cause, and no line saying the client was told; the next pass asked the providers nothing.`,
      `- A mail the provider took without answering (503) is kept as ${lostOut[0].status}: "${lostOut[0].error}" It was not sent a second time, and the journal has the attempt as not confirmed. The SMS of the same notice went out (${lostOut[1].receipt.httpStatus}).`,
      "- A call built for a host that is not the connector's was refused before anything was sent (four hosts tried, and a send through the mailbox); none is below.", "",
      "## Every request, in order, as the product built it", "", ...standIns.state.requests.flatMap((r, i) => inFull(r, i + 1)),
    ].join("\n"));
    if (process.env.BONZAI_RUN_RECORD) fs.writeFileSync(process.env.BONZAI_RUN_RECORD, record);
    assert.ok(fs.existsSync(RECORD), `The kept record is missing: ${RECORD}`);
    assert.equal(record, fs.readFileSync(RECORD, "utf8"), "What the product asks of a provider changed. Read the diff; if it is meant, keep the new record (see the top of connector-road.js).");
  }
} finally {
  await standIns.stop();
}
console.log("Connector road passed");
