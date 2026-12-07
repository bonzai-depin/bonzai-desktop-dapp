/**
 * What the owner has seen of the guided tours, for the whole app.
 *
 * One record per tour, never per team and never per version, kept with the app's settings in the
 * profile (`guide.tours` in the settings store). Nothing is sent anywhere.
 * - "seen": the tour ran to its end, or was closed after its second step. It is not proposed again.
 * - "later": the owner asked to be asked later. The tour is proposed once more after 7 days.
 * - "dismissed": the owner declined, or said "later" a second time. It is never proposed again.
 * At most one invitation per app start, never while a dialog is open or the owner is typing, and
 * none before the memory has been read. The memory the team screens kept per team (`bz.tours.v1`)
 * is carried over once. Every tour stays replayable from its view whatever its record says.
 */
import { modalOpen } from "./tour.js";

const KEY = "guide.tours", LEGACY_KEY = "bz.tours.v1", INVITED_KEY = "guide.invited";
export const AGAIN_AFTER_DAYS = 7;
const RANK = { later: 1, dismissed: 2, seen: 3 };

/** The calendar day of a moment, on this device: "later" counts days, not hours. */
export function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 86400000);

function cleanRecord(value) {
  if (!value || typeof value !== "object" || !RANK[value.state]) return null;
  return value.state === "later" && /^\d{4}-\d{2}-\d{2}$/.test(value.day || "") ? { state: "later", day: value.day } : value.state === "later" ? null : { state: value.state };
}
const cleanTours = (value) => Object.fromEntries(Object.entries(value && typeof value === "object" ? value : {}).map(([id, r]) => [id, cleanRecord(r)]).filter(([, r]) => r));
// Two records of one tour: the further one wins (seen over dismissed over later), and of two "later" the latest day.
const stronger = (a, b) => (!a ? b : !b ? a : RANK[b.state] > RANK[a.state] || (a.state === "later" && b.state === "later" && b.day > a.day) ? b : a);

const memorySession = () => { let invited = ""; return { get: () => invited, set: (id) => { invited = id; } }; };

/** Whether the owner is writing: an invitation must not take the place of what they type. */
export function typing(doc) {
  const el = doc?.activeElement;
  if (!el || el === doc.body) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return el.tagName === "INPUT" && !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image"].includes(String(el.type || "text").toLowerCase());
}

/**
 * A tour memory over a settings store: `load()` and `save(value)` read and write the stored value,
 * `legacy()` returns the team screens' old JSON once, `session` remembers the invitation of this
 * app start, `now()` gives the time. All injectable, so the rules can be tested without the app.
 */
export function createTourMemory({ load, save, legacy = () => null, session = memorySession(), now = () => Date.now() } = {}) {
  let tours = {}, loaded = false, writable = false;
  const listeners = new Set();
  const notify = () => { for (const fn of listeners) fn(); };
  // A storage that fails only means a tour may be proposed again: never an error in front of the owner.
  // Nothing is written before the store has been read, nor after a read that failed: a write would replace
  // records it could not see. Until the next start, what changes is kept in memory only.
  const persist = () => { if (loaded && writable) Promise.resolve().then(() => save?.({ tours, migrated: true })).catch(() => {}); };
  const write = (id, record) => { if (!id) return; tours = { ...tours, [id]: record }; persist(); notify(); };

  const ready = (async () => {
    let stored = null, readable = true;
    try { stored = await load?.(); } catch { stored = null; readable = false; }
    const fromStore = cleanTours(stored?.tours);
    const merged = { ...fromStore };
    // What was written while the store was being read is kept over it, by the same rule.
    for (const [id, r] of Object.entries(tours)) merged[id] = stronger(merged[id], r);
    if (!stored?.migrated) {
      // The team screens kept { team: { tour: "seen" | "dismissed" } } in this window's storage: taken over once.
      try {
        const old = JSON.parse(legacy?.() || "{}");
        for (const team of Object.values(old && typeof old === "object" ? old : {}))
          for (const [id, state] of Object.entries(team && typeof team === "object" ? team : {}))
            if (state === "seen" || state === "dismissed") merged[id] = stronger(merged[id], { state });
      } catch { /* an unreadable old memory is left behind */ }
    }
    tours = merged; loaded = true; writable = readable;
    if (writable) { try { await save?.({ tours, migrated: true }); } catch { /* proposed again at worst */ } }
    notify();
  })();

  const record = (id) => tours[id] || null;
  const api = {
    ready,
    isLoaded: () => loaded,
    /** "seen", "later", "dismissed" or "". */
    stateOf: (id) => record(id)?.state || "",
    /** Whether the tour may be proposed: never proposed, or put off at least 7 days ago. */
    isDue(id) {
      if (!loaded || !id) return false;
      const r = record(id);
      return !r || (r.state === "later" && daysBetween(r.day, dayOf(now())) >= AGAIN_AFTER_DAYS);
    },
    /** Whether an invitation to this tour may show now: one per app start, never over a dialog or while typing. */
    mayInvite(id, doc = globalThis.document) {
      if (!api.isDue(id) || session.get()) return false;
      return !(doc && (modalOpen(doc) || typing(doc)));
    },
    noteInvited(id) { try { session.set(id || "1"); } catch { /* one per start, at worst one more */ } },
    /** "Later": asked once more after 7 days; a second "later" means never again. */
    postpone(id) {
      const r = record(id);
      if (r?.state === "seen" || r?.state === "dismissed") return;
      write(id, r?.state === "later" ? { state: "dismissed" } : { state: "later", day: dayOf(now()) });
    },
    /** "No thanks": never proposed again. A tour already seen stays seen. */
    dismiss(id) { if (record(id)?.state !== "seen") write(id, { state: "dismissed" }); },
    markSeen(id) { if (record(id)?.state !== "seen") write(id, { state: "seen" }); },
    /** A tour that ended: seen when it reached its end, or was closed after its second step. */
    ended(id, { completed = false, reached = 0 } = {}) { if (completed || reached >= 2) api.markSeen(id); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return api;
}

const settings = () => { try { return globalThis.window?.electronAPI?.store || null; } catch { return null; } };
// Only a window's own storage: outside one (a test, a worker) there is none to keep.
const local = () => { try { return globalThis.window ? globalThis.localStorage || null : null; } catch { return null; } };
const windowSession = () => {
  try {
    const s = globalThis.window ? globalThis.sessionStorage : null;
    if (s) return { get: () => s.getItem(INVITED_KEY) || "", set: (id) => s.setItem(INVITED_KEY, id) };
  } catch { /* no session storage: kept in memory */ }
  return memorySession();
};

/** The app's tour memory: the settings store of the profile, or this window's storage outside the app. */
export const tourMemory = createTourMemory({
  load: async () => {
    const s = settings();
    if (s?.get) return s.get(KEY, null);
    const l = local();
    return l ? JSON.parse(l.getItem(KEY) || "null") : null;
  },
  save: async (value) => {
    const s = settings();
    if (s?.set) return s.set(KEY, JSON.parse(JSON.stringify(value)));
    local()?.setItem(KEY, JSON.stringify(value));
  },
  legacy: () => local()?.getItem(LEGACY_KEY) ?? null,
  session: windowSession(),
});

// ── The names the team screens call (src/services/company/guide/tourMemory.js re-exports them). ──
// The team id they pass is no longer part of the record: a tour seen in one team is seen in all.
export const TOUR_STATES = Object.freeze(["seen", "dismissed"]);
export function tourState(_teamId, tourId) {
  const state = tourMemory.stateOf(tourId);
  return TOUR_STATES.includes(state) ? state : "";
}
export function setTourState(_teamId, tourId, state) {
  if (state === "seen") tourMemory.markSeen(tourId);
  else if (state === "dismissed") tourMemory.dismiss(tourId);
}
export function postponeTour(_teamId, tourId) { tourMemory.postpone(tourId); }
/** Put off, or not read yet: no invitation is proposed before the memory has been read. */
export function isPostponed(_teamId, tourId) { return !tourMemory.isLoaded() || (tourMemory.stateOf(tourId) === "later" && !tourMemory.isDue(tourId)); }
export function onTourMemoryChange(fn) { return tourMemory.onChange(fn); }
