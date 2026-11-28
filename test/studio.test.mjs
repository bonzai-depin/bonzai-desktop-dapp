import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STUDIO_LIGHTS, STUDIO_LOOK, STUDIO_PLACEMENT, STUDIO_ROOM, STUDIO_PANELS, studioBackdrop, studioStage, stageReach, disposeStage, meterLuminance, studioExposure, steadyStage } from '../src/components/gen3d/studio.js';

const metrics = { maxDim: 1.5, size: new THREE.Vector3(1.5, 1, .8), center: new THREE.Vector3(0, .5, 0) };
const brightness = hex => { const c = new THREE.Color(hex); return c.r * .2126 + c.g * .7152 + c.b * .0722; };

test('the studio lights describe form instead of flattening it', () => {
  const { main, fill, fill2, rim, ambient, hemi } = STUDIO_LIGHTS;
  assert.ok(main > rim && rim > fill2 && fill2 > fill, 'key, then the two lights from behind, then the fill');
  assert.ok(main / fill >= 4, 'the camera side stays clearly darker than the lit side');
  assert.ok(ambient + hemi < fill, 'flat light never outweighs a placed one');
  // The test of the viewer holds the key between 1 and 3 so authored colours are not blown out.
  assert.ok(main > 1 && main < 3);
  // Key and fill stand in front of the object, the other two behind it and on opposite sides.
  assert.ok(STUDIO_PLACEMENT.main[2] > 0 && STUDIO_PLACEMENT.fill[2] > 0);
  assert.ok(STUDIO_PLACEMENT.rim[2] < 0 && STUDIO_PLACEMENT.fill2[2] < 0 && STUDIO_PLACEMENT.rim[0] * STUDIO_PLACEMENT.fill2[0] < 0);
  assert.ok(STUDIO_PLACEMENT.main[0] * STUDIO_PLACEMENT.fill[0] < 0, 'the fill opens the side the key leaves dark');
});

test('softboxes leave dark gaps for polished surfaces to show', () => {
  const room = Math.max(brightness(STUDIO_ROOM.top), brightness(STUDIO_ROOM.bottom));
  assert.ok(STUDIO_PANELS.every(panel => panel.strength > room * 4), 'every softbox stands well clear of the room');
  assert.ok(brightness(STUDIO_ROOM.bottom) < brightness(STUDIO_ROOM.top));
  const behind = STUDIO_PANELS.filter(panel => panel.at[2] < -1 && panel.size[1] > panel.size[0] * 3);
  assert.equal(behind.length, 2, 'two tall strips draw the outline');
  assert.ok(behind[0].at[0] * behind[1].at[0] < 0, 'one on each side');
  const key = STUDIO_PANELS.reduce((a, b) => a.size[0] * a.size[1] > b.size[0] * b.size[1] ? a : b);
  assert.ok(key.at[0] * STUDIO_PLACEMENT.main[0] > 0 && key.at[2] > 0, 'the largest softbox is where the key light is');
});

test('the backdrop glows behind the subject and falls away to the corners', () => {
  const size = 64, texture = studioBackdrop(size), data = texture.image.data;
  const at = (x, y) => data[(y * size + x) * 4] + data[(y * size + x) * 4 + 1] + data[(y * size + x) * 4 + 2];
  const centre = at(size / 2, size / 2);
  for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) assert.ok(at(x, y) * 3 < centre);
  assert.ok(at(size / 4, size / 2) < centre && at(size / 4, size / 2) > at(0, size / 2), 'the fall-off is gradual');
  assert.equal(texture.colorSpace, THREE.SRGBColorSpace);
  assert.ok(data.every((value, index) => index % 4 !== 3 || value === 255));
});

test('the floor has no edge and the stage is never part of the object', () => {
  const stage = studioStage(metrics), floor = stage.getObjectByName('BonzAI_LookdevFloor'), { reach, solid } = stageReach(metrics);
  const position = floor.geometry.attributes.position, colour = floor.geometry.attributes.color;
  assert.equal(colour.itemSize, 4);
  let rim = 1, under = 0;
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getY(i));
    if (r > reach * .999) rim = Math.min(rim, 1 - colour.getW(i)); else if (r <= solid) under = Math.max(under, 1 - colour.getW(i));
  }
  assert.ok(rim > 1 - 1e-6, 'the floor is gone by its rim'); assert.ok(under < 1e-6, 'and whole under the object');
  assert.ok(solid > metrics.maxDim / 2 && reach > metrics.maxDim * 3);
  assert.ok(floor.receiveShadow && floor.material.transparent && floor.material.vertexColors);
  stage.traverse(node => assert.equal(node.userData.excludeFromBBox, true));
  assert.doesNotThrow(() => JSON.stringify(stage.userData));
  assert.deepEqual(stage.studioOnly, [floor]); assert.equal(Object.keys(stage).includes('studioOnly'), false);
  assert.equal(stage.getObjectByName('BonzAI_FloorMirror'), undefined, 'the lower tiers draw the object once');
  // The contact shadow follows the footprint and stays outdoors too.
  const contact = stage.getObjectByName('BonzAI_ContactShadow');
  assert.ok(contact.scale.x > contact.scale.y && !stage.studioOnly.includes(contact));
  assert.doesNotThrow(() => disposeStage(stage));
});

test('the mirror image shows the object alone, softened and fading', () => {
  const stage = studioStage(metrics, { mirror: true, resolution: 256 }), image = stage.getObjectByName('BonzAI_FloorMirror');
  assert.ok(image.isReflector && stage.studioOnly.includes(image));
  assert.equal(image.material.blending, THREE.AdditiveBlending); assert.equal(image.material.depthWrite, false);
  assert.ok(image.material.uniforms.uMirror.value.x < .3, 'a satin floor, not a mirror');
  assert.ok(image.getRenderTarget().texture.generateMipmaps, 'softened from its own smaller copies');
  assert.match(image.material.fragmentShader, /textureLod/); assert.match(image.material.fragmentShader, /smoothstep/);
  // While it draws, the backdrop is taken out so the floor keeps its own tone; both are put back.
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .1, 100), backdrop = new THREE.Color(0x123456), seen = [];
  scene.background = backdrop; scene.add(stage); camera.position.set(2, 2, 2); camera.lookAt(0, 0, 0); scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
  const state = { colour: new THREE.Color(0x224466), alpha: 1, target: null };
  const renderer = { autoClear: true, xr: { enabled: false }, shadowMap: { autoUpdate: true }, outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.NoToneMapping,
    state: { buffers: { depth: { setMask() {} } } }, getRenderTarget: () => state.target, setRenderTarget(target) { state.target = target; },
    getClearColor: target => target.copy(state.colour), getClearAlpha: () => state.alpha, setClearColor(colour, alpha) { state.colour.set(colour); state.alpha = alpha; },
    clear() {}, getViewport() {}, render(world) { seen.push({ background: world.background, alpha: state.alpha, hidden: !image.visible }); } };
  image.onBeforeRender(renderer, scene, camera);
  assert.deepEqual(seen, [{ background: null, alpha: 0, hidden: true }]);
  assert.equal(scene.background, backdrop); assert.equal(state.alpha, 1); assert.equal(state.colour.getHex(), 0x224466); assert.equal(image.visible, true);
  assert.doesNotThrow(() => disposeStage(stage));
});

test('the meter reads the object alone and moves the exposure only part of the way', () => {
  const frame = new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 200, 200, 200, 0, 0, 0, 0, 0]);
  assert.ok(Math.abs(meterLuminance(frame) - .5) < 1e-6, 'uncovered pixels are not the object');
  assert.equal(meterLuminance(new Uint8Array(16)), 0);
  assert.equal(studioExposure(0), STUDIO_LOOK.exposure); assert.equal(studioExposure(NaN), STUDIO_LOOK.exposure);
  assert.equal(studioExposure(STUDIO_LOOK.middle), STUDIO_LOOK.exposure);
  const ebony = .03, oak = .12, ivory = .5;
  assert.ok(studioExposure(ebony) > studioExposure(oak) && studioExposure(oak) > STUDIO_LOOK.exposure && STUDIO_LOOK.exposure > studioExposure(ivory));
  assert.ok(studioExposure(ebony) * ebony < studioExposure(ivory) * ivory, 'a dark thing still ends up darker than a pale one');
  assert.ok(studioExposure(1e-6) <= STUDIO_LOOK.exposure * 1.25 && studioExposure(1) >= STUDIO_LOOK.exposure * .75, 'and never far from the usual setting');
});

test('the stage keeps its tone when the exposure moves for the object', () => {
  const stage = studioStage(metrics), floor = stage.getObjectByName('BonzAI_LookdevFloor'), before = floor.material.color.clone(), room = floor.material.envMapIntensity;
  steadyStage(stage, 1.25);
  assert.ok(Math.abs(floor.material.color.g * 1.25 - before.g) < 1e-6); assert.ok(Math.abs(floor.material.envMapIntensity * 1.25 - room) < 1e-6);
  steadyStage(stage, 1); assert.ok(Math.abs(floor.material.color.g - before.g) < 1e-6, 'not compounded from one object to the next');
  assert.doesNotThrow(() => steadyStage(null, 1));
});
