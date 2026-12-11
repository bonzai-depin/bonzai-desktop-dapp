// The guide's guard (npm run test:guide). Every view the owner opens explains itself: a guided tour
// that says what the screen is for and where its result appears, a tooltip on every control whose
// purpose or state a glance cannot tell, a name on every control and field for the keyboard and
// screen readers, and words from the catalogs in all seven languages. Views not swept yet are
// listed with their reason in scripts/guide/views.mjs, and what they still owe may only go down.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { ROOT, vueFiles, inspect, findings, bridgePhrases } from "../scripts/guide/inspect.mjs";
import { VIEWS, entryOf } from "../scripts/guide/views.mjs";
import { DYNAMIC_KEYS } from "../scripts/guide/dynamic-keys.mjs";
import { survey, readBaseline, rises, KINDS } from "../scripts/check-guide.mjs";
import { APP_TOURS, tourKeys, appTour, tourLabels, invitationFor, tourForView, memoryId } from "../src/services/guide/tours.js";
import { guideMessages, guideRows } from "../src/i18n/guide.js";

const LOCALES = ["en", "zh", "ko", "ja", "es", "fr", "ru"];
const files = vueFiles();
const phrases = await bridgePhrases();
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const get = (object, key) => key.split(".").reduce((value, part) => value?.[part], object);

// The merged catalogs, as the app builds them (src/i18n/index.js reads the saved language on import).
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem() {} }, configurable: true, writable: true });
const { messages } = await import("../src/i18n/messages.js");
await import("../src/i18n/index.js");

test("the guard reads a template the way the owner meets it", () => {
  const sample = inspect("test/fixtures/guide/GuideSample.vue", new Set(["Send", "Delete", "Search", "Name", "Open"]));
  const owed = findings(sample);
  // An icon with no tooltip, and a button that can be disabled without saying why.
  assert.deepEqual(owed.untipped, [5, 7]);
  // A native title is replaced by the tooltip; a component's own prop named title is not one.
  assert.deepEqual(owed.titles, [9]);
  // The unnamed icon, the field with only a placeholder, and a clickable element the keyboard cannot reach.
  assert.deepEqual(owed.unnamed, [5, 10, 12]);
  // Words in an expression count; a value it compares against, a method's argument and a code's shape do not.
  assert.deepEqual(sample.literals.filter((l) => !l.catalogued).map((l) => l.text), ["A component's own prop", "Words with no catalog entry", "Picture"]);
  assert.equal(owed.uncatalogued, 3);
  assert.deepEqual(sample.anchors.map((a) => a.target), ["sample-purpose", "sample-result"]);
  assert.deepEqual(sample.tipKeys.map((k) => k.key), ["guide.close", "guide.next"]);
});

test("the guard reads the words that reached the page past its first version", () => {
  const path = "test/fixtures/guide/GuideLoopholes.vue", sample = inspect(path, new Set(["Go"]));
  // Words in one branch of an expression, a phrase given to the legacy bridge, and words in a prop, static or bound.
  assert.deepEqual(sample.literals.filter((l) => !l.catalogued).map((l) => [l.line, l.text]),
    [[4, "Words in the other branch"], [5, "Words the bridge looks up"], [6, "Words in a prop"], [6, "Words in a bound prop"]]);
  const owed = findings(sample, { [path]: { "row.label": ["guide.close"] } });
  // A tooltip that is empty exactly while the control is disabled leaves it without a reason.
  assert.deepEqual(owed.untipped, [7]);
  assert.deepEqual(owed.legacy, [5]);
  // Bulma's layout and elements, and its helpers; its modifiers (is-primary) do nothing alone.
  assert.deepEqual(sample.bulma.map((b) => b.name), ["columns", "button", "mt-2"]);
  // Keys either side of a choice are read; one held in data or put together must be declared, and its
  // text is a key, not words on the page.
  assert.deepEqual(sample.keys.filter((k) => k.line >= 9).map((k) => k.key), ["guide.close", "guide.next", "guide.close", "guide.next"]);
  assert.deepEqual(sample.dynamicKeys.map((d) => [d.line, d.argument]), [[8, "row.label"], [10, "`guide.${missing}`"]]);
  assert.deepEqual(owed.dynamic, [10]);
  assert.deepEqual(findings(sample).dynamic, [8, 10]);
});

test("every Vue file belongs to one entry of the guide, and every exclusion says why", () => {
  for (const path of files) {
    const entries = entryOf(path);
    assert.equal(entries.length, 1, `${path} belongs to ${entries.map((e) => e.id).join(", ") || "no entry"} of scripts/guide/views.mjs`);
  }
  const ids = new Set();
  for (const view of VIEWS) {
    assert.ok(!ids.has(view.id), `${view.id} is listed twice`); ids.add(view.id);
    assert.ok(["view", "dialog", "part"].includes(view.kind), `${view.id}: kind`);
    assert.ok(["swept", "pending", "company", "unmounted"].includes(view.state), `${view.id}: state`);
    if (view.state !== "swept") assert.ok(view.reason?.trim(), `${view.id} is excluded without a reason`);
    if (view.state === "company") assert.match(view.reason, /^company: pending/);
    for (const path of view.files) assert.ok(existsSync(join(ROOT, path)), `${view.id} lists ${path}, which is gone`);
  }
});

test("components no screen mounts stay unmounted, and are kept rather than deleted", () => {
  const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : /\.(vue|js|ts|mjs)$/.test(name) ? [path] : []; });
  const importers = new Map();
  for (const path of walk(join(ROOT, "src"))) {
    for (const m of readFileSync(path, "utf8").matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+\.vue)["']/g)) {
      const target = relative(ROOT, resolve(dirname(path), m[1])).split("\\").join("/");
      importers.set(target, [...(importers.get(target) || []), relative(ROOT, path)]);
    }
  }
  for (const view of VIEWS.filter((v) => v.state === "unmounted")) for (const path of view.files) {
    assert.deepEqual(importers.get(path) || [], [], `${path} is mounted now: move it to the view that shows it`);
  }
});

test("every swept view has a tour of three to six steps, anchored in its own files or the shell around it", () => {
  const swept = VIEWS.filter((v) => v.state === "swept");
  // The shell is on screen with every view: a view's tour may show what it holds for that view,
  // such as the model in use, which the sidebar names once for the whole app.
  const shell = new Set(VIEWS.find((v) => v.id === "shell").files.flatMap((path) => inspect(path).anchors.map((a) => a.target)));
  // A view whose sub-screens exclude each other has a tour for each.
  const toursOf = (view) => view.tours || (view.tour ? [view.tour] : []);
  for (const view of swept.filter((v) => v.kind === "view")) {
    assert.ok(toursOf(view).length, `${view.id} names no tour`);
    const anchors = new Set(view.files.flatMap((path) => inspect(path).anchors.map((a) => a.target)));
    for (const id of toursOf(view)) {
      const tour = APP_TOURS[id];
      assert.ok(tour, `${view.id}: ${id} is not a tour in src/services/guide/tours.js`);
      assert.ok(tour.steps.length >= 3 && tour.steps.length <= 6, `${view.id}: ${id} has ${tour.steps.length} steps`);
      for (const step of tour.steps) assert.ok(anchors.has(step.target) || shell.has(step.target), `${view.id}: step ${step.key} of ${id} points at data-tour="${step.target}", which none of its files has`);
      // A tour is about its view: most of its steps are in the view itself.
      assert.ok(tour.steps.filter((step) => anchors.has(step.target)).length * 2 > tour.steps.length, `${view.id}: most steps of ${id} point outside the view`);
    }
  }
  // A tour belongs to a swept view, so its anchors are checked.
  for (const id of Object.keys(APP_TOURS)) assert.ok(swept.some((v) => toursOf(v).includes(id)), `the tour ${id} belongs to no swept view`);
});

test("a swept view owes nothing: tips, names, no title, every word from a catalog", () => {
  for (const view of VIEWS.filter((v) => v.state === "swept")) for (const path of view.files) {
    const file = inspect(path, phrases), owed = findings(file, DYNAMIC_KEYS);
    assert.deepEqual(owed.untipped, [], `${path}: icon-only or disable-able controls without a tooltip, lines`);
    assert.deepEqual(owed.titles, [], `${path}: native titles, lines`);
    assert.deepEqual(owed.unnamed, [], `${path}: controls or fields without a name, lines`);
    assert.equal(owed.uncatalogued, 0, `${path}: words shown with no catalog entry`);
    assert.deepEqual(owed.dynamic, [], `${path}: keys built at run time and not declared in scripts/guide/dynamic-keys.mjs, lines`);
    assert.deepEqual(owed.legacy, [], `${path}: words looked up through the legacy bridge ($ui), lines`);
    assert.deepEqual(owed.bulma, [], `${path}: Bulma classes, which keep the compat sheet (src/assets/bulma-compat.css) in use, lines`);
    // Every key the view reads, written or declared, says something in each language.
    const keys = [...file.keys, ...Object.values(DYNAMIC_KEYS[path] || {}).flat().map((key) => ({ line: "declared", key }))];
    for (const { line, key } of keys) for (const locale of LOCALES) {
      assert.equal(typeof get(messages[locale], key), "string", `${path}:${line} ${key} has no ${locale}`);
    }
  }
});

// The untipped count holds a view to tips on icon-only and disable-able controls. A view held to `tips: "every"`
// (review 36: the licenses view's search, filters, rows and Clear filters had none) owes one on each control and field.
test("a view held to a tip on every control has one on each control and field", () => {
  const every = VIEWS.filter((v) => v.tips === "every");
  assert.ok(every.some((v) => v.id === "licenses"), "the licenses view is held to it");
  for (const view of VIEWS) assert.ok(view.tips === undefined || view.tips === "every", `${view.id}: tips`);
  for (const view of every) for (const path of view.files) {
    const file = inspect(path, phrases);
    assert.ok(file.controls.length + file.fields.length > 0, `${path}: no control was read`);
    const bare = [...file.controls.filter((c) => !c.tip), ...file.fields.filter((f) => !f.tip)].map((c) => `${c.tag}:${c.line}`);
    assert.deepEqual(bare, [], `${path}: controls or fields without a tooltip`);
  }
});

test("a key declared as built at run time is one the view still builds, from words written in it", () => {
  for (const [path, declared] of Object.entries(DYNAMIC_KEYS)) {
    assert.ok(VIEWS.some((v) => v.state === "swept" && v.files.includes(path)), `${path} is declared but is not in a swept view`);
    const built = new Set(inspect(path).dynamicKeys.map((d) => d.argument)), source = read(path);
    for (const [argument, keys] of Object.entries(declared)) {
      assert.ok(built.has(argument), `${path}: the template no longer builds ${argument}`);
      assert.ok(keys.length, `${path}: ${argument} declares no key`);
      // The key, or the part the template puts after its fixed start, is written in the file.
      for (const key of keys) assert.ok([key, key.split(".").pop()].some((k) => source.includes(`'${k}'`) || source.includes(`"${k}"`)), `${path}: ${key} is not written in the file`);
    }
  }
});

test("the guide's words exist in the seven languages, tour titles included", () => {
  (function rows(group, prefix) {
    for (const [key, value] of Object.entries(group)) {
      if (!Array.isArray(value)) { rows(value, `${prefix}.${key}`); continue; }
      assert.equal(value.length, 7, `${prefix}.${key}`);
      for (const [i, text] of value.entries()) assert.ok(String(text).trim(), `${prefix}.${key} has no ${LOCALES[i]}`);
    }
  })(guideRows, "guide");
  for (const id of Object.keys(APP_TOURS)) {
    assert.ok(tourKeys(id).includes(`guideTours.${id}.title`));
    // A tour whose steps are all off the page still has something to say: its intro, on the card it shows instead.
    assert.ok(tourKeys(id).includes(`guideTours.${id}.intro`), `${id} has no intro`);
    for (const locale of LOCALES) assert.ok(appTour(id, (key) => get(guideMessages[locale], key)).intro?.trim(), `${id} shows an empty card in ${locale}`);
    for (const key of tourKeys(id)) for (const locale of LOCALES) assert.equal(typeof get(guideMessages[locale], key), "string", `${key} has no ${locale}`);
  }
  // The engine reads its buttons from the catalog, not from built-in English.
  const t = (key) => get(guideMessages.ja, key);
  assert.equal(tourLabels(t).next, "次へ");
  assert.equal(appTour("no-such-view", t), null);
});

test("a view with sub-screens starts the tour of the one on screen, and a step says what its element's state calls for", () => {
  // Smart Agents: Create Agent and My Agents exclude each other; one tour across both lit a step or two of each.
  assert.equal(tourForView("agent", "create"), "agent");
  assert.equal(tourForView("agent", "mine"), "agent-mine");
  // Before the view names its sub-screen, and on a sub-screen with no tour of its own: the one shown first.
  assert.equal(tourForView("agent"), "agent");
  assert.equal(tourForView("agent", "workflows"), "agent");
  // The launch step promises a roleplay only once there is an agent: before, it says what will come.
  const t = (key) => get(guideMessages.en, key);
  const root = (variant) => ({ querySelector: (selector) => (selector.includes('"agent-create-launch"') && variant ? { getAttribute: () => variant } : null) });
  const launch = (variant) => appTour("agent", t, root(variant)).steps.find((step) => step.target === "agent-create-launch");
  assert.equal(launch("pending").title, guideMessages.en.guideTours.agent.launchPendingTitle);
  assert.equal(launch("pending").text, guideMessages.en.guideTours.agent.launchPendingText);
  assert.equal(launch("").text, guideMessages.en.guideTours.agent.launchText);
  // A state the step has no words for reads as the step itself.
  assert.equal(launch("unknown").text, guideMessages.en.guideTours.agent.launchText);
});

test("a newcomer is offered the way around the app before any one screen", () => {
  const states = (shell) => (id) => (id === memoryId("shell") ? shell : "");
  // Chat is where the app opens: its own tour waits until the app's was seen, declined or put off.
  assert.equal(tourForView("chat"), "chat");
  assert.equal(invitationFor("chat", states("")), "shell");
  for (const settled of ["seen", "dismissed", "later"]) assert.equal(invitationFor("chat", states(settled)), "chat");
  // A view without a tour of its own offers the app's; the teams offer none from here.
  assert.equal(invitationFor(tourForView("no-such-view"), states("seen")), "shell");
  assert.equal(invitationFor("", states("")), "");
});

test("what pending views owe only goes down, and the legacy bridge takes no new phrase", async () => {
  const now = await survey(), baseline = readBaseline();
  assert.ok(Number.isFinite(baseline.bridge), "test/fixtures/guide-baseline.json is missing: node scripts/check-guide.mjs --write");
  const up = rises(now, baseline).map((r) => `${r.path} ${r.kind}: ${r.before} -> ${r.now}`);
  assert.deepEqual(up, [], "fix what was added; run node scripts/check-guide.mjs to see it");
  for (const path of Object.keys(baseline.files)) assert.ok(files.includes(path), `${path} is gone: node scripts/check-guide.mjs --write`);
  for (const counts of Object.values(baseline.files)) for (const kind of KINDS) assert.ok(Number.isInteger(counts[kind]), kind);
  // A new file starts owing nothing, and a count that went up is reported with where it was.
  const owes = (untipped) => ({ ...Object.fromEntries(KINDS.map((kind) => [kind, 0])), untipped });
  assert.deepEqual(rises({ files: { "src/components/New.vue": owes(1), "src/components/Old.vue": owes(2) }, bridge: 9 }, { files: { "src/components/Old.vue": owes(3) }, bridge: 8 }).map((r) => `${r.path} ${r.kind} ${r.before}->${r.now}`),
    ["src/components/New.vue untipped 0->1", "src/i18n (legacy bridge) phrases 8->9"]);
});
