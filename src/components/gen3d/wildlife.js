// Life in a level. A landscape with nothing moving in it is a model of one:
// what makes a meadow a meadow is the rabbit that stops and looks, and a sea
// is empty until something swims under it and something circles over it.
//
// What lives in a scene is chosen from what the scene holds, never from what
// it is called, and what is chosen belongs together. A meadow has rabbits,
// deer, a fox, butterflies and a flock of small birds; a wood its squirrels
// and a stag; bare upland goats, lizards and an eagle over them; a desert
// camels, fennecs, lizards and vultures; snow the white hare, the white fox
// and reindeer; a beach its crabs, and gulls where there is a sea. Water has
// the fish of its kind: koi or perch in a pond, trout in a river, a shoal of
// mackerel in a sea, a dozen shapes and colours over a reef, and ducks on a
// pond. Nothing is put where it does not belong: a ship's deck is not
// ground, a stone basin is not a pond, an interior has no sky, and a world
// without air has nothing in it at all.
//
// Every animal is real geometry, skin drawn over a spine and painted where it
// is made (gen3d/wildlifeBodies.js), and all of a breed are drawn in one
// instanced mesh for their bodies and one for each thing that moves on them:
// legs, a tail, wings, a head that goes down to graze. No two of a herd or a
// shoal are alike: each has its own size, build and shade. The materials are
// plain standard ones, so both renderers draw them and an export carries them.
// They are moved by one update callback from the time alone: the same scene
// shows the same animals in the same places at the same second, and a frame
// costs a few hundred matrices and no allocation.

import * as THREE from 'three';
import { randomSource, seedOf } from './foliage.js';
import { surveyGround, insideWater } from './groundCover.js';
import { waterUniforms, waterSwell } from './water.js';
import { findAtmosphere, resolveAtmosphere } from './atmosphere.js';
import { BREEDS, shapeOf } from './wildlifeBodies.js';

/**
 * The kinds of animal a level can hold. `lives` is where: in 'water', 'afloat'
 * on it, on 'land', 'low' over it, or in the 'sky'. `each` is the square
 * metres of its ground one animal needs, `least` the area below which there
 * are none, `most` how many a level holds however wide it is. Which breed of
 * a kind a level gets, and on which ground, is HABITATS' to say.
 */
export const SPECIES = Object.freeze({
  fish: { lives: 'water', each: 14, least: 3, most: 30 },
  duck: { lives: 'afloat', each: 40, least: 36, most: 5 },
  rabbit: { lives: 'land', each: 420, least: 80, most: 7 },
  squirrel: { lives: 'land', each: 600, least: 150, most: 5 },
  fox: { lives: 'land', each: 2600, least: 700, most: 2 },
  deer: { lives: 'land', each: 1900, least: 1100, most: 4 },
  goat: { lives: 'land', each: 1500, least: 900, most: 4 },
  camel: { lives: 'land', each: 2400, least: 1500, most: 3 },
  lizard: { lives: 'land', each: 350, least: 60, most: 6 },
  crab: { lives: 'land', beside: 'water', each: 130, least: 40, most: 8 },
  butterfly: { lives: 'low', each: 110, least: 25, most: 14 },
  bird: { lives: 'sky', each: 260, least: 150, most: 11 },
  gull: { lives: 'sky', over: 'sea', most: 6 },
  raptor: { lives: 'sky', least: 1500, most: 3 },
});

/**
 * What lives on each kind of ground, as [species, breed]: a breed given as a
 * list is one of them, chosen by the scene's seed. `flock` is the small bird
 * that flies over a level this ground is the most of, `soars` the large one.
 * Sand is a desert where it is the widest ground and no sea washes it (or the
 * level's mood says so): a pond in it is an oasis. Other sand is a beach, and
 * has crabs at the edge of whatever open water it meets.
 */
export const HABITATS = Object.freeze({
  grass: { name: 'meadow', lives: [['rabbit', 'rabbit'], ['deer', ['doe', 'fallow']], ['fox', 'fox'], ['butterfly', 'butterfly']], flock: ['sparrow', 'swallow'] },
  forest: { name: 'woodland', lives: [['squirrel', 'squirrel'], ['deer', 'stag'], ['fox', 'fox'], ['butterfly', 'butterfly']], flock: 'thrush' },
  earth: { name: 'upland', lives: [['goat', 'goat'], ['lizard', 'greenlizard']], flock: 'crow', soars: 'eagle' },
  sand: { name: 'desert', lives: [['camel', 'camel'], ['fox', 'fennec'], ['lizard', 'lizard']], soars: 'vulture', beach: [['crab', ['crab', 'ghostcrab']]] },
  snow: { name: 'tundra', lives: [['rabbit', 'hare'], ['fox', 'arcticfox'], ['deer', 'reindeer']], flock: 'bunting' },
});

/**
 * The fish of each kind of water, as casts that belong together: one cast is
 * chosen by the scene's seed, and its first breed is the most of the fish. A
 * 'pond' is still water on the land, a 'river' water that runs, a 'tarn'
 * either of them among snow; a 'sea' lies off green land, a 'reef' off sand,
 * an 'icesea' off snow, and the 'deep' has no land in it.
 */
export const WATERS = Object.freeze({
  pond: [['koi', 'goldfish'], ['perch', 'roach'], ['roach', 'carp'], ['minnow', 'perch']],
  river: [['trout', 'minnow'], ['minnow', 'trout']],
  tarn: [['char']],
  sea: [['mackerel', 'bass'], ['herring', 'bass']],
  reef: [['clownfish', 'tang', 'butterflyfish'], ['butterflyfish', 'parrotfish', 'clownfish'], ['tang', 'clownfish', 'parrotfish']],
  icesea: [['herring', 'cod']],
  deep: [['mackerel', 'herring']],
});

// How a water's fish are shared among the breeds of its cast.
const SHARES = [[1], [.6, .4], [.5, .3, .2]];
// A level crowded with kinds of ground keeps the animals it has the most room for.
const LAND_KINDS = 8, FISH_BREEDS = 5;

const waterKind = (water, main, mood) => {
  const frozen = main === 'snow' || mood === 'snow';
  if (water.sea) return frozen ? 'icesea' : main === null ? 'deep' : main === 'sand' || mood === 'coast' || mood === 'desert' ? 'reef' : 'sea';
  return frozen ? 'tarn' : water.river ? 'river' : 'pond';
};

/**
 * The animals of a level, from what it holds: `level` is { land: { grass,
 * forest, earth, sand, snow } in open square metres, water: [{ sea, river,
 * area, held }], interior, air, mood }. Returns [{ species, breed, count,
 * on?, water? }]: `on` the grounds a land animal keeps to, `water` which
 * sheet a shoal swims in. Nothing for an interior or a world without air; no
 * fish without water or in water something built holds (`held`), no land
 * animal without ground of its own kind, and none of a kind of ground the
 * level has too little of. The same level and `seed` always give the same
 * answer, and what lives on the land does not change with the water there is.
 */
export function chooseWildlife(level = {}, { seed = 1 } = {}) {
  if (!level || level.interior || level.air === 0) return [];
  const land = level.land ?? {}, waters = level.water ?? [], salt = seedOf(seed), chosen = [];
  // Each choice is drawn on its own: which deer a meadow has is not changed by a pond being dug in it.
  const chance = name => randomSource(seedOf(`${salt}:${name}`))();
  const one = (options, name) => Array.isArray(options) ? options[Math.floor(chance(name) * options.length) % options.length] : options ?? null;
  const area = kind => land[kind] > 0 ? land[kind] : 0, kinds = Object.keys(HABITATS).filter(kind => area(kind) > 0);
  const open = kinds.reduce((sum, kind) => sum + area(kind), 0), main = kinds.reduce((best, kind) => best === null || area(kind) > area(best) ? kind : best, null);
  const lived = waters.map((water, index) => ({ water, index })).filter(({ water }) => water && !water.held), sea = lived.some(({ water }) => water.sea);
  // Sand is a desert where it is most of the land and no sea washes it: a pond in it is an oasis, not a beach.
  const desert = main === 'sand' && (level.mood === 'desert' || !sea);

  let swimming = 0, breeds = 0;
  for (const { water, index } of lived) {
    const size = Number.isFinite(water.area) ? water.area : 0, room = SPECIES.fish.most * 2 - swimming;
    if (size < SPECIES.fish.least || room <= 0 || breeds >= FISH_BREEDS) continue;
    const kind = waterKind(water, main, level.mood), cast = one(WATERS[kind], `water:${index}`);
    const count = Math.min(room, water.sea ? SPECIES.fish.most : 16, Math.max(2, Math.round(size / SPECIES.fish.each)));
    // A breed is three fish at least: fewer is not a shoal, and a pond with two fish has two of a kind.
    const sorts = Math.max(1, Math.min(cast.length, water.sea ? 3 : 2, FISH_BREEDS - breeds, Math.floor(count / 3)));
    let left = count;
    for (let k = 0; k < sorts; k++) {
      const share = k === sorts - 1 ? left : Math.round(count * SHARES[sorts - 1][k]);
      chosen.push({ species: 'fish', breed: cast[k], count: share, water: index, kind });
      left -= share;
    }
    swimming += count; breeds += sorts;
  }
  // Ducks keep to the widest still water there is, where it does not freeze.
  const pond = desert ? null : lived.filter(({ water }) => !water.sea && water.area >= SPECIES.duck.least && waterKind(water, main, level.mood) !== 'tarn').sort((a, b) => b.water.area - a.water.area || a.index - b.index)[0];
  if (pond) chosen.push({ species: 'duck', breed: 'duck', count: Math.min(SPECIES.duck.most, Math.max(2, Math.round(pond.water.area / SPECIES.duck.each))), water: pond.index });

  const wanted = [];
  const want = (species, breed, kind) => {
    const found = wanted.find(entry => entry.species === species && entry.breed === breed);
    if (found) { found.on.push(kind); found.area += area(kind); } else wanted.push({ species, breed, on: [kind], area: area(kind) });
  };
  for (const kind of kinds) {
    const lives = kind !== 'sand' ? HABITATS[kind].lives : desert ? HABITATS.sand.lives : lived.length ? HABITATS.sand.beach : [];
    for (const [species, breed] of lives) want(species, sea || species !== 'crab' ? one(breed, `${kind}:${species}`) : 'crab', kind);
  }
  const fits = wanted.filter(entry => entry.area >= SPECIES[entry.species].least);
  const kept = new Set([...fits].sort((a, b) => b.area / SPECIES[b.species].least - a.area / SPECIES[a.species].least).slice(0, LAND_KINDS));
  for (const entry of fits) if (kept.has(entry)) chosen.push({ species: entry.species, breed: entry.breed, count: Math.min(SPECIES[entry.species].most, Math.max(1, Math.round(entry.area / SPECIES[entry.species].each))), on: entry.on });

  if (sea) chosen.push({ species: 'gull', breed: 'gull', count: Math.min(SPECIES.gull.most, 3 + Math.floor(chance('gulls') * 4)) });
  const flock = desert ? null : one(HABITATS[main]?.flock, 'flock');
  if (flock && open >= SPECIES.bird.least) chosen.push({ species: 'bird', breed: flock, count: Math.min(SPECIES.bird.most, Math.max(4, Math.round(open / SPECIES.bird.each))) });
  const soars = main === 'sand' ? (desert ? HABITATS.sand.soars : null) : HABITATS[main]?.soars;
  if (soars && area(main) >= SPECIES.raptor.least) chosen.push({ species: 'raptor', breed: soars, count: Math.min(SPECIES.raptor.most, 1 + Math.floor(chance('raptor') * 2) + (desert ? 1 : 0)) });
  return chosen;
}

// Water that something built holds is no place for fish, wherever it stands: a basin, a fountain, a trough, a swimming
// pool. Unless it is also called what open water is called (a rock pool, a tide pool).
const HELD = new Set(['basin', 'fountain', 'bath', 'baths', 'trough', 'well', 'tub', 'bowl', 'tank', 'sink', 'bucket', 'barrel', 'cistern', 'pool', 'jacuzzi', 'spa', 'glass', 'cup', 'jug', 'vase', 'bottle', 'cauldron', 'pot', 'puddle', 'gutter', 'drain']);
const OPEN = new Set(['pond', 'lake', 'lagoon', 'river', 'stream', 'creek', 'sea', 'ocean', 'bay', 'tide', 'tidal', 'rock', 'spring', 'oasis', 'marsh', 'swamp', 'moat']);
const RUNS = new Set(['river', 'stream', 'creek', 'brook', 'canal', 'rapids', 'torrent']);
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
 * and where its flowers are. `interior`, `air` and `mood` (the name of it,
 * where it has one) are from its atmosphere. A sheet of water is a `river`
 * where it runs, is named for one or is several times as long as it is wide.
 * Water is `held` when it is not a sea and either lies on none of the natural
 * ground or is named for what holds it: a basin on a table, a fountain in a
 * paved square and a swimming pool on a lawn are water, and nothing lives in
 * them.
 */
export function surveyLevel(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const asked = findAtmosphere(root), mood = resolveAtmosphere(asked), grounds = surveyGround(root, { scale, trunks: true }), land = {}, footing = new THREE.Box3();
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
    sheet.river = !sheet.sea && (!!sheet.node.userData?.flow || wordsOf(sheet.node.name).some(word => RUNS.has(word)) || Math.max(sheet.size.x, sheet.size.z) > 3.5 * Math.min(sheet.size.x, sheet.size.z));
    sheet.held = !sheet.sea && (heldByName(sheet.node, root) || !grounds.some(laid => laid.waters.some(wet => wet.node === sheet.node)));
  }
  const bloom = root.getObjectByName('flowers');
  if (bloom?.isInstancedMesh) {
    const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
    for (let i = 0; i < bloom.count; i += Math.max(1, Math.floor(bloom.count / 60))) { bloom.getMatrixAt(i, matrix); flowers.push(at.setFromMatrixPosition(matrix).applyMatrix4(bloom.matrixWorld).clone()); }
  }
  return { interior: mood.interior, air: mood.air, mood: typeof asked === 'string' ? asked : asked?.preset ?? null, grounds, land, water, bounds, footing, flowers };
}

// ── Moving them ──────────────────────────────────────────────────────────────

// How each breed goes about. On land: its gait, metres a second, how long it stays where it stops, how far it goes
// between stops, and what its legs do. In water: how close a shoal keeps, and how fast. In the air: whether it soars.
// `size` is how the individuals differ, `tints` the shades they come in: a coat is multiplied by one of them.
const FUR = [0xffffff, 0xf3ece0, 0xe7ddcd, 0xfaf5ec, 0xdccfbc];
const WAYS = {
  rabbit: { gait: 'hop', speed: 1.9, rest: [2.5, 7], reach: [3, 9], stops: 4, hop: [.36, .1], size: [.9, 1.18], tints: FUR },
  hare: { gait: 'hop', speed: 2.6, rest: [2.5, 7], reach: [4, 12], stops: 4, hop: [.55, .14], size: [.92, 1.15], tints: [0xffffff, 0xf4f6f8, 0xfbf7f0] },
  squirrel: { gait: 'hop', speed: 2.3, rest: [1, 4], reach: [2, 7], stops: 5, hop: [.28, .07], size: [.95, 1.2], tints: [0xffffff, 0xf2dcc8, 0xd8c6b8, 0xffeedd] },
  fox: { gait: 'walk', speed: 1.5, rest: [1.5, 4.5], reach: [6, 16], stops: 5, stride: 2.1, swing: .5, size: [.94, 1.1], tints: [0xffffff, 0xf6e6d6, 0xffefdc] },
  arcticfox: { gait: 'walk', speed: 1.5, rest: [1.5, 4.5], reach: [6, 16], stops: 5, stride: 2.1, swing: .5, size: [.9, 1.05], tints: [0xffffff, 0xf2f4f6] },
  fennec: { gait: 'walk', speed: 1.7, rest: [1.5, 5], reach: [4, 12], stops: 5, stride: 3.3, swing: .5, size: [.92, 1.1], tints: [0xffffff, 0xf6ead8] },
  doe: { gait: 'walk', speed: .85, rest: [5, 12], reach: [5, 14], stops: 4, stride: 1.15, swing: .36, size: [.84, 1.08], tints: FUR, long: true },
  fallow: { gait: 'walk', speed: .85, rest: [5, 12], reach: [5, 14], stops: 4, stride: 1.15, swing: .36, size: [.84, 1.06], tints: FUR, long: true },
  stag: { gait: 'walk', speed: .9, rest: [4, 10], reach: [6, 16], stops: 4, stride: .9, swing: .36, size: [.94, 1.06], tints: FUR, long: true },
  reindeer: { gait: 'walk', speed: .9, rest: [4, 10], reach: [6, 16], stops: 4, stride: 1, swing: .36, size: [.9, 1.08], tints: [0xffffff, 0xeeeeee, 0xf6f0e6], long: true },
  goat: { gait: 'walk', speed: .8, rest: [3, 9], reach: [3, 10], stops: 5, stride: 1.4, swing: .38, size: [.85, 1.1], tints: FUR, long: true },
  camel: { gait: 'walk', speed: .95, rest: [3, 8], reach: [8, 20], stops: 4, stride: .62, swing: .3, size: [.9, 1.06], tints: [0xffffff, 0xf2e6d2, 0xe9dcc6], long: true },
  crab: { gait: 'scuttle', speed: .34, rest: [1, 4.5], reach: [.8, 2.6], stops: 4, size: [.8, 1.3], tints: [0xffffff, 0xffe2cc, 0xe6c9b6, 0xf2d0d0] },
  ghostcrab: { gait: 'scuttle', speed: .9, rest: [1.5, 6], reach: [1, 3.5], stops: 5, size: [.8, 1.2], tints: [0xffffff, 0xf6eee0] },
  lizard: { gait: 'dart', speed: 2.2, rest: [3, 9], reach: [1, 3.5], stops: 5, size: [.9, 1.4], tints: [0xffffff, 0xeee2cc, 0xd9d2c0] },
  greenlizard: { gait: 'dart', speed: 2, rest: [3, 9], reach: [1, 3], stops: 5, size: [.9, 1.3], tints: [0xffffff, 0xe6f0d2, 0xd9d9c2] },
};
const SILVER = [0xffffff, 0xf0f4f6, 0xe2e8ec, 0xf6f6ee];
const SWIMS = {
  koi: { school: .15, pace: .32, size: [.8, 1.35], build: .14, tints: [0xffffff, 0xfff1d6, 0xffd9a6, 0xffb070, 0xf7e08a, 0x55524e, 0xffffff] },
  goldfish: { school: .5, pace: .3, size: [.8, 1.4], build: .16, tints: [0xff8a3c, 0xffa64d, 0xff6a2a, 0xffd9b0, 0xf2f2f2, 0xffb84d] },
  perch: { school: .45, pace: .4, size: [.8, 1.3], build: .1, tints: [0xffffff, 0xf2f6e2, 0xe6ecd0] },
  roach: { school: .8, pace: .5, size: [.85, 1.25], build: .1, tints: SILVER },
  carp: { school: .1, pace: .22, size: [.8, 1.25], build: .14, tints: [0xffffff, 0xf2e2c0, 0xd9d2c6, 0xfff0d0] },
  minnow: { school: .95, pace: .6, size: [1, 1.5], build: .08, tints: SILVER },
  trout: { school: .35, pace: .55, size: [.8, 1.3], build: .1, tints: [0xffffff, 0xf2ecd6, 0xe6f0e2] },
  char: { school: .4, pace: .45, size: [.8, 1.25], build: .1, tints: [0xffffff, 0xf0f0e6] },
  pike: { school: 0, pace: .16, size: [.85, 1.25], build: .06, tints: [0xffffff, 0xeef2dc] },
  mackerel: { school: .95, pace: 1.1, size: [.9, 1.2], build: .06, tints: SILVER },
  herring: { school: 1, pace: .9, size: [.9, 1.25], build: .08, tints: SILVER },
  bass: { school: .3, pace: .5, size: [.85, 1.3], build: .1, tints: SILVER },
  cod: { school: .2, pace: .3, size: [.8, 1.3], build: .1, tints: [0xffffff, 0xf0ead6, 0xe6e6d6] },
  clownfish: { school: .55, pace: .3, size: [1.3, 2.1], build: .1, tints: [0xffffff, 0xffe6cc, 0xffd2b0, 0xfff2e0] },
  tang: { school: .5, pace: .5, size: [1.1, 1.7], build: .08, tints: [0xffffff, 0xdfe9ff, 0xcfe0ff] },
  butterflyfish: { school: .4, pace: .35, size: [1.2, 1.8], build: .08, tints: [0xffffff, 0xfff6d6, 0xffeebf] },
  parrotfish: { school: .15, pace: .35, size: [.8, 1.25], build: .1, tints: [0xffffff, 0xd6fff0, 0xffe0f0, 0xe0f0ff] },
};
const FLIGHTS = {
  sparrow: { size: [2, 2.6], pace: 7.5, high: [3.5, 8.5], beat: 15 }, swallow: { size: [2, 2.5], pace: 9.5, high: [3.5, 9], beat: 11, glides: .6 },
  thrush: { size: [1.9, 2.4], pace: 7, high: [3.5, 8], beat: 13 }, bunting: { size: [2, 2.6], pace: 7.5, high: [3.5, 8.5], beat: 15 }, crow: { size: [1.7, 2.1], pace: 6.5, high: [4, 10], beat: 7 },
  gull: { size: [1.5, 2], pace: 5, shore: true, soars: true }, eagle: { size: [1.5, 1.9], pace: 6, high: [14, 26], soars: true, wide: true }, vulture: { size: [1.6, 2], pace: 5, high: [16, 30], soars: true, wide: true },
};
const BUTTERFLY = [0xf28a1e, 0xfbfbf4, 0x6aa6f0, 0xf5d23c, 0xd8603a, 0xb48ae6, 0xffffff];

const _body = new THREE.Matrix4(), _local = new THREE.Matrix4(), _out = new THREE.Matrix4(), _turn = new THREE.Quaternion(), _at = new THREE.Vector3(), _size = new THREE.Vector3(), _euler = new THREE.Euler(0, 0, 0, 'YXZ'), _bend = new THREE.Euler(0, 0, 0, 'YXZ');
const _tone = new THREE.Color();
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// All the animals of a breed: one instanced mesh for their bodies and one for each part that moves on them, and the
// calls that place one of them.
function herd(group, species, breed, count, { scale, tints, random }) {
  const shape = shapeOf(breed), fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: shape.glossy ? .36 : .88, metalness: 0 });
  fur.name = `wildlife:${breed}`;
  const made = (geometry, total, name) => {
    const lot = new THREE.InstancedMesh(geometry, fur, total);
    lot.name = name; lot.frustumCulled = false; lot.castShadow = !!shape.shadow; lot.receiveShadow = false;
    Object.assign(lot.userData, { generatedBy: 'wildlife', species, breed, excludeFromBBox: true, weathering: false, castShadow: !!shape.shadow, receiveShadow: false });
    lot.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(lot);
    return lot;
  };
  // An animal that is all wings (a butterfly) is known by them.
  const bodies = shape.body ? made(shape.body, count, species) : null;
  const parts = shape.parts.map((part, p) => ({ ...part, lot: made(part.geometry, count * part.hangs.length, !bodies && p === 0 ? species : `${species}_${part.name}`),
    still: part.hangs.map(([, , , rest]) => rest ? new THREE.Matrix4().makeRotationY(rest.yaw ?? 0).multiply(new THREE.Matrix4().makeScale(...(rest.scale ?? [1, 1, 1]))) : null) }));
  for (let i = 0; i < count; i++) {
    // Its own shade of what its breed comes in: a little lighter or darker, a little warmer or cooler.
    _tone.set(tints[Math.floor(random() * tints.length) % tints.length]).offsetHSL((random() - .5) * .016, 0, (random() - .5) * .07);
    bodies?.setColorAt(i, _tone);
    for (const part of parts) for (let k = 0; k < part.hangs.length; k++) part.lot.setColorAt(i * part.hangs.length + k, _tone);
  }
  if (bodies) bodies.instanceColor.needsUpdate = true;
  for (const part of parts) part.lot.instanceColor.needsUpdate = true;
  // `wide`, `tall` and `long` are its own build: how it differs from the others of its breed.
  const place = (i, x, y, z, yaw, pitch, roll, size, wide = 1, tall = 1, long = 1) => {
    _body.compose(_at.set(x, y, z), _turn.setFromEuler(_euler.set(pitch, yaw, roll)), _size.set(size * wide * scale, size * tall * scale, size * long * scale));
    bodies?.setMatrixAt(i, _body);
  };
  // Call after `place` for the same animal: `angle` is how far the k-th of a part has swung, `aside` how far a head
  // has turned to look.
  const hang = (p, i, k, angle, aside = 0) => {
    const part = parts[p], spot = part.hangs[k], x = spot[0];
    if (part.axis === 'x') { if (aside) _local.makeRotationFromEuler(_bend.set(angle, aside, 0)); else _local.makeRotationX(angle); }
    else if (part.axis === 'y') _local.makeRotationY(angle);
    // A wing lifts about the line of the body. The left one is the right one turned over, so no instance is mirrored.
    else _local.makeRotationZ(x >= 0 ? angle : Math.PI - angle);
    _local.setPosition(x, spot[1], spot[2]);
    if (part.still[k]) _local.multiply(part.still[k]);
    part.lot.setMatrixAt(i * part.hangs.length + k, _out.multiplyMatrices(_body, _local));
  };
  const done = () => { if (bodies) bodies.instanceMatrix.needsUpdate = true; for (const part of parts) part.lot.instanceMatrix.needsUpdate = true; };
  return { place, hang, done, shape, parts: Object.fromEntries(parts.map((part, p) => [part.name, p])) };
}

const smooth = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const veer = (from, to, t) => { let turn = (to - from) % (Math.PI * 2); if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2; return from + turn * t; };
// Rises and falls once between `from` and `to`, with `edge` to come up and go down in.
const spell = (from, to, edge, t) => smooth(from, from + edge, t) * (1 - smooth(to - edge, to, t));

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
const LEG = 7;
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
  const points = [...out, ...out.slice(1, -1).reverse()], count = points.length, legs = new Float32Array(count * LEG);
  let whole = 0;
  for (let i = 0; i < count; i++) {
    const [ax, az] = points[i], [bx, bz] = points[(i + 1) % count], far = Math.hypot(bx - ax, bz - az), going = far / (way.speed * scale), rest = way.rest[0] + random() * (way.rest[1] - way.rest[0]);
    legs.set([ax, az, bx, bz, going, rest, far], i * LEG);
    whole += going + rest;
  }
  const size = lerp(way.size[0], way.size[1], random());
  return { laid, legs, count, whole, offset: random() * whole, size, wide: .94 + random() * .14, tall: .97 + random() * .07, beat: random() * Math.PI * 2, mood: Math.floor(random() * 6) };
}

// A place in a sheet of water with room to swim round: { x, z, radius }, every point of it water over a bed that is
// not land. Null where the water has none.
function reachOfWater(water, level, random, scale, attempt) {
  const bed = (x, z) => { let y = -Infinity; for (const laid of level.grounds) if (laid.within(x, z)) y = Math.max(y, laid.heightAt(x, z)); return y; };
  // Land that stands in the water is not somewhere to swim; ground that only lies under it is its bed.
  const wet = (x, z) => water.inside(x, z) && (!water.sea || bed(x, z) < water.level - .7 * scale);
  const around = level.footing.isEmpty() ? level.bounds : level.footing, middle = around.isEmpty() ? water.box.getCenter(_at) : around.getCenter(_at);
  const half = around.isEmpty() ? 6 * scale : Math.max(around.max.x - around.min.x, around.max.z - around.min.z) / 2;
  let x, z, radius;
  if (water.sea) { const angle = random() * Math.PI * 2, far = half * (.75 + random() * .5) + (3 + random() * 11) * scale; x = middle.x + Math.cos(angle) * far; z = middle.z + Math.sin(angle) * far; radius = (2.2 + random() * 3) * scale; }
  else { x = water.box.min.x + (.3 + random() * .4) * water.size.x; z = water.box.min.z + (.3 + random() * .4) * water.size.z; radius = Math.min(water.size.x, water.size.z) * (.16 + random() * .2) * (1 - attempt / 60); }
  const reach = radius + .5 * scale;
  let fits = radius > .25 * scale && wet(x, z);
  for (let k = 0; fits && k < 12; k++) fits = wet(x + Math.cos(k / 12 * Math.PI * 2) * reach, z + Math.sin(k / 12 * Math.PI * 2) * reach);
  return fits ? { x, z, radius, floor: bed(x, z) } : null;
}

const MAKERS = {
  // What walks, hops, scuttles and darts: each keeps a round of its own on the ground it was given.
  land(choice, level, { scale, random, group }) {
    const way = WAYS[choice.breed], lands = level.grounds.filter(laid => choice.on.includes(laid.kind) && laid.openArea > 0);
    if (!lands.length) return null;
    // A crab keeps to the water's edge: the bank of a pond, or the sand of a shore.
    const fits = SPECIES[choice.species].beside === 'water' && !level.water.some(water => water.sea) ? (laid, x, z) => laid.bank(x, z, 3 * scale) : null;
    const rounds = [];
    for (let i = 0; i < choice.count; i++) { const made = round(lands, random, way, scale, fits); if (made) rounds.push(made); }
    if (!rounds.length) return null;
    const flock = herd(group, choice.species, choice.breed, rounds.length, { scale, random, tints: way.tints }), legs = flock.parts.legs, heads = flock.parts.heads, reach = flock.shape.reach * .3;
    const move = time => {
      for (let i = 0; i < rounds.length; i++) {
        const at = rounds[i], run = at.legs;
        let left = (time + at.offset) % at.whole, stage = 0;
        while (stage < at.count - 1 && left >= run[stage * LEG + 4] + run[stage * LEG + 5]) { left -= run[stage * LEG + 4] + run[stage * LEG + 5]; stage++; }
        const o = stage * LEG, n = ((stage + 1) % at.count) * LEG, going = run[o + 4], moving = left < going, part = moving ? left / Math.max(1e-6, going) : 1;
        // It starts and stops as a living thing does: gathering speed, and losing it.
        const along = moving ? lerp(part, part * part * (3 - 2 * part), .7) : 1, gone = along * run[o + 6] / (scale * at.size), stir = moving ? spell(0, 1, .12, part) : 0;
        const x = run[o] + (run[o + 2] - run[o]) * along, z = run[o + 1] + (run[o + 3] - run[o + 1]) * along, stay = moving ? 0 : (left - going) / Math.max(1e-6, run[o + 5]);
        let yaw = Math.atan2(run[o + 2] - run[o], run[o + 3] - run[o + 1]), y = at.laid.heightAt(x, z), pitch = 0, fore = 0, hind = 0, nod = 0, aside = 0;
        // Stopped, it looks about, then turns to where it goes next.
        if (!moving) yaw = veer(yaw, Math.atan2(run[n + 2] - run[n], run[n + 3] - run[n + 1]), smooth(.62, 1, stay));
        // A long animal stands along the slope it is on, not level across it.
        if (way.long) { const dx = Math.sin(yaw) * reach * scale * at.size, dz = Math.cos(yaw) * reach * scale * at.size; pitch = Math.atan2(at.laid.heightAt(x - dx, z - dz) - at.laid.heightAt(x + dx, z + dz), 2 * reach * scale * at.size); }
        if (way.gait === 'hop') {
          if (moving) {
            // A bound: it kicks off with its hind legs, flies stretched out, and lands on its forepaws.
            const beat = (gone / way.hop[0]) % 1, air = Math.sin(beat * Math.PI) * stir;
            y += air * way.hop[1] * scale * at.size; pitch = -Math.cos(beat * Math.PI) * .3 * stir;
            hind = (1.25 * Math.sin(Math.min(1, beat / .7) * Math.PI) - .3 * smooth(.7, 1, beat)) * stir; fore = -.75 * air;
          } else {
            // Stopped, it nibbles; and now and then sits up on its haunches to look.
            const alert = (at.mood + stage) % 2 ? spell(.15, .58, .08, stay) : 0;
            pitch = -.6 * alert + Math.sin(time * 9 + at.beat) * .025 * (1 - alert); y += .05 * alert * scale * at.size; fore = -.5 * alert;
          }
        } else if (way.gait === 'walk') {
          const stepping = gone * way.stride * Math.PI * 2;
          fore = Math.sin(stepping) * way.swing * stir; hind = -fore; y += Math.abs(Math.sin(stepping)) * .012 * stir * scale * at.size;
          if (heads !== undefined) {
            // What grazes puts its head down where it stops, and lifts it to look about before it moves on.
            const graze = moving || (at.mood + stage) % 3 === 0 ? 0 : spell(.06, .8, .12, stay);
            nod = moving ? .1 + Math.sin(stepping * 2) * .04 : graze * ((way.nod ?? flock.shape.graze ?? 1.7) + Math.sin(time * 5 + at.beat) * .04); aside = moving ? 0 : (1 - graze) * Math.sin(time * .55 + at.beat) * .5 * spell(0, 1, .1, stay);
          }
        } else if (way.gait === 'dart') {
          // It runs with its whole body, and where it stops it bobs.
          yaw += Math.sin(gone * 46) * .22 * stir; pitch -= moving ? 0 : Math.max(0, Math.sin(time * 3.2 + at.beat)) * .1 * spell(.1, .5, .05, stay);
        } else if (moving) y += Math.abs(Math.sin(time * 15 + at.beat)) * .004 * scale;
        flock.place(i, x, y, z, way.gait === 'scuttle' ? yaw + Math.PI / 2 : yaw, pitch, 0, at.size, at.wide, at.tall);
        // Legs go in pairs, corner to corner, and stand still when the animal does. A hopper's go together.
        if (legs !== undefined) { const even = way.gait === 'hop'; flock.hang(legs, i, 0, even ? hind : fore); flock.hang(legs, i, 1, even ? hind : -fore); flock.hang(legs, i, 2, even ? fore : -fore); flock.hang(legs, i, 3, fore); }
        if (heads !== undefined) flock.hang(heads, i, 0, nod, aside);
      }
      flock.done();
    };
    return { count: rounds.length, move };
  },

  // Fish go round a stretch of water they fit in. A shoal keeps together, each a little behind and beside the next;
  // fish that keep to themselves are spread all the way round, each at its own pace.
  water(choice, level, { scale, random, group }) {
    const water = level.water[choice.water], way = SWIMS[choice.breed];
    if (!water) return null;
    const shoals = [], wanted = way.school > .5 ? Math.max(1, Math.min(3, Math.ceil(choice.count / 10))) : Math.max(1, Math.min(4, Math.ceil(choice.count / 4)));
    for (let attempt = 0; attempt < 40 && shoals.length < wanted; attempt++) {
      const found = reachOfWater(water, level, random, scale, attempt);
      if (found) shoals.push({ ...found, way: random() < .5 ? -1 : 1, pace: way.pace * (.8 + random() * .4) * scale, a: random() * Math.PI * 2, b: random() * Math.PI * 2 });
    }
    if (!shoals.length) return null;
    const count = Math.min(choice.count, shoals.length * 12), flock = herd(group, 'fish', choice.breed, count, { scale, random, tints: way.tints }), fish = new Float32Array(count * 10), tails = flock.parts.tails;
    const high = flock.shape.body.boundingBox.max.y;
    for (let i = 0; i < count; i++) {
      const shoal = shoals[i % shoals.length], size = lerp(way.size[0], way.size[1], random()), deep = (water.sea ? .18 + water.swell * .6 : .12) * scale + random() * .4 * scale;
      // As deep as there is water for, and always under it, fins and all: where the ground lies just under a pond a
      // fish is seen from above as what of it the water covers, never as a back standing out in the air.
      const y = Math.min(water.level - (high * size * 1.08 + .012) * scale, Math.max(water.level - deep, shoal.floor + .03 * scale));
      // Its place in the shoal, how far to one side it keeps, where it is in its own rise and fall and how far that
      // takes it (never as far as the air), its size and build, and how it differs in pace from the rest.
      fish.set([random() * Math.PI * 2 * lerp(1, .12, way.school), (random() - .5) * lerp(.7, .28, way.school), y, random() * Math.PI * 2, size, i % shoals.length, Math.min(.03 * scale, Math.max(0, water.level - y - (high * size * 1.08 + .006) * scale)),
        1 + (random() - .5) * 2 * way.build, 1 + (random() - .5) * way.build, 1 + (random() - .5) * .3 * (1 - way.school)], i * 10);
    }
    // How far from the middle of its water a fish is as it goes round: never a circle, and never beyond the room found.
    const out = (shoal, angle, lane) => shoal.radius * clamp(.56 + .2 * Math.sin(angle * 2 + shoal.a) + .1 * Math.sin(angle * 3 + shoal.b) + lane, .06, .97);
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 10, shoal = shoals[fish[o + 5]], beat = fish[o + 3], size = fish[o + 4];
        const angle = shoal.way * time * shoal.pace * fish[o + 9] / shoal.radius + fish[o], lane = fish[o + 1] + Math.sin(time * .4 + beat) * .05;
        const reach = out(shoal, angle, lane), ahead = angle + shoal.way * .04, next = out(shoal, ahead, lane);
        const x = shoal.x + Math.cos(angle) * reach, z = shoal.z + Math.sin(angle) * reach, wag = Math.sin(time * (5 + shoal.pace / (scale * size) * 9) + beat);
        // It heads where it is going, bends against its own tail, and tips up and down as it rises and sinks.
        flock.place(i, x, fish[o + 2] + Math.sin(time * .8 + beat) * fish[o + 6], z, Math.atan2(shoal.x + Math.cos(ahead) * next - x, shoal.z + Math.sin(ahead) * next - z) + wag * .09, -Math.cos(time * .8 + beat) * .12, wag * .04, size, fish[o + 8], fish[o + 7]);
        flock.hang(tails, i, 0, -wag * .5);
      }
      flock.done();
    };
    return { count, move };
  },

  // Ducks paddle about a pond, and now and then one tips up to feed with its tail in the air.
  afloat(choice, level, { scale, random, group }) {
    const water = level.water[choice.water];
    let home = null;
    for (let attempt = 0; water && attempt < 40 && !home; attempt++) home = reachOfWater(water, level, random, scale, attempt);
    if (!home || home.radius < .9 * scale) return null;
    const count = choice.count, flock = herd(group, choice.species, choice.breed, count, { scale, random, tints: [0xffffff, 0xffffff, 0xd9c6a8, 0xc9b294] }), ducks = new Float32Array(count * 5), turn = random() < .5 ? -1 : 1, a = random() * 6.28, b = random() * 6.28;
    for (let i = 0; i < count; i++) ducks.set([(i + random() * .6) / count * Math.PI * 2, (random() - .5) * .5, random() * Math.PI * 2, .92 + random() * .2, random() * 40], i * 5);
    const out = (angle, lane) => home.radius * clamp(.5 + .2 * Math.sin(angle * 2 + a) + .1 * Math.sin(angle * 3 + b) + lane, .08, .9);
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 5, beat = ducks[o + 2], size = ducks[o + 3], angle = turn * time * .3 * scale / home.radius + ducks[o], reach = out(angle, ducks[o + 1]), ahead = angle + turn * .05, next = out(ahead, ducks[o + 1]);
        const x = home.x + Math.cos(angle) * reach, z = home.z + Math.sin(angle) * reach, dabble = spell(0, .17, .035, ((time + ducks[o + 4]) % 23) / 23);
        flock.place(i, x, water.level + (Math.sin(time * 1.1 + beat) * .006 - dabble * .05 * size) * scale, z, Math.atan2(home.x + Math.cos(ahead) * next - x, home.z + Math.sin(ahead) * next - z) + Math.sin(time * .6 + beat) * .12,
          dabble * 1.2 + Math.sin(time * 1.3 + beat) * .03, Math.sin(time * .9 + beat) * .04, size);
      }
      flock.done();
    };
    return { count, move };
  },

  // A flight of small birds goes round over the level, above the highest thing in it, in bursts of beating and short
  // glides. Gulls keep lower, over the shore; eagles and vultures high and wide. What soars holds its wings out and
  // leans into its turn.
  sky(choice, level, { scale, random, group }) {
    const way = FLIGHTS[choice.breed], around = level.footing.isEmpty() ? level.bounds : level.footing;
    if (around.isEmpty()) return null;
    const middle = around.getCenter(new THREE.Vector3()), half = Math.max(around.max.x - around.min.x, around.max.z - around.min.z) / 2, top = level.bounds.isEmpty() ? around.max.y : level.bounds.max.y;
    const sea = level.water.find(water => water.sea);
    // Near and low enough to be seen for what they are from the ground: a bird a hundred metres off is a speck.
    const radius = way.shore ? half * (.9 + random() * .35) + 4 * scale : way.wide ? Math.min(70 * scale, Math.max(14 * scale, half * (.5 + random() * .3))) : Math.min(42 * scale, Math.max(7 * scale, half * (.35 + random() * .3)));
    const height = way.shore ? (sea?.level ?? around.max.y) + (5 + random() * 5) * scale : top + lerp(way.high[0], way.high[1], random()) * scale;
    const cx = middle.x + (random() - .5) * half * .4, cz = middle.z + (random() - .5) * half * .4, turn = random() < .5 ? -1 : 1, pace = way.pace * scale, a = random() * 6.28, b = random() * 6.28;
    const count = choice.count, flock = herd(group, choice.species, choice.breed, count, { scale, random, tints: [0xffffff, 0xf2f2f2, 0xe6e6e6, 0xfafafa] }), birds = new Float32Array(count * 5), wings = flock.parts.wings, apart = way.soars;
    for (let i = 0; i < count; i++) birds.set([apart ? random() * Math.PI * 2 : -i * (2.2 + random() * 1.2) * scale / radius, (apart ? (random() - .5) * 8 : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.5) * scale, (random() - .5) * (apart ? 4 : 1.6) * scale, random() * Math.PI * 2, lerp(way.size[0], way.size[1], random())], i * 5);
    // The way round is no circle: it swings out and comes in, as a flight does that follows nothing.
    const out = (angle, lane) => radius * (1 + .12 * Math.sin(angle * 2 + a) + .06 * Math.sin(angle * 3 + b)) + lane;
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 5, beat = birds[o + 3], lane = birds[o + 1] + Math.sin(time * .3 + beat) * 1.2 * scale, angle = turn * time * pace / radius + birds[o], reach = out(angle, lane), ahead = angle + turn * .03, next = out(ahead, lane);
        const x = cx + Math.cos(angle) * reach, z = cz + Math.sin(angle) * reach;
        // What soars beats a few times and holds its wings out; a small bird beats in bursts and shuts them between.
        const burst = apart ? smooth(.2, .8, Math.sin(time * .37 + beat)) : smooth(-.35, .25, Math.sin(time * 1.9 + beat)), glide = way.glides ?? 0;
        const lift = apart ? .16 + Math.sin(time * 5.5 + beat) * .5 * burst : lerp(.22, Math.sin(time * way.beat + beat) * .8, Math.max(burst, 0) * (1 - glide * smooth(.3, .9, Math.sin(time * .5 + beat))));
        flock.place(i, x, height + birds[o + 2] + Math.sin(time * .7 + beat) * .6 * scale + (apart ? 0 : (burst - .5) * .3 * scale), z, Math.atan2(cx + Math.cos(ahead) * next - x, cz + Math.sin(ahead) * next - z),
          Math.sin(time * .7 + beat + 1.2) * .08 - (apart ? 0 : (burst - .5) * .12), turn * (.3 + (apart ? .1 * Math.sin(time * .23 + beat) : 0)), birds[o + 4]);
        flock.hang(wings, i, 0, lift); flock.hang(wings, i, 1, lift);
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
      if (laid) { homes.push(bloom.x, laid.heightAt(bloom.x, bloom.z), bloom.z, random() * Math.PI * 2, .8 + random() * .5); continue; }
      const found = lands.length ? somewhere(lands, random) : null;
      if (found) homes.push(found.x, found.laid.heightAt(found.x, found.z), found.z, random() * Math.PI * 2, .8 + random() * .5);
    }
    if (!homes.length) return null;
    const count = homes.length / 5, home = new Float32Array(homes), flock = herd(group, choice.species, choice.breed, count, { scale, random, tints: BUTTERFLY }), wings = flock.parts.wings;
    const move = time => {
      for (let i = 0; i < count; i++) {
        const o = i * 5, beat = home[o + 3], a = time * .5 + beat, b = time * 1.3 + beat * 2;
        const x = home[o] + (Math.sin(a) * 1.1 + Math.sin(b) * .35) * scale, z = home[o + 2] + (Math.cos(a * .8) * 1.1 + Math.cos(b * 1.1) * .35) * scale;
        // Which way it is going is how its place changes: the same sums, taken once more.
        const vx = Math.cos(a) * .55 + Math.cos(b) * .455, vz = -Math.sin(a * .8) * .44 - Math.sin(b * 1.1) * .5;
        flock.place(i, x, home[o + 1] + (.5 + Math.sin(time * .9 + beat) * .22 + Math.abs(Math.sin(time * 2.3 + beat)) * .1) * scale, z, Math.atan2(vx, vz), -.25, 0, home[o + 4]);
        const lift = Math.abs(Math.sin(time * 11 + beat)) * 1.25 - .1;
        flock.hang(wings, i, 0, lift); flock.hang(wings, i, 1, lift);
      }
      flock.done();
    };
    return { count, move };
  },
};

/**
 * Brings to life the scene under `root`: the animals chooseWildlife picks for
 * what it holds (surveyLevel), each kept to where it belongs. Fish stay inside
 * their water and under its surface, ducks on it, land animals on open ground
 * of their own kind and off everything that stands or lies there, birds above
 * the highest thing in the level. `scale` is the size of a metre, `seed` the
 * scene's own.
 *
 * Everything made hangs under one group named `wildlife`, marked
 * `userData.generatedBy = 'wildlife'` (as is each mesh in it, with its
 * `species` and `breed`). Returns { group, counts, breeds, update({ time }) }
 * with `counts` by species and `breeds` by breed, or null where nothing lives.
 * Call `update` each frame.
 */
export function bringWildlife(root, { scale = 1, seed = 1, level = null, plenty = 1 } = {}) {
  // `plenty` is how many of what a level would have it is given, for the performance setting (renderQuality.GEOMETRY):
  // the same animals, fewer or more of each, and never so few that a shoal is two fish.
  const share = Math.min(2, Math.max(.2, Number(plenty) || 1));
  const found = level ?? surveyLevel(root, { scale }), chosen = chooseWildlife(found, { seed }).map(choice => (share === 1 ? choice : { ...choice, count: Math.max(Math.min(choice.count, choice.species === 'fish' ? 3 : 1), Math.round(choice.count * share)) }));
  if (!chosen.length) return null;
  const random = randomSource(seedOf(seed) * 7919 + 13), group = new THREE.Group(), movers = [], counts = {}, breeds = {};
  group.name = 'wildlife';
  // What moves is left out of the picture a level is lit by (`probeHidden`): an animal would stand in every mirror where
  // it was when the picture was taken, and each breed drawn by a second camera is a shader built for nothing.
  Object.assign(group.userData, { generatedBy: 'wildlife', cover: true, excludeFromBBox: true, probeHidden: true });
  for (const choice of chosen) {
    if (!BREEDS[choice.breed]) continue;
    const made = MAKERS[SPECIES[choice.species].lives]?.(choice, found, { scale, random, group });
    if (!made) continue;
    movers.push(made.move);
    counts[choice.species] = (counts[choice.species] ?? 0) + made.count;
    breeds[choice.breed] = (breeds[choice.breed] ?? 0) + made.count;
  }
  if (!movers.length) return null;
  // Placed in the world, then handed to the scene in its own coordinates, as its cover is.
  root.updateWorldMatrix(true, false);
  group.applyMatrix4(root.matrixWorld.clone().invert());
  root.add(group);
  const update = ({ time = 0 } = {}) => { for (const move of movers) move(Number.isFinite(time) ? time : 0); };
  update({ time: 0 });
  return { group, counts, breeds, update };
}
