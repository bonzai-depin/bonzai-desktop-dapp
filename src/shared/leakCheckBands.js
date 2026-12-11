/**
 * Where a piece of equipment stands against the leak-check thresholds of Regulation (EU) 2024/573, Article 5,
 * read on EUR-Lex (Official Journal text) on 11 December 2026:
 *  - 5(1): equipment holding 5 tonnes of CO2 equivalent or more of the gases of Annex I, or 1 kg or more of the
 *    gases of Section 1 of Annex II, is checked for leaks. Hermetically sealed equipment labelled as such is not,
 *    under 10 tonnes of CO2 equivalent or under 2 kg.
 *  - 5(6): at least every 12 months under 50 t or 10 kg, every 6 months under 500 t or 100 kg, every 3 months from
 *    there; twice as long where a leakage detection system is installed.
 *
 * Nothing is computed from a table of warming potentials: the tonnage is the one printed on the equipment's plate,
 * entered by the owner. So an equipment with no tonnage (or, for an Annex II gas, no charge) on record has no band,
 * and says which figure is missing: it is never placed under the threshold for want of a number.
 */
import { fluidName } from "./cerfa15497.js";

/** The gases of Annex II, Section 1 (unsaturated hydro(chloro)fluorocarbons), by the number after "R-". */
export const ANNEX_II_SECTION_1 = Object.freeze(["1132", "1132A", "1224YD", "1233XF", "1233ZD", "1234YF", "1234ZE", "1336MZZ"]);
/** The bands, lowest first: [name, from (t CO2e), from (kg, Annex II), months between checks]. "below" asks none. */
export const LEAK_BANDS = Object.freeze([["below", 0, 0, null], ["a", 5, 1, 12], ["b", 50, 10, 6], ["c", 500, 100, 3]]);
const amount = (v) => { const n = typeof v === "string" ? Number(v.trim().replace(",", ".")) : v; return v === "" || v == null || !Number.isFinite(n) || n < 0 ? null : n; };

/** What the owner recorded from the plate, cleaned: `{ fluid, chargeKg, co2eTonnes, detection, sealed }`. */
export function normalizeCharge(input = {}) {
  for (const [key, label] of [["chargeKg", "charge"], ["co2eTonnes", "tonnage"]]) if (input[key] != null && String(input[key]).trim() !== "" && amount(input[key]) === null) throw new Error(`The ${label} is a number, zero or more.`);
  return { fluid: String(input.fluid ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 40), chargeKg: amount(input.chargeKg), co2eTonnes: amount(input.co2eTonnes), detection: input.detection === true, sealed: input.sealed === true };
}

/**
 * @returns `{ basis: "co2e" | "kg", band: "below" | "a" | "b" | "c" | null, months, missing: "co2e" | "kg" | null }`.
 *   `months` is the longest time between two checks (null where none is asked or no band is known).
 */
export function leakBand(charge = {}) {
  const c = normalizeCharge(charge), basis = ANNEX_II_SECTION_1.includes(fluidName(c.fluid)) ? "kg" : "co2e";
  const value = basis === "kg" ? c.chargeKg : c.co2eTonnes;
  if (value === null) return { basis, band: null, months: null, missing: basis };
  const at = basis === "kg" ? 2 : 1;
  let [band, , , months] = LEAK_BANDS.findLast((b) => value >= b[at]);
  // Sealed and labelled: not checked under 10 t CO2e or 2 kg, which lies inside the first band.
  if (c.sealed && band === "a" && value < (basis === "kg" ? 2 : 10)) [band, months] = ["below", null];
  return { basis, band, months: months && c.detection ? months * 2 : months, missing: null };
}
