/**
 * A row of tabs that never wraps and never clips a label.
 *
 * When the tabs do not fit, the row scrolls sideways. A fade on each side that hides something
 * says so (`data-fade` = "start", "end", "both" or "none"; the styles draw it), and the current
 * tab is brought into view whenever it changes, so the owner always sees where they are.
 */
const CURRENT = '[aria-current="page"], .is-active';

export function fadeOf({ scrollLeft, scrollWidth, clientWidth }) {
  const start = scrollLeft > 1, end = scrollLeft + clientWidth < scrollWidth - 1;
  return start && end ? "both" : start ? "start" : end ? "end" : "none";
}

export function attachScrollRow(el) {
  const measure = () => { el.dataset.fade = fadeOf(el); };
  const reveal = () => {
    const current = el.querySelector(CURRENT);
    if (current && el.scrollWidth > el.clientWidth) {
      const row = el.getBoundingClientRect(), tab = current.getBoundingClientRect();
      if (tab.left < row.left + 32) el.scrollLeft -= row.left + 32 - tab.left;
      else if (tab.right > row.right - 32) el.scrollLeft += tab.right - (row.right - 32);
    }
    measure();
  };
  const resize = new ResizeObserver(reveal), change = new MutationObserver(reveal);
  resize.observe(el);
  change.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current", "class"] });
  el.addEventListener("scroll", measure, { passive: true });
  reveal();
  el.__bzScrollRow = () => { resize.disconnect(); change.disconnect(); el.removeEventListener("scroll", measure); };
}
export const vScrollRow = {
  mounted(el) { attachScrollRow(el); },
  unmounted(el) { el.__bzScrollRow?.(); },
};
