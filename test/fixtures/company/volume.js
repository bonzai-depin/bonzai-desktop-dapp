import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as week from "../../../src/main/db/repos/gmaoWeek.js";
import * as actions from "../../../src/main/db/repos/gmaoActions.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as notices from "../../../src/main/db/repos/gmaoNotices.js";
import * as first from "../../../src/main/db/repos/gmaoFirstRun.js";
import { clientView } from "../../../src/main/db/repos/gmaoClientPortal.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { interventionProgress } from "../../../src/services/company/gmaoProcess.js";
import { makeCharter } from "../../../src/services/company/charter.js";

/**
 * A year of a maintenance company on one device: 12 clients, 40 sites, 320 machines, 1,000 work
 * orders with what was recorded on them. Everything is synthetic. Each screen a manager opens
 * every day must answer in the time of a click, and what it shows must not be cut short.
 *
 * The budgets are several times what a laptop measures, so only a real regression fails them.
 * VOLUME_REPORT=1 prints the measures, VOLUME_PROFILE=1 says where the proposed week spends its
 * time, VOLUME_ORDERS=5000 shows how each screen grows (budgets then do not apply).
 */
const { db } = get();
const id = "volume", HOUR = 3600000, DAY = 24 * HOUR, now = Date.UTC(2026, 10, 20, 9);
companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "paused", roles: { CEO: { companion: "a" }, MaintenancePlanner: { companion: "planner" } } });
// VOLUME_ORDERS=5000 shows how each screen grows; the budgets below are for the default.
const ORDERS = Number(process.env.VOLUME_ORDERS) || 1000;
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const TECHS = ["A. Martin", "B. Leroy", "C. Dubois", "D. Moreau", "E. Garcia", "F. Petit"];
const clients = Array.from({ length: 12 }, (_, i) => ops.saveClient(id, { name: `CLIENT ${String(i + 1).padStart(2, "0")}`, email: `contact@client${i + 1}.example` }));
const sites = Array.from({ length: 40 }, (_, i) => gmao.saveSite(id, { name: `SITE ${String(i + 1).padStart(3, "0")}`, trigram: `S${String(i + 1).padStart(2, "0")}`, clientId: clients[i % clients.length].id, coordinates: `${(48.5 + rnd(100) / 250).toFixed(4)}, ${(2 + rnd(100) / 200).toFixed(4)}` }));
const built = performance.now();
const assets = db.transaction(() => Array.from({ length: 320 }, (_, i) => gmao.saveAsset(id, { siteId: sites[i % sites.length].id, equipmentType: ["Groupe froid", "CTA", "Split", "Chaudière"][i % 4], brand: "Marque", modelReference: `MOD-${i % 25}`, serialNumber: `SN-${10000 + i}` })))();
const STATES = ["reported", "assigned", "acknowledged", "waiting_parts", "completed", "completed", "completed", "cancelled"];
const orders = db.transaction(() => Array.from({ length: ORDERS }, (_, i) => {
  const site = sites[rnd(sites.length)], w = gmao.createWorkOrder(id, { siteId: site.id, title: `Intervention ${i + 1} · ${["fuite", "bruit", "arrêt", "contrôle annuel"][i % 4]}`, type: i % 3 ? "corrective" : "preventive", ...(i % 3 ? {} : { scheduledAt: now + (1 + i % 30) * DAY }) });
  const state = STATES[rnd(STATES.length)], at = now - rnd(360) * DAY - rnd(24) * HOUR, planned = state === "reported" ? null : at + (2 + rnd(20)) * DAY;
  db.prepare("UPDATE gmao_work_orders SET status=?, reported_at=?, received_at=?, created_at=?, updated_at=?, scheduled_at=?, assignee_human=?, asset_id=?, completed_at=? WHERE id=?")
    .run(state, at, at, at, at, planned, state === "reported" ? null : TECHS[rnd(TECHS.length)], i % 2 ? assets[rnd(assets.length)].id : null, state === "completed" ? planned + 2 * HOUR : null, w.id);
  return { ...w, status: state, siteId: site.id };
}))();
db.transaction(() => {
  const add = db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,source_id,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,NULL,1,?,?)");
  orders.forEach((o, i) => {
    if (i % 2) add.run(`v-${i}`, id, o.id, o.siteId, "visit", JSON.stringify({ date: "2026-10-12", technician: TECHS[i % TECHS.length], workPerformed: "Contrôle des pressions, nettoyage des filtres", diagnosis: "RAS" }), now - i * 1000, now);
    if (i % 3 === 0) add.run(`e-${i}`, id, o.id, o.siteId, "equipment", JSON.stringify({ label: `Machine ${i}`, outcome: i % 9 === 0 ? "degraded" : "operational", finding: i % 9 === 0 ? "fault" : "no_fault", nextAction: i % 9 === 0 ? "Remplacer le compresseur" : "" }), now - i * 1000, now);
    if (i % 4 === 0) add.run(`p-${i}`, id, o.id, o.siteId, "part", JSON.stringify({ name: "Filtre", reference: `F-${i % 30}`, quantity: 1 + (i % 3), unit: "u" }), now - i * 1000, now);
    if (i % 10 === 0) add.run(`s-${i}`, id, o.id, o.siteId, "signature", JSON.stringify({ role: "site_representative", status: "present", name: "R. Site", date: "2026-10-12" }), now - i * 1000, now);
  });
})();
automation.savePolicy(id, { rule: "acknowledge_within", params: { hours: 4 }, approvedBy: "Owner", confirmed: true });
const setup = Math.round(performance.now() - built);

const timings = [];
const timed = (name, budget, work) => {
  work(); // first call pays for statement preparation; the screen is judged on the next ones
  const t = performance.now(), result = work(), ms = performance.now() - t;
  timings.push([name, Math.round(ms), budget]);
  return result;
};
const snap = timed("dashboard snapshot", 250, () => gmao.snapshot(id, now));
const today = timed("daily brief", 250, () => brief(id, { now }));
timed("daily brief for one client", 150, () => brief(id, { now, clientId: clients[0].id }));
timed("standing instructions pass", 600, () => actions.propose(id, { locale: "fr", now }));
timed("proposed week", 150, () => week.propose(id, { now }));
const cases = timed("casework records", 300, () => casework.snapshot(id));
timed("one dossier's records", 60, () => casework.snapshot(id, { workOrderId: orders[5].id }));
timed("dossier by reference", 60, () => ops.getDossier(id, orders[5].id));
const found = timed("work order search", 150, () => ops.searchWorkOrders(id, { query: "fuite" }));
timed("operations lists", 300, () => ops.operationsSnapshot(id));
const view = timed("client view", 150, () => clientView(id, clients[0].id, now));
timed("question over the records", 300, () => notices.ask(id, { question: "combien d’interventions correctives en cours", now }));
timed("review groups", 150, () => intake.reviewGroups(id));
timed("first steps", 60, () => first.state(id));
timed("report draft", 60, () => notices.draftReport(id, { workOrderId: orders[1].id }));

console.log(`Volume: setup ${setup} ms; ` + timings.map(([n, ms, b]) => `${n} ${ms}/${b} ms`).join("; "));
// What the lists compute for each row they show: its place in the process, read from the whole snapshot.
timed("process state of 100 listed work orders", 100, () => snap.workOrders.slice(0, 100).map((w) => interventionProgress(w, snap)));
// Nothing a screen lists is cut short without saying so.
assert.equal(snap.workOrders.length, ORDERS, "every work order reaches the lists");
assert.equal(snap.assets.length, 320);
assert.ok(cases.records.length >= ORDERS);
assert.ok(found.results.length > 0 && view && today.sections);
if (ORDERS === 1000) for (const [name, ms, budget] of timings) assert.ok(ms <= budget, `${name} took ${ms} ms for 1,000 work orders (budget ${budget} ms)`);
if (process.env.VOLUME_PROFILE) {
  const { Session } = await import("node:inspector/promises"), session = new Session();
  session.connect(); await session.post("Profiler.enable"); await session.post("Profiler.start");
  for (let i = 0; i < 5; i++) week.propose(id, { now });
  const { profile } = await session.post("Profiler.stop"), self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((sid, i) => { const n = byId.get(sid), k = `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + dt[i]); });
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const hot = new Map(); profile.samples.forEach((sid, i) => hot.set(sid, (hot.get(sid) || 0) + dt[i]));
  const top = [...hot].sort((a, b) => b[1] - a[1])[0][0], chain = [];
  for (let n = top; n; n = parent.get(n)) chain.push(`${byId.get(n).callFrame.functionName || "(anon)"}:${byId.get(n).callFrame.lineNumber}`);
  console.error("CHAIN " + chain.slice(0, 10).join(" < "));
  throw new Error("PROFILE " + [...self].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${Math.round(v / 1000)}ms`).join(" | "));
}
if (process.env.VOLUME_REPORT) throw new Error("REPORT " + timings.map(([n, ms]) => `${n} ${ms}`).join("; ") + `; setup ${setup}`);
console.log("Volume passed");
