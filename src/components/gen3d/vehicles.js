// Cars that hold up next to a player. A model asked for traffic stacks boxes:
// a slab for the body, a smaller slab for the cabin, four cylinders. It fills a
// table of numbers well and places a vertex badly, so here the numbers are all
// it is asked for. A vehicle is a table of sections measured along its length
// (how wide, how high the deck, the shoulder and the sill), its axles and its
// cabin; the body is skinned through those sections, the arches are cut round
// the tyres, the glass is let into the pillars, the lamps sit in pockets and
// the doors are drawn by the gaps between panels.
//
// Everything is ordinary merged geometry on plain physical materials: it
// exports, and neither renderer needs a shader of its own. Metres, +Y up. The
// nose points along +Z: the game runtime turns an actor with
// rotation.y = atan2(move.x, move.z), so a thing left unturned drives towards
// +Z. Left is +X.
//
// H.vehicle hands it to a model: a word ('taxi', 'pickup', 'bus') or a table.
//
// Triangles, measured: see the note above DETAIL.

import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Which way an unturned vehicle drives. */
export const VEHICLE_FORWARD = '+z';
/** The most a front wheel turns either way, in radians. The arches are cut to clear a tyre at this lock. */
export const STEER_LOCK = .55;

// ── The measured designs ─────────────────────────────────────────────────────
// Metres, measured from the tail. A body row is one station:
//   [z, half-width, deck height on the centre line, shoulder height, sill height, corner round]
// Two rows at one z are a step (the back wall of a cab), and a deck below its
// shoulder is an open bed. An axle is [z, tyre radius, tyre width, half track,
// tyres a side]. The cabin gives the belt line and the roof, where the screen
// and the rear glass meet the body and the roof, how wide a pillar is, how far
// the sides lean in, and where the side windows run. Lamps, grille and plates
// are placed as fractions of the face they sit on, so they follow a table a
// caller supplies. These are drawn from the proportions such vehicles have,
// not copied from any one of them.

const PAINTS = [0xb9bdc3, 0x17191c, 0xe8e9eb, 0x7c1519, 0x1c3353, 0x55626b, 0x2c4a3a, 0x8a8f96];
const WORK_PAINTS = [0xe8e9eb, 0xd9dcdf, 0x1c3353, 0xa9792b];

const KINDS = {
  hatchback: {
    length: 4.05, lean: .035, tuck: .045, round: .075, ledge: .04, aspect: .55, wheels: 'alloy', seats: 2, bumper: 'paint', boot: 'hatch', paints: PAINTS,
    stations: [[0, .66, .98, .9, .3], [.08, .8, 1.02, .93, .27], [.3, .86, 1.03, .95, .24], [.72, .875, 1.01, .95, .21], [1.5, .88, .97, .95, .2], [2.3, .88, .97, .95, .2], [2.8, .875, .98, .94, .2],
      [3.28, .865, .9, .86, .21], [3.75, .83, .81, .77, .22], [3.97, .74, .755, .71, .235], [4.05, .6, .71, .67, .25]],
    axles: [[.72, .31, .205, .735], [3.28, .31, .205, .735]],
    cabin: { belt: .95, roof: 1.46, screenBase: 2.82, screenTop: 2.15, rearTop: .55, rearBase: .12, pillar: .085, tumble: .16, glass: [[.5, 1.08], [1.17, 1.98], [2.07, 2.82]] },
    doors: [[1.13], [2.025], [2.86]], head: [.5, .65, .89, .32], tail: [.6, .65, .91, .16], grille: [.43, .52, .78], plates: [.26, .38], mirror: [.07, .1, .062],
  },
  sedan: {
    length: 4.7, lean: .035, tuck: .045, round: .075, ledge: .04, aspect: .5, wheels: 'alloy', seats: 2, bumper: 'paint', boot: 'lid', paints: PAINTS,
    stations: [[0, .64, .9, .85, .3], [.1, .79, .96, .89, .27], [.35, .87, 1, .92, .24], [1.05, .905, 1.02, .94, .21], [1.7, .91, 1, .94, .2], [2.6, .91, .96, .94, .2], [3.3, .905, .97, .93, .2],
      [3.83, .895, .88, .84, .21], [4.35, .86, .8, .76, .22], [4.6, .78, .745, .7, .235], [4.7, .62, .7, .66, .25]],
    axles: [[1.05, .33, .225, .755], [3.83, .33, .225, .755]],
    cabin: { belt: .94, roof: 1.44, screenBase: 3.3, screenTop: 2.55, rearTop: 1.55, rearBase: .88, pillar: .09, tumble: .17, glass: [[1.56, 2.37], [2.47, 3.3]] },
    doors: [[1.5], [2.42], [3.3]], head: [.48, .64, .89, .34], tail: [.44, .67, .9, .2], grille: [.43, .49, .82], plates: [.27, .45], mirror: [.07, .1, .062],
  },
  coupe: {
    length: 4.45, lean: .045, tuck: .05, round: .08, ledge: .05, aspect: .36, wheels: 'alloy', seats: 1, bumper: 'paint', boot: 'lid', paints: [0x9c1218, 0x17191c, 0xd8a312, 0xe8e9eb, 0x1c3353, 0x6d7278],
    stations: [[0, .66, .8, .74, .3], [.1, .82, .86, .79, .27], [.4, .9, .91, .84, .23], [.95, .93, .93, .87, .19], [1.7, .915, .9, .87, .18], [2.4, .905, .88, .86, .18], [2.95, .915, .9, .86, .18],
      [3.57, .925, .86, .83, .19], [4.1, .89, .74, .7, .21], [4.36, .78, .65, .61, .23], [4.45, .62, .59, .56, .25]],
    axles: [[.95, .34, .255, .765], [3.57, .34, .245, .77]],
    cabin: { belt: .87, roof: 1.3, screenBase: 2.98, screenTop: 2.28, rearTop: 1.58, rearBase: .52, pillar: .085, tumble: .19, glass: [[1.15, 1.72], [1.81, 2.98]] },
    doors: [[1.76], [2.98]], head: [.5, .65, .88, .36], tail: [.23, .64, .84, .22], grille: [.48, .18, .42], plates: [.65, .32], mirror: [.06, .095, .055],
  },
  suv: {
    length: 4.65, lean: .03, tuck: .04, round: .07, ledge: .035, aspect: .6, wheels: 'alloy', seats: 2, bumper: 'trim', cladding: true, boot: 'hatch', paints: PAINTS,
    stations: [[0, .74, 1.14, 1.05, .4], [.08, .86, 1.17, 1.08, .36], [.3, .92, 1.17, 1.1, .32], [.98, .945, 1.15, 1.1, .28], [1.8, .95, 1.12, 1.1, .27], [2.6, .95, 1.12, 1.1, .27], [3.2, .945, 1.13, 1.09, .27],
      [3.73, .94, 1.08, 1.04, .28], [4.25, .91, 1.03, .99, .31], [4.55, .84, .99, .94, .35], [4.65, .71, .94, .9, .4]],
    axles: [[.98, .37, .235, .795], [3.73, .37, .235, .795]],
    cabin: { belt: 1.1, roof: 1.7, screenBase: 3.22, screenTop: 2.62, rearTop: .42, rearBase: .1, pillar: .1, tumble: .15, glass: [[.44, 1.36], [1.46, 2.31], [2.41, 3.22]] },
    doors: [[1.44], [2.36], [3.27]], head: [.48, .67, .89, .3], tail: [.68, .65, .92, .16], grille: [.46, .41, .85], plates: [.22, .43], mirror: [.08, .11, .075],
  },
  pickup: {
    length: 5.35, lean: .025, tuck: .04, round: .06, ledge: .035, aspect: .68, wheels: 'alloy', seats: 2, bumper: 'trim', cladding: true, boot: 'gate', paints: PAINTS,
    stations: [[0, .9, 1.3, 1.28, .5], [.07, .945, 1.31, 1.29, .46], [.07, .945, .86, 1.29, .46], [1.2, .96, .86, 1.3, .38], [1.95, .96, .86, 1.3, .37], [1.95, .96, 1.32, 1.3, .37], [2.8, .96, 1.32, 1.3, .36],
      [3.9, .955, 1.33, 1.29, .36], [4.45, .95, 1.28, 1.24, .37], [4.95, .93, 1.23, 1.19, .4], [5.25, .87, 1.19, 1.14, .45], [5.35, .75, 1.13, 1.09, .5]],
    axles: [[1.2, .39, .255, .8], [4.45, .39, .255, .8]],
    cabin: { belt: 1.3, roof: 1.82, screenBase: 3.92, screenTop: 3.4, rearTop: 2.07, rearBase: 2, pillar: .1, tumble: .12, glass: [[2.14, 2.93], [3.03, 3.92]] },
    doors: [[2.04], [2.98], [3.93]], head: [.53, .68, .9, .26], tail: [.82, .6, .93, .06], grille: [.5, .38, .87], plates: [.19, .2], mirror: [.08, .115, .08],
  },
  van: {
    length: 5.4, lean: .008, tuck: .02, round: .04, ledge: .012, aspect: .62, wheels: 'steel', seats: 1, bumper: 'trim', boot: 'doors', paints: WORK_PAINTS,
    stations: [[0, .93, 1.24, 1.22, .4], [.06, .98, 1.25, 1.23, .37], [.3, 1, 1.25, 1.23, .33], [1.05, 1, 1.25, 1.23, .31], [3, 1, 1.25, 1.23, .3], [4.2, .995, 1.25, 1.22, .3], [4.55, .98, 1.22, 1.17, .31],
      [4.95, .95, 1.1, 1.05, .33], [5.25, .88, 1, .95, .37], [5.4, .74, .92, .88, .43]],
    axles: [[1.05, .35, .215, .86], [4.45, .35, .215, .86]],
    cabin: { belt: 1.23, roof: 2.3, screenBase: 4.58, screenTop: 3.98, rearTop: .1, rearBase: .04, pillar: .1, tumble: .09, glass: [[3.02, 3.98], [4.07, 4.58]] },
    doors: [[1.7, 2.08], [2.9, 2.08], [4.03]], head: [.54, .63, .92, .22], tail: [.88, .48, .93, .05], grille: [.49, .35, .76], plates: [.14, .26], mirror: [.3, .085, .13],
  },
  truck: {
    length: 7.2, lean: .006, tuck: .02, round: .07, ledge: .012, aspect: .78, wheels: 'steel', seats: 1, bumper: 'trim', boot: 'doors', handles: false, paints: WORK_PAINTS,
    stations: [[0, 1.18, 3.26, 3.24, 1.07, .03], [.05, 1.2, 3.28, 3.25, 1.05, .03], [5.3, 1.2, 3.28, 3.25, 1.05, .03], [5.35, 1.18, 3.26, 3.24, 1.07, .03], [5.35, .45, 1.02, .98, .62, .03], [5.45, .45, 1.02, .98, .62, .03],
      [5.45, 1.08, 1.5, 1.45, .5, .07], [6.15, 1.1, 1.5, 1.45, .48, .07], [6.95, 1.1, 1.5, 1.42, .48, .07], [7.14, 1.07, 1.42, 1.36, .5, .07], [7.2, 1, 1.36, 1.3, .54, .07]],
    axles: [[1.75, .42, .25, .93, 2], [6.15, .42, .25, .96]],
    cabin: { belt: 1.45, roof: 2.42, screenBase: 7.13, screenTop: 6.86, rearTop: 5.53, rearBase: 5.47, pillar: .09, tumble: .06, glass: [[5.98, 6.9]] },
    doors: [[5.92], [6.92]], head: [.62, .15, .32, .08], tail: [.76, .014, .07, .04], grille: [.55, .44, .8], plates: [.1, .03], mirror: [.35, .09, .17],
  },
  bus: {
    length: 11.5, lean: .004, tuck: .015, round: .03, ledge: .01, aspect: .7, wheels: 'steel', seats: 9, bumper: 'trim', boot: null, handles: false, paints: [0xc2311f, 0x1f5fa8, 0xe8e9eb, 0xe2a400, 0x2f7d4f],
    stations: [[0, 1.16, 1.22, 1.2, .42], [.06, 1.24, 1.22, 1.2, .38], [.25, 1.275, 1.22, 1.2, .34], [2.95, 1.275, 1.22, 1.2, .33], [8.85, 1.275, 1.22, 1.2, .33], [11.25, 1.275, 1.22, 1.2, .34], [11.44, 1.24, 1.22, 1.2, .38],
      [11.5, 1.14, 1.22, 1.2, .42]],
    axles: [[2.95, .48, .28, 1.07, 2], [8.85, .48, .28, 1.11]],
    cabin: { belt: 1.2, roof: 3.05, screenBase: 11.47, screenTop: 11.22, rearTop: .13, rearBase: .05, pillar: .11, tumble: .05, glassTop: 2.42,
      glass: [[.55, 1.6], [1.71, 2.76], [2.87, 3.92], [4.03, 5.14], [5.3, 5.8], [5.9, 6.4], [6.56, 7.61], [7.72, 8.77], [8.88, 9.54], [9.7, 10.2], [10.3, 10.8]] },
    doors: [[5.25, 2.5], [5.85, 2.5], [6.45, 2.5], [9.65, 2.5], [10.25, 2.5], [10.85, 2.5]], head: [.68, .25, .48, .07], tail: [.85, .35, .85, .05], grille: null, plates: [.12, .2], mirror: [.9, .09, .17],
  },
};

/** The kinds a vehicle comes in. */
export const VEHICLE_KINDS = Object.freeze(Object.keys(KINDS));

// What people call them. A word that is itself a kind wins over one that only suggests it: a "city bus" is a bus.
const CALLED = {
  hatchback: 'compact city mini supermini estate wagon runabout', sedan: 'car saloon taxi cab police limo limousine automobile auto', coupe: 'sports sport racing race racer supercar roadster muscle convertible gt',
  suv: 'jeep 4x4 crossover offroad offroader landrover', pickup: 'ute', van: 'minivan minibus delivery ambulance camper courier', truck: 'lorry hgv firetruck fire box', bus: 'coach schoolbus school shuttle',
};
// The colour a word brings when none is asked for.
const LIVERY = { taxi: 0xf2c230, cab: 0xf2c230, school: 0xf2b632, schoolbus: 0xf2b632, fire: 0xb5121b, firetruck: 0xb5121b, ambulance: 0xf4f4f2, police: 0xf2f2f2 };
const tokens = word => String(word ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const edits = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) { const kept = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1)); last = kept; }
  }
  return row[b.length];
};

/** The kind a word means: 'taxi' is a sedan, 'lorry' a truck, a misspelling the nearest; anything else is a sedan. Never throws. */
export function vehicleKind(word) {
  const said = tokens(word), named = said.find(token => token in KINDS);
  if (named) return named;
  for (const token of said) for (const kind of VEHICLE_KINDS) if (CALLED[kind].split(' ').includes(token)) return kind;
  let best = 'sedan', least = 3;
  for (const token of said) for (const kind of VEHICLE_KINDS) for (const known of [kind, ...CALLED[kind].split(' ')]) {
    const away = edits(token, known);
    if (away < least && known.length > 3) { least = away; best = kind; }
  }
  return best;
}

// ── Reading a table ──────────────────────────────────────────────────────────

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const need = (ok, message) => { if (!ok) throw Error(message); };
const STATION = ['z', 'halfWidth', 'deck', 'shoulder', 'sill', 'round'], AXLE = ['z', 'radius', 'width', 'halfTrack', 'twin'], CABIN = ['belt', 'roof', 'screenBase', 'screenTop', 'rearTop', 'rearBase', 'pillar'];
// Rows as arrays or as named measurements; the first `least` of them must be given.
function table(rows, keys, least, label) {
  need(Array.isArray(rows) && rows.length >= 1 && rows.length <= 64, `Vehicle ${label}s must be a table of rows`);
  return rows.map((entry, index) => {
    const values = (Array.isArray(entry) ? entry.slice(0, keys.length) : keys.map(key => entry?.[key])).filter((value, at) => at < least || value != null);
    need(values.length >= least && values.every(Number.isFinite), `Vehicle ${label} ${index + 1} needs finite numbers for ${keys.slice(0, least).join(', ')}`);
    return values;
  });
}

/**
 * A curve through measured stations that never bulges between them: a cubic
 * Hermite spline whose tangent at each inner station is the harmonic mean of
 * the slopes either side of it, and flat where the measurements turn. A
 * straight run stays straight and a step stays a step, so a body drawn through
 * a table is never wider or taller than the table says. `xs` must increase.
 * Returns a function of x, held at the end values outside the table.
 */
export function monotoneCubic(xs, ys) {
  const n = xs?.length;
  need(n >= 1 && ys?.length === n && [...xs, ...ys].every(Number.isFinite), 'A curve needs one finite value for each station');
  for (let i = 1; i < n; i++) need(xs[i] > xs[i - 1], 'Station positions must increase');
  if (n === 1) return () => ys[0];
  const gap = [], slope = [], lean = new Array(n);
  for (let i = 0; i < n - 1; i++) { gap.push(xs[i + 1] - xs[i]); slope.push((ys[i + 1] - ys[i]) / gap[i]); }
  for (let i = 1; i < n - 1; i++) lean[i] = slope[i - 1] * slope[i] > 0 ? 2 * slope[i - 1] * slope[i] / (slope[i - 1] + slope[i]) : 0;
  // An end leans so its span is a parabola into its neighbour: between half and one and a half times the chord, where a cubic cannot overshoot.
  lean[0] = n === 2 ? slope[0] : (3 * slope[0] - lean[1]) / 2;
  lean[n - 1] = n === 2 ? slope[0] : (3 * slope[n - 2] - lean[n - 2]) / 2;
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    for (let high = n - 1; high - i > 1;) { const mid = (i + high) >> 1; if (xs[mid] <= x) i = mid; else high = mid; }
    const t = (x - xs[i]) / gap[i], t2 = t * t, t3 = t2 * t;
    return ys[i] * (2 * t3 - 3 * t2 + 1) + gap[i] * lean[i] * (t3 - 2 * t2 + t) + ys[i + 1] * (3 * t2 - 2 * t3) + gap[i] * lean[i + 1] * (t3 - t2);
  };
}

// How far from its axle a tyre reaches when it is turned to full lock: the opening is cut to clear that.
function lockReach(radius, width) {
  const a = radius * Math.cos(STEER_LOCK), b = width / 2 * Math.sin(STEER_LOCK), c = Math.min(1, a * b / Math.max(radius * radius - a * a, 1e-9));
  return Math.sqrt(radius * radius * (1 - c * c) + (a * c + b) ** 2);
}

// The design as it is built: the caller's table or the kind's own, stretched to the length asked for and centred on the
// origin. `scale` is what the finished geometry is multiplied by when the length asked for is far from the table's.
function resolve(options) {
  const kind = vehicleKind(options.kind), base = KINDS[kind], own = options.stations !== undefined;
  const rows = own ? table(options.stations, STATION, 5, 'station') : base.stations;
  need(rows.length >= 2, 'A vehicle needs at least two stations');
  rows.forEach(([z, halfWidth, deck, shoulder, sill, round], i) => {
    need(halfWidth > 0 && sill >= 0 && shoulder > sill && deck > sill && !(round <= 0), `Vehicle station ${i + 1}: the half-width must be positive and the deck and shoulder above the sill`);
    need(!i || z >= rows[i - 1][0], `Vehicle station ${i + 1} is behind the one before it: list stations from the tail to the nose`);
    need(i < 2 || z > rows[i - 2][0], `Vehicle station ${i + 1}: only two stations may share one position`);
  });
  const from = rows[0][0], to = rows[rows.length - 1][0];
  need(to > from && rows[1][0] > from && rows[rows.length - 2][0] < to, 'Vehicle stations must run from the tail to a nose further on');
  // What the caller did not measure is the kind's own, carried onto the caller's length.
  const carry = z => own ? from + z * (to - from) / base.length : z;
  const wheels = options.axles !== undefined ? table(options.axles, AXLE, 4, 'axle') : base.axles.map(([z, ...rest]) => [carry(z), ...rest]);
  need(wheels.length >= 2, 'A vehicle needs at least two axles');
  const given = options.cabin, cabin = { ...base.cabin };
  if (given === undefined) {
    for (const key of CABIN.slice(2, 6)) cabin[key] = carry(cabin[key]);
    cabin.glass = cabin.glass.map(span => span.map(carry));
    // On a caller's own body the kind's cabin stands on that body's shoulder, as tall as it was.
    if (own) { const belt = sampler({ stations: rows, round: base.round }).at((cabin.rearTop + cabin.screenTop) / 2).shoulder; cabin.roof += belt - cabin.belt; if (cabin.glassTop) cabin.glassTop += belt - cabin.belt; cabin.belt = belt; }
  }
  else {
    need(given && typeof given === 'object', 'Vehicle cabin must be [belt, roof, screenBase, screenTop, rearTop, rearBase, pillar] or those by name');
    table([given], CABIN, 7, 'cabin')[0].forEach((value, i) => { cabin[CABIN[i]] = value; });
    if (Number.isFinite(given.tumble)) cabin.tumble = given.tumble;
    const post = (cabin.rearTop + cabin.screenTop) / 2;
    cabin.glass = Array.isArray(given.glass) ? table(given.glass, ['from', 'to'], 2, 'window') : [[cabin.rearBase, post - cabin.pillar / 2], [post + cabin.pillar / 2, cabin.screenBase]];
    delete cabin.glassTop;
  }
  need(cabin.roof > cabin.belt && cabin.pillar > 0 && cabin.tumble >= 0, 'Vehicle cabin: the roof must be above the belt line and the pillar width positive');
  need(cabin.rearBase >= from && cabin.rearBase < cabin.rearTop && cabin.rearTop <= cabin.screenTop && cabin.screenTop < cabin.screenBase && cabin.screenBase <= to,
    'Vehicle cabin: from the tail, the rear glass meets the body, then the roof, then the screen meets the roof, then the body');
  const natural = to - from, length = options.length ?? (own ? natural : base.length);
  need(Number.isFinite(length) && length > 0, 'Vehicle length must be a positive number of metres');
  // A little longer or shorter is the same car stretched; far from its own length it is the same car larger or smaller.
  const ratio = length / natural, stretch = clamp(ratio, .85, 1.2), centre = (from + to) / 2, along = z => (z - centre) * stretch;
  const design = {
    ...base, kind, length, scale: ratio / stretch,
    stations: rows.map(([z, ...rest]) => [along(z), ...rest]),
    cabin: { ...cabin, ...Object.fromEntries(CABIN.slice(2, 6).map(key => [key, along(cabin[key])])), glass: cabin.glass.map(span => span.map(along)) },
    doors: base.doors.map(([z, top]) => top ? [along(carry(z)), top] : [along(carry(z))]),
  };
  const body = sampler(design);
  design.axles = wheels.map(([z, radius, width, halfTrack, twin = 1], i) => {
    need(radius > 0 && width > 0 && halfTrack > 0 && z > from && z < to, `Vehicle axle ${i + 1} needs a positive tyre radius, tyre width and half track, between the tail and the nose`);
    need(halfTrack + width / 2 <= body.at(along(z)).halfWidth + 1e-6, `Vehicle axle ${i + 1}: the tyres stand outside the body; narrow the half track or widen the station`);
    return { z: along(z), radius, width, halfTrack, twin: twin >= 2 ? 2 : 1, opening: radius + Math.max(.045, lockReach(radius, width) - radius + .025) };
  }).sort((a, b) => a.z - b.z);
  return design;
}

const scaled = (design, by) => ({
  ...design, scale: 1, lean: design.lean * by, tuck: design.tuck * by, round: design.round * by, ledge: design.ledge * by,
  stations: design.stations.map(row => row.map(value => value * by)),
  axles: design.axles.map(axle => ({ ...axle, z: axle.z * by, radius: axle.radius * by, width: axle.width * by, halfTrack: axle.halfTrack * by, opening: axle.opening * by })),
  cabin: { ...design.cabin, ...Object.fromEntries(CABIN.map(key => [key, design.cabin[key] * by])), tumble: design.cabin.tumble * by, glass: design.cabin.glass.map(span => span.map(z => z * by)) },
  doors: design.doors.map(row => row.map(value => value * by)),
});

/**
 * The measured design a set of options comes to, in metres about the origin
 * with the nose towards +Z: `stations`, `axles` and `cabin` as plain data.
 * This is what `vehicle` builds and what `vehicleSection` reads.
 */
export function vehicleDesign(options = {}) {
  const design = resolve(typeof options === 'string' ? { kind: options } : options ?? {});
  return scaled(design, design.scale);
}

// The stations of a design as curves, a run for each stretch between steps.
const samplers = new WeakMap();
function sampler(design) {
  let made = samplers.get(design);
  if (made) return made;
  const spans = [];
  for (let i = 1, from = 0; i <= design.stations.length; i++) {
    if (i < design.stations.length && design.stations[i][0] !== design.stations[i - 1][0]) continue;
    const rows = design.stations.slice(from, i), zs = rows.map(row => row[0]), curves = [1, 2, 3, 4, 5].map(column => monotoneCubic(zs, rows.map(row => row[column] ?? design.round)));
    const at = z => ({ halfWidth: curves[0](z), deck: curves[1](z), shoulder: curves[2](z), sill: curves[3](z), round: curves[4](z) }), mid = at((zs[0] + zs[zs.length - 1]) / 2);
    spans.push({ from: zs[0], to: zs[zs.length - 1], zs, at, open: mid.deck < mid.shoulder - .05 });
    from = i;
  }
  made = { spans, at: z => (spans.find(span => z <= span.to) ?? spans[spans.length - 1]).at(z) };
  samplers.set(design, made);
  return made;
}

/**
 * The body's cross-section at station `z` of a design from `vehicleDesign`:
 * { halfWidth, deck, shoulder, sill, round, wheelOpening }. `wheelOpening` is
 * the height the wheel arch reaches there, a circle of the tyre's radius plus
 * its clearance about each axle, and 0 where the lower edge is the sill.
 */
export function vehicleSection(design, z) {
  need(Array.isArray(design?.stations) && Array.isArray(design?.axles) && Number.isFinite(z), 'vehicleSection needs a design from vehicleDesign and a finite station');
  let wheelOpening = 0;
  for (const axle of design.axles) if (Math.abs(z - axle.z) < axle.opening) wheelOpening = Math.max(wheelOpening, axle.radius + Math.sqrt(axle.opening ** 2 - (z - axle.z) ** 2));
  return { ...sampler(design).at(z), wheelOpening };
}

// ── Triangles ────────────────────────────────────────────────────────────────
// A corner is six numbers: where it is and which way the smooth surface faces
// there. A triangle is three corners in a flat list. Surfaces are skinned, cut
// and pushed about in this form, so a cut edge keeps the facing of the surface
// it was cut from, and are joined into indexed geometry at the end.

const corner = (list, i) => [list[i], list[i + 1], list[i + 2], list[i + 3], list[i + 4], list[i + 5]];
const append = (to, from) => { for (let i = 0; i < from.length; i++) to.push(from[i]); return to; };

// Adds a triangle, wound to face the way its corners say. One too thin to see, or with an edge short enough to close up when corners are joined, is left out.
function tri(out, a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], wx = c[0] - b[0], wy = c[1] - b[1], wz = c[2] - b[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, least = Math.min(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz);
  const most = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz);
  if (!(least > 6.25e-8) || !(nx * nx + ny * ny + nz * nz > 4e-10 * most)) return;
  if (nx * (a[3] + b[3] + c[3]) + ny * (a[4] + b[4] + c[4]) + nz * (a[5] + b[5] + c[5]) < 0) out.push(...a, ...c, ...b); else out.push(...a, ...b, ...c);
}
const quad = (out, a, b, c, d) => { tri(out, a, b, c); tri(out, a, c, d); };

// Where an edge crosses a plane. The two ends are taken in a fixed order, so two triangles sharing the edge are cut at the very same point.
function crossing(a, b, da, db) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) { if (a[i] > b[i]) [a, b, da, db] = [b, a, db, da]; break; }
  const t = da / (da - db), made = [0, 1, 2, 3, 4, 5].map(i => a[i] + (b[i] - a[i]) * t), length = Math.hypot(made[3], made[4], made[5]) || 1;
  made[3] /= length; made[4] /= length; made[5] /= length;
  return made;
}

/**
 * Cuts a convex region out of a surface. `planes` are [nx, ny, nz, d] with the
 * region where n·p <= d for all of them. What lies inside is taken out of
 * `tris` (unless `keep`) and returned with `rim`, the cut edges that run round
 * it in the order the surface is wound.
 */
function carve(tris, planes, keep = false) {
  const inside = [], rim = [], spare = [], EPS = 1e-9, off = (p, list, i) => p[0] * list[i] + p[1] * list[i + 1] + p[2] * list[i + 2] - p[3];
  for (let i = tris.length - 18; i >= 0; i -= 18) {
    if (planes.some(p => off(p, tris, i) > EPS && off(p, tris, i + 6) > EPS && off(p, tris, i + 12) > EPS)) continue;
    let shape = [corner(tris, i), corner(tris, i + 6), corner(tris, i + 12)];
    if (!keep) { const last = tris.length - 18; if (i !== last) for (let j = 0; j < 18; j++) tris[i + j] = tris[last + j]; tris.length = last; }
    for (const p of planes) {
      const away = shape.map(v => off(p, v, 0));
      if (away.every(d => d <= EPS)) continue;
      const within = [], beyond = [];
      shape.forEach((a, k) => {
        const next = (k + 1) % shape.length, da = away[k], db = away[next];
        if (da <= EPS) within.push(a);
        if (da >= -EPS) beyond.push(a);
        if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS)) { const cut = crossing(a, shape[next], da, db); within.push(cut); beyond.push(cut); }
      });
      if (!keep) for (let k = 1; k + 1 < beyond.length; k++) tri(spare, beyond[0], beyond[k], beyond[k + 1]);
      shape = within;
      if (shape.length < 3) break;
    }
    if (shape.length < 3) continue;
    for (let k = 1; k + 1 < shape.length; k++) tri(inside, shape[0], shape[k], shape[k + 1]);
    shape.forEach((a, k) => { const b = shape[(k + 1) % shape.length]; if (planes.some(p => Math.abs(off(p, a, 0)) < 1e-7 && Math.abs(off(p, b, 0)) < 1e-7)) rim.push([a, b]); });
  }
  append(tris, spare);
  return { inside, rim };
}

/**
 * Sets a carved patch `face` metres into the body and walls its edge from
 * `foot` to there: a pocket when the face is the deeper (a pane in its
 * surround, a lamp housing, a shut line), a block standing on a pocket's floor
 * when it is the shallower. `way` is the direction it is pushed, or its own
 * facing reversed. Returns { floor, walls }.
 */
function sunk(patch, rim, face, foot = 0, way = null) {
  const moved = (v, by) => way ? [v[0] + way[0] * by, v[1] + way[1] * by, v[2] + way[2] * by, v[3], v[4], v[5]] : [v[0] - v[3] * by, v[1] - v[4] * by, v[2] - v[5] * by, v[3], v[4], v[5]];
  const floor = [], walls = [];
  for (let i = 0; i < patch.length; i += 18) tri(floor, moved(corner(patch, i), face), moved(corner(patch, i + 6), face), moved(corner(patch, i + 12), face));
  for (const [a, b] of rim) {
    // A wall faces across the cut: into a pocket, out from a block.
    const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m = way ?? [-(a[3] + b[3]), -(a[4] + b[4]), -(a[5] + b[5])];
    const w = [t[1] * m[2] - t[2] * m[1], t[2] * m[0] - t[0] * m[2], t[0] * m[1] - t[1] * m[0]], length = Math.hypot(...w) * (face < foot ? -1 : 1);
    if (!length) continue;
    const at = (v, by) => { const p = moved(v, by); return [p[0], p[1], p[2], w[0] / length, w[1] / length, w[2] / length]; };
    quad(walls, at(a, foot), at(b, foot), at(b, face), at(a, face));
  }
  return { floor, walls };
}

// The other side of the car: the same triangles across the centre line.
function mirrored(tris) {
  const out = tris.slice();
  for (let i = 0; i < tris.length; i += 18) for (const j of [0, 12, 6]) out.push(-tris[i + j], tris[i + j + 1], tris[i + j + 2], -tris[i + j + 3], tris[i + j + 4], tris[i + j + 5]);
  return out;
}

// Takes a ready-made shape (a box, a tube, an extrusion) into a list of triangles, facing inwards if asked.
function take(out, shape, inward = false) {
  const flat = shape.index ? shape.toNonIndexed() : shape, p = flat.attributes.position, n = flat.attributes.normal, s = inward ? -1 : 1;
  for (let i = 0; i + 2 < p.count; i += 3) tri(out, ...[i, i + 1, i + 2].map(j => [p.getX(j), p.getY(j), p.getZ(j), n.getX(j) * s, n.getY(j) * s, n.getZ(j) * s]));
  shape.dispose();
  if (flat !== shape) flat.dispose();
  return out;
}
const box = (out, w, h, d, x, y, z) => take(out, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
// A bar of `wide` by `deep` from one point to another, its depth towards `up`.
function bar(out, from, to, wide, deep, up = [0, 1, 0]) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), run = b.clone().sub(a), z = run.clone().normalize(), x = new THREE.Vector3(...up).cross(z).normalize(), y = z.clone().cross(x);
  return take(out, new THREE.BoxGeometry(wide, deep, run.length()).applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.add(b).multiplyScalar(.5))));
}

// A lathe about the X axis: turns a run of [along the axle, out from it] points, each facing across its own run, so separate runs meet at a crease.
function lathe(out, run, steps) {
  const facing = run.map((p, i) => { const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(a[1] - b[1]) / length, (b[0] - a[0]) / length]; });
  let before = null;
  for (let k = 0; k <= steps; k++) {
    const angle = Math.PI * 2 * k / steps, c = Math.cos(angle), s = Math.sin(angle), row = run.map((p, i) => [p[0], p[1] * c, p[1] * s, facing[i][0], facing[i][1] * c, facing[i][1] * s]);
    if (before) for (let i = 0; i + 1 < run.length; i++) quad(out, before[i], row[i], row[i + 1], before[i + 1]);
    before = row;
  }
  return out;
}

// Triangles as geometry, corners that agree joined. Several lists become one geometry with a group each, for a mesh with a material each.
function solid(lists, scale) {
  const count = lists.reduce((sum, list) => sum + list.length, 0) / 6, position = new Float32Array(count * 3), normal = new Float32Array(count * 3), loose = new THREE.BufferGeometry();
  let at = 0;
  lists.forEach((list, index) => {
    if (lists.length > 1) loose.addGroup(at, list.length / 6, index);
    for (let i = 0; i < list.length; i += 6, at++) { position.set([list[i], list[i + 1], list[i + 2]], at * 3); normal.set([list[i + 3], list[i + 4], list[i + 5]], at * 3); }
  });
  loose.setAttribute('position', new THREE.BufferAttribute(position, 3));
  loose.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  const made = mergeVertices(loose, 1e-4);
  loose.dispose();
  if (scale !== 1) made.scale(scale, scale, scale);
  made.computeBoundingBox(); made.computeBoundingSphere();
  return made;
}

// ── Sections ─────────────────────────────────────────────────────────────────

/**
 * The half section of a body or a cabin as runs a point can be asked from,
 * anticlockwise from the centre line underneath: `under` out to the sill,
 * `side` up to the shoulder, `corner` round it, `deck` in to the centre line.
 * The side swells to its full width at the waist, tucks in under it and leans
 * in above. An open bed has, for its deck, a `rail`, an `inner` wall and a
 * `floor`. Each run takes 0..1 and gives [x, y].
 */
function profile(sec) {
  const { halfWidth: w, sill, shoulder, deck, tuck = 0, lean = 0, waist = .42, straight = false, open = false } = sec, rise = shoulder - sill;
  const sideX = y => { const t = (y - sill) / rise, s = (t - waist) / (1 - waist); return t < waist ? w - tuck * ((waist - t) / waist) ** 2 : w - lean * (straight ? s : s * s); };
  const top = sideX(shoulder), r = Math.max(.004, Math.min(sec.round * (open ? .4 : 1), rise * .45, top * .35)), a = [sideX(shoulder - r), shoulder - r];
  const slope = (sideX(shoulder - r + 1e-4) - sideX(shoulder - r - 1e-4)) / 2e-4, edge = sideX(sill);
  const bend = (b, c) => t => [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  const runs = { under: t => [edge * t, sill], side: t => { const y = sill + (shoulder - r - sill) * t; return [sideX(y), y]; } };
  if (open) {
    const b = [top - r, shoulder], inner = top - Math.max(r * 1.5, .07);
    Object.assign(runs, { corner: bend(b, [a[0] + slope * r, shoulder]), rail: t => [b[0] + (inner - b[0]) * t, shoulder], inner: t => [inner, shoulder + (deck - shoulder) * t], floor: t => [inner * (1 - t), deck] });
    return { runs, sideX, top, inner };
  }
  const crown = x => shoulder + (deck - shoulder) * (1 - (x / top) ** 2), bx = top - r, b = [bx, crown(bx)], fall = -2 * (deck - shoulder) * bx / (top * top);
  // The round is drawn inside the corner where the side's own line meets the deck's, so it leaves both without a kink.
  const reach = (b[1] - a[1] + fall * (a[0] - b[0])) / (1 - fall * slope);
  Object.assign(runs, { corner: bend(b, reach > 0 ? [a[0] + slope * reach, a[1] + reach] : [a[0], b[1]]), deck: t => { const x = bx * (1 - t); return [x, crown(x)]; } });
  return { runs, sideX, top, bx, crown };
}

/**
 * Skins one run of the section from station to station. Each corner faces the
 * way the smooth surface does: across the section from the run's own
 * direction, along the car from how the section changes there. A station at a
 * rounded end is turned towards the end by `turn`. `inward` faces it inside.
 */
function skin(out, rings, run, count, inward = false) {
  let before = null;
  for (const ring of rings) {
    const at = ring.shape.runs[run], row = [];
    for (let j = 0; j <= count; j++) {
      const t = j / count, [x, y] = at(t), [ax, ay] = at(Math.max(0, t - 1e-3)), [bx, by] = at(Math.min(1, t + 1e-3)), [fx, fy] = ring.fore.runs[run](t), [kx, ky] = ring.back.runs[run](t);
      const flat = Math.hypot(by - ay, ax - bx) || 1, nx = (by - ay) / flat, ny = (ax - bx) / flat;
      const along = -(nx * (fx - kx) + ny * (fy - ky)) / ring.span, flatness = Math.hypot(nx, ny, along) || 1, [c, s] = ring.turn ?? [1, 0];
      const n = [nx / flatness * c, ny / flatness * c, along / flatness * c + s], length = (Math.hypot(...n) || 1) * (inward ? -1 : 1);
      row.push([x, y, ring.z, n[0] / length, n[1] / length, n[2] / length]);
    }
    if (before) for (let j = 0; j < count; j++) quad(out, before[j], row[j], row[j + 1], before[j + 1]);
    before = row;
  }
}

// The stations a skin needs: one is left out when the surface runs straight through it, to within `slack`, so a long plain side is not cut into slices.
function needed(zs, measure, slack) {
  const kept = [zs[0]], values = zs.map(measure);
  for (let i = 1, from = 0; i + 1 < zs.length; i++) {
    let straight = true;
    for (let j = from + 1; straight && j <= i; j++) { const t = (zs[j] - zs[from]) / (zs[i + 1] - zs[from]); straight = values[j].every((value, k) => Math.abs(value - values[from][k] - (values[i + 1][k] - values[from][k]) * t) <= slack); }
    if (!straight) { kept.push(zs[i]); from = i; }
  }
  kept.push(zs[zs.length - 1]);
  return kept;
}

// Closes a station with a flat face, facing along the car.
function cap(out, ring, runs, counts, facing) {
  const outline = [];
  for (const run of runs) for (let j = 0; j <= counts[run]; j++) {
    const [x, y] = ring.shape.runs[run](j / counts[run]), last = outline[outline.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 1e-5) outline.push(new THREE.Vector2(x, y));
  }
  for (const face of THREE.ShapeUtils.triangulateShape(outline, [])) tri(out, ...face.map(i => [outline[i].x, outline[i].y, ring.z, 0, 0, facing]));
}

// ── Detail ───────────────────────────────────────────────────────────────────
// How finely each tier is drawn. `step` is the spacing of stations as a share
// of the length; the other counts are segments. Triangles, measured over the
// eight kinds and two dozen seeds of each (fewest to most):
//   near  41,064 (van) to 50,840 (bus)
//   mid    9,368 (truck) to 13,546 (bus)
//   far    1,752 (truck) to 2,392 (bus)
const DETAIL = {
  near: { step: 1 / 80, least: 2, under: 1, side: 10, corner: 5, deck: 8, rail: 1, inner: 2, floor: 2, fillet: 4, arch: 28, wheel: 48, flank: 5, shoulder: 4, grooves: 3, groove: .003, slack: .0004, pocket: true, cabin: true, fine: true },
  mid: { step: 1 / 32, least: 1, under: 1, side: 4, corner: 2, deck: 4, rail: 1, inner: 1, floor: 1, fillet: 2, arch: 14, wheel: 20, flank: 3, shoulder: 2, grooves: 0, groove: .004, slack: .0015, pocket: true, cabin: true },
  far: { step: 1 / 16, least: 1, under: 1, side: 2, corner: 1, deck: 2, rail: 1, inner: 1, floor: 1, fillet: 1, arch: 8, wheel: 12, slack: .003 },
};
const TIERS = { near: 'near full high close hero', mid: 'mid medium middle', far: 'far low lod distant background' };
const LIGHTS = { off: [0, 0], on: [8, 2.5], brake: [8, 10] };

// ── The shell ────────────────────────────────────────────────────────────────

const HALVES = ['paint', 'pan', 'liner', 'gap', 'trim', 'grille', 'seal', 'windscreen', 'sideGlass', 'rearGlass', 'cabin', 'headLens', 'headHousing', 'headEmitter', 'tailLens', 'tailHousing', 'tailEmitter', 'mirrors', 'mirrorGlass', 'handles'];

/**
 * Everything of a vehicle but its wheels and plates, as lists of triangles by
 * what they are made of. One side is built and the other mirrored from it.
 * Also returns where things ended up, for what is hung on afterwards.
 */
function shell(design, tier) {
  const { cabin, axles } = design, body = sampler(design), spans = body.spans, tail = spans[0].from, nose = spans[spans.length - 1].to, step = (nose - tail) * tier.step;
  const half = Object.fromEntries(HALVES.map(name => [name, []])), whole = { seats: [], wipers: [], exhaust: [], chassis: [] };
  const shape = (sec, open = false) => profile({ ...sec, tuck: design.tuck, lean: design.lean, open });
  // Where the outer skin is at a height, on the side or round the shoulder.
  const skinX = (z, y) => {
    const made = shape(body.at(z));
    if (y <= made.runs.corner(0)[1]) return made.sideX(y);
    let low = 0, high = 1;
    for (let i = 0; i < 20; i++) { const t = (low + high) / 2; if (made.runs.corner(t)[1] < y) low = t; else high = t; }
    return made.runs.corner((low + high) / 2)[0];
  };

  // The body: each stretch between steps is skinned through its stations and closed at both ends; the two ends of the car are rounded over.
  spans.forEach((span, index) => {
    const ring = (z, inset = 0, turn = null) => {
      const a = Math.max(span.from, z - .01), b = Math.min(span.to, z + .01), sec = span.at(z);
      const drawn = inset ? { ...sec, halfWidth: sec.halfWidth - inset, shoulder: sec.shoulder - inset, sill: sec.sill + inset, deck: span.open ? sec.deck : sec.deck - inset } : sec;
      return { z, shape: shape(drawn, span.open), back: shape(span.at(a), span.open), fore: shape(span.at(b), span.open), span: b - a, turn };
    };
    const round = (z, room) => { const sec = span.at(z); return Math.min(.045, (sec.shoulder - sec.sill) * .3, sec.halfWidth * .2, room * .6); };
    const rear = index ? 0 : round(span.from, span.zs[1] - span.from), front = index < spans.length - 1 ? 0 : round(span.to, span.to - span.zs[span.zs.length - 2]);
    const zs = [span.from + rear];
    span.zs.forEach((z, i) => {
      if (!i) return;
      const from = span.zs[i - 1], pieces = Math.max(tier.least, Math.ceil((z - from) / step));
      for (let k = 1; k <= pieces; k++) { const at = from + (z - from) * k / pieces; if (at > span.from + rear + 1e-6 && at < span.to - front - 1e-6) zs.push(at); }
    });
    zs.push(span.to - front);
    const rings = [];
    for (let k = 0; rear && k < tier.fillet; k++) { const angle = Math.PI / 2 * (1 - k / tier.fillet); rings.push(ring(span.from + rear * (1 - Math.sin(angle)), rear * (1 - Math.cos(angle)), [Math.cos(angle), -Math.sin(angle)])); }
    for (const z of needed(zs, z => Object.values(span.at(z)), tier.slack)) rings.push(ring(z));
    for (let k = 1; front && k <= tier.fillet; k++) { const angle = Math.PI / 2 * k / tier.fillet; rings.push(ring(span.to - front * (1 - Math.sin(angle)), front * (1 - Math.cos(angle)), [Math.cos(angle), Math.sin(angle)])); }
    const runs = span.open ? ['side', 'corner', 'rail', 'inner', 'floor'] : ['side', 'corner', 'deck'];
    for (const run of runs) skin(half.paint, rings, run, tier[run]);
    skin(half.pan, rings, 'under', tier.under);
    cap(half.paint, rings[0], ['under', ...runs], tier, -1);
    cap(half.paint, rings[rings.length - 1], ['under', ...runs], tier, 1);
  });

  // The arches: a round opening about each axle, cut from the lower edge up, with a wheelhouse behind it so nothing shows through.
  const steered = axles[axles.length - 1], bare = [], houses = [];
  for (const axle of axles) {
    if (body.at(axle.z).sill > axle.radius + axle.opening * .85) { bare.push(axle); continue; }
    const swing = axle === steered ? axle.radius * Math.sin(STEER_LOCK) + axle.width / 2 * Math.cos(STEER_LOCK) : axle.width * (axle.twin - .5) + (axle.twin - 1) * .035;
    const inner = Math.max(.1, axle.halfTrack - swing - .035), n = tier.arch, planes = [[-1, 0, 0, -inner]];
    houses.push({ z: axle.z, y: axle.radius, reach: axle.opening, inner });
    for (let k = 0; k <= n; k++) { const a = Math.PI * k / n; planes.push([0, Math.sin(a), Math.cos(a), axle.radius * Math.sin(a) + axle.z * Math.cos(a) + axle.opening]); }
    carve(half.paint, planes); carve(half.pan, planes);
    // The opening's own outline, corner for corner, carried in to the wheelhouse wall.
    const reach = axle.opening / Math.cos(Math.PI / (2 * n)), outline = [[axle.z + axle.opening, -Infinity]];
    for (let k = 0; k < n; k++) { const a = Math.PI * (k + .5) / n; outline.push([axle.z + reach * Math.cos(a), axle.radius + reach * Math.sin(a)]); }
    outline.push([axle.z - axle.opening, -Infinity]);
    const edge = outline.map(([z, y], i) => {
      const floor = body.at(z).sill, at = Math.max(y, floor), leg = i === 0 ? -1 : i === outline.length - 1 ? 1 : 0, away = Math.hypot(axle.radius - at, axle.z - z) || 1;
      return { z, y: at, floor, x: skinX(z, at), n: leg ? [0, 0, leg] : [0, (axle.radius - at) / away, (axle.z - z) / away] };
    });
    for (let i = 0; i + 1 < edge.length; i++) {
      const a = edge[i], b = edge[i + 1];
      quad(half.liner, [a.x, a.y, a.z, ...a.n], [inner, a.y, a.z, ...a.n], [inner, b.y, b.z, ...b.n], [b.x, b.y, b.z, ...b.n]);
      quad(half.liner, [inner, a.y, a.z, 1, 0, 0], [inner, a.floor, a.z, 1, 0, 0], [inner, b.floor, b.z, 1, 0, 0], [inner, b.y, b.z, 1, 0, 0]);
    }
  }

  // The cabin sits on the shoulders: its roofline runs up the screen, along the roof and down the rear glass, rounded where they meet.
  const rise = cabin.roof - cabin.belt, soft = Math.min(.07, rise * .2), middle = (cabin.rearTop + cabin.screenTop) / 2, reach = (cabin.screenTop - cabin.rearTop) / 2 + .4;
  const blend = (a, b) => { const h = Math.max(soft - Math.abs(a - b), 0) / soft; return Math.min(a, b) - h * h * soft / 4; };
  const roofline = z => blend(blend(cabin.belt + rise * (cabin.screenBase - z) / (cabin.screenBase - cabin.screenTop), cabin.roof - .02 * ((z - middle) / reach) ** 2), cabin.belt + rise * (z - cabin.rearBase) / (cabin.rearTop - cabin.rearBase));
  const pillar = Math.min(cabin.pillar * .65, rise * .3), floor = z => body.at(z).sill + .12;
  // The cabin's section at a station, `thin` metres inside its skin; `lined` takes it down to the floor for the inside of the cabin.
  const cabinAt = (z, thin = 0, lined = false) => {
    const under = body.at(z), base = lined ? floor(z) : Math.min(cabin.belt, under.shoulder - under.round * .4) - .05, top = roofline(z) - thin, rail = top - Math.min(.03, (top - base) * .3);
    return { halfWidth: shape(under).top - design.ledge - thin, sill: base, shoulder: rail, deck: top, round: Math.min(pillar, (rail - base) * .4), tuck: 0, lean: cabin.tumble * clamp((rail - cabin.belt) / rise, 0, 1),
      waist: clamp((cabin.belt - base) / (rail - base), 0, .98), straight: true };
  };
  const stands = z => roofline(z) - (Math.min(cabin.belt, body.at(z).shoulder - body.at(z).round * .4) - .05) > .03;
  let cabFrom = cabin.rearTop, cabTo = cabin.screenTop;
  while (cabFrom - .005 > tail + .01 && stands(cabFrom - .005)) cabFrom -= .005;
  while (cabTo + .005 < nose - .01 && stands(cabTo + .005)) cabTo += .005;
  const cabinRings = (from, to, thin, lined) => {
    const count = Math.max(6, Math.ceil((to - from) / (step * (lined ? 2 : .8)))), measure = z => { const sec = cabinAt(z, thin, lined); return [sec.halfWidth, sec.sill, sec.shoulder, sec.deck, sec.lean, sec.round]; };
    return needed(Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count), measure, tier.slack).map(z => {
      const a = Math.max(from, z - .01), b = Math.min(to, z + .01);
      return { z, shape: profile(cabinAt(z, thin, lined)), back: profile(cabinAt(a, thin, lined)), fore: profile(cabinAt(b, thin, lined)), span: b - a, turn: null };
    });
  };
  const counts = { under: 1, side: Math.max(2, Math.round(tier.side * .6)), corner: tier.corner, deck: tier.deck }, frame = [], outer = cabinRings(cabFrom, cabTo, 0, false);
  for (const run of ['side', 'corner', 'deck']) skin(frame, outer, run, counts[run]);
  cap(frame, outer[0], ['under', 'side', 'corner', 'deck'], counts, -1);
  cap(frame, outer[outer.length - 1], ['under', 'side', 'corner', 'deck'], counts, 1);

  // Glass is let into the frame: a pane is cut out of it, set back, and its edge walled, which is what gives a pillar its thickness.
  const glaze = (planes, name) => {
    const { inside, rim } = carve(frame, planes);
    if (!tier.pocket) return append(half[name], inside);
    const { floor: pane, walls } = sunk(inside, rim, .012);
    append(half[name], pane); append(half.seal, walls);
  };
  // The screen and the rear glass each lie on a slope from the body up to the roof.
  const slope = (base, top) => { const run = top - base, length = Math.hypot(run, rise), uy = rise / length, uz = run / length; return { base, length, uy, uz, ny: Math.abs(uz), nz: -Math.sign(uz) * uy }; };
  const below = pillar + soft * .25 + .062;
  const pane = (base, top, name) => {
    const s = slope(base, top), low = Math.max(.05, (body.at(base).deck - cabin.belt + .04) / s.uy), high = s.length - soft * 1.6 - .03;
    if (high - low < .12) return null;
    const edge = at => { const z = base + s.uz * at; return [profile(cabinAt(z)).bx - .012, cabin.belt + s.uy * at, z]; }, a = edge(low), b = edge(high), e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    // The pane's side edge follows the pillar, which leans in as it rises.
    let m = [e[1] * s.nz - e[2] * s.ny, -e[0] * s.nz, e[0] * s.ny];
    const length = Math.hypot(...m) * Math.sign(m[0] || 1);
    m = m.map(value => value / length);
    const on = s.ny * cabin.belt + s.nz * base;
    glaze([[0, -s.uy, -s.uz, -(s.uy * a[1] + s.uz * a[2])], [0, s.uy, s.uz, s.uy * b[1] + s.uz * b[2]], [...m, m[0] * a[0] + m[1] * a[1] + m[2] * a[2]], [0, s.ny, s.nz, on + .15], [0, -s.ny, -s.nz, -on + .15]], name);
    return { ...s, low, high };
  };
  const screen = pane(cabin.screenBase, cabin.screenTop, 'windscreen');
  pane(cabin.rearBase, cabin.rearTop, 'rearGlass');
  // A side window is bounded by the belt, the roof rail, its own pillars, and the two slopes a pillar's width in.
  const under = ({ base, ny, nz }) => [0, ny, nz, ny * (cabin.belt - below) + nz * base];
  for (const [from, to] of cabin.glass) glaze([[0, 0, -1, -from], [0, 0, 1, to], [0, -1, 0, -(cabin.belt + .03)], [0, 1, 0, Math.min(cabin.roof - below, cabin.glassTop ?? Infinity)],
    under(slope(cabin.screenBase, cabin.screenTop)), under(slope(cabin.rearBase, cabin.rearTop)), [-1, 0, 0, -.2]], 'sideGlass');

  if (tier.cabin) {
    // Under the cabin the deck is opened, piece by piece and only as far out as the cabin stands clear above it, so the inside is a room and not a painted slab, and no opening shows beside the foot of the screen.
    const from = cabFrom + .05, to = cabTo - .05, count = Math.max(4, Math.ceil((to - from) / .12));
    const covered = z => {
      const sec = cabinAt(z), made = profile(sec), over = body.at(z).deck + .025;
      if (made.crown(0) < over) return 0;
      if (made.crown(made.bx) >= over) return sec.shoulder >= over ? sec.halfWidth - .015 : made.bx;
      let within = 0, beyond = made.bx;
      for (let i = 0; i < 20; i++) { const x = (within + beyond) / 2; if (made.crown(x) >= over) within = x; else beyond = x; }
      return within;
    };
    // Along the doors the opening runs straight, and one long piece there costs far fewer triangles than many short ones.
    const reach = new Map(Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count).map(z => [z, covered(z)]));
    const ends = needed([...reach.keys()], z => [reach.get(z)], .004);
    for (let i = 0; i + 1 < ends.length; i++) {
      const a = ends[i], b = ends[i + 1], xa = reach.get(a), xb = reach.get(b), length = Math.hypot(b - a, xb - xa);
      if (xa + xb < .05) continue;
      const low = Math.min(body.at(a).shoulder - body.at(a).round, body.at(b).shoulder - body.at(b).round) - .03;
      carve(half.paint, [[0, 0, -1, -a], [0, 0, 1, b], [(b - a) / length, 0, (xa - xb) / length, ((b - a) * xa - (xb - xa) * a) / length], [0, -1, 0, -low]]);
    }
    // The room itself: the cabin's own shape a wall's thickness in, facing inwards, down to a floor.
    const lining = cabinRings(from, to, .03, true), coarse = { under: 1, side: 2, corner: Math.max(1, counts.corner >> 1), deck: Math.max(2, counts.deck >> 1) };
    for (const run of ['under', 'side', 'corner', 'deck']) skin(half.cabin, lining, run, coarse[run], true);
    cap(half.cabin, lining[0], ['under', 'side', 'corner', 'deck'], coarse, 1);
    cap(half.cabin, lining[lining.length - 1], ['under', 'side', 'corner', 'deck'], coarse, -1);
  }

  // Lamps. Each is a patch of the body's own surface kept as the lens, a dark housing let in behind it, and an element standing in the housing that lights.
  const face = end => { const sec = body.at(end), dir = end === nose ? 1 : -1; return { sec, dir, up: f => sec.sill + (sec.deck - sec.sill) * f }; };
  const lamp = (end, [x, low, high, wrap], name) => {
    const { sec, dir, up } = face(end), planes = [[-1, 0, 0, -sec.halfWidth * x], [0, -1, 0, -up(low)], [0, 1, 0, up(high)], [0, 0, -dir, -dir * (end - dir * wrap)]];
    const { inside, rim } = carve(half.paint, planes), centre = [0, 0, 0];
    let area = 0;
    for (let i = 0; i < inside.length; i += 18) {
      const a = corner(inside, i), b = corner(inside, i + 6), c = corner(inside, i + 12), size = Math.hypot((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      area += size;
      for (let j = 0; j < 3; j++) centre[j] += (a[j] + b[j] + c[j]) / 3 * size;
    }
    if (!area) return null;
    if (!tier.pocket) append(half[`${name}Emitter`], inside);
    else {
      // The lens sits a few millimetres in, so the lamp is outlined; behind it the housing; in the housing one element, or two side by side or one over the other.
      const way = [-.33, 0, -.944 * dir], lens = sunk(inside, rim, .004), housing = sunk(inside, rim, .05, 0, way), within = planes.map(p => [p[0], p[1], p[2], p[3] - .02]);
      const wide = sec.halfWidth * (1 - x) + wrap * .5, tall = up(high) - up(low), split = wide > tall ? [1, 0, 0, sec.halfWidth * (x + (1 - x) * .55)] : [0, 1, 0, up((low + high) / 2)];
      const units = tier.fine ? [[...within, [...split.slice(0, 3), split[3] - .012]], [...within, [...split.slice(0, 3).map(value => -value), -split[3] - .012]]] : [within];
      append(half[`${name}Lens`], lens.floor);
      append(append(append(half[`${name}Housing`], lens.walls), housing.floor), housing.walls);
      for (const unit of units) { const element = carve(inside.slice(), unit, true), block = sunk(element.inside, element.rim, .028, .05, way); append(append(half[`${name}Emitter`], block.floor), block.walls); }
    }
    return centre.map(value => value / area);
  };
  const head = lamp(nose, design.head, 'head'), rear = lamp(tail, design.tail, 'tail');

  // The grille: an opening in the nose with slats across it, each a band of the nose's own surface set back.
  if (design.grille) {
    const { sec, up } = face(nose), [x, low, high] = design.grille, bands = tier.fine ? Math.max(3, Math.round((up(high) - up(low)) / .028)) : 1, bounds = [[1, 0, 0, sec.halfWidth * x], [0, 0, -1, -(nose - .3)]];
    for (let i = 0; i < bands; i++) {
      const { inside, rim } = carve(half.paint, [...bounds, [0, -1, 0, -(up(low) + (up(high) - up(low)) * i / bands)], [0, 1, 0, up(low) + (up(high) - up(low)) * (i + 1) / bands]]);
      if (!tier.pocket) { append(half.grille, inside); continue; }
      const { floor: slat, walls } = sunk(inside, rim, i % 2 ? .012 : .035);
      append(append(half.grille, slat), walls);
    }
  }

  // Bumpers: unpainted ones stand a little proud of the body; painted ones are the body, marked off by a shut line, over a dark valance.
  const grooves = [], bumperTop = ({ sec, up }) => Math.min(up(design.bumper === 'trim' ? .34 : .4), sec.sill + .24);
  for (const end of [tail, nose]) {
    const { sec, dir } = face(end), axle = dir > 0 ? steered : axles[0], back = [0, 0, -dir, -dir * (end - dir * Math.min(Math.abs(end - axle.z), .6))], top = bumperTop(face(end));
    // A body carried high above its wheels has no bumper of its own: a bar hangs under it.
    if (sec.sill > axle.radius * 2) continue;
    if (design.bumper === 'trim') {
      const { inside, rim } = carve(half.paint, [back, [0, 1, 0, top]]);
      if (!tier.pocket) { append(half.trim, inside); continue; }
      const proud = sunk(inside, rim, -.008);
      append(append(half.trim, proud.floor), proud.walls);
    } else {
      append(half.trim, carve(half.paint, [back, [0, 1, 0, sec.sill + .075]]).inside);
      grooves.push([back, [0, 1, 0, top + tier.groove], [0, -1, 0, -(top - tier.groove)]]);
    }
  }
  if (design.cladding) append(half.trim, carve(half.paint, [[0, 1, 0, body.at(0).sill + .09]]).inside);

  append(half.paint, frame);

  // Shut lines: where two panels meet there is a gap, a few millimetres wide and deep, that follows the surface it is cut in.
  if (tier.groove) {
    const g = tier.groove, line = (axis, at) => { const n = [0, 0, 0]; n[axis] = 1; return [[...n, at + g], [...n.map(value => -value), -(at - g)]]; }, side = [-1, 0, 0, -.3];
    const beltAt = z => body.at(z).shoulder - body.at(z).round * .5;
    for (const [z, top] of design.doors) grooves.push([...line(2, z), side, [0, 1, 0, top ?? beltAt(z)]]);
    if (design.doors.length > 1) {
      const first = design.doors[0][0], last = design.doors[design.doors.length - 1][0];
      grooves.push([...line(1, body.at((first + last) / 2).sill + .07), side, [0, 0, -1, -first], [0, 0, 1, last]]);
    }
    // The bonnet: along the top of each wing from the screen, and across in front.
    if (nose - cabin.screenBase > .5) {
      const front = nose - Math.max(.2, (nose - steered.z) * .32), across = shape(body.at(front)).bx - .04;
      grooves.push([...line(0, across), [0, 0, -1, -(cabin.screenBase - .1)], [0, 0, 1, front], [0, -1, 0, -body.at(front).shoulder + .02]]);
      grooves.push([...line(2, front), [1, 0, 0, across + g], [0, -1, 0, -body.at(front).shoulder + .02]]);
    }
    // The boot: a lid on a deck, a hatch or a tailgate down the tail, or a pair of doors.
    const end = face(tail), sill = bumperTop(end) + .03;
    if (design.boot === 'lid' && cabin.rearBase - tail > .45) {
      const across = shape(body.at(tail + .25)).bx - .05;
      grooves.push([...line(0, across), [0, 0, 1, cabin.rearBase + .1], [0, -1, 0, -sill]]);
      grooves.push([...line(1, sill), [1, 0, 0, across + g], [0, 0, 1, tail + .2]]);
    } else if (design.boot === 'hatch' || design.boot === 'gate') {
      const across = end.sec.halfWidth * (design.boot === 'gate' ? .78 : .6);
      grooves.push([...line(0, across), [0, 0, 1, tail + .12], [0, -1, 0, -sill], [0, 1, 0, beltAt(tail)]]);
      grooves.push([...line(1, sill), [1, 0, 0, across + g], [0, 0, 1, tail + .12]]);
    } else if (design.boot === 'doors') grooves.push([[1, 0, 0, g], [0, 0, 1, tail + .08], [0, -1, 0, -(end.sec.sill + .1)]]);
    for (const planes of grooves) {
      const { inside, rim } = carve(half.paint, planes);
      if (!tier.fine) { append(half.gap, inside); continue; }
      const gap = sunk(inside, rim, .004);
      append(append(half.gap, gap.floor), gap.walls);
    }
  }

  // A handle on each door, in a dished pocket near its trailing edge.
  if (tier.fine && design.handles !== false) for (let i = 0; i + 1 < design.doors.length; i++) {
    const z = design.doors[i][0] + .14, y = body.at(z).shoulder - body.at(z).round - .06;
    const { inside, rim } = carve(half.paint, [[0, 0, -1, -(z - .085)], [0, 0, 1, z + .085], [0, -1, 0, -(y - .024)], [0, 1, 0, y + .024], [-1, 0, 0, -.3]]), dish = sunk(inside, rim, .012);
    append(append(half.paint, dish.floor), dish.walls);
    take(half.handles, new THREE.CapsuleGeometry(.011, .13, 3, 8).rotateX(Math.PI / 2).translate(skinX(z, y) + .004, y + .006, z));
  }

  // Door mirrors, on a stalk from the foot of the front pillar.
  const lastDoor = design.doors[design.doors.length - 1]?.[0];
  if (tier.pocket && lastDoor !== undefined) {
    const [lift, wide, tall] = design.mirror, z = Math.min(lastDoor - .1, cabin.screenBase - .12), y = cabin.belt + lift, x = cabinAt(z).halfWidth + design.ledge, out = x + .04 + wide;
    // A shell squared off from a dome, closed at the rear, where the glass sits.
    const square = value => Math.sign(value) * Math.abs(value) ** .55, shell = new THREE.SphereGeometry(1, tier.fine ? 12 : 8, tier.fine ? 8 : 6, 0, Math.PI), spot = shell.attributes.position;
    for (let i = 0; i < spot.count; i++) spot.setXYZ(i, out + square(spot.getX(i)) * wide, y + square(spot.getY(i)) * tall, z + spot.getZ(i) * .075);
    shell.computeVertexNormals();
    take(half.mirrors, shell);
    bar(half.mirrors, [x - .03, y - tall * .45, z + .03], [out - wide * .4, y - tall * .35, z + .035], .04, .03);
    const edge = (by, back) => Array.from({ length: 20 }, (_, i) => [out + square(Math.cos(i * Math.PI / 10)) * wide * by, y + square(Math.sin(i * Math.PI / 10)) * tall * by, z - back, 0, 0, -1]);
    for (const [list, by, back] of [[half.mirrors, 1, 0], [half.mirrorGlass, .86, .003]]) { const ring = edge(by, back); for (let i = 1; i + 1 < ring.length; i++) tri(list, ring[0], ring[i], ring[i + 1]); }
  }

  // What shows through the glass: a dashboard, a wheel to steer by, rows of seats.
  if (tier.cabin) {
    const wide = cabinAt(middle).halfWidth - .08, back = Math.min(cabin.belt + .14, cabin.roof - .3), first = cabin.screenTop - .3, room = first - (cabin.rearTop + .2);
    const rows = Math.max(1, Math.min(design.seats, Math.floor(room / .75) + 1)), pitch = rows > 1 ? Math.min(.95, room / (rows - 1)) : 0;
    // A seat over an axle is narrowed to stand between the wheelhouses, or it would show in the arch above the tyre.
    const between = (z, base) => houses.reduce((clear, house) => Math.hypot(Math.max(0, Math.abs(house.z - z - .19) - .245), Math.max(0, base + .23 - house.y)) < house.reach + .02 ? Math.min(clear, house.inner - .02) : clear, Infinity);
    for (let i = 0; i < rows; i++) {
      const z = first - i * pitch, base = floor(z), clear = between(z, base), places = design.seats > 4 ? [-wide * .56, wide * .56] : i ? [0] : [-wide * .5, wide * .5], width = design.seats > 4 ? wide * .8 : i ? wide * 1.9 : wide * .72;
      for (const x of places) {
        const outer = Math.min(Math.abs(x) + width / 2, clear), inner = x ? Math.abs(x) - width / 2 : -outer, span = outer - inner, at = Math.sign(x) * (outer + inner) / 2;
        if (span < .25) continue;
        box(whole.seats, span, .14, .46, at, base + .3, z + .2);
        box(whole.seats, span, back - base - .3, .11, at, (back + base + .3) / 2, z);
        for (const head of !tier.fine ? [] : x ? [at] : [-wide * .5, wide * .5]) box(whole.seats, .24, .16, .09, Math.sign(head) * Math.min(Math.abs(head), outer - .13), back + .11, z + .01);
      }
    }
    // The dashboard stops short of the foot of the screen, where the cabin is still too low to hold it.
    const run = cabin.screenBase - cabin.screenTop, fore = cabin.screenBase - Math.max(.04, run * .12 / rise), aft = cabin.screenTop + .12, sill = cabin.belt + .02;
    if (fore - aft > .05) box(whole.seats, Math.min(cabinAt(fore).halfWidth, cabinAt(aft).halfWidth) * 2 - .1, .3, fore - aft, 0, sill - .15, (fore + aft) / 2);
    take(whole.seats, new THREE.TorusGeometry(.18, .016, tier.fine ? 6 : 4, tier.fine ? 20 : 10).rotateX(-.45).translate(wide * .5, sill - .02, cabin.screenTop + .02));
  }

  // Wipers parked along the foot of the screen.
  if (tier.fine && screen) {
    const on = (x, at, lift) => { const z = screen.base + screen.uz * at; return [x, profile(cabinAt(z)).crown(Math.abs(x)) + screen.ny * lift, z + screen.nz * lift]; }, reach = profile(cabinAt(screen.base + screen.uz * screen.low)).bx;
    // Each is a blade lying along the foot of the screen and an arm reaching to its middle from a pivot below the glass.
    for (const [pivot, from, to] of [[-.05, .04, .66], [-.74, -.66, -.04]]) {
      const up = [0, screen.ny, screen.nz];
      bar(whole.wipers, on(reach * from, screen.low + .035, .014), on(reach * to, screen.low + .075, .014), .008, .016, up);
      bar(whole.wipers, on(reach * pivot, screen.low - .03, .022), on(reach * (from + to) / 2, screen.low + .055, .024), .014, .008, up);
    }
  }

  // An exhaust under the tail, and under a body that stands clear of its wheels the frame and axles that carry it.
  const tip = [-body.at(tail).halfWidth * .55, body.at(tail).sill - .01, tail + .125];
  take(whole.exhaust, new THREE.CylinderGeometry(.03, .03, .24, 16, 1, true).rotateX(Math.PI / 2).translate(...tip));
  take(whole.exhaust, new THREE.CylinderGeometry(.025, .025, .24, 16, 1, true).rotateX(Math.PI / 2).translate(...tip), true);
  take(whole.exhaust, new THREE.RingGeometry(.025, .03, 16).rotateY(Math.PI).translate(tip[0], tip[1], tip[2] - .12));
  for (const axle of bare) {
    const span = spans.find(found => axle.z <= found.to), high = span.at(axle.z).sill, rail = high - .13, reach = axle.width * axle.twin + .06;
    take(whole.chassis, new THREE.CylinderGeometry(.07, .07, axle.halfTrack * 2, 12).rotateZ(Math.PI / 2).translate(0, axle.radius, axle.z));
    for (const x of [-.43, .43]) {
      // Two rails run forward to the cab; the axle hangs from them on a spring.
      box(whole.chassis, .08, .22, span.to - span.from + .25, x, rail, (span.from + span.to) / 2 + .125);
      box(whole.chassis, .07, .05, 1.1, x, axle.radius + .1, axle.z);
      for (const z of [-.5, .5]) box(whole.chassis, .07, rail - .11 - axle.radius - .075, .06, x, (rail - .11 + axle.radius + .075) / 2, axle.z + z);
      box(whole.chassis, reach, high - axle.radius * .55, .015, Math.sign(x) * (axle.halfTrack + axle.width / 2 - reach / 2 + .03), (high + axle.radius * .55) / 2, axle.z - axle.radius - .12);
      if (span === spans[0]) box(whole.chassis, .06, .34, .06, x, high - .17, span.from + .07);
    }
    if (span === spans[0]) box(whole.chassis, span.at(span.from).halfWidth * 1.9, .11, .07, 0, high - .39, span.from + .07);
  }

  const soups = { ...whole };
  for (const name of HALVES) soups[name] = mirrored(half[name]);
  const plate = (end, f) => { const { dir, up } = face(end); return [up(f), end + dir * .001, dir]; }, mirror = point => point && [point, [-point[0], point[1], point[2]]];
  return { soups, lamps: { head: mirror(head) ?? [], tail: mirror(rear) ?? [] }, plates: [plate(nose, design.plates[0]), plate(tail, design.plates[1])] };
}

// ── Wheels ───────────────────────────────────────────────────────────────────

/**
 * One wheel about the X axis with its outer face towards +X, as lists of
 * triangles: the tyre (a sidewall that swells, a rounded shoulder, grooved
 * tread up close), the rim (lips, barrel and a spoked or pierced face), the
 * brake disc on its hub and the caliper that grips it. `spokes` and `dish` are
 * the design a seed picked.
 */
function wheel(axle, design, tier, { spokes, dish }) {
  const r = axle.radius, w = axle.width, half = w / 2, rim = clamp(r - design.aspect * w, r * .45, r * .82), wall = r - rim, steps = tier.wheel, tyre = [], metal = [], disc = [], caliper = [];
  const twin = axle.twin > 1 ? w + .035 : 0;
  if (!tier.pocket) {
    // Far off a wheel is a drum with a pale face.
    lathe(tyre, [[-half - twin, rim * .5], [-half - twin, r]], steps); lathe(tyre, [[-half - twin, r], [half, r]], steps); lathe(tyre, [[half, r], [half, rim]], steps);
    lathe(metal, [[half, rim], [half - .03, rim * .85], [half - .04, 0]], steps); lathe(metal, [[-half - twin, 0], [-half - twin, rim * .5]], steps);
    return { tyre, metal };
  }
  const k = Math.min(wall * .32, w * .22), tread = half * .97 - k;
  const flank = side => {
    const run = [];
    for (let i = 0; i <= tier.flank; i++) { const v = i / tier.flank; run.push([side * half * (v < .45 ? 1 - .14 * ((.45 - v) / .45) ** 2 : 1 - .03 * ((v - .45) / .55) ** 2), rim + v * (wall - k)]); }
    for (let i = 1; i <= tier.shoulder; i++) { const a = Math.PI / 2 * i / tier.shoulder; run.push([side * (tread + k * Math.cos(a)), r - k + k * Math.sin(a)]); }
    return run;
  };
  // Grooves run round the tread; each is its own run, so its edges are sharp.
  const cuts = Array.from({ length: tier.grooves }, (_, i) => ((i + .5) / tier.grooves * 2 - 1) * tread * .8), wide = Math.min(.012, tread * .1), runs = [flank(-1)];
  for (const at of cuts) {
    runs[runs.length - 1].push([at - wide / 2, r]);
    runs.push([[at - wide / 2, r], [at - wide / 2 + .001, r - .007]], [[at - wide / 2 + .001, r - .007], [at + wide / 2 - .001, r - .007]], [[at + wide / 2 - .001, r - .007], [at + wide / 2, r]], [[at + wide / 2, r]]);
  }
  runs[runs.length - 1].push(...flank(1).reverse());
  for (const run of runs) lathe(tyre, run, steps);
  if (twin) append(tyre, tyre.map((value, i) => i % 6 ? value : value - twin));

  // The rim: a lip that holds the bead, turned in to a barrel that runs back to the inner lip.
  const fine = !!tier.fine, lip = fine ? [[w * .43, rim + .002], [w * .455, rim + .012], [w * .472, rim + .009], [w * .474, rim], [w * .468, rim - .01], [w * .445, rim - .018]] : [[w * .43, rim + .002], [w * .47, rim + .01], [w * .47, rim - .01]];
  lathe(metal, [...lip, [w * .4, rim - .022], [-w * .4 - twin, rim - .022], [-w * .46 - twin, rim + .008]], steps);
  // Its face is a plate with windows cut through it, which leaves the spokes, bevelled so their edges catch the light, and dished.
  const edge = rim - .02, arc = (radius, from, to, n) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return new THREE.Vector2(Math.cos(a) * radius, Math.sin(a) * radius); });
  const plate = new THREE.Shape(arc(edge, 0, Math.PI * 2, fine ? 48 : 24).slice(1)), bevel = { bevelEnabled: fine, bevelThickness: .004, bevelSize: .004, bevelOffset: -.004, bevelSegments: 1, curveSegments: 1 };
  const holes = fine ? spokes + 3 : 6;
  if (design.wheels === 'steel') for (let i = 0; i < holes; i++) { const a = Math.PI * 2 * i / holes; plate.holes.push(new THREE.Path(arc(rim * (fine ? .095 : .12), 0, Math.PI * 2, fine ? 10 : 5).slice(1).map(p => p.add(new THREE.Vector2(Math.cos(a) * rim * .64, Math.sin(a) * rim * .64))))); }
  else {
    const bar = rim * (.36 - .022 * spokes), inner = Math.max(rim * .34, bar / (2 * Math.sin(Math.PI / spokes - .08))), far = rim * .86, open = radius => Math.PI / spokes - Math.asin(bar / (2 * radius));
    for (let i = 0; i < spokes; i++) { const a = Math.PI * 2 * (i + .5) / spokes; plate.holes.push(new THREE.Path([...arc(inner, a - open(inner), a + open(inner), fine ? 3 : 1), ...arc(far, a + open(far), a - open(far), fine ? 8 : 3)])); }
  }
  const at = w * .4 - (dish < 0 ? .02 : .006), cast = new THREE.ExtrudeGeometry(plate, { depth: .012, ...bevel }).rotateY(Math.PI / 2).translate(at - .016, 0, 0);
  const spot = cast.attributes.position;
  for (let i = 0; i < spot.count; i++) spot.setX(i, spot.getX(i) + dish * (1 - (Math.hypot(spot.getY(i), spot.getZ(i)) / edge) ** 2));
  cast.deleteAttribute('uv');
  take(metal, toCreasedNormals(cast, .7));
  cast.dispose();
  const hub = at + dish, turned = (radius, length, x, sides = 20) => new THREE.CylinderGeometry(radius, radius, length, sides).rotateZ(-Math.PI / 2).translate(x, 0, 0);
  take(metal, turned(rim * .17, .03, hub - .004, fine ? 20 : 10));
  for (let i = 0; fine && i < 5; i++) take(metal, turned(.014, .02, hub + .004, 6).translate(0, Math.cos(i * Math.PI * .4) * rim * .25, Math.sin(i * Math.PI * .4) * rim * .25));

  // Behind the spokes, the disc on its hub; and gripping the disc, a caliper that stays where it is when the wheel turns.
  const plane = Math.min(at - .07, w * .12), across = rim - .05;
  take(disc, turned(across, .024, plane, fine ? 40 : 16)); take(disc, turned(across * .48, at - plane, (at + plane) / 2 - .01, fine ? 24 : 10)); take(disc, turned(.045, w * .5 + twin, plane - w * .25 - twin / 2, fine ? 12 : 6));
  const grip = new THREE.ExtrudeGeometry(new THREE.Shape([...arc(across + .016, Math.PI - .55, Math.PI + .55, fine ? 8 : 3), ...arc(across * .6, Math.PI + .55, Math.PI - .55, fine ? 6 : 2)]), { depth: .062, ...bevel });
  grip.rotateY(Math.PI / 2).translate(plane - .031, 0, 0).deleteAttribute('uv');
  take(caliper, toCreasedNormals(grip, .7));
  grip.dispose();
  return { tyre, metal, disc, caliper };
}

// ── The vehicle ──────────────────────────────────────────────────────────────

// Shapes are the costly part and depend only on the design, so vehicles of one design share them: a street of taxis is built once.
const SHAPES = new Map();
function shared(key, make) {
  if (!SHAPES.has(key)) { if (SHAPES.size >= 32) SHAPES.delete(SHAPES.keys().next().value); SHAPES.set(key, make()); }
  return SHAPES.get(key);
}
function dice(seed) {
  let state = (Math.floor(Math.abs(seed) * 9973) ^ 0x9e3779b9) >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// The meshes of a shell: name, the lists of triangles it is made from, a material for each, and whether it is solid (glass and lenses cast no shadow).
const PARTS = [['body', ['paint'], ['paint'], true], ['bumpers', ['trim'], ['trim'], true], ['grille', ['grille'], ['trim'], true], ['shut_lines', ['gap'], ['gap'], true], ['wheelhouse', ['liner'], ['liner'], true],
  ['floor_pan', ['pan'], ['liner'], true], ['chassis', ['chassis'], ['liner'], true], ['window_seals', ['seal'], ['rubber'], true], ['interior', ['cabin'], ['cabin'], true], ['seats', ['seats'], ['seats'], true],
  ['windscreen', ['windscreen'], ['glass'], false], ['side_glass', ['sideGlass'], ['glass'], false], ['rear_glass', ['rearGlass'], ['glass'], false], ['head_lamp_housing', ['headHousing'], ['housing'], true],
  ['head_lamp_emitter', ['headEmitter'], ['headLamp'], true], ['head_lamp_lens', ['headLens'], ['lens'], false], ['tail_lamp_housing', ['tailHousing'], ['housing'], true], ['tail_lamp_emitter', ['tailEmitter'], ['tailLamp'], true],
  ['tail_lamp_lens', ['tailLens'], ['redLens'], false], ['door_mirrors', ['mirrors'], ['paint'], true], ['mirror_glass', ['mirrorGlass'], ['chrome'], true], ['door_handles', ['handles'], ['paint'], true],
  ['wipers', ['wipers'], ['rubber'], true], ['exhaust', ['exhaust'], ['chrome'], true]];
// Far off there is one shell, its paint, glass and dark parts as three runs of the same mesh, and the lamps that still say which way it faces.
const FAR_PARTS = [['body', ['paint', 'glazing', 'dark'], ['paint', 'glass', 'liner'], true], ['head_lamp_emitter', ['headEmitter'], ['headLamp'], true], ['tail_lamp_emitter', ['tailEmitter'], ['tailLamp'], true]];
const choice = (said, words, label) => {
  const found = said === undefined ? Object.keys(words)[0] : Object.keys(words).find(key => words[key].split(' ').includes(String(said).toLowerCase()));
  need(found, `Vehicle ${label} must be one of ${Object.keys(words).map(key => `'${key}'`).join(', ')}`);
  return found;
};
const colour = (value, label) => {
  need(value?.isColor || typeof value === 'string' || (Number.isFinite(value) && value >= 0 && value <= 0xffffff), `Vehicle ${label} must be a colour: a hex number, a CSS colour or a THREE.Color`);
  return new THREE.Color(value);
};

/**
 * H.vehicle(options): a vehicle as a Group standing on y = 0 about its own
 * middle, nose towards +Z. `options` is a word for the kind, or:
 *   kind    'hatchback' | 'sedan' | 'coupe' | 'suv' | 'pickup' | 'van' | 'truck' | 'bus', or any word for one
 *   length  metres; each kind has its own
 *   paint, trim  colours
 *   seed    varies the plate, the wheels and the shade of the paint, never the proportions
 *   lights  'off' | 'on' | 'brake'
 *   detail  'near' | 'mid' | 'far'
 *   steer   radians, positive to the left
 *   beams   true to add two spot lights for the head lamps (no lights are made otherwise)
 *   stations, axles, cabin  a measured table of the caller's own, as described above the designs
 * The wheels turn under `wheel_fl`, `wheel_fr`, `wheel_rl` and `wheel_rr`, the
 * front pair inside `steer_fl` and `steer_fr`. `userData.vehicle` gives the
 * measurements; `steer`, `spin` and `setLights` drive it.
 */
export function vehicle(options = {}) {
  if (typeof options === 'string') options = { kind: options };
  need(options && typeof options === 'object' && !Array.isArray(options), 'Vehicle options must be an object, or the kind as a word');
  const detail = choice(options.detail, TIERS, 'detail'), tier = DETAIL[detail], lights = options.lights === true ? 'on' : choice(options.lights || undefined, { off: 'off', on: 'on', brake: 'brake' }, 'lights');
  const seed = options.seed ?? 1, turn = options.steer ?? 0;
  need(Number.isFinite(seed), 'Vehicle seed must be a finite number'); need(Number.isFinite(turn), 'Vehicle steer must be a finite angle in radians');
  const design = resolve(options), scale = design.scale, random = dice(seed), key = JSON.stringify([design.stations, design.axles, design.cabin, design.kind, detail, scale]);
  const built = shared(key, () => {
    const { soups, lamps, plates } = shell(design, tier);
    soups.glazing = [...soups.windscreen, ...soups.sideGlass, ...soups.rearGlass];
    soups.dark = [...soups.trim, ...soups.grille, ...soups.liner, ...soups.pan, ...soups.chassis];
    return { lamps, plates, parts: (tier.pocket ? PARTS : FAR_PARTS).map(([name, lists, ...rest]) => [name, solid(lists.map(id => soups[id]), scale), ...rest]) };
  });

  // What the seed decides: the paint when none was asked for and its exact shade, the wheels, the plate.
  const said = tokens(options.kind).find(token => token in LIVERY), paint = options.paint !== undefined ? colour(options.paint, 'paint') : new THREE.Color(said ? LIVERY[said] : design.paints[Math.floor(random() * design.paints.length)]);
  paint.offsetHSL((random() - .5) * .012, 0, (random() - .5) * .03);
  const look = { spokes: [5, 5, 6, 7, 10][Math.floor(random() * 5)], dish: [.012, -.02, .02][Math.floor(random() * 3)] }, dark = random() < .35, grip = [0xb5121b, 0x26282b, 0xd9a400, 0x8d9296][Math.floor(random() * 4)];
  const material = (name, values, physical = false) => { const made = physical ? new THREE.MeshPhysicalMaterial(values) : new THREE.MeshStandardMaterial(values); made.name = `vehicle_${name}`; return made; };
  const finish = {
    paint: material('paint', { color: paint, metalness: .3, roughness: .45, clearcoat: 1, clearcoatRoughness: .05 }, true),
    trim: material('trim', { color: options.trim !== undefined ? colour(options.trim, 'trim') : 0x17181a, roughness: .62 }),
    gap: material('shut_line', { color: 0x040404, roughness: .9 }),
    liner: material('underbody', { color: 0x0c0c0d, roughness: .95 }),
    rubber: material('rubber', { color: 0x0b0b0c, roughness: .86 }),
    metal: material('wheel_metal', { color: dark && design.wheels === 'alloy' ? 0x2b2d31 : 0xc3c7cc, metalness: 1, roughness: .32 }),
    iron: material('brake_disc', { color: 0x8a8d90, metalness: 1, roughness: .5 }),
    caliper: material('caliper', { color: grip, roughness: .45 }),
    chrome: material('chrome', { color: 0xf2f2f2, metalness: 1, roughness: .06 }, true),
    glass: material('glass', { color: 0x0a0e12, roughness: .04, ior: 1.5, transparent: !!tier.cabin, opacity: tier.cabin ? .8 : 1 }, true),
    lens: material('lamp_lens', { color: 0xffffff, roughness: .05, clearcoat: 1, transparent: true, opacity: .18 }, true),
    redLens: material('tail_lamp_lens', { color: 0xc40f16, roughness: .08, clearcoat: 1, transparent: true, opacity: .5 }, true),
    housing: material('lamp_housing', { color: 0x111214, metalness: .6, roughness: .35 }),
    headLamp: material('head_lamp', { color: 0xe6e9ec, metalness: .9, roughness: .2, emissive: 0xfff1d6, emissiveIntensity: 0 }),
    tailLamp: material('tail_lamp', { color: 0xa30d14, roughness: .3, emissive: 0xff1408, emissiveIntensity: 0 }),
    cabin: material('interior', { color: 0x0c0c0e, roughness: .95 }),
    seats: material('seats', { color: 0x2e2b29, roughness: .9 }),
    plate: material('number_plate', { color: random() < .3 ? 0xe9c530 : 0xf1f1ec, roughness: .5 }),
  };
  finish.headLamp.userData.vehicleLamp = 'head'; finish.tailLamp.userData.vehicleLamp = 'tail';

  const group = new THREE.Group();
  group.name = 'vehicle';
  let triangles = 0;
  const mesh = (parent, name, shape, materials, body = true) => {
    if (!shape.index.count) return null;
    const made = new THREE.Mesh(shape, materials.length > 1 ? materials.map(id => finish[id]) : finish[materials[0]]);
    made.name = name; made.castShadow = body; made.receiveShadow = body;
    triangles += shape.index.count / 3;
    parent.add(made);
    return made;
  };
  for (const [name, shape, materials, body] of built.parts) mesh(group, name, shape, materials, body);

  // Number plates, their characters stamped as bars the seed lays out.
  if (tier.pocket) {
    const blank = [], ink = [];
    for (const [y, z, dir] of built.plates) {
      box(blank, .46, .105, .005, 0, y, z + dir * .0025);
      let x = -.19;
      for (let i = 0; i < 7; i++) { const wide = .03 + random() * .022; if (i !== 3) box(ink, wide, .06, .002, x + wide / 2, y, z + dir * .006); x += wide + .012; }
    }
    mesh(group, 'number_plates', solid([blank, ink], scale), ['plate', 'gap']);
  }

  // Wheels: each turns about its own centre under a named pivot; the front pair hang from pivots that steer.
  const axles = design.axles, wheels = [];
  [...axles.keys()].reverse().forEach(index => {
    const axle = axles[index], where = index === axles.length - 1 ? 'f' : index === 0 ? 'r' : `m${axles.length > 3 ? index : ''}`, parts = shared(JSON.stringify([axle, design.aspect, design.wheels, detail, look, scale]), () => {
      const lists = wheel(axle, design, tier, look);
      return tier.pocket ? { tyre: solid([lists.tyre], scale), rim: solid([lists.metal], scale), brake_disc: solid([lists.disc], scale), caliper: solid([lists.caliper], scale) } : { wheel: solid([lists.tyre, lists.metal], scale) };
    });
    for (const side of [1, -1]) {
      const id = `${where}${side > 0 ? 'l' : 'r'}`, hub = new THREE.Group(), spinner = new THREE.Group(), across = side > 0 ? 0 : Math.PI;
      hub.name = index === axles.length - 1 ? `steer_${id}` : `hub_${id}`; spinner.name = `wheel_${id}`;
      hub.position.set(side * axle.halfTrack * scale, axle.radius * scale, axle.z * scale);
      hub.userData.vehiclePart = index === axles.length - 1 ? 'steer' : 'hub'; spinner.userData.vehiclePart = 'wheel'; spinner.userData.radius = axle.radius * scale;
      hub.add(spinner); group.add(hub);
      if (!tier.pocket) mesh(spinner, 'wheel', parts.wheel, ['rubber', 'metal']).rotation.y = across;
      else {
        mesh(spinner, 'tyre', parts.tyre, ['rubber']).rotation.y = across;
        mesh(spinner, 'rim', parts.rim, ['metal']).rotation.y = across;
        mesh(spinner, 'brake_disc', parts.brake_disc, ['iron']).rotation.y = across;
        // The caliper sits behind the axle at the front and ahead of it at the back, on both sides.
        const sits = index === axles.length - 1 ? Math.PI - .6 : .6;
        mesh(hub, 'caliper', parts.caliper, ['caliper']).rotation.set(side > 0 ? -sits : Math.PI - sits, across, 0);
      }
      wheels.push({ name: spinner.name, radius: axle.radius * scale, width: axle.width * scale, x: side * axle.halfTrack * scale, z: axle.z * scale, steers: index === axles.length - 1 });
    }
  });

  // Head lamp beams, only when asked for: a level may hold dozens of cars.
  if (options.beams) for (const [x, y, z] of built.lamps.head) {
    const beam = new THREE.SpotLight(0xfff1d6, 0, 45 * scale, .5, .6, 2), aim = new THREE.Object3D();
    beam.name = `head_beam_${x > 0 ? 'l' : 'r'}`; beam.position.set(x * scale, y * scale, z * scale); beam.userData.vehicleLamp = 'beam';
    aim.name = `${beam.name}_aim`; aim.position.set(x * scale, 0, (z + 14) * scale);
    beam.target = aim;
    group.add(beam, aim);
  }

  // The measurements are the body's own: mirrors stand outside the width.
  const front = axles[axles.length - 1], back = axles[0], widest = Math.max(...design.stations.map(row => row[1])), highest = Math.max(design.cabin.roof, ...design.stations.map(row => Math.max(row[2], row[3])));
  group.userData.vehicle = {
    kind: design.kind, length: design.length, width: widest * 2 * scale, height: highest * scale, wheelbase: (front.z - back.z) * scale, track: front.halfTrack * 2 * scale, clearance: Math.min(...design.stations.map(row => row[4])) * scale,
    forward: VEHICLE_FORWARD, up: '+y', left: '+x', detail, lights: 'off', steer: 0, seed, triangles, wheels,
    lamps: { head: built.lamps.head.map(point => point.map(value => value * scale)), tail: built.lamps.tail.map(point => point.map(value => value * scale)) },
  };
  // A made thing: the scene upgrade leaves it as it is.
  group.userData.asAuthored = true;
  setLights(group, lights);
  steer(group, turn);
  return group;
}

// Pivots are found by what they are, not by name: a recipe renames what it assembles.
const pivots = (group, kind) => { const found = []; group.traverse(node => { if (node.userData?.vehiclePart === kind) found.push(node); }); return found; };
const measured = group => { need(group?.isObject3D && group.userData?.vehicle, 'Not a vehicle: pass the Group that H.vehicle returned'); return group.userData.vehicle; };

/** Turns the front wheels to `angle` radians, positive to the left, held within the lock the arches clear. Returns the angle set. */
export function steer(group, angle) {
  const state = measured(group);
  need(Number.isFinite(angle), 'Steering angle must be a finite number of radians');
  state.steer = clamp(angle, -STEER_LOCK, STEER_LOCK);
  for (const pivot of pivots(group, 'steer')) pivot.rotation.y = state.steer;
  return state.steer;
}

/** Rolls every wheel on by `distance` metres of travel, forwards when positive: each turns by distance over its own radius. */
export function spin(group, distance) {
  measured(group);
  need(Number.isFinite(distance), 'Distance travelled must be a finite number of metres');
  for (const pivot of pivots(group, 'wheel')) pivot.rotation.x += distance / pivot.userData.radius;
}

/** Sets the lamps: 'off', 'on' (head and tail lamps lit) or 'brake' (tail lamps bright). Only the lamps' elements change, and the beams if the vehicle has them. */
export function setLights(group, state) {
  const vehicleState = measured(group), [head, tail] = LIGHTS[state === true ? 'on' : state || 'off'] ?? [];
  need(head !== undefined, "Vehicle lights must be 'off', 'on' or 'brake'");
  const done = new Set();
  group.traverse(node => {
    if (node.userData?.vehicleLamp === 'beam') { node.intensity = head ? 900 : 0; node.visible = head > 0; }
    for (const material of [].concat(node.material ?? [])) if (material.userData?.vehicleLamp && !done.has(material)) { done.add(material); material.emissiveIntensity = material.userData.vehicleLamp === 'head' ? head : tail; }
  });
  vehicleState.lights = state === true ? 'on' : state || 'off';
  return vehicleState.lights;
}

// Generated code is handed the builder alone, so what drives a vehicle goes with it: H.vehicle.steer(car, angle), .spin(car, metres), .setLights(car, 'on').
Object.assign(vehicle, { steer, spin, setLights, kinds: VEHICLE_KINDS });
