import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { asksForSquare, naturalOutline, onShapedGround, shapeNatural } from '../src/components/gen3d/naturalOutline.js';
import { findPlainGround, openSeas, settlePonds, upgradeGround, upgradeWater } from '../src/components/gen3d/sceneUpgrade.js';
import { scatterCover } from '../src/components/gen3d/groundCover.js';
import { fitScanTexels } from '../src/components/gen3d/texelDensity.js';
import { rockMaker } from '../src/components/gen3d/rocks.js';
import { waterSurface, waterUniforms } from '../src/components/gen3d/water.js';

// Nobody asks for a square island or a square pond; a model draws them because a box and a plane are what it has.
// The engine gives natural land and natural water an outline of their own, and leaves alone what was built square,
// what stands on the land, and what a brief asked to be square.

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const laid = (geometry, material, name = '', at = [0, 0, 0]) => { const made = mesh(geometry, material, name, at); made.rotation.x = -Math.PI / 2; return made; };
const level = (...things) => { const root = new THREE.Group(); root.userData.worldScale = true; root.add(...things); root.updateWorldMatrix(true, true); return root; };
const grass = () => matte(0x4a7a3a), sand = () => matte(0xd9c28a), blue = (extra = {}) => matte(0x2a6f9f, extra);
const hut = (x, z, y = 0) => mesh(new THREE.BoxGeometry(6, 5, 6), matte(0xb0a090), 'hut', [x, y + 2.5, z]);
const scanned = async id => { const made = new THREE.MeshStandardMaterial({ map: new THREE.Texture() }); made.name = `scanned:${id}`; return made; };

// What a mesh covers seen from above: its triangles that face up at the height of its top, in the world.
function top(node) {
  node.updateWorldMatrix(true, false);
  const geometry = node.geometry, at = geometry.attributes.position, index = geometry.index, count = (index ? index.count : at.count) / 3;
  const box = new THREE.Box3().setFromBufferAttribute(at).applyMatrix4(node.matrixWorld), points = [];
  let area = 0, down = 0;
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i * 3 + k) : i * 3 + k).applyMatrix4(node.matrixWorld));
    if (Math.min(a.y, b.y, c.y) < box.max.y - 1e-3) continue;
    const facing = ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2;
    if (facing > 0) area += facing; else down -= facing;
    points.push(a, b, c);
  }
  return { area, down, box, points, reaches: (x, z, within = .05) => points.some(point => Math.hypot(point.x - x, point.z - z) <= within) };
}
// Whether a point in the world lies on shaped ground.
const stands = (node, x, z) => onShapedGround(node.geometry, new THREE.Vector3(x, 0, z).applyMatrix4(node.matrixWorld.clone().invert()));

test('an outline of its own stays inside the rectangle it was, and is the same every time', () => {
  const square = naturalOutline({ a: 50, b: 50, seed: 3 });
  assert.ok(square.points.length >= 48);
  for (const [x, y] of square.points) assert.ok(Math.abs(x) <= 50 + 1e-9 && Math.abs(y) <= 50 + 1e-9);
  // Anticlockwise, and a good deal less than the square: the corners are gone and the sides wander.
  let area = 0;
  square.points.forEach(([x, y], i) => { const [nx, ny] = square.points[(i + 1) % square.points.length]; area += (x * ny - nx * y) / 2; });
  assert.ok(area > 10000 * .6 && area < 10000 * .86, `it covers ${(area / 100).toFixed(0)}% of its square`);
  assert.equal(square.contains(49, 49), false, 'no corner');
  assert.equal(square.contains(0, 0), true);
  assert.deepEqual(square.clamp(3, -4), [3, -4], 'what is inside is left where it is');
  const [cx, cy] = square.clamp(49, 49);
  assert.ok(square.contains(cx * .999, cy * .999) && cx < 45 && cy < 45, 'a corner is drawn in along the line to the middle');
  // The sides do not run straight: the distance from the middle of a side to the outline changes along it.
  const side = square.points.filter(([x, y]) => y > 30 && Math.abs(x) < 25).map(([, y]) => y);
  assert.ok(Math.max(...side) - Math.min(...side) > 1.5, `the edge wanders ${(Math.max(...side) - Math.min(...side)).toFixed(1)} m along one side`);
  assert.deepEqual(naturalOutline({ a: 50, b: 50, seed: 3 }).points, square.points, 'the same seed draws the same shore');
  assert.notDeepEqual(naturalOutline({ a: 50, b: 50, seed: 4 }).points, square.points);
  // What must stay inside does, with room to stand, and only there is the edge pushed out.
  const kept = naturalOutline({ a: 50, b: 50, seed: 3, keep: [[47, 47, 1.5], [-49.5, 10, 1.5]] });
  assert.ok(kept.contains(47, 47) && kept.contains(-49.5, 10) && !kept.contains(-47, -47));
  // A long strip turned the other way round is still inside its rectangle, and a band keeps both its ends.
  const tall = naturalOutline({ a: 10, b: 40, seed: 9 });
  for (const [x, y] of tall.points) assert.ok(Math.abs(x) <= 10 + 1e-9 && Math.abs(y) <= 40 + 1e-9);
  const river = naturalOutline({ a: 4, b: 50, seed: 5, band: true, wander: .3 }), ys = river.points.map(point => point[1]), xs = river.points.map(point => Math.abs(point[0]));
  assert.ok(Math.max(...ys) > 49 && Math.min(...ys) < -49, 'a river runs the whole length it was drawn');
  assert.ok(Math.max(...xs) <= 4 + 1e-9 && Math.min(...xs) < 3.4, 'and its banks wander');
});

test('an island drawn as a box is not left a square, and nothing that stands on it is left over the edge', () => {
  const island = mesh(new THREE.BoxGeometry(100, 4, 100), grass(), 'island'), root = level(laid(new THREE.PlaneGeometry(300, 300), blue({ roughness: .2 }), 'sea'), island, hut(44, 44, 2));
  root.userData.entry = { x: -46, y: 3.7, z: 46 };
  assert.equal(upgradeWater(root), 1);
  assert.deepEqual(shapeNatural(root), { land: 1, water: 0 });
  const shape = top(island);
  assert.ok(shape.area < 10000 * .9 && shape.area > 10000 * .6, `the top covers ${(shape.area / 100).toFixed(0)}% of the square`);
  assert.equal(shape.down, 0, 'and all of it faces up');
  assert.ok(shape.box.min.x >= -50 - 1e-6 && shape.box.max.x <= 50 + 1e-6 && shape.box.min.z >= -50 - 1e-6 && shape.box.max.z <= 50 + 1e-6, 'inside the square it was drawn as');
  assert.ok(Math.abs(shape.box.max.y - 2) < 1e-6 && Math.abs(shape.box.min.y + 2) < 1e-6, 'as high and as deep as it was');
  // The corners nothing stands on are gone; the hut and the place the player starts keep their ground.
  assert.ok(!stands(island, 49, -49) && !stands(island, -49, -49), 'bare corners are drawn in');
  for (const [x, z] of [[41, 41], [47, 47], [41, 47], [47, 41]]) assert.ok(stands(island, x, z), `the hut stands on land at ${x}, ${z}`);
  assert.ok(stands(island, -46, 46), 'and so does whoever enters the level');
  // It is still the lawn of the level, takes its photographed grass at the size of a slab, and the sea around it opens.
  assert.deepEqual(findPlainGround(root).map(found => found.node.name), ['island']);
  assert.equal(openSeas(root), 1);
  const sea = root.getObjectByName('sea_surface'), bed = waterUniforms(sea.material);
  assert.ok(bed.uWaterBed.value.w > 0 && bed.uWaterShapes.value[0].z > 30 && bed.uWaterShapes.value[0].z < 50, 'sand still falls away from its shore, from inside the new edge');
});

test('shaped ground takes its photograph by the metre and grows nothing beyond its edge', async () => {
  const ground = mesh(new THREE.BoxGeometry(60, 2, 60), grass(), 'ground', [0, -1, 0]), root = level(ground, hut(0, 0));
  shapeNatural(root);
  assert.equal(await upgradeGround(root, { scanned }), 1);
  assert.equal(ground.userData.groundFrom, 'grass');
  assert.equal(ground.material.map.repeat.x, 1, 'laid as a slab is: one tile to the texel pass, not stretched over the whole');
  assert.equal(fitScanTexels(root), 1);
  const uv = ground.geometry.attributes.uv; let far = 0;
  for (let i = 0; i < uv.count; i++) far = Math.max(far, Math.abs(uv.getX(i)));
  assert.ok(far > 4, 'mapped by the metre: several tiles across');
  const cover = scatterCover(root, { make: rockMaker(async () => new THREE.MeshStandardMaterial()) });
  assert.ok(cover.tufts > 200, `${cover.tufts} tufts`);
  const tufts = root.getObjectByName('grass'), matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  for (let i = 0; i < tufts.count; i++) { tufts.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix).applyMatrix4(tufts.matrixWorld); assert.ok(stands(ground, at.x, at.z), `a tuft at ${at.x.toFixed(1)}, ${at.z.toFixed(1)} grows on the land`); }
});

test('what is built square, hemmed in or lying against something keeps its straight edge', () => {
  // A lawn with a kerb round it.
  const lawn = laid(new THREE.PlaneGeometry(20, 12), grass(), 'lawn', [0, .02, 0]);
  const kerbs = [[0, -6.1, 20.4, .2], [0, 6.1, 20.4, .2], [-10.1, 0, .2, 12], [10.1, 0, .2, 12]].map(([x, z, w, d]) => mesh(new THREE.BoxGeometry(w, .2, d), matte(0x999999), 'kerb', [x, .1, z]));
  const garden = level(mesh(new THREE.BoxGeometry(60, 1, 60), matte(0x8a8a8a), 'paving', [0, -.5, 0]), lawn, ...kerbs);
  assert.deepEqual(shapeNatural(garden), { land: 0, water: 0 });
  assert.equal(lawn.geometry.type, 'PlaneGeometry');
  // Two kinds of ground laid side by side keep the edge they share, and give up their outer corners.
  const turf = mesh(new THREE.BoxGeometry(50, 2, 100), grass(), 'turf', [-25, -1, 0]), beach = mesh(new THREE.BoxGeometry(50, 2, 100), sand(), 'beach', [25, -1, 0]), tiles = level(turf, beach);
  assert.deepEqual(shapeNatural(tiles), { land: 2, water: 0 });
  for (const z of [-48, -20, 0, 20, 48]) assert.ok(top(turf).reaches(0, z, 1.6) && top(beach).reaches(0, z, 1.6), `no gap between them at z = ${z}`);
  assert.ok(!stands(turf, -49, 49) && !stands(beach, 49, 49));
  // A pool, a canal and a moat are built.
  const pool = waterSurface(new THREE.PlaneGeometry(11, 5), { color: 0x2a8fd0 }), canal = waterSurface(new THREE.PlaneGeometry(6, 60), { color: 0x2a5f6f });
  pool.name = 'pool_water'; pool.rotation.x = -Math.PI / 2; pool.position.set(0, .05, 0); canal.name = 'canal'; canal.rotation.x = -Math.PI / 2; canal.position.set(20, .05, 0);
  const built = level(mesh(new THREE.BoxGeometry(80, 1, 80), matte(0x8a8a8a), 'paving', [0, -.5, 0]), pool, canal);
  assert.deepEqual(shapeNatural(built), { land: 0, water: 0 });
  // Paving, a court and a floor are not natural ground, whatever shape they have.
  const court = level(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x8a8a8a), 'plaza', [0, -.5, 0]), mesh(new THREE.BoxGeometry(24, .05, 11), matte(0x3f8f4f), 'tennis_court', [0, .03, 0]));
  assert.deepEqual(shapeNatural(court), { land: 0, water: 0 });
});

test('a lawn laid on an island stays on the island', () => {
  const lawn = laid(new THREE.PlaneGeometry(56, 56), grass(), 'lawn', [0, 1.02, 0]);
  const root = level(mesh(new THREE.CylinderGeometry(30, 30, 7, 48), matte(0x6b5a3a), 'island', [0, -2.5, 0]), lawn);
  assert.deepEqual(shapeNatural(root), { land: 1, water: 0 });
  const shape = top(lawn);
  assert.ok(shape.points.every(point => Math.hypot(point.x, point.z) <= 30), `it reaches ${Math.max(...shape.points.map(point => Math.hypot(point.x, point.z))).toFixed(1)} m of the island's 30`);
  assert.ok(shape.area > 1500, 'and still covers most of it');
});

test('a pond and a river drawn as rectangles get banks of their own', () => {
  const pond = laid(new THREE.PlaneGeometry(14, 14), blue(), 'pond', [20, .03, 20]), river = mesh(new THREE.BoxGeometry(8, .1, 100), blue(), 'river', [-20, .05, 0]);
  const ground = mesh(new THREE.BoxGeometry(100, 2, 100), grass(), 'ground', [0, -1, 0]), root = level(ground, pond, river, hut(35, -35));
  assert.equal(upgradeWater(root), 2);
  assert.deepEqual(shapeNatural(root), { land: 1, water: 2 });
  const lake = top(root.getObjectByName('pond_surface')), stream = top(root.getObjectByName('river_surface'));
  assert.ok(lake.area < 196 * .9 && lake.area > 196 * .5, `the pond covers ${(lake.area / 1.96).toFixed(0)}% of its square`);
  assert.ok(!lake.reaches(27, 27, .8) && !lake.reaches(13, 13, .8), 'and has no corners');
  // The river still runs from one edge of the level to the other, between banks that wander, on ground that was kept under it.
  assert.ok(stream.box.max.z > 49 && stream.box.min.z < -49);
  assert.ok(stream.area < 800 * .97);
  for (const z of [-49, 49]) assert.ok(stands(ground, -20, z), 'the land is not drawn back from under the mouth of the river');
  // Both are still ponds to the pass that digs them a bed.
  assert.equal(settlePonds(root), 2);
});

test('a sea that stops where the land starts is laid on under it, so the shore can wander and the sea can open', () => {
  const sea = waterSurface(new THREE.PlaneGeometry(200, 100), { color: 0x1e6fb0 }); sea.name = 'sea'; sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0, 50);
  const beach = mesh(new THREE.BoxGeometry(200, 3, 100), sand(), 'beach', [0, 0, -50]), root = level(sea, beach, hut(0, -60, 1.5));
  assert.deepEqual(shapeNatural(root), { land: 1, water: 0 });
  const water = new THREE.Box3().setFromBufferAttribute(sea.geometry.attributes.position).applyMatrix4(sea.matrixWorld);
  assert.ok(water.min.z <= -99.9 && water.max.z >= 99.9 && Math.abs(water.max.y) < 1e-6, 'one sheet under land and sea alike, at the level of the sea');
  // The waterline is no longer the straight side of a box.
  const shore = top(beach).points.filter(point => point.z > -30).map(point => point.z);
  assert.ok(Math.max(...shore) - Math.min(...shore) > 2 && Math.max(...shore) <= 1e-6);
  assert.equal(openSeas(root), 1);
});

test('terrain with hills is drawn in from its corners and keeps its hills', () => {
  const geometry = new THREE.PlaneGeometry(120, 120, 60, 60).rotateX(-Math.PI / 2), at = geometry.attributes.position;
  for (let i = 0; i < at.count; i++) at.setY(i, Math.sin(at.getX(i) / 9) * 1.2 + Math.cos(at.getZ(i) / 7));
  geometry.computeVertexNormals();
  const terrain = mesh(geometry, grass(), 'terrain'), before = new THREE.Box3().setFromBufferAttribute(at), root = level(terrain, hut(0, 0, 1));
  assert.deepEqual(shapeNatural(root), { land: 1, water: 0 });
  const after = new THREE.Box3().setFromBufferAttribute(terrain.geometry.attributes.position);
  assert.equal(terrain.geometry.attributes.position.count, at.count, 'the same sheet');
  assert.ok(Math.abs(after.max.y - before.max.y) < 1e-6 && Math.abs(after.min.y - before.min.y) < 1e-6, 'with the hills it had');
  assert.ok(!stands(terrain, 59, 59) && stands(terrain, 0, 0));
  const moved = terrain.geometry.attributes.position; let corner = 0;
  for (let i = 0; i < moved.count; i++) corner = Math.max(corner, Math.min(Math.abs(moved.getX(i)), Math.abs(moved.getZ(i))));
  assert.ok(corner < 55, `no vertex is left in a corner: the furthest in both directions is ${corner.toFixed(1)} m out`);
  // Shaping it again changes nothing: a rebuilt scene is not eaten away a little more each time.
  assert.deepEqual(shapeNatural(root), { land: 0, water: 0 });
});

test('a turned, stretched slab is shaped in its own axes, and a second look gives the same shore', () => {
  const make = () => { const land = mesh(new THREE.BoxGeometry(1, 1, 1), grass(), 'ground', [10, -1, 5]); land.scale.set(80, 2, 50); land.rotation.y = .5; return land; };
  const one = make(), two = make();
  assert.deepEqual(shapeNatural(level(one, hut(10, 5))), { land: 1, water: 0 });
  assert.deepEqual(shapeNatural(level(two, hut(10, 5))), { land: 1, water: 0 });
  assert.deepEqual([...one.geometry.attributes.position.array], [...two.geometry.attributes.position.array], 'a scene built again has the same outline');
  const shape = top(one);
  assert.ok(shape.area < 4000 * .9 && shape.area > 4000 * .6 && shape.down === 0);
  // Inside the slab it was: no point further from its middle than its corners were, along its own axes.
  const axis = new THREE.Vector3(Math.cos(.5), 0, -Math.sin(.5)), side = new THREE.Vector3(Math.sin(.5), 0, Math.cos(.5)), middle = new THREE.Vector3(10, 0, 5);
  for (const point of shape.points) { const d = point.clone().sub(middle); assert.ok(Math.abs(d.dot(axis)) <= 40 + 1e-4 && Math.abs(d.dot(side)) <= 25 + 1e-4); }
});

test('a brief that asks for a square gets its square', () => {
  for (const brief of ['A square island with a lighthouse', 'a perfectly square pond', 'An island shaped like a square', 'Une île carrée', 'un lac rectangulaire', 'A chessboard garden', 'A football pitch at dusk', 'A world of tiles', 'voxel island'])
    assert.equal(asksForSquare(brief), true, brief);
  // A square that people meet in is not a shape asked of the land.
  for (const brief of ['An island with a park and a jetty', 'A market square with a fountain', 'A town square by a lake', 'A village square with a pond', 'The old square near the sea', 'A village by a lake', 'Trafalgar Square at night', 'Un village au bord de la mer', ''])
    assert.equal(asksForSquare(brief), false, brief);
});
