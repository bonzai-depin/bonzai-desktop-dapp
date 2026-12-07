import { MEDIA_WORKFLOW_IDS } from "../skills/mediaProduction.js";

/**
 * Where a team's words may be read. A team that keeps records about people or companies
 * (maintenance, sales, purchasing, grants, tenders, back office, short stays, French paperwork…)
 * runs on this device whatever the app's network mode: the owner's customers, suppliers and
 * guests are not sent anywhere because the app happens to be set to use a provider. Using the
 * providers the owner selected is a switch on that team, off until they turn it on. A media team
 * follows the app's network mode.
 *
 * The kind is read from the team's profile (the template it was made from), never from words in
 * its name. Only the media production teams are media teams; every other team, and a team that
 * cannot be found, is held to the records rule.
 *
 * `team` is `{ templateId, charter }` as stored for the team.
 */
export function keepsRecords(team) {
  const template = team?.templateId || team?.charter?.template?.id || "";
  return !MEDIA_WORKFLOW_IDS.includes(template);
}

/** The owner's switch on a records team: the selected providers may be used, and what is sent is said. */
export function providersSwitchedOn(team) {
  return team?.charter?.privacy?.providers === true;
}

/** True when a request of this team may leave the device under the app's network mode. */
export function mayUseProviders(team) {
  return !!team && (!keepsRecords(team) || providersSwitchedOn(team));
}

/** What a team request says it carries, named so the result can say what was sent. */
export const SENDS = Object.freeze(["sentence", "draft", "question", "brief"]);

/**
 * What a creation request carries when it is made elsewhere, read from its parameters: the prompt,
 * and the input files the request holds (an image to edit, a voice to clone…). Named so the result
 * can say what was sent: `prompt`, `prompt_image`, `prompt_audio`, `prompt_video`, or
 * `prompt_inputs` when it holds more than one kind.
 */
export function creationSends(params) {
  const kinds = new Set(Object.entries(params && typeof params === "object" ? params : {})
    .filter(([key, value]) => /_base64$/.test(key) && value)
    .map(([key]) => (/audio|voice/.test(key) ? "audio" : /video/.test(key) ? "video" : "image")));
  return kinds.size === 0 ? "prompt" : kinds.size > 1 ? "prompt_inputs" : `prompt_${[...kinds][0]}`;
}
