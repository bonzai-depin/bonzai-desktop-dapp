/**
 * The intervention report a client reads, laid out from a saved report draft.
 *
 * The body is the saved draft, word for word: a line starting with "- " is an item, the line that
 * opens a block is its heading, everything else is a paragraph. Nothing is added to what the owner
 * saved except who issues it, for whom, and which revision it is. No remote resource, no script.
 */

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LABELS = {
  fr: { title: "Compte-rendu d’intervention", client: "Client", site: "Site", order: "Intervention", revision: "Établi à partir de la révision", issuer: "Entreprise", local: "Document préparé localement.", lang: "fr", day: "fr-FR" },
  en: { title: "Intervention report", client: "Client", site: "Site", order: "Work order", revision: "Prepared from revision", issuer: "Company", local: "Document prepared locally.", lang: "en", day: "en-GB" },
};

/** The draft's text as blocks: its heading lines, then titled lists. */
export function reportBlocks(text) {
  const blocks = [];
  let current = null, opening = true;
  for (const raw of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const row = raw.trimEnd();
    if (!row.trim()) { current = null; opening = false; continue; }
    if (opening) { (current ||= blocks[blocks.push({ kind: "head", lines: [] }) - 1]).lines.push(row); continue; }
    if (row.startsWith("- ")) { (current && current.kind === "list" ? current : (current = blocks[blocks.push({ kind: "list", title: "", items: [] }) - 1])).items.push(row.slice(2)); continue; }
    current = blocks[blocks.push({ kind: "list", title: row, items: [] }) - 1];
  }
  return blocks;
}

export function reportHtml({ text, issuer = "", client = "", site = "", number = "", revision = 1, issuedAt = Date.now(), locale = "fr" } = {}) {
  const l = LABELS[String(locale).startsWith("fr") ? "fr" : "en"], blocks = reportBlocks(text);
  if (!blocks.some((b) => b.kind === "list" && b.items.length)) throw new Error("Nothing is recorded on this dossier yet.");
  const head = blocks.find((b) => b.kind === "head")?.lines || [];
  const body = blocks.filter((b) => b.kind === "list").map((b) => `<section>${b.title ? `<h2>${esc(b.title)}</h2>` : ""}${b.items.length ? `<ul>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</section>`).join("");
  const party = (label, value) => (String(value || "").trim() ? `<div><small>${l[label]}</small><p>${esc(value)}</p></div>` : "");
  return `<!doctype html><html lang="${l.lang}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(l.title)} ${esc(number)}</title><style>@page{size:A4;margin:18mm}body{font:12px Arial,sans-serif;color:#19222f;line-height:1.55}header{border-bottom:2px solid #19222f;padding-bottom:16px;display:flex;justify-content:space-between;gap:24px}h1{font-size:24px;margin:0}h2{font-size:14px;margin:24px 0 6px;break-after:avoid}small{color:#546174}p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}.parties{display:flex;gap:32px;margin:20px 0}.parties>div{flex:1}.lead p{margin:4px 0}ul{margin:0;padding-left:18px}li{overflow-wrap:anywhere;break-inside:avoid;margin:3px 0}footer{margin-top:28px;border-top:1px solid #dce0e5;padding-top:10px}</style></head><body><header><div><small>${esc(issuer || l.issuer)}</small><h1>${esc(l.title)}</h1></div><div><strong>${esc(number)}</strong><br>${esc(new Date(issuedAt).toLocaleDateString(l.day))}</div></header><div class="parties">${party("client", client)}${party("site", site)}${party("order", number)}</div><div class="lead">${head.slice(1).map((h) => `<p>${esc(h)}</p>`).join("")}</div>${body}<footer><small>${esc(l.revision)} ${esc(revision)} · ${esc(l.local)}</small></footer></body></html>`;
}
