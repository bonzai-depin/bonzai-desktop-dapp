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

// Which nodes hang on a material, slot by slot, by their ids.
const slotKey = material => { let key = ''; for (const slot of NODE_SLOTS) { const node = material[slot]; key += node ? `${node.id ?? 'x'}.` : '.'; } return key; };

/**
 * Says that `material` carries nodes of its own, and gives it the key the
 * node renderer tells it from other materials by. The renderer compiles one
 * shader for all the materials that are alike in their plain properties and
 * takes no notice of nodes hung on one: without a key, a second material
 * would be drawn from the first one's nodes, with the first one's uniforms.
 *
 * The key names the nodes themselves (and the side drawn, which the nodes
 * here ask about and the renderer's own key cannot tell a back from both), so
 * two materials have the same key exactly when they hold the same nodes. That
 * is what lets one shader serve many surfaces: a shader takes a few hundredths
 * of a second to build and a level has hundreds of materials, most of them
 * dressed alike (`dressAlike`). It is read each time the renderer asks, so
 * nodes hung later change it by themselves. Call it whenever nodes are hung
 * on a material that is not a node material; `pairHook` does. The GLSL
 * renderer never reads the key.
 */
export function ownNodes(material) {
  if (!Object.getOwnPropertyDescriptor(material, 'nodesKey')?.get)
    Object.defineProperty(material, 'nodesKey', { get() { return `nodes:${slotKey(this)}:${this.side}`; }, enumerable: true, configurable: true });
  return material;
}

const alike = new WeakMap();
/**
 * Lays one dressing's nodes on `material`: `lay()` hangs them, as it would by
 * itself, and they are kept, so that the next material to come alike (the same
 * nodes in every slot, the same `kind`) is given the very same nodes instead
 * of new ones that do the same. Materials that hold the same nodes are one
 * shader to the node renderer (`ownNodes`); given nodes of their own they were
 * a shader each, however alike. `owner` is whatever the dressing belongs to
 * (a viewer's shade, a height field): its nodes are forgotten with it. `kind`
 * names the dressing and everything `lay` reads from the material while it
 * makes the nodes, other than the nodes already on it.
 *
 * For this to be right, `lay` must hold nothing of the material it was first
 * called for: a value each material has for itself is read through
 * `ofMaterial`, and what is asked while a shader is built (`Fn(({ material })
 * => ...)`) is asked of the material being built.
 */
export function dressAlike(material, owner, kind, lay) {
  let kept = alike.get(owner);
  if (!kept) alike.set(owner, kept = new Map());
  const key = `${kind}|${slotKey(material)}`, known = kept.get(key);
  if (known) { for (const slot in known) material[slot] = known[slot]; return material; }
  const before = NODE_SLOTS.map(slot => material[slot]);
  lay();
  const laid = {};
  NODE_SLOTS.forEach((slot, index) => { if (material[slot] !== before[index]) laid[slot] = material[slot]; });
  kept.set(key, laid);
  return material;
}

/**
 * One node for a value that every material holds for itself: `read(material)`
 * gives the value (a number, or a vector, colour or matrix, which is read from
 * the same object and never copied) of the material a surface is being drawn
 * with, and `initial` is one of the same kind to start from. The nodes of a
 * dressing can then be the same nodes on every material (`dressAlike`) while
 * each surface is still drawn with its own numbers, as three's own nodes read
 * a material's colour.
 */
export function ofMaterial(initial, read) {
  return uniform(initial).onObjectUpdate(({ material, object }) => {
    let value = material ? read(material) : undefined;
    // A pass that draws everything with one material of its own (a shadow map) still draws this surface.
    if (value === undefined || value === null) { const own = object?.material; if (own && !Array.isArray(own) && own !== material) value = read(own); }
    return value === null ? undefined : value;
  });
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

let adapter = null, failed = '', offered = null;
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
      const real = !!found && !(found.info?.isFallbackAdapter ?? found.isFallbackAdapter);
      if (real) offered = found.limits ?? null;
      return real;
    } catch { return false; }
  })();
  return adapter;
}

// What every WebGPU device gives one stage of a shader unless more is asked for.
const STAGE_FLOOR = 16;

/**
 * What to ask a graphics device for, from what its adapter offers (`GPUAdapter.limits`): as many textures and
 * samplers in one shader as the adapter gives, where that is more than the 16 a device has unless asked. A device
 * is never asked for more than its adapter offers, which it would refuse. Empty where there is nothing more to have.
 */
export function limitsToAsk(limits) {
  const ask = {}, textures = Math.floor(+limits?.maxSampledTexturesPerShaderStage || 0), samplers = Math.floor(+limits?.maxSamplersPerShaderStage || 0);
  if (textures > STAGE_FLOOR) ask.maxSampledTexturesPerShaderStage = Math.min(textures, 48);
  if (samplers > STAGE_FLOOR) ask.maxSamplersPerShaderStage = Math.min(samplers, 32);
  return ask;
}

/** `requiredLimits` for a node renderer on this device: `limitsToAsk` of the adapter `gpuAvailable` found. */
export const gpuLimits = () => limitsToAsk(offered);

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
    quickened(this);
    plainShadows(this);
    budgeted(this);
    return ready;
  };
  return renderer;
}

// ─── What one material may sample ───────────────────────────────────────────
// A graphics device lets one stage of a shader read so many textures through so many samplers: 16 of each unless
// more is asked for, and seldom more than 16 samplers whatever is asked. The node renderer spends two of each on
// every light that casts a shadow, in every material that light falls on, and counts nothing. A level with a sun
// and three lamps asked for 18: the device refused the pipeline of every ground, rock and trunk in it, and they
// were not drawn at all.
//
// Three things keep a scene inside what its device gives. The device is asked for what its adapter offers
// (`gpuLimits`). Before a picture is drawn, the lights that cast shadows are chosen: the sun first, then the
// strongest, as many as the heaviest material in the scene has room for. The others go on lighting and cast none.
// And a material that is over the limit all the same (one heavier than any seen before, or too heavy for a single
// shadow) is built again without shadows before the device is asked for anything, so nothing is refused and nothing
// goes missing. The GLSL renderer has the same ceiling in texture units and cannot count: `shareShadows` holds it
// to a fixed number of lamps.

const SHADOW_MAP = /Shadow(Map|DepthTexture)$/;
// What a light that casts a shadow costs a material, in textures and in samplers: the depth of its shadow map, and
// the colour a translucent thing gives its shadow.
const SHADOW_COST = 2;
// What the heaviest material of the last scene read by itself. The next scene is held to it while it is being built:
// its light things are drawn first, and shadows shared out by those alone would be taken back a moment later.
let known = { textures: 12, samplers: 12 };
// How many pictures of a scene go by with nothing new built before what its own materials read is taken as all of it.
const SETTLED = 30;
const budgets = new WeakMap(), foremost = new WeakSet();

/**
 * What one built material reads: { textures, samplers, shadows, vertex: { textures, samplers } }. The first three
 * count its fragment stage, where a surface is lit, and `shadows` those of its textures that `isShadow` says are
 * shadow maps. `bindings` are the groups of a node builder state.
 */
export function sampledBy(bindings, isShadow = () => false) {
  const count = { textures: 0, samplers: 0, shadows: 0, vertex: { textures: 0, samplers: 0 } };
  for (const group of bindings ?? []) for (const binding of group?.bindings ?? []) {
    const texture = binding?.isSampledTexture === true;
    if (!texture && binding?.isSampler !== true) continue;
    if (binding.visibility & 1) count.vertex[texture ? 'textures' : 'samplers']++;
    if (!(binding.visibility & 2)) continue;
    count[texture ? 'textures' : 'samplers']++;
    if (texture && isShadow(binding.texture)) count.shadows++;
  }
  return count;
}

/** Whether a device that gives `limit` ({ textures, samplers } for one stage) takes a material that reads `count`. */
export const withinLimit = (count, limit) => count.textures <= limit.textures && count.samplers <= limit.samplers
  && (count.vertex?.textures ?? 0) <= limit.textures && (count.vertex?.samplers ?? 0) <= limit.samplers;

/** How many lights may cast shadows on a material that reads `own` by itself, on a device that gives `limit`. */
export function shadowRoom(limit, own, cost = SHADOW_COST) {
  return Math.max(0, Math.floor(Math.min(limit.textures - own.textures, limit.samplers - own.samplers) / Math.max(1, cost)));
}

/**
 * Which of `lights` cast shadows when there is room for `room` of them: { cast, dark }. A light that is on comes
 * before one that is off, then a light named `first` (the sun of a viewer), then a sun the scene brought, then a
 * light that casts already before one that was `muted`, so two lamps that flicker never trade places, and last the
 * stronger before the weaker.
 */
export function allotShadows(lights, room, { muted = new Set(), first = new Set() } = {}) {
  const rank = light => [light.intensity > 0 ? 0 : 1, first.has(light) ? 0 : 1, light.isDirectionalLight ? 0 : 1, muted.has(light) ? 1 : 0, -(+light.intensity || 0), light.id ?? 0];
  const ranked = lights.map(light => [light, rank(light)]).sort(([, a], [, b]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }).map(([light]) => light);
  const kept = Math.max(0, Math.floor(room));
  return { cast: ranked.slice(0, kept), dark: ranked.slice(kept) };
}

/**
 * How many lamps may cast shadows beside the sun on the GLSL renderer, which cannot count what a material reads
 * before it is built: a lit, scanned surface under the sun takes 12 of the `units` a fragment shader has, and each
 * lamp's shadow up to two more. Past that three binds nothing and warns on every draw.
 */
export const glLampShadows = units => Math.max(0, Math.floor(((+units || STAGE_FLOOR) - 12) / 2));

/** Says that `light` keeps its shadow before any other does: the sun of a viewer. */
export function shadowFirst(light) { if (light) foremost.add(light); return light; }

/**
 * Says that whoever looks after `lights` has just set which of them cast shadows: what was switched off here to
 * make room is theirs to decide again, and is not switched back on behind them.
 */
export function shadowsDecided(renderer, lights) { const budget = budgets.get(renderer); if (budget) for (const light of lights ?? []) budget.muted.delete(light); }

/** Forgets how heavy the materials of the last scene were: call it when a viewer is given another scene. */
export function resetShadowBudget(renderer) { const budget = budgets.get(renderer); if (budget && !budget.units) { budget.peak = null; budget.quiet = 0; } }

/**
 * Says that every surface of the scene has now been built and counted, so its shadows can be shared out by its own
 * materials at the next picture instead of thirty quiet pictures on. A viewer that has just drawn a level all the
 * way round (the capture it is lit by) calls this while the level is still being put up: a lamp given its shadow
 * back later is a change of lights, for which the node renderer builds every lit surface again, a few hundredths of a
 * second each, and that then fell a second into play. Nothing is settled before a surface that takes shadows was counted.
 */
export function settleShadows(renderer) {
  const budget = budgets.get(renderer);
  if (!budget || budget.units || !budget.peak) return false;
  budget.quiet = SETTLED; known = { ...budget.peak };
  return true;
}

// What the heaviest material is taken to read by itself: what this scene's own were measured at once it has stood
// still, and until then no less than the last scene's.
const settled = budget => !!budget.peak && budget.quiet >= SETTLED;
const heaviest = budget => (settled(budget) ? budget.peak
  : { textures: Math.max(budget.peak?.textures ?? 0, known.textures), samplers: Math.max(budget.peak?.samplers ?? 0, known.samplers) });

/**
 * Where the shadows of a renderer stand, or null for one nothing here looks after: the `limit` of its device, what
 * the heaviest material reads by itself (`own`, which GLSL cannot count: null), the `room` that leaves, how many
 * lights `cast` shadows and how many were left `dark` at the last picture, how many materials were built `bare` of
 * shadows, and whether the scene has stood still long enough to be measured by its own materials (`settled`).
 */
export function shadowBudget(renderer) {
  const budget = budgets.get(renderer);
  if (!budget) return null;
  if (budget.units) return { limit: { textures: budget.units, samplers: budget.units }, own: null, room: budget.room(), cast: budget.cast, dark: budget.dark, bare: 0, settled: true };
  return { limit: limitOf(renderer), own: { ...heaviest(budget) }, room: budget.room(), cast: budget.cast, dark: budget.dark, bare: budget.bare, settled: settled(budget) };
}

const limitOf = renderer => {
  const limits = renderer.backend?.device?.limits;
  return { textures: limits?.maxSampledTexturesPerShaderStage || STAGE_FLOOR, samplers: limits?.maxSamplersPerShaderStage || STAGE_FLOOR };
};

function budgeted(renderer) {
  const nodes = renderer._nodes, build = nodes?.getForRender;
  if (typeof build !== 'function' || typeof nodes.get !== 'function' || !nodes.nodeBuilderCache || typeof nodes.getForRenderCacheKey !== 'function' || typeof renderer.render !== 'function') return;
  const budget = { counts: new WeakMap(), muted: new WeakSet(), redraw: new Map(), cost: SHADOW_COST, peak: null, quiet: 0, cast: 0, dark: 0, bare: 0, told: false, said: '' };
  budget.room = () => Math.max(1, shadowRoom(limitOf(renderer), heaviest(budget), budget.cost));
  // One more picture with nothing new built. At the last of them, what this scene weighs is what the next starts from.
  budget.pictured = () => { if (budget.quiet < SETTLED && ++budget.quiet === SETTLED && budget.peak) known = { ...budget.peak }; };
  budget.steady = () => settled(budget);
  budgets.set(renderer, budget);

  const measured = (state, renderObject) => {
    const lights = renderObject.lightsNode?.getLights?.() ?? [], maps = new Set();
    for (const light of lights) { const map = light.shadow?.map; if (map) { maps.add(map.texture); maps.add(map.depthTexture); } }
    const count = sampledBy(state.bindings, texture => !!texture && (maps.has(texture) || SHADOW_MAP.test(texture.name ?? '')));
    const casting = lights.filter(light => light.castShadow && light.shadow).length;
    if (count.shadows && casting) budget.cost = Math.min(4, Math.max(budget.cost, Math.ceil(count.shadows / casting)));
    return count;
  };

  // A material is counted when it is built, which is before the device is asked for its layout or its pipeline.
  nodes.getForRender = function (renderObject) {
    const fresh = this.get(renderObject).nodeBuilderState === undefined;
    let state = build.call(this, renderObject);
    if (!fresh || budget.counts.has(state)) return state;
    const limit = limitOf(renderer), object = renderObject.object;
    let count = measured(state, renderObject);
    const own = { textures: count.textures - count.shadows, samplers: count.samplers - count.shadows }, shadowed = count.shadows > 0;
    if (!withinLimit(count, limit) && shadowed && object?.receiveShadow === true) {
      // Over what the device gives, with shadows in the count: what was built is dropped, and the material is built
      // with none. Three reads `receiveShadow` while it builds and nowhere else in between.
      if (--state.usedTimes <= 0) this.nodeBuilderCache.delete(this.getForRenderCacheKey(renderObject));
      this.get(renderObject).nodeBuilderState = undefined;
      object.receiveShadow = false;
      try { state = build.call(this, renderObject); } finally { object.receiveShadow = true; }
      count = { ...sampledBy(state.bindings), bare: true };
      budget.bare++;
    }
    budget.counts.set(state, count);
    // What a material that takes shadows reads by itself sets the room every light is given, unless it is too heavy
    // for a single shadow: then it alone goes without.
    if (shadowed) budget.quiet = 0;
    if (shadowed && shadowRoom(limit, own, budget.cost) >= 1)
      budget.peak = { textures: Math.max(budget.peak?.textures ?? 0, own.textures), samplers: Math.max(budget.peak?.samplers ?? 0, own.samplers) };
    if (!withinLimit(count, limit) && !budget.told) {
      budget.told = true;
      console.warn(`[BonzAI 3D] The material "${renderObject.material?.name || renderObject.material?.type}" reads ${count.textures} textures by itself; this graphics device gives a shader ${limit.textures} through ${limit.samplers} samplers.`);
    }
    return state;
  };

  sharing(renderer, budget);
}

// The shadows of a scene are shared out before the first render of it that a picture asks for, and stand for the
// rest of that picture: the scene inside a post-processing pass counts, the renders of its own shadow maps do not.
// A light is never switched while something drawn with its shadow map waits to be sent to the device.
function sharing(renderer, budget) {
  const render = renderer.render, shared = new Set();
  let within = 0;
  renderer.render = function (scene, camera) {
    if (!shared.has(scene)) { shared.add(scene); share(this, scene, budget); }
    within++;
    try { return render.call(this, scene, camera); } finally { if (--within === 0) shared.clear(); }
  };
}

/**
 * Holds a GLSL renderer to the shadows its texture units are known to take: the sun's, and `glLampShadows` more.
 * It has no count of what a material reads, so the room is the same for every scene. Returns the renderer.
 */
export function shareShadows(renderer) {
  if (!renderer?.isWebGLRenderer || typeof renderer.render !== 'function' || budgets.has(renderer)) return renderer;
  const units = renderer.capabilities?.maxTextures || STAGE_FLOOR;
  const budget = { muted: new WeakSet(), redraw: new Map(), units, cast: 0, dark: 0, said: '', room: () => 1 + glLampShadows(units), pictured() {}, steady: () => true };
  budgets.set(renderer, budget);
  sharing(renderer, budget);
  return renderer;
}

function share(renderer, scene, budget) {
  if (!scene?.isObject3D || renderer.shadowMap?.enabled === false) return;
  const wanting = [], lit = [];
  const walk = node => {
    if (node.visible === false) return;
    if (node.isLight && node.shadow) { lit.push(node); if (node.castShadow || budget.muted.has(node)) wanting.push(node); }
    for (const child of node.children) walk(child);
  };
  walk(scene);
  if (wanting.length) allot(wanting, budget);
  retireShadows(renderer, lit, budget.casting ||= new WeakSet());
}

/**
 * Keeps the node renderer from drawing with a shadow map it has freed. three r182 keeps one shadow node for each
 * light and frees it the first time a surface is built while that light casts nothing; the shaders built before go
 * on naming it, and are found again by their key as soon as the lights are what they were. A viewer's sun casts in
 * the studio, not in a dungeon, and again in the studio: the floor's old shader then updated a shadow map that was
 * gone, and the picture was lost to a TypeError. So when one of the `lights` in a picture has stopped casting since
 * the picture before (`casting` holds those that cast), the renderer's own context is marked changed. Its version
 * is part of every key, so nothing built before is found again. It costs nothing more: a change in which lights
 * cast has every lit surface built again as it is. Returns whether it did.
 */
export function retireShadows(renderer, lights, casting) {
  let stopped = false;
  for (const light of lights) {
    if (light.castShadow) casting.add(light);
    else if (casting.delete(light)) stopped = true;
  }
  if (stopped && renderer?.contextNode?.isNode) renderer.contextNode.needsUpdate = true;
  return stopped;
}

function allot(wanting, budget) {
  budget.pictured();
  const { cast, dark } = allotShadows(wanting, budget.room(), { muted: budget.muted, first: foremost });
  for (const light of cast) if (budget.muted.has(light)) { budget.muted.delete(light); light.castShadow = true; budget.redraw.set(light, 4); }
  for (const light of dark) if (light.castShadow) { light.castShadow = false; budget.muted.add(light); budget.redraw.delete(light); }
  // A lamp whose map is drawn once and kept has lost it: the map it is given back is drawn over the next pictures.
  for (const [light, left] of budget.redraw) {
    if (light.shadow) light.shadow.needsUpdate = true;
    if (left > 1) budget.redraw.set(light, left - 1); else budget.redraw.delete(light);
  }
  budget.cast = cast.length; budget.dark = dark.length;
  // Said once the scene stands still, and again only when it changes: which lamps are dark is not an error.
  const say = dark.length ? `${cast.length} of ${wanting.length}` : '';
  if (budget.steady() && say !== budget.said) {
    budget.said = say;
    if (say) console.info(`[BonzAI 3D] ${say} lights cast shadows: the surfaces here have room for no more on this graphics device.`);
  }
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

// ─── What a shader costs to build ───────────────────────────────────────────
// The node renderer writes a surface's shader by walking its nodes, and in three r182 two things in that walk grow
// with the square of the shader, or worse. Asked for its type, an operator or a maths node asks each of its inputs
// for theirs, down to the leaves, and remembers nothing: writing `a * b` asks for the type of the product, then of
// `a` and of `b`, each of which walks all that is under it again, and an input read in two places is walked from
// both. And every node met is looked for in a plain list of those met so far. On a lit, scanned surface dressed for
// shade, rain and reflections that was 100 ms a shader, more than half of it spent answering "what type is this"
// some millions of times, and a level is a few hundred shaders.
//
// So, for a builder made by a renderer of ours: while the shader is being written out (`generate`, when every node
// has been set up and a type no longer changes) the type of an operator or a maths node is worked out once and
// kept. Whatever sets a node up late, in the middle of writing, has the builder forget what it kept, since a node's
// type may be another once it is set up; and types are kept apart for each cache of the builder, as the builder
// keeps what it knows of a node. The lists of nodes met are checked through sets.
const TYPES = Symbol('types');
const tallies = new WeakMap();
/**
 * How many shaders a renderer has had built since it started and the milliseconds that took, as `{ built, ms }`:
 * what a level cost before it could be played. Null for a renderer nothing here looks after.
 */
export function shaderTally(renderer) { const tally = tallies.get(renderer); return tally ? { ...tally } : null; }

// Has `Class` (a node whose type follows from its inputs alone) keep its type for a builder that asks to have it kept.
function remembered(Class) {
  const proto = Class?.prototype, read = proto?.getNodeType;
  if (typeof read !== 'function' || read.remembers) return;
  proto.getNodeType = function (builder, output = null) {
    const kept = builder?.[TYPES];
    if (!kept || builder.buildStage !== 'generate') return read.call(this, builder, output);
    if (kept.cache !== builder.cache) {
      kept.cache = builder.cache;
      kept.types = kept.caches.get(builder.cache);
      if (!kept.types) kept.caches.set(builder.cache, kept.types = new Map());
    }
    let type = kept.types.get(this);
    if (type === undefined) { type = read.call(this, builder, null); kept.types.set(this, type); }
    // With an input of no type, an operator is of the type it was asked to be.
    return type === 'void' ? output || 'void' : type;
  };
  proto.getNodeType.remembers = true;
}

let operators = false;
function quickened(renderer) {
  const backend = renderer.backend, make = backend?.createNodeBuilder;
  if (typeof make !== 'function') return;
  if (!operators) {
    operators = true;
    // Neither class is exported. An operator or a function written in TSL comes wrapped in a variable that is only
    // declared when it is needed, and holds the node itself.
    const sum = float(1).add(1), sine = sin(float(1));
    for (const node of [sum?.node ?? sum, sine?.node ?? sine]) if (node?.isOperatorNode || node?.isMathNode) remembered(Object.getPrototypeOf(node).constructor);
  }
  const tally = { built: 0, ms: 0 };
  tallies.set(renderer, tally);
  backend.createNodeBuilder = function (...given) {
    const builder = make.apply(this, given);
    if (typeof builder?.build === 'function') {
      const build = builder.build;
      builder.build = function (...asked) { const began = performance.now(); try { return build.apply(this, asked); } finally { tally.built++; tally.ms += performance.now() - began; } };
    }
    if (!builder || typeof builder.setBuildStage !== 'function' || !Array.isArray(builder.nodes) || !Array.isArray(builder.sequentialNodes) || typeof builder.setHashNode !== 'function') return builder;
    const kept = builder[TYPES] = { cache: null, types: null, caches: new WeakMap() }, stage = builder.setBuildStage;
    builder.setBuildStage = function (to) {
      if (to === 'setup') { kept.cache = null; kept.types = null; kept.caches = new WeakMap(); }
      return stage.call(this, to);
    };
    const met = new Set(), ordered = new Set();
    builder.addNode = function (node) { if (met.has(node)) return; met.add(node); this.nodes.push(node); this.setHashNode(node, node.getHash(this)); };
    builder.addSequentialNode = function (node) { if (ordered.has(node)) return; ordered.add(node); this.sequentialNodes.push(node); };
    return builder;
  };
}

// Into a shadow map everything is drawn with the light's one material, which borrows from each caster what shapes its
// shadow: where its vertices are, and its colour, since a map's alpha may cut the shadow out or thin it. three r182
// makes that colour anew for every material that has a map or a colour node (`Renderer._getShadowNodes`), and nodes
// made anew are a shader built anew: forty casters of one lamp were forty shaders, though all but the fence and the
// leaves cast the same solid shadow. A caster that is drawn solid (not see-through, nothing cut out of it, no shadow
// colour of its own) is drawn into the map as black whatever its colour is, so it is left the light's own plain
// colour, and one shader serves every solid caster of a kind.
const solid = material => !material.transparent && !(material.alphaTest > 0) && !material.alphaTestNode && !material.alphaHash && !material.alphaToCoverage
  && !(material.transmission > 0) && !material.transmissionNode && !material.backdropNode && !material.castShadowNode && !material.maskNode;
export function plainShadows(renderer) {
  const borrowed = renderer._getShadowNodes;
  if (typeof borrowed !== 'function') return;
  renderer._getShadowNodes = function (material) {
    const nodes = borrowed.call(this, material);
    // What three hands back is kept by it for the material as it now is, so this is asked once for each.
    if (nodes && nodes.colorNode !== null && solid(material)) nodes.colorNode = null;
    return nodes;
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
