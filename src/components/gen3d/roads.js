// Roads that are roads. A model lays a street as a long dark box and its
// pavements as two paler ones: three slabs with square edges, flat as a
// drawing board. A made road is cambered, so rain runs off it; its edge is
// laid on the ground and not sawn off above it; it carries its lane line; and
// a pavement ends at the carriageway in a run of kerbstones with a worn arris.
//
// Here every strip named for a road is made again as that road, in the place
// and at the size it was drawn, and every strip named for a pavement is given
// its kerb along the side that faces a road. Where two roads cross neither
// has a camber, a line or a kerb across the other.

import * as THREE from 'three';

const hash = (x, z, salt) => { const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return s - Math.floor(s); };
const ease = t => t * t * (3 - 2 * t);
const ramp = (a, b, x) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));
const noise = (x, salt) => { const i = Math.floor(x), f = ease(x - i); return hash(i, 3, salt) * (1 - f) + hash(i + 1, 3, salt) * f; };
const words = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };

const ROAD_WORDS = new Set(['road', 'roads', 'roadway', 'street', 'streets', 'highway', 'motorway', 'avenue', 'boulevard', 'carriageway', 'asphalt', 'tarmac', 'route', 'rue', 'chaussee']);
const WALK_WORDS = new Set(['sidewalk', 'sidewalks', 'pavement', 'pavements', 'footway', 'trottoir', 'trottoirs']);
// Named for a road and not the road: what is painted on it, stands by it or runs over it.
const NOT_ROAD = new Set(['line', 'lines', 'marking', 'markings', 'stripe', 'stripes', 'dash', 'dashes', 'arrow', 'crossing', 'zebra', 'sign', 'signs', 'light', 'lights', 'lamp', 'bridge', 'rail', 'rails',
  'railing', 'barrier', 'wall', 'fence', 'car', 'cars', 'truck', 'bus', 'train', 'tram', 'runway', 'race', 'racing', 'cone', 'block', 'edge', 'border', 'kerb', 'curb', 'gutter', 'drain', 'manhole']);
const PAINT_WORDS = new Set(['line', 'lines', 'marking', 'markings', 'stripe', 'stripes', 'dash', 'dashes', 'lane', 'lanes', 'centerline', 'centreline', 'divider']);

/** How much higher the middle of a road stands than its edges, for a road `width` metres across: enough to shed rain, not enough to see as a hump. */
export const camberOf = width => Math.min(.09, width * .5 * .014);

/**
 * The roads and pavements under `root` that were drawn as strips: a thin
 * level box or sheet in one plain colour, named for a road (3 to 40 m across)
 * or for a pavement (most of a metre to 8 m). Returns [{ node, axes, kind }],
 * `kind` being 'road' or 'walk' and `axes` the strip's own length, width and
 * thickness directions.
 */
export function findRoadStrips(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [];
  root.traverse(node => {
    const geometry = node.geometry, material = node.isMesh && !Array.isArray(node.material) ? node.material : null;
    if (!material?.isMeshStandardMaterial || node.isInstancedMesh || node.isSkinnedMesh || !(geometry?.type === 'BoxGeometry' || geometry?.type === 'PlaneGeometry') || node.userData?.retired || node.userData?.groundFrom || !shown(node, root)) return;
    if (material.map || material.normalMap || material.transparent || material.vertexColors || (material.metalness ?? 0) > .4 || (material.emissive?.getHex() > 0 && (material.emissiveIntensity ?? 1) > 0)) return;
    const own = [...words(node.name), ...words(material.name)], near = words(node.parent && node.parent !== root ? node.parent.name : ''), names = own.length ? own : near;
    if (names.some(word => NOT_ROAD.has(word))) return;
    const kind = names.some(word => WALK_WORDS.has(word)) ? 'walk' : names.some(word => ROAD_WORDS.has(word)) ? 'road' : null;
    if (!kind) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const extent = geometry.boundingBox.getSize(new THREE.Vector3()), column = i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i);
    const thick = [0, 1, 2].reduce((best, i) => Math.abs(column(i).normalize().y) > Math.abs(column(best).normalize().y) ? i : best, 0);
    if (Math.abs(column(thick).normalize().y) < .985) return;
    const [a, b] = [0, 1, 2].filter(i => i !== thick), metres = i => extent.getComponent(i) * column(i).length();
    const long = metres(a) >= metres(b) ? a : b, wide = long === a ? b : a;
    const [least, most] = kind === 'road' ? [3, 40] : [.8, 8];
    if (metres(wide) < least * scale || metres(wide) > most * scale || metres(thick) > .6 * scale) return;
    found.push({ node, axes: { long, wide, thick }, kind });
  });
  return found;
}

// A strip as it lies in the world: its middle, the way it runs, and half its length and width.
function lie(node, axes) {
  const box = node.geometry.boundingBox, extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3()).applyMatrix4(node.matrixWorld);
  const way = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, axes.long), side = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, axes.wide), up = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, axes.thick);
  const top = centre.y + extent.getComponent(axes.thick) * Math.abs(up.y) / 2;
  return { x: centre.x, z: centre.z, top, dx: way.x / way.length(), dz: way.z / way.length(), half: extent.getComponent(axes.long) * way.length() / 2, wide: extent.getComponent(axes.wide) * side.length() / 2 };
}
// How far a place is outside a strip, in metres: 0 on it.
const outside = (strip, x, z) => { const u = (x - strip.x) * strip.dx + (z - strip.z) * strip.dz, v = -(x - strip.x) * strip.dz + (z - strip.z) * strip.dx; return Math.hypot(Math.max(0, Math.abs(u) - strip.half), Math.max(0, Math.abs(v) - strip.wide)); };

/**
 * A made road in the place of a strip `length` by `width` (in the strip's own
 * units, `metre` metres each): cambered by `camber` (in thickness units), cut
 * finely enough to carry it, its edges brought down to `base` over a hand's
 * breadth. `open(s)` says, from 0 to 1, how much of a road it is at `s` along
 * it: 0 where another road crosses, and there it is flat. `ragged` lets its
 * edges wander a little, as a road laid over open ground does.
 */
export function roadGeometry({ length, width, top = 0, base = top, camber = 0, centre = [0, 0, 0], axes = { long: 2, wide: 0, thick: 1 }, flip = false, metre = 1, span = 3, seed = 1, ragged = false, open = () => 1 } = {}) {
  const rows = Math.min(400, Math.max(2, Math.ceil(length * metre / 1.5))), half = width / 2, lip = Math.min(half * .2, .14 / metre), across = [-1, -.93, -.6, -.3, 0, .3, .6, .93, 1];
  const position = [], uv = [], index = [], at = new THREE.Vector3(), columns = across.length + 2;
  for (let row = 0; row <= rows; row++) {
    const along = (row / rows - .5) * length, s = along * metre, crown = camber * open(s);
    const sides = [-1, 1].map(side => half + (ragged ? (noise(s / 2.3 + side * 7, seed) - .5) * .22 / metre : 0));
    const put = (reach, height) => {
      at.set(0, 0, 0).setComponent(axes.long, along).setComponent(axes.wide, reach).setComponent(axes.thick, height);
      position.push(at.x + centre[0], at.y + centre[1], at.z + centre[2]); uv.push(reach * metre / span + .5, s / span);
    };
    // The skirt: the edge of the road as it lies on the ground.
    put(-sides[0] - lip, base);
    for (const t of across) put(t * (t < 0 ? sides[0] : sides[1]), top - crown * Math.abs(t) ** 1.7);
    put(sides[1] + lip, base);
  }
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns - 1; column++) {
    const a = row * columns + column, b = a + 1, c = a + columns, d = c + 1;
    if (flip) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.name = 'road'; geometry.userData = { road: true, texelFit: true };
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

// The dashes down the middle of a road, as one mesh: each three metres long, the next four and a half on.
function laneLine({ length, top, centre, axes, flip, metre, open }) {
  const position = [], index = [], at = new THREE.Vector3(), wide = .07 / metre, lift = .006 / metre;
  for (let s = -length * metre / 2 + 2; s + 3 <= length * metre / 2 - 2; s += 7.5) {
    if (open(s) < .98 || open(s + 3) < .98) continue;
    const from = position.length / 3;
    for (const [along, reach] of [[s, -wide], [s, wide], [s + 3, -wide], [s + 3, wide]]) { at.set(0, 0, 0).setComponent(axes.long, along / metre).setComponent(axes.wide, reach).setComponent(axes.thick, top + lift); position.push(at.x + centre[0], at.y + centre[1], at.z + centre[2]); }
    if (flip) index.push(from, from + 1, from + 2, from + 1, from + 3, from + 2); else index.push(from, from + 2, from + 1, from + 1, from + 2, from + 3);
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index); geometry.computeVertexNormals();
  geometry.userData = { texelFit: true };
  return geometry;
}

// A run of kerbstones: a hand and a half wide, its top a finger proud of the pavement, its arris worn round, its face
// going down past the gutter. In the strip's own units, along one of its long sides (`side`: -1 or 1). `along` and
// `across` are the metres in one of its units each way; `fall` is one metre downwards, in its thickness units.
function kerbGeometry({ length, width, top, fall, drop, centre, axes, side, along, across }) {
  const rows = Math.min(300, Math.max(1, Math.ceil(length * along / 2))), half = width / 2, arris = .025;
  // Across the stone, from the pavement to the road: [how far out from the pavement's edge (m), how far below its top (m)].
  const section = [[-.16, -.006], [-arris, -.006], [-.008, .004], [.012, arris], [.012, drop + .03]];
  const position = [], uv = [], index = [], at = new THREE.Vector3();
  let run = 0;
  const runs = section.map(([out, down], i) => { if (i) run += Math.hypot(out - section[i - 1][0], down - section[i - 1][1]); return run; });
  for (let row = 0; row <= rows; row++) {
    const far = (row / rows - .5) * length;
    section.forEach(([out, down], i) => {
      at.set(0, 0, 0).setComponent(axes.long, far).setComponent(axes.wide, side * (half + out / across)).setComponent(axes.thick, top + fall * down);
      position.push(at.x + centre[0], at.y + centre[1], at.z + centre[2]);
      // A stone to the metre: the joints of the photograph fall where the joints of the kerb are.
      uv.push(far * along, runs[i] / .5);
    });
  }
  for (let row = 0; row < rows; row++) for (let i = 0; i < section.length - 1; i++) { const a = row * section.length + i, b = a + 1, c = a + section.length, d = c + 1; index.push(a, c, b, b, c, d); }
  // Wound so that its top looks the way the pavement's does: away from where a metre down goes.
  const a = new THREE.Vector3().fromArray(position, 0), b = new THREE.Vector3().fromArray(position, section.length * 3), c = new THREE.Vector3().fromArray(position, 3);
  if (b.sub(a).cross(c.sub(a)).getComponent(axes.thick) * fall > 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index); geometry.computeVertexNormals();
  geometry.userData = { kerb: true, texelFit: true };
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Makes roads of the road strips under `root` and kerbs for its pavements.
 * `scanned(id, options)` resolves to a bundled material; `scale` is the size
 * of a metre. A road keeps the mesh it was and takes photographed asphalt; a
 * lane line is added down its middle when it is wide enough for two and the
 * scene has painted none of its own; a pavement keeps its slab and gains a
 * child mesh of kerbstones along each side that faces a road.
 * Returns { roads, lines, kerbs }.
 */
export async function layRoads(root, { scanned, scale = 1 } = {}) {
  const done = { roads: 0, lines: 0, kerbs: 0 };
  if (typeof scanned !== 'function') return done;
  const found = findRoadStrips(root, { scale });
  if (!found.length) return done;
  for (const strip of found) strip.lie = lie(strip.node, strip.axes);
  const roads = found.filter(strip => strip.kind === 'road'), walks = found.filter(strip => strip.kind === 'walk'), strips = new Set(found.map(strip => strip.node));
  // Whether the scene painted its own lines, and where its natural ground is.
  let painted = false;
  const grounds = [];
  root.traverse(node => {
    if (!node.isMesh || strips.has(node) || node.userData?.retired) return;
    if (node.userData?.groundFrom) grounds.push(new THREE.Box3().setFromObject(node));
    if (!painted && words(node.name).some(word => PAINT_WORDS.has(word))) { const box = new THREE.Box3().setFromObject(node); painted = roads.some(road => outside(road.lie, (box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2) === 0 && Math.abs(box.max.y - road.lie.top) < .3 * scale); }
  });
  const asphalt = new Map(), column = (node, i) => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i);
  let paint = null, stone;
  for (const { node, axes, lie: here } of roads) {
    const plain = node.material, key = plain.color.getHexString();
    if (!asphalt.has(key)) {
      const scan = await Promise.resolve(scanned('asphalt_01', {})).catch(() => null);
      // As dark or as pale as it was painted, within what asphalt is.
      if (scan?.color?.isColor) { const luma = plain.color.r * .2126 + plain.color.g * .7152 + plain.color.b * .0722; scan.color.setScalar(Math.min(1.5, Math.max(.6, luma / .09))); scan.userData.span = 3 * scale; scan.userData.tone = plain.color.getHex(); }
      asphalt.set(key, scan);
    }
    const scan = asphalt.get(key);
    if (!scan) continue;
    const box = node.geometry.boundingBox, extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const up = column(node, axes.thick).y > 0, unit = column(node, axes.long).length(), tall = column(node, axes.thick).length();
    const top = up ? box.max.getComponent(axes.thick) : box.min.getComponent(axes.thick), bottom = up ? box.min.getComponent(axes.thick) : box.max.getComponent(axes.thick);
    // A sheet has no underside to bring its edge down to: it goes a little way into the ground.
    const base = Math.abs(top - bottom) * tall > .005 * scale ? bottom : top - (up ? 1 : -1) * .05 * scale / tall;
    const handed = new THREE.Vector3().crossVectors(column(node, axes.long), column(node, axes.wide)).y > 0, middle = [centre.x, centre.y, centre.z]; middle[axes.thick] = 0;
    // Another road across this one: no camber, no line there.
    const others = roads.filter(other => other.node !== node).map(other => other.lie);
    const open = s => { let least = Infinity; for (const other of others) least = Math.min(least, outside(other, here.x + here.dx * s, here.z + here.dz * s)); return ramp(here.wide * .4, here.wide + 2 * scale, least); };
    const length = extent.getComponent(axes.long), width = extent.getComponent(axes.wide), metres = width * column(node, axes.wide).length() / scale;
    const ragged = grounds.some(ground => here.x >= ground.min.x && here.x <= ground.max.x && here.z >= ground.min.z && here.z <= ground.max.z && Math.abs(ground.max.y - here.top) < .5 * scale) && !walks.some(walk => outside(walk.lie, here.x, here.z) < here.wide + 1.5 * scale);
    const seed = Math.round(Math.abs(here.x * 7.3 + here.z * 3.1)) % 89 + 1, signed = (up ? 1 : -1);
    node.geometry = roadGeometry({ length, width, top, base, camber: signed * camberOf(metres) * scale / tall, centre: middle, axes, flip: !handed, metre: unit / scale, seed, ragged, open });
    node.material = scan; node.userData.surfaceFrom = 'road'; node.receiveShadow = true; node.castShadow = false;
    done.roads++;
    if (!painted && metres >= 5.5 && length * unit / scale >= 14) {
      const line = laneLine({ length, top, centre: middle, axes, flip: !handed, metre: unit / scale, open });
      if (line) {
        paint ??= new THREE.MeshStandardMaterial({ color: 0xd8d5cb, roughness: .78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        paint.name = 'road_paint';
        const lines = new THREE.Mesh(line, paint);
        lines.name = 'road_markings'; lines.userData.engineBuilt = true; lines.receiveShadow = true; lines.renderOrder = Math.max(node.renderOrder, 1);
        node.add(lines); done.lines++;
      }
    }
  }
  for (const { node, axes, lie: here } of walks) {
    const box = node.geometry.boundingBox, extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const up = column(node, axes.thick).y > 0, tall = column(node, axes.thick).length(), out = column(node, axes.wide).normalize();
    const top = up ? box.max.getComponent(axes.thick) : box.min.getComponent(axes.thick), middle = [centre.x, centre.y, centre.z]; middle[axes.thick] = 0;
    for (const side of [-1, 1]) {
      // Just beyond this side, at the middle of its length and a quarter of the way to each end: is that a road?
      const beyond = t => [here.x + here.dx * here.half * t + out.x * side * (here.wide + .4 * scale), here.z + here.dz * here.half * t + out.z * side * (here.wide + .4 * scale)];
      const road = roads.find(other => [-.5, 0, .5].filter(t => outside(other.lie, ...beyond(t)) === 0).length >= 2);
      if (!road) continue;
      stone ??= await Promise.resolve(scanned('granite_tile', {})).catch(() => null) ?? new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: .85 });
      // Its face goes down to the gutter: to the road beside it, whatever height the pavement was drawn at.
      const drop = Math.max(0, here.top - road.lie.top) / scale + camberOf(road.lie.wide * 2 / scale);
      const kerb = new THREE.Mesh(kerbGeometry({ length: extent.getComponent(axes.long), width: extent.getComponent(axes.wide), top, fall: (up ? -1 : 1) * scale / tall, drop, centre: middle, axes, side,
        along: column(node, axes.long).length() / scale, across: column(node, axes.wide).length() / scale }), stone);
      kerb.name = 'kerb'; kerb.userData.engineBuilt = true; kerb.castShadow = true; kerb.receiveShadow = true;
      node.add(kerb); done.kerbs++;
    }
  }
  return done;
}
