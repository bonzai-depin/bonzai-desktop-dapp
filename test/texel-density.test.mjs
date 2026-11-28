import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SCAN_SPAN, grainAxis, fitScanTexels } from '../src/components/gen3d/texelDensity.js';

// A scanned material as the library hands it out: named after its scan, one tile per primitive.
const scan = (id, grain) => { const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() }); material.name = `scanned:${id}`; if (grain) material.userData.grain = grain; return material; };
const span = (geometry, component, pick = () => true) => {
  const uv = geometry.attributes.uv; let low = Infinity, high = -Infinity;
  for (let i = 0; i < uv.count; i++) if (pick(i)) { const value = uv.getComponent(i, component); low = Math.min(low, value); high = Math.max(high, value); }
  return high - low;
};
// The four corners of one side of a box, by its outward normal.
const facing = (geometry, axis) => i => Math.abs(geometry.attributes.normal.getComponent(i, axis)) > .99;
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-4, `${message}: ${a} vs ${b}`);

test('a photographed surface says which way it runs', () => {
  const size = 32, streaks = (along) => Uint8Array.from({ length: size * size }, (_, i) => ((along === 'u' ? Math.floor(i / size) : i % size) * 53) % 97);
  assert.equal(grainAxis(streaks('u'), size), 'u'); assert.equal(grainAxis(streaks('v'), size), 'v');
  const speckle = Uint8Array.from({ length: size * size }, (_, i) => (Math.sin(i * 12.9898) * 43758.5453 % 1) * 255);
  assert.equal(grainAxis(speckle, size), undefined, 'leather and plaster have no direction');
  const rgba = new Uint8Array(size * size * 4); streaks('u').forEach((value, i) => { rgba[i * 4] = value; });
  assert.equal(grainAxis(rgba, size), 'u', 'reads an image as the browser gives it');
});

test('a metre of timber shows a metre of scan, with the grain along the plank', () => {
  const root = new THREE.Group(), wood = scan('american_walnut_veneer', 'u');
  const tall = new THREE.Mesh(new THREE.BoxGeometry(.2, 1, .05), wood), long = new THREE.Mesh(new THREE.BoxGeometry(1, .2, .05), wood);
  tall.position.set(-.4, .5, 0); long.position.set(.5, .1, .4); root.add(tall, long);
  // Shown three times larger: the model's own metres still decide.
  root.scale.setScalar(3);
  assert.equal(fitScanTexels(root), 2);
  const tile = Math.min(SCAN_SPAN.wood, 1.5 * .9);
  for (const plank of [tall, long]) {
    const front = facing(plank.geometry, 2);
    near(span(plank.geometry, 0, front), 1 / tile, 'the grain axis of the scan covers the length');
    near(span(plank.geometry, 1, front), .2 / tile, 'and the other covers the width');
    assert.equal(plank.geometry.userData.texelFit, true); assert.doesNotThrow(() => JSON.stringify(plank.geometry.userData));
  }
  assert.notEqual(tall.geometry.attributes.uv.getX(0) % 1, long.geometry.attributes.uv.getX(0) % 1, 'neighbouring parts start at different places in the photograph');
  assert.equal(fitScanTexels(root), 0, 'a part is fitted once');
});

test('a stretched primitive is measured at the size it is shown', () => {
  const root = new THREE.Group(), beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), scan('metal_plate'));
  beam.scale.set(2, .1, .1); root.add(beam);
  fitScanTexels(root);
  near(span(beam.geometry, 0, facing(beam.geometry, 2)), 2 / SCAN_SPAN.metal, 'two metres of plate along the beam');
  near(span(beam.geometry, 1, facing(beam.geometry, 2)), .1 / SCAN_SPAN.metal, 'a tenth across it');
});

test('something smaller than a tile still shows most of one', () => {
  const root = new THREE.Group(), bead = new THREE.Mesh(new THREE.BoxGeometry(.02, .02, .02), scan('american_walnut_veneer', 'u'));
  root.add(bead); fitScanTexels(root);
  near(span(bead.geometry, 0, facing(bead.geometry, 2)), 1 / .9, 'a bead is not cut from a single pore of the scan');
});

test('a post is wrapped a whole number of times with the grain along it', () => {
  const root = new THREE.Group(), post = new THREE.Mesh(new THREE.CylinderGeometry(.1, .1, 2, 24), scan('american_walnut_veneer', 'u'));
  root.add(post); fitScanTexels(root);
  const side = i => i < 25 * 2, around = span(post.geometry, 1, side);
  near(around, Math.max(1, Math.round(2 * Math.PI * .1 / SCAN_SPAN.wood)), 'the join closes');
  near(span(post.geometry, 0, side), 2 / SCAN_SPAN.wood, 'the grain runs up the post');
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, .4, 24), scan('metal_plate'));
  const other = new THREE.Group(); other.add(drum); fitScanTexels(other);
  near(span(drum.geometry, 0, side), Math.round(2 * Math.PI * .5 / SCAN_SPAN.metal), 'three metres of sheet round a drum a metre wide');
});

test('what the model mapped itself is left alone', () => {
  const root = new THREE.Group(), tiled = scan('red_brick'); tiled.map.repeat.set(3, 2);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 2, .2), tiled), painted = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.5), scan('metal_plate')), custom = new THREE.Mesh(new THREE.BufferGeometry().copy(new THREE.BoxGeometry(1, 1, 1)), scan('metal_plate'));
  const before = [wall, painted, ball, custom].map(mesh => mesh.geometry);
  root.add(wall, painted, ball, custom);
  assert.equal(fitScanTexels(root), 0);
  [wall, painted, ball, custom].forEach((mesh, i) => assert.equal(mesh.geometry, before[i]));
});
