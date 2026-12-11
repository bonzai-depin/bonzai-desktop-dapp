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

// What an owner answers in a word or two that names nothing (review 37): yes and no, how many, when, go on or
// stop, by which means. Written with a capital only because the answer starts with it.
const REPLIES = new Set(("oui non ouais nan ok okay yes yep yeah nope sure si vale claro bien parfait exact exactement correct entendu compris merci thanks thank gracias super "
  + "aucun aucune rien tous toutes tout both none all nothing neither either ninguno ninguna nada todos todas todo ambos premier premiere second seconde deuxieme troisieme dernier "
  + "derniere first last primero primera ultimo ultima autre other otro otra meme same mismo un une deux trois quatre cinq six sept huit neuf dix one two three four five seven eight "
  + "nine ten uno dos tres cuatro cinco seis siete ocho nueve diez aujourd demain hier maintenant tard tot bientot matin midi soir apres semaine mois jour jours heure heures minute "
  + "minutes today tomorrow yesterday now later soon morning noon afternoon evening tonight week month day days hour hours hoy manana ayer ahora luego tarde pronto semana mes dia dias "
  + "lundi mardi mercredi jeudi vendredi samedi dimanche lunes martes miercoles jueves viernes sabado domingo janvier fevrier mars avril mai juin juillet aout septembre octobre "
  + "novembre decembre enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre continue continuer continuez annule annuler annulez arrete arreter stop "
  + "attends attendre attendez valide valider validez envoie envoyer envoyez supprime supprimer laisse laisser ignore ignorer passe passer cancel wait send go skip proceed delete "
  + "confirm confirme confirmer confirmo cancelar enviar esperar seguir sigue continua peut-etre maybe perhaps quiza quizas jamais never nunca toujours always siempre email e-mail "
  + "mail courriel telephone phone sms courrier poste correo telefono virement cheque especes carte cash card check transfer transferencia tarjeta efectivo urgent urgente normal "
  + "vite rapidement rapide asap possible impossible inconnu inconnue unknown desconocido facture devis rapport contrat invoice quote report contract factura presupuesto informe "
  + "contrato je il elle on ce ca cela ceci moi lui it we he she you yo el ella pas plus tres trop peu assez pour par en au aux dans sur sous not for by in at to con sin por para").split(" "));
// The small words between the words of a name.
const JOINS = new Set(["et", "and", "y", "und", "e"]);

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
      nodes.set(key, { key, kind, name: String(name), own: m ? m[1] : String(name), owners: new Set(), children: new Set(), refs: new Set(), ids: new Set() });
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
    // An intervention's own id, as a step that found or changed it returns it.
    if (item.entity === "workOrder" && item.id != null) n.ids.add(String(item.id));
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

// Review 34. What a task writes as a reference or a name is found by its shape, whether or not a record holds it: one
// no record holds ("OT-2026-0007", one zero short) names nothing, and the call says so rather than send every recent
// record. An address (an email, a web address, "@orange.fr") names a record only whole, as the record holds it: its
// words ("bernard" in x.bernard@orange.fr, "dupont" in a link) name no one.
const WEB = /(?:https?:\/\/|www\.)[^\s<>"'«»]+/giu;
const DOMAIN = /(?<![\p{L}\p{N}._%+-])@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const QUOTED = /«\s*([^«»\n]{2,80}?)\s*»|“([^“”\n]{2,80}?)”|"([^"\n]{2,80}?)"/gu;
// Capitalised in English though no one's name: a run of capitals they are in is not, for them, a name.
const CALENDAR = new Set("monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december".split(" "));
const compact = (v) => fold(v).replace(/[^\p{L}\p{N}]+/gu, "");
const webOf = (v) => String(v).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[.,;:!?)\]/]+$/, "");
const blank = (text, re) => text.replace(re, (m) => " ".repeat(m.length));
// A phone written as one: from + or 0, never a date.
const phoneShaped = (raw) => /^[+0]/.test(raw) && !/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/.test(raw);
// A record's number: letters then digits joined by a hyphen (OT-2026-00007, BC-778, M-2025-03), capitals then four
// digits or more (BC7781); written with spaces (OT 2026 00007) only after letters some record's number starts with.
const codeShaped = (raw) => (/^\p{L}{1,4}-\d[\d-]*$/u.test(raw) && digitsOf(raw).length >= 2) || /^\p{Lu}{1,4}\d{4,}$/u.test(raw);

/** The addresses a task writes, and the task with them blanked out, so their words name no one. */
function addressesOf(text) {
  const raw = String(text ?? "");
  const emails = [...raw.matchAll(EMAIL)].map((m) => ({ at: m.index, name: m[0].replace(/[.]+$/, "") }));
  let masked = blank(raw, EMAIL);
  const webs = [...masked.matchAll(WEB)].map((m) => ({ at: m.index, name: m[0].replace(/[.,;:!?)\]]+$/, "") }));
  masked = blank(masked, WEB);
  const domains = [...masked.matchAll(DOMAIN)].map((m) => ({ at: m.index, name: m[0] }));
  return { masked: blank(masked, DOMAIN), emails, webs, domains };
}

/**
 * The entities a task names, as code finds them: names longest first, references, and what one record says of
 * another. Returns the entities named (with what they hold and what holds them), the names that match more than
 * one record and so name none, and whether the task names anything at all.
 */
function namedBy(text, graph, known = [], { found: results = "", answers = [], questions = [] } = {}) {
  const { masked, emails: written, webs, domains } = addressesOf(text);
  const toks = tokensOf(masked), { nodes, ancestors, rootOf } = graph;
  // Review 37. The owner asked "Quel client ?" answers "Dupond": an answer of up to four words, written as a name
  // throughout, is one, with no verb and though its capital opens the sentence. A word of the agent's question
  // ("Devis ou facture ?", "Facture") or of everyday replies ("Oui", "Demain", "Virement") is not.
  for (const [from, to] of answers) {
    const mine = toks.filter((t) => t.start >= from && t.end <= to);
    if (!mine.length || mine.length > 4) continue;
    const written = (t) => masked.slice(t.start, t.end);
    if (!mine.every((t) => t.cap || /^\d/.test(t.f) || /^\p{Lu}+$/u.test(written(t)) || OF.has(t.f) || ARTICLES.has(t.f) || JOINS.has(t.f) || TITLES.has(t.f))) continue;
    const question = questions.find(([, end]) => end + 1 === from || end === from);
    const asked = new Set(question ? words(masked.slice(question[0], question[1])) : []);
    for (const t of mine) if (t.cap && t.initial && !REPLIES.has(t.f) && !STOP.has(t.f) && !CALENDAR.has(t.f) && !asked.has(t.f)) t.answer = true;
  }
  const hits = [];
  const found = (needle, take) => {
    const list = needle.split(" ");
    for (let i = at(toks, list); i >= 0; i = at(toks, list, i + 1)) {
      // A word of everyday speech names no one unless written as a name, given as the answer, or after a title.
      if (list.length === 1 && COMMON.has(list[0]) && !(toks[i].cap && (!toks[i].initial || toks[i].answer)) && !TITLES.has(toks[i - 1]?.f)) continue;
      take(i, i + list.length);
    }
  };
  for (const node of nodes.values()) for (const needle of node.needles) found(needle, (s, e) => hits.push({ s, e, key: node.key }));
  // Names of what is not a record (a team, a thread's subject): a run of capitals that is one of them names something.
  const spoken = [];
  for (const needle of known) found(needle, (s, e) => spoken.push({ s, e }));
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
  const prefixes = new Set([...nodes.values()].flatMap((n) => [...n.refs].map((r) => r.match(/^(\p{L}{1,4})[-\s]?\d/u)?.[1]).filter(Boolean).map(fold)));
  // Review 49. A number a record holds is read however it is cased or spaced: "ot 2026 00007", "OT 2026-00007",
  // "Ot-2026 00007" are OT-2026-00007. Both sides are compared without case, spaces or hyphens, over a run of words a
  // space or a hyphen joins. Only a whole number some record holds is read this way: small letters followed by
  // figures are otherwise everyday writing ("3 m 12 500"), and no reference.
  const recordNumbers = [...nodes.values()].flatMap((n) => [...n.refs]).filter((r) => !r.includes("@") && !isPhone(r) && /^\p{L}/u.test(r) && /\d/.test(r) && r.length >= 4 && !/[./]/.test(r));
  const numbers = new Set(recordNumbers.map(compact));
  const starts = new Set([...numbers].flatMap((number) => Array.from(number, (_, i) => number.slice(0, i + 1))));
  const heldRun = (source, toks, i) => {
    let said = "", end = 0;
    for (let j = i; j < toks.length && j < i + 6; j++) {
      if (j > i && !/^[ \u00a0\u202f]$/.test(source.masked.slice(toks[j - 1].end, toks[j].start))) break;
      said += compact(toks[j].f);
      if (!starts.has(said)) break;
      if (numbers.has(said)) end = j + 1;
    }
    return end;
  };
  // One written the same loose way and held by no record ("ot 2026 0007", one zero short) is still a reference, and
  // is said: in small letters only where a held number has those letters, two at least (one letter before figures
  // is a unit: "2 m 2025"), and a first group of as many figures.
  const shapes = new Set(recordNumbers.map((r) => fold(r).match(/^(\p{L}{1,4})[-\s]?(\d+)/u)).filter(Boolean).map((m) => `${m[1]}|${m[2].length}`));
  const referencesOf = (source, toks) => {
    const emails = source.emails.map((e) => e.name.toLowerCase());
    const phones = [...source.masked.matchAll(PHONE)].map((m) => ({ at: m.index, name: m[0].trim(), digits: digitsOf(m[0]) })).filter((p) => p.digits.length >= 8);
    const codes = [];
    let read = 0;
    toks.forEach((t, i) => {
      if (i < read) return;
      const raw = source.masked.slice(t.start, t.end);
      const end = /^\p{L}/u.test(raw) ? heldRun(source, toks, i) : 0;
      if (end) { codes.push({ at: t.start, name: source.masked.slice(t.start, toks[end - 1].end), s: i, e: end }); read = end; return; }
      if (codeShaped(raw)) { codes.push({ at: t.start, name: raw, s: i, e: i + 1 }); return; }
      // "OT 2026 00007", "OT 2026-00007": capitals some record's number starts with, then groups of digits.
      if (!/^\p{L}{1,4}$/u.test(raw) || !prefixes.has(t.f)) return;
      if (!/^\p{Lu}+$/u.test(raw) && (raw.length < 2 || !shapes.has(`${t.f}|${toks[i + 1]?.f.split("-")[0].length}`))) return;
      let e = i + 1;
      while (e < toks.length && /^\d{2,}(?:-\d+)*$/.test(toks[e].f) && /^ ?$/.test(source.masked.slice(toks[e - 1].end, toks[e].start))) e++;
      if (e - i >= 2 && digitsOf(source.masked.slice(t.start, toks[e - 1].end)).length >= 3) codes.push({ at: t.start, name: source.masked.slice(t.start, toks[e - 1].end), s: i, e });
    });
    return { emails, webs: source.webs, phones, codes, toks };
  };
  /** Whether a text holds a record's reference, and where. */
  const holds = (ref, R) => {
    const mail = ref.includes("@") && R.emails.includes(ref.toLowerCase());
    const web = !ref.includes("@") && /[./]/.test(ref) && /\p{L}/u.test(ref) && R.webs.filter((w) => webOf(w.name) === webOf(ref));
    const phone = isPhone(ref) && R.phones.filter((p) => samePhone(p.digits, digitsOf(ref)));
    const code = !ref.includes("@") && !isPhone(ref) && R.codes.filter((c) => compact(c.name) === compact(ref));
    const hit = ref.includes("@") ? mail
      : isPhone(ref) ? phone.length > 0
      : (web && web.length) || code.length > 0 || (/\p{L}/u.test(ref) && /\d/.test(ref) && ref.length >= 4 ? at(R.toks, words(ref)) >= 0
      : digitsOf(ref).length >= 6 && at(R.toks, words(ref)) >= 0);
    return { hit, mail, web, phone, code };
  };
  // References only one record holds: an email, a phone, a number such as OT-2026-00012, BC-7781 or M-2025-003, a web
  // address; each as a record holds it, a number in capitals or small letters, with hyphens or spaces.
  const { phones, codes } = referencesOf({ masked, emails: written, webs }, toks);
  const firm = new Set(), held = new Set(), cited = new Map();
  for (const node of nodes.values()) for (const ref of node.refs) {
    const { hit, mail, web, phone, code } = holds(ref, { emails: written.map((e) => e.name.toLowerCase()), webs, phones, codes, toks });
    if (!hit) continue;
    firm.add(node.key);
    if (!cited.has(node.key)) cited.set(node.key, ref);
    if (mail) held.add(`@${ref.toLowerCase()}`);
    for (const x of [...(web || []), ...(phone || []), ...(code || [])]) held.add(x.at);
  }
  // Review 37. What a step was given and returned is the provider's words, not the owner's: it brings a record only by
  // a reference or an id the record holds. Its names bring none, and a number of its own ("INV-2026-0042") is no
  // one's typo: nothing of it is ever said to have no matching record.
  if (String(results || "").trim()) {
    const theirs = addressesOf(results), R = referencesOf(theirs, tokensOf(theirs.masked));
    const ids = new Set(String(results).match(/[\p{L}\p{N}_:-]{8,}/gu) || []);
    for (const node of nodes.values()) if ([...node.refs].some((ref) => holds(ref, R).hit) || [...node.ids].some((id) => id.length >= 8 && ids.has(id))) firm.add(node.key);
  }
  // What the task writes as a reference no record holds, and names it writes no record has: each is said, and the
  // call is sent no record in its place. A name is a word written with a capital inside a sentence, with the
  // capitals, titles and "du" around it, or words in quotes; one a record or a team is named by, even in part, is not said.
  const covered = (s, e) => hits.some((h) => h.s < e && h.e > s) || spoken.some((h) => h.s < e && h.e > s) || codes.some((c) => c.s < e && c.e > s && held.has(c.at));
  const tokenRange = (from, to) => { const r = toks.map((t, i) => [t, i]).filter(([t]) => t.start >= from && t.end <= to).map(([, i]) => i); return r.length ? [r[0], r.at(-1) + 1] : null; };
  const unmatched = [
    ...written.filter((e) => !held.has(`@${e.name.toLowerCase()}`)),
    ...webs.filter((w) => !held.has(w.at)), ...domains,
    ...phones.filter((p) => phoneShaped(p.name) && !held.has(p.at)),
    ...codes.filter((c) => !held.has(c.at)),
  ];
  const shaped = unmatched.length + written.length + webs.length + codes.length > 0;
  const quotes = [...masked.matchAll(QUOTED)].map((m) => ({ at: m.index, end: m.index + m[0].length, name: (m[1] || m[2] || m[3]).trim() }));
  for (const q of quotes) {
    const r = tokenRange(q.at, q.end);
    if (!r || !/\p{L}/u.test(q.name) || codes.some((c) => c.s >= r[0] && c.e <= r[1]) || covered(...r)) continue;
    unmatched.push({ at: q.at, name: q.name });
  }
  const inQuote = (i) => quotes.some((q) => toks[i].start >= q.at && toks[i].end <= q.end);
  const capital = (i) => toks[i].cap && !CALENDAR.has(toks[i].f) && !inQuote(i) && !codes.some((c) => i >= c.s && i < c.e);
  for (let i = 0; i < toks.length; i++) {
    if (!capital(i)) continue;
    let e = i + 1, last = i;
    while (e < toks.length && /^[\s'’-]*$/.test(masked.slice(toks[e - 1].end, toks[e].start))) {
      if (capital(e)) last = e; else if (!(OF.has(toks[e].f) || ARTICLES.has(toks[e].f))) break;
      e++;
    }
    const end = last + 1;
    // The words of the run that are a name, not a title; and whether a title is written before them ("M. Laurent").
    const name = (from) => toks.slice(from, end).filter((t, k) => capital(from + k) && !TITLES.has(t.f));
    const titled = (from) => toks.slice(from, end).some((t) => TITLES.has(t.f)) || TITLES.has(toks[from - 1]?.f);
    // A capital that only opens a sentence proves no name, unless the sentence is the owner's short answer.
    const qualifies = (from) => { const n = name(from); return n.length >= 1 && (titled(from) || n.some((t) => !t.initial || (t.answer && !COMMON.has(t.f)))); };
    // A sentence's first word joined to a name is the verb before it ("Relancer Hotel du Parcs", "Appeler Mme Laurent");
    // joined by "du", it is the name's own ("Hotel du Parcs attend").
    const from = toks[i].initial && !toks[i].answer && !TITLES.has(toks[i].f) && i + 1 < end && capital(i + 1) && qualifies(i + 1) ? i + 1 : i;
    // Said with the title, the legal form or the word in capitals written before it ("M. Laurent", "SCI Bellevues",
    // "EHPAD Les Hibiscu").
    const lead = from > 0 && (DROPPED.has(toks[from - 1].f) || /^\p{Lu}{2,6}$/u.test(masked.slice(toks[from - 1].start, toks[from - 1].end)));
    if (!qualifies(from) || covered(from, end)) { i = last; continue; }
    const at = toks[lead ? from - 1 : from].start, prior = unmatched.at(-1);
    // Two names no record holds, joined by "et" or "and", are one: "Filtres et Cies".
    if (prior?.to && /^\s+(?:et|and|&|y|und)\s+$/i.test(masked.slice(prior.to, at))) { prior.name = String(text).slice(prior.at, toks[last].end); prior.to = toks[last].end; }
    else unmatched.push({ at, to: toks[last].end, name: String(text).slice(at, toks[last].end) });
    i = last;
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
  // Review 37, item 11. "Envoyer à Dupont le rapport de OT-2026-00007", where that intervention is Hôtel du Parc's:
  // the task names one customer and writes a reference another customer's record holds. Both customers' records are
  // sent, as each is named, and the call was given no word that they are two. Each such reference is told with whose
  // record it is and whom the task names, so the agent asks the owner before it acts and the owner reads it on the
  // list. A reference of a customer the task names, or in a task that names no customer, is theirs: nothing is told.
  // The customers the task names are those the owner and the other teams wrote: the agent's question, which names both
  // to ask which was meant, settles nothing. Once the owner has answered a question that writes the reference, they
  // have been asked.
  const customerOf = (key) => { const root = nodes.get(rootOf(key)); return root.kind === "customer" ? root : null; };
  const inQuestion = (pos) => questions.some(([from, to]) => pos >= from && pos < to);
  const byName = new Map([...resolved].filter(([sp]) => !inQuestion(toks[sp.s].start)).flatMap(([, set]) => [...set]).map(customerOf).filter(Boolean).map((n) => [n.key, n.name]));
  const askedOf = (ref) => questions.some(([from, to]) => {
    const question = String(text).slice(from, to);
    return isPhone(ref) ? digitsOf(question).includes(digitsOf(ref).slice(-9)) : compact(question).includes(compact(ref));
  });
  // Whose each written reference is: the customers whose records hold it. One the records of two customers hold (a
  // property manager's phone, kept on both residences) is neither's alone: where the task names one of them it is
  // theirs, and it never shows by itself that a task is about two customers.
  const holders = new Map();
  for (const [key, ref] of cited) {
    const owner = customerOf(key);
    if (!owner) continue;
    const same = isPhone(ref) ? `tel:${digitsOf(ref).slice(-9)}` : compact(ref);
    if (!holders.has(same)) holders.set(same, { ref, owners: new Map() });
    holders.get(same).owners.set(owner.key, owner.name);
  }
  const foreign = [];
  if (byName.size) {
    const named = [...byName.values()].sort((a, b) => a.localeCompare(b));
    for (const { ref, owners } of holders.values()) {
      if ([...owners.keys()].some((key) => byName.has(key))) continue;
      for (const owner of owners.values()) foreign.push({ ref, owner, named, asked: askedOf(ref) });
    }
  } else {
    // Review 49. A task that names no customer and writes references of two ("Envoyer le rapport de OT-2026-00007
    // avec la facture du contrat M-2025-003") is told the same way: the records of both are sent, and neither
    // reference says which customer the task is for. Each is said with the other, and both names.
    const whose = new Map();
    for (const { ref, owners } of holders.values()) if (owners.size === 1) { const [[key, name]] = owners; if (!whose.has(key)) whose.set(key, { ref, name }); }
    const [first, ...others] = [...whose.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const o of others) foreign.push({ ref: o.ref, owner: o.name, named: [first.name], other: first.ref, asked: askedOf(o.ref) || askedOf(first.ref) });
  }
  // What a named record belongs to is named too, and what a named customer or supplier holds.
  const up = new Set(), all = new Set();
  const goUp = (k) => { if (up.has(k)) return; up.add(k); for (const o of nodes.get(k).owners) goUp(o); };
  const goDown = (k) => { if (all.has(k)) return; all.add(k); for (const c of nodes.get(k).children) goDown(c); };
  for (const k of direct) goUp(k);
  for (const k of up) goDown(k);
  const said = new Set();
  // The agent's question is not the owner's writing: what it writes that no record holds is not theirs to explain.
  const theirs = (u) => !questions.some(([from, to]) => u.at >= from && u.at < to);
  return {
    named: all, ambiguous, foreign,
    unmatched: unmatched.filter(theirs).sort((a, b) => a.at - b.at).map((u) => u.name.replace(/\s+/g, " ").trim()).filter((n) => n && !said.has(n) && said.add(n)),
    // A task that writes a reference or a name, held by a record or not, is about it: never about the latest records.
    any: list.length > 0 || firm.size > 0 || shaped || unmatched.length > 0,
  };
}

const NOT_SENT = "Not sent (code chose what this call is given):";
const FOREIGN = "Another customer's record (the task names one customer and writes a reference that is another's):";
const TWO_CUSTOMERS = "Two customers' records (the task names no customer and writes references that belong to two):";
const ASK_FIRST = "ask the owner which customer was meant before acting on it", ASKED = "the owner has answered your question about it";
const cutName = (v) => String(v).replace(/\s+/g, " ").trim().slice(0, 120);
const MORE_CHARS = 300;

/**
 * Chooses what a call sends.
 *
 * @param {object} input
 * @param {string} input.text  what the task says: its title, its description, the owner's words, the other teams'
 * @param {string} [input.found] what the task's steps were given and returned: brings a record only by an id it holds
 * @param {Array<[number, number]>} [input.answers] where in `text` the owner's answers stand
 * @param {Array<[number, number]>} [input.questions] where in `text` the agent's questions stand
 * @param {boolean} [input.answered] the owner has answered in this task: the latest records are not sent in place
 *   of what they answered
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
export function selectContext({ text = "", found: results = "", answers = [], questions = [], answered = false, blocks = [], budget = CONTEXT_CHARS, reserve = 0 } = {}) {
  // An address's words are not the task's: "bernard" in x.bernard@orange.fr names no one and shares nothing (review 34).
  const plain = addressesOf(text).masked;
  const said = ` ${words(plain).join(" ")} `, terms = termsOf(plain);
  const graph = graphOf(blocks), { nodes, entityOf, rootOf } = graph;
  const found = namedBy(text, graph, blocks.flatMap((b) => (b.items || []).filter((i) => !entityOf.has(i)).flatMap((i) => (i.subjects || []).flatMap(needles))), { found: results, answers, questions });
  const generic = (item) => !entityOf.has(item) && (item.subjects || []).some((s) => spoken(said, s));
  const named = (item) => (entityOf.has(item) ? found.named.has(entityOf.get(item)) : generic(item));
  const entityKey = (item) => entityOf.get(item) ?? (item.subjects?.length ? `~${fold(item.subjects[0])}` : `#${item.id}`);
  // The names a note or a thread may speak of: every entity the task names.
  const names = [...found.named].flatMap((k) => { const n = nodes.get(k); return n.kind === "workOrder" ? [words(n.name).join(" ")] : SHARED.has(n.kind) ? [words(n.name).join(" ")] : n.needles; })
    .concat(blocks.flatMap((b) => (b.items || []).filter(generic).flatMap((i) => (i.subjects || []).flatMap(needles))));
  // Review 37: once the owner has answered in the task, it is about what they answered, read as a name or not
  // ("dupond", in small letters): the latest records of every customer are no longer sent in its place.
  const nothingNamed = !answered && !found.any && !blocks.some((b) => (b.items || []).some(generic));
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
  const ambiguousLines = [
    ...found.ambiguous.map((a) => `- ${a.name}: ${a.count} matches (${a.kinds.join(", ")}), not sent`),
    // Review 34: a reference or a name no record holds. Nothing is sent in its place; the model asks the owner.
    ...found.unmatched.slice(0, 10).map((name) => `- ${name.slice(0, 120)}: no matching record`),
  ];
  // Review 37, item 11: a reference that is another customer's than the one the task names, said with both names.
  // Review 49: and references of two customers in a task that names none, each said with the other.
  const foreign = found.foreign.slice(0, 10).map((f) => ({ ref: cutName(f.ref), owner: cutName(f.owner), named: f.named.slice(0, 4).map(cutName), ...(f.other ? { other: cutName(f.other) } : {}), asked: f.asked }));
  const foreignHead = foreign.some((f) => f.other) ? TWO_CUSTOMERS : FOREIGN;
  const foreignLines = foreign.map((f) => `- ${f.ref} belongs to ${f.owner}${f.other ? ` and ${f.other} belongs to ${f.named.join(" or ")}, and the task names no customer` : `, not ${f.named.join(" or ")}`}: ${f.asked ? ASKED : ASK_FIRST}`);
  const entitiesKept = new Set(kept.filter((p) => p.why === "named" && entityOf.has(p.item)).map((p) => rootOf(entityOf.get(p.item))));
  const noteRoom = (ambiguousLines.length || entitiesKept.size > 1 ? NOT_SENT.length + 3 : 0) + ambiguousLines.reduce((n, l) => n + l.length + 1, 0) + (entitiesKept.size > 1 ? MORE_CHARS + 1 : 0)
    + (foreignLines.length ? foreignHead.length + 3 : 0) + foreignLines.reduce((n, l) => n + l.length + 1, 0);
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
  if (foreignLines.length) parts.push([foreignHead, ...foreignLines].join("\n"));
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
    dropped, chars: out.length, offered, foreign,
    unsent: { ambiguous: found.ambiguous, unmatched: found.unmatched, more: more && { count: more.count, kind: more.kind, names: more.names } },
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
  // What the call could not send: names that match more than one record, references and names no record holds, and
  // entities none of whose records fit.
  const unsent = selection.unsent && (selection.unsent.ambiguous?.length || selection.unsent.unmatched?.length || selection.unsent.more) ? {
    ambiguous: (selection.unsent.ambiguous || []).slice(0, 10).map((a) => ({ name: cut(a.name, 120), count: a.count, kinds: a.kinds.slice(0, 6) })),
    unmatched: selection.unsent.unmatched?.length ? selection.unsent.unmatched.slice(0, 10).map((name) => cut(name, 120)) : undefined,
    more: selection.unsent.more ? { count: selection.unsent.more.count, kind: selection.unsent.more.kind, names: selection.unsent.more.names.slice(0, 20).map((n) => cut(n, 120)) } : undefined,
  } : undefined;
  // Stored as JSON on the step: a field an item does not have is left out, not written empty.
  // Review 15, S10: every other part of the call, named by its source (src/services/company/callParts.js), and the
  // call's whole size. A list kept before carries neither: it shows the chosen context only, and says so.
  const whole = Array.isArray(parts) && Number.isFinite(Number(total)) ? { parts, chars: Number(total) } : { chars: selection.chars + instructions };
  // A reference that is another customer's than the one the task names (review 37): kept with both names, as sent.
  const foreign = selection.foreign?.length ? selection.foreign.slice(0, 10).map((f) => ({ ref: cut(f.ref, 120), owner: cut(f.owner, 120), named: (f.named || []).slice(0, 4).map((n) => cut(n, 120)), other: cut(f.other, 120), asked: Boolean(f.asked) })) : undefined;
  return JSON.parse(JSON.stringify({ call, at, ...whole, instructions, offered: selection.offered, items, more: Math.max(0, selection.sent.length - items.length), dropped: selection.dropped, unsent, foreign }));
}
