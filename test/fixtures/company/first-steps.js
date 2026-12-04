import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as automation from "../../../src/main/db/repos/gmaoAutomation.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as links from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as first from "../../../src/main/db/repos/gmaoFirstRun.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { readWorkbookNow } from "../../../src/main/gmao/readWorkbook.js";
import { firstRun } from "../../../src/shared/maintenanceFirstRun.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "first", other = "elsewhere";
for (const team of [id, other]) companies.save({ ...makeCharter({ name: team, mission: "Maintain client sites" }), id: team, name: team, status: "paused", roles: { CEO: { companion: "a" } } });
const status = (run = first.state(id)) => Object.fromEntries(run.steps.map((s) => [s.key, s.status]));

// An empty team is shown where to start, and only what can be started is asked of it.
assert.deepEqual(status(), { register: "todo", layout: "waiting", mailbox: "todo", clientLink: "waiting" });
assert.deepEqual([first.state(id).visible, first.state(id).next, first.state(id).done], [true, "register", 0]);
assert.throws(() => first.state("nobody"), /Team not found/);

// The register arrives with columns nothing recognises: nothing is guessed, and the guide says
// exactly what waits for the owner.
const book = (rows) => {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([["Ticket", "Où", "Quoi", "Avancement", "Reçu le"], ...rows]), "Tickets");
  return XLSX.write(b, { type: "buffer", bookType: "xlsx" });
};
const blob = blobs.write(book([["T-0001", "NRD 0001 - Hall", "Climatisation en panne", "EN COURS", "2026-11-02"]]), "xlsx", { source: "company-intake", sourceId: id });
const source = await readWorkbookNow(id, intake.ingest(id, { name: "tickets.xlsx", blobId: blob.id, ext: "xlsx", chunks: [""], needsExtraction: true }));
assert.deepEqual([status().register, status().layout, first.state(id).facts.unmapped, first.state(id).next], ["todo", "todo", 1, "register"]);

// Mapped once, the same file becomes sites and work orders, and the brief has something to say.
automation.saveLayout(id, { headers: source.unmapped[0].headers, role: "corrective", columns: { reference: "Ticket", location: "Où", request: "Quoi", state: "Avancement", requestedOn: "Reçu le" } });
intake.rereadTables(id, { id: source.id, sheets: {} });
assert.deepEqual([status().register, status().layout, first.state(id).facts.orders], ["done", "done", 1]);
assert.equal(brief(id, { now: Date.UTC(2026, 10, 20, 12) }).empty, false);
assert.equal(first.state(id).next, "mailbox");
// No client yet: the last step waits, says so, and can still be left aside.
assert.equal(status().clientLink, "waiting");
const client = ops.saveClient(id, { name: "ACME" });

// The mailbox can be left for later: skipping changes nothing else and can be taken back.
assert.throws(() => first.skip(id, { step: "everything" }), /Unknown first step/);
assert.equal(status(first.skip(id, { step: "mailbox" })).mailbox, "skipped");
assert.equal(status(first.skip(id, { step: "mailbox", skipped: false })).mailbox, "todo");
first.skip(id, { step: "mailbox" });
assert.deepEqual([first.state(id).visible, first.state(id).complete, first.state(id).next], [true, false, "clientLink"]);
// A mailbox that is connected but switched off is not a connected mailbox; one that runs is, skipped or not.
db.prepare("INSERT INTO company_intake_mailboxes(id,company_id,data,updated_at) VALUES('m1',?,?,?)").run(id, JSON.stringify({ connectorId: "m1", kind: "gmail", enabled: false }), Date.now());
assert.equal(status().mailbox, "skipped");
db.prepare("UPDATE company_intake_mailboxes SET data=? WHERE id='m1'").run(JSON.stringify({ connectorId: "m1", kind: "gmail", enabled: true }));
assert.equal(status().mailbox, "done");

// The first client link closes the guide: it leaves the screen without being told to.
assert.equal(status().clientLink, "todo");
links.createLink(id, client.id, { confirmed: true, approvedBy: "Owner", days: 30 });
assert.deepEqual([status().clientLink, first.state(id).complete, first.state(id).visible], ["done", true, false]);

// Putting the guide away is the owner's choice at any point, and it can come back.
assert.deepEqual([first.dismiss(other).visible, first.dismiss(other).dismissed], [false, true]);
assert.equal(first.dismiss(other, { dismissed: false }).visible, true);
// Another team's records never count.
assert.deepEqual(status(first.state(other)), { register: "todo", layout: "waiting", mailbox: "todo", clientLink: "waiting" });

// The rule itself: skipped steps count as settled, done wins over skipped, unknown keys are ignored.
const rule = firstRun({ orders: 3, sites: 1, clients: 1 }, { skipped: ["register", "mailbox", "clientLink", "nothing"] });
assert.deepEqual([Object.fromEntries(rule.steps.map((s) => [s.key, s.status])), rule.complete, rule.visible], [{ register: "done", layout: "done", mailbox: "skipped", clientLink: "skipped" }, true, false]);
// A team that enters its clients by hand and skips the register is not held on a step that never comes.
assert.equal(firstRun({ clients: 1 }, { skipped: ["register", "mailbox", "clientLink"] }).complete, true);
console.log("First steps passed");
