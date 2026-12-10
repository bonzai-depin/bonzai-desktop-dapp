// The amount an action pays, charges, refunds or records, read from its arguments the way its executor reads it.
// The executors (services/company/connectorExecutors.js and the spending gate in skillsRegistry.js), the approval
// card and main's approval check all read it through `amountArgument`, so the figure the owner allows is the figure
// that is sent. The dispatcher gives an executor the action itself as its arguments ({ ...action }).

/**
 * The argument each executor sends as its amount, in units (10.5 is ten euros fifty). A bill payment sends the
 * QuickBooks payload as written, and the spending gate runs it only when its TotalAmt is this amount.
 */
export const AMOUNT_ARGUMENT = Object.freeze({
  "hubspot.createDeal": "amount",
  "qbo.payBill": "amount",
  "qbo.recordPayment": "amount",
  "shopify.refundOrder": "amount",
  "stripe.chargeOnFile": "amount",
  "stripe.refund": "amount",
});

const at = (params, path) => path.split(".").reduce((value, key) => (value && typeof value === "object" && !Array.isArray(value) ? value[key] : undefined), params);
const written = (value) => value != null && !(typeof value === "string" && !value.trim());

/** The amount an executor sends, as its arguments carry it, or null when it reads none or none is written. */
export function amountArgument(type, params = {}) {
  const path = Object.hasOwn(AMOUNT_ARGUMENT, type) ? AMOUNT_ARGUMENT[type] : null;
  if (!path || !params || typeof params !== "object") return null;
  const value = at(params, path);
  return written(value) ? value : null;
}

// Arguments that say the same amount, each in its unit. An action that carries two of them with different figures
// cannot be allowed: whichever the executor reads, the owner may have read the other.
const SAME_AMOUNT = [["amount", 1], ["amountCents", 100], ["payload.TotalAmt", 1]];
const PLAIN = /^\d+(?:\.\d+)?$/;
// A figure in hundredths, exactly: "10.5" units is 1050, "1000" cents is 1000. A figure that is not plain digits is
// not compared (the card marks it unreadable).
function hundredths(value, per) {
  const text = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : String(value).trim();
  if (!PLAIN.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (per === 100) return fraction.replace(/0+$/, "") ? `${BigInt(whole)}.${fraction.replace(/0+$/, "")}` : String(BigInt(whole));
  const cents = `${whole}${fraction.padEnd(2, "0").slice(0, 2)}`, rest = fraction.slice(2);
  return rest.replace(/0+$/, "") ? `${BigInt(cents)}.${rest.replace(/0+$/, "")}` : String(BigInt(cents));
}

/**
 * The arguments that say the same amount with different figures, as [key, value] pairs, read on the action and on the
 * arguments it nests under `params`; empty when they agree or only one is written.
 */
export function disagreeingAmounts(action = {}) {
  const roots = [action, action?.params && typeof action.params === "object" && !Array.isArray(action.params) ? action.params : null].filter(Boolean);
  const found = [];
  for (const root of roots)
    for (const [key, per] of SAME_AMOUNT) {
      const value = at(root, key);
      if (!written(value)) continue;
      const figure = hundredths(value, per);
      if (figure !== null) found.push({ key, value, figure });
    }
  const figures = new Set(found.map((item) => item.figure));
  if (figures.size < 2) return [];
  const seen = new Set();
  return found.filter((item) => !seen.has(item.figure) && seen.add(item.figure)).map((item) => [item.key, item.value]);
}
