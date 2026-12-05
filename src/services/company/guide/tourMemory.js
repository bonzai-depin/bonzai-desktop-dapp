/**
 * What a person has seen of the guided tours, per team and per tour.
 *
 * Kept on this device only, in the app's local preference storage. "seen": the tour was run;
 * "dismissed": the person asked not to be invited to it again. Nothing is sent anywhere, and a
 * storage that fails only means the invitation is offered again.
 */
const KEY = "bz.tours.v1";
export const TOUR_STATES = Object.freeze(["seen", "dismissed"]);
const listeners = new Set();

function read(storage) {
  try { const all = JSON.parse(storage.getItem(KEY) || "{}"); return all && typeof all === "object" ? all : {}; }
  catch { return {}; }
}
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function tourState(teamId, tourId, storage = store()) {
  if (!storage || !teamId || !tourId) return "";
  const state = read(storage)[teamId]?.[tourId];
  return TOUR_STATES.includes(state) ? state : "";
}
export function setTourState(teamId, tourId, state, storage = store()) {
  if (!storage || !teamId || !tourId || !TOUR_STATES.includes(state)) return;
  const all = read(storage);
  // A tour once seen stays seen: declining a later invitation does not unsee it.
  if (all[teamId]?.[tourId] === "seen" && state === "dismissed") return;
  all[teamId] = { ...(all[teamId] || {}), [tourId]: state };
  try { storage.setItem(KEY, JSON.stringify(all)); } catch { /* the invitation simply comes back */ }
  for (const fn of listeners) fn();
}
// "Later" lasts until the app is closed: kept in memory only, so the invitation does not return each time the screen is reopened.
const later = new Set();
export function postponeTour(teamId, tourId) { later.add(`${teamId}:${tourId}`); for (const fn of listeners) fn(); }
export const isPostponed = (teamId, tourId) => later.has(`${teamId}:${tourId}`);
/** Calls `fn` whenever a state changes; returns the function that stops it. */
export function onTourMemoryChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
