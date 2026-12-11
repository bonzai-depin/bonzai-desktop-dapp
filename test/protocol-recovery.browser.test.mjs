import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { moduleStub } from "./helpers/module-stub.mjs";
const url = process.env.BONZAI_UI_URL;
// The wallet and recovery services stood in for: each stand-in has every export of its module, read from its source,
// so an export added there cannot stop the page loading in a clean run.
const WEB3 = "src/services/web3.service.js", RECOVERY = "src/services/protocolRecovery.js";
test(
  "onchain recovery is explicit, wallet-scoped and readable at desktop and mobile widths",
  { skip: !url, timeout: 60000 },
  async () => {
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--disable-gpu"],
    });
    try {
      const page = await browser.newPage(),
        errors = [];
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/src/config/web3.config.js*", async (r) => {
        const response = await r.fetch();
        await r.fulfill({
          response,
          body:
            (await response.text()) +
            `
;CONFIG.contributionEconomy.jobEscrowAddress='0x0000000000000000000000000000000000000002';CONFIG.stakingEconomy.revenueRouterAddress='0x0000000000000000000000000000000000000003';CONFIG.mintPool.contractAddress='0x0000000000000000000000000000000000000005';`,
        });
      });
      const web3Stub = await moduleStub(WEB3, `export const web3Service={state:{walletAddress:'0x0000000000000000000000000000000000000001'},getProvider:async()=>({})};`);
      await page.route("**/src/services/web3.service.js*", (r) =>
        r.fulfill({
          contentType: "application/javascript",
          body: web3Stub,
        }),
      );
      const recoveryStub = await moduleStub(RECOVERY, `export const discoverPayments=async()=>{window.reads++;return [{kind:'payment',currency:'0x0000000000000000000000000000000000000002',amount:'25.0',symbol:'AGENT'}];};export const discoverRoyalties=async()=>({rows:[],next:1,hasMore:false});export const claimRecovered=async(row,wallet,recipient)=>{window.claims.push({row,wallet,recipient});};export const discoverWalletJobs=async()=>({rows:[{id:'0x'+'a'.repeat(64),deadline:1,status:1,expired:true}],next:1,hasMore:false});export const finalizeExpiredJob=async()=>{window.expired++;};export const setNativeRewardRecipient=async()=>{};export const rollEmptyRewards=async()=>{};export const inspectRecoveryJob=async(id)=>({id,status:6,isParty:true,isArbitrator:false,amount:'25',symbol:'AGENT',proposer:'0x0000000000000000000000000000000000000002',workerBps:2500,hasPendingRoyalties:true,pendingRoyalties:'1',fallbackAt:1,canFallback:true});export const routeRecoveryFees=async(id,action)=>{window.routed={id,action};};export const settleRecoveryJob=async(id,action,bps)=>{window.settled={id,action,bps};};`);
      await page.route("**/src/services/protocolRecovery.js*", (r) =>
        r.fulfill({
          contentType: "application/javascript",
          body: recoveryStub,
        }),
      );
      await page.goto(url + "/src/assets/tokens.css");
      await page.setContent(
        '<link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><div id="app" style="padding:20px"></div>',
      );
      await page.evaluate(async () => {
        window.reads = 0;
        window.claims = [];
        window.expired = 0;
        const { CONFIG } = await import("/src/config/web3.config.js");
        CONFIG.contributionEconomy.jobEscrowAddress =
          "0x0000000000000000000000000000000000000002";
        CONFIG.stakingEconomy.revenueRouterAddress =
          "0x0000000000000000000000000000000000000003";
        const source = await fetch("/src/components/ProtocolRecovery.vue").then(
          (r) => r.text(),
        );
        const { createApp } = await import(
          source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]
        );
        const { default: View } =
          await import("/src/components/ProtocolRecovery.vue");
        createApp(View).mount("#app");
      });
      assert.equal(await page.evaluate(() => window.reads), 0);
      await page
        .getByRole("button", { name: "Check Onchain Balances" })
        .click();
      await page.getByText("25.0 AGENT").waitFor();
      await page.getByRole("button", { name: "Review Claim" }).click();
      assert.equal(await page.evaluate(() => window.claims.length), 0);
      await page
        .getByLabel("Receiving wallet", { exact: true })
        .fill("0x0000000000000000000000000000000000000004");
      await page.getByRole("button", { name: "Confirm Claim" }).click();
      assert.equal(
        (await page.evaluate(() => window.claims[0])).recipient,
        "0x0000000000000000000000000000000000000004",
      );
      await page
        .getByText("Recover Workflow Deadlines", { exact: true })
        .click();
      await page.getByRole("button", { name: "Find My Jobs" }).click();
      await page.getByRole("button", { name: "Finalize Expired Job" }).click();
      assert.equal(await page.evaluate(() => window.expired), 1);
      await page
        .getByText("Resolve a Workflow Payment", { exact: true })
        .click();
      await page
        .getByLabel("Job ID", { exact: true })
        .fill("0x" + "a".repeat(64));
      await page
        .getByRole("button", { name: "Inspect Job", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Accept This Split and Settle" })
        .click();
      assert.equal((await page.evaluate(() => window.settled)).bps, 2500);
      await page.getByRole("button", { name: "Forward Royalties", exact: true }).click();
      assert.equal((await page.evaluate(() => window.routed)).action, "routeContribution");
      await page.getByRole("button", { name: "Recover to Original Contributors", exact: true }).click();
      assert.equal((await page.evaluate(() => window.routed)).action, "distributeContributionFallback");
      await page.getByText("Native Reward Recovery", { exact: true }).click();
      for (const theme of ["dark", "light"])
        for (const width of [1280, 360]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.evaluate(
            (t) => document.documentElement.setAttribute("data-theme", t),
            theme,
          );
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
        }
      assert.equal(await page.getByRole("heading", { name: "Payments & Royalties" }).count(), 1);
      if (process.env.BONZAI_UI_CAPTURE) {
        assert.equal(await page.getByRole("button", { name: "Confirm Receiving Wallet" }).isEnabled(), true);
        await page.setViewportSize({ width: 360, height: 3000 });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: process.env.BONZAI_UI_CAPTURE,
          fullPage: false,
        });
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);

// A receipt's status is said in the owner's language, never as the journal's own word ("pending", "reverted"): what it
// means for the payment, from waiting to failed on the network or replaced and cancelled in the wallet.
test("each transaction receipt says its status in the owner's language", { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const wallet = "0x0000000000000000000000000000000000000001";
    const web3Stub = await moduleStub(WEB3, `export const web3Service={state:{walletAddress:'${wallet}'},getProvider:async()=>({})};`);
    await page.route("**/src/services/web3.service.js*", (r) => r.fulfill({ contentType: "application/javascript", body: web3Stub }));
    const recoveryStub = await moduleStub(RECOVERY, "export const discoverPayments=async()=>[];export const discoverRoyalties=async()=>({rows:[],next:1,hasMore:false});export const claimRecovered=async()=>{};export const discoverWalletJobs=async()=>({rows:[],next:1,hasMore:false});export const finalizeExpiredJob=async()=>{};export const setNativeRewardRecipient=async()=>{};export const rollEmptyRewards=async()=>{};export const inspectRecoveryJob=async()=>null;export const routeRecoveryFees=async()=>{};export const settleRecoveryJob=async()=>{};");
    await page.route("**/src/services/protocolRecovery.js*", (r) => r.fulfill({ contentType: "application/javascript",
      body: recoveryStub }));
    await page.goto(url + "/src/assets/tokens.css");
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><div id="app"></div>');
    await page.evaluate(async (wallet) => {
      const { CONFIG } = await import("/src/config/web3.config.js");
      const chainId = String(CONFIG.contributionEconomy.chainId);
      const statuses = ["pending", "confirmed", "reverted", "replaced", "cancelled"];
      // Rows this device cannot read, among them (review 36): a null, a number, an address that is not text, a hash
      // that is none. They are skipped, and the owner's receipts around them still show.
      const unreadable = [null, 4, { chainId, from: 7, status: "pending", originalHash: "0x" + "8".repeat(64), hash: "0x" + "8".repeat(64), createdAt: 20 },
        { chainId, from: wallet, status: "pending", originalHash: "0x" + "9".repeat(64), hash: null, createdAt: 20 }];
      localStorage.setItem("bonzai.protocol.transactions.v1", JSON.stringify([...unreadable, ...statuses.map((status, index) => ({
        chainId, from: wallet, status, originalHash: "0x" + String(index + 1).repeat(64), hash: "0x" + String(index + 1).repeat(64), createdAt: 10 - index,
      }))]));
      const source = await fetch("/src/components/ProtocolRecovery.vue").then((r) => r.text());
      const { createApp } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      // The catalog the view imports, at its exact URL.
      window.catalog = (await import(source.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1])).i18n;
      window.catalog.setLocale("en");
      const { default: View } = await import("/src/components/ProtocolRecovery.vue");
      createApp(View).mount("#app");
    }, wallet);
    await page.locator("summary", { hasText: "Transaction Receipts" }).click();
    const said = () => page.locator(".recovery-row > span").evaluateAll((spans) => spans.map((span) => span.firstChild.textContent.trim()));
    await page.locator(".recovery-row").nth(4).waitFor();
    assert.equal(await page.locator(".recovery-row").count(), 5, "every readable receipt, and nothing else");
    assert.deepEqual(await said(), ["Awaiting confirmation", "Confirmed", "Failed on the network", "Replaced in the wallet", "Cancelled in the wallet"]);
    await page.evaluate(() => window.catalog.setLocale("fr"));
    await page.waitForFunction(() => document.querySelector(".recovery-row > span")?.textContent.includes("En attente"));
    assert.deepEqual(await said(), ["En attente de confirmation", "Confirmée", "Échouée sur le réseau", "Remplacée dans le portefeuille", "Annulée dans le portefeuille"]);
    // Only a pending one is checked again.
    assert.equal(await page.locator(".recovery-row button").count(), 1);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
