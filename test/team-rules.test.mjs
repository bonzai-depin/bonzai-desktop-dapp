import assert from "node:assert/strict";
import test from "node:test";
import { earnable, goesAlone, offered, unchangedStreak, UNCHANGED } from "../src/shared/earnedRule.js";
import { ACTION_STREAK, TEAM_ACTIONS, looksStanding, normalizeRule, parseRule } from "../src/shared/teamRules.js";
import { breaksRule, looksLikeCase, plannedFollowup, readCase, readUpdate, updateInput, salesNotice, salesNotices } from "../src/shared/salesDesk.js";
import { readOrder } from "../src/shared/teamOrders.js";
import { answerQuestion, looksLikeQuestion, readQuestion } from "../src/shared/teamQuestions.js";

const DAY = 86400000;
const NOW = new Date("2026-12-07T09:00:00").getTime(); // a Monday

test("only what stays in the team and can be taken back is ever let go without asking", () => {
  // An owner must keep the last word on anything a customer, a bank or the public would see.
  for (const effect of ["external", "financial", "publishing", "destructive"]) assert.equal(earnable({ effect, reversible: true }), false, effect);
  assert.equal(earnable({ effect: "internal", reversible: false }), false);
  assert.equal(earnable({ effect: "internal", reversible: true }), true);
  for (const [kind, spec] of Object.entries(TEAM_ACTIONS)) if (spec.drafts) assert.equal(earnable(spec), false, `${kind} writes to a customer`);
  assert.equal(offered({ streak: 500, needed: ACTION_STREAK, enabled: false, spec: TEAM_ACTIONS.followup }), false);
});

test("trust is counted on unchanged approvals in a row and one correction starts the count again", () => {
  const ok = { decision: UNCHANGED };
  assert.equal(unchangedStreak(Array(12).fill(ok)), 12);
  assert.equal(unchangedStreak([ok, ok, { decision: "owner_edited" }, ...Array(30).fill(ok)]), 2);
  const spec = TEAM_ACTIONS.plan_followup;
  assert.equal(offered({ streak: ACTION_STREAK - 1, needed: ACTION_STREAK, enabled: false, spec }), false);
  assert.equal(offered({ streak: ACTION_STREAK, needed: ACTION_STREAK, enabled: false, spec }), true);
  assert.equal(offered({ streak: ACTION_STREAK, needed: ACTION_STREAK, enabled: true, spec }), false, "offered once, not again once on");
  // The permission covers what is prepared after it was given, and never an unverified text.
  const standing = { enabledAt: 1000 };
  assert.equal(goesAlone({ spec, standing, action: { createdAt: 999 } }), false);
  assert.equal(goesAlone({ spec, standing, action: { createdAt: 1001 } }), true);
  assert.equal(goesAlone({ spec, standing, action: { createdAt: 1001, grounded: false } }), false);
  assert.equal(goesAlone({ spec, standing: null, action: { createdAt: 1001 } }), false);
});

test("an instruction is a sentence the owner writes, read into a rule with whole numbers or not at all", () => {
  assert.deepEqual(parseRule("Signale toute tâche en cours sans changement depuis 3 jours"), { rule: "task_stalled", domain: "team", params: { days: 3 } });
  assert.deepEqual(parseRule("Always prepare the follow-up of a quote within two weeks", ["team", "sales"]), { rule: "followup_within", domain: "sales", params: { days: 14, act: true } });
  assert.deepEqual(parseRule("Toute réclamation reçoit une réponse sous 48 h", ["team", "sales"]), { rule: "answer_within", domain: "sales", params: { days: 2 } });
  assert.equal(parseRule("Chaque dossier a une date de prochain suivi sous 5 jours", ["team", "sales"]).rule, "next_date_within");
  // A team without customer cases is not handed a sales rule, and a sentence without a number is not guessed.
  assert.equal(parseRule("Relancer chaque devis sous 7 jours", ["team"]), null);
  assert.equal(parseRule("Relancer les devis rapidement", ["team", "sales"]), null);
  assert.throws(() => normalizeRule({ rule: "task_stalled", params: { days: 0 } }));
  assert.throws(() => normalizeRule({ rule: "pay_supplier", params: { days: 3 } }));
  // Watching never becomes acting unless the owner said so.
  assert.equal("act" in normalizeRule({ rule: "followup_within", params: { days: 7 } }).params, false);
  assert.equal(looksStanding("Toujours relancer un devis sous 7 jours"), true);
  assert.equal(looksStanding("Dupont demande un devis"), false);
});

test("a sentence becomes a proposed case whose every value says where it came from", () => {
  const clients = [{ id: "c1", name: "Garage Martin" }];
  const p = readCase("Garage Martin demande un devis pour trois climatiseurs, 12 000 €, relancer vendredi", { clients, now: NOW });
  assert.equal(p.fields.customer.value, "Garage Martin");
  assert.equal(p.fields.customer.source.kind, "file");
  assert.equal(p.fields.clientId.value, "c1");
  assert.equal(p.fields.amountCents.value, 1200000);
  assert.equal(p.fields.amountCents.source.kind, "sentence");
  assert.match(p.fields.amountCents.source.quote, /12 000/);
  assert.equal(new Date(p.fields.nextAt.value).getDay(), 5, "the follow-up falls on the Friday named");
  assert.ok(p.fields.nextAt.value > NOW);
  assert.equal(p.fields.stage.value, "enquiry");
  assert.equal(p.fields.stage.source.kind, "rule", "a default is shown as a default, not as something read");
  assert.equal(p.fields.scope.value, p.text, "the owner's words are kept whole");
  assert.deepEqual(p.questions, []);
  // Nobody named: one plain question, and no invented customer.
  const q = readCase("un devis pour une borne de recharge, 4 500 €", { now: NOW });
  assert.equal(q.fields.customer.value, "");
  assert.deepEqual(q.questions, [{ field: "customer", code: "who" }]);
  // What the owner corrected once is not asked twice.
  const c = readCase("Martin veut un devis pour une deuxième borne", { corrections: [{ field: "customer", heard: "Martin", meant: "Garage Martin" }], now: NOW });
  assert.deepEqual(c.fields.customer, { value: "Garage Martin", source: { kind: "correction", quote: "Martin" } });
  assert.equal(readCase("Réclamation de Garage Martin : la borne disjoncte", { clients, now: NOW }).fields.type.value, "complaint");
  // The customer is named wherever a person would put it: after the verb, after "à", after "de".
  const sent = readCase("Devis envoyé à Atelier Nord pour une pompe à chaleur, 18 500 €", { now: NOW });
  assert.equal(sent.fields.customer.value, "Atelier Nord");
  assert.equal(sent.fields.stage.value, "proposal");
  assert.equal(readCase("Réclamation de l’Hôtel du Parc : la climatisation de la salle 2 fuit", { now: NOW }).fields.customer.value, "Hôtel du Parc");
  assert.equal(readCase("Offre envoyée à Clinique des Tilleuls pour deux groupes froids, 46 000 €", { now: NOW }).fields.customer.value, "Clinique des Tilleuls", "a name is kept whole");
  assert.equal(readCase("Quote sent to Northern Workshop for a heat pump, 18,500 EUR", { now: NOW }).fields.customer.value, "Northern Workshop");
  assert.equal(readCase("un devis pour une pompe à chaleur de 12 kW, 9 000 €", { now: NOW }).fields.customer.value, "", "a lower-case word is never taken for a customer");
  assert.equal(looksLikeCase("Garage Martin demande une deuxième borne", { clients }), true);
  assert.equal(looksLikeCase("Prépare la synthèse de la semaine"), false);
});

test("the team notices what the cases show without being asked", () => {
  const at = (days) => NOW - days * DAY;
  const rec = (o) => ({ type: "opportunity", stage: "enquiry", customer: "Atelier Nord", title: "Borne", history: [{ at: at(1), stage: "enquiry" }], createdAt: at(1), updatedAt: at(1), ...o });
  const records = [
    rec({ id: "due", nextAt: at(2) }),
    rec({ id: "quiet", stage: "proposal", title: "Pompe", history: [{ at: at(20), stage: "proposal" }], createdAt: at(20) }),
    rec({ id: "angry", type: "complaint", title: "Panne", history: [{ at: at(9), stage: "enquiry" }], createdAt: at(9) }),
    rec({ id: "won", stage: "accepted", title: "Contrat", history: [{ at: at(5), stage: "accepted" }] }),
    rec({ id: "twin-a", customer: "Hôtel Sud", title: "Clim" }),
    rec({ id: "twin-b", customer: "hotel sud", title: "clim" }),
    rec({ id: "closed", stage: "lost", nextAt: at(2) }),
  ];
  const got = Object.fromEntries(salesNotices(records, NOW).map((n) => [n.code, n.records.map((r) => r.id)]));
  assert.deepEqual(got, { followups_due: ["due"], offers_unanswered: ["quiet"], complaints_open: ["angry"], accepted_not_shared: ["won"], duplicate_cases: ["twin-a", "twin-b"] });
  const rule = normalizeRule({ rule: "followup_within", params: { days: 7 } });
  assert.equal(breaksRule(rule, records[1], NOW), true);
  assert.equal(breaksRule(rule, records[0], NOW), false);
  assert.equal(breaksRule(normalizeRule({ rule: "next_date_within", params: { days: 5 } }), records[6], NOW), false, "a closed case is left alone");
  assert.ok(plannedFollowup(normalizeRule({ rule: "next_date_within", params: { days: 5 } }), records[1], NOW) > NOW, "a proposed date is never in the past");
});

test("a text prepared for a customer states the record and nothing else", () => {
  const record = { type: "opportunity", stage: "proposal", customer: "Atelier Nord", title: "Pompe à chaleur", amountCents: 1850000, history: [{ at: new Date("2026-11-20T10:00:00").getTime(), stage: "proposal" }] };
  const fr = salesNotice("followup", record, "Clim Service", "fr");
  assert.match(fr.text, /Pompe à chaleur/);
  assert.match(fr.text, /20\/11\/2026/);
  assert.match(fr.text, /18 500 €/);
  assert.match(salesNotice("followup", record, "Clim Service", "en").text, /18,500 EUR/);
  assert.match(salesNotice("reply", { ...record, type: "complaint", stage: "enquiry" }, "Clim Service", "fr").subject, /^Votre réclamation/);
  assert.doesNotMatch(salesNotice("followup", { ...record, amountCents: null }, "Clim Service", "fr").text, /montant/, "no amount is written when none is recorded");
});

test("a question is answered by counting records, which are listed as the evidence", () => {
  const cases = [
    { id: "a", type: "opportunity", stage: "proposal", customer: "Atelier Nord", title: "Pompe", amountCents: 1850000, updatedAt: NOW },
    { id: "b", type: "opportunity", stage: "proposal", customer: "Hôtel Sud", title: "Clim", amountCents: null, updatedAt: NOW },
    { id: "c", type: "complaint", stage: "enquiry", customer: "Hôtel Sud", title: "Panne", updatedAt: NOW },
  ];
  const tasks = [{ id: "t1", title: "Rapport", status: "blocked", updatedAt: NOW }, { id: "t2", title: "Synthèse", status: "done", updatedAt: NOW }];
  assert.equal(looksLikeQuestion("Combien de tâches bloquées"), true);
  assert.equal(looksLikeQuestion("Dupont demande un devis"), false);
  const sum = answerQuestion(readQuestion("Quel est le montant des devis en attente ?", { now: NOW }), { cases, tasks });
  assert.equal(sum.sum, 1850000);
  assert.equal(sum.unvalued, 1, "a case without an amount is said, not counted as zero");
  assert.deepEqual(sum.refs.map((r) => r.id), ["a", "b"]);
  const blocked = answerQuestion(readQuestion("How many blocked tasks?", { now: NOW }), { cases, tasks });
  assert.equal(blocked.count, 1);
  assert.deepEqual(blocked.refs.map((r) => r.id), ["t1"]);
  assert.equal(answerQuestion(readQuestion("Combien de réclamations pour Hôtel Sud ?", { customers: ["Hôtel Sud"], now: NOW }), { cases }).count, 1);
  // A team with no customer cases is not answered about them, and a question naming nothing gets no figure.
  assert.equal(readQuestion("Combien de devis ?", { hasCases: false }), null);
  assert.equal(readQuestion("Combien ?"), null);
});

// ── The customer's decision ──────────────────────────────────────────────────
const offer = (customer, extra = {}) => ({ id: customer, type: "opportunity", stage: "proposal", customer, title: "Trois climatiseurs", amountCents: 1200000, evidenceReference: "DEV-2026-041", revision: 3, ...extra });
const followed = [offer("Dupont"), offer("Atelier Nord")];
const decision = (text, records = followed) => readUpdate(text, { records, now: NOW });

test("an offer is never recorded as accepted on a sentence that denies, supposes or awaits the acceptance", () => {
  // A wrong "accepted" is the worst error a sales team can make: accepted work is what it exists for,
  // and it is handed to the team that carries it out.
  for (const text of [
    "Dupont has not accepted the quote yet", "Dupont n'a pas accepté le devis", "Dupont n’a pas encore signé", "Dupont never signed our quote", "Dupont hasn't signed",
    "Si Dupont a accepté le devis, prévenir l'équipe", "If Dupont accepted the quote, tell the team", "Dupont va signer demain", "Dupont devrait accepter cette semaine", "Dupont will sign on Friday", "On attend que Dupont signe",
    "Dupont a accepté de recevoir notre devis révisé", "Dupont accepted to review our quote", "Dupont a accepté un rendez-vous jeudi", "Dupont a-t-il signé ?", "Did Dupont accept the quote?",
  ]) {
    const read = decision(text);
    assert.deepEqual([read?.kind, read?.reason, read?.customer], ["none", "no_decision", "Dupont"], text);
  }
  // Said as made, it is read, in French and in English, with or without the offer named.
  for (const text of ["Dupont a accepté le devis", "Dupont a signé", "Dupont accepte notre offre", "Dupont accepted the quote", "Dupont has signed", "Bon de commande reçu de Dupont", "Dupont n'était pas sûr, mais a finalement signé"]) assert.equal(decision(text)?.fields?.stage.value, "accepted", text);
});

test("a refusal is read as a refusal, and a sentence saying both asks which", () => {
  for (const text of ["Dupont a refusé le devis, bon de commande annulé", "Dupont a refusé le devis, trop cher, mail du 4 décembre", "Dupont ne donne pas suite", "Dupont is not interested", "Dupont turned us down", "Dupont went with a competitor"]) assert.equal(decision(text)?.fields?.stage.value, "lost", text);
  assert.equal(decision("Dupont n'a pas refusé")?.kind, "none");
  assert.equal(decision("Dupont a refusé de payer l'acompte")?.kind, "none", "refusing something else is not refusing the offer");
  const both = decision("Dupont a refusé la première offre mais a accepté la seconde par mail du 2 décembre");
  assert.deepEqual([both.fields.stage.value, both.questions.map((q) => q.code)], ["", ["decision"]], "the team does not choose between an acceptance and a refusal");
  // A decision about a customer the team follows no offer for is said, not filed as a new case.
  assert.deepEqual([decision("Durand a accepté le devis").kind, decision("Durand a accepté le devis").reason, decision("Durand a accepté le devis").customer], ["none", "no_case", "Durand"]);
  assert.equal(decision("Garage Durand SARL a refusé notre offre par mail du 3/12").customer, "Garage Durand SARL");
  assert.equal(decision("Dupont demande un devis pour une climatisation"), null, "a new request is still a new case");
});

test("what is shown as read is the owner's own words, whole", () => {
  // The owner checks a reading against what he wrote: a quote cut across a name, or without its accents, cannot be checked.
  assert.equal(decision("Dupont accepted the quote").fields.stage.source.quote, "accepted");
  assert.equal(decision("Dupont a accepté le devis").fields.stage.source.quote, "a accepté");
  assert.equal(decision("DUPONT A SIGNÉ LE DEVIS").fields.stage.source.quote, "A SIGNÉ");
  const sent = readUpdate("Devis envoyé à Dupont, 12 000 €", { records: [offer("Dupont", { stage: "enquiry" })], now: NOW });
  assert.deepEqual([sent.fields.stage.value, sent.fields.stage.source.quote], ["proposal", "Devis envoyé"]);
  const fresh = readCase("Réclamation de Dupont : devis envoyé à tort, 300 €", { now: NOW });
  assert.equal(fresh.fields.type.source.quote, "Réclamation");
  assert.equal(readCase("Devis envoyé à Atelier Nord pour une pompe à chaleur, 18 500 €", { now: NOW }).fields.stage.source.quote, "Devis envoyé");
  // The end of the name is not the start of the verb.
  assert.equal(decision("Dupont accepte le devis").fields.stage.source.quote, "accepte");
});

test("the proof of the customer's decision comes from this sentence, or is asked", () => {
  // Proof is what lets the owner hold a customer to an accepted quote; a word that merely resembles it is no proof.
  for (const text of ["Dupont a accepté le devis, commande de 3 climatiseurs", "Dupont accepted, the email campaign starts Monday", "Dupont a signé après l'appel d'offres", "Dupont a accepté, bon de commande à venir", "Dupont a accepté, pas de bon de commande", "Dupont a refusé le devis, bon de commande annulé", "Dupont a accepté"]) {
    const read = decision(text);
    assert.deepEqual([read.fields.evidenceReference.value, read.questions.map((q) => q.code)], ["", ["proof"]], text);
  }
  const all = decision("Dupont accepted the quote, purchase order PO-1182, email on 3 December");
  assert.equal(all.fields.evidenceReference.value, "purchase order PO-1182 ; email on 3 December", "every proof the sentence gives is kept");
  assert.deepEqual(all.questions, []);
  assert.equal(decision("Dupont a accepté le devis, bon de commande BC-2231 du 3 décembre").fields.evidenceReference.value, "bon de commande BC-2231 du 3 décembre");
  assert.equal(decision("Dupont a signé hier, devis signé du 4 décembre").fields.evidenceReference.value, "devis signé du 4 décembre");
  assert.equal(decision("Dupont accepte le devis par téléphone").fields.evidenceReference.value, "par téléphone");
  assert.equal(decision("Dupont ne donne pas suite, mail du 4/12").fields.evidenceReference.value, "mail du 4/12");
  // The quote number the case already carried is not the customer's decision.
  const record = offer("Dupont");
  assert.equal(updateInput(record, { stage: "accepted", amountCents: 1200000, evidenceReference: "" }).evidenceReference, "", "an earlier reference never stands as proof");
  assert.equal(updateInput(record, { stage: "accepted", evidenceReference: " BC-2231 " }).evidenceReference, "BC-2231");
  assert.equal(updateInput(offer("Dupont", { stage: "enquiry" }), { stage: "proposal", amountCents: 1 }).evidenceReference, "DEV-2026-041", "sending the offer keeps its reference");
});

test("an order to pay, send, publish or delete is never read as a record or as work for an agent", () => {
  // Money, anything sent outside, publication and deletion are the owner's own acts.
  for (const [text, order] of [
    ["Pay the supplier 500 €", "pay"], ["Payer le fournisseur 500 €", "pay"], ["Merci de régler la facture Dalkia", "pay"], ["Please refund Dupont", "pay"], ["Virez 1 200 € à Atelier Nord", "pay"],
    ["Send the quote to Dupont by email", "send"], ["Envoie le devis à Dupont", "send"], ["Envoyer le devis à Dupont demain", "send"], ["Peux-tu répondre à Dupont ?", "send"], ["Email Dupont the quote", "send"],
    ["Publie l'offre sur LinkedIn", "publish"], ["Post this on X", "publish"], ["Supprime le dossier Dupont", "delete"], ["Delete the Dupont case", "delete"],
  ]) assert.equal(readOrder(text)?.order, order, text);
  // What was done, what a customer asks, and work passed between the owner's own teams are not orders to act outside.
  for (const text of ["Devis envoyé à Dupont, 12 000 €", "Dupont demande d'envoyer le devis", "Dupont a payé l'acompte", "Send this to the maintenance team", "Règle : relancer sous 7 jours", "Relancer Dupont vendredi", "Postes de travail à équiper pour Dupont", "Mailing list quote for Dupont"]) assert.equal(readOrder(text), null, text);
  assert.equal(readOrder("Envoie le devis à Dupont").quote, "Envoie");
});
