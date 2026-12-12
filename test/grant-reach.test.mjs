import test from "node:test";
import assert from "node:assert/strict";
import { TASK_GRANTABLE } from "../src/shared/taskGrants.js";
import { CLIENT_MESSAGES } from "../src/shared/clientMessages.js";
import { OPERATIONAL_ACTIONS } from "../src/services/company/operationalActions.js";
import { readFileSync } from "node:fs";
import { ACCEPTED, DEFS, OWNER_CALENDAR, OWNER_OUTPUTS, QUEUEING_NAMES, QUEUES_CLIENT_MESSAGE, SINKS, caseReach, clientOutputs, closure, engineOf, ownerOutputs, queuesClientMessage } from "./helpers/grant-reach.mjs";
import { runFixture } from "./helpers/company-fixture.mjs";

// "Allow for this task" lets a kind of work run again without asking, so it may only cover work that stays in the
// team's records. A grantable action whose engine moves a work order can make the contract's standing approval email
// the client: field.prepareWorkOrder planned a visit through transitionWorkOrder(id, "assigned") and its mail left on
// a grant, because the check named only gmao.transitionWorkOrder. Each grantable action is followed here from its
// engine through main; one that can queue a client message must be checked by main (shared/clientMessages.js) and is
// then asked every time on a contract that sends that status.
//
// Review 23: the reading follows the wrappers around a handler (gmaoMutation, and the flush it starts), the engine's
// local helpers, and knows every output that reaches a client, a technician or the public, not only the notification
// queue: the outbox, client and technician links and the portal, quote approvals through a link, a report on a
// client's page, and every network call. Two things it reaches are fine, and are said so where it stops:
// - the flush after a work order change sends only notifications already marked ready under a contract's standing
//   approval: the owner approved that policy;
// - a client seeing a work order's new state through an active portal link: the link is the owner's standing
//   publication.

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
  "field.followUp": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#addEvent"],
  "field.prepareWorkOrder": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#transitionWorkOrder"],
  "finance.listEvidence": ["renderer store#listCatalog"],
  "finance.readEvidence": ["renderer store#getRecord"],
  "gmao.addEvidence": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#addEvent"],
  "gmao.createWorkOrder": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#createWorkOrder"],
  "gmao.generateDocument": ["src/main/gmao/delivery.js#generateDocument"],
  "gmao.getDossier": ["src/main/db/repos/gmaoOperations.js#getDossier"],
  "gmao.scheduleWorkOrder": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#updateWorkOrder"],
  "gmao.searchWorkOrders": ["src/main/db/repos/gmaoOperations.js#searchWorkOrders"],
  "gmao.transitionWorkOrder": ["src/main/ipc/db.js#gmaoMutation", "src/main/db/repos/gmao.js#transitionWorkOrder"],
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
    const { unresolved } = engineOf(type, OPERATIONAL_ACTIONS);
    assert.deepEqual(unresolved, [], `${type}: every call of its engine is resolved`);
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

test("every output that reaches a client is known, the flush after a work order change is followed, and only checked actions reach one", () => {
  const sinks = new Set(SINKS.values());
  for (const what of ["queues a client message", "writes a message in the outbox", "opens or changes a client or technician link, or the portal",
    "asks a client to approve a quote through a link", "publishes a report on a client's page", "calls the network"]) assert.ok(sinks.has(what), what);
  for (const [key, what] of [["src/main/db/repos/gmao.js#saveNotification", "queues a client message"], ["src/main/db/repos/gmaoOperations.js#saveOutbox", "writes a message in the outbox"],
    ["src/main/db/repos/gmaoClientLinks.js#createLink", "opens or changes a client or technician link, or the portal"],
    ["src/main/db/repos/gmaoClientLinks.js#savePortalSettings", "opens or changes a client or technician link, or the portal"],
    ["src/main/gmao/delivery.js#sendOutbox", "calls the network"]]) assert.equal(SINKS.get(key), what, key);
  assert.ok([...SINKS.keys()].some((key) => key.startsWith("src/main/db/repos/gmaoTechnicianLinks.js#")), "a technician link is a sink");
  // The wrapper of every work order handler starts the flush; the reading follows it there and stops, accepted.
  const wrapper = closure(["src/main/ipc/db.js#gmaoMutation"], ACCEPTED);
  assert.ok(wrapper.has("src/main/gmao/delivery.js#sendStatusMails"));
  assert.ok(!wrapper.has("src/main/gmao/delivery.js#sendOutbox"), "the accepted flush is where the reading stops");
  assert.ok(closure(["src/main/ipc/db.js#gmaoMutation"]).has("src/main/gmao/delivery.js#sendOutbox"), "without the stop, the flush sends");
  // Only the two work order moves main checks reach a client; nothing else a task grant covers does.
  const reaching = Object.keys(REACHES).filter((type) => clientOutputs(REACHES[type]).length);
  assert.deepEqual(reaching.sort(), Object.keys(CLIENT_MESSAGES).sort(), JSON.stringify(Object.fromEntries(reaching.map((t) => [t, clientOutputs(REACHES[t])]))));
  // An engine case that calls what this reading cannot resolve is reported, so the test fails rather than passing blind.
  assert.deepEqual(caseReach("const x = await mysteryRepoCall(companyId, params); throw new Error('x');").unresolved, ["mysteryRepoCall"]);
});

// Review 73, D1. After a change to the team's work, main writes the planned visits in the calendar account the owner
// named (main/gmao/calendar.js). That is a call outside this device after work an agent can be granted: when it was
// added, four more grantable actions reached the network and this file failed. The answer is not a longer list of
// actions allowed to reach a client. The calendar is an output of its own kind, the owner's own account, and it is
// one only while four conditions hold. This test says which granted work reaches it, why that is allowed, and proves
// each condition.
test("a planned visit written in the owner's calendar is a known output: the granted work that reaches it, and the four conditions that keep it the owner's own", async () => {
  // The reading sees it. The pass calls the network, and without the stop the reading follows it to that call.
  assert.equal(OWNER_OUTPUTS.get(OWNER_CALENDAR), "writes a planned visit in the owner's calendar");
  assert.equal(SINKS.get(OWNER_CALENDAR), "calls the network");
  assert.ok(closure(["src/main/ipc/db.js#gmaoMutation"]).has("src/main/gmao/calendar.js#ask"), "without the stop, the pass asks the calendar");
  assert.ok(!closure(["src/main/ipc/db.js#gmaoMutation"], new Set([OWNER_CALENDAR])).has("src/main/gmao/calendar.js#ask"), "the stop is at the pass");

  // Which granted work reaches it: the six actions that change a work order through its handler, and no other.
  // - gmao.createWorkOrder, gmao.scheduleWorkOrder, field.prepareWorkOrder, gmao.transitionWorkOrder change what is
  //   planned (a visit appears, moves, is given to someone, is cancelled): the calendar must follow the plan.
  // - gmao.addEvidence and field.followUp change no slot. They reach the pass because every work order handler ends
  //   with it; the pass then finds nothing owed (calendar.due compares each visit with what the calendar holds).
  // Why that is allowed: none of them chooses whether, where or what is written. The pass reads the instruction and
  // the plan from the records; the action only caused a change to the plan, which its own card already covers.
  const reaching = Object.keys(REACHES).filter((type) => ownerOutputs(REACHES[type]).length);
  assert.deepEqual(reaching.sort(), ["field.followUp", "field.prepareWorkOrder", "gmao.addEvidence", "gmao.createWorkOrder", "gmao.scheduleWorkOrder", "gmao.transitionWorkOrder"]);
  for (const type of reaching) {
    assert.deepEqual(ownerOutputs(REACHES[type]), [`writes a planned visit in the owner's calendar · ${OWNER_CALENDAR}`], type);
    // Only through the wrapper: the action's own repository call never reaches a calendar.
    assert.ok(REACHES[type].includes("src/main/ipc/db.js#gmaoMutation"), `${type} reaches it through the work order handlers' wrapper`);
    assert.deepEqual(ownerOutputs(REACHES[type].filter((key) => key !== "src/main/ipc/db.js#gmaoMutation")), [], `${type}: its repository call writes in no calendar`);
  }
  // Nothing hides behind the stop: every output the pass reaches is the calendar's own code, and it queues no
  // client message.
  const behind = [...closure([OWNER_CALENDAR])];
  assert.deepEqual([...new Set(behind.filter((key) => SINKS.has(key)).map((key) => key.split("#")[0]))], ["src/main/gmao/calendar.js"]);
  assert.deepEqual(queuesClientMessage(behind), []);

  // Condition 4, in the source: the instruction is given, changed and taken back by one handler, which no engine of
  // a grantable action calls. (At run time the fixture below hands the granted work arguments that name a calendar.)
  const ipc = readFileSync(new URL("../src/main/ipc/db.js", import.meta.url), "utf8");
  const main = [...DEFS].filter(([key]) => !key.startsWith("src/main/db/repos/gmaoCalendar.js#"));
  // In main, only the IPC file can write the instruction, and only in its "db:gmao:calendar" handler.
  assert.deepEqual([...new Set(main.filter(([, body]) => /gmaoCalendar\s*\[|gmaoCalendar\.(?:save|remove)\s*\(|(?:INSERT INTO|UPDATE|DELETE FROM)\s+gmao_calendar_link\b/.test(body)).map(([key]) => key.split("#")[0]))], ["src/main/ipc/db.js"]);
  assert.equal((ipc.match(/gmaoCalendar\s*\[/g) || []).length, 1);
  const handler = ipc.slice(ipc.indexOf('ipcMain.handle("db:gmao:calendar"'), ipc.indexOf('ipcMain.handle("db:gmao:calendar"') + 500);
  assert.match(handler, /try \{ return gmaoCalendar\[method\]\(companyId, input \|\| \{\}\); \}/);
  // No grantable action's engine lands on that handler: the engines' entries are listed above, and none of them, nor
  // anything they call, is a function of the instruction's repository that writes.
  for (const [type, entries] of Object.entries(REACHES)) {
    const reach = closure(entries.filter((key) => DEFS.has(key)));
    for (const key of ["src/main/db/repos/gmaoCalendar.js#save", "src/main/db/repos/gmaoCalendar.js#remove"]) assert.ok(!reach.has(key), `${type} reaches ${key}`);
  }
  assert.deepEqual(Object.entries(OPERATIONAL_ACTIONS).filter(([, spec]) => spec.namespace === "gmao" && spec.method === "calendar").map(([type]) => type), []);
  // The renderer's engine of maintenance actions never calls the instruction's facade, and no grantable type names it.
  const engine = readFileSync(new URL("../src/services/company/gmao.js", import.meta.url), "utf8");
  assert.equal((engine.match(/(?<![\w.$])calendar\s*\(/g) || []).length, 0, "nothing in the engine's file calls the facade: the owner's settings do");
  assert.match(engine, /export const calendar = \(companyId, method, input\) => requireApi\(\)\.calendar\(companyId, method, input\);/);
  assert.deepEqual([...TASK_GRANTABLE].filter((type) => /calendar/i.test(type)), []);

  // Conditions 1 to 3, and 4 at run time, on the real pass with a transport that records and reaches nothing.
  await runFixture("test/fixtures/company/calendar-reach.js", /Calendar reach passed/);
});
