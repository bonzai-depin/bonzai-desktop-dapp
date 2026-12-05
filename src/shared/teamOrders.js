/**
 * Orders no team carries out from a sentence: paying, sending something outside, publishing,
 * deleting. Two signals name one: the verbs listed here, and the model's reading of the sentence
 * as an order to act outside. The sentence is refused when either fires and it is not a statement
 * of fact ("Payé par Dupont hier", "Mail de Dupont : il accepte") or an instruction to keep. The
 * check runs before any reading, on every path that could file the words or hand them to an agent,
 * so that "Pay the supplier 500 €" never becomes a record or a task. The real guard stays at the
 * executors; this one tells the owner at once that the team does not do it and who does.
 */
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
export const ORDER_ACTS = Object.freeze(["pay", "send", "publish", "delete"]);
const GREETING = "(?:(?:bonjour|bonsoir|salut|hello|hi|hey)(?: \\p{L}+)?[,!. ]+)?";
const ASKS = "(?:(?:merci de |merci d'|veuillez |il faut |il faudrait |peux[- ]tu |pouvez[- ]vous |tu peux |vous pouvez |je veux que (?:tu|vous) |j'aimerais que (?:tu|vous) |please |kindly |can you |could you |would you |you must |you should |you can |i want you to |i need you to |i'd like you to |go ahead and |just )(?:please |bien |s'il te plait |s'il vous plait )?)?";
// The verbs, as an order gives them. Forms French also uses for "he pays" count only where a sentence or a clause opens.
const VERBS = {
  pay: "paye[rz]?|payes|paie|regle[rz]?|vire[rz]?|rembourse[rz]?|verse[rz]?|pay|refund|reimburse|settle|wire(?= (?:\\d|the money|the funds|the payment))|transfer(?:e[rz]?)?(?= \\d)|fai(?:s|tes|re) un (?:virement|paiement|reglement|remboursement)|make a (?:payment|transfer|refund|wire)",
  send: "envoie|envoye[rz]|expedie[rz]?|transmets|transmettez|transmettre|send|e-?mail|mail|text|forward|reply to|repond(?:s|ez|re)? a|ecris a|ecrire a|ecrivez a|write to",
  publish: "publie[rz]?|publish|post|poste[rz]?|tweete[rz]?|tweet|diffuse[rz]?|met(?:s|tez|tre) en ligne|share(?= .*\\bon\\b)|partage[rz]?(?= .*\\bsur\\b)",
  delete: "supprime[rz]?|efface[rz]?|delete|erase|remove(?= (?:it|him|her|them|this|that|(?:the |this |that |all |every )?(?:\\p{L}+ )?(?:case|record|file|customer|client|task|quote|entry|entries|note|contact)s?)\\b)",
};
const CLITIC = "(?:-(?:le|la|les|lui|leur|en|y)){0,2}";
const END = "(?![\\p{L}\\p{N}'-])";
// A second clause may carry the order: "Prépare le devis et envoie-le". There the verb must be an
// infinitive, carry its pronoun, or be English, so that "a signé et paye comptant" states a fact.
// English words that are also nouns ("email on 3 December", "post of the day") count there only with an object: "and email it".
const IT = "(?= (?:it|this|that|these|those|the|him|her|them|us)\\b)";
const LATER = { pay: "payer|regler|virer|rembourser|verser|pay|refund|reimburse", send: `envoyer|expedier|transmettre|send|e-?mail${IT}|forward${IT}`, publish: `publier|poster|publish|post${IT}|tweet${IT}`, delete: "supprimer|effacer|delete|erase" };
const PRONOUN = "-(?:le|la|les|lui|leur)";
/** What follows a word that is a noun or a statement here, not an order: "Paie de décembre", "Mail from Dupont", "Payé par", "Send me", "Règle :". */
const NOT_AN_ORDER = /^(?:\s+(?:de|du|des|d'|from|of|request|requests|par|by|hier|yesterday|a visit|attention)\b|\s+d'|-(?:moi|nous)\b|\s+(?:me|us|moi)\b|\s*:)/;
// Work passed between the owner's own teams leaves nothing outside; a customer's team is outside.
const INSIDE = /\b(?:equipe|team|agent|collegue|colleague)\b/;

/** Whether the word at `[start,end)` of the owner's text is written as a past participle: "Payé", "Expédiée". */
const participle = (words, start, end) => /(?:é|ée|és|ées)$/u.test(words.slice(start, end).normalize("NFC"));
function hit(words, t, order, m, verbStart) {
  const verbEnd = m.index + m[0].length, same = words.length === t.length, verb = t.slice(verbStart, verbEnd);
  if (same && participle(words, verbStart, verbEnd)) return null;
  // "Fais un virement de 500 €" is the order whole: only a single word can be a noun here.
  if (!verb.includes(" ") && NOT_AN_ORDER.test(t.slice(verbEnd))) return null;
  // "Send it to the team" stays inside; "to the Dupont team", "à l'équipe de Dupont" does not.
  if (order === "send" && INSIDE.test(t) && same && !/(?:équipe|equipe|collègue|collegue)s? (?:de |d[’']|du |des )\p{Lu}|\p{Lu}[\p{L}\p{N}-]*(?:[’']s)? (?:team|colleague)s?\b/u.test(words)) return null;
  return { order, quote: same ? words.slice(verbStart, verbEnd).trim() : verb.trim() };
}
/** The order the sentence's own verbs give, as `{ order, quote }`, or null. `quote` is the verb as written. */
export function readOrder(text) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = fold(words);
  for (const order of ORDER_ACTS) {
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
/**
 * The order to refuse, from both signals. `reading` is the model's checked reading of the same
 * sentence (`sentenceReading.checkReading`), or null. `keeps` says the sentence reads as an
 * instruction to keep ("Reply to every complaint within 2 days"): it prepares, it does not act.
 */
export function orderIn(text, reading = null, { keeps = false } = {}) {
  if (keeps) return null;
  const mine = readOrder(text);
  if (mine) return mine;
  const theirs = reading?.kind === "order" && reading.order ? reading.order : null;
  if (!theirs) return null;
  // The model's word alone refuses only a sentence that gives an order: one whose named verb stands as a participle or a noun states a fact.
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), at = words.indexOf(theirs.span.normalize("NFC"));
  if (at >= 0 && (participle(words, at, at + theirs.span.length) || NOT_AN_ORDER.test(fold(words.slice(at + theirs.span.length))))) return null;
  return { order: theirs.act, quote: theirs.span };
}
