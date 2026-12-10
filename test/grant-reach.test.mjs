import test from "node:test";
import assert from "node:assert/strict";
import { TASK_GRANTABLE } from "../src/shared/taskGrants.js";
import { CLIENT_MESSAGES } from "../src/shared/clientMessages.js";
import { OPERATIONAL_ACTIONS } from "../src/services/company/operationalActions.js";
import { DEFS, QUEUEING_NAMES, QUEUES_CLIENT_MESSAGE, closure, engineOf, queuesClientMessage } from "./helpers/grant-reach.mjs";

// "Allow for this task" lets a kind of work run again without asking, so it may only cover work that stays in the
// team's records. A grantable action whose engine moves a work order can make the contract's standing approval email
// the client: field.prepareWorkOrder planned a visit through transitionWorkOrder(id, "assigned") and its mail left on
// a grant, because the check named only gmao.transitionWorkOrder. Each grantable action is followed here from its
// engine through main; one that can queue a client message must be checked by main (shared/clientMessages.js) and is
// then asked every time on a contract that sends that status.

// Each grantable action and the main functions its engine calls. A change of engine changes this list on purpose.
const REACHES = {
  "billing.exportDossier": ["src/main/db/repos/companyBilling.js#exportDossier"],
  "billing.exportSubcontractorDossier": ["src/main/db/repos/companyBilling.js#exportSubcontractorDossier"],
  "billing.snapshot": ["src/main/db/repos/companyBilling.js#snapshot"],
  "browser.inspect": ["src/main/companyBrowser.js#inspect"],
  "casework.assetHistory": ["src/main/db/repos/gmaoCasework.js#assetHistory"],
  "casework.findMatches": ["src/main/db/repos/gmaoCasework.js#findMatches"],
  "casework.history": ["src/main/db/repos/gmaoCasework.js#history"],
  "casework.partCostSummary": ["src/main/db/repos/gmaoCasework.js#partCostSummary"],
  "casework.previewQuote": ["src/main/db/repos/gmaoCasework.js#previewQuote"],
  "casework.saveRecord": ["src/main/db/repos/gmaoCasework.js#saveRecord"],
  "casework.saveSiteAlias": ["src/main/db/repos/gmaoCasework.js#saveSiteAlias"],
  "casework.snapshot": ["src/main/db/repos/gmaoCasework.js#snapshot"],
  "casework.stockMovements": ["src/main/db/repos/gmaoCasework.js#stockMovements"],
  "field.followUp": ["src/main/db/repos/gmao.js#addEvent"],
  "field.prepareWorkOrder": ["src/main/db/repos/gmao.js#transitionWorkOrder"],
  "finance.listEvidence": ["renderer store#listCatalog"],
  "finance.readEvidence": ["renderer store#getRecord"],
  "gmao.addEvidence": ["src/main/db/repos/gmao.js#addEvent"],
  "gmao.createWorkOrder": ["src/main/db/repos/gmao.js#createWorkOrder"],
  "gmao.generateDocument": ["src/main/gmao/delivery.js#generateDocument"],
  "gmao.getDossier": ["src/main/db/repos/gmaoOperations.js#getDossier"],
  "gmao.scheduleWorkOrder": ["src/main/db/repos/gmao.js#updateWorkOrder"],
  "gmao.searchWorkOrders": ["src/main/db/repos/gmaoOperations.js#searchWorkOrders"],
  "gmao.transitionWorkOrder": ["src/main/db/repos/gmao.js#transitionWorkOrder"],
  "grants.attachDocument": ["src/main/ipc/db.js#attachDocument"],
  "grants.draftDocument": ["src/main/ipc/db.js#draftDocument"],
  "grants.portalPackage": ["src/main/db/repos/companyGrants.js#portalPackage"],
  "grants.readDocument": ["src/main/ipc/db.js#readDocument"],
  "grants.snapshot": ["src/main/db/repos/companyGrants.js#snapshot"],
  "intake.readRecord": ["src/main/db/repos/companyIntake.js#readRecord"],
  "intake.readSource": ["src/main/db/repos/companyIntake.js#readSource"],
  "intake.snapshot": ["src/main/db/repos/companyIntake.js#snapshot"],
  "maintenance.monographicSheet": ["src/main/db/repos/gmaoMaintenance.js#monographicSheet"],
  "maintenance.planRoute": ["src/main/db/repos/gmaoMaintenance.js#planRoute"],
  "maintenance.prepareReportTask": ["src/main/db/repos/gmaoMaintenance.js#prepareReportTask"],
  "maintenance.saveRecord": ["src/main/db/repos/gmaoMaintenance.js#saveRecord"],
  "maintenance.snapshot": ["src/main/db/repos/gmaoMaintenance.js#snapshot"],
  "purchasing.saveEquipment": ["src/main/db/repos/purchasing.js#saveEquipment"],
  "purchasing.saveItem": ["src/main/db/repos/purchasing.js#saveItem"],
  "purchasing.savePreference": ["src/main/db/repos/purchasing.js#savePreference"],
  "purchasing.saveRequest": ["src/main/db/repos/purchasing.js#saveRequest"],
  "purchasing.saveRfq": ["src/main/db/repos/purchasing.js#saveRfq"],
  "purchasing.saveSupplier": ["src/main/db/repos/purchasing.js#saveSupplier"],
  "purchasing.snapshot": ["src/main/db/repos/purchasing.js#snapshot"],
  "records.listSharedEvidence": ["src/main/db/repos/recordOperations.js#listSharedEvidence"],
  "records.messageTarget": ["src/main/db/repos/recordOperations.js#messageTarget"],
  "records.partsForOrders": ["src/main/db/repos/partTraceability.js#partsForOrders"],
  "records.prepareMessage": ["src/main/gmao/recordDelivery.js#prepareMessage"],
  "records.readSharedEvidence": ["src/main/db/repos/recordOperations.js#readSharedEvidence"],
  "records.saveReminder": ["src/main/db/repos/recordOperations.js#saveReminder"],
  "records.snapshot": ["src/main/db/repos/recordOperations.js#snapshot"],
  "sales.saveRecord": ["src/main/db/repos/companySales.js#saveRecord"],
  "sales.snapshot": ["src/main/db/repos/companySales.js#snapshot"],
  "team.directory": ["src/main/db/repos/teamCommunication.js#directory"],
  "team.listDossiers": ["src/main/db/repos/teamDossiers.js#listDossiers"],
  "team.readConversation": ["src/main/db/repos/teamCommunication.js#read"],
  "team.readDossier": ["src/main/db/repos/teamDossiers.js#readDossier"],
  "team.readProcurement": ["src/main/db/repos/teamCommunication.js#readProcurement"],
  "tenders.attachDocument": ["src/main/connectors/publicTenders.js#attachDocument"],
  "tenders.draftDocument": ["src/main/connectors/publicTenders.js#draftDocument"],
  "tenders.prepareResponse": ["src/main/db/repos/companyTenders.js#prepareResponse"],
  "tenders.readDocument": ["src/main/connectors/publicTenders.js#readDocument"],
  "tenders.saveNotice": ["src/main/db/repos/companyTenders.js#saveNotice"],
  "tenders.saveResponse": ["src/main/db/repos/companyTenders.js#saveResponse"],
  "tenders.snapshot": ["src/main/db/repos/companyTenders.js#snapshot"],
  "tenders.startResponse": ["src/main/db/repos/companyTenders.js#startResponse"],
};

test("every grantable action is listed with the main functions its engine calls", () => {
  assert.deepEqual(Object.keys(REACHES).sort(), [...TASK_GRANTABLE].sort(), "a new grantable action is listed here");
  for (const [type, listed] of Object.entries(REACHES)) {
    const { engine, entries } = engineOf(type, OPERATIONAL_ACTIONS);
    assert.ok(engine, `${type}: its engine is found`);
    assert.deepEqual(entries, listed, `${type}: the engine calls what is listed`);
    for (const key of entries) assert.ok(key.startsWith("renderer store#") || DEFS.has(key), `${type}: ${key} is a function in main`);
  }
});

test("a grantable action that can queue a client message has main's check, read where its engine reads", () => {
  const queueing = Object.keys(REACHES).filter((type) => queuesClientMessage(REACHES[type]).length);
  for (const type of queueing) assert.ok(Object.hasOwn(CLIENT_MESSAGES, type), `${type} can queue a client message: ${queuesClientMessage(REACHES[type])[0]}`);
  for (const type of Object.keys(CLIENT_MESSAGES)) assert.ok(queueing.includes(type), `${type} is checked because it can queue one`);
  assert.deepEqual(queueing.sort(), ["field.prepareWorkOrder", "gmao.transitionWorkOrder"]);
  // Where each engine reads the work order and the status it moves it to.
  assert.deepEqual(CLIENT_MESSAGES["field.prepareWorkOrder"]({ jobId: "wo-7" }), { workOrderId: "wo-7", status: "assigned" });
  assert.deepEqual(CLIENT_MESSAGES["gmao.transitionWorkOrder"]({ workOrderId: "wo-7", status: "on_site" }), { workOrderId: "wo-7", status: "on_site" });
  assert.equal(CLIENT_MESSAGES["gmao.transitionWorkOrder"]({ workOrderId: "wo-7", status: "on_site", notifyCustomer: false }), null);
});

test("the reading follows calls across files, through handed-in repos, to the row a standing approval sends", () => {
  assert.deepEqual(QUEUES_CLIENT_MESSAGE, ["src/main/db/repos/gmao.js#saveNotification"]);
  const moved = closure(["src/main/db/repos/gmao.js#transitionWorkOrder"]);
  assert.ok(moved.has("src/main/db/repos/gmao.js#queueCustomerNotification"));
  // Another repo reaches it through a namespace import: an imported intake moves its order.
  assert.ok(closure(["src/main/db/repos/intakeRecords.js#applyIntakeRecord"]).has("src/main/db/repos/gmao.js#transitionWorkOrder"));
  // A call through an object this reading cannot follow (repo.transitionWorkOrder(...)) counts by its name, and only a
  // repo's own name counts: seen.add(...) is not a repo call.
  assert.ok(QUEUEING_NAMES.has("transitionWorkOrder") && QUEUEING_NAMES.has("recordServiceAcceptance"));
  assert.ok(!QUEUEING_NAMES.has("add") && !QUEUEING_NAMES.has("apply"));
  assert.equal(REACHES["tenders.saveNotice"][0], "src/main/db/repos/companyTenders.js#saveNotice", "a factory serves the repo it is handed");
});
