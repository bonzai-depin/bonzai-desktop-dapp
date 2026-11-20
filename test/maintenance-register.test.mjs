import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { build } from "esbuild";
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

    // Finished work is history: proposed as an archive that a person validates, never a live order.
    const [done] = row(5);
    assert.equal(done.type, "maintenance_document");
    assert.equal(done.data.occurredOn, "2026-11-06");
    assert.deepEqual(done.data.references.map((r) => [r.type, r.issuer, r.year]), [
      ["OI", "ACME", 2026],
      ["EUREKA", "ACME", 2026],
    ]);
    assert.deepEqual(done.data.register.technicians, ["DUPONT", "MARTIN"]);
    assert.equal(done.data.register.stage, "done");
    assert.match(done.data.description, /Technicien\(s\) : DUPONT - MARTIN/);
    normalizeMaintenanceDocument(done.data);

    // Accepted but not invoiced: history plus a real billing task, with the amounts kept.
    const billing = row(6);
    assert.deepEqual(billing.map((a) => a.type), ["maintenance_document", "task"]);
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

    // Already invoiced: nothing left to do.
    assert.deepEqual(row(7).map((a) => a.type), ["maintenance_document"]);

    // Lines that cannot be mapped are held with their reason instead of disappearing.
    assert.match(row(8)[0].reason, /annulée/);
    assert.match(row(9)[0].reason, /État non reconnu « SPLIT 12000 BTU »/);
    assert.match(row(10)[0].reason, /sans état/);
    for (const n of [8, 9, 10]) assert.ok(row(n)[0].confidence < 0.9);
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
    assert.equal(campaign(4)[0].type, "maintenance_document");
    assert.match(campaign(4)[0].data.description, /Quantité \(colonne sans titre\) : 7/);
    assert.equal(campaign(5)[0].type, "task");
    assert.equal(
      campaign(5)[0].data.title,
      "Planifier : Maintenance préventive — NRD 0002 BUREAUX",
    );
    assert.deepEqual(campaign(5)[0].data.campaign, { site: "NRD", building: "0002", location: "NRD 0002 BUREAUX" });
    assert.equal(campaign(5)[0].data.register.units, 83);
    assert.equal(campaign(6)[0].data.site, "SUD");
    assert.equal(campaign(7).length, 0);

    // Every archive proposal satisfies the evidence schema it will be reviewed against.
    for (const a of actions.filter((a) => a.type === "maintenance_document"))
      normalizeMaintenanceDocument(a.data);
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

  // A field finding does not open work by itself: the owner confirms it.
  const sheet = actions.filter((a) => a.sheet === "Groupe");
  assert.deepEqual(sheet.map((a) => a.type), ["equipment", "work_order"]);
  assert.equal(sheet[0].data.serialNumber, "9900001");
  assert.match(sheet[0].reason, /rapprochez/);
  assert.match(sheet[1].data.title, /^Prévoir le remplacement à court terme/);
  assert.match(sheet[1].data.description, /fuites sur le condenseur/);
  assert.ok(sheet.every((a) => a.confidence < 0.9));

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

async function runFixture(entry, passed) {
  const folder = fs.mkdtempSync(path.join(process.cwd(), ".company-tests-"));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "bonzai-company-fixture-"));
  try {
    const outfile = path.join(folder, "integration.mjs");
    await build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      logLevel: "silent",
      plugins: [
        {
          name: "isolated-company-database",
          setup(builder) {
            const stubs = {
              "memory.service.js":
                'export const memoryService = { buildRecallContext: async () => "" };',
              "smartAgentCatalog.js":
                'export async function loadSmartAgents() {} export const smartAgentCatalog = { agents: [{ id: "fixture-agent", assignedWorkflowIds: [] }] };',
              "agentWorkflows.js":
                "export async function getAvailableAgentWorkflows() { return []; } export function getAgentWorkflowIds() { return []; }",
              "createCapabilities.js":
                'export const CREATE_ACTION_GUIDE = "", CREATE_PIPELINES = ["text"]; export async function executeCreation() { throw new Error("No model generation in persistence fixture"); }',
              "workflowExecution.js":
                'export async function executeCompanyWorkflow() { throw new Error("Workflow runtime is covered separately"); }',
              "smartAgentJobs.service.js":
                'export async function actOnSmartAgentJob() { throw new Error("No network actions in fixture"); } export const withdrawAgentJobPayment = actOnSmartAgentJob;',
            };
            builder.onResolve({ filter: /\.js$/ }, (args) =>
              Object.hasOwn(stubs, path.basename(args.path))
                ? { path: path.basename(args.path), namespace: "dispatcher-runtime" }
                : null,
            );
            builder.onLoad(
              { filter: /.*/, namespace: "dispatcher-runtime" },
              (args) => ({ contents: stubs[args.path], loader: "js" }),
            );
            builder.onResolve({ filter: /connection\.js$/ }, (args) =>
              args.importer.includes("/src/main/")
                ? { path: path.resolve("test/fixtures/company/connection.js") }
                : null,
            );
            builder.onResolve({ filter: /^electron$/ }, () => ({
              path: "electron",
              namespace: "test-runtime",
            }));
            builder.onLoad({ filter: /.*/, namespace: "test-runtime" }, () => ({
              contents: `export const app = { getPath: () => ${JSON.stringify(data)} };`,
              loader: "js",
            }));
          },
        },
      ],
    });
    const result = spawnSync(require("electron"), [outfile], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 120000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, passed);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
  }
}

test("an imported register creates received work orders, dispatches them and keeps history for review", () =>
  runFixture("test/fixtures/company/maintenance-register.js", /Maintenance register import passed/));

test("maintenance hands a dossier to billing or sales and gets every outcome back on the work order", () =>
  runFixture("test/fixtures/company/team-dossiers.js", /Team dossiers passed/));

test("a declared register stage is confirmed with its evidence, and status mails leave only under a standing approval", () =>
  runFixture("test/fixtures/company/register-takeover.js", /Register takeover passed/));
