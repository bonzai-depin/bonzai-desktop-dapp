// Rain and snow (engine/weather/RainLines.js): where a drop falls, where it stops, and what it leaves there.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FALL_SHARE, RainLines, landingShare, wrapAround } from '../src/engine/weather/RainLines.js';
import { bakeHollows, topAt } from '../src/components/gen3d/wetness.js';
import { rainNodes, splashNodes } from '../src/components/gen3d/viewerNodes.js';
import { sceneNeedsWebGL } from '../src/components/gen3d/gpu.js';

const lit = () => new THREE.MeshStandardMaterial({ color: 0x808080 });
const box = (w, h, d, x, y, z) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lit()); mesh.position.set(x, y, z); mesh.updateMatrixWorld(true); return mesh; };
const camera = (x, y, z) => { const eye = new THREE.PerspectiveCamera(60, 16 / 9, .1, 500); eye.position.set(x, y, z); return eye; };
// A yard 40 m square with a house in the middle of it: walls 3 m high under a flat roof 8 m by 6 m.
const yard = () => [box(40, .2, 40, 0, -.1, 0), box(8, .3, 6, 0, 3.15, 0)];
// What the viewer does when it first rains: looks at the scene from above, and hands that to the rain.
const surveyed = (meshes, rain) => { let seen = null; bakeHollows(meshes, [-20, -20], [40, 40], { seen: survey => { seen = survey; } }); rain?.land((x, z) => topAt(seen, x, z), null); return seen; };
const drops = rain => { const at = []; for (let i = 0; i < rain.count; i++) at.push({ x: rain.basePos.getX(i), z: rain.basePos.getZ(i), ground: rain.ground.getX(i) }); return at; };
const weather = (rain, snow = 0, windStrength = 0) => ({ rain, snow, windStrength });

test('the look from above that finds the gutters also says where a raindrop lands: on the highest thing under it', () => {
  const seen = surveyed(yard());
  assert.ok(seen, 'the rain was never handed the survey');
  assert.ok(Math.abs(topAt(seen, 12, 12)) < .01, 'on the open yard it lands on the ground');
  assert.ok(Math.abs(topAt(seen, 0, 0) - 3.3) < .01, 'over the house it lands on the roof');
  assert.equal(topAt(seen, 60, 0), null, 'beyond what was seen nobody knows');
  assert.equal(topAt(null, 0, 0), null);
});

test('it does not rain indoors: over a house every drop stops at the roof', () => {
  const rain = new RainLines({ count: 3000, tileSize: 40 });
  surveyed(yard(), rain);
  // Somebody standing in the room, eyes 1.7 m up, with no wind.
  const eye = camera(0, 1.7, 0);
  rain.update(1 / 60, 3, eye, weather(1), { height: 1080 });
  const inside = drops(rain).filter(drop => Math.abs(wrapAround(drop.x, 0, 40)) < 3.8 && Math.abs(wrapAround(drop.z, 0, 40)) < 2.8);
  assert.ok(inside.length > 20, 'no drop stood over the house to be tested');
  // The streak is drawn only while its head is above where it lands, so nothing is drawn under 3.3 m in the room.
  for (const drop of inside) assert.ok(Math.abs(drop.ground - 3.3) < .01, `a drop over the house lands at ${drop.ground} m, inside the room`);
  const outside = drops(rain).filter(drop => Math.abs(wrapAround(drop.x, 0, 40)) > 5 || Math.abs(wrapAround(drop.z, 0, 40)) > 4);
  for (const drop of outside) assert.ok(Math.abs(drop.ground) < .01, `a drop in the yard lands at ${drop.ground} m`);
});

test('a splash is where and when its streak ends, and only where a drop lands in sight', () => {
  // On the ground at one's feet the drop lands part of the way through its fall: that is when the splash is drawn.
  const feet = landingShare(0, 1.7, 40);
  assert.ok(feet > .5 && feet < .6, `the drop lands ${feet} of the way down`);
  // Head height of the streak at that moment is the ground: the streak ends where the splash begins.
  const top = 1.7 + 40 * FALL_SHARE / 2;
  assert.ok(Math.abs(top - feet * 40 * FALL_SHARE) < 1e-9);
  // Under a ceiling above the whole field no drop comes into sight, so there is no splash on the floor of a hall.
  assert.ok(landingShare(30, 1.7, 40) <= 0);
  // From a cliff, the valley floor is out of the field: the drops fall out of sight without a splash in mid-air.
  assert.ok(landingShare(-60, 1.7, 40) >= 1);
  // Where nothing was seen and there is no floor, a drop lands nowhere.
  const rain = new RainLines({ count: 50 });
  rain.update(1 / 60, 1, camera(0, 1.7, 0), weather(1), { height: 1080 });
  for (const drop of drops(rain)) assert.ok(landingShare(drop.ground, 1.7, 40) >= 1, 'a splash would hang in the void');
  // With a floor (the viewer's own ground under an object), that is where it lands.
  rain.land(null, 0);
  rain.update(1 / 60, 1, camera(0, 1.7, 0), weather(1), { height: 1080 });
  for (const drop of drops(rain)) assert.equal(drop.ground, 0);
});

test('wind carries a drop sideways, so it lands where it was blown to, not under where it started', () => {
  // A wall of roof to the east: x from 2 to 20. A storm blows towards +x.
  const rain = new RainLines({ count: 4000, tileSize: 40 });
  surveyed([box(40, .2, 40, 0, -.1, 0), box(18, .3, 40, 11, 6.15, 0)], rain);
  const eye = camera(0, 1.7, 0);
  rain.update(1 / 60, 1, eye, weather(1, 0, 3), { height: 1080 });
  const lean = rain.material.uniforms.uWindVec.value.x * rain.material.uniforms.uIncline.value;
  assert.ok(lean > .1, 'the storm did not lean the rain');
  // A drop whose column stands just west of the roof's edge is blown onto the roof before it reaches the ground.
  const blown = drops(rain).filter(drop => { const x = wrapAround(drop.x, 0, 40); return x > 1 && x < 1.9 && Math.abs(wrapAround(drop.z, 0, 40)) < 12; });
  assert.ok(blown.length > 5);
  assert.ok(blown.every(drop => Math.abs(drop.ground - 6.3) < .01), 'drops blown over the roof fell through it');
});

test('the field follows whoever walks through it, and is not drawn when the sky is dry', () => {
  for (const centre of [0, 13.7, -250.2, 9000.5]) for (const value of [-19.9, 0, 7.3, 19.9]) {
    const at = wrapAround(value, centre, 40);
    assert.ok(Math.abs(at - centre) <= 20 + 1e-9, `a drop stood ${at - centre} m from the camera`);
    assert.ok(Math.abs(((at - value) / 40) - Math.round((at - value) / 40)) < 1e-9, 'it moved by other than whole fields');
  }
  const rain = new RainLines({ count: 200 });
  rain.land(null, 0);
  rain.update(1 / 60, 1, camera(0, 2, 0), weather(0), { height: 1080 });
  assert.equal(rain.mesh.visible, false, 'six thousand drops are drawn on a dry day');
  assert.equal(rain.splashes.mesh.visible, false);
  rain.update(1 / 60, 1, camera(0, 2, 0), weather(.8), { height: 1080 });
  assert.equal(rain.mesh.visible, true);
  assert.equal(rain.splashes.mesh.visible, true);
  // Snow settles: it makes no splash.
  rain.update(1 / 60, 1, camera(0, 2, 0), weather(0, .8), { height: 1080 });
  assert.equal(rain.mesh.visible, true);
  assert.equal(rain.splashes.mesh.visible, false);
  // A slow machine draws a quarter of the drops and no splashes at all.
  rain.setQuality('low');
  rain.update(1 / 60, 1, camera(0, 2, 0), weather(1), { height: 1080 });
  assert.equal(rain.mesh.geometry.instanceCount, 50);
  assert.equal(rain.splashes.mesh.visible, false);
});

test('a streak is never thinner than a pixel and a half, and takes the light of the place', () => {
  const rain = new RainLines({ count: 10 }), eye = camera(0, 2, 0);
  const night = new THREE.Color(.05, .06, .09);
  rain.update(1 / 60, 1, eye, weather(1), { height: 1080, light: night });
  const u = rain.material.uniforms;
  // One pixel on a thing a metre away, for a 60° camera 1080 pixels high.
  assert.ok(Math.abs(u.uPixel.value - 2 * Math.tan(Math.PI / 6) / 1080) < 1e-9);
  // Ten metres away a drop 3 mm wide covers a quarter of a pixel: drawn at that width it flickers from frame to frame.
  assert.ok(u.uLineThickness.value < 1.5 * u.uPixel.value * 10, 'the test no longer shows the case it was written for');
  assert.equal(u.uColor.value.getHex(), night.getHex(), 'rain at night is drawn in daylight white');
  // The splashes are lit by the same light and run on the same clock, camera and wind as the drops.
  const s = rain.splashes.material.uniforms;
  for (const name of ['uColor', 'uTime', 'uCameraPos', 'uWindVec', 'uIncline', 'uVisibleRatio', 'uLineSpeed', 'uTileSize']) assert.equal(s[name], u[name], `${name} is the splashes' own`);
});

test('both renderers draw the rain: its nodes stand beside its GLSL, drops and splashes alike', () => {
  const rain = new RainLines({ count: 10 }), scene = new THREE.Group();
  scene.add(rain.mesh, rain.splashes.mesh);
  assert.equal(sceneNeedsWebGL(scene).length, 2, 'the test no longer shows that GLSL alone sends a scene back to WebGL');
  rainNodes(rain.material); splashNodes(rain.splashes.material);
  assert.deepEqual(sceneNeedsWebGL(scene), []);
  // The splashes are drawn from the drops themselves: nothing is respawned, and there is one set of numbers.
  for (const name of ['aSeed', 'aRandom', 'aBasePos', 'aGround']) assert.equal(rain.splashes.mesh.geometry.getAttribute(name), rain.mesh.geometry.getAttribute(name));
  // Neither is framed with the scene nor culled as the camera turns.
  for (const mesh of [rain.mesh, rain.splashes.mesh]) { assert.equal(mesh.userData.excludeFromBBox, true); assert.equal(mesh.frustumCulled, false); assert.equal(mesh.material.depthWrite, false); }
});
