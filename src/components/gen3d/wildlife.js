// Life in a level. A landscape with nothing moving in it is a model of one:
// what makes a meadow a meadow is the rabbit that stops and looks, and a sea
// is empty until something swims under it and something circles over it.
//
// What lives in a scene is chosen from what the scene holds, never from what
// it is called: fish where there is water to swim in, rabbits, foxes and deer
// on grass and forest floor, crabs on sand beside water, butterflies over
// grass, birds over open land and gulls over a sea. Nothing is put where it
// does not belong: a ship's deck is not ground, a stone basin is not a pond,
// an interior has no sky, and a world without air has nothing in it at all.
//
// Every animal is real geometry, a few dozen triangles, drawn with all the
// others of its kind in one or two instanced meshes with plain standard
// materials, so both renderers draw them and an export carries them. They
// are moved by one update callback from the time alone: the same scene shows
// the same animals in the same places at the same second, and a frame costs a
// few hundred matrices and no allocation.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { randomSource, seedOf } from './foliage.js';
import { surveyGround, insideWater } from './groundCover.js';
import { waterUniforms, waterSwell } from './water.js';
import { findAtmosphere, resolveAtmosphere } from './atmosphere.js';

/**
 * What can live in a level. `lives` is where: in 'water', on 'land', 'low'
 * over it, or in the 'sky'. `on` are the grounds it keeps to, `each` the
 * square metres of them one animal needs, `least` the area below which there
 * are none, `most` how many a level holds however wide it is.
 */
export const SPECIES = Object.freeze({
  fish: { lives: 'water', each: 14, least: 3, most: 30 },
  rabbit: { lives: 'land', on: ['grass', 'forest', 'snow'], each: 420, least: 80, most: 7 },
  fox: { lives: 'land', on: ['grass', 'forest', 'earth', 'snow'], each: 2600, least: 700, most: 2 },
  deer: { lives: 'land', on: ['forest', 'grass'], each: 1900, least: 1100, most: 4 },
  crab: { lives: 'land', on: ['sand'], beside: 'water', each: 130, least: 40, most: 8 },
  butterfly: { lives: 'low', on: ['grass', 'forest'], each: 110, least: 25, most: 14 },
  bird: { lives: 'sky', each: 260, least: 150, most: 11 },
  gull: { lives: 'sky', over: 'sea', most: 6 },
});

/**
 * The animals of a level, from what it holds: `level` is { land: { grass,
 * forest, earth, sand, snow } in open square metres, water: [{ sea, area,
 * held }], interior, air }. Returns [{ species, count, on?, water? }]: `on`
 * the grounds a land animal was given, `water` which sheet a shoal swims in.
 * Nothing for an interior or a world without air; no fish without water or
 * in water something built holds (`held`), no land animal without ground of
 * its own kind. The same level and `seed` always give the same answer.
 */
export function chooseWildlife(level = {}, { seed = 1 } = {}) {
  if (!level || level.interior || level.air === 0) return [];
  const land = level.land ?? {}, waters = level.water ?? [], random = randomSource(seedOf(seed) * 31 + 7), chosen = [];
  const open = Object.values(land).reduce((sum, area) => sum + (area > 0 ? area : 0), 0), sea = waters.some(water => water?.sea);
  let swimming = 0;
  waters.forEach((water, index) => {
    const area = Number.isFinite(water?.area) ? water.area : 0, room = SPECIES.fish.most * 2 - swimming;
    if (water?.held || area < SPECIES.fish.least || room <= 0) return;
    const count = Math.min(room, water.sea ? SPECIES.fish.most : 16, Math.max(2, Math.round(area / SPECIES.fish.each)));
    swimming += count; chosen.push({ species: 'fish', count, water: index });
  });
  for (const [species, kind] of Object.entries(SPECIES)) {
    if (kind.lives !== 'land' && kind.lives !== 'low') continue;
    if (kind.beside === 'water' && !waters.some(water => !water?.held)) continue;
    const on = kind.on.filter(ground => land[ground] > 0), area = on.reduce((sum, ground) => sum + land[ground], 0);
    if (area < kind.least) continue;
    chosen.push({ species, count: Math.min(kind.most, Math.max(1, Math.round(area / kind.each))), on });
  }
  if (sea) chosen.push({ species: 'gull', count: Math.min(SPECIES.gull.most, 3 + Math.floor(random() * 4)) });
  if (open >= SPECIES.bird.least) chosen.push({ species: 'bird', count: Math.min(SPECIES.bird.most, Math.max(4, Math.round(open / SPECIES.bird.each))) });
  return chosen;
}

// Water that something built holds is no place for fish, wherever it stands: a basin, a fountain, a trough, a swimming
// pool. Unless it is also called what open water is called (a rock pool, a tide pool).
const HELD = new Set(['basin', 'fountain', 'bath', 'baths', 'trough', 'well', 'tub', 'bowl', 'tank', 'sink', 'bucket', 'barrel', 'cistern', 'pool', 'jacuzzi', 'spa', 'glass', 'cup', 'jug', 'vase', 'bottle', 'cauldron', 'pot', 'puddle', 'gutter', 'drain']);
const OPEN = new Set(['pond', 'lake', 'lagoon', 'river', 'stream', 'creek', 'sea', 'ocean', 'bay', 'tide', 'tidal', 'rock', 'spring', 'oasis', 'marsh', 'swamp', 'moat']);
const wordsOf = text => String(text ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const heldByName = (node, root) => {
  let held = false;
  for (let at = node; at && at !== root; at = at.parent) for (const word of wordsOf(at.name)) { if (OPEN.has(word)) return false; if (HELD.has(word)) held = true; }
  return held;
};

const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };
const covered = (node, root) => { for (let at = node; at && at !== root; at = at.parent) if (at.userData?.cover) return true; return false; };
const worldBox = node => {
  if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); return new THREE.Box3().copy(node.boundingBox).applyMatrix4(node.matrixWorld); }
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  return new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
};

/**
 * What a scene holds for animals to live in: its natural ground as places to
 * stand (surveyGround, with trees and boulders kept clear), the open square
 * metres of each kind (`land`), every sheet of water with where it lies and
 * how much of it there is (`water`), the box of all that is built (`bounds`)
 * and where its flowers are. `interior` and `air` are from its atmosphere.
 * Water is `held` when it is not a sea and either lies on none of the natural
 * ground or is named for what holds it: a basin on a table, a fountain in a
 * paved square and a swimming pool on a lawn are water, and nothing lives in
 * them.
 */
export function surveyLevel(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const mood = resolveAtmosphere(findAtmosphere(root)), grounds = surveyGround(root, { scale, trunks: true }), land = {}, footing = new THREE.Box3();
  for (const laid of grounds) {
    let open = 0;
    for (let r = 0; r < laid.rows; r += 2) for (let c = 0; c < laid.columns; c += 2) if (laid.open(laid.box.min.x + (c + .5) * laid.cell, laid.box.min.z + (r + .5) * laid.cell)) open += 4 * laid.cell * laid.cell;
    laid.openArea = open / (scale * scale);
    land[laid.kind] = (land[laid.kind] ?? 0) + laid.openArea;
    footing.union(laid.box);
  }
  const water = [], bounds = new THREE.Box3(), flowers = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    const material = Array.isArray(node.material) ? null : node.material;
    if (waterUniforms(material)) {
      if (node.name === 'water_horizon' || node.userData?.isWaterfall) return;
      const box = worldBox(node), size = box.getSize(new THREE.Vector3());
      // A sheet stood on end is a fall, and one a hand wide is a gutter: nothing swims in either.
      if (Math.min(size.x, size.z) < .6 * scale || size.y > Math.max(size.x, size.z)) return;
      water.push({ node, box, size, level: box.max.y, sea: !!node.getObjectByName('water_horizon'), swell: waterSwell(node) * node.matrixWorld.getMaxScaleOnAxis() });
      return;
    }
    if (node.userData?.excludeFromBBox || covered(node, root)) return;
    bounds.union(worldBox(node));
  });
  for (const sheet of water) {
    const q = sheet.node.geometry.parameters ?? {}, type = sheet.node.geometry.type, round = (type === 'RingGeometry' && !(q.innerRadius > 0)) || type === 'CircleGeometry' || type === 'CylinderGeometry';
    // An open sea is counted by the stretch of it that lies along the land, a boat's length out; a pond by its own size.
    const around = footing.isEmpty() ? bounds : footing, shore = around.isEmpty() ? 60 * scale : 2 * (around.max.x - around.min.x + around.max.z - around.min.z);
    sheet.area = (sheet.sea ? shore * 8 * scale : sheet.size.x * sheet.size.z * (round ? Math.PI / 4 : sheet.node.geometry.userData?.outline ? .75 : 1)) / (scale * scale);
    sheet.inside = sheet.sea ? () => true : insideWater(sheet.node, sheet.box);
    sheet.held = !sheet.sea && (heldByName(sheet.node, root) || !grounds.some(laid => laid.waters.some(wet => wet.node === sheet.node)));
  }
  const bloom = root.getObjectByName('flowers');
  if (bloom?.isInstancedMesh) {
    const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
    for (let i = 0; i < bloom.count; i += Math.max(1, Math.floor(bloom.count / 60))) { bloom.getMatrixAt(i, matrix); flowers.push(at.setFromMatrixPosition(matrix).applyMatrix4(bloom.matrixWorld).clone()); }
  }
  return { interior: mood.interior, air: mood.air, grounds, land, water, bounds, footing, flowers };
}

// ── Bodies ───────────────────────────────────────────────────────────────────
// Each faces +Z and stands on y = 0, in metres. A body is one merged mesh; what moves on it (a tail, wings, legs) is a
// second one, drawn once for each place it hangs from.

const paint = (geometry, color) => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry, tone = new THREE.Color(color), count = flat.attributes.position.count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([tone.r, tone.g, tone.b], i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
};
const ball = (rx, ry, rz, x, y, z, color, { around = 8, up = 6, tilt = 0 } = {}) => paint(new THREE.SphereGeometry(1, around, up).scale(rx, ry, rz).rotateX(tilt).translate(x, y, z), color);
const cone = (radius, length, x, y, z, color, { sides = 6, rx = 0, rz = 0, flat = 1 } = {}) => paint(new THREE.ConeGeometry(radius, length, sides).scale(flat, 1, 1).rotateX(rx).rotateZ(rz).translate(x, y, z), color);
const plate = (w, h, d, x, y, z, color) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
// A leg hangs from its top, where it swings.
const leg = (top, foot, length, color) => paint(new THREE.CylinderGeometry(top, foot, length, 6).translate(0, -length / 2, 0), color);
const join = parts => { const merged = mergeGeometries(parts, false); merged.computeBoundingBox(); merged.computeBoundingSphere(); return merged; };

const WHITE = 0xffffff, DARK = 0x16130f;
const BODIES = {
  // Painted white: each fish takes its colour from its instance.
  fish: () => ({
    body: join([ball(.045, .062, .16, 0, 0, 0, WHITE, { around: 8, up: 6 }), cone(.045, .075, 0, .078, -.02, 0xcfcfcf, { sides: 4, flat: .18 }), ball(.012, .012, .012, .034, .016, .11, DARK, { around: 5, up: 4 }), ball(.012, .012, .012, -.034, .016, .11, DARK, { around: 5, up: 4 })]),
    limb: join([cone(.075, .12, 0, 0, -.06, 0xdcdcdc, { sides: 4, rx: Math.PI / 2, flat: .14 })]),
    hangs: [[0, 0, -.15]], axis: 'y', glossy: true,
  }),
  bird: ({ back = 0x3b3d44, breast = 0x8d7f70 } = {}) => ({
    body: join([ball(.04, .04, .1, 0, 0, 0, back), ball(.036, .03, .07, 0, -.012, .02, breast), ball(.03, .03, .034, 0, .022, .1, back), cone(.009, .036, 0, .018, .147, 0xd9a13a, { sides: 5, rx: Math.PI / 2 }), plate(.05, .006, .09, 0, .004, -.13, back)]),
    limb: join([plate(.2, .007, .1, .1, 0, .005, back), plate(.1, .006, .06, .24, 0, -.012, back)]),
    hangs: [[.028, .012, 0], [-.028, .012, 0]], axis: 'z', wings: true,
  }),
  gull: () => ({
    body: join([ball(.06, .06, .16, 0, 0, 0, 0xf3f3ee), ball(.045, .045, .05, 0, .03, .16, 0xf6f6f2), cone(.012, .06, 0, .024, .235, 0xe2a52e, { sides: 5, rx: Math.PI / 2 }), plate(.08, .008, .11, 0, .004, -.2, 0xe9e9e4)]),
    limb: join([plate(.34, .01, .15, .17, 0, .01, 0xb7bdc5), plate(.2, .008, .09, .42, 0, -.02, 0x8f969f), plate(.06, .007, .06, .54, 0, -.03, 0x26282c)]),
    hangs: [[.04, .02, .02], [-.04, .02, .02]], axis: 'z', wings: true,
  }),
  // A wing only, painted white: two to a butterfly, each the colour of its instance.
  butterfly: () => ({
    body: join([ball(.006, .006, .03, 0, 0, 0, DARK, { around: 5, up: 4 })]),
    limb: join([paint(new THREE.CircleGeometry(.05, 7).rotateX(-Math.PI / 2).scale(1, 1, .8).translate(.05, 0, .012), WHITE), paint(new THREE.CircleGeometry(.036, 6).rotateX(-Math.PI / 2).scale(1, 1, .8).translate(.036, 0, -.04), 0xdedede)]),
    hangs: [[.004, 0, 0], [-.004, 0, 0]], axis: 'z', wings: true, thin: true,
  }),
  rabbit: ({ fur = 0x8b7355, pale = 0xcdbd9f } = {}) => ({
    body: join([ball(.085, .09, .14, 0, .125, 0, fur), ball(.05, .07, .075, .06, .09, -.06, fur), ball(.05, .07, .075, -.06, .09, -.06, fur), ball(.06, .06, .066, 0, .21, .14, fur),
      ball(.015, .062, .024, .028, .31, .115, fur, { tilt: -.25 }), ball(.015, .062, .024, -.028, .31, .115, fur, { tilt: -.25 }), ball(.036, .036, .036, 0, .14, -.155, WHITE),
      ball(.02, .042, .03, .04, .042, .1, pale), ball(.02, .042, .03, -.04, .042, .1, pale), ball(.011, .011, .011, .046, .225, .178, DARK, { around: 5, up: 4 }), ball(.011, .011, .011, -.046, .225, .178, DARK, { around: 5, up: 4 })]),
    shadow: true,
  }),
  fox: ({ fur = 0xc4622a, pale = 0xf1ece2, socks = 0x35261f } = {}) => ({
    body: join([ball(.085, .095, .25, 0, .33, 0, fur), ball(.07, .08, .1, 0, .31, .17, pale), ball(.07, .07, .085, 0, .43, .3, fur), cone(.036, .12, 0, .405, .4, pale, { sides: 6, rx: Math.PI / 2 }),
      ball(.014, .014, .014, 0, .41, .462, DARK, { around: 5, up: 4 }), cone(.03, .075, .045, .52, .28, fur, { sides: 4 }), cone(.03, .075, -.045, .52, .28, fur, { sides: 4 }),
      ball(.055, .055, .17, 0, .34, -.38, fur, { tilt: .25 }), ball(.045, .045, .075, 0, .3, -.54, pale)]),
    limb: leg(.032, .019, .27, socks), hangs: [[.06, .27, .17], [-.06, .27, .17], [.06, .27, -.17], [-.06, .27, -.17]], axis: 'x', shadow: true,
  }),
  deer: ({ fur = 0x9a744e, pale = 0xdccdae, dark = 0x4a3a2c, bone = 0xd8cdb4 } = {}) => ({
    body: join([ball(.17, .19, .42, 0, .93, 0, fur), ball(.1, .1, .06, 0, .96, -.4, pale), ball(.085, .25, .1, 0, 1.2, .43, fur, { tilt: .5 }), ball(.075, .08, .13, 0, 1.45, .58, fur), ball(.042, .042, .05, 0, 1.42, .7, dark),
      ball(.02, .06, .035, .085, 1.53, .51, fur), ball(.02, .06, .035, -.085, 1.53, .51, fur), ball(.03, .05, .03, 0, .99, -.45, WHITE),
      cone(.013, .28, .07, 1.65, .5, bone, { sides: 5, rz: -.4 }), cone(.013, .28, -.07, 1.65, .5, bone, { sides: 5, rz: .4 }), cone(.009, .13, .13, 1.7, .55, bone, { sides: 4, rx: .7 }), cone(.009, .13, -.13, 1.7, .55, bone, { sides: 4, rx: .7 })]),
    limb: leg(.052, .026, .76, dark), hangs: [[.1, .77, .3], [-.1, .77, .3], [.1, .77, -.3], [-.1, .77, -.3]], axis: 'x', shadow: true,
  }),
  crab: ({ shell = 0xc5512e } = {}) => ({
    body: join([ball(.06, .026, .045, 0, .036, 0, shell), ball(.022, .018, .03, .066, .042, .052, shell), ball(.022, .018, .03, -.066, .042, .052, shell), ball(.007, .012, .007, .02, .068, .036, DARK, { around: 5, up: 4 }), ball(.007, .012, .007, -.02, .068, .036, DARK, { around: 5, up: 4 }),
      ...[-.03, 0, .03].flatMap(z => [cone(.008, .08, .085, .024, z - .012, shell, { sides: 4, rz: -2.07 }), cone(.008, .08, -.085, .024, z - .012, shell, { sides: 4, rz: 2.07 })])]),
    shadow: true,
  }),
};

// How each kind goes about: metres a second, how long it stays where it stops, how far it goes between stops, how its legs
// or wings beat, and the colours it comes in.
const WAYS = {
  rabbit: { speed: 1.7, rest: [2, 6.5], reach: [3, 9], stops: 4, hop: [3.4, .1], size: [.9, 1.15] },
  fox: { speed: 1.5, rest: [1.5, 4.5], reach: [6, 16], stops: 5, stride: [2.6, .55], size: [.92, 1.08] },
  deer: { speed: .85, rest: [4, 10], reach: [5, 14], stops: 4, stride: [1.25, .38], size: [.9, 1.1] },
  crab: { speed: .34, rest: [1, 4.5], reach: [.8, 2.6], stops: 4, sideways: true, size: [.8, 1.3] },
};
const TONES = {
  sea: [0x8fa7b8, 0x6f8fa8, 0xb9c5c9, 0x93a6a0], pond: [0xe8742a, 0xf3f0e4, 0xd9a13a, 0xc9452c, 0xeeb04a],
  butterfly: [0xf28a1e, 0xfbfbf4, 0x6aa6f0, 0xf5d23c, 0xd8603a], plain: [0xffffff, 0xf0f0f0, 0xe2e2e2, 0xfafafa],
};

// ── Moving them ──────────────────────────────────────────────────────────────

const _body = new THREE.Matrix4(), _local = new THREE.Matrix4(), _out = new THREE.Matrix4(), _turn = new THREE.Quaternion(), _at = new THREE.Vector3(), _size = new THREE.Vector3(), _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _about = new THREE.Matrix4().makeRotationY(Math.PI), _tone = new THREE.Color();

// One or two instanced meshes for all the animals of a kind, and the two calls that place one of them.
function herd(group, species, shape, count, { scale, tones = TONES.plain, random }) {
  const fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: shape.glossy ? .38 : .86, metalness: 0, side: shape.thin ? THREE.DoubleSide : THREE.FrontSide });
  fur.name = `wildlife:${species}`;
  const made = (geometry, total, name) => {
    const lot = new THREE.InstancedMesh(geometry, fur, total);
    lot.name = name; lot.frustumCulled = false; lot.castShadow = !!shape.shadow; lot.receiveShadow = false;
    Object.assign(lot.userData, { generatedBy: 'wildlife', species, excludeFromBBox: true, weathering: false, castShadow: !!shape.shadow, receiveShadow: false });
    lot.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(lot);
    return lot;
  };
  const per = shape.hangs?.length ?? 0, bodies = made(shape.body, count, species), limbs = per ? made(shape.limb, count * per, `${species}_${shape.wings ? 'wings' : shape.axis === 'y' ? 'tails' : 'legs'}`) : null;
  for (let i = 0; i < count; i++) {
    _tone.set(tones[Math.floor(random() * tones.length) % tones.length]);
    bodies.setColorAt(i, _tone);
    for (let k = 0; k < per; k++) limbs.setColorAt(i * per + k, _tone);
  }
  bodies.instanceColor.needsUpdate = true; if (limbs) limbs.instanceColor.needsUpdate = true;
  const place = (i, x, y, z, yaw, pitch, roll, size) => {
    _body.compose(_at.set(x, y, z), _turn.setFromEuler(_euler.set(pitch, yaw, roll)), _size.set(size * scale, size * scale, size * scale));
    bodies.setMatrixAt(i, _body);
  };
  // Call after `place` for the same animal: `swing(k)` is the angle of what hangs from the k-th place.
  const hang = (i, k, angle) => {
    const [x, y, z] = shape.hangs[k];
    if (shape.axis === 'x') _local.makeRotationX(angle);
    else if (shape.axis === 'y') _local.makeRotationY(angle);
    // A wing lifts about the line of the body. The left one is the right one turned round, so no instance is mirrored.
    else if (x >= 0) _local.makeRotationZ(angle); else _local.makeRotationZ(-angle).multiply(_about);
    _local.setPosition(x, y, z);
    limbs.setMatrixAt(i * per + k, _out.multiplyMatrices(_body, _local));
  };
  const done = () => { bodies.instanceMatrix.needsUpdate = true; if (limbs) limbs.instanceMatrix.needsUpdate = true; };
  return { place, hang, done, per };
}

const smooth = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const veer = (from, to, t) => { let turn = (to - from) % (Math.PI * 2); if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2; return from + turn * t; };

// Somewhere open on one of `lands`, the wider ones more often. Null where nothing is found.
function somewhere(lands, random, fits = null) {
  const total = lands.reduce((sum, laid) => sum + laid.openArea, 0);
  for (let attempt = 0; attempt < 60; attempt++) {
    let pick = random() * total, laid = lands[0];
    for (const candidate of lands) { pick -= candidate.openArea; if (pick <= 0) { laid = candidate; break; } }
    const x = laid.box.min.x + random() * laid.size.x, z = laid.box.min.z + random() * laid.size.z;
    if (laid.open(x, z) && (!fits || fits(laid, x, z))) return { laid, x, z };
  }
  return null;
}

// Whether the straight way from one place to another is open ground all along, and no steeper than an animal climbs.
function clearWay(laid, ax, az, bx, bz, scale) {
  const far = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(far / (.5 * scale)));
  for (let k = 0; k <= steps; k++) if (!laid.open(ax + (bx - ax) * k / steps, az + (bz - az) * k / steps)) return false;
  return Math.abs(laid.heightAt(bx, bz) - laid.heightAt(ax, az)) <= far * .7;
}

// A round an animal keeps to: out by a few stops and back the same way, so every leg of it is one that was found clear.
function round(lands, random, way, scale, fits) {
  const start = somewhere(lands, random, fits);
  if (!start) return null;
  const { laid } = start, out = [[start.x, start.z]];
  for (let stop = 1; stop < way.stops; stop++) {
    const [fx, fz] = out[out.length - 1];
    for (let attempt = 0; attempt < 14; attempt++) {
      const angle = random() * Math.PI * 2, far = (way.reach[0] + random() * (way.reach[1] - way.reach[0])) * scale, x = fx + Math.cos(angle) * far, z = fz + Math.sin(angle) * far;
      if (clearWay(laid, fx, fz, x, z, scale)) { out.push([x, z]); break; }
    }
  }
  if (out.length < 2) return null;
  const points = [...out, ...out.slice(1, -1).reverse()], count = points.length, legs = new Float32Array(count * 6);
  let whole = 0;
  for (let i = 0; i < count; i++) {
    const [ax, az] = points[i], [bx, bz] = points[(i + 1) % count], far = Math.hypot(bx - ax, bz - az), going = far / (way.speed * scale), rest = way.rest[0] + random() * (way.rest[1] - way.rest[0]);
    legs.set([ax, az, bx, bz, going, rest], i * 6);
    whole += going + rest;
  }
  return { laid, legs, count, whole, offset: random() * whole, size: way.size[0] + random() * (way.size[1] - way.size[0]), beat: random() * Math.PI * 2 };
}

const MAKERS = {
  // Rabbits, foxes, deer and crabs: each keeps a round of its own on the ground it was given.
  land(choice, level, { scale, random, group, tones }) {
    const way = WAYS[choice.species], lands = level.grounds.filter(laid => choice.on.includes(laid.kind) && laid.openArea > 0);
    if (!lands.length) return null;
    // A crab keeps to the water's edge: the bank of a pond, or the sand of a shore.
    const fits = SPECIES[choice.species].beside === 'water' && !level.water.some(water => water.sea) ? (laid, x, z) => laid.bank(x, z, 3 * scale) : null;
    const rounds = [];
    for (let i = 0; i < choice.count; i++) { const made = round(lands, random, way, scale, fits); if (made) rounds.push(made); }
    if (!rounds.length) return null;
    const snowy = lands.reduce((sum, laid) => sum + (laid.kind === 'snow' ? laid.openArea : 0), 0) > lands.reduce((sum, laid) => sum + laid.openArea, 0) / 2;
    const coat = snowy ? { fur: 0xf2f2ee, pale: 0xffffff, socks: 0xd9d9d4 } : {};
    const flock = herd(group, choice.species, BODIES[choice.species](coat), rounds.length, { scale, random, tones });
    const move = time => {
      for (let i = 0; i < rounds.length; i++) {
        const at = rounds[i], legs = at.legs;
        let left = (time + at.offset) % at.whole, stage = 0;
        while (stage < at.count - 1 && left >= legs[stage * 6 + 4] + legs[stage * 6 + 5]) { left -= legs[stage * 6 + 4] + legs[stage * 6 + 5]; stage++; }
        const o = stage * 6, n = ((stage + 1) % at.count) * 6, going = legs[o + 4], moving = left < going, along = moving ? left / Math.max(1e-6, going) : 1;
        const x = legs[o] + (legs[o + 2] - legs[o]) * along, z = legs[o + 1] + (legs[o + 3] - legs[o + 1]) * along;
        let yaw = Math.atan2(legs[o + 2] - legs[o], legs[o + 3] - legs[o + 1]), y = at.laid.heightAt(x, z), pitch = 0;
        // Stopped, it looks about, then turns to where it goes next.
        if (!moving) yaw = veer(yaw, Math.atan2(legs[n + 2] - legs[n], legs[n + 3] - legs[n + 1]), smooth(.6, 1, (left - going) / Math.max(1e-6, legs[o + 5])));
        if (way.hop && moving) { const beat = (left * way.hop[0]) % 1; y += Math.sin(beat * Math.PI) * way.hop[1] * scale * at.size; pitch = -Math.cos(beat * Math.PI) * .28; }
        flock.place(i, x, y, z, way.sideways ? yaw + Math.PI / 2 : yaw, pitch, 0, at.size);
        // Legs go in pairs, corner to corner, and stand still when the animal does.
        for (let k = 0; k < flock.per; k++) flock.hang(i, k, moving ? Math.sin(left * way.stride[0] * Math.PI * 2 + (k === 0 || k === 3 ? 0 : Math.PI)) * way.stride[1] : 0);
      }
      flock.done();
    };
    return { count: rounds.length, move };
  },

  // A shoal goes round and round a stretch of water it fits in, each fish a little behind and beside the next.
  fish(choice, level, { scale, random, group }) {
    const water = level.water[choice.water];
    if (!water) return null;
    // Land that stands in the water is not somewhere to swim; ground that only lies under it is its bed.
    const bed = (x, z) => { let y = -Infinity; for (const laid of level.grounds) if (laid.within(x, z)) y = Math.max(y, laid.heightAt(x, z)); return y; };
    const wet = (x, z) => water.inside(x, z) && (!water.sea || bed(x, z) < water.level - .7 * scale);
    const around = level.footing.isEmpty() ? level.bounds : level.footing, middle = around.isEmpty() ? water.box.getCenter(new THREE.Vector3()) : around.getCenter(new THREE.Vector3());
    const half = around.isEmpty() ? 6 * scale : Math.max(around.max.x - around.min.x, around.max.z - around.min.z) / 2;
    const shoals = [], wanted = Math.max(1, Math.min(4, Math.ceil(choice.count / 9)));
    for (let attempt = 0; attempt < 40 && shoals.length < wanted; attempt++) {
      let x, z, radius;
      if (water.sea) { const angle = random() * Math.PI * 2, far = half * (.75 + random() * .5) + (3 + random() * 11) * scale; x = middle.x + Math.cos(angle) * far; z = middle.z + Math.sin(angle) * far; radius = (2.2 + random() * 3) * scale; }
      else { x = water.box.min.x + (.3 + random() * .4) * water.size.x; z = water.box.min.z + (.3 + random() * .4) * water.size.z; radius = Math.min(water.size.x, water.size.z) * (.16 + random() * .2) * (1 - attempt / 60); }
      const reach = radius + .5 * scale;
      let fits = radius > .25 * scale && wet(x, z);
      for (let k = 0; fits && k < 12; k++) fits = wet(x + Math.cos(k / 12 * Math.PI * 2) * reach, z + Math.sin(k / 12 * Math.PI * 2) * reach);
      if (fits) shoals.push({ x, z, radius, way: random() < .5 ? -1 : 1, pace: (.5 + random() * .5) * scale });
    }
    if (!shoals.length) return null;
    const count = Math.min(choice.count, shoals.length * 12), flock = herd(group, 'fish', BODIES.fish(), count, { scale, random, tones: water.sea ? TONES.sea : TONES.pond }), fish = new Float32Array(count * 7);
    for (let i = 0; i < count; i++) {
      const shoal = shoals[i % shoals.length], size = (water.sea ? .8 : .7) + random() * .6, deep = (water.sea ? .18 + water.swell * .6 : .12) * scale + random() * .4 * scale;
      // As deep as there is water for: where the ground lies just under a pond a fish swims with its back out of it.
      const floor = bed(shoal.x, shoal.z), y = Math.min(water.level - .012 * scale, Math.max(water.level - deep, floor + .03 * scale));
      // It rises and sinks a little as it goes, and never as far as the air.
      fish.set([random() * Math.PI * 2, (random() - .5) * Math.min(1.2 * scale, shoal.radius * .7), y, random() * Math.PI * 2, size, i % shoals.length, Math.min(.025 * scale, Math.max(0, water.level - y - .005 * scale))], i * 7);
    }
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 7, shoal = shoals[fish[o + 5]], beat = fish[o + 3], reach = shoal.radius + fish[o + 1] + Math.sin(time * .5 + beat) * .12 * scale;
        const angle = shoal.way * time * shoal.pace / shoal.radius + fish[o], wag = Math.sin(time * 8 + beat);
        flock.place(i, shoal.x + Math.cos(angle) * reach, fish[o + 2] + Math.sin(time * .8 + beat) * fish[o + 6], shoal.z + Math.sin(angle) * reach,
          Math.atan2(-Math.sin(angle) * shoal.way, Math.cos(angle) * shoal.way) + wag * .1, 0, 0, fish[o + 4]);
        flock.hang(i, 0, -wag * .55);
      }
      flock.done();
    };
    return { count, move };
  },

  // A flight of birds circles over the level, above the highest thing in it; gulls keep lower, over the shore, and glide.
  sky(choice, level, { scale, random, group }) {
    const gull = choice.species === 'gull', around = level.footing.isEmpty() ? level.bounds : level.footing;
    if (around.isEmpty()) return null;
    const middle = around.getCenter(new THREE.Vector3()), half = Math.max(around.max.x - around.min.x, around.max.z - around.min.z) / 2, top = level.bounds.isEmpty() ? around.max.y : level.bounds.max.y;
    const sea = level.water.find(water => water.sea);
    // Near and low enough to be seen for what they are from the ground: a bird a hundred metres off is a speck.
    const radius = gull ? half * (.9 + random() * .35) + 4 * scale : Math.min(42 * scale, Math.max(7 * scale, half * (.35 + random() * .3)));
    const height = gull ? (sea?.level ?? around.max.y) + (5 + random() * 5) * scale : top + (3.5 + random() * 5) * scale;
    const cx = middle.x + (random() - .5) * half * .4, cz = middle.z + (random() - .5) * half * .4, way = random() < .5 ? -1 : 1, pace = (gull ? 5 : 7.5) * scale;
    const count = choice.count, flock = herd(group, choice.species, BODIES[choice.species](), count, { scale, random }), birds = new Float32Array(count * 5);
    for (let i = 0; i < count; i++) birds.set([gull ? random() * Math.PI * 2 : -i * (2.2 + random() * 1.2) * scale / radius, (gull ? (random() - .5) * 8 : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.5) * scale, (random() - .5) * (gull ? 4 : 1.6) * scale, random() * Math.PI * 2, (gull ? 1.5 : 2.1) + random() * .5], i * 5);
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 5, beat = birds[o + 3], reach = radius + birds[o + 1] + Math.sin(time * .3 + beat) * 1.2 * scale, angle = way * time * pace / radius + birds[o];
        flock.place(i, cx + Math.cos(angle) * reach, height + birds[o + 2] + Math.sin(time * .7 + beat) * .6 * scale, cz + Math.sin(angle) * reach,
          Math.atan2(-Math.sin(angle) * way, Math.cos(angle) * way), Math.sin(time * .7 + beat + 1.2) * .08, way * .32, birds[o + 4]);
        // A gull beats a few times and holds its wings out; a small bird never stops.
        const lift = gull ? .14 + Math.sin(time * 5.5 + beat) * .5 * smooth(.2, .8, Math.sin(time * .37 + beat)) : Math.sin(time * 9 + beat) * .75;
        flock.hang(i, 0, lift); flock.hang(i, 1, lift);
      }
      flock.done();
    };
    return { count, move };
  },

  // Butterflies wander round where the flowers are, or over open grass where there are none.
  low(choice, level, { scale, random, group }) {
    const lands = level.grounds.filter(laid => choice.on.includes(laid.kind) && laid.openArea > 0), homes = [];
    for (let i = 0; i < choice.count; i++) {
      const bloom = level.flowers.length ? level.flowers[Math.floor(random() * level.flowers.length)] : null, laid = bloom ? lands.find(land => land.within(bloom.x, bloom.z)) : null;
      if (laid) { homes.push([bloom.x, laid.heightAt(bloom.x, bloom.z), bloom.z, random() * Math.PI * 2, .8 + random() * .5]); continue; }
      const found = lands.length ? somewhere(lands, random) : null;
      if (found) homes.push([found.x, found.laid.heightAt(found.x, found.z), found.z, random() * Math.PI * 2, .8 + random() * .5]);
    }
    if (!homes.length) return null;
    const flock = herd(group, 'butterfly', BODIES.butterfly(), homes.length, { scale, random, tones: TONES.butterfly });
    const move = time => {
      for (let i = 0; i < homes.length; i++) {
        const [hx, hy, hz, beat, size] = homes[i], a = time * .5 + beat, b = time * 1.3 + beat * 2;
        const x = hx + (Math.sin(a) * 1.1 + Math.sin(b) * .35) * scale, z = hz + (Math.cos(a * .8) * 1.1 + Math.cos(b * 1.1) * .35) * scale;
        // Which way it is going is how its place changes: the same sums, taken once more.
        const vx = Math.cos(a) * .55 + Math.cos(b) * .455, vz = -Math.sin(a * .8) * .44 - Math.sin(b * 1.1) * .5;
        flock.place(i, x, hy + (.5 + Math.sin(time * .9 + beat) * .22 + Math.abs(Math.sin(time * 2.3 + beat)) * .1) * scale, z, Math.atan2(vx, vz), 0, 0, size);
        const lift = Math.abs(Math.sin(time * 11 + beat)) * 1.25 - .1;
        flock.hang(i, 0, lift); flock.hang(i, 1, lift);
      }
      flock.done();
    };
    return { count: homes.length, move };
  },
};

/**
 * Brings to life the scene under `root`: the animals chooseWildlife picks for
 * what it holds (surveyLevel), each kept to where it belongs. Fish stay inside
 * their water and under its surface, land animals on open ground of their own
 * kind and off everything that stands or lies there, birds above the highest
 * thing in the level. `scale` is the size of a metre, `seed` the scene's own.
 *
 * Everything made hangs under one group named `wildlife`, marked
 * `userData.generatedBy = 'wildlife'` (as is each mesh in it, with its
 * `species`). Returns { group, counts, update({ time }) } with `counts` by
 * species, or null where nothing lives. Call `update` each frame.
 */
export function bringWildlife(root, { scale = 1, seed = 1, level = null } = {}) {
  const found = level ?? surveyLevel(root, { scale }), chosen = chooseWildlife(found, { seed });
  if (!chosen.length) return null;
  const random = randomSource(seedOf(seed) * 7919 + 13), group = new THREE.Group(), movers = [], counts = {};
  group.name = 'wildlife';
  Object.assign(group.userData, { generatedBy: 'wildlife', cover: true, excludeFromBBox: true });
  for (const choice of chosen) {
    const lives = SPECIES[choice.species].lives, made = MAKERS[lives === 'water' ? 'fish' : lives]?.(choice, found, { scale, random, group });
    if (!made) continue;
    movers.push(made.move);
    counts[choice.species] = (counts[choice.species] ?? 0) + made.count;
  }
  if (!movers.length) return null;
  // Placed in the world, then handed to the scene in its own coordinates, as its cover is.
  root.updateWorldMatrix(true, false);
  group.applyMatrix4(root.matrixWorld.clone().invert());
  root.add(group);
  const update = ({ time = 0 } = {}) => { for (const move of movers) move(Number.isFinite(time) ? time : 0); };
  update({ time: 0 });
  return { group, counts, update };
}
