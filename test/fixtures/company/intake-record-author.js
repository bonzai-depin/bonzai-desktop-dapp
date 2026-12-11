import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import * as purchasing from "../../../src/main/db/repos/purchasing.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// Review 37, item 9. The company register cites a customer or a supplier an agent wrote as an agent's, and keeps what a
// person entered beside it (reviews 14, 32). Intake files what its model reads at 0.9 or more without the owner having
// read it, and those records were saved as a person's: the model's reading could settle a disagreement with what a
// person entered. A row now says who read it, and what the model files without the owner is marked as an agent's.
const { db } = get();
companies.save({ ...makeCharter({ name: "Atelier", mission: "Keep the sites running." }), id: "team", name: "Atelier", status: "active", demoMode: false,
  roles: { CEO: { companion: "a" }, PurchasingManager: { companion: "b" } } });

/** A file read by the model: its rows, each with the confidence the model gave it. */
function byModel(text, actions) {
  const body = `${text}\n${actions.map((a) => JSON.stringify(a.data)).join("\n")}`;
  const s = intake.ingest("team", { name: `${text.slice(0, 24)}.txt`, chunks: [body] });
  const job = intake.claim("team");
  assert.equal(job.id, s.id);
  return intake.finish("team", { id: s.id, lease: job.lease, actions: actions.map((a) => ({ confidence: 0.95, ...a, evidence: body })) });
}
/** A sheet the reader recognises: read by code, whatever a model answers. */
function byCode(table) {
  const s = intake.ingest("team", { name: `${table.table}.xlsx`, chunks: [JSON.stringify(table)] });
  const job = intake.claim("team");
  return intake.finish("team", { id: s.id, lease: job.lease, actions: [] });
}
const client = (name) => db.prepare("SELECT * FROM gmao_clients WHERE company_id='team' AND name=?").get(name);
const stored = (actionId) => JSON.parse(db.prepare("SELECT data FROM company_intake_actions WHERE id=?").get(actionId).data);
const cited = (subject, fact) => register.read("team").facts.filter((f) => f.subject === subject && f.fact === fact)
  .flatMap((f) => f.values.flatMap((v) => v.sources.map((s) => `${s.kind}: ${v.value}`))).sort();

// 1. The model reads a customer and is sure of it: filed at once, and the record says an agent wrote it.
let s = byModel("Client Froid Express", [{ type: "client", data: { name: "Froid Express", email: "contact@froid.example", address: "4 rue du Port" } }]);
assert.deepEqual([s.actions[0].status, s.actions[0].decision], ["applied", "confident"]);
assert.equal(stored(s.actions[0].id).readBy, "model");
assert.deepEqual([client("Froid Express").written_by, client("Froid Express").person_values], ["agent", null]);
assert.deepEqual(cited("Froid Express", "email"), ["client_agent: contact@froid.example"], "the register cites it as an agent's");

// 2. The model is unsure, the owner reads the row and confirms it: the record is a person's.
s = byModel("Client Mairie du Lamentin", [{ type: "client", confidence: 0.6, data: { name: "Mairie du Lamentin", email: "accueil@lamentin.example" } }]);
assert.equal(s.actions[0].status, "review");
s = intake.review("team", { actionId: s.actions[0].id, revision: s.actions[0].revision, decision: "apply", confirmed: true });
assert.equal(s.actions[0].status, "applied");
assert.deepEqual([client("Mairie du Lamentin").written_by, client("Mairie du Lamentin").person_values], [null, null]);
assert.deepEqual(cited("Mairie du Lamentin", "email"), ["client: accueil@lamentin.example"]);

// 3. The owner's own customer sheet, read by code: what the file says, not a model's reading.
s = byCode({ table: "Clients", headers: ["Client", "Email", "Adresse"], rows: [{ row: 2, cells: ["Port Autonome", "contact@port.example", "Quai Ouest"] }] });
assert.equal(s.actions[0].status, "applied", JSON.stringify(s.actions[0]));
assert.equal(stored(s.actions[0].id).readBy, "code");
assert.equal(client("Port Autonome").written_by, null);
// A model that answers for a recognised sheet is not heard: the rows stay code's.
s = byCode({ table: "Clients", headers: ["Client", "Email", "Adresse"], rows: [{ row: 2, cells: ["Régie des Eaux", "regie@eaux.example", "Rue Haute"] }] });
assert.deepEqual([stored(s.actions[0].id).readBy, client("Régie des Eaux").written_by], ["code", null]);

// 4. The model fills a field a person left empty: its value is the agent's, and what the person entered stays beside it.
s = byModel("Mairie du Lamentin, standard", [{ type: "client", data: { name: "Mairie du Lamentin", phone: "+596596000001" } }]);
assert.equal(s.actions[0].status, "applied", JSON.stringify(s.actions[0]));
const town = client("Mairie du Lamentin");
assert.deepEqual([town.written_by, town.phone], ["agent", "+596596000001"]);
assert.deepEqual(JSON.parse(town.person_values), { name: "Mairie du Lamentin", contactName: null, email: "accueil@lamentin.example", phone: null, address: null, active: true });
assert.deepEqual(cited("Mairie du Lamentin", "email"), ["client: accueil@lamentin.example", "client_agent: accueil@lamentin.example"]);
assert.deepEqual(cited("Mairie du Lamentin", "phone"), ["client_agent: +596596000001"], "the phone is the agent's alone");

// 5. The model reading again what a person's record already says writes nothing: the record stays the person's.
const before = client("Port Autonome");
s = byModel("Port Autonome, rappel", [{ type: "client", data: { name: "Port Autonome", email: "CONTACT@port.example", address: "Quai Ouest" } }]);
assert.equal(s.actions[0].status, "applied", JSON.stringify(s.actions[0]));
assert.deepEqual(client("Port Autonome"), before, "nothing was written");
assert.deepEqual(s.actions[0].result, [{ type: "client", id: before.id }]);

// The owner reads a row that repeats what the model filed, and confirms it: the record is theirs from then on.
s = byModel("Froid Express, fiche client", [{ type: "client", confidence: 0.6, data: { name: "Froid Express", email: "contact@froid.example", address: "4 rue du Port" } }]);
assert.equal(client("Froid Express").written_by, "agent", "waiting for the owner changes nothing");
s = intake.review("team", { actionId: s.actions[0].id, revision: s.actions[0].revision, decision: "apply", confirmed: true });
assert.deepEqual([s.actions[0].status, client("Froid Express").written_by, client("Froid Express").person_values], ["applied", null, null]);
assert.deepEqual(cited("Froid Express", "email"), ["client: contact@froid.example"]);

// 6. A proforma the model reads names a supplier nobody entered: the supplier is the agent's. Confirmed by the owner, it is a person's.
const proforma = (reference, supplier) => ({ type: "proforma", data: { reference, supplier, title: "Pompes", lines: [{ sku: "PUMP-1", name: "Pompe", quantity: 2, unitPriceCents: 10000 }], shippingCents: 1500, vatRate: 20, leadDays: 3 } });
s = byModel("Proforma P-12 de Hydro Antilles", [proforma("P-12", "Hydro Antilles")]);
assert.equal(s.actions[0].status, "applied", JSON.stringify(s.actions[0]));
s = byModel("Proforma P-13 de Clim Caraïbes", [{ ...proforma("P-13", "Clim Caraïbes"), confidence: 0.6 }]);
s = intake.review("team", { actionId: s.actions[0].id, revision: s.actions[0].revision, decision: "apply", confirmed: true });
assert.equal(s.actions[0].status, "applied", JSON.stringify(s.actions[0]));
assert.deepEqual(Object.fromEntries(purchasing.snapshot("team").suppliers.map((x) => [x.name, x.writtenBy])), { "Hydro Antilles": "agent", "Clim Caraïbes": "person" });

// 7. A row kept from before rows said who read them, sure of itself and tried again without the owner reading it: an
// unknown reading is never a person's.
s = byModel("Client Société Nord", [{ type: "client", confidence: 0.6, data: { name: "Société Nord", email: "contact@nord.example" } }]);
db.prepare("UPDATE company_intake_actions SET data=json_set(json_remove(data,'$.readBy'),'$.confidence',0.95), error='Client was not found in this team' WHERE id=?").run(s.actions[0].id);
assert.equal(stored(s.actions[0].id).readBy, undefined);
assert.equal(intake.reapply("team", { sourceId: s.id }).batch.retried, 1);
assert.equal(client("Société Nord").written_by, "agent");

console.log("Intake record author passed");
