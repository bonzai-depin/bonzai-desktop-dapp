/**
 * What the team's regulated outputs owe today, said by the owner's brief so that nobody has to open three blocks
 * to learn that something is due. It is read from the same standing those blocks show (maintenanceAttestation.js,
 * leakCheckBands.js): the two-year maintenance of each system of 4 to 70 kW, the attestation handed over within
 * fifteen days of a visit, and the leak check the plate's figures ask for. Each line names its equipment and the
 * record it comes from. Nothing here plans, sends or declares anything.
 *
 * Nothing is assumed either way:
 *  - an equipment whose power is not on record is not taken as inside the maintenance rule; where another record
 *    shows it holds refrigerant, the brief asks for the missing figure once, and otherwise it says nothing;
 *  - an equipment with no plate figure on record has no leak-check band: it is asked for, never passed for exempt;
 *  - an attestation is owed here only for a visit this team carried out through the product (its work order
 *    existed before it was completed). For a visit filed afterwards from an archive, the product cannot know what
 *    was handed over at the time: the block states it, the brief does not chase it.
 */
import { monthsLater, daysLater } from "./maintenanceAttestation.js";
import { leakBand } from "./leakCheckBands.js";

/** A maintenance falling due within this many days is said before it is late. */
export const MAINTENANCE_SOON_DAYS = 60;
/** The lines, in the order the brief says them. */
export const REGULATED_LINES = Object.freeze(["maintenance_overdue", "maintenance_due_soon", "maintenance_unrecorded", "attestations_to_prepare", "attestations_late", "leak_checks_overdue", "regulated_to_complete"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param rows the maintenance standing (maintenanceStanding), each `last` saying whether its visit was carried out
 *   through the product (`here`)
 * @param holders the equipment a record shows to hold refrigerant: `{ assetId, equipment, site, siteId, charge:
 *   { fluid, chargeKg, co2eTonnes, detection, sealed } | null, powerKw, lastCheck: "YYYY-MM-DD" | "" }`
 * @param open the preventive work orders still to carry out, `{ assetId, workOrderId, order }`
 * @param today "YYYY-MM-DD" on the sites' clock
 * @returns one list per line of REGULATED_LINES; each entry names its equipment and the block that shows it
 */
export function regulatedDue({ rows = [], holders = [], open = [], today = "" } = {}) {
  const due = Object.fromEntries(REGULATED_LINES.map((code) => [code, []]));
  if (!DAY.test(today)) return due;
  // The first open work order of an equipment, in the order given (the earliest day first).
  const planned = new Map();
  for (const o of open) if (o?.assetId && !planned.has(o.assetId)) planned.set(o.assetId, { workOrderId: o.workOrderId, order: o.order || "" });
  const named = (e) => ({ assetId: e.assetId, siteId: e.siteId || null, equipment: e.equipment || "", site: e.site || "" });
  const soon = daysLater(today, MAINTENANCE_SOON_DAYS);
  for (const r of rows) {
    if (r?.scope !== "in") continue;
    const order = planned.get(r.assetId) || null, visit = r.last ? { lastDate: r.last.date, lastOrder: r.last.order, dueDate: r.dueDate } : {};
    // Late stays said even with a work order open for it: it is late until the visit is done.
    if (r.last && today > r.dueDate) due.maintenance_overdue.push({ ...named(r), block: "attestations", ...visit, planned: order });
    // Not late yet, or never recorded: once a work order is open for it, the team has it in hand.
    else if (r.last && r.dueDate <= soon && !order) due.maintenance_due_soon.push({ ...named(r), block: "attestations", ...visit, planned: null });
    else if (!r.last && !order) due.maintenance_unrecorded.push({ ...named(r), block: "attestations", dueDate: soon, planned: null });
    if (r.last?.here && !r.prepared) due[today > r.attestBy ? "attestations_late" : "attestations_to_prepare"].push({ ...named(r), block: "attestations", lastDate: r.last.date, lastOrder: r.last.order, workOrderId: r.last.workOrderId, attestBy: r.attestBy });
  }
  const power = new Map(rows.map((r) => [r.assetId, r.scope]));
  for (const h of holders) {
    if (!h?.assetId) continue;
    const band = leakBand(h.charge || {}), needs = [];
    if (band.missing) needs.push("plate");
    // Its power is asked only here: a refrigerant circuit is what the maintenance rule may cover.
    if (power.get(h.assetId) === "unknown") needs.push("power");
    if (needs.length) due.regulated_to_complete.push({ ...named(h), block: needs[0] === "plate" ? "fluids" : "attestations", needs, missing: band.missing });
    if (!band.months) continue;
    const last = DAY.test(h.lastCheck || "") ? h.lastCheck : "", next = last ? monthsLater(last, band.months) : "";
    // None on record is said as such: the dossier cannot show the check the band asks for.
    if (!last || today > next) due.leak_checks_overdue.push({ ...named(h), block: "fluids", lastDate: last, dueDate: next, months: band.months, band: band.band });
  }
  const order = (a, b) => (a.dueDate || a.attestBy || "").localeCompare(b.dueDate || b.attestBy || "") || a.site.localeCompare(b.site) || a.equipment.localeCompare(b.equipment) || a.assetId.localeCompare(b.assetId);
  for (const code of REGULATED_LINES) due[code].sort(order);
  return due;
}
