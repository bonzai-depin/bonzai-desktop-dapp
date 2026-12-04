/**
 * Deterministic reading of the maintenance workbooks a contractor keeps beside its CMMS:
 * the intervention tracking register, the preventive campaign register, the intervention
 * slip and the equipment sheet. No model is involved, so every source row is either mapped,
 * held for the owner with a stated reason, or recognisably blank.
 *
 * A register states what somebody typed, not what was proven. Open requests therefore start
 * as received work orders, completed lines become archive proposals that a person validates,
 * and nothing here asserts execution, acceptance or invoicing.
 */
const key = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const clean = (value) =>
  String(value ?? "")
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const clip = (value, size) =>
  value.length > size ? value.slice(0, size - 1).trimEnd() + "…" : value;

const REGISTER_COLUMNS = {
  client: ["client"],
  reference: ["n oi di", "n oi", "n di", "numero oi", "oi", "di"],
  requestedOn: ["date de la demande", "date demande"],
  eureka: ["n eureka", "eureka"],
  sheet: ["n fiche attachement", "fiche attachement", "n bon", "bon n"],
  visitedOn: ["date", "date intervention", "date d intervention"],
  siteCode: ["site"],
  location: ["site lieu localisation", "lieu localisation", "localisation"],
  equipment: ["appareils", "appareil", "equipement", "equipements"],
  request: ["demande"],
  category: ["statistique"],
  technician: ["technicien", "techniciens", "intervenant"],
  work: ["intervention"],
  state: ["etat", "statut"],
  quote: ["devis n", "n devis"],
  purchaseOrder: ["n bon de commande", "bon de commande"],
  acceptance: ["n sf service fait", "n sf", "service fait"],
  contact: ["contact pour travaux", "contact"],
  todo: ["travaux a faire"],
  invoicedOn: ["date de facturation"],
  invoice: ["n facturation", "n facture"],
  costExcludingTax: ["cout ht"],
  costIncludingTax: ["cout ttc"],
};
const LABELS = {
  location: "Localisation",
  equipment: "Appareil",
  request: "Demande",
  category: "Catégorie",
  requestedOn: "Date de la demande",
  sourceReference: "Référence source",
  eureka: "N° EUREKA",
  state: "État dans le registre",
  technician: "Technicien(s)",
  work: "Intervention consignée",
  sheet: "Fiche d’attachement n°",
  visitedOn: "Date d’intervention",
  units: "Quantité (colonne sans titre)",
  quote: "Devis n°",
  purchaseOrder: "Bon de commande",
  acceptance: "Service fait",
  contact: "Contact pour travaux",
  todo: "Travaux à faire",
  invoicedOn: "Date de facturation",
  invoice: "Facture n°",
  costExcludingTax: "Coût HT",
  costIncludingTax: "Coût TTC",
  tax: "Taxe",
};
const MONEY = ["costExcludingTax", "costIncludingTax", "tax"];

/** Real date cells arrive as ISO text; typed dates in these registers are day-first. */
export function civilDate(value) {
  const text = clean(value);
  let m = text.match(/^(\d{4})-(\d\d)-(\d\d)(?:[ T]\d\d:\d\d(?::\d\d)?)?$/);
  let parts = m ? [m[1], m[2], m[3]] : null;
  if (!parts) {
    m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) parts = [m[3], m[2].padStart(2, "0"), m[1].padStart(2, "0")];
  }
  if (!parts) return null;
  const iso = parts.join("-"),
    time = Date.parse(`${iso}T00:00:00Z`);
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== iso ||
    Number(parts[0]) < 1990 ||
    Number(parts[0]) > 2200
  )
    return null;
  return iso;
}

/** Every day written in a cell: "04/11/2026 --- 12/10/2026", "03-04/11/2026", ISO. */
export function civilDates(value) {
  const text = clean(value),
    found = [];
  for (const m of text.matchAll(/\b(\d{4}-\d\d-\d\d)\b/g)) found.push(civilDate(m[1]));
  for (const m of text.matchAll(/((?:\d{1,2}\s*-\s*)*\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/g))
    for (const d of m[1].split("-")) found.push(civilDate(`${d.trim()}/${m[2]}/${m[3]}`));
  return [...new Set(found.filter(Boolean))].sort();
}

/** Amounts arrive formatted ("1,000.00 €", "1 000,50"). Integer cents, or null when unreadable. */
export function moneyCents(value) {
  let text = clean(value).replace(/[^0-9.,-]/g, "");
  if (!/\d/.test(text)) return null;
  const comma = text.lastIndexOf(","),
    dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0)
    text =
      comma > dot
        ? text.replace(/\./g, "").replace(",", ".")
        : text.replace(/,/g, "");
  else if (comma >= 0)
    text = /,\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replace(/,/g, "");
  const amount = Number(text);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}

/** "A - B / C" names a crew. Kept as written, split only on separators. */
export function crew(value) {
  const names = clean(value)
    .split(/\s*(?:\/+|,|\+|\s-\s|-(?=[A-ZÀ-Ý]{2}))\s*/)
    .map((n) => n.trim())
    .filter((n) => n.length > 1);
  return [...new Map(names.map((n) => [key(n), n])).values()].slice(0, 12);
}

/** "FMD-BAT 0200 - …", "LAC-0012 - …" and "FMD 0001 …" all start with the site code. */
export function locationCode(value) {
  const m = clean(value).match(
    /^([A-Z]{2,6})\s*[- ]\s*(?:(?:BAT|LOG)\s*[- ]?\s*)?([0-9X]{3,4})?(?![0-9A-Za-z])/,
  );
  return m ? { site: m[1], building: m[2] || "" } : null;
}

/**
 * What a register state allows us to conclude. An unknown wording is never guessed: these
 * columns are routinely overwritten with part sizes, names or quote numbers.
 */
export function registerState(value) {
  const state = key(value);
  if (!state) return "blank";
  if (/^annul/.test(state)) return "cancelled";
  if (/^(en )?factur/.test(state)) return "to_invoice";
  if (/^(termin|termn|fini|clotur)/.test(state)) return "done";
  if (
    /^(devis|en cours|en travaux|en attente|attente|a planifier|a programmer|envoyer|transmis)/.test(
      state,
    )
  )
    return "open";
  return "unknown";
}

/**
 * Where an open dossier stands, from the state and the numbers typed beside it. A stage is
 * what the register declares; the team still has to obtain the evidence for each step.
 */
export function registerStage(state, { quoteNumber, purchaseOrder, orderNote, recorded } = {}) {
  const kind = registerState(state),
    text = key(state);
  if (kind === "cancelled") return "cancelled";
  if (kind === "to_invoice") return "to_invoice";
  if (kind === "done") return /^clotur/.test(text) ? "closed" : "done";
  if (kind === "unknown") return "unknown";
  if (kind === "blank") return recorded ? "unclear" : "to_schedule";
  if (/^(en cours|en travaux)/.test(text)) return "in_progress";
  if (/^(a planifier|a programmer)/.test(text)) return "works_to_schedule";
  if (/^(en attente|attente)/.test(text))
    return /bdec|commande/.test(text) ? "awaiting_order" : "waiting";
  if (purchaseOrder) return "works_to_schedule";
  if (/^(devis envoye|transmis)/.test(text) || (quoteNumber && /transmis/.test(key(orderNote))))
    return "awaiting_order";
  return "quote_to_do";
}
export const REGISTER_STAGES = Object.freeze({
  to_schedule: ["To schedule", "À planifier"],
  quote_to_do: ["Quote to prepare", "Devis à établir"],
  awaiting_order: ["Awaiting purchase order", "Attente du bon de commande"],
  works_to_schedule: ["Works to schedule", "Travaux à programmer"],
  in_progress: ["In progress", "En cours"],
  waiting: ["Waiting", "En attente"],
  unclear: ["State to confirm", "État à préciser"],
  to_invoice: ["To invoice", "À facturer"],
  done: ["Completed", "Terminé"],
  closed: ["Closed", "Clôturé"],
  cancelled: ["Cancelled", "Annulé"],
  unknown: ["Unknown state", "État inconnu"],
});

function columns(headers) {
  const found = {},
    extras = [];
  headers.forEach((header, index) => {
    const name = key(header);
    if (!name) return;
    const field = /^taxe\b/.test(name)
      ? "tax"
      : Object.keys(REGISTER_COLUMNS).find((k) =>
          REGISTER_COLUMNS[k].includes(name),
        );
    if (field && found[field] == null) found[field] = index;
    else extras.push({ index, label: clean(header) });
  });
  return { found, extras };
}
const has = (found, ...fields) => fields.every((f) => found[f] != null);

/** Layouts this module owns. Anything else keeps the existing model-assisted reading. */
/** What a tab is, as its owner may state it. `auto` lets the reader recognise it; `ignore` reads nothing. */
export const SHEET_ROLES = Object.freeze({
  auto: null,
  corrective: "tracking_register",
  preventive: "campaign_register",
  slip: "intervention_slip",
  equipment: "equipment_sheet",
  inventory: "inventory",
  checklist: "checklist",
  ignore: null,
});
const ROLE_OF_LAYOUT = Object.fromEntries(Object.entries(SHEET_ROLES).filter(([, layout]) => layout).map(([role, layout]) => [layout, role]));
export const roleOfLayout = (layout) => ROLE_OF_LAYOUT[layout] || null;
/** The facts a register column can carry, for a layout the owner maps by hand. */
export const REGISTER_FIELDS = Object.freeze(Object.keys(REGISTER_COLUMNS));
/** Identifies a sheet layout by its headers, whatever their case, accents, spacing or order of rows. */
export const headerSignature = (headers = []) => headers.map(key).filter(Boolean).join("|");
/**
 * A layout the owner mapped once is applied to every later sheet with the same headers: each mapped
 * column takes the name the reader knows, and the tab takes its stated meaning. Unmapped columns and
 * the cells themselves are untouched, so the evidence still quotes the file as written.
 */
export function applyLearnedLayout(table, layouts = []) {
  if (!table || table.layout || !Array.isArray(table.headers) || table.role) return table;
  const layout = layouts.find((l) => l.signature === headerSignature(table.headers));
  if (!layout) return table;
  const names = Object.fromEntries(Object.entries(layout.columns || {}).filter(([field]) => REGISTER_COLUMNS[field]).map(([field, header]) => [key(header), REGISTER_COLUMNS[field][0]]));
  return { ...table, headers: table.headers.map((h) => names[key(h)] || h), role: layout.role, learned: layout.id };
}
export function workbookLayout(table) {
  if (table?.layout === "form") {
    const labels = (table.rows || []).flatMap((r) => (r.cells || []).map(key));
    if (labels.includes("bon n") && labels.includes("interventions"))
      return "intervention_slip";
    if (
      labels.includes("reference") &&
      labels.some((l) => /^observation s avant prise en charge/.test(l))
    )
      return "equipment_sheet";
    if (frequencyRow(table.rows || [])) return "checklist";
    return null;
  }
  if (!Array.isArray(table?.headers)) return null;
  const { found } = columns(table.headers);
  if (has(found, "location", "request") && (has(found, "state") || has(found, "work")))
    return "tracking_register";
  if (has(found, "location", "technician", "state") && !has(found, "request"))
    return "campaign_register";
  const names = table.headers.map(key);
  if (
    names.includes("identification batiment") &&
    names.some((n) => /^(appareil|numero de l equipement)/.test(n))
  )
    return "inventory";
  return null;
}
const FREQUENCIES = ["hebd", "mens", "trim", "sem", "ann"];
const frequencyRow = (rows) =>
  rows.some(
    (r) => (r.cells || []).filter((c) => FREQUENCIES.includes(key(c))).length >= 3,
  );

function facts(row, found, extras, state) {
  const cell = (field) =>
    found[field] == null ? "" : clean(row.cells?.[found[field]]);
  const zero = (value) => /^[-\s0.,€]*$/.test(value);
  const values = Object.fromEntries(
    Object.keys(LABELS).map((field) => [field, cell(field)]),
  );
  for (const field of MONEY) if (zero(values[field])) values[field] = "";
  const other = extras
    .map((e) => ({ label: e.label, value: clean(row.cells?.[e.index]) }))
    .filter((e) => e.value);
  // A count typed in an untitled column is still a fact of the row.
  const untitled = (row.cells || [])
    .map((value, index) => ({ value: clean(value), index }))
    .filter(
      ({ value, index }) =>
        value &&
        !Object.values(found).includes(index) &&
        !extras.some((e) => e.index === index),
    );
  return {
    cell,
    values,
    other,
    untitled,
    empty:
      !other.length &&
      !untitled.length &&
      Object.entries(values).every(([field, v]) => !v || MONEY.includes(field)) &&
      // A client name copied down an otherwise empty line, or a column total, is not a record.
      !cell("reference") &&
      !cell("siteCode"),
    onlyAmounts: MONEY.some((field) => values[field]),
    state,
  };
}

const numbered = (value, pattern) => (pattern.test(clean(value)) ? clean(value) : "");
/** The typed facts of one register line. Malformed cells stay in the description only. */
function registerLine(table, row, f, where, campaign) {
  const quoteNumber = numbered(f.cell("quote"), /^D[-*]?\d[\w*-]*$/i),
    purchaseOrder = numbered(f.cell("purchaseOrder"), /^EJ[\s_-]?\d{6,}$/i),
    recorded = !!(f.cell("work") || f.cell("sheet") || f.cell("visitedOn")),
    line = {
      sheet: table.table,
      row: row.row,
      // A campaign line is a preventive passage; a tracking line answers a request.
      kind: campaign ? "preventive" : "corrective",
      state: f.values.state,
      stage: registerStage(f.values.state, {
        quoteNumber,
        purchaseOrder,
        orderNote: f.cell("purchaseOrder"),
        recorded,
      }),
      client: f.cell("client"),
      building: where?.building || "",
      location: f.cell("location"),
      equipment: f.cell("equipment"),
      category: f.cell("category"),
      requestedOn: civilDate(f.cell("requestedOn")),
      eureka: numbered(f.cell("eureka"), /^20\d\d[A-Z]{2,5}\d{6,}$/),
      sheetNumbers: [...f.cell("sheet").matchAll(/\b\d{3,6}\b/g)].map((m) => m[0]),
      visitedOn: civilDates(f.cell("visitedOn")),
      technicians: crew(f.cell("technician")),
      work: clip(f.cell("work"), 3500),
      quoteNumber,
      purchaseOrder,
      serviceAcceptance: numbered(f.cell("acceptance"), /^SF[\s_-]?\d{6,}$/i),
      contact: /\d{2}[ .]?\d{2}|^[A-ZÀ-Ý][\wÀ-ÿ.-]+ [A-ZÀ-Ý]/.test(f.cell("contact")) &&
        !/BTU|MIDEA|:/i.test(f.cell("contact").replace(/: ?0\d.*/, ""))
        ? clip(f.cell("contact"), 200)
        : "",
      invoiceNumber: numbered(f.cell("invoice"), /^FA\s?\d{3,}$/i),
      invoicedOn: civilDate(f.cell("invoicedOn")),
      amountExclTaxCents: moneyCents(f.values.costExcludingTax),
      amountInclTaxCents: moneyCents(f.values.costIncludingTax),
      taxCents: moneyCents(f.values.tax),
      units: campaign
        ? Number(f.untitled.map((u) => u.value).find((v) => /^\d{1,4}$/.test(v))) || null
        : null,
    };
  return Object.fromEntries(
    Object.entries(line).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)),
  );
}

function describe(table, row, f, overrides = {}) {
  const values = { ...f.values, ...overrides };
  const lines = Object.entries(LABELS)
    .filter(([field]) => values[field])
    .map(([field, label]) => `${label} : ${clip(values[field], 3000)}`);
  for (const e of f.other) lines.push(`${e.label} : ${clip(e.value, 1000)}`);
  lines.push(`Source : feuille « ${table.table} », ligne ${row.row}.`);
  return lines.join("\n");
}
const held = (type, data, row, reason, confidence = 0.5) => ({
  type,
  data,
  confidence,
  evidence: JSON.stringify(row),
  reason,
});
const sure = (type, data, row) => ({
  type,
  data,
  confidence: 1,
  evidence: JSON.stringify(row),
});

function reference(f) {
  const source = f.cell("reference"),
    numbers = [...source.matchAll(/\b(OI|DI)[\s_-]*(\d{5,})\b/gi)].map(
      (m) => `${m[1].toUpperCase()}_${m[2]}`,
    ),
    client = f.cell("client"),
    year =
      Number((civilDate(f.cell("requestedOn")) || "").slice(0, 4)) ||
      Number((f.cell("eureka").match(/^(20\d\d)[A-Z]{2,}/) || [])[1]) ||
      null;
  return {
    value: numbers[0] || "",
    // Several numbers, or a name typed in the number column, stay visible to the reader.
    source: numbers.length === 1 && key(source) === key(numbers[0]) ? "" : source,
    typed:
      numbers[0] && client && year
        ? {
            referenceType: numbers[0].slice(0, 2),
            referenceIssuer: client,
            referenceYear: year,
          }
        : null,
  };
}

function trackingRow(table, row, found, extras, campaign, due) {
  const state = registerState(found.state == null ? "" : row.cells?.[found.state]);
  const f = facts(row, found, extras, state);
  if (f.empty) return [];
  // Some lines prefix the site code with the client's: "DID-FMD-BAT 0745".
  const where =
      locationCode(f.cell("location")) ||
      locationCode(f.cell("location").replace(/^[A-Z]{2,6}\s*-\s*/, "")),
    site = where?.site || (campaign ? "" : f.cell("siteCode")),
    ref = campaign ? { value: "", source: "", typed: null } : reference(f),
    untitled = f.untitled.map((u) => u.value).join(" · "),
    subject = campaign
      ? f.cell("location")
        ? `Maintenance préventive — ${f.cell("location")}`
        : ""
      : [f.cell("equipment"), f.cell("request") || f.cell("work")]
          .filter(Boolean)
          .join(" : ") ||
        (f.cell("location") ? `Intervention — ${f.cell("location")}` : ""),
    title = clip(clean(subject), 140),
    description = describe(table, row, f, {
      sourceReference: ref.source,
      units: campaign ? untitled : "",
    }),
    line = registerLine(table, row, f, where, campaign),
    client = f.cell("client"),
    // Numbers that let a later slip, quote or invoice find this dossier again.
    links = [
      line.eureka && client
        ? { type: "EUREKA", value: line.eureka, issuer: client, year: Number(line.eureka.slice(0, 4)) }
        : null,
    ].filter(Boolean);
  // A contract invoice typed in the campaign sheet belongs to billing, not to a building.
  if (!site && !f.cell("location") && line.invoiceNumber && line.amountExclTaxCents)
    return [
      sure(
        "task",
        {
          title: clip(`Rapprocher la facture ${line.invoiceNumber}${client ? ` — ${client}` : ""}`, 140),
          description: `Facture consignée dans le registre sans intervention associée (facturation contractuelle). Rapprochez-la de la facturation de l’équipe avant toute relance ; ne la réémettez pas.\n${description}`,
          role: "BillingController",
          register: line,
          // The invoice is the subject: a later import of the register finds this task again.
          about: { kind: "invoice", invoice: line.invoiceNumber, client },
        },
        row,
      ),
    ];
  if (!site || !f.cell("location"))
    return [
      held(
        "work_order",
        {
          title: clip(
            [f.cell("client"), title].filter(Boolean).join(" — ") || "Ligne du registre",
            140,
          ),
          description,
        },
        row,
        "Ligne sans site ni localisation (total, facturation contractuelle ou saisie incomplète) : aucune intervention créée.",
        0,
      ),
    ];
  const visitedOn = line.visitedOn?.at(-1) || null,
    recorded = !!(f.cell("work") || f.cell("sheet") || f.cell("visitedOn")),
    invoiced = /\bFA\s*\d{3,}/i.test(f.cell("invoice")),
    finished = state === "done" || state === "to_invoice" || (state === "blank" && invoiced),
    // Work said to be done but not invoiced is finished on site and still owed to billing.
    registerStatus =
      state === "cancelled"
        ? "cancelled"
        : finished
          ? state === "to_invoice" && !invoiced
            ? "restored"
            : "completed"
          : undefined,
    doubt =
      state === "unknown"
        ? `État non reconnu dans le registre : « ${clip(f.values.state, 80)} ». À préciser.`
        : state === "blank" && recorded
          ? "Passage consigné sans état dans le registre : précisez si le dossier est clos."
          : "";
  // Every line of the register is a dossier of the team: open, finished or cancelled.
  const order = {
    reference: ref.value || undefined,
    ...ref.typed,
    title,
    site,
    description: doubt ? `${doubt}\n${description}` : description,
    kind: campaign ? "preventive" : "corrective",
    // Anything past reception was already examined by the contractor: it enters as triaged.
    status: !recorded && (line.stage === "to_schedule" || line.stage === "unclear") ? "reported" : "triaged",
    registerStatus,
    stage: line.stage,
    requestedOn: line.requestedOn,
    timezone: table.timezone || undefined,
    closedOn: registerStatus ? visitedOn || line.invoicedOn || line.requestedOn || undefined : undefined,
    // A preventive passage always has a day: the visit, or the end of its campaign.
    dueOn: campaign ? visitedOn || due : undefined,
    locationDetail: clip(f.cell("location"), 400) || undefined,
    equipmentLabel: clip(f.cell("equipment"), 200) || undefined,
    category: line.category,
    contact: line.contact,
    references: links,
    register: line,
  };
  return state === "to_invoice" && !invoiced
    ? [
        sure("work_order", order, row),
        // Invoicing is still owed: a real, reviewable piece of work for the team.
        sure(
          "task",
          {
            title: clip(`Préparer la facturation — ${ref.value || title}`, 140),
            description: `Le registre indique « ${f.values.state} » sans numéro de facture. Vérifiez le devis, le bon de commande et le service fait avant toute émission. Si la facturation est tenue par une autre équipe, transmettez-lui le dossier (team.requestInvoice).\n${description}`,
            role: "BillingController",
            register: line,
            about: { kind: "billing", reference: ref.value || title, client: f.cell("client") },
          },
          row,
        ),
      ]
    : [sure("work_order", order, row)];
}

/** The day a campaign's remaining passages are due: the end of its half-year. */
function campaignDue(table, found) {
  const days = table.rows
    .flatMap((row) => (found.visitedOn == null ? [] : civilDates(row.cells?.[found.visitedOn])))
    .sort();
  const last = days.at(-1) || new Date().toISOString().slice(0, 10);
  return Number(last.slice(5, 7)) <= 6 ? `${last.slice(0, 4)}-06-30` : `${last.slice(0, 4)}-12-31`;
}

function formReader(rows) {
  const lines = rows.map((r) => ({
    row: r,
    cells: (r.cells || []).map(clean),
  }));
  const find = (test) => {
    for (const line of lines)
      for (let i = 0; i < line.cells.length; i++)
        if (line.cells[i] && test(key(line.cells[i])))
          return {
            row: line.row,
            line,
            index: i,
            value: line.cells.slice(i + 1).find(Boolean) || "",
          };
    return null;
  };
  const below = (hit, stop) => {
    const start = lines.indexOf(hit.line),
      out = [];
    for (let i = start + 1; i < lines.length; i++) {
      const filled = lines[i].cells.filter(Boolean);
      if (filled.some((c) => stop(key(c)))) break;
      out.push(...filled);
    }
    return out;
  };
  return { lines, find, below, value: (test) => find(test)?.value || "" };
}

function interventionSlip(table) {
  const form = formReader(table.rows),
    number = form.find((l) => l === "bon n"),
    heading = form.find((l) => l === "interventions"),
    technician = form.find((l) => l === "tech");
  if (!number || !heading) return null;
  const names = technician
    ? [
        technician.value,
        ...form.below(technician, (l) => l === "client" || /^nom ou raison/.test(l)),
      ].filter((n) => n && !/:$/.test(n) && !civilDate(n) && !/^\d+$/.test(n))
    : [];
  const client = form.value((l) => l === "client"),
    date = civilDate(form.value((l) => l === "date")),
    arrival = civilDate(form.value((l) => l === "date arrivee")),
    departure = civilDate(form.value((l) => l === "date depart")),
    tasks = form.below(heading, (l) => l === "fournitures"),
    issuer = clean((form.lines[0]?.cells.find(Boolean) || "").split(/\bT[ÉE]L\b/i)[0]),
    occurredOn = date || departure || arrival,
    where = locationCode(client),
    supplies = form.find((l) => l === "fournitures"),
    parts = supplies
      ? form
          .below(supplies, (l) => /^toutes nos interventions|^accord client/.test(l))
          .filter((c) => !["reference", "quantite"].includes(key(c)))
      : [];
  const description = [
    client && `Client / bâtiment : ${client}`,
    names.length && `Technicien(s) : ${[...new Set(names)].join(", ")}`,
    tasks.length && `Opérations : ${tasks.join(" ; ")}`,
    parts.length && `Fournitures : ${parts.join(" ; ")}`,
    arrival &&
      `Arrivée : ${arrival} ${form.value((l) => l === "heure arrivee")}`.trim(),
    departure &&
      `Départ : ${departure} ${form.value((l) => l === "heure depart")}`.trim(),
    issuer && `Émetteur du bon : ${issuer}`,
    `Source : feuille « ${table.table} ».`,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    sure(
      "maintenance_document",
      {
        title: clip(`${heading.value || "Intervention"} — bon n° ${number.value}`, 140),
        site: where?.site || client,
        occurredOn,
        description,
        register: {
          sheet: table.table,
          stage: "done",
          kind: /pr[ée]venti|entretien/i.test(`${heading.value} ${tasks.join(" ")}`) ? "preventive" : "corrective",
          building: where?.building || "",
          location: client,
          sheetNumbers: /^\d{3,6}$/.test(number.value) ? [number.value] : [],
          visitedOn: [...new Set([arrival, departure, date].filter(Boolean))].sort(),
          technicians: [...new Set(names)].slice(0, 12),
        },
        references:
          /\d/.test(number.value) && issuer && occurredOn
            ? [
                {
                  type: "BON",
                  value: number.value,
                  issuer,
                  year: Number(occurredOn.slice(0, 4)),
                },
              ]
            : [],
        equipment: tasks.length
          ? [
              {
                label: clip(tasks[0], 200),
                building: client,
                task: clip(tasks.slice(1).join(" ; "), 3500),
                outcome: "unknown",
              },
            ]
          : [],
      },
      number.row,
    ),
  ];
}

function equipmentSheet(table) {
  const form = formReader(table.rows),
    code = form.find((l) => l === "reference"),
    observation = form.find((l) => /^observation s avant prise en charge/.test(l)),
    action = form.find((l) => /^action s a mener/.test(l));
  if (!code || !observation) return null;
  const site = form.value((l) => l === "nom du site"),
    brand = form.value((l) => l === "marque"),
    model = form.value((l) => l === "modele"),
    serial = form.value((l) => l === "n serie"),
    observed = form
      .below(observation, (l) => /^action s a mener/.test(l))
      .join(" "),
    todo = action ? form.below(action, () => false).join(" ") : "",
    label = [brand, model].filter(Boolean).join(" ") || table.table,
    context = [
      `Équipement : ${label} (${code.value})`,
      form.value((l) => l === "nom du batiment") &&
        `Bâtiment : ${form.value((l) => l === "nom du batiment")} ${form.value((l) => l === "reference g2d")}`.trim(),
      form.value((l) => l === "denomination") &&
        `Local : ${form.value((l) => l === "denomination")}`,
      serial && `N° de série : ${serial}`,
      form.value((l) => l === "fluide frigorifique") &&
        `Fluide : ${form.value((l) => l === "fluide frigorifique")}`,
      form.value((l) => l === "date de prise en charge") &&
        `Prise en charge : ${form.value((l) => l === "date de prise en charge")}`,
      observed && `Constat : ${observed}`,
      `Source : feuille « ${table.table} ».`,
    ]
      .filter(Boolean)
      .join("\n");
  const actions = [
    held(
      "equipment",
      {
        site,
        equipmentType: table.table,
        brand: brand || undefined,
        modelReference: model || undefined,
        serialNumber: serial || undefined,
        assetCode: code.value,
      },
      code.row,
      "Fiche équipement : rapprochez-la de l’inventaire avant de créer un nouvel équipement.",
      0.8,
    ),
  ];
  if (todo)
    actions.push(
      // An action noted in the field is a repair to plan: it opens a corrective dossier.
      sure(
        "work_order",
        {
          title: clip(`${todo} — ${label}`, 140),
          site,
          description: context,
          status: "reported",
          kind: "corrective",
          stage: "to_schedule",
          equipmentLabel: clip(label, 200) || undefined,
          register: {
            sheet: table.table,
            row: action.row.row,
            kind: "corrective",
            stage: "to_schedule",
            state: "ACTION A MENER",
            equipment: clip(label, 200),
          },
        },
        action.row,
      ),
    );
  return actions;
}

/** A reference sheet is one proposal: the owner confirms it and the dedicated importer runs. */
const wholeSheet = (table, type, title, description) =>
  table.part
    ? []
    : [sure(type, { title, sheet: table.table, description }, table.rows[0])];

/** Returns actions for a recognised chunk, or null so that other readers may try. */
export function maintenanceWorkbookActions(table) {
  if (!Array.isArray(table?.rows) || !table.rows.length || table.rows.length > 80)
    return null;
  // The owner's word on a tab wins over recognition, as long as the tab has that shape.
  const stated = SHEET_ROLES[table.role],
    form = table.layout === "form";
  const layout = stated && form === ["intervention_slip", "equipment_sheet", "checklist"].includes(stated) ? stated : workbookLayout(table);
  if (!layout) return null;
  if (layout === "intervention_slip") return interventionSlip(table);
  if (layout === "equipment_sheet") return equipmentSheet(table);
  if (layout === "checklist")
    return wholeSheet(
      table,
      "plan_import",
      `Gamme de maintenance — feuille « ${table.table} »`,
      "Gamme de maintenance (opérations par fréquence). À la validation, elle est affectée aux équipements du bâtiment du bon d’intervention du même classeur ; la première échéance part de la date de ce passage. Validez d’abord le registre d’équipements.",
    );
  if (layout === "inventory")
    return wholeSheet(
      table,
      "inventory_import",
      `Registre d’équipements — feuille « ${table.table} »`,
      "Registre d’équipements du client. À la validation, chaque machine est créée ou mise à jour par son code ; les lignes de comptage ne créent pas d’équipement et un code répété reste distinct.",
    );
  const { found, extras } = columns(table.headers);
  const campaign = layout === "campaign_register",
    due = campaign ? campaignDue(table, found) : undefined;
  return table.rows.flatMap((row) => trackingRow(table, row, found, extras, campaign, due));
}
