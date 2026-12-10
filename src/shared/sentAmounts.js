/**
 * The amount each money-moving executor sends (review 28), read from the very fields its request carries by a reader
 * the executor builds its request with. The approval card and main's approval check headline only that figure; any
 * other amount the action carries, anywhere in it, that says something else keeps it from being allowed.
 *
 * The dispatcher gives an executor the action itself as its arguments ({ ...action }): a reader reads the action's top
 * level and the payload its executor passes through, never what is nested under `params` or `input`, which no
 * executor sends.
 *
 * A reader returns one of:
 * - { minor, digits, currency, read }: the figure in the currency's minor units as a string of digits (exact however
 *   large: a token balance counts 18 decimals), the decimals it counts in (null when they cannot be known), the
 *   currency it names (null when none), and the paths it read;
 * - { unreadable: true, value, read }: a figure the executor cannot send as written ("1e3", "-5", "12,50", 10.505 €);
 * - { none: true, read }: no figure written where the executor reads it;
 * - { held: "priceId", value, read }: the provider bills an amount it holds itself (a subscription's price).
 */

const isObject = (value) => value != null && typeof value === "object" && !Array.isArray(value);
const at = (root, path) => path.split(".").reduce((value, key) => (isObject(value) ? value[key] : undefined), root);
const written = (value) => value != null && !(typeof value === "string" && !value.trim());
const PLAIN = /^\d+(?:\.\d+)?$/;
// A figure as text: a number as JavaScript writes it ("1e+21" stays unreadable), a string trimmed.
const textOf = (value) => (typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : typeof value === "string" ? value.trim() : "");

// The decimals a currency counts in (ISO 4217). Stripe counts ISK and UGX in hundredths without a fraction, and its
// integration refuses three-decimal currencies.
const ZERO = new Set(["bif", "clp", "djf", "gnf", "isk", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
const THREE = new Set(["bhd", "iqd", "jod", "kwd", "lyd", "omr", "tnd"]);
export const currencyDigits = (currency) => {
  const code = String(currency || "").toLowerCase();
  return ZERO.has(code) ? 0 : THREE.has(code) ? 3 : 2;
};
const STRIPE_WHOLE = new Set(["isk", "ugx"]);
const stripeDigits = (currency) => {
  const code = String(currency || "").toLowerCase();
  if (THREE.has(code)) return null;
  return STRIPE_WHOLE.has(code) ? 2 : currencyDigits(code);
};

/** A plain decimal as a whole number of 10^-digits, as text; null when it is not plain or holds more decimals. */
export function scaled(text, digits) {
  if (!PLAIN.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > digits && /[1-9]/.test(fraction.slice(digits))) return null;
  return (BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.slice(0, digits).padEnd(digits, "0") || "0")).toString();
}

/** Quantity times unit price, exactly, rounded half up to the currency's decimals, as text; null when unreadable. */
function product(quantity, price, digits) {
  const q = textOf(quantity), p = textOf(price);
  if (!PLAIN.test(q) || !PLAIN.test(p)) return null;
  const [qw, qf = ""] = q.split("."), [pw, pf = ""] = p.split(".");
  const n = BigInt(qw + qf) * BigInt(pw + pf), scale = qf.length + pf.length;
  if (scale <= digits) return (n * 10n ** BigInt(digits - scale)).toString();
  const unit = 10n ** BigInt(scale - digits), whole = n / unit;
  return ((n % unit) * 2n >= unit ? whole + 1n : whole).toString();
}

/** The figure a reader found, in units as text ("90.00"), or the minor units as written when the decimals are unknown. */
export function unitsText(sent) {
  if (!sent || sent.minor == null) return null;
  if (sent.digits == null || sent.digits === 0) return sent.minor;
  const padded = sent.minor.padStart(sent.digits + 1, "0");
  return `${padded.slice(0, -sent.digits)}.${padded.slice(-sent.digits)}`;
}

const code = (value) => (written(value) ? String(value).trim().toUpperCase() : null);
const firstWritten = (action, paths) => paths.map((path) => at(action, path)).find(written);

/** A figure written in units (10.5 is ten euros fifty) at one path, in the currency read at the first path holding one. */
function units(action, path, currencyPaths, { stripe = false } = {}) {
  const value = at(action, path), read = [path];
  if (!written(value)) return { none: true, read };
  const currency = code(firstWritten(action, currencyPaths));
  const digits = stripe ? stripeDigits(currency) : currencyDigits(currency);
  const minor = digits == null ? null : scaled(textOf(value), digits);
  if (minor == null || (stripe && STRIPE_WHOLE.has(String(currency).toLowerCase()) && !minor.endsWith("00"))) return { unreadable: true, value, read };
  return { minor, digits, currency, read };
}

/** Lines whose figures add up to what is sent; `figure(line, digits)` gives a line's minor units, null when unreadable. */
function lines(action, path, currencyPaths, figure) {
  const list = at(action, path), read = [path];
  if (!Array.isArray(list) || !list.length) return { none: true, read };
  const currency = code(firstWritten(action, currencyPaths));
  const digits = currencyDigits(currency);
  let total = 0n;
  for (const line of list) {
    const minor = isObject(line) ? figure(line, digits) : null;
    if (minor == null) return { unreadable: true, value: list, read };
    total += BigInt(minor);
  }
  return { minor: total.toString(), digits, currency, read };
}

/**
 * QuickBooks invoice lines as the executor writes them: a line's amount, or its quantity times its unit price, in
 * minor units. The executor builds each Line's Amount from these figures (connectorExecutors.quickBooksInvoice).
 */
export function quickBooksLine(line, digits = 2) {
  if (written(line.amount)) return scaled(textOf(line.amount), digits);
  return product(line.quantity ?? 1, line.unitPrice, digits);
}

// A body passed through to Sage: the action's payload when it has one, else the action itself.
const sageBody = (action) => (isObject(action.payload) ? "payload." : "");

export const SENT_AMOUNT = Object.freeze({
  // Stripe: the form's `amount`, in the currency's minor units, from the action's amount in units.
  "stripe.refund": (a) => units(a, "amount", ["currency"], { stripe: true }),
  "stripe.chargeOnFile": (a) => units(a, "amount", ["currency"], { stripe: true }),
  // Stripe bills the price it holds under priceId, each period: no figure is sent.
  "stripe.createSubscription": (a) => ({ held: "priceId", value: a.priceId ?? null, read: [] }),
  // A draft invoice item: the payload's own amount, already in minor units.
  "stripe.addInvoiceItem": (a) => {
    const value = at(a, "payload.amount"), read = ["payload.amount"];
    if (!written(value)) return { none: true, read };
    const currency = code(at(a, "payload.currency")), digits = stripeDigits(currency);
    if (digits == null || !/^\d+$/.test(textOf(value)) || !Number.isSafeInteger(Number(textOf(value)))) return { unreadable: true, value, read };
    return { minor: BigInt(textOf(value)).toString(), digits, currency, read };
  },
  // Shopify refunds the transaction's amount in units, in the currency the action names.
  "shopify.refundOrder": (a) => units(a, "amount", ["currency"]),
  // HubSpot records the deal's amount in units, in the portal's currency.
  "hubspot.createDeal": (a) => units(a, "amount", ["currency"]),
  // QuickBooks: a payload passed through as written, else the document the executor builds from the action.
  "qbo.payBill": (a) => units(a, "payload.TotalAmt", ["payload.CurrencyRef.value", "currency"]),
  "qbo.recordPayment": (a) => (isObject(a.payload) ? units(a, "payload.TotalAmt", ["payload.CurrencyRef.value", "currency"]) : units(a, "amount", ["currency"])),
  "qbo.createInvoice": (a) => (isObject(a.payload)
    ? lines(a, "payload.Line", ["payload.CurrencyRef.value", "currency"], (line, digits) => (written(line.Amount) ? scaled(textOf(line.Amount), digits) : null))
    : lines(a, "lines", ["currency"], quickBooksLine)),
  // Sage: the body passed through; a payment's total, an invoice's lines (quantity times unit price).
  "sage.recordPayment": (a) => {
    const root = sageBody(a), wrapped = isObject(at(a, `${root}contact_payment`));
    const base = wrapped ? `${root}contact_payment.` : root;
    return units(a, `${base}total_amount`, [`${base}currency_id`, `${base}currency.id`, "currency"]);
  },
  "sage.createInvoice": (a) => {
    const root = sageBody(a), wrapped = isObject(at(a, `${root}sales_invoice`));
    const base = wrapped ? `${root}sales_invoice.` : root;
    return lines(a, `${base}invoice_lines`, [`${base}currency_id`, `${base}currency.id`, "currency"], (line, digits) => product(line.quantity ?? 1, line.unit_price, digits));
  },
  // Qonto: the draft invoice's items, quantity times unit price, in the invoice's currency.
  "qonto.createInvoice": (a) => lines(a, "payload.items", ["payload.currency"], (line, digits) => product(line.quantity ?? 1, isObject(line.unit_price) ? line.unit_price.value : line.unit_price, digits)),
  // An agent's earnings: the whole balance in the token's base units, set by code on the approval. The decimals are
  // those that make the amount shown that very balance; when none do, the two disagree.
  "smartAgent.withdrawEarnings": (a) => {
    const read = ["amountUnits"];
    if (!written(a.amountUnits)) return { none: true, read };
    const base = textOf(a.amountUnits);
    if (!/^\d+$/.test(base)) return { unreadable: true, value: a.amountUnits, read };
    const minor = BigInt(base).toString(), currency = written(a.currency) ? String(a.currency).trim() : null, shown = textOf(a.amount);
    for (let digits = 0; digits <= 36; digits += 1) if (scaled(shown, digits) === minor) return { minor, digits, currency, read: [...read, "amount"] };
    return { minor, digits: null, currency, read };
  },
});

/** What an action's executor sends as its amount (above); null when its executor declares no reader. */
export const sentAmount = (type, action = {}) => (Object.hasOwn(SENT_AMOUNT, type) ? SENT_AMOUNT[type](action || {}) : null);

/** The reader's figure as the executor sends it, or an error the executor throws before anything leaves the device. */
export function sendable(type, action) {
  const sent = sentAmount(type, action);
  if (!sent || sent.none) throw new Error("NOT_SENT: the amount to send is missing.");
  if (sent.unreadable) throw new Error("NOT_SENT: the amount cannot be read as written.");
  const beside = amountsBeside(type, action, sent);
  if (beside.length) throw new Error("NOT_SENT: two amounts disagree; correct the action before it is sent.");
  return sent;
}

// The keys that say an amount, wherever the agent put them; a `value` under one of them (Qonto's unit_price) too.
export const isAmountKey = (key) => AMOUNT_KEY.test(String(key));
const AMOUNT_KEY = /^(?:amount|amounts|total|totalamt|total_amount|totalamount|grand_total|unit_amount|unit_price|unitprice|amountcents|amount_cents|totalcents|total_cents|amountunits|amount_units)$/i;
const CENTS = /cents$/i;

/** A figure as a fraction n / 10^scale, or null when it is not plain digits. */
function fraction(text) {
  if (!PLAIN.test(text)) return null;
  const [whole, part = ""] = text.split(".");
  return { n: BigInt(whole + part), scale: part.length };
}
const same = (a, b) => a.n * 10n ** BigInt(b.scale) === b.n * 10n ** BigInt(a.scale);

/**
 * Every amount the action carries outside what its executor reads, anywhere in it (top level, params, input, payload,
 * lines), that does not say the figure sent: [{ path, value, units }] where units is the figure in units as text, or
 * null when it cannot be read. Empty when the executor reads no figure (none written, unreadable, or held by the
 * provider): those keep the action from being allowed on their own.
 */
export function amountsBeside(type, action = {}, sent = sentAmount(type, action)) {
  if (!sent || sent.none || sent.unreadable || sent.held) return [];
  const target = sent.digits == null ? null : { n: BigInt(sent.minor), scale: sent.digits };
  const out = [], seen = new Set();
  const consumed = (path) => sent.read.some((read) => path === read || path.startsWith(`${read}.`));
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
      const minorKey = CENTS.test(key) ? 2 : type.startsWith("stripe.") && here.startsWith("payload.") && /^(?:amount|unit_amount)$/i.test(key) ? sent.digits : /^amount_?units$/i.test(key) ? sent.digits : 0;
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
