// Reads the templates of the app's Vue files the way a person meets them: controls and their names,
// tooltips, tour anchors and the words shown with no catalog entry behind them.
// Built from the tooltip and tour inventory of 2026-12-05; used by scripts/check-guide.mjs and test/guide.test.mjs.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const require = createRequire(join(ROOT, "package.json"));
const sfc = require("@vue/compiler-sfc"), dom = require("@vue/compiler-dom");

/** Every Vue file of the renderer, as a path from the repository root. */
export function vueFiles() {
  const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : name.endsWith(".vue") ? [path] : []; });
  return walk(join(ROOT, "src")).map((path) => relative(ROOT, path).split("\\").join("/")).sort();
}

/** The phrases the legacy bridge translates on the page (src/i18n/legacy.js and the catalogs it reads). */
export async function bridgePhrases() {
  const generated = JSON.parse(readFileSync(join(ROOT, "src/i18n/generated-ui.json"), "utf8"));
  const { reviewedCatalogOverrides } = await import(join(ROOT, "src/i18n/reviewed-catalog.js"));
  const legacy = readFileSync(join(ROOT, "src/i18n/legacy.js"), "utf8");
  const phrases = new Set(Object.keys(generated.en || {}));
  for (const m of legacy.matchAll(/^\s*\['((?:[^'\\]|\\.)*)',/gm)) phrases.add(m[1].replace(/\\'/g, "'"));
  for (const m of legacy.matchAll(/^\s*'((?:[^'\\]|\\.)*)':\s*'/gm)) phrases.add(m[1].replace(/\\'/g, "'"));
  for (const locale of Object.values(reviewedCatalogOverrides)) for (const key of Object.keys(locale || {})) phrases.add(key);
  return phrases;
}

const LETTERS = /\p{L}{2,}/u, ALNUM = /[\p{L}\p{N}]/u;
// Only the catalog translates: vue-i18n's $t, $tc and $te, t, tc and te from useI18n, and i18n.t and i18n.tc. A
// string they take is a key, which must exist in every language. A string given to anything else is shown as it
// is: the phrase lookups ($ui, and operationText under the names ui or tr) fall back to the English they are
// given, and helpers such as text(), label() or copy() pass it through.
const CATALOG_CALL = /(?:\$t[ce]?|(?<![\w$.])t[ce]?|\bi18n\.tc?)\(\s*$/;
// The vue-i18n calls that read a key, which must exist in every language.
const KEY_CALLS = /(\$t[ce]?|(?<![\w$.])t[ce]?|\bi18n\.tc?)\(\s*/g;
// The legacy bridge, which no swept view may use: its words reach the page untranslated in any language it lacks.
const LEGACY_CALL = /(?<![\w$.])\$ui\(/g;
// Bulma's classes still have a look, from src/assets/bulma-compat.css, which keeps the behaviours the views were built
// on; an element wearing one takes that look instead of its view's own. Its components, elements, form controls,
// layout and helpers are counted; its modifiers (is-primary, is-small) do nothing without one of those, and a view's
// own state classes share them. Once no view wears a class, its rules leave the compat sheet.
const BULMA_BASE = new Set(("box button buttons content delete icon icon-text image notification progress table table-container tag tags title "
  + "subtitle heading number block field field-label field-body control label input textarea select checkbox radio file file-label "
  + "file-input file-cta file-name file-icon help breadcrumb card card-header card-header-title card-header-icon card-image card-content "
  + "card-footer card-footer-item dropdown dropdown-trigger dropdown-menu dropdown-content dropdown-item dropdown-divider level level-left "
  + "level-right level-item media media-left media-right media-content menu menu-label menu-list message message-header message-body modal "
  + "modal-background modal-content modal-close modal-card modal-card-head modal-card-title modal-card-body modal-card-foot navbar "
  + "navbar-brand navbar-burger navbar-menu navbar-start navbar-end navbar-item navbar-link navbar-dropdown navbar-divider pagination "
  + "pagination-previous pagination-next pagination-link pagination-list pagination-ellipsis panel panel-heading panel-tabs panel-block "
  + "panel-icon tabs columns column tile container hero hero-body hero-head hero-foot section footer").split(" "));
const BULMA_HELPER = new RegExp("^(?:[mp][trblxy]?-(?:[0-6]|auto)|is-size-[1-7](?:-\\w+)?|has-text-[\\w-]+|has-background-[\\w-]+"
  + "|is-(?:uppercase|lowercase|capitalized|italic|underlined)|is-family-[\\w-]+"
  + "|is-(?:block|flex|inline|inline-block|inline-flex|hidden|invisible)(?:-(?:mobile|tablet|touch|desktop|widescreen|fullhd)(?:-only)?)?"
  + "|is-sr-only|is-(?:flex-direction|flex-wrap|justify-content|align-content|align-items|align-self|flex-grow|flex-shrink)-[\\w-]+"
  + "|is-(?:clearfix|pulled-left|pulled-right|overlay|clipped|radiusless|shadowless|unselectable|clickable|relative|marginless|paddingless))$");
export const isBulma = (name) => BULMA_BASE.has(name) || BULMA_HELPER.test(name);
// Props and attributes that carry words to the page, by the end of their name (heading, emptyText, aria-label).
const TEXT_PROP = /(?:^|-)(?:label|labels|title|text|heading|description|hint|message|caption|placeholder|tip|tooltip|eyebrow|intro|note|summary|help|legend|subtitle|empty|cta|confirm|cancel|reason|detail|lede|kicker|alt|valuetext|roledescription)$/;
const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
// Attributes that never carry words, whatever their value looks like.
const NOT_TEXT = /^(?:class|style|id|key|ref|is|for|name|type|role|href|to|src|srcset|sizes|target|rel|lang|dir|tabindex|autocomplete|inputmode|accept|pattern|min|max|step|width|height|value|v-.*|data-.*|aria-(?:hidden|controls|expanded|selected|pressed|checked|current|live|atomic|busy|disabled|haspopup|modal|orientation|owns|level|posinset|setsize|valuemin|valuemax|valuenow|labelledby|describedby|activedescendant|errormessage|keyshortcuts|sort|multiselectable|readonly|required|invalid|relevant|colcount|colindex|rowcount|rowindex|colspan|rowspan|details|flowto)|xmlns.*|viewbox|d|points|transform|fill|stroke.*|cx|cy|r|rx|ry|x\d?|y\d?|offset|stop-.*|clip.*|mask|filter|opacity|preserveaspectratio|gradient.*|font-.*|text-anchor|dominant-baseline|loading|decoding|draggable|spellcheck|contenteditable|enterkeyhint|capture|download|media|sandbox|allow|referrerpolicy|crossorigin|integrity|form|list|accesskey|hidden|inert|slot|part|icon|icons|variant|size|tone|kind|mode|state|status|align|position|placement|side|color|theme|layout|direction|orientation)$/;
// Words that read as a sentence rather than an identifier: more than one word, or a capital first letter.
const prose = (text) => /\s/.test(text.trim()) || /^\p{Lu}/u.test(text.trim());
const ROLES = new Set(["button", "tab", "menuitem", "switch", "link", "menuitemradio", "menuitemcheckbox", "option", "checkbox", "radio"]);
const attr = (el, name) => el.props.find((p) => p.type === 6 && p.name === name);
const bind = (el, name) => el.props.find((p) => p.type === 7 && p.name === "bind" && p.arg?.content === name);
const dir = (el, name) => el.props.find((p) => p.type === 7 && p.name === name);
const on = (el, event) => el.props.find((p) => p.type === 7 && p.name === "on" && p.arg?.content === event);
const has = (el, name) => attr(el, name) || bind(el, name);
const classes = (el) => `${attr(el, "class")?.value?.content || ""} ${bind(el, "class")?.exp?.content || ""}`;
const isIcon = (el) => /material-(symbols|icons)/.test(classes(el)) || el.tag === "svg" || attr(el, "aria-hidden")?.value?.content === "true";
const isComponent = (el) => /^[A-Z]/.test(el.tag) || el.tag.includes("-") || el.tag === "component";
// An address, a host, a JSON example, the shape of a code to type (ABCD-EFGH) or a code such as
// LVL0 is shown as it is in every language: it is not words.
const TECHNICAL = /^(?:[a-z][\w+.-]*:\/\/\S*|[\w-]+(?:\.[\w-]+)+(?:[/:]\S*)?|\{[\s\S]*\}|\[[\s\S]*\])$/i, CODE = /^(?:[A-Z0-9]+(?:-[A-Z0-9]+)+|[A-Z]{2,}\d+)$/;
// The product's name and its token's symbol are names, the same in every language.
const NAMES = new Set(["BonzAI", "BONZAI"]);
const words = (text) => LETTERS.test(text) && !TECHNICAL.test(text.trim()) && !CODE.test(text.trim()) && !NAMES.has(text.trim());

/** The strings of an expression, each with what stands before and after it. */
function stringsIn(expression) {
  const out = [];
  for (let i = 0; i < expression.length; i++) {
    const quote = expression[i];
    if (quote !== "'" && quote !== '"' && quote !== "`") continue;
    let j = i + 1, text = "";
    while (j < expression.length && expression[j] !== quote) {
      if (expression[j] === "\\") { text += expression[j + 1] || ""; j += 2; continue; }
      if (quote === "`" && expression[j] === "$" && expression[j + 1] === "{") {
        let depth = 1; j += 2;
        while (j < expression.length && depth) { if (expression[j] === "{") depth++; else if (expression[j] === "}") depth--; j++; }
        text += " "; continue;
      }
      text += expression[j++];
    }
    out.push({ text, before: expression.slice(0, i), after: expression.slice(j + 1) });
    i = j;
  }
  return out;
}
/**
 * Words an expression shows with no catalog behind them, branch by branch: `ok ? $t('a') : 'Raw'` shows 'Raw'
 * whatever the other branch says. Not a key a catalog call takes, not a value it compares against
 * (mode === 'image'), not an argument of a method or a key (list.includes('state'), row['name']), not an
 * identifier (maxMessages, left_panel_open), not an address or a file extension. `strict` false keeps only
 * words that read as a sentence, for a prop whose name says nothing about whether it is shown.
 */
function shownStrings(expression, strict = true) {
  const keyed = keyArguments(expression);
  return stringsIn(expression).filter(({ text, before, after }) => words(text) && (strict || prose(text))
    && !CATALOG_CALL.test(before) && !keyed.some(([start, end]) => before.length >= start && before.length < end)
    && !/(?:===?|!==?)\s*$/.test(before) && !/^\s*(?:===?|!==?)/.test(after) && !/(?:\.\w+\(|\[)\s*$/.test(before)
    && !/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(text) && !/^\w+(?:[-_.:/]\w+)+$/.test(text) && !/^\.\w+$/.test(text)).map((s) => s.text);
}

/** The text of a call's first argument, as written: up to its comma or closing parenthesis. */
function firstArgument(expression, start) {
  let depth = 0, quote = "";
  for (let i = start; i < expression.length; i++) {
    const c = expression[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (!depth) return expression.slice(start, i).trim(); depth--; }
    else if (c === "," && !depth) return expression.slice(start, i).trim();
  }
  return expression.slice(start).trim();
}

/** The halves of `condition ? whenTrue : whenFalse` at the top level of an expression, or null. */
function ternary(expression) {
  let depth = 0, quote = "", question = -1;
  for (let i = 0; i < expression.length; i++) {
    const c = expression[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (!depth && c === "?" && expression[i + 1] !== "." && expression[i + 1] !== "?" && question < 0) question = i;
    else if (!depth && c === ":" && question >= 0) {
      return { condition: expression.slice(0, question).trim(), yes: expression.slice(question + 1, i).trim(), no: expression.slice(i + 1).trim() };
    }
  }
  return null;
}

/**
 * The keys an argument can be, branch by branch: each literal key (`busy ? 'a.busy' : 'a.idle'`), and each branch
 * built at run time (`row.label`, `` `a.${why}` ``), which scripts/guide/dynamic-keys.mjs must resolve.
 */
function branchKeys(argument, out = { keys: [], dynamic: [] }) {
  const literal = /^(['"])([\w.-]+)\1$/.exec(argument) || /^`([\w.-]+)`$/.exec(argument);
  if (literal) { out.keys.push(literal[2] ?? literal[1]); return out; }
  const split = ternary(argument.replace(/^\((.*)\)$/s, "$1"));
  if (!split) { if (argument) out.dynamic.push(argument); return out; }
  branchKeys(split.yes, out); branchKeys(split.no, out);
  return out;
}

/** The keys an expression reads from the catalogs: each literal key, and each key built at run time. */
function keysIn(expression) {
  const keys = [], dynamic = [];
  for (const m of expression.matchAll(KEY_CALLS)) {
    const found = branchKeys(firstArgument(expression, m.index + m[0].length));
    keys.push(...found.keys); dynamic.push(...found.dynamic);
  }
  return { keys, dynamic };
}

/** Where each catalog call's first argument stands in an expression: a string there is a key, not words on the page. */
function keyArguments(expression) {
  return [...expression.matchAll(KEY_CALLS)].map((m) => {
    const start = m.index + m[0].length;
    return [start, start + firstArgument(expression, start).length];
  });
}

const EMPTY = /^(?:''|""|``|null|undefined|false)$/;
const bare = (e) => e.replace(/^\((.*)\)$/s, "$1").replace(/\s+/g, "");
/**
 * Whether a tooltip can be empty while the control still needs it. A tip that is empty only while the control is
 * enabled (`busy ? reason : ''` with `:disabled="busy"`) explains the disabled state, which is enough for a
 * control with words; any other empty branch leaves the control silent exactly when it needs a reason or a name.
 */
function tipGap(tip, disabled, iconOnly) {
  const empty = (e) => EMPTY.test(e.trim()) || /\|\|\s*(?:''|"")\s*$/.test(e);
  const split = ternary(tip);
  if (!split) return /(?:\|\||\?\?)\s*(?:''|""|``)\s*$/.test(tip) && (iconOnly || Boolean(disabled));
  if (!empty(split.yes) && !empty(split.no)) return false;
  if (iconOnly || !disabled) return true;
  const enabled = bare(split.condition) === bare(disabled) ? split.no : bare(split.condition) === `!${bare(disabled)}` || bare(split.condition) === `!(${bare(disabled)})` ? split.yes : null;
  return enabled === null || !empty(enabled) || empty(enabled === split.no ? split.yes : split.no);
}

function textState(el) {
  const order = ["none", "symbol", "uncertain", "text"];
  let state = "none";
  const up = (s) => { if (order.indexOf(s) > order.indexOf(state)) state = s; };
  (function walk(node, icon) {
    for (const c of node.children || []) {
      if (c.type === 2) { const t = c.content.trim(); if (t && !icon) up(ALNUM.test(t) ? "text" : "symbol"); }
      else if (c.type === 5) { if (!icon) up("text"); }
      else if (c.type === 1) {
        if (dir(c, "text") || dir(c, "html")) up("text");
        if (c.tag === "img" && has(c, "alt")) up("text");
        if (c.tag === "slot" || isComponent(c)) up("uncertain");
        walk(c, icon || isIcon(c));
      }
    }
  })(el, false);
  return state;
}

/** The class names an element wears: its static list, and every name a `:class` binding can add. */
function classNames(el) {
  const names = (attr(el, "class")?.value?.content || "").split(/\s+/);
  const bound = bind(el, "class")?.exp?.content || "";
  for (const { text } of stringsIn(bound)) names.push(...text.split(/\s+/));
  for (const m of bound.matchAll(/[{,]\s*([A-Za-z_][\w-]*)\s*:/g)) names.push(m[1]);
  return names.filter(Boolean);
}

/**
 * One file's template, element by element. Each control says whether it has a name, a tooltip, a
 * native title, whether it can be disabled and whether it shows only an icon; each literal whether
 * a catalog stands behind it. It also lists the catalog keys the template reads (literal and built at
 * run time), its calls to the legacy bridge and the Bulma classes it wears.
 */
export function inspect(path, phrases = new Set()) {
  const source = readFileSync(join(ROOT, path), "utf8");
  const { descriptor } = sfc.parse(source, { filename: path });
  const out = { path, controls: [], fields: [], clickables: [], titles: [], anchors: [], dynamicAnchors: [], tipKeys: [], literals: [],
    keys: [], dynamicKeys: [], legacy: [], bulma: [] };
  if (!descriptor.template) return out;
  const offset = descriptor.template.loc.start.line - 1;
  const ast = dom.parse(descriptor.template.content, { comments: false });
  const labelled = new Set(); let dynamicFor = false;
  (function labels(n) { for (const c of n.children || []) if (c.type === 1) { if (c.tag === "label") { const f = attr(c, "for"); if (f) labelled.add(f.value?.content); if (bind(c, "for")) dynamicFor = true; } labels(c); } })(ast);
  // Every expression the template evaluates, for the keys it reads and the legacy calls it makes.
  const read = (line, expression) => {
    const { keys, dynamic } = keysIn(expression);
    for (const key of keys) out.keys.push({ line, key });
    for (const argument of dynamic) out.dynamicKeys.push({ line, argument });
    for (const _ of expression.matchAll(LEGACY_CALL)) out.legacy.push(line);
  };
  (function walk(node, ctx) {
    for (const c of node.children || []) {
      if (c.type === 2) {
        const text = c.content.trim().replace(/\s+/g, " ");
        if (text && words(text) && !ctx.icon && !ctx.code) out.literals.push({ line: c.loc.start.line + offset, kind: "text", text, skip: ctx.skip });
        continue;
      }
      if (c.type === 5) {
        const e = c.content?.content || "";
        read(c.loc.start.line + offset, e);
        const shown = ctx.icon ? [] : shownStrings(e);
        if (shown.length) out.literals.push({ line: c.loc.start.line + offset, kind: "expression", text: shown.join(" | "), skip: ctx.skip });
        continue;
      }
      if (c.type !== 1) continue;
      const line = c.loc.start.line + offset;
      const skip = ctx.skip || c.tag === "Teleport" || Boolean(has(c, "data-i18n-skip"));
      for (const p of c.props) {
        if (p.type === 7 && p.exp) read(line, p.exp.content);
        if (ctx.icon || ctx.code) continue;
        // A static attribute or prop with words: any name that carries text, or any other that reads as a sentence.
        if (p.type === 6) {
          const name = kebab(p.name), value = p.value?.content || "";
          if (NOT_TEXT.test(name) || !words(value)) continue;
          if (TEXT_PROP.test(name) || prose(value)) out.literals.push({ line, kind: `attribute:${name}`, text: value, skip });
          continue;
        }
        // A bound one: every string it can evaluate to, branch by branch.
        const name = p.name === "bind" && p.arg?.isStatic ? kebab(p.arg.content) : p.name === "text" || p.name === "html" ? p.name : "";
        if (!name || NOT_TEXT.test(name)) continue;
        const shown = shownStrings(p.exp?.content || "", TEXT_PROP.test(name) || name === "text" || name === "html");
        if (shown.length) out.literals.push({ line, kind: `expression:${name}`, text: shown.join(" | "), skip });
      }
      const tip = dir(c, "tip");
      const tipShown = shownStrings(tip?.exp?.content || "");
      if (tipShown.length) out.literals.push({ line, kind: "expression:tip", text: tipShown.join(" | "), skip });
      if (tip) for (const key of keysIn(tip.exp?.content || "").keys) out.tipKeys.push({ line, key });
      for (const name of classNames(c)) if (isBulma(name)) out.bulma.push({ line, name });
      const native = !isComponent(c);
      if (native && has(c, "title") && c.tag !== "title") out.titles.push({ line, tag: c.tag });
      const tour = attr(c, "data-tour")?.value?.content;
      if (tour) out.anchors.push({ line, target: tour });
      const dynamic = bind(c, "data-tour")?.exp?.content;
      if (dynamic) out.dynamicAnchors.push({ line, expression: dynamic });
      const role = attr(c, "role")?.value?.content;
      const field = ["input", "select", "textarea"].includes(c.tag);
      const aria = Boolean(has(c, "aria-label") || has(c, "aria-labelledby"));
      if (native && !field && (c.tag === "button" || c.tag === "a" || c.tag === "summary" || ROLES.has(role))) {
        const text = textState(c);
        const iconOnly = text === "none" || text === "symbol";
        const disabled = bind(c, "disabled")?.exp?.content || bind(c, "aria-disabled")?.exp?.content || "";
        out.controls.push({
          line, tag: c.tag, tip: Boolean(tip) && !tipGap(tip.exp?.content || "", disabled, iconOnly), title: Boolean(has(c, "title")),
          iconOnly,
          disableable: Boolean(has(c, "disabled") || has(c, "aria-disabled")),
          named: aria || Boolean(tip) || Boolean(has(c, "title")) || text === "text" || text === "uncertain" || Boolean(dir(c, "text") || dir(c, "html")),
        });
      } else if (field) {
        const type = attr(c, "type")?.value?.content || "";
        if (!["hidden", "submit", "button", "reset"].includes(type)) {
          const id = attr(c, "id")?.value?.content;
          // A placeholder is not a label: it leaves the field as soon as the owner types.
          const named = aria || Boolean(tip) || Boolean(has(c, "title")) || ctx.label || Boolean(id && labelled.has(id)) || Boolean(bind(c, "id") && dynamicFor);
          out.fields.push({ line, tag: c.tag, type, named, tip: Boolean(tip), disableable: Boolean(has(c, "disabled")) });
        }
      } else if (native && on(c, "click") && !["label", "option", "form", "details", "dialog", "template", "input", "select", "textarea"].includes(c.tag)) {
        // A click handler on an element that is neither a button nor reachable by the keyboard. Two
        // are pointer shortcuts for an action the keyboard reaches elsewhere: one hidden from
        // assistive technology, and a backdrop that closes its dialog (@click.self; Escape does too).
        const backdrop = on(c, "click").modifiers?.some((m) => (m.content ?? m) === "self");
        if (!role && !has(c, "tabindex") && !backdrop && attr(c, "aria-hidden")?.value?.content !== "true") out.clickables.push({ line, tag: c.tag });
      }
      walk(c, { icon: ctx.icon || isIcon(c), code: ctx.code || ["pre", "code", "style", "script"].includes(c.tag), skip, label: ctx.label || c.tag === "label" });
    }
  })(ast, { icon: false, code: false, skip: false, label: false });
  // A literal has a catalog entry when the legacy bridge knows the exact phrase and can reach it on the page.
  for (const l of out.literals) l.catalogued = !l.kind.startsWith("expression") && !l.skip && phrases.has(l.text);
  return out;
}

/**
 * What the guard holds a view to, from one file's template. `dynamic` lists the keys built at run time that
 * `declared` (scripts/guide/dynamic-keys.mjs) does not resolve to the keys they can produce.
 */
export function findings(file, declared = {}) {
  const resolved = declared[file.path] || {};
  return {
    untipped: file.controls.filter((c) => (c.iconOnly || c.disableable) && !c.tip).map((c) => c.line),
    titles: file.titles.map((t) => t.line),
    unnamed: [...file.controls.filter((c) => !c.named).map((c) => c.line), ...file.fields.filter((f) => !f.named).map((f) => f.line), ...file.clickables.map((c) => c.line)],
    uncatalogued: file.literals.filter((l) => !l.catalogued).length,
    dynamic: file.dynamicKeys.filter((d) => !resolved[d.argument]?.length).map((d) => d.line),
    legacy: file.legacy,
    bulma: file.bulma.map((b) => b.line),
  };
}
