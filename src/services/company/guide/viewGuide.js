/**
 * What each view of a team is for, in the owner's words.
 *
 * One sentence per view key of `workspaceViews` and `maintenanceViews`: it is the tooltip of the
 * view's tab and the first card of its guided tour. A test fails when a view has none, so a new
 * view cannot ship without saying what it is for. Sentences are French sources of the operations
 * catalog, like the rest of the team screens.
 */
import { operationText } from "../../../i18n/operations.js";

export const VIEW_DESCRIPTIONS = Object.freeze({
  overview: "Ce qui demande votre attention aujourd’hui et ce que l’équipe a fait.",
  studio: "Lancez le workflow de l’équipe et suivez chaque étape jusqu’au résultat.",
  "getting-started": "Les premières étapes pour mettre l’équipe au travail, et les visites guidées de chaque écran.",
  grants: "Les dossiers d’aide : pièces à réunir, échéances et dépôts.",
  tenders: "Les appels d’offres publics suivis et les réponses en préparation.",
  sales: "Les clients, leurs demandes et les devis en cours.",
  command: "Écrivez à l’équipe : une demande, une question ou une consigne.",
  issues: "Toutes les tâches de l’équipe, avec leur état et leur responsable.",
  activity: "Ce que les agents font en ce moment et ce qu’ils ont fait, action par action.",
  approvals: "Tout ce qui attend votre décision : validations, documents importés à vérifier, messages à relire.",
  deliverables: "Ce que l’équipe a produit : documents, rapports et fichiers prêts à l’emploi.",
  org: "Les membres de l’équipe, leur rôle et ce qu’ils font.",
  mission: "La mission de l’équipe et les objectifs qu’elle poursuit.",
  register: "Ce que vos équipes savent de vos clients, sites, contacts, fournisseurs et conditions, chaque valeur avec son dossier et sa date.",
  connectors: "Les outils et services auxquels l’équipe a accès.",
  charter: "Le nom, les règles, les membres et les limites de l’équipe ; son export et sa suppression.",
  billing: "Devis, factures et paiements des clients.",
  purchasing: "Demandes d’achat, commandes et fournisseurs.",
  // Maintenance views
  today: "Les interventions du jour, les retards et ce qui demande une décision.",
  schedule: "Le calendrier des visites préventives et des interventions planifiées.",
  "work-orders": "Toutes les interventions, de la demande à la clôture.",
  clients: "Les clients, leurs sites, leurs équipements et leurs contrats.",
  parts: "Les pièces demandées pour les interventions, et leur commande.",
  "operations-settings": "Équipements, plans de maintenance, techniciens et règles de l’activité.",
  // The agent market is reached from the header, not from a tab.
  market: "Recrutez un agent pour un rôle de l’équipe, ou proposez le vôtre.",
});
/** A queue the team's blueprint adds (its own label): the tasks of one domain. */
export const DOMAIN_DESCRIPTION = "Les tâches de ce domaine, avec leur état et leur responsable.";

const BADGES = {
  approvals: "{count} élément(s) attendent votre validation",
  domain: "{count} tâche(s) ouverte(s) dans ce domaine",
};

/** The key a view's description is filed under (the row's "settings" tab is the operations settings). */
export const descriptionKey = (view) => (view?.key === "settings" && view.value === "gmao" ? "operations-settings" : view?.key === "settings" ? "charter" : view?.key);
export function viewDescription(view) {
  return VIEW_DESCRIPTIONS[descriptionKey(view)] || VIEW_DESCRIPTIONS[view?.value] || (view?.domain ? DOMAIN_DESCRIPTION : "");
}

/** The tooltip of a view's tab: its name, what it is for, and what its badge counts. */
export function viewTip(view, locale = "en") {
  const ui = (source, params) => operationText(source, locale, params);
  const description = viewDescription(view), badge = view?.badge ? BADGES[view.value === "approvals" ? "approvals" : "domain"] : "";
  return { name: ui(view?.label || ""), text: description ? ui(description) : "", badge: badge ? ui(badge, { count: view.badge }) : "" };
}
