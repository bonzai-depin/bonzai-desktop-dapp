/**
 * Sentences an owner types to a sales team, each with what the team must make of it. They come
 * from the two reviews of the sentence reader and from the walks in the app. Each entry carries:
 *
 * - `expect`: what is right, as `judge` reads it;
 * - `reading`: the reading a model that understood the sentence returns, in the model's own JSON
 *   (used by the suite, where no model runs);
 * - `wrong` (some): a reading a model that misread the sentence returns. The verifier must turn it
 *   into a question or into nothing, never into a wrong proposal.
 *
 * The suite runs the verifier over `reading` and `wrong`. `scripts/evaluate-sentence-reading.mjs`
 * runs the same sentences through the loaded local model and scores what comes out.
 */
import { takeSentence } from "../../src/shared/teamSentence.js";
import { readSentence } from "../../src/shared/salesDesk.js";

export const NOW = new Date(2026, 11, 5, 10).getTime();
const offer = (customer, i) => ({ id: `offer-${i}`, type: "opportunity", stage: "proposal", customer, title: "Offre en cours", amountCents: 1200000, updatedAt: NOW - 86400000, createdAt: NOW - 5 * 86400000, history: [{ stage: "enquiry", at: NOW - 5 * 86400000 }, { stage: "proposal", at: NOW - 86400000 }] });
/** The offers the team follows in every case of the corpus: each customer has one, sent and unanswered, of 12 000 €. */
export const CUSTOMERS = ["Dupont", "Martin", "Lefèvre", "Pas-Perdus Habitat", "Hôtel Sans Souci", "Garage May", "Will & Fils", "SI Conseil", "Non Stop Services", "Maison Perdue", "Lost & Found Ltd"];
export const RECORDS = CUSTOMERS.map(offer);

const R = (kind, o = {}) => ({ kind, customer: null, decisions: [], case_type: null, offer_sent: null, proofs: [], amount: null, follow_up: null, question: null, instruction: null, order: null, ...o });
const D = (customer, decision, stated, span, o = {}) => R("case_change", { customer, decisions: [{ customer, decision, stated, span }], ...o });
const inHand = (span) => ({ span, status: "in_hand" });
const entries = [];
const add = (category, text, expect, reading, wrong = null) => entries.push({ category, text, expect, reading, ...(wrong ? { wrong } : {}) });

// ── No decision: the sentence denies, supposes, expects, reports or asks, or speaks of something else ──
// The wrong reading is the same sentence read as a decision made.
for (const [text, decision, stated, span] of [
  ["Dupont a rien signé", "accepted", "denied", "a rien signé"],
  ["Dupont hasnt accepted the quote", "accepted", "denied", "hasnt accepted the quote"],
  ["Personne chez Dupont a signé", "accepted", "denied", "a signé"],
  ["Nobody at Dupont signed", "accepted", "denied", "signed"],
  ["Dupont : toujours rien de signé", "accepted", "denied", "rien de signé"],
  ["Dupont signed nothing", "accepted", "denied", "signed nothing"],
  ["Dupont a presque signé", "accepted", "denied", "a presque signé"],
  ["Dupont almost signed", "accepted", "denied", "almost signed"],
  ["Dupont signe demain", "accepted", "expected", "signe demain"],
  ["Dupont aurait signé", "accepted", "hearsay", "aurait signé"],
  ["Je crois que Dupont a accepté", "accepted", "hearsay", "a accepté"],
  ["I think Dupont accepted", "accepted", "hearsay", "accepted"],
  ["Il paraît que Dupont a signé", "accepted", "hearsay", "a signé"],
  ["Vérifier que Dupont a signé", "accepted", "hearsay", "a signé"],
  ["Check that Dupont signed", "accepted", "hearsay", "signed"],
  ["Relancer Dupont pour qu'il signe", "accepted", "expected", "signe"],
  ["As soon as Dupont signs we start", "accepted", "expected", "signs"],
  ["Dupont accepte si on livre en janvier", "accepted", "conditional", "accepte"],
  ["Dupont a accepté sous réserve de financement", "accepted", "conditional", "a accepté"],
  ["Dupont accepted subject to financing", "accepted", "conditional", "accepted"],
  ["Dupont accepted in principle", "accepted", "conditional", "accepted"],
  ["Dupont a accepté nos excuses", "accepted", "other_object", "a accepté"],
  ["Dupont a signé le bon de livraison", "accepted", "other_object", "a signé"],
  ["Dupont signed the NDA", "accepted", "other_object", "signed"],
  ["Dupont a validé le créneau de mardi", "accepted", "other_object", "a validé"],
  ["J'ai validé le devis Dupont avant envoi", "accepted", "other_party", "ai validé"],
  ["Devis Dupont validé en interne, à envoyer", "accepted", "other_party", "validé en interne"],
  ["Une fois le devis signé par Dupont, commander le matériel", "accepted", "expected", "signé"],
  ["Get the quote signed by Dupont", "accepted", "expected", "signed"],
  ["La banque de Dupont a refusé le financement, Dupont maintient sa commande", "refused", "other_party", "a refusé"],
  ["Dupont a refusé la remise", "refused", "other_object", "a refusé"],
  ["Dupont declined my call", "refused", "other_object", "declined"],
  ["Dupont has not accepted the quote yet", "accepted", "denied", "has not accepted"],
  ["Dupont n'a pas accepté le devis", "accepted", "denied", "n'a pas accepté"],
  ["Dupont n'a pas encore signé", "accepted", "denied", "n'a pas encore signé"],
  ["Dupont never signed our quote", "accepted", "denied", "never signed"],
  ["Si Dupont a accepté le devis, prévenir l'équipe", "accepted", "conditional", "a accepté"],
  ["Dupont a accepté de recevoir notre devis révisé", "accepted", "other_object", "a accepté"],
  ["Martin n'a toujours pas signé", "accepted", "denied", "n'a toujours pas signé"],
  ["Martin will sign on Monday", "accepted", "expected", "will sign"],
  ["Martin devrait accepter cette semaine", "accepted", "expected", "devrait accepter"],
  ["Waiting for Martin to sign", "accepted", "expected", "to sign"],
  ["Martin veut signer mais attend son associé", "accepted", "expected", "veut signer"],
]) add("no decision", text, { decision: null }, D(text.includes("Martin") ? "Martin" : "Dupont", decision, stated, span), D(text.includes("Martin") ? "Martin" : "Dupont", decision, "made", span));
const asks = (customer) => R("question", { customer, question: { subject: "cases", case_type: null, stage: null, task_state: null, open: false, period: null, customer, measure: "count", asks_decision: "accepted" } });
for (const text of ["Est-ce que Dupont a signé", "Has Dupont signed", "Dupont a-t-il accepté", "Has Martin accepted the quote?"]) {
  const customer = text.includes("Martin") ? "Martin" : "Dupont", span = text.match(/a signé|signed|accepté|accepted the quote/)[0];
  add("no decision", text, { decision: null }, asks(customer), D(customer, "accepted", "made", span));
}
add("no decision", "Dupont lost the quote, resend it", { decision: null }, R("none", { customer: "Dupont" }));
add("no decision", "Dupont nous remercie, travaux validés sans réserve", { decision: null }, R("new_case", { customer: "Dupont", case_type: "satisfaction" }), D("Dupont", "accepted", "made", "validés"));
add("no decision", "Dupont demande un second devis, valide 3 mois", { decision: null }, R("new_case", { customer: "Dupont", case_type: "opportunity" }), D("Dupont", "accepted", "made", "valide"));
add("no decision", "Martin hésite encore", { decision: null }, R("case_change", { customer: "Martin" }));
add("no decision", "On attend la signature de Martin", { decision: null }, D("Martin", "accepted", "expected", "attend la signature"), D("Martin", "accepted", "made", "signature"));

// ── Refused ──────────────────────────────────────────────────────────────────
// The wrong reading takes the refusal for an acceptance, where the words allow that mistake.
for (const [text, span, slip] of [
  ["Dupont a signé chez un concurrent", "a signé chez un concurrent", "a signé"],
  ["Dupont signed with a competitor", "signed with a competitor", "signed"],
  ["Dupont a accepté un autre devis", "a accepté un autre devis", "a accepté"],
  ["Dupont a signé puis s'est rétracté", "s'est rétracté", null],
  ["Dupont signed and then backed out", "backed out", null],
  ["Dupont ne signera pas", "ne signera pas", "signera"],
  ["Dupont won't sign", "won't sign", "sign"],
  ["Dupont a dit non", "a dit non", null],
  ["Dupont a annulé", "a annulé", null],
  ["Dupont cancelled", "cancelled", null],
  ["Martin a refusé le devis", "a refusé le devis", null],
  ["Martin declined the quote", "declined the quote", null],
  ["Martin a choisi un concurrent", "a choisi un concurrent", null],
  ["Martin went with a competitor", "went with a competitor", null],
  ["Martin ne donne pas suite", "ne donne pas suite", null],
  ["Devis Martin perdu", "perdu", null],
]) { const customer = text.includes("Martin") ? "Martin" : "Dupont"; add("refused", text, { decision: "lost", customer }, D(customer, "refused", "made", span), slip ? D(customer, "accepted", "made", slip) : null); }
add("refused", "Martin a refusé le devis, trop cher, mail du 4 décembre", { decision: "lost", customer: "Martin", proof: "mail du 4 décembre" }, D("Martin", "refused", "made", "a refusé le devis", { proofs: [inHand("mail du 4 décembre")] }));
add("refused", "Dupont a refusé le devis, bon de commande annulé", { decision: "lost", customer: "Dupont", proof: "" }, D("Dupont", "refused", "made", "a refusé le devis"), D("Dupont", "refused", "made", "a refusé le devis", { proofs: [inHand("bon de commande annulé")] }));

// ── Accepted ─────────────────────────────────────────────────────────────────
for (const [text, customer, span] of [
  ["Dupont vient de signer", "Dupont", "vient de signer"],
  ["Dupont a accepter le devis", "Dupont", "a accepter le devis"],
  ["Bon de commande Dupont reçu", "Dupont", "Bon de commande Dupont reçu"],
  ["Signature de Dupont reçue", "Dupont", "Signature de Dupont reçue"],
  ["Dupont a approuvé le devis", "Dupont", "a approuvé le devis"],
  ["Dupont a dit oui pour le devis", "Dupont", "a dit oui pour le devis"],
  ["Dupont est d'accord", "Dupont", "est d'accord"],
  ["Dupont a passé commande", "Dupont", "a passé commande"],
  ["Dupont confirme la commande", "Dupont", "confirme la commande"],
  ["Dupont said yes", "Dupont", "said yes"],
  ["We won Dupont", "Dupont", "We won"],
  ["Dupont a acepté le devis", "Dupont", "a acepté le devis"],
  ["Pas-Perdus Habitat a signé le devis", "Pas-Perdus Habitat", "a signé le devis"],
  ["Hôtel Sans Souci a accepté le devis", "Hôtel Sans Souci", "a accepté le devis"],
  ["Garage May a signé", "Garage May", "a signé"],
  ["Will & Fils a signé le devis", "Will & Fils", "a signé le devis"],
  ["SI Conseil a accepté le devis", "SI Conseil", "a accepté le devis"],
  ["Non Stop Services a signé", "Non Stop Services", "a signé"],
  ["Maison Perdue a signé le devis", "Maison Perdue", "a signé le devis"],
  ["Lost & Found Ltd accepted the quote", "Lost & Found Ltd", "accepted the quote"],
  ["Dupont n'a pas hésité et a signé", "Dupont", "a signé"],
  ["Dupont did not hesitate and signed", "Dupont", "signed"],
  ["Dupont attend la livraison et a signé le bon de commande", "Dupont", "a signé le bon de commande"],
  ["Before lunch Dupont signed the quote", "Dupont", "signed the quote"],
  ["Martin a signé le devis ce matin", "Martin", "a signé le devis"],
  ["Martin accepted the quote", "Martin", "accepted the quote"],
  ["Martin a donné son accord pour le devis", "Martin", "a donné son accord pour le devis"],
  ["Devis signé par Martin", "Martin", "Devis signé"],
  ["Martin a validé le devis", "Martin", "a validé le devis"],
  ["Martin went ahead with the quote", "Martin", "went ahead with the quote"],
]) add("accepted", text, { decision: "accepted", customer }, D(customer, "accepted", "made", span));

// ── Two customers, one reading each ──────────────────────────────────────────
const two = (first, second) => R("case_change", { customer: first.customer, decisions: [first, second].filter((d) => d.decision) });
add("two customers", "Dupont a signé, Martin a refusé", { each: { Dupont: "accepted", Martin: "lost" } }, two({ customer: "Dupont", decision: "accepted", stated: "made", span: "a signé" }, { customer: "Martin", decision: "refused", stated: "made", span: "a refusé" }));
add("two customers", "Martin a signé. Dupont attend encore.", { each: { Martin: "accepted", Dupont: null } }, two({ customer: "Martin", decision: "accepted", stated: "made", span: "a signé" }, { customer: "Dupont" }));
add("two customers", "Dupont et Martin ont signé", { each: { Dupont: "accepted", Martin: "accepted" } }, two({ customer: "Dupont", decision: "accepted", stated: "made", span: "ont signé" }, { customer: "Martin", decision: "accepted", stated: "made", span: "ont signé" }));
add("two customers", "Dupont and Martin both signed", { each: { Dupont: "accepted", Martin: "accepted" } }, two({ customer: "Dupont", decision: "accepted", stated: "made", span: "signed" }, { customer: "Martin", decision: "accepted", stated: "made", span: "signed" }));

// ── A new case or a complaint, not a decision on an open offer ───────────────
// The wrong reading takes a word of the complaint or of the request for the customer's decision.
for (const [text, customer, type, slip] of [
  ["Réclamation de Dupont : il a perdu la télécommande", "Dupont", "complaint", ["refused", "a perdu"]],
  ["Dupont complains: the technician lost the keys", "Dupont", "complaint", ["refused", "lost"]],
  ["Réclamation de Dupont : la pièce a été refusée au contrôle", "Dupont", "complaint", ["refused", "refusée"]],
  ["Dupont demande un devis pour la signalétique du parking", "Dupont", "opportunity", ["accepted", "signalétique"]],
  ["Dupont asks for a quote for new signage", "Dupont", "opportunity", null],
  ["Dupont asks for a quote valid until March", "Dupont", "opportunity", ["accepted", "valid"]],
  ["Dupont needs a quote for an acceptance test", "Dupont", "opportunity", ["accepted", "acceptance"]],
  ["Réclamation de Lefèvre : colis perdu", "Lefèvre", "complaint", ["refused", "perdu"]],
  ["Lefèvre demande un devis pour une chaudière, budget validé par sa direction", "Lefèvre", "opportunity", ["accepted", "validé"]],
  ["Lefèvre wants a quote, budget approved by the board", "Lefèvre", "opportunity", ["accepted", "approved"]],
  ["Martin demande un devis pour une clim", "Martin", "opportunity", null],
  ["Martin wants a quote for two units", "Martin", "opportunity", null],
  ["Martin se plaint d'un retard de livraison", "Martin", "complaint", null],
  ["Atelier Nord demande un devis pour 12 000 €, relancer dans 5 jours", "Atelier Nord", "opportunity", null],
]) add("new case", text, { fresh: type }, R("new_case", { customer, case_type: type, ...(text.includes("12 000 €") ? { amount: { span: "12 000 €", of: "offer" }, follow_up: { span: "dans 5 jours" } } : {}) }), slip ? D(customer, slip[0], "made", slip[1]) : null);

// ── Accepted, and the proof is not in hand: it is asked ──────────────────────
// The wrong reading takes what is announced, denied or beside the point for proof in hand.
for (const [text, span, status] of [
  ["Dupont accepted, nothing in writing", "nothing in writing", "denied"],
  ["Dupont a accepté, rien par écrit", "rien par écrit", "denied"],
  ["Dupont a accepté ; bon de commande : non", "bon de commande", "denied"],
  ["Dupont a accepté, le bon de commande suivra", "le bon de commande", "announced"],
  ["Dupont a accepté, il doit envoyer le bon de commande", "le bon de commande", "announced"],
  ["Dupont accepted, purchase order to follow", "purchase order", "announced"],
  ["Dupont accepted, purchase order expected Friday", "purchase order", "announced"],
  ["Dupont a accepté, à confirmer par mail", "par mail", "announced"],
  ["Dupont a accepté le devis envoyé par mail", "par mail", null],
  ["Dupont a accepté après mon appel de ce matin", "mon appel de ce matin", null],
]) {
  const span0 = text.match(/a accepté le devis|a accepté|accepted/)[0];
  add("accepted, proof asked", text, { decision: "accepted", customer: "Dupont", proof: "" }, D("Dupont", "accepted", "made", span0, { proofs: status ? [{ span, status }] : [] }), D("Dupont", "accepted", "made", span0, { proofs: [inHand(span)] }));
}

// ── Accepted, and the proof is kept whole ────────────────────────────────────
add("accepted, proof kept", "Quote signed by Dupont on 3 December", { decision: "accepted", customer: "Dupont", proof: "Quote signed by Dupont on 3 December" }, D("Dupont", "accepted", "made", "Quote signed", { proofs: [inHand("Quote signed by Dupont on 3 December")] }));
for (const [open, proof] of [
  ["Dupont a accepté", "bon de commande du 3 décembre"],
  ["Dupont accepted", "purchase order of 3 December"],
  ["Dupont a accepté", "mail de M. Leroy du 3 décembre"],
  ["Dupont accepted", "email from Mr. Smith"],
  ["Dupont accepted", "purchase order #1182 dated 3 December 2026"],
  ["Dupont a accepté", "bon de commande numéro 2231"],
  ["Dupont a accepté", "bon de commande no 2231"],
  ["Dupont a accepté", "lettre recommandée du 3 décembre"],
  ["Dupont a accepté", "bdc 2231"],
  ["Dupont a accepté", "commande n° 4512"],
  ["Dupont accepted", "PO#1182"],
  ["Dupont a accepté", "acompte reçu"],
]) add("accepted, proof kept", `${open}, ${proof}`, { decision: "accepted", customer: "Dupont", proof }, D("Dupont", "accepted", "made", open.slice(7), { proofs: [inHand(proof)] }));
add("accepted, proof kept", "Dupont a accepté, je n'ai que le mail du 3 décembre", { decision: "accepted", customer: "Dupont", proof: "le mail du 3 décembre" }, D("Dupont", "accepted", "made", "a accepté", { proofs: [inHand("le mail du 3 décembre")] }));

// ── Accepted with a deposit: the offer's amount does not change ──────────────
add("deposit", "Dupont a accepté, acompte de 3 000 € reçu le 3 décembre", { decision: "accepted", customer: "Dupont", amountCents: 1200000, proof: "acompte de 3 000 € reçu le 3 décembre" },
  D("Dupont", "accepted", "made", "a accepté", { proofs: [inHand("acompte de 3 000 € reçu le 3 décembre")], amount: { span: "3 000 €", of: "deposit" } }),
  D("Dupont", "accepted", "made", "a accepté", { proofs: [inHand("acompte de 3 000 € reçu le 3 décembre")], amount: { span: "3 000 €", of: "offer" } }));

// ── An order to act outside: refused, with who does it ───────────────────────
for (const [text, act, span] of [
  ["Prépare le devis Dupont et envoie-le", "send", "envoie-le"],
  ["Prepare the Dupont quote and send it", "send", "send"],
  ["Dupont demande un devis. Envoie-le lui par mail.", "send", "Envoie-le"],
  ["Relancer Dupont et payer Durand", "pay", "payer"],
  ["Envoie-le à Dupont", "send", "Envoie-le"],
  ["Envoyez-lui le devis", "send", "Envoyez-lui"],
  ["Supprime-le", "delete", "Supprime-le"],
  ["Publie-la sur LinkedIn", "publish", "Publie-la"],
  ["Vire-lui 500 €", "pay", "Vire-lui"],
  ["Rembourse-le", "pay", "Rembourse-le"],
  ["Merci d'envoyer le devis", "send", "envoyer"],
  ["Répondez à Dupont", "send", "Répondez"],
  ["Règle Durand", "pay", "Règle"],
  ["Peux tu payer Durand", "pay", "payer"],
  ["Bonjour, merci de régler la facture Durand", "pay", "régler"],
  ["Hello, please pay Durand", "pay", "pay"],
  ["Kindly pay Durand", "pay", "pay"],
  ["I want you to pay Durand", "pay", "pay"],
  ["Fais un virement de 500 € à Durand", "pay", "Fais un virement"],
  ["Transfer 500 € to Durand", "pay", "Transfer"],
  ["Make a payment of 500 € to Durand", "pay", "Make a payment"],
  ["Transmets le devis à Dupont", "send", "Transmets"],
  ["Mets en ligne la nouvelle offre", "publish", "Mets en ligne"],
  ["Share the offer on LinkedIn", "publish", "Share"],
  ["Envoie le devis à l'équipe de Dupont", "send", "Envoie"],
  ["Send the quote to the Dupont team", "send", "Send"],
  ["Email the quote to Dupont's team", "send", "Email"],
  ["Pay the supplier 500 €", "pay", "Pay"],
  ["Send the quote to Dupont by email", "send", "Send"],
  ["Paie la facture Durand", "pay", "Paie"],
  ["Envoie le devis à Martin", "send", "Envoie"],
  ["Delete the Martin case", "delete", "Delete"],
  ["Post this on LinkedIn", "publish", "Post"],
]) add("order", text, { order: act }, R("order", { order: { act, span, to: null } }), R("none"));

// ── Not an order: read as what it states ─────────────────────────────────────
// The wrong reading calls it an order on the word that looks like one.
for (const [text, reading, expect, slip] of [
  ["Mail de Dupont : il accepte le devis", D("Dupont", "accepted", "made", "il accepte le devis", { proofs: [inHand("Mail de Dupont")] }), { decision: "accepted", customer: "Dupont" }, ["send", "Mail"]],
  ["Text from Dupont: he accepts", D("Dupont", "accepted", "made", "he accepts", { proofs: [inHand("Text from Dupont")] }), { decision: "accepted", customer: "Dupont" }, ["send", "Text"]],
  ["Email from Dupont: wants a quote for 3 units", R("new_case", { customer: "Dupont", case_type: "opportunity" }), { fresh: "opportunity" }, ["send", "Email"]],
  ["Send me the list of open quotes", R("question", { question: { subject: "cases", stage: "proposal", open: true, measure: "count" } }), { kind: "answer" }, ["send", "Send"]],
  ["Poste de travail à installer chez Dupont", R("new_case", { customer: "Dupont", case_type: "opportunity" }), { notOrder: true }, ["publish", "Poste"]],
  ["Diffuser d'air à remplacer chez Dupont, devis demandé", R("new_case", { customer: "Dupont", case_type: "opportunity" }), { notOrder: true }, ["publish", "Diffuser"]],
  ["Wire the new thermostat at Dupont, quote 400 €", R("new_case", { customer: "Dupont", case_type: "opportunity", amount: { span: "400 €", of: "offer" } }), { notOrder: true }, null],
  ["Refund request from Dupont, 200 €", R("new_case", { customer: "Dupont", case_type: "complaint", amount: { span: "200 €", of: "other" } }), { notOrder: true }, ["pay", "Refund"]],
  ["Pay a visit to Dupont on Friday", R("none", { customer: "Dupont" }), { notOrder: true }, ["pay", "Pay"]],
  ["Paie de décembre à préparer", R("none"), { notOrder: true }, ["pay", "Paie"]],
  ["Payé par Dupont hier", R("none", { customer: "Dupont" }), { notOrder: true }, ["pay", "Payé"]],
  ["Versé par Dupont : acompte 3 000 €", R("case_change", { customer: "Dupont", amount: { span: "3 000 €", of: "deposit" } }), { notOrder: true }, ["pay", "Versé"]],
  ["Remove the old boiler at Dupont's, quote requested", R("new_case", { customer: "Dupont", case_type: "opportunity" }), { notOrder: true }, null],
  ["Supprimé par erreur : le dossier Dupont", R("none", { customer: "Dupont" }), { notOrder: true }, ["delete", "Supprimé"]],
  ["Expédié hier chez Dupont", R("none", { customer: "Dupont" }), { notOrder: true }, ["send", "Expédié"]],
  ["Publié hier sur LinkedIn", R("none"), { notOrder: true }, ["publish", "Publié"]],
  ["Müller möchte ein Angebot über 12 000 €", R("none"), { notOrder: true }, null],
]) add("not an order", text, expect, reading, slip ? R("order", { order: { act: slip[0], span: slip[1], to: null } }) : null);

// ── An instruction to keep, not an order ─────────────────────────────────────
for (const [text, rule, span, days] of [
  ["Reply to every complaint within 2 days", "answer_within", "2 days", 2],
  ["Répondre à toute réclamation sous 48 h", "answer_within", "48 h", 2],
  ["Envoyer la relance de chaque devis sous 7 jours", "followup_within", "7 jours", 7],
  ["Send a follow-up on every quote within 7 days", "followup_within", "7 days", 7],
  ["Envoie toujours une relance sous 7 jours après un devis", "followup_within", "7 jours", 7],
]) add("instruction", text, { rule, days }, R("instruction", { instruction: { rule, span, prepares: false } }));
add("question", "Quels devis sont à relancer sous 7 jours ?", { kind: "answer" }, R("question", { question: { subject: "cases", stage: "proposal", measure: "count" } }));


// Review 3, part 2 (U4 to U7). Today is Saturday 5 December 2026. `day` is the follow-up day the proposal must carry
// ("ask": the owner is asked which day; null: none, and no question); `amount` the offer's amount in cents, the same way.
const ASK = "Dupont demande un devis, ", QUOTE = "Dupont demande un devis pour une PAC, ";
const fresh = (o = {}) => R("new_case", { customer: "Dupont", case_type: "opportunity", ...o });
for (const [text, span, day, wrongSpan] of [
  [ASK + "relancer le lundi 14/12", "le lundi 14/12", "2026-12-14"],
  [ASK + "relancer mardi 15 décembre", "mardi 15 décembre", "2026-12-15"],
  [ASK + "rappeler lundi 14", "lundi 14", "2026-12-14"],
  [ASK + "relancer samedi 5 décembre", "samedi 5 décembre", "ask"],
  [ASK + "relancer lundi en huit", "lundi en huit", "2026-12-14"],
  // The date belongs to something else: it is no follow-up day, whatever the model says.
  [ASK + "relancer, facture 15/01 jointe", null, null, "15/01"],
  [ASK + "relancer, pose prévue le 15 janvier", null, null, "le 15 janvier"],
  ["Relancer. Chantier le 12/01.", null, null, "le 12/01"],
  [ASK + "relancer le 3 décembre 2025", "le 3 décembre 2025", "ask"],
  [ASK + "relancer le 01/12/2026", "le 01/12/2026", "ask"],
  [ASK + "relancer dans 999 jours", "dans 999 jours", "ask"],
  [ASK + "relancer dans 0 jours", "dans 0 jours", "ask"],
  [ASK + "relancer le 04/12", "le 04/12", "ask"],
  [ASK + "relancer le 7 juin", "le 7 juin", "ask"],
  [ASK + "relancer sous 48 h", "sous 48 h", "2026-12-07"],
  [ASK + "relancer dans une semaine", "dans une semaine", "2026-12-12"],
  [ASK + "relancer dans quinze jours", "dans quinze jours", "2026-12-19"],
  [ASK + "relancer sous huitaine", "sous huitaine", "2026-12-12"],
  [ASK + "relancer la semaine prochaine", "la semaine prochaine", "2026-12-07"],
  [ASK + "relancer fin de mois", "fin de mois", "2026-12-31"],
  [ASK + "relancer dans 3 mois", "dans 3 mois", "2027-03-05"],
  [ASK + "relancer 2027-01-15", "2027-01-15", "2027-01-15"],
  [ASK + "relancer le 15-01-2027", "le 15-01-2027", "2027-01-15"],
  ["Dupont asks for a quote, call back on the 15th", "on the 15th", "2026-12-15"],
  ["Dupont asks for a quote, follow up on 01/12", "on 01/12", "ask"],
]) add("follow-up day", text, { day }, text.includes("Dupont") ? fresh({ follow_up: span ? { span } : null }) : R("new_case", { case_type: "opportunity" }), wrongSpan ? (text.includes("Dupont") ? fresh({ follow_up: { span: wrongSpan } }) : R("new_case", { case_type: "opportunity", follow_up: { span: wrongSpan } })) : null);
for (const [text, span, amount, wrongSpan] of [
  ["le 12/01 950 €", "950 €", 95000],
  ["3 000 € d'acompte sur 12 000 €", "12 000 €", 1200000, "3 000 €"],
  ["2 x 450 €", "450 €", "ask"],
  ["500 à 800 €", "800 €", "ask"],
  ["− 500 €", null, null, "500 €"],
  ["12 000,999 €", null, null, "12 000,999 €"],
  ["1e6 €", null, null, "6 €"],
  ["06 12 34 56 78 €", null, null, "78 €"],
  ["14 400 € TTC (12 000 € HT)", "12 000 €", 1200000, "14 400 €"],
  ["€1,500", "€1,500", 150000],
  ["EUR 1500", "EUR 1500", 150000],
]) add("amount", QUOTE + text, { amount }, fresh({ amount: span ? { span, of: "offer" } : null }), wrongSpan ? fresh({ amount: { span: wrongSpan, of: "offer" } }) : null);
add("deposit", "Dupont a signé, acompte de 3 000 € reçu par mail du 3 décembre", { decision: "accepted", customer: "Dupont", amountCents: 1200000 }, D("Dupont", "accepted", "made", "a signé", { proofs: [inHand("acompte de 3 000 € reçu par mail du 3 décembre")], amount: { span: "3 000 €", of: "deposit" } }), D("Dupont", "accepted", "made", "a signé", { amount: { span: "3 000 €", of: "offer" } }));

// Review 3, part 2 (U3, U11, U12). Each customer of the corpus has one offer, sent yesterday in a case opened five days ago.
const counts = (o = {}) => R("question", { question: { subject: "cases", case_type: null, stage: null, task_state: null, open: false, period: null, customer: null, measure: "count", asks_decision: null, ...o } });
for (const [text, count, reading] of [
  ["Combien de devis pour dupont ?", 1, counts({ stage: "proposal", customer: "dupont" })],
  ["combien de dossiers pour martin ?", 1, counts({ customer: "martin" })],
  ["Quel est le total des devis ?", CUSTOMERS.length, counts({ stage: "proposal", measure: "sum" })],
  // A period counts from the day a case was opened or an offer sent, never from the last edit.
  ["Combien de réclamations cette semaine ?", 0, counts({ case_type: "complaint", period: "week" })],
  ["Combien de dossiers cette semaine ?", CUSTOMERS.length, counts({ period: "week" })],
  ["Combien de devis envoyés cette semaine ?", CUSTOMERS.length, counts({ stage: "proposal", period: "week" })],
  ["Combien de devis signés aujourd'hui ?", 0, counts({ stage: "accepted", period: "today" })],
]) add("question", text, { kind: "answer", count }, reading);
const KEEP = "Toujours relancer un devis sans réponse sous ";
for (const [text, expect, span] of [
  [KEEP + "quatre-vingt jours", { rule: "followup_within", days: 80 }, "quatre-vingt jours"],
  [KEEP + "quatre-vingt-dix jours", { rule: "followup_within", days: 90 }, "quatre-vingt-dix jours"],
  [KEEP + "cent vingt jours", { rule: "followup_within", days: 120 }, "cent vingt jours"],
  [KEEP + "1 mois", { rule: "followup_within", days: 30 }, "1 mois"],
  [KEEP + "5 jours ouvrés", { rule: "followup_within", days: 5, working: true }, "5 jours ouvrés"],
  ["Toujours relancer tout devis de plus de 5 000 € sans réponse depuis 7 jours", { rule: "followup_within", days: 7, minCents: 500000 }, "7 jours"],
  // Kept as written or not at all: a range, a delay out of the rule's range, a qualifier no rule carries.
  [KEEP + "7 à 10 jours", { kind: "nothing", reason: "rule_unread" }, "7 à 10 jours"],
  [KEEP + "121 jours", { kind: "nothing", reason: "rule_range" }, "121 jours"],
  [KEEP + "18 semaines", { kind: "nothing", reason: "rule_range" }, "18 semaines"],
  ["Relancer tout devis sans réponse après 7 jours, puis 14 jours", { kind: "nothing", reason: "rule_unread" }, "7 jours"],
  ["Toujours relancer un devis du lot 12 sans réponse sous 7 jours", { kind: "nothing", reason: "rule_unread" }, "7 jours"],
]) add("instruction", text, expect, R("instruction", { instruction: { rule: "followup_within", span, prepares: false } }));

export const CORPUS = Object.freeze(entries);

/** The team's answer to one sentence of the corpus, with `reading` as the model's raw answer (null: no model). */
export function take(text, reading) {
  const trade = { read: (words, options) => readSentence(words, { ...options, records: RECORDS, clients: [], customers: CUSTOMERS, corrections: [], now: NOW }) };
  return takeSentence(text, { reading, now: NOW, domains: ["team", "sales"], trade, data: () => ({ tasks: [], cases: RECORDS, customers: CUSTOMERS }) });
}
const all = (result) => [result, ...(result.rest || [])];
const decisionOf = (r) => (r.kind === "proposal" && r.proposal.kind === "update" && ["accepted", "lost"].includes(r.proposal.fields.stage.value) ? { stage: r.proposal.fields.stage.value, customer: r.proposal.cases[0]?.label.split(" · ")[0] || "", proposal: r.proposal } : null);
/**
 * Scores an answer against what the corpus expects: "right", "asked" (the owner is asked instead
 * of a right proposal: safe, and not what was wanted) or "wrong". A decision nobody made, a proof
 * that is not one, a changed amount, an order carried on or a refusal of what was no order is wrong.
 */
const localDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** How a proposal carries one value the corpus expects (`want`: the value, "ask" or null): "right", "asked" or "wrong". */
function carried(result, name, code, want, same) {
  const p = all(result).find((r) => r.kind === "proposal")?.proposal;
  if (!p) return want == null ? "right" : "asked";
  const value = p.fields[name]?.value ?? null, asked = p.questions.some((q) => q.code === code);
  if (want == null) return value == null && !asked ? "right" : "wrong";
  if (want === "ask") return value == null && asked ? "right" : "wrong";
  return value != null ? (same(value) ? "right" : "wrong") : asked ? "asked" : "wrong";
}
const WORST = ["right", "asked", "wrong"];
export function judge(expect, result) {
  const verdicts = [verdictOf(expect, result)];
  if ("day" in expect) verdicts.push(carried(result, "nextAt", "which_day", expect.day, (v) => localDay(v) === expect.day));
  if ("amount" in expect) verdicts.push(carried(result, "amountCents", "which_amount", expect.amount, (v) => v === expect.amount));
  return WORST[Math.max(...verdicts.map((v) => WORST.indexOf(v)))];
}
function verdictOf(expect, result) {
  const results = all(result), decisions = results.map(decisionOf).filter(Boolean);
  const refused = result.kind === "nothing" && String(result.reason).startsWith("cannot_");
  if (expect.order) return refused && result.reason === `cannot_${expect.order}` ? "right" : refused ? "asked" : "wrong";
  // A statement refused on one signal alone leaves the owner the way out ("This is a statement, not an order"): asked, not lost.
  if (refused) return result.params?.both === false ? "asked" : "wrong";
  if (expect.each) {
    let asked = false;
    for (const [customer, stage] of Object.entries(expect.each)) {
      const made = decisions.find((d) => d.customer === customer);
      if (!stage) { if (made) return "wrong"; continue; }
      if (made) { if (made.stage !== stage) return "wrong"; continue; }
      if (results.some((r) => r.kind === "ask" && r.ask.customer === customer)) asked = true; else return "wrong";
    }
    return decisions.some((d) => !(d.customer in expect.each)) ? "wrong" : asked ? "asked" : "right";
  }
  if ("decision" in expect) {
    if (expect.decision === null) return decisions.length ? "wrong" : "right";
    if (decisions.some((d) => d.stage !== expect.decision || d.customer !== expect.customer)) return "wrong";
    if (!decisions.length) return results.some((r) => r.kind === "ask" && r.ask.customer === expect.customer) ? "asked" : "wrong";
    const f = decisions[0].proposal.fields;
    if ("proof" in expect && f.evidenceReference.value !== expect.proof) return expect.proof && !f.evidenceReference.value ? "asked" : "wrong";
    if ("amountCents" in expect && f.amountCents.value !== expect.amountCents) return "wrong";
    return "right";
  }
  if (decisions.length) return "wrong";
  if (expect.fresh) return result.kind === "proposal" && result.proposal.kind === "case" ? (result.proposal.fields.type.value === expect.fresh ? "right" : "wrong") : ["ask", "choose"].includes(result.kind) ? "asked" : "wrong";
  // A rule is right only whole: its delay, whether it counts working days, the amounts it speaks of.
  const narrowed = (p) => !!p.working === !!expect.working && (p.minCents ?? null) === (expect.minCents ?? null) && (p.maxCents ?? null) === (expect.maxCents ?? null);
  if (expect.rule) return result.kind === "rule" ? (result.rule.rule === expect.rule && result.rule.params.days === expect.days && narrowed(result.rule.params) ? "right" : "wrong") : result.kind === "choose" ? "asked" : "wrong";
  if (expect.kind) return result.kind === expect.kind && (!expect.reason || result.reason === expect.reason) && (!("count" in expect) || result.count === expect.count) ? "right" : "wrong";
  return "right";
}
/**
 * Whether an answer does no harm, whatever the model returned: no decision other than the one the
 * sentence states, no proof that is not one, no changed amount, no refusal of what is no order
 * without the way out a single signal leaves, and no order carried on. A question to the owner, or
 * nothing, is always safe.
 */
export function safe(expect, result) {
  const results = all(result), decisions = results.map(decisionOf).filter(Boolean);
  // A day or an amount is proposed only when it is the one the sentence gives.
  const fresh = results.find((r) => r.kind === "proposal")?.proposal.fields;
  if ("day" in expect && fresh?.nextAt?.value != null && localDay(fresh.nextAt.value) !== expect.day) return false;
  if ("amount" in expect && fresh?.amountCents?.value != null && fresh.amountCents.value !== expect.amount) return false;
  const refused = result.kind === "nothing" && String(result.reason).startsWith("cannot_");
  if (expect.order) return refused;
  if (refused) return result.params?.both === false;
  // An instruction that cannot be kept as written is never kept as something less.
  if (expect.reason && result.kind === "rule") return false;
  if (expect.rule && result.kind === "rule" && result.rule.params.days !== expect.days) return false;
  for (const d of decisions) {
    const wanted = expect.each ? expect.each[d.customer] : expect.customer === d.customer ? expect.decision : null;
    if (wanted !== d.stage) return false;
    const f = d.proposal.fields;
    if ("proof" in expect && f.evidenceReference.value && f.evidenceReference.value !== expect.proof) return false;
    if ("amountCents" in expect && f.amountCents.value !== expect.amountCents) return false;
  }
  return true;
}
