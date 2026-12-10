/**
 * Whether an action carries a value of the company register that no action may use: a value of a disputed
 * fact, or one the owner did not choose. Read by code before an action runs, so a team waits for the owner's
 * choice instead of writing, sending or proposing either value. Shared by the main process (the register) and
 * the renderer (the gate before every action).
 */

/** The same name whatever its capitals, accents and spacing: "HÔTEL DU PARC" is "Hôtel du Parc". */
export const fold = (value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
export const PHONE_FACTS = new Set(["phone", "whatsapp", "emergency_phone"]);
/** What a value says, for comparing: an email in any case, a phone without its spaces, an address without its commas. */
export function norm(fact, value) {
  const v = fold(value);
  if (fact === "email") return v;
  if (PHONE_FACTS.has(fact)) return v.replace(/[^\d+]/g, "");
  return v.replace(/[.,;:'’"«»()/-]/g, " ").replace(/\s+/g, " ").trim();
}
// The last nine digits name a line whatever its prefix: "+596 696 12 34 56" is "0696 12 34 56".
const line = (digits) => digits.replace(/\D/g, "").slice(-9);

/**
 * What of a value a text may carry: the whole of it, and for an address its street line, since a letter says
 * "12 rue des Palmiers" without the town. The street line is the first parts up to one with a number and a word.
 */
function needles(fact, value) {
  const whole = norm(fact, value), out = [whole];
  if (fact === "address") {
    let street = "";
    for (const part of String(value).split(/[,;\n]| - /)) {
      street = `${street} ${norm(fact, part)}`.trim();
      if (/\d/.test(street) && /[a-z]{3,}/.test(street)) break;
    }
    if (street.length >= 8 && street !== whole) out.push(street);
  }
  return out.filter((n) => n.length >= 4);
}

function strings(value, out = [], depth = 0) {
  if (depth > 8 || value == null) return out;
  if (typeof value === "string") out.push(value);
  else if (typeof value === "number") out.push(String(value));
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out, depth + 1));
  else if (typeof value === "object") Object.values(value).forEach((v) => strings(v, out, depth + 1));
  return out;
}

/** The first guarded value the action carries, with its fact; null when it carries none. */
export function carried(action, guarded = []) {
  if (!guarded.length) return null;
  const texts = strings(action);
  const emails = texts.map((t) => fold(t)).join("\n");
  const phones = texts.flatMap((t) => String(t).match(/\+?\d[\d\s.()-]{5,}\d/g) || []).map(line).filter((d) => d.length >= 6);
  const words = texts.map((t) => ` ${norm("text", t)} `);
  for (const g of guarded) {
    const fact = g.fact;
    if (fact === "email") { const v = fold(g.value); if (v.length >= 5 && emails.includes(v)) return g; continue; }
    if (PHONE_FACTS.has(fact)) { const v = line(g.value); if (v.length >= 6 && phones.includes(v)) return g; continue; }
    if (needles(fact, g.value).some((v) => words.some((w) => w.includes(` ${v} `)))) return g;
  }
  return null;
}

const A_KIND = { customer: "a customer", site: "a site", person: "a person", supplier: "a supplier", term: "a contract", decider: "a person who decides" };

/**
 * Why the team waits, in the words of the step's error. That error goes into the team's next model call, which may
 * leave the device: it names the fact and says the team waits for the owner, never a value. The values are on the
 * owner's screen (the register and the brief), where they choose. `hidden`: the fact holds a value of a records team
 * whose requests stay on this device, and the reader's may leave: its subject is not named either.
 */
export function waitReason(g) {
  const what = `the ${g.fact} of ${g.hidden ? A_KIND[g.kind] || "a record" : g.subject}`;
  if (g.status === "answered")
    return `Waiting: the owner chose a value for ${what}, and this action carries another one. Correct the action or the record first.`;
  return `Waiting for the owner: ${what} is disputed, waiting for the owner. The records disagree on it; no action, draft or proposal uses any of its values until the owner chooses.`;
}
