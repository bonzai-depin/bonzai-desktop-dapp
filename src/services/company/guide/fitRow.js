/**
 * Fits a row of controls to the width it has, without wrapping, clipping or scrolling.
 *
 * A row that scrolls sideways hides what matters and cannot be scrolled with a plain mouse
 * wheel. So when a row is too narrow, things leave it one at a time, the least important first,
 * until what remains fits; what left is reached through a labelled menu at the end of the row.
 *
 * The order in which things leave is decided by pure functions (workspaceNavigation.js), so it
 * is tested without a browser. This file only measures: `reset()` shows everything, `shrink()`
 * takes the next thing out and returns false when nothing is left to take. Every pass runs
 * between two paints, so the row is never seen half fitted.
 */
export const overflows = (el) => el.scrollWidth > el.clientWidth + 1;

export function createFit({ el, reset, shrink, tick }) {
  let running = false, again = false;
  return async function fit() {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        reset();
        await tick();
        for (let guard = 0; guard < 80 && el() && overflows(el()) && shrink(); guard += 1) await tick();
      } while (again);
    } finally { running = false; }
  };
}
