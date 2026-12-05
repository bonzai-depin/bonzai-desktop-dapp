import { ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { withDraftWait } from "../../shared/draftWait.js";
import { summaryPrompt, checkSummary, summaryText, plainSummary, summaryKey, canCompose } from "../../shared/briefSummary.js";

/**
 * The few sentences at the top of a team's brief, for every team. The fixed wording is shown at
 * once. A loaded local model may then write them from the lines the owner already sees; its text
 * replaces the fixed wording only when it passes `checkSummary`: every number is its own line's,
 * no decision is spoken of where none is listed, and no word foreign to the lines appears. With a remote model configured nothing is
 * sent unless the owner asks for it.
 *
 * `lines` is a ref of `[{ section, count, text }]`; `prompt` lets a team introduce its brief to the model.
 */
export function useWrittenBrief(lines, { prompt = summaryPrompt } = {}) {
  const written = ref(null), composing = ref(false), remoteModel = ref(false), composed = new Map();
  let serial = 0;
  async function compose(asked = false) {
    const now = lines.value, key = summaryKey(now, i18n.state.locale), mine = ++serial;
    if (!now.length) { written.value = null; return; }
    // An earlier call still waiting on the model no longer speaks for the screen: it is not "writing" any more.
    composing.value = false;
    if (composed.has(key)) { written.value = composed.get(key); return; }
    written.value = { text: plainSummary(now), by: "rules" };
    // Where the check cannot hold, the fixed wording is the brief and no model is asked.
    if (!canCompose(i18n.state.locale)) return;
    try {
      remoteModel.value = !!(await window.electronAPI?.openRouter?.status?.())?.active;
      if (remoteModel.value && !asked) return;
      composing.value = true;
      const { _completeJSON } = await import("./dispatcher.js");
      // Past the bound the screen stops saying it is writing. It names no cause: a busy model, one still
      // loading and none at all look the same from here.
      const { json } = await withDraftWait(
        () => _completeJSON(prompt(now, i18n.state.locale), { temperature: 0.3, maxTokens: 400, enableThinking: false }),
        () => { if (mine === serial) { composing.value = false; written.value = { text: plainSummary(now), by: "rules", late: true }; } },
      );
      const text = summaryText(json);
      // A text that states anything the lines do not is dropped without a word: the fixed wording stays.
      const result = checkSummary(text, now).grounded ? { text, by: "model" } : { text: plainSummary(now), by: "rules", refused: true };
      composed.set(key, result);
      if (composed.size > 20) composed.delete(composed.keys().next().value);
      if (mine === serial) written.value = result;
    } catch {
      // No model loaded: the fixed wording is the brief.
    } finally {
      if (mine === serial) composing.value = false;
    }
  }
  function keepPlain() {
    written.value = { text: plainSummary(lines.value), by: "rules", kept: true };
    composed.set(summaryKey(lines.value, i18n.state.locale), written.value);
  }
  watch(() => summaryKey(lines.value, i18n.state.locale), () => compose(), { immediate: true });
  return { written, composing, remoteModel, compose, keepPlain };
}
