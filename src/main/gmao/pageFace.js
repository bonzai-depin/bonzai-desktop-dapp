import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The product's typeface on every document main prints (invoice, purchase order, quote, intervention report,
// attestation, a record's attachment). It is given to the print alone: the document's own text, and so the version
// a printed copy is checked against, stays as it was, and a document printed before keeps its version. The page may
// still ask the network for nothing: the face is the bundled file itself, as a data URL, and the document's policy
// is widened for this print to fonts given that way, nothing else. Without the file the page prints in the
// system's typeface.
const FILE = "FiraSans-Regular.ttf";
// The folder this code runs from. Loading the module must never fail: a bundle without import.meta (CommonJS) uses
// its own __dirname, and a print with no face to find still prints.
const here = (() => {
  try { return path.dirname(fileURLToPath(import.meta.url)); }
  catch { return typeof __dirname === "string" ? __dirname : process.cwd(); }
})();
// Beside the bundled main (scripts/main-runtime-assets.mjs emits it there), or in the sources when run from them.
const PLACES = [path.join(here, FILE), path.join(here, "..", "..", "assets", "fonts", FILE)];
let face;
export function pageFace(places = PLACES) {
  if (face !== undefined && places === PLACES) return face;
  let found = "";
  for (const place of places) {
    try { found = `data:font/ttf;base64,${fs.readFileSync(place).toString("base64")}`; break; } catch { /* the next place */ }
  }
  if (places === PLACES) face = found;
  return found;
}

const POLICY = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i;
const SYSTEM = "system-ui,-apple-system,'Segoe UI',sans-serif";
/** The document as printed: its own text, with the product's face handed to it. A document with no head is left as it is. */
export function withPageFace(html, font = pageFace()) {
  const page = String(html ?? "");
  if (!/^data:font\/ttf;base64,[A-Za-z0-9+/]+={0,2}$/.test(String(font || "")) || !/<\/head>/i.test(page)) return page;
  const allowed = page.replace(POLICY, (_m, open, policy, close) => {
    if (/(^|;)\s*font-src\s[^;]*\bdata:/i.test(policy)) return `${open}${policy}${close}`;
    const kept = policy.replace(/(^|;)\s*font-src\s[^;]*/i, "").replace(/;\s*$/, "").trim();
    return `${open}${kept}; font-src data:${close}`;
  });
  const style = `<style>@font-face{font-family:'Fira Sans';font-weight:400;font-style:normal;src:url(${font}) format('truetype')}`
    + `body,body *{font-family:'Fira Sans',${SYSTEM}}</style>`;
  return allowed.replace(/<\/head>/i, `${style}</head>`);
}
