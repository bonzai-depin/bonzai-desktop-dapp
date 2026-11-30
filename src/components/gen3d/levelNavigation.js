import * as THREE from 'three';

// Exploring a level on foot, with the controls of a first-person game: the
// mouse turns the head once the scene has been clicked (the pointer is held
// until Esc), W A S D or the arrows walk, Shift runs, Space jumps and C
// crouches. The walker stands at eye height on whatever is under its feet,
// climbs steps, falls from ledges, is stopped by walls and by deep water, and
// never leaves the ground there is.
//
// What the ground is comes from a `terrain` (walkSurface.js). Without one, or
// where a level has no ground to stand on, it is the free camera it used to
// be: the same keys fly, and Q and E sink and rise. Playable games keep their
// own input and camera; this is never on while one runs.

export const WALK = Object.freeze({
  eye: 1.7,        // metres from the feet to the eyes
  crouch: 1.0,     // the same, crouching
  radius: .3,      // how close the body comes to a wall
  step: .5,        // the highest thing walked onto without a jump
  drop: .35,       // the deepest thing walked down without falling
  gravity: 20,     // m/s², a little heavier than the world so a jump is not a float
  jump: 1.0,       // metres a jump lifts the feet
  run: 1.8,        // times walking speed with Shift
  wade: 1.0,       // metres of water walked into
});

const MOVES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'KeyC', 'Space', 'ShiftLeft', 'ShiftRight']);
const UP = new THREE.Vector3(0, 1, 0);
// How far apart, in metres, a step is looked over for what bars it: thinner than the thinnest rail built.
const REACH = .03;
// Where the front of the body is looked under: straight ahead and to either side of it, as [cosine, sine].
const FRONT = [[1, 0], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2]];

export function createLevelNavigation({ camera, element, orbit, events = window, onState = () => {} }) {
  const keys = new Set(), forward = new THREE.Vector3(), right = new THREE.Vector3(), motion = new THREE.Vector3();
  const rotation = new THREE.Euler(0, 0, 0, 'YXZ'), feet = new THREE.Vector3(), probe = new THREE.Vector3(), slide = new THREE.Vector3();
  const page = element.ownerDocument;
  let enabled = false, dragging = false, pointer = null, speed = 8;
  let terrain = null, walking = false, grounded = true, vy = 0, eye = WALK.eye, lift = 0, checked = 0, left = null;

  const locked = () => !!page && page.pointerLockElement === element;
  const focused = () => page?.activeElement === element;
  const report = () => onState({ locked: locked(), walking });
  const endDrag = () => { dragging = false; if (pointer !== null && element.hasPointerCapture?.(pointer)) element.releasePointerCapture(pointer); pointer = null; };
  const release = () => { if (locked()) page.exitPointerLock?.(); };
  const clear = () => { keys.clear(); endDrag(); };
  const blur = () => { clear(); release(); };

  function down(event) { if (!enabled || !focused() || !MOVES.has(event.code)) return; event.preventDefault(); keys.add(event.code); }
  function up(event) { keys.delete(event.code); }
  function start(event) {
    if (!enabled || ![0, 2].includes(event.button)) return;
    event.preventDefault(); element.focus({ preventScroll: true });
    // The mouse is taken for looking around, as a game takes it. Where that is refused, a drag still turns the head.
    if (!locked() && element.requestPointerLock) { try { element.requestPointerLock()?.catch?.(() => {}); } catch { /* a drag still looks */ } }
    // A browser that is already granting the lock refuses the capture; the lock then does the looking.
    if (!locked()) { dragging = true; pointer = event.pointerId; try { element.setPointerCapture?.(pointer); } catch { pointer = null; } }
  }
  function look(event) {
    if (!enabled || !(dragging || locked())) return;
    const turn = locked() ? .0022 : .003;
    rotation.setFromQuaternion(camera.quaternion, 'YXZ');
    rotation.y -= (event.movementX || 0) * turn;
    rotation.x = THREE.MathUtils.clamp(rotation.x - (event.movementY || 0) * turn, -Math.PI / 2 + .02, Math.PI / 2 - .02);
    rotation.z = 0;
    camera.quaternion.setFromEuler(rotation);
  }
  function lockChanged() { if (locked()) endDrag(); else keys.clear(); report(); }
  function context(event) { if (enabled) event.preventDefault(); }

  element.tabIndex = 0;
  element.addEventListener('pointerdown', start); element.addEventListener('pointermove', look); element.addEventListener('pointerup', endDrag);
  element.addEventListener('pointercancel', endDrag); element.addEventListener('blur', blur); element.addEventListener('contextmenu', context);
  events.addEventListener('keydown', down); events.addEventListener('keyup', up); events.addEventListener('blur', clear);
  page?.addEventListener?.('pointerlockchange', lockChanged);

  // Where someone can stand at (x, z), coming from feet at `from`: the ground's height, or null where there is
  // none within a step or the water over it is too deep to walk in.
  const standing = (x, z, from) => {
    const ground = terrain.floor(x, z, from + WALK.step);
    return ground === null || terrain.depth(x, z, ground) > WALK.wade ? null : ground;
  };
  // The ground under a point given at any height: the surface at or below it, else the highest one there.
  const settle = point => {
    if (!point || ![point.x, point.z].every(Number.isFinite)) return null;
    let ground = Number.isFinite(point.y) ? terrain.floor(point.x, point.z, point.y + .5) : null;
    if (ground === null) ground = terrain.floor(point.x, point.z, terrain.top + 1);
    return ground === null || terrain.depth(point.x, point.z, ground) > WALK.wade ? null : ground;
  };
  // Shortens a step to what the body can make, and lets the rest of it run along what stopped it.
  function clearOf(step, heights) {
    for (let pass = 0; pass < 2; pass++) {
      const length = step.length();
      if (length < 1e-7) return step.set(0, 0, 0);
      motion.copy(step).divideScalar(length);
      let nearest = null;
      for (const height of heights) {
        const found = terrain.hit(probe.set(feet.x, feet.y + height, feet.z), motion, length + WALK.radius);
        if (found && (!nearest || found.distance < nearest.distance)) nearest = found;
      }
      if (!nearest) return step;
      const free = Math.max(0, nearest.distance - WALK.radius);
      slide.copy(nearest.normal).setY(0);
      if (pass || slide.lengthSq() < 1e-6) return step.copy(motion).multiplyScalar(free);
      slide.normalize();
      // Up to the wall, then along it.
      const rest = step.clone().multiplyScalar(1 - free / length);
      rest.addScaledVector(slide, -rest.dot(slide));
      step.copy(motion).multiplyScalar(free).add(rest);
    }
    return step;
  }
  // The rays above are three heights of a body that is all of them. What lies between two of them (a rail, a
  // table top, the back of a chair, a counter) is found from over it instead: wherever the front of the body
  // would be, every few centimetres of the step, anything that stands higher than a knee under the head. Each
  // height found is one more the body is tried at, so such a thing stops a walk and is slid along as a wall is.
  function bars(step, height) {
    const found = [], length = step.length();
    if (length < 1e-7) return found;
    motion.copy(step).divideScalar(length);
    const head = feet.y + height - .1, knee = feet.y + WALK.step + .05, parts = Math.max(1, Math.ceil(length / REACH));
    for (const [c, s] of FRONT) {
      const dx = motion.x * c - motion.z * s, dz = motion.z * c + motion.x * s;
      for (let i = 1; i <= parts; i++) {
        const along = WALK.radius + length * i / parts, over = terrain.floor(feet.x + dx * along, feet.z + dz * along, head, knee);
        if (over === null) continue;
        // Just under its top, where even a thin thing has a side.
        const at = over - feet.y - .02;
        if (!found.some(other => Math.abs(other - at) < .04)) found.push(at);
        break;
      }
    }
    return found;
  }
  // What has no side at all to meet, a sheet laid flat, still is not walked through: the step ends before it.
  function underHead(step, height) {
    const length = step.length();
    if (length < 1e-7) return step;
    motion.copy(step).divideScalar(length);
    const head = feet.y + height - .1, knee = feet.y + WALK.step + .05, parts = Math.max(1, Math.ceil(length / REACH));
    for (let i = 1; i <= parts; i++) {
      const along = WALK.radius + length * i / parts;
      if (terrain.floor(feet.x + motion.x * along, feet.z + motion.z * along, head, knee) !== null) return step.copy(motion).multiplyScalar(length * (i - 1) / parts);
    }
    return step;
  }
  // Nothing is stood closer to than the body is wide, however obliquely it was come at: a wall brushed along
  // would otherwise end up inside the lens.
  function keepOff(height) {
    for (let k = 0; k < 8; k++) {
      motion.set(Math.cos(k * Math.PI / 4), 0, Math.sin(k * Math.PI / 4));
      const found = terrain.hit(probe.set(feet.x, feet.y + height, feet.z), motion, WALK.radius);
      if (!found) continue;
      const x = feet.x - motion.x * (WALK.radius - found.distance), z = feet.z - motion.z * (WALK.radius - found.distance);
      if (standing(x, z, feet.y) !== null) { feet.x = x; feet.z = z; }
    }
  }
  const place = () => camera.position.set(feet.x, feet.y + eye + lift, feet.z);

  function walk(dt) {
    if (terrain.refresh && (checked += dt) > 2) { checked = 0; terrain.refresh(); }
    const active = focused(), crouching = active && keys.has('KeyC');
    rotation.setFromQuaternion(camera.quaternion, 'YXZ');
    forward.set(-Math.sin(rotation.y), 0, -Math.cos(rotation.y)); right.set(-forward.z, 0, forward.x);
    const step = new THREE.Vector3();
    if (active) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) step.add(forward);
      if (keys.has('KeyS') || keys.has('ArrowDown')) step.sub(forward);
      if (keys.has('KeyD') || keys.has('ArrowRight')) step.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) step.sub(right);
    }
    const height = crouching ? WALK.crouch : WALK.eye;
    if (step.lengthSq() > 0) {
      const pace = speed * (crouching ? .5 : keys.has('ShiftLeft') || keys.has('ShiftRight') ? WALK.run : 1);
      step.normalize().multiplyScalar(pace * dt);
      const low = bars(step, height);
      clearOf(step, [WALK.step + .05, height * .7, height - .1, ...low]);
      if (low.length) underHead(step, height);
      // Onto ground only: a step that leaves it is tried along each axis, so an edge is walked along and not stuck to.
      let ground = standing(feet.x + step.x, feet.z + step.z, feet.y);
      if (ground === null && step.x && step.z) {
        if ((ground = standing(feet.x + step.x, feet.z, feet.y)) !== null) step.z = 0;
        else if ((ground = standing(feet.x, feet.z + step.z, feet.y)) !== null) step.x = 0;
      }
      if (ground !== null) { feet.x += step.x; feet.z += step.z; }
      keepOff(height * .6);
      for (const at of low) keepOff(at);
    }
    const ground = terrain.floor(feet.x, feet.z, feet.y + WALK.step);
    if (grounded && active && keys.has('Space') && !crouching) { vy = Math.sqrt(2 * WALK.gravity * WALK.jump); grounded = false; }
    if (grounded) {
      if (ground !== null) {
        if (ground < feet.y - WALK.drop) { grounded = false; vy = 0; }
        // A step or a kerb moves the feet at once and the eyes over a moment.
        else { lift += feet.y - ground; feet.y = ground; }
      }
    } else {
      // The rise of a frame is the mean of the speed it began and ended with: a jump is then as high in twenty
      // frames a second as in a hundred.
      const rising = vy;
      vy -= WALK.gravity * dt;
      // A head that meets a ceiling stops rising.
      if (rising > 0 && terrain.hit(probe.set(feet.x, feet.y + eye, feet.z), UP, rising * dt + .2)) vy = 0;
      feet.y += (vy === 0 ? 0 : (rising + vy) / 2) * dt;
      if (ground !== null && feet.y <= ground) { feet.y = ground; vy = 0; grounded = true; }
    }
    eye += (height - eye) * Math.min(1, dt * 12);
    lift *= Math.exp(-dt * 14);
    if (Math.abs(lift) < 1e-4) lift = 0;
    place();
  }

  function fly(dt) {
    if (!focused() || !keys.size) return;
    camera.getWorldDirection(forward); right.crossVectors(forward, camera.up).normalize(); motion.set(0, 0, 0);
    if (keys.has('KeyW') || keys.has('ArrowUp')) motion.add(forward);
    if (keys.has('KeyS') || keys.has('ArrowDown')) motion.sub(forward);
    if (keys.has('KeyD') || keys.has('ArrowRight')) motion.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) motion.sub(right);
    if (keys.has('KeyE') || keys.has('Space')) motion.y += 1;
    if (keys.has('KeyQ') || keys.has('KeyC')) motion.y -= 1;
    motion.normalize().multiplyScalar(dt * speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1));
    camera.position.add(motion);
  }

  // Puts the walker on the ground: where it stood last if the view was not moved since, else at `start` (the
  // level's entry, given at eye height), else under what the orbiting view was centred on.
  function arrive(start) {
    walking = false;
    if (!terrain) return;
    terrain.refresh?.(); checked = 0;
    const resumed = left && orbit.target.distanceTo(left.target) < 1e-4 && camera.position.distanceTo(left.eye) < 1e-4 ? left : null;
    rotation.setFromQuaternion(camera.quaternion, 'YXZ');
    for (const [from, entry] of [[resumed?.feet, false], [start, true], [orbit.target, false], [terrain.centre, false]]) {
      const ground = from === resumed?.feet && resumed ? resumed.feet.y : settle(from);
      if (!from || ground === null) continue;
      feet.set(from.x, ground, from.z);
      if (resumed && from === resumed.feet) rotation.copy(resumed.rotation);
      else {
        // An entry looks into its level; anywhere else keeps the way the view was turned.
        if (entry && terrain.centre && Math.hypot(terrain.centre.x - from.x, terrain.centre.z - from.z) > 1) rotation.y = Math.atan2(from.x - terrain.centre.x, from.z - terrain.centre.z);
        rotation.x = 0;
      }
      rotation.z = 0; camera.quaternion.setFromEuler(rotation);
      walking = true; grounded = true; vy = 0; eye = WALK.eye; lift = 0;
      place();
      return;
    }
  }

  return {
    get enabled() { return enabled; },
    get walking() { return walking; },
    get locked() { return locked(); },
    /** What is walked on: a walk surface, or null to fly. Takes effect the next time exploring starts. */
    setTerrain(value) { if ((value || null) !== terrain) left = null; terrain = value || null; },
    setEnabled(value, { start = null } = {}) {
      const was = enabled;
      enabled = !!value; clear(); orbit.enabled = !enabled; orbit.autoRotate = false;
      if (enabled && !was) arrive(start);
      if (!enabled) {
        release();
        if (was) {
          camera.getWorldDirection(forward); orbit.target.copy(camera.position).addScaledVector(forward, Math.max(2, speed)); orbit.update();
          left = walking ? { target: orbit.target.clone(), eye: camera.position.clone(), feet: feet.clone(), rotation: new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ') } : null;
        }
        walking = false;
      }
      report();
    },
    setSpeed(value) { speed = THREE.MathUtils.clamp(Number(value) || 8, 1, 100); },
    update(dt) {
      if (!enabled) return;
      const step = Math.min(Math.max(dt, 0), .05);
      if (walking) walk(step); else fly(step);
    },
    dispose() {
      clear(); release();
      element.removeEventListener('pointerdown', start); element.removeEventListener('pointermove', look); element.removeEventListener('pointerup', endDrag);
      element.removeEventListener('pointercancel', endDrag); element.removeEventListener('blur', blur); element.removeEventListener('contextmenu', context);
      events.removeEventListener('keydown', down); events.removeEventListener('keyup', up); events.removeEventListener('blur', clear);
      page?.removeEventListener?.('pointerlockchange', lockChanged);
    },
  };
}
