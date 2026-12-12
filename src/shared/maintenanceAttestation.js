/**
 * The two-year maintenance of heating and cooling systems, read from the work orders: for each piece of equipment,
 * the last completed preventive work order, the day the next one falls due, and the attestation the owner hands
 * the client after a visit, prepared from that work order.
 *
 * What the attestation holds follows annex 3 of the order of 24 July 2020 on the maintenance of thermodynamic
 * systems of 4 to 70 kW, read on 12 December 2026 (docs/CMMS_MAINTENANCE_ATTESTATION.md says where, and what was
 * not read). The page carries each of its thirteen items: filled where the dossier holds it, left as a blank line
 * to complete by hand where it does not. It is a preparation: people complete, check and sign it. Nothing is sent.
 *
 * Nothing is assumed either way:
 *  - an equipment whose power is not on record is listed apart ("unknown"), not taken as inside or outside the rule;
 *  - an equipment with no completed preventive work order is named as such: it has no "last maintenance", and no
 *    attestation can be prepared for it.
 */
export const ATTESTATION_KW = Object.freeze({ from: 4, to: 70 });
export const MAINTENANCE_MONTHS = 24;
/** Days after the visit within which the attestation is handed to the client. */
export const ATTESTATION_DAYS = 15;
/** Items of the attestation the dossier never holds: always a blank to complete by hand. */
export const BY_HAND = Object.freeze(["energy", "commissioned", "checks", "instruments", "measures", "faults", "actions", "advice"]);
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const realDay = (date) => { const m = DAY.exec(String(date || "")); return !!m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === date; };

/** A calendar day some months later; the 29th, 30th or 31st of a month that has none becomes its last day. */
export function monthsLater(date, months) {
  if (!realDay(date)) return "";
  const [y, m, d] = date.split("-").map(Number), first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/** A calendar day some days later. */
export function daysLater(date, days) {
  if (!realDay(date)) return "";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Where an equipment stands against the rule's power range: "in", "out", or "unknown" with no power on record. */
export function powerScope(powerKw) {
  const kw = powerKw === "" || powerKw == null ? NaN : Number(powerKw);
  if (!Number.isFinite(kw) || kw <= 0) return "unknown";
  return kw >= ATTESTATION_KW.from && kw <= ATTESTATION_KW.to ? "in" : "out";
}

/**
 * @param equipment `{ assetId, siteId, equipment, site, siteAddress, room, brand, model, serial, client, clientAddress, powerKw }`
 * @param orders completed preventive work orders, `{ id, order, assetId, date, technician, notes, here }` (`date` is
 *   the day it was completed, on the site's clock; `here` says the visit was carried out through the product, its
 *   work order opened before it was completed, and not filed afterwards from an archive)
 * @param prepared attestations already prepared here, `{ workOrderId, date, by }`, in the order they were made
 * @param today "YYYY-MM-DD", on the same clock
 * @returns one row per equipment inside the range or of unknown power, ordered by site then equipment:
 *   `{ ...equipment, powerKw, scope, last: { workOrderId, order, date, technician, notes, here } | null, dueDate, late,
 *   attestBy, prepared: { date, by } | null, earlier: [{ workOrderId, order, date }] }`
 */
export function maintenanceStanding({ equipment = [], orders = [], prepared = [], today = "" } = {}) {
  const byAsset = new Map(), made = new Map();
  for (const o of orders) if (o?.assetId && realDay(o.date)) byAsset.set(o.assetId, [...(byAsset.get(o.assetId) || []), o]);
  for (const p of prepared) if (p?.workOrderId) made.set(p.workOrderId, { date: realDay(p.date) ? p.date : "", by: String(p.by || "") });
  const text = (v) => String(v ?? "").trim();
  return equipment.filter((e) => e?.assetId && powerScope(e.powerKw) !== "out").map((e) => {
    const done = (byAsset.get(e.assetId) || []).sort((a, b) => b.date.localeCompare(a.date) || String(b.order).localeCompare(String(a.order)));
    const cite = (o) => ({ workOrderId: o.id, order: o.order || "", date: o.date });
    const last = done[0] ? { ...cite(done[0]), technician: done[0].technician || "", notes: done[0].notes || "", here: done[0].here === true } : null;
    const dueDate = last ? monthsLater(last.date, MAINTENANCE_MONTHS) : "";
    return { assetId: e.assetId, siteId: e.siteId || null, equipment: text(e.equipment), site: text(e.site), siteAddress: text(e.siteAddress), room: text(e.room), brand: text(e.brand), model: text(e.model), serial: text(e.serial), client: text(e.client), clientAddress: text(e.clientAddress),
      powerKw: powerScope(e.powerKw) === "unknown" ? null : Number(e.powerKw), scope: powerScope(e.powerKw),
      last, dueDate, late: last && realDay(today) ? today > dueDate : null, attestBy: last ? daysLater(last.date, ATTESTATION_DAYS) : "", prepared: (last && made.get(last.workOrderId)) || null, earlier: done.slice(1).map(cite) };
  }).sort((a, b) => a.site.localeCompare(b.site) || a.equipment.localeCompare(b.equipment) || a.assetId.localeCompare(b.assetId));
}

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** The words the document needs, each a key of `words`; a missing one fails loudly instead of printing a blank. */
export const ATTESTATION_WORDS = Object.freeze(["title", "subtitle", "draft", "holder", "place", "room", "system", "brand", "model", "energy", "serial", "commissioned", "power", "previous", "noPrevious", "operator", "siret", "technician", "visit", "order",
  "report", "noReport", "checks", "instruments", "measures", "faults", "actions", "advice", "sign", "next", "footer"]);
// The typeface of the printed page: the product's own, handed over as the bundled file itself (a TrueType file as a
// data URL). Nothing else is taken for one: no address to fetch, no other kind of content, nothing oversized. Without
// it the page still prints, in the system's typeface.
const FONT_MAX = 1500000;
export const pageFont = (value) => (typeof value === "string" && value.length <= FONT_MAX && /^data:font\/ttf;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : "");
const SYSTEM = "system-ui,-apple-system,'Segoe UI',sans-serif";
const STYLE = "@page{size:A4;margin:12mm 16mm}*{box-sizing:border-box}body{font:9.5pt/1.4 var(--face);color:#111;margin:0}h1{font-size:17pt;line-height:1.2;margin:0}.sub{margin:1mm 0 4mm;color:#333}"
  + ".draft{border:1px solid #111;padding:2mm 3mm;margin:0 0 4mm;font-size:9pt}h2{font-size:10pt;margin:3.5mm 0 1mm;padding-bottom:1mm;border-bottom:1px solid #111}table{border-collapse:collapse;width:100%;table-layout:fixed}"
  + "th{text-align:left;font-weight:600;width:76mm;vertical-align:top;padding:1mm 3mm 1mm 0}td{padding:1mm 0;vertical-align:top;overflow-wrap:anywhere}.pairs th{width:42mm}.pairs td{padding-right:4mm}"
  + ".blank{display:block;height:1.4em;border-bottom:1px dotted #555}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.said{border-left:2px solid #111;padding-left:3mm;margin-top:2mm}.boxes{display:grid;grid-template-columns:1fr 1fr;gap:2mm;margin-top:3mm}.box{border:1px solid #777;min-height:20mm;padding:1.5mm 2.5mm;break-inside:avoid}"
  + ".box b,.sign b{font-weight:600}.sign{margin-top:3mm;border:1px solid #111;min-height:20mm;padding:1.5mm 2.5mm;break-inside:avoid}.next{margin-top:3mm}footer{margin-top:2mm;font-size:8pt;color:#444}";

/**
 * The attestation of one equipment's last maintenance, as a self-contained page (no script, no remote resource,
 * every value escaped). `words` are the reader's; `day` and `number` word a date and a figure in their language.
 * An item the dossier does not hold is a blank line or an empty box: it is completed by hand, never guessed.
 */
export function attestationHtml({ row, operator = {}, words = {}, lang = "fr", day = (d) => d, number = (n) => String(n), font = "" } = {}) {
  if (!row?.last) throw new Error("No completed maintenance is on record for this equipment.");
  for (const key of ATTESTATION_WORDS) if (!String(words[key] ?? "").trim()) throw new Error(`The document lacks its words: ${key}.`);
  const join = (...parts) => parts.map((v) => String(v ?? "").trim()).filter(Boolean).join(", ");
  const cell = (label, value) => { const v = String(value ?? "").trim(); return `<th>${esc(label)}</th>${v ? `<td>${esc(v)}</td>` : '<td><span class="blank"></span></td>'}`; };
  const line = (label, value) => `<tr>${cell(label, value)}</tr>`;
  const notes = String(row.last.notes || "").trim(), previous = row.earlier?.[0], face = pageFont(font);
  const typeface = face ? `@font-face{font-family:'Fira Sans';font-weight:400;font-style:normal;src:url(${face}) format('truetype')}:root{--face:'Fira Sans',${SYSTEM}}` : `:root{--face:${SYSTEM}}`;
  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'${face ? "; font-src data:" : ""}"><title>${esc(words.title)}</title><style>${typeface}${STYLE}</style></head><body>`
    + `<h1>${esc(words.title)}</h1><p class="sub">${esc(words.subtitle)}</p><p class="draft">${esc(words.draft)}</p>`
    + `<table>${line(words.holder, join(row.client, row.clientAddress))}${line(words.place, join(row.site, row.siteAddress))}${line(words.room, row.room)}</table>`
    + `<h2>${esc(words.system)}${row.equipment ? ` · ${esc(row.equipment)}` : ""}</h2><table class="pairs"><tr>${cell(words.brand, row.brand)}${cell(words.model, row.model)}</tr><tr>${cell(words.serial, row.serial)}${cell(words.power, row.powerKw == null ? "" : `${number(row.powerKw)} kW`)}</tr>`
    + `<tr>${cell(words.energy, "")}${cell(words.commissioned, "")}</tr></table>`
    + `<h2>${esc(words.visit)} · ${esc(day(row.last.date))}</h2><table>${line(words.order, row.last.order)}${line(words.previous, previous ? day(previous.date) : words.noPrevious)}${line(words.operator, join(operator.name, operator.address))}${line(words.siret, operator.siret)}${line(words.technician, row.last.technician)}</table>`
    + `<h2>${esc(words.report)}</h2><p class="said">${esc(notes || words.noReport)}</p>`
    // The six items the technician's report answers on such a visit: printed as written, blank where left empty.
    + `<div class="boxes">${["checks", "instruments", "measures", "faults", "actions", "advice"].map((key) => { const said = String(row.last.annex?.[key] || "").trim(); return `<div class="box"><b>${esc(words[key])}</b>${said ? `<p>${esc(said)}</p>` : ""}</div>`; }).join("")}</div>`
    + `<div class="sign"><b>${esc(words.sign)}</b>${row.last.technician ? `<p>${esc(row.last.technician)}</p>` : ""}</div>`
    + `<p class="next"><b>${esc(words.next)}</b> ${esc(day(row.dueDate))}</p><footer>${esc(words.footer)}</footer></body></html>`;
}
