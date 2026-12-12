import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
test(
  "file readers, background intake, mail replay and review UI",
  { skip: !url, timeout: 90000 },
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
      page.setDefaultTimeout(8000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url + "/src/assets/tokens.css");
      await page.setContent(
        '<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}*{box-sizing:border-box}</style><div id="fixture"></div>',
      );
      const parsing = await page.evaluate(async (servedDeps) => {
        const { extractIntakeFile } =
          await import("/src/services/company/intakeFiles.js");
        const { tableIntakeActions } =
          await import("/src/shared/intakeTables.js");
        const XLSX = await import(`/node_modules/.vite/deps/xlsx.js?v=${servedDeps}`);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(
          book,
          XLSX.utils.aoa_to_sheet([
            ["Client", "Email"],
            ...Array.from({ length: 1010 }, (_, i) => [
              "Client " + i,
              `client${i}@example.org`,
            ]),
          ]),
          "Clients",
        );
        const chunks = await extractIntakeFile(
          new File(
            [XLSX.write(book, { type: "array", bookType: "xlsx" })],
            "clients.xlsx",
          ),
        );
        const archive = XLSX.CFB.utils.cfb_new();
        XLSX.CFB.utils.cfb_add(
          archive,
          "word/document.xml",
          new TextEncoder().encode(
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Client CFE, hello@example.org</w:t></w:r></w:p></w:body></w:document>',
          ),
        );
        const docx = await extractIntakeFile(
          new File(
            [XLSX.CFB.write(archive, { type: "array", fileType: "zip" })],
            "client.docx",
          ),
        );
        const { processIntake } =
          await import("/src/services/company/intakeRunner.js");
        let completed,
          modelCalls = 0;
        const api = {
          snapshot: async () => ({ mailboxes: [] }),
          claim: async () => ({
            id: "source",
            lease: "lease",
            extracted: true,
            chunk: chunks[0],
          }),
          finish: async (id, input) => {
            completed = input;
            return { status: "completed" };
          },
          fail: async () => {
            throw new Error("Pipeline failed");
          },
        };
        window.electronAPI = { db: { companyIntake: api } };
        const result = await processIntake(
          { id: "team", roles: { CEO: {} } },
          { check: async () => ({ ok: true }) },
          async () => {
            modelCalls++;
            throw new Error("Recognized tables must not use inference");
          },
          api,
        );
        return {
          chunks: chunks.length,
          records: chunks.flatMap(tableIntakeActions).length,
          docx: docx.join(""),
          pipeline: result.processed,
          actions: completed.actions.length,
          modelCalls,
        };
      }, await servedDepsVersion(url));
      assert.deepEqual(parsing, {
        chunks: 101,
        records: 1010,
        docx: "Client CFE, hello@example.org",
        pipeline: 1,
        actions: 10,
        modelCalls: 0,
      });
      const mail = await page.evaluate(async () => {
        const { syncMailbox } =
          await import("/src/services/company/mailIntake.js");
        const stored = new Map(),
          files = new Map(),
          checkpoints = [],
          calls = [];
        const encode = (s) =>
          btoa(unescape(encodeURIComponent(s)))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
        const conn = { id: "mail", kind: "gmail", status: "active" },
          mb = {
            connectorId: "mail",
            kind: "gmail",
            since: Date.now() - 100000,
            enabled: true,
          };
        const deps = {
          getConnector: async () => conn,
          api: {
            ingest: async (id, input) => {
              stored.set(input.messageId, input);
            },
            mailboxCheckpoint: async (id, input) => {
              checkpoints.push(input);
              return input;
            },
          },
          importFile: async (id, file, metadata) => {
            files.set(file.name, await file.text());
          },
          request: async (id, conn, { url }) => {
            calls.push(url);
            const u = new URL(url);
            if (u.pathname.endsWith("/messages"))
              return u.searchParams.has("pageToken")
                ? { messages: [] }
                : { messages: [{ id: "one" }], nextPageToken: "page2" };
            if (u.pathname.endsWith("/attachments/a"))
              return { data: encode("Client,Email\nCFE,cfe@example.org") };
            return {
              payload: {
                headers: [
                  { name: "Subject", value: "Fiche client" },
                  { name: "From", value: "client@example.org" },
                ],
                parts: [
                  {
                    mimeType: "text/plain",
                    body: { data: encode("Société à créer") },
                  },
                  {
                    mimeType: "text/csv",
                    filename: "clients.csv",
                    body: { attachmentId: "a", size: 40 },
                  },
                ],
              },
            };
          },
        };
        await syncMailbox("team", mb, async () => ({ ok: true }), deps);
        await syncMailbox("team", mb, async () => ({ ok: true }), deps); // replay before a checkpoint was persisted
        const next = checkpoints.at(-1);
        await syncMailbox(
          "team",
          { ...mb, cursor: next.cursor },
          async () => ({ ok: true }),
          deps,
        );
        const before = checkpoints.length;
        try {
          await syncMailbox("team", mb, async () => ({ ok: true }), {
            ...deps,
            importFile: async () => {
              throw new Error("disk full");
            },
          });
        } catch {}
        const afterFailure = checkpoints.length;
        // An attachment whose contents cannot be read is flagged on its email for the owner;
        // it must not stop the mailbox from ever advancing past that message.
        await syncMailbox("team", mb, async () => ({ ok: true }), {
          ...deps,
          request: async (id, connector, input) => input.url.endsWith('/attachments/a')
            ? {} : deps.request(id, connector, input),
        });
        const unreadableAttachment = { flagged: stored.get("one").error || "", advanced: checkpoints.length === afterFailure + 1 };
        let disabledMailbox = false;
        try {
          await syncMailbox("team", mb, async () => ({ ok: true }), {
            ...deps,
            api: {...deps.api, snapshot:async()=>({mailboxes:[{...mb,enabled:false}]})},
          });
        } catch (error) { disabledMailbox = /settings changed/.test(error.message); }
        const outlook = {
          ...deps,
          getConnector: async () => ({
            id: "ms",
            kind: "outlook_mail",
            status: "active",
          }),
          request: async (id, c, { url }) =>
            url.includes("/attachments")
              ? {
                  value: [
                    {
                      "@odata.type": "#microsoft.graph.fileAttachment",
                      name: "quote.txt",
                      contentBytes: encode("Supplier quote"),
                      size: 14,
                    },
                  ],
                }
              : {
                  value: [
                    {
                      id: "outlook-one",
                      subject: "Quote",
                      from: {
                        emailAddress: { address: "supplier@example.org" },
                      },
                      body: {
                        contentType: "html",
                        content:
                          '<p>Attached quote</p><script>throw new Error("must not run")</script>',
                      },
                      hasAttachments: true,
                    },
                  ],
                },
        };
        await syncMailbox(
          "team",
          { connectorId: "ms", kind: "outlook_mail", since: mb.since },
          async () => ({ ok: true }),
          outlook,
        );
        return {
          messages: stored.size,
          files: [...files.keys()],
          text: stored.get("one").chunks.join(""),
          next: next.cursor.page,
          lastSince: checkpoints[2].since,
          oldSince: mb.since,
          noCheckpointOnFailure: before === afterFailure,
          unreadableAttachment, disabledMailbox,
          html: stored.get("outlook-one").chunks.join(""),
        };
      });
      assert.equal(mail.messages, 2);
      assert.deepEqual(mail.files, ["clients.csv", "quote.txt"]);
      assert.match(mail.text, /Société/);
      assert.equal(mail.next, "page2");
      assert.ok(mail.lastSince > mail.oldSince);
      assert.equal(mail.noCheckpointOnFailure, true);
      assert.match(mail.unreadableAttachment.flagged, /Attachment not imported.*clients\.csv/);
      assert.equal(mail.unreadableAttachment.advanced, true);
      assert.equal(mail.disabledMailbox, true);
      assert.doesNotMatch(mail.html, /must not run/);
      await page.evaluate(async (servedDeps) => {
        const { createApp, h } =
          await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
        const { default: Intake } =
          await import("/src/components/company/CompanyIntake.vue");
        // Use the same singleton as the component, including Vite's HMR timestamp.
        const componentSource = await (await fetch('/src/components/company/CompanyIntake.vue')).text();
        const localeModule = componentSource.match(/from\s*["']([^"']*\/i18n\/index\.js[^"']*)["']/)?.[1];
        if (!localeModule) throw new Error('Missing component locale import');
        const { i18n } = await import(localeModule);
        window.testI18n = i18n;
        i18n.setLocale("en");
        const source = {
          id: "source",
          name: "Client import — uncertain address",
          status: "review",
          cursor: 1,
          chunkCount: 1,
          text: "Client CFE, contact@example.org",
          actions: [
            {
              id: "action",
              revision: 1,
              status: "review",
              error: "Existing address differs. Review before updating.",
              data: {
                type: "client",
                data: {
                  name: "CFE",
                  email: "contact@example.org",
                  address: "A new address",
                },
                confidence: 0.9,
                evidence: "Client CFE, contact@example.org",
              },
            },
          ],
        };
        window.electronAPI = {
          db: {
            companyIntake: {
              snapshot: async () => ({
                sources: [source],
                mailboxes: [],
                counts: [{ status: "review", count: 1 }],
              }),
              readSource: async () => source,
              review: async (id, input) => {
                window.reviewInput = input;
                source.status = "completed";
                source.actions[0] = {
                  ...source.actions[0],
                  status: "applied",
                  error: null,
                  result: [{ type: "client", id: "client" }],
                };
                return source;
              },
              readRecord: async () => ({
                id: "client",
                name: "CFE",
                email: "contact@example.org",
                address: "Verified address",
              }),
              onChanged: () => () => {},
            },
          },
        };
        // The app registers the tooltip directive for every view (renderer.ts); so does this page.
        const { vTip } = await import("/src/services/guide/tooltip.js");
        createApp({ render: () => h(Intake, { companyId: "team" }) }).directive("tip", vTip).mount(
          "#fixture",
        );
      }, await servedDepsVersion(url));
      await page.getByRole("button", { name: /Client import/ }).click();
      await page.getByRole("button", { name: "Review fields" }).click();
      await page
        .getByLabel("Address", { exact: true })
        .fill("Verified address");
      await page.getByRole("button", { name: "Confirm and save" }).click();
      await page.getByRole("button", { name: "Client", exact: true }).click();
      await page.getByText("Verified address", { exact: true }).waitFor();
      assert.equal(
        await page.evaluate(() => window.reviewInput.confirmed),
        true,
      );
      // Review 32: every control the owner can reach says what it does, on hover and on keyboard focus: the file
      // picker (focused by the keyboard through its button) and the paste area included.
      await page.locator(".intake-paste summary").click();
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.querySelectorAll(".intake :is(button, input, select, textarea)")]
            .filter((c) => c.offsetParent && !c.__bzTip)
            .map((c) => `${c.tagName} ${c.type || ""} ${c.getAttribute("aria-label") || c.textContent.trim().slice(0, 40)}`.trim()),
        ),
        [],
      );
      // The picker's keyboard stop sits inside its button, so its tip opens under the button, not elsewhere.
      assert.equal(await page.locator('.intake input[type="file"]').evaluate((c) => {
        const r = c.getBoundingClientRect(), b = c.closest("label").getBoundingClientRect();
        return !!c.__bzTip && r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom;
      }), true, "the file picker sits in its button");
      await page.locator(".intake-paste summary").click();
      for (const theme of ["default", "light", "waveform"]) {
        await page.evaluate(
          (t) => (document.documentElement.dataset.theme = t),
          theme,
        );
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 1000 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
            `${theme} ${width} overflows`,
          );
        }
      }
      await page.evaluate(() => window.testI18n.setLocale("fr"));
      assert.deepEqual(errors, []);
      await page.getByRole("heading", { name: "Fichiers et emails" }).waitFor().catch(async error => {
        throw new Error('Locale diagnostic: ' + JSON.stringify(await page.evaluate(() => ({
          locale: window.testI18n?.state.locale,
          headings: [...document.querySelectorAll('h3')].map(n => n.textContent),
          modules: performance.getEntriesByType('resource').filter(e => /i18n\/index|deps\/vue\.js/.test(e.name)).map(e => e.name),
        }))), {cause:error});
      });
      assert.equal(await page.locator('.intake').count(), 1);
      assert.equal(await page.getByRole('heading', {name:'Fichiers et emails'}).count(), 1);
      await page.locator('.intake').screenshot({
        path: "/tmp/bonzai-intake-mobile.png",
        animations: 'disabled',
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.locator('.intake').screenshot({
        path: "/tmp/bonzai-intake-desktop.png",
        animations: 'disabled',
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

// Review 28, item 10: a row the owner set aside says so, with the reason when one was given; none is required, and the
// history records "Dismissed by the owner" either way. Read in the owner's language, in dark and light, wide and narrow.
test(
  "a row the owner dismissed says so, with the reason when one was given",
  { skip: !url, timeout: 120000 },
  async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    const shots = process.env.BONZAI_SHOTS_DIR;
    try {
      for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
        page.setDefaultTimeout(8000);
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(url + "/src/assets/tokens.css");
        await page.setContent(
          `<html data-theme="${theme}"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}*{box-sizing:border-box}</style><div id="fixture"></div></html>`,
        );
        await page.evaluate(async (servedDeps) => {
          const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
          const { default: Intake } = await import("/src/components/company/CompanyIntake.vue");
          const componentSource = await (await fetch("/src/components/company/CompanyIntake.vue")).text();
          const { i18n } = await import(componentSource.match(/from\s*["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
          i18n.setLocale("fr");
          const row = (id, name, extra) => ({ id, revision: 2, status: "dismissed", decision: "owner_dismissed", error: null,
            data: { type: "client", data: { name, email: `${id}@example.org` }, confidence: 0.9, evidence: name }, ...extra });
          const source = { id: "source", name: "Import clients", status: "completed", cursor: 1, chunkCount: 1, text: "CFE, Atelier Nord",
            actions: [row("a1", "CFE", { reason: "Doublon de la fiche existante." }), row("a2", "Atelier Nord", { reason: null })] };
          window.electronAPI = { db: { companyIntake: {
            snapshot: async () => ({ sources: [source], mailboxes: [], counts: [{ status: "completed", count: 1 }] }),
            readSource: async () => source,
            onChanged: () => () => {},
          } } };
          createApp({ render: () => h(Intake, { companyId: "team" }) }).mount("#fixture");
        }, await servedDepsVersion(url));
        await page.getByRole("button", { name: /Import clients/ }).click();
        const notes = page.locator(".intake-note");
        await notes.first().waitFor();
        assert.deepEqual(await notes.allTextContents(), ["Ignoré par le propriétaire : Doublon de la fiche existante.", "Ignoré par le propriétaire"]);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme} ${width} overflows`);
        if (shots) await page.locator(".intake-action").first().locator("xpath=..").screenshot({ path: `${shots}/intake-dismissed-${theme}-${width}.png`, animations: "disabled" });
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);

// Review 30, item 7: "Ignorer" sets one of the owner's own imported rows aside with no card, since it is nobody else's
// request. The row stays in the source's history, marked as theirs, with "Reprendre" to bring it back; the focus goes on
// to the next row to review, and comes back to the row once it is back. Each control of a row says what it does.
const described = (locator) => locator.evaluate((element) => (element.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || "").join(" "));
const focusedRow = (page, id) => page.waitForFunction((want) => document.activeElement?.closest("[data-intake-action]")?.dataset.intakeAction === want, id);
test(
  "Ignorer sets a row aside with no card, hands the focus to the next row, and Reprendre brings it back",
  { skip: !url, timeout: 120000 },
  async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    const shots = process.env.BONZAI_SHOTS_DIR;
    try {
      for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
        page.setDefaultTimeout(8000);
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(url + "/src/assets/tokens.css");
        await page.setContent(
          `<html data-theme="${theme}"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}*{box-sizing:border-box}</style><div id="fixture"></div></html>`,
        );
        await page.evaluate(async (servedDeps) => {
          const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
          const { default: Intake } = await import("/src/components/company/CompanyIntake.vue");
          const componentSource = await (await fetch("/src/components/company/CompanyIntake.vue")).text();
          const { i18n } = await import(componentSource.match(/from\s*["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
          const { vTip } = await import("/src/services/guide/tooltip.js");
          i18n.setLocale("fr");
          window.calls = [];
          const row = (id, name) => ({ id, revision: 1, status: "review", decision: null, reason: null, error: null,
            data: { type: "client", data: { name, email: `${id}@example.org` }, confidence: 0.9, evidence: name } });
          const source = { id: "source", name: "Import clients", status: "review", cursor: 1, chunkCount: 1, text: "CFE, Atelier Nord, Garage Sud",
            actions: [row("a1", "CFE"), row("a2", "Atelier Nord"), row("a3", "Garage Sud")] };
          const copy = () => JSON.parse(JSON.stringify(source)), at = (id) => source.actions.find((a) => a.id === id);
          window.electronAPI = { db: { companyIntake: {
            snapshot: async () => ({ sources: [source], mailboxes: [], counts: [{ status: "review", count: 1 }] }),
            readSource: async () => copy(),
            review: async (_company, input) => { window.calls.push(["review", input.actionId, input.decision]); Object.assign(at(input.actionId), { status: "dismissed", decision: "owner_dismissed", revision: at(input.actionId).revision + 1 }); return copy(); },
            restoreDismissed: async (_company, input) => { window.calls.push(["restore", input.actionId, input.revision]); Object.assign(at(input.actionId), { status: "review", decision: null, revision: at(input.actionId).revision + 1 }); return copy(); },
            onChanged: () => () => {},
          } } };
          createApp({ render: () => h(Intake, { companyId: "team" }) }).directive("tip", vTip).mount("#fixture");
        }, await servedDepsVersion(url));
        await page.getByRole("button", { name: /Import clients/ }).click();
        const rowOf = (name) => page.locator(".intake-action").filter({ hasText: name });
        const dismiss = (name) => rowOf(name).getByRole("button", { name: "Ignorer", exact: true });
        await dismiss("CFE").waitFor();
        assert.equal(await described(dismiss("CFE")), "Met cette ligne de côté : rien n’en est enregistré. Vous pouvez la reprendre depuis cette liste.");
        assert.equal(await described(rowOf("CFE").getByRole("button", { name: "Vérifier les champs" })), "Ouvre les champs lus sur cette ligne pour les corriger avant d’enregistrer.");
        await dismiss("CFE").click();
        await rowOf("CFE").getByText("Ignoré par le propriétaire", { exact: true }).waitFor();
        assert.equal(await page.locator(".approval-card").count(), 0, "no card stands between the owner and their own row");
        assert.deepEqual(await page.evaluate(() => window.calls), [["review", "a1", "dismiss"]]);
        await focusedRow(page, "a2");
        assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Vérifier les champs");
        // The last row hands the focus round to the first one still waiting.
        await dismiss("Garage Sud").click();
        await focusedRow(page, "a2");
        const back = rowOf("CFE").getByRole("button", { name: "Reprendre", exact: true });
        assert.equal(await described(back), "Remet cette ligne parmi celles à vérifier. Rien n’est enregistré avant que vous la confirmiez.");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme} ${width} overflows`);
        if (shots) await page.locator(".intake-detail").screenshot({ path: `${shots}/intake-set-aside-${theme}-${width}.png`, animations: "disabled" });
        // The tip shows on hover, in the owner's language.
        await back.hover();
        const tip = page.locator(".bz-tip");
        await tip.waitFor({ state: "visible" });
        assert.equal((await tip.textContent()).trim(), "Remet cette ligne parmi celles à vérifier. Rien n’est enregistré avant que vous la confirmiez.");
        if (shots) await page.screenshot({ path: `${shots}/intake-tip-${theme}-${width}.png`, animations: "disabled" });
        await page.mouse.move(0, 0);
        await back.click();
        await focusedRow(page, "a1");
        assert.equal(await rowOf("CFE").getByText("Ignoré par le propriétaire", { exact: true }).count(), 0);
        assert.deepEqual((await page.evaluate(() => window.calls)).at(-1), ["restore", "a1", 2]);
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);

// Reviews 72-A and 73-A. Where the owner decides a technician's report, two things about it are said beside the
// row, because each changes what the decision means: it arrived after the office closed its work order or gave it to
// someone else (so nothing was filed and nothing changed on the order), or the technician sent it again and the
// later send stands in its place (so there is nothing left to decide on this one).
const LATE_WORDS = {
  fr: ["Arrivé après la réattribution à B. Durand · Rien n’est classé et rien n’a changé sur l’intervention : lisez-le, puis classez-le au dossier ou écartez-le.", "Arrivé après la clôture · Rien n’est classé et rien n’a changé sur l’intervention : lisez-le, puis classez-le au dossier ou écartez-le.", "Remplacé par un envoi plus récent du technicien"],
  en: ["Arrived after the work order was given to B. Durand · Nothing is filed and nothing changed on the work order: read it, then file it in the dossier or set it aside.", "Arrived after the work order was closed · Nothing is filed and nothing changed on the work order: read it, then file it in the dossier or set it aside.", "Replaced by a later report from the technician"],
};
for (const [locale, words] of Object.entries(LATE_WORDS)) test(
  `the review says that a field report arrived after its work order moved, and that one was replaced by a later send (${locale})`,
  { skip: !url, timeout: 120000 },
  async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    const shots = process.env.BONZAI_SHOTS_DIR;
    try {
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
        page.setDefaultTimeout(8000);
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(url + "/src/assets/tokens.css");
        await page.setContent(
          `<html data-theme="${theme}"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-4);background:var(--bz-bg);color:var(--bz-text);font-family:var(--bz-font-sans)}</style><div id="fixture"></div></html>`,
        );
        await page.evaluate(async ([servedDeps, locale]) => {
          const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
          const { default: Intake } = await import("/src/components/company/CompanyIntake.vue");
          const componentSource = await (await fetch("/src/components/company/CompanyIntake.vue")).text();
          const { i18n } = await import(componentSource.match(/from\s*["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
          i18n.setLocale(locale);
          const text = "Compte rendu de terrain\nIntervention : OI-0007 · Vanne bloquée\nTravaux réalisés : Remplacement du joint, essai en charge.";
          const report = (id, name, late, extra = {}) => ({ id, name, status: "review", cursor: 1, chunkCount: 1, text,
            metadata: { capture: { kind: "field_report", site: "SITE NORD", workOrderId: "wo", technician: "A. Martin", photos: [], checked: true, missing: [], ...(late ? { late } : {}) } },
            actions: [{ id: `${id}-a`, revision: 1, status: "review", decision: null, reason: null, error: "A capture from the field waits for your reading.",
              data: { type: "maintenance_document", data: { title: "Vanne bloquée", site: "SITE NORD", occurredOn: "2026-11-18" }, confidence: 1, evidence: "Remplacement du joint, essai en charge." }, ...extra }] });
          const sources = [report("s1", "Compte rendu · A. Martin · réattribuée", { reason: "reassigned", to: "B. Durand" }), report("s2", "Compte rendu · A. Martin · close", { reason: "closed", to: "" }),
            report("s3", "Compte rendu · A. Martin · remplacé", null, { status: "dismissed", decision: "replaced_report", error: null }), report("s4", "Compte rendu · A. Martin · ordinaire", null)];
          window.electronAPI = { db: { companyIntake: {
            snapshot: async () => ({ sources, mailboxes: [], counts: [{ status: "review", count: 4 }] }),
            readSource: async (_company, { id }) => sources.find((s) => s.id === id),
            onChanged: () => () => {},
          }, gmao: { fieldPhotos: async () => [] } } };
          createApp({ render: () => h(Intake, { companyId: "team" }) }).mount("#fixture");
        }, [await servedDepsVersion(url), locale]);
        const note = async (name) => {
          await page.getByRole("button", { name }).click();
          await page.locator(".intake-action").first().waitFor();
          await page.waitForFunction((n) => document.querySelector("#fixture")?.innerText.includes(n), name === "réattribuée" ? "B. Durand" : "Vanne bloquée");
          return (await page.locator(".intake-note").allTextContents()).map((x) => x.replace(/\s+/g, " ").trim());
        };
        assert.deepEqual(await note(/réattribuée/), [words[0]], `${theme} ${width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme} ${width} overflows`);
        if (shots && width !== 420) await page.locator(".intake-action").first().locator("xpath=..").screenshot({ path: `${shots}/intake-report-late-${locale}-${theme}-${width}.png`, animations: "disabled" });
        assert.deepEqual(await note(/close/), [words[1]], `${theme} ${width}`);
        assert.deepEqual(await note(/remplacé/), [words[2]], `${theme} ${width}`);
        // An ordinary report carries neither.
        assert.deepEqual(await note(/ordinaire/), [], `${theme} ${width}`);
        assert.doesNotMatch(await page.locator("#fixture").innerText(), /companyScreen\.|\{name\}|replaced_report|reassigned/);
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);
