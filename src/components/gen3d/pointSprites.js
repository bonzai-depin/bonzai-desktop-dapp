// Points under the node renderer. WebGPU draws a point as one pixel, so a
// `Points` with a PointsMaterial comes out as dust there whatever size, map
// or attenuation the material asks for. Each one is given a stand-in instead:
// a square for every point, turned to the camera, sized and coloured as GLSL
// would draw it. The stand-in copies nothing: it reads the positions and
// colours of the `Points` and the values of its material as they are each
// frame, so the code that moves a spark or fades a cloud needs to know
// nothing of it. The `Points` stays where the scene put it, under its name,
// with its `visible` still deciding whether anything is seen. The GLSL
// renderer draws points itself and none of this is called for it.
//
// Points drawn by a shader of the engine's own (stars, a nebula, particles in
// a flow) are stood in for the same way. Their material carries, beside its
// GLSL, the nodes that say where each point is, how many pixels across it is
// and what is painted on its square (`sizeNode` and `colorNode`, with
// `positionNode` when the shader moves its points): engineNodes.js writes
// them, from the same uniforms and the same vertex attributes.

import * as THREE from 'three';
import { PointsNodeMaterial } from 'three/webgpu';
import { float, instancedBufferAttribute, reference, vec4 } from 'three/tsl';
import { hookOf } from './gpu.js';

const HOLDER = 'BonzAI_PointSprites';
// What a stand-in takes over from the material of its points, as it is that frame.
const STATE = ['transparent', 'blending', 'blendSrc', 'blendDst', 'blendEquation', 'blendSrcAlpha', 'blendDstAlpha', 'blendEquationAlpha', 'premultipliedAlpha',
  'depthTest', 'depthWrite', 'depthFunc', 'colorWrite', 'alphaTest', 'dithering'];
// The same, for what changes the shader itself.
const SHADER = ['fog', 'toneMapped', 'sizeAttenuation', 'alphaToCoverage'];
// A shader of the engine's own sizes its points itself, so nothing is left for the material to attenuate.
const SHADER_OWN = ['fog', 'toneMapped', 'alphaToCoverage'];

/** Whether `material` is a shader for points that carries the nodes a stand-in is drawn from. */
export const shaderPoints = material => !!material && (material.isShaderMaterial || material.isRawShaderMaterial) && !!material.sizeNode && !!material.colorNode;

// The stand-ins of each scene that has some.
const scenes = new WeakMap();

const numbers = attribute => (attribute?.isInterleavedBufferAttribute ? attribute.data : attribute);
const readable = (attribute, sizes) => !!attribute && sizes.includes(attribute.itemSize) && numbers(attribute).array instanceof Float32Array;

/**
 * Whether `node` is a `Points` this module draws: plain floats for positions, and either a PointsMaterial with no
 * shader of its own or a shader that has its nodes beside it.
 */
function claimed(node) {
  const material = node?.isPoints ? node.material : null;
  if (!material || Array.isArray(material) || material.isNodeMaterial) return false;
  const geometry = node.geometry;
  if (!geometry?.isBufferGeometry || geometry.morphAttributes?.position || !readable(geometry.getAttribute('position'), [3])) return false;
  if (shaderPoints(material)) return true;
  if (!material.isPointsMaterial || hookOf(material)) return false;
  return !material.vertexColors || !geometry.getAttribute('color') || readable(geometry.getAttribute('color'), [3, 4]);
}

/**
 * A vertex attribute of some points, read once for each square in place of once for each corner. The same numbers,
 * never a copy. What the nodes of a shader for points read their `attribute`s through.
 */
export function perPoint(attribute, type) {
  return each(attribute, type);
}

function each(attribute, type) {
  const source = numbers(attribute), interleaved = !!attribute.isInterleavedBufferAttribute;
  const view = new THREE.InstancedInterleavedBuffer(source.array, interleaved ? source.stride : attribute.itemSize, 1);
  // Sent to the GPU again whenever the points' own numbers are.
  Object.defineProperty(view, 'version', { get: () => source.version, set() {} });
  return instancedBufferAttribute(view, type, view.stride, interleaved ? attribute.offset : 0).setInstanced(true);
}

// What the nodes of a stand-in were built from. When any of it is replaced they are built again.
function madeFrom(points) {
  const geometry = points.geometry, material = points.material, position = geometry.getAttribute('position'), color = material.vertexColors ? geometry.getAttribute('color') ?? null : null;
  if (shaderPoints(material)) return [position, numbers(position).array, material.positionNode ?? null, material.sizeNode, material.colorNode, material.opacityNode ?? null];
  return [position, numbers(position).array, color, color && numbers(color).array, !!material.map, !!material.alphaMap];
}

function draw(entry) {
  const { points, sprite } = entry, source = points.material, geometry = points.geometry, material = sprite.material;
  if (shaderPoints(source)) {
    // The shader's own nodes: where it puts each point, the pixels it gives it, and what it paints on the square.
    material.positionNode = source.positionNode ?? each(geometry.getAttribute('position'), 'vec3');
    material.sizeNode = source.sizeNode;
    material.colorNode = source.colorNode;
    material.opacityNode = source.opacityNode ?? float(1);
    material.sizeAttenuation = false;
    material.needsUpdate = true;
    entry.from = madeFrom(points);
    return;
  }
  const color = source.vertexColors ? geometry.getAttribute('color') : null;
  // Where the square stands; its corners are set out from there on screen, `size` across.
  material.positionNode = each(geometry.getAttribute('position'), 'vec3');
  material.sizeNode = reference('size', 'float', source);
  let tint = vec4(reference('color', 'color', source), 1);
  if (source.map) tint = tint.mul(reference('map', 'texture', source));
  if (color) tint = tint.mul(color.itemSize === 4 ? each(color, 'vec4') : vec4(each(color, 'vec3'), 1));
  material.colorNode = tint;
  material.opacityNode = source.alphaMap ? reference('opacity', 'float', source).mul(reference('alphaMap', 'texture', source).g) : reference('opacity', 'float', source);
  material.needsUpdate = true;
  entry.from = madeFrom(points);
}

/**
 * Draws every `Points` with a PointsMaterial, or with a shader that has its
 * nodes beside it, in `scene` as the GLSL renderer would, for a scene the
 * node renderer draws. Call it once the scene is
 * built, and again after each build: it takes on the points it has not met
 * and lets go of those that have left. In between it keeps up by itself,
 * every frame, with whatever the scene does to its points and their
 * materials, and with points made since: a spark a game throws is a square
 * from its first frame.
 *
 * Returns { holder, count, refresh(), dispose() }: `dispose` hands the points
 * back as they were, for a scene that goes back to the GLSL renderer.
 */
export function spritePoints(scene) {
  if (!scene?.isObject3D) return null;
  const known = scenes.get(scene);
  if (known) return known.refresh();

  const holder = new THREE.Group(), entries = new Map();
  holder.name = HOLDER; holder.matrixAutoUpdate = false;
  holder.userData.excludeFromBBox = true;

  const adopt = points => {
    const sprite = new THREE.Sprite(new PointsNodeMaterial());
    sprite.name = `${points.name || 'points'}:sprites`;
    // The squares stand where the points are, not where the one square of the stand-in is: nothing can be culled or measured by it.
    sprite.frustumCulled = false; sprite.matrixAutoUpdate = false; sprite.matrixWorldAutoUpdate = false;
    sprite.userData.excludeFromBBox = true;
    // A ray meant for the stand-in is one meant for the points.
    sprite.raycast = (raycaster, hits) => THREE.Points.prototype.raycast.call(points, raycaster, hits);
    const entry = { points, sprite, mask: points.layers.mask, from: null };
    entries.set(points, entry); holder.add(sprite);
    draw(entry);
  };

  const release = entry => {
    const { points, sprite } = entry;
    if (points.layers.mask === 0) points.layers.mask = entry.mask;
    holder.remove(sprite); sprite.material.dispose();
    entries.delete(points);
  };

  // Whether the points are still in the scene, and whether they are to be seen: 'gone', 'hidden' or 'shown'.
  const standing = points => {
    let shown = true;
    for (let node = points; node; node = node.parent) {
      if (node === scene) return shown ? 'shown' : 'hidden';
      if (!node.visible) shown = false;
    }
    return 'gone';
  };

  const refresh = () => {
    scene.traverse(node => { if (!entries.has(node) && claimed(node)) adopt(node); });
    for (const entry of [...entries.values()]) if (standing(entry.points) === 'gone' || !claimed(entry.points)) release(entry);
    return handle;
  };

  const follow = () => {
    refresh();
    for (const entry of [...entries.values()]) {
      const { points, sprite } = entry, stands = standing(points);
      if (stands === 'gone' || !claimed(points)) { release(entry); continue; }
      const source = points.material, material = sprite.material, geometry = points.geometry;
      if (madeFrom(points).some((value, index) => value !== entry.from[index])) draw(entry);
      // An alpha test is compiled in or left out; where it cuts is only a number.
      if (material.alphaTest > 0 !== source.alphaTest > 0) material.needsUpdate = true;
      for (const key of STATE) if (material[key] !== source[key]) material[key] = source[key];
      for (const key of shaderPoints(source) ? SHADER_OWN : SHADER) if (material[key] !== source[key]) { material[key] = source[key]; material.needsUpdate = true; }
      // The points themselves are kept out of every camera, and the squares go wherever the points were let.
      if (points.layers.mask !== 0) { entry.mask = points.layers.mask; points.layers.mask = 0; }
      sprite.layers.mask = entry.mask;
      const total = geometry.getAttribute('position').count, range = geometry.drawRange, count = Math.max(0, Math.min(total, Number.isFinite(range.count) ? range.start + range.count : total));
      sprite.count = count;
      sprite.visible = stands === 'shown' && count > 0 && source.visible !== false;
      sprite.renderOrder = points.renderOrder;
      points.updateWorldMatrix(true, false);
      sprite.matrixWorld.copy(points.matrixWorld);
    }
  };
  // Three brings every matrix of a scene up to date before it draws it: that is when the stand-ins catch up with their points.
  holder.updateMatrixWorld = follow;

  const dispose = () => {
    for (const entry of [...entries.values()]) release(entry);
    holder.removeFromParent();
    scenes.delete(scene);
  };

  const handle = { holder, get count() { return entries.size; }, refresh, dispose };
  scenes.set(scene, handle);
  scene.add(holder);
  refresh(); follow();
  return handle;
}
