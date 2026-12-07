// The owner is never lost: every view a team can show says what it is for and has a tour, and a
// tour can only point at elements that exist and only ask for navigation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { workspaceViews, maintenanceViews, workspaceNavigation } from "../src/services/company/workspaceNavigation.js";
import { VIEW_DESCRIPTIONS } from "../src/services/company/guide/viewGuide.js";
import { VIEW_TOURS, NAVIGATION_TOUR_ID, tourOf, tourKey, teamTours, localizedTour, tourLabels } from "../src/services/company/guide/tours/index.js";
import { cardPosition, spotlight } from "../src/services/company/guide/tour.js";
import { tipPosition, tipContent } from "../src/services/company/guide/tooltip.js";
import { createFit } from "../src/services/company/guide/fitRow.js";
import { TOUR_STATES, isPostponed } from "../src/services/company/guide/tourMemory.js";
import { createTourMemory } from "../src/services/guide/tourMemory.js";
import { operationText } from "../src/i18n/operations.js";

const vueFiles = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? vueFiles(path) : name.endsWith(".vue") ? [path] : []; });
const templates = vueFiles("src/components").map((path) => readFileSync(path, "utf8")).join("\n");
// Anchors written in a template: fixed names, and names built per item of a list ("view-" + key).
const fixed = new Set([...templates.matchAll(/[^:]data-tour="([a-z0-9-]+)"/g)].map((m) => m[1]));
const built = [...templates.matchAll(/:data-tour="[`']([a-z0-9-]+-)(?:\$\{|['`]\s*\+)/g)].map((m) => m[1]);
const anchored = (target) => fixed.has(target) || built.some((prefix) => target.startsWith(prefix) && target.length > prefix.length);
const everyTour = [tourOf(NAVIGATION_TOUR_ID), ...Object.keys(VIEW_TOURS).map((id) => tourOf(id, { label: id }))];

test("every view a team can show has a description and a tour", () => {
  for (const view of [...workspaceViews, ...maintenanceViews]) {
    assert.ok(VIEW_DESCRIPTIONS[view.key], `"${view.key}" does not say what it is for`);
    assert.ok(VIEW_TOURS[view.key]?.steps?.length, `"${view.key}" has no guided tour`);
  }
  for (const id of ["market", "domain"]) assert.ok(VIEW_TOURS[id]?.steps?.length, `"${id}" has no guided tour`);
});

test("a tour has three to six steps, each with a title and a sentence short enough to read on a card", () => {
  for (const tour of everyTour) {
    assert.ok(tour.title !== undefined && tour.intro, `${tour.id}: a tour with none of its elements on screen still says what the view is for`);
    // The navigation tour has one step more, shown only when the window is too narrow for every tab.
    assert.ok(tour.steps.length >= 3 && tour.steps.length <= (tour.id === NAVIGATION_TOUR_ID ? 7 : 6), `${tour.id} has ${tour.steps.length} steps`);
    for (const step of tour.steps) {
      assert.ok(step.title && step.title.length <= 40, `${tour.id}/${step.target}: title "${step.title}"`);
      assert.ok(step.text && step.text.length <= 200, `${tour.id}/${step.target}: text of ${step.text?.length} characters`);
    }
  }
});

test("every step points at an element that exists in a component: renaming one cannot silently break a tour", () => {
  for (const tour of everyTour) for (const step of tour.steps) assert.ok(anchored(step.target), `${tour.id}: no element carries data-tour="${step.target}"`);
});

test("a tour only ever asks for navigation: a click step is a tab, a sub-tab or a panel opener", () => {
  const navigation = /^(view-[a-z-]+|inbox-(queue|files)|[a-z-]+-tab-[a-z0-9-]+|[a-z-]+-open-[a-z0-9-]+)$/;
  for (const tour of everyTour) for (const step of tour.steps.filter((s) => s.click)) assert.match(step.target, navigation, `${tour.id}: "${step.target}" is asked to be clicked`);
});

test("each team type is offered the navigation tour first, then one tour per view it shows", () => {
  for (const channels of [[{ view: "gmao" }], [{ view: "studio" }], [{ key: "purchasing-room", view: "purchasing" }], [{ view: "grants" }], [{ view: "tenders" }], [{ key: "pipeline", view: "sales" }], [{ key: "support", view: "issues", label: "Support", icon: "support_agent" }], []]) {
    const views = workspaceNavigation(channels), tours = teamTours(views);
    assert.equal(tours[0].id, NAVIGATION_TOUR_ID);
    assert.equal(new Set(tours.map((t) => t.id)).size, tours.length);
    for (const view of views) assert.ok(tours.some((t) => t.view?.key === view.key || t.id === tourKey(view)), `no tour for "${view.key}"`);
  }
});

test("tours, descriptions and the engine's buttons are written in the seven languages", () => {
  const sources = new Set([...Object.values(VIEW_DESCRIPTIONS), ...everyTour.flatMap((t) => [t.intro, ...t.steps.flatMap((s) => [s.title, s.text])])]);
  for (const key of ["previous", "next", "done", "close", "step", "click"]) assert.ok(tourLabels("fr")[key]);
  // Read as the app reads them. A word that is the same in two languages is named here, so a
  // sentence left in French cannot pass for one.
  const same = { en: ["Clients", "Stock"], es: ["Stock"] };
  const missing = [];
  for (const source of sources) {
    for (const locale of ["en", "zh", "ko", "ja", "es", "ru"]) {
      const text = operationText(source, locale);
      if (!text || (text === source && !same[locale]?.includes(source))) missing.push(`${locale}: ${source}`);
      else if (!["en", "es"].includes(locale) && text === operationText(source, "en")) missing.push(`${locale}: ${source}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.notEqual(localizedTour(tourOf(NAVIGATION_TOUR_ID), "en").steps[0].title, tourOf(NAVIGATION_TOUR_ID).steps[0].title);
});

test("the card stands beside what it shows, inside the window, and in the middle when it shows nothing", () => {
  const view = { width: 1000, height: 700 }, card = { width: 340, height: 160 };
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  assert.deepEqual(cardPosition(rect(100, 100, 200, 40), card, view), { left: 30, top: 152, side: "below" });
  assert.equal(cardPosition(rect(100, 600, 200, 60), card, view).side, "above");
  assert.equal(cardPosition(rect(0, 0, 500, 700), card, view).side, "right");
  assert.equal(cardPosition(rect(500, 0, 500, 700), card, view).side, "left");
  assert.deepEqual(cardPosition(null, card, view), { left: 330, top: 270, side: "centre" });
  for (const target of [rect(980, 10, 20, 20), rect(0, 680, 20, 20), rect(0, 0, 1000, 700)]) {
    const at = cardPosition(target, card, view);
    assert.ok(at.left >= 0 && at.top >= 0 && at.left + card.width <= view.width && at.top + card.height <= view.height, JSON.stringify(at));
  }
});

test("an element taller than the window is lit from its top, and the card stands under what is lit", () => {
  const view = { width: 1000, height: 700 }, card = { width: 340, height: 160 };
  const tall = { left: 20, top: 100, right: 980, bottom: 2400, width: 960, height: 2300 };
  const hole = spotlight(tall, card, view);
  assert.deepEqual([hole.top, hole.bottom], [94, 516]);
  const at = cardPosition({ ...hole, width: hole.right - hole.left, height: hole.bottom - hole.top }, card, view);
  assert.equal(at.side, "below");
  assert.ok(at.top >= hole.bottom && at.top + card.height <= view.height);
  // An ordinary element is lit whole.
  assert.deepEqual(spotlight({ left: 20, top: 100, right: 220, bottom: 140 }, card, view), { left: 14, top: 94, right: 226, bottom: 146 });
});

test("a tooltip goes under its control, or over it when there is no room below", () => {
  const view = { width: 800, height: 600 }, size = { width: 200, height: 60 };
  assert.deepEqual(tipPosition({ left: 100, top: 10, width: 80, height: 30, bottom: 40 }, size, view), { top: 48, left: 40 });
  assert.equal(tipPosition({ left: 100, top: 560, width: 80, height: 30, bottom: 590 }, size, view).top, 492);
  assert.equal(tipPosition({ left: 780, top: 10, width: 20, height: 30, bottom: 40 }, size, view).left, 592);
  // A control as tall as the window has no room above or below: the tooltip goes beside it, never over it.
  assert.deepEqual(tipPosition({ left: 8, top: 8, width: 120, height: 584, right: 128, bottom: 592 }, size, view), { top: 270, left: 136 });
  assert.deepEqual(tipPosition({ left: 672, top: 8, width: 120, height: 584, right: 792, bottom: 592 }, size, view), { top: 270, left: 464 });
  assert.equal(tipContent(""), null);
  assert.deepEqual(tipContent("Texte"), { name: "", text: "Texte", badge: "" });
});

test("a row too narrow loses one thing at a time until it fits, and starts again when asked while fitting", async () => {
  // A row of 100 px per thing shown, in a width of 350: two of five must leave.
  let hidden = 0, resets = 0;
  const row = { clientWidth: 350, get scrollWidth() { return (5 - hidden) * 100; } };
  const fit = createFit({ el: () => row, tick: async () => {}, reset: () => { hidden = 0; resets += 1; }, shrink: () => hidden < 5 && (hidden += 1, true) });
  await fit();
  assert.equal(hidden, 2);
  // Wide again: everything comes back. A request made during a pass is not lost.
  row.clientWidth = 900;
  const first = fit(); void fit();
  await first;
  assert.equal(hidden, 0);
  assert.equal(resets, 3);
  // Nothing left to take out: it stops instead of spinning.
  row.clientWidth = 10;
  await fit();
  assert.equal(hidden, 5);
});

// A settings store in memory, as the profile keeps it: what was saved is what the next start reads.
function settingsStore(initial = null) {
  let value = initial;
  return { load: async () => (value ? structuredClone(value) : null), save: async (next) => { value = structuredClone(next); }, read: () => value };
}
const DAY = 86400000, START = Date.parse("2026-12-07T09:00:00");

test("a tour seen in one team is seen in every team, and nothing in the record depends on the app's version", async () => {
  const store = settingsStore(), memory = createTourMemory({ ...store, now: () => START });
  await memory.ready;
  memory.markSeen("today");
  assert.equal(memory.stateOf("today"), "seen");
  memory.dismiss("today");
  assert.equal(memory.stateOf("today"), "seen", "declining an invitation does not unsee a tour");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(store.read(), { tours: { today: { state: "seen" } }, migrated: true });
  // The next start reads it back: one memory for the app, kept in the profile's settings.
  const next = createTourMemory({ ...store, now: () => START });
  await next.ready;
  assert.equal(next.stateOf("today"), "seen");
  assert.equal(next.isDue("today"), false);
  assert.equal(next.isDue("schedule"), true);
});

test("later is asked once more after seven days, then never again", async () => {
  let now = START;
  const memory = createTourMemory({ ...settingsStore(), now: () => now });
  await memory.ready;
  memory.postpone("chat");
  assert.deepEqual([memory.stateOf("chat"), memory.isDue("chat")], ["later", false]);
  now = START + 6 * DAY;
  assert.equal(memory.isDue("chat"), false, "not before the seventh day");
  now = START + 7 * DAY;
  assert.equal(memory.isDue("chat"), true, "asked once more after seven days");
  memory.postpone("chat");
  assert.equal(memory.stateOf("chat"), "dismissed", "a second later is a no");
  now = START + 400 * DAY;
  assert.equal(memory.isDue("chat"), false, "then never again");
});

test("a tour counts as seen at its end, or when it is closed after its second step", async () => {
  const memory = createTourMemory({ ...settingsStore(), now: () => START });
  await memory.ready;
  memory.ended("image", { completed: false, reached: 1 });
  assert.equal(memory.stateOf("image"), "", "closed on its first card: it may be proposed again");
  memory.ended("image", { completed: false, reached: 2 });
  assert.equal(memory.stateOf("image"), "seen");
  memory.ended("audio", { completed: true, reached: 1 });
  assert.equal(memory.stateOf("audio"), "seen", "a one-card tour read to its end is seen");
});

test("one invitation per app start, never over a dialog or while the owner types, never before the memory is read", async () => {
  let release;
  const slow = { load: () => new Promise((r) => { release = r; }), save: async () => {} };
  const doc = (active, modal = false) => ({ body: {}, activeElement: active, querySelector: (q) => (modal && q === "dialog:modal" ? {} : null), querySelectorAll: () => [] });
  const memory = createTourMemory({ ...slow, now: () => START });
  assert.equal(memory.mayInvite("chat", doc(null)), false, "not before the memory is read");
  release(null); await memory.ready;
  assert.equal(memory.mayInvite("chat", doc(null, true)), false, "never over an open dialog");
  assert.equal(memory.mayInvite("chat", doc({ tagName: "TEXTAREA" })), false, "never while the owner types");
  assert.equal(memory.mayInvite("chat", doc({ tagName: "INPUT", type: "checkbox" })), true, "a checkbox is not typing");
  memory.noteInvited("chat");
  assert.equal(memory.mayInvite("image", doc(null)), false, "one invitation per app start");
});

test("what the team screens remembered per team is carried over once", async () => {
  const legacy = JSON.stringify({ a: { today: "seen", parts: "dismissed" }, b: { today: "dismissed", schedule: "seen", x: "anything" } });
  const store = settingsStore(), memory = createTourMemory({ ...store, legacy: () => legacy, now: () => START });
  await memory.ready;
  assert.deepEqual(["today", "parts", "schedule", "x"].map(memory.stateOf), ["seen", "dismissed", "seen", ""]);
  // Once: a later start does not read the old memory again, so what changed since is not overwritten.
  const again = createTourMemory({ ...store, legacy: () => JSON.stringify({ a: { other: "seen" } }), now: () => START });
  await again.ready;
  assert.equal(again.stateOf("other"), "");
});

test("a storage that fails changes nothing and breaks nothing", async () => {
  const memory = createTourMemory({ load: async () => { throw new Error("blocked"); }, save: async () => { throw new Error("blocked"); }, legacy: () => "{not json", now: () => START });
  await memory.ready;
  memory.markSeen("today");
  assert.equal(memory.stateOf("today"), "seen", "kept for this start at least");
});

test("a read that fails leaves the stored records as they were", async () => {
  // The profile holds what the owner decided; this start cannot read it, once.
  const kept = { tours: { schedule: { state: "dismissed" }, today: { state: "seen" } }, migrated: true };
  const store = settingsStore(kept), saves = [];
  const memory = createTourMemory({ load: async () => { throw new Error("busy"); }, save: async (v) => { saves.push(v); await store.save(v); }, now: () => START });
  await memory.ready;
  memory.markSeen("library"); memory.postpone("agents"); memory.dismiss("market");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(saves, [], "the records it could not read were written over");
  assert.deepEqual(store.read(), kept);
  assert.equal(memory.stateOf("library"), "seen", "kept for this start at least");
  // The next start reads them back whole.
  const next = createTourMemory({ ...store, now: () => START });
  await next.ready;
  assert.deepEqual([next.stateOf("schedule"), next.stateOf("today")], ["dismissed", "seen"]);
});

test("the team screens keep their calls: a tour's state no longer depends on the team", () => {
  // The re-export is one line: no team file had to change.
  assert.equal(readFileSync(new URL("../src/services/company/guide/tourMemory.js", import.meta.url), "utf8").trim(), 'export * from "../../guide/tourMemory.js";');
  assert.deepEqual(TOUR_STATES, ["seen", "dismissed"]);
  assert.equal(typeof isPostponed, "function");
});
