// What is too small to see is not drawn (gen3d/detail.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DETAIL_BACK, DETAIL_PIXELS, createDetail, detailShown, detailUnits, screenSize } from '../src/components/gen3d/detail.js';
import { architect } from '../src/components/gen3d/architecture.js';
import { lampMaker } from '../src/components/gen3d/lamps.js';

const lit = (options = {}) => new THREE.MeshStandardMaterial({ color: 0x808080, ...options });
const box = (name, size, x, y, z, material = lit()) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material); mesh.name = name; mesh.position.set(x, y, z); return mesh; };
const cameraAt = (x, y, z) => { const camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 4000); camera.position.set(x, y, z); camera.updateMatrixWorld(true); return camera; };
const drawn = mesh => mesh.layers.test(new THREE.Layers());

test('how tall a thing is on the screen follows its size, its distance and the lens', () => {
  const camera = new THREE.PerspectiveCamera(50, 1, .1, 1000);
  // A ball a metre across, ten metres off, in a picture 900 pixels tall.
  const near = screenSize(camera, .5, 10, 900);
  assert.ok(Math.abs(near - .5 / (10 * Math.tan(25 * Math.PI / 180)) * 900) < 1e-9);
  assert.ok(Math.abs(screenSize(camera, .5, 100, 900) - near / 10) < 1e-9, 'ten times further is ten times smaller');
  assert.ok(Math.abs(screenSize(camera, .5, 10, 450) - near / 2) < 1e-9, 'a window half as tall shows it half as tall');
  camera.zoom = 2;
  assert.ok(Math.abs(screenSize(camera, .5, 10, 900) - near * 2) < 1e-9, 'a longer lens shows it larger');
  assert.equal(screenSize(camera, 5, 3, 900), Infinity, 'from inside it, it fills the picture');
  // A plan view has no distance: only the height of what it shows.
  const plan = new THREE.OrthographicCamera(-50, 50, 25, -25, .1, 1000);
  assert.equal(screenSize(plan, .5, 400, 900), 18);
});

test('a thing on the threshold does not flicker', () => {
  const small = DETAIL_PIXELS.high;
  assert.equal(detailShown(true, small + .1, small), true);
  assert.equal(detailShown(true, small - .1, small), false);
  // Once left out it has to be clearly bigger before it is drawn again: a camera breathing at the threshold shows nothing changing.
  assert.equal(detailShown(false, small + .1, small), false);
  assert.equal(detailShown(false, small * DETAIL_BACK + .1, small), true);
  assert.ok(DETAIL_PIXELS.low > DETAIL_PIXELS.medium && DETAIL_PIXELS.medium > DETAIL_PIXELS.high && DETAIL_PIXELS.high > DETAIL_PIXELS.ultra, 'a slower machine gives up more');
});

test('small things far away are left out, come back near, and big things are never touched', () => {
  const root = new THREE.Group(), bottle = box('bottle', .2, 0, .1, 0), crate = box('crate', 1, 3, .5, 0), house = box('house', 5, 20, 2.5, 0), hall = box('hall', 40, 80, 20, 0);
  root.add(bottle, crate, house, hall);
  const detail = createDetail();
  assert.equal(detail.survey(root), 3, 'the hall is too big to ever be a few pixels where it matters');
  // From across the valley: the bottle and the crate are specks, the house is not.
  detail.update(cameraAt(0, 2, 900), 900, { all: true });
  assert.deepEqual([bottle, crate, house, hall].map(drawn), [false, false, true, true]);
  assert.equal(detail.hidden, 2);
  assert.equal(bottle.visible, true, 'what a game shows and hides is not what was used');
  // Walking up to them.
  detail.update(cameraAt(0, 2, 150), 900, { all: true });
  assert.deepEqual([bottle, crate].map(drawn), [false, true]);
  detail.update(cameraAt(0, 2, 6), 900, { all: true });
  assert.deepEqual([bottle, crate].map(drawn), [true, true]);
  assert.equal(detail.hidden, 0);
  // A lower quality gives up more of them.
  detail.small = DETAIL_PIXELS.low;
  detail.update(cameraAt(0, 2, 500), 900, { all: true });
  const low = drawn(crate);
  detail.small = DETAIL_PIXELS.ultra; detail.restore();
  detail.update(cameraAt(0, 2, 500), 900, { all: true });
  assert.deepEqual([low, drawn(crate)], [false, true]);
});

test('each frame measures a share of the scene, and a picture from a new place measures all of it', () => {
  const root = new THREE.Group(), specks = Array.from({ length: 60 }, (_, i) => box(`speck_${i}`, .1, i, 0, 0));
  root.add(...specks);
  const detail = createDetail({ share: 6 }), far = cameraAt(0, 0, 2000);
  detail.survey(root);
  assert.equal(detail.update(far, 900), 10);
  for (let frame = 0; frame < 5; frame++) detail.update(far, 900);
  assert.equal(detail.hidden, 60, 'six frames go round the whole scene');
  assert.equal(detail.update(cameraAt(30, 0, 3), 900, { all: true }), 0, 'a thumbnail taken up close misses nothing');
});

test('what glows is always drawn, and a made window or lamp goes and comes as one thing', () => {
  const root = new THREE.Group();
  const ember = box('ember', .1, 0, 0, 0, lit({ emissive: 0xff5010, emissiveIntensity: 3 }));
  const window = architect().window({ width: 1, height: 1.3 }); window.position.set(5, 2, 0);
  const lamp = lampMaker().lamp({ kind: 'street' }); lamp.position.set(-5, 0, 0);
  const dark = lampMaker().lamp({ kind: 'bollard', on: false }); dark.position.set(-8, 0, 0);
  root.add(ember, window, lamp, dark);
  const units = detailUnits(root);
  // The window is one thing, though it is a frame and a pane; so is the bollard that is switched off.
  assert.deepEqual(units.map(unit => unit.object.name).sort(), ['bollard_lamp', 'window']);
  assert.equal(units.find(unit => unit.object === window).parts.length, 2);
  const detail = createDetail(); detail.survey(root);
  detail.update(cameraAt(0, 2, 3000), 900, { all: true });
  assert.equal(drawn(ember), true, 'a light a mile off is still a point of light');
  lamp.traverse(part => { if (part.isMesh) assert.equal(drawn(part), true, 'a lit lamp lost its post or its lens'); });
  window.traverse(part => { if (part.isMesh) assert.equal(drawn(part), false); });
  // Whatever says it must stay, stays; whatever was already taken off the camera's layer is not put back on it.
  const kept = box('kept', .1, 0, 0, 5); kept.userData.detail = false;
  const retired = box('retired', .1, 0, 0, 7); retired.layers.disableAll();
  root.add(kept, retired);
  detail.survey(root);
  detail.update(cameraAt(0, 2, 3000), 900, { all: true });
  detail.restore();
  assert.equal(drawn(kept), true); assert.equal(drawn(retired), false);
});

test('a thing a game moves about is measured where it now is', () => {
  const root = new THREE.Group(), cart = box('cart', .6, 0, .3, -800);
  root.add(cart);
  const detail = createDetail(), camera = cameraAt(0, 2, 0);
  detail.survey(root);
  detail.update(camera, 900, { all: true });
  assert.equal(drawn(cart), false);
  cart.position.z = -4; cart.updateMatrixWorld(true);
  detail.update(camera, 900, { all: true });
  assert.equal(drawn(cart), true);
});

test('a scene that has changed is surveyed again, and one put away is given back whole', () => {
  const root = new THREE.Group(), a = box('a', .1, 0, 0, 0);
  root.add(a);
  const detail = createDetail(); detail.survey(root);
  assert.equal(detail.stale(root), false);
  root.add(box('b', .1, 1, 0, 0));
  assert.equal(detail.stale(root), true, 'a set piece that arrived later is not yet watched');
  assert.equal(detail.stale(new THREE.Group()), true);
  detail.update(cameraAt(0, 0, 3000), 900, { all: true });
  assert.equal(drawn(a), false);
  detail.clear();
  assert.equal(drawn(a), true, 'a scene left with parts of it switched off would be exported and edited without them');
  assert.equal(detail.count, 0);
});
