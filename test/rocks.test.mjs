import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROCK_SCANS, ROCK_SPAN, rockGeometry, rockMaker, rockScan, rockSize } from '../src/components/gen3d/rocks.js';
import { resolveMaterial } from '../src/components/gen3d/materialCatalogue.js';

const extent = geometry => { geometry.computeBoundingBox(); return geometry.boundingBox.getSize(new THREE.Vector3()).toArray(); };
const near = (a, b, slack = 1e-4) => Math.abs(a - b) <= slack;

test('a boulder fills the space it was asked to fill and stands on a flat face, and is neither a box nor a ball', () => {
  const rock = rockGeometry({ size: [2.6, 1.6, 2], seed: 3 }), at = rock.attributes.position, box = rock.boundingBox;
  // A box named a rock is replaced where it stands: the boulder has to reach as far as the box did, or it floats.
  assert.ok(extent(rock).every((side, i) => near(side, [2.6, 1.6, 2][i], 1e-3)), `fills its box: ${extent(rock)}`);
  assert.ok(box.getCenter(new THREE.Vector3()).length() < 1e-3, 'around the origin, as the box was');
  let low = 0, corner = 0, least = Infinity, most = 0;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i) / 1.3, y = at.getY(i) / .8, z = at.getZ(i) / 1;
    if (y < -.9) low++;
    if (Math.abs(x) > .85 && Math.abs(y) > .85 && Math.abs(z) > .85) corner++;
    const r = Math.hypot(x, y, z); least = Math.min(least, r); most = Math.max(most, r);
  }
  assert.ok(low > at.count * .05, 'a broad face to stand on');
  assert.equal(corner, 0, 'no corner of the box survives');
  assert.ok(most / least > 1.25, 'broken faces and swellings, not a ball');
  assert.ok(at.count / 3 >= 500, 'enough faces for its outline to be a rock from close by');
  assert.equal(rock.userData.rock, true);
  assert.equal(rock.userData.texelFit, true, 'already mapped by the metre: the texel pass leaves it');
});

test('the same seed is the same stone, another seed another, and a small stone is cut from fewer faces', () => {
  const a = rockGeometry({ size: [1, 1, 1], seed: 4 }), b = rockGeometry({ size: [1, 1, 1], seed: 4 }), c = rockGeometry({ size: [1, 1, 1], seed: 5 });
  assert.deepEqual(Array.from(a.attributes.position.array), Array.from(b.attributes.position.array));
  assert.notDeepEqual(Array.from(a.attributes.position.array.slice(0, 300)), Array.from(c.attributes.position.array.slice(0, 300)));
  assert.ok(rockGeometry({ size: .2 }).attributes.position.count < a.attributes.position.count);
  assert.deepEqual(rockSize({ size: 2 }), [2, 2 * .72, 2 * .86]);
  assert.deepEqual(rockSize({ width: 3, height: 1, depth: 2 }), [3, 1, 2]);
});

test('stone is photographed at its real size from the side each face looks to', () => {
  const span = rock => {
    const at = rock.attributes.position, uv = rock.attributes.uv, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i + 2 < at.count; i += 3) {
      a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2);
      n.crossVectors(b.clone().sub(a), c.clone().sub(a));
      // A face that looks up is laid out along x and z: one metre of stone is one metre of the photograph's tile.
      if (Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z)) * 2 && Math.abs(b.x - a.x) > .05) return Math.abs(b.x - a.x) / Math.abs(uv.getX(i + 1) - uv.getX(i));
    }
    return null;
  };
  assert.ok(near(span(rockGeometry({ size: [4, 2, 4], seed: 2 })), ROCK_SPAN, 1e-3));
  // The same shape on a mesh shown at half size is half as much stone.
  assert.ok(near(span(rockGeometry({ size: [4, 2, 4], seed: 2, metre: .5 })), ROCK_SPAN * 2, 1e-3));
});

test('the stone is chosen by the colour that was painted and by what grows around it', () => {
  const grey = new THREE.Color(0x8a8478);
  assert.equal(rockScan(grey, { green: true }), 'mossy_rock', 'grey stone among trees carries moss');
  assert.equal(rockScan(grey), 'seaside_rock', 'and is bare on bare ground');
  assert.equal(rockScan(new THREE.Color(0xc98d5a)), 'rock_boulder_cracked', 'pale orange is desert stone');
  assert.equal(rockScan(new THREE.Color(0x6b3f24)), 'rock_face', 'red-brown is a rock face');
  assert.equal(rockScan(new THREE.Color(0x1c1c1e), { green: true }), 'dark_rock');
  for (const id of ROCK_SCANS) assert.equal(resolveMaterial(id).family, 'stone', `${id} is a bundled scan of stone`);
});

test('a rock is standing stone at once and takes its photograph when that arrives', async () => {
  const asked = [], map = new THREE.Texture(), normalMap = new THREE.Texture();
  const make = rockMaker({ scanned: async (id, options) => { asked.push([id, options]); return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1, 1) }); } });
  const rock = make.rock({ size: [2, 1.4, 1.8], color: 0x8a8478 });
  assert.ok(rock.isMesh && rock.castShadow && rock.receiveShadow);
  assert.equal(rock.material.map, null, 'no await: a model gets its rock in the same line');
  assert.ok(rock.geometry.boundingBox.min.y < 0 && rock.geometry.boundingBox.min.y > -.2, 'standing on its origin, a little sunk into the ground');
  await make.settled();
  assert.equal(rock.material.map, map); assert.equal(rock.material.normalMap, normalMap);
  assert.equal(rock.material.name, 'scanned:seaside_rock');
  assert.deepEqual(asked.map(([id]) => id), ['seaside_rock']);
  // A pale rock on a dark photograph is lifted towards the grey it was painted, not left near black.
  assert.ok(rock.material.color.g > 1.2);
  assert.equal(make.rock({ size: [2, 1.4, 1.8], color: 0x8a8478 }).material, rock.material, 'rocks painted alike share one material');
  assert.equal(make.rock({ size: [2, 1.4, 1.8] }).geometry, make.rock({ size: [2, 1.4, 1.8] }).geometry, 'and one geometry for the same size and seed');

  const field = make.rocks([[0, 1, 0], [5, 1, 2, 2.5], { x: -4, y: 1, z: 3, size: [1, .5, 1], rotation: .3 }], { color: 0x777777 });
  assert.equal(field.children.length, 3);
  assert.deepEqual(field.children.map(child => child.position.toArray()), [[0, 1, 0], [5, 1, 2], [-4, 1, 3]]);
  assert.equal(field.children[2].rotation.y, .3);
  assert.notEqual(field.children[0].geometry, field.children[1].geometry, 'neighbours are different stones');
  // Without a library the rock is still a rock in the colour it was given.
  assert.equal(rockMaker().rock({ color: 0x556655 }).material.color.getHex(), 0x556655);
});
