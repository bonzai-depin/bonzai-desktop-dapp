// Lamps as fixtures, and lights that agree with them (gen3d/lamps.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LAMP_KINDS, lampMaker, lampParts, settleLamps } from '../src/components/gen3d/lamps.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, ...options });
const box = (name, w, h, d, x, y, z, material = lit()) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.name = name; mesh.position.set(x, y, z); return mesh; };
// A room 8 m by 3 by 6: a floor, a ceiling and four walls.
const room = () => {
  const root = new THREE.Group();
  root.add(box('floor', 8, .2, 6, 0, -.1, 0), box('ceiling', 8, .2, 6, 0, 3.1, 0), box('north', 8, 3, .2, 0, 1.5, -3.1), box('south', 8, 3, .2, 0, 1.5, 3.1), box('west', .2, 3, 6, -4.1, 1.5, 0), box('east', .2, 3, 6, 4.1, 1.5, 0));
  return root;
};
const lamp = (name, x, y, z, { color = 0xffd0a0, power = 20, reach = 12 } = {}) => { const light = new THREE.PointLight(color, power, reach); light.name = name; light.position.set(x, y, z); return light; };
const fixtures = root => root.children.filter(node => node.userData.fixture);

test('every fixture has a body, a lens that glows where its light comes from, and throws it away from what it is fixed to', () => {
  for (const kind of LAMP_KINDS) {
    const { body, lens, light } = lampParts({ kind });
    assert.ok(body.attributes.position.count > 24 && lens.attributes.position.count > 0, `${kind} has no body or no lens`);
    assert.ok(body.attributes.color, `${kind} cannot be toned`);
    // The lens is what seems to shine: the light sits at it, not somewhere else on the fitting.
    assert.ok(lens.boundingBox.distanceToPoint(new THREE.Vector3(...light.at)) < .12, `the light of a ${kind} lamp is ${lens.boundingBox.distanceToPoint(new THREE.Vector3(...light.at)).toFixed(2)} m from its lens`);
    assert.ok(light.distance > 0, 'a lamp with no reach lights the whole level and can never be culled');
  }
  // Fixed to a wall, the light goes out and down; under a ceiling, down. A point light there would burn the surface behind it.
  for (const kind of ['wall', 'flood', 'sign']) { const { light } = lampParts({ kind }); assert.equal(light.spot, true); assert.ok(light.aim.z > .3 && light.aim.y <= 0, `a ${kind} lamp is thrown at its own wall`); }
  for (const kind of ['ceiling', 'strip', 'street']) { const { light } = lampParts({ kind }); assert.equal(light.spot, true); assert.equal(light.aim.y, -1); }
  for (const kind of ['lantern', 'bollard']) assert.equal(lampParts({ kind }).light.spot, false, `a ${kind} stands free and lights all round`);
  assert.throws(() => lampParts({ kind: 'chandelier-of-doom' }), /no fixture named/);
});

test('a fixture is the size it was asked for, in the scene\'s own units', () => {
  const post = lampParts({ kind: 'street', height: 6, reach: 2 });
  assert.ok(Math.abs(post.body.boundingBox.min.y) < 1e-6, 'a street lamp stands on its origin');
  assert.ok(post.body.boundingBox.max.y > 6 && post.body.boundingBox.max.y < 6.5);
  assert.ok(post.light.at[2] > 2, 'the head is at the end of the arm');
  // A town modelled at half size gets lamps of half size, light and all.
  const small = lampParts({ kind: 'street', height: 6, reach: 2, scale: .5 });
  assert.ok(Math.abs(small.body.boundingBox.max.y - post.body.boundingBox.max.y / 2) < 1e-6);
  assert.deepEqual(small.light.at.map(value => +(value * 2).toFixed(6)), post.light.at.map(value => +value.toFixed(6)));
  assert.equal(small.light.distance, post.light.distance / 2);
  // What hangs, hangs from its origin; what is fixed to a wall stands proud of it.
  assert.ok(lampParts({ kind: 'ceiling', drop: 1.2 }).body.boundingBox.max.y <= 1e-6);
  assert.ok(Math.abs(lampParts({ kind: 'ceiling', drop: 1.2 }).lens.boundingBox.min.y + 1.2) < .08);
  assert.ok(lampParts({ kind: 'lantern', hang: true }).body.boundingBox.max.y <= .12);
  assert.ok(lampParts({ kind: 'wall' }).body.boundingBox.min.z > -1e-6, 'a sconce does not sink into its wall');
  assert.ok(Math.abs(lampParts({ kind: 'strip', length: 2.4 }).body.boundingBox.max.x - 1.21) < .02);
});

test('H.lamp returns the fixture with its light, in the colour its lens glows', () => {
  const maker = lampMaker(), post = maker.lamp({ kind: 'street', color: 0xff8844 });
  const body = post.getObjectByName('lamp_body'), lens = post.getObjectByName('lamp_lens'), light = post.getObjectByName('lamp_light');
  assert.ok(body.castShadow && !lens.castShadow, 'the post throws a shadow in the sun; the lens does not shut its own light in');
  assert.equal(light.isSpotLight, true);
  assert.equal(light.color.getHex(), 0xff8844); assert.equal(lens.material.emissive.getHex(), 0xff8844);
  assert.ok(lens.material.emissiveIntensity > 1.2, 'a lens dimmer than the bloom threshold does not read as lit');
  // The aim is part of the fixture: a lamp turned or moved still points where it was built to.
  assert.equal(light.target.parent, post);
  assert.ok(light.target.position.y < light.position.y);
  assert.deepEqual(post.userData.fixture, { kind: 'street', on: true, color: 0xff8844, lit: true });
  // Two lamps of one colour share their materials: a street of them is two draws' worth of state.
  const twin = maker.lamp({ kind: 'street', color: 0xff8844 });
  assert.equal(twin.getObjectByName('lamp_lens').material, lens.material);
  assert.equal(twin.getObjectByName('lamp_body').material, body.material);
  // Switched off, it is a fitting with dark glass.
  const off = maker.lamp({ kind: 'wall', on: false });
  assert.equal(off.getObjectByName('lamp_light'), undefined);
  assert.equal(off.getObjectByName('lamp_lens').material.emissive.getHex(), 0);
  // Stronger lamps reach further in brightness, not in glare: the lens is held within what bloom can take.
  const strong = maker.lamp({ kind: 'ceiling', power: 9 });
  assert.equal(strong.getObjectByName('lamp_light').intensity, 270);
  assert.ok(strong.getObjectByName('lamp_lens').material.emissiveIntensity <= 10);
});

test('past what a scene can afford, lamps still glow and light nothing', () => {
  // Every light is worked out for every surface it could reach: forty street lamps with forty lights is a slide show.
  const maker = lampMaker({ limit: 3 }), row = Array.from({ length: 5 }, () => maker.lamp({ kind: 'bollard' }));
  assert.deepEqual(row.map(post => !!post.getObjectByName('lamp_light')), [true, true, true, false, false]);
  assert.ok(row.every(post => post.getObjectByName('lamp_lens').material.emissiveIntensity > 1));
  assert.equal(row[4].userData.fixture.lit, false);
  assert.equal(maker.lights, 3);
});

test('a lamp asked to flicker gutters by itself and leaves its neighbours steady', () => {
  const callbacks = [], maker = lampMaker({ addUpdateCallback: callback => callbacks.push(callback) });
  const steady = maker.lamp({ kind: 'lantern' }), torch = maker.lamp({ kind: 'lantern', flicker: true });
  assert.equal(callbacks.length, 1);
  assert.notEqual(torch.getObjectByName('lamp_lens').material, steady.getObjectByName('lamp_lens').material);
  const seen = new Set();
  for (let time = 0; time < 3; time += .05) { callbacks[0]({ time }); seen.add(torch.getObjectByName('lamp_light').intensity.toFixed(2)); }
  assert.ok(seen.size > 20, 'the flame does not move');
  assert.equal(steady.getObjectByName('lamp_light').intensity, 9);
  assert.ok([...seen].every(value => +value > 2 && +value < 10), 'it gutters; it does not go out or flare');
});

test('a light left under a ceiling is hung from it', () => {
  const root = room(), light = lamp('light1', 1, 2.5, .5);
  root.add(light);
  const done = settleLamps(root, { build: lampMaker() });
  assert.deepEqual(done, { fixtures: 1, lights: 0 });
  const [pendant] = fixtures(root);
  assert.equal(pendant.userData.fixture.kind, 'ceiling');
  // Hung from the ceiling right over the light, its bulb where the light is; it is the light's colour.
  assert.ok(Math.abs(pendant.position.x - 1) < 1e-6 && Math.abs(pendant.position.z - .5) < 1e-6 && Math.abs(pendant.position.y - 3) < 1e-6);
  const bulb = new THREE.Box3().setFromObject(pendant.getObjectByName('lamp_lens'));
  assert.ok(bulb.distanceToPoint(light.position) < .05, `the bulb hangs ${bulb.distanceToPoint(light.position).toFixed(2)} m from the light`);
  assert.equal(pendant.userData.fixture.color, 0xffd0a0);
  // The scene's light is the one that lights: the fixture brings none, or the room would be lit twice.
  assert.equal(pendant.getObjectByName('lamp_light'), undefined);
  assert.equal(light.intensity, 20);
  // Done once: looking again changes nothing.
  assert.deepEqual(settleLamps(root, { build: lampMaker() }), { fixtures: 0, lights: 0 });
});

test('a light beside a wall becomes a sconce on it, facing the room', () => {
  const root = room(), light = lamp('glow_a', 3.6, 1.8, 0);
  root.add(light);
  settleLamps(root, { build: lampMaker() });
  const [sconce] = fixtures(root);
  assert.equal(sconce.userData.fixture.kind, 'wall');
  assert.ok(Math.abs(sconce.position.x - 4) < 1e-6, `the sconce is at x = ${sconce.position.x}`);
  const faces = new THREE.Vector3(0, 0, 1).applyQuaternion(sconce.quaternion);
  assert.ok(faces.x < -.99, 'it faces into the wall');
});

test('a light over open ground gets a post, and one near the ground a bollard', () => {
  const root = new THREE.Group(); root.add(box('ground', 60, 1, 60, 0, -.5, 0));
  const high = lamp('light_a', 5, 4.5, 5), low = lamp('light_b', -6, .9, 2);
  root.add(high, low);
  assert.equal(settleLamps(root, { build: lampMaker() }).fixtures, 2);
  const [post, bollard] = fixtures(root);
  assert.equal(post.userData.fixture.kind, 'street'); assert.equal(bollard.userData.fixture.kind, 'bollard');
  assert.ok(Math.abs(post.position.y) < 1e-6 && Math.abs(bollard.position.y) < 1e-6, 'both stand on the ground');
  const head = new THREE.Box3().setFromObject(post.getObjectByName('lamp_lens'));
  assert.ok(head.distanceToPoint(high.position) < .15, `the head of the post is ${head.distanceToPoint(high.position).toFixed(2)} m from the light`);
  assert.ok(new THREE.Box3().setFromObject(bollard.getObjectByName('lamp_lens')).distanceToPoint(low.position) < .1);
});

test('light that stands for the sky or a bounce is left without a fixture, and so is one that has a source', () => {
  const root = room();
  // Named as fill, set with no reach, or high in the open: none of these is a lamp.
  root.add(lamp('fill_light', 0, 2.5, 0), lamp('light2', -2, 2.5, 0, { reach: 0 }));
  // A light in a fire, and one beside a drawn lamp.
  root.add(box('campfire', .5, .3, .5, 2, .15, 1, lit({ emissive: 0xff6a10, emissiveIntensity: 3 })), lamp('light3', 2, .5, 1));
  root.add(box('desk_lamp', .2, .4, .2, -3, 1, -2), lamp('light4', -3, 1.3, -2));
  assert.deepEqual(settleLamps(root, { build: lampMaker() }), { fixtures: 0, lights: 0 });
  assert.equal(fixtures(root).length, 0);
});

test('a drawn lamp that glows and lights nothing is given its light', () => {
  const root = new THREE.Group(); root.add(box('ground', 60, 1, 60, 0, -.5, 0));
  const glow = lit({ emissive: 0xffa040, emissiveIntensity: 2.5 });
  root.add(box('lantern_glass', .3, .4, .3, 4, 2, 0, glow));
  // A glowing sign is not a lamp, and a lamp that has its light already needs no second.
  root.add(box('shop_sign', 2, .6, .1, -8, 3, 0, lit({ emissive: 0x30c0ff, emissiveIntensity: 2 })));
  root.add(box('torch_flame', .2, .3, .2, 12, 1.6, 0, glow), lamp('torch_light', 12, 1.7, 0));
  assert.deepEqual(settleLamps(root, { build: lampMaker() }), { fixtures: 0, lights: 1 });
  const added = root.children.filter(node => node.isPointLight && node.userData.dressedFrom === 'emitter');
  assert.equal(added.length, 1);
  assert.deepEqual(added[0].position.toArray(), [4, 2, 0]);
  assert.ok(added[0].color.r === 1 && added[0].color.g < .5, 'the light has the colour of the glass');
  assert.ok(added[0].distance > 0);
  // A row of sixty candles is not sixty lights.
  const hall = new THREE.Group(); hall.add(box('ground', 200, 1, 200, 0, -.5, 0));
  for (let i = 0; i < 60; i++) hall.add(box('candle', .1, .2, .1, i * 3.2 - 90, 1, 0, glow));
  assert.equal(settleLamps(hall, { build: lampMaker() }).lights, 6);
});
