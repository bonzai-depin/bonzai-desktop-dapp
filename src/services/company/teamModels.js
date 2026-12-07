import { computed, reactive, ref } from "vue";
import { listAllLLMs } from "../../skills/flagship.js";
import { cancelLocalDownloads } from "../downloadCancellation.js";

/**
 * The text models a team's roles run on, and which of them are not on this device. A missing one
 * is a download requirement: it is listed with its file and downloaded on the owner's click, as in
 * the goal room. `keys` is a getter of the roles' model keys.
 */
export function useTeamModels(keys) {
  const specs = listAllLLMs().filter((model) => !model.draft), spec = (key) => specs.find((model) => model.key === key);
  const available = reactive({}), downloading = reactive({}), error = ref(""), cancelling = ref(false);
  let run = 0;
  const wanted = () => [...new Set((keys() || []).filter(Boolean))].map(spec).filter((s) => s?.filename);
  async function check() {
    if (!window.electronAPI?.checkModel) return;
    await Promise.all(wanted().map(async (s) => { available[s.filename] = await window.electronAPI.checkModel(s.filename); }));
  }
  const missing = computed(() => wanted().filter((s) => available[s.filename] === false));
  // Files already on this device: the model can be loaded on the owner's click, nothing to download.
  const present = computed(() => wanted().filter((s) => available[s.filename] === true));
  const active = computed(() => missing.value.some((s) => downloading[s.key] != null));
  const progress = computed(() => { const values = Object.values(downloading); return values.length ? values.reduce((sum, p) => sum + p, 0) / values.length : 0; });
  async function download() {
    if (cancelling.value) return;
    const mine = ++run;
    for (const s of missing.value) {
      if (mine !== run || !s.url || downloading[s.key] != null) continue;
      error.value = "";
      downloading[s.key] = 0;
      const off = window.electronAPI?.onDownloadProgress?.((_event, data) => { if (data.filename === s.filename) downloading[s.key] = Math.round((data.percent || 0) * 100); });
      try {
        const result = await window.electronAPI.downloadModel(s.url, s.filename);
        available[s.filename] = Boolean(result === true || result?.savedPath);
        // The cause is kept as it came; the download requirement says the failure in the owner's language.
        if (result?.error) error.value = String(result.error);
      } catch (e) { error.value = e.message; }
      finally { off?.(); delete downloading[s.key]; }
    }
  }
  async function cancel() {
    if (cancelling.value) return;
    cancelling.value = true;
    run++;
    try { await cancelLocalDownloads({ filenames: Object.keys(downloading).map((key) => spec(key)?.filename) }); } catch (e) { error.value = e.message; }
    finally { cancelling.value = false; }
  }
  return { missing, present, active, progress, error, cancelling, downloading, check, download, cancel };
}
