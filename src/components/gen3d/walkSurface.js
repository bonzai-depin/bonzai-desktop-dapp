// What someone walking through a level needs to know of it: where the ground
// is under a point, what stands in the way, and how deep the water is there.
// It is asked a few times a frame while exploring, so each question is put
// only to the parts whose bounds it can touch. Geometry that carries a BVH
// (the viewer builds one for anything over a few hundred triangles) answers
// through it.

import * as THREE from 'three';
import { waterUniforms } from './water.js';

// Instanced things that are looked at, not walked on or into.
const SOFT = new Set(['tree_crowns', 'grass', 'stones', 'leaves', 'foliage', 'flowers', 'particles']);
// More copies than this is scatter, not construction.
const MOST_COPIES = 4000;
// How far apart, in metres, the two rays of one question are.
const HAIR = .002;

const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible) return false; if (at === root) break; } return true; };
const under = (node, root, test) => { for (let at = node; at && at !== root; at = at.parent) if (test(at)) return true; return false; };
const single = node => (Array.isArray(node.material) ? node.material[0] : node.material);

function boxOf(node) {
  if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); return node.boundingBox ? new THREE.Box3().copy(node.boundingBox).applyMatrix4(node.matrixWorld) : null; }
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  return node.geometry.boundingBox ? new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld) : null;
}

// The height of a sloping sheet of water over each cell of a grid on its box, read once from its triangles:
// (x, z) => the surface there, or null where the sheet does not reach.
function heightsOf(node, box, cells = 32) {
  const grid = new Float32Array(cells * cells).fill(NaN), wide = Math.max(box.max.x - box.min.x, 1e-6), long = Math.max(box.max.z - box.min.z, 1e-6);
  const at = node.geometry.attributes.position, index = node.geometry.index, count = (index ? index.count : at.count) / 3 | 0, step = Math.max(1, Math.ceil(count / 60000));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < count; i += step) {
    a.fromBufferAttribute(at, index ? index.getX(i * 3) : i * 3).applyMatrix4(node.matrixWorld);
    b.fromBufferAttribute(at, index ? index.getX(i * 3 + 1) : i * 3 + 1).applyMatrix4(node.matrixWorld);
    c.fromBufferAttribute(at, index ? index.getX(i * 3 + 2) : i * 3 + 2).applyMatrix4(node.matrixWorld);
    // Every cell the triangle touches takes its height: cells are coarser than the sheet is cut.
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - box.min.x) / wide * cells)), i1 = Math.min(cells - 1, Math.floor((Math.max(a.x, b.x, c.x) - box.min.x) / wide * cells));
    const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - box.min.z) / long * cells)), j1 = Math.min(cells - 1, Math.floor((Math.max(a.z, b.z, c.z) - box.min.z) / long * cells));
    const top = Math.max(a.y, b.y, c.y);
    for (let u = i0; u <= i1; u++) for (let v = j0; v <= j1; v++) { const k = u * cells + v; if (!(grid[k] >= top)) grid[k] = top; }
  }
  return (x, z) => {
    const u = Math.min(cells - 1, Math.max(0, Math.floor((x - box.min.x) / wide * cells))), v = Math.min(cells - 1, Math.max(0, Math.floor((z - box.min.z) / long * cells))), level = grid[u * cells + v];
    return Number.isNaN(level) ? null : level;
  };
}

/**
 * Reads the walkable world under `root`. Returns
 * { refresh(), floor(x, z, top, least), hit(origin, direction, reach), depth(x, z, y), top, centre }:
 * - `floor` is the height of the highest surface at or below `top` under a
 *   point (and above `least`, when one is given), or null where there is none;
 * - `hit` is the nearest thing a ray meets within `reach`, as
 *   { distance, normal } in the world, or null;
 * - `depth` is how far a point at height `y` lies under water there.
 * Water, hidden stand-ins, leaves and scattered ground cover are not solid.
 */
export function createWalkSurface(root) {
  const solids = [], waters = [], ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), from = new THREE.Vector3();
  const reach = new THREE.Box3(), matrix = new THREE.Matrix4(), aside = new THREE.Vector3(), surface = { top: 0, centre: new THREE.Vector3() };
  ray.layers.enableAll(); ray.firstHitOnly = true;

  surface.refresh = () => {
    solids.length = 0; waters.length = 0;
    const all = new THREE.Box3();
    root.updateWorldMatrix(true, true);
    root.traverse(node => {
      if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
      const material = single(node);
      if (!material || material.visible === false) return;
      if (node.userData?.isWaterPlane || waterUniforms(material)) {
        if (node.name === 'water_horizon') return;
        const box = boxOf(node);
        if (box) waters.push({ box, level: box.max.y, open: !!node.getObjectByName('water_horizon'), heights: node.userData?.flow ? heightsOf(node, box) : null });
        return;
      }
      // Falling water is walked through, not into.
      if (node.userData?.isWaterfall) return;
      if (under(node, root, at => at.userData?.cover)) return;
      if (node.isInstancedMesh) {
        if (SOFT.has(node.name) || node.count > MOST_COPIES) return;
        // Copies smaller than a stride are clutter underfoot.
        if (!node.geometry.boundingSphere) node.geometry.computeBoundingSphere();
        if ((node.geometry.boundingSphere?.radius ?? 0) * node.matrixWorld.getMaxScaleOnAxis() < .25) return;
      }
      const box = boxOf(node);
      if (!box || box.isEmpty()) return;
      solids.push({ node, box });
      all.union(box);
    });
    surface.top = all.isEmpty() ? 0 : all.max.y;
    if (!all.isEmpty()) all.getCenter(surface.centre);
    return surface;
  };

  // A ray that runs exactly along the edge two triangles share can slip between them, and edges lie where
  // levels are entered: a round island's top is a fan of triangles meeting on its axes. So every question is
  // asked twice, a hair apart, and the ground is the higher answer, the obstacle the nearer one.
  const drop = (x, z, top, far, below) => {
    ray.set(from.set(x, top, z), down); ray.near = 0; ray.far = far;
    let best = null;
    for (const found of ray.intersectObjects(below, false)) if (best === null || found.point.y > best) best = found.point.y;
    return best;
  };
  surface.floor = (x, z, top, least = -Infinity) => {
    const below = []; let lowest = Infinity;
    for (const solid of solids) {
      const box = solid.box;
      if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z || box.min.y > top || box.max.y <= least) continue;
      below.push(solid.node); if (box.min.y < lowest) lowest = box.min.y;
    }
    if (!below.length) return null;
    const far = top - Math.max(lowest, least) + .01, first = drop(x, z, top, far, below), second = drop(x + HAIR, z + HAIR * .62, top, far, below);
    const found = first === null ? second : second === null ? first : Math.max(first, second);
    return found !== null && found > least ? found : null;
  };

  const meet = (origin, direction, distance, near) => {
    ray.set(origin, direction); ray.near = 0; ray.far = distance;
    let best = null;
    for (const found of ray.intersectObjects(near, false)) if (!best || found.distance < best.distance) best = found;
    return best;
  };
  surface.hit = (origin, direction, distance) => {
    reach.makeEmpty().expandByPoint(origin).expandByPoint(from.copy(origin).addScaledVector(direction, distance)).expandByScalar(.01);
    const near = [];
    for (const solid of solids) if (solid.box.intersectsBox(reach)) near.push(solid.node);
    if (!near.length) return null;
    let best = meet(origin, direction, distance, near);
    // The second ray starts a hair to the side of the first, whichever way that one points.
    aside.set(-direction.z, 0, direction.x); if (aside.lengthSq() < 1e-6) aside.set(1, 0, .62);
    const other = meet(aside.normalize().multiplyScalar(HAIR).add(origin), direction, distance, near);
    if (other && (!best || other.distance < best.distance)) best = other;
    if (!best) return null;
    const normal = new THREE.Vector3();
    if (best.face) {
      matrix.copy(best.object.matrixWorld);
      if (best.object.isInstancedMesh && best.instanceId != null) { const copy = new THREE.Matrix4(); best.object.getMatrixAt(best.instanceId, copy); matrix.multiply(copy); }
      normal.copy(best.face.normal).transformDirection(matrix);
      // Seen from behind, a face turns the walker back the way it came.
      if (normal.dot(direction) > 0) normal.negate();
    } else normal.copy(direction).negate();
    return { distance: best.distance, normal };
  };

  surface.depth = (x, z, y) => {
    let deep = 0;
    for (const water of waters) {
      if (!water.open && (x < water.box.min.x || x > water.box.max.x || z < water.box.min.z || z > water.box.max.z)) continue;
      // A stream that comes down a slope is only as high as it is where one stands.
      const level = water.heights ? water.heights(x, z) : water.level;
      if (level !== null && level - y > deep) deep = level - y;
    }
    return deep;
  };

  return surface.refresh();
}
