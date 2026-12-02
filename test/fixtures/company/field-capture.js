import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as blobs from "../../../src/main/db/blobs.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "field";
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
companies.save({ ...makeCharter({ name: "Autre", mission: "Other" }), id: "other", name: "Autre", status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: acme.id });
const foreign = gmao.saveSite("other", { name: "AILLEURS", trigram: "AIL" });
const order = gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid" });
const assets = () => db.prepare("SELECT serial_number, brand, model_reference, site_id FROM gmao_assets WHERE company_id=?").all(id);
// Equipment was allowed to be filed without review: a capture still waits.
db.prepare("INSERT INTO gmao_autonomy(company_id,kind,enabled_at,enabled_by) VALUES(?,?,?,?)").run(id, "equipment", Date.now(), "owner");
const read = (source, model) => {
  const job = intake.claim(id);
  assert.equal(job.id, source.id);
  return intake.finish(id, { id: job.id, lease: job.lease, actions: [], ...(model ? { capture: model } : {}) });
};

// A capture names a site of this team, and a note a work order of that site.
assert.throws(() => intake.ingest(id, { name: "plaque.jpg", chunks: ["x"], capture: { kind: "nameplate", siteId: foreign.id, site: "AILLEURS", equipmentType: "Split mural" } }), /Choose the site/);
assert.throws(() => intake.ingest(id, { name: "note", chunks: ["Contrôle fait."], capture: { kind: "note", siteId: south.id, workOrderId: order.id, day: "2026-11-18" } }), /Choose the work order/);

// Nameplate: the site name comes from the record, the proposal waits, nothing is written.
const PLATE = "Marque : CLIMATECH\nModèle: RXA-35B\nN° de série : J012345\nR32 0,85 kg";
const photo = intake.ingest(id, { name: "plaque.jpg", chunks: [PLATE], capture: { kind: "nameplate", siteId: north.id, site: "SITE SUD", equipmentType: "Split mural" } });
assert.deepEqual(photo.metadata.capture, { kind: "nameplate", site: "SITE NORD", siteId: north.id, equipmentType: "Split mural" });
let done = read(photo, { serialNumber: "X-999", site: "SITE SUD" });
assert.equal(done.status, "review");
assert.equal(done.actions.length, 1);
assert.equal(done.actions[0].status, "review");
assert.deepEqual(done.actions[0].data.data, { site: "SITE NORD", equipmentType: "Split mural", brand: "CLIMATECH", modelReference: "RXA-35B", serialNumber: "J012345" });
assert.equal(assets().length, 0);
// The owner confirms: the machine is on the chosen site.
done = intake.review(id, { actionId: done.actions[0].id, revision: done.actions[0].revision, confirmed: true });
assert.equal(done.actions[0].status, "applied", done.actions[0].error);
assert.deepEqual(assets(), [{ serial_number: "J012345", brand: "CLIMATECH", model_reference: "RXA-35B", site_id: north.id }]);

// A photo with nothing readable proposes nothing and says so.
const blur = intake.ingest(id, { name: "floue.jpg", chunks: ["CLIMATECH 2019"], capture: { kind: "nameplate", siteId: north.id, equipmentType: "Split mural" } });
done = read(blur, { serialNumber: "J777777" });
assert.equal(done.actions.length, 0);
assert.equal(done.status, "review");
assert.match(done.error, /No serial number could be read/);
assert.equal(assets().length, 1);

// A note: bound to its work order and day by the form, structured as a proposal.
const NOTE = "Sur place 9h-11h30. Récupéré 1,5 kg de R410A. Remplacé 2 filtres déshydrateurs. Attente du compresseur commandé.";
// The note is kept as its own original file, read like any other.
const file = () => ({ name: "Note de terrain.txt", blobId: blobs.write(Buffer.from(NOTE), "txt", { source: "company-intake", sourceId: id }).id, ext: "txt", chunks: [""], needsExtraction: true });
const note = intake.ingest(id, { ...file(), capture: { kind: "note", siteId: north.id, workOrderId: order.id, day: "2026-11-18", technician: "A. Martin", timezone: "Europe/Paris" } });
const lease = intake.claim(id);
intake.extracted(id, { id: lease.id, lease: lease.lease, chunks: [NOTE] });
done = read(note, { parts: [{ name: "filtres déshydrateurs", quantity: 2 }, { name: "compresseur", quantity: 4 }], workOrderId: "elsewhere" });
const proposal = done.actions[0];
assert.equal(proposal.status, "review");
assert.equal(proposal.data.type, "maintenance_document");
assert.equal(proposal.data.data.workOrderId, order.id);
assert.equal(proposal.data.data.description, NOTE);
assert.deepEqual(proposal.data.data.parts.map((p) => [p.name, p.quantity]), [["filtres déshydrateurs", 2]]);
assert.equal(casework.snapshot(id, { workOrderId: order.id }).records.filter((r) => r.kind === "archive").length, 0);
done = intake.review(id, { actionId: proposal.id, revision: proposal.revision, confirmed: true });
assert.equal(done.actions[0].status, "applied", done.actions[0].error);
const filed = casework.snapshot(id, { workOrderId: order.id }).records.find((r) => r.kind === "archive");
assert.equal(filed.workOrderId, order.id);
assert.equal(filed.documents[0].fluids[0].quantityKg, 1.5);
assert.equal(filed.documents[0].visits[0].segments[0].start, "09:00");
// The same note for the same order is not taken twice.
const again = { kind: "note", siteId: north.id, workOrderId: order.id, day: "2026-11-18", technician: "A. Martin", timezone: "Europe/Paris" };
assert.equal(intake.ingest(id, { ...file(), capture: again }).duplicate, true);
const second = gmao.createWorkOrder(id, { siteId: north.id, title: "Contrôle annuel" });
assert.notEqual(intake.ingest(id, { ...file(), capture: { ...again, workOrderId: second.id } }).duplicate, true);
console.log("Field capture passed");
