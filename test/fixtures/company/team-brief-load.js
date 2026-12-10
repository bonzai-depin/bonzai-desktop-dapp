import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as standing from "../../../src/main/db/repos/teamStanding.js";
import * as teamSales from "../../../src/main/db/repos/teamSales.js";
import { brief, understand as understandWith } from "../../../src/main/db/repos/teamBrief.js";
import { standIn } from "./stand-in-reader.js";
import { makeCharter } from "../../../src/services/company/charter.js";

/**
 * The brief is read in the main process every time a team view opens. A team with years of cases
 * must open as fast as a new one: the budget is 150 ms at 1,500 cases and 500 ms at 5,000, with three
 * acting instructions, and a question answers within 200 ms at 5,000. Only what will wait is written.
 * The budget is the work this process does, its own CPU time: a suite running beside it on a loaded
 * machine stretches the wall clock without making the brief any slower. Both are printed.
 */
const { db } = get();
const DAY = 86400000;
const understand = (id, o) => understandWith(id, { reading: standIn(o.text), ...o });
const put = db.prepare("INSERT INTO company_sales_records(id,company_id,revision,data,created_at,updated_at) VALUES(?,?,1,?,?,?)");
const stages = ["enquiry", "qualified", "proposal", "accepted", "lost"];
function seed(id, n) {
  companies.save({ ...makeCharter({ name: id, mission: "Sell" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile: "revenue", channels: [{ key: "revenue", view: "sales" }] } });
  const now = Date.now();
  db.transaction(() => {
    for (let i = 0; i < n; i++) {
      const stage = stages[i % stages.length], at = now - (5 + (i % 40)) * DAY;
      const data = { type: "opportunity", stage, title: `Affaire ${i}`, customer: `Client ${i % 900}`, clientId: null, scope: "Demande", amountCents: stage === "enquiry" || stage === "qualified" ? null : 100000 + i, currency: "EUR", nextAt: i % 3 === 0 ? now + DAY : null, evidenceReference: ["accepted", "lost"].includes(stage) ? "Mail" : "", history: [{ stage, at, evidenceReference: "" }] };
      put.run(`${id}-${i}`, id, JSON.stringify(data), at, at);
    }
  })();
  for (const [rule, days] of [["followup_within", 7], ["answer_within", 3], ["next_date_within", 5]]) standing.saveRule(id, { rule, params: { days, act: true }, confirmed: true, approvedBy: "Camille" });
}
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
// What the app does when the view opens: prepare, then read.
const open = (id) => { const t = performance.now(), c = cpu(); standing.propose(id, { locale: "fr" }); const b = brief(id); return { ms: cpu() - c, wall: performance.now() - t, b }; };
const best = (f, n = 3) => Math.min(...Array.from({ length: n }, f));

for (const [n, budget] of [[1500, 150], [5000, 500]]) {
  const id = `load-${n}`;
  seed(id, n);
  teamSales.stats.built = 0;
  const first = open(id);
  // Three instructions, each holding at most twenty waiting: no more texts than that are written.
  assert.ok(teamSales.stats.built <= 3 * standing.MAX_WAITING, `${teamSales.stats.built} texts built`);
  assert.ok(first.b.sections.watch.some((l) => l.code === "rule_breach" && l.count > standing.MAX_WAITING));
  teamSales.stats.built = 0;
  const again = best(() => open(id).ms);
  assert.equal(teamSales.stats.built, 0, "a load that prepares nothing writes nothing");
  console.log(`${n} cases: first load ${first.ms.toFixed(0)} ms CPU (${first.wall.toFixed(0)} ms wall), next ${again.toFixed(0)} ms CPU`);
  assert.ok(first.ms < budget, `first load at ${n} cases: ${first.ms.toFixed(0)} ms`);
  assert.ok(again < budget, `load at ${n} cases: ${again.toFixed(0)} ms`);
}
const question = best(() => { const c = cpu(); const a = understand("load-5000", { text: "Combien de devis pour client 12 ?" }); assert.equal(a.kind, "answer"); return cpu() - c; });
console.log(`question at 5000 cases: ${question.toFixed(0)} ms`);
assert.ok(question < 200, `question at 5,000 cases: ${question.toFixed(0)} ms`);

console.log("Team brief load passed");
