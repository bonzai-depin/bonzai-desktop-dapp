// A day a person typed is a calendar day where the sites are. A plan's due day and a contract's first and last days
// are kept as their midnight in UTC; read as instants, a plan due on the 15th was due from 20:00 on the 14th in
// Fort-de-France and only from 13:00 on the 15th in Auckland, and a contract ending on 1 February was counted
// among those ending in January. This fixture runs on a device set to Fort-de-France's clock (TZ, from the test).
import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as noticed from "../../../src/main/db/repos/gmaoNotices.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { dayStartIn } from "../../../src/shared/proposalDay.js";

get();
assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, "America/Martinique", "the fixture's device is on Fort-de-France's clock");
// The day itself: 15 January begins at 04:00 UTC in Fort-de-France and at 11:00 UTC on the 14th in Auckland.
const D15 = Date.UTC(2027, 0, 15);
assert.deepEqual([dayStartIn(D15, "America/Martinique"), dayStartIn(D15, "Pacific/Auckland"), dayStartIn(D15, "UTC"), dayStartIn(D15 + 9 * 3600000, "UTC"), Number.isNaN(dayStartIn(null))],
  [Date.UTC(2027, 0, 15, 4), Date.UTC(2027, 0, 14, 11), D15, D15, true]);
// The night the clocks change is still one day: Paris, 28 March 2027 begins at 23:00 UTC on the 27th.
assert.equal(dayStartIn(Date.UTC(2027, 2, 28), "Europe/Paris"), Date.UTC(2027, 2, 27, 23));

function team(id, zone) {
  companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, experience: { timezone: zone } });
  const client = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
  const site = gmao.saveSite(id, { name: "SITE", trigram: "SIT", clientId: client.id });
  gmao.saveAsset(id, { siteId: site.id, assetCode: "SPL-001", equipmentType: "split", technicalSection: "ST1", criticality: "P2" });
  gmao.savePlan(id, { name: "Visite split", technicalSection: "ST1", equipmentType: "split", periodicityMonths: 12, nextDueAt: D15 });
  return { client };
}
const due = (id, at) => gmao.snapshot(id, at).kpis.duePreventive;
const prepared = (id, horizon) => gmao.generatePreventive(id, Date.UTC(2027, 0, 1), horizon).generated;

// ── Fort-de-France: the 15th begins at 04:00 UTC ─────────────────────────────
const { client } = team("fdf", "America/Martinique");
// 14 January, 23:00 on site: the plan's day has not begun, though it has in UTC.
assert.deepEqual([due("fdf", Date.UTC(2027, 0, 15, 3)), due("fdf", Date.UTC(2027, 0, 15, 4))], [0, 1]);
// Preparing the visits to a horizon takes the plans whose day has begun on site by then, and no other.
assert.deepEqual([prepared("fdf", Date.UTC(2027, 0, 15, 3)), prepared("fdf", Date.UTC(2027, 0, 15, 4))], [0, 1]);
// The visit prepared keeps the day as it is kept everywhere, and the plan moves on by its period.
const made = gmao.snapshot("fdf", Date.UTC(2027, 0, 15, 4)).workOrders.find((w) => w.type === "preventive");
assert.deepEqual([made.preventiveDueAt, gmao.snapshot("fdf", Date.UTC(2027, 0, 15, 4)).plans[0].nextDueAt, prepared("fdf", Date.UTC(2027, 0, 15, 4))], [D15, Date.UTC(2028, 0, 15), 0]);

// ── Auckland: the 15th begins at 11:00 UTC on the 14th ───────────────────────
team("akl", "Pacific/Auckland");
assert.deepEqual([due("akl", Date.UTC(2027, 0, 14, 10, 59)), due("akl", Date.UTC(2027, 0, 14, 11))], [0, 1]);
assert.deepEqual([prepared("akl", Date.UTC(2027, 0, 14, 10, 59)), prepared("akl", Date.UTC(2027, 0, 14, 11))], [0, 1]);

// ── A period question reads a contract's days where the sites are ────────────
// As the contract's form keeps a day: its midnight in UTC.
const january = ops.saveServiceContract("fdf", { clientId: client.id, name: "Contrat janvier", endsAt: Date.UTC(2027, 0, 31) });
const february = ops.saveServiceContract("fdf", { clientId: client.id, name: "Contrat au 1er février", endsAt: Date.UTC(2027, 1, 1) });
const ending = (code, at) => noticed.ask("fdf", { query: { entity: "contracts", period: { field: "ends", code } }, now: at }).recordIds;
// Asked on 20 January: the one ending on 1 February is not among this month's.
assert.deepEqual(ending("this_month", Date.UTC(2027, 0, 20, 16)), [january.id]);
// Asked on 10 February: it ended this month, and the other last month.
assert.deepEqual([ending("this_month", Date.UTC(2027, 1, 10, 16)), ending("last_month", Date.UTC(2027, 1, 10, 16))], [[february.id], [january.id]]);
// Asked on its last day: it ends today.
assert.deepEqual([ending("today", Date.UTC(2027, 0, 31, 16)), ending("today", Date.UTC(2027, 1, 1, 16))], [[january.id], [february.id]]);
console.log("Site days passed");
