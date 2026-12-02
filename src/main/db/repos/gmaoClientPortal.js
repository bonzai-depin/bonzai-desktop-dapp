import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import { camel } from "./gmaoOperations.js";
import * as casework from "./gmaoCasework.js";
import { interventionProgress } from "../../../services/company/gmaoProcess.js";
import { clientCsv, clientWorkbookSheets, clientPortalHtml, clientBrief, clientBriefSentence, clientTimeline, clientCalendar } from "../../../shared/clientPortal.js";

const isoDay = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().slice(0, 10) : null);

/**
 * The read model shown to one client: its own sites, the preventive planning and
 * every work order with its state. Built from an allow-list of fields, so adding
 * a column to a work order never widens what a client can see.
 */
export function clientView(companyId, clientId, now = Date.now()) {
  const { db } = get();
  const client = owned("gmao_clients", companyId, clientId);
  const sites = db.prepare("SELECT * FROM gmao_sites WHERE company_id=? AND client_id=? ORDER BY name").all(companyId, clientId);
  const provider = db.prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name || "";
  const empty = { client: { name: client.name }, provider, generatedOn: isoDay(now), sites: [], planning: [], workOrders: [], requests: [], reports: [] };
  if (!sites.length) return empty;
  const marks = sites.map(() => "?").join(","),
    ids = sites.map((s) => s.id);
  const rows = db.prepare(`SELECT * FROM gmao_work_orders WHERE company_id=? AND site_id IN (${marks}) ORDER BY COALESCE(scheduled_at, preventive_due_at, received_at, reported_at) DESC`).all(companyId, ...ids);
  const orderIds = new Set(rows.map((r) => r.id));
  const related = (table) => db.prepare(`SELECT * FROM ${table} WHERE company_id=?`).all(companyId).filter((r) => orderIds.has(r.work_order_id)).map(camel);
  const data = {
    events: related("gmao_work_order_events").map((e) => ({ ...e, evidence: typeof e.evidence === "string" ? JSON.parse(e.evidence || "null") : e.evidence })),
    quotes: related("gmao_quotes"),
    attachmentSheets: related("gmao_attachment_sheets"),
    procurements: related("gmao_procurements"),
    casework: { records: casework.snapshot(companyId).records.filter((r) => orderIds.has(r.workOrderId)) },
  };
  const assets = new Map(db.prepare("SELECT id, asset_code, equipment_type FROM gmao_assets WHERE company_id=?").all(companyId).map((a) => [a.id, a]));
  const site = new Map(sites.map((s) => [s.id, s]));
  // The history a client reads: the day each state was reached. Actors, notes and hours stay here.
  const changes = new Map();
  for (const e of data.events) if (e.toStatus && e.toStatus !== e.fromStatus) changes.set(e.workOrderId, [...(changes.get(e.workOrderId) || []), { status: e.toStatus, on: isoDay(e.happenedAt) }]);
  const shown = new Map();
  const workOrders = rows.map((row) => {
    const wo = camel(row),
      progress = interventionProgress(wo, data),
      asset = assets.get(row.asset_id);
    const order = {
      reference: row.work_order_number,
      clientReference: row.client_oi_number || "",
      type: row.type === "preventive" ? "preventive" : "corrective",
      state: progress.declared?.code || progress.code,
      site: site.get(row.site_id).name,
      siteCode: site.get(row.site_id).trigram,
      location: row.location_detail || "",
      equipment: asset ? [asset.asset_code, asset.equipment_type].filter(Boolean).join(" · ") : "",
      title: row.title,
      requestedOn: isoDay(row.received_at || row.reported_at),
      plannedOn: isoDay(row.scheduled_at || row.preventive_due_at),
      finishedOn: isoDay(row.restored_at),
      closedOn: isoDay(row.completed_at),
      timeline: clientTimeline(isoDay(row.received_at || row.reported_at), changes.get(row.id) || []),
    };
    shown.set(row.id, order);
    return order;
  });
  // What this client asked through its link: its own words, the day, and the state of the work
  // order the request became. A request the team did not take up is not listed.
  const requests = db.prepare("SELECT * FROM gmao_client_requests WHERE company_id=? AND client_id=? AND status IN ('received','accepted') ORDER BY created_at DESC LIMIT 20").all(companyId, clientId).flatMap((r) => {
    const order = r.work_order_id ? shown.get(r.work_order_id) : null, subject = String(JSON.parse(r.data || "{}").subject || "");
    if (r.status === "accepted" && !order) return [];
    return [{ subject, receivedOn: isoDay(r.created_at), status: r.status, reference: order ? order.clientReference || order.reference : "", state: order ? order.state : "" }];
  });
  return {
    ...empty,
    sites: sites.map((s) => ({ name: s.name, code: s.trigram })),
    // The planning is the preventive work, soonest first; cancelled visits are not planned.
    planning: workOrders.filter((o) => o.type === "preventive" && o.plannedOn && o.state !== "cancelled").sort((a, b) => a.plannedOn.localeCompare(b.plannedOn)),
    workOrders,
    requests,
    // Monthly reports the owner approved for this client, newest first: the month only.
    reports: db.prepare("SELECT request_key FROM gmao_actions WHERE company_id=? AND kind='report' AND client_id=? AND status='done' ORDER BY request_key DESC LIMIT 24").all(companyId, clientId).map((r) => ({ key: r.request_key.slice(-7) })),
  };
}

/** The same view as a page and as files a third-party CMMS can import. */
export function exportClientView(companyId, clientId, options = {}) {
  const view = clientView(companyId, clientId),
    locale = options.locale || "fr",
    stem = `suivi-${view.client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "client"}-${view.generatedOn}`;
  return {
    view,
    brief: { ...clientBrief(view), sentence: clientBriefSentence(clientBrief(view), locale) },
    html: clientPortalHtml(view, locale),
    files: {
      planningCsv: { filename: `${stem}-planning.csv`, mimeType: "text/csv;charset=utf-8", csv: clientCsv(view.planning, locale) },
      workOrdersCsv: { filename: `${stem}-interventions.csv`, mimeType: "text/csv;charset=utf-8", csv: clientCsv(view.workOrders, locale) },
      workbook: { filename: `${stem}.xlsx`, sheets: clientWorkbookSheets(view, locale) },
      calendar: { filename: `${stem}-planning.ics`, mimeType: "text/calendar;charset=utf-8", ics: clientCalendar(view, locale) },
    },
  };
}
