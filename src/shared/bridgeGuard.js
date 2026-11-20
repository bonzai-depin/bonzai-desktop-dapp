/**
 * The context bridge refuses any argument that is, or contains, a Proxy, and
 * every piece of Vue state is one: a view that passes a form or a loaded record
 * straight to the main process fails with "An object could not be cloned".
 * The refusal happens before preload code runs, so the copy has to be made in
 * the page. This guard is installed there once, in front of the whole bridge,
 * so no call site can forget it.
 *
 * Only plain objects and arrays are copied. Bytes, dates, files and callbacks
 * pass through untouched. The function is serialised into the page, so it must
 * not reference anything outside its own body.
 */
export function guardBridge(target) {
  function plain(value, seen) {
    if (value === null || typeof value !== "object") return value;
    const array = Array.isArray(value);
    if (!array) {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return value;
    }
    if (seen.has(value)) return seen.get(value);
    const copy = array ? [] : {};
    seen.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = plain(value[key], seen);
    return copy;
  }
  function mirror(source) {
    const out = {};
    for (const key of Object.keys(source)) {
      const member = source[key];
      if (typeof member === "function") out[key] = (...args) => member(...args.map((arg) => plain(arg, new WeakMap())));
      else out[key] = member && typeof member === "object" && !Array.isArray(member) ? mirror(member) : member;
    }
    return Object.freeze(out);
  }
  return mirror(target);
}

/** Page script that publishes the guarded bridge under its public name. */
export function bridgeGuardScript(from, to) {
  return `(() => {
  const raw = window[${JSON.stringify(from)}];
  let api = raw;
  try { api = (${guardBridge.toString()})(raw); } catch (error) { console.error("[bridge] guard unavailable", error); }
  Object.defineProperty(window, ${JSON.stringify(to)}, { value: api, enumerable: true, writable: false, configurable: false });
})();`;
}
