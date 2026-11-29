import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHADE_CELLS, createShade, shadeBox, shadeCasters, shadeDirections, shadeMaterial, shadeSeen, shadeWaters, shades } from '../src/components/gen3d/shade.js';
import { drawnByNodes, sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, ...options });
const box = (w, h, d, x, y, z, material = lit()) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.position.set(x, y, z); return mesh; };
const scene = (...parts) => { const root = new THREE.Group(); for (const part of parts) root.add(part); root.updateMatrixWorld(true); return root; };
const measured = (root, options = {}) => {
  const shade = createShade(), casters = shadeCasters(root), bounds = new THREE.Box3();
  for (const [mesh] of casters) bounds.expandByObject(mesh);
  shade.stats = shade.measure(casters, shadeBox(bounds, options), options);
  return shade;
};
const UP = [0, 1, 0], DOWN = [0, -1, 0];
const compiled = material => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};

test('open ground keeps all of its sky, and a plain does not shade what stands on it', () => {
  const shade = measured(scene(box(180, 3, 150, 0, -1.5, 0)));
  assert.ok(shade.seen([40, 0, 40], UP) > .97);
  assert.ok(shade.seen([-60, 0, 10], UP) > .97);
  // Half the sphere is ground everywhere on a plain. That is no shade: a wall standing on it, or the underside of a
  // thing held over it, is as open as a place can be.
  assert.equal(shadeSeen([0, .75, 0], .5, UP), 1);
  assert.equal(shadeSeen([0, .75, 0], .5, DOWN), 1);
  assert.ok(shadeSeen([0, .75, 0], .5, [1, 0, 0]) > .97);
  assert.equal(shadeSeen([0, 0, 0], 1, [0, 0, 1]), 1);
});

test('a cliff shades the ground at its foot, less a few steps out, and not the far side of the map', () => {
  const shade = measured(scene(box(180, 3, 150, 0, -1.5, 0), box(110, 12, 30, 0, 6, -55), box(6, 4, 5, -10, 2, 10)));
  const foot = shade.seen([0, 0, -39.5], UP), near = shade.seen([0, 0, -34], UP), away = shade.seen([0, 0, -20], UP), far = shade.seen([0, 0, 60], UP);
  assert.ok(foot < .6, `foot ${foot}`);
  assert.ok(near > foot + .1 && near < .85, `near ${near}`);
  assert.ok(away > near + .1, `away ${away}`);
  assert.ok(far > .97, `far ${far}`);
  // The cliff's own face looks out over the plain, and its top at the whole sky.
  assert.ok(shade.seen([0, 6, -40], [0, 0, 1]) > .75);
  assert.ok(shade.seen([0, 12, -55], UP) > .97);
  // A hut is small in a level's grid and still seats itself on the ground.
  assert.ok(shade.seen([-6.5, 0, 10], UP) < .8);
});

test('a roof keeps the sky off what is under it and not off what is on it', () => {
  const posts = [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]].map(([x, z]) => box(.4, 3, .4, x, 1.5, z));
  const shade = measured(scene(box(60, 1, 60, 0, -.5, 0), box(10, .3, 10, 0, 3.15, 0), ...posts));
  const under = shade.seen([0, 0, 0], UP), edge = shade.seen([4.5, 0, 0], UP), outside = shade.seen([10, 0, 0], UP);
  assert.ok(under < .45, `under ${under}`);
  assert.ok(edge > under + .1 && edge < outside, `edge ${edge}`);
  assert.ok(outside > .8, `outside ${outside}`);
  assert.ok(shade.seen([0, 3, 0], DOWN) < .45);
  assert.ok(shade.seen([0, 3.3, 0], UP) > .97);
});

test('a closed room is dark inside and its outer walls are not: nothing leaks through a wall', () => {
  const walls = [box(8, 3, .3, 0, 1.5, -4), box(8, 3, .3, 0, 1.5, 4), box(.3, 3, 8, -4, 1.5, 0), box(.3, 3, 8, 4, 1.5, 0)];
  const shade = measured(scene(box(40, 1, 40, 0, -.5, 0), box(8, .3, 8, 0, 3.15, 0), ...walls));
  assert.ok(shade.seen([0, 0, 0], UP) < .15);
  assert.ok(shade.seen([3.85, 1.5, 0], [-1, 0, 0]) < .15);
  assert.ok(shade.seen([4.15, 1.5, 0], [1, 0, 0]) > .7);
  assert.ok(shade.seen([8, 0, 0], UP) > .7);
  assert.ok(shade.seen([0, 3.3, 0], UP) > .97);
});

test('an object shades the floor it stands on, which is the viewer\'s and not its own', () => {
  const legs = [[-.7, -.35], [.7, -.35], [-.7, .35], [.7, .35]].map(([x, z]) => box(.08, .72, .08, x, .36, z));
  const shade = measured(scene(box(1.6, .08, .9, 0, .76, 0), ...legs), { object: true, whole: true, floor: 0 });
  const under = shade.seen([0, 0, 0], UP), beside = shade.seen([1.3, 0, 0], UP);
  assert.ok(under < .7, `under ${under}`);
  assert.ok(beside > .85, `beside ${beside}`);
  assert.ok(shade.seen([0, .72, 0], DOWN) < .65);
  assert.ok(shade.seen([0, .8, 0], UP) > .95);
  // Without the floor there is nothing under the table to be shaded from, and the grid still reaches past the object.
  const lone = measured(scene(box(1.6, .08, .9, 0, .76, 0), ...legs.map(leg => leg.clone())), { object: true, whole: true });
  assert.ok(lone.seen([0, .72, 0], DOWN) > shade.seen([0, .72, 0], DOWN));
  assert.ok(lone.grid.size[0] > 1.6 * 1.5);
});

test('water, glass, grass and whatever a game moves cast no shade; leaves cast part of one', () => {
  const pond = box(10, .1, 10, 0, .05, 0, new THREE.MeshPhysicalMaterial({ transmission: 1, roughness: .05 }));
  const pane = box(4, 3, .1, 0, 1.5, 0, lit({ transparent: true, opacity: .3 }));
  const lens = box(2, 2, 2, 0, 1, 0, new THREE.ShaderMaterial());
  const grass = box(10, .3, 10, 0, .15, 0); grass.name = 'grass';
  const hidden = box(2, 2, 2, 0, 1, 0); hidden.visible = false;
  const helper = box(2, 2, 2, 0, 1, 0); helper.userData.excludeFromBBox = true;
  const kept = box(2, 2, 2, 0, 1, 0); kept.userData.shade = false;
  const actor = new THREE.Group(); actor.add(box(1, 2, 1, 0, 1, 0));
  const crown = box(4, 4, 4, 0, 6, 0, lit({ alphaTest: .5 })), wall = box(6, 3, .3, 0, 1.5, 5);
  const root = scene(pond, pane, lens, grass, hidden, helper, kept, actor, crown, wall);
  const casters = shadeCasters(root, { skip: new Set([actor]) });
  assert.deepEqual(casters.map(([mesh]) => mesh), [crown, wall]);
  assert.ok(casters[0][1] > .2 && casters[0][1] < .7);
  assert.equal(casters[1][1], 1);
  assert.equal(shadeCasters(root).length, 3, 'an actor nobody named is part of the place');
});

test('what lies under water keeps all of its light, so water reads as it was made', () => {
  // A stone cistern, full. Its floor lies deep between four walls and would be shaded like the floor of a room.
  const walls = [box(2, 2, .2, 0, 1, -.9), box(2, 2, .2, 0, 1, .9), box(.2, 2, 2, -.9, 1, 0), box(.2, 2, 2, .9, 1, 0)], floor = box(2, .1, 2, 0, .05, 0);
  const sheet = (name, material) => { const made = box(1.6, .02, 1.6, 0, 1.7, 0, material); made.name = name; return made; };
  const water = sheet('cistern_water', new THREE.MeshPhysicalMaterial({ transmission: .9, roughness: .05, transparent: true }));
  const engine = sheet('surface', new THREE.ShaderMaterial()); engine.material.waterUniforms = {};
  const glass = sheet('glass_lid', new THREE.MeshPhysicalMaterial({ transmission: .9, roughness: .05, transparent: true }));
  const measure = (...extra) => {
    const root = scene(floor.clone(), ...walls.map(wall => wall.clone()), ...extra), shade = createShade(), casters = shadeCasters(root), bounds = new THREE.Box3();
    for (const [mesh] of casters) bounds.expandByObject(mesh);
    const waters = shadeWaters(root);
    shade.measure(casters, shadeBox(bounds, { object: true }), { whole: true, floor: 0, waters });
    return { shade, waters };
  };
  const dry = measure(), wet = measure(water), made = measure(engine), lidded = measure(glass);
  assert.equal(dry.waters.length, 0);
  assert.ok(dry.shade.seen([0, .1, 0], UP) < .6, `dry, the floor of the cistern is in shade (${dry.shade.seen([0, .1, 0], UP).toFixed(2)})`);
  // Under water, by name or by the engine's own material, it is lit as under open sky: bed, walls and all.
  for (const { shade, waters } of [wet, made]) {
    assert.equal(waters.length, 1);
    assert.equal(shade.seen([0, .1, 0], UP), 1);
    assert.equal(shade.seen([.6, .1, .6], UP), 1);
    assert.equal(shade.seen([.8, .8, 0], [-1, 0, 0]), 1);
    // Well away from the water the ground is as shaded as it was.
    assert.ok(Math.abs(shade.seen([1.6, 0, 0], UP) - dry.shade.seen([1.6, 0, 0], UP)) < .05);
  }
  // A sheet of glass is not water: what is under it is shaded as before.
  assert.equal(lidded.waters.length, 0);
  assert.ok(lidded.shade.seen([0, .1, 0], UP) < .6);
});

// The engine's own water: a solid sheet drawn by shaders of its own, which the measure lays in like any other surface.
const made = () => { const material = new THREE.MeshPhysicalMaterial({ color: 0x2b8f96 }); material.waterUniforms = {}; return material; };
const placed = (mesh, x, y, z, name = '') => { mesh.position.set(x, y, z); mesh.name = name; return mesh; };
const lying = (geometry, material, x, y, z, name) => { const mesh = placed(new THREE.Mesh(geometry, material), x, y, z, name); mesh.rotation.x = -Math.PI / 2; return mesh; };
// The same scene measured as built, and with its water spared.
const both = (root, options = {}) => {
  const casters = shadeCasters(root), bounds = new THREE.Box3(), dry = createShade(), wet = createShade();
  for (const [mesh] of casters) bounds.expandByObject(mesh);
  dry.measure(casters, shadeBox(bounds, options), options);
  wet.measure(casters, shadeBox(bounds, options), { ...options, waters: shadeWaters(root) });
  return { dry, wet, same: (point, normal = UP) => Math.abs(dry.seen(point, normal) - wet.seen(point, normal)) < .02 };
};

test('a basin\'s water is spared and the floor it stands on is not: no light patch is left around a vessel', () => {
  // A stone basin on the studio floor: a flared wall, a thick base, a round sheet of water under the rim.
  const wall = placed(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1, .6, 48, 1, true), lit({ side: THREE.DoubleSide })), 0, .3, 0);
  const base = placed(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, .12, 48), lit()), 0, .06, 0);
  const { dry, wet, same } = both(scene(wall, base, lying(new THREE.CircleGeometry(1.02, 64), made(), 0, .48, 0, 'BasinWater')), { object: true, whole: true, floor: 0 });
  // Seen through the water: the bed in its middle and at the wall, all the way round, and the wall under the surface.
  assert.ok(dry.seen([0, .12, 0]) < .4, 'as built, the bed is in the shade of the walls and of the sheet over it');
  const round = Array.from({ length: 32 }, (_, step) => step * Math.PI / 16 + .05);
  for (const turn of round) {
    assert.ok(wet.seen([Math.cos(turn) * .95, .12, Math.sin(turn) * .95]) > .98, `the bed at the wall, ${turn.toFixed(2)} round`);
    for (const height of [.16, .3, .44]) {
      const out = 1 + height / 6 + .003, wall = [Math.cos(turn) * out, height, Math.sin(turn) * out];
      assert.ok(wet.seen(wall, [-Math.cos(turn) * .986, .164, -Math.sin(turn) * .986]) > .98, `the wall under water, ${turn.toFixed(2)} round at ${height}`);
      // The other side of the same wall is dry, and as shaded as it was: one cell holds both.
      assert.ok(same(wall, [Math.cos(turn) * .986, -.164, Math.sin(turn) * .986]), `the outside of the wall, ${turn.toFixed(2)} round at ${height}`);
    }
  }
  assert.ok(wet.seen([0, .12, 0]) > .999 && wet.seen([.5, .12, -.3]) > .999);
  // Outside, the floor is as shaded as it was: at the foot of the basin, a hand out, and where the corners of the
  // water's box would fall.
  assert.ok(dry.seen([1.06, 0, 0]) < .6, 'the floor at the foot of the basin is in its shade');
  for (const turn of round) for (const out of [1.06, 1.2, 1.45]) assert.ok(same([Math.cos(turn) * out, 0, Math.sin(turn) * out]), `the floor ${out} from the middle, ${turn.toFixed(2)} round`);
  assert.ok(same([1, 0, 1]) && same([-1.02, 0, 1.02]));
  // And the dry wall above the water, inside, is not opened either.
  assert.ok(same([1.09, .58, 0], [-1, 0, 0]));
});

test('water is not followed out of its vessel, into what stands in it, or through the floor it lies on', () => {
  // A bowl of soup on a table: the floor under the table is under the bowl too, and stays in shade.
  const table = [box(1.6, .06, 1, 0, .75, 0), ...[[-.7, -.4], [.7, -.4], [-.7, .4], [.7, .4]].map(([x, z]) => box(.06, .72, .06, x, .36, z))];
  const bowl = [placed(new THREE.Mesh(new THREE.CylinderGeometry(.22, .12, .14, 32, 1, true), lit({ side: THREE.DoubleSide })), 0, .85, 0), placed(new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .02, 32), lit()), 0, .79, 0)];
  const served = both(scene(...table, ...bowl, lying(new THREE.CircleGeometry(.2, 48), made(), 0, .9, 0, 'soup')), { object: true, whole: true, floor: 0 });
  assert.ok(served.wet.seen([0, .8, 0]) > .98 && served.wet.seen([.15, .84, 0], [-1, 0, 0]) > .98, 'the bowl is lit under its soup');
  assert.ok(served.dry.seen([0, 0, 0]) < .7);
  for (const point of [[0, 0, 0], [.15, 0, .1], [.6, 0, .3]]) assert.ok(served.same(point), 'the floor under the table');
  assert.ok(served.same([0, .72, 0], DOWN) && served.same([.3, .78, 0]), 'the underside of the table, and its top beside the bowl');

  // A lake with a block sunk in it: the bed is lit up to the foot of the block, and so are the block's sides.
  const lake = both(scene(box(80, 1, 80, 0, -8.5, 0), box(5, 4, 5, 3.1, -6, 2.3), lying(new THREE.PlaneGeometry(80, 80), made(), 0, 0, 0, 'lake')));
  assert.ok(lake.dry.seen([6.2, -8, 2.3]) < .5, 'as built, the bed by the block is under the sheet and beside a wall');
  for (const point of [[-20, -8, -20], [6.2, -8, 2.3], [5.7, -8, 2.3], [5.9, -8, 5.1], [3.1, -8, -.4], [.4, -8, 2.3]]) assert.ok(lake.wet.seen(point) > .98, `the bed at ${point}`);
  assert.ok(lake.wet.seen([5.6, -6.5, 2.3], [1, 0, 0]) > .98 && lake.wet.seen([5.6, -7.8, 2.3], [1, 0, 0]) > .98 && lake.wet.seen([3.1, -4, 2.3]) > .98);

  // A boat on the lake: the water goes under it, so its bottom is wet and the bed below is lit; its deck is dry.
  const afloat = both(scene(box(80, 1, 80, 0, -8.5, 0), box(6, 2, 12, 0, 0, 0), lying(new THREE.PlaneGeometry(80, 80), made(), 0, 0, 0, 'lake')));
  assert.ok(afloat.dry.seen([0, -8, 0]) < .5);
  assert.ok(afloat.wet.seen([0, -8, 0]) > .98 && afloat.wet.seen([0, -1, 0], DOWN) > .98 && afloat.wet.seen([3, -.7, 0], [1, 0, 0]) > .98, 'the bed under the boat, its bottom and its side');
  assert.ok(afloat.same([0, 1, 0]), 'the deck');

  // A river carried over the ground on a slab: what is under the slab is under a roof, river or no river.
  const carried = both(scene(box(140, 3, 140, 0, -1.5, 0), box(30, 1, 40, -20, 6, -18), box(5, .08, 40, -20, 6.56, -18, made())));
  assert.ok(carried.dry.seen([-20, 0, -18]) < .5);
  assert.ok(carried.same([-20, 0, -18]) && carried.same([-10, 0, -18]) && carried.same([-20, 5.5, -18], DOWN));
  assert.ok(carried.wet.seen([-20, 6.5, -18]) > .98, 'and the slab under the river is its bed');
});

test('the shade thins out before the edge of what was measured, so no outline shows on a floor', () => {
  const shade = measured(scene(box(1.6, .08, .9, 0, .76, 0), box(.08, .72, .08, -.7, .36, -.35), box(.08, .72, .08, .7, .36, -.35), box(.08, .72, .08, -.7, .36, .35), box(.08, .72, .08, .7, .36, .35)), { object: true, whole: true, floor: 0 });
  const { min, size, cell } = shade.grid, edge = min[0] + size[0];
  // Stepping in from the side of the grid along the floor, no two neighbouring cells differ by more than a little.
  let last = 1, steepest = 0;
  for (let step = 0; step <= 12; step++) { const seen = shade.seen([edge - step * cell[0], 0, 0], UP); steepest = Math.max(steepest, Math.abs(seen - last)); last = seen; }
  assert.ok(shade.seen([edge - cell[0] * .01, 0, 0], UP) > .999);
  assert.ok(steepest < .06, `a step of ${steepest.toFixed(3)} would show as a line`);
  assert.ok(shade.seen([0, 0, 0], UP) < .7, 'and under the table it is all still there');
});

test('only solid, lit surfaces take the shade', () => {
  assert.equal(shades(lit()), true);
  assert.equal(shades(new THREE.MeshPhysicalMaterial({ clearcoat: 1 })), true);
  assert.equal(shades(lit({ transparent: true, opacity: .5 })), false);
  assert.equal(shades(new THREE.MeshPhysicalMaterial({ transmission: 1 })), false);
  assert.equal(shades(lit({ alphaTest: .5 })), false);
  assert.equal(shades(new THREE.MeshBasicMaterial()), false);
  assert.equal(shades(new THREE.ShaderMaterial()), false);
  // Water is lit by its own shaders, solid sheet though it is: shade is taken from under it, never laid on it.
  assert.equal(shades(made()), false);
  const own = lit(); own.userData.shade = false;
  assert.equal(shades(own), false);
});

test('taking the shade keeps what a material already does, on both renderers', () => {
  const shade = createShade(), material = lit();
  let earlier = 0;
  material.onBeforeCompile = shader => { earlier++; shader.fragmentShader = `// relief\n${shader.fragmentShader}`; };
  material.customProgramCacheKey = () => 'relief';
  // A patch of the scene's own with no nodes beside it: the scene is one for GLSL, before and after.
  assert.equal(drawnByNodes(material), false);
  assert.equal(shadeMaterial(material, shade), true);
  const shader = compiled(material);
  assert.equal(earlier, 1);
  assert.ok(shader.fragmentShader.startsWith('// relief'));
  assert.equal(material.customProgramCacheKey(), 'relief|shade');
  assert.equal(drawnByNodes(material), false);
  // Sky light is taken where three takes it for an occlusion map, and part of it is given back.
  const taken = shader.fragmentShader.indexOf('shadeSeen( shadeAt, shadeN )');
  assert.ok(taken > shader.fragmentShader.indexOf('#include <aomap_fragment>'));
  for (const term of ['reflectedLight.indirectDiffuse *= shade', 'computeSpecularOcclusion', 'uShadeBounce * ( 1.0 - shade )']) assert.ok(shader.fragmentShader.includes(term), term);
  assert.equal(shader.uniforms.uShade.value, shade.texture);
  assert.equal(shader.uniforms.uShadeLook, shade.uniforms.uShadeLook);
  // Dressed twice it is patched once.
  const hook = material.onBeforeCompile;
  assert.equal(shadeMaterial(material, shade), true);
  assert.equal(material.onBeforeCompile, hook);

  // A plain material has the same sum as nodes, so a scene of them stays one the node renderer draws.
  const plain = lit(), root = scene(box(1, 1, 1, 0, .5, 0, plain), box(1, 1, 1, 2, .5, 0, new THREE.MeshPhysicalMaterial({ transmission: 1 })));
  assert.equal(shade.dress(root), 1);
  assert.ok(plain.aoNode && plain.emissiveNode);
  assert.equal(drawnByNodes(plain), true);
  assert.deepEqual(sceneNeedsWebGL(root), []);
  assert.equal(shade.dress(root), 1);
});

test('nothing is taken until a scene is measured, nor after it is cleared', () => {
  const shade = createShade(), look = shade.uniforms.uShadeLook.value;
  assert.deepEqual(SHADE_CELLS, [48, 24, 48]);
  assert.equal(shade.texture.image.data.length, 48 * 24 * 48 * 4);
  shade.light({ amount: .85, bounce: new THREE.Color(.1, .2, .3) });
  assert.equal(look.x, 0, 'a material dressed for the last scene must not darken the next before it is measured');
  assert.equal(shade.seen([0, 0, 0]), 1);
  const root = scene(box(60, 1, 60, 0, -.5, 0), box(10, .3, 10, 0, 3.15, 0));
  const texture = shade.texture, version = texture.version;
  shade.measure(shadeCasters(root), shadeBox(new THREE.Box3().setFromObject(root)));
  assert.ok(Math.abs(look.x - .85) < 1e-6);
  assert.ok(Math.abs(shade.uniforms.uShadeBounce.value.b - .3) < 1e-6);
  assert.ok(texture.version > version, 'the one texture is written into, so no material has to be told of a new one');
  assert.ok(shade.seen([0, 0, 0]) < .6);
  shade.clear();
  assert.equal(look.x, 0);
  assert.equal(shade.seen([0, 0, 0]), 1);
  shade.light({ amount: 2 });
  assert.equal(shade.amount, 1);
});

test('a crowd of instances is laid in as boxes, and still shades', () => {
  const dense = new THREE.SphereGeometry(1, 48, 32), few = 40;
  const crowd = new THREE.InstancedMesh(dense, lit(), few), placed = new THREE.Matrix4();
  for (let i = 0; i < few; i++) crowd.setMatrixAt(i, placed.makeTranslation((i % 8 - 3.5) * 2.2, 4, (Math.floor(i / 8) - 2) * 2.2));
  assert.ok(dense.index.count / 3 * few > 60000);
  const shade = measured(scene(box(60, 1, 60, 0, -.5, 0), crowd));
  assert.ok(shade.stats.pieces < 60000, `pieces ${shade.stats.pieces}`);
  assert.ok(shade.seen([0, 0, 0], UP) < .8);
  assert.ok(shade.seen([25, 0, 25], UP) > .95);
});

test('the directions looked in are even, and the sets given to neighbouring cells fall between one another', () => {
  for (let variant = 0; variant < 8; variant++) {
    const set = shadeDirections(32, variant, 8), sum = [0, 0, 0];
    for (const way of set) { assert.ok(Math.abs(Math.hypot(...way) - 1) < 1e-9); for (let axis = 0; axis < 3; axis++) sum[axis] += way[axis] / set.length; }
    assert.ok(Math.hypot(...sum) < .05, `set ${variant} leans ${sum}`);
  }
  const all = Array.from({ length: 8 }, (_, variant) => shadeDirections(32, variant, 8)).flat(), sum = [0, 0, 0];
  for (const way of all) for (let axis = 0; axis < 3; axis++) sum[axis] += way[axis] / all.length;
  assert.ok(Math.hypot(...sum) < .005);
  assert.equal(new Set(all.map(way => way.map(value => value.toFixed(4)).join())).size, 256);
});
