import copy from "./operations-copy.json" with { type: "json" };
import generated from "./generated-ui.json" with { type: "json" };
import locales from "./operations-locales.json" with { type: "json" };
import { reviewedCatalogOverrides } from "./reviewed-catalog.js";
import { holdText } from "./registerHold.js";
// Electron prefixes rejected IPC calls with implementation details. Localize
// known validation copy while leaving unrecognized provider evidence intact.
export function operationError(error, locale = 'en') {
  const message = String(error?.message || error || '').replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
  return operationText(message, locale);
}
const pluralRules = new Map();
/**
 * A catalog string agrees with a number through `[[name|one=…|other=…]]`: the form is chosen by the
 * language's own plural categories (Intl.PluralRules) for the value of `name`, and falls back to `other`.
 * The translation places the number itself, with `{name}`, wherever its language puts it.
 */
function plural(text, locale, params) {
  if (!text.includes("[[")) return text;
  return text.replace(/\[\[(\w+)\|([^\]]+)\]\]/g, (_, name, forms) => {
    const map = Object.fromEntries(forms.split("|").map((f) => [f.slice(0, f.indexOf("=")), f.slice(f.indexOf("=") + 1)]));
    const n = Number(params[name]);
    if (!pluralRules.has(locale)) { try { pluralRules.set(locale, new Intl.PluralRules(locale)); } catch { pluralRules.set(locale, new Intl.PluralRules("en")); } }
    return map[Number.isFinite(n) ? pluralRules.get(locale).select(n) : "other"] ?? map.other ?? "";
  });
}
// Explicit UI copy only. Never run this over business records or generated messages.
export function operationText(source, locale = "en", params = {}) {
  // A team waiting on the company register says which fact in its own words: said in the owner's language.
  const hold = holdText(source, locale);
  if (hold) return hold;
  const key = copy.keys[String(source).trim().replace(/\s+/g, " ")];
  const en = copy.en[key] ?? String(source);
  const text =
    locale === "fr"
      ? (copy.fr[key] ?? reviewedCatalogOverrides.fr?.[en] ?? generated.fr?.[en] ?? source)
      : locale === "en"
        ? (en ?? source)
        : locales[locale]?.[key] ||
          reviewedCatalogOverrides[locale]?.[en] ||
          generated[locale]?.[en] ||
          en ||
          source;
  return plural(String(text), locale, params).replace(
    /\{([^}]+)\}/g,
    (_, key) => params[key] ?? `{${key}}`,
  );
}
