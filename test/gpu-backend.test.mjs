import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import { allotShadows, backendNote, chooseBackend, drawOrder, drawn, drawnByNodes, dressAlike, glLampShadows, gpuAvailable, gpuFailed, gpuFailure, hasNodes, hookOf, limitsToAsk, maxAnisotropy, ofMaterial, pairHook, plainShadows, retireShadows, sampledBy, sceneNeedsWebGL, shadowRoom, shared, sourceNeedsWebGL, withinLimit } from '../src/components/gen3d/gpu.js';
import { weatherMaterial } from '../src/components/gen3d/weathering.js';
import { varyGround } from '../src/components/gen3d/groundCover.js';
import { skyNodes } from '../src/components/gen3d/viewerNodes.js';
import { levelEditorMessages } from '../src/i18n/level-editor.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, roughness: .7, ...options });
const sceneOf = (...materials) => {
  const root = new THREE.Group();
  materials.forEach((material, i) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); mesh.name = `part_${i}`; root.add(mesh); });
  return root;
};

test('a scene that writes its own GLSL stays on the renderer that can run it', () => {
  // A model's shader has no nodes: on the node renderer it would draw black or not at all.
  for (const [code, what] of [
    ['const m = new THREE.ShaderMaterial({ vertexShader: v, fragmentShader: f });', 'a ShaderMaterial'],
    ['mat.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace("a", "b"); };', 'an onBeforeCompile patch'],
    ['const frag = `void main(){ gl_FragColor = vec4(1.0); }`;', 'GLSL source'],
    ['const composer = new EffectComposer(renderer);', 'a GLSL post-processing pass'],
    ['const target = new THREE.WebGLRenderTarget(256, 256);', 'the WebGL renderer'],
  ]) {
    const needs = sourceNeedsWebGL(code);
    assert.ok(needs.includes(what), `${what} was not noticed in: ${code}`);
    assert.deepEqual(chooseBackend({ preference: 'auto', available: true, needs }), { backend: 'webgl', reason: 'scene', why: needs });
  }
  assert.deepEqual(sourceNeedsWebGL('const m = new THREE.MeshStandardMaterial({ color: 0xff0000 }); root.add(new THREE.Mesh(g, m));'), []);
});

test('an engine helper that has no nodes yet keeps its scene on GLSL, by name', () => {
  const helpers = [[/\bSHADER\s*\.\s*flowParticles\s*\(/, 'SHADER.flowParticles']];
  assert.deepEqual(sourceNeedsWebGL('root.add(SHADER.flowParticles({ count: 400 }));', helpers), ['SHADER.flowParticles']);
  assert.deepEqual(sourceNeedsWebGL('const m = SHADER.fresnel(0x00ffff);', helpers), []);
});

test('nodes draw a scene only where the device can and nothing in it needs GLSL', () => {
  assert.equal(chooseBackend({ preference: 'auto', available: true, needs: [] }).backend, 'webgpu');
  // No adapter (older GPUs, some Linux drivers): the app must still draw, so it never asks for nodes there.
  assert.equal(chooseBackend({ preference: 'auto', available: false, needs: [] }).backend, 'webgl');
  assert.equal(chooseBackend({ preference: 'webgpu', available: false, needs: [] }).backend, 'webgl');
  assert.match(chooseBackend({ preference: 'auto', available: false }).why[0], /no WebGPU adapter/);
  // The default everywhere a caller has not opted in.
  assert.equal(chooseBackend({ preference: 'webgl', available: true, needs: [] }).backend, 'webgl');
  // Asked for by name, nodes draw whatever the scene holds, so what they cannot draw can be looked at.
  assert.equal(chooseBackend({ preference: 'webgpu', available: true, needs: ['a ShaderMaterial'] }).backend, 'webgpu');
});

test('a built scene is given to nodes only when every material in it has them', () => {
  const plain = lit(), shader = new THREE.ShaderMaterial({ name: 'glow', vertexShader: 'void main(){}', fragmentShader: 'void main(){}' });
  assert.deepEqual(sceneNeedsWebGL(sceneOf(plain)), []);
  assert.deepEqual(sceneNeedsWebGL(sceneOf(plain, shader)), ['ShaderMaterial (glow)']);

  const patched = lit({ name: 'patched' });
  patched.onBeforeCompile = shader => { shader.fragmentShader += '// changed'; };
  assert.deepEqual(sceneNeedsWebGL(sceneOf(patched)), ['shader patch on MeshStandardMaterial (patched)']);

  // A stand-in that is hidden now may be shown again by a game: it is judged all the same.
  const hidden = sceneOf(shader);
  hidden.children[0].visible = false;
  assert.equal(sceneNeedsWebGL(hidden).length, 1);

  // A material made for the GLSL shadow pass alone holds nothing back: the node renderer never reads it, and shapes a
  // shadow from the material the caster is drawn with.
  const caster = sceneOf(plain);
  caster.children[0].customDepthMaterial = new THREE.MeshDepthMaterial();
  assert.deepEqual(sceneNeedsWebGL(caster), []);

  // Hundreds of distinct materials must not turn into hundreds of lines in the interface.
  const many = sceneOf(...Array.from({ length: 40 }, (_, i) => new THREE.ShaderMaterial({ name: `m${i}` })));
  assert.equal(sceneNeedsWebGL(many).length, 12);
});

test('a shader patch counts as drawn by nodes only when the whole chain under it is', () => {
  const material = lit();
  assert.equal(hookOf(material), null, 'the empty patch every material inherits is not a patch');

  const first = () => {};
  material.onBeforeCompile = first;
  material.colorNode = { isNode: true };
  pairHook(material, null);
  assert.equal(drawnByNodes(material), true);

  // A second patch that calls the first, written without nodes (a model's own, say): nodes no longer draw all of it.
  const under = hookOf(material);
  material.onBeforeCompile = shader => under(shader);
  assert.equal(drawnByNodes(material), false);

  // The same second patch with nodes beside it, handed the patch it was laid over.
  pairHook(material, under);
  assert.equal(drawnByNodes(material), true);

  // A paired patch laid over one that never was does not make the chain whole.
  const other = lit(), foreign = () => {};
  other.onBeforeCompile = foreign;
  other.onBeforeCompile = shader => foreign(shader);
  pairHook(other, foreign);
  assert.equal(drawnByNodes(other), false);
});

test('the engine\'s own surface patches never push a scene back to GLSL', () => {
  const worn = lit(), ground = lit(), both = lit();
  assert.equal(weatherMaterial(worn, new THREE.Vector4(.5, 2, .5, 3)), true);
  assert.equal(varyGround(ground), true);
  weatherMaterial(both, new THREE.Vector4(.5, 2, .5, 3));
  varyGround(both);
  for (const material of [worn, ground, both]) {
    assert.ok(hookOf(material), 'the GLSL patch is still there for the GLSL renderer');
    assert.ok(hasNodes(material), 'and nodes beside it for the node renderer');
  }
  assert.deepEqual(sceneNeedsWebGL(sceneOf(worn, ground, both)), []);
});

test('materials dressed alike are one shader to the node renderer, and nodes of their own keep them apart', () => {
  // The node renderer compiles one shader for every material alike in its plain properties and takes no notice of the
  // nodes hung on one, so each dressed material carries a key that names its nodes. The key used to be one of its own
  // for every material: the shader of a lit surface takes a few hundredths of a second to build, a level holds a few
  // hundred materials dressed in the same wear, shade and rain, and a dungeon was 19 s of building before it could
  // be played. Materials that hold the very same nodes now have the same key, and are built once.
  const a = lit(), b = lit();
  weatherMaterial(a, new THREE.Vector4(0, 0, 0, 1));
  weatherMaterial(b, new THREE.Vector4(1, 4, 1, 9));
  assert.ok(a.nodesKey);
  assert.equal(a.colorNode, b.colorNode, 'wear is the same nodes on every material');
  assert.equal(a.nodesKey, b.nodesKey, 'so the two are one shader');
  assert.ok(Object.keys(a).includes('nodesKey'), 'the key has to be a property the renderer lists: that is what it reads');

  // Nodes made for one material alone are read from that material's own uniforms: it must not share a shader.
  const skies = [0, 1].map(() => skyNodes(new THREE.ShaderMaterial({ uniforms: Object.fromEntries(['topColor', 'midColor', 'bottomColor', 'horizonColor', 'uWeatherTint']
    .map(name => [name, { value: new THREE.Color() }]).concat(['horizonWidth', 'horizonIntensity', 'uWeatherMix', 'uWeatherDim'].map(name => [name, { value: 1 }]))) })));
  assert.notEqual(skies[0].nodesKey, skies[1].nodesKey);

  // A patch added to one of them later changes its nodes, so its key changes by itself and it is built again, alone.
  const before = a.nodesKey;
  varyGround(a);
  assert.notEqual(a.nodesKey, before);
  assert.equal(b.nodesKey, before, 'the other surface is left as it was');

  // The nodes here ask which side is drawn while a shader is built, and three's own key cannot tell back from both.
  const back = lit({ side: THREE.BackSide }), both = lit({ side: THREE.DoubleSide });
  weatherMaterial(back, new THREE.Vector4(0, 0, 0, 1));
  weatherMaterial(both, new THREE.Vector4(0, 0, 0, 1));
  assert.notEqual(back.nodesKey, both.nodesKey);
});

test('a dressing lays the same nodes on every material that comes alike, and new ones on one that does not', () => {
  const owner = {}, other = {}, laid = [];
  const dress = (material, from = owner, kind = 'paint') => dressAlike(material, from, kind, () => { laid.push(material); material.colorNode = vec4(drawn.color(material).rgb.mul(.5), 1); pairHook(material); });
  const a = dress(lit()), b = dress(lit());
  assert.equal(laid.length, 1, 'the nodes are made once');
  assert.equal(b.colorNode, a.colorNode);
  // A material that already holds other nodes is not alike: what is laid on it reads those.
  const worn = lit();
  weatherMaterial(worn, new THREE.Vector4(0, 0, 1, 1));
  dress(worn);
  assert.equal(laid.length, 2);
  assert.notEqual(worn.colorNode, a.colorNode);
  // Another dressing, or the same one belonging to something else (another viewer's shade), is not the same nodes.
  assert.notEqual(dress(lit(), owner, 'varnish').colorNode, a.colorNode);
  assert.notEqual(dress(lit(), other).colorNode, a.colorNode);
  assert.equal(laid.length, 4);
});

test('one node hands each surface the value of the material it is drawn with', () => {
  // What lets a dressing be the same nodes on every material: a number each material has for itself (how worn it is,
  // how its normal map is laid) is read from whichever material a surface is being drawn with.
  const wear = new WeakMap(), a = lit(), b = lit();
  wear.set(a, new THREE.Vector4(1, 2, 3, 4)); wear.set(b, new THREE.Vector4(5, 6, 7, 8));
  const node = ofMaterial(new THREE.Vector4(), material => wear.get(material));
  const drawnWith = (material, object) => { node.update({ material, object }); return node.value; };
  assert.equal(node.updateType, 'object', 'asked again for every surface drawn');
  assert.equal(drawnWith(a), wear.get(a), 'the vector itself, never a copy: both renderers read the one object');
  assert.equal(drawnWith(b), wear.get(b));
  assert.equal(drawnWith(a), wear.get(a));
  // Into a shadow map a surface is drawn with the light's material, not its own; it is still that surface.
  const shadows = lit(), mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), b);
  assert.equal(drawnWith(shadows, mesh), wear.get(b));
});

test('a solid caster is drawn into a shadow map with the light\'s own plain shader', () => {
  // three makes a colour for the shadow pass anew for every material that has a map, and nodes made anew are a
  // shader built anew: one for every caster of every lamp. Only what is cut out or seen through shapes its shadow
  // by its colour.
  const borrowed = [], renderer = { _getShadowNodes(material) { borrowed.push(material); return { version: material.version, colorNode: material.map ? {} : null, depthNode: null, positionNode: material.positionNode ?? null }; } };
  plainShadows(renderer);
  const map = new THREE.Texture(), sway = {};
  assert.equal(renderer._getShadowNodes(lit({ map })).colorNode, null, 'a wall casts black whatever is painted on it');
  assert.ok(renderer._getShadowNodes(lit({ map, alphaTest: .5 })).colorNode, 'a leaf is cut out by its picture');
  assert.ok(renderer._getShadowNodes(lit({ map, transparent: true })).colorNode, 'glass thins its shadow');
  const moved = Object.assign(lit({ map }), { positionNode: sway });
  assert.equal(renderer._getShadowNodes(moved).positionNode, sway, 'what moves a solid caster still moves its shadow');
  assert.equal(borrowed.length, 4);
});

test('one uniform moves both renderers', () => {
  const colour = { value: new THREE.Color(0x336699) }, amount = { value: .25 };
  assert.equal(shared(colour), shared(colour), 'one node for each holder');
  assert.equal(shared(colour).value, colour.value, 'a colour is read from the same object, never a copy');
  assert.equal(shared(amount).value, .25);
});

test('what is laid on the ground is drawn after it, however far away', () => {
  // From across a level depth cannot tell a road from the ground a hand's breadth under it. The GLSL renderer draws
  // the road last because its material was made last; the node renderer sorted by distance and let the ground through.
  const ground = lit(), road = lit();
  assert.ok(road.id > ground.id);
  const item = (material, z, id, renderOrder = 0) => ({ groupOrder: 0, renderOrder, material, z, id });
  const nearRoad = item(road, 10, 2), farGround = item(ground, 90, 1), nearGround = item(ground, 5, 1);
  assert.deepEqual([nearRoad, farGround].sort(drawOrder).map(entry => entry.material), [ground, road]);
  assert.deepEqual([nearRoad, nearGround].sort(drawOrder).map(entry => entry.material), [ground, road]);
  // An order given by hand still comes first, and one material is drawn from near to far.
  assert.deepEqual([item(road, 10, 2, -1), farGround].sort(drawOrder).map(entry => entry.material), [road, ground]);
  assert.deepEqual([item(ground, 90, 1), item(ground, 5, 3)].sort(drawOrder).map(entry => entry.z), [5, 90]);
});

test('the viewer names the renderer drawing a scene and says, in one sentence, why', () => {
  // A person cannot see which renderer is at work, and WebGL is not a fault to be hidden: every way a scene comes to
  // be on it is said plainly, so that "is WebGPU used?" has an answer on the screen.
  const said = facts => { const { name, key, detail } = backendNote({ ...chooseBackend(facts), failure: facts.failure }); return { name, key, detail }; };
  assert.deepEqual(said({ preference: 'auto', available: true }), { name: 'WebGPU', key: 'rendererDrawn', detail: '' });
  // The scene's own shaders are named, so that the one keeping it on WebGL can be found.
  assert.deepEqual(said({ preference: 'auto', available: true, needs: ['a ShaderMaterial', 'GLSL source'] }), { name: 'WebGL', key: 'rendererScene', detail: 'a ShaderMaterial, GLSL source' });
  assert.deepEqual(said({ preference: 'auto', available: false }), { name: 'WebGL', key: 'rendererUnavailable', detail: '' });
  // A device that offered an adapter and gave no device is a different thing from one with none: restarting may help.
  assert.deepEqual(said({ preference: 'auto', available: false, failure: 'no WebGPU device was given' }), { name: 'WebGL', key: 'rendererFailed', detail: 'no WebGPU device was given' });
  assert.deepEqual(said({ preference: 'webgl', available: true }), { name: 'WebGL', key: 'rendererAsked', detail: '' });
  // A scene judged after it was built: nodes had it first, and what it built sent it to GLSL.
  const built = backendNote({ backend: 'webgl', reason: 'scene', why: ['ShaderMaterial (striped_ball)'] });
  assert.equal(built.text, 'This scene brings shaders that only WebGL can draw (ShaderMaterial (striped_ball)).');
  // Asked for by name, nodes draw what they can and the rest is listed rather than passed over.
  const forced = backendNote({ backend: 'webgpu', reason: '', why: ['ShaderMaterial (striped_ball)'] });
  assert.deepEqual([forced.name, forced.key, forced.detail], ['WebGPU', 'rendererPartial', 'ShaderMaterial (striped_ball)']);
  // Nothing is ever shown with a hole in it.
  for (const note of [backendNote(), backendNote({ backend: 'webgl', reason: 'scene', why: [] }), backendNote({ backend: 'webgl', reason: 'failed' }), backendNote({ backend: 'webgpu', why: null })]) {
    assert.doesNotMatch(note.text, /[{}]|\(\)|undefined|null/, note.text);
  }
});

test('a viewer mounted outside the app says in English what the app says, and the app says it in French too', () => {
  // The exported web player and the tests mount the viewer with no catalogue. Its sentences must not drift from the
  // app's, and a French reader must not be given English ones.
  const { en: { levelEditor: en }, fr: { levelEditor: fr } } = levelEditorMessages;
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
  const holes = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join();
  const notes = [
    backendNote({ backend: 'webgpu' }), backendNote({ backend: 'webgl' }), backendNote({ backend: 'webgpu', why: ['GLSL source'] }),
    backendNote({ backend: 'webgl', reason: 'asked' }), backendNote({ backend: 'webgl', reason: 'unavailable' }),
    backendNote({ backend: 'webgl', reason: 'failed', failure: 'the graphics device was lost (no reason given)' }),
    backendNote({ backend: 'webgl', reason: 'scene', why: ['a ShaderMaterial', 'an onBeforeCompile patch'] }),
  ];
  assert.equal(new Set(notes.map(note => note.key)).size, 6, 'every sentence the viewer has is checked');
  for (const note of notes) {
    assert.equal(fill(en[note.key], note), note.text, note.key);
    assert.ok(fr[note.key] && fr[note.key] !== en[note.key], `${note.key} is not translated`);
    assert.equal(holes(fr[note.key]), holes(en[note.key]), `${note.key} names different things in French`);
  }
});

test('a device where the node renderer failed is not asked again', async () => {
  // An adapter can be offered and still not work (a driver that gives no device, a device lost while drawing). The
  // app must go on drawing, so from then on every scene goes to GLSL and says why.
  assert.equal(gpuFailure(), '');
  gpuFailed(new Error('no WebGPU device was given'));
  assert.equal(await gpuAvailable(), false);
  const chosen = chooseBackend({ preference: 'auto', available: await gpuAvailable(), failure: gpuFailure(), needs: [] });
  assert.equal(chosen.backend, 'webgl');
  assert.match(chosen.why[0], /could not be used here: no WebGPU device was given/);
  assert.equal(chooseBackend({ preference: 'webgpu', available: await gpuAvailable(), failure: gpuFailure() }).backend, 'webgl');
});

test('texture filtering is asked of whichever renderer is drawing', () => {
  assert.equal(maxAnisotropy({ capabilities: { getMaxAnisotropy: () => 16 } }), 16);
  assert.equal(maxAnisotropy({ getMaxAnisotropy: () => 8 }), 8);
  assert.equal(maxAnisotropy(null), 1);
});

// ─── What one material may sample ───────────────────────────────────────────
// A level with a sun and three lamps asked the device for 18 textures in one shader where it gives 16: every ground,
// rock and trunk in it was refused and not drawn. These are the sums that keep a scene inside what its device gives.

test('a device is asked for the textures its adapter offers, and never for more', () => {
  // Chrome on a Mac offers 48 textures and 16 samplers: more textures are asked for, and samplers are left alone.
  assert.deepEqual(limitsToAsk({ maxSampledTexturesPerShaderStage: 48, maxSamplersPerShaderStage: 16 }), { maxSampledTexturesPerShaderStage: 48 });
  // Asking for what an adapter does not offer makes it refuse the device altogether.
  assert.deepEqual(limitsToAsk({ maxSampledTexturesPerShaderStage: 16, maxSamplersPerShaderStage: 16 }), {});
  assert.deepEqual(limitsToAsk({ maxSampledTexturesPerShaderStage: 24, maxSamplersPerShaderStage: 20 }), { maxSampledTexturesPerShaderStage: 24, maxSamplersPerShaderStage: 20 });
  // An adapter that offers a great many is asked for enough, not for all of it.
  assert.deepEqual(limitsToAsk({ maxSampledTexturesPerShaderStage: 1048576, maxSamplersPerShaderStage: 1048576 }), { maxSampledTexturesPerShaderStage: 48, maxSamplersPerShaderStage: 32 });
  for (const nothing of [null, undefined, {}]) assert.deepEqual(limitsToAsk(nothing), {});
});

test('what a material reads is counted for the stage that lights it, shadows apart', () => {
  const sun = { name: 'ShadowDepthTexture' }, lamp = { name: 'lamp map' }, colour = { name: 'colour' };
  const texture = (value, visibility = 2) => ({ isSampler: true, isSampledTexture: true, visibility, texture: value });
  const sampler = (visibility = 2) => ({ isSampler: true, visibility });
  const bindings = [
    { bindings: [{ isUniformsGroup: true, visibility: 3 }, sampler(), texture(colour), sampler(), texture(sun), texture(lamp)] },
    // A texture read without a sampler, one both stages read, and one only the vertex stage reads.
    { bindings: [texture({ name: 'depth' }), sampler(3), texture({ name: 'height' }, 3), texture({ name: 'sway' }, 1)] },
  ];
  const count = sampledBy(bindings, value => value === lamp || /Shadow/.test(value.name));
  assert.deepEqual(count, { textures: 5, samplers: 3, shadows: 2, vertex: { textures: 2, samplers: 1 } });
  assert.deepEqual(sampledBy(undefined), { textures: 0, samplers: 0, shadows: 0, vertex: { textures: 0, samplers: 0 } });

  const device = { textures: 48, samplers: 16 };
  assert.equal(withinLimit({ textures: 16, samplers: 16, vertex: { textures: 0, samplers: 0 } }, device), true);
  // The count that was refused: 18 textures through 18 samplers, where a device gives 16 samplers whatever is asked.
  assert.equal(withinLimit({ textures: 18, samplers: 18, vertex: { textures: 0, samplers: 0 } }, device), false);
  assert.equal(withinLimit({ textures: 17, samplers: 12, vertex: { textures: 0, samplers: 0 } }, { textures: 16, samplers: 16 }), false);
  assert.equal(withinLimit({ textures: 2, samplers: 2, vertex: { textures: 17, samplers: 17 } }, device), false);
});

test('a surface has room for as many shadows as its own textures leave', () => {
  const device = { textures: 48, samplers: 16 };
  // A scanned surface that reads 12 by itself has room for the sun and one lamp; the High tier asked for the sun and three.
  assert.equal(shadowRoom(device, { textures: 12, samplers: 12 }), 2);
  assert.equal(shadowRoom(device, { textures: 9, samplers: 9 }), 3);
  assert.equal(shadowRoom(device, { textures: 15, samplers: 15 }), 0);
  assert.equal(shadowRoom(device, { textures: 20, samplers: 20 }), 0);
  // Samplers are what runs out, however many textures the device was asked for.
  assert.equal(shadowRoom({ textures: 16, samplers: 16 }, { textures: 12, samplers: 12 }), shadowRoom(device, { textures: 12, samplers: 12 }));
  assert.equal(shadowRoom({ textures: 48, samplers: 32 }, { textures: 12, samplers: 12 }), 10);
});

test('the sun keeps its shadow, then the strongest lamps, and lamps that flicker never trade places', () => {
  const light = (name, intensity, more = {}) => ({ name, intensity, id: name.length + intensity, ...more });
  const sun = light('sun', 4, { isDirectionalLight: true }), near = light('near', 30), far = light('far', 45), weak = light('weak', 12);
  const names = list => list.map(item => item.name);
  const first = new Set([sun]);

  let shared = allotShadows([weak, near, sun, far], 2, { first });
  assert.deepEqual(names(shared.cast), ['sun', 'far']);
  assert.deepEqual(names(shared.dark), ['near', 'weak']);
  // Room for all: nothing is left dark.
  assert.deepEqual(names(allotShadows([weak, near, sun, far], 6, { first }).dark), []);
  // No room at all is no shadows, and never a negative count.
  assert.deepEqual(names(allotShadows([sun, near], -1, { first }).cast), []);

  // `near` now burns brighter than `far`, which has the shadow: it does not take it, or every flicker would rebuild every material.
  near.intensity = 60;
  shared = allotShadows([weak, near, sun, far], 2, { first, muted: new Set([near, weak]) });
  assert.deepEqual(names(shared.cast), ['sun', 'far']);
  // When room opens, the strongest of those left dark is the one given a shadow.
  shared = allotShadows([weak, near, sun, far], 3, { first, muted: new Set([near, weak]) });
  assert.deepEqual(names(shared.cast), ['sun', 'far', 'near']);

  // At night the sun gives no light: its place goes to a lamp. At dawn the weaker of the two lamps gives it back.
  sun.intensity = 0;
  assert.deepEqual(names(allotShadows([sun, near, far], 2, { first, muted: new Set([near]) }).cast), ['far', 'near']);
  sun.intensity = 4;
  shared = allotShadows([sun, near, far], 2, { first, muted: new Set([sun]) });
  assert.deepEqual(names(shared.cast), ['sun', 'near']);
  assert.deepEqual(names(shared.dark), ['far']);
  // A sun the scene brought comes before its lamps, after the viewer's own.
  const moon = light('moon', 1, { isDirectionalLight: true });
  assert.deepEqual(names(allotShadows([far, moon, near, sun], 2, { first }).cast), ['sun', 'moon']);
});

test('GLSL is given the lamp shadows its texture units are known to hold', () => {
  // Sixteen units: with three lamps three ran out of them and warned on every draw.
  assert.equal(glLampShadows(16), 2);
  assert.equal(glLampShadows(32), 10);
  assert.equal(glLampShadows(8), 0);
  assert.equal(glLampShadows(undefined), 2);
});

test('a light that has stopped casting since the last picture retires every shader built before', () => {
  // three r182 frees a light's shadow node the first time a surface is built while the light casts nothing, and finds
  // the shaders built before by their key as soon as the lights are what they were. The floor of the studio, built
  // under a sun that casts, was found again after a dungeon in which the sun cast nothing, and updated a shadow map
  // that was gone. The renderer's context is part of every key: marking it changed leaves nothing to be found.
  const context = { isNode: true, version: 0, set needsUpdate(on) { if (on) this.version++; } }, renderer = { contextNode: context };
  const sun = new THREE.DirectionalLight(), lamp = new THREE.PointLight(), casting = new WeakSet();
  sun.castShadow = true;
  // A lamp that never cast has no shadow to free, and a sun that casts changes nothing.
  assert.equal(retireShadows(renderer, [sun, lamp], casting), false);
  assert.equal(retireShadows(renderer, [sun, lamp], casting), false);
  assert.equal(context.version, 0);
  // The sun stops casting: what was built while it cast is not to be found again.
  sun.castShadow = false;
  assert.equal(retireShadows(renderer, [sun, lamp], casting), true);
  assert.equal(context.version, 1);
  // Once is enough for one stop, and casting again is no reason: a new shadow is made for whatever is built now.
  assert.equal(retireShadows(renderer, [sun, lamp], casting), false);
  sun.castShadow = true;
  assert.equal(retireShadows(renderer, [sun, lamp], casting), false);
  assert.equal(context.version, 1);
  // A light switched off and on again between two pictures was never built without its shadow.
  lamp.castShadow = true; retireShadows(renderer, [sun, lamp], casting);
  lamp.castShadow = false; lamp.castShadow = true;
  assert.equal(retireShadows(renderer, [sun, lamp], casting), false);
  // A light out of the picture (hidden, so not among its lights) is judged when it is back in one.
  lamp.castShadow = false;
  assert.equal(retireShadows(renderer, [sun], casting), false);
  assert.equal(retireShadows(renderer, [sun, lamp], casting), true);
  assert.equal(context.version, 2);
  // The GLSL renderer has no such context and no such fault.
  sun.castShadow = false;
  assert.doesNotThrow(() => retireShadows({}, [sun], casting));
});
