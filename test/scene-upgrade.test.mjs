import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSurfaceLibrary } from '../src/components/gen3d/surfaceMaterials.js';
import { GROUND_TILE, aboutOpenWater, wantsSea, holdsBroadWater, drawnGround, sheetCover, findBlobTrees, findBlockRocks, findPlainGround, findPlainSurfaces, findWaterSheets, groundKind, joinWater, keepsAuthoredLook, keepsAuthoredScene, layBackdropSea, openSeas, settleBackdrop, settlePonds, soundSeas, surfaceKind, upgradeGround, upgradeRocks, upgradeSurfaces, upgradeTrees, upgradeWater, findBoxVehicles, upgradeVehicles } from '../src/components/gen3d/sceneUpgrade.js';
import { rockMaker } from '../src/components/gen3d/rocks.js';
import { treePlanter } from '../src/components/gen3d/vegetation.js';
import { FALL_LAYERS, fallUniforms, waterSurface, waterUniforms } from '../src/components/gen3d/water.js';
import { createWalkSurface } from '../src/components/gen3d/walkSurface.js';
import { resolveMaterial } from '../src/components/gen3d/materialCatalogue.js';

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const mesh = (geometry, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); return made; };

// A tree the way a model draws one: a brown stick with a green ball on it.
function blobTree(x, z, { ground = 1, names = ['', ''], crown = new THREE.IcosahedronGeometry(1.6, 1), leaf = 0x2e8b3d } = {}) {
  const tree = new THREE.Group();
  tree.add(mesh(new THREE.CylinderGeometry(.25, .35, 3, 8), matte(0x7a5230), names[0], [0, 1.5, 0]), mesh(crown, matte(leaf, { flatShading: true }), names[1], [0, 4, 0]));
  tree.position.set(x, ground, z);
  return tree;
}

// The island a model writes when asked for one: a flat blue sheet, a green disc, sand, and balls on sticks. Nothing is named.
function island({ trees = [[-8, 4], [6, -5], [10, 9]] } = {}) {
  const root = new THREE.Group();
  const sea = mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x4fa8d8, transparent: true, opacity: .8, roughness: .2 }), '', [0, -.2, 0]);
  sea.rotation.x = -Math.PI / 2;
  const land = mesh(new THREE.CylinderGeometry(30, 32, 2, 48), matte(0x5fa043));
  const beach = mesh(new THREE.CylinderGeometry(9, 9, .1, 32), matte(0xe2c98f), '', [18, 1.05, 0]);
  root.add(sea, land, beach, ...trees.map(([x, z]) => blobTree(x, z)));
  root.userData.worldScale = true;
  return { root, sea, land, beach };
}

const surfaces = root => { const found = []; root.traverse(node => { if (node.isMesh && node.visible && waterUniforms(node.material) && node.name !== 'water_horizon') found.push(node); }); return found; };
// Which way a mesh faces once it is placed: its first triangle that has any area (a disc starts with slivers at its centre).
const facing = node => {
  node.updateWorldMatrix(true, false);
  const at = node.geometry.attributes.position, index = node.geometry.index, total = index ? index.count : at.count;
  const pick = i => new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(node.matrixWorld);
  for (let i = 0; i + 2 < total; i += 3) {
    const [a, b, c] = [pick(i), pick(i + 1), pick(i + 2)], normal = b.sub(a).cross(c.sub(a));
    if (normal.length() > 1e-9) return normal.normalize();
  }
  return new THREE.Vector3();
};
const scanned = async id => { const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() }); material.name = `scanned:${id}`; return material; };

test('the flat blue sheet a level stands in becomes water that is seen through, over the same area', () => {
  const { root, sea } = island();
  assert.equal(upgradeWater(root), 1);
  const [water] = surfaces(root), was = new THREE.Box3().setFromObject(sea), now = new THREE.Box3().setFromObject(water);
  assert.ok(water, 'the engine surface: depth, refraction, foam at the shore');
  assert.ok(was.min.distanceTo(now.min) < 1e-3 && was.max.distanceTo(now.max) < 1e-3, 'same footprint, same level');
  assert.ok(facing(water).y > .99, 'it faces the sky');
  assert.ok(water.geometry.attributes.position.count > 400, 'cut finely enough to carry waves');
  // The sheet the scene made stays in the graph: its own animation and gameplay still find it. It is only not drawn or picked.
  assert.equal(sea.parent, root);
  assert.equal(sea.visible, false);
  assert.equal(sea.userData.retired, 'water');
  assert.equal(new THREE.Raycaster(new THREE.Vector3(100, 50, 100), new THREE.Vector3(0, -1, 0)).intersectObject(sea).length, 0);
  assert.equal(upgradeWater(root), 0, 'a scene is upgraded once');
  assert.deepEqual(JSON.parse(JSON.stringify(sea.userData)), sea.userData);
});

test('water is the hue it was painted, deep enough to read as water', () => {
  // Sky blue stays a blue sea. A green sheet is water only if the scene calls it water, and then it stays a green lake.
  for (const [painted, low, high] of [[0x4fa8d8, .5, .62], [0x3f8f6a, .39, .5]]) {
    const { root, sea } = island(); sea.material.color.set(painted); sea.name = 'lake';
    upgradeWater(root);
    const tint = waterUniforms(surfaces(root)[0].material).uWaterTint.value.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    assert.ok(tint.h >= low && tint.h <= high, `${painted.toString(16)} gives hue ${tint.h}`);
  }
});

test('a sheet laid face down, a slab and a disc all make water that faces up at their top', () => {
  const flipped = island(); flipped.sea.rotation.x = Math.PI / 2;
  upgradeWater(flipped.root);
  assert.ok(facing(surfaces(flipped.root)[0]).y > .99, 'a model that turned its plane the wrong way still gets a sea, not its underside');

  const slab = island(); slab.root.remove(slab.sea);
  const block = mesh(new THREE.BoxGeometry(300, 4, 300), matte(0x2f7fb8, { roughness: .3 }), 'ocean', [0, -2.2, 0]); slab.root.add(block);
  assert.equal(upgradeWater(slab.root), 1);
  const top = new THREE.Box3().setFromObject(surfaces(slab.root)[0]);
  assert.ok(Math.abs(top.max.y + .2) < 1e-3 && top.max.y - top.min.y < 1e-3, 'the surface lies on the top of the slab');

  const round = island(); round.root.remove(round.sea);
  round.root.add(mesh(new THREE.CylinderGeometry(120, 120, .5, 64), matte(0x2f7fb8, { roughness: .3 }), 'Sea', [0, -.5, 0]));
  assert.equal(upgradeWater(round.root), 1);
  const disc = surfaces(round.root)[0], reach = new THREE.Box3().setFromObject(disc).getSize(new THREE.Vector3());
  assert.ok(Math.abs(reach.x - 240) < 1 && facing(disc).y > .99, 'a round sea stays round');
});

test('a painted foam layer lying on the water is dropped; the surface has its own', () => {
  const { root, sea } = island(), layer = mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x7fc4e8, transparent: true, opacity: .3 }), 'water_shimmer', [0, -.15, 0]);
  layer.rotation.x = -Math.PI / 2; root.add(layer);
  assert.equal(upgradeWater(root), 1);
  assert.equal(surfaces(root).length, 1);
  assert.equal(sea.visible || layer.visible, false);
});

test('only what stands for open water is taken: not a floor indoors, a glass table or a solar panel', () => {
  // On a single object nothing is guessed from colour: a blue glass top is furniture.
  const table = new THREE.Group(), glass = new THREE.MeshPhysicalMaterial({ color: 0x4f9fd8, transparent: true, opacity: .5, roughness: .05 });
  table.add(mesh(new THREE.BoxGeometry(2, .05, 1), glass, '', [0, .8, 0]), mesh(new THREE.CylinderGeometry(.04, .04, .8), matte(0x333333), '', [-.9, .4, .4]));
  assert.equal(findWaterSheets(table, { strict: true }).length, 0);
  // Named for what it is, it is water on an object too: a fountain's pool, a pond in a diorama.
  const pool = mesh(new THREE.CylinderGeometry(.6, .6, .02, 32), matte(0x3d8fc0, { roughness: .2 }), 'pond_water', [3, .3, 0]); table.add(pool);
  assert.deepEqual(findWaterSheets(table, { strict: true }).map(found => found.node), [pool]);

  // In a level, small blue things and things named for something else stay as made.
  const { root } = island();
  root.add(mesh(new THREE.BoxGeometry(2, .05, 1), glass, '', [0, 1.9, 0]), mesh(new THREE.BoxGeometry(60, .1, 60), matte(0x2f6fb8, { roughness: .3 }), 'solar_panel_array', [0, 9, 0]),
    mesh(new THREE.BoxGeometry(8, .2, 3), matte(0x8a6a44), 'dock', [31, .1, 0]));
  assert.equal(findWaterSheets(root).length, 1);

  // Indoors a blue floor is a floor.
  const hall = new THREE.Group(); hall.userData.atmosphere = 'dungeon';
  const floor = mesh(new THREE.PlaneGeometry(40, 40), matte(0x3f6fd0, { roughness: .2 })); floor.rotation.x = -Math.PI / 2;
  hall.add(floor, mesh(new THREE.BoxGeometry(40, 6, 1), matte(0x777777), '', [0, 3, -20]));
  assert.equal(findWaterSheets(hall).length, 0);
  floor.name = 'water'; assert.equal(findWaterSheets(hall).length, 1, 'unless the scene says it is water');
  // A slope and a wall are not level sheets, and nothing takes a blue ramp or a blue wall for water unless it says so.
  const ramp = new THREE.Group(), tilted = mesh(new THREE.PlaneGeometry(40, 40), matte(0x3f8fd0, { roughness: .2 })); tilted.rotation.x = -1;
  const wall = mesh(new THREE.PlaneGeometry(40, 20), matte(0x3f8fd0, { roughness: .2 }), '', [0, 10, -30]);
  ramp.add(tilted, wall, mesh(new THREE.BoxGeometry(60, 1, 60), matte(0x777777), '', [0, -20, 0]));
  assert.equal(findWaterSheets(ramp).length, 0);
});

test('water that surrounds the land runs on to the horizon without widening what the camera and the sun fit', () => {
  const { root, land } = island(), pond = mesh(new THREE.CylinderGeometry(3, 3, .02, 32), matte(0x3d8fc0, { roughness: .2 }), 'pond', [-12, 1.02, -10]);
  root.add(pond);
  assert.equal(upgradeWater(root), 2);
  assert.equal(openSeas(root), 1, 'the sea, not the pond on the island');
  const sea = surfaces(root).find(node => new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).x > 100), far = sea.getObjectByName('water_horizon');
  assert.ok(far, 'no edge of the world where a 400 m sheet stops');
  assert.ok(new THREE.Box3().setFromObject(far).getSize(new THREE.Vector3()).x > 2000);
  assert.equal(far.material, sea.material, 'one water, one draw state');
  // The level is framed and shadowed on its land.
  assert.ok(sea.userData.excludeFromBBox && far.userData.excludeFromBBox && far.castShadow === false);
  assert.equal(surfaces(root).find(node => node !== sea).userData.excludeFromBBox, undefined, 'a pond is part of the place');
  assert.equal(openSeas(root), 0, 'opened once');
  assert.ok(land.visible);
});

// An island park as a model lays it out: a drum for land with a square lawn over it, trunks, a jetty under the water, and the sea however it chose to make it.
function park(sea, { group = '' } = {}) {
  const root = new THREE.Group(); root.userData.worldScale = true;
  root.add(mesh(new THREE.CylinderGeometry(30, 30, 6, 48), matte(0x6b5a3a), 'island', [0, -2, 0]));
  const lawn = mesh(new THREE.PlaneGeometry(56, 56), matte(0x4a7a3a), 'lawn', [0, 1.02, 0]); lawn.rotation.x = -Math.PI / 2; root.add(lawn);
  for (const [x, z] of [[10, -12], [14, -10], [12, -15]]) root.add(mesh(new THREE.CylinderGeometry(.3, .4, 12, 8), matte(0x5a3a1a), '', [x, 7, z]));
  root.add(mesh(new THREE.BoxGeometry(12, .2, 8), matte(0x8a7a5a), 'jetty', [-20, -1, 30]));
  if (group) { const holder = new THREE.Group(); holder.name = group; holder.add(sea); root.add(holder); } else root.add(sea);
  return root;
}
const seaBlue = (extra = {}) => new THREE.MeshStandardMaterial({ color: 0x1e6fb0, roughness: .8, ...extra });
const seeThrough = () => seaBlue({ transparent: true, opacity: .7, roughness: .2 });
const laid = (geometry, material, name = '', y = 0) => { const made = mesh(geometry, material, name, [0, y, 0]); made.rotation.x = -Math.PI / 2; return made; };
const horizons = root => { let count = 0; root.traverse(node => { if (node.name === 'water_horizon') count++; }); return count; };

test('the sea is the sea whatever it was kept in, called or modelled as', () => {
  const named = (name, material = seeThrough()) => laid(new THREE.PlaneGeometry(120, 120), material, name);
  const waterMat = seeThrough(); waterMat.name = 'waterMat';
  const seas = {
    'kept in a group called terrain': park(named('water'), { group: 'terrain' }),
    'unnamed, in a group called world_base': park(named(''), { group: 'world_base' }),
    'given a material called waterMat, which is not a mat': park(named('ocean_plane', waterMat)),
    'called water_base and seen through': park(named('water_base')),
    'painted the green of a sea': park(named('sea', matte(0x2e8b57))),
    'a slab twenty metres deep, named': park(mesh(new THREE.BoxGeometry(120, 20, 120), seeThrough(), 'sea', [0, -10, 0])),
    'a slab twenty metres deep, unnamed and matte': park(mesh(new THREE.BoxGeometry(120, 20, 120), seaBlue(), '', [0, -10, 0])),
    'a slab cut into segments': park(mesh(new THREE.BoxGeometry(120, 1, 120, 20, 1, 20), seeThrough(), 'ocean', [0, -.5, 0])),
    'a polygon': park(laid(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-60, -60), new THREE.Vector2(60, -60), new THREE.Vector2(60, 60), new THREE.Vector2(-60, 60)])), seeThrough(), 'water')),
  };
  for (const [how, root] of Object.entries(seas)) {
    assert.equal(upgradeWater(root), 1, `water ${how}`);
    assert.equal(openSeas(root), 1, `open sea ${how}`);
    assert.equal(horizons(root), 1, `to the horizon ${how}`);
    const [sea] = surfaces(root), box = new THREE.Box3().setFromObject(sea, true);
    // Its top is where the top of what was modelled was, and a block of sea leaves no walls behind.
    assert.ok(Math.abs(new THREE.Box3().copy(sea.geometry.boundingBox).applyMatrix4(sea.matrixWorld).max.y) < 1e-6, `level kept ${how}`);
    assert.ok(box.getSize(new THREE.Vector3()).x > 2000, `no edge ${how}`);
    root.traverse(node => { if (node.isMesh && node.visible && !waterUniforms(node.material)) assert.ok(new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).x < 100, `${node.name} is not a block of sea left standing ${how}`); });
  }
});

test('what is named after water and is not its surface stays as it was made', () => {
  // The floor of the ocean is a floor, and sand called the sea's ground is sand.
  for (const [name, material] of [['ocean_floor', seeThrough()], ['sea_ground', matte(0xd9cfa8)], ['water_base', matte(0x3a6ea8)]]) {
    assert.equal(findWaterSheets(park(laid(new THREE.PlaneGeometry(120, 120), material, name, -3))).length, 0, name);
  }
  // A group named for a thing still says what its parts are: the blue glass of a solar array is not a pond.
  assert.equal(findWaterSheets(park(mesh(new THREE.BoxGeometry(60, .1, 60), seaBlue({ roughness: .2 }), '', [0, 14, 0]), { group: 'solar_panel_array' })).length, 0);
  // A tank of water as tall as it is wide is a volume to look into, not a sheet.
  assert.equal(findWaterSheets(park(mesh(new THREE.BoxGeometry(6, 4, 6), seeThrough(), 'water', [0, 3, 0]))).length, 0);
  // A blue canopy over the whole place has the place under it, not standing in it.
  assert.equal(findWaterSheets(park(mesh(new THREE.BoxGeometry(120, .2, 120), seaBlue(), '', [0, 14, 0]))).length, 0);
});

test('engine water laid over a block, a disc or a polygon still runs on to the horizon', () => {
  // FLUID.oceanWater takes whatever geometry it is handed. Only a rectangle or a disc can be carried on, so any
  // other sheet that turns out to be the sea is laid again over all it covered.
  const made = {
    block: () => { const sea = waterSurface(new THREE.BoxGeometry(120, 1, 120), { color: 0x1e6fb0 }); sea.position.y = -.5; return sea; },
    disc: () => { const sea = waterSurface(new THREE.CircleGeometry(70, 64), { color: 0x1e6fb0 }); sea.rotation.x = -Math.PI / 2; return sea; },
    polygon: () => { const sea = waterSurface(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-60, -60), new THREE.Vector2(60, -60), new THREE.Vector2(0, 70)])), { color: 0x1e6fb0 }); sea.rotation.x = -Math.PI / 2; return sea; },
  };
  for (const [shape, make] of Object.entries(made)) {
    const sea = make(), root = park(sea);
    assert.equal(openSeas(root), 1, shape);
    assert.ok(['PlaneGeometry', 'RingGeometry'].includes(sea.geometry.type), `${shape} is laid as a ${sea.geometry.type}`);
    const top = new THREE.Box3().copy(sea.geometry.boundingBox).applyMatrix4(sea.matrixWorld);
    assert.ok(Math.abs(top.max.y) < 1e-6 && top.max.y - top.min.y < 1e-6, `${shape}: one level sheet at the water's level`);
    assert.ok(top.max.x - top.min.x >= 119, `${shape} still covers what it covered`);
    assert.equal(horizons(root), 1);
    // Cut finely enough again for the swell it had.
    assert.ok(waterUniforms(sea.material).uWaterHeave.value.x === 1, `${shape} carries its waves`);
  }
  // A lake with ground reaching out from under it keeps the outline it was drawn with.
  const lake = made.polygon(), shore = park(lake);
  shore.add(mesh(new THREE.BoxGeometry(400, 1, 400), matte(0x5a7a3a), 'ground', [0, -1.5, 0]));
  assert.equal(openSeas(shore), 0);
  assert.equal(lake.geometry.type, 'ShapeGeometry');
});

test('a ball on a stick becomes a grown tree of the same height on the same spot', async () => {
  const { root } = island(), planter = treePlanter({ scanned });
  const drawn = findBlobTrees(root);
  assert.equal(drawn.length, 3);
  assert.equal(upgradeTrees(root, { plant: planter.trees }), 3);
  await planter.settled();
  const stand = root.getObjectByName('trees_broadleaf'), trunks = stand.getObjectByName('tree_trunks'), matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  assert.deepEqual(stand.userData.trees, { kind: 'broadleaf', count: 3 });
  const spots = [];
  stand.traverse(node => { if (node.isInstancedMesh && node.name.startsWith('tree_trunks')) for (let i = 0; i < node.count; i++) { node.getMatrixAt(i, matrix); spots.push(at.setFromMatrixPosition(matrix).clone()); } });
  for (const tree of drawn) assert.ok(spots.some(spot => Math.hypot(spot.x - tree.base.x, spot.z - tree.base.z) < 1e-3 && Math.abs(spot.y - tree.base.y) < .3), `a tree grows at ${JSON.stringify(tree.base)}`);
  // As tall as what it replaces: the level's proportions are the author's.
  const height = new THREE.Box3().setFromObject(stand).max.y - 1;
  assert.ok(Math.abs(height - drawn[0].height) < drawn[0].height * .12, `${height} m for a ${drawn[0].height} m stand-in`);
  assert.ok(trunks.material.map, 'bark is photographed');
  let hidden = 0, kept = 0;
  root.traverse(node => { if (node.userData.retired === 'tree') { hidden++; assert.equal(node.visible, false); } else if (node.isMesh && node.geometry.type === 'IcosahedronGeometry') kept++; });
  assert.equal(hidden, 6, 'three sticks and three balls are no longer drawn');
  assert.equal(kept, 0);
  assert.equal(upgradeTrees(root, { plant: planter.trees }), 0);
});

test('the shape and the name of a stand-in decide the tree that replaces it', () => {
  const root = new THREE.Group();
  const fir = blobTree(0, 0, { crown: new THREE.ConeGeometry(1.4, 3.5, 8) });
  // A conifer is usually three cones stacked up the trunk; all of them go with it.
  fir.add(mesh(new THREE.ConeGeometry(1.1, 2.6, 8), matte(0x2e8b3d), '', [0, 5.6, 0]), mesh(new THREE.ConeGeometry(.7, 1.8, 8), matte(0x2e8b3d), '', [0, 7, 0]));
  const palm = blobTree(12, 0, { names: ['PalmTrunk', 'PalmLeaves'], crown: new THREE.SphereGeometry(1.5, 12, 8) });
  const oak = blobTree(24, 0, { names: ['trunk', 'canopy'], leaf: 0xd9772b });
  root.add(fir, palm, oak);
  const found = findBlobTrees(root).sort((a, b) => a.base.x - b.base.x);
  assert.deepEqual(found.map(tree => tree.kind), ['pine', 'palm', 'broadleaf']);
  assert.equal(found[0].parts.length, 4);
  assert.ok(found[0].height > 7.5, 'the height is that of the whole stack');
  // Autumn leaves named as leaves are leaves, and keep their colour.
  const autumn = new THREE.Color(found[2].color);
  assert.ok(autumn.r > autumn.g && autumn.g > autumn.b);
  const planter = treePlanter();
  assert.equal(upgradeTrees(root, { plant: planter.trees }), 3);
  for (const kind of ['pine', 'palm', 'broadleaf']) assert.equal(root.getObjectByName(`trees_${kind}`).userData.trees.count, 1);
});

test('what is not scenery is left exactly as it was made', () => {
  // A decorated tree is the subject of its scene.
  const festive = new THREE.Group(), decorated = blobTree(0, 0, { crown: new THREE.ConeGeometry(1.6, 4, 12) });
  decorated.add(mesh(new THREE.SphereGeometry(.12), matte(0xd02020, { metalness: .9, roughness: .2 }), 'bauble', [.5, 3.6, .4]));
  festive.add(decorated);
  assert.equal(findBlobTrees(festive).length, 0);
  // A street lamp, a balloon on a post and a gem on a staff are not trees, whatever their colours.
  const street = new THREE.Group();
  street.add(mesh(new THREE.CylinderGeometry(.06, .06, 3), matte(0x555555, { metalness: .8 }), '', [0, 1.5, 0]), mesh(new THREE.SphereGeometry(.3), matte(0xfff2c0, { emissive: 0xfff2c0, emissiveIntensity: 2 }), '', [0, 3.2, 0]));
  street.add(mesh(new THREE.CylinderGeometry(.05, .05, 1, 8), matte(0x7a5230), '', [5, .5, 0]), mesh(new THREE.SphereGeometry(.6), matte(0x30b040), '', [5, 4, 0]));
  street.add(mesh(new THREE.CylinderGeometry(.03, .03, 1.6, 8), matte(0x7a5230), '', [9, .8, 0]), mesh(new THREE.OctahedronGeometry(.1), new THREE.MeshPhysicalMaterial({ color: 0x30d060, transmission: 1 }), '', [9, 1.7, 0]));
  assert.equal(findBlobTrees(street).length, 0);
  // A knob on a staff is far too slight for a crown, in a level as on an object.
  const staff = new THREE.Group();
  staff.add(mesh(new THREE.CylinderGeometry(.03, .03, 1.6, 8), matte(0x7a5230), '', [0, .8, 0]), mesh(new THREE.SphereGeometry(.08), matte(0x30a040), '', [0, 1.62, 0]));
  assert.equal(findBlobTrees(staff).length, 0);
  // On a single object one unnamed ball on a stick may be a lollipop, a mace or a signpost. Two of them, or one that says tree, are vegetation.
  const lone = new THREE.Group(); lone.add(blobTree(0, 0, { ground: 0 }));
  assert.equal(findBlobTrees(lone, { strict: true }).length, 0);
  assert.equal(findBlobTrees(lone).length, 1, 'in a level the same shape is a tree');
  const diorama = new THREE.Group(); diorama.add(blobTree(0, 0, { ground: 0 }), blobTree(5, 0, { ground: 0 }));
  assert.equal(findBlobTrees(diorama, { strict: true }).length, 2);
  const bonsai = new THREE.Group(); bonsai.add(blobTree(0, 0, { ground: 0, names: ['bonsai_trunk', 'bonsai_foliage'] }));
  assert.equal(findBlobTrees(bonsai, { strict: true }).length, 1);
  // Instanced trees are replaced as a whole forest or not at all: half a mesh cannot be hidden.
  const forest = new THREE.Group(), sticks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.25, .3, 3), matte(0x7a5230), 3), balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5), matte(0x2e8b3d), 3), pose = new THREE.Object3D();
  [0, 8, 16].forEach((x, i) => { pose.position.set(x, 1.5, 0); pose.updateMatrix(); sticks.setMatrixAt(i, pose.matrix); pose.position.set(i === 2 ? 60 : x, 4, 0); pose.updateMatrix(); balls.setMatrixAt(i, pose.matrix); });
  forest.add(sticks, balls);
  assert.equal(findBlobTrees(forest).length, 0, 'one crown is elsewhere, so the meshes stay whole');
  pose.position.set(16, 4, 0); pose.updateMatrix(); balls.setMatrixAt(2, pose.matrix);
  assert.equal(findBlobTrees(forest).length, 3);
});

test('a drawn style is a decision of the brief, and a marked part a decision of the scene', () => {
  for (const brief of ['A low-poly island', 'voxel forest with a lake', 'Stylized toon beach', 'flat shaded cartoon pond']) assert.equal(keepsAuthoredLook(brief), true, brief);
  for (const brief of ['A small tropical island with a dock', 'realistic forest lake at dawn', 'A polygon-count friendly harbour', undefined]) assert.equal(keepsAuthoredLook(brief), false, String(brief));
  const { root, sea } = island(), planter = treePlanter();
  sea.userData.asAuthored = true;
  root.children.filter(child => child.isGroup).forEach(tree => { tree.userData.asAuthored = true; });
  assert.equal(upgradeWater(root), 0);
  assert.equal(upgradeTrees(root, { plant: planter.trees }), 0);
  assert.ok(sea.visible);
});

test('what a model calls its own work does not undo what was asked for', () => {
  // Asked for an island, a model titles it "Low-poly island park" and describes it as stylized. Nobody asked for
  // a drawn style, so its flat blue sheet is still meant as the sea.
  assert.equal(keepsAuthoredScene({ brief: 'An island with a park and a jetty', title: 'Low-poly island park', description: 'A stylized island with a lawn' }), false);
  assert.equal(keepsAuthoredScene({ brief: 'A low-poly island with a park', title: 'Island park', description: 'An island' }), true);
  // Shown with no brief at all, a scene is taken at its own word.
  assert.equal(keepsAuthoredScene({ brief: '  ', title: 'Voxel harbour' }), true);
  assert.equal(keepsAuthoredScene({ title: 'Harbour', description: 'A fishing harbour at dawn' }), false);
  assert.equal(keepsAuthoredScene(), false);
});

test('ground painted one flat colour gets the photographed surface it stands for', async () => {
  // Colours are judged as they were written in the source, not as the linear light they are stored as.
  assert.equal(groundKind(new THREE.Color(0x5fa043)), 'grass');
  assert.equal(groundKind(new THREE.Color(0xe2c98f)), 'sand');
  assert.equal(groundKind(new THREE.Color(0x6b4a2b)), 'earth');
  assert.equal(groundKind(new THREE.Color(0xf4f6f8)), 'snow');
  assert.equal(groundKind(new THREE.Color(0x808080)), null, 'grey is stone, concrete or a road: not guessed');
  assert.equal(groundKind(new THREE.Color(0x5fa043), ['arena', 'floor']), null, 'a green floor is a floor');
  assert.equal(groundKind(new THREE.Color(0x808080), ['meadow']), 'grass');
  for (const kind of ['grass', 'sand', 'earth', 'snow']) assert.ok(resolveMaterial(kind)?.maps?.diffuse?.file, `${kind} is in the bundled library`);

  const { root, land, beach } = island(), wall = mesh(new THREE.BoxGeometry(12, 5, .4), matte(0x5fa043), '', [0, 3.5, -14]);
  const paved = mesh(new THREE.BoxGeometry(10, .1, 10), new THREE.MeshStandardMaterial({ color: 0x5fa043, map: new THREE.Texture() }), '', [-15, 1.05, 12]);
  root.add(wall, paved);
  upgradeWater(root);
  assert.deepEqual(findPlainGround(root).map(found => [found.node, found.kind]), [[land, 'grass'], [beach, 'sand']]);
  const painted = land.material;
  assert.equal(await upgradeGround(root, { scanned }), 2);
  assert.equal(land.material.name, 'scanned:grass');
  assert.equal(beach.material.name, 'scanned:sand');
  assert.equal(land.material.userData.span, GROUND_TILE, 'laid wide, so the repeat does not show as a grid from above');
  assert.equal(land.userData.groundFrom, 'grass');
  // The photograph leans towards the hue that was painted: a yellowed lawn stays yellower than a lush one.
  assert.ok(land.material.color.g > land.material.color.r && land.material.color.g > land.material.color.b && land.material.color.r > .5);
  assert.notEqual(land.material, painted);
  assert.equal(wall.material.map, null, 'a green wall is not a lawn');
  assert.equal(await upgradeGround(root, { scanned }), 0);

  // On a single object a green slab may be a cutting mat or a book: only what is named ground is taken,
  // until the object shows itself to be a small landscape by holding trees or water.
  const tabletop = () => {
    const piece = new THREE.Group(), lawn = mesh(new THREE.BoxGeometry(1.5, .04, 1), matte(0x5fa043), '', [0, .14, 0]);
    piece.add(mesh(new THREE.BoxGeometry(1.6, .12, 1.1), matte(0x8a6a44), '', [0, .06, 0]), lawn, mesh(new THREE.BoxGeometry(.1, .01, .1), matte(0x5fa043), '', [.5, .17, .3]));
    return { piece, lawn };
  };
  const mat = tabletop();
  assert.equal(findPlainGround(mat.piece, { strict: true }).length, 0);
  assert.deepEqual(findPlainGround(mat.piece, { strict: true, landscape: true }).map(found => found.node), [mat.lawn], 'the lawn: not the green coaster on it, nor the brown tray under it, which is wood');
  assert.equal(await upgradeGround(mat.piece, { scanned, strict: true, landscape: true }), 1);
  // A model of a garden is laid a few tiles across, not with one real-size blade as long as its bench.
  assert.ok(mat.lawn.material.userData.span < .6 && mat.lawn.material.userData.span > .3, `${mat.lawn.material.userData.span} m tiles on a 1 m lawn`);
  const called = tabletop(); called.lawn.name = 'grass_base';
  assert.equal(findPlainGround(called.piece, { strict: true }).length, 1);

  // Brown is as often timber as soil, and white as often paving as snow. By colour alone they are ground
  // only when the whole level stands on them; a platform or a square within it is left as built.
  const moor = new THREE.Group(), soil = mesh(new THREE.BoxGeometry(80, 1, 80), matte(0x6b4a2b), '', [0, -.5, 0]), stage = mesh(new THREE.BoxGeometry(8, .3, 8), matte(0x6b4a2b), '', [10, .15, 10]);
  const square = mesh(new THREE.BoxGeometry(12, .2, 12), matte(0xf4f6f8), '', [-20, .1, 0]), drift = mesh(new THREE.BoxGeometry(12, .2, 12), matte(0xf4f6f8), 'snow_patch', [20, .1, -20]);
  moor.add(soil, stage, square, drift, mesh(new THREE.BoxGeometry(2, 6, 2), matte(0x777777), '', [0, 3, 0]));
  assert.deepEqual(findPlainGround(moor).map(found => [found.node, found.kind]), [[soil, 'earth'], [drift, 'snow']]);

  // Indoors, or when the library cannot answer, the scene is left as it is.
  const hall = island(); hall.root.userData.atmosphere = { preset: 'temple' };
  assert.equal(findPlainGround(hall.root).length, 0);
  const offline = island(), before = offline.land.material;
  assert.equal(await upgradeGround(offline.root, { scanned: async () => { throw new Error('missing'); } }), 0);
  assert.equal(offline.land.material, before);
});

test('what a part is called says what it is built of; in a single object only the name of a material counts', () => {
  assert.equal(surfaceKind(['oak', 'plank']), 'wood');
  assert.equal(surfaceKind(['oak', 'plank'], { strict: true }), 'wood');
  assert.equal(surfaceKind(['park', 'bench']), 'wood', 'in a level a bench is a bench');
  assert.equal(surfaceKind(['park', 'bench'], { strict: true }), null, 'on an object it may be a workbench of steel');
  assert.equal(surfaceKind(['house', 'roof']), 'roofing');
  assert.equal(surfaceKind(['north', 'wall']), 'plaster');
  assert.equal(surfaceKind(['brick', 'wall']), 'brick', 'the material named wins over the thing');
  assert.equal(surfaceKind(['market', 'canopy']), 'fabric');
  assert.equal(surfaceKind(['main', 'sail']), 'fabric');
  assert.equal(surfaceKind(['glass', 'roof']), null);
  assert.equal(surfaceKind(['iron', 'fence']), null);
  assert.equal(surfaceKind(['coin', 'stone']), null, 'what is picked up is never repainted');
  assert.equal(surfaceKind([]), null);
});

test('the plain walls, roofs, timber and cloth of a level get the photographed surface of what they are built from', async () => {
  const root = new THREE.Group(), house = new THREE.Group(), stall = new THREE.Group();
  house.name = 'house'; stall.name = 'market_stall';
  const wall = mesh(new THREE.BoxGeometry(7, 3.2, 6), matte(0x6f9fc0), 'wall', [0, 1.6, 0]), roof = mesh(new THREE.BoxGeometry(4.4, .12, 6.8), matte(0x8a3b2f), 'roof', [0, 4, 0]);
  const post = mesh(new THREE.BoxGeometry(.2, 3, .2), matte(0x6b4a2a), '', [4, 1.5, 0]), beam = mesh(new THREE.BoxGeometry(.2, 3, .2), matte(0xd02020), 'beam', [5, 1.5, 0]);
  const canopy = mesh(new THREE.BoxGeometry(3, .06, 2.2), matte(0xb03a2e), 'canopy', [0, 2.2, 0]), counter = mesh(new THREE.BoxGeometry(2.6, .1, 1.2), matte(0x6b4a2a), 'counter', [0, .9, 0]);
  const rail = mesh(new THREE.BoxGeometry(.05, .05, 2), new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 1, roughness: .3 }), 'rail', [6, 1, 0]);
  const nail = mesh(new THREE.BoxGeometry(.02, .02, .1), matte(0x6b4a2a), 'wood_peg', [6, 2, 0]), lamp = mesh(new THREE.BoxGeometry(.4, .4, .4), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffcc66 }), 'wooden_lamp', [7, 1, 0]);
  const kept = mesh(new THREE.BoxGeometry(2, 2, .2), matte(0x6f9fc0), 'wall', [9, 1, 0]), textured = mesh(new THREE.BoxGeometry(2, 2, .2), new THREE.MeshStandardMaterial({ color: 0x6f9fc0, map: new THREE.Texture() }), 'wall', [12, 1, 0]);
  kept.userData.asAuthored = true;
  house.add(wall, roof); stall.add(canopy, counter); stall.position.set(-8, 0, 0);
  root.add(house, stall, post, beam, rail, nail, lamp, kept, textured);

  assert.deepEqual(findPlainSurfaces(root).map(found => [found.node, found.kind]), [[wall, 'plaster'], [roof, 'roofing'], [canopy, 'fabric'], [counter, 'wood'], [post, 'wood']],
    'a brown length of timber is wood without being named; bright red timber is paint and stays paint');
  const asked = [], scans = async id => { asked.push(id); return scanned(id); };
  assert.equal(await upgradeSurfaces(root, { scanned: scans }), 5);
  assert.equal(wall.material.name, 'scanned:blue_plaster_weathered', 'a blue wall takes the blue plaster, not a grey one tinted');
  assert.equal(roof.material.name, 'scanned:roof_tiles_14');
  assert.equal(counter.material.name, 'scanned:black_walnut_veneer_01');
  assert.equal(counter.material, post.material, 'parts painted the same share one material, so they batch and wear alike');
  assert.equal(asked.length, 4);
  assert.equal(wall.userData.surfaceFrom, 'plaster');
  // Cloth is dyed: the weave is photographed, the colour is the one that was painted.
  const dye = canopy.material.color;
  assert.equal(canopy.material.name, 'scanned:poly_wool_herringbone');
  assert.ok(dye.r > dye.g * 2.5 && dye.r > dye.b * 2.5, `a red canopy is still red (${dye.getHexString()})`);
  // And as bright: over a weave that reflects 18 % of the light, the red it shows is the red that was painted, not a maroon.
  const painted = new THREE.Color(0xb03a2e);
  assert.ok(Math.abs(dye.r * .18 - painted.r) < painted.r * .25, `a red canopy is as bright as it was painted (${(dye.r * .18).toFixed(2)} for ${painted.r.toFixed(2)})`);
  // Timber leans towards its stain and stays as dark as it was painted.
  assert.ok(post.material.color.r > post.material.color.b);
  for (const node of [beam, rail, nail, lamp, kept]) assert.equal(node.material.map, null, `${node.name} is left as it was made`);
  assert.equal(await upgradeSurfaces(root, { scanned: scans }), 0, 'a surface is given once');
  assert.equal(await upgradeSurfaces(new THREE.Group().add(mesh(new THREE.BoxGeometry(2, 2, .2), matte(0x6f9fc0), 'wall')), {}), 0, 'without the scan library nothing is touched');
});

test('what a part belongs to is a hint that its colour can overrule: the red sheet over a stall is its awning, a blue board is paint', async () => {
  const root = new THREE.Group(), stall = new THREE.Group(), cart = new THREE.Group();
  stall.name = 'market_stall'; cart.name = 'cart';
  const sheet = mesh(new THREE.BoxGeometry(3, .06, 2.2), matte(0x9a3b2f), '', [0, 2.25, 0]), counter = mesh(new THREE.BoxGeometry(2.6, .1, 1.2), matte(0x6b4a2a), '', [0, .9, 0]);
  const crate = mesh(new THREE.BoxGeometry(.6, .5, .6), matte(0x9a3b2f), '', [0, .3, 1.5]);
  const bed = mesh(new THREE.BoxGeometry(2.2, .12, 1.2), matte(0x6b4a2a), '', [0, .7, 0]), panel = mesh(new THREE.BoxGeometry(2.2, .5, .06), matte(0x2f5fb0), '', [0, 1, .6]), plank = mesh(new THREE.BoxGeometry(2.2, .5, .06), matte(0x2f5fb0), 'wooden_side', [0, 1, -.6]);
  stall.add(sheet, counter, crate); cart.add(bed, panel, plank); cart.position.set(8, 0, 0);
  root.add(stall, cart);
  assert.deepEqual(findPlainSurfaces(root).map(found => [found.node, found.kind]), [[sheet, 'fabric'], [counter, 'wood'], [bed, 'wood'], [plank, 'wood']]);
  await upgradeSurfaces(root, { scanned });
  assert.equal(sheet.material.name, 'scanned:poly_wool_herringbone', 'the awning is cloth, not red-stained planks');
  assert.equal(crate.material.map, null, 'a red box on a stall is a painted box');
  assert.equal(panel.material.map, null, 'a blue board on a cart is a painted board');
  assert.equal(plank.material.name, 'scanned:black_walnut_veneer_01', 'unless the part says itself that it is wood');
});

test('on a single object only a part named for its material is given one', async () => {
  const piece = new THREE.Group(), seat = mesh(new THREE.BoxGeometry(1.2, .06, .4), matte(0x6b4a2a), 'bench_seat', [0, .45, 0]), slat = mesh(new THREE.BoxGeometry(1.2, .06, .1), matte(0x6b4a2a), 'wooden_slat', [0, .8, -.2]);
  const leg = mesh(new THREE.BoxGeometry(.06, .45, .06), matte(0x6b4a2a), '', [-.5, .22, 0]);
  piece.add(seat, slat, leg);
  assert.deepEqual(findPlainSurfaces(piece, { strict: true }).map(found => found.node), [slat]);
  assert.equal(await upgradeSurfaces(piece, { scanned, strict: true }), 1);
  assert.equal(seat.material.map, null, 'a brown seat may be leather or plastic');
  assert.equal(leg.material.map, null, 'and shape and colour alone decide nothing on an object');
});


// The island a model writes when it means to be thorough: it lays a floor of sand just under the sea, so the water has something under it.
function flooredIsland({ depth = .06 } = {}) {
  const root = new THREE.Group();
  const bed = mesh(new THREE.BoxGeometry(260, 2, 260), matte(0xd9c79a), 'seabed', [0, -1 - depth, 0]);
  const sea = mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ color: 0x2f7fb5, transparent: true, opacity: .8, roughness: .2 }), 'sea');
  sea.rotation.x = -Math.PI / 2;
  const land = mesh(new THREE.CylinderGeometry(30, 31, 3, 48), matte(0x6b4a2b), 'island');
  root.add(bed, sea, land);
  root.userData.worldScale = true;
  return { root, bed, sea, land };
}

test('a sea laid over a floor of sand is not a tray of milk: the floor goes, the sea runs on and shelves from the land', () => {
  const { root, bed, land } = flooredIsland();
  // A crag that stands in the water has a shore; a ship that floats on it does not.
  const crag = mesh(new THREE.BoxGeometry(14, 6, 14), matte(0x77736b), '', [-80, 1, 40]), ship = mesh(new THREE.BoxGeometry(40, 6, 12), matte(0x6a4a30), 'ship', [80, 1, -30]);
  root.add(crag, ship);
  assert.equal(upgradeWater(root), 1);
  assert.equal(openSeas(root), 1);
  const sea = surfaces(root)[0], u = waterUniforms(sea.material);
  // A floor a hand under the surface is broken by every wave and shows as a pale square with an edge.
  assert.equal(bed.userData.retired, 'seabed');
  assert.ok(!bed.visible && bed.parent === root, 'put out of sight, never removed');
  assert.ok(sea.getObjectByName('water_horizon'), 'the sea does not stop where its sheet does');
  assert.ok(land.visible && crag.visible && ship.visible);
  // Sand falls away from what stands in the water, widest first, measured at the waterline.
  assert.ok(u.uWaterBed.value.w > 4, `shallows reach ${u.uWaterBed.value.w.toFixed(1)} m out`);
  assert.deepEqual(u.uWaterTurns.value.map(turn => turn.z), [1, 1, 0, 0], 'the island and the crag, not the ship');
  assert.ok(Math.abs(u.uWaterShapes.value[0].z - 30.5) < .05 && u.uWaterShapes.value[0].w === 0, `the island is ${u.uWaterShapes.value[0].z.toFixed(2)} m across at the waterline`);
  assert.deepEqual(u.uWaterShapes.value[1].toArray().map(value => Math.round(value)), [-80, -40, 7, 7], 'the crag where it stands on the sheet');
  // The sand the author chose for the floor is the sand of the shelf.
  const sand = new THREE.Color(0xd9c79a);
  [sand.r, sand.g, sand.b].forEach((channel, i) => assert.ok(Math.abs(u.uWaterBed.value.getComponent(i) - channel) < 1e-6));
  assert.equal(openSeas(root), 0);
});

test('a real sea floor, deep under the water, is kept and seen through it', () => {
  const { root, bed } = flooredIsland({ depth: 14 });
  upgradeWater(root);
  assert.equal(openSeas(root), 1);
  assert.equal(bed.userData.retired, undefined);
  assert.ok(bed.visible);
});

test('a pond laid on the grass like a rug is given a basin; water with depth under it is left alone', () => {
  const { root } = island(), pond = mesh(new THREE.CylinderGeometry(3, 3, .02, 32), matte(0x3d8fc0, { roughness: .2 }), 'pond', [-12, 1.02, -10]);
  // A pool that was built: a sheet over a floor two metres down.
  const floor = mesh(new THREE.BoxGeometry(8, .2, 8), matte(0x9aa0a6), 'pool_floor', [60, 6, 60]), pool = mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x3d8fc0, transparent: true, opacity: .7, roughness: .1 }), 'pool_water', [60, 8.1, 60]);
  pool.rotation.x = -Math.PI / 2;
  root.add(pond, floor, pool);
  assert.equal(upgradeWater(root), 3);
  openSeas(root);
  assert.equal(settlePonds(root), 1, 'the pond: not the pool, not the sea');
  const beds = Object.fromEntries(surfaces(root).map(node => [new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).x > 100 ? 'sea' : Math.round(new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3()).x) === 60 ? 'pool' : 'pond', waterUniforms(node.material).uWaterBed.value.w]));
  assert.ok(beds.pond < -.2, `dug ${(-beds.pond).toFixed(2)} m, so its middle is deep water and only its banks are shallow`);
  assert.equal(beds.pool, 0);
  assert.ok(beds.sea >= 0, 'a sea shelves; it is not dug');
  assert.equal(settlePonds(root), 0, 'dug once');
});

test('land named for what it is takes earth even when a sea floor is the lowest thing in the scene', () => {
  const { root, bed, land } = flooredIsland(), found = () => findPlainGround(root).map(({ node, kind }) => `${node.name || 'unnamed'}:${kind}`);
  upgradeWater(root);
  // What lies wholly under the water is its bed. The island is what the level stands on, so its brown is earth.
  assert.deepEqual(found(), ['island:earth']);
  assert.ok(bed.visible, 'finding ground hides nothing');
  // Among other land the island is no longer the foot of everything. Brown is as often a deck as earth, so there it is
  // earth only because it is called land.
  root.add(mesh(new THREE.CylinderGeometry(20, 21, 3, 32), matte(0x5fa043), 'meadow', [80, 0, 60]));
  assert.deepEqual(found(), ['island:earth', 'meadow:grass']);
  land.name = 'deck';
  assert.deepEqual(found(), ['meadow:grass']);
});

test('water with ground reaching out from under it is not the sea', () => {
  // A pond on a plateau with nothing beside it, a pool on a roof and surf on a beach all have nothing standing above them.
  const plateau = new THREE.Group(), pond = mesh(new THREE.CylinderGeometry(4, 4, .02, 32), matte(0x3d8fc0, { roughness: .2 }), 'pond', [0, 1.52, 0]);
  plateau.add(mesh(new THREE.CylinderGeometry(30, 31, 3, 48), matte(0x5fa043), 'plateau'), pond);
  plateau.userData.worldScale = true;
  assert.equal(upgradeWater(plateau), 1);
  assert.equal(openSeas(plateau), 0);
  assert.equal(surfaces(plateau)[0].getObjectByName('water_horizon'), undefined);
  assert.equal(settlePonds(plateau), 1, 'it is a pond');

  const beach = new THREE.Group(), sand = mesh(new THREE.BoxGeometry(120, .4, 120), matte(0xe2c98f), 'sand', [0, -.2, 0]);
  const surf = mesh(new THREE.PlaneGeometry(120, 60), new THREE.MeshStandardMaterial({ color: 0x2f7fb5, transparent: true, opacity: .8, roughness: .2 }), 'sea', [0, .05, 30]);
  surf.rotation.x = -Math.PI / 2;
  beach.add(sand, surf);
  beach.userData.worldScale = true;
  assert.equal(upgradeWater(beach), 1);
  assert.equal(openSeas(beach), 0);
  assert.ok(sand.visible && !sand.userData.retired, 'the beach is not taken for a sea floor');

  // A floor that is called the sea's own may be laid wider than the sheet: the sea still runs on over it.
  const wide = flooredIsland();
  wide.bed.scale.set(1.6, 1, 1.6);
  upgradeWater(wide.root);
  assert.equal(openSeas(wide.root), 1);
  assert.equal(wide.bed.userData.retired, 'seabed');
  const plain = flooredIsland();
  plain.bed.scale.set(1.6, 1, 1.6); plain.bed.name = 'ground';
  upgradeWater(plain.root);
  assert.equal(openSeas(plain.root), 0, 'a wider ground of any other name is a place the water lies in');
});

test('boxes and balls that stand for rocks become boulders that fill the same place', async () => {
  const root = new THREE.Group(), grey = matte(0x7d7a72);
  const named = mesh(new THREE.BoxGeometry(2, 1.4, 1.6), grey, 'rock_3', [4, .7, 2]);
  const ball = mesh(new THREE.IcosahedronGeometry(1, 0), matte(0x6f6a60, { flatShading: true }), 'boulder', [-6, .8, 3]);
  const heap = new THREE.Group(); heap.name = 'rocks';
  const loose = mesh(new THREE.BoxGeometry(1, .8, 1.2), grey, '', [0, .4, -5]); heap.add(loose);
  // Stone that a mason shaped, a gem, a slab and a thing merely standing in a heap keep their corners.
  const wall = mesh(new THREE.BoxGeometry(6, 2, .5), grey, 'stone_wall', [0, 1, 9]);
  const gem = mesh(new THREE.OctahedronGeometry(.4), matte(0x29d3ff, { roughness: .2 }), 'rock_crystal', [2, .4, -8]);
  const slab = mesh(new THREE.BoxGeometry(3, .1, 3), grey, 'flat_rock', [8, .05, 8]);
  const lamp = mesh(new THREE.BoxGeometry(.3, .5, .3), matte(0x333333), 'lantern', [1, .25, -5]); heap.add(lamp);
  const plain = mesh(new THREE.BoxGeometry(1, 1, 1), grey, '', [12, .5, 0]);
  root.add(named, ball, heap, wall, gem, slab, plain);
  assert.deepEqual(findBlockRocks(root).map(found => found.node), [named, ball, loose]);
  assert.deepEqual(findBlockRocks(root, { strict: true }).map(found => found.node), [named, ball], 'in a single object only a part that is itself called a rock is one');

  const boxes = [named, ball, loose].map(node => new THREE.Box3().setFromObject(node)), make = rockMaker({ scanned });
  assert.equal(upgradeRocks(root, { make }), 3);
  await make.settled();
  [named, ball, loose].forEach((node, i) => {
    assert.ok(node.geometry.userData.rock, 'the same mesh, so whatever the scene does with it still happens');
    const now = new THREE.Box3().setFromObject(node);
    for (const side of ['min', 'max']) for (const axis of ['x', 'y', 'z']) assert.ok(Math.abs(now[side][axis] - boxes[i][side][axis]) < 1e-3, `${node.name || 'loose'} ${side}.${axis}: ${now[side][axis]} for ${boxes[i][side][axis]}`);
    assert.match(node.material.name, /^scanned:/);
    assert.ok(node.material.map, 'photographed stone, not a painted grey');
    assert.ok(node.geometry.attributes.position.count > 300, 'and not a cube');
  });
  assert.equal(named.userData.rockFrom, 'BoxGeometry');
  assert.equal(wall.geometry.type, 'BoxGeometry');
  assert.equal(gem.geometry.type, 'OctahedronGeometry');
  assert.equal(slab.geometry.type, 'BoxGeometry');
  assert.equal(lamp.geometry.type, 'BoxGeometry');
  assert.equal(plain.geometry.type, 'BoxGeometry');
  assert.equal(upgradeRocks(root, { make }), 0, 'a boulder is not made twice');
});

// ── Every kind of water a level can hold ─────────────────────────────────────

// A level with a house on a lawn, and one more thing lying or standing on it.
function meadow(...things) {
  const root = new THREE.Group();
  root.add(mesh(new THREE.BoxGeometry(100, 2, 100), matte(0x4a7a3a), 'ground', [0, -1, 0]), mesh(new THREE.BoxGeometry(6, 5, 6), matte(0xb0a090), 'house', [35, 2.5, 35]), ...things);
  root.userData.worldScale = true;
  return root;
}
const disc = (radius, material, name = '', y = .03) => laid(new THREE.CircleGeometry(radius, 40), material, name, y);
const lakeBlue = (extra = {}) => matte(0x2a6f9f, extra);

test('water is water whatever kind of body it is and whatever it was called', () => {
  const bodies = {
    'a brook': () => mesh(new THREE.BoxGeometry(2, .06, 60), lakeBlue(), 'brook', [0, .03, 0]),
    'a puddle': () => disc(1.2, matte(0x4a6f8f, { roughness: .1 }), 'puddle'),
    'a reservoir': () => laid(new THREE.PlaneGeometry(40, 30), lakeBlue(), 'reservoir', .03),
    'a marsh': () => disc(25, matte(0x2f5f55), 'marsh'),
    'a swamp in the olive of what grows in it': () => disc(25, matte(0x4a5a2a), 'swamp'),
    'a pool called only that': () => laid(new THREE.PlaneGeometry(11, 5), matte(0x2a8fd0), 'pool', .05),
    'une mare': () => disc(5, lakeBlue(), 'mare'),
    'a lake nobody named, drawn as a matte disc on the grass': () => mesh(new THREE.CylinderGeometry(20, 20, .1, 48), lakeBlue(), '', [0, .05, 0]),
    'a pond nobody named, a few metres across': () => disc(6, lakeBlue()),
    'a river nobody named, a strip across the level': () => mesh(new THREE.BoxGeometry(8, .1, 100), lakeBlue(), '', [0, .05, 0]),
    'a lake whose faces each have a material': () => { const blue = lakeBlue(); return mesh(new THREE.BoxGeometry(40, .2, 30), [blue, blue, blue, blue, blue, blue], 'lake', [0, .1, 0]); },
  };
  for (const [what, make] of Object.entries(bodies)) {
    const body = make(), root = meadow(body);
    assert.equal(upgradeWater(root), 1, what);
    assert.equal(body.userData.retired, 'water', what);
    assert.equal(openSeas(root), 0, `${what} is not the sea`);
  }
  // A swamp is laid as murky, nearly still water, not as a blue lagoon.
  const swamp = meadow(disc(25, matte(0x4a5a2a), 'swamp'));
  upgradeWater(swamp);
  const tint = waterUniforms(surfaces(swamp)[0].material).uWaterTint.value;
  assert.ok(tint.g > tint.b, 'greener than it is blue');
});

test('what shares a name or a colour with water and is not water stays as it was made', () => {
  const others = {
    'the shell of a pool': () => mesh(new THREE.BoxGeometry(12, 1.6, 6), matte(0xbfd8e8), 'pool', [0, .8, 0]),
    'the basin of a pool': () => mesh(new THREE.BoxGeometry(12, 1.6, 6), matte(0xbfd8e8), 'pool_basin', [0, .8, 0]),
    'the felt of a pool table': () => { const table = new THREE.Group(); table.name = 'pool_table'; table.add(mesh(new THREE.BoxGeometry(2.6, .04, 1.4), matte(0x0a6c3a), 'pool', [0, .8, 0])); return table; },
    'the deck around a pool': () => { const pool = new THREE.Group(); pool.name = 'pool'; pool.add(mesh(new THREE.BoxGeometry(16, .1, 10), matte(0x7fa8c8), 'surround', [0, .05, 0])); return pool; },
    'a blue court': () => mesh(new THREE.BoxGeometry(24, .05, 11), matte(0x2a5fbf), '', [0, .03, 0]),
    'a blue square nobody named': () => laid(new THREE.PlaneGeometry(14, 14), lakeBlue(), '', .03),
    'a cycle lane': () => mesh(new THREE.BoxGeometry(2, .02, 100), matte(0x2a5fbf), 'cycle_lane', [0, .01, 0]),
    'a lake of lava': () => disc(20, matte(0xff4a10), 'lava_lake'),
    'a frozen lake': () => disc(20, matte(0xcfe8f5, { roughness: .15 }), 'frozen_lake'),
    'an island in a lake': () => mesh(new THREE.CylinderGeometry(8, 9, .6, 32), matte(0x1b8a5a), 'lake_island', [0, .3, 0]),
    'a parasol on its pole': () => { const shade = new THREE.Group(); shade.add(mesh(new THREE.CylinderGeometry(.04, .04, 2.4, 8), matte(0x888888), '', [0, 1.2, 0]), mesh(new THREE.CylinderGeometry(1.6, 1.6, .04, 24), lakeBlue(), '', [0, 2.4, 0])); return shade; },
  };
  for (const [what, make] of Object.entries(others)) {
    const root = meadow(make());
    assert.deepEqual(findWaterSheets(root).map(found => found.node.name), [], what);
  }
});

test('a dark sheet under a scene is its sea when the brief was about the sea, and a floor when it was not', () => {
  const scene = color => { const root = new THREE.Group(); root.userData.worldScale = true;
    root.add(laid(new THREE.PlaneGeometry(300, 300), matte(color)), mesh(new THREE.CylinderGeometry(30, 34, 6, 40), matte(0x6b5a3a), 'island'), mesh(new THREE.BoxGeometry(6, 5, 6), matte(0xb0a090), 'hut', [0, 5.5, 0])); return root; };
  assert.equal(aboutOpenWater({ brief: 'An island at dusk' }), true);
  assert.equal(aboutOpenWater({ brief: 'Une île la nuit' }), true);
  assert.equal(aboutOpenWater({ brief: 'A neon city at night', title: 'Harbour lights' }), false, 'the brief decides, not the title a model gave');
  assert.equal(aboutOpenWater({ title: 'Harbour lights' }), true, 'with no brief the title is all there is');
  for (const color of [0x0a2a4a, 0x1a1a2e, 0x16213e]) {
    assert.equal(findWaterSheets(scene(color), { wet: true }).length, 1, `#${color.toString(16)} under an island`);
    assert.equal(findWaterSheets(scene(color)).length, 0, `#${color.toString(16)} under a night market`);
  }
});

// The box of everything a sea covers once it runs to the horizon, in the world.
const reachOf = root => { const box = new THREE.Box3(); root.updateWorldMatrix(true, true);
  root.traverse(node => { if (node.name === 'water_horizon') box.union(new THREE.Box3().setFromBufferAttribute(node.geometry.attributes.position).applyMatrix4(node.matrixWorld)); }); return box; };

test('the sea off a coast runs on to the horizon', () => {
  const sea = (width, depth, z = 0, y = 0) => { const made = waterSurface(new THREE.PlaneGeometry(width, depth), { color: 0x1e6fb0 }); made.rotation.x = -Math.PI / 2; made.position.set(0, y, z); return made; };
  const coast = (...things) => { const root = new THREE.Group(); root.userData.worldScale = true; root.add(...things); return root; };
  const hut = z => mesh(new THREE.BoxGeometry(6, 5, 6), matte(0xb0a090), 'hut', [0, 4, z]);
  // One sheet under the whole level, and a beach laid over half of it up to three of its edges.
  const under = coast(sea(200, 200), mesh(new THREE.BoxGeometry(200, 3, 110), matte(0xd9c28a), 'beach', [0, 0, -45]), hut(-60));
  assert.equal(openSeas(under), 1);
  let reach = reachOf(under);
  assert.ok(reach.max.z > 2000 && reach.min.z < -2000 && reach.max.x > 2000 && reach.min.x < -2000, 'it lies around the land on every side');
  // The sea beside the land: half the level each. The land stands above the water, so the sea goes around it too.
  const beside = coast(sea(200, 100, 50), mesh(new THREE.BoxGeometry(200, 3, 100), matte(0xd9c28a), 'beach', [0, 0, -50]), hut(-60));
  assert.equal(openSeas(beside), 1);
  // Sand that lies lower than the water and is dry only because the sheet stops: the sea runs out to sea and along
  // the shore, and not over the sand.
  const low = coast(sea(200, 100, 50, .3), mesh(new THREE.BoxGeometry(200, 2, 200), matte(0xd9c28a), 'sand', [0, -1, 0]), hut(-60));
  assert.equal(openSeas(low), 1);
  reach = reachOf(low);
  assert.ok(reach.max.z > 2000 && reach.max.x > 2000 && reach.min.x < -2000, 'out to sea and along the shore');
  assert.ok(reach.min.z >= -1e-3, `and not over the sand: it starts at z = ${reach.min.z}`);
  // A lake that touches part of one edge of its level, a river that runs along one, and a pool on a roof stay where they end.
  const lake = coast(sea(40, 40, 30), mesh(new THREE.BoxGeometry(100, 2, 100), matte(0x4a7a3a), 'ground', [0, -1.2, 0]), hut(-30));
  assert.equal(openSeas(lake), 0, 'a lake at the edge of its level');
  const river = coast(sea(100, 8, 46), mesh(new THREE.BoxGeometry(100, 2, 100), matte(0x4a7a3a), 'ground', [0, -1.2, 0]), hut(-30));
  assert.equal(openSeas(river), 0, 'a river along the edge of its level');
  const roof = coast(sea(30, 10, 5, 30.2), mesh(new THREE.BoxGeometry(30, 30, 20), matte(0x999999), 'tower', [0, 15, 0]), mesh(new THREE.BoxGeometry(30, .4, 10), matte(0x999999), 'roof_terrace', [0, 30.2, -5]));
  assert.equal(openSeas(roof), 0, 'a pool along the edge of a roof');
});

test('a terrain that dips under the sea at its edges is an island in it', () => {
  const terrain = heightAt => { const geometry = new THREE.PlaneGeometry(200, 200, 80, 80).rotateX(-Math.PI / 2), at = geometry.attributes.position;
    for (let i = 0; i < at.count; i++) at.setY(i, heightAt(at.getX(i), at.getZ(i))); geometry.computeVertexNormals(); return mesh(geometry, matte(0x4a7a3a), 'terrain'); };
  const world = heightAt => { const root = new THREE.Group(); root.userData.worldScale = true;
    root.add(terrain(heightAt), laid(new THREE.PlaneGeometry(200, 200), seeThrough(), 'water'), mesh(new THREE.BoxGeometry(6, 5, 6), matte(0xb0a090), 'hut', [0, 10, 0])); return root; };
  // A hill in the middle of the sheet: the corners of the terrain lie eight metres under it.
  const island = world((x, z) => 8 * Math.max(-1, 1 - Math.hypot(x, z) / 60));
  assert.equal(upgradeWater(island), 1); assert.equal(openSeas(island), 1); assert.equal(horizons(island), 1);
  // The same sheet as the water table of a valley: the land rises out of it all the way to the edges, and it is a lake.
  const valley = world((x, z) => 8 * Math.min(1, Math.hypot(x, z) / 40 - 1));
  assert.equal(upgradeWater(valley), 1); assert.equal(openSeas(valley), 0); assert.equal(horizons(valley), 0);
});

test('a river that winds across a level is no sea and drowns none of the ground', async () => {
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-40, .1, -40), new THREE.Vector3(-10, .1, 0), new THREE.Vector3(10, .1, 10), new THREE.Vector3(40, .1, 40)]);
  const river = mesh(new THREE.TubeGeometry(curve, 40, 3, 8).scale(1, .03, 1), lakeBlue({ roughness: .2 }), 'river'), root = meadow(river);
  assert.equal(upgradeWater(root), 1);
  const water = surfaces(root)[0];
  assert.ok(sheetCover(water) < .3, `it covers ${sheetCover(water).toFixed(2)} of the rectangle it crosses`);
  assert.equal(openSeas(root), 0);
  assert.equal(root.getObjectByName('ground').userData.retired, undefined, 'the ground is not its bed');
  assert.deepEqual(findPlainGround(root).map(found => found.node.name), ['ground'], 'and is still the lawn of the level');
  // A sheet covers all of its rectangle, a disc three quarters, a slab no more than its top.
  assert.equal(sheetCover(laid(new THREE.PlaneGeometry(10, 10), lakeBlue())), 1);
  const round = disc(5, lakeBlue()); round.updateWorldMatrix(true, false);
  assert.ok(Math.abs(sheetCover(round) - Math.PI / 4) < .01);
  const slab = mesh(new THREE.BoxGeometry(10, 2, 10).toNonIndexed(), lakeBlue()); slab.geometry.type = 'BufferGeometry'; slab.updateWorldMatrix(true, false);
  assert.ok(Math.abs(sheetCover(slab) - 1) < 1e-6);
});

// A sea laid the way a model tiles one: square planes side by side, all of one material.
const tiled = (cells, size, y, material = seeThrough()) => cells.map(([i, j]) => { const tile = laid(new THREE.PlaneGeometry(size, size), material, 'sea_tile', y); tile.position.x = i * size; tile.position.z = j * size; return tile; });
const grid = n => { const cells = []; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) cells.push([i, j]); return cells; };

test('a sea laid as tiles is one sea: it lies around the land and runs on to the horizon', () => {
  // Nine tiles in a square under an island.
  const root = new THREE.Group(); root.userData.worldScale = true;
  const land = mesh(new THREE.CylinderGeometry(20, 24, 4, 32), matte(0x5fa043), 'island');
  root.add(...tiled(grid(1), 60, 0), land);
  assert.equal(upgradeWater(root), 9, 'every tile is water');
  const [sea, ...others] = surfaces(root);
  assert.equal(others.length, 0, 'and the nine are one sheet');
  sea.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(sea), size = box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 180) < 1e-3 && Math.abs(size.z - 180) < 1e-3 && Math.abs(box.max.y) < 1e-6, 'over all that the tiles covered, at their level');
  assert.equal(sea.userData.joined, 9);
  assert.ok(waterUniforms(sea.material).uWaterWaves.value[0].w > 12, 'with the swell of a sea 180 m across, not of a tile');
  assert.equal(openSeas(root), 1);
  assert.equal(horizons(root), 1, 'one sea, one horizon');

  // Four strips around an island leave a hole where the land is: the land keeps it dry.
  const ring = new THREE.Group(); ring.userData.worldScale = true;
  const strip = (width, depth, x, z) => { const made = laid(new THREE.PlaneGeometry(width, depth), seaBlue({ roughness: .2 }), 'ocean', 0); made.position.x = x; made.position.z = z; return made; };
  ring.add(strip(200, 60, 0, -70), strip(200, 60, 0, 70), strip(60, 80, -70, 0), strip(60, 80, 70, 0), mesh(new THREE.BoxGeometry(84, 6, 84), matte(0x5fa043), 'island'));
  assert.equal(upgradeWater(ring), 4);
  assert.equal(surfaces(ring).length, 1, 'the four strips are one sea');
  assert.equal(openSeas(ring), 1);

  // Tiles nobody named, in the matte blue of a sea: together they are what the scene stands in.
  const bare = new THREE.Group(); bare.userData.worldScale = true;
  bare.add(...tiled(grid(2), 40, 0, matte(0x2f7fc0)).map(tile => { tile.name = ''; return tile; }), mesh(new THREE.CylinderGeometry(20, 24, 4, 32), matte(0x5fa043)));
  assert.equal(upgradeWater(bare), 25);
  assert.equal(surfaces(bare).length, 1);
  assert.equal(openSeas(bare), 1);
  // A floor of blue tiles under a room is still a floor: one of them is not water, and neither are all of them indoors.
  const hall = new THREE.Group(); hall.userData.worldScale = true; hall.userData.atmosphere = 'interior';
  hall.add(...tiled(grid(2), 2, 0, matte(0x2f7fc0)).map(tile => { tile.name = 'floor_tile'; return tile; }), mesh(new THREE.BoxGeometry(1, 2, 1), matte(0x999999), 'pillar', [0, 1, 0]));
  assert.equal(upgradeWater(hall), 0);

  // Engine water a scene laid as tiles itself is joined the same way.
  const own = new THREE.Group(); own.userData.worldScale = true;
  for (const x of [-50, 50]) { const half = waterSurface(new THREE.PlaneGeometry(100, 200).rotateX(-Math.PI / 2), { color: 0x0d5f6e }); half.position.x = x; own.add(half); }
  own.add(mesh(new THREE.CylinderGeometry(20, 24, 4, 32), matte(0x5fa043), 'island'));
  assert.equal(joinWater(own), 1);
  assert.equal(surfaces(own).length, 1);
  assert.equal(openSeas(own), 1);
});

test('water that only touches other water is not flooded into one rectangle', () => {
  // A lake and the river that leaves it lie on a meadow: the corner of ground between them stays dry.
  const lake = laid(new THREE.PlaneGeometry(30, 30), lakeBlue({ roughness: .2 }), 'lake', .05), river = laid(new THREE.PlaneGeometry(6, 40), lakeBlue({ roughness: .2 }), 'river', .05);
  lake.position.set(-20, .05, -20); river.position.set(-8, .05, 15);
  const root = meadow(lake, river);
  assert.equal(upgradeWater(root), 2);
  assert.equal(surfaces(root).length, 2, 'two waters, as they were drawn');
  // Two ponds of different water side by side are two ponds.
  const green = laid(new THREE.PlaneGeometry(10, 10), matte(0x3f7a4a, { roughness: .2 }), 'pond', .05), blue = laid(new THREE.PlaneGeometry(10, 10), lakeBlue({ roughness: .2 }), 'pond', .05);
  green.position.x = -5; blue.position.x = 5;
  const pair = meadow(green, blue);
  upgradeWater(pair);
  assert.equal(surfaces(pair).length, 2);
  // Tiles at two levels are a weir, not one sheet.
  const upper = laid(new THREE.PlaneGeometry(20, 20), lakeBlue({ roughness: .2 }), 'river', 1), lower = laid(new THREE.PlaneGeometry(20, 20), lakeBlue({ roughness: .2 }), 'river', .2);
  upper.position.x = -10; lower.position.x = 10;
  const weir = new THREE.Group(); weir.userData.worldScale = true; weir.add(upper, lower, mesh(new THREE.BoxGeometry(60, 1, 40), matte(0x6b5a3a), 'riverbed', [0, -.6, 0]));
  upgradeWater(weir);
  assert.equal(surfaces(weir).length, 2);
});

// A hillside that falls away towards +z at `tilt` radians, and a sheet laid down it the way a model lays a river on a slope.
const TILT = .15;
const downhill = (geometry, material, name = '', lift = .05) => { const made = mesh(geometry, material, name); made.rotation.x = -Math.PI / 2 + TILT; made.position.set(0, lift * Math.cos(TILT), lift * Math.sin(TILT)); return made; };
function hillside(...things) {
  const root = new THREE.Group(), slope = mesh(new THREE.BoxGeometry(100, 2, 100), matte(0x4a7a3a), 'ground');
  slope.rotation.x = TILT; slope.position.set(0, -Math.cos(TILT), -Math.sin(TILT));
  root.add(slope, ...things);
  root.userData.worldScale = true;
  return root;
}

test('a river laid down a slope runs down it as water, where it was laid', () => {
  const river = downhill(new THREE.PlaneGeometry(6, 90), lakeBlue({ roughness: .2 }), 'river'), root = hillside(river);
  const [found] = findWaterSheets(root);
  assert.equal(found?.lie?.kind, 'slope');
  assert.ok(Math.abs(found.lie.tilt - TILT) < 1e-3 && found.lie.down.z > .9, 'it knows how steep it lies and which way is down');
  assert.equal(upgradeWater(root), 1);
  const [water] = surfaces(root);
  assert.equal(river.userData.retired, 'water');
  // The same sheet, on the same slope: nothing was levelled.
  const before = new THREE.Box3().setFromObject(river), after = new THREE.Box3().setFromObject(water);
  assert.ok(before.min.distanceTo(after.min) < 1e-3 && before.max.distanceTo(after.max) < 1e-3, 'it lies where the sheet lay');
  assert.ok(after.max.y - after.min.y > 13, 'top to bottom of the hill');
  const u = waterUniforms(water.material), flow = u.uWaterFlow.value;
  assert.ok(Math.abs(flow.x) < 1e-6 && flow.y > 1 && flow.y < 2, `it runs downhill at walking pace, not ${flow.y}`);
  assert.ok(flow.z > .1 && flow.z < .5, 'a little white on a gentle slope');
  assert.equal(flow.w, 1, 'and faces the way it lies');
  assert.ok(u.uWaterWaves.value[0].w < 2.5, 'it ripples as a river six metres wide does; it does not roll like a sea ninety long');
  assert.deepEqual(u.uWaterHeave.value.toArray(), [0, 0, 0, 0], 'and does not heave through the ground it lies on');
  assert.ok(u.uWaterBed.value.w < 0, 'it has the depth of a stream, not of paint');
  assert.ok(water.userData.flow.tilt > .1);
  // It is no sea, drowns nothing, and nobody wades deeper at its foot than at its head.
  assert.equal(openSeas(root), 0);
  assert.equal(settlePonds(root), 0);
  assert.equal(root.getObjectByName('ground').userData.retired, undefined);
  const walk = createWalkSurface(root), ground = z => walk.floor(0, z, 50);
  for (const z of [-40, 0, 40]) assert.ok(walk.depth(0, z, ground(z)) < .5, `the stream is ${walk.depth(0, z, ground(z)).toFixed(2)} m deep at z ${z}`);
  assert.ok(walk.depth(0, 40, ground(40) - 2) > 1.5, 'and is there to wade into');
  assert.equal(walk.depth(30, 0, ground(0)), 0, 'beside it the ground is dry');

  // Nobody named it: a long strip in the blue of water lying down the slope across the level is a river still.
  const bare = hillside(downhill(new THREE.PlaneGeometry(6, 90), lakeBlue()));
  assert.equal(findWaterSheets(bare)[0]?.lie?.kind, 'slope');
  // A blue square on a slope may be a tarpaulin, a blue strip named for something else is that thing, and an object guesses nothing.
  assert.equal(findWaterSheets(hillside(downhill(new THREE.PlaneGeometry(40, 40), lakeBlue()))).length, 0);
  assert.equal(findWaterSheets(hillside(downhill(new THREE.PlaneGeometry(6, 90), lakeBlue(), 'water_slide'))).length, 0);
  assert.equal(findWaterSheets(hillside(downhill(new THREE.PlaneGeometry(6, 90), lakeBlue(), 'bike_lane'))).length, 0);
  assert.equal(findWaterSheets(hillside(downhill(new THREE.PlaneGeometry(6, 90), lakeBlue())), { strict: true }).length, 0);

  // A stream drawn as a ribbon that follows the ground keeps every height it was given.
  const ribbon = new THREE.PlaneGeometry(5, 80, 2, 40).rotateX(-Math.PI / 2), at = ribbon.attributes.position;
  for (let i = 0; i < at.count; i++) at.setY(i, 6 * Math.cos((at.getZ(i) + 40) / 80 * Math.PI) + .05);
  ribbon.computeVertexNormals();
  const dale = new THREE.Group(); dale.userData.worldScale = true;
  dale.add(mesh(ribbon, lakeBlue({ roughness: .2 }), 'mountain_stream'), mesh(new THREE.BoxGeometry(60, 1, 100), matte(0x4a7a3a), 'ground', [0, -7, 0]));
  assert.equal(upgradeWater(dale), 1);
  const stream = surfaces(dale)[0], box = new THREE.Box3().setFromObject(stream);
  assert.ok(Math.abs(box.max.y - 6.05) < 1e-3 && Math.abs(box.min.y + 5.95) < 1e-3, 'from its spring to its mouth');
  assert.ok(waterUniforms(stream.material).uWaterFlow.value.y > 0, 'running the way the ground falls');
});

test('an upright sheet named for a waterfall falls, and whitens the pool it falls into', () => {
  const root = new THREE.Group(); root.userData.worldScale = true;
  const cliff = mesh(new THREE.BoxGeometry(60, 10, 30), matte(0x7a7468), 'cliff', [0, 5, -15]);
  const upper = laid(new THREE.PlaneGeometry(8, 30), lakeBlue({ roughness: .2 }), 'river', 10.05); upper.position.z = -15;
  const lake = laid(new THREE.PlaneGeometry(60, 40), lakeBlue({ roughness: .2 }), 'lake', .3); lake.position.z = 20;
  const sheet = mesh(new THREE.PlaneGeometry(8, 10), matte(0xcfe8f5, { transparent: true, opacity: .8 }), 'waterfall', [0, 5, .1]);
  root.add(cliff, upper, lake, sheet, mesh(new THREE.BoxGeometry(60, 2, 40), matte(0x6b5a3a), 'lake_bed', [0, -2.5, 20]));
  const found = findWaterSheets(root).find(entry => entry.node === sheet);
  assert.equal(found?.lie?.kind, 'fall');
  assert.equal(upgradeWater(root), 3);
  const fall = root.getObjectByName('waterfall_fall');
  assert.ok(fall?.userData.isWaterfall && fall.visible && sheet.userData.retired === 'water');
  // One flat sheet is a painted wall, not falling water: it is given depth, within the rectangle it was drawn as.
  assert.equal(new Set(fall.geometry.attributes.fallLayer.array).size, FALL_LAYERS, 'a sheet against the rock, and others thrown clear of it');
  fall.geometry.computeBoundingBox(); sheet.geometry.computeBoundingBox();
  assert.ok(fall.geometry.boundingBox.min.distanceTo(sheet.geometry.boundingBox.min) < 1e-6 && fall.geometry.boundingBox.max.distanceTo(sheet.geometry.boundingBox.max) < 1e-6, 'as wide and as high as it was drawn');
  assert.deepEqual([fall.position.toArray(), fall.quaternion.toArray()], [sheet.position.toArray(), sheet.quaternion.toArray()], 'where it was drawn');
  const u = fallUniforms(fall.material);
  // It comes clear of the cliff, towards the lake, at the speed water leaves a lip: never back into the rock.
  const thrown = new THREE.Vector3(u.uFallOut.value.x, u.uFallOut.value.y, u.uFallOut.value.z).transformDirection(fall.matrixWorld);
  assert.ok(thrown.z > .99 && u.uFallOut.value.w > .5 && u.uFallOut.value.w <= 1.3, `thrown ${thrown.toArray().map(n => n.toFixed(2))} at ${u.uFallOut.value.w} m/s`);
  // Its spray is a thing of the fall's own, and of no account to whoever measures, walks or mirrors the scene.
  const spray = fall.children.find(child => child.userData.isWaterMist);
  assert.ok(spray && spray.userData.cover && spray.userData.excludeFromBBox && spray.userData.probeHidden && !spray.castShadow);
  assert.ok(Math.abs(u.uFallSize.value.x - 8) < 1e-6 && Math.abs(u.uFallSize.value.y - 10) < 1e-6);
  assert.ok(u.uFallLip.value.distanceTo(new THREE.Vector3(0, 5, 0)) < 1e-6 && u.uFallDown.value.y < -.999, 'it falls from its top edge, down');
  assert.equal(surfaces(root).length, 2, 'the river and the lake are level water; the fall is not');
  // The lake is white with air where the fall comes down into it: all along its foot, and a few metres out for a fall of ten.
  const pool = root.getObjectByName('lake_surface'), spot = waterUniforms(pool.material).uWaterChurn.value[0], line = waterUniforms(pool.material).uWaterChurnLine.value[0];
  assert.ok(fall.userData.pool && spot.w === 1 && spot.z > 2 && spot.z < 6, `white out to ${spot.z} m`);
  const across = waterUniforms(pool.material).uWaterAcross.value, along = waterUniforms(pool.material).uWaterAlong.value;
  const edge = across.clone().multiplyScalar(line.x).add(along.clone().multiplyScalar(line.y)).transformDirection(pool.matrixWorld);
  assert.ok(Math.abs(line.z - 4) < 1e-6 && Math.abs(Math.abs(edge.x) - 1) < 1e-6, `along the whole width of the fall, not ${line.z} m either way along ${edge.toArray().map(n => n.toFixed(2))}`);
  const where = pool.localToWorld(across.clone().multiplyScalar(spot.x).add(along.clone().multiplyScalar(spot.y)).add(new THREE.Vector3(0, 0, 0)));
  assert.ok(Math.abs(where.x) < 1e-3 && Math.abs(where.z - .1) < 1e-3, `under the foot of the fall, not at ${where.x.toFixed(2)}, ${where.z.toFixed(2)}`);
  assert.equal(waterUniforms(root.getObjectByName('river_surface').material).uWaterChurn.value[0].z, 0, 'the river it falls from is not');
  // Falling water is walked through.
  const walk = createWalkSurface(root), hit = walk.hit(new THREE.Vector3(0, 5, 10), new THREE.Vector3(0, 0, -1), 20);
  assert.ok(Math.abs(hit.distance - 10) < 1e-3, `the cliff stops the walker at 10 m, not the water at ${hit.distance}`);
  assert.ok(Math.abs(walk.floor(0, 2, 5) + 1.5) < 1e-3, 'the bed of the lake is its floor');

  // A fall painted white is water all the same; a blue wall, a window and a block are not.
  const others = new THREE.Group(); others.userData.worldScale = true;
  others.add(mesh(new THREE.PlaneGeometry(4, 9), matte(0xffffff), 'cascade', [0, 4.5, 0]), mesh(new THREE.PlaneGeometry(4, 9), lakeBlue(), 'feature_wall', [10, 4.5, 0]),
    mesh(new THREE.PlaneGeometry(4, 9), seeThrough(), 'window', [20, 4.5, 0]), mesh(new THREE.BoxGeometry(4, 9, 4), lakeBlue(), 'waterfall_rock', [30, 4.5, 0]), mesh(new THREE.BoxGeometry(4, 9, 4), lakeBlue(), 'waterfall', [40, 4.5, 0]),
    mesh(new THREE.BoxGeometry(80, 1, 20), matte(0x777777), 'ground', [20, -.5, 0]));
  assert.deepEqual(findWaterSheets(others).map(entry => entry.node.name), ['cascade']);
  upgradeWater(others);
  assert.ok(!others.getObjectByName('cascade_fall').userData.pool, 'with no pool under it there is no white water to show');
  assert.equal(fallUniforms(others.getObjectByName('cascade_fall').material).uFallOut.value.w, 0, 'and with nothing behind it to come clear of, it hangs where it was drawn');
  // A chute that slopes steeply is falling water too, down its own slope.
  const chute = new THREE.Group(); chute.userData.worldScale = true;
  const slide = mesh(new THREE.PlaneGeometry(5, 12), lakeBlue({ roughness: .2 }), 'rapids'); slide.rotation.x = -.35;
  chute.add(slide, mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x777777), 'ground', [0, -7, 0]));
  upgradeWater(chute);
  const steep = chute.getObjectByName('rapids_fall');
  assert.ok(steep?.userData.isWaterfall);
  assert.equal(steep.geometry, slide.geometry, 'water that slides down a slope keeps the sheet it was drawn as: it is not thrown clear of it');
  const way = fallUniforms(steep.material).uFallDown.value.clone().transformDirection(steep.matrixWorld);
  assert.ok(way.y < -.9 && way.z > .3, 'down the slope it lies on');
});

test('a sea is sounded off its land once the land is there, and what floats in it is no shore', () => {
  const root = new THREE.Group(); root.userData.worldScale = true;
  // An island whose top stands a metre out of the sea, a boat moored well off it, and a jetty.
  const island = mesh(new THREE.BoxGeometry(60, 6, 60), matte(0x4a7a3a), 'island', [0, -2, 0]);
  const boat = mesh(new THREE.BoxGeometry(12, 3, 4), matte(0x8a5a2a), 'boat', [80, .5, 0]);
  const jetty = mesh(new THREE.BoxGeometry(30, .4, 3), matte(0x8a6a4a), 'jetty', [45, .6, 20]);
  const sea = laid(new THREE.PlaneGeometry(300, 300), lakeBlue({ roughness: .2 }), 'sea', 0);
  root.add(island, boat, jetty, sea);
  upgradeWater(root);
  const water = root.getObjectByName('sea_surface'), u = waterUniforms(water.material);
  assert.ok(u.uWaterFoam.value.y > 0 && u.uWaterBedBox.value.z === 0, 'a sea has surf, and none breaks before it knows its bed');
  assert.equal(soundSeas(root), 1);
  const box = u.uWaterBedBox.value, map = u.uWaterBedMap.value.image, cells = map.width;
  const deep = (x, z) => map.data[(Math.min(cells - 1, Math.floor((z - box.y) * box.w * cells)) * cells + Math.min(cells - 1, Math.floor((x - box.x) * box.z * cells))) * 4] / 255;
  // The map covers the island with room off it for the swell to gather, not the whole sea: the cells are spent near the shore.
  assert.ok(1 / box.z < 150 && box.x < -30 && box.x + 1 / box.z > 30, `sounded over ${(1 / box.z).toFixed(0)} m around the island`);
  assert.equal(deep(0, 0), 0, 'the island is land');
  assert.ok(deep(45, 0) > .95, 'the open water off it is deep');
  assert.ok(deep(45, 20) > .95, 'a jetty stands in the water: no wave breaks on its deck');
  // A boat is too small to be a shore, and too far off to be in the map at all.
  assert.ok(80 > box.x + 1 / box.z || deep(80, 0) > .95, 'and none breaks on a boat');
  // A pond is not sounded, however much land it has round it.
  const garden = new THREE.Group(); garden.userData.worldScale = true;
  garden.add(mesh(new THREE.BoxGeometry(60, 2, 60), matte(0x4a7a3a), 'ground', [0, -1, 0]), laid(new THREE.PlaneGeometry(10, 10), lakeBlue({ roughness: .2 }), 'pond', .05));
  upgradeWater(garden);
  assert.equal(soundSeas(garden), 0);
});

test('ground a scene drew itself with MAT.surface is still the ground: it takes its photograph, and what grows on ground', async () => {
  // What MAT.surface hands back for "ground", "dirt", "grass" or "sand": a textured material named for its profile,
  // in the profile's own colour, that remembers the word the scene used.
  const drawn = (profile, asked, color = createSurfaceLibrary(THREE).material(asked).color.getHex()) => { const material = createSurfaceLibrary(THREE).material(asked, { color }); assert.equal(material.name, `surface:${profile}`); assert.ok(material.map && material.normalMap); return material; };
  assert.equal(drawnGround(drawn('ground', 'dirt')), 'earth');
  assert.equal(drawnGround(drawn('ground', 'grass')), 'grass');
  assert.equal(drawnGround(drawn('ground', 'forest floor')), 'forest');
  assert.equal(drawnGround(drawn('ground', 'ground', 0x4f8a3a)), 'grass', 'ground the scene painted green is a lawn');
  assert.equal(drawnGround(drawn('sand', 'beach')), 'sand');
  assert.equal(drawnGround(createSurfaceLibrary(THREE).material('stone')), null, 'stone, wood and metal are not ground');
  assert.equal(drawnGround(matte(0x72634a)), null);

  // An island as a model writes it when it knows the engine: every surface from MAT.surface, nothing painted flat.
  const root = new THREE.Group();
  const land = mesh(new THREE.CylinderGeometry(40, 42, 3, 48), drawn('ground', 'grass'), 'island', [0, -1.5, 0]);
  const shore = mesh(new THREE.BoxGeometry(30, 2.6, 90), drawn('sand', 'sand'), 'shore', [58, -1.7, 0]);
  const yard = mesh(new THREE.BoxGeometry(14, .1, 14), drawn('ground', 'floor'), 'hut_floor', [0, .05, 0]);
  const deck = mesh(new THREE.BoxGeometry(20, .3, 12), createSurfaceLibrary(THREE).material('planks'), 'pier', [70, .3, 30]);
  root.add(land, shore, yard, deck);
  assert.deepEqual(findPlainGround(root).map(found => [found.node.name, found.kind]), [['island', 'grass'], ['shore', 'sand']], 'a floor and a timber pier are not ground, however they were drawn');
  assert.equal(await upgradeGround(root, { scanned }), 2);
  assert.equal(land.material.name, 'scanned:grass'); assert.equal(land.userData.groundFrom, 'grass');
  assert.equal(shore.material.name, 'scanned:sand'); assert.equal(shore.userData.groundFrom, 'sand');
  // Asked for as grass and left in the profile's brown, the lawn is green, not the brown of bare earth.
  assert.ok(land.material.color.g > land.material.color.r && land.material.color.g > land.material.color.b, land.material.color.getHexString());
  assert.equal(yard.material.name, 'surface:ground', 'what is not ground keeps what it was drawn with');
  // A forest floor is ground, for all that it is called a floor.
  const wood = new THREE.Group(); wood.add(mesh(new THREE.BoxGeometry(80, 2, 80), drawn('ground', 'forest floor'), 'clearing', [0, -1, 0]));
  assert.deepEqual(findPlainGround(wood).map(found => found.kind), ['forest']);

  // In an interior nothing is ground, drawn or not.
  const hall = new THREE.Group(); hall.userData.atmosphere = 'dungeon';
  hall.add(mesh(new THREE.BoxGeometry(60, 1, 60), drawn('ground', 'dirt'), 'cave_ground', [0, -.5, 0]));
  assert.equal(findPlainGround(hall).length, 0);
});

// A level 30 m across, and what a model builds when asked to surround it: reefs out at the distance it was told to
// reach, and (as `sea` says) a sea drawn as a ring that stops short of the level, at the height of the level's ground.
function surrounded({ sea = 'ring', level = 0 } = {}) {
  const home = new THREE.Group(), backdrop = new THREE.Group();
  home.add(mesh(new THREE.BoxGeometry(30, 1, 30), matte(0x6f8f4f), 'ground', [0, -.5, 0]), mesh(new THREE.BoxGeometry(12, .1, 12), matte(0x5f9a42), 'meadow', [4, .05, 4]), mesh(new THREE.BoxGeometry(4, 3, 4), matte(0x8a6a4a), 'hut', [5, 1.5, -3]));
  backdrop.name = 'background'; Object.assign(backdrop.userData, { background: true, setPiece: true, title: 'Coral reef atoll' });
  for (let i = 0; i < 14; i++) { const reef = mesh(new THREE.SphereGeometry(7, 14, 10), matte(0xd9c79a), `reef_${i}`, [Math.cos(i / 14 * Math.PI * 2) * 141, -.4, Math.sin(i / 14 * Math.PI * 2) * 141]); reef.scale.y = .25; backdrop.add(reef); }
  if (sea) { const sheet = mesh(sea === 'ring' ? new THREE.RingGeometry(23, 160, 64) : new THREE.PlaneGeometry(320, 320), matte(0x1f8fb0, { roughness: .3 }), 'sea', [0, level, 0]); sheet.rotation.x = -Math.PI / 2; backdrop.add(sheet); }
  home.updateMatrixWorld(true);
  return { home, backdrop, where: { centre: [0, 0], radius: 21 } };
}
const kinds = found => found.map(({ node, kind }) => `${node.name}:${kind}`).sort();
const topOf = water => { water.updateWorldMatrix(true, false); return new THREE.Box3().copy((water.geometry.computeBoundingBox(), water.geometry.boundingBox)).applyMatrix4(water.matrixWorld).max.y; };

test('a backdrop standing in the same scene takes the ground from under a level: this is why it is set aside', () => {
  // The business reason for the whole arrangement: ground is found by its share of the scene and by not lying under
  // water, so a level finished together with its surroundings lost its grass, its relief, its cover and its animals.
  const { home, backdrop } = surrounded({ sea: null });
  assert.deepEqual(kinds(findPlainGround(home, {})), ['ground:grass', 'meadow:grass']);
  home.add(backdrop); home.updateMatrixWorld(true);
  assert.deepEqual(kinds(findPlainGround(home, {})), [], 'a level 30 m across is no part of a scene 290 m across');
  const flooded = surrounded({ sea: 'ring', level: 0 });
  flooded.home.add(flooded.backdrop); flooded.home.updateMatrixWorld(true);
  upgradeWater(flooded.home, { wet: true });
  assert.deepEqual(kinds(findPlainGround(flooded.home, {})).filter(name => name.startsWith('ground')), [], 'and a sea drawn at the height of its ground makes that ground a sea bed');
});

test('the sea a backdrop lays round a level becomes the level\'s own: whole, a step below its ground, on to the horizon', () => {
  for (const [sea, level] of [['ring', 0], ['plane', 0], ['plane', -6], ['ring', -.3]]) {
    const { home, backdrop, where } = surrounded({ sea, level });
    const water = layBackdropSea(home, backdrop, { ...where, wanted: true });
    assert.ok(waterUniforms(water?.material), `${sea} at ${level}: the sheet is the engine's water`);
    assert.equal(water.parent, home, 'it is the level\'s own');
    assert.equal(backdrop.parent, null, 'the backdrop is given back as it came, set aside');
    assert.ok(Math.abs(topOf(water) + .3) < 1e-6, `${sea} at ${level}: it lies a step below the ground, not at ${topOf(water)}`);
    assert.ok(sheetCover(water) > .7, 'a ring that stopped short of the level is laid whole, under it: no gap is left round the land');
    assert.deepEqual(kinds(findPlainGround(home, {})), ['ground:grass', 'meadow:grass'], 'the level keeps its ground, all of it');
    assert.equal(openSeas(home), 1);
    assert.ok(water.getObjectByName('water_horizon'), 'and its sea has no far shore');
    assert.equal(findWaterSheets(backdrop, { wet: true }).length, 0, 'the backdrop has no second sea left to draw');
  }
});

test('surroundings that are about the sea and came without one are given one; others are not', () => {
  const atoll = surrounded({ sea: null }), made = layBackdropSea(atoll.home, atoll.backdrop, { ...atoll.where, wanted: true });
  assert.ok(waterUniforms(made?.material), 'an atoll with no sea drawn has a sea');
  assert.ok(Math.abs(topOf(made) + .3) < 1e-6);
  assert.equal(made.geometry.type, 'RingGeometry', 'laid round: a square of water would be given a shore of its own, like a drawn pond');
  assert.ok(new THREE.Box3().setFromObject(made).getSize(new THREE.Vector3()).x >= 280, 'as wide as its surroundings are asked to be');
  const hills = surrounded({ sea: null });
  assert.equal(layBackdropSea(hills.home, hills.backdrop, { ...hills.where, wanted: false }), null, 'a ring of hills is not flooded');
  assert.equal(hills.backdrop.parent, null);

  // A level that already stands in its own sea keeps that one, and the backdrop's is not drawn over it.
  const island = surrounded({ sea: 'plane', level: -.2 });
  const own = mesh(new THREE.PlaneGeometry(200, 200), matte(0x1f8fb0, { roughness: .3 }), 'sea', [0, -.4, 0]); own.rotation.x = -Math.PI / 2; island.home.add(own); island.home.updateMatrixWorld(true);
  assert.equal(upgradeWater(island.home, { wet: true }), 1);
  assert.equal(layBackdropSea(island.home, island.backdrop, { ...island.where, wanted: true }), null);
  assert.equal(findWaterSheets(island.backdrop, { wet: true }).length, 0, 'the second sea is put away');
});

test('with the sea laid, a lagoon at its level and a floor just under it are put away, and the reef stays', () => {
  const { home, backdrop, where } = surrounded({ sea: 'ring', level: 0 });
  const lagoon = mesh(new THREE.CylinderGeometry(30, 30, .1, 48), matte(0x2fb0b8, { roughness: .2 }), 'lagoon', [90, -.3, 0]);
  const floor = mesh(new THREE.CylinderGeometry(150, 150, .5, 48), matte(0xd9c79a), 'seabed', [0, -.75, 0]);
  const deep = mesh(new THREE.CylinderGeometry(150, 150, .5, 48), matte(0xd9c79a), 'deep_floor', [0, -4, 0]);
  backdrop.add(lagoon, floor, deep);
  const water = layBackdropSea(home, backdrop, { ...where, wanted: true });
  home.add(backdrop); home.updateMatrixWorld(true);
  upgradeWater(backdrop, { wet: true });
  assert.equal(settleBackdrop(backdrop, water), 2);
  assert.equal(floor.userData.retired, 'seabed', 'a floor a hand under the surface would come up through every trough');
  assert.ok(!deep.userData.retired, 'the bed of deep water is seen through it');
  assert.equal(backdrop.children.filter(child => /^reef_/.test(child.name) && !child.userData.retired).length, 14);
  let lagoons = 0; backdrop.traverse(node => { if (node.isMesh && waterUniforms(node.material) && !node.userData.retired) lagoons++; });
  assert.equal(lagoons, 0, 'the lagoon is the sea that lies there already');
});

// ── Vehicles ─────────────────────────────────────────────────────────────────

// A car the way a model draws one: a slab, a smaller slab on it set back from the nose, a wheel at each corner.
// It is `long` metres along x and drives towards +x unless `towards` says otherwise.
function boxCar(name, { at = [0, 0, 0], color = 0xc0392b, long = 4.4, high = .7, lamps = false, towards = 1, wheels = 4, wheelNames = false } = {}) {
  const car = new THREE.Group(); car.name = name;
  car.add(mesh(new THREE.BoxGeometry(long, high, 1.8), matte(color), '', [0, .4 + high / 2, 0]), mesh(new THREE.BoxGeometry(long * .45, .6, 1.6), matte(0x222831), '', [-towards * long * .08, .7 + high, 0]));
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]].slice(0, wheels);
  for (const [x, z] of corners) { const wheel = mesh(new THREE.CylinderGeometry(.35, .35, .25, 16), matte(0x111111), wheelNames ? 'wheel' : '', [x * long * .32, .35, z * .9]); wheel.rotation.x = Math.PI / 2; car.add(wheel); }
  if (lamps) for (const z of [-.6, .6]) car.add(mesh(new THREE.BoxGeometry(.06, .16, .3), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c8, emissiveIntensity: 2 }), '', [towards * long / 2, .8, z]));
  car.position.set(...at);
  return car;
}
const street = (...things) => { const root = new THREE.Group(); root.userData.worldScale = true; root.add(mesh(new THREE.BoxGeometry(80, 1, 80), matte(0x3a3b3f), 'road', [0, -.5, 0]), ...things); root.updateMatrixWorld(true); return root; };

test('a stack of boxes named for a car becomes a car: as long, on the same spot, in its paint, facing the way it faced', () => {
  const taxi = boxCar('taxi_2', { at: [6, 0, -3], color: 0xf2c230, lamps: true, towards: -1 });
  taxi.rotation.y = .4;
  const root = street(taxi), before = new THREE.Box3().setFromObject(taxi), boxes = [...taxi.children];
  const [found] = findBoxVehicles(root);
  assert.equal(found.node, taxi);
  assert.deepEqual([found.kind, found.paint, found.lit, found.axis, found.front], ['sedan', 0xf2c230, true, 'x', -1], 'a taxi is a saloon, in the yellow it was drawn in, lit, its lamps at the -x end');
  assert.ok(Math.abs(found.length - 4.4) < .1, `it is ${found.length.toFixed(2)} m long`);
  assert.equal(upgradeVehicles(root), 1);
  root.updateMatrixWorld(true);
  const car = taxi.getObjectByName('vehicle');
  assert.ok(car?.userData.vehicle, 'a vehicle of the engine stands in the group');
  assert.equal(car.parent, taxi, 'in the group itself, so whatever moves the group moves the car');
  // The boxes are kept, out of sight: a game that turns one of them finds it.
  for (const box of boxes) { assert.equal(box.parent, taxi); assert.equal(box.visible, false); assert.equal(box.userData.retired, 'vehicle'); }
  // The same length on the same ground: measured along the car in its own group, where the boxes were measured.
  const own = new THREE.Box3(), inverse = taxi.matrixWorld.clone().invert();
  car.traverse(node => { if (node.isMesh) { node.geometry.computeBoundingBox(); own.union(node.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(node.matrixWorld))); } });
  assert.ok(Math.abs((own.max.x - own.min.x) - 4.46) < .25, `the car is ${(own.max.x - own.min.x).toFixed(2)} m long where the boxes were 4.46`);
  assert.ok(Math.abs(own.min.y) < .05, `it stands ${own.min.y.toFixed(3)} m off the road`);
  assert.ok(Math.abs((own.min.x + own.max.x) / 2) < .2 && Math.abs((own.min.z + own.max.z) / 2) < .2, 'it stands where the boxes stood');
  // Its nose is where the head lamps were: towards -x of the group.
  const nose = car.localToWorld(new THREE.Vector3(0, 0, 1)), tail = car.localToWorld(new THREE.Vector3(0, 0, -1));
  assert.ok(taxi.worldToLocal(nose).x < taxi.worldToLocal(tail).x, 'it faces the way its lamps did');
  assert.equal(car.userData.vehicle.lights, 'on', 'lamps that were lit are lit');
  assert.ok(new THREE.Box3().setFromObject(car).intersectsBox(before));
  assert.equal(upgradeVehicles(root), 0, 'a car is not made twice');
});

test('what is named with a car and is not one, and what only looks like one, is left alone', () => {
  const park = boxCar('car_park'), stop = boxCar('bus_stop'), cart = boxCar('cart', { color: 0x7a5230 }), wreck = boxCar('wrecked_car'), fire = boxCar('food_truck');
  // A table: a top on four legs that stand tall under it.
  const table = new THREE.Group(); table.add(mesh(new THREE.BoxGeometry(3, .1, 1.4), matte(0x7a5230), '', [0, 1, 0]));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) table.add(mesh(new THREE.CylinderGeometry(.06, .06, 1, 8), matte(0x7a5230), '', [x * 1.3, .5, z * .6]));
  const loose = boxCar('', { at: [20, 0, 0] }), twoWheeled = boxCar('', { at: [30, 0, 0], wheels: 2 });
  // A car somebody modelled: its body is not a box.
  const modelled = boxCar('car', { at: [-20, 0, 0] }); modelled.add(mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(.5, .2), new THREE.Vector2(0, .4)], 12), matte(0x999999), '', [0, 1.2, 0]));
  const root = street(park, stop, cart, wreck, fire, table, loose, twoWheeled, modelled);
  assert.deepEqual(findBoxVehicles(root), [], 'a scene that asks for no traffic has no unnamed cars in it');
  assert.equal(upgradeVehicles(root), 0);
  // The brief asks for traffic: a box with a wheel at each corner is then a car, and nothing else here is.
  assert.deepEqual(findBoxVehicles(root, { brief: 'A city street with parked cars' }).map(found => found.node), [loose]);
  // Words for a cart do not make a brief about traffic.
  assert.deepEqual(findBoxVehicles(root, { brief: 'A medieval market with a cart' }), []);
});

test('an object that is itself a car is kept as it was modelled; a car in a small scene is not', () => {
  const alone = new THREE.Group(), car = boxCar('car'); alone.add(car); alone.updateMatrixWorld(true);
  assert.deepEqual(findBoxVehicles(alone, { strict: true }), [], 'the whole object is the car: its maker meant it');
  const diorama = new THREE.Group(), parked = boxCar('car', { at: [4, 0, 2] });
  diorama.add(mesh(new THREE.BoxGeometry(24, .4, 16), matte(0x556655), 'base', [0, -.2, 0]), mesh(new THREE.BoxGeometry(6, 5, 5), matte(0xb0a090), 'house', [-5, 2.5, 0]), parked); diorama.updateMatrixWorld(true);
  assert.deepEqual(findBoxVehicles(diorama, { strict: true }).map(found => found.node), [parked]);
});

test('the kind follows the name, then the shape; a street full of cars is built lighter than one car', () => {
  const pickup = boxCar('pickup', { at: [0, 0, 10] }), camion = boxCar('camion', { at: [0, 0, 20], long: 7 }), long = boxCar('vehicle', { at: [0, 0, 30], long: 11, high: 2.2 });
  const kinds = findBoxVehicles(street(pickup, camion, long)).map(found => found.kind);
  assert.deepEqual(kinds, ['pickup', 'truck', 'bus']);
  // A pickup's cab is at the front, where a saloon's cabin sits back: the same boxes face the other way.
  assert.equal(findBoxVehicles(street(boxCar('pickup', { towards: 1 })))[0].front, -1);
  assert.equal(findBoxVehicles(street(boxCar('car', { towards: 1 })))[0].front, 1);
  const few = street(boxCar('car')), many = street(...Array.from({ length: 13 }, (_, i) => boxCar('car', { at: [(i % 5) * 8 - 16, 0, Math.floor(i / 5) * 6 - 6] })));
  assert.equal(upgradeVehicles(few), 1); assert.equal(upgradeVehicles(many), 13);
  const tier = root => { let found = null; root.traverse(node => { if (!found && node.userData?.vehicle) found = node.userData.vehicle.detail; }); return found; };
  assert.deepEqual([tier(few), tier(many)], ['near', 'far']);
});


test('a level about an island or a beach is given the sea, drawn or not; a kitchen island, a lake or a port is not', () => {
  // The business reason: an island asked for and drawn as a lawn on nothing reads as a floating plate. The sea and its
  // beach are what make it an island, so they are laid without the model having to remember them.
  for (const brief of ['a tropical island with palm trees', 'Une île déserte au milieu du lagon', 'beach volleyball arena', 'an atoll for a racing game', 'a Caribbean hideout']) assert.equal(wantsSea({ brief }), true, brief);
  for (const brief of ['a kitchen island with three stools', 'cuisine avec îlot central', 'a lake with a rowing boat', 'harbour town market', 'a forest clearing']) assert.equal(wantsSea({ brief }), false, brief);
  // With no brief, the model's own title says it; and so does ground it named as one, but not furniture.
  assert.equal(wantsSea({ title: 'Palm Island' }), true);
  const level = new THREE.Group(); level.add(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x5f9a42), 'island_ground', [0, -.5, 0])); level.updateMatrixWorld(true);
  assert.equal(wantsSea({ brief: '' }, level), true, 'ground named an island is one');
  const kitchen = new THREE.Group(); kitchen.add(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x8a7a6a), 'floor', [0, -.5, 0]), mesh(new THREE.BoxGeometry(2, 1, 1), matte(0xa0825a), 'kitchen_island', [0, .5, 0])); kitchen.updateMatrixWorld(true);
  assert.equal(wantsSea({ brief: '' }, kitchen), false, 'a kitchen island is furniture');
});

test('a level that drew a broad water of its own keeps it; a puddle or a fountain does not count', () => {
  const level = () => { const root = new THREE.Group(); root.add(mesh(new THREE.BoxGeometry(40, 1, 40), matte(0x5f9a42), 'ground', [0, -.5, 0])); return root; };
  const lagoon = level(), sheet = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)); sheet.position.y = -.3; lagoon.add(sheet);
  assert.equal(holdsBroadWater(lagoon), true);
  const square = level(), fountain = waterSurface(new THREE.CircleGeometry(2, 24).rotateX(-Math.PI / 2)); fountain.position.y = .4; square.add(fountain);
  assert.equal(holdsBroadWater(square), false);
  assert.equal(holdsBroadWater(level()), false);
});

test('the sea laid round a level shelves away from its land, so it is pale over the shallows and deepens to its colour', () => {
  // Water is shaded by how deep it is over what lies under it. Laid round a level with no bed drawn, it had nothing
  // under it but the abyss and was one flat deep blue right up to the beach.
  const { home, backdrop, where } = surrounded({ sea: null });
  const water = layBackdropSea(home, backdrop, { ...where, wanted: true });
  const bed = waterUniforms(water.material).uWaterBed.value;
  assert.ok(bed.w > 0, `a shelf of sand is supposed off the level's shore: ${bed.w}`);
  const shapes = waterUniforms(water.material).uWaterTurns.value.filter(turn => turn.z > .5);
  assert.ok(shapes.length >= 1, 'falling away from the land that stands in it');
  // The hut on the land is no shore of its own; the land is.
  assert.equal(shapes.length, 1);
});
