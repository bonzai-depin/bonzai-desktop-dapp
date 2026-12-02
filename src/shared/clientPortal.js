/**
 * What a client of the maintenance company may see about its own sites: the
 * preventive planning and the list of work orders with their state. Nothing
 * here carries prices, staff names, internal notes or another client's data.
 */
/**
 * The page speaks the seven languages of the application. Every label is one row in the order of
 * `CLIENT_LOCALES`; a client's own words (titles, sites, equipment) are never translated.
 */
export const CLIENT_LOCALES = Object.freeze(["en", "fr", "zh", "ko", "ja", "es", "ru"]);
export const CLIENT_LOCALE_NAMES = Object.freeze({ en: "English", fr: "Français", zh: "中文", ko: "한국어", ja: "日本語", es: "Español", ru: "Русский" });
/** A supported language for any tag: its primary subtag when known, French when none is given, English otherwise. */
export function clientLocale(tag) {
  const primary = String(tag || "").trim().toLowerCase().split(/[-_]/)[0];
  return !primary ? "fr" : CLIENT_LOCALES.includes(primary) ? primary : "en";
}
/**
 * The language of a remote visit. The visitor's explicit choice on the page wins; otherwise the
 * browser's preferred languages are tried in their stated order of preference; a browser that
 * states none gets French, and one that states only others gets English.
 */
export function chooseClientLocale(chosen, acceptLanguage) {
  const explicit = String(chosen || "").toLowerCase();
  if (CLIENT_LOCALES.includes(explicit)) return explicit;
  const wanted = String(acceptLanguage || "").slice(0, 400).split(",")
    .map((part, index) => { const [tag, ...params] = part.trim().split(";"); const q = params.map((x) => /^\s*q=([0-9.]+)\s*$/.exec(x)).find(Boolean); return { tag: tag.trim().toLowerCase(), q: q ? Number(q[1]) : 1, index }; })
    .filter((x) => /^[a-z]{2,3}(-[a-z0-9]+)*$/.test(x.tag) && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  if (!wanted.length) return "fr";
  return wanted.map((x) => x.tag.split("-")[0]).find((x) => CLIENT_LOCALES.includes(x)) || "en";
}
export const CLIENT_STATES = Object.freeze({
  received: ["Acknowledged", "Prise en compte", "已受理", "접수됨", "受付済み", "Recibida", "Принята"],
  working: ["Work in progress", "Intervention en cours", "施工中", "작업 진행 중", "作業中", "Intervención en curso", "Работы выполняются"],
  finished: ["Work finished", "Travaux terminés", "施工完成", "작업 완료", "作業完了", "Trabajos terminados", "Работы завершены"],
  quote_needed: ["Quote being prepared", "Devis en préparation", "报价准备中", "견적 준비 중", "見積作成中", "Presupuesto en preparación", "Смета готовится"],
  quote_ready: ["Quote being prepared", "Devis en préparation", "报价准备中", "견적 준비 중", "見積作成中", "Presupuesto en preparación", "Смета готовится"],
  approval: ["Awaiting your approval", "En attente de votre accord", "等待您批准", "승인 대기 중", "承認待ち", "A la espera de su aprobación", "Ждёт вашего согласия"],
  order: ["Order received", "Commande reçue", "已收到订单", "주문 접수", "注文受領", "Pedido recibido", "Заказ получен"],
  service: ["Service acceptance requested", "Service fait demandé", "已申请验收", "검수 요청됨", "検収依頼済み", "Conformidad del servicio solicitada", "Запрошена приёмка работ"],
  billing: ["Finished, invoicing", "Terminée, facturation", "已完成，开票中", "완료, 청구 중", "完了、請求手続き中", "Terminada, en facturación", "Завершена, выставляется счёт"],
  closed: ["Closed", "Clôturée", "已关闭", "종료", "クローズ", "Cerrada", "Закрыта"],
  cancelled: ["Cancelled", "Annulée", "已取消", "취소됨", "キャンセル", "Cancelada", "Отменена"],
});
/** The same colours as the team's own table, so both sides read one legend. */
export const CLIENT_STATE_COLORS = Object.freeze({
  received: "#ffffff", working: "#16a34a", finished: "#cbd5e1", closed: "#52525b",
  quote_needed: "#eab308", quote_ready: "#ef4444", approval: "#38bdf8", order: "#1d4ed8",
  service: "#a855f7", billing: "#a16207", cancelled: "#94a3b8",
});
const pick = (row, locale) => row[CLIENT_LOCALES.indexOf(clientLocale(locale))] ?? row[0];
export const clientStateLabel = (code, locale) => pick(CLIENT_STATES[code] || CLIENT_STATES.received, locale);
export const kindLabel = (type, locale) =>
  pick(type === "preventive" ? ["Preventive", "Préventif", "预防", "예방", "予防", "Preventivo", "Профилактика"] : ["Corrective", "Correctif", "纠正", "수리", "修理", "Correctivo", "Ремонт"], locale);

/**
 * Export columns. Keys are stable identifiers a third-party CMMS can map once;
 * dates are ISO 8601 days, `type` and `status_code` are fixed vocabularies.
 */
export const CLIENT_EXPORT_COLUMNS = Object.freeze([
  ["reference", ["Reference", "Référence", "编号", "번호", "番号", "Referencia", "Номер"]],
  ["client_reference", ["Client order number", "N° OI client", "客户订单号", "고객 주문 번호", "顧客注文番号", "N.º de orden del cliente", "Номер заказа клиента"]],
  ["type", ["Type", "Nature", "类型", "유형", "種別", "Tipo", "Вид"]],
  ["status_code", ["Status code", "Code état", "状态代码", "상태 코드", "状態コード", "Código de estado", "Код состояния"]],
  ["status", ["Status", "État", "状态", "상태", "状態", "Estado", "Состояние"]],
  ["site_code", ["Site code", "Code site", "场所代码", "현장 코드", "拠点コード", "Código del sitio", "Код объекта"]],
  ["site", ["Site", "Site", "场所", "현장", "拠点", "Sitio", "Объект"]],
  ["location", ["Building / room", "Bâtiment / local", "楼栋 / 房间", "건물 / 실", "建物 / 部屋", "Edificio / local", "Здание / помещение"]],
  ["equipment", ["Equipment", "Équipement", "设备", "장비", "機器", "Equipo", "Оборудование"]],
  ["title", ["Subject", "Objet", "主题", "제목", "件名", "Asunto", "Тема"]],
  ["requested_on", ["Requested on", "Demandé le", "请求日期", "요청일", "依頼日", "Solicitado el", "Дата заявки"]],
  ["planned_on", ["Planned on", "Prévu le", "计划日期", "예정일", "予定日", "Previsto el", "Запланировано на"]],
  ["finished_on", ["Finished on", "Terminé le", "完成日期", "완료일", "完了日", "Terminado el", "Завершено"]],
  ["closed_on", ["Closed on", "Clôturé le", "关闭日期", "종료일", "クローズ日", "Cerrado el", "Закрыто"]],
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
    { name: pick(COPY.planning, locale), rows: [header, ...rows(view.planning)] },
    { name: pick(COPY.orders, locale), rows: [header, ...rows(view.workOrders)] },
  ];
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso, locale) =>
  iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(DATE_LOCALES[clientLocale(locale)], { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

const DATE_LOCALES = { en: "en-GB", fr: "fr-FR", zh: "zh-CN", ko: "ko-KR", ja: "ja-JP", es: "es-ES", ru: "ru-RU" };
const BRIEF = Object.freeze({
  waiting: ["Waiting on you", "En attente de votre part", "等待您处理", "고객 확인 대기", "お客様の確認待ち", "A la espera de su respuesta", "Ждут вашего ответа"],
  overdue: ["Behind schedule", "En retard sur le planning", "已逾期", "일정 지연", "予定より遅延", "Con retraso sobre el plan", "С опозданием от графика"],
  planned: ["Coming in the next 30 days", "Prévu dans les 30 jours", "未来 30 天内计划", "30일 내 예정", "30 日以内に予定", "Previsto en los próximos 30 días", "Запланировано на 30 дней"],
  ongoing: ["In progress", "En cours", "进行中", "진행 중", "進行中", "En curso", "В работе"],
  done: ["Finished in the last 30 days", "Terminé ces 30 derniers jours", "过去 30 天内完成", "최근 30일 내 완료", "直近 30 日に完了", "Terminado en los últimos 30 días", "Завершено за 30 дней"],
});
/** The sentences of the page. `{n}`, `{c}` and `{p}` are counts taken from the brief, nothing else. */
const COPY = Object.freeze({
  planning: ["Preventive planning", "Planning préventif", "预防计划", "예방 점검 계획", "予防点検計画", "Planificación preventiva", "График профилактики"],
  orders: ["Work orders", "Interventions", "工单", "작업", "作業", "Intervenciones", "Заявки"],
  none: ["No work is open on your sites.", "Aucune intervention en cours sur vos sites.", "您的场所目前没有进行中的工单。", "현재 귀사 현장에 진행 중인 작업이 없습니다.", "現在、お客様の拠点で進行中の作業はありません。", "No hay intervenciones en curso en sus sitios.", "На ваших объектах нет открытых заявок."],
  open: ["{n} open work order(s): {c} corrective, {p} preventive", "{n} intervention(s) en cours : {c} corrective(s), {p} préventive(s)", "进行中的工单 {n} 项：纠正 {c} 项，预防 {p} 项", "진행 중인 작업 {n}건: 수리 {c}건, 예방 {p}건", "進行中の作業 {n} 件：修理 {c} 件、予防 {p} 件", "{n} intervención(es) en curso: {c} correctiva(s), {p} preventiva(s)", "Открытых заявок: {n} (ремонт: {c}, профилактика: {p})"],
  waiting: ["{n} waiting on you", "{n} en attente de votre part", "{n} 项等待您处理", "고객 확인 대기 {n}건", "お客様の確認待ち {n} 件", "{n} a la espera de su respuesta", "ждут вашего ответа: {n}"],
  overdue: ["{n} behind schedule", "{n} en retard", "{n} 项已逾期", "지연 {n}건", "遅延 {n} 件", "{n} con retraso", "с опозданием: {n}"],
  planned: ["{n} planned in the next 30 days", "{n} prévue(s) dans les 30 jours", "{n} 项计划在 30 天内进行", "30일 내 예정 {n}건", "30 日以内に予定 {n} 件", "{n} prevista(s) en los próximos 30 días", "запланировано на 30 дней: {n}"],
  done: ["{n} finished in the last 30 days", "{n} terminée(s) ces 30 derniers jours", "{n} 项在过去 30 天内完成", "최근 30일 내 완료 {n}건", "直近 30 日に完了 {n} 件", "{n} terminada(s) en los últimos 30 días", "завершено за 30 дней: {n}"],
  join: ["; ", " ; ", "；", "; ", "、", "; ", "; "],
  stop: [".", ".", "。", ".", "。", ".", "."],
  followup: ["Maintenance follow-up", "Suivi de maintenance", "维护跟踪", "유지보수 현황", "メンテナンス状況", "Seguimiento de mantenimiento", "Ход обслуживания"],
  followupBy: ["Maintenance follow-up by", "Suivi de maintenance par", "维护服务方：", "유지보수 담당:", "メンテナンス担当：", "Seguimiento de mantenimiento por", "Обслуживание ведёт"],
  updated: ["updated", "mis à jour le", "更新于", "업데이트", "更新日", "actualizado el", "обновлено"],
  sites: ["site(s)", "site(s)", "个场所", "개 현장", "拠点", "sitio(s)", "объект(ов)"],
  corrective: ["corrective", "correctif", "纠正", "수리", "修理", "correctivo", "ремонт"],
  preventive: ["preventive", "préventif", "预防", "예방", "予防", "preventivo", "профилактика"],
  nothing: ["Nothing here.", "Rien ici.", "暂无内容。", "항목이 없습니다.", "該当なし。", "Nada aquí.", "Здесь пусто."],
  received: ["Your request was received. It will be handled once reviewed.", "Votre demande a bien été reçue. Elle sera traitée après examen.", "已收到您的请求，审核后将予以处理。", "요청이 접수되었습니다. 검토 후 처리됩니다.", "ご依頼を受け付けました。確認後に対応いたします。", "Su solicitud ha sido recibida. Se tratará una vez revisada.", "Ваш запрос получен. Он будет обработан после проверки."],
  report: ["Report a problem", "Signaler un problème", "报告问题", "문제 신고", "不具合を報告", "Informar de un problema", "Сообщить о проблеме"],
  subject: ["Subject", "Objet", "主题", "제목", "件名", "Asunto", "Тема"],
  site: ["Site", "Site", "场所", "현장", "拠点", "Sitio", "Объект"],
  details: ["Details", "Précisions", "详情", "상세 내용", "詳細", "Detalles", "Подробности"],
  send: ["Send", "Envoyer", "发送", "보내기", "送信", "Enviar", "Отправить"],
  exportFor: ["Export for your own CMMS:", "Export pour votre GMAO :", "导出到您自己的维护管理系统：", "자체 CMMS용 내보내기:", "自社 CMMS 向けエクスポート：", "Exportación para su propio GMAO:", "Экспорт для вашей системы ТОиР:"],
  fileplanning: ["preventive planning (CSV)", "planning préventif (CSV)", "预防计划 (CSV)", "예방 점검 계획 (CSV)", "予防点検計画 (CSV)", "planificación preventiva (CSV)", "график профилактики (CSV)"],
  fileorders: ["work orders (CSV)", "interventions (CSV)", "工单 (CSV)", "작업 (CSV)", "作業 (CSV)", "intervenciones (CSV)", "заявки (CSV)"],
  fileworkbook: ["full workbook (XLSX)", "classeur complet (XLSX)", "完整工作簿 (XLSX)", "전체 통합 문서 (XLSX)", "ブック全体 (XLSX)", "libro completo (XLSX)", "полная книга (XLSX)"],
  plannedOn: ["Planned on", "Prévu le", "计划日期", "예정일", "予定日", "Previsto el", "Запланировано на"],
  status: ["Status", "État", "状态", "상태", "状態", "Estado", "Состояние"],
  noPlanning: ["No preventive visit is planned.", "Aucun passage préventif n’est planifié.", "暂无计划中的预防巡检。", "예정된 예방 점검이 없습니다.", "予定された予防点検はありません。", "No hay visitas preventivas planificadas.", "Профилактических визитов не запланировано."],
  reference: ["Reference", "Référence", "编号", "번호", "番号", "Referencia", "Номер"],
  requestedPlanned: ["Requested / planned", "Demandé / prévu", "请求 / 计划", "요청 / 예정", "依頼 / 予定", "Solicitado / previsto", "Заявлено / запланировано"],
  noOrders: ["No work order yet.", "Aucune intervention pour le moment.", "暂无工单。", "아직 작업이 없습니다.", "作業はまだありません。", "Aún no hay intervenciones.", "Заявок пока нет."],
  language: ["Language", "Langue", "语言", "언어", "言語", "Idioma", "Язык"],
});
const WAITING = ["approval", "service"], OVER = ["finished", "billing", "closed", "cancelled"];
const shift = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/**
 * The client's brief: what is waiting on them, what is late, what is coming, what is under way and
 * what was finished. It is computed from the allow-listed view and nothing else, so no sentence a
 * client reads can carry a price, a staff name, an internal note or another client's work. Fixed
 * rules, no model: the same view always gives the same brief.
 */
export function clientBrief(view) {
  const today = view.generatedOn, soon = shift(today, 30), recent = shift(today, -30), orders = view.workOrders || [];
  const live = orders.filter((o) => !OVER.includes(o.state));
  const groups = {
    waiting: orders.filter((o) => WAITING.includes(o.state)),
    overdue: live.filter((o) => !WAITING.includes(o.state) && o.state !== "working" && o.plannedOn && o.plannedOn < today),
    planned: live.filter((o) => o.plannedOn && o.plannedOn >= today && o.plannedOn <= soon).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn)),
    ongoing: live.filter((o) => o.state === "working"),
    done: orders.filter((o) => (o.finishedOn || o.closedOn || "") >= recent && ["finished", "billing", "closed"].includes(o.state)),
  };
  const nature = (list) => ({ preventive: list.filter((o) => o.type === "preventive").length, corrective: list.filter((o) => o.type !== "preventive").length });
  return {
    generatedOn: today,
    open: { total: live.length, ...nature(live) },
    lines: Object.entries(groups).map(([code, list]) => ({ code, count: list.length, ...nature(list), orders: list })),
  };
}
export const clientBriefLabel = (code, locale) => pick(BRIEF[code], locale);
/** One sentence a client can read at a glance, made only of counts from the brief. */
export function clientBriefSentence(brief, locale) {
  const n = (code) => brief.lines.find((l) => l.code === code).count;
  const say = (key, values) => pick(COPY[key], locale).replace(/\{(\w)\}/g, (_, k) => values[k]);
  if (!brief.open.total && !n("done")) return pick(COPY.none, locale);
  const parts = [say("open", { n: brief.open.total, c: brief.open.corrective, p: brief.open.preventive })];
  for (const code of ["waiting", "overdue", "planned", "done"]) if (n(code)) parts.push(say(code, { n: n(code) }));
  return parts.join(pick(COPY.join, locale)) + pick(COPY.stop, locale);
}

/** A self-contained, script-free page: it can be shown in the app, served or archived as is. */
export function clientPortalHtml(view, locale = "fr", { downloads = false, request = false, sent = false, languages = false, chosen = "" } = {}) {
  const lang = clientLocale(locale), t = (key) => pick(COPY[key], lang);
  // A language the visitor picked on the page follows them to the files and back from the form.
  const keep = CLIENT_LOCALES.includes(chosen) ? `?lang=${chosen}` : "";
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
  const brief = clientBrief(view);
  const card = (l) => `<details class="brief brief-${l.code}"${l.count && ["waiting", "overdue"].includes(l.code) ? " open" : ""}><summary><b>${l.count}</b><span>${esc(clientBriefLabel(l.code, locale))}</span><small>${l.corrective} ${esc(t("corrective"))} · ${l.preventive} ${esc(t("preventive"))}</small></summary>${
    l.count
      ? `<ul>${l.orders.slice(0, 40).map((o) => `<li>${subject(o)}<small>${esc(o.clientReference || o.reference)} · ${esc(o.site)}${o.plannedOn ? ` · ${esc(day(o.plannedOn, locale))}` : ""}</small>${state(o)}</li>`).join("")}</ul>`
      : `<p>${esc(t("nothing"))}</p>`
  }</details>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(view.client.name)} — ${esc(t("followup"))}</title><style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--fg:#14171c;--mid:#4b5563;--line:#d7dbe2}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--fg:#f2f4f7;--mid:#aab2bf;--line:#2a2f38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:24px;line-height:1.2;margin:0 0 4px}h2{font-size:17px;margin:32px 0 12px}
.meta{color:var(--mid);margin:0 0 16px}.legend{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:13px;color:var(--mid)}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}table{width:100%;border-collapse:collapse;min-width:640px}
th,td{padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}th{font-size:12px;color:var(--mid);font-weight:600}tr:last-child td{border-bottom:0}
small{display:block;color:var(--mid);font-size:13px}.state{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}.state i{width:10px;height:10px;border-radius:50%;border:1px solid var(--mid);flex:0 0 auto}
.kind{display:inline-block;padding:1px 8px;border:1px solid var(--line);border-radius:6px;font-size:12px;font-weight:600;white-space:nowrap}.kind-preventive{border-color:var(--fg)}.kind-corrective{border-style:dashed}
.lead{font-size:17px;margin:16px 0}.briefs{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:0 0 8px;align-items:start}
.brief{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px}.brief summary{cursor:pointer;list-style:none;display:grid;gap:2px}.brief summary::-webkit-details-marker{display:none}
.brief b{font-size:28px;line-height:1.1;font-variant-numeric:tabular-nums}.brief-waiting,.brief-overdue{border-color:var(--fg)}.brief ul{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:12px}.brief li{border-top:1px solid var(--line);padding-top:12px}.brief p{color:var(--mid);margin:8px 0 0}
.sent{background:var(--card);border:1px solid var(--fg);border-radius:10px;padding:12px 16px}.ask{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:0 0 16px}.ask summary{cursor:pointer;font-weight:600}
.ask form{display:grid;gap:12px;margin-top:12px;max-width:560px}.ask label{display:grid;gap:4px;font-size:13px;color:var(--mid)}.ask input,.ask select,.ask textarea{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;min-height:44px;width:100%}.ask button{font:inherit;font-weight:600;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--fg);background:var(--fg);color:var(--bg);justify-self:start;cursor:pointer}
.langs{display:flex;flex-wrap:wrap;gap:8px 16px;margin:32px 0 0;padding-top:16px;border-top:1px solid var(--line);font-size:14px}.langs a{color:var(--mid);padding:8px 0}.langs strong{padding:8px 0}
.files{margin:16px 0 0}.files a{color:inherit;font-weight:600}.empty{color:var(--mid);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0}
</style></head><body><main>
<h1>${esc(view.client.name)}</h1>
<p class="meta">${esc(t("followupBy"))} ${esc(view.provider)} · ${esc(t("updated"))} ${esc(day(view.generatedOn, locale))} · ${view.sites.length} ${esc(t("sites"))}</p>
<p class="lead">${esc(clientBriefSentence(brief, locale))}</p>
<div class="briefs">${brief.lines.map(card).join("")}</div>
${sent ? `<p class="sent" role="status">${esc(t("received"))}</p>` : ""}${
    request
      ? `<details class="ask"><summary>${esc(t("report"))}</summary><form method="post" action="request" accept-charset="utf-8">${keep ? `<input type="hidden" name="lang" value="${chosen}">` : ""}<label>${esc(t("subject"))}<input name="subject" required minlength="3" maxlength="200"></label><label>${esc(t("site"))}<select name="site">${view.sites.map((s) => `<option>${esc(s.name)}</option>`).join("")}</select></label><label>${esc(t("details"))}<textarea name="details" maxlength="2000" rows="4"></textarea></label><button>${esc(t("send"))}</button></form></details>`
      : ""
  }
<div class="legend">${legend}</div>${downloads ? `<p class="files">${esc(t("exportFor"))} <a href="planning.csv${keep}">${esc(t("fileplanning"))}</a> · <a href="interventions.csv${keep}">${esc(t("fileorders"))}</a> · <a href="suivi.xlsx${keep}">${esc(t("fileworkbook"))}</a></p>` : ""}
<h2>${esc(t("planning"))}</h2>
${table(view.planning, [[t("plannedOn"), (o) => esc(day(o.plannedOn, locale))], [t("site"), place], [t("subject"), subject], [t("status"), state]], t("noPlanning"))}
<h2>${esc(t("orders"))}</h2>
${table(view.workOrders, [[t("reference"), (o) => `${esc(o.clientReference || o.reference)}<small>${kind(o)}</small>`], [t("site"), place], [t("subject"), subject], [t("requestedPlanned"), (o) => `${esc(day(o.requestedOn, locale))}<small>${esc(day(o.plannedOn, locale))}</small>`], [t("status"), state]], t("noOrders"))}
${languages ? `<nav class="langs" aria-label="${esc(t("language"))}">${CLIENT_LOCALES.map((code) => (code === lang ? `<strong lang="${code}">${CLIENT_LOCALE_NAMES[code]}</strong>` : `<a href="?lang=${code}" lang="${code}" hreflang="${code}">${CLIENT_LOCALE_NAMES[code]}</a>`)).join("")}</nav>` : ""}
</main></body></html>`;
}
