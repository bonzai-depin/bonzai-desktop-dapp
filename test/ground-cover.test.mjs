import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { coverFor, findPathStrips, keepGrowthOnLand, layPaths, moteKind, pathRibbon, pathScan, raiseDust, scatterCover, surveyGround, varyGround } from '../src/components/gen3d/groundCover.js';
import { treePlanter } from '../src/components/gen3d/vegetation.js';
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
  assert.ok(Object.values(scatterCover(bare, { make: rockMaker() })).every(count => count === 0));
  // Snow lies clean.
  const snow = new THREE.Group(), field = mesh(new THREE.BoxGeometry(40, 1, 40), matte(0xffffff), 'snow'); field.userData.groundFrom = 'snow'; snow.add(field);
  assert.ok(Object.values(scatterCover(snow, { make: rockMaker() })).every(count => count === 0));
  assert.deepEqual(coverFor('snow'), []);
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

// ── What else belongs on ground ──────────────────────────────────────────────

const lots = root => Object.fromEntries((root.getObjectByName('ground_cover')?.children ?? []).filter(lot => !['grass', 'stones'].includes(lot.name)).map(lot => [lot.name, lot]));
const placesOf = lot => { const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), all = []; for (let i = 0; i < lot.count; i++) { lot.getMatrixAt(i, matrix); all.push(at.setFromMatrixPosition(matrix).clone()); } return all; };

test('each ground grows what belongs on it, and nothing that belongs on another', () => {
  // Bare ground is not only grass and stones: a meadow has flowers, a wood its ferns and fallen leaves, a beach its shells.
  assert.deepEqual(coverFor('grass'), ['flowers', 'ferns', 'reeds', 'leaves', 'twigs', 'mushrooms']);
  assert.deepEqual(coverFor('forest'), ['flowers', 'ferns', 'reeds', 'leaves', 'twigs', 'mushrooms']);
  assert.deepEqual(coverFor('sand'), ['reeds', 'shells', 'driftwood']);
  assert.deepEqual(coverFor('rock'), []); assert.deepEqual(coverFor('floor'), []);

  const field = (kind, color) => { const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(70, 2, 70), matte(color), 'ground', [0, -1, 0]); ground.userData.groundFrom = kind; root.add(ground); return root; };
  const meadow = field('grass', 0x5fa043), wood = field('forest', 0x4f6a2f), beach = field('sand', 0xd9c58a);
  const grown = scatterCover(meadow, { make: rockMaker(), seed: 'source:1' }), under = scatterCover(wood, { make: rockMaker(), seed: 'source:1' }), washed = scatterCover(beach, { make: rockMaker(), seed: 'source:1' });
  assert.ok(grown.flowers > 300 && grown.flowers > under.flowers * 3, `a meadow is in flower: ${JSON.stringify(grown)}`);
  assert.ok(under.ferns > 100 && under.leaves > 500 && under.twigs > 100 && under.mushrooms > 5, `a wood has its floor: ${JSON.stringify(under)}`);
  assert.ok(under.ferns > grown.ferns * 4 && under.leaves > grown.leaves * 4);
  assert.ok(washed.shells > 100 && washed.twigs > 5, `a beach has shells and driftwood: ${JSON.stringify(washed)}`);
  assert.equal(washed.flowers + washed.ferns + washed.leaves + washed.mushrooms, 0, 'and no flowers');
  assert.equal(grown.shells + under.shells, 0, 'no shells in a meadow');
  assert.equal(grown.reeds + under.reeds + washed.reeds, 0, 'no reeds where there is no water');

  // However much is grown, it is one draw for each kind over the whole level, marked as the engine's own.
  const cover = meadow.getObjectByName('ground_cover');
  assert.equal(cover.userData.generatedBy, 'cover'); assert.equal(cover.userData.cover, true);
  for (const [name, lot] of Object.entries(lots(meadow))) {
    assert.ok(lot.isInstancedMesh && lot.material.isMeshStandardMaterial, `${name} is an instanced mesh with a standard material`);
    assert.equal(cover.children.filter(child => child.name === name).length, 1, `one mesh of ${name}`);
    for (const at of placesOf(lot)) assert.ok(Math.abs(at.x) <= 35 && Math.abs(at.z) <= 35 && Math.abs(at.y) < .12, `${name} on the ground at ${at.x.toFixed(1)}, ${at.y.toFixed(2)}, ${at.z.toFixed(1)}`);
  }
  // Flowers come in drifts: most of a metre of meadow has none, and where there is one there are others.
  const blooms = placesOf(lots(meadow).flowers), cells = new Map();
  for (const at of blooms) { const key = `${Math.floor(at.x / 5)}:${Math.floor(at.z / 5)}`; cells.set(key, (cells.get(key) ?? 0) + 1); }
  assert.ok(cells.size < 196 * .8, `flowers in ${cells.size} of 196 patches`);
  assert.ok([...cells.values()].filter(count => count >= 5).length > 20, 'gathered, not sprinkled');

  // The same scene is planted the same way every time; another scene laid out alike is planted differently.
  const again = field('grass', 0x5fa043), other = field('grass', 0x5fa043);
  assert.deepEqual(scatterCover(again, { make: rockMaker(), seed: 'source:1' }), grown);
  assert.deepEqual(placesOf(lots(again).flowers).slice(0, 40), blooms.slice(0, 40));
  scatterCover(other, { make: rockMaker(), seed: 'source:2' });
  assert.notDeepEqual(placesOf(lots(other).flowers).slice(0, 40), blooms.slice(0, 40));
  // And a level a kilometre wide carries no more than a level can afford.
  const vast = new THREE.Group(), plain = mesh(new THREE.BoxGeometry(1000, 2, 1000), matte(0x4f6a2f), 'ground', [0, -1, 0]); plain.userData.groundFrom = 'forest'; vast.add(plain);
  const most = scatterCover(vast, { make: rockMaker(), limit: 2000 });
  assert.ok(most.flowers <= 4200 && most.ferns <= 2400 && most.leaves <= 4800 && most.twigs <= 1400 && most.mushrooms <= 420, JSON.stringify(most));
});

test('reeds stand on the bank of water that lies on the ground, round its own shape, and nowhere else', () => {
  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(80, 2, 80), matte(0x5fa043), 'ground', [0, -1, 0]); ground.userData.groundFrom = 'grass';
  const pond = waterSurface(new THREE.RingGeometry(0, 8, 48, 6).rotateX(-Math.PI / 2)); pond.position.set(10, .03, -6);
  const jetty = mesh(new THREE.BoxGeometry(3, .3, 6), matte(0x8a6a4a), 'jetty', [10, .15, 4]);
  root.add(ground, pond, jetty);
  const placed = scatterCover(root, { make: rockMaker() });
  assert.ok(placed.reeds > 60, `${placed.reeds} reeds`);
  for (const at of placesOf(lots(root).reeds)) {
    const out = Math.hypot(at.x - 10, at.z + 6);
    // On the bank of the disc, all the way round it, not on the corners of the box it is drawn in.
    assert.ok(out > 8 && out < 9.5, `a reed ${out.toFixed(2)} m from the middle of a pond 8 m in radius`);
    assert.ok(!(Math.abs(at.x - 10) < 1.5 && at.z > 1 && at.z < 7), 'none under the jetty');
  }
  const round = new Set(placesOf(lots(root).reeds).map(at => Math.floor((Math.atan2(at.z + 6, at.x - 10) + Math.PI) / (Math.PI / 4))));
  assert.ok(round.size >= 7, `reeds in ${round.size} of 8 directions round the pond`);
  // No grass, flower or stone is in the water.
  for (const lot of root.getObjectByName('ground_cover').children) for (const at of placesOf(lot)) assert.ok(Math.hypot(at.x - 10, at.z + 6) > 8, `${lot.name} in the pond`);
});

test('the ground is surveyed as places to stand: open where nothing is, and kept clear of trunks for what walks', () => {
  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(60, 2, 60), matte(0x5fa043), 'ground', [0, -1, 0]); ground.userData.groundFrom = 'grass';
  const snow = mesh(new THREE.BoxGeometry(40, 2, 60), matte(0xffffff), 'snowfield', [50, -1, 0]); snow.userData.groundFrom = 'snow';
  const hut = mesh(new THREE.BoxGeometry(6, 3, 6), matte(0xb0a090), 'hut', [-14, 1.5, 10]);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.3, .4, 6, 8), matte(0x5a4030), 2); trunks.name = 'trees_trunks';
  trunks.setMatrixAt(0, new THREE.Matrix4().makeTranslation(12, 3, 12)); trunks.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-20, 3, -20));
  root.add(ground, snow, hut, trunks); root.userData.entry = { x: 0, y: 1.7, z: 0 };
  const [meadow, drift] = surveyGround(root, { trunks: true });
  assert.deepEqual([meadow.kind, drift.kind], ['grass', 'snow'], 'snow grows nothing and is still somewhere to stand');
  assert.equal(meadow.open(20, -5), true); assert.equal(meadow.heightAt(20, -5), 0);
  assert.equal(meadow.open(-14, 10), false, 'not in the hut');
  assert.equal(meadow.open(0, .5), false, 'not where the player starts');
  assert.equal(meadow.open(45, 0), false, 'not off its own slab');
  assert.equal(meadow.open(12, 12), false, 'not through a trunk');
  assert.equal(surveyGround(root)[0].open(12, 12), true, 'which grass does not mind');
});

test('the air over natural ground carries what the ground gives it, round whoever is looking', () => {
  assert.equal(moteKind(['grass', 'forest', 'earth']), 'pollen');
  assert.equal(moteKind([{ kind: 'sand', area: 900 }, { kind: 'grass', area: 100 }]), 'dust');
  assert.equal(moteKind(['snow']), 'snow');
  assert.equal(moteKind([]), null, 'no ground, nothing in the air');
  assert.equal(moteKind(['grass'], { interior: true }), null);
  assert.equal(moteKind(['grass'], { air: 0 }), null, 'an airless world carries nothing');

  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(60, 2, 60), matte(0x5fa043), 'ground', [0, -1, 0]); ground.userData.groundFrom = 'grass'; root.add(ground);
  const dust = raiseDust(root, { seed: 'source:9', count: 300 }), eye = { position: new THREE.Vector3(5, 1.7, -4) };
  assert.equal(dust.kind, 'pollen'); assert.ok(dust.points.isPoints && dust.points.material.isPointsMaterial, 'plain points: both renderers draw them');
  assert.equal(dust.points.userData.generatedBy, 'dust'); assert.equal(dust.points.userData.excludeFromBBox, true); assert.equal(dust.points.parent, root);
  const at = dust.points.geometry.attributes.position, read = () => Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
  dust.update({ time: 3 }, eye);
  const first = read(), version = at.version;
  assert.equal(first.length, 300);
  for (const mote of first) assert.ok(Math.abs(mote.x - 5) <= 13.01 && Math.abs(mote.z + 4) <= 13.01 && mote.y > 0 && mote.y < 5, `a mote at ${mote.toArray().map(n => n.toFixed(1))} is near the eye and over the ground`);
  dust.update({ time: 4 }, eye);
  const drifted = read().map((mote, i) => mote.distanceTo(first[i]));
  assert.ok(at.version > version && Math.max(...drifted.filter(d => d < 2)) > .05 && drifted.filter(d => d < 2).every(d => d < 1), 'motes drift, slowly');
  // Whoever looks takes the air along; past the edge of the ground there is none.
  eye.position.set(29, 1.7, 0); dust.update({ time: 4 }, eye);
  const edge = read();
  assert.ok(edge.some(mote => mote.y < -1e5) && edge.filter(mote => mote.y > -1e5).every(mote => mote.x <= 30.01), 'none hang over the drop beyond the ground');
  assert.equal(raiseDust(new THREE.Group()), null);
  const hall = new THREE.Group(), floor = mesh(new THREE.BoxGeometry(60, 2, 60), matte(0x7a5a3a), 'ground', [0, -1, 0]); floor.userData.groundFrom = 'earth'; hall.add(floor); hall.userData.atmosphere = 'cave';
  assert.equal(raiseDust(hall), null, 'nor in a cave, whatever its floor is made of');
});

// ── Growth keeps to the land ─────────────────────────────────────────────────

// How big copy `i` of a list is drawn: 0 for one that was taken out.
const drawnSize = (lot, i) => { const m = new THREE.Matrix4(); lot.getMatrixAt(i, m); return m.getMaxScaleOnAxis(); };
const placedAt = (lot, i) => { const m = new THREE.Matrix4(); lot.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m); };
const sheet = (width, depth, at, turn = 0) => { const water = waterSurface(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2)); water.position.set(...at); water.rotation.y = turn; return water; };
const oneTree = (name, at) => { const tree = new THREE.Group(); tree.name = name; tree.position.set(...at); tree.add(mesh(new THREE.CylinderGeometry(.2, .3, 2), matte(0x6b4a2f), 'trunk', [0, 1, 0]), mesh(new THREE.SphereGeometry(1.6), matte(0x3f8f3a), 'leaves', [0, 3.2, 0])); return tree; };

test('a tree scattered by chance keeps to the land: out of the pond, the river and the road, and its neighbours stay', () => {
  // A model throws its trees over the level with a random number. The ones that land in water or on the road are
  // what makes a generated level look generated.
  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(120, 1, 120), matte(0x5fa043), 'ground', [0, -.5, 0]); ground.userData.groundFrom = 'grass';
  const pond = sheet(10, 10, [-20, .03, -20]), river = sheet(4, 60, [25, .03, 0], Math.PI / 4);
  const road = mesh(new THREE.BoxGeometry(5, .06, 60), matte(0x55555a), 'road', [-40, .03, 20]);
  const places = [[10, 0, 40], [-20, 0, -20], [-17, 0, -23], [25, 0, 0], [40, 0, -15], [9, 0, 16], [-40, 0, 20], [-46, 0, 20]];
  const stand = treePlanter().trees('broadleaf', places.map(([x, y, z]) => ({ x, y, z, height: 6 })));
  root.add(ground, pond, river, road, stand, oneTree('tree_a', [-22, 0, -18]), oneTree('tree_b', [0, 0, -40]));
  root.updateMatrixWorld(true);
  const lots = stand.children.filter(node => node.isInstancedMesh), listed = lots.map(lot => lot.count);
  // The planter thins its stand into trunks and crowns: find each tree again by where it stands.
  const sizeAt = ([x, , z]) => lots.flatMap(lot => Array.from({ length: lot.count }, (_, i) => (Math.hypot(placedAt(lot, i).x - x, placedAt(lot, i).z - z) < .01 ? drawnSize(lot, i) : null)).filter(size => size !== null));
  const done = keepGrowthOnLand(root);
  assert.deepEqual(done, { water: 4, roof: 0, built: 1 }, 'two in the pond, one in the river, one built by hand in the pond, one on the road');
  assert.deepEqual(lots.map(lot => lot.count), listed, 'a tree taken out keeps its number: whatever names tree 12 still names the same tree');
  const stays = [0, 5, 7], goes = [1, 2, 3, 6];
  for (const i of stays) assert.ok(sizeAt(places[i]).length >= 2 && sizeAt(places[i]).every(size => size > .1), `the tree at ${places[i]} stands on open ground and stays, trunk and crown`);
  for (const i of goes) assert.ok(sizeAt(places[i]).length >= 2 && sizeAt(places[i]).every(size => size === 0), `the tree at ${places[i]} is in water or on the road and is drawn as nothing, trunk and crown alike`);
  // The river runs across the level at an angle: it is as wide as it was drawn, and a tree in the corner of its box is on dry land.
  assert.ok(sizeAt(places[4]).every(size => size > .1) && sizeAt(places[5]).every(size => size > .1), 'beside a river laid at an angle is not in it');
  assert.equal(root.getObjectByName('tree_a').visible, false, 'a tree built by hand in the pond is hidden whole');
  assert.equal(root.getObjectByName('tree_a').userData.offLand, 'water');
  assert.equal(root.getObjectByName('tree_b').visible, true);
  assert.deepEqual(keepGrowthOnLand(root), { water: 0, roof: 0, built: 0 }, 'and asking twice takes nothing more');
});

test('what lives in water stays in it, however it was named', () => {
  // The rule is about land plants. A pond without its lilies, or a sea bed without its kelp, would be the poorer for it.
  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(80, 1, 80), matte(0x5fa043), 'ground', [0, -.5, 0]); ground.userData.groundFrom = 'grass';
  const pond = sheet(20, 20, [0, .03, 0]), pad = new THREE.CircleGeometry(.3, 12).rotateX(-Math.PI / 2), green = matte(0x3f8f3a);
  const copiesOf = (name, at) => { const lot = new THREE.InstancedMesh(new THREE.ConeGeometry(.3, 1, 6).translate(0, .5, 0), green, at.length); lot.name = name; at.forEach(([x, z], i) => lot.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z))); return lot; };
  const lilies = new THREE.InstancedMesh(pad, green, 3); lilies.name = 'waterlilies'; [[1, 1], [-3, 2], [4, -4]].forEach(([x, z], i) => lilies.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, .04, z)));
  const names = ['lily_pads', 'lotus', 'algae_patch', 'kelp', 'seaweed_3', 'reeds', 'cattails', 'swampTree', 'floating_plants', 'Aquatic Plant', 'waterLily'];
  const living = names.map((name, i) => mesh(new THREE.ConeGeometry(.3, 1, 6), green, name, [-8 + i * 1.5, .5, 6]));
  const bushes = copiesOf('bushes', [[2, -2], [30, 30]]), fern = mesh(new THREE.ConeGeometry(.3, 1, 6), green, 'fern', [5, .5, 5]);
  root.add(ground, pond, lilies, ...living, bushes, fern);
  root.updateMatrixWorld(true);
  assert.deepEqual(keepGrowthOnLand(root), { water: 2, roof: 0, built: 0 }, 'only the bush and the fern, which grow on land');
  for (let i = 0; i < 3; i++) assert.ok(drawnSize(lilies, i) > .9, 'every water lily is still on the pond');
  for (const plant of living) assert.equal(plant.visible, true, `${plant.name} lives in water`);
  assert.equal(drawnSize(bushes, 0), 0); assert.ok(drawnSize(bushes, 1) > .9); assert.equal(fern.visible, false);
});

test('a tree does not grow through a roof or stand in a house, and a potted one stays where it was put', () => {
  const root = new THREE.Group(), ground = mesh(new THREE.BoxGeometry(120, 1, 120), matte(0x5fa043), 'ground', [0, -.5, 0]); ground.userData.groundFrom = 'grass';
  const wood = matte(0x8a6a4a), stone = matte(0x9a9a9a);
  // A market hall: a roof on posts, three metres up. A pavilion: the same, twelve metres up. A wire between two poles.
  const hall = mesh(new THREE.BoxGeometry(10, .3, 10), wood, 'canopy_top', [-30, 3, 0]), pavilion = mesh(new THREE.BoxGeometry(10, .3, 10), wood, 'awning', [-30, 12, 30]);
  const wire = mesh(new THREE.BoxGeometry(20, .05, .05), matte(0x222222), 'wire', [30, 4, 30]);
  const house = new THREE.Group(); house.name = 'house_1'; house.position.set(20, 0, -20); house.rotation.y = Math.PI / 4;
  house.add(mesh(new THREE.BoxGeometry(8, 3, 6), stone, 'walls', [0, 1.5, 0]), mesh(new THREE.ConeGeometry(6, 2.5, 4), wood, 'roof', [0, 4.25, 0]));
  const car = mesh(new THREE.BoxGeometry(1.8, 1.4, 4.2), matte(0xaa2222), 'car', [0, .7, 40]);
  const places = [[-30, 0, 0], [-30, 0, 30], [30, 0, 30], [20, 0, -20], [20, 0, -14.5], [0, 0, 40], [50, 0, 50]];
  const stand = treePlanter().trees('pine', places.map(([x, y, z]) => ({ x, y, z, height: 7 })));
  // On the roof of the house, a metre in from its eave: rooted on something built.
  const onRoof = oneTree('tree_c', [20, 3, -20]);
  const potted = oneTree('potted_tree', [-30, 12.15, 30]), bonsai = mesh(new THREE.ConeGeometry(.2, .4, 6), matte(0x3f8f3a), 'bonsai_tree', [0, 1.6, 40]);
  root.add(ground, hall, pavilion, wire, house, car, stand, onRoof, potted, bonsai);
  root.updateMatrixWorld(true);
  const lots = stand.children.filter(node => node.isInstancedMesh);
  const sizeAt = ([x, , z]) => lots.flatMap(lot => Array.from({ length: lot.count }, (_, i) => (Math.hypot(placedAt(lot, i).x - x, placedAt(lot, i).z - z) < .01 ? drawnSize(lot, i) : null)).filter(size => size !== null));
  const done = keepGrowthOnLand(root);
  assert.equal(done.water, 0); assert.equal(done.roof + done.built, 4, 'under the hall roof, in the house, in the car and on the roof');
  assert.ok(sizeAt(places[0]).every(size => size === 0), 'a seven-metre pine under a roof three metres up would grow through it');
  assert.ok(sizeAt(places[1]).every(size => size > .1), 'under a roof it does not reach, it stands: an atrium, the span of a high bridge');
  assert.ok(sizeAt(places[2]).every(size => size > .1), 'a wire overhead is not a roof');
  assert.ok(sizeAt(places[3]).every(size => size === 0), 'inside the walls of a house');
  assert.ok(sizeAt(places[4]).every(size => size > .1), 'by the corner of a house that stands at an angle: inside its box, outside its walls');
  assert.ok(sizeAt(places[5]).every(size => size === 0), 'through a parked car');
  assert.ok(sizeAt(places[6]).every(size => size > .1));
  assert.equal(onRoof.visible, false);
  assert.equal(potted.visible, true, 'a potted tree on a terrace was put there'); assert.equal(bonsai.visible, true);
});

test('an island keeps the trees that stand above the sea, and nothing grows on the bed under it', () => {
  const root = new THREE.Group(), green = matte(0x5fa043);
  // Two slabs of sand: one stands out of the sea, one lies under it.
  const island = mesh(new THREE.BoxGeometry(30, 2, 30), matte(0xd9c58a), 'island', [0, 0, 0]); island.userData.groundFrom = 'sand';
  const shoal = mesh(new THREE.BoxGeometry(30, 2, 30), matte(0xd9c58a), 'shoal', [40, -2, 0]); shoal.userData.groundFrom = 'sand';
  const sea = sheet(400, 400, [0, .4, 0]), far = new THREE.Mesh(new THREE.RingGeometry(200, 3000, 8).rotateX(-Math.PI / 2), sea.material); far.name = 'water_horizon'; sea.add(far);
  const palms = treePlanter().trees('palm', [[0, 1, 0], [8, 1, -6], [40, -1, 0], [44, -1, 5], [80, .4, 0]]);
  root.add(island, shoal, sea, palms);
  root.updateMatrixWorld(true);
  assert.deepEqual(keepGrowthOnLand(root), { water: 3, roof: 0, built: 0 }, 'the palms on the shoal and the one in open sea; the island keeps its own');
  const where = palms.children.filter(node => node.isInstancedMesh && node.name.startsWith('tree_trunks')).flatMap(trunks => Array.from({ length: trunks.count }, (_, i) => [Math.round(placedAt(trunks, i).x), drawnSize(trunks, i) > 0]));
  assert.deepEqual(where.filter(([, stands]) => stands).map(([x]) => x).sort((a, b) => a - b), [0, 8]);
  // Ground cover follows the same rule: shells and driftwood on the beach, none on the sea bed.
  const total = scatterCover(root, { make: rockMaker(), seed: 'source:3' }), cover = root.getObjectByName('ground_cover');
  assert.ok(total.shells + total.twigs + total.stones > 0, 'the island has what a beach has');
  const at = new THREE.Vector3(), m = new THREE.Matrix4(); let drowned = 0, dry = 0;
  cover.updateMatrixWorld(true);
  cover.traverse(lot => { if (lot.isInstancedMesh) for (let i = 0; i < lot.count; i++) { lot.getMatrixAt(i, m); at.setFromMatrixPosition(m).applyMatrix4(lot.matrixWorld); if (at.x > 24) drowned++; else dry++; } });
  assert.ok(dry > 0); assert.equal(drowned, 0, 'nothing that grows or lies on land is scattered under the sea');
});
