import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WATER_LAYER, WaterPass, waterAbsorption, waterSurface, waterUniforms, waterWaves } from '../src/components/gen3d/water.js';

const compiled = material => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};
const water = mesh => waterUniforms(mesh.material);

test('light fades red first, and sooner in murky water', () => {
  const clear = waterAbsorption(0x0d5f6e, 6), murky = waterAbsorption(0x0d5f6e, 1.5);
  // Shallows stay clear and depths turn teal because red is lost long before green and blue.
  assert.ok(clear.x > clear.y * 3 && clear.y >= clear.z && clear.z > 0);
  assert.ok(Math.abs(murky.x / clear.x - 4) < 1e-6, 'a quarter of the clarity hides the bed four times sooner');
});

test('waves get shorter and gentler and never fold over themselves', () => {
  for (const strength of [0.2, 1, 9]) {
    const waves = waterWaves(12, strength);
    assert.ok(waves.reduce((sum, wave) => sum + wave.z, 0) < 1, 'steepness above one loops a crest back through itself');
    for (let i = 1; i < waves.length; i++) assert.ok(waves[i].w < waves[i - 1].w && waves[i].z <= waves[i - 1].z);
    for (const wave of waves) assert.ok(Math.abs(Math.hypot(wave.x, wave.y) - 1) < 1e-6);
  }
  assert.equal(waterWaves(12, 0).every(wave => wave.z === 0), true, 'still water is flat');
});

test('a surface takes its scale from the sheet it covers', () => {
  const pond = waterSurface(new THREE.PlaneGeometry(2, 2)), sea = waterSurface(new THREE.PlaneGeometry(120, 120));
  assert.ok(water(pond).uWaterWaves.value[0].w < 0.5 && water(sea).uWaterWaves.value[0].w > 8, 'a basin ripples, a sea rolls');
  assert.ok(water(pond).uWaterAbsorb.value.x > water(sea).uWaterAbsorb.value.x, 'a basin is judged in centimetres of depth, a sea in metres');
  // An untouched plane is cut finely enough for its waves to rise; turned flat beforehand, it stays flat.
  assert.ok(sea.geometry.attributes.position.count > 2000);
  assert.ok(water(sea).uWaterHeave.value.x === 1);
  const turned = new THREE.PlaneGeometry(40, 30); turned.rotateX(-Math.PI / 2);
  const lake = waterSurface(turned); lake.geometry.computeBoundingBox();
  const size = lake.geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(size.y < 1e-6 && Math.abs(size.x - 40) < 1e-6 && Math.abs(size.z - 30) < 1e-6);
  // A coarse sheet of another shape keeps its vertices where they are: waves it cannot carry only shape the light.
  const moat = waterSurface(new THREE.RingGeometry(20, 40, 8, 1));
  assert.deepEqual(water(moat).uWaterHeave.value.toArray(), [0, 0, 0, 0]);
  assert.ok(water(moat).uWaterWaves.value[0].z > 0);
});

test('water looks through itself only when it is given the frame behind it', () => {
  const mesh = waterSurface(new THREE.PlaneGeometry(10, 10), { physical: { transmission: 0.9 } }), shader = compiled(mesh.material);
  for (const term of ['waterCaustic(', 'waterThrough', 'waterShore', 'waterFoam', 'uWaterAbsorb']) assert.ok(shader.fragmentShader.includes(term), term);
  // Outside the water pass (a light probe, a plain render) the material is left to shade itself.
  assert.match(shader.fragmentShader, /if \( uWaterLive > 0\.5 \) \{\s+float waterFacing/);
  assert.equal(water(mesh).uWaterLive.value, 0);
  assert.ok(shader.vertexShader.includes('uWaterHeave[ i ] * uWaterUnit'), 'a model shown at a tenth of its size has waves a tenth as high');
  assert.equal(mesh.material.transmission, 0.9);
  assert.equal(mesh.userData.isWaterPlane, true);
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.material.userData.weathering, false, 'water does not rub or gather dust');
  assert.doesNotThrow(() => JSON.stringify(mesh.material.userData), 'what a material carries must survive saving, cloning and export');
  assert.doesNotThrow(() => mesh.material.clone());
});

test('the pass takes water out of the scene render and draws it over the finished frame', () => {
  const scene = new THREE.Scene(), elsewhere = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  const sea = waterSurface(new THREE.PlaneGeometry(30, 30)), other = waterSurface(new THREE.PlaneGeometry(30, 30)), sun = new THREE.DirectionalLight(0xffffff, 3);
  sea.rotation.x = -Math.PI / 2; scene.add(sea, sun, new THREE.Mesh(new THREE.BoxGeometry())); elsewhere.add(other);
  camera.position.set(0, 2, 8); scene.updateMatrixWorld(true);
  const pass = new WaterPass(scene, camera), drawn = [];
  const renderer = { autoClear: true, shadowMap: { autoUpdate: true }, setRenderTarget() {}, clearDepth() {},
    render(target, view) { drawn.push({ world: target === scene, mask: view.layers?.mask, live: water(sea).uWaterLive.value, visible: sea.visible, shadows: this.shadowMap.autoUpdate, clear: this.autoClear }); } };
  const input = { texture: new THREE.Texture(), width: 800, height: 600 }, output = { width: 800, height: 600 };
  assert.equal(pass.enabled, false, 'a scene without water pays nothing');
  pass.hold.render();
  assert.equal(sea.visible, false); assert.equal(other.visible, true, 'water of another scene is left alone'); assert.equal(pass.enabled, true);
  pass.setDepthTexture(new THREE.DepthTexture(800, 600));
  pass.render(renderer, input, output, 1 / 60);
  assert.equal(sea.visible, true);
  const [copy, surfaces] = drawn;
  assert.equal(copy.world, false);
  assert.equal(surfaces.world && surfaces.live === 1 && surfaces.mask === 1 << WATER_LAYER, true, 'only the water is drawn, reading the frame');
  assert.equal(surfaces.shadows === false && surfaces.clear === false, true, 'shadows cast this frame are reused and the frame is not wiped');
  assert.ok(sun.layers.test(camera.layers) && sun.layers.mask & (1 << WATER_LAYER), 'the scene lights reach the water');
  assert.equal(camera.layers.mask, 1); assert.equal(renderer.autoClear, true); assert.equal(renderer.shadowMap.autoUpdate, true);
  assert.equal(water(sea).uWaterLive.value, 0, 'the frame is not kept past the pass');
  assert.equal(pass.submerged, false);
  // An editor's copy shares the material and is water too; a frame that never finished leaves nothing hidden.
  const twin = sea.clone(), shed = new THREE.Group(); scene.add(twin);
  pass.hold.render(); assert.equal(twin.visible, false, 'a copied surface is drawn as water');
  pass.hold.render(); assert.equal(pass.held.length, 2, 'water hidden by an unfinished frame is found again');
  pass.render(renderer, input, output, 1 / 60); assert.equal(twin.visible && sea.visible, true);
  // Water inside something that is switched off is not drawn or dived into.
  scene.remove(twin); shed.add(twin); shed.visible = false; scene.add(shed);
  pass.hold.render(); assert.equal(pass.held.length, 1); assert.equal(twin.visible, true);
  pass.render(renderer, input, output, 1 / 60); scene.remove(shed);
  // Below the surface the view itself is filled with water.
  camera.position.set(0, -1.5, 3); camera.updateMatrixWorld(true);
  pass.hold.render(); pass.render(renderer, input, output, 1 / 60);
  assert.equal(pass.submerged, true); assert.equal(pass.frame.uniforms.uUnder.value, 1); assert.ok(Math.abs(pass.frame.uniforms.uLevel.value) < 1e-6);
  // A hidden surface stays hidden, and without depth nothing is drawn but nothing is lost.
  sea.visible = false; pass.hold.render(); assert.equal(pass.enabled, false);
  sea.visible = true; pass.setDepthTexture(null); drawn.length = 0;
  pass.hold.render(); pass.render(renderer, input, output, 1 / 60);
  assert.equal(drawn.length, 1); assert.equal(sea.visible, true);
  assert.doesNotThrow(() => pass.dispose(), 'the pass and its hold refer to each other and must still dispose once');
});
