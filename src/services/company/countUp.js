/**
 * `v-count="n"`: a figure rolls to its value when it appears or changes, so a change is seen.
 * The element always ends on the exact number; with reduced motion it is written at once.
 * The roll lasts the slow motion token. Assistive technology reads only the final value: the
 * rolling digits are hidden from it, and a visually hidden copy holds the number the figure ends on.
 */
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const FALLBACK_MS = 420;
/** The slow motion token, in milliseconds, as the element's styles resolve it. */
export function rollDuration(el) {
  const raw = typeof getComputedStyle === "function" && el ? getComputedStyle(el).getPropertyValue("--bz-dur-slow").trim() : "";
  const n = parseFloat(raw);
  if (!Number.isFinite(n) || n < 0) return FALLBACK_MS;
  return /ms$/i.test(raw) ? n : /s$/i.test(raw) ? n * 1000 : n;
}
/** The two parts of a rolling figure, rebuilt when the component has written its text over them. */
function parts(el) {
  if (el.__shown?.parentNode !== el || el.__said?.parentNode !== el) {
    el.textContent = "";
    el.__shown = el.appendChild(el.ownerDocument.createElement("span"));
    el.__shown.setAttribute("aria-hidden", "true");
    el.__said = el.appendChild(el.ownerDocument.createElement("span"));
    el.__said.className = "bz-visually-hidden";
  }
  return el;
}
function roll(el, from, to) {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(el.__count);
  const a = Number(from), b = Number(to);
  if (!Number.isFinite(b)) { el.textContent = String(to ?? ""); return; }
  if (!Number.isFinite(a) || a === b || still() || typeof requestAnimationFrame !== "function") { el.textContent = String(b); return; }
  parts(el);
  el.__said.textContent = String(b);
  el.__shown.textContent = String(a);
  const start = performance.now(), ms = rollDuration(el);
  const step = (now) => {
    const t = ms > 0 ? Math.min(1, (now - start) / ms) : 1, eased = 1 - (1 - t) ** 3;
    el.__shown.textContent = String(Math.round(a + (b - a) * eased));
    // Once still, the figure is plain text again: one number, read once.
    if (t < 1) el.__count = requestAnimationFrame(step);
    else el.textContent = String(b);
  };
  el.__count = requestAnimationFrame(step);
}
export const vCount = {
  mounted: (el, binding) => roll(el, 0, binding.value),
  updated: (el, binding) => { if (binding.value !== binding.oldValue) roll(el, binding.oldValue, binding.value); },
  unmounted: (el) => { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(el.__count); },
};
