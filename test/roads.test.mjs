import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { camberOf, findRoadStrips, layRoads, roadGeometry } from '../src/components/gen3d/roads.js';

const matte = color => new THREE.MeshStandardMaterial({ color, roughness: .9 });
const mesh = (geometry, color, name, at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, matte(color)); made.name = name; made.position.set(...at); return made; };
const scanned = async id => { const scan = new THREE.MeshStandardMaterial({ roughness: 1 }); scan.name = `scanned:${id}`; scan.map = new THREE.Texture(); return scan; };
const points = node => {
  node.updateWorldMatrix(true, false);
  const at = node.geometry.attributes.position, normal = node.geometry.attributes.normal, out = [];
  for (let i = 0; i < at.count; i++) out.push({ p: new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld), n: new THREE.Vector3().fromBufferAttribute(normal, i).transformDirection(node.matrixWorld) });
  return out;
};

test('a strip named for a road is found, and what is painted on one or runs over one is not', () => {
  const root = new THREE.Group();
  root.add(mesh(new THREE.BoxGeometry(8, .1, 80), 0x33343a, 'main_road'), mesh(new THREE.BoxGeometry(2, .15, 80), 0x9a9a9a, 'sidewalk_left', [-5, .03, 0]),
    mesh(new THREE.BoxGeometry(.2, .02, 3), 0xffffff, 'road_line', [0, .06, 0]), mesh(new THREE.BoxGeometry(8, .5, 20), 0x777777, 'road_bridge', [0, 6, 0]),
    mesh(new THREE.BoxGeometry(8, 4, 30), 0x33343a, 'road_block', [40, 2, 0]), mesh(new THREE.BoxGeometry(60, .1, 60), 0x33343a, 'asphalt_lot', [0, 0, 200]));
  const found = findRoadStrips(root).map(({ node, kind }) => `${node.name}:${kind}`);
  assert.deepEqual(found, ['main_road:road', 'sidewalk_left:walk']);
});

test('a road is cambered and laid on the ground, at the size it was drawn', async () => {
  const root = new THREE.Group(), road = mesh(new THREE.BoxGeometry(8, .1, 80), 0x33343a, 'road', [0, .05, 0]);
  root.add(road);
  assert.deepEqual(await layRoads(root, { scanned }), { roads: 1, lines: 1, kerbs: 0 });
  assert.equal(road.material.name, 'scanned:asphalt_01');
  assert.ok(road.geometry.userData.road && road.geometry.userData.texelFit);
  const all = points(road), at = (x, z) => all.filter(({ p }) => Math.abs(p.x - x) < .02 && Math.abs(p.z - z) < .8).map(({ p }) => p.y);
  const crown = Math.max(...at(0, 10)), edge = Math.max(...at(4, 10)), skirt = all.filter(({ p }) => Math.abs(p.x) > 4.05);
  // Rain runs off it: its middle is where it was drawn, its edges a few centimetres lower, and nothing of it stands higher.
  assert.ok(Math.abs(crown - .1) < 1e-6 && Math.abs(crown - edge - camberOf(8)) < 1e-6 && camberOf(8) > .04 && camberOf(8) < .09, `crown ${crown}, edge ${edge}`);
  assert.ok(Math.max(...all.map(({ p }) => p.y)) <= .1 + 1e-6);
  // Its edge comes down to the ground it lies on instead of ending in a sawn face.
  assert.ok(skirt.length > 50 && skirt.every(({ p }) => Math.abs(p.y) < 1e-6 && Math.abs(p.x) < 4.2));
  assert.ok(all.filter(({ n }) => n.y > .9).length > all.length * .7 && Math.max(...all.map(({ p }) => Math.abs(p.z))) <= 40.001);
  // One line down its middle, in dashes.
  const line = road.getObjectByName('road_markings'), dashes = points(line);
  assert.ok(line.userData.engineBuilt && dashes.length >= 4 * 8 && dashes.every(({ p, n }) => Math.abs(p.x) < .08 && p.y > .1 && p.y < .12 && n.y > .99));
  const gaps = new Set(dashes.map(({ p }) => p.z.toFixed(1)));
  assert.ok(gaps.size >= 16, 'and not one unbroken stripe');
  // A road that has its lines already is given none.
  const drawn = new THREE.Group(), other = mesh(new THREE.BoxGeometry(8, .1, 80), 0x33343a, 'road', [0, .05, 0]);
  drawn.add(other, mesh(new THREE.BoxGeometry(.2, .02, 3), 0xffffff, 'lane_line', [0, .11, 5]));
  assert.equal((await layRoads(drawn, { scanned })).lines, 0);
});

test('where two roads cross, neither is cambered or lined across the other', async () => {
  const root = new THREE.Group(), north = mesh(new THREE.BoxGeometry(8, .1, 80), 0x33343a, 'road_north', [0, .05, 0]), east = mesh(new THREE.BoxGeometry(80, .1, 8), 0x33343a, 'road_east', [0, .05, 0]);
  root.add(north, east);
  await layRoads(root, { scanned });
  const all = points(north), flat = all.filter(({ p }) => Math.abs(p.z) < 2 && Math.abs(p.x) < 4.01).map(({ p }) => p.y), far = all.filter(({ p }) => Math.abs(p.z) > 20 && Math.abs(Math.abs(p.x) - 4) < .02).map(({ p }) => p.y);
  assert.ok(Math.max(...flat) - Math.min(...flat) < .004, `level across the crossing: ${Math.max(...flat) - Math.min(...flat)}`);
  assert.ok(.1 - Math.max(...far) > .04, 'and cambered away from it');
  for (const road of [north, east]) for (const { p } of points(road.getObjectByName('road_markings'))) assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) > 5, `no dash on the crossing: ${p.x}, ${p.z}`);
});

test('a pavement gains a run of kerbstones on the side that faces the road', async () => {
  const root = new THREE.Group(), road = mesh(new THREE.BoxGeometry(8, .1, 60), 0x33343a, 'street', [0, .05, 0]);
  const left = mesh(new THREE.BoxGeometry(2.4, .25, 60), 0x9a9a9a, 'sidewalk_left', [-5.2, .125, 0]), right = mesh(new THREE.BoxGeometry(60, .25, 2.4), 0x9a9a9a, 'sidewalk_right', [5.2, .125, 0]);
  right.rotation.y = Math.PI / 2;
  root.add(road, left, right);
  assert.deepEqual(await layRoads(root, { scanned }), { roads: 1, lines: 1, kerbs: 2 });
  assert.equal(left.geometry.type, 'BoxGeometry', 'the slab is kept');
  for (const [walk, inner] of [[left, -4], [right, 4]]) {
    assert.equal(walk.children.length, 1, 'one kerb, on the road side only');
    const kerb = walk.children[0], all = points(kerb);
    assert.equal(kerb.material.name, 'scanned:granite_tile');
    // On the road's side of the pavement, from just over its top down past the gutter.
    for (const { p } of all) assert.ok(Math.abs(p.x - inner) < .2 && Math.abs(p.z) <= 30.001, `${walk.name}: ${p.x}, ${p.z}`);
    const ys = all.map(({ p }) => p.y);
    assert.ok(Math.max(...ys) > .25 && Math.max(...ys) < .27 && Math.min(...ys) < .06, `${Math.min(...ys)} to ${Math.max(...ys)}`);
    // Its top looks up and its face looks at the road.
    assert.ok(all.some(({ n }) => n.y > .95) && all.some(({ n }) => n.x * -Math.sign(inner) > .95), `${walk.name} faces the road`);
  }
});

test('a road over open ground has an edge that wanders; a road between pavements keeps its line', () => {
  // The right-hand edge of the carriageway: where the camber ends, before the skirt goes down.
  const spread = geometry => { const at = geometry.attributes.position; let low = Infinity, high = -Infinity; for (let i = 0; i < at.count; i++) if (at.getX(i) > 3.8 && Math.abs(at.getY(i) - .05) < 1e-4) { low = Math.min(low, at.getX(i)); high = Math.max(high, at.getX(i)); } return high - low; };
  const plain = roadGeometry({ length: 60, width: 8, top: .1, base: 0, camber: .05 }), ragged = roadGeometry({ length: 60, width: 8, top: .1, base: 0, camber: .05, ragged: true });
  assert.ok(spread(plain) < 1e-6 && spread(ragged) > .08 && spread(ragged) < .25, `${spread(plain)} and ${spread(ragged)}`);
});
