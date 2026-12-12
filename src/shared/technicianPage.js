/**
 * The technician's page: what a phone gets from a field link. Unlike the client's page it runs a
 * script, because a plant room often has no signal: an entry is first kept on the phone, then sent,
 * and sent again until the owner's device answers. The script is one fixed file with no data in it;
 * it only ever talks to its own link.
 *
 * Reconciliation, in one place:
 *  - every entry gets a random key on the phone when it is saved;
 *  - the device keeps one entry per key, so an entry sent twice is answered "duplicate" and counted once;
 *  - a refusal with a reason (work order reassigned, a field missing, a photo too large) is final:
 *    the entry stays on the phone marked refused, with the reason, and is not sent again by itself;
 *    one refused because its work order is no longer the technician's can be sent again by hand,
 *    as it is, once the office (which is told) has given the work order back;
 *  - no answer, a busy device or a fault of the device leaves the entry waiting, in the order typed;
 *  - an ended link stops everything: entries not yet sent stay on the phone and are never dropped silently.
 */
import { CLIENT_LOCALES, CLIENT_LOCALE_NAMES, clientLocale } from "./clientPortal.js";

/**
 * The content policy of this page and of nothing else: its own script and worker, pictures the
 * phone just took, and requests to its own link only. No other origin, no inline code, no form post.
 */
/**
 * How the phone's secret is kept: unreadable by the page's script, and Lax rather than Strict
 * because a technician opens the link by tapping it in a mail or a message. That navigation comes
 * from another site; a Strict cookie stays behind and their own phone would be answered as a stranger.
 */
export const TECHNICIAN_COOKIE_POLICY = "HttpOnly; SameSite=Lax";
export const TECHNICIAN_CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const ORDER = ["en", "fr", "zh", "ko", "ja", "es", "ru"];
// key: [en, fr, zh, ko, ja, es, ru]
const COPY = {
  title: ["Field work", "Terrain", "现场工作", "현장 작업", "現場作業", "Trabajo de campo", "Выезды"],
  online: ["Online", "En ligne", "在线", "온라인", "オンライン", "En línea", "В сети"],
  offline: ["Offline", "Hors ligne", "离线", "오프라인", "オフライン", "Sin conexión", "Нет сети"],
  toSend: ["to send", "à envoyer", "待发送", "전송 대기", "未送信", "por enviar", "к отправке"],
  jobs: ["Your work orders", "Vos interventions", "您的工单", "내 작업 지시", "担当の作業指示", "Sus órdenes de trabajo", "Ваши заявки"],
  noJobs: ["No work order is assigned to you right now.", "Aucune intervention ne vous est attribuée pour le moment.", "目前没有分配给您的工单。", "현재 배정된 작업 지시가 없습니다.", "現在、担当の作業指示はありません。", "No tiene ninguna orden de trabajo asignada por ahora.", "Сейчас вам не назначено ни одной заявки."],
  loading: ["Loading…", "Chargement…", "加载中…", "불러오는 중…", "読み込み中…", "Cargando…", "Загрузка…"],
  cached: ["Shown from this phone's memory; the list could not be refreshed.", "Affiché depuis la mémoire de ce téléphone ; la liste n’a pas pu être actualisée.", "显示的是本机保存的内容；列表未能刷新。", "이 휴대폰에 저장된 내용입니다. 목록을 새로 고치지 못했습니다.", "この端末に保存された内容です。一覧を更新できませんでした。", "Se muestra lo guardado en este teléfono; no se pudo actualizar la lista.", "Показано из памяти телефона; список не удалось обновить."],
  planned: ["Planned", "Planifiée", "计划时间", "예정", "予定", "Planificada", "Запланировано"],
  due: ["Due by", "À faire avant le", "截止日期", "기한", "期限", "Antes del", "Срок до"],
  unplanned: ["Not planned yet", "Pas encore planifiée", "尚未安排", "아직 예정 없음", "未定", "Aún sin planificar", "Ещё не запланировано"],
  preventive: ["Preventive", "Préventif", "预防性", "예방", "予防", "Preventivo", "Плановое"],
  corrective: ["Corrective", "Correctif", "纠正性", "수리", "修理", "Correctivo", "Ремонт"],
  back: ["Back to the list", "Retour à la liste", "返回列表", "목록으로", "一覧に戻る", "Volver a la lista", "К списку"],
  where: ["Where", "Lieu", "地点", "장소", "場所", "Lugar", "Место"],
  contact: ["Contact", "Contact", "联系人", "연락처", "連絡先", "Contacto", "Контакт"],
  machine: ["Equipment", "Équipement", "设备", "장비", "設備", "Equipo", "Оборудование"],
  report: ["Visit report", "Compte rendu de visite", "上门报告", "방문 보고서", "訪問報告", "Informe de visita", "Отчёт о выезде"],
  day: ["Day", "Jour", "日期", "날짜", "日付", "Día", "День"],
  arrival: ["Arrival", "Arrivée", "到达", "도착", "到着", "Llegada", "Прибытие"],
  departure: ["Departure", "Départ", "离开", "출발", "退出", "Salida", "Отъезд"],
  pause: ["Break (minutes)", "Pause (minutes)", "休息（分钟）", "휴식(분)", "休憩（分）", "Pausa (minutos)", "Перерыв (мин)"],
  work: ["Work done", "Travaux réalisés", "已完成的工作", "수행한 작업", "実施した作業", "Trabajo realizado", "Выполненные работы"],
  checks: ["Checks", "Contrôles", "检查项", "점검 항목", "点検項目", "Comprobaciones", "Проверки"],
  eqName: ["Equipment name", "Nom de l’équipement", "设备名称", "장비 이름", "設備名", "Nombre del equipo", "Название оборудования"],
  state: ["State after the visit", "État après la visite", "上门后的状态", "방문 후 상태", "訪問後の状態", "Estado tras la visita", "Состояние после выезда"],
  o_unknown: ["Not stated", "Non précisé", "未说明", "미기재", "未記入", "Sin indicar", "Не указано"],
  o_operational: ["Working", "En service", "正常运行", "정상 작동", "稼働中", "En servicio", "Работает"],
  o_degraded: ["Degraded", "Dégradé", "性能下降", "성능 저하", "性能低下", "Degradado", "Работает с ограничениями"],
  o_out_of_service: ["Out of service", "À l’arrêt", "停机", "가동 중지", "停止中", "Fuera de servicio", "Не работает"],
  finding: ["Finding", "Constat", "检查结果", "점검 결과", "所見", "Hallazgo", "Заключение"],
  f_fault: ["Fault found", "Défaut constaté", "发现故障", "고장 확인", "故障あり", "Avería encontrada", "Неисправность найдена"],
  f_no_fault: ["No fault", "Aucun défaut", "无故障", "이상 없음", "異常なし", "Sin avería", "Неисправностей нет"],
  f_monitoring: ["To watch", "À surveiller", "需观察", "관찰 필요", "要観察", "A vigilar", "Под наблюдением"],
  measure: ["Measurement", "Mesure", "测量", "측정", "測定", "Medida", "Измерение"],
  mName: ["What", "Grandeur", "项目", "항목", "項目", "Qué", "Что"],
  mValue: ["Value", "Valeur", "数值", "값", "値", "Valor", "Значение"],
  mUnit: ["Unit", "Unité", "单位", "단위", "単位", "Unidad", "Ед."],
  next: ["What should follow", "Suite à donner", "后续处理", "후속 조치", "今後の対応", "Qué debe seguir", "Что нужно дальше"],
  needHours: ["Hours needed for the follow-up", "Heures à prévoir pour la suite", "后续所需工时", "후속 작업 예상 시간", "今後の作業に必要な時間", "Horas necesarias para la continuación", "Часы на дальнейшие работы"],
  needParts: ["Parts needed for the follow-up", "Pièces à prévoir pour la suite", "后续所需配件", "후속 작업에 필요한 부품", "今後の作業に必要な部品", "Piezas necesarias para la continuación", "Запчасти для дальнейших работ"],
  parts: ["Parts used", "Pièces utilisées", "使用的配件", "사용한 부품", "使用部品", "Piezas utilizadas", "Использованные запчасти"],
  pName: ["Part", "Pièce", "配件", "부품", "部品", "Pieza", "Запчасть"],
  qty: ["Quantity", "Quantité", "数量", "수량", "数量", "Cantidad", "Количество"],
  ref: ["Reference", "Référence", "编号", "품번", "品番", "Referencia", "Артикул"],
  fluids: ["Refrigerant", "Fluide frigorigène", "制冷剂", "냉매", "冷媒", "Refrigerante", "Хладагент"],
  fName: ["Fluid, for example R32", "Fluide, par exemple R32", "制冷剂，例如 R32", "냉매, 예: R32", "冷媒（例：R32）", "Fluido, por ejemplo R32", "Хладагент, например R32"],
  op: ["Operation", "Opération", "操作", "작업", "作業", "Operación", "Операция"],
  op_added: ["Added", "Chargé", "充注", "충전", "充填", "Cargado", "Заправлено"],
  op_recovered: ["Recovered", "Récupéré", "回收", "회수", "回収", "Recuperado", "Откачано"],
  op_leak_test: ["Leak test", "Contrôle d’étanchéité", "检漏", "누설 검사", "漏えい点検", "Control de fugas", "Проверка на утечку"],
  kg: ["Mass (kg)", "Masse (kg)", "质量（kg）", "질량(kg)", "質量（kg）", "Masa (kg)", "Масса (кг)"],
  circuit: ["Circuit", "Circuit", "回路", "회로", "回路", "Circuito", "Контур"],
  leak: ["Leak test result", "Résultat du contrôle", "检漏结果", "누설 검사 결과", "点検結果", "Resultado del control", "Результат проверки"],
  l_found: ["Leak found", "Fuite détectée", "发现泄漏", "누설 발견", "漏えいあり", "Fuga detectada", "Утечка найдена"],
  l_not_found: ["No leak", "Aucune fuite", "无泄漏", "누설 없음", "漏えいなし", "Sin fuga", "Утечки нет"],
  l_repaired: ["Leak repaired", "Fuite réparée", "泄漏已修复", "누설 수리 완료", "漏えい修理済み", "Fuga reparada", "Утечка устранена"],
  add: ["Add", "Ajouter", "添加", "추가", "追加", "Añadir", "Добавить"],
  remove: ["Remove", "Retirer", "移除", "삭제", "削除", "Quitar", "Убрать"],
  photos: ["Photos (6 at most)", "Photos (6 au plus)", "照片（最多 6 张）", "사진(최대 6장)", "写真（最大6枚）", "Fotos (6 como máximo)", "Фото (не более 6)"],
  signature: ["Signature of the site's representative", "Signature du représentant du site", "现场代表签字", "현장 담당자 서명", "現場担当者の署名", "Firma del representante del sitio", "Подпись представителя объекта"],
  signer: ["Name of the person signing", "Nom du signataire", "签字人姓名", "서명자 이름", "署名者の氏名", "Nombre de quien firma", "Имя подписавшего"],
  clear: ["Clear", "Effacer", "清除", "지우기", "消去", "Borrar", "Очистить"],
  remarks: ["Remarks", "Remarques", "备注", "비고", "備考", "Observaciones", "Замечания"],
  send: ["Send the report", "Envoyer le compte rendu", "发送报告", "보고서 보내기", "報告を送信", "Enviar el informe", "Отправить отчёт"],
  need: ["Give the day, the arrival and departure times, and what was done.", "Indiquez le jour, les heures d’arrivée et de départ, et ce qui a été fait.", "请填写日期、到达和离开时间，以及完成的工作。", "날짜, 도착·출발 시간, 수행한 작업을 입력하세요.", "日付、到着・退出時刻、実施した作業を入力してください。", "Indique el día, las horas de llegada y salida, y lo que se hizo.", "Укажите день, время прибытия и отъезда и что было сделано."],
  kept: ["Saved on this phone. It is sent as soon as the network is back.", "Enregistré sur ce téléphone. L’envoi part dès que le réseau revient.", "已保存在本机。网络恢复后立即发送。", "이 휴대폰에 저장했습니다. 네트워크가 돌아오면 바로 전송됩니다.", "この端末に保存しました。通信が戻りしだい送信します。", "Guardado en este teléfono. Se envía en cuanto vuelva la red.", "Сохранено в телефоне. Отправится, как только появится сеть."],
  // True whether the report is filed at receipt (complete) or waits for the owner: the phone is not told which,
  // only what its own report lacks.
  sentOk: ["Sent. The office has received it.", "Envoyé. Le bureau l’a reçu.", "已发送。办公室已收到。", "전송했습니다. 사무실에서 받았습니다.", "送信しました。事務所が受け取りました。", "Enviado. La oficina lo ha recibido.", "Отправлено. Офис его получил."],
  plate: ["Nameplate photo", "Photo de plaque", "铭牌照片", "명판 사진", "銘板の写真", "Foto de la placa", "Фото шильдика"],
  plateKind: ["Kind of machine", "Type de machine", "设备类型", "장비 종류", "機器の種類", "Tipo de máquina", "Тип оборудования"],
  platePhoto: ["Photo of the plate", "Photo de la plaque", "铭牌照片", "명판 사진", "銘板の写真", "Foto de la placa", "Фото шильдика"],
  sendPlate: ["Send the photo", "Envoyer la photo", "发送照片", "사진 보내기", "写真を送信", "Enviar la foto", "Отправить фото"],
  needPlate: ["Say what kind of machine it is and take the photo.", "Indiquez le type de machine et prenez la photo.", "请说明设备类型并拍照。", "장비 종류를 입력하고 사진을 찍으세요.", "機器の種類を入力し、写真を撮ってください。", "Indique el tipo de máquina y haga la foto.", "Укажите тип оборудования и сделайте фото."],
  entries: ["Your entries", "Vos envois", "您的记录", "내 전송 내역", "送信履歴", "Sus envíos", "Ваши записи"],
  s_waiting: ["Waiting for the network", "En attente du réseau", "等待网络", "네트워크 대기 중", "通信待ち", "Esperando la red", "Ожидает сети"],
  s_sent: ["Sent", "Envoyé", "已发送", "전송됨", "送信済み", "Enviado", "Отправлено"],
  s_refused: ["Refused", "Refusé", "被拒绝", "거부됨", "拒否", "Rechazado", "Отклонено"],
  r_not_assigned: ["This work order is not assigned to you any more.", "Cette intervention ne vous est plus attribuée.", "该工单已不再分配给您。", "이 작업 지시는 더 이상 배정되어 있지 않습니다.", "この作業指示は担当から外れました。", "Esta orden de trabajo ya no está asignada a usted.", "Эта заявка вам больше не назначена."],
  r_invalid: ["The office's device refused this entry. Check the day, the times and the work done.", "L’appareil du bureau a refusé cet envoi. Vérifiez le jour, les heures et les travaux.", "办公室设备拒绝了这条记录。请检查日期、时间和工作内容。", "사무실 기기가 이 항목을 거부했습니다. 날짜, 시간, 작업 내용을 확인하세요.", "事務所の端末がこの送信を拒否しました。日付、時刻、作業内容を確認してください。", "El equipo de la oficina rechazó este envío. Revise el día, las horas y el trabajo.", "Устройство офиса отклонило запись. Проверьте день, время и работы."],
  r_photo: ["A photo was refused: JPEG or PNG, 2.5 MB at most.", "Une photo a été refusée : JPEG ou PNG, 2,5 Mo au plus.", "有照片被拒绝：仅限 JPEG 或 PNG，最大 2.5 MB。", "사진이 거부되었습니다: JPEG 또는 PNG, 최대 2.5MB.", "写真が拒否されました：JPEG または PNG、2.5 MB まで。", "Se rechazó una foto: JPEG o PNG, 2,5 MB como máximo.", "Фото отклонено: JPEG или PNG, не более 2,5 МБ."],
  r_too_large: ["This entry is too large. Send fewer photos.", "Cet envoi est trop lourd. Envoyez moins de photos.", "这条记录太大。请减少照片。", "항목이 너무 큽니다. 사진을 줄여 주세요.", "送信内容が大きすぎます。写真を減らしてください。", "Este envío es demasiado grande. Envíe menos fotos.", "Запись слишком большая. Отправьте меньше фото."],
  docs: ["Documentation of this machine", "Documentation de cette machine", "本设备的技术文档", "이 장비의 문서", "この機器の資料", "Documentación de esta máquina", "Документация этой машины"],
  docsAsk: ["Your question", "Votre question", "您的问题", "질문", "質問", "Su pregunta", "Ваш вопрос"],
  docsSearch: ["Search the documentation", "Chercher dans la documentation", "搜索文档", "문서 검색", "資料を検索", "Buscar en la documentación", "Искать в документации"],
  docsNone: ["No document has been imported for this machine.", "Aucun document n’a été importé pour cette machine.", "尚未为此设备导入任何文档。", "이 장비에 대해 가져온 문서가 없습니다.", "この機器の資料は取り込まれていません。", "No se ha importado ningún documento para esta máquina.", "Для этой машины документы не загружены."],
  docsNoMatch: ["No passage answers this question. Try the manufacturer's words.", "Aucun passage ne répond à cette question. Essayez les mots du constructeur.", "没有回答该问题的段落。请尝试使用厂家的用词。", "이 질문에 답하는 구절이 없습니다. 제조사의 용어로 시도해 보세요.", "この質問に答える箇所はありません。メーカーの用語で試してください。", "Ningún pasaje responde a esta pregunta. Pruebe con las palabras del fabricante.", "Ни один фрагмент не отвечает на вопрос. Попробуйте термины производителя."],
  docsLater: ["The documentation needs a connection. Try again when you have signal.", "La documentation demande une connexion. Réessayez quand vous avez du réseau.", "查阅文档需要网络连接。有信号时请重试。", "문서를 보려면 연결이 필요합니다. 신호가 잡히면 다시 시도하세요.", "資料の閲覧には接続が必要です。電波のある場所で再試行してください。", "La documentación necesita conexión. Inténtelo de nuevo cuando tenga señal.", "Для документации нужна связь. Повторите, когда появится сеть."],
  docsPage: ["page", "page", "第", "쪽", "ページ", "página", "стр."],
  docsNote: ["Excerpts of the document, as written. Read the page before acting.", "Extraits du document, tels quels. Lisez la page avant d’agir.", "文档原文摘录。操作前请阅读该页。", "문서의 원문 발췌입니다. 작업 전에 해당 쪽을 읽으세요.", "資料の原文の抜粋です。作業前に該当ページを読んでください。", "Extractos del documento, tal cual. Lea la página antes de actuar.", "Выдержки из документа как есть. Прочтите страницу перед работой."],
  noCookie: ["This browser refuses cookies, so this link cannot be tied to this phone. Allow cookies for this page (or leave private browsing), then open the link again; entries not yet sent stay on this phone.", "Ce navigateur refuse les cookies : ce lien ne peut pas être rattaché à ce téléphone. Autorisez les cookies pour cette page (ou quittez la navigation privée), puis rouvrez le lien ; les envois en attente restent sur ce téléphone.", "此浏览器拒绝 Cookie，因此无法将此链接绑定到本机。请允许此页面使用 Cookie（或退出无痕浏览），然后重新打开链接；未发送的记录仍保存在本机。", "이 브라우저가 쿠키를 거부하여 이 링크를 이 휴대폰에 연결할 수 없습니다. 이 페이지의 쿠키를 허용하거나 시크릿 모드를 종료한 뒤 링크를 다시 여세요. 전송되지 않은 기록은 이 휴대폰에 남아 있습니다.", "このブラウザーは Cookie を拒否しているため、このリンクをこの端末に結び付けられません。このページの Cookie を許可する（またはプライベートブラウズを終了する）うえで、リンクを開き直してください。未送信の記録はこの端末に残ります。", "Este navegador rechaza las cookies, por lo que este enlace no puede asociarse a este teléfono. Permita las cookies para esta página (o salga de la navegación privada) y vuelva a abrir el enlace; los envíos pendientes se conservan en este teléfono.", "Этот браузер отклоняет файлы cookie, поэтому ссылку нельзя привязать к этому телефону. Разрешите cookie для этой страницы (или выйдите из приватного режима) и откройте ссылку снова; неотправленные записи остаются на этом телефоне."],
  ended: ["This link is no longer valid. Ask the office for a new one; entries not yet sent stay on this phone.", "Ce lien n’est plus valable. Demandez-en un nouveau au bureau ; les envois en attente restent sur ce téléphone.", "此链接已失效。请向办公室索取新链接；未发送的记录仍保存在本机。", "이 링크는 더 이상 유효하지 않습니다. 사무실에 새 링크를 요청하세요. 전송되지 않은 항목은 이 휴대폰에 남아 있습니다.", "このリンクは無効になりました。事務所に新しいリンクを依頼してください。未送信の内容はこの端末に残ります。", "Este enlace ya no es válido. Pida uno nuevo a la oficina; los envíos pendientes siguen en este teléfono.", "Ссылка больше не действует. Попросите в офисе новую; неотправленные записи остаются в телефоне."],
  annex: ["What the maintenance attestation must state", "Ce que l’attestation d’entretien doit indiquer", "维护证明须写明的内容", "유지보수 증명서에 적어야 할 내용", "保守証明書に記載する内容", "Lo que debe indicar el certificado de mantenimiento", "Что должно быть указано в акте обслуживания"],
  annexNote: ["Asked for the maintenance of a system of 4 to 70 kW. Leave empty what does not apply.", "Demandé pour l’entretien d’un système de 4 à 70 kW. Laissez vide ce qui ne s’applique pas.", "针对 4 至 70 kW 系统的维护。不适用的项目请留空。", "4~70 kW 시스템의 유지보수에 요구됩니다. 해당 없는 항목은 비워 두세요.", "4〜70 kW のシステムの保守で求められます。該当しない項目は空欄のままにしてください。", "Se pide para el mantenimiento de un sistema de 4 a 70 kW. Deje vacío lo que no proceda.", "Требуется при обслуживании системы от 4 до 70 кВт. Оставьте пустым то, что не относится."],
  a_checks: ["Points checked", "Points de contrôle vérifiés", "已检查的项目", "점검한 항목", "点検した項目", "Puntos comprobados", "Проверенные пункты"],
  a_instruments: ["Measuring instruments (brand, reference)", "Appareils de mesure (marque, référence)", "测量仪器（品牌、型号）", "측정 기기(브랜드, 모델)", "測定器（メーカー、型番）", "Aparatos de medida (marca, referencia)", "Измерительные приборы (марка, модель)"],
  a_measures: ["Measurement results", "Résultats des mesures", "测量结果", "측정 결과", "測定結果", "Resultados de las medidas", "Результаты измерений"],
  a_faults: ["Faults found", "Défauts constatés", "发现的缺陷", "발견한 결함", "確認した不具合", "Defectos observados", "Обнаруженные неисправности"],
  a_actions: ["Actions taken", "Actions menées", "已采取的措施", "수행한 조치", "実施した処置", "Acciones realizadas", "Выполненные действия"],
  a_advice: ["Advice given", "Conseils donnés", "给出的建议", "제공한 권고", "行った助言", "Consejos dados", "Данные рекомендации"],
  ahead: ["The departure is later than now. Check the day and the hours.", "Le départ est plus tard que maintenant. Vérifiez le jour et les heures.", "离开时间晚于现在。请检查日期和时间。", "출발 시각이 현재보다 늦습니다. 날짜와 시간을 확인하세요.", "退出時刻が現在より後になっています。日付と時刻を確認してください。", "La salida es posterior a ahora. Compruebe el día y las horas.", "Время ухода позже текущего. Проверьте день и время."],
  resend: ["Send again", "Renvoyer", "重新发送", "다시 보내기", "再送信", "Reenviar", "Отправить снова"],
  askOffice: ["The office has been told. Once the work order is yours again, send it again.", "Le bureau est prévenu. Dès que l’intervention vous est rendue, renvoyez-le.", "已通知办公室。工单重新分配给您后，请再次发送。", "사무실에 알렸습니다. 작업 지시가 다시 배정되면 다시 보내세요.", "事務所に通知しました。作業指示が再び割り当てられたら、もう一度送信してください。", "La oficina está avisada. Cuando la orden vuelva a ser suya, reenvíelo.", "Офис уведомлён. Когда наряд снова назначат вам, отправьте отчёт ещё раз."],
  retry: ["Send now", "Envoyer maintenant", "立即发送", "지금 보내기", "今すぐ送信", "Enviar ahora", "Отправить сейчас"],
  discard: ["Delete from this phone", "Supprimer de ce téléphone", "从本机删除", "이 휴대폰에서 삭제", "この端末から削除", "Eliminar de este teléfono", "Удалить с телефона"],
  rule: ["What you send goes to the office's device only. Nothing is filed or sent to a client before the office has read it.", "Ce que vous envoyez va uniquement sur l’appareil du bureau. Rien n’est classé ni transmis à un client avant sa relecture.", "您发送的内容只会到达办公室的设备。办公室审阅之前，不会归档，也不会发给客户。", "보낸 내용은 사무실 기기로만 전달됩니다. 사무실에서 확인하기 전에는 기록되거나 고객에게 전달되지 않습니다.", "送信した内容は事務所の端末にのみ届きます。事務所が確認するまで、記録も顧客への送付も行われません。", "Lo que envía llega solo al equipo de la oficina. Nada se archiva ni se envía a un cliente antes de que la oficina lo lea.", "Отправленное попадает только на устройство офиса. Ничего не вносится и не отправляется клиенту, пока офис не прочитает."],
  noscript: ["This page needs scripts, to keep your entries on the phone when there is no network.", "Cette page a besoin des scripts, pour garder vos envois sur le téléphone quand il n’y a pas de réseau.", "此页面需要脚本，以便在没有网络时将记录保存在手机上。", "네트워크가 없을 때 항목을 휴대폰에 보관하려면 이 페이지에 스크립트가 필요합니다.", "通信がないときに入力内容を端末に保存するため、このページにはスクリプトが必要です。", "Esta página necesita scripts para guardar sus envíos en el teléfono cuando no hay red.", "Этой странице нужны скрипты, чтобы хранить записи в телефоне, когда нет сети."],
  // What a report lacks against its work order. The same words as the owner reads in the brief (screen-company.js
  // briefReportLacks and briefReportLack*; a test holds them equal), so that the office and the site name one thing.
  lacks: ["Missing: {list}", "Il manque : {list}", "缺少：{list}", "누락: {list}", "不足：{list}", "Falta: {list}", "Не хватает: {list}"],
  g_report: ["the account of the work done", "le récit des travaux réalisés", "所做工作的说明", "수행한 작업 내용", "実施した作業の記載", "el relato del trabajo realizado", "описание выполненных работ"],
  g_photo: ["the photo its maintenance plan asks for", "la photo demandée par son plan de maintenance", "维护计划要求的照片", "유지보수 계획이 요구하는 사진", "保守計画で求められる写真", "la foto que pide su plan de mantenimiento", "фото, которого требует план обслуживания"],
  g_acceptance: ["the site’s signature", "la signature du site", "现场代表的签字", "현장 담당자의 서명", "現場担当者の署名", "la firma del sitio", "подпись представителя объекта"],
  lacksNote: ["Complete it now, or send it as it is: the office will read it before filing it.", "Complétez-le maintenant, ou envoyez-le tel quel : le bureau le lira avant de le classer.", "请现在补全，或按原样发送：办公室会先阅读再归档。", "지금 보완하거나 그대로 보내세요. 사무실에서 읽은 뒤 분류합니다.", "今すぐ補うか、このまま送信してください。事務所が確認してから整理します。", "Complételo ahora o envíelo tal cual: la oficina lo leerá antes de archivarlo.", "Дополните его сейчас или отправьте как есть: в офисе его прочитают, прежде чем подшить."],
  sendAnyway: ["Send anyway", "Envoyer quand même", "仍然发送", "그대로 보내기", "このまま送信", "Enviar de todos modos", "Всё равно отправить"],
  // In "Your entries": what the office's device answered about this report.
  got: ["Received", "Reçu", "已收到", "수신됨", "受信済み", "Recibido", "Получено"],
  gotComplete: ["Received, complete", "Reçu, complet", "已收到，内容完整", "수신됨, 빠진 것 없음", "受信済み・不備なし", "Recibido, completo", "Получено, всё на месте"],
  lacksIn: ["missing: {list}", "il manque : {list}", "缺少：{list}", "누락: {list}", "不足：{list}", "falta: {list}", "не хватает: {list}"],
  timesCheck: ["day or hours to check", "jour ou heures à vérifier", "日期或时间待核对", "날짜 또는 시간 확인 필요", "日付または時刻要確認", "día u horas por comprobar", "проверьте день или время"],
  completeIt: ["Complete it", "Compléter", "补全", "보완하기", "補う", "Completar", "Дополнить"],
  // A count is written as the language counts: one row for each plural form it has (Intl.PluralRules names them),
  // "other" standing for the forms a language does not tell apart. Never "(s)".
  sent_one: ["{n} already sent", "{n} déjà envoyé", "已发送 {n} 份", "{n}건 전송됨", "{n}件送信済み", "{n} ya enviado", "{n} уже отправлен"],
  sent_other: ["{n} already sent", "{n} déjà envoyés", "已发送 {n} 份", "{n}건 전송됨", "{n}件送信済み", "{n} ya enviados", "{n} уже отправлено"],
};

export const TECHNICIAN_COPY_KEYS = Object.freeze(Object.keys(COPY));
/** The page's words in one language. */
export function technicianCopy(locale) {
  const i = Math.max(0, ORDER.indexOf(clientLocale(locale)));
  return Object.fromEntries(Object.entries(COPY).map(([k, v]) => [k, v[i]]));
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * The version of the page: its shell, its words and its script go together. A phone keeps the page to open it with
 * no signal, so it can hold an earlier one: the worker below keeps the three of one version, and the script asks
 * for the shell again when the words it finds are not its own. Raise it when the script needs a word, or reads the
 * phone's own records differently.
 */
export const TECHNICIAN_PAGE_VERSION = 3;

/** The page a field link opens: a shell with the words of one language. It carries no record. */
export function technicianPageHtml(locale = "fr", { chosen = "" } = {}) {
  const lang = clientLocale(locale), t = technicianCopy(lang);
  // Inert data for the script: "<" never appears raw, so it cannot close its own element.
  const copy = JSON.stringify({ ...t, lang, v: TECHNICIAN_PAGE_VERSION }).replace(/</g, "\\u003c");
  const langs = CLIENT_LOCALES.map((l) => (l === lang ? `<strong>${esc(CLIENT_LOCALE_NAMES[l])}</strong>` : `<a href="?lang=${l}" hreflang="${l}">${esc(CLIENT_LOCALE_NAMES[l])}</a>`)).join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>${esc(t.title)}</title><style>
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--fg:#14171c;--mid:#4b5563;--line:#d7dbe2}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--fg:#f2f4f7;--mid:#aab2bf;--line:#2a2f38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
header{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 16px;padding-top:max(12px,env(safe-area-inset-top));display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center;justify-content:space-between}
header strong{font-size:16px}header span{font-size:14px;color:var(--mid)}.net{display:inline-flex;align-items:center;gap:8px}.net i{width:10px;height:10px;border-radius:50%;background:var(--fg)}.net.off i{background:transparent;border:2px solid var(--fg)}
main{max-width:720px;margin:0 auto;padding:16px 16px 48px;display:grid;gap:16px}h1{font-size:22px;line-height:1.2;margin:0}h2{font-size:17px;margin:8px 0 0}h3{font-size:15px;margin:0}
p{margin:0}.mid{color:var(--mid);font-size:14px}.lines{white-space:pre-line;overflow-wrap:anywhere}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;display:grid;gap:8px;min-width:0}
button.card{font:inherit;color:inherit;text-align:left;cursor:pointer;width:100%}.kind{justify-self:start;padding:1px 8px;border:1px solid var(--fg);border-radius:6px;font-size:12px;font-weight:600}.kind.c{border-style:dashed}
.note{border:1px solid var(--fg);border-radius:12px;padding:12px 16px;background:var(--card)}
form{display:grid;gap:16px}label{display:grid;gap:4px;font-size:14px;color:var(--mid);min-width:0}fieldset{border:1px solid var(--line);border-radius:12px;padding:12px;margin:0;display:grid;gap:12px;min-width:0}legend{font-weight:600;font-size:15px;padding:0 4px}
input,select,textarea{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;min-height:44px;width:100%;min-width:0}textarea{min-height:96px;resize:vertical}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}.row{display:grid;gap:12px;border-top:1px solid var(--line);padding-top:12px}
.check{display:flex;gap:12px;align-items:center;color:var(--fg);font-size:16px;min-height:44px}.check input{width:24px;height:24px;min-height:0;flex:0 0 auto}
button{font:inherit;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}button.primary{border-color:var(--fg);background:var(--fg);color:var(--bg);font-weight:600}button:disabled{opacity:.6;cursor:default}
.acts{display:flex;gap:8px;flex-wrap:wrap}.thumbs{display:flex;gap:8px;flex-wrap:wrap}.thumbs img{width:72px;height:72px;object-fit:cover;border-radius:8px;border:1px solid var(--line)}
canvas{width:100%;height:160px;border:1px dashed var(--mid);border-radius:8px;background:#fff;touch-action:none}
[hidden]{display:none!important}.err{color:var(--fg);border-left:4px solid var(--fg);padding-left:12px;font-weight:600}ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.langs{display:flex;flex-wrap:wrap;gap:8px 16px;max-width:720px;margin:0 auto;padding:16px;border-top:1px solid var(--line);font-size:14px}.langs a{color:var(--mid);padding:8px 0}.langs strong{padding:8px 0}
</style></head><body>
<header><strong id="who">${esc(t.title)}</strong><span id="net" class="net" role="status"></span></header>
<main id="app"><p class="mid">${esc(t.loading)}</p></main>
<noscript><p class="note">${esc(t.noscript)}</p></noscript>
<nav class="langs" aria-label="Language">${langs}</nav>
<script type="application/json" id="copy">${copy}</script><script src="app.js" defer></script>
</body></html>`;
}

/**
 * The page's script. Fixed text: no record, name or secret is ever written into it. It is kept free
 * of backticks so it can sit in this template unchanged.
 */
export const TECHNICIAN_APP_JS = String.raw`(function () {
  "use strict";
  var T = JSON.parse(document.getElementById("copy").textContent);
  var root = document.getElementById("app"), net = document.getElementById("net"), who = document.getElementById("who");
  var BASE = location.pathname, LS = "bz-field:" + BASE;
  var state = { jobs: null, cached: false, job: null, ended: false, noCookie: false, flash: "", entries: [], warned: "", completing: "" };
  var form = null, photos = [], signature = "", plate = "";
  // This script and the shell's words are one version (TECHNICIAN_PAGE_VERSION). A phone can hold the shell of an
  // earlier one, kept to open with no signal: it is asked again, once, so that no word is missing on the screen.
  var V = 3;
  if (T.v !== V) { try { if (sessionStorage.getItem(LS + ":v") !== String(V)) { sessionStorage.setItem(LS + ":v", String(V)); location.reload(); return; } } catch (e) {} }
  function t(k) { return T[k] || k; }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag), k;
    for (k in attrs || {}) {
      if (k === "text") n.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) n.setAttribute(k, "");
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(LS + k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(LS + k); else localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} }

  // Entries live in the phone's own database until the office's device has answered for each.
  var memory = [], opening = null;
  function open() {
    if (!opening) opening = new Promise(function (ok) {
      try {
        var r = indexedDB.open("bz-field" + BASE, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("entries", { keyPath: "key" }); };
        r.onsuccess = function () { ok(r.result); };
        r.onerror = r.onblocked = function () { ok(null); };
      } catch (e) { ok(null); }
    });
    return opening;
  }
  function tx(mode, work) {
    return open().then(function (d) {
      if (!d) return work(null);
      return new Promise(function (ok, no) {
        var x = d.transaction("entries", mode), req = work(x.objectStore("entries"));
        x.oncomplete = function () { ok(req && req.result); };
        x.onerror = x.onabort = function () { no(x.error); };
      });
    });
  }
  function all() { return tx("readonly", function (s) { return s ? s.getAll() : memory.slice(); }).then(function (l) { return (l || []).sort(function (a, b) { return a.at - b.at; }); }); }
  function put(e) { return tx("readwrite", function (s) { if (s) return s.put(e); memory = memory.filter(function (x) { return x.key !== e.key; }).concat([e]); }); }
  function drop(key) { return tx("readwrite", function (s) { if (s) return s.delete(key); memory = memory.filter(function (x) { return x.key !== key; }); }); }
  function newKey() { var b = new Uint8Array(16), s = "", i; crypto.getRandomValues(b); for (i = 0; i < b.length; i++) s += (b[i] + 256).toString(16).slice(1); return s; }

  // A link with no phone answers the first exchange with a secret and nothing else (428): the
  // same request is sent again, now carrying it, and that one makes the link this phone's. If the
  // answer is the same a second time, this browser did not keep the cookie, and asking again
  // would never end: the page says so instead.
  // Exchanges go one at a time. Two sent together before the phone has its secret would each be
  // handed a different one, and the one that came back second would be taken for another device.
  var line = Promise.resolve();
  function ask(path, init) {
    var go = function () {
      return fetch(path, init).then(function (r) {
        if (r.status !== 428) { state.noCookie = false; return r; }
        // An answer whose body is never read stays open in the browser: finish it before asking again.
        var done = function (x) { return x.text().then(function () {}, function () {}); };
        return done(r).then(function () { return fetch(path, init); }).then(function (again) {
          state.noCookie = again.status === 428;
          return state.noCookie ? done(again).then(function () { return again; }) : again;
        });
      });
    };
    var mine = line.then(go, go);
    line = mine.then(function () {}, function () {});
    return mine;
  }
  var sending = false, took = 0;
  function sendOne(e) {
    return ask("entry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(e.payload), cache: "no-store" }).then(function (r) {
      if (r.status === 200) return r.json().catch(function () { return {}; }).then(function (b) {
        e.state = "sent"; e.sentAt = Date.now(); took++;
        // What the office's device found this report to lack against its work order: its answer is the one that counts.
        if (b && Array.isArray(b.missing)) e.gaps = b.missing.filter(function (g) { return typeof g === "string"; }).slice(0, 8);
        // A report that lacks something keeps its fields on this phone, to be completed with nothing retyped.
        if (!(e.gaps && e.gaps.length)) e.payload = null;
        return put(e).then(function () { return e.job && e.kind === "field_report" ? all() : []; }).then(function (list) {
          // One line for a work order's report: the earlier send this one completes leaves the list.
          return Promise.all(list.filter(function (x) { return x.key !== e.key && x.job === e.job && x.kind === "field_report" && x.state === "sent" && x.gaps && x.gaps.length && x.at < e.at; }).map(function (x) { return drop(x.key); }));
        }).then(function () { return true; });
      });
      if (r.status === 422 || r.status === 413) return r.json().catch(function () { return {}; }).then(function (b) { e.state = "refused"; e.reason = b.code || "invalid"; return put(e).then(function () { return true; }); });
      if (r.status === 404) { state.ended = true; return false; }
      return false;
    }, function () { return false; });
  }
  // One at a time, in the order typed; the first one that cannot go stops the round.
  function flush() {
    // Without its cookie this browser cannot send anything: entries wait until the page is opened again.
    if (sending || state.ended || state.noCookie) return Promise.resolve();
    sending = true;
    return all().then(function (list) {
      return list.filter(function (e) { return e.state === "waiting"; }).reduce(function (p, e) { return p.then(function (go) { return go ? sendOne(e) : false; }); }, Promise.resolve(true));
    }).catch(function () {}).then(function () {
      sending = false;
      // The office took something: the list of work orders says so too ("1 already sent"), not only "Your entries".
      var sent = took; took = 0;
      return refresh().then(function () { if (sent && !state.job) return load(); });
    });
  }
  function refresh() {
    return all().then(function (list) {
      var old = Date.now() - 7 * 86400000;
      list.filter(function (e) { return e.state === "sent" && e.sentAt < old; }).forEach(function (e) { drop(e.key); });
      state.entries = list.filter(function (e) { return !(e.state === "sent" && e.sentAt < old); });
      // What was said while an entry waited is no longer true once nothing waits.
      if (state.flash === t("kept") && !state.entries.some(function (e) { return e.state === "waiting"; }) && state.entries.some(function (e) { return e.state === "sent"; })) state.flash = t("sentOk");
      bar(); if (!state.job) render();
    });
  }
  function bar() {
    var n = state.entries.filter(function (e) { return e.state === "waiting"; }).length, on = navigator.onLine !== false;
    net.className = "net" + (on ? "" : " off");
    net.textContent = "";
    net.appendChild(el("i"));
    net.appendChild(document.createTextNode((on ? t("online") : t("offline")) + (n ? " · " + n + " " + t("toSend") : "")));
  }
  function load() {
    return ask("jobs", { cache: "no-store" }).then(function (r) {
      if (r.status === 404) { state.ended = true; lsSet(":jobs", null); state.jobs = null; return; }
      if (!r.ok) throw new Error("later");
      return r.json().then(function (j) { state.jobs = j; state.cached = false; lsSet(":jobs", j); });
    }).catch(function () { var c = lsGet(":jobs"); if (c) { state.jobs = c; state.cached = true; } else if (!state.jobs) state.jobs = { jobs: [], technician: "", provider: "" }, state.cached = true; }).then(function () { if (!state.job) render(); });
  }

  // An hour as the page's language writes a short time: "9:00 AM" in English, "09:00" in French. Asked as two digits
  // in every language, English read "09:00 AM", which no clock shows (as shortTime does for the app, proposalDay.js).
  var HOUR = (function () {
    try {
      var parts = new Intl.DateTimeFormat(T.lang, { timeStyle: "short", timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2024, 0, 1, 6)));
      for (var i = 0; i < parts.length; i++) if (parts[i].type === "hour") return parts[i].value.length === 1 ? "numeric" : "2-digit";
    } catch (e) {}
    return "2-digit";
  })();
  // A day as the page's language writes it ("13 déc. 2026"), from the day the records carry ("2026-12-13").
  function dayText(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return String(iso || "");
    try { return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(T.lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); } catch (e) { return m[0]; }
  }
  // A count as the page's language counts: "1 déjà envoyé", "2 déjà envoyés".
  var PLURAL = (function () { try { return new Intl.PluralRules(T.lang); } catch (e) { return null; } })();
  function counted(key, n) { return (T[key + "_" + (PLURAL ? PLURAL.select(n) : "other")] || T[key + "_other"] || "").replace("{n}", n); }
  function when(j) {
    if (j.plannedAt) return t("planned") + " " + new Date(j.plannedAt).toLocaleString(T.lang, { weekday: "short", day: "numeric", month: "short", hour: HOUR, minute: "2-digit" });
    if (j.dueOn) return t("due") + " " + dayText(j.dueOn);
    return t("unplanned");
  }
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // The six items the attestation of a maintenance visit must state: asked when the office says this job needs them.
  var ANNEX = ["checks", "instruments", "measures", "faults", "actions", "advice"];
  // A draft kept on the phone before these fields existed has none yet.
  function annexOf(f) { if (!f.annex || typeof f.annex !== "object") f.annex = {}; ANNEX.forEach(function (k) { if (typeof f.annex[k] !== "string") f.annex[k] = ""; }); return f.annex; }
  function blank(j) {
    return { day: today(), start: "", end: "", breakMinutes: "", workPerformed: "", remarks: "", checklist: (j.checklist || []).map(function (l) { return { label: l, done: false }; }),
      equipment: j.equipment ? [{ label: j.equipment, outcome: "unknown", finding: "unknown", measurements: [], nextAction: "" }] : [], parts: [], fluids: [], signature: { name: "", signed: false } };
  }
  function field(label, input) { return el("label", {}, [el("span", { text: label }), input]); }
  // A draft kept on the phone before this field existed has no estimate yet.
  function estimateOf(e) { if (!e.estimate || typeof e.estimate !== "object") e.estimate = { hours: "", parts: [] }; if (!Array.isArray(e.estimate.parts)) e.estimate.parts = []; return e.estimate; }
  function input(obj, key, attrs) {
    var a = { value: obj[key] == null ? "" : obj[key], oninput: function (e) { obj[key] = e.target.value; draft(); } }, k;
    for (k in attrs || {}) a[k] = attrs[k];
    var n = el(a.rows ? "textarea" : "input", a);
    if (a.rows) n.value = a.value;
    return n;
  }
  function select(obj, key, prefix, values) {
    var n = el("select", { onchange: function (e) { obj[key] = e.target.value; draft(); render(); } }, values.map(function (v) { return el("option", { value: v, text: t((v === "unknown" ? "o_" : prefix) + v) }); }));
    n.value = obj[key]; return n;
  }
  function draft() { if (state.job && form) lsSet(":draft:" + state.job.key, form); recheck(); }
  function rows(title, list, make, fresh) {
    return el("fieldset", {}, [el("legend", { text: title })].concat(list.map(function (item, i) {
      return el("div", { class: "row" }, make(item).concat([el("div", { class: "acts" }, [el("button", { type: "button", text: t("remove"), onclick: function () { list.splice(i, 1); draft(); render(); } })])]));
    })).concat([el("div", { class: "acts" }, [el("button", { type: "button", text: t("add"), onclick: function () { list.push(fresh()); draft(); render(); } })])]));
  }
  function shrink(file) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = function () { URL.revokeObjectURL(url); no(new Error("photo")); };
      img.src = url;
    });
  }
  function pad(canvas) {
    var g = canvas.getContext("2d"), down = false;
    function at(e) { var r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; }
    g.lineWidth = 3; g.lineCap = "round"; g.strokeStyle = "#14171c";
    if (signature) { var img = new Image(); img.onload = function () { g.drawImage(img, 0, 0); }; img.src = signature; }
    canvas.addEventListener("pointerdown", function (e) { down = true; var p = at(e); g.beginPath(); g.moveTo(p[0], p[1]); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
    canvas.addEventListener("pointermove", function (e) { if (!down) return; var p = at(e); g.lineTo(p[0], p[1]); g.stroke(); });
    canvas.addEventListener("pointerup", function () { if (!down) return; down = false; signature = canvas.toDataURL("image/png"); form.signature.signed = true; draft(); });
  }
  // lacks: what this page found the report to lack when it was sent as it is. old: the entry it completes.
  function keep(job, kind, payload, label, lacks, old) {
    var key = newKey(), entry = { key: key, at: Date.now(), state: "waiting", kind: kind, label: label, payload: payload, job: job.key };
    payload.entryKey = key; payload.job = job.key; payload.kind = kind; payload.recordedAt = Date.now();
    if (lacks && lacks.length) entry.lacks = lacks;
    return put(entry).then(function () {
      // The entry this one completes, if the office never had it, is not sent as well.
      return old ? all().then(function (list) { return Promise.all(list.filter(function (x) { return x.key === old && x.state === "waiting"; }).map(function (x) { return drop(x.key); })); }) : null;
    }).then(function () {
      state.flash = navigator.onLine === false ? t("kept") : "";
      return flush().then(function () {
        var e = state.entries.filter(function (x) { return x.key === key; })[0];
        state.flash = !e || e.state === "waiting" ? t("kept") : e.state === "sent" ? t("sentOk") + (said(e.gaps) ? " " + t("lacks").replace("{list}", said(e.gaps)) + "." : "") : t("r_" + e.reason);
      });
    });
  }
  // What the report on the screen would carry, and what it lacks against what its work order asks: the rule of the
  // office's device (fieldReportCheck in shared/fieldReport.js; a test holds the two to the same answers), applied
  // here so that it is said on site, with no signal. The device checks again on arrival.
  function payloadOf(f, photos, signature) {
    var p = { report: JSON.parse(JSON.stringify(f)), photos: photos.map(function (d) { return { data: d }; }), timezone: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || "" };
    if (f.signature && f.signature.signed && String(f.signature.name || "").trim() && signature) p.signatureImage = { data: signature }; else p.report.signature = { name: (f.signature && f.signature.name) || "", signed: false };
    return p;
  }
  function gapsOf(j, p) {
    var out = [];
    if (String(p.report.workPerformed || "").trim().length < 3) out.push("report");
    if ((j.asks || []).indexOf("photo") >= 0 && !p.photos.length) out.push("photo");
    if (!(p.report.signature.signed === true && p.signatureImage)) out.push("acceptance");
    return out;
  }
  // In words: what is missing, and whether the day or the hours are to be checked (only the office's device knows).
  function said(gaps) { return (gaps || []).filter(function (g) { return g === "report" || g === "photo" || g === "acceptance"; }).map(function (g) { return t("g_" + g); }).join(", "); }
  function timed(gaps) { return (gaps || []).some(function (g) { return g === "visit_ahead" || g === "visit_early"; }); }
  var warnBox = null, sendBtn = null;
  // The note follows the form: once completed it goes, and the button sends as usual.
  function recheck() {
    if (!state.warned || !state.job || !form) return;
    state.warned = gapsOf(state.job, payloadOf(form, photos, signature)).join(",");
    if (warnBox) { warnBox.hidden = !state.warned; warnBox.firstChild.textContent = t("lacks").replace("{list}", said(state.warned.split(","))) + "."; }
    if (sendBtn) sendBtn.textContent = state.warned ? t("sendAnyway") : t("send");
  }
  function submitReport(ev) {
    ev.preventDefault();
    var f = form, j = state.job;
    if (!f.day || !f.start || !f.end || f.end <= f.start || String(f.workPerformed).trim().length < 3) { state.error = t("need"); return render(); }
    // A visit cannot end later than now: said here, where the person who knows can correct it. Half an hour of
    // margin, for a report written on the way out.
    if (new Date(f.day + "T" + f.end + ":00").getTime() > Date.now() + 1800000) { state.error = t("ahead"); return render(); }
    state.error = "";
    var payload = payloadOf(f, photos, signature), gaps = gapsOf(j, payload), old = state.completing;
    // Said once, where the person who can complete it still is. Completed, it goes; sent as it is, it goes too:
    // nothing is blocked, and the office reads what it lacks.
    if (gaps.length && !state.warned) { state.warned = gaps.join(","); return render(); }
    keep(j, "field_report", payload, (j.reference || "") + " · " + f.day, gaps, old).then(function () { lsSet(":draft:" + j.key, null); leave(); });
  }
  // A report that lacks something, opened again as it was sent: its text, its photos and the signature it had.
  function complete(e) {
    var j = jobOf(e), p = e.payload;
    if (!j || !p || !p.report) return;
    enter(j);
    form = JSON.parse(JSON.stringify(p.report));
    if (!form.signature || typeof form.signature !== "object") form.signature = { name: "", signed: false };
    photos = (p.photos || []).map(function (x) { return x && x.data; }).filter(Boolean);
    signature = (p.signatureImage && p.signatureImage.data) || "";
    form.signature.signed = !!signature;
    state.completing = e.key;
    render();
  }
  function jobOf(e) { return e.job && state.jobs ? (state.jobs.jobs || []).filter(function (j) { return j.key === e.job; })[0] : null; }
  function canComplete(e) { return e.kind === "field_report" && !!e.payload && !state.ended && !!jobOf(e) && (e.state === "sent" ? !!(e.gaps && e.gaps.length) : e.state === "waiting" && !!(e.lacks && e.lacks.length)); }
  // Where an entry stands, in words: waiting, received with what the office's device found, or refused.
  function standing(e) {
    if (e.state === "refused") return t("s_refused") + " : " + t("r_" + e.reason);
    if (e.state === "waiting") return t("s_waiting") + (said(e.lacks) ? " · " + t("lacksIn").replace("{list}", said(e.lacks)) : "");
    if (!Array.isArray(e.gaps)) return t("s_sent");
    if (!e.gaps.length) return t("gotComplete");
    return [t("got"), said(e.gaps) ? t("lacksIn").replace("{list}", said(e.gaps)) : "", timed(e.gaps) ? t("timesCheck") : ""].filter(Boolean).join(" · ");
  }
  function submitPlate(ev, kind) {
    ev.preventDefault();
    var j = state.job;
    if (!kind.value.trim() || !plate) { state.error = t("needPlate"); return render(); }
    state.error = "";
    keep(j, "nameplate", { equipmentType: kind.value.trim(), photo: { data: plate } }, t("plate") + " · " + j.site).then(leave);
  }
  // The documents the office imported for this job's machine: asked from here, answered with their own lines and page.
  function askManual(j) {
    var m = state.manual;
    if (!m || m.busy || !String(m.q || "").trim()) return;
    m.busy = true; m.error = ""; render();
    ask("manuals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: j.key, q: m.q }), cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("later");
      return r.json();
    }).then(function (out) { m.results = out.results || []; m.reason = out.reason || ""; m.asked = true; }, function () { m.error = t("docsLater"); }).then(function () { m.busy = false; render(); });
  }
  function manualBox(j) {
    var m = state.manual || (state.manual = { q: "", busy: false, results: [], reason: "", error: "", asked: false });
    var q = el("input", { type: "search", maxlength: "300", value: m.q, "aria-label": t("docsAsk"), placeholder: t("docsAsk"), oninput: function (e) { m.q = e.target.value; }, onkeydown: function (e) { if (e.key === "Enter") { e.preventDefault(); askManual(j); } } });
    return el("section", { class: "card" }, [
      el("h2", { text: t("docs") }), q,
      el("div", { class: "acts" }, [el("button", { type: "button", text: t("docsSearch"), disabled: m.busy ? "disabled" : null, onclick: function () { askManual(j); } })]),
      m.error ? el("p", { class: "mid", role: "alert", text: m.error }) : null,
      m.asked && !m.results.length ? el("p", { class: "mid", text: m.reason === "no_document" ? t("docsNone") : t("docsNoMatch") }) : null
    ].concat(m.results.map(function (r) { return el("div", { class: "row" }, [el("strong", { text: r.title + " · " + t("docsPage") + " " + r.page + (r.pageCount ? "/" + r.pageCount : "") }), el("p", { text: r.excerpt })]); }))
      .concat(m.results.length ? [el("p", { class: "mid", text: t("docsNote") })] : []));
  }
  function leave() { state.manual = null; state.job = null; form = null; photos = []; signature = ""; plate = ""; state.error = ""; state.warned = ""; state.completing = ""; render(); window.scrollTo(0, 0); load(); }
  function enter(j) { state.job = j; state.flash = ""; state.error = ""; state.warned = ""; state.completing = ""; form = lsGet(":draft:" + j.key) || blank(j); photos = []; signature = ""; plate = ""; if (form.signature) form.signature.signed = false; render(); window.scrollTo(0, 0); }

  function jobView(j) {
    var f = form, kind = el("input", { type: "text", maxlength: "120" });
    var canvas = el("canvas", { width: "600", height: "240", "aria-label": t("signature") });
    pad(canvas);
    // What was said missing is said for the form as it is now.
    if (state.warned) state.warned = gapsOf(j, payloadOf(f, photos, signature)).join(",");
    warnBox = el("div", { class: "note", role: "alert" }, [el("p", { text: t("lacks").replace("{list}", said(state.warned.split(","))) + "." }), el("p", { class: "mid", text: t("lacksNote") })]);
    warnBox.hidden = !state.warned;
    sendBtn = el("button", { type: "submit", class: "primary", text: state.warned ? t("sendAnyway") : t("send") });
    return [
      el("div", { class: "acts" }, [el("button", { type: "button", text: t("back"), onclick: leave })]),
      el("section", { class: "card" }, [
        el("span", { class: "kind" + (j.type === "corrective" ? " c" : ""), text: t(j.type) }),
        el("h1", { text: j.title }),
        el("p", { class: "mid", text: [j.reference, when(j)].filter(Boolean).join(" · ") }),
        el("p", { text: t("where") + " : " + [j.site, j.address, j.location].filter(Boolean).join(" · ") }),
        j.contact ? el("p", { text: t("contact") + " : " + j.contact }) : null,
        j.equipment ? el("p", { text: t("machine") + " : " + j.equipment }) : null,
        j.description ? el("p", { class: "mid lines", text: j.description }) : null
      ]),
      j.equipment ? manualBox(j) : null,
      el("h2", { text: t("report") }),
      el("form", { novalidate: true, onsubmit: submitReport }, [
        el("div", { class: "grid" }, [field(t("day"), input(f, "day", { type: "date" })), field(t("arrival"), input(f, "start", { type: "time" })), field(t("departure"), input(f, "end", { type: "time" })), field(t("pause"), input(f, "breakMinutes", { type: "number", min: "0", max: "600", inputmode: "numeric" }))]),
        field(t("work"), input(f, "workPerformed", { rows: "4", maxlength: "4000" })),
        f.checklist.length ? el("fieldset", {}, [el("legend", { text: t("checks") })].concat(f.checklist.map(function (c) {
          var box = el("input", { type: "checkbox", onchange: function (e) { c.done = e.target.checked; draft(); } }); box.checked = !!c.done;
          return el("label", { class: "check" }, [box, el("span", { text: c.label })]);
        }))) : null,
        rows(t("machine"), f.equipment, function (e) {
          return [field(t("eqName"), input(e, "label", { type: "text", maxlength: "160" })),
            el("div", { class: "grid" }, [field(t("state"), select(e, "outcome", "o_", ["unknown", "operational", "degraded", "out_of_service"])), field(t("finding"), select(e, "finding", "f_", ["unknown", "fault", "no_fault", "monitoring"]))]),
            rows(t("measure"), e.measurements, function (m) { return [el("div", { class: "grid" }, [field(t("mName"), input(m, "name", { type: "text", maxlength: "60" })), field(t("mValue"), input(m, "value", { type: "text", maxlength: "30", inputmode: "decimal" })), field(t("mUnit"), input(m, "unit", { type: "text", maxlength: "12" }))])]; }, function () { return { name: "", value: "", unit: "" }; }),
            field(t("next"), input(e, "nextAction", { type: "text", maxlength: "400" })),
            // What the follow-up needs, said on site: hours and parts only.
            field(t("needHours"), input(estimateOf(e), "hours", { type: "text", inputmode: "decimal", maxlength: "6" })),
            rows(t("needParts"), estimateOf(e).parts, function (p) { return [el("div", { class: "grid" }, [field(t("pName"), input(p, "name", { type: "text", maxlength: "160" })), field(t("qty"), input(p, "quantity", { type: "text", inputmode: "decimal", maxlength: "10" })), field(t("ref"), input(p, "reference", { type: "text", maxlength: "80" }))])]; }, function () { return { name: "", quantity: "", reference: "" }; })];
        }, function () { return { label: "", outcome: "unknown", finding: "unknown", measurements: [], nextAction: "" }; }),
        rows(t("parts"), f.parts, function (p) { return [el("div", { class: "grid" }, [field(t("pName"), input(p, "name", { type: "text", maxlength: "160" })), field(t("qty"), input(p, "quantity", { type: "text", inputmode: "decimal", maxlength: "10" })), field(t("ref"), input(p, "reference", { type: "text", maxlength: "80" }))])]; }, function () { return { name: "", quantity: "1", reference: "" }; }),
        rows(t("fluids"), f.fluids, function (x) {
          return [el("div", { class: "grid" }, [field(t("fName"), input(x, "refrigerant", { type: "text", maxlength: "20" })), field(t("op"), select(x, "operation", "op_", ["added", "recovered", "leak_test"])),
            x.operation === "leak_test" ? field(t("leak"), select(x, "leakResult", "l_", ["unknown", "found", "not_found", "repaired"])) : field(t("kg"), input(x, "quantityKg", { type: "text", inputmode: "decimal", maxlength: "10" })),
            field(t("circuit"), input(x, "circuit", { type: "text", maxlength: "80" }))])];
        }, function () { return { refrigerant: "", operation: "added", quantityKg: "", circuit: "", leakResult: "unknown" }; }),
        j.annex ? el("fieldset", { "data-part": "annex" }, [el("legend", { text: t("annex") }), el("p", { class: "mid", text: t("annexNote") })].concat(ANNEX.map(function (k) { return field(t("a_" + k), input(annexOf(f), k, { rows: "3", maxlength: "600" })); }))) : null,
        el("fieldset", {}, [el("legend", { text: t("photos") }),
          el("input", { type: "file", accept: "image/jpeg,image/png", multiple: true, "aria-label": t("photos"), onchange: function (e) {
            var files = [].slice.call(e.target.files || []).slice(0, 6 - photos.length);
            Promise.all(files.map(function (x) { return shrink(x).catch(function () { return null; }); })).then(function (list) { photos = photos.concat(list.filter(Boolean)).slice(0, 6); render(); });
          } }),
          photos.length ? el("div", { class: "thumbs" }, photos.map(function (d, i) { return el("img", { src: d, alt: t("photos") + " " + (i + 1) }); })) : null,
          photos.length ? el("div", { class: "acts" }, [el("button", { type: "button", text: t("remove"), onclick: function () { photos.pop(); render(); } })]) : null]),
        el("fieldset", {}, [el("legend", { text: t("signature") }), field(t("signer"), input(f.signature, "name", { type: "text", maxlength: "120", autocomplete: "off" })), canvas,
          el("div", { class: "acts" }, [el("button", { type: "button", text: t("clear"), onclick: function () { signature = ""; f.signature.signed = false; draft(); render(); } })])]),
        field(t("remarks"), input(f, "remarks", { rows: "3", maxlength: "1000" })),
        state.error ? el("p", { class: "err", role: "alert", text: state.error }) : null,
        warnBox,
        el("p", { class: "mid", text: t("rule") }),
        el("div", { class: "acts" }, [sendBtn])
      ]),
      el("h2", { text: t("plate") }),
      el("form", { novalidate: true, onsubmit: function (e) { submitPlate(e, kind); } }, [
        field(t("plateKind"), kind),
        field(t("platePhoto"), el("input", { type: "file", accept: "image/jpeg,image/png", capture: "environment", onchange: function (e) { var x = (e.target.files || [])[0]; if (x) shrink(x).then(function (d) { plate = d; }, function () { plate = ""; }); } })),
        el("div", { class: "acts" }, [el("button", { type: "submit", text: t("sendPlate") })])
      ])
    ];
  }
  function listView() {
    var data = state.jobs, out = [];
    if (state.ended) out.push(el("p", { class: "note", role: "alert", text: t("ended") }));
    else if (state.noCookie) out.push(el("p", { class: "note", role: "alert", text: t("noCookie") }));
    if (state.flash) out.push(el("p", { class: "note", role: "status", text: state.flash }));
    if (!data) { out.push(el("p", { class: "mid", text: t("loading") })); }
    else {
      who.textContent = [data.provider, data.technician].filter(Boolean).join(" · ") || t("title");
      out.push(el("h1", { text: t("jobs") }));
      if (state.cached && data.jobs.length) out.push(el("p", { class: "mid", text: t("cached") }));
      if (!data.jobs.length) out.push(el("p", { class: "card mid", text: state.cached ? t("cached") : t("noJobs") }));
      data.jobs.forEach(function (j) {
        out.push(el("button", { type: "button", class: "card", onclick: function () { enter(j); } }, [
          el("span", { class: "kind" + (j.type === "corrective" ? " c" : ""), text: t(j.type) + (j.priority && j.type === "corrective" ? " · " + j.priority : "") }),
          el("h3", { text: j.title }),
          el("span", { text: [j.site, j.address].filter(Boolean).join(" · ") }),
          el("span", { class: "mid", text: [j.reference, when(j), j.reportsSent ? counted("sent", j.reportsSent) : ""].filter(Boolean).join(" · ") })
        ]));
      });
    }
    if (state.entries.length) {
      out.push(el("h2", { text: t("entries") }));
      out.push(el("ul", {}, state.entries.slice().reverse().map(function (e) {
        // An entry is named by its work order and the day of the visit, which it keeps as the records write it.
        return el("li", { class: "card" }, [el("strong", { text: String(e.label || "").replace(/\d{4}-\d{2}-\d{2}$/, dayText) }), el("span", { class: e.state === "refused" ? "err" : "mid", text: standing(e) }),
          // Refused because the work order is no longer this technician's: the office is told, and once it is
          // theirs again the same entry goes again, nothing retyped.
          e.state === "refused" && e.reason === "not_assigned" && e.payload ? el("span", { class: "mid", text: t("askOffice") }) : null,
          e.state === "sent" && !canComplete(e) ? null : el("div", { class: "acts" }, [e.state === "waiting" && !state.ended ? el("button", { type: "button", text: t("retry"), onclick: flush }) : null,
            canComplete(e) ? el("button", { type: "button", text: t("completeIt"), onclick: function () { complete(e); } }) : null,
            e.state === "refused" && e.reason === "not_assigned" && e.payload && !state.ended ? el("button", { type: "button", text: t("resend"), onclick: function () { e.state = "waiting"; e.reason = ""; put(e).then(flush); } }) : null,
            e.state === "refused" ? el("button", { type: "button", text: t("discard"), onclick: function () { drop(e.key).then(refresh); } }) : null])]);
      })));
    }
    return out;
  }
  function render() {
    var kids = state.job ? jobView(state.job) : listView();
    root.textContent = "";
    kids.forEach(function (k) { if (k) root.appendChild(k); });
  }

  // The page's worker keeps it on the phone, to open it again with no signal. A first attempt can fail on a weak
  // signal: it is tried again when the signal returns and at each sending pass, until it holds. It holds once a
  // worker is active: registering resolves before the worker has kept the page, and that step can fail too.
  var held = false;
  function holdPage() { if (!held && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then(function (r) { if (r && r.active) held = true; }, function () {}); }
  window.addEventListener("online", function () { bar(); flush(); load(); holdPage(); });
  window.addEventListener("offline", bar);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) flush(); });
  setInterval(function () { flush(); holdPage(); }, 30000);
  holdPage();
  bar(); render(); refresh().then(load).then(flush);
})();
`;

/**
 * Keeps the page itself (shell and script) on the phone so it opens with no signal. It stores no
 * record: the list of work orders and the entries are kept by the page. An ended link empties it.
 */
export const TECHNICIAN_WORKER_JS = String.raw`var SCOPE = self.registration.scope, NAME = "bz-field:3:" + SCOPE;
self.addEventListener("install", function (e) { e.waitUntil(caches.open(NAME).then(function (c) { return c.addAll(["./", "app.js"]); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener("activate", function (e) {
  // What an earlier version of this page kept for this link goes: the shell and the script held here are one version.
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== NAME && k.indexOf("bz-field:") === 0 && k.slice(-SCOPE.length) === SCOPE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  var name = u.pathname.slice(u.pathname.lastIndexOf("/") + 1), key = name === "" ? "./" : name === "app.js" ? "app.js" : null;
  if (!key) return;
  e.respondWith(fetch(e.request).then(function (r) {
    if (r.ok) { var copy = r.clone(); caches.open(NAME).then(function (c) { c.put(key, copy); }); }
    else if (r.status === 404) caches.delete(NAME);
    return r;
  }, function () { return caches.open(NAME).then(function (c) { return c.match(key); }).then(function (r) { return r || Response.error(); }); }));
});
`;
