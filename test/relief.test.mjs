import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { heightFromNormalPixels, registerRelief, reliefFromNormal, reliefMaterial, reliefPending, reliefRevision, createReliefWatch } from '../src/components/gen3d/relief.js';
import { materialFamilies, RELIEF_DEPTH } from '../src/components/gen3d/materialCatalogue.js';

// A tiling surface of joints and bumps, and the OpenGL normal map a scan of it would ship with.
function scan(size) {
  const height = new Float32Array(size * size), at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    height[y * size + x] = Math.sin(u * 4) * Math.sin(v * 6) + .4 * Math.sin(u * 11 + 1) + .3 * Math.cos(v * 9);
  }
  // Image rows run top to bottom while v runs bottom to top.
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) for (let x = 0; x < size; x++) {
    const y = size - 1 - row, dx = (at(x + 1, y) - at(x - 1, y)) * 4, dy = (at(x, y + 1) - at(x, y - 1)) * 4, inverse = 1 / Math.hypot(dx, dy, 1), o = (row * size + x) * 4;
    pixels.set([(-dx * inverse * .5 + .5) * 255, (-dy * inverse * .5 + .5) * 255, (inverse * .5 + .5) * 255, 255], o);
  }
  return { height, pixels };
}
function correlation(a, b) {
  let ma = 0, mb = 0; for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; } ma /= a.length; mb /= a.length;
  let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}

test('the depth of a scanned surface is recovered from its normal map alone', () => {
  const size = 64, { height, pixels } = scan(size), recovered = heightFromNormalPixels(pixels, size);
  assert.equal(recovered.length, size * size);
  assert.ok(correlation(height, recovered) > .97, `recovered height follows the surface: ${correlation(height, recovered)}`);
  let low = 255, high = 0; for (const value of recovered) { low = Math.min(low, value); high = Math.max(high, value); }
  assert.ok(low === 0 && high === 255, 'the whole range is used, so the stated depth is the depth traced');
  const flat = new Uint8ClampedArray(size * size * 4); for (let i = 0; i < flat.length; i += 4) flat.set([128, 128, 255, 255], i);
  assert.doesNotThrow(() => heightFromNormalPixels(flat, size), 'a featureless map is not a division by zero');
  assert.throws(() => heightFromNormalPixels(pixels, 60), /power-of-two/);
});

const texture = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; };
const compile = material => { const shader = { uniforms: {}, vertexShader: THREE.ShaderChunk.meshphysical_vert, fragmentShader: THREE.ShaderChunk.meshphysical_frag }; material.onBeforeCompile(shader, null); return shader; };

test('a surface gains depth only once its height is known, and keeps what its material already did', () => {
  const normalMap = texture(), map = texture(), lightMapLike = texture(); lightMapLike.repeat.set(3, 3);
  const material = new THREE.MeshStandardMaterial({ normalMap, map, aoMap: lightMapLike });
  let earlier = 0;
  material.onBeforeCompile = shader => { earlier++; shader.uniforms.mine = { value: 1 }; };
  material.customProgramCacheKey = () => 'mine';
  assert.equal(reliefMaterial(material, { steps: 18, far: 14 }), false, 'no height on record yet: the surface renders flat, not broken');
  const before = reliefRevision();
  registerRelief(normalMap, texture(), 'r', .014);
  assert.equal(reliefRevision(), before + 1, 'a viewer can tell a height has arrived');
  // Materials share one image through cloned textures; the height follows the image.
  const twin = new THREE.MeshStandardMaterial({ normalMap: normalMap.clone() });
  assert.equal(reliefMaterial(material, { steps: 18, far: 14 }), true);
  assert.equal(reliefMaterial(twin, { steps: 18, far: 14 }), true);
  assert.equal(reliefMaterial(material, { steps: 18, far: 14 }), false, 'applied once');
  const shader = compile(material);
  assert.equal(earlier, 1); assert.equal(shader.uniforms.mine.value, 1);
  assert.equal(shader.uniforms.reliefDepth.value, .014);
  assert.match(shader.fragmentShader, /reliefShift = reliefTrace\(\)/);
  assert.match(shader.fragmentShader, /#define RELIEF_STEPS 18/);
  assert.match(shader.fragmentShader, /#ifdef USE_MAP\n#define vMapUv/, 'colour slides with the normals');
  assert.doesNotMatch(shader.fragmentShader, /#define vAoMapUv/, 'a map on other coordinates stays where it is');
  assert.match(material.customProgramCacheKey(), /^mine\|relief:18:14/, 'a traced program is never shared with a flat one');
});

test('a surface can be kept flat, and unlit or untextured materials are never touched', () => {
  const normalMap = texture(); registerRelief(normalMap, texture(), 'r', .02);
  const decal = new THREE.MeshStandardMaterial({ normalMap }); decal.userData.relief = false;
  const plain = new THREE.MeshStandardMaterial(), unlit = new THREE.MeshBasicMaterial(), wall = new THREE.MeshStandardMaterial({ normalMap });
  const scene = new THREE.Group();
  for (const material of [decal, plain, unlit, wall]) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const watch = createReliefWatch(scene, { steps: 12, far: 10 });
  assert.equal(watch(), 1);
  assert.equal(wall.userData.relief, .02);
  assert.equal(watch(), 0, 'looking again costs nothing new');
  for (const material of [decal, plain, unlit]) assert.equal(Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile'), false);
});

test('only surfaces with real depth are traced, at a depth a person would believe', () => {
  for (const [family, depth] of Object.entries(RELIEF_DEPTH)) {
    assert.ok(materialFamilies.includes(family), `${family} is a bundled family`);
    assert.ok(depth >= .002 && depth <= .05, `${family}: ${depth} m`);
  }
  for (const smooth of ['fabric', 'leather', 'metal', 'wood']) assert.equal(RELIEF_DEPTH[smooth], undefined, `${smooth} stays flat`);
  assert.ok(RELIEF_DEPTH.cobblestone > RELIEF_DEPTH.brick && RELIEF_DEPTH.brick > RELIEF_DEPTH.tiles);
});

test('a height still being worked out is known to be on its way', async () => {
  // A surface changes when its height lands, and a changed surface is built again by the renderer. The viewer builds
  // every surface of a level once, for the first capture of its light, and waits for these before it does.
  assert.equal(reliefPending(), false);
  const first = texture(), second = texture(), before = reliefRevision();
  reliefFromNormal(first, .014); reliefFromNormal(second, .014);
  assert.equal(reliefPending(), true, 'the heights are worked out off the loading path, one at a time');
  reliefFromNormal(texture(), 0);
  for (let turn = 0; turn < 50 && reliefPending(); turn++) await new Promise(done => setTimeout(done, 0));
  assert.equal(reliefPending(), false, 'the queue ran dry and still says it is working');
  // Without a canvas to read the image through there is no height, and nothing waits for one for ever.
  assert.equal(reliefRevision(), before);
});
