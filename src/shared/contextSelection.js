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
 * Review 15: the records of every source are one graph of entities (a customer, its sites, contracts and
 * contacts, its interventions; a supplier and the people who answer for it). A task names an entity by its
 * name, found longest first, or by a reference only it holds: an intervention or order number, a contract
 * number, a phone, an email, a site name no other customer has. "Martin de Froid Service" is the Martin who
 * answers for Froid Service; a name two records hold, and nothing else in the task tells apart, sends
 * neither, and the call says so. Naming an intervention or a site names its customer, and naming a customer
 * names its sites, contracts, contacts and interventions.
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
// Titles before a person's name, in the languages the owners write in (review 15, S4).
const TITLES = new Set("m mme mmes mlle mlles mademoiselle madame monsieur messieurs mr mrs ms miss mister dr pr prof herr frau fraulein sr sra srta don dona sig sigra".split(" "));
// Words a name is also known without: a title before a person, a legal form around a company. A trade noun
// ("Hôtel", "Garage", "Cabinet") stays: "Hôtel du Parc" is never named by "parc" alone.
const DROPPED = new Set([...TITLES, ..."sarl sas sasu eurl sci sa ets etablissements societe ste groupe group inc ltd llc gmbh".split(" ")]);
// Words of everyday speech that are also names: "un petit souci" is not the customer Petit, "the main site" not a
// site called Main. One counts as a name only written with a capital inside a sentence, or after a title (S2).
const COMMON = new Set(("petit petite grand grande blanc blanche noir noire rouge rose vert verte brun roux gros grosse long longue court bon bonne "
  + "beau bel belle jeune vieux neuf fort doux franc juste vrai joli simple haut bas lac mer bois pont port roche champ roi prince marchand "
  + "boucher boulanger berger meunier white black brown green gray grey young short little small rich king page may mark will bill frank "
  + "grant hope joy park lane wood hill field ford banks price cook baker miller hunter carter stone love best sharp strong wise swift bright "
  + "golden summer winter march april june august new main north south east west blanco negro rubio moreno rico bueno pequeno rosa luz paz "
  + "sol cruz leon prado campo rio flores nuevo siege depot entrepot atelier bureau bureaux usine magasin garage hotel ecole mairie batiment "
  + "residence parking accueil cuisine cave local annexe agence boutique chantier ferme maison villa office warehouse shop store factory "
  + "plant workshop site centre center").split(" "));

/** Folded words of a text: lower case, no accents, punctuation as space; a reference such as OT-2026-00012 stays whole. */
export function words(text) {
  return fold(text).replace(/[^\p{L}\p{N}-]+/gu, " ").split(" ").map((w) => w.replace(/^-+|-+$/g, "")).filter(Boolean);
}
/** The words that carry meaning: four letters or more, or a number, never a common word. */
export function termsOf(text) {
  return new Set(words(text).filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)));
}
/** A name whole, and without a title or a legal form ("Mme Hoarau" is named by "Hoarau", "SARL Dupont" by "Dupont"). */
function nameNeedles(name) {
  const out = new Set(), all = words(name);
  if (all.join("").length >= 3) out.add(all.join(" "));
  const own = all.filter((w) => !DROPPED.has(w));
  if (own.join("").length >= 4 && own.length) out.add(own.join(" "));
  return [...out];
}
/**
 * How a name is found in a task: whole, and without a title or a legal form. The name in brackets is whom the
 * record belongs to: a site "Bâtiment B (Hôtel du Parc)" is named by its customer, never by "Bâtiment B" alone,
 * which many customers have.
 */
export function needles(name) {
  const owner = String(name ?? "").match(/\(([^()]+)\)\s*$/)?.[1];
  return [...new Set([name, owner].filter(Boolean).flatMap(nameNeedles))];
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
 * The words of a task an owner's rule speaks to, by what the task is about whatever its verb (review 15, S5):
 * to call back, to get in touch again, to ping, to write to find out where something stands are all following
 * up, and the follow-up rule applies to each.
 */
export const RULE_WORDS = Object.freeze({
  task_stalled: ["tache", "taches", "task", "tasks", "bloque", "bloquee", "bloquees", "stalled", "stuck", "blocked", "avance", "progress", "retard", "overdue"],
  followup_within: ["relance", "relancer", "follow", "suivi", "offre", "offer", "devis", "quote", "proposal", "proposition", "rappeler", "rappel",
    "recontacter", "ping", "again", "chase", "remind", "reminder", "nouvelles", "savoir", "stands", "seguimiento", "recordar", "presupuesto"],
  answer_within: ["repondre", "reponse", "answer", "reply", "respond", "demande", "request", "reclamation", "reclame", "complaint", "complain", "plainte",
    "responder", "queja", "reclamo"],
  next_date_within: ["relance", "relancer", "follow", "suivi", "date", "prochaine", "next", "rappeler", "recontacter"],
  render_limit: ["rendu", "render", "rendering", "plan", "plans", "shot", "shots", "acheter", "buy"],
});

/** The most characters one model call may take, its instructions and observations included, and the most its context may take of it. */
export const CALL_CHARS = 32000;
export const CONTEXT_CHARS = 16000;

// The kinds of record an entity is, and how the owner reads them. A site, a contract and an intervention belong to a
// customer; a contact to the customer or supplier it answers for.
const RECORDS = new Set(["customer", "supplier", "person", "decider", "site", "term", "workOrder"]);
const SHARED = new Set(["site", "term"]); // their own names ("Bâtiment principal", "Contrat d'entretien") are labels many customers share
const KIND_ORDER = ["customer", "supplier", "person", "decider", "site", "term", "workOrder"];
const SINGULAR = { customer: "customer", supplier: "supplier", person: "contact", decider: "approver", site: "site", term: "contract", workOrder: "intervention" };
const PLURAL = { customer: "customers", supplier: "suppliers", person: "contacts", decider: "approvers", site: "sites", term: "contracts", workOrder: "interventions" };
const parentOf = (name) => String(name ?? "").match(/^(.*?)\s*\(([^()]+)\)\s*$/);

/** The entities of every source and how they belong to each other. */
function graphOf(blocks) {
  const nodes = new Map(), entityOf = new Map(), links = [];
  const node = (kind, name) => {
    const key = `${kind}:${fold(name)}`;
    if (!nodes.has(key)) {
      const m = parentOf(name);
      nodes.set(key, { key, kind, name: String(name), own: m ? m[1] : String(name), owners: new Set(), children: new Set(), refs: new Set() });
      // A site or a contract written "X (Customer)" belongs to that customer.
      if (m && SHARED.has(kind)) links.push([key, ["customer"], m[2]]);
    }
    return nodes.get(key);
  };
  for (const block of blocks) for (const item of block.items || []) {
    const name = item.subject ?? item.subjects?.[0];
    if (!RECORDS.has(item.entity) || !name) continue;
    const n = node(item.entity, name);
    entityOf.set(item, n.key);
    for (const ref of item.refs || []) if (ref != null && String(ref).trim()) n.refs.add(String(ref).trim());
    for (const o of item.owners || []) if (o?.name) links.push([n.key, o.kind ? [o.kind] : ["customer", "supplier"], o.name]);
  }
  for (let i = 0; i < links.length; i++) {
    const [key, kinds, name] = links[i];
    const found = kinds.map((k) => nodes.get(`${k}:${fold(name)}`)).filter(Boolean);
    for (const o of found.length ? found : [node(kinds[0], name)]) { nodes.get(key).owners.add(o.key); o.children.add(key); }
  }
  for (const n of nodes.values()) n.needles = n.kind === "workOrder" ? [] : SHARED.has(n.kind) ? [...new Set([...nameNeedles(n.own), words(n.name).join(" ")])] : nameNeedles(n.name);
  const ancestors = (key) => {
    const out = new Set(), go = (k) => { for (const o of nodes.get(k).owners) if (!out.has(o)) { out.add(o); go(o); } };
    go(key);
    return out;
  };
  // The record an entity belongs to at the top: a site's, a contract's or an intervention's customer, a contact's
  // customer or supplier. Records take turns, and are counted as left out, by it.
  const rootOf = (key) => {
    const seen = new Set();
    let k = key;
    while (nodes.get(k).owners.size && !seen.has(k)) { seen.add(k); k = [...nodes.get(k).owners].sort((a, b) => KIND_ORDER.indexOf(nodes.get(a).kind) - KIND_ORDER.indexOf(nodes.get(b).kind) || a.localeCompare(b))[0]; }
    return k;
  };
  return { nodes, entityOf, ancestors, rootOf };
}

/** The words of a text as written, each folded, with where it stands and whether a sentence starts with it. */
function tokensOf(text) {
  const raw = String(text ?? ""), out = [];
  let last = 0;
  for (const m of raw.matchAll(/[\p{L}\p{M}\p{N}-]+/gu)) {
    const f = fold(m[0]).replace(/[^\p{L}\p{N}-]+/gu, "").replace(/^-+|-+$/g, "");
    const before = raw.slice(last, m.index);
    last = m.index + m[0].length;
    if (!f) continue;
    out.push({ f, start: m.index, end: last, cap: /^\p{Lu}\p{Ll}/u.test(m[0].normalize("NFC")), initial: !out.length || /[.!?:\n]["'«»“”()\s]*$/.test(before) });
  }
  return out;
}
const at = (toks, list, from = 0) => {
  for (let i = from; i + list.length <= toks.length; i++) if (list.every((w, j) => toks[i + j].f === w)) return i;
  return -1;
};
const EMAIL = /[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[^\s<>()"',;:]+/gu;
const PHONE = /\+?\d[\d\s.\-()/]{5,}\d/g;
const digitsOf = (v) => String(v ?? "").replace(/\D+/g, "");
const isPhone = (v) => /^[+\d\s.\-()/]+$/.test(v) && digitsOf(v).length >= 8;
const samePhone = (a, b) => { const n = Math.min(9, a.length, b.length); return n >= 8 && a.slice(-n) === b.slice(-n); };
// "Martin de Froid Service", "Martin at Froid Service", "the Bâtiment principal of Dupont": the record after the word wins.
const OF = new Set(["de", "du", "des", "d", "of", "from", "at", "chez", "del", "von", "di"]);
const ARTICLES = new Set(["l", "la", "le", "les", "the", "el", "los", "las"]);

/**
 * The entities a task names, as code finds them: names longest first, references, and what one record says of
 * another. Returns the entities named (with what they hold and what holds them), the names that match more than
 * one record and so name none, and whether the task names anything at all.
 */
function namedBy(text, graph) {
  const toks = tokensOf(text), { nodes, ancestors } = graph;
  const hits = [];
  for (const node of nodes.values()) for (const needle of node.needles) {
    const list = needle.split(" ");
    for (let i = at(toks, list); i >= 0; i = at(toks, list, i + 1)) {
      // A word of everyday speech names no one unless written as a name or after a title.
      if (list.length === 1 && COMMON.has(list[0]) && !(toks[i].cap && !toks[i].initial) && !TITLES.has(toks[i - 1]?.f)) continue;
      hits.push({ s: i, e: i + list.length, key: node.key });
    }
  }
  // The longest name first: "Hôtel du Parc" leaves no "Parc" behind it. Names of the very same words are one mention.
  hits.sort((a, b) => (b.e - b.s) - (a.e - a.s) || a.s - b.s);
  const claimed = [], spans = new Map();
  for (const h of hits) {
    const id = `${h.s}:${h.e}`;
    let free = true;
    for (let i = h.s; i < h.e; i++) if (claimed[i] && claimed[i] !== id) free = false;
    if (!free) continue;
    for (let i = h.s; i < h.e; i++) claimed[i] = id;
    if (!spans.has(id)) spans.set(id, { s: h.s, e: h.e, cands: new Set() });
    spans.get(id).cands.add(h.key);
  }
  const list = [...spans.values()].sort((a, b) => a.s - b.s), startsAt = new Map(list.map((sp) => [sp.s, sp]));
  for (const sp of list) {
    let i = sp.e, of = false;
    while (i < toks.length && (OF.has(toks[i].f) || ARTICLES.has(toks[i].f))) { of ||= OF.has(toks[i].f); i++; }
    if (of && startsAt.has(i)) sp.of = startsAt.get(i);
  }
  // References only one record holds: an email, a phone, a number such as OT-2026-00012, BC-7781 or M-2025-003.
  const emails = [...String(text).matchAll(EMAIL)].map((m) => m[0].toLowerCase().replace(/[.]+$/, ""));
  const phones = [...String(text).matchAll(PHONE)].map((m) => digitsOf(m[0])).filter((d) => d.length >= 8);
  const firm = new Set();
  for (const node of nodes.values()) for (const ref of node.refs) {
    const hit = ref.includes("@") ? emails.includes(ref.toLowerCase())
      : isPhone(ref) ? phones.some((p) => samePhone(p, digitsOf(ref)))
      : /\p{L}/u.test(ref) && /\d/.test(ref) && ref.length >= 4 ? at(toks, words(ref)) >= 0
      : digitsOf(ref).length >= 6 && at(toks, words(ref)) >= 0;
    if (hit) firm.add(node.key);
  }
  const resolved = new Map(), ambiguous = [];
  for (const sp of list) if (sp.cands.size === 1 && !sp.of) { resolved.set(sp, new Set(sp.cands)); for (const k of sp.cands) firm.add(k); }
  const linked = (key, targets) => targets.has(key) || [...ancestors(key)].some((a) => targets.has(a));
  // Right to left, so the record after "de" is known before the name before it.
  for (const sp of [...list].reverse()) {
    if (resolved.has(sp)) continue;
    const cands = [...sp.cands];
    let keep;
    if (sp.of) keep = cands.filter((k) => linked(k, resolved.get(sp.of) || sp.of.cands)); // none: the record after "de" wins
    else {
      const near = cands.filter((k) => linked(k, firm) || [...firm].some((f) => ancestors(f).has(k)));
      const top = cands.find((k) => cands.every((c) => c === k || ancestors(c).has(k)));
      if (near.length) keep = near;
      else if (cands.every((k) => SHARED.has(nodes.get(k).kind))) keep = []; // a label many customers share names none of them
      else if (top) keep = cands; // a contact named like the customer it answers for
      else {
        keep = [];
        const kinds = cands.map((k) => nodes.get(k)).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name)).map((n) => {
          if (n.kind !== "person") return { customer: "customer", supplier: "supplier", decider: "approver", site: "site", term: "contract", workOrder: "intervention" }[n.kind];
          const of = [...n.owners].map((o) => nodes.get(o).kind);
          return of.includes("supplier") ? "supplier contact" : of.includes("customer") ? "customer contact" : "contact";
        });
        ambiguous.push({ name: String(text).slice(toks[sp.s].start, toks[sp.e - 1].end), count: cands.length, kinds });
      }
    }
    resolved.set(sp, new Set(keep));
  }
  const direct = new Set([...firm, ...[...resolved.values()].flatMap((s) => [...s])]);
  // What a named record belongs to is named too, and what a named customer or supplier holds.
  const up = new Set(), all = new Set();
  const goUp = (k) => { if (up.has(k)) return; up.add(k); for (const o of nodes.get(k).owners) goUp(o); };
  const goDown = (k) => { if (all.has(k)) return; all.add(k); for (const c of nodes.get(k).children) goDown(c); };
  for (const k of direct) goUp(k);
  for (const k of up) goDown(k);
  return { named: all, ambiguous, any: list.length > 0 || firm.size > 0 };
}

const NOT_SENT = "Not sent (code chose what this call is given):";
const MORE_CHARS = 300;

/**
 * Chooses what a call sends.
 *
 * @param {object} input
 * @param {string} input.text  what the task says: its title, its description, the owner's words
 * @param {Array} input.blocks one per source: { kind, header, footer, items, match, whenNothingNamed, max, cap }
 *   - items: { id, label, text, terms?, subjects?: [name], triggers?: [word], fact?, status?, closed?, always?,
 *     at?, open?, exception?, entity?, subject?, owners?: [{ kind?, name }], refs?: [string], brief? }
 *     (at: the record's date; open: where the owner opens it; exception: what another record says against it;
 *     entity: the kind of record its subject is, which puts it in the graph of entities; owners: what it belongs
 *     to; refs: the references only it holds; brief: a disputed fact said without its values)
 *   - match "subjects" (the default) keeps an item whose subject the task names; match "terms" also keeps
 *     an item that speaks of an entity the task names, or shares two meaningful words with it (notes and
 *     threads, which name no subject of their own); `terms` is the item's own words, `text` by default
 *   - cap: the most characters the block may take of the call, its header, footer and numbers included
 *   - whenNothingNamed "keep" keeps the latest items of a source when the task names nothing at all
 *     (a task "plan next week" needs the recent interventions); "drop" (the default) keeps none
 * @param {number} [input.budget] characters the call's context may take, at most: items, their numbers, and the
 *   header and footer of each block that sends one
 * @param {number} [input.reserve] characters the rest of the call already takes (its instructions, the
 *   observations of earlier turns): the context takes at most what the call has left of CALL_CHARS
 * @returns {{ text: string, sent: Array, dropped: { count: number, kinds: object }, chars: number, offered: number,
 *   unsent: { ambiguous: Array, more: object|undefined } }}
 */
export function selectContext({ text = "", blocks = [], budget = CONTEXT_CHARS, reserve = 0 } = {}) {
  const said = ` ${words(text).join(" ")} `, terms = termsOf(text);
  const graph = graphOf(blocks), found = namedBy(text, graph), { nodes, entityOf, rootOf } = graph;
  const generic = (item) => !entityOf.has(item) && (item.subjects || []).some((s) => spoken(said, s));
  const named = (item) => (entityOf.has(item) ? found.named.has(entityOf.get(item)) : generic(item));
  const entityKey = (item) => entityOf.get(item) ?? (item.subjects?.length ? `~${fold(item.subjects[0])}` : `#${item.id}`);
  // The names a note or a thread may speak of: every entity the task names.
  const names = [...found.named].flatMap((k) => { const n = nodes.get(k); return n.kind === "workOrder" ? [words(n.name).join(" ")] : SHARED.has(n.kind) ? [words(n.name).join(" ")] : n.needles; })
    .concat(blocks.flatMap((b) => (b.items || []).filter(generic).flatMap((i) => (i.subjects || []).flatMap(needles))));
  const nothingNamed = !found.any && !blocks.some((b) => (b.items || []).some(generic));
  const told = new Set(words(text));
  const factsAsked = new Set(Object.entries(factAsked).filter(([, list]) => [...list].some((w) => says(told, w))).map(([f]) => f));
  const offered = blocks.reduce((n, b) => n + (b.items || []).reduce((m, i) => m + String(i.text || "").length, 0), 0);
  const dropped = { count: 0, kinds: {} };
  const drop = (kind) => { dropped.count++; dropped.kinds[kind] = (dropped.kinds[kind] || 0) + 1; };
  const seen = new Set(), picked = [];
  for (const block of blocks) {
    const items = block.items || [];
    // A subject's facts are narrowed to those the task asks about only when it holds one of them: to order
    // from a supplier, its email still counts though the task speaks of an order.
    const asked = new Set(items.filter((i) => i.fact && factsAsked.has(i.fact) && named(i)).map(entityKey));
    for (const item of items) {
      let why = item.always ? "always" : named(item) ? "named" : (item.triggers || []).some((t) => words(t).some((w) => says(terms, w))) ? "applies" : null;
      let short = false;
      if (!why && block.match === "terms") {
        // An item's own words (a note's text, a thread's subject), never the app's wording around them.
        const own = ` ${words(item.terms ?? item.text).join(" ")} `;
        const shared = [...termsOf(item.terms ?? item.text)].filter((w) => terms.has(w)).length;
        if (names.some((n) => own.includes(` ${n} `))) why = "named";
        else if (shared >= 2) why = "shares";
      }
      // The latest records of a source go only to a task that names nothing at all ("plan next week"): a task
      // about one customer is not answered by the others' work.
      if (!why && nothingNamed && block.whenNothingNamed === "keep" && !item.closed) why = "recent";
      // The relevance pass: what would not change the answer is left out. A fact the records disagree on about an
      // entity the task names is never left out (S7): asked or not, the call says it is disputed, without its values.
      if (why === "named" && item.fact && !factsAsked.has(item.fact) && asked.has(entityKey(item))) {
        if (item.status === "disputed" && item.brief) short = true; else why = null;
      }
      if (why && why !== "named" && item.closed) why = null; // a closed thread nobody names
      const key = fold(item.text);
      if (why && seen.has(key)) why = null; // already said
      if (!why) { drop(block.kind); continue; }
      seen.add(key);
      picked.push({ block, item, why, short, index: picked.length });
    }
  }
  // Each entity's records take their turn: a cap shared by twenty customers gives each its first fact before any
  // its second (S6). Within the budget the owner's rules go first and are never cut; then what the records
  // disagree on; then what the task names, what applies, and the rest.
  const turn = new Map();
  for (const p of picked) { const e = entityOf.has(p.item) ? rootOf(entityOf.get(p.item)) : entityKey(p.item); p.rank = turn.get(e) || 0; turn.set(e, p.rank + 1); }
  const order = { always: 1, named: 3, applies: 4, shares: 5, recent: 6 };
  const priority = (p) => (p.block.kind === "rules" ? 0 : p.why === "named" && p.item.status === "disputed" ? 2 : order[p.why]);
  const first = (a, b) => priority(a) - priority(b) || a.rank - b.rank || a.index - b.index;
  const kept = [];
  for (const block of blocks) {
    const mine = picked.filter((p) => p.block === block), max = block.max || 60;
    const chosen = new Set([...mine].sort(first).slice(0, max));
    for (const p of mine) if (chosen.has(p)) kept.push(p); else drop(block.kind);
  }
  // What the call cannot send, said in a line or two: a name that matches more than one record, and the named
  // entities none of whose records fit.
  const ambiguousLines = found.ambiguous.map((a) => `- ${a.name}: ${a.count} matches (${a.kinds.join(", ")}), not sent`);
  const entitiesKept = new Set(kept.filter((p) => p.why === "named" && entityOf.has(p.item)).map((p) => rootOf(entityOf.get(p.item))));
  const noteRoom = (ambiguousLines.length || entitiesKept.size > 1 ? NOT_SENT.length + 3 : 0) + ambiguousLines.reduce((n, l) => n + l.length + 1, 0) + (entitiesKept.size > 1 ? MORE_CHARS + 1 : 0);
  // Everything the call sends counts: an item, its number and line break, and a block's header, footer and the
  // blank line before it. The context takes at most what the call's instructions and observations leave.
  const number = String(kept.length).length + 4;
  const opening = (block) => [block.header, block.footer].filter(Boolean).reduce((n, line) => n + line.length + 1, 2);
  let room = Math.max(0, Math.min(budget, CALL_CHARS - reserve) - noteRoom);
  const fits = new Set(), used = new Map();
  for (const k of [...kept].sort(first)) {
    const mine = used.get(k.block);
    const extra = number + (mine === undefined ? opening(k.block) : 0), cap = k.block.cap ?? Infinity;
    const fit = (body) => body.length + extra <= room && (mine || 0) + body.length + extra <= cap;
    // A disputed fact that does not fit with its values is still said, without them.
    const body = !k.short && fit(String(k.item.text)) ? String(k.item.text) : k.item.brief && fit(k.item.brief) ? (k.short = true, k.item.brief) : null;
    if (body == null) { drop(k.block.kind); continue; }
    k.body = body; fits.add(k); room -= body.length + extra; used.set(k.block, (mine || 0) + body.length + extra);
  }
  const sentEntities = new Set([...fits].filter((k) => entityOf.has(k.item)).map((k) => rootOf(entityOf.get(k.item))));
  const left = [...entitiesKept].filter((e) => !sentEntities.has(e)).map((e) => nodes.get(e));
  let more;
  if (left.length) {
    const kinds = new Set(left.map((n) => n.kind)), one = left.length === 1;
    const what = kinds.size === 1 ? (one ? SINGULAR : PLURAL)[[...kinds][0]] : one ? "record" : "records";
    const head = `- Facts for ${left.length} more ${what} not sent: `;
    const shown = [];
    for (const n of left) {
      const rest = left.length - shown.length - 1, tail = rest ? `, and ${rest} more` : "";
      if ((head + [...shown, n.name].join(", ") + tail).length > MORE_CHARS) break;
      shown.push(n.name);
    }
    const rest = left.length - shown.length;
    const line = shown.length ? `${head}${shown.join(", ")}${rest ? `, and ${rest} more` : ""}` : `- Facts for ${left.length} more ${what} not sent.`;
    more = { count: left.length, kind: kinds.size === 1 ? [...kinds][0] : "record", names: left.map((n) => n.name).slice(0, 40), line };
  }
  // Numbered in the order they are sent: the model cites an item as [n], the owner reads source n
  // (TEAM_OUTCOMES standard 6).
  const sent = blocks.flatMap((block) => kept.filter((k) => k.block === block && fits.has(k)));
  sent.forEach((k, i) => { k.n = i + 1; });
  const parts = [];
  for (const block of blocks) {
    const mine = sent.filter((k) => k.block === block);
    if (mine.length) parts.push([block.header, ...mine.map((k) => `[${k.n}] ${k.body}`), block.footer].filter(Boolean).join("\n"));
  }
  const notSent = [...ambiguousLines, more?.line].filter(Boolean);
  if (notSent.length) parts.push([NOT_SENT, ...notSent].join("\n"));
  const out = parts.join("\n\n");
  return {
    text: out,
    sent: sent.map(({ block, item, why, n, short, body }) => ({
      n, kind: block.kind, id: item.id, label: item.label, why, chars: body.length, text: body,
      // A disputed fact sent without its values keeps none in the list either: the list is what the model read.
      detail: short ? undefined : item.detail, subject: item.subject, fact: item.fact, at: item.at, open: item.open,
      exception: short && item.exception ? { kind: item.exception.kind, values: [] } : item.exception, ...(short ? { short: true } : {}),
    })),
    dropped, chars: out.length, offered,
    unsent: { ambiguous: found.ambiguous, more: more && { count: more.count, kind: more.kind, names: more.names } },
  };
}

/**
 * The list a call keeps of what it sent, small enough to stay on every step: each item's source, its label,
 * why it was chosen and, in the record's own words, what it holds (a fact's values, a note's text). The
 * prompt's own wording is not kept: it is the app's, not the owner's.
 */
export function sentList(selection, { call = "step", at = Date.now(), instructions = 0, parts = null, total = null } = {}) {
  // A long value ends at a word with "…" (review 15): a note cut mid-word reads as the record's own words. Text written
  // without spaces (Chinese, Japanese) is cut at the character.
  const cut = (v, n) => {
    if (v == null || v === "") return undefined;
    const text = String(v);
    if (text.length <= n) return text;
    const head = text.slice(0, n - 1), space = head.search(/\s\S*$/);
    return `${(space > n * 0.6 ? head.slice(0, space) : head).trimEnd()}…`;
  };
  // Each item keeps its number, its date and how it opens, so an answer citing [n] shows source n dated and
  // openable; a register fact that disagrees with another record keeps that exception.
  const items = selection.sent.slice(0, 40).map((s) => ({
    n: s.n, kind: s.kind, label: cut(s.label, 160) || "", why: s.why, chars: s.chars, detail: cut(s.detail, 240), subject: cut(s.subject, 160), fact: s.fact || undefined,
    at: Number(s.at) || undefined, open: s.open || undefined, exception: s.exception || undefined, short: s.short || undefined,
  }));
  // What the call could not send: names that match more than one record, and entities none of whose records fit.
  const unsent = selection.unsent && (selection.unsent.ambiguous?.length || selection.unsent.more) ? {
    ambiguous: (selection.unsent.ambiguous || []).slice(0, 10).map((a) => ({ name: cut(a.name, 120), count: a.count, kinds: a.kinds.slice(0, 6) })),
    more: selection.unsent.more ? { count: selection.unsent.more.count, kind: selection.unsent.more.kind, names: selection.unsent.more.names.slice(0, 20).map((n) => cut(n, 120)) } : undefined,
  } : undefined;
  // Stored as JSON on the step: a field an item does not have is left out, not written empty.
  // Review 15, S10: every other part of the call, named by its source (src/services/company/callParts.js), and the
  // call's whole size. A list kept before carries neither: it shows the chosen context only, and says so.
  const whole = Array.isArray(parts) && Number.isFinite(Number(total)) ? { parts, chars: Number(total) } : { chars: selection.chars + instructions };
  return JSON.parse(JSON.stringify({ call, at, ...whole, instructions, offered: selection.offered, items, more: Math.max(0, selection.sent.length - items.length), dropped: selection.dropped, unsent }));
}
