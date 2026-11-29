import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ABBE, FIRE, dispersionOf, finishOptics, isFluid, isStone, opticsFor } from '../src/components/gen3d/optics.js';

const clear = (options = {}) => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, transmission: 1, ior: 1.5, ...options });
const mesh = (geometry, material, name = '') => { const made = new THREE.Mesh(geometry, material); made.name = name; return made; };
const scene = (...parts) => { const root = new THREE.Group(); for (const part of parts) root.add(part); root.updateMatrixWorld(true); return root; };

test('each material parts the colours as far as it does in the hand', () => {
  // three's measure is twenty over the Abbe number: crown glass about a third, lead crystal over a half.
  assert.ok(Math.abs(dispersionOf(1.5) - 20 / 59) < 1e-9);
  assert.ok(Math.abs(dispersionOf(1.5, 'crystal') - 20 / 36) < 1e-9);
  assert.ok(dispersionOf(2.42) > dispersionOf(1.77), 'a diamond has more fire than a sapphire');
  assert.ok(dispersionOf(2.65) > dispersionOf(2.42), 'and moissanite more than a diamond');
  assert.equal(dispersionOf(1.76, 'ruby'), 20 / ABBE.ruby);
  // A name nothing is known by falls back on the index.
  assert.equal(dispersionOf(2.42, 'unobtainium'), 20 / ABBE.diamond);
  for (const value of Object.values(ABBE)) assert.ok(value > 20 && value < 80);
});

test('a stone with no depth is given the depth of its own size, and its fire', () => {
  const ruby = clear({ color: 0xe01037, ior: 1.76, transmission: .9, transparent: true }); ruby.userData.stone = 'ruby';
  const stone = mesh(new THREE.OctahedronGeometry(.3, 0), ruby, 'stone');
  assert.equal(ruby.thickness, 0);
  assert.equal(finishOptics(scene(stone)), 1);
  // Light crosses about half of it: with no depth nothing bends and no colour parts, whatever the dispersion.
  assert.ok(ruby.thickness > .1 && ruby.thickness < .6, `thickness ${ruby.thickness}`);
  assert.ok(Math.abs(ruby.dispersion - 20 / ABBE.ruby * FIRE) < 1e-9);
  assert.ok(ruby.dispersion <= 1.5);
  // The node renderer draws coloured outlines on a blended material that disperses; a stone needs no blending.
  assert.equal(ruby.transparent, false);
  assert.equal(ruby.transmission, .9);
  assert.equal(ruby.ior, 1.76);
});

test('a preset shared between scenes is fitted to the stones of each', () => {
  const diamond = clear({ ior: 2.42, transmission: .95 }); diamond.userData.stone = 'diamond';
  finishOptics(scene(mesh(new THREE.OctahedronGeometry(.2, 0), diamond)));
  const small = diamond.thickness, fire = diamond.dispersion;
  finishOptics(scene(mesh(new THREE.OctahedronGeometry(2, 0), diamond)));
  assert.ok(diamond.thickness > small * 5, 'the depth follows the new stone');
  assert.equal(diamond.dispersion, fire);
  // Run again on the same scene it changes nothing.
  assert.equal(finishOptics(scene(mesh(new THREE.OctahedronGeometry(2, 0), diamond))), 0);
});

test('what a scene set for itself is kept', () => {
  const own = clear({ ior: 2.42, thickness: .05, dispersion: .2 });
  finishOptics(scene(mesh(new THREE.OctahedronGeometry(.3, 0), own, 'diamond')));
  assert.equal(own.thickness, .05);
  assert.equal(own.dispersion, .2);
  const out = clear({ ior: 2.42 }); out.userData.optics = false;
  assert.equal(finishOptics(scene(mesh(new THREE.OctahedronGeometry(.3, 0), out, 'diamond'))), 0);
  assert.equal(out.dispersion, 0);
  // A stone made see-through by its opacity is still blended.
  const faint = clear({ ior: 2.42, opacity: .6, transparent: true });
  assert.equal(finishOptics(scene(mesh(new THREE.OctahedronGeometry(.3, 0), faint, 'diamond'))), 0);
  assert.equal(faint.transparent, true);
});

test('a prism and a faceted solid are stones by what they are, glass by its thickness', () => {
  assert.equal(isStone(mesh(new THREE.CylinderGeometry(.4, .4, 1, 3), clear(), 'glass_prism')), true);
  assert.equal(isStone(mesh(new THREE.IcosahedronGeometry(.3, 0), clear(), 'thing')), true);
  assert.equal(isStone(mesh(new THREE.IcosahedronGeometry(.3, 3), clear(), 'thing')), false, 'a subdivided one is a ball');
  assert.equal(isStone(mesh(new THREE.BoxGeometry(1, 1, 1), clear(), 'CrystalShard_2')), true);
  assert.equal(isStone(mesh(new THREE.BoxGeometry(1, 1, 1), clear(), 'window')), false);

  // A solid glass ball bends light and shows a true fringe; a pane and a bottle's wall show none.
  const ball = clear({ thickness: .8 }), pane = clear({ thickness: .05 }), bubble = clear();
  finishOptics(scene(mesh(new THREE.SphereGeometry(.4, 32, 16), ball, 'ball'), mesh(new THREE.BoxGeometry(2, 1.5, .5), pane, 'window'), mesh(new THREE.SphereGeometry(.4, 32, 16), bubble, 'orb')));
  assert.ok(Math.abs(ball.dispersion - 20 / ABBE.glass) < 1e-9);
  assert.equal(pane.dispersion, 0);
  assert.equal(bubble.dispersion, 0);
  assert.equal(bubble.thickness, 0, 'only a stone is given depth: a ball of glass may be a bubble');
  // A prism has the fire of a stone.
  const prism = clear({ thickness: .5 });
  finishOptics(scene(mesh(new THREE.CylinderGeometry(.4, .4, 1, 3), prism, 'prism')));
  assert.ok(Math.abs(prism.dispersion - 20 / ABBE.glass * FIRE) < 1e-9);
});

test('water and every other liquid is left exactly as it was made', () => {
  const kept = material => JSON.stringify([material.transmission, material.thickness, material.dispersion, material.transparent, material.ior, material.version]);
  const cases = [
    mesh(new THREE.CylinderGeometry(4, 4, .4, 32), clear({ ior: 1.5, thickness: .4, transparent: true }), 'pond_water'),
    mesh(new THREE.SphereGeometry(.2, 16, 8), clear({ ior: 1.5, thickness: .2, transparent: true }), 'potion'),
    mesh(new THREE.OctahedronGeometry(.3, 0), clear({ ior: 1.5, thickness: .3 }), 'wine'),
    mesh(new THREE.BoxGeometry(1, 1, 1), clear({ ior: 1.333, thickness: 1 }), 'block'),
    mesh(new THREE.BoxGeometry(1, 1, 1), clear({ ior: 1.31, thickness: 1 }), 'crystal'),
  ];
  const tagged = mesh(new THREE.BoxGeometry(1, 1, 1), clear({ thickness: 1 }), 'surface'); tagged.userData.isWaterPlane = true;
  const inside = mesh(new THREE.BoxGeometry(1, 1, 1), clear({ thickness: 1 }), 'body'), holder = new THREE.Group(); holder.userData.fluid = true; holder.add(inside);
  const flagged = mesh(new THREE.BoxGeometry(1, 1, 1), clear({ thickness: 1 }), 'body'); flagged.material.userData.liquid = true;
  const all = [...cases, tagged, inside, flagged], before = all.map(node => kept(node.material));
  assert.equal(finishOptics(scene(...cases, tagged, holder, flagged)), 0);
  assert.deepEqual(all.map(node => kept(node.material)), before);
  assert.equal(isFluid(cases[0]), true);
  assert.equal(isFluid(inside), true);
  assert.equal(isFluid(mesh(new THREE.BoxGeometry(1, 1, 1), clear(), 'Waterfall')), true);
  assert.equal(isFluid(mesh(new THREE.BoxGeometry(1, 1, 1), clear(), 'glass_orb')), false);
  // The engine's own water is drawn by shaders of its own and is no physical material at all.
  assert.equal(opticsFor(new THREE.ShaderMaterial()), null);
  assert.equal(opticsFor(new THREE.MeshStandardMaterial()), null);
  assert.equal(opticsFor(clear({ transmission: .3, thickness: 1 }), { stone: true, side: 1 }), null, 'frosted or tinted, not clear');
});

test('a material worn by a stone and by something else is not a stone\'s', () => {
  const shared = clear();
  finishOptics(scene(mesh(new THREE.OctahedronGeometry(.3, 0), shared, 'gem'), mesh(new THREE.BoxGeometry(2, 1.5, .05), shared, 'window')));
  assert.equal(shared.thickness, 0);
  assert.equal(shared.dispersion, 0);
});
