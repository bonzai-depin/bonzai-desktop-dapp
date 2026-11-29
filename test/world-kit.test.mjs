import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorld, worldColliders, worldGround } from '../src/components/gen3d/worldKit.js';
import { buildActor, actorSource, ACTOR_KINDS } from '../src/components/gen3d/actorKit.js';
import { WORLD_THEMES, layoutWorld, heightField } from '../src/components/gen3d/worldLayout.js';
import { inspectScene } from '../src/components/gen3d/sceneInspection.js';
import { waterUniforms } from '../src/components/gen3d/water.js';

// Stands in for the bundled texture library, which needs a browser to decode images.
const requested = [];
const MAT = { scanned: async (id, options = {}) => { requested.push(id); const { repeat, normalStrength, aoIntensity, variant, ...rest } = options; return new THREE.MeshStandardMaterial(rest); } };

test('every theme builds a clean level within an integrated-GPU budget', async () => {
  for (const theme of Object.keys(WORLD_THEMES)) {
    const blueprint = { v: 1, theme, size: 'large', seed: 11 }, root = await buildWorld(blueprint, MAT);
    root.userData.worldScale = true;
    const report = inspectScene(root);
    assert.deepEqual(report.errors, [], theme);
    assert.deepEqual(report.warnings, [], theme);
    // Merged construction and instanced detail: a large map must not cost hundreds of draw calls.
    assert.ok(report.drawCalls <= 24, `${theme}: ${report.drawCalls} draw calls`);
    assert.ok(report.triangles <= 300000, `${theme}: ${report.triangles} triangles`);
    const lights = [];
    root.traverse(node => { if (node.isPointLight) lights.push(node); });
    assert.ok(lights.length >= 1 && lights.length <= 8, `${theme}: ${lights.length} local lights`);
    assert.ok(lights.every(light => !light.castShadow), 'local lights must not add shadow passes');
  }
  for (const id of new Set(requested)) assert.match(id, /^[a-z0-9_]+$/);
});

test('scenery beyond the level is counted, unshadowed and never framed', async () => {
  for (const theme of Object.keys(WORLD_THEMES)) {
    const root = await buildWorld({ v: 1, theme, size: 'large', seed: 11 }, MAT), terrain = WORLD_THEMES[theme].layout === 'terrain';
    let triangles = 0, draws = 0;
    const far = [];
    root.traverse(node => {
      if (!node.isMesh) return;
      draws++; triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3 * (node.isInstancedMesh ? node.count : 1);
      if (node.userData.excludeFromBBox) far.push(node);
    });
    // The whole frame, including what the scene report leaves out of the level's bounds.
    assert.ok(draws <= 28 && triangles <= 300000, `${theme}: ${draws} draws, ${Math.round(triangles)} triangles`);
    assert.equal(!!root.getObjectByName('terrain_horizon'), terrain, `${theme}: open levels reach the horizon; interiors have none`);
    if (!terrain) continue;
    assert.ok(far.length >= 1);
    // The sun's shadow map and the opening camera fit the playable level, not the hills.
    assert.ok(far.every(node => node.castShadow === false && node.userData.castShadow === false), theme);
    const horizon = new THREE.Box3().setFromObject(root.getObjectByName('terrain_horizon')).getSize(new THREE.Vector3());
    assert.ok(horizon.x > 2000, 'ground continues to the haze instead of ending at the play area');
    const seam = root.getObjectByName('terrain_horizon').geometry.attributes.position, land = new THREE.Box3().setFromObject(root.getObjectByName('terrain'));
    for (let i = 0; i < seam.count; i++) if (Math.max(Math.abs(seam.getX(i)), Math.abs(seam.getZ(i))) < land.max.x - 1) assert.ok(seam.getY(i) <= heightField({ v: 1, theme, size: 'large', seed: 11 })(seam.getX(i), seam.getZ(i)), 'far ground never pokes through the detailed terrain');
  }
});

test('interiors are enclosed and every level names its mood', async () => {
  for (const theme of Object.keys(WORLD_THEMES)) {
    const root = await buildWorld({ v: 1, theme, size: 'small', seed: 3 }, MAT);
    assert.equal(root.userData.atmosphere, WORLD_THEMES[theme].atmosphere);
    if (WORLD_THEMES[theme].layout === 'terrain') continue;
    const ceiling = root.getObjectByName('ceiling'), normal = ceiling.geometry.attributes.normal;
    assert.equal(ceiling.material.side, THREE.FrontSide, 'an overview from above still looks into the rooms');
    for (let i = 0; i < normal.count; i += 7) assert.ok(normal.getY(i) < -.99, 'the ceiling faces the player below it');
  }
});

test('a forest has ground cover and foliage, not bare soil under blobs', async () => {
  const root = await buildWorld({ v: 1, theme: 'forest', size: 'medium', seed: 7 }, MAT), layout = layoutWorld({ v: 1, theme: 'forest', size: 'medium', seed: 7 });
  const grass = root.getObjectByName('grass'), crowns = root.getObjectByName('tree_crowns');
  assert.ok(grass.count > 5000, `${grass.count} tufts`);
  assert.equal(grass.castShadow, false, 'thousands of blades in the shadow pass buy nothing');
  assert.ok(crowns.material.alphaTest > 0 && crowns.customDepthMaterial, 'leaf cards with a matching cutout shadow');
  // Nothing grows on the track or where the player starts and finishes.
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  for (let i = 0; i < grass.count; i += 13) {
    grass.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix);
    assert.ok(Math.hypot(at.x - layout.spawn.x, at.z - layout.spawn.z) >= 2.6 && Math.hypot(at.x - layout.exit.x, at.z - layout.exit.z) >= 3.4);
  }
});

test('a built level carries its own collision and ground as plain data', async () => {
  const blueprint = { v: 1, theme: 'forest', size: 'small', seed: 5 }, root = await buildWorld(blueprint, MAT), layout = layoutWorld(blueprint);
  assert.deepEqual(JSON.parse(JSON.stringify(root.userData)), root.userData, 'survives saving, cloning and GLB export');
  const parent = new THREE.Group();
  parent.add(root);
  assert.equal(worldColliders(parent).length, layout.colliders.length);
  assert.ok(worldColliders(parent).every(solid => solid.object === root));
  assert.equal(worldGround(parent)(3, -4), heightField(blueprint)(3, -4));
  const interior = await buildWorld({ v: 1, theme: 'dungeon', size: 'small', seed: 5 }, MAT);
  assert.equal(worldGround(interior), null, 'interiors are flat');
  const floor = new THREE.Box3().setFromObject(interior.getObjectByName('floor'));
  assert.ok(Math.abs(floor.max.y) < 1e-6, 'the floor is the y = 0 the game stands on');
});

test('terrain geometry matches the ground the player stands on', async () => {
  const blueprint = { v: 1, theme: 'snow', size: 'small', seed: 9 }, root = await buildWorld(blueprint, MAT), heightAt = heightField(blueprint);
  const position = root.getObjectByName('terrain').geometry.attributes.position;
  for (let i = 0; i < position.count; i += 97) assert.ok(Math.abs(position.getY(i) - heightAt(position.getX(i), position.getZ(i))) < 1e-4);
});

test('H.world explains a missing material library instead of failing inside construction', async () => {
  await assert.rejects(buildWorld({ v: 1, theme: 'forest', size: 'small', seed: 1 }), /H\.world\(blueprint, MAT\)/);
});

test('built-in actors stand on their origin, stay light and animate only their own parts', () => {
  for (const kind of ACTOR_KINDS) {
    const callbacks = [], actor = buildActor(kind, {}, callback => callbacks.push(callback));
    const box = new THREE.Box3().setFromObject(actor), report = inspectScene(actor);
    assert.deepEqual(report.errors, [], kind);
    assert.ok(box.min.y > -0.05, `${kind} sinks below its origin: ${box.min.y}`);
    assert.ok(report.drawCalls <= 5 && report.triangles <= 12000, `${kind}: ${report.drawCalls} draws, ${report.triangles} triangles`);
    for (const callback of callbacks) callback({ time: 1.3, deltaTime: 0.016 });
    assert.deepEqual(actor.position.toArray(), [0, 0, 0], `${kind}: gameplay owns the actor transform`);
    assert.deepEqual(actor.rotation.toArray().slice(0, 3), [0, 0, 0]);
  }
  assert.throws(() => buildActor('dragon'), /hero, sentinel/);
  assert.equal(actorSource('crystal', { color: 255 }), 'root.add(H.actor("crystal", {"color":255}));');
});

test('the trees a player walks beside are grown in full; the rest are thinnings of them', async () => {
  for (const [theme, size] of [['forest', 'large'], ['snow', 'medium'], ['desert', 'medium']]) {
    const blueprint = { v: 1, theme, size, seed: 11 }, root = await buildWorld(blueprint, MAT), layout = layoutWorld(blueprint);
    const named = name => root.getObjectByName(name), per = node => node.geometry.index.count / 3;
    const hero = named('tree_crowns'), mid = named('tree_crowns_mid'), low = named('tree_crowns_low'), far = named('tree_crowns_far');
    assert.ok(hero && mid, `${theme} has trees near and across the level`);
    // Detail is spent where it is seen: a few dozen full trees, then lighter ones.
    assert.ok(hero.count + (named('tree_crowns_b')?.count || 0) <= 30, `${theme}: ${hero.count} full trees`);
    assert.ok(per(hero) > per(mid) * 2 && (!low || per(mid) > per(low)), `${theme}: ${per(hero)} / ${per(mid)} / ${low && per(low)}`);
    const [a, bend, b] = layout.path, matrix = new THREE.Matrix4(), at = new THREE.Vector3();
    const toSegment = (p, u, v) => { const dx = v.x - u.x, dz = v.z - u.z, t = Math.max(0, Math.min(1, ((p.x - u.x) * dx + (p.z - u.z) * dz) / (dx * dx + dz * dz))); return Math.hypot(p.x - u.x - dx * t, p.z - u.z - dz * t); };
    const route = node => { let total = 0; for (let i = 0; i < node.count; i++) { node.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix); total += Math.min(toSegment(at, a, bend), toSegment(at, bend, b)); } return total / node.count; };
    assert.ok(route(hero) < route(mid), `${theme}: full trees stand ${route(hero)} m from the route, lighter ones ${route(mid)} m`);
    // Limbs and leaves share one wind, so a twig and its leaves move together.
    const trunks = named('tree_trunks');
    assert.ok(trunks.geometry.attributes.treeWind && hero.geometry.attributes.treeWind);
    assert.equal(hero.receiveShadow, true, 'a crown the player stands under is shaded by its own limbs and its neighbours');
    assert.equal(mid.receiveShadow, false, 'large distant cards keep their baked shade: the shadow map would stripe them');
    if (far) assert.equal(far.userData.excludeFromBBox, true);
    assert.equal(named('tree_cores'), undefined, 'limbs give a crown its body; no solid blob hides inside it');
  }
});

test('an island stands in a sea that is seen through and runs to the horizon', async () => {
  const blueprint = { v: 1, theme: 'island', size: 'medium', seed: 11 }, root = await buildWorld(blueprint, MAT), layout = layoutWorld(blueprint), level = WORLD_THEMES.island.sea.level;
  const sea = root.getObjectByName('sea'), far = sea.getObjectByName('water_horizon');
  assert.ok(waterUniforms(sea.material), 'the engine\'s water: depth, refraction and foam where it meets the beach');
  assert.equal(sea.position.y, level);
  assert.ok(far && new THREE.Box3().setFromObject(far).getSize(new THREE.Vector3()).x > 2000, 'no edge of the world');
  assert.ok(sea.userData.excludeFromBBox, 'the level is framed on its land');
  // There is a bed to see through the shallows, and it never rises back out of the water into hills.
  const bed = root.getObjectByName('terrain_horizon').geometry.attributes.position;
  for (let i = 0; i < bed.count; i++) if (Math.hypot(bed.getX(i), bed.getZ(i)) > layout.half * 2) assert.ok(bed.getY(i) < level - 1);
  // Grass and palms stay on dry land.
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), grass = root.getObjectByName('grass');
  for (let i = 0; i < grass.count; i += 7) { grass.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix); assert.ok(at.y > level + .5, `grass at ${at.y}`); }
  root.traverse(node => {
    if (!node.isInstancedMesh || !node.name.startsWith('tree_trunks')) return;
    for (let i = 0; i < node.count; i++) { node.getMatrixAt(i, matrix); assert.ok(at.setFromMatrixPosition(matrix).y > level, `${node.name} in the sea`); }
  });
  assert.ok(requested.includes('sand_01') && requested.includes('bark_willow'));
  assert.equal(root.userData.atmosphere, 'coast');
});
