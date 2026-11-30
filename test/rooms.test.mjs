// The room behind a window (gen3d/rooms.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROOM, ROOM_GLOW, ROOM_LIGHT, ROOMS_LIT, createRooms, roomBehind, roomMaterial, roomSeen } from '../src/components/gen3d/rooms.js';
import { architect } from '../src/components/gen3d/architecture.js';
import { drawnByNodes, sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

const pane = (options = {}) => roomBehind(new THREE.BoxGeometry(1, 1.2, .01), { width: 1, height: 1.2, ...options });
const boxOf = geometry => [...geometry.getAttribute(ROOM).array.slice(0, 4)];

test('a pane is told the size of its opening, a number of its own, and whether its lamp is on', () => {
  const plain = pane({ seed: 3 }), other = pane({ seed: 4 }), lit = pane({ seed: 3, lit: 0x3366ff }), small = pane({ seed: 3, scale: .5 });
  assert.deepEqual(boxOf(plain).slice(0, 2).map(value => +value.toFixed(4)), [.5, .6]);
  assert.equal(boxOf(plain)[3], 1); assert.equal(boxOf(small)[3], .5);
  // Two windows of one size on one wall are two rooms.
  assert.notEqual(boxOf(plain)[2], boxOf(other)[2]);
  assert.equal(plain.getAttribute(ROOM).count, plain.getAttribute('position').count);
  assert.equal(plain.getAttribute(ROOM_LIGHT).getW(0), 0, 'a room that follows the hour');
  assert.equal(lit.getAttribute(ROOM_LIGHT).getW(0), 1);
  assert.ok(lit.getAttribute(ROOM_LIGHT).getZ(0) > lit.getAttribute(ROOM_LIGHT).getX(0), 'its lamp has the colour it was drawn with');
  assert.equal(pane({ lit: true }).getAttribute(ROOM_LIGHT).getW(0), 1);
});

test('through the glass there is a far wall, a floor, a ceiling and side walls, where a room has them', () => {
  const box = boxOf(pane({ seed: 11 }));
  // Looking straight in at the middle: the far wall, as deep as a room is.
  const straight = roomSeen([0, 0, 0], [0, 0, 6], box);
  assert.equal(straight.on, 'back');
  assert.ok(straight.hit[2] < -2.5 && straight.hit[2] > -4.3, `the far wall is ${(-straight.hit[2]).toFixed(1)} m in`);
  // From a balcony above, looking down through it: the floor, a sill's height below the opening.
  const down = roomSeen([0, 0, 0], [0, 4, 2], box);
  assert.equal(down.on, 'floor');
  assert.ok(Math.abs(down.hit[1] - (-.6 - .9)) < 1e-3, `the floor is at ${down.hit[1].toFixed(3)}`);
  // From the pavement below, looking up: the ceiling. From one side: the wall on the other.
  assert.equal(roomSeen([0, 0, 0], [0, -4, 2], box).on, 'ceiling');
  const across = roomSeen([.3, 0, 0], [-6, 0, 1.5], box);
  assert.equal(across.on, 'side'); assert.ok(across.hit[0] > .5, 'the side wall stands beyond the edge of the window');
  // The room is at least as high as a person's and wider than its window.
  assert.ok(straight.hi[1] - straight.lo[1] >= 2.5 && straight.hi[0] - straight.lo[0] >= 3);
  // From inside the house, or edge on, there is no room to see: the pane is glass.
  assert.equal(roomSeen([0, 0, 0], [0, 0, -3], box), null);
  assert.equal(roomSeen([0, 0, 0], [8, 0, .01], box), null);
  assert.equal(roomSeen([0, 0, 0], [0, 0, 6], [0, 0, 0, 1]), null, 'a pane that was told nothing has none');
});

test('the room stays where it is while the person walks past', () => {
  const box = boxOf(pane({ seed: 5 })), far = roomSeen([0, 0, 0], [0, 0, 6], box), spot = [.4, .2, far.lo[2]];
  // One mark on the far wall, looked at from three places on the street: each time through another point of the glass,
  // each time the same mark. A picture painted on the glass would slide along with the walker.
  const through = [];
  for (const eye of [[-3, .1, 5], [0, -.4, 7], [2.5, .6, 3]]) {
    const t = eye[2] / (eye[2] - spot[2]), at = eye.map((value, i) => value + (spot[i] - value) * t), seen = roomSeen(at, eye, box);
    assert.equal(seen.on, 'back');
    assert.ok(seen.hit.every((value, i) => Math.abs(value - spot[i]) < 1e-3), `from ${eye} the mark is seen at ${seen.hit.map(value => value.toFixed(2))}`);
    through.push(at[0]);
  }
  assert.ok(Math.max(...through) - Math.min(...through) > .2, 'the walker saw it through the same point of the glass: there was no depth');
});

test('rooms light up one at a time as the hour goes, and a room drawn lit is always lit', () => {
  const boxes = Array.from({ length: 200 }, (_, i) => boxOf(pane({ seed: i * 3.7 + 1 })));
  const litAt = share => boxes.filter(box => roomSeen([0, 0, 0], [0, 0, 6], box, { share }).lit).length;
  assert.equal(litAt(0), 0, 'by day no lamp is on');
  assert.equal(litAt(1), 200);
  const dusk = litAt(ROOMS_LIT.sunset), night = litAt(ROOMS_LIT.night);
  assert.ok(dusk > 30 && dusk < 90, `${dusk} of 200 rooms are lit at dusk`);
  assert.ok(night > 85 && night < 150, `${night} of 200 rooms are lit at night: a street where every window is lit is a stage set`);
  // A lamp that came on at dusk is still on at night.
  for (const box of boxes) if (roomSeen([0, 0, 0], [0, 0, 6], box, { share: .3 }).lit) assert.equal(roomSeen([0, 0, 0], [0, 0, 6], box, { share: .58 }).lit, true);
  assert.equal(roomSeen([0, 0, 0], [0, 0, 6], boxes[0], { share: 0, always: true }).lit, true);
});

test('a street takes a while to light up, and as long to go dark', () => {
  const rooms = createRooms();
  assert.equal(rooms.lit, 0);
  assert.equal(rooms.uniforms.uRooms.value.z, ROOM_GLOW);
  assert.ok(Math.abs(rooms.hour('night', 1, 12) - .04) < 1e-9);
  assert.equal(rooms.uniforms.uRooms.value.y, 12);
  for (let s = 0; s < 20; s += .1) rooms.hour('night', .1);
  assert.ok(Math.abs(rooms.lit - ROOMS_LIT.night) < 1e-9, 'it stops at the share the hour has');
  for (let s = 0; s < 5; s += .1) rooms.hour('day', .1);
  assert.ok(rooms.lit > .3 && rooms.lit < .45, 'the last lamps go out after sunrise, not at it');
  for (let s = 0; s < 20; s += .1) rooms.hour('day', .1);
  assert.equal(rooms.lit, 0);
  assert.equal(rooms.hour('an hour nobody named', 1), 0);
});

test('the room is written for both renderers, on top of whatever the glass already does', () => {
  const rooms = createRooms(), glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1319, roughness: .06, clearcoat: 1 });
  let earlier = 0;
  glass.onBeforeCompile = shader => { earlier++; shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n// earlier patch'); };
  assert.equal(rooms.dress(glass), true);
  assert.equal(rooms.dress(glass), true, 'dressing twice changes nothing');
  assert.equal(roomMaterial(new THREE.MeshBasicMaterial(), rooms), false);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  glass.onBeforeCompile(shader);
  assert.equal(earlier, 1); assert.match(shader.fragmentShader, /earlier patch/);
  assert.match(shader.vertexShader, /attribute vec4 roomBox;/);
  assert.match(shader.vertexShader, /vRoomEye = \( inverse\( modelMatrix \) \* vec4\( cameraPosition, 1\.0 \) \)\.xyz;/);
  // The room is painted once the glass has its own colour and glow, and before anything is lit.
  const at = shader.fragmentShader.indexOf('vec3 roomWay');
  assert.ok(at > shader.fragmentShader.indexOf('#include <emissivemap_fragment>') && at < shader.fragmentShader.indexOf('#include <lights_physical_fragment>'));
  assert.equal(shader.uniforms.uRooms, rooms.uniforms.uRooms);
  assert.match(glass.customProgramCacheKey(), /\|room$/);
  assert.ok(glass.colorNode && glass.emissiveNode);
  const plain = new THREE.MeshPhysicalMaterial(); rooms.dress(plain);
  assert.equal(drawnByNodes(plain), true);
  const root = new THREE.Group(); root.add(new THREE.Mesh(pane(), plain));
  assert.deepEqual(sceneNeedsWebGL(root), [], 'a house with rooms behind its windows is not sent back to GLSL');
});

test('every window of a scene shares one glass, lit or not, and each has its own room', () => {
  const rooms = createRooms(), joiner = architect({ rooms });
  const a = joiner.window({ width: 1, height: 1.3 }), b = joiner.window({ width: 1, height: 1.3 }), lit = joiner.window({ width: 1, height: 1.3, lit: 0xff8855 });
  const glassOf = unit => unit.getObjectByName('window_pane');
  assert.equal(glassOf(a).material, joiner.glass); assert.equal(glassOf(lit).material, joiner.glass);
  assert.notEqual(boxOf(glassOf(a).geometry)[2], boxOf(glassOf(b).geometry)[2], 'two windows asked for alike show the same room');
  assert.equal(glassOf(lit).geometry.getAttribute(ROOM_LIGHT).getW(0), 1);
  // The room is as wide as the clear opening, not the casing round it.
  assert.ok(Math.abs(boxOf(glassOf(a).geometry)[0] * 2 - a.userData.opening.clear.width) < 1e-6);
  // Without rooms, a window is what it was: dark glass, or a flat glow of its own.
  const old = architect(), dark = old.window({ width: 1, height: 1.3 }), glowing = old.window({ width: 1, height: 1.3, lit: true });
  assert.equal(glassOf(dark).geometry.getAttribute(ROOM), undefined);
  assert.notEqual(glassOf(glowing).material, old.glass);
  assert.ok(glassOf(glowing).material.emissiveIntensity > 1);
});
