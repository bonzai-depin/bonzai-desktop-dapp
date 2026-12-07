import test from "node:test";
import assert from "node:assert/strict";

// A figure of the brief rolls to its value so a change is seen. A screen reader must not read every
// step of the roll: it reads the number the figure ends on, and the roll lasts the app's slow motion.
function fakeElement(token) {
  const make = (tag) => ({ tag, children: [], attrs: {}, parentNode: null, className: "", _text: "",
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text; },
    set textContent(v) { for (const c of this.children) c.parentNode = null; this.children = []; this._text = String(v); },
  });
  const el = make("b");
  el.ownerDocument = { createElement: make };
  el.token = token;
  return el;
}

test("a rolling figure gives assistive technology only its final value, and rolls for the slow motion token", async () => {
  const frames = [];
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.getComputedStyle = (el) => ({ getPropertyValue: (name) => (name === "--bz-dur-slow" ? el.token : "") });
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  globalThis.cancelAnimationFrame = () => {};
  let now = 0;
  globalThis.performance = { now: () => now };
  const { vCount, rollDuration } = await import("../src/services/company/countUp.js");
  assert.equal(rollDuration(fakeElement("420ms")), 420);
  assert.equal(rollDuration(fakeElement("0.6s")), 600);
  assert.equal(rollDuration(fakeElement("")), 420, "without the token the roll keeps the app's slow duration");

  const el = fakeElement("400ms");
  vCount.mounted(el, { value: 12 });
  const [shown, said] = el.children;
  assert.equal(shown.attrs["aria-hidden"], "true", "the rolling digits are hidden from assistive technology");
  assert.equal(said.className, "bz-visually-hidden");
  assert.equal(said.textContent, "12", "assistive technology reads the final value from the first frame");
  now = 200; frames.shift()(now);
  assert.ok(Number(shown.textContent) > 0 && Number(shown.textContent) < 12, "half way, the digits are between");
  assert.equal(said.textContent, "12");
  now = 400; frames.shift()(now);
  assert.equal(el.children.length, 0, "once still, the figure is one plain number again");
  assert.equal(el.textContent, "12");

  globalThis.matchMedia = () => ({ matches: true });
  const still = fakeElement("400ms");
  vCount.mounted(still, { value: 7 });
  assert.equal(still.textContent, "7", "with reduced motion the number is written at once");
  assert.equal(still.children.length, 0);
});
