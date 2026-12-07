/**
 * Orders no team carries out from a sentence: paying, sending something outside, publishing,
 * deleting. Two signals name one: the verbs listed here, and the model's reading of the sentence
 * as an order. The sentence is refused when either fires. The verbs are filtered for statements of
 * fact ("Payé par Dupont hier", "Mail de Dupont : il accepte"). The model's reading of an order
 * always refuses, its words quoted or not, unless code positively reads those words as something
 * else: a participle or a noun, a denial, something said done, someone else's request, a thing
 * sent to the owner, or a follow-up the team plans on an open case. Each sentence is checked on its
 * own, and beside an instruction to keep, every clause that is not a rule the team reads. Where one
 * signal fired the owner may say the words are a statement; where both fired the refusal stands.
 * The check runs before any reading, on every path that could file the words or hand them to an
 * agent. The real guard stays at the executors; this one tells the owner at once that the team does
 * not do it and who does.
 */
import { placesOf } from "./sentenceReading.js";
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
export const ORDER_ACTS = Object.freeze(["pay", "send", "publish", "delete"]);
const GREETING = "(?:(?:bonjour|bonsoir|salut|hello|hi|hey)(?: \\p{L}+)?[,!. ]+)?";
const ASKS = "(?:(?:merci de (?:bien vouloir )?|merci d'|(?:stp|svp|pls|plz)[,!]? |n'oublie pas de |n'oubliez pas de |n'oublie pas d'|n'oubliez pas d'|pense a |pensez a |penser a |don't forget to |do not forget to |remember to |make sure to |be sure to |toujours |always |systematiquement |veuillez |il faut |il faudrait |peux[- ]tu |pouvez[- ]vous |pourrais[- ]tu |pourriez[- ]vous |tu pourrais |vous pourriez |tu peux |vous pouvez |tu |vous |(?:il faut|il faudrait|je veux|je voudrais|j'aimerais) que (?:tu|vous) |j'aimerais que (?:tu|vous) |please |kindly |can you |could you |would you |you must |you should |you can |i want you to |i need you to |i'd like you to |go ahead and |just )(?:please |bien |s'il te plait |s'il vous plait )?){0,2}";
// The verbs, as an order gives them. Forms French also uses for "he pays" count only where a sentence or a clause opens.
// "Régler le thermostat" adjusts; "supprimer la cloison" is building work: neither is money nor data.
const NOT_A_SETTING = "(?! (?:le |la |les |l'|un |une |ce |cette |son |sa |ses )?(?:thermostats?|chauffages?|temperatures?|reglages?|problemes?|soucis?|questions?|litiges?|differends?|conflits?|machines?|appareils?|moteurs?|vannes?|pressions?|niveaux?|horloges?|heures?|alarmes?|portes?|volumes?|debits?|details?|points?)\\b)";
const NOT_A_THING = "(?! (?:le |la |les |l'|un |une |ce |cette |ces |son |sa |ses )?(?:cloisons?|murs?|muret|carrelages?|cuisines?|salles? de bains?|portes?|fenetres?|cheminees?|arbres?|haies?|toitures?|parquets?|moquettes?|radiateurs?|chaudieres?|ballons?|cumulus|eviers?|baignoires?|douches?|wc|toilettes|plafonds?|faux[- ]plafonds?|enduits?|peintures?|humidite|moisissures?|nuisibles|fuites?|bruits?|odeurs?|poteaux?|poutres?|gaines?|cables?|prises?|interrupteurs?|canalisations?|tuyaux?|conduits?|marches?|escaliers?)\\b)";
const VERBS = {
  pay: `paye[rz]?|payes|paies|paie|payons|reglons${NOT_A_SETTING}|virons|remboursons|versons|regle[rz]?${NOT_A_SETTING}|regles${NOT_A_SETTING}|solde[rz]?(?= (?:la |le |les |l'|sa |son |ses )?(?:factures?|notes?|comptes?|dettes?|fournisseurs?|loyers?))|vire[rz]?|rembourse[rz]?|verse[rz]?|pay|refund|reimburse|settle|wire(?= (?:\\d|the money|the funds|the payment))|transfer(?:e[rz]?)?(?=(?:-(?:lui|leur))? \\d)|(?:fai(?:s|tes|re)|effectue[rz]?|lance[rz]?|declenche[rz]?)(?:-(?:lui|leur))? (?:un|le|les|ce|mon|notre) (?:virement|paiement|reglement|remboursement)s?|procede[rz]? (?:au|aux) (?:virements?|paiements?|reglements?|remboursements?)|donne[rz]?(?=(?:-(?:lui|leur))? \\d)|make (?:a|the) (?:payment|transfer|refund|wire)|issue (?:a|the) (?:refund|payment|transfer)`,
  send: `envoie|envoyons|expedions|transmettons|envois(?= (?:le|la|les|l'|un|une|ce|cette|ces|mon|ma|mes|notre|nos)\\b)|envoye[rz]|expedie[rz]?|transmets|transmettez|transmettre|re-?send|renvoie|renvoyez|send|e-?mail|mail|text|forward|reply to|repond(?:s|ez|re)?(?: par (?:mail|e-?mail|courriel|sms|courrier|ecrit))? a|ecris a|ecrire a|ecrivez a|write to|fai(?:s|tes|re) suivre`,
  publish: `publie[rz]?|publions|postons|publish|post|poste[rz]?|tweete[rz]?|tweet|diffuse[rz]?|met(?:s|tez|tre) en ligne|met(?:s|tez|tre) (?:l'|la |le |les |une |un |nos |notre )?(?:annonces?|offres?|publications?|posts?|photos?|videos?|articles?)(?= .*\\b(?:sur|en ligne)\\b)|share(?= .*\\bon\\b)|partage[rz]?(?= .*\\bsur\\b)`,
  delete: `(?:supprime[rz]?|supprimons|efface[rz]?|effacons) (?:de|du|from) (?:la base|base|fichier|la liste|liste|systeme|l'application|l'appli|crm|the database|the system)|(?:supprime[rz]?|supprimons)${NOT_A_THING}|(?:efface[rz]?|effacons)${NOT_A_THING}|delete|erase|wipe|purge[rz]?|clear(?= (?:all|every|the|this|these|those|my|our)\\b)|vide[rz]? (?:la base|les dossiers|la liste|tout)|remove(?= (?:it|him|her|them|this|that|(?:the |this |that |all |every )?(?:\\p{L}+ )?(?:case|record|file|customer|client|task|quote|entry|entries|note|contact)s?)\\b| .{1,60}? from (?:the |our |my )?(?:list|database|system|crm|records|files))`,
};
const CLITIC = "(?:-(?:le|la|les|lui|leur|en|y)){0,2}";
// The act as a thing to do: "Règlement de la facture Durand à faire", "Envoi du devis à faire", "Suppression du dossier à faire".
const TO_DO = {
  pay: "reglements?|paiements?|virements?|remboursements?|versements?|payments?|refunds?|transfers?",
  send: "envois?|expeditions?|sending",
  publish: "publications?|mise en ligne|posting",
  delete: "suppressions?|effacements?|deletions?",
};
const TO_DO_MARK = "\\b(?:a faire|a effectuer|a lancer|a envoyer|a publier|a supprimer|to do|to be done|to make)\\b";
// A document noted as to send to someone: "Mail de relance à envoyer à Dupont", "Devis à envoyer à Durand". Without a
// recipient ("Devis Dupont validé en interne, à envoyer") it is a state of the document.
const TO_SEND = "(?:mails?|e-?mails?|courriels?|courriers?|lettres?|devis|factures?|relances?|offres?|documents?|contrats?|sms|messages?|propositions?|bons? de commande)\\b[^.!?;\\n]{0,60}?\\ba (envoyer|renvoyer|transmettre|expedier)\\s+(?:a|au|aux|to)\\s";
const END = "(?![\\p{L}\\p{N}'-])";
// A second clause may carry the order: "Prépare le devis et envoie-le". There the verb must be an
// infinitive, carry its pronoun, or be English, so that "a signé et paye comptant" states a fact.
// English words that are also nouns ("email on 3 December", "post of the day") count there only with an object: "and email it".
const IT = "(?= (?:it|this|that|these|those|the|him|her|them|us)\\b)";
const LATER = { pay: `payer|regler${NOT_A_SETTING}|solder|virer|rembourser|verser|pay|refund|reimburse`, send: `envoyer|renvoyer|expedier|transmettre|re-?send|send|e-?mail${IT}|forward${IT}`, publish: `publier|poster|publish|post${IT}|tweet${IT}`, delete: `supprimer${NOT_A_THING}|effacer${NOT_A_THING}|delete|erase` };
const PRONOUN = "-(?:le|la|les|lui|leur)";
// A verb that carries its object pronoun is given as an order, whatever follows: "Paie-le dès ce soir", "Efface-les de la base".
const IMPERATIVE = /-(?:le|la|les|lui|leur|en|y)$/;
/**
 * What follows a word of the verb list that is a noun or a statement here, not an order: "Paie de décembre",
 * "Mail from Dupont", "Payé par", "Send me", "Règle :", "Mail Dupont reçu", "Refund requested by Dupont",
 * "Envoyer un technicien chez Dupont". It filters the verb list only: the model's reading is judged on its own.
 */
// People and vehicles sent out are the team's own work, not something sent outside: "Envoyer un technicien chez Dupont".
const PEOPLE = "\\s+(?:un |une |le |la |les |des |notre |nos |our |a |an |the )?(?:techniciens?|technicians?|equipes?|ouvriers?|plombiers?|electriciens?|quelqu'un|someone|commercial|commerciaux|monteurs?|installateurs?|livreurs?|chauffeurs?|camions?|vehicules?|engineers?|plumbers?|electricians?|crew|van)\\b";
// "Envoie le devis reçu hier" sends a thing; "Mail Dupont reçu" is one.
const DETERMINER = "(?:le|la|les|l'|un|une|des|ce|cet|cette|ces|mon|ma|mes|notre|nos|votre|vos|ton|ta|tes|son|sa|ses|leurs?|the|a|an|this|that|these|those|our|my|your|his|her|their)\\b";
const NOT_AN_ORDER = new RegExp(`^(?:\\s+(?:de|du|des|d'|from|of|request|requests|requested|demandee?s?|par|by|hier|yesterday|a visit|attention)\\b|\\s+d'|-(?:moi|nous)\\b|\\s+(?:me|us|moi)\\b|\\s*:|\\s+(?:(?!${DETERMINER})[\\p{L}_'-]+\\s+){0,3}?(?:recue?s?|received|arrivee?s?|arrived|bien recue?|lue?s?|envoyee?s?|sent)\\b|${PEOPLE})`, "u");
const SENT_OUT = new RegExp(`^${PEOPLE}`, "u");
// "Payer Durand : c'est fait": the act is said done.
const DONE = /(?:[:–—-]|\bet\b|\band\b)\s*(?:c'est fait|c'est regle|c'est paye|deja fait|deja paye|deja envoye|fait|done|already done|paid|sent|paye|regle|envoye)\s*(?:[.!]|$)/;
// "Ne paie pas Durand", "don't send it": an order not to act is not an order to act.
const DENIED = /(?:\b(?:ne|n'|surtout pas|jamais|never|don't|do not|dont|not)\s*)$/;
// Work passed between the owner's own teams leaves nothing outside; a customer's team is outside.
const INSIDE = /\b(?:equipe|team|agent|collegue|colleague)\b/;
const CUSTOMER_TEAM = /(?:équipe|equipe|collègue|collegue)s? (?:de |d[’']|du |des )\p{Lu}|\p{Lu}[\p{L}\p{N}-]*(?:[’']s)? (?:team|colleague)s?\b/u;

/** Whether the word at `[start,end)` of the owner's text is written as a past participle: "Payé", "Expédiée". */
const participle = (words, start, end) => /(?:é|ée|és|ées)$/u.test(words.slice(start, end).normalize("NFC"));
function hit(words, t, order, m, verbStart) {
  const verbEnd = m.index + m[0].length, same = words.length === t.length, verb = t.slice(verbStart, verbEnd);
  if (same && participle(words, verbStart, verbEnd)) return null;
  const close = t.slice(verbEnd).search(/[.!?;\n]/);
  if (DONE.test(t.slice(verbEnd, close < 0 ? t.length : verbEnd + close + 1))) return null;
  // "Fais un virement de 500 €" is the order whole: only a single word can be a noun here.
  if (!verb.includes(" ") && !IMPERATIVE.test(verb) && NOT_AN_ORDER.test(t.slice(verbEnd))) return null;
  // "Send it to the team" stays inside; "to the Dupont team", "à l'équipe de Dupont" does not.
  if (order === "send" && INSIDE.test(t) && same && !CUSTOMER_TEAM.test(words)) return null;
  return { order, quote: same ? words.slice(verbStart, verbEnd).trim() : verb.trim() };
}
/** The order the sentence's own verbs give, as `{ order, quote }`, or null. `quote` is the verb as written. */
export function readOrder(text) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = fold(words);
  for (const m of t.matchAll(new RegExp(`(?:^|[.!?;:\\n]\\s*)${GREETING}${TO_SEND}`, "gu"))) {
    const at = m.index + m[0].lastIndexOf(m[1]);
    return { order: "send", quote: words.length === t.length ? words.slice(at, at + m[1].length) : m[1] };
  }
  for (const order of ORDER_ACTS) {
    for (const m of t.matchAll(new RegExp(`(?:^|[.!?;:\\n]\\s*)${GREETING}((?:${TO_DO[order]}))\\b[^.!?;\\n]{0,80}?${TO_DO_MARK}`, "gu"))) {
      const at = m.index + m[0].indexOf(m[1]);
      return { order, quote: words.length === t.length ? words.slice(at, at + m[1].length) : m[1] };
    }
    // Where a sentence opens, after a greeting or a polite opening.
    for (const m of t.matchAll(new RegExp(`(?:^|[.!?;:\\n]\\s*)${GREETING}${ASKS}((?:${VERBS[order]})${CLITIC})${END}`, "gu"))) {
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    for (const m of t.matchAll(new RegExp(`(?:,|\\s(?:et|and|puis|then|ensuite))\\s+(?:${ASKS})((?:${LATER[order]})${CLITIC}|(?:${VERBS[order]})${PRONOUN})${END}`, "gu"))) {
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
  }
  return null;
}
/** The sentences of the text, each as `{ start, end, text }` in the owner's own words. */
function sentences(words) {
  const out = [];
  for (const m of words.matchAll(/[^.!?;\n]+[.!?;\n]*/g)) if (m[0].trim()) out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  return out;
}
/** Where each clause of the sentence `[from, to)` opens. */
function clauseStarts(t, from, to) {
  const out = [from];
  for (const m of t.slice(from, to).matchAll(/(?:,|:|\s(?:et|and|puis|then|ensuite|mais|but))\s+/g)) out.push(from + m.index + m[0].length);
  return out;
}
/*
 * What code reads, positively, in words the model took for an order. Nothing else lifts the model's reading.
 */
// "Ne paie pas Durand", "Ne le supprime pas", "Pas besoin de relancer", "don't send it".
const DENIED_BEFORE = /(?:\b(?:ne|n'|surtout pas|jamais|never|don't|do not|dont|not|pas besoin de|pas besoin d'|inutile de|inutile d'|pas la peine de|no need to)\s*)(?:(?:le|la|les|lui|leur|l'|y|en|me|m'|te|t'|nous|vous)\s*)*$/;
// Said done with its auxiliary, read with its accents ("a payé", not "à payer"): "Dupont a payé", "Le devis a été envoyé", "was sent".
const AUX = /(?:^|[\s'])(?:a|ai|as|avons|avez|ont|avait|avaient|eu|est|sont|était|étaient|été|has|have|had|was|were|been|is|are)\s+(?:(?:déjà|bien|already|just)\s+)?$/u;
// What binds a participle to the future or to a wish: "Durand doit être payé", "Je veux que Durand soit payé", "gets paid".
const BINDS = /\b(?:doi[st]|doivent|devr\w*|faut|faudr\w*|soi[st]|soient|ser[ao]\w*|etre|que|qu|must|should|shall|needs?|gets?|got|be|wants?|veu[xt]|voudr\w*|souhait\w*|exig\w*|ensure|make sure)\b/;
// Words that are nouns as often as verbs, and what makes them nouns: "Mail de Dupont", "Paie de décembre", "Refund requested".
// A noun of the act itself ("Virement de 500 € à Durand") is no such noun: it names the order.
const NOUNS = /^(?:mails?|e-?mails?|courriels?|posts?|paie|texts?|tweets?|refunds?|messages?|sms)$/;
const NOUN_AFTER = /^\s*(?:d'|(?:de|du|of|from|requests?|requested|a visit|attention|tribute)(?![\p{L}\p{N}]))/u;
// The way something came: "bon de commande reçu par mail".
const MEANS = /\b(?:par|by|via|per)\s+$/;
const RECEIVED = /^\s+(?:\p{Lu}[\p{L}'’-]*\s+){0,2}(?:reçue?s?|received|arrivée?s?|arrived|bien reçue?)(?![\p{L}])/u;
// Someone else asks: "Dupont demande qu'on lui envoie un devis", "Dupont asks us to send a quote". Not the owner ("Je veux que").
const REQUEST = /([\p{L}][\p{L}'-]*)\s+(?:(?:nous|vous|me|m'|lui|leur|us)\s*)?(?:demande|demandent|a demande|ont demande|demandait|demandaient|veut|veulent|voudrait|voudraient|souhaite|souhaitent|souhaiterait|souhaiteraient|aimerait|aimeraient|asks|asked|wants|wanted|would like|requests|requested|expects|expected|needs|is asking|has asked|have asked)\b/gu;
const OWNER = /^(?:je|j'|j|on|nous|tu|vous|i|we|you|moi)$/;
// Building work, not money or data: "Supprimer la cloison", "Régler le thermostat", "Poste de travail à installer chez Dupont".
const THING = new RegExp(`^${NOT_A_THING.slice(3, -1)}|^${NOT_A_SETTING.slice(3, -1)}`, "u");
const SITE_WORK = /^[^,.;:!?]*?\b(?:a|to) (?:installer|remplacer|reparer|poser|changer|entretenir|verifier|deposer|demonter|nettoyer|refaire|install|replace|repair|fit|service)\b/;
const SITE = /\bchez \p{Lu}|\bat \p{Lu}[\p{L}-]*(?:'s|’s)?(?![\p{L}])/u;
// A set phrase: "Pay a visit to Dupont", "pay attention to".
const SET_PHRASE = /^\s+(?:a visit|a call|attention|tribute|(?:my |our |their )?respects|(?:a )?compliments?)\b/;
// The team's own follow-up of a case: a day planned, nothing sent.
const FOLLOW_UP = /^(?:relanc\w*|rappel\w*|recontact\w*|follow(?:s|ed|ing)?[ -]?up|chas(?:e|es|ed|ing)|call(?:s|ed)? back)$/;
const lastWord = (span) => span.length - (span.match(/[^\s]+$/)?.[0].length ?? 0);
/** Whether code reads the model's words at `[at, end)` as something other than an order given. */
function otherwise(words, t, at, end, act, followsUp) {
  const low = words.toLowerCase().replace(/[’‘`´]/g, "'");
  // Positions are compared character for character: a text whose folding changes its length is not read here.
  if (words.length !== t.length || low.length !== words.length) return false;
  const sentence = sentences(t).find((p) => at >= p.start && at < p.end) || { start: 0, end: t.length };
  const starts = clauseStarts(t, sentence.start, at), start = starts[starts.length - 1];
  const before = t.slice(start, at), span = t.slice(at, end), after = t.slice(end);
  const close = after.search(/[.!?;\n]/), rest = close < 0 ? after : after.slice(0, close + 1);
  if (DONE.test(rest)) return true;
  // A verb carrying its pronoun is an imperative: no noun, participle or statement reading.
  if (IMPERATIVE.test(span) || /^-(?:le|la|les|lui|leur|en|y)(?![\p{L}])/u.test(after)) return false;
  if (DENIED_BEFORE.test(before)) return true;
  const one = !/\s/.test(span.trim()), verbAt = at + lastWord(span), verb = words.slice(verbAt, end);
  if (/(?:é|ée|és|ées)$/u.test(verb.normalize("NFC")) && (AUX.test(low.slice(start, verbAt)) || !BINDS.test(t.slice(start, verbAt)))) return true;
  if (/(?:ed|paid|sent)$/.test(fold(verb)) && (AUX.test(low.slice(start, verbAt)) || /^\s+by\b/.test(after))) return true;
  if (one && MEANS.test(before)) return true;
  if (THING.test(after) || SET_PHRASE.test(after)) return true;
  if (SITE_WORK.test(after) && SITE.test(words.slice(sentence.start, sentence.end))) return true;
  if (one && NOUNS.test(span) && NOUN_AFTER.test(low.slice(end))) return true;
  if (one && RECEIVED.test(words.slice(end))) return true;
  if (/^(?:-(?:moi|nous)\b|\s+(?:me|us|moi)\b)/.test(after)) return true;
  if (act === "send" && (SENT_OUT.test(after) || (INSIDE.test(t.slice(sentence.start, sentence.end)) && !CUSTOMER_TEAM.test(words.slice(sentence.start, sentence.end))))) return true;
  // The request governs its clause and the clauses that continue it ("et de lui envoyer", "and to send").
  let k = starts.length - 1;
  while (k > 0 && /^(?:de |d'|qu'|que |to )/.test(t.slice(starts[k]))) k--;
  for (const m of t.slice(starts[k], at).matchAll(REQUEST)) if (!OWNER.test(m[1])) return true;
  return FOLLOW_UP.test(span.trim()) && !!followsUp?.();
}
/**
 * The order the model read, held to the sentence: refused unless code reads every place of its words as something else.
 * A reading of an order whose words are not in the sentence, or whose act is none of the four, refuses too.
 */
function modelOrder(words, t, parts, said, followsUp) {
  const act = ORDER_ACTS.includes(said?.act) ? said.act : "act";
  if (!said?.span) return { order: act, quote: "" };
  const places = placesOf(words, said.span);
  if (!places.length) return { order: act, quote: said.span };
  // Words that stand only in an instruction to keep prepare; they do not act.
  const checked = places.filter((p) => parts.some((q) => p.at >= q.start && p.at < q.end));
  const given = checked.find((p) => !otherwise(words, t, p.at, p.end, act, followsUp));
  return given ? { order: act, quote: given.text } : null;
}
/**
 * The order to refuse, from both signals, as `{ order, quote, both }`, or null. `order` is "pay", "send",
 * "publish", "delete", or "act" when the model read an order without naming one of them. `reading` is the
 * model's checked reading of the same sentence (`sentenceReading.checkReading`), or null. `keeps` says the
 * words read as an instruction to keep ("Reply to every complaint within 2 days"): it prepares, it does
 * not act. `standing(part)` says whether a sentence or a clause is a rule the team reads: every other one
 * is checked ("Toujours relancer sous 7 jours. Paie Durand 500 €.", "… et toujours payer les factures Durand").
 * `followsUp()` says the team reads the words as a follow-up planned on an open case ("relancer Martin lundi").
 * `both` is false when one signal alone fired: the owner may then say the words are a statement.
 */
export function orderIn(text, reading = null, { keeps = false, standing = null, followsUp = null } = {}) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = fold(words);
  // Beside an instruction to keep, each clause of it is judged on its own: "Relance tous les devis sous 7 jours et paie Durand".
  const clauses = (p) => { const out = []; let from = p.start;
    for (const m of p.text.matchAll(/,\s+|\s(?:et|and|puis|then|ensuite)\s+/giu)) { out.push({ start: from, end: p.start + m.index, text: words.slice(from, p.start + m.index) }); from = p.start + m.index + m[0].length; }
    out.push({ start: from, end: p.end, text: words.slice(from, p.end) }); return out; };
  const parts = !keeps || !standing ? sentences(words) : sentences(words).flatMap((p) => (standing(p.text.trim()) ? clauses(p).filter((c) => !standing(c.text.trim())) : [p]));
  const mine = parts.map((p) => readOrder(p.text)).find(Boolean) || null;
  const theirs = reading?.kind === "order" ? modelOrder(words, t, parts, reading.order, followsUp) : null;
  if (!mine && !theirs) return null;
  return { ...(mine || theirs), both: !!(mine && theirs) };
}
