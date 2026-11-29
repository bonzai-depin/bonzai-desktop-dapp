// Rocks that are rocks. A model asked for boulders stacks grey boxes, and a
// box with a photograph of a wall on it is a crate. A boulder is a block that
// broke off along a few planes and then wore: it starts here between a ball
// and a block, is cut by planes that leave it its flat faces, is swollen and
// pitted by noise, and stands on the face it broke from. Each is mapped by
// the metre from three sides, so the photographed stone on it is the size of
// stone, and no two seeds give the same one.
//
// H.rock and H.rocks hand them to a model. The scene upgrade puts one in the
// place of every box or ball that was named a rock, filling the same space.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Metres one tile of photographed rock covers. */
export const ROCK_SPAN = 2;

// How bright each photograph is on average (linear), so a rock painted pale grey does not come out black.
const ROCK_LEVEL = Object.freeze({ mossy_rock: .15, seaside_rock: .053, rock_face: .072, rock_boulder_cracked: .34, dark_rock: .012, lichen_rock: .048 });
export const ROCK_SCANS = Object.freeze(Object.keys(ROCK_LEVEL));

const hash = (x, y, z, salt) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + salt * 19.19) * 43758.5453; return s - Math.floor(s); };
const ease = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
function noise(x, y, z, salt) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = ease(x - xi), v = ease(y - yi), w = ease(z - zi), at = (a, b, c) => hash(xi + a, yi + b, zi + c, salt);
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
}

/** Width, height and depth for whatever a caller gave: one number, three, or named sides. */
export function rockSize(options = {}) {
  const size = options.size;
  if (Array.isArray(size)) return [Number(size[0]) || 1, Number(size[1]) || Number(size[0]) || 1, Number(size[2]) || Number(size[0]) || 1];
  const across = Number(size) || Number(options.width) || 1;
  return [Number(options.width) || across, Number(options.height) || across * .72, Number(options.depth) || across * .86];
}

/**
 * One boulder filling a box `size` ([width, height, depth], in the units of
 * the mesh it goes on). `metre` is how many metres one of those units is, so
 * the stone is photographed at its real size whatever the mesh is scaled by.
 * `origin` 'centre' puts the box around the origin, as a box primitive is;
 * 'base' stands the rock on the origin, a little sunk into the ground.
 */
export function rockGeometry({ size = 1, seed = 1, detail, metre = 1, span = ROCK_SPAN, origin = 'centre' } = {}) {
  const [w, h, d] = rockSize({ size }), big = Math.max(w, h, d) * metre;
  const ball = new THREE.IcosahedronGeometry(1, Math.max(1, Math.min(10, Math.round(detail ?? (big >= 1.5 ? 7 : big >= .5 ? 5 : 3)))));
  ball.deleteAttribute('normal'); ball.deleteAttribute('uv');
  const joined = mergeVertices(ball, 1e-4), at = joined.attributes.position, p = new THREE.Vector3(), out = new THREE.Vector3(), normal = new THREE.Vector3();
  let state = (Math.floor(Math.abs(Number(seed) || 1) * 9973) ^ 0x9e3779b9) >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const planes = [];
  for (let i = 0; i < 7; i++) planes.push({ normal: new THREE.Vector3(random() * 2 - 1, random() * 1.4 - .4, random() * 2 - 1).normalize(), far: .6 + random() * .28 });
  const salt = (Number(seed) || 1) % 97;
  for (let i = 0; i < at.count; i++) {
    out.fromBufferAttribute(at, i).normalize(); p.copy(out);
    // Between a ball and a block, with a few big swellings.
    p.multiplyScalar(Math.pow(Math.abs(p.x) ** 3 + Math.abs(p.y) ** 3 + Math.abs(p.z) ** 3, -1 / 3) * (1 + (noise(out.x * 1.4 + 3, out.y * 1.4, out.z * 1.4, salt) - .5) * .5));
    // The faces it broke along.
    for (const plane of planes) { const over = p.dot(plane.normal) - plane.far; if (over > 0) p.addScaledVector(plane.normal, -over * .92); }
    // Weather: dents the size of a hand, then of a finger.
    p.multiplyScalar(1 + (noise(out.x * 4.3 + 7, out.y * 4.3, out.z * 4.3, salt) - .5) * .13 + (noise(out.x * 9.7, out.y * 9.7 + 3, out.z * 9.7, salt) - .5) * .05);
    // It stands on what it broke from.
    if (p.y < -.6) p.y = -.6 + (p.y + .6) * .12;
    at.setXYZ(i, p.x, p.y, p.z);
  }
  joined.computeBoundingBox();
  const extent = joined.boundingBox.getSize(new THREE.Vector3()), centre = joined.boundingBox.getCenter(new THREE.Vector3()), lift = origin === 'base' ? h * .44 : 0;
  for (let i = 0; i < at.count; i++) at.setXYZ(i, (at.getX(i) - centre.x) / extent.x * w, (at.getY(i) - centre.y) / extent.y * h + lift, (at.getZ(i) - centre.z) / extent.z * d);
  joined.computeVertexNormals();
  // Each face is photographed from the side it mostly looks to, at the size it really is.
  const geometry = joined.toNonIndexed(), q = geometry.attributes.position, uv = new Float32Array(q.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const shift = [random(), random(), random(), random(), random(), random()];
  for (let i = 0; i + 2 < q.count; i += 3) {
    a.fromBufferAttribute(q, i); b.fromBufferAttribute(q, i + 1); c.fromBufferAttribute(q, i + 2);
    normal.crossVectors(b.sub(a), c.sub(a));
    const side = Math.abs(normal.y) >= Math.max(Math.abs(normal.x), Math.abs(normal.z)) ? 1 : Math.abs(normal.x) >= Math.abs(normal.z) ? 0 : 2, first = side === 0 ? 2 : 0, second = side === 1 ? 2 : 1;
    for (let j = i; j < i + 3; j++) { uv[j * 2] = q.getComponent(j, first) * metre / span + shift[side * 2]; uv[j * 2 + 1] = q.getComponent(j, second) * metre / span + shift[side * 2 + 1]; }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.name = 'rock'; geometry.userData = { rock: true, texelFit: true };
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  ball.dispose(); joined.dispose();
  return geometry;
}

/** The photographed stone for a rock painted `color`: `green` where things grow around it. */
export function rockScan(color, { green = false } = {}) {
  const hsl = color?.isColor ? color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace) : null;
  if (!hsl) return green ? 'mossy_rock' : 'seaside_rock';
  if (hsl.s >= .18 && hsl.h > .01 && hsl.h < .14) return hsl.l >= .45 ? 'rock_boulder_cracked' : 'rock_face';
  if (hsl.l < .16) return 'dark_rock';
  return green ? 'mossy_rock' : 'seaside_rock';
}

// What the photograph is multiplied by: a little of the hue that was painted, and about its brightness.
function rockTint(tone, id) {
  const tint = new THREE.Color(1, 1, 1);
  if (!tone) return tint;
  const peak = Math.max(tone.r, tone.g, tone.b, 1e-3), luma = color => color.r * .2126 + color.g * .7152 + color.b * .0722;
  tint.lerp(new THREE.Color(tone.r / peak, tone.g / peak, tone.b / peak), .3);
  return tint.multiplyScalar(Math.min(2.2, Math.max(.6, luma(tone) / ((ROCK_LEVEL[id] ?? .1) * Math.max(luma(tint), .2)))));
}

/**
 * Makes rocks for one scene. `scanned(id, options)` resolves to a bundled
 * material (MAT.scanned). A rock is standing stone from the first frame and
 * takes its photograph when that has loaded; `settled()` resolves once every
 * one asked for so far has.
 */
export function rockMaker({ scanned } = {}) {
  const shapes = new Map(), materials = new Map(), pending = [];
  /** A boulder geometry, shared between rocks of the same size and seed. */
  function geometry(options = {}) {
    const [w, h, d] = rockSize(options), key = [w, h, d, options.metre ?? 1].map(value => Number(value).toPrecision(3)).join('x') + `:${options.seed ?? 1}:${options.origin ?? 'centre'}:${options.detail ?? ''}`;
    if (!shapes.has(key)) shapes.set(key, rockGeometry({ ...options, size: [w, h, d] }));
    return shapes.get(key);
  }
  /**
   * The stone a rock painted `color` is made of. `kind` names a scan outright; `green` says things grow around it;
   * `shaded` is for stone that carries its own light and dark in its vertices (the beds and joints of a cliff).
   */
  function material(color, { kind, green = false, shaded = false } = {}) {
    const tone = color == null ? null : new THREE.Color(color), id = ROCK_SCANS.includes(kind) ? kind : rockScan(tone, { green }), key = `${id}:${tone ? tone.getHexString() : ''}${shaded ? ':shaded' : ''}`;
    if (materials.has(key)) return materials.get(key);
    const made = new THREE.MeshStandardMaterial({ color: tone ?? 0x7d7a72, roughness: .95, metalness: 0, vertexColors: !!shaded });
    made.name = `scanned:${id}`;
    // The colour it was drawn in, for whoever describes it later.
    if (tone) made.userData.tone = tone.getHex();
    materials.set(key, made);
    if (scanned) pending.push(Promise.resolve().then(() => scanned(id, { normalStrength: 1, aoIntensity: .9 })).then(scan => {
      for (const map of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (scan?.[map]) made[map] = scan[map];
      if (scan?.normalScale) made.normalScale.copy(scan.normalScale);
      if (scan?.map) { made.color.copy(rockTint(tone, id)); made.roughness = 1; made.aoMapIntensity = scan.aoMapIntensity ?? 1; }
      made.needsUpdate = true;
    }).catch(() => {}));
    return made;
  }
  /**
   * H.rock(options): one boulder as a Mesh standing on its own origin.
   * Options: `size` (metres across, or [width, height, depth]), `color`,
   * `seed`, and `kind` to name the stone.
   */
  function rock(options = {}) {
    const mesh = new THREE.Mesh(geometry({ origin: 'base', ...options }), material(options.color, options));
    mesh.name = options.name ?? 'rock'; mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }
  /**
   * H.rocks(placements, options): boulders as one group. `placements` are
   * [x, y, z], [x, y, z, size] or { x, y, z, size, rotation, color }; y is the
   * ground under the rock. No two neighbours are the same stone.
   */
  function rocks(placements = [], options = {}) {
    const group = new THREE.Group();
    group.name = 'rocks';
    (Array.isArray(placements) ? placements : [placements]).filter(Boolean).forEach((entry, index) => {
      const item = Array.isArray(entry) ? { x: entry[0], y: entry[1], z: entry[2], size: entry[3] } : entry;
      const x = Number(item.x) || 0, y = Number(item.y) || 0, z = Number(item.z) || 0;
      const mesh = rock({ ...options, ...item, size: item.size ?? options.size ?? 1, seed: (Number(options.seed) || 0) * 31 + index % 6 + 1 });
      mesh.position.set(x, y, z); mesh.rotation.y = item.rotation ?? hash(x, y, z, 5) * Math.PI * 2;
      group.add(mesh);
    });
    return group;
  }
  return { geometry, material, rock, rocks, settled: () => Promise.all(pending.splice(0)).then(() => undefined) };
}
