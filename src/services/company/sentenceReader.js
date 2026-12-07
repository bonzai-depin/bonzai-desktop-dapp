import { ref } from "vue";
import { readingPrompt } from "../../shared/sentenceReading.js";
import { DEFAULT_LLM_ID, DEFAULT_LLM_TIER } from "../../config/modelDefaults.js";
import { useTeamModels } from "./teamModels.js";

/** The text model a team reads with when none of its roles names one: the app's default. */
export const DEFAULT_READER_KEY = `llm_${DEFAULT_LLM_ID}_${DEFAULT_LLM_TIER}`;
/** Past this, the screen says the reading is taking long instead of only "Reading…". */
export const READING_SLOW_SECONDS = 20;

const NO_MODEL = /Model not loaded|No llama-server running|Local LLM not available/i;
/** True when a call failed only because no text model is loaded on this device. */
export const isNoModel = (error) => NO_MODEL.test(String(error?.message || error || ""));

/**
 * The model's reading of one sentence of the owner's, for one team: one reader for every view that
 * reads a sentence (the brief, the maintenance brief, the sales view's new case). Three states are
 * said apart, each with its own way forward:
 *
 *   none     no text model is loaded. Its file is a download requirement, or the model is loaded on
 *            the owner's click when the file is already here. Meanwhile the fixed patterns read alone.
 *   failed   the model was asked and no usable answer came back (cut short, a full queue, a timeout,
 *            a provider's refusal). The owner tries again; the patterns do not take over, and nothing
 *            of the attempt is kept.
 *   reading  the model is reading ("slow" past 20 s). The owner may cancel; the request stops in the
 *            queue or mid-generation.
 *
 * A newer sentence replaces the request for an older one, whose answer is then dropped. Whether the
 * sentence may leave this device is not decided here: the main process holds every request of the
 * team to the team's rule. A reading made elsewhere says where (`where`).
 *
 * `team` is a getter of the team id; `models` a getter of the team's model keys.
 * `read(text)` resolves `{ status, json, where }`, status being read, none, failed, cancelled or stale;
 * only read and none are acted on (none with `json` null: the patterns read alone).
 */
export function useSentenceReader(team, { models = () => [], slowSeconds = READING_SLOW_SECONDS } = {}) {
  const state = ref("idle"), where = ref(null), loading = ref(false), loadError = ref("");
  const keys = () => { const k = (models() || []).filter(Boolean); return k.length ? k : [DEFAULT_READER_KEY]; };
  const files = useTeamModels(keys);
  let serial = 0, current = null, end = null, timer = null;
  // The last reading the model gave: the same words taken another way do not ask it again.
  let kept = { text: "", json: null, where: null };
  const stopTimer = () => { clearTimeout(timer); timer = null; };
  const cancelRequest = (id) => { if (id) Promise.resolve(window.electronAPI?.cancelChat?.(id)).catch(() => {}); };

  async function read(text, { again = false } = {}) {
    if (!again && kept.text && kept.text === text) {
      where.value = kept.where;
      state.value = "idle";
      return { status: "read", json: kept.json, where: kept.where };
    }
    // An older request still waiting no longer speaks for the screen.
    if (end) { end("stale"); cancelRequest(current); }
    const mine = ++serial, cancelId = `reader-${Date.now().toString(36)}-${mine}`;
    current = cancelId;
    state.value = "reading";
    where.value = null;
    stopTimer();
    timer = setTimeout(() => { if (mine === serial && state.value === "reading") state.value = "slow"; }, slowSeconds * 1000);
    const ended = new Promise((resolve) => { end = (status) => resolve({ ended: status }); });
    try {
      const { _completeJSON } = await import("./dispatcher.js");
      const answer = await Promise.race([
        _completeJSON(readingPrompt(text), { temperature: 0, maxTokens: 500, enableThinking: false, json: true, team: team(), sends: "sentence", cancelId }),
        ended,
      ]);
      if (answer?.ended) return { status: answer.ended };
      if (mine !== serial) return { status: "stale" };
      const json = answer?.json;
      // An answer that is not one object is not a reading: it is said as a failure, not read as nothing.
      if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("No usable reading");
      kept = { text, json, where: answer.where || null };
      where.value = kept.where;
      state.value = "idle";
      return { status: "read", json, where: kept.where };
    } catch (e) {
      if (mine !== serial) return { status: "stale" };
      if (isNoModel(e)) {
        state.value = "none";
        files.check().catch(() => {});
        return { status: "none", json: null, where: null };
      }
      state.value = "failed";
      return { status: "failed" };
    } finally {
      if (mine === serial) { stopTimer(); current = null; end = null; }
    }
  }

  /** Stops the reading in progress. The owner's sentence stays in the field. */
  function cancel() {
    if (!end) return;
    const id = current;
    end("cancelled");
    serial++;
    stopTimer();
    current = null;
    end = null;
    state.value = "idle";
    cancelRequest(id);
  }

  /** The kept reading of these words, if the model gave one. */
  const keptFor = (text) => (kept.text && kept.text === text ? kept.json : null);

  /** Forgets the kept reading (the sentence was dealt with). A failure shown for it goes too. */
  function forget() {
    kept = { text: "", json: null, where: null };
    where.value = null;
    if (state.value === "failed") state.value = "idle";
  }

  /** Loads the team's text model on this device, on the owner's click, when its file is here. */
  async function load() {
    const spec = files.present.value[0];
    if (!spec || loading.value) return false;
    loading.value = true;
    loadError.value = "";
    try {
      // Loaded for the team: never on memory borrowed from a linked device unless its rule allows it.
      const result = await window.electronAPI.ensureModel(spec.key, { localOnly: true, team: team(), origin: "company" });
      if (result?.ok === false || result?.declined) throw new Error(result.error || result.reason || "The model could not be loaded.");
      state.value = "idle";
      return true;
    } catch (e) {
      loadError.value = String(e?.message || e);
      return false;
    } finally {
      loading.value = false;
    }
  }

  return { state, where, loading, loadError, models: files, read, cancel, keptFor, forget, load };
}
