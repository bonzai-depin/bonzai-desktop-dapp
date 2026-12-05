/**
 * Orders no team carries out from a sentence: paying, sending something outside, publishing,
 * deleting. They are recognised by fixed rules before anything else reads the sentence, so that
 * "Pay the supplier 500 €" is never filed as a record or handed to an agent as work. The owner is
 * told that the team does not do it and who does.
 */
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
const ASKS = "(?:(?:merci de|merci d'|veuillez|il faut|il faudrait|peux-tu|pouvez-vous|tu peux|vous pouvez|please|can you|could you|you must|you should|you can|go ahead and|just)\\s+)?";
const ORDERS = [
  ["pay", "paye[rz]?|payes|paie|regle[rz]|regle (?:la|le|les|l')\\s*(?:facture|fournisseur|note|solde|acompte)\\w*|vire[rz]?|rembourse[rz]?|verse[rz]?|pay|wire|refund|reimburse|settle"],
  ["send", "envoie|envoye[rz]|expedie[rz]?|send|e-?mail|mail|text|forward|reply to|repond[sz]? a|repondre a|ecris a|ecrire a|ecrivez a|write to"],
  ["publish", "publie[rz]?|publish|post|poste[rz]?|tweete[rz]?|tweet|diffuse[rz]?"],
  ["delete", "supprime[rz]?|efface[rz]?|delete|erase|remove"],
];
// Work passed between the owner's own teams leaves nothing outside.
const INSIDE = /\b(?:equipe|team|agent|collegue|colleague)\b/;
/** The order a sentence opens with, as `{ order, quote }`, or null. `quote` is the verb as written. */
export function readOrder(text) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim(), t = fold(words);
  for (const [order, verbs] of ORDERS) {
    const m = t.match(new RegExp(`^${ASKS}(${verbs})(?![\\p{L}\\p{N}'-])`, "u"));
    if (!m) continue;
    if (order === "send" && INSIDE.test(t)) return null;
    return { order, quote: words.length === t.length ? words.slice(m[0].length - m[1].length, m[0].length) : m[1] };
  }
  return null;
}
