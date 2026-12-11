import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { parse } from '@vue/compiler-sfc';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;
test('currency basket keeps exact balances, isolated failures and usable layouts without financial actions', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 1000 } });
    page.setDefaultTimeout(10000);
    const external = [];
    const origin = new URL(url).origin;
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin !== origin) { external.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body><div id="basket-test"></div></body></html>');
    const appSource = await readFile(new URL('../src/App.vue', import.meta.url), 'utf8');
    const { descriptor } = parse(appSource);
    await page.addStyleTag({ content: descriptor.styles.filter(style => !style.scoped).map(style => style.content).join('\n') });
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { ethers } = await import(`/node_modules/.vite/deps/ethers.js?v=${servedDeps}`);
      const { CONFIG } = await import('/src/config/web3.config.js');
      const { web3Service } = await import('/src/services/web3.service.js');
      const { default: RewardsView } = await import('/src/components/RewardsView.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      const { bonzaiStakingService } = await import('/src/services/bonzaiStaking.service.js');
      i18n.setLocale('en');
      window.rewardsCatalog = i18n;
      window.rewardsStaking = bonzaiStakingService;
      const wallet = '0x0000000000000000000000000000000000000001';
      const usdc = '0x0000000000000000000000000000000000000002';
      const social = '0x0000000000000000000000000000000000000003';
      const broken = '0x0000000000000000000000000000000000000004';
      CONFIG.basketRewards.contractAddress = '0x0000000000000000000000000000000000000010';
      CONFIG.stakingEconomy.stakingVaultAddress = '0x0000000000000000000000000000000000000011';
      CONFIG.stakingEconomy.tokenAddress = '0x0000000000000000000000000000000000000012';
      CONFIG.stakingEconomy.basketRewardsAddress = CONFIG.basketRewards.contractAddress;
      CONFIG.mintPool.contractAddress = null;
      const iface = new ethers.Interface([
        'function currentEpoch() view returns(uint256)', 'function rewardCurrencyCount() view returns(uint256)',
        'function epochDuration() view returns(uint256)', 'function genesisTime() view returns(uint256)',
        'function getRewardCurrencies(uint256,uint256) view returns(address[])',
        'function claimable(address,address,uint256) view returns(uint256)',
        'function symbol() view returns(string)', 'function decimals() view returns(uint8)',
        'function positionOf(address) view returns(uint256 amount,uint256 lockedUntil,uint32 contributionScore,uint16 lockMultiplier,uint16 contributionMultiplier,uint8 tier,uint256 weight)',
        'function totalStaked() view returns(uint256)', 'function rewardActive(address) view returns(bool)',
        'function rewardExitAt(address) view returns(uint256)', 'function REWARD_EXIT_DELAY() view returns(uint256)',
      ]);
      window.basketFixture = { broken: false, empty: false, offline: false, financialCalls: 0, reads: [], currentEpoch: 1, staked: 33000n, tier: 5 };
      const fixture = window.basketFixture;
      const currencies = () => [ethers.ZeroAddress, usdc, social, ...(fixture.broken ? [broken] : [])];
      const provider = { call: async ({ data, to }) => {
        if (fixture.offline) throw new Error('Rewards RPC unavailable. Refresh to retry.');
        const fn = iface.getFunction(data.slice(0, 10));
        const args = iface.decodeFunctionData(fn, data);
        fixture.reads.push(fn.name);
        const encode = values => iface.encodeFunctionResult(fn, values);
        if (fn.name === 'currentEpoch') return encode([fixture.currentEpoch]);
        if (fn.name === 'rewardCurrencyCount') return encode([currencies().length]);
        if (fn.name === 'epochDuration') return encode([604800]);
        if (fn.name === 'genesisTime') return encode([1700000000]);
        if (fn.name === 'getRewardCurrencies') return encode([currencies().slice(Number(args[0]), Number(args[0]) + Number(args[1]))]);
        if (to.toLowerCase() === broken) throw new Error('This currency is temporarily unavailable.');
        if (fn.name === 'symbol') return encode([to.toLowerCase() === usdc ? 'USDC' : 'AVALON']);
        if (fn.name === 'decimals') return encode([to.toLowerCase() === usdc ? 6 : 18]);
        if (fn.name === 'claimable') {
          if (args[0].toLowerCase() !== wallet) throw new Error('Unexpected wallet');
          const amount = args[1].toLowerCase() === usdc ? 123456789012345678901234567n
            : args[1].toLowerCase() === social ? 123456789012345678901234567890123456789n : 1250000000000000000n;
          return encode([fixture.empty ? 0n : amount]);
        }
        if (fn.name === 'positionOf') return encode([fixture.staked * 10n ** 18n, 0, 0, 10000, 10000, fixture.tier, fixture.staked * 10n ** 18n]);
        if (fn.name === 'totalStaked') return encode([100000n * 10n ** 18n]);
        if (fn.name === 'rewardActive') return encode([true]);
        if (fn.name === 'rewardExitAt') return encode([0]);
        if (fn.name === 'REWARD_EXIT_DELAY') return encode([90 * 86400]);
        throw new Error(`Unexpected read ${fn.name}`);
      } };
      web3Service.getProvider = async () => provider;
      const blockFinancial = async () => { fixture.financialCalls++; throw new Error('Financial action forbidden in read-only UI fixture'); };
      web3Service.getBrowserProvider = blockFinancial;
      web3Service.getSigner = blockFinancial;
      web3Service.switchNetwork = blockFinancial;
      // The production state is readonly. Replace its exported test seam rather
      // than attempting to mutate the real connection state or open a wallet.
      web3Service.state = reactive({ ...web3Service.state, walletAddress: wallet, currentChainId: Number(CONFIG.basketRewards.chainId) });
      window.basketWeb3 = web3Service;
      createApp({ render: () => h(RewardsView) }).use(createI18nPlugin()).directive('tip', vTip).mount('#basket-test');
    }, await servedDepsVersion(url));
    const modal = page.locator('.rewards-view');
    // A tooltip is read the way a screen reader reads it: the text of what aria-describedby names.
    const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
    const filled = () => modal.locator('.bz-btn--primary').evaluateAll((buttons) => buttons.map((button) => button.textContent.replace(/arrow_forward/, '').trim()));
    assert.equal(await page.getByRole('dialog').count(), 0, 'rewards is a page, not a dialog');
    await modal.waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.basket-currency').length === 3, null, { timeout: 10000 }).catch(async failure => {
      throw new Error(`${failure.message}\n${await modal.innerText()}\nReads: ${JSON.stringify(await page.evaluate(() => window.basketFixture.reads))}`);
    });
    const row = symbol => modal.locator('.basket-currency').filter({ has: page.locator('strong', { hasText: new RegExp(`^${symbol}$`) }) });
    // Every digit of a claimable balance, in the owner's number format.
    assert.equal(await row('USDC').locator('.basket-amount').innerText(), '123,456,789,012,345,678,901.234567');
    assert.equal(await row('AVALON').locator('.basket-amount').innerText(), '123,456,789,012,345,678,901.234567890123456789');
    assert.equal(await row('ETH').locator('.basket-amount').innerText(), '1.25');
    assert.match(await modal.innerText(), /LVL5/);
    // At LVL5, the level offered is the next one, with the stake that reaches it.
    assert.equal(await modal.getByRole('button', { name: /^LVL6/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await modal.getByLabel('Add to your stake').inputValue(), '17000');
    assert.doesNotMatch(await modal.innerText(), /\[object Object\]/);
    // Every control says what it does, or why it is off; the page's one filled button is the next step.
    for (const control of await modal.locator('button, a[href]').all()) assert.ok(await described(control), `${await control.innerText()} has a tooltip`);
    assert.deepEqual(await filled(), ['Review stake']);

    await page.evaluate(() => { window.basketFixture.broken = true; });
    await modal.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.basket-currency').length === 4);
    assert.equal(await row('USDC').locator('.basket-amount').innerText(), '123,456,789,012,345,678,901.234567');
    const unreadable = modal.locator('.basket-currency').last();
    assert.equal(await unreadable.getByRole('button').isDisabled(), true);
    // The currency's failure in the view's words; the network's own stay in its tooltip, still there to read.
    assert.match(await unreadable.innerText(), /This currency could not be read\./);
    assert.doesNotMatch(await unreadable.innerText(), /temporarily unavailable/);
    assert.match(await described(unreadable.locator('.currency-error')), /temporarily unavailable/);

    for (const theme of ['default', 'light', 'terminal', 'sunset']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      for (const width of [1440, 800, 360]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await modal.evaluate(element => element.scrollWidth <= element.clientWidth), `${theme}/${width}: basket does not overflow`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: page does not overflow`);
        for (const button of await modal.locator('.basket-currency button').all()) {
          assert.ok(await button.evaluate(element => { const a = element.getBoundingClientRect(); const b = element.closest('.rewards-view').getBoundingClientRect(); return a.left >= b.left && a.right <= b.right; }), `${theme}/${width}: claim control stays inside page`);
        }
      }
    }
    await page.evaluate(() => { window.basketFixture.broken = false; window.basketFixture.empty = true; });
    await modal.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.basket-currency').length === 3 && [...document.querySelectorAll('.basket-currency button')].every(button => button.disabled));
    assert.equal(await row('USDC').locator('.basket-amount').innerText(), '0');

    await page.evaluate(() => { window.basketFixture.offline = true; });
    await modal.getByRole('button', { name: 'Refresh', exact: true }).click();
    const basketAlert = modal.locator('.rewards-basket').getByRole('alert');
    await basketAlert.waitFor();
    assert.equal(await basketAlert.innerText(), 'Your rewards could not be read.');
    assert.match(await described(basketAlert), /RPC unavailable/);
    assert.equal(await modal.getByRole('button', { name: 'Refresh', exact: true }).isEnabled(), true);
    await page.evaluate(() => { window.basketFixture.offline = false; window.basketFixture.empty = false; });
    await modal.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.basket-currency').length === 3);
    assert.equal(await page.evaluate(() => window.basketFixture.financialCalls), 0);
    // Exploring levels and reviewing a stake must not invoke the wallet.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await modal.getByRole('button', { name: /^LVL6/ }).click();
    assert.equal(await modal.getByLabel('Add to your stake').inputValue(), '17000');
    await modal.getByRole('button', { name: 'Review stake', exact: true }).click();
    const review = modal.getByRole('region', { name: 'Review membership action' });
    await review.waitFor();
    assert.match(await review.innerText(), /Stake 17,000 BONZAI/);
    assert.match(await review.innerText(), /total 50,000 BONZAI/);
    assert.equal(await page.evaluate(() => window.basketFixture.financialCalls), 0);
    // While a review is open, its Confirm is the one filled button, and the controls it holds say so.
    assert.deepEqual(await filled(), ['Confirm in wallet']);
    assert.equal(await described(modal.getByRole('button', { name: /^LVL1/ })), 'Confirm or cancel the review above first.');

    // Declined in the wallet: said so, as in every view, with nothing behind it; a change of language says it again.
    await page.evaluate(() => { window.rewardsStaking.stakeForRewards = async () => ({ success: false, error: 'user rejected action (action="sendTransaction")', cause: Object.assign(new Error('user rejected action'), { code: 'ACTION_REJECTED' }) }); });
    await review.getByRole('button', { name: 'Confirm in wallet', exact: true }).click();
    const panelAlert = modal.locator('.membership-panel').getByRole('alert');
    await panelAlert.filter({ hasText: 'You declined it in the wallet; nothing was sent.' }).waitFor();
    assert.equal(await described(panelAlert), '');
    await page.evaluate(() => window.rewardsCatalog.setLocale('fr'));
    await panelAlert.filter({ hasText: 'Vous l’avez refusé dans le portefeuille ; rien n’a été envoyé.' }).waitFor();
    await modal.getByRole('heading', { name: 'Votre adhésion' }).waitFor();
    // French groups with narrow spaces and writes a decimal comma, every digit kept.
    const spaced = text => text.replace(/[\u202f\u00a0]/g, ' ');
    assert.equal(spaced(await row('AVALON').locator('.basket-amount').innerText()), '123 456 789 012 345 678 901,234567890123456789');
    assert.equal(spaced(await modal.locator('.stake-review strong').innerText()), 'Staker 17 000 BONZAI');
    assert.match(spaced(await modal.locator('.stake-review p').first().innerText()), /atteindra 50 000 BONZAI/);
    for (const english of ['Your membership', 'Every level builds on the last.', 'One stake. Many rewards.', 'Inference Provider Rewards', 'Review stake', 'Payments & Royalties'])
      assert.equal(await modal.getByText(english, { exact: true }).count(), 0, `${english} is said in French`);
    // The review stays open after a decline, to confirm again: its Confirm says what it does in French too.
    assert.match(await described(modal.getByRole('region', { name: 'Examiner l’action d’adhésion' }).getByRole('button', { name: 'Confirmer dans le portefeuille' })), /^Ouvre votre portefeuille pour le signer/);
    assert.equal(await described(modal.getByRole('button', { name: 'Examiner le stake' })), 'Confirmez ou annulez d’abord l’examen ci-dessus.');
    await page.evaluate(() => window.rewardsCatalog.setLocale('en'));
    await review.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await review.count(), 0);
    await page.evaluate(() => { window.basketWeb3.state.walletAddress = ''; });
    await modal.getByRole('button', { name: 'Connect to get started' }).waitFor();
    assert.equal(await modal.locator('.basket-currency').count(), 0, 'disconnect removes prior wallet rewards');
    // With no stake to read, LVL1 is offered; at the top level, the owner's own.
    assert.equal(await modal.getByRole('button', { name: /^LVL1/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(await modal.getByLabel('Choose your stake').inputValue(), '1000');
    await page.evaluate(() => { window.basketFixture.staked = 60000n; window.basketFixture.tier = 6; window.basketWeb3.state.walletAddress = '0x0000000000000000000000000000000000000001'; });
    await page.waitForFunction(() => document.querySelector('.level-option[aria-pressed="true"]')?.textContent.trim().startsWith('LVL6'));
    assert.equal(await modal.getByLabel('Add to your stake').inputValue(), '');
    assert.equal(await page.evaluate(() => window.basketFixture.financialCalls), 0);
    assert.deepEqual(external, [], 'the fixture never requests an external service');
  } finally { await browser.close(); }
});
