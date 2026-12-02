import test from "node:test";
import assert from "node:assert/strict";
import { routeCommand, commandTask, commandTasks, COMMAND_LABEL } from "../src/shared/maintenanceCommands.js";
import { routeCompanyWork } from "../src/shared/companyWorkRouting.js";

const team = ["CEO", "MaintenanceContractManager", "MaintenancePlanner", "DispatchCoordinator", "DocumentController", "BillingController"];

test("an instruction goes to a role the team has, by its own words", () => {
  assert.deepEqual(routeCommand("Prépare le devis pour la courroie de la CTA-01", team), { role: "BillingController", matched: true });
  assert.deepEqual(routeCommand("Reschedule next week's preventive visits on the north site", team), { role: "MaintenancePlanner", matched: true });
  assert.deepEqual(routeCommand("Affecte un technicien à la fuite du site nord", team), { role: "DispatchCoordinator", matched: true });
  // The analysis a history finding prepares is read like any other instruction.
  assert.deepEqual(routeCommand("Analyse les 3 pannes de CTA-01 sur 180 jours et propose une suite.", team), { role: "MaintenancePlanner", matched: true });
  // Nothing recognised: the planner takes it, and the screen says the role was not read from the words.
  assert.deepEqual(routeCommand("Fais le point avec moi", team), { role: "MaintenancePlanner", matched: false });
  // A role the team does not have is never chosen, whatever the words say.
  assert.deepEqual(routeCommand("Prépare le devis", ["CEO", "MaintenancePlanner"]), { role: "MaintenancePlanner", matched: false });
  assert.deepEqual(routeCommand("Prépare le devis", ["CEO"]), { role: "CEO", matched: false });
  assert.equal(routeCommand("Prépare le devis", []).role, null);
});

test("the task is the owner's words, handed to the existing task loop", () => {
  const task = commandTask("  Relance   le client ACME pour le bon signé ", "DocumentController");
  assert.deepEqual([task.title, task.description, task.assigneeRole, task.createdBy, task.labels], ["Relance le client ACME pour le bon signé", "Relance le client ACME pour le bon signé", "DocumentController", "user", [COMMAND_LABEL]]);
  assert.equal(commandTask("x".repeat(300), "CEO").title.length, 118);
  assert.throws(() => commandTask("   ", "CEO"), /Write what/);
  assert.throws(() => commandTask("Do it", null), /no role/);
  // The team's own routing of work keeps the mark that brings the task back to the brief.
  assert.ok(routeCompanyWork(task, [{ key: "maintenance", view: "issues" }]).includes(COMMAND_LABEL));
});

test("the brief follows what it handed over until it is settled", () => {
  const issue = (id, status, at, labels = [COMMAND_LABEL]) => ({ id, status, labels, createdAt: at, updatedAt: at });
  const shown = commandTasks([issue("old-done", "done", 10), issue("fresh-done", "done", 200), issue("open", "open", 5), issue("other", "open", 300, [])], 100);
  assert.deepEqual(shown.map((i) => i.id), ["fresh-done", "open"]);
});
