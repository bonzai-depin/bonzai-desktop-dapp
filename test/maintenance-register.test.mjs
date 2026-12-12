import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { runFixture } from "./helpers/company-fixture.mjs";
import { extractIntakeFile } from "../src/services/company/intakeFiles.js";
import { tableIntakeActions } from "../src/shared/intakeTables.js";
import { sanitizeIntakeAction } from "../src/shared/companyIntake.js";
import {
  civilDate,
  civilDates,
  moneyCents,
  crew,
  locationCode,
  registerState,
  registerStage,
} from "../src/shared/maintenanceRegister.js";
import { normalizeMaintenanceDocument } from "../src/shared/maintenanceEvidence.js";
import { readInventoryFile } from "../src/services/company/inventoryImport.js";
import { readMaintenanceFile } from "../src/services/company/maintenanceImport.js";
import {
  trackingWorkbook,
  reportWorkbook,
} from "./fixtures/company/maintenance-workbooks.mjs";
const require = createRequire(import.meta.url);

/** Reads a workbook exactly as the team does, failing if any part would need a model. */
async function read(file) {
  const chunks = await extractIntakeFile(file),
    actions = [];
  for (const chunk of chunks) {
    const mapped = tableIntakeActions(chunk);
    assert.ok(mapped, `a model would be needed for: ${chunk.slice(0, 120)}`);
    for (const action of mapped) {
      const clean = sanitizeIntakeAction(action),
        table = JSON.parse(chunk);
      // The main process refuses any action whose evidence is not in the source verbatim.
      assert.ok(chunk.includes(clean.evidence), "evidence must quote the source");
      actions.push({ ...clean, sheet: table.table, row: JSON.parse(clean.evidence).row });
    }
  }
  return { chunks, actions };
}
const at = (actions, sheet, row) =>
  actions.filter((a) => a.sheet === sheet && a.row === row);

test("a tracking register is read the same from .xlsx and legacy .xls, without a model", async () => {
  const outcomes = [];
  for (const bookType of ["xlsx", "biff8"]) {
    const { actions } = await read(trackingWorkbook(bookType));
    outcomes.push(actions.map(({ evidence, ...rest }) => rest));
    const row = (n) => at(actions, "SUIVI", n);

    // A new request starts as received; it is not scheduled, executed or accepted.
    const [open] = row(3);
    assert.equal(open.type, "work_order");
    assert.equal(open.confidence, 1);
    assert.equal(open.reason, undefined);
    assert.deepEqual(
      [open.data.reference, open.data.site, open.data.status],
      ["OI_000100001", "NRD", "reported"],
    );
    // The request day, the building and the client ticket are facts, not description text.
    assert.deepEqual(
      [open.data.requestedOn, open.data.stage, open.data.locationDetail, open.data.register.building],
      ["2026-10-28", "to_schedule", "NRD-BAT 0200 - BATIMENT ADMINISTRATIF", "0200"],
    );
    assert.ok(open.data.timezone, "a civil date needs the file's zone to become a reception time");
    assert.deepEqual(open.data.references.map((r) => r.type), ["EUREKA"]);
    assert.deepEqual(
      [open.data.referenceType, open.data.referenceIssuer, open.data.referenceYear],
      ["OI", "ACME", 2026],
    );
    // Excel's default date format is locale-rendered; the request date must not flip day and month.
    assert.match(open.data.description, /Date de la demande : 2026-10-28/);
    assert.match(open.data.description, /N° EUREKA : 2026XYZ00/);

    // "Quote to do" is work still owed: the dossier stays open and carries what was found.
    const [quote] = row(4);
    assert.equal(quote.type, "work_order");
    assert.equal(quote.reason, undefined);
    assert.match(quote.data.description, /État dans le registre : DEVIS A FAIRE/);
    assert.match(quote.data.description, /Fiche d’attachement n° : 4101/);
    assert.match(quote.data.description, /Devis n° : D-0001-26/);
    // Past reception, with a quote number and "TRANSMIS": the client order is what is awaited.
    assert.deepEqual(
      [quote.data.status, quote.data.stage, quote.data.register.quoteNumber, quote.data.register.purchaseOrder],
      ["triaged", "awaiting_order", "D-0001-26", undefined],
    );
    assert.deepEqual(quote.data.register.visitedOn, ["2026-11-12"]);
    assert.deepEqual(quote.data.register.sheetNumbers, ["4101"]);

    // Finished work is a closed dossier of the team, with its day, crew and client numbers.
    const [done] = row(5);
    assert.deepEqual(
      [done.type, done.confidence, done.reason, done.data.kind, done.data.registerStatus, done.data.closedOn],
      ["work_order", 1, undefined, "corrective", "completed", "2026-11-06"],
    );
    assert.deepEqual(done.data.references.map((r) => r.type), ["EUREKA"]);
    assert.deepEqual(done.data.register.technicians, ["DUPONT", "MARTIN"]);
    assert.equal(done.data.register.stage, "done");
    assert.match(done.data.description, /Technicien\(s\) : DUPONT - MARTIN/);

    // Done but not invoiced: finished on site, owed to billing, plus a real billing task.
    const billing = row(6);
    assert.deepEqual(billing.map((a) => a.type), ["work_order", "task"]);
    assert.equal(billing[0].data.registerStatus, "restored");
    assert.match(billing[1].data.title, /^Préparer la facturation — OI_000100004/);
    assert.match(billing[1].data.description, /Service fait : SF_00000001/);
    assert.match(billing[1].data.description, /Coût HT : 1,000\.00 €/);
    // The commercial chain is typed: numbers and integer cents, declared by the register.
    const chain = billing[0].data.register;
    assert.deepEqual(
      [chain.stage, chain.quoteNumber, chain.purchaseOrder, chain.serviceAcceptance, chain.invoiceNumber],
      ["to_invoice", "D-0002-26", "EJ_0000000001", "SF_00000001", undefined],
    );
    assert.deepEqual(
      [chain.amountExclTaxCents, chain.taxCents, chain.amountInclTaxCents, chain.contact],
      [100000, 8500, 108500, "Camille Exemple"],
    );
    assert.equal(billing[1].data.role, "BillingController");

    // Already invoiced: closed, and the invoice number travels with the dossier.
    assert.deepEqual(row(7).map((a) => [a.type, a.data.registerStatus, !!a.data.register.invoiceNumber]), [["work_order", "completed", true]]);

    // No line waits on a person to exist: cancelled, unreadable and stateless lines are filed as such.
    assert.deepEqual([row(8)[0].data.registerStatus, row(8)[0].reason], ["cancelled", undefined]);
    assert.match(row(9)[0].data.description, /^État non reconnu dans le registre : « SPLIT 12000 BTU »/);
    assert.match(row(10)[0].data.description, /^Passage consigné sans état/);
    assert.deepEqual([row(10)[0].data.status, row(10)[0].data.registerStatus], ["triaged", undefined]);
    for (const n of [8, 9, 10]) assert.equal(row(n)[0].confidence, 1);
    // An invoice with no intervention is not dropped: billing reconciles it.
    assert.deepEqual([row(12)[0].type, row(12)[0].data.title], ["task", "Rapprocher la facture FA000002 — ACME"]);

    // Totals and formula residue are not records.
    assert.equal(row(2).length, 0);
    assert.equal(row(11).length, 0);

    // A name in the order-number column is kept as text, never used as a reference.
    assert.equal(row(13)[0].data.reference, undefined);
    assert.match(row(13)[0].data.description, /Référence source : DURAND/);

    // Preventive campaign: done buildings are history, remaining ones are work to schedule.
    const campaign = (n) => at(actions, "MAINTENANCE", n);
    // A contract invoice typed in the campaign sheet is billing's to reconcile.
    assert.deepEqual(
      [campaign(3)[0].type, campaign(3)[0].data.role, campaign(3)[0].data.register.invoiceNumber, campaign(3)[0].data.register.amountExclTaxCents],
      ["task", "BillingController", "FA000010", 900000],
    );
    // A finished building is a closed preventive passage on its visit day.
    assert.deepEqual(
      [campaign(4)[0].type, campaign(4)[0].data.kind, campaign(4)[0].data.registerStatus, campaign(4)[0].data.dueOn],
      ["work_order", "preventive", "completed", "2026-11-05"],
    );
    assert.match(campaign(4)[0].data.description, /Quantité \(colonne sans titre\) : 7/);
    // A remaining building is preventive work that always has a day: the end of its campaign.
    assert.deepEqual(
      [campaign(5)[0].type, campaign(5)[0].data.kind, campaign(5)[0].data.title, campaign(5)[0].data.dueOn, campaign(5)[0].data.registerStatus],
      ["work_order", "preventive", "Maintenance préventive — NRD 0002 BUREAUX", "2026-12-31", undefined],
    );
    assert.equal(campaign(5)[0].data.register.units, 83);
    assert.equal(campaign(6)[0].data.site, "SUD");
    assert.equal(campaign(7).length, 0);

    // Every line of a tracking sheet is corrective, every line of a campaign preventive.
    for (const a of actions.filter((a) => a.type === "work_order" && a.data.register))
      assert.equal(a.data.kind, a.data.register.sheet === "MAINTENANCE" ? "preventive" : "corrective");
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
});

test("an intervention report workbook yields the slip, the follow-up and pointers for reference sheets", async () => {
  const { chunks, actions } = await read(reportWorkbook("biff8"));
  // A printed form is one record, whatever its number of lines.
  assert.equal(chunks.filter((c) => JSON.parse(c).layout === "form").length, 3);

  const [slip] = actions.filter((a) => a.sheet === "MP");
  assert.equal(slip.type, "maintenance_document");
  assert.equal(slip.data.site, "NRD");
  assert.equal(slip.data.occurredOn, "2026-11-10");
  assert.deepEqual(slip.data.references, [
    { type: "BON", value: "4200", issuer: "FROID EXEMPLE SERVICES", year: 2026 },
  ]);
  assert.match(slip.data.description, /Technicien\(s\) : DUPONT, MARTIN/);
  assert.match(slip.data.description, /Nettoyage des filtres/);
  // Arrival and departure span two days: kept as stated, never turned into a 30-hour visit.
  assert.match(slip.data.description, /Arrivée : 2026-11-09 8h30/);
  assert.equal(slip.data.visits, undefined);
  normalizeMaintenanceDocument(slip.data);

  // The sheet's own code disagrees with the inventory, so the machine is reconciled by a person;
  // the action noted in the field is a repair to plan and opens a corrective dossier.
  const sheet = actions.filter((a) => a.sheet === "Groupe");
  assert.deepEqual(sheet.map((a) => a.type), ["equipment", "work_order"]);
  assert.equal(sheet[0].data.serialNumber, "9900001");
  assert.match(sheet[0].reason, /rapprochez/);
  assert.match(sheet[1].data.title, /^Prévoir le remplacement à court terme/);
  assert.match(sheet[1].data.description, /fuites sur le condenseur/);
  assert.deepEqual(sheet.map((a) => a.confidence), [0.8, 1]);
  assert.deepEqual([sheet[1].data.kind, sheet[1].data.status], ["corrective", "reported"]);

  assert.deepEqual(
    [slip.data.register.building, slip.data.register.sheetNumbers, slip.data.register.visitedOn],
    ["0070", ["4200"], ["2026-11-09", "2026-11-10"]],
  );
  // Reference sheets are one proposal each, imported from the same place once confirmed.
  assert.deepEqual(
    [actions.find((a) => a.sheet === "Gamme").type, actions.find((a) => a.sheet === "Liste Clim").type],
    ["plan_import", "inventory_import"],
  );
  assert.equal(actions.find((a) => a.sheet === "Liste Clim").reason, undefined);
  assert.equal(actions.length, 5);
});

test("the client asset register imports each machine once under its own code", async () => {
  const file = reportWorkbook("biff8"),
    sites = [{ id: "north", name: "SITE NORD", trigram: "NRD" }];
  const assets = await readInventoryFile(file, sites);
  // "3 indoor units" and "1 VRV" announce the four lines that follow: counting both would double the fleet.
  assert.equal(assets.length, 4);
  assert.equal(assets.reduce((n, a) => n + a.quantity, 0), 4);
  assert.deepEqual(
    assets.map((a) => a.assetCode).slice(0, 3),
    ["GF-NRD-070-001", "SPLIT-NRD-070-010", "SPLIT-NRD-070-010-L7"],
  );
  assert.equal(assets[2].metadata.duplicateOfAssetCode, "SPLIT-NRD-070-010");
  assert.equal(new Set(assets.map((a) => a.assetCode)).size, 4);
  // Building-level facts apply to the machines listed under them.
  assert.ok(assets.every((a) => a.criticality === "P1" && a.occupant === "SERVICE TECHNIQUE"));
  assert.deepEqual(
    [assets[1].equipmentType, assets[1].buildingCode, assets[1].buildingName, assets[1].location],
    ["MULTI SPLIT", "70", "EXEMPLE", "Réserve"],
  );
  assert.equal(assets[1].metadata.equipmentNumber, "1010");
  // A BTU rating is not a kW value: keep the source text, do not convert silently.
  assert.equal(assets[1].powerKw, null);
  assert.equal(assets[1].metadata.powerSource, "9000 BTU");
  assert.equal(assets[1].metadata.coolingCapacityBtu, 9000);
  assert.equal(assets[1].metadata.coolingCapacityKw, 2.638);
  assert.equal(assets[0].comments, "Groupe en mauvais état");
  // The building line names the site ("NRD 0070 …") when its own site column is empty.
  await assert.rejects(readInventoryFile(file, []), /NRD/);

  const [plan] = await readMaintenanceFile(file);
  assert.equal(plan.periodicityMonths, 6);
  assert.equal(plan.checklist.length, 2);
});

test("register vocabulary is read conservatively", () => {
  assert.equal(registerState("TERMNER"), "done");
  assert.equal(registerState("CLOTURER A AL DID"), "done");
  assert.equal(registerState("EN FACTURATION"), "to_invoice");
  assert.equal(registerState("DEVIS A FAIIRE"), "open");
  assert.equal(registerState("ATTENTE BdeC"), "open");
  assert.equal(registerState("F"), "unknown");
  assert.equal(civilDate("12/11/2026"), "2026-11-12");
  assert.equal(civilDate("2026-11-12"), "2026-11-12");
  // Several dates, or a mistyped year, are kept as text rather than guessed.
  assert.equal(civilDate("04/11/2026 --- 12/10/2026"), null);
  assert.equal(civilDate("04/08/0202"), null);
  // The structured line keeps every visit day; the single-date reader still refuses to pick one.
  assert.deepEqual(civilDates("04/11/2026 --- 12/10/2026"), ["2026-10-12", "2026-11-04"]);
  assert.deepEqual(civilDates("03-04/11/2026"), ["2026-11-03", "2026-11-04"]);
  assert.equal(moneyCents("1,000.00 €"), 100000);
  assert.equal(moneyCents("1 000,50"), 100050);
  assert.equal(moneyCents("SPLIT"), null);
  assert.deepEqual(crew("DUPONT - MARTIN / DURAND"), ["DUPONT", "MARTIN", "DURAND"]);
  assert.equal(registerStage("DEVIS A FAIRE"), "quote_to_do");
  assert.equal(registerStage("ATTENTE BdeC"), "awaiting_order");
  assert.equal(registerStage("DEVIS", { purchaseOrder: "EJ_0000000001" }), "works_to_schedule");
  assert.equal(registerStage("EN TRAVAUX"), "in_progress");
  assert.equal(registerStage("", { recorded: true }), "unclear");
  assert.equal(civilDate("31/02/2026"), null);
  assert.deepEqual(locationCode("FMD- BAT 0517 - LOGEMENTS"), { site: "FMD", building: "0517" });
  assert.deepEqual(locationCode("LAC-0012 - VILLA"), { site: "LAC", building: "0012" });
  assert.deepEqual(locationCode("IPM-BAT XXXX - Logement 3"), { site: "IPM", building: "XXXX" });
  assert.equal(locationCode("IMMEUBLE PETIT MANOIR"), null);
});


test("an imported register files every dossier, open or closed, with its sites, machines and invoices", () =>
  runFixture("test/fixtures/company/maintenance-register.js", /Maintenance register import passed/));

test("maintenance hands a dossier to billing or sales and gets every outcome back on the work order", () =>
  runFixture("test/fixtures/company/team-dossiers.js", /Team dossiers passed/));

test("a declared register stage is confirmed with its evidence, and status mails leave only under a standing approval", () =>
  runFixture("test/fixtures/company/register-takeover.js", /Register takeover passed/));

test("a client sees only its own preventive planning and work orders, and can export them", () =>
  runFixture("test/fixtures/company/client-portal.js", /Client portal passed/));

test("a client link opens one client's view on this computer only, expires, and is revoked at once", () =>
  runFixture("test/fixtures/company/client-links.js", /Client links passed/));
test("a client reads its own history, calendar, requests and answers, and nothing outside the allow-list", () =>
  runFixture("test/fixtures/company/client-side.js", /Client side passed/));
test("a monthly client report is made from the allow-list, reaches the client only once approved, and can be withdrawn", () =>
  runFixture("test/fixtures/company/client-reports.js", /Client reports passed/));

test("a new installation and a new maintenance team hold no built-in data", () =>
  runFixture("test/fixtures/company/first-run.js", /First run passed/));
test("a workbook is read at import, tab by tab, and an import can be deleted", () =>
  runFixture("test/fixtures/company/import-control.js", /Import control passed/));
test("the brief counts from records, clients see only their own, proposals are decided by group", () =>
  runFixture("test/fixtures/company/maintenance-brief.js", /Maintenance brief passed/));
test("history findings name their records, measure lateness against the owner's instruction, and change nothing", () =>
  runFixture("test/fixtures/company/maintenance-history.js", /Maintenance history passed/));
test("a capture from the field waits for the owner, on the place the form chose, with only what its text carries", () =>
  runFixture("test/fixtures/company/field-capture.js", /Field capture passed/));

test("a technician's report is checked against its work order on arrival: complete it is filed once, incomplete it waits for the owner with what it lacks", () =>
  runFixture("test/fixtures/company/technician-page.js", /Technician page passed/));

// The report that is refused is on a phone and nowhere else, and a report whose times cannot be was typed wrong:
// neither may pass in silence. And the attestation of a maintenance states six things only the technician knows.
test("a technician's report names a work order that is theirs, has its times in order and carries the six items of its attestation; what is refused is said with the reason", () =>
  runFixture("test/fixtures/company/field-report-checks.js", /Field report checks passed/));
// Review 71-B. The owner reads, before printing, how many of the six items the technician's report holds: the window
// must be handed the list that counts them, not the brief's reading, which carries none.
test("the attestation list the window is handed says how many of the six items each maintenance's report holds", () => {
  const ipc = fs.readFileSync(new URL("../src/main/ipc/db.js", import.meta.url), "utf8");
  assert.match(ipc, /ipcMain\.handle\("db:gmao:attestations", \(_e, companyId\) => gmaoAttestations\.listed\(companyId\)\);/);
});
// Review 72-A. The technician completes a report on site, so the office must not read the same visit twice, and
// must never lose a report it already decided.
test("the phone is told what each plan asks and what its own report lacks; a report sent again to complete it takes the place of the one still waiting, and one decided or filed is never replaced", () =>
  runFixture("test/fixtures/company/field-report-resend.js", /Field report resend passed/));
// Review 73-A. The only account of a visit that took place must not stay on a phone because the office closed the
// work order, or gave it to a colleague, before the phone found a signal.
test("a report that arrives after its work order was closed or given to someone else is kept for the owner when its technician held the order during the visit, never filed by code and changing nothing on the order; one who never held it is refused", () =>
  runFixture("test/fixtures/company/field-report-late.js", /Field report late passed/));
// The recorded connector road: the product's own code from a client's mail to the visit in the calendar, against
// stand-in providers on this machine. The business reason is trust before the owner's real accounts are connected:
// each leg sends what it says, to whom the owner approved, once, and a rehearsal is never read as a delivery.
test("a request that arrives by mail becomes a work order, its approved message leaves by email and SMS, and the calendar holds the visit and follows it", () =>
  runFixture("test/fixtures/company/connector-road.js", /Connector road passed/));
test("a filed finding that calls for work is put to the owner as a quote to prepare, with its words and no figure", () =>
  runFixture("test/fixtures/company/quote-findings.js", /Quote findings passed/));
test("a client's agreement to a quote is recorded with who and when, and accepts nothing until the owner does", () =>
  runFixture("test/fixtures/company/quote-approvals.js", /Quote approvals passed/));
test("a client's export layout adds files in their format and shows them nothing more", () =>
  runFixture("test/fixtures/company/export-mappings.js", /Export mappings passed/));
test("a database from before the revamp takes every later migration and keeps the owner's data", () =>
  runFixture("test/fixtures/company/schema-upgrade.js", /Schema upgrade passed/, { connection: "test/fixtures/company/connection-upgrade.js" }));
test("sales entries reach the accounting file once, only after the invoice is sent, and only for their team", () =>
  runFixture("test/fixtures/company/accounting-export.js", /Accounting export passed/));
test("a refrigerant sheet is prepared from one dossier's own records and declares nothing", () =>
  runFixture("test/fixtures/company/fluid-forms.js", /Fluid forms passed/));
test("a two-year maintenance attestation is prepared from the equipment's last completed maintenance and sends nothing", () =>
  runFixture("test/fixtures/company/maintenance-attestations.js", /Maintenance attestations passed/));
test("the brief says what the regulated outputs owe, from the records, and a due maintenance is planned only on the owner's click and name", () =>
  runFixture("test/fixtures/company/regulated-brief.js", /Regulated brief passed/));
test("an imported manual answers with its page, only for the equipment it covers, and only for its team", () =>
  runFixture("test/fixtures/company/equipment-manuals.js", /Equipment manuals passed/));
test("a voicemail waits to be listened to, and only a person's own words about it are analysed", () =>
  runFixture("test/fixtures/company/call-recordings.js", /Call recordings passed/));
test("a proposed week sets slots only once accepted, checks what the owner changed, and sends nothing", () =>
  runFixture("test/fixtures/company/maintenance-week.js", /Maintenance week passed/));
test("policies fire as they read, mail follows the owner's routes, a layout is mapped once", () =>
  runFixture("test/fixtures/company/maintenance-automation.js", /Maintenance automation passed/));
test("instructions act as they read once told to, ungrounded text never leaves alone, autonomy is earned and revocable", () =>
  runFixture("test/fixtures/company/maintenance-actions.js", /Maintenance actions passed/));
test("notices name their records, drafts quote the records, answers cite them, client requests wait for the owner", () =>
  runFixture("test/fixtures/company/maintenance-notices.js", /Maintenance notices passed/));
// On a device set to the sites' clock, so the months of a period question are theirs.
test("a plan's due day and a contract's days begin where the sites are, not at UTC midnight", () =>
  runFixture("test/fixtures/company/site-days.js", /Site days passed/, { env: { TZ: "America/Martinique" } }));
test("an empty maintenance team is led to a useful brief in steps it can skip, read from its records", () =>
  runFixture("test/fixtures/company/first-steps.js", /First steps passed/));
test("a year of work for a maintenance company (1,000 work orders, 320 machines) opens in the time of a click", () =>
  runFixture("test/fixtures/company/volume.js", /Volume passed/));
