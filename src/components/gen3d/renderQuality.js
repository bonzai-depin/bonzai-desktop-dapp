import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Frame the actual box from the chosen view, rather than a bounding sphere.
// Shallow levels otherwise occupy a small island in the middle of the preview.
export function fitLevelOrbit(bounds, fovDegrees, aspect) {
  const target = bounds.getCenter(new THREE.Vector3());
  const direction = new THREE.Vector3(.78, .72, .92).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0), direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const tanY = Math.tan(THREE.MathUtils.degToRad(fovDegrees) / 2);
  const tanX = tanY * Math.max(aspect, .1);
  let distance = 1;
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
    const offset = new THREE.Vector3(x,y,z).sub(target);
    distance = Math.max(distance, offset.dot(direction) + 1.12 * Math.max(Math.abs(offset.dot(right)) / tanX, Math.abs(offset.dot(up)) / tanY));
  }
  return { target, position: target.clone().addScaledVector(direction, distance), distance };
}

// Renderer responsibilities apply to old saved generations as well as new ones.
// Material identity, custom shaders and intentionally unlit effects stay authored.
export function prepareGeneratedSurfaces(root, maxAnisotropy = 8) {
  root.traverse(node => {
    if (!node.isMesh || !node.geometry) return;
    const materials = (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean);
    const lit = materials.filter(material => material.isMeshStandardMaterial || material.isMeshPhongMaterial || material.isMeshLambertMaterial);
    if (!lit.length) return;
    if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
    const opaque = lit.some(material => !material.transmission && (!material.transparent || material.alphaTest > 0));
    // Explicit opt-out for particles, glass effects and deliberate shadow proxies.
    node.castShadow = node.userData.castShadow ?? opaque;
    node.receiveShadow = node.userData.receiveShadow ?? true;
    for (const material of lit) {
      for (const key of ['map', 'emissiveMap']) {
        const texture = material[key];
        if (texture?.isTexture && texture.colorSpace === THREE.NoColorSpace &&
            (texture.isCanvasTexture || texture.image?.tagName === 'IMG')) {
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.needsUpdate = true;
        }
      }
      for (const key of ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap']) {
        const texture = material[key];
        if (!texture?.isTexture) continue;
        texture.anisotropy = Math.max(1, Math.min(maxAnisotropy, 8));
        texture.needsUpdate = true;
      }
    }
  });
}

// A machined or sawn edge is never perfectly sharp, and that thin rounded
// edge is what catches the light and lets a form read. Models build mostly
// from plain boxes, so an untouched box gets a bevel sized to the whole object.
// Boxes that were reshaped, subdivided, or marked `userData.sharp` are left alone.
// In a level or a game (`world`) the bevel is a mason's or a joiner's chamfer of a
// few centimetres whatever the size of the map, and the triangles it costs are capped.
export function softenBoxEdges(root, { budget = 150000, world = false } = {}) {
  if (root.userData?.sharp) return 0;
  root.updateWorldMatrix(true, true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).length();
  if (!(size > 0)) return 0;
  const cache = new Map(), scale = new THREE.Vector3(), extent = new THREE.Vector3(), centre = new THREE.Vector3();
  let softened = 0, spent = 0;
  root.traverse(node => {
    const geometry = node.geometry, q = geometry?.parameters;
    if (!node.isMesh || geometry.type !== 'BoxGeometry' || node.userData.sharp || geometry.morphAttributes?.position) return;
    if (geometry.attributes.position?.count !== 24 || (q.widthSegments || 1) * (q.heightSegments || 1) * (q.depthSegments || 1) !== 1) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    geometry.boundingBox.getSize(extent); geometry.boundingBox.getCenter(centre);
    const authored = [q.width, q.height, q.depth];
    if (authored.some((value, axis) => !(value > 0) || Math.abs(extent.getComponent(axis) - value) > value * 1e-4)) return;
    // Every vertex still on a corner: a tapered or sculpted box keeps the shape its author gave it.
    const position = geometry.attributes.position;
    for (let i = 0; i < 24; i++) for (let axis = 0; axis < 3; axis++) {
      if (Math.abs(Math.abs(position.getComponent(i, axis) - centre.getComponent(axis)) - authored[axis] / 2) > authored[axis] * 1e-4) return;
    }
    node.getWorldScale(scale);
    const metres = authored.map((value, axis) => value * Math.abs(scale.getComponent(axis)));
    const radius = Math.min(Math.min(...metres) * .12, world ? .035 : size * .006);
    // A bevel thinner than a pixel at any sensible framing only costs triangles.
    if (!(radius > (world ? .004 : size * .0008))) return;
    const instances = node.isInstancedMesh ? node.count : 1;
    if (spent + 96 * instances > budget) return;
    const key = `${geometry.uuid}:${metres.map(value => value.toFixed(5)).join(':')}`;
    if (!cache.has(key)) {
      const rounded = new RoundedBoxGeometry(metres[0], metres[1], metres[2], 1, radius);
      // Built at world size so the bevel is even on a stretched box, then returned to the mesh's own scale.
      rounded.scale(1 / Math.abs(scale.x), 1 / Math.abs(scale.y), 1 / Math.abs(scale.z)).translate(centre.x, centre.y, centre.z);
      rounded.name = geometry.name; rounded.userData = { ...geometry.userData, softened: true };
      cache.set(key, rounded);
    }
    node.geometry = cache.get(key);
    spent += 96 * instances; softened++;
  });
  return softened;
}

// Fit in light space, not in camera space. Fixed +/-4m shadow bounds silently
// lost almost all shadows on level-sized scenes (and on off-centre assets).
export function fitDirectionalShadow(light, bounds) {
  if (!light?.shadow || bounds.isEmpty()) return;
  light.updateMatrixWorld(true);
  light.target.updateMatrixWorld(true);
  light.shadow.updateMatrices(light);
  const box = new THREE.Box3();
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        box.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(light.shadow.camera.matrixWorldInverse));
      }
    }
  }
  const size = box.getSize(new THREE.Vector3());
  const padding = Math.max(.1, Math.max(size.x, size.y) * .04);
  const camera = light.shadow.camera;
  camera.left = box.min.x - padding;
  camera.right = box.max.x + padding;
  camera.bottom = box.min.y - padding;
  camera.top = box.max.y + padding;
  camera.near = Math.max(.01, -box.max.z - padding);
  camera.far = Math.max(camera.near + 1, -box.min.z + padding);
  camera.updateProjectionMatrix();
  const texel = Math.max(size.x, size.y) / light.shadow.mapSize.x;
  light.shadow.normalBias = Math.max(.001, texel * .6);
  light.shadow.bias = -.00008;
  light.shadow.needsUpdate = true;
}

// ── How much a scene is made of, at each performance setting ─────────────────

/**
 * What a level is built from at each performance setting. The setting used
 * to change only how a frame was drawn (its resolution, its shadows, its
 * post-processing) while every tier drew the same triangles, so "low" was as
 * slow as "high" wherever the scene itself was the cost. Now it also says how
 * much there is to draw:
 *   trees   how many of a stand are modelled in full (`hero`) and how many
 *           more as the lighter model (`mid`); the rest are the far model;
 *   cover   how thick grass, flowers, stones and litter are scattered (1 is
 *           the density they were tuned at);
 *   land    how coarse the land is cut (1 is the tuned cell; 1.5 is cells
 *           half as wide again, less than half the triangles);
 *   life    how many animals a level has of what it would have;
 *   bevels  how many triangles may be spent taking the edge off boxes;
 *   shadows every how many frames the sun's shadow is drawn again: a level
 *           stands still, and a shadow a frame old is the same shadow.
 * A scene is built to the tier it is built under and keeps that until it is
 * built again.
 */
export const GEOMETRY = Object.freeze({
  low: Object.freeze({ trees: Object.freeze({ hero: 8, mid: 40 }), cover: .35, land: 1.6, life: .5, bevels: 40000, shadows: 3 }),
  medium: Object.freeze({ trees: Object.freeze({ hero: 20, mid: 90 }), cover: .65, land: 1.25, life: .75, bevels: 80000, shadows: 2 }),
  high: Object.freeze({ trees: Object.freeze({ hero: 40, mid: 140 }), cover: 1, land: 1, life: 1, bevels: 120000, shadows: 2 }),
  ultra: Object.freeze({ trees: Object.freeze({ hero: 90, mid: 260 }), cover: 1.6, land: .75, life: 1.3, bevels: 240000, shadows: 1 }),
});
/** The row of `GEOMETRY` for a setting; anything unknown is 'high'. */
export const geometryFor = level => GEOMETRY[level] ?? GEOMETRY.high;

// ── Faces that lie in one another ────────────────────────────────────────────

/**
 * How near a camera sees, for how far it stands from the level it looks at
 * (metres). A depth buffer is spent between the near plane and the far one,
 * and nearly all of it close to the near plane: a camera that keeps 5 cm of
 * sight while it hangs a hundred metres over a level has none left to tell a
 * road from the grass under it, and the two flash through each other. So the
 * near plane goes out as the camera does. Inside the level it is the 10 cm a
 * walker needs, which is twice the depth of the 5 cm it used to be.
 */
export const nearPlaneFor = away => Math.min(4, Math.max(.1, (Number.isFinite(away) ? away : 0) * .5));

const FLAT = new Set(['BoxGeometry', 'PlaneGeometry', 'CircleGeometry', 'RingGeometry', 'CylinderGeometry', 'RoundedBoxGeometry', 'ShapeGeometry']);
// Faces this near to one plane are the same face: a model writes 0.1 + 0.2 and means 0.3.
const SAME_PLANE = .002;
// A slab this thin lying this near over a broader one lies on it: a road on the ground, a rug on a floor, a pond on a lawn.
const LIES_WITHIN = .15, LIES_THIN = .35;

/**
 * Parts drawn in the same plane are told which of them is in front. A model
 * lays a floor flush with the ground, crosses two roads at one height, sets a
 * panel flush in a wall: two faces at the same depth, and the picture cannot
 * decide between them, so they flash through each other at every step. And
 * what lies a few centimetres over something broader (a road on the ground,
 * a rug on a floor) does the same from far off, where a depth buffer no
 * longer tells them apart.
 *
 * Of two faces in one plane the smaller part stands proud of the larger by a
 * few millimetres, more for a part that is seen from far (a road) than for
 * one that is not (a rug): the part itself is moved, or made that much
 * thicker where it is flush on both sides, so it holds on either renderer
 * and whatever its material is. What lies just over something broader is
 * drawn a hair nearer (polygon offset) where its material is its own to
 * change: where nothing that lies under anything is painted with it too.
 * `under(x, z, near, reach)` is the land of the scene (terrainUnder), for
 * what lies on that. No material is copied: one that is still waiting for
 * its photograph, or carries a shader of its own, stays the one it was.
 * Returns how many parts were changed.
 */
export function settleCoplanar(root, options = {}) {
  // A part made thicker to stand proud on both sides can come to share a plane it did not share before: asked again
  // until nothing does, which is the second time in all but a contrived scene.
  const changed = new Set();
  for (let round = 0; round < 4; round++) { const now = partFaces(root, options); if (!now.length) break; for (const node of now) changed.add(node); }
  return changed.size;
}

function partFaces(root, { scale = 1, limit = 6000, under = null } = {}) {
  root.updateWorldMatrix(true, true);
  const metre = scale, parts = [], column = new THREE.Vector3(), box = new THREE.Box3(), painted = new Map();
  root.traverse(node => {
    if (!node.isMesh || !node.material) return;
    for (const material of [].concat(node.material)) if (material) (painted.get(material) ?? painted.set(material, []).get(material)).push(node);
    if (node.isInstancedMesh || node.isSkinnedMesh || !node.geometry?.attributes?.position || !FLAT.has(node.geometry.type) || Array.isArray(node.material)) return;
    if (node.userData?.retired || node.userData?.cover || node.userData?.excludeFromBBox || node.userData?.isWaterfall || node.userData?.isWaterPlane || node.geometry.userData?.landform || node.material.isShaderMaterial) return;
    for (let at = node; at; at = at.parent) { if (!at.visible) return; if (at === root) break; }
    // Which of the world's axes its own run along: a part turned on a slant has faces in no plane another part shares by chance.
    const axes = [0, 1, 2].map(i => { column.setFromMatrixColumn(node.matrixWorld, i).normalize(); return Math.abs(column.x) > .9999 ? 0 : Math.abs(column.y) > .9999 ? 1 : Math.abs(column.z) > .9999 ? 2 : -1; });
    const level = axes.includes(1), square = axes.every(axis => axis >= 0);
    if (!level && !square) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    box.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
    if (box.isEmpty()) return;
    parts.push({ node, axes, min: box.min.toArray(), max: box.max.toArray(), square, rank: 0, lies: false, proud: [[false, false], [false, false], [false, false]], order: parts.length });
  });
  if (parts.length < 2 || parts.length > limit) return [];

  // Every face of every part, filed under the plane it lies in and the way it looks.
  const planes = new Map(), file = (key, entry) => (planes.get(key) ?? planes.set(key, []).get(key)).push(entry);
  for (const part of parts) for (const axis of part.square ? [0, 1, 2] : [1]) {
    const thin = part.max[axis] - part.min[axis] < SAME_PLANE * metre;
    for (const side of [0, 1]) {
      const value = side ? part.max[axis] : part.min[axis], [u, v] = [0, 1, 2].filter(other => other !== axis);
      const area = (part.max[u] - part.min[u]) * (part.max[v] - part.min[v]);
      if (!(area > 0)) continue;
      // A sheet with no thickness looks both ways.
      for (const way of thin ? [0, 1] : [side]) file(`${axis}:${way}:${Math.round(value / (SAME_PLANE * metre))}`, { part, axis, way, u, v, area, value });
    }
  }
  const overlap = (a, b, u, v) => Math.min(a.max[u], b.max[u]) - Math.max(a.min[u], b.min[u]) > 1e-4 * metre && Math.min(a.max[v], b.max[v]) - Math.max(a.min[v], b.min[v]) > 1e-4 * metre;
  // Larger faces first: whatever lies in a larger face stands a step in front of it.
  const pairs = [];
  for (const [key, list] of planes) {
    const [axis, way, slot] = key.split(':').map(Number), near = [...list, ...(planes.get(`${axis}:${way}:${slot + 1}`) ?? [])];
    if (near.length < 2 || near.length > 1500) continue;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < near.length; j++) {
      const a = list[i], b = near[j];
      if (a.part === b.part || Math.abs(a.value - b.value) > SAME_PLANE * metre || !overlap(a.part, b.part, a.u, a.v)) continue;
      const first = a.area > b.area || (a.area === b.area && a.part.order < b.part.order);
      pairs.push(first ? [a.part, b.part, a.area, axis, way] : [b.part, a.part, b.area, axis, way]);
    }
  }
  pairs.sort((a, b) => b[2] - a[2] || a[0].order - b[0].order);
  for (const [behind, front, , axis, way] of pairs) { if (front.rank <= behind.rank) front.rank = Math.min(8, behind.rank + 1); front.proud[axis][way] = true; }

  // What lies on something broader, a little above it: the top of a thin, level slab over the top of a wider part.
  const tops = parts.map(part => ({ part, top: part.max[1], area: (part.max[0] - part.min[0]) * (part.max[2] - part.min[2]) })).filter(entry => entry.area > 0).sort((a, b) => a.top - b.top);
  const lain = new Set();
  for (let i = 0; i < tops.length && tops.length <= 3000; i++) for (let j = i + 1; j < tops.length && tops[j].top - tops[i].top <= LIES_WITHIN * metre; j++) {
    const below = tops[i], over = tops[j];
    if (over.top - below.top <= SAME_PLANE * metre || over.part.max[1] - over.part.min[1] > LIES_THIN * metre || over.area >= below.area || !overlap(below.part, over.part, 0, 2)) continue;
    over.part.lies = true; lain.add(below.part.node);
  }
  // And on the land itself, which is no flat part: `under(x, z, near, reach)` is how high it stands at a place.
  if (under) for (const { part, top } of tops) {
    if (part.lies || part.max[1] - part.min[1] > LIES_THIN * metre || part.node.userData?.groundFrom) continue;
    const land = under((part.min[0] + part.max[0]) / 2, (part.min[2] + part.max[2]) / 2, top, 2 * metre);
    if (land !== null && land !== undefined && top - land > -SAME_PLANE * metre && top - land <= LIES_WITHIN * metre) part.lies = true;
  }

  const changed = [], at = new THREE.Vector3();
  for (const part of parts) {
    const { node } = part;
    let touched = false;
    if (part.rank) {
      // Proud by a few millimetres for each thing it lies in: more where it is long enough to be seen from far.
      const reach = Math.max(part.max[0] - part.min[0], part.max[1] - part.min[1], part.max[2] - part.min[2]);
      const lift = part.rank * Math.min(.012 * metre, Math.max(SAME_PLANE * 1.5 * metre, reach * .0015));
      for (let axis = 0; axis < 3; axis++) {
        const [low, high] = part.proud[axis];
        if (!low && !high) continue;
        const own = part.axes.indexOf(axis), thick = part.max[axis] - part.min[axis];
        if (low && high && own >= 0 && thick > SAME_PLANE * metre) node.scale.setComponent(own, node.scale.getComponent(own) * (thick + 2 * lift) / thick);
        else { node.getWorldPosition(at).setComponent(axis, at.getComponent(axis) + (high ? lift : -lift)); node.position.copy(node.parent ? node.parent.worldToLocal(at) : at); }
        touched = true;
      }
      if (touched) node.updateWorldMatrix(false, true);
    }
    // A hair nearer in the depth of the picture, where the material is this part's to change.
    const material = node.material;
    if (part.lies && !material.polygonOffset && painted.get(material).every(user => !lain.has(user) && parts.some(other => other.node === user && other.lies))) {
      material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -2;
    }
    if (part.lies && material.polygonOffset && !node.userData.liesForward) { node.userData.liesForward = true; touched = true; }
    if (touched) changed.push(node);
  }
  return changed;
}
