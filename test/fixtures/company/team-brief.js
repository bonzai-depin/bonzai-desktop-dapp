import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as issues from "../../../src/main/db/repos/issues.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import * as standing from "../../../src/main/db/repos/teamStanding.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import * as gmaoOps from "../../../src/main/db/repos/gmaoOperations.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import { brief, markSeen, understand as understandWith, file } from "../../../src/main/db/repos/teamBrief.js";
import { proposalRewordPrompt } from "../../../src/shared/maintenanceDrafts.js";
import { standIn } from "./stand-in-reader.js";
// Every sentence is read as in the app: a reading first (here the stand-in for the local model), then the repository, which holds it to the sentence.
const understand = (id, o) => understandWith(id, { reading: standIn(o.text), ...o });
import * as teamSales from "../../../src/main/db/repos/teamSales.js";
import { salesNotice } from "../../../src/shared/salesDesk.js";
import { checkGrounding } from "../../../src/shared/grounding.js";
import { providerName } from "../../../src/shared/providerName.js";
import * as goalsRepo from "../../../src/main/db/repos/goals.js";
import * as connectorsRepo from "../../../src/main/db/repos/connectors.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const DAY = 86400000, now = Date.now();
const team = (id, profile) => companies.save({ ...makeCharter({ name: id, mission: "Serve customers" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile, channels: profile === "revenue" ? [{ key: "revenue", view: "sales" }] : [{ key: "customer-inbox", view: "issues" }] } });
const codes = (b, section) => Object.fromEntries(b.sections[section].map((l) => [l.code, l.count]));
const audited = (id, action) => db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action=?").get(id, action).n;
const age = (id, key, days) => { const r = db.prepare("SELECT data FROM company_sales_records WHERE id=?").get(key), d = JSON.parse(r.data); d.history = d.history.map((h) => ({ ...h, at: now - days * DAY })); db.prepare("UPDATE company_sales_records SET data=?, updated_at=? WHERE id=?").run(JSON.stringify(d), now - days * DAY, key); };

// ── A team with no typed records still opens on a brief ──────────────────────
// A support team keeps tasks only. Its brief must tell the owner what waits and what drifts
// without them reading a list.
team("support", "support");
assert.equal(brief("support", { now }).empty, true);
assert.deepEqual(brief("support", { now }).domains, ["team"]);
const stuck = issues.create("support", { title: "Répondre au client Nord", assigneeRole: "CEO", createdBy: "user" });
db.prepare("UPDATE issues SET status='blocked', last_error='x' WHERE id=?").run(stuck.id);
const slow = issues.create("support", { title: "Préparer la synthèse", assigneeRole: "CEO", createdBy: "user", dueAt: now - DAY });
db.prepare("UPDATE issues SET status='in_progress', updated_at=? WHERE id=?").run(now - 6 * DAY, slow.id);
let b = brief("support", { now });
assert.deepEqual(codes(b, "watch"), { tasks_blocked: 1, tasks_overdue: 1 });
// Every figure opens on the records it counted.
assert.deepEqual(b.sections.watch[0].refs.map((r) => r.id), [stuck.id]);

// A standing instruction is written as a sentence, read back as a rule, and saved only when named.
const heard = understand("support", { text: "Signale toute tâche en cours sans changement depuis 3 jours", now });
assert.deepEqual([heard.kind, heard.rule.rule, heard.rule.params.days], ["rule", "task_stalled", 3]);
assert.throws(() => standing.saveRule("support", { ...heard.rule, approvedBy: "Camille" }), /confirm/i);
assert.throws(() => standing.saveRule("support", { ...heard.rule, confirmed: true }), /Name who/);
standing.saveRule("support", { ...heard.rule, sentence: heard.text, confirmed: true, approvedBy: "Camille" });
assert.equal(audited("support", "team.rule"), 1);
b = brief("support", { now });
assert.deepEqual([b.sections.watch[0].code, b.sections.watch[0].params.rule, b.sections.watch[0].refs[0].id], ["rule_breach", "task_stalled", slow.id]);
// A team without customer cases cannot be given a sales instruction: it would watch nothing.
assert.equal(understand("support", { text: "Relance tout devis sous 7 jours", now }).kind, "task");
assert.throws(() => standing.saveRule("support", { rule: "followup_within", params: { days: 7 }, confirmed: true, approvedBy: "Camille" }), /keeps no records/);
// A question is answered from the tasks, with the tasks counted.
const q = understand("support", { text: "Combien de tâches bloquées ?", now });
assert.deepEqual([q.kind, q.count, q.refs[0].id], ["answer", 1, stuck.id]);

// ── Sales: a case comes from a sentence, not from a blank form ───────────────
team("sales", "revenue");
assert.deepEqual(brief("sales", { now }).domains, ["team", "sales"]);
const read = understand("sales", { text: "Dupont Clim demande un devis pour trois climatiseurs, 12 000 €, relancer vendredi", now });
assert.equal(read.kind, "proposal");
const f = read.proposal.fields;
// Each value says where it came from: the words of the sentence, or a fixed default.
assert.deepEqual([f.customer.value, f.customer.source.kind], ["Dupont Clim", "sentence"]);
assert.deepEqual([f.amountCents.value, f.amountCents.source.quote], [1200000, "12 000 €"]);
assert.deepEqual([f.type.value, f.stage.value, f.stage.source.kind], ["opportunity", "enquiry", "rule"]);
assert.equal(new Date(f.nextAt.value).getDay(), 5);
assert.ok(f.nextAt.value > now && f.nextAt.source.quote === "vendredi");
assert.equal(f.scope.value, read.text);
assert.deepEqual(read.proposal.questions, []);
// Nothing is written until the owner confirms.
assert.equal(sales.snapshot("sales").records.length, 0);
const values = (fields, change = {}) => ({ ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.value])), ...change });
assert.throws(() => file("sales", { domain: "sales", fields: values(f), proposed: f, text: read.text }), /Confirm/);
const filed = file("sales", { domain: "sales", fields: values(f), proposed: f, text: read.text, confirmed: true });
const dupont = sales.snapshot("sales").records[0];
assert.deepEqual([dupont.id, dupont.customer, dupont.amountCents, dupont.origin.kind, dupont.origin.text], [filed.ref.id, "Dupont Clim", 1200000, "sentence", read.text]);
// A sentence that names nobody gets one plain question, not a form.
const anonymous = understand("sales", { text: "Une réclamation sur la facture de mars", now });
assert.deepEqual(anonymous.proposal.questions, [{ field: "customer", code: "who" }]);
assert.equal(anonymous.proposal.fields.type.value, "complaint");
// The second time, a customer already met is recognised from the team's own history.
assert.equal(understand("sales", { text: "Nouvelle demande de Dupont Clim pour un contrat d’entretien", now }).proposal.fields.customer.source.kind, "history");
// The owner's correction is remembered: the same words read right the next time, and say why.
const short = understand("sales", { text: "Garage Martin veut un devis pour une borne", now });
assert.equal(short.proposal.fields.customer.value, "Garage Martin");
const fixed = file("sales", { domain: "sales", fields: values(short.proposal.fields, { customer: "Garage Martin & Fils SARL" }), proposed: short.proposal.fields, text: short.text, confirmed: true });
assert.deepEqual(fixed.learned, [{ field: "customer", heard: "Garage Martin", meant: "Garage Martin & Fils SARL" }]);
const again = understand("sales", { text: "Garage Martin demande une deuxième borne", now }).proposal.fields.customer;
assert.deepEqual([again.value, again.source.kind, again.source.quote], ["Garage Martin & Fils SARL", "correction", "Garage Martin"]);
// Filing a name that a correction already applied teaches nothing new, and a proposal that read no customer does not fail.
const againProposal = understand("sales", { text: "Garage Martin demande une troisième borne", now });
assert.deepEqual(file("sales", { domain: "sales", fields: values(againProposal.proposal.fields, { nextAt: now + 5 * DAY }), proposed: againProposal.proposal.fields, text: againProposal.text, confirmed: true }).learned, []);
assert.deepEqual(file("sales", { domain: "sales", fields: { type: "opportunity", stage: "enquiry", title: "Borne", customer: "Hôtel du Parc", scope: "Borne", nextAt: now + 5 * DAY }, proposed: {}, text: "Borne pour l’hôtel", confirmed: true }).learned, []);
// A correction applies to the words it was learned on. A customer on file whose longer name holds those words stays that customer.
sales.saveRecord("sales", { type: "opportunity", stage: "enquiry", title: "Four", customer: "Boulangerie Martin", scope: "Four à remplacer", nextAt: now + 5 * DAY });
const whole = understand("sales", { text: "Boulangerie Martin demande un devis pour une chambre froide", now }).proposal.fields.customer;
assert.equal(whole.value, "Boulangerie Martin", "an exact customer on file is not renamed by a correction learned on part of its name");
standing.forget("sales", { domain: "sales", field: "customer", heard: "Garage Martin", confirmed: true });
assert.equal(standing.corrections("sales").length, 0);

// ── It notices what the cases show without being asked ───────────────────────
const offer = sales.saveRecord("sales", { type: "opportunity", stage: "proposal", title: "Pompe à chaleur atelier", customer: "Atelier Roux", scope: "PAC 14 kW", amountCents: 845000 });
age("sales", offer.id, 20);
const complaint = sales.saveRecord("sales", { type: "complaint", stage: "enquiry", title: "Retard de livraison", customer: "Atelier Roux", scope: "Livraison en retard" });
// The fixed wording of a follow-up or a reply passes the check every prepared text goes through, in English as in French:
// otherwise each one would ask the owner to tick that he read it.
for (const locale of ["fr", "en"]) for (const kind of ["followup", "reply"]) {
  const record = sales.snapshot("sales").records.find((r) => r.id === (kind === "reply" ? complaint.id : offer.id));
  const checked = checkGrounding(salesNotice(kind, record, providerName(companies.getById("sales")?.name), locale).text, teamSales.facts("sales", { recordId: record.id }));
  assert.deepEqual(checked.issues, [], `${kind} in ${locale}`);
}
age("sales", complaint.id, 9);
b = brief("sales", { now });
assert.deepEqual(codes(b, "watch"), { offers_unanswered: 1, complaints_open: 1 });
assert.equal(b.sections.watch.find((l) => l.code === "offers_unanswered").refs[0].id, offer.id);
// A question about money is the sum of the cases listed with it.
const total = understand("sales", { text: "Quel est le montant des devis en attente ?", now });
assert.deepEqual([total.kind, total.count, total.sum, total.refs.map((r) => r.id)], ["answer", 1, 845000, [offer.id]]);
assert.equal(understand("sales", { text: "Combien de réclamations ouvertes ?", now }).count, 1);

// One customer's own delay opens a case with its follow-up date, and a question about delays stays a question.
const oneOff = understand("sales", { text: "Atelier Nord demande un devis pour 12 000 €, relancer dans 5 jours", now });
assert.deepEqual([oneOff.kind, oneOff.proposal?.kind, !!oneOff.proposal?.fields.nextAt.value], ["proposal", "case", true]);
assert.equal(understand("sales", { text: "Quels devis sont à relancer sous 7 jours ?", now }).kind, "answer");

// ── Standing instructions prepare the action, and the owner decides ──────────
const follow = understand("sales", { text: "Toujours préparer la relance d’un devis resté sans réponse sous 7 jours", now });
assert.deepEqual([follow.kind, follow.rule.rule, follow.rule.params.days, follow.rule.params.act], ["rule", "followup_within", 7, true]);
standing.saveRule("sales", { ...follow.rule, sentence: follow.text, confirmed: true, approvedBy: "Camille" });
assert.deepEqual(standing.propose("sales", { now, locale: "fr" }), { prepared: 1, applied: 0, withdrawn: 0, refreshed: 0 });
// Running it again prepares nothing twice.
assert.equal(standing.propose("sales", { now, locale: "fr" }).prepared, 0);
b = brief("sales", { now });
const draft = b.sections.decide.find((l) => l.code === "actions_proposed" && l.params.kind === "followup").refs[0];
// The draft states the subject, the day and the amount of the case, and every one of them is on record.
assert.match(draft.draft, /Pompe à chaleur atelier/);
assert.match(draft.draft, /8 450 € hors taxes/);
assert.deepEqual([draft.grounded, draft.external, draft.reversible], [true, true, false]);
// A text for a customer that states a fact the case does not carry is refused until a person has read it.
const edited = standing.setDraft("sales", { id: draft.id, text: draft.draft.replace("8 450", "9 900"), drafter: "model" });
assert.deepEqual([edited.grounded, edited.issues[0].kind], [false, "number"]);
assert.throws(() => standing.decide("sales", { id: draft.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), /Read this message/);
// What is approved is held to the company register (review 14 R3): another team of the business keeps another email
// for this customer, and a text that names either waits for the owner's choice, whoever wrote it.
companies.save({ ...makeCharter({ name: "Atelier Maintenance", mission: "Maintain" }), id: "sales-upkeep", name: "Atelier Maintenance", status: "active" });
register.join("sales", { teamId: "sales-upkeep", joinedBy: "Camille" });
gmaoOps.saveClient("sales", { name: "Atelier Nord", email: "contact@atelier-nord.example" });
gmaoOps.saveClient("sales-upkeep", { name: "Atelier Nord", email: "achats@atelier-nord.example" });
standing.setDraft("sales", { id: draft.id, text: `${draft.draft}\nVotre contact : achats@atelier-nord.example.`, drafter: "owner" });
assert.throws(() => standing.decide("sales", { id: draft.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), /Waiting for the owner: the email of Atelier Nord is disputed/);
companies.dissolve("sales-upkeep");
db.prepare("DELETE FROM gmao_clients WHERE company_id='sales'").run();
standing.setDraft("sales", { id: draft.id, text: draft.draft, drafter: "owner" });
standing.decide("sales", { id: draft.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
const after = sales.snapshot("sales").records.find((r) => r.id === offer.id);
// Approving files the text with the case. Nothing is sent: the app has no way to send it.
assert.deepEqual([after.messages.length, after.messages[0].kind, after.messages[0].by], [1, "followup", "Camille"]);
assert.deepEqual(brief("sales", { now }).sections.decide.filter((l) => l.code === "actions_proposed"), []);
// A text for a customer can never be let go without asking, however often it was approved.
assert.equal(standing.autonomy("sales").find((k) => k.kind === "followup").earnable, false);
assert.throws(() => standing.setAutonomy("sales", { kind: "followup", enabled: true, confirmed: true, approvedBy: "Camille" }), /always waits/);
// The saved case keeps the filed message through a later edit in the form.
const kept = sales.saveRecord("sales", { ...after, nextAt: now + 3 * DAY });
assert.equal(kept.messages.length, 1);

// ── The earned rule: offered after ten unchanged approvals, revocable, internal only ──
standing.saveRule("sales", { rule: "next_date_within", params: { days: 5, act: true }, confirmed: true, approvedBy: "Camille" });
const make = (n) => sales.saveRecord("sales", { type: "opportunity", stage: "enquiry", title: `Demande ${n}`, customer: `Client ${n}`, scope: "Demande" });
for (let n = 1; n <= 10; n++) make(n);
standing.propose("sales", { now });
let plans = standing.waiting("sales").filter((a) => a.kind === "plan_followup");
// Martin, the complaint and the ten new cases have no date; Dupont and the offer already have one.
assert.equal(plans.length, 12);
assert.throws(() => standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" }), /after 10 approvals/);
for (const a of plans.slice(0, 9)) standing.decide("sales", { id: a.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.deepEqual([standing.autonomy("sales").find((k) => k.kind === "plan_followup").streak, standing.autonomy("sales").find((k) => k.kind === "plan_followup").offered], [9, false]);
// A changed approval breaks the run: the trust has to be earned again.
standing.decide("sales", { id: plans[9].id, decision: "approve", nextAt: now + 30 * DAY, confirmed: true, decidedBy: "Camille" });
assert.equal(standing.autonomy("sales").find((k) => k.kind === "plan_followup").streak, 0);
for (const a of plans.slice(10)) standing.decide("sales", { id: a.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
for (let n = 11; n <= 18; n++) make(n);
standing.propose("sales", { now });
plans = standing.waiting("sales").filter((a) => a.kind === "plan_followup");
for (const a of plans) standing.decide("sales", { id: a.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
b = brief("sales", { now });
const offerLine = b.sections.decide.find((l) => l.code === "autonomy_offered");
assert.deepEqual([offerLine.params.kind, offerLine.count], ["plan_followup", 10]);
// Nothing goes alone until the owner turns it on by name.
make(21);
assert.equal(standing.propose("sales", { now }).applied, 0);
standing.decide("sales", { id: standing.waiting("sales")[0].id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.throws(() => standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true }), /Name who/);
standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" });
const lone = make(22);
// Only what is prepared after the permission goes alone.
assert.deepEqual(standing.propose("sales", { now: Date.now() + 1 }), { prepared: 1, applied: 1, withdrawn: 0, refreshed: 0 });
const dated = sales.snapshot("sales").records.find((r) => r.id === lone.id);
assert.ok(dated.nextAt > now);
// What went alone is in "done by the team", and can be taken back; taking it back removes the permission.
b = brief("sales", { now });
const alone = b.sections.done.find((l) => l.code === "actions_carried_out" && l.params.kind === "plan_followup").refs.find((r) => r.decision === "auto");
assert.equal(alone.recordId, lone.id);
standing.undo("sales", { id: alone.id, confirmed: true, decidedBy: "Camille" });
assert.equal(sales.snapshot("sales").records.find((r) => r.id === lone.id).nextAt, null);
assert.equal(standing.autonomy("sales").find((k) => k.kind === "plan_followup").enabled, false);
assert.ok(audited("sales", "team.autonomy") >= 2);

// Taking back an action the owner approved himself ends the standing approval too: the next one waits for him.
standing.propose("sales", { now });
for (let i = 0; i < 12; i++) { const w = standing.waiting("sales").find((a) => a.kind === "plan_followup") || (make(100 + i), standing.propose("sales", { now }), standing.waiting("sales").find((a) => a.kind === "plan_followup")); standing.decide("sales", { id: w.id, decision: "approve", confirmed: true, decidedBy: "Camille" }); }
standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" });
const byHandB7 = make(150);
standing.setAutonomy("sales", { kind: "plan_followup", enabled: false });
standing.propose("sales", { now });
const mineB7 = standing.waiting("sales").find((a) => a.recordId === byHandB7.id);
const approvedB7 = standing.decide("sales", { id: mineB7.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" });
standing.undo("sales", { id: approvedB7.id, confirmed: true, decidedBy: "Camille" });
assert.equal(standing.autonomy("sales").find((k) => k.kind === "plan_followup").enabled, false, "an undo ends the permission whoever approved the action");
// What was taken back holds for the state it was taken back on: the next load does not ask again, and the watch line still counts the case.
assert.deepEqual(standing.propose("sales", { now: Date.now() + 1 }), { prepared: 0, applied: 0, withdrawn: 0, refreshed: 0 }, "an undone action is not proposed again on the next load");
assert.ok(brief("sales", { now }).sections.watch.find((l) => l.code === "rule_breach" && l.params.rule === "next_date_within").refs.some((r) => r.id === byHandB7.id));
// Once the instruction's own period has passed again since, it is asked once more, saying when it was set aside, and it waits: it does not go alone.
const undoneAt = db.prepare("SELECT decided_at FROM company_team_actions WHERE id=?").get(approvedB7.id).decided_at;
assert.equal(standing.propose("sales", { now: undoneAt + 4 * DAY }).prepared, 0, "inside the instruction's five days it stays set aside");
const backAt = undoneAt + 5 * DAY + 1000;
assert.equal(standing.propose("sales", { now: backAt }).applied, 0);
const backB7 = standing.waiting("sales").find((a) => a.recordId === byHandB7.id);
assert.equal(backB7.setAside, undoneAt, "the proposal says when it was set aside");
standing.decide("sales", { id: backB7.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });
// Review 25: the refusal is in the brief's history with the reason the owner gave.
const refusedB7 = brief("sales", { now: Date.now() }).sections.done.find((l) => l.code === "actions_declined").refs.find((r) => r.id === backB7.id);
assert.deepEqual([refusedB7.declined.reason, refusedB7.declined.by, refusedB7.decision], ["Pas maintenant.", "Camille", "owner_dismissed"]);
for (const a of standing.waiting("sales")) standing.decide("sales", { id: a.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });
// What the owner dismissed is not prepared again for the same state of the case, and any edit of the case yields one proposal, not two.
assert.equal(standing.propose("sales", { now: Date.now() + 2 }).prepared, 0);
// The change comes after the decision: the decision is set a second back, so the test does not hang on both falling in one millisecond.
db.prepare("UPDATE company_team_actions SET decided_at=decided_at-1000 WHERE company_id='sales' AND record_id=?").run(byHandB7.id);
// An edit of what the proposal does not depend on leaves the dismissal standing; filing a text about the case is such an edit.
sales.saveRecord("sales", { ...sales.snapshot("sales").records.find((r) => r.id === byHandB7.id), scope: "Demande précisée" });
assert.equal(standing.propose("sales", { now: Date.now() + 3 }).prepared, 0, "the scope is not what a date proposal is written from");
sales.saveRecord("sales", { ...sales.snapshot("sales").records.find((r) => r.id === byHandB7.id), title: "Demande 150 précisée" });
assert.equal(standing.propose("sales", { now: Date.now() + 5 }).prepared, 1, "a later change of the case asks again");
// Review 25: the proposal prepared again for the case carries the owner's reason, for the brief and for the model call
// that rewords it.
const reoffered = standing.waiting("sales").find((a) => a.recordId === byHandB7.id);
assert.deepEqual([reoffered.declined.reason, reoffered.declined.by], ["Pas maintenant.", "Camille"]);
assert.equal(brief("sales", { now: Date.now() }).sections.decide.flatMap((l) => l.refs).find((r) => r.id === reoffered.id).declined.reason, "Pas maintenant.");
assert.match(proposalRewordPrompt(reoffered, "Bonjour, nous revenons vers vous.", "a company"), /Owner's reason for the earlier refusal:\n<<<\nPas maintenant\.\n>>>/);
sales.saveRecord("sales", { ...sales.snapshot("sales").records.find((r) => r.id === byHandB7.id), scope: "Demande précisée encore" });
assert.equal(standing.propose("sales", { now: Date.now() + 9 }).prepared, 0, "a second edit while a proposal waits adds none");
assert.equal(standing.waiting("sales").filter((a) => a.recordId === byHandB7.id).length, 1);
// A waiting proposal is only as good as the case it was written from: once the amount changes, it is withdrawn and prepared again.
sales.saveRecord("sales", { ...sales.snapshot("sales").records.find((r) => r.id === byHandB7.id), amountCents: 450000 });
assert.deepEqual(standing.propose("sales", { now: Date.now() + 11 }), { prepared: 1, applied: 0, withdrawn: 1, refreshed: 0 });
assert.equal(standing.waiting("sales").find((a) => a.recordId === byHandB7.id).declined.reason, "Pas maintenant.", "the reason goes on through a withdrawal");
assert.equal(standing.waiting("sales").filter((a) => a.recordId === byHandB7.id).length, 1);
standing.decide("sales", { id: standing.waiting("sales").find((a) => a.recordId === byHandB7.id).id, decision: "approve", confirmed: true, decidedBy: "Camille" });
// A follow-up approved once is prepared again when the offer goes quiet again: the instruction keeps working.
standing.propose("sales", { now: now + 30 * DAY, locale: "fr" });
const againB7 = brief("sales", { now: now + 30 * DAY }).sections.decide.find((l) => l.code === "actions_proposed" && l.params.kind === "followup");
assert.equal(againB7?.refs.some((r) => r.recordId === offer.id), true, "one approved follow-up does not silence the instruction for that offer");
for (const a of standing.waiting("sales")) standing.decide("sales", { id: a.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });

// ── "Since you last looked" ──────────────────────────────────────────────────
markSeen("sales", now);
const next = brief("sales", { now: now + 3 * DAY });
assert.equal(next.since, now);
// Removing an instruction withdraws what it had prepared and not yet decided.
make(23);
standing.propose("sales", { now });
assert.equal(standing.waiting("sales").length, 1);
const dateRule = standing.rules("sales").find((r) => r.rule === "next_date_within");
assert.throws(() => standing.removeRule("sales", { id: dateRule.id }), /Confirm/);
standing.removeRule("sales", { id: dateRule.id, confirmed: true });
assert.equal(standing.propose("sales", { now }).withdrawn, 1);
assert.equal(standing.waiting("sales").length, 0);

// ── A restored copy starts with nothing going alone, and what was decided stays decided ──
standing.saveRule("sales", { rule: "next_date_within", params: { days: 5, act: true }, confirmed: true, approvedBy: "Camille" });
standing.propose("sales", { now });
const waitingBefore = standing.waiting("sales").length;
assert.ok(waitingBefore > 0);
for (const a of standing.waiting("sales")) standing.decide("sales", { id: a.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });
// Earn the permission again in the original, to prove it does not travel.
for (let i = 0; i < 10; i++) { make(200 + i); standing.propose("sales", { now }); const w = standing.waiting("sales")[0]; standing.decide("sales", { id: w.id, decision: "approve", confirmed: true, decidedBy: "Camille" }); }
standing.setAutonomy("sales", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" });
const copy = portability.importBundle(JSON.parse(JSON.stringify(portability.exportBundle("sales"))));
assert.equal(standing.autonomy(copy.id).some((k) => k.enabled), false, "a standing approval is earned again in the copy");
// What the owner decided travels as history, marked imported, and counts for nothing in the copy: no run of approvals, no offer.
const copied = standing.autonomy(copy.id).find((k) => k.kind === "plan_followup");
assert.deepEqual([copied.streak, copied.offered, copied.record.unchanged], [0, false, 0]);
assert.throws(() => standing.setAutonomy(copy.id, { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" }), /after 10 approvals/);
assert.ok(db.prepare("SELECT count(*) n FROM company_team_actions WHERE company_id=? AND decision IS NOT NULL AND json_extract(payload,'$.imported')=1").get(copy.id).n >= 10);
assert.equal(db.prepare("SELECT count(*) n FROM company_team_actions WHERE company_id=? AND decision IS NOT NULL AND json_extract(payload,'$.imported') IS NULL").get(copy.id).n, 0);
assert.deepEqual(standing.propose(copy.id, { now }), { prepared: 0, applied: 0, withdrawn: 0, refreshed: 0 }, "what the owner dismissed or approved is not asked again after a restore");
// A long backlog does not flood the brief or freeze the app: a bounded number waits, the rest stay counted under the instruction.
for (let i = 0; i < 60; i++) make(300 + i);
const t0 = Date.now();
standing.setAutonomy("sales", { kind: "plan_followup", enabled: false });
teamSales.stats.built = 0;
assert.equal(standing.propose("sales", { now }).prepared, standing.MAX_WAITING);
assert.equal(standing.waiting("sales").length, standing.MAX_WAITING);
// Only what will wait is written: the cases beyond the cap cost a test, not a text.
assert.equal(teamSales.stats.built, standing.MAX_WAITING);
assert.ok(Date.now() - t0 < 2000);
// Cases already decided for their state take no place: once the owner dismissed the first ones, the next ones are prepared.
for (const a of standing.waiting("sales")) standing.decide("sales", { id: a.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });
assert.equal(standing.propose("sales", { now }).prepared, standing.MAX_WAITING, "a dismissed case does not hold back the others");
assert.ok(brief("sales", { now }).sections.watch.find((l) => l.code === "rule_breach" && l.params.rule === "next_date_within").count >= 60);

// One team never reads another's records.
assert.equal(brief("support", { now }).sections.watch.some((l) => l.refs.some((r) => r.type === "case")), false);
// ── A team that keeps purchasing, grant or tender records is measured on them ──
// The card decides: such a team's brief leads with the outcome of its trade, and before its first
// record says what to bring. A team of another kind is still measured on the goals its owner set.
for (const [id, profile] of [["buying", "purchasing"], ["aides", "grants"], ["marches", "tenders"]]) {
  team(id, profile);
  const first = brief(id, { now });
  assert.equal(first.outcome.domain, profile);
  assert.equal(first.outcome.first, true);
  assert.deepEqual(first.domains, ["team"], "these trades take no sentence: only the outcome and its lines are theirs");
}
assert.equal(brief("support", { now }).outcome.domain, "team");
console.log("Team brief passed");

// ── One thing in the way is said once, and a count is the count ──────────────
team("counted", "support");
// A blocked task whose agent waits for the owner's answer is a question to decide, not also a blocked task to watch.
const askedTask = issues.create("counted", { title: "Choisir le fournisseur", assigneeRole: "CEO", createdBy: "user" });
db.prepare("UPDATE issues SET status='blocked', execution=json_object('agent', json_object('status','waiting_owner')) WHERE id=?").run(askedTask.id);
let counted = brief("counted", { now });
assert.deepEqual([codes(counted, "decide"), codes(counted, "watch")], [{ questions_waiting: 1 }, {}]);
assert.deepEqual(counted.outcome.blockers, [{ code: "questions_waiting", count: 1 }], "the owner sees one blocker for one task");
// Sixty blocked tasks are sixty: the fifty listed are the evidence shown, not the count.
for (let n = 1; n <= 60; n++) db.prepare("UPDATE issues SET status='blocked' WHERE id=?").run(issues.create("counted", { title: `Bloquée ${n}`, assigneeRole: "CEO", createdBy: "user" }).id);
counted = brief("counted", { now });
const blockedLine = counted.sections.watch.find((l) => l.code === "tasks_blocked");
assert.deepEqual([blockedLine.count, blockedLine.refs.length], [60, 50]);
// A tool disconnected on purpose is not a failing tool; one that stopped working is.
const off = connectorsRepo.create("counted", { kind: "gmail", authType: "oauth" });
connectorsRepo.revoke("counted", off.id, "Disconnected by the owner");
assert.equal(brief("counted", { now }).sections.watch.some((l) => l.code === "tools_failing"), false);
connectorsRepo.update("counted", connectorsRepo.create("counted", { kind: "slack", authType: "oauth" }).id, { status: "broken", error: "401" });
assert.equal(brief("counted", { now }).sections.watch.find((l) => l.code === "tools_failing").count, 1);
// A team whose only goal was cancelled has no goal: it does not read "0 met, 0 in progress".
goalsRepo.cancel("counted", goalsRepo.create("counted", { title: "Objectif abandonné" }).id, "plus d’actualité");
assert.equal(brief("counted", { now }).outcome.goals.none, true);
// Asked to keep a sentence as an instruction that no rule reads: it is said, and no task is created from it.
assert.deepEqual([understand("counted", { text: "Bonjour à tous", as: "rule", now }).kind, understand("counted", { text: "Bonjour à tous", as: "rule", now }).reason], ["nothing", "no_rule"]);

// ── A team minutes old says what to bring first, instead of counting nothing ──
team("newborn", "support");
assert.equal(brief("newborn", { now }).outcome.first, true);
issues.create("newborn", { title: "Premier travail", assigneeRole: "CEO", createdBy: "user" });
assert.equal(brief("newborn", { now }).outcome.first, false, "once something was asked, the brief counts");
team("newborn-sales", "revenue");
assert.equal(brief("newborn-sales", { now }).outcome.first, true);
sales.saveRecord("newborn-sales", { type: "opportunity", stage: "enquiry", title: "Devis", customer: "Client Un", scope: "Devis" });
assert.equal(brief("newborn-sales", { now }).outcome.first, false);
// The window is named for what it is: the 30-day cap is not "since your last visit".
db.prepare("INSERT INTO gmao_brief_views(company_id,seen_at,previous_seen_at) VALUES(?,?,NULL) ON CONFLICT(company_id) DO UPDATE SET seen_at=excluded.seen_at").run("newborn", now - 90 * DAY);
assert.equal(brief("newborn", { now }).capped, true);

// ── Only the brief writes where a case came from ─────────────────────────────
// saveRecord is an action an agent can take: an origin in its input is ignored, so an agent cannot pass a case off as the owner's sentence.
const forged = sales.saveRecord("newborn-sales", { type: "opportunity", stage: "enquiry", title: "Devis forgé", customer: "Client Deux", scope: "Devis", origin: { kind: "sentence", text: "Le dirigeant l’a dit" } });
assert.equal(sales.snapshot("newborn-sales").records.find((r) => r.id === forged.id).origin, undefined);
const told = understand("newborn-sales", { text: "Client Trois demande un devis pour une pompe", now });
const keptCase = file("newborn-sales", { domain: "sales", fields: values(told.proposal.fields), proposed: told.proposal.fields, text: told.text, confirmed: true });
assert.equal(sales.snapshot("newborn-sales").records.find((r) => r.id === keptCase.ref.id).origin.text, told.text);

// ── One instruction of a kind per team, held by the database too ─────────────
standing.saveRule("counted", { rule: "task_stalled", params: { days: 3 }, confirmed: true, approvedBy: "Camille" });
standing.saveRule("counted", { rule: "task_stalled", params: { days: 5 }, confirmed: true, approvedBy: "Camille" });
assert.deepEqual(standing.rules("counted").filter((r) => r.rule === "task_stalled").map((r) => r.params.days), [5], "saving the same kind again replaces it");
assert.throws(() => db.prepare("INSERT INTO company_team_rules(id,company_id,domain,rule,params,enabled,approved_by,created_at,updated_at) VALUES('dup','counted','team','task_stalled','{}',1,'x',1,1)").run(), /UNIQUE/);

// ── What belongs to one team cannot be reached with another team's id ─────────
const theirs = standing.waiting("sales")[0], theirRule = standing.rules("sales")[0], doneTheirs = db.prepare("SELECT id FROM company_team_actions WHERE company_id='sales' AND status='done' LIMIT 1").get();
assert.ok(theirs && theirRule && doneTheirs, "the sales team has a waiting action, a rule and a carried-out action to aim at");
const untouched = () => JSON.stringify([db.prepare("SELECT id,status,decision FROM company_team_actions WHERE company_id='sales' ORDER BY id").all(), db.prepare("SELECT id,enabled FROM company_team_rules WHERE company_id='sales' ORDER BY id").all(), db.prepare("SELECT count(*) n FROM company_sales_records WHERE company_id='sales'").get(), standing.corrections("sales")]);
standing.remember("sales", "sales", [{ field: "customer", heard: "Roux", meant: "Atelier Roux" }]);
const before = untouched();
assert.throws(() => standing.decide("support", { id: theirs.id, decision: "approve", confirmed: true, decidedBy: "Mallory" }), /not found/i);
assert.throws(() => standing.undo("support", { id: doneTheirs.id, confirmed: true, decidedBy: "Mallory" }), /not found/i);
assert.throws(() => standing.removeRule("support", { id: theirRule.id, confirmed: true }), /not found/i);
standing.forget("support", { domain: "sales", field: "customer", heard: "Roux", confirmed: true });
// A team that keeps no customer cases cannot file one, and a case id of another team is not found.
assert.throws(() => file("support", { domain: "sales", fields: { type: "opportunity", stage: "enquiry", title: "x", customer: "y", scope: "z" }, proposed: {}, text: "x", confirmed: true }), /does not keep such records/);
assert.throws(() => file("newborn-sales", { domain: "sales", fields: { recordId: offer.id, stage: "accepted", evidenceReference: "BC-1", amountCents: 100 }, proposed: {}, text: "x", confirmed: true }), /not found/i);
assert.equal(untouched(), before, "nothing of the sales team changed");
