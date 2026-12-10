/**
 * Tasks an owner gives a maintenance team, over a company crowded with records, each with the records its
 * right answer needs. It measures TEAM_OUTCOMES standard 3: the context a call sends shrinks, and every
 * record a task needs is still sent.
 *
 * - `company()` builds the sources a call chooses from, as the app offers them (contextAssembly.js): the
 *   owner's rules, the company register, the maintenance workspace, the other teams and the recalled notes.
 *   The register's facts are as the main process gives them, and the work orders as the maintenance search
 *   returns them: `blocks()` turns them into items through the app's own registerBlock and
 *   companyMaintenanceBlock (review 15), so what is measured is what a call is given.
 * - `company({ crowded: true })` adds the records review 15 found sent to the wrong task: a supplier's contact
 *   named like a customer, a site only one customer has, an order number, a phone and an email a task quotes.
 *   `REVIEW_TASKS` are its 21 tasks, each with the records it needs and the customers whose records it may get.
 * - `TASKS`: { text, needs: [item id] }. An id is `register:<subject>|<fact>`, `note:<n>`, `ot:<reference>`,
 *   `thread:<n>`, `rule:<kind>` or `directory`.
 * - `legacyContext(sources, text)` is what each turn of an agent task sent before code chose: the 60 register
 *   lines ranked by the task's words (frozen into the instructions, then again on every turn), the 20 latest
 *   interventions, the directory and the 30 latest threads, and 10 notes per memory by shared words.
 */
import { fold } from "../../src/shared/registerGuard.js";
import { RULE_WORDS } from "../../src/shared/contextSelection.js";
import { registerBlock } from "../../src/services/company/companyRegister.js";
import { companyMaintenanceBlock } from "../../src/services/company/gmao.js";

const DAY = 86400000, NOW = Date.UTC(2026, 11, 10, 9);
const date = (n) => new Date(NOW - n * DAY).toISOString().slice(0, 10);
const CUSTOMERS = ["Hôtel du Parc", "Garage May", "Dupont", "Martin", "Résidence Les Flamboyants", "Mairie du Lamentin", "Clinique Sainte-Marie", "Boulangerie Ho-Chi",
  "Lycée Schœlcher", "SCI Bellevue", "Pharmacie Centrale", "Hôtel Bakoua", "Restaurant Le Belem", "Cabinet Thésée", "Supermarché Royal", "Auto-École Pointe",
  "Banque des Îles", "Crèche Ti Moun", "Collège Lumina", "Résidence Océane", "Gîte Anse Noire", "Club Nautique", "Imprimerie Caraïbes", "Salle Atrium",
  "Laboratoire Bio-Sud", "Agence Mer Bleue", "Maison Rose", "Distillerie Neisson", "Hangar Lareinty", "Marché Couvert", "Office Notarial Joseph", "Cinéma Madiana",
  "Clinique du Bois", "Station Total Acajou", "Galerie 46", "Ébénisterie Labat", "Ferme Habitation Clément", "Hôtel Kalenda", "EHPAD Les Hibiscus", "Port de Plaisance"];
const SUPPLIERS = ["Clim Pro Antilles", "Froid Service", "Électro Caraïbes", "Daikin Distribution", "Raccords Martinique", "Outillage Sud", "Gaz Industriel", "Filtres et Cie", "Pompes Antilles", "Transports Lagrange"];
const TEAMS = ["Ventes", "Facturation", "Achats"];

// A register fact as the main process gives it to a call (repos/companyRegister.js promptLines), with the key
// the old context ranked it by.
const KIND = { customer: "Customer", site: "Site", person: "Person", supplier: "Supplier", term: "Terms", decider: "Decides" };
const registerLine = (kind, subject, fact, value, team, record, at) => `- ${KIND[kind]} ${subject} · ${fact}: "${value}" (${team}, ${record}, ${date(at)})`;
const fact = (kind, subject, fact_, value, team, record, at, extra = {}) => ({
  id: `register:${subject}|${fact_}`, kind, subject, fact: fact_, status: "single", values: [value], at: NOW - at * DAY, detail: value,
  subjectKey: extra.key || fold(subject), text: registerLine(kind, subject, fact_, value, team, record, at),
});

/** The sources of one company, as the app offers them to a call. */
export function company({ crowded = false } = {}) {
  const register = [];
  CUSTOMERS.forEach((c, i) => {
    const slug = fold(c).replace(/[^a-z]+/g, "");
    register.push(
      fact("customer", c, "address", `${10 + i} rue ${["Victor Hugo", "Schœlcher", "Lamartine", "Perrinon"][i % 4]}, 97200 Fort-de-France`, "Maintenance", "customer record", i),
      fact("customer", c, "email", `contact@${slug}.example`, "Maintenance", "customer record", i),
      fact("customer", c, "phone", `+596 696 ${String(100000 + i * 731).slice(0, 2)} ${String(10 + i).padStart(2, "0")} ${String(20 + i).padStart(2, "0")}`, "Ventes", "customer record", i + 1),
      fact("customer", c, "contact", `${["M.", "Mme"][i % 2]} ${["Joseph", "Laurent", "Marie", "Rose", "Edmond"][i % 5]}`, "Ventes", "customer record", i + 2),
    );
    const site = `Bâtiment principal (${c})`;
    register.push(
      fact("site", site, "address", `${10 + i} rue ${["Victor Hugo", "Schœlcher", "Lamartine", "Perrinon"][i % 4]}, 97200 Fort-de-France`, "Maintenance", "site record", i, { key: `${fold(c)}/batiment principal` }),
      fact("site", site, "commune", "Fort-de-France", "Maintenance", "site record", i, { key: `${fold(c)}/batiment principal` }),
    );
    const contract = `Contrat d’entretien (${c})`;
    register.push(
      fact("term", contract, "ends", `2027-0${(i % 9) + 1}-30`, "Maintenance", "contract", 30 + i, { key: `${fold(c)}/contrat d entretien` }),
      fact("term", contract, "market_number", `M-2025-${String(i + 1).padStart(3, "0")}`, "Facturation", "contract", 40 + i, { key: `${fold(c)}/contrat d entretien` }),
    );
    if (i < 12) register.push(
      fact("term", `Facturation (${c})`, "cadence", ["monthly", "semiannual", "annual"][i % 3], "Facturation", "billing terms", 20 + i, { key: `billing:${fold(c)}/facturation` }),
      fact("term", `Facturation (${c})`, "channel", ["email", "portal"][i % 2], "Facturation", "billing terms", 20 + i, { key: `billing:${fold(c)}/facturation` }),
    );
  });
  SUPPLIERS.forEach((s, i) => {
    const slug = fold(s).replace(/[^a-z]+/g, "");
    register.push(fact("supplier", s, "email", `commandes@${slug}.example`, "Achats", "supplier record", i), fact("supplier", s, "phone", `+596 596 ${50 + i} ${60 + i} ${70 + i}`, "Achats", "supplier record", i));
  });
  register.push(fact("decider", "Mme Hoarau", "approves", "purchases_direction", "Achats", "purchasing rules", 9, { key: "achats:mme hoarau" }));
  register.push(fact("decider", "M. Valère", "deputy_for", "Mme Hoarau", "Achats", "purchasing rules", 9, { key: "achats:m valere" }));
  // Review 15: what its tasks were wrongly given. A contact of the supplier Froid Service named like the customer
  // Martin; a site only Martin has; contacts and references a task quotes.
  if (crowded) register.push(
    fact("person", "Martin", "contact_for", "Froid Service", "Achats", "supplier record", 3),
    fact("person", "Martin", "phone", "+596 696 99 99 99", "Achats", "supplier record", 3),
    fact("person", "M. Joseph", "contact_for", "Garage May", "Ventes", "customer record", 3),
    fact("customer", "Petit", "address", "3 rue Petit, Schoelcher", "Maintenance", "customer record", 4),
    fact("customer", "Petit", "email", "petit@petit.example", "Maintenance", "customer record", 4),
    fact("customer", "Roy", "email", "roy@roy.example", "Maintenance", "customer record", 4),
    fact("site", "Entrepôt Jarry (Martin)", "address", "ZI Jarry, Baie-Mahault", "Maintenance", "site record", 4, { key: "martin/entrepot jarry" }),
    fact("customer", "Bernard", "email", "j.bernard@orange.fr", "Maintenance", "customer record", 4),
    fact("customer", "Bernard", "phone", "0696 11 22 33", "Maintenance", "customer record", 4),
    fact("customer", "Rose", "email", "rose@rose.example", "Maintenance", "customer record", 4),
  );

  const NOTES = [
    "Hôtel du Parc : accès par le parking arrière, badge à demander à l’accueil.",
    "Dupont hésite entre deux devis de remplacement, il attend notre relance.",
    "Garage May préfère recevoir les rapports par e-mail, jamais par courrier.",
    "Martin : fuite récurrente sur l’entrepôt, prévoir un détecteur.",
    "La Mairie du Lamentin renouvelle ses marchés en mars, prévenir deux mois avant.",
    "Clinique Sainte-Marie : les factures passent par Chorus Pro avec le code service.",
    "Clim Pro Antilles livre sous 48 heures les compresseurs en stock.",
    "Résidence Les Flamboyants a déjà réclamé deux fois pour le bruit des groupes.",
    ...Array.from({ length: 22 }, (_, n) => `${["Le technicien", "L’équipe", "Le stagiaire", "Le fournisseur"][n % 4]} ${["a rangé le dépôt", "a commandé des gants", "a changé de véhicule", "a suivi la formation fluides", "a mis à jour le planning des congés", "a vérifié les extincteurs"][n % 6]} le ${date(n + 3)}.`),
  ];
  const notes = NOTES.map((text, n) => ({ id: `note:${n}`, label: date(n), detail: text, text: `- [note-${n}; ${date(n)}] ${text}`, terms: text }));

  // Work orders as gmao.searchWorkOrders returns them. Crowded, they are review 15's: six customers in turn, an order
  // number from a client, and Martin's at the site only Martin has.
  const STATUSES = ["assigned", "on_site", "completed", "triaged", "closed"];
  const interventions = Array.from({ length: 20 }, (_, n) => {
    const reference = `OT-2026-${String(n + 1).padStart(5, "0")}`;
    if (crowded) {
      const client = ["Hôtel du Parc", "Garage May", "Dupont", "Martin", "Bernard", "Petit"][n % 6];
      return { id: `ot:${reference}`, workOrderNumber: reference, clientOiNumber: n === 4 ? "BC-7781" : null, title: "Entretien climatisation", clientName: client,
        siteName: n % 6 === 3 ? "Entrepôt Jarry" : "Bâtiment principal", status: ["assigned", "on_site", "triaged"][n % 3], updatedAt: NOW - n * DAY };
    }
    return { id: `ot:${reference}`, workOrderNumber: reference, clientOiNumber: null, title: "Entretien climatisation", clientName: CUSTOMERS[(n * 3) % CUSTOMERS.length],
      siteName: "Bâtiment principal", status: STATUSES[n % 5], updatedAt: NOW - n * DAY };
  }).map((w) => ({ ...w, text: `- Intervention ${JSON.stringify({ id: w.id, reference: w.workOrderNumber, clientReference: w.clientOiNumber, title: w.title, client: w.clientName, site: w.siteName, status: w.status })}` }));
  const directory = { id: "directory", label: "Team directory", subjects: TEAMS, text: `TEAM DIRECTORY (IDs and staffed roles): ${JSON.stringify(TEAMS.map((t, i) => ({ id: `team-${i}`, name: t, roles: ["CEO", "Operations"] })))}` };
  const threads = Array.from({ length: 40 }, (_, n) => {
    const client = CUSTOMERS[(n * 7) % CUSTOMERS.length], to = TEAMS[n % 3];
    const subject = n === 3 ? "Facture Garage May" : n === 5 ? "Pièces pour OT-2026-00012" : `${["Devis", "Facture", "Pièces", "Question"][n % 4]} ${client}`;
    const taskStatus = n % 4 === 0 ? "done" : "in_progress";
    return { id: `thread:${n}`, label: subject, subjects: [subject], terms: subject, closed: taskStatus === "done", role: n % 6 === 0 ? "Operations" : "Dispatch",
      text: `- Conversation ${JSON.stringify({ id: `c-${n}`, subject, from: "Maintenance", to, role: "Operations", taskStatus })}` };
  });
  const rules = [
    { id: "rule:followup_within", rule: "followup_within", label: "Relancer une offre envoyée sous 5 jours", text: '- followup_within {"days":5}: "Relancer une offre envoyée sous 5 jours" (approved by Wilhem)' },
    { id: "rule:answer_within", rule: "answer_within", label: "Répondre à une réclamation sous 2 jours", text: '- answer_within {"days":2}: "Répondre à une réclamation sous 2 jours" (approved by Wilhem)' },
    { id: "rule:task_stalled", rule: "task_stalled", label: "Signaler une tâche bloquée depuis 7 jours", text: '- task_stalled {"days":7}: "Signaler une tâche bloquée depuis 7 jours" (approved by Wilhem)' },
  ];
  return { register, notes, interventions, directory, threads, rules };
}

/**
 * The same sources as blocks, as contextAssembly.js gives them to the selection: the register and the maintenance
 * workspace through the app's own registerBlock and companyMaintenanceBlock, over a bridge that returns these
 * records; the owner's rules with the app's rule words.
 */
export async function blocks(sources, { roleKey = "Operations", writes = true, text = "" } = {}) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, "window"), before = globalThis.window;
  globalThis.window = { electronAPI: { db: {
    team: { brief: async (_team, method) => (method === "registerPrompt" ? { items: sources.register, withheld: 0 } : null) },
    gmao: { searchWorkOrders: async () => ({ hasMore: false, results: sources.interventions }), getDossier: async () => null },
  } } };
  let register, maintenance;
  try { [register, maintenance] = await Promise.all([registerBlock("maintenance", text), companyMaintenanceBlock("maintenance", { directive: text })]); }
  finally { if (had) globalThis.window = before; else delete globalThis.window; }
  return [
    { kind: "rules", header: "RULES", items: sources.rules.map((r) => ({ ...r, triggers: RULE_WORDS[r.rule] })) },
    register,
    maintenance,
    { kind: "team", match: "terms", header: "OTHER TEAMS", footer: "(protocol)", items: [{ ...sources.directory, always: writes }, ...sources.threads.map((t) => ({ ...t, always: t.role === roleKey && !t.closed }))] },
    { kind: "notes", header: "NOTES", match: "terms", max: 12, items: sources.notes },
  ];
}

/** Whose record a sent item is: the customer of a site, a contract or an intervention, the one a contact answers for. */
export function ownerOf(item, sources) {
  if (item.kind === "maintenance") return sources.interventions.find((w) => w.id === item.id)?.clientName;
  const f = sources.register.find((x) => x.id === item.id && x.text === item.text) || sources.register.find((x) => x.id === item.id);
  if (!f) return undefined;
  const of = f.subject.match(/\(([^()]+)\)\s*$/);
  if (of) return of[1];
  if (f.kind === "person") return f.fact === "contact_for" ? f.values[0] : `person:${f.subject}`;
  return f.subject;
}

/** What each turn of an agent task sent before code chose its context, and which items that was. */
export function legacyContext(sources, text) {
  const asked = fold(text);
  const named = (f) => (asked && f.subjectKey.replace(/^[^:]*:/, "").split("/").some((k) => k.length > 2 && asked.includes(k)) ? 1 : 0);
  const register = [...sources.register].sort((a, b) => named(b) - named(a)).slice(0, 60);
  const terms = asked.split(/\W+/).filter((t) => t.length > 2);
  const notes = sources.notes.map((n) => ({ n, score: terms.reduce((s, t) => s + (fold(n.detail).includes(t) ? 1 : 0), 0) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 10).map((x) => x.n);
  const threads = sources.threads.slice(0, 30);
  const items = [...register, ...register, ...sources.interventions, sources.directory, ...threads, ...notes];
  const text_ = [
    "COMPANY REGISTER", ...register.map((f) => f.text), "MAINTENANCE", ...sources.interventions.map((i) => i.text), "(protocol)",
    "OTHER TEAMS", sources.directory.text, ...threads.map((t) => t.text), "(protocol)",
    "COMPANY REGISTER", ...register.map((f) => f.text), "NOTES", ...notes.map((n) => n.text),
  ].join("\n");
  return { text: text_, ids: new Set(items.map((i) => i.id)) };
}

export const TASKS = [
  { text: "Planifier la visite d’entretien annuelle à l’Hôtel du Parc", needs: ["register:Hôtel du Parc|address", "register:Bâtiment principal (Hôtel du Parc)|address", "note:0"] },
  { text: "Envoyer le rapport de l’intervention OT-2026-00007 à Garage May par e-mail", needs: ["register:Garage May|email", "ot:OT-2026-00007", "note:2"] },
  { text: "Commander deux compresseurs chez Clim Pro Antilles", needs: ["register:Clim Pro Antilles|email", "register:Mme Hoarau|approves", "note:6"] },
  { text: "Relancer Dupont sur le devis de remplacement", needs: ["register:Dupont|email", "register:Dupont|phone", "rule:followup_within", "note:1"] },
  { text: "Call Martin about the leak at their warehouse", needs: ["register:Martin|phone", "note:3"] },
  { text: "Vérifier la fin du contrat de la Mairie du Lamentin", needs: ["register:Contrat d’entretien (Mairie du Lamentin)|ends", "note:4"] },
  { text: "Préparer la facture de la Clinique Sainte-Marie", needs: ["register:Facturation (Clinique Sainte-Marie)|cadence", "register:Facturation (Clinique Sainte-Marie)|channel", "register:Contrat d’entretien (Clinique Sainte-Marie)|market_number", "note:5"] },
  { text: "Répondre à la réclamation de la Résidence Les Flamboyants", needs: ["register:Résidence Les Flamboyants|email", "rule:answer_within", "note:7"] },
  { text: "Ask the Facturation team where the invoice for Garage May stands", needs: ["directory", "thread:3", "register:Garage May|email"] },
  { text: "Transmettre à l’équipe Achats la demande de pièces pour OT-2026-00012", needs: ["directory", "ot:OT-2026-00012", "thread:5"] },
  { text: "Préparer le planning de la semaine prochaine", needs: ["ot:OT-2026-00001", "ot:OT-2026-00002", "ot:OT-2026-00004"] },
  { text: "Écrire à Port de Plaisance pour confirmer le passage de jeudi", needs: ["register:Port de Plaisance|email", "register:Bâtiment principal (Port de Plaisance)|address"] },
  { text: "Appeler l’EHPAD Les Hibiscus au sujet de la panne de la chambre froide", needs: ["register:EHPAD Les Hibiscus|phone"] },
  { text: "Signaler les tâches bloquées de la semaine", needs: ["rule:task_stalled"] },
];

/**
 * Review 15's tasks over `company({ crowded: true })`: what each needs, and whose records it may be given. Before,
 * 19 of 27 records were sent and 8 of 21 tasks got another customer's records.
 */
export const REVIEW_TASKS = [
  { text: "Envoyer le rapport de OT-2026-00007 au client", needs: ["register:Hôtel du Parc|email"], owners: ["Hôtel du Parc"] },
  { text: "Send the report for OT-2026-00004 to the customer", needs: ["register:Martin|email"], owners: ["Martin"] },
  { text: "Planifier la visite à l'Entrepôt Jarry", needs: ["register:Entrepôt Jarry (Martin)|address"], owners: ["Martin"] },
  { text: "Appeler le client du site Entrepôt Jarry", needs: ["register:Martin|phone"], owners: ["Martin"] },
  { text: "Rappeler Martin de Froid Service pour la livraison des pièces", needs: ["register:Martin|phone", "register:Froid Service|phone"], owners: ["Froid Service", "person:Martin"] },
  { text: "Call Martin at Froid Service about the parts delivery", needs: ["register:Froid Service|phone"], owners: ["Froid Service", "person:Martin"] },
  { text: "Écrire à j.bernard@orange.fr pour confirmer le rendez-vous", needs: ["register:Bernard|email"], owners: ["Bernard"] },
  { text: "Rappeler le 0696 11 22 33 au sujet du devis", needs: ["register:Bernard|phone", "rule:followup_within"], owners: ["Bernard"] },
  { text: "Un petit souci de clim au Garage May, prévoir une visite", needs: ["register:Garage May|address"], owners: ["Garage May"] },
  { text: "Appeler M. Joseph pour confirmer le passage", needs: ["register:M. Joseph|contact_for"], owners: ["Garage May"] },
  { text: "Joindre Joseph au sujet du Garage May", needs: ["register:Garage May|phone"], owners: ["Garage May"] },
  { text: "Appeler Joseph pour confirmer le passage", needs: ["register:M. Joseph|contact_for"], owners: ["Garage May"] },
  { text: "Relancer l'hôtel du parc sur l'offre", needs: ["register:Hôtel du Parc|email", "rule:followup_within"], owners: ["Hôtel du Parc"] },
  { text: "Relancer HOTEL DU PARC sur l'offre", needs: ["register:Hôtel du Parc|email", "rule:followup_within"], owners: ["Hôtel du Parc"] },
  { text: "Envoyer la facture du contrat M-2025-003", needs: ["register:Contrat d’entretien (Dupont)|market_number"], owners: ["Dupont"] },
  { text: "Vérifier ce contrat avant de répondre à Dupont", needs: ["register:Contrat d’entretien (Dupont)|ends", "rule:answer_within"], owners: ["Dupont"] },
  { text: "Écrire à Mme Rose de l'Hôtel du Parc", needs: ["register:Hôtel du Parc|email"], owners: ["Hôtel du Parc"] },
  { text: "The total is wrong on the Dupont invoice", needs: ["register:Contrat d’entretien (Dupont)|market_number"], owners: ["Dupont"] },
  { text: "Faire le point avec Roy sur la commande de filtres", needs: ["register:Roy|email", "register:Mme Hoarau|approves"], owners: ["Roy"] },
  { text: "Contacter le donneur d'ordre du bon BC-7781", needs: ["register:Bernard|email"], owners: ["Bernard"] },
  { text: "Préparer le bâtiment principal de Dupont pour la visite", needs: ["register:Bâtiment principal (Dupont)|address"], owners: ["Dupont"] },
];
