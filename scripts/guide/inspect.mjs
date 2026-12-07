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
const TRANSLATED = /(\$ui|\$t|\$tc|\$d|\$n|\bi18n\.tc?|\bui|\bt|\btc|\bmt|\btr|\btx|\boperationText|\blabel|\bcopy|\btext)\s*\(/;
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
 * Words an expression shows with no translation call: not a value it compares against
 * (mode === 'image'), not an argument of a method or a key (list.includes('state'), row['name']),
 * not an identifier (maxMessages, left_panel_open), not an address or a file extension.
 */
function shownStrings(expression) {
  if (TRANSLATED.test(expression)) return [];
  return stringsIn(expression).filter(({ text, before, after }) => words(text)
    && !/(?:===?|!==?)\s*$/.test(before) && !/^\s*(?:===?|!==?)/.test(after) && !/(?:\.\w+\(|\[)\s*$/.test(before)
    && !/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(text) && !/^\w+(?:[-_.:/]\w+)+$/.test(text) && !/^\.\w+$/.test(text)).map((s) => s.text);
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

/**
 * One file's template, element by element. Each control says whether it has a name, a tooltip, a
 * native title, whether it can be disabled and whether it shows only an icon; each literal whether
 * a catalog stands behind it.
 */
export function inspect(path, phrases = new Set()) {
  const source = readFileSync(join(ROOT, path), "utf8");
  const { descriptor } = sfc.parse(source, { filename: path });
  const out = { path, controls: [], fields: [], clickables: [], titles: [], anchors: [], dynamicAnchors: [], tipKeys: [], literals: [] };
  if (!descriptor.template) return out;
  const offset = descriptor.template.loc.start.line - 1;
  const ast = dom.parse(descriptor.template.content, { comments: false });
  const labelled = new Set(); let dynamicFor = false;
  (function labels(n) { for (const c of n.children || []) if (c.type === 1) { if (c.tag === "label") { const f = attr(c, "for"); if (f) labelled.add(f.value?.content); if (bind(c, "for")) dynamicFor = true; } labels(c); } })(ast);
  (function walk(node, ctx) {
    for (const c of node.children || []) {
      if (c.type === 2) {
        const text = c.content.trim().replace(/\s+/g, " ");
        if (text && words(text) && !ctx.icon && !ctx.code) out.literals.push({ line: c.loc.start.line + offset, kind: "text", text, skip: ctx.skip });
        continue;
      }
      if (c.type === 5) {
        const e = c.content?.content || "";
        const shown = ctx.icon ? [] : shownStrings(e);
        if (shown.length) out.literals.push({ line: c.loc.start.line + offset, kind: "expression", text: shown.join(" | "), skip: ctx.skip });
        continue;
      }
      if (c.type !== 1) continue;
      const line = c.loc.start.line + offset;
      const skip = ctx.skip || c.tag === "Teleport" || Boolean(has(c, "data-i18n-skip"));
      for (const name of ["title", "placeholder", "aria-label", "alt", "label"]) {
        const a = attr(c, name);
        if (a && words(a.value?.content || "")) out.literals.push({ line, kind: `attribute:${name}`, text: a.value.content, skip });
        const shown = shownStrings(bind(c, name)?.exp?.content || "");
        if (shown.length) out.literals.push({ line, kind: `expression:${name}`, text: shown.join(" | "), skip });
      }
      const tip = dir(c, "tip");
      const tipShown = shownStrings(tip?.exp?.content || "");
      if (tipShown.length) out.literals.push({ line, kind: "expression:tip", text: tipShown.join(" | "), skip });
      if (tip) for (const m of (tip.exp?.content || "").matchAll(/(?:\$t|\bi18n\.t|\bt)\(\s*['"`]([\w.]+)['"`]/g)) out.tipKeys.push({ line, key: m[1] });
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
        out.controls.push({
          line, tag: c.tag, tip: Boolean(tip), title: Boolean(has(c, "title")),
          iconOnly: text === "none" || text === "symbol",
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

/** What the guard holds a view to, from one file's template. */
export function findings(file) {
  return {
    untipped: file.controls.filter((c) => (c.iconOnly || c.disableable) && !c.tip).map((c) => c.line),
    titles: file.titles.map((t) => t.line),
    unnamed: [...file.controls.filter((c) => !c.named).map((c) => c.line), ...file.fields.filter((f) => !f.named).map((f) => f.line), ...file.clickables.map((c) => c.line)],
    uncatalogued: file.literals.filter((l) => !l.catalogued).length,
  };
}
