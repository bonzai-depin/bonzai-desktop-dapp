import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { chooseBackend, drawOrder, drawnByNodes, gpuAvailable, gpuFailed, gpuFailure, hasNodes, hookOf, maxAnisotropy, ownNodes, pairHook, sceneNeedsWebGL, shared, sourceNeedsWebGL } from '../src/components/gen3d/gpu.js';
import { weatherMaterial } from '../src/components/gen3d/weathering.js';
import { varyGround } from '../src/components/gen3d/groundCover.js';
import { skyNodes } from '../src/components/gen3d/viewerNodes.js';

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
    assert.deepEqual(chooseBackend({ preference: 'auto', available: true, needs }), { backend: 'webgl', why: needs });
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

test('two materials that look alike keep their own nodes and uniforms', () => {
  // The node renderer compiles one shader for every material alike in its plain properties and counts any node as
  // the same node, so without a key of its own a second surface was drawn with the first one's wear, or colour.
  const a = lit(), b = lit();
  weatherMaterial(a, new THREE.Vector4(0, 0, 0, 1));
  weatherMaterial(b, new THREE.Vector4(1, 4, 1, 9));
  assert.ok(a.nodesKey && b.nodesKey);
  assert.notEqual(a.nodesKey, b.nodesKey);
  assert.ok(Object.keys(a).includes('nodesKey'), 'the key has to be a plain property: that is what the renderer reads');

  const skies = [0, 1].map(() => skyNodes(new THREE.ShaderMaterial({ uniforms: Object.fromEntries(['topColor', 'midColor', 'bottomColor', 'horizonColor', 'uWeatherTint']
    .map(name => [name, { value: new THREE.Color() }]).concat(['horizonWidth', 'horizonIntensity', 'uWeatherMix', 'uWeatherDim'].map(name => [name, { value: 1 }]))) })));
  assert.notEqual(skies[0].nodesKey, skies[1].nodesKey);

  // A patch added later changes the nodes, so the key changes with it and the renderer builds the material again.
  const before = a.nodesKey;
  assert.notEqual(ownNodes(a).nodesKey, before);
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
