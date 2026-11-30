// What a level's surfaces mirror, and when it is taken again (gen3d/reflections.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LOOKUP, OPEN, buried, createReflections, floorUnder, probeDue, reflectMaterial, reflects, roomAround, roomBetween, sameRoom } from '../src/components/gen3d/reflections.js';
import { createShade, shadeBox, shadeCasters } from '../src/components/gen3d/shade.js';
import { drawnByNodes, sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, ...options });
const box = (w, h, d, x, y, z, material = lit()) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.position.set(x, y, z); return mesh; };
// The grid a level's shade is measured into, which is where its rooms are read from.
const grid = (...parts) => {
  const root = new THREE.Group(); for (const part of parts) root.add(part); root.updateMatrixWorld(true);
  const shade = createShade(), casters = shadeCasters(root), bounds = new THREE.Box3();
  for (const [mesh] of casters) bounds.expandByObject(mesh);
  shade.measure(casters, shadeBox(bounds, {}), {});
  return shade.grid;
};
// A hall 16 m long, 5 high and 10 deep, shut on every side.
const hall = () => grid(box(16, .2, 10, 0, -.1, 0), box(16, .2, 10, 0, 5.1, 0), box(16, 5, .2, 0, 2.5, -5.1), box(16, 5, .2, 0, 2.5, 5.1), box(.2, 5, 10, -8.1, 2.5, 0), box(.2, 5, 10, 8.1, 2.5, 0));
// A street 8 m wide between two rows of houses 9 m high, running 80 m north to south on open ground.
const street = () => grid(box(120, 2, 120, 0, -1, 0), box(20, 9, 80, -14, 4.5, 0), box(20, 9, 80, 14, 4.5, 0));
const near = (a, b, slack) => Math.abs(a - b) <= slack;

test('a room is read as its walls, floor and ceiling, wherever in it the viewer stands', () => {
  const cells = hall();
  for (const place of [[-5, 1.7, 2], [6, 1.7, 3], [0, 2.5, 0]]) {
    const room = roomAround(cells, place);
    // A lamp mirrored in a polished floor stays under the lamp only if the walls are where they are: within a cell.
    assert.deepEqual(room.open, [false, false, false, false, false, false]);
    assert.ok(near(room.min[0], -8, .6) && near(room.max[0], 8, .6), `east and west walls at ${room.min[0].toFixed(2)} and ${room.max[0].toFixed(2)}`);
    assert.ok(near(room.min[2], -5, .6) && near(room.max[2], 5, .6), `north and south walls at ${room.min[2].toFixed(2)} and ${room.max[2].toFixed(2)}`);
    assert.ok(near(room.min[1], 0, .4) && near(room.max[1], 5, .4), `floor and ceiling at ${room.min[1].toFixed(2)} and ${room.max[1].toFixed(2)}`);
    assert.equal(buried(room), false);
  }
});

test('a street is shut by its houses and its road, and open to the sky and along its length', () => {
  const room = roomAround(street(), [0, 1.7, 5]);
  assert.equal(room.open[0], false); assert.equal(room.open[1], false);
  assert.ok(near(room.min[0], -4, 2) && near(room.max[0], 4, 2), `the houses stand at ${room.min[0].toFixed(1)} and ${room.max[0].toFixed(1)}`);
  assert.equal(room.open[2], false, 'the road is under it');
  assert.equal(room.open[3], true, 'the sky is over it');
  // An open side is far, not endless: a picture bent to it is all but unbent, and the bend eases as a wall falls away.
  assert.equal(room.max[1], 1.7 + OPEN);
  assert.ok(Number.isFinite(room.min[2]) && Number.isFinite(room.max[2]));
});

test('the floor the viewer stands on is taken exactly where it is known', () => {
  // The grid knows a floor to a cell. It is the floor that mirrors most, and a road that lay outside its own room would
  // lose the bend: the height found under the viewer replaces the grid's.
  const room = roomAround(street(), [0, 1.7, 5], { floor: 0 });
  assert.equal(room.min[1], 0); assert.equal(room.open[2], false);
  assert.ok(near(floorUnder(hall(), [2, 1.7, 1]), 0, .4));
});

test('a place outside what was measured is open on every side', () => {
  const room = roomAround(hall(), [60, 40, 60], { floor: 0 });
  assert.deepEqual(room.open, [true, true, false, true, true, true]);
  assert.equal(room.min[1], 0);
  // With nothing measured at all, the same.
  assert.deepEqual(roomAround(null, [0, 2, 0]).open, [true, true, true, true, true, true]);
});

test('a doorway does not open a wall, and a post does not make one', () => {
  // The east wall has a doorway 1.2 m wide; a lamp post stands 3 m from the viewer.
  const cells = grid(box(16, .2, 10, 0, -.1, 0), box(16, .2, 10, 0, 5.1, 0), box(16, 5, .2, 0, 2.5, -5.1), box(16, 5, .2, 0, 2.5, 5.1), box(.2, 5, 10, -8.1, 2.5, 0),
    box(.2, 5, 4.4, 8.1, 2.5, -2.8), box(.2, 5, 4.4, 8.1, 2.5, 2.8), box(.2, 2.6, 1.2, 8.1, 3.7, 0), box(.12, 4, .12, 3, 2, 0));
  const room = roomAround(cells, [0, 1.7, 0]);
  assert.equal(room.open[1], false, 'the wall with the doorway is still a wall');
  assert.ok(room.max[0] > 7, `the post was taken for a wall at ${room.max[0].toFixed(2)}`);
});

test('the inside of a rock is no room', () => {
  // A camera turned about a level by hand passes through things. A capture taken in there would light the level black.
  const cells = grid(box(60, 2, 60, 0, -1, 0), box(6, 6, 6, 0, 3, 0));
  assert.equal(buried(roomAround(cells, [0, 3, 0])), true);
  assert.equal(buried(roomAround(cells, [12, 1.7, 0])), false);
  assert.equal(buried(roomAround(hall(), [0, 1.7, 0])), false, 'a sealed hall is a room: its walls face whoever stands in it');
});

test('a capture is kept while the viewer stays in its room, and taken again in the next', () => {
  const cells = hall(), at = [-5, 1.7, 2], held = { at, room: roomAround(cells, at) };
  const due = (place, room, since = 5) => probeDue(held, place, room, { since });
  assert.equal(probeDue(null, at, held.room), true, 'a level with no capture yet is due one');
  // Bent to the room, the picture is right from anywhere in it: a few steps change nothing worth a capture.
  assert.equal(due([-3, 1.7, 1], roomAround(cells, [-3, 1.7, 1])), false);
  // Across the hall, what the box does not hold (whatever stands in the room) has shifted: taken again.
  assert.equal(due([6, 1.7, 3], roomAround(cells, [6, 1.7, 3])), true);
  // Through a door into another room, it is wrong at once.
  const next = { min: [8.2, 0, -3], max: [14, 3, 3], open: [false, false, false, false, false, false], back: 0 };
  assert.equal(sameRoom(held.room, next), false);
  assert.equal(due([9.5, 1.7, 0], next), true);
  // And never twice in a breath: a capture costs six pictures of the level.
  assert.equal(due([9.5, 1.7, 0], next, .3), false);
});

test('high over a level the picture is left alone for longer', () => {
  const ground = { min: [-OPEN, 0, -OPEN], max: [OPEN, 200 + OPEN, OPEN], open: [true, true, false, true, true, true], back: 0 };
  const held = { at: [0, 200, 0], room: ground };
  // From 200 m up, 30 m to one side shows the same roofs and the same sky.
  assert.equal(probeDue(held, [30, 200, 0], ground, { since: 5 }), false);
  assert.equal(probeDue(held, [90, 200, 0], ground, { since: 5 }), true);
  // On the ground the same 30 m is another place.
  const low = { at: [0, 1.7, 0], room: { ...ground, max: [OPEN, 1.7 + OPEN, OPEN] } };
  assert.equal(probeDue(low, [30, 1.7, 0], low.room, { since: 5 }), true);
});

test('one picture gives way to the next without the room jumping', () => {
  const from = { at: [0, 1.7, 0], room: { min: [-4, 0, -5], max: [4, 3, 5], open: [false, false, false, false, false, false] } };
  const to = { at: [10, 1.7, 0], room: { min: [6, 0, -5], max: [14, 3 + OPEN, 5], open: [false, false, false, true, false, false] } };
  assert.deepEqual(roomBetween(from, to, 1), { at: to.at, room: to.room });
  const half = roomBetween(from, to, .5);
  assert.deepEqual(half.at, [5, 1.7, 0]);
  // The ceiling that opens to the sky rises as it goes, by nearness: half way it is a few metres up, not two hundred.
  assert.ok(half.room.max[1] > 3 && half.room.max[1] < 12, `the ceiling half way is at ${half.room.max[1].toFixed(1)}`);
  assert.ok(half.room.min[0] < half.at[0] && half.room.max[0] > half.at[0]);
  // With nothing before it, the new picture is simply there.
  assert.deepEqual(roomBetween(null, to, .2).at, to.at);
});

test('surfaces that mirror the scene are bent to the room; those with a picture of their own are left', () => {
  assert.equal(reflects(lit()), true);
  assert.equal(reflects(new THREE.MeshPhysicalMaterial({ transmission: 1, transparent: true })), true, 'window glass mirrors the street');
  assert.equal(reflects(new THREE.MeshBasicMaterial()), false);
  assert.equal(reflects(lit({ envMap: new THREE.Texture() })), false);
  const kept = lit(); kept.userData.reflections = false;
  assert.equal(reflects(kept), false);
});

test('the bend is written for both renderers, on top of whatever a material already does', () => {
  // three looks a mirrored ray up in one line of one chunk. If an upgrade moves it, reflections go back to sliding
  // over the floor and nothing else says so.
  assert.ok(LOOKUP, 'three no longer turns the mirrored ray to world space where it did');
  assert.match(LOOKUP, /reflectVec = probeLook\( inverseTransformDirection\( reflectVec, viewMatrix \) \);/);
  const holder = { uniforms: { uProbeAt: { value: new THREE.Vector3() }, uProbeMin: { value: new THREE.Vector3() }, uProbeMax: { value: new THREE.Vector3() }, uProbeLook: { value: new THREE.Vector4() } }, texture: Object.assign(new THREE.Texture(), { isPMREMTexture: true }) };
  const material = lit(); let earlier = 0;
  material.onBeforeCompile = shader => { earlier++; shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n// earlier patch'); };
  assert.equal(reflectMaterial(material, holder), true);
  assert.equal(reflectMaterial(material, holder), true, 'dressing twice changes nothing');
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.equal(earlier, 1);
  assert.match(shader.fragmentShader, /earlier patch/);
  assert.match(shader.fragmentShader, /vec3 probeLook\( vec3 look \)/);
  assert.equal(shader.fragmentShader.includes('#include <envmap_physical_pars_fragment>'), false);
  assert.equal(shader.uniforms.uProbeMin, holder.uniforms.uProbeMin);
  assert.match(material.customProgramCacheKey(), /\|probe$/);
  // The node renderer draws the same from the environment node hung on the material: a scene dressed this way is not
  // sent back to GLSL. (The patch under it had no nodes, so that one material still is.)
  assert.ok(material.envNode);
  const plain = lit(); reflectMaterial(plain, holder);
  assert.equal(drawnByNodes(plain), true);
  const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.BoxGeometry(), plain));
  assert.deepEqual(sceneNeedsWebGL(root), []);
});

// A renderer that only notes what it is asked to draw, and a prefilter that hands back a picture laid out as three's is.
const noting = () => {
  let target = null, face = 0;
  return {
    drawn: [], coordinateSystem: THREE.WebGLCoordinateSystem, autoClear: false,
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => 0,
    setRenderTarget(to, at = 0) { target = to; face = at; },
    render(scene, camera) { this.drawn.push({ target, face, camera }); },
  };
};
const prefilters = () => ({ made: 0, fromCubemap(cube, into) { this.made++; return into || new THREE.WebGLRenderTarget(768, 1024); }, dispose() {} });

test('every face of every capture is drawn through one camera, so what the first has the renderer build the rest find built', () => {
  // The node renderer files the shader it builds for a surface under the camera that drew it, at a few hundredths of
  // a second for each kind of surface. Six cameras for six faces, or a camera of its own for the first capture, had a level built again
  // face by face while someone was already walking through it.
  const renderer = noting(), prefilter = prefilters(), mirror = createReflections({ renderer, pmrem: () => prefilter });
  const eyes = new Set(), faces = [], looks = new Set(), from = [];
  const draw = (eye, target, face) => {
    assert.equal(target.isWebGLCubeRenderTarget, true);
    assert.equal(renderer.autoClear, true, 'a face would be drawn over what the last capture left in it');
    eyes.add(eye); faces.push(face); from.push(eye.position.toArray());
    looks.add(eye.getWorldDirection(new THREE.Vector3()).toArray().map(Math.round).join());
  };
  const hall = { min: [-8, 0, -5], max: [8, 5, 5], open: [false, false, false, false, false, false] };
  assert.equal(mirror.held, null);
  // The capture a level is first lit by is waited for: taken whole and shown at once, bent to its room.
  assert.equal(mirror.capture([4, 1.7, -2], hall, draw), true);
  assert.deepEqual(faces, [0, 1, 2, 3, 4, 5]);
  assert.equal(looks.size, 6, 'the six faces look six ways');
  for (const at of from) assert.deepEqual(at, [4, 1.7, -2]);
  assert.deepEqual(mirror.held, { at: [4, 1.7, -2], room: hall });
  assert.equal(mirror.since, 0);
  assert.equal(mirror.uniforms.uProbeLook.value.x, 1);
  assert.deepEqual(mirror.uniforms.uProbeAt.value.toArray(), [4, 1.7, -2]);
  assert.deepEqual(mirror.uniforms.uProbeMax.value.toArray(), [8, 5, 5]);
  assert.equal(mirror.taking || mirror.fading, false, 'nothing is left to fade in: it is what is shown');
  // The renderer is handed back as it was found.
  assert.equal(renderer.getRenderTarget(), null); assert.equal(renderer.autoClear, false);
  // The next is taken as the viewer walks, a face a frame, and fades in. It is drawn by the same camera.
  const next = { min: [8, 0, -5], max: [20, 5, 5], open: hall.open };
  assert.equal(mirror.begin([12, 1.7, 0], next, draw), true);
  for (let frame = 0; frame < 6; frame++) mirror.step(1 / 60);
  assert.deepEqual(faces.slice(6), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(from[11], [12, 1.7, 0]);
  assert.equal(eyes.size, 1, 'a second camera drew a face: every surface it sees is built again');
  assert.deepEqual(mirror.held.at, [4, 1.7, -2], 'the room does not jump before the new picture has come in');
  for (let frame = 0; frame < 600 && (mirror.taking || mirror.fading); frame++) mirror.step(1 / 60);
  assert.deepEqual(mirror.held, { at: [12, 1.7, 0], room: next });
  // One working picture is prefiltered into, capture after capture.
  assert.equal(prefilter.made, 2);
  mirror.dispose();
});
