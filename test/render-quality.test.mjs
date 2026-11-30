import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareGeneratedSurfaces, softenBoxEdges, fitDirectionalShadow, fitLevelOrbit } from '../src/components/gen3d/renderQuality.js';
import { surfacePixels, createSurfaceLibrary, surfaceKind } from '../src/components/gen3d/surfaceMaterials.js';

test('shallow levels fill the orbital preview without clipping at wide or constrained widths', () => {
  const bounds=new THREE.Box3(new THREE.Vector3(100,-1,-30),new THREE.Vector3(160,6,10));
  for(const aspect of [16/9,480/900]) {
    const frame=fitLevelOrbit(bounds,45,aspect);
    const camera=new THREE.PerspectiveCamera(45,aspect,.05,2500);
    camera.position.copy(frame.position);camera.lookAt(frame.target);camera.updateMatrixWorld();
    let extent=0;
    for(const x of [100,160]) for(const y of [-1,6]) for(const z of [-30,10]) {
      const point=new THREE.Vector3(x,y,z).project(camera);
      extent=Math.max(extent,Math.abs(point.x),Math.abs(point.y));
      assert.ok(point.z>=-1&&point.z<=1);
    }
    assert.ok(extent>.88&&extent<.9,'scene should fill about 89% of the limiting axis');
  }
});

test('generated lit surfaces participate in shadows without restyling glass or authored effects', () => {
  const root = new THREE.Group();
  const stone = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: .94 }));
  const glass = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshPhysicalMaterial({ transmission: .95 }));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshBasicMaterial({ transparent: true }));
  const proxy = stone.clone(); proxy.userData.castShadow = false;
  root.add(stone, glass, glow, proxy);
  prepareGeneratedSurfaces(root);
  assert.equal(stone.castShadow, true); assert.equal(stone.receiveShadow, true);
  assert.equal(glass.castShadow, false); assert.equal(glass.material.transmission, .95);
  assert.equal(glow.receiveShadow, false); assert.equal(proxy.castShadow, false);
  assert.equal(stone.material.roughness, .94);
});

test('plain boxes gain an edge that catches light, at the same size and place', () => {
  const root = new THREE.Group(), material = new THREE.MeshStandardMaterial();
  const plank = new THREE.Mesh(new THREE.BoxGeometry(1.2, .07, .3).translate(0, .4, 0), material);
  const stretched = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); stretched.scale.set(2, .1, .5); stretched.position.set(0, 1, 0);
  const twin = new THREE.Mesh(plank.geometry, material); twin.position.x = 2;
  root.add(plank, stretched, twin);
  const before = [plank, stretched].map(mesh => new THREE.Box3().setFromObject(mesh));
  assert.equal(softenBoxEdges(root), 3);
  [plank, stretched].forEach((mesh, i) => {
    const after = new THREE.Box3().setFromObject(mesh);
    assert.ok(after.min.distanceTo(before[i].min) < 1e-5 && after.max.distanceTo(before[i].max) < 1e-5, 'bounds are unchanged');
    assert.ok(mesh.geometry.attributes.position.count > 24 && mesh.geometry.attributes.uv, 'rounded, still textured');
    assert.equal(mesh.geometry.groups.length, 6, 'per-face materials still apply');
  });
  assert.equal(twin.geometry, plank.geometry, 'boxes that shared a geometry still share one');
  // The bevel is the same width on every axis of a stretched box: measure the corner cut in world space.
  stretched.updateWorldMatrix(true, false);
  const corner = new THREE.Vector3(), position = stretched.geometry.attributes.position, cut = new THREE.Vector3(Infinity, Infinity, Infinity);
  for (let i = 0; i < position.count; i++) {
    corner.fromBufferAttribute(position, i).applyMatrix4(stretched.matrixWorld);
    // On the top face, how far in from the +X and +Z sides the flat area starts.
    if (Math.abs(corner.y - 1.05) < 1e-6) { cut.x = Math.min(cut.x, 1 - corner.x); cut.z = Math.min(cut.z, .25 - corner.z); }
  }
  assert.ok(cut.x > 0 && Math.abs(cut.x - cut.z) < 1e-5, `bevel ${cut.x} by ${cut.z}`);
});

test('in a level a wall gets a mason\'s chamfer, not an edge sized to the whole map', () => {
  // Sized to the scene, the bevel of a 3 m wall in an 80 m level would be half a metre wide (a pillow), or none at all.
  const level = () => {
    const root = new THREE.Group(), material = new THREE.MeshStandardMaterial();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 3, .4), material), plank = new THREE.Mesh(new THREE.BoxGeometry(2.4, .05, .2), material), ground = new THREE.Mesh(new THREE.BoxGeometry(80, .5, 80), material);
    wall.position.set(0, 1.5, -10); plank.position.set(4, 1, 0); ground.position.y = -.25; root.add(wall, plank, ground);
    return { root, wall, plank };
  };
  // How far in from a +X side the flat front face of a box starts.
  const chamfer = (mesh, half) => { const at = mesh.geometry.attributes.position; let cut = Infinity; for (let i = 0; i < at.count; i++) if (Math.abs(at.getZ(i) - mesh.geometry.boundingBox.max.z) < 1e-6) cut = Math.min(cut, half - at.getX(i)); return cut; };
  const { root, wall, plank } = level();
  assert.equal(softenBoxEdges(root, { world: true }), 3);
  for (const mesh of [wall, plank]) mesh.geometry.computeBoundingBox();
  assert.ok(Math.abs(chamfer(wall, 3) - .035) < 1e-4, `a wall is eased by ${chamfer(wall, 3)} m`);
  assert.ok(chamfer(plank, 1.2) > .004 && chamfer(plank, 1.2) < .0061, 'a thin plank by a fraction of its thickness');
  assert.ok(Math.abs(wall.geometry.boundingBox.max.y - 1.5) < 1e-6, 'nothing changes size');
  // The same level without the hint: edges an object would get are far too wide to be a wall's.
  const plain = level(); softenBoxEdges(plain.root); plain.wall.geometry.computeBoundingBox();
  assert.ok(!(Math.abs(chamfer(plain.wall, 3) - .035) < .005));
  // A city of crates must not turn into a million triangles: beyond the budget boxes stay boxes.
  const crowd = new THREE.Group(), crates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 5000);
  crowd.add(crates);
  assert.equal(softenBoxEdges(crowd, { world: true, budget: 120000 }), 0);
  assert.equal(crates.geometry.attributes.position.count, 24);
});

test('deliberate shapes are not softened: reshaped, subdivided, paper-thin or marked sharp', () => {
  const material = new THREE.MeshStandardMaterial(), root = new THREE.Group();
  const tapered = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); tapered.geometry.attributes.position.setX(0, .2);
  tapered.geometry.computeBoundingBox();
  const subdivided = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), material);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(1, .0005, 1), material);
  const voxel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); voxel.userData.sharp = true;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.5), material);
  root.add(tapered, subdivided, sheet, voxel, ball);
  const geometries = root.children.map(mesh => mesh.geometry);
  assert.equal(softenBoxEdges(root), 0);
  assert.deepEqual(root.children.map(mesh => mesh.geometry), geometries);
  const blocks = new THREE.Group();
  for (let i = 0; i < 50; i++) { const block = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); block.position.x = i * 2; blocks.add(block); }
  assert.equal(softenBoxEdges(blocks, { budget: 960 }), 10, 'a build of many blocks stays within its triangle budget');
  blocks.userData.sharp = true;
  assert.equal(softenBoxEdges(blocks), 0, 'a whole build can opt out');
});

test('shadow coverage fits every corner of an off-centre level, not only the origin', () => {
  const scene = new THREE.Scene(), light = new THREE.DirectionalLight();
  const bounds = new THREE.Box3(new THREE.Vector3(100, -4, 80), new THREE.Vector3(220, 26, 170));
  light.position.set(10, 220, 220); bounds.getCenter(light.target.position);
  light.shadow.mapSize.set(4096, 4096); scene.add(light, light.target);
  fitDirectionalShadow(light, bounds); light.shadow.updateMatrices(light);
  for (const x of [100, 220]) for (const y of [-4, 26]) for (const z of [80, 170]) {
    const point = new THREE.Vector3(x,y,z).project(light.shadow.camera);
    assert.ok(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z)) <= 1);
  }
});

test('local PBR surfaces retain deterministic variation, correct colour spaces and shared maps', () => {
  const a = surfacePixels('stone', 2, 32), b = surfacePixels('stone', 3, 32);
  assert.deepEqual(a, surfacePixels('stone', 2, 32)); assert.notDeepEqual(a.color, b.color);
  assert.ok(new Set(a.roughness).size > 8); assert.ok(new Set(a.height).size > 8);
  const library = createSurfaceLibrary(THREE);
  const first = library.material('wood', { seed: 7, repeat: [2, 4], color: 0x664422 });
  const second = library.material('wood', { seed: 7, repeat: [2, 4] });
  assert.equal(first.map, second.map); assert.notEqual(first, second);
  assert.equal(first.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(first.bumpMap.colorSpace, THREE.NoColorSpace);
  assert.equal(first.roughnessMap.colorSpace, THREE.NoColorSpace);
  assert.deepEqual(first.map.repeat.toArray(), [2, 4]);
  assert.equal(first.color.getHex(), 0x664422);
  let disposed = false; first.map.addEventListener('dispose', () => { disposed = true; });
  library.dispose(); assert.equal(disposed, true);
});
test('normal relief is exportable, linear, neutral when disabled, and scales with physical tile size',()=>{
 const library=createSurfaceLibrary(THREE);
 const first=library.material('stone',{relief:.01,tileSize:1,resolution:128});
 const large=library.material('stone',{relief:.01,tileSize:2,resolution:128});
 const smooth=library.material('stone',{relief:0,resolution:128});
 assert.equal(first.normalMap.colorSpace,THREE.NoColorSpace);
 assert.equal(first.normalMap.image.width,128);
 assert.equal(large.normalScale.x,first.normalScale.x/2);
 assert.equal(smooth.normalScale.x,0);
 assert.equal(first.normalMap,large.normalMap,'normal strengths should not duplicate texture memory');
 library.dispose();
});

// A level was written for eleven minutes and then failed to build on `MAT.surface('dirt', ...)`: "Unknown surface: dirt".
test('a surface name the model invents is drawn as the nearest surface, and never fails a build', () => {
  for (const [said, drawn] of [['dirt', 'ground'], ['Packed Earth', 'ground'], ['gravel path', 'ground'], ['grass', 'ground'], ['beach sand', 'sand'], ['sandstone', 'stone'], ['cobblestone', 'stone'],
    ['weathered planks', 'wood'], ['rusted iron', 'metal'], ['canvas', 'fabric'], ['plaster', 'concrete'], ['stone', 'stone'], ['ground', 'ground']]) assert.equal(surfaceKind(said), drawn, said);
  const warned = [], warn = console.warn; console.warn = message => warned.push(String(message));
  try {
    assert.equal(surfaceKind('ectoplasm'), 'stone'); assert.equal(surfaceKind('ectoplasm'), 'stone');
    const dirt = createSurfaceLibrary(THREE, null).material('dirt', { resolution: 128, color: 0x6b4f2a });
    assert.equal(dirt.name, 'surface:ground');
    assert.ok(dirt.map && dirt.isMaterial);
    assert.equal(dirt.color.getHex(), 0x6b4f2a, 'the colour the scene gave it is kept');
  } finally { console.warn = warn; }
  assert.equal(warned.length, 1, 'a word nothing knows is said once, not on every use');
  assert.match(warned[0], /ectoplasm/);
});

test('parts drawn in one plane are told which is in front, so they do not flash through each other', async () => {
  const { settleCoplanar } = await import('../src/components/gen3d/renderQuality.js');
  // What a model writes: a floor flush with the ground, two roads crossing at one height, a rug on the floor, a panel
  // flush in a wall. Each pair is two faces at one depth, and the picture cannot choose between them.
  const paint = new THREE.MeshStandardMaterial({ color: 0x888888 }), asphalt = new THREE.MeshStandardMaterial({ color: 0x55555a }), wool = new THREE.MeshStandardMaterial({ color: 0xaa3333 });
  paint.onBeforeCompile = () => {};
  const part = (name, material, size, at) => { const made = new THREE.Mesh(new THREE.BoxGeometry(...size), material); made.name = name; made.position.set(...at); return made; };
  const root = new THREE.Group();
  const ground = part('ground', paint, [100, 1, 100], [0, -.5, 0]), floor = part('floor', paint, [10, 1, 10], [5, -.5, 5]);
  const north = part('road_ns', asphalt, [4, .06, 60], [-20, .03, 0]), east = part('road_ew', asphalt, [60, .06, 4], [-20, .03, 0]), far = part('road_far', asphalt, [4, .06, 20], [40, .03, -30]);
  const rug = part('rug', wool, [2, .02, 3], [5, .01, 5]), crate = part('crate', paint, [1, 1, 1], [30, .5, 30]);
  const wall = part('wall', paint, [8, 3, .3], [30, 1.5, -20]), panel = part('panel', paint, [2, 1, .3], [30, 1.5, -20]), plaque = part('plaque', paint, [1, .5, .1], [32.5, 2.2, -19.9]);
  // Turned on a slant, its faces are in no plane the others share: left alone.
  const slanted = part('ramp', paint, [3, .06, 6], [-40, .03, 40]); slanted.rotation.x = .3;
  root.add(ground, floor, north, east, far, rug, crate, wall, panel, plaque, slanted);
  const top = node => new THREE.Box3().setFromObject(node).max.y, front = node => new THREE.Box3().setFromObject(node).max.z, back = node => new THREE.Box3().setFromObject(node).min.z;
  const changed = settleCoplanar(root);
  assert.ok(changed >= 6, `${changed} parts were changed`);
  for (const still of [ground, crate, wall, slanted]) assert.ok(Math.abs(still.position.y - { ground: -.5, crate: .5, wall: 1.5, ramp: .03 }[still.name]) < 1e-9 && still.scale.z === 1, `${still.name} is behind, or touches nothing, and stays as it was`);
  const proud = top(floor) - top(ground) + 1e-9;
  assert.ok(proud >= .002 && proud <= .02, `the floor stands ${(proud * 1000).toFixed(1)} mm proud of the ground it was flush with: seen, and not seen as a step`);
  assert.ok(Math.abs(top(north) - top(east)) >= .0019, 'where two roads cross, one of them is the one that shows');
  assert.ok(front(plaque) - front(wall) >= .0029 && Math.abs(back(plaque) - (-19.95)) < .02, 'a plaque flush with the face of a wall comes forward of it');
  assert.ok(front(panel) > front(wall) && back(panel) < back(wall), 'a panel flush on both sides of a wall is made that much thicker, and shows on both');
  // Lying a little over something broader: nearer in the depth of the picture, where the material is the part's own to change.
  assert.equal(wool.polygonOffset, true, 'a rug of its own wool');
  assert.ok(wool.polygonOffsetUnits < 0 && wool.polygonOffsetFactor < 0);
  assert.equal(asphalt.polygonOffset, true, 'roads, which all lie on the ground');
  assert.equal(paint.polygonOffset, false, 'the paint the ground wears too is left alone: nothing would be in front of anything');
  // No material was copied: one waiting for its photograph, or carrying a shader, is still the one on the part.
  assert.equal(floor.material, paint); assert.equal(typeof floor.material.onBeforeCompile, 'function'); assert.equal(far.material, asphalt);
  assert.equal(settleCoplanar(root), 0, 'and asking twice changes nothing');
  // On land that was shaped there is no flat part to lie on: the land says how high it stands.
  const gravel = new THREE.MeshStandardMaterial({ color: 0x999999 }), strip = part('strip', gravel, [3, .05, 12], [0, 4.03, 0]), alone = new THREE.Group(); alone.add(strip, part('post', paint, [.2, 2, .2], [9, 5, 9]));
  assert.equal(settleCoplanar(alone, { under: () => 4 }), 1);
  assert.equal(gravel.polygonOffset, true);
});

test('a camera gives up near sight it has no use for, and inside a level keeps ten centimetres', async () => {
  const { nearPlaneFor } = await import('../src/components/gen3d/renderQuality.js');
  // Depth is spent near the near plane. Five centimetres of it from a hundred metres up leaves nothing to tell a road from the grass.
  assert.equal(nearPlaneFor(0), .1, 'walking the level');
  assert.ok(nearPlaneFor(100) >= 2 && nearPlaneFor(100) <= 4, 'hanging over it');
  assert.ok(nearPlaneFor(6) < 6 * .6, 'never past what the camera is about to reach');
  assert.equal(nearPlaneFor(NaN), .1); assert.equal(nearPlaneFor(1e6), 4);
});

test('the performance setting says how much a scene is made of, not only how it is drawn', async () => {
  // Every tier used to draw the same triangles, so "low" was as slow as "high" wherever the scene itself was the cost.
  const { GEOMETRY, geometryFor } = await import('../src/components/gen3d/renderQuality.js');
  const { treePlanter, TREE_BUDGET } = await import('../src/components/gen3d/vegetation.js');
  const { scatterCover } = await import('../src/components/gen3d/groundCover.js');
  const { shapeTerrain } = await import('../src/components/gen3d/terrain.js');
  const { bringWildlife } = await import('../src/components/gen3d/wildlife.js');
  const tiers = ['low', 'medium', 'high', 'ultra'].map(name => GEOMETRY[name]);
  for (let i = 1; i < tiers.length; i++) {
    const less = tiers[i - 1], more = tiers[i];
    assert.ok(more.trees.hero > less.trees.hero && more.trees.mid > less.trees.mid && more.cover > less.cover && more.life > less.life && more.bevels > less.bevels, 'each setting has more of everything than the one below');
    assert.ok(more.land < less.land && more.shadows <= less.shadows, 'and cuts its land finer, and draws its shadows at least as often');
  }
  assert.deepEqual({ ...GEOMETRY.high.trees }, { ...TREE_BUDGET }, 'high is what everything was tuned at');
  assert.deepEqual([GEOMETRY.high.cover, GEOMETRY.high.land, GEOMETRY.high.life], [1, 1, 1]);
  assert.equal(GEOMETRY.ultra.shadows, 1, 'only the top setting draws the sun\'s shadow every frame');
  assert.equal(geometryFor('nonsense'), GEOMETRY.high);

  const triangles = node => { let sum = 0; node.traverse(part => { if (part.isMesh) sum += (part.geometry.index ? part.geometry.index.count : part.geometry.attributes.position.count) / 3 * (part.isInstancedMesh ? part.count : 1); }); return sum; };
  const spots = Array.from({ length: 120 }, (_, i) => [(i % 12) * 6 - 33, 0, Math.floor(i / 12) * 6 - 27]);
  const wood = name => treePlanter({ budget: GEOMETRY[name].trees }).trees('broadleaf', spots);
  const stands = Object.fromEntries(['low', 'high', 'ultra'].map(name => [name, wood(name)]));
  const full = stand => stand.children.filter(lot => lot.name === 'tree_trunks' || lot.name === 'tree_trunks_b').reduce((sum, lot) => sum + lot.count, 0);
  assert.deepEqual([full(stands.low), full(stands.high), full(stands.ultra)], [8, 40, 90], 'so many trees of a wood are modelled in full');
  for (const stand of Object.values(stands)) assert.equal(stand.children.filter(lot => /^tree_trunks/.test(lot.name)).reduce((sum, lot) => sum + lot.count, 0), 120, 'and every tree is still there');
  assert.ok(triangles(stands.low) < triangles(stands.high) * .6 && triangles(stands.high) < triangles(stands.ultra), 'a wood on the low setting is well under the triangles of the same wood on high');

  const meadow = () => { const root = new THREE.Group(), ground = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 80), new THREE.MeshStandardMaterial({ color: 0x5fa043 })); ground.name = 'ground'; ground.position.y = -.5; ground.userData.groundFrom = 'grass'; root.add(ground); root.updateMatrixWorld(true); return { root, ground }; };
  const grown = density => scatterCover(meadow().root, { seed: 'source:4', density }).tufts;
  assert.ok(grown(.35) < grown(1) * .5 && grown(.35) > 0 && grown(1.6) > grown(1) * 1.3, `grass is scattered as thick as the setting says: ${grown(.35)}, ${grown(1)}, ${grown(1.6)} tufts`);

  const cut = coarse => { const { root, ground } = meadow(); shapeTerrain(root, { coarse }); return ground.geometry.index.count / 3; };
  assert.ok(cut(1.6) < cut(1) * .6 && cut(.75) > cut(1) * 1.3, `and land is cut as fine: ${cut(1.6)}, ${cut(1)}, ${cut(.75)} triangles`);

  const herd = plenty => { const { root } = meadow(); const life = bringWildlife(root, { seed: 'source:4', plenty }); return life ? Object.values(life.counts ?? {}).reduce((sum, n) => sum + n, 0) : 0; };
  assert.ok(herd(.5) > 0 && herd(.5) < herd(1) && herd(1) <= herd(1.3), `a level has fewer animals on low, and never none of what it would have: ${herd(.5)}, ${herd(1)}, ${herd(1.3)}`);
});
