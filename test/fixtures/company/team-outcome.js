import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as gmaoOps from "../../../src/main/db/repos/gmaoOperations.js";
import * as goals from "../../../src/main/db/repos/goals.js";
import { brief, understand, file } from "../../../src/main/db/repos/teamBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const DAY = 86400000, now = Date.now();
const team = (id, channels) => companies.save({ ...makeCharter({ name: id, mission: "Serve customers" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile: id, channels } });
const values = (p) => Object.fromEntries(Object.entries(p.fields).map(([k, f]) => [k, f.value]));
const say = (text, change = {}) => { const u = understand("ventes", { text, now }); assert.equal(u.kind, "proposal", text); return { u, done: () => file("ventes", { domain: "sales", fields: { ...values(u.proposal), ...change }, proposed: u.proposal.fields, text, confirmed: true }) }; };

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
const handed = sales.handoff("ventes", { id: won.id, revision: line.refs[0].revision, targetTeamId: "maintenance", targetRole: "CEO", confirmed: true });
const order = sales.acceptHandoff("maintenance", { conversationId: handed.handoff.conversationId, siteId: site.id, confirmed: true });
assert.ok(order.workOrderId);
b = brief("ventes", { now: now + 4 * DAY });
assert.deepEqual([b.outcome.won.count, b.outcome.won.handed, b.outcome.blockers.length], [1, 1, 0], "the outcome is reached and nothing stands in the way");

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
let none = understand("ventes", { text: "Hôtel du Parc n'a pas encore accepté le devis", now });
assert.deepEqual([none.kind, none.reason, none.params.customer], ["nothing", "no_decision", "Hôtel du Parc"]);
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
console.log("Team outcome passed");
