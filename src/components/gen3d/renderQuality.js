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
