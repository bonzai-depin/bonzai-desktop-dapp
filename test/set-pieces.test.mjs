import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SET_PIECE_LIMIT, shedSurroundings, attachSetPieces, composeSetPieces, detailSetPieces, findSetPieces, levelPalette, piecesTitled, planSetPieces, rejoinSetPieces, setPieceBrief, splitSetPieces, stampAddresses, standIn } from '../src/components/gen3d/setPieces.js';
import { sceneSourceSeed } from '../src/components/gen3d/levelEditing.js';

const matte = (color, name = '') => { const made = new THREE.MeshStandardMaterial({ color }); made.name = name; return made; };
const box = (w, h, d, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); made.name = name; made.position.set(...at); return made; };
const sizeOf = object => { object.updateMatrixWorld(true); return new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()); };
const drawn = object => { let count = 0; object.traverse(node => { if (node.isMesh && node.visible && node.material.visible !== false) for (let at = node; at; at = at.parent) { if (!at.visible) return; if (at === object) count++; } }); return count; };

// A village the way a model lays one out in a single pass: ground, a path, a sketched cart, two stalls and two unnamed houses.
function village() {
  const root = new THREE.Group();
  root.userData.worldScale = true;
  root.add(box(60, 1, 60, matte(0x5a4a3a, 'scanned:brown_mud'), 'ground', [0, -.5, 0]), box(4, .06, 40, matte(0x777777, 'scanned:cobblestone_floor_01'), 'path', [0, .03, 0]));
  const cart = new THREE.Group(); cart.name = 'hay_cart'; cart.position.set(5, 0, -6);
  cart.add(box(2.2, .12, 1.2, matte(0x6b4a2a), '', [0, .7, 0]), box(.1, .8, .8, matte(0x151515), '', [-.8, .4, .7]), box(.1, .8, .8, matte(0x151515), '', [.8, .4, .7]));
  const stalls = [1, 2].map(n => { const stall = new THREE.Group(); stall.name = `market_stall_${n}`; stall.position.set(-5 * n, 0, 7); stall.add(box(2.6, .1, 1.2, matte(0x6b4a2a), '', [0, .9, 0]), box(3, .06, 2.2, matte(0x9a3b2f), '', [0, 2.2, 0])); return stall; });
  const houses = [[-9, -4], [9, 2]].map(([x, z]) => {
    const house = new THREE.Group(); house.position.set(x, 0, z);
    house.add(box(7, 3.2, 6, matte(0x6f9fc0, 'scanned:blue_plaster_weathered'), '', [0, 1.6, 0]), box(4.4, .12, 6.8, matte(0x8a3b2f, 'scanned:roof_tiles_14'), 'roof', [0, 4, 0]), box(.7, 1.6, .7, matte(0x3a3a3a), 'chimney', [1.7, 4.6, -1.2]));
    return house;
  });
  const coin = box(.3, .3, .3, matte(0xffd700), 'coin', [0, 1, 3]);
  root.add(cart, ...stalls, ...houses, coin);
  stampAddresses(root);
  return { root, cart, stalls, houses };
}
// A cart built on its own: longer along X, and more than a board on discs.
const cartBuilder = async root => { const cart = new THREE.Group(); for (let i = 0; i < 12; i++) cart.add(box(1.4, .05, .06, matte(0x8a6a4a), '', [0, .4 + i * .02, -.3 + i * .05])); cart.add(box(.9, .4, .05, matte(0x8a6a4a), '', [0, .2, .4])); root.add(cart); };
const cartSource = `const cart=new THREE.Group();for(let i=0;i<12;i++){const plank=new THREE.Mesh(new THREE.BoxGeometry(1.4,.05,.06),new THREE.MeshStandardMaterial({color:0x8a6a4a}));plank.position.set(0,.4+i*.02,-.3+i*.05);cart.add(plank);}root.add(cart);`;

test('what stands in a level is found; what it stands on, and what is picked up, is not', () => {
  const { root } = village(), found = findSetPieces(root), names = found.map(item => item.name);
  assert.ok(names.includes('hay_cart') && names.includes('market_stall_1') && names.includes('market_stall_2'));
  assert.ok(!names.some(name => ['ground', 'path', 'coin', 'roof', 'chimney'].includes(name)), 'ground, routes, pickups and parts of a thing are not things');
  const cart = found.find(item => item.name === 'hay_cart');
  assert.deepEqual(cart.size, [2.2, .8, 1.7], 'measured in metres, wheels included');
  assert.equal(cart.title, 'Hay cart');
});

test('a house nobody named is still a building, addressed by where it sits', () => {
  const { root, houses } = village(), buildings = findSetPieces(root).filter(item => item.title === 'Building');
  assert.equal(buildings.length, 2);
  assert.ok(buildings.every(item => /^#\d+$/.test(item.name)), 'an unnamed group is addressed by its place in the graph the level built');
  assert.equal(root.children[Number(buildings[0].name.slice(1))], houses[0]);
  assert.match(buildings[0].hint, /building/);
  assert.deepEqual(buildings[0].materials.slice(0, 2), ['blue_plaster_weathered', 'roof_tiles_14'], 'what it was sketched in, largest surface first');
});

test('things of one name are one design, and the plan never exceeds its budget of generations', () => {
  const { root } = village(), plan = planSetPieces(findSetPieces(root));
  assert.ok(plan.length <= SET_PIECE_LIMIT);
  const stall = plan.find(piece => piece.title.startsWith('Market stall'));
  assert.deepEqual(stall.targets, ['market_stall_1', 'market_stall_2'], 'two stalls are generated once and stood in both places');
  assert.equal(plan[0].title, 'Building', 'the largest things are built first');
  assert.equal(planSetPieces(findSetPieces(root), { limit: 1 }).length, 1);
  const withRoles = planSetPieces(findSetPieces(root), { plan: { parts: [{ id: 'hay_cart', role: 'A two-wheeled cart loaded with hay.' }] } });
  assert.equal(withRoles.find(piece => piece.title === 'Hay cart').role, 'A two-wheeled cart loaded with hay.', 'the level plan says more than a name');
});

test('a piece is briefed with its level, its real size and the materials around it', () => {
  const { root } = village(), piece = planSetPieces(findSetPieces(root))[0];
  const brief = setPieceBrief(piece, { brief: 'A harbour village at dawn', palette: levelPalette(root) });
  assert.match(brief, /Building/);
  assert.match(brief, /A harbour village at dawn/);
  assert.match(brief, /7 m wide/);
  assert.match(brief, /blue_plaster_weathered/, 'so the piece is built of what its neighbours are');
  assert.match(brief, /No ground/);
});

test('a piece stands where its sketch stood, at its size, and the sketch is no longer drawn', () => {
  const { root, cart } = village(), made = new THREE.Group();
  cartBuilder(made);
  const before = sizeOf(cart), place = new THREE.Box3().setFromObject(cart).getCenter(new THREE.Vector3());
  const holder = standIn(cart, made), after = sizeOf(holder), centre = new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3());
  assert.ok(Math.abs(Math.max(after.x, after.z) - Math.max(before.x, before.z)) < .05, 'as long as the sketch was long');
  assert.ok(Math.abs(centre.x - place.x) < .05 && Math.abs(centre.z - place.z) < .05, 'in the same spot');
  assert.ok(Math.abs(new THREE.Box3().setFromObject(holder).min.y) < .01, 'standing on the same floor');
  assert.equal(cart.children.filter(child => child.isMesh && child.visible).length, 0, 'the sketch is switched off');
  assert.equal(holder.parent, cart, 'and the piece hangs beneath it, so code that moves the sketch moves the piece');
  assert.equal(root.getObjectByName('hay_cart'), cart);
});

test('a slender sketch is not allowed to shrink the thing that replaces it', () => {
  const root = new THREE.Group(), pole = new THREE.Group();
  pole.name = 'street_lamp'; pole.add(box(.12, 3.4, .12, matte(0x222222), '', [0, 1.7, 0])); root.add(pole);
  const lamp = new THREE.Group();
  lamp.add(box(.14, 3, .14, matte(0x222222), '', [0, 1.5, 0]), box(.5, .5, .5, matte(0xffe0a0), '', [0, 3.2, 0]));
  assert.ok(sizeOf(standIn(pole, lamp)).y > 3.2, 'a lamp wider than the pole it was drawn as is still as tall as the pole');
});

test('pieces travel with the level source and never move its layout', () => {
  const level = `const g=new THREE.Group();g.name='hay_cart';root.add(g);\nroot.userData.entry={x:0,y:1.7,z:16};`;
  const code = composeSetPieces(level, [{ title: 'Hay cart', targets: ['hay_cart'], seed: 'piece:hay_cart', code: cartSource }]);
  assert.match(code, /await H\.setPieces\(root,\[/);
  const parts = splitSetPieces(code);
  assert.equal(parts.level.trim(), level, 'what a model is shown again is the level alone');
  assert.equal(sceneSourceSeed(code), sceneSourceSeed(level), 'adding a piece does not reseed the scatter of the level');
  assert.equal(composeSetPieces(code, []), level, 'composing with nothing gives the level back');
  const revised = `${level}\nroot.add(new THREE.Group());`;
  assert.equal(splitSetPieces(rejoinSetPieces(revised, parts.pieces)).level.trim(), revised, 'a revised level takes its pieces back');
  assert.equal(rejoinSetPieces(revised, ''), revised);
});

test('H.setPieces stands each piece in every target, and a failed piece leaves its sketch as it was', async () => {
  const { root, cart, stalls, houses } = village();
  const report = await attachSetPieces(root, [
    { title: 'Hay cart', targets: ['hay_cart'], seed: 'a', build: cartBuilder },
    { title: 'Market stall', targets: ['market_stall_1', 'market_stall_2'], seed: 'b', build: cartBuilder },
    { title: 'Building', targets: ['#5', '#6'], seed: 'c', build: async () => { throw new Error('Unknown scanned material: red_brick_03'); } },
    { title: 'Well', targets: ['well'], seed: 'd', build: cartBuilder },
  ]);
  assert.deepEqual(report.map(item => [item.title, item.ok, item.placed]), [['Hay cart', true, 1], ['Market stall', true, 2], ['Building', false, 0], ['Well', false, 0]]);
  assert.match(report[2].error, /red_brick_03/, 'the reason is kept for a repair');
  assert.ok(stalls.every(stall => stall.children.some(child => child.userData.setPiece)));
  // What an edit has just built is found again by its title, wherever it stands: the editor sweeps a light over each.
  assert.deepEqual(piecesTitled(root, 'Market stall').map(holder => holder.parent), stalls);
  assert.deepEqual(piecesTitled(root, 'Hay cart').map(holder => holder.parent), [cart]);
  assert.deepEqual(piecesTitled(root, 'Building'), [], 'a piece that failed stands nowhere');
  assert.deepEqual(piecesTitled(null, 'Hay cart'), []);
  assert.ok(houses.every(house => drawn(house) === 3), 'a building whose piece failed is still drawn as sketched');
  assert.ok(drawn(cart) > 3);
  assert.deepEqual(JSON.parse(JSON.stringify(root.userData.setPieces)), root.userData.setPieces, 'the report is plain data: it survives saving and export');
  assert.equal((await attachSetPieces(root, [{ title: 'Hay cart', targets: ['hay_cart'], build: cartBuilder }]))[0].placed, 0, 'a stand-in is never filled twice');
  assert.ok(!findSetPieces(root).some(item => item.name === 'hay_cart'), 'and is no longer a candidate');
});

test('each planned piece is generated, shown, repaired once if it fails, and dropped if it fails again', async () => {
  const level = `const a=new THREE.Group();a.name='cart';root.add(a);`, calls = { generate: [], repair: [], render: [] };
  const pieces = [{ title: 'Cart', targets: ['cart'], seed: 'c' }, { title: 'Well', targets: ['well'], seed: 'w' }, { title: 'Stall', targets: ['stall'], seed: 's' }];
  const result = await detailSetPieces({ code: level, pieces,
    generate: async piece => { calls.generate.push(piece.title); if (piece.title === 'Stall') throw new Error('Invalid scene JavaScript'); return `/* ${piece.title} v1 */`; },
    repair: async ({ piece, error }) => { calls.repair.push([piece.title, error]); return `/* ${piece.title} v2 */`; },
    // The cart fails as first written and stands once repaired; the well never stands.
    render: async code => { calls.render.push(code); return [...code.matchAll(/title:"(\w+)"[^]*?\/\* \w+ (v\d) \*\//g)].map(([, title, version]) => ({ title, ok: title === 'Cart' && version === 'v2', error: 'The piece contains no geometry' })); },
  });
  assert.deepEqual(calls.generate, ['Cart', 'Well', 'Stall']);
  assert.deepEqual(calls.repair.map(([title]) => title), ['Cart', 'Well'], 'one repair each, with the reason it failed');
  assert.equal(calls.repair[0][1], 'The piece contains no geometry');
  assert.deepEqual(result.done.map(piece => piece.title), ['Cart']);
  assert.deepEqual(result.skipped.map(item => item.title), ['Well', 'Stall']);
  assert.match(result.code, /Cart v2/);
  assert.doesNotMatch(result.code, /Well|Stall/);
  assert.equal(calls.render.at(-1), result.code, 'what is left on show is exactly what is returned');
  assert.equal(splitSetPieces(result.code).level.trim(), level);
});

test('a detail pass that is skipped part-way keeps what it has finished', async () => {
  let asked = 0;
  const result = await detailSetPieces({ code: 'root.add(new THREE.Group());', pieces: [{ title: 'A', targets: ['a'] }, { title: 'B', targets: ['b'] }],
    generate: async piece => { asked++; return `/* ${piece.title} */`; }, render: async code => [...code.matchAll(/title:"(\w)"/g)].map(([, title]) => ({ title, ok: true })), cancelled: () => asked >= 1 });
  assert.deepEqual(result.done.map(piece => piece.title), ['A']);
});

// Water as the engine makes it: a material that carries waterUniforms (gen3d/water.js).
const sea = (w, d, y, name = 'sea') => { const material = new THREE.MeshBasicMaterial(); material.waterUniforms = {}; const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material); sheet.name = name; sheet.position.y = y; return sheet; };

test('an island level details what stands on the island, never the island or its shore', () => {
  // Island Shelter (2026-12-12) detailed "Island base" and "Boundary ring": each came back with a sea of its own.
  const root = new THREE.Group();
  root.userData.worldScale = true;
  const island = new THREE.Group(); island.name = 'island_base';
  island.add(box(26, 1.2, 22, matte(0xd8c8a0, 'scanned:sand_01'), '', [0, .6, 0]));
  const shelter = new THREE.Group(); shelter.name = 'shelter_frame'; shelter.position.set(-4, 1.2, 3);
  shelter.add(box(.2, 1.9, .2, matte(0x5a3a22), '', [-1.6, .95, -.9]), box(.2, 1.9, .2, matte(0x5a3a22), '', [1.6, .95, .9]), box(4.1, .12, 1.9, matte(0x7a5a3a), '', [0, 2, 0]));
  island.add(shelter);
  const ring = new THREE.Group(); ring.name = 'boundary_ring';
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ring.add(box(3, 1.4, 1.2, matte(0x444444, 'scanned:dark_rock'), '', [Math.cos(a) * 13, .7, Math.sin(a) * 11])); }
  root.add(sea(70, 70, -.15), island, ring);
  stampAddresses(root);
  const names = findSetPieces(root).map(item => item.name);
  assert.ok(names.includes('shelter_frame'), 'what stands on the island is still detailed');
  assert.ok(!names.includes('island_base') && !names.includes('boundary_ring'), 'the island and its shore are land');
});

test('a piece that brought its own sea stands in at its own size, without the sea', () => {
  const root = new THREE.Group(), sketch = new THREE.Group(); sketch.name = 'watchtower';
  sketch.add(box(3, 6, 3, matte(0x777777), '', [0, 3, 0])); root.add(sketch);
  const made = new THREE.Group();
  made.add(box(3, 6, 3, matte(0x8a6a4a), 'tower', [0, 3, 0]), sea(120, 120, -.35, 'open_water'));
  const holder = standIn(sketch, made);
  let water = 0; holder.traverse(node => { if (node.isMesh && node.material.waterUniforms) water++; });
  assert.equal(water, 0, 'the level has its own sea');
  const size = sizeOf(holder);
  assert.ok(size.y > 5.5 && size.x < 3.5, `the tower fills its sketch (${size.x.toFixed(1)} by ${size.y.toFixed(1)}), not shrunk to fit a sea`);
});

test('water inside a thing is part of it', () => {
  const fountain = new THREE.Group();
  fountain.add(box(3, .6, 3, matte(0x999999), 'basin', [0, .3, 0]), sea(2.6, 2.6, .5, 'basin_water'));
  assert.equal(shedSurroundings(fountain), 0);
  assert.ok(fountain.getObjectByName('basin_water'));
});
