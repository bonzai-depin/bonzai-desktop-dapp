import { dateIn, skippedClock } from '../../src/shared/proposalDay.js';
// A zone as an owner reads it (review 64, D1): the time of a place, in the app's language, never the identifier
// programs keep ("America/Martinique"), which reads as a path and was cut at its stroke in a narrow column. The name
// is Intl's generic long name, and engines word it by their own data ("heure de l’Atlantique", "heure normale de
// l’Atlantique"): a screen test reads it from the browser that draws the page, and holds it to the words that make it
// that place's time.
export const PLACE_WORDS = {
  fr: { 'America/Martinique': /^heure (normale )?de l[’']Atlantique$/, 'Europe/Paris': /^heure (normale )?d[’']Europe centrale$/, 'Pacific/Auckland': /^heure (normale )?de la Nouvelle-Zélande$/, 'America/St_Johns': /^heure (normale )?de Terre-Neuve$/ },
  en: { 'America/Martinique': /^Atlantic (Standard )?Time$/, 'Europe/Paris': /^Central European (Standard )?Time$/, 'Pacific/Auckland': /^New Zealand (Standard )?Time$/, 'America/St_Johns': /^Newfoundland (Standard )?Time$/ },
};
/** The zones the tests use, each as this page's engine names it in a language, and checked to be that place. */
export async function placesOf(page, locale = 'fr') {
  const zones = Object.keys(PLACE_WORDS[locale]);
  const names = await page.evaluate(([zones, locale]) => zones.map((zone) => new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((part) => part.type === 'timeZoneName').value), [zones, locale]);
  zones.forEach((zone, i) => { if (!PLACE_WORDS[locale][zone].test(names[i])) throw new Error(`${zone} is named "${names[i]}" in ${locale}: not the place expected`); });
  return Object.fromEntries(zones.map((zone, i) => [zone, names[i]]));
}
/**
 * What a program calls a zone: a capitalised word, a stroke, a capital ("America/Martinique", "Europe/Paris").
 * No screen says one (review 65): not a line, not a field's name, not a tip.
 */
export const ZONE_ID = /[A-Z][a-z]+\/[A-Z]/;
// What a control is called besides its text: read aloud, shown on hover, or shown while it is empty.
const SAID = ['aria-label', 'title', 'placeholder', 'alt'];
// Run in the page: the identifiers in what a node and everything under it say, each with where it stands.
const identifiersUnder = ([source, said, root]) => {
  const id = new RegExp(`${source}[\\w/+-]*`, 'g'), found = [];
  const tell = (text, where) => { for (const hit of String(text || '').match(id) || []) found.push(`${hit} (${where})`); };
  const named = (el) => `<${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : ''}>`;
  const from = root || document.documentElement;
  if (from.nodeType === 3) { const parent = from.parentElement; if (parent && !parent.closest('script, style, template, noscript')) tell(from.data, `text of ${named(parent)}`); return found; }
  if (from.nodeType !== 1) return found;
  for (const el of [from, ...from.querySelectorAll('*')]) for (const name of said) if (el.hasAttribute(name)) tell(el.getAttribute(name), `${name} of ${named(el)}`);
  const walker = document.createTreeWalker(from, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest('script, style, template, noscript')) tell(node.data, `text of ${named(node.parentElement)}`);
  return found;
};
/** The zone identifiers the page says at this moment, in its text (a tip's hidden words included) and its controls' names. */
export const zoneIdsSaid = (page) => page.evaluate(identifiersUnder, [ZONE_ID.source, SAID, null]);
/**
 * Watches a page from its first document on: whatever it comes to say, at any moment of a test, an identifier among
 * it is added to `errors`, the list a screen test already holds empty. Call it before the page's first address.
 */
export async function watchZoneIds(page, errors) {
  const told = new Set();
  await page.exposeFunction('__zoneIdsSaid', (found) => { for (const one of found) if (!told.has(one)) { told.add(one); errors.push(`a zone said by its identifier: ${one}`); } });
  await page.addInitScript(([under, source, said]) => {
    const read = new Function('given', `return (${under})(given)`);
    const report = (root) => { const found = read([source, said, root]); if (found.length) window.__zoneIdsSaid(found); };
    new MutationObserver((records) => { for (const record of records) { if (record.type === 'childList') record.addedNodes.forEach(report); else report(record.target); } })
      .observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: said });
  }, [identifiersUnder.toString(), ZONE_ID.source, SAID]);
}
/** A text as it is matched inside a regular expression. */
export const literal = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * The words of an element's text that are cut across two lines. A name wraps between its words (after a space, or
 * after the hyphen of a compound): a word drawn in two pieces was cut.
 */
export const cutWords = (locator) => locator.evaluate((el) => {
  const cut = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (const word of node.textContent.matchAll(/[^\s-]+-?/g)) {
      const range = document.createRange();
      range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) cut.push(word[0]);
    }
  return cut;
});

/**
 * The next night a zone's clock skips `time`, looked for one calendar day at a time, within the year a visit can be
 * set in. Stepping 24 hours at a time from now misses the very day the clock goes forward whenever now is in that
 * day's last hour there: a day later it is already past midnight on the day after. The tests that stepped so failed
 * every evening from 23:00 to midnight in Paris, and passed the rest of the day.
 */
export function nextSkipped(zone, time = '02:30', now = Date.now()) {
  const [year, month, day] = dateIn(now, zone).split('-').map(Number);
  for (let n = 1; n <= 366; n++) {
    const gap = skippedClock(`${new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10)}T${time}`, zone);
    if (gap) return gap;
  }
  return null;
}
