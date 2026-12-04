/**
 * The name a company is known by outside the application.
 *
 * A team is named "business · template" when it is created ("Atelier Froid · Gestion de
 * maintenance assistée par ordinateur (GMAO)"): the second half is this application's own label
 * for the kind of team. A client or a technician knows the company, not the template, so pages and
 * documents that leave the application carry the first half only. A name the owner wrote with a
 * "·" of their own is kept whole: only a known template title is removed.
 */
import { TEMPLATE_PRESENTATION } from "../services/company/templateCatalog.js";
import { operationText } from "../i18n/operations.js";

const key = (text) => String(text || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const LOCALES = ["en", "fr", "zh", "ko", "ja", "es", "ru"];
let titles;
/** Every title a template is shown under, in the seven languages a team can be created in. */
function templateTitles() {
  if (titles) return titles;
  titles = new Set();
  for (const t of Object.values(TEMPLATE_PRESENTATION)) {
    for (const title of [t.title, t.frTitle]) {
      if (!title) continue;
      titles.add(key(title));
      for (const locale of LOCALES) titles.add(key(operationText(title, locale)));
    }
  }
  for (const generic of ["Team", "My workspace"]) for (const locale of LOCALES) titles.add(key(operationText(generic, locale)));
  return titles;
}

export function providerName(teamName) {
  const name = String(teamName || "").replace(/\s+/g, " ").trim();
  const at = name.lastIndexOf(" · ");
  if (at <= 0) return name;
  return templateTitles().has(key(name.slice(at + 3))) ? name.slice(0, at).trim() : name;
}
