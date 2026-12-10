/**
 * What a model call is given, chosen by code (TEAM_OUTCOMES standard 3, "Only what changes the answer").
 *
 * Every source of context (the company register, recalled notes, maintenance records, team threads, the
 * owner's instructions) is offered as a list of items. Code first selects: the entities the task names,
 * their records, and the rules that apply to what it asks. A relevance pass then drops what would not
 * change the answer: a fact the task does not ask about, a closed thread nobody names, a note that shares
 * nothing with the task, and anything already said. What remains is sent, and the call keeps the list of
 * it, so the owner can open, from any answer or draft, what the model was given.
 *
 * No model runs here: the same task over the same records always sends the same items.
 */
import { fold } from "./registerGuard.js";

// Words that say nothing about what a task is about, in the languages the owners write in.
const STOP = new Set(("avec dans pour sans sous chez entre vers depuis avant apres pendant comme mais donc alors aussi tout tous toute toutes "
  + "cette celle ceux leur leurs notre nos votre vos elle elles nous vous ils sont etre avoir fait faire faut doit peut plus moins tres bien "
  + "with from into onto that this these those their there they them have has been were will would should could about after before "
  + "while what when where which your yours ours also just only then than each every some more most very please "
  + "para como pero porque cuando donde este esta estos estas usted ustedes sobre entre desde hasta tambien").split(" "));
// Words a name is also known without: a title before a person, a legal form around a company. A trade noun
// ("Hôtel", "Garage", "Cabinet") stays: "Hôtel du Parc" is never named by "parc" alone.
const DROPPED = new Set("mme madame monsieur mr mrs ms dr sarl sas sasu eurl sci sa ets etablissements societe ste groupe group inc ltd gmbh".split(" "));

/** Folded words of a text: lower case, no accents, punctuation as space; a reference such as OT-2026-00012 stays whole. */
export function words(text) {
  return fold(text).replace(/[^\p{L}\p{N}-]+/gu, " ").split(" ").map((w) => w.replace(/^-+|-+$/g, "")).filter(Boolean);
}
/** The words that carry meaning: four letters or more, or a number, never a common word. */
export function termsOf(text) {
  return new Set(words(text).filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)));
}
/**
 * How a name is found in a task: whole, and without a title or a legal form ("Mme Hoarau" is named by
 * "Hoarau", "SARL Dupont" by "Dupont"). The name in brackets is whom the record belongs to: a site
 * "Bâtiment B (Hôtel du Parc)" is named by its customer, never by "Bâtiment B" alone, which many customers have.
 */
export function needles(name) {
  const out = new Set();
  const owner = String(name ?? "").match(/\(([^()]+)\)\s*$/)?.[1];
  for (const part of [name, owner].filter(Boolean)) {
    const all = words(part);
    if (all.join("").length >= 3) out.add(all.join(" "));
    const own = all.filter((w) => !DROPPED.has(w));
    if (own.join("").length >= 4 && own.length) out.add(own.join(" "));
  }
  return [...out];
}
const spoken = (said, name) => needles(name).some((n) => said.includes(` ${n} `));
/** A word of the task says a given word, by its stem: "commander" says "commande", "visiter" says "visite". */
const says = (terms, word) => [...terms].some((t) => t === word || (word.length >= 5 && t.startsWith(word)));

// The fact a task asks about, by the words that ask for it. A task that names none of them needs every
// fact of the entities it names.
export const FACT_WORDS = Object.freeze({
  address: "adresse adresses address dirección direccion rue visite visiter visit intervention intervenir passer livraison livrer deliver delivery site",
  commune: "adresse address commune town ville visite visit intervention livraison delivery",
  email: "mail email e-mail courriel ecrire write correo escribir",
  phone: "telephone phone appeler appelle call rappeler sms joindre llamar",
  whatsapp: "whatsapp message sms",
  emergency_phone: "astreinte urgence emergency panne breakdown",
  contact: "contact interlocuteur joindre appeler call ecrire write mail email",
  contact_for: "contact interlocuteur",
  holder: "contrat contract marche titulaire holder",
  market_number: "marche market contrat contract facture invoice facturation billing chorus",
  starts: "contrat contract debut start echeance renouvellement renewal",
  ends: "contrat contract fin end echeance expire renouvellement renewal reconduction",
  renewal: "contrat contract renouvellement renewal reconduction echeance",
  reference: "contrat contract reference",
  cadence: "facture factures invoice invoices facturation billing",
  channel: "facture factures invoice invoices facturation billing chorus portail portal",
  legal_commitment: "facture invoice facturation billing chorus engagement",
  service_code: "facture invoice facturation billing chorus service",
  approves: "achat achats acheter purchase buy commande commander order payer pay paiement payment devis quote approuver approve valider",
  deputy_for: "achat achats purchase commande order approuver approve absent remplacer",
});
const factAsked = Object.fromEntries(Object.entries(FACT_WORDS).map(([fact, list]) => [fact, new Set(list.split(" ").flatMap(words))]));

/**
 * Chooses what a call sends.
 *
 * @param {object} input
 * @param {string} input.text  what the task says: its title, its description, the owner's words
 * @param {Array} input.blocks one per source: { kind, header, footer, items, match, whenNothingNamed, max, cap }
 *   - items: { id, label, text, terms?, subjects?: [name], triggers?: [word], fact?, status?, closed?, always?,
 *     at?, open?, exception? } (at: the record's date; open: where the owner opens it; exception: what another
 *     record says against it)
 *   - match "subjects" (the default) keeps an item whose subject the task names; match "terms" also keeps
 *     an item that speaks of an entity the task names, or shares two meaningful words with it (notes and
 *     threads, which name no subject of their own); `terms` is the item's own words, `text` by default
 *   - cap: the most characters the block may take of the call, its header, footer and numbers included
 *   - whenNothingNamed "keep" keeps the latest items of a source when the task names nothing at all
 *     (a task "plan next week" needs the recent interventions); "drop" (the default) keeps none
 * @param {number} [input.budget] characters the call's text may take, at most: items, their numbers, and the header
 *   and footer of each block that sends one
 * @returns {{ text: string, sent: Array, dropped: { count: number, kinds: object }, chars: number, offered: number }}
 */
export function selectContext({ text = "", blocks = [], budget = 16000 } = {}) {
  const said = ` ${words(text).join(" ")} `, terms = termsOf(text);
  const named = (item) => (item.subjects || []).some((s) => spoken(said, s));
  // The entities the task names, as code knows them from every source: a note is kept when it speaks of one.
  const entities = blocks.flatMap((b) => b.items || []).filter(named).flatMap((i) => i.subjects || []);
  const told = new Set(words(text));
  const factsAsked = new Set(Object.entries(factAsked).filter(([, list]) => [...list].some((w) => says(told, w))).map(([f]) => f));
  const offered = blocks.reduce((n, b) => n + (b.items || []).reduce((m, i) => m + String(i.text || "").length, 0), 0);
  const kept = [], dropped = { count: 0, kinds: {} };
  const drop = (kind) => { dropped.count++; dropped.kinds[kind] = (dropped.kinds[kind] || 0) + 1; };
  const seen = new Set();
  for (const block of blocks) {
    const items = block.items || [];
    const anyNamed = items.some(named);
    // A subject's facts are narrowed to those the task asks about only when it holds one of them: to order
    // from a supplier, its email still counts though the task speaks of an order.
    const asked = new Set(items.filter((i) => i.fact && factsAsked.has(i.fact) && named(i)).map((i) => fold((i.subjects || [])[0])));
    const picked = [];
    for (const item of items) {
      let why = item.always ? "always" : named(item) ? "named" : (item.triggers || []).some((t) => words(t).some((w) => says(terms, w))) ? "applies" : null;
      if (!why && block.match === "terms") {
        // An item's own words (a note's text, a thread's subject), never the app's wording around them.
        const own = termsOf(item.terms ?? item.text);
        const shared = [...own].filter((w) => terms.has(w)).length;
        if (entities.some((e) => spoken(` ${words(item.terms ?? item.text).join(" ")} `, e))) why = "named";
        else if (shared >= 2) why = "shares";
      }
      // The latest records of a source go only to a task that names nothing at all ("plan next week"): a task
      // about one customer is not answered by the others' work.
      if (!why && !anyNamed && !entities.length && block.whenNothingNamed === "keep" && !item.closed) why = "recent";
      // The relevance pass: what would not change the answer is left out.
      if (why === "named" && item.fact && !factsAsked.has(item.fact) && asked.has(fold((item.subjects || [])[0]))) why = null; // a fact the task does not ask about
      if (why && why !== "named" && item.closed) why = null; // a closed thread nobody names
      const key = fold(item.text);
      if (why && seen.has(key)) why = null; // already said
      if (!why) { drop(block.kind); continue; }
      seen.add(key);
      picked.push({ item, why });
    }
    const max = block.max || 60;
    for (const p of picked.slice(max)) drop(block.kind);
    kept.push(...picked.slice(0, max).map((p) => ({ block, ...p })));
  }
  // Within the budget, what the task names goes first, then the rules that apply, then the rest. Everything the call
  // sends counts: an item, its number and line break, and a block's header, footer and the blank line before it.
  const order = { named: 0, always: 1, applies: 2, shares: 3, recent: 4 };
  const number = String(kept.length).length + 4;
  const opening = (block) => [block.header, block.footer].filter(Boolean).reduce((n, line) => n + line.length + 1, 2);
  let room = budget;
  const fits = new Set(), used = new Map();
  for (const k of [...kept].sort((a, b) => order[a.why] - order[b.why])) {
    const mine = used.get(k.block);
    const size = String(k.item.text).length + number + (mine === undefined ? opening(k.block) : 0);
    if (size <= room && (mine || 0) + size <= (k.block.cap ?? Infinity)) { fits.add(k); room -= size; used.set(k.block, (mine || 0) + size); } else drop(k.block.kind);
  }
  // Numbered in the order they are sent: the model cites an item as [n], the owner reads source n
  // (TEAM_OUTCOMES standard 6).
  const sent = blocks.flatMap((block) => kept.filter((k) => k.block === block && fits.has(k)));
  sent.forEach((k, i) => { k.n = i + 1; });
  const parts = [];
  for (const block of blocks) {
    const mine = sent.filter((k) => k.block === block);
    if (mine.length) parts.push([block.header, ...mine.map((k) => `[${k.n}] ${k.item.text}`), block.footer].filter(Boolean).join("\n"));
  }
  const out = parts.join("\n\n");
  return {
    text: out,
    sent: sent.map(({ block, item, why, n }) => ({
      n, kind: block.kind, id: item.id, label: item.label, why, chars: String(item.text).length, text: item.text, detail: item.detail,
      subject: item.subject, fact: item.fact, at: item.at, open: item.open, exception: item.exception,
    })),
    dropped, chars: out.length, offered,
  };
}

/**
 * The list a call keeps of what it sent, small enough to stay on every step: each item's source, its label,
 * why it was chosen and, in the record's own words, what it holds (a fact's values, a note's text). The
 * prompt's own wording is not kept: it is the app's, not the owner's.
 */
export function sentList(selection, { call = "step", at = Date.now(), instructions = 0 } = {}) {
  const cut = (v, n) => (v == null || v === "" ? undefined : String(v).slice(0, n));
  // Each item keeps its number, its date and how it opens, so an answer citing [n] shows source n dated and
  // openable; a register fact that disagrees with another record keeps that exception.
  const items = selection.sent.slice(0, 40).map((s) => ({
    n: s.n, kind: s.kind, label: cut(s.label, 160) || "", why: s.why, chars: s.chars, detail: cut(s.detail, 240), subject: cut(s.subject, 160), fact: s.fact || undefined,
    at: Number(s.at) || undefined, open: s.open || undefined, exception: s.exception || undefined,
  }));
  // Stored as JSON on the step: a field an item does not have is left out, not written empty.
  return JSON.parse(JSON.stringify({ call, at, chars: selection.chars + instructions, instructions, offered: selection.offered, items, more: Math.max(0, selection.sent.length - items.length), dropped: selection.dropped }));
}
