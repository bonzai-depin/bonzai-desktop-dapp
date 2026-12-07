import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as gmaoOps from "../../../src/main/db/repos/gmaoOperations.js";
import * as goals from "../../../src/main/db/repos/goals.js";
import { brief, understand as understandWith, file } from "../../../src/main/db/repos/teamBrief.js";
import { standIn } from "./stand-in-reader.js";
// Every sentence is read as in the app: a reading first (here the stand-in for the local model), then the repository, which holds it to the sentence.
const understand = (id, o) => understandWith(id, { reading: standIn(o.text), ...o });
import { brief as maintenanceBrief } from "../../../src/main/db/repos/gmaoBrief.js";
import * as teamSales from "../../../src/main/db/repos/teamSales.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const DAY = 86400000, now = Date.now();
const team = (id, channels) => companies.save({ ...makeCharter({ name: id, mission: "Serve customers" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile: id, channels } });
const values = (p) => Object.fromEntries(Object.entries(p.fields).map(([k, f]) => [k, f.value]));
const say = (text, change = {}) => { const u = understand("ventes", { text, now }); assert.equal(u.kind, "proposal", text); return { u, done: () => { if (!u.proposal.fields.type && !u.proposal.fields.recordId?.value) throw new Error(`cannot file: ${text} ${JSON.stringify(u.proposal.questions)} ${JSON.stringify(u.proposal.cases)}`); return file("ventes", { domain: "sales", fields: { ...values(u.proposal), ...change }, proposed: u.proposal.fields, text, confirmed: true }); } }; };

// A sales team exists to turn a request into accepted work that reaches the team carrying it out.
// This walks one request from the owner's first sentence to a work order in the maintenance team,
// through sentences only, and reads the outcome on the brief at each step.
team("ventes", [{ key: "revenue", view: "sales" }]);
team("support-orders", [{ key: "inbox", view: "issues" }]);
team("maintenance", [{ key: "gmao", view: "gmao" }]);
const client = gmaoOps.saveClient("maintenance", { name: "Atelier Nord" });
const site = gmao.saveSite("maintenance", { name: "Atelier Nord, Lille", trigram: "ATN", clientId: client.id });

// Nothing yet: the brief says so in terms of the outcome, not of activity.
let o = brief("ventes", { now }).outcome;
assert.deepEqual([o.domain, o.won.count, o.waiting.count, o.blockers.length], ["sales", 0, 0, 0]);

// 1. The request arrives as a sentence.
const opened = say("Atelier Nord demande un devis pour une pompe à chaleur").done();
assert.equal(sales.snapshot("ventes").records[0].stage, "enquiry");

// 2. The offer is sent. The sentence moves the same case; it does not open a second one.
let step = say("Devis envoyé à Atelier Nord, 18 500 €");
assert.deepEqual([step.u.proposal.kind, step.u.proposal.fields.recordId.value, step.u.proposal.fields.stage.value, step.u.proposal.fields.amountCents.value], ["update", opened.ref.id, "proposal", 1850000]);
assert.deepEqual(step.u.proposal.questions, [], "the sentence gave what the step needs: nothing is asked");
step.done();
assert.equal(sales.snapshot("ventes").records.length, 1);
o = brief("ventes", { now }).outcome;
assert.deepEqual([o.won.count, o.waiting.count, o.waiting.cents], [0, 1, 1850000]);

// 3. The customer accepts. The proof of the decision is the one fact the outcome needs, so it is
// the one thing asked when the sentence does not carry it, and it is never invented.
step = say("Atelier Nord a accepté le devis");
assert.equal(step.u.proposal.fields.stage.source.quote, "a accepté", "what was read is quoted in the owner's own spelling");
assert.deepEqual(step.u.proposal.questions, [{ field: "evidenceReference", code: "proof" }]);
assert.equal(step.u.proposal.fields.amountCents.source.kind, "record", "the amount already recorded is not asked again");
assert.throws(() => step.done(), /evidence/i, "acceptance without proof is refused");
step = say("Atelier Nord a accepté le devis, bon de commande BC-2231 reçu ce matin");
assert.match(step.u.proposal.fields.evidenceReference.value, /BC-2231/);
step.done();
const won = sales.snapshot("ventes").records[0];
assert.deepEqual([won.stage, won.amountCents, won.history.map((h) => h.stage).join(">")], ["accepted", 1850000, "enquiry>proposal>accepted"]);

// Accepted is not delivered: the brief leads with what is left and names it first among what stands in the way.
let b = brief("ventes", { now: now + 4 * DAY });
assert.deepEqual([b.outcome.won.count, b.outcome.won.cents, b.outcome.won.handed], [1, 1850000, 0]);
assert.deepEqual(b.outcome.blockers[0], { code: "accepted_to_hand_over", count: 1 });
assert.deepEqual(brief("ventes", { now }).outcome.blockers[0], { code: "accepted_to_hand_over", count: 1 }, "it is in the way from the first day, not after a delay");
const line = b.sections.decide.find((l) => l.code === "accepted_to_hand_over");
assert.equal(line.refs[0].revision, won.revision, "the line carries what the hand-over needs");

// 4. The owner hands the work over from that line; the maintenance team turns it into a work order.
assert.throws(() => sales.handoff("ventes", { id: won.id, revision: won.revision, targetTeamId: "maintenance", targetRole: "CEO" }), /Confirm/, "sharing with another team is the owner's explicit act");
assert.throws(() => sales.handoff("ventes", { id: won.id, revision: won.revision, targetTeamId: "support-orders", targetRole: "CEO", confirmed: true }), /no work orders/, "accepted work only goes to a team that can take it on");
assert.deepEqual(sales.snapshot("ventes").teams.filter((t) => t.takesWork).map((t) => t.id), ["maintenance"]);
const handed = sales.handoff("ventes", { id: won.id, revision: line.refs[0].revision, targetTeamId: "maintenance", targetRole: "CEO", confirmed: true });

// 5. Handed over is not delivered. Seen in the app on 2026-12-05: the headline said all was handed to the team carrying it out
// while that team had no work order. The work counts when the receiving team has created its work order.
b = brief("ventes", { now: now + 4 * DAY });
assert.deepEqual([b.outcome.won.count, b.outcome.won.handed, b.outcome.won.taken, b.outcome.delivered], [1, 1, 0, false]);
assert.deepEqual(b.outcome.blockers.map((x) => x.code), ["handed_not_taken"], "what stands in the way is said until the work order exists");
const waitingTake = b.sections.watch.find((l) => l.code === "handed_not_taken");
assert.deepEqual([waitingTake.count, waitingTake.refs[0].handover, waitingTake.refs[0].targetTeamId], [1, "handed", "maintenance"]);
// The receiving team is told, under what it has to decide, with what was accepted, for whom, for how much and on what proof.
let theirs = maintenanceBrief("maintenance", { now: now + 4 * DAY }).sections.decide.find((l) => l.code === "work_received");
assert.deepEqual([theirs.count, theirs.refs[0].type, theirs.refs[0].customer, theirs.refs[0].amountCents, theirs.refs[0].proof, theirs.refs[0].team], [1, "handover", "Atelier Nord", 1850000, "bon de commande BC-2231 reçu ce matin", "ventes"]);
assert.throws(() => sales.acceptHandoff("maintenance", { conversationId: handed.handoff.conversationId, confirmed: true }), /Choose the site/);
const order = sales.acceptHandoff("maintenance", { conversationId: handed.handoff.conversationId, siteId: site.id, confirmed: true });
assert.ok(order.workOrderId && order.workOrderNumber);
assert.equal(maintenanceBrief("maintenance", { now: now + 4 * DAY }).sections.decide.find((l) => l.code === "work_received"), undefined, "once taken on, nothing is left to decide");
b = brief("ventes", { now: now + 4 * DAY });
assert.deepEqual([b.outcome.won.count, b.outcome.won.handed, b.outcome.won.taken, b.outcome.blockers.length, b.outcome.delivered], [1, 1, 1, 0, true], "the outcome is reached: the team doing the work has taken it on");
const taken = brief("ventes", { now: now + 4 * DAY, since: now - DAY }).sections.done.find((l) => l.code === "cases_won").refs[0];
assert.deepEqual([taken.handover, taken.workOrderNumber], ["taken", order.workOrderNumber], "the sales team sees which work order carries its accepted offer");

// A receiving team with no site yet is not a dead end: the site and its client are created for the customer on the owner's click.
team("atelier", [{ key: "gmao", view: "gmao" }]);
say("Brasserie du Port demande un devis pour une hotte").done();
say("Offre envoyée à Brasserie du Port, 7 400 €").done();
const second = say("Brasserie du Port a accepté le devis, devis signé du 2 décembre").done().ref;
const secondSale = sales.snapshot("ventes").records.find((r) => r.id === second.id);
const sent = sales.handoff("ventes", { id: secondSale.id, revision: secondSale.revision, targetTeamId: "atelier", targetRole: "CEO", confirmed: true });
const sitesOf = (id) => db.prepare("SELECT name FROM gmao_sites WHERE company_id=?").all(id).map((x) => x.name);
assert.deepEqual(sitesOf("atelier"), []);
// Creating a client and a site is the owner's click: the action an agent can reach never does it.
assert.throws(() => sales.acceptHandoff("atelier", { conversationId: sent.handoff.conversationId, createSite: true, confirmed: true }), /Choose the site/);
assert.deepEqual(sitesOf("atelier"), []);
const made = sales.takeOnHandoff("atelier", { conversationId: sent.handoff.conversationId, createSite: true, confirmed: true });
assert.deepEqual(sitesOf("atelier"), ["Brasserie du Port"]);
assert.ok(made.workOrderId);
const again = sales.takeOnHandoff("atelier", { conversationId: sent.handoff.conversationId, createSite: true, confirmed: true });
assert.deepEqual([again.workOrderId, again.workOrderNumber], [made.workOrderId, made.workOrderNumber], "asking twice creates one work order and one site, and gives its number back");
assert.equal(sitesOf("atelier").length, 1);

// A lost offer is said in a sentence too, with its proof, and counts against the outcome.
say("Clinique des Tilleuls demande un devis pour deux groupes froids").done();
say("Offre envoyée à Clinique des Tilleuls, 46 000 €").done();
say("Clinique des Tilleuls a refusé notre offre, e-mail du 3 décembre").done();
o = brief("ventes", { now }).outcome;
assert.deepEqual([o.lost.count, o.waiting.count], [1, 0]);
// A decision the sentence denies changes nothing, and is said so instead of opening a second case.
say("Hôtel du Parc demande un devis pour une chambre froide").done();
say("Offre envoyée à Hôtel du Parc, 9 000 €").done();
const before = sales.snapshot("ventes").records.length;
// The model reads the denial as one and the code reads no decision either: the two readings agree, nothing changes, and it is said so.
const denied = "Hôtel du Parc n'a pas encore accepté le devis";
let none = understand("ventes", { text: denied, now });
assert.deepEqual([none.kind, none.reason, none.params.customer], ["nothing", "no_decision", "Hôtel du Parc"]);
// A model that reads the denial as an acceptance changes nothing either: the guard in that clause disagrees, and the team does not
// suppose. It asks whether the customer accepted, refused or has not decided, and each answer is the owner's.
const misread = { kind: "case_change", customer: "Hôtel du Parc", decisions: [{ customer: "Hôtel du Parc", decision: "accepted", stated: "made", span: "accepté le devis" }] };
none = understandWith("ventes", { text: denied, now, reading: misread });
assert.deepEqual([none.kind, none.ask.customer], ["ask", "Hôtel du Parc"]);
assert.deepEqual([understandWith("ventes", { text: denied, reading: misread, decided: { customer: "Hôtel du Parc", stage: null }, now }).reason], ["kept"], "not yet decided: nothing changes");
const chosen = understandWith("ventes", { text: denied, reading: misread, decided: { customer: "Hôtel du Parc", stage: "accepted" }, now }).proposal;
assert.deepEqual([chosen.fields.stage.value, chosen.fields.stage.source.kind, chosen.questions.map((q) => q.code)], ["accepted", "owner", ["proof"]], "the owner's answer is marked as theirs, and the proof is still asked");
// With no model to read it, a sentence holding a decision word is asked too, and one holding none may open a case.
assert.equal(understandWith("ventes", { text: "Hôtel du Parc a accepté le devis", now }).kind, "ask");
assert.equal(understandWith("ventes", { text: "Laverie Colbert demande un devis pour un sèche-linge", now }).proposal.kind, "case");
assert.equal(understandWith("ventes", { text: "Combien de devis en attente ?", now }).kind, "choose", "anything else is the owner's to say how to take");
none = understand("ventes", { text: "Durand a accepté le devis, bon de commande BC-9", now });
assert.deepEqual([none.kind, none.reason, none.params.customer], ["nothing", "no_case", "Durand"]);
// When the owner says it is a new case after all, it is read as one.
assert.equal(understand("ventes", { text: "Durand a accepté le devis, bon de commande BC-9", as: "record", now }).proposal.kind, "case");
// An acceptance with no proof in the sentence asks for it; the reference the case carried is not offered in its place.
const bare = understand("ventes", { text: "Hôtel du Parc a accepté le devis", now });
assert.deepEqual([bare.proposal.fields.stage.value, bare.proposal.fields.evidenceReference.value, bare.proposal.questions.map((q) => q.code)], ["accepted", "", ["proof"]]);
assert.throws(() => file("ventes", { domain: "sales", fields: values(bare.proposal), proposed: bare.proposal.fields, text: bare.text, confirmed: true }), /evidence/i, "no acceptance is filed without the proof of it");
// An order to pay or to send is refused with its reason; nothing is filed and no task is created.
for (const [text, reason] of [["Pay the supplier 500 €", "cannot_pay"], ["Send the quote to Hôtel du Parc by email", "cannot_send"], ["Supprime le dossier Hôtel du Parc", "cannot_delete"]]) {
  const refused = understand("ventes", { text, now });
  assert.deepEqual([refused.kind, refused.reason], ["nothing", reason], text);
}
assert.equal(understand("support-orders", { text: "Publie le communiqué sur LinkedIn", now }).reason, "cannot_publish", "the refusal holds for every team");
// The refusal holds whichever way the owner asks the words to be taken, and when only the model reads an order.
for (const as of ["record", "task", "rule", "question"]) assert.equal(understand("ventes", { text: "Pay the supplier 500 €", as, now }).reason, "cannot_pay", as);
// The model's word alone refuses an order ("à payer", "que Durand touche ses 500 €"), and leaves the owner a way out.
const alone = understandWith("ventes", { text: "Facture Durand : à payer aujourd'hui", now, reading: { kind: "order", order: { act: "pay", span: "payer", to: "Durand" } } });
assert.deepEqual([alone.reason, alone.params.both], ["cannot_pay", false]);
assert.deepEqual(["reason", "both"].map((k) => { const r = understandWith("ventes", { text: "Il faudrait que Durand touche ses 500 € aujourd'hui", now, reading: { kind: "order", order: { act: "pay", span: "touche", to: "Durand" } } }); return k === "reason" ? r.reason : r.params.both; }), ["cannot_pay", false]);
// An instruction to keep is not an order: it prepares, and nothing leaves without the owner.
assert.equal(understandWith("ventes", { text: "Envoyer la relance de chaque devis sous 7 jours", now, reading: { kind: "instruction", instruction: { rule: "followup_within", span: "7 jours", prepares: false } } }).kind, "rule");
assert.equal(sales.snapshot("ventes").records.length, before);
// A sentence naming a customer with nothing to move opens a new case as before.
assert.equal(understand("ventes", { text: "Devis envoyé à Garage Martin pour une borne, 3 200 €", now }).proposal.kind, "case");
// Two open cases for one customer: the team asks which, and guesses neither.
say("Garage Martin demande un devis pour une borne").done();
say("Garage Martin demande un devis pour un climatiseur").done();
const two = understand("ventes", { text: "Devis envoyé à Garage Martin, 3 200 €", now }).proposal;
assert.deepEqual([two.fields.recordId.value, two.cases.length, two.questions[0].code], ["", 2, "which"]);

// ── A team without typed records is measured on the goals its owner set ──────
team("support", [{ key: "inbox", view: "issues" }]);
o = brief("support", { now }).outcome;
assert.deepEqual([o.domain, o.goals.none], ["team", true], "a team with no goal says nothing tells whether it delivers");
goals.create("support", { title: "Répondre à chaque demande sous deux jours", deadlineAt: now - DAY });
o = brief("support", { now }).outcome;
assert.deepEqual([o.goals.none, o.goals.active, o.goals.late, o.goals.met], [false, 1, 1, 0]);

// ── A hand-over is looked at where it went ───────────────────────────────────
// Handed is not delivered, and neither is work whose order was cancelled or whose team is gone.
const walk = (customer, target, amount = "5 000 €") => {
  say(`${customer} demande un devis pour une pompe`).done();
  say(`Offre envoyée à ${customer}, ${amount}`).done();
  const id = say(`${customer} a accepté le devis, bon de commande du 4 décembre`).done().ref.id, r = () => sales.snapshot("ventes").records.find((x) => x.id === id);
  return { id, r, sent: sales.handoff("ventes", { id, revision: r().revision, targetTeamId: target, targetRole: "CEO", confirmed: true }) };
};
const handoverOf = (id) => teamSales.ref(sales.snapshot("ventes").records.find((x) => x.id === id)).handover;
// A second customer whose name starts with the same letters gets its own site: the site's code is derived free.
const g1 = walk("Carrosserie Tivoli", "atelier"), g2 = walk("Carrosserie Tamaris", "atelier");
sales.takeOnHandoff("atelier", { conversationId: g1.sent.handoff.conversationId, createSite: true, confirmed: true });
const durand = sales.takeOnHandoff("atelier", { conversationId: g2.sent.handoff.conversationId, createSite: true, confirmed: true });
assert.deepEqual(sitesOf("atelier").sort(), ["Brasserie du Port", "Carrosserie Tamaris", "Carrosserie Tivoli"]);
// The same customer written with other capitals and accents is the same client, not a second one.
for (const [onFile, written] of [["Hôtel Bellevue", "HÔTEL BELLEVUE"], ["Café Zénith", "Cafe Zenith"]]) {
  const known = gmaoOps.saveClient("atelier", { name: onFile }), h = walk(written, "atelier");
  sales.takeOnHandoff("atelier", { conversationId: h.sent.handoff.conversationId, createSite: true, confirmed: true });
  assert.equal(db.prepare("SELECT client_id FROM gmao_sites WHERE company_id='atelier' AND name=?").get(written).client_id, known.id, `${written} is ${onFile}`);
}
// A work order cancelled afterwards no longer carries the offer: it is handed, not taken on, and can be taken on again.
assert.equal(handoverOf(g2.id), "taken");
db.prepare("UPDATE gmao_work_orders SET status='cancelled' WHERE id=?").run(durand.workOrderId);
assert.equal(handoverOf(g2.id), "handed");
assert.ok(sales.snapshot("atelier").incoming.some((x) => x.customer === "Carrosserie Tamaris"), "the receiving team sees it waiting again");
const redone = sales.takeOnHandoff("atelier", { conversationId: g2.sent.handoff.conversationId, createSite: true, confirmed: true });
assert.notEqual(redone.workOrderId, durand.workOrderId);
assert.equal(handoverOf(g2.id), "taken");
// A paused team takes nothing on, and a sales team that owns a site is not a team that carries work out.
team("depannage", [{ key: "gmao", view: "gmao" }]);
companies.setStatus("depannage", "paused");
gmaoOps.saveClient("ventes", { name: "Vitrine" });
team("ventes-sud", [{ key: "revenue", view: "sales" }]);
gmao.saveSite("ventes-sud", { name: "Showroom", clientId: gmaoOps.saveClient("ventes-sud", { name: "Showroom" }).id });
assert.deepEqual(sales.snapshot("ventes").teams.filter((t) => t.takesWork).map((t) => t.id).sort(), ["atelier", "maintenance"]);
// The receiving team is dissolved before it takes the work on: the offer is to hand over again, and can be.
team("ephemere", [{ key: "gmao", view: "gmao" }]);
const lostTeam = walk("Laverie Centrale", "ephemere");
assert.equal(handoverOf(lostTeam.id), "handed");
companies.remove("ephemere");
assert.equal(handoverOf(lostTeam.id), "to_hand");
assert.ok(brief("ventes", { now }).sections.decide.find((l) => l.code === "accepted_to_hand_over").refs.some((x) => x.id === lostTeam.id));
const rehanded = sales.handoff("ventes", { id: lostTeam.id, revision: lostTeam.r().revision, targetTeamId: "atelier", targetRole: "CEO", confirmed: true });
assert.equal(rehanded.handoff.targetTeamId, "atelier");
assert.equal(handoverOf(lostTeam.id), "handed");
console.log("Team outcome passed");
