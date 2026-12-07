/**
 * How long the shots left of a production would take on this device, from what this device measured.
 *
 * A shot's time is the seconds its render took here, kept per settings (size, frames, steps): a time
 * measured at other settings says nothing about these. No measurement, no estimate: the studio then
 * says the time is not measured on this device yet, and nothing is proposed from it. The progress
 * display itself never estimates (`workflowProgress.js`); only the market proposal reads this.
 */
export const RENDER_TIMINGS_KEY = "media-production/timings";
/** The latest measurements kept per settings: enough for a median, few enough to follow a new model or driver. */
export const KEEP = 20;
/** The owner's limit when no standing instruction says otherwise: one hour for the shots left. */
export const DEFAULT_RENDER_LIMIT_MINUTES = 60;

const positive = (n) => Number.isFinite(n) && n > 0;

/** The settings a shot renders at, as one key: two shots with the same key take the same work. */
export function shotSettings(params = {}) {
  const { width, height, num_frames: frames, num_inference_steps: steps } = params;
  if (![width, height, frames, steps].every((n) => Number.isInteger(n) && n > 0)) throw new Error("A shot needs its size, frames and steps.");
  return `${width}x${height}:${frames}f:${steps}s`;
}

/** The timings with one more measured shot. Timings are `{ [settings]: [seconds, …] }`, newest last. */
export function withShotTime(timings, settings, seconds) {
  const out = { ...(timings && typeof timings === "object" ? timings : {}) };
  if (!positive(seconds) || typeof settings !== "string" || !settings) return out;
  out[settings] = [...(Array.isArray(out[settings]) ? out[settings] : []).filter(positive), Math.round(seconds * 10) / 10].slice(-KEEP);
  return out;
}

/** The median seconds per shot measured here at these settings, or null when none was. */
export function medianSeconds(timings, settings) {
  const values = (Array.isArray(timings?.[settings]) ? timings[settings] : []).filter(positive).sort((a, b) => a - b);
  if (!values.length) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

/**
 * The time the shots left would take here: each shot's median at its settings, summed. When one of
 * them was never measured at its settings, there is no estimate (`seconds: null`) and `unmeasured`
 * names those settings.
 */
export function estimateShots(timings, shots = []) {
  let seconds = 0;
  const unmeasured = [];
  for (const shot of shots) {
    const median = medianSeconds(timings, shot.settings);
    if (median == null) { if (!unmeasured.includes(shot.settings)) unmeasured.push(shot.settings); continue; }
    seconds += median;
  }
  return { shots: shots.length, seconds: unmeasured.length ? null : Math.round(seconds), unmeasured };
}

/** True when the measured time of the shots left is over the owner's limit (minutes). Unmeasured is never over. */
export function overLimit(estimate, limitMinutes = DEFAULT_RENDER_LIMIT_MINUTES) {
  return estimate?.seconds != null && estimate.shots > 0 && estimate.seconds > limitMinutes * 60;
}
