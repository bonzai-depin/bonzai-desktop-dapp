/**
 * The words of the company register in the owner's language: what each kind of subject and each fact is
 * called, the record a value comes from, and the app's own codes said as words. Keys of the company screen
 * catalog (src/i18n/screen-company.js), in the seven languages. `t` is the app's translate function
 * (`i18n.t`), passed in so the words can be read where the app's i18n is not loaded.
 */
const key = (name) => `companyScreen.${name}`;
export const KIND_KEYS = Object.freeze({
  customer: key("kindCustomer"), site: key("kindSite"), person: key("kindPerson"), supplier: key("kindSupplier"), term: key("kindTerm"), decider: key("kindDecider"),
});
export const FACT_KEYS = Object.freeze({
  address: key("factAddress"), email: key("factEmail"), phone: key("factPhone"), whatsapp: key("factWhatsapp"), contact: key("factContact"),
  contact_for: key("factContactFor"), commune: key("factCommune"), holder: key("factHolder"), market_number: key("factMarketNumber"),
  starts: key("factStarts"), ends: key("factEnds"), renewal: key("factRenewal"), emergency_phone: key("factEmergencyPhone"),
  reference: key("factReference"), cadence: key("factCadence"), channel: key("factChannel"),
  legal_commitment: key("factLegalCommitment"), service_code: key("factServiceCode"), approves: key("factApproves"), deputy_for: key("factDeputyFor"),
});
export const SOURCE_KEYS = Object.freeze({
  client: key("sourceClient"), site: key("sourceSite"), contract: key("sourceContract"), service_contract: key("sourceServiceContract"),
  billing_profile: key("sourceBillingProfile"), supplier: key("sourceSupplier"), purchasing_policy: key("sourcePurchasingPolicy"),
  supplier_agent: key("sourceSupplierAgent"), client_agent: key("sourceClientAgent"),
});
/** The records that open where they live (review 14). A maintenance team's own contract has no page of its own. */
export const OPENING_SOURCES = new Set(["client", "client_agent", "site", "service_contract", "billing_profile", "supplier", "supplier_agent", "purchasing_policy"]);
export const opensRecord = (s) => !!(s?.id && s.teamId && OPENING_SOURCES.has(s.kind));
/** Values that are the app's own codes; any other value is the record's own words and is shown as written. */
export const VALUE_KEYS = Object.freeze({
  approves: { purchases: key("valuePurchases"), purchases_direction: key("valuePurchasesDirection") },
  renewal: { annual: key("valueAnnual") },
  cadence: { monthly: key("valueMonthly"), semiannual: key("valueSemiannual"), custom: key("valueCustom") },
  channel: { email: key("factEmail"), portal: key("valuePortal") },
});

/** Facts whose value is a calendar day, kept as "2026-01-01" so records compare; said as the owner writes a date. */
export const DAY_FACTS = new Set(["starts", "ends"]);

export function registerWords(t, locale = "en") {
  const date = (ms) => (ms ? new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }) : "");
  // A stored day is the same calendar day in every zone: read at noon UTC and said in UTC.
  const day = (v) => new Date(`${v}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return {
    kind: (k) => (KIND_KEYS[k] ? t(KIND_KEYS[k]) : k),
    fact: (f) => (FACT_KEYS[f] ? t(FACT_KEYS[f]) : f),
    value: (f, v) => (VALUE_KEYS[f]?.[v] ? t(VALUE_KEYS[f][v]) : DAY_FACTS.has(f) && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? day(v) : v),
    date,
    /** "Maintenance Sud · fiche client · 8 décembre 2026": the team, the record and when it last changed. */
    source: (s) => [s.team || t(key("sourceTeam")), SOURCE_KEYS[s.kind] ? t(SOURCE_KEYS[s.kind]) : s.kind, date(s.at)].filter(Boolean).join(" · "),
  };
}

/**
 * What a contract profile's new issuer SIREN does to the register (companyRegister.js registrationChange), as the
 * sentences the owner reads: the teams it joins, the questions it closes, the register it leaves, or the change of
 * SIREN alone. One wording for an agent's save on its approval card and for the owner's own save in the billing form
 * (review 37). `t` and `tc` are the app's translate and plural functions.
 */
export function registerChangeLines(change, { t, tc, locale }) {
  if (!change) return [];
  const listed = (values) => new Intl.ListFormat(locale, { type: "conjunction" }).format(values);
  const out = [];
  if (change.joins?.length) out.push(t(key("approvalRegisterJoins"), { teams: listed(change.joins) }));
  if (change.closes > 0) out.push(tc(key("approvalRegisterCloses"), change.closes, { count: new Intl.NumberFormat(locale).format(change.closes), teams: listed(change.leaves || []) }));
  else if (change.leaves?.length) out.push(t(key("approvalRegisterLeaves"), { teams: listed(change.leaves) }));
  if (!out.length) out.push(t(key("approvalRegisterSiren"), { from: change.from || t(key("approvalRegisterNone")), to: change.to || t(key("approvalRegisterNone")) }));
  return out;
}
/** Whether a change reaches another team or an open question: what the owner confirms before their own save. */
export const registerChangeAsks = (change) => Boolean(change && (change.joins?.length || change.leaves?.length || change.closes > 0));

