/**
 * One tooltip for the whole app: `v-tip`, registered once in src/renderer.ts.
 *
 * What a tooltip does:
 * - It says what a control is for, why it is off and what turns it on, what it sends or deletes, or
 *   what a mark or a figure means and how it is counted. Never the visible label again.
 * - It names a control that has no name of its own (an icon, a ×), and describes one that has.
 * - It appears after a short hover and at once on keyboard focus, and leaves on Escape, a click,
 *   a resize, when the window loses focus, or when a scroll moves its control. One opened by keyboard
 *   focus follows its control through the scroll that focus causes, and leaves once the control is
 *   out of sight. A scroll elsewhere, such as a chat that follows its answer, leaves it in place.
 * - The pointer can move from the control onto the tooltip, to read or select it, without it leaving.
 * - Its words are also the control's description for assistive technology, at all times: a disabled
 *   control, which takes no focus, still tells a screen reader why it is off.
 * - It never covers its control and stays inside the window, down to 720 px wide.
 * - It is drawn in the top layer, so it shows over a modal dialog or an open popover too.
 * - It replaces a native `title`: one control never shows two tooltips.
 *
 * One element is shared by every control: only one tooltip is ever shown. Plain DOM, no framework:
 * `vTip` wraps it for Vue (`v-tip="{ name, text, badge }"` or a string). Styles: src/assets/guide.css.
 */
const ID = "bz-tip", DELAY = 450, GRACE = 250, GAP = 8, EDGE = 8;
let tip = null, owner = null, timer = 0, leaving = 0, bound = false, ownerAt = null;
let descriptions = null, serial = 0;

/** What a tooltip may say: a name (for an icon-only or truncated control), a sentence, a count. */
export function tipContent(value) {
  if (!value) return null;
  const v = typeof value === "string" ? { text: value } : value;
  const out = { name: String(v.name || "").trim(), text: String(v.text || "").trim(), badge: String(v.badge || "").trim() };
  return out.name || out.text || out.badge ? out : null;
}

const canPop = (node) => typeof node.showPopover === "function";

function element() {
  if (tip?.isConnected) return tip;
  tip = document.createElement("div");
  tip.id = ID; tip.className = "bz-tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
  // A manual popover is drawn in the top layer, above a dialog opened with showModal(), which no z-index reaches.
  if (canPop(tip)) {
    tip.setAttribute("popover", "manual"); tip.hidden = false;
    // Opening a modal dialog closes every popover, this one included: its control is let go with it.
    tip.addEventListener("beforetoggle", (e) => { if (e.newState === "closed" && owner) release(); });
  }
  for (const part of ["name", "text", "badge"]) { const p = document.createElement("span"); p.className = `bz-tip__${part}`; tip.appendChild(p); }
  // Hoverable: the pointer may cross from the control onto the tooltip; it leaves once the pointer leaves both.
  tip.addEventListener("pointerenter", () => clearTimeout(leaving));
  tip.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") leave(); });
  document.body.appendChild(tip);
  return tip;
}

/**
 * Where the tooltip goes: under the control, over it, to its right or to its left, the first that
 * fits in the window, so it never covers what it describes; clamped to the window either way.
 */
export function tipPosition(target, size, viewport) {
  const x = (v) => Math.round(Math.max(EDGE, Math.min(v, viewport.width - EDGE - size.width)));
  const y = (v) => Math.round(Math.max(EDGE, Math.min(v, viewport.height - EDGE - size.height)));
  const width = target.width ?? target.right - target.left, height = target.height ?? target.bottom - target.top;
  const right = target.right ?? target.left + width;
  const midX = target.left + width / 2 - size.width / 2, midY = target.top + height / 2 - size.height / 2;
  if (target.bottom + GAP + size.height <= viewport.height - EDGE) return { top: Math.round(target.bottom + GAP), left: x(midX) };
  if (target.top - GAP - size.height >= EDGE) return { top: Math.round(target.top - GAP - size.height), left: x(midX) };
  if (right + GAP + size.width <= viewport.width - EDGE) return { top: y(midY), left: Math.round(right + GAP) };
  if (target.left - GAP - size.width >= EDGE) return { top: y(midY), left: Math.round(target.left - GAP - size.width) };
  return { top: y(target.bottom + GAP), left: x(midX) };
}

// An icon's ligature (`close`, `delete`) is not a name: a screen reader would read the word of the glyph.
const DECORATION = ".material-symbols-outlined, .material-symbols-rounded, .material-symbols-sharp, .material-icons, svg, [aria-hidden='true']";

/** Whether a control has a name of its own, without the one the tooltip gave it. */
export function hasOwnName(el) {
  const label = el.getAttribute("aria-label");
  if (label?.trim() && label !== el.__bzTipName) return true;
  if (el.getAttribute("aria-labelledby")) return true;
  if (el.labels?.length) return true;
  if (el.tagName === "IMG") return Boolean(el.getAttribute("alt")?.trim());
  if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) return Boolean(el.getAttribute("placeholder")?.trim());
  const copy = el.cloneNode(true);
  for (const node of copy.querySelectorAll(DECORATION)) node.remove();
  return /[\p{L}\p{N}]/u.test(copy.textContent || "");
}

/** A control without a name of its own is named by its tooltip; one with a name keeps it. */
function name(el) {
  const content = tipContent(el.__bzTip);
  const own = hasOwnName(el);
  const label = own ? "" : content?.name || content?.text || "";
  if (label) { el.setAttribute("aria-label", label); el.__bzTipName = label; }
  else if (el.__bzTipName) { if (el.getAttribute("aria-label") === el.__bzTipName) el.removeAttribute("aria-label"); el.__bzTipName = null; }
}

/** The name a control is read by: its aria-label, or its own text without icon ligatures. */
function readName(el) {
  const label = el.getAttribute("aria-label");
  if (label?.trim()) return label.trim();
  const copy = el.cloneNode(true);
  for (const node of copy.querySelectorAll(DECORATION)) node.remove();
  return (copy.textContent || "").replace(/\s+/g, " ").trim();
}

/** What a tooltip adds to a control's name, for assistive technology: its words, without the name it already has. */
export function tipDescription(content, name = "") {
  if (!content) return "";
  return [content.name, content.text, content.badge].filter((part) => part && part !== name).join(" ");
}

// One hidden node per described control holds its words, referenced by aria-describedby. It is there whether
// or not the tooltip shows, so a disabled control, which takes no focus, is still described.
function descriptionRoot() {
  if (descriptions?.isConnected) return descriptions;
  descriptions = document.createElement("div");
  descriptions.id = "bz-tip-descriptions"; descriptions.hidden = true;
  document.body.appendChild(descriptions);
  return descriptions;
}
function describe(el) {
  const words = tipDescription(tipContent(el.__bzTip), readName(el));
  let node = el.__bzTipDesc;
  if (words && !node?.isConnected) {
    node = document.createElement("span"); node.id = `bz-tip-d${++serial}`;
    descriptionRoot().appendChild(node); el.__bzTipDesc = node;
  }
  if (words) node.textContent = words;
  else if (node) { node.remove(); el.__bzTipDesc = node = null; }
  const ids = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter((id) => id && id !== el.__bzTipDescId);
  if (node) ids.push(node.id);
  el.__bzTipDescId = node?.id || null;
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
}
function undescribe(el) {
  el.__bzTipDesc?.remove(); el.__bzTipDesc = null;
  const ids = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter((id) => id && id !== el.__bzTipDescId);
  el.__bzTipDescId = null;
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
}

// A native title would show a second tooltip, unstyled, beside this one.
function dropTitle(el) { if (el.hasAttribute("title")) el.removeAttribute("title"); }

function show(el) {
  const content = tipContent(el.__bzTip);
  if (!content || !el.isConnected) return;
  hide();
  const node = element();
  for (const part of ["name", "text", "badge"]) { const p = node.querySelector(`.bz-tip__${part}`); p.textContent = content[part]; p.hidden = !content[part]; }
  // Shown again each time, so it enters the top layer above whatever opened since.
  if (canPop(node)) { if (node.matches(":popover-open")) node.hidePopover(); node.showPopover(); } else node.hidden = false;
  place(el, node);
  owner = el;
}
function place(el, node) {
  const target = el.getBoundingClientRect();
  ownerAt = { top: target.top, left: target.left };
  const at = tipPosition(target, node.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
  node.style.top = `${at.top}px`; node.style.left = `${at.left}px`;
}
// Whether the control can be seen: not scrolled out of its container or the window, nor covered.
function inSight(el) {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
  const hit = document.elementFromPoint(x, y);
  return Boolean(hit) && (hit === el || el.contains(hit));
}
// A scroll that does not move the control, such as a chat following its answer, leaves the tooltip where it is.
// Moving focus scrolls the page to the control: the tooltip that focus opened follows it; one the pointer opened leaves.
function scrolled() {
  if (!owner || !tip) return;
  const at = owner.getBoundingClientRect();
  if (ownerAt && at.top === ownerAt.top && at.left === ownerAt.left) return;
  if (owner !== document.activeElement || !owner.matches(":focus-visible") || !inSight(owner)) return hide();
  place(owner, tip);
}
function release() {
  owner = null; ownerAt = null;
}
// The pointer left the control or the tooltip: a short grace lets it cross the gap between them.
function leave() {
  clearTimeout(timer); clearTimeout(leaving);
  leaving = setTimeout(hide, GRACE);
}
export function hide() {
  clearTimeout(timer); clearTimeout(leaving);
  if (!owner) return;
  release();
  if (!tip) return;
  if (canPop(tip)) { if (tip.matches(":popover-open")) tip.hidePopover(); } else tip.hidden = true;
}

function once() {
  if (bound) return;
  bound = true;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); }, true);
  document.addEventListener("scroll", scrolled, true);
  document.addEventListener("pointerdown", hide, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
}
const HANDLERS = {
  // Pointer events also reach a disabled button, whose tooltip says why it is off.
  pointerenter(e) {
    if (e.pointerType === "touch") return;
    const el = e.currentTarget; clearTimeout(timer); clearTimeout(leaving);
    if (owner === el) return;
    timer = setTimeout(() => show(el), DELAY);
  },
  pointerleave(e) { if (e.pointerType !== "touch") leave(); },
  // A click also focuses: only focus reached by the keyboard opens the tooltip.
  focus(e) { const el = e.currentTarget; if (el.matches(":focus-visible")) show(el); },
  blur() { hide(); },
};
export function attachTip(el, value) {
  once();
  el.__bzTip = value;
  dropTitle(el);
  name(el);
  describe(el);
  if (el.__bzTipBound) return;
  el.__bzTipBound = true;
  for (const [type, fn] of Object.entries(HANDLERS)) el.addEventListener(type, fn);
}
export function updateTip(el, value) {
  const before = JSON.stringify(tipContent(el.__bzTip)), after = JSON.stringify(tipContent(value));
  el.__bzTip = value;
  dropTitle(el);
  name(el);
  describe(el);
  // A shown tooltip follows its words; a control that re-renders with the same words keeps it still.
  if (owner === el && before !== after) { if (after !== "null") show(el); else hide(); }
}
export function detachTip(el) {
  if (owner === el) hide();
  undescribe(el);
  if (!el.__bzTipBound) return;
  for (const [type, fn] of Object.entries(HANDLERS)) el.removeEventListener(type, fn);
  el.__bzTipBound = false;
}

/** Controls rendered as HTML (v-html, markdown) cannot carry v-tip. Their container passes its
 *  pointerover and focusin here: a control matching the selector gets the tooltip its aria-label
 *  words, the first time it is reached. */
export function tipRendered(event, selector) {
  const el = event.target?.closest?.(selector);
  if (!el || el.__bzTipBound) return;
  attachTip(el, el.getAttribute("aria-label") || "");
  // Pointerenter follows pointerover and reaches the new listener; focus has already passed.
  if (event.type === "focusin") HANDLERS.focus({ currentTarget: el });
}

export const vTip = {
  mounted(el, binding) { attachTip(el, binding.value); },
  updated(el, binding) { updateTip(el, binding.value); },
  unmounted(el) { detachTip(el); },
};
