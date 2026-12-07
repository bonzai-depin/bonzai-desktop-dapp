/**
 * The guided tours of the app's views outside the teams, one per view of scripts/guide/views.mjs
 * once that view is swept (the team tours stay in src/services/company/guide/tours/).
 *
 * A tour is three to six steps: what the screen is for, as the outcome it serves; the first thing to
 * do; where the result appears; what waits for the owner. A step's `target` is a `data-tour`
 * attribute in the view's own files, and a step whose element is not on the page is skipped by
 * design. Every word comes from src/i18n/guide.js: the tour's title is `guideTours.<id>.title`, a
 * step's are `guideTours.<id>.<key>Title` and `guideTours.<id>.<key>Text`. test/guide.test.mjs checks
 * the count of steps, that every anchor resolves inside its view, and the seven languages.
 */
export const APP_TOURS = Object.freeze({});

const keyOf = (id, step, part) => `guideTours.${id}.${step.key}${part}`;

/** Every catalog key a tour reads. */
export function tourKeys(id, tour = APP_TOURS[id]) {
  if (!tour) return [];
  return [`guideTours.${id}.title`, ...tour.steps.flatMap((step) => [keyOf(id, step, "Title"), keyOf(id, step, "Text")])];
}

/** The tour as the engine draws it (src/services/guide/tour.js), read in the current language. */
export function appTour(id, t) {
  const tour = APP_TOURS[id];
  if (!tour) return null;
  return { id, title: t(`guideTours.${id}.title`), steps: tour.steps.map((step) => ({ target: step.target, title: t(keyOf(id, step, "Title")), text: t(keyOf(id, step, "Text")), click: Boolean(step.click) })) };
}

/** The tour card's buttons and count. */
export function tourLabels(t) {
  return Object.fromEntries(["previous", "next", "done", "close", "step", "stepOnly", "click"].map((name) => [name, t(`guide.${name}`)]));
}
