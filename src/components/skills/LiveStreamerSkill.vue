<template>
  <!-- Every label comes from the catalog (`liveStream.*`): the phrase bridge for older screens stays out. -->
  <div class="stream" data-i18n-skip>
    <!-- Where the stream stands: the picture on air, the state, the figures, the controls. -->
    <section class="stream-head">
      <figure ref="monitorEl" class="stream-monitor" :aria-label="$t('liveStream.preview')">
        <div class="stream-screen">
          <img v-if="lastOutput?.type === 'image' && lastOutput.data" :src="getImageSrc(lastOutput.data)" alt="" />
          <div v-else class="stream-screen__idle">
            <span class="material-symbols-outlined" aria-hidden="true">{{ screenIcon }}</span>
            <span>{{ lastOutput ? typeLabel(lastOutput.type) : $t('liveStream.previewIdle') }}</span>
          </div>
        </div>
        <figcaption v-if="lastOutput">
          <span>{{ $t('liveStream.previewLatest') }}</span>
          <strong>{{ lastOutput.user }}</strong>
          <span>{{ platformName(lastOutput.platform) }}</span>
        </figcaption>
      </figure>

      <div class="stream-status">
        <div class="stream-status__text">
          <p class="stream-state" :class="`is-${streamState}`" role="status">
            <span class="stream-state__dot" aria-hidden="true"></span>
            <strong>{{ stateLabel }}</strong>
          </p>
          <p class="stream-now">
            <span v-if="currentGeneration" class="material-symbols-outlined stream-spin" aria-hidden="true">progress_activity</span>
            <span>{{ nowText }}</span>
          </p>
          <ul class="stream-links">
            <li :class="{ 'is-on': chatConnected }">
              <span class="material-symbols-outlined" aria-hidden="true">{{ chatConnected ? 'check_circle' : 'forum' }}</span>
              <span>{{ $t('liveStream.linkChat') }}</span>
              <strong>{{ chatConnected ? platformName(chatPlatform) : $t('liveStream.linkOff') }}</strong>
            </li>
            <li :class="{ 'is-on': obsConnected }">
              <span class="material-symbols-outlined" aria-hidden="true">{{ obsConnected ? 'check_circle' : 'cast' }}</span>
              <span>{{ $t('liveStream.linkObs') }}</span>
              <strong>{{ obsConnected ? $t('liveStream.linkOn') : $t('liveStream.linkOff') }}</strong>
            </li>
          </ul>
        </div>
        <div class="stream-actions">
          <button v-if="!isLive" type="button" class="bz-btn bz-btn--primary" :disabled="chatConnecting" :aria-busy="chatConnecting" @click="connectChat">
            <span class="material-symbols-outlined" :class="{ 'stream-spin': chatConnecting }" aria-hidden="true">{{ chatConnecting ? 'progress_activity' : 'sensors' }}</span>
            {{ chatConnecting ? $t('liveStream.connecting') : $t('liveStream.goLive') }}
          </button>
          <template v-else>
            <button type="button" class="bz-btn bz-btn--primary" @click="togglePause">
              <span class="material-symbols-outlined" aria-hidden="true">{{ isPaused ? 'play_arrow' : 'pause' }}</span>
              {{ isPaused ? $t('liveStream.resume') : $t('liveStream.pause') }}
            </button>
            <button v-tip="$t('liveStream.skipTip')" type="button" class="bz-btn bz-btn--ghost" :disabled="!currentGeneration" @click="skipCurrent">
              <span class="material-symbols-outlined" aria-hidden="true">skip_next</span>
              {{ $t('liveStream.skip') }}
            </button>
            <button type="button" class="bz-btn bz-btn--destructive" @click="disconnectChat">
              <span class="material-symbols-outlined" aria-hidden="true">stop</span>
              {{ $t('liveStream.endStream') }}
            </button>
          </template>
        </div>
      </div>

      <dl class="stream-figures">
        <div v-for="(figure, index) in figures" :key="figure.key" class="stream-figure" :style="{ '--i': index }">
          <dd><b class="bz-metric">{{ figure.value }}</b><span v-if="figure.unit">{{ figure.unit }}</span></dd>
          <dt>{{ $t(figure.key) }}</dt>
        </div>
      </dl>

      <div v-if="activePoll" class="stream-poll" role="group" :aria-label="pollTitle">
        <p class="stream-poll__title"><span class="material-symbols-outlined" aria-hidden="true">ballot</span>{{ pollTitle }}</p>
        <div v-for="option in pollOptions" :key="option.letter" class="stream-poll__option">
          <span class="stream-poll__name"><b>{{ option.letter }}</b>{{ option.text }}</span>
          <b class="bz-metric">{{ option.votes }}</b>
          <span class="stream-poll__track" aria-hidden="true"><span :style="{ width: option.percent + '%' }"></span></span>
        </div>
      </div>
    </section>

    <!-- What just happened, said once where the eye already is. -->
    <Transition name="stream-fade">
      <p v-if="statusMessage" v-tip="statusDetail" class="stream-notice" :class="`is-${statusType}`" role="status" :tabindex="statusDetail ? 0 : null">
        <span class="material-symbols-outlined" aria-hidden="true">{{ statusType === 'success' ? 'check_circle' : statusType === 'error' ? 'error' : 'info' }}</span>
        <span>{{ statusMessage }}</span>
      </p>
    </Transition>

    <!-- The picture follows the page once the monitor has scrolled away. -->
    <Transition name="stream-fade">
      <div v-if="pipShown" class="stream-pip">
        <div class="stream-pip__box">
          <div class="stream-screen">
            <img v-if="lastOutput?.type === 'image' && lastOutput.data" :src="getImageSrc(lastOutput.data)" alt="" />
            <div v-else class="stream-screen__idle">
              <span class="material-symbols-outlined" aria-hidden="true">{{ screenIcon }}</span>
            </div>
          </div>
          <p class="stream-pip__meta">
            <span class="stream-state" :class="`is-${streamState}`"><span class="stream-state__dot" aria-hidden="true"></span><strong>{{ stateLabel }}</strong></span>
            <span v-if="currentGeneration" class="stream-pip__now">{{ nowText }}</span>
            <span v-else-if="lastOutput" class="stream-pip__now">{{ lastOutput.user }}</span>
          </p>
          <p v-if="activePoll" class="stream-pip__meta">
            <span class="stream-pip__now">{{ pollTitle }}</span>
            <b class="bz-metric">{{ activePoll.votesA }} – {{ activePoll.votesB }}</b>
          </p>
        </div>
      </div>
    </Transition>

    <div class="stream-rail" role="tablist" :aria-label="$t('liveStream.sections')" @keydown="onTabKey">
      <button
        v-for="tab in tabs"
        :id="`stream-tab-${tab.id}`"
        :key="tab.id"
        type="button"
        role="tab"
        class="stream-rail__item"
        :class="{ active: activeTab === tab.id }"
        :aria-selected="activeTab === tab.id"
        :aria-controls="`stream-panel-${tab.id}`"
        :tabindex="activeTab === tab.id ? 0 : -1"
        @click="activeTab = tab.id"
      >
        <b v-if="tab.id === 'queue'" class="bz-metric">{{ queue.length }}</b>
        {{ $t(tab.labelKey) }}
      </button>
    </div>

    <!-- Connections -->
    <div v-if="activeTab === 'setup'" id="stream-panel-setup" class="stream-panel stream-panel--split" role="tabpanel" aria-labelledby="stream-tab-setup">
      <section class="stream-section">
        <h3>{{ $t('liveStream.chatPlatform') }}</h3>
        <div class="stream-section__body">
          <div class="stream-choices" role="radiogroup" :aria-label="$t('liveStream.chatPlatform')">
            <template v-for="p in availablePlatforms" :key="p.id">
              <input :id="`stream_platform_${p.id}`" v-model="chatPlatform" type="radio" name="stream_platform" :value="p.id" :disabled="chatConnected" />
              <label :for="`stream_platform_${p.id}`">
                <span class="material-symbols-outlined" aria-hidden="true">{{ p.icon }}</span>
                <span>{{ p.label }}</span>
              </label>
            </template>
          </div>
          <div v-for="field in platformFields" :key="field.model" class="stream-field">
            <label :for="`stream_${field.model}`">{{ $t(field.labelKey) }}</label>
            <input :id="`stream_${field.model}`" v-model="fieldModels[field.model].value" :type="field.secret ? 'password' : 'text'" class="stream-input" :placeholder="field.placeholderKey ? $t(field.placeholderKey) : field.placeholder" autocomplete="off" spellcheck="false" />
            <small v-if="field.model === 'twitchToken'">{{ tokenHelp[0] }}<a href="https://twitchapps.com/tmi/" target="_blank" rel="noopener">twitchapps.com/tmi</a>{{ tokenHelp[1] }}</small>
            <small v-else-if="field.helpKey">{{ $t(field.helpKey) }}</small>
          </div>
        </div>
      </section>

      <section class="stream-section">
        <h3>{{ $t('liveStream.obsTitle') }}</h3>
        <div class="stream-section__body">
          <div class="stream-field">
            <label for="stream_obs_url">{{ $t('liveStream.obsUrl') }}</label>
            <input id="stream_obs_url" v-model="obsUrl" type="text" class="stream-input" placeholder="ws://127.0.0.1:4455" autocomplete="off" spellcheck="false" />
          </div>
          <div class="stream-field">
            <label for="stream_obs_password">{{ $t('liveStream.obsPassword') }}</label>
            <input id="stream_obs_password" v-model="obsPassword" type="password" class="stream-input" :placeholder="$t('liveStream.optional')" autocomplete="off" />
          </div>
          <div class="stream-row">
            <button type="button" class="bz-btn" :disabled="obsConnecting" :aria-busy="obsConnecting" @click="connectOBS">
              <span class="material-symbols-outlined" :class="{ 'stream-spin': obsConnecting }" aria-hidden="true">{{ obsConnecting ? 'progress_activity' : 'cast_connected' }}</span>
              {{ obsConnected ? $t('liveStream.reconnectObs') : $t('liveStream.connectObs') }}
            </button>
          </div>
          <template v-if="obsConnected">
            <h4>{{ $t('liveStream.sourceMapping') }}</h4>
            <div v-for="mapping in sourceMappings" :key="mapping.type" class="stream-line stream-line--field">
              <label :for="`stream_source_${mapping.type}`"><span class="material-symbols-outlined" aria-hidden="true">{{ mapping.icon }}</span>{{ typeLabel(mapping.type) }}</label>
              <input :id="`stream_source_${mapping.type}`" v-model="mapping.sourceName" type="text" class="stream-input" :placeholder="$t('liveStream.sourcePlaceholder')" autocomplete="off" spellcheck="false" />
            </div>
          </template>
        </div>
      </section>
    </div>

    <!-- Queue -->
    <div v-if="activeTab === 'queue'" id="stream-panel-queue" class="stream-panel" role="tabpanel" aria-labelledby="stream-tab-queue">
      <div v-if="!queue.length && !currentGeneration" class="stream-empty">
        <span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span>
        <strong>{{ $t('liveStream.queueEmpty') }}</strong>
        <p>{{ $t('liveStream.queueHelp', commandExamples) }}</p>
      </div>
      <ol v-else class="stream-list">
        <li v-if="currentGeneration" class="stream-line stream-line--request is-current">
          <span class="material-symbols-outlined stream-spin" aria-hidden="true">progress_activity</span>
          <span class="stream-line__who"><strong>{{ currentGeneration.user }}</strong><small>{{ $t('liveStream.queueNow') }} · {{ typeLabel(currentGeneration.type) }}</small></span>
          <span class="stream-line__text">{{ currentGeneration.prompt }}</span>
        </li>
        <li v-for="(item, index) in queue" :key="item.id" class="stream-line stream-line--request">
          <b class="bz-metric">{{ index + 1 }}</b>
          <span class="stream-line__who"><strong>{{ item.user }}</strong><small>{{ platformName(item.platform) }} · {{ typeLabel(item.type) }}</small></span>
          <span class="stream-line__text">{{ item.prompt }}</span>
          <button v-tip="$t('liveStream.queueRemove')" type="button" class="stream-tool" :aria-label="$t('liveStream.queueRemove')" @click="removeFromQueue(index)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
        </li>
      </ol>
      <div v-if="queue.length" class="stream-row">
        <button type="button" class="bz-btn bz-btn--destructive" @click="clearQueue">
          <span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span>
          {{ $t('liveStream.queueClear') }}
        </button>
      </div>
    </div>

    <!-- Moderation -->
    <div v-if="activeTab === 'moderation'" id="stream-panel-moderation" class="stream-panel stream-panel--split" role="tabpanel" aria-labelledby="stream-tab-moderation">
      <section class="stream-section">
        <h3>{{ $t('liveStream.filterTitle') }}</h3>
        <div class="stream-section__body">
          <button type="button" class="stream-switch" role="switch" :aria-checked="nsfwFilter" @click="nsfwFilter = !nsfwFilter">
            <span class="stream-switch__track" aria-hidden="true"><span></span></span>
            <span>{{ $t('liveStream.filterSwitch') }}</span>
          </button>
          <p class="stream-help">{{ $t('liveStream.filterHelp') }}</p>
          <div class="stream-field">
            <label for="stream_blocklist">{{ $t('liveStream.blocklist') }}</label>
            <textarea id="stream_blocklist" v-model="blocklist" class="stream-input stream-input--area" rows="4" :placeholder="$t('liveStream.blocklistPlaceholder')"></textarea>
          </div>
        </div>
      </section>
      <section class="stream-section">
        <h3>{{ $t('liveStream.viewers') }}</h3>
        <div class="stream-section__body">
          <div class="stream-field">
            <label for="stream_cooldown">{{ $t('liveStream.cooldown') }}</label>
            <span class="stream-number"><input id="stream_cooldown" v-model.number="cooldownSeconds" type="number" class="stream-input" min="0" max="600" /><span>{{ $t('liveStream.seconds') }}</span></span>
          </div>
          <h4>{{ $t('liveStream.banned') }}</h4>
          <p v-if="!bannedUsers.length" class="stream-help">{{ $t('liveStream.bannedNone') }}</p>
          <ul v-else class="stream-chips">
            <li v-for="(user, i) in bannedUsers" :key="user">
              <span>{{ user }}</span>
              <button v-tip="$t('liveStream.unban', { user })" type="button" :aria-label="$t('liveStream.unban', { user })" @click="bannedUsers.splice(i, 1)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
            </li>
          </ul>
          <div class="stream-field">
            <label for="stream_ban">{{ $t('liveStream.banField') }}</label>
            <span class="stream-number">
              <input id="stream_ban" v-model="banInput" type="text" class="stream-input" :placeholder="$t('liveStream.banPlaceholder')" autocomplete="off" spellcheck="false" @keyup.enter="banUser" />
              <button type="button" class="bz-btn bz-btn--destructive" :disabled="!banInput.trim()" @click="banUser">{{ $t('liveStream.ban') }}</button>
            </span>
          </div>
        </div>
      </section>
    </div>

    <!-- Settings -->
    <div v-if="activeTab === 'settings'" id="stream-panel-settings" class="stream-panel stream-panel--split" role="tabpanel" aria-labelledby="stream-tab-settings">
      <section class="stream-section">
        <h3>{{ $t('liveStream.contentTypes') }}</h3>
        <div class="stream-section__body">
          <div class="stream-choices" role="group" :aria-label="$t('liveStream.contentTypes')">
            <template v-for="ct in contentTypes" :key="ct.id">
              <input :id="`stream_type_${ct.id}`" type="checkbox" :checked="enabledTypes.includes(ct.id)" @change="toggleContentType(ct.id)" />
              <label :for="`stream_type_${ct.id}`">
                <span class="material-symbols-outlined" aria-hidden="true">{{ enabledTypes.includes(ct.id) ? 'check' : ct.icon }}</span>
                <span>{{ typeLabel(ct.id) }}</span>
              </label>
            </template>
          </div>
        </div>
      </section>
      <section class="stream-section">
        <h3>{{ $t('liveStream.payments') }}</h3>
        <div class="stream-section__body">
          <div class="stream-field">
            <label for="stream_max_queue">{{ $t('liveStream.maxQueue') }}</label>
            <span class="stream-number"><input id="stream_max_queue" v-model.number="maxQueueSize" type="number" class="stream-input" min="1" max="100" /><span>{{ $t('liveStream.requests') }}</span></span>
          </div>
          <div class="stream-field">
            <label for="stream_poll">{{ $t('liveStream.pollDuration') }}</label>
            <span class="stream-number"><input id="stream_poll" v-model.number="pollDuration" type="number" class="stream-input" min="10" max="300" /><span>{{ $t('liveStream.seconds') }}</span></span>
          </div>
          <p class="stream-help">{{ $t('liveStream.paidHelp') }}</p>
        </div>
      </section>
    </div>

    <!-- Activity -->
    <div v-if="activeTab === 'stats'" id="stream-panel-stats" class="stream-panel stream-panel--split" role="tabpanel" aria-labelledby="stream-tab-stats">
      <section class="stream-section">
        <h3>{{ $t('liveStream.activity') }}</h3>
        <div class="stream-section__body">
          <p v-if="!activityLog.length" class="stream-help">{{ $t('liveStream.activityNone') }}</p>
          <ol v-else class="stream-list stream-list--log">
            <li v-for="entry in activityLog.slice(-20).reverse()" :key="entry.id" class="stream-line stream-line--log">
              <time>{{ formatTime(entry.timestamp) }}</time>
              <span class="stream-line__who"><strong>{{ entry.user === 'system' ? $t('liveStream.logSystem') : entry.user }}</strong><small>{{ platformName(entry.platform) }}</small></span>
              <span v-tip="entry.detail || null" class="stream-line__text" :tabindex="entry.detail ? 0 : null">{{ logText(entry) }}</span>
            </li>
          </ol>
        </div>
      </section>
      <section class="stream-section">
        <h3>{{ $t('liveStream.breakdown') }}</h3>
        <div class="stream-section__body">
          <ul class="stream-list">
            <li v-for="ct in contentTypes" :key="ct.id" class="stream-line stream-line--count">
              <span class="material-symbols-outlined" aria-hidden="true">{{ ct.icon }}</span>
              <span>{{ typeLabel(ct.id) }}</span>
              <b class="bz-metric">{{ stats.byType[ct.id] || 0 }}</b>
            </li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

<script>
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue';
import { i18n } from '../../i18n/index.js';
import { vTip } from '../../services/company/guide/tooltip.js';
import { screenError, responseFailure, failureText, failureDetail } from './serviceError.js';

const API_BASE = window.electronAPI?.env?.API_BASE || `http://127.0.0.1:${window.BONZAI_SERVER_PORT || 65000}`;
const TYPE_KEYS = { image: 'liveStream.typeImage', audio: 'liveStream.typeAudio', music: 'liveStream.typeMusic', video: 'liveStream.typeVideo' };

export default {
  name: 'LiveStreamerSkill',
  directives: { tip: vTip },
  props: {
    skill: { type: Object, default: null },
    modelAvailable: { type: [Function, Boolean], default: true },
  },
  emits: ['status-update', 'result-created', 'model-requirements-change'],
  setup(props, { emit }) {
    // ═══ TABS ═══
    const tabs = [
      { id: 'setup', labelKey: 'liveStream.tabSetup' },
      { id: 'queue', labelKey: 'liveStream.tabQueue' },
      { id: 'moderation', labelKey: 'liveStream.tabModeration' },
      { id: 'settings', labelKey: 'liveStream.tabSettings' },
      { id: 'stats', labelKey: 'liveStream.tabStats' },
    ];
    const activeTab = ref('setup');
    // A tab list is one stop for the Tab key; the arrows move inside it.
    function onTabKey(event) {
      const index = tabs.findIndex(tab => tab.id === activeTab.value);
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next == null) return;
      event.preventDefault();
      activeTab.value = tabs[(next + tabs.length) % tabs.length].id;
      requestAnimationFrame(() => document.getElementById(`stream-tab-${activeTab.value}`)?.focus());
    }

    // ═══ CONNECTION STATE ═══
    const chatPlatform = ref('twitch');
    const chatConnected = ref(false);
    const chatConnecting = ref(false);
    const obsConnected = ref(false);
    const obsConnecting = ref(false);
    const isLive = ref(false);

    const twitchChannel = ref('');
    const twitchToken = ref('');
    const youtubeStreamId = ref('');
    const discordToken = ref('');
    const discordChannelId = ref('');
    const kickChannel = ref('');
    const obsUrl = ref('ws://127.0.0.1:4455');
    const obsPassword = ref('');

    const availablePlatforms = computed(() => platforms.filter(platform => !platform.unavailable));
    const platforms = [
      { id: 'twitch', label: 'Twitch', icon: 'live_tv' },
      { id: 'youtube', label: 'YouTube', icon: 'smart_display', unavailable: true },
      { id: 'tiktok', label: 'TikTok', icon: 'music_video' },
      { id: 'kick', label: 'Kick', icon: 'sports_esports', unavailable: true },
      { id: 'discord', label: 'Discord', icon: 'forum', unavailable: true },
    ];
    const tiktokUsername = ref('');
    // What each platform asks for, as rows of one form.
    const fieldModels = { twitchChannel, twitchToken, youtubeStreamId, discordToken, discordChannelId, tiktokUsername, kickChannel };
    const PLATFORM_FIELDS = {
      twitch: [
        { model: 'twitchChannel', labelKey: 'liveStream.channelName', placeholderKey: 'liveStream.channelPlaceholder' },
        { model: 'twitchToken', labelKey: 'liveStream.oauthToken', placeholder: 'oauth:…', secret: true },
      ],
      youtube: [{ model: 'youtubeStreamId', labelKey: 'liveStream.streamId' }],
      discord: [
        { model: 'discordToken', labelKey: 'liveStream.botToken', secret: true },
        { model: 'discordChannelId', labelKey: 'liveStream.channelId' },
      ],
      tiktok: [{ model: 'tiktokUsername', labelKey: 'liveStream.tiktokUsername', placeholderKey: 'liveStream.usernamePlaceholder', helpKey: 'liveStream.tiktokHelp' }],
      kick: [{ model: 'kickChannel', labelKey: 'liveStream.channelSlug', placeholderKey: 'liveStream.channelPlaceholder' }],
    };
    const platformFields = computed(() => PLATFORM_FIELDS[chatPlatform.value] || []);
    // The sentence around the link, in the order its language puts it.
    const tokenHelp = computed(() => i18n.t('liveStream.tokenHelp').split('{link}'));
    function platformName(id) {
      if (id === 'obs') return i18n.t('liveStream.linkObs');
      if (id === 'system') return i18n.t('liveStream.logSystem');
      return platforms.find(platform => platform.id === id)?.label || id;
    }
    function typeLabel(type) { return TYPE_KEYS[type] ? i18n.t(TYPE_KEYS[type]) : type; }

    // ═══ OBS SOURCE MAPPING ═══
    const sourceMappings = reactive([
      { type: 'image', icon: 'image', sourceName: '' },
      { type: 'audio', icon: 'record_voice_over', sourceName: '' },
      { type: 'music', icon: 'music_note', sourceName: '' },
      { type: 'video', icon: 'movie', sourceName: '' },
    ]);

    // ═══ QUEUE ═══
    const queue = ref([]);
    const currentGeneration = ref(null);
    const lastOutput = ref(null);
    const isPaused = ref(false);
    const commandExamples = { draw: '!bonzai draw …', say: '!bonzai say …', song: '!bonzai song …', clip: '!bonzai clip …' };

    // ═══ POLL ═══
    const activePoll = ref(null);
    const pollDuration = ref(30);
    const pollPercentA = computed(() => {
      if (!activePoll.value) return 0;
      const total = activePoll.value.votesA + activePoll.value.votesB;
      return total === 0 ? 50 : Math.round((activePoll.value.votesA / total) * 100);
    });
    const pollPercentB = computed(() => activePoll.value ? 100 - pollPercentA.value : 0);
    const pollTitle = computed(() => activePoll.value ? i18n.t('liveStream.pollLeft', { seconds: activePoll.value.remaining }) : '');
    const pollOptions = computed(() => activePoll.value ? [
      { letter: 'A', text: activePoll.value.optionA, votes: activePoll.value.votesA, percent: pollPercentA.value },
      { letter: 'B', text: activePoll.value.optionB, votes: activePoll.value.votesB, percent: pollPercentB.value },
    ] : []);

    // ═══ MODERATION ═══
    const cooldownSeconds = ref(30);
    const nsfwFilter = ref(true);
    const blocklist = ref('');
    const bannedUsers = ref([]);
    const banInput = ref('');

    // ═══ IMAGE SRC HELPER ═══
    function getImageSrc(image) {
      if (!image) return '';
      if (image.startsWith('data:')) return image;
      if (image.startsWith('http')) return image;
      if (image.startsWith('/assets/') || image.startsWith('/src/assets/') || image.startsWith('./assets/')) return image;
      if (image.startsWith('/')) {
        const port = window.BONZAI_SERVER_PORT || 65000;
        return `http://localhost:${port}/media/stream?path=${encodeURIComponent(image)}`;
      }
      return `data:image/png;base64,${image}`;
    }

    // ═══ COMPANIONS ═══
    const companions = ref([]);
    const selectedCompanionId = ref(null);
    const selectedCompanion = computed(() => companions.value.find(c => c.id === selectedCompanionId.value) || null);

    async function loadCompanions() {
      try {
        const stored = await window.electronAPI?.store?.get('roleplayCompanions', null);
        if (stored && stored.length > 0) {
          companions.value = stored;
        }
      } catch { /* */ }
    }

    // ═══ MONETIZATION ═══
    const monetizationEnabled = ref(false);
    const generationPrices = reactive({
      image: 0.50,
      audio: 0.50,
      music: 1.50,
      video: 2.50,
      '3d': 1.50,
    });
    // Fan wallets: platform:username → { walletId, address }
    const fanWallets = reactive(new Map());

    async function loadFanWallets() {
      try {
        const saved = await window.electronAPI?.store?.get('live-streamer-fan-wallets', null);
        if (saved) {
          for (const [k, v] of Object.entries(saved)) fanWallets.set(k, v);
        }
      } catch { /* */ }
    }

    async function saveFanWallets() {
      try {
        await window.electronAPI?.store?.set('live-streamer-fan-wallets', Object.fromEntries(fanWallets));
      } catch { /* */ }
    }

    /**
     * Look up a fan's wallet address by their chat username.
     * Fans register their wallet + username on bonzai.sh/link.
     * The mapping is stored locally (synced when fan types !bonzai commands).
     */
    function getFanWallet(user, platform) {
      const key = `${platform}:${user.toLowerCase()}`;
      return fanWallets.get(key) || null;
    }

    // Paid stream requests require a configured, atomic settlement flow.
    // Never charge two transfers or silently process paid requests for free.
    async function chargeFan(user, platform) {
      if (!monetizationEnabled.value) return true;
      logActivity(user, platform, 'liveStream.noticePaid');
      showStatus(i18n.t('liveStream.noticePaid'), 'error');
      return false;
    }

    // ═══ SETTINGS ═══
    const companionEnabled = computed(() => !!selectedCompanionId.value);
    const maxQueueSize = ref(20);
    const contentTypes = [
      { id: 'image', icon: 'image' },
      { id: 'audio', icon: 'record_voice_over' },
      { id: 'music', icon: 'music_note' },
      { id: 'video', icon: 'movie' },
    ];
    const enabledTypes = ref(['image', 'audio', 'music', 'video']);
    watch(enabledTypes, types => emit('model-requirements-change', {
      workflowId: 'live-streaming-v1.0.0',
      keys: types.map(type => ({ image: 'image_turbo', audio: 'audio_turbo', music: 'music_fast', video: 'video_fast' })[type]).filter(Boolean),
    }), { immediate: true, deep: true });
    const streamerWallet = ref('');

    async function saveStreamerWallet() {
      await window.electronAPI?.store?.set('live-streamer-wallet', streamerWallet.value || null);
    }

    // ═══ STATS ═══
    const stats = reactive({ totalGenerations: 0, uniqueViewers: 0, mints: 0, revenue: '0', byType: {} });
    const activityLog = ref([]);
    const figures = computed(() => [
      { key: 'liveStream.figureQueue', value: queue.value.length },
      { key: 'liveStream.figureGenerations', value: stats.totalGenerations },
      { key: 'liveStream.figureViewers', value: stats.uniqueViewers },
    ]);

    // ═══ DISPLAY ═══
    const streamState = computed(() => !isLive.value ? 'offline' : isPaused.value ? 'paused' : 'live');
    const stateLabel = computed(() => i18n.t({ offline: 'liveStream.stateOffline', paused: 'liveStream.statePaused', live: 'liveStream.stateLive' }[streamState.value]));
    const nowText = computed(() => {
      if (currentGeneration.value) return i18n.t('liveStream.nowGenerating', { type: typeLabel(currentGeneration.value.type), user: currentGeneration.value.user });
      return i18n.t({ offline: 'liveStream.nowOffline', paused: 'liveStream.nowPaused', live: 'liveStream.nowWaiting' }[streamState.value]);
    });
    const screenIcon = computed(() => ({ audio: 'headphones', music: 'music_note', video: 'movie', image: 'image' })[lastOutput.value?.type] || 'live_tv');
    // The small picture is for when the monitor is out of sight; beside it, it would only repeat it.
    const monitorEl = ref(null);
    const monitorVisible = ref(true);
    let monitorObserver = null;
    const pipShown = computed(() => !monitorVisible.value && (isLive.value || !!lastOutput.value || !!currentGeneration.value));

    // ═══ STATUS ═══
    const statusMessage = ref('');
    const statusType = ref('info');
    // What a service said behind a failure (English, perhaps a path): only in the notice's tooltip.
    const statusDetail = ref(null);
    let statusTimeout = null;
    function showStatus(message, type = 'info', detail = null) {
      statusMessage.value = message;
      statusType.value = type;
      statusDetail.value = detail;
      if (statusTimeout) clearTimeout(statusTimeout);
      // A notice with words behind it stays until the next one, so its tooltip can be reached; the others fade.
      statusTimeout = detail ? null : setTimeout(() => { statusMessage.value = ''; statusDetail.value = null; }, 4000);
    }

    // ═══ CHAT CONNECTION ═══
    let chatClient = null;

    async function connectChat() {
      chatConnecting.value = true;
      const platform = platformName(chatPlatform.value);
      emit('status-update', i18n.t('liveStream.noticeConnecting', { platform }));
      try {
        if (chatPlatform.value === 'twitch') {
          if (!twitchChannel.value || !twitchToken.value) { activeTab.value = 'setup'; showStatus(i18n.t('liveStream.noticeTwitchFields'), 'error'); return; }
          const tmi = await import('tmi.js');
          chatClient = new tmi.default.Client({
            channels: [twitchChannel.value],
            identity: { username: twitchChannel.value, password: twitchToken.value },
          });
          chatClient.on('message', (channel, tags, message, self) => {
            if (self) return;
            handleChatMessage(tags.username || tags['display-name'], message, 'twitch', tags.mod === true || tags.badges?.broadcaster === '1');
          });
          await chatClient.connect();

        } else {
          // TikTok: the only other platform offered, and the only one a saved setting can restore.
          const username = tiktokUsername.value.replace('@', '').trim();
          if (!username) { activeTab.value = 'setup'; showStatus(i18n.t('liveStream.noticeTiktokField'), 'error'); return; }
          const { WebcastPushConnection } = await import('tiktok-live-connector');
          chatClient = new WebcastPushConnection(username);
          chatClient.on('chat', (data) => {
            handleChatMessage(data.uniqueId || data.nickname, data.comment, 'tiktok', String(data.uniqueId || '').toLowerCase() === username.toLowerCase());
          });
          chatClient.on('gift', (data) => {
            logActivity(data.uniqueId || data.nickname, 'tiktok', 'liveStream.logGift', { gift: data.giftName, count: data.repeatCount });
          });
          chatClient.on('disconnected', () => {
            chatConnected.value = false;
            isLive.value = false;
            showStatus(i18n.t('liveStream.noticeDisconnected', { platform: 'TikTok' }), 'info');
          });
          await chatClient.connect();
        }
        chatConnected.value = true;
        isLive.value = true;
        isPaused.value = false;
        processQueue();
        showStatus(i18n.t('liveStream.noticeConnected', { platform }), 'success');
        logActivity('system', chatPlatform.value, 'liveStream.logConnected', { platform });
        saveConfig();
      } catch (err) {
        showStatus(failureText(err, 'liveStream.noticeConnectFailed', { platform }), 'error', failureDetail(err));
      } finally {
        chatConnecting.value = false;
        emit('status-update', '');
      }
    }

    function disconnectChat() {
      isPaused.value = true;
      if (currentGeneration.value) currentGeneration.value.discarded = true;
      queue.value = [];
      if (pollTimer) clearInterval(pollTimer);
      activePoll.value = null;
      if (chatClient?.disconnect) chatClient.disconnect();
      chatClient = null;
      chatConnected.value = false;
      isLive.value = false;
      showStatus(i18n.t('liveStream.noticeEnded'), 'info');
    }

    // ═══ OBS CONNECTION ═══
    let obsWs = null;
    async function connectOBS() {
      obsConnecting.value = true;
      try {
        const OBSWebSocket = (await import('obs-websocket-js')).default;
        obsWs = new OBSWebSocket();
        await obsWs.connect(obsUrl.value, obsPassword.value || undefined);
        obsConnected.value = true;
        showStatus(i18n.t('liveStream.noticeConnected', { platform: 'OBS Studio' }), 'success');
        logActivity('system', 'obs', 'liveStream.logConnected', { platform: 'OBS Studio' });
        saveConfig();
      } catch (err) {
        showStatus(failureText(err, 'liveStream.noticeObsError'), 'error', failureDetail(err));
      } finally {
        obsConnecting.value = false;
      }
    }

    // ═══ CHAT MESSAGE HANDLER ═══
    const userCooldowns = new Map();
    const viewerSet = new Set();

    async function handleChatMessage(user, message, platform, moderator = false) {
      if (!user || typeof message !== 'string' || bannedUsers.value.includes(user.toLowerCase())) return;
      const msg = message.trim();
      if (msg.startsWith('!bl ')) { if (moderator) handleStreamerCommand(msg.slice(4).trim()); return; }
      if (msg.startsWith('!vote ') && activePoll.value) {
        const vote = msg.slice(6).trim().toUpperCase();
        if (vote === 'A' || vote === '1') activePoll.value.votesA++;
        else if (vote === 'B' || vote === '2') activePoll.value.votesB++;
        return;
      }
      if (msg.startsWith('!poll ')) {
        if (!moderator) return;
        const parts = msg.slice(6).split(/\s+vs\s+/i);
        if (parts.length === 2) startPoll(parts[0].trim(), parts[1].trim(), user, platform);
        return;
      }
      if (msg === '!level' || msg === '!mint') { logActivity(user, platform, 'liveStream.logCommandUnavailable'); return; }

      // Balance check — fans manage wallets at bonzai.sh/link
      if (msg === '!balance' || msg === '!link' || msg === '!wallet') {
        const wallet = getFanWallet(user, platform);
        if (wallet?.address) {
          logActivity(user, platform, 'liveStream.logWallet', { address: wallet.address.slice(0, 10) });
        } else {
          logActivity(user, platform, 'liveStream.logNoWallet');
        }
        return;
      }

      if (!msg.startsWith('!bonzai ')) return;
      if (bannedUsers.value.includes(user.toLowerCase())) return;
      const now = Date.now();
      const lastUse = userCooldowns.get(user.toLowerCase()) || 0;
      if (now - lastUse < cooldownSeconds.value * 1000) return;
      userCooldowns.set(user.toLowerCase(), now);

      const cmd = msg.slice(8).trim();
      let type = null, prompt = cmd;
      if (cmd.startsWith('draw ')) { type = 'image'; prompt = cmd.slice(5); }
      else if (cmd.startsWith('say ')) { type = 'audio'; prompt = cmd.slice(4); }
      else if (cmd.startsWith('song ')) { type = 'music'; prompt = cmd.slice(5); }
      else if (cmd.startsWith('clip ')) { type = 'video'; prompt = cmd.slice(5); }
      if (!type || !prompt.trim()) return; // Unknown or empty request

      if (!enabledTypes.value.includes(type)) return;
      const blocked = blocklist.value.split('\n').filter(w => w.trim());
      if (nsfwFilter.value) blocked.push('porn', 'nude', 'naked', 'sexual', 'explicit', 'nudité', 'pornographique');
      if (blocked.some(w => prompt.toLowerCase().includes(w.trim().toLowerCase()))) return;
      if (queue.value.length >= maxQueueSize.value) return;

      // Charge fan if monetization is enabled
      const paid = await chargeFan(user, platform, type);
      if (!paid) return;

      queue.value.push({ id: Date.now() + Math.random(), user, platform, type, prompt, timestamp: Date.now() });
      logActivity(user, platform, 'liveStream.logQueued', { type, prompt: prompt.slice(0, 50) });
      if (!viewerSet.has(user.toLowerCase())) { viewerSet.add(user.toLowerCase()); stats.uniqueViewers = viewerSet.size; }
      processQueue();
    }

    function handleStreamerCommand(cmd) {
      if (cmd === 'pause') { isPaused.value = true; showStatus(i18n.t('liveStream.noticePaused'), 'info'); }
      else if (cmd === 'resume') { isPaused.value = false; showStatus(i18n.t('liveStream.noticeResumed'), 'success'); processQueue(); }
      else if (cmd === 'skip') skipCurrent();
      else if (cmd.startsWith('ban ')) bannedUsers.value.push(cmd.slice(4).replace('@', '').toLowerCase());
      else if (cmd.startsWith('cooldown ')) cooldownSeconds.value = parseInt(cmd.slice(9)) || 30;
    }

    // ═══ QUEUE PROCESSING ═══
    let isProcessing = false;
    async function processQueue() {
      if (isProcessing || isPaused.value || !isLive.value || queue.value.length === 0) return;
      isProcessing = true;
      const item = queue.value.shift();
      currentGeneration.value = item;
      try {
        emit('status-update', `${i18n.t('liveStream.nowGenerating', { type: typeLabel(item.type), user: item.user })}…`);
        let result = null;
        if (item.type === 'image') result = await generateImage(item.prompt);
        else if (item.type === 'audio') result = await generateAudio(item.prompt);
        else if (item.type === 'music') result = await generateMusic(item.prompt);
        else if (item.type === 'video') result = await generateVideo(item.prompt);

        if (!result) throw screenError('liveStream.errorNoMedia');
        if (item.discarded || !isLive.value) return;
        if (result) {
          lastOutput.value = { id: item.id, type: item.type, data: result, user: item.user, platform: item.platform, prompt: item.prompt };
          emit('result-created', lastOutput.value);
          if (obsConnected.value) await pushToOBS(item.type, result);
          stats.totalGenerations++;
          stats.byType[item.type] = (stats.byType[item.type] || 0) + 1;
          logActivity(item.user, item.platform, 'liveStream.logGenerated', { type: item.type });
        }
      } catch (err) {
        // The log says the screen's sentence (a missing file reads as Download Required); the service's words wait in its tooltip.
        logActivity(item.user, item.platform, 'liveStream.logFailed', {}, { text: failureText(err, 'liveStream.logFailed'), detail: failureDetail(err) });
      } finally {
        currentGeneration.value = null;
        isProcessing = false;
        emit('status-update', '');
        if (queue.value.length > 0 && !isPaused.value) setTimeout(processQueue, 500);
      }
    }

    // ═══ GENERATION FUNCTIONS ═══
    // A missing model is listed under Download Required, never fetched from a live show: the service refuses instead.
    async function requestMedia(endpoint, body, type) {
      const res = await fetch(`${API_BASE}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, auto_download: false }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 202) throw screenError('liveStream.errorModels');
      if (!res.ok || data.error || data.success === false) throw responseFailure('liveStream.logFailed', res, data);
      if (data[`${type}_path`]) return data[`${type}_path`];
      if (data[`${type}_base64`]) {
        const mime = { image: 'image/png', audio: 'audio/wav', video: 'video/mp4' }[type];
        return `data:${mime};base64,${data[`${type}_base64`].replace(/^data:[^,]+,/, '')}`;
      }
      throw screenError('liveStream.errorNoMedia');
    }
    async function generateImage(prompt) {
      return requestMedia('/image/turbo', { prompt, width: 1024, height: 1024 }, 'image');
    }
    async function generateAudio(text) {
      return requestMedia('/audio/turbo', { prompt: text, voice: 'af_heart' }, 'audio');
    }
    async function generateMusic(prompt) {
      let style = 'pop', bpm = 120;
      const m = prompt.match(/^\[([^\]]+)\]\s*/);
      if (m) { const parts = m[1].split(/\s+/); style = parts[0] || style; bpm = parseInt(parts[1]) || bpm; prompt = prompt.slice(m[0].length); }
      return requestMedia('/audio/music', { prompt, tags: style, bpm, duration: 30 }, 'audio');
    }
    async function generateVideo(prompt) {
      return requestMedia('/video', { mode: 't2v', prompt, width: 768, height: 480, frames: 97, frame_rate: 24, steps: 8, guidance_scale: 1 }, 'video');
    }

    // ═══ OBS BRIDGE ═══
    async function pushToOBS(type, data) {
      if (!obsWs) return;
      const mapping = sourceMappings.find(m => m.type === type);
      if (!mapping?.sourceName) return;
      try {
        if (data.startsWith('data:')) {
          const mime = data.slice(5, data.indexOf(';'));
          const ext = { 'image/png': 'png', 'audio/wav': 'wav', 'video/mp4': 'mp4' }[mime];
          const saved = ext && await window.electronAPI?.db?.blobs?.write(data.split(',')[1], ext, { source: 'stream', mimeType: mime });
          if (!saved?.path) throw screenError('liveStream.errorObsPrepare');
          data = saved.path;
        }
        if (type === 'image') await obsWs.call('SetInputSettings', { inputName: mapping.sourceName, inputSettings: { file: data } });
        else if (['audio', 'music', 'video'].includes(type)) await obsWs.call('SetInputSettings', { inputName: mapping.sourceName, inputSettings: { local_file: data, is_local_file: true } });
      } catch (err) { showStatus(failureText(err, 'liveStream.noticeObsDelivery'), 'error', failureDetail(err)); logActivity('system', 'obs', 'liveStream.logObsFailed', {}, { detail: failureDetail(err) }); }
    }

    // ═══ POLL ═══
    let pollTimer = null;
    function startPoll(optionA, optionB, user, platform) {
      if (activePoll.value) return;
      activePoll.value = { optionA, optionB, votesA: 0, votesB: 0, remaining: pollDuration.value, startedBy: user };
      logActivity(user, platform, 'liveStream.logPollStarted', { a: optionA, b: optionB });
      pollTimer = setInterval(() => {
        if (!activePoll.value) { clearInterval(pollTimer); return; }
        activePoll.value.remaining--;
        if (activePoll.value.remaining <= 0) {
          clearInterval(pollTimer);
          const winner = activePoll.value.votesA >= activePoll.value.votesB ? activePoll.value.optionA : activePoll.value.optionB;
          logActivity('system', platform, 'liveStream.logPollWon', { option: winner });
          queue.value.push({ id: Date.now(), user: i18n.t('liveStream.logPoll', { user }), platform, type: 'image', prompt: winner, timestamp: Date.now() });
          activePoll.value = null;
          processQueue();
        }
      }, 1000);
    }

    // ═══ HELPERS ═══
    function skipCurrent() { if (!currentGeneration.value) return; currentGeneration.value.discarded = true; showStatus(i18n.t('liveStream.noticeSkip'), 'info'); }
    function togglePause() { isPaused.value = !isPaused.value; if (!isPaused.value) processQueue(); }
    function clearQueue() { queue.value = []; showStatus(i18n.t('liveStream.noticeCleared'), 'info'); }
    function removeFromQueue(index) { queue.value.splice(index, 1); }
    function toggleContentType(id) { const idx = enabledTypes.value.indexOf(id); if (idx >= 0) enabledTypes.value.splice(idx, 1); else enabledTypes.value.push(id); }
    function banUser() { const u = banInput.value.trim().replace('@', '').toLowerCase(); if (u && !bannedUsers.value.includes(u)) { bannedUsers.value.push(u); banInput.value = ''; } }
    // A line of the log keeps its catalog key, so it reads in the language of the screen, not of the moment it was written.
    // An entry is said from its catalog key, or by the sentence a failure was given; `detail` is a service's own words, for the tooltip.
    function logActivity(user, platform, key, params = {}, { text = null, detail = null } = {}) { activityLog.value.push({ id: Date.now() + Math.random(), user, platform, key, params, text, detail, timestamp: Date.now() }); }
    function logText(entry) { return entry.text || i18n.t(entry.key, entry.params?.type ? { ...entry.params, type: typeLabel(entry.params.type) } : entry.params); }
    function formatTime(ts) { return new Date(ts).toLocaleTimeString(i18n.state.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }

    // ═══ PERSISTENCE ═══
    async function saveConfig() {
      try { await window.electronAPI?.store?.set('live-streamer', { chatPlatform: chatPlatform.value, twitchChannel: twitchChannel.value, tiktokUsername: tiktokUsername.value, obsUrl: obsUrl.value, cooldownSeconds: cooldownSeconds.value, nsfwFilter: nsfwFilter.value, blocklist: blocklist.value, bannedUsers: bannedUsers.value, selectedCompanionId: selectedCompanionId.value, pollDuration: pollDuration.value, maxQueueSize: maxQueueSize.value, enabledTypes: enabledTypes.value, monetizationEnabled: monetizationEnabled.value, generationPrices: { ...generationPrices }, sourceMappings: sourceMappings.map(m => ({ type: m.type, sourceName: m.sourceName })) }); } catch { /* */ }
    }
    async function loadConfig() {
      try {
        const c = await window.electronAPI?.store?.get('live-streamer', null);
        if (!c) return;
        if (platforms.some(platform => platform.id === c.chatPlatform && !platform.unavailable)) chatPlatform.value = c.chatPlatform;
        if (c.twitchChannel) twitchChannel.value = c.twitchChannel;
        if (c.tiktokUsername) tiktokUsername.value = c.tiktokUsername;
        if (c.obsUrl) obsUrl.value = c.obsUrl;
        if (c.cooldownSeconds != null) cooldownSeconds.value = c.cooldownSeconds;
        if (c.nsfwFilter != null) nsfwFilter.value = c.nsfwFilter;
        if (c.blocklist) blocklist.value = c.blocklist;
        if (c.bannedUsers) bannedUsers.value = c.bannedUsers;
        if (c.selectedCompanionId) selectedCompanionId.value = c.selectedCompanionId;
        if (c.pollDuration) pollDuration.value = c.pollDuration;
        if (c.maxQueueSize) maxQueueSize.value = c.maxQueueSize;
        if (Array.isArray(c.enabledTypes)) enabledTypes.value = c.enabledTypes.filter(id => contentTypes.some(type => type.id === id));
        if (c.monetizationEnabled === true) { monetizationEnabled.value = true; showStatus(i18n.t('liveStream.noticePaid'), 'error'); }
        if (c.generationPrices) Object.assign(generationPrices, c.generationPrices);
        if (c.sourceMappings) for (const s of c.sourceMappings) { const m = sourceMappings.find(x => x.type === s.type); if (m) m.sourceName = s.sourceName; }
      } catch { /* */ }
    }

    onMounted(async () => {
      if (monitorEl.value && typeof IntersectionObserver === 'function') {
        monitorObserver = new IntersectionObserver(([entry]) => { monitorVisible.value = entry.isIntersecting; }, { threshold: 0.2 });
        monitorObserver.observe(monitorEl.value);
      }
      loadCompanions();
      loadConfig();
      loadFanWallets();
      const savedWallet = await window.electronAPI?.store?.get('live-streamer-wallet', null);
      if (savedWallet) streamerWallet.value = savedWallet;
    });
    onUnmounted(() => {
      monitorObserver?.disconnect();
      isPaused.value = true;
      isLive.value = false;
      if (currentGeneration.value) currentGeneration.value.discarded = true;
      if (chatClient?.disconnect) chatClient.disconnect();
      if (obsWs?.disconnect) obsWs.disconnect();
      if (pollTimer) clearInterval(pollTimer);
      if (statusTimeout) clearTimeout(statusTimeout);
    });

    return {
      tabs, activeTab, onTabKey,
      chatPlatform, chatConnected, chatConnecting, obsConnected, obsConnecting, isLive,
      platforms, availablePlatforms, platformFields, fieldModels, tokenHelp, platformName, typeLabel,
      twitchChannel, twitchToken, tiktokUsername, youtubeStreamId, discordToken, discordChannelId, kickChannel,
      obsUrl, obsPassword, sourceMappings, connectChat, disconnectChat, connectOBS,
      queue, currentGeneration, lastOutput, isPaused, skipCurrent, togglePause, clearQueue, removeFromQueue, commandExamples,
      activePoll, pollDuration, pollPercentA, pollPercentB, pollTitle, pollOptions,
      cooldownSeconds, nsfwFilter, blocklist, bannedUsers, banInput, banUser,
      companions, selectedCompanionId, selectedCompanion, companionEnabled, getImageSrc,
      monetizationEnabled, generationPrices, streamerWallet, saveStreamerWallet,
      maxQueueSize, contentTypes, enabledTypes, toggleContentType,
      stats, figures, activityLog, logText, formatTime,
      streamState, stateLabel, nowText, screenIcon, monitorEl, pipShown,
      statusMessage, statusType, statusDetail,
    };
  },
};
</script>

<style scoped>
/* The playground reads as one page: a head that says where the stream stands, a strip of sections,
   and rows under hairlines. Sizes, spacing and weights come from the roles in tokens.css. */
.stream, .stream * { box-sizing: border-box; }
.stream { container-type: inline-size; display: grid; gap: 0; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.stream :where(p, h3, h4, dl, dd, ul, ol, figure) { margin: 0; padding: 0; }
.stream :where(ul, ol) { list-style: none; }
.stream .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.stream .bz-btn { width: auto; flex: none; }
.stream :is(.bz-btn, .stream-tool, .stream-switch, .stream-notice, .stream-line__text, a):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Head */
.stream-head { display: grid; grid-template-columns: minmax(220px, 320px) minmax(0, 1fr); grid-template-rows: auto 1fr; grid-template-areas: "monitor status" "monitor figures" "poll poll"; gap: var(--bz-space-5) var(--bz-space-6); align-items: start; }
.stream-monitor { grid-area: monitor; }
.stream-status { grid-area: status; }
.stream-monitor { display: grid; gap: var(--bz-space-2); min-width: 0; }
.stream-screen { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.stream-screen img { display: block; width: 100%; height: 100%; object-fit: cover; animation: stream-in var(--bz-dur-slow) var(--bz-ease-out) both; }
.stream-screen__idle { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--bz-space-2); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); text-align: center; }
.stream-screen__idle .material-symbols-outlined { font-size: var(--bz-type-28); }
.stream-monitor figcaption { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-2); align-items: baseline; font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.stream-monitor figcaption strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }

.stream-status { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-5); align-items: flex-start; justify-content: space-between; min-width: 0; }
.stream-status__text { display: grid; gap: var(--bz-space-2); min-width: 0; flex: 1 1 260px; }
.stream-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --stream-tone: var(--bz-fg-low); }
.stream-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); }
.stream-state.is-live { --stream-tone: var(--bz-danger); }
.stream-state.is-paused { --stream-tone: var(--bz-warning); }
.stream-state__dot { position: relative; flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--stream-tone); }
/* On air: a ring leaves the dot. It says the stream is running, and stops with it. */
.stream-state.is-live .stream-state__dot::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1px solid var(--stream-tone); animation: stream-on-air 1.6s var(--bz-ease-out) infinite; }
.stream-state.is-offline .stream-state__dot { background: none; border: 1px solid var(--stream-tone); }
.stream-now { display: flex; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; min-width: 0; }
.stream-now .material-symbols-outlined { color: var(--bz-accent); }
.stream-links { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-5); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.stream-links li { display: inline-flex; gap: var(--bz-space-2); align-items: center; min-width: 0; }
.stream-links .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }
.stream-links strong { font-weight: var(--bz-weight-regular); color: var(--bz-fg-mid); }
.stream-links .is-on strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); }
.stream-links .is-on .material-symbols-outlined { color: var(--bz-success); }
.stream-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }

/* Figures side by side, no frame around them. */
.stream-figures { grid-area: figures; align-self: end; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-4) 0; }
.stream-figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); animation: stream-in var(--bz-dur-slow) var(--bz-ease-out) both; animation-delay: calc(var(--i, 0) * 70ms); }
.stream-figure:first-child { padding-left: 0; border-left: 0; }
.stream-figure dd { display: flex; gap: var(--bz-space-2); align-items: baseline; flex-wrap: wrap; }
.stream-figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.stream-figure dd span { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.stream-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* Poll */
.stream-poll { grid-area: poll; display: grid; gap: var(--bz-space-2); padding-top: var(--bz-space-2); }
/* The poll's rule spans the page like every other; its lines keep a readable measure. */
.stream-poll > * { max-width: var(--bz-measure); }
.stream-poll__title { display: flex; gap: var(--bz-space-2); align-items: center; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); font-weight: var(--bz-weight-strong); }
.stream-poll__title .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-accent); }
.stream-poll__option { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-1) var(--bz-space-3); align-items: baseline; }
.stream-poll__name { display: flex; gap: var(--bz-space-2); min-width: 0; overflow-wrap: anywhere; }
.stream-poll__name b { color: var(--bz-fg-mid); font-weight: var(--bz-weight-strong); }
.stream-poll__option > .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); }
.stream-poll__track { grid-column: 1 / -1; height: var(--bz-space-1); border-radius: var(--bz-r-sm); background: var(--bz-border); overflow: hidden; }
.stream-poll__track span { display: block; height: 100%; background: var(--bz-accent); transition: width var(--bz-dur-base) var(--bz-ease-out); }

/* Notice */
.stream-notice { margin-top: var(--bz-space-5); display: flex; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--stream-tone, var(--bz-info)); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--stream-tint, var(--bz-info-soft)); overflow-wrap: anywhere; }
.stream-notice .material-symbols-outlined { color: var(--stream-tone, var(--bz-info)); }
.stream-notice.is-success { --stream-tone: var(--bz-success); --stream-tint: var(--bz-success-soft); }
.stream-notice.is-error { --stream-tone: var(--bz-danger); --stream-tint: var(--bz-danger-soft); }

/* The small picture: stays at the top of the page while the head is out of sight, takes no room. */
.stream-pip { position: sticky; top: var(--bz-space-4); z-index: var(--bz-z-raised); height: 0; display: flex; justify-content: flex-end; pointer-events: none; }
.stream-pip__box { pointer-events: auto; width: 240px; height: max-content; display: grid; gap: var(--bz-space-2); padding: var(--bz-space-2); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); background: var(--bz-card); box-shadow: var(--bz-elev-2); }
.stream-pip__meta { display: flex; gap: var(--bz-space-2); align-items: baseline; justify-content: space-between; min-width: 0; font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.stream-pip__meta .stream-state { align-items: center; }
.stream-pip__meta .stream-state strong { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.stream-pip__now { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stream-pip__meta .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); white-space: nowrap; }

/* Sections as one strip; the count leads to the queue. */
/* The tabs open a new section: more room above them than between their title and their panel. */
.stream-rail { margin-top: var(--bz-space-6); display: flex; gap: var(--bz-space-1) var(--bz-space-5); flex-wrap: wrap; border-bottom: 1px solid var(--bz-border); }
.stream-rail__item { position: relative; display: inline-flex; gap: var(--bz-space-2); align-items: baseline; padding: var(--bz-space-2) 0 var(--bz-space-3); background: none; border: 0; color: var(--bz-fg-mid); font: inherit; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); cursor: pointer; transition: color var(--bz-dur-fast) var(--bz-ease); }
.stream-rail__item b { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-accent); }
.stream-rail__item::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; background: var(--bz-accent); transform: scaleX(0); transform-origin: left center; transition: transform var(--bz-dur-base) var(--bz-ease-out); }
.stream-rail__item:hover, .stream-rail__item.active { color: var(--bz-fg); }
.stream-rail__item.active { font-weight: var(--bz-weight-strong); }
.stream-rail__item.active::after { transform: scaleX(1); }
.stream-rail__item:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }

/* Panels */
.stream-panel { margin-top: var(--bz-space-5); display: grid; gap: var(--bz-space-5); min-width: 0; align-content: start; animation: stream-in var(--bz-dur-base) var(--bz-ease-out) both; }
.stream-panel--split { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-6) var(--bz-space-7); }
/* A section: its title 12px over what it names, the fields and lists inside 16px apart. */
.stream-section { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; }
.stream-section__body { display: grid; gap: var(--bz-space-4); align-content: start; min-width: 0; }
.stream-section h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.stream-section h4 { margin-top: var(--bz-space-2); font-family: var(--bz-font-body); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); color: var(--bz-fg-mid); }
.stream-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.stream-row { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }

/* Fields */
.stream-field { display: grid; gap: var(--bz-space-2); min-width: 0; max-width: var(--bz-measure); }
.stream-field > label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.stream-field > small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.stream-field a { color: var(--bz-fg); text-decoration: underline; text-underline-offset: 3px; }
.stream-input { width: 100%; min-width: 0; min-height: 40px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; }
.stream-input::placeholder { color: var(--bz-fg-low); }
.stream-input--area { resize: vertical; min-height: 96px; }
.stream-number { display: flex; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.stream-number input[type="number"] { width: 104px; flex: none; font-variant-numeric: tabular-nums; }

/* A choice among a few: the real radio or checkbox keeps the keyboard, its label is what is seen. */
.stream-choices { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.stream-choices input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.stream-choices label { display: inline-flex; gap: var(--bz-space-2); align-items: center; min-height: 36px; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.stream-choices label .material-symbols-outlined { font-size: var(--bz-type-18); }
.stream-choices label:hover { color: var(--bz-fg); border-color: var(--bz-fg-low); }
.stream-choices input:checked + label { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.stream-choices input:disabled + label { cursor: default; }
.stream-choices input:disabled:not(:checked) + label:hover { color: var(--bz-fg-mid); border-color: var(--bz-border-strong); }
.stream-choices input:focus-visible + label { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Switch */
.stream-switch { display: inline-flex; gap: var(--bz-space-3); align-items: center; justify-self: start; padding: 0; background: none; border: 0; color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; border-radius: var(--bz-r-sm); }
.stream-switch__track { flex: none; width: 36px; height: 20px; padding: 2px; border-radius: var(--bz-r-pill); background: var(--bz-border-strong); transition: background var(--bz-dur-fast) var(--bz-ease); }
.stream-switch__track span { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--bz-fg); transition: transform var(--bz-dur-fast) var(--bz-ease-out); }
.stream-switch[aria-checked="true"] .stream-switch__track { background: var(--bz-accent); }
.stream-switch[aria-checked="true"] .stream-switch__track span { transform: translateX(16px); background: var(--bz-on-accent); }

/* Rows under hairlines */
.stream-list { display: grid; }
.stream-line { display: grid; gap: var(--bz-space-1) var(--bz-space-4); align-items: center; min-width: 0; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); }
.stream-line--request { grid-template-columns: var(--bz-space-6) minmax(120px, 200px) minmax(0, 1fr) auto; }
.stream-line--request > .bz-metric { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg-mid); }
.stream-line--request.is-current > .material-symbols-outlined { color: var(--bz-accent); }
.stream-line--log { grid-template-columns: auto minmax(100px, 160px) minmax(0, 1fr); align-items: baseline; }
.stream-line--log time { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); font-variant-numeric: tabular-nums; }
.stream-line--count { grid-template-columns: auto minmax(0, 1fr) auto; }
.stream-line--count .material-symbols-outlined { color: var(--bz-fg-low); }
.stream-line--count .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); }
.stream-line--field { grid-template-columns: minmax(120px, 160px) minmax(0, 1fr); border-bottom: 0; padding: 0; max-width: var(--bz-measure); }
.stream-line--field label { display: inline-flex; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.stream-line--field label .material-symbols-outlined { font-size: var(--bz-type-18); }
.stream-line__who { display: grid; min-width: 0; }
.stream-line__who strong { font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.stream-line__who small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.stream-line__text { min-width: 0; color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.stream-tool { display: inline-grid; place-items: center; width: 36px; height: 36px; background: none; border: 0; border-radius: var(--bz-r); color: var(--bz-fg-mid); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.stream-tool:hover { background: var(--bz-raised); color: var(--bz-fg); }

/* Banned viewers */
.stream-chips { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.stream-chips li { display: inline-flex; align-items: center; gap: var(--bz-space-1); padding-left: var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.stream-chips button { display: inline-grid; place-items: center; width: 32px; height: 32px; background: none; border: 0; border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); cursor: pointer; }
.stream-chips button:hover { color: var(--bz-fg); background: var(--bz-raised); }
.stream-chips button:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: -2px; }
.stream-chips .material-symbols-outlined { font-size: var(--bz-type-16); }

/* Nothing to show yet: what is missing, and how it arrives. */
.stream-empty { display: grid; gap: var(--bz-space-2); justify-items: start; padding: var(--bz-space-7) 0; }
.stream-empty .material-symbols-outlined { font-size: var(--bz-type-24); color: var(--bz-fg-low); }
.stream-empty strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); }
.stream-empty p { max-width: var(--bz-measure); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

.stream-spin { animation: stream-turn 1s linear infinite; }
.stream-fade-enter-active, .stream-fade-leave-active { transition: opacity var(--bz-dur-base) var(--bz-ease); }
.stream-fade-enter-from, .stream-fade-leave-to { opacity: 0; }
@keyframes stream-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes stream-turn { to { transform: rotate(360deg); } }
@keyframes stream-on-air { from { transform: scale(1); opacity: 0.9; } to { transform: scale(2.6); opacity: 0; } }

@container (min-width: 1100px) {
  .stream-rail { margin-top: var(--bz-space-7); }
}
@container (max-width: 900px) {
  .stream-panel--split { grid-template-columns: minmax(0, 1fr); gap: var(--bz-space-6); }
  .stream-head { grid-template-columns: minmax(180px, 240px) minmax(0, 1fr); gap: var(--bz-space-4) var(--bz-space-5); }
}
@container (max-width: 620px) {
  .stream-head { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: "monitor" "status" "figures" "poll"; }
  .stream-monitor { max-width: 360px; }
  .stream-figure { padding: 0 var(--bz-space-3); }
  .stream-actions .bz-btn { flex: 1 1 auto; }
  .stream-line--request { grid-template-columns: var(--bz-space-6) minmax(0, 1fr) auto; }
  .stream-line--request .stream-line__text { grid-column: 2 / -1; grid-row: 2; }
  .stream-line--log { grid-template-columns: auto minmax(0, 1fr); }
  .stream-line--log .stream-line__text { grid-column: 1 / -1; }
  .stream-line--field { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .stream-panel, .stream-figure, .stream-screen img, .stream-spin, .stream-state.is-live .stream-state__dot::after { animation: none; }
  .stream-rail__item::after, .stream-poll__track span, .stream-switch__track span, .stream-fade-enter-active, .stream-fade-leave-active { transition: none; }
}
</style>
