import assert from "node:assert/strict";
import http from "node:http";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { technicianCopy } from "../../../src/shared/technicianPage.js";

/**
 * A technician's report from the plant room to the dossier, with the real page in a real browser and the device's
 * own code behind the link: typed with no signal, kept through a reload, sent when the signal returns, taken once
 * though its answer was lost and the phone sent it again. Complete against its work order, it is filed with nobody
 * reading it. Lacking the photo its maintenance plan asks for, it is not filed: it is raised to the owner with what
 * it lacks. Every record is synthetic, and nothing leaves this machine.
 */
const { db } = get();
const id = "arrival", now = Date.now(), t = technicianCopy("fr");
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id, address: "1 rue des Essais", commune: "Lyon" });
// A repair has no maintenance plan; the yearly visit comes from one, which asks for a photo.
const repair = gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid" });
const plan = gmao.savePlan(id, { name: "Visite annuelle groupe froid", periodicityMonths: 12 });
const visit = gmao.createWorkOrder(id, { siteId: north.id, title: "Visite annuelle", type: "preventive", preventiveDueAt: now + 86400000, maintenancePlanId: plan.id });
for (const o of [repair, visit]) db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(o.id);
const made = technicians.createLink(id, { technician: "A. Martin", confirmed: true, approvedBy: "Owner", days: 30 }, now);
const count = (table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const quiet = { outbox: count("gmao_outbox"), actions: count("gmao_actions") }, states = () => db.prepare("SELECT status FROM gmao_work_orders WHERE company_id=? ORDER BY id").all(id).map((r) => r.status), before = states();
const sources = () => db.prepare("SELECT id, status, data FROM company_intake_sources WHERE company_id=? ORDER BY created_at").all(id).map((r) => ({ ...r, capture: JSON.parse(r.data).metadata.capture }));
const archives = (order) => casework.snapshot(id, { workOrderId: order.id }).records.filter((r) => r.kind === "archive");
const lines = (section) => brief(id, {}).sections[section].filter((l) => /^field_reports/.test(l.code));

// The device as a phone reaches it. `lose` drops an answer after the device has dealt with the request.
const portal = createClientPortal({ log: {} });
const wire = { posts: 0, lose: 0, answers: [] };
const server = http.createServer(async (req, res) => {
  const entry = req.method === "POST" && /\/entry$/.test(req.url.split("?")[0]);
  if (entry) wire.posts++;
  if (entry && wire.lose > 0 && String(req.headers.cookie || "").includes("bzd=")) {
    wire.lose--;
    await portal.handle(req, { headersSent: false, writeHead() { this.headersSent = true; }, end(body) { wire.answers.push(`lost ${body}`); } });
    return req.socket.destroy();
  }
  if (entry) { const end = res.end.bind(res); res.end = (body) => { wire.answers.push(String(body)); return end(body); }; }
  await portal.handle(req, res);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://localhost:${server.address().port}/t/${made.token}/`;
const until = async (what, said) => { for (const end = Date.now() + 20000; Date.now() < end;) { if (what()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Timed out waiting for ${said}`); };

const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener("controllerchange", r)))));
  const fill = async (job, work) => {
    await page.getByRole("button", { name: job }).click();
    // Today, in the first minutes of the day: whatever the hour this runs at, the visit is over when its report
    // arrives, and it is not dated before its work order, opened today (field-report-checks.js has those cases).
    await page.getByLabel(t.arrival).fill("00:00");
    await page.getByLabel(t.departure).fill("00:05");
    await page.getByLabel(t.work).fill(work);
    await page.getByLabel(t.signer).fill("C. Petit");
    await page.locator("canvas").scrollIntoViewIfNeeded();
    const box = await page.locator("canvas").boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 80, { steps: 5 }); await page.mouse.up();
  };

  // ── In the plant room, no signal: the report is kept on the phone, through a reload. ──────────────────────────
  await context.setOffline(true);
  await fill(/Fuite groupe froid/, "Recherche de fuite, brasure reprise sur la ligne liquide.");
  await page.getByRole("button", { name: t.send }).click();
  await page.getByText(t.kept).waitFor();
  await page.reload();
  await page.getByText(t.s_waiting).waitFor();
  assert.deepEqual([wire.posts, count("gmao_field_entries"), sources().length], [0, 0, 0]);

  // ── Signal back: it goes by itself. The device takes it, and its answer is lost on the way. ───────────────────
  wire.lose = 1;
  await context.setOffline(false);
  await until(() => count("gmao_field_entries") === 1 && wire.lose === 0, "the device to take the entry");
  // Complete against its work order (what was done, the site's drawn signature; a repair asks no photo): filed
  // at receipt, with nobody reading it.
  const filed = () => { const s = sources(); return [s.length, s[0]?.status, s[0]?.capture.checked, s[0]?.capture.photoRequired, s[0]?.capture.missing, archives(repair).length]; };
  assert.deepEqual(filed(), [1, "completed", true, false, [], 1]);
  // The phone never heard back, so it sends the report again: the device counts it once and files it once.
  await page.getByRole("button", { name: t.retry }).click({ timeout: 3000 }).catch(() => {});
  await page.getByText(t.s_waiting).waitFor({ state: "detached" });
  // The device knows the report it already took: it tells the phone so, and takes nothing more.
  assert.deepEqual([wire.answers[0], [...new Set(wire.answers.slice(1))]], ['lost {"status":"received"}', ['{"status":"duplicate"}']]);
  assert.deepEqual([count("gmao_field_entries"), count("company_intake_actions"), ...filed()], [1, 1, 1, "completed", true, false, [], 1]);
  const action = db.prepare("SELECT status, decision, error FROM company_intake_actions WHERE company_id=?").get(id);
  assert.deepEqual([action.status, action.decision, action.error], ["applied", intake.COMPLETE_REPORT, null]);
  assert.deepEqual(db.prepare("SELECT category FROM gmao_documents WHERE company_id=? AND work_order_id=?").all(id, repair.id).map((r) => r.category), ["evidence"]);
  assert.deepEqual(audit.all(id).filter((a) => /^gmao\.fieldEntry\./.test(a.action)).map((a) => a.action), ["gmao.fieldEntry.filed"]);
  // The owner is asked nothing about it: the brief reports it among what was done.
  assert.deepEqual([lines("decide"), lines("done").map((l) => [l.code, l.count, l.refs[0].workOrderId, l.refs[0].technician])], [[], [["field_reports_filed", 1, repair.id, "A. Martin"]]]);

  // ── The yearly visit, signed, with no photo: its maintenance plan asks for one. ───────────────────────────────
  await fill(/Visite annuelle/, "Visite annuelle : nettoyage des échangeurs, contrôle des pressions.");
  await page.getByRole("button", { name: t.send }).click();
  await until(() => count("gmao_field_entries") === 2, "the device to take the second report");
  assert.equal(wire.answers.at(-1), '{"status":"received"}');
  // The phone says what is true either way: the office has the report. Whether it was filed is the office's matter.
  await page.getByText(t.sentOk).waitFor();
  assert.equal(t.sentOk, "Envoyé. Le bureau l’a reçu.");
  if (process.env.BONZAI_SHOTS_DIR) {
    mkdirSync(process.env.BONZAI_SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.BONZAI_SHOTS_DIR}/technician-phone-sent-fr-375.png`, fullPage: true });
  }
  const held = sources().find((s) => s.capture.workOrderId === visit.id);
  assert.deepEqual([held.status, held.capture.checked, held.capture.photoRequired, held.capture.missing, archives(visit).length], ["review", true, true, ["photo"], 0]);
  // It is an exception: named to the owner with what it lacks, and filed only when the owner files it.
  const raised = lines("decide");
  assert.deepEqual(raised.map((l) => [l.code, l.count, l.refs[0].workOrderId, l.refs[0].sourceId, l.refs[0].signed, l.refs[0].photos, l.refs[0].missing]), [["field_reports_incomplete", 1, visit.id, held.id, true, 0, ["photo"]]]);
  assert.equal(lines("done")[0].count, 1);
  assert.ok(audit.all(id).some((a) => a.action === "gmao.fieldEntry.received" && /manque : photo/.test(a.note)));
  // Receiving and filing a report sends nothing, plans nothing and closes nothing.
  assert.deepEqual([{ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, states()], [quiet, before]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
}
console.log("Field report arrival passed");
