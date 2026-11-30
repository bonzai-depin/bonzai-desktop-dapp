import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createLevelNavigation,WALK} from '../src/components/gen3d/levelNavigation.js';
import {createWalkSurface} from '../src/components/gen3d/walkSurface.js';
import {waterSurface} from '../src/components/gen3d/water.js';
import {buildScenePrompt,buildSceneRevision,buildSceneRepair,validateSceneBody} from '../src/components/gen3d/generationContract.js';
function key(events,type,code){const e=new Event(type,{cancelable:true});Object.defineProperty(e,'code',{value:code});events.dispatchEvent(e);return e;}
test('world-scale contracts survive generation, repair and refinement',()=>{
 for(const prompt of [buildScenePrompt({mode:'level',brief:'A 100 metre forest trail'}),buildSceneRevision({mode:'level',code:'root.add(terrain);',instruction:'Add trees'}),buildSceneRepair({mode:'level',code:'bad()',error:'bad is not defined'})]) {
  assert.doesNotMatch(prompt,/longest dimension about 1.5/);assert.match(prompt,/world dimensions/);assert.match(prompt,/Do not create a GAME session/);
 }
 assert.match(buildScenePrompt({brief:'Small statue'}),/longest dimension about 1.5/);
 assert.equal(validateSceneBody('const sign = "{{ level entrance"; root.add(new THREE.Group());').ok,true);
 assert.equal(validateSceneBody('for(let i=0;i<20;i++){ root.add(').ok,false);
});
test('exploration input is frame-rate independent, focus-scoped and released on blur/disposal',()=>{
 const events=new EventTarget(),element=new EventTarget(),camera=new THREE.PerspectiveCamera();
 element.ownerDocument={activeElement:null};element.focus=()=>element.ownerDocument.activeElement=element;
 const orbit={enabled:true,autoRotate:true,target:new THREE.Vector3(),update(){}};
 const nav=createLevelNavigation({camera,element,orbit,events});nav.setSpeed(10);nav.setEnabled(true);
 assert.equal(key(events,'keydown','KeyW').defaultPrevented,false);nav.update(.05);assert.equal(camera.position.z,0);
 element.focus();assert.equal(key(events,'keydown','KeyW').defaultPrevented,true);nav.update(.05);assert.equal(camera.position.z,-.5);
 key(events,'keydown','KeyD');const start=camera.position.clone();nav.update(.05);assert.ok(Math.abs(camera.position.distanceTo(start)-.5)<1e-6);
 events.dispatchEvent(new Event('blur'));const stopped=camera.position.clone();nav.update(.05);assert.deepEqual(camera.position,stopped);
 nav.setEnabled(false);assert.equal(orbit.enabled,true);assert.equal(orbit.autoRotate,false);
 nav.dispose();assert.equal(key(events,'keydown','KeyW').defaultPrevented,false);
});

// ── Exploring on foot ────────────────────────────────────────────────────────

const solid = (geometry, at) => { const made = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()); made.position.set(...at); return made; };
// A yard 40 m square with its top at 0: a wall to the north, a kerb to the east, a platform to the west and a flooded pit in a corner.
function yard() {
  const root = new THREE.Group(), flood = waterSurface(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2)); flood.position.set(14, -.2, 14);
  const ground = new THREE.Shape([[-20, -20], [20, -20], [20, 20], [-20, 20]].map(([x, y]) => new THREE.Vector2(x, y)));
  // Two holes in it: one over the pit, one over nothing at all. (A shape's y runs to the north once it is laid flat.)
  for (const y of [-18, 10]) ground.holes.push(new THREE.Path([[10, y], [18, y], [18, y + 8], [10, y + 8]].map(([x, z]) => new THREE.Vector2(x, z))));
  const top = new THREE.Mesh(new THREE.ShapeGeometry(ground).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial());
  root.add(top, solid(new THREE.BoxGeometry(8, 1, 8), [14, -3.5, 14]), flood,
    solid(new THREE.BoxGeometry(10, 3, .4), [0, 1.5, -5]), solid(new THREE.BoxGeometry(2, .4, 6), [6, .2, 0]),
    solid(new THREE.BoxGeometry(2, 1.2, 2), [0, .6, 8]), solid(new THREE.BoxGeometry(4, 2, 4), [-10, 1, 0]), solid(new THREE.BoxGeometry(6, .2, 6), [-10, 4.6, -12]));
  return root;
}
// A viewer's canvas, its page and its orbit controls, as far as exploring touches them.
function stage({ lock = true, target = [0, 0, 0] } = {}) {
  const events = new EventTarget(), element = new EventTarget(), page = new EventTarget(), camera = new THREE.PerspectiveCamera(), states = [];
  Object.assign(page, { activeElement: null, pointerLockElement: null, exitPointerLock() { page.pointerLockElement = null; page.dispatchEvent(new Event('pointerlockchange')); } });
  element.ownerDocument = page; element.focus = () => { page.activeElement = element; };
  if (lock) element.requestPointerLock = () => { page.pointerLockElement = element; page.dispatchEvent(new Event('pointerlockchange')); return Promise.resolve(); };
  const orbit = { enabled: true, autoRotate: false, target: new THREE.Vector3(...target), update() {} };
  const nav = createLevelNavigation({ camera, element, orbit, events, onState: state => states.push(state) });
  const pointer = (type, extra = {}) => { const event = new Event(type, { cancelable: true }); for (const [name, value] of Object.entries({ button: 0, pointerId: 1, movementX: 0, movementY: 0, ...extra })) Object.defineProperty(event, name, { value }); element.dispatchEvent(event); return event; };
  const frames = (seconds, each) => { for (let i = 0; i < Math.round(seconds * 60); i++) { nav.update(1 / 60); each?.(); } };
  const hold = (...codes) => codes.forEach(code => key(events, 'keydown', code)), let_go = (...codes) => codes.forEach(code => key(events, 'keyup', code));
  return { events, element, page, camera, orbit, nav, states, pointer, frames, hold, let_go };
}
const about = (actual, expected, slack, message) => assert.ok(Math.abs(actual - expected) <= slack, `${message}: ${actual.toFixed(3)} for ${expected}`);

test('exploring starts on the ground at eye height, and walks at a pace however the head is tilted', () => {
  const { nav, camera, element, frames, hold, let_go } = stage();
  nav.setTerrain(createWalkSurface(yard())); nav.setSpeed(5); nav.setEnabled(true);
  assert.ok(nav.walking);
  assert.deepEqual(camera.position.toArray(), [0, WALK.eye, 0], 'standing where the view was centred, not hanging over it');
  element.focus();
  // Looking at one's feet does not dig into the ground, and looking up does not take off.
  camera.rotation.set(-1.2, 0, 0, 'YXZ');
  hold('KeyS'); frames(1); let_go('KeyS');
  about(camera.position.y, WALK.eye, 1e-6, 'eyes stay at eye height');
  about(camera.position.z, 5, 1e-3, 'five metres back in a second at 5 m/s');
  camera.rotation.set(1.2, Math.PI, 0, 'YXZ');
  hold('KeyS'); frames(1); let_go('KeyS');
  about(camera.position.z, 0, 1e-3, 'and five metres the other way, looking at the sky');
  about(camera.position.y, WALK.eye, 1e-6, 'on the level');
  camera.rotation.set(0, Math.PI, 0, 'YXZ');
  // Shift runs, C crouches and slows.
  const from = camera.position.z; hold('KeyW', 'ShiftLeft'); frames(.5); let_go('KeyW', 'ShiftLeft');
  about(camera.position.z - from, 2.5 * WALK.run, 1e-3, 'running');
  camera.rotation.set(0, 0, 0, 'YXZ');
  const back = camera.position.z; hold('KeyC', 'KeyW'); frames(1); let_go('KeyW');
  about(back - camera.position.z, 2.5, 1e-3, 'crouched, at half the pace');
  about(camera.position.y, WALK.crouch, .01, 'with the eyes lowered');
  let_go('KeyC'); frames(1); about(camera.position.y, WALK.eye, .01, 'and back up');
  // Sidestepping is square to the way one faces.
  const side = camera.position.clone(); hold('KeyD'); frames(.5); let_go('KeyD');
  about(camera.position.x - side.x, 2.5, 1e-3, 'to the right'); about(camera.position.z, side.z, 1e-6, 'and not forward');
});

test('a jump rises about a metre and comes back down; a ceiling stops it', () => {
  const { nav, camera, element, frames, hold, let_go } = stage();
  nav.setTerrain(createWalkSurface(yard())); nav.setEnabled(true); element.focus();
  let peak = 0; hold('Space'); frames(.1, () => { peak = Math.max(peak, camera.position.y); }); let_go('Space');
  frames(1.2, () => { peak = Math.max(peak, camera.position.y); });
  about(peak - WALK.eye, WALK.jump, .12, 'the height of a jump');
  about(camera.position.y, WALK.eye, 1e-6, 'landed');
  // Under a roof 2.5 m up the head does not go through.
  const low = stage({ target: [0, 0, -12] }), root = yard(); root.add(solid(new THREE.BoxGeometry(6, .2, 6), [0, 2.4, -12]));
  low.nav.setTerrain(createWalkSurface(root)); low.nav.setEnabled(true); low.element.focus();
  let top = 0; low.hold('Space'); low.frames(1, () => { top = Math.max(top, low.camera.position.y); });
  assert.ok(top < 2.3, `eyes reached ${top.toFixed(2)} m under a ceiling at 2.3 m`);
});

test('steps are climbed, walls stop and are slid along, and a ledge is fallen from', () => {
  const east = stage(); east.nav.setTerrain(createWalkSurface(yard())); east.nav.setSpeed(4); east.nav.setEnabled(true); east.element.focus();
  east.camera.rotation.set(0, -Math.PI / 2, 0, 'YXZ');
  // A kerb 40 cm high is walked onto and off again without a jump.
  let highest = 0; east.hold('KeyW'); east.frames(1.5, () => { highest = Math.max(highest, east.camera.position.y); });
  about(east.camera.position.x, 6, .05, 'on the kerb'); about(east.camera.position.y, WALK.eye + .4, .02, 'forty centimetres up');
  east.frames(1); east.let_go('KeyW'); east.frames(.5);
  assert.ok(east.camera.position.x > 9.5, 'and over it'); about(east.camera.position.y, WALK.eye, .02, 'back on the ground');
  assert.ok(highest < WALK.eye + .45, 'the eyes rise with the step, they do not jump');

  // A wall is not walked through: the body stops a hand's breadth off it.
  const north = stage(); north.nav.setTerrain(createWalkSurface(yard())); north.nav.setSpeed(4); north.nav.setEnabled(true); north.element.focus();
  north.hold('KeyW'); north.frames(3);
  about(north.camera.position.z, -4.8 + WALK.radius, .02, 'stopped at the wall');
  // Pressed against it at an angle, one slides along.
  north.camera.rotation.set(0, -Math.PI / 4, 0, 'YXZ'); const x = north.camera.position.x;
  north.frames(1); north.let_go('KeyW');
  assert.ok(north.camera.position.x > x + 1.5, `slid ${(north.camera.position.x - x).toFixed(2)} m along the wall`);
  assert.ok(north.camera.position.z > -4.8 + WALK.radius - .02, 'and not into it');

  // A block 1.2 m high is too high to step onto, and is jumped onto.
  const south = stage({ target: [0, 0, 5] }); south.nav.setTerrain(createWalkSurface(yard())); south.nav.setSpeed(4); south.nav.setEnabled(true); south.element.focus();
  south.camera.rotation.set(0, Math.PI, 0, 'YXZ');
  south.hold('KeyW'); south.frames(1.5);
  about(south.camera.position.y, WALK.eye, .02, 'not climbed'); assert.ok(south.camera.position.z < 7 - WALK.radius + .02, 'stopped by it');
  south.hold('Space'); south.frames(.25); south.let_go('Space'); south.frames(1.2); south.let_go('KeyW');
  assert.ok(south.camera.position.y > WALK.eye - .02, 'never below the ground');

  // Walking off a platform is a fall, not a slide down air or a snap to the ground.
  const west = stage({ target: [-10, 2.2, 0] }); west.nav.setTerrain(createWalkSurface(yard())); west.nav.setSpeed(4); west.nav.setEnabled(true); west.element.focus();
  about(west.camera.position.y, 2 + WALK.eye, 1e-6, 'standing on the platform under the view');
  west.camera.rotation.set(0, -Math.PI / 2, 0, 'YXZ');
  const heights = []; west.hold('KeyW'); west.frames(1.4, () => heights.push(west.camera.position.y)); west.let_go('KeyW');
  about(west.camera.position.y, WALK.eye, .02, 'down on the ground');
  const falling = heights.filter(y => y < 2 + WALK.eye - .05 && y > WALK.eye + .05);
  assert.ok(falling.length >= 8, `the fall took ${falling.length} frames`);
  assert.ok(falling.every((y, i) => !i || y < falling[i - 1]), 'downwards all the way');
});

test('the walker stays on the ground there is: not off the edge of the world, not into deep water', () => {
  const { nav, camera, element, frames, hold, let_go } = stage({ target: [0, 0, 4] });
  nav.setTerrain(createWalkSurface(yard())); nav.setSpeed(10); nav.setEnabled(true); element.focus();
  camera.rotation.set(0, Math.PI / 2, 0, 'YXZ'); hold('KeyW'); frames(4); let_go('KeyW');
  assert.ok(camera.position.x >= -20 && camera.position.x < -19.5, `stopped at the edge: ${camera.position.x.toFixed(2)}`);
  about(camera.position.y, WALK.eye, 1e-6, 'and did not fall off it');
  // Along an edge one can still walk.
  camera.rotation.set(0, Math.PI / 4, 0, 'YXZ'); const z = camera.position.z; hold('KeyW'); frames(1); let_go('KeyW');
  assert.ok(camera.position.z < z - 3, 'moved along it');

  // A pit under three metres of water is not walked into; a hole with no floor is not either.
  const wet = stage({ target: [8, 0, 14] }); wet.nav.setTerrain(createWalkSurface(yard())); wet.nav.setSpeed(4); wet.nav.setEnabled(true); wet.element.focus();
  wet.camera.rotation.set(0, -Math.PI / 2, 0, 'YXZ'); wet.hold('KeyW'); wet.frames(3); wet.let_go('KeyW');
  assert.ok(wet.camera.position.x <= 10 + 1e-6, `kept out of the water: ${wet.camera.position.x.toFixed(2)}`);
  const hole = stage({ target: [8, 0, -14] }); hole.nav.setTerrain(createWalkSurface(yard())); hole.nav.setSpeed(4); hole.nav.setEnabled(true); hole.element.focus();
  hole.camera.rotation.set(0, -Math.PI / 2, 0, 'YXZ'); hole.hold('KeyW'); hole.frames(3); hole.let_go('KeyW');
  assert.ok(hole.camera.position.x <= 10 + 1e-6, 'kept out of the hole');
});

test('a click takes the mouse for looking around, as a game does, and Esc gives it back', () => {
  const { nav, camera, element, page, states, pointer, frames, hold } = stage();
  nav.setTerrain(createWalkSurface(yard())); nav.setEnabled(true);
  assert.deepEqual(states.at(-1), { locked: false, walking: true });
  // Before the click the mouse belongs to the page.
  pointer('pointermove', { movementX: 200 });
  assert.equal(camera.rotation.y, 0);
  assert.equal(pointer('pointerdown').defaultPrevented, true);
  assert.equal(page.pointerLockElement, element); assert.equal(page.activeElement, element);
  assert.deepEqual(states.at(-1), { locked: true, walking: true });
  // Now it turns the head with no button held: right is right, up is up, and the view never rolls or flips over.
  pointer('pointermove', { movementX: 100 });
  const turned = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  assert.ok(turned.y < -.1 && Math.abs(turned.x) < 1e-9 && Math.abs(turned.z) < 1e-9);
  pointer('pointermove', { movementY: -100 });
  assert.ok(new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').x > .1, 'pushing the mouse away looks up');
  pointer('pointermove', { movementY: -5000 });
  assert.ok(new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').x < Math.PI / 2, 'straight up at most');
  // Esc (the browser's own) frees the mouse; whatever was held is let go so the walker does not run on.
  hold('KeyW'); page.exitPointerLock();
  assert.deepEqual(states.at(-1), { locked: false, walking: true });
  const stood = camera.position.clone(); frames(.5); assert.deepEqual(camera.position.toArray(), stood.toArray());
  const before = camera.quaternion.clone(); pointer('pointermove', { movementX: 100 }); assert.ok(camera.quaternion.equals(before), 'and the mouse is the page\'s again');
  // Leaving Explore gives it back too.
  pointer('pointerdown'); assert.equal(page.pointerLockElement, element);
  nav.setEnabled(false); assert.equal(page.pointerLockElement, null);
  assert.deepEqual(states.at(-1), { locked: false, walking: false });
  pointer('pointerdown'); assert.equal(page.pointerLockElement, null, 'Orbit never takes the mouse');
  nav.dispose();
});

test('where the mouse cannot be taken a drag still looks, and where nothing can be stood on the same keys fly', () => {
  const { nav, camera, element, pointer } = stage({ lock: false });
  nav.setTerrain(createWalkSurface(yard())); nav.setEnabled(true);
  pointer('pointerdown'); pointer('pointermove', { movementX: 100 });
  assert.ok(new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y < -.1);
  pointer('pointerup'); const held = camera.quaternion.clone(); pointer('pointermove', { movementX: 100 });
  assert.ok(camera.quaternion.equals(held), 'only while the button is down');

  const space = stage(), empty = new THREE.Group(); empty.add(solid(new THREE.BoxGeometry(1, 1, 1), [500, 900, 500]));
  space.camera.position.set(0, 30, 40);
  space.nav.setTerrain(createWalkSurface(new THREE.Group())); space.nav.setSpeed(10); space.nav.setEnabled(true); space.element.focus();
  assert.equal(space.nav.walking, false);
  assert.deepEqual(space.states.at(-1), { locked: false, walking: false });
  assert.deepEqual(space.camera.position.toArray(), [0, 30, 40], 'the view stays where it was');
  space.hold('KeyE'); space.frames(1); about(space.camera.position.y, 40, 1e-3, 'E rises');
});

test('a walk starts at the level\'s entry looking into it, and is picked up where it was left', () => {
  const { nav, camera, orbit, element, frames, hold, let_go } = stage({ target: [3, 0, 3] });
  nav.setTerrain(createWalkSurface(yard())); nav.setSpeed(4);
  // An entry is given at eye height, as levels declare it.
  nav.setEnabled(true, { start: new THREE.Vector3(0, 1.7, 15) });
  about(camera.position.x, 0, 1e-6, 'at the entry'); about(camera.position.z, 15, 1e-6, 'at the entry'); about(camera.position.y, WALK.eye, 1e-6, 'on its ground');
  const facing = camera.getWorldDirection(new THREE.Vector3());
  assert.ok(facing.z < -.9 && Math.abs(facing.y) < 1e-6, 'looking level, towards the middle of the level');
  element.focus(); hold('KeyW'); frames(1); let_go('KeyW');
  const stood = camera.position.clone(), looked = camera.quaternion.clone();
  // To Orbit and straight back: the same spot, the same way round.
  nav.setEnabled(false); assert.equal(orbit.enabled, true);
  nav.setEnabled(true, { start: new THREE.Vector3(0, 1.7, 15) });
  assert.ok(camera.position.distanceTo(stood) < 1e-6 && camera.quaternion.angleTo(looked) < 1e-6);
  // After the view was moved, the walk starts under what it was centred on.
  nav.setEnabled(false); orbit.target.set(-10, 6, -12); camera.position.set(-30, 20, 0);
  nav.setEnabled(true);
  about(camera.position.x, -10, 1e-6, 'under the view'); about(camera.position.y, 4.7 + WALK.eye, 1e-4, 'on the roof the view was centred over');
});

test('what stands between knee and head is not walked through: a rail, a table top, a counter', () => {
  // A walker was stopped only by what three rays at fixed heights met, so a fence rail, a table or a balustrade
  // that lay between them was walked straight through, and a furnished room was a room of ghosts.
  const place = (...things) => { const root = yard(); root.add(...things); return createWalkSurface(root); };
  const walk = (surface, code, seconds, { speed = 4, fps = 60, from = [0, 0, 0] } = {}) => {
    const { nav, camera, element, hold, let_go } = stage({ target: from });
    nav.setTerrain(surface); nav.setSpeed(speed); nav.setEnabled(true); element.focus();
    camera.rotation.set(0, 0, 0, 'YXZ');
    hold(code); for (let i = 0; i < Math.round(seconds * fps); i++) nav.update(1 / fps); let_go(code);
    return camera.position;
  };
  // A rail a hand thick at waist height, with no post near: on a fast machine and on a slow one, walking and running.
  const rail = () => solid(new THREE.BoxGeometry(.06, .08, 8), [3, .95, 0]);
  for (const fps of [20, 60, 144]) for (const speed of [4, 7.2]) {
    const at = walk(place(rail()), 'KeyD', 2, { fps, speed });
    assert.ok(at.x < 3 - WALK.radius + .05, `the rail was walked through at ${fps} frames a second and ${speed} m/s, to ${at.x.toFixed(2)}`);
    assert.ok(at.x > 3 - WALK.radius - .25, `and is walked up to, not shied from: ${at.x.toFixed(2)}`);
  }
  // A table: a top on four thin legs, come at between the legs.
  const table = () => [solid(new THREE.BoxGeometry(1.6, .05, 3), [3, .76, 0]), ...[[-.7, -1.4], [.7, -1.4], [-.7, 1.4], [.7, 1.4]].map(([x, z]) => solid(new THREE.BoxGeometry(.06, .74, .06), [3 + x, .37, z]))];
  assert.ok(walk(place(...table()), 'KeyD', 2).x < 2.2 - WALK.radius + .05, 'the table top was walked through');
  // It is slid along, like a wall: heading into the rail at a slant still makes way along it.
  { const { nav, camera, element, frames, hold } = stage();
    nav.setTerrain(place(rail())); nav.setSpeed(4); nav.setEnabled(true); element.focus(); camera.rotation.set(0, 0, 0, 'YXZ');
    hold('KeyD', 'KeyW'); frames(1.25);
    assert.ok(camera.position.x < 3 - WALK.radius + .05, `the rail was walked through at a slant, to ${camera.position.x.toFixed(2)}`);
    assert.ok(camera.position.z < -3, `the walker stuck to the rail instead of going along it: ${camera.position.z.toFixed(2)}`); }
  // What is no higher than a step is still walked onto, and a rail overhead is walked under.
  about(walk(place(solid(new THREE.BoxGeometry(.3, .3, 8), [3, .15, 0])), 'KeyD', 1.5).x, 6, .05, 'a low beam is stepped over');
  about(walk(place(solid(new THREE.BoxGeometry(.06, .08, 8), [3, 2.1, 0])), 'KeyD', 1.5).x, 6, .05, 'a bar overhead is walked under');
  // And a jump clears a rail that a walk does not.
  { const { nav, camera, element, frames, hold } = stage();
    nav.setTerrain(place(solid(new THREE.BoxGeometry(.06, .08, 8), [1.2, .7, 0]))); nav.setSpeed(4); nav.setEnabled(true); element.focus(); camera.rotation.set(0, 0, 0, 'YXZ');
    hold('KeyD', 'Space'); frames(1.2);
    assert.ok(camera.position.x > 2, `a low rail is jumped: ${camera.position.x.toFixed(2)}`); }
});

test('a jump is as high on a slow machine as on a fast one', () => {
  // Each frame the rise was taken from the speed after gravity had already been taken off it, so the fewer the
  // frames the lower the jump: a ledge reached at 120 frames a second was out of reach at 20.
  const heights = [20, 30, 60, 144].map(fps => {
    const { nav, camera, element, hold } = stage();
    nav.setTerrain(createWalkSurface(yard())); nav.setEnabled(true); element.focus();
    hold('Space'); nav.update(1 / fps);
    let top = 0; for (let i = 0; i < fps; i++) { nav.update(1 / fps); top = Math.max(top, camera.position.y - WALK.eye); }
    return top;
  });
  for (const height of heights) about(height, WALK.jump, .03, `a jump of ${WALK.jump} m`);
  assert.ok(Math.max(...heights) - Math.min(...heights) < .03, `jumps differ with the frame rate: ${heights.map(h => h.toFixed(3)).join(', ')}`);
});

