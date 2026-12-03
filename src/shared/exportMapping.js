/**
 * A client's own layout for the files exported to them. Their maintenance software, or the
 * spreadsheet they keep, expects their column names, their order, their date format and their
 * words for a type or a state. The owner describes that layout once per client; the export then
 * also produces files in it.
 *
 * It names no software: no other vendor's import format is assumed here. A layout only rearranges
 * and renames what the standard export already shows that client. It cannot add a field the
 * client view does not carry (no price, no technician, no internal note).
 */
import { CLIENT_EXPORT_COLUMNS, CLIENT_STATES, clientExportRows } from "./clientPortal.js";

export const MAPPING_LIMITS = Object.freeze({ columns: 30, header: 80, value: 80 });
export const MAPPING_FIELDS = Object.freeze(CLIENT_EXPORT_COLUMNS.map(([key]) => key));
export const MAPPING_DATES = Object.freeze(["iso", "dmy", "mdy"]);
export const MAPPING_DELIMITERS = Object.freeze([",", ";", "\t"]);
export const MAPPING_TYPES = Object.freeze(["preventive", "corrective"]);
export const MAPPING_STATES = Object.freeze(Object.keys(CLIENT_STATES));
const DATE_FIELDS = new Set(["requested_on", "planned_on", "finished_on", "closed_on"]);
const clean = (v, n) => String(v ?? "").normalize("NFKC").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * What may be kept of a layout. Throws with a plain reason when it cannot be used.
 * A column is a field of the export under the client's header, or a fixed text (a supplier code
 * the client wants on every line).
 */
export function normalizeMapping(input = {}) {
  const columns = (Array.isArray(input.columns) ? input.columns : []).slice(0, MAPPING_LIMITS.columns + 1).map((c) => {
    const header = clean(c?.header, MAPPING_LIMITS.header);
    if (!header) throw new Error("Every column needs a name.");
    if (c?.field) { if (!MAPPING_FIELDS.includes(c.field)) throw new Error("Unknown export field."); return { header, field: c.field }; }
    return { header, fixed: clean(c?.fixed, MAPPING_LIMITS.value) };
  });
  if (!columns.length) throw new Error("Add at least one column.");
  if (columns.length > MAPPING_LIMITS.columns) throw new Error("A layout holds 30 columns at most.");
  if (new Set(columns.map((c) => c.header.toLowerCase())).size !== columns.length) throw new Error("Two columns have the same name.");
  if (!columns.some((c) => c.field)) throw new Error("A layout needs at least one field of the export.");
  const words = (known, given) => Object.fromEntries(known.map((code) => [code, clean(given?.[code], MAPPING_LIMITS.value)]).filter(([, v]) => v));
  return {
    columns,
    dateFormat: MAPPING_DATES.includes(input.dateFormat) ? input.dateFormat : "iso",
    delimiter: MAPPING_DELIMITERS.includes(input.delimiter) ? input.delimiter : ",",
    values: { type: words(MAPPING_TYPES, input.values?.type), status_code: words(MAPPING_STATES, input.values?.status_code) },
  };
}

const day = (iso, format) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return !m ? iso || "" : format === "dmy" ? `${m[3]}/${m[2]}/${m[1]}` : format === "mdy" ? `${m[2]}/${m[3]}/${m[1]}` : iso; };

/** Header and rows of the orders in the client's layout. */
export function mappedRows(orders, mapping, locale) {
  const m = normalizeMapping(mapping), rows = clientExportRows(orders, locale);
  const value = (row, c) => {
    if (!c.field) return c.fixed;
    const v = row[c.field];
    if (DATE_FIELDS.has(c.field)) return day(v, m.dateFormat);
    return m.values[c.field]?.[v] || v;
  };
  return [m.columns.map((c) => c.header), ...rows.map((row) => m.columns.map((c) => value(row, c)))];
}

/** The same as delimited text, with the client's separator. Formula characters are neutralised. */
export function mappedCsv(orders, mapping, locale) {
  const m = normalizeMapping(mapping);
  const cell = (v) => {
    const text = String(v ?? ""), safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return safe.includes(m.delimiter) || /["\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + mappedRows(orders, m, locale).map((row) => row.map(cell).join(m.delimiter)).join("\r\n") + "\r\n";
}
