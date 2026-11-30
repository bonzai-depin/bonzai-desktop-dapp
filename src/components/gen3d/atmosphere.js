// Level atmosphere. A level is read through its air: distance haze separates
// foreground from background, a dominant sun gives form, and an interior is
// dark until its own lamps light it. The object lookdev rig (fills, rim and
// bounce) flattens all of that, so levels use this balance instead.
//
// Plain data with no Three.js: a level carries it as root.userData.atmosphere,
// so it survives cloning, GLB export and saved projects, and tests share it.

// `air` scales the light caught in the haze itself: sun shafts and lamp halos.
const OUTDOOR = { interior: false, haze: 0.35, hazeColor: null, sun: 1.5, ambient: 0.75, exposure: 1, clouds: 0.3, sky: null, color: 0x000000, air: 1 };
const INTERIOR = { interior: true, haze: 0.5, hazeColor: null, sun: 0, ambient: 0.3, exposure: 1.2, clouds: 0, sky: null, color: 0x070605, air: 1 };

/** Named moods. World themes and generated levels refer to these by ID. */
export const ATMOSPHERES = Object.freeze({
  clear: { ...OUTDOOR },
  forest: { ...OUTDOOR, haze: 0.45, sun: 1.55, ambient: 0.7 },
  desert: { ...OUTDOOR, haze: 0.5, hazeColor: 0xe6cfa8, sun: 1.8, ambient: 0.8, clouds: 0.12 },
  coast: { ...OUTDOOR, haze: 0.4, sun: 1.7, ambient: 0.85, clouds: 0.22 },
  snow: { ...OUTDOOR, haze: 0.7, hazeColor: 0xdde6ee, sun: 1.25, ambient: 1.05, clouds: 0.5 },
  // An airless world: black sky over sunlit ground, whatever the time of day.
  alien: { ...OUTDOOR, haze: 0.3, hazeColor: 0x10182b, sun: 1.35, ambient: 0.4, clouds: 0, sky: [0x01020a, 0x050816, 0x10182b], air: 0 },
  misty: { ...OUTDOOR, haze: 0.9, sun: 1.1, ambient: 0.95, clouds: 0.65 },
  dungeon: { ...INTERIOR, color: 0x070605, ambient: 0.3, haze: 0.55 },
  station: { ...INTERIOR, color: 0x04070b, ambient: 0.4, haze: 0.35 },
  temple: { ...INTERIOR, color: 0x120e09, ambient: 0.5, haze: 0.4 },
  cave: { ...INTERIOR, color: 0x030405, ambient: 0.18, haze: 0.7 },
});

const clamp = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const colour = (value, fallback) => Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : fallback;

/** Sky override as [zenith, middle, horizon]; anything else keeps the time-of-day sky. */
const skyColours = value => Array.isArray(value) && value.length === 3 && value.every(c => colour(c, null) !== null) ? [...value] : null;

/**
 * Accepts a mood ID, a partial object ({ preset, haze, sun, ... }) or nothing.
 * Unknown IDs and out-of-range numbers fall back rather than throw: a level
 * with a typo in its mood should still render.
 */
export function resolveAtmosphere(value) {
  const id = typeof value === 'string' ? value : value?.preset;
  const base = ATMOSPHERES[id] || (value?.interior === true ? INTERIOR : OUTDOOR);
  const input = value && typeof value === 'object' ? value : {};
  const interior = typeof input.interior === 'boolean' ? input.interior : base.interior;
  return {
    interior,
    haze: clamp(input.haze, 0, 1, base.haze),
    hazeColor: input.hazeColor === null ? null : colour(input.hazeColor, base.hazeColor),
    sun: interior ? 0 : clamp(input.sun, 0, 3, base.sun),
    ambient: clamp(input.ambient, 0, 2, base.ambient),
    exposure: clamp(input.exposure, 0.5, 2, base.exposure),
    clouds: interior ? 0 : clamp(input.clouds, 0, 1, base.clouds),
    sky: skyColours(input.sky) || base.sky,
    color: colour(input.color, base.color),
    air: clamp(input.air, 0, 1, base.air),
  };
}

const mixHex = (a, b, t) => {
  const channel = shift => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
};

/**
 * What the weather does to the air of a level. A mood says how hazy a place is at its haziest; the weather says how
 * much of that hangs in the air today. `haze` scales the distance haze, `scatter` the light caught in the air (the
 * veil that sun shafts are cut from), and `clear` is how far the sun stands out from the light of the sky: on a
 * clear day shade is deep and far things keep their colour, under cloud both go flat. Without this every day was
 * the mood's haziest, and a sunny afternoon looked like one seen through mist.
 */
export const WEATHER_AIR = Object.freeze({
  sunny: { haze: .4, scatter: .28, clear: 1 },
  cloudy: { haze: .8, scatter: .65, clear: .25 },
  rainy: { haze: 1.1, scatter: .9, clear: 0 },
  stormy: { haze: 1.25, scatter: 1, clear: 0 },
  snowy: { haze: 1.1, scatter: 1, clear: 0 },
  blizzard: { haze: 2.6, scatter: 1.6, clear: 0 },
  foggy: { haze: 4, scatter: 2.4, clear: 0 },
});

/** The air of a kind of weather; weather nobody named is taken as it always was: the mood's own air. */
export const weatherAir = weather => WEATHER_AIR[weather] || { haze: 1, scatter: 1, clear: 0 };

/** Haze takes the colour of the sky at the horizon, so distant ground dissolves into it. */
export function hazeColor(preset, atmosphere) {
  if (atmosphere.interior) return atmosphere.color;
  return atmosphere.hazeColor ?? mixHex(preset.skyBottom, preset.skyMid, 0.3);
}

/**
 * Exponential-squared fog density for a level `extent` metres across.
 * Outdoors the playable area stays clear and haze builds toward the horizon.
 * Indoors it deepens the far rooms, yet an overview of the whole level from
 * outside must stay readable, so it also scales with the level.
 */
export function hazeDensity(atmosphere, extent, weather = null) {
  if (atmosphere.haze <= 0) return 0;
  // The weather is outside: a room keeps the air it has.
  if (atmosphere.interior) return atmosphere.haze / (Math.max(30, Math.min(extent, 200)) * 1.6);
  return atmosphere.haze * weatherAir(weather).haze / (Math.max(40, Math.min(extent, 400)) * 2.2);
}

/** How much light the air of a level catches for each metre a ray crosses, under the weather: what the shafts are cut from. */
export function airDensity(atmosphere, weather = null) {
  return atmosphere.haze * atmosphere.air * (atmosphere.interior ? .04 : .022 * weatherAir(weather).scatter);
}

/**
 * Haze as seen by a camera `outside` metres beyond the level's bounds.
 * The density above is tuned for a player standing in the level; an overview
 * from far away would look through so much of it that the level vanishes.
 */
export function hazeFrom(density, outside, extent) {
  return density / (1 + 1.5 * Math.max(0, outside) / Math.max(1, extent));
}

/**
 * Light intensities for a level under a time-of-day preset.
 * Outdoors: one strong sun, sky light from the hemisphere and environment, no
 * studio fills. Indoors: no sun, a trace of ambient, so authored lamps dominate.
 */
export function levelLightBalance(preset, atmosphere, { lightIntensity = 1, weatherDim = 1, night = false, probe = false, clear = 0 } = {}) {
  const k = lightIntensity;
  // On a clear day the sun is most of the light there is: the sky fills shade less than it does under cloud.
  const sun = 1 + .14 * clear, sky = 1 - .34 * clear;
  if (atmosphere.interior) {
    // With a probe of the lit rooms the flat sky fill is nearly gone: what
    // lights a corner is the lamp-lit stone around it.
    return { main: 0, ambient: (probe ? 0.02 : 0.05) * atmosphere.ambient * k, hemi: (probe ? 0.16 : 0.55) * atmosphere.ambient * k, fill: 0, fill2: 0, rim: 0, bounce: 0,
      environment: probe ? 1.15 : 0.6 * atmosphere.ambient, exposure: atmosphere.exposure * k };
  }
  // A probe already holds the sky and the sunlit ground, so the hemisphere
  // steps back and the sun steps forward: shade keeps colour, light keeps form.
  return {
    main: preset.main.intensity * atmosphere.sun * (probe ? 1.5 : 1) * weatherDim * sun * k,
    ambient: 0.02 * atmosphere.ambient * weatherDim * k,
    hemi: preset.hemisphere.intensity * (probe ? 0.55 : 0.7) * atmosphere.ambient * sky * k,
    fill: 0, fill2: 0, rim: 0, bounce: 0,
    environment: (probe ? (night ? 0.6 : 1.1) * atmosphere.ambient : (night ? 0.3 : 0.75) * atmosphere.ambient) * sky,
    // Exposed for the sunlit ground, as a clear day is: set for the shade, the lit grass went pale and the sky white.
    exposure: (night ? 1.05 : 1) * (probe ? 0.9 : 1) * atmosphere.exposure * (1 - .18 * clear) * k,
  };
}

/** The first atmosphere declared anywhere under a level root. */
export function findAtmosphere(root) {
  let found = null;
  root?.traverse?.(node => { if (found == null && node.userData?.atmosphere != null) found = node.userData.atmosphere; });
  return found;
}
