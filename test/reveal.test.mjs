// The sweep of light over a thing that was just built again (gen3d/reveal.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SWEEP_SECONDS, createSweep, sweepAt } from '../src/components/gen3d/reveal.js';
import { sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

test('the band climbs the thing once, from its foot to its top, and neither appears nor leaves at full strength', () => {
  assert.deepEqual(sweepAt(0), { height: 0, strength: 0, done: false });
  assert.deepEqual(sweepAt(SWEEP_SECONDS), { height: 1, strength: 0, done: true });
  assert.deepEqual(sweepAt(60), { height: 1, strength: 0, done: true }, 'left running, it stays gone');
  let last = -1;
  for (let s = 0; s <= SWEEP_SECONDS; s += SWEEP_SECONDS / 40) {
    const { height, strength } = sweepAt(s);
    assert.ok(height >= last && height >= 0 && height <= 1, `it fell back at ${s.toFixed(2)} s`);
    assert.ok(strength >= 0 && strength <= 1);
    last = height;
  }
  // Through the middle of its climb it is fully there: that is when the eye is on it.
  assert.equal(sweepAt(SWEEP_SECONDS / 2).strength, 1);
  // Nonsense for a time is the start, not a band stuck somewhere.
  assert.deepEqual(sweepAt(NaN), sweepAt(0));
});

test('the band stands round the thing it shows, at its size, and is gone when it reaches the top', () => {
  // A crate 2 m wide, 1 m high and 4 m long, standing on a floor 3 m up.
  const box = new THREE.Box3(new THREE.Vector3(9, 3, -2), new THREE.Vector3(11, 4, 2)), sweep = createSweep(box);
  sweep.object.updateMatrixWorld(true);
  const around = new THREE.Box3().setFromObject(sweep.object.getObjectByName('sweep_edge'));
  assert.ok(around.min.x < 9 && around.max.x > 11 && around.min.z < -2 && around.max.z > 2, 'the band cuts into the thing');
  assert.ok(around.max.x - around.min.x < 2.4 && around.max.z - around.min.z < 4.4, 'the band stands far from the thing');
  assert.equal(sweep.object.position.y, 3, 'it starts at the foot');
  assert.equal(sweep.object.visible, false, 'nothing is drawn before it starts');
  assert.equal(sweep.update(SWEEP_SECONDS / 2), false);
  assert.ok(Math.abs(sweep.object.position.y - 3.5) < 1e-9);
  assert.equal(sweep.object.visible, true);
  assert.equal(sweep.update(SWEEP_SECONDS), true, 'it is over after its time, however the frames fell');
  assert.equal(sweep.object.position.y, 4);
  assert.equal(sweep.object.visible, false);
});

test('the band is no part of the scene: plain light on both renderers, never measured, never picked', () => {
  const sweep = createSweep(new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1)));
  const scene = new THREE.Group(); scene.add(sweep.object);
  // Nothing in it needs GLSL of its own, so a scene drawn by nodes stays drawn by nodes while it runs.
  assert.deepEqual(sceneNeedsWebGL(scene), []);
  const parts = []; sweep.object.traverse(node => { if (node !== sweep.object) parts.push(node); });
  assert.deepEqual(parts.map(node => node.name), ['sweep_band', 'sweep_cut', 'sweep_edge']);
  for (const node of [sweep.object, ...parts]) assert.equal(node.userData.excludeFromBBox, true, `${node.name} would be framed with the scene`);
  for (const node of parts) {
    assert.equal(node.material.depthWrite, false, `${node.name} would hide what is behind it`);
    assert.equal(node.material.blending, THREE.AdditiveBlending);
    assert.equal(node.material.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
  }
  // A click meant for the thing goes through the band.
  sweep.update(.4); sweep.object.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, .8, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(ray.intersectObject(sweep.object, true).length, 0);
  let freed = 0;
  for (const node of parts) node.geometry.addEventListener('dispose', () => freed++);
  sweep.dispose();
  assert.equal(freed, 3);
});
