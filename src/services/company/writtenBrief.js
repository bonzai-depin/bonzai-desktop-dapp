import { ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";
import { withDraftWait } from "../../shared/draftWait.js";
import { summaryPrompt, chooseSummary, writeSummary, plainSummary, summaryKey } from "../../shared/briefSummary.js";

/**
 * The few sentences at the top of a team's brief, for every team and in every language. Code
 * writes them from the lines the owner already sees: an opening, then the most pressing lines as
 * they read on screen. They are shown at once. A loaded local model may then choose which lines to
 * mention and in which order; it writes nothing, and a choice that is not one of these lines is
 * dropped. The request names its team: the main process alone decides whether the lines may leave
 * this device (a records team's never do unless its switch is on), and a choice made elsewhere says
 * where (`written.where`).
 *
 * `lines` is a ref of `[{ section, count, text }]`; `prompt` lets a team introduce its brief to the
 * model; `team` is a getter of the team id.
 */
export function useWrittenBrief(lines, { prompt = summaryPrompt, team = () => null } = {}) {
  const written = ref(null), composing = ref(false), composed = new Map();
  const ui = (source) => operationText(source, i18n.state.locale);
  // The four openings. Each is true of any brief whose first mentioned line comes from its section.
  const openings = () => ({ decide: ui("Votre décision est attendue."), watch: ui("Rien n’attend votre décision ; à surveiller :"), arrived: ui("Rien ne vous attend. Arrivé depuis votre dernier passage :"), done: ui("Rien ne vous attend. Fait par l’équipe :") });
  let serial = 0;
  async function compose() {
    const now = lines.value, key = summaryKey(now, i18n.state.locale), mine = ++serial;
    if (!now.length) { written.value = null; return; }
    // An earlier call still waiting on the model no longer speaks for the screen: it is not "choosing" any more.
    composing.value = false;
    if (composed.has(key)) { written.value = composed.get(key); return; }
    written.value = { text: plainSummary(now, openings(), i18n.state.locale), by: "rules" };
    // With one line there is nothing to choose.
    if (now.length <= 1) return;
    try {
      composing.value = true;
      const { _completeJSON } = await import("./dispatcher.js");
      // Past the bound the screen stops saying it is choosing. It names no cause: a busy model, one still
      // loading and none at all look the same from here.
      const { json, where } = await withDraftWait(
        () => _completeJSON(prompt(now, i18n.state.locale), { temperature: 0, maxTokens: 60, enableThinking: false, json: true, ...(team() ? { team: team(), sends: "brief" } : {}) }),
        () => { if (mine === serial) composing.value = false; },
      );
      const chosen = chooseSummary(json, now);
      // A choice that is not of these lines is dropped without a word: the fixed order stays.
      const result = chosen ? { text: writeSummary(chosen, now, openings(), i18n.state.locale), by: "model", ...(where ? { where } : {}) } : { text: plainSummary(now, openings(), i18n.state.locale), by: "rules" };
      composed.set(key, result);
      if (composed.size > 20) composed.delete(composed.keys().next().value);
      if (mine === serial) written.value = result;
    } catch {
      // No model loaded: the fixed order is the brief.
    } finally {
      if (mine === serial) composing.value = false;
    }
  }
  function keepPlain() {
    written.value = { text: plainSummary(lines.value, openings(), i18n.state.locale), by: "rules", kept: true };
    composed.set(summaryKey(lines.value, i18n.state.locale), written.value);
  }
  watch(() => summaryKey(lines.value, i18n.state.locale), () => compose(), { immediate: true });
  return { written, composing, compose, keepPlain };
}
