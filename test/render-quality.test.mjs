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
