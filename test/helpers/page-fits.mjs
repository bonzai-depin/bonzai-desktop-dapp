// What widens a page past its window, named, and read once the page's fonts are in (review 67).
//
// The icon font is one file of 3.8 MB. When a batch of screen files asks the server for it at once, it arrives
// seconds after the page is drawn, and until then an icon is its ligature word ("chevron_right"), as wide as a
// phrase, spilling out of its 24 px box: for that while the page is wider than its window. Two checks that read
// `scrollWidth <= innerWidth` at that instant failed in a batch and passed alone. So the fonts are waited for first
// (bounded: a font that never arrives is named, fonts-loaded.mjs), and a page that is still too wide says what
// widens it instead of "false".
import { waitForFonts } from './fonts-loaded.mjs';

/**
 * [] when the page fits its window, to `slack` px. Otherwise the page's width beside its window's, the fonts that
 * failed to load, and the innermost things that reach past the window, each with the path to it.
 */
export async function widening(page, { slack = 0, limit = 20000 } = {}) {
  await waitForFonts(page, limit);
  return page.evaluate((slack) => {
    const root = document.documentElement, edge = innerWidth + slack;
    if (root.scrollWidth <= edge) return [];
    const name = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '');
    const path = (el) => { const names = []; for (let at = el; at && at !== document.body && names.length < 4; at = at.parentElement) names.unshift(name(at)); return names.join(' > '); };
    // An element reaches as far as its box, or as far as what spills out of it when nothing clips it.
    const reach = (el) => { const box = el.getBoundingClientRect(); return box.width && box.height ? Math.max(box.right, getComputedStyle(el).overflowX === 'visible' ? box.left + el.scrollWidth : 0) : 0; };
    const past = [...document.body.querySelectorAll('*')].map((el) => [el, reach(el)]).filter(([, right]) => right > edge + 0.5);
    const innermost = past.filter(([el]) => !past.some(([other]) => other !== el && el.contains(other)));
    const failed = [...document.fonts].filter((font) => font.status === 'error').map((font) => font.family);
    return [
      `the page is ${root.scrollWidth} px wide in a window of ${innerWidth} px`,
      ...(failed.length ? [`fonts that did not load: ${failed.join(', ')}`] : []),
      ...innermost.slice(0, 6).map(([el, right]) => `${path(el)} reaches ${Math.round(right)} px: "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60)}"`),
    ];
  }, slack);
}
