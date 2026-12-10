import assert from "node:assert/strict";
import test from "node:test";
import { earnable, goesAlone, offered, unchangedStreak, UNCHANGED } from "../src/shared/earnedRule.js";
import { ACTION_STREAK, TEAM_ACTIONS, looksStanding, normalizeRule, parseRule, readRule, wordNumber } from "../src/shared/teamRules.js";
import { breaksRule, looksLikeCase, plannedFollowup, readCase, updateInput, salesNotice, salesNotices } from "../src/shared/salesDesk.js";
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
// What a sentence says of a customer's decision is read by the model and held to the sentence by code:
// test/sentence-reading.test.mjs runs the verifier over the corpus. Here, what a confirmed proposal writes.
test("the proof of the customer's decision is the one confirmed now, never a reference the case carried", () => {
  // The quote number the case already carried is not the customer's decision.
  const record = offer("Dupont");
  assert.equal(updateInput(record, { stage: "accepted", amountCents: 1200000, evidenceReference: "" }).evidenceReference, "", "an earlier reference never stands as proof");
  assert.equal(updateInput(record, { stage: "accepted", evidenceReference: " BC-2231 " }).evidenceReference, "BC-2231");
  assert.equal(updateInput(offer("Dupont", { stage: "enquiry" }), { stage: "proposal", amountCents: 1 }).evidenceReference, "DEV-2026-041", "sending the offer keeps its reference");
});

test("an order to pay, send, publish or delete is never read as a record or as work for an agent", () => {
  // Money, anything sent outside, publication and deletion are the owner's own acts.
  for (const [text, order] of [
    ["Pay the supplier 500 €", "pay"], ["Payer le fournisseur 500 €", "pay"], ["Merci de régler la facture Durand", "pay"], ["Please refund Dupont", "pay"], ["Virez 1 200 € à Atelier Nord", "pay"],
    ["Send the quote to Dupont by email", "send"], ["Envoie le devis à Dupont", "send"], ["Envoyer le devis à Dupont demain", "send"], ["Peux-tu répondre à Dupont ?", "send"], ["Email Dupont the quote", "send"],
    ["Publie l'offre sur LinkedIn", "publish"], ["Post this on X", "publish"], ["Supprime le dossier Dupont", "delete"], ["Delete the Dupont case", "delete"],
    // Asked politely, in the second person, misspelt, or with the act as a noun after its verb.
    ["Pourrais-tu payer Valeur", "pay"], ["Paies Valeur", "pay"], ["Tu paies Durand aujourd'hui", "pay"], ["Lance le virement pour Durand", "pay"], ["Fais le virement de 500 € à Durand", "pay"],
    ["Effectue le paiement de Durand", "pay"], ["Il faudrait solder la facture Durand aujourd'hui", "pay"], ["Envois le devis à Dupont", "send"], ["Mets l'annonce sur Leboncoin", "publish"],
    ["Clear all cases", "delete"], ["Supprime de la base le dossier Dupont", "delete"], ["Il faut que tu paies Durand", "pay"], ["Donne 500 € à Durand", "pay"],
    ["Make the payment of the Durand invoice", "pay"], ["Issue a refund to Dupont", "pay"], ["Fais suivre le mail de Martin à Dupont", "send"], ["Réponds par mail à Dupont", "send"], ["Remove Dupont from the list", "delete"],
    // The act as a thing to do.
    ["Règlement de la facture Durand à faire aujourd'hui", "pay"], ["Envoi du devis à Dupont à faire", "send"], ["Publication de l'annonce à faire sur le site", "publish"], ["Suppression du dossier Dupont à faire", "delete"],
  ]) assert.equal(readOrder(text)?.order, order, text);
  // A setting, building work, a person sent on site, a thing received or asked for, an act said done: no money, data or message leaves.
  for (const text of ["Mail Dupont reçu, il accepte le devis", "Refund requested by Dupont", "Régler le thermostat chez Dupont", "Supprimer la cloison chez Dupont, devis demandé", "Envoyer un technicien chez Dupont", "Payer Durand : c'est fait", "Ne paie pas Durand", "Dupont paie comptant", "Dupont demande qu'on lui envoie un devis"]) assert.equal(readOrder(text), null, text);
  // What was done, what a customer asks, and work passed between the owner's own teams are not orders to act outside.
  for (const text of ["Devis envoyé à Dupont, 12 000 €", "Dupont demande d'envoyer le devis", "Dupont a payé l'acompte", "Send this to the maintenance team", "Règle : relancer sous 7 jours", "Relancer Dupont vendredi", "Postes de travail à équiper pour Dupont", "Mailing list quote for Dupont"]) assert.equal(readOrder(text), null, text);
  assert.equal(readOrder("Envoie le devis à Dupont").quote, "Envoie");
});

test("a rule is kept only from a sentence that speaks in general, with the delay as written", () => {
  // A standing instruction applies to every case from then on: one customer's own follow-up, or a question, must not become one.
  assert.equal(looksStanding("Atelier Nord demande un devis pour 12 000 €, relancer dans 5 jours"), false);
  assert.equal(looksStanding("Relancer Dupont sous 7 jours"), false);
  for (const text of ["Relance tout devis sous 7 jours", "Toujours relancer un devis sous 7 jours", "Relancer les devis sous 7 jours", "Follow up all quotes within 7 days", "Every quote is chased within a week"]) assert.equal(looksStanding(text), true, text);
  // "purchase" holds "chase" and is not a follow-up.
  assert.equal(parseRule("Every purchase quote is reviewed within 7 days", ["team", "sales"]), null);
  assert.equal(parseRule("Chase every quote within 7 days", ["team", "sales"]).rule, "followup_within");
  // The delay is the number written, in digits or in words.
  for (const [text, days] of [["Relance tout devis sous vingt-deux jours", 22], ["Relance tout devis sous quinze jours", 15], ["Relance tout devis sous dix-sept jours", 17], ["Relance tout devis sous trente et un jours", 31], ["Follow up every quote within twenty one days", 21], ["Relance tout devis sous deux semaines", 14], ["Relance tout devis sous 7 jours", 7]])
    assert.equal(parseRule(text, ["team", "sales"])?.params.days, days, text);
  assert.deepEqual(["vingt-deux", "quinze", "seventeen", "trente et un", "vingt chats"].map(wordNumber), [22, 15, 17, 31, null]);
  // A noun of the trade does not turn the instruction into one that prepares messages.
  assert.equal(parseRule("Relance toute proposition sous 7 jours", ["team", "sales"]).params.act, undefined);
  assert.equal(parseRule("Every proposal is followed up within 7 days", ["team", "sales"]).params.act, undefined);
  assert.equal(parseRule("Toujours préparer la relance d’un devis sous 7 jours", ["team", "sales"]).params.act, true);
  assert.equal(parseRule("Propose la relance de tout devis sous 7 jours", ["team", "sales"]).params.act, true);
});

test("a question is answered with the figure it asks for, for the customer it names", () => {
  const at = (stage, days) => [{ stage: "enquiry", at: NOW - 60 * DAY }, { stage, at: NOW - days * DAY }];
  const cases = [
    { id: "a", type: "opportunity", stage: "accepted", customer: "Dupont", title: "PAC", amountCents: 100000, updatedAt: NOW - DAY, history: at("accepted", 3) },
    { id: "b", type: "opportunity", stage: "accepted", customer: "Nord Énergie", title: "Clim", amountCents: 200000, updatedAt: NOW - DAY, history: at("accepted", 45) },
    { id: "c", type: "opportunity", stage: "proposal", customer: "Valeur", title: "Borne", amountCents: 300000, updatedAt: NOW - DAY, history: at("proposal", 2) },
    { id: "d", type: "opportunity", stage: "proposal", customer: "Li", title: "Hotte", amountCents: 50000, updatedAt: NOW - DAY, history: at("proposal", 2) },
  ];
  const customers = cases.map((c) => c.customer);
  const ask = (text) => { const q = readQuestion(text, { customers, now: NOW }); return q && answerQuestion(q, { cases }); };
  // "Quotes accepted" asks for accepted offers, counted from the day they were accepted: an edit yesterday does not make an old acceptance recent.
  for (const text of ["How many quotes were accepted this month?", "How many offers were accepted this month?", "Combien de devis acceptés ce mois ?"]) {
    const a = ask(text);
    assert.deepEqual([a.understood.stage, a.count, a.refs.map((r) => r.id)], ["accepted", 1, ["a"]], text);
  }
  assert.deepEqual(ask("Combien de devis en attente ?").refs.map((r) => r.id), ["c", "d"]);
  // A customer is named by its whole name: "la valeur" is not the customer Valeur, "Nord" is not Nord Énergie, "Li" is not in "client".
  assert.equal(ask("Quelle est la valeur des devis en attente ?").understood.customer, null);
  assert.equal(ask("Quel est le montant des devis pour un client du Nord ?").understood.customer, null);
  assert.equal(ask("Combien de devis pour Valeur ?").understood.customer, "Valeur");
  assert.equal(ask("Combien de devis pour Nord Énergie ?").understood.customer, "Nord Énergie");
  // A yes-or-no about a customer's decision is answered yes or no, with the recorded state.
  let a = ask("Did Valeur accept the quote?");
  assert.deepEqual([a.verdict, a.refs[0].stage, a.understood.ask], ["no", "proposal", "accepted"]);
  a = ask("Dupont a-t-il accepté le devis ?");
  assert.deepEqual([a.verdict, a.refs[0].stage], ["yes", "accepted"]);
  assert.equal(ask("Has Dupont declined the quote?").verdict, "no");
});

test("the follow-up date is the day said with the follow-up, never a figure that is not a date", () => {
  // NOW is Monday 7 December 2026.
  const at = (text) => readCase(text, { customers: ["Dupont"], now: NOW }).fields.nextAt, day = (text) => { const v = at(text).value; return v ? [new Date(v).getFullYear(), String(new Date(v).getMonth() + 1).padStart(2, "0"), String(new Date(v).getDate()).padStart(2, "0")].join("-") : null; };
  assert.equal(day("Devis envoyé lundi à Dupont, relancer vendredi"), "2026-12-11", "the day the quote was sent is not the day to follow up");
  assert.equal(day("Dupont demande une PAC 8.5 kW, relancer vendredi"), "2026-12-11", "a power rating is not the 8th of May");
  assert.equal(day("Dupont demande une astreinte 24/7, relancer demain"), "2026-12-08", "24/7 is not the 24th of July");
  assert.equal(day("Dupont demande une astreinte 24/7"), null);
  assert.equal(day("Dupont demande un devis, relancer le 15 janvier"), "2027-01-15");
  assert.equal(day("Dupont demande un devis, rappeler le 1er mars"), "2027-03-01");
  assert.equal(day("Dupont asks for a quote, follow up March 3"), "2027-03-03");
  assert.equal(day("Dupont demande un devis, ne pas rappeler demain"), null, "a follow-up the owner rules out sets no date");
  assert.equal(day("Dupont demande un devis, relancer le 06/12"), null, "a day just passed is asked, not read as yesterday or as next year");
  const passed = readCase("Dupont demande un devis, relancer le 06/12", { customers: ["Dupont"], now: NOW }).questions.find((q) => q.code === "which_day");
  assert.deepEqual([passed.reason, passed.quote], ["past", "06/12"], "and the question says which words and why");
  assert.ok(passed.choices.every((c) => c > NOW), "every day offered as a button is after today");
  // A numeric date is read day first in every language, and says so beside the value.
  assert.equal(day("Dupont asks for a quote, follow up on 03/04"), "2027-04-03");
  assert.equal(at("Dupont asks for a quote, follow up on 03/04").source.note, "day_first");
  assert.equal(at("Dupont demande un devis, relancer le 25/12").source.note, undefined, "a date that reads one way only needs no remark");
});

test("tomorrow is the next calendar day across a clock change, in zones where the clock does change", async () => {
  // Under UTC or in Tokyo there is no clock change: the zones are set, and the test first checks the clock moves.
  const { spawnSync } = await import("node:child_process");
  const module = new URL("../src/shared/salesDesk.js", import.meta.url).href;
  const days = { "Europe/Paris": [[2027, 2, 27], [2027, 9, 30]], "America/New_York": [[2027, 2, 13], [2027, 10, 6]] };
  for (const [TZ, dates] of Object.entries(days)) {
    const script = `import { readCase } from ${JSON.stringify(module)};
      const out = ${JSON.stringify(dates)}.map(([y, m, d]) => {
        const evening = new Date(y, m, d, 23, 30), after = new Date(y, m, d + 1, 23, 30);
        const at = new Date(readCase("Dupont demande un devis, relancer demain", { customers: ["Dupont"], now: evening.getTime() }).fields.nextAt.value);
        return { moved: evening.getTimezoneOffset() !== after.getTimezoneOffset(), day: [at.getFullYear(), at.getMonth(), at.getDate()] };
      });
      console.log(JSON.stringify(out));`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ }, encoding: "utf8" });
    assert.equal(run.status, 0, `${TZ}\n${run.stderr}`);
    const out = JSON.parse(run.stdout);
    dates.forEach(([y, m, d], i) => {
      assert.equal(out[i].moved, true, `${TZ}: the clock changes the night after ${y}-${m + 1}-${d}`);
      assert.deepEqual(out[i].day, [y, m, d + 1], `${TZ}: tomorrow from ${y}-${m + 1}-${d} at 23:30`);
    });
  }
});

test("an amount is the figure written with its currency, whole, and never one glued from a neighbouring number", () => {
  const cents = (text) => readCase(text, { customers: ["Dupont"], now: NOW }).fields.amountCents.value;
  assert.equal(cents("Dupont demande un devis contrat 2027 950 €"), 95000, "the year before the amount is not its thousands");
  assert.equal(cents("Dupont : bon de commande 4512 300 €"), 30000);
  assert.equal(cents("Dupont demande un devis de 12'000 €"), 1200000);
  assert.equal(cents("Dupont demande un devis de 12 000 €"), 1200000);
  assert.equal(cents("Dupont demande un devis de 1 250,50 EUR"), 125050);
  assert.equal(cents("Dupont demande un devis de 12k€"), 1200000);
  assert.equal(cents("Dupont demande un avoir de -500 €"), null, "a negative figure is not the amount of an offer");
});

test("the title of a case is its first sentence, and a sentence in a language not read is not taken for a case", () => {
  assert.equal(readCase("M. Dupont demande une PAC de 8.5 kW. Il rappelle lundi.", { customers: ["Dupont"], now: NOW }).fields.title.value, "M. Dupont demande une PAC de 8.5 kW");
  assert.equal(looksLikeCase("Müller möchte ein Angebot über 12 000 €", {}), false);
  assert.equal(looksLikeCase("Un devis de 12 000 € pour la mairie", {}), true);
});

test("a date of next follow-up is owed only while the customer has not decided", () => {
  const rule = normalizeRule({ rule: "next_date_within", params: { days: 5 } });
  assert.equal(breaksRule(rule, { type: "opportunity", stage: "accepted", nextAt: null, history: [{ at: NOW - 9 * DAY, stage: "accepted" }] }, NOW), false, "accepting an offer clears its date; that is not a missing date");
});

test("a counted line agrees with its number in each language, and the language places the number", async () => {
  const { operationText: t } = await import("../src/i18n/operations.js");
  const { countParts } = await import("../src/services/company/teamCopy.js");
  const line = "{count} question(s) de l’équipe attendent votre réponse";
  assert.equal(t(line, "en", { count: 1 }), "1 question from the team waits for your answer");
  assert.equal(t(line, "en", { count: 3 }), "3 questions from the team wait for your answer");
  assert.equal(t(line, "fr", { count: 1 }), "1 question de l’équipe attend votre réponse");
  assert.equal(t(line, "fr", { count: 0 }), "0 question de l’équipe attend votre réponse", "French counts zero as one");
  assert.equal(t(line, "es", { count: 2 }), "2 preguntas del equipo esperan su respuesta");
  // Where the language does not open with the number, the brief keeps it in place instead of showing it twice.
  for (const locale of ["ru", "ja", "ko", "zh"]) {
    const text = t(line, locale, { count: 12 }), parts = countParts(text, 12);
    assert.equal(parts.found, true, locale);
    assert.equal(`${parts.before}12${parts.after}`, text, locale);
    assert.doesNotMatch(text, /\(|\[\[/, locale);
  }
  assert.deepEqual(countParts("3 questions wait", 3), { lead: true, found: true, before: "", after: "questions wait" });
  // No sentence that counts something still writes "(s)" in a language with plural forms.
  const fs = await import("node:fs");
  const copy = JSON.parse(fs.readFileSync(new URL("../src/i18n/operations-copy.json", import.meta.url))), locales = JSON.parse(fs.readFileSync(new URL("../src/i18n/operations-locales.json", import.meta.url)));
  for (const [name, map] of [["en", copy.en], ["fr", copy.fr], ["es", locales.es]])
    for (const [key, value] of Object.entries(map)) assert.doesNotMatch(value, /\{\w+\}[^{]*\((?:s|es|ies|x)\)/, `${name} ${key}`);
});

test("one late task reads as one late task, and the brief emphasises the count, not a threshold equal to it", async () => {
  const { operationText: t } = await import("../src/i18n/operations.js");
  const { countParts, markedCount, lineSentence } = await import("../src/services/company/teamCopy.js");
  // The owner reads these lines aloud to a customer or a partner: a pronoun that disagrees with one item reads as a slip.
  const said = [
    ["{count} tâche(s) en retard sur leur échéance", "fr", 1, "1 tâche en retard sur son échéance"],
    ["{count} tâche(s) en retard sur leur échéance", "fr", 21, "21 tâches en retard sur leur échéance"],
    ["{count} objectif(s) en retard sur leur échéance", "fr", 1, "1 objectif en retard sur son échéance"],
    ["{count} en retard sur leur échéance.", "fr", 1, "1 en retard sur son échéance."],
    ["{count} tâche(s) en retard sur leur échéance", "en", 1, "1 task past its due date"],
    ["{count} tâche(s) en retard sur leur échéance", "en", 21, "21 tasks past their due date"],
    ["{count} objectif(s) en retard sur leur échéance", "en", 1, "1 goal past its deadline"],
    ["{count} en retard sur leur échéance.", "en", 1, "1 past its deadline."],
    ["{count} document(s) attendent l’analyse de l’équipe", "en", 1, "1 document waits for the team to read it"],
    ["{count} document(s) attendent l’analyse de l’équipe", "en", 21, "21 documents wait for the team to read them"],
    ["{count} offre(s) acceptée(s) à transmettre à l’équipe qui réalise", "en", 1, "1 accepted offer to hand to the team that carries it out"],
    ["{count} offre(s) acceptée(s) à transmettre à l’équipe qui réalise", "en", 21, "21 accepted offers to hand to the team that carries them out"],
    ["{count} offre(s) acceptée(s) à transmettre à l’équipe qui réalise", "es", 1, "1 oferta aceptada por transmitir al equipo que la realiza"],
    ["{count} offre(s) acceptée(s) à transmettre à l’équipe qui réalise", "es", 21, "21 ofertas aceptadas por transmitir al equipo que las realiza"],
    ["{count} travaux acceptés par un client, transmis par une autre équipe : à prendre en charge", "fr", 1, "1 chantier accepté par un client, transmis par une autre équipe : à prendre en charge"],
    ["{count} travaux acceptés par un client, transmis par une autre équipe : à prendre en charge", "fr", 3, "3 chantiers acceptés par un client, transmis par une autre équipe : à prendre en charge"],
    ["sur {count} enregistrement(s)", "ru", 1, "по 1 записи"],
    ["sur {count} enregistrement(s)", "ru", 21, "по 21 записи"],
    ["sur {count} enregistrement(s)", "ru", 3, "по 3 записям"],
    ["sur {count} enregistrement(s)", "ru", 14, "по 14 записям"],
  ];
  for (const [source, locale, count, text] of said) assert.equal(t(source, locale, { count }), text, `${locale} ${count}`);
  assert.equal(t("{handed} sur {count} transmise(s) à l’équipe qui réalise.", "en", { handed: 1, count: 1 }), "1 of 1 handed to the team that carries it out.");
  assert.equal(t("{handed} sur {count} transmise(s) à l’équipe qui réalise.", "es", { handed: 1, count: 3 }), "1 de 3 transmitida al equipo que las realiza.");
  // 14 offers unanswered for more than 14 days: in every language the emphasised number is the one counted.
  for (const locale of ["en", "fr", "es", "ru", "ja", "ko", "zh"]) {
    const ui = (source, params) => t(source, locale, params), line = { code: "offers_unanswered", count: 14, params: {} };
    const plain = lineSentence(ui, line), parts = countParts(lineSentence(ui, { ...line, count: markedCount(14) }), 14);
    assert.equal(parts.found, true, locale);
    assert.equal(parts.lead ? `14 ${parts.after}` : `${parts.before}14${parts.after}`, plain, `${locale}: the marks leave the sentence as written`);
    assert.doesNotMatch(parts.before + parts.after, /\u2063/, locale);
    const at = parts.lead ? 0 : parts.before.length;
    assert.equal(plain.split("14").length - 1, 2, `${locale}: the count and the threshold are both written`);
    const counted = t("{count} offre(s) sans réponse depuis plus de 14 jours", locale, { count: "\u2063" }).indexOf("\u2063");
    assert.equal(at, counted, `${locale}: the emphasis sits where the translation put {count}`);
  }
  // A sentence written without marks still finds its count, as before.
  assert.deepEqual(countParts("3 questions wait", 3), { lead: true, found: true, before: "", after: "questions wait" });
});

test("a figure of the brief agrees with its number in Russian, and figures stay apart when two labels read alike", async () => {
  const { operationText: t } = await import("../src/i18n/operations.js");
  const { outcomeFigures } = await import("../src/services/company/teamCopy.js");
  // The figure is read as the number over its label: "1 offers accepted" in any language reads as a slip in a report sent on.
  const ru = (source, params) => t(source, "ru", params);
  const sales = (won, waiting, lost, complaints) => ({ domain: "sales", days: 30, won: { count: won, cents: 0, taken: 0, handed: 0 }, waiting: { count: waiting, cents: 0 }, lost: { count: lost }, complaints: { open: complaints } });
  const said = (o) => outcomeFigures(ru, o, String).figures.map((f) => `${f.count} ${f.label}`);
  assert.deepEqual(said(sales(1, 2, 5, 21)), ["1 предложение принято", "2 предложения ждут ответа клиента", "5 предложений потеряно", "21 жалоба к решению"]);
  assert.deepEqual(said(sales(21, 22, 11, 3)), ["21 предложение принято", "22 предложения ждут ответа клиента", "11 предложений потеряно", "3 жалобы к решению"]);
  const goals = outcomeFigures(ru, { domain: "goals", days: 30, goals: { met: 1, active: 3, late: 7 } }, String).figures.map((f) => `${f.count} ${f.label}`);
  assert.deepEqual(goals, ["1 цель достигнута", "3 цели в работе", "7 целей с просроченным сроком"]);
  // The period agrees too: one day, two days, five days.
  assert.equal(t("{count} offre(s) acceptée(s) en {days} jours, pour {amount}.", "ru", { count: 2, days: 1, amount: "100 €" }), "За 1 день принято предложений: 2, на 100 €.");
  assert.equal(t("{count} offre(s) acceptée(s) en {days} jours, pour {amount}.", "ru", { count: 2, days: 30, amount: "100 €" }), "За 30 дней принято предложений: 2, на 100 €.");
  // A figure is known by what it counts, not by how a language words it: the screen keys it by code.
  for (const o of [sales(1, 1, 1, 1), { domain: "purchasing", days: 30, received: { count: 1, paid: 1, onTime: 1, late: 0, undated: 0, proven: 1 }, waiting: { count: 1 }, open: { count: 1 } }]) {
    const figures = outcomeFigures(() => "même texte", o, String);
    const codes = [...figures.figures, ...figures.track].map((f) => f.code);
    assert.equal(new Set(codes).size, codes.length, `${o.domain}: every figure has its own code`);
    assert.ok(codes.every((c) => c && c !== "même texte"));
  }
});

test("every refusal of the briefs and of the sales desk reaches the owner in his language, without the transport's prefix", async () => {
  const fs = await import("node:fs");
  const { operationError } = await import("../src/i18n/operations.js");
  const { TEAM_RULES } = await import("../src/shared/teamRules.js");
  const { POLICY_RULES } = await import("../src/shared/maintenancePolicies.js");
  const copy = JSON.parse(fs.readFileSync(new URL("../src/i18n/operations-copy.json", import.meta.url))), locales = JSON.parse(fs.readFileSync(new URL("../src/i18n/operations-locales.json", import.meta.url)));
  const read = (path) => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  // Where a refusal can be written: the briefs' repositories, every shared module they import, the maintenance
  // brief's instructions and commands, and the channels the briefs speak through.
  const repos = ["teamBrief", "teamStanding", "teamSales", "companySales", "gmaoBrief", "gmaoActions", "gmaoWeek", "gmaoClientReports", "gmaoAutomation"];
  const sources = repos.map((file) => [file, read(`main/db/repos/${file}.js`)]);
  const shared = new Set(["maintenancePolicies", "maintenanceCommands"]);
  for (const [, source] of sources) for (const m of source.matchAll(/from ["']\.\.\/\.\.\/\.\.\/shared\/(\w+)\.js["']/g)) shared.add(m[1]);
  for (const file of shared) sources.push([file, read(`shared/${file}.js`)]);
  const ipc = read("main/ipc/db.js").split(/(?=ipcMain\.handle\()/).filter((part) => /^ipcMain\.handle\("db:(team|gmao|companySales)[:"]/.test(part));
  assert.ok(ipc.length > 50, "the briefs' channels are found");
  sources.push(["ipc/db.js", ipc.join("")]);
  // A refusal built from values is looked up as each value set writes it: the values are listed, never guessed.
  const ranges = [...Object.values(TEAM_RULES), ...Object.values(POLICY_RULES)].filter((spec) => spec.unit).map((spec) => `Give a whole number of ${spec.unit} between ${spec.min} and ${spec.max}.`);
  const written = (template) => {
    if (template.includes("${label}")) return ["Customer", "Customer decision evidence", "Scope / customer request", "Subject", "Message"].map((l) => template.replace("${label}", l));
    if (template === "Give a whole number of ${spec.unit} between ${spec.min} and ${spec.max}.") return ranges;
    assert.doesNotMatch(template, /\$\{/, `a refusal built from values no test lists: “${template}”`);
    return [template];
  };
  let seen = 0;
  for (const [file, source] of sources)
    for (const m of source.matchAll(/throw new Error\((["'`])((?:(?!\1).)*)\1/g))
      for (const message of written(m[2])) {
        const key = copy.keys[message];
        assert.ok(key, `${file}: no translation for “${message}”`);
        assert.ok(copy.fr[key] && copy.fr[key] !== message, `${file}: French missing for “${message}”`);
        for (const locale of ["zh", "ko", "ja", "es", "ru"]) assert.ok(locales[locale][key], `${file}: ${locale} missing for “${message}”`);
        seen++;
      }
  assert.ok(seen > 90, `${seen} refusals read`);
  assert.equal(operationError(new Error("Error invoking remote method 'db:team:decide': Error: Confirm the decision."), "fr"), "Confirmez la décision.");
  assert.equal(operationError(new Error("Error invoking remote method 'db:team:brief': Error: Give a whole number of days between 1 and 120."), "ja"), "日数は 1 から 120 までの整数で入力してください。");
});

test("the brief's writes are the owner's alone: no agent action reaches them", async () => {
  const fs = await import("node:fs");
  const { COMPANY_OPERATIONS } = await import("../src/shared/companyOperations.js");
  // The operations an agent's action can be routed to are listed by name; the brief's repositories are not among them.
  assert.deepEqual(Object.keys(COMPANY_OPERATIONS).filter((name) => /^team(Brief|Standing|Sales)?$/i.test(name)), []);
  assert.equal(COMPANY_OPERATIONS.companySales.writes.includes("saveFromSentence"), false, "the origin of a case is not writable through an agent's save");
  // No action an agent may name is one of the brief's decisions.
  const inputs = fs.readFileSync(new URL("../src/services/company/operationalToolInputs.js", import.meta.url), "utf8"), labels = fs.readFileSync(new URL("../src/services/company/actionLabels.js", import.meta.url), "utf8");
  for (const method of ["saveRule", "removeRule", "setAutonomy", "decide", "undo", "forget", "fileProposal", "understand", "setDraft"])
    for (const source of [inputs, labels]) assert.doesNotMatch(source, new RegExp(`['"](?:team|brief|standing)\\.${method}['"]`), method);
  // The channel the brief uses is its own, and says so.
  const ipc = fs.readFileSync(new URL("../src/main/ipc/db.js", import.meta.url), "utf8");
  assert.match(ipc, /ipcMain\.handle\("db:team:brief"/);
  assert.doesNotMatch(ipc, /operationalRepos = \{[^}]*team(Brief|Standing)/);
});

test("an instruction is kept whole or not at all: number words, working days, an amount, a range", async () => {
  const { readRule } = await import("../src/shared/teamRules.js");
  const { delayAfter, delayBefore } = await import("../src/shared/ruleDelays.js");
  const KEEP = "Toujours relancer un devis sans réponse sous ", D = ["team", "sales"];
  // The business reason: "quatre-vingt jours" kept as 24 days would chase a customer eight weeks early.
  assert.deepEqual(["quatre-vingt", "quatre-vingts", "soixante-dix", "quatre vingt dix", "quatre-vingt-dix-sept", "cent", "cent vingt", "one hundred and twenty", "dix-sept"].map(wordNumber), [80, 80, 70, 90, 97, 100, 120, 120, 17]);
  assert.deepEqual(["vingt-vingt", "dix dix", "un un un", "trente vingt"].map(wordNumber), [null, null, null, null], "words that build no number are none");
  for (const [words, days] of [["quatre-vingt jours", 80], ["cent vingt jours", 120], ["1 mois", 30], ["un mois", 30], ["2 semaines", 14], ["36 heures", 2]]) assert.equal(readRule(KEEP + words, D).rule.params.days, days, words);
  // A range, two delays, a vague quantity or a qualifier no rule carries: nothing is kept, and the words are named as written.
  for (const [text, words] of [[KEEP + "7 à 10 jours", "7 à 10 jours"], ["Relancer tout devis sans réponse après 7 jours, puis 14 jours", "7 jours … 14 jours"], [KEEP + "quelques jours", "quelques jours"], ["Toujours relancer un devis du lot 12 sans réponse sous 7 jours", "lot 12"], ["Toujours relancer un devis de 5 000 € sous 7 jours", "5 000 €"]]) {
    assert.deepEqual(readRule(text, D).problem, { code: "unread", words }, text);
    assert.equal(parseRule(text, D), null, text);
  }
  // Out of the rule's range: the range is said.
  assert.deepEqual(readRule(KEEP + "121 jours", D).problem, { code: "range", days: 121, min: 1, max: 120 });
  assert.deepEqual(readRule(KEEP + "18 semaines", D).problem, { code: "range", days: 126, min: 1, max: 120 });
  assert.deepEqual(readRule("Signale toute tâche en cours sans changement depuis 91 jours").problem, { code: "range", days: 91, min: 1, max: 90 });
  // Working days are Monday to Friday. NOW is Monday 7 December 2026: five working days after Thursday 3 is Thursday 10.
  const working = readRule(KEEP + "5 jours ouvrés", D).rule;
  assert.deepEqual(working.params, { days: 5, working: true });
  assert.deepEqual(readRule("Chase every quote within 5 working days", D).rule.params, { days: 5, working: true });
  const thursday = new Date(2026, 11, 3, 9).getTime();
  assert.equal(new Date(delayAfter(working.params, thursday)).toDateString(), new Date(2026, 11, 10, 9).toDateString());
  assert.equal(new Date(delayBefore(working.params, new Date(2026, 11, 10, 9).getTime())).toDateString(), new Date(thursday).toDateString());
  const offer = (sentDaysAgo, amountCents) => ({ id: "o", type: "opportunity", stage: "proposal", customer: "Dupont", title: "PAC", amountCents, history: [{ stage: "proposal", at: NOW - sentDaysAgo * DAY }], createdAt: NOW - sentDaysAgo * DAY, updatedAt: NOW - sentDaysAgo * DAY });
  // Sent on Monday 30 November: seven calendar days have passed, five working days have (Tue to Mon).
  assert.equal(breaksRule(working, offer(7, 100000), NOW), true);
  // Sent on Wednesday 2 December: five calendar days have passed, only three working days.
  assert.equal(breaksRule(working, offer(5, 100000), NOW), false, "a weekend is not two working days");
  assert.equal(breaksRule(normalizeRule({ rule: "followup_within", params: { days: 5 } }), offer(5, 100000), NOW), true);
  // The amount condition is part of the rule: an offer under it, or with no amount, is left alone.
  const above = readRule("Toujours relancer tout devis de plus de 5 000 € sans réponse depuis 7 jours", D).rule;
  assert.deepEqual(above.params, { days: 7, minCents: 500000 });
  assert.deepEqual([breaksRule(above, offer(8, 1200000), NOW), breaksRule(above, offer(8, 300000), NOW), breaksRule(above, offer(8, null), NOW)], [true, false, false]);
  assert.throws(() => normalizeRule({ rule: "task_stalled", params: { days: 3, minCents: 500000 } }), "a rule about tasks carries no amount");
  // The records are in euros: a condition in another currency is asked, never kept as so many euros.
  for (const figure of ["$5,000", "5 000 USD", "£5,000", "CHF 5'000"]) {
    const read = readRule(`Toujours relancer tout devis de plus de ${figure} sans réponse depuis 7 jours`, D);
    assert.equal(read.rule, undefined, figure);
    assert.deepEqual(read.problem, { code: "unread", words: figure }, figure);
  }
});

test("a question counts by the day a case was opened or an offer sent, and knows a customer typed without the capital", () => {
  const rec = (id, customer, type, stages, amountCents, updatedDaysAgo) => ({ id, customer, type, title: id, stage: stages[stages.length - 1][0], amountCents, history: stages.map(([stage, d]) => ({ stage, at: NOW - d * DAY })), createdAt: NOW - stages[0][1] * DAY, updatedAt: NOW - updatedDaysAgo * DAY });
  const cases = [
    rec("A", "Dupont", "opportunity", [["enquiry", 40], ["proposal", 3]], 1200000, 3),
    rec("B", "Dupont Clim", "opportunity", [["proposal", 20], ["accepted", 10]], 500000, 1),
    rec("C", "Martin", "opportunity", [["proposal", 60], ["accepted", 40], ["accepted", 0.1]], 800000, 0.1),
    rec("D", "Valeur", "opportunity", [["proposal", 20]], 300000, 20),
    rec("E", "Martin", "complaint", [["enquiry", 9], ["enquiry", 1]], null, 1),
    rec("G", "Durand", "opportunity", [["enquiry", 10], ["proposal", 2]], null, 2),
    rec("H", "Petit", "opportunity", [["enquiry", 1]], null, 1),
    rec("J", "Dupont", "opportunity", [["proposal", 6], ["accepted", 4]], 700000, 4),
  ];
  const customers = [...new Set(cases.map((r) => r.customer))];
  const ids = (text) => answerQuestion(readQuestion(text, { customers, now: NOW, hasCases: true }), { cases, tasks: [] }).refs.map((r) => r.id).sort().join("");
  assert.equal(ids("Combien de devis pour dupont ?"), "A", "the owner's own customer, typed fast, is not every customer");
  assert.equal(ids("combien de dossiers pour martin ?"), "CE");
  assert.equal(ids("Quelle est la valeur des devis ?"), "ADG", "the word valeur is not the customer Valeur");
  assert.equal(ids("How much is waiting in quotes for valeur?"), "D");
  // E was opened nine days ago and edited yesterday; C was accepted forty days ago and edited today.
  assert.equal(ids("Combien de réclamations cette semaine ?"), "");
  assert.equal(ids("Combien de dossiers cette semaine ?"), "HJ");
  assert.equal(ids("Combien de devis envoyés cette semaine ?"), "AGJ", "an offer sent this week counts as sent although the customer has accepted since");
  assert.equal(ids("Combien de devis signés aujourd'hui ?"), "");
  assert.equal(ids("Combien de devis acceptés ce mois ?"), "BJ");
  const asks = (text) => answerQuestion(readQuestion(text, { customers, now: NOW, hasCases: true }), { cases, tasks: [] }).verdict;
  assert.deepEqual([asks("Est-ce que Petit a accepté ?"), asks("Est-ce que Leroy a accepté ?"), asks("Dupont a-t-il accepté le devis ?")], ["no", "none", "yes"]);
});

test("a music video team's owner sets the rendering limit in a sentence, in hours or minutes, or nothing is kept", () => {
  // Past this limit the team proposes buying the rendering of the shots left; every purchase still waits for the owner.
  const market = ["team", "market"];
  assert.deepEqual(parseRule("limite de rendu 2 heures", market), { rule: "render_limit", domain: "market", params: { minutes: 120 } });
  assert.deepEqual(parseRule("Limite de rendu : 90 minutes", market)?.params, { minutes: 90 });
  assert.deepEqual(parseRule("render limit 1h30", market)?.params, { minutes: 90 });
  assert.deepEqual(parseRule("límite de renderizado 3 horas", market)?.params, { minutes: 180 });
  assert.deepEqual(parseRule("limite de rendu 1,5 heure", market)?.params, { minutes: 90 });
  // A team the market does not weigh has no such rule.
  assert.equal(parseRule("limite de rendu 2 heures", ["team"]), null);
  // Never kept as less than the sentence says: an order beside it, another figure, two limits, or a limit out of range.
  assert.deepEqual(readRule("limite de rendu 2 heures et paie le fournisseur", market).problem, { code: "unread", words: "paie le fournisseur" });
  assert.deepEqual(readRule("limite de rendu 2 heures pour le clip 3", market).problem, { code: "unread", words: "clip 3" });
  assert.deepEqual(readRule("limite de rendu 2 heures ou 90 minutes", market).problem, { code: "unread", words: "2 heures … 90 minutes" });
  assert.deepEqual(readRule("limite de rendu 2 minutes", market).problem, { code: "unread", words: "2 minutes" });
  assert.deepEqual(readRule("limite de rendu 30 heures", market).problem, { code: "unread", words: "30 heures" });
  // The team's other instructions read as before.
  assert.deepEqual(parseRule("Toute tâche en cours sans changement depuis 3 jours est signalée", market)?.params, { days: 3 });
});
