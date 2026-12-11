import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as actions from "../../../src/main/db/repos/gmaoActions.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { createDeliveryService } from "../../../src/main/gmao/delivery.js";
import { actionFor } from "../../../src/shared/maintenancePolicies.js";
import { proposeSlot } from "../../../src/shared/maintenanceSlots.js";
import { proposalRewordPrompt } from "../../../src/shared/maintenanceDrafts.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "actions";
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "paused", roles: { CEO: { companion: "a" } } });
const HOUR = 3600000, DAY = 24 * HOUR;
// A preventive visit due in the middle of next month, as the programme generates them: no slot yet.
const today = new Date(), due = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 15);
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
const contract = ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", vatRate: 20 });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id, serviceContractId: contract.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id });
const order = (site, title, at, extra = {}) => {
  const w = gmao.createWorkOrder(id, { siteId: site.id, title, ...extra });
  db.prepare("UPDATE gmao_work_orders SET reported_at=?, received_at=? WHERE id=?").run(at, at, w.id);
  return w;
};
const pending = (kind) => actions.waiting(id).filter((a) => !kind || a.kind === kind);

// ── An instruction acts exactly as it reads, and never before it is told to ───
const t0 = Date.now();
const old = order(north, "Demande ancienne", t0 - 3 * HOUR);
const [watching] = automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 4 }, approvedBy: "Owner", confirmed: true });
// A watching instruction reports; it prepares nothing.
assert.deepEqual(actions.propose(id, { now: t0 + 1 }), { proposed: 0, applied: 0, withdrawn: 0 });
assert.equal(actionFor(watching, { type: "corrective", status: "reported", receivedAt: t0 }, t0), null);
const [acting] = automation.savePolicy(id, { id: watching.id, rule: "acknowledge_within", params: { hours: 4, act: true }, approvedBy: "Owner", confirmed: true });
assert.ok(acting.params.act && acting.params.actAt >= t0);
const since = acting.params.actAt;
// Told to act, it reaches work received from then on: not the register taken over before.
const leak = order(north, "Fuite groupe froid", since + 10, { clientOiNumber: "OI-2026-014" });
const noise = order(south, "Bruit ventilation", since + 10);
const planned = order(north, "Visite annuelle", since + 10, { type: "preventive", preventiveDueAt: due });
let now = since + HOUR;
assert.deepEqual(actions.propose(id, { now, locale: "fr" }), { proposed: 2, applied: 0, withdrawn: 0 });
assert.deepEqual(pending().map((a) => [a.kind, a.workOrderId]).sort(), [["acknowledge", leak.id], ["acknowledge", noise.id]].sort());
assert.ok(!pending().some((a) => [old.id, planned.id].includes(a.workOrderId)));
const ack = pending().find((a) => a.workOrderId === leak.id);
// Four hours means four hours from reception; the evidence says so.
assert.deepEqual([ack.deadline, ack.late, ack.policy.hours, ack.recipient], [since + 10 + 4 * HOUR, false, 4, "contact@acme.example"]);
// The text offered restates the record and nothing else, so it is ready.
assert.ok(ack.grounded && ack.drafter === "template" && ack.draft.includes("OI-2026-014") && ack.draft.includes("SITE NORD") && ack.draft.includes("Atelier Froid"), ack.draft);
// Preparing a proposal changed nothing and told nobody.
assert.equal(db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(leak.id).status, "reported");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n, 0);
// Running again prepares nothing twice.
assert.deepEqual(actions.propose(id, { now: now + 1 }), { proposed: 0, applied: 0, withdrawn: 0 });
// The brief asks for one decision per proposal, with its evidence.
const line = brief(id, { now }).sections.decide.find((l) => l.code === "actions_proposed" && l.params.kind === "acknowledge");
assert.deepEqual([line.count, line.refs.find((r) => r.id === ack.id).draft], [2, ack.draft]);
// Under one client's filter, only that client's proposals show.
assert.equal(brief(id, { now, clientId: zeta.id }).sections.decide.find((l) => l.code === "actions_proposed").count, 1);

// ── A drafted text is offered as ready only when every fact in it is on record ─
const invented = actions.setDraft(id, { id: ack.id, drafter: "model", text: "Bonjour,\nVotre demande OI-2026-014 est prise en compte. Notre technicien Paul passera le 03/01/2031 sur le site SITE SUD.\nAtelier Froid" });
assert.equal(invented.grounded, false);
assert.deepEqual(invented.issues.map((i) => i.kind).sort(), ["date", "name", "name", "name"]);
assert.throws(() => actions.decide(id, { id: ack.id, decision: "approve", confirmed: true }), /Read this message/);
assert.throws(() => actions.decide(id, { id: ack.id, decision: "approve" }), /Confirm/);
// A model that only rewords the record is ready.
const reworded = actions.setDraft(id, { id: ack.id, drafter: "model", text: "Bonjour,\nNous avons bien reçu votre demande OI-2026-014 concernant le site SITE NORD. Nous vous communiquerons la date de passage.\nAtelier Froid" });
assert.deepEqual([reworded.grounded, reworded.issues], [true, []]);
actions.setDraft(id, { id: ack.id, drafter: "model", text: invented.draft });
// ── A value the company register holds back is not sent, even on the owner's approval (review 14 R3) ──
// The sales team of the same business keeps another email for ACME. Until the owner chooses, nothing goes to either.
companies.save({ ...makeCharter({ name: "Ventes Froid", mission: "Sell" }), id: "actions-sales", name: "Ventes Froid", status: "paused" });
register.join(id, { teamId: "actions-sales", joinedBy: "Owner" });
ops.saveClient("actions-sales", { name: "ACME", email: "achats@acme.example" });
assert.throws(() => actions.decide(id, { id: ack.id, decision: "approve", confirmed: true, read: true, decidedBy: "Owner" }), /Waiting for the owner: the email of ACME is disputed/);
assert.deepEqual([db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(leak.id).status, db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n], ["reported", 0], "nothing was written or sent");
assert.equal(actions.waiting(id).find((a) => a.id === ack.id).status, "proposed", "the proposal still waits");
// The owner chooses the address the notice carries: it may go.
register.answer(id, { key: register.read(id).facts.find((f) => f.subject === "ACME" && f.fact === "email").key, value: "contact@acme.example", answeredBy: "Owner" });
// The owner may still send it after reading it; it is recorded as read, never as approved unchanged.
const read = actions.decide(id, { id: ack.id, decision: "approve", confirmed: true, read: true, decidedBy: "Owner" });
assert.deepEqual([read.status, read.decision], ["done", "owner_read"]);
assert.equal(db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(leak.id).status, "triaged");
const notice = db.prepare("SELECT * FROM gmao_customer_notifications WHERE work_order_id=?").get(leak.id);
assert.deepEqual([notice.message, notice.recipient, JSON.parse(notice.metadata).grounded, notice.delivery_status], [invented.draft, "contact@acme.example", false, "ready"]);
// Even where the contract lets status messages go, a text that failed the check never leaves by itself.
const requests = [];
const delivery = createDeliveryService({ request: async (spec) => { requests.push(spec); return { status: 202, headers: { "x-message-id": "m" + requests.length }, data: {} }; }, printPdf: async () => Buffer.from("") });
db.prepare("INSERT INTO connectors(id,company_id,kind,auth_type,status,created_at,updated_at) VALUES('sg-actions',?,'sendgrid','api_key','active',1,1)").run(id);
db.prepare("UPDATE gmao_service_contracts SET settings=? WHERE id=?").run(JSON.stringify({ statusMail: { auto: true, channels: ["email"], events: ["received"], sender: "sav@example.test", approvedBy: "R. Martin", approvedAt: 1 } }), contract.id);
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
assert.equal(requests.length, 0);
// The same contract sends a grounded acknowledgement the owner approved.
const second = order(north, "Panne ventilo-convecteur", since + 20, { clientOiNumber: "OI-2026-015" });
actions.propose(id, { now, locale: "fr" });
const ready = pending("acknowledge").find((a) => a.workOrderId === second.id);
assert.equal(actions.decide(id, { id: ready.id, decision: "approve", confirmed: true }).decision, "owner_unchanged");
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 1, held: 0 });
assert.equal(JSON.parse(requests[0].body).content[0].value, ready.draft);
// A decided proposal is not prepared again; one the owner dismissed stays dismissed.
const other = pending("acknowledge").find((a) => a.workOrderId === noise.id);
// A denial carries the owner's reason, kept with the decision; without one main refuses it and the proposal still waits.
assert.throws(() => actions.decide(id, { id: other.id, decision: "dismiss", confirmed: true }), /Give the reason for this denial/);
const setAside = actions.decide(id, { id: other.id, decision: "dismiss", confirmed: true, reason: " Le client a déjà appelé. " });
assert.equal(setAside.decision, "owner_dismissed");
assert.deepEqual(setAside.result, { reason: "Le client a déjà appelé." });
assert.deepEqual(actions.propose(id, { now: now + 2 }), { proposed: 0, applied: 0, withdrawn: 0 });
assert.throws(() => actions.decide(id, { id: other.id, decision: "approve", confirmed: true }), /already decided/);
// Handled by hand before the owner decided: the proposal is withdrawn, not left dangling.
const byHand = order(north, "Thermostat bloqué", since + 30);
actions.propose(id, { now });
gmao.transitionWorkOrder(id, byHand.id, "triaged", { notifyCustomer: false });
assert.equal(actions.propose(id, { now }).withdrawn, 1);
assert.ok(!pending().some((a) => a.workOrderId === byHand.id));

// ── A slot is found by rule, inside the deadline when one is left ─────────────
const friday = new Date(2026, 10, 20, 12).getTime();
const monday = new Date(2026, 10, 23, 9).getTime(), tuesday = new Date(2026, 10, 24, 9).getTime();
// Never today, never a weekend: Friday noon gives Monday morning.
assert.deepEqual(proposeSlot({ now: friday, deadline: friday + 5 * DAY }), { at: monday, load: 0, sameSite: 0, late: false });
// A day that already takes the team to that site wins over an earlier empty one.
assert.deepEqual(proposeSlot({ now: friday, deadline: friday + 5 * DAY, siteId: "s", visits: [{ at: tuesday + HOUR, siteId: "s" }] }), { at: tuesday, load: 1, sameSite: 1, late: false });
// Planned work is spread: the least loaded day inside the window.
assert.equal(proposeSlot({ now: friday, deadline: friday + 5 * DAY, prefer: "even", visits: [{ at: monday, siteId: "x" }] }).at, tuesday);
// No working day left before the deadline: the first one, said to be late.
assert.deepEqual(proposeSlot({ now: friday, deadline: friday + DAY }), { at: monday, load: 0, sameSite: 0, late: true });

automation.savePolicy(id, { rule: "schedule_within", params: { days: 5, act: true }, clientId: zeta.id, approvedBy: "Owner", confirmed: true });
automation.savePolicy(id, { rule: "preventive_within_month", params: { act: true }, approvedBy: "Owner", confirmed: true });
order(north, "Visite lointaine", since + 10, { type: "preventive", preventiveDueAt: due + 120 * DAY });
now = Date.now() + HOUR;
const zetaJob = order(south, "Fuite condensats", Date.now() + 10);
actions.propose(id, { now });
// Written for one client, the slot rule prepares slots for that client only.
assert.deepEqual(pending("slot").map((a) => a.workOrderId), [zetaJob.id]);
const slot = pending("slot")[0];
assert.ok(slot.scheduledAt > now && slot.scheduledAt <= slot.deadline && !slot.late && ![0, 6].includes(new Date(slot.scheduledAt).getDay()) && slot.draft === null);
// The visit date falls in the month the visit is due; a visit due months away is not proposed yet.
const visit = pending("visit");
assert.deepEqual(visit.map((a) => a.workOrderId), [planned.id]);
assert.equal(new Date(visit[0].scheduledAt).getUTCMonth(), new Date(due).getUTCMonth());
// Approving is the calendar change a person would have made; nothing is sent.
const before = db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n;
// Review 25: a slot past a year is refused like a past one, by the rule the approval card applies too.
assert.throws(() => actions.decide(id, { id: slot.id, decision: "approve", confirmed: true, scheduledAt: Date.now() + 400 * DAY }), /Choose a slot within a year/);
assert.throws(() => actions.decide(id, { id: slot.id, decision: "approve", confirmed: true, scheduledAt: Date.now() - 2 * DAY }), /Choose a slot in the future/);
// Review 30, item 14: by the clock, not only by the day.
assert.throws(() => actions.decide(id, { id: slot.id, decision: "approve", confirmed: true, scheduledAt: Date.now() - 60000 }), /Choose a slot in the future/);
// Review 28, item 8: main checks the slot that would be booked even when the owner left it as proposed.
db.prepare("UPDATE gmao_actions SET payload=json_set(payload,'$.scheduledAt',?) WHERE id=?").run(Date.now() - 2 * DAY, slot.id);
assert.throws(() => actions.decide(id, { id: slot.id, decision: "approve", confirmed: true }), /Choose a slot in the future/);
db.prepare("UPDATE gmao_actions SET payload=json_set(payload,'$.scheduledAt',?) WHERE id=?").run(slot.scheduledAt, slot.id);
const moved = actions.decide(id, { id: slot.id, decision: "approve", confirmed: true, scheduledAt: slot.scheduledAt + HOUR });
assert.equal(moved.decision, "owner_edited");
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(zetaJob.id).scheduled_at, slot.scheduledAt + HOUR);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n, before);

// ── Letting a kind go without asking is earned, named, scoped and revocable ───
assert.throws(() => actions.setAutonomy(id, { kind: "slot", enabled: true, confirmed: true, approvedBy: "Owner" }), /10 approvals/);
assert.throws(() => actions.setAutonomy(id, { kind: "quote", enabled: true, confirmed: true, approvedBy: "Owner" }), /always waits/);
let stamp = Date.now() + 100;
const approveSlots = (count) => {
  for (let i = 0; i < count; i++) {
    const w = order(south, `Demande ${i}`, stamp++);
    actions.propose(id, { now: stamp + HOUR });
    actions.decide(id, { id: pending("slot").find((a) => a.workOrderId === w.id).id, decision: "approve", confirmed: true });
  }
};
// A changed approval does not count: ten unchanged in a row are needed after it.
approveSlots(9);
assert.equal(actions.autonomy(id).find((k) => k.kind === "slot").streak, 9);
assert.equal(actions.autonomy(id).find((k) => k.kind === "slot").offered, false);
approveSlots(1);
const offer = actions.autonomy(id).find((k) => k.kind === "slot");
assert.deepEqual([offer.streak, offer.offered], [10, true]);
assert.ok(brief(id, { now: stamp + HOUR }).sections.decide.some((l) => l.code === "action_autonomy_offered" && l.params.kind === "slot"));
assert.throws(() => actions.setAutonomy(id, { kind: "slot", enabled: true, approvedBy: "Owner" }), /confirm/i);
assert.throws(() => actions.setAutonomy(id, { kind: "slot", enabled: true, confirmed: true }), /Name who approves/);
// Trust earned on slots says nothing about acknowledgements, and one client's run is counted apart.
assert.throws(() => actions.setAutonomy(id, { kind: "acknowledge", enabled: true, confirmed: true, approvedBy: "Owner" }), /10 approvals/);
assert.throws(() => actions.setAutonomy(id, { kind: "slot", clientId: acme.id, enabled: true, confirmed: true, approvedBy: "Owner" }), /10 approvals/);
// A proposal that was already waiting stays the owner's to decide.
const waitingJob = order(south, "Déjà en attente", stamp++);
actions.propose(id, { now: stamp + HOUR });
await new Promise((r) => setTimeout(r, 5));
actions.setAutonomy(id, { kind: "slot", clientId: zeta.id, enabled: true, confirmed: true, approvedBy: "R. Martin" });
assert.deepEqual(actions.propose(id, { now: stamp + HOUR }), { proposed: 0, applied: 0, withdrawn: 0 });
assert.ok(pending("slot").some((a) => a.workOrderId === waitingJob.id));
// From then on, that kind goes without asking for that client: carried out, named, shown as done.
const auto = order(south, "Demande suivante", stamp++);
// (Its acknowledgement, a kind the owner did not let go, is prepared and waits as before.)
assert.deepEqual(actions.propose(id, { now: stamp + HOUR }), { proposed: 1, applied: 1, withdrawn: 0 });
assert.ok(pending("acknowledge").some((a) => a.workOrderId === auto.id));
const carried = actions.carriedOut(id).find((a) => a.workOrderId === auto.id);
assert.deepEqual([carried.decision, carried.decidedBy], ["auto", "R. Martin"]);
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(auto.id).scheduled_at, carried.scheduledAt);
assert.ok(brief(id, { now: stamp + HOUR }).sections.done.some((l) => l.code === "actions_carried_out" && l.refs.some((r) => r.id === carried.id && r.reversible)));
const logged = db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action='gmao.action' AND status='auto'").get(id);
assert.equal(JSON.parse(logged.extra).approvedBy, "R. Martin");
// A restored copy shows nothing as carried out without asking: that decision was taken in the original.
const copy = portability.importBundle(portability.exportBundle(id));
assert.deepEqual(actions.carriedOut(copy.id).map((a) => a.kind), []);
assert.equal(brief(copy.id, { now: stamp + HOUR }).sections.done.some((l) => l.code === "actions_carried_out"), false);
// A text that failed the check never qualifies, whatever the owner allowed.
assert.equal(actions.goesWithoutAsking({ grounded: false, createdAt: 2 }, { enabledAt: 1 }), false);
assert.equal(actions.goesWithoutAsking({ grounded: true, createdAt: 2 }, { enabledAt: 1 }), true);
assert.equal(actions.goesWithoutAsking({ grounded: true, createdAt: 2 }, null), false);
// Undoing takes the slot back and ends the permission: the trust it rested on was wrong.
assert.throws(() => actions.undo(id, { id: carried.id }), /Confirm/);
// It is a person's act, like the permission it ends: with no name nothing is taken back and the permission stands.
// (A take-back that named nobody left the log, the dossier's history and the end of the permission unsigned.)
for (const nobody of [undefined, "", "   "]) assert.throws(() => actions.undo(id, { id: carried.id, confirmed: true, decidedBy: nobody }), /Name who approves this/);
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(auto.id).scheduled_at, carried.scheduledAt);
assert.deepEqual(actions.autonomy(id).find((k) => k.kind === "slot").scopes.map((s) => s.enabledBy), ["R. Martin"]);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.actionAutonomy' AND status='disabled'").get(id).n, 0);
actions.undo(id, { id: carried.id, confirmed: true, decidedBy: "  C. Durand " });
assert.equal(db.prepare("SELECT scheduled_at FROM gmao_work_orders WHERE id=?").get(auto.id).scheduled_at, null);
assert.deepEqual(actions.autonomy(id).find((k) => k.kind === "slot").scopes, []);
// Whose act it was is on the action, in the log for the take-back and for the permission it ended, and in the
// dossier's history on the line that took the slot off the planning.
const signed = (action, status) => db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action=? AND status=?").all(id, action, status).map((e) => JSON.parse(e.extra));
assert.equal(db.prepare("SELECT decided_by FROM gmao_actions WHERE id=?").get(carried.id).decided_by, "C. Durand");
assert.deepEqual(signed("gmao.action", "undone").map((e) => [e.actionId, e.approvedBy]), [[carried.id, "C. Durand"]]);
assert.deepEqual(signed("gmao.actionAutonomy", "disabled").map((e) => [e.reason, e.approvedBy]), [["undo", "C. Durand"]]);
assert.deepEqual(db.prepare("SELECT actor_name FROM gmao_work_order_events WHERE company_id=? AND work_order_id=? AND note='Créneau proposé annulé'").all(id, auto.id).map((e) => e.actor_name), ["C. Durand", "C. Durand"]);
const after = order(south, "Après annulation", stamp++);
assert.equal(actions.propose(id, { now: stamp + HOUR }).applied, 0);
assert.ok(pending("slot").some((a) => a.workOrderId === after.id));
// A notice prepared for a client is not taken back from here.
assert.throws(() => actions.undo(id, { id: read.id, confirmed: true }), /cannot be undone here/);
// Turning the instruction's action off withdraws what it had prepared.
automation.savePolicy(id, { id: acting.id, rule: "acknowledge_within", params: { hours: 4 }, approvedBy: "Owner", confirmed: true });
const quiet = order(north, "Sans action", Date.now() + 50);
actions.propose(id, { now: Date.now() + HOUR });
assert.ok(!pending("acknowledge").some((a) => a.workOrderId === quiet.id));

// ── A planned visit is announced with its own date, and announced again if it moves ──
const [announce] = automation.savePolicy(id, { rule: "announce_before", params: { days: 2, act: true }, approvedBy: "Owner", confirmed: true }).filter((p) => p.rule === "announce_before");
const base = Date.now() + HOUR, soon = new Date(base + 3 * DAY); soon.setHours(14, 30, 0, 0);
const visited = order(north, "Remplacement filtre", base - HOUR, { clientOiNumber: "OI-2026-020" });
gmao.updateWorkOrder(id, visited.id, { scheduledAt: soon.getTime() });
actions.propose(id, { now: base, locale: "fr" });
const told = pending("announce").find((a) => a.workOrderId === visited.id);
// The text states the recorded day and hour, and the check agrees.
assert.ok(told.grounded && told.draft.includes("OI-2026-020") && told.draft.includes("14h30") && told.slot === soon.getTime(), told.draft);
assert.equal(told.deadline, soon.getTime() - 2 * DAY);
// A model that moves the hour is caught; going back to the fixed wording is always possible.
const moved2 = actions.setDraft(id, { id: told.id, drafter: "model", text: told.draft.replace("14h30", "15h30") });
assert.deepEqual([moved2.grounded, moved2.issues.map((i) => i.kind)], [false, ["time"]]);
assert.deepEqual([actions.setDraft(id, { id: told.id, drafter: "template" }).draft, actions.setDraft(id, { id: told.id, drafter: "template" }).grounded], [told.draft, true]);
actions.decide(id, { id: told.id, decision: "approve", confirmed: true });
// Told this date: the instruction is satisfied and nothing is prepared again.
assert.equal(automation.findings(id, { now: soon.getTime() - DAY }).some((f) => f.policy.id === announce.id && f.orders.some((o) => o.id === visited.id)), false);
actions.propose(id, { now: base + 1 });
assert.ok(!pending("announce").some((a) => a.workOrderId === visited.id));
// The visit moves: the client was told another date, so the breach returns and a new announcement is prepared.
gmao.updateWorkOrder(id, visited.id, { scheduledAt: soon.getTime() + DAY });
assert.equal(automation.findings(id, { now: soon.getTime() }).some((f) => f.policy.id === announce.id && f.orders.some((o) => o.id === visited.id)), true);
actions.propose(id, { now: base + 2 });
assert.equal(pending("announce").find((a) => a.workOrderId === visited.id).slot, soon.getTime() + DAY);
// Review 25: the card says the team reads the owner's reason, and it does. Refused with a reason, the announcement is
// in the brief's history with it; when the visit moves again, the next announcement for this work order carries it,
// on its line in the brief and in the model call that rewords it.
const refusedAnnounce = pending("announce").find((a) => a.workOrderId === visited.id);
actions.decide(id, { id: refusedAnnounce.id, decision: "dismiss", confirmed: true, decidedBy: "Owner", reason: "Le client préfère être appelé." });
const declinedLine = brief(id, { now: base + 3 }).sections.done.find((l) => l.code === "actions_declined");
assert.deepEqual([declinedLine.refs.find((r) => r.id === refusedAnnounce.id).declined.reason, declinedLine.refs.find((r) => r.id === refusedAnnounce.id).label], ["Le client préfère être appelé.", refusedAnnounce.label]);
gmao.updateWorkOrder(id, visited.id, { scheduledAt: soon.getTime() + 2 * DAY });
actions.propose(id, { now: base + 2 });
const nextAnnounce = pending("announce").find((a) => a.workOrderId === visited.id);
assert.equal(nextAnnounce.slot, soon.getTime() + 2 * DAY);
assert.deepEqual([nextAnnounce.declined.reason, nextAnnounce.declined.by], ["Le client préfère être appelé.", "Owner"]);
const askedAgain = brief(id, { now: base + 3 }).sections.decide.flatMap((l) => l.refs).find((r) => r.id === nextAnnounce.id);
assert.equal(askedAgain.declined.reason, "Le client préfère être appelé.");
const rewording = proposalRewordPrompt(askedAgain);
assert.ok(rewording.includes("<<<\nLe client préfère être appelé.\n>>>") && rewording.includes(askedAgain.draft), rewording);
assert.ok(rewording.indexOf("Le client préfère") < rewording.indexOf("Message:"), "the reason comes before the message, apart from it");
assert.equal(proposalRewordPrompt({ draft: askedAgain.draft }).includes("Owner's reason"), false, "nothing is said of a refusal there was not");
// A visit far ahead is not drafted yet.
const later = order(north, "Contrôle annuel", base - HOUR);
gmao.updateWorkOrder(id, later.id, { scheduledAt: base + 40 * DAY });
actions.propose(id, { now: base + 3 });
assert.ok(!pending("announce").some((a) => a.workOrderId === later.id));

// ── A finding's follow-up is offered to the client only by the owner's decision ──
const { prepareFollowup } = await import("../../../src/main/db/repos/gmaoNotices.js");
const casework = await import("../../../src/main/db/repos/gmaoCasework.js");
const finding = casework.saveRecord(id, { kind: "equipment", workOrderId: visited.id, data: { label: "CTA-01", outcome: "degraded", nextAction: "remplacer la courroie" } });
const next = prepareFollowup(id, { recordId: finding.id, confirmed: true, locale: "fr" });
const offer2 = pending("followup_offer")[0];
assert.ok(offer2.grounded && offer2.draft.includes("CTA-01") && offer2.draft.includes("remplacer la courroie") && offer2.workOrderId === visited.id, offer2.draft);
// Asking twice prepares one offer; the follow-up order itself gets no acknowledgement: nobody requested it.
prepareFollowup(id, { recordId: finding.id, confirmed: true, locale: "fr" });
assert.equal(pending("followup_offer").length, 1);
assert.ok(!db.prepare("SELECT 1 FROM gmao_actions WHERE company_id=? AND kind='acknowledge' AND work_order_id=?").get(id, next.id));
// An offer of further work can never be let go alone, and the contract's approval does not cover it.
assert.throws(() => actions.setAutonomy(id, { kind: "followup_offer", enabled: true, confirmed: true, approvedBy: "Owner" }), /always waits/);
requests.length = 0;
actions.decide(id, { id: offer2.id, decision: "approve", confirmed: true });
assert.deepEqual(await delivery.sendStatusMails(id), { sent: 0, held: 0 });
assert.equal(db.prepare("SELECT delivery_status FROM gmao_customer_notifications WHERE notification_type=?").get("followup-" + offer2.id).delivery_status, "ready");
// The owner sees how each kind was decided so far.
const tally = Object.fromEntries(actions.autonomy(id).map((k) => [k.kind, k.record]));
// (The slot that went alone was undone: it counts as turned down, not as done alone.)
assert.deepEqual([tally.slot.unchanged >= 10, tally.slot.corrected, tally.slot.rejected, tally.slot.alone, tally.acknowledge.corrected, tally.acknowledge.rejected, tally.followup_offer.unchanged], [true, 1, 1, 0, 1, 1, 1]);
// ── A slot is never proposed on a day its technician is away ─────────────────
{
  const availability = await import("../../../src/main/db/repos/gmaoAvailability.js");
  const slots = () => actions.waiting(id).filter((a) => a.kind === "slot" && a.scheduledAt);
  const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const mineNow = slots();
  assert.ok(mineNow.length, "a slot is waiting to test with");
  {
    const target = mineNow[0], who = "Technicien Absent";
    db.prepare("UPDATE gmao_work_orders SET assignee_human=? WHERE id=?").run(who, target.workOrderId);
    availability.save(id, { technician: who, fromDay: dayOf(target.scheduledAt), createdBy: "Owner" });
    db.prepare("DELETE FROM gmao_actions WHERE id=?").run(target.id);
    actions.propose(id, { now: Date.now(), locale: "fr" });
    const again = slots().find((a) => a.workOrderId === target.workOrderId);
    assert.ok(again && dayOf(again.scheduledAt) !== dayOf(target.scheduledAt), "the slot moved off the day of absence");
  }
}
// ── A permission switched off in the settings ────────────────────────────────
// Ending a permission is a person's act like granting it (review 64): with no name it stands, and named, the log
// says who ended it. (Switched off by nobody, the log held an end of permission nobody had decided.)
db.prepare("INSERT INTO gmao_action_autonomy(company_id,kind,client_id,enabled_at,enabled_by) VALUES(?,?,?,?,?) ON CONFLICT(company_id,kind,client_id) DO UPDATE SET enabled_by=excluded.enabled_by").run(id, "slot", "", Date.now(), "R. Martin");
const standing = () => actions.autonomy(id).find((k) => k.kind === "slot").scopes.filter((s) => !s.clientId).map((s) => s.enabledBy);
const ended = () => db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action='gmao.actionAutonomy' AND status='disabled'").all(id).map((e) => JSON.parse(e.extra)).filter((e) => e.reason !== "undo");
const endedBefore = ended().length;
assert.deepEqual(standing(), ["R. Martin"]);
for (const nobody of [undefined, "", "   "]) assert.throws(() => actions.setAutonomy(id, { kind: "slot", enabled: false, approvedBy: nobody }), /Name who approves this/);
assert.deepEqual([standing(), ended().length], [["R. Martin"], endedBefore]);
actions.setAutonomy(id, { kind: "slot", enabled: false, approvedBy: "  C. Durand " });
assert.deepEqual([standing(), ended().slice(endedBefore).map((e) => e.approvedBy)], [[], ["C. Durand"]]);

console.log("Maintenance actions passed");
