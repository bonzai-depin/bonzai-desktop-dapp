<template>
  <!-- Every label comes from the catalog (`chartScreen.*`): the phrase bridge for older screens stays out.
       This screen informs its owner. A projection is a model's output, shown with what it rests on; nothing here advises. -->
  <div class="chart-forecaster-skill" data-i18n-skip>
    <!-- The page measures its own width: the gap between its sections opens on wide views. -->
    <div class="chart-page">
      <!-- Where the run stands, the one action, what running sends out, and why a run stopped. -->
      <section class="chart-head">
        <div class="chart-status">
          <div class="chart-status__text">
            <p v-tip="$t('chartScreen.stateTip')" class="chart-state" :class="`is-${runState}`" role="status" tabindex="0">
              <span class="chart-state__dot" aria-hidden="true"></span>
              <strong>{{ stateLabel }}</strong>
            </p>
            <p class="chart-now">
              <span v-if="isForecasting" class="material-symbols-outlined chart-spin" aria-hidden="true">progress_activity</span>
              <span>{{ nowText }}</span>
            </p>
          </div>
          <div class="chart-actions">
            <button v-tip="runTip" type="button" class="bz-btn bz-btn--primary" :class="{ 'is-off': !canRun }" :aria-disabled="!canRun" :aria-busy="isForecasting" @click="runForecast">
              <!-- The one action: after a run that stopped, it is the retry, with whatever the form now holds. -->
              <span class="material-symbols-outlined" :class="{ 'chart-spin': isForecasting }" aria-hidden="true">{{ isForecasting ? 'progress_activity' : error ? 'refresh' : 'auto_graph' }}</span>
              {{ error ? $t('chartScreen.retry') : mode === 'backtest' ? $t('chartScreen.runBacktest') : $t('chartScreen.run') }}
            </button>
          </div>
        </div>
        <p class="chart-network">
          <span class="material-symbols-outlined" aria-hidden="true">public</span>
          <span>{{ networkText }}</span>
        </p>
        <div v-if="error" v-tip="errorDetail" class="chart-notice" role="alert" :tabindex="errorDetail ? 0 : null">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <!-- The state above already says the run did not complete: the notice gives the reason and what to try. -->
          <div class="chart-notice__body">
            <p>{{ error }}</p>
            <p v-if="errorHint">{{ errorHint }}</p>
          </div>
        </div>
      </section>

      <!-- What to project: the symbols, then the settings of the run. The forecasting model is a download requirement
           listed by the workflow above this screen, and nowhere here. -->
      <section class="chart-section">
        <header class="chart-section__head">
          <h3>
            <span>{{ $t('chartScreen.assets') }}</span>
            <b v-tip="$t('chartScreen.countTip', { max: maxSymbols })" class="bz-metric" tabindex="0">{{ selectionCount }}</b>
          </h3>
          <div class="chart-choices" role="radiogroup" :aria-label="$t('chartScreen.universe')">
            <template v-for="t in ['crypto', 'stock']" :key="t">
              <input :id="'cf_type_' + t" type="radio" name="cf_asset_type" :value="t" :checked="assetType === t" @change="setAssetType(t)" />
              <label :for="'cf_type_' + t">{{ t === 'crypto' ? $t('chartScreen.crypto') : $t('chartScreen.stocks') }}</label>
            </template>
          </div>
        </header>
        <div class="chart-section__body">
          <!-- Toggle buttons, not radios: a symbol is deselected by pressing it again, and up to three are held at once. -->
          <div class="chart-tickers" role="group" :aria-label="$t('chartScreen.assets')">
            <button
              v-for="a in activeAssetList"
              :key="a.symbol"
              v-tip="isTickerOff(a.symbol) ? $t('chartScreen.tickerLimitTip', { max: maxSymbols }) : null"
              type="button"
              class="chart-ticker"
              :class="{ 'is-selected': selectedSymbols.includes(a.symbol), 'is-off': isTickerOff(a.symbol) }"
              :aria-pressed="selectedSymbols.includes(a.symbol)"
              :aria-disabled="isTickerOff(a.symbol)"
              @click="toggleSymbol(a.symbol)"
            >
              <strong>{{ a.symbol }}</strong>
              <span v-if="a.name !== a.symbol">{{ a.name }}</span>
            </button>
          </div>

          <!-- Settings of the run: only what the chosen mode uses; the window of past prices is kept behind a disclosure. -->
          <div class="chart-settings">
            <div class="chart-fields">
              <div class="chart-field">
                <span id="cf_mode_label" class="chart-field__label">{{ $t('chartScreen.mode') }}</span>
                <div class="chart-choices" role="radiogroup" aria-labelledby="cf_mode_label">
                  <template v-for="m in ['forecast', 'backtest']" :key="m">
                    <input :id="'cf_mode_' + m" type="radio" name="cf_mode" :value="m" :checked="mode === m" @change="mode = m" />
                    <label :for="'cf_mode_' + m">{{ m === 'forecast' ? $t('chartScreen.modeForecast') : $t('chartScreen.modeBacktest') }}</label>
                  </template>
                </div>
              </div>
              <div v-if="mode === 'forecast'" class="chart-field">
                <label class="chart-field__label" for="cf_horizon">{{ $t('chartScreen.horizon') }}</label>
                <span class="chart-number"><input id="cf_horizon" v-model.number="horizonDays" type="number" class="chart-input" min="7" max="180" /><span>{{ $t('chartScreen.days') }}</span></span>
              </div>
              <div v-else class="chart-field">
                <label class="chart-field__label" for="cf_offset">{{ $t('chartScreen.offset') }}</label>
                <span class="chart-number"><input id="cf_offset" v-model.number="backtestOffsetDays" type="number" class="chart-input" min="7" max="180" /><span>{{ $t('chartScreen.days') }}</span></span>
              </div>
            </div>
            <p class="chart-help">{{ modeHelp }}</p>
            <details class="chart-more">
              <summary>{{ $t('chartScreen.moreSettings') }}</summary>
              <div class="chart-field">
                <label class="chart-field__label" for="cf_lookback">{{ $t('chartScreen.lookback') }}</label>
                <span class="chart-number"><input id="cf_lookback" v-model.number="lookbackDays" type="number" class="chart-input" min="90" max="1825" /><span>{{ $t('chartScreen.days') }}</span></span>
              </div>
            </details>
          </div>
        </div>
      </section>

      <!-- The result: each series with its source and the time it was retrieved, the chart, and what the projection rests on. -->
      <section v-if="assetResults.length > 0" class="chart-section">
        <h3>{{ chartTitle }}</h3>
        <div class="chart-section__body">
          <div class="chart-assets">
            <div v-for="row in rows" :key="row.symbol" class="chart-asset">
              <p class="chart-asset__head">
                <span class="chart-swatch" :class="`is-s${row.tone}`" aria-hidden="true"></span>
                <strong>{{ row.symbol }}</strong>
                <span>{{ row.source }}</span>
              </p>
              <dl class="chart-figures">
                <div v-for="figure in row.figures" :key="figure.key" v-tip="figure.tip" class="chart-figure" tabindex="0">
                  <dt>{{ figure.label }}</dt>
                  <dd><b class="bz-metric">{{ figure.value }}</b></dd>
                </div>
              </dl>
            </div>
          </div>
          <figure class="chart-plot">
            <div ref="chartContainer" class="chart-canvas" role="img" :aria-label="chartTitle"></div>
            <figcaption class="chart-help">{{ readingText }}</figcaption>
          </figure>
          <div class="chart-group">
            <h4>{{ $t('chartScreen.assumptions') }}</h4>
            <dl class="chart-facts">
              <div v-for="fact in assumptions" :key="fact.key">
                <dt>{{ fact.label }}</dt>
                <dd>{{ fact.text }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <!-- The description written on this device from the figures. -->
      <section v-if="narrative || narrativeError || isGeneratingNarrative" class="chart-section">
        <h3>{{ $t('chartScreen.description') }}</h3>
        <div class="chart-section__body">
          <BonzaiPulse v-if="isGeneratingNarrative" variant="dot" :label="$t('chartScreen.stageDescribing')" />
          <div v-else-if="narrativeError" v-tip="narrativeErrorDetail" class="chart-notice" role="alert" :tabindex="narrativeErrorDetail ? 0 : null">
            <span class="material-symbols-outlined" aria-hidden="true">error</span>
            <div class="chart-notice__body">
              <p>{{ narrativeError }}</p>
            </div>
          </div>
          <template v-else>
            <p class="chart-narrative">{{ narrative }}</p>
            <p class="chart-help">{{ $t('chartScreen.descriptionNote') }}</p>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>

<script>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { hubFileUrl } from '../../shared/hubRevisions.js';
import BonzaiPulse from '../BonzaiPulse.vue';
import { i18n } from '../../i18n/index.js';
import { vTip } from '../../services/company/guide/tooltip.js';
import { screenError, responseFailure, failureText, failureDetail, isMissingFile } from './serviceError.js';
import { taskCall } from '../../services/heldRun.js';


const API_BASE =
  (typeof process !== 'undefined' && process.env?.VITE_API_BASE) ||
  (window?.electronAPI?.env && window.electronAPI.env.API_BASE) ||
  'http://127.0.0.1:65000';

// Full Qwen3.5 4B MTP spec — mirrors the entry in flagship.js so loadModel
// receives the context/filesize/params needed to size the KV cache
// correctly. Without these fields the loader defaults to n_ctx=4096
// which overflows on the narrative prompt.
const NARRATIVE_LLM_SPEC = {
  filename: 'qwen3.5-4b-ud-q4_k_xl.gguf',
  url: hubFileUrl('unsloth/Qwen3.5-4B-MTP-GGUF', 'Qwen3.5-4B-UD-Q4_K_XL.gguf'),
  filesizeBytes: 2.8e9,
  parameters: 4e9,
  context: 32768,
  specType: 'draft-mtp',
  specDraftNMax: 2,
  mtp: true,
};

const CRYPTO_ASSETS = [
  { symbol: 'BTC', coingeckoId: 'bitcoin', name: 'Bitcoin' },
  { symbol: 'ETH', coingeckoId: 'ethereum', name: 'Ethereum' },
  { symbol: 'SOL', coingeckoId: 'solana', name: 'Solana' },
  { symbol: 'BNB', coingeckoId: 'binancecoin', name: 'BNB' },
  { symbol: 'XRP', coingeckoId: 'ripple', name: 'XRP' },
  { symbol: 'DOGE', coingeckoId: 'dogecoin', name: 'Dogecoin' },
  { symbol: 'ADA', coingeckoId: 'cardano', name: 'Cardano' },
  { symbol: 'AVAX', coingeckoId: 'avalanche-2', name: 'Avalanche' },
  { symbol: 'LINK', coingeckoId: 'chainlink', name: 'Chainlink' },
  { symbol: 'DOT', coingeckoId: 'polkadot', name: 'Polkadot' },
];

const STOCK_ASSETS = [
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'MSFT', name: 'Microsoft' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'AMZN', name: 'Amazon' },
  { symbol: 'NVDA', name: 'Nvidia' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'AMD', name: 'AMD' },
  { symbol: 'NFLX', name: 'Netflix' },
  { symbol: 'AVGO', name: 'Broadcom' },
];

const MAX_SYMBOLS = 3;
// The outside service each market's prices come from. It is named before the call and on every series.
const SOURCES = { crypto: 'CoinGecko', stock: 'Yahoo Finance' };
// One tone per series, taken from the theme: the swatch in the page and the line in the chart read the same token.
const SERIES_TONES = ['--chart-s0', '--chart-s1', '--chart-s2'];
const DAY = 86400;

// An error the screen can explain: its sentence, and the key of what to try next.
// Worded by the screen in the reader's language; the service's own words, if any, are kept as the detail.
const fail = (key, params, hintKey, detail = null) => Object.assign(screenError(key, params), { hintKey, detail });

// Every call goes to the local service on this device; it is the one that reaches the price source.
async function post(path, payload) {
  try {
    return await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw fail('chartScreen.errService');
  }
}

// Route both crypto + stocks through the Flask /forecast/history proxy.
// Yahoo Finance returns 401 to renderer-side `fetch` because of CORS; the
// proxy sidesteps that (and also normalizes the response shape so the
// component only parses one payload format).
async function fetchHistoryViaProxy(symbol, assetType, days) {
  const r = await post('/forecast/history', { symbol, assetType, days });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw fail('chartScreen.errHistory', { status: r.status }, 'chartScreen.hintSource', body.error ? String(body.error) : null);
  }
  return body.series || [];
}

export default {
  name: 'ChartForecasterSkill',
  components: { BonzaiPulse },
  directives: { tip: vTip },
  props: {
    skill: { type: Object, default: null },
    /** False while a model listed under Download Required is missing; null while that is being checked. */
    modelAvailable: { type: Boolean, default: null },
    /** Set when the screen works on a company task: every request names the task's team. */
    companyTask: { type: Object, default: null },
  },
  emits: ['status-update', 'result-created'],
  setup(props, { emit }) {
    const assetType = ref('crypto');
    const selectedSymbols = ref(['BTC']);
    const lookbackDays = ref(365);
    const horizonDays = ref(30);
    const mode = ref('forecast');
    const backtestOffsetDays = ref(30);
    const isForecasting = ref(false);
    const error = ref(null);
    const errorHint = ref(null);
    const errorDetail = ref(null);

    const assetResults = ref([]);
    const narrative = ref('');
    const isGeneratingNarrative = ref(false);
    // A description that could not be written is said in the description's place; the engine's words wait in the tooltip.
    const narrativeError = ref(null);
    const narrativeErrorDetail = ref(null);
    // What the run on screen was asked for: the result keeps describing it while the form is changed for the next one.
    const lastRun = ref(null);
    const stage = ref('');

    const chartContainer = ref(null);
    // Chart instance is destroyed + recreated on every render to avoid the
    // series-accumulation bug that corrupted the chart on the second run.
    let chart = null;

    const activeAssetList = computed(() =>
      assetType.value === 'crypto' ? CRYPTO_ASSETS : STOCK_ASSETS
    );

    const modeHelp = computed(() => mode.value === 'backtest'
      ? i18n.t('chartScreen.modeBacktestHelp', { days: backtestOffsetDays.value })
      : i18n.t('chartScreen.modeForecastHelp', { days: horizonDays.value, lookback: lookbackDays.value }));

    const titleFor = (run, symbols) => i18n.t(
      run.mode === 'backtest' ? 'chartScreen.titleBacktest' : 'chartScreen.titleForecast',
      { symbols: symbols.join(', '), days: run.days },
    );
    const chartTitle = computed(() => (lastRun.value && assetResults.value.length
      ? titleFor(lastRun.value, assetResults.value.map((r) => r.symbol))
      : titleFor({ mode: mode.value, days: mode.value === 'backtest' ? backtestOffsetDays.value : horizonDays.value }, selectedSymbols.value)));

    // Mean absolute gap between what was projected and what was recorded, over the days held back.
    const errorOf = (r) => {
      if (!r?.actualOverlay || !r?.forecast) return { mape: 0, n: 0 };
      const n = Math.min(r.actualOverlay.length, r.forecast.length);
      if (n === 0) return { mape: 0, n: 0 };
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const actual = r.actualOverlay[i];
        const pred = r.forecast[i];
        if (actual != null && actual !== 0) sum += Math.abs((actual - pred) / actual);
      }
      return { mape: (sum / n) * 100, n };
    };

    const backtestAccuracy = computed(() => {
      if ((lastRun.value?.mode ?? mode.value) !== 'backtest' || assetResults.value.length === 0) {
        return { mape: 0, n: 0 };
      }
      return errorOf(assetResults.value[0]);
    });

    // ─── Symbol selection ───────────────────────────────────────────────
    const toggleSymbol = (symbol) => {
      const idx = selectedSymbols.value.indexOf(symbol);
      if (idx >= 0) selectedSymbols.value.splice(idx, 1);
      else if (selectedSymbols.value.length < MAX_SYMBOLS) selectedSymbols.value.push(symbol);
    };
    const isTickerOff = (symbol) => !selectedSymbols.value.includes(symbol) && selectedSymbols.value.length >= MAX_SYMBOLS;
    const selectionCount = computed(() => `${selectedSymbols.value.length}/${MAX_SYMBOLS}`);

    const setAssetType = (t) => {
      assetType.value = t;
      selectedSymbols.value = t === 'crypto' ? ['BTC'] : ['AAPL'];
      assetResults.value = [];
      narrative.value = '';
      narrativeError.value = null;
      narrativeErrorDetail.value = null;
    };

    const fetchHistory = async (symbol, days) => {
      return fetchHistoryViaProxy(symbol, assetType.value, days);
    };

    // ─── Presentation helpers ────────────────────────────────────────────
    const formatPrice = (v) => {
      if (v == null || !isFinite(v)) return '—';
      const digits = Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 1 ? 2 : 4;
      return new Intl.NumberFormat(i18n.state.locale, { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
    };
    const formatPercent = (v, signed) => new Intl.NumberFormat(i18n.state.locale, { style: 'percent', minimumFractionDigits: signed ? 1 : 2, maximumFractionDigits: signed ? 1 : 2, signDisplay: signed ? 'exceptZero' : 'auto' }).format(v / 100);
    // A daily price is dated by its day; the retrieval is dated to the minute.
    const formatDay = (seconds) => (seconds ? new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(seconds * 1000)) : '—');
    const formatTime = (ms) => (ms ? new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms)) : '—');

    const assetSummary = (r) => {
      const last = r.history?.[r.history.length - 1]?.v ?? null;
      const forecastEnd = r.forecast?.[r.forecast.length - 1] ?? null;
      const pctChange = (last && forecastEnd) ? ((forecastEnd - last) / last) * 100 : 0;
      return { last, forecastEnd, pctChange };
    };

    // One block per series: its source and dates, then the figures of the mode that was run.
    const rows = computed(() => assetResults.value.map((r, index) => {
      const summary = assetSummary(r);
      const lastAt = r.history?.[r.history.length - 1]?.t;
      const endAt = lastAt ? lastAt + (r.forecast?.length || 0) * DAY : null;
      const figures = [
        { key: 'last', label: i18n.t('chartScreen.figLast'), value: formatPrice(summary.last), tip: i18n.t('chartScreen.figLastTip', { date: formatDay(lastAt) }) },
        { key: 'end', label: i18n.t('chartScreen.figEnd'), value: formatPrice(summary.forecastEnd), tip: i18n.t('chartScreen.figEndTip', { date: formatDay(endAt) }) },
      ];
      if (lastRun.value?.mode === 'backtest') {
        const accuracy = errorOf(r);
        figures.push(
          { key: 'actual', label: i18n.t('chartScreen.figActual'), value: formatPrice(r.actualOverlay?.[r.actualOverlay.length - 1]), tip: i18n.t('chartScreen.figActualTip') },
          { key: 'error', label: i18n.t('chartScreen.figError'), value: accuracy.n ? formatPercent(accuracy.mape, false) : '—', tip: i18n.t('chartScreen.figErrorTip', { days: accuracy.n }) },
        );
      } else {
        figures.push({ key: 'change', label: i18n.t('chartScreen.figChange'), value: summary.forecastEnd != null ? formatPercent(summary.pctChange, true) : '—', tip: i18n.t('chartScreen.figChangeTip') });
        if (r.lower80?.length && r.upper80?.length) {
          figures.push({ key: 'range', label: i18n.t('chartScreen.figRange'), value: `${formatPrice(r.lower80[r.lower80.length - 1])} – ${formatPrice(r.upper80[r.upper80.length - 1])}`, tip: i18n.t('chartScreen.figRangeTip') });
        }
      }
      return {
        symbol: r.symbol,
        tone: index % SERIES_TONES.length,
        source: i18n.t('chartScreen.sourceLine', { source: r.source, time: formatTime(r.retrievedAt), date: formatDay(r.lastDataAt || lastAt) }),
        figures,
      };
    }));

    const readingText = computed(() => {
      const run = lastRun.value || { mode: mode.value, days: backtestOffsetDays.value };
      const single = assetResults.value.length === 1;
      return [
        run.mode === 'backtest' ? i18n.t('chartScreen.readBacktest', { days: run.days }) : i18n.t('chartScreen.readLines'),
        single && assetResults.value[0].upper80?.length ? i18n.t('chartScreen.readRange') : '',
        single ? '' : i18n.t('chartScreen.readRebased'),
      ].filter(Boolean).join(' ');
    });

    const assumptions = computed(() => [
      { key: 'data', label: i18n.t('chartScreen.factData'), text: i18n.t('chartScreen.factDataText', { source: SOURCES[lastRun.value?.assetType || assetType.value], lookback: lastRun.value?.lookback ?? lookbackDays.value }) },
      { key: 'method', label: i18n.t('chartScreen.factMethod'), text: i18n.t('chartScreen.factMethodText') },
      { key: 'range', label: i18n.t('chartScreen.factRange'), text: i18n.t('chartScreen.factRangeText') },
      { key: 'limits', label: i18n.t('chartScreen.factLimits'), text: i18n.t('chartScreen.factLimitsText') },
    ]);

    // ─── Where the run stands ────────────────────────────────────────────
    const runState = computed(() => {
      if (isForecasting.value) return 'running';
      if (error.value) return 'error';
      if (!assetResults.value.length) return 'idle';
      return lastRun.value?.mode === 'backtest' ? 'backtest' : 'ready';
    });
    const stateLabel = computed(() => i18n.t({
      idle: 'chartScreen.stateIdle', running: 'chartScreen.stateRunning', ready: 'chartScreen.stateReady', backtest: 'chartScreen.stateBacktest', error: 'chartScreen.stateError',
    }[runState.value]));
    const nowText = computed(() => {
      if (runState.value === 'running') return stage.value;
      if (runState.value === 'error') return i18n.t('chartScreen.nowError');
      if (runState.value === 'idle') return i18n.t('chartScreen.nowIdle', { max: MAX_SYMBOLS });
      // The result's own title names the symbols and the days: the head says only what the result is.
      return runState.value === 'backtest' ? i18n.t('chartScreen.nowBacktest') : i18n.t('chartScreen.nowReady');
    });
    // Said before the call is made: which outside service is asked, and what leaves the device.
    const networkText = computed(() => i18n.t('chartScreen.network', { source: SOURCES[assetType.value] }));
    // Only a model known to be missing holds the run: the forecast would be refused.
    const waitsForDownload = computed(() => props.modelAvailable === false);
    const canRun = computed(() => !isForecasting.value && !waitsForDownload.value && selectedSymbols.value.length > 0);
    const runTip = computed(() => (isForecasting.value ? i18n.t('chartScreen.runTipBusy')
      : waitsForDownload.value ? i18n.t('workflowFailure.waitForDownload')
      : selectedSymbols.value.length ? null : i18n.t('chartScreen.runTipEmpty')));
    const say = (text) => { stage.value = text; emit('status-update', text); };

    const callForecast = async (series, horizon) => {
      const r = await post('/forecast', {
        series: series.map((p) => p.v),
        horizon,
        freq: 1,
      });
      if (!r.ok) {
        // A model file not on this device is said as a download requirement, which already says what to do.
        const body = await r.json().catch(() => ({}));
        throw Object.assign(responseFailure('chartScreen.errForecast', r, body, { status: r.status }), {
          hintKey: isMissingFile(r.status, body?.code || body?.error) ? null : 'chartScreen.hintModel',
        });
      }
      return r.json();
    };

    // ─── Chart rendering: destroy + recreate on every render. ────────────
    // The "clear series" approach leaked series between runs on the
    // lightweight-charts v4 API; full reset is cheap and correct.
    const destroyChart = () => {
      if (!chart) return;
      try { chart.remove(); } catch {}
      chart = null;
    };

    const renderChart = async () => {
      await nextTick();
      if (!chartContainer.value) return;
      destroyChart();

      const { createChart, LineStyle } = await import('lightweight-charts');
      // A theme change can ask for a drawing while another one waits on the import: only one chart is kept.
      destroyChart();
      if (!chartContainer.value) return;
      // The chart is drawn on a canvas: it takes its colours, type size and face from the theme's tokens when it is
      // drawn, and is drawn again when the theme changes. A token is resolved through the element's own colour so
      // the canvas receives a plain computed colour whatever the theme writes.
      const element = chartContainer.value;
      const tone = (name) => {
        element.style.color = `var(${name})`;
        const value = getComputedStyle(element).color;
        element.style.color = '';
        return value;
      };
      const type = getComputedStyle(element);
      const rule = tone('--bz-border');
      chart = createChart(element, {
        autoSize: true,
        // Prices on the axis read like the figures above it, in the screen's language.
        localization: { locale: i18n.state.locale, priceFormatter: (v) => new Intl.NumberFormat(i18n.state.locale, { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 1 ? 2 : 4 }).format(v) },
        layout: { background: { type: 'solid', color: 'transparent' }, textColor: tone('--bz-fg-mid'), fontFamily: type.fontFamily, fontSize: parseFloat(type.fontSize) || undefined },
        grid: {
          vertLines: { color: rule },
          horzLines: { color: rule },
        },
        rightPriceScale: { borderColor: rule },
        timeScale: { borderColor: rule, timeVisible: true },
      });

      const isMulti = assetResults.value.length > 1;
      const isBacktest = (lastRun.value?.mode ?? mode.value) === 'backtest';
      const dashed = LineStyle?.Dashed ?? 2;
      const dotted = LineStyle?.Dotted ?? 1;

      assetResults.value.forEach((r, idx) => {
        const color = tone(SERIES_TONES[idx % SERIES_TONES.length]);
        const base = isMulti ? (r.history[0]?.v || 1) : 1;
        const norm = (v) => isMulti ? (v / base) * 100 : v;

        const historicalData = r.history.map((p) => ({ time: p.t, value: norm(p.v) }));
        // No horizontal price line across the plot: dotted lines are kept for the model's range alone.
        const hist = chart.addLineSeries({ color, lineWidth: 2, title: r.symbol, priceLineVisible: false });
        hist.setData(historicalData);

        if (r.forecast?.length > 0) {
          const startT = historicalData[historicalData.length - 1]?.time || Math.floor(Date.now() / 1000);
          const ahead = (values) => values.map((v, i) => ({ time: startT + (i + 1) * DAY, value: norm(v) }));
          // The model's path is dashed: a projection never looks like a recorded price.
          const fcSeries = chart.addLineSeries({
            color,
            lineWidth: 2,
            lineStyle: dashed,
            priceLineVisible: false,
            title: i18n.t('chartScreen.seriesProjection', { symbol: r.symbol }),
          });
          fcSeries.setData(ahead(r.forecast));

          // Its 10% to 90% range, as two dotted bounds.
          if (!isMulti && r.upper80?.length && r.lower80?.length) {
            for (const bound of [r.upper80, r.lower80]) {
              chart.addLineSeries({ color, lineWidth: 1, lineStyle: dotted, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false }).setData(ahead(bound));
            }
          }

          if (isBacktest && r.actualOverlay?.length > 0) {
            const actSeries = chart.addLineSeries({
              color,
              lineWidth: 2,
              title: i18n.t('chartScreen.seriesActual', { symbol: r.symbol }),
              priceLineVisible: false,
            });
            actSeries.setData(ahead(r.actualOverlay));
          }
        }
      });

      chart.timeScale().fitContent();
      // The days the run is about are opened wide enough to read: the projected days and four times as many before them
      // (at least ninety). The earlier prices stay a scroll away.
      const ends = assetResults.value.map((r) => (r.history[r.history.length - 1]?.t || 0) + (r.forecast?.length || 0) * DAY).filter(Boolean);
      const firsts = assetResults.value.map((r) => r.history[0]?.t).filter(Boolean);
      const ahead = Math.max(...assetResults.value.map((r) => r.forecast?.length || 0), 0);
      if (ends.length && firsts.length) {
        const to = Math.max(...ends);
        const from = Math.max(Math.min(...firsts), to - (ahead + Math.max(90, ahead * 4)) * DAY);
        try { chart.timeScale().setVisibleRange({ from, to }); } catch {}
      }
    };

    watch(assetResults, () => { renderChart(); }, { deep: true });

    // Dark or light, or another theme: the canvas does not follow the stylesheet by itself, so it is drawn again.
    let themeWatch = null;
    onMounted(() => {
      if (typeof MutationObserver === 'undefined') return;
      themeWatch = new MutationObserver(() => { if (assetResults.value.length) renderChart(); });
      themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    });

    // ─── LLM Narrative ──────────────────────────────────────────────────
    const generateNarrative = async () => {
      if (assetResults.value.length === 0) return;
      isGeneratingNarrative.value = true;
      narrative.value = '';
      narrativeError.value = null;
      narrativeErrorDetail.value = null;
      say(i18n.t('chartScreen.stageDescribing'));
      try {
        const days = lastRun.value?.days ?? horizonDays.value;
        const summaries = assetResults.value.map((r) => {
          const lastPrice = r.history[r.history.length - 1]?.v;
          const forecastEnd = r.forecast?.[r.forecast.length - 1];
          const pctChange = lastPrice && forecastEnd
            ? ((forecastEnd - lastPrice) / lastPrice) * 100
            : 0;
          const bandEnd = (r.upper80?.[r.upper80.length - 1] ?? 0) - (r.lower80?.[r.lower80.length - 1] ?? 0);
          const bandPct = lastPrice ? (bandEnd / lastPrice) * 100 : 0;
          // In a backtest every series carries its own error, as the screen shows it, not the first one's only.
          const accuracy = lastRun.value?.mode === 'backtest' ? errorOf(r) : null;
          const errorPart = accuracy?.n ? `, error on past data=${accuracy.mape.toFixed(2)}% mean absolute over ${accuracy.n} days` : '';
          return `${r.symbol}: last=$${lastPrice?.toFixed(2)}, ${days}d projection=$${forecastEnd?.toFixed(2)} (${pctChange >= 0 ? '+' : ''}${pctChange.toFixed(1)}%), 10%-90% model range width=${bandPct.toFixed(1)}%${errorPart}`;
        }).join('\n');

        const backtestPart = lastRun.value?.mode === 'backtest'
          ? '\n\nBacktest over one window only: another period can give a very different error.'
          : '';

        // The screen is read in the owner's language; so is the description.
        let language = 'English';
        try { language = new Intl.DisplayNames(['en'], { type: 'language' }).of(i18n.state.locale) || language; } catch {}

        // The description informs the person who ran the projection. It addresses nobody as a trader and advises nothing.
        const llmPrompt = `You describe the output of a statistical time-series model to the person who ran it, for their own research. In 3 to 5 sentences, say what the projection shows, how wide the model's range is (a wide range means high uncertainty), and the error on past data when it is given. The range is the model's own uncalibrated 10% to 90% range, not a confidence interval. State plainly that this is a model's projection from past prices alone and that it can be wrong. Do not address the reader as a trader or an investor. Give no recommendation, no price target and no opinion on buying, selling or holding. Write in ${language}.\n\n${summaries}${backtestPart}`;

        // Load with a plain object that carries the full spec — without
        // context/filesizeBytes the loader sizes n_ctx too small and chat()
        // errors with "The context size is too small to generate a response".
        await window.electronAPI.loadModel({ ...NARRATIVE_LLM_SPEC }, taskCall(props.companyTask));
        await window.electronAPI.resetChat?.();
        const reply = await window.electronAPI.chat(llmPrompt, {
          temperature: 0.5,
          maxTokens: 400,
          ...taskCall(props.companyTask),
        });
        narrative.value = typeof reply === 'string' ? reply : (reply?.text || '');
      } catch (e) {
        console.warn('[ChartForecaster] Narrative generation failed:', e?.message);
        narrative.value = '';
        narrativeError.value = failureText(e, 'chartScreen.descriptionFailed');
        narrativeErrorDetail.value = failureDetail(e);
      } finally {
        isGeneratingNarrative.value = false;
      }
    };

    // ─── Main action ────────────────────────────────────────────────────
    const runForecast = async () => {
      if (!canRun.value) return;
      isForecasting.value = true;
      error.value = null;
      errorHint.value = null;
      errorDetail.value = null;
      assetResults.value = [];
      narrative.value = '';
      narrativeError.value = null;
      narrativeErrorDetail.value = null;
      const run = {
        mode: mode.value,
        assetType: assetType.value,
        lookback: lookbackDays.value,
        days: mode.value === 'backtest' ? backtestOffsetDays.value : horizonDays.value,
      };
      const source = SOURCES[run.assetType];

      try {
        const results = [];
        for (const symbol of selectedSymbols.value) {
          say(i18n.t('chartScreen.stageFetching', { symbol, source }));
          const fullHistory = await fetchHistory(symbol, run.lookback);
          const retrievedAt = Date.now();
          if (fullHistory.length < 30) throw fail('chartScreen.errNotEnough', { symbol }, 'chartScreen.hintWindow');

          let contextHistory = fullHistory;
          let actualOverlay = null;
          if (run.mode === 'backtest') {
            const cutoff = fullHistory.length - run.days;
            if (cutoff < 30) throw fail('chartScreen.errOffset', {}, 'chartScreen.hintWindow');
            contextHistory = fullHistory.slice(0, cutoff);
            actualOverlay = fullHistory.slice(cutoff).map((p) => p.v);
          }

          say(i18n.t('chartScreen.stageProjecting', { symbol }));
          const forecastHorizon = run.days;
          const body = await callForecast(contextHistory, forecastHorizon);
          if (!Array.isArray(body.forecast) || body.forecast.length !== forecastHorizon || body.forecast.some(value => !Number.isFinite(value))) {
            throw fail('chartScreen.errIncomplete', { symbol });
          }

          results.push({
            symbol,
            // Where the series came from and when: kept with it on screen and in the saved result.
            source,
            retrievedAt,
            lastDataAt: fullHistory[fullHistory.length - 1]?.t ?? null,
            history: contextHistory,
            forecast: body.forecast || [],
            lower80: body.lower80 || [],
            upper80: body.upper80 || [],
            lower95: body.lower95 || [],
            upper95: body.upper95 || [],
            actualOverlay,
          });
        }
        lastRun.value = run;
        assetResults.value = results;
        await generateNarrative();
        emit('result-created', { title: chartTitle.value, mode: run.mode, lookbackDays: run.lookback, horizonDays: run.days, results, narrative: narrative.value });
        say(i18n.t('chartScreen.statusDone'));
      } catch (e) {
        console.error('[ChartForecaster]', e);
        // Said in the screen's language; the service's or the engine's own words wait in the tooltip.
        error.value = failureText(e, 'chartScreen.errOther');
        errorDetail.value = failureDetail(e);
        errorHint.value = e?.hintKey ? i18n.t(e.hintKey) : null;
      } finally {
        isForecasting.value = false;
      }
    };

    onBeforeUnmount(() => { themeWatch?.disconnect(); destroyChart(); });

    return {
      assetType,
      selectedSymbols,
      lookbackDays,
      horizonDays,
      mode,
      backtestOffsetDays,
      modeHelp,
      isForecasting,
      error,
      errorDetail,
      errorHint,
      assetResults,
      narrative,
      narrativeError,
      narrativeErrorDetail,
      isGeneratingNarrative,
      chartContainer,
      activeAssetList,
      chartTitle,
      backtestAccuracy,
      toggleSymbol,
      setAssetType,
      runForecast,
      formatPrice,
      assetSummary,
      maxSymbols: MAX_SYMBOLS,
      isTickerOff,
      selectionCount,
      lastRun,
      rows,
      readingText,
      assumptions,
      runState,
      stateLabel,
      nowText,
      networkText,
      canRun,
      runTip,
    };
  },
};
</script>

<style scoped>
/* One page under hairlines: a head that says where the run stands, then what to project, the result and its description.
   Sections sit 32px apart, 48px on wide views; a title sits closer to its content than to the section above.
   Sizes, spacing and weights come from the roles in tokens.css; the three series tones come from the theme. */
.chart-forecaster-skill, .chart-forecaster-skill * { box-sizing: border-box; }
.chart-forecaster-skill { --chart-s0: var(--bz-info); --chart-s1: var(--bz-success); --chart-s2: var(--bz-warning); container-type: inline-size; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.chart-page { display: grid; gap: var(--bz-space-6); min-width: 0; }
.chart-forecaster-skill :where(p, h3, h4, dl, dt, dd, figure, figcaption) { margin: 0; padding: 0; }
.chart-forecaster-skill .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.chart-forecaster-skill .bz-btn { width: auto; flex: none; }
.chart-forecaster-skill :is(.bz-btn, .chart-ticker, .chart-state, .chart-figure, .chart-notice, .chart-input, .bz-metric, summary):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }
.chart-forecaster-skill .bz-btn.is-off { opacity: 0.5; cursor: default; }

/* Head: the state and the one action, the notice of what leaves the device, and why a run stopped. */
.chart-head { display: grid; gap: var(--bz-space-4); min-width: 0; }
.chart-status { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-5); align-items: flex-start; justify-content: space-between; min-width: 0; }
.chart-status__text { display: grid; gap: var(--bz-space-2); justify-items: start; min-width: 0; flex: 1 1 320px; }
.chart-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --chart-tone: var(--bz-fg-low); }
.chart-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); }
.chart-state.is-running { --chart-tone: var(--bz-accent); }
.chart-state.is-ready, .chart-state.is-backtest { --chart-tone: var(--bz-success); }
.chart-state.is-error { --chart-tone: var(--bz-danger); }
.chart-state__dot { flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--chart-tone); }
.chart-state.is-idle .chart-state__dot { background: none; border: 1px solid var(--chart-tone); }
.chart-now { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; min-width: 0; }
.chart-now .material-symbols-outlined { color: var(--bz-accent); }
.chart-network { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.chart-network .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }
.chart-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }
.chart-notice { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-3) var(--bz-space-4); border-left: 2px solid var(--bz-danger); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--bz-danger-soft); overflow-wrap: anywhere; }
.chart-notice > .material-symbols-outlined { color: var(--bz-danger); }
.chart-notice__body { display: grid; gap: var(--bz-space-1); flex: 1 1 280px; min-width: 0; }
.chart-notice__body p { color: var(--bz-fg); line-height: var(--bz-leading-body); }
.chart-notice__body p + p { color: var(--bz-fg-mid); font-size: var(--bz-type-label); }

/* Sections: set apart by space alone, the title close to what it heads, groups 24px apart inside. */
.chart-section { display: grid; gap: var(--bz-space-4); align-content: start; min-width: 0; }
.chart-section__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-3) var(--bz-space-5); align-items: center; justify-content: space-between; min-width: 0; }
.chart-section__body { display: grid; gap: var(--bz-space-5); min-width: 0; }
.chart-section h3 { display: flex; gap: var(--bz-space-3); align-items: baseline; font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); overflow-wrap: anywhere; min-width: 0; }
.chart-section h3 .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg-mid); }
.chart-group { display: grid; gap: var(--bz-space-3); min-width: 0; }
.chart-section h4 { font-family: var(--bz-font-body); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); color: var(--bz-fg-mid); }
.chart-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }

/* A choice among a few: the real radio keeps the keyboard, its label is what is seen. */
.chart-choices { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.chart-choices input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.chart-choices label { display: inline-flex; align-items: center; min-height: 40px; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.chart-choices label:hover { color: var(--bz-fg); border-color: var(--bz-fg-low); }
.chart-choices input:checked + label { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.chart-choices input:focus-visible + label { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Symbols: ten tiles on one even grid, every tile the same height, its symbol on the same line as its neighbours'. */
.chart-tickers { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--bz-space-2); }
.chart-ticker { display: grid; grid-template-rows: auto auto; align-content: start; gap: var(--bz-space-1); justify-items: start; min-width: 0; min-height: 60px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: none; color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.chart-ticker strong { font-weight: var(--bz-weight-strong); }
.chart-ticker span { max-width: 100%; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chart-ticker:hover { border-color: var(--bz-fg-low); }
.chart-ticker.is-selected { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); }
.chart-ticker.is-selected span { color: var(--bz-control-selected-fg); }
.chart-ticker.is-off { cursor: default; border-color: var(--bz-border); }
.chart-ticker.is-off strong { color: var(--bz-fg-mid); }
.chart-ticker.is-off:hover { border-color: var(--bz-border); }

/* Settings of the run: the fields on one row, one width; the window of past prices behind a disclosure. */
.chart-settings { display: grid; gap: var(--bz-space-3); justify-items: start; min-width: 0; }
.chart-fields { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-6); align-items: flex-start; }
.chart-field { display: grid; gap: var(--bz-space-2); min-width: 0; }
.chart-field__label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.chart-number { display: flex; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.chart-input { width: 104px; flex: none; min-height: 40px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; font-variant-numeric: tabular-nums; }
.chart-more { display: grid; gap: var(--bz-space-3); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.chart-more summary { justify-self: start; color: var(--bz-fg-mid); cursor: pointer; }
.chart-more summary:hover { color: var(--bz-fg); }
.chart-more[open] > .chart-field { padding-bottom: var(--bz-space-1); }

/* The result: a block per series, its figures side by side, no frame around them. */
.chart-assets { display: grid; }
.chart-asset { display: grid; gap: var(--bz-space-3); padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.chart-asset:first-child { padding-top: 0; border-top: 0; }
.chart-asset:last-child { padding-bottom: 0; }
.chart-asset__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-3); align-items: center; min-width: 0; }
.chart-asset__head strong { font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); font-weight: var(--bz-weight-strong); }
.chart-asset__head span:last-child { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow-wrap: anywhere; }
.chart-swatch { flex: none; width: var(--bz-space-4); height: 2px; background: var(--chart-s0); }
.chart-swatch.is-s1 { background: var(--chart-s1); }
.chart-swatch.is-s2 { background: var(--chart-s2); }
.chart-figures { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--bz-space-4) 0; }
.chart-figure { display: flex; flex-direction: column-reverse; justify-content: flex-end; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); }
.chart-figure:first-child { padding-left: 0; border-left: 0; }
.chart-figure dd b { font-size: var(--bz-type-20); line-height: var(--bz-leading-metric); color: var(--bz-fg); overflow-wrap: anywhere; }
.chart-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.chart-plot { display: grid; gap: var(--bz-space-3); min-width: 0; }
/* The canvas reads its type size and face from here when it is drawn. */
.chart-canvas { width: 100%; height: 420px; min-width: 0; font-family: var(--bz-font-body); font-size: var(--bz-type-meta); }
.chart-facts { display: grid; }
.chart-facts > div { display: grid; grid-template-columns: minmax(96px, 160px) minmax(0, 1fr); gap: var(--bz-space-1) var(--bz-space-4); padding: var(--bz-space-2) 0; border-bottom: 1px solid var(--bz-border); }
.chart-facts > div:first-child { padding-top: 0; }
.chart-facts > div:last-child { padding-bottom: 0; border-bottom: 0; }
.chart-facts dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); }
.chart-facts dd { max-width: var(--bz-measure); overflow-wrap: anywhere; }
.chart-narrative { max-width: var(--bz-measure); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); white-space: pre-wrap; overflow-wrap: anywhere; }

/* The only motion says a run is in progress, and stops with it. */
.chart-spin { animation: chart-spin 1s linear infinite; }
@keyframes chart-spin { to { transform: rotate(360deg); } }

@container (min-width: 960px) {
  .chart-page { gap: var(--bz-space-7); }
}
@container (max-width: 800px) {
  .chart-figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .chart-figure:nth-child(odd) { padding-left: 0; border-left: 0; }
}
@container (max-width: 560px) {
  .chart-tickers { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .chart-facts > div { grid-template-columns: minmax(0, 1fr); }
  .chart-canvas { height: 320px; }
}
@media (prefers-reduced-motion: reduce) {
  .chart-spin { animation: none; }
  .chart-choices label, .chart-ticker { transition: none; }
}
</style>
