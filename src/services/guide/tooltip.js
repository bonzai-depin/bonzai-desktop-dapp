/**
 * One tooltip for the whole app: `v-tip`, registered once in src/renderer.ts.
 *
 * What a tooltip does:
 * - It says what a control is for, why it is off and what turns it on, what it sends or deletes, or
 *   what a mark or a figure means and how it is counted. Never the visible label again.
 * - It names a control that has no name of its own (an icon, a ×), and describes one that has.
 * - It appears after a short hover and at once on keyboard focus, and leaves on Escape, a click,
 *   a scroll, a resize or when the window loses focus. One opened by keyboard focus follows its
 *   control through the scroll that focus causes, and leaves once the control is out of sight.
 * - It never covers its control and stays inside the window, down to 720 px wide.
 * - It is drawn in the top layer, so it shows over a modal dialog or an open popover too.
 * - It replaces a native `title`: one control never shows two tooltips.
 *
 * One element is shared by every control: only one tooltip is ever shown. Plain DOM, no framework:
 * `vTip` wraps it for Vue (`v-tip="{ name, text, badge }"` or a string). Styles: src/assets/guide.css.
 */
const ID = "bz-tip", DELAY = 450, GAP = 8, EDGE = 8;
let tip = null, owner = null, timer = 0, bound = false;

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
  // A tooltip that only says the control's name adds nothing to it: describing it would read it twice.
  const said = !content.badge && !(content.name && content.text) ? content.name || content.text : "";
  const onlyName = Boolean(said) && (el.__bzTipName === said || (el.getAttribute("aria-label") || "").trim() === said);
  el.__bzTipDescribed = el.getAttribute("aria-describedby");
  if (!onlyName) el.setAttribute("aria-describedby", [el.__bzTipDescribed, ID].filter(Boolean).join(" "));
}
function place(el, node) {
  const at = tipPosition(el.getBoundingClientRect(), node.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
  node.style.top = `${at.top}px`; node.style.left = `${at.left}px`;
}
// Whether the control can be seen: not scrolled out of its container or the window, nor covered.
function inSight(el) {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
  const hit = document.elementFromPoint(x, y);
  return Boolean(hit) && (hit === el || el.contains(hit));
}
// Moving focus scrolls the page to the control: the tooltip that focus opened follows it.
function scrolled() {
  if (!owner) return;
  if (owner !== document.activeElement || !owner.matches(":focus-visible") || !tip || !inSight(owner)) return hide();
  place(owner, tip);
}
function release() {
  if (owner.__bzTipDescribed) owner.setAttribute("aria-describedby", owner.__bzTipDescribed); else owner.removeAttribute("aria-describedby");
  owner = null;
}
export function hide() {
  clearTimeout(timer);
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
  pointerenter(e) { if (e.pointerType === "touch") return; const el = e.currentTarget; clearTimeout(timer); timer = setTimeout(() => show(el), DELAY); },
  pointerleave() { hide(); },
  // A click also focuses: only focus reached by the keyboard opens the tooltip.
  focus(e) { const el = e.currentTarget; if (el.matches(":focus-visible")) show(el); },
  blur() { hide(); },
};
export function attachTip(el, value) {
  once();
  el.__bzTip = value;
  dropTitle(el);
  name(el);
  if (el.__bzTipBound) return;
  el.__bzTipBound = true;
  for (const [type, fn] of Object.entries(HANDLERS)) el.addEventListener(type, fn);
}
export function updateTip(el, value) {
  const before = JSON.stringify(tipContent(el.__bzTip)), after = JSON.stringify(tipContent(value));
  el.__bzTip = value;
  dropTitle(el);
  name(el);
  // A shown tooltip follows its words; a control that re-renders with the same words keeps it still.
  if (owner === el && before !== after) { if (after !== "null") show(el); else hide(); }
}
export function detachTip(el) {
  if (owner === el) hide();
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
