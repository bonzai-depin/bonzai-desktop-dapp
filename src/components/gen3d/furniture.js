// What stands in a room, built the way a joiner, an upholsterer and a potter
// build it. A model asked for a house spends its answer on walls and a roof:
// inside there is a box named table and another named bed, or nothing at all.
// Asked for one chair it builds legs, rails and a slatted back.
//
// These are the things a room has no words for. A bed is posts, a headboard,
// rails, a mattress, a blanket turned down under its pillows; a table is a top
// on an apron on four legs; a shelf is boards with books standing on them, a
// few leaning, one lying flat. Everything stands on its own origin with its
// back to -Z and its front to +Z, in metres, and is drawn into a pen: a list
// of plain geometry sorted by what it is made of (wood, cloth, glazed ware,
// iron, glass, what glows). A whole home is then merged into one mesh for each
// of those, so forty pieces of furniture cost eight draws, and what tells an
// oak chair from a painted cupboard is the colour each part carries.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { worldUV } from './productionGeometry.js';

// ── Colour and chance ────────────────────────────────────────────────────────

/** A colour as the three numbers a vertex carries (linear, as three.js lights them). */
export const rgb = hex => { const colour = new THREE.Color(hex); return [colour.r, colour.g, colour.b]; };
export const toned = (colour, by) => [colour[0] * by, colour[1] * by, colour[2] * by];
export const mixed = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Chance that is the same every time for the same seed. `fork(label)` is a stream of its own: what one piece draws never shifts another. */
export function randomOf(seed) {
  let state = 2166136261;
  for (const letter of String(seed)) { state ^= letter.charCodeAt(0); state = Math.imul(state, 16777619); }
  state >>>= 0;
  const next = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next.range = (low, high) => low + (high - low) * next();
  next.int = (low, high) => Math.min(high, Math.floor(next.range(low, high + 1)));
  next.pick = list => list[Math.min(list.length - 1, Math.floor(next() * list.length))];
  next.chance = odds => next() < odds;
  next.fork = label => randomOf(`${seed}/${label}`);
  return next;
}

/**
 * What one household chose: the wood its furniture is made of, the two cloths
 * everything soft is cut from, its linen, its walls and its floor. A home is
 * believed when the chair matches the table and the cushion picks up the rug.
 */
export const HOME_PALETTES = Object.freeze([
  { id: 'oak', wood: 0x8a6843, floor: 0x9a7a55, wall: 0xe6ddca, cloth: 0x6f8773, accent: 0xb1543a, linen: 0xe6dfd0, paint: 0x9aa890 },
  { id: 'walnut', wood: 0x5d4330, floor: 0x7a5b40, wall: 0xdbd1bd, cloth: 0x7e2f2f, accent: 0xc2933a, linen: 0xe2d9c6, paint: 0x3f4d44 },
  { id: 'pine', wood: 0xa88252, floor: 0xb08c60, wall: 0xece6d6, cloth: 0x48688a, accent: 0xd0a444, linen: 0xeee9dd, paint: 0xd9d2bd },
  { id: 'ash', wood: 0x8e8068, floor: 0x8b7355, wall: 0xdfe2dc, cloth: 0x3f7576, accent: 0xb86a48, linen: 0xe9e6dc, paint: 0x596a70 },
  { id: 'cherry', wood: 0x7a4630, floor: 0x8c6646, wall: 0xe8dcc6, cloth: 0x3f5e42, accent: 0xcbb98f, linen: 0xe9e0cc, paint: 0x6d7f5a },
]);
const BOOKS = [0x6b2f2a, 0x2f4a63, 0x3d5a3c, 0x8a6a3a, 0x4a3a52, 0x9a8a6a, 0x7a4a2c, 0x2c3a3a, 0xb5a68a, 0x5a2a3a].map(rgb);
const WARES = [0xb5552f, 0x5a7a52, 0x3a5a7a, 0xc9a24a, 0x8a4a5a, 0xd8cfb8].map(rgb);

export function homePalette(seed, wanted = null) {
  const random = randomOf(`${seed}/palette`), chosen = HOME_PALETTES.find(entry => entry.id === wanted) ?? random.pick(HOME_PALETTES);
  const palette = { id: chosen.id };
  for (const [key, value] of Object.entries(chosen)) if (key !== 'id') palette[key] = rgb(value);
  return Object.assign(palette, {
    dark: toned(palette.wood, .58), pale: mixed(palette.wood, [.8, .72, .58], .45), ceramic: rgb(0xe9e6dc), iron: rgb(0x26282b), steel: rgb(0x9aa0a6), brass: rgb(0xb08d4a),
    leather: rgb(0x4a3022), leaf: rgb(0x3f6a34), clay: rgb(0xa8573a), soot: rgb(0x15120f),
    // Stone, brick and roofing are drawn in tones: their colour is their material's, which a photograph of them replaces.
    stone: [1, 1, 1], smoked: [.07, .06, .055], straw: rgb(0xb89a5a), paper: rgb(0xe8e1cf), wax: rgb(0xe9dfc2),
  });
}

// ── The pen ──────────────────────────────────────────────────────────────────

function coloured(geometry, colour) {
  const count = geometry.attributes.position.count, colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set(colour, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}
const turnY = new THREE.Matrix4(), moveTo = new THREE.Matrix4();

/**
 * Collects the parts of furniture as they are drawn: { slot, geometry } with
 * the colour of each part in its vertices. Heights are given from the floor
 * up: `y` is the underside of a box or a rod, the foot of a turned thing.
 */
export function createPen() {
  const parts = [];
  const add = (slot, geometry, colour) => { parts.push({ slot, geometry: coloured(geometry, colour) }); return geometry; };
  return {
    parts, add,
    // Only an edge wide enough to be seen is rounded: a hundred triangles are not spent on a bevel of a few millimetres.
    box: (slot, w, h, d, x, y, z, colour, round = 0) => add(slot, (round >= .012 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(round, Math.min(w, h, d) * .45)) : new THREE.BoxGeometry(w, h, d)).translate(x, y + h / 2, z), colour),
    rod: (slot, top, bottom, h, x, y, z, colour, sides = 10) => add(slot, new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y + h / 2, z), colour),
    /** A rod lying down, centred on (x, y, z): along x, or along z (a disc facing the room when it is short). */
    bar: (slot, r, long, x, y, z, colour, sides = 8, along = 'x') => add(slot, (along === 'x' ? new THREE.CylinderGeometry(r, r, long, sides).rotateZ(Math.PI / 2) : new THREE.CylinderGeometry(r, r, long, sides).rotateX(Math.PI / 2)).translate(x, y, z), colour),
    ball: (slot, r, x, y, z, colour, stretch = [1, 1, 1], detail = [10, 7]) => add(slot, new THREE.SphereGeometry(r, detail[0], detail[1]).scale(stretch[0], stretch[1], stretch[2]).translate(x, y, z), colour),
    /** A thing turned on a lathe: `profile` is [[radius, height], ...] from its foot up. */
    turned: (slot, profile, x, y, z, colour, sides = 12) => add(slot, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(0, r), h)), sides).translate(x, y, z), colour),
    /** Everything drawn since `from` is moved as one thing: turned about the vertical, then set down at (x, y, z). */
    move(from, x, y, z, turn = 0, tilt = null) {
      turnY.makeRotationY(turn); moveTo.makeTranslation(x, y, z).multiply(turnY);
      if (tilt) moveTo.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt[0], 0, tilt[1])));
      for (let i = from; i < parts.length; i++) parts[i].geometry.applyMatrix4(moveTo);
    },
    get mark() { return parts.length; },
  };
}

/** How large the pattern of each material is laid, in metres. */
const TILE = { wood: 1.2, cloth: .6, plaster: 2, floor: 2, shell: 2, roof: 2, stone: 1.6 };

/** One geometry for each kind of stuff the parts are made of: { slot: BufferGeometry }, textures laid by the metre. */
export function mergePen(parts) {
  const sorted = new Map(), merged = {};
  for (const { slot, geometry } of parts) (sorted.get(slot) ?? sorted.set(slot, []).get(slot)).push(geometry.index ? geometry.toNonIndexed() : geometry);
  for (const [slot, list] of sorted) {
    const whole = mergeGeometries(list), laid = worldUV(whole, TILE[slot.split(':')[0]] ?? 1);
    whole.dispose();
    laid.computeBoundingBox(); laid.computeBoundingSphere();
    merged[slot] = laid;
  }
  for (const { geometry } of parts) geometry.dispose();
  return merged;
}

// A strip of cloth hanging in folds, seen from both sides: `width` across its folds, `height` down from y = 0.
function drape(width, height, folds = 4, deep = .03, segments = 16) {
  const at = [], uv = [], point = (i, top) => { const u = i / segments; return [(u - .5) * width, top ? 0 : -height, Math.sin(u * Math.PI * 2 * folds) * deep * (top ? .6 : 1)]; };
  for (let i = 0; i < segments; i++) {
    const a = point(i, true), b = point(i + 1, true), c = point(i, false), d = point(i + 1, false);
    at.push(...a, ...c, ...b, ...b, ...c, ...d, ...a, ...b, ...c, ...b, ...d, ...c);
    for (let k = 0; k < 2; k++) uv.push(0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

// ── Small things: what is left on a table, a shelf, a mantel ─────────────────

const SMALLS = {
  plate: (p, c) => p.turned('hard', [[0, 0], [.07, 0], [.115, .02], [.068, .009], [0, .009]], 0, 0, 0, c.ceramic, 10),
  bowl: (p, c, R, tint) => p.turned('hard', [[0, 0], [.045, 0], [.09, .062], [.084, .064], [.044, .012], [0, .012]], 0, 0, 0, tint ?? c.ceramic),
  cup(p, c, R, tint) { p.turned('hard', [[0, 0], [.028, 0], [.036, .078], [.031, .078], [.025, .012], [0, .012]], 0, 0, 0, tint ?? c.ceramic, 8); p.add('hard', new THREE.TorusGeometry(.022, .006, 4, 6, Math.PI).rotateZ(-Math.PI / 2).translate(.036, .04, 0), tint ?? c.ceramic); },
  tankard(p, c) { p.rod('wood', .045, .05, .13, 0, 0, 0, c.dark, 8); for (const y of [.02, .1]) p.rod('metal', .052, .052, .012, 0, y, 0, c.steel, 8); p.add('metal', new THREE.TorusGeometry(.035, .008, 4, 6, Math.PI).rotateZ(-Math.PI / 2).translate(.05, .065, 0), c.steel); },
  bottle: (p, c, R, tint) => p.turned('hard', [[0, 0], [.033, 0], [.035, .15], [.014, .2], [.015, .27], [0, .27]], 0, 0, 0, tint ?? rgb(R.pick([0x2f4a2c, 0x4a2f1c, 0x1f2f3a])), 7),
  jar(p, c, R, tint) { p.rod('hard', .045, .042, .11, 0, 0, 0, tint ?? R.pick(WARES), 8); p.rod('wood', .04, .04, .018, 0, .11, 0, c.pale, 8); },
  jug(p, c, R, tint) { const glaze = tint ?? c.clay; p.turned('hard', [[0, 0], [.05, 0], [.075, .08], [.06, .17], [.042, .2], [.05, .22], [0, .22]], 0, 0, 0, glaze); p.add('hard', new THREE.TorusGeometry(.045, .009, 5, 8, Math.PI).rotateZ(-Math.PI / 2).translate(.062, .13, 0), glaze); },
  candle(p, c) { p.turned('metal', [[0, 0], [.04, 0], [.042, .01], [.012, .016], [.012, .03], [0, .03]], 0, 0, 0, c.brass, 10); p.rod('hard', .011, .011, .11, 0, .03, 0, c.wax, 8); p.add('fire', new THREE.ConeGeometry(.008, .03, 6).translate(0, .158, 0), [1, .75, .4]); },
  books(p, c, R) { let y = 0; for (let i = 0, n = R.int(2, 4); i < n; i++) { const h = R.range(.022, .04), from = p.mark; p.box('cloth', R.range(.13, .16), h, R.range(.19, .23), 0, 0, 0, R.pick(BOOKS)); p.move(from, 0, y, 0, R.range(-.3, .3)); y += h; } },
  book(p, c, R) { const from = p.mark; p.box('cloth', .15, .028, .21, 0, 0, 0, R.pick(BOOKS)); p.box('cloth', .14, .02, .2, .004, .004, 0, c.paper); p.move(from, 0, 0, 0, R.range(-.5, .5)); },
  loaf(p) { p.ball('cloth', .07, 0, .05, 0, rgb(0xb98a4e), [1.9, .75, 1], [10, 6]); },
  fruit(p, c, R) { SMALLS.bowl(p, c, R, c.pale); for (let i = 0; i < 5; i++) p.ball('cloth', .028, Math.cos(i * 1.9) * .04, .055 + (i === 4 ? .03 : 0), Math.sin(i * 1.9) * .04, rgb(R.pick([0xb23a2a, 0xc98a2a, 0x8aa33a, 0xb5552f])), [1, 1, 1], [6, 4]); },
  board(p, c, R) { p.box('wood', .36, .02, .24, 0, 0, 0, c.pale, .006); SMALLS.loaf(p); p.move(p.mark - 1, -.04, .02, 0, R.range(-.3, .3)); p.box('metal', .16, .004, .022, .11, .02, .06, c.steel); p.box('wood', .09, .016, .022, .235, .02, .06, c.dark); },
  pot(p, c) { p.rod('metal', .12, .115, .13, 0, 0, 0, c.iron, 14); p.rod('metal', .125, .125, .012, 0, .13, 0, toned(c.iron, 1.5), 14); p.ball('metal', .018, 0, .152, 0, c.brass); for (const side of [-1, 1]) p.box('metal', .05, .012, .03, side * .14, .1, 0, c.iron); },
  pan(p, c) { p.rod('metal', .13, .11, .04, 0, 0, 0, c.iron, 14); p.box('metal', .2, .014, .028, .22, .022, 0, c.iron); },
  kettle(p, c) { p.ball('metal', .1, 0, .085, 0, rgb(0x7a4a2c), [1, .85, 1]); p.rod('metal', .03, .05, .03, 0, .16, 0, rgb(0x7a4a2c), 10); p.add('metal', new THREE.ConeGeometry(.022, .12, 8).rotateZ(-1).translate(.12, .1, 0), rgb(0x7a4a2c)); p.add('metal', new THREE.TorusGeometry(.07, .007, 5, 10, Math.PI).translate(0, .17, 0), c.iron); },
  basket(p, c) { p.turned('cloth', [[0, 0], [.13, 0], [.17, .16], [.16, .16], [.125, .012], [0, .012]], 0, 0, 0, c.straw, 12); p.add('cloth', new THREE.TorusGeometry(.15, .008, 5, 12, Math.PI).translate(0, .16, 0), toned(c.straw, .8)); },
  vase(p, c, R, tint) {
    p.turned('hard', [[0, 0], [.04, 0], [.06, .07], [.03, .17], [.036, .2], [.028, .2], [0, .05]], 0, 0, 0, tint ?? R.pick(WARES));
    for (let i = 0; i < 5; i++) { const lean = R.range(-.35, .35), turn = R.range(0, 6.28), h = R.range(.16, .26), from = p.mark; p.rod('cloth', .004, .004, h, 0, 0, 0, c.leaf, 5); p.ball('cloth', .022, 0, h, 0, i % 2 ? c.accentBright ?? c.accent : rgb(0xe8dcc0), [1, .7, 1], [7, 5]); p.move(from, 0, .18, 0, turn, [lean, lean * .6]); }
  },
  photo(p, c, R) { const from = p.mark; p.box('wood', .13, .17, .014, 0, 0, 0, c.dark); p.box('hard', .1, .14, .004, 0, .015, .009, mixed(c.paper, c.cloth, .35)); p.move(from, 0, 0, 0, R.range(-.3, .3), [-.18, 0]); },
  clock(p, c) { p.box('wood', .2, .24, .09, 0, 0, 0, c.dark, .02); p.bar('hard', .07, .012, 0, .14, .05, c.paper, 14, 'z'); p.box('metal', .006, .05, .004, 0, .14, .058, c.iron); },
  lamp(p, c, R, tint) { p.turned('hard', [[0, 0], [.055, 0], [.06, .015], [.03, .05], [.045, .12], [.014, .2], [0, .2]], 0, 0, 0, tint ?? c.cloth); p.rod('metal', .006, .006, .1, 0, .2, 0, c.brass, 6); p.rod('glow', .075, .12, .15, 0, .27, 0, rgb(0xf0e2c2), 14); },
  papers(p, c, R) { for (let i = 0; i < 3; i++) { const from = p.mark; p.box('hard', .21, .003, .297, 0, 0, 0, toned(c.paper, 1 - i * .04)); p.move(from, i * .02, i * .003, i * .015, R.range(-.3, .3)); } },
  ledger(p, c, R) { const from = p.mark; p.box('cloth', .44, .012, .3, 0, 0, 0, c.leather); p.box('hard', .2, .014, .28, -.105, .008, 0, c.paper); p.box('hard', .2, .014, .28, .105, .008, 0, c.paper); p.rod('hard', .02, .024, .05, .3, 0, -.1, c.iron, 8); p.move(from, 0, 0, 0, R.range(-.15, .15)); },
  screen(p, c) { p.box('metal', .2, .012, .15, 0, 0, 0, c.iron); p.box('metal', .04, .1, .03, 0, .012, -.02, c.iron); p.box('metal', .52, .31, .025, 0, .1, 0, c.iron, .008); p.box('hard', .49, .28, .004, 0, .115, .013, rgb(0x2c3a4a)); p.box('metal', .4, .015, .13, 0, 0, .22, rgb(0x3a3d42), .004); },
  till(p, c) { p.box('metal', .3, .12, .3, 0, 0, 0, c.brass, .01); p.box('metal', .26, .1, .14, 0, .12, -.07, toned(c.brass, .8), .01); for (let i = 0; i < 4; i++) p.rod('hard', .012, .012, .012, -.09 + i * .06, .12, .07, c.ceramic, 8); },
  scales(p, c) { p.box('metal', .26, .03, .12, 0, 0, 0, c.iron); p.rod('metal', .01, .014, .2, 0, .03, 0, c.brass, 8); p.box('metal', .32, .01, .014, 0, .225, 0, c.brass); for (const side of [-1, 1]) p.turned('metal', [[0, 0], [.03, 0], [.06, .02], [.056, .022], [.028, .006], [0, .006]], side * .15, .12, 0, c.brass, 10); },
  towel: (p, c, R, tint) => p.box('cloth', .3, .05, .2, 0, 0, 0, tint ?? c.linen, .02),
  tin: (p, c, R) => p.rod('metal', .05, .05, R.range(.08, .14), 0, 0, 0, rgb(R.pick([0x6a3a2a, 0x3a4a5a, 0x8a8a7a])), 10),
  parcel: (p, c, R) => p.box('cloth', R.range(.16, .26), R.range(.1, .18), R.range(.14, .2), 0, 0, 0, toned(rgb(0xa58a62), R.range(.85, 1.1))),
  cloth: (p, c, R) => p.box('cloth', .28, R.range(.06, .1), .2, 0, 0, 0, R.pick([c.cloth, c.accent, c.linen, mixed(c.cloth, c.linen, .5)]), .025),
  hammer(p, c, R) { const from = p.mark; p.bar('wood', .013, .28, .14, .016, 0, c.pale, 6); p.box('metal', .035, .035, .1, .27, 0, 0, c.iron); p.move(from, -.14, 0, 0, R.range(-1, 1)); },
  saw(p, c, R) { const from = p.mark; p.box('metal', .42, .004, .1, 0, 0, 0, c.steel); p.box('wood', .12, .02, .11, -.26, 0, 0, c.dark, .008); p.move(from, 0, 0, 0, R.range(-.6, .6)); },
  plane(p, c, R) { const from = p.mark; p.box('wood', .24, .06, .065, 0, 0, 0, c.pale, .008); p.box('wood', .03, .07, .04, -.06, .06, 0, c.dark, .01); p.box('metal', .004, .05, .045, .04, .05, 0, c.steel); p.move(from, 0, 0, 0, R.range(-.6, .6)); },
};
/** The small things there are words for. */
export const SMALL_THINGS = Object.freeze(Object.keys(SMALLS));

/** Sets one small thing down at (x, y, z), turned as chance has it unless told. */
export function setSmall(p, kind, x, y, z, palette, random, { turn = null, tint = null } = {}) {
  const from = p.mark;
  SMALLS[kind](p, palette, random, tint);
  p.move(from, x, y, z, turn ?? random.range(0, Math.PI * 2));
}

// What stands on one shelf, from x0 to x1 at height y, `clear` under the shelf above and `deep` front to back.
function stock(p, what, x0, x1, y, clear, deep, c, R) {
  let x = x0 + R.range(0, .03);
  const front = deep / 2 - .02;
  while (x < x1 - .05) {
    const kind = what === 'mixed' ? R.pick(['books', 'books', 'wares', 'boxes']) : what;
    if (kind === 'books') {
      // A run of books standing, the last of them leaning on its neighbours; now and then a gap with something in it.
      const run = R.int(4, 11);
      for (let i = 0; i < run && x < x1 - .03; i++) {
        const thick = R.range(.02, .045), tall = Math.min(clear - .02, R.range(.17, .27)), wide = R.range(.12, Math.min(.17, deep));
        p.box('cloth', thick, tall, wide, x + thick / 2, y, front - wide / 2, R.pick(BOOKS));
        x += thick + .001;
      }
      if (x < x1 - .12 && R.chance(.6)) { const from = p.mark, tall = Math.min(clear - .03, .22); p.box('cloth', .03, tall, .14, 0, 0, 0, R.pick(BOOKS)); p.move(from, x + .05, y, front - .07, 0, [0, .28]); x += .1; }
      if (x < x1 - .2 && R.chance(.5)) { setSmall(p, R.pick(['vase', 'photo', 'books', 'jar', 'candle']), x + .09, y, front - .09, c, R); x += .2; }
      x += R.range(.01, .06);
    } else if (kind === 'wares') {
      const item = R.pick(['plate', 'bowl', 'cup', 'jar', 'jug', 'bottle']), each = { plate: .13, bowl: .2, cup: .1, jar: .11, jug: .17, bottle: .09 }[item], count = R.int(2, 5), tint = item === 'plate' || item === 'bowl' || item === 'cup' ? (R.chance(.7) ? c.ceramic : R.pick(WARES)) : null;
      for (let i = 0; i < count && x + each < x1; i++) {
        // Plates stand on edge against the back of a dresser; everything else stands on its foot.
        if (item === 'plate' && clear > .26) { const from = p.mark; SMALLS.plate(p, c, R); p.move(from, x + each / 2 + .05, y + .115, -deep / 2 + .05, 0, [Math.PI / 2 - .2, 0]); x += .19; }
        else if ((item === 'bottle' && clear < .29) || (item === 'jug' && clear < .24)) { setSmall(p, 'jar', x + .055, y, R.range(-.03, front - .06), c, R); x += .12; }
        else { setSmall(p, item, x + each / 2, y, R.range(-.03, front - each / 2), c, R, { tint }); x += each + .012; }
      }
      x += R.range(.03, .1);
    } else if (kind === 'bottles') {
      for (let i = 0, n = R.int(3, 7); i < n && x + .08 < x1; i++) { setSmall(p, clear < .29 ? 'jar' : 'bottle', x + .04, y, R.range(-.02, front - .05), c, R); x += .085; }
      x += R.range(.02, .08);
    } else if (kind === 'loaves') {
      for (let i = 0, n = R.int(2, 4); i < n && x + .28 < x1; i++) { setSmall(p, 'loaf', x + .14, y, R.range(-.02, .04), c, R, { turn: R.range(-.2, .2) }); x += .29; }
      x += R.range(.03, .1);
    } else if (kind === 'cloth') {
      for (let i = 0, n = R.int(1, 3), wide = .3; i < n && x + wide < x1; i++) { let up = y; for (let k = 0, stack = R.int(1, Math.max(1, Math.floor((clear - .04) / .09))); k < stack; k++) { const from = p.mark; SMALLS.cloth(p, c, R); p.move(from, x + wide / 2, up, 0, R.range(-.05, .05)); up += .09; } x += wide + .03; }
      x += R.range(.02, .08);
    } else if (kind === 'tools') {
      const item = R.pick(['tin', 'tin', 'parcel', 'plane', 'hammer']);
      if (x + .3 > x1) break;
      setSmall(p, item, x + .14, y, 0, c, R, item === 'tin' ? {} : { turn: R.range(-.4, .4) }); x += R.range(.2, .36);
    } else {
      // Boxes and parcels, some stacked two high.
      const wide = R.range(.18, .3);
      if (x + wide > x1) break;
      const tall = Math.min(clear - .03, R.range(.12, .24)), from = p.mark;
      p.box('cloth', wide, tall, Math.min(deep - .04, R.range(.18, .26)), 0, 0, 0, toned(rgb(0xa58a62), R.range(.8, 1.1)));
      p.move(from, x + wide / 2, y, R.range(-.02, .02), R.range(-.06, .06));
      x += wide + R.range(.02, .07);
    }
  }
}

// ── Joinery shared by many pieces ────────────────────────────────────────────

// Four legs under a frame w by d: square, with the foot a little finer than the knee.
function legs(p, w, d, h, thick, colour, inset = .03) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', thick, h, thick, sx * (w / 2 - inset - thick / 2), 0, sz * (d / 2 - inset - thick / 2), colour, thick * .12);
}
// The fronts of a run of cupboards from x0 to x1: doors under a rail of drawers, each with its knob.
function fronts(p, x0, x1, y0, y1, z, colour, c, { drawers = true, every = .5 } = {}) {
  const count = Math.max(1, Math.round((x1 - x0) / every)), wide = (x1 - x0) / count, split = drawers ? y1 - .17 : y1;
  for (let i = 0; i < count; i++) {
    const x = x0 + (i + .5) * wide;
    p.box('wood', wide - .014, split - y0 - .012, .02, x, y0 + .006, z, colour, .004);
    p.box('wood', wide - .09, split - y0 - .09, .008, x, y0 + .045, z + .012, toned(colour, .9));
    p.ball('metal', .014, x + (i % 2 ? -1 : 1) * (wide / 2 - .05), split - .12, z + .03, c.brass, [1, 1, 1], [6, 4]);
    if (drawers) { p.box('wood', wide - .014, .15, .02, x, split + .006, z, colour, .004); p.ball('metal', .014, x, split + .08, z + .03, c.brass, [1, 1, 1], [6, 4]); }
  }
}
// A table: its top on an apron on four legs. Returns nothing; its top is at `h`.
function tableOf(p, w, d, h, c, { thick = .035, leg = .055, colour = c.wood, shelf = false } = {}) {
  p.box('wood', w, thick, d, 0, h - thick, 0, colour, Math.max(.012, thick * .3));
  legs(p, w, d, h - thick, leg, toned(colour, .9), .05);
  const rail = Math.min(.09, h * .14);
  for (const side of [-1, 1]) { p.box('wood', w - .1 - leg * 2, rail, .022, 0, h - thick - rail, side * (d / 2 - .05 - leg / 2), toned(colour, .82)); p.box('wood', .022, rail, d - .1 - leg * 2, side * (w / 2 - .05 - leg / 2), h - thick - rail, 0, toned(colour, .82)); }
  if (shelf) p.box('wood', w - .14, .022, d - .14, 0, Math.min(.18, h * .3), 0, toned(colour, .86));
}
function chairOf(p, c, { cushion = null, colour = c.wood } = {}) {
  const w = .43, d = .42, seat = .45, back = .92, leg = .036, dark = toned(colour, .9);
  p.box('wood', w, .03, d, 0, seat - .03, 0, colour, .01);
  for (const side of [-1, 1]) {
    p.box('wood', leg, seat - .03, leg, side * (w / 2 - leg / 2 - .01), 0, d / 2 - leg / 2 - .01, dark);
    p.box('wood', leg, back, leg, side * (w / 2 - leg / 2 - .01), 0, -d / 2 + leg / 2, dark);
    p.box('wood', .02, .03, d - leg * 2, side * (w / 2 - leg / 2 - .01), .2, 0, dark);
  }
  p.box('wood', w - leg * 2, .03, .02, 0, .16, d / 2 - leg / 2 - .01, dark);
  p.box('wood', w - leg * 2 + .01, .075, .022, 0, back - .08, -d / 2 + leg / 2, colour, .008);
  p.box('wood', w - leg * 2 + .01, .04, .02, 0, seat + .12, -d / 2 + leg / 2, dark);
  for (const x of [-.09, 0, .09]) p.box('wood', .04, back - seat - .24, .012, x, seat + .16, -d / 2 + leg / 2, colour);
  if (cushion) p.box('cloth', w - .05, .04, d - .06, 0, seat, .01, cushion, .018);
}
// Upholstered seating: a base on feet, arms, a back, and loose cushions that are not all pushed straight.
function sofaOf(p, c, R, seats, w, { cloth = c.cloth } = {}) {
  const d = .88, arm = .17, inner = w - arm * 2, each = inner / seats, body = toned(cloth, .94);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', .05, .1, .05, sx * (w / 2 - .07), 0, sz * (d / 2 - .07), c.dark);
  p.box('cloth', w, .2, d - .04, 0, .1, 0, body, .03);
  for (const side of [-1, 1]) p.box('cloth', arm, .36, d - .04, side * (w / 2 - arm / 2), .28, 0, body, .06);
  p.box('cloth', inner, .5, .2, 0, .28, -d / 2 + .12, body, .06);
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + (i + .5) * each;
    p.box('cloth', each - .012, .15, d - .34, x, .3, .1, cloth, .05);
    const from = p.mark; p.box('cloth', each - .03, .36, .15, 0, 0, 0, cloth, .06); p.move(from, x + R.range(-.01, .01), .44, -d / 2 + .3, R.range(-.04, .04), [-.2, 0]);
  }
  // A cushion in the household's other cloth, where someone last sat against it.
  const from = p.mark; p.box('cloth', .36, .34, .12, 0, 0, 0, c.accent, .055); p.move(from, (R.chance(.5) ? -1 : 1) * (inner / 2 - .2), .46, -d / 2 + .44, R.range(-.5, .5), [-.3, R.range(-.15, .15)]);
  if (seats > 1 && R.chance(.6)) { p.box('cloth', arm + .03, .03, d * .6, w / 2 - arm / 2, .64, .05, c.linen, .012); p.box('cloth', .025, .26, d * .6, w / 2 + .012, .4, .05, c.linen, .01); }
}
// A cask on end: staves that belly out, held by iron hoops.
function barrelOf(p, c, r = .3, h = .8) {
  p.turned('wood', [[0, 0], [r * .82, 0], [r * .96, h * .25], [r, h * .5], [r * .96, h * .75], [r * .82, h], [r * .74, h], [r * .74, h - .03], [0, h - .03]], 0, 0, 0, c.wood, 14);
  for (const at of [.12, .34, .66, .88]) p.rod('metal', r * (at > .2 && at < .8 ? .985 : .9) + .006, r * (at > .2 && at < .8 ? .985 : .9) + .006, .03, 0, h * at - .015, 0, c.iron, 14);
}
function crateOf(p, c, w = .6, h = .42, d = .44) {
  const board = toned(c.pale, .92);
  p.box('wood', w - .03, .02, d - .03, 0, 0, 0, toned(board, .8));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('wood', .035, h, .035, sx * (w / 2 - .018), 0, sz * (d / 2 - .018), toned(board, .78));
  const rows = Math.max(2, Math.round(h / .14)), gap = h / rows;
  for (let i = 0; i < rows; i++) for (const side of [-1, 1]) { p.box('wood', w, gap - .025, .016, 0, i * gap + .012, side * (d / 2 - .008), board); p.box('wood', .016, gap - .025, d - .03, side * (w / 2 - .008), i * gap + .012, 0, board); }
}
function sackOf(p, c, R, r = .24) {
  p.ball('cloth', r, 0, r * .95, 0, toned(c.straw, R.range(.85, 1.05)), [1, .95, .85], [10, 7]);
  p.rod('cloth', r * .2, r * .3, r * .32, 0, r * 1.66, 0, toned(c.straw, .8), 8);
}
function plantOf(p, c, R, h = 1) {
  const pot = Math.min(.19, .08 + h * .1);
  p.turned('hard', [[0, 0], [pot * .7, 0], [pot, pot * 1.3], [pot * 1.08, pot * 1.36], [pot * .9, pot * 1.36], [pot * .88, pot * 1.2], [0, pot * 1.2]], 0, 0, 0, c.clay);
  if (h > .6) {
    // A small tree: a stem and a few heads of leaves.
    p.rod('wood', .014, .022, h * .55, 0, pot * 1.2, 0, toned(c.dark, .8), 6);
    for (let i = 0; i < 5; i++) { const turn = i * 1.4 + R.range(-.3, .3), out = i ? R.range(.06, .11) : 0; p.add('cloth', new THREE.IcosahedronGeometry(R.range(.15, .2), 1).scale(1, .8, 1).translate(Math.cos(turn) * out, h * (.7 + (i % 3) * .09), Math.sin(turn) * out), toned(c.leaf, R.range(.85, 1.2))); }
  } else {
    for (let i = 0, n = 9; i < n; i++) { const from = p.mark, long = R.range(h * .5, h * .9); p.ball('cloth', .5, 0, 0, long / 2, toned(c.leaf, R.range(.8, 1.25)), [.09, .012, long], [8, 5]); p.move(from, 0, pot * 1.2, 0, i * 2.4 + R.range(-.2, .2), [-R.range(.5, 1.25), 0]); }
  }
}

// ── The pieces ───────────────────────────────────────────────────────────────

// Each piece: `size(o)` is [width, depth, height] of what it stands in, `top` the height things can be set down on it
// (where it has one), and `make(p, o, c, R)` draws it standing on the origin with its back at -depth / 2.
const PIECES = {
  bed: {
    size: o => [o.double ? 1.5 : .95, 2.06, 1.02],
    make(p, o, c, R) {
      const [w, l] = this.size(o), back = -l / 2, foot = l / 2, wood = c.wood, dark = toned(wood, .78);
      for (const side of [-1, 1]) { p.box('wood', .07, 1.02, .07, side * (w / 2 - .035), 0, back + .035, dark, .01); p.box('wood', .07, .54, .07, side * (w / 2 - .035), 0, foot - .035, dark, .01); p.box('wood', .035, .17, l - .14, side * (w / 2 - .03), .2, 0, wood); }
      p.box('wood', w - .14, .6, .035, 0, .3, back + .035, wood); p.box('wood', w - .1, .05, .09, 0, .9, back + .035, dark, .012);
      p.box('wood', w - .14, .28, .035, 0, .2, foot - .035, wood); p.box('wood', w - .1, .04, .08, 0, .48, foot - .035, dark, .01);
      p.box('wood', w - .1, .03, l - .14, 0, .27, 0, toned(wood, .6));
      p.box('cloth', w - .09, .2, l - .16, 0, .3, 0, c.linen, .05);
      // The blanket covers two thirds of it and hangs down both sides; the sheet is turned back over its edge.
      const cover = l * .63, middle = foot - .09 - cover / 2, blanket = o.cloth ?? c.cloth;
      p.box('cloth', w + .03, .09, cover, 0, .46, middle, blanket, .04);
      for (const side of [-1, 1]) p.box('cloth', .03, .25, cover - .06, side * (w / 2 + .004), .27, middle, toned(blanket, .9), .012);
      p.box('cloth', w + .035, .1, .2, 0, .465, foot - .09 - cover - .05, c.linen, .04);
      for (const x of o.double ? [-w / 4 + .01, w / 4 - .01] : [0]) { const from = p.mark; p.box('cloth', Math.min(.62, o.double ? w / 2 - .1 : w - .2), .13, .38, 0, 0, 0, toned(c.linen, 1.05), .06); p.move(from, x, .5, back + .33, R.range(-.12, .12)); }
      if (R.chance(.75)) { const from = p.mark; p.box('cloth', w * .88, .05, .34, 0, 0, 0, c.accent, .022); p.move(from, R.range(-.03, .03), .555, foot - .36, R.range(-.06, .06)); }
    },
  },
  bedside: {
    size: () => [.44, .4, .56], top: .56,
    make(p, o, c) {
      legs(p, .44, .4, .12, .035, c.dark, 0);
      p.box('wood', .42, .4, .38, 0, .12, 0, c.wood); p.box('wood', .46, .025, .42, 0, .535, 0, toned(c.wood, .9), .008);
      for (const y of [.15, .34]) { p.box('wood', .37, .16, .016, 0, y, .194, toned(c.wood, 1.06), .004); p.ball('metal', .013, 0, y + .08, .21, c.brass, [1, 1, 1], [6, 4]); }
    },
  },
  wardrobe: {
    size: o => [o.w ?? 1.1, .58, 1.95],
    make(p, o, c, R) {
      const [w, d, h] = this.size(o), paint = o.painted ? c.paint : c.wood;
      p.box('wood', w - .04, .08, d - .05, 0, 0, -.01, toned(paint, .7));
      p.box('wood', w, h - .13, d - .02, 0, .08, -.01, paint); p.box('wood', w + .07, .05, d + .03, 0, h - .05, 0, toned(paint, .86), .012);
      for (const side of [-1, 1]) {
        const x = side * (w / 4 - .003);
        p.box('wood', w / 2 - .016, h - .2, .022, x, .12, d / 2 - .01, toned(paint, 1.05), .004);
        for (const [y0, y1] of [[.2, .78], [.86, h - .16]]) p.box('wood', w / 2 - .14, y1 - y0, .008, x, y0, d / 2 + .003, toned(paint, .9));
        p.ball('metal', .016, -side * .035, h * .5, d / 2 + .02, c.brass, [1, 1, 1], [6, 4]);
      }
      // What has no other place goes on top: a case, a hat box, a folded blanket.
      if (R.chance(.8)) { const from = p.mark; p.box('cloth', .6, .2, .4, 0, 0, 0, c.leather, .03); p.box('metal', .1, .02, .01, 0, .1, .2, c.brass); p.move(from, R.range(-.15, .15), h, -.02, R.range(-.12, .12)); }
      else setSmall(p, 'cloth', R.range(-.2, .2), h, 0, c, R, { turn: R.range(-.2, .2) });
    },
  },
  dresser: {
    size: o => [o.w ?? .92, .46, .84], top: .84,
    make(p, o, c) {
      const [w, d, h] = this.size(o);
      legs(p, w, d, .1, .04, c.dark, 0);
      p.box('wood', w, h - .13, d, 0, .1, 0, c.wood); p.box('wood', w + .04, .03, d + .03, 0, h - .03, 0, toned(c.wood, .9), .01);
      for (let i = 0; i < 3; i++) { const y = .13 + i * (h - .19) / 3, tall = (h - .19) / 3 - .014; p.box('wood', w - .05, tall, .018, 0, y, d / 2 + .002, toned(c.wood, 1.07), .004); for (const side of [-1, 1]) p.ball('metal', .014, side * w * .27, y + tall / 2, d / 2 + .024, c.brass, [1, 1, 1], [6, 4]); }
    },
  },
  // A kitchen dresser: cupboards below, open shelves of plates and jars above.
  cupboard: {
    size: o => [o.w ?? 1.1, .46, 1.95], top: .9,
    make(p, o, c, R) {
      const [w, d, h] = this.size(o), paint = o.painted === false ? c.wood : c.paint;
      p.box('wood', w - .04, .08, d - .05, 0, 0, -.01, toned(paint, .7));
      p.box('wood', w, .78, d, 0, .08, 0, paint); p.box('wood', w + .04, .035, d + .03, 0, .865, 0, c.pale, .01);
      fronts(p, -w / 2 + .012, w / 2 - .012, .1, .85, d / 2 + .002, toned(paint, 1.06), c, { every: .5 });
      const deep = .26, back = -d / 2 + deep / 2;
      for (const side of [-1, 1]) p.box('wood', .028, h - .9, deep, side * (w / 2 - .014), .9, back, paint);
      p.box('wood', w - .04, h - .9, .012, 0, .9, -d / 2 + .006, toned(paint, .78)); p.box('wood', w + .06, .045, deep + .04, 0, h - .045, back, toned(paint, .88), .012);
      const rows = 3, pitch = (h - .95 - .12) / rows;
      for (let i = 0; i < rows; i++) { const y = .9 + .12 + i * pitch; if (i) p.box('wood', w - .056, .022, deep - .01, 0, y - .022, back, paint); const from = p.mark; stock(p, 'wares', -w / 2 + .05, w / 2 - .05, 0, pitch - .03, deep - .02, c, R); p.move(from, 0, i ? y : .9, back, 0); }
    },
  },
  table: { size: o => [o.w ?? 1.3, o.d ?? .8, o.h ?? .75], top: o => o.h ?? .75, make(p, o, c) { const [w, d, h] = this.size(o); tableOf(p, w, d, h, c, { colour: o.colour ?? c.wood, leg: o.h && o.h < .55 ? .045 : .06, shelf: !!o.shelf }); } },
  desk: {
    size: o => [o.w ?? 1.3, .65, .75], top: .75,
    make(p, o, c) {
      const [w, d, h] = this.size(o);
      p.box('wood', w, .035, d, 0, h - .035, 0, c.wood, .01);
      for (const side of [-1]) p.box('wood', .035, h - .035, d - .06, side * (w / 2 - .04), 0, 0, toned(c.wood, .88));
      // A pedestal of drawers under one end.
      p.box('wood', .4, h - .11, d - .06, w / 2 - .22, .075, 0, toned(c.wood, .92)); legs(p, .4, d - .06, .075, .035, c.dark, 0); p.parts.slice(-4).forEach(part => part.geometry.translate(w / 2 - .22, 0, 0));
      for (let i = 0; i < 3; i++) { p.box('wood', .36, .18, .016, w / 2 - .22, .1 + i * .2, d / 2 - .03, toned(c.wood, 1.06), .004); p.ball('metal', .013, w / 2 - .22, .19 + i * .2, d / 2 - .01, c.brass, [1, 1, 1], [6, 4]); }
      p.box('wood', w - .5, .14, .02, -.2, h - .18, -d / 2 + .05, toned(c.wood, .85));
    },
  },
  chair: { size: () => [.43, .42, .92], make(p, o, c) { chairOf(p, c, { cushion: o.cushion ? (o.cloth ?? c.accent) : null, colour: o.colour ?? c.wood }); } },
  stool: {
    size: o => [.36, .36, o.h ?? .46], top: o => o.h ?? .46,
    make(p, o, c) { const h = o.h ?? .46; p.rod('wood', .17, .16, .035, 0, h - .035, 0, c.wood, 12); for (let i = 0; i < 3; i++) { const from = p.mark; p.rod('wood', .018, .014, h - .03, 0, 0, 0, toned(c.wood, .88), 6); p.move(from, Math.cos(i * 2.094) * .12, 0, Math.sin(i * 2.094) * .12, -i * 2.094, [0, .1]); } p.add('wood', new THREE.TorusGeometry(.11, .01, 4, 9).rotateX(Math.PI / 2).translate(0, h * .4, 0), toned(c.wood, .85)); },
  },
  bench: {
    size: o => [o.w ?? 1.3, .32, .46], top: .46,
    make(p, o, c) { const [w, d, h] = this.size(o); p.box('wood', w, .04, d, 0, h - .04, 0, c.wood, .012); for (const side of [-1, 1]) p.box('wood', .04, h - .04, d - .05, side * (w / 2 - .14), 0, 0, toned(c.wood, .88)); p.box('wood', w - .32, .07, .03, 0, .14, 0, toned(c.wood, .85)); },
  },
  sofa: { size: o => [o.w ?? 1.9, .88, .82], make(p, o, c, R) { sofaOf(p, c, R, Math.max(2, Math.round(((o.w ?? 1.9) - .34) / .72)), o.w ?? 1.9, { cloth: o.cloth ?? c.cloth }); } },
  armchair: { size: () => [.92, .88, .82], make(p, o, c, R) { sofaOf(p, c, R, 1, .92, { cloth: o.cloth ?? mixed(c.cloth, c.linen, .25) }); } },
  shelves: {
    size: o => [o.w ?? .92, o.d ?? .32, o.h ?? 1.9],
    make(p, o, c, R) {
      const [w, d, h] = this.size(o), t = .028, rows = Math.max(2, Math.round((h - .12) / (o.pitch ?? .36))), pitch = (h - .08 - .04) / rows, colour = o.painted ? c.paint : c.wood;
      for (const side of [-1, 1]) p.box('wood', t, h, d, side * (w / 2 - t / 2), 0, 0, colour);
      p.box('wood', w - t * 2, h - .08, .012, 0, .08, -d / 2 + .006, toned(colour, .62)); p.box('wood', w - t * 2, .08, d - .03, 0, 0, -.012, toned(colour, .72)); p.box('wood', w + .05, .04, d + .025, 0, h - .04, .005, toned(colour, .88), .01);
      for (let i = 0; i < rows; i++) { const y = .08 + i * pitch; p.box('wood', w - t * 2, t, d - .014, 0, y, .007, colour); const from = p.mark; stock(p, o.stock ?? 'books', -w / 2 + t + .012, w / 2 - t - .012, 0, pitch - t - .01, d - .04, c, R); p.move(from, 0, y + t, 0, 0); }
    },
  },
  // A run of kitchen cupboards under one worktop. `sink` and `hob` are where along it (from its left end) a basin is let in and a range stands.
  counter: {
    size: o => [o.w ?? 1.8, .62, .92], top: .92,
    make(p, o, c) {
      const [w, d, h] = this.size(o), paint = o.painted === false ? c.wood : c.paint, x0 = -w / 2, runs = [], gaps = [];
      if (Number.isFinite(o.hob)) gaps.push([o.hob - .36, o.hob + .36, 'hob']);
      if (Number.isFinite(o.sink)) gaps.push([o.sink - .32, o.sink + .32, 'sink']);
      gaps.sort((a, b) => a[0] - b[0]);
      let from = 0;
      for (const [a, b, what] of gaps) { if (a - from > .08) runs.push([from, a, true]); if (what === 'sink') runs.push([a, b, false]); from = b; }
      if (w - from > .08) runs.push([from, w, true]);
      for (const [a, b, topped] of runs) {
        const mid = x0 + (a + b) / 2, wide = b - a;
        // Under the sink the cupboard stops short of the basin let into the run.
        const under = topped ? 0 : .2;
        p.box('wood', wide, .1, d - .09, mid, 0, -.02, toned(paint, .6)); p.box('wood', wide, h - .14 - under, d - .03, mid, .1, -.015, paint);
        fronts(p, x0 + a + .006, x0 + b - .006, .11, h - .05 - under, d / 2 - .02, toned(paint, 1.06), c, { drawers: topped, every: .48 });
        if (topped) p.box('wood', wide + (a === 0 || b === w ? .01 : 0), .04, d + .02, mid, h - .04, .005, c.pale, .01);
      }
      p.box('hard', w, .12, .014, 0, h, -d / 2 + .007, c.ceramic);
      if (Number.isFinite(o.sink)) {
        // A deep glazed sink let into the run, with one tap over it.
        const x = x0 + o.sink, wide = .64, deep = d - .02, y = h - .22;
        p.box('hard', wide, .03, deep, x, y, 0, c.ceramic);
        for (const side of [-1, 1]) { p.box('hard', .035, .25, deep, x + side * (wide / 2 - .0175), y, 0, c.ceramic, .012); p.box('hard', wide, .25, .035, x, y, side * (deep / 2 - .0175), c.ceramic, .012); }
        p.rod('metal', .012, .014, .2, x, h, -d / 2 + .06, c.brass, 8); p.add('metal', new THREE.TorusGeometry(.07, .011, 6, 8, Math.PI).rotateY(Math.PI / 2).translate(x, h + .2, -d / 2 + .13), c.brass); p.box('metal', .06, .012, .012, x, h + .13, -d / 2 + .06, c.brass);
      }
    },
  },
  // A cast-iron range: oven, hob and a flue that goes up through the ceiling (`flue` is how high).
  range: {
    size: () => [.72, .6, .88], top: .88,
    make(p, o, c) {
      const iron = c.iron, lit = toned(c.iron, 1.7);
      legs(p, .72, .58, .1, .05, iron, 0); p.box('metal', .72, .74, .58, 0, .1, 0, iron, .012); p.box('metal', .76, .04, .62, 0, .84, 0, lit, .01); p.box('metal', .72, .16, .03, 0, .88, -.285, iron);
      p.box('metal', .46, .34, .02, -.08, .3, .29, lit, .01); p.box('metal', .3, .018, .018, -.08, .58, .31, c.steel); p.box('metal', .14, .2, .02, .26, .44, .29, lit, .008); p.box('fire', .09, .03, .006, .26, .47, .301, [1, .5, .16]);
      for (const [x, z] of [[-.17, .1], [.17, .1], [-.17, -.14], [.17, -.14]]) p.rod('metal', .1, .1, .008, x, .88, z, toned(iron, .7), 14);
      const up = Math.max(.6, (o.flue ?? 2.5) - 1.04);
      p.rod('metal', .065, .065, up, .2, 1.04, -.2, toned(iron, 1.25), 12); p.rod('metal', .08, .08, .03, .2, 1.04, -.2, iron, 12);
    },
  },
  // A fireplace: the breast, an opening with a fire laid in it, a mantel with things on it. `rise` is the height of the room.
  hearth: {
    size: o => [(o.w ?? 1.5) + .3, .96, o.rise ?? 2.5], top: 1.26,
    make(p, o, c, R) {
      // Drawn about the middle of its breast, then set back so that the hearthstone before it is part of where it stands.
      const w = o.w ?? 1.5, d = .46, h = o.rise ?? 2.5, stone = o.brick ? [1, .74, .62] : c.stone, back = -d / 2, open = w - .64, whole = p.mark;
      for (const side of [-1, 1]) p.box('stone', .32, 1.02, d, side * (w / 2 - .16), 0, 0, stone);
      p.box('stone', w, .2, d, 0, 1.02, 0, toned(stone, .94)); p.box('stone', w - .16, h - 1.22, d - .08, 0, 1.22, -.04, toned(stone, 1.04));
      p.box('stone', open, 1.02, .05, 0, 0, back + .025, c.smoked); p.box('stone', open, .03, d - .05, 0, 0, .025, toned(c.smoked, 2));
      p.box('stone', w + .3, .06, .5, 0, 0, d / 2 + .25, toned(stone, .8), .01);
      p.box('wood', w + .18, .06, d + .16, 0, 1.2, .07, c.dark, .014);
      // The fire: an iron basket, three logs across it, and what is left of the last one glowing under them.
      for (const side of [-1, 1]) { p.box('metal', .025, .2, .025, side * (open / 2 - .12), .03, .12, c.iron); p.box('metal', .02, .02, .32, side * (open / 2 - .12), .1, -.02, c.iron); }
      p.box('metal', open - .2, .02, .02, 0, .14, .12, c.iron);
      for (let i = 0; i < 3; i++) { const from = p.mark; p.bar('wood', .047, open - .34, 0, 0, 0, toned(c.dark, i === 2 ? .5 : .8), 7); p.move(from, R.range(-.03, .03), .16 + (i === 2 ? .08 : 0), [-.07, .05, -.01][i], R.range(-.25, .25)); }
      p.box('fire', open - .4, .05, .2, 0, .1, -.02, [1, .42, .1], .02);
      for (let i = 0; i < 5; i++) p.add('fire', new THREE.ConeGeometry(R.range(.03, .05), R.range(.12, .24), 6).translate((i - 2) * (open - .4) / 5 + R.range(-.02, .02), .26 + R.range(0, .05), R.range(-.08, .02)), [1, .62 + R.range(-.1, .1), .2]);
      // On the mantel: a clock or a picture in the middle, candlesticks, something brought home.
      setSmall(p, R.pick(['clock', 'photo']), 0, 1.26, .02, c, R, { turn: 0 });
      for (const side of [-1, 1]) setSmall(p, R.pick(['candle', 'candle', 'vase', 'jar']), side * (w / 2 - .12), 1.26, .04, c, R);
      // And beside it, the basket the logs come from.
      const from = p.mark; SMALLS.basket(p, c, R); for (let i = 0; i < 3; i++) p.rod('wood', .04, .045, .3, (i - 1) * .07, .06, 0, toned(c.wood, .7 + i * .1), 6); p.move(from, w / 2 - .04, .06, d / 2 + .3, R.range(0, 3));
      p.move(whole, 0, 0, -.25, 0);
    },
  },
  bath: {
    size: o => [o.w ?? 1.6, .74, .6],
    make(p, o, c, R) {
      const [w, d] = this.size(o), white = c.ceramic;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.ball('metal', .04, sx * (w / 2 - .16), .05, sz * (d / 2 - .1), c.brass, [1, 1.3, 1], [8, 6]);
      p.box('hard', w - .1, .05, d - .1, 0, .1, 0, white, .02);
      for (const side of [-1, 1]) { p.box('hard', w, .44, .05, 0, .12, side * (d / 2 - .025), white, .022); p.box('hard', .05, .44, d - .06, side * (w / 2 - .025), .12, 0, white, .022); p.box('hard', w + .03, .035, .09, 0, .55, side * (d / 2 - .03), white, .016); p.box('hard', .09, .035, d - .02, side * (w / 2 - .03), .55, 0, white, .016); }
      p.rod('metal', .012, .012, .22, -w / 2 + .1, .58, -.08, c.brass, 8); p.rod('metal', .012, .012, .22, -w / 2 + .1, .58, .08, c.brass, 8); p.box('metal', .12, .02, .22, -w / 2 + .15, .78, 0, c.brass, .008);
      // A towel left over the side.
      const x = R.range(-.1, w / 2 - .3); p.box('cloth', .36, .012, .1, x, .586, d / 2 - .03, c.linen); p.box('cloth', .36, .3, .012, x, .29, d / 2 + .012, c.linen); p.box('cloth', .36, .16, .012, x, .43, d / 2 - .06, c.linen);
    },
  },
  washstand: {
    size: () => [.62, .46, .86], top: .86,
    make(p, o, c) {
      p.box('wood', .58, .08, .4, 0, 0, -.01, toned(c.paint, .7)); p.box('wood', .62, .68, .44, 0, .08, -.01, c.paint);
      fronts(p, -.3, .3, .1, .74, .215, toned(c.paint, 1.06), c, { drawers: false, every: .3 });
      p.box('hard', .66, .03, .48, 0, .76, 0, c.ceramic, .01);
      p.turned('hard', [[0, 0], [.1, 0], [.2, .09], [.215, .1], [.19, .1], [.09, .02], [0, .02]], 0, .79, .02, c.ceramic, 14);
      p.rod('metal', .011, .013, .14, 0, .79, -.19, c.brass, 8); p.box('metal', .014, .014, .1, 0, .92, -.15, c.brass);
    },
  },
  toilet: {
    size: () => [.42, .68, .82],
    make(p, o, c) {
      const white = c.ceramic;
      p.turned('hard', [[0, 0], [.13, 0], [.11, .1], [.14, .26], [.2, .38], [.2, .4], [.15, .4], [.12, .3], [0, .22]], 0, 0, .1, white, 14);
      p.parts[p.parts.length - 1].geometry.translate(0, 0, -.1).scale(1, 1, 1.25).translate(0, 0, .1);
      p.add('wood', new THREE.TorusGeometry(.17, .028, 5, 16).rotateX(Math.PI / 2).scale(1, 1, 1.25).translate(0, .415, .1), c.dark);
      p.box('hard', .2, .34, .16, 0, 0, -.2, white, .03); p.box('hard', .4, .36, .17, 0, .44, -.25, white, .03); p.box('hard', .42, .03, .19, 0, .8, -.25, white, .012); p.box('metal', .05, .014, .02, .14, .72, -.16, c.brass);
    },
  },
  // A shop's counter: panelled to the room, open to whoever serves behind it.
  bar: {
    size: o => [o.w ?? 2.2, .6, 1.02], top: 1.02,
    make(p, o, c) {
      const [w, d, h] = this.size(o), panels = Math.max(2, Math.round(w / .55)), wide = (w - .08) / panels;
      p.box('wood', w - .04, .1, d - .12, 0, 0, 0, toned(c.dark, .8)); p.box('wood', w, h - .15, .05, 0, .1, d / 2 - .06, c.wood);
      for (const side of [-1, 1]) p.box('wood', .05, h - .15, d - .1, side * (w / 2 - .025), .1, -.02, c.wood);
      for (let i = 0; i < panels; i++) { const x = -w / 2 + .04 + (i + .5) * wide; p.box('wood', wide - .1, h - .4, .012, x, .22, d / 2 - .03, toned(c.wood, .84)); p.box('wood', .05, h - .15, .02, x - wide / 2, .1, d / 2 - .028, toned(c.wood, 1.05)); }
      p.box('wood', w, .06, .03, 0, .1, d / 2 - .02, c.dark); p.box('wood', w - .1, .03, d - .14, 0, .5, -.03, toned(c.wood, .8));
      p.box('wood', w + .08, .05, d + .1, 0, h - .05, .02, c.dark, .016);
    },
  },
  workbench: {
    size: o => [o.w ?? 1.9, .68, .9], top: .9,
    make(p, o, c) {
      const [w, d, h] = this.size(o);
      tableOf(p, w, d, h, c, { thick: .07, leg: .09, colour: c.pale, shelf: true });
      // A vise at one end, its screw and bar standing out from the front.
      p.box('metal', .16, .12, .06, w / 2 - .22, h - .13, d / 2 + .03, c.iron, .01); p.box('metal', .16, .12, .03, w / 2 - .22, h - .13, d / 2 + .11, c.iron, .008); p.bar('metal', .012, .24, w / 2 - .22, h - .07, d / 2 + .19, c.steel, 6);
    },
  },
  cabinet: {
    size: () => [.46, .6, 1.32], top: 1.32,
    make(p, o, c) { const grey = rgb(0x6f757a); p.box('metal', .46, 1.32, .6, 0, 0, 0, grey, .008); for (let i = 0; i < 4; i++) { p.box('metal', .41, .29, .014, 0, .03 + i * .32, .301, toned(grey, 1.12), .004); p.box('metal', .14, .02, .02, 0, .22 + i * .32, .315, c.steel); p.box('hard', .1, .05, .003, 0, .12 + i * .32, .309, c.paper); } },
  },
  barrel: { size: () => [.6, .6, .8], top: .8, make(p, o, c) { barrelOf(p, c); } },
  crate: { size: () => [.6, .44, .42], top: .42, make(p, o, c) { crateOf(p, c); } },
  sack: { size: () => [.5, .44, .46], make(p, o, c, R) { sackOf(p, c, R); } },
  chest: {
    size: () => [.9, .46, .5], top: .5,
    make(p, o, c) { p.box('wood', .9, .34, .46, 0, 0, 0, c.wood, .012); p.box('wood', .92, .14, .48, 0, .34, 0, toned(c.wood, .9), .05); for (const x of [-.32, .32]) p.box('metal', .04, .5, .485, x, 0, 0, c.iron); p.box('metal', .07, .09, .02, 0, .27, .235, c.brass); },
  },
  basket: { size: () => [.36, .36, .34], make(p, o, c, R) { SMALLS.basket(p, c, R); p.parts.slice(-2).forEach(part => part.geometry.scale(1.2, 1.5, 1.2)); if (o.full !== false) p.ball('cloth', .16, 0, .2, 0, R.pick([c.linen, c.cloth, c.accent]), [1, .5, 1]); } },
  bucket: { size: () => [.32, .32, .3], make(p, o, c) { p.turned('wood', [[0, 0], [.12, 0], [.15, .28], [.135, .28], [.11, .02], [0, .02]], 0, 0, 0, c.pale, 12); for (const y of [.05, .22]) p.rod('metal', .125 + y * .1, .125 + y * .1, .02, 0, y, 0, c.iron, 12); p.add('metal', new THREE.TorusGeometry(.14, .006, 5, 12, Math.PI).translate(0, .27, 0), c.iron); } },
  // What it stands in is as wide as its leaves spread: a plant in a corner does not grow through the wall.
  plant: { size: o => [(o.h ?? 1.1) > .6 ? .62 : .4, (o.h ?? 1.1) > .6 ? .62 : .4, o.h ?? 1.1], make(p, o, c, R) { plantOf(p, c, R, o.h ?? 1.1); } },
  lamp: {
    size: () => [.36, .36, 1.55],
    make(p, o, c) { p.rod('metal', .13, .15, .03, 0, 0, 0, c.iron, 14); p.rod('metal', .012, .012, 1.3, 0, .03, 0, c.brass, 8); p.rod('glow', .12, .2, .24, 0, 1.3, 0, rgb(0xf0e2c2), 14); },
  },
  // What a smith works at: the anvil on its block, and the tub the iron is quenched in.
  anvil: {
    size: () => [.7, .4, .82],
    make(p, o, c) {
      p.rod('wood', .2, .22, .5, 0, 0, 0, c.dark, 10);
      p.box('metal', .3, .08, .2, 0, .5, 0, c.iron); p.box('metal', .18, .1, .12, 0, .58, 0, c.iron); p.box('metal', .42, .1, .16, .02, .68, 0, toned(c.iron, 1.4), .008);
      p.add('metal', new THREE.ConeGeometry(.07, .26, 8).rotateZ(Math.PI / 2).scale(1, .7, 1).translate(-.3, .73, 0), toned(c.iron, 1.4));
      setSmall(p, 'hammer', .12, .78, 0, c, randomOf('anvil'), { turn: .4 });
    },
  },
  // A smith's hearth: a raised bed of coals under a hood.
  forge: {
    size: o => [1.3, .9, o.rise ?? 2.5],
    make(p, o, c, R) {
      const h = o.rise ?? 2.5, brick = [1, .78, .66];
      p.box('stone', 1.3, .78, .9, 0, 0, 0, brick); p.box('stone', 1.36, .08, .96, 0, .78, 0, toned(c.stone, .8));
      p.box('fire', .7, .05, .5, 0, .85, -.05, [1, .36, .08], .02);
      for (let i = 0; i < 9; i++) p.ball(i % 3 ? 'stone' : 'fire', R.range(.04, .07), R.range(-.3, .3), .9, R.range(-.25, .15), i % 3 ? c.smoked : [1, .3, .06], [1, .7, 1], [6, 4]);
      p.add('metal', new THREE.CylinderGeometry(.2, .62, .7, 4).rotateY(Math.PI / 4).scale(1.25, 1, .9).translate(0, 1.85, -.05), c.iron);
      p.box('metal', .4, Math.max(.1, h - 2.2), .36, 0, 2.2, -.05, c.iron);
    },
  },
  lumber: {
    size: () => [2.2, .5, .4],
    make(p, o, c, R) { for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - (row > 1 ? 1 : 0); i++) { const long = R.range(1.6, 2.15); p.box('wood', long, .045, .15, R.range(-.02, .02), .03 + row * .09, -.16 + i * .16 + R.range(-.01, .01), toned(c.pale, R.range(.85, 1.1))); } for (const x of [-.6, .6]) p.box('wood', .06, .03, .5, x, 0, 0, c.dark); },
  },
  // Where coats, a hat and the day's boots are left by the door. Hangs on the wall: its back is the wall.
  coats: {
    // As wide as the coats hang, not as the board they hang from.
    size: o => [o.w ?? 1.06, .3, 1.75], wall: true,
    make(p, o, c, R) {
      const back = -.15, w = o.w ?? 1.06, narrow = w < .9;
      p.box('wood', w - .2, .1, .022, 0, 1.56, back + .011, c.dark, .006);
      const pegs = [-.32, -.11, .11, .32].filter(x => Math.abs(x) <= w / 2 - .19);
      for (const x of pegs) p.bar('wood', .012, .08, x, 1.61, back + .06, c.pale, 6, 'z');
      const hung = pegs.filter(() => R.chance(.72)), tints = [toned(c.cloth, .7), rgb(0x3a3a40), c.leather, toned(c.accent, .8)];
      hung.slice(0, 3).forEach((x, i) => {
        // A coat: wide at the hem, its sleeves hanging beside it.
        const tint = tints[(i + R.int(0, 3)) % tints.length], long = R.range(.72, .98), from = p.mark;
        p.add('cloth', new THREE.CylinderGeometry(.09, .2, long, 8).scale(1, 1, .4).translate(0, -long / 2, 0), tint);
        for (const side of [-1, 1]) p.add('cloth', new THREE.CylinderGeometry(.045, .05, long * .62, 6).scale(1, 1, .7).translate(side * .16, -long * .36, .01), toned(tint, .9));
        p.move(from, x, 1.6, back + .1, R.range(-.12, .12));
      });
      if (hung.length < pegs.length) { const x = pegs.find(at => !hung.includes(at)); p.turned('cloth', [[0, 0], [.17, 0], [.165, .012], [.09, .02], [.085, .1], [.06, .12], [0, .12]], 0, 0, 0, c.leather, 12); p.parts[p.parts.length - 1].geometry.rotateX(Math.PI / 2 - .2).translate(x, 1.6, back + .1); }
      // Boots under them, not quite side by side.
      for (let pair = 0, n = narrow ? 1 : R.int(1, 2); pair < n; pair++) for (const side of [-1, 1]) { const from = p.mark, tint = pair ? toned(c.leather, 1.5) : toned(c.leather, .7); p.box('cloth', .1, .08, .27, 0, 0, 0, tint, .035); p.rod('cloth', .05, .048, pair ? .08 : .2, 0, .07, -.07, tint, 8); p.move(from, (narrow ? 0 : -.2 + pair * .42) + side * .065, 0, back + .2 + R.range(-.02, .03), R.range(-.2, .2)); }
    },
  },
  // A towel rail on the wall, with what is drying on it.
  rail: {
    size: () => [.6, .12, 1.1], wall: true,
    make(p, o, c, R) { const back = -.06; p.bar('metal', .01, .6, 0, 1.05, back + .08, c.brass, 8); for (const side of [-1, 1]) p.box('metal', .02, .02, .08, side * .29, 1.04, back + .04, c.brass); for (const [x, tint] of [[-.13, c.linen], [.14, o.cloth ?? c.cloth]]) { const long = R.range(.4, .55); p.box('cloth', .22, long, .012, x, 1.06 - long, back + .095, tint); p.box('cloth', .22, long * .6, .012, x, 1.06 - long * .6, back + .065, toned(tint, .93)); p.box('cloth', .22, .012, .042, x, 1.058, back + .08, tint); } },
  },
  // A shelf on brackets, with things on it.
  wallshelf: {
    size: o => [o.w ?? .9, .2, .3], wall: true,
    make(p, o, c, R) { const [w, d] = this.size(o), back = -d / 2; p.box('wood', w, .025, d, 0, 0, 0, c.wood, .006); for (const side of [-1, 1]) { p.box('wood', .025, .14, .02, side * (w / 2 - .12), -.14, back + .01, c.dark); p.box('wood', .025, .02, d - .04, side * (w / 2 - .12), -.02, 0, c.dark); } const from = p.mark; stock(p, o.stock ?? 'wares', -w / 2 + .03, w / 2 - .03, 0, .28, d, c, R); p.move(from, 0, .025, 0, 0); },
  },
  // Wall cupboards over a worktop.
  wallcupboard: {
    size: o => [o.w ?? .9, .32, .62], wall: true,
    make(p, o, c) { const [w, d, h] = this.size(o), paint = c.paint; p.box('wood', w, h, d, 0, 0, 0, paint); p.box('wood', w + .03, .03, d + .02, 0, h, .005, toned(paint, .86), .008); const count = Math.max(1, Math.round(w / .45)), wide = w / count; for (let i = 0; i < count; i++) { const x = -w / 2 + (i + .5) * wide; p.box('wood', wide - .014, h - .02, .02, x, .01, d / 2, toned(paint, 1.06), .004); p.box('wood', wide - .1, h - .12, .008, x, .06, d / 2 + .012, toned(paint, .9)); p.ball('metal', .013, x + (i % 2 ? -1 : 1) * (wide / 2 - .05), .08, d / 2 + .028, c.brass, [1, 1, 1], [6, 4]); } },
  },
  // Pans and ladles on a rail.
  panrail: {
    size: o => [o.w ?? .8, .1, .5], wall: true,
    make(p, o, c, R) { const w = o.w ?? .8, back = -.05; p.box('wood', w, .05, .02, 0, .42, back + .01, c.dark); for (let i = 0, n = Math.max(2, Math.round(w / .26)); i < n; i++) { const x = -w / 2 + (i + .5) * w / n, r = R.range(.085, .12), copper = i % 2 ? c.iron : rgb(0x9a5a34); p.rod('metal', .006, .006, .05, x, .4, back + .04, c.iron, 5); p.bar('metal', r, .035, x, .4 - .16 - r, back + .045, copper, 12, 'z'); p.box('metal', .022, .17, .01, x, .24, back + .03, copper); } },
  },
  // Tools hung where the hand finds them.
  toolboard: {
    size: o => [o.w ?? 1.2, .08, .7], wall: true,
    make(p, o, c, R) {
      const w = o.w ?? 1.2, back = -.04; p.box('wood', w, .7, .018, 0, 0, back + .009, toned(c.pale, .8));
      for (let i = 0, n = Math.max(3, Math.round(w / .24)); i < n; i++) {
        const x = -w / 2 + (i + .5) * w / n, kind = i % 4, from = p.mark;
        if (kind === 0) { p.box('wood', .03, .28, .03, 0, 0, 0, c.pale, .01); p.box('metal', .11, .04, .035, 0, .28, 0, c.iron); }
        else if (kind === 1) { p.box('metal', .09, .36, .004, 0, .06, 0, c.steel); p.box('wood', .1, .1, .022, 0, .4, 0, c.dark, .008); }
        else if (kind === 2) { p.rod('wood', .014, .014, .13, 0, .25, 0, c.dark, 6); p.box('metal', .016, .25, .005, 0, 0, 0, c.steel); }
        else { p.add('metal', new THREE.TorusGeometry(.07, .008, 5, 12).translate(0, .3, 0), c.iron); p.box('metal', .02, .24, .01, 0, 0, 0, c.iron); }
        p.move(from, x, R.range(.12, .26), back + .035, 0, [0, R.range(-.12, .12)]);
      }
    },
  },
  picture: {
    size: o => [o.w ?? .6, .04, o.h ?? .45], wall: true,
    make(p, o, c, R) {
      const [w, , h] = this.size(o), back = -.02, frame = R.chance(.5) ? c.dark : mixed(c.brass, c.wood, .5), f = .035;
      for (const side of [-1, 1]) { p.box('wood', f, h, .028, side * (w / 2 - f / 2), 0, back + .014, frame, .006); p.box('wood', w - f * 2, f, .028, 0, side > 0 ? h - f : 0, back + .014, frame, .006); }
      // A landscape in three bands, or a field of the household's own colours.
      const x0 = -w / 2 + f, wide = w - f * 2, y0 = f, tall = h - f * 2, z = back + .012;
      const style = R();
      if (style < .5) {
        // A landscape: sky, far hills, near ground, and the sun or the moon in it.
        const sky = mixed(rgb(0xa9c3d6), c.linen, R.range(0, .5)), land = toned(mixed(c.leaf, c.straw, R.range(.1, .7)), 1.2), line = R.range(.35, .55);
        p.box('hard', wide, tall * (1 - line), .006, 0, y0 + tall * line, z, sky); p.box('hard', wide, tall * line * .45, .007, 0, y0 + tall * line * .62, z, mixed(land, sky, .45)); p.box('hard', wide, tall * line * .62, .008, 0, y0, z, land);
        if (R.chance(.6)) p.bar('hard', Math.min(wide, tall) * R.range(.05, .09), .002, R.range(-.3, .3) * wide, y0 + tall * R.range(.74, .86), z + .004, rgb(0xf3e3b0), 12, 'z');
      } else if (style < .76) {
        // A portrait: a head and shoulders against a dark ground.
        const ground = toned(mixed(c.dark, c.cloth, R.range(.1, .5)), .7), head = Math.min(wide * .2, tall * .17);
        p.box('hard', wide, tall, .006, 0, y0, z, ground); p.box('hard', Math.min(wide * .6, head * 3.4), tall * .3, .007, 0, y0, z, toned(R.pick([c.cloth, c.accent, c.leather]), .7));
        p.bar('hard', head, .002, 0, y0 + tall * .3 + head * .9, z + .005, rgb(R.pick([0xc79a7a, 0xb58468, 0x8a5a44, 0xd9b294])), 12, 'z');
      } else {
        // Something of the household's own colours: fruit on a cloth, flowers in a jug.
        p.box('hard', wide, tall, .006, 0, y0, z, mixed(c.linen, c.wall, .5)); p.box('hard', wide, tall * .28, .007, 0, y0, z, toned(c.cloth, .8));
        for (let i = 0, n = R.int(2, 4); i < n; i++) p.bar('hard', Math.min(wide, tall) * R.range(.07, .13), .002, R.range(-.28, .28) * wide, y0 + tall * R.range(.3, .5), z + .005 + i * .001, R.pick([c.accent, c.clay, rgb(0xc9a24a), c.leaf]), 10, 'z');
      }
    },
  },
  mirror: {
    size: o => [o.w ?? .5, .04, o.h ?? .7], wall: true,
    make(p, o, c) { const [w, , h] = this.size(o), back = -.02; p.box('wood', w, h, .024, 0, 0, back + .012, c.dark, .01); p.box('metal', w - .08, h - .08, .006, 0, .04, back + .024, rgb(0xcfd6da)); },
  },
  board: {
    size: o => [o.w ?? 1.4, .04, .9], wall: true,
    make(p, o, c) { const w = o.w ?? 1.4, back = -.02; p.box('metal', w, .9, .02, 0, 0, back + .01, c.steel); p.box('hard', w - .05, .85, .006, 0, .025, back + .02, rgb(0xf2f2ee)); p.box('metal', w * .5, .02, .06, 0, -.01, back + .04, c.steel); for (let i = 0; i < 3; i++) p.box('hard', w * (.5 - i * .1), .012, .003, -w * .15, .65 - i * .12, back + .024, rgb([0x2a4a8a, 0x8a2a2a, 0x2a2a2a][i])); },
  },
  // Curtains at a window `w` wide whose head is `head` above the floor: drawn back to both sides, under a pole.
  curtains: {
    size: o => [(o.w ?? 1) + .5, .12, o.head ?? 2.1], wall: true,
    make(p, o, c) {
      const w = o.w ?? 1, top = (o.head ?? 2.1) + .1, long = Math.max(.5, top - (o.foot ?? .7)), back = -.06, tint = o.cloth ?? c.accent;
      p.bar('wood', .014, w + .5, 0, top, back + .08, c.dark, 8);
      for (const side of [-1, 1]) { p.ball('wood', .024, side * (w / 2 + .26), top, back + .08, c.dark, [1, 1, 1], [6, 4]); p.box('wood', .02, .02, .08, side * (w / 2 + .12), top - .01, back + .04, c.dark); p.add('cloth', drape(.36, long, 3, .035, 12).translate(side * (w / 2 + .05), top - .01, back + .08), toned(tint, side > 0 ? 1 : .96)); }
    },
  },
  // A lamp hung from the ceiling, for where no fitter is at hand: `drop` below its rose.
  pendant: {
    size: () => [.4, .4, .7],
    make(p, o, c) { const drop = o.drop ?? .6; p.rod('metal', .05, .05, .025, 0, -.025, 0, c.brass, 12); p.rod('metal', .006, .006, drop - .2, 0, -drop + .18, 0, c.iron, 5); p.turned('glow', [[.2, -.15], [.07, -.02], [.03, 0], [.03, -.03], [.06, -.04], [.19, -.16], [.2, -.15]], 0, -drop + .18, 0, rgb(0xf3e6c8), 12); p.ball('glow', .045, 0, -drop + .07, 0, rgb(0xfff0d0), [1, 1, 1], [8, 5]); },
  },
};
/** The furniture there are words for. */
export const FURNITURE_KINDS = Object.freeze(Object.keys(PIECES));

/** [width, depth, height] of what a piece stands in, and the height things are set down on it (null where it has no top). */
export function furnitureSize(kind, options = {}) {
  const piece = PIECES[kind];
  if (!piece) throw new Error(`No furniture named "${kind}". Use one of ${FURNITURE_KINDS.join(', ')}.`);
  const [width, depth, height] = piece.size(options), top = typeof piece.top === 'function' ? piece.top(options) : piece.top ?? null;
  return { width, depth, height, top, wall: !!piece.wall };
}

/** Draws one piece into `pen`, standing on the origin with its back at -depth / 2. Use `pen.move` to set it where it goes. */
export function drawFurniture(pen, kind, options, palette, random) {
  furnitureSize(kind, options);
  PIECES[kind].make(pen, options ?? {}, palette, random);
}

export { stock as stockShelf, drape, barrelOf, crateOf, sackOf };
