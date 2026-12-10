/**
 * The amount each money-moving executor sends (review 28), read from the very fields its request carries by a reader
 * the executor builds its request with. The approval card and main's approval check headline only that figure, in the
 * currency the reader read with it (review 30); any other amount the action carries, anywhere in it, that says
 * something else keeps it from being allowed.
 *
 * The dispatcher gives an executor the action itself as its arguments ({ ...action }): a reader reads the action's top
 * level and the payload its executor passes through, never what is nested under `params` or `input`, which no
 * executor sends.
 *
 * A reader returns one of:
 * - { minor, decimals, currency, read }: the figure in the currency's minor units as a string of digits (exact however
 *   large: a token balance counts 18 decimals), the decimals the currency counts in (null when they cannot be known),
 *   the currency it is sent in (an ISO code in capitals, or a token's symbol), and the paths it read. The executor
 *   sends that currency in its body, and the card formats the figure in it, nothing else;
 * - { noCurrency: true, value, read }: a figure, and no currency where the executor reads one: its decimals, and what
 *   it is worth, cannot be known;
 * - { currencies: [a, b], value, read }: two currencies written where the executor reads one, that disagree (the
 *   action's and its payload's, or a line's and its invoice's);
 * - { unreadable: true, value, read }: a figure the executor cannot send as written ("1e3", "-5", "12,50", 10.505 €),
 *   or lines it cannot total the way the provider totals them; with `zero: true`, a payment, charge or refund of 0;
 * - { none: true, read }: no figure written where the executor reads it;
 * - { held: "priceId", value, read }: the provider bills an amount it holds itself (a subscription's price).
 */

const isObject = (value) => value != null && typeof value === "object" && !Array.isArray(value);
const at = (root, path) => path.split(".").reduce((value, key) => (isObject(value) || (Array.isArray(value) && /^\d+$/.test(key)) ? value[key] : undefined), root);
const written = (value) => value != null && !(typeof value === "string" && !value.trim());
const PLAIN = /^\d+(?:\.\d+)?$/;
// A figure as text: a number as JavaScript writes it ("1e+21" stays unreadable), a string trimmed.
const textOf = (value) => (typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : typeof value === "string" ? value.trim() : "");

// The decimals a currency counts in (ISO 4217). Stripe counts ISK and UGX in hundredths without a fraction, and its
// integration refuses three- and four-decimal currencies.
const ZERO = new Set(["bif", "clp", "djf", "gnf", "isk", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
const THREE = new Set(["bhd", "iqd", "jod", "kwd", "lyd", "omr", "tnd"]);
const FOUR = new Set(["clf", "uyw"]);
export const currencyDecimals = (currency) => {
  const code = String(currency || "").toLowerCase();
  return ZERO.has(code) ? 0 : THREE.has(code) ? 3 : FOUR.has(code) ? 4 : 2;
};
const STRIPE_WHOLE = new Set(["isk", "ugx"]);
const stripeDecimals = (currency) => {
  const code = String(currency || "").toLowerCase();
  if (THREE.has(code) || FOUR.has(code)) return null;
  return STRIPE_WHOLE.has(code) ? 2 : currencyDecimals(code);
};
// The currencies this runtime knows; a code outside them names no currency a provider takes.
const KNOWN = new Set(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : []);
const ISO = /^[A-Z]{3}$/;

/** A plain decimal as a whole number of 10^-decimals, as text; null when it is not plain or holds more decimals. */
export function scaled(text, decimals) {
  if (!PLAIN.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) return null;
  return (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.slice(0, decimals).padEnd(decimals, "0") || "0")).toString();
}

/** A plain decimal as an exact fraction n / 10^scale, or null when it is not plain digits. */
function fraction(text) {
  if (!PLAIN.test(text)) return null;
  const [whole, part = ""] = text.split(".");
  return { n: BigInt(whole + part), scale: part.length };
}
// A fraction n / 10^scale in minor units of `decimals`, rounded half up.
function roundHalfUp(n, scale, decimals) {
  if (scale <= decimals) return n * 10n ** BigInt(decimals - scale);
  const unit = 10n ** BigInt(scale - decimals), whole = n / unit;
  return (n % unit) * 2n >= unit ? whole + 1n : whole;
}

/** Quantity times unit price, exactly, rounded half up to the currency's decimals, as text; null when unreadable. */
function product(quantity, price, decimals) {
  const q = fraction(textOf(quantity)), p = fraction(textOf(price));
  if (!q || !p) return null;
  return roundHalfUp(q.n * p.n, q.scale + p.scale, decimals).toString();
}

/** The figure a reader found, in units as text ("90.00"), or the minor units as written when the decimals are unknown. */
export function unitsText(sent) {
  if (!sent || sent.minor == null) return null;
  if (sent.decimals == null || sent.decimals === 0) return sent.minor;
  const padded = sent.minor.padStart(sent.decimals + 1, "0");
  return `${padded.slice(0, -sent.decimals)}.${padded.slice(-sent.decimals)}`;
}

const codeOf = (value) => String(value).trim().toUpperCase();

/**
 * The currency a figure is sent in, read at every path where its executor reads one: { code, decimals } when they
 * name one the provider takes, else the reader's answer (no currency, two that disagree, or one that is no currency).
 */
function currencyAt(action, paths, value, read, { stripe = false } = {}) {
  const codes = [...new Set(paths.map((path) => at(action, path)).filter((v) => written(v) && typeof v !== "object").map(codeOf))];
  if (codes.length > 1) return { stop: { currencies: codes, value, read } };
  if (!codes.length) return { stop: { noCurrency: true, value, read } };
  const code = codes[0];
  const decimals = !ISO.test(code) || (KNOWN.size && !KNOWN.has(code)) ? null : stripe ? stripeDecimals(code) : currencyDecimals(code);
  return decimals == null ? { stop: { unreadable: true, value, read } } : { code, decimals };
}

/**
 * A figure written in units (10.5 is ten euros fifty) at one path, in the currency read at `currencyPaths`. `pays`: a
 * payment, charge or refund, which is never of 0.
 */
function units(action, path, currencyPaths, { stripe = false, pays = false } = {}) {
  const value = at(action, path), read = [path];
  if (!written(value)) return { none: true, read };
  if (!PLAIN.test(textOf(value))) return { unreadable: true, value, read };
  const currency = currencyAt(action, currencyPaths, value, read, { stripe });
  if (currency.stop) return currency.stop;
  const minor = scaled(textOf(value), currency.decimals);
  if (minor == null || (stripe && STRIPE_WHOLE.has(currency.code.toLowerCase()) && !minor.endsWith("00"))) return { unreadable: true, value, read };
  if (pays && /^0+$/.test(minor)) return { unreadable: true, zero: true, value, read };
  return { minor, decimals: currency.decimals, currency: currency.code, read };
}

/**
 * A document's lines, totalled the way its provider totals them: `figure(line, decimals)` gives a line's minor units,
 * null when the line cannot be read or totalled; or `document(list, decimals)` totals the whole list at once (a
 * discount on the lines above it, a tax on the document). `lineCurrency` reads a line's own currency, which must be
 * its document's. A total of 0 or less is no document the reader can send.
 */
function lines(action, path, currencyPaths, figure, { lineCurrency = null, document = null } = {}) {
  const list = at(action, path), read = [path];
  if (!Array.isArray(list) || !list.length) return { none: true, read };
  const currency = currencyAt(action, currencyPaths, list, read);
  if (currency.stop) return currency.stop;
  if (lineCurrency) {
    const others = [...new Set(list.map((line) => (isObject(line) ? lineCurrency(line) : null)).filter((v) => written(v) && typeof v !== "object").map(codeOf))]
      .filter((code) => code !== currency.code);
    if (others.length) return { currencies: [currency.code, ...others], value: list, read };
  }
  let total = 0n;
  if (document) {
    const minor = list.every(isObject) ? document(list, currency.decimals) : null;
    if (minor == null) return { unreadable: true, value: list, read };
    total = BigInt(minor);
  } else for (const line of list) {
    const minor = isObject(line) ? figure(line, currency.decimals) : null;
    if (minor == null) return { unreadable: true, value: list, read };
    total += BigInt(minor);
  }
  if (total <= 0n) return { unreadable: true, value: list, read };
  return { minor: total.toString(), decimals: currency.decimals, currency: currency.code, read };
}

/**
 * A line of an invoice the QuickBooks executor builds from the action: its amount, or its quantity times its unit
 * price, in minor units of the invoice's currency. The executor builds each Line's Amount with this very function and
 * these decimals (connectorExecutors.quickBooksInvoice). A line whose amount says another figure than its quantity
 * times its unit price cannot be read: QuickBooks would keep one of them.
 */
export function quickBooksLine(line, decimals) {
  const price = line.unitPrice, amount = line.amount;
  const priced = written(price) ? product(line.quantity ?? 1, price, decimals) : null;
  if (!written(amount)) return priced;
  const minor = scaled(textOf(amount), decimals);
  if (minor == null || (written(price) && priced !== minor)) return null;
  return minor;
}

// An exact figure in minor units, or null when the text is not plain or holds more decimals than the currency counts.
const minorOf = (value, decimals) => (written(value) ? scaled(textOf(value), decimals) : null);
// Whether `minor` is `n / 10^scale` rounded either way to the currency's decimals: a percentage's amount as written.
function roundsTo(minor, n, scale, decimals) {
  if (scale <= decimals) return BigInt(minor) === n * 10n ** BigInt(decimals - scale);
  const unit = 10n ** BigInt(scale - decimals), low = n / unit;
  return BigInt(minor) === low || (n % unit !== 0n && BigInt(minor) === low + 1n);
}

/**
 * A QuickBooks document's own lines, totalled as QuickBooks totals TotalAmt (Intuit's Invoice reference, minorversion
 * 75): a sale adds its Amount, a group the sales it bundles, a discount subtracts its Amount (written positive; one
 * given as a percentage must say the same amount of the sales above it), a subtotal or a description counts nothing,
 * and the tax the document states (TxnTaxDetail.TotalTax) is added. A line kind this reader does not know, or a sale
 * QuickBooks would tax on its own (a tax code, and no tax stated), is a total it cannot know: unreadable.
 */
function quickBooksDocument(tax) {
  return (list, decimals) => {
    let sales = 0n, discounts = 0n, taxed = false;
    const sale = (line) => {
      const minor = minorOf(line.Amount, decimals);
      if (minor == null) return null;
      const code = line.SalesItemLineDetail?.TaxCodeRef?.value;
      if (written(code) && String(code).toUpperCase() !== "NON") taxed = true;
      return BigInt(minor);
    };
    for (const line of list) {
      switch (line.DetailType) {
        case "SalesItemLineDetail": {
          const minor = sale(line);
          if (minor == null) return null;
          sales += minor;
          break;
        }
        case "GroupLineDetail": {
          const parts = line.GroupLineDetail?.Line;
          if (!Array.isArray(parts) || !parts.length || !parts.every((part) => isObject(part) && part.DetailType === "SalesItemLineDetail")) return null;
          for (const part of parts) {
            const minor = sale(part);
            if (minor == null) return null;
            sales += minor;
          }
          break;
        }
        case "DiscountLineDetail": {
          const minor = minorOf(line.Amount, decimals), detail = line.DiscountLineDetail || {};
          if (minor == null) return null;
          if (detail.PercentBased === true) {
            const percent = fraction(textOf(detail.DiscountPercent));
            if (!percent || !roundsTo(minor, sales * percent.n, decimals + percent.scale + 2, decimals)) return null;
          }
          discounts += BigInt(minor);
          break;
        }
        case "SubTotalLineDetail":
        case "DescriptionOnly":
          break;
        default:
          return null;
      }
    }
    const stated = isObject(tax) && written(tax.TotalTax) ? minorOf(tax.TotalTax, decimals) : "0";
    if (stated == null || (taxed && !(isObject(tax) && written(tax.TotalTax)))) return null;
    return (sales - discounts + BigInt(stated)).toString();
  };
}

/**
 * A Sage invoice line, as Sage computes it (Accounting API v3.1, invoicing guide): its quantity times its unit price,
 * less its discount amount, is its net; its tax amount, which the app computes and sends, is added. A line priced tax
 * included, discounted by a percentage alone, or stating a net or a total that says otherwise, is one this reader
 * cannot total.
 */
function sageLine(line, decimals) {
  const gross = product(line.quantity ?? 1, line.unit_price, decimals);
  if (gross == null || line.unit_price_includes_tax === true) return null;
  if (written(line.discount_percentage) && !written(line.discount_amount) && Number(line.discount_percentage) !== 0) return null;
  const discount = written(line.discount_amount) ? minorOf(line.discount_amount, decimals) : "0";
  const tax = written(line.tax_amount) ? minorOf(line.tax_amount, decimals) : "0";
  if (discount == null || tax == null) return null;
  const net = BigInt(gross) - BigInt(discount), total = net + BigInt(tax);
  if (net < 0n) return null;
  if (written(line.net_amount) && minorOf(line.net_amount, decimals) !== net.toString()) return null;
  if (written(line.total_amount) && minorOf(line.total_amount, decimals) !== total.toString()) return null;
  return total.toString();
}

/**
 * A Qonto draft invoice, totalled as Qonto bills it (client_invoices reference): each item's quantity times its unit
 * price, less its discount (a percentage written as a fraction, 0.1 for 10 %, or an absolute amount off the line), plus
 * VAT at its rate (a fraction too). Qonto does not document how it rounds a line or its VAT, so a total that needs any
 * rounding is one this reader cannot know, nor one with a discount on the whole invoice: unreadable.
 */
function qontoDocument(invoice) {
  return (list, decimals) => {
    if (isObject(invoice) && invoice.discount != null) return null;
    // Figures of up to 8 decimals each: at 32 decimals every product and share below is exact.
    const SCALE = 32;
    let total = 0n;
    const exact = ({ n, scale }) => n * 10n ** BigInt(SCALE - scale);
    for (const line of list) {
      const price = isObject(line.unit_price) ? line.unit_price.value : line.unit_price;
      const q = fraction(textOf(line.quantity ?? 1)), p = fraction(textOf(price));
      if (!q || !p || q.scale + p.scale > 8) return null;
      let net = exact({ n: q.n * p.n, scale: q.scale + p.scale });
      if (line.discount != null) {
        const d = isObject(line.discount) ? fraction(textOf(line.discount.value)) : null;
        if (!d || d.scale > 8) return null;
        if (line.discount.type === "percentage") {
          if (exact(d) > 10n ** BigInt(SCALE)) return null;
          net = (net * (10n ** BigInt(d.scale) - d.n)) / 10n ** BigInt(d.scale);
        } else if (line.discount.type === "absolute") net -= exact(d);
        else return null;
        if (net < 0n) return null;
      }
      const rate = written(line.vat_rate) ? fraction(textOf(line.vat_rate)) : { n: 0n, scale: 0 };
      if (!rate || rate.scale > 8) return null;
      total += net + (net * rate.n) / 10n ** BigInt(rate.scale);
    }
    const unit = 10n ** BigInt(SCALE - decimals);
    return total % unit === 0n ? (total / unit).toString() : null;
  };
}

// A body passed through to Sage: the action's payload when it has one, else the action itself.
const sageBody = (action) => (isObject(action.payload) ? "payload." : "");

export const SENT_AMOUNT = Object.freeze({
  // Stripe: the form's `amount`, in the currency's minor units, from the action's amount in units.
  "stripe.refund": (a) => units(a, "amount", ["currency"], { stripe: true, pays: true }),
  "stripe.chargeOnFile": (a) => units(a, "amount", ["currency"], { stripe: true, pays: true }),
  // Stripe bills the price it holds under priceId, each period: no figure is sent.
  "stripe.createSubscription": (a) => ({ held: "priceId", value: a.priceId ?? null, read: [] }),
  // A draft invoice item: the payload's own amount, already in minor units.
  "stripe.addInvoiceItem": (a) => {
    const value = at(a, "payload.amount"), read = ["payload.amount"];
    if (!written(value)) return { none: true, read };
    if (!/^\d+$/.test(textOf(value))) return { unreadable: true, value, read };
    const currency = currencyAt(a, ["payload.currency", "currency"], value, read, { stripe: true });
    if (currency.stop) return currency.stop;
    return { minor: BigInt(textOf(value)).toString(), decimals: currency.decimals, currency: currency.code, read };
  },
  // Shopify refunds the transaction's amount in units, in the currency the action names.
  "shopify.refundOrder": (a) => units(a, "amount", ["currency"], { pays: true }),
  // HubSpot records the deal's amount in units, with the currency the executor sends as deal_currency_code.
  "hubspot.createDeal": (a) => units(a, "amount", ["currency"]),
  // QuickBooks: a payload passed through as written, else the document the executor builds from the action. The
  // lines of a payment say which bills or invoices it settles: when they add up to its total, they agree with it.
  "qbo.payBill": (a) => ({ ...units(a, "payload.TotalAmt", ["payload.CurrencyRef.value", "currency"], { pays: true }), parts: [["payload.Line", "Amount"]] }),
  "qbo.recordPayment": (a) => (isObject(a.payload)
    ? { ...units(a, "payload.TotalAmt", ["payload.CurrencyRef.value", "currency"], { pays: true }), parts: [["payload.Line", "Amount"]] }
    : units(a, "amount", ["currency"], { pays: true })),
  "qbo.createInvoice": (a) => (isObject(a.payload)
    ? lines(a, "payload.Line", ["payload.CurrencyRef.value", "currency"], null, { document: quickBooksDocument(a.payload.TxnTaxDetail) })
    : lines(a, "lines", ["currency"], quickBooksLine)),
  // Sage: the body passed through; a payment's total, which its allocations share out, an invoice's lines. A discount
  // on a payment, which Sage does not define, is one this reader cannot read; an invoice's stated discount total must
  // be its lines'.
  "sage.recordPayment": (a) => {
    const root = sageBody(a), wrapped = isObject(at(a, `${root}contact_payment`));
    const base = wrapped ? `${root}contact_payment.` : root;
    const read = units(a, `${base}total_amount`, [`${base}currency_id`, `${base}currency.id`, "currency"], { pays: true });
    const allocations = at(a, `${base}allocated_artefacts`);
    const discounted = [at(a, `${base}discount`), ...(Array.isArray(allocations) ? allocations.map((item) => (isObject(item) ? item.discount : null)) : [])]
      .some((value) => written(value) && !/^0+(?:\.0+)?$/.test(textOf(value)));
    return discounted && read.minor != null ? { unreadable: true, value: at(a, `${base}total_amount`), read: read.read } : { ...read, parts: [[`${base}allocated_artefacts`, "amount"]] };
  },
  "sage.createInvoice": (a) => {
    const root = sageBody(a), wrapped = isObject(at(a, `${root}sales_invoice`));
    const base = wrapped ? `${root}sales_invoice.` : root;
    const read = lines(a, `${base}invoice_lines`, [`${base}currency_id`, `${base}currency.id`, "currency"], sageLine);
    const stated = at(a, `${base}total_discount_amount`), list = at(a, `${base}invoice_lines`);
    if (read.minor == null || !written(stated)) return read;
    const sum = list.reduce((total, line) => total + BigInt(written(line.discount_amount) ? minorOf(line.discount_amount, read.decimals) : "0"), 0n);
    return minorOf(stated, read.decimals) === sum.toString() ? read : { unreadable: true, value: list, read: read.read };
  },
  // Qonto: the draft invoice's items, each in the invoice's currency.
  "qonto.createInvoice": (a) => lines(a, "payload.items", ["payload.currency", "currency"], null, { document: qontoDocument(a.payload), lineCurrency: (line) => (isObject(line.unit_price) ? line.unit_price.currency : null) }),
  // An agent's earnings: the whole balance in the token's base units, set by code on the approval, in the token it
  // names. The decimals are those that make the amount shown that very balance; when none do, the two disagree.
  "smartAgent.withdrawEarnings": (a) => {
    const read = ["amountUnits"];
    if (!written(a.amountUnits)) return { none: true, read };
    const base = textOf(a.amountUnits);
    if (!/^\d+$/.test(base)) return { unreadable: true, value: a.amountUnits, read };
    if (!written(a.currency)) return { noCurrency: true, value: a.amountUnits, read };
    const minor = BigInt(base).toString(), currency = String(a.currency).trim(), shown = textOf(a.amount);
    if (/^0+$/.test(minor)) return { unreadable: true, zero: true, value: a.amountUnits, read };
    for (let decimals = 0; decimals <= 36; decimals += 1) if (scaled(shown, decimals) === minor) return { minor, decimals, currency, read: [...read, "amount"] };
    return { minor, decimals: null, currency, read };
  },
});

/** What an action's executor sends as its amount (above); null when its executor declares no reader. */
export const sentAmount = (type, action = {}) => (Object.hasOwn(SENT_AMOUNT, type) ? SENT_AMOUNT[type](action || {}) : null);

/** A reader's answer that is a figure it can send: in a currency, readable, and not of 0 where it pays. */
export const readable = (sent) => !!sent && sent.minor != null;

/** The reader's figure as the executor sends it, or an error the executor throws before anything leaves the device. */
export function sendable(type, action) {
  const sent = sentAmount(type, action);
  if (!sent || sent.none) throw new Error("NOT_SENT: the amount to send is missing.");
  if (sent.noCurrency) throw new Error("NOT_SENT: the amount has no currency; name it before the action is sent.");
  if (sent.currencies) throw new Error("NOT_SENT: two currencies disagree; correct the action before it is sent.");
  if (sent.zero) throw new Error("NOT_SENT: an amount of 0 is not sent.");
  if (!readable(sent)) throw new Error("NOT_SENT: the amount cannot be read as written.");
  const beside = amountsBeside(type, action, sent);
  if (beside.length) throw new Error("NOT_SENT: two amounts disagree; correct the action before it is sent.");
  return sent;
}

// The keys that say an amount, wherever the agent put them; a `value` under one of them (Qonto's unit_price) too.
export const isAmountKey = (key) => AMOUNT_KEY.test(String(key));
const AMOUNT_KEY = /^(?:amount|amounts|total|totalamt|total_amount|totalamount|grand_total|unit_amount|unit_price|unitprice|amountcents|amount_cents|totalcents|total_cents|amountunits|amount_units)$/i;
const CENTS = /cents$/i;

const same = (a, b) => a.n * 10n ** BigInt(b.scale) === b.n * 10n ** BigInt(a.scale);

/**
 * Every amount the action carries outside what its executor reads, anywhere in it (top level, params, input, payload,
 * lines), that does not say the figure sent: [{ path, value, units }] where units is the figure in units as text, or
 * null when it cannot be read. The parts of a payment (`sent.parts`: the lines that say what it settles) agree with
 * it when they add up to it. Empty when the executor reads no figure it can send: that keeps the action from being
 * allowed on its own.
 */
export function amountsBeside(type, action = {}, sent = sentAmount(type, action)) {
  if (!readable(sent)) return [];
  const target = sent.decimals == null ? null : { n: BigInt(sent.minor), scale: sent.decimals };
  const out = [], seen = new Set(), shared = new Set();
  for (const [path, key] of sent.parts || []) {
    const list = at(action, path);
    if (!target || !Array.isArray(list) || !list.length) continue;
    const figures = list.map((line) => (isObject(line) && written(line[key]) ? fraction(textOf(line[key])) : null));
    if (figures.some((f) => !f)) continue;
    const scale = Math.max(...figures.map((f) => f.scale));
    const sum = { n: figures.reduce((total, f) => total + f.n * 10n ** BigInt(scale - f.scale), 0n), scale };
    if (same(sum, target)) list.forEach((_, index) => shared.add(`${path}.${index}.${key}`));
  }
  const consumed = (path) => shared.has(path) || sent.read.some((read) => path === read || path.startsWith(`${read}.`));
  const walk = (value, path, parent, depth) => {
    if (depth > 8 || value == null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    for (const [key, inner] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key;
      if (inner != null && typeof inner === "object") { walk(inner, here, key, depth + 1); continue; }
      const amountLike = AMOUNT_KEY.test(key) || (key === "value" && AMOUNT_KEY.test(String(parent)));
      if (!amountLike || !written(inner) || consumed(here)) continue;
      const text = textOf(inner);
      // Its unit: hundredths for a "…cents" key; Stripe's own payload counts in minor units; anything else in units.
      const minorKey = CENTS.test(key) ? 2 : type.startsWith("stripe.") && here.startsWith("payload.") && /^(?:amount|unit_amount)$/i.test(key) ? sent.decimals : /^amount_?units$/i.test(key) ? sent.decimals : 0;
      const figure = fraction(text), shown = figure && minorKey != null ? { n: figure.n, scale: figure.scale + minorKey } : null;
      if (shown && target && same(shown, target)) continue;
      out.push({ path: here, value: inner, units: shown ? unitsOf(shown) : null });
    }
  };
  walk(action, "", "", 0);
  return out;
}
// A fraction in units as text, without trailing zeros past the point.
function unitsOf({ n, scale }) {
  if (!scale) return n.toString();
  const padded = n.toString().padStart(scale + 1, "0");
  return `${padded.slice(0, -scale)}.${padded.slice(-scale)}`.replace(/\.?0+$/, "");
}
