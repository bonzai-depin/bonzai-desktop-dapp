/**
 * Tasks an owner gives a maintenance team, over a company crowded with records, each with the records its
 * right answer needs. It measures TEAM_OUTCOMES standard 3: the context a call sends shrinks, and every
 * record a task needs is still sent.
 *
 * - `company()` builds the sources a call chooses from, as the app offers them (contextAssembly.js): the
 *   owner's rules, the company register, the maintenance workspace, the other teams and the recalled notes.
 * - `TASKS`: { text, needs: [item id] }. An id is `register:<subject>|<fact>`, `note:<n>`, `ot:<reference>`,
 *   `thread:<n>`, `rule:<kind>` or `directory`.
 * - `legacyContext(sources, text)` is what each turn of an agent task sent before code chose: the 60 register
 *   lines ranked by the task's words (frozen into the instructions, then again on every turn), the 20 latest
 *   interventions, the directory and the 30 latest threads, and 10 notes per memory by shared words.
 */
import { fold } from "../../src/shared/registerGuard.js";
import { FACT_WORDS } from "../../src/shared/contextSelection.js";

const DAY = 86400000, NOW = Date.UTC(2026, 11, 10, 9);
const date = (n) => new Date(NOW - n * DAY).toISOString().slice(0, 10);
const CUSTOMERS = ["Hôtel du Parc", "Garage May", "Dupont", "Martin", "Résidence Les Flamboyants", "Mairie du Lamentin", "Clinique Sainte-Marie", "Boulangerie Ho-Chi",
  "Lycée Schœlcher", "SCI Bellevue", "Pharmacie Centrale", "Hôtel Bakoua", "Restaurant Le Belem", "Cabinet Thésée", "Supermarché Royal", "Auto-École Pointe",
  "Banque des Îles", "Crèche Ti Moun", "Collège Lumina", "Résidence Océane", "Gîte Anse Noire", "Club Nautique", "Imprimerie Caraïbes", "Salle Atrium",
  "Laboratoire Bio-Sud", "Agence Mer Bleue", "Maison Rose", "Distillerie Neisson", "Hangar Lareinty", "Marché Couvert", "Office Notarial Joseph", "Cinéma Madiana",
  "Clinique du Bois", "Station Total Acajou", "Galerie 46", "Ébénisterie Labat", "Ferme Habitation Clément", "Hôtel Kalenda", "EHPAD Les Hibiscus", "Port de Plaisance"];
const SUPPLIERS = ["Clim Pro Antilles", "Froid Service", "Électro Caraïbes", "Daikin Distribution", "Raccords Martinique", "Outillage Sud", "Gaz Industriel", "Filtres et Cie", "Pompes Antilles", "Transports Lagrange"];
const TEAMS = ["Ventes", "Facturation", "Achats"];

const registerLine = (kind, subject, fact, value, team, record, at) => `- ${kind} ${subject} · ${fact}: "${value}" (${team}, ${record}, ${date(at)})`;
const fact = (kind, subject, fact_, value, team, record, at, extra = {}) => ({
  id: `register:${subject}|${fact_}`, label: `${subject} · ${fact_}`, subject, fact: fact_, status: "single", detail: value,
  subjects: [subject, ...(extra.subjects || [])], triggers: extra.triggers, subjectKey: extra.key || fold(subject),
  text: registerLine(kind, subject, fact_, value, team, record, at),
});

/** The sources of one company, as the app offers them to a call. */
export function company() {
  const register = [];
  CUSTOMERS.forEach((c, i) => {
    const slug = fold(c).replace(/[^a-z]+/g, "");
    register.push(
      fact("Customer", c, "address", `${10 + i} rue ${["Victor Hugo", "Schœlcher", "Lamartine", "Perrinon"][i % 4]}, 97200 Fort-de-France`, "Maintenance", "customer record", i),
      fact("Customer", c, "email", `contact@${slug}.example`, "Maintenance", "customer record", i),
      fact("Customer", c, "phone", `+596 696 ${String(100000 + i * 731).slice(0, 2)} ${String(10 + i).padStart(2, "0")} ${String(20 + i).padStart(2, "0")}`, "Ventes", "customer record", i + 1),
      fact("Customer", c, "contact", `${["M.", "Mme"][i % 2]} ${["Joseph", "Laurent", "Marie", "Rose", "Edmond"][i % 5]}`, "Ventes", "customer record", i + 2),
    );
    const site = `Bâtiment principal (${c})`;
    register.push(
      fact("Site", site, "address", `${10 + i} rue ${["Victor Hugo", "Schœlcher", "Lamartine", "Perrinon"][i % 4]}, 97200 Fort-de-France`, "Maintenance", "site record", i, { key: `${fold(c)}/batiment principal` }),
      fact("Site", site, "commune", "Fort-de-France", "Maintenance", "site record", i, { key: `${fold(c)}/batiment principal` }),
    );
    const contract = `Contrat d’entretien (${c})`;
    register.push(
      fact("Terms", contract, "ends", `2027-0${(i % 9) + 1}-30`, "Maintenance", "contract", 30 + i, { key: `${fold(c)}/contrat d entretien` }),
      fact("Terms", contract, "market_number", `M-2025-${String(i + 1).padStart(3, "0")}`, "Facturation", "contract", 40 + i, { key: `${fold(c)}/contrat d entretien` }),
    );
    if (i < 12) register.push(
      fact("Terms", `Facturation (${c})`, "cadence", ["monthly", "semiannual", "annual"][i % 3], "Facturation", "billing terms", 20 + i, { key: `billing:${fold(c)}/facturation` }),
      fact("Terms", `Facturation (${c})`, "channel", ["email", "portal"][i % 2], "Facturation", "billing terms", 20 + i, { key: `billing:${fold(c)}/facturation` }),
    );
  });
  SUPPLIERS.forEach((s, i) => {
    const slug = fold(s).replace(/[^a-z]+/g, "");
    register.push(fact("Supplier", s, "email", `commandes@${slug}.example`, "Achats", "supplier record", i), fact("Supplier", s, "phone", `+596 596 ${50 + i} ${60 + i} ${70 + i}`, "Achats", "supplier record", i));
  });
  const purchase = FACT_WORDS.approves.split(" ");
  register.push(fact("Who decides", "Mme Hoarau", "approves", "purchases_direction", "Achats", "purchasing rules", 9, { triggers: purchase, key: "achats:mme hoarau" }));
  register.push(fact("Who decides", "M. Valère", "deputy_for", "Mme Hoarau", "Achats", "purchasing rules", 9, { triggers: purchase, key: "achats:m valere" }));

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

  const STATUSES = ["assigned", "on_site", "completed", "triaged", "closed"];
  const interventions = Array.from({ length: 20 }, (_, n) => {
    const client = CUSTOMERS[(n * 3) % CUSTOMERS.length], reference = `OT-2026-${String(n + 1).padStart(5, "0")}`, status = STATUSES[n % 5];
    return { id: `ot:${reference}`, label: `${reference} · Entretien`, subjects: [client, `Bâtiment principal (${client})`, reference], closed: ["completed", "closed"].includes(status),
      text: `- Intervention ${JSON.stringify({ id: `wo-${n}`, reference, title: "Entretien climatisation", client, site: "Bâtiment principal", status })}` };
  });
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

/** The same sources as blocks, as contextAssembly.js gives them to the selection (rule words included). */
export function blocks(sources, { roleKey = "Operations", writes = true } = {}) {
  const RULE_WORDS = {
    task_stalled: ["tache", "taches", "task", "tasks", "bloque", "stalled", "avance", "progress"],
    followup_within: ["relance", "relancer", "follow", "suivi", "offre", "offer", "devis", "quote", "proposal", "proposition"],
    answer_within: ["repondre", "reponse", "answer", "reply", "demande", "request", "reclamation", "complaint", "plainte"],
  };
  return [
    { kind: "rules", header: "RULES", items: sources.rules.map((r) => ({ ...r, triggers: RULE_WORDS[r.rule] })) },
    { kind: "register", header: "COMPANY REGISTER", items: sources.register },
    { kind: "maintenance", header: "MAINTENANCE", footer: "(protocol)", whenNothingNamed: "keep", items: sources.interventions },
    { kind: "team", match: "terms", header: "OTHER TEAMS", footer: "(protocol)", items: [{ ...sources.directory, always: writes }, ...sources.threads.map((t) => ({ ...t, always: t.role === roleKey && !t.closed }))] },
    { kind: "notes", header: "NOTES", match: "terms", max: 12, items: sources.notes },
  ];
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
