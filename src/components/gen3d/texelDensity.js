// Scanned surfaces at their real size. A model lays the same photograph on
// parts of every size with the coordinates each primitive is born with, so a
// whole scanned wall of timber is squeezed onto every plank and again onto
// every peg: the grain is too fine to see, runs whichever way the box happens
// to be mapped and repeats exactly from one plank to the next. Here each part
// is mapped by its own measured size, so one metre of surface shows one metre
// of scan, grain runs along the length of the part, and neighbouring parts
// start at different places in the photograph.
//
// Only parts that kept their primitive coordinates and the default tiling are
// refitted; a model that chose its own repeat or built its own coordinates is
// left alone, as is terrain mapped by the metre. The new coordinates are baked
// into the geometry, so they survive a GLB export. It holds for a prop, a
// level and a game alike: sizes are real metres at any scale.

import * as THREE from 'three';
import { materialCatalogue } from './materialCatalogue.js';

/** Metres of real surface that one tile of a scan covers, by family. */
export const SCAN_SPAN = Object.freeze({
  wood: 1.2, 'wood-floor': 2, bark: 1, metal: 1, fabric: .5, leather: .6, brick: 1.6, tiles: 1.2, marble: 1.5, plaster: 2, concrete: 2,
  stone: 2, cobblestone: 2, roofing: 2, gravel: 2, sand: 2, earth: 2, grass: 2, forest: 2, snow: 2, alien: 2, asphalt: 3,
});
const families = new Map(materialCatalogue.map(item => [item.id, item.family]));
const FLAT = new Set(['BoxGeometry', 'RoundedBoxGeometry', 'PlaneGeometry', 'ExtrudeGeometry', 'ShapeGeometry']);
const ROUND = new Set(['CylinderGeometry', 'ConeGeometry']);
// Primitives whose coordinates are born inside the unit square. Found outside it, they were laid out by someone.
const UNIT = new Set(['BoxGeometry', 'PlaneGeometry', 'CylinderGeometry', 'ConeGeometry']);
const remapped = geometry => {
  if (!UNIT.has(geometry.type)) return false;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (uv.getX(i) < -1e-4 || uv.getX(i) > 1.0001 || uv.getY(i) < -1e-4 || uv.getY(i) > 1.0001) return true;
  return false;
};

/**
 * Which way a photographed surface runs: 'u' when its streaks lie along the
 * image's width, 'v' along its height, undefined when it has no direction.
 * `pixels` is a square greyscale or RGBA image, row by row.
 */
export function grainAxis(pixels, size) {
  const step = pixels.length / (size * size);
  let across = 0, down = 0;
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const i = (y * size + x) * step;
    across += Math.abs(pixels[i + step] - pixels[i]); down += Math.abs(pixels[i + size * step] - pixels[i]);
  }
  // Streaks change little along their length and a lot across it.
  return down > across * 1.6 ? 'u' : across > down * 1.6 ? 'v' : undefined;
}

const hash = (x, y, z, salt) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + salt * 19.19) * 43758.5453; return s - Math.floor(s); };

// Flat-sided parts: each face is laid out along the two axes it lies in.
function fitFlat(geometry, scale, span, grain, offset) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry.clone(), at = result.attributes.position, uv = new Float32Array(at.count * 2);
  if (!result.boundingBox) result.computeBoundingBox();
  const extent = result.boundingBox.getSize(new THREE.Vector3()).multiply(scale);
  const long = extent.x >= extent.y && extent.x >= extent.z ? 0 : extent.y >= extent.z ? 1 : 2;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i + 2 < at.count; i += 3) {
    a.fromBufferAttribute(at, i).multiply(scale); b.fromBufferAttribute(at, i + 1).multiply(scale); c.fromBufferAttribute(at, i + 2).multiply(scale);
    normal.crossVectors(b.sub(a), c.sub(a));
    const out = Math.abs(normal.y) >= Math.max(Math.abs(normal.x), Math.abs(normal.z)) ? 1 : Math.abs(normal.x) >= Math.abs(normal.z) ? 0 : 2;
    let first = out === 0 ? 2 : 0, second = out === 1 ? 2 : 1;
    // Grain follows the length of the part on every face that length lies in.
    if (grain && long !== out && (grain === 'u' ? second : first) === long) [first, second] = [second, first];
    for (let j = i; j < i + 3; j++) {
      uv[j * 2] = at.getComponent(j, first) * scale.getComponent(first) / span + offset[0];
      uv[j * 2 + 1] = at.getComponent(j, second) * scale.getComponent(second) / span + offset[1];
    }
  }
  result.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return result;
}

// Posts, handles and drums: wrapped a whole number of times, so the join closes, with grain along the axis.
function fitRound(geometry, scale, span, grain, offset) {
  const q = geometry.parameters, result = geometry.clone(), uv = result.attributes.uv;
  const radius = Math.max(q.radiusTop ?? 0, q.radiusBottom ?? q.radius ?? 0) * Math.max(scale.x, scale.z), height = (q.height ?? 1) * scale.y;
  const around = Math.max(1, Math.round(2 * Math.PI * radius / span)), along = height / span;
  const side = ((q.radialSegments ?? 32) + 1) * ((q.heightSegments ?? 1) + 1);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (i >= side) uv.setXY(i, (u - .5) * 2 * radius / span + offset[0], (v - .5) * 2 * radius / span + offset[1]);
    else if (grain === 'u') uv.setXY(i, v * along + offset[0], u * around);
    else uv.setXY(i, u * around, v * along + offset[1]);
  }
  uv.needsUpdate = true;
  return result;
}

/**
 * Maps every scanned surface under `root` at its real size. Sizes are taken in
 * the model's own metres, whatever scale the viewer shows it at. Returns how
 * many parts were refitted.
 */
export function fitScanTexels(root, { limit = 600 } = {}) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(), local = new THREE.Matrix4(), scale = new THREE.Vector3(), place = new THREE.Vector3();
  const whole = new THREE.Box3(), part = new THREE.Box3(), jobs = [];
  root.traverse(node => {
    const geometry = node.geometry;
    if (!node.isMesh || !geometry?.attributes?.position) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    local.multiplyMatrices(inverse, node.matrixWorld);
    whole.union(part.copy(geometry.boundingBox).applyMatrix4(local));
    // A surface painted on demand is mapped by the metre too; it says its own tile in `userData.span`.
    const material = node.material, id = /^(scanned|generated):/.test(material?.name ?? '') ? material.name.slice(material.name.indexOf(':') + 1) : null;
    if (!id || node.isSkinnedMesh || !geometry.attributes.uv || geometry.userData?.texelFit || geometry.morphAttributes?.position) return;
    // A box with softened edges and ground given an outline of its own are flat-sided still.
    const flat = FLAT.has(geometry.type) || geometry.userData?.softened || geometry.userData?.shaped, round = ROUND.has(geometry.type);
    const map = material.map;
    // A tiling or coordinates the model chose itself are its own decision.
    if ((!flat && !round) || !map || map.repeat.x !== 1 || map.repeat.y !== 1 || map.offset.x !== 0 || map.offset.y !== 0 || map.rotation !== 0 || remapped(geometry)) return;
    jobs.push({ node, id, flat, local: local.clone() });
  });
  if (!jobs.length || jobs.length > limit || whole.isEmpty()) return 0;
  const size = whole.getSize(new THREE.Vector3()), reach = Math.max(size.x, size.y, size.z);
  for (const { node, id, flat, local: matrix } of jobs) {
    scale.set(new THREE.Vector3().setFromMatrixColumn(matrix, 0).length(), new THREE.Vector3().setFromMatrixColumn(matrix, 1).length(), new THREE.Vector3().setFromMatrixColumn(matrix, 2).length());
    place.setFromMatrixPosition(matrix);
    // Something smaller than a tile still shows most of one: a ring is not cut from a single pore of the scan.
    // A material may ask for its own tile (`userData.span`, metres): open ground is laid wider than a prop, so its repeat is harder to see from above.
    const span = Math.max(1e-4, Math.min(node.material.userData?.span ?? SCAN_SPAN[families.get(id)] ?? 1.5, reach * .9));
    const offset = [hash(place.x, place.y, place.z, 1), hash(place.x, place.y, place.z, 2)], grain = node.material.userData?.grain;
    const fitted = (flat ? fitFlat : fitRound)(node.geometry, scale, span, grain, offset);
    fitted.name = node.geometry.name; fitted.userData = { ...node.geometry.userData, texelFit: true };
    node.geometry = fitted;
  }
  return jobs.length;
}
