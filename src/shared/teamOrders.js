/**
 * Orders no team carries out from a sentence: paying, sending something outside, publishing,
 * deleting. Two signals name one: the verbs listed here, and the model's reading of the sentence
 * as an order to act outside. The sentence is refused when either fires. The verbs are filtered for
 * statements of fact ("Payé par Dupont hier", "Mail de Dupont : il accepte"); the model's reading
 * is taken when its words are a verb of the act, as an order gives it (imperative, or infinitive
 * after "il faut", "merci de", "à"), where a sentence or a clause opens, and not denied. Each
 * sentence is checked on its own, also beside an instruction to keep. Where one signal fired the
 * owner may say the words are a statement; where both fired the refusal stands. The check runs
 * before any reading, on every path that could file the words or hand them to an agent. The real
 * guard stays at the executors; this one tells the owner at once that the team does not do it and who does.
 */
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
export const ORDER_ACTS = Object.freeze(["pay", "send", "publish", "delete"]);
const GREETING = "(?:(?:bonjour|bonsoir|salut|hello|hi|hey)(?: \\p{L}+)?[,!. ]+)?";
const ASKS = "(?:(?:merci de |merci d'|veuillez |il faut |il faudrait |peux[- ]tu |pouvez[- ]vous |pourrais[- ]tu |pourriez[- ]vous |tu pourrais |vous pourriez |tu peux |vous pouvez |tu |vous |(?:il faut|il faudrait|je veux|je voudrais|j'aimerais) que (?:tu|vous) |j'aimerais que (?:tu|vous) |please |kindly |can you |could you |would you |you must |you should |you can |i want you to |i need you to |i'd like you to |go ahead and |just )(?:please |bien |s'il te plait |s'il vous plait )?)?";
// The verbs, as an order gives them. Forms French also uses for "he pays" count only where a sentence or a clause opens.
// "Régler le thermostat" adjusts; "supprimer la cloison" is building work: neither is money nor data.
const NOT_A_SETTING = "(?! (?:le |la |les |l'|un |une |ce |cette |son |sa |ses )?(?:thermostats?|chauffages?|temperatures?|reglages?|problemes?|soucis?|questions?|litiges?|differends?|conflits?|machines?|appareils?|moteurs?|vannes?|pressions?|niveaux?|horloges?|heures?|alarmes?|portes?|volumes?|debits?|details?|points?)\\b)";
const NOT_A_THING = "(?! (?:le |la |les |l'|un |une |ce |cette |ces |son |sa |ses )?(?:cloisons?|murs?|muret|carrelages?|cuisines?|salles? de bains?|portes?|fenetres?|cheminees?|arbres?|haies?|toitures?|parquets?|moquettes?|radiateurs?|chaudieres?|ballons?|cumulus|eviers?|baignoires?|douches?|wc|toilettes|plafonds?|faux[- ]plafonds?|enduits?|peintures?|humidite|moisissures?|nuisibles|fuites?|bruits?|odeurs?|poteaux?|poutres?|gaines?|cables?|prises?|interrupteurs?|canalisations?|tuyaux?|conduits?|marches?|escaliers?)\\b)";
const VERBS = {
  pay: `paye[rz]?|payes|paies|paie|regle[rz]?${NOT_A_SETTING}|regles${NOT_A_SETTING}|solde[rz]?(?= (?:la |le |les |l'|sa |son |ses )?(?:factures?|notes?|comptes?|dettes?|fournisseurs?|loyers?))|vire[rz]?|rembourse[rz]?|verse[rz]?|pay|refund|reimburse|settle|wire(?= (?:\\d|the money|the funds|the payment))|transfer(?:e[rz]?)?(?= \\d)|(?:fai(?:s|tes|re)|effectue[rz]?|lance[rz]?|declenche[rz]?) (?:un|le|les|ce|mon|notre) (?:virement|paiement|reglement|remboursement)s?|procede[rz]? (?:au|aux) (?:virements?|paiements?|reglements?|remboursements?)|donne[rz]?(?= \\d)|make (?:a|the) (?:payment|transfer|refund|wire)|issue (?:a|the) (?:refund|payment|transfer)`,
  send: `envoie|envois(?= (?:le|la|les|l'|un|une|ce|cette|ces|mon|ma|mes|notre|nos)\\b)|envoye[rz]|expedie[rz]?|transmets|transmettez|transmettre|re-?send|renvoie|renvoyez|send|e-?mail|mail|text|forward|reply to|repond(?:s|ez|re)?(?: par (?:mail|e-?mail|courriel|sms|courrier|ecrit))? a|ecris a|ecrire a|ecrivez a|write to|fai(?:s|tes|re) suivre`,
  publish: `publie[rz]?|publish|post|poste[rz]?|tweete[rz]?|tweet|diffuse[rz]?|met(?:s|tez|tre) en ligne|met(?:s|tez|tre) (?:l'|la |le |les |une |un |nos |notre )?(?:annonces?|offres?|publications?|posts?|photos?|videos?|articles?)(?= .*\\b(?:sur|en ligne)\\b)|share(?= .*\\bon\\b)|partage[rz]?(?= .*\\bsur\\b)`,
  delete: `(?:supprime[rz]?|efface[rz]?) (?:de|du|from) (?:la base|base|fichier|la liste|liste|systeme|l'application|l'appli|crm|the database|the system)|supprime[rz]?${NOT_A_THING}|efface[rz]?${NOT_A_THING}|delete|erase|wipe|purge[rz]?|clear(?= (?:all|every|the|this|these|those|my|our)\\b)|vide[rz]? (?:la base|les dossiers|la liste|tout)|remove(?= (?:it|him|her|them|this|that|(?:the |this |that |all |every )?(?:\\p{L}+ )?(?:case|record|file|customer|client|task|quote|entry|entries|note|contact)s?)\\b| .{1,60}? from (?:the |our |my )?(?:list|database|system|crm|records|files))`,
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

/** What follows a word used as a noun or in a set phrase, not as a verb given as an order. */
const NOUN_USE = /^\s*(?:d'|(?:de|du|des|of|from|requests?|requested|a visit|attention|tribute)\b)/;
/** Whether the word at `[start,end)` of the owner's text is written as a past participle: "Payé", "Expédiée". */
const participle = (words, start, end) => /(?:é|ée|és|ées)$/u.test(words.slice(start, end).normalize("NFC"));
function hit(words, t, order, m, verbStart) {
  const verbEnd = m.index + m[0].length, same = words.length === t.length, verb = t.slice(verbStart, verbEnd);
  if (same && participle(words, verbStart, verbEnd)) return null;
  const close = t.slice(verbEnd).search(/[.!?;\n]/);
  if (DONE.test(t.slice(verbEnd, close < 0 ? t.length : verbEnd + close + 1))) return null;
  // "Fais un virement de 500 €" is the order whole: only a single word can be a noun here.
  if (!verb.includes(" ") && NOT_AN_ORDER.test(t.slice(verbEnd))) return null;
  // "Send it to the team" stays inside; "to the Dupont team", "à l'équipe de Dupont" does not.
  if (order === "send" && INSIDE.test(t) && same && !/(?:équipe|equipe|collègue|collegue)s? (?:de |d[’']|du |des )\p{Lu}|\p{Lu}[\p{L}\p{N}-]*(?:[’']s)? (?:team|colleague)s?\b/u.test(words)) return null;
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
/**
 * Whether the model's words at `at` give the order `act` as an order is given: a verb of an act (the one
 * the model named or another), imperative or infinitive, where a sentence or a clause opens, after a polite
 * opening, or as a thing to do ("Mail de relance à envoyer"); not a participle, not denied, not to the owner,
 * not said done ("Payer Durand : c'est fait").
 */
function given(words, t, at) {
  const open = sentences(t).find((p) => at >= p.start && at < p.end)?.start ?? 0, before = t.slice(open, at);
  if (DENIED.test(before)) return null;
  const opens = new RegExp(`^\\s*${GREETING}${ASKS}$`, "u").test(before) || new RegExp(`(?:,|:|\\s(?:et|and|puis|then|ensuite))\\s+${ASKS}$`, "u").test(before);
  for (const order of ORDER_ACTS) {
    const form = t.slice(at).match(new RegExp(`^(?:(${LATER[order]})|(${VERBS[order]}))${CLITIC}${END}`, "u"));
    // "Mail de relance à envoyer" is a thing to do; "Dupont asks us to send a quote" is what someone else wants.
    const todo = form?.[1] && /\b(?:a|to)\s+$/.test(before) && !/\b(?:asks?|asked|wants?|wanted|needs?|needed|would like|expects?|tells?|told|demande\w*|veu\w*|souhait\w*|prie\w*|invit\w*|dit|dis|explique\w*|aide\w*|help\w*|pret\w*|ready|about|going)\b/.test(before);
    if (!form || (!opens && !todo)) continue;
    const end = at + form[0].length;
    if (words.length === t.length && participle(words, at, end)) continue;
    // One word followed by what names a thing is that thing: "Mail de Dupont", "Paie de décembre", "Refund request", "Pay a visit".
    if (!/\s/.test(form[0].trim()) && NOUN_USE.test(t.slice(end))) continue;
    // "Mail Dupont reçu": a thing received, named by who sent it.
    if (!/\s/.test(form[0].trim()) && words.length === t.length && /^\s+(?:\p{Lu}[\p{L}'’-]*\s+){0,2}(?:reçue?s?|received|arrivée?s?|arrived|bien reçue?)(?![\p{L}])/u.test(words.slice(end))) continue;
    if (order === "send" && SENT_OUT.test(t.slice(end))) continue;
    if (/^(?:-(?:moi|nous)\b|\s+(?:me|us|moi)\b)/.test(t.slice(end))) continue;
    const close = t.slice(end).search(/[.!?;\n]/);
    if (DONE.test(t.slice(end, close < 0 ? t.length : end + close + 1))) continue;
    return { order, quote: words.slice(at, end).trim() };
  }
  return null;
}
/**
 * The order to refuse, from both signals, as `{ order, quote, both }`, or null. `reading` is the
 * model's checked reading of the same sentence (`sentenceReading.checkReading`), or null. `keeps`
 * says the words read as an instruction to keep ("Reply to every complaint within 2 days"): it
 * prepares, it does not act. `standing(part)` says which sentence of the words is that instruction:
 * every other sentence is checked on its own ("Toujours relancer sous 7 jours. Paie Durand 500 €.").
 * `both` is false when one signal alone fired: the owner may then say the words are a statement.
 */
export function orderIn(text, reading = null, { keeps = false, standing = null } = {}) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = fold(words);
  // Beside an instruction to keep, each clause of it is judged on its own: "Relance tous les devis sous 7 jours et paie Durand".
  const clauses = (p) => { const out = []; let from = p.start;
    for (const m of p.text.matchAll(/,\s+|\s(?:et|and|puis|then|ensuite)\s+/giu)) { out.push({ start: from, end: p.start + m.index, text: words.slice(from, p.start + m.index) }); from = p.start + m.index + m[0].length; }
    out.push({ start: from, end: p.end, text: words.slice(from, p.end) }); return out; };
  const parts = !keeps ? sentences(words) : standing ? sentences(words).flatMap((p) => (standing(p.text.trim()) ? clauses(p).filter((c) => !standing(c.text.trim())) : [p])) : [];
  const mine = parts.map((p) => readOrder(p.text)).find(Boolean) || null;
  const said = reading?.kind === "order" && reading.order ? reading.order : null;
  // The model's words, where they stand in the sentence: the reading has already been held to the words.
  const at = said ? t.indexOf(fold(said.span)) : -1;
  const theirs = at >= 0 && parts.some((p) => at >= p.start && at < p.end) ? given(words, t, at) : null;
  if (!mine && !theirs) return null;
  return { ...(mine || theirs), both: !!(mine && theirs) };
}
