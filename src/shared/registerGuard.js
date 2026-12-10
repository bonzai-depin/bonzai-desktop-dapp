/**
 * Whether an action carries a value of the company register that no action may use: a value of a disputed
 * fact, or one the owner did not choose. Read by code before an action runs, so a team waits for the owner's
 * choice instead of writing, sending or proposing either value. Shared by the main process (the register) and
 * the renderer (the gate before every action).
 */

/** The same name whatever its capitals, accents and spacing: "HÔTEL DU PARC" is "Hôtel du Parc". */
export const fold = (value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
export const PHONE_FACTS = new Set(["phone", "whatsapp", "emergency_phone"]);

// Calling codes by country, for a number written the national way. The French plan covers the overseas
// departments, told apart by their first digits: "0696 12 34 56" is a Martinique mobile, "+596 696 12 34 56".
const CODES = { FR: "33", MQ: "596", GP: "590", GF: "594", RE: "262", YT: "262", BE: "32", CH: "41", LU: "352", MC: "377", ES: "34", PT: "351", IT: "39", DE: "49", NL: "31", GB: "44", IE: "353", US: "1", CA: "1" };
const FRENCH = ["596", "590", "594", "262", "33"];
const OVERSEAS = [[/^(?:596|696|697)/, "596"], [/^(?:590|690|691)/, "590"], [/^(?:594|694)/, "594"], [/^(?:262|263|692|693|269|639)/, "262"]];
const french = (nsn) => `+${(OVERSEAS.find(([re]) => re.test(nsn)) || [, "33"])[1]}${nsn}`;

/**
 * A phone number in E.164 ("+596696123456"), whether its record writes it the international way or the national
 * way of the team's country. A French number is read on the French plan whatever prefix it was written with, so
 * "+33 6 96 12 34 56", "+596 696 12 34 56" and "0696 12 34 56" are one line. Null when it is not a number.
 */
export function e164(value, country = "FR") {
  const text = String(value ?? "").trim();
  const digits = text.replace(/\D/g, "");
  if (digits.length < 6) return null;
  if (/^(?:\+|00)/.test(text)) {
    const international = text.startsWith("+") ? digits : digits.slice(2);
    const code = FRENCH.find((c) => international.startsWith(c) && international.length === c.length + 9);
    return code ? french(international.slice(code.length)) : `+${international}`;
  }
  const code = CODES[country] || CODES.FR;
  if (FRENCH.includes(code)) return /^0\d{9}$/.test(digits) ? french(digits.slice(1)) : `+${code}${digits}`;
  if (code === "1") return `+1${digits.slice(-10)}`;
  // Italy keeps its leading zero; Spain and Portugal have none to drop.
  if (["39", "34", "351"].includes(code)) return `+${code}${digits}`;
  return `+${code}${digits.replace(/^0/, "")}`;
}

// The words a street is written short with, as La Poste and the English-speaking post write them (review 14):
// "12 bd des Palmiers" is "12 boulevard des Palmiers". "st" is left as written: saint in French, street in English.
const ABBREVIATIONS = Object.freeze({
  bd: "boulevard", bld: "boulevard", blvd: "boulevard", boul: "boulevard", bvd: "boulevard", av: "avenue", ave: "avenue",
  r: "rue", ch: "chemin", chem: "chemin", pl: "place", imp: "impasse", rte: "route", sq: "square", fg: "faubourg",
  fbg: "faubourg", crs: "cours", rd: "road", ln: "lane",
});
const words = (value) => fold(value).replace(/[.,;:'’"«»()/-]/g, " ").replace(/\s+/g, " ").trim();
const street = (value) => words(value).split(" ").map((w) => ABBREVIATIONS[w] || w).join(" ");

/**
 * What a value says, for comparing: an email in any case but with its accents (josé@ is not jose@: review 14), a
 * phone as its E.164 line in the country of the team whose record holds it, an address without its commas and with
 * its street words written out.
 */
export function norm(fact, value, country = "FR") {
  if (fact === "email") return String(value ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, "");
  if (PHONE_FACTS.has(fact)) return e164(value, country) || fold(value).replace(/[^\d+]/g, "");
  return fact === "address" ? street(value) : words(value);
}

/**
 * What a value said for comparing before review 14's LOWs: an email without its accents, an address with its street
 * words as written. An answer the owner gave then still holds among the very same values.
 */
export function normBefore(fact, value, country = "FR") {
  if (fact === "email") return fold(value);
  return fact === "address" ? words(value) : norm(fact, value, country);
}

/**
 * Two addresses that agree although written apart: one holds the other whole, as "12 rue des Palmiers" and "12 rue des
 * Palmiers, 97200 Fort-de-France" (with or without its postcode and town). The shorter must still name a street, a
 * number and a word, so a town alone agrees with no address. Both as `norm` gives them.
 */
export function within(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short === long || (/\d/.test(short) && /\p{L}{3,}/u.test(short) && ` ${long} `.includes(` ${short} `));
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
  // An address is looked for with its street words written out on both sides: "12 bd des Palmiers" carries "12
  // boulevard des Palmiers". An email is looked for without accents on both sides: holding more is the safe side.
  const plain = texts.map((t) => ` ${words(t)} `), streets = texts.map((t) => ` ${street(t)} `);
  for (const g of guarded) {
    const fact = g.fact;
    if (fact === "email") { const v = fold(g.value); if (v.length >= 5 && emails.includes(v)) return g; continue; }
    if (PHONE_FACTS.has(fact)) { const v = line(g.value); if (v.length >= 6 && phones.includes(v)) return g; continue; }
    const haystack = fact === "address" ? streets : plain;
    if (needles(fact, g.value).some((v) => haystack.some((w) => w.includes(` ${v} `)))) return g;
  }
  return null;
}

const A_KIND = { customer: "a customer", site: "a site", person: "a person", supplier: "a supplier", term: "a contract", decider: "a person who decides" };
const DISPUTED = (what) => `Waiting for the owner: ${what} is disputed, waiting for the owner. The records disagree on it; no action, draft or proposal uses any of its values until the owner chooses.`;
const ANSWERED = (what) => `Waiting: the owner chose a value for ${what}, and this action carries another one. Correct the action or the record first.`;
/** When the register cannot be read, nothing is cleared: the action waits, as an approval queue that cannot be read grants nothing. */
export const UNREAD = "Waiting: the company register could not be read. Try again when the local database is ready.";

/**
 * Why the team waits, in the words of the step's error. That error goes into the team's next model call, which may
 * leave the device: it names the fact and says the team waits for the owner, never a value. The values are on the
 * owner's screen (the register and the brief), where they choose. `hidden`: the fact holds a value of a records team
 * whose requests stay on this device, and the reader's may leave: its subject is not named either. The owner reads
 * the same reason in their own language (holdOf, then src/i18n/registerHold.js).
 */
export function waitReason(g) {
  const what = `the ${g.fact} of ${g.hidden ? A_KIND[g.kind] || "a record" : g.subject}`;
  return g.status === "answered" ? ANSWERED(what) : DISPUTED(what);
}

// The reasons above as patterns, built from the same sentences so the two cannot drift apart.
const pattern = (sentence) => new RegExp(`^${sentence("\u0000").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("\u0000", "the ([a-z_]+) of (.+?)")}$`);
const HELD = [["disputed", pattern(DISPUTED)], ["answered", pattern(ANSWERED)]];
const KIND_OF = Object.fromEntries([...Object.entries(A_KIND).map(([k, v]) => [v, k]), ["a record", ""]]);

/**
 * The hold a reason states, for the owner's screen to say in their language: its status ("disputed", "answered" or
 * "unread"), the fact, and the subject, or the kind of record when the subject was not named. Null for any other
 * message.
 */
export function holdOf(message) {
  const text = String(message ?? "").trim();
  if (text === UNREAD) return { status: "unread" };
  for (const [status, re] of HELD) {
    const m = text.match(re);
    if (m) return Object.hasOwn(KIND_OF, m[2]) ? { status, fact: m[1], kind: KIND_OF[m[2]] } : { status, fact: m[1], subject: m[2] };
  }
  return null;
}
