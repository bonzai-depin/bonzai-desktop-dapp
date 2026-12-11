import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BED_CELLS, CALM_FROM, CALM_OVER, COAST_REACH, FALL_LAYERS, WATER_LAYER, WaterPass, carryToHorizon, faceFall, fallSheet, fallUniforms, fallingWater, mistUniforms, soundWater, supposeBed, surfDepth, waterAbsorption, waterClarity, waterSheet, waterSurface, waterSwell, waterUniforms, waterWaves } from '../src/components/gen3d/water.js';
import { sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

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

test('a sheet that was moved or turned over is kept where its author put it', () => {
  // Only a plane exactly as it was made is cut afresh. One shifted to its place in the scene must not jump back to the origin,
  // and one already laid to face the sky must not be turned face down again.
  const shifted = waterSurface(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2).translate(60, 2, -25)); shifted.geometry.computeBoundingBox();
  assert.ok(shifted.geometry.boundingBox.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(60, 2, -25)) < 1e-4);
  const over = waterSurface(new THREE.PlaneGeometry(40, 40, 60, 60).rotateY(Math.PI));
  assert.ok(over.geometry.attributes.normal.getZ(0) < -.99 && over.geometry.attributes.position.count === 61 * 61);
});

test('which side of the water is seen depends on where the eye is, not on how the sheet was wound', () => {
  // Generated scenes turn planes either way up. Winding decided the look once, and a sea laid face down was drawn as its own underside.
  const shader = compiled(waterSurface(new THREE.PlaneGeometry(10, 10)).material);
  assert.ok(!shader.fragmentShader.includes('gl_FrontFacing'));
  // The side is where the eye is from the surface, along the way the sheet faces: straight up, unless it lies on a slope.
  assert.match(shader.fragmentShader, /vec3 waterLie = vec3\( 0\.0, 1\.0, 0\.0 \);/);
  assert.match(shader.fragmentShader, /#define waterTop \( dot\( cameraPosition - vWaterWorld, waterLie \) > 0\.0 \)/);
  assert.ok(shader.fragmentShader.split('waterTop').length >= 5, 'normal, refraction, body and surface all agree on the side');
});

test('a stream carries its ripples and its foam the way it runs, and faces the slope it lies on', () => {
  // Still water has no flow, and nothing of a stream is drawn on it.
  const still = waterUniforms(waterSurface(new THREE.PlaneGeometry(10, 10)).material).uWaterFlow.value;
  assert.deepEqual(still.toArray(), [0, 0, 0, 0]);
  const stream = waterSurface(new THREE.PlaneGeometry(4, 40), { flow: [0, 1.5], rapids: .6, sloped: true });
  assert.deepEqual(waterUniforms(stream.material).uWaterFlow.value.toArray(), [0, 1.5, .6, 1]);
  // White water needs a way to run: with no flow there is none.
  assert.equal(waterUniforms(waterSurface(new THREE.PlaneGeometry(4, 40), { rapids: 1 }).material).uWaterFlow.value.z, 0);
  const shader = compiled(stream.material);
  assert.match(shader.fragmentShader, /vWaterAt\.xz - uWaterFlow\.xy \* uWaterTime/, 'ripples and foam move with the water');
  assert.match(shader.fragmentShader, /if \( uWaterFlow\.w > 0\.5 \) \{ waterLie = inverseTransformDirection\( normal, viewMatrix \)/, 'a sloped sheet faces the way it lies');
  assert.match(shader.fragmentShader, /if \( uWaterFlow\.z > 0\.0 \)/, 'and runs white only where it is fast');
  // Nobody is under water in the box of a stream that comes down a hillside.
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .1, 100), pass = new WaterPass(scene, camera);
  stream.rotation.x = -Math.PI / 2 + .3; scene.add(stream); scene.updateMatrixWorld(true);
  camera.position.set(0, -2, 10); camera.updateMatrixWorld(true);
  pass.setDepthTexture(new THREE.DepthTexture(4, 4)); pass.hold.render();
  const target = { texture: new THREE.Texture(), width: 4, height: 4 };
  pass.render({ setRenderTarget() {}, render() {}, clearDepth() {}, autoClear: true, shadowMap: { autoUpdate: true } }, target, target, 1 / 60);
  assert.equal(pass.submerged, false);
});

test('falling water keeps the sheet it was drawn as and falls down it', () => {
  const sheet = new THREE.PlaneGeometry(8, 12), fall = fallingWater(sheet, { color: 0x0d5f6e, lip: new THREE.Vector3(0, 6, 0), down: new THREE.Vector3(0, -12, 0), across: new THREE.Vector3(8, 0, 0), width: 8, height: 12 });
  assert.equal(fall.geometry, sheet);
  assert.ok(fall.userData.isWaterfall && !fall.userData.isWaterPlane && !waterUniforms(fall.material), 'it is not a level surface, and is not drawn or walked as one');
  const u = fallUniforms(fall.material);
  assert.deepEqual([u.uFallSize.value.x, u.uFallSize.value.y], [8, 12]);
  assert.deepEqual(u.uFallDown.value.toArray(), [0, -1, 0]);
  assert.ok(fall.material.transparent && fall.material.alphaTest > 0 && fall.material.depthWrite, 'its strands hide what is behind them, water included');
  const shader = compiled(fall.material);
  assert.match(shader.vertexShader, /vFallOn = vec2\( dot\( transformed - uFallLip, uFallAcross \), dot\( transformed - uFallLip, uFallDown \) \);/);
  assert.match(shader.fragmentShader, /sqrt\( 2\.0 \* \( fallMetres \+ 0\.05 \) \/ 9\.81 \)/, 'what is seen at a height left the lip as long ago as it takes to fall there');
  assert.ok(shader.fragmentShader.indexOf('fallStrand') < shader.fragmentShader.indexOf('#include <alphatest_fragment>'));
  // Whoever draws it moves it.
  fall.material.onBeforeRender(null, null, null, sheet, fall);
  assert.ok(u.uFallTime.value > 0);
  // The colour of the water it falls from shows where it is whole, lightened by the air in it.
  assert.ok(u.uFallTint.value.getHSL({}).l >= .42);
});

test('a sea is carried to the horizon by still water around the sheet that moves', () => {
  for (const sheet of [new THREE.PlaneGeometry(200, 120).rotateX(-Math.PI / 2), new THREE.RingGeometry(0, 90, 48, 30).rotateX(-Math.PI / 2)]) {
    const sea = waterSurface(sheet); sea.updateMatrixWorld();
    const far = carryToHorizon(sea);
    assert.equal(far, sea.getObjectByName('water_horizon'));
    assert.equal(far.material, sea.material, 'the same water, so the join does not show');
    const reach = new THREE.Box3().setFromObject(far).getSize(new THREE.Vector3());
    assert.ok(reach.x >= 5999 && reach.z >= 5999 && reach.y < 1e-3, `${reach.x} m of level water`);
    // Far water is a few large panels: it cannot rise and fall, so the near sheet settles to meet it at its rim.
    const still = sea.geometry.attributes.waterStill, at = sea.geometry.attributes.position; let rim = 0, middle = 1;
    for (let i = 0; i < at.count; i++) { const d = Math.hypot(at.getX(i), at.getZ(i)); if (d < 5) middle = Math.min(middle, still.getX(i)); if (d > 99 || Math.abs(at.getZ(i)) > 59.9) rim = Math.max(rim, still.getX(i)); }
    assert.equal(middle, 0, 'waves run freely where the level is');
    assert.equal(rim, 1, 'and die away before the join');
    assert.ok(far.geometry.attributes.waterStill.array.every(value => value === 1));
    assert.ok(far.geometry.attributes.position.count <= 64 * 6, 'the horizon costs a few hundred vertices, not a tessellated ocean');
    // The camera and the sun's shadow fit the land, not three kilometres of sea.
    assert.ok(sea.userData.excludeFromBBox && far.userData.excludeFromBBox && far.castShadow === false && far.userData.isWaterPlane);
    assert.doesNotThrow(() => JSON.stringify(far.userData));
    assert.equal(carryToHorizon(sea), null, 'a sea has one horizon');
  }
  assert.equal(carryToHorizon(new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial())), null, 'only engine water');
  assert.match(compiled(waterSurface(new THREE.PlaneGeometry(10, 10)).material).vertexShader, /1\.0 - waterStill/);
});

test('distant waves fade and gather into groups instead of drawing stripes to the horizon', () => {
  const shader = compiled(waterSurface(new THREE.PlaneGeometry(200, 200)).material).fragmentShader;
  // Each wave is weighed against the size of a pixel on the water: below a pixel it becomes sheen, not moire.
  assert.match(shader, /waterFoot = length\( fwidth\( vWaterAt\.xz \) \)/);
  assert.match(shader, /waterSeen = 1\.0 - smoothstep\( [\d.]+, [\d.]+, waterFoot \/ w\.w \)/);
  assert.match(shader, /waterSeen \*= mix\( 1\.0, [^;]*waterNoise\(/, 'seen from far, trains of waves swell and die away in patches');
  assert.match(shader, /roughnessFactor = min\( 1\.0, [^;]*waterLost/, 'waves too small to draw widen the glint');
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

test('a bare sheet around land is given a shelf of sand measured from that land, wherever the sheet lies', () => {
  // The sea a model makes: a plane in its own x and y, turned flat by its mesh.
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200));
  sea.rotation.x = -Math.PI / 2; sea.updateMatrixWorld(true);
  assert.equal(water(sea).uWaterBed.value.w, 0, 'no bed is supposed until one is asked for');
  assert.equal(supposeBed(sea, {}), false);
  assert.equal(supposeBed(sea, { shelf: 20 }), false, 'a shelf needs land to fall away from');
  assert.ok(supposeBed(sea, { shelf: 20, color: 0xffffff, shapes: [{ at: new THREE.Vector3(10, 0, -5), radius: 30 }, { at: new THREE.Vector3(-40, 0, 8), width: 20, depth: 10, along: new THREE.Vector3(0, 0, 1) }] }));
  const u = water(sea), close = (actual, expected) => actual.toArray().forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${actual.toArray()} is ${expected}`));
  assert.deepEqual(u.uWaterBed.value.toArray(), [1, 1, 1, 20]);
  // A point of the world lands where it is on the sheet: its z runs down the sheet's own y.
  close(u.uWaterAcross.value, [1, 0, 0]); close(u.uWaterAlong.value, [0, 1, 0]);
  close(u.uWaterShapes.value[0], [10, 5, 30, 0]);
  close(u.uWaterShapes.value[1], [-40, -8, 10, 5]);
  close(u.uWaterTurns.value[1], [0, -1, 1, 0]);
  assert.deepEqual(u.uWaterTurns.value.map(turn => turn.z), [1, 1, 0, 0], 'only the shapes given are measured from');
  // The far water carries the same material, so the shelf goes on under it and fades with depth, not at an edge.
  assert.equal(carryToHorizon(sea).material, sea.material);
  const shader = compiled(sea.material);
  assert.match(shader.fragmentShader, /waterShelf < waterDeep/, 'whatever really lies nearer the surface still shows');
  assert.match(shader.vertexShader, /vWaterOn = vec2\( dot\( transformed, uWaterAcross \)/);
});

test('a sheet laid on the ground is taken to be dug: deep in the middle, shallow at its banks, and calm', () => {
  const pond = waterSurface(new THREE.RingGeometry(0, 4, 48, 8).rotateX(-Math.PI / 2)), before = water(pond).uWaterWaves.value.map(wave => wave.z);
  assert.ok(supposeBed(pond, { basin: 1.2 }));
  assert.equal(water(pond).uWaterBed.value.w, -1.2);
  assert.ok(Math.abs(water(pond).uWaterShapes.value[0].z - 4) < 1e-6 && water(pond).uWaterShapes.value[0].w === 0, 'its banks are its own outline: a disc');
  water(pond).uWaterWaves.value.forEach((wave, i) => assert.ok(wave.z < before[i] * .5, 'water held in a basin ripples, it does not roll'));
  const once = water(pond).uWaterWaves.value.map(wave => wave.z);
  supposeBed(pond, { basin: 1.2 });
  assert.deepEqual(water(pond).uWaterWaves.value.map(wave => wave.z), once, 'and is calmed once');
  const pool = waterSurface(new THREE.PlaneGeometry(6, 10).rotateX(-Math.PI / 2));
  supposeBed(pool, { basin: .8 });
  assert.deepEqual(water(pool).uWaterShapes.value[0].toArray().slice(2), [3, 5], 'or a rectangle');
  // Any other outline has no banks to measure from: it is the same depth all over, and the shader reads no shape as far away.
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(5, 1), new THREE.Vector2(4, 6), new THREE.Vector2(-1, 4)]);
  const odd = waterSurface(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2));
  assert.ok(supposeBed(odd, { basin: 1 }));
  assert.deepEqual(water(odd).uWaterTurns.value.map(turn => turn.z), [0, 0, 0, 0]);
  assert.match(compiled(odd.material).fragmentShader, /waterIn > 9e4 \? - uWaterBed\.w/);
});

test('at the rim of an open sea the bed and the shore are lost, and a wave never mirrors the ground', () => {
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)), shader = compiled(sea.material);
  // Whatever lies under the sheet must not end in a line where the far water, which has nothing under it, begins.
  assert.match(shader.fragmentShader, /exp\( - uWaterAbsorb \* waterPath \) \* \( 1\.0 - vWaterStill \)/);
  assert.match(shader.fragmentShader, /waterDeep \) \) \* \( 1\.0 - vWaterStill \)/, 'foam fades with it');
  assert.match(shader.vertexShader, /vWaterStill = waterStill/);
  // The back of a wave would otherwise show the brown underside of the sky's picture as streaks on the sea.
  assert.match(shader.fragmentShader, /if \( waterBack\.y < 0\.04 \)/);
  // How far the surface heaves, so a floor that would break through it can be told from one that would not.
  assert.ok(waterSwell(sea) > .2 && waterSwell(sea) < 2, `a sea 200 m across heaves by ${waterSwell(sea).toFixed(2)} m`);
  assert.equal(waterSwell(waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), { waves: 0 })), 0);
  // About how far light gets, read back from the water itself: what a pond's basin is dug to.
  const clear = waterClarity(waterSurface(new THREE.PlaneGeometry(4, 4), { clarity: 3 }));
  assert.ok(Math.abs(clear - 3) < .3, `water made to see 3 m through reads as ${clear.toFixed(2)} m`);
});

// A scene written by a model does not always hand a water helper the geometry its documentation asks for. The
// Sheltered Harbor template handed over the mesh it had put the sheet on, and the whole level failed to build with
// "Cannot read properties of undefined (reading 'getSize')". Whatever plainly says where water was meant gives water.
const flat = mesh => { mesh.updateWorldMatrix(true, false); const up = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion())); mesh.geometry.computeBoundingBox(); return { up, size: mesh.geometry.boundingBox.getSize(new THREE.Vector3()) }; };

test('water asked for with the mesh its sheet was put on stands where that mesh stood, in its stead', () => {
  const group = new THREE.Group(); group.position.set(10, 0, -4);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(92, 132, 1, 1));
  sheet.rotation.x = -Math.PI / 2; sheet.position.set(0, 1.5, 0); sheet.renderOrder = 3;
  const sea = waterSurface(sheet, { color: 0x14505c, clarity: 6, waves: .35, wavelength: 6 });
  assert.ok(sea.isMesh && sea.userData.isWaterPlane);
  group.add(sea);
  // Where the mesh was put: flat, at the water level, and the size it was made.
  sea.updateWorldMatrix(true, false);
  const corners = new THREE.Box3().setFromObject(sea), size = corners.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 92) < .5 && Math.abs(size.z - 132) < .5, `the sea covers ${size.x.toFixed(1)} by ${size.z.toFixed(1)}`);
  assert.ok(Math.abs(corners.getCenter(new THREE.Vector3()).y - 1.5) < .7 && size.y < 1.5, 'it lies flat at the level the mesh was put at');
  assert.equal(sea.renderOrder, 3);
  // The options given with it are still read.
  assert.equal(water(sea).uWaterWaves.value[0].w, 6);
});

test('a sheet already standing in the scene gives its place to the water made from it', () => {
  // One surface, not two: the bare mesh and the water over it would fight for the same pixels.
  const world = new THREE.Group(), pond = new THREE.Mesh(new THREE.CircleGeometry(8, 32), new THREE.MeshStandardMaterial());
  pond.rotation.x = -Math.PI / 2; pond.position.set(-20, .1, 6); world.add(pond);
  const made = waterSurface(pond);
  assert.equal(pond.parent, null);
  assert.equal(made.parent, world);
  assert.ok(made.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(-20, .1, 6)) < 1e-6);
  // A group holding the sheet is read the same way, and the water is handed back to whatever held the group.
  const holder = new THREE.Group(), inside = new THREE.Group(), lake = new THREE.Mesh(new THREE.PlaneGeometry(30, 20));
  lake.rotation.x = -Math.PI / 2; inside.position.set(5, 2, 5); inside.add(lake); holder.add(inside);
  const fromGroup = waterSurface(inside);
  assert.equal(fromGroup.parent, holder);
  assert.ok(fromGroup.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(5, 2, 5)) < 1e-6);
});

test('a width and a depth, options alone, or nothing at all still give a flat sheet of water', () => {
  for (const [given, width, depth, y] of [
    [[40, 30], 40, 30, 0],
    [[{ width: 60, depth: 24, y: 1.2 }], 60, 24, 1.2],
    [[{ size: 50 }], 50, 50, 0],
    [[], 20, 20, 0],
    [[null, { color: 0x224466 }], 20, 20, 0],
    [[undefined], 20, 20, 0],
  ]) {
    const sheet = waterSheet(...given), mesh = sheet.place(waterSurface(sheet.geometry, sheet.options));
    const box = new THREE.Box3().setFromObject(mesh), size = box.getSize(new THREE.Vector3());
    assert.ok(Math.abs(size.x - width) < .5 && Math.abs(size.z - depth) < .5 && size.y < 1.5, `${JSON.stringify(given)} gave ${size.x.toFixed(1)} by ${size.z.toFixed(1)}`);
    assert.ok(Math.abs(mesh.position.y - y) < 1e-9, `${JSON.stringify(given)} lies at ${mesh.position.y}`);
  }
  // A round pool is asked for by its radius.
  const round = waterSheet({ radius: 5 }).geometry; round.computeBoundingSphere();
  assert.ok(Math.abs(round.boundingSphere.radius - 5) < 1e-6);
  // Options given apart are read together, and nothing given breaks the helper itself.
  assert.deepEqual(waterSheet({ color: 1 }, { waves: .2 }).options, { color: 1, waves: .2 });
  assert.doesNotThrow(() => waterSurface());
  assert.doesNotThrow(() => waterSurface(new THREE.Mesh()));
  assert.doesNotThrow(() => waterSurface(new THREE.BufferGeometry()));
  assert.doesNotThrow(() => waterSurface(new THREE.Group(), { waves: 1 }));
});

test('a geometry is still taken exactly as before, with nothing moved', () => {
  const geometry = new THREE.PlaneGeometry(40, 40, 60, 60).rotateX(-Math.PI / 2).translate(60, 2, -25);
  const sheet = waterSheet(geometry, { waves: .4 });
  assert.equal(sheet.geometry, geometry);
  const mesh = sheet.place(new THREE.Mesh(geometry));
  assert.deepEqual(mesh.position.toArray(), [0, 0, 0]);
  // A geometry and a mesh given together: the geometry is what was asked for, and the mesh is left where it is.
  const world = new THREE.Group(), other = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); world.add(other);
  assert.equal(waterSheet(other, geometry).geometry, geometry);
  waterSheet(other, geometry).place(new THREE.Mesh(geometry));
  assert.equal(other.parent, world);
});

test('nothing in the water lies in a grid: no squares on a pond, and the same pattern on every graphics card', () => {
  const shader = compiled(waterSurface(new THREE.PlaneGeometry(12, 12)).material).fragmentShader;
  // A sine of a large number is a different number on each make of card, and bands far from the middle of a scene.
  assert.doesNotMatch(shader, /fract\( sin\( dot\( p/, 'no hash is taken from a sine');
  // Heights given at the corners of a grid make blotches that line up with it; tilts given there do not.
  assert.match(shader, /vec2 ga = waterTilt\( i \)/, 'the noise slopes across its grid, not along it');
  assert.match(shader, /waterTurn = vec2\( 0\.8 \* waterTurn\.x - 0\.6 \* waterTurn\.y, 0\.6 \* waterTurn\.x \+ 0\.8 \* waterTurn\.y \)/, 'each finer set of ripples is turned against the last');
  // Foam is a net of bubbles that thins into rags, and from far off the tone it adds up to: never a field of flecks.
  assert.match(shader, /float waterLace\( vec2 p, float t, float full, float fine \)/);
  assert.match(shader, /mix\( walls \* rags, full \* sqrt\( full \), smoothstep\( [\d.]+, [\d.]+, fine \) \)/, 'smaller than a pixel, it is a tone and not sparks');
});

test('a wave breaks where it comes to land, and nowhere on the open water', () => {
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200)), shader = compiled(sea.material).fragmentShader;
  // The sea used to whiten on its own crests, far from any shore. Now only the shore and the surf make foam.
  assert.doesNotMatch(shader, /smoothstep\( uWaterFoam\.y, 1\.0, waterCrest \)/, 'no crest breaks out at sea');
  assert.match(shader, /float waterWhite = max\( waterShore, waterSurf \), waterFoam = 0\.0;/, 'foam is the shore and the surf, and nothing else');
  assert.match(shader, /waterBody \+= waterLit \* max\( waterCrest, 0\.0 \)/, 'a crest still glows');
  // Surf needs a swell and room for it to gather: a sea has it, a pond, a marsh or a stream only laps at its banks.
  assert.ok(water(sea).uWaterFoam.value.y > 1, 'a sea breaks in water about as deep as its swell is high');
  assert.equal(water(waterSurface(new THREE.PlaneGeometry(12, 12))).uWaterFoam.value.y, 0, 'a pond does not');
  assert.equal(water(waterSurface(new THREE.PlaneGeometry(200, 200), { waves: .05 })).uWaterFoam.value.y, 0, 'nor a calm marsh');
  assert.equal(water(waterSurface(new THREE.PlaneGeometry(40, 400), { flow: [0, 1.5] })).uWaterFoam.value.y, 0, 'nor a river');
  assert.equal(surfDepth({ surf: false }, { size: 200, wavelength: 16, strength: .55 }), 0);
  assert.equal(surfDepth({ surf: .8 }, { size: 4, wavelength: 1, strength: .1 }), .8);
  // Water without surf keeps no map of its bed, and reads none.
  assert.equal(water(waterSurface(new THREE.PlaneGeometry(12, 12))).uWaterBedMap.value, null);
  assert.match(shader, /if \( uWaterFoam\.y > 0\.0 && uWaterBedBox\.z > 0\.0 &&/, 'and until a sea is told its bed, nothing breaks on it');
});

test('a sea is told how deep it is off its shores, so its surf lies on the beach from wherever it is seen', () => {
  const level = (width, depth) => new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  const sea = waterSurface(level(200, 200));
  sea.position.y = 2; sea.updateMatrixWorld(true);
  const u = water(sea), map = u.uWaterBedMap.value, surf = u.uWaterFoam.value.y;
  assert.equal(map.image.width, BED_CELLS);
  assert.deepEqual(u.uWaterBedBox.value.toArray(), [0, 0, 0, 0], 'not sounded yet');
  // A beach that shelves at 1 in 10 from land (x < 0) into the sea; no ground at all far out.
  const beach = (x, z) => (x > 60 ? undefined : 2 - x * .1);
  assert.equal(soundWater(sea, { min: [-40, -50], size: [120, 100] }, beach), true);
  assert.deepEqual(u.uWaterBedBox.value.toArray().map(n => +n.toFixed(5)), [-40, -50, +(1 / 120).toFixed(5), .01]);
  const at = (x, z) => { const i = Math.floor((x + 40) / 120 * BED_CELLS), j = Math.floor((z + 50) / 100 * BED_CELLS), k = (j * BED_CELLS + i) * 4; return { deep: map.image.data[k] / 255 * 2 * surf, steep: map.image.data[k + 1] / 255 * 2 }; };
  assert.equal(at(-20, 0).deep, 0, 'land is no depth at all');
  assert.ok(Math.abs(at(10, 0).deep - 1) < .05, `a metre of water ten metres out, not ${at(10, 0).deep}`);
  assert.ok(Math.abs(at(10, 30).deep - 1) < .05, 'all along the beach');
  assert.ok(Math.abs(at(10, 0).steep - .1) < .02, `shelving at one in ten, not ${at(10, 0).steep}`);
  assert.ok(at(70, 0).deep > surf * 1.9 && at(70, 0).steep < .05, 'and deep, level water where there is no ground: nothing breaks there');
  // A shelf of sand supposed off the shore of a bare sheet counts as the eye sees it: where nothing real lies nearer the surface.
  const bare = waterSurface(level(200, 200));
  bare.updateMatrixWorld(true);
  supposeBed(bare, { shelf: 20, shapes: [{ at: new THREE.Vector3(0, 0, 0), radius: 30 }] });
  soundWater(bare, { min: [-100, -100], size: [200, 200] }, () => undefined);
  const b = water(bare), read = (x, z) => b.uWaterBedMap.value.image.data[(Math.floor((z + 100) / 200 * BED_CELLS) * BED_CELLS + Math.floor((x + 100) / 200 * BED_CELLS)) * 4] / 255 * 2 * b.uWaterFoam.value.y;
  assert.ok(read(0, 0) < .01 && read(33, 0) > .1 && read(33, 0) < read(36, 0) && read(90, 0) > b.uWaterFoam.value.y * 1.9, 'shallow off the island and deepening away from it');
  // A lake drawn as a sheet on the lawn lies a hand above the grass from bank to bank. The grass is what it was laid on,
  // not its bed: read as its bed, the whole lake is one shoal and foams all over. It has the basin supposed under it.
  const lake = waterSurface(level(60, 60));
  lake.position.y = .05; lake.updateMatrixWorld(true);
  supposeBed(lake, { basin: 2.5 });
  assert.equal(soundWater(lake, { min: [-40, -40], size: [80, 80] }, () => 0), true);
  const l = water(lake), sound = (x, z) => l.uWaterBedMap.value.image.data[(Math.floor((z + 40) / 80 * BED_CELLS) * BED_CELLS + Math.floor((x + 40) / 80 * BED_CELLS)) * 4] / 255 * 2 * l.uWaterFoam.value.y;
  assert.ok(sound(0, 0) > 1 && sound(20, -12) > 1, `metres deep out on the lake, not ${sound(0, 0).toFixed(2)}`);
  assert.ok(sound(-28, 0) < sound(-20, 0), 'and shelving in from its bank');
  // A pond has no surf and is not sounded.
  assert.equal(soundWater(waterSurface(level(12, 12)), { min: [-6, -6], size: [12, 12] }, () => 0), false);
});

test('a fall has depth: sheets one behind another that curve clear of the rock, and spray where it lands', () => {
  const lip = new THREE.Vector3(0, 6, 0), down = new THREE.Vector3(0, -12, 0), across = new THREE.Vector3(8, 0, 0);
  const sheets = fallSheet({ lip, down, across });
  assert.equal(new Set(sheets.attributes.fallLayer.array).size, FALL_LAYERS);
  assert.deepEqual([sheets.boundingBox.min.toArray(), sheets.boundingBox.max.toArray()], [[-4, -6, 0], [4, 6, 0]], 'they lie in the rectangle the fall was drawn as');
  assert.ok(sheets.attributes.position.count / FALL_LAYERS > 100, 'cut finely enough down their length to curve');
  assert.equal(sheets.attributes.fallLayer.getX(sheets.index.getX(0)), 0, 'the sheet against the rock is drawn first, so what is in front lies over it');
  const fall = fallingWater(sheets, { lip, down, across, width: 8, height: 12 });
  const u = fallUniforms(fall.material);
  assert.equal(u.uFallOut.value.w, 0, 'it hangs where it was drawn until it is told which side is the open one');
  // Told the open side, it leaves the lip at a walking pace and its own sheets face that way.
  fall.rotation.y = Math.PI / 2; fall.updateMatrixWorld(true);
  assert.equal(faceFall(fall, new THREE.Vector3(1, 0, 0), 1.1), true);
  const out = new THREE.Vector3(u.uFallOut.value.x, u.uFallOut.value.y, u.uFallOut.value.z);
  assert.ok(out.clone().transformDirection(fall.matrixWorld).x > .999 && u.uFallOut.value.w === 1.1, 'the way out is kept in the fall\'s own coordinates');
  assert.ok(new THREE.Vector3().fromBufferAttribute(sheets.attributes.normal, 0).dot(out) > .999, 'a normal that pointed into the rock would look its shadow up inside it');
  const shader = compiled(fall.material);
  assert.match(shader.vertexShader, /transformed \+= uFallOut\.xyz \* \( uFallOut\.w \* \( 0\.25 \+ 0\.75 \* fallLayer \) \* sqrt\( 2\.0 \* max\( vFallOn\.y, 0\.0 \) \* uFallSize\.z \/ 9\.81 \)/, 'thrown out as far as its speed carries it in the time it has fallen, the front the furthest');
  assert.match(shader.fragmentShader, /float fallBorn = mix\( 1\.0, smoothstep\( [\d.]+, [\d.]+, fallMetres \), step\( 0\.01, fallFront \) \);/, 'what is thrown clear begins under the lip, as strands the water behind shows between');
  assert.match(shader.fragmentShader, /roughnessFactor = fallRough;/);
  assert.match(shader.fragmentShader, /normal = normalize\( normal - vFallSide \* fallLean \);/, 'each strand is round to the light');
  // A sheet somebody modelled is theirs: its normals are not turned.
  const drawn = new THREE.PlaneGeometry(8, 12), kept = fallingWater(drawn, { lip, down, across, width: 8, height: 12 });
  faceFall(kept, new THREE.Vector3(0, 0, -1), 1);
  assert.equal(drawn.attributes.normal.getZ(0), 1);
  // Spray rises from the foot: part of the fall, lit by the place, and nothing to stand on, measure, mirror or pick.
  const spray = fall.children.find(child => child.userData.isWaterMist), m = mistUniforms(spray.material);
  assert.ok(spray && !spray.material.depthWrite && spray.material.transparent && spray.userData.cover && spray.userData.excludeFromBBox && spray.userData.probeHidden);
  assert.deepEqual(m.uMistFoot.value.toArray(), [0, -6, 0], 'from where the water lands');
  assert.equal(m.uFallOut, u.uFallOut, 'drifting the way the fall is thrown');
  const hits = []; spray.raycast(new THREE.Raycaster(new THREE.Vector3(0, -6, 5), new THREE.Vector3(0, 0, -1)), hits);
  assert.equal(hits.length, 0);
  assert.equal(fallingWater(new THREE.PlaneGeometry(1, 1), { mist: false }).children.length, 0);
  // Both renderers draw all of it.
  const scene = new THREE.Scene(); scene.add(fall, waterSurface(new THREE.PlaneGeometry(200, 200)));
  assert.deepEqual(sceneNeedsWebGL(scene), [], 'the fall, its spray and a sea with surf all have their nodes');
});

test('a sounded sea measures its shallows from the coast as it really runs, not from the shapes its shelf was supposed from', () => {
  // The business reason: a level laid as a square and shaped into a rounded island kept a square of pale water round it,
  // because its shelf was supposed from the square it was drawn as. Sounded, the shelf follows the land's own waterline.
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2));
  sea.updateMatrixWorld(true);
  const u = water(sea), map = u.uWaterBedMap.value.image, cells = map.width;
  supposeBed(sea, { shelf: 20, shapes: [{ at: new THREE.Vector3(0, 0, 0), width: 40, depth: 40 }] });
  // A round island 20 m across its radius, standing a metre out of the still water.
  const island = (x, z) => (Math.hypot(x, z) <= 20 ? 1 : -6);
  assert.equal(soundWater(sea, { min: [-80, -80], size: [160, 160] }, island), true);
  const cell = (x, z) => (Math.floor((z + 80) / 160 * cells) * cells + Math.floor((x + 80) / 160 * cells)) * 4;
  const off = (x, z) => map.data[cell(x, z) + 2] / 255 * COAST_REACH;
  assert.equal(map.data[cell(0, 0) + 3], 255, 'the coast was found');
  assert.equal(off(0, 0), 0, 'on the land there is no distance to it');
  // Ten metres off the coast, straight out and on the diagonal: the square it was supposed from would say 1.7 m there.
  for (const turn of [0, Math.PI / 4, Math.PI / 3, 2.5]) {
    const x = Math.cos(turn) * 30, z = Math.sin(turn) * 30;
    assert.ok(Math.abs(off(x, z) - 10) < 1, `ten metres from the shore at ${turn.toFixed(2)}: ${off(x, z).toFixed(2)}`);
  }
  // The depth the surf reads follows the same coast: as deep on the diagonal as straight out.
  const deep = (x, z) => map.data[cell(x, z)];
  assert.ok(Math.abs(deep(Math.SQRT1_2 * 26, Math.SQRT1_2 * 26) - deep(26, 0)) <= 3, `${deep(Math.SQRT1_2 * 26, Math.SQRT1_2 * 26)} against ${deep(26, 0)}`);
  // Far out, the distance runs to the reach and stops there.
  assert.equal(map.data[cell(79, 79) + 2], 255);

  // What is no coast (a boat, a pier) is told apart: only what `coastAt` calls land counts.
  const other = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)); other.updateMatrixWorld(true);
  supposeBed(other, { shelf: 20, shapes: [{ at: new THREE.Vector3(0, 0, 0), radius: 20 }] });
  const hull = (x, z) => (Math.abs(x - 50) < 4 && Math.abs(z) < 2 ? 1 : island(x, z));
  soundWater(other, { min: [-80, -80], size: [160, 160] }, hull, island);
  const o = water(other).uWaterBedMap.value.image.data;
  assert.ok(o[cell(56, 0) + 2] / 255 * COAST_REACH > 30, 'a boat has no shallows round it');
  // A sea with no land in it keeps the shapes it was supposed from.
  const open = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)); open.updateMatrixWorld(true);
  soundWater(open, { min: [-80, -80], size: [160, 160] }, () => -9);
  assert.equal(water(open).uWaterBedMap.value.image.data[cell(0, 0) + 3], 0);
});

test('every sea that is sounded calms its swell over the shallows, to nothing over land, in both renderers', async () => {
  // The business reason: a sea's crests rose through low ground, and pale water showed in the hollows of an island.
  // The vertex stage of both renderers reads the sounded bed and scales the heave by it.
  const source = await import('node:fs').then(fs => fs.readFileSync(new URL('../src/components/gen3d/water.js', import.meta.url), 'utf8'));
  const nodes = await import('node:fs').then(fs => fs.readFileSync(new URL('../src/components/gen3d/waterNodes.js', import.meta.url), 'utf8'));
  assert.match(source, /waterWave\( uWaterWaves\[ i \], vWaterAt, uWaterTime \) \* uWaterHeave\[ i \] \* uWaterUnit \* \( 1\.0 - waterStill \) \* waterCalm/);
  assert.match(nodes, /moved\.mul\(unit\)\.mul\(still\.oneMinus\(\)\)\.mul\(calm\)/);
  // What the shaders work out, the same numbers here: over land nothing heaves, over a bed thrice as deep as a crest is high, all of it.
  const sea = waterSurface(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)), high = waterSwell(sea);
  assert.ok(high > .05, `a sea this size has a swell: ${high}`);
  const calm = under => Math.min(1, Math.max(0, (under - CALM_FROM) / Math.max(CALM_OVER * high, 1e-4)));
  assert.equal(calm(0), 0);
  assert.equal(calm(CALM_FROM + CALM_OVER * high), 1);
  // A crest over a bed never reaches it: its height, calmed, stays under the depth there.
  for (let under = 0; under < 2; under += .01) assert.ok(high * calm(under) < under + 1e-9, `at ${under.toFixed(2)} m the crest is at ${(high * calm(under)).toFixed(3)}`);
});
