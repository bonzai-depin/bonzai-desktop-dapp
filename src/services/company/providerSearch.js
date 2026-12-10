/**
 * The productions whose rendering provider is being looked for on the network right now. Weighing a
 * production asks peers for their health and reads a quote on chain; the studio says so while it runs,
 * and says nothing once it ends. Kept in this window only: nothing is stored.
 */
const searching = new Map();
const listeners = new Set();
const announce = () => { for (const fn of listeners) { try { fn(); } catch { /* a view that has closed */ } } };

/** Whether a provider is being looked for: for one production, or for any production of the team. */
export function searchingFor(companyId, productionKey = "") {
  for (const [key, id] of searching) if (id === companyId && (!productionKey || key === productionKey)) return true;
  return false;
}
/** Called whenever a search starts or ends; returns the way to stop listening. */
export function onSearching(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** Runs the network part of a weigh as a search the studio can see. */
export async function lookingFor({ companyId, productionKey }, fn) {
  searching.set(productionKey, companyId); announce();
  try { return await fn(); } finally { searching.delete(productionKey); announce(); }
}
