import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// The team screens are read in code, rule by rule, so a picture that looked right once stays right.
const dir = new URL("../src/components/company/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), "utf8");
/** Every flat rule of a stylesheet (or of a component's style blocks) as [selector, declarations]. */
function rules(css) {
  const out = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = Object.fromEntries([...m[2].matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((d) => [d[1], d[2].trim()]));
    out.push([m[1].replace(/\s+/g, " ").trim(), body]);
  }
  return out;
}
const styleOf = (name) => (name.endsWith(".vue") ? [...read(name).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n") : read(name));
const sheets = readdirSync(dir).filter((f) => /\.(css|vue)$/.test(f));
const design = rules(read("company-design.css"));
const rule = (part) => design.filter(([selector]) => selector.includes(part)).map(([, body]) => body);

test("a record's title sits on its own content: a short gap, no rule between them", () => {
  for (const head of ["billing-detail__head", "buy-detail-head", "inbox-detail__head", "deliverable-preview__head"]) {
    const bodies = rule(head);
    assert.ok(bodies.length, head);
    for (const body of bodies) {
      if (body["border-bottom"]) assert.match(body["border-bottom"], /^(?:0|none)$/, `${head} draws a hairline under its title`);
      if (body.padding) assert.match(body.padding, /^0 0 var\(--bz-space-3\)$/, `${head} padding ${body.padding}`);
      if (body["margin-bottom"]) assert.match(body["margin-bottom"], /^0$/, `${head} adds ${body["margin-bottom"]} under its title`);
    }
  }
  // A component's own rule wins over the team stylesheet: it holds to the same gap.
  for (const [name, head] of [["CompanyBilling.vue", ".billing-detail__head"], ["CompanyInbox.vue", ".inbox-detail__head"], ["CompanyPurchasing.vue", ".buy-detail-head"]]) {
    for (const [selector, body] of rules(styleOf(name)).filter(([selector]) => selector === head)) {
      assert.ok(!body["border-bottom"] && !body.border, `${name} ${selector} draws a rule under its title`);
      assert.ok(!body["margin-bottom"] || /^0$/.test(body["margin-bottom"]), `${name} ${selector} margin-bottom ${body["margin-bottom"]}`);
      for (const gap of [body["padding-bottom"], body.padding?.split(" ")[2]]) if (gap) assert.match(gap, /^(?:0|var\(--bz-space-[123]\))$/, `${name} ${selector}: ${gap}`);
    }
  }
  const grantTitle = design.find(([selector]) => selector === ".company-screen.grants-workspace .grant-detail h2")[1];
  assert.equal(grantTitle.margin.split(" ")[2], "var(--bz-space-3)", "the grant record's title is followed by its content at the title's own gap");
});

test("every figure on a team screen is drawn in the figure role, never a raw step of the scale", () => {
  let figures = 0;
  for (const name of sheets) for (const [selector, body] of rules(styleOf(name))) {
    // A control may borrow the figure's tight line height (a close button); it is not a figure.
    if (body["line-height"] !== "var(--bz-leading-metric)" || !body["font-size"] || /\bbutton$/.test(selector)) continue;
    figures++;
    assert.match(body["font-size"], /^var\(--bz-type-metric(?:-dense)?\)$/, `${name} ${selector}: ${body["font-size"]}`);
  }
  assert.ok(figures >= 4, `${figures} figures read`);
  const strip = rules(styleOf("CompanyMetricStrip.vue")).find(([selector]) => selector === ".company-metric strong")[1];
  assert.equal(strip["font-size"], "var(--bz-type-metric)");
  const count = design.find(([selector]) => selector.endsWith(".inbox-toolbar__count > b"))[1];
  assert.equal(count["font-size"], "var(--bz-type-metric)");
});
