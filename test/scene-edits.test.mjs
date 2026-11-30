// The viewer's edit mode, apart from the viewer: what a click selects, what is offered for it, and how an edit is
// kept in the scene's source so that it survives reopening, export and minting.
//
// What this guards: a person clicks a hut and asks for a watchtower. Only that hut may change, the watchtower must
// stand where the hut stood, the rest of the level must not move, and a model that fails must cost nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BACKGROUND_OPTIONS, backgroundBrief, backgroundOf, buildSceneEdit, editHits, levelFootprint, objectOptions, partBrief, readSceneEdits, repaintSeed, repaintSurface, replaceBackground,
  replacePart, resolveTarget, settleSceneEdits, stampParts, noteRepaints } from '../src/components/gen3d/sceneEdits.js';
import { attachSetPieces } from '../src/components/gen3d/setPieces.js';
import { sceneSourceSeed, splitSetPieces } from '../src/components/gen3d/levelEditing.js';
import { createPaintings } from '../src/components/gen3d/paintedSurfaces.js';

const matte = (color, name = '') => { const made = new THREE.MeshStandardMaterial({ color }); made.name = name; return made; };
const box = (w, h, d, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); made.name = name; made.position.set(...at); return made; };
const worldBox = object => { object.updateMatrixWorld(true); return new THREE.Box3().setFromObject(object); };
const hitOn = (object, extra = {}) => { object.updateWorldMatrix(true, false); return { object, point: new THREE.Vector3().setFromMatrixPosition(object.matrixWorld), face: { materialIndex: 0 }, ...extra }; };

// An island the way a model lays one out: ground, a hut, a village of two houses, a rock, crates drawn as one mesh.
function island() {
  const root = new THREE.Group();
  root.userData.worldScale = true;
  const ground = box(60, 1, 60, matte(0x5fa043, 'scanned:grass_meadow'), 'ground', [0, -.5, 0]);
  ground.userData.groundFrom = 'grass';
  const hut = new THREE.Group(); hut.name = 'hut'; hut.position.set(6, 0, -4);
  const walls = box(4, 2.4, 3, matte(0xc9b38a), 'hut_walls', [0, 1.2, 0]), roof = box(4.6, .3, 3.6, matte(0x7a4a2a, 'scanned:thatch'), 'hut_roof', [0, 2.55, 0]);
  hut.add(walls, roof);
  const village = new THREE.Group(); village.name = 'village';
  const houses = [[-12, 6], [-18, -3]].map(([x, z], i) => { const house = new THREE.Group(); house.name = `house_${i + 1}`; house.position.set(x, 0, z); house.add(box(5, 3, 4, matte(0xd8d2c4), 'walls', [0, 1.5, 0]), box(5.4, .3, 4.4, matte(0x8a3b2f), 'roof', [0, 3.15, 0])); return house; });
  village.add(...houses);
  const rock = box(2, 1.4, 1.8, matte(0x808080), 'rock', [0, .7, 12]);
  const crates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matte(0x8a6a4a), 3); crates.name = 'crates';
  for (let i = 0; i < 3; i++) crates.setMatrixAt(i, new THREE.Matrix4().makeTranslation(14 + i * 2, .5, 10));
  root.add(ground, hut, village, rock, crates);
  stampParts(root);
  return { root, ground, hut, walls, roof, village, houses, rock, crates };
}
const towerBuilder = async group => { group.add(box(1, 6, 1, matte(0x777777), 'tower', [0, 3, 0])); };

test('a click selects the thing the scene\'s code built there, not the folder it is kept in', () => {
  const { root, hut, roof, houses, ground, rock, crates } = island();
  const onRoof = resolveTarget(root, hitOn(roof));
  assert.deepEqual([onRoof.kind, onRoof.target, onRoof.title], ['object', 'hut', 'Hut'], 'the roof belongs to the hut: the hut is what is built again');
  assert.equal(onRoof.node, hut);
  assert.deepEqual(onRoof.size, [4.6, 2.7, 3.6], 'and it is asked for at the size it stands at');
  const onHouse = resolveTarget(root, hitOn(houses[1].children[0]));
  assert.deepEqual([onHouse.kind, onHouse.target], ['object', 'house_2'], 'a village is a folder of houses: one house is selected, not all of them');
  assert.equal(resolveTarget(root, hitOn(rock)).target, 'rock');
  const onGround = resolveTarget(root, hitOn(ground));
  assert.equal(onGround.kind, 'surface', 'the ground is painted, not built again as an object');
  assert.match(onGround.surface.description, /grass/i);
  const onCrate = resolveTarget(root, hitOn(crates, { instanceId: 2 }));
  assert.deepEqual([onCrate.kind, onCrate.target, onCrate.size], ['object', `${crates.userData.editPath}@2`, [1, 1, 1]], 'one crate of a mesh that draws three is its own target');
  assert.equal(resolveTarget(root, null).kind, 'background', 'a click on the sky is a click on what surrounds the level');
});

test('grass, dust and animals are clicked through to what lies beneath', () => {
  const { root, ground } = island();
  const tuft = box(1, 1, 1, matte(0x3a7a2a), 'tuft', [0, 1, 0]); const cover = new THREE.Group(); cover.userData.generatedBy = 'cover'; cover.add(tuft);
  const rabbit = box(1, 1, 1, matte(0xffffff), 'rabbit', [0, 3, 0]); rabbit.userData.generatedBy = 'wildlife';
  root.add(cover, rabbit); root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 20, 0), new THREE.Vector3(0, -1, 0));
  const hits = editHits(root, ray);
  assert.equal(hits[0].object, ground);
  assert.equal(resolveTarget(root, hits[0]).kind, 'surface');
});

test('what is offered fits what was clicked', () => {
  assert.ok(objectOptions(['palm_tree_3']).includes('oak') && objectOptions(['palm_tree_3']).includes('palm'), 'a tree offers other trees');
  assert.ok(objectOptions(['fisherman', 'hut']).includes('watchtower'), 'a hut offers other buildings');
  assert.deepEqual(['statue', 'well', 'campfire'].filter(option => objectOptions(['rock']).includes(option)), ['statue', 'well', 'campfire'], 'a rock offers what could stand there');
  assert.ok(objectOptions(['thing']).length >= 4, 'something nobody named is still offered something');
  assert.ok(['openSea', 'coralAtoll', 'mountains', 'cityskyline'].every(option => BACKGROUND_OPTIONS.includes(option)));
});

test('a regenerated thing is kept in the source as a piece of its own, and the level is not reshuffled', () => {
  const level = `const hut=new THREE.Group();hut.name='hut';root.add(hut);\nfor(let i=0;i<9;i++){const t=new THREE.Group();t.position.x=Math.random()*40;root.add(t);}`;
  const first = replacePart(level, { title: 'Watchtower', target: 'hut', size: [4.6, 2.7, 3.6], seed: 's1', code: `root.add(new THREE.Mesh(new THREE.BoxGeometry(1,6,1),MAT.stone));` });
  assert.match(first.code, /await H\.setPieces\(root,\[/);
  assert.equal(first.index, 0);
  assert.equal(splitSetPieces(first.code).level.trim(), level, 'what a model is shown on a later revision is the level alone');
  assert.equal(sceneSourceSeed(first.code), sceneSourceSeed(level), 'the trees stay where they were scattered');
  const read = readSceneEdits(first.code);
  assert.deepEqual(read.pieces.map(piece => [piece.title, piece.targets, piece.size, piece.seed]), [['Watchtower', ['hut'], [4.6, 2.7, 3.6], 's1']]);
  // Asked again for the same hut: the watchtower gives way, it is not stacked on.
  const second = replacePart(first.code, { title: 'Windmill', target: 'hut', seed: 's2', code: `root.add(new THREE.Mesh(new THREE.BoxGeometry(2,8,2),MAT.stone));` });
  assert.deepEqual(readSceneEdits(second.code).pieces.map(piece => piece.title), ['Windmill']);
  // A design that served two houses keeps the other when one is built again.
  const shared = replacePart(level, { title: 'House', target: 'house_1', seed: 'h', code: 'root.add(new THREE.Group());' });
  const both = readSceneEdits(shared.code); both.pieces[0].targets.push('house_2');
  const split = replacePart(first.code.replace("targets:[\"hut\"]", 'targets:["hut","house_2"]'), { title: 'Inn', target: 'house_2', seed: 'i', code: 'root.add(new THREE.Group());' });
  assert.deepEqual(readSceneEdits(split.code).pieces.map(piece => [piece.title, piece.targets]), [['Watchtower', ['hut']], ['Inn', ['house_2']]]);
  assert.equal(split.index, 1);
});

test('the new thing stands where the old one stood: same place, same ground, the rest untouched', async () => {
  const { root, hut, houses, rock, crates } = island();
  const before = worldBox(hut), others = [houses[0], houses[1], rock].map(node => worldBox(node).clone());
  const target = resolveTarget(root, hitOn(hut.children[1]));
  const report = await attachSetPieces(root, [{ title: 'Watchtower', targets: [target.target], size: target.size, build: towerBuilder }]);
  assert.equal(report[0].ok, true);
  const tower = hut.children.find(child => child.userData.setPiece), after = worldBox(tower);
  assert.ok(Math.abs(after.min.y - before.min.y) < 1e-6, 'it stands on the same ground');
  assert.ok(Math.abs((after.min.x + after.max.x) / 2 - (before.min.x + before.max.x) / 2) < 1e-6 && Math.abs((after.min.z + after.max.z) / 2 - (before.min.z + before.max.z) / 2) < 1e-6, 'over the same spot');
  assert.ok(after.max.y - after.min.y <= Math.max(4.6, 2.7, 3.6) + 1e-6, 'within the room the hut took');
  assert.ok(hut.children.filter(child => !child.userData.setPiece).every(child => child.visible === false), 'the hut is drawn no more');
  [houses[0], houses[1], rock].forEach((node, i) => assert.ok(worldBox(node).equals(others[i]), 'nothing else moved'));
  // The piece is now what a click on it selects, and it can be asked for again.
  assert.equal(resolveTarget(root, hitOn(tower.children[0].children[0].children[0])).target, 'hut');
  // One crate of three: that one goes, a piece hangs in its place, the others are still drawn.
  const crate = resolveTarget(root, hitOn(crates, { instanceId: 1 }));
  const second = await attachSetPieces(root, [{ title: 'Chest', targets: [crate.target], build: towerBuilder }]);
  assert.equal(second[0].ok, true);
  const placed = new THREE.Matrix4(); crates.getMatrixAt(1, placed);
  assert.equal(placed.elements[0], 0, 'the instance is drawn no more');
  crates.getMatrixAt(0, placed); assert.equal(placed.elements[0], 1);
  const chest = worldBox(crates.children.find(child => child.userData.setPiece));
  assert.ok(Math.abs((chest.min.x + chest.max.x) / 2 - 16) < 1e-6 && Math.abs(chest.min.y) < 1e-6, 'and the chest stands where that crate stood');
});

test('a tree drawn as a trunk and a crown is replaced whole', async () => {
  const sketched = () => {
    const { root } = island();
    const trunk = box(.4, 3, .4, matte(0x6b4a2a), 'trunk', [20, 1.5, -10]), crown = box(2.4, 2.4, 2.4, matte(0x2f7a2f), 'crown', [20, 4, -10]);
    root.add(trunk, crown); stampParts(root); root.updateMatrixWorld(true);
    return { root, trunk, crown };
  };
  // The engine grew a tree there: the sketch is retired, and what is clicked is the planting.
  const { root, trunk, crown } = sketched();
  for (const node of [trunk, crown]) { node.visible = false; node.layers.disableAll(); node.userData.retired = 'tree'; }
  const planted = new THREE.Group(); planted.userData.trees = { kind: 'broadleaf', count: 1 };
  const grown = box(3, 6, 3, matte(0x2f7a2f), 'tree_crowns', [20, 3, -10]); planted.add(grown); root.add(planted); root.updateMatrixWorld(true);
  const target = resolveTarget(root, { object: grown, point: new THREE.Vector3(20.3, 4, -9.8), face: { materialIndex: 0 } });
  assert.equal(target.kind, 'object');
  assert.match(target.title, /tree/i);
  assert.ok(objectOptions(target.words).includes('palm'));
  assert.equal(target.node, trunk);
  assert.deepEqual(target.hides, ['crown'], 'the crown goes with the trunk it stood on');
  assert.deepEqual(target.size, [2.4, 5.2, 2.4], 'and the new tree is asked for at the height of the whole sketch');
  // The scene is built again from its source: the piece stands in for the sketch before the engine would grow a tree there.
  const again = sketched();
  const report = await attachSetPieces(again.root, [{ title: 'Palm', targets: [target.target], hides: target.hides, size: target.size, build: towerBuilder }]);
  assert.equal(report[0].ok, true);
  const palm = worldBox(again.trunk.children.find(child => child.userData.setPiece));
  assert.ok(Math.abs(palm.max.y - palm.min.y - 5.2) < 1e-6 && Math.abs(palm.min.y) < 1e-6, 'as tall as the tree it replaces, standing on its ground');
  assert.equal(again.crown.visible === false || again.crown.userData.retired === 'piece', true, 'and no crown is left hanging over it');
});

test('what surrounds a level is one piece on its root, replaced when asked again and left out of the level\'s measure', async () => {
  const { root } = island();
  const footprint = levelFootprint(root);
  assert.deepEqual([footprint.size, footprint.ground], [[60, 60], 0]);
  const brief = backgroundBrief({ prompt: 'A coral reef atoll', footprint }, { brief: 'An island shelter' });
  assert.match(brief, /^Create the surroundings of an existing level: A coral reef atoll\./);
  assert.match(brief, /nothing nearer than \d+(\.\d+)? m/);
  // A sea drawn at the height of the level's ground floods it, and a floor laid across the level buries it: the brief says where both go.
  assert.match(brief, /ONE flat sheet named "sea".* at y = -0\.3, .*passing under the level/);
  assert.match(brief, /Lay no floor, ground or sea bed across the level itself or at the height of its ground/);
  const level = `const g=new THREE.Group();g.name='hut';root.add(g);`;
  const sea = replaceBackground(level, { title: 'Open sea', seed: 'b1', code: 'root.add(new THREE.Group());' });
  const reef = replaceBackground(replacePart(sea.code, { title: 'Tower', target: 'hut', code: 'root.add(new THREE.Group());' }).code, { title: 'Coral reef atoll', seed: 'b2', code: 'root.add(new THREE.Group());' });
  assert.deepEqual(readSceneEdits(reef.code).pieces.map(piece => [piece.title, !!piece.background]), [['Tower', false], ['Coral reef atoll', true]], 'one background, built after the things it surrounds');
  assert.equal(reef.index, 1);
  assert.equal(sceneSourceSeed(reef.code), sceneSourceSeed(level));
  const ring = async group => { group.userData.atmosphere = 'night'; group.add(box(400, 40, 20, matte(0x666666), 'mountain', [0, 20, -200])); };
  await attachSetPieces(root, [{ title: 'Open sea', background: true, build: ring }]);
  const report = await attachSetPieces(root, [{ title: 'Mountain range', background: true, build: ring }]);
  assert.equal(report[0].ok, true);
  assert.equal(root.children.filter(child => child.userData.background).length, 1, 'asked again, it takes the place of the last one');
  assert.equal(backgroundOf(root).userData.title, 'Mountain range');
  assert.equal(root.userData.atmosphere, 'night', 'a background that sets the hour sets it for the scene');
  settleSceneEdits(root);
  assert.deepEqual(levelFootprint(root).size, [60, 60], 'the level is still as large as it was');
  assert.equal(resolveTarget(root, hitOn(backgroundOf(root).children[0])).kind, 'background', 'a click on the mountains is a click on the background');
  assert.equal((await attachSetPieces(root, [{ title: 'Nothing', background: true, build: async () => {} }]))[0].ok, false, 'a background of nothing is refused');
  assert.equal(backgroundOf(root).userData.title, 'Mountain range', 'and the one that stood stays');
});

test('a repaint is another seed for that surface: a new painting for every material that carries it, kept in the source', () => {
  const { root, ground, walls, houses } = island();
  const paintings = createPaintings();
  // The ground was chosen by the engine; both houses share one plain wall colour nobody asked to paint.
  const asked = 'Meadow grass seen from directly above, dense short blades with clover and a few tiny wildflowers, green';
  ground.material.userData.generated = { key: 'p00000000', kind: 'surface', description: asked, over: 'scan' };
  const onGround = resolveTarget(root, hitOn(ground)).surface;
  assert.equal(onGround.description, asked);
  const first = paintings.repaint(root, [{ ...onGround, seed: 1 }]);
  assert.equal(first.jobs.length, 1);
  assert.notEqual(first.jobs[0].key, 'p00000000', 'another seed is another painting');
  assert.equal(ground.material.userData.generated.key, first.jobs[0].key);
  assert.match(first.jobs[0].prompt, /Seamless tileable texture/);
  const again = paintings.repaint(root, [{ ...onGround, seed: 2 }]);
  assert.notEqual(again.jobs[0].key, first.jobs[0].key);
  assert.deepEqual(paintings.pending().map(job => job.key), [again.jobs[0].key], 'only the painting now wanted is asked of the image model');
  again.undo();
  assert.equal(ground.material.userData.generated.key, first.jobs[0].key, 'a repaint that failed puts back what the surface was waiting for');
  // A wall nobody asked to paint: painted within the thing that was clicked, not on every wall of that colour.
  const onWall = resolveTarget(root, hitOn(walls)).surface;
  assert.deepEqual(onWall.match, { name: '', color: '#c9b38a', part: 'hut' });
  const scope = root.getObjectByName('hut');
  const wall = paintings.repaint(scope, [{ ...onWall, seed: 1 }]);
  assert.equal(walls.material.userData.generated.key, wall.jobs[0].key);
  assert.equal(houses[0].children[0].material.userData.generated, undefined);
  // In the source: the seed is read back, and counted on from.
  const level = `const g=new THREE.Group();g.name='hut';root.add(g);`;
  const kept = repaintSurface(level, { kind: onGround.kind, description: onGround.description, match: onGround.match, seed: 1 });
  assert.match(kept, /H\.repaint\?\.\(root,\[/);
  assert.equal(repaintSeed(kept, onGround), 1);
  assert.equal(repaintSeed(repaintSurface(kept, { ...onGround, seed: 2 }), onGround), 2);
  assert.equal(readSceneEdits(repaintSurface(kept, { ...onGround, seed: 2 })).repaints.length, 1, 'one entry for one surface');
  assert.equal(sceneSourceSeed(kept), sceneSourceSeed(level));
  assert.equal(splitSetPieces(kept).level.trim(), level);
  // Built again from that source, the surface waits for the painting of its seed.
  const rebuilt = island();
  rebuilt.ground.material.userData.generated = { key: 'p00000000', kind: 'surface', description: asked, over: 'scan' };
  rebuilt.root.userData.repaints = readSceneEdits(kept).repaints;
  assert.equal(settleSceneEdits(rebuilt.root, createPaintings()), 1);
  assert.equal(rebuilt.ground.material.userData.generated.key, first.jobs[0].key);
});

test('a level set into a game keeps its painted part and its surroundings, said of its own root', async () => {
  // Two levels of one game, each under its own root, built from the same source: both have a hut with plain walls.
  const game = new THREE.Group(), first = island(), second = island();
  game.add(first.root, second.root);
  const onWall = resolveTarget(first.root, hitOn(first.walls)).surface;
  // The source of the first level says its hut's walls were painted again; the second says nothing.
  noteRepaints(first.root, [{ ...onWall, seed: 3 }, null, { seed: 1 }]);
  assert.equal(first.root.userData.repaints.length, 1, 'what is not a surface is left out');
  assert.equal(JSON.stringify(first.root.userData.repaints).includes('"part":"hut"'), true, 'kept as plain data, safe to export with the scene');
  await attachSetPieces(second.root, [{ title: 'Open sea', background: true, build: async group => { group.add(box(900, 1, 900, matte(0x2a5a8a), 'sea', [0, -1, 0])); } }]);
  stampParts(game);
  assert.equal(settleSceneEdits(game, createPaintings()), 1);
  assert.ok(first.walls.material.userData.generated?.key, 'the walls of that level\'s hut wait for their painting');
  assert.equal(second.walls.material.userData.generated, undefined, 'the same walls in the other level do not');
  assert.equal(first.houses[0].children[0].material.userData.generated, undefined);
  assert.equal(second.root.children.find(child => child.userData.background).children[0].userData.excludeFromBBox, true, 'surroundings a level deeper are still left out of the measure');
});

test('an edit that cannot be made to stand leaves the scene and its source as they were', async () => {
  const level = `const g=new THREE.Group();g.name='hut';root.add(g);`, shown = [];
  const compose = source => replacePart(level, { title: 'Tower', target: 'hut', code: source });
  // Fails, is repaired once, fails again: the level is put back on show and the reason is given.
  await assert.rejects(buildSceneEdit({ code: level, compose, generate: async () => 'broken();', repair: async () => 'stillBroken();',
    render: async code => { shown.push(code); if (code !== level) throw new Error('broken is not defined'); return []; } }), /broken is not defined/);
  assert.equal(shown.length, 3);
  assert.equal(shown.at(-1), level, 'what is on show at the end is the scene as it was');
  // Repaired once and standing: the new source is returned.
  let repairs = 0;
  const done = await buildSceneEdit({ code: level, compose, generate: async () => 'first();', repair: async () => { repairs++; return 'second();'; },
    render: async code => (code.includes('first()') ? [{ ok: false, error: 'first is not defined' }] : [{ ok: true }]) });
  assert.equal(repairs, 1);
  assert.match(done.code, /second\(\)/);
  // Stopped while the model was writing: nothing was shown, nothing is put back, nothing is kept.
  const seen = [];
  await assert.rejects(buildSceneEdit({ code: level, compose, generate: async () => 'x();', cancelled: () => true, render: async code => { seen.push(code); return [{ ok: true }]; } }), error => error.code === 'cancelled');
  assert.deepEqual(seen, []);
});

test('a thing is asked for as itself, in the level it stands in and at the room it has', () => {
  const brief = partBrief({ title: 'Hut', prompt: 'A stone watchtower with a beacon', size: [4.6, 2.7, 3.6] }, { brief: 'A sheltered island', palette: [{ id: 'thatch', where: ['hut roof'] }] });
  assert.match(brief, /^Create one original game asset: A stone watchtower with a beacon\./);
  assert.match(brief, /takes the place of the hut/);
  assert.match(brief, /4\.6 m wide \(X\), 2\.7 m tall \(Y\) and 3\.6 m deep \(Z\)/);
  assert.match(brief, /A sheltered island/);
  assert.match(brief, /thatch \(hut roof\)/);
  assert.match(brief, /No ground, terrain, sky, water/);
});
