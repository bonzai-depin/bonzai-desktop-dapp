import { mayUseProviders, SENDS } from "../shared/teamPrivacy.js";

/**
 * The one place that decides whether a text request is answered on this device or by the provider
 * the owner selected. A request that names its team (`team`: the team id) is held to that team's
 * rule: a records team stays on this device unless its switch is on, a media team follows the app's
 * network mode, and a team the database does not know stays on this device. A request without a
 * team keeps the app-wide rule. `localOnly` always stays on this device.
 *
 * An answer of a team made elsewhere says where it was made and what was sent: `{ text, where }`.
 *
 * `active()` is the app's network mode (a provider selected in consumer mode); `teamOf(id)` reads
 * `{ templateId, charter }` for a team, or null.
 */
export function createChatRoute({ active, teamOf, provider = "OpenRouter" }) {
  return function route(input) {
    const opts = input && typeof input === "object" ? input : {};
    if (opts.localOnly || !active()) return { remote: false };
    if (!opts.team) return { remote: true, answer: (a) => a };
    let team = null;
    try { team = teamOf(String(opts.team)); } catch { team = null; }
    if (!mayUseProviders(team)) return { remote: false };
    const sent = SENDS.includes(opts.sends) ? opts.sends : "prompt";
    return { remote: true, answer: (a) => ({ text: typeof a === "string" ? a : a?.text ?? "", where: { provider, pipeline: "chat", sent } }) };
  };
}
