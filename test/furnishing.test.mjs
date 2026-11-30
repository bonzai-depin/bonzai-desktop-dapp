// A building is believed to be lived in when its rooms have a purpose, when
// what stands in each room stands where a person would have put it, and when
// the whole of it could be walked through. These tests say so in those terms.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HOME_FLOOR, HOME_KINDS, ROOM_KINDS, findBoxFurniture, findBoxHomes, furnishPlan, furnishRoom, homeKind, homeMaker, placeOf, planHome, upgradeFurniture, upgradeHomes, walkable } from '../src/components/gen3d/furnishing.js';
import { FURNITURE_KINDS, HOME_PALETTES, furnitureSize } from '../src/components/gen3d/furniture.js';
import { findPastedOpenings } from '../src/components/gen3d/architecture.js';
import { findPaintable } from '../src/components/gen3d/generatedAssets.js';
import { findSetPieces } from '../src/components/gen3d/setPieces.js';
import { sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';
import { inspectScene } from '../src/components/gen3d/sceneInspection.js';
import { createGameCollisions } from '../src/components/gen3d/gameCollision.js';
import { constructionHelperContext, selectConstructionHelpers } from '../src/components/gen3d/constructionCatalogue.js';
import { WORLD_SURFACES } from '../src/components/gen3d/generationContract.js';
import { constructionHelpers } from '../src/components/gen3d/constructionHelpers.js';

const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const SIZES = { house: [[9, 7], [7, 6], [11, 8], [13, 9.5], [8, 5.2]], cottage: [[6, 5], [5, 4.2]], shop: [[8, 6.5], [6, 5]], tavern: [[11, 8], [9, 6]], office: [[10, 7]], workshop: [[9, 6.5]], smithy: [[8, 6]] };
const plans = function* (kinds = HOME_KINDS, seeds = SEEDS) { for (const kind of kinds) for (const [width, depth] of SIZES[kind]) for (const seed of seeds) yield furnishPlan(planHome({ kind, width, depth, seed })); };
const label = (plan, room) => `${plan.kind} ${plan.width}x${plan.depth} seed ${plan.seed}${room ? `, ${room.name}` : ''}`;
const solid = item => !item.flat && !item.hung;
const stands = item => solid(item) && item.seat === undefined && !item.inset;
// The four corners of where a piece stands, turned as it is turned.
const corners = (item, grow = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => placeOf(item, a * (item.w / 2 + grow), b * (item.d / 2 + grow)));
const box = item => { const at = corners(item); return [Math.min(...at.map(p => p[0])), Math.min(...at.map(p => p[1])), Math.max(...at.map(p => p[0])), Math.max(...at.map(p => p[1]))]; };
// Whether two turned rectangles overlap by more than `slack` (separating axes).
function overlap(a, b, slack = .012) {
  const A = corners(a, -slack), B = corners(b, -slack);
  for (const shape of [A, B]) for (let i = 0; i < 2; i++) {
    const nx = shape[i + 1][1] - shape[i][1], nz = shape[i][0] - shape[i + 1][0], on = list => list.map(p => p[0] * nx + p[1] * nz);
    const pa = on(A), pb = on(B);
    if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
  }
  return true;
}
const facing = item => [Math.sin(item.turn), Math.cos(item.turn)];
const wallAt = (room, key) => ({ N: room.z0, S: room.z1, W: room.x0, E: room.x1 }[key]);
const inward = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] };
// The floor a doorway is walked through: its width, and a stride into the room.
const doorway = (room, door, deep = .7) => { const a = door.at - door.width / 2, b = door.at + door.width / 2; return door.wall === 'N' ? [a, room.z0, b, room.z0 + deep] : door.wall === 'S' ? [a, room.z1 - deep, b, room.z1] : door.wall === 'W' ? [room.x0, a, room.x0 + deep, b] : [room.x1 - deep, a, room.x1, b]; };
const gate = (room, door) => (door.wall === 'N' ? [door.at, room.z0 + .45] : door.wall === 'S' ? [door.at, room.z1 - .45] : door.wall === 'W' ? [room.x0 + .45, door.at] : [room.x1 - .45, door.at]);
const hits = (a, b) => a[0] < b[2] - 1e-6 && a[2] > b[0] + 1e-6 && a[1] < b[3] - 1e-6 && a[3] > b[1] + 1e-6;
const rooms = (plan, ...kinds) => plan.rooms.filter(room => kinds.includes(room.kind));
const everything = plan => plan.rooms.flatMap(room => room.items);

test('a building is divided into rooms that each have a purpose, chosen from what it is and how large', () => {
  const kinds = (options) => planHome(options).rooms.map(room => room.kind).sort();
  assert.deepEqual(kinds({ kind: 'house', width: 9, depth: 7 }), ['bathroom', 'bedroom', 'kitchen', 'living']);
  assert.deepEqual(kinds({ kind: 'house', width: 12, depth: 8.5 }), ['bathroom', 'bedroom', 'bedroom2', 'kitchen', 'living']);
  assert.deepEqual(kinds({ kind: 'house', width: 13, depth: 9.5 }), ['bathroom', 'bedroom', 'bedroom2', 'kitchen', 'living', 'study']);
  // Too shallow for rooms behind: a place of work keeps the room people come into, and most of the floor is that room's.
  const inn = planHome({ kind: 'tavern', width: 9, depth: 6 }), taproom = inn.rooms.find(room => room.kind === 'taproom');
  assert.deepEqual(inn.rooms.map(room => room.kind).sort(), ['kitchen', 'taproom']);
  assert.ok(taproom.x1 - taproom.x0 > 5, 'the taproom is the larger room');
  assert.deepEqual(kinds({ kind: 'house', width: 7, depth: 6 }), ['bedroom', 'living'], 'a small house keeps a room to sleep in and one to live in');
  assert.deepEqual(kinds({ kind: 'cottage' }), ['cottage'], 'a cottage is one room');
  assert.deepEqual(kinds({ kind: 'shop' }), ['shop', 'store']);
  assert.deepEqual(kinds({ kind: 'tavern' }), ['kitchen', 'store', 'taproom']);
  assert.deepEqual(kinds({ kind: 'office' }), ['kitchen', 'meeting', 'office']);
  assert.deepEqual(kinds({ kind: 'smithy' }), ['store', 'workshop']);
  // What a model calls a building says what it is.
  for (const [said, kind] of [['bakery', 'shop'], ['old_inn', 'tavern'], ['Blacksmith', 'smithy'], ['farmhouse_2', 'house'], ['hut', 'cottage'], ['VillageHouse3', 'house'], ['lighthouse', null], ['rock', null]]) assert.equal(homeKind(said), kind, said);
  assert.equal(planHome({ kind: 'bakery' }).kind, 'shop');
  assert.equal(planHome({ kind: 'bakery' }).goods, 'loaves', 'a bakery stocks bread');
  for (const kind of planHome({ kind: 'house', width: 13, depth: 9.5 }).rooms.map(room => room.kind)) assert.ok(ROOM_KINDS.includes(kind), kind);
});

test('rooms fill the building without overlapping, and none is too small to be what it is', () => {
  for (const plan of plans()) {
    const inside = [-plan.width / 2 + .25, -plan.depth / 2 + .25, plan.width / 2 - .25, plan.depth / 2 - .25];
    let floor = 0;
    for (const room of plan.rooms) {
      assert.ok(room.x0 >= inside[0] - 1e-6 && room.x1 <= inside[2] + 1e-6 && room.z0 >= inside[1] - 1e-6 && room.z1 <= inside[3] + 1e-6, `${label(plan, room)} lies inside the walls`);
      assert.ok(room.x1 - room.x0 >= 1.7 && room.z1 - room.z0 >= 1.9, `${label(plan, room)} is ${(room.x1 - room.x0).toFixed(2)} x ${(room.z1 - room.z0).toFixed(2)}`);
      for (const other of plan.rooms) if (other !== room) assert.ok(!hits([room.x0, room.z0, room.x1, room.z1], [other.x0, other.z0, other.x1, other.z1]), `${label(plan, room)} overlaps ${other.name}`);
      floor += (room.x1 - room.x0) * (room.z1 - room.z0);
    }
    assert.ok(floor > (inside[2] - inside[0]) * (inside[3] - inside[1]) * .9, `${label(plan)}: the rooms take up the floor, not a corner of it`);
  }
});

test('every room can be walked to from the front door, through doorways that both rooms agree on', () => {
  for (const plan of plans()) {
    const way = plan.rooms[plan.entry.room].doors.filter(door => door.to === 'out');
    assert.equal(way.length, 1, `${label(plan)} has one way in`);
    assert.equal(way[0].wall, 'S', 'the way in is on the front');
    for (const room of plan.rooms) for (const door of room.doors) {
      if (door.to === 'out') continue;
      const back = plan.rooms[door.to].doors.find(other => other.to === room.index);
      assert.ok(back && Math.abs(back.at - door.at) < 1e-9 && back.width === door.width, `${label(plan, room)}: its door to ${plan.rooms[door.to].name} is the same doorway from the other side`);
      assert.notEqual(door.leaf && back.leaf, true, 'one doorway has one door');
    }
    const reached = new Set([plan.entry.room]);
    for (const queue = [plan.entry.room]; queue.length;) for (const door of plan.rooms[queue.shift()].doors) if (door.to !== 'out' && !reached.has(door.to)) { reached.add(door.to); queue.push(door.to); }
    assert.equal(reached.size, plan.rooms.length, `${label(plan)}: ${plan.rooms.filter(room => !reached.has(room.index)).map(room => room.name)} cannot be reached`);
    // And through each room, round what stands in it, from every doorway to every other.
    for (const room of plan.rooms) assert.ok(walkable(room, room.items.filter(stands).filter(item => item.h > .25).map(box), room.doors.map(door => gate(room, door))), `${label(plan, room)}: its furniture shuts a doorway off`);
  }
});

test('windows are cut in outside walls, clear of doors, corners and each other', () => {
  for (const plan of plans()) for (const room of plan.rooms) {
    if (room.kind !== 'store') assert.ok(room.windows.length || !Object.values(room.outside).some(Boolean), `${label(plan, room)} has daylight`);
    for (const pane of room.windows) {
      assert.ok(room.outside[pane.wall], `${label(plan, room)}: a window in an inside wall`);
      const [a, b] = pane.wall === 'N' || pane.wall === 'S' ? [room.x0, room.x1] : [room.z0, room.z1];
      assert.ok(pane.at - pane.width / 2 >= a + .3 && pane.at + pane.width / 2 <= b - .3, `${label(plan, room)}: a window in a corner`);
      assert.ok(pane.head > pane.sill + .4 && pane.head <= room.height - .2);
      for (const door of room.doors) if (door.wall === pane.wall) assert.ok(Math.abs(door.at - pane.at) >= (door.width + pane.width) / 2 + .2, `${label(plan, room)}: a window over a door`);
      for (const other of room.windows) if (other !== pane && other.wall === pane.wall) assert.ok(Math.abs(other.at - pane.at) >= (other.width + pane.width) / 2 + .3);
    }
  }
});

test('a house has a bed, a table with seats round it and somewhere to cook', () => {
  for (const plan of plans(['house', 'cottage'])) {
    const all = everything(plan);
    assert.ok(all.some(item => item.kind === 'bed'), `${label(plan)} has no bed`);
    // Somewhere to eat: a table that chairs are drawn up to.
    const tables = plan.rooms.flatMap(room => room.items.filter(item => item.kind === 'table' && item.group === 'dining').map(table => ({ room, table, seats: room.items.filter(item => item.seat === room.items.indexOf(table)) })));
    assert.ok(tables.some(({ seats }) => seats.length >= 2), `${label(plan)} has no table to sit at`);
    // Somewhere to cook: a worktop, and a stove or a fire with the pot on it.
    const cooks = plan.rooms.some(room => room.items.some(item => item.kind === 'counter') && room.items.some(item => item.kind === 'range' || (item.kind === 'hearth' && item.smalls.some(small => small.kind === 'pot'))));
    assert.ok(cooks, `${label(plan)} has nowhere to cook`);
    for (const room of rooms(plan, 'bedroom', 'bedroom2')) assert.ok(room.items.some(item => item.kind === 'bed'), `${label(plan, room)}: a bedroom without a bed`);
    for (const room of rooms(plan, 'bedroom')) assert.ok(room.items.some(item => item.kind === 'wardrobe' || item.kind === 'dresser' || item.kind === 'chest'), `${label(plan, room)}: nowhere to keep clothes`);
    for (const room of rooms(plan, 'kitchen')) assert.ok(room.items.some(item => item.kind === 'counter' && Number.isFinite(item.options.sink)), `${label(plan, room)}: a kitchen without a sink`);
    // A window over the worktop begins above it: the glass is not hidden behind the cupboards.
    for (const room of plan.rooms) for (const run of room.items.filter(item => item.kind === 'counter')) for (const pane of room.windows) if (pane.wall === run.wall && Math.abs(pane.at - run.s) < (pane.width + run.w) / 2) assert.ok(pane.sill >= run.top, `${label(plan, room)}: the worktop stands across the window`);
    for (const room of rooms(plan, 'bathroom')) assert.ok(room.items.some(item => item.kind === 'toilet') && room.items.some(item => item.kind === 'washstand' || item.kind === 'bath'), `${label(plan, room)}: nowhere to wash`);
    for (const room of rooms(plan, 'living')) assert.ok(room.items.some(item => item.kind === 'sofa' || item.kind === 'armchair'), `${label(plan, room)}: nowhere to sit`);
  }
});

test('places of work have what the work needs', () => {
  for (const plan of plans(['shop', 'tavern', 'office', 'workshop', 'smithy'])) {
    const all = everything(plan), has = kind => all.some(item => item.kind === kind), count = kind => all.filter(item => item.kind === kind).length;
    if (plan.kind === 'shop') assert.ok(has('bar') && count('shelves') >= 2, `${label(plan)}: a shop has a counter and stocked shelves`);
    if (plan.kind === 'tavern') assert.ok(has('bar') && count('stool') >= 2 && all.some(item => item.kind === 'table' && item.group === 'dining') && has('hearth'), `${label(plan)}: a tavern has a bar with stools, tables and a fire`);
    if (plan.kind === 'office') assert.ok(has('desk') && has('chair'), `${label(plan)}: an office has desks to sit at`);
    if (plan.kind === 'workshop') assert.ok(has('workbench') && has('toolboard'), `${label(plan)}: a workshop has a bench and its tools`);
    if (plan.kind === 'smithy') assert.ok(has('forge') && has('anvil'), `${label(plan)}: a smithy has a forge and an anvil`);
  }
});

test('everything stands on the floor, inside its room, and nothing stands in something else', () => {
  for (const plan of plans()) for (const room of plan.rooms) {
    for (const item of room.items) {
      const at = box(item);
      assert.ok(at[0] >= room.x0 - 1e-6 && at[2] <= room.x1 + 1e-6 && at[1] >= room.z0 - 1e-6 && at[3] <= room.z1 + 1e-6, `${label(plan, room)}: ${item.kind} reaches out of the room (${at.map(v => v.toFixed(2))})`);
      if (!item.hung) assert.equal(item.y, 0, `${label(plan, room)}: ${item.kind} floats`);
      else assert.ok(item.y >= 0 && item.y + item.h <= room.height + .25, `${label(plan, room)}: ${item.kind} hangs through the ceiling`);
    }
    const standing = room.items.filter(stands);
    for (let i = 0; i < standing.length; i++) for (let j = i + 1; j < standing.length; j++) assert.ok(!overlap(standing[i], standing[j]), `${label(plan, room)}: ${standing[i].kind} stands in ${standing[j].kind}`);
  }
});

test('nothing stands in a doorway, hangs across one or covers a window', () => {
  for (const plan of plans()) for (const room of plan.rooms) {
    for (const door of room.doors) {
      const clear = doorway(room, door);
      for (const item of room.items.filter(solid)) assert.ok(!hits(box(item), clear), `${label(plan, room)}: ${item.kind} stands in the doorway to ${door.to === 'out' ? 'the street' : plan.rooms[door.to].name}`);
      for (const item of room.items.filter(item => item.hung && item.wall === door.wall)) assert.ok(Math.abs(item.s - door.at) >= (item.w + door.width) / 2 - 1e-6, `${label(plan, room)}: ${item.kind} hangs across a doorway`);
    }
    for (const pane of room.windows) for (const item of room.items.filter(item => item.wall === pane.wall && item.kind !== 'curtains')) {
      const beside = Math.abs(item.s - pane.at) >= (item.w + pane.width) / 2 - 1e-6, under = (item.y ?? 0) + item.h <= pane.sill + 1e-6 || (item.kind === 'bed' && pane.sill >= .8);
      assert.ok(beside || under, `${label(plan, room)}: ${item.kind} covers a window`);
    }
    // Every window that has curtains has them hung at that window.
    for (const drape of room.items.filter(item => item.kind === 'curtains')) assert.ok(room.windows.some(pane => pane.wall === drape.wall && Math.abs(pane.at - drape.s) < 1e-6), `${label(plan, room)}: curtains where there is no window`);
  }
});

test('what belongs against a wall has its back to one and faces the room', () => {
  const backed = new Set(['bed', 'wardrobe', 'dresser', 'cupboard', 'shelves', 'counter', 'range', 'hearth', 'forge', 'bath', 'washstand', 'toilet', 'desk', 'workbench', 'cabinet', 'coats', 'lumber', 'picture', 'mirror', 'curtains', 'wallshelf', 'wallcupboard', 'panrail', 'toolboard', 'rail', 'board']);
  for (const plan of plans()) for (const room of plan.rooms) for (const item of room.items) {
    if (!backed.has(item.kind) && !item.wall) continue;
    assert.ok(item.wall, `${label(plan, room)}: ${item.kind} stands in the middle of the floor`);
    const [nx, nz] = inward[item.wall], [fx, fz] = facing(item);
    assert.ok(fx * nx + fz * nz > .999, `${label(plan, room)}: ${item.kind} does not face the room`);
    // Its back is on the wall: its middle is half its depth out from it.
    const out = item.wall === 'N' || item.wall === 'S' ? Math.abs(item.z - wallAt(room, item.wall)) : Math.abs(item.x - wallAt(room, item.wall));
    assert.ok(Math.abs(out - item.d / 2) < .02, `${label(plan, room)}: ${item.kind} stands ${(out - item.d / 2).toFixed(2)} m off its wall`);
  }
});

test('furniture is grouped by what it is for: chairs at their table, the sofa at the fire, a table by the bed', () => {
  let fires = 0, bedsides = 0, beds = 0, laid = 0, tables = 0;
  for (const plan of plans()) for (const room of plan.rooms) {
    for (const chair of room.items.filter(item => item.seat !== undefined)) {
      const table = room.items[chair.seat], [fx, fz] = facing(chair), reach = Math.hypot(Math.max(Math.abs(chair.x - table.x) - Math.max(table.w, table.d) / 2, 0), Math.max(Math.abs(chair.z - table.z) - Math.max(table.w, table.d) / 2, 0));
      assert.ok(['table', 'desk', 'bar', 'workbench'].includes(table.kind), `${label(plan, room)}: a ${chair.kind} drawn up to a ${table.kind}`);
      assert.ok(Math.hypot(chair.x - table.x, chair.z - table.z) < Math.max(table.w, table.d) / 2 + .75 && reach < .5, `${label(plan, room)}: a ${chair.kind} far from its ${table.kind}`);
      // A chair faces what it is drawn up to. A stool has no front.
      if (chair.kind === 'chair') assert.ok(fx * (table.x - chair.x) + fz * (table.z - chair.z) > 0, `${label(plan, room)}: a chair with its back to its ${table.kind}`);
    }
    for (const table of room.items.filter(item => item.kind === 'table' && item.group === 'dining')) { tables++; if (table.smalls.some(small => small.kind === 'plate' || small.kind === 'tankard' || small.kind === 'papers' || small.kind === 'cup')) laid++; assert.ok(table.smalls.length, `${label(plan, room)}: a bare table`); }
    const hearth = room.items.find(item => item.kind === 'hearth'), sofa = room.items.find(item => item.kind === 'sofa');
    if (hearth && sofa && !sofa.wall) { fires++; const [fx, fz] = facing(sofa), away = Math.hypot(hearth.x - sofa.x, hearth.z - sofa.z); assert.ok((fx * (hearth.x - sofa.x) + fz * (hearth.z - sofa.z)) / away > .85, `${label(plan, room)}: the sofa does not face the fire`); assert.ok(away > 1.6 && away < 4.4, `${label(plan, room)}: the sofa is ${away.toFixed(1)} m from the fire`); }
    for (const bed of room.items.filter(item => item.kind === 'bed')) {
      beds++;
      const beside = room.items.filter(item => item.kind === 'bedside' && Math.hypot(item.x - bed.x, item.z - bed.z) < bed.w / 2 + 1.5);
      if (beside.length) bedsides++;
      // A bedside table is at the head of the bed, not its foot: nearer the wall the headboard is on.
      for (const table of beside) { const [nx, nz] = inward[bed.wall]; assert.ok((table.x - bed.x) * nx + (table.z - bed.z) * nz < 0, `${label(plan, room)}: a bedside table at the foot of the bed`); assert.ok(table.smalls.length, 'something is left on it'); }
    }
  }
  assert.ok(fires > 20, `the sofa faced the fire in ${fires} rooms`);
  assert.ok(bedsides > beds * .9, `${bedsides} of ${beds} beds have a table beside them`);
  assert.ok(laid > tables * .9, `${laid} of ${tables} tables are laid`);
});

test('a home shows that someone lives in it: something soft underfoot, something on the walls, a lamp, things left out', () => {
  for (const plan of plans(['house', 'cottage'], SEEDS.slice(0, 10))) {
    const all = everything(plan), has = kind => all.some(item => item.kind === kind);
    assert.ok(has('rug') && has('picture') && has('curtains') && has('coats'), `${label(plan)}: ${['rug', 'picture', 'curtains', 'coats'].filter(kind => !has(kind))} missing`);
    assert.ok(all.reduce((sum, item) => sum + item.smalls.length, 0) >= (plan.kind === 'cottage' ? 5 : 8), `${label(plan)}: nothing is left out on anything`);
    assert.ok(all.some(item => item.smalls.some(small => small.kind === 'lamp' || small.kind === 'candle')) || has('lamp'), `${label(plan)}: no lamp beside a bed or a chair`);
    for (const room of plan.rooms) { assert.ok(room.lamps.length >= 1, `${label(plan, room)} has a lamp overhead`); for (const [x, z] of room.lamps) assert.ok(x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1); }
  }
  // A long room is lit along its length, not by one lamp at one end.
  const taproom = furnishPlan(planHome({ kind: 'tavern' })).rooms.find(room => room.kind === 'taproom');
  assert.ok(taproom.lamps.length >= 2);
});

test('the same seed gives the same home, and another seed another', () => {
  const data = options => JSON.stringify(furnishPlan(planHome(options)).rooms);
  assert.equal(data({ kind: 'house', seed: 5 }), data({ kind: 'house', seed: 5 }));
  assert.equal(data({ kind: 'tavern', seed: 'abc' }), data({ kind: 'tavern', seed: 'abc' }));
  const homes = new Set(SEEDS.map(seed => data({ kind: 'house', seed })));
  assert.equal(homes.size, SEEDS.length, 'no two seeds furnish a house alike');
  const maker = homeMaker(), a = maker.home({ kind: 'house', seed: 5 }), b = maker.home({ kind: 'house', seed: 5 }), c = maker.home({ kind: 'house', seed: 6 });
  const shape = home => home.getObjectByName('home_wood').geometry.attributes.position;
  assert.equal(shape(a).count, shape(b).count);
  assert.deepEqual(Array.from(shape(a).array.slice(0, 600)), Array.from(shape(b).array.slice(0, 600)));
  assert.notEqual(shape(a).count, shape(c).count);
  // Households differ in what they chose, not only in where they put it.
  const palettes = new Set(SEEDS.map(seed => maker.home({ kind: 'cottage', seed }).userData.home.palette));
  assert.ok(palettes.size >= 3 && [...palettes].every(id => HOME_PALETTES.some(palette => palette.id === id)));
  assert.equal(maker.home({ kind: 'cottage', seed: 3, palette: 'walnut' }).userData.home.palette, 'walnut');
});

test('a built home is one household: a dozen draws, standard materials shared by every home of the scene', () => {
  const maker = homeMaker(), home = maker.home({ kind: 'house', seed: 2 }), other = maker.home({ kind: 'tavern', seed: 9 });
  assert.deepEqual(inspectScene(home).errors, []);
  assert.deepEqual(sceneNeedsWebGL(home), [], 'nothing in a home keeps the scene on the older renderer');
  const meshes = [], materials = new Set(), theirs = new Set();
  home.traverse(node => { if (node.isMesh) { meshes.push(node); materials.add(node.material); assert.ok(node.material.isMeshStandardMaterial, node.name); assert.ok(node.geometry.attributes.uv && node.geometry.attributes.normal, node.name); } });
  other.traverse(node => { if (node.isMesh) theirs.add(node.material); });
  assert.ok(meshes.length <= 26, `${meshes.length} draws`);
  // Wood is one material however many pieces are made of it, here and next door.
  for (const name of ['home_wood', 'home_cloth', 'home_plaster', 'home_floor']) { const material = home.getObjectByName(name).material; assert.ok(material.vertexColors, name); assert.ok(theirs.has(material), `${name} is shared between homes`); }
  assert.ok(home.userData.home.triangles < 48000 && other.userData.home.triangles < 64000, `${home.userData.home.triangles} and ${other.userData.home.triangles} triangles`);
  for (const kind of HOME_KINDS) assert.ok(maker.home({ kind, seed: 4 }).userData.home.triangles < 64000, kind);
  // The glass lets the room be seen and throws no shadow; what glows does not shade itself.
  const glass = home.getObjectByName('home_glass');
  assert.ok(glass.material.transparent && glass.material.opacity < .5 && !glass.castShadow);
  assert.ok(home.getObjectByName('home_wood').castShadow && home.getObjectByName('home_shell').receiveShadow);
  // Every room has a lamp, and the rooms people sit in throw light.
  let lights = 0; home.traverse(node => { if (node.isPointLight || node.isSpotLight) lights++; });
  assert.ok(lights >= 2 && lights <= 6, `${lights} lights`);
  assert.equal(maker.home({ kind: 'house', seed: 2, lights: 0 }).getObjectsByProperty('isLight', true).length, 0);
  // With the scene's own fitter each lamp is a fixture of its making.
  const asked = [], fitted = homeMaker({ lamp: options => { asked.push(options); const fixture = new THREE.Group(); fixture.userData.fixture = { kind: options.kind }; return fixture; } }).home({ kind: 'house', seed: 2 });
  assert.equal(asked.filter(options => options.kind === 'ceiling').length, fitted.userData.home.rooms.length);
  assert.ok(asked.filter(options => options.kind === 'ceiling' && options.light).length >= 2);
});

test('a home can be walked into: its door is a hole in a real wall, its floor is a step up, its rooms are open inside', () => {
  const home = homeMaker().home({ kind: 'house', seed: 3 }), { width, depth, entry, floor, rooms: built } = home.userData.home;
  home.updateMatrixWorld(true);
  const walls = home.getObjectByName('home_shell'), plaster = home.getObjectByName('home_plaster'), ground = home.getObjectByName('home_floor');
  const cast = (from, to, things) => new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize()).intersectObjects(things, false);
  assert.equal(floor, HOME_FLOOR);
  // Through the doorway: no wall is met before the back of the room.
  const through = cast([entry.at, floor + 1, depth / 2 + 2], [entry.at, floor + 1, -depth / 2], [walls, plaster])[0];
  assert.ok(!through || through.distance > 2 + 1.5, `the doorway is walled up at ${through?.distance.toFixed(2)}`);
  // Beside it the wall is there, on the outside face.
  const beside = cast([width / 2 - .3, floor + 1, depth / 2 + 2], [width / 2 - .3, floor + 1, -depth / 2], [walls])[0];
  assert.ok(Math.abs(beside.distance - 2) < .01);
  // Over the door the wall goes on: a lintel, not a slot to the roof.
  assert.ok(Math.abs(cast([entry.at, floor + 2.3, depth / 2 + 2], [entry.at, floor + 2.3, -depth / 2], [walls])[0].distance - 2) < .01);
  // The floor is a step above the ground, under every room.
  for (const room of built) { const hit = cast([(room.x0 + room.x1) / 2, floor + 2, (room.z0 + room.z1) / 2], [(room.x0 + room.x1) / 2, -1, (room.z0 + room.z1) / 2], [ground])[0]; assert.ok(Math.abs(hit.point.y - floor) < 1e-4, room.name); }
  // Every doorway between two rooms is open at walking height.
  for (const room of built) for (const door of room.doors.filter(way => way.to !== 'out')) {
    const [nx, nz] = inward[door.wall], at = door.wall === 'N' || door.wall === 'S' ? [door.at, wallAt(room, door.wall)] : [wallAt(room, door.wall), door.at];
    const hit = cast([at[0] + nx * .6, floor + 1, at[1] + nz * .6], [at[0] - nx * .6, floor + 1, at[1] - nz * .6], [walls, plaster])[0];
    assert.ok(!hit || hit.distance > 1.2, `${room.name}: the doorway to ${built[door.to].name} is walled up`);
  }
  // A window is a hole with glass in it: the outside leaf is cut, the pane is there.
  const pane = built.flatMap(room => room.windows.filter(cut => cut.wall === 'S').map(cut => cut))[0];
  if (pane) { const y = floor + (pane.sill + pane.head) / 2; assert.ok(cast([pane.at, y, depth / 2 + 2], [pane.at, y, depth / 2 - 1], [walls]).every(hit => hit.distance > 2.9)); assert.ok(cast([pane.at + .06, y + .07, depth / 2 + 2], [pane.at + .06, y + .07, depth / 2 - 1], [home.getObjectByName('home_glass')]).length > 0); }
  // It has a roof over all of it, and stands on the ground.
  const size = new THREE.Box3().setFromObject(home);
  assert.ok(size.min.y < .01 && size.max.y > floor + 3.4 && size.max.x - size.min.x >= width);
  assert.ok(cast([0, 30, 0], [0, 0, 0], [home.getObjectByName('roof_roof')]).length > 0);
});

test('in a game a home is walked into through its door and about in its rooms, not stopped at as one block', () => {
  for (const turn of [0, Math.PI / 2, .6]) {
    const maker = homeMaker(), home = maker.home({ kind: 'house', seed: 3 }), collisions = createGameCollisions(THREE), { depth, entry, floor, rooms: built, solids } = home.userData.home;
    home.position.set(20, 0, -8); home.rotation.y = turn; home.updateMatrixWorld(true);
    assert.ok(solids.length > 20 && solids.every(box => box.length === 6 && box.every(Number.isFinite) && box[3] > box[0] && box[4] > box[1] && box[5] > box[2]));
    const count = maker.home.solid({ solid: (id, object, options) => collisions.add(id, object, options) }, home, 'house');
    assert.ok(count >= solids.length + 1 && collisions.solids.has('house_0') && collisions.solids.has('house_floor'));
    const body = new THREE.Group(), world = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(home.matrixWorld);
    // Walks in straight lines of the home's own plan, a pace at a time, and says where it got to in that plan.
    const walk = (from, to) => {
      const start = world(...from), end = world(...to), stride = end.clone().sub(start).setY(0), paces = Math.ceil(stride.length() / .1);
      body.position.copy(start); body.position.y = Math.max(0, collisions.support(start.x, start.z, start.y + .3));
      stride.divideScalar(paces);
      for (let i = 0; i < paces; i++) { collisions.move(body, stride.clone()); body.position.y = Math.max(0, collisions.support(body.position.x, body.position.z, body.position.y)); }
      return { at: home.worldToLocal(body.position.clone()), y: body.position.y };
    };
    // In at the front door: over the step, onto the floor, into the room behind it.
    const hall = built[entry.room], inside = [entry.at, (hall.z1 + depth / 2) / 2 - .9], came = walk([entry.at, depth / 2 + 1.5], inside);
    assert.ok(came.at.z < depth / 2 - .6, `turned ${turn}: stopped at the door, ${came.at.z.toFixed(2)} of ${(depth / 2).toFixed(2)}`);
    assert.ok(Math.abs(came.y - floor) < 1e-6, 'and stands on the floor of the house');
    // Not through the wall beside the door.
    const beside = entry.at + (entry.at > 0 ? -1 : 1) * 1.6, stopped = walk([beside, depth / 2 + 1.5], [beside, depth / 2 - 1.5]);
    assert.ok(stopped.at.z > depth / 2 + .25, `turned ${turn}: walked through the wall to ${stopped.at.z.toFixed(2)}`);
    // And through a doorway from one room into the next.
    const door = hall.doors.find(way => way.to !== 'out'), [nx, nz] = inward[door.wall], at = door.wall === 'N' || door.wall === 'S' ? [door.at, wallAt(hall, door.wall)] : [wallAt(hall, door.wall), door.at];
    const passed = walk([at[0] + nx * .7, at[1] + nz * .7], [at[0] - nx * .9, at[1] - nz * .9]);
    assert.ok((passed.at.x - at[0]) * nx + (passed.at.z - at[1]) * nz < -.4, `turned ${turn}: the doorway to ${built[door.to].name} is shut`);
  }
});

test('the engine leaves a home as it was built: nothing in it is a sketch to dress, light or build again', () => {
  const root = new THREE.Group(), home = homeMaker().home({ kind: 'shop', seed: 3 });
  root.add(home); root.updateMatrixWorld(true);
  assert.equal(findPastedOpenings(root).length, 0, 'its rug and its picture are not taken for windows');
  assert.equal(findSetPieces(root).length, 0, 'it is not handed to a second generation');
  assert.equal(findBoxHomes(root).length, 0);
  assert.equal(findBoxFurniture(root).length, 0);
  // What it leaves plain is left for the painter: the rug, the sign over the door.
  const paintable = findPaintable(root, { limit: 8 }).map(item => item.node.name);
  assert.ok(paintable.some(name => /sign/.test(name)), `${paintable}`);
  assert.ok(findPaintable(new THREE.Group().add(homeMaker().home({ kind: 'house', seed: 1 })), { limit: 8 }).some(item => item.node.name === 'rug'));
});

test('a house drawn as a box under a roof becomes a home of the same size, in the same place, facing the same way', () => {
  const paint = color => new THREE.MeshStandardMaterial({ color });
  const sketch = (name, x, z, w, d, turn, color = 0xd9cdb0) => {
    const group = new THREE.Group(); group.name = name;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), paint(color)); body.position.y = 1.6;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * .75, 2.2, 4), paint(0x8a4a3a)); roof.name = 'roof'; roof.position.y = 4.3;
    const door = new THREE.Mesh(new THREE.BoxGeometry(1, 2, .1), paint(0x4a3020)); door.name = 'door'; door.position.set(1, 1, d / 2 + .03);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.4, .45, .5), paint(0x6b4a2a)); bench.name = 'bench'; bench.position.set(-2.5, .225, d / 2 + .9);
    group.add(body, roof, door, bench); group.position.set(x, 0, z); group.rotation.y = turn;
    return group;
  };
  const root = new THREE.Group();
  root.add(sketch('house_1', -12, -6, 9, 7, .3), sketch('bakery', 2, -10, 8, 6.5, 0, 0xb5654a), sketch('old_inn', 16, -4, 11, 8, -.5));
  // Not sketches of somewhere to live: a hall too large, a tower too tall, a box nobody called a house, a house already built with care.
  const hall = sketch('town_house_hall', 40, 0, 30, 20, 0), tower = new THREE.Mesh(new THREE.BoxGeometry(5, 12, 5), paint(0x888888)), crate = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 5), paint(0x888888));
  tower.name = 'house_tower'; tower.position.set(-40, 6, 0); crate.name = 'storage'; crate.position.set(0, 1.5, 30);
  const fine = new THREE.Group(); fine.name = 'house_fine'; fine.position.set(0, 0, -40);
  fine.add(new THREE.Mesh(new THREE.BoxGeometry(8, 3, 6), paint(0xffffff)), new THREE.Mesh(new THREE.TorusKnotGeometry(1, .3), paint(0xffffff)));
  root.add(hall, tower, crate, fine);
  root.updateMatrixWorld(true);
  const found = findBoxHomes(root, { entry: { x: 2, z: 4 } });
  assert.deepEqual(found.map(item => item.node.name).sort(), ['bakery', 'house_1', 'old_inn']);
  assert.deepEqual(found.map(item => item.kind).sort(), ['house', 'shop', 'tavern']);
  assert.equal(found[0].node.name, 'bakery', 'the nearest to where the player starts comes first');
  const house = found.find(item => item.node.name === 'house_1');
  assert.ok(Math.abs(house.width - 9) < 1e-6 && Math.abs(house.depth - 7) < 1e-6 && Math.abs(house.height - 3.2) < 1e-6);
  assert.ok(Math.abs(house.door - 1) < 1e-6, 'its door stays where it was drawn');
  assert.equal(house.roof, 'tiles'); assert.equal(found.find(item => item.node.name === 'bakery').wall, 'brick');

  const maker = homeMaker();
  assert.equal(upgradeHomes(root, { build: maker, entry: { x: 2, z: 4 } }), 3);
  root.updateMatrixWorld(true);
  for (const name of ['house_1', 'bakery', 'old_inn']) {
    const group = root.getObjectByName(name), home = group.children.find(child => child.userData.home);
    assert.ok(home, `${name} has a home`);
    assert.equal(home.userData.dressedFrom, 'home');
    // The sketch is still in the graph, undrawn; the bench before the door was not part of the house and stays.
    for (const part of group.children.filter(child => child.isMesh)) assert.equal(part.visible, part.name === 'bench', part.name);
    // Same place, same heading, standing on the same ground.
    const at = home.getWorldPosition(new THREE.Vector3()), heading = new THREE.Vector3(0, 0, 1).transformDirection(home.matrixWorld), was = new THREE.Vector3(0, 0, 1).transformDirection(group.matrixWorld);
    assert.ok(at.distanceTo(group.position) < 1e-6 && heading.distanceTo(was) < 1e-6, name);
  }
  const home = root.getObjectByName('house_1').children.find(child => child.userData.home).userData.home;
  assert.equal(home.kind, 'house'); assert.equal(home.width, 9); assert.equal(home.depth, 7);
  assert.ok(Math.abs(home.entry.at - 1) < 1e-6);
  assert.deepEqual(home.rooms.map(room => room.kind).sort(), ['bathroom', 'bedroom', 'kitchen', 'living']);
  assert.equal(root.getObjectByName('old_inn').children.find(child => child.userData.home).userData.home.kind, 'tavern');
  for (const left of [hall, tower, crate, fine]) left.traverse(node => { if (node.isMesh) assert.ok(node.visible, node.name); });
  // Done once: a second pass finds nothing left to do, and no more than it was allowed.
  assert.equal(upgradeHomes(root, { build: maker }), 0);
  const many = new THREE.Group(); for (let i = 0; i < 9; i++) many.add(sketch(`house_${i}`, i * 14, 0, 8, 6, 0));
  assert.equal(upgradeHomes(many, { build: maker, limit: 4 }), 4);
});

test('a house drawn as one named box with a roof beside it is rebuilt too, at whatever size a metre is', () => {
  const root = new THREE.Group(), paint = color => new THREE.MeshStandardMaterial({ color }), scale = 2;
  const body = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 10), paint(0xb9a58a)), roof = new THREE.Mesh(new THREE.ConeGeometry(10, 4.8, 4), paint(0x555a66));
  body.name = 'hut_0'; body.position.set(8, 4, -32); roof.name = 'hut_roof_0'; roof.position.set(8, 10.4, -32); roof.rotation.y = Math.PI / 4;
  root.add(body, roof); root.updateMatrixWorld(true);
  assert.equal(upgradeHomes(root, { build: homeMaker(), scale }), 1);
  assert.ok(!body.visible && !roof.visible);
  const home = root.children.find(child => child.userData.home);
  assert.equal(home.userData.home.kind, 'cottage'); assert.equal(home.userData.home.width, 6); assert.equal(home.userData.home.roof, 'slate');
  const size = new THREE.Box3().setFromObject(home).getSize(new THREE.Vector3());
  assert.ok(size.x > 12 && size.x < 14.5 && size.y > 8 && size.y < 15.5, `${size.toArray().map(v => v.toFixed(1))}`);
});

test('furniture drawn as blocks becomes made furniture of one household, where it stood and turned to the room', () => {
  const root = new THREE.Group(), room = new THREE.Group(), paint = color => new THREE.MeshStandardMaterial({ color });
  room.name = 'interior';
  const block = (name, w, h, d, x, z, parent = room) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(0x8a6a44)); mesh.name = name; mesh.position.set(x, h / 2, z); parent.add(mesh); return mesh; };
  block('floor', 8, .1, 6, 0, 0).position.y = -.05;
  const bed = block('bed', 1.6, .5, 2, -3, -1.8), wardrobe = block('wardrobe', 1.2, 2, .6, 3.4, -2.2);
  const table = new THREE.Group(); table.name = 'dining_table'; table.position.set(1, 0, 1); table.rotation.y = .4; room.add(table);
  block('top', 1.6, .08, .9, 0, 0, table).position.y = .74; for (const [x, z] of [[-.7, -.35], [.7, -.35], [-.7, .35], [.7, .35]]) block('leg', .08, .7, .08, x, z, table);
  const chair = block('chair_1', .45, .9, .45, 1, 2.2), pool = block('pool_table', 2.6, .8, 1.4, -1, 2), stage = block('table', 6, .8, 4, 20, 20, root);
  root.add(room); root.updateMatrixWorld(true);
  const found = findBoxFurniture(root);
  assert.deepEqual(found.map(item => item.kind).sort(), ['bed', 'chair', 'table', 'wardrobe']);
  assert.equal(found.find(item => item.kind === 'table').parts.length, 5, 'a table and its legs are one table');
  const maker = homeMaker();
  assert.equal(upgradeFurniture(root, { build: maker }), 4);
  root.updateMatrixWorld(true);
  for (const node of [bed, wardrobe, chair]) assert.ok(!node.visible, node.name);
  table.traverse(node => { if (node.isMesh && node.geometry.type === 'BoxGeometry') assert.ok(!node.visible); });
  assert.ok(pool.visible && stage.visible, 'a pool table and a block the size of a stage are not dining tables');
  const made = []; root.traverse(node => { if (node.userData.furniture) made.push(node); });
  assert.equal(made.length, 4);
  assert.equal(new Set(made.map(node => node.userData.furniture.palette)).size, 1, 'one household chose all of it');
  const piece = kind => made.find(node => node.userData.furniture.kind === kind), where = node => new THREE.Box3().setFromObject(node);
  // Where it stood, on the floor it stood on.
  const bedBox = where(piece('bed')), centre = bedBox.getCenter(new THREE.Vector3());
  assert.ok(Math.abs(centre.x + 3) < .12 && Math.abs(centre.z + 1.8) < .12 && Math.abs(bedBox.min.y) < .01, `${centre.toArray()}`);
  assert.ok(piece('bed').userData.furniture.width > 1.3, 'a wide block is a bed for two');
  // A wardrobe against the far wall opens towards the middle of the room.
  const front = new THREE.Vector3(0, 0, 1).transformDirection(piece('wardrobe').matrixWorld);
  assert.ok(front.z > .9, `${front.toArray()}`);
  // A table set at an angle keeps its angle, and its length.
  const turned = new THREE.Vector3(1, 0, 0).transformDirection(piece('table').matrixWorld), was = new THREE.Vector3(1, 0, 0).transformDirection(table.matrixWorld);
  assert.ok(Math.abs(turned.dot(was)) > .999);
  assert.ok(Math.abs(piece('table').userData.furniture.width - 1.6) < .01);
  assert.equal(upgradeFurniture(root, { build: maker }), 0);
});

test('a room the scene built itself is furnished round the doors it says it has', () => {
  const maker = homeMaker();
  for (const kind of ROOM_KINDS) {
    const group = maker.room({ kind, width: 4.6, depth: 4, doors: [{ wall: 'E', at: .8 }, { wall: 'S', at: -1 }], windows: [{ wall: 'N', at: 0, width: 1.2 }], seed: 3 }), said = group.userData.furnished;
    assert.deepEqual(inspectScene(group).errors, [], kind);
    assert.ok(said.items.filter(solid).length >= 3, `${kind}: ${said.items.map(item => item.kind)}`);
    const room = { x0: -2.3, x1: 2.3, z0: -2, z1: 2 };
    for (const door of said.doors) for (const item of said.items.filter(solid)) assert.ok(!hits(box(item), doorway(room, door)), `${kind}: ${item.kind} stands in a doorway`);
    const size = new THREE.Box3().setFromObject(group);
    // A cornice or the rim of a basket may touch the plaster; nothing goes through it.
    assert.ok(size.min.x >= -2.3 - .04 && size.max.x <= 2.3 + .04 && size.min.z >= -2 - .04 && size.max.z <= 2 + .04 && size.min.y > -.01, `${kind} stays inside its room`);
  }
  assert.ok(furnishRoom({ kind: 'bedroom', name: 'bedroom', x0: 0, x1: 4, z0: 0, z1: 3.5, height: 2.5, doors: [{ wall: 'S', at: 3, width: .9, to: 'out', leaf: false }], windows: [], outside: {} }, { seed: 1 }).some(item => item.kind === 'bed'));
});

test('furniture is built at the size people are', () => {
  const maker = homeMaker(), size = (kind, options) => new THREE.Box3().setFromObject(maker.furniture(kind, options)).getSize(new THREE.Vector3());
  for (const kind of FURNITURE_KINDS) {
    const piece = maker.furniture(kind), measured = new THREE.Box3().setFromObject(piece), said = furnitureSize(kind);
    assert.deepEqual(inspectScene(piece).errors, [], kind);
    assert.equal(piece.userData.furniture.kind, kind);
    // What hangs is measured from where it is hung; everything else stands on the floor.
    if (!['pendant', 'wallshelf', 'wallcupboard', 'panrail', 'toolboard', 'rail', 'board', 'picture', 'mirror', 'curtains'].includes(kind)) assert.ok(measured.min.y > -.02, `${kind} stands on the floor`);
    assert.ok(measured.max.x - measured.min.x <= said.width + .25 && measured.max.z - measured.min.z <= said.depth + .25, `${kind} keeps to where it says it stands`);
    let triangles = 0; piece.traverse(node => { if (node.isMesh) triangles += node.geometry.attributes.position.count / 3; });
    assert.ok(triangles > 12 && triangles < 3200, `${kind}: ${triangles} triangles`);
  }
  assert.ok(Math.abs(size('bed').z - 2.06) < .1 && size('bed', { double: true }).x > 1.4);
  assert.ok(Math.abs(furnitureSize('table').top - .75) < .01 && Math.abs(furnitureSize('counter').top - .92) < .01 && Math.abs(furnitureSize('chair').height - .92) < .01);
  assert.ok(size('wardrobe').y > 1.8 && size('wardrobe').y < 2.2 && size('sofa').x > 1.7 && size('sofa').y < 1);
  // Asked for either way, with things set down on it.
  const laid = maker.furniture({ kind: 'table', w: 1.6, on: [{ kind: 'plate', x: -.3 }, { kind: 'candle', x: .2 }] });
  assert.ok(Math.abs(laid.userData.furniture.width - 1.6) < 1e-9 && laid.getObjectByName('table_ware') && laid.getObjectByName('table_embers'));
  assert.throws(() => maker.furniture('throne'), /No furniture named/);
});

test('a model asked for somewhere people live is told how one is built, and the helper is there when it calls it', () => {
  const offered = (brief, mode) => selectConstructionHelpers(brief, mode).map(entry => entry[0] ?? entry.id ?? entry);
  for (const [brief, mode] of [['a quiet village of stone houses round a well', 'level'], ['a cosy cottage you can walk into', 'level'], ['a tavern with a blacksmith next door', 'game']]) assert.ok(offered(brief, mode).includes('home'), brief);
  assert.ok(offered('the inside of a bedroom at night', 'level').includes('furnishedRoom'));
  assert.ok(offered('a carved oak table with four chairs', 'object').includes('furniture'));
  assert.ok(!offered('a red sports car on a mountain road', 'level').includes('home'), 'a road is not furnished');
  assert.match(constructionHelperContext('a village of houses', 'level'), /H\.home\(/);
  // Every level and game is told once, whatever its subject, since any of them may have a house in it.
  assert.match(WORLD_SURFACES, /H\.home\(\{kind/); assert.match(WORLD_SURFACES, /H\.furnishedRoom\(/); assert.match(WORLD_SURFACES, /H\.home\.solid\(GAME, house\)/);
  // And what it is told to call exists, with no scene wired round it.
  const house = constructionHelpers.home({ kind: 'bakery', seed: 2 }), bed = constructionHelpers.furniture('bed', { double: true }), room = constructionHelpers.furnishedRoom({ kind: 'kitchen', width: 3.6, depth: 3.4 });
  assert.equal(house.userData.home.kind, 'shop'); assert.equal(bed.userData.furniture.kind, 'bed'); assert.ok(room.userData.furnished.items.some(item => item.kind === 'counter'));
  assert.equal(typeof constructionHelpers.home.solid, 'function');
});
