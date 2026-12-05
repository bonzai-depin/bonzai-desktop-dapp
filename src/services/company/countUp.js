/**
 * `v-count="n"`: a figure rolls to its value when it appears or changes, so a change is seen.
 * The element always ends on the exact number; with reduced motion it is written at once.
 */
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
function roll(el, from, to) {
  cancelAnimationFrame(el.__count);
  const a = Number(from), b = Number(to);
  if (!Number.isFinite(b)) { el.textContent = String(to ?? ""); return; }
  if (!Number.isFinite(a) || a === b || still() || typeof requestAnimationFrame !== "function") { el.textContent = String(b); return; }
  const start = performance.now(), ms = 520;
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms), eased = 1 - (1 - t) ** 3;
    el.textContent = String(Math.round(a + (b - a) * eased));
    if (t < 1) el.__count = requestAnimationFrame(step);
  };
  el.__count = requestAnimationFrame(step);
}
export const vCount = {
  mounted: (el, binding) => roll(el, 0, binding.value),
  updated: (el, binding) => { if (binding.value !== binding.oldValue) roll(el, binding.oldValue, binding.value); },
  unmounted: (el) => cancelAnimationFrame(el.__count),
};
