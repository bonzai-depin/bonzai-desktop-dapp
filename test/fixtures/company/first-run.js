import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' AND sql NOT LIKE 'CREATE VIRTUAL%'").all().map((r) => r.name);
// The vector index keeps its own bookkeeping rows (`embeddings_info`): engine metadata, not data.
const engine = (name) => /^embeddings_(info|chunks|rowids|vector_chunks\d+)$/.test(name);
const filled = () => tables.filter((t) => !engine(t)).filter((t) => { try { return db.prepare(`SELECT 1 FROM "${t}" LIMIT 1`).get(); } catch { return false; } });

// A first launch shows nothing the user did not enter: the schema ships without a single row.
assert.ok(tables.length > 40, "the schema is installed");
assert.deepEqual(filled(), [], "no table is pre-filled on a new installation");

// A new maintenance team starts with its settings and nothing else, sample mode included:
// sites, equipment, plans, rates and work come from what its owner enters or imports.
for (const [id, input] of [["team", {}], ["sample", { demoData: true }]]) {
  companies.save({ ...makeCharter({ name: id, mission: id }), id, name: id, status: "active", demoMode: id === "sample" });
  gmao.bootstrap(id, input);
  for (const t of tables.filter((name) => name.startsWith("gmao_") && name !== "gmao_contracts"))
    if (db.prepare(`SELECT sql FROM sqlite_master WHERE name=?`).get(t).sql.includes("company_id"))
      assert.equal(db.prepare(`SELECT count(*) n FROM "${t}" WHERE company_id=?`).get(id).n, 0, `${t} is empty for a new team`);
  const data = gmao.snapshot(id);
  assert.deepEqual([data.sites.length, data.assets.length, data.workOrders.length], [0, 0, 0]);
}
// What is already stored is kept and reused: opening the team again changes nothing.
const before = db.prepare("SELECT id, updated_at FROM gmao_contracts WHERE company_id='team'").get();
gmao.bootstrap("team", { name: "Autre nom" });
assert.deepEqual(db.prepare("SELECT id, updated_at FROM gmao_contracts WHERE company_id='team'").get(), before);
console.log("First run passed");
