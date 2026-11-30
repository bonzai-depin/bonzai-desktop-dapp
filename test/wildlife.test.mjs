import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HABITATS, SPECIES, WATERS, bringWildlife, chooseWildlife, surveyLevel } from '../src/components/gen3d/wildlife.js';
import { BREEDS, shapeOf } from '../src/components/gen3d/wildlifeBodies.js';
import { waterSurface, carryToHorizon } from '../src/components/gen3d/water.js';

// What lives in a level is chosen from what the level holds, and kept to where it belongs. These are the rules a
// player would notice broken: a rabbit on a beach, a deer in a desert, a fish in a field, a bird inside a cave, a
// shoal of one fish copied thirty times, a rabbit that is a box with two sticks on it.

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const ground = (kind, color, size, at, name = kind) => { const made = mesh(new THREE.BoxGeometry(size[0], 2, size[1]), matte(color), name, [at[0], -1, at[1]]); made.userData.groundFrom = kind; return made; };
const kinds = chosen => [...new Set(chosen.map(choice => choice.species))].sort();
const breeds = chosen => [...new Set(chosen.map(choice => choice.breed))].sort();
const walking = chosen => chosen.filter(choice => choice.on).map(({ species, breed, count, on }) => ({ species, breed, count, on }));
const placesOf = lot => { const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), all = []; for (let i = 0; i < lot.count; i++) { lot.getMatrixAt(i, matrix); all.push(at.setFromMatrixPosition(matrix).clone()); } return all; };
const SEEDS = Array.from({ length: 24 }, (_, i) => `source:${i}`);

// What a player expects to meet in each kind of place, and nowhere else.
const BELONGS = {
  grass: ['rabbit', 'doe', 'fallow', 'fox', 'butterfly', 'sparrow', 'swallow'],
  forest: ['squirrel', 'stag', 'fox', 'butterfly', 'thrush'],
  earth: ['goat', 'greenlizard', 'crow', 'eagle'],
  sand: ['camel', 'fennec', 'lizard', 'vulture'],
  snow: ['hare', 'arcticfox', 'reindeer', 'bunting'],
};
const SWIMS = {
  pond: ['koi', 'goldfish', 'perch', 'roach', 'carp', 'minnow'], river: ['trout', 'minnow'], tarn: ['char'], sea: ['mackerel', 'herring', 'bass'],
  reef: ['clownfish', 'tang', 'butterflyfish', 'parrotfish'], icesea: ['herring', 'cod'], deep: ['mackerel', 'herring'],
};

test('each kind of place has the animals that belong together in it, and none from another', () => {
  for (const [kind, cast] of Object.entries(BELONGS)) for (const seed of SEEDS) {
    const chosen = chooseWildlife({ land: { [kind]: 9000 }, water: [] }, { seed });
    for (const breed of breeds(chosen)) assert.ok(cast.includes(breed), `a ${breed} on ${kind}`);
    assert.ok(chosen.length >= 4, `${kind} is lived in: ${breeds(chosen)}`);
  }
  // The cases that were wrong: a rabbit on sand, a deer in a desert, and one brown rabbit for every climate.
  const desert = chooseWildlife({ land: { sand: 9000 }, water: [] });
  assert.deepEqual(breeds(desert), ['camel', 'fennec', 'lizard', 'vulture']);
  for (const species of ['rabbit', 'deer', 'butterfly', 'crab', 'duck', 'bird', 'gull']) assert.ok(!kinds(desert).includes(species), `a ${species} in a desert`);
  assert.deepEqual(breeds(chooseWildlife({ land: { snow: 5000 }, water: [] })), ['arcticfox', 'bunting', 'hare', 'reindeer'], 'snow has its own hare, fox and deer');
  assert.deepEqual(breeds(chooseWildlife({ land: { forest: 9000 }, water: [] })), ['butterfly', 'fox', 'squirrel', 'stag', 'thrush']);
  assert.deepEqual(breeds(chooseWildlife({ land: { earth: 9000 }, water: [] })), ['crow', 'eagle', 'goat', 'greenlizard']);
  const meadow = chooseWildlife({ land: { grass: 9000 }, water: [] });
  assert.deepEqual(kinds(meadow), ['bird', 'butterfly', 'deer', 'fox', 'rabbit']);

  // Sand a sea washes is a beach: crabs and gulls, and nothing of the desert. Sand round a pond is an oasis.
  const shore = chooseWildlife({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] });
  assert.deepEqual(kinds(shore), ['crab', 'fish', 'gull']);
  const oasis = chooseWildlife({ land: { sand: 9000 }, water: [{ sea: false, area: 110 }] });
  assert.deepEqual(kinds(oasis), ['camel', 'fish', 'fox', 'lizard', 'raptor'], 'an oasis keeps the desert round it, and has no crabs or ducks');
  assert.deepEqual(kinds(chooseWildlife({ mood: 'desert', land: { sand: 9000 }, water: [{ sea: true, area: 900 }] })).filter(species => species !== 'fish' && species !== 'gull'), ['camel', 'fox', 'lizard', 'raptor'], 'a level that says it is a desert is one, sea or no sea');
  // A meadow that runs down to a beach keeps both: what is on the sand is of the shore, what is on the grass of the meadow.
  const coast = chooseWildlife({ land: { grass: 9000, sand: 2000 }, water: [{ sea: true, area: 900 }] });
  assert.deepEqual(coast.find(choice => choice.species === 'crab').on, ['sand']);
  for (const choice of walking(coast)) if (choice.species !== 'crab') assert.deepEqual(choice.on, ['grass'], `${choice.breed} keeps off the beach`);
  assert.ok(!breeds(coast).some(breed => BELONGS.sand.includes(breed)), 'no camel on a beach');
  // Two kinds of ground bring both casts, and what both have is one herd that has the run of both.
  const mixed = chooseWildlife({ land: { grass: 9000, forest: 6000 }, water: [] });
  for (const breed of ['rabbit', 'squirrel', 'stag', 'fox', 'butterfly']) assert.ok(breeds(mixed).includes(breed), `${breed} in a meadow by a wood`);
  assert.deepEqual(mixed.filter(choice => choice.species === 'fox').map(choice => choice.on), [['grass', 'forest']]);
  assert.ok(breeds(mixed).some(breed => ['sparrow', 'swallow'].includes(breed)) && !breeds(mixed).includes('thrush'), 'the flock is that of the widest ground');

  // A ship at sea, a paved square, a rock: nothing walks there. Indoors and where there is no air, nothing lives.
  assert.deepEqual(kinds(chooseWildlife({ land: {}, water: [{ sea: true, area: 400 }] })), ['fish', 'gull']);
  assert.deepEqual(chooseWildlife({ land: {}, water: [] }), []);
  assert.deepEqual(chooseWildlife({ interior: true, land: { grass: 9000 }, water: [{ sea: false, area: 110 }] }), []);
  assert.deepEqual(chooseWildlife({ air: 0, land: { earth: 9000 }, water: [] }), []);
  // A garden a few metres across has a butterfly or two and no deer.
  assert.deepEqual(kinds(chooseWildlife({ land: { grass: 60 }, water: [] })), ['butterfly']);
  // Every animal a place can name is one that can be made.
  for (const habitat of Object.values(HABITATS)) for (const breed of [...habitat.lives, ...(habitat.beach ?? [])].flatMap(([, named]) => named).concat(habitat.flock ?? [], habitat.soars ?? [])) assert.ok(BREEDS[breed], `${habitat.name}: ${breed}`);
  for (const casts of Object.values(WATERS)) for (const breed of casts.flat()) assert.ok(BREEDS[breed], breed);
});

test('water has the fish of its kind, and what is on the land does not change when water is added', () => {
  const levels = {
    pond: { land: { grass: 9000 }, water: [{ sea: false, area: 150 }] }, river: { land: { grass: 9000 }, water: [{ sea: false, area: 150, river: true }] },
    tarn: { land: { snow: 9000 }, water: [{ sea: false, area: 150 }] }, sea: { land: { grass: 9000 }, water: [{ sea: true, area: 900 }] },
    reef: { land: { sand: 3000 }, water: [{ sea: true, area: 900 }] }, icesea: { land: { snow: 9000 }, water: [{ sea: true, area: 900 }] }, deep: { land: {}, water: [{ sea: true, area: 400 }] },
  };
  for (const [kind, level] of Object.entries(levels)) for (const seed of SEEDS) {
    const fish = chooseWildlife(level, { seed }).filter(choice => choice.species === 'fish');
    assert.ok(fish.length >= 1, `${kind} has fish`);
    for (const shoal of fish) {
      assert.equal(shoal.kind, kind); assert.ok(SWIMS[kind].includes(shoal.breed), `a ${shoal.breed} in a ${kind}`);
      assert.ok(shoal.count >= 3, `${shoal.count} ${shoal.breed}: fewer than three is not a shoal`);
    }
    // More than one fish to a water, wherever more than one lives in water of that kind.
    if (WATERS[kind].every(cast => cast.length > 1)) assert.ok(fish.length >= 2, `${kind}: ${fish.map(shoal => shoal.breed)}`);
  }
  // Ducks keep to still water wide enough for them: not a puddle, not a frozen tarn, not an oasis, not the sea.
  const ducks = level => kinds(chooseWildlife(level)).includes('duck');
  assert.equal(ducks(levels.pond), true); assert.equal(ducks({ land: { grass: 9000 }, water: [{ sea: false, area: 12 }] }), false);
  assert.equal(ducks(levels.tarn), false); assert.equal(ducks(levels.sea), false); assert.equal(ducks({ land: { sand: 9000 }, water: [{ sea: false, area: 150 }] }), false);
  // Water that something built holds has no fish in it, and no ducks on it.
  assert.deepEqual(kinds(chooseWildlife({ land: { grass: 9000 }, water: [{ sea: false, area: 110, held: true }] })), ['bird', 'butterfly', 'deer', 'fox', 'rabbit']);

  // Digging a pond in a meadow, or putting a sea round it, leaves its deer the deer they were.
  for (const seed of SEEDS) {
    const dry = walking(chooseWildlife({ land: { grass: 9000, forest: 5000 }, water: [] }, { seed }));
    assert.deepEqual(walking(chooseWildlife({ land: { grass: 9000, forest: 5000 }, water: [{ sea: false, area: 150 }] }, { seed })), dry);
    assert.deepEqual(walking(chooseWildlife({ land: { grass: 9000, forest: 5000 }, water: [{ sea: true, area: 900 }, { sea: false, area: 150 }] }, { seed })), dry);
  }
});

test('a kind of animal comes in several breeds, and the seed says which a level has', () => {
  const met = level => { const seen = {}; for (const seed of SEEDS) for (const choice of chooseWildlife(level, { seed })) (seen[choice.species] ??= new Set()).add(choice.breed); return seen; };
  const meadow = met({ land: { grass: 9000 }, water: [{ sea: false, area: 150 }] });
  assert.ok(meadow.fish.size >= 5, `pond fish over two dozen levels: ${[...meadow.fish]}`);
  assert.deepEqual([...meadow.deer].sort(), ['doe', 'fallow']); assert.deepEqual([...meadow.bird].sort(), ['sparrow', 'swallow']);
  assert.ok(met({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] }).fish.size >= 4, 'reef fish');
  assert.deepEqual([...met({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] }).crab].sort(), ['crab', 'ghostcrab']);
  // The same level and seed give the same animals.
  const level = { land: { grass: 9000, sand: 3000 }, water: [{ sea: true, area: 900 }, { sea: false, area: 150 }] };
  assert.deepEqual(chooseWildlife(level, { seed: 'source:7' }), chooseWildlife(level, { seed: 'source:7' }));
});

test('counts follow the room there is and stop at what a level can carry', () => {
  const vast = chooseWildlife({ land: { grass: 4e6, forest: 4e6, earth: 3e6, sand: 1e6, snow: 2e6 }, water: [{ sea: true, area: 1e6 }, { sea: false, area: 1e5 }, { sea: false, area: 1e5 }, { sea: false, area: 1e5 }, { sea: false, area: 1e5 }] });
  for (const choice of vast) if (choice.species !== 'fish') assert.ok(choice.count <= SPECIES[choice.species].most, `${choice.count} ${choice.species}`);
  const fish = vast.filter(choice => choice.species === 'fish');
  assert.ok(fish.reduce((sum, choice) => sum + choice.count, 0) <= SPECIES.fish.most * 2, 'fish in all waters together');
  assert.ok(fish.length <= 5, `${fish.length} breeds of fish`); assert.ok(walking(vast).length <= 8, `${walking(vast).length} kinds on the land`);
  assert.equal(chooseWildlife({ land: { grass: 900 }, water: [] }).find(choice => choice.species === 'rabbit').count, 2, 'two rabbits to nine hundred square metres');
  assert.ok(!kinds(chooseWildlife({ land: { grass: 900 }, water: [] })).includes('deer'), 'a deer wants more room than that');

  // A breed is its body and what moves on it: three draws at most, and few enough points to draw a herd of.
  for (const breed of Object.keys(BREEDS)) {
    const shape = shapeOf(breed);
    let points = shape.body?.attributes.position.count ?? 0;
    for (const part of shape.parts) points += part.geometry.attributes.position.count * part.hangs.length;
    assert.ok((shape.body ? 1 : 0) + shape.parts.length <= 3, `${breed}: ${shape.parts.length} parts`); assert.ok(points <= 2200, `${breed}: ${points} points`);
  }
});

// How round a skin is: the share of its points whose normal lies along an axis. A box has all of them there.
const squareness = geometry => { const n = geometry.attributes.normal; let flat = 0; for (let i = 0; i < n.count; i++) if (Math.max(Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))) > .995) flat++; return flat / n.count; };
const sizeOf = geometry => { geometry.computeBoundingBox(); return geometry.boundingBox.getSize(new THREE.Vector3()); };

test('an animal is a skin over its anatomy with its coat painted on, not boxes stacked into its outline', () => {
  for (const breed of Object.keys(BREEDS)) {
    const shape = shapeOf(breed);
    for (const skin of [shape.body, ...shape.parts.map(part => part.geometry)].filter(Boolean)) {
      for (const name of ['position', 'normal', 'uv', 'color']) assert.ok(skin.attributes[name], `${breed} has ${name}`);
      assert.ok(skin.index, `${breed}: one skin, its points shared`);
      for (const value of skin.attributes.position.array) assert.ok(Number.isFinite(value), `${breed} has a point nowhere`);
      for (const value of skin.attributes.normal.array) assert.ok(Number.isFinite(value), `${breed} has a normal nowhere`);
    }
    if (!shape.body) continue;
    assert.ok(shape.body.attributes.position.count >= 200, `${breed}: ${shape.body.attributes.position.count} points`);
    assert.ok(squareness(shape.body) < .2, `${breed} is rounded: ${squareness(shape.body).toFixed(2)} of it lies square`);
    // A coat, not one colour: a back, a belly and what marks the breed. (A crow is black all over, as crows are.)
    const coat = new Set(), c = shape.body.attributes.color;
    for (let i = 0; i < c.count; i++) coat.add(`${Math.round(c.getX(i) * 12)},${Math.round(c.getY(i) * 12)},${Math.round(c.getZ(i) * 12)}`);
    assert.ok(coat.size >= 3 || breed === 'crow', `${breed} is painted in ${coat.size} tones`);
  }
  assert.equal(shapeOf('rabbit'), shapeOf('rabbit'), 'a breed is made once, for every level that has it');
});

test('a rabbit has the proportions of a rabbit: long ears, a round body, a white tail and long hind feet', () => {
  // The business reason: the rabbit was the animal a player called awful. A hare is the same animal, taller in the ear.
  const measure = breed => {
    const shape = shapeOf(breed), body = shape.body, p = body.attributes.position, c = body.attributes.color, size = sizeOf(body), legs = shape.parts.find(part => part.name === 'legs');
    let back = -Infinity, rear = 0, top = 0;
    for (let i = 0; i < p.count; i++) { if (p.getZ(i) < 0 && Math.abs(p.getX(i)) < .02 && p.getY(i) > back) back = p.getY(i); if (p.getZ(i) < p.getZ(rear)) rear = i; if (p.getY(i) > p.getY(top)) top = i; }
    return { size, back, legs, foot: sizeOf(legs.geometry), ears: size.y - back, earsAt: p.getZ(top), tail: [c.getX(rear), c.getY(rear), c.getZ(rear)], low: body.boundingBox.min.y };
  };
  const rabbit = measure('rabbit'), hare = measure('hare');
  assert.ok(rabbit.size.z > .3 && rabbit.size.z < .5, `a rabbit ${rabbit.size.z.toFixed(2)} m long`);
  assert.ok(rabbit.size.x / rabbit.size.z > .35 && rabbit.size.x / rabbit.size.z < .6, 'plump, not a plank and not a ball');
  assert.ok(rabbit.back / rabbit.size.z > .35 && rabbit.back / rabbit.size.z < .55, `its back ${rabbit.back.toFixed(2)} m up: it sits, it does not stand on stilts`);
  assert.ok(rabbit.ears / rabbit.back > .45 && rabbit.ears / rabbit.back < 1, `ears ${(rabbit.ears / rabbit.back).toFixed(2)} of its height above its back`);
  assert.ok(rabbit.earsAt > rabbit.size.z * .2, 'and they are on its head, at the front');
  assert.ok(Math.min(...rabbit.tail) > .85, 'the last of it is a white tail');
  assert.ok(Math.abs(rabbit.low) < .005, 'it sits on the ground');
  // Two long hind feet under its haunches and two forepaws under its chest, each hung where it swings.
  assert.equal(rabbit.legs.hangs.length, 4);
  const [hind, , fore] = rabbit.legs.hangs;
  assert.ok(hind[2] < 0 && fore[2] > 0 && hind[0] === -rabbit.legs.hangs[1][0]);
  assert.ok(rabbit.foot.z / rabbit.size.z > .2 && rabbit.foot.z / rabbit.size.z < .35, `a hind foot ${(rabbit.foot.z / rabbit.size.z).toFixed(2)} of its length`);
  assert.ok(fore[3].scale[2] < .6, 'forepaws are small');
  assert.ok(hare.size.z > rabbit.size.z && hare.ears / hare.back > rabbit.ears / rabbit.back, 'a hare is longer in the body and in the ear');
  assert.ok(Math.min(...hare.tail) > .9 && squareness(shapeOf('hare').body) < .2);
});

test('fish differ in build as well as in colour, within the water they share', () => {
  // The business reason: every fish was one spindle with one tail, so a pond looked stocked with copies.
  const build = breed => { const shape = shapeOf(breed), size = sizeOf(shape.body), tail = shape.parts.find(part => part.name === 'tails'); return { long: size.z, deep: size.y / size.z, wide: size.x / size.y, tail }; };
  const all = [...new Set(Object.values(WATERS).flat(2))], builds = Object.fromEntries(all.map(breed => [breed, build(breed)]));
  assert.ok(all.length >= 14, `${all.length} fish`);
  const deep = all.map(breed => builds[breed].deep), long = all.map(breed => builds[breed].long);
  assert.ok(Math.min(...deep) < .35 && Math.max(...deep) > .8, 'from a slim mackerel to a fish as deep as it is long');
  assert.ok(Math.min(...long) < .1 && Math.max(...long) > .45, 'from a minnow to a fish the length of a forearm');
  for (const breed of all) {
    const { tail } = builds[breed], body = shapeOf(breed).body;
    assert.ok(tail && tail.axis === 'y' && tail.hangs.length === 1, `${breed} has a tail that sweeps`);
    assert.ok(tail.hangs[0][2] < 0 && tail.hangs[0][2] > body.boundingBox.min.z - .02, 'hung at the root of the body');
    assert.ok(sizeOf(body).y > sizeOf(sweptOnly(body)).y * 1.02, `${breed} has fins above or below its flanks`);
  }
  // Those that swim together are told apart at a glance: by size, or by how deep they are.
  for (const [kind, casts] of Object.entries(WATERS)) for (const cast of casts) for (let a = 0; a < cast.length; a++) for (let b = a + 1; b < cast.length; b++) {
    const one = builds[cast[a]], other = builds[cast[b]];
    assert.ok(Math.max(one.long, other.long) / Math.min(one.long, other.long) > 1.2 || Math.abs(one.deep - other.deep) > .1, `${kind}: ${cast[a]} and ${cast[b]} are one silhouette`);
  }
});
// The body of a fish without what stands off its midline: the points on its flanks only.
function sweptOnly(geometry) { const p = geometry.attributes.position, kept = []; for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) > .004) kept.push(p.getX(i), p.getY(i), p.getZ(i)); const made = new THREE.BufferGeometry(); made.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3)); return made; }

function valley() {
  const root = new THREE.Group();
  const grass = ground('grass', 0x5fa043, [120, 110], [0, 0], 'meadow'), sand = ground('sand', 0xd9c58a, [40, 110], [80, 0], 'beach');
  const pond = waterSurface(new THREE.RingGeometry(0, 7, 48, 6).rotateX(-Math.PI / 2)); pond.name = 'pond'; pond.position.set(20, .03, -10);
  const hut = mesh(new THREE.BoxGeometry(8, 4, 8), matte(0xb0a090), 'hut', [-20, 2, 15]);
  const deck = mesh(new THREE.BoxGeometry(30, .4, 12), matte(0x8a6a4a), 'ship_deck', [0, 6, -80]);
  root.add(grass, sand, pond, hut, deck);
  root.userData.entry = { x: 0, y: 1.7, z: 30 };
  return { root, grass, sand, pond, hut, deck };
}

test('a level is surveyed for what can live in it: its open ground by kind, its water, and what it is', () => {
  const { root } = valley(), level = surveyLevel(root);
  assert.ok(level.land.grass > 11000 && level.land.grass < 13200, `open grass: ${level.land.grass}`);
  assert.ok(level.land.sand > 4000 && level.land.sand <= 4400);
  assert.equal(level.water.length, 1); assert.equal(level.water[0].sea, false); assert.equal(level.water[0].river, false, 'a round pond does not run');
  assert.ok(Math.abs(level.water[0].area - Math.PI * 49) < 2, 'a pond is as wide as its disc, not as the box round it');
  assert.equal(level.water[0].inside(20, -10), true); assert.equal(level.water[0].inside(26.5, -3.5), false, 'the corner of its box is dry land');
  assert.equal(level.interior, false); assert.equal(level.mood, null);
  // Water much longer than it is wide runs, whatever it is called; so does water called a stream.
  const stream = waterSurface(new THREE.PlaneGeometry(4, 60).rotateX(-Math.PI / 2)); stream.name = 'water'; stream.position.set(-40, .03, 0); root.add(stream);
  const brook = waterSurface(new THREE.CircleGeometry(5, 24).rotateX(-Math.PI / 2)); brook.name = 'brook'; brook.position.set(40, .03, 30); root.add(brook);
  assert.deepEqual(Object.fromEntries(surveyLevel(root).water.map(sheet => [sheet.node.name, sheet.river])), { pond: false, water: true, brook: true });
  // What a level says it is goes with it: a desert is one by its name as well as by its sand.
  root.userData.atmosphere = 'desert';
  assert.equal(surveyLevel(root).mood, 'desert');
  root.userData.atmosphere = 'dungeon';
  assert.equal(surveyLevel(root).interior, true);
  assert.equal(bringWildlife(root), null, 'and nothing is brought into it');
});

test('each animal keeps to where it lives, for as long as the level runs', () => {
  const { root, hut } = valley(), life = bringWildlife(root, { seed: 'source:42' });
  assert.ok(life, 'a meadow with a pond has life');
  assert.ok(life.counts.fish >= 6 && life.counts.duck >= 2 && life.counts.rabbit >= 2 && life.counts.bird >= 4 && life.counts.butterfly >= 4 && life.counts.fox >= 1 && life.counts.deer >= 2, JSON.stringify(life.counts));
  assert.ok(!life.counts.crab, 'its sand is nowhere near its pond: no crabs on dry sand');
  const group = root.getObjectByName('wildlife'), lots = name => group.children.filter(child => child.name === name), lot = name => lots(name)[0];
  assert.equal(group, life.group); assert.equal(group.userData.generatedBy, 'wildlife'); assert.equal(group.userData.cover, true, 'nothing walks on it or builds on it');
  assert.equal(group.userData.probeHidden, true, 'what moves is not in the picture a level is lit by: it would stand in every mirror where it was');
  const draws = {};
  for (const child of group.children) {
    // Drawn by both renderers as they are: an instanced mesh, a standard material, its coat in its points.
    assert.ok(child.isInstancedMesh && child.material.type === 'MeshStandardMaterial' && child.material.vertexColors, `${child.name}: an instanced mesh with a standard material`);
    assert.equal(child.userData.generatedBy, 'wildlife'); assert.ok(SPECIES[child.userData.species]); assert.ok(BREEDS[child.userData.breed]); assert.equal(child.userData.excludeFromBBox, true, 'a bird does not make the level taller');
    draws[child.userData.breed] = (draws[child.userData.breed] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(draws).sort(), Object.keys(life.breeds).sort());
  for (const [breed, count] of Object.entries(draws)) assert.ok(count <= 3, `${breed} is ${count} draws, however many there are`);
  assert.ok(lots('fish').length >= 2, 'two breeds of fish share the pond');

  const pondAt = new THREE.Vector2(20, -10), before = {}, travelled = {}, matrix = new THREE.Matrix4();
  let hop = 0, sat = Infinity, down = 0, up = -1;
  for (let frame = 0; frame <= 3600; frame += 7) {
    life.update({ time: frame / 30 });
    for (const child of group.children) {
      const places = placesOf(child);
      for (const at of places) assert.ok(Number.isFinite(at.x + at.y + at.z), `${child.name} is somewhere`);
      if (before[child.uuid]) travelled[child.name] = (travelled[child.name] ?? 0) + places[0].distanceTo(before[child.uuid]);
      before[child.uuid] = places[0];
    }
    // Fish stay in the pond and under its surface, and ducks on it.
    for (const shoal of lots('fish')) for (const at of placesOf(shoal)) { assert.ok(Math.hypot(at.x - pondAt.x, at.z - pondAt.y) < 7, `a fish ${Math.hypot(at.x - 20, at.z + 10).toFixed(2)} m from the middle of a pond 7 m in radius`); assert.ok(at.y < .03 && at.y > -.6, `a fish at ${at.y.toFixed(3)} under a surface at 0.03`); }
    for (const at of placesOf(lot('duck'))) { assert.ok(Math.hypot(at.x - pondAt.x, at.z - pondAt.y) < 7, 'a duck on the pond'); assert.ok(Math.abs(at.y - .03) < .08, `a duck afloat at ${at.y.toFixed(3)}`); }
    // What walks stays on its own ground, on its top, out of the pond, out of the hut and off the beach.
    for (const name of ['rabbit', 'fox', 'deer']) for (const at of placesOf(lot(name))) {
      assert.ok(Math.abs(at.x) <= 60 && Math.abs(at.z) <= 55, `${name} on the meadow at ${at.x.toFixed(1)}, ${at.z.toFixed(1)}`);
      assert.ok(at.y >= -.01 && at.y < .35, `${name} on the ground, not in the air at ${at.y.toFixed(2)}`);
      assert.ok(Math.hypot(at.x - 20, at.z + 10) > 7, `${name} in the pond`);
      assert.ok(Math.abs(at.x - hut.position.x) > 4 || Math.abs(at.z - hut.position.z) > 4, `${name} inside the hut`);
    }
    // Birds stay above everything, the ship's deck included, and over the level.
    for (const at of placesOf(lot('bird'))) { assert.ok(at.y > 6.2 + 2, `a bird at ${at.y.toFixed(1)}`); assert.ok(Math.hypot(at.x, at.z) < 200); }
    // Butterflies keep low over the grass.
    for (const at of placesOf(lot('butterfly'))) assert.ok(at.y > .1 && at.y < 1.4 && Math.abs(at.x) < 62, `a butterfly at ${at.toArray().map(n => n.toFixed(1))}`);
    // A rabbit leaves the ground when it hops and comes back to it; a deer puts its head down to graze and lifts it.
    for (const at of placesOf(lot('rabbit'))) { hop = Math.max(hop, at.y); sat = Math.min(sat, at.y); }
    for (let i = 0; i < lot('deer_heads').count; i++) { lot('deer_heads').getMatrixAt(i, matrix); const e = matrix.elements, nose = e[9] / Math.hypot(e[8], e[9], e[10]); down = Math.min(down, nose); up = Math.max(up, nose); }
  }
  for (const name of ['fish', 'duck', 'rabbit', 'deer', 'fox', 'bird', 'butterfly', 'bird_wings', 'fish_tails', 'rabbit_legs', 'deer_legs']) assert.ok(travelled[name] > 5, `${name} moves: ${travelled[name]?.toFixed(1)} m in two minutes`);
  assert.ok(hop > .04 && sat < .005, `a rabbit hops ${hop.toFixed(2)} m clear of the ground and sits on it`);
  assert.ok(down < -.8 && up > -.2, `a deer's head goes down to the grass and comes up: ${down.toFixed(2)} to ${up.toFixed(2)}`);

  // The same scene shows the same animals in the same places at the same second.
  const twin = valley().root, same = bringWildlife(twin, { seed: 'source:42' }), other = valley().root, differs = bringWildlife(other, { seed: 'source:43' });
  life.update({ time: 12.5 }); same.update({ time: 12.5 }); differs.update({ time: 12.5 });
  assert.deepEqual(same.counts, life.counts); assert.deepEqual(same.breeds, life.breeds);
  assert.deepEqual(placesOf(twin.getObjectByName('rabbit')), placesOf(lot('rabbit')));
  assert.notDeepEqual(placesOf(other.getObjectByName('rabbit')), placesOf(lot('rabbit')));
});

test('no two of a shoal or a herd are the same animal, and a fish turns as a fish does', () => {
  const { root } = valley(), life = bringWildlife(root, { seed: 'source:42' }), group = life.group, matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), tint = new THREE.Color();
  const each = lot => Array.from({ length: lot.count }, (_, i) => { lot.getMatrixAt(i, matrix); matrix.decompose(at, turn, size); lot.getColorAt(i, tint); return { size: size.clone(), tint: tint.getHexString() }; });
  life.update({ time: 3 });
  for (const name of ['fish', 'rabbit', 'deer']) for (const lot of group.children.filter(child => child.name === name && child.count >= 4)) {
    const all = each(lot), long = all.map(one => one.size.z);
    assert.ok(Math.max(...long) / Math.min(...long) > 1.12, `${lot.userData.breed}: the largest is ${(Math.max(...long) / Math.min(...long)).toFixed(2)} of the smallest`);
    assert.ok(new Set(all.map(one => one.tint)).size >= Math.min(3, lot.count - 1), `${lot.userData.breed} in ${new Set(all.map(one => one.tint)).size} tones`);
    assert.ok(all.some(one => Math.abs(one.size.x / one.size.z - 1) > .02), `${lot.userData.breed}: some are stockier, some longer`);
  }
  // A fish swims the way it faces and comes round in a curve: at thirty frames a second it never snaps to a new heading.
  const shoal = group.children.find(child => child.name === 'fish'), heading = [], place = [];
  let sharpest = 0, backward = 0, steps = 0;
  for (let frame = 0; frame <= 900; frame++) {
    life.update({ time: frame / 30 });
    for (let i = 0; i < shoal.count; i++) {
      shoal.getMatrixAt(i, matrix); const e = matrix.elements, yaw = Math.atan2(e[8], e[10]);
      if (frame) {
        let turned = Math.abs(yaw - heading[i]); if (turned > Math.PI) turned = Math.PI * 2 - turned;
        sharpest = Math.max(sharpest, turned);
        const dx = e[12] - place[i][0], dz = e[14] - place[i][1], far = Math.hypot(dx, dz);
        if (far > .002) { steps++; if ((dx * e[8] + dz * e[10]) / (far * Math.hypot(e[8], e[10])) < .3) backward++; }
      }
      heading[i] = yaw; place[i] = [e[12], e[14]];
    }
  }
  assert.ok(sharpest < .2, `a fish turned ${sharpest.toFixed(2)} rad in one frame`);
  assert.ok(steps > 500 && backward / steps < .05, `${backward} of ${steps} strokes went sideways or tail first`);
});

test('a sea has its fish off the shore and its gulls over it, and a deck at sea has nothing walking on it', () => {
  const root = new THREE.Group(), island = mesh(new THREE.CylinderGeometry(30, 32, 6, 48), matte(0xd9c58a), 'island', [0, -2, 0]); island.userData.groundFrom = 'sand';
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200, 8, 8).rotateX(-Math.PI / 2)); sea.name = 'sea'; sea.position.y = -.5;
  root.add(island, sea); root.updateWorldMatrix(true, true); carryToHorizon(sea);
  const level = surveyLevel(root);
  assert.equal(level.water[0].sea, true);
  const life = bringWildlife(root, { seed: 3, level }), group = life.group, lots = name => group.children.filter(child => child.name === name);
  assert.ok(life.counts.fish >= 6 && life.counts.gull >= 3 && life.counts.crab >= 1, JSON.stringify(life.counts));
  assert.ok(!life.counts.rabbit && !life.counts.deer && !life.counts.butterfly && !life.counts.camel, 'an island of sand in a sea is a beach: no rabbits, no camels');
  for (const shoal of lots('fish')) assert.ok(SWIMS.reef.includes(shoal.userData.breed), `a ${shoal.userData.breed} off a sandy island`);
  assert.ok(lots('fish').length >= 2, 'more than one fish on a reef');
  for (let second = 0; second < 90; second += 1.7) {
    life.update({ time: second });
    for (const shoal of lots('fish')) for (const at of placesOf(shoal)) { assert.ok(Math.hypot(at.x, at.z) > 30, `a fish ${Math.hypot(at.x, at.z).toFixed(1)} m out from an island 30 m in radius`); assert.ok(at.y < -.5, 'under the sea'); }
    for (const at of placesOf(lots('crab')[0])) assert.ok(Math.hypot(at.x, at.z) < 30 && at.y > .9 && at.y < 1.2, `a crab on the sand at ${at.toArray().map(n => n.toFixed(1))}`);
    for (const at of placesOf(lots('gull')[0])) assert.ok(at.y > 2, 'gulls in the air');
  }
  // A ship: a deck is not ground, so nothing is put on it. The sea round it keeps its fish and gulls.
  const ship = new THREE.Group(), deck = mesh(new THREE.BoxGeometry(30, 1, 10), matte(0x8a6a4a), 'deck', [0, 2, 0]), ocean = waterSurface(new THREE.PlaneGeometry(300, 300, 8, 8).rotateX(-Math.PI / 2));
  ship.add(deck, ocean); ship.updateWorldMatrix(true, true); carryToHorizon(ocean);
  const afloat = bringWildlife(ship, { seed: 3 });
  assert.deepEqual(Object.keys(afloat.counts).sort(), ['fish', 'gull']);
  for (const breed of Object.keys(afloat.breeds)) assert.ok(breed === 'gull' || SWIMS.deep.includes(breed), `a ${breed} in the open sea`);
  // And somewhere with neither ground nor water has no life to bring.
  const room = new THREE.Group(); room.add(mesh(new THREE.BoxGeometry(10, .2, 10), matte(0x888888), 'floor'));
  assert.equal(bringWildlife(room), null);
});

test('fish are put in a sea and in a pond on the land, never in water that something built holds', () => {
  // The business reason: a stone basin shown as an object came back with three fish going round it.
  const water = (radius, name, at) => { const made = waterSurface(new THREE.CircleGeometry(radius, 32).rotateX(-Math.PI / 2)); made.name = name; made.position.set(...at); return made; };
  const basin = new THREE.Group();
  basin.add(mesh(new THREE.CylinderGeometry(1, 1, .12, 48), matte(0x7d7a74), 'base', [0, .06, 0]), mesh(new THREE.CylinderGeometry(1.1, 1, .6, 48, 1, true), matte(0x8d8a84), 'wall', [0, .3, 0]), water(1.02, 'BasinWater', [0, .48, 0]));
  basin.updateWorldMatrix(true, true);
  assert.equal(surveyLevel(basin).water[0].held, true, 'a basin stands on no ground of its own');
  assert.equal(bringWildlife(basin, { seed: 2 }), null);

  // A square paved in stone with a fountain, and a lawn with a swimming pool and a pond: only the pond is lived in.
  const garden = new THREE.Group(), paving = mesh(new THREE.BoxGeometry(30, 2, 30), matte(0x8d8a84), 'square', [-40, -1, 0]);
  garden.add(paving, water(3, 'water', [-40, .05, 0]), ground('grass', 0x4a7a3a, [60, 60], [20, 0], 'lawn'), water(4, 'pool_water', [8, .04, -12]), water(4, 'pond', [30, .04, 12]), water(4, 'rock_pool', [30, .04, -14]));
  garden.updateWorldMatrix(true, true);
  const level = surveyLevel(garden), held = Object.fromEntries(level.water.map(sheet => [sheet.node.name, sheet.held]));
  assert.deepEqual(held, { water: true, pool_water: true, pond: false, rock_pool: false });
  const life = bringWildlife(garden, { seed: 2, level }), shoals = life.group.children.filter(child => child.name === 'fish');
  assert.ok(life.counts.fish >= 4, JSON.stringify(life.counts));
  for (let second = 0; second < 60; second += 2.3) {
    life.update({ time: second });
    for (const shoal of shoals) for (const at of placesOf(shoal)) assert.ok(Math.hypot(at.x - 30, at.z - 12) < 4 || Math.hypot(at.x - 30, at.z + 14) < 4, `a fish at ${at.x.toFixed(1)}, ${at.z.toFixed(1)} is in the pond or the rock pool`);
  }
});
