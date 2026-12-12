import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { mountMaintenanceScreen } from "./helpers/maintenance-screen.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";

const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

// Reviews 75-A and 75-C. A client message a provider did not take stays in the outbox. The owner read its reason
// in French whatever the screen's language, a message stated as sent read as accepted by the provider, and a real
// sending or a checked result went under no name. The reason is now worded from the cause main keeps on the
// message, in the screen's language; the owner sends a refused message again, or says what they checked of an
// unconfirmed one, under their name; and the day's brief raises both instead of leaving them to be found.
const SAID = {
  fr: {
    refused: "Le fournisseur a refusé la demande (HTTP 401). Vérifiez sa configuration.",
    limited: "Le fournisseur limite les envois pour le moment (HTTP 429). Rien n’est parti : réessayez plus tard.",
    unconfirmed: "Le fournisseur n’a pas confirmé l’envoi (HTTP 503). Vérifiez auprès de lui avant tout nouvel envoi.",
    stated: "Déclaré parti par Camille", open: "Ouvrir", name: "Votre nom", send: "Valider & envoyer réellement", allow: "J’autorise l’envoi réel de cette version à ce destinataire, pièce jointe incluse.",
    left: "Vérifié : il est parti", unsent: "Vérifié : il n’est pas parti, à renvoyer", receipt: "Reçu du fournisseur, si vous l’avez", proof: "Preuve de la vérification", keep: "Enregistrer le rapprochement",
    failedLine: "2 messages client ne sont pas partis : à renvoyer", unconfirmedLine: "1 envoi non confirmé par le fournisseur : à vérifier",
    event: "Message non parti", note: "Email à client@acme.example : Le fournisseur a refusé la demande (HTTP 401). Vérifiez sa configuration.",
  },
  en: {
    refused: "The provider refused the request (HTTP 401). Check its configuration.",
    limited: "The provider is limiting sendings for now (HTTP 429). Nothing left: try again later.",
    unconfirmed: "The provider did not confirm the sending (HTTP 503). Check with it before sending again.",
    stated: "Stated as sent by Camille", open: "Open", name: "Your name", send: "Approve & send for real", allow: "", left: "Checked: it left", unsent: "Checked: it did not leave, to send again",
    receipt: "Provider’s receipt, if you have one", proof: "", keep: "",
    failedLine: "2 client messages did not go out: to send again", unconfirmedLine: "1 sending the provider did not confirm: to check",
    event: "Message not sent", note: "Email to client@acme.example: The provider refused the request (HTTP 401). Check its configuration.",
  },
};
// As main hands them: the sentence it keeps for a reader with no screen is French, the cause is beside it.
const now = Date.UTC(2026, 11, 12, 8);
const order = { id: "w1", workOrderNumber: "OT-2026-00004", title: "Fuite groupe froid", status: "cancelled", type: "corrective", priority: "P2", clientId: "c1", siteId: "s1", reportedAt: now - 86400000, createdAt: now - 86400000, repairMode: "none" };
const message = (id, channel, status, more = {}) => ({ id, workOrderId: "w1", channel, status, revision: 1, subject: "OT-2026-00004 : intervention annulée", message: "Votre intervention OT-2026-00004 a été annulée.", recipient: channel === "sms" ? "+596696000001" : "client@acme.example", sender: channel === "sms" ? "+596596000000" : "sav@froid.example", createdAt: now - 3600000, providerId: null, error: null, receipt: {}, ...more });
const data = () => ({
  clients: [{ id: "c1", name: "Acme Froid" }], sites: [{ id: "s1", name: "ENTREPÔT NORD", clientId: "c1" }], workOrders: [order],
  outbox: [
    message("m401", "email", "failed", { error: SAID.fr.refused, receipt: { failure: { cause: "refused", httpStatus: 401 } } }),
    message("m429", "sms", "failed", { error: SAID.fr.limited, receipt: { failure: { cause: "limited", httpStatus: 429 } } }),
    message("m503", "email", "unknown", { error: SAID.fr.unconfirmed, receipt: { failure: { cause: "unconfirmed", httpStatus: 503 } } }),
    // Kept before causes were: its sentence is shown as it was written.
    message("mOld", "sms", "failed", { error: "Compte Twilio invalide.", subject: "OT-2026-00002 : visite planifiée" }),
    message("mSaid", "email", "submitted", { subject: "OT-2026-00001 : intervention clôturée", receipt: { manuallyReconciled: true, statedBy: "Camille", evidence: "Le client confirme." } }),
  ],
  events: [{ id: "e1", workOrderId: "w1", eventType: "message_not_sent", actorRole: "Owner", actorName: "Camille", happenedAt: now - 3500000, note: `Email à client@acme.example : ${SAID.fr.refused}`, evidence: { outboxId: "m401", channel: "email", recipient: "client@acme.example", cause: "refused", httpStatus: 401 } }],
});
const saved = {
  sendGmaoOutbox: (data, id) => Object.assign(data.outbox.find((m) => m.id === id), { status: "submitted", providerId: "sg-1", error: null, receipt: {} }),
  resolveGmaoOutbox: (data, id, input) => Object.assign(data.outbox.find((m) => m.id === id), input.status === "submitted"
    ? { status: "submitted", error: null, providerId: input.providerId || null, receipt: { manuallyReconciled: true, statedBy: input.statedBy, evidence: input.evidence } }
    : { status: "failed", receipt: { manuallyReconciled: true, statedBy: input.statedBy, failure: { cause: "stated_unsent", by: input.statedBy } } }),
};
const row = (page, subject, channel) => page.locator(".ops-message").filter({ hasText: subject }).filter({ has: page.locator(".material-symbols-outlined", { hasText: channel === "sms" ? "sms" : "mail" }) });
const why = (page) => page.locator('.ops-message [data-part="why"]').allInnerTexts();
// The review as the owner has it on a narrow window and a wide one, then the window as it was.
async function picture(page, name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const [theme, width] of [["light", 390], ["dark", 1440]]) {
    await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, theme);
    await page.setViewportSize({ width, height: 1000 });
    await waitForFonts(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${shots}/outbox-${name}-${theme}-${width}.png` });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.setViewportSize({ width: 1440, height: 1000 });
}

for (const locale of ["fr", "en"]) {
  const t = SAID[locale];
  test(`a message a provider did not take says why in the screen's language, and one stated as sent says who stated it (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
      page.setDefaultTimeout(12000);
      page.on("pageerror", (e) => errors.push(e.stack || e.message));
      await mountMaintenanceScreen(page, url, { locale, data: data(), props: { initialView: "outbox" } });
      await page.locator(".ops-message").first().waitFor();
      // Each reason, from its cause; the one kept before causes were is shown as it was written.
      assert.deepEqual((await why(page)).sort(), [t.refused, t.limited, t.unconfirmed, "Compte Twilio invalide."].sort());
      // An English screen shows none of the French sentences main keeps for a reader with no screen.
      if (locale !== "fr") assert.doesNotMatch(await page.locator("#app").innerText(), /Le fournisseur|Vérifiez|Déclaré/);
      // Stated by the owner, it reads as their statement, not as the provider's acceptance.
      assert.equal(await row(page, "OT-2026-00001", "email").locator(".ops-status").innerText(), t.stated);
      assert.doesNotMatch(await page.locator("#app").innerText(), /companyScreen\.|\{status\}|\{name\}/);
      assert.deepEqual(errors, []);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        for (const theme of ["dark", "light"]) for (const width of [1440, 720, 390]) {
          await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, theme);
          await page.setViewportSize({ width, height: 1000 });
          await waitForFonts(page);
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${shots}/outbox-stayed-${locale}-${theme}-${width}.png`, fullPage: true });
        }
      }
    } finally { await browser.close(); }
  });
}

test("a refused message is sent again under the owner's name, and an unconfirmed one is closed by what they say they checked", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [], t = SAID.fr;
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    await mountMaintenanceScreen(page, url, { data: data(), props: { initialView: "outbox" }, saved });
    const calls = (name) => page.evaluate((name) => window.__calls.filter((c) => c[0] === name).map((c) => c.slice(1)), name);
    const dialog = page.getByRole("dialog");

    // ── Refused: the review says why, and the way forward is a new real sending, under a name. ──
    await row(page, "OT-2026-00004 : intervention annulée", "email").filter({ hasText: t.refused }).getByRole("button", { name: t.open }).click();
    assert.equal(await dialog.locator('[data-part="why"]').innerText(), t.refused);
    // Its state reads as words, spaced: "Échec · Version 1", not "Échec· version1".
    assert.match(await dialog.locator("dt", { hasText: /^État$/ }).locator("xpath=following-sibling::dd").innerText(), /^\S.* · Version \d+$/);
    // With no name the sending does not leave (the field is required), though the version is approved.
    await dialog.getByLabel(t.allow).check();
    await dialog.getByRole("button", { name: t.send, exact: true }).click();
    assert.deepEqual(await calls("sendGmaoOutbox"), []);
    await dialog.getByLabel(t.name).fill("Camille");
    await picture(page, "review-refused");
    await dialog.getByRole("button", { name: t.send, exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === "sendGmaoOutbox"));
    assert.deepEqual(await calls("sendGmaoOutbox"), [["m401", { confirmed: true, revision: 1, sentBy: "Camille" }]]);
    await page.keyboard.press("Escape");

    // ── Not confirmed: nothing offers to send it again. The owner says what they checked. ──
    await row(page, "OT-2026-00004 : intervention annulée", "email").filter({ hasText: t.unconfirmed }).getByRole("button", { name: t.open }).click();
    assert.equal(await dialog.locator('[data-part="why"]').innerText(), t.unconfirmed);
    assert.equal(await dialog.getByRole("button", { name: t.send, exact: true }).count(), 0);
    const result = dialog.locator("select").filter({ has: page.locator("option", { hasText: t.left }) });
    assert.deepEqual(await result.locator("option").allInnerTexts(), [t.left, t.unsent]);
    // "It left": a provider's receipt is kept if they have one, and is not required. The name offered is the one
    // they sent under a moment ago.
    assert.deepEqual([await dialog.getByLabel(t.receipt).getAttribute("required"), await dialog.getByLabel(t.name).inputValue()], [null, "Camille"]);
    await dialog.getByLabel(t.proof).fill("Le client confirme l’avoir reçu ce matin.");
    await picture(page, "review-unconfirmed");
    await dialog.getByRole("button", { name: t.keep, exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === "resolveGmaoOutbox"));
    const [[stated, statement]] = await calls("resolveGmaoOutbox");
    assert.deepEqual([stated, statement.status, statement.evidence, statement.statedBy, statement.providerId || ""], ["m503", "submitted", "Le client confirme l’avoir reçu ce matin.", "Camille", ""]);
    // The notice after saving says it too: the owner's statement, not "accepted for sending".
    assert.equal(await page.locator(".ops-notice").evaluate((n) => n.firstChild.textContent.trim()), t.stated, "the notice, without its close button");
    await page.keyboard.press("Escape");
    // The row no longer says the provider did not confirm; it says who stated that it left.
    await row(page, "OT-2026-00004 : intervention annulée", "email").filter({ hasText: t.stated }).waitFor();
    assert.equal((await why(page)).includes(t.unconfirmed), false);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const locale of ["fr", "en"]) {
  const t = SAID[locale];
  test(`the day's brief raises the messages that stayed with their reason, and the work order's journal says each attempt (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
      page.setDefaultTimeout(12000);
      page.on("pageerror", (e) => errors.push(e.stack || e.message));
      const ref = (id, failure) => ({ type: "message", id, workOrderId: "w1", label: "OT-2026-00004 : intervention annulée", failure });
      const brief = { generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], unplaced: [], done: [], watch: [], decide: [
        { code: "messages_failed", count: 2, params: {}, refs: [ref("m401", { cause: "refused", httpStatus: 401 }), ref("m429", { cause: "limited", httpStatus: 429 })] },
        { code: "messages_unconfirmed", count: 1, params: {}, refs: [ref("m503", { cause: "unconfirmed", httpStatus: 503 })] }] } };
      await mountMaintenanceScreen(page, url, { locale, data: data(), brief });
      const lines = page.locator(".brief-section--decide .brief-line");
      await lines.first().waitFor();
      assert.deepEqual(await lines.locator(".brief-line__head").evaluateAll((heads) => heads.map((h) => h.innerText.replace(/\s+/g, " ").trim())).then((said) => said.map((s) => [t.failedLine, t.unconfirmedLine].find((line) => s.includes(line)))), [t.failedLine, t.unconfirmedLine]);
      await lines.nth(0).locator(".brief-line__head").click();
      assert.deepEqual(await lines.nth(0).locator('[data-part="send-note"]').allInnerTexts(), [t.refused, t.limited]);
      await lines.nth(1).locator(".brief-line__head").click();
      assert.deepEqual(await lines.nth(1).locator('[data-part="send-note"]').allInnerTexts(), [t.unconfirmed]);
      // A row opens its work order, whose journal has the attempt: what it was, who made it, and why it stayed.
      await lines.nth(1).locator(".brief-ref").first().click();
      const entry = page.locator(".ops-timeline li").filter({ hasText: t.event });
      await entry.waitFor();
      assert.deepEqual([await entry.locator("strong").innerText(), await entry.locator("p").first().innerText(), /Camille/.test(await entry.locator("small").innerText())], [t.event, t.note, true]);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
