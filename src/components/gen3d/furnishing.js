// A building someone lives in.
//
// A model asked for a village draws its houses as boxes under roofs, and one
// asked for a house to walk through leaves four walls round a bed-shaped box
// and a table-shaped box, set down wherever they fitted. Nobody lives there:
// nothing says which room is which, nothing stands against the wall it would
// be pushed against, there is nowhere to cook and no coat by the door.
//
// So a home is planned the way one is lived in. Its floor is divided into
// rooms that each have a purpose, chosen from what the building is and how
// large: a house has a room to sit in, a kitchen, bedrooms, somewhere to
// wash; a shop has its counter and its store; a tavern its taproom and the
// kitchen behind. Each room is then furnished as one thing, by rules a person
// would follow without thinking: the bed has its head to a wall and a table
// with a lamp beside it; chairs are tucked round the table they belong to;
// the sofa faces the fire; the cupboards run along a wall with the stove and
// the sink in them, the sink under the window; nothing stands in a doorway
// and every door can be walked to. One household chose all of it, so the wood
// matches and the cushions pick up the rug. Then come the things nobody plans:
// the book left on the bedside table, the plates still out, boots under the
// coats, a plant on the window board, a lamp left on.
//
// `planHome` and `furnishPlan` are plain arithmetic: where the rooms are and
// what stands where, the same for the same seed. `homeMaker` builds what they
// say (H.home, H.room, H.furniture), a whole home in a dozen draws. And a
// scene that drew its houses as boxes, or its furniture as blocks, is given
// the made thing in the same place (`upgradeHomes`, `upgradeFurniture`).

import * as THREE from 'three';
import { JOINERY_WOOD, findPastedOpenings, windowParts } from './architecture.js';
import { FURNITURE_KINDS, SMALL_THINGS, createPen, drawFurniture, furnitureSize, homePalette, mergePen, mixed, randomOf, rgb, setSmall, toned } from './furniture.js';

/** The buildings there are plans for. */
export const HOME_KINDS = Object.freeze(['house', 'cottage', 'shop', 'tavern', 'office', 'workshop', 'smithy']);
/** How many sketched houses of one scene are rebuilt as homes; the nearest to where the player starts come first. */
export const HOME_LIMIT = 6;
/** How many sketched pieces of furniture of one scene are rebuilt. */
export const FURNITURE_LIMIT = 60;
/** The floor of a home stands a step above its ground. */
export const HOME_FLOOR = .15;

const FLOOR = HOME_FLOOR, WALL = .25, LEAF = .17, SKIN = .08, PARTITION = .12, DOOR_W = .92, DOOR_H = 2.05, PLINTH = .13;
const SIZES = { house: [9, 7], cottage: [6, 5], shop: [8, 6.5], tavern: [11, 8], office: [10, 7], workshop: [9, 6.5], smithy: [8, 6] };
const KIND_WORDS = {
  house: ['house', 'houses', 'home', 'farmhouse', 'villa', 'bungalow', 'townhouse', 'dwelling', 'residence', 'maison', 'homestead'],
  cottage: ['cottage', 'hut', 'cabin', 'shack', 'lodge', 'chalet', 'hovel', 'croft', 'cabane', 'hutte', 'chaumiere'],
  shop: ['shop', 'store', 'bakery', 'boutique', 'grocer', 'grocery', 'apothecary', 'bookshop', 'butcher', 'tailor', 'boulangerie', 'magasin', 'epicerie', 'librairie'],
  tavern: ['tavern', 'inn', 'pub', 'saloon', 'alehouse', 'auberge', 'taverne'],
  office: ['office', 'offices', 'bureau', 'agency', 'studio'],
  workshop: ['workshop', 'atelier', 'carpenter', 'joiner', 'cooper', 'wheelwright'],
  smithy: ['smithy', 'forge', 'blacksmith', 'smith', 'forgeron'],
};
const GOODS_WORDS = { loaves: ['bakery', 'baker', 'boulangerie', 'bread'], bottles: ['apothecary', 'potion', 'potions', 'wine', 'chemist'], books: ['bookshop', 'books', 'librairie'], cloth: ['tailor', 'draper', 'cloth'] };
const wordsOf = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
/** What kind of building a name stands for (`bakery_2` is a shop, `old_inn` a tavern), or null. */
export function homeKind(name) {
  const said = wordsOf(name);
  for (const kind of ['smithy', 'tavern', 'shop', 'workshop', 'office', 'cottage', 'house']) if (said.some(word => KIND_WORDS[kind].includes(word))) return kind;
  return null;
}
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// ── The plan: which rooms, and where ─────────────────────────────────────────

// What each kind of room asks for: its share of a row of rooms, the least and most it can be across, and its windows as [width, sill, head].
const ROOMS = {
  living: { share: 1.5, least: 3.1, window: [1.2, .85, 2.1], open: true }, kitchen: { share: 1.15, least: 2.5, window: [1, 1.05, 2.1], open: true },
  bedroom: { share: 1.3, least: 2.7, window: [1, .9, 2.1], shut: 2 }, bedroom2: { share: 1.1, least: 2.4, window: [1, .9, 2.1], shut: 2 }, bathroom: { share: .62, least: 1.75, most: 2.6, window: [.6, 1.4, 2.05], shut: 3 },
  study: { share: .9, least: 2.2, window: [1, .9, 2.1], shut: 1 }, cottage: { share: 1, least: 3, window: [1, .9, 2.1], open: true },
  // The wall behind a counter is for shelves: no window is cut in it.
  shop: { share: 1, least: 3, window: [1.6, .75, 2.15], open: true, blind: 'N' }, store: { share: .6, least: 1.9, most: 3.6, window: [.7, 1.4, 2.05], shut: 1 },
  taproom: { share: 1, least: 3.5, window: [1.1, .95, 2.05], open: true, blind: 'N' }, office: { share: 1, least: 3, window: [1.3, .9, 2.15], open: true }, meeting: { share: 1.25, least: 2.7, window: [1.3, .9, 2.15], shut: 1 },
  workshop: { share: 1, least: 3, window: [1.2, 1.1, 2.15], open: true },
};
// Dropped first when a building is too small for all its rooms.
const SPARE = ['study', 'bedroom2', 'store', 'bathroom', 'meeting', 'kitchen', 'bedroom'];

function programme(kind, area) {
  if (kind === 'cottage' || (kind === 'house' && area < 22)) return { front: ['cottage'], back: [] };
  if (kind === 'house') {
    if (area < 30) return { front: ['living'], back: ['bedroom'], share: .56 };
    if (area < 40) return { front: ['living'], back: ['bedroom', 'bathroom'], share: .57 };
    if (area < 66) return { front: ['living', 'kitchen'], back: ['bedroom', 'bathroom'], share: .57 };
    if (area < 96) return { front: ['living', 'kitchen'], back: ['bedroom', 'bathroom', 'bedroom2'], share: .56 };
    return { front: ['living', 'kitchen'], back: ['bedroom', 'bathroom', 'study', 'bedroom2'], share: .56 };
  }
  if (kind === 'shop') return area < 30 ? { front: ['shop'], back: [] } : { front: ['shop'], back: area < 58 ? ['store'] : ['store', 'study'], share: .62 };
  if (kind === 'tavern') return area < 42 ? { front: ['taproom'], back: [] } : { front: ['taproom'], back: ['kitchen', 'store'], share: .64 };
  if (kind === 'office') return area < 32 ? { front: ['office'], back: [] } : { front: ['office'], back: ['meeting', 'kitchen'], share: .6 };
  return area < 34 ? { front: ['workshop'], back: [] } : { front: ['workshop'], back: area < 62 ? ['store'] : ['store', 'study'], share: .64 };
}

// A row of rooms across `span` metres: each as wide as its share, none narrower than it can be.
function row(kinds, span, lead = null) {
  const list = [...kinds], share = kind => ROOMS[kind].share * (kind === lead ? 2.4 : 1);
  while (list.length > 1 && list.reduce((sum, kind) => sum + ROOMS[kind].least, 0) + (list.length - 1) * PARTITION > span) list.splice(list.indexOf(SPARE.find(kind => list.includes(kind)) ?? list[list.length - 1]), 1);
  const clear = span - (list.length - 1) * PARTITION, widths = list.map(kind => clear * share(kind) / list.reduce((sum, other) => sum + share(other), 0));
  // What a room cannot use is given to the others, twice over: a narrow room may have taken from one that was itself at its least.
  for (let pass = 0; pass < 3; pass++) {
    let spare = 0, takers = 0;
    widths.forEach((wide, i) => { const { least, most = Infinity } = ROOMS[list[i]], held = clamp(wide, least, most); spare += wide - held; widths[i] = held; if (held > least && held < most) takers++; });
    if (Math.abs(spare) < 1e-6 || !takers) break;
    widths.forEach((wide, i) => { const { least, most = Infinity } = ROOMS[list[i]]; if (wide > least && wide < most) widths[i] = wide + spare / takers; });
  }
  const total = widths.reduce((sum, wide) => sum + wide, 0);
  return list.map((kind, i) => ({ kind, width: widths[i] * clear / total }));
}

/**
 * Where the rooms of a building are. `width` runs along x and `depth` along z,
 * in metres, about the origin; the front, with the way in, faces +Z. Returns
 * { kind, width, depth, height, seed, rooms, exterior, partitions, entry,
 * hearth, forge, goods }: each room is { kind, name, x0, z0, x1, z1, height,
 * doors, windows, outside } in the building's own floor plan, its walls named
 * N (z0), S (z1), W (x0) and E (x1); a door is { wall, at, width, to, leaf },
 * `at` being where along its wall, `to` the room beyond or 'out', and `leaf`
 * whether a door swings into this room. The same seed gives the same plan.
 */
export function planHome({ kind = 'house', width, depth, height = 2.5, seed = 1, hearth = null, goods = null, door = null } = {}) {
  const what = HOME_KINDS.includes(kind) ? kind : homeKind(kind) ?? 'house', R = randomOf(`${seed}/plan`), said = wordsOf(kind);
  const W = clamp(Number.isFinite(width) ? width : SIZES[what][0], 3.6, 18), D = clamp(Number.isFinite(depth) ? depth : SIZES[what][1], 3.4, 16), H = clamp(Number.isFinite(height) ? height : 2.5, 2.25, 3.4);
  const iw = W - WALL * 2, id = D - WALL * 2, wanted = programme(what, iw * id), flip = R.chance(.5), rooms = [], partitions = [];
  const stocked = goods ?? Object.keys(GOODS_WORDS).find(key => said.some(word => GOODS_WORDS[key].includes(word))) ?? 'mixed';
  const order = list => (flip ? [...list].reverse() : list);
  let front = wanted.front, back = wanted.back;
  // Too shallow for a back row: every room stands in one row, the bedroom at one end with the bathroom beyond it.
  const deepEnough = id * (1 - (wanted.share ?? 1)) >= (what === 'house' ? 2.6 : 2) && id * (wanted.share ?? 1) >= 3;
  // A place of work keeps the room people come into and one room beside it, and that first room keeps most of the floor.
  let lead = null;
  if (back.length && !deepEnough) { front = what === 'house' ? ['bathroom', 'bedroom', 'living', 'kitchen', 'bedroom2', 'study'].filter(room => [...front, ...back].includes(room)) : [...front, back[0]]; lead = what === 'house' ? null : front[0]; back = []; }
  const split = back.length ? id / 2 - id * wanted.share : -id / 2;
  const lay = (kinds, z0, z1) => {
    let x = -iw / 2;
    return row(order(kinds), iw, lead).map(({ kind: room, width: wide }, i, all) => {
      const made = { kind: room, name: room, index: rooms.length, x0: x, x1: x + wide, z0, z1, height: H, doors: [], windows: [], outside: { N: z0 <= -id / 2 + 1e-6, S: z1 >= id / 2 - 1e-6, W: i === 0, E: i === all.length - 1 } };
      x += wide + PARTITION;
      rooms.push(made);
      return made;
    });
  };
  const frontRow = lay(front, back.length ? split + PARTITION / 2 : -id / 2, id / 2), backRow = back.length ? lay(back, -id / 2, split - PARTITION / 2) : [];
  const privacy = room => ROOMS[room.kind].shut ?? 0;
  // A way through between two rooms: an open arch between the rooms a household shares, a door into the ones it shuts.
  const join = (a, wallA, b, wallB, at, wide, run) => {
    const leaf = privacy(a) === privacy(b) && !privacy(a) ? null : privacy(a) >= privacy(b) ? a : b;
    a.doors.push({ wall: wallA, at, width: wide, to: b.index, leaf: leaf === a }); b.doors.push({ wall: wallB, at, width: wide, to: a.index, leaf: leaf === b });
    run.openings.push({ at, width: wide, sill: 0, head: DOOR_H, leaf: leaf ? leaf.index : null, into: leaf === a ? wallA : wallB });
  };
  const between = new Map();
  for (const band of [frontRow, backRow]) for (let i = 0; i + 1 < band.length; i++) {
    const a = band[i], b = band[i + 1], run = { along: 'z', at: (a.x1 + b.x0) / 2, from: a.z0 - (a.outside.N ? 0 : PARTITION / 2), to: a.z1, openings: [] }, deep = a.z1 - a.z0;
    partitions.push(run); between.set(a, run);
    // The rooms of the front lead one to the next; those behind open off them instead.
    if (band !== frontRow) continue;
    const open = !privacy(a) && !privacy(b), wide = open ? Math.min(1.2, deep - 1.2) : DOOR_W;
    join(a, 'E', b, 'W', clamp(a.z0 + deep * (open ? .5 : .68) + R.range(-.2, .2), a.z0 + wide / 2 + .3, a.z1 - wide / 2 - .3), wide, run);
  }
  if (backRow.length) {
    const run = { along: 'x', at: split, from: -iw / 2, to: iw / 2, openings: [] }, opened = new Map();
    partitions.push(run);
    // Each back room opens off the front room it shares the most wall with, and no front room is given two doors while another has none:
    // a room that is all doors has no wall left to stand anything against.
    for (const room of [...backRow].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))) {
      const shared = frontRow.map(other => ({ other, lo: Math.max(room.x0, other.x0), hi: Math.min(room.x1, other.x1) })).filter(({ lo, hi }) => hi - lo >= DOOR_W + .3)
        .sort((a, b) => (opened.get(a.other) ?? 0) - (opened.get(b.other) ?? 0) || (b.hi - b.lo) - (a.hi - a.lo))[0];
      if (!shared) continue;
      // By the end of that wall nearer a corner of the front room, so the middle of its wall is left whole.
      const { other, lo, hi } = shared, ends = [lo + DOOR_W / 2 + .2, hi - DOOR_W / 2 - .2].filter(at => !run.openings.some(cut => Math.abs(cut.at - at) < DOOR_W + .6));
      const at = ends.length ? ends.sort((a, b) => Math.min(a - other.x0, other.x1 - a) - Math.min(b - other.x0, other.x1 - b))[0] : (lo + hi) / 2;
      opened.set(other, (opened.get(other) ?? 0) + 1);
      join(room, 'S', other, 'N', at, DOOR_W, run);
    }
    // A room no front room reaches is entered from the one beside it.
    backRow.forEach((room, i) => {
      if (room.doors.length) return;
      const left = backRow[i - 1], right = backRow[i + 1], beside = [left, right].filter(Boolean).sort((a, b) => privacy(a) - privacy(b))[0], west = beside === left;
      join(room, west ? 'W' : 'E', beside, west ? 'E' : 'W', clamp(room.z1 - DOOR_W / 2 - .3, room.z0 + DOOR_W / 2 + .2, room.z1 - DOOR_W / 2 - .2), DOOR_W, between.get(west ? left : room));
    });
  }
  // The way in: into the room a visitor is received in.
  const hall = frontRow.find(room => ROOMS[room.kind].open && room.kind !== 'kitchen') ?? frontRow[0];
  // Into a narrow room it is at one end of the front, the end away from the door to the next room: the wall beside it is left for a window.
  const span = hall.x1 - hall.x0, west = hall.doors.some(other => other.wall === 'W'), east = hall.doors.some(other => other.wall === 'E'), end = west && !east ? 1 : east && !west ? -1 : R.chance(.5) ? 1 : -1;
  const spot = Number.isFinite(door) ? door : span < 4.4 ? (hall.x0 + hall.x1) / 2 + end * (span / 2 - .85) : (hall.x0 + hall.x1) / 2 + R.range(-.22, .22) * span;
  const way = { wall: 'S', at: clamp(spot, hall.x0 + .8, hall.x1 - .8), width: 1, to: 'out', leaf: true };
  hall.doors.push(way);
  const exterior = { N: [], S: [{ at: way.at, width: way.width, sill: 0, head: 2.1, door: true }], E: [], W: [] };
  // A fire: at the gable end of the room people sit in. A smith's is his forge.
  const fixed = (room, piece) => {
    if (!room) return null;
    const walls = ['W', 'E', 'N', 'S'].filter(key => room.outside[key] && !(room === hall && key === 'S'));
    if (!walls.length) return null;
    const wall = walls[0], a = wall === 'N' || wall === 'S' ? [room.x0, room.x1] : [room.z0, room.z1];
    if (a[1] - a[0] < 2.4) return null;
    return { room: room.index, wall, at: (a[0] + a[1]) / 2, piece };
  };
  const fireside = rooms.find(room => room.kind === 'living' || room.kind === 'cottage' || room.kind === 'taproom');
  const fire = hearth === false ? null : fixed(hearth === true || what === 'tavern' || what === 'cottage' || R.chance(.8) ? fireside : null, 'hearth');
  const forge = what === 'smithy' ? fixed(rooms.find(room => room.kind === 'workshop'), 'forge') : null;
  // Windows: on every outside wall of every room, clear of the door, the fire and the corners.
  for (const room of rooms) for (const wall of ['S', 'N', 'W', 'E']) {
    if (!room.outside[wall] || ROOMS[room.kind].blind === wall) continue;
    const [wide, sill, head] = ROOMS[room.kind].window, [a, b] = wall === 'N' || wall === 'S' ? [room.x0, room.x1] : [room.z0, room.z1], long = b - a, pane = Math.min(wide, long - 1);
    if (pane < .5) continue;
    const taken = [...room.doors.filter(other => other.wall === wall).map(other => [other.at, other.width / 2 + .3]), ...[fire, forge].filter(spot => spot && spot.room === room.index && spot.wall === wall).map(spot => [spot.at, 1.15])];
    const count = Math.max(1, Math.round((long - 1) / 2.9));
    for (let i = 0; i < count; i++) {
      // As near as it fits to where it would be cut in a bare wall, and narrower where a door or the fire leaves no room for the whole of it:
      // a room with an outside wall is not left without daylight.
      const ideal = a + (i + .5) * long / count;
      let at, cut = pane;
      for (const wide of [pane, pane * .8, pane * .62].filter(value => value >= .5)) {
        const fits = spot => spot - wide / 2 >= a + .45 - 1e-9 && spot + wide / 2 <= b - .45 + 1e-9 && !taken.some(([other, reach]) => Math.abs(other - spot) < reach + wide / 2);
        const spots = [ideal]; for (let shift = .1; shift < long; shift += .1) spots.push(ideal + shift, ideal - shift);
        at = spots.find(fits); cut = wide;
        if (at !== undefined) break;
      }
      if (at === undefined) continue;
      taken.push([at, cut / 2 + .5]);
      const opening = { wall, at, width: cut, sill, head: Math.min(head, H - .25) };
      // One opening, known to the room and to the wall it is cut in: whoever furnishes the room may raise its sill.
      opening.room = room.index; room.windows.push(opening); exterior[wall].push(opening);
    }
  }
  // Two rooms of one kind are told apart.
  for (const room of rooms) if (rooms.filter(other => other.kind === room.kind).length > 1) room.name = `${room.kind}_${rooms.filter(other => other.kind === room.kind).indexOf(room) + 1}`;
  return { kind: what, width: W, depth: D, height: H, seed, rooms, exterior, partitions, entry: { room: hall.index, at: way.at }, hearth: fire, forge, goods: stocked };
}

// ── Furnishing one room ──────────────────────────────────────────────────────

const middle = rect => [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const hit = (a, b, gap = 0) => a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;
// Whether a piece's own +x runs up or down the wall it stands against.
const HAND = { N: 1, S: -1, W: -1, E: 1 };
/** A place in a piece's own frame (x to its right, z to its front) as a place in the room. */
export const placeOf = (item, lx, lz) => [item.x + lx * Math.cos(item.turn) + lz * Math.sin(item.turn), item.z - lx * Math.sin(item.turn) + lz * Math.cos(item.turn)];
// How far a body needs to pass: a cell of floor is walkable when nothing solid stands within this of it.
// A cell exactly at that distance is free: the same answer however the footprint was arrived at.
const BODY = .27, STEP = .1, EDGE = 1e-6;

/**
 * Whether every doorway of a room can be walked to from every other, round
 * what stands in it. `solids` are [x0, z0, x1, z1] footprints; `points` must
 * all be reached from the first. A body is about half a metre across.
 */
export function walkable(room, solids, points) {
  if (points.length < 2) return true;
  const nx = Math.max(1, Math.ceil((room.x1 - room.x0) / STEP)), nz = Math.max(1, Math.ceil((room.z1 - room.z0) / STEP)), shut = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
  for (const rect of solids) {
    const i0 = Math.max(0, Math.floor((rect[0] - BODY - room.x0) / STEP)), i1 = Math.min(nx - 1, Math.floor((rect[2] + BODY - room.x0) / STEP)), j0 = Math.max(0, Math.floor((rect[1] - BODY - room.z0) / STEP)), j1 = Math.min(nz - 1, Math.floor((rect[3] + BODY - room.z0) / STEP));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = room.x0 + (i + .5) * STEP, z = room.z0 + (j + .5) * STEP; if (x > rect[0] - BODY + EDGE && x < rect[2] + BODY - EDGE && z > rect[1] - BODY + EDGE && z < rect[3] + BODY - EDGE) shut[j * nx + i] = 1; }
  }
  const cell = ([x, z]) => clamp(Math.floor((z - room.z0) / STEP), 0, nz - 1) * nx + clamp(Math.floor((x - room.x0) / STEP), 0, nx - 1);
  const queue = [cell(points[0])];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head], i = at % nx, j = (at - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = i + di, v = j + dj, next = v * nx + u; if (u < 0 || v < 0 || u >= nx || v >= nz || seen[next] || shut[next]) continue; seen[next] = 1; queue.push(next); }
  }
  return points.every(point => seen[cell(point)]);
}

// The room as somewhere to put things: what is against which wall, what floor is taken, what must be kept clear.
function plannerOf(room, R) {
  const { x0, x1, z0, z1 } = room, solids = [], keep = [], spans = { N: [], S: [], E: [], W: [] }, items = [], gates = [], uses = [];
  const frames = {
    N: { along: 'x', a: x0, b: x1, at: z0, into: 1, turn: 0 }, S: { along: 'x', a: x0, b: x1, at: z1, into: -1, turn: Math.PI },
    W: { along: 'z', a: z0, b: z1, at: x0, into: 1, turn: Math.PI / 2 }, E: { along: 'z', a: z0, b: z1, at: x1, into: -1, turn: -Math.PI / 2 },
  };
  const rectOn = (key, s, w, d, off = 0) => { const f = frames[key], near = f.at + f.into * off, far = f.at + f.into * (off + d), lo = Math.min(near, far), hi = Math.max(near, far); return f.along === 'x' ? [s - w / 2, lo, s + w / 2, hi] : [lo, s - w / 2, hi, s + w / 2]; };
  const into = (key, s, far) => { const f = frames[key]; return f.along === 'x' ? [s, f.at + f.into * far] : [f.at + f.into * far, s]; };
  const within = (rect, edge = 0) => rect[0] >= x0 + edge - 1e-6 && rect[2] <= x1 - edge + 1e-6 && rect[1] >= z0 + edge - 1e-6 && rect[3] <= z1 - edge + 1e-6;
  for (const door of room.doors) {
    spans[door.wall].push({ a: door.at - door.width / 2 - .12, b: door.at + door.width / 2 + .12, y0: 0, y1: 9 });
    // Nothing stands where a door is walked through, nor where its leaf swings.
    keep.push({ rect: rectOn(door.wall, door.at, door.width + (door.leaf ? .36 : .24), door.leaf ? 1 : .8) });
    gates.push(into(door.wall, door.at, .45));
  }
  for (const pane of room.windows) spans[pane.wall].push({ a: pane.at - pane.width / 2 - .3, b: pane.at + pane.width / 2 + .3, y0: pane.sill - .04, y1: 9, pane });
  const reaches = () => walkable(room, solids.filter(solid => solid.h > .25).map(solid => solid.rect), [...gates, ...uses]);
  const windowOver = (key, s, w) => spans[key].some(span => span.pane && span.a < s + w / 2 && span.b > s - w / 2);
  const footprint = (x, z, w, d, turn) => { const c = Math.abs(Math.cos(turn)), sn = Math.abs(Math.sin(turn)), bw = w * c + d * sn, bd = w * sn + d * c; return [x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2]; };
  const record = (kind, options, size, x, z, turn, more = {}) => { const item = { kind, options, x, z, y: 0, turn, w: size.width, d: size.depth, h: size.height, top: size.top, smalls: [], ...more }; items.push(item); return item; };

  // Against a wall: the best place along any of `walls` where it fits, by `score`.
  function against({ kind, options = {}, walls = 'NSEW', score = () => 0, front = 0, sat = false, spanHeight = null, sides = [0, 0], gap = .03, more = {} }) {
    const size = furnitureSize(kind, options), w = size.width, d = size.depth, h = spanHeight ?? size.height, found = [];
    for (const key of walls) {
      const f = frames[key], lo = HAND[key] > 0 ? sides[0] : sides[1], hi = HAND[key] > 0 ? sides[1] : sides[0];
      for (let s = f.a + w / 2 + lo + .02; s <= f.b - w / 2 - hi - .02 + 1e-9; s += .05) {
        const own = rectOn(key, s, w, d), wide = rectOn(key, s + (hi - lo) / 2, w + lo + hi, d);
        // The room it needs at its sides is not taken out of a doorway.
        if (solids.some(other => hit(wide, other.rect, gap)) || keep.some(clear => hit(clear.soft ? own : wide, clear.rect))) continue;
        if (spans[key].some(span => span.a < s + w / 2 && span.b > s - w / 2 && span.y0 < h)) continue;
        const ahead = front ? rectOn(key, s, w, front, d) : null;
        // What is sat at keeps its chair out of every doorway; what is only stood at may share the floor a door opens over.
        if (ahead && (!within(ahead) || solids.some(other => hit(ahead, other.rect)) || (sat && keep.some(clear => !clear.soft && hit(ahead, clear.rect))))) continue;
        // Somewhere to stand to use it, which must be walked to: a wardrobe nobody can reach is not put there.
        const stand = front >= .45 ? into(key, s, d + Math.max(front / 2, BODY + .12)) : null;
        found.push({ key, s, own, ahead, stand, value: score(s, key, f, own) + R() * .02 });
      }
    }
    found.sort((a, b) => b.value - a.value);
    for (const pick of found) {
      solids.push({ rect: pick.own, h: size.height });
      if (pick.stand) uses.push(pick.stand);
      if (reaches()) {
        spans[pick.key].push({ a: pick.s - w / 2, b: pick.s + w / 2, y0: 0, y1: size.height });
        if (pick.ahead) keep.push({ rect: pick.ahead, soft: true });
        const [x, z] = middle(pick.own);
        return record(kind, options, size, x, z, frames[pick.key].turn, { wall: pick.key, s: pick.s, ...more });
      }
      solids.pop(); if (pick.stand) uses.pop();
    }
    return null;
  }
  // Where the plan says: the fire is where the chimney is.
  function fix(kind, options, key, s, front = 0) {
    const size = furnitureSize(kind, options), own = rectOn(key, s, size.width, size.depth), [x, z] = middle(own);
    solids.push({ rect: own, h: size.height }); spans[key].push({ a: s - size.width / 2, b: s + size.width / 2, y0: 0, y1: size.height });
    if (front) keep.push({ rect: rectOn(key, s, size.width, front, size.depth), soft: true });
    return record(kind, options, size, x, z, frames[key].turn, { wall: key, s });
  }
  // Standing free: as near `target` as it fits with `clear` round it. `foot` is what it takes up with what belongs to it (a table with its chairs).
  function free({ kind, options = {}, turn = 0, target, clear = .45, edge = .05, foot = null, round = false, far = 2.6, more = {} }) {
    const size = furnitureSize(kind, options), [fw, fd] = foot ?? [size.width, size.depth], shape = round ? [-fw / 2, -fd / 2, fw / 2, fd / 2] : footprint(0, 0, fw, fd, turn), bw = shape[2] - shape[0], bd = shape[3] - shape[1], spots = [];
    const own = round ? shape : footprint(0, 0, size.width, size.depth, turn), ow = (own[2] - own[0]) / 2, od = (own[3] - own[1]) / 2;
    for (let x = x0 + bw / 2 + edge; x <= x1 - bw / 2 - edge + 1e-9; x += .1) for (let z = z0 + bd / 2 + edge; z <= z1 - bd / 2 - edge + 1e-9; z += .1) { const away = apart([x, z], target); if (away <= far) spots.push([away, x, z]); }
    spots.sort((a, b) => a[0] - b[0]);
    for (const [, x, z] of spots) {
      // With what belongs to it, it stays out of every doorway; the strip kept clear before a cupboard may have a chair's back in it.
      const rect = [x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2], core = [x - ow, z - od, x + ow, z + od];
      if (solids.some(other => hit(rect, other.rect, clear)) || keep.some(kept => hit(kept.soft ? core : rect, kept.rect))) continue;
      solids.push({ rect: core, h: size.height });
      if (reaches()) return record(kind, options, size, x, z, turn, more);
      solids.pop();
    }
    return null;
  }
  // Beside something already placed, at a place in its own frame.
  function beside(item, kind, options, lx, lz, { turn = 0, more = {} } = {}) {
    const size = furnitureSize(kind, options), [x, z] = placeOf(item, lx, lz), rect = footprint(x, z, size.width, size.depth, item.turn + turn);
    if (!within(rect) || solids.some(other => hit(rect, other.rect, -.005)) || keep.some(kept => hit(rect, kept.rect))) return null;
    solids.push({ rect, h: size.height });
    if (!reaches()) { solids.pop(); return null; }
    // Against the same wall, it takes its share of that wall.
    if (item.wall) { const f = frames[item.wall], s = f.along === 'x' ? x : z, near = f.along === 'x' ? Math.min(Math.abs(rect[1] - f.at), Math.abs(rect[3] - f.at)) : Math.min(Math.abs(rect[0] - f.at), Math.abs(rect[2] - f.at)); if (near < .08) spans[item.wall].push({ a: s - size.width / 2, b: s + size.width / 2, y0: 0, y1: size.height }); }
    return record(kind, options, size, x, z, item.turn + turn, more);
  }
  // On a wall, `y` above the floor: a picture, a shelf, a rail. `at` fixes where; otherwise the best free stretch by `score`.
  function hang(kind, options = {}, { y = 1.3, walls = 'NSEW', score = () => 0, at = null, reach = null, more = {} } = {}) {
    const size = furnitureSize(kind, options), w = size.width, top = y + size.height, found = [];
    const taken = (key, s) => spans[key].some(span => span.a < s + w / 2 + .05 && span.b > s - w / 2 - .05 && span.y0 < top && span.y1 > y);
    if (at) found.push({ key: at.key, s: at.s, value: 0 });
    else for (const key of walls) { const f = frames[key], [a, b] = reach?.[key] ?? [f.a, f.b]; for (let s = a + w / 2 + .08; s <= b - w / 2 - .08 + 1e-9; s += .05) if (!taken(key, s)) found.push({ key, s, value: score(s, key, f) + R() * .02 }); }
    if (!found.length) return null;
    const pick = found.sort((a, b) => b.value - a.value)[0], [x, z] = into(pick.key, pick.s, size.depth / 2);
    spans[pick.key].push({ a: pick.s - w / 2, b: pick.s + w / 2, y0: y, y1: top, hung: true });
    return record(kind, options, size, x, z, frames[pick.key].turn, { y, wall: pick.key, s: pick.s, hung: true, ...more });
  }
  const over = (item, kind, options, y) => (item?.wall ? hang(kind, options, { y, walls: item.wall, score: s => -Math.abs(s - item.s), reach: { [item.wall]: [item.s - item.w / 2 - .1, item.s + item.w / 2 + .1] } }) : null);
  // A rug lies under things and stops short of the walls.
  function rug(x, z, w, d, more = {}) {
    const rect = [Math.max(x0 + .1, x - w / 2), Math.max(z0 + .1, z - d / 2), Math.min(x1 - .1, x + w / 2), Math.min(z1 - .1, z + d / 2)];
    if (rect[2] - rect[0] < .55 || rect[3] - rect[1] < .4) return null;
    const item = { kind: 'rug', x: (rect[0] + rect[2]) / 2, z: (rect[1] + rect[3]) / 2, y: 0, turn: 0, w: rect[2] - rect[0], d: rect[3] - rect[1], h: .012, smalls: [], flat: true, ...more };
    items.push(item);
    return item;
  }
  // A place that must stay walked to, whatever is put down afterwards: the side of a bed. Ignored where nobody could stand anyway.
  const stand = (item, lx, lz) => { const point = placeOf(item, lx, lz); if (point[0] < x0 + BODY || point[0] > x1 - BODY || point[1] < z0 + BODY || point[1] > z1 - BODY) return false; uses.push(point); if (reaches()) return true; uses.pop(); return false; };
  // Something set down that takes no floor of its own: a chair under its table.
  const set = (kind, options, x, z, turn, more = {}) => {
    const size = furnitureSize(kind, options), rect = footprint(x, z, size.width, size.depth, turn);
    // A chair that would stand in a doorway is not drawn up at all; one left askew may put a leg over the edge of what was kept for it.
    if (!more.inset && (!within(rect, -.02) || keep.some(kept => !kept.soft && hit(rect, kept.rect, -.08)))) return null;
    return record(kind, options, size, x, z, turn, more);
  };
  // The emptiest place: as far as can be from the walls and from everything standing.
  function roomiest() {
    let best = [(x0 + x1) / 2, (z0 + z1) / 2], most = -1;
    for (let x = x0 + .3; x <= x1 - .3; x += .2) for (let z = z0 + .3; z <= z1 - .3; z += .2) {
      let near = Math.min(x - x0, x1 - x, z - z0, z1 - z);
      for (const { rect } of solids) near = Math.min(near, Math.hypot(Math.max(rect[0] - x, 0, x - rect[2]), Math.max(rect[1] - z, 0, z - rect[3])));
      for (const { rect, soft } of keep) if (!soft && x > rect[0] && x < rect[2] && z > rect[1] && z < rect[3]) near = Math.min(near, .2);
      if (near > most) { most = near; best = [x, z]; }
    }
    return { at: best, clear: most };
  }
  return { room, items, gates, frames, against, fix, free, beside, hang, over, rug, set, stand, roomiest, windowOver, solids, keep, spans, into };
}

const corner = (s, key, f) => -Math.min(s - f.a, f.b - s);
const centred = (s, key, f) => -Math.abs(s - (f.a + f.b) / 2);
const farFromDoors = pl => (s, key, f, own) => Math.min(6, ...pl.gates.map(gate => apart(gate, middle(own))));
const nearDoors = pl => (s, key, f, own) => -Math.min(6, ...pl.gates.map(gate => apart(gate, middle(own))));
const spread = (list, R) => list.map(value => [R(), value]).sort((a, b) => a[0] - b[0]).map(([, value]) => value);

// Curtains at every window: to the floor where nothing stands under it, to the sill where something does.
function curtains(pl, room, { cloth = null, long = true } = {}) {
  for (const pane of room.windows) {
    const below = pl.items.filter(item => item.wall === pane.wall && !item.hung && Math.abs(item.s - pane.at) < item.w / 2 + pane.width / 2 + .3), under = below.length > 0;
    // They stop short of whatever stands under the window: a worktop, the back of a sofa.
    const foot = long && !under && pane.sill < 1 ? .1 : Math.min(pane.sill + .1, Math.max(.3, pane.sill - .2, ...below.map(item => item.h + .03)));
    pl.hang('curtains', { w: pane.width, head: pane.head, foot, cloth }, { at: { key: pane.wall, s: pane.at }, y: 0 });
  }
}
function pictures(pl, R, count, { y = 1.32 } = {}) {
  for (let i = 0; i < count; i++) { const w = R.range(.45, .8), h = R.range(.36, .6); pl.hang('picture', { w, h }, { y: y + R.range(-.04, .08), score: (s, key, f) => centred(s, key, f) * .3 }); }
}
// A table with the chairs that belong to it, laid for whoever sits there.
function dining(pl, R, { seats = 4, target, drink = 'cup', laid = .7, centre = ['fruit', 'jug', 'candle', 'vase', 'board'], cushions = .4, benches = false } = {}) {
  const [w, d] = { 2: [.8, .7], 4: [1.25, .8], 6: [1.7, .9] }[seats], out = .4, ends = seats > 4;
  for (const clear of [.5, .32, .16]) for (const turn of R.chance(.5) ? [0, Math.PI / 2] : [Math.PI / 2, 0]) {
    const table = pl.free({ kind: 'table', options: { w, d }, turn, target, clear, far: 30, foot: [w + (ends ? out * 2 : .1), d + out * 2], more: { group: 'dining' } });
    if (!table) continue;
    const places = [], per = seats >= 4 ? 2 : 1, index = pl.items.indexOf(table);
    for (const side of [-1, 1]) for (let i = 0; i < per; i++) places.push([per === 1 ? 0 : (i ? 1 : -1) * w * .26, side * (d / 2 + .08), side > 0 ? Math.PI : 0]);
    if (ends) for (const side of [-1, 1]) places.push([side * (w / 2 + .08), 0, side > 0 ? -Math.PI / 2 : Math.PI / 2]);
    const loose = R.int(0, places.length - 1);
    if (benches) for (const side of [-1, 1]) { const [x, z] = placeOf(table, 0, side * (d / 2 + .14)); pl.set('bench', { w: w - .1 }, x, z, table.turn, { seat: index, flat: false }); }
    places.forEach(([lx, lz, face], i) => {
      // One chair was left pushed back by whoever got up last.
      const back = i === loose ? .1 : 0, [x, z] = placeOf(table, lx + Math.sign(lx) * (lz ? 0 : back), lz + Math.sign(lz) * back);
      if (!benches) pl.set('chair', { cushion: R.chance(cushions) }, x, z, table.turn + face + (i === loose ? R.range(-.3, .3) : R.range(-.05, .05)), { seat: index });
      if (!R.chance(laid)) return;
      const inward = lz ? [lx, lz - Math.sign(lz) * .3] : [lx - Math.sign(lx) * .3, 0];
      table.smalls.push({ kind: 'plate', lx: inward[0], lz: inward[1] });
      if (R.chance(.8)) table.smalls.push({ kind: drink, lx: inward[0] + (lz ? .17 : 0) * (lz > 0 ? -1 : 1), lz: inward[1] + (lz ? -Math.sign(lz) * .08 : .17) });
    });
    table.smalls.push({ kind: R.pick(centre), lx: 0, lz: 0 });
    if (seats > 2 && R.chance(.5)) table.smalls.push({ kind: 'candle', lx: w * .2, lz: 0 });
    return table;
  }
  return null;
}
// Somewhere to eat: laid for as many as the room has floor for, for fewer where it has not. The lamp of the room hangs over it.
function eatAt(pl, R, room, seats, more = {}) {
  const table = seats.reduce((made, count) => made ?? dining(pl, R, { ...more, seats: count, target: more.target ?? pl.roomiest().at }), null);
  if (table) room.lampAt = [table.x, table.z];
  return table;
}
// Cupboards along a wall under one worktop, with the stove and the sink in them.
function kitchenRun(pl, room, R, { most = 3.4, fire = true } = {}) {
  let run = null;
  // A worktop may stand under a window whose sill is about its own height: that is where the sink goes.
  for (const long of [most, 3, 2.6, 2.2, 1.9, 1.5, 1.2, 1, .8].filter(value => value <= most)) {
    run = pl.against({ kind: 'counter', options: { w: long }, front: .85, spanHeight: .8, score: (s, key, f) => (pl.windowOver(key, s, long) ? .8 : 0) + (room.outside[key] ? .2 : 0) + corner(s, key, f) * .15, more: { group: 'kitchen' } });
    if (run) break;
  }
  if (!run) return null;
  // The window over a worktop begins above it.
  for (const pane of room.windows) if (pane.wall === run.wall && Math.abs(pane.at - run.s) < (pane.width + run.w) / 2 && pane.sill < run.top + .04 && pane.head - run.top > .7) pane.sill = run.top + .04;
  const long = run.w, f = pl.frames[run.wall], along = s => (s - run.s) * HAND[run.wall] + long / 2, panes = room.windows.filter(pane => pane.wall === run.wall).map(pane => [along(pane.at) - pane.width / 2 - .1, along(pane.at) + pane.width / 2 + .1]);
  const clearOfGlass = x => !panes.some(([a, b]) => x + .36 > a && x - .36 < b), pane = panes.find(([a, b]) => (a + b) / 2 > .4 && (a + b) / 2 < long - .4);
  // The sink under the window, where there is one; the stove where no glass is over it.
  const sink = long >= 1.2 ? clamp(pane ? (pane[0] + pane[1]) / 2 : long * (R.chance(.5) ? .3 : .7), .4, long - .4) : null;
  let hob = null;
  if (fire && long >= 1.9) hob = [.42, long - .42, long / 2].filter(x => sink === null || Math.abs(x - sink) >= .74).sort((a, b) => (clearOfGlass(b) ? 1 : 0) - (clearOfGlass(a) ? 1 : 0) || Math.abs(b - (sink ?? 0)) - Math.abs(a - (sink ?? 0)))[0] ?? null;
  run.options = { ...run.options, ...(sink !== null && { sink }), ...(hob !== null && { hob }) };
  let range = null;
  if (hob !== null) { const [x, z] = placeOf(run, hob - long / 2, 0); range = pl.set('range', { flue: room.height }, x, z, run.turn, { group: 'kitchen', inset: true, wall: run.wall, s: run.s + (hob - long / 2) * HAND[run.wall] }); }
  else if (fire) range = pl.against({ kind: 'range', options: { flue: room.height }, front: .7, score: (s, key, f2, own) => -apart(middle(own), [run.x, run.z]) * .2, more: { group: 'kitchen' } });
  if (range) { range.smalls.push({ kind: 'kettle', lx: -.17, lz: .1, turn: R.range(-.5, .5) }); if (R.chance(.7)) range.smalls.push({ kind: 'pot', lx: .17, lz: -.12 }); }
  // What is left out on the worktop, clear of the sink and the stove.
  const busy = [[sink, .42], [hob, .46]].filter(([at]) => at !== null), things = spread(['board', 'jar', 'jar', 'bowl', 'bottle', 'jug', 'cup', 'fruit', 'candle'], R);
  for (let x = .2; x < long - .15 && things.length; x += R.range(.3, .5)) if (!busy.some(([at, reach]) => Math.abs(x - at) < reach)) run.smalls.push({ kind: things.pop(), lx: x - long / 2, lz: R.range(-.12, .08) });
  // Above it, where there is wall: cupboards, or a shelf of plates, or the pans.
  const [a, b] = [run.s - long / 2, run.s + long / 2];
  for (const [kind, options, y] of spread([['wallcupboard', { w: .9 }, 1.5], ['wallshelf', { w: .9, stock: 'wares' }, 1.55], ['panrail', { w: .7 }, 1.4]], R)) pl.hang(kind, options, { y, walls: run.wall, reach: { [run.wall]: [a, b] }, score: (s, key) => (range && Math.abs(s - range.s) < .6 ? -1 : 0) });
  const [mx, mz] = placeOf(run, (sink ?? long / 2) - long / 2, .62 / 2 + .4);
  pl.rug(mx, mz, f.along === 'x' ? .9 : .5, f.along === 'x' ? .5 : .9, { tint: 'straw' });
  return run;
}
// Where coats and boots are left by the way in.
function entry(pl, room) {
  const way = room.doors.find(door => door.to === 'out');
  if (!way) return;
  const gate = pl.into(way.wall, way.at, .5);
  // Four pegs where there is wall for them, two where there is not.
  for (const w of [1.06, .62]) if (pl.against({ kind: 'coats', options: { w }, score: (s, key, f, own) => -apart(gate, middle(own)), more: { group: 'entry' } })) break;
  const [x, z] = pl.into(way.wall, way.at, .42), f = pl.frames[way.wall];
  pl.rug(x, z, f.along === 'x' ? .85 : .5, f.along === 'x' ? .5 : .85, { tint: 'straw', mat: true });
}

const RECIPES = {
  bedroom(pl, room, R, { child = false } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0, area = wide * deep, far = farFromDoors(pl), double = !child && Math.min(wide, deep) >= 2.6 && area >= 8;
    const plain = w => (s, key) => (pl.windowOver(key, s, w) ? -1.2 : 0);
    // The bed has its head to a wall: a wide one with room to get in on both sides, a narrow one in a corner.
    let bed = double ? pl.against({ kind: 'bed', options: { double: true }, sides: [.55, .55], spanHeight: .8, score: (s, key, f, own) => far(s, key, f, own) * .25 + centred(s, key, f) * .6 + plain(1.5)(s, key), more: { group: 'sleeping' } }) : null;
    bed ??= pl.against({ kind: 'bed', options: {}, sides: [0, .6], spanHeight: .8, score: (s, key, f, own) => far(s, key, f, own) * .25 + corner(s, key, f) * .5 + plain(1)(s, key), more: { group: 'sleeping' } });
    bed ??= pl.against({ kind: 'bed', options: {}, spanHeight: .8, score: (s, key, f, own) => far(s, key, f, own) * .25 + corner(s, key, f) * .5, more: { group: 'sleeping' } });
    if (bed) {
      const head = -bed.d / 2 + .2;
      // Whoever sleeps in it gets in from the side: both sides of a wide bed, the open side of a narrow one.
      for (const side of bed.options.double ? [-1, 1] : [1]) pl.stand(bed, side * (bed.w / 2 + .42), .35);
      (bed.options.double ? [-1, 1] : [1]).map(side => pl.beside(bed, 'bedside', {}, side * (bed.w / 2 + .25), head, { more: { group: 'sleeping' } })).filter(Boolean).forEach((table, i) => {
        table.smalls.push(i ? { kind: R.pick(['book', 'cup', 'candle', 'photo']), lx: 0, lz: 0 } : { kind: 'lamp', lx: 0, lz: -.05 });
        if (!i && R.chance(.6)) table.smalls.push({ kind: R.pick(['book', 'cup']), lx: .12, lz: .12 });
      });
      const [rx, rz] = placeOf(bed, 0, bed.d / 2 - .45), turned = Math.abs(Math.sin(bed.turn)) > .5;
      pl.rug(rx, rz, turned ? 1.6 : bed.w + 1.1, turned ? bed.w + 1.1 : 1.6);
      pl.over(bed, 'picture', { w: bed.options.double ? .8 : .55, h: .5 }, 1.4);
      if (!child && R.chance(.7)) pl.beside(bed, 'chest', {}, 0, bed.d / 2 + .27);
    }
    pl.against({ kind: 'wardrobe', options: { w: area < 9 || child ? .9 : 1.1 }, front: .7, score: (s, key, f) => corner(s, key, f) * .5 });
    const drawers = pl.against({ kind: 'dresser', front: .6, score: (s, key, f) => centred(s, key, f) * .2 + plain(.92)(s, key) * .3 });
    if (drawers) { drawers.smalls.push({ kind: R.pick(['vase', 'photo', 'books']), lx: -.25, lz: 0 }, { kind: R.pick(['candle', 'jar', 'photo', 'book']), lx: .22, lz: .03 }); pl.over(drawers, R.chance(.6) ? 'mirror' : 'picture', {}, 1.05); }
    if (child) {
      const desk = pl.against({ kind: 'desk', options: { w: 1.1 }, front: .7, sat: true, score: (s, key) => (pl.windowOver(key, s, 1.1) ? .6 : 0) });
      if (desk) { const [x, z] = placeOf(desk, -.15, desk.d / 2 + .12); pl.set('chair', {}, x, z, desk.turn + Math.PI + R.range(-.3, .3), { seat: pl.items.indexOf(desk) }); desk.smalls.push({ kind: 'books', lx: .3, lz: -.1 }, { kind: 'papers', lx: -.2, lz: .05 }, { kind: 'lamp', lx: -.42, lz: -.14 }); }
      pl.against({ kind: 'shelves', options: { w: .8, h: 1.25, stock: 'mixed' }, front: .5, score: corner });
    } else {
      const chair = R.chance(.6) ? pl.against({ kind: 'chair', score: corner }) : null;
      if (chair) chair.smalls.push({ kind: 'cloth', lx: 0, lz: 0, y: .45, turn: 0 });
    }
    if (R.chance(.6)) pl.against({ kind: 'basket', score: corner });
    if (area > 10) pl.against({ kind: 'plant', options: { h: R.range(.9, 1.3) }, score: corner });
    curtains(pl, room, { long: false });
    pictures(pl, R, 1);
  },
  bedroom2: (pl, room, R) => RECIPES.bedroom(pl, room, R, { child: true }),
  living(pl, room, R, { fire = null, kitchen = false, eat = false } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0, area = wide * deep;
    const hearth = fire ? pl.fix('hearth', { rise: room.height, w: 1.5 }, fire.wall, fire.at, .3) : null;
    const run = kitchen ? kitchenRun(pl, room, R, { most: 2.6, fire: !hearth || area > 16 }) : null;
    // Where the household also cooks and eats here, the table stands by the worktop, and is found its floor before the sofa takes it.
    const fed = eat && run ? eatAt(pl, R, room, [...(area > 24 ? [6] : []), 4, 2], { target: placeOf(run, 0, run.d / 2 + 1.5) }) : null;
    // Coats by the way in, once what the household cannot do without has its place.
    entry(pl, room);
    // Seating faces the fire, or the shelves of books where there is none: a sofa, a low table before it on the rug, a chair or two turned towards them.
    let focus = hearth, sofa = null;
    if (!focus) focus = pl.against({ kind: 'shelves', options: { w: 1.1 }, front: .5, score: (s, key, f) => centred(s, key, f) * .4 + (pl.windowOver(key, s, 1.1) ? -2 : 0) });
    const sofaWide = Math.min(wide, deep) < 3.4 ? 1.55 : 1.9;
    if (focus) for (const reach of [2.5, 2.1, 2.9, 1.8]) { const [x, z] = placeOf(focus, 0, focus.d / 2 + reach + .44); sofa = pl.free({ kind: 'sofa', options: { w: sofaWide }, turn: focus.turn + Math.PI, target: [x, z], clear: .08, far: .9, more: { group: 'seating' } }); if (sofa) break; }
    // Else against a wall, under a window if need be, and a shorter one where the long one finds no wall.
    for (const long of [sofaWide, 1.55, 1.3]) sofa ??= pl.against({ kind: 'sofa', options: { w: long }, front: .9, spanHeight: .7, score: (s, key, f) => centred(s, key, f) * .5 + (pl.windowOver(key, s, long) ? -.4 : 0), more: { group: 'seating' } });
    if (sofa) {
      const [tx, tz] = placeOf(sofa, 0, sofa.d / 2 + .42 + .28), low = pl.free({ kind: 'table', options: { w: 1, d: .55, h: .42 }, turn: sofa.turn, target: [tx, tz], clear: .25, far: .5, more: { group: 'seating' } });
      if (low) low.smalls.push({ kind: R.pick(['books', 'vase', 'candle']), lx: -.25, lz: 0 }, { kind: R.pick(['cup', 'book', 'bowl']), lx: .22, lz: .06 });
      const turned = Math.abs(Math.sin(sofa.turn)) > .5, [rx, rz] = placeOf(sofa, 0, sofa.d / 2 + .7);
      pl.rug(rx, rz, turned ? 2.1 : sofa.w + .9, turned ? sofa.w + .9 : 2.1, { hero: true });
      // Chairs at the ends of the low table, turned in towards it and the fire.
      for (const side of spread([-1, 1], R).slice(0, area > 14 ? 2 : 1)) { const [x, z] = placeOf(sofa, side * (sofa.w / 2 + .38), sofa.d / 2 + .9); pl.free({ kind: 'armchair', turn: sofa.turn - side * 1.15, target: [x, z], clear: .06, far: .6, round: true, foot: [1.24, 1.24], more: { group: 'seating' } }); }
      const side = pl.beside(sofa, 'table', { w: .46, d: .46, h: .56 }, (R.chance(.5) ? -1 : 1) * (sofa.w / 2 + .28), -.15, { more: { group: 'seating' } });
      if (side) side.smalls.push({ kind: 'lamp', lx: 0, lz: -.06 }, { kind: R.pick(['book', 'cup']), lx: .08, lz: .13 });
      if (sofa.wall) pl.over(sofa, 'picture', { w: 1, h: .62, hero: true }, 1.25);
    }
    if (hearth) pl.over(hearth, 'picture', { w: .7, h: .5, hero: !sofa?.wall }, 1.55);
    // A chair by the fire, where the room has no other.
    if (hearth && !pl.items.some(item => item.kind === 'armchair')) for (const side of spread([-1, 1], R)) { const [x, z] = placeOf(hearth, side * (hearth.w / 2 + .35), hearth.d / 2 + .5); if (pl.free({ kind: 'armchair', turn: hearth.turn + side * .9 + Math.PI, target: [x, z], clear: .06, far: .8, round: true, foot: [1.24, 1.24], more: { group: 'seating' } })) break; }
    // No room is left with nowhere to sit down.
    if (!sofa && !pl.items.some(item => item.kind === 'armchair')) for (const front of [.5, 0]) if (pl.against({ kind: 'armchair', front, spanHeight: .7, score: corner, more: { group: 'seating' } })) break;
    if (eat && !fed) eatAt(pl, R, room, [...(area > 20 ? [6] : []), 4, 2]);
    if (focus !== hearth || area > 15) pl.against({ kind: 'shelves', options: { w: .92 }, front: .5, score: (s, key, f) => corner(s, key, f) * .4 + (pl.windowOver(key, s, .92) ? -2 : 0) });
    // A sideboard on the longest wall left bare, with what a household keeps on one and a picture over it.
    const board = area > 13 ? pl.against({ kind: 'dresser', options: { w: 1.2 }, front: .6, score: (s, key, f) => centred(s, key, f) * .3 + (pl.windowOver(key, s, 1.2) ? -.6 : 0) }) : null;
    if (board) { board.smalls.push({ kind: R.pick(['clock', 'vase', 'books']), lx: -.3, lz: 0, turn: 0 }, { kind: R.pick(['photo', 'candle', 'bowl']), lx: .12, lz: .04, turn: 0 }, { kind: R.pick(['photo', 'jug', 'candle']), lx: .42, lz: -.04, turn: 0 }); pl.over(board, 'picture', { w: .75, h: .52 }, 1.2); }
    pl.against({ kind: 'lamp', score: (s, key, f, own) => corner(s, key, f) + (sofa ? -apart(middle(own), [sofa.x, sofa.z]) * .3 : 0) });
    pl.against({ kind: 'plant', options: { h: R.range(1, 1.5) }, score: corner });
    curtains(pl, room);
    pictures(pl, R, area > 16 ? 2 : 1);
  },
  kitchen(pl, room, R, { eat = true } = {}) {
    const area = (room.x1 - room.x0) * (room.z1 - room.z0);
    kitchenRun(pl, room, R);
    if (eat) eatAt(pl, R, room, [...(area > 15 ? [6] : []), ...(area > 8.5 ? [4] : []), 2]);
    pl.against({ kind: 'cupboard', front: .6, score: (s, key, f) => corner(s, key, f) * .3 + (pl.windowOver(key, s, 1.1) ? -2 : 0) });
    pl.against({ kind: R.pick(['bucket', 'basket', 'barrel']), score: corner });
    if (R.chance(.5)) pl.against({ kind: 'sack', score: corner });
    curtains(pl, room, { long: false });
    pictures(pl, R, 1, { y: 1.45 });
  },
  bathroom(pl, room, R) {
    const far = farFromDoors(pl), bath = [1.6, 1.4, 1.25].reduce((made, w) => made ?? pl.against({ kind: 'bath', options: { w }, front: .4, score: (s, key, f, own) => far(s, key, f, own) * .4 + corner(s, key, f) * .4 }), null);
    const stand = pl.against({ kind: 'washstand', front: .55, score: (s, key) => (pl.windowOver(key, s, .62) ? -1 : 0) });
    if (stand) { stand.smalls.push({ kind: 'cup', lx: .24, lz: -.14 }, { kind: 'jar', lx: -.24, lz: -.12 }); pl.over(stand, 'mirror', { w: .46, h: .62 }, 1.12); }
    pl.against({ kind: 'toilet', front: .5, score: (s, key, f) => corner(s, key, f) * .5 });
    pl.hang('rail', {}, { y: 0, score: (s, key, f) => centred(s, key, f) * .2 });
    pl.hang('wallshelf', { w: .6, stock: 'bottles' }, { y: 1.5 });
    if (bath) { const [x, z] = placeOf(bath, 0, bath.d / 2 + .34), turned = Math.abs(Math.sin(bath.turn)) > .5; pl.rug(x, z, turned ? .48 : .8, turned ? .8 : .48, { tint: 'linen' }); }
    const stool = R.chance(.6) ? pl.against({ kind: 'stool', score: corner }) : null;
    if (stool) stool.smalls.push({ kind: 'towel', lx: 0, lz: 0, turn: R.range(-.3, .3) });
    pl.against({ kind: 'basket', score: corner });
    curtains(pl, room, { long: false, cloth: 'linen' });
  },
  study(pl, room, R) {
    const desk = pl.against({ kind: 'desk', front: .8, sat: true, score: (s, key) => (pl.windowOver(key, s, 1.3) ? .6 : 0) });
    if (desk) { const [x, z] = placeOf(desk, -.15, desk.d / 2 + .14); pl.set('chair', { cushion: true }, x, z, desk.turn + Math.PI + R.range(-.35, .35), { seat: pl.items.indexOf(desk) }); desk.smalls.push({ kind: 'ledger', lx: -.15, lz: .05 }, { kind: 'lamp', lx: -.5, lz: -.15 }, { kind: R.pick(['books', 'cup', 'candle']), lx: .35, lz: -.08 }); }
    for (let i = 0; i < 2; i++) pl.against({ kind: 'shelves', front: .5, score: (s, key, f) => corner(s, key, f) * .3 + (pl.windowOver(key, s, .92) ? -2 : 0) });
    const chair = pl.against({ kind: 'armchair', front: .4, score: corner });
    if (chair) pl.rug(...placeOf(chair, 0, .9), 1.6, 1.2);
    pl.against({ kind: 'plant', options: { h: 1.1 }, score: corner });
    curtains(pl, room);
    pictures(pl, R, 2);
  },
  // One room to live in: the fire, the table, the bed in the far corner.
  cottage(pl, room, R, { fire = null } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0, area = wide * deep, far = farFromDoors(pl);
    const hearth = fire ? pl.fix('hearth', { rise: room.height, w: area < 15 ? 1.1 : 1.4 }, fire.wall, fire.at, .3) : null;
    // Where there is no stove the fire is cooked on: the pot and the kettle stand on its hearthstone.
    if (hearth) hearth.smalls.push({ kind: 'pot', lx: -.5, lz: .3, y: .06 }, { kind: 'kettle', lx: .42, lz: .34, y: .06 });
    const bed = pl.against({ kind: 'bed', options: { double: area > 20 }, sides: [0, .6], spanHeight: .8, score: (s, key, f, own) => far(s, key, f, own) * .4 + corner(s, key, f) * .5, more: { group: 'sleeping' } });
    if (bed) { pl.stand(bed, bed.w / 2 + .42, .35); const table = pl.beside(bed, 'bedside', {}, bed.w / 2 + .25, -bed.d / 2 + .2); if (table) table.smalls.push({ kind: 'candle', lx: 0, lz: 0 }, { kind: 'book', lx: .1, lz: .1 }); pl.beside(bed, 'chest', {}, 0, bed.d / 2 + .27); pl.rug(...placeOf(bed, bed.w / 2 + .5, .2), Math.abs(Math.sin(bed.turn)) > .5 ? 1.4 : .8, Math.abs(Math.sin(bed.turn)) > .5 ? .8 : 1.4); }
    kitchenRun(pl, room, R, { most: 2.2, fire: !hearth });
    // A hut with no floor for a table still has a stool to sit on by the fire.
    if (!eatAt(pl, R, room, [...(area > 18 ? [4] : []), 2])) pl.against({ kind: 'stool', score: (s, key, f, own) => (hearth ? -apart(middle(own), [hearth.x, hearth.z]) : corner(s, key, f)) });
    entry(pl, room);
    if (hearth) { const [x, z] = placeOf(hearth, R.chance(.5) ? -.75 : .75, hearth.d / 2 + .95); pl.free({ kind: 'armchair', turn: hearth.turn + Math.PI + R.range(-.4, .4), target: [x, z], clear: .08, far: .9, more: { group: 'seating' } }); pl.over(hearth, 'picture', { w: .6, h: .45, hero: true }, 1.55); }
    pl.against({ kind: 'wardrobe', options: { w: .9 }, front: .6, score: corner });
    pl.against({ kind: 'shelves', options: { w: .8, stock: 'mixed' }, front: .5, score: (s, key, f) => corner(s, key, f) * .4 + (pl.windowOver(key, s, .8) ? -2 : 0) });
    pl.against({ kind: R.pick(['barrel', 'basket', 'bucket']), score: corner });
    curtains(pl, room, { long: false });
    pictures(pl, R, 1);
  },
  shop(pl, room, R, { goods = 'mixed' } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0, cx = (room.x0 + room.x1) / 2, stock = () => (goods === 'mixed' ? R.pick(['wares', 'bottles', 'boxes', 'cloth', 'mixed']) : R.chance(.75) ? goods : R.pick(['boxes', 'wares']));
    // The counter stands across the far end with room to serve behind it, its face to whoever comes in.
    const bar = pl.free({ kind: 'bar', options: { w: clamp(wide - 2.3, 1.4, 2.8) }, turn: 0, target: [cx, room.z0 + 1.1 + .3], clear: .1, far: 1.6, more: { group: 'counter' } });
    if (bar) {
      bar.smalls.push({ kind: 'till', lx: bar.w / 2 - .32, lz: -.02, turn: Math.PI }, { kind: 'scales', lx: -bar.w / 2 + .34, lz: 0, turn: 0 }, { kind: goods === 'loaves' ? 'loaf' : goods === 'bottles' ? 'bottle' : 'parcel', lx: 0, lz: .05 });
      const [x, z] = placeOf(bar, R.range(-.3, .3), -bar.d / 2 - .4); pl.set('stool', { h: .62 }, x, z, 0, { seat: pl.items.indexOf(bar) });
    }
    for (let i = 0, most = Math.round((wide + deep) / 1.6); i < most; i++) pl.against({ kind: 'shelves', options: { w: 1.1, d: .36, stock: stock() }, front: .55, score: (s, key, f) => (key === 'N' ? .5 : 0) + corner(s, key, f) * .2 + (pl.windowOver(key, s, 1.1) ? -3 : 0) });
    // What is fresh today is set out by the window, beside the way in.
    const way = room.doors.find(door => door.to === 'out'), beside = way ? way.at + (way.at < cx ? 1 : -1) * Math.max(1.7, wide * .27) : cx;
    const show = pl.free({ kind: 'table', options: { w: 1.3, d: .7, h: .8 }, turn: 0, target: [beside, room.z1 - .8], clear: .2, far: 2.6, more: { group: 'display' } });
    if (show) for (const [lx, kind] of [[-.42, 'basket'], [0, goods === 'loaves' ? 'loaf' : goods === 'bottles' ? 'bottle' : 'jar'], [.2, goods === 'cloth' ? 'cloth' : 'jar'], [.44, goods === 'loaves' ? 'loaf' : 'parcel']]) show.smalls.push({ kind, lx, lz: R.range(-.12, .12) });
    for (const kind of ['barrel', 'sack', 'crate', 'sack', 'barrel']) pl.against({ kind, score: (s, key, f) => corner(s, key, f) + (key === 'S' ? .3 : 0) });
    entry(pl, room);
    curtains(pl, room, { long: false });
  },
  store(pl, room, R, { goods = 'mixed' } = {}) {
    for (let i = 0; i < 4; i++) pl.against({ kind: 'shelves', options: { w: 1.1, d: .4, pitch: .44, stock: i % 2 ? 'boxes' : goods === 'mixed' ? 'tools' : goods }, front: .5, score: (s, key, f) => corner(s, key, f) * .3 + (pl.windowOver(key, s, 1.1) ? -2 : 0) });
    for (const kind of ['crate', 'barrel', 'sack', 'crate', 'sack', 'barrel', 'crate']) { const made = pl.against({ kind, score: corner }); if (made?.kind === 'crate' && R.chance(.5)) made.smalls.push({ kind: R.pick(['parcel', 'tin', 'jar']), lx: 0, lz: 0 }); }
    pl.against({ kind: 'bucket', score: corner });
  },
  taproom(pl, room, R, { fire = null } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0, cx = (room.x0 + room.x1) / 2;
    const hearth = fire ? pl.fix('hearth', { rise: room.height, w: 1.7 }, fire.wall, fire.at, .4) : null;
    entry(pl, room);
    // The bar across the far end, bottles and a cask behind it, stools before it.
    const bar = pl.free({ kind: 'bar', options: { w: clamp(wide * .42, 1.8, 3.4) }, turn: 0, target: [cx + (hearth ? (hearth.x < cx ? 1 : -1) * wide * .12 : 0), room.z0 + 1.15 + .3], clear: .1, far: 2, more: { group: 'counter' } });
    if (bar) {
      for (let i = 0, n = Math.round(bar.w / .55); i < n; i++) if (R.chance(.6)) bar.smalls.push({ kind: R.pick(['tankard', 'tankard', 'jug', 'bottle', 'candle']), lx: -bar.w / 2 + (i + .5) * bar.w / n, lz: R.range(-.1, .12) });
      for (let i = 0, n = Math.max(2, Math.floor(bar.w / .7)); i < n; i++) { const [x, z] = placeOf(bar, -bar.w / 2 + (i + .5) * bar.w / n, bar.d / 2 + .28); pl.set('stool', { h: .7 }, x, z, R.range(0, 6), { seat: pl.items.indexOf(bar) }); }
      pl.keep.push({ rect: [bar.x - bar.w / 2 - .1, bar.z + bar.d / 2, bar.x + bar.w / 2 + .1, bar.z + bar.d / 2 + .75] });
      for (let i = 0; i < 2; i++) pl.against({ kind: 'shelves', options: { w: 1.1, d: .32, stock: 'bottles' }, walls: 'N', front: .3, score: (s, key, f, own) => -Math.abs(middle(own)[0] - bar.x) });
      pl.against({ kind: 'barrel', walls: 'N', score: (s, key, f, own) => -Math.abs(middle(own)[0] - bar.x) });
    }
    if (hearth) for (const side of [-1, 1]) { const [x, z] = placeOf(hearth, side * .85, hearth.d / 2 + 1); pl.free({ kind: 'armchair', turn: hearth.turn + Math.PI - side * .5, target: [x, z], clear: .08, far: .8, more: { group: 'seating' } }); }
    // Tables wherever the floor is open, each with its chairs, tankards and the candle that was lit at dusk.
    let lit = null;
    for (let i = 0, most = clamp(Math.round(wide * deep / 9), 2, 6); i < most; i++) {
      const spot = pl.roomiest();
      if (spot.clear < .8) break;
      const table = dining(pl, R, { seats: 4, target: spot.at, drink: 'tankard', laid: .45, centre: ['candle', 'candle', 'jug'], cushions: 0, benches: R.chance(.25) });
      if (!table) break;
      lit ??= table;
    }
    if (lit) room.lampAt = [lit.x, lit.z];
    for (const kind of ['barrel', 'barrel', 'crate']) pl.against({ kind, score: corner });
    curtains(pl, room, { long: false });
    pictures(pl, R, 2, { y: 1.4 });
  },
  office(pl, room, R) {
    const area = (room.x1 - room.x0) * (room.z1 - room.z0);
    entry(pl, room);
    for (let i = 0, most = clamp(Math.round(area / 7), 1, 5); i < most; i++) {
      const desk = pl.against({ kind: 'desk', options: { w: 1.4 }, front: .95, sat: true, sides: [.12, .12], score: (s, key, f) => (pl.windowOver(key, s, 1.4) ? .5 : 0) + (key === 'S' ? -1 : 0) + corner(s, key, f) * .1, more: { group: 'desk' } });
      if (!desk) break;
      const [x, z] = placeOf(desk, -.18, desk.d / 2 + .16); pl.set('chair', { cushion: true, cloth: null }, x, z, desk.turn + Math.PI + R.range(-.4, .4), { seat: pl.items.indexOf(desk) });
      desk.smalls.push({ kind: 'screen', lx: -.18, lz: -.12, turn: 0 }, { kind: 'papers', lx: .34, lz: .05 }, { kind: R.pick(['cup', 'cup', 'books']), lx: -.55, lz: .12 });
      if (R.chance(.5)) desk.smalls.push({ kind: 'lamp', lx: .5, lz: -.18 });
    }
    for (let i = 0; i < 2; i++) pl.against({ kind: 'cabinet', front: .6, score: corner });
    pl.against({ kind: 'shelves', options: { stock: 'mixed' }, front: .5, score: (s, key, f) => corner(s, key, f) * .3 + (pl.windowOver(key, s, .92) ? -2 : 0) });
    pl.hang('board', { w: 1.4 }, { y: 1.05, score: centred });
    pl.against({ kind: 'plant', options: { h: 1.4 }, score: corner });
    pictures(pl, R, 1);
  },
  meeting(pl, room, R) {
    const table = dining(pl, R, { seats: 6, target: [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2], drink: 'cup', laid: .5, centre: ['papers', 'jug'], cushions: 1 });
    if (table) for (const small of table.smalls) if (small.kind === 'plate') small.kind = 'papers';
    pl.hang('board', { w: 1.6 }, { y: 1.05, score: centred });
    pl.against({ kind: 'plant', options: { h: 1.3 }, score: corner });
    pl.against({ kind: 'cabinet', front: .5, score: corner });
    pictures(pl, R, 1);
  },
  workshop(pl, room, R, { forge = null } = {}) {
    const wide = room.x1 - room.x0, deep = room.z1 - room.z0;
    const fire = forge ? pl.fix('forge', { rise: room.height }, forge.wall, forge.at, .9) : null;
    if (fire) {
      const [x, z] = placeOf(fire, R.range(-.2, .2), fire.d / 2 + 1.15); pl.free({ kind: 'anvil', turn: fire.turn + Math.PI / 2, target: [x, z], clear: .3, far: .8, more: { group: 'forge' } });
      pl.beside(fire, 'bucket', {}, fire.w / 2 + .25, fire.d / 2 - .2); pl.beside(fire, 'sack', {}, -fire.w / 2 - .32, fire.d / 2 - .3);
    }
    // The bench under the window for the light, its tools on the wall above or beside it.
    for (let i = 0, most = wide * deep > 22 ? 2 : 1; i < most; i++) {
      const bench = pl.against({ kind: 'workbench', options: { w: i ? 1.6 : clamp(Math.max(wide, deep) * .45, 1.6, 2.4) }, front: .9, sat: true, score: (s, key, f) => (pl.windowOver(key, s, 1.9) ? .6 : 0) + centred(s, key, f) * .1, more: { group: 'bench' } });
      if (!bench) break;
      for (const [lx, kind] of spread([[-.6, 'plane'], [-.2, 'hammer'], [.15, 'saw'], [.4, 'tin'], [-.4, 'tin']], R).slice(0, 4)) bench.smalls.push({ kind, lx: lx * bench.w / 1.9, lz: R.range(-.15, .15) });
      pl.over(bench, 'toolboard', { w: Math.min(1.4, bench.w - .2) }, 1.15) ?? pl.hang('toolboard', { w: 1.2 }, { y: 1.15, score: (s, key, f) => -Math.abs(s - bench.s) * .1 });
      const [x, z] = placeOf(bench, R.range(-.4, .4), bench.d / 2 + .3); pl.set('stool', { h: .6 }, x, z, R.range(0, 6), { seat: pl.items.indexOf(bench) });
    }
    for (let i = 0; i < 2; i++) pl.against({ kind: 'shelves', options: { w: 1.1, d: .4, pitch: .42, stock: 'tools' }, front: .5, score: (s, key, f) => corner(s, key, f) * .3 + (pl.windowOver(key, s, 1.1) ? -2 : 0) });
    pl.against({ kind: 'lumber', score: (s, key, f) => centred(s, key, f) * .2 });
    for (const kind of ['barrel', 'crate', 'crate', 'bucket']) pl.against({ kind, score: corner });
    if (!fire) { const spot = pl.roomiest(); if (spot.clear > 1.2) { const table = pl.free({ kind: 'table', options: { w: 1.4, d: .8, h: .82 }, turn: R.chance(.5) ? 0 : Math.PI / 2, target: spot.at, clear: .6, more: { group: 'bench' } }); if (table) table.smalls.push({ kind: 'saw', lx: -.3, lz: 0 }, { kind: 'plane', lx: .3, lz: .1 }); } }
  },
};
/** The rooms there are ways to furnish. */
export const ROOM_KINDS = Object.freeze(Object.keys(RECIPES));

/**
 * What stands in one room, as plain data: [{ kind, options, x, z, y, turn, w,
 * d, h, wall, group, seat, smalls }] in the plan's own coordinates, `turn`
 * about the vertical with the piece's front along +Z at 0, `y` above the
 * floor. A rug is `flat`, a picture `hung`; a chair's `seat` is the index of
 * the table it is drawn up to. `features` is what the building decided for
 * the room: { fire, forge, kitchen, eat, goods }.
 */
export function furnishRoom(room, { seed = 1, features = {} } = {}) {
  const recipe = RECIPES[room.kind] ?? RECIPES.living, R = randomOf(`${seed}/${room.name ?? room.kind}`), pl = plannerOf(room, R);
  recipe(pl, room, R, features);
  return pl.items;
}

// Where the lamps of a room hang: over its table or its middle, and in a long room one for every stretch of it.
function lampsOf(room) {
  const wide = room.x1 - room.x0, deep = room.z1 - room.z0, count = Math.max(1, Math.round(Math.max(wide, deep) / 4.4));
  if (count === 1) return [room.lampAt ?? [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2]];
  return Array.from({ length: count }, (_, i) => (wide >= deep ? [room.x0 + (i + .5) * wide / count, (room.z0 + room.z1) / 2] : [(room.x0 + room.x1) / 2, room.z0 + (i + .5) * deep / count]));
}

/** Everything standing in a planned building: `plan.rooms`, each with its `items` and where its `lamps` hang. */
export function furnishPlan(plan) {
  const has = kind => plan.rooms.some(room => room.kind === kind);
  // The room people sit in is furnished last: where the kitchen had no floor for a table, the household eats there.
  for (const room of [...plan.rooms].sort((a, b) => (a.kind === 'living') - (b.kind === 'living'))) {
    const dines = plan.rooms.some(other => other.items?.some(item => item.group === 'dining' && other.items.some(seat => seat.seat === other.items.indexOf(item))));
    const features = { goods: plan.goods, fire: plan.hearth?.room === room.index ? plan.hearth : null, forge: plan.forge?.room === room.index ? plan.forge : null, kitchen: !has('kitchen'), eat: room.kind === 'living' ? !has('kitchen') || !dines || (room.x1 - room.x0) * (room.z1 - room.z0) > 26 : true };
    room.items = furnishRoom(room, { seed: plan.seed, features });
    room.lamps = lampsOf(room);
  }
  return plan;
}

// ── Drawing ──────────────────────────────────────────────────────────────────

// A rug is of the household's second colour, faded: it sets off the sofa that stands on it.
const rugOf = c => mixed(c.accent, c.linen, .42);
function drawRug(pen, item, c, hero) {
  const { w, d } = item, tint = item.tint ? c[item.tint] : rugOf(c), edge = item.mat ? toned(tint, .8) : toned(mixed(c.cloth, c.dark, .45), .9);
  for (const side of [-1, 1]) { pen.box('cloth', w, .012, .09, 0, 0, side * (d / 2 - .045), edge); pen.box('cloth', .09, .012, d - .18, side * (w / 2 - .045), 0, 0, edge); }
  if (!item.mat && !item.tint) for (const side of [-1, 1]) (w >= d ? pen.box('cloth', .05, .006, d, side * (w / 2 + .025), 0, 0, c.linen) : pen.box('cloth', w, .006, .05, 0, 0, side * (d / 2 + .025), c.linen));
  if (hero) return;
  pen.box('cloth', w - .18, .011, d - .18, 0, 0, 0, tint);
  if (!item.mat && w > 1 && d > .8) pen.box('cloth', w - .6, .0125, d - .6, 0, 0, 0, mixed(tint, c.linen, .35));
}

// What stands in a room, drawn into the pen with the floor at `floor`. Returns the panels left plain for a painter: [{ name, size, at, turn, colour }].
function drawItems(pen, items, c, R, floor = 0) {
  const painted = [];
  items.forEach((item, index) => {
    const from = pen.mark, chance = R.fork(`${index}:${item.kind}`);
    if (item.kind === 'rug') { drawRug(pen, item, c, !!item.hero); if (item.hero) painted.push({ name: 'rug', size: [item.w - .18, .011, item.d - .18], at: [item.x, floor + .0055, item.z], turn: 0, colour: rugOf(c) }); }
    else {
      const options = { ...item.options, ...(item.options?.cloth && typeof item.options.cloth === 'string' && { cloth: c[item.options.cloth] }) };
      if (item.kind === 'picture' && item.options?.hero) {
        // The one picture a household hung where it would be seen is left for the painter: a frame, and a plain canvas in it.
        const f = .04; for (const side of [-1, 1]) { pen.box('wood', f, item.h, .03, side * (item.w / 2 - f / 2), 0, -.005, c.dark); pen.box('wood', item.w - f * 2, f, .03, 0, side > 0 ? item.h - f : 0, -.005, c.dark); }
        const [x, z] = placeOf(item, 0, .004);
        // Until it is painted it is an old picture gone dark with smoke.
        painted.push({ name: 'painting', size: [item.w - f * 2, item.h - f * 2, .008], at: [x, floor + item.y + item.h / 2, z], turn: item.turn, colour: mixed(toned(c.leaf, .5), c.dark, .55) });
      } else drawFurniture(pen, item.kind, options, c, chance);
      for (const small of item.smalls) setSmall(pen, small.kind, small.lx, small.y ?? item.top ?? 0, small.lz, c, chance, { turn: small.turn ?? null });
    }
    pen.move(from, item.x, floor + item.y, item.z, item.turn);
  });
  return painted;
}

// A wall from `from` to `to` with its openings left out of it: the piers between them, what is under each sill and over each head.
function wallRun(pen, slot, along, at, from, to, y0, y1, thick, openings, colour) {
  const piece = (a, b, low, high) => { if (b - a < .004 || high - low < .004) return; if (along === 'x') pen.box(slot, b - a, high - low, thick, (a + b) / 2, low, at, colour); else pen.box(slot, thick, high - low, b - a, at, low, (a + b) / 2, colour); };
  let cursor = from;
  for (const cut of [...openings].sort((a, b) => a.at - b.at)) {
    const a = Math.max(from, cut.at - cut.width / 2), b = Math.min(to, cut.at + cut.width / 2);
    if (b <= a) continue;
    piece(cursor, a, y0, y1);
    if (cut.sill > 0) piece(a, b, y0, FLOOR + cut.sill);
    piece(a, b, FLOOR + cut.head, y1);
    cursor = b;
  }
  piece(cursor, to, y0, y1);
}

// A doorway in its own frame: the opening about the origin, the wall `thick` along z, the room the door opens into towards +Z.
function doorway(pen, c, R, { width, head, thick, leaf = false, outer = false, colour }) {
  const trim = outer ? toned(c.wood, .8) : colour, lining = .03;
  for (const side of [-1, 1]) {
    pen.box('wood', lining, head, thick + .02, side * (width / 2 - lining / 2), 0, 0, trim);
    for (const face of [-1, 1]) pen.box('wood', .075, head + .06, .018, side * (width / 2 + .02), 0, face * (thick / 2 + .008), toned(trim, face > 0 ? 1 : .96));
  }
  pen.box('wood', width, lining, thick + .02, 0, head - lining, 0, trim);
  for (const face of [-1, 1]) pen.box('wood', width + .19, .085, .02, 0, head + .02, face * (thick / 2 + .009), trim);
  if (!leaf) return;
  // The leaf, left open: hung on one jamb and swung back into the room.
  const hinge = R.chance(.5) ? -1 : 1, wide = width - lining * 2 - .01, tall = head - lining - .01, from = pen.mark, to = -hinge;
  if (outer) {
    const planks = Math.max(4, Math.round(wide / .16)), each = wide / planks;
    for (let i = 0; i < planks; i++) pen.box('wood', each - .006, tall, .036, to * (i + .5) * each, 0, 0, toned(c.wood, .78 + R() * .2));
    for (const y of [.25, tall - .35]) pen.box('wood', wide - .06, .12, .022, to * wide / 2, y, .028, toned(c.wood, .68));
    pen.box('metal', .03, .16, .03, to * (wide - .09), tall * .47, .03, c.iron); pen.box('metal', .03, .16, .03, to * (wide - .09), tall * .47, -.03, c.iron);
  } else {
    pen.box('wood', wide, tall, .034, to * wide / 2, 0, 0, colour);
    for (const [y0, y1] of [[.14, tall * .46], [tall * .46 + .1, tall - .14]]) for (const face of [-1, 1]) pen.box('wood', wide - .2, y1 - y0, .006, to * wide / 2, y0, face * .018, toned(colour, .9));
    for (const face of [-1, 1]) pen.ball('metal', .024, to * (wide - .07), tall * .47, face * .045, c.brass, [1, 1, 1], [8, 6]);
  }
  pen.move(from, hinge * (width / 2 - lining), .005, thick / 2 + .02, hinge * R.range(1.6, 1.76));
}

const SHELLS = { house: ['plaster', 'plaster', 'brick', 'stone'], cottage: ['plaster', 'stone', 'stone'], shop: ['brick', 'plaster'], tavern: ['plaster', 'stone'], office: ['brick', 'plaster'], workshop: ['brick', 'stone'], smithy: ['stone'] };
const ROOFS = { house: ['tiles', 'slate'], cottage: ['thatch', 'tiles'], shop: ['tiles', 'slate'], tavern: ['tiles', 'thatch'], office: ['slate'], workshop: ['slate', 'tiles'], smithy: ['slate', 'tiles'] };
const RENDERS = [0xe7dfcb, 0xd8cab0, 0xe5d2b2, 0xcec8b9, 0xe0c5a6, 0xd7dccd];

/** How a building is built outside: `wall` is plaster, brick or stone, `roof` tiles, slate or thatch. */
export function homeStyle(plan, { wall = null, roof = null, color = null } = {}) {
  const R = randomOf(`${plan.seed}/style`), walls = ['plaster', 'brick', 'stone'].includes(wall) ? wall : R.pick(SHELLS[plan.kind]), over = ['tiles', 'slate', 'thatch'].includes(roof) ? roof : R.pick(ROOFS[plan.kind]);
  return { wall: walls, roof: over, render: walls === 'plaster' ? rgb(color ?? R.pick(RENDERS)) : [1, 1, 1], pitch: over === 'thatch' ? .84 : .66 };
}

// The building itself: its walls with their openings, floor, ceiling, doors and windows into `pen`, and its roof into `roofPen` with the ridge along x.
function drawShell(pen, roofPen, plan, c, style, R) {
  const { width: W, depth: D, height: H, rooms } = plan, iw = W - WALL * 2, id = D - WALL * 2, top = FLOOR + H, shell = `shell:${style.wall}`, skin = c.wall, plain = [1, 1, 1];
  // Footing, floor and ceiling.
  pen.box('stone', W + .1, PLINTH + .3, D + .1, 0, -.3, 0, toned(plain, .86));
  pen.box('floor', iw + SKIN, FLOOR - PLINTH + .04, id + SKIN, 0, PLINTH - .04, 0, c.floor);
  pen.box('plaster', iw + SKIN, .1, id + SKIN, 0, top, 0, toned(skin, 1.04));
  // Beams under the ceiling, across the shorter way.
  const across = iw <= id, span = across ? id : iw, beams = Math.max(1, Math.round(span / 1.5));
  for (let i = 0; i < beams; i++) { const at = -span / 2 + (i + .5) * span / beams; if (across) pen.box('wood', iw, .13, .11, 0, top - .13, at, c.dark); else pen.box('wood', .11, .13, id, at, top - .13, 0, c.dark); }
  // Outside walls: a leaf of what the house is built of, lined with plaster.
  const roofLine = top + .1;
  for (const side of [-1, 1]) {
    const ns = plan.exterior[side < 0 ? 'N' : 'S'], ew = plan.exterior[side < 0 ? 'W' : 'E'];
    wallRun(pen, shell, 'x', side * (D / 2 - LEAF / 2), -W / 2, W / 2, PLINTH, roofLine, LEAF, ns, style.render);
    wallRun(pen, 'plaster', 'x', side * (id / 2 + SKIN / 2), -iw / 2 - SKIN, iw / 2 + SKIN, FLOOR, top, SKIN, ns, skin);
    wallRun(pen, shell, 'z', side * (W / 2 - LEAF / 2), -D / 2 + LEAF, D / 2 - LEAF, PLINTH, roofLine, LEAF, ew, style.render);
    wallRun(pen, 'plaster', 'z', side * (iw / 2 + SKIN / 2), -id / 2, id / 2, FLOOR, top, SKIN, ew, skin);
  }
  for (const run of plan.partitions) wallRun(pen, 'plaster', run.along, run.at, run.from, run.to, FLOOR, top, PARTITION, run.openings, skin);
  // A skirting board round every room.
  for (const room of rooms) for (const [key, along, at, a, b] of [['N', 'x', room.z0, room.x0, room.x1], ['S', 'x', room.z1, room.x0, room.x1], ['W', 'z', room.x0, room.z0, room.z1], ['E', 'z', room.x1, room.z0, room.z1]])
    wallRun(pen, 'wood', along, at + (key === 'N' || key === 'W' ? .008 : -.008), a, b, FLOOR, FLOOR + .09, .016, room.doors.filter(door => door.wall === key).map(door => ({ at: door.at, width: door.width + .16, sill: 0, head: 9 })), toned(c.wood, .82));
  // Doors between rooms.
  const turnOf = { N: 0, S: Math.PI, W: Math.PI / 2, E: -Math.PI / 2 };
  for (const run of plan.partitions) for (const way of run.openings) {
    const from = pen.mark;
    doorway(pen, c, R, { width: way.width, head: way.head, thick: PARTITION, leaf: way.leaf !== null, colour: mixed(c.paint, c.linen, .5) });
    pen.move(from, run.along === 'x' ? way.at : run.at, FLOOR, run.along === 'x' ? run.at : way.at, turnOf[way.into]);
  }
  // The way in: its door left open, a step up to it.
  const way = plan.exterior.S.find(cut => cut.door), from = pen.mark;
  doorway(pen, c, R, { width: way.width, head: way.head, thick: WALL, leaf: true, outer: true });
  pen.move(from, way.at, FLOOR, D / 2 - WALL / 2, Math.PI);
  pen.box('stone', way.width + .1, FLOOR - PLINTH + .01, WALL + .06, way.at, PLINTH, D / 2 - WALL / 2 + .03, toned(plain, .8));
  pen.box('stone', way.width + .5, .075, .5, way.at, 0, D / 2 + .25, toned(plain, .84));
  // Windows: casing and sash outside, a board inside with something left on it.
  for (const key of ['N', 'S', 'W', 'E']) for (const cut of plan.exterior[key]) {
    if (cut.door) continue;
    const tall = cut.head - cut.sill, parts = windowParts({ width: cut.width, height: tall, scale: 1, seed: cut.at * 7.3 + tall }), out = key === 'N' || key === 'W' ? -1 : 1, onX = key === 'N' || key === 'S';
    const turn = key === 'S' ? 0 : key === 'N' ? Math.PI : key === 'E' ? Math.PI / 2 : -Math.PI / 2, face = (onX ? D : W) / 2, y = FLOOR + cut.sill + tall / 2;
    const place = new THREE.Matrix4().makeTranslation(onX ? cut.at : out * face, y, onX ? out * face : cut.at).multiply(new THREE.Matrix4().makeRotationY(turn));
    const tones = parts.frame.attributes.color, joinery = toned(c.wood, .9);
    for (let i = 0; i < tones.count; i++) tones.setXYZ(i, tones.getX(i) * joinery[0], tones.getY(i) * joinery[1], tones.getZ(i) * joinery[2]);
    pen.parts.push({ slot: 'wood', geometry: parts.frame.applyMatrix4(place) });
    pen.add('glass', parts.glass.applyMatrix4(place), plain);
    parts.cloth?.dispose();
    const board = pen.mark, deep = WALL + .05;
    pen.box('wood', cut.width - .02, .03, deep, 0, -.03, 0, toned(c.wood, .95));
    if (R.chance(.55)) { if (R.chance(.45)) { const pot = pen.mark; drawFurniture(pen, 'plant', { h: R.range(.25, .4) }, c, R.fork(`sill${cut.at}`)); pen.move(pot, R.range(-.2, .2) * cut.width, 0, 0, R.range(0, 6)); } else setSmall(pen, R.pick(['vase', 'candle', 'books', 'jar', 'jug']), R.range(-.25, .25) * cut.width, 0, .02, c, R); }
    pen.move(board, onX ? cut.at : out * (face - deep / 2 - .02), FLOOR + cut.sill, onX ? out * (face - deep / 2 - .02) : cut.at, turn + Math.PI);
  }
  // Flowers under the windows of the front, where someone waters them.
  for (const cut of plan.exterior.S) if (!cut.door && cut.sill <= 1.1 && R.chance(.7)) {
    const box = pen.mark, wide = cut.width + .1;
    pen.box('wood', wide, .16, .2, 0, 0, 0, toned(c.wood, .7)); pen.box('cloth', wide - .04, .03, .16, 0, .14, 0, rgb(0x2a2118));
    for (let i = 0, n = Math.round(wide / .11); i < n; i++) { const x = -wide / 2 + (i + .5) * wide / n; pen.ball('cloth', R.range(.05, .08), x, .2 + R.range(0, .05), R.range(-.04, .05), toned(c.leaf, R.range(.8, 1.2)), [1, .8, 1], [7, 5]); if (i % 2) pen.ball('cloth', .035, x + R.range(-.03, .03), .27 + R.range(0, .05), R.range(0, .07), R.pick([c.accent, rgb(0xe8dcc0), rgb(0xc94f6a), rgb(0xd9a441)]), [1, .8, 1], [7, 5]); }
    pen.move(box, cut.at, FLOOR + cut.sill - .3, D / 2 + .15, 0);
  }
  // The roof: two slopes over the shorter way, gables at the ends, boards along its verges, and a chimney over the fire.
  const alongX = W >= D, long = alongX ? W : D, short = alongX ? D : W, lap = .38, verge = .32, rise = Math.tan(style.pitch), half = short / 2 + lap, rafter = half / Math.cos(style.pitch), thick = style.roof === 'thatch' ? .26 : .12, ridge = roofLine + short / 2 * rise;
  for (const side of [-1, 1]) {
    roofPen.add('roof', new THREE.BoxGeometry(long + verge * 2, thick, rafter).rotateX(side * style.pitch).translate(0, roofLine + (short / 2 - half / 2) * rise + thick / 2 / Math.cos(style.pitch), side * half / 2), plain);
    for (const end of [-1, 1]) roofPen.add('wood', new THREE.BoxGeometry(.035, .17, rafter + .04).rotateX(side * style.pitch).translate(end * (long / 2 + verge + .018), roofLine + (short / 2 - half / 2) * rise - .01, side * half / 2), toned(c.wood, .7));
    roofPen.add('wood', new THREE.BoxGeometry(long + verge * 2, .14, .03).translate(0, roofLine - lap * rise - .02, side * (half + .01)), toned(c.wood, .7));
    const gable = new THREE.Shape([new THREE.Vector2(-short / 2, 0), new THREE.Vector2(short / 2, 0), new THREE.Vector2(0, short / 2 * rise)]);
    roofPen.add(shell, new THREE.ExtrudeGeometry(gable, { depth: LEAF, bevelEnabled: false }).rotateY(Math.PI / 2).translate(side * long / 2 - (side > 0 ? LEAF : 0), roofLine, 0), style.render);
  }
  roofPen.add('roof', new THREE.CylinderGeometry(.09, .09, long + verge * 2, 8).rotateZ(Math.PI / 2).translate(0, ridge + thick / Math.cos(style.pitch) - .02, 0), toned(plain, .85));
  const stacks = [plan.hearth, plan.forge].filter(Boolean);
  for (const fire of stacks) {
    // Where the fire stands against its wall, as the roof sees it (the roof is drawn with its ridge along x).
    const inside = fire.wall === 'W' ? [-iw / 2 + .23, fire.at] : fire.wall === 'E' ? [iw / 2 - .23, fire.at] : fire.wall === 'N' ? [fire.at, -id / 2 + .23] : [fire.at, id / 2 - .23];
    const [x, z] = alongX ? inside : [inside[1], -inside[0]], under = roofLine + Math.max(0, short / 2 - Math.abs(z)) * rise, tall = Math.max(1.1, ridge + .55 - under);
    roofPen.add('stone', new THREE.BoxGeometry(.62, tall + .5, .62).translate(x, under - .5 + (tall + .5) / 2, z), plain);
    roofPen.add('stone', new THREE.BoxGeometry(.74, .08, .74).translate(x, under + tall, z), toned(plain, .8));
    roofPen.add('hard', new THREE.CylinderGeometry(.1, .13, .3, 10).translate(x, under + tall + .23, z), c.clay);
  }
  return { alongX, ridge, roofLine };
}

// What stops someone walking through a planned building, as boxes [x0, y0, z0, x1, y1, z1] about its middle: each stretch of wall
// between its doorways, and what stands on its floor. A chair drawn up to a table is pushed aside by whoever passes.
function solidsOf(plan, scale = 1) {
  const { width: W, depth: D, height: H } = plan, top = FLOOR + H, boxes = [];
  const wall = (along, at, thick, from, to, gaps) => {
    const piece = (a, b) => { if (b - a > .02) boxes.push(along === 'x' ? [a, 0, at - thick / 2, b, top, at + thick / 2] : [at - thick / 2, 0, a, at + thick / 2, top, b]); };
    let cursor = from;
    for (const gap of [...gaps].sort((a, b) => a.at - b.at)) { piece(cursor, gap.at - gap.width / 2); cursor = gap.at + gap.width / 2; }
    piece(cursor, to);
  };
  const ways = key => plan.exterior[key].filter(cut => cut.door);
  wall('x', -D / 2 + WALL / 2, WALL, -W / 2, W / 2, ways('N')); wall('x', D / 2 - WALL / 2, WALL, -W / 2, W / 2, ways('S'));
  wall('z', -W / 2 + WALL / 2, WALL, -D / 2 + WALL, D / 2 - WALL, ways('W')); wall('z', W / 2 - WALL / 2, WALL, -D / 2 + WALL, D / 2 - WALL, ways('E'));
  for (const run of plan.partitions) wall(run.along, run.at, PARTITION, run.from, run.to, run.openings);
  for (const room of plan.rooms) for (const item of room.items) {
    if (item.flat || item.hung || item.seat !== undefined || item.h < .3) continue;
    const c = Math.abs(Math.cos(item.turn)), s = Math.abs(Math.sin(item.turn)), bw = (item.w * c + item.d * s) / 2, bd = (item.w * s + item.d * c) / 2;
    boxes.push([item.x - bw, FLOOR, item.z - bd, item.x + bw, FLOOR + item.h, item.z + bd]);
  }
  return boxes.map(box => box.map(value => Math.round(value * scale * 1000) / 1000));
}

// ── The maker ────────────────────────────────────────────────────────────────

/** How much of the light in a room its walls and floor give back, as a share of full white. */
export const BOUNCE = .05;
// What each kind of stuff is. `scan` is the photograph it takes when one is at hand, `lift` how much that darkens it (made up for in its colour);
// `tone` marks stuff drawn in greys, whose colour is its material's until the photograph brings its own (`tint` is how much of it stays).
const STUFF = {
  wood: { roughness: .6, scan: JOINERY_WOOD, lift: 1.7 }, cloth: { roughness: .95, scan: 'rough_linen', lift: 1.25 },
  // The walls and floor of a room give back a little of the light that falls in it: no lamp reaches a far corner, and no lived-in corner is black.
  plaster: { roughness: .93, scan: 'white_stucco', lift: 1.1, emissive: 0xe8dcc8, emissiveIntensity: BOUNCE, bounce: true }, floor: { roughness: .68, scan: 'hinoki_planks', lift: 1.5, emissive: 0x8a6a48, emissiveIntensity: BOUNCE, bounce: true },
  hard: { roughness: .3 }, metal: { roughness: .42, metalness: .85 },
  glow: { roughness: .7, emissive: 0xffd6a0, emissiveIntensity: 1.5 }, fire: { roughness: .8, emissive: 0xff6a1a, emissiveIntensity: 3 },
  stone: { roughness: .92, tone: 0x8f8a80, scan: 'stacked_stone_wall' },
  'shell:plaster': { roughness: .94, scan: 'white_stucco', lift: 1.1 }, 'shell:brick': { roughness: .9, tone: 0x9a5a44, scan: 'red_brick', tint: .3 }, 'shell:stone': { roughness: .92, tone: 0x9a968c, scan: 'stacked_stone_wall', lift: 1.25 },
  'roof:tiles': { roughness: .85, tone: 0x9a4a36, scan: 'roof_tiles', tint: .55 }, 'roof:slate': { roughness: .8, tone: 0x4a4f58, scan: 'grey_roof_01', tint: .3 }, 'roof:thatch': { roughness: 1, tone: 0xa8925a, scan: 'riet_01', tint: .2 },
};
const MESH_NAMES = { hard: 'ware', glow: 'lit', fire: 'embers' };

/**
 * Builds homes, rooms and furniture for one scene. Everything shares one
 * material for each kind of stuff, whatever its colour, so a street of homes
 * is drawn with the shaders of one. `scanned(id, options)` resolves a bundled
 * scan: things are made at once in plain colours and take the photograph when
 * it arrives (`settled()` resolves when they have). `lamp` is the scene's
 * fitter (gen3d/lamps.js): with it every room has a made pendant; without,
 * a shade that glows and, for the rooms people sit in, a light of its own.
 */
export function homeMaker({ scanned = null, lamp = null } = {}) {
  const materials = new Map(), waiting = [];
  const stuff = slot => {
    if (materials.has(slot)) return materials.get(slot);
    const spec = STUFF[slot] ?? STUFF.hard;
    const material = slot === 'glass'
      ? new THREE.MeshPhysicalMaterial({ color: 0xdfe9ee, roughness: .05, metalness: 0, transparent: true, opacity: .2, depthWrite: false, envMapIntensity: 1.3 })
      : new THREE.MeshStandardMaterial({ color: spec.tone ?? 0xffffff, roughness: spec.roughness ?? .6, metalness: spec.metalness ?? 0, vertexColors: true, ...(spec.emissive && { emissive: spec.emissive, emissiveIntensity: spec.emissiveIntensity }) });
    material.name = `home_${slot.replace(':', '_')}`;
    if (slot === 'glow' || slot === 'fire' || slot === 'glass') material.userData.wet = false;
    materials.set(slot, material);
    if (spec.scan && typeof scanned === 'function') waiting.push(Promise.resolve().then(() => scanned(spec.scan, { vertexColors: true })).then(scan => {
      if (!scan?.map) return;
      // The photograph brings the grain, or the whole colour of what is drawn in greys; what a part is painted stays in its vertices.
      // What is drawn in greys keeps a little of the hue it stood for: fired tiles stay red under their photograph.
      const hue = new THREE.Color(spec.tone ?? 0xffffff), peak = Math.max(hue.r, hue.g, hue.b, 1e-3);
      material.color.setScalar(1).lerp(hue.multiplyScalar(1 / peak), spec.tint ?? 0).multiplyScalar(spec.lift ?? 1);
      Object.assign(material, { map: scan.map, normalMap: scan.normalMap ?? null, roughnessMap: scan.roughnessMap ?? null, roughness: scan.roughnessMap ? 1 : material.roughness });
      if (spec.bounce) { material.emissiveMap = scan.map; material.emissive.setScalar(1); }
      if (scan.normalScale) material.normalScale.copy(scan.normalScale);
      material.needsUpdate = true;
    }).catch(() => {}));
    return material;
  };
  const meshes = (group, merged, prefix) => {
    let triangles = 0;
    for (const [slot, geometry] of Object.entries(merged)) {
      const mesh = new THREE.Mesh(geometry, stuff(slot)), unlit = slot === 'glass' || slot === 'glow' || slot === 'fire';
      mesh.name = `${prefix}_${MESH_NAMES[slot] ?? slot.split(':')[0]}`;
      mesh.castShadow = !unlit; mesh.receiveShadow = !unlit || slot === 'glass';
      if (slot === 'glass') mesh.renderOrder = 2;
      triangles += geometry.attributes.position.count / 3;
      group.add(mesh);
    }
    return triangles;
  };
  // The panels a painter may fill: a plain rug, a plain canvas, a plain sign.
  const panels = (group, list) => {
    for (const { name, size, at, turn, colour } of list) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(colour[0], colour[1], colour[2]), roughness: .92 }));
      panel.name = name; panel.position.set(...at); panel.rotation.y = turn; panel.receiveShadow = true; panel.userData.dressedFrom = 'home';
      group.add(panel);
    }
  };
  // The lamps of each room. The first `lit` throw light, a lamp in every room before a second in any; the rest only glow.
  const light = (group, rooms, floor, lit) => {
    const pen = createPen(), c = homePalette(1), spots = [];
    [...rooms].sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0)).forEach(room => (room.lamps ?? lampsOf(room)).forEach(([x, z], i) => spots.push({ room, x, z, order: i })));
    spots.sort((a, b) => a.order - b.order).forEach(({ room, x, z, order }, i) => {
      const y = floor + room.height - .13, on = i < lit, drop = Math.min(.7, room.height - 2), name = `${room.name}_lamp${order ? `_${order + 1}` : ''}`;
      if (typeof lamp === 'function') { const fixture = lamp({ kind: 'ceiling', drop, light: on, power: 1.25, name }); fixture.position.set(x, y, z); group.add(fixture); return; }
      const from = pen.mark; drawFurniture(pen, 'pendant', { drop }, c, randomOf(i)); pen.move(from, x, y, z, 0);
      if (!on) return;
      const holder = new THREE.Group(), bulb = new THREE.PointLight(0xffe2c0, 22, 9, 2);
      holder.name = name; holder.userData.fixture = { kind: 'ceiling', on: true, lit: true };
      bulb.name = 'lamp_light'; bulb.position.set(x, y - drop - .05, z);
      holder.add(bulb); group.add(holder);
    });
    return pen.parts.length ? meshes(group, mergePen(pen.parts), 'lamps') : 0;
  };

  /**
   * A whole building, furnished: walls with real openings, a floor a step up,
   * rooms, doors left open, windows, a roof and a chimney, and everything a
   * household has in it. Options: kind (one of HOME_KINDS, or a word such as
   * 'bakery' or 'inn'), width, depth, height (of its rooms), seed, palette,
   * wall ('plaster', 'brick', 'stone'), color (of plaster), roof ('tiles',
   * 'slate', 'thatch'), hearth (false for none), lights (how many rooms throw
   * light, 6: the rest have lamps that only glow), scale (the size of a metre). Stands on y = 0 about its own
   * middle, the way in facing +Z.
   */
  function home(options = {}) {
    const plan = furnishPlan(planHome(options)), R = randomOf(`${plan.seed}/build`), c = homePalette(plan.seed, options.palette), style = homeStyle(plan, options);
    const pen = createPen(), roofPen = createPen(), group = new THREE.Group(), body = new THREE.Group(), painted = [];
    const built = drawShell(pen, roofPen, plan, c, style, R);
    for (const room of plan.rooms) painted.push(...drawItems(pen, room.items, c, R.fork(room.name), FLOOR));
    // Who trades here says so over the door.
    if (['shop', 'tavern', 'smithy', 'workshop'].includes(plan.kind)) {
      const sign = Math.min(1.8, plan.width * .22);
      pen.box('wood', sign + .1, .52, .03, plan.entry.at, FLOOR + 2.24, plan.depth / 2 + .015, toned(c.wood, .6));
      painted.push({ name: `${wordsOf(options.kind).join('_') || plan.kind}_sign`, size: [sign, .42, .02], at: [plan.entry.at, FLOOR + 2.5, plan.depth / 2 + .04], turn: 0, colour: mixed(c.linen, c.wood, .3) });
    }
    let triangles = meshes(body, mergePen(pen.parts), 'home');
    // The roof's tiles are laid with the ridge along x; a building deeper than it is wide has it turned afterwards.
    const roof = mergePen(roofPen.parts.map(part => (part.slot === 'roof' ? { ...part, slot: `roof:${style.roof}` } : part)));
    if (!built.alongX) for (const geometry of Object.values(roof)) { geometry.rotateY(Math.PI / 2); geometry.computeBoundingBox(); geometry.computeBoundingSphere(); }
    triangles += meshes(body, roof, 'roof');
    panels(body, painted);
    triangles += light(body, plan.rooms, FLOOR, Number.isFinite(options.lights) ? options.lights : 6);
    if (typeof lamp === 'function') { const lantern = lamp({ kind: 'wall', light: false, name: 'door_lamp' }); lantern.position.set(plan.entry.at + .85, FLOOR + 1.85, plan.depth / 2 + .005); body.add(lantern); }
    const scale = Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;
    body.name = 'home_body'; body.scale.setScalar(scale);
    group.add(body);
    group.name = options.name ?? plan.kind;
    // Fitted by the engine: nothing in it is a sketch to be dressed, lit or built again.
    group.userData.dressedFrom = 'home';
    group.userData.home = { kind: plan.kind, width: plan.width, depth: plan.depth, height: plan.height, floor: FLOOR, seed: plan.seed, palette: c.id, wall: style.wall, roof: style.roof, entry: plan.entry, triangles: Math.round(triangles),
      // For a game: what stops a walk (see `home.solid`), and the slab that is walked on.
      solids: solidsOf(plan, scale), ground: [-plan.width / 2, 0, -plan.depth / 2, plan.width / 2, FLOOR, plan.depth / 2].map(value => value * scale),
      rooms: plan.rooms.map(({ kind, name, x0, z0, x1, z1, doors, windows, items }) => ({ kind, name, x0, z0, x1, z1, doors, windows, items: items.map(({ kind: piece, x, z, y, turn, w, d, h, wall, group: set, seat, flat, hung }) => ({ kind: piece, x, z, y, turn, w, d, h, wall, group: set, seat, flat, hung })) })) };
    return group;
  }

  /**
   * Makes a home solid in a game: `home.solid(GAME, house)` in place of
   * GAME.solid on the whole of it, which would shut its door. Its walls stop a
   * walk and its doorways let one through, what stands in its rooms is walked
   * round, and its floor is stood on. Returns how many solids it registered,
   * each named `${id}_n`.
   */
  home.solid = (game, group, id = null) => {
    const said = group?.userData?.home;
    if (!Array.isArray(said?.solids) || typeof game?.solid !== 'function') return 0;
    group.updateWorldMatrix(true, false);
    const name = id ?? (group.name || 'home'), e = group.matrixWorld.elements, square = Math.min(Math.abs(e[0]), Math.abs(e[2])) < Math.hypot(e[0], e[2]) * .02;
    // A game stops a walk at boxes that lie along the world's axes. A home set at an angle is given in short lengths, so the box of each
    // stays close to the wall it stands for and no doorway is closed by the corners of its jambs.
    const cells = square ? said.solids : said.solids.flatMap(([x0, y0, z0, x1, y1, z1]) => {
      const nx = Math.ceil((x1 - x0) / .5), nz = Math.ceil((z1 - z0) / .5), cut = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) cut.push([x0 + (x1 - x0) * i / nx, y0, z0 + (z1 - z0) * j / nz, x0 + (x1 - x0) * (i + 1) / nx, y1, z0 + (z1 - z0) * (j + 1) / nz]);
      return cut;
    });
    cells.forEach((box, i) => game.solid(`${name}_${i}`, group, { box }));
    const inverse = new THREE.Matrix4(), point = new THREE.Vector3(), [x0, , z0, x1, high, z1] = said.ground;
    // The floor is land: stepped up onto at the door, and stood on anywhere inside.
    game.solid(`${name}_floor`, group, { box: said.ground, surface: (x, z) => {
      const m = group.matrixWorld.elements;
      point.set(x, m[13], z).applyMatrix4(inverse.copy(group.matrixWorld).invert());
      return point.x >= x0 && point.x <= x1 && point.z >= z0 && point.z <= z1 ? m[13] + high * Math.hypot(m[4], m[5], m[6]) : null;
    } });
    return cells.length + 1;
  };

  /**
   * What stands in one room, for a scene that built the room itself. Options:
   * kind (one of ROOM_KINDS), width (x) and depth (z) of the floor inside its
   * walls, height, doors and windows as [{ wall: 'N' | 'S' | 'E' | 'W', at,
   * width, sill, head }] (N is the wall at -Z, `at` runs along the wall from
   * the middle of the room), seed, palette, fire ({ wall, at } for a fireplace
   * built into the recipe), lamp (false for none). Stands on y = 0 about the
   * middle of the floor. Give every doorway: nothing is put in one.
   */
  function room(options = {}) {
    const kind = ROOM_KINDS.includes(options.kind) ? options.kind : 'living', wide = clamp(Number.isFinite(options.width) ? options.width : 4, 1.6, 20), deep = clamp(Number.isFinite(options.depth) ? options.depth : 4, 1.6, 20), high = clamp(Number.isFinite(options.height) ? options.height : 2.5, 2.1, 5);
    const seed = options.seed ?? 1, c = homePalette(seed, options.palette), walls = ['N', 'S', 'E', 'W'];
    const along = (wall, at) => clamp(Number.isFinite(at) ? at : 0, -(wall === 'N' || wall === 'S' ? wide : deep) / 2 + .3, (wall === 'N' || wall === 'S' ? wide : deep) / 2 - .3);
    const plan = { kind, name: kind, index: 0, x0: -wide / 2, x1: wide / 2, z0: -deep / 2, z1: deep / 2, height: high, outside: { N: true, S: true, E: true, W: true },
      doors: (options.doors ?? [{ wall: 'S', at: 0 }]).filter(door => walls.includes(door?.wall)).map(door => ({ wall: door.wall, at: along(door.wall, door.at), width: clamp(door.width ?? .9, .6, 3), to: 'out', leaf: false })),
      windows: (options.windows ?? []).filter(pane => walls.includes(pane?.wall)).map(pane => ({ wall: pane.wall, at: along(pane.wall, pane.at), width: clamp(pane.width ?? 1, .3, 4), sill: pane.sill ?? .9, head: pane.head ?? 2.1 })) };
    const fire = options.fire && walls.includes(options.fire.wall) ? { wall: options.fire.wall, at: along(options.fire.wall, options.fire.at), room: 0 } : null;
    plan.items = furnishRoom(plan, { seed, features: { fire: kind === 'workshop' ? null : fire, forge: kind === 'workshop' ? fire : null, kitchen: !!options.kitchen, eat: options.eat !== false, goods: options.goods ?? 'mixed' } });
    const pen = createPen(), group = new THREE.Group(), painted = drawItems(pen, plan.items, c, randomOf(`${seed}/build`), 0);
    let triangles = meshes(group, mergePen(pen.parts), kind);
    panels(group, painted);
    if (options.lamp !== false) triangles += light(group, [plan], 0, 1);
    group.name = options.name ?? `${kind}_furniture`;
    group.userData.dressedFrom = 'furniture';
    group.userData.furnished = { kind, width: wide, depth: deep, height: high, seed, palette: c.id, triangles: Math.round(triangles), doors: plan.doors, windows: plan.windows, items: plan.items.map(({ kind: piece, x, z, y, turn, w, d, h, wall, group: set, seat, flat, hung }) => ({ kind: piece, x, z, y, turn, w, d, h, wall, group: set, seat, flat, hung })) };
    return group;
  }

  /**
   * One piece of furniture as a Group: stands on its origin, its back to -Z
   * and its front to +Z, in metres. Called as furniture('bed', options) or
   * furniture({ kind: 'bed', ... }); `kind` is one of FURNITURE_KINDS and the
   * options are the piece's own (w, d, h where it has them, double for a bed,
   * stock for shelves) with seed, palette and `on`: small things set down on
   * its top as [{ kind, x, z }].
   */
  function furniture(first = 'chair', second = {}) {
    const options = (typeof first === 'string' ? second : first) ?? {}, kind = typeof first === 'string' ? first : FURNITURE_KINDS.includes(options.kind) ? options.kind : 'chair';
    const size = furnitureSize(kind, options), seed = options.seed ?? 1, c = homePalette(seed, options.palette), pen = createPen(), R = randomOf(`${seed}/${kind}`), group = new THREE.Group();
    drawFurniture(pen, kind, options, c, R);
    for (const small of Array.isArray(options.on) ? options.on : []) if (SMALL_THINGS.includes(small?.kind) && size.top !== null) setSmall(pen, small.kind, small.x ?? 0, size.top, small.z ?? 0, c, R, { turn: small.turn ?? null });
    const triangles = meshes(group, mergePen(pen.parts), kind);
    group.name = options.name ?? kind;
    group.userData.dressedFrom = 'furniture';
    group.userData.furniture = { kind, width: size.width, depth: size.depth, height: size.height, top: size.top, seed, palette: c.id, triangles: Math.round(triangles) };
    return group;
  }
  return { home, room, furniture, materials, settled: () => Promise.all(waiting) };
}

// One maker for whoever asks without a scene of their own: plain colours, no photographs.
let plainMaker = null;
const plain = () => (plainMaker ??= homeMaker());
/** A furnished building, a room's furniture or one piece, in plain materials (see `homeMaker` for each). */
export const home = options => plain().home(options);
home.solid = (game, group, id) => plain().home.solid(game, group, id);
export const furnishedRoom = options => plain().room(options);
export const furniture = (kind, options) => plain().furniture(kind, options);

// ── Houses drawn as boxes, furniture drawn as blocks ─────────────────────────

const SKETCH_SHAPES = new Set(['BoxGeometry', 'RoundedBoxGeometry', 'PlaneGeometry', 'ConeGeometry', 'CylinderGeometry', 'ExtrudeGeometry', 'SphereGeometry', 'CapsuleGeometry']);
// A name with one of these is not a building to live in, whatever else it says: a home base, a tree house, a doll's house.
const NOT_HOMES = new Set(['base', 'plate', 'planet', 'world', 'station', 'tree', 'dog', 'bird', 'doll', 'dolls', 'boat', 'play', 'card', 'cards', 'glass', 'green', 'light', 'ware', 'page', 'screen', 'button', 'icon', 'key', 'plant', 'fly']);
const PART_WORDS = new Set(['roof', 'roofs', 'door', 'doors', 'window', 'windows', 'chimney', 'step', 'steps', 'porch', 'sign', 'shutter', 'shutters', 'gable', 'eave', 'eaves', 'awning', 'toit', 'porte', 'fenetre', 'cheminee']);
const live = node => { for (let at = node; at; at = at.parent) if (!at.visible || at.userData?.retired || at.userData?.asAuthored || at.userData?.home || at.userData?.furnished || at.userData?.furniture || at.userData?.setPiece) return false; return true; };
const retire = (node, reason) => { node.visible = false; node.layers.disableAll(); node.userData.retired = reason; };
const worldBox = node => { if (!node.geometry.boundingBox) node.geometry.computeBoundingBox(); return new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld); };
const hueOf = material => (material?.color?.isColor ? material.color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace) : null);

// The solid a sketched building is: its box, upright, in metres, with which way its axes lie.
function bodyOf(mesh, scale) {
  const type = mesh.geometry?.type;
  if (type !== 'BoxGeometry' && type !== 'RoundedBoxGeometry') return null;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const extent = mesh.geometry.boundingBox.getSize(new THREE.Vector3()), axes = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(mesh.matrixWorld, i)), metres = axes.map((axis, i) => extent.getComponent(i) * axis.length() / scale);
  const up = axes.findIndex(axis => Math.abs(axis.clone().normalize().y) > .98);
  if (up < 0) return null;
  const [a, b] = [0, 1, 2].filter(i => i !== up);
  return { mesh, up, height: metres[up], sides: [{ dir: axes[a].clone().setY(0).normalize(), size: metres[a] }, { dir: axes[b].clone().setY(0).normalize(), size: metres[b] }], centre: mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld) };
}

/**
 * The buildings under `root` that were drawn as a box under a roof and named
 * for what they are (`house_2`, `bakery`, `old_inn`): one storey, of a size a
 * household fits in, standing upright, and nothing inside. Returns [{ node,
 * kind, said, body, parts, width, depth, height, front, at, turn, wall, color,
 * roof }], largest first: `parts` are the meshes of the sketch, `front` the
 * way its door faces.
 */
export function findBoxHomes(root, { scale = 1, entry = null } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [], claimed = new Set(), openings = findPastedOpenings(root, { scale }), centre = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
  const consider = (node, said) => {
    const kind = homeKind(said);
    if (!kind || !live(node) || wordsOf(said).some(word => NOT_HOMES.has(word))) return;
    const meshes = [];
    node.traverse(child => { if (child.isMesh && !child.isInstancedMesh && child.geometry?.attributes?.position && live(child)) meshes.push(child); });
    // Still a sketch: a handful of plain solids. Anything more was built with care and is left as it is.
    if (!meshes.length || meshes.length > 40 || meshes.some(mesh => !SKETCH_SHAPES.has(mesh.geometry.type))) return;
    const bodies = meshes.filter(mesh => !wordsOf(mesh.name).some(word => PART_WORDS.has(word)) || mesh === node).map(mesh => bodyOf(mesh, scale)).filter(Boolean).sort((a, b) => b.height * b.sides[0].size * b.sides[1].size - a.height * a.sides[0].size * a.sides[1].size);
    const body = bodies[0];
    if (!body || claimed.has(body.mesh)) return;
    const [one, two] = body.sides, small = Math.min(one.size, two.size), large = Math.max(one.size, two.size);
    if (small < 3.4 || large > 18 || body.height < 2.2 || body.height > 4.7) return;
    // A second solid nearly as large is another wing or another storey: not a building this plan can stand for.
    if (bodies[1] && bodies[1].height * bodies[1].sides[0].size * bodies[1].sides[1].size > body.height * small * large * .45) return;
    const box = worldBox(body.mesh);
    // Which way it faces: where a door was drawn on it, else towards where the player starts, else the middle of the scene.
    const door = openings.find(opening => opening.kind === 'door' && opening.host === body.mesh), towards = (door ? door.out.clone() : new THREE.Vector3((entry?.x ?? centre.x) - body.centre.x, 0, (entry?.z ?? centre.z) - body.centre.z)).setY(0);
    if (towards.lengthSq() < 1e-6) towards.set(0, 0, 1);
    const faces = [one, two].flatMap((side, i) => [1, -1].map(sign => ({ dir: side.dir.clone().multiplyScalar(sign), across: [one, two][1 - i], along: side })));
    const face = faces.sort((a, b) => b.dir.dot(towards) - a.dir.dot(towards))[0], right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), face.dir);
    // The roof and what is fixed to the walls go with the box they were drawn round; a bench before the door or a cart beside it stays.
    // Measured along the building's own walls, so that one set at an angle does not take in what stands beside it.
    const toBody = body.mesh.matrixWorld.clone().invert(), own = body.mesh.geometry.boundingBox, reach = [0, 1, 2].map(i => .4 * scale / new THREE.Vector3().setFromMatrixColumn(body.mesh.matrixWorld, i).length()), fitted = new THREE.Box3(), into = new THREE.Matrix4();
    const hugs = mesh => { fitted.copy(mesh.geometry.boundingBox).applyMatrix4(into.multiplyMatrices(toBody, mesh.matrixWorld)); return [0, 1, 2].every(i => fitted.min.getComponent(i) >= own.min.getComponent(i) - reach[i] && fitted.max.getComponent(i) <= own.max.getComponent(i) + reach[i]); };
    const goes = mesh => { const near = worldBox(mesh); return mesh === body.mesh || wordsOf(mesh.name).some(word => PART_WORDS.has(word)) || hugs(mesh) || (near.min.y >= box.max.y - .3 * scale && near.min.x < box.max.x && near.max.x > box.min.x && near.min.z < box.max.z && near.max.z > box.min.z); };
    const parts = node.isMesh ? [node] : meshes.filter(goes);
    if (node.isMesh) for (const other of node.parent?.children ?? []) {
      if (other === node || !other.isMesh || !live(other) || !SKETCH_SHAPES.has(other.geometry?.type)) continue;
      const near = worldBox(other), names = wordsOf(other.name);
      const over = near.min.y >= box.max.y - .3 * scale && near.min.x < box.max.x && near.max.x > box.min.x && near.min.z < box.max.z && near.max.z > box.min.z && near.max.y - near.min.y < body.height * scale * 1.6;
      if ((over && (!names.length || names.some(word => PART_WORDS.has(word)) || homeKind(other.name) === kind)) || openings.some(opening => opening.host === body.mesh && opening.node === other)) parts.push(other);
    }
    for (const opening of openings) if (opening.host === body.mesh && !parts.includes(opening.node)) parts.push(opening.node);
    const tint = hueOf(body.mesh.material), scan = String(body.mesh.material?.name ?? ''), roofOf = parts.find(part => part !== body.mesh && (wordsOf(part.name).some(word => word === 'roof' || word === 'toit') || worldBox(part).min.y >= box.max.y - .3 * scale)), over = hueOf(roofOf?.material);
    for (const part of parts) claimed.add(part);
    found.push({ node, kind, said, body: body.mesh, parts, width: face.across.size, depth: face.along.size, height: body.height, front: face.dir, turn: Math.atan2(face.dir.x, face.dir.z),
      at: new THREE.Vector3(body.centre.x, box.min.y, body.centre.z), door: door ? clamp(door.centre.clone().sub(body.centre).dot(right), -face.across.size / 2 + 1.1, face.across.size / 2 - 1.1) : null,
      wall: /brick/.test(scan) ? 'brick' : /stone|rock|slate/.test(scan) ? 'stone' : tint && tint.s > .3 && (tint.h < .06 || tint.h > .95) && tint.l < .58 ? 'brick' : tint && tint.s < .12 && tint.l < .62 ? 'stone' : 'plaster',
      color: tint && tint.l > .45 ? body.mesh.material.color.getHex() : null, roof: !over ? null : over.s < .18 || (over.h > .5 && over.h < .75) ? 'slate' : over.h > .09 && over.h < .2 ? 'thatch' : 'tiles' });
  };
  root.traverse(node => { if (node !== root && (node.isGroup || node.isMesh) && node.name && homeKind(node.name) && !wordsOf(node.name).some(word => PART_WORDS.has(word))) consider(node, node.name); });
  const near = item => (entry ? Math.hypot(item.at.x - entry.x, item.at.z - entry.z) : 0);
  return found.sort((a, b) => near(a) - near(b) || b.width * b.depth - a.width * a.depth);
}

/**
 * Stands a furnished home where each sketched house stood: the same ground,
 * the same footprint and height of wall, facing the same way, built of what
 * the sketch was painted as. The sketch stays in the graph, undrawn, and the
 * home is hung beside it, so whatever the scene does to the house by name
 * still happens to it. Returns how many were built.
 */
export function upgradeHomes(root, { build, scale = 1, limit = HOME_LIMIT, entry = root?.userData?.entry ?? null, seed = 1 } = {}) {
  if (typeof build?.home !== 'function') return 0;
  let made = 0;
  for (const item of findBoxHomes(root, { scale, entry }).slice(0, Math.max(0, limit))) {
    // The eaves stay where they were drawn: a ceiling as high as the box allows, between a low cottage's and a hall's.
    const built = build.home({ kind: item.said, width: item.width, depth: item.depth, height: clamp(item.height - FLOOR - .1, 2.25, 3.2), seed: `${seed}/${Math.round(item.at.x / scale)},${Math.round(item.at.z / scale)}`, wall: item.wall, color: item.color, roof: item.roof, door: item.door, scale, name: 'home', lights: made < 2 ? 4 : made < 4 ? 2 : 1 });
    const parent = item.node.isGroup ? item.node : item.node.parent ?? root;
    parent.updateWorldMatrix(true, false);
    built.applyMatrix4(parent.matrixWorld.clone().invert().multiply(new THREE.Matrix4().makeRotationY(item.turn).setPosition(item.at)));
    built.userData.dressedFrom = 'home';
    parent.add(built);
    for (const part of item.parts) retire(part, 'home');
    made++;
  }
  return made;
}

// The words a model names furniture with, and the piece each stands for. `long` is whether its width is the longer way.
const FURNITURE_WORDS = [
  [['bed', 'lit', 'cot', 'bunk'], 'bed'], [['nightstand', 'bedside'], 'bedside'], [['wardrobe', 'closet', 'armoire'], 'wardrobe'], [['dresser', 'drawers', 'commode'], 'dresser'], [['cupboard'], 'cupboard'],
  [['table', 'tables'], 'table'], [['desk', 'bureau'], 'desk'], [['armchair', 'fauteuil'], 'armchair'], [['sofa', 'couch', 'settee', 'canape'], 'sofa'], [['chair', 'chairs', 'chaise'], 'chair'], [['stool', 'tabouret'], 'stool'], [['bench', 'pew', 'banc'], 'bench'],
  [['bookshelf', 'bookcase', 'shelves', 'shelving', 'bibliotheque', 'etagere'], 'shelves'], [['counter', 'worktop', 'comptoir'], 'counter'], [['stove', 'oven', 'range', 'cooker', 'cuisiniere'], 'range'], [['fireplace', 'hearth', 'cheminee'], 'hearth'],
  [['bathtub', 'bath', 'tub', 'baignoire'], 'bath'], [['toilet', 'wc', 'toilette'], 'toilet'], [['washbasin', 'washstand', 'lavabo'], 'washstand'], [['barrel', 'cask', 'keg', 'tonneau'], 'barrel'], [['crate', 'caisse'], 'crate'], [['chest', 'trunk', 'coffre'], 'chest'],
  [['workbench', 'etabli'], 'workbench'], [['anvil', 'enclume'], 'anvil'],
];
const NOT_FURNITURE = new Set(['top', 'leg', 'legs', 'lamp', 'light', 'cloth', 'mat', 'rug', 'side', 'frame', 'post', 'sheet', 'pillow', 'blanket', 'cushion', 'seat', 'back', 'drawer', 'handle', 'knob', 'door', 'shelf', 'collider', 'trigger', 'spawn',
  'pool', 'billiard', 'card', 'operating', 'picnic', 'park', 'bus', 'stop', 'flower', 'garden', 'river', 'sea', 'rock', 'tree', 'gun', 'mountain', 'treasure', 'ice', 'tool', 'war', 'turn', 'periodic', 'water']);
// Pieces that are wider than they are deep, and those that are deeper than they are wide.
const DEEP = new Set(['bed']), SQUARE = new Set(['stool', 'barrel', 'chair', 'armchair', 'anvil', 'toilet']);

/**
 * The furniture under `root` that was drawn as a few plain blocks and named
 * for what it is. Returns [{ node, kind, parts, width, depth, height, at,
 * turn, colour }]: `width` is along the piece's own x once it is turned to
 * face the room.
 */
export function findBoxFurniture(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [], claimed = new Set(), middleOf = new Map();
  const roomOf = node => { const holder = node.parent && node.parent !== root ? node.parent : root; if (!middleOf.has(holder)) middleOf.set(holder, new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3())); return middleOf.get(holder); };
  root.traverse(node => {
    if (node === root || !(node.isGroup || node.isMesh) || !node.name || !live(node)) return;
    const names = wordsOf(node.name), match = FURNITURE_WORDS.find(([words]) => words.includes(names[names.length - 1]) || (names.length <= 3 && names.some(word => words.includes(word))));
    if (!match || names.some(word => NOT_FURNITURE.has(word)) || homeKind(node.name)) return;
    for (let at = node.parent; at && at !== root; at = at.parent) if (claimed.has(at)) return;
    const parts = [];
    node.traverse(child => { if (child.isMesh && !child.isInstancedMesh && child.geometry?.attributes?.position && live(child)) parts.push(child); });
    if (!parts.length || parts.length > 14 || parts.some(part => !SKETCH_SHAPES.has(part.geometry.type) || claimed.has(part))) return;
    const kind = match[1], wanted = furnitureSize(kind, {}), box = new THREE.Box3();
    // Measured in the frame it was built in, so a table set at an angle keeps its angle.
    const frame = node.matrixWorld.clone(), yaw = Math.atan2(frame.elements[8], frame.elements[10]), unturn = new THREE.Matrix4().makeRotationY(-yaw), part = new THREE.Box3();
    for (const mesh of parts) { if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox(); box.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(unturn, mesh.matrixWorld))); }
    const size = box.getSize(new THREE.Vector3()).divideScalar(scale), level = new THREE.Vector3().setFromMatrixColumn(frame, 1).normalize();
    if (Math.abs(level.y) < .97) return;
    // Of the size such a thing is: a block four metres long named "table" is a stage or a counter, not a table to draw chairs up to.
    const long = Math.max(size.x, size.z), short = Math.min(size.x, size.z), reach = Math.max(wanted.width, wanted.depth);
    if (long < reach * .45 || long > reach * 2.1 || short < Math.min(wanted.width, wanted.depth) * .35 || size.y < wanted.height * .4 || size.y > wanted.height * 1.9) return;
    // Its front: along its shorter way (its longer, for a bed), turned towards the middle of the room it stands in.
    const alongX = SQUARE.has(kind) ? true : DEEP.has(kind) ? size.x <= size.z : size.x >= size.z, centre = box.getCenter(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().makeRotationY(yaw));
    const inward = roomOf(node).clone().sub(centre).applyMatrix4(unturn), facing = alongX ? (inward.z >= 0 ? 0 : Math.PI) : inward.x >= 0 ? Math.PI / 2 : -Math.PI / 2;
    const main = parts.reduce((best, mesh) => { const at = worldBox(mesh).getSize(new THREE.Vector3()); return !best || at.x * at.y * at.z > best[1] ? [mesh, at.x * at.y * at.z] : best; }, null)[0], tint = hueOf(main.material);
    claimed.add(node); for (const mesh of parts) claimed.add(mesh);
    found.push({ node, kind, parts, width: alongX ? size.x : size.z, depth: alongX ? size.z : size.x, height: size.y, at: new THREE.Vector3(centre.x, box.min.y, centre.z), turn: yaw + facing,
      wooden: !!tint && tint.h > .03 && tint.h < .13 && tint.s > .2 && tint.l < .6 });
  });
  return found;
}

/**
 * Stands a made piece where each block of furniture stood, the same size,
 * turned to face the room, and all of one household's choosing. Returns how
 * many were made.
 */
export function upgradeFurniture(root, { build, scale = 1, limit = FURNITURE_LIMIT, seed = 1, palette = null } = {}) {
  if (typeof build?.furniture !== 'function') return 0;
  let made = 0;
  for (const item of findBoxFurniture(root, { scale }).slice(0, Math.max(0, limit))) {
    const sized = ['table', 'desk', 'sofa', 'shelves', 'counter', 'bench', 'wardrobe', 'dresser', 'cupboard', 'workbench', 'bath'].includes(item.kind) ? { w: clamp(item.width, .5, 3.6) } : {};
    if (item.kind === 'table') Object.assign(sized, { d: clamp(item.depth, .45, 1.6), h: clamp(item.height, .35, 1.05) });
    if (item.kind === 'shelves') sized.h = clamp(item.height, .8, 2.4);
    if (item.kind === 'bed') sized.double = item.width > 1.25;
    const built = build.furniture(item.kind, { ...sized, seed: `${seed}/${made}`, palette: palette ?? homePalette(seed).id });
    const parent = item.node.isGroup ? item.node : item.node.parent ?? root;
    parent.updateWorldMatrix(true, false);
    built.scale.setScalar(scale);
    built.applyMatrix4(parent.matrixWorld.clone().invert().multiply(new THREE.Matrix4().makeRotationY(item.turn).setPosition(item.at)));
    built.userData.dressedFrom = 'furniture';
    parent.add(built);
    for (const part of item.parts) retire(part, 'furniture');
    made++;
  }
  return made;
}

export { FURNITURE_KINDS, SMALL_THINGS };
