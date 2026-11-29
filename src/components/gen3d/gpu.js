// Two renderers draw the 3D viewer. WebGLRenderer runs GLSL: every shader
// the engine wrote before nodes, and any shader a model writes for itself.
// WebGPURenderer runs nodes (TSL) and nothing else: under it a ShaderMaterial
// draws black and an onBeforeCompile patch is never called.
//
// So a material that carries a shader carries it twice, on the one object:
// its GLSL as it always did, and nodes that draw the same thing (`colorNode`,
// `positionNode`, `outputNode`, ...), which the node renderer reads and the
// other never sees. Both read the same uniforms, so the code that moves a
// wave or dims a sky does not know which renderer is drawing.
//
// A scene is given to the node renderer only when everything in it is drawn
// by nodes. A model's own GLSL, a stored result that carries some, and any
// engine shader that has no nodes yet keep the scene on WebGL, where it looks
// as it always did.

import { BackSide, DoubleSide, FrontSide } from 'three';
import { NodeMaterial } from 'three/webgpu';
import { Fn, dot, float, floor, fract, materialAO, materialEmissive, materialColor, materialMetalness, materialNormal, materialRoughness, mix, positionLocal, sin, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';

// What the node renderer draws a material from. A material with one of these is drawn by nodes.
export const NODE_SLOTS = Object.freeze(['colorNode', 'opacityNode', 'alphaTestNode', 'normalNode', 'emissiveNode', 'roughnessNode', 'metalnessNode', 'positionNode',
  'outputNode', 'fragmentNode', 'vertexNode', 'aoNode', 'backdropNode', 'backdropAlphaNode', 'maskNode', 'depthNode', 'envNode', 'lightsNode', 'geometryNode',
  'castShadowNode', 'castShadowPositionNode', 'receivedShadowNode', 'receivedShadowPositionNode', 'clearcoatNode', 'clearcoatRoughnessNode', 'transmissionNode',
  'thicknessNode', 'iorNode', 'dispersionNode', 'sheenNode', 'iridescenceNode', 'specularColorNode', 'specularIntensityNode', 'sizeNode', 'rotationNode', 'scaleNode']);

// The materials three turns into node materials by itself, property for property.
const NATIVE = new Set(['MeshPhongMaterial', 'MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshToonMaterial', 'MeshBasicMaterial', 'MeshLambertMaterial',
  'MeshNormalMaterial', 'MeshMatcapMaterial', 'LineBasicMaterial', 'LineDashedMaterial', 'PointsMaterial', 'SpriteMaterial', 'ShadowMaterial']);

/** Whether `material` carries nodes of its own. */
export const hasNodes = material => !!material && NODE_SLOTS.some(slot => material[slot]);

/** The GLSL patch set on `material` itself, or null: every material inherits an empty one. Read it before setting a new patch, to hand to `pairHook`. */
export const hookOf = material => (Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile') && typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null);
const ownHook = hookOf;

/**
 * The order solid things are drawn in, as the GLSL renderer has it: by the
 * order they were given, then by material in the order materials were made,
 * and only then from near to far. Seen from far off, depth can no longer tell
 * a road from the ground it lies on, and whichever is drawn last is the one
 * shown. A road, a path or a rug is made after its ground, so by this order it
 * is the one; sorted by distance alone, as the node renderer does by itself,
 * the ground showed through it in specks.
 */
export function drawOrder(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  if (a.z !== b.z) return a.z - b.z;
  return a.id - b.id;
}

let stamped = 0;
/**
 * Says that the nodes on `material` are its own. The node renderer compiles
 * one shader for all the materials that are alike in their plain properties,
 * and counts any node as the same node: without a key of its own, a second
 * material would be drawn from the first one's nodes, with the first one's
 * uniforms. Call it whenever nodes are hung on a material that is not a node
 * material; `pairHook` does. The GLSL renderer never reads the key.
 */
export function ownNodes(material) {
  material.nodesKey = `own${++stamped}`;
  return material;
}

// The GLSL patch on a material whose nodes do the same, when every patch under it was matched too.
const matched = new WeakMap();

/**
 * Says that the GLSL patch just set on `material` has nodes that do the same.
 * `before` is the patch that was there before it, which the new one calls: a
 * chain of patches is drawn by nodes only when every link of it is. Call it
 * after setting both the patch and the nodes.
 */
export function pairHook(material, before = null) {
  ownNodes(material);
  const hook = ownHook(material);
  if (!hook) return material;
  if (!before || matched.get(material) === before) matched.set(material, hook);
  return material;
}

/**
 * Whether the node renderer draws `material` as the GLSL renderer does: it
 * is a node material, or a plain material with no shader patch, or one whose
 * patches and shaders all have nodes beside them.
 */
export function drawnByNodes(material) {
  if (!material || material.isNodeMaterial) return true;
  if (material.isShaderMaterial || material.isRawShaderMaterial) return hasNodes(material);
  if (!NATIVE.has(material.type)) return false;
  const hook = ownHook(material);
  return !hook || matched.get(material) === hook;
}

/**
 * Why the scene under `root` has to be drawn with GLSL: one line for each
 * kind of material in it that nodes cannot draw. Empty when nodes draw all
 * of it. Hidden stand-ins are counted too: a game may show them again.
 */
export function sceneNeedsWebGL(root) {
  const why = new Set();
  const judge = (material, node) => {
    if (drawnByNodes(material)) return;
    const called = material.name || node.name || 'unnamed';
    why.add(material.isShaderMaterial || material.isRawShaderMaterial ? `${material.type} (${called})` : NATIVE.has(material.type) ? `shader patch on ${material.type} (${called})` : `${material.type} (${called})`);
  };
  root?.traverse?.(node => {
    // A material made for the shadow pass alone (`customDepthMaterial`) is not judged: the node renderer never reads
    // it, and takes a caster's shape from the nodes, map and alpha test of the material it is drawn with.
    for (const material of [].concat(node.material ?? [])) if (material) judge(material, node);
  });
  return [...why].slice(0, 12);
}

// GLSL, or the WebGL renderer itself, in the source of a scene.
const GLSL_SOURCE = [
  [/\b(?:Raw)?ShaderMaterial\b/, 'a ShaderMaterial'],
  [/\bonBeforeCompile\b/, 'an onBeforeCompile patch'],
  [/\b(?:vertex|fragment)Shader\b|\bgl_(?:FragColor|Position|FragCoord|PointCoord)\b/, 'GLSL source'],
  [/\bShaderChunk\b|\bShaderLib\b|\bUniformsLib\b/, 'three.js shader chunks'],
  [/\bEffectComposer\b|\bShaderPass\b|\bRenderPass\b|\bUnrealBloomPass\b/, 'a GLSL post-processing pass'],
  [/\bWebGL(?:Cube|3D|Array)?RenderTarget\b|\bWebGLRenderer\b|\.getContext\s*\(\s*\)/, 'the WebGL renderer'],
  [/\bcsm\s*\(/, 'a custom GLSL material (csm)'],
];

/**
 * Why the source of a scene has to run on the GLSL renderer, read from its
 * text before it is built: it writes GLSL, or asks for the WebGL renderer by
 * name. `helpers` adds the engine helpers that have no nodes yet, as
 * [pattern, what] pairs. Empty when nothing in the text says so; the scene is
 * still judged by what it built (`sceneNeedsWebGL`).
 */
export function sourceNeedsWebGL(code, helpers = []) {
  const text = String(code ?? ''), why = [];
  for (const [pattern, what] of [...GLSL_SOURCE, ...helpers]) if (pattern.test(text)) why.push(what);
  return why;
}

/**
 * Which renderer draws a scene: { backend: 'webgpu' | 'webgl', reason, why }.
 * `preference` is 'auto' (nodes wherever they can draw the scene), 'webgl',
 * or 'webgpu' (nodes whatever the scene holds, for looking at what they
 * cannot draw yet); `available` whether this device has a WebGPU adapter;
 * `needs` the reasons the scene has for GLSL, from its source or from what
 * it built. `reason` names why a scene is on GLSL, for what is shown to the
 * person: 'asked', 'unavailable', 'failed' or 'scene', and '' on WebGPU.
 */
export function chooseBackend({ preference = 'auto', available = false, needs = [], failure = '' } = {}) {
  if (preference === 'webgl') return { backend: 'webgl', reason: 'asked', why: ['the GLSL renderer was asked for'] };
  if (!available) return { backend: 'webgl', reason: failure ? 'failed' : 'unavailable', why: [failure ? `the WebGPU renderer could not be used here: ${failure}` : 'this device has no WebGPU adapter'] };
  if (preference === 'webgpu') return { backend: 'webgpu', reason: '', why: [] };
  if (needs.length) return { backend: 'webgl', reason: 'scene', why: needs };
  return { backend: 'webgpu', reason: '', why: [] };
}

// What the viewer says when it is mounted on its own, outside the app's translations. The app says the same from
// `levelEditor.<key>` in its catalogue.
const NOTES = {
  rendererDrawn: 'This view is drawn with {name}.',
  rendererPartial: 'WebGPU was asked for and cannot draw all of this scene ({detail}).',
  rendererAsked: 'This view always uses WebGL.',
  rendererUnavailable: 'This device has no WebGPU graphics adapter, so WebGL draws.',
  rendererFailed: 'WebGPU did not start on this device, so WebGL draws until the app is restarted ({detail}).',
  rendererScene: 'This scene brings shaders that only WebGL can draw ({detail}).',
};

/**
 * What the viewer shows about the renderer in use: its `name`, and the
 * sentence that says why the scene is on it, as a `key` of the catalogue
 * with the `detail` that sentence names, and as `text` in English.
 * `reason` and `why` are what `chooseBackend` gave (or, for a scene judged
 * after it was built, 'scene' and what `sceneNeedsWebGL` found); `failure`
 * is what `gpuFailure` says.
 */
export function backendNote({ backend = 'webgl', reason = '', why = [], failure = '' } = {}) {
  const name = backend === 'webgpu' ? 'WebGPU' : 'WebGL', list = [].concat(why ?? []).join(', ');
  const [key, detail] = backend === 'webgpu' ? (list ? ['rendererPartial', list] : ['rendererDrawn', ''])
    : reason === 'asked' ? ['rendererAsked', '']
      : reason === 'failed' ? ['rendererFailed', failure || 'it did not start']
        : reason === 'unavailable' ? ['rendererUnavailable', '']
          : reason === 'scene' && list ? ['rendererScene', list] : ['rendererDrawn', ''];
  return { name, key, detail, text: NOTES[key].replace('{name}', name).replace('{detail}', detail) };
}

/** The sharpest filtering at a glancing angle that `renderer` offers, whichever renderer it is. */
export const maxAnisotropy = renderer => renderer?.capabilities?.getMaxAnisotropy?.() ?? renderer?.getMaxAnisotropy?.() ?? 1;

let adapter = null, failed = '';
/**
 * Whether this device can draw with WebGPU on its graphics hardware. Asked
 * once. A software adapter does not count: it draws, far too slowly, and the
 * GLSL renderer is what such a device has always used.
 */
export function gpuAvailable() {
  if (failed) return Promise.resolve(false);
  adapter ??= (async () => {
    try {
      const found = typeof navigator !== 'undefined' && navigator.gpu ? await navigator.gpu.requestAdapter() : null;
      return !!found && !(found.info?.isFallbackAdapter ?? found.isFallbackAdapter);
    } catch { return false; }
  })();
  return adapter;
}

/**
 * Says that nodes cannot draw on this device after all: an adapter was offered and the renderer did not start on it,
 * or its device was lost. Every scene from then on is given to GLSL, which is what still draws.
 */
export function gpuFailed(why) { failed = String(why?.message ?? why ?? '').trim().slice(0, 200) || 'it did not start'; }
/** Why nodes were given up on this device, or '' while they have not been. */
export const gpuFailure = () => failed;

/**
 * What the node renderer makes of a ShaderMaterial: a material drawn by the
 * nodes that were hung on it, unlit unless they say otherwise. Its GLSL is
 * carried along and never read.
 */
export class PairedShaderMaterial extends NodeMaterial {
  constructor() {
    super();
    this.isPairedShaderMaterial = true;
    this.lights = false;
    this.fog = false;
  }
}

/**
 * Teaches a node renderer to draw as the GLSL one does: ShaderMaterials from
 * their nodes, and shadows from the same faces. The GLSL renderer puts the far
 * side of a one-sided surface into a shadow map unless a material says
 * otherwise, which keeps a lit face from shadowing itself; the node renderer
 * puts the near side. Each material is told the GLSL choice the first time it
 * casts a shadow, whenever it joined the scene.
 */
export function registerPairs(renderer) {
  renderer.library.addMaterial(PairedShaderMaterial, 'ShaderMaterial');
  renderer.setOpaqueSort(drawOrder);
  const draw = renderer.renderObject;
  renderer.renderObject = function (object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId) {
    if (scene.overrideMaterial?.isShadowPassMaterial && material.shadowSide === null && material.side !== DoubleSide) material.shadowSide = material.side === BackSide ? FrontSide : BackSide;
    return draw.call(this, object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
  };
  const init = renderer.init;
  renderer.init = async function (...given) {
    const ready = await init.apply(this, given);
    outlive(this);
    current(this);
    replaced(this);
    return ready;
  };
  return renderer;
}

// The node renderer reads its lights once for each animation frame, not for each picture. A picture drawn in the
// middle of a frame right after something was set for it (a snapshot, a review view, a thumbnail) then showed the
// light as it was. Every further picture asked for from outside within one frame counts as a frame of its own; the
// renders one picture is made of (shadows, the scene pass, a mirror) stay in the frame of the picture they belong to,
// so nothing is drawn twice for it.
function current(renderer) {
  const frame = renderer._nodes?.nodeFrame, render = renderer.render;
  if (!frame || typeof frame.frameId !== 'number' || typeof render !== 'function') return;
  let within = 0, last = -1;
  renderer.render = function (scene, camera) {
    if (within === 0) {
      if (last === frame.frameId) frame.frameId++;
      last = frame.frameId;
    }
    within++;
    try { return render.call(this, scene, camera); } finally { within--; }
  };
}

// The textures of a render target are replaced in three ways: the target is disposed, one of its textures is, or one
// is marked as changed. Only the first tells the renderer all of it. After the other two it went on drawing into the
// views it had kept of textures that were gone, and whatever sampled them stayed bound to them: the graphics device
// refused every frame from then on ("Destroyed texture used in a submit"), for a shadow map as for any other target.
// Wherever a texture of a render target is destroyed, the views kept for drawing into that target go with it, and the
// texture counts as changed, so everything bound to it looks it up again.
function replaced(renderer) {
  const backend = renderer.backend, destroy = backend?.destroyTexture;
  if (typeof destroy !== 'function' || typeof backend.get !== 'function' || typeof backend.has !== 'function') return;
  backend.destroyTexture = function (texture, ...rest) {
    const done = destroy.call(this, texture, ...rest), target = texture?.renderTarget;
    if (target?.isRenderTarget) {
      if (this.has(target)) this.get(target).descriptors = undefined;
      texture.version++;
    }
    return done;
  };
}

// What a node renderer drew listens for its material being disposed, and goes on listening after the renderer itself
// is disposed. A material that outlives its renderer (an editor's gizmo, a shared surface) is then released by a
// renderer that has forgotten it, and three takes it that whatever is released was built: it throws, in the middle of
// whatever disposed the material. Releasing what is already forgotten is nothing to do.
function outlive(renderer) {
  const nodes = renderer._nodes, release = nodes?.delete;
  if (typeof release !== 'function' || !nodes.data) return;
  nodes.delete = function (object) {
    if (object?.isRenderObject && this.data.get(object)?.nodeBuilderState === undefined) { this.data.delete(object); return null; }
    return release.call(this, object);
  };
}

const nodes = new WeakMap();

/**
 * The node that reads a GLSL uniform: `holder` is the `{ value }` a shader
 * was given. A vector, colour or matrix is read from the same object, so it
 * is never copied; a number is read again before each render. One node for
 * each holder, however often it is asked for.
 */
export function shared(holder) {
  if (nodes.has(holder)) return nodes.get(holder);
  const value = holder.value;
  const node = Array.isArray(value) ? uniformArray(value)
    : value !== null && typeof value === 'object' ? uniform(value)
      : uniform(typeof value === 'boolean' ? (value ? 1 : 0) : +value || 0).onRenderUpdate(() => (typeof holder.value === 'boolean' ? (holder.value ? 1 : 0) : +holder.value || 0));
  nodes.set(holder, node);
  return node;
}

/**
 * What a material is drawn from before the patch now being written: the nodes
 * an earlier patch left on it, or else what its own properties give. A patch
 * reads these and puts its result back in the same slot, so patches stack in
 * the order they were applied, as their GLSL does.
 */
export const drawn = Object.freeze({
  /** vec4: colour and map, with their alpha. */
  color: material => vec4(material.colorNode ?? materialColor),
  roughness: material => float(material.roughnessNode ?? materialRoughness),
  metalness: material => float(material.metalnessNode ?? materialMetalness),
  /** The shading normal in view space, normal map included. */
  normal: material => vec3(material.normalNode ?? materialNormal),
  /** How much ambient light a place keeps, 1 where the material has no occlusion map. */
  ao: material => float(material.aoNode ?? Fn(({ material: built }) => (built.aoMap ? materialAO : float(1)))()),
  /** The light a surface gives off by itself: its emissive colour, strength and map. */
  emissive: material => vec3(material.emissiveNode ?? materialEmissive),
  /** Where a vertex is, in the object's own space. */
  position: material => vec3(material.positionNode ?? positionLocal),
});

// The value noise the GLSL patches share, to the same constants, so a surface is mottled alike by either renderer.
const hash2 = /*@__PURE__*/ Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const hash3 = /*@__PURE__*/ Fn(([p]) => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453)));
/** Smooth noise over a plane, 0 to 1. */
export const noise2 = /*@__PURE__*/ Fn(([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(hash2(i), hash2(i.add(vec2(1, 0))), u.x), mix(hash2(i.add(vec2(0, 1))), hash2(i.add(vec2(1, 1))), u.x), u.y);
});
/** Smooth noise through space, 0 to 1. */
export const noise3 = /*@__PURE__*/ Fn(([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(mix(hash3(i), hash3(i.add(vec3(1, 0, 0))), u.x), mix(hash3(i.add(vec3(0, 1, 0))), hash3(i.add(vec3(1, 1, 0))), u.x), u.y),
    mix(mix(hash3(i.add(vec3(0, 0, 1))), hash3(i.add(vec3(1, 0, 1))), u.x), mix(hash3(i.add(vec3(0, 1, 1))), hash3(i.add(vec3(1, 1, 1))), u.x), u.y), u.z);
});
