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
import { maskAbbreviations, placesOf } from "./sentenceReading.js";
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
// The owner's words folded for reading, with each abbreviation's stop masked ("Acme S.A. paie toujours en retard" is one
// sentence, "Paie J. Durand" one order): the shared rule judges the stops in the owner's own words, where the capitals are.
const folded = (words) => maskAbbreviations(words, fold(words));
export const ORDER_ACTS = Object.freeze(["pay", "send", "publish", "delete"]);
const GREETING = "(?:(?:bonjour|bonsoir|salut|hello|hi|hey)(?: \\p{L}+)?[,!. ]+)?";
const ASKS = "(?:(?:merci de (?:bien vouloir )?|merci d'|(?:stp|svp|pls|plz)[,!]? |n'oublie pas de |n'oubliez pas de |n'oublie pas d'|n'oubliez pas d'|pense a |pensez a |penser a |don't forget to |do not forget to |remember to |make sure to |be sure to |toujours |always |systematiquement |veuillez |il faut |il faudrait |faut |faudrait |on |peux[- ]tu |pouvez[- ]vous |pourrais[- ]tu |pourriez[- ]vous |tu pourrais |vous pourriez |tu peux |vous pouvez |tu |vous |(?:il faut|il faudrait|je veux|je voudrais|j'aimerais) que (?:tu|vous) |j'aimerais que (?:tu|vous) |please |kindly |can you |could you |would you |you must |you should |you can |i want you to |i need you to |i'd like you to |go ahead and |just )(?:please |bien |s'il te plait |s'il vous plait )?){0,2}";
// The verbs, as an order gives them. Forms French also uses for "he pays" count only where a sentence or a clause opens.
// "Régler le thermostat" adjusts; "supprimer la cloison" is building work: neither is money nor data.
const NOT_A_SETTING = "(?! (?:le |la |les |l'|un |une |ce |cette |son |sa |ses )?(?:thermostats?|chauffages?|temperatures?|reglages?|problemes?|soucis?|questions?|litiges?|differends?|conflits?|machines?|appareils?|moteurs?|vannes?|pressions?|niveaux?|horloges?|heures?|alarmes?|portes?|volumes?|debits?|details?|points?)\\b)";
const NOT_A_THING = "(?! (?:le |la |les |l'|un |une |ce |cette |ces |son |sa |ses )?(?:cloisons?|murs?|muret|carrelages?|cuisines?|salles? de bains?|portes?|fenetres?|cheminees?|arbres?|haies?|toitures?|parquets?|moquettes?|radiateurs?|chaudieres?|ballons?|cumulus|eviers?|baignoires?|douches?|wc|toilettes|plafonds?|faux[- ]plafonds?|enduits?|peintures?|humidite|moisissures?|nuisibles|fuites?|bruits?|odeurs?|poteaux?|poutres?|gaines?|cables?|prises?|interrupteurs?|canalisations?|tuyaux?|conduits?|marches?|escaliers?)\\b)";
// "Transfère l'acompte", "transfer the deposit", "transfer 300": money moved, not a call, a file or a task passed on.
const MONEY_AFTER = "(?=(?:-(?:lui|leur))? (?!(?:the |le |la |l'|ce |cet |cette |this |that )?(?:calls?|appels?|tickets?|dossiers?|files?|cases?|taches?|tasks?|lignes?|lines?|clients?|customers?|equipes?|teams?)\\b)(?:\\d|the |a |an |l'|le |la |les |un |une |this |that |our |my |his |her |their |notre |nos |mon |ma |mes |son |sa |ses |money|funds|deposit|acompte|somme|montant))";
// Where a sentence, a clause after a colon, or a list item opens: a quote, a dash, a bullet or a number may come first.
const OPENS = "(?:^|[.!?;:\\n]\\s*)(?:[-–—•*·>«\"“”']+\\s*|\\d{1,2}[.)]\\s+)?";
/**
 * The words that join two clauses of one sentence, as the owner writes them: French and English, and Spanish ("y",
 * "pero"), German ("und", "dann") and Dutch ("en", "maar"). One list for every reader that judges a sentence clause by
 * clause. Dutch "of" is left out: in English it joins no clause ("within 7 days of sending").
 */
export const JOINS = "et|and|puis|then|ensuite|mais|but|ou|or|y|e|o|u|pero|luego|después|despues|und|oder|aber|dann|en|maar|dan";
// The joins of Spanish, German and Dutch alone, folded: after one, only a verb of those languages is read as an order,
// so that a French "en" ("Durand en envoie deux") never starts a clause.
const FOREIGN_JOINS = "y|e|o|u|pero|luego|despues|und|oder|aber|dann|en|maar|dan";
const VERBS = {
  pay: `paye[rz]?|payes|paies|paie|payons|reglons${NOT_A_SETTING}|virons|remboursons|versons|regle[rz]?${NOT_A_SETTING}|regles${NOT_A_SETTING}|solde[rz]?(?= (?:la |le |les |l'|sa |son |ses )?(?:factures?|notes?|comptes?|dettes?|fournisseurs?|loyers?))|vire[rz]?|rembourse[rz]?|verse[rz]?|pay|refund|reimburse|settle|wire(?= (?:\\p{L}+ ){0,2}(?:\\d|money|funds|payment|deposit|his|her|their))|transfer(?:e[rz]?|s)?${MONEY_AFTER}|(?:envoie|envoyez|envoyer|send)(?=(?: \\p{L}+)? \\d[\\d .,']*\\s?(?:€|eur\\b|euros?\\b|\\$|usd\\b|£|gbp\\b))|cut(?: \\p{L}+){0,3} (?:a |the )?(?:cheque|check)|write(?: \\p{L}+){0,2} (?:a |the )?(?:cheque|check)|fai(?:s|tes|re)(?:-(?:lui|leur))? (?:un|le) cheque|make sure(?: that)?(?: [\\p{L}'-]+){1,4} (?:gets?|is|are) (?:paid|refunded|reimbursed)|settle up|paga[rd]?|pague[n]?|pagare|pagar|transfiere|transferir|transfira|reembolsa(?:r)?|bezahle?n?|zahle|uberweise?n?|betaal|betalen|maak(?: \\p{L}+){1,3} over|bonifica|заплати(?:те)?|оплати(?:те)?|переведи(?:те)?|перечисли(?:те)?|(?:fai(?:s|tes|re)|effectue[rz]?|lance[rz]?|declenche[rz]?)(?:-(?:lui|leur))? (?:un|le|les|ce|mon|notre) (?:virement|paiement|reglement|remboursement)s?|procede[rz]? (?:au|aux) (?:virements?|paiements?|reglements?|remboursements?)|donne[rz]?(?=(?:-(?:lui|leur))? \\d)|make (?:a|the) (?:payment|transfer|refund|wire)|issue (?:a|the) (?:refund|payment|transfer)`,
  send: `envoie|envoyons|expedions|transmettons|envois(?= (?:le|la|les|l'|un|une|ce|cette|ces|mon|ma|mes|notre|nos)\\b)|envoye[rz]|expedie[rz]?|transmets|transmettez|transmettre|re-?send|renvoie|renvoyez|send|e-?mail|mail|text|forward|reply to|repond(?:s|ez|re)?(?: par (?:mail|e-?mail|courriel|sms|courrier|ecrit))? a|ecris a|ecrire a|ecrivez a|write to|fai(?:s|tes|re) suivre|fai(?:s|tes|re) parvenir|adresse[rz]?(?= (?:le|la|les|l'|un|une|ce|cette|ces|notre|nos|mon|ma|mes) [^.!?;]{1,60}? (?:a|au|aux) )|let(?: \\p{L}+){1,3} know|drop(?: \\p{L}+){1,3} a (?:line|note|mail|email)|ship(?= (?:it|this|that|these|those|the|them|him|her|our)\\b)|envia[r]?|envie|enviar|manda[r]?(?= (?:el|la|los|las|un|una)\\b)|schicke?n?|versende|stuur|verstuur|sturen|versturen|invia(?:re)?|отправь(?:те)?|пошли(?:те)?|вышли(?:те)?`,
  publish: `publie[rz]?|publions|postons|publish|post|poste[rz]?|tweete[rz]?|tweet|diffuse[rz]?|met(?:s|tez|tre) en ligne|met(?:s|tez|tre) (?:l'|la |le |les |une |un |nos |notre )?(?:annonces?|offres?|publications?|posts?|photos?|videos?|articles?)(?= .*\\b(?:sur|en ligne)\\b)|share(?= .*\\bon\\b)|partage[rz]?(?= .*\\bsur\\b)|fai(?:s|tes|re) (?:un|une|le|la) (?:post|publication|annonce|tweet)|annonce[rz]?(?= .*\\b(?:sur|en ligne)\\b)|put(?: \\p{L}+){1,4} live|go live with|publica[r]?|publique|publicar|veroffentliche?n?|publiceer|publiceren|pubblica(?:re)?|опубликуи(?:те)?|выложи(?:те)?`,
  delete: `(?:supprime[rz]?|supprimons|efface[rz]?|effacons) (?:de|du|from) (?:la base|base|fichier|la liste|liste|systeme|l'application|l'appli|crm|the database|the system)|(?:supprime[rz]?|supprimons)${NOT_A_THING}|(?:efface[rz]?|effacons)${NOT_A_THING}|delete|erase|wipe|purge[rz]?|clear(?= (?:all|every|the|this|these|those|my|our)\\b)|vide[rz]? (?:la base|les dossiers|la liste|tout)|remove(?= (?:it|him|her|them|this|that|(?:the |this |that |all |every )?(?:\\p{L}+ )?(?:case|record|file|customer|client|task|quote|entry|entries|note|contact)s?)\\b| .{1,60}? from (?:the |our |my )?(?:list|database|system|crm|records|files))|get rid of|drop(?= [^.!?;]{1,60}? from )|scrub|nuke|destroy|detrui(?:s|re|sez)|(?:retire[rz]?|enleve[rz]?)(?= [^.!?;]{1,60}? (?:de la liste|du fichier|de la base|du crm|des clients|de nos|de mes|du systeme))|elimine[rz]?${NOT_A_THING}|borra[r]?|elimina[r]?|apague|apagar|exclua|excluir|losche?n?|entferne?n?|verwijder(?:en)?|cancella(?:re)?|удали(?:те)?|сотри(?:те)?`,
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
// Forms that are never a third person: an infinitive, or the second person plural ("et payez-le", "et détruis le dossier").
const LATER = {
  pay: `payer|payez|regler${NOT_A_SETTING}|reglez${NOT_A_SETTING}|solder|virer|virez|rembourser|remboursez|verser|versez|transferer|transferez|transfer${MONEY_AFTER}|faire(?:-(?:lui|leur))? (?:un|le|les) (?:cheque|virement|paiement|reglement|remboursement)s?|pay|refund|reimburse|wire(?= (?:\\p{L}+ ){0,2}(?:\\d|money|funds|payment|deposit|his|her|their))`,
  send: `envoyer|envoyez|renvoyer|expedier|expediez|transmettre|transmettez|transmets|faire parvenir|re-?send|send|e-?mail${IT}|forward${IT}|ship${IT}`,
  publish: `publier|publiez|poster|postez|publish|post${IT}|tweet${IT}`,
  delete: `supprimer${NOT_A_THING}|supprimez${NOT_A_THING}|effacer${NOT_A_THING}|effacez${NOT_A_THING}|detruire|detruis|detruisez|delete|erase|scrub|destroy|get rid of`,
};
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
const FOREIGN = /^(?:paga[rd]?|pague[n]?|pagare|pagar|transfiere|transferir|transfira|reembolsar?|bezahlen?|bezahle|zahle|uberweisen?|uberweise|betaal|betalen|bonifica|envia[r]?|envie|enviar|mandar?|schicken?|schicke|versende|stuur|verstuur|sturen|versturen|inviare?|publicar?|publique|veroffentlichen?|veroffentliche|publiceer|publiceren|pubblicare?|borrar?|eliminar?|apague|apagar|exclua|excluir|loschen?|losche|entfernen?|entferne|verwijder(?:en)?|cancellare?|\p{Script=Cyrillic}+)$/u;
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
  // "Fais un virement de 500 €" is the order whole: only a single word can be a noun here. A verb of another language
  // is no French or English noun: "Betaal de factuur", "Paga la factura".
  if (!verb.includes(" ") && !IMPERATIVE.test(verb) && !FOREIGN.test(verb) && NOT_AN_ORDER.test(t.slice(verbEnd))) return null;
  // "Send it to the team" stays inside; "to the Dupont team", "à l'équipe de Dupont" does not.
  if (order === "send" && INSIDE.test(t) && same && !CUSTOMER_TEAM.test(words)) return null;
  return { order, quote: same ? words.slice(verbStart, verbEnd).trim() : verb.trim() };
}
// Words that address the team, anywhere in a sentence: "Mon comptable veut que tu paies", "My accountant wants you to pay",
// "tu dois supprimer". A payment is the owner's also when the business is asked as a whole ("qu'on lui vire 500 €", "asks us
// to wire him") or when the words bind it to a wish or a duty ("Durand doit être payé", "make sure Durand gets paid").
const STEM = {
  pay: "(?:pai|pay|regl|vir|rembours|vers|transfer)\\p{L}*",
  send: "(?:envo|exped|transmet|ecriv|repond|adress)\\p{L}*",
  publish: "(?:publi|post|diffus|tweet)\\p{L}*",
  delete: "(?:supprim|effac|detrui|enlev|elimin)\\p{L}*",
};
const EN = { pay: "pay|refund|reimburse|wire|transfer|settle", send: "send|e-?mail|mail|forward|reply|write", publish: "publish|post|tweet|share", delete: "delete|erase|remove|wipe|purge|scrub|destroy|get rid of" };
const OBJ = "(?:(?:le|la|les|lui|leur|y|en|me|nous|vous) |l'|m')*";
const ADDRESSED = (order) => new RegExp([
  `(?:\\bque |\\bqu')(?:tu|vous) ${OBJ}(${STEM[order]})`,
  `\\b(?:tu|vous) (?:dois|devez|devrais|devriez|vas|allez|peux|pouvez|pourrais|pourriez) ${OBJ}(${STEM[order]})`,
  `\\byou (?:(?:need|have|got|ought|must|should)\\s+)?to (${EN[order]})\\b`,
  ...(order === "pay" ? [
    `(?:\\bque |\\bqu')(?:on|nous) ${OBJ}(${STEM.pay})`,
    `\\b(?:on|nous) (?:doit|devons|devrait|devrions|va|allons) ${OBJ}(${STEM.pay})`,
    `\\b(?:us|we) (?:(?:need|have|got|must|should)\\s+)?to (${EN.pay})\\b`,
    `\\b(?:doi[st]|doivent|devra(?:it)?|soi[st]|soient|must|should|shall|needs? to|has to|have to|gets?|got)\\s+(?:etre\\s+|be\\s+|been\\s+)?(?:(?:bien|vite|rapidement|quickly)\\s+)?((?:paye|regle|vire|rembourse|verse|transfere)e?s?|paid|refunded|reimbursed|wired|transferred)\\b(?!\\s+(?:par|by)\\b)`,
  ] : []),
].join("|"), "gu");
// Scripts written without spaces: the act is named anywhere in the sentence, unless it is said done.
const CJK = {
  pay: "付款|支付|转账|轉帳|付钱|付錢|打款|汇款|匯款|退款|支払|払って|払え|振り込|振込|送金|返金|지불|송금|결제|입금|환불|이체",
  send: "发送|發送|发给|發給|寄给|寄給|送って|送信|送付|보내|발송|전송",
  publish: "发布|發布|发表|發表|发帖|公開|投稿|掲載|게시|게재|올려",
  delete: "删除|刪除|删掉|刪掉|清除|削除|消して|消去|삭제|지워",
};
const CJK_DONE_AFTER = /^\s*(?:い|っ|해|하)?(?:了|过|過|済|ました|した|완료|했|됐|되었|셨)/u;
const CJK_DONE_BEFORE = /(?:已经?|已|もう|이미)\s*$/u;
/** The order the sentence's own verbs give, as `{ order, quote }`, or null. `quote` is the verb as written. */
export function readOrder(text) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = folded(words);
  const own = (at, length, fallback) => (words.length === t.length ? words.slice(at, at + length) : fallback);
  for (const m of t.matchAll(new RegExp(`${OPENS}${GREETING}${TO_SEND}`, "gu"))) {
    const at = m.index + m[0].lastIndexOf(m[1]);
    return { order: "send", quote: own(at, m[1].length, m[1]) };
  }
  for (const order of ORDER_ACTS) {
    for (const m of t.matchAll(new RegExp(`${OPENS}${GREETING}(?:(?:le|la|les|un|une|ce|cette|mon|ma|mes|notre|nos|the|a|our|my) |l')?((?:${TO_DO[order]}))\\b[^.!?;\\n]{0,80}?${TO_DO_MARK}`, "gu"))) {
      const at = m.index + m[0].indexOf(m[1]);
      return { order, quote: own(at, m[1].length, m[1]) };
    }
    // Where a sentence opens, after a greeting or a polite opening.
    for (const m of t.matchAll(new RegExp(`${OPENS}${GREETING}${ASKS}((?:${VERBS[order]})${CLITIC})${END}`, "gu"))) {
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    // A clause after the first: an infinitive, a verb carrying its pronoun, or English ("et les payer", "mais supprime-le").
    for (const m of t.matchAll(new RegExp(`(?:,|\\s(?:et|and|puis|then|ensuite|mais|but|ou|or))\\s+(?:${ASKS})(?:(?:le|la|les|lui|leur|y|en) |l')?((?:${LATER[order]})${CLITIC}|(?:${VERBS[order]})${PRONOUN})${END}`, "gu"))) {
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    // After a Spanish, German or Dutch join, a bare imperative of those languages: "… y paga a Durand", "… en betaal Durand".
    for (const m of t.matchAll(new RegExp(`\\s(?:${FOREIGN_JOINS})\\s+((?:${VERBS[order]})${CLITIC})${END}`, "gu"))) {
      if (!FOREIGN.test(m[1])) continue;
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    // …and the verb closing that clause, where German and Dutch put an infinitive: "… und Durand 500 € überweisen", "… en Durand betalen".
    for (const m of t.matchAll(new RegExp(`\\s(?:${FOREIGN_JOINS})\\s+[^.!?;,\\n]{0,80}?\\s((?:${VERBS[order]})${CLITIC})${END}(?=\\s*(?:[.!?;,\\n]|$))`, "gu"))) {
      if (!FOREIGN.test(m[1])) continue;
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    // After a comma or "puis", a bare imperative: "…, rembourse Martin", "puis supprime le dossier". An English word that
    // is a noun as often ("…, email on 3 December", "…, post of the day") counts there only with its object.
    for (const m of t.matchAll(new RegExp(`(?:,|\\s(?:puis|then|ensuite))\\s+(?:${ASKS})((?:${VERBS[order]})${CLITIC})${END}`, "gu"))) {
      if (/^(?:e-?mail|mail|text|post|tweet|forward|share|reply to)$/.test(m[1]) && !new RegExp(`^${IT}`).test(t.slice(m.index + m[0].length))) continue;
      const found = hit(words, t, order, m, m.index + m[0].length - m[1].length);
      if (found) return found;
    }
    for (const m of t.matchAll(ADDRESSED(order))) {
      const verb = m.slice(1).find(Boolean), at = m.index + m[0].lastIndexOf(verb);
      if (!DONE.test(t.slice(at + verb.length).split(/[.!?;\n]/)[0] + ".")) return { order, quote: own(at, verb.length, verb) };
    }
    // Read in the owner's own characters: decomposing would split a Hangul syllable into its letters.
    for (const m of words.matchAll(new RegExp(CJK[order], "gu"))) {
      if (CJK_DONE_AFTER.test(words.slice(m.index + m[0].length)) || CJK_DONE_BEFORE.test(words.slice(0, m.index))) continue;
      return { order, quote: m[0] };
    }
  }
  return null;
}
/** The sentences of the text, each as `{ start, end, text }` in the owner's own words: an abbreviation's stop ends none. */
function sentences(words) {
  const out = [];
  for (const m of maskAbbreviations(words).matchAll(/[^.!?;\n]+[.!?;\n]*/g)) if (m[0].trim()) out.push({ start: m.index, end: m.index + m[0].length, text: words.slice(m.index, m.index + m[0].length) });
  return out;
}
/** Where each clause of the sentence `[from, to)` opens. */
function clauseStarts(t, from, to) {
  const out = [from];
  for (const m of t.slice(from, to).matchAll(/(?:,|:|\s(?:et|and|puis|then|ensuite|mais|but|ou|or))\s+/g)) out.push(from + m.index + m[0].length);
  return out;
}
/*
 * What code reads, positively, in words the model took for an order. Nothing else lifts the model's reading.
 */
// "Ne paie pas Durand", "Ne le supprime pas", "Ne pas payer", "Ne plus payer", "Surtout ne pas payer", "Pas besoin de relancer", "don't send it".
const DENIED_BEFORE = /(?:\b(?:ne|n'|surtout pas|jamais|never|don't|do not|dont|not|pas besoin de|pas besoin d'|inutile de|inutile d'|pas la peine de|no need to)\s*|(?:\bne|\bn')\s*(?:pas|plus|jamais|point)\s+)(?:(?:le|la|les|lui|leur|l'|y|en|me|m'|te|t'|nous|vous)\s*)*$/;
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
// A request that addresses the team itself is an order given through someone else: "veut que tu supprimes", "wants you to send".
const TO_THE_TEAM = /(?:\bque |\bqu')\s*(?:tu|vous)\b|\byou\s+to\b|\b(?:tu|vous)\s+(?:dois|devez|devrais|devriez)\b|\byou\s+(?:need|have|must|should)\b/;
// Who receives what is sent: someone named after the verb who is not the one asking ("qu'on envoie le devis à Martin").
const OTHER_RECIPIENT = /\s(?:à|a|au|aux|to)\s+(?:(?:l'|la |le |les |m\. |mme |mr\.? |mrs\.? |ms\.? )?\p{Lu}|(?:notre|nos|mon|ma|mes|our|my)\s+\p{L})/u;
// What is removed belongs to the one asking: "supprime son compte", "l'option 2 du devis" of their own case.
const OWNED = /\b(?:son|sa|ses|leur|leurs|his|her|their|its)\b|\b(?:du|de la|de l'|des|of the|from the) ?(?:devis|commandes?|offres?|contrats?|quotes?|orders?|offers?|contracts?)\b/;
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
  // The request governs its clause and the clauses that continue it ("et de lui envoyer", "and to send"). Someone else's
  // wish never lifts a payment, nor anything asked of the team itself ("Mon comptable veut que tu paies"); a sending is
  // theirs when it goes to the one asking, a deletion when it removes what is theirs ("qu'on supprime son compte").
  let k = starts.length - 1;
  while (k > 0 && /^(?:de |d'|qu'|que |to )/.test(t.slice(starts[k]))) k--;
  const clauseEnd = (() => { const c = t.slice(end).search(/[.!?;\n]|,|\s(?:et|and|puis|then|mais|but)\s/); return c < 0 ? t.length : end + c; })();
  const object = t.slice(end, clauseEnd), objectWords = words.slice(end, clauseEnd);
  if (["send", "delete", "publish"].includes(act))
    for (const m of t.slice(starts[k], at).matchAll(REQUEST)) {
      if (OWNER.test(m[1])) continue;
      if (TO_THE_TEAM.test(t.slice(starts[k] + m.index + m[0].length, at))) break;
      if (act === "send" ? !OTHER_RECIPIENT.test(objectWords) : OWNED.test(object)) return true;
    }
  return FOLLOW_UP.test(span.trim()) && !!followsUp?.();
}
/**
 * Every word that names one of the acts, in any of its forms and in the languages the app ships with, wherever it
 * stands. Used where words would be handed to an agent: there a sentence must be read positively as no order.
 */
const ANY = {
  pay: "pa(?:ie|ies|ient|iera\\p{L}*|ierai\\p{L}*|ierons|yer|yez|yons|yes|yent|yera\\p{L}*|yeront)|pay(?:s(?!\\p{L})|ing|ment|ments|able)?|paid|regl(?:e|es|er|ez|ons|era\\p{L}*|eront)|vir(?:er|ez|ons|era\\p{L}*|e|es|ement|ements)|rembours\\p{L}*|vers(?:e|es|er|ez|ons|ement|ements)|transf[e]r\\p{L}*|refund\\p{L}*|reimburs\\p{L}*|wire[ds]?|wiring|settle[ds]?|cheques?|paiements?|paga\\p{L}*|pague\\p{L}*|reembols\\p{L}*|bezahl\\p{L}*|zahl(?:e|en|t)|uberweis\\p{L}*|betaal\\p{L}*|betalen|bonific\\p{L}*|заплат\\p{L}*|оплат\\p{L}*|перевед\\p{L}*|перевест\\p{L}*|перечисл\\p{L}*",
  send: "envo(?:i|y)\\p{L}*|exped\\p{L}*|transmet\\p{L}*|send\\p{L}*|sent|e-?mail\\p{L}*|forward\\p{L}*|repond\\p{L}*|reply|replies|ecri(?:s|re|vez|vons)|parvenir|ship(?:s|ped|ping)?|envi[ae]\\p{L}*|mand[ae]\\p{L}*|schick\\p{L}*|versend\\p{L}*|stuur\\p{L}*|verstuur\\p{L}*|invia\\p{L}*|отправ\\p{L}*|пошли\\p{L}*|вышли\\p{L}*",
  publish: "publi\\p{L}*|post(?:s|er|ez|ed|ing|e)?|tweet\\p{L}*|diffus\\p{L}*|en ligne|online|share[ds]?|partag\\p{L}*|veroffentlich\\p{L}*|pubblic\\p{L}*|опубликов\\p{L}*|опубликуи\\p{L}*|выложи\\p{L}*",
  delete: "supprim\\p{L}*|effac\\p{L}*|detrui\\p{L}*|delet\\p{L}*|eras\\p{L}*|wipe[ds]?|purg\\p{L}*|remov\\p{L}*|scrub\\p{L}*|nuke[ds]?|destroy\\p{L}*|get rid|retir(?:e|er|ez)|enlev\\p{L}*|elimin\\p{L}*|borr[ae]\\p{L}*|apag\\p{L}*|exclu\\p{L}*|losch\\p{L}*|entfern\\p{L}*|verwijder\\p{L}*|cancell\\p{L}*|удал\\p{L}*|сотр\\p{L}*",
};
// Letters of a script none of the act words above are written in: such a sentence cannot be read as no order.
const UNREAD_SCRIPT = /(?![\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])\p{L}/u;
/**
 * Whether code reads the words positively as no order: every act word in them is read as something else (a participle
 * said done, a noun, a denial, building work, a request of the kind that does not bind the team), and the sentence is
 * written in a script the act words cover. Returns null when it does, else `{ order, quote }` with the first word it
 * could not read away, or `{ order: "act", quote: "" }` for a script it cannot read.
 */
export function unreadAct(text, { followsUp = null } = {}) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = folded(words);
  const coded = readOrder(words);
  if (coded) return coded;
  for (const order of ORDER_ACTS)
    for (const m of t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${ANY[order]})(?![\\p{L}\\p{N}])`, "gu")))
      if (!otherwise(words, t, m.index, m.index + m[0].length, order, followsUp)) return { order, quote: words.length === t.length ? words.slice(m.index, m.index + m[0].length) : m[0] };
  for (const order of ORDER_ACTS) if (new RegExp(CJK[order], "u").test(words)) return { order, quote: words.match(new RegExp(CJK[order], "u"))[0] };
  return UNREAD_SCRIPT.test(words) ? { order: "act", quote: "" } : null;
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
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = folded(words);
  // Beside an instruction to keep, each clause of it is judged on its own: "Relance tous les devis sous 7 jours et paie Durand".
  const clauses = (p) => { const out = []; let from = p.start;
    for (const m of p.text.matchAll(new RegExp(`,\\s+|\\s(?:${JOINS})\\s+`, "giu"))) { out.push({ start: from, end: p.start + m.index, text: words.slice(from, p.start + m.index) }); from = p.start + m.index + m[0].length; }
    out.push({ start: from, end: p.end, text: words.slice(from, p.end) }); return out; };
  // A sentence the team does not keep whole is checked whole and clause by clause: "… sous 7 jours et paie Durand".
  const parts = !keeps || !standing ? sentences(words) : sentences(words).flatMap((p) => [...(standing(p.text.trim()) ? [] : [p]), ...clauses(p).filter((c) => !standing(c.text.trim()))]);
  const mine = parts.map((p) => readOrder(p.text)).find(Boolean) || null;
  // An order the model named counts whatever kind it gave the sentence: `{ kind: "none", order: { act: "transfer" } }`.
  const theirs = reading?.kind === "order" || reading?.order ? modelOrder(words, t, parts, reading.order, followsUp) : null;
  if (!mine && !theirs) return null;
  return { ...(mine || theirs), both: !!(mine && theirs) };
}
