import test from "node:test";
import assert from "node:assert/strict";
import { QUERY_SCHEMA, validateQuery, runQuery, wordQuery, queryPrompt, periodRange } from "../src/shared/maintenanceQueries.js";

const lookups = { clients: [{ id: "c1", name: "ACME" }, { id: "c2", name: "ACME NORD" }, { id: "c3", name: "Zeta Froid" }], sites: [{ id: "s1", name: "SITE NORD", clientId: "c1" }], assets: [{ id: "a1", code: "CTA-01", siteId: "s1" }] };
const now = new Date(2026, 10, 20, 12).getTime();

test("a described query is held to the schema and to the company's own names", () => {
  const ok = validateQuery({ entity: "quotes", measure: "sum", field: "total", state: "accepted", where: { client: "acme nord" }, period: { code: "last_days", days: 30 }, groupBy: "month" }, lookups, now);
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.query.refs.client, ok.query.unit, ok.query.period.field, ok.query.period.to - ok.query.period.from], [{ id: "c2", name: "ACME NORD" }, "cents", "created", 31 * 86400000]);
  // A partial name is accepted only when one record carries it.
  assert.equal(validateQuery({ entity: "quotes", where: { client: "zeta" } }, lookups, now).query.refs.client.id, "c3");
  assert.equal(validateQuery({ entity: "quotes", where: { client: "nord" } }, lookups, now).query.refs.client.id, "c2");
  assert.equal(validateQuery({ entity: "quotes", where: { client: "ACME" } }, lookups, now).query.refs.client.id, "c1");
  for (const [input, code] of [
    [null, "not_a_query"], ["SELECT 1", "not_a_query"], [{ entity: "__proto__" }, "unknown_entity"], [{ entity: "contracts", measure: "sum", field: "total" }, "no_such_amount"],
    [{ entity: "equipment", where: { supplier: "x" } }, "unknown_filter"], [{ entity: "work_orders", where: { nature: "urgent" } }, "unknown_value"],
    [{ entity: "quotes", period: { code: "last_days", days: 1e9 } }, "unknown_period"], [{ entity: "quotes", period: { field: "paid", code: "today" } }, "unknown_date"],
    [{ entity: "quotes", period: { from: "2026-11-20", to: "2026-11-01" } }, "unknown_period"], [{ entity: "invoices", where: { equipment: "CTA-01" } }, "unknown_filter"],
  ]) assert.equal(validateQuery(input, lookups, now).reason.code, code, JSON.stringify(input));
});

test("the figure is the count or the sum of the records returned, group by group", () => {
  const records = [
    { id: "q1", label: "one", states: ["accepted"], refs: { client: "c1" }, dates: { created: new Date(2026, 9, 5).getTime() }, amounts: { total: 1000.4 } },
    { id: "q2", label: "two", states: ["accepted"], refs: { client: "c3" }, dates: { created: new Date(2026, 10, 5).getTime() }, amounts: { total: 250 } },
    { id: "q3", label: "three", states: ["draft"], refs: { client: "c1" }, dates: { created: new Date(2026, 10, 6).getTime() }, amounts: { total: 9999 } },
    { id: "q4", label: "four", states: ["accepted"], refs: { client: "c1" }, dates: {}, amounts: {} },
  ];
  const run = (input) => runQuery(validateQuery(input, lookups, now).query, records, { client: new Map(lookups.clients.map((c) => [c.id, c.name])) });
  const r = run({ entity: "quotes", measure: "sum", field: "total", state: "accepted", groupBy: "client" });
  assert.deepEqual([r.count, r.sum, r.records.map((x) => x.value)], [3, 1250, [1000, 250, 0]]);
  assert.deepEqual(r.groups.map((g) => [g.label, g.count, g.sum]), [["ACME", 2, 1000], ["Zeta Froid", 1, 250]]);
  assert.equal(r.sum, r.records.reduce((n, x) => n + x.value, 0));
  // A record with no date is outside every period rather than counted in one.
  assert.deepEqual(run({ entity: "quotes", period: { code: "this_month" }, groupBy: "month" }).groups.map((g) => [g.key, g.count]), [["2026-11", 2]]);
  assert.deepEqual([run({ entity: "quotes" }).count, run({ entity: "quotes" }).sum], [4, null]);
});

test("word patterns read costs, parts, contracts and equipment, and leave plain lists alone", () => {
  assert.deepEqual(wordQuery("Montant des devis acceptés ce mois chez ACME NORD", lookups), { entity: "quotes", measure: "sum", field: "total", state: "accepted", client: "ACME NORD", period: { code: "this_month" } });
  assert.deepEqual(wordQuery("How much did we invoice last month by site?", lookups), { entity: "invoices", measure: "sum", field: "total", period: { code: "last_month" }, groupBy: "site" });
  assert.deepEqual(wordQuery("pièces reçues ces 15 derniers jours", lookups), { entity: "parts", state: "received", period: { code: "last_days", days: 15 } });
  assert.deepEqual(wordQuery("Historique CTA-01", lookups), { entity: "work_orders", equipment: "CTA-01" });
  assert.deepEqual(wordQuery("interventions correctives par client", lookups), { entity: "work_orders", nature: "corrective", groupBy: "client" });
  assert.equal(wordQuery("Combien d'interventions préventives sont en retard ?", lookups), null);
  assert.equal(wordQuery("Quel temps fera-t-il demain ?", lookups), null);
  // Everything the patterns produce is itself a valid description.
  for (const q of ["Montant des devis acceptés ce mois chez ACME NORD", "contrats terminés", "équipements hors service par site", "Historique CTA-01"]) assert.equal(validateQuery(wordQuery(q, lookups), lookups, now).ok, true, q);
});

test("the model is given the schema and the question, never the company's records", () => {
  const prompt = queryPrompt("Combien a coûté ACME ce trimestre ?", now);
  for (const kind of Object.keys(QUERY_SCHEMA)) assert.ok(prompt.includes(`- ${kind}:`));
  assert.ok(prompt.includes("Today is 2026-11-20."));
  assert.ok(prompt.includes("never state a number"));
  assert.ok(!prompt.includes("Zeta Froid") && !prompt.includes("SITE NORD"));
  assert.equal(queryPrompt("x".repeat(5000), now).length < 3500, true);
  assert.deepEqual(periodRange("last_year", undefined, now).map((t) => new Date(t).getFullYear()), [2025, 2026]);
});
