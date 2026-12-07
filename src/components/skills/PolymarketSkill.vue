<template>
  <!-- Every label comes from the catalog (`polymarketScreen.*`): the phrase bridge for older screens stays out. -->
  <div class="pm" data-i18n-skip>
    <!-- Where the research stands: what was retrieved, from where and when, and the one action that calls outside. -->
    <section class="pm-head">
      <div class="pm-status">
        <div class="pm-status__text">
          <p class="pm-state" :class="`is-${viewState}`" role="status">
            <span class="pm-state__dot" aria-hidden="true"></span>
            <strong>{{ stateLabel }}</strong>
          </p>
          <p v-tip="errorDetail" class="pm-now" :tabindex="errorDetail ? 0 : null">
            <span v-if="isAnalyzing" class="material-symbols-outlined pm-spin" aria-hidden="true">progress_activity</span>
            <span>{{ stateText }}</span>
          </p>
        </div>
        <div v-if="bridgeReady" class="pm-actions">
          <button v-tip="retrieveTip" type="button" class="bz-btn bz-btn--primary" :disabled="isAnalyzing" :aria-busy="isAnalyzing" @click="runAnalysis">
            <span class="material-symbols-outlined" aria-hidden="true">cloud_download</span>
            {{ result ? $t('polymarketScreen.retrieveAgain') : $t('polymarketScreen.retrieve') }}
          </button>
        </div>
      </div>
      <!-- Said before the first retrieval; once there is a result, the button and the filters carry it as their tooltip. -->
      <p v-if="bridgeReady && !result" class="pm-network">
        <span class="material-symbols-outlined" aria-hidden="true">public</span>
        <span>{{ $t('polymarketScreen.networkNotice', { host: sourceHost }) }}</span>
      </p>

      <dl v-if="viewState === 'ready'" class="pm-figures">
        <div v-for="(figure, index) in figures" :key="figure.key" v-tip="$t(figure.tipKey)" class="pm-figure" :style="{ '--i': index }" tabindex="0">
          <dd><b class="bz-metric">{{ figure.value }}</b></dd>
          <dt>{{ $t(figure.key) }}</dt>
        </div>
      </dl>
    </section>

    <!-- What to retrieve. A change here calls outside only once the owner has started a retrieval. -->
    <section v-if="bridgeReady" class="pm-filters" :aria-label="$t('polymarketScreen.filters')">
      <div class="pm-filter pm-filter--wide">
        <p id="pm_filter_category" class="pm-filter__label">{{ $t('polymarketScreen.filterCategory') }}</p>
        <div v-tip="lockTip" class="pm-choices" role="radiogroup" aria-labelledby="pm_filter_category">
          <template v-for="cat in categories" :key="cat.key">
            <input :id="`pm_category_${cat.key}`" type="radio" name="pm_category" :value="cat.key" :checked="selectedCategory === cat.key" :disabled="isAnalyzing" @change="selectCategoryAndAnalyze(cat.key)" />
            <label :for="`pm_category_${cat.key}`">
              <span class="material-symbols-outlined" aria-hidden="true">{{ cat.icon }}</span>
              <span>{{ categoryLabel(cat.key) }}</span>
            </label>
          </template>
        </div>
      </div>
      <div class="pm-filter">
        <p id="pm_filter_period" class="pm-filter__label">{{ $t('polymarketScreen.filterPeriod') }}</p>
        <div v-tip="lockTip" class="pm-choices" role="radiogroup" aria-labelledby="pm_filter_period">
          <template v-for="period in periods" :key="period.key">
            <input :id="`pm_period_${period.key}`" type="radio" name="pm_period" :value="period.key" :checked="selectedTimePeriod === period.key" :disabled="isAnalyzing" @change="selectTimePeriodAndAnalyze(period.key)" />
            <label :for="`pm_period_${period.key}`">{{ periodLabel(period.key) }}</label>
          </template>
        </div>
      </div>
      <div class="pm-filter">
        <p id="pm_filter_holders" class="pm-filter__label">{{ $t('polymarketScreen.filterHolders') }}</p>
        <div v-tip="lockTip" class="pm-choices" role="radiogroup" aria-labelledby="pm_filter_holders">
          <template v-for="level in convictionLevels" :key="level.key">
            <input :id="`pm_holders_${level.key}`" type="radio" name="pm_holders" :value="level.key" :checked="selectedConviction === level.key" :disabled="isAnalyzing" @change="selectConvictionAndAnalyze(level.key)" />
            <label :for="`pm_holders_${level.key}`"><b class="bz-metric">{{ level.key }}</b></label>
          </template>
          <span class="pm-choices__unit">{{ $t('polymarketScreen.filterHoldersUnit') }}</span>
        </div>
      </div>
    </section>

    <!-- Positions several of the listed traders hold: data to start from, with where it came from. -->
    <section v-if="viewState === 'ready'" class="pm-section">
      <h3>{{ $t('polymarketScreen.positionsTitle') }}</h3>
      <p v-if="!positions.length" class="pm-help">{{ $t('polymarketScreen.positionsNone', { count: resultMeta.minConviction }) }}</p>
      <ol v-else class="pm-list">
        <li v-for="(rec, rIdx) in positions" :key="rIdx" class="pm-position">
          <div class="pm-position__text">
            <!-- The market's own page, from the question itself: a quiet link, not a call to act. -->
            <h4>
              <a v-if="rec.slug" v-tip="$t('polymarketScreen.viewMarketTip')" :href="marketUrl(rec.slug)" class="pm-position__link" @click.prevent="openMarket(rec.slug)">{{ rec.question }}</a>
              <template v-else>{{ rec.question }}</template>
            </h4>
            <p class="pm-position__facts">
              <span>{{ $t('polymarketScreen.outcomeHeld') }}</span>
              <strong>{{ rec.outcome }}</strong>
              <span v-if="rec.market?.endDate">· {{ $t('polymarketScreen.closes', { date: formatDay(rec.market.endDate) }) }}</span>
            </p>
            <ul v-if="rec.traders && rec.traders.length" class="pm-holders" :aria-label="$t('polymarketScreen.heldBy')">
              <li v-for="(t, tIdx) in rec.traders" :key="tIdx">
                <b class="bz-metric">{{ t.rank }}</b>
                <span class="pm-holders__name">{{ traderName(t) }}</span>
                <span>{{ $t('polymarketScreen.holderShares', { shares: formatNumber(t.size) }) }}</span>
              </li>
            </ul>
          </div>
          <dl class="pm-position__figures">
            <div v-tip="$t('polymarketScreen.posHoldersTip', { total: traders.length })" tabindex="0">
              <dd><b class="bz-metric">{{ rec.conviction.traderCount }}</b></dd>
              <dt>{{ $t('polymarketScreen.posHolders') }}</dt>
            </div>
            <div v-tip="$t('polymarketScreen.posSharesTip')" tabindex="0">
              <dd><b class="bz-metric">{{ formatNumber(rec.conviction.totalSize) }}</b></dd>
              <dt>{{ $t('polymarketScreen.posShares') }}</dt>
            </div>
            <div v-if="hasPrice(rec)" v-tip="$t('polymarketScreen.posPriceTip')" tabindex="0">
              <dd><b class="bz-metric">{{ $t('polymarketScreen.priceValue', { cents: Math.round(rec.market.currentPrice * 100) }) }}</b></dd>
              <dt>{{ $t('polymarketScreen.posPrice') }}</dt>
            </div>
          </dl>
        </li>
      </ol>
    </section>

    <!-- The traders the positions were read from, and those for whom nothing came back. -->
    <section v-if="viewState === 'ready' && traders.length" class="pm-section">
      <h3>{{ $t('polymarketScreen.tradersTitle', { period: periodLabel(resultMeta.timePeriod) }) }}</h3>
      <table class="pm-table">
        <thead>
          <tr>
            <th scope="col">{{ $t('polymarketScreen.colRank') }}</th>
            <th scope="col">{{ $t('polymarketScreen.colTrader') }}</th>
            <th scope="col" class="is-figure"><span v-tip="$t('polymarketScreen.colProfitTip')" tabindex="0">{{ $t('polymarketScreen.colProfit') }}</span></th>
            <th scope="col" class="is-figure"><span v-tip="$t('polymarketScreen.colVolumeTip')" tabindex="0">{{ $t('polymarketScreen.colVolume') }}</span></th>
            <th scope="col" class="is-figure"><span v-tip="$t('polymarketScreen.colReadTip')" tabindex="0">{{ $t('polymarketScreen.colRead') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(trader, tIdx) in traders" :key="tIdx">
            <td><b class="bz-metric">{{ trader.rank }}</b></td>
            <td class="pm-table__who"><strong>{{ traderName(trader) }}</strong><small v-if="shortWallet(trader.proxyWallet) !== traderName(trader)">{{ shortWallet(trader.proxyWallet) }}</small></td>
            <td class="is-figure"><b class="bz-metric">{{ formatMoney(trader.pnl) }}</b></td>
            <td class="is-figure"><b v-if="trader.vol != null" class="bz-metric">{{ formatMoney(trader.vol) }}</b></td>
            <td class="is-figure">
              <b v-if="trader.positionCount > 0" class="bz-metric">{{ trader.positionCount }}</b>
              <span v-else v-tip="$t('polymarketScreen.readNoneTip')" class="pm-table__none" tabindex="0">{{ $t('polymarketScreen.readNone') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="tradersMissing" class="pm-help">{{ $t('polymarketScreen.missingNote', { count: tradersMissing }) }}</p>
    </section>
  </div>
</template>

<script>
import { ref, computed } from 'vue';
import { i18n } from '../../i18n/index.js';
import { vTip } from '../../services/company/guide/tooltip.js';
import polymarketAgent from '../polymarketAgent.js';

// The one outside service this screen calls, named to the owner before any call.
const SOURCE_HOST = 'data-api.polymarket.com';
const CATEGORY_KEYS = {
  OVERALL: 'polymarketScreen.catAll', POLITICS: 'polymarketScreen.catPolitics', SPORTS: 'polymarketScreen.catSports',
  CRYPTO: 'polymarketScreen.catCrypto', CULTURE: 'polymarketScreen.catCulture', ECONOMICS: 'polymarketScreen.catEconomics',
  TECH: 'polymarketScreen.catTech', FINANCE: 'polymarketScreen.catFinance', WEATHER: 'polymarketScreen.catWeather',
};
const PERIOD_KEYS = { DAY: 'polymarketScreen.period24h', WEEK: 'polymarketScreen.period7d', MONTH: 'polymarketScreen.period30d' };
const hasBridge = () => !!(window.polymarketProxy?.fetch || window.externalProxy?.get);

export default {
  name: 'PolymarketSkill',
  directives: { tip: vTip },
  props: {
    skill: {
      type: Object,
      default: null,
    },
    modelAvailable: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['analyzing', 'analysis-created'],
  setup(props, { emit }) {
    // State
    const isAnalyzing = ref(false);
    const selectedCategory = ref('OVERALL');
    const selectedTimePeriod = ref('WEEK');
    const selectedConviction = ref(2);
    const analysisHistory = ref([]);
    // Nothing leaves the device until the owner starts a retrieval; from then on a change of filter retrieves again.
    const started = ref(false);
    const bridgeReady = ref(hasBridge());

    // Configuration
    const categories = polymarketAgent.categories;
    const periods = [{ key: 'DAY' }, { key: 'WEEK' }, { key: 'MONTH' }];
    const convictionLevels = [{ key: 2 }, { key: 3 }, { key: 5 }, { key: 7 }, { key: 10 }];
    const categoryLabel = (key) => (CATEGORY_KEYS[key] ? i18n.t(CATEGORY_KEYS[key]) : key);
    const periodLabel = (key) => (PERIOD_KEYS[key] ? i18n.t(PERIOD_KEYS[key]) : key);

    // What the last retrieval brought back
    const result = computed(() => analysisHistory.value[0] || null);
    const resultMeta = computed(() => result.value?.meta || {});
    const traders = computed(() => result.value?.topTraders || []);
    const positions = computed(() => result.value?.recommendations || []);
    const tradersMissing = computed(() => traders.value.filter((t) => !(t.positionCount > 0)).length);
    const viewState = computed(() => {
      if (isAnalyzing.value) return 'loading';
      if (result.value?.error) return 'error';
      if (result.value) return 'ready';
      return bridgeReady.value ? 'idle' : 'unavailable';
    });
    const stateLabel = computed(() => i18n.t({
      idle: 'polymarketScreen.stateIdle', loading: 'polymarketScreen.stateLoading', ready: 'polymarketScreen.stateReady',
      error: 'polymarketScreen.stateError', unavailable: 'polymarketScreen.stateUnavailable',
    }[viewState.value]));
    const stateText = computed(() => {
      if (viewState.value === 'loading') return i18n.t('polymarketScreen.textLoading');
      if (viewState.value === 'unavailable') return i18n.t('polymarketScreen.textUnavailable');
      if (viewState.value === 'error') {
        const message = String(result.value.error || '');
        if (/proxy not available/i.test(message)) return i18n.t('polymarketScreen.textUnavailable');
        if (/No traders found/i.test(message)) return i18n.t('polymarketScreen.errorNoTraders');
        const status = message.match(/\bHTTP (\d{3})\b/)?.[1];
        if (status) return i18n.t('polymarketScreen.errorHttp', { status });
        if (/fetch|network|ENOTFOUND|ECONN|EAI_AGAIN|timed? ?out/i.test(message)) return i18n.t('polymarketScreen.errorNetwork');
        return i18n.t('polymarketScreen.errorOther');
      }
      if (viewState.value === 'ready') return i18n.t('polymarketScreen.textReady', { time: i18n.date(resultMeta.value.analyzedAt), host: SOURCE_HOST });
      return i18n.t('polymarketScreen.textIdle');
    });
    const figures = computed(() => [
      { key: 'polymarketScreen.figurePositions', tipKey: 'polymarketScreen.figurePositionsTip', value: positions.value.length },
      { key: 'polymarketScreen.figureTraders', tipKey: 'polymarketScreen.figureTradersTip', value: traders.value.length },
      { key: 'polymarketScreen.figureRead', tipKey: 'polymarketScreen.figureReadTip', value: `${traders.value.length - tradersMissing.value} / ${traders.value.length}` },
      { key: 'polymarketScreen.figureScanned', tipKey: 'polymarketScreen.figureScannedTip', value: resultMeta.value.positionsScanned ?? 0 },
    ]);
    // Once a result is on the page the network notice leaves it: a retrieval or a filter change says it where it is made.
    const networkTip = computed(() => (result.value ? i18n.t('polymarketScreen.networkNotice', { host: SOURCE_HOST }) : null));
    // What the service itself said, in its own words, for whoever needs it: kept out of the sentence, offered on hover.
    const errorDetail = computed(() => (viewState.value === 'error' ? String(result.value?.error || '').trim() || null : null));
    const lockTip = computed(() => (isAnalyzing.value ? i18n.t('polymarketScreen.filtersBusyTip') : networkTip.value));
    const retrieveTip = computed(() => (isAnalyzing.value ? i18n.t('polymarketScreen.retrieveBusyTip') : networkTip.value));

    // Methods
    const formatNumber = (num) => {
      if (num === null || num === undefined || Number.isNaN(Number(num))) return '0';
      return i18n.number(Number(num), { notation: 'compact', maximumFractionDigits: 1 });
    };
    const formatMoney = (num) => i18n.number(Number(num) || 0, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
    const formatDay = (value) => {
      const day = new Date(value);
      return Number.isNaN(day.getTime()) ? String(value) : i18n.date(day, { dateStyle: 'medium' });
    };
    const shortWallet = (wallet) => (wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : '');
    // A public name when the trader has one; the address, shortened, otherwise.
    const traderName = (trader) => {
      const name = String(trader?.userName || '').trim();
      return name && !/^0x[0-9a-f]{20,}/i.test(name) ? name : shortWallet(trader?.proxyWallet) || name;
    };
    const hasPrice = (rec) => Number.isFinite(rec?.market?.currentPrice);

    const selectCategoryAndAnalyze = (category) => {
      selectedCategory.value = category;
      if (started.value) runAnalysis();
    };

    const selectTimePeriodAndAnalyze = (period) => {
      selectedTimePeriod.value = period;
      if (started.value) runAnalysis();
    };

    const selectConvictionAndAnalyze = (level) => {
      selectedConviction.value = level;
      if (started.value) runAnalysis();
    };

    const runAnalysis = async () => {
      if (isAnalyzing.value) return;
      bridgeReady.value = hasBridge();
      if (!bridgeReady.value) return;
      started.value = true;
      isAnalyzing.value = true;
      emit('analyzing', true);

      const selectedCat = categories.find((c) => c.key === selectedCategory.value);

      try {
        const results = await polymarketAgent.execute(
          {
            numTraders: 10,
            timePeriod: selectedTimePeriod.value,
            category: selectedCategory.value,
            minConviction: selectedConviction.value,
          },
          {}
        );

        analysisHistory.value = [
          {
            ...results,
            // The team informs and advises nobody: the size the service computes for copying a position is not kept.
            recommendations: (results.recommendations || []).map(({ suggestedSize, ...position }) => position),
            meta: {
              ...results.meta,
              categoryLabel: selectedCat?.label || selectedCategory.value,
              timePeriod: selectedTimePeriod.value,
              category: selectedCategory.value,
              minConviction: selectedConviction.value,
              source: SOURCE_HOST,
              tradersWithoutPositions: (results.topTraders || []).filter((t) => !(t.positionCount > 0)).map((t) => t.proxyWallet || t.userName),
            },
          },
        ];
        if (!results?.error && results?.success !== false) emit('analysis-created', analysisHistory.value[0]);
      } catch (e) {
        analysisHistory.value = [{ error: e.message }];
      } finally {
        isAnalyzing.value = false;
        emit('analyzing', false);
      }
    };

    const marketUrl = (slug) => `https://polymarket.com/event/${encodeURIComponent(slug)}`;
    const openMarket = (slug) => {
      if (window.electronAPI?.openExternal) {
        window.electronAPI.openExternal(marketUrl(slug));
      }
    };

    return {
      isAnalyzing,
      selectedCategory,
      selectedTimePeriod,
      selectedConviction,
      analysisHistory,
      started,
      bridgeReady,
      sourceHost: SOURCE_HOST,
      categories,
      periods,
      convictionLevels,
      categoryLabel,
      periodLabel,
      result,
      resultMeta,
      traders,
      positions,
      tradersMissing,
      viewState,
      stateLabel,
      stateText,
      figures,
      lockTip,
      errorDetail,
      marketUrl,
      retrieveTip,
      formatNumber,
      formatMoney,
      formatDay,
      shortWallet,
      traderName,
      hasPrice,
      selectCategoryAndAnalyze,
      selectTimePeriodAndAnalyze,
      selectConvictionAndAnalyze,
      runAnalysis,
      openMarket,
    };
  },
};
</script>

<style scoped>
/* One page: a head that says what was retrieved, from where and when; the filters; then rows under hairlines.
   Sections 32px apart (48px on wide views), groups 24px, items 16px; sizes, spacing and weights from tokens.css. */
.pm, .pm * { box-sizing: border-box; }
.pm { container-type: inline-size; display: grid; gap: 0; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.pm :where(p, h3, h4, dl, dd, dt, ul, ol) { margin: 0; padding: 0; }
.pm :where(ul, ol) { list-style: none; }
.pm .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.pm .bz-btn { width: auto; flex: none; }
.pm :is(.bz-btn, [tabindex="0"]):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }

/* Head */
.pm-head { display: grid; gap: var(--bz-space-5); min-width: 0; }
.pm-status { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-5); align-items: flex-start; justify-content: space-between; min-width: 0; }
.pm-status__text { display: grid; gap: var(--bz-space-2); min-width: 0; flex: 1 1 320px; }
.pm-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --pm-tone: var(--bz-fg-low); }
.pm-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.pm-state.is-ready { --pm-tone: var(--bz-success); }
.pm-state.is-loading { --pm-tone: var(--bz-accent); }
.pm-state.is-error, .pm-state.is-unavailable { --pm-tone: var(--bz-warning); }
.pm-state__dot { flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--pm-tone); }
.pm-state.is-idle .pm-state__dot { background: none; border: 1px solid var(--pm-tone); }
.pm-now { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; min-width: 0; }
.pm-now .material-symbols-outlined { color: var(--bz-accent); }
.pm-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }
.pm-network { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.pm-network .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }

/* Figures side by side, no frame around them. */
.pm-figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--bz-space-4) 0; }
.pm-figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); animation: pm-in var(--bz-dur-slow) var(--bz-ease-out) both; animation-delay: calc(var(--i, 0) * 70ms); }
.pm-figure:first-child { padding-left: 0; border-left: 0; }
.pm-figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); white-space: nowrap; }
.pm-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* Filters: one grid of three groups. */
.pm-filters { margin-top: var(--bz-space-6); display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-5) var(--bz-space-6); min-width: 0; }
.pm-filter { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; }
.pm-filter--wide { grid-column: 1 / -1; }
.pm-filter__label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.pm-section h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }

/* A choice among a few: the real radio keeps the keyboard, its label is what is seen. */
.pm-choices { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }
.pm-choices input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.pm-choices label { display: inline-flex; gap: var(--bz-space-2); align-items: center; min-height: 36px; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.pm-choices label .material-symbols-outlined { font-size: var(--bz-type-18); }
.pm-choices label .bz-metric { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-metric); }
.pm-choices label:hover { color: var(--bz-fg); border-color: var(--bz-fg-low); }
.pm-choices input:checked + label { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.pm-choices input:disabled + label { cursor: default; }
.pm-choices input:disabled:not(:checked) + label:hover { color: var(--bz-fg-mid); border-color: var(--bz-border-strong); }
.pm-choices input:focus-visible + label { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.pm-choices__unit { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }

/* Sections and their rows */
.pm-section { margin-top: var(--bz-space-6); display: grid; gap: var(--bz-space-3); min-width: 0; align-content: start; animation: pm-in var(--bz-dur-base) var(--bz-ease-out) both; }
.pm-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.pm-list { display: grid; }
.pm-position { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); gap: var(--bz-space-4) var(--bz-space-6); align-items: start; padding: var(--bz-space-5) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.pm-position:first-child { padding-top: var(--bz-space-2); }
.pm-position__text { display: grid; gap: var(--bz-space-2); justify-items: start; min-width: 0; }
.pm-position h4 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); overflow-wrap: anywhere; }
.pm-position__link { color: inherit; text-decoration: none; border-radius: var(--bz-r-xs); }
.pm-position__link:hover { text-decoration: underline; text-decoration-color: var(--bz-fg-low); text-underline-offset: 3px; }
.pm-position__link:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.pm-position__facts { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-2); align-items: baseline; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.pm-position__facts strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.pm-holders { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-5); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.pm-holders li { display: inline-flex; gap: var(--bz-space-2); align-items: baseline; min-width: 0; }
.pm-holders b { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.pm-holders__name { color: var(--bz-fg); overflow-wrap: anywhere; }
.pm-position__figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) 0; min-width: 0; }
.pm-position__figures > div { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-4); border-left: 1px solid var(--bz-border); }
.pm-position__figures > div:first-child { padding-left: 0; border-left: 0; }
.pm-position__figures b { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); white-space: nowrap; }
.pm-position__figures dt { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* Traders */
.pm-table { width: 100%; border-collapse: collapse; background: none; color: inherit; }
.pm-table :is(th, td) { padding: var(--bz-space-3) var(--bz-space-4) var(--bz-space-3) 0; border: 0; border-bottom: 1px solid var(--bz-border); text-align: start; vertical-align: baseline; }
.pm-table :is(th, td):last-child { padding-right: 0; }
.pm-table th { padding-top: 0; padding-bottom: var(--bz-space-2); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-weight: var(--bz-weight-regular); }
.pm-table :is(th, td).is-figure { text-align: end; white-space: nowrap; }
.pm-table td:first-child { width: var(--bz-space-7); }
.pm-table td:first-child b { color: var(--bz-fg-mid); }
.pm-table td b { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.pm-table__who strong { font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.pm-table__who small { display: block; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.pm-table__none { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); white-space: normal; }

.pm-spin { animation: pm-turn 1s linear infinite; }
@keyframes pm-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes pm-turn { to { transform: rotate(360deg); } }

@container (min-width: 1100px) {
  .pm-filters, .pm-section { margin-top: var(--bz-space-7); }
}
@container (max-width: 820px) {
  .pm-position { grid-template-columns: minmax(0, 1fr); }
  .pm-position__figures { max-width: 420px; }
}
@container (max-width: 620px) {
  .pm-filters { grid-template-columns: minmax(0, 1fr); }
  .pm-figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pm-figure { padding: 0 var(--bz-space-3); }
  .pm-figure:nth-child(odd) { padding-left: 0; border-left: 0; }
  .pm-actions .bz-btn { flex: 1 1 auto; }
  .pm-table :is(th, td) { padding-right: var(--bz-space-3); }
}
@media (prefers-reduced-motion: reduce) {
  .pm-section, .pm-figure, .pm-spin { animation: none; }
  .pm-choices label { transition: none; }
}
</style>
