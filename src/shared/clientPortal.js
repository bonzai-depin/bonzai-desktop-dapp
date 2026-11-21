/**
 * What a client of the maintenance company may see about its own sites: the
 * preventive planning and the list of work orders with their state. Nothing
 * here carries prices, staff names, internal notes or another client's data.
 */
export const CLIENT_STATES = Object.freeze({
  received: ["Acknowledged", "Prise en compte"],
  working: ["Work in progress", "Intervention en cours"],
  finished: ["Work finished", "Travaux terminés"],
  quote_needed: ["Quote being prepared", "Devis en préparation"],
  quote_ready: ["Quote being prepared", "Devis en préparation"],
  approval: ["Awaiting your approval", "En attente de votre accord"],
  order: ["Order received", "Commande reçue"],
  service: ["Service acceptance requested", "Service fait demandé"],
  billing: ["Finished, invoicing", "Terminée, facturation"],
  closed: ["Closed", "Clôturée"],
  cancelled: ["Cancelled", "Annulée"],
});
/** The same colours as the team's own table, so both sides read one legend. */
export const CLIENT_STATE_COLORS = Object.freeze({
  received: "#ffffff", working: "#16a34a", finished: "#cbd5e1", closed: "#52525b",
  quote_needed: "#eab308", quote_ready: "#ef4444", approval: "#38bdf8", order: "#1d4ed8",
  service: "#a855f7", billing: "#a16207", cancelled: "#94a3b8",
});
const fr = (locale) => String(locale || "fr").startsWith("fr");
const pick = (pair, locale) => pair[fr(locale) ? 1 : 0];
export const clientStateLabel = (code, locale) => pick(CLIENT_STATES[code] || CLIENT_STATES.received, locale);
export const kindLabel = (type, locale) =>
  pick(type === "preventive" ? ["Preventive", "Préventif"] : ["Corrective", "Correctif"], locale);

/**
 * Export columns. Keys are stable identifiers a third-party CMMS can map once;
 * dates are ISO 8601 days, `type` and `status_code` are fixed vocabularies.
 */
export const CLIENT_EXPORT_COLUMNS = Object.freeze([
  ["reference", ["Reference", "Référence"]],
  ["client_reference", ["Client order number", "N° OI client"]],
  ["type", ["Type", "Nature"]],
  ["status_code", ["Status code", "Code état"]],
  ["status", ["Status", "État"]],
  ["site_code", ["Site code", "Code site"]],
  ["site", ["Site", "Site"]],
  ["location", ["Building / room", "Bâtiment / local"]],
  ["equipment", ["Equipment", "Équipement"]],
  ["title", ["Subject", "Objet"]],
  ["requested_on", ["Requested on", "Demandé le"]],
  ["planned_on", ["Planned on", "Prévu le"]],
  ["finished_on", ["Finished on", "Terminé le"]],
  ["closed_on", ["Closed on", "Clôturé le"]],
]);
export function clientExportRows(orders, locale) {
  return orders.map((o) => ({
    reference: o.reference,
    client_reference: o.clientReference || "",
    type: o.type,
    status_code: o.state,
    status: clientStateLabel(o.state, locale),
    site_code: o.siteCode || "",
    site: o.site,
    location: o.location || "",
    equipment: o.equipment || "",
    title: o.title,
    requested_on: o.requestedOn || "",
    planned_on: o.plannedOn || "",
    finished_on: o.finishedOn || "",
    closed_on: o.closedOn || "",
  }));
}
/** RFC 4180 CSV with a header row; a UTF-8 byte-order mark lets spreadsheet tools read accents. */
export function clientCsv(orders, locale, { labels = false } = {}) {
  const cell = (v) => {
    const text = String(v ?? "");
    // A leading formula character would be executed by a spreadsheet: neutralise it.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = CLIENT_EXPORT_COLUMNS.map(([key, label]) => (labels ? pick(label, locale) : key));
  const lines = clientExportRows(orders, locale).map((row) => CLIENT_EXPORT_COLUMNS.map(([key]) => cell(row[key])).join(","));
  return "﻿" + [head.map(cell).join(","), ...lines].join("\r\n") + "\r\n";
}
/** Two sheets for a workbook export: the preventive planning, then every work order. */
export function clientWorkbookSheets(view, locale) {
  const header = CLIENT_EXPORT_COLUMNS.map(([key]) => key);
  const rows = (orders) => clientExportRows(orders, locale).map((row) => header.map((key) => row[key]));
  return [
    { name: fr(locale) ? "Planning préventif" : "Preventive planning", rows: [header, ...rows(view.planning)] },
    { name: fr(locale) ? "Interventions" : "Work orders", rows: [header, ...rows(view.workOrders)] },
  ];
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso, locale) =>
  iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(fr(locale) ? "fr-FR" : "en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

/** A self-contained, script-free page: it can be shown in the app, served or archived as is. */
export function clientPortalHtml(view, locale = "fr", { downloads = false } = {}) {
  const t = (en, french) => (fr(locale) ? french : en);
  const state = (o) =>
    `<span class="state"><i style="background:${CLIENT_STATE_COLORS[o.state] || "#fff"}"></i>${esc(clientStateLabel(o.state, locale))}</span>`;
  const kind = (o) => `<span class="kind kind-${esc(o.type)}">${esc(kindLabel(o.type, locale))}</span>`;
  const place = (o) => `${esc(o.site)}${o.location ? `<small>${esc(o.location)}</small>` : ""}`;
  const table = (orders, columns, empty) =>
    orders.length
      ? `<div class="wrap"><table><thead><tr>${columns.map((c) => `<th>${esc(c[0])}</th>`).join("")}</tr></thead><tbody>${orders
          .map((o) => `<tr>${columns.map((c) => `<td>${c[1](o)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`
      : `<p class="empty">${esc(empty)}</p>`;
  const subject = (o) => `<strong>${esc(o.title)}</strong>${o.equipment ? `<small>${esc(o.equipment)}</small>` : ""}`;
  const legend = Object.keys(CLIENT_STATES)
    .filter((code, i, all) => all.findIndex((c) => CLIENT_STATES[c][0] === CLIENT_STATES[code][0]) === i)
    .map((code) => `<span class="state"><i style="background:${CLIENT_STATE_COLORS[code]}"></i>${esc(clientStateLabel(code, locale))}</span>`)
    .join("");
  return `<!doctype html><html lang="${fr(locale) ? "fr" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(view.client.name)} — ${esc(t("Maintenance follow-up", "Suivi de maintenance"))}</title><style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--fg:#14171c;--mid:#4b5563;--line:#d7dbe2}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--fg:#f2f4f7;--mid:#aab2bf;--line:#2a2f38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:24px;line-height:1.2;margin:0 0 4px}h2{font-size:17px;margin:32px 0 12px}
.meta{color:var(--mid);margin:0 0 16px}.legend{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:13px;color:var(--mid)}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}table{width:100%;border-collapse:collapse;min-width:640px}
th,td{padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}th{font-size:12px;color:var(--mid);font-weight:600}tr:last-child td{border-bottom:0}
small{display:block;color:var(--mid);font-size:13px}.state{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}.state i{width:10px;height:10px;border-radius:50%;border:1px solid var(--mid);flex:0 0 auto}
.kind{display:inline-block;padding:1px 8px;border:1px solid var(--line);border-radius:6px;font-size:12px;font-weight:600;white-space:nowrap}.kind-preventive{border-color:var(--fg)}.kind-corrective{border-style:dashed}
.files{margin:16px 0 0}.files a{color:inherit;font-weight:600}.empty{color:var(--mid);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0}
</style></head><body><main>
<h1>${esc(view.client.name)}</h1>
<p class="meta">${esc(t("Maintenance follow-up by", "Suivi de maintenance par"))} ${esc(view.provider)} · ${esc(t("updated", "mis à jour le"))} ${esc(day(view.generatedOn, locale))} · ${view.sites.length} ${esc(t("site(s)", "site(s)"))}</p>
<div class="legend">${legend}</div>${downloads ? `<p class="files">${esc(t("Export for your own CMMS:", "Export pour votre GMAO :"))} <a href="planning.csv">${esc(t("preventive planning (CSV)", "planning préventif (CSV)"))}</a> · <a href="interventions.csv">${esc(t("work orders (CSV)", "interventions (CSV)"))}</a> · <a href="suivi.xlsx">${esc(t("full workbook (XLSX)", "classeur complet (XLSX)"))}</a></p>` : ""}
<h2>${esc(t("Preventive planning", "Planning préventif"))}</h2>
${table(view.planning, [[t("Planned on", "Prévu le"), (o) => esc(day(o.plannedOn, locale))], [t("Site", "Site"), place], [t("Subject", "Objet"), subject], [t("Status", "État"), state]], t("No preventive visit is planned.", "Aucun passage préventif n’est planifié."))}
<h2>${esc(t("Work orders", "Interventions"))}</h2>
${table(view.workOrders, [[t("Reference", "Référence"), (o) => `${esc(o.clientReference || o.reference)}<small>${kind(o)}</small>`], [t("Site", "Site"), place], [t("Subject", "Objet"), subject], [t("Requested / planned", "Demandé / prévu"), (o) => `${esc(day(o.requestedOn, locale))}<small>${esc(day(o.plannedOn, locale))}</small>`], [t("Status", "État"), state]], t("No work order yet.", "Aucune intervention pour le moment."))}
</main></body></html>`;
}
