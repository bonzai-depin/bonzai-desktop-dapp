// Land that is land. A model lays a level on flat slabs: a box of grass for
// the meadow, a taller grey box for the cliff behind it. Photographed turf on
// a slab is still a table, and photographed stone on a box is a crate. Land
// rolls: it rises into knolls and sinks into hollows, it is worn down along
// its paths, it falls to the water in a bank, and where it stands high its
// side is a rock face that broke along its beds and joints.
//
// Here every slab of natural ground under a scene is made again as that land,
// in the place and within the bounds it was drawn: the same mesh, the same
// outline, the same level wherever something stands on it. What was built on
// the ground keeps a level pad under it; trees, rocks and small things ride
// the land they stand on; the open ground between them is given its relief.
// One field of heights runs under the whole scene, so slabs that lie against
// each other, or on each other, still meet.
//
// Everything is geometry: what walks the level walks the relief, and a game's
// floor is the land itself (`terrainUnder`).

import * as THREE from 'three';
import { waterSwell, waterUniforms } from './water.js';

const hash = (x, z, salt) => { const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return s - Math.floor(s); };
const ease = t => t * t * (3 - 2 * t);
const ramp = (a, b, x) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));
function noise(x, z, salt = 0) {
  const xi = Math.floor(x), zi = Math.floor(z), u = ease(x - xi), v = ease(z - zi);
  const a = hash(xi, zi, salt), b = hash(xi + 1, zi, salt), c = hash(xi, zi + 1, salt), d = hash(xi + 1, zi + 1, salt);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// Three sizes of the same unrest, from -1 to 1.
const rolling = (x, z, salt) => (noise(x, z, salt) * .57 + noise(x * 2.03 + 17.3, z * 2.03 - 9.1, salt + 1) * .29 + noise(x * 4.1 - 5.7, z * 4.1 + 3.3, salt + 2) * .14) * 2 - 1;

/** The grounds land is made of, and how each lies: how high it rolls, how rough it is underfoot, how deep its hollows go. */
export const LAND = Object.freeze({
  grass: { rise: 1, rough: .04, knolls: 1, hollows: 1 },
  forest: { rise: 1, rough: .06, knolls: 1.4, hollows: 1 },
  earth: { rise: .9, rough: .06, knolls: 1.3, hollows: 1.2 },
  sand: { rise: 1, rough: .015, knolls: .5, hollows: .5 },
  snow: { rise: .8, rough: 0, knolls: .9, hollows: .5 },
  rock: { rise: 1.25, rough: .09, knolls: 1.7, hollows: 1.6 },
});

/** Sides this high and higher stand as rock; lower ones fall away as a bank of the ground itself. Metres. */
export const CLIFF_FROM = 3.5;
/** Things no wider than this ride the land they stand on; anything wider keeps a level pad under it. Metres. */
export const RIDES = 4;

/** A part of a building this far above its foot, or nearer, shelters the ground under it: a roof, a floor above, an awning. Metres. */
export const SHELTERS = 14;

/** How high open land may come to stand above the level it was drawn at, in a scene whose ground runs `extent` metres. */
export const landRise = extent => Math.min(4.2, Math.max(.2, extent * .03));

// Ground that is kept: mown, raked, played on. It is uneven underfoot and no more.
const TENDED = /(^|[^a-z])(lawn|pitch|court|courtyard|yard|garden|fairway|putting|playground|playing|sports?|stadium|arena|field|paddock|plaza|square|pelouse|jardin)([^a-z]|$)/;
const KEPT = /\b(football|soccer|rugby|stadium|pitch|tennis|basketball|court|golf|cricket|baseball|race ?track|racing|circuit|runway|airport|airfield|parking|car park|chess|board game|arena|playground|skate ?park)\b/i;
/** How much of its relief the land of a scene keeps, from what was asked for: a pitch or a runway stays as level as it was drawn. */
export const landCalm = brief => (KEPT.test(String(brief ?? '')) ? .12 : 1);

/**
 * How far land stands above the level it was drawn at (or lies below it), in
 * metres, at a place given in metres. `free` is how far that place is from
 * anything built on the ground: there the land is level, and it finds its
 * relief over the next few metres. `path` is how far it is from a footpath (0
 * on it): a path is trodden a hand deep and nothing pits it. `edge` is how
 * far it is from the edge of its own ground: at the edge every ground has the
 * same height, so two that lie against each other meet, and each shows its
 * own character (dunes, beds of rock) further in. `extent` is how far the
 * ground of the scene runs, which sets how high it may roll; `cell` the size
 * of the mesh it is made on, below which nothing is worth raising.
 */
export function landHeight(x, z, { kind = 'grass', extent = 60, free = Infinity, path = Infinity, edge = Infinity, calm = 1, salt = 0, cell = 1 } = {}) {
  const land = LAND[kind] ?? LAND.grass, own = ramp(.5, 6, edge);
  const open = ramp(1, 9, free) * calm, mid = ramp(.8, 5, free) * calm, near = ramp(.35, 1.8, free);
  const high = landRise(extent), long = Math.min(46, Math.max(9, extent * .22));
  // Hills, and the swells they stand on: two sizes of rise, so no stretch of open land repeats the last.
  let broad = (rolling(x / long, z / long, salt) * .72 + rolling(x / (long * 2.7) - 7.7, z / (long * 2.7) + 3.1, salt + 4) * .5) * high;
  if (kind === 'sand') {
    // Dunes: long ridges lying across the wind, gentle to windward and steep in their lee.
    const across = (x * .86 + z * .5) / (long * .7) + rolling(x / long, z / long, salt + 9) * .6, t = across - Math.floor(across);
    broad += (((t < .72 ? ease(t / .72) : 1 - ease((t - .72) / .28)) - .45) * high * .9 - broad * .65) * own;
  } else if (kind === 'rock') {
    // Rock lies in beds: it rises in steps, with a tread to each.
    const raised = broad * land.rise;
    broad += (raised + (Math.round(raised / .7) * .7 - raised) * .55 - broad) * own;
  } else broad *= 1 + (land.rise - 1) * own;
  const knoll = Math.min(.4, Math.max(.08, extent * .006)) * (1 + (land.knolls - 1) * own);
  let height = broad * open + rolling(x / 7.3 + 41, z / 7.3 - 13, salt + 5) * knoll * mid;
  if (kind === 'rock') height += (1 - Math.abs(2 * noise(x / 4.1, z / 4.1, salt + 6) - 1) - .5) * .35 * mid * own;
  const fine = Math.max(2.2, cell * 3.2);
  height += (noise(x / fine, z / fine, salt + 7) - .5) * 2 * (.04 + (land.rough - .04) * own) * near * ramp(0, .8, path);
  // Hollows: here and there the ground sinks into a bowl a few strides across, where nothing stands and no path runs.
  const lot = 24, i0 = Math.floor(x / lot), j0 = Math.floor(z / lot);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
    if (hash(i, j, salt + 31) > .42) continue;
    const cx = (i + .2 + .6 * hash(i, j, salt + 32)) * lot, cz = (j + .2 + .6 * hash(i, j, salt + 33)) * lot, radius = 3 + 4.5 * hash(i, j, salt + 34), away = Math.hypot(x - cx, z - cz) / radius;
    if (away >= 1) continue;
    const deep = (.45 + .9 * hash(i, j, salt + 35)) * (1 + (land.hollows - 1) * own);
    height -= deep * (1 - away * away) ** 2 * ramp(radius * .5 + 1, radius * .5 + 6, free) * ramp(.5, 4, path) * calm;
  }
  // Feet wear a path down, and its shoulders rise out of it over half a pace.
  height -= .07 * (1 - ramp(0, .55, path)) * near;
  return height;
}

// ── What stands where ────────────────────────────────────────────────────────

const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };
const single = node => (Array.isArray(node.material) ? node.material[0] : node.material);
const under = (node, root, test) => { for (let at = node; at && at !== root; at = at.parent) if (test(at)) return true; return false; };
const worldBox = node => {
  if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); return new THREE.Box3().copy(node.boundingBox).applyMatrix4(node.matrixWorld); }
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  return new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
};
const within = (polygon, x, y) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

// Scatter that is drawn as copies and grows from the ground: each copy rides the land where it stands.
const GROWS = /^(tree|trees|trunk|crown|bush|bushes|shrub|plant|plants|flower|flowers|reed|reeds|fern|ferns|rock|rocks|stone|stones|boulder|boulders|log|logs|stump|stumps|mushroom|mushrooms|cactus|palm|pine)/;

/**
 * A slab of ground as the land it stands for: its top as a frame in the world
 * (`origin`, `x`, `y` across it and `n` out of it), its outline about that
 * origin, how thick it is, and the bounds its sides may not leave. Null for
 * anything that has no flat top to speak of, or stands on end. Ground lies
 * within a hillside's slope of level; rock (`steep`) may lie as steep as a
 * scree.
 */
export function slabOf(node, { steep = false } = {}) {
  const geometry = node.geometry, q = geometry?.parameters ?? {}, at = geometry?.attributes?.position;
  if (!at || node.isInstancedMesh || node.isSkinnedMesh || geometry.userData?.landform) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox, extent = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
  const columns = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i)), outline = geometry.userData?.outline;
  let up, round = 0, foot = 0;
  // A sheet drawn with hills of its own keeps them.
  if (outline && geometry.type === 'PlaneGeometry') return null;
  if (outline) up = 3 - outline.axes[0] - outline.axes[1];
  else if (geometry.type === 'BoxGeometry' && at.count === 24) up = [0, 1, 2].reduce((best, i) => Math.abs(columns[i].y) / columns[i].length() > Math.abs(columns[best].y) / columns[best].length() ? i : best, 0);
  else if (geometry.type === 'PlaneGeometry' && extent.z <= Math.max(extent.x, extent.y) * 1e-5) up = 2;
  else if (geometry.type === 'CylinderGeometry' && (q.radiusTop ?? 1) > 0 && (q.radialSegments ?? 32) >= 8 && !q.openEnded && (q.thetaLength ?? Math.PI * 2) >= Math.PI * 2 - 1e-6 && (q.radiusTop ?? 1) >= (q.radiusBottom ?? 1) * .5) { up = 1; round = q.radiusTop ?? 1; foot = q.radiusBottom ?? 1; }
  else if (geometry.type === 'CircleGeometry' && (q.thetaLength ?? Math.PI * 2) >= Math.PI * 2 - 1e-6) { up = 2; round = q.radius ?? 1; }
  else return null;
  const sign = Math.sign(columns[up].y) || 1;
  if (Math.abs(columns[up].y) < columns[up].length() * (steep ? .76 : .9)) return null;
  let [first, second] = up === 0 ? [1, 2] : up === 1 ? [2, 0] : [0, 1];
  if (sign < 0) [first, second] = [second, first];
  const m1 = columns[first].length(), m2 = columns[second].length(), mu = columns[up].length();
  if (!(m1 > 0 && m2 > 0 && mu > 0)) return null;
  // A slab that leans and is deeper than its top is wide is a wall that leans, not ground on a slope.
  if (Math.abs(columns[up].y) < mu * .995 && Math.min(extent.getComponent(first) * m1, extent.getComponent(second) * m2) < extent.getComponent(up) * mu) return null;
  const level = sign > 0 ? bounds.max.getComponent(up) : bounds.min.getComponent(up), c1 = centre.getComponent(first), c2 = centre.getComponent(second);
  let polygon;
  if (outline) { polygon = []; for (let i = 0; i + 1 < outline.points.length; i += 2) polygon.push([(outline.points[i] - c1) * m1, (outline.points[i + 1] - c2) * m2]); }
  else if (round > 0) { polygon = []; for (let i = 0; i < 64; i++) { const turn = i / 64 * Math.PI * 2; polygon.push([Math.cos(turn) * round * m1, Math.sin(turn) * round * m2]); } }
  else { const a = extent.getComponent(first) * m1 / 2, b = extent.getComponent(second) * m2 / 2; polygon = [[-a, -b], [a, -b], [a, b], [-a, b]]; }
  let area = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) area += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
  if (area < 0) polygon.reverse();
  if (polygon.length < 3 || Math.abs(area) < 1e-12) return null;
  const local = new THREE.Vector3().setComponent(first, c1).setComponent(second, c2).setComponent(up, level);
  const origin = local.clone().applyMatrix4(node.matrixWorld), x = columns[first].clone().normalize(), y = columns[second].clone().normalize(), n = new THREE.Vector3().crossVectors(x, y).normalize();
  // The bounds its sides may reach: where the sides of the slab stood, before its outline was drawn in from them.
  const reach = round > 0 ? { round: Math.max(round, foot) * m1 } : { a: extent.getComponent(first) * m1 / 2, b: extent.getComponent(second) * m2 / 2 };
  return { node, up, first, second, sign, m1, m2, mu, level, c1, c2, polygon, origin, x, y, n, thick: extent.getComponent(up) * mu, reach, span: Math.max(extent.getComponent(first) * m1, extent.getComponent(second) * m2) };
}

// How far a place on a slab is from its outline.
function edgeOf(polygon, x, y) {
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const ax = polygon[j][0], ay = polygon[j][1], bx = polygon[i][0] - ax, by = polygon[i][1] - ay, t = Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by) / Math.max(1e-12, bx * bx + by * by)));
    best = Math.min(best, (x - ax - bx * t) ** 2 + (y - ay - by * t) ** 2);
  }
  return Math.sqrt(best);
}

// The same, and which side of the outline that is: the one from its point `i` to the next.
function edgeNear(polygon, x, y) {
  let best = Infinity, side = 0;
  for (let i = 0; i < polygon.length; i++) {
    const ax = polygon[i][0], ay = polygon[i][1], b = polygon[(i + 1) % polygon.length], bx = b[0] - ax, by = b[1] - ay, t = Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by) / Math.max(1e-12, bx * bx + by * by)));
    const far = (x - ax - bx * t) ** 2 + (y - ay - by * t) ** 2;
    if (far < best) { best = far; side = i; }
  }
  return [Math.sqrt(best), side];
}

// A place in the world, on the slab: across it, along it, and the height of its level top there.
function onSlab(slab, wx, wz) {
  const { origin, x, y, n } = slab, top = origin.y - (n.x * (wx - origin.x) + n.z * (wz - origin.z)) / n.y;
  const dx = wx - origin.x, dy = top - origin.y, dz = wz - origin.z;
  return [dx * x.x + dy * x.y + dz * x.z, dx * y.x + dy * y.y + dz * y.z, top];
}

// How far every place under a scene is from what is built on its ground: a grid, filled from the footprints.
function keepField(box, prints, metre) {
  const wide = Math.max(box.max.x - box.min.x, 1e-6), long = Math.max(box.max.z - box.min.z, 1e-6), cell = Math.min(2 * metre, Math.max(.5 * metre, Math.max(wide, long) / 256));
  const columns = Math.min(512, Math.ceil(wide / cell) + 3), rows = Math.min(512, Math.ceil(long / cell) + 3), sx = wide / (columns - 3), sz = long / (rows - 3), far = new Float32Array(columns * rows).fill(1e9);
  const x0 = box.min.x - sx, z0 = box.min.z - sz;
  for (const print of prints) {
    const c0 = Math.max(0, Math.floor((print.min.x - x0) / sx)), c1 = Math.min(columns - 1, Math.ceil((print.max.x - x0) / sx)), r0 = Math.max(0, Math.floor((print.min.z - z0) / sz)), r1 = Math.min(rows - 1, Math.ceil((print.max.z - z0) / sz));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) far[r * columns + c] = 0;
  }
  const diagonal = Math.hypot(sx, sz);
  const pass = (r, c, dr, dc, step) => { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= rows || cc >= columns) return; const d = far[rr * columns + cc] + step; if (d < far[r * columns + c]) far[r * columns + c] = d; };
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) { pass(r, c, 0, -1, sx); pass(r, c, -1, 0, sz); pass(r, c, -1, -1, diagonal); pass(r, c, -1, 1, diagonal); }
  for (let r = rows - 1; r >= 0; r--) for (let c = columns - 1; c >= 0; c--) { pass(r, c, 0, 1, sx); pass(r, c, 1, 0, sz); pass(r, c, 1, 1, diagonal); pass(r, c, 1, -1, diagonal); }
  return (x, z) => {
    const u = Math.min(columns - 1.001, Math.max(0, (x - x0) / sx)), v = Math.min(rows - 1.001, Math.max(0, (z - z0) / sz)), c = Math.floor(u), r = Math.floor(v), fu = u - c, fv = v - r;
    const a = far[r * columns + c], b = far[r * columns + c + 1], e = far[(r + 1) * columns + c], d = far[(r + 1) * columns + c + 1];
    return (a + (b - a) * fu + (e - a) * fv + (a - b - e + d) * fu * fv) / metre;
  };
}

// ── The mesh ─────────────────────────────────────────────────────────────────

// A convex cell cut out of an outline (Sutherland and Hodgman): what of the outline lies in the cell.
function clipped(polygon, x0, y0, x1, y1) {
  let points = polygon;
  for (const [axis, bound, keep] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], ina = (a[axis] - bound) * keep >= 0, inb = (b[axis] - bound) * keep >= 0;
      if (ina) out.push(a);
      if (ina !== inb) { const t = (bound - a[axis]) / (b[axis] - a[axis]), cut = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; cut[axis] = bound; out.push(cut); }
    }
    points = out;
    if (points.length < 3) return [];
  }
  return points;
}

// The outline with a point wherever it crosses a line of the grid, so its edge and the cells along it share their corners.
function rimOf(polygon, x0, y0, cell) {
  const rim = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length], cuts = [];
    for (const axis of [0, 1]) {
      const from = axis ? y0 : x0, lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
      if (hi - lo < 1e-12) continue;
      for (let k = Math.ceil((lo - from) / cell - 1e-9); from + k * cell <= hi + 1e-9; k++) { const t = (from + k * cell - a[axis]) / (b[axis] - a[axis]); if (t > 1e-6 && t < 1 - 1e-6) cuts.push(t); }
    }
    cuts.sort((s, t) => s - t);
    rim.push(a);
    let last = 0;
    for (const t of cuts) { if (t - last > 1e-6) rim.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); last = t; }
  });
  return rim;
}

// The top of a slab cut into cells no larger than `cell`: { points: [[x, y]], triangles: [i, j, k, …], rim: [i, …] }.
// Cells wholly inside the outline are squares; the ones it crosses are cut along it, so the edge is the edge that was drawn.
function topMesh(polygon, cell) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of polygon) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const columns = Math.max(1, Math.ceil((x1 - x0) / cell - 1e-9)), rows = Math.max(1, Math.ceil((y1 - y0) / cell - 1e-9)), grain = cell * 1e-4;
  const points = [], triangles = [], found = new Map();
  const point = (x, y) => { const key = `${Math.round(x / grain)},${Math.round(y / grain)}`; let index = found.get(key); if (index === undefined) { index = points.length; points.push([x, y]); found.set(key, index); } return index; };
  const inside = new Uint8Array((columns + 1) * (rows + 1)), crossed = new Uint8Array(columns * rows);
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) inside[r * (columns + 1) + c] = within(polygon, x0 + c * cell, y0 + r * cell) ? 1 : 0;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - x0) / cell - 1e-6)), c1 = Math.min(columns - 1, Math.floor((Math.max(a[0], b[0]) - x0) / cell + 1e-6));
    const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - y0) / cell - 1e-6)), r1 = Math.min(rows - 1, Math.floor((Math.max(a[1], b[1]) - y0) / cell + 1e-6));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) crossed[r * columns + c] = 1;
  });
  const rim = rimOf(polygon, x0, y0, cell);
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const ax = x0 + c * cell, ay = y0 + r * cell, bx = ax + cell, by = ay + cell;
    if (!crossed[r * columns + c]) {
      if (!inside[r * (columns + 1) + c] || !inside[r * (columns + 1) + c + 1] || !inside[(r + 1) * (columns + 1) + c] || !inside[(r + 1) * (columns + 1) + c + 1]) continue;
      const a = point(ax, ay), b = point(bx, ay), d = point(bx, by), e = point(ax, by);
      // The diagonals turn from cell to cell, so no grain runs across the land.
      if ((r + c) % 2) triangles.push(a, b, d, a, d, e); else triangles.push(a, b, e, b, d, e);
      continue;
    }
    // The piece of the land in this cell: its outline there, with the points of the rim that lie on the cell's sides.
    const piece = clipped(rim, ax, ay, bx, by);
    if (piece.length < 3) continue;
    const ids = [];
    for (const [x, y] of piece) { const id = point(x, y); if (ids[ids.length - 1] !== id && ids[0] !== id) ids.push(id); }
    if (ids.length < 3) continue;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ids.map(id => new THREE.Vector2(points[id][0], points[id][1])), [])) {
      const [a, b, d] = [ids[i], ids[j], ids[k]], area = (points[b][0] - points[a][0]) * (points[d][1] - points[a][1]) - (points[d][0] - points[a][0]) * (points[b][1] - points[a][1]);
      if (Math.abs(area) < cell * cell * 1e-7) continue;
      if (area > 0) triangles.push(a, b, d); else triangles.push(a, d, b);
    }
  }
  return { points, triangles, rim: rim.map(([x, y]) => point(x, y)).filter((id, i, all) => id !== all[(i + all.length - 1) % all.length]) };
}

// How far a point of the outline may be carried out before it leaves the bounds the slab had.
function runOut(slab, [x, y]) {
  const reach = slab.reach, far = Math.hypot(x, y);
  if (reach.round) return far > 1e-9 ? { out: [x / far, y / far], run: Math.max(0, reach.round - far) } : { out: [1, 0], run: 0 };
  const most = Math.max(Math.abs(x) / reach.a, Math.abs(y) / reach.b, 1e-9), ex = x / most - x, ey = y / most - y, run = Math.hypot(ex, ey);
  return run > 1e-9 ? { out: [ex / run, ey / run], run } : { out: null, run: 0 };
}

// A rock face under an edge of land. It hangs from the rim, comes out to where the side of the slab stood, and is
// built in beds: layers that stand proud and layers that have weathered back, cut by joints that run down it.
function cliffGeometry(slab, rim, heights, { metre, salt, drop, sink, spread }) {
  const count = rim.length, lengths = [0];
  for (let i = 0; i < count; i++) { const a = rim[i], b = rim[(i + 1) % count]; lengths.push(lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const around = lengths[count], columns = Math.min(420, Math.max(8, Math.round(around / Math.max(.9 * metre, around / 420)))), rows = Math.min(24, Math.max(3, Math.round(drop / (.65 * metre))));
  const position = [], uv = [], color = [], index = [], span = 3.2 * metre;
  let at = 0;
  for (let c = 0; c <= columns; c++) {
    const s = (c % columns) / columns * around;
    while (at < count - 1 && lengths[at + 1] < s) at++;
    if (c === columns) at = 0;
    const a = rim[at], b = rim[(at + 1) % count], t = Math.min(1, Math.max(0, (s - lengths[at]) / Math.max(1e-9, lengths[at + 1] - lengths[at])));
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, top = heights[at] + (heights[(at + 1) % count] - heights[at]) * t;
    const edge = [b[0] - a[0], b[1] - a[1]], long = Math.hypot(...edge) || 1, { out, run } = runOut(slab, [x, y]), face = out ?? [edge[1] / long, -edge[0] / long], lane = s / metre;
    // It stands steep: its foot comes out a third of its height, and no further than the slab did.
    const foot = Math.min(run, spread), total = (drop + sink) / metre / 1.35 + 1;
    // Buttresses stand out of it and bays go back into it, a house wide; and each is ribbed a stride wide.
    const mass = (noise(lane / 13, 5.5, salt + 5) - .42) * 2.6 + (noise(lane / 5.2, 9.1, salt + 6) - .5) * 1.1, stain = noise(lane / 1.7, 2.2, salt + 7);
    for (let r = 0; r <= rows; r++) {
      const f = r / rows, fall = (drop + top + sink) * f, down = fall / metre;
      // Beds: each layer stands a little proud of the face or has weathered back from it, all along its length.
      const beds = down / 1.35 + noise(lane / 9, 0, salt) * .9, bed = Math.floor(beds), part = beds - bed, proud = (noise(lane / 11, bed * 7.3, salt + 3) - .5) * .6 * ramp(0, .18, Math.min(part, 1 - part));
      // Joints run down the face, a little to one side as they go; between them it is worn by the hand and by the finger.
      const joint = (1 - Math.abs(2 * noise(lane / 3.1 + down * .06, 3, salt + 1) - 1) - .55) * .7, worn = (noise(lane / 1.1, down / 2.3, salt + 2) - .5) * .3 + (noise(lane / .45, down / .45, salt + 4) - .5) * .09;
      // It comes down in steps: a ledge where a bed ends, a wall between.
      const stepped = Math.min(1, (bed + ramp(.78, 1, part)) / total), shape = .55 * f ** 1.4 + .45 * stepped;
      // Fixed where it hangs from the land; freest in its middle; never beyond where the slab stood, and under its own turf by no more than an arm.
      const loose = Math.sqrt(Math.sin(Math.PI * Math.min(1, f * 1.12))), lean = Math.min(run, Math.max(-.7 * metre * loose, foot * shape + (mass + proud + joint + worn) * metre * loose));
      position.push(x + face[0] * lean, y + face[1] * lean, top - fall);
      // Laid a little askew from place to place, so the photograph never lines up into courses.
      uv.push(c / columns * around / span + (noise(lane / 7, down / 5, salt + 14) - .5) * .5 * (c === columns || c === 0 ? 0 : 1), fall / span + (noise(lane / 6, down / 7, salt + 15) - .5) * .5);
      // Each bed is its own stone, a little paler or darker; joints and the backs of bays are in shade; water has run down it and left its mark.
      const tone = (.74 + .44 * noise(bed * 3.7, lane / 40, salt + 8)) * (1 - .3 * ramp(.1, -.35, joint)) * (1 - .16 * ramp(.62, .9, stain) * (1 - f * .5)) * (1 - .1 * ramp(.2, -1.2, mass)) * (.93 + .14 * noise(lane / .8, down / .8, salt + 9));
      const warm = (noise(bed * 1.9, 4.4, salt + 10) - .5) * .09;
      color.push(tone * (1 + warm), tone, tone * (1 - warm));
    }
  }
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) { const a = c * (rows + 1) + r, b = a + rows + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
  return { position, uv, color, index, columns };
}

// A box of rock with its corners taken off: no outcrop ends in a right angle.
function cornered(polygon) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of polygon) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const a = (x1 - x0) / 2, b = (y1 - y0) / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, radius = Math.min(a, b) * .42, out = [];
  // Round the four corners, a quarter turn each, with the straight sides between them.
  for (const [sx, sy, from] of [[1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI]]) for (let i = 0; i <= 8; i++) { const turn = from + i / 8 * Math.PI / 2; out.push([cx + sx * (a - radius) + Math.cos(turn) * radius, cy + sy * (b - radius) + Math.sin(turn) * radius]); }
  return out;
}

// The edge of land that ends in a cliff, as rock breaks it: bays a house wide, gullies a stride wide, never a ruled line.
// It only ever goes inwards, and not where anything stands near the edge (`held`: how far a place is from that, in metres).
function embayed(slab, held, { metre, salt }) {
  const from = slab.polygon, count = from.length, lengths = [0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < count; i++) { const a = from[i], b = from[(i + 1) % count]; lengths.push(lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); x0 = Math.min(x0, a[0]); y0 = Math.min(y0, a[1]); x1 = Math.max(x1, a[0]); y1 = Math.max(y1, a[1]); }
  const around = lengths[count], narrow = Math.min(x1 - x0, y1 - y0), most = narrow * .09;
  if (narrow < 12 * metre) return from;
  const steps = Math.min(720, Math.max(count, Math.round(around / (1.3 * metre)))), out = [];
  let at = 0;
  for (let k = 0; k < steps; k++) {
    const s = k / steps * around;
    while (at < count - 1 && lengths[at + 1] < s) at++;
    const a = from[at], b = from[(at + 1) % count], long = Math.max(1e-9, lengths[at + 1] - lengths[at]), t = Math.min(1, Math.max(0, (s - lengths[at]) / long)), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    const lane = s / metre, bay = 3.6 * Math.max(0, noise(lane / 24, 1.7, salt + 11) - .3) / .7, ridge = 1 - Math.abs(2 * noise(lane / 6.5, 4.2, salt + 12) - 1), gully = 2.6 * Math.max(0, ridge - .8) / .2, fret = noise(lane / 2.3, 8.8, salt + 13) * .7;
    const place = slab.origin.clone().addScaledVector(slab.x, x).addScaledVector(slab.y, y), depth = Math.max(0, Math.min(most, (held(place.x, place.z) - 2.5) * metre, (.4 + bay + gully + fret) * metre));
    // Inwards is to the left of the way round.
    const point = [x - (b[1] - a[1]) / long * depth, y + (b[0] - a[0]) / long * depth];
    // At a corner the edge drawn in from one side crosses the edge drawn in from the other: what lies in the crossing is dropped.
    if (depth < 1e-6 || edgeOf(from, point[0], point[1]) >= depth * .94) out.push(point);
  }
  let area = 0;
  for (let i = 0, j = out.length - 1; i < out.length; j = i++) area += out[j][0] * out[i][1] - out[i][0] * out[j][1];
  return out.length >= 8 && area > 0 ? out : from;
}

// How far a beach runs for each metre it falls: about the slope of a sandy shore, walkable all the way down.
const BEACH_RUN = 6;
// Ground that is no beach when it meets the sea: it is sand already, or it is rock or snow.
const NO_BEACH = new Set(['sand', 'rock', 'snow']);
// The sea a level stands in, as opposed to a pond, a pool or a river: it runs on to the horizon.
const openSea = node => !!(node.userData?.backdropSea || node.getObjectByName?.('water_horizon'));

// The sand along every side of a slab that meets the open sea (`slab.open`), as attributes in the slab's frame: a strip
// laid a finger over the land from its waterline inwards, as wide as the beach's fall needs and a little wider here and
// there, thinning out where the shore turns away from the sea and fading into the ground above it. Null when no side
// is wide enough to carry one.
function beachGeometry(slab, height, { metre, tile, salt }) {
  const polygon = slab.polygon, count = polygon.length, step = .6 * metre, rows = 6, lift = .04 * metre, samples = [];
  for (let i = 0; i < count; i++) {
    const a = polygon[i], b = polygon[(i + 1) % count], dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy);
    if (!(long > 1e-9)) continue;
    const parts = Math.max(1, Math.ceil(long / step));
    // Inwards is to the left of the way round.
    for (let k = 0; k < parts; k++) samples.push({ x: a[0] + dx * k / parts, y: a[1] + dy * k / parts, nx: -dy / long, ny: dx / long, side: i, corner: k === 0, along: long / parts });
  }
  if (samples.length < 3) return null;
  // At a corner the way in lies between the two sides that meet there.
  samples.forEach((sample, i) => {
    if (!sample.corner) return;
    const before = samples[(i + samples.length - 1) % samples.length], nx = sample.nx + before.nx, ny = sample.ny + before.ny, long = Math.hypot(nx, ny);
    if (long > 1e-6) { sample.nx = nx / long; sample.ny = ny / long; }
  });
  // How wide the sand is: what the fall to the water needs, at least a few strides, and never past the middle of the land.
  const drop = side => slab.wet[side] === null ? 0 : Math.max(0, -((slab.wet[side] - slab.box.max.y) * slab.n.y - .12 * metre));
  const across = Math.min(...['x', 'z'].map(axis => slab.box.max[axis] - slab.box.min[axis]));
  const wide = side => Math.min(across * .3, Math.max(3.5 * metre, Math.min(slab.beachReach, drop(side) * BEACH_RUN) * 1.15));
  // The runs of sand: the samples on sides that meet the sea, one after the other round the outline.
  const on = samples.map(sample => !!slab.open[sample.side]);
  if (!on.some(Boolean)) return null;
  const all = on.every(Boolean), start = all ? 0 : on.findIndex((value, i) => value && !on[(i + on.length - 1) % on.length]), runs = [];
  if (all) runs.push({ list: samples.map((_, i) => i), closed: true });
  else for (let i = 0; i < samples.length; i++) {
    const at = (start + i) % samples.length;
    if (!on[at]) continue;
    if (!runs.length || !on[(at + samples.length - 1) % samples.length]) runs.push({ list: [], closed: false });
    runs[runs.length - 1].list.push(at);
  }
  const position = [], uv = [], color = [], index = [];
  for (const { list, closed } of runs) {
    // A run that is too short for a beach is left as the bank it is.
    let length = 0;
    for (const at of list) length += samples[at].along;
    if (length < 4 * metre) continue;
    const first = position.length / 3;
    let gone = 0;
    for (const at of list) {
      const sample = samples[at], taper = closed ? 1 : ramp(0, 5 * metre, Math.min(gone, length - gone));
      let width = wide(sample.side) * (.7 + .6 * noise(gone / (7 * metre), at * .013, salt + 91)) * taper;
      // Never through the far side of the land.
      for (let tries = 0; tries < 4 && width > 0 && !within(polygon, sample.x + sample.nx * width, sample.y + sample.ny * width); tries++) width *= .5;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows, x = sample.x + sample.nx * width * t, y = sample.y + sample.ny * width * t;
        position.push(x, y, height(x, y) + lift);
        uv.push(x / tile, y / tile);
        // It fades into the ground over its upper third, raggedly.
        const fade = 1 - ramp(.62 + .18 * noise(gone / (2.2 * metre), r, salt + 92), 1, t);
        color.push(1, 1, 1, width > 0 ? fade : 0);
      }
      gone += sample.along;
    }
    const columns = list.length, last = closed ? columns : columns - 1;
    for (let c = 0; c < last; c++) {
      const here = first + c * (rows + 1), next = first + ((c + 1) % columns) * (rows + 1);
      for (let r = 0; r < rows; r++) index.push(here + r, next + r, next + r + 1, here + r, next + r + 1, here + r + 1);
    }
  }
  return index.length ? { position, uv, color, index } : null;
}

// The sand of a beach, from the ground's own sand: it fades where it meets the land above it, with no order to sort.
function beachMaterial(sand) {
  const material = sand.clone();
  material.vertexColors = true; material.alphaHash = true; material.transparent = false;
  material.polygonOffset = true; material.polygonOffsetFactor = -2; material.polygonOffsetUnits = -2;
  material.userData = { ...sand.userData, beach: true };
  return material;
}

// A strip laid in a slab's frame faces the way the slab's top does; turned over by its frame, it is turned back.
function faceUp(geometry, node) {
  const at = geometry.attributes.position, index = geometry.index;
  if (!index || index.count < 3) return;
  node.updateWorldMatrix(true, false);
  const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(at, index.getX(k)).applyMatrix4(node.matrixWorld));
  if (new THREE.Vector3().crossVectors(b.sub(a), c.sub(a)).y >= 0) return;
  const list = index.array;
  for (let i = 0; i < list.length; i += 3) [list[i + 1], list[i + 2]] = [list[i + 2], list[i + 1]];
  index.needsUpdate = true;
  geometry.computeVertexNormals();
}

// The land and its bank, as attributes in the slab's frame: metres across and along, and out of its level top.
function landGeometry(slab, { height, metre, cell, tile, cliff, salt }) {
  const spread = slab.thick * .3 + .6 * metre;
  const { points, triangles, rim } = topMesh(slab.polygon, cell), position = [], uv = [], index = [...triangles], shift = [hash(slab.origin.x, slab.origin.z, 1), hash(slab.origin.x, slab.origin.z, 2)];
  const lift = new Float32Array(points.length);
  points.forEach(([x, y], i) => { lift[i] = height(x, y); position.push(x, y, lift[i]); uv.push(x / tile + shift[0], y / tile + shift[1]); });
  const thick = slab.thick, sink = thick > 1e-6 ? Math.max(.6 * metre, thick * .05) : 0;
  let wall = null;
  if (thick > 1e-6 && rim.length >= 3) {
    const loop = rim.map(id => points[id]), tops = rim.map(id => lift[id]);
    if (cliff) wall = cliffGeometry(slab, loop, tops, { metre, salt, drop: thick, sink, spread });
    // The ground comes over the edge and down: all the way as a bank, or a hand's breadth as the turf that overhangs a rock face.
    const fall = cliff ? Math.min(.45 * metre, thick * .5) : thick + sink, rows = cliff ? 2 : Math.min(8, Math.max(2, Math.round(thick / cell) + 1)), feet = [];
    let previous = rim;
    for (let r = 1; r <= rows; r++) {
      const f = r / rows, row = [];
      loop.forEach((at, i) => {
        const before = loop[(i + loop.length - 1) % loop.length], after = loop[(i + 1) % loop.length], along = [after[0] - before[0], after[1] - before[1]], long = Math.hypot(...along) || 1;
        const { out, run } = runOut(slab, at), face = out ?? [along[1] / long, -along[0] / long], reach = cliff ? .1 * metre : Math.min(run, thick * 1.4);
        // A bank rounds over at its shoulder, steepens, and is never quite the same from one stride to the next.
        const wander = cliff ? 0 : (noise((at[0] + face[0] * f) / (2.5 * metre), (at[1] + face[1] * f) / (2.5 * metre), salt + 8) - .5) * Math.min(reach, .6 * metre) * Math.sin(Math.PI * f);
        const far = Math.max(0, Math.min(reach, reach * f ** .8 + wander)), x = at[0] + face[0] * far, y = at[1] + face[1] * far, slant = Math.hypot(far, (cliff ? fall : tops[i] + fall) * f);
        row.push(position.length / 3);
        position.push(x, y, tops[i] - (cliff ? fall : tops[i] + fall) * (.2 * f + .8 * f * f));
        // Mapped as if it were laid out flat beyond the edge, so the ground on it is not stretched.
        uv.push((at[0] + face[0] * slant) / tile + shift[0], (at[1] + face[1] * slant) / tile + shift[1]);
        if (r === rows) feet.push([x, y]);
      });
      for (let i = 0; i < row.length; i++) { const j = (i + 1) % row.length; index.push(previous[i], row[i], row[j], previous[i], row[j], previous[j]); }
      previous = row;
    }
    // Its underside, for an island that hangs in the air.
    const base = position.length / 3;
    for (const [x, y] of (cliff ? loop.map(at => { const { out, run } = runOut(slab, at); return out ? [at[0] + out[0] * Math.min(run, spread), at[1] + out[1] * Math.min(run, spread)] : at; }) : feet)) { position.push(x, y, -thick - sink); uv.push(x / tile + shift[0], y / tile + shift[1]); }
    const floor = []; for (let i = 0; i < loop.length; i++) floor.push(new THREE.Vector2(position[(base + i) * 3], position[(base + i) * 3 + 1]));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(floor, [])) index.push(base + i, base + k, base + j);
  }
  return { position, uv, index, wall, tops: points.length };
}

// From the slab's frame to the mesh's own coordinates.
function inMesh(slab, { position, uv, color, index }) {
  const out = new Float32Array(position.length), { first, second, up, c1, c2, m1, m2, mu, level, sign } = slab;
  for (let i = 0; i < position.length; i += 3) { out[i + first] = c1 + position[i] / m1; out[i + second] = c2 + position[i + 1] / m2; out[i + up] = level + sign * position[i + 2] / mu; }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, color.length === position.length / 3 * 4 ? 4 : 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

// ── The scene ────────────────────────────────────────────────────────────────

const fields = new WeakMap(), lands = new WeakMap();

/** The land a mesh was made into: { height(x, z), level(x, z), kind }, heights in the world, null off its ground. Null for anything else. */
export const terrainOf = node => fields.get(node) ?? null;

/**
 * The land under a scene: (x, z, near, reach) => the height of shaped ground
 * there, or null where there is none. Where grounds lie over each other the
 * one whose level is nearest `near` answers (and none that was drawn further
 * than `reach` from it), or the highest when `near` is not given. Its `rise`
 * (same arguments) is how far that ground stands above the level it was drawn
 * at, 0 where there is none: what something standing there is to be moved by.
 */
export function terrainUnder(root) {
  const all = lands.get(root) ?? [];
  if (!all.length) return null;
  const found = (x, z, near, reach) => {
    let best = null, off = Infinity;
    for (const land of all) {
      const y = land.height(x, z);
      if (y === null) continue;
      const level = land.level(x, z), apart = near === null ? -y : Math.abs(level - near);
      if (apart < off && (near === null || apart <= reach)) { off = apart; best = [y, level]; }
    }
    return best;
  };
  const under = (x, z, near = null, reach = Infinity) => found(x, z, near, reach)?.[0] ?? null;
  under.rise = (x, z, near = null, reach = 3) => { const at = found(x, z, near, reach); return at ? at[0] - at[1] : 0; };
  return under;
}

/**
 * Makes land of every slab of natural ground under `root`: each mesh marked
 * `userData.groundFrom` (grass, sand, earth, snow, forest floor or rock) with
 * a flat top. Its top is given relief, its side a bank or a rock face, and
 * what stands on it is kept on it: whatever is built there keeps a level pad,
 * and trees, rocks and anything no wider than a few metres are moved up or
 * down with the land under them. `paths` are footpath strips still lying on
 * the ground ([{ node, axes }], from findPathStrips): the land is worn down
 * along them. `make` is a rock maker for the stone of a cliff; `scale` the
 * size of a metre; `calm` how much of its relief the land keeps (landCalm).
 * `round` (on by default) takes the square corners off rock that was drawn as
 * a box; `vary(material)` is given the stone of each rock face, to break the
 * repeat of its photograph (varyGround).
 * `coarse` is how wide the land is cut against the cell it was tuned at (1),
 * for the performance setting (renderQuality.GEOMETRY): the same land in
 * fewer or more triangles.
 * Returns { land, cliffs, moved, scree }: the slabs made into land, the rock
 * faces raised, the things carried with the land, the blocks laid at the feet
 * of cliffs.
 */
export function shapeTerrain(root, { scale = 1, make = null, paths = [], calm = 1, round = true, vary = null, coarse = 1, sand = null } = {}) {
  root.updateWorldMatrix(true, true);
  const metre = scale, done = { land: 0, cliffs: 0, moved: 0, scree: 0 }, slabs = [], waters = [], solids = [], copies = [], strips = new Set(paths.map(path => path.node));
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root) || node.name === 'water_horizon' || under(node, root, at => at.userData?.cover)) return;
    const material = single(node);
    if (waterUniforms(material)) { waters.push({ node, box: worldBox(node) }); return; }
    if (node.userData?.isWaterfall || node.userData?.excludeFromBBox || strips.has(node)) return;
    if (LAND[node.userData?.groundFrom] && !under(node, root, at => at.userData?.world || at.userData?.engineBuilt)) { const slab = slabOf(node, { steep: node.userData.groundFrom === 'rock' }); if (slab) { slabs.push(slab); return; } }
    if (node.isInstancedMesh) copies.push(node); else if (!node.isSkinnedMesh) solids.push({ node, box: worldBox(node) });
  });
  if (!slabs.length) return done;

  const whole = new THREE.Box3();
  for (const slab of slabs) {
    slab.kind = slab.node.userData.groundFrom; slab.box = worldBox(slab.node);
    whole.union(slab.box);
  }
  // Which ground a place stands on: the one whose level top is nearest under it.
  const band = [.45 * metre, .7 * metre];
  const groundAt = (x, z, y, above = band[1]) => {
    let best = null, off = Infinity;
    for (const slab of slabs) {
      if (x < slab.box.min.x || x > slab.box.max.x || z < slab.box.min.z || z > slab.box.max.z) continue;
      const [fx, fy, top] = onSlab(slab, x, z);
      if (y < top - band[0] || y > top + above || !within(slab.polygon, fx, fy)) continue;
      if (Math.abs(y - top) < off) { off = Math.abs(y - top); best = slab; }
    }
    return best;
  };
  const touches = (box, above = band[1]) => slabs.some(slab => box.max.x >= slab.box.min.x && box.min.x <= slab.box.max.x && box.max.z >= slab.box.min.z && box.min.z <= slab.box.max.z
    && box.min.y <= slab.box.max.y + above && box.max.y >= slab.box.max.y - band[0]);
  const extent = Math.max(whole.max.x - whole.min.x, whole.max.z - whole.min.z) / metre, salt = Math.abs(Math.round(whole.min.x * 3.1 + whole.min.z * 7.7 + extent * 13)) % 9973 + 1;
  // How high this land may come to stand: whatever is built lower than that over the ground keeps the ground under it down.
  const over = (landRise(extent) * 1.3 + .6) * metre;

  // Which copies are growth, and where each one stands.
  const growth = [], rooted = [], matrix = new THREE.Matrix4(), place = new THREE.Vector3();
  for (const node of copies) {
    if (!(GROWS.test(node.name) || under(node, root, at => GROWS.test(at.name)))) continue;
    growth.push(node);
    for (let i = 0; i < Math.min(node.count, 20000); i++) { node.getMatrixAt(i, matrix); place.setFromMatrixPosition(matrix).applyMatrix4(node.matrixWorld); rooted.push(new THREE.Box3(new THREE.Vector3(place.x - .3 * metre, place.y, place.z - .3 * metre), new THREE.Vector3(place.x + .3 * metre, place.y, place.z + .3 * metre))); }
  }
  // Which sides stand as rock: the ones that are high over whatever lies under them, be it other ground, water or nothing.
  const beside = (slab, box) => !(box.max.x < slab.box.min.x - metre || box.min.x > slab.box.max.x + metre || box.max.z < slab.box.min.z - metre || box.min.z > slab.box.max.z + metre);
  for (const slab of slabs) {
    let floor = slab.box.max.y - slab.thick;
    for (const water of waters) if (water.box.max.y < slab.box.max.y && beside(slab, water.box)) floor = Math.max(floor, water.box.max.y);
    for (const other of slabs) if (other !== slab && other.box.max.y < slab.box.max.y - .3 * metre && beside(slab, other.box)) floor = Math.max(floor, other.box.max.y);
    const exposed = (slab.box.max.y - floor) / metre;
    slab.floor = floor;
    slab.cliff = slab.thick > 1e-6 && (slab.kind === 'rock' ? exposed >= .8 : slab.kind !== 'sand' && exposed >= CLIFF_FROM);
  }
  // A cliff's edge is broken into bays and gullies, wherever nothing stands near it.
  if (slabs.some(slab => slab.cliff)) {
    const stands = [...rooted];
    for (const { box } of solids) if (touches(box, over)) stands.push(box);
    for (const node of copies) if (!growth.includes(node)) stands.push(worldBox(node));
    for (const water of waters) if (touches(water.box)) stands.push(water.box);
    for (const key of ['entry', 'exit', 'spawn']) { const mark = root.userData?.[key]; if (mark && Number.isFinite(mark.x) && Number.isFinite(mark.z)) stands.push(new THREE.Box3(new THREE.Vector3(mark.x - metre, 0, mark.z - metre), new THREE.Vector3(mark.x + metre, 0, mark.z + metre))); }
    const held = keepField(whole, stands, metre);
    for (const slab of slabs) if (slab.cliff) {
      // Rock drawn as a box loses its square corners first.
      if (round && slab.polygon.length === 4 && !slab.reach.round) slab.polygon = cornered(slab.polygon);
      slab.polygon = embayed(slab, held, { metre, salt });
    }
    // Turf laid over the whole top of a cliff ends where the cliff ends.
    for (const slab of slabs) {
      if (slab.cliff || slab.thick > .6 * metre) continue;
      const base = slab.box.max.y - slab.thick, cap = slabs.find(other => other.cliff && other.box.max.y >= base - .35 * metre && other.box.max.y <= slab.box.max.y + .05 * metre
        && ['x', 'z'].every(axis => Math.abs(other.box.min[axis] - slab.box.min[axis]) <= 1.5 * metre && Math.abs(other.box.max[axis] - slab.box.max[axis]) <= 1.5 * metre));
      if (!cap) continue;
      const edge = cap.polygon.map(([x, y]) => { const at = cap.origin.clone().addScaledVector(cap.x, x).addScaledVector(cap.y, y).sub(slab.origin); return [at.dot(slab.x), at.dot(slab.y)]; });
      let area = 0;
      for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) area += edge[j][0] * edge[i][1] - edge[i][0] * edge[j][1];
      slab.polygon = area < 0 ? edge.reverse() : edge;
    }
  }
  // Where land ends at water that lies a little below it, it goes down to the water: a shore, not a kerb.
  // Land that stands in the open sea and is not a cliff comes down to it from higher up: a beach, which the sea's shallows
  // run out from. A pond's bank stays a bank.
  for (const slab of slabs) {
    if (slab.cliff) continue;
    const near = waters.filter(water => water.box.max.y < slab.box.max.y + .02 * metre && water.box.max.y > slab.box.max.y - (openSea(water.node) ? CLIFF_FROM : 1.6) * metre && beside(slab, water.box));
    if (!near.length) continue;
    const open = [];
    const wet = slab.polygon.map((a, i) => {
      const b = slab.polygon[(i + 1) % slab.polygon.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // Outwards is to the right of the way round.
      const at = slab.origin.clone().addScaledVector(slab.x, (a[0] + b[0]) / 2 + (b[1] - a[1]) / long * metre).addScaledVector(slab.y, (a[1] + b[1]) / 2 - (b[0] - a[0]) / long * metre);
      const water = near.find(water => at.x >= water.box.min.x && at.x <= water.box.max.x && at.z >= water.box.min.z && at.z <= water.box.max.z);
      open.push(!!water && openSea(water.node));
      return water?.box.max.y ?? null;
    });
    if (wet.some(level => level !== null)) { slab.wet = wet; if (open.some(Boolean)) { slab.open = open; slab.beachReach = Math.max(3.2 * metre, Math.min(slab.box.max.x - slab.box.min.x, slab.box.max.z - slab.box.min.z) * .22); } }
  }
  // Ground that is tended keeps its level, and so does the land for a few strides around it.
  const tended = slabs.filter(slab => TENDED.test(String(slab.node.name).toLowerCase())).map(slab => slab.box), kept = tended.length ? keepField(whole, tended, metre) : null;
  const calmAt = (x, z) => calm * (kept ? .12 + .88 * ramp(0, 8, kept(x, z)) : 1);

  // What is built together stands together: parts whose bounds touch are one thing, and ride or stay as one.
  const group = solids.map((_, i) => i), find = i => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  if (solids.length <= 5000) {
    const lot = RIDES * metre, cells = new Map(), slack = .05 * metre;
    solids.forEach(({ box }, i) => {
      // Something as broad as a building is not a part of anything else here: it is looked up by whatever touches it.
      if (box.max.x - box.min.x > lot * 6 || box.max.z - box.min.z > lot * 6) return;
      for (let c = Math.floor(box.min.x / lot); c <= Math.floor(box.max.x / lot); c++) for (let r = Math.floor(box.min.z / lot); r <= Math.floor(box.max.z / lot); r++) {
        const key = `${c},${r}`, list = cells.get(key) ?? cells.set(key, []).get(key);
        for (const j of list) { const other = solids[j].box; if (box.min.x <= other.max.x + slack && box.max.x >= other.min.x - slack && box.min.y <= other.max.y + slack && box.max.y >= other.min.y - slack && box.min.z <= other.max.z + slack && box.max.z >= other.min.z - slack) group[find(i)] = find(j); }
        list.push(i);
      }
    });
    const broad = solids.map((solid, i) => i).filter(i => solids[i].box.max.x - solids[i].box.min.x > lot * 6 || solids[i].box.max.z - solids[i].box.min.z > lot * 6);
    solids.forEach(({ box }, i) => { for (const j of broad) { const other = solids[j].box; if (i !== j && box.min.x <= other.max.x + slack && box.max.x >= other.min.x - slack && box.min.y <= other.max.y + slack && box.max.y >= other.min.y - slack && box.min.z <= other.max.z + slack && box.max.z >= other.min.z - slack) group[find(i)] = find(j); } });
  }
  const things = new Map();
  solids.forEach((solid, i) => { const key = find(i), thing = things.get(key) ?? things.set(key, { box: new THREE.Box3(), parts: [] }).get(key); thing.box.union(solid.box); thing.parts.push(solid); });

  const prints = [], riders = [], pads = [];
  for (const thing of things.values()) {
    // What it stands on is its foot: a tree is as wide as its trunk here, a stall as wide as its posts stand apart.
    const foot = new THREE.Box3();
    for (const part of thing.parts) if (part.box.min.y <= thing.box.min.y + .5 * metre) foot.union(part.box);
    const size = foot.getSize(new THREE.Vector3()), centre = foot.getCenter(new THREE.Vector3());
    // Small things ride, and so does what hangs in the air within reach of the ground: a coin, a lantern, a bird.
    const ground = solids.length <= 5000 && Math.max(size.x, size.z) <= RIDES * metre ? groundAt(centre.x, centre.z, thing.box.min.y, 3 * metre) : null;
    if (ground) {
      riders.push({ thing, ground, x: centre.x, z: centre.z });
      // Under anything broader than a post the land is level at the height it carries it to, and eases away around it:
      // level out to its corners, or the ground would come up through the edge of a blanket or the floor of a shed.
      const radius = Math.hypot(size.x, size.z) * .5 + .1 * metre;
      if (radius > .5 * metre && thing.box.min.y <= onSlab(ground, centre.x, centre.z)[2] + band[1]) pads.push({ x: centre.x, z: centre.z, r: radius, at: new Map() });
    } else {
      // What is built keeps the ground level under it, and so does what it shelters: under a roof the land is a floor,
      // whether or not a floor was drawn, so no turf comes up inside a house whose walls stand on the grass.
      const stands = thing.parts.filter(part => touches(part.box, over));
      for (const part of stands) prints.push(part.box);
      if (stands.length) for (const part of thing.parts) {
        const box = part.box;
        if (stands.includes(part) || box.min.y > thing.box.min.y + SHELTERS * metre || Math.min(box.max.x - box.min.x, box.max.z - box.min.z) < metre) continue;
        const shelter = new THREE.Box3(new THREE.Vector3(Math.max(box.min.x, foot.min.x), box.min.y, Math.max(box.min.z, foot.min.z)), new THREE.Vector3(Math.min(box.max.x, foot.max.x), box.max.y, Math.min(box.max.z, foot.max.z)));
        if (shelter.min.x < shelter.max.x && shelter.min.z < shelter.max.z) prints.push(shelter);
      }
    }
  }
  const soft = 1.5 * metre, yard = 8 * metre, padsIn = new Map();
  for (const pad of pads) for (let c = Math.floor((pad.x - pad.r - soft * 3) / yard); c <= Math.floor((pad.x + pad.r + soft * 3) / yard); c++) for (let r = Math.floor((pad.z - pad.r - soft * 3) / yard); r <= Math.floor((pad.z + pad.r + soft * 3) / yard); r++) {
    const key = `${c},${r}`; (padsIn.get(key) ?? padsIn.set(key, []).get(key)).push(pad);
  }
  // Water lying on the ground keeps its bed level; so does a strip of copies that are not growth.
  for (const water of waters) if (!water.node.getObjectByName('water_horizon') && touches(water.box)) prints.push(water.box);
  for (const node of copies) if (!growth.includes(node)) { const box = worldBox(node); if (touches(box, over)) prints.push(box); }
  for (const key of ['entry', 'exit', 'spawn']) {
    const mark = root.userData?.[key];
    if (mark && Number.isFinite(mark.x) && Number.isFinite(mark.z)) prints.push(new THREE.Box3(new THREE.Vector3(mark.x - 1.2 * metre, -Infinity, mark.z - 1.2 * metre), new THREE.Vector3(mark.x + 1.2 * metre, Infinity, mark.z + 1.2 * metre)));
  }
  const free = keepField(whole, prints, metre);

  // Footpaths, as the lines they run along.
  const lanes = paths.map(({ node, axes }) => {
    const box = node.geometry.boundingBox ?? (node.geometry.computeBoundingBox(), node.geometry.boundingBox), extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3()).applyMatrix4(node.matrixWorld);
    const way = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, axes.long), side = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, axes.wide);
    return { x: centre.x, z: centre.z, dx: way.x / (way.length() || 1), dz: way.z / (way.length() || 1), half: extent.getComponent(axes.long) * way.length() / 2, wide: extent.getComponent(axes.wide) * side.length() / 2 };
  });
  const pathAt = (x, z) => {
    let nearest = Infinity;
    for (const lane of lanes) { const u = (x - lane.x) * lane.dx + (z - lane.z) * lane.dz, v = -(x - lane.x) * lane.dz + (z - lane.z) * lane.dx; nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(u) - lane.half), Math.max(0, Math.abs(v) - lane.wide))); }
    return nearest / metre;
  };

  const made = [], cliffs = [];
  // What lies on other ground goes last, and takes the height of what it lies on.
  slabs.sort((one, other) => other.thick - one.thick);
  for (const slab of slabs) {
    const node = slab.node, from = node.geometry;
    let area = 0;
    for (let i = 0, j = slab.polygon.length - 1; i < slab.polygon.length; j = i++) area += (slab.polygon[j][0] * slab.polygon[i][1] - slab.polygon[i][0] * slab.polygon[j][1]) / 2;
    const cell = Math.max(.6 * metre, Math.sqrt(Math.abs(area) / 14000), slab.span / 220) * Math.min(2.5, Math.max(.6, coarse)), base = slab.box.max.y - slab.thick;
    // What the land may not sink below: its own underside, and any water it stands in.
    let deep = slab.thick > 1e-6 ? slab.thick * .75 : Infinity;
    // A water whose bed is sounded is calm over land (soundWater); any other heaves as high as its swell, and the land
    // stays above its crests.
    for (const water of waters) if (water.box.max.y < slab.box.max.y && beside(slab, water.box)) deep = Math.min(deep, slab.box.max.y - water.box.max.y - .15 * metre - (waterUniforms(single(water.node))?.uWaterBedMap?.value ? 0 : waterSwell(water.node) * Math.max(1e-6, water.node.matrixWorld.getMaxScaleOnAxis())));
    let carrier = null;
    for (const other of slabs) {
      if (other === slab || !other.rise || !beside(slab, other.box)) continue;
      // A lawn laid on an island is the island's to shape.
      if (slab.thick <= .6 * metre && other.box.max.y >= base - .35 * metre && other.box.max.y <= slab.box.max.y + .05 * metre && (!carrier || other.thick > carrier.thick)) carrier = other;
    }
    deep = Math.max(0, deep / metre);
    const raw = (wx, wz, fx, fy) => landHeight(wx / metre, wz / metre, { kind: slab.kind, extent, free: free(wx, wz), path: lanes.length ? pathAt(wx, wz) : Infinity, edge: slab.kind === 'grass' ? Infinity : edgeOf(slab.polygon, fx, fy) / metre, calm: calmAt(wx, wz), salt, cell: cell / metre });
    const own = (wx, wz, fx, fy) => {
      let h = raw(wx, wz, fx, fy);
      const close = padsIn.get(`${Math.floor(wx / yard)},${Math.floor(wz / yard)}`);
      if (close) for (const pad of close) {
        // Level as far as it stands, and no less far than the mesh can show.
        const away = Math.hypot(wx - pad.x, wz - pad.z), flat = Math.min(pad.r + soft * 2, Math.max(pad.r + cell, cell * 1.45));
        if (away >= flat + soft) continue;
        let held = pad.at.get(slab);
        if (held === undefined) { const [px, py] = onSlab(slab, pad.x, pad.z); held = raw(pad.x, pad.z, px, py); pad.at.set(slab, held); }
        h += (held - h) * (1 - ramp(flat, flat + soft, away));
      }
      // Sinking is held gently to what lies under the land: it comes near, and never through.
      h = (h < 0 && Number.isFinite(deep) ? (deep > 1e-6 ? -deep * (1 - Math.exp(h / deep)) : 0) : h) * metre;
      // At a shore it slopes down over a few strides and goes under by a hand.
      if (slab.wet) {
        const [edge, side] = edgeNear(slab.polygon, fx, fy), water = slab.wet[side];
        // A beach is as long as its fall needs to be gentle; a bank, a few strides.
        const under = water === null ? 0 : (water - onSlab(slab, wx, wz)[2]) * slab.n.y - .12 * metre, run = slab.open?.[side] ? Math.min(slab.beachReach, Math.max(3.2 * metre, -under * BEACH_RUN)) : 3.2 * metre;
        if (water !== null && edge < run && under < h) h += (under - h) * (1 - ramp(0, run, edge));
      }
      return h;
    };
    const rise = (wx, wz) => {
      if (carrier) { const [cx, cy] = onSlab(carrier, wx, wz); if (within(carrier.polygon, cx, cy)) return carrier.rise(wx, wz); }
      const [fx, fy] = onSlab(slab, wx, wz);
      return own(wx, wz, fx, fy);
    };
    const height = (fx, fy) => { const at = slab.origin.clone().addScaledVector(slab.x, fx).addScaledVector(slab.y, fy); return rise(at.x, at.z); };
    // The land as it is laid: what the mesh stands at between its points, so that what is set on it is set on the mesh.
    let gx = Infinity, gy = Infinity;
    for (const [x, y] of slab.polygon) { gx = Math.min(gx, x); gy = Math.min(gy, y); }
    const known = new Map(), corner = (c, r) => { const key = c * 100003 + r; let h = known.get(key); if (h === undefined) { h = height(gx + c * cell, gy + r * cell); known.set(key, h); } return h; };
    const laid = (wx, wz) => {
      const [fx, fy] = onSlab(slab, wx, wz), u = (fx - gx) / cell, v = (fy - gy) / cell, c = Math.floor(u), r = Math.floor(v), s = u - c, t = v - r;
      const a = corner(c, r), b = corner(c + 1, r), d = corner(c + 1, r + 1), e = corner(c, r + 1);
      if ((r + c) % 2) return s >= t ? a + (b - a) * s + (d - b) * t : a + (d - e) * s + (e - a) * t;
      return s + t <= 1 ? a + (b - a) * s + (e - a) * t : d + (e - d) * (1 - s) + (b - d) * (1 - t);
    };
    const cliff = slab.cliff;
    const tile = (slab.kind === 'rock' ? 2 * metre : single(node)?.userData?.span ?? 5 * metre);
    const parts = landGeometry(slab, { height, metre, cell, tile, cliff, salt });
    if (parts.index.length < 3) continue;
    const geometry = inMesh(slab, parts);
    geometry.name = from.name;
    // The outline it has, for whoever asks where this ground ends; mapped by the metre already.
    const outline = { axes: [slab.first, slab.second], points: slab.polygon.flatMap(([x, y]) => [+(slab.c1 + x / slab.m1).toFixed(4), +(slab.c2 + y / slab.m2).toFixed(4)]) };
    geometry.userData = { ...from.userData, shaped: true, outline, landform: slab.kind, texelFit: true };
    node.geometry = geometry;
    node.userData.landform = slab.kind; node.castShadow = true; node.receiveShadow = true;
    // Where it comes down to the open sea it is sand, from under the water to a few strides up the shore.
    if (sand && slab.open && !cliff && !NO_BEACH.has(slab.kind)) {
      const beach = beachGeometry(slab, height, { metre, tile, salt });
      if (beach) {
        const shore = new THREE.Mesh(inMesh(slab, beach), beachMaterial(sand));
        faceUp(shore.geometry, node);
        shore.geometry.userData = { landform: 'sand', texelFit: true };
        shore.name = `${node.name || 'ground'}_beach`; shore.userData = { engineBuilt: true, landform: 'sand', groundFrom: 'sand', beach: true };
        shore.receiveShadow = true;
        node.add(shore); shore.updateWorldMatrix(true, false);
        done.beaches = (done.beaches ?? 0) + 1;
      }
    }
    if (parts.wall) {
      const stone = slab.kind === 'rock' ? make?.material?.(node.userData.rockColor ?? 0x8b867a, { green: !!node.userData.rockGreen, shaded: true }) : make?.material?.(slab.kind === 'snow' ? 0x8d8f94 : 0x8b867a, { green: slab.kind === 'grass' || slab.kind === 'forest', shaded: true });
      const wall = new THREE.Mesh(inMesh(slab, parts.wall), stone ?? new THREE.MeshStandardMaterial({ color: 0x8b867a, roughness: .95, vertexColors: true }));
      vary?.(wall.material);
      wall.geometry.userData = { landform: 'cliff', texelFit: true };
      wall.name = `${node.name || 'ground'}_cliff`; wall.userData.engineBuilt = true; wall.userData.landform = 'cliff'; wall.castShadow = true; wall.receiveShadow = true;
      node.add(wall); wall.updateWorldMatrix(true, false);
      done.cliffs++;
      // Where its foot stands, for the stone that has come down from it.
      const feet = parts.wall.position, each = Math.round(feet.length / 3 / (parts.wall.columns + 1));
      for (let c = 0; c < parts.wall.columns; c++) { const i = (c * each + each - 1) * 3, lean = (c * each + Math.max(0, each - 4)) * 3; cliffs.push({ slab, foot: [feet[i], feet[i + 1]], above: [feet[lean], feet[lean + 1]] }); }
    }
    const field = {
      kind: slab.kind,
      level: (x, z) => onSlab(slab, x, z)[2],
      // A slab that leans is raised along its own normal: that much, seen from above, is more by the lean.
      height: (x, z) => { if (x < slab.box.min.x || x > slab.box.max.x || z < slab.box.min.z || z > slab.box.max.z) return null; const [fx, fy, top] = onSlab(slab, x, z); return within(slab.polygon, fx, fy) ? top + laid(x, z) / slab.n.y : null; },
    };
    fields.set(node, field); made.push(field);
    slab.rise = rise; slab.laid = laid; slab.field = field;
    done.land++;
  }
  lands.set(root, made);

  // Stone that has come down from a cliff lies at its foot, on whatever land is under it.
  if (cliffs.length && make?.geometry && make?.material) {
    const fallen = [], limit = 500, every = Math.max(1, Math.ceil(cliffs.length / limit / 2.4));
    cliffs.forEach(({ slab, foot, above }, i) => {
      if (i % every || fallen.length >= limit || hash(i, slab.origin.x, salt + 41) > .42) return;
      let out = [foot[0] - above[0], foot[1] - above[1]];
      const far = Math.hypot(...out);
      if (far < 1e-4) { out = runOut(slab, foot).out; if (!out) return; } else out = [out[0] / far, out[1] / far];
      // Most of it lies against the face, and a few blocks have rolled out.
      const size = (hash(i, 1, salt + 42) < .14 ? 1.5 + hash(i, 2, salt + 42) * 1.4 : .35 + hash(i, 2, salt + 42) * .85) * metre, away = (hash(i, 3, salt + 42) ** 2 * 4.5 - .3) * metre + size * .3;
      const at = slab.origin.clone().addScaledVector(slab.x, foot[0] + out[0] * away).addScaledVector(slab.y, foot[1] + out[1] * away);
      let rest = null;
      for (const field of made) { if (field === slab.field) continue; const y = field.height(at.x, at.z); if (y !== null && y < slab.box.max.y - 1.2 * metre && (rest === null || y > rest)) rest = y; }
      if (rest === null || free(at.x, at.z) < .6 || waters.some(water => at.x >= water.box.min.x && at.x <= water.box.max.x && at.z >= water.box.min.z && at.z <= water.box.max.z && Math.abs(water.box.max.y - rest) < 1.5 * metre)) return;
      fallen.push({ at: at.setY(rest + size * .16), size, turn: hash(i, 4, salt + 42) * Math.PI * 2, tip: (hash(i, 5, salt + 42) - .5) * .5, kind: i % 4, green: slab.kind === 'grass' || slab.kind === 'forest' });
    });
    if (fallen.length) {
      const scree = new THREE.Group(), compose = new THREE.Matrix4(), turn = new THREE.Quaternion(), lean = new THREE.Euler();
      scree.name = 'cliff_scree'; scree.userData.cover = true; scree.userData.engineBuilt = true;
      for (let kind = 0; kind < 4; kind++) {
        const some = fallen.filter(rock => rock.kind === kind);
        if (!some.length) continue;
        const lot = new THREE.InstancedMesh(make.geometry({ size: [1, [.62, .8, .55, .7][kind], [.85, .7, 1, .6][kind]], seed: kind + 51, detail: 2, metre }), make.material(0x8b867a, { green: some[0].green }), some.length);
        some.forEach((rock, index) => lot.setMatrixAt(index, compose.compose(rock.at, turn.setFromEuler(lean.set(rock.tip, rock.turn, rock.tip * .6)), new THREE.Vector3(rock.size / metre, rock.size / metre, rock.size / metre))));
        lot.name = 'rocks'; lot.instanceMatrix.needsUpdate = true; lot.castShadow = true; lot.receiveShadow = true;
        lot.computeBoundingBox(); lot.computeBoundingSphere();
        scree.add(lot);
      }
      scree.applyMatrix4(root.matrixWorld.clone().invert());
      root.add(scree); done.scree = fallen.length;
    }
  }

  // What stands on the land goes up and down with it.
  const lifted = (object, dy) => {
    if (Math.abs(dy) < 1e-6) return;
    const at = object.getWorldPosition(new THREE.Vector3()); at.y += dy;
    object.position.copy(object.parent ? object.parent.worldToLocal(at) : at); object.updateWorldMatrix(false, true);
  };
  const solid = new Set(solids.map(part => part.node));
  for (const { thing, ground, x, z } of riders) {
    if (!ground.laid) continue;
    const dy = ground.laid(x, z) / ground.n.y, members = new Set(thing.parts.map(part => part.node));
    // A thing built as a group goes as the group: whoever placed it there (a game, an editor) finds it where it now stands.
    let whole = null;
    for (let at = thing.parts[0].node.parent; at && at !== root; at = at.parent) {
      let count = 0, only = true;
      at.traverse(node => { if (solid.has(node)) { count++; if (!members.has(node)) only = false; } });
      if (!only) break;
      if (count === members.size) whole = at;
    }
    if (whole) lifted(whole, dy);
    else for (const part of thing.parts) if (!under(part.node.parent ?? root, root, at => members.has(at)) && !(part.node.parent && members.has(part.node.parent))) lifted(part.node, dy);
    if (Math.abs(dy) > 1e-6) done.moved++;
  }
  const delta = new THREE.Vector3();
  for (const node of growth) {
    const linear = new THREE.Matrix3().setFromMatrix4(node.matrixWorld.clone().invert());
    let changed = false;
    for (let i = 0; i < Math.min(node.count, 20000); i++) {
      node.getMatrixAt(i, matrix); place.setFromMatrixPosition(matrix).applyMatrix4(node.matrixWorld);
      // Growth is rooted wherever its copy is hung from: a crown set at the height of its boughs stands on the ground under it.
      const ground = groundAt(place.x, place.z, place.y, 40 * metre);
      if (!ground?.laid) continue;
      delta.set(0, ground.laid(place.x, place.z) / ground.n.y, 0).applyMatrix3(linear);
      matrix.elements[12] += delta.x; matrix.elements[13] += delta.y; matrix.elements[14] += delta.z;
      node.setMatrixAt(i, matrix); changed = true;
    }
    if (changed) { node.instanceMatrix.needsUpdate = true; node.computeBoundingBox(); node.computeBoundingSphere(); done.moved++; }
  }
  return done;
}
