/**
 * One tooltip for the team screens.
 *
 * A tab says where it leads; its tooltip says what the place is for, in the owner's words, and
 * what a badge on it counts. It appears after a short hover and at once on keyboard focus, leaves
 * on Escape, click or scroll, never covers the control it describes, and is announced through
 * `aria-describedby`. One element is shared by every control: only one tooltip is ever shown.
 *
 * Plain DOM, no framework: `vTip` wraps it for Vue (`v-tip="{ name, text, badge }"` or a string).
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

function element() {
  if (tip?.isConnected) return tip;
  tip = document.createElement("div");
  tip.id = ID; tip.className = "bz-tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
  for (const part of ["name", "text", "badge"]) { const p = document.createElement("span"); p.className = `bz-tip__${part}`; tip.appendChild(p); }
  document.body.appendChild(tip);
  return tip;
}

/** Below the control when there is room, above otherwise; never over it, never off the window. */
export function tipPosition(target, size, viewport) {
  const below = target.bottom + GAP, above = target.top - GAP - size.height;
  const top = below + size.height <= viewport.height - EDGE || above < EDGE ? below : above;
  const centred = target.left + target.width / 2 - size.width / 2;
  return { top: Math.round(top), left: Math.round(Math.max(EDGE, Math.min(centred, viewport.width - EDGE - size.width))) };
}

function show(el) {
  const content = tipContent(el.__bzTip);
  if (!content || !el.isConnected) return;
  hide();
  const node = element();
  for (const part of ["name", "text", "badge"]) { const p = node.querySelector(`.bz-tip__${part}`); p.textContent = content[part]; p.hidden = !content[part]; }
  node.hidden = false;
  const at = tipPosition(el.getBoundingClientRect(), node.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
  node.style.top = `${at.top}px`; node.style.left = `${at.left}px`;
  owner = el;
  el.__bzTipDescribed = el.getAttribute("aria-describedby");
  el.setAttribute("aria-describedby", [el.__bzTipDescribed, ID].filter(Boolean).join(" "));
}
export function hide() {
  clearTimeout(timer);
  if (!owner) return;
  if (owner.__bzTipDescribed) owner.setAttribute("aria-describedby", owner.__bzTipDescribed); else owner.removeAttribute("aria-describedby");
  owner = null;
  if (tip) tip.hidden = true;
}

function once() {
  if (bound) return;
  bound = true;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); }, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("pointerdown", hide, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
}
const HANDLERS = {
  mouseenter(e) { const el = e.currentTarget; clearTimeout(timer); timer = setTimeout(() => show(el), DELAY); },
  mouseleave() { hide(); },
  // A click also focuses: only focus reached by the keyboard opens the tooltip.
  focus(e) { const el = e.currentTarget; if (el.matches(":focus-visible")) show(el); },
  blur() { hide(); },
};
export function attachTip(el, value) {
  once();
  el.__bzTip = value;
  if (el.__bzTipBound) return;
  el.__bzTipBound = true;
  for (const [type, fn] of Object.entries(HANDLERS)) el.addEventListener(type, fn);
}
export function detachTip(el) {
  if (owner === el) hide();
  if (!el.__bzTipBound) return;
  for (const [type, fn] of Object.entries(HANDLERS)) el.removeEventListener(type, fn);
  el.__bzTipBound = false;
}

export const vTip = {
  mounted(el, binding) { attachTip(el, binding.value); },
  updated(el, binding) { el.__bzTip = binding.value; },
  unmounted(el) { detachTip(el); },
};
