import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { mountMaintenanceScreen } from "./helpers/maintenance-screen.mjs";

const url = process.env.BONZAI_UI_URL;

// Review 74-A. A client's request cannot become a work order while its client has no site. The card said so and
// stopped: the owner had to leave the brief, find the client, add a site and come back. The card now offers that
// step, and the screen opens the site's form with the client already chosen. Nothing is created by the click; the
// owner saves the site, and the same card can then be allowed on it.
test("from a request whose client has no site, the owner opens that client's new site, saves it, and allows the request on it", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    const request = { type: "client_request", id: "cr1", clientId: "c2", clientName: "Garage Lemoine", label: "Bruit en toiture", details: "Un bruit régulier vient du groupe en toiture depuis lundi.", untrusted: true };
    await mountMaintenanceScreen(page, url, {
      // Two clients, so that the form's choice is this one and not merely the first of the list.
      data: { clients: [{ id: "c1", name: "Ateliers Martin" }, { id: "c2", name: "Garage Lemoine" }], sites: [{ id: "s1", name: "ATELIER MARTIN", clientId: "c1" }] },
      brief: { generatedAt: Date.now(), since: Date.now() - 86400000, seenAt: null, empty: false, sections: { arrived: [], unplaced: [], done: [], watch: [], decide: [{ code: "client_requests", count: 1, params: {}, refs: [request] }] } },
      saved: { saveGmaoSite: (data, input) => { const site = { id: "s9", ...input }; data.sites.push(site); return site; } },
    });
    await page.locator(".brief-section--decide .brief-line__head").first().click();
    const card = page.locator(".brief-request .approval-card");
    await card.getByRole("button", { name: "Ajouter un site à Garage Lemoine", exact: true }).click();
    // The site's form, for this client. Nothing was saved by opening it.
    const form = page.getByRole("dialog");
    await form.getByLabel("Nom du site").waitFor();
    // (A label that wraps its list is named by the list's choices too: the field is found by its first word.)
    assert.equal(await form.locator("label", { hasText: /^\s*Client/ }).locator("select").first().inputValue(), "c2");
    assert.deepEqual(await page.evaluate(() => window.__calls.map((c) => c[0])), []);
    await form.getByLabel("Nom du site").fill("ATELIER");
    await form.getByLabel("Code du site").fill("ATL");
    await form.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === "saveGmaoSite"));
    assert.deepEqual(await page.evaluate(() => { const input = window.__calls.find((c) => c[0] === "saveGmaoSite")[1]; return [input.clientId, input.name]; }), ["c2", "ATELIER"]);
    // Back on the brief, the card names the site, no longer offers to add one, and is allowed under the owner's name.
    await card.getByText("Crée une intervention corrective sur ATELIER à partir de la demande saisie par ce client sur sa page. Rien n’est envoyé d’ici.", { exact: true }).waitFor();
    assert.equal(await card.getByRole("button", { name: "Ajouter un site à Garage Lemoine", exact: true }).count(), 0);
    await card.getByLabel("Votre nom").fill("Camille");
    assert.equal(await card.getByRole("button", { name: "Autoriser une fois", exact: true }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
