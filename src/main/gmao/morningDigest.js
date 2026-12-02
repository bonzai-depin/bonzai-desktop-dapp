/**
 * The morning digest: once a day, for a team whose owner turned it on, one notification saying how
 * many decisions wait and how many points need watching. It is off by default. The text is built
 * from the brief's own counts by fixed wording; the operating system only ever sees the team's
 * name and those counts, never a client, a site or a title. Nothing is sent anywhere.
 */
export const DIGEST_SETTING_KEY = "gmao.morningDigest";
export const DIGEST_STATE_KEY = "gmao.morningDigest.sent";
export const DIGEST_HOUR = 7;
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** The counts a digest states, from a brief: decisions as the brief's headline counts them, and points to watch. */
export function digestCounts(brief) {
  const one = ["autonomy_offered", "action_autonomy_offered", "week_proposed"];
  const sum = (lines = []) => lines.reduce((n, l) => n + (one.includes(l.code) ? 1 : Number(l.count) || 0), 0);
  return { decide: sum(brief?.sections?.decide), watch: sum(brief?.sections?.watch) };
}

/**
 * Which teams get a digest now. `settings` maps a team to `{ enabled, locale }`, `sent` maps a team
 * to the day its last digest went. A digest goes once per day, from `DIGEST_HOUR`, and only when it
 * has something to say.
 */
export function planDigests({ settings = {}, sent = {}, now = Date.now(), counts = () => ({ decide: 0, watch: 0 }) } = {}) {
  const today = dayKey(now), due = [], next = {};
  for (const [companyId, setting] of Object.entries(settings || {})) {
    if (!setting?.enabled) continue;
    next[companyId] = sent?.[companyId] || "";
    if (new Date(now).getHours() < DIGEST_HOUR || next[companyId] === today) continue;
    const c = counts(companyId);
    if (!c) continue; // the team is gone or paused: say nothing, try again later
    next[companyId] = today;
    if (c.decide || c.watch) due.push({ companyId, locale: setting.locale || "en", ...c });
  }
  return { due, sent: next };
}

// The two phrases of a digest. They live here because the main process does not load the interface catalogs.
const WORDS = {
  fr: ["{count} décision(s) vous attendent", "{count} point(s) à surveiller"],
  en: ["{count} decision(s) waiting for you", "{count} point(s) to watch"],
  es: ["{count} decisión(es) le esperan", "{count} punto(s) por vigilar"],
  ru: ["Ждут вашего решения: {count}", "Требуют внимания: {count}"],
  zh: ["{count} 项决定等待您处理", "{count} 项需要关注"],
  ja: ["{count} 件の判断待ち", "{count} 件の要注意事項"],
  ko: ["결정 대기 {count}건", "주의 필요 {count}건"],
};
/** The digest's one line, in the fixed wording of the owner's language: the team's name and two counts. */
export function digestText({ name, decide, watch, locale }) {
  const [waiting, watching] = WORDS[String(locale || "en").slice(0, 2)] || WORDS.en;
  const parts = [decide && waiting.replace("{count}", decide), watch && watching.replace("{count}", watch)].filter(Boolean);
  return `${String(name || "").slice(0, 80)} : ${parts.join(", ")}`;
}

/** Main-process wiring. Everything specific to the operating system is injected. */
export function createMorningDigest({ store, Notification, brief, teamName, open = () => {}, focused = () => false, now = Date.now }) {
  const shown = new Map();
  const all = () => { const v = store.get(DIGEST_SETTING_KEY, {}); return v && typeof v === "object" ? v : {}; };
  return {
    get: (companyId) => ({ enabled: !!all()[companyId]?.enabled, hour: DIGEST_HOUR, supported: !!Notification?.isSupported?.() }),
    set(companyId, { enabled, locale } = {}) {
      const settings = { ...all() };
      if (enabled) settings[companyId] = { enabled: true, locale: String(locale || "en").slice(0, 5), enabledAt: now() };
      else delete settings[companyId];
      store.set(DIGEST_SETTING_KEY, settings);
      return this.get(companyId);
    },
    evaluate() {
      if (!Notification?.isSupported?.()) return [];
      const plan = planDigests({ settings: all(), sent: store.get(DIGEST_STATE_KEY, {}), now: now(), counts: (companyId) => { try { const name = teamName(companyId); return name == null ? null : digestCounts(brief(companyId)); } catch { return null; } } });
      // The owner already looking at the app reads the brief itself; the day still counts as told.
      if (!focused())
        for (const d of plan.due) {
          const notification = new Notification({ title: "BonzAI", body: digestText({ ...d, name: teamName(d.companyId) }), silent: true });
          notification.on("click", () => { try { open(d.companyId); } catch { /* window is closing */ } });
          shown.set(d.companyId, notification);
          notification.show();
        }
      store.set(DIGEST_STATE_KEY, plan.sent);
      return plan.due;
    },
  };
}
