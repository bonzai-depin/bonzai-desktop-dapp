import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CLIFF_FROM, landHeight, shapeTerrain, slabOf, terrainOf, terrainUnder } from '../src/components/gen3d/terrain.js';
import { waterSurface, waterSwell, waterUniforms } from '../src/components/gen3d/water.js';

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const ground = (geometry, kind, name = 'ground', at = [0, 0, 0]) => { const made = mesh(geometry, matte(0x4a7a3a), name, at); made.userData.groundFrom = kind; return made; };
// Every point of a mesh in the world, with the way its surface faces there.
const points = node => {
  node.updateWorldMatrix(true, false);
  const at = node.geometry.attributes.position, normal = node.geometry.attributes.normal, out = [];
  for (let i = 0; i < at.count; i++) out.push({ p: new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld), n: new THREE.Vector3().fromBufferAttribute(normal, i).transformDirection(node.matrixWorld) });
  return out;
};

test('open ground rolls, and is level wherever something is built on it', () => {
  const root = new THREE.Group(), meadow = ground(new THREE.BoxGeometry(120, 2, 120), 'grass', 'meadow', [0, -1, 0]);
  const hut = mesh(new THREE.BoxGeometry(8, 4, 6), matte(0xb9a58a), 'hut', [30, 2, 30]);
  root.add(meadow, hut); root.userData.entry = { x: -40, y: 1.7, z: -40 };
  const before = meadow.geometry;
  assert.deepEqual(shapeTerrain(root), { land: 1, cliffs: 0, moved: 0, scree: 0 });
  assert.notEqual(meadow.geometry, before, 'the same mesh, made again as land');
  assert.equal(meadow.geometry.userData.landform, 'grass');
  const land = terrainOf(meadow), all = points(meadow), top = all.filter(({ p, n }) => n.y > .5 && p.y > -1.4);
  const heights = top.map(({ p }) => p.y), low = Math.min(...heights), high = Math.max(...heights);
  assert.ok(high - low > 1.2, `a meadow 120 m across is not a table: it rises and falls by ${(high - low).toFixed(2)} m`);
  assert.ok(top.length > 5000, `cut finely enough to carry it: ${top.length} points`);
  // Under the hut, and a stride around it, the ground is where it was drawn; so it is where the level is entered.
  for (const { p } of top) {
    if (Math.abs(p.x - 30) <= 4.3 && Math.abs(p.z - 30) <= 3.3) assert.ok(Math.abs(p.y) < 1e-6, `level under the hut, not ${p.y} at ${p.x}, ${p.z}`);
    if (Math.hypot(p.x + 40, p.z + 40) <= 1) assert.ok(Math.abs(p.y) < 1e-6, 'level where the player starts');
  }
  assert.ok(Math.abs(land.height(30, 30)) < 1e-6 && Math.abs(land.height(-40, -40)) < 1e-6);
  // The land a point is asked for is the land that was made: a tree planted by it stands on the mesh.
  const ray = new THREE.Raycaster(new THREE.Vector3(-17.3, 50, 22.9), new THREE.Vector3(0, -1, 0)), hit = ray.intersectObject(meadow)[0];
  assert.ok(Math.abs(hit.point.y - land.height(-17.3, 22.9)) < 1e-4, `the mesh is at ${hit.point.y}, the land is said to be at ${land.height(-17.3, 22.9)}`);
  assert.equal(land.height(200, 0), null, 'and none is claimed beyond its edge');
  // It stays within the box it was drawn as, and keeps a side and an underside.
  meadow.geometry.computeBoundingBox();
  const box = meadow.geometry.boundingBox;
  assert.ok(box.min.x >= -60.001 && box.max.x <= 60.001 && box.min.z >= -60.001 && box.max.z <= 60.001);
  assert.ok(box.min.y <= -1 && all.some(({ n }) => n.y < -.9), 'closed underneath');
  assert.equal(hut.position.y, 2, 'what is built stays where it was built');
});

test('trees, rocks and small things ride the land they stand on', () => {
  const root = new THREE.Group(), meadow = ground(new THREE.BoxGeometry(160, 2, 160), 'grass', 'meadow', [0, -1, 0]);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.2, .3, 4), matte(0x6b4a2a), 40), crowns = new THREE.InstancedMesh(new THREE.SphereGeometry(1.6), matte(0x3a6a2a), 40), place = new THREE.Matrix4();
  trunks.name = 'tree_trunks'; crowns.name = 'tree_crowns';
  const spots = [];
  for (let i = 0; i < 40; i++) { const x = -70 + (i % 8) * 19.5, z = -60 + Math.floor(i / 8) * 28; spots.push([x, z]); trunks.setMatrixAt(i, place.makeTranslation(x, 0, z)); crowns.setMatrixAt(i, place.makeTranslation(x, 0, z)); }
  // A well of three parts that touch, and a fence too long to ride.
  const well = new THREE.Group(); well.name = 'well'; well.position.set(11, 0, -33);
  well.add(mesh(new THREE.CylinderGeometry(1, 1, 1, 16), matte(0x888888), 'wall', [0, .5, 0]), mesh(new THREE.BoxGeometry(.2, 2, .2), matte(0x6b4a2a), 'post', [.9, 2, 0]), mesh(new THREE.BoxGeometry(2.2, .2, 1), matte(0x6b4a2a), 'roof', [0, 3.1, 0]));
  const fence = mesh(new THREE.BoxGeometry(30, 1.2, .2), matte(0x6b4a2a), 'fence', [-20, .6, 47]);
  root.add(meadow, trunks, crowns, well, fence);
  const done = shapeTerrain(root), land = terrainOf(meadow), at = new THREE.Vector3();
  assert.ok(done.moved >= 3, JSON.stringify(done));
  let moved = 0;
  spots.forEach(([x, z], i) => {
    for (const lot of [trunks, crowns]) { lot.getMatrixAt(i, place); at.setFromMatrixPosition(place); assert.ok(Math.abs(at.y - land.height(x, z)) < 1e-4, `${lot.name} ${i} stands on the land at ${land.height(x, z)}, not at ${at.y}`); }
    if (Math.abs(at.y) > .05) moved++;
  });
  assert.ok(moved > 20, `most of them on ground that has moved: ${moved}`);
  // The well went up or down as one thing, by what the land did under its middle.
  const rise = land.height(11, -33);
  assert.ok(Math.abs(rise) > .01 && Math.abs(well.children[0].getWorldPosition(at).y - .5 - rise) < 1e-6 && Math.abs(well.children[2].getWorldPosition(at).y - 3.1 - rise) < 1e-6, `the well rides by ${rise}`);
  // Under the well the land is level, at the height it carried the well to.
  for (const [dx, dz] of [[.8, 0], [-.7, .5], [0, -.9]]) assert.ok(Math.abs(land.height(11 + dx, -33 + dz) - rise) < .03, `the well stands on level ground: ${land.height(11 + dx, -33 + dz)} against ${rise}`);
  // The fence is a built thing: it stays, and the ground along it is level.
  assert.equal(fence.position.y, .6);
  for (const x of [-34, -20, -6]) assert.ok(Math.abs(land.height(x, 47)) < .03, `level along the fence: ${land.height(x, 47)}`);
});

test('a high slab stands on a rock face, a low one falls away as a bank, and neither leaves the box it was', () => {
  const root = new THREE.Group(), plateau = ground(new THREE.BoxGeometry(60, 9, 40), 'grass', 'plateau', [0, 4.5, 0]), lawn = ground(new THREE.BoxGeometry(40, 1, 40), 'grass', 'lawn', [80, -.5, 0]);
  root.add(plateau, lawn);
  assert.deepEqual(shapeTerrain(root), { land: 2, cliffs: 1, moved: 0, scree: 0 });
  assert.ok(9 >= CLIFF_FROM);
  const cliff = plateau.getObjectByName('plateau_cliff');
  assert.ok(cliff?.userData.engineBuilt && cliff.parent === plateau && !lawn.children.length);
  const face = points(cliff);
  for (const { p } of face) assert.ok(Math.abs(p.x) <= 30.001 && Math.abs(p.z) <= 20.001, `the face stays inside the box: ${p.x}, ${p.z}`);
  assert.ok(Math.min(...face.map(({ p }) => p.y)) < 0 && Math.max(...face.map(({ p }) => p.y)) > 8, 'from the turf to below its foot');
  // Rock, not a wall: no two courses of it stand in one plane.
  const front = face.filter(({ p }) => p.z > 15 && Math.abs(p.x) < 25 && p.y > 1 && p.y < 8).map(({ p }) => p.z);
  assert.ok(Math.max(...front) - Math.min(...front) > .35, `its beds and joints stand ${(Math.max(...front) - Math.min(...front)).toFixed(2)} m apart`);
  assert.ok(face.filter(({ n }) => n.y < .5).length > face.length * .8, 'and it stands');
  for (const { p } of points(lawn)) assert.ok(Math.abs(p.x - 80) <= 20.001 && Math.abs(p.z) <= 20.001);
});

test('grounds that lie against each other meet, and a lawn laid on an island follows the island', () => {
  const root = new THREE.Group(), meadow = ground(new THREE.BoxGeometry(80, 2, 80), 'grass', 'meadow', [-40, -1, 0]), beach = ground(new THREE.BoxGeometry(80, 2, 80), 'sand', 'beach', [40, -1, 0]);
  const lawn = ground(new THREE.BoxGeometry(30, .1, 30), 'grass', 'lawn', [-40, .05, 0]);
  root.add(meadow, beach, lawn);
  shapeTerrain(root);
  const a = terrainOf(meadow), b = terrainOf(beach), over = terrainOf(lawn);
  for (let z = -38; z <= 38; z += 4) assert.ok(Math.abs(a.height(-.001, z) - b.height(.001, z)) < .01, `no step where the grass meets the sand at ${z}: ${a.height(-.001, z)} and ${b.height(.001, z)}`);
  // Further in, sand lies in dunes and grass does not: the two are not the same land.
  let apart = 0;
  for (let z = -30; z <= 30; z += 6) apart = Math.max(apart, Math.abs(a.height(-30, z) - b.height(30, z)));
  assert.ok(apart > .2);
  for (const [x, z] of [[-40, 0], [-50, 9], [-31, -11], [-27, 13]]) assert.ok(Math.abs(over.height(x, z) - a.height(x, z) - .1) < .06, `the lawn lies on the meadow, a hand above it, wherever the meadow goes: ${over.height(x, z) - a.height(x, z)}`);
  // Asked what is underfoot, the scene answers with the ground nearest the level one stands at.
  const under = terrainUnder(root);
  assert.ok(Math.abs(under(-40, 0) - over.height(-40, 0)) < 1e-9 && Math.abs(under(30, 30) - b.height(30, 30)) < 1e-9 && under(0, 500) === null);
  assert.equal(terrainUnder(new THREE.Group()), null);
});

test('land never sinks into the water it stands in, and goes down to it at its shore', () => {
  const root = new THREE.Group(), island = ground(new THREE.CylinderGeometry(50, 54, 3, 64), 'grass', 'island', [0, -.5, 0]);
  const sea = waterSurface(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2)); sea.position.y = .2;
  root.add(island, sea);
  shapeTerrain(root);
  const all = points(island), top = all.filter(({ p, n }) => n.y > .6), inland = top.filter(({ p }) => Math.hypot(p.x, p.z) < 45);
  assert.ok(inland.length > 3000 && Math.min(...inland.map(({ p }) => p.y)) > .3, `the lowest hollow is at ${Math.min(...inland.map(({ p }) => p.y))}, the sea at 0.2`);
  assert.ok(Math.max(...inland.map(({ p }) => p.y)) > 1.5, 'and it still rises');
  // No kerb of turf stands over the water: the land comes down to it and goes under by a hand.
  const land = terrainOf(island);
  for (let turn = 0; turn < 6; turn++) {
    const at = (r) => land.height(Math.cos(turn) * r, Math.sin(turn) * r);
    assert.ok(Math.abs(at(49.6) - .2) < .15, `at the water's edge the land is at the water: ${at(49.6)}`);
    assert.ok(at(48.2) < at(46.2) + .02, 'and it slopes down to it');
  }
  // Its side comes out to where the foot of the drum was, as a bank of its own ground.
  assert.ok(Math.max(...all.map(({ p }) => Math.hypot(p.x, p.z))) <= 54.001 && !island.children.length);
});

test('a path is trodden into the land and nothing pits it', () => {
  const field = () => ground(new THREE.BoxGeometry(140, 2, 140), 'earth', 'meadow', [0, -1, 0]);
  const root = new THREE.Group(), meadow = field(), path = mesh(new THREE.BoxGeometry(3, .04, 120), matte(0x9a7a55), 'path', [-35, .02, 0]);
  root.add(meadow, path);
  shapeTerrain(root, { paths: [{ node: path, axes: { long: 2, wide: 0, thick: 1 } }] });
  const land = terrainOf(meadow);
  let worn = 0, count = 0;
  for (let z = -55; z <= 55; z += 2.5) { worn += (land.height(-38.4, z) + land.height(-31.6, z)) / 2 - land.height(-35, z); count++; }
  assert.ok(worn / count > .03 && worn / count < .2, `the path lies ${(worn / count).toFixed(3)} m below its shoulders`);
  // The same land with no path across it has a hollow there, which the path would have fallen into.
  const bare = new THREE.Group(), open = field();
  bare.add(open); shapeTerrain(bare);
  const plain = terrainOf(open);
  let filled = 0, lowered = 0;
  for (let z = -55; z <= 55; z += .5) { const by = land.height(-35, z) - plain.height(-35, z); filled = Math.max(filled, by); lowered = Math.min(lowered, by); }
  assert.ok(filled > .5, `a hollow ${filled.toFixed(2)} m deep lay across its way, and it runs over level ground there`);
  assert.ok(lowered > -.2, `and nowhere is it worn deeper than feet wear a path: ${lowered.toFixed(3)}`);
  // Away from the path the land is the land it was.
  assert.ok(Math.abs(land.height(30, 12) - plain.height(30, 12)) < 1e-9);
});

test('only ground with a flat top to speak of is made into land, and each kind lies in its own way', () => {
  assert.equal(slabOf(mesh(new THREE.SphereGeometry(5), matte(0x4a7a3a))), null);
  assert.equal(slabOf(mesh(new THREE.ConeGeometry(5, 8), matte(0x4a7a3a))), null);
  const wall = mesh(new THREE.BoxGeometry(10, 1, 10), matte(0x4a7a3a)); wall.rotation.x = 1.2; wall.updateWorldMatrix(true, false);
  assert.equal(slabOf(wall), null, 'a slab stood on end is a wall');
  const sheet = mesh(new THREE.PlaneGeometry(40, 30).rotateX(-Math.PI / 2), matte(0x4a7a3a)); sheet.updateWorldMatrix(true, false);
  assert.equal(slabOf(sheet), null, 'a sheet turned in its own geometry has no top of its own to find');
  const laid = mesh(new THREE.PlaneGeometry(40, 30), matte(0x4a7a3a)); laid.rotation.x = -Math.PI / 2; laid.updateWorldMatrix(true, false);
  const slab = slabOf(laid);
  assert.ok(slab && slab.thick === 0 && Math.abs(slab.n.y - 1) < 1e-9 && slab.polygon.length === 4);
  // Ground that is not natural ground is left alone.
  const yard = new THREE.Group(); yard.add(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x888888), 'plaza'));
  assert.deepEqual(shapeTerrain(yard), { land: 0, cliffs: 0, moved: 0, scree: 0 });
  // Open grass rolls; rock rises in steps and is rougher; all of them are level beside what is built.
  const open = { extent: 140, free: 40, salt: 7 };
  let grass = 0, rock = 0;
  for (let i = 0; i < 400; i++) { const x = i * 1.7, z = i * .9; grass = Math.max(grass, Math.abs(landHeight(x, z, { ...open, kind: 'grass' }))); rock = Math.max(rock, Math.abs(landHeight(x, z, { ...open, kind: 'rock' }))); }
  assert.ok(grass > 1 && grass < 4.5 && rock > grass, `grass to ${grass.toFixed(2)} m, rock to ${rock.toFixed(2)} m`);
  for (const kind of ['grass', 'sand', 'earth', 'snow', 'rock', 'forest']) assert.ok(Math.abs(landHeight(13, 29, { ...open, kind, free: .2 })) < 1e-12, kind);
});

// How far the land comes up above the foot of a thing, over the whole of what it covers.
const landOver = (root, thing) => {
  root.updateMatrixWorld(true);
  const under = terrainUnder(root), box = new THREE.Box3().setFromObject(thing);
  let over = -Infinity;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
    const height = under(box.min.x + (box.max.x - box.min.x) * i / 12, box.min.z + (box.max.z - box.min.z) * j / 12);
    if (height !== null) over = Math.max(over, height - box.min.y);
  }
  return over;
};

test('land never comes up through what stands on it: level to the corners of a blanket, a shed and a stall', () => {
  // A thing small enough to ride the land goes up and down with it, and the land is level under all of it. Level
  // under its middle only, and turf comes up through the corner of a blanket or the floor of a shed.
  const part = (name, w, h, d, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), matte(0x888888), name, [x, y, z]);
  const group = (name, x, z, ...parts) => { const made = new THREE.Group(); made.name = name; made.position.set(x, 0, z); made.add(...parts); return made; };
  for (const extent of [80, 160]) {
    const root = new THREE.Group(), meadow = ground(new THREE.BoxGeometry(extent, 1, extent), 'grass', 'ground', [0, -.5, 0]);
    const things = {
      blanket: part('picnic_blanket', 2.4, .02, 1.8, 14, .01, 0),
      table: group('table', -20, -20, part('top', 1.6, .06, .9, 0, .76, 0), part('leg', .08, .74, .08, -.7, .37, -.4), part('leg', .08, .74, .08, .7, .37, .4)),
      statue: group('statue', -20, 14, part('plinth', 1.4, .5, 1.4, 0, .25, 0), part('figure', .6, 2, .5, 0, 1.5, 0)),
      shed: group('shed', 28, 22, part('wall', 3, 2.2, .1, 0, 1.1, -1.5), part('wall', 3, 2.2, .1, 0, 1.1, 1.5), part('wall', .1, 2.2, 3, -1.5, 1.1, 0), part('roof', 3.4, .1, 3.4, 0, 2.25, 0)),
      stall: group('market_stall', -6, 24, part('awning', 3, .06, 2, 0, 2.3, 0), part('pole', .06, 2.3, .06, -1.4, 1.15, -.9), part('pole', .06, 2.3, .06, 1.4, 1.15, .9), part('counter', 2.6, .9, .7, 0, .45, 0)),
      stage: part('stage', 8, .5, 6, -20, .25, 0),
      paving: part('plaza_paving', 16, .08, 16, 0, .04, 5),
    };
    root.add(meadow, ...Object.values(things));
    assert.equal(shapeTerrain(root).land, 1);
    for (const [name, thing] of Object.entries(things)) {
      const over = landOver(root, thing);
      assert.ok(over <= .012, `on ground ${extent} m across the land stands ${(over * 100).toFixed(1)} cm above the foot of the ${name}`);
    }
    // And it is still land between them: level under things is not level everywhere.
    const heights = points(meadow).filter(({ n, p }) => n.y > .5 && p.y > -.9).map(({ p }) => p.y);
    assert.ok(Math.max(...heights) - Math.min(...heights) > .5, 'the open ground still rolls');
  }
});

test('under a roof the land is a floor, whether or not a floor was drawn', () => {
  // A house drawn as four walls and a roof standing on the grass has no floor of its own: the grass is its floor.
  // Land that rolls between its walls puts a knoll in the kitchen.
  const root = new THREE.Group(), meadow = ground(new THREE.BoxGeometry(140, 1, 140), 'grass', 'ground', [0, -.5, 0]), stone = matte(0xb9a58a);
  const house = new THREE.Group(); house.name = 'house'; house.position.set(20, 0, -15);
  // Sixteen metres by twelve: far wider than the stride of level ground a wall keeps beside itself.
  house.add(mesh(new THREE.BoxGeometry(16, 3, .3), stone, 'wall_n', [0, 1.5, -6]), mesh(new THREE.BoxGeometry(16, 3, .3), stone, 'wall_s', [0, 1.5, 6]),
    mesh(new THREE.BoxGeometry(.3, 3, 12), stone, 'wall_w', [-8, 1.5, 0]), mesh(new THREE.BoxGeometry(.3, 3, 12), stone, 'wall_e', [8, 1.5, 0]),
    mesh(new THREE.BoxGeometry(17, .3, 13), matte(0x7a4a3a), 'roof', [0, 3.15, 0]));
  // The same four walls with no roof over them are a walled garden, and a garden may roll.
  const garden = new THREE.Group(); garden.name = 'yard'; garden.position.set(-35, 0, 30);
  garden.add(mesh(new THREE.BoxGeometry(30, 1.2, .3), stone, 'wall_n', [0, .6, -15]), mesh(new THREE.BoxGeometry(30, 1.2, .3), stone, 'wall_s', [0, .6, 15]),
    mesh(new THREE.BoxGeometry(.3, 1.2, 30), stone, 'wall_w', [-15, .6, 0]), mesh(new THREE.BoxGeometry(.3, 1.2, 30), stone, 'wall_e', [15, .6, 0]));
  root.add(meadow, house, garden);
  shapeTerrain(root);
  root.updateMatrixWorld(true);
  const under = terrainUnder(root), spread = (cx, cz, w, d) => { let low = Infinity, high = -Infinity; for (let i = 0; i <= 14; i++) for (let j = 0; j <= 14; j++) { const y = under(cx - w / 2 + w * i / 14, cz - d / 2 + d * j / 14); low = Math.min(low, y); high = Math.max(high, y); } return [low, high]; };
  const [low, high] = spread(20, -15, 15, 11);
  assert.ok(high - low < .01 && Math.abs(high) < .01, `the floor of the house lies between ${low.toFixed(3)} and ${high.toFixed(3)} m: level, at the height it was drawn`);
  const [dip, knoll] = spread(-35, 30, 22, 22);
  assert.ok(knoll - dip > .08, `a walled garden with no roof is open ground and keeps its relief (${(knoll - dip).toFixed(2)} m)`);
});

// An island of turf standing in a sea, a few hands or a metre and more out of it.
function islandIn({ top = 1, open = true, kind = 'grass', name = 'island' } = {}) {
  const root = new THREE.Group(), island = ground(new THREE.CylinderGeometry(50, 54, 4, 64), kind, name, [0, top - 2, 0]);
  const sea = waterSurface(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2)); sea.position.y = .2;
  if (open) sea.userData.backdropSea = true;
  root.add(island, sea);
  return { root, island, sea };
}
const sand = () => matte(0xd8c79c);

test('land that meets the open sea comes down to it as a beach of sand, from under the water to a few strides up', () => {
  // The business reason: an island in the sea read as a lawn with a kerb of turf at the water. Its shore is sand.
  for (const top of [.6, 1.4, 2.8]) {
    const { root, island } = islandIn({ top });
    shapeTerrain(root, { sand: sand() });
    const beach = island.children.find(child => child.userData.beach);
    assert.ok(beach, `an island ${top} m out of the sea has a beach`);
    assert.equal(beach.userData.groundFrom, 'sand');
    assert.ok(beach.material.alphaHash && beach.material.vertexColors, 'it fades into the turf above it with nothing to sort');
    const land = terrainOf(island), all = points(beach);
    // It lies on the land, a finger over it, and faces the sky.
    for (const { p, n } of all.filter((_, i) => i % 7 === 0)) {
      const under = land.height(p.x, p.z);
      if (under === null) continue;
      assert.ok(p.y - under > -.02 && p.y - under < .15, `the sand lies on the land: ${(p.y - under).toFixed(3)} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      assert.ok(n.y > .3, 'and faces up');
    }
    // It reaches down to the water and up the shore, all the way round.
    const lows = all.filter(({ p }) => p.y < .35), highs = all.filter(({ p }) => p.y > .45);
    assert.ok(lows.length > 100 && highs.length > 100, `from the water's edge (${lows.length}) up the shore (${highs.length})`);
    const turns = new Set(lows.map(({ p }) => Math.round((Math.atan2(p.z, p.x) + Math.PI) / (Math.PI / 6))));
    assert.ok(turns.size >= 11, `round the whole island: ${turns.size} of 12 sectors`);
    // The shore it covers is gentle: the land falls to the water over strides, not in a step.
    const at = r => land.height(r, 0);
    assert.ok(Math.abs(at(49.6) - .2) < .2 && at(46) < top + .3 && at(44) - at(49.6) > Math.min(top - .2, .4) * .5, `a slope down to the water: ${[at(44), at(46), at(49.6)].map(h => h.toFixed(2))}`);
    // Its upper edge fades out.
    const alpha = beach.geometry.attributes.color;
    assert.equal(alpha.itemSize, 4);
    let faded = 0, solid = 0;
    for (let i = 0; i < alpha.count; i++) { if (alpha.getW(i) < .05) faded++; if (alpha.getW(i) > .95) solid++; }
    assert.ok(faded > 50 && solid > 200, `sand that is solid at the water (${solid}) and fades above (${faded})`);
  }
});

test('a pond\'s bank, a cliff, rock and ground that is sand already are no beach; and no sand given, none is laid', () => {
  const beachOf = setup => { shapeTerrain(setup.root, setup.options); return setup.island.children.find(child => child.userData.beach) ?? null; };
  assert.equal(beachOf({ ...islandIn({ open: false }), options: { sand: sand() } }), null, 'a lawn round a pond keeps its grass bank');
  assert.equal(beachOf({ ...islandIn({ top: CLIFF_FROM + 1.5 }), options: { sand: sand() } }), null, 'land standing high over the sea is a cliff');
  assert.equal(beachOf({ ...islandIn({ kind: 'rock' }), options: { sand: sand() } }), null, 'rock meets the sea as rock');
  assert.equal(beachOf({ ...islandIn({ kind: 'sand' }), options: { sand: sand() } }), null, 'sand is its own beach');
  assert.equal(beachOf({ ...islandIn(), options: {} }), null, 'with no sand to lay, the land is shaped as before');
});

test('land in a water nobody sounded stays above the crests of its swell, not only above its still surface', () => {
  // The business reason: the hollows of an island were shaped down to a hand over the still sea, and the swell's
  // crests rose through them as pale pools in the grass.
  // A wide water with no surf (so with no bed to sound), and an island standing half a metre out of it.
  const root = new THREE.Group(), island = ground(new THREE.CylinderGeometry(22, 24, 3, 64), 'grass', 'islet', [0, -.9, 0]);
  const pond = waterSurface(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), { surf: false }); pond.position.y = .1;
  root.add(island, pond); root.updateMatrixWorld(true);
  const swell = waterSwell(pond);
  assert.ok(swell > .02 && !waterUniforms(pond.material).uWaterBedMap.value, `a water with a swell (${swell.toFixed(3)}) and no bed sounded`);
  shapeTerrain(root);
  const inland = points(island).filter(({ p, n }) => n.y > .6 && Math.hypot(p.x, p.z) < 16);
  const lowest = Math.min(...inland.map(({ p }) => p.y));
  assert.ok(inland.length > 50 && lowest >= .1 + swell + .1 * .99, `the lowest hollow is at ${lowest.toFixed(3)}, the crests at ${(.1 + swell).toFixed(3)}`);
});
