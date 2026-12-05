/**
 * Every guided tour of a team: one for the navigation, one for each view a team can show.
 *
 * A view's tour is filed under the same key as its description (viewGuide.js). Its title is the
 * view's name and its intro is the view's description: that is the centred card shown when none
 * of its elements is on the page. Steps live in one file per group of views; each step's
 * `target` is a `data-tour` attribute in a component template (a test checks every one exists).
 */
import { operationText } from "../../../../i18n/operations.js";
import { VIEW_DESCRIPTIONS, DOMAIN_DESCRIPTION, descriptionKey } from "../viewGuide.js";
import maintenance from "./maintenance.js";
import business from "./business.js";
import workspace from "./workspace.js";
import team from "./team.js";

export const NAVIGATION_TOUR_ID = "navigation";
const navigation = {
  title: "La navigation",
  intro: "Comment passer d’une équipe à l’autre et d’un écran à l’autre, et où trouver ce qui vous attend.",
  steps: [
    { target: "toolbar", title: "Vos équipes", text: "Chaque équipe a son onglet : cliquez sur un nom pour en changer. À droite, créez une équipe ou importez un workflow exporté depuis BonzAI." },
    { target: "nav-work", title: "Le travail de l’équipe", text: "Ces onglets suivent une journée de travail, de gauche à droite." },
    { target: "view-approvals", title: "Ce qui attend votre décision", text: "Tout ce que l’équipe ne fait pas sans vous arrive ici. Le chiffre indique combien d’éléments vous attendent." },
    { target: "nav-help", title: "Aide et réglages", text: "« Bien démarrer » donne les premières étapes et la liste de toutes les visites guidées, à rejouer quand vous voulez." },
    // Only when the window is too narrow for every tab: the step is skipped otherwise.
    { target: "nav-more", title: "Le reste des vues", text: "Ce qui ne tient pas dans la largeur de la fenêtre est rangé dans « Plus ». Le chiffre additionne ce qui attend dans ces vues." },
    { target: "nav-team", title: "L’équipe derrière le travail", text: "Ce bandeau reste en bas de chaque écran : les membres, les tâches, l’activité, les outils et les réglages de l’équipe." },
    { target: "team-play", title: "Pause et lecture", text: "L’équipe ne travaille qu’en lecture. En pause, rien ne s’exécute : vous pouvez tout préparer puis la lancer." },
  ],
};
const gettingStarted = {
  steps: [
    { target: "getting-started-header", title: "Où vous en êtes", text: "Ce que l’équipe fait seule, ce qu’elle vous réserve, et le nombre d’étapes déjà réalisées, lu dans vos enregistrements." },
    { target: "getting-started-next", title: "La prochaine chose à faire", text: "Une seule action à la fois : ouvrez l’écran concerné, ou copiez la phrase à dire à l’équipe." },
    { target: "getting-started-path", title: "Votre parcours", text: "Les étapes pour mettre l’équipe au travail, dans l’ordre. Chacune indique si elle est faite." },
    { target: "getting-started-tours", title: "Les visites guidées", text: "Chaque écran de l’équipe a sa visite. Celles que vous avez vues sont marquées ; toutes se rejouent d’ici." },
  ],
};

/** Steps per view key. */
export const VIEW_TOURS = Object.freeze({ ...maintenance, ...business, ...workspace, ...team, "getting-started": gettingStarted });

/** The key a view's tour is filed under: its description's key, or "domain" for a blueprint queue. */
export const tourKey = (view) => (view?.domain ? "domain" : descriptionKey(view) || view?.value || "");

/** The tour of a view, in French sources: { id, title, intro, steps }. Null when the view has none. */
export function tourOf(id, view = null) {
  if (id === NAVIGATION_TOUR_ID) return { id, ...navigation };
  const steps = VIEW_TOURS[id]?.steps;
  if (!steps) return null;
  return { id, title: view?.label || "", intro: id === "domain" ? DOMAIN_DESCRIPTION : VIEW_DESCRIPTIONS[id] || "", steps };
}
/** The same tour in a person's language. */
export function localizedTour(tour, locale = "en") {
  const ui = (source) => (source ? operationText(source, locale) : "");
  return { ...tour, title: ui(tour.title), intro: ui(tour.intro), steps: tour.steps.map((step) => ({ ...step, title: ui(step.title), text: ui(step.text) })) };
}
/** Every tour a team offers, in the order of its navigation: the navigation first, then each view once. */
export function teamTours(views = []) {
  const out = [{ ...tourOf(NAVIGATION_TOUR_ID), view: null }], seen = new Set();
  for (const view of views) {
    const id = tourKey(view), tour = tourOf(id, view);
    if (!tour || (seen.has(id) && id !== "domain")) continue;
    seen.add(id);
    // Each blueprint queue is its own screen with the same tour: remembered per queue.
    out.push({ ...tour, id: id === "domain" ? `domain:${view.key}` : id, view });
  }
  return out;
}
/** What the engine's buttons say. */
export function tourLabels(locale = "en") {
  const ui = (source) => operationText(source, locale);
  return { previous: ui("Précédent"), next: ui("Suivant"), done: ui("Terminer"), close: ui("Fermer la visite"), step: ui("Étape {n} sur {total}"), stepOnly: ui("Étape {n}"), click: ui("Cliquez sur l’élément en surbrillance, ou sur Suivant.") };
}
