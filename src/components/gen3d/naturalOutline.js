// Nothing natural is a perfect square. A model asked for an island, a meadow
// or a pond reaches for a box or a plane, and the level ends in four straight
// edges and four right angles. Here the natural ground and the natural water
// of a scene are given an outline of their own: the rectangle they were drawn
// as, with its corners rounded off and its sides wandering in and out, always
// inside what was drawn, and never drawn back from under anything that stands
// on it. What is built stays as built: a pool, a canal, a court, a lawn hemmed
// by its kerb. A brief that asks for a square gets its square.

import * as THREE from 'three';
import { waterUniforms, relayWater } from './water.js';
import { findPlainGround } from './sceneUpgrade.js';

const SQUARED = new RegExp([
  // "a square island", "rectangular pond", "perfectly square lawn"
  // ("A town square by a lake" names a place and then a lake: the words between a shape and what it shapes are never linking words.)
  '(?<!\\b(?:town|market|village|city|public|main|central|church|old)\\s)\\b(?:square|rectangular|rectangle|cubic|boxy)(?:[\\s-]shaped)?\\s+(?:(?!(?:by|with|near|next|beside|at|on|in|of|and|or|a|an|the|to|from|over|facing|around|along|above|beyond)\\b)[a-z-]+\\s+){0,2}?(?:island|isle|islet|land|landmass|lake|pond|pool|lagoon|lawn|field|meadow|plot|garden|park|sea|ocean|ground|terrain|map|world|level|platform|plateau|base|water|river|moat|beach|clearing|patch|tile)s?\\b',
  '\\b(?:shaped like|in the shape of|shape of|form of)\\s+an?\\s+(?:perfect\\s+)?(?:square|rectangle|cube|box)\\b', '\\bsquare[\\s-]shaped\\b', '\\bperfect(?:ly)?\\s+(?:square|rectang)',
  '\\b(?:ile|ilot|lac|etang|mare|terrain|jardin|pelouse|champ|plage|mer|sol|carte|niveau|monde|parcelle)\\s+(?:[a-z-]+\\s+){0,2}?(?:carree?s?|rectangulaires?)\\b', '\\ben forme de (?:carre|rectangle|cube)\\b',
  // Ground that is built square, or a world made of squares.
  '\\bchess', '\\bcheckers?\\b', 'checkerboard', '\\bdamier', '\\bechiquier', '\\bgrid\\b', '\\bgrille\\b', '\\btiled?\\b', '\\btiles\\b', 'voxel', 'minecraft', '\\bblocky\\b', '\\bboard\\s?game', '\\bdiorama\\s+(?:box|cube)',
  '\\bfootball', '\\bsoccer', '\\brugby', '\\btennis', '\\bbasketball', '\\bbaseball', '\\bcricket\\b', '\\bstadium', '\\bstade\\b', '\\bpitch\\b', '\\bcourt\\b', '\\bplaying field', '\\bsports? field', '\\bsandbox\\b', '\\bbac a sable',
].join('|'), 'i');
const plain = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Whether a brief asks for land or water with straight edges: "a square
 * island", a chessboard, a football pitch, a world of tiles. Only then is
 * natural ground left as the rectangle it was drawn as.
 */
export const asksForSquare = text => SQUARED.test(plain(text));

// Water somebody built the sides of.
const BUILT_WATER = new Set(['pool', 'swimmingpool', 'canal', 'moat', 'fountain', 'basin', 'reservoir', 'harbor', 'harbour', 'dock', 'port', 'tank', 'trough', 'bath', 'aquarium', 'well', 'lock', 'quay',
  'channel', 'aqueduct', 'cistern', 'piscine', 'bassin', 'fontaine', 'douve', 'ecluse', 'quai']);
const words = text => plain(text).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const named = (node, root) => { const found = []; for (let at = node; at && at !== root; at = at.parent) found.push(...words(at.name)); return found; };
const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };
// Part of a world the engine laid out itself, which has its own coast and far ground.
const laidOut = (node, root) => { for (let at = node; at && at !== root; at = at.parent) if (at.userData?.world) return true; return false; };
const hash = (i, salt) => { const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return s - Math.floor(s); };
// How often each swing of the edge comes round, and how much it counts: broad bays first, then the wobble on them.
const SWINGS = [[2, 1], [3, .8], [5, .6], [8, .42], [13, .3], [21, .2], [34, .12]];
const SWING_SUM = SWINGS.reduce((sum, [, weight]) => sum + weight, 0);

/**
 * An outline of its own for a rectangle `a` by `b` (half sizes, in metres),
 * about its centre: rounded at the corners, wandering along the sides, and
 * nowhere outside the rectangle. `band` keeps the two ends straight and lets
 * only the long sides wander: a river that runs off the level. `keep` are
 * points that must stay inside, each [x, y, margin]; `inside(x, y)` says where
 * the outline may lie at all (what a lawn lies on). `wander` is how far the
 * edge may draw in, as a share of half the short side.
 * Returns { points: [[x, y], ...] anticlockwise, clamp(x, y), contains(x, y), drawn }.
 */
export function naturalOutline({ a, b, seed = 1, band = false, keep = [], inside = null, wander = .2, step = 1.5, power = 2.8 } = {}) {
  // Worked out with the long side along x.
  const turned = b > a, A = turned ? b : a, B = turned ? a : b, into = (x, y) => (turned ? [y, x] : [x, y]);
  const half = band ? A : A - B, around = band ? 4 * A : 4 * (A + B), count = Math.min(480, Math.max(48, Math.round(around / Math.max(step, 1e-6))));
  const phases = SWINGS.map((_, i) => hash(i + 1, seed) * Math.PI * 2);
  const swing = t => { let sum = 0; SWINGS.forEach(([turns, weight], i) => { sum += weight * (.5 + .5 * Math.sin(t * turns * Math.PI * 2 + phases[i])); }); return sum / SWING_SUM; };
  // Where the edge of the rectangle is at `t` (0 to 1 around it), and the point of its middle line that edge belongs to.
  const edge = t => {
    if (band) { const u = t * 4 * A; return u < 2 * A ? [A - u, B] : [u - 3 * A, -B]; }
    let u = t * around;
    if (u < B) return [A, u];
    if ((u -= B) < 2 * A) return [A - u, B];
    if ((u -= 2 * A) < 2 * B) return [-A, B - u];
    if ((u -= 2 * B) < 2 * A) return [u - A, -B];
    return [A, u - 2 * A - B];
  };
  const spine = x => Math.min(half, Math.max(-half, x));
  // The share of the way from the middle line to the edge that is kept, sample by sample.
  const reach = new Float32Array(count), edges = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = edge(i / count), s = spine(x), vx = x - s, vy = y;
    const round = band ? 1 : B / Math.pow(Math.pow(Math.abs(vx), power) + Math.pow(Math.abs(vy), power), 1 / power);
    reach[i] = Math.min(1, round) * (1 - wander * swing(i / count));
    edges.push([x, y, s]);
  }
  // Where around the rectangle a point lies, as a sample number, and how far out it is as a share of the way to the edge.
  const place = (px, py) => {
    const s = spine(px), vx = px - s, vy = py, far = band ? Math.abs(vy) : Math.max(Math.abs(vx), Math.abs(vy));
    if (far < 1e-9) return { s, vx, vy, at: 0, share: 0, length: 0 };
    const ex = s + vx * B / far, ey = vy * B / far;
    let u;
    if (band) u = ey > 0 ? A - ex : 3 * A + ex;
    else if (Math.abs(ex - A) < 1e-6 * A + 1e-9 && ey >= 0) u = ey;
    else if (Math.abs(ey - B) < 1e-6 * B + 1e-9) u = B + (A - ex);
    else if (Math.abs(ex + A) < 1e-6 * A + 1e-9) u = B + 2 * A + (B - ey);
    else if (Math.abs(ey + B) < 1e-6 * B + 1e-9) u = 3 * B + 2 * A + (ex + A);
    else u = 4 * B + 4 * A + ey;
    return { s, vx, vy, at: ((u / around) % 1 + 1) % 1 * count, share: far / B, length: Math.hypot(vx, vy) };
  };
  // Nothing is left standing over the edge: the outline swells out to hold each kept point, and eases back beside it.
  if (keep.length) {
    const first = reach.slice();
    for (const [kx, ky, margin = 0] of keep) {
      const [px, py] = into(kx, ky);
      if (Math.abs(px) > A + margin || Math.abs(py) > B + margin) continue;
      const spot = place(px, py);
      if (!(spot.length > 0)) continue;
      const need = Math.min(1, spot.share * (1 + margin / spot.length)), centre = Math.round(spot.at), spread = Math.max(2, Math.round((margin * 2 + 3 * step) / (around / count)));
      for (let d = -spread; d <= spread; d++) {
        const i = ((centre + d) % count + count) % count;
        if (band && Math.abs(centre + d - i) > 0) continue;
        const ease = Math.abs(d) / spread, blend = ease <= .35 ? 0 : ((ease - .35) / .65) ** 2 * (3 - 2 * (ease - .35) / .65);
        reach[i] = Math.max(reach[i], need + (Math.min(need, first[i]) - need) * blend);
      }
    }
  }
  const point = i => { const [x, y, s] = edges[i]; return [s + (x - s) * reach[i], y * reach[i]]; };
  // And it lies only where it may: on what carries it.
  if (inside) for (let i = 0; i < count; i++) {
    const [x, y, s] = edges[i], at = share => into(s + (x - s) * share, y * share);
    if (inside(...at(reach[i]))) continue;
    let low = 0, high = reach[i];
    for (let n = 0; n < 9; n++) { const mid = (low + high) / 2; if (inside(...at(mid))) low = mid; else high = mid; }
    reach[i] = low;
  }
  const points = [];
  for (let i = 0; i < count; i++) points.push(into(...point(i)));
  // Turning the axes over turns the direction round too.
  if (turned) points.reverse();
  const allowed = at => { const i = Math.floor(at) % count, j = (i + 1) % count, f = at - Math.floor(at); return band && j === 0 ? reach[i] : reach[i] + (reach[j] - reach[i]) * f; };
  /** The nearest point to (x, y) that is inside the outline, along the line from the middle. */
  const clamp = (x, y) => {
    const [px, py] = into(x, y), spot = place(px, py);
    if (!(spot.length > 0)) return [x, y];
    const limit = allowed(spot.at);
    if (band && Math.abs(px) > A) return into(Math.sign(px) * A, py * Math.min(1, limit / Math.max(spot.share, 1e-9)));
    if (spot.share <= limit) return [x, y];
    return into(spot.s + spot.vx * limit / spot.share, spot.vy * limit / spot.share);
  };
  const contains = (x, y) => { const [px, py] = into(x, y), spot = place(px, py); return (!band || Math.abs(px) <= A) && spot.share <= allowed(spot.at) + 1e-6; };
  let drawn = 0;
  for (let i = 0; i < count; i++) drawn += reach[i];
  return { points, clamp, contains, drawn: drawn / count };
}

const within = (polygon, x, z) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i], [xj, zj] = polygon[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

/** Whether a point (in the mesh's own coordinates) lies on ground that was given an outline; true for any other ground. */
export function onShapedGround(geometry, point) {
  const outline = geometry?.userData?.outline;
  if (!outline) return true;
  const [first, second] = outline.axes, x = point.getComponent(first), y = point.getComponent(second), flat = outline.points;
  let inside = false;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    if ((flat[i + 1] > y) !== (flat[j + 1] > y) && x < (flat[j] - flat[i]) * (y - flat[i + 1]) / (flat[j + 1] - flat[i + 1]) + flat[i]) inside = !inside;
  }
  return inside;
}

// The level top of a box or a plane, as a frame in the root's space: where its middle is, which way its sides run, and
// how long they are. Null for anything else, or anything tilted.
function frameOf(node, toRoot) {
  const geometry = node.geometry, q = geometry.parameters ?? {}, count = geometry.attributes.position.count;
  const box = geometry.type === 'BoxGeometry' && count === 24, sheet = geometry.type === 'PlaneGeometry' && count === ((q.widthSegments ?? 1) + 1) * ((q.heightSegments ?? 1) + 1);
  if ((!box && !sheet) || geometry.userData?.shaped) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox, extent = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
  const matrix = toRoot.clone().multiply(node.matrixWorld), columns = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(matrix, i));
  const up = columns.findIndex(column => Math.abs(column.y) >= column.length() * .9995);
  if (up < 0) return null;
  const sign = Math.sign(columns[up].y) || 1;
  let [first, second] = up === 0 ? [1, 2] : up === 1 ? [2, 0] : [0, 1];
  if (sign < 0) [first, second] = [second, first];
  const a = extent.getComponent(first) * columns[first].length() / 2, b = extent.getComponent(second) * columns[second].length() / 2, thick = extent.getComponent(up) * columns[up].length();
  if (!(a > 0 && b > 0)) return null;
  // A sheet with hills in it keeps them; a slab and a flat sheet are made again.
  const grid = sheet && (thick > Math.max(a, b) * 2e-4 || !!geometry.attributes.color);
  const top = centre.clone().setComponent(up, sign > 0 ? bounds.max.getComponent(up) : bounds.min.getComponent(up)).applyMatrix4(matrix);
  const x = columns[first].clone().normalize(), y = columns[second].clone().normalize(), z = new THREE.Vector3(0, 1, 0);
  return { a, b, thick: grid ? 0 : thick, grid, top, x, y, z, matrix, first, second, up, sign };
}
const flatOf = (frame, point) => { const d = point.clone().sub(frame.top); return [d.dot(frame.x), d.dot(frame.y)]; };
const cornersOf = frame => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => frame.top.clone().addScaledVector(frame.x, i * frame.a).addScaledVector(frame.y, j * frame.b));

// A slab or a sheet with the outline `points` (metres about the frame's middle), in the mesh's own coordinates: the top,
// and under a slab a bank that slopes out to where its side stood, and its underside.
function shapedGeometry(frame, points, edgeOf) {
  const count = points.length, position = [], normal = [], uv = [], index = [];
  const put = (x, y, z, nx, ny, nz, ux = x, uy = y) => { position.push(x, y, z); normal.push(nx, ny, nz); uv.push((ux + frame.a) / (2 * frame.a), (uy + frame.b) / (2 * frame.b)); };
  for (const [x, y] of points) put(x, y, 0, 0, 0, 1);
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(points.map(([x, y]) => new THREE.Vector2(x, y)), [])) index.push(i, j, k);
  if (frame.thick > 1e-6) {
    const feet = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = points[i], [ex, ey] = edgeOf(i), run = Math.min(Math.hypot(ex - x, ey - y), frame.thick * 1.4), out = Math.hypot(ex - x, ey - y) > 1e-9 ? [(ex - x) / Math.hypot(ex - x, ey - y), (ey - y) / Math.hypot(ex - x, ey - y)] : null;
      // Where the edge was not drawn in, the side stands as it stood: straight down, facing the way the edge turns.
      const before = points[(i + count - 1) % count], after = points[(i + 1) % count], along = [after[0] - before[0], after[1] - before[1]], long = Math.hypot(...along) || 1;
      const face = out ?? [along[1] / long, -along[0] / long], slant = Math.hypot(run, frame.thick), lean = [face[0] * frame.thick / slant, face[1] * frame.thick / slant, run / slant];
      feet.push([x + face[0] * run, y + face[1] * run, lean, face, slant]);
    }
    const rim = position.length / 3;
    points.forEach(([x, y], i) => { const [, , lean] = feet[i], soft = new THREE.Vector3(lean[0], lean[1], lean[2] + 1).normalize(); put(x, y, 0, soft.x, soft.y, soft.z); });
    const foot = position.length / 3;
    // The bank is mapped as if it were laid out flat beyond the edge, so the ground on it is not stretched.
    feet.forEach(([x, y, lean, face, slant], i) => put(x, y, -frame.thick, lean[0], lean[1], lean[2], points[i][0] + face[0] * slant, points[i][1] + face[1] * slant));
    for (let i = 0; i < count; i++) { const j = (i + 1) % count; index.push(rim + i, foot + i, foot + j, rim + i, foot + j, rim + j); }
    const under = position.length / 3;
    feet.forEach(([x, y]) => put(x, y, -frame.thick, 0, 0, -1));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(feet.map(([x, y]) => new THREE.Vector2(x, y)), [])) index.push(under + i, under + k, under + j);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  // From the frame (metres about the middle of the top) to the mesh's own coordinates.
  geometry.applyMatrix4(frame.matrix.clone().invert().multiply(new THREE.Matrix4().makeBasis(frame.x, frame.y, frame.z).setPosition(frame.top)));
  return geometry;
}

// A sheet with hills in it: every vertex outside the outline is drawn in to it, and keeps its height.
function drawnIn(node, frame, outline) {
  const geometry = node.geometry.clone(), at = geometry.attributes.position, uv = geometry.attributes.uv, q = geometry.parameters ?? {};
  const to = frame.matrix, from = to.clone().invert(), point = new THREE.Vector3();
  // What the sheet's own coordinates say about where a point lies on it, read off three of its corners.
  const corner = i => { point.fromBufferAttribute(at, i).applyMatrix4(to); return [...flatOf(frame, point), uv?.getX(i) ?? 0, uv?.getY(i) ?? 0]; };
  const o = corner(0), p = corner(q.widthSegments ?? 1), r = corner(((q.widthSegments ?? 1) + 1) * (q.heightSegments ?? 1));
  const det = (p[0] - o[0]) * (r[1] - o[1]) - (r[0] - o[0]) * (p[1] - o[1]);
  for (let i = 0; i < at.count; i++) {
    point.fromBufferAttribute(at, i).applyMatrix4(to);
    const [x, y] = flatOf(frame, point), [nx, ny] = outline.clamp(x, y);
    if (nx === x && ny === y) continue;
    point.addScaledVector(frame.x, nx - x).addScaledVector(frame.y, ny - y).applyMatrix4(from);
    at.setXYZ(i, point.x, point.y, point.z);
    if (uv && Math.abs(det) > 1e-12) {
      const s = ((nx - o[0]) * (r[1] - o[1]) - (r[0] - o[0]) * (ny - o[1])) / det, t = ((p[0] - o[0]) * (ny - o[1]) - (nx - o[0]) * (p[1] - o[1])) / det;
      uv.setXY(i, o[2] + (p[2] - o[2]) * s + (r[2] - o[2]) * t, o[3] + (p[3] - o[3]) * s + (r[3] - o[3]) * t);
    }
  }
  at.needsUpdate = true; if (uv) uv.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Gives the natural ground and the natural water under `root` outlines of
 * their own. Ground is what a level stands on in grass, sand, earth or snow,
 * drawn as a box or a plane; water is a pond, a lake or a river laid on the
 * ground as a rectangle. Each is drawn in from its corners and along its
 * sides, never beyond the rectangle it was, and never from under what stands
 * on it or lies against it: a house at the corner of a meadow keeps its
 * corner, and a lawn with a kerb round it keeps its kerb. A lawn laid on an
 * island stays on the island. Where a sea stops at the edge of the land, it is
 * laid on under the land, so the shore can wander. `scale` is the size of a
 * metre; `strict` and `landscape` are as for findPlainGround. Returns
 * { land, water }: how many of each were shaped.
 */
export function shapeNatural(root, { strict = false, landscape = false, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert(), shaped = { land: 0, water: 0 };
  const boxIn = node => { if (!node.geometry.boundingBox) node.geometry.computeBoundingBox(); return new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(toRoot.clone().multiply(node.matrixWorld)); };
  const lands = [], waters = [], things = [];
  const natural = new Map(findPlainGround(root, { strict, landscape, scanned: true }).map(found => [found.node, found.kind]));
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.userData?.excludeFromBBox && !waterUniforms(node.material) || !shown(node, root)) return;
    if (node.name === 'water_horizon' || node.userData?.cover) return;
    if (waterUniforms(Array.isArray(node.material) ? null : node.material)) { waters.push({ node, box: boxIn(node) }); return; }
    if (node.isInstancedMesh) {
      // A stand of trees is as many things as it has trunks.
      const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), into = toRoot.clone().multiply(node.matrixWorld), spots = [];
      for (let i = 0; i < Math.min(node.count, 4000); i++) { node.getMatrixAt(i, matrix); spots.push(at.setFromMatrixPosition(matrix).applyMatrix4(into).clone()); }
      things.push({ node, spots });
      return;
    }
    if (node.isSkinnedMesh) return;
    const box = boxIn(node), frame = natural.has(node) && !laidOut(node, root) ? frameOf(node, toRoot) : null;
    if (frame) lands.push({ node, box, frame, area: frame.a * frame.b });
    things.push({ node, box, land: !!frame });
  });
  if (!lands.length && !waters.length) return shaped;
  const metre = scale, lay = .3 * metre;
  for (const key of ['entry', 'exit', 'spawn']) { const mark = root.userData?.[key]; if (mark && Number.isFinite(mark.x) && Number.isFinite(mark.z)) things.push({ spots: [new THREE.Vector3(mark.x, mark.y ?? 0, mark.z)], mark: true, wide: 2.5 * metre }); }

  // A sea that stops where the land starts is laid on under it: the shore is then the land's to draw.
  const open = [];
  for (const water of waters) {
    const frame = frameOf(water.node, toRoot);
    water.frame = frame; water.level = water.box.max.y;
    if (!frame || frame.grid || frame.thick > 1e-6 || water.node.userData?.flow) continue;
    for (const land of lands) {
      if (!(land.box.max.y > water.level && land.box.min.y <= water.level + lay)) continue;
      const both = water.box.clone().union(land.box), size = both.getSize(new THREE.Vector3()), mine = water.box.getSize(new THREE.Vector3()), theirs = land.box.getSize(new THREE.Vector3());
      const apart = Math.max(water.box.min.x - land.box.max.x, land.box.min.x - water.box.max.x, water.box.min.z - land.box.max.z, land.box.min.z - water.box.max.z);
      if (apart > lay || apart < -Math.min(theirs.x, theirs.z) * .25 || size.x * size.z > (mine.x * mine.z + theirs.x * theirs.z) * 1.15) continue;
      // The same sheet, over all of both, in the water's own axes.
      const corners = [[both.min.x, both.min.z], [both.max.x, both.min.z], [both.max.x, both.max.z], [both.min.x, both.max.z]].map(([x, z]) => flatOf(frame, new THREE.Vector3(x, water.level, z)));
      const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const cut = length => Math.min(220, Math.max(1, Math.ceil(length / Math.max(metre, (x1 - x0 + y1 - y0) / 300))));
      const sheet = new THREE.PlaneGeometry(x1 - x0, y1 - y0, cut(x1 - x0), cut(y1 - y0));
      sheet.applyMatrix4(frame.matrix.clone().invert().multiply(new THREE.Matrix4().makeBasis(frame.x, frame.y, frame.z).setPosition(frame.top.clone().addScaledVector(frame.x, (x0 + x1) / 2).addScaledVector(frame.y, (y0 + y1) / 2))));
      if (!relayWater(water.node, sheet)) continue;
      water.box = boxIn(water.node); water.frame = null; water.under = land;
      open.push(water);
      break;
    }
  }

  // What must stay on a rectangle: everything that stands on it, lies on it or lies against it at its level.
  const keepsOf = (frame, top, self, skip, low = top - lay) => {
    const keep = [], margin = Math.max(1.2 * metre, Math.min(frame.a, frame.b) * .04);
    // Only what touches the rectangle holds it: a bench a stride from a pond does not.
    const add = point => { const [x, y] = flatOf(frame, point); if (Math.abs(x) <= frame.a + lay && Math.abs(y) <= frame.b + lay) keep.push([x, y, margin]); };
    const span = new THREE.Box3().setFromPoints(cornersOf(frame)), near = span.clone().expandByScalar(lay);
    const around = box => {
      if (box.max.x < near.min.x || box.min.x > near.max.x || box.max.z < near.min.z || box.min.z > near.max.z) return;
      // Another layer of the same ground, or what it lies on, is not a thing standing on it.
      if (box.min.x <= span.min.x + lay && box.max.x >= span.max.x - lay && box.min.z <= span.min.z + lay && box.max.z >= span.max.z - lay) return;
      const x0 = Math.max(box.min.x, near.min.x), x1 = Math.min(box.max.x, near.max.x), z0 = Math.max(box.min.z, near.min.z), z1 = Math.min(box.max.z, near.max.z);
      const nx = Math.min(16, Math.max(1, Math.ceil((x1 - x0) / (2 * metre)))), nz = Math.min(16, Math.max(1, Math.ceil((z1 - z0) / (2 * metre))));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (i === 0 || j === 0 || i === nx || j === nz) add(new THREE.Vector3(x0 + (x1 - x0) * i / nx, top, z0 + (z1 - z0) * j / nz));
    };
    for (const thing of things) {
      if (thing.node === self || skip?.(thing)) continue;
      if (thing.spots) { for (const spot of thing.spots) if (thing.mark || (spot.y <= top + 2 * metre && spot.y >= top - 2 * metre)) keep.push([...flatOf(frame, spot), thing.wide ?? margin]); continue; }
      if (thing.box.min.y <= top + .6 * metre && thing.box.max.y >= low) around(thing.box);
    }
    // Water lying on it keeps its bank under it, and so does water that stops against its side. A sheet it stands in does not.
    for (const water of waters) if (water.node !== self && water.under?.node !== self && water.box.min.y <= top + .6 * metre && water.box.max.y >= low && !water.node.getObjectByName('water_horizon')) around(water.box);
    return keep;
  };
  // What a thin sheet lies on, as the outline it may not leave: a shaped slab, a drum, or a block.
  const made = [];
  const carrier = (box, bottom, self) => {
    const centre = box.getCenter(new THREE.Vector3());
    let best = null;
    const offer = (area, polygon) => { if (within(polygon, centre.x, centre.z) && (!best || area < best.area)) best = { area, polygon }; };
    for (const done of made) if (done.node !== self && Math.abs(done.top - bottom) <= lay && done.thick > lay) offer(done.area, done.polygon);
    for (const thing of things) {
      if (!thing.box || thing.node === self || Math.abs(thing.box.max.y - bottom) > lay) continue;
      const type = thing.node.geometry.type, q = thing.node.geometry.parameters ?? {}, size = thing.box.getSize(new THREE.Vector3()), middle = thing.box.getCenter(new THREE.Vector3());
      if (type === 'CylinderGeometry' && (q.radialSegments ?? 32) >= 12) {
        const radius = Math.min(size.x, size.z) / 2 * (q.radiusTop ?? 1) / Math.max(q.radiusTop ?? 1, q.radiusBottom ?? 1, 1e-6), polygon = [];
        for (let i = 0; i < 48; i++) polygon.push([middle.x + Math.cos(i / 48 * Math.PI * 2) * radius, middle.z + Math.sin(i / 48 * Math.PI * 2) * radius]);
        offer(Math.PI * radius * radius, polygon);
      } else if (type === 'BoxGeometry') offer(size.x * size.z, [[thing.box.min.x, thing.box.min.z], [thing.box.max.x, thing.box.min.z], [thing.box.max.x, thing.box.max.z], [thing.box.min.x, thing.box.max.z]]);
    }
    return best?.polygon ?? null;
  };
  const seedOf = frame => Math.abs(Math.round(frame.top.x * 3.1 + frame.top.z * 7.7 + frame.a * 13 + frame.b * 17)) % 9973 + 1;
  const worldOf = (frame, [x, y]) => { const p = frame.top.clone().addScaledVector(frame.x, x).addScaledVector(frame.y, y); return [p.x, p.z]; };
  // A sheet is drawn in from the edge of what carries it, so the two edges are not one line.
  const onto = (frame, polygon, inset) => polygon && ((x, y) => { const [wx, wz] = worldOf(frame, [x, y]); if (!within(polygon, wx, wz)) return false;
    for (let i = 0; i < 6; i++) { const turn = i / 6 * Math.PI * 2; if (!within(polygon, wx + Math.cos(turn) * inset, wz + Math.sin(turn) * inset)) return false; } return true; });

  // The broadest first: what lies on it is then held to its new edge.
  lands.sort((one, other) => other.area - one.area);
  const rugs = new Set(lands.filter(land => land.frame.thick <= .5 * metre).map(land => land.node));
  for (const land of lands) {
    const { node, frame, box } = land, top = frame.top.y, thin = frame.thick <= .5 * metre;
    const polygon = thin ? carrier(box, box.min.y, node) : null;
    // Thin ground lying on this one is held to it afterwards, and does not hold it. Water that stops against the side
    // of a slab holds that side, whatever height it lies at.
    const keep = keepsOf(frame, top, node, thing => !thin && thing.land && rugs.has(thing.node), thin ? top - lay : box.min.y - lay);
    const outline = naturalOutline({ a: frame.a, b: frame.b, seed: seedOf(frame), keep, inside: onto(frame, polygon, .6 * metre), wander: thin ? .24 : .16, step: 1.5 * metre });
    if (outline.drawn > .995) continue;
    const before = node.geometry;
    if (frame.grid) node.geometry = drawnIn(node, frame, outline);
    else {
      const edge = i => { const [x, y] = outline.points[i], far = Math.max(Math.abs(x) / frame.a, Math.abs(y) / frame.b, 1e-9); return [x / far, y / far]; };
      node.geometry = shapedGeometry(frame, outline.points, edge);
    }
    node.geometry.name = before.name;
    const local = outline.points.map(point => { const p = new THREE.Vector3(...worldOf(frame, point), 0); return new THREE.Vector3(p.x, top, p.y).applyMatrix4(frame.matrix.clone().invert()); });
    node.geometry.userData = { ...before.userData, shaped: true, outline: { axes: [frame.first, frame.second], points: local.flatMap(p => [+p.getComponent(frame.first).toFixed(4), +p.getComponent(frame.second).toFixed(4)]) } };
    if (frame.thick > 1e-6) {
      // The rectangle that fits inside the new edge, for whoever supposes a sea bed falling away from this shore: its
      // middle, and the middles of two of its sides, in the mesh's own coordinates.
      const fit = Math.min(...outline.points.map(([x, y]) => Math.max(Math.abs(x) / frame.a, Math.abs(y) / frame.b))), back = frame.matrix.clone().invert();
      const spot = (x, y) => frame.top.clone().addScaledVector(frame.x, x).addScaledVector(frame.y, y).applyMatrix4(back).toArray().map(value => +value.toFixed(4));
      node.geometry.userData.shore = [spot(0, 0), spot(frame.a * fit, 0), spot(0, frame.b * fit)];
    }
    node.geometry.computeBoundingBox(); node.geometry.computeBoundingSphere();
    node.userData.outlined = 'land';
    made.push({ node, top, thick: frame.thick, area: land.area * 4, polygon: outline.points.map(point => worldOf(frame, point)) });
    shaped.land++;
  }

  // Ponds, lakes and rivers laid on the ground as rectangles.
  for (const water of waters) {
    const { node, frame } = water;
    if (!frame || frame.grid || frame.thick > 1e-6 || water.under || node.userData?.flow || node.getObjectByName('water_horizon') || named(node, root).some(word => BUILT_WATER.has(word))) continue;
    const polygon = carrier(water.box, water.level, node);
    // Only water that lies on something has an edge of its own to draw: a sheet under a terrain shows where the terrain lets it.
    if (!polygon) continue;
    const band = Math.max(frame.a, frame.b) >= Math.min(frame.a, frame.b) * 3;
    const keep = keepsOf(frame, water.level, node, thing => thing.mark || thing.land);
    const outline = naturalOutline({ a: frame.a, b: frame.b, seed: seedOf(frame) + 17, band, keep, inside: onto(frame, polygon, .4 * metre), wander: band ? .3 : .22, step: Math.max(.5 * metre, Math.min(1.5 * metre, Math.min(frame.a, frame.b) * .15)) });
    if (outline.drawn > .995) continue;
    const sheet = shapedGeometry({ ...frame, thick: 0 }, outline.points, () => [0, 0]);
    sheet.userData = { shaped: true };
    if (!relayWater(node, sheet)) continue;
    node.userData.outlined = 'water';
    shaped.water++;
  }
  return shaped;
}
