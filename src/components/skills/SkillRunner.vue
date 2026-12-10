<template>
  <div class="skill-runner" :class="{ 'skill-runner--production': skill.execution?.managesGeneration }">
    <!-- Model Requirements Section -->
    <div v-if="missingModels.length || (skill.execution?.managesGeneration && modelRequirements.length)" class="model-requirements skill-panel">
      <h3 v-if="missingModels.length" class="skill-panel__title fira-sans-condensed-black-italic">
        <span class="material-symbols-outlined" aria-hidden="true">deployed_code</span>
        {{ $t('agentScreen.requiredModels') }}
      </h3>

      <!-- One card for everything the workflow still needs, and one Download that fetches it all. -->
      <DownloadRequirement
        v-if="missingModels.length || modelUpdates.updateCount > 0"
        :items="downloadRows"
        :active="!!downloadingModel"
        :progress="downloadProgress"
        :need-bytes="downloadTotal.needBytes"
        :need-known="downloadTotal.needKnown"
        :free-bytes="downloadTotal.freeBytes"
        :current="currentPart"
        :cancellable="skill.execution?.managesGeneration"
        @cancel="cancelDownload"
        @download="downloadAll"
        :update-count="modelUpdates.updateCount"
        :update-bytes="modelUpdates.updateBytes"
        @update="updateAll"
      />

      <p v-if="skill.execution?.managesGeneration && !missingModels.length" class="production-download-ready"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>{{ $t('agentScreen.downloadsReady') }}</p>
    </div>

    <!-- LLM Auto-Fill Section -->
    <div v-if="hasInputs && !isChatBased && !skill.execution?.managesGeneration" class="autofill-section skill-panel">
      <div class="skill-panel__head">
        <div>
          <h3 class="skill-panel__title fira-sans-condensed-black-italic">
            <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
            AI Auto-Fill
          </h3>
          <p class="skill-help">
            Describe what you want and let AI fill in the details
          </p>
        </div>
          <button
            type="button"
            class="bz-btn fira-sans-condensed-black-italic"
            :disabled="!autoFillPrompt || isAutoFilling || !canAutoFill"
            v-tip="autoFillTip"
            @click="autoFillInputs"
            :class="{ 'bz-btn--running': isAutoFilling }"
          >
            <span v-if="isAutoFilling" class="material-symbols-outlined rotating" aria-hidden="true">
              progress_activity
            </span>
            <span v-else class="material-symbols-outlined" aria-hidden="true">magic_button</span>
            {{ $t(isAutoFilling ? 'agentScreen.autofilling' : 'agentScreen.autofill') }}
          </button>
      </div>
          <textarea
            v-model="autoFillPrompt"
            :aria-label="$t('agentScreen.autofillLabel')"
            class="skill-input skill-textarea"
            placeholder="Describe what you want to create (e.g., 'A cozy coffee shop scene with warm lighting and jazz music')..."
            rows="2"
            :disabled="isAutoFilling"
          ></textarea>
    </div>

    <!-- Skill Inputs Form -->
    <div v-if="hasInputs && !isChatBased" class="skill-inputs skill-panel">
      <h3 class="skill-panel__title fira-sans-condensed-black-italic">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        {{ $t(skill.execution?.managesGeneration ? 'agentScreen.productionSettings' : 'agentScreen.skillSettings') }}
      </h3>

      <div class="skill-form-grid">
        <div
          v-for="(field, key) in skill.inputs"
          :key="key"
          v-show="!(localInputs.soundtrack && ['duration', 'instrumental'].includes(key))"
          class="skill-field"
          :class="{ 'skill-field--full': isWideField(field) }"
        >
          <div class="skill-field__inner">
            <label class="skill-label fira-sans-condensed-black-italic">
              {{ field.label || key }}
            </label>

            <!-- String Input -->
            <div v-if="field.type === 'string'" class="skill-control">
              <input
                v-if="!isLongText(field)"
                class="skill-input"
                type="text"
                v-model="localInputs[key]"
                :aria-label="field.label || key"
                :placeholder="field.description || $t('agentScreen.enterField', { field: field.label || key })"
              />
              <textarea
                v-else
                class="skill-input skill-textarea"
                v-model="localInputs[key]"
                :aria-label="field.label || key"
                :placeholder="field.description || $t('agentScreen.enterField', { field: field.label || key })"
                rows="3"
              ></textarea>
            </div>

            <!-- Number Input -->
            <div v-else-if="field.type === 'number'" class="skill-control">
              <input
                class="skill-input"
                type="number"
                v-model.number="localInputs[key]"
                :aria-label="field.label || key"
                :min="field.min"
                :max="field.max"
                :placeholder="field.description"
              />
            </div>

            <!-- Select Input -->
            <div v-else-if="field.type === 'select'" class="skill-control">
                <select class="skill-input" v-model="localInputs[key]" :aria-label="field.label || key">
                  <option v-for="opt in field.options" :key="opt" :value="opt">
                    {{ formatOption(opt) }}
                  </option>
                </select>
            </div>

            <!-- Boolean Input -->
            <div v-else-if="field.type === 'boolean'" class="skill-control">
              <label class="skill-checkbox">
                <input type="checkbox" v-model="localInputs[key]" />
                {{ field.description || $t('agentScreen.enable') }}
              </label>
            </div>

            <!-- Image Input -->
            <div v-else-if="field.type === 'image'" class="skill-control">
              <label class="bz-file-picker">
                <input type="file" accept="image/*" @change="handleImageUpload($event, key)" />
                <span class="material-symbols-outlined" aria-hidden="true">upload</span>
                <span>{{ $t('agentScreen.chooseImage') }}</span>
                <span v-if="localInputs[key]" class="bz-file-picker__name">{{ $t('agentScreen.imageLoaded') }}</span>
              </label>
              <div v-if="localInputs[key]" class="image-preview">
                <img :src="getImagePreview(localInputs[key])" :alt="$t('agentScreen.imagePreview')" />
              </div>
            </div>

            <div v-if="field.type === 'audio' || field.type === 'images'" class="production-file-input">
              <label class="production-file-picker bz-btn bz-btn--ghost"><span class="material-symbols-outlined" aria-hidden="true">upload</span>{{ $t(field.type === 'audio' ? 'agentScreen.chooseSong' : 'agentScreen.addPanels') }}<input type="file" :accept="field.type === 'audio' ? 'audio/*' : 'image/*'" :multiple="field.type === 'images'" @change="handleMediaUpload($event, key, field.type)" /></label>
              <div v-if="field.type === 'images'" class="production-panels">
                <div v-for="(panel, index) in localInputs[key]" :key="index"><img :src="getImagePreview(panel)" :alt="$t('agentScreen.panelAlt', { n: index + 1 })" /><span>{{ index + 1 }}</span><button type="button" :disabled="index === 0" :aria-label="$t('agentScreen.movePanel')" v-tip="{ name: $t('agentScreen.movePanel'), text: index === 0 ? $t('agentScreen.movePanelFirst') : '' }" @click="movePanel(key, index)"><span aria-hidden="true">←</span></button><button type="button" :aria-label="$t('agentScreen.removePanel')" v-tip="{ name: $t('agentScreen.removePanel') }" @click="localInputs[key].splice(index, 1)"><span aria-hidden="true">×</span></button></div>
              </div>
              <div v-else-if="localInputs[key]" class="production-attached">{{ $t('agentScreen.songAttached') }} <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" v-tip="$t('agentScreen.removeSongTip')" @click="localInputs[key] = ''">{{ $t('agentScreen.remove') }}</button></div>
            </div>
            <a v-if="key === 'h3Accepted'" href="https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">{{ $t('agentScreen.h3License') }}</a>
            <p v-if="field.description && field.type !== 'boolean'" class="skill-help">
              {{ field.description }}
            </p>
          </div>
        </div>
      </div>

      <p v-if="inputError" role="alert" class="production-input-error">{{ inputError }}</p>
      <!-- Run Button -->
      <div class="skill-run-actions">
        <button
          type="button"
          class="bz-btn bz-btn--agent-cta bz-btn--lg fira-sans-condensed-black-italic"
          :disabled="!canRun || isExecuting"
          v-tip="$t(isExecuting ? 'agentScreen.busy' : canRun ? 'agentScreen.runTip' : 'agentScreen.runWhy')"
          @click="executeSkill"
          :class="{ 'bz-btn--running': isExecuting }"
        >
          <span v-if="isExecuting" class="material-symbols-outlined rotating" aria-hidden="true">
            progress_activity
          </span>
          <span v-else class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
          {{ isExecuting ? executionStatus : actionLabel }}

        </button>
      </div>
    </div>

    <!-- Chat-Based Skill Setup (Roleplay) -->
    <div v-if="isChatBased" class="chat-setup">
      <slot name="chat-interface" :skill="skill" :inputs="localInputs">
        <!-- Default chat setup UI - override with slot -->
        <div class="bz-notice bz-notice--info">
          <span class="bz-notice__icon"><span class="material-symbols-outlined" aria-hidden="true">chat</span></span>
          <div class="bz-notice__body"><p class="bz-notice__text">This skill uses a chat interface. Please configure the chat settings to begin.</p></div>
        </div>
      </slot>
    </div>

    <!-- Execution Results -->
    <div v-if="executionResult && !isChatBased" class="execution-results">
      <slot name="results" :result="executionResult">
        <!-- Default results display -->
        <div class="bz-notice bz-notice--stacked" :class="executionResult.success === false ? 'bz-notice--danger' : 'bz-notice--info'">
          <h4 class="skill-panel__title fira-sans-condensed-black-italic">
            <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
            {{ $t(executionResult.success === false ? 'agentScreen.resultAttention' : executionResult.queued ? 'agentScreen.resultQueued' : 'agentScreen.resultDone') }}
          </h4>
          <pre class="skill-result-code">{{ JSON.stringify(executionResult, null, 2) }}</pre>
        </div>
      </slot>
    </div>
  </div>
</template>

<script>
import { ref, computed, watch, reactive, onMounted, onUnmounted } from 'vue';
import DownloadRequirement from '../DownloadRequirement.vue';
import { downloadNeed, publishedNeed, planRows, refusedPlan } from '../../utils/downloadPresentation.js';
import { cancelLocalDownloads } from '../../services/downloadCancellation.js';
import { remoteInference, refreshRemoteInference, remoteRequirementSatisfied } from '../../stores/remoteInference.js';
import { getSkillModelRequirements, MODEL_REQUIREMENTS } from '../../skills/flagship.js';
import { i18n } from '../../i18n/index.js';
import { taskCall } from '../../services/heldRun.js';

export default {
  name: 'SkillRunner',
  components: { DownloadRequirement },
  props: {
    initialInputs: { type: Object, default: () => ({}) },
    // Set when the form fills a task for a team: every request names that team.
    companyTask: { type: Object, default: null },
    actionLabel: { type: String, default: 'Run workflow' },
    skill: {
      type: Object,
      required: true,
    },
    modelAvailability: {
      type: Object,
      default: () => ({}),
    },
  },
  emits: ['execute', 'download-model', 'update:inputs'],
  setup(props, { emit }) {
    const localInputs = reactive({});
    const inputError = ref('');
    const checkedModels = reactive({});
    // Each media model's plan, or the server's answer to a download that did not fit: what its card says it takes.
    const checkedPlans = reactive({});
    let modelTimer, checking = false, disposed = false, downloadEpoch = 0;
    let activePipelineIds = [], activeFilename = null;
    const autoFillPrompt = ref('');
    const isAutoFilling = ref(false);
    const isExecuting = ref(false);
    const executionStatus = ref('');
    const executionResult = ref(null);
    const downloadingModel = ref(null);
    const downloadProgress = ref(0);

    // Initialize inputs from skill definition
    const initializeInputs = () => {
      if (props.skill?.inputs) {
        Object.entries(props.skill.inputs).forEach(([key, field]) => {
          localInputs[key] = props.initialInputs[key] ?? (key === 'h3Accepted' ? localStorage.getItem('bonzai:minimax-h3-terms') === 'accepted' : (field.default === undefined ? undefined : JSON.parse(JSON.stringify(field.default))));
        });
      }
    };

    // Watch for skill changes
    watch(() => props.skill, () => {
      initializeInputs();
      executionResult.value = null;
    }, { immediate: true });

    // Computed properties
    refreshRemoteInference().catch(() => {});
    const modelRequirements = computed(() => {
      if (!props.skill?.id) return [];
      return getSkillModelRequirements(props.skill.id).filter(model => !remoteRequirementSatisfied(model)).filter(model => !(localInputs.soundtrack && (model.key === 'music_fast' || model.parentKey === 'music_fast')));
    });

    const missingModels = computed(() => {
      return modelRequirements.value.filter(model => !isModelAvailable(model));
    });
    // The card's rows: what each media plan still lists, with the sizes it pinned, and a language model's published
    // size. A media model whose plan has not answered yet is one row whose size is not known.
    const downloadRows = computed(() => missingModels.value.flatMap((model) => {
      if (model.type === 'llm') return [{ name: model.filename, category: model.parentKey || 'language', bytes: Number(model.filesizeBytes) || null }];
      const rows = planRows(checkedPlans[model.key], model.type);
      return rows.length ? rows : [{ name: model.filename || model.repo || model.key, category: model.type, bytes: null }];
    }));
    // What the card's download takes and the free space it must fit in.
    const downloadTotal = computed(() => {
      const media = downloadNeed(...missingModels.value.filter((model) => model.type !== 'llm').map((model) => checkedPlans[model.key]));
      const language = publishedNeed(missingModels.value.filter((model) => model.type === 'llm'));
      return { needBytes: media.needBytes + language.needBytes, needKnown: media.needKnown && language.needKnown, freeBytes: media.freeBytes };
    });
    // The optional update the media plans offer, ready models' included: files the owner holds from another revision.
    // Only a workflow that fetches its own models replaces them; the others are fetched by their own screens.
    const updatableModels = computed(() => props.skill.execution?.managesGeneration
      ? modelRequirements.value.filter((model) => model.type !== 'llm' && checkedPlans[model.key]?.updates?.length) : []);
    const modelUpdates = computed(() => downloadNeed(...updatableModels.value.map((model) => checkedPlans[model.key])));

    const hasInputs = computed(() => {
      return props.skill?.inputs && Object.keys(props.skill.inputs).length > 0;
    });

    const isChatBased = computed(() => {
      return props.skill?.chatBased === true || props.skill?.execution?.type === 'chat';
    });

    const canRun = computed(() => {
      return missingModels.value.length === 0;
    });

    const canAutoFill = computed(() => {
      if (remoteInference.active) return true;
      // Check if LLM model is available for auto-fill
      const llmModel = modelRequirements.value.find(m => m.type === 'llm');
      return llmModel ? isModelAvailable(llmModel) : false;
    });
    // Fill in: what it does, or why it is off.
    const autoFillTip = computed(() => {
      if (isAutoFilling.value) return i18n.t('agentScreen.busy');
      if (!canAutoFill.value) return i18n.t(modelRequirements.value.some(m => m.type === 'llm') ? 'agentScreen.autofillWhyModel' : 'agentScreen.autofillWhyNone');
      if (!autoFillPrompt.value) return i18n.t('agentScreen.autofillWhyEmpty');
      return i18n.t('agentScreen.autofillTip');
    });

    // Methods
    const isModelAvailable = (model) => {
      if (props.skill.execution?.managesGeneration) return checkedModels[model.key] === true;
      // Check via props or assume available if not specified
      if (props.modelAvailability[model.key] !== undefined) {
        return props.modelAvailability[model.key];
      }
      // For LLM models, check if file exists
      if (model.type === 'llm') {
        return props.modelAvailability[model.filename] ?? true;
      }
      return true; // Assume available by default
    };

    const getModelIcon = (type) => {
      const icons = {
        llm: 'psychology',
        diffusion: 'image',
        audio: 'headphones',
        video: 'movie',
        '3d': '3d_rotation',
      };
      return icons[type] || 'deployed_code';
    };

    const isWideField = (field) => {
      return (field.type === 'string' && isLongText(field)) || ['image', 'audio', 'images'].includes(field.type);
    };

    const isLongText = (field) => {
      return field.label === 'Creative Brief' || field.description?.toLowerCase().includes('describe') ||
             field.label?.toLowerCase().includes('description') ||
             field.default?.length > 50;
    };

    const formatOption = (opt) => {
      const voices = { af_heart: 'Heart · American English', af_bella: 'Bella · American English', am_adam: 'Adam · American English', am_michael: 'Michael · American English', bf_emma: 'Emma · British English', bm_george: 'George · British English' };
      if (voices[opt]) return voices[opt];
      if (typeof opt === 'string') {
        return opt.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
      }
      return opt;
    };

    const handleImageUpload = async (event, key) => {
      const file = event.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (e) => {
        const base64 = e.target.result.split(',')[1];
        localInputs[key] = base64;
      };
      reader.readAsDataURL(file);
    };

    const getImagePreview = (base64) => {
      if (base64.startsWith('data:')) return base64;
      return `data:image/png;base64,${base64}`;
    };

    async function handleMediaUpload(event, key, type) {
      inputError.value = '';
      const files = [...(event.target.files || [])];
      try {
        if (type === 'images' && files.length + (localInputs[key]?.length || 0) > 24) throw new Error('Choose up to 24 panels.');
        for (const file of files) {
          if (file.size > (type === 'audio' ? 100 : 20) * 1024 ** 2) throw new Error('This file is too large. Use an image under 20 MB or audio under 100 MB.');
          const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
          if (type === 'images') localInputs[key] = [...(localInputs[key] || []), data]; else localInputs[key] = data;
        }
      } catch (error) { inputError.value = error.message || 'Could not open this media.'; }
      event.target.value = '';
    }
    function movePanel(key, index) { [localInputs[key][index - 1], localInputs[key][index]] = [localInputs[key][index], localInputs[key][index - 1]]; }
    const base = () => window.electronAPI?.env?.API_BASE || 'http://127.0.0.1:65000';
    // One figure for the whole download: each part counts for its share of the bytes, a part whose size is not known
    // as an average one, so the bar never starts again at 0% when the next part begins. The card names the part
    // being fetched.
    let batch = null;
    const currentModel = ref(null);
    const partBytes = (model) => model.type === 'llm' ? Number(model.filesizeBytes) || 0 : downloadNeed(checkedPlans[model.key]).needBytes;
    const report = (percent) => {
      downloadProgress.value = Math.round(batch ? ((batch.done + batch.weight * percent / 100) / batch.total) * 100 : percent);
    };
    const currentPart = computed(() => {
      const model = currentModel.value;
      if (!model) return null;
      // A single file of a media model (image_turbo's GGUF) is that model's part, not a language model.
      return model.type === 'llm' ? { name: model.filename, category: model.parentKey || 'language', part: 'model' } : { name: model.key, category: model.type, part: 'model' };
    });

    async function checkModels() {
      if (!props.skill.execution?.managesGeneration || checking || disposed) return;
      checking = true;
      for (const model of modelRequirements.value) {
        try {
          if (model.type === 'llm') checkedModels[model.key] = await window.electronAPI?.checkModel?.(model.filename) === true;
          else {
            const response = await fetch(`${base()}/pipelines/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pipeline: model.pipeline || model.key }), signal: AbortSignal.timeout(5000) });
            const plan = response.ok ? await response.json() : null;
            checkedModels[model.key] = plan?.ok === true;
            checkedPlans[model.key] = plan;
          }
        } catch { checkedModels[model.key] = false; }
      }
      checking = false;
    }
    // With `update`, a pipeline's files from another revision are replaced too: the optional update.
    const downloadModel = async (model, options = {}) => {
      if (props.skill.execution?.managesGeneration) {
        if (downloadingModel.value) return;
        const epoch = ++downloadEpoch;
        downloadingModel.value = model.key; inputError.value = ''; report(0);
        let unsubscribe;
        try {
          if (model.type === 'llm') {
            activeFilename = model.filename;
            unsubscribe = window.electronAPI?.onDownloadProgress?.((_event, data) => {
              if (data.filename === model.filename) report((data.percent || 0) * 100);
            });
            if (!await window.electronAPI?.downloadModel?.(model.url, model.filename)) throw new Error('The download did not finish. Retry when ready.');
          } else {
            const response = await fetch(`${base()}/pipelines/prefetch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pipeline: model.pipeline || model.key, ...(options.update ? { update: true } : {}) }), signal: AbortSignal.timeout(15000) });
            // It does not fit: the card says how much it takes and how much is free, and nothing starts.
            if (response.status === 507) { checkedPlans[model.key] = refusedPlan(checkedPlans[model.key], await response.json().catch(() => ({}))); return false; }
            if (!response.ok) throw new Error('The download could not start. Check the local server.');
            const data = await response.json();
            activePipelineIds = data.pipelines_started?.length ? data.pipelines_started : data.pipeline_id ? [data.pipeline_id] : [];
            if (response.status === 202 && !activePipelineIds.length) throw new Error('Download tracking is unavailable. Check Downloads before retrying.');
            while (activePipelineIds.length && !disposed && epoch === downloadEpoch) {
              const states = await Promise.all(activePipelineIds.map(async id => {
                const res = await fetch(`${base()}/downloads/status/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10000) });
                if (!res.ok) throw new Error('Could not check download progress.');
                return res.json();
              }));
              if (states.some(item => ['failed', 'cancelled', 'canceled'].includes(item.status))) throw new Error('The download stopped. Check Downloads and retry.');
              report(states.reduce((sum, item) => sum + (item.total_progress || item.progress || 0), 0) / states.length);
              if (states.every(item => item.status === 'completed')) break;
              await new Promise(resolve => setTimeout(resolve, 1500));
            }
          }
          if (epoch === downloadEpoch && !disposed) await checkModels();
          return epoch === downloadEpoch && !disposed && checkedModels[model.key] === true;
        } catch (error) { if (epoch === downloadEpoch) inputError.value = error.message; return false; }
        finally { unsubscribe?.(); if (epoch === downloadEpoch) { downloadingModel.value = null; activePipelineIds = []; activeFilename = null; } }
      }
      downloadingModel.value = model.key;
      downloadProgress.value = 0;
      emit('download-model', model, (progress) => {
        downloadProgress.value = progress;
      });
    };

    // The card's one Download: each missing model in turn, stopping at the first that does not finish or fit.
    const downloadAll = async () => {
      const queue = [...missingModels.value];
      const sizes = queue.map(partBytes);
      const known = sizes.filter((bytes) => bytes > 0);
      const typical = known.length ? known.reduce((sum, bytes) => sum + bytes, 0) / known.length : 1;
      const weights = sizes.map((bytes) => bytes > 0 ? bytes : typical);
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      let done = 0;
      try {
        for (const [index, model] of queue.entries()) {
          batch = { done, weight: weights[index], total };
          currentModel.value = model;
          if (!(await downloadModel(model))) break;
          done += weights[index];
        }
      } finally { batch = null; currentModel.value = null; }
    };
    // The card's Update: each model offering one in turn, stopping at the first that does not finish or fit.
    const updateAll = async () => {
      const queue = [...updatableModels.value];
      try {
        for (const [index, model] of queue.entries()) {
          batch = { done: index, weight: 1, total: queue.length };
          currentModel.value = model;
          if (!(await downloadModel(model, { update: true }))) break;
        }
      } finally { batch = null; currentModel.value = null; }
    };

    async function cancelDownload() {
      try {
        await cancelLocalDownloads({ filenames: activeFilename ? [activeFilename] : [], pipelineIds: activePipelineIds, apiBase: base() });
        downloadEpoch++; downloadingModel.value = null; activeFilename = null; activePipelineIds = [];
      } catch { inputError.value = 'Could not stop this download. Retry cancellation.'; }
    }

    const autoFillInputs = async () => {
      if (!autoFillPrompt.value || isAutoFilling.value) return;

      isAutoFilling.value = true;

      try {
        // Build prompt for LLM to fill inputs
        const inputSchema = Object.entries(props.skill.inputs)
          .filter(([key]) => !['image', 'object'].includes(props.skill.inputs[key].type))
          .map(([key, field]) => {
            let schema = `- "${key}": ${field.label || key}`;
            if (field.type === 'select') {
              schema += ` (options: ${field.options.join(', ')})`;
            } else if (field.type === 'number') {
              schema += ` (number${field.min !== undefined ? `, min: ${field.min}` : ''}${field.max !== undefined ? `, max: ${field.max}` : ''})`;
            }
            if (field.description) {
              schema += ` - ${field.description}`;
            }
            return schema;
          }).join('\n');

        const prompt = `Based on this user request: "${autoFillPrompt.value}"

Fill in the following fields for the "${props.skill.name}" skill:
${inputSchema}

Output ONLY valid JSON with the field names as keys. Example:
{"fieldName": "value", "anotherField": "value"}

Return ONLY the JSON, no explanation.`;

        // Use electronAPI to generate text
        if (window.electronAPI?.chat) {
          const response = await window.electronAPI.chat(prompt, taskCall(props.companyTask));

          // Extract JSON from response
          let json;
          try {
            // Try to extract JSON from code blocks or raw response
            const jsonMatch = response.match(/```(?:json)?\s*([\s\S]*?)```/) ||
                             response.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              json = JSON.parse(jsonMatch[1] || jsonMatch[0]);
            } else {
              json = JSON.parse(response);
            }

            // Apply generated values to inputs
            Object.entries(json).forEach(([key, value]) => {
              if (localInputs.hasOwnProperty(key)) {
                localInputs[key] = value;
              }
            });
          } catch (e) {
            console.warn('[SkillRunner] Failed to parse auto-fill response:', e);
          }
        }
      } catch (e) {
        console.error('[SkillRunner] Auto-fill error:', e);
      } finally {
        isAutoFilling.value = false;
      }
    };

    const executeSkill = async () => {
      isExecuting.value = true;
      executionStatus.value = 'Starting...';
      executionResult.value = null;

      try {
        emit('execute', {
          skillId: props.skill.id,
          inputs: { ...localInputs },
          updateStatus: (status) => {
            executionStatus.value = status;
          },
        });
      } catch (e) {
        console.error('[SkillRunner] Execution error:', e);
      }
    };

    const setExecutionResult = (result) => {
      executionResult.value = result;
      isExecuting.value = false;
      executionStatus.value = '';
    };

    onMounted(() => {
      initializeInputs();
      void checkModels();
      if (props.skill.execution?.managesGeneration) modelTimer = setInterval(() => void checkModels(), 10000);
    });
    onUnmounted(() => { disposed = true; clearInterval(modelTimer); });

    return {
      inputError, handleMediaUpload, movePanel, localInputs,
      autoFillPrompt,
      isAutoFilling,
      isExecuting,
      executionStatus,
      executionResult,
      downloadingModel,
      downloadProgress,
      modelRequirements,
      missingModels,
      hasInputs,
      isChatBased,
      canRun,
      canAutoFill,
      autoFillTip,
      isModelAvailable,
      getModelIcon,
      isWideField,
      isLongText,
      formatOption,
      handleImageUpload,
      getImagePreview,
      downloadModel,
      downloadAll,
      updateAll,
      modelUpdates,
      downloadRows,
      downloadTotal,
      currentPart,
      cancelDownload,
      autoFillInputs,
      executeSkill,
      setExecutionResult,
    };
  },
};
</script>

<style scoped>
.skill-runner {
  width: 100%;
  color: var(--bz-fg);
}

.skill-panel {
  display: grid;
  gap: var(--bz-space-4);
  margin-bottom: var(--bz-space-6);
  padding: var(--bz-space-4);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  background: var(--bz-card);
}

.skill-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bz-space-3);
}

.skill-panel__title {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  margin: 0;
  color: var(--bz-fg);
  font-size: var(--bz-size-h3);
  line-height: var(--bz-line-tight);
}

.model-requirements .model-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

.model-requirements .model-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--bz-space-3);
  padding: var(--bz-space-3) 0;
  border-bottom: 1px solid var(--bz-border);
}

.model-requirements .model-item:last-child {
  border-bottom: none;
}

.model-requirements .model-info {
  display: flex;
  align-items: flex-start;
  gap: var(--bz-space-2);
  min-width: 0;
  color: var(--bz-fg-mid);
}

.model-requirements .model-info p {
  margin: var(--bz-space-1) 0 0;
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  line-height: var(--bz-line-tight);
}

.model-requirements .model-size {
  margin-left: var(--bz-space-2);
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
}

.skill-price-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-1);
  min-height: calc(var(--bz-space-6) - var(--bz-space-1));
  padding: 0 var(--bz-space-2);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-pill);
  background: var(--bz-panel);
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
}

.skill-price-pill {
  border-color: color-mix(in srgb, var(--bz-warning) 52%, var(--bz-border));
  background: var(--bz-warning-soft);
  color: var(--bz-warning);
}

.skill-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--bz-space-4);
}

.skill-field--full {
  grid-column: 1 / -1;
}

.skill-field__inner,
.skill-run-actions {
  display: grid;
  gap: var(--bz-space-2);
}

.skill-label {
  color: var(--bz-fg);
  font-size: var(--bz-size-meta);
}

.skill-input {
  width: 100%;
  min-height: calc(var(--bz-space-6) + var(--bz-space-2));
  padding: 0 var(--bz-space-3);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  outline: 0;
  background: var(--bz-panel);
  color: var(--bz-fg);
  font: inherit;
}

.skill-input:focus {
  border-color: var(--bz-border-brand);
}

.skill-textarea {
  min-height: calc(var(--bz-space-8) + var(--bz-space-5));
  padding-top: var(--bz-space-3);
  resize: vertical;
}

.skill-checkbox {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
}

.skill-help {
  margin: 0;
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  line-height: var(--bz-line-body);
}

.image-preview {
  display: inline-block;
  margin-top: var(--bz-space-2);
  overflow: hidden;
  border-radius: var(--bz-r-sm);
}

.image-preview img {
  display: block;
  max-height: calc(var(--bz-space-8) * 1.5);
}

.execution-results {
  margin-top: var(--bz-space-6);
}

.skill-result-code {
  max-height: 400px;
  overflow: auto;
  white-space: pre-wrap;
  background: var(--bz-scrim);
  padding: var(--bz-space-4);
  border-radius: var(--bz-r);
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
}

@media (max-width: 760px) {
  .skill-panel__head {
    align-items: stretch;
    flex-direction: column;
  }

  .skill-form-grid {
    grid-template-columns: 1fr;
  }
}

.rotating {
  animation: bz-spin 1s linear infinite;
}

@keyframes rotate {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
.skill-runner--production .skill-panel{background:transparent;border:0;padding:0;min-width:0}
.skill-runner--production .skill-label{font-family:var(--bz-font-body);font-style:normal;font-weight:var(--bz-weight-regular);font-size:var(--bz-size-body)}
.skill-runner--production .skill-help{color:var(--bz-fg-mid)}
.skill-runner--production .skill-field,.skill-runner--production .skill-field__inner,.skill-runner--production .skill-control{min-width:0}
.skill-runner--production a{color:var(--bz-accent);font-size:var(--bz-size-data)}
.production-download-ready{display:flex;align-items:center;gap:var(--bz-space-2);color:var(--bz-fg-mid);font-size:var(--bz-size-data);margin:0}
.production-download-ready .material-symbols-outlined{color:var(--bz-success);font-size:var(--bz-type-18)}
.production-file-picker{position:relative;justify-content:center;width:fit-content;max-width:100%;overflow:hidden}
.production-file-picker input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;max-width:100%;min-width:0}
.production-file-picker:focus-within{outline:2px solid var(--bz-accent);outline-offset:2px}
.production-file-picker .material-symbols-outlined{font-size:var(--bz-type-18)}
</style>

<style scoped>
.production-panels{display:flex;gap:var(--bz-space-3);flex-wrap:wrap;margin-top:var(--bz-space-3)}.production-panels>div{width:100px;display:flex;align-items:center;gap:var(--bz-space-2);flex-wrap:wrap}.production-panels img{width:100px;height:100px;object-fit:cover;border-radius:var(--bz-r)}.production-panels button{background:var(--bz-raised);color:var(--bz-fg);border:1px solid var(--bz-border);border-radius:var(--bz-r-xs);cursor:pointer}.production-attached{display:flex;align-items:center;gap:var(--bz-space-3);margin-top:var(--bz-space-3)}.production-input-error{color:var(--bz-danger)}
</style>
