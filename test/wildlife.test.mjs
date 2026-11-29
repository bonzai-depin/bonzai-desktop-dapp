import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SPECIES, bringWildlife, chooseWildlife, surveyLevel } from '../src/components/gen3d/wildlife.js';
import { waterSurface, carryToHorizon } from '../src/components/gen3d/water.js';

// What lives in a level is chosen from what the level holds, and kept to where it belongs. These are the rules a
// player would notice broken: a rabbit on a ship's deck, a fish in a field, a bird inside a cave.

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const ground = (kind, color, size, at, name = kind) => { const made = mesh(new THREE.BoxGeometry(size[0], 2, size[1]), matte(color), name, [at[0], -1, at[1]]); made.userData.groundFrom = kind; return made; };
const kinds = chosen => chosen.map(choice => choice.species).sort();
const placesOf = lot => { const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), all = []; for (let i = 0; i < lot.count; i++) { lot.getMatrixAt(i, matrix); all.push(at.setFromMatrixPosition(matrix).clone()); } return all; };

test('animals are chosen from what a level holds, and never put where they do not belong', () => {
  // A wide meadow with a pond: everything a meadow has, and fish in the pond.
  const meadow = chooseWildlife({ land: { grass: 9000 }, water: [{ sea: false, area: 110 }] });
  assert.deepEqual(kinds(meadow), ['bird', 'butterfly', 'deer', 'fish', 'fox', 'rabbit']);
  // No water, no fish; no grass, no rabbits; sand beside a sea has crabs and gulls.
  assert.ok(!kinds(chooseWildlife({ land: { grass: 9000 }, water: [] })).includes('fish'));
  const shore = chooseWildlife({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] });
  assert.deepEqual(kinds(shore), ['bird', 'crab', 'fish', 'gull']);
  assert.deepEqual(kinds(chooseWildlife({ land: { sand: 3000 }, water: [] })), ['bird'], 'a desert has no crabs: they keep to water');
  // A ship at sea, a paved square, a rock: nothing walks there. The sea still has fish, and gulls over it.
  assert.deepEqual(kinds(chooseWildlife({ land: {}, water: [{ sea: true, area: 400 }] })), ['fish', 'gull']);
  assert.deepEqual(chooseWildlife({ land: {}, water: [] }), []);
  // Water that something built holds has no fish in it, and brings no crabs to the sand beside it.
  assert.deepEqual(kinds(chooseWildlife({ land: { sand: 3000 }, water: [{ sea: false, area: 110, held: true }] })), ['bird']);
  // Indoors and where there is no air, nothing lives, whatever the floor is made of.
  assert.deepEqual(chooseWildlife({ interior: true, land: { grass: 9000 }, water: [{ sea: false, area: 110 }] }), []);
  assert.deepEqual(chooseWildlife({ air: 0, land: { earth: 9000 }, water: [] }), []);
  // Snow has its hare and its fox; a garden a few metres across has a butterfly or two and no deer.
  assert.deepEqual(kinds(chooseWildlife({ land: { snow: 5000 }, water: [] })), ['bird', 'fox', 'rabbit']);
  assert.deepEqual(kinds(chooseWildlife({ land: { grass: 60 }, water: [] })), ['butterfly']);

  // Counts follow the room there is and stop at what a level can carry.
  const vast = chooseWildlife({ land: { grass: 4e6, forest: 4e6, sand: 1e6 }, water: [{ sea: true, area: 1e6 }, { sea: false, area: 1e5 }, { sea: false, area: 1e5 }, { sea: false, area: 1e5 }] });
  for (const choice of vast) if (choice.species !== 'fish') assert.ok(choice.count <= SPECIES[choice.species].most, `${choice.count} ${choice.species}`);
  assert.ok(vast.filter(choice => choice.species === 'fish').reduce((sum, choice) => sum + choice.count, 0) <= SPECIES.fish.most * 2, 'fish in all waters together');
  assert.equal(chooseWildlife({ land: { grass: 900 }, water: [] }).find(choice => choice.species === 'rabbit').count, 2, 'two rabbits to nine hundred square metres');
  // The same level and seed give the same animals.
  assert.deepEqual(chooseWildlife({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] }, { seed: 'source:7' }), chooseWildlife({ land: { sand: 3000 }, water: [{ sea: true, area: 900 }] }, { seed: 'source:7' }));
});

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
  assert.equal(level.water.length, 1); assert.equal(level.water[0].sea, false);
  assert.ok(Math.abs(level.water[0].area - Math.PI * 49) < 2, 'a pond is as wide as its disc, not as the box round it');
  assert.equal(level.water[0].inside(20, -10), true); assert.equal(level.water[0].inside(26.5, -3.5), false, 'the corner of its box is dry land');
  assert.equal(level.interior, false);
  root.userData.atmosphere = 'dungeon';
  assert.equal(surveyLevel(root).interior, true);
  assert.equal(bringWildlife(root), null, 'and nothing is brought into it');
});

test('each animal keeps to where it lives, for as long as the level runs', () => {
  const { root, hut } = valley(), life = bringWildlife(root, { seed: 'source:42' });
  assert.ok(life, 'a meadow with a pond has life');
  assert.ok(life.counts.fish >= 2 && life.counts.rabbit >= 2 && life.counts.bird >= 4 && life.counts.butterfly >= 4 && life.counts.fox >= 1, JSON.stringify(life.counts));
  const group = root.getObjectByName('wildlife'), lot = name => group.children.find(child => child.name === name);
  assert.equal(group, life.group); assert.equal(group.userData.generatedBy, 'wildlife'); assert.equal(group.userData.cover, true, 'nothing walks on it or builds on it');
  for (const child of group.children) {
    assert.ok(child.isInstancedMesh && child.material.isMeshStandardMaterial, `${child.name}: an instanced mesh with a standard material`);
    assert.equal(child.userData.generatedBy, 'wildlife'); assert.ok(SPECIES[child.userData.species]); assert.equal(child.userData.excludeFromBBox, true, 'a bird does not make the level taller');
  }
  assert.ok(group.children.length <= 2 * Object.keys(life.counts).length, 'a kind of animal is one or two draws, however many there are');

  const pondAt = new THREE.Vector2(20, -10), before = {}, travelled = {};
  for (let frame = 0; frame <= 3600; frame += 7) {
    life.update({ time: frame / 30 });
    for (const child of group.children) {
      const places = placesOf(child);
      for (const at of places) assert.ok(Number.isFinite(at.x + at.y + at.z), `${child.name} is somewhere`);
      if (before[child.name]) travelled[child.name] = (travelled[child.name] ?? 0) + places[0].distanceTo(before[child.name]);
      before[child.name] = places[0];
    }
    // Fish stay in the pond and under its surface.
    for (const at of placesOf(lot('fish'))) { assert.ok(Math.hypot(at.x - pondAt.x, at.y * 0, at.z - pondAt.y) < 7, `a fish ${Math.hypot(at.x - 20, at.z + 10).toFixed(2)} m from the middle of a pond 7 m in radius`); assert.ok(at.y < .03 && at.y > -.6, `a fish at ${at.y.toFixed(3)} under a surface at 0.03`); }
    // What walks stays on its own ground, on its top, out of the pond, out of the hut and off the beach.
    for (const name of ['rabbit', 'fox', 'deer']) for (const at of lot(name) ? placesOf(lot(name)) : []) {
      assert.ok(Math.abs(at.x) <= 60 && Math.abs(at.z) <= 55, `${name} on the meadow at ${at.x.toFixed(1)}, ${at.z.toFixed(1)}`);
      assert.ok(at.y >= -.01 && at.y < .35, `${name} on the ground, not in the air at ${at.y.toFixed(2)}`);
      assert.ok(Math.hypot(at.x - 20, at.z + 10) > 7, `${name} in the pond`);
      assert.ok(Math.abs(at.x - hut.position.x) > 4 || Math.abs(at.z - hut.position.z) > 4, `${name} inside the hut`);
    }
    // Birds stay above everything, the ship's deck included, and over the level.
    for (const at of placesOf(lot('bird'))) { assert.ok(at.y > 6.2 + 2, `a bird at ${at.y.toFixed(1)}`); assert.ok(Math.hypot(at.x, at.z) < 200); }
    // Butterflies keep low over the grass.
    for (const at of placesOf(lot('butterfly'))) assert.ok(at.y > .1 && at.y < 1.4 && Math.abs(at.x) < 62, `a butterfly at ${at.toArray().map(n => n.toFixed(1))}`);
  }
  for (const name of ['fish', 'rabbit', 'bird', 'butterfly', 'bird_wings', 'fish_tails']) assert.ok(travelled[name] > 5, `${name} moves: ${travelled[name]?.toFixed(1)} m in two minutes`);

  // The same scene shows the same animals in the same places at the same second.
  const twin = valley().root, same = bringWildlife(twin, { seed: 'source:42' }), other = valley().root, differs = bringWildlife(other, { seed: 'source:43' });
  life.update({ time: 12.5 }); same.update({ time: 12.5 }); differs.update({ time: 12.5 });
  assert.deepEqual(same.counts, life.counts);
  assert.deepEqual(placesOf(twin.getObjectByName('rabbit')), placesOf(lot('rabbit')));
  assert.notDeepEqual(placesOf(other.getObjectByName('rabbit')), placesOf(lot('rabbit')));
});

test('a sea has its fish off the shore and its gulls over it, and a deck at sea has nothing walking on it', () => {
  const root = new THREE.Group(), island = mesh(new THREE.CylinderGeometry(30, 32, 6, 48), matte(0xd9c58a), 'island', [0, -2, 0]); island.userData.groundFrom = 'sand';
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200, 8, 8).rotateX(-Math.PI / 2)); sea.name = 'sea'; sea.position.y = -.5;
  root.add(island, sea); root.updateWorldMatrix(true, true); carryToHorizon(sea);
  const level = surveyLevel(root);
  assert.equal(level.water[0].sea, true);
  const life = bringWildlife(root, { seed: 3, level }), group = life.group;
  assert.ok(life.counts.fish >= 6 && life.counts.gull >= 3 && life.counts.crab >= 1, JSON.stringify(life.counts));
  assert.ok(!life.counts.rabbit && !life.counts.deer && !life.counts.butterfly, 'sand grows no rabbits');
  for (let second = 0; second < 90; second += 1.7) {
    life.update({ time: second });
    for (const at of placesOf(group.children.find(child => child.name === 'fish'))) { assert.ok(Math.hypot(at.x, at.z) > 30, `a fish ${Math.hypot(at.x, at.z).toFixed(1)} m out from an island 30 m in radius`); assert.ok(at.y < -.5, 'under the sea'); }
    for (const at of placesOf(group.children.find(child => child.name === 'crab'))) assert.ok(Math.hypot(at.x, at.z) < 30 && at.y > .9 && at.y < 1.2, `a crab on the sand at ${at.toArray().map(n => n.toFixed(1))}`);
    for (const at of placesOf(group.children.find(child => child.name === 'gull'))) assert.ok(at.y > 2, 'gulls in the air');
  }
  // A ship: a deck is not ground, so nothing is put on it. The sea round it keeps its fish and gulls.
  const ship = new THREE.Group(), deck = mesh(new THREE.BoxGeometry(30, 1, 10), matte(0x8a6a4a), 'deck', [0, 2, 0]), ocean = waterSurface(new THREE.PlaneGeometry(300, 300, 8, 8).rotateX(-Math.PI / 2));
  ship.add(deck, ocean); ship.updateWorldMatrix(true, true); carryToHorizon(ocean);
  assert.deepEqual(Object.keys(bringWildlife(ship, { seed: 3 }).counts).sort(), ['fish', 'gull']);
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
  const life = bringWildlife(garden, { seed: 2, level }), fish = life.group.children.find(child => child.name === 'fish');
  assert.ok(life.counts.fish >= 4, JSON.stringify(life.counts));
  for (let second = 0; second < 60; second += 2.3) {
    life.update({ time: second });
    for (const at of placesOf(fish)) assert.ok(Math.hypot(at.x - 30, at.z - 12) < 4 || Math.hypot(at.x - 30, at.z + 14) < 4, `a fish at ${at.x.toFixed(1)}, ${at.z.toFixed(1)} is in the pond or the rock pool`);
  }
});
