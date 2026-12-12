/**
 * An open work order draws its dossier (CompanyRecordFlow), which reads the record's follow-up from the app's bridge.
 * A screen test whose page stands in for the maintenance bridge alone drew the dossier's own failure in red in every
 * picture of an open work order: "Redémarrez BonzAI pour activer le suivi des dossiers." The app has no such fault,
 * and whoever reads the pictures takes it for one.
 *
 * Call it before the page is loaded. The bridge then answers as main does for a record with no follow-up yet,
 * whichever bridge the test sets afterwards; a follow-up the test stands in for itself is left as it is.
 */
export async function standInRecordFlow(page) {
  await page.addInitScript(() => {
    const none = () => ({ record: { status: "", title: "", terminal: false, version: "v1" }, contact: {}, messages: [], reminder: null, attachments: [], parts: [] });
    const flow = new Proxy({ snapshot: async () => none(), onChanged: () => () => {} }, { get: (target, name) => target[name] ?? (async () => ({})) });
    const withFlow = (api) => {
      if (!api || typeof api !== "object") return api;
      try {
        if (!api.db || typeof api.db !== "object") api.db = {};
        if (typeof api.db.recordOperations?.snapshot !== "function") api.db.recordOperations = flow;
      } catch { /* a frozen stand-in keeps what it has */ }
      return api;
    };
    let held = withFlow({});
    Object.defineProperty(window, "electronAPI", { configurable: true, get: () => held, set: (value) => { held = withFlow(value); } });
  });
}
