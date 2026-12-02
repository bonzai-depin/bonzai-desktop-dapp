import test from "node:test";
import assert from "node:assert/strict";
import { captureMetadata, readNameplate, readNote, captureActions, capturePrompt } from "../src/shared/fieldCapture.js";
import { readCapture } from "../src/services/company/intakeRunner.js";

const plate = { kind: "nameplate", site: "SITE NORD", siteId: "s1", equipmentType: "Split mural" };
const note = { kind: "note", site: "SITE NORD", siteId: "s1", workOrderId: "w1", workOrder: "Fuite groupe froid", day: "2026-11-18", technician: "A. Martin", timezone: "Europe/Paris" };
const PLATE = "CLIMATECH\nMarque : CLIMATECH\nModèle: RXA-35B\nN° de série : J012345\nR32  0,85 kg\n2019";

test("the place of a capture comes from the form, and only known kinds are kept", () => {
  assert.equal(captureMetadata({ kind: "voice", site: "A", siteId: "s" }), null);
  assert.equal(captureMetadata({ kind: "note", site: "A", siteId: "s", workOrderId: "w", day: "18/11/2026" }), null);
  assert.deepEqual(captureMetadata({ ...plate, workOrderId: "w9", extra: 1 }), plate);
  assert.equal(captureMetadata({ ...plate, equipmentType: " " }), null);
});

test("a nameplate is read from its labelled lines, in several languages", () => {
  assert.deepEqual(readNameplate(PLATE).fields, { brand: "CLIMATECH", modelReference: "RXA-35B", serialNumber: "J012345" });
  assert.equal(readNameplate("MODEL  FTX-25\nS/N 4410-88213\nMake: Borea").fields.serialNumber, "4410-88213");
  assert.equal(readNameplate("Modelo: KX 12\nNúmero de serie: 77A1902").fields.modelReference, "KX 12");
  assert.equal(readNameplate("Серийный номер: 0099812\nМодель: ВК-40").fields.serialNumber, "0099812");
  // A plate with no labelled serial number proposes nothing by fixed rules.
  assert.equal(readNameplate("CLIMATECH RXA-35B\nJ012345"), null);
  assert.equal(readNameplate("N° de série : inconnu"), null);
});

test("a nameplate becomes one equipment proposal on the chosen site, never a confident one", () => {
  const [a] = captureActions(plate, PLATE);
  assert.equal(a.type, "equipment");
  assert.deepEqual(a.data, { site: "SITE NORD", equipmentType: "Split mural", brand: "CLIMATECH", modelReference: "RXA-35B", serialNumber: "J012345" });
  assert.ok(a.confidence < 0.9 && PLATE.includes(a.evidence));
  assert.deepEqual(captureActions(plate, ""), []);
});

test("a model can fill an unlabelled plate only with what the plate carries", () => {
  const text = "BOREA\nFTX-25 split\n4410-88213 2021";
  assert.deepEqual(captureActions(plate, text), []);
  const [a] = captureActions(plate, text, { brand: "Borea", modelReference: "FTX-25", serialNumber: "4410-88213", equipmentType: "split" });
  assert.deepEqual(a.data, { site: "SITE NORD", equipmentType: "Split mural", serialNumber: "4410-88213", modelReference: "FTX-25", brand: "Borea" });
  // A serial number the photo does not show is never proposed, nor is a site the model names.
  assert.deepEqual(captureActions(plate, text, { serialNumber: "9999-00001", brand: "Borea" }), []);
  const [b] = captureActions(plate, text, { serialNumber: "4410-88213", brand: "Glacia", modelReference: "ZZ-99", equipmentType: "chiller", site: "SITE SUD" });
  assert.deepEqual(b.data, { site: "SITE NORD", equipmentType: "Split mural", serialNumber: "4410-88213" });
  // The fixed reading wins over a model that disagrees.
  assert.equal(captureActions(plate, PLATE, { serialNumber: "0,85" })[0].data.serialNumber, "J012345");
});

test("a note keeps its words; times and refrigerant masses are read by fixed rules", () => {
  const text = "Sur place 9h-11h30. Fuite sur le raccord, récupéré 1,5 kg de R410A puis rechargé 2 kg de R32. Remplacé 2 filtres déshydrateurs. Attente du compresseur commandé.";
  const read = readNote(text, note);
  assert.deepEqual(read.visits, [{ date: "2026-11-18", technician: "A. Martin", workPerformed: text, segments: [{ date: "2026-11-18", start: "09:00", end: "11:30", technicians: ["A. Martin"], timezone: "Europe/Paris" }] }]);
  assert.deepEqual(read.fluids.map((f) => [f.refrigerant, f.operation, f.quantityKg]), [["R410A", "recovered", 1.5], ["R32", "added", 2]]);
  const [a] = captureActions(note, text);
  assert.equal(a.type, "maintenance_document");
  assert.equal(a.data.workOrderId, "w1");
  assert.equal(a.data.occurredOn, "2026-11-18");
  assert.equal(a.data.description, text);
  assert.deepEqual(a.data.parts, []);
  // With no technician named in the form, no presence window is stated.
  assert.deepEqual(readNote(text, { ...note, technician: "" }).visits, []);
  assert.deepEqual(readNote("RAS, contrôle visuel.", note), { visits: [], fluids: [] });
});

test("what a model adds to a note stands only when the note says it", () => {
  const text = "Remplacé 2 filtres déshydrateurs et un contacteur. Attente du compresseur commandé.";
  const [a] = captureActions(note, text, {
    parts: [{ name: "filtres déshydrateurs", quantity: 2 }, { name: "contacteur", quantity: 1 }, { name: "compresseur", quantity: 3 }, { name: "vanne quatre voies", quantity: 1 }],
    blockers: [{ reason: "Attente du compresseur commandé" }, { reason: "Le client refuse le devis" }],
    workOrderId: "w2", occurredOn: "2026-01-01",
  });
  assert.deepEqual(a.data.parts.map((p) => [p.name, p.quantity]), [["filtres déshydrateurs", 2], ["contacteur", 1]]);
  assert.deepEqual(a.data.blockers.map((b) => b.reason), ["Attente du compresseur commandé"]);
  assert.equal(a.data.workOrderId, "w1");
  assert.equal(a.data.occurredOn, "2026-11-18");
});

test("with no model the fixed reading stands, and a labelled plate asks none", async () => {
  let calls = 0;
  const none = async () => { calls++; throw new Error("No model loaded."); };
  assert.deepEqual(await readCapture(plate, PLATE, none), { model: null, asked: false });
  assert.equal(calls, 0);
  assert.deepEqual(await readCapture(note, "Contrôle fait, RAS.", none), { model: null, asked: true });
  assert.equal(captureActions(note, "Contrôle fait, RAS.", null).length, 1);
  const answered = await readCapture(note, "Contrôle fait.", async (prompt) => { assert.ok(prompt.includes("Contrôle fait.")); return { json: { parts: [] } }; });
  assert.deepEqual(answered, { model: { parts: [] }, asked: true });
  assert.ok(!capturePrompt(note, "x").includes("SITE NORD"));
});
