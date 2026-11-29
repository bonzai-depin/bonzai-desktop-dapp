import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WORLD_WEAR_SIZE, wears, weatherMaterial, weatherSurfaces } from '../src/components/gen3d/weathering.js';

const compiled = material => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};
const box = () => new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));

test('only opaque, lit surfaces wear', () => {
  assert.equal(wears(new THREE.MeshStandardMaterial()), true);
  assert.equal(wears(new THREE.MeshPhysicalMaterial({ clearcoat: 1 })), true);
  // Glass, cut-out cards, unlit emitters and anything opted out stay as authored.
  assert.equal(wears(new THREE.MeshStandardMaterial({ transparent: true, opacity: .4 })), false);
  assert.equal(wears(new THREE.MeshPhysicalMaterial({ transmission: 1 })), false);
  assert.equal(wears(new THREE.MeshStandardMaterial({ alphaTest: .5 })), false);
  assert.equal(wears(new THREE.MeshBasicMaterial()), false);
  const clean = new THREE.MeshStandardMaterial(); clean.userData.weathering = false;
  assert.equal(wears(clean), false);
});

test('wear is drawn from curvature and height, on top of what the material already does', () => {
  const material = new THREE.MeshStandardMaterial();
  let earlier = 0;
  material.onBeforeCompile = shader => { earlier++; shader.fragmentShader = `// relief\n${shader.fragmentShader}`; };
  material.customProgramCacheKey = () => 'relief';
  assert.equal(weatherMaterial(material, new THREE.Vector4(0, 2, .7, 3)), true);
  const shader = compiled(material);
  assert.equal(earlier, 1);
  assert.ok(shader.fragmentShader.startsWith('// relief'));
  assert.ok(shader.uniforms.uWear.value.z === .7);
  // Rubbed edges, dirty creases and dust near the ground all come from the surface itself.
  for (const term of ['wearCurve', 'wearRubbed', 'wearCrease', 'wearLow']) assert.ok(shader.fragmentShader.includes(term), term);
  assert.ok(shader.vertexShader.includes('vWearY') && shader.vertexShader.includes('vWearAt = transformed'));
  // Wear is worked out before the renderer declares its own helpers: it may use none of them.
  const body = shader.fragmentShader.slice(shader.fragmentShader.indexOf('wearGrain'), shader.fragmentShader.indexOf('wearLow'));
  assert.ok(!/\bfaceDirection\b|\bnormal\s*=|\bnonPerturbedNormal\b/.test(body), 'a double-sided surface must still compile');
  // A handled surface is not perfectly flat: its lighting normal is tilted after the material's own normal map.
  assert.ok(shader.fragmentShader.indexOf('wearSlope') > shader.fragmentShader.indexOf('normal_fragment_maps'));
  // That unevenness is fine grain only. Broad waves look like dents as soon as light rakes across a flat lid.
  const bump = shader.fragmentShader.match(/wearBump = ([^;]+);/)[1];
  assert.ok(!/wearBroad|wearFine/.test(bump) && [...bump.matchAll(/wearGrain \* ([\d.]+)/g)].every(([, scale]) => Number(scale) >= 3), bump);
  // Blackened iron rubs through to bare metal: a darker finish must not mean a darker edge.
  assert.match(shader.fragmentShader, /max\( diffuseColor\.rgb \* [\d.]+ \+ [\d.]+, vec3\( 0\.3\d* \) \), metalnessFactor/);
  assert.ok(material.customProgramCacheKey().includes('relief') && material.customProgramCacheKey().includes('wear'));
  // Ageing the same material again moves its values; it must not patch the shader twice.
  weatherMaterial(material, new THREE.Vector4(1, 4, .3, 5));
  const again = compiled(material);
  assert.equal(again.fragmentShader.split('wearCurve =').length, 2);
  assert.equal(again.uniforms.uWear.value.x, 1);
});

test('an object is aged once per material and can refuse', () => {
  const shared = new THREE.MeshStandardMaterial(), glass = new THREE.MeshPhysicalMaterial({ transmission: 1 }), pristine = new THREE.MeshStandardMaterial();
  const root = new THREE.Group(), kept = new THREE.Mesh(new THREE.BoxGeometry(), pristine);
  kept.userData.weathering = false;
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), shared), new THREE.Mesh(new THREE.SphereGeometry(), [shared, glass]), kept);
  assert.equal(weatherSurfaces(root, box(), { Vector4: THREE.Vector4 }), 1);
  const values = compiled(shared).uniforms.uWear.value;
  assert.deepEqual([values.x, values.y], [0, 2], 'dust rises from the ground the object stands on');
  assert.ok(Math.abs(values.w - Math.hypot(2, 2, 2)) < 1e-6, 'edge thresholds scale with the object, so a ring and a tower both wear at their edges');
  assert.equal(pristine.onBeforeCompile === new THREE.MeshStandardMaterial().onBeforeCompile, true, 'a mesh that refuses keeps its material untouched');

  const museum = new THREE.Group(); museum.userData.weathering = false;
  museum.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  assert.equal(weatherSurfaces(museum, box(), { Vector4: THREE.Vector4 }), 0);
  const ruin = new THREE.Group(), stone = new THREE.MeshStandardMaterial(); ruin.userData.weathering = 1;
  ruin.add(new THREE.Mesh(new THREE.BoxGeometry(), stone));
  weatherSurfaces(ruin, box(), { Vector4: THREE.Vector4, amount: .2 });
  assert.equal(compiled(stone).uniforms.uWear.value.z, 1, 'a level of wear set on the object overrides the default');
});

test('a level wears at the scale of what a player stands beside, with no tide line of dust', () => {
  // Scaled to a whole map, rubbed edges would be metres wide and the grain invisible; and a hill is not dustier at its foot than a valley floor.
  const root = new THREE.Group(), wall = new THREE.MeshStandardMaterial(), map = new THREE.Box3(new THREE.Vector3(-60, -3, -60), new THREE.Vector3(60, 14, 60));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(6, 3, .4), wall));
  assert.equal(weatherSurfaces(root, map, { Vector4: THREE.Vector4, amount: .5, world: true }), 1);
  const values = compiled(wall).uniforms.uWear.value;
  assert.equal(values.w, WORLD_WEAR_SIZE);
  assert.ok(WORLD_WEAR_SIZE > 1 && WORLD_WEAR_SIZE < 5, 'about the size of a doorway, a crate, a boulder');
  assert.equal(values.z, .5, 'a level is worn more lightly than a prop held up to the light');
  assert.ok(values.x < map.min.y - 1e5, 'nothing in the level is near enough to the floor to gather its dust');
  // The same wall as a lone object is still measured against itself.
  const alone = new THREE.MeshStandardMaterial(), prop = new THREE.Group(); prop.add(new THREE.Mesh(new THREE.BoxGeometry(6, 3, .4), alone));
  weatherSurfaces(prop, new THREE.Box3().setFromObject(prop), { Vector4: THREE.Vector4 });
  assert.ok(compiled(alone).uniforms.uWear.value.w > 6 && compiled(alone).uniforms.uWear.value.x === -1.5);
});
