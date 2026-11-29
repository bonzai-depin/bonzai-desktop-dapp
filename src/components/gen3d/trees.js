import * as THREE from 'three';
import { PhysicalLightingModel, TSL } from 'three/webgpu';
import { Fn, abs, attribute, cameraViewMatrix, dFdx, dFdy, float, floor, fract, length, materialEnvIntensity, modelPosition, modelWorldMatrix, modelWorldMatrixInverse,
  normalLocal, normalView, normalViewGeometry, normalize, pmremTexture, positionView, positionViewDirection, saturate, sin, smoothstep, specularColor, specularF90, vec2, vec3, vec4 } from 'three/tsl';
import { randomSource, windClock, instanceColumn } from './foliage.js';
import { drawn, hookOf, pairHook, shared } from './gpu.js';

// Trees grown limb by limb. A trunk forks into scaffolds, scaffolds into
// branches and twigs; small sprig cards are set round the twigs, each facing
// its own way. Card normals are bent towards the crown's masses and depth in
// the canopy is baked to vertex colour, so a crown shades as one volume while
// its outline stays ragged and its limbs show through. One geometry per part
// and detail level is instanced across a whole forest.

const TAU = Math.PI * 2, GOLDEN = 2.39996, UP = [0, 1, 0];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a, fallback = UP) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : fallback; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const side = d => norm(cross(d, Math.abs(d[1]) > .92 ? [1, 0, 0] : UP), [1, 0, 0]);
const turn = (v, axis, angle) => { const c = Math.cos(angle), s = Math.sin(angle), k = cross(axis, v), d = dot(axis, v) * (1 - c); return [v[0] * c + k[0] * s + axis[0] * d, v[1] * c + k[1] * s + axis[1] * d, v[2] * c + k[2] * s + axis[2] * d]; };
/** Turns a direction towards the sky (away from it when negative). */
const lift = (dir, angle) => { const sky = sub(UP, times(dir, dir[1])), l = Math.hypot(sky[0], sky[1], sky[2]); return l < 1e-4 ? dir : norm(add(times(dir, Math.cos(angle)), sky, Math.sin(angle) / l)); };
// Sixteen limb phases with a per-card random in the fraction: one float carries both.
const phased = (phase, random) => (Math.floor(clamp(phase, 0, .999) * 16) + clamp(random, .02, .98)) / 16;

class Buffers {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.w = []; this.i = []; }
  get count() { return this.p.length / 3; }
  get triangles() { return this.i.length / 3; }
  vert(p, n, u, v, colour, wind) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(u, v); this.c.push(colour[0], colour[1], colour[2]); this.w.push(wind[0], wind[1], wind[2], wind[3]);
    return this.count - 1;
  }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    geometry.setAttribute('treeWind', new THREE.Float32BufferAttribute(this.w, 4));
    geometry.setIndex(this.i);
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    return geometry;
  }
}

// ── Growth ───────────────────────────────────────────────────────────────────
function along(shoot, t) {
  const run = clamp(t) * shoot.length;
  let i = 0;
  while (i < shoot.runs.length - 2 && shoot.runs[i + 1] < run) i++;
  const u = clamp((run - shoot.runs[i]) / Math.max(1e-6, shoot.runs[i + 1] - shoot.runs[i]));
  return { at: mix(shoot.pts[i], shoot.pts[i + 1], u), dir: norm(mix(shoot.dirs[i], shoot.dirs[i + 1], u)), sway: lerp(shoot.sway[i], shoot.sway[i + 1], u), bend: lerp(shoot.bend[i], shoot.bend[i + 1], u),
    rad: shoot.rad ? lerp(shoot.rad[i], shoot.rad[i + 1], u) : 0 };
}

/**
 * Grows the skeleton: every limb is a path with a radius, and the weights the
 * wind moves it by. `spec.limbs[level]` describes the limbs that leave a limb
 * of that level.
 */
export function growTree(spec, random) {
  const limbs = [];
  let groups = 0;
  const anywhere = () => { const y = random.range(-1, 1), a = random.range(0, TAU), r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  const leans = at => spec.flex * clamp(at[1] / spec.tall, 0, 1.2) ** 2;
  const grow = (start, heading, length, level, group, phase, sway0, own) => {
    const child = spec.limbs[level], steps = [], marks = [];
    if (level === 0) {
      // A trunk starts under the ground and has close rings at its foot, for the root flare.
      const foot = [.16, ...[.1, .16, .24, .34].map(step => step * Math.min(1, length / 2.6))], used = foot.reduce((a, b) => a + b, 0);
      steps.push(...foot);
      for (let i = 0; i < own.segments; i++) steps.push(Math.max(.05, length - used) / own.segments);
    } else for (let i = 0; i < own.segments; i++) steps.push(length / own.segments);
    const total = steps.reduce((a, b) => a + b, 0);
    // Where the children leave is settled first, so the limb can bend away from each as it passes.
    if (child) {
      const count = Math.round(lerp(child.count[0], child.count[1], random())), fork = Math.min(count, child.fork || 0), sides = count - fork;
      for (let k = 0; k < sides; k++) marks.push({ t: Math.min(.97, lerp(child.span[0], child.span[1], (k + random() * .7) / Math.max(1, sides - .3))), tip: false, k });
      for (let k = 0; k < fork; k++) marks.push({ t: 1, tip: true, k });
    }
    const spin = random() * TAU, forkSpin = random() * TAU, forks = marks.filter(mark => mark.tip).length;
    const reach = spec.limber * Math.min(1.3, length / (spec.tall * .35)) * .62 ** Math.max(0, level - 1);
    const shoot = { level, group, phase, length: total, pts: [start], dirs: [heading], runs: [0], bend: [leans(start)], sway: [sway0], kids: [], forked: forks > 0 };
    let at = start, dir = heading, run = 0;
    for (const step of steps) {
      const from = run / total;
      run += step;
      const t = run / total, wander = anywhere();
      if (own.curve) dir = lift(dir, (t <= .5 ? own.curve[0] : own.curve[1]) * step / total * 2);
      dir = norm([dir[0] + wander[0] * own.gnarl, dir[1] + wander[1] * own.gnarl * .6 + own.up, dir[2] + wander[2] * own.gnarl]);
      for (const mark of marks) {
        if (mark.tip || mark.t <= from || mark.t > t) continue;
        let out = turn(side(dir), dir, spin + mark.k * GOLDEN + (random() - .5) * .7);
        // Limbs off a leaning branch seldom grow straight down.
        if (level > 0 && out[1] < -.15 && random() < .75) out = norm([out[0], -out[1] * .5, out[2]]);
        mark.out = out;
        if (child.kink && level > 0) dir = norm(add(dir, out, -child.kink));
      }
      at = add(at, dir, step);
      shoot.pts.push(at); shoot.dirs.push(dir); shoot.runs.push(run); shoot.bend.push(leans(at)); shoot.sway.push(level ? sway0 + reach * t ** 1.6 : 0);
    }
    limbs.push(shoot);
    for (const mark of marks) {
      const here = along(shoot, mark.t);
      let out, angle;
      if (mark.tip) {
        const open = child.open || [.3, .6];
        out = turn(side(here.dir), here.dir, forkSpin + mark.k / forks * TAU + (random() - .5) * .6);
        angle = lerp(open[0], open[1], random()) * (forks === 1 ? .45 : 1);
      } else {
        const wanted = mark.out || side(here.dir);
        out = norm(sub(wanted, times(here.dir, dot(wanted, here.dir))), side(here.dir));
        angle = lerp(child.angle[0], child.angle[1], random());
      }
      let next = norm(add(times(here.dir, Math.cos(angle)), out, Math.sin(angle)));
      if (child.flat) next = norm([next[0], next[1] * (1 - child.flat), next[2]]);
      const long = length * lerp(child.length[0], child.length[1], random()) * (child.profile ? child.profile(mark.t) : 1);
      shoot.kids.push({ t: mark.t, shoot: grow(here.at, next, long, level + 1, level === 0 ? groups++ : group, level === 0 ? random() : phase, here.sway, child) });
    }
    return shoot;
  };
  const tilt = random() * TAU;
  const trunk = grow([0, -.16, 0], norm([Math.cos(tilt) * spec.lean, 1, Math.sin(tilt) * spec.lean]), spec.height + .16, 0, 0, 0, 0, { segments: spec.segments, gnarl: spec.gnarl, up: .06 });

  // Pipe model: a limb is as thick as everything it still feeds, tips first.
  const power = spec.pipe || 2.1;
  const sized = shoot => {
    for (const kid of shoot.kids) sized(kid.shoot);
    shoot.area = shoot.runs.map(run => { let area = .22 + (shoot.length - run) * 1.5; for (const kid of shoot.kids) if (kid.t >= run / shoot.length - 1e-4) area += kid.shoot.area[0]; return area; });
    return shoot.area[0];
  };
  const unit = spec.radius / sized(trunk) ** (1 / power);
  const fit = (shoot, scale) => {
    shoot.rad = shoot.area.map((area, i) => Math.max(.004, unit * area ** (1 / power) * scale * (shoot.level === 0 ? 1 + .14 * (1 - shoot.runs[i] / shoot.length) : 1)));
    for (const kid of shoot.kids) {
      // A branch is never as stout as the limb it leaves.
      const girth = along(shoot, kid.t).rad * .94, base = unit * kid.shoot.area[0] ** (1 / power) * scale;
      fit(kid.shoot, base > girth ? scale * girth / base : scale);
    }
  };
  fit(trunk, 1);
  return { limbs, groups, trunk };
}

// ── Meshing ──────────────────────────────────────────────────────────────────
const sidesFor = (radius, round) => Math.max(3, Math.round((radius < .03 ? 3 : radius < .06 ? 4 : radius < .1 ? 5 : radius < .16 ? 7 : 9) * round));

/** A limb as a tube: rings carried along the path without twisting, bark tiled in whole turns. */
function tube(g, shoot, sides, { step = 1, head = 0, tile = 1.2, swell, shade } = {}) {
  const last = shoot.pts.length - 1, keep = [];
  for (let i = 0; i <= last; i++) if (i < head || i === last || (i - head) % step === 0) keep.push(i);
  const turns = Math.max(1, Math.round(TAU * (shoot.rad[0] + shoot.rad[last]) * .5 / tile)), first = g.count;
  let normal = side(norm(sub(shoot.pts[1], shoot.pts[0]))), run = 0;
  keep.forEach((i, ring) => {
    const tangent = norm(sub(shoot.pts[keep[Math.min(keep.length - 1, ring + 1)]], shoot.pts[keep[Math.max(0, ring - 1)]]));
    normal = norm(sub(normal, times(tangent, dot(normal, tangent))), side(tangent));
    const binormal = cross(tangent, normal), tone = shade ? shade(i) : 1;
    if (ring) run += Math.hypot(...sub(shoot.pts[i], shoot.pts[keep[ring - 1]]));
    for (let k = 0; k <= sides; k++) {
      const a = k % sides / sides * TAU, out = add(times(normal, Math.cos(a)), binormal, Math.sin(a));
      g.vert(add(shoot.pts[i], out, shoot.rad[i] * (swell ? swell(i, a) : 1)), out, k / sides * turns, run / tile / 2, [tone, tone, tone], [shoot.bend[i], shoot.sway[i], phased(shoot.phase, .5), 0]);
    }
    if (ring) for (let k = 0; k < sides; k++) { const a = first + (ring - 1) * (sides + 1) + k, b = a + sides + 1; g.quad(a, a + 1, b + 1, b); }
  });
  // A limb that ends thick (where it forks) is closed, so a view from above never looks into it.
  if (shoot.rad[last] > .02) {
    const rim = first + (keep.length - 1) * (sides + 1), tip = g.vert(add(shoot.pts[last], shoot.dirs[last], shoot.rad[last] * .5), shoot.dirs[last], .5, run / tile / 2, [1, 1, 1], [shoot.bend[last], shoot.sway[last], phased(shoot.phase, .5), 0]);
    for (let k = 0; k < sides; k++) g.i.push(rim + k, rim + k + 1, tip);
  }
}

/** One flat spray: its foot on the twig, its far edge hanging by `droop`. */
function card(g, cards, group, base, axis, normal, length, width, rect, o) {
  const across = norm(cross(axis, normal)), face = norm(cross(across, axis)), first = g.count;
  for (let t = 0; t < 2; t++) for (let column = 0; column < 2; column++) {
    const s = column - .5;
    g.vert(add(add(add(base, axis, length * t), across, width * s), face, -o.droop * length * t), norm(add(face, axis, 2 * o.droop * t)),
      rect[0] + (o.flip ? .5 - s : .5 + s) * rect[2], rect[1] + t * rect[3], [1, 1, 1],
      [o.bend, o.sway + (o.whip || 0) * t, phased(o.phase, o.random), o.flutter * (s * 2 * (.35 + t) + .35 * t)]);
  }
  g.quad(first, first + 1, first + 3, first + 2);
  cards.push({ first, count: 4, centre: add(base, axis, length * .55), normal: face, area: length * width, group });
}

/**
 * A rib with a blade down each side, pitched like a roof: a bough or a frond
 * built this way has body from every angle, where one flat card vanishes edge-on.
 */
function tent(g, cards, group, pts, widthAt, pitch, o) {
  const first = g.count, rows = pts.length;
  let length = 0, area = 0;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1), dir = norm(sub(pts[Math.min(rows - 1, i + 1)], pts[Math.max(0, i - 1)])), across = norm(cross(dir, UP), [1, 0, 0]), up = norm(cross(across, dir)), width = widthAt(t);
    if (i) { const step = Math.hypot(...sub(pts[i], pts[i - 1])); length += step; area += step * width * 2; }
    for (const s of [-1, 0, 1]) {
      const tone = o.shade(t, s);
      g.vert(add(add(pts[i], across, s * width * Math.cos(pitch)), up, -Math.abs(s) * width * Math.sin(pitch)), norm(add(times(up, Math.cos(pitch)), across, s * Math.sin(pitch))),
        o.rect[0] + (.5 + s * .5) * o.rect[2], o.rect[1] + t * o.rect[3], [tone, tone, tone],
        [o.bend(pts[i]), o.sway * t ** 1.6, phased(o.phase, o.random), o.flutter * s * t]);
    }
    if (i) for (let k = 0; k < 2; k++) { const a = first + (i - 1) * 3 + k; g.quad(a, a + 1, a + 4, a + 3); }
  }
  cards.push({ first, count: rows * 3, centre: pts[Math.floor(rows / 2)], normal: UP, area, group });
  return length;
}

const GREENS = [[1, 1, 1], [1.1, 1.05, .84], [.9, .98, .94], [1.02, 1.02, .9]];

/**
 * Shades a set of cards as one volume. Normals are bent from each card's own
 * face towards the way out of its limb's mass and of the whole crown; how deep
 * a card sits (leaf area between it and the open air, counted on a coarse
 * grid) is baked into its colour.
 */
function finishCanopy(g, cards, groups, { bend = .7, dark = .5, tints = GREENS, seed = 1, squash = 1 } = {}) {
  if (!cards.length) return;
  const random = randomSource(seed), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const centre = [0, 0, 0], masses = Array.from({ length: Math.max(1, groups) }, () => [0, 0, 0, 0]);
  let total = 0;
  for (const item of cards) {
    const mass = masses[item.group % masses.length];
    for (let k = 0; k < 3; k++) { centre[k] += item.centre[k] * item.area; mass[k] += item.centre[k] * item.area; low[k] = Math.min(low[k], item.centre[k]); high[k] = Math.max(high[k], item.centre[k]); }
    mass[3] += item.area; total += item.area;
  }
  for (let k = 0; k < 3; k++) centre[k] /= total;
  for (const mass of masses) for (let k = 0; k < 3; k++) mass[k] = mass[3] ? mass[k] / mass[3] : centre[k];
  const size = 11, span = [0, 1, 2].map(k => Math.max(.2, (high[k] - low[k]) / size)), density = new Float32Array(size ** 3), face = (span[0] * span[1] * span[2]) ** (2 / 3);
  const slot = p => { const x = Math.floor((p[0] - low[0]) / span[0]), y = Math.floor((p[1] - low[1]) / span[1]), z = Math.floor((p[2] - low[2]) / span[2]); return x < 0 || y < 0 || z < 0 || x >= size || y >= size || z >= size ? -1 : (z * size + y) * size + x; };
  for (const item of cards) { const at = slot(item.centre); if (at >= 0) density[at] += item.area * .5 / face; }
  const stride = Math.min(...span), outOf = (p, mass) => norm(mix(norm([p[0] - mass[0], (p[1] - mass[1]) * squash, p[2] - mass[2]]), norm([p[0] - centre[0], (p[1] - centre[1]) * squash, p[2] - centre[2]]), .45));
  for (const item of cards) {
    const mass = masses[item.group % masses.length], outward = outOf(item.centre, mass);
    let thick = 0;
    for (let s = 1; s <= 7; s++) {
      const a = slot(add(item.centre, outward, s * stride)), b = slot(add(item.centre, UP, s * stride));
      thick += (a >= 0 ? density[a] * .6 : 0) + (b >= 0 ? density[b] * .22 : 0);
    }
    // Leaves in the open are the young, lighter ones.
    const open = Math.exp(-thick * .42), shade = lerp(dark, 1, open) * (.86 + random() * .26), tint = tints[Math.floor(random() * tints.length)], fresh = .94 + open * .12;
    for (let v = item.first; v < item.first + item.count; v++) {
      const away = outOf([g.p[v * 3], g.p[v * 3 + 1], g.p[v * 3 + 2]], mass);
      let n = [g.n[v * 3], g.n[v * 3 + 1], g.n[v * 3 + 2]];
      if (dot(n, away) < 0) n = times(n, -1);
      n = norm(mix(n, away, bend));
      g.n[v * 3] = n[0]; g.n[v * 3 + 1] = n[1]; g.n[v * 3 + 2] = n[2];
      g.c[v * 3] *= shade * tint[0] * fresh; g.c[v * 3 + 1] *= shade * tint[1] * fresh; g.c[v * 3 + 2] *= shade * tint[2];
    }
  }
}

// ── Species ──────────────────────────────────────────────────────────────────
// `limbs`: deepest limb level given bark; `keep`: share of the sprays kept, and
// `grow` how much the kept ones enlarge to hold the crown's density.
const DETAIL = {
  hero: { limbs: 2, step: 1, keep: .62, grow: 1.2, round: 1 },
  mid: { limbs: 1, step: 2, keep: .18, grow: 1.9, round: .6 },
  far: { limbs: 0, step: 3, keep: .065, grow: 2.9, round: .5 },
};
const CELLS = [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]];

const BROADLEAF = {
  height: 2, radius: .16, segments: 6, gnarl: .04, lean: .05, flare: .6, lobes: 5, tall: 5.2, flex: .08, limber: .16,
  limbs: [
    // The stem divides into ascending scaffolds, with a couple of limbs below the fork.
    { count: [5, 6], fork: 3, open: [.36, .6], span: [.62, .92], angle: [.65, .95], length: [.9, 1.12], up: .03, gnarl: .09, segments: 7, curve: [-.08, .4], profile: t => (t < .97 ? .76 : 1) },
    { count: [6, 8], fork: 2, open: [.3, .6], span: [.2, .93], angle: [.6, 1.05], length: [.36, .5], up: .02, gnarl: .13, segments: 4, curve: [.15, -.22], kink: .16, profile: t => 1.2 - .45 * t },
    { count: [4, 5], fork: 1, span: [.2, .95], angle: [.55, 1], length: [.36, .52], up: 0, gnarl: .18, segments: 2, curve: [.05, -.3], kink: .2 },
  ],
  leaves: { size: [.55, .76], every: .3, level: 2, from: .15, tips: 2, droop: .14, hang: .3, flutter: .028, whip: .035, bend: .7, dark: .5, splay: .85, wild: .8 },
};

function broadleaf(seed, detail, variant) {
  const stretch = [1, .88, 1.1][variant % 3], spec = { ...BROADLEAF, height: BROADLEAF.height * stretch, tall: BROADLEAF.tall * stretch, radius: BROADLEAF.radius * lerp(1, stretch, .5) };
  const lod = DETAIL[detail], bark = new Buffers(), foliage = new Buffers(), cards = [], leaf = spec.leaves, deepest = spec.limbs.length;
  const { limbs, groups } = growTree(spec, randomSource(seed + variant * 1013));
  const reach = Math.max(.12, spec.radius * 1.15), flareTurn = seed % 7;
  for (const limb of limbs) {
    if (limb.level > lod.limbs) continue;
    const trunk = limb.level === 0;
    tube(bark, limb, limb.level > 1 ? 3 : sidesFor(limb.rad[0], lod.round), {
      step: limb.level > 1 ? 2 : lod.step, head: trunk ? (detail === 'hero' ? 5 : 3) : 0,
      // Root flare: the stem widens into buttresses as it meets the ground. A collar where a limb leaves its parent.
      swell: trunk ? (i, a) => { const near = Math.exp(-Math.max(0, limb.pts[i][1] + .04) / reach); return 1 + spec.flare * near * (1 + (.35 + .5 * near) * Math.cos(spec.lobes * a + flareTurn)); } : i => (i === 0 ? 1.3 : 1),
      shade: trunk ? i => .66 + .34 * smooth(0, .5, limb.pts[i][1]) : null,
    });
  }
  const bearing = limbs.filter(limb => limb.level >= leaf.level), tips = bearing.map(limb => limb.pts[limb.pts.length - 1]);
  const centre = times(tips.reduce((sum, tip) => add(sum, tip), [0, 0, 0]), 1 / Math.max(1, tips.length));
  const masses = Array.from({ length: Math.max(1, groups) }, (_, group) => { const own = bearing.filter(limb => limb.group === group).map(limb => limb.pts[limb.pts.length - 1]); return own.length ? times(own.reduce((sum, tip) => add(sum, tip), [0, 0, 0]), 1 / own.length) : centre; });
  // Both streams are drawn for every spray, kept or not, so each detail level is a thinning of the same crown.
  const vary = randomSource(seed + variant * 1013 + 7), pick = randomSource(seed + variant * 1013 + 13);
  // One small spray: it leaves its twig at an angle, any way round it, reaches for the open air and hangs by its own weight.
  const sprayAt = (limb, t, index, tip) => {
    const jitter = norm([vary.range(-1, 1), vary.range(-1, 1), vary.range(-1, 1)]), size = vary(), cell = vary(), roll = vary(), spin = vary(), chosen = pick() < lod.keep;
    if (!chosen) return;
    const here = along(limb, t), outward = norm(mix(norm(sub(here.at, masses[limb.group])), norm(sub(here.at, centre)), .4));
    const radial = turn(side(here.dir), here.dir, index * GOLDEN + spin * 1.3), lean = tip ? (index ? leaf.splay * .7 : .12) : leaf.splay * (.7 + roll * .5), c = Math.cos(lean), s = Math.sin(lean);
    const axis = norm([here.dir[0] * c + radial[0] * s + outward[0] * .3, here.dir[1] * c + radial[1] * s + outward[1] * .3 - leaf.hang, here.dir[2] * c + radial[2] * s + outward[2] * .3]);
    const facing = [outward[0] * .55 + jitter[0] * leaf.wild, outward[1] * .55 + .5 + jitter[1] * leaf.wild, outward[2] * .55 + jitter[2] * leaf.wild];
    const long = lerp(leaf.size[0], leaf.size[1], size) * lod.grow;
    card(foliage, cards, limb.group, add(here.at, axis, -long * .04), axis, norm(sub(facing, times(axis, dot(facing, axis))), side(axis)), long, long, CELLS[Math.floor(cell * CELLS.length)],
      { droop: leaf.droop * (.5 + roll), bend: here.bend, sway: here.sway, phase: limb.phase, random: roll, flutter: leaf.flutter, flip: roll > .5, whip: leaf.whip });
  };
  for (const limb of bearing) {
    // Limbs that carry twigs of their own are thinner in leaf: the twigs do the work.
    const every = leaf.every * (limb.level < deepest ? 1.7 : 1);
    let index = Math.floor(vary() * 8);
    for (let s = limb.length * leaf.from + vary() * every; s < limb.length * .95; s += every * (.7 + vary() * .6)) sprayAt(limb, s / limb.length, index++, false);
    for (let k = 0; k < leaf.tips; k++) sprayAt(limb, 1, k, true);
  }
  finishCanopy(foliage, cards, groups, { bend: leaf.bend, dark: leaf.dark, seed: seed + 31 });
  return { bark, foliage };
}

/** A straight stem as a limb record, so `tube` and the wind treat it like a grown one. */
function stem(points, radiusAt, flex, tall) {
  const runs = [0];
  for (let i = 1; i < points.length; i++) runs.push(runs[i - 1] + Math.hypot(...sub(points[i], points[i - 1])));
  return { level: 0, phase: 0, length: runs[runs.length - 1], pts: points, runs, dirs: points.map((p, i) => norm(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]))),
    rad: points.map((_, i) => radiusAt(runs[i] / runs[runs.length - 1])), bend: points.map(p => flex * clamp(p[1] / tall, 0, 1.2) ** 2), sway: points.map(() => 0) };
}

function conifer(seed, detail, snowy) {
  const random = randomSource(seed), bark = new Buffers(), foliage = new Buffers(), cards = [], tall = 5.4, flex = .06;
  const whorls = { hero: 13, mid: 9, far: 6 }[detail], boughs = { hero: 6, mid: 5, far: 4 }[detail], rows = { hero: 5, mid: 3, far: 3 }[detail];
  const rings = detail === 'hero' ? 8 : 4, trunk = stem(Array.from({ length: rings }, (_, i) => [0, -.16 + (tall + .1) * (i / (rings - 1)) ** 1.2, 0]), t => .012 + .15 * (1 - t) ** .85, flex, tall);
  tube(bark, trunk, { hero: 7, mid: 5, far: 4 }[detail], { swell: i => (i === 0 ? 1.5 : 1), shade: i => .66 + .34 * smooth(0, .5, trunk.pts[i][1]) });
  const leans = p => flex * clamp(p[1] / tall, 0, 1.2) ** 2;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), y = lerp(.95, tall - .25, t ** .92), reach = 1.75 * (1 - t * .88), offset = random.range(0, TAU);
    for (let b = 0; b < boughs; b++) {
      const angle = offset + b / boughs * TAU + random.range(-.25, .25), out = [Math.cos(angle), 0, Math.sin(angle)], long = reach * random.range(.82, 1.12), droop = random.range(.3, .46), roll = random();
      // A bough goes out and down under its own weight, then lifts at the tip.
      const path = Array.from({ length: rows }, (_, i) => { const s = i / (rows - 1); return [out[0] * long * s, y + long * (-droop * s * 1.5 + droop * .9 * s * s), out[2] * long * s]; });
      tent(foliage, cards, w, path, s => long * (.16 + .34 * Math.sin(Math.PI * Math.min(1, .12 + s * .98)) ** .7), .5, {
        rect: [0, 0, 1, 1], bend: leans, sway: .1 * long, phase: random(), random: roll, flutter: .012,
        // The ridge carries the snow; the skirts of a bough stay in its own shade.
        shade: (s, edge) => (edge ? .62 : snowy ? 1.55 + .4 * s : .95 + .15 * s),
      });
      if (detail === 'hero') {
        // Branchlets hang like a comb under the bough, which closes the view through the tree.
        const at = path[Math.floor(rows / 2)], hang = long * .42;
        card(foliage, cards, w, at, [0, -1, 0], [-out[2], 0, out[0]], hang, long * .55, [0, 0, 1, 1], { droop: 0, bend: leans(at), sway: .05 * long, phase: random(), random: roll, flutter: .01, flip: false, whip: .03 });
        foliage.c.splice(-12, 12, ...Array(12).fill(.55));
      }
    }
  }
  finishCanopy(foliage, cards, whorls, { bend: .42, dark: .55, tints: [[1, 1, 1]], seed: seed + 31, squash: .3 });
  return { bark, foliage };
}

function palm(seed, detail) {
  const random = randomSource(seed), bark = new Buffers(), foliage = new Buffers(), cards = [], tall = 4.6, flex = .12;
  const lean = random.range(0, TAU), reach = random.range(.5, .8), rings = detail === 'hero' ? 11 : 5, points = Array.from({ length: rings }, (_, i) => { const t = i / (rings - 1); return [Math.cos(lean) * reach * t * t, -.16 + (tall + .16) * t, Math.sin(lean) * reach * t * t]; });
  // Thicker at the foot and again under the crown, where the old frond bases sit.
  const trunk = stem(points, t => .15 + .09 * Math.exp(-t * 9) + .035 * smooth(.8, 1, t), flex, tall);
  tube(bark, trunk, { hero: 8, mid: 6, far: 4 }[detail], { shade: i => .7 + .3 * smooth(0, .5, trunk.pts[i][1]) });
  const top = points[points.length - 1], fronds = { hero: 22, mid: 14, far: 9 }[detail], rows = { hero: 7, mid: 4, far: 3 }[detail], leans = p => flex * clamp(p[1] / tall, 0, 1.2) ** 2;
  for (let f = 0; f < fronds; f++) {
    // Young fronds stand in the crown's heart; the oldest hang against the stem.
    const age = (f + random() * .6) / fronds, angle = f * GOLDEN, elevation = lerp(1.15, -.5, age), long = lerp(1.7, 2.5, Math.sin(age * Math.PI)) * random.range(.9, 1.1), path = [top];
    let dir = [Math.cos(angle) * Math.cos(elevation), Math.sin(elevation), Math.sin(angle) * Math.cos(elevation)], at = top;
    for (let i = 1; i < rows; i++) { at = add(at, dir, long / (rows - 1)); path.push(at); dir = norm(add(dir, UP, -(.2 + age * .25) * 5 / rows)); }
    tent(foliage, cards, f % 4, path, s => .46 * Math.sin(Math.PI * Math.min(1, .08 + s * .9)) ** .55, .55, {
      rect: [0, 0, 1, 1], bend: leans, sway: .16, phase: random(), random: random(), flutter: .03, shade: (s, edge) => (edge ? .7 : 1) * (age > .85 ? .8 : 1),
    });
  }
  finishCanopy(foliage, cards, 4, { bend: .25, dark: .6, tints: [[1, 1, 1], [1.08, 1.02, .86]], seed: seed + 31 });
  return { bark, foliage };
}

export const TREE_KINDS = Object.freeze(['broadleaf', 'pine', 'palm']);
export const TREE_DETAILS = Object.freeze(Object.keys(DETAIL));

/**
 * Bark and foliage geometry for one kind of tree, about 5 m tall at scale 1
 * and rooted at the origin. Each detail level thins the same tree, so a
 * forest can swap levels by distance without changing its silhouette.
 */
export function treeModel(kind, { detail = 'hero', variant = 0, seed = 7, snowy = false } = {}) {
  if (!DETAIL[detail]) throw new Error(`Unknown tree detail: ${detail}`);
  const parts = kind === 'pine' ? conifer(seed + variant * 1013, detail, snowy) : kind === 'palm' ? palm(seed + variant * 1013, detail) : broadleaf(seed, detail, variant);
  return { bark: parts.bark.geometry(), foliage: parts.foliage.geometry(), cards: kind === 'pine' ? 'needle' : kind === 'palm' ? 'frond' : 'sprig', triangles: parts.bark.triangles + parts.foliage.triangles };
}

// ── Wind and light ───────────────────────────────────────────────────────────
// Three motions add up, applied in world space after the instance transform so
// a gust front crosses a row of trees one by one: the whole plant leans from
// its foot (treeWind.x), each limb sways with its own phase (y), and leaves
// rock along their normal (w). Bark and leaves carry the same weights, so a
// twig and its leaves move together.
const WIND_PARS = `
uniform float uWindTime;
attribute vec4 treeWind;
const vec2 windVector = vec2( 0.27, 0.15 );
float windAt( vec2 place ) {
  float steady = length( windVector );
  vec2 heading = windVector / steady;
  float along = dot( place, heading ), across = dot( place, vec2( - heading.y, heading.x ) );
  // Gust fronts a few tens of metres apart, bent so they are not ruler-straight, under slow lulls.
  float front = sin( along * 0.11 - uWindTime * 0.9 + sin( across * 0.07 + uWindTime * 0.13 ) * 1.7 ) * 0.5 + 0.5;
  float lull = sin( along * 0.031 - uWindTime * 0.23 + across * 0.02 ) * 0.5 + 0.5;
  float flutter = sin( along * 0.9 - uWindTime * 3.1 + across * 0.6 ) * 0.5 + 0.5;
  return steady * ( 0.5 + 0.5 * ( front * lull * 2.2 + flutter * 0.25 ) );
}`;
const WIND_PROJECT = `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  vec3 treeRoot = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  float treeSize = length( mat3( modelMatrix ) * instanceMatrix[ 1 ].xyz );
  vec3 treeOut = normalize( mat3( modelMatrix ) * ( mat3( instanceMatrix ) * normal ) );
#else
  vec3 treeRoot = modelMatrix[ 3 ].xyz;
  float treeSize = length( modelMatrix[ 1 ].xyz );
  vec3 treeOut = normalize( mat3( modelMatrix ) * normal );
#endif
vec4 treeWorld = modelMatrix * mvPosition;
{
  vec2 treeDir = normalize( windVector ), treeSide = vec2( - treeDir.y, treeDir.x );
  float treeRandom = fract( treeWind.z * 16.0 );
  float treeTurn = fract( sin( dot( treeRoot.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2832;
  float treeLimb = floor( treeWind.z * 16.0 ) * 0.3927 + treeTurn;
  float treeGust = windAt( treeRoot.xz ), treeHere = windAt( treeWorld.xz );
  treeWorld.xz += ( treeDir * ( 0.8 + 0.2 * sin( uWindTime * 1.1 + treeTurn ) ) + treeSide * ( 0.3 * sin( uWindTime * 0.83 + treeTurn * 1.7 ) ) ) * ( treeGust * treeWind.x * treeSize * 3.0 );
  float treeSway = treeWind.y * treeSize * treeHere * 3.0;
  treeWorld.xz += treeDir * ( treeSway * ( 0.55 + 0.45 * sin( uWindTime * 1.9 + treeLimb ) ) ) + treeSide * ( treeSway * 0.4 * sin( uWindTime * 2.6 + treeLimb * 1.3 ) );
  treeWorld.y += treeSway * ( 0.35 * sin( uWindTime * 2.3 + treeLimb * 0.7 ) - 0.2 );
  float treeRate = mix( 10.0, 2.6, clamp( abs( treeWind.w ) * 8.0, 0.0, 1.0 ) );
  float treeBeat = sin( uWindTime * treeRate + treeRandom * 37.0 + treeLimb ) + 0.5 * sin( uWindTime * treeRate * 1.7 + treeRandom * 61.0 );
  treeWorld.xyz += treeOut * ( treeWind.w * treeSize * treeBeat * ( treeHere * 3.0 + 0.07 ) );
}
mvPosition = viewMatrix * treeWorld;
gl_Position = projectionMatrix * mvPosition;`;

// Leaves. On top of the standard light: a wrap term so the crown's terminator
// is soft, and light coming through the blade. A blade lit on the side turned
// away from the eye shows that light through itself (its own face decides, not
// the crown's bent normal), most of all looking towards the sun. Shadows still
// apply: they are in directLight.color by then.
const LEAF_LIGHT = `
void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  float leafNl = dot( geometryNormal, directLight.direction );
  float leafWrap = saturate( ( leafNl + 0.6 ) / 1.6 ) - saturate( leafNl );
  float leafToSun = saturate( dot( geometryViewDir, - directLight.direction ) );
  float leafGlow = leafToSun * leafToSun * leafToSun * ( 0.45 + 0.55 * saturate( 0.4 - leafNl ) );
  float leafBack = saturate( - dot( leafFace, directLight.direction ) );
  vec3 leafTint = material.diffuseContribution * vec3( 1.5, 1.45, 0.42 );
  reflectedLight.directDiffuse += directLight.color * leafTint * ( ( leafWrap * 0.7 + leafGlow + leafBack * ( 0.7 + 0.5 * leafToSun ) ) * LEAF_THRU * RECIPROCAL_PI );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf`;

// ── The same wind and light for the node renderer (gpu.js) ──────────────────
// The wind above, term for term: the same three motions from the same clock and the same vertex weights.
const HEADING = [.27, .15], STEADY = Math.hypot(...HEADING), ALONG = HEADING.map(v => v / STEADY);
const windAt = (place, time) => {
  const along = place.dot(vec2(ALONG[0], ALONG[1])), across = place.dot(vec2(-ALONG[1], ALONG[0]));
  const front = sin(along.mul(.11).sub(time.mul(.9)).add(sin(across.mul(.07).add(time.mul(.13))).mul(1.7))).mul(.5).add(.5);
  const lull = sin(along.mul(.031).sub(time.mul(.23)).add(across.mul(.02))).mul(.5).add(.5);
  const flutter = sin(along.mul(.9).sub(time.mul(3.1)).add(across.mul(.6))).mul(.5).add(.5);
  return front.mul(lull).mul(2.2).add(flutter.mul(.25)).mul(.5).add(.5).mul(STEADY);
};

function treeWindNodes(material) {
  const before = drawn.position(material), time = shared(windClock);
  material.positionNode = Fn(({ object }) => {
    // Three places the instance after this has run. The wind blows across the world, so the tree is placed here
    // first to find where the wind meets it, and what the wind adds is brought back to the model's own space.
    const weights = attribute('treeWind', 'vec4'), stands = instanceColumn(object, 3), axes = stands ? [0, 1, 2].map(column => instanceColumn(object, column).xyz) : null;
    const placed = at => (axes ? axes[0].mul(at.x).add(axes[1].mul(at.y)).add(axes[2].mul(at.z)) : at);
    const turned = direction => modelWorldMatrix.mul(vec4(direction, 0)).xyz;
    const root = stands ? modelWorldMatrix.mul(vec4(stands.xyz, 1)).xyz : modelPosition;
    const size = length(turned(axes ? axes[1] : vec3(0, 1, 0))), out = normalize(turned(placed(normalLocal)));
    const world = modelWorldMatrix.mul(vec4(stands ? placed(before).add(stands.xyz) : before, 1)).xyz;
    const downwind = vec2(ALONG[0], ALONG[1]), crosswind = vec2(-ALONG[1], ALONG[0]);
    const random = fract(weights.z.mul(16)), own = fract(sin(root.xz.dot(vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.2832), limb = floor(weights.z.mul(16)).mul(.3927).add(own);
    const gust = windAt(root.xz, time), here = windAt(world.xz, time);
    // The whole plant leans from its foot.
    const lean = downwind.mul(sin(time.mul(1.1).add(own)).mul(.2).add(.8)).add(crosswind.mul(sin(time.mul(.83).add(own.mul(1.7))).mul(.3))).mul(gust.mul(weights.x).mul(size).mul(3));
    // Each limb sways with its own phase, and dips as it goes.
    const sway = weights.y.mul(size).mul(here).mul(3);
    const swing = downwind.mul(sway.mul(sin(time.mul(1.9).add(limb)).mul(.45).add(.55))).add(crosswind.mul(sway.mul(.4).mul(sin(time.mul(2.6).add(limb.mul(1.3))))));
    const dip = sway.mul(sin(time.mul(2.3).add(limb.mul(.7))).mul(.35).sub(.2));
    // Leaves rock along their normal: slowly where they are held firmly, fast where they are loose.
    const rate = abs(weights.w).mul(8).clamp(0, 1).mix(float(10), float(2.6));
    const beat = sin(time.mul(rate).add(random.mul(37)).add(limb)).add(sin(time.mul(rate).mul(1.7).add(random.mul(61))).mul(.5));
    const moved = vec3(lean.x.add(swing.x), dip, lean.y.add(swing.y)).add(out.mul(weights.w.mul(size).mul(beat).mul(here.mul(3).add(.07))));
    const within = modelWorldMatrixInverse.mul(vec4(moved, 0)).xyz;
    return before.add(axes ? vec3(...axes.map(axis => axis.dot(within).div(axis.dot(axis)))) : within);
  })();
}

const { diffuseContribution, specularColorBlended } = TSL;

// `LEAF_LIGHT` and the edits beside it, as the lighting model the node renderer runs for a leaf.
class LeafLight extends PhysicalLightingModel {
  constructor(thru) { super(); this.thru = thru; }
  start(builder) {
    // The blade's own face, whichever way the crown's bent normal points.
    this.face = normalize(dFdx(positionView).cross(dFdy(positionView))).toVar('leafFace');
    // No mirror-like glints off leaves seen from behind their shading normal.
    const facing = smoothstep(-.1, .35, normalView.dot(positionViewDirection)).mul(.5).toVar('leafFacing');
    specularColor.mulAssign(facing); specularColorBlended.mulAssign(facing); specularF90.mulAssign(facing);
    // The lights are run from here, so the leaf is ready for them first.
    super.start(builder);
  }
  direct(light, builder) {
    super.direct(light, builder);
    const { lightDirection, lightColor, reflectedLight } = light;
    const nl = normalView.dot(lightDirection), toSun = saturate(positionViewDirection.dot(lightDirection.negate()));
    const wrap = saturate(nl.add(.6).div(1.6)).sub(saturate(nl)), glow = toSun.mul(toSun).mul(toSun).mul(saturate(nl.negate().add(.4)).mul(.55).add(.45));
    const back = saturate(this.face.dot(lightDirection).negate());
    reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseContribution).mul(vec3(1.5, 1.45, .42)).mul(wrap.mul(.7).add(glow).add(back.mul(toSun.mul(.5).add(.7))).mul(this.thru / Math.PI)));
  }
  indirect(builder) {
    super.indirect(builder);
    // Some of the sky's light comes through the leaf from behind.
    const sky = builder.material.envMap ?? builder.environmentNode?.value ?? null;
    if (!sky?.isTexture) return;
    const behind = pmremTexture(sky, this.face.negate().transformDirection(cameraViewMatrix), float(1));
    builder.context.reflectedLight.indirectDiffuse.addAssign(diffuseContribution.mul(vec3(1.5, 1.45, .42)).mul(behind.rgb).mul(materialEnvIntensity).mul(this.thru * .5));
  }
}

function leafNodes(material, thru) {
  // Both faces of a card shade with the crown's bent normal: the normal as the geometry has it.
  material.normalNode = normalViewGeometry;
  // Not a slot three lists: the node renderer copies whatever a material carries onto the node material it draws with,
  // and that material asks itself for its lighting model.
  material.setupLightingModel = () => new LeafLight(thru);
}

function patch(material, key, edit, nodes = null) {
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => { before?.call(material, shader, renderer); edit(shader); };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|${key}`;
  // The node renderer takes a shadow from the material that casts it, never from a depth material.
  if (nodes && !material.isMeshDepthMaterial && !material.isMeshDistanceMaterial) { nodes(material); pairHook(material, under); }
  return material;
}

/** Gives a material the tree's wind. Its geometry must carry `treeWind`. */
export function applyTreeWind(material) {
  // Wind takes over the vertex stage that wear reads its height from, and bark is a photograph of weathered wood already.
  material.userData.weathering = false;
  return patch(material, 'tree-wind', shader => {
    shader.uniforms.uWindTime = windClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${WIND_PARS}`).replace('#include <project_vertex>', WIND_PROJECT);
  }, treeWindNodes);
}

/**
 * Leaf material for tree cards, with its shadow material. `thru` is how much
 * light passes through a blade: needles let little by, broad leaves a lot.
 */
export function leafMaterial(map, { thru = .85, cutoff = .35 } = {}) {
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: cutoff, side: THREE.DoubleSide, vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: .5 });
  applyTreeWind(material);
  patch(material, `leaf-${thru}`, shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define LEAF_THRU ${thru.toFixed(3)}\nvec3 leafFace = vec3( 0.0, 0.0, 1.0 );`)
      // Both faces of a card shade with the crown's bent normal: the back-face flip is left out.
      .replace('#include <normal_fragment_begin>', `${THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')}\nleafFace = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`)
      // No mirror-like glints off leaves seen from behind their shading normal.
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        { float leafFacing = smoothstep( - 0.1, 0.35, dot( normal, normalize( vViewPosition ) ) ) * 0.5;
          material.specularColor *= leafFacing; material.specularColorBlended *= leafFacing; material.specularF90 *= leafFacing; }`)
      // Some of the sky's light comes through the leaf from behind.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef USE_ENVMAP
          reflectedLight.indirectDiffuse += material.diffuseContribution * vec3( 1.5, 1.45, 0.42 ) * getIBLIrradiance( - leafFace ) * ( LEAF_THRU * 0.5 * RECIPROCAL_PI );
        #endif`);
  }, leaf => leafNodes(leaf, thru));
  const depth = applyTreeWind(new THREE.MeshDepthMaterial({ map, alphaTest: cutoff, side: THREE.DoubleSide }));
  return { material, depth };
}
