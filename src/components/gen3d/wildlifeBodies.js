// The bodies of what lives in a level (gen3d/wildlife.js). An animal put together from balls and cones is a toy of
// one: what makes a rabbit a rabbit is one skin from its nose over an arched back to its rump, haunches it sits on,
// ears that stand, and a coat that is dark along the back and pale under the chin.
//
// So every body here is skin drawn over a spine. `sweep` takes the outline of an animal as a row of cross-sections
// along a path and closes a smooth skin round them; a head, an ear, a leg, a fin and a wing are each one more. The
// coat is painted into the vertices as the skin is made, by where on the body a point lies: along it, how far up its
// side, on which flank. Nothing needs a shader of its own, so both renderers draw them and an export carries them.
//
// Each shape faces +Z and stands on y = 0 (a fish and a bird are centred on themselves), in metres. A shape is
// { body, parts: [{ name, geometry, hangs, axis }] }: `body` is one merged mesh, and each part is what moves on it
// (legs, a tail, wings, a head that goes down to graze), drawn once for every place it hangs from.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const lerp = (a, b, t) => a + (b - a) * t;
// Rises from 0 at `a` to 1 at `b`, whichever of them is the greater.
const smooth = (a, b, value) => { const u = clamp((value - a) / (b - a)); return u * u * (3 - 2 * u); };
const _tint = new THREE.Color(), _into = new THREE.Color();

/** One colour on the way to another, mixed as light is. Takes numbers or colours and returns a colour of its own. */
export const blend = (from, to, t) => new THREE.Color(from).lerp(_into.set(to), clamp(t));
// A number in [0, 1) that is always the same for the same place: where a spot falls, which scale is dark.
const speck = (x, y = 0, z = 0) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
// The same, changing smoothly from place to place: where a patch of colour lies on a flank.
const lump = (u, v, salt = 0) => {
  const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  return lerp(lerp(speck(iu, iv, salt), speck(iu + 1, iv, salt), su), lerp(speck(iu, iv + 1, salt), speck(iu + 1, iv + 1, salt), su), sv);
};
// A coat in three: along the back, down the flank, under the belly. `s` is how far up the side a point lies.
const coat = (back, flank, belly, s, { high = .7, low = -.65 } = {}) => s >= 0 ? blend(flank, back, smooth(.05, high, s)) : blend(flank, belly, smooth(-.05, low, s));

const whole = ([z, y, w = 0, h = w, d = h, x = 0]) => [z, y, w, h, d, x];
/** A row of cross-sections made into `count` of them, on a curve through the ones given. */
export function eased(stations, count) {
  const knots = stations.map(whole), last = knots.length - 1, out = [];
  for (let i = 0; i < count; i++) {
    const at = i / (count - 1) * last, k = Math.min(last - 1, Math.floor(at)), f = at - k;
    const p0 = knots[Math.max(0, k - 1)], p1 = knots[k], p2 = knots[k + 1], p3 = knots[Math.min(last, k + 2)];
    out.push(p1.map((b, j) => { const a = p0[j], c = p2[j], d = p3[j]; return .5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f); }));
  }
  return out;
}

/**
 * A skin over a spine. `stations` are cross-sections along a path that runs in the plane of the animal's length and
 * height: [z, y, w, h, d, x] is one centred at (x, y, z), `w` wide to each side, `h` high above the path and `d`
 * below it (`d` is `h` and `x` nothing where they are left out). Each stands square to the path, so a neck that
 * rises takes its skin up with it. A station with no size is a point the skin closes on; an end with one is closed
 * flat. `power` 2 is round and more is squarer. `color` is a number or (t, s, c, x, y, z) => colour: `t` how far along
 * the path, `s` from -1 under it to 1 above, `c` from -1 on one flank to 1 on the other.
 */
export function sweep(stations, { sides = 10, color = 0xffffff, power = 2 } = {}) {
  const rows = stations.map(whole), count = rows.length, position = [], colour = [], uv = [], index = [], first = [], single = [];
  const paint = (t, s, c, x, y, z) => { _tint.set(typeof color === 'function' ? color(t, s, c, x, y, z) : color); colour.push(_tint.r, _tint.g, _tint.b); };
  for (let i = 0; i < count; i++) {
    const [z, y, w0, h0, d0, x] = rows[i], w = Math.max(0, w0), h = Math.max(0, h0), d = Math.max(0, d0), before = rows[Math.max(0, i - 1)], after = rows[Math.min(count - 1, i + 1)];
    let tz = after[0] - before[0], ty = after[1] - before[1];
    const far = Math.hypot(tz, ty) || 1, point = Math.max(w, h, d) < 1e-7, t = count > 1 ? i / (count - 1) : 0;
    tz /= far; ty /= far;
    first.push(position.length / 3); single.push(point);
    for (let k = 0; k < (point ? 1 : sides); k++) {
      const a = k / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const across = point ? 0 : w * Math.sign(c) * Math.abs(c) ** (2 / power), up = point ? 0 : (s >= 0 ? h : d) * Math.sign(s) * Math.abs(s) ** (2 / power);
      const px = x + across, py = y + tz * up, pz = z - ty * up;
      position.push(px, py, pz); uv.push(t, k / sides);
      paint(t, point ? 0 : s, point ? 0 : c, px, py, pz);
    }
  }
  for (let i = 0; i < count - 1; i++) {
    const a = first[i], b = first[i + 1];
    if (single[i] && single[i + 1]) continue;
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      if (single[i]) index.push(a, b + n, b + k);
      else if (single[i + 1]) index.push(a + k, a + n, b);
      else index.push(a + k, a + n, b + n, a + k, b + n, b + k);
    }
  }
  // An end that is not a point is closed flat: the sole of a hoof, the root of a wing inside the body.
  const close = (i, front) => {
    if (single[i]) return;
    const [z, y, , , , x] = rows[i], centre = position.length / 3, t = front ? 1 : 0;
    position.push(x, y, z); uv.push(t, 0); paint(t, 0, 0, x, y, z);
    for (let k = 0; k < sides; k++) { const n = (k + 1) % sides; if (front) index.push(first[i] + k, first[i] + n, centre); else index.push(centre, first[i] + n, first[i] + k); }
  };
  close(0, false); close(count - 1, true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Turned about x, then y, then z, and moved: where a part made along its own length goes on the body.
const set = (geometry, { turn = [0, 0, 0], at = [0, 0, 0], scale = null } = {}) => {
  if (scale) geometry.scale(...scale);
  if (turn[0]) geometry.rotateX(turn[0]); if (turn[1]) geometry.rotateY(turn[1]); if (turn[2]) geometry.rotateZ(turn[2]);
  return geometry.translate(...at);
};
// The same part on the other flank. A skin turned inside out is turned back, so it is lit from outside.
function mirrored(geometry) {
  const twin = geometry.clone().scale(-1, 1, 1), index = twin.index.array;
  for (let i = 0; i < index.length; i += 3) { const keep = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = keep; }
  twin.computeVertexNormals();
  return twin;
}
const pair = geometry => [geometry, mirrored(geometry)];
// A rounded lump: an eye, a haunch, a tuft of tail.
const blob = (rx, ry, rz, at, color, { sides = 8, rings = 6 } = {}) => {
  const stations = [];
  for (let j = 0; j <= rings; j++) { const turn = j / rings * Math.PI, r = j === 0 || j === rings ? 0 : Math.sin(turn); stations.push([-Math.cos(turn) * rz, 0, rx * r, ry * r]); }
  return sweep(stations, { sides, color }).translate(...at);
};
const DARK = 0x14110d;
// An eye is a bead of black that catches the light, a little proud of the head.
const eyes = (r, x, y, z, color = DARK) => [blob(r, r, r, [x, y, z], color, { sides: 6, rings: 4 }), blob(r, r, r, [-x, y, z], color, { sides: 6, rings: 4 })];
const join = parts => { const merged = mergeGeometries(parts.flat(Infinity), false); merged.computeBoundingBox(); merged.computeBoundingSphere(); return merged; };

// ── Fish ─────────────────────────────────────────────────────────────────────
// A fish is drawn from where its tail joins it (u = 0) to its nose (u = 1). How deep and how wide it is along the way
// is its plan: a trout is a spindle, a bream a disc, a pike a rod with a long flat head.
const PLANS = {
  spindle: { u: [0, .1, .28, .48, .66, .8, .9, .97, 1], deep: [.36, .5, .82, 1, .95, .78, .52, .26, 0], wide: [.3, .45, .8, 1, 1, .92, .64, .32, 0] },
  plump: { u: [0, .1, .28, .48, .66, .8, .9, .97, 1], deep: [.4, .58, .88, 1, .97, .82, .58, .3, 0], wide: [.34, .52, .86, 1, 1, .94, .7, .36, 0] },
  disc: { u: [0, .07, .22, .44, .64, .8, .9, .97, 1], deep: [.2, .46, .9, 1, .93, .68, .4, .18, 0], wide: [.3, .5, .85, 1, 1, .9, .6, .3, 0] },
  rod: { u: [0, .1, .26, .46, .62, .74, .86, .96, 1], deep: [.5, .72, .95, 1, 1, .9, .6, .34, 0], wide: [.42, .62, .9, 1, 1, .96, .74, .46, 0] },
};
const at = (xs, ys, x) => { let k = 0; while (k < xs.length - 2 && x > xs[k + 1]) k++; return lerp(ys[k], ys[k + 1], clamp((x - xs[k]) / (xs[k + 1] - xs[k]))); };

/**
 * A fish. `long` is from the root of its tail to its nose, `deep` and `wide` half of what it measures at its thickest;
 * `rise` and `sink` say how much of that depth is back and how much belly. `paint(u, s, c)` is its coat, `fin` the
 * colour its fins run to. `dorsal` and `anal` are [from, to, height, peak] along u, `tail` { long, high, fork }: a
 * fork of 0 is a fan and 1 a crescent. The tail and the last of the body are one part, which swings where they join.
 */
export function fishShape({ long = .3, deep = .05, wide = .022, plan = 'spindle', rise = 1.05, sink = .95, paint, fin = 0xdcdcdc, dorsal = [[.36, .66, .6, .7]], anal = [.1, .3, .5, .6], pectoral = .5, pelvic = .35,
  tail = { long: .3, high: 1.1, fork: .5 }, eye = .5, sides = 12 } = {}) {
  const { u, deep: depths, wide: widths } = PLANS[plan], z0 = -.45 * long, zAt = v => z0 + v * long, thin = Math.max(.0018, long * .011);
  const backAt = v => deep * rise * at(u, depths, v), bellyAt = v => deep * sink * at(u, depths, v), halfAt = v => wide * at(u, widths, v);
  const skin = eased(u.map((v, i) => [zAt(v), 0, wide * widths[i], deep * rise * depths[i], deep * sink * depths[i]]), 15);
  const body = [sweep(skin, { sides, color: (t, s, c, x, y, z) => paint(clamp((z - z0) / long), s, c) })];
  // A fin stands along the back or hangs along the belly: a blade as thin as a leaf, tallest at its `peak`.
  const blade = ([from, to, height, peak = .6], under) => {
    const rows = [];
    for (let i = 0; i <= 8; i++) {
      const f = i / 8, v = lerp(from, to, f), tall = i === 0 || i === 8 ? 0 : deep * height * (f < peak ? (f / peak) ** .75 : ((1 - f) / (1 - peak)) ** .6), root = (under ? bellyAt(v) : backAt(v)) * .82;
      rows.push(tall ? [zAt(v), under ? -root : root, thin, under ? thin : tall + root * .2, under ? tall + root * .2 : thin] : [zAt(v), under ? -root : root, 0, 0]);
    }
    return sweep(rows, { sides: 6, color: (t, s) => blend(paint(lerp(from, to, t), under ? -.6 : .9, 0), fin, smooth(.1, .55, Math.abs(s))) });
  };
  for (const one of dorsal) body.push(blade(one, false));
  if (anal) body.push(blade(anal, true));
  // A paddle: the fins at its sides, held out and back.
  const paddle = (size, v, down, out, sweepBack) => {
    const reach = deep * 1.9 * size, broad = deep * .75 * size;
    const made = sweep([[0, 0, thin * 1.3, broad * .35], [reach * .35, 0, thin, broad * .8], [reach * .75, 0, thin * .8, broad], [reach, 0, 0, 0]], { sides: 6, color: t => blend(paint(v, -.3, 1), fin, smooth(0, .5, t)) });
    return pair(set(made, { turn: [0, Math.PI - sweepBack, 0], at: [0, 0, 0] }).rotateZ(-out).translate(halfAt(v) * .85, -bellyAt(v) * down, zAt(v)));
  };
  if (pectoral) body.push(paddle(pectoral, .76, .35, .9, .7));
  if (pelvic) body.push(paddle(pelvic, .56, .85, .45, .5));
  if (eye) { const r = deep * .16 * eye + long * .012; body.push(eyes(r * 1.25, halfAt(.87) * .84, backAt(.87) * .34, zAt(.87), 0xe9dfb8), eyes(r * .8, halfAt(.87) * .84 + r * .62, backAt(.87) * .34, zAt(.875))); }
  // What swings: the last of the body, narrowing to the root of the tail, and the tail fin on it.
  const stem = long * .13, root = [wide * widths[0] * .55, deep * rise * depths[0] * .6, deep * sink * depths[0] * .6], span = long * tail.long, high = deep * tail.high;
  const flesh = sweep(eased([[-stem, 0, ...root], [-stem * .45, 0, wide * widths[0] * .8, backAt(0) * .82, bellyAt(0) * .82], [0, 0, wide * widths[0] * .97, backAt(0) * .97, bellyAt(0) * .97], [long * .05, 0, halfAt(.05) * .9, backAt(.05) * .9, bellyAt(.05) * .9]], 6), { sides, color: (t, s, c) => paint(0, s, c) });
  const tip = t => blend(paint(0, 0, 1), fin, smooth(.75, .2, t)), swung = [flesh];
  if (tail.fork < .15) swung.push(sweep([[-stem - span, 0, thin * .6, high * .78], [-stem - span * .82, 0, thin, high], [-stem - span * .45, 0, thin, high * .72], [-stem - span * .08, 0, thin * 1.4, root[1] * 1.1], [-stem * .7, 0, root[0] * .7, root[1] * .8]], { sides: 6, color: tip }));
  else for (const side of [1, -1]) {
    // Two lobes, each a blade from its tip to the root of the tail.
    const lift = high * (.55 + .45 * tail.fork), chord = high * (.62 - .28 * tail.fork);
    swung.push(sweep([[-stem - span, side * lift, 0, 0], [-stem - span * .72, side * lift * .8, thin * .8, chord * .5], [-stem - span * .36, side * lift * .5, thin, chord * .85], [-stem - span * .06, side * root[1] * .5, thin * 1.3, chord * .8], [-stem * .7, side * root[1] * .2, root[0] * .7, root[1] * .7]], { sides: 6, color: tip }));
  }
  return { body: join(body), parts: [{ name: 'tails', geometry: join(swung), hangs: [[0, 0, z0]], axis: 'y' }], glossy: true, reach: long };
}

// ── Birds ────────────────────────────────────────────────────────────────────

/**
 * A bird in the air, centred between its shoulders. `long` is its body from rump to the front of its head, `girth`
 * how round it is; `bill` [length, colour], `fan` the tail [length, width, fork], `wing` { span, chord, sweep, tip }
 * one wing, `paint(t, s, c)` the body's coat (t = 0 at the rump) and `flight(t, c)` the wing's (t = 0 at the
 * shoulder, c = 1 at its trailing edge). A wing is flat and the same above and below, so the left one is the right
 * one turned over and none is drawn inside out.
 */
export function birdShape({ long = .13, girth = 1, bill = [.14, 0xd9a13a], fan = [.55, .16, 0], wing = { span: 1.25, chord: .62, sweep: .22, tip: .3 }, paint, flight, tailTone = null, neck = 0 } = {}) {
  const L = long, g = girth, lift = neck * L;
  const skin = eased([[-.5 * L, 0, .1 * L * g, .08 * L * g], [-.3 * L, 0, .19 * L * g, .18 * L * g, .2 * L * g], [-.05 * L, 0, .24 * L * g, .22 * L * g, .26 * L * g], [.2 * L, .01 * L, .22 * L * g, .21 * L * g, .24 * L * g],
    [.38 * L + lift * .4, .05 * L + lift * .6, .14 * L * g, .14 * L * g], [.5 * L + lift, .09 * L + lift, .15 * L, .16 * L, .14 * L], [.6 * L + lift, .09 * L + lift, .11 * L, .11 * L, .1 * L]], 14);
  const front = skin[skin.length - 1], reach = bill[0] * L;
  const body = [sweep(skin, { sides: 10, color: paint }),
    sweep([[front[0] - .02 * L, front[1] - .01 * L, .05 * L, .045 * L, .04 * L], [front[0] + reach * .5, front[1] - .02 * L, .03 * L, .026 * L, .022 * L], [front[0] + reach, front[1] - .035 * L, 0, 0]], { sides: 6, color: bill[1] }),
    eyes(.022 * L, .1 * L, .12 * L + lift, .52 * L + lift)];
  const [tailLong, tailWide, fork] = fan, shade = tailTone ?? (t => paint(0, .8, 0));
  if (fork > 0) body.push(pair(set(sweep([[0, 0, .03 * L, .008 * L], [tailLong * L * .5, 0, .028 * L, .006 * L], [tailLong * L, 0, 0, 0]], { sides: 6, color: shade }), { turn: [0, Math.PI - fork, 0], at: [.02 * L, 0, -.42 * L] })));
  else body.push(sweep([[-.42 * L - tailLong * L, .01 * L, tailWide * L, .006 * L], [-.42 * L - tailLong * L * .55, .01 * L, tailWide * L * .8, .01 * L], [-.42 * L, .01 * L, .07 * L, .03 * L]], { sides: 8, color: (t, s, c) => shade(1 - t, c) }));
  // One wing, made along its span and turned to stand out from the right shoulder.
  const S = wing.span * L, C = wing.chord * L / 2, back = wing.sweep * S, thick = Math.max(.0025, .035 * L);
  const plan = eased([[-.03 * S, 0, C * .8, thick], [.12 * S, 0, C, thick, thick, -back * .1], [.38 * S, 0, C * 1.05, thick * .8, thick * .8, -back * .32], [.62 * S, 0, C * .86, thick * .6, thick * .6, -back * .05], [.84 * S, 0, C * lerp(.6, .34, 1 - wing.tip), thick * .45, thick * .45, back * .5], [S, 0, C * wing.tip, thick * .3, thick * .3, back]], 9);
  const feathers = sweep(plan, { sides: 8, color: (t, s, c) => flight(t, c) }).rotateY(Math.PI / 2);
  return { body: join(body), parts: [{ name: 'wings', geometry: join([feathers]), hangs: [[.12 * L * g, .06 * L, .12 * L], [-.12 * L * g, .06 * L, .12 * L]], axis: 'z' }], reach: S };
}

/**
 * A bird on the water: a boat of a body with its tail turned up, a neck, a round head and a flat bill. It sits with
 * its belly under y = 0, which is the water's surface.
 */
export function duckShape({ long = .34, paint, bill = 0xd9a520, neck = 1 } = {}) {
  const L = long;
  const hull = eased([[-.56 * L, .1 * L, 0, 0], [-.48 * L, .08 * L, .06 * L, .03 * L, .03 * L], [-.3 * L, .03 * L, .15 * L, .1 * L, .1 * L], [-.05 * L, .02 * L, .19 * L, .13 * L, .13 * L], [.2 * L, .03 * L, .18 * L, .13 * L, .13 * L], [.38 * L, .06 * L, .12 * L, .11 * L, .1 * L], [.46 * L, .08 * L, 0, 0]], 13);
  const up = .2 * L * neck, throat = eased([[.3 * L, .08 * L, .07 * L, .07 * L], [.36 * L, .16 * L, .05 * L, .05 * L], [.38 * L, .16 * L + up * .6, .045 * L, .045 * L], [.39 * L, .16 * L + up, .05 * L, .05 * L]], 6);
  const hy = .2 * L + up, head = eased([[.31 * L, hy, 0, 0], [.35 * L, hy + .005 * L, .058 * L, .06 * L], [.42 * L, hy + .01 * L, .066 * L, .066 * L, .06 * L], [.49 * L, hy, .05 * L, .045 * L, .04 * L], [.52 * L, hy - .01 * L, .034 * L, .02 * L]], 8);
  const beak = sweep([[.5 * L, hy - .012 * L, .034 * L, .018 * L], [.57 * L, hy - .02 * L, .036 * L, .012 * L], [.63 * L, hy - .026 * L, .03 * L, .008 * L], [.645 * L, hy - .028 * L, 0, 0]], { sides: 8, color: bill });
  return { body: join([sweep(hull, { sides: 12, color: (t, s, c) => paint('body', t, s, c) }), sweep(throat, { sides: 8, color: (t, s, c) => paint('neck', t, s, c) }), sweep(head, { sides: 8, color: (t, s, c) => paint('head', t, s, c) }), beak, eyes(.011 * L, .056 * L, hy + .025 * L, .44 * L)]), parts: [], reach: L };
}

// ── What walks ───────────────────────────────────────────────────────────────

// An ear: a leaf of skin that stands on the head, paler inside. Made lying along z and stood up.
const ear = ({ long, wide, fur, inner, tip = null, cup = .3 }, turn, place) => set(sweep(eased([[0, 0, wide * .45, wide * cup], [long * .3, 0, wide, wide * cup * .7], [long * .68, 0, wide * .82, wide * cup * .45], [long * .92, 0, wide * .4, wide * cup * .25], [long, 0, 0, 0]], 7),
  { sides: 8, color: (t, s) => tip && t > .78 ? tip : s < -.25 ? inner : fur }), { turn: [-Math.PI / 2 + turn[0], turn[1], turn[2]], at: place });

// A leg hangs from its top, where it swings: a thigh, a knee carried a little forward, a shin, and a foot it stands on.
function legShape({ long, thigh, shin, foot, bend = .06, toe = 1, paint }) {
  const rows = [[foot[1] * .35, -long, foot[0], foot[0] * .9, foot[0] * toe], [foot[1] * .2, -long * .93, foot[0] * 1.02, foot[0] * .95, foot[0] * toe * .9], [0, -long * .84, shin * .95, shin * .95], [long * bend * .2, -long * .68, shin, shin], [long * bend, -long * .5, shin * 1.3, shin * 1.35],
    [long * bend * .5, -long * .3, lerp(shin, thigh[0], .7), lerp(shin, thigh[1], .68)], [0, -long * .08, thigh[0], thigh[1]], [0, long * .12, thigh[0] * .85, thigh[1] * .85]];
  return sweep(eased(rows, 11), { sides: 8, color: paint });
}

/**
 * What goes on four legs: a fox, a deer, a goat, a camel. Its trunk is one skin from rump to chest and on up its
 * neck; its head is another, set on that. `high` is its back at the shoulder, `long` hip to shoulder; `chest`, `loin`
 * and `hips` are [half width, above the spine, below it]. Where it `grazes`, its neck and head are a part of their
 * own that goes down to the grass.
 */
export function quadrupedShape({ high, long, chest, loin, hips, neck, head, ears, tail, legs, crown = null, hump = null, grazes = false, paint, face, sides = 16 }) {
  const spine = high - chest[1], rear = high * (hips[3] ?? .99) - hips[1], middle = lerp(rear, spine, .5) - (loin[3] ?? 0);
  const raise = v => hump ? hump[1] * Math.exp(-(((v - hump[0]) / hump[2]) ** 2)) : 0;
  const knots = [[-long / 2 - hips[0] * 1.05, rear + hips[1] * .25, 0, 0], [-long / 2 - hips[0] * .6, rear + hips[1] * .1, hips[0] * .68, hips[1] * .7, hips[2] * .62], [-long / 2, rear, hips[0], hips[1], hips[2]],
    [-long / 6, middle, loin[0], loin[1] + raise(-long / 6), loin[2]], [long / 6, lerp(middle, spine, .6), lerp(loin[0], chest[0], .6), lerp(loin[1], chest[1], .6) + raise(long / 6), lerp(loin[2], chest[2], .7)], [long / 2, spine, chest[0], chest[1], chest[2]]];
  // The neck leaves the chest low and forward and climbs to where the head sits.
  const from = [long / 2 + chest[0] * .35, spine + chest[1] * .3], top = [from[0] + Math.cos(neck.lift) * neck.long, from[1] + Math.sin(neck.lift) * neck.long], bow = neck.bow ?? 0;
  const climb = f => [lerp(from[0], top[0], f) + Math.sin(f * Math.PI) * bow * neck.long, lerp(from[1], top[1], f) - Math.sin(f * Math.PI) * bow * neck.long * .5];
  const rope = [[...climb(.3), lerp(chest[0] * .8, neck.wide, .5), lerp(chest[1] * .8, neck.deep, .5), lerp(chest[2] * .7, neck.deep, .5)], [...climb(.65), neck.wide * 1.08, neck.deep * 1.08], [...climb(1), neck.wide, neck.deep], [...climb(1.12), neck.wide * .9, neck.deep * .9]];
  const fore = [long / 2 + chest[0] * .62, spine - chest[1] * .04, chest[0] * .74, chest[1] * .74, chest[2] * .78];
  const trunk = grazes ? eased([...knots, fore, [long / 2 + chest[0] * 1.02, spine, 0, 0]], 17) : eased([...knots, [long / 2 + chest[0] * .6, spine + chest[1] * .12, chest[0] * .84, chest[1] * .9, chest[2] * .82], ...rope.map(([z, y, w, h, d = h]) => [z, y, w, h, d])], 22);
  const span = trunk[trunk.length - 1][0] - trunk[0][0];
  const body = [sweep(trunk, { sides, color: (t, s, c, x, y, z) => paint('trunk', clamp((z - trunk[0][0]) / span), s, c, t) })];

  // The head, made level about the middle of the skull and then set on the neck with its nose down.
  const H = head, skull = eased([[-.3 * H.long, 0, 0, 0], [-.2 * H.long, 0, H.wide * .82, H.tall * .8], [0, 0, H.wide, H.tall, H.tall * .92], [.2 * H.long, -.04 * H.tall, H.wide * .9, H.tall * .84, H.tall * .8], [.42 * H.long, -.16 * H.tall, H.muzzle[0] * 1.2, H.muzzle[1] * 1.25],
    [.6 * H.long, -.22 * H.tall, H.muzzle[0], H.muzzle[1]], [.7 * H.long, -.24 * H.tall, H.muzzle[0] * .8, H.muzzle[1] * .82], [.74 * H.long, -.25 * H.tall, 0, 0]], 12);
  const made = [sweep(skull, { sides: 10, color: (t, s, c) => face(t, s, c) }), eyes(H.eye ?? H.wide * .16, H.wide * .84, H.tall * .28, .17 * H.long),
    pair(ear(ears, [ears.back ?? .25, ears.turn ?? -.5, -(ears.splay ?? .45)], [H.wide * (ears.apart ?? .55), H.tall * .7, -.1 * H.long]))];
  if (crown) made.push(crown(H));
  const tilt = H.tilt ?? .3, seat = [0, top[1] + H.tall * .25, top[0] + H.long * .12];
  const headed = join(made).rotateX(tilt);

  // The tail leaves the rump and runs out to its tip.
  if (tail) {
    const T = tail, base = [-long / 2 - hips[0] * .78, rear + hips[1] * .5], bush = T.bush ?? [.5, 1, .8, 0];
    const rows = bush.map((r, i) => { const f = i / (bush.length - 1), droop = (T.curl ?? 0) * f * f * T.long; return [base[0] - Math.cos(T.lift) * T.long * f, base[1] + Math.sin(T.lift) * T.long * f - droop, T.thick * r, T.thick * r * (T.flat ?? 1)]; });
    body.push(sweep(eased(rows, 9), { sides: 8, color: (t, s, c) => paint('tail', t, s, c) }));
  }
  const limb = legShape({ ...legs, paint: (t, s, c) => paint('leg', t, s, c) }), shoulder = spine - chest[2] * .3, hip = rear - hips[2] * .25, parts = [];
  let graze = 0;
  // The muscle a leg comes out of: a shoulder and a haunch on each flank, in the coat of the flank they lie on.
  const mass = (x, y, z, wide, up, down, far, t, low) => pair(sweep(eased([[z - far, y, 0, 0], [z - far * .68, y, wide * .72, up * .66, down * .66], [z, y, wide, up, down], [z + far * .68, y, wide * .72, up * .66, down * .66], [z + far, y, 0, 0]], 9),
    { sides: 8, color: (u, s, c) => paint('trunk', t, lerp(low, .32, (s + 1) / 2), c, t) }).translate(x, 0, 0));
  body.push(mass(chest[0] * .56, shoulder, long / 2 - chest[0] * .15, chest[0] * .48, chest[2] * .8, chest[2] * .6, chest[0] * 1.15, .84, -.04), mass(hips[0] * .58, hip, -long / 2 + hips[0] * .1, hips[0] * .5, hips[2] * .8, hips[2] * .9, hips[0] * 1.35, .22, -.3));
  parts.push({ name: 'legs', geometry: limb, axis: 'x', hangs: [[chest[0] * .62, shoulder, long / 2 - chest[0] * .1, { scale: [1, shoulder / legs.long, 1] }], [-chest[0] * .62, shoulder, long / 2 - chest[0] * .1, { scale: [1, shoulder / legs.long, 1] }],
    [hips[0] * .66, hip, -long / 2 + hips[0] * .1, { yaw: Math.PI, scale: [1.2, hip / legs.long, 1.35] }], [-hips[0] * .66, hip, -long / 2 + hips[0] * .1, { yaw: Math.PI, scale: [1.2, hip / legs.long, 1.35] }]] });
  if (grazes) {
    // Hung from the middle of the chest, so that it goes down to graze and comes up to look. The neck starts there
    // as wide as the chest it turns in: a ball in a socket, which leaves no step wherever the head is held.
    const hinge = [0, spine + chest[1] * .05, long / 2 - chest[0] * .15], stalk = eased([[hinge[2], hinge[1], chest[0] * .9, chest[1] * .92, chest[2] * .8], ...rope.map(([z, y, w, h, d = h]) => [z, y, w, h, d])], 11);
    const swung = join([sweep(stalk, { sides: 12, color: (t, s, c) => paint('neck', t, s, c) }), headed.translate(...seat)]).translate(-hinge[0], -hinge[1], -hinge[2]);
    parts.push({ name: 'heads', geometry: swung, axis: 'x', hangs: [hinge] });
    // How far the head goes down to put its nose to the grass; what carries antlers stops short of the ground.
    const tipY = -.25 * H.tall * Math.cos(tilt) - .74 * H.long * Math.sin(tilt) + seat[1] - hinge[1], tipZ = -.25 * H.tall * Math.sin(tilt) + .74 * H.long * Math.cos(tilt) + seat[2] - hinge[2];
    graze = Math.min(1.95, Math.atan2(tipY, tipZ) - Math.asin(clamp((high * .05 - hinge[1]) / Math.hypot(tipY, tipZ), -1, 1))) - (crown ? .2 : 0);
  } else body.push(headed.translate(...seat));
  return { body: join(body), parts, shadow: true, reach: long + neck.long + head.long, tall: top[1] + head.tall, graze };
}

/**
 * What sits on its haunches and hops: a rabbit, a hare, a squirrel. One skin runs from its rump over an arched back to
 * its shoulders; its haunches are set on its flanks, and its long hind feet and small forepaws are what moves.
 */
export function hopperShape({ long = .3, girth = 1, ears, tail, paint, face, headSize = 1, eye = 1, pads = 0xcdbd9f }) {
  const L = long, g = girth;
  const trunk = eased([[-.5 * L, .2 * L, 0, 0], [-.46 * L, .22 * L, .15 * L * g, .12 * L, .14 * L], [-.3 * L, .3 * L, .26 * L * g, .22 * L, .27 * L], [-.08 * L, .33 * L, .28 * L * g, .23 * L, .3 * L], [.14 * L, .3 * L, .24 * L * g, .19 * L, .26 * L], [.3 * L, .3 * L, .18 * L * g, .15 * L, .2 * L], [.4 * L, .34 * L, .14 * L * g, .13 * L, .14 * L], [.47 * L, .38 * L, .1 * L, .1 * L]], 16);
  const body = [sweep(trunk, { sides: 12, color: (t, s, c, x, y, z) => paint('trunk', clamp((z + .5 * L) / (.98 * L)), s, c) })];
  // A haunch on each flank: the thigh it sits on.
  body.push(pair(sweep(eased([[-.42 * L, .2 * L, 0, 0], [-.36 * L, .2 * L, .07 * L, .13 * L, .14 * L], [-.2 * L, .2 * L, .1 * L, .17 * L, .17 * L], [-.04 * L, .17 * L, .08 * L, .12 * L, .13 * L], [.04 * L, .15 * L, 0, 0]], 8), { sides: 8, color: (t, s) => paint('haunch', t, s, 0) }).translate(.2 * L * g, -.03 * L, 0)));
  const R = .2 * L * headSize, skull = eased([[-R * 1.02, 0, 0, 0], [-R * .8, .02 * R, R * .64, R * .64], [-R * .2, .06 * R, R * .86, R * .84, R * .78], [R * .32, .02 * R, R * .78, R * .7, R * .72], [R * .72, -.1 * R, R * .52, R * .46, R * .5], [R * .98, -.17 * R, R * .32, R * .28, R * .32], [R * 1.08, -.19 * R, 0, 0]], 11);
  const made = [sweep(skull, { sides: 10, color: (t, s, c) => face(t, s, c) }), eyes(R * .17 * eye, R * .7, R * .24, R * .22),
    pair(ear(ears, [ears.back ?? .3, ears.turn ?? -.35, -(ears.splay ?? .2)], [R * (ears.apart ?? .32), R * .62, -R * .42]))];
  body.push(join(made).rotateX(.1).translate(0, .5 * L, .46 * L));
  if (tail) body.push(tail(L));
  // A hind leg is a shank and a long foot; a forepaw is the same thing made small. Both hang from where they swing.
  const fur = (t, s) => paint('leg', t, s, 0);
  const shank = sweep([[-.02 * L, .03 * L, .04 * L, .045 * L], [.0, .12 * L, .055 * L, .07 * L], [.02 * L, .2 * L, .05 * L, .06 * L]], { sides: 7, color: fur }).translate(0, -.2 * L, -.03 * L);
  const foot = sweep(eased([[-.07 * L, .03 * L, .036 * L, .03 * L], [.06 * L, .03 * L, .046 * L, .03 * L], [.19 * L, .026 * L, .042 * L, .026 * L], [.25 * L, .02 * L, 0, 0]], 6), { sides: 7, color: (t, s) => s < -.3 ? pads : fur(t, s) }).translate(0, -.2 * L, -.03 * L);
  return { body: join(body), parts: [{ name: 'legs', geometry: join([shank, foot]), axis: 'x', hangs: [[.19 * L * g, .2 * L, -.17 * L], [-.19 * L * g, .2 * L, -.17 * L], [.1 * L * g, .13 * L, .27 * L, { scale: [.8, .65, .42] }], [-.1 * L * g, .13 * L, .27 * L, { scale: [.8, .65, .42] }]] }], shadow: true, reach: L };
}

// ── Small things ─────────────────────────────────────────────────────────────

/** A crab: a shell wider than it is long, eyes on stalks, two claws held out in front and four legs to a side. */
export function crabShape({ wide = .055, paint, claw = 1 } = {}) {
  const W = wide, shell = eased([[-.62 * W, .36 * W, 0, 0], [-.5 * W, .36 * W, .62 * W, .16 * W, .12 * W], [-.1 * W, .4 * W, W, .28 * W, .16 * W], [.3 * W, .4 * W, .92 * W, .24 * W, .15 * W], [.56 * W, .37 * W, .6 * W, .12 * W, .1 * W], [.64 * W, .36 * W, 0, 0]], 10);
  const body = [sweep(shell, { sides: 12, power: 2.4, color: (t, s, c) => paint('shell', t, s, c) })];
  const walking = (reach, turn, z) => { const leg = sweep(eased([[0, .34 * W, .07 * W, .07 * W], [reach * .45, .6 * W, .055 * W, .055 * W], [reach * .8, .34 * W, .04 * W, .04 * W], [reach, 0, 0, 0]], 7), { sides: 5, color: (t, s) => paint('leg', t, s, 0) }); return pair(set(leg, { turn: [0, Math.PI / 2 - turn, 0], at: [W * .7, 0, z] })); };
  for (const [reach, turn, z] of [[.95, .5, .22], [1.1, .15, .06], [1.1, -.15, -.12], [.9, -.55, -.3]]) body.push(walking(reach * W, turn, z * W));
  // A claw: an arm that reaches round to the front and a hand of two fingers.
  const arm = sweep(eased([[0, .34 * W, .09 * W, .08 * W], [.5 * W, .42 * W, .085 * W, .08 * W], [.8 * W, .4 * W, .11 * W * claw, .12 * W * claw], [1.12 * W, .4 * W, .13 * W * claw, .15 * W * claw], [1.4 * W, .44 * W, .06 * W * claw, .06 * W * claw], [1.58 * W, .43 * W, 0, 0]], 9), { sides: 7, color: (t, s) => paint('claw', t, s, 0) });
  const thumb = sweep([[1.1 * W, .32 * W, .07 * W * claw, .04 * W * claw], [1.36 * W, .33 * W, .04 * W * claw, .03 * W * claw], [1.52 * W, .37 * W, 0, 0]], { sides: 5, color: (t, s) => paint('claw', .9, s, 0) });
  body.push(pair(set(join([arm, thumb]), { turn: [0, .55, 0], at: [W * .6, 0, W * .36] })));
  body.push(pair(sweep([[0, .5 * W, .03 * W, .03 * W], [0, .72 * W, .028 * W, .028 * W], [0, .8 * W, .05 * W, .05 * W], [0, .88 * W, 0, 0]], { sides: 5, color: t => t > .55 ? DARK : paint('shell', .8, 1, 0) }).translate(.26 * W, 0, .5 * W)));
  return { body: join(body), parts: [], shadow: true, reach: W * 2 };
}

/** A lizard: a flat head, a body low to the ground, legs out at its sides and a tail as long again that curves away. */
export function lizardShape({ long = .22, paint, crest = 0 } = {}) {
  const L = long, curve = v => Math.sin(v * 5.2) * .06 * L * v;
  const skin = eased([[-1.05 * L, .012 * L, 0, 0, 0, curve(1.05)], [-.8 * L, .02 * L, .016 * L, .016 * L, .016 * L, curve(.8)], [-.5 * L, .035 * L, .035 * L, .032 * L, .03 * L, curve(.5)], [-.22 * L, .06 * L, .07 * L, .055 * L, .05 * L, curve(.22)], [0, .075 * L, .1 * L, .07 * L, .065 * L],
    [.22 * L, .08 * L, .095 * L, .065 * L, .06 * L], [.36 * L, .09 * L, .06 * L, .05 * L, .045 * L], [.46 * L, .1 * L, .075 * L, .05 * L, .045 * L], [.58 * L, .09 * L, .055 * L, .034 * L, .034 * L], [.66 * L, .085 * L, 0, 0]], 20);
  const body = [sweep(skin, { sides: 10, color: (t, s, c, x, y, z) => paint(clamp((z + 1.05 * L) / (1.71 * L)), s, c) })];
  const leg = (z, back) => pair(set(sweep(eased([[0, .07 * L, .03 * L, .028 * L], [.11 * L, .1 * L, .024 * L, .022 * L], [.19 * L, .03 * L, .02 * L, .016 * L], [.26 * L, .008 * L, .028 * L, .008 * L], [.3 * L, .006 * L, 0, 0]], 8), { sides: 6, color: (t, s) => paint(.5, s * .6 + .2, 0) }), { turn: [0, Math.PI / 2 + back, 0], at: [.05 * L, 0, z] }));
  body.push(leg(.26 * L, -.5), leg(-.12 * L, .6), eyes(.014 * L, .06 * L, .125 * L, .5 * L));
  if (crest) body.push(sweep([[-.2 * L, .12 * L, 0, 0], [0, .135 * L, .006 * L, crest * L, .004 * L], [.3 * L, .14 * L, .006 * L, crest * L * .8, .004 * L], [.44 * L, .14 * L, 0, 0]], { sides: 5, color: t => paint(.6, 1, 0) }));
  return { body: join(body), parts: [], shadow: true, reach: L * 1.7 };
}

/**
 * A butterfly, as the wings of one side and half its body: two of them make it, the left the right turned over. `fore`
 * and `hind` are [span, chord, how far it reaches forward or back]; `paint(wing, t, c)` its pattern, t = 0 at the body
 * and c = 1 at the wing's trailing edge.
 */
export function butterflyShape({ fore = [.055, .034, .55], hind = [.04, .036, .7], paint, long = .034 } = {}) {
  const wing = ([span, chord, reach], which, turn) => sweep(eased([[0, 0, chord * .12, .0006], [span * .3, 0, chord * .42, .0006, .0006, reach * span * .1], [span * .62, 0, chord * .56, .0005, .0005, reach * span * .22], [span * .88, 0, chord * .42, .0004, .0004, reach * span * .3], [span, 0, 0, 0, 0, reach * span * .34]], 9),
    { sides: 8, color: (t, s, c) => paint(which, t, c) }).rotateY(Math.PI / 2 - turn);
  const half = sweep(eased([[-long * .5, 0, 0, 0], [-long * .2, 0, long * .08, long * .08], [long * .2, 0, long * .1, long * .1], [long * .42, 0, long * .07, long * .07], [long * .5, 0, 0, 0]], 7), { sides: 6, color: DARK });
  return { body: null, parts: [{ name: 'wings', geometry: join([wing(fore, 'fore', .5).translate(.002, 0, .004), wing(hind, 'hind', -.8).translate(.002, 0, -.004), half]), hangs: [[.0005, 0, 0], [-.0005, 0, 0]], axis: 'z' }], reach: fore[0] * 2 };
}


// ── Breeds ───────────────────────────────────────────────────────────────────
// What each animal looks like. A coat is painted near white where an animal of its breed may be one colour or
// another (a koi, a butterfly): each takes its own from its instance, and no two of a shoal need be alike.

const around = (s, c) => Math.atan2(s, c);
const fishes = {
  // A pond kept for looking at: white fish with patches of orange that no two share.
  koi: () => fishShape({ long: .36, deep: .058, wide: .036, plan: 'plump', dorsal: [[.36, .7, .5, .75]], anal: [.08, .26, .45, .6], pectoral: .62, pelvic: .4, tail: { long: .3, high: 1.25, fork: .45 }, fin: 0xf6efe2,
    paint: (u, s, c) => { const lie = lump(u * 4.2 + 2, around(s, c) * 1.3 + 4, 3); return s > -.5 && lie > .44 ? blend(0xf0772a, 0xd9441c, (lie - .44) * 4) : blend(0xf4ecdc, 0xffffff, s * .5 + .5); } }),
  goldfish: () => fishShape({ long: .13, deep: .03, wide: .019, plan: 'plump', dorsal: [[.34, .72, .7, .6]], anal: [.08, .28, .6, .6], pectoral: .6, pelvic: .5, tail: { long: .5, high: 1.7, fork: .35 }, fin: 0xffd9a0, eye: .8,
    paint: (u, s) => blend(0xffe9c9, 0xffffff, s * .5 + .5) }),
  // A pond left to itself: perch barred with dark, silver roach with red fins, a bronze carp, minnows.
  perch: () => fishShape({ long: .26, deep: .05, wide: .024, rise: 1.15, dorsal: [[.5, .74, .95, .4], [.2, .46, .6, .35]], anal: [.12, .3, .55, .5], tail: { long: .26, high: 1.2, fork: .4 }, fin: 0xd9562a,
    paint: (u, s, c) => blend(coat(0x4f5f2f, 0x9aa04a, 0xf1ecd6, s), 0x1f2a16, (Math.sin(u * 22 + .6) > .2 ? .7 : 0) * smooth(-.3, .25, s)) }),
  roach: () => fishShape({ long: .19, deep: .038, wide: .018, dorsal: [[.4, .6, .75, .6]], tail: { long: .28, high: 1.25, fork: .6 }, fin: 0xd9482c,
    paint: (u, s, c) => blend(coat(0x52646a, 0xc6cfd0, 0xf6f6f0, s), 0x9aa7ab, speck(Math.floor(u * 30), Math.floor(around(s, c) * 5)) * .35) }),
  carp: () => fishShape({ long: .5, deep: .085, wide: .055, plan: 'plump', dorsal: [[.3, .7, .42, .8]], anal: [.08, .24, .4, .6], pectoral: .55, tail: { long: .28, high: 1.15, fork: .45 }, fin: 0x7a5a2c,
    paint: (u, s, c) => blend(coat(0x4f4222, 0xb08a3e, 0xe8d7a0, s), 0x6b5426, speck(Math.floor(u * 22), Math.floor(around(s, c) * 6)) * .45) }),
  minnow: () => fishShape({ long: .085, deep: .013, wide: .008, dorsal: [[.42, .6, .7, .5]], pelvic: 0, tail: { long: .3, high: 1.3, fork: .6 }, fin: 0xc9cbb8, eye: .9,
    paint: (u, s) => Math.abs(s - .08) < .2 ? 0x2a2f22 : coat(0x5d6a42, 0xcfd2c2, 0xf4f4ec, s) }),
  // Running water: trout speckled over gold, with a flush of pink along the flank.
  trout: () => fishShape({ long: .32, deep: .05, wide: .028, dorsal: [[.42, .62, .7, .5], [.14, .2, .3, .5]], tail: { long: .26, high: 1.25, fork: .3 }, fin: 0xb98a46,
    paint: (u, s, c) => { const base = blend(coat(0x53552f, 0xc2a35c, 0xf3e8cf, s), 0xd9788a, .5 * (1 - smooth(.04, .2, Math.abs(s - .02)))); return s > -.25 && speck(Math.floor(u * 38), Math.floor(around(s, c) * 7)) > .76 ? blend(base, 0x241d14, .85) : base; } }),
  char: () => fishShape({ long: .34, deep: .052, wide: .03, dorsal: [[.42, .62, .7, .5]], tail: { long: .26, high: 1.2, fork: .35 }, fin: 0xe2603a,
    paint: (u, s, c) => { const base = coat(0x3f4f3a, 0x7f8a5c, 0xe0552c, s, { low: -.5 }); return s > -.1 && speck(Math.floor(u * 30), Math.floor(around(s, c) * 6)) > .7 ? blend(base, 0xe9d9b0, .7) : base; } }),
  pike: () => fishShape({ long: .62, deep: .05, wide: .036, plan: 'rod', dorsal: [[.06, .26, 1, .55]], anal: [.05, .24, .9, .5], pectoral: .45, pelvic: .4, tail: { long: .2, high: 1.5, fork: .45 }, fin: 0x8a6a3a,
    paint: (u, s, c) => blend(coat(0x3a4a26, 0x74843f, 0xeee8cf, s), 0xcdd08c, s > -.4 && lump(u * 16, around(s, c) * 3, 5) > .62 ? .75 : 0) }),
  // The open sea: shoals the colour of the water above and the light below.
  mackerel: () => fishShape({ long: .3, deep: .036, wide: .024, dorsal: [[.54, .7, .7, .4], [.14, .3, .5, .4]], anal: [.14, .3, .5, .4], pelvic: .25, tail: { long: .26, high: 1.7, fork: 1 }, fin: 0x55666c,
    paint: (u, s, c) => s > .12 ? blend(0x2f8088, 0x10282f, Math.sin(u * 40 + s * 7) > .1 ? .85 : 0) : coat(0x2f8088, 0xc9d3d6, 0xf8f8f4, s) }),
  herring: () => fishShape({ long: .2, deep: .03, wide: .015, dorsal: [[.42, .58, .6, .5]], pelvic: .25, tail: { long: .26, high: 1.4, fork: .8 }, fin: 0x8a9aa2, paint: (u, s) => coat(0x35546c, 0xbfcbd2, 0xf6f6f2, s) }),
  bass: () => fishShape({ long: .44, deep: .074, wide: .036, rise: 1.1, dorsal: [[.48, .74, .7, .35], [.2, .44, .5, .4]], anal: [.12, .3, .5, .5], tail: { long: .26, high: 1.2, fork: .45 }, fin: 0x6c767c,
    paint: (u, s, c) => blend(coat(0x46525c, 0xa9b3b8, 0xf0f0ec, s), 0x7d878c, speck(Math.floor(u * 26), Math.floor(around(s, c) * 6)) * .3) }),
  cod: () => fishShape({ long: .55, deep: .078, wide: .052, plan: 'plump', dorsal: [[.6, .76, .5, .5], [.38, .57, .5, .5], [.14, .34, .45, .5]], anal: [.1, .34, .4, .5], tail: { long: .22, high: 1.1, fork: .1 }, fin: 0x7b7248,
    paint: (u, s, c) => Math.abs(s - .1) < .07 ? 0xe6dfc4 : blend(coat(0x5d5633, 0x9a9160, 0xf0ead8, s), 0x3b3520, s > -.3 && lump(u * 18, around(s, c) * 4, 9) > .6 ? .6 : 0) }),
  // A reef: every fish its own shape and none of them shy of colour.
  clownfish: () => fishShape({ long: .11, deep: .027, wide: .016, plan: 'plump', dorsal: [[.3, .74, .5, .6]], anal: [.1, .3, .5, .6], pectoral: .7, pelvic: .5, tail: { long: .3, high: 1.2, fork: 0 }, fin: 0x1c1712, eye: .8,
    paint: u => { const band = Math.min(Math.abs(u - .14), Math.abs(u - .48), Math.abs(u - .78)); return band < .045 ? 0xffffff : band < .065 ? 0x1c1712 : 0xf07a1c; } }),
  tang: () => fishShape({ long: .2, deep: .07, wide: .018, plan: 'disc', dorsal: [[.14, .82, .32, .7]], anal: [.1, .56, .32, .6], pectoral: .4, pelvic: .25, tail: { long: .28, high: .8, fork: .3 }, fin: 0xf2cf1d,
    paint: (u, s) => u < .06 ? 0xf2cf1d : s > .05 && s < .8 && u > .3 && u < .78 && Math.abs(s - .42 - (u - .5) * .5) < .2 ? 0x0c1230 : 0x1f55c8 }),
  butterflyfish: () => fishShape({ long: .15, deep: .06, wide: .014, plan: 'disc', rise: 1.1, dorsal: [[.1, .8, .5, .35]], anal: [.08, .5, .5, .5], pectoral: .4, pelvic: .3, tail: { long: .24, high: .7, fork: 0 }, fin: 0xf5cf2a,
    paint: (u, s) => Math.abs(u - .86) < .035 ? 0x15120f : u < .22 ? 0xf5cf2a : blend(0xffffff, 0xf5cf2a, smooth(.35, .95, s)) }),
  parrotfish: () => fishShape({ long: .34, deep: .072, wide: .042, plan: 'plump', dorsal: [[.22, .74, .35, .6]], anal: [.1, .32, .35, .6], pectoral: .6, tail: { long: .24, high: 1.15, fork: .25 }, fin: 0x2a6fd0,
    paint: (u, s, c) => blend(coat(0x1f8f9a, 0x33b8a6, 0x8fd9b0, s), 0xe2729a, speck(Math.floor(u * 20), Math.floor(around(s, c) * 6)) > .62 ? .6 : 0) }),
};

const streaked = (back, dark, breast, cap = back) => (t, s, c) => t > .8 && s > .25 ? cap : s > .05 ? blend(back, dark, speck(Math.floor(t * 16), Math.floor(c * 3)) > .55 ? .7 : 0) : blend(back, breast, smooth(.05, -.35, s));
const birds = {
  sparrow: () => birdShape({ long: .13, paint: streaked(0x80603c, 0x3d2c1c, 0xd3c7b0, 0x6d3f24), flight: (t, c) => Math.abs(t - .32) < .05 ? 0xd8cdb8 : blend(0x705236, 0x2e2218, smooth(.3, .95, t) * .8 + (c > .5 ? .2 : 0)) }),
  swallow: () => birdShape({ long: .12, girth: .9, bill: [.08, 0x201c18], fan: [.75, .1, .3], wing: { span: 1.8, chord: .42, sweep: .42, tip: .06 },
    paint: (t, s) => t > .7 && s < .05 ? 0x9c3a22 : s > .0 ? 0x1c2a4a : 0xf0e8da, flight: () => 0x182238, tailTone: () => 0x182238 }),
  thrush: () => birdShape({ long: .15, paint: (t, s, c) => s > .05 ? 0x6a5236 : speck(Math.floor(t * 18), Math.floor(c * 4)) > .68 ? 0x3b2a1a : 0xe9dfc8, flight: (t, c) => blend(0x6a5236, 0x3a2c1e, smooth(.4, 1, t)) }),
  bunting: () => birdShape({ long: .13, bill: [.11, 0xd9b04a], paint: (t, s) => s > .35 && t > .25 && t < .7 ? 0x3a3530 : 0xf6f6f2, flight: (t, c) => t > .62 ? 0x1c1a18 : 0xf6f6f2, tailTone: (t, c) => Math.abs(c) < .4 ? 0x1c1a18 : 0xf6f6f2 }),
  crow: () => birdShape({ long: .2, bill: [.2, 0x1a1a1c], fan: [.6, .2, 0], wing: { span: 1.5, chord: .56, sweep: .12, tip: .5 }, paint: (t, s) => blend(0x15161a, 0x23263a, smooth(.2, 1, s) * .5), flight: (t, c) => blend(0x191a1f, 0x0d0d10, smooth(.4, 1, t)) }),
  gull: () => birdShape({ long: .2, bill: [.2, 0xe2a52e], fan: [.5, .2, 0], wing: { span: 2.15, chord: .56, sweep: .2, tip: .1 },
    paint: (t, s) => s > .3 && t > .15 && t < .68 ? 0xb4bcc6 : 0xf5f5f0, flight: (t, c) => t > .84 ? 0x1e2024 : c > .78 ? 0xf2f2ee : 0xb4bcc6, tailTone: () => 0xf2f2ee }),
  eagle: () => birdShape({ long: .34, bill: [.14, 0xe2b93a], fan: [.55, .3, 0], wing: { span: 2.3, chord: .95, sweep: .06, tip: .75 },
    paint: (t, s) => t > .76 ? 0xa5854c : blend(0x3d2c1e, 0x57412b, smooth(-.2, -.8, s)), flight: (t, c) => c < -.15 ? blend(0x5c452c, 0x3d2c1e, t) : blend(0x33251a, 0x1c150f, smooth(.5, 1, t)), tailTone: (t) => blend(0x3d2c1e, 0x1c150f, t) }),
  vulture: () => birdShape({ long: .36, neck: .1, bill: [.16, 0xd8c9a8], fan: [.4, .26, 0], wing: { span: 2.4, chord: 1.05, sweep: .04, tip: .8 },
    paint: (t, s) => t > .8 ? 0xb9a092 : t > .7 ? 0xece6dc : 0x2b2420, flight: (t, c) => c > 0 ? blend(0x6a6058, 0x4a423c, t) : 0x241e1a, tailTone: () => 0x241e1a }),
  duck: () => duckShape({ long: .36, paint: (part, t, s, c) => part === 'head' ? blend(0x1c5236, 0x0f3524, smooth(.2, -.6, s)) : part === 'neck' ? (t > .25 && t < .5 ? 0xf2f2ee : t >= .5 ? 0x1c5236 : 0x6a3b24)
    : t < .16 ? 0x191817 : t > .78 ? blend(0x6a3b24, 0x4f2a1a, smooth(0, .8, s)) : s > .5 ? 0x7d7263 : Math.abs(s - .3) < .2 && t > .3 && t < .48 ? 0x2a4fb0 : blend(0xcfcfc7, 0xe9e9e2, smooth(.3, -.6, s)) }),
};

const grizzled = (back, dark, flank, belly) => (part, t, s, c) => part === 'leg' ? blend(flank, belly, .35) : s < -.5 ? belly : blend(blend(flank, back, smooth(-.1, .6, s)), dark, speck(Math.floor(t * 40), Math.floor(c * 9), part.length) * .32 * smooth(-.2, .5, s));
const hoppers = {
  rabbit: () => hopperShape({ long: .3, ears: { long: .105, wide: .026, fur: 0x86704f, inner: 0xd4a696, back: .28, splay: .2, cup: .4 }, tail: L => blob(.1 * L, .1 * L, .09 * L, [0, .3 * L, -.52 * L], 0xfdfdfa),
    paint: (part, t, s, c) => part === 'trunk' && t > .82 && s > .1 ? 0xa57a4c : grizzled(0x8a7556, 0x5c4c36, 0xa48f6c, 0xeee6d3)(part, t, s, c),
    face: (t, s) => t > .96 ? 0x6b463f : s < -.25 || t > .84 ? 0xe9e0cc : blend(0x8f7a5a, 0x77644a, speck(Math.floor(t * 30), Math.floor(s * 6)) * .5) }),
  hare: () => hopperShape({ long: .36, girth: .92, ears: { long: .15, wide: .03, fur: 0xf2f2ee, inner: 0xe2cfc8, tip: 0x1c1a18, back: .22, splay: .16, cup: .4 }, tail: L => blob(.09 * L, .09 * L, .08 * L, [0, .3 * L, -.52 * L], 0xffffff),
    paint: (part, t, s) => part === 'leg' ? 0xf6f6f2 : blend(0xffffff, 0xe6e8ea, smooth(-.6, .5, s)), face: (t, s) => t > .96 ? 0x55403c : blend(0xffffff, 0xe9eaec, smooth(-.4, .6, s)), pads: 0xe9e4da }),
  squirrel: () => hopperShape({ long: .2, girth: .86, headSize: 1.05, eye: 1.25, ears: { long: .04, wide: .017, fur: 0x9a4a24, inner: 0xe0b89a, tip: 0x6a2f16, back: .1, splay: .3, cup: .5 },
    tail: L => sweep(eased([[-.46 * L, .22 * L, .06 * L, .06 * L], [-.64 * L, .34 * L, .13 * L, .12 * L], [-.7 * L, .6 * L, .17 * L, .14 * L], [-.58 * L, .88 * L, .16 * L, .13 * L], [-.4 * L, 1.02 * L, .11 * L, .09 * L], [-.3 * L, 1.04 * L, 0, 0]], 11), { sides: 8, color: (t, s, c) => blend(0x9a4a24, 0xd08a4a, Math.abs(c) * .7) }),
    paint: (part, t, s, c) => grizzled(0xa5522a, 0x7a3a1c, 0xb4683a, 0xf6efe2)(part, t, s, c), face: (t, s) => t > .96 ? 0x3a2a24 : s < -.3 ? 0xf6efe2 : 0xa85a30 }),
};

// A pair of antlers: a beam that climbs back and out, and tines that stand forward from it.
const antlers = ({ reach, points, thick = .016, bone = 0xcdbf9f, brow = 0 }) => H => {
  const beam = [[0, 0], [-.1, .3], [-.2, .62], [-.12, .9], [0, 1]].map(([z, y]) => [z * reach, y * reach]), tone = t => blend(0x6b5a44, bone, smooth(0, .35, t));
  const made = [sweep(eased(beam.map(([z, y], i) => [z, y, thick * (1 - i * .18), thick * (1 - i * .18)]).concat([[.03 * reach, 1.04 * reach, 0, 0]]), 10), { sides: 6, color: tone })];
  for (let k = 0; k < points; k++) { const f = (k + .6) / (points + .4), i = Math.min(3, Math.floor(f * 4)), g = f * 4 - i, z = lerp(beam[i][0], beam[i + 1][0], g), y = lerp(beam[i][1], beam[i + 1][1], g), far = reach * (.34 - k * .05);
    made.push(sweep([[z, y, thick * .7, thick * .7], [z + far * .6, y + far * .35, thick * .5, thick * .5], [z + far, y + far * .9, 0, 0]], { sides: 5, color: bone })); }
  if (brow) made.push(sweep([[0, .02 * reach, thick * .8, thick * .8], [brow * reach * .7, .08 * reach, thick * .6, thick * .6], [brow * reach, .26 * reach, 0, 0]], { sides: 5, color: bone }));
  return pair(set(join(made), { turn: [0, 0, -.42], at: [H.wide * .5, H.tall * .8, -.14 * H.long] }));
};
// Horns that sweep back over the neck, ridged along their length.
const horns = ({ reach, thick = .024 }) => H => pair(set(sweep(eased([[0, 0, thick, thick * 1.25], [-.14 * reach, .5 * reach, thick * .9, thick * 1.15], [-.44 * reach, .86 * reach, thick * .7, thick * .85], [-.8 * reach, .92 * reach, thick * .4, thick * .5], [-1.02 * reach, .78 * reach, 0, 0]], 14),
  { sides: 6, color: t => blend(0x4a4034, 0x2e2820, Math.sin(t * 46) > .2 ? .8 : 0) }), { turn: [0, 0, -.2], at: [H.wide * .42, H.tall * .8, -.1 * H.long] }));

const hoofed = (back, flank, belly, { leg = flank, hoof = 0x241c16, rump = null, mane = null } = {}) => (part, t, s, c) => part === 'leg' ? (t < .07 ? hoof : blend(leg, flank, smooth(.45, .95, t)))
  : part === 'tail' ? (rump && s < 0 ? rump : back) : part === 'neck' ? blend(blend(coat(back, flank, belly, s), belly, smooth(-.1, -.6, s) * .5), mane ?? flank, mane ? smooth(-.1, .5, s) * smooth(.12, .45, t) : 0)
  : rump && t < .13 && s > -.55 && s < .7 ? rump : coat(back, flank, belly, s, { high: .85, low: -.7 });
const muzzled = (fur, pale, nose = 0x1c1614, ring = null) => (t, s) => t > .93 ? nose : t > .8 && ring ? ring : s < -.3 ? pale : blend(fur, pale, smooth(.62, .9, t) * .45);
const quadrupeds = {
  fox: ({ fur = 0xc2622a, flank = 0xcf7a3a, pale = 0xf3eee4, sock = 0x2a1d17, ear = 0x2a1c14, scale = 1, earLong = .095, earWide = .042, snout = 1, brush = 1 } = {}) => () => quadrupedShape({
    high: .38 * scale, long: .37 * scale, chest: [.082 * scale, .09 * scale, .115 * scale], loin: [.064 * scale, .076 * scale, .068 * scale], hips: [.076 * scale, .082 * scale, .086 * scale],
    neck: { long: .13 * scale, lift: .8, wide: .06 * scale, deep: .07 * scale }, head: { long: .225 * scale * snout, wide: .074 * scale, tall: .066 * scale, muzzle: [.026 * scale, .024 * scale], tilt: .22, eye: .0105 * scale },
    ears: { long: earLong * scale, wide: earWide * scale, fur: ear, inner: pale, back: .05, splay: .32, turn: -.3, apart: .62, cup: .32 }, tail: { long: .4 * scale * brush, thick: .062 * scale * brush, lift: -.4, bush: [.45, .85, 1, .95, .7, .3, 0], curl: .08 },
    legs: { long: .26 * scale, thigh: [.027 * scale, .038 * scale], shin: .0125 * scale, foot: [.017 * scale, .022 * scale], bend: .06 },
    paint: (part, t, s) => part === 'leg' ? blend(sock, fur, smooth(.5, .8, t)) : part === 'tail' ? (t > .8 ? pale : blend(flank, fur, smooth(-.2, .6, s))) : s < -.5 || (t > .7 && s < -.05) ? pale : blend(flank, fur, smooth(-.2, .6, s)),
    face: (t, s) => t > .93 ? 0x18120f : s < -.12 ? pale : blend(fur, flank, smooth(.5, .9, t)) }),
  deer: ({ scale = 1, back = 0x8a5f3a, flank = 0x9c7046, belly = 0xe2d4b8, rump = 0xf4eee2, leg = 0x7a573a, mane = null, crown = null, neckWide = 1, spots = false } = {}) => () => { const coatOf = hoofed(back, flank, belly, { leg, rump, mane }); return quadrupedShape({
    high: .86 * scale, long: .74 * scale, chest: [.13 * scale, .15 * scale, .21 * scale], loin: [.105 * scale, .12 * scale, .13 * scale, .012 * scale], hips: [.13 * scale, .13 * scale, .15 * scale, 1.02],
    neck: { long: .42 * scale, lift: 1, wide: .07 * scale * neckWide, deep: .086 * scale * neckWide, bow: .07 }, head: { long: .28 * scale, wide: .066 * scale, tall: .07 * scale, muzzle: [.032 * scale, .032 * scale], tilt: .5, eye: .012 * scale },
    ears: { long: .15 * scale, wide: .056 * scale, fur: flank, inner: 0xe9dccb, back: .5, splay: .85, turn: -.7, apart: .72, cup: .3 }, tail: { long: .14 * scale, thick: .034 * scale, lift: -1, bush: [.8, 1, .6, 0], flat: .6 },
    legs: { long: .6 * scale, thigh: [.04 * scale, .064 * scale], shin: .0165 * scale, foot: [.02 * scale, .026 * scale], bend: .045 }, grazes: true, crown: crown?.(scale),
    paint: (part, t, s, c) => spots && part === 'trunk' && s > .05 && s < .9 && t > .15 && t < .8 && speck(Math.floor(t * 30), Math.floor(c * 5 + s * 7)) > .72 ? 0xf2ece0 : coatOf(part, t, s, c), face: muzzled(flank, belly) }); },
  goat: () => quadrupedShape({ high: .78, long: .7, chest: [.15, .16, .22], loin: [.14, .14, .2], hips: [.14, .14, .17, .98], neck: { long: .26, lift: .95, wide: .08, deep: .1 },
    head: { long: .26, wide: .07, tall: .075, muzzle: [.036, .036], tilt: .45, eye: .012 }, ears: { long: .1, wide: .04, fur: 0x8f7a5c, inner: 0xd8c8ae, back: .6, splay: 1.1, turn: -.6, apart: .8, cup: .3 },
    tail: { long: .1, thick: .03, lift: .7, bush: [.9, 1, .5, 0] }, legs: { long: .5, thigh: [.05, .08], shin: .024, foot: [.028, .034], bend: .05 }, crown: horns({ reach: .42 }),
    paint: (part, t, s, c) => part !== 'leg' && part !== 'tail' && s > .82 ? 0x4a3d2c : hoofed(0x8f7a5c, 0xa39072, 0xe6dcc6, { leg: 0x4f4232 })(part, t, s, c), face: muzzled(0x8f7a5c, 0xe6dcc6, 0x2a211c) }),
  camel: () => quadrupedShape({ high: 1.78, long: 1.28, chest: [.27, .3, .42], loin: [.26, .26, .36], hips: [.24, .26, .3, .97], hump: [-.05, .36, .34], neck: { long: 1.05, lift: .95, wide: .11, deep: .15, bow: -.12 },
    head: { long: .52, wide: .1, tall: .11, muzzle: [.07, .068], tilt: .2, eye: .018 }, ears: { long: .09, wide: .04, fur: 0xc9a46c, inner: 0xe6d2a8, back: .5, splay: .8, turn: -.5, apart: .8, cup: .3 },
    tail: { long: .55, thick: .034, lift: -1.35, bush: [.8, .7, .6, 1, 0] }, legs: { long: 1.2, thigh: [.085, .13], shin: .044, foot: [.075, .09], bend: .035 }, sides: 14,
    paint: (part, t, s, c) => part === 'leg' ? blend(0xb8935c, 0xc9a46c, smooth(.3, .9, t)) : coat(0xc9a46c, 0xd4b27c, 0xe0c696, s), face: muzzled(0xc9a46c, 0xe0c696, 0x5a4634) }),
};

const smalls = {
  crab: () => crabShape({ paint: (part, t, s, c) => part === 'shell' ? (s < -.2 ? 0xf0d9b8 : blend(0xc5512e, 0x8f3a1f, speck(Math.floor(t * 9), Math.floor(c * 7)) * .6)) : part === 'claw' ? (t > .86 ? 0xf3e6d2 : 0xd45e30) : blend(0xc5512e, 0xe2a070, t) }),
  ghostcrab: () => crabShape({ wide: .045, claw: .8, paint: (part, t, s, c) => part === 'shell' ? (s < -.2 ? 0xf6eedb : blend(0xdcc9a0, 0xbfa77a, speck(Math.floor(t * 9), Math.floor(c * 7)) * .7)) : blend(0xdcc9a0, 0xf3e6c9, t) }),
  lizard: ({ back = 0xb89a64, band = 0x7a5e3a, belly = 0xeadfc0, long = .22, crest = 0 } = {}) => () => lizardShape({ long, crest, paint: (u, s) => s < -.3 ? belly : blend(back, band, Math.sin(u * 44) > .35 ? .8 : 0) }),
  butterfly: () => butterflyShape({ paint: (wing, t, c) => t > .86 || c > .8 || (wing === 'fore' && c < -.82) ? (speck(Math.floor(t * 20), Math.floor(c * 6)) > .6 ? 0xf2f2f2 : 0x1c1814) : wing === 'hind' && Math.hypot(t - .62, c * .5) < .13 ? 0x2a2420 : blend(0xffffff, 0xd8d8d8, smooth(.2, .0, t)) }),
};

/** Every breed, by name: a function that makes its shape. Made once each, when a level first needs one. */
export const BREEDS = Object.freeze({
  ...fishes, ...birds, ...hoppers, ...smalls,
  fox: quadrupeds.fox(), arcticfox: quadrupeds.fox({ fur: 0xf4f4f0, flank: 0xf0f0ec, pale: 0xffffff, sock: 0xe6e6e2, ear: 0xe9e9e4, earLong: .062, earWide: .04, snout: .9, brush: 1.1 }),
  fennec: quadrupeds.fox({ fur: 0xdcbf94, flank: 0xe6cfa6, pale: 0xfaf4e6, sock: 0xe6cfa6, ear: 0xd2b388, scale: .62, earLong: .19, earWide: .085, snout: .9 }),
  doe: quadrupeds.deer(), fallow: quadrupeds.deer({ spots: true, back: 0x9a6a3c, flank: 0xb07c48 }),
  stag: quadrupeds.deer({ scale: 1.3, back: 0x7a4f30, flank: 0x8f6540, mane: 0x4f3524, neckWide: 1.25, crown: scale => antlers({ reach: .5 * scale, points: 3, thick: .022 * scale }) }),
  reindeer: quadrupeds.deer({ scale: 1.12, back: 0x857667, flank: 0xa39583, belly: 0xe9e4da, leg: 0x75685a, mane: 0xeeeae2, neckWide: 1.3, crown: scale => antlers({ reach: .6 * scale, points: 3, thick: .023 * scale, brow: .5 }) }),
  goat: quadrupeds.goat, camel: quadrupeds.camel,
  lizard: smalls.lizard(), greenlizard: smalls.lizard({ back: 0x5f7f3a, band: 0x2f4420, belly: 0xd9e0a8, long: .18 }),
});

const kept = new Map();
/** The shape of a breed. One is made for all the levels that hold the breed: its geometry is shared, never disposed. */
export function shapeOf(breed) {
  if (!kept.has(breed)) kept.set(breed, BREEDS[breed]());
  return kept.get(breed);
}
