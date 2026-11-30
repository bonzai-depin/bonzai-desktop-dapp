import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWalkSurface } from '../src/components/gen3d/walkSurface.js';
import { waterSurface, carryToHorizon } from '../src/components/gen3d/water.js';

const matte = color => new THREE.MeshStandardMaterial({ color });
const mesh = (geometry, name = '', at = [0, 0, 0], material = matte(0x888888)) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const near = (actual, expected, message) => assert.ok(actual !== null && Math.abs(actual - expected) < 1e-4, `${message ?? 'height'}: ${actual} for ${expected}`);

// A yard: ground, a crate on it, a table whose top can be stood on, and a roof over part of it.
function yard() {
  const root = new THREE.Group();
  root.add(mesh(new THREE.BoxGeometry(40, 1, 40), 'ground', [0, -.5, 0]), mesh(new THREE.BoxGeometry(1, .4, 1), 'crate', [5, .2, 0]),
    mesh(new THREE.BoxGeometry(2, .1, 1), 'table_top', [-5, .95, 0]), mesh(new THREE.BoxGeometry(6, .2, 6), 'roof', [0, 3.1, -12]),
    mesh(new THREE.BoxGeometry(10, 3, .4), 'wall', [0, 1.5, -5]));
  return root;
}

test('the ground is the highest thing at or below where the feet could reach, not whatever is overhead', () => {
  const surface = createWalkSurface(yard());
  near(surface.floor(0, 0, .5), 0, 'open ground');
  near(surface.floor(5, 0, .5), .4, 'a crate is stood on');
  near(surface.floor(-5, 0, .5), 0, 'under a table the ground is still the ground');
  near(surface.floor(-5, 0, 1.5), 1, 'from above it, the table top');
  near(surface.floor(0, -12, .5), 0, 'a roof overhead is not under the feet');
  near(surface.floor(0, -12, 4), 3.2, 'unless one is on it');
  assert.equal(surface.floor(30, 0, 5), null, 'beyond the level there is nothing to stand on');
  near(surface.top, 3.2, 'the top of the world');
  // What stands between two heights, for whoever asks what is in the way of a body and not what is underfoot.
  near(surface.floor(-5, 0, 1.6, .55), 1, 'a table top lies between a knee and a head');
  assert.equal(surface.floor(0, 0, 1.6, .55), null, 'over open ground nothing does');
  assert.equal(surface.floor(5, 0, 1.6, .55), null, 'a crate lower than a knee does not');
});

test('what stands in the way is met at its face, which turns the walker back', () => {
  const surface = createWalkSurface(yard());
  const found = surface.hit(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), 10);
  near(found.distance, 4.8, 'the near face of the wall');
  assert.ok(found.normal.z > .99, 'which faces the walker');
  assert.equal(surface.hit(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), 4), null, 'out of reach');
  assert.equal(surface.hit(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 4), null, 'the crate is below the knee');
  assert.ok(surface.hit(new THREE.Vector3(0, 1, -12), new THREE.Vector3(0, 1, 0), 3), 'and a roof stops a head');
});

test('water, hidden stand-ins, leaves and scattered cover are not walked on or into', () => {
  const root = yard();
  const pond = waterSurface(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2)); pond.position.set(12, .5, 12);
  const retired = mesh(new THREE.BoxGeometry(4, 2, 4), 'old_tree', [-12, 1, 12]); retired.visible = false; retired.userData.retired = 'tree';
  const unseen = new THREE.Group(); unseen.visible = false; unseen.add(mesh(new THREE.BoxGeometry(4, 2, 4), 'draft', [12, 1, -12]));
  const cover = new THREE.Group(); cover.name = 'ground_cover'; cover.userData.cover = true;
  const stones = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matte(0x777777), 1); stones.name = 'stones'; stones.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-12, .5, -12)); cover.add(stones);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.3, .3, 4, 8), matte(0x6b4a2a), 2); trunks.name = 'tree_trunks';
  trunks.setMatrixAt(0, new THREE.Matrix4().makeTranslation(8, 2, 8)); trunks.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-8, 2, 8));
  const crowns = new THREE.InstancedMesh(new THREE.SphereGeometry(2, 8, 6), matte(0x2f8f3a), 1); crowns.name = 'tree_crowns'; crowns.setMatrixAt(0, new THREE.Matrix4().makeTranslation(15, 1.5, 0));
  root.add(pond, retired, unseen, cover, trunks, crowns);
  const surface = createWalkSurface(root);
  for (const [x, z, what] of [[12, 12, 'the pond'], [-12, 12, 'a hidden stand-in'], [12, -12, 'a hidden group'], [-12, -12, 'scattered stones'], [15, 0, 'leaves']]) near(surface.floor(x, z, 4), 0, what);
  // A trunk is in the way, each copy where it stands.
  near(surface.hit(new THREE.Vector3(8, 1, 12), new THREE.Vector3(0, 0, -1), 10).distance, 3.7, 'the first trunk');
  near(surface.hit(new THREE.Vector3(-8, 1, 12), new THREE.Vector3(0, 0, -1), 10).distance, 3.7, 'the second');
  assert.equal(surface.hit(new THREE.Vector3(15, 1.5, 6), new THREE.Vector3(0, 0, -1), 10), null, 'leaves are walked through');
  // Water is known by how deep it stands over a point.
  near(surface.depth(12, 12, 0), .5, 'the pond over its bed');
  assert.equal(surface.depth(0, 0, 0), 0);
  assert.equal(surface.depth(12, 12, 2), 0, 'above the water there is none');
});

test('an open sea is deep wherever its floor is, however far out', () => {
  const root = new THREE.Group(), sea = waterSurface(new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2));
  root.add(mesh(new THREE.BoxGeometry(600, 1, 600), 'seabed', [0, -6.5, 0]), mesh(new THREE.CylinderGeometry(20, 21, 8, 32), 'island', [0, -2, 0]), sea);
  carryToHorizon(sea);
  const surface = createWalkSurface(root);
  near(surface.floor(0, 0, 3), 2, 'the island');
  near(surface.floor(250, 0, 3), -6, 'the floor far out');
  near(surface.depth(250, 0, -6), 6, 'under the far, still water too');
  // What changes in the scene is seen at the next reading.
  root.getObjectByName('island').visible = false;
  near(surface.refresh().floor(0, 0, 3), -6, 'with the island gone');
});

test('a walk straight along the line two faces meet on does not lose the ground or the wall', () => {
  // A round island is a fan of triangles that meet on its axes, which is where an entry puts the walker; a ray
  // that falls exactly on such an edge can pass between the two. The island does not end there.
  const root = new THREE.Group();
  root.add(mesh(new THREE.CylinderGeometry(30, 31, 1.6, 64), 'island', [0, .7, 0]), mesh(new THREE.BoxGeometry(8, 3, .4, 2, 1, 1), 'wall', [0, 3, -10]));
  const surface = createWalkSurface(root);
  for (const off of [0, -0, 1e-16, -1e-16, -3e-16, -1e-15, 1e-9]) {
    near(surface.floor(off, 19.26, 2.04), 1.5, `island under x = ${off}`);
    near(surface.floor(19.26, off, 2.04), 1.5, `island under z = ${off}`);
    near(surface.hit(new THREE.Vector3(off, 3, -5), new THREE.Vector3(0, 0, -1), 6)?.distance ?? null, 4.8, `wall ahead of x = ${off}`);
  }
  // Past its rim there is still no island.
  assert.equal(surface.floor(0, 31.5, 2.04), null);
});
