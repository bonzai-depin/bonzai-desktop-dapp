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
/** The label of a column or a state in a locale, for screens that describe the export. */
export const pickClientLabel = (row, locale) => (Array.isArray(row) ? pick(row, locale) : "");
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
  quotes: ["Quotes waiting for your agreement", "Devis en attente de votre accord", "等待您同意的报价", "동의를 기다리는 견적", "ご承認待ちの見積", "Presupuestos a la espera de su conformidad", "Сметы, ожидающие вашего согласия"],
  quoteTotal: ["Total incl. tax", "Total TTC", "含税总额", "세금 포함 총액", "税込合計", "Total con impuestos", "Итого с налогом"],
  quoteNet: ["excl. tax", "HT", "不含税", "세금 제외", "税抜", "sin impuestos", "без налога"],
  quoteValid: ["Valid until", "Valable jusqu’au", "有效期至", "유효 기한", "有効期限", "Válido hasta", "Действует до"],
  approveName: ["Your full name", "Vos nom et prénom", "您的姓名", "성명", "お名前", "Su nombre y apellidos", "Ваши имя и фамилия"],
  approveAgree: ["I agree to this quote on behalf of {client}.", "Je donne mon accord sur ce devis au nom de {client}.", "我代表 {client} 同意此报价。", "{client}을(를) 대표하여 이 견적에 동의합니다.", "{client} を代表してこの見積に同意します。", "Doy mi conformidad a este presupuesto en nombre de {client}.", "Я согласен с этой сметой от имени {client}."],
  approveSend: ["Give my agreement", "Donner mon accord", "提交同意", "동의 제출", "同意を送信", "Dar mi conformidad", "Дать согласие"],
  approveNote: ["Your agreement is passed on to {provider}, who confirms it to you. It is not a purchase order.", "Votre accord est transmis à {provider}, qui vous le confirme. Il ne vaut pas bon de commande.", "您的同意将转交给 {provider}，由其向您确认。它不构成采购订单。", "동의는 {provider}에 전달되며, {provider}이(가) 확인해 드립니다. 이는 발주서가 아닙니다.", "同意は {provider} に伝えられ、{provider} から確認のご連絡があります。発注書にはあたりません。", "Su conformidad se transmite a {provider}, que se la confirmará. No constituye una orden de compra.", "Ваше согласие передаётся {provider}, который его подтвердит. Это не заказ на покупку."],
  approveGiven: ["Agreement given by {name} on {date}, waiting to be confirmed.", "Accord donné par {name} le {date}, en attente de confirmation.", "{name} 已于 {date} 同意，等待确认。", "{name} 님이 {date}에 동의함, 확인 대기 중.", "{name} が {date} に同意済み、確認待ちです。", "Conformidad dada por {name} el {date}, a la espera de confirmación.", "Согласие дано: {name}, {date}; ожидает подтверждения."],
  noticeAlready: ["This was already received. There is nothing more to do.", "C’est déjà reçu. Vous n’avez rien d’autre à faire.", "已收到，无需再操作。", "이미 접수되었습니다. 더 하실 일은 없습니다.", "すでに受け付けています。これ以上の操作は不要です。", "Ya se ha recibido. No tiene que hacer nada más.", "Это уже получено. Больше ничего делать не нужно."],
  noticeLater: ["Too many submissions for now. Please try again later.", "Trop d’envois pour le moment. Réessayez plus tard.", "目前提交过多，请稍后再试。", "지금은 제출이 너무 많습니다. 나중에 다시 시도해 주세요.", "現在、送信が多すぎます。しばらくしてからもう一度お試しください。", "Demasiados envíos por ahora. Inténtelo de nuevo más tarde.", "Сейчас слишком много отправок. Повторите попытку позже."],
  noticeInvalid: ["The form was incomplete and was not sent. Please fill it in again.", "Le formulaire était incomplet et n’a pas été envoyé. Remplissez-le à nouveau.", "表单不完整，未发送。请重新填写。", "양식이 완성되지 않아 전송되지 않았습니다. 다시 작성해 주세요.", "フォームが未完成のため送信されませんでした。もう一度ご記入ください。", "El formulario estaba incompleto y no se envió. Rellénelo de nuevo.", "Форма была заполнена не полностью и не отправлена. Заполните её снова."],
  approveSent: ["Your agreement was passed on.", "Votre accord a bien été transmis.", "您的同意已转交。", "동의가 전달되었습니다.", "同意を送信しました。", "Su conformidad ha sido transmitida.", "Ваше согласие передано."],
  planning: ["Preventive planning", "Planning préventif", "预防计划", "예방 점검 계획", "予防点検計画", "Planificación preventiva", "График профилактики"],
  orders: ["Work orders", "Interventions", "工单", "작업", "作業", "Intervenciones", "Заявки"],
  none: ["No work is open on your sites.", "Aucune intervention ouverte sur vos sites.", "您的场所目前没有未结工单。", "현재 귀사 현장에 미완료 작업이 없습니다.", "現在、お客様の拠点に未完了の作業はありません。", "No hay intervenciones abiertas en sus sitios.", "На ваших объектах нет открытых заявок."],
  open: ["{n} open work order(s): {c} corrective, {p} preventive", "{n} intervention(s) ouverte(s) : {c} corrective(s), {p} préventive(s)", "未结工单 {n} 项：纠正 {c} 项，预防 {p} 项", "미완료 작업 {n}건: 수리 {c}건, 예방 {p}건", "未完了の作業 {n} 件：修理 {c} 件、予防 {p} 件", "{n} intervención(es) abierta(s): {c} correctiva(s), {p} preventiva(s)", "Открытых заявок: {n} (ремонт: {c}, профилактика: {p})"],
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
  filecalendar: ["preventive planning (calendar)", "planning préventif (agenda)", "预防计划 (日历)", "예방 점검 계획 (캘린더)", "予防点検計画 (カレンダー)", "planificación preventiva (calendario)", "график профилактики (календарь)"],
  history: ["History", "Historique", "历史记录", "이력", "履歴", "Historial", "История"],
  requests: ["Your requests", "Vos demandes", "您的请求", "요청 내역", "ご依頼", "Sus solicitudes", "Ваши обращения"],
  reviewing: ["Received, being reviewed", "Reçue, en cours d’examen", "已收到，审核中", "접수됨, 검토 중", "受領済み、確認中", "Recibida, en revisión", "Получено, рассматривается"],
  ask: ["Ask about your work", "Poser une question sur vos interventions", "询问您的工单", "작업에 대해 질문하기", "作業について質問する", "Preguntar por sus intervenciones", "Спросить о ваших заявках"],
  askHint: ["Next visit, late work, work waiting on you, or a reference", "Prochain passage, retards, attente de votre part, ou une référence", "下次巡检、逾期、等待您处理的工单，或某个编号", "다음 방문, 지연, 고객 확인 대기, 또는 번호", "次回訪問、遅延、お客様の確認待ち、または番号", "Próxima visita, retrasos, a la espera de su respuesta, o una referencia", "Следующий визит, опоздания, ожидание вашего ответа или номер"],
  askSend: ["Ask", "Demander", "提问", "질문", "質問する", "Preguntar", "Спросить"],
  nextIs: ["Next planned visit: {d}.", "Prochain passage prévu : {d}.", "下次计划巡检：{d}。", "다음 예정 방문: {d}.", "次回の予定訪問：{d}。", "Próxima visita prevista: {d}.", "Следующий запланированный визит: {d}."],
  nextNone: ["No visit is planned.", "Aucun passage n’est planifié.", "暂无计划中的巡检。", "예정된 방문이 없습니다.", "予定された訪問はありません。", "No hay ninguna visita prevista.", "Визитов не запланировано."],
  reports: ["Reports", "Rapports", "报告", "보고서", "レポート", "Informes", "Отчёты"],
  reportTitle: ["Maintenance report", "Rapport de maintenance", "维护报告", "유지보수 보고서", "メンテナンスレポート", "Informe de mantenimiento", "Отчёт об обслуживании"],
  reportLead: ["{r} requested, {f} finished over the period; {o} open at the end.", "{r} demandée(s), {f} terminée(s) sur la période ; {o} ouverte(s) à la fin.", "本期新增请求 {r} 项，完成 {f} 项；期末未结 {o} 项。", "기간 중 요청 {r}건, 완료 {f}건; 기간 말 미완료 {o}건.", "期間中の依頼 {r} 件、完了 {f} 件。期末時点で未完了 {o} 件。", "{r} solicitada(s), {f} terminada(s) en el periodo; {o} abierta(s) al final.", "За период: заявлено {r}, завершено {f}; открыто на конец периода: {o}."],
  repRequested: ["Requested during the period", "Demandé sur la période", "本期新增请求", "기간 중 요청", "期間中の依頼", "Solicitado en el periodo", "Заявлено за период"],
  repFinished: ["Finished during the period", "Terminé sur la période", "本期完成", "기간 중 완료", "期間中に完了", "Terminado en el periodo", "Завершено за период"],
  repOpen: ["Open at the end of the period", "Ouvertes à la fin de la période", "期末未结", "기간 말 미완료", "期末時点で未完了", "Abiertas al final del periodo", "Открыты на конец периода"],
  repNext: ["Planned next", "Prévu ensuite", "后续计划", "다음 예정", "今後の予定", "Previsto a continuación", "Запланировано далее"],
  zero: ["None.", "Aucune.", "无。", "없습니다.", "ありません。", "Ninguna.", "Нет."],
  unknown: ["This page answers about the next visit, late work, work waiting on you, open work, finished work, or one reference.", "Cette page répond sur le prochain passage, les retards, ce qui attend votre accord, les interventions ouvertes, celles terminées, ou une référence.", "本页面可回答：下次巡检、逾期工单、等待您处理的工单、未结工单、已完成的工单，或某个编号。", "이 페이지는 다음 방문, 지연 작업, 고객 확인 대기, 미완료 작업, 완료된 작업 또는 특정 번호에 대해 답합니다.", "このページは、次回訪問、遅延、お客様の確認待ち、未完了の作業、完了した作業、または特定の番号についてお答えします。", "Esta página responde sobre la próxima visita, los retrasos, lo que espera su respuesta, las intervenciones abiertas, las terminadas o una referencia.", "Эта страница отвечает о следующем визите, опозданиях, ожидании вашего ответа, открытых и завершённых заявках или об одном номере."],
});
/** The steps of a work order's history a client may read: a day and one of these words, nothing else. */
export const CLIENT_STEPS = Object.freeze({
  requested: ["Request recorded", "Demande enregistrée", "请求已登记", "요청 등록", "依頼を登録", "Solicitud registrada", "Заявка зарегистрирована"],
  acknowledged: ["Acknowledged", "Prise en compte", "已受理", "접수됨", "受付済み", "Recibida", "Принята"],
  planned: ["Planned", "Planifiée", "已排期", "일정 확정", "予定確定", "Planificada", "Запланирована"],
  confirmed: ["Visit confirmed", "Passage confirmé", "巡检已确认", "방문 확정", "訪問確定", "Visita confirmada", "Визит подтверждён"],
  on_the_way: ["Technician on the way", "Technicien en route", "技术员在途", "기술자 이동 중", "技術者が移動中", "Técnico en camino", "Техник в пути"],
  on_site: ["Technician on site", "Technicien sur site", "技术员已到场", "기술자 현장 도착", "技術者が現場到着", "Técnico en el sitio", "Техник на объекте"],
  paused: ["Work on hold", "Travaux en attente", "施工暂停", "작업 대기", "作業保留", "Trabajos en espera", "Работы приостановлены"],
  finished: ["Work finished", "Travaux terminés", "施工完成", "작업 완료", "作業完了", "Trabajos terminados", "Работы завершены"],
  closed: ["Closed", "Clôturée", "已关闭", "종료", "クローズ", "Cerrada", "Закрыта"],
  cancelled: ["Cancelled", "Annulée", "已取消", "취소됨", "キャンセル", "Cancelada", "Отменена"],
});
const STEP_OF = Object.freeze({ reported: "requested", triaged: "acknowledged", assigned: "planned", acknowledged: "confirmed", en_route: "on_the_way", on_site: "on_site", waiting_parts: "paused", restored: "finished", completed: "closed", cancelled: "cancelled" });
export const clientStepLabel = (code, locale) => pick(CLIENT_STEPS[code] || CLIENT_STEPS.requested, locale);
/**
 * The history of one work order as a client may read it: the day each state was reached, in the
 * fixed vocabulary above. Who did it, what was noted and at what hour are left out; a state the
 * vocabulary does not know is left out too. The request has one day, the one the list shows: the
 * day a record of it was created here (an import, say) is not a second request.
 * @param changes `[{ status, on }]` with `on` an ISO day, in any order
 */
export function clientTimeline(requestedOn, changes = []) {
  const steps = [...(requestedOn ? [{ on: requestedOn, step: "requested" }] : []), ...changes.filter((c) => STEP_OF[c.status] && STEP_OF[c.status] !== "requested" && /^\d{4}-\d{2}-\d{2}$/.test(c.on || "")).map((c) => ({ on: c.on, step: STEP_OF[c.status] })).sort((a, b) => a.on.localeCompare(b.on))];
  return steps.filter((x, i) => i === 0 || x.step !== steps[i - 1].step).slice(-30);
}

/** The planned preventive visits as an iCalendar file: one all-day entry per visit, built from the view alone. */
export function clientCalendar(view, locale = "fr") {
  const text = (v) => String(v ?? "").replace(/\\/g, "\\\\").replace(/[\r\n]+/g, " ").replace(/([,;])/g, "\\$1");
  // Lines are folded at 75 octets, as calendars expect.
  const encoder = new TextEncoder(), bytes = (v) => encoder.encode(v).length;
  const fold = (line) => { const out = []; let cur = ""; for (const ch of line) { if (bytes(cur + ch) > 73) { out.push(cur); cur = " "; } cur += ch; } out.push(cur); return out.join("\r\n"); };
  const compact = (iso) => iso.replace(/-/g, ""), next = (iso) => compact(shift(iso, 1)), stamp = `${compact(view.generatedOn)}T000000Z`;
  const events = (view.planning || []).map((o) => [
    "BEGIN:VEVENT",
    `UID:${String(o.reference).replace(/[^A-Za-z0-9._-]/g, "-")}-${compact(o.plannedOn)}@maintenance.invalid`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(o.plannedOn)}`,
    `DTEND;VALUE=DATE:${next(o.plannedOn)}`,
    `SUMMARY:${text(`${kindLabel("preventive", locale)} · ${o.title}`)}`,
    `LOCATION:${text([o.site, o.location].filter(Boolean).join(" · "))}`,
    `DESCRIPTION:${text([o.clientReference || o.reference, o.equipment, clientStateLabel(o.state, locale)].filter(Boolean).join(" · "))}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//maintenance//client planning//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${text(`${pick(COPY.planning, locale)} · ${view.client.name}`)}`, ...events.flat(), "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

const plain = (v) => String(v ?? "").normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// What a question may be about, by words of the seven languages. Matching is by fixed patterns only.
const TOPICS = Object.freeze({
  waiting: ["waiting", "approv", "attente", "accord", "espera", "aprob", "ждут", "жд", "соглас", "等待", "批准", "대기", "승인", "待ち", "承認"],
  overdue: ["late", "overdue", "behind", "delay", "retard", "atras", "retras", "опозд", "просроч", "逾期", "延误", "延迟", "지연", "遅"],
  next: ["next", "when", "upcoming", "prochain", "quand", "proxim", "cuando", "когда", "следующ", "下次", "下一", "何时", "다음", "언제", "次回", "次の", "いつ"],
  done: ["finished", "done", "completed", "termin", "fini", "acab", "заверш", "законч", "完成", "완료", "完了"],
  open: ["how many", "open", "ongoing", "in progress", "combien", "en cours", "cuant", "abiert", "en curso", "сколько", "открыт", "в работе", "多少", "几", "进行中", "未结", "몇", "진행", "미완료", "いくつ", "何件", "進行中", "未完了", "ouvert"],
});
/**
 * Answers a client's question about their own work. No model reads the question: it is matched
 * against fixed words and against the references and sites of the view, and the answer is made
 * only of counts, days and rows the page already shows.
 * @returns `{ code, sentence, orders }` where `code` is a topic, "reference" or "unknown"
 */
export function answerClientQuestion(view, question, locale = "fr") {
  const q = plain(String(question ?? "").slice(0, 300)), say = (key, values = {}) => pick(COPY[key], locale).replace(/\{(\w)\}/g, (_, k) => values[k]);
  if (!q.trim()) return null;
  const words = new Set(q.split(/[^\p{L}\p{N}_./-]+/u).filter(Boolean));
  const named = (view.workOrders || []).filter((o) => [o.reference, o.clientReference].some((r) => r && words.has(plain(r))));
  if (named.length) return { code: "reference", sentence: "", orders: named.slice(0, 10) };
  // A site named in the question narrows the answer to that site.
  const sites = (view.sites || []).filter((s) => (s.name && q.includes(plain(s.name))) || (s.code && words.has(plain(s.code)))).map((s) => s.name);
  const scoped = sites.length ? { ...view, workOrders: view.workOrders.filter((o) => sites.includes(o.site)) } : view;
  const code = Object.keys(TOPICS).find((topic) => TOPICS[topic].some((w) => q.includes(plain(w))));
  if (!code) return { code: "unknown", sentence: say("unknown"), orders: [] };
  const brief = clientBrief(scoped), line = (c) => brief.lines.find((l) => l.code === c);
  if (code === "next") {
    const first = [...scoped.workOrders].filter((o) => o.plannedOn && o.plannedOn >= view.generatedOn && !OVER.includes(o.state)).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn))[0];
    return { code, sentence: first ? say("nextIs", { d: day(first.plannedOn, locale) }) : say("nextNone"), orders: first ? [first] : [] };
  }
  if (code === "open") return { code, sentence: brief.open.total ? say("open", { n: brief.open.total, c: brief.open.corrective, p: brief.open.preventive }) + pick(COPY.stop, locale) : say("none"), orders: scoped.workOrders.filter((o) => !OVER.includes(o.state)).slice(0, 10) };
  const found = line(code);
  return { code, sentence: found.count ? say(code, { n: found.count }) + pick(COPY.stop, locale) : `${clientBriefLabel(code, locale)}${pick([": ", " : ", "：", ": ", "：", ": ", ": "], locale)}${say("zero")}`, orders: found.orders.slice(0, 10) };
}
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

/** The calendar month before `now`, in local time: what a monthly report covers. */
export function reportPeriod(now = Date.now()) {
  const d = new Date(now), first = new Date(d.getFullYear(), d.getMonth() - 1, 1), last = new Date(d.getFullYear(), d.getMonth(), 0), iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return { key: iso(first).slice(0, 7), from: iso(first), to: iso(last) };
}
/**
 * The facts of one client's report for a period, taken from the allow-listed view and nothing
 * else: what was requested and finished in the period, what was still open at its end as far as
 * the view can tell, and what is planned after it. Fixed rules; every count is the length of the
 * list beside it.
 */
export function clientReport(view, period) {
  const within = (d) => !!d && d >= period.from && d <= period.to, orders = view.workOrders || [];
  const ended = (o) => o.closedOn || o.finishedOn || (o.state === "cancelled" ? (o.timeline || []).find((x) => x.step === "cancelled")?.on || period.from : null);
  const lists = {
    requested: orders.filter((o) => within(o.requestedOn)),
    finished: orders.filter((o) => within(o.finishedOn || o.closedOn) && o.state !== "cancelled"),
    // Open at the end: asked for (or planned) by then, and not ended by then.
    open: orders.filter((o) => (o.requestedOn || o.plannedOn || "9999") <= period.to && !(ended(o) && ended(o) <= period.to)),
    next: orders.filter((o) => o.plannedOn && o.plannedOn > period.to && !OVER.includes(o.state)).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn)).slice(0, 40),
  };
  return { period, counts: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])), lists };
}
const month = (period, locale) => new Date(`${period.from}T12:00:00Z`).toLocaleDateString(DATE_LOCALES[clientLocale(locale)], { month: "long", year: "numeric", timeZone: "UTC" });
// What a page may say about a form that was not kept. Anything else in the address says nothing.
const NOTICES = { already: "noticeAlready", later: "noticeLater", invalid: "noticeInvalid" };
/** The report as a self-contained, script-free page: saved as a document, shown to the client only once approved. */
export function clientReportHtml(view, period, locale = "fr") {
  const lang = clientLocale(locale), t = (key) => pick(COPY[key], lang), report = clientReport(view, period);
  const state = (o) => `<span class="state"><i style="background:${CLIENT_STATE_COLORS[o.state] || "#fff"}"></i>${esc(clientStateLabel(o.state, locale))}</span>`;
  const rows = (list, date) => (list.length ? `<div class="wrap"><table><tbody>${list.map((o) => `<tr><td>${esc(o.clientReference || o.reference)}<small>${esc(kindLabel(o.type, locale))}</small></td><td>${esc(o.site)}${o.location ? `<small>${esc(o.location)}</small>` : ""}</td><td><strong>${esc(o.title)}</strong>${o.equipment ? `<small>${esc(o.equipment)}</small>` : ""}</td><td>${esc(day(date(o), locale))}</td><td>${state(o)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">${esc(t("zero"))}</p>`);
  const section = (key, list, date) => `<h2>${esc(t(key))} · ${list.length}</h2>${rows(list, date)}`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(view.client.name)} — ${esc(t("reportTitle"))} — ${esc(month(period, locale))}</title><style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--fg:#14171c;--mid:#4b5563;--line:#d7dbe2}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--fg:#f2f4f7;--mid:#aab2bf;--line:#2a2f38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:24px;line-height:1.2;margin:0 0 4px}h2{font-size:17px;margin:32px 0 12px}.meta{color:var(--mid);margin:0 0 16px}.lead{font-size:17px;margin:16px 0}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}table{width:100%;border-collapse:collapse;min-width:640px}td{padding:10px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}tr:last-child td{border-bottom:0}
small{display:block;color:var(--mid);font-size:13px}.state{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}.state i{width:10px;height:10px;border-radius:50%;border:1px solid var(--mid);flex:0 0 auto}
.empty{color:var(--mid);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0}
</style></head><body><main>
<h1>${esc(view.client.name)} — ${esc(month(period, locale))}</h1>
<p class="meta">${esc(t("reportTitle"))} · ${esc(view.provider)} · ${esc(day(period.from, locale))} – ${esc(day(period.to, locale))} · ${esc(t("updated"))} ${esc(day(view.generatedOn, locale))}</p>
<p class="lead">${esc(t("reportLead").replace(/\{(\w)\}/g, (_, k) => ({ r: report.counts.requested, f: report.counts.finished, o: report.counts.open })[k]))}</p>
${section("repRequested", report.lists.requested, (o) => o.requestedOn)}
${section("repFinished", report.lists.finished, (o) => o.finishedOn || o.closedOn)}
${section("repOpen", report.lists.open, (o) => o.plannedOn || o.requestedOn)}
${section("repNext", report.lists.next, (o) => o.plannedOn)}
</main></body></html>`;
}

/** A self-contained, script-free page: it can be shown in the app, served or archived as is. */
export function clientPortalHtml(view, locale = "fr", { downloads = false, request = false, sent = false, languages = false, chosen = "", ask = false, answer = null, quotes = null, approved = false, notice = "" } = {}) {
  const lang = clientLocale(locale), t = (key) => pick(COPY[key], lang);
  // A language the visitor picked on the page follows them to the files and back from the form.
  const keep = CLIENT_LOCALES.includes(chosen) ? `?lang=${chosen}` : "";
  // Quotes this client was sent, shown only through a link the owner allowed to approve them.
  const money = (cents, currency) => new Intl.NumberFormat(lang, { style: "currency", currency: /^[A-Z]{3}$/.test(currency || "") ? currency : "EUR" }).format((Number(cents) || 0) / 100);
  const fill = (key, params) => t(key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? "");
  const quoted = (quotes || []).length
    ? `<h2>${esc(t("quotes"))}</h2><ul class="reqs quotes">${quotes.map((q) => `<li><strong>${esc(q.number)} · ${esc(q.title)}</strong><small>${esc(q.reference)} · ${esc(q.site)}${q.validUntil ? ` · ${esc(t("quoteValid"))} ${esc(day(q.validUntil, locale))}` : ""}</small><span class="total">${esc(t("quoteTotal"))} : <b>${esc(money(q.totalCents, q.currency))}</b> <small>(${esc(money(q.subtotalCents, q.currency))} ${esc(t("quoteNet"))})</small></span>${
        q.approval
          ? `<p class="given">${esc(fill("approveGiven", { name: q.approval.name, date: day(q.approval.on, locale) }))}</p>`
          : `<form class="approve" method="post" action="approve" accept-charset="utf-8"><input type="hidden" name="quote" value="${esc(q.number)}">${keep ? `<input type="hidden" name="lang" value="${chosen}">` : ""}<label>${esc(t("approveName"))}<input name="name" required minlength="2" maxlength="120" autocomplete="name"></label><label class="agree"><input type="checkbox" name="agree" value="1" required><span>${esc(fill("approveAgree", { client: view.client.name }))}</span></label><small>${esc(fill("approveNote", { provider: view.provider }))}</small><button>${esc(t("approveSend"))}</button></form>`
      }</li>`).join("")}</ul>`
    : "";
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
  const steps = (o) => ((o.timeline || []).length > 1 ? `<details class="steps"><summary>${esc(t("history"))}</summary><ol>${o.timeline.map((x) => `<li><time>${esc(day(x.on, locale))}</time> ${esc(clientStepLabel(x.step, locale))}</li>`).join("")}</ol></details>` : "");
  const line = (o) => `<li>${subject(o)}<small>${esc(o.clientReference || o.reference)} · ${esc(o.site)}${o.plannedOn ? ` · ${esc(day(o.plannedOn, locale))}` : ""}</small>${state(o)}${steps(o)}</li>`;
  const asked = ask
    ? `<details class="ask"${answer ? " open" : ""}><summary>${esc(t("ask"))}</summary><form method="post" action="ask" accept-charset="utf-8">${keep ? `<input type="hidden" name="lang" value="${chosen}">` : ""}<label>${esc(t("askHint"))}<input name="q" required maxlength="200"></label><button>${esc(t("askSend"))}</button></form>${
        answer ? `<div class="answer" role="status">${answer.sentence ? `<p>${esc(answer.sentence)}</p>` : ""}${answer.orders.length ? `<ul>${answer.orders.map(line).join("")}</ul>` : ""}</div>` : ""
      }</details>`
    : "";
  const requests = (view.requests || []).length
    ? `<h2>${esc(t("requests"))}</h2><ul class="reqs">${view.requests.map((r) => `<li><strong>${esc(r.subject)}</strong><small>${esc(day(r.receivedOn, locale))}${r.reference ? ` · ${esc(r.reference)}` : ""}</small>${r.state ? `<span class="state"><i style="background:${CLIENT_STATE_COLORS[r.state] || "#fff"}"></i>${esc(clientStateLabel(r.state, locale))}</span>` : `<span class="state">${esc(t("reviewing"))}</span>`}</li>`).join("")}</ul>`
    : "";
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
.steps{margin-top:6px;font-size:13px;color:var(--mid)}.steps summary{cursor:pointer}.steps ol{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:2px}.steps time{font-variant-numeric:tabular-nums;color:var(--fg)}
.answer{margin-top:12px;border-top:1px solid var(--line);padding-top:12px}.answer p{margin:0 0 8px;font-weight:600}.answer ul,.reqs{list-style:none;margin:0;padding:0;display:grid;gap:12px}.reqs{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:0 0 16px}.reqs li+li,.answer li+li{border-top:1px solid var(--line);padding-top:12px}
.quotes .total{display:block;margin-top:4px}.quotes .total b{font-size:17px;font-variant-numeric:tabular-nums}.given{margin:8px 0 0;font-weight:600}.approve{display:grid;gap:12px;margin-top:12px;max-width:560px}.approve label{display:grid;gap:4px;font-size:13px;color:var(--mid)}.approve input[name=name]{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;min-height:44px;width:100%}.approve .agree{display:flex;gap:12px;align-items:flex-start;color:var(--fg);font-size:15px}.approve .agree input{width:22px;height:22px;flex:0 0 auto;margin:0}.approve button{font:inherit;font-weight:600;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--fg);background:var(--fg);color:var(--bg);justify-self:start;cursor:pointer}
.files{margin:16px 0 0}.files a{color:inherit;font-weight:600}.empty{color:var(--mid);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0}
</style></head><body><main>
<h1>${esc(view.client.name)}</h1>
<p class="meta">${esc(t("followupBy"))} ${esc(view.provider)} · ${esc(t("updated"))} ${esc(day(view.generatedOn, locale))} · ${view.sites.length} ${esc(t("sites"))}</p>
<p class="lead">${esc(clientBriefSentence(brief, locale))}</p>
<div class="briefs">${brief.lines.map(card).join("")}</div>
${sent ? `<p class="sent" role="status">${esc(t("received"))}</p>` : ""}${approved ? `<p class="sent" role="status">${esc(t("approveSent"))}</p>` : ""}${NOTICES[notice] ? `<p class="sent" role="status">${esc(t(NOTICES[notice]))}</p>` : ""}${quoted}${
    request
      ? `<details class="ask"><summary>${esc(t("report"))}</summary><form method="post" action="request" accept-charset="utf-8">${keep ? `<input type="hidden" name="lang" value="${chosen}">` : ""}<label>${esc(t("subject"))}<input name="subject" required minlength="3" maxlength="200"></label><label>${esc(t("site"))}<select name="site">${view.sites.map((s) => `<option>${esc(s.name)}</option>`).join("")}</select></label><label>${esc(t("details"))}<textarea name="details" maxlength="2000" rows="4"></textarea></label><button>${esc(t("send"))}</button></form></details>`
      : ""
  }
${asked}${requests}${(view.reports || []).length ? `<p class="files">${esc(t("reports"))} : ${view.reports.map((r) => `<a href="report-${esc(r.key)}.html${keep}">${esc(month({ from: `${r.key}-01` }, locale))}</a>`).join(" · ")}</p>` : ""}
<div class="legend">${legend}</div>${downloads ? `<p class="files">${esc(t("exportFor"))} <a href="planning.csv${keep}">${esc(t("fileplanning"))}</a> · <a href="interventions.csv${keep}">${esc(t("fileorders"))}</a> · <a href="suivi.xlsx${keep}">${esc(t("fileworkbook"))}</a> · <a href="planning.ics${keep}">${esc(t("filecalendar"))}</a></p>` : ""}
<h2>${esc(t("planning"))}</h2>
${table(view.planning, [[t("plannedOn"), (o) => esc(day(o.plannedOn, locale))], [t("site"), place], [t("subject"), subject], [t("status"), state]], t("noPlanning"))}
<h2>${esc(t("orders"))}</h2>
${table(view.workOrders, [[t("reference"), (o) => `${esc(o.clientReference || o.reference)}<small>${kind(o)}</small>`], [t("site"), place], [t("subject"), subject], [t("requestedPlanned"), (o) => `${esc(day(o.requestedOn, locale))}<small>${esc(day(o.plannedOn, locale))}</small>`], [t("status"), (o) => state(o) + steps(o)]], t("noOrders"))}
${languages ? `<nav class="langs" aria-label="${esc(t("language"))}">${CLIENT_LOCALES.map((code) => (code === lang ? `<strong lang="${code}">${CLIENT_LOCALE_NAMES[code]}</strong>` : `<a href="?lang=${code}" lang="${code}" hreflang="${code}">${CLIENT_LOCALE_NAMES[code]}</a>`)).join("")}</nav>` : ""}
</main></body></html>`;
}
