// What rain wets, and where water stands (gen3d/wetness.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LOW, bakeHollows, createSurvey, createWetness, lensRain, lowAt, settleSurvey, standingWater, surveyMesh, wetAfter, wetMaterial, wets } from '../src/components/gen3d/wetness.js';
import { createShade, shadeBox, shadeCasters } from '../src/components/gen3d/shade.js';
import { drawnByNodes, sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, ...options });
const box = (w, h, d, x, y, z, material = lit()) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.position.set(x, y, z); mesh.updateMatrixWorld(true); return mesh; };
// A road 7 m wide running along z, cambered: its crown 7 cm above its edges, with a kerb 12 cm high on either side.
const road = (length = 30) => {
  const across = [-3.5, -1.75, 0, 1.75, 3.5], rows = 31, positions = [], indices = [];
  for (let r = 0; r < rows; r++) for (const x of across) positions.push(x, .07 * (1 - (x / 3.5) ** 2), -length / 2 + r * length / (rows - 1));
  for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < across.length; c++) { const a = r * across.length + c, b = a + 1, d = a + across.length, e = d + 1; indices.push(a, d, b, b, d, e); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setIndex(indices); geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, lit({ roughness: .9 })); mesh.name = 'road'; mesh.updateMatrixWorld(true);
  return mesh;
};
const kerbs = (length = 30) => [box(.3, .12, length, -3.65, .06, 0), box(.3, .12, length, 3.65, .06, 0)];
const told = mesh => { const values = mesh.geometry.getAttribute(LOW), position = mesh.geometry.getAttribute('position'); return [...values.array].map((low, i) => ({ low, x: position.getX(i), z: position.getZ(i) })); };

test('water gathers in the gutter of a cambered road, not on its crown', () => {
  const street = road(), meshes = [street, ...kerbs()];
  assert.equal(bakeHollows(meshes, [-6, -16], [12, 32]), 1, 'only the road has a shape to hold water: a kerb is one box');
  const rows = told(street).filter(v => Math.abs(v.z) < 10);
  const crown = rows.filter(v => v.x === 0), gutter = rows.filter(v => Math.abs(v.x) === 3.5);
  assert.ok(crown.every(v => v.low < .004), `the crown lies ${Math.max(...crown.map(v => v.low)).toFixed(3)} m low`);
  assert.ok(gutter.every(v => v.low > .02), `the gutter lies only ${Math.min(...gutter.map(v => v.low)).toFixed(3)} m low`);
  // In light rain the gutter runs and the crown is merely wet; it takes a downpour to put water further in.
  const light = .45, mean = values => values.reduce((sum, v) => sum + v.low, 0) / values.length;
  assert.ok(standingWater(mean(gutter), 1, light) > .9);
  assert.equal(standingWater(mean(crown), 1, light), 0);
  assert.equal(standingWater(mean(gutter), 1, 0), 0, 'no rain has gathered yet');
});

test('a hollow in open ground fills, a rise does not, and a slope holds nothing', () => {
  const size = 40, cells = 60, geometry = new THREE.PlaneGeometry(size, size, cells, cells); geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  // A dip 25 cm deep at (-8, 0) and a mound as high at (8, 0), each a few metres across.
  for (let i = 0; i < position.count; i++) { const x = position.getX(i), z = position.getZ(i); position.setY(i, -.25 * Math.exp(-((x + 8) ** 2 + z * z) / 6) + .25 * Math.exp(-((x - 8) ** 2 + z * z) / 6)); }
  geometry.computeVertexNormals();
  const field = new THREE.Mesh(geometry, lit()); field.updateMatrixWorld(true);
  assert.equal(bakeHollows([field], [-20, -20], [40, 40]), 1);
  const at = (x, z) => told(field).reduce((best, v) => (Math.hypot(v.x - x, v.z - z) < Math.hypot(best.x - x, best.z - z) ? v : best));
  assert.ok(at(-8, 0).low > .03, `the bottom of the dip lies ${at(-8, 0).low.toFixed(3)} m low`);
  assert.ok(at(8, 0).low < .002, 'the top of the mound is not low');
  assert.ok(at(0, 12).low < .002, 'level ground is not low');
  // Water runs off a bank however low it is.
  assert.equal(standingWater(.2, .9, 1), 0);
  assert.ok(standingWater(.2, 1, 1) > .99);
});

test('a wall dams water and is no part of the ground beside it', () => {
  // Level ground against a house: the ground at the foot of the wall is not five metres low.
  const size = 20, geometry = new THREE.PlaneGeometry(size, size, 40, 40); geometry.rotateX(-Math.PI / 2);
  const yard = new THREE.Mesh(geometry, lit()); yard.updateMatrixWorld(true);
  bakeHollows([yard, box(6, 5, 6, 0, 2.5, 0)], [-10, -10], [20, 20]);
  assert.equal(yard.geometry.getAttribute(LOW), undefined, 'a level yard was told it has hollows');
});

test('what lies under a roof is not what the survey saw', () => {
  const survey = createSurvey([-10, -10], [20, 20]);
  surveyMesh(survey, box(20, .2, 20, 0, -.1, 0)); surveyMesh(survey, box(6, .2, 6, 0, 3, 0));
  settleSurvey(survey);
  // The floor under the canopy has no reading; the canopy has its own.
  assert.equal(lowAt(survey, 0, 0, 0), 0);
  assert.equal(lowAt(survey, 0, 3.1, 0), 0);
  assert.equal(lowAt(survey, 50, 0, 0), 0, 'beyond the survey nothing is known');
});

test('one geometry drawn in several places is told nothing', () => {
  const street = road(), twin = new THREE.Mesh(street.geometry, street.material); twin.position.set(40, 0, 0); twin.updateMatrixWorld(true);
  // One set of numbers cannot be right in two places.
  assert.equal(bakeHollows([street, twin, ...kerbs()], [-6, -16], [60, 32]), 0);
  assert.equal(street.geometry.getAttribute(LOW), undefined);
});

test('a film of water comes in seconds, standing water more slowly, and both outlast the rain', () => {
  let wet = { film: 0, pool: 0 };
  for (let s = 0; s < 6; s += .1) wet = wetAfter(wet, 1, .1);
  assert.ok(wet.film > .99, `after six seconds of rain the world is ${wet.film.toFixed(2)} wet`);
  assert.ok(wet.pool > .3 && wet.pool < .5, `and ${wet.pool.toFixed(2)} of its puddles have filled`);
  for (let s = 0; s < 20; s += .1) wet = wetAfter(wet, 1, .1);
  assert.equal(wet.pool, 1);
  // The rain stops: the road is still wet half a minute on, and its puddles outlast its sheen.
  for (let s = 0; s < 30; s += .1) wet = wetAfter(wet, 0, .1);
  assert.ok(wet.film > .5 && wet.film < .65);
  assert.ok(wet.pool > wet.film);
  for (let s = 0; s < 150; s += .1) wet = wetAfter(wet, 0, .1);
  assert.deepEqual(wet, { film: 0, pool: 0 });
  // A drizzle wets less than a downpour, however long it lasts.
  let drizzle = { film: 0, pool: 0 };
  for (let s = 0; s < 120; s += .1) drizzle = wetAfter(drizzle, .3, .1);
  assert.deepEqual(drizzle, { film: .3, pool: .3 });
});

test('what takes the shade takes the rain, on both renderers, on top of what it already does', () => {
  const ground = box(20, .2, 20, 0, -.1, 0), root = new THREE.Group(); root.add(ground); root.updateMatrixWorld(true);
  const shade = createShade(), casters = shadeCasters(root), bounds = new THREE.Box3().expandByObject(ground);
  shade.measure(casters, shadeBox(bounds, {}), {});
  const wet = createWetness(shade), bare = lit();
  // The shelter is read from the shade's own texture: a surface that takes no shade has nothing to read it from.
  assert.equal(wets(bare, shade), false);
  assert.equal(wetMaterial(bare, wet), false);
  assert.equal(shade.dress(root), 1);
  assert.equal(wet.dress(root), 1);
  assert.equal(wet.dress(root), 1, 'dressing twice changes nothing');
  const material = ground.material, shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /attribute float wetLow;/);
  assert.match(shader.vertexShader, /vWetLow = wetLow;/);
  assert.match(shader.fragmentShader, /float shadeSeen\(/, 'the shade is still taken');
  assert.match(shader.fragmentShader, /float wetSky\( vec3 at \)/);
  // The wet is applied once the surface has its final normal and before it is lit.
  assert.ok(shader.fragmentShader.indexOf('if ( uWet.x + uWet.y > 0.002 )') > shader.fragmentShader.indexOf('#include <normal_fragment_maps>'));
  assert.ok(shader.fragmentShader.indexOf('if ( uWet.x + uWet.y > 0.002 )') < shader.fragmentShader.indexOf('#include <lights_physical_fragment>'));
  assert.equal(shader.uniforms.uWet, wet.uniforms.uWet);
  assert.match(material.customProgramCacheKey(), /\|shade\|wet$/);
  assert.ok(material.colorNode && material.roughnessNode && material.normalNode);
  assert.equal(drawnByNodes(material), true);
  assert.deepEqual(sceneNeedsWebGL(root), []);
  // A surface can stay dry by saying so, and the engine's older wet material keeps its own puddles.
  const kept = lit(); kept.userData.wet = false;
  const dry = box(1, 1, 1, 0, 3, 0, kept); root.add(dry); shade.dress(root);
  assert.equal(wetMaterial(kept, wet), false);
  // Rain moves the numbers the shaders read.
  assert.equal(wet.rain(1, .5, 12), .1);
  assert.deepEqual(wet.uniforms.uWet.value.toArray().map(value => +value.toFixed(4)), [.1, .0313, 1, 12]);
});

test('rain is on the lens in the open, runs off under a roof, and is heaviest walked into', () => {
  const after = (on, state, seconds) => { for (let s = 0; s < seconds; s += .05) on = lensRain(on, state, .05); return on; };
  // Standing still in a downpour the lens takes a good half of what the weather puts there; running, all of it.
  const still = after(0, { base: .75, open: 1, speed: 0 }, 5), running = after(0, { base: .75, open: 1, speed: 7 }, 5);
  assert.ok(Math.abs(still - .75 * .55) < 1e-6, `standing still: ${still.toFixed(3)}`);
  assert.ok(Math.abs(running - .75) < 1e-6);
  // Looking up into it wets the lens more than looking at one's feet.
  assert.ok(after(0, { base: .75, open: 1, up: .9 }, 5) > after(0, { base: .75, open: 1, up: -.9 }, 5) + .1);
  // It gathers in about a second.
  assert.ok(after(0, { base: .75, open: 1, speed: 7 }, 1.3) > .7);
  // Under a roof nothing new lands, and what was there takes several seconds to run off: it is not wiped.
  const sheltered = { base: .75, open: 0, speed: 3 };
  assert.ok(after(running, sheltered, 2) > .4, 'two seconds indoors and the lens is already dry');
  assert.equal(after(running, sheltered, 8), 0);
  // No rain, no drops, whatever the camera does; and nothing ever leaves 0 to 1.
  assert.equal(after(0, { base: 0, open: 1, speed: 20, up: 1 }, 3), 0);
  assert.equal(after(0, { base: 4, open: 3, speed: 99, up: 9 }, 5), 1);
});
