/**
 * How long it takes to get from one site to the next, estimated on this device and by nothing else.
 * No address leaves the computer: the estimate uses what the owner entered for each site, in this
 * order of trust.
 *  1. Coordinates on both sites: the great-circle distance, lengthened for roads, at a set speed.
 *  2. A postcode on both sites: the same postcode is a short hop, the same area (its first two
 *     characters, a French département) a medium one, anything else a long one.
 *  3. Otherwise the flat half hour the week was always planned with.
 * It is an estimate for laying out a week, not a route: it knows no road, traffic or ferry.
 */
export const TRAVEL_RULES = Object.freeze({ speedKmh: 40, detour: 1.3, minimum: 10, samePostcode: 15, sameArea: 30, far: 60, unknown: 30, near: 15 });

/** Reads "48.8566, 2.3522", "48,8566 ; 2,3522" or "48.8566 2.3522". Null when it is not a position. */
export function parseCoordinates(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const parts = /[;\s]/.test(raw.replace(/,\s+/g, ";")) ? raw.replace(/,\s+/g, ";").split(/[;\s]+/).map((p) => p.replace(",", ".")) : raw.split(",");
  if (parts.length !== 2 || parts.some((p) => !/^[+-]?\d{1,3}(\.\d+)?$/.test(p.trim()))) return null;
  const lat = Number(parts[0]), lon = Number(parts[1]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** What may be kept about where a site is: both coordinates or neither, and a postcode. */
export function normalizeLocation(input) {
  if (!input || typeof input !== "object") return null;
  const lat = Number(input.lat), lon = Number(input.lon), has = input.lat != null && input.lat !== "" && input.lon != null && input.lon !== "";
  const postcode = String(input.postcode ?? "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  const position = has && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 } : null;
  return position || postcode.length >= 2 ? { ...(position || {}), ...(postcode.length >= 2 ? { postcode } : {}) } : null;
}

const rad = (d) => (d * Math.PI) / 180;
/** Great-circle distance in kilometres. */
export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const positioned = (x) => x && Number.isFinite(x.lat) && Number.isFinite(x.lon);

/** @returns `{ minutes, basis }` with basis "coordinates", "postcode" or "default" */
export function travelEstimate(a, b) {
  const R = TRAVEL_RULES;
  if (positioned(a) && positioned(b)) return { minutes: Math.max(R.minimum, Math.ceil(((distanceKm(a, b) * R.detour) / R.speedKmh) * 60 / 5) * 5), basis: "coordinates" };
  if (a?.postcode && b?.postcode) return { minutes: a.postcode === b.postcode ? R.samePostcode : a.postcode.slice(0, 2) === b.postcode.slice(0, 2) ? R.sameArea : R.far, basis: "postcode" };
  return { minutes: R.unknown, basis: "default" };
}

/**
 * The travel function a week is planned with.
 * @param locations Map of site id to its kept location (or nothing)
 * @returns `(fromSiteId, toSiteId) => minutes`; the same site is no travel
 */
export function travelBetween(locations) {
  return (from, to) => (from === to ? 0 : travelEstimate(locations.get(from), locations.get(to)).minutes);
}
