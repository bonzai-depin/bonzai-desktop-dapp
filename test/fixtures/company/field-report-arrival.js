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
 * reading it. Lacking the photo its maintenance plan asks for, the phone says so before the technician leaves the
 * site, with no signal; sent as it is, it is not filed: it is raised to the owner with what it lacks, and the phone
 * shows the device's finding. Completed from the phone, with nothing retyped, it takes the place of the one that
 * waited and is filed. And a report typed in the plant room for a work order the office cancelled meanwhile is not
 * lost: the device takes it and keeps it for the owner's reading, with what happened. Every record is synthetic, and
 * nothing leaves this machine.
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

// The device as a phone reaches it. `lose` drops an answer after the device has dealt with the request. `down` is
// the plant room, and it is made true on the wire: every connection is destroyed, nothing is counted and nothing
// is answered. The browser's own offline emulation is not used (review 74-D3): under load it once let a request
// leave a page just reloaded "offline", and the page sends whatever it believes, which is right on a phone, where
// what the browser believes about the network is not to be trusted. The page is told as a phone tells it instead:
// navigator.onLine and the offline and online events (see `signal`), and a reload with no signal is served from
// the page's own cache. `posts` counts the entries the device was asked to take.
const portal = createClientPortal({ log: {} });
const wire = { posts: 0, lose: 0, answers: [], down: false };
const server = http.createServer(async (req, res) => {
  if (wire.down) return req.socket.destroy();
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

// A step that never ends would be killed by the harness with nothing said. It says where it stood instead.
let at = "the browser to start";
setTimeout(() => { console.error(`Field report arrival: nothing moved for 100 s while waiting for ${at}`); process.exit(1); }, 100000).unref();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
  // What the phone says of its signal is the test's to set, and is kept through a reload (the tab's name is).
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => window.name !== "no-signal" }));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  at = "the phone's page and its cache";
  await page.goto(url);
  await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
  // The page's own worker holds the page for a reload with no signal: the run goes on once it controls the page.
  // The wait has an end, and says what the worker was doing if it never took the page (it had none, and under a
  // loaded machine the run once stood here until the harness stopped it, with nothing said).
  const controlled = await page.evaluate(() => Promise.race([
    navigator.serviceWorker.ready.then(() => new Promise((r) => (navigator.serviceWorker.controller ? r("ok") : navigator.serviceWorker.addEventListener("controllerchange", () => r("ok"))))),
    new Promise((r) => setTimeout(r, 20000)).then(async () => { const g = await navigator.serviceWorker.getRegistration(); return JSON.stringify({ registered: !!g, installing: g?.installing?.state || null, waiting: g?.waiting?.state || null, active: g?.active?.state || null, kept: await caches.keys() }); }),
  ]));
  assert.equal(controlled, "ok", `The page's worker did not take the page in 20 s: ${controlled}`);
  // The wire first, then the phone: the page sends the moment it hears the signal is back.
  const signal = async (on) => {
    wire.down = !on;
    await page.evaluate((on) => { window.name = on ? "" : "no-signal"; window.dispatchEvent(new Event(on ? "online" : "offline")); }, on);
  };
  // What the phone lists under "Your entries", once the page has drawn it: the list is redrawn after each answer,
  // and read in the middle of that it is empty. So the list is waited for, then compared.
  const listed = async (states) => {
    const read = () => page.locator("li.card").evaluateAll((list) => list.map((li) => li.querySelector("span").textContent));
    let seen = await read();
    for (const end = Date.now() + 20000; Date.now() < end && JSON.stringify(seen) !== JSON.stringify(states);) { await new Promise((r) => setTimeout(r, 50)); seen = await read(); }
    assert.deepEqual(seen, states);
  };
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

  at = "the report kept with no signal, through a reload";
  // ── In the plant room, no signal: the report is kept on the phone, through a reload. ──────────────────────────
  await signal(false);
  await fill(/Fuite groupe froid/, "Recherche de fuite, brasure reprise sur la ligne liquide.");
  await page.getByRole("button", { name: t.send }).click();
  await page.getByText(t.kept).waitFor();
  await page.reload();
  await page.getByText(t.s_waiting).waitFor();
  assert.deepEqual([wire.posts, count("gmao_field_entries"), sources().length], [0, 0, 0]);

  at = "the report sent when the signal returns, its answer lost";
  // ── Signal back: it goes by itself. The device takes it, and its answer is lost on the way. ───────────────────
  wire.lose = 1;
  await signal(true);
  await until(() => count("gmao_field_entries") === 1 && wire.lose === 0, "the device to take the entry");
  // Complete against its work order (what was done, the site's drawn signature; a repair asks no photo): filed
  // at receipt, with nobody reading it.
  const filed = () => { const s = sources(); return [s.length, s[0]?.status, s[0]?.capture.checked, s[0]?.capture.photoRequired, s[0]?.capture.missing, archives(repair).length]; };
  assert.deepEqual(filed(), [1, "completed", true, false, [], 1]);
  // The phone never heard back, so it sends the report again: the device counts it once and files it once.
  await page.getByRole("button", { name: t.retry }).click({ timeout: 3000 }).catch(() => {});
  await page.getByText(t.s_waiting).waitFor({ state: "detached" });
  // The device knows the report it already took: it tells the phone so, and takes nothing more.
  // Its answer says, both times, what it found the report to lack: nothing. The phone shows that, though the
  // first answer never reached it.
  assert.deepEqual([wire.answers[0], [...new Set(wire.answers.slice(1))]], ['lost {"status":"received","missing":[]}', ['{"status":"duplicate","missing":[]}']]);
  await page.getByText(t.gotComplete, { exact: true }).waitFor();
  assert.equal(t.gotComplete, "Reçu, complet");
  assert.deepEqual([count("gmao_field_entries"), count("company_intake_actions"), ...filed()], [1, 1, 1, "completed", true, false, [], 1]);
  const posted = wire.posts;
  const action = db.prepare("SELECT status, decision, error FROM company_intake_actions WHERE company_id=?").get(id);
  assert.deepEqual([action.status, action.decision, action.error], ["applied", intake.COMPLETE_REPORT, null]);
  assert.deepEqual(db.prepare("SELECT category FROM gmao_documents WHERE company_id=? AND work_order_id=?").all(id, repair.id).map((r) => r.category), ["evidence"]);
  assert.deepEqual(audit.all(id).filter((a) => /^gmao\.fieldEntry\./.test(a.action)).map((a) => a.action), ["gmao.fieldEntry.filed"]);
  // The owner is asked nothing about it: the brief reports it among what was done.
  assert.deepEqual([lines("decide"), lines("done").map((l) => [l.code, l.count, l.refs[0].workOrderId, l.refs[0].technician])], [[], [["field_reports_filed", 1, repair.id, "A. Martin"]]]);

  at = "the yearly visit typed with no photo and no signal";
  // ── The yearly visit, signed, with no photo, in the plant room again: its maintenance plan asks for one. ──────
  const work = "Visite annuelle : nettoyage des échangeurs, contrôle des pressions.", lacksPhoto = t.lacks.replace("{list}", t.g_photo);
  assert.equal(lacksPhoto, "Il manque : la photo demandée par son plan de maintenance");
  const shot = async (name) => {
    if (!process.env.BONZAI_SHOTS_DIR) return;
    mkdirSync(process.env.BONZAI_SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.BONZAI_SHOTS_DIR}/${name}.png`, fullPage: true });
  };
  const kept = () => page.evaluate(() => new Promise((ok) => { const r = indexedDB.open("bz-field" + location.pathname); r.onsuccess = () => { const q = r.result.transaction("entries").objectStore("entries").getAll(); q.onsuccess = () => ok(q.result.map((e) => [e.state, e.lacks || null, e.gaps || null, !!e.payload])); }; }));
  await signal(false);
  await fill(/Visite annuelle/, work);
  await page.getByRole("button", { name: t.send, exact: true }).click();
  // The phone holds what the plan asks, so it says what is missing where the technician can still take the photo,
  // with no signal and in the words the office reads. Nothing is kept or sent yet, and nothing is blocked.
  await page.getByRole("alert").filter({ hasText: `${lacksPhoto}.` }).waitFor();
  assert.equal(await page.getByRole("alert").filter({ hasText: lacksPhoto }).innerText(), `${lacksPhoto}.\n\n${t.lacksNote}`);
  assert.deepEqual([await page.getByRole("button", { name: t.send, exact: true }).count(), await page.getByRole("button", { name: t.sendAnyway }).count(), (await kept()).filter((e) => e[0] === "waiting")], [0, 1, []]);
  await shot("technician-phone-missing-fr-375");
  // Sent as it is: it waits on the phone, which keeps saying what it lacks.
  await page.getByRole("button", { name: t.sendAnyway }).click();
  await page.getByText(`${t.s_waiting} · ${t.lacksIn.replace("{list}", t.g_photo)}`, { exact: true }).waitFor();
  assert.deepEqual([wire.posts, count("gmao_field_entries"), sources().length, (await kept()).filter((e) => e[0] === "waiting")], [posted, 1, 1, [["waiting", ["photo"], null, true]]]);
  await shot("technician-phone-waiting-fr-375");

  at = "the incomplete report taken by the device";
  // ── Signal back: the device takes it and is the authority. Its answer says what it found, and the phone shows it. ─
  await signal(true);
  await until(() => count("gmao_field_entries") === 2, "the device to take the second report");
  assert.equal(wire.answers.at(-1), '{"status":"received","missing":["photo"]}');
  const received = `${t.got} · ${t.lacksIn.replace("{list}", t.g_photo)}`;
  assert.equal(received, "Reçu · il manque : la photo demandée par son plan de maintenance");
  await page.getByText(received, { exact: true }).waitFor();
  await shot("technician-phone-sent-fr-375");
  const held = sources().find((s) => s.capture.workOrderId === visit.id);
  assert.deepEqual([held.status, held.capture.checked, held.capture.photoRequired, held.capture.missing, archives(visit).length], ["review", true, true, ["photo"], 0]);
  // It is an exception: named to the owner with what it lacks, and filed only when the owner files it.
  const raised = lines("decide");
  assert.deepEqual(raised.map((l) => [l.code, l.count, l.refs[0].workOrderId, l.refs[0].sourceId, l.refs[0].signed, l.refs[0].photos, l.refs[0].missing]), [["field_reports_incomplete", 1, visit.id, held.id, true, 0, ["photo"]]]);
  assert.equal(lines("done")[0].count, 1);
  assert.ok(audit.all(id).some((a) => a.action === "gmao.fieldEntry.received" && /manque : photo/.test(a.note)));

  at = "the report completed from the phone";
  // ── Completed from the phone: the report opens as it was sent, the photo is added, and nothing is retyped. ────
  await page.getByRole("button", { name: t.completeIt }).click();
  assert.deepEqual([await page.getByLabel(t.work).inputValue(), await page.getByLabel(t.signer).inputValue(), await page.getByLabel(t.arrival).inputValue()], [work, "C. Petit", "00:00"]);
  await page.getByLabel(t.photos).setInputFiles({ name: "groupe.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await page.locator(".thumbs img").waitFor();
  // Nothing is missing any more, so nothing is said: it goes at the first tap.
  await page.getByRole("button", { name: t.send, exact: true }).click();
  await until(() => count("gmao_field_entries") === 3, "the device to take the completed report");
  assert.equal(wire.answers.at(-1), '{"status":"received","missing":[]}');
  // One line for the visit, which now says it is complete; the send it completes has left the phone's list.
  await page.getByText(received, { exact: true }).waitFor({ state: "detached" });
  await listed([t.gotComplete, t.gotComplete]);
  assert.deepEqual((await kept()).map((e) => e.slice(0, 1).concat(e.slice(2))), [["sent", [], false], ["sent", [], false]]);
  // On the device the completed report stands in the place of the one that waited, undecided; complete, it is
  // filed with nobody reading it. Nothing is left to decide; both receipts are in the journal.
  const [waited, completed] = sources().filter((s) => s.capture.workOrderId === visit.id);
  const decisions = (source) => db.prepare("SELECT status, decision FROM company_intake_actions WHERE source_id=?").all(source.id).map((a) => [a.status, a.decision]);
  assert.deepEqual([waited.id, waited.status, decisions(waited), completed.status, completed.capture.missing, decisions(completed), archives(visit).length],
    [held.id, "completed", [["dismissed", intake.REPLACED_REPORT]], "completed", [], [["applied", intake.COMPLETE_REPORT]], 1]);
  assert.deepEqual([lines("decide"), lines("done").map((l) => [l.code, l.count])], [[], [["field_reports_filed", 2]]]);
  assert.deepEqual(audit.all(id).reverse().filter((a) => /^gmao\.fieldEntry\./.test(a.action)).map((a) => [a.action, /Il remplace son envoi précédent/.test(a.note)]),
    [["gmao.fieldEntry.filed", false], ["gmao.fieldEntry.received", false], ["gmao.fieldEntry.filed", true]]);
  // Receiving and filing a report sends nothing, plans nothing and closes nothing.
  assert.deepEqual([{ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, states()], [quiet, before]);

  at = "the report of a work order closed meanwhile";
  // ── Closed by the office while the technician was in the plant room (review 73-A). ────────────────────────────
  // A third job, given to the technician two days ago; the phone learns of it while it still has a signal.
  const noise = gmao.createWorkOrder(id, { siteId: north.id, title: "Bruit ventilation", assigneeHuman: "A. Martin" });
  db.prepare("UPDATE gmao_work_orders SET reported_at=?, created_at=? WHERE id=?").run(now - 2 * 86400000, now - 2 * 86400000, noise.id);
  db.prepare("UPDATE gmao_work_order_events SET happened_at=? WHERE work_order_id=?").run(now - 2 * 86400000, noise.id);
  await page.reload();
  await page.getByRole("button", { name: /Bruit ventilation/ }).waitFor();
  await signal(false);
  await fill(/Bruit ventilation/, "Roulement du ventilateur remplacé, essai concluant.");
  await page.getByRole("button", { name: t.send, exact: true }).click();
  await page.getByText(t.s_waiting, { exact: true }).waitFor();
  // Meanwhile the client calls and the office cancels the work order. The phone knows nothing of it.
  gmao.transitionWorkOrder(id, noise.id, "cancelled", { notes: "Annulée par le client au téléphone", actorName: "Owner", notifyCustomer: false });
  const asLeft = () => JSON.stringify([db.prepare("SELECT * FROM gmao_work_orders WHERE id=?").get(noise.id), db.prepare("SELECT count(*) n FROM gmao_work_order_events WHERE work_order_id=?").get(noise.id).n]);
  const left = asLeft(), calm = { outbox: count("gmao_outbox"), actions: count("gmao_actions") };
  await signal(true);
  await until(() => count("gmao_field_entries") === 4, "the device to take the report of the cancelled work order");
  // The phone is answered as for any report, and shows it; the job has left its list.
  assert.equal(wire.answers.at(-1), '{"status":"received","missing":[]}');
  await page.getByRole("button", { name: /Bruit ventilation/ }).waitFor({ state: "detached" });
  await listed([t.gotComplete, t.gotComplete, t.gotComplete]);
  await shot("technician-phone-late-fr-375");
  // The office: the only account of that visit is in, kept for the owner's reading with what happened meanwhile.
  // Complete as it is, it is not filed by code, nothing was refused, and the order is as the office left it.
  const kept73 = sources().find((s) => s.capture.workOrderId === noise.id);
  assert.deepEqual([kept73.status, kept73.capture.missing, kept73.capture.late, decisions(kept73), archives(noise).length, technicians.refusals(id, 0)], ["review", [], { reason: "closed", to: "" }, [["review", null]], 0, []]);
  assert.deepEqual(lines("decide").map((l) => [l.code, l.count, l.refs[0].workOrderId, l.refs[0].sourceId, l.refs[0].late]), [["field_reports_late", 1, noise.id, kept73.id, { reason: "closed", to: "" }]]);
  assert.match(audit.all(id).find((a) => a.action === "gmao.fieldEntry.received").note, /arrivé après la clôture de son intervention, en attente de votre lecture\.$/);
  assert.deepEqual([asLeft(), { outbox: count("gmao_outbox"), actions: count("gmao_actions") }], [left, calm]);
  assert.deepEqual(errors, []);
} finally {
  at = "the browser to close";
  await browser.close();
  await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
}
console.log("Field report arrival passed");
