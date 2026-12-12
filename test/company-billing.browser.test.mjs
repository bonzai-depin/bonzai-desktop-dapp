import test from "node:test";
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from './helpers/local-servers.mjs';
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const url = process.env.BONZAI_UI_URL;
test(
  "billing navigation, ordinary customer and invoice forms remain readable and retain failed inputs",
  { skip: !url, timeout: 60000 },
  async () => {
    const browser = await guardLocalServers(await chromium.launch({
      channel: "chrome",
      headless: true,
    }));
    try {
      const page = await browser.newPage({
          viewport: { width: 1440, height: 1000 },
        }),
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (r) =>
        new URL(r.request().url()).origin === new URL(url).origin
          ? r.continue()
          : r.abort(),
      );
      await page.goto(url + "/src/assets/tokens.css");
      await page.setContent(
        '<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/components/company/company-workspace.css"><style>body{margin:0;background:var(--bz-canvas)}#app{padding:24px}*{box-sizing:border-box;transition:none!important}</style></head><body><main id="app" class="company-workspace"></main></body></html>',
      );
      await page.evaluate(async () => {
        const source=await fetch('/src/components/company/CompanyBilling.vue').then(r=>r.text());
        const runtime=source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
        const { createApp, h, ref } = await import(runtime);
        const { default: View } =
          await import("/src/components/company/CompanyBilling.vue");
        const { createI18nPlugin, i18n } = await import("/src/i18n/index.js");
        window.billingFixture = { failed: true, customers: [], invoices: [] };
        window.electronAPI = {
          db: {
            companyBilling: {
              snapshot: async () =>
                structuredClone({
                  profiles: [],
                  dossiers: [],
                  legacy: [],
                  workOrders: [],
                  contracts: [],
                  subcontractors: [],
                  events: [],
                  invoices: window.billingFixture.invoices,
                  clients: window.billingFixture.customers,
                }),
              saveCustomer: async (c, input) => {
                if (window.billingFixture.failed)
                  throw new Error("Fixture storage unavailable");
                const row = { ...input, id: "client-fixture" };
                window.billingFixture.customers.push(row);
                return row;
              },
              attachEvidence: async (c, kind, id, input) => {
                const row = window.billingFixture.invoices.find(
                  (i) => i.id === id,
                );
                row.revision = (row.revision || 0) + 1;
                row.attachments = [
                  ...(row.attachments || []),
                  {
                    id: "proof-fixture",
                    filename: input.filename,
                    blobId: "fixture-blob",
                    blobExt: "txt",
                  },
                ];
                window.billingFixture.evidence = { kind, id, input };
                return structuredClone(row);
              },
              saveInvoice: async (c, input) => {
                window.billingFixture.input = input;
                const row = {
                  ...input,
                  id: "invoice-fixture",
                  number: null,
                  status: "draft",
                  issues: [],
                  totalCents: 12000,
                  amountDueCents: 12000,
                };
                window.billingFixture.invoices.push(row);
                return row;
              },
            },
          },
        };
        const billingView = ref(null);
        window.billingFixture.openInvoice = (...args) =>
          billingView.value.openInvoice(...args);
        createApp({
          render: () =>
            h(View, {
              ref: billingView,
              companyId: "fixture",
              gmaoData: {
                workOrders: [
                  {
                    id: "wo-fixture",
                    number: "OI-27",
                    title: "Quarterly maintenance",
                  },
                ],
              },
              onOpenWorkOrder: (id) => {
                window.billingFixture.openedWorkOrder = id;
              },
            }),
        })
          .use(createI18nPlugin(i18n))
          .mount("#app");
      });
      await page.getByRole("button", { name: "Clients", exact: true }).click();
      await page
        .getByRole("button", { name: "New client", exact: true })
        .click();
      await page
        .getByLabel("Client name", { exact: true })
        .fill("Atelier Montparnasse");
      await page
        .getByLabel("Email", { exact: true })
        .fill("billing@example.invalid");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: "Fixture storage unavailable" })
        .waitFor();
      assert.equal(
        await page.getByLabel("Client name", { exact: true }).inputValue(),
        "Atelier Montparnasse",
      );
      assert.ok(
        await page
          .getByRole("button", { name: "Save", exact: true })
          .isEnabled(),
      );
      await page.evaluate(() => (window.billingFixture.failed = false));
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page
        .getByRole("button", { name: "Customer invoices", exact: true })
        .click();
      await page
        .getByRole("button", { name: "New invoice", exact: true })
        .click();
      assert.equal(await page.locator(".billing-total strong").innerText(), "—",
        "An incomplete invoice shows a neutral total, not a validation error in metric typography");
      await page
        .getByRole("dialog")
        .getByRole("combobox")
        .nth(0)
        .selectOption("client-fixture");
      assert.equal(
        await page
          .getByRole("dialog")
          .getByRole("combobox")
          .nth(2)
          .inputValue(),
        "standalone",
      );
      await page
        .getByLabel("Issuer", { exact: true })
        .fill("Consulting Atelier");
      await page
        .getByLabel("Issuer registration number", { exact: true })
        .fill("123456789");
      await page
        .getByLabel("Recipient", { exact: true })
        .fill("Atelier Montparnasse");
      await page.getByLabel("Description", { exact: true }).fill("Consulting");
      await page
        .getByLabel("Unit price excl. tax", { exact: true })
        .fill("100");
      for (const theme of ["default", "light"])
        for (const width of [1440, 390]) {
          await page.evaluate(
            (t) => (document.documentElement.dataset.theme = t),
            theme,
          );
          await page.setViewportSize({ width, height: 1000 });
          assert.ok(
            await page
              .getByRole("dialog")
              .evaluate((e) => e.scrollWidth <= e.clientWidth),
            `${theme}/${width} modal fits`,
          );
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          await page.screenshot({
            path: `/tmp/bonzai-billing-form-${theme}-${width}.png`,
          });
        }
      // No contract gives this invoice a rate of tax: the field is empty and says so, not 20 %, and the owner enters it.
      const rate = page.locator(".billing-line-editor input").nth(3);
      assert.deepEqual(
        [await rate.inputValue(), (await page.locator("[data-vat-missing]").innerText()).trim()],
        ["", "Enter the VAT rate to save the invoice."],
      );
      await rate.fill("20");
      assert.equal(await page.locator("[data-vat-missing]").count(), 0);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      const saved = await page.evaluate(() => window.billingFixture.input);
      assert.equal(saved.kind, "standalone");
      assert.deepEqual(saved.workOrderIds, []);
      assert.equal(saved.lines[0].unitCents, 10000);
      assert.equal(saved.lines[0].vatRate, 20);
      await page.locator(".billing-detail__head").waitFor();
      assert.equal(await page.locator(".billing-record").count(), 1);
      await page.locator('.billing-evidence input[type="file"]').setInputFiles({
        name: "acceptance-proof.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Verified receipt fixture"),
      });
      await page
        .locator(".billing-file-status")
        .filter({ hasText: "File stored" })
        .waitFor();
      assert.ok(
        await page
          .getByRole("button", { name: "Attach evidence", exact: true })
          .isVisible(),
      );
      assert.equal(
        await page.locator('.billing-evidence input[type="file"]').isVisible(),
        false,
      );
      const evidence = await page.evaluate(
        () => window.billingFixture.evidence,
      );
      assert.equal(evidence.kind, "invoice");
      assert.equal(
        Buffer.from(evidence.input.base64, "base64").toString(),
        "Verified receipt fixture",
      );
      await page.evaluate(() => {
        window.billingFixture.invoices[0].workOrderIds = ["wo-fixture"];
      });
      // Refresh the snapshot through the existing saved-evidence path, using local fixture data only.
      await page.locator('.billing-evidence input[type="file"]').setInputFiles({
        name: "work-order-proof.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Work order fixture"),
      });
      await page
        .getByRole("button", { name: /OI-27.*Quarterly maintenance/ })
        .click();
      assert.equal(
        await page.evaluate(() => window.billingFixture.openedWorkOrder),
        "wo-fixture",
      );
      for (const theme of ["default", "light"])
        for (const width of [1440, 390]) {
          await page.evaluate(
            (t) => (document.documentElement.dataset.theme = t),
            theme,
          );
          await page.setViewportSize({ width, height: 1000 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            `${theme}/${width} register fits`,
          );
          assert.ok(
            await page
              .locator(".billing-progress")
              .evaluate((el) => el.scrollWidth <= el.clientWidth),
            `${theme}/${width} invoice stages remain visible`,
          );
          const control = await page
            .getByRole("button", { name: "Download PDF", exact: true })
            .evaluate((el) => {
              const s = getComputedStyle(el);
              return {
                fg: s.color,
                bg: s.backgroundColor,
                disabled: el.disabled,
              };
            });
          console.log(theme, width, control);
          await page.screenshot({
            path: `/tmp/bonzai-billing-${theme}-${width}.png`,
            fullPage: true,
          });
        }
      await page.evaluate(() =>
        window.billingFixture.openInvoice("invoice-fixture", 999),
      );
      await page
        .getByText(
          "This invoice has changed since approval was requested. Review the current version; the previous request needs to be renewed.",
          { exact: true },
        )
        .waitFor();
      await page.evaluate(() =>
        window.billingFixture.openInvoice("missing-invoice", 1),
      );
      await page
        .getByRole("alert")
        .filter({
          hasText: "The requested invoice was not found in this team.",
        })
        .waitFor();
      assert.equal(
        await page.locator(".billing-detail__head").count(),
        0,
        "missing IDs never fall back to another invoice",
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

// Review 37, item 7. A contract profile's issuer SIREN decides which company register a team reads. The owner's own
// change of that number closed the questions asked across the register without a word. The form now says what the
// save does to the register before it is carried out, in the sentences an agent's approval card uses, and the owner
// carries it out in a second step; a change that reaches no other team is saved at once, as before.
test(
  "the owner reads what a new SIREN does to the company register before their own save is carried out",
  { skip: !url, timeout: 90000 },
  async () => {
    const shots = process.env.BONZAI_SHOTS_DIR;
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(10000);
      await keepLocal(page);
      await page.goto(url + "/src/assets/tokens.css");
      await page.setContent(
        '<html><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/components/company/company-workspace.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>',
      );
      await page.evaluate(async (deps) => {
        const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
        const { default: View } = await import("/src/components/company/CompanyBilling.vue");
        const { createI18nPlugin, i18n } = await import("/src/i18n/index.js");
        i18n.setLocale("fr");
        const SUD = "552100554", NORD = "732829320";
        const profile = { id: "p1", name: "Conditions", cadence: "monthly", channel: "email", issuer: { name: "Sud Services SAS", registration: SUD }, recipient: { name: "Mairie du Lamentin" } };
        window.__saved = [];
        window.__asked = [];
        // What the main process reads for each number: another business's SIREN, one nobody else bills as, the same business.
        const CHANGES = {
          [NORD]: { from: SUD, to: NORD, joins: ["Atelier Nord"], leaves: ["Maintenance Sud"], closes: 1 },
          "404833048": { from: SUD, to: "404833048", joins: [], leaves: [], closes: 0 },
          "": { from: SUD, to: null, joins: [], leaves: ["Maintenance Sud"], closes: 0 },
        };
        window.electronAPI = {
          db: {
            companyBilling: {
              snapshot: async () => structuredClone({ profiles: [profile], dossiers: [], legacy: [], workOrders: [], contracts: [], subcontractors: [], events: [], invoices: [], clients: [] }),
              saveContractProfile: async (companyId, input) => { window.__saved.push(structuredClone(input)); Object.assign(profile, structuredClone(input)); return structuredClone(profile); },
              onChanged: () => () => {},
            },
            team: {
              brief: async (companyId, method, input) => {
                if (method !== "registerChange") return {};
                window.__asked.push(structuredClone(input));
                // A main process that started before this reading existed, as Electron reports its refusal.
                if (input.input.issuer?.registration === "999999999") throw new Error("Error invoking remote method 'db:team:brief': Error: Unknown team action.");
                return structuredClone(CHANGES[input.input.issuer?.registration ?? ""] ?? null);
              },
            },
          },
        };
        window.__app = createApp({ render: () => h(View, { companyId: "buy" }) });
        window.__app.use(createI18nPlugin());
        window.__app.mount("#app");
      }, await servedDepsVersion(url));
      const saved = () => page.evaluate(() => window.__saved.map((p) => p.issuer.registration)),
        asked = () => page.evaluate(() => window.__asked.length);
      // A save has been carried out when the main process holds it and the form has closed.
      const carriedOut = async (numbers) => {
        await page.waitForFunction((n) => window.__saved.length >= n, numbers.length);
        await siren.waitFor({ state: "detached" });
        assert.deepEqual(await saved(), numbers);
      };
      const siren = page.locator(".billing-form fieldset").first().locator("input").nth(1),
        ask = page.locator(".billing-register-ask"),
        saveButton = page.getByRole("button", { name: "Enregistrer", exact: true }),
        confirm = ask.getByRole("button", { name: "Enregistrer et modifier le registre", exact: true });
      // The state as the owner sees it: dark and light, wide and narrow.
      const pictures = async (name, shown) => {
        if (!shots) return;
        const { mkdirSync } = await import("node:fs");
        mkdirSync(shots, { recursive: true });
        for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          // An animation a new theme or width cancels rejects its promise: it has ended all the same.
          await page.evaluate(() => Promise.all([document.fonts.ready, ...document.getAnimations().map((a) => a.finished.catch(() => {}))]));
          await shown.scrollIntoViewIfNeeded();
          await page.waitForTimeout(450);
          await page.screenshot({ path: `${shots}/${name}-${theme}-${width}.png` });
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
      };
      const edit = async () => {
        await page.getByRole("button", { name: "Modifier le profil", exact: true }).click();
        await siren.waitFor();
      };
      await page.locator('[data-tour="billing-tab-profiles"]').click();
      await page.locator(".billing-list").getByText("Conditions").first().click();
      await edit();
      assert.equal(await siren.inputValue(), "552100554");

      // Another business's SIREN: the form says what the save does, and nothing is saved.
      await siren.fill("732829320");
      await saveButton.click();
      await ask.waitFor();
      assert.deepEqual(await saved(), [], "nothing is saved before the owner has read it");
      assert.deepEqual(await page.evaluate(() => [window.__asked[0].input.id, window.__asked[0].input.issuer.registration]), ["p1", "732829320"], "the main process reads the form as it will be saved");
      const text = (await ask.innerText()).replace(/\s+/g, " ");
      for (const said of [
        "Enregistrer ces conditions de facturation modifie le registre d’entreprise que lit cette équipe :",
        "Réunit le registre d’entreprise de cette équipe avec Atelier Nord",
        "Ferme 1 question ouverte du registre sans votre réponse",
        "Maintenance Sud",
      ]) assert.ok(text.includes(said), `"${said}" in "${text}"`);
      assert.equal(await saveButton.count(), 0, "one way forward while it is asked: the second step");
      await pictures("billing-register-ask", ask);
      // Kept as it is: the question closes, the form stays with what the owner typed, nothing is saved.
      await ask.getByRole("button", { name: "Garder", exact: true }).click();
      await ask.waitFor({ state: "detached" });
      assert.deepEqual(await saved(), []);
      assert.equal(await siren.inputValue(), "732829320", "what the owner typed is kept");

      // Asked again, and carried out in the second step: saved once, with the number typed.
      await saveButton.click();
      await ask.waitFor();
      await page.waitForTimeout(500);
      await confirm.click();
      await carriedOut(["732829320"]);

      // Back to the business it was: the main process reads no change, and it is saved at once.
      await edit();
      await siren.fill("552100554");
      await saveButton.click();
      await carriedOut(["732829320", "552100554"]);
      // The same number a second time is a new change: what the owner agreed to before is spent.
      await edit();
      await siren.fill("732829320");
      await saveButton.click();
      await ask.waitFor();
      assert.deepEqual(await saved(), ["732829320", "552100554"], "an earlier yes does not carry a later save");
      // The number changes while the question is shown: what was asked no longer stands, and it is read again.
      await siren.fill("");
      await ask.waitFor({ state: "detached" });
      await saveButton.click();
      await ask.waitFor();
      assert.ok((await ask.innerText()).includes("Sort cette équipe du registre d’entreprise qu’elle partage avec Maintenance Sud"));
      await siren.fill("404833048");
      await ask.waitFor({ state: "detached" });
      // A SIREN no other team bills as reaches no other team and no question: saved at once, as before.
      const before = await asked();
      await saveButton.click();
      await carriedOut(["732829320", "552100554", "404833048"]);
      assert.equal(await asked(), before + 1, "every save of a profile is read first");
      // A register that cannot be read cannot say a save is clear: nothing is saved, and the form says why in the owner's language.
      await edit();
      await siren.fill("999999999");
      await saveButton.click();
      const refused = page.locator(".billing-form .billing-error");
      await refused.waitFor();
      assert.equal((await refused.innerText()).trim(), "Le registre d’entreprise n’a pas pu être lu : rien n’a été enregistré. Redémarrez BonzAI, puis enregistrez à nouveau.");
      assert.deepEqual(await saved(), ["732829320", "552100554", "404833048"]);
      assert.equal(await siren.inputValue(), "999999999", "the form keeps what the owner typed");
      // Said where the owner is looking: the form is long, and its Save button is at its foot.
      assert.equal(await refused.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), true, "the refusal is in view");
      await pictures("billing-register-unread", refused);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

