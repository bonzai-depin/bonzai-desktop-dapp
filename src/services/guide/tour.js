/**
 * Guided tours of every view of the app.
 *
 * A tour walks a person through the screen they are on: it spotlights real elements (found by
 * their `data-tour` attribute), one at a time, beside a small card that says what each is for.
 *
 * What it guarantees:
 * - It never points at nothing. A step whose element is absent (an empty state, an option that
 *   is off) is skipped; when no step has its element, one centred card says what the view is for.
 * - The total it states never changes during a run. While a step that opens something is still
 *   ahead, what lies behind it cannot be counted, so the card gives the step number alone.
 * - It never covers what it shows, and follows the element through resize and scroll.
 * - A step may ask the person to click the highlighted control, and goes on when they have.
 *   Only navigation is ever asked for; "Next" always passes the step, by doing that click itself.
 * - Nothing else on the page can be clicked while it runs, so a tour cannot write, send or delete.
 * - Escape closes it; focus goes to the card and returns to where it was.
 * - It is drawn in the top layer, and never runs across an open modal: it does not start while
 *   one is open, and ends when one opens.
 *
 * Plain DOM, no framework, no network. Styles: src/assets/guide.css (`.bz-tour*`).
 */
const GAP = 12, EDGE = 12, PAD = 6, WAIT_MS = 700;

const find = (target, root) => {
  if (!target) return null;
  for (const el of root.querySelectorAll(`[data-tour="${CSS.escape(target)}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
};

/**
 * Where the card goes beside its target: under it, over it, to its right or its left, the first
 * that fits in the window; clamped to the window. With no target, the middle of the window.
 * When nothing fits beside the target (a target as large as the window), the card takes the
 * bottom edge of the window: the target is then wider than what it hides.
 */
export function cardPosition(target, card, viewport) {
  const clampX = (x) => Math.round(Math.max(EDGE, Math.min(x, viewport.width - EDGE - card.width)));
  const clampY = (y) => Math.round(Math.max(EDGE, Math.min(y, viewport.height - EDGE - card.height)));
  if (!target) return { left: clampX((viewport.width - card.width) / 2), top: clampY((viewport.height - card.height) / 2), side: "centre" };
  const midX = target.left + target.width / 2 - card.width / 2, midY = target.top + target.height / 2 - card.height / 2;
  const sides = [
    ["below", target.bottom + GAP + card.height <= viewport.height - EDGE, () => ({ left: clampX(midX), top: target.bottom + GAP })],
    ["above", target.top - GAP - card.height >= EDGE, () => ({ left: clampX(midX), top: target.top - GAP - card.height })],
    ["right", target.right + GAP + card.width <= viewport.width - EDGE, () => ({ left: target.right + GAP, top: clampY(midY) })],
    ["left", target.left - GAP - card.width >= EDGE, () => ({ left: target.left - GAP - card.width, top: clampY(midY) })],
  ];
  const fit = sides.find(([, ok]) => ok);
  // Clamped in every case: an element scrolled out of the window never takes the card with it.
  if (fit) { const at = fit[2](); return { left: clampX(at.left), top: clampY(at.top), side: fit[0] }; }
  return { left: clampX(midX), top: clampY(viewport.height), side: "edge" };
}

/**
 * The window opened on an element: the element and a margin, kept inside the page. An element
 * taller than what the card leaves free is lit from its top only, over the height that still
 * leaves the card its place under it: the card never sits on what is lit.
 */
export function spotlight(target, card, viewport) {
  const top = Math.max(0, target.top - PAD), full = Math.min(viewport.height, target.bottom + PAD);
  // The lowest the window may reach for the card to stand under it.
  const limit = viewport.height - EDGE - card.height - GAP;
  const noRoomAbove = top - GAP - card.height < EDGE;
  return {
    left: Math.max(0, target.left - PAD), top, right: Math.min(viewport.width, target.right + PAD),
    bottom: full > limit && noRoomAbove ? Math.max(top + 40, limit) : full,
  };
}

/**
 * Whether a modal is open: a dialog opened with showModal(), or an element that says it is modal.
 * A tour run across one could neither show what is under it nor take a click inside it.
 */
export function modalOpen(doc = document) {
  if (doc.querySelector("dialog:modal")) return true;
  return [...doc.querySelectorAll('[aria-modal="true"]')].some((el) => el.getClientRects().length > 0);
}

/** The steps of a tour whose elements are on the page now. */
export function presentSteps(tour, root = document) {
  return (tour?.steps || []).filter((step) => find(step.target, root));
}

/**
 * Starts a tour. `tour`: { id, title, intro, steps: [{ target, title, text, click }] } with texts
 * already in the person's language. `labels`: previous, next, done, close, step ("{n} / {total}"),
 * stepOnly ("{n}", used while the total is not known yet), click (the hint of a step that asks
 * for a click). Returns { close() }.
 * `onEnd({ completed, reached })` is called once, however the tour ends: `reached` is the furthest
 * step number the person saw. With a modal open, the tour does not start: `onEnd` is called at once
 * with `refused: true`.
 */
export function startTour(tour, { labels = {}, onEnd, root = document } = {}) {
  const doc = root.ownerDocument || root, win = doc.defaultView;
  if (modalOpen(doc)) { onEnd?.({ completed: false, reached: 0, refused: true }); return { close() {}, refused: true }; }
  const launcher = doc.activeElement;
  const reduced = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const steps = tour.steps || [];
  let index = -1, shown = 0, reached = 0, current = null, ended = false, frame = 0, waiting = 0, stated = 0;

  const layer = doc.createElement("div");
  layer.className = "bz-tour";
  // A manual popover is drawn in the top layer, above every z-index of the page.
  const pops = typeof layer.showPopover === "function";
  if (pops) layer.setAttribute("popover", "manual");
  layer.innerHTML = `<div class="bz-tour__shade" data-part="shade"></div><div class="bz-tour__block" data-part="block"></div><div class="bz-tour__ring" data-part="ring"></div>
<section class="bz-tour__card" role="dialog" aria-modal="false" tabindex="-1" aria-labelledby="bz-tour-title" aria-describedby="bz-tour-text">
<header><p class="bz-tour__count" data-part="count"></p><button type="button" class="bz-tour__close" data-part="close"><span aria-hidden="true">×</span></button></header>
<h2 id="bz-tour-title" class="bz-tour__title" data-part="title"></h2><p id="bz-tour-text" class="bz-tour__text" data-part="text"></p><p class="bz-tour__hint" data-part="hint"></p>
<footer><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" data-part="previous"></button><button type="button" class="bz-btn bz-btn--primary bz-btn--sm" data-part="next"></button></footer></section>`;
  const part = (name) => layer.querySelector(`[data-part="${name}"]`);
  const card = layer.querySelector(".bz-tour__card");
  part("close").setAttribute("aria-label", labels.close || "Close");
  part("previous").textContent = labels.previous || "Previous";

  // Steps still ahead whose element is there now: what the count promises.
  const ahead = (from) => steps.slice(from).filter((s) => find(s.target, root)).length;
  // A step that asks for a click opens something: what lies behind it cannot be counted before.
  const opensMore = (from) => steps.slice(from, steps.length - 1).some((s) => s.click && find(s.target, root));
  const nextPresent = (from, dir = 1) => { for (let i = from; i >= 0 && i < steps.length; i += dir) if (find(steps[i].target, root)) return i; return -1; };

  function place() {
    frame = 0;
    if (ended) return;
    const target = current && current.isConnected ? current.getBoundingClientRect() : null;
    const view = { width: win.innerWidth, height: win.innerHeight };
    const size = card.getBoundingClientRect();
    const hole = target ? spotlight(target, size, view) : null;
    const shade = part("shade"), ring = part("ring"), block = part("block");
    if (hole) {
      // Everything is shaded and takes no click, except a window on the element being shown.
      shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${hole.left}px ${hole.top}px, ${hole.left}px ${hole.bottom}px, ${hole.right}px ${hole.bottom}px, ${hole.right}px ${hole.top}px, ${hole.left}px ${hole.top}px)`;
      Object.assign(ring.style, { display: "block", left: `${hole.left}px`, top: `${hole.top}px`, width: `${hole.right - hole.left}px`, height: `${hole.bottom - hole.top}px` });
      // The window lets a click through only when the step asks for one.
      Object.assign(block.style, { display: steps[index]?.click ? "none" : "block", left: `${hole.left}px`, top: `${hole.top}px`, width: `${hole.right - hole.left}px`, height: `${hole.bottom - hole.top}px` });
    } else { shade.style.clipPath = ""; ring.style.display = "none"; block.style.display = "none"; }
    const at = cardPosition(hole ? { ...hole, width: hole.right - hole.left, height: hole.bottom - hole.top } : null, size, view);
    card.style.left = `${at.left}px`; card.style.top = `${at.top}px`; card.dataset.side = at.side;
  }
  const follow = () => { if (!frame) frame = win.requestAnimationFrame(place); };
  // A window that changes size moves the page under the tour: the element is brought back.
  const reveal = () => {
    const box = current?.isConnected ? current.getBoundingClientRect() : null;
    if (box && (box.top < 0 || box.bottom > win.innerHeight) && box.height <= win.innerHeight * 0.5) current.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    follow();
  };

  function render(title, text, { hint = "", n, total, last }) {
    part("title").textContent = title; part("text").textContent = text;
    part("hint").textContent = hint; part("hint").hidden = !hint;
    // The total a person reads never changes: it is stated once it is known, not before.
    part("count").textContent = total > 1 ? (labels.step || "{n} / {total}").replace("{n}", n).replace("{total}", total)
      : total ? "" : (labels.stepOnly || "{n}").replace("{n}", n);
    part("previous").hidden = n <= 1;
    part("next").textContent = last ? labels.done || "Done" : labels.next || "Next";
  }
  function show(i) {
    current?.removeEventListener("click", clicked);
    index = i; shown += 1; reached = Math.max(reached, shown);
    const step = steps[i];
    current = find(step.target, root);
    const reach = shown + ahead(i + 1);
    if (!stated && !opensMore(i)) stated = reach;
    render(step.title, step.text, { hint: step.click ? labels.click || "" : "", n: shown, total: stated ? Math.max(stated, shown) : 0, last: reach === shown });
    if (step.click) current.addEventListener("click", clicked);
    // A tall element is shown from its top; anything else in the middle of the window.
    const tall = current.getBoundingClientRect().height > win.innerHeight * 0.5;
    current.scrollIntoView({ block: tall ? "start" : "center", inline: "nearest", behavior: reduced ? "auto" : "smooth" });
    place();
    card.focus({ preventScroll: true });
  }
  function intro() {
    index = -1; current = null; shown = 1; reached = Math.max(reached, 1);
    render(tour.title || "", tour.intro || "", { n: 1, total: 1, last: true });
    place();
    card.focus({ preventScroll: true });
  }

  // After a click that changes the screen, the next element may take a moment to appear.
  function advance(from) {
    win.clearTimeout(waiting);
    const started = Date.now();
    const attempt = () => {
      if (ended) return;
      const next = nextPresent(from);
      if (next >= 0) return show(next);
      if (Date.now() - started < WAIT_MS && from < steps.length) { waiting = win.setTimeout(attempt, 60); return; }
      end(true);
    };
    attempt();
  }
  function clicked() { current?.removeEventListener("click", clicked); win.setTimeout(() => advance(index + 1), 0); }
  function next() {
    if (index < 0) return end(true);
    const step = steps[index];
    // "Next" always passes the step: a step that asks for a click gets it, since it only navigates.
    if (step.click && current?.isConnected) { current.click(); return; }
    const following = nextPresent(index + 1);
    if (following < 0) return end(true);
    show(following);
  }
  function previous() {
    const before = nextPresent(index - 1, -1);
    if (before < 0) return;
    shown = Math.max(0, shown - 2);
    show(before);
  }

  function keys(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); return; }
    if (e.key !== "Tab") return;
    // Focus stays in the card: the page behind takes no key either.
    const focusable = [...card.querySelectorAll("button:not([hidden])")];
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (!card.contains(doc.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function end(completed) {
    if (ended) return;
    ended = true;
    win.clearTimeout(waiting);
    if (frame) win.cancelAnimationFrame(frame);
    current?.removeEventListener("click", clicked);
    doc.removeEventListener("keydown", keys, true);
    win.removeEventListener("resize", reveal);
    doc.removeEventListener("scroll", follow, true);
    observer?.disconnect();
    modals.disconnect();
    if (pops && layer.matches(":popover-open")) layer.hidePopover();
    layer.remove();
    if (launcher?.isConnected) launcher.focus?.({ preventScroll: true });
    onEnd?.({ completed, reached });
  }

  part("close").addEventListener("click", () => end(false));
  part("next").addEventListener("click", next);
  part("previous").addEventListener("click", previous);
  doc.addEventListener("keydown", keys, true);
  win.addEventListener("resize", reveal);
  doc.addEventListener("scroll", follow, true);
  const observer = win.ResizeObserver ? new win.ResizeObserver(follow) : null;
  observer?.observe(doc.documentElement);
  // A modal that opens during the tour ends it: the tour never runs across one.
  const modals = new win.MutationObserver(() => { if (!ended && modalOpen(doc)) end(false); });
  modals.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "aria-modal"] });
  if (pops) layer.addEventListener("beforetoggle", (e) => { if (e.newState === "closed" && !ended) end(false); });
  doc.body.appendChild(layer);
  if (pops) layer.showPopover();

  const first = nextPresent(0);
  if (first >= 0) show(first); else intro();
  return { close: () => end(false) };
}
