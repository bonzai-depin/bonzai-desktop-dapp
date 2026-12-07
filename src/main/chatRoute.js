import { creationSends, mayUseProviders, SENDS } from "../shared/teamPrivacy.js";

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
  const mayLeave = createTeamGate(teamOf);
  return function route(input) {
    const opts = input && typeof input === "object" ? input : {};
    if (opts.localOnly || !active()) return { remote: false };
    if (!opts.team) return { remote: true, answer: (a) => a };
    if (!mayLeave(opts.team)) return { remote: false };
    const sent = SENDS.includes(opts.sends) ? opts.sends : "prompt";
    return { remote: true, answer: (a) => ({ ...(a && typeof a === "object" ? a : {}), text: typeof a === "string" ? a : a?.text ?? "", where: { provider, pipeline: "chat", sent } }) };
  };
}

/**
 * The same rule for a request that is not text: whether a request naming this team may go where
 * the app's network mode would send it. A request that names no team keeps the app-wide rule; a
 * team the database does not know, or cannot be read, stays on this device.
 */
export function createTeamGate(teamOf) {
  return function mayLeave(teamId) {
    if (!teamId) return true;
    let team = null;
    try { team = teamOf(String(teamId)); } catch { team = null; }
    return mayUseProviders(team);
  };
}

/**
 * A creation request (image, audio, video…) that names its team: `held` when the team's rule keeps
 * it on this device, whatever the network mode; otherwise `madeAt(provider)` is what a result made
 * elsewhere carries: where it was made and what was sent. A request that names no team says nothing.
 */
export function createCreationRoute(teamOf) {
  const mayLeave = createTeamGate(teamOf);
  return function route({ pipeline, params, team = null }) {
    const held = Boolean(team) && !mayLeave(team);
    const madeAt = (provider, sent = creationSends(params)) => (team && !held ? { where: { provider, pipeline, sent } } : {});
    return { held, madeAt };
  };
}
