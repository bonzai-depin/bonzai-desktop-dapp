import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { findPathStrips, layPaths, pathRibbon, pathScan, scatterCover, varyGround } from '../src/components/gen3d/groundCover.js';
import { rockMaker } from '../src/components/gen3d/rocks.js';
import { waterSurface } from '../src/components/gen3d/water.js';
import { resolveMaterial } from '../src/components/gen3d/materialCatalogue.js';

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };
const scanned = async (id, options = {}) => { const { repeat, normalStrength, aoIntensity, variant, ...rest } = options; const made = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), ...rest }); made.name = `scanned:${id}`; return made; };

test('a footpath is found by its name and its shape: thin, level, longer than wide', () => {
  const root = new THREE.Group(), brown = matte(0x9a7a55);
  const strip = mesh(new THREE.BoxGeometry(2.4, .04, 26), brown, 'path', [0, 1.52, 6]);
  const turned = mesh(new THREE.BoxGeometry(18, .04, 2.2), brown, 'garden_path', [8, 1.52, 0]); turned.rotation.y = .7;
  const sheet = mesh(new THREE.PlaneGeometry(2, 14), brown, 'trail', [-9, 1.51, 0]); sheet.rotation.x = -Math.PI / 2;
  const walk = new THREE.Group(); walk.name = 'walkway'; walk.add(mesh(new THREE.BoxGeometry(1.6, .05, 9), brown, '', [20, 1.5, 0]));
  root.add(strip, turned, sheet, walk,
    mesh(new THREE.BoxGeometry(2, .3, 12), brown, 'path_bridge', [30, 3, 0]),             // a bridge is built, not worn
    mesh(new THREE.BoxGeometry(2, 1.5, 12), brown, 'path', [40, 1, 0]),                   // as tall as a wall
    mesh(new THREE.BoxGeometry(12, .04, 12), brown, 'path', [60, 1.5, 0]),                // a square is not a path
    mesh(new THREE.BoxGeometry(2, .04, 12), matte(0x9a7a55, { map: new THREE.Texture() }), 'path', [70, 1.5, 0]),  // already surfaced
    mesh(new THREE.BoxGeometry(2, .04, 12), brown, 'plank', [80, 1.5, 0]));
  const found = findPathStrips(root);
  assert.deepEqual(found.map(item => item.node.name || item.node.parent.name).sort(), ['garden_path', 'path', 'trail', 'walkway']);
  assert.deepEqual(found.find(item => item.node === strip).axes, { long: 2, wide: 0, thick: 1 });
  assert.deepEqual(found.find(item => item.node === turned).axes, { long: 0, wide: 2, thick: 1 });
  assert.deepEqual(found.find(item => item.node === sheet).axes, { long: 1, wide: 0, thick: 2 }, 'a sheet turned flat lies in its own x and y');
});

test('a strip with no name is a path only where nothing else could be meant', () => {
  // A model that names nothing still lays a brown strip across its grass and means a path by it.
  const root = new THREE.Group(), brown = matte(0x9a7a55), grey = matte(0x77777a);
  const ground = mesh(new THREE.BoxGeometry(80, 1, 80), matte(0x5fa043), '', [0, -.5, 0]); ground.userData.groundFrom = 'grass';
  const pond = waterSurface(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2)); pond.position.set(-20, .03, -20);
  const track = mesh(new THREE.BoxGeometry(2, .04, 24), brown, '', [0, .02, 0]);
  const road = mesh(new THREE.BoxGeometry(5, .06, 60), grey, '', [12, .03, 0]);
  const stall = new THREE.Group(); stall.name = 'stall'; stall.add(mesh(new THREE.BoxGeometry(1, .04, 6), brown, '', [-8, .02, 20]));
  root.add(ground, pond, track, road, stall,
    mesh(new THREE.BoxGeometry(2, .04, 24), brown, '', [-30, .9, 0]),                     // a deck raised off the ground
    mesh(new THREE.BoxGeometry(2, .04, 24), brown, '', [-20, .08, -20]),                  // a footbridge over the pond
    mesh(new THREE.BoxGeometry(2, .04, 24), brown, '', [38, .02, 30]),                    // a jetty running off the land
    mesh(new THREE.BoxGeometry(3, .1, 6), grey, '', [24, .05, 20]),                       // a slab something stands on
    mesh(new THREE.BoxGeometry(2, .04, 24), matte(0x2f8f3a), '', [20, .02, -30]),         // a hedge line, a lawn stripe
    mesh(new THREE.BoxGeometry(2, .04, 24), matte(0xc0392b), '', [28, .02, -30]),         // a red carpet
    mesh(new THREE.BoxGeometry(2, .04, 24), brown, 'plank', [-36, .02, 0]));              // named for something else
  root.updateMatrixWorld(true);
  assert.deepEqual(findPathStrips(root).map(found => found.node), [track, road]);
  // Without ground known to be natural there is nothing to go by.
  delete ground.userData.groundFrom;
  assert.deepEqual(findPathStrips(root), []);
});

test('a worn path fades out at its edges, wanders, and is photographed at its real size', () => {
  const ribbon = pathRibbon({ length: 26, width: 2.4, top: .02, base: -.02, seed: 5 }), at = ribbon.attributes.position, alpha = ribbon.attributes.color, uv = ribbon.attributes.uv;
  assert.equal(alpha.itemSize, 4, 'the fade is carried by the vertices, so it needs no texture of its own');
  let widest = 0, narrowest = Infinity;
  for (let row = 0; row * 5 < at.count; row++) {
    const edge = row * 5, middle = edge + 2;
    assert.equal(alpha.getW(edge), 0); assert.equal(alpha.getW(edge + 4), 0);
    assert.equal(alpha.getW(middle), 1);
    assert.ok(Math.abs(at.getY(edge) + .02) < 1e-6, 'the edge goes down to the ground the strip lay on'); assert.ok(Math.abs(at.getY(middle) - .02) < 1e-6);
    const across = at.getX(edge + 4) - at.getX(edge);
    widest = Math.max(widest, across); narrowest = Math.min(narrowest, across);
  }
  assert.ok(widest - narrowest > .15, `its edges wander: ${narrowest.toFixed(2)} to ${widest.toFixed(2)} m`);
  assert.ok(widest < 2.4 * 1.2 && narrowest > 2.4 * .8, 'within a hand or two of the strip that was drawn');
  // Two metres of path along its length is one tile of a two-metre scan.
  const rows = at.count / 5, perRow = 26 / (rows - 1);
  assert.ok(Math.abs((uv.getY(7) - uv.getY(2)) - perRow / 2) < 1e-6);
  assert.equal(ribbon.userData.texelFit, true);
  assert.ok(pathRibbon({ length: 400, width: 2 }).attributes.position.count <= 241 * 5, 'a very long path is not cut without limit');
});

test('paths are laid in dirt, sand or paving by the colour they were painted, on the mesh that was there, with stones along them', async () => {
  assert.equal(pathScan(new THREE.Color(0x9a7a55)), 'coral_gravel', 'a brown path is a dirt track, not a pavement');
  assert.equal(pathScan(new THREE.Color(0x8a8a8a)), 'cobblestone_floor_01');
  assert.equal(pathScan(new THREE.Color(0xe6d59a)), 'coast_sand_01');
  assert.equal(pathScan(new THREE.Color(0x3a2a1c)), 'flower_scattered_gravel');
  for (const id of ['coral_gravel', 'cobblestone_floor_01', 'coast_sand_01', 'flower_scattered_gravel']) assert.ok(resolveMaterial(id).id === id, `${id} is bundled`);

  const root = new THREE.Group(), brown = matte(0x9a7a55);
  const strip = mesh(new THREE.BoxGeometry(2.4, .04, 26), brown, 'path', [0, 1.52, 6]);
  const turned = mesh(new THREE.BoxGeometry(18, .04, 2.2), brown, 'path', [8, 1.52, 0]); turned.rotation.y = .7;
  const sheet = mesh(new THREE.PlaneGeometry(2, 14), matte(0x8a8a8a), 'trail', [-9, 1.51, 0]); sheet.rotation.x = -Math.PI / 2;
  root.add(strip, turned, sheet);
  assert.equal(await layPaths(root, { scanned, make: rockMaker() }), 3);
  assert.equal(root.getObjectByName('path'), strip, 'the strip keeps its mesh: whatever the scene does with it still works');
  assert.equal(strip.material.name, 'scanned:coral_gravel'); assert.equal(sheet.material.name, 'scanned:cobblestone_floor_01');
  assert.equal(strip.material, turned.material, 'paths painted alike share one material');
  assert.ok(strip.material.transparent && strip.material.vertexColors && !strip.material.depthWrite, 'so its edges can fade into the ground under it');
  assert.equal(strip.userData.surfaceFrom, 'path');
  root.updateWorldMatrix(true, true);
  for (const node of [strip, turned, sheet]) {
    assert.equal(node.geometry.userData.path, true);
    // The worn face looks up whichever of its own axes the strip was made along.
    const normal = new THREE.Vector3().fromBufferAttribute(node.geometry.attributes.normal, 7).transformDirection(node.matrixWorld);
    assert.ok(normal.y > .9, `${node.name} faces up: ${normal.y.toFixed(2)}`);
    const box = new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
    assert.ok(Math.abs(box.max.y - (node === sheet ? 1.51 : 1.54)) < 1e-4, 'at the height of the strip it replaces');
  }
  const stones = root.getObjectByName('path_stones');
  assert.ok(stones && stones.children.every(lot => lot.isInstancedMesh && lot.count > 0));
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  for (const lot of stones.children) for (let i = 0; i < lot.count; i++) {
    lot.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix);
    assert.ok(at.y > 1.4 && at.y < 1.7, 'stones lie on the ground beside a path');
  }
  assert.equal(await layPaths(root, { scanned, make: rockMaker() }), 0, 'a path is laid once');
});

test('tufts and stones are scattered over open ground, and nowhere something stands, lies or starts', () => {
  const root = new THREE.Group(), ground = mesh(new THREE.CylinderGeometry(30, 31, 1.6, 64), matte(0x7a5a3a), 'island', [0, .7, 0]);
  ground.userData.groundFrom = 'earth';
  const path = mesh(new THREE.BoxGeometry(3, .04, 40), matte(0x9a7a55), 'path', [0, 1.52, 0]);
  const pond = waterSurface(new THREE.RingGeometry(0, 5, 48, 6).rotateX(-Math.PI / 2)); pond.position.set(14, 1.53, -8);
  const hut = mesh(new THREE.BoxGeometry(6, 3, 6), matte(0xb0a090), 'hut', [-14, 3, 10]);
  const roof = mesh(new THREE.BoxGeometry(12, .2, 12), matte(0x6a4a3a), 'canopy', [12, 5, 12]);   // overhead: grass grows under it
  root.add(ground, path, pond, hut, roof);
  root.userData.entry = { x: -10, y: 3.2, z: -12 };
  const placed = scatterCover(root, { make: rockMaker() });
  assert.ok(placed.tufts > 100 && placed.stones > 100, `ground that is bare earth still grows and gathers: ${JSON.stringify(placed)}`);
  const cover = root.getObjectByName('ground_cover'), matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  let under = 0;
  for (const lot of cover.children) for (let i = 0; i < lot.count; i++) {
    lot.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix);
    assert.ok(Math.hypot(at.x, at.z) <= 30, 'on the island, not past its edge');
    assert.ok(Math.abs(at.y - 1.5) < .1, 'on its top');
    assert.ok(Math.abs(at.x) > 1.5 || Math.abs(at.z) > 20, 'not on the path');
    assert.ok(Math.hypot(at.x - 14, at.z + 8) > 5, 'not in the pond');
    assert.ok(Math.abs(at.x + 14) > 3 || Math.abs(at.z - 10) > 3, 'not inside the hut');
    assert.ok(Math.hypot(at.x + 10, at.z + 12) >= 1.6, 'not where the player starts');
    if (Math.abs(at.x - 12) < 6 && Math.abs(at.z - 12) < 6) under++;
  }
  assert.ok(under > 0, 'what hangs overhead does not keep the ground bare');
  const grass = cover.children.find(lot => lot.name === 'grass');
  assert.equal(grass.castShadow, false, 'grass is lit by the ground it grows from');
  assert.equal(ground.material.userData.groundVaried, true, 'and the ground under it varies over metres');

  // A hillside drawn as a tilted slab grows its grass on the slope, not in the air over its high end or under its low one.
  const hill = new THREE.Group(), slab = mesh(new THREE.BoxGeometry(80, 2, 80), matte(0x4a7a3a), 'ground'), tilt = .16;
  slab.rotation.x = tilt; slab.position.set(0, -Math.cos(tilt), -Math.sin(tilt)); slab.userData.groundFrom = 'grass';
  hill.add(slab);
  assert.ok(scatterCover(hill, { make: rockMaker() }).tufts > 100);
  for (const lot of hill.getObjectByName('ground_cover').children) for (let i = 0; i < lot.count; i++) {
    lot.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix);
    assert.ok(Math.abs(at.y + Math.tan(tilt) * at.z) < .12, `${lot.name} stands on the slope at ${at.z.toFixed(1)}, not at ${at.y.toFixed(2)}`);
  }

  // Ground that was never given a photographed surface is someone's floor: nothing is grown on it.
  const bare = new THREE.Group(); bare.add(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x7a5a3a), 'floor'));
  assert.deepEqual(scatterCover(bare, { make: rockMaker() }), { tufts: 0, stones: 0 });
  // Snow lies clean.
  const snow = new THREE.Group(), field = mesh(new THREE.BoxGeometry(40, 1, 40), matte(0xffffff), 'snow'); field.userData.groundFrom = 'snow'; snow.add(field);
  assert.deepEqual(scatterCover(snow, { make: rockMaker() }), { tufts: 0, stones: 0 });
});

test('ground varies over metres, so a field of one photograph does not read as a grid of it', () => {
  const ground = matte(0xffffff, { map: new THREE.Texture() }), shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  const plain = ground.customProgramCacheKey();
  assert.equal(varyGround(ground), true);
  assert.equal(varyGround(ground), false, 'once');
  ground.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /groundPatch\( groundP \)/);
  assert.match(shader.fragmentShader, /vMapUv \* 0\.23/, 'the photograph is laid over itself at another size, which hides its repeat');
  assert.match(shader.vertexShader, /vGroundAt = \( modelMatrix/, 'placed by where the ground is in the world, not by its own coordinates');
  assert.notEqual(ground.customProgramCacheKey(), plain, 'a varied ground is its own program');
  assert.equal(varyGround(new THREE.MeshBasicMaterial()), false);
});
