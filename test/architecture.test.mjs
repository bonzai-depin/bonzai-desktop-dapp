import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { architect, doorParts, dressOpenings, findPastedOpenings, trimRoofs, windowParts } from '../src/components/gen3d/architecture.js';

const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .9, ...extra });
const box = (w, h, d, material, name = '', at = [0, 0, 0]) => { const made = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); made.name = name; made.position.set(...at); return made; };
const sizeOf = object => new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());

// A house the way a model draws one in a level: a box, dark rectangles for its door and windows, two thin slabs for a roof.
function house({ turn = 0 } = {}) {
  const group = new THREE.Group(), dark = matte(0x151515);
  group.add(box(7, 3.2, 6, matte(0x6f9fc0), '', [0, 1.6, 0]));
  const door = box(1.1, 2.1, .08, dark, '', [0, 1.05, 3.03]), left = box(1, 1.1, .06, dark, '', [-2.2, 1.9, 3.03]), right = box(1, 1.1, .06, dark, '', [2.2, 1.9, 3.03]);
  const lit = box(.06, 1, 1.1, matte(0xffe0a0, { emissive: 0xffaa44, emissiveIntensity: 2 }), '', [3.53, 1.9, 0]);
  const sign = box(1.4, .4, .05, matte(0x1c1611), 'shop_sign', [-2.2, 2.9, 3.03]);
  const roofs = [-1, 1].map(side => { const slab = box(4.4, .12, 6.8, matte(0x8a3b2f), 'roof', [side * 1.8, 4.3, 0]); slab.rotation.z = -side * .6; return slab; });
  group.add(door, left, right, lit, sign, ...roofs);
  group.rotation.y = turn;
  const root = new THREE.Group();
  root.add(group); root.userData.worldScale = true;
  return { root, group, door, left, right, lit, sign, roofs };
}

test('a window and a door are made things with depth, the size they were asked for', () => {
  const window = windowParts({ width: 1, height: 1.3, shutters: true });
  window.frame.computeBoundingBox();
  const frame = window.frame.boundingBox.getSize(new THREE.Vector3());
  assert.ok(frame.z > .04, 'the casing stands proud of the wall');
  assert.ok(frame.y >= 1.3 && frame.y < 1.6, 'the opening is as tall as asked, plus head and sill');
  assert.ok(window.panes >= 2, 'a sash is divided by glazing bars');
  assert.ok(window.clear.width < 1 && window.clear.height < 1.3, 'the glass sits inside the casing');
  assert.equal(doorParts({ width: 1, height: 2.1 }).leaves, 1);
  assert.equal(doorParts({ width: 2.4, height: 2.2 }).leaves, 2, 'a doorway wider than a leaf is hung as a pair');
  assert.throws(() => doorParts({ width: 0, height: 2 }), /positive/);
});

test('a door from the helper stands on its threshold; a window is centred', () => {
  const build = architect({});
  const door = new THREE.Box3().setFromObject(build.door({ width: 1, height: 2.1 })), window = new THREE.Box3().setFromObject(build.window({ width: 1, height: 1.2 }));
  assert.ok(Math.abs(door.min.y) < .02 && door.max.y > 2, 'a model places a door where the floor meets the wall');
  assert.ok(Math.abs(window.min.y + window.max.y) < .25, 'a window is placed by its middle');
  assert.equal(build.door().userData.opening.kind, 'door');
});

test('dark rectangles on a wall are read as its door and windows, whichever way the house faces', () => {
  for (const turn of [0, .35, Math.PI / 2]) {
    const { root, door, sign } = house({ turn });
    const found = findPastedOpenings(root);
    assert.equal(found.length, 4, `door, two windows and a lit side window at turn ${turn}`);
    assert.equal(found.find(item => item.node === door).kind, 'door', 'tall, on the floor, not lit: a door');
    assert.equal(found.filter(item => item.kind === 'window').length, 3);
    assert.ok(found.some(item => item.lit), 'a rectangle painted as lit is a lit window');
    assert.ok(!found.some(item => item.node === sign), 'a board named a sign is not an opening');
  }
});

test('each pasted rectangle is replaced by joinery in the same place and kept out of the picture', () => {
  const { root, group, door, left } = house({ turn: .35 }), build = architect({});
  root.updateMatrixWorld(true);
  const where = new THREE.Box3().setFromObject(door), before = group.children.length;
  assert.equal(dressOpenings(root, { build }), 4);
  assert.equal(door.visible, false);
  assert.equal(left.userData.retired, 'window');
  assert.equal(group.children.length, before + 4, 'the rectangles stay in the graph: game code that holds them still works');
  const made = group.children.find(child => child.userData.dressedFrom === 'door');
  root.updateMatrixWorld(true);
  const now = new THREE.Box3().setFromObject(made);
  assert.ok(now.getCenter(new THREE.Vector3()).distanceTo(where.getCenter(new THREE.Vector3())) < .25, 'the door is where the rectangle was');
  assert.ok(Math.abs(now.min.y - where.min.y) < .05, 'and stands on the same floor');
  assert.equal(dressOpenings(root, { build }), 0, 'a second pass finds nothing left to do');
});

test('in a single object only a part named for an opening is replaced', () => {
  const { root } = house();
  assert.equal(findPastedOpenings(root, { strict: true }).length, 0, 'an unnamed dark panel on a prop may be anything');
  const named = house();
  named.door.name = 'front_door';
  assert.deepEqual(findPastedOpenings(named.root, { strict: true }).map(item => item.kind), ['door']);
});

test('on a small building shown on its own, a named door is a door though it is most of the wall, and its planks are door-sized', () => {
  // A garden shed 2.9 across: the viewer takes a metre to be an eighth of that, by which measure its door is five metres tall.
  const shed = () => {
    const root = new THREE.Group(), dark = matte(0x151515);
    const door = box(.8, 1.8, .05, dark, 'door', [-.5, .9, .92]), pane = box(.6, .6, .05, dark, 'window', [.6, 1.4, .92]), patch = box(.5, .5, .05, dark, '', [0, 1.4, -.92]);
    root.add(box(2.4, 2.2, 1.8, matte(0x6b4a2a), 'plank_walls', [0, 1.1, 0]), door, pane, patch);
    return { root, door, pane, patch };
  };
  const { root, door, pane, patch } = shed(), metre = 2.9 / 8;
  assert.deepEqual(findPastedOpenings(root, { strict: true, scale: metre }).map(found => [found.node, found.kind]), [[door, 'door'], [pane, 'window']]);
  assert.equal(dressOpenings(root, { build: architect(), strict: true, scale: metre }), 2);
  assert.equal(patch.visible, true, 'a dark rectangle nobody named may be a vent, a screen or a label');
  const made = root.children.find(child => child.userData.opening?.kind === 'door'), size = sizeOf(made);
  assert.ok(Math.abs(size.y - 1.8) < .15 && Math.abs(new THREE.Box3().setFromObject(made).min.y) < .05, 'the same height, standing on the same floor');
  // The same door asked for at the guessed metre would be boarded like a fence: three times as many planks, a third as wide.
  const planksOf = scale => doorParts({ width: .8, height: 1.8, scale }).frame.attributes.position.count;
  assert.equal(made.children[0].geometry.attributes.position.count, planksOf(1.8 / 2.6), 'boarded as a door about two metres tall is');
  assert.ok(planksOf(metre) > planksOf(1.8 / 2.6) * 1.3);
  // In a level the metre is known, and a rectangle five metres tall that nobody named is not a door.
  const level = new THREE.Group();
  level.add(box(12, 9, 8, matte(0x6f9fc0), '', [0, 4.5, 0]), box(3, 5, .08, matte(0x151515), '', [0, 2.5, 4.03]));
  assert.equal(findPastedOpenings(level).length, 0);
});

test('a scene that asks to be kept as modelled is left alone', () => {
  const { root, group } = house();
  group.userData.asAuthored = true;
  assert.equal(findPastedOpenings(root).length, 0);
});

test('thin roof slabs get edge boards; a slab on the ground is a plinth however it is surfaced', () => {
  const { root, roofs } = house(), build = architect({});
  const slate = matte(0x777777); slate.name = 'scanned:castle_wall_slates';
  const plinth = box(7.4, .3, 6.4, slate, 'plinth', [0, .15, 0]), tiled = matte(0x777777);
  tiled.name = 'scanned:roof_tiles_14';
  const porch = box(3, .1, 2, tiled, '', [0, 2.6, 4]);
  root.add(plinth, porch);
  assert.equal(trimRoofs(root, { build }), 3, 'the two slabs named roof and the one covered in roof tiles');
  assert.ok(roofs.every(slab => slab.userData.roofTrim) && porch.userData.roofTrim);
  assert.equal(plinth.userData.roofTrim, undefined, 'a wall of slate lying on the floor is not a roof');
  const fascia = roofs[0].children.find(child => child.name === 'roof_fascia');
  assert.ok(sizeOf(fascia).y > sizeOf(roofs[0]).y * .9, 'the boards are deeper than the sheet they close');
});
