import { createGameCollisions } from './gameCollision.js';
import { createGameAudio } from './gameAudio.js';
import { createWalkSurface } from './walkSurface.js';

const DEFAULT_INPUT = {
  forward: ["KeyW", "ArrowUp"],
  backward: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  action: ["KeyE", "Space"],
  jump: ["Space"],
  restart: ["KeyR"],
  pause: ["Escape"],
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const GRAVITY = 22;
// A hidden level hides its actors through the parent, not through their own flag.
const shown = (object) => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; };
// The shortest way round from one bearing to another, in radians.
const turn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
// Whoever asked their system for less motion gets none they did not cause. Node has no matchMedia.
const calm = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch { return false; } };
// Eases a vector towards a goal so that a second gives the same place however it is cut into frames, even while
// the goal moves: the goal is taken to have gone from where it was to where it is at a steady speed.
function easeTo(value, was, goal, rate, dt) {
  const span = rate * dt;
  if (!(span > 1e-9)) return value;
  const kept = Math.exp(-span), mean = (1 - kept) / span;
  return value.multiplyScalar(kept).addScaledVector(was, mean - kept).addScaledVector(goal, 1 - mean);
}

/** What an attack is where its author said nothing: seconds, metres and degrees. */
export const ATTACK_DEFAULTS = Object.freeze({ range: Object.freeze([0, 1.8]), arc: 120, windup: 0.5, active: 0.15, recover: 0.6, cooldown: 0.8, damage: 10, knockback: 0, lunge: 0, armor: false });
const measure = (value, fallback) => Number.isFinite(value) && value >= 0 ? value : fallback;

/** One entry of `behavior.attacks` with every field present. `range` is a reach or [min, max]. */
export function attackOf(attack, index = 0) {
  const given = attack && typeof attack === "object" ? attack : {}, usual = ATTACK_DEFAULTS;
  const range = Array.isArray(given.range) ? given.range : [0, given.range], min = measure(range[0], usual.range[0]);
  return {
    id: String(given.id ?? `attack-${index + 1}`),
    range: [min, Math.max(min, measure(range[1], usual.range[1]))],
    arc: clamp(measure(given.arc, usual.arc), 1, 360),
    windup: measure(given.windup, usual.windup), active: measure(given.active, usual.active), recover: measure(given.recover, usual.recover),
    cooldown: measure(given.cooldown, usual.cooldown), damage: measure(given.damage, usual.damage),
    knockback: measure(given.knockback, usual.knockback), lunge: measure(given.lunge, usual.lunge), armor: given.armor === true,
  };
}

/**
 * Where a move is `elapsed` seconds after its wind-up began: `phase` is 'windup', 'attack', 'recover' or 'done',
 * `t` runs 0 to 1 through that phase, and `active` says whether it can hit now. The window is open from the end of
 * the wind-up to `active` seconds later, both ends included. The runtime decides every swing with this.
 */
export function sampleAttack(attack, elapsed) {
  const usual = ATTACK_DEFAULTS, windup = measure(attack?.windup, usual.windup), active = measure(attack?.active, usual.active);
  const closes = windup + active, ends = closes + measure(attack?.recover, usual.recover), time = Math.max(0, Number(elapsed) || 0);
  if (time < windup) return { phase: "windup", t: time / windup, active: false };
  if (time <= closes) return { phase: "attack", t: active > 0 ? (time - windup) / active : 1, active: true };
  if (time < ends) return { phase: "recover", t: (time - closes) / (ends - closes), active: false };
  return { phase: "done", t: 1, active: false };
}

export function validateGameSpec(spec = {}) {
  const errors = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return { ok: false, errors: ["Game specification must be an object."] };
  }
  if (!String(spec.title || "").trim()) errors.push("title is required");
  if (spec.objectives != null && !Array.isArray(spec.objectives)) {
    errors.push("objectives must be an array");
  }
  if (spec.clearGroups != null && !Array.isArray(spec.clearGroups)) errors.push("clearGroups must be an array");
  for (const [index, objective] of (Array.isArray(spec.objectives) ? spec.objectives : []).entries()) {
    if (!objective?.id) errors.push(`objectives[${index}].id is required`);
    if (!["collect", "score", "defeat", "reach", "survive", "custom"].includes(objective?.type)) {
      errors.push(`objectives[${index}].type is unsupported`);
    }
    if(objective?.type==='reach' && (typeof objective.trigger!=='string'||!objective.trigger.trim()))errors.push(`objectives[${index}].trigger must identify the exit/goal trigger`);
    if(objective?.type==='custom' && (typeof objective.event!=='string'||!objective.event.trim()))errors.push(`objectives[${index}].event must identify the completion event`);
    if(objective?.target!=null && (!Number.isFinite(objective.target)||objective.target<=0))errors.push(`objectives[${index}].target must be a positive finite number`);
  }
  return { ok: errors.length === 0, errors };
}

export function validateGeneratedGameCode(code = "") {
  const source = String(code)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  const requirements = [
    ["one GAME session", /\bGAME\.create\s*\(/],
    ["a registered player", /\b(?:game|session)\.player\s*\(/],
    ["at least one objective", /\bobjectives\s*:\s*\[\s*\{/],
    ["an interaction or trigger", /\b(?:game|session)\.(?:trigger|collect|damage|on|emit)\s*\(/],
    // An enemy that attacks is a way to lose, with no damage call written by hand.
    ["a fail path", /\b(?:game|session)\.(?:lose|damage)\s*\(|\battacks["']?\s*:\s*\[\s*\{/],
    ["a start call", /\b(?:game|session)\.start\s*\(/],
  ];
  const missing = requirements.filter(([, pattern]) => !pattern.test(source)).map(([label]) => label);
  return {
    ok: missing.length === 0,
    missing,
    reason: missing.length ? `Generated game is missing ${missing.join(", ")}` : "",
  };
}

// A source-level GAME call is not evidence of a live playable scene. Check the
// objects created by the module before accepting a game generation.
export function inspectGameSession(session, root) {
  const errors = [];
  if (!session) return { errors: ['Generated game did not create a GAME session'] };
  const player = session.actors.get('player')?.object;
  let attached = false, visibleGeometry = false, visible = true;
  for (let node = player; node; node = node.parent) { if (node === root) attached = true; if(!node.visible)visible=false; }
  player?.traverseVisible(node => { if (node.isMesh && node.geometry?.getAttribute('position')?.count > 0) visibleGeometry = true; });
  if (!attached || !visible || !visibleGeometry) errors.push('The registered player needs visible geometry attached to root');
  if (!session.objectives.some(objective => objective.required)) errors.push('Generated game needs at least one required objective');
  for(const objective of session.objectives)if(objective.type==='reach'&&!session.triggers.has(objective.trigger))errors.push(`Goal ${objective.id} refers to missing trigger ${objective.trigger}`);
  if (session.phase !== 'running') errors.push('Generated game must start in a playable running state');
  return { errors };
}

export function createGameRuntime({
  THREE,
  addUpdateCallback,
  camera = null,
  controls = null,
  renderer = null,
  eventTarget = typeof window !== "undefined" ? window : null,
  now = () => performance.now(),
  // The sound of each session. Pass null for a silent runtime.
  audio: makeAudio = createGameAudio,
  // Rigid bodies, for the games that ask for them (`physics: 'realistic'`): the module is fetched only then, so
  // every other game loads and pays nothing for it.
  physics: loadPhysics = () => import('./gamePhysics.js'),
  // The viewer's quality: how many loose things a game may have moving at once.
  quality: startQuality = "high",
} = {}) {
  if (!THREE) throw new Error("createGameRuntime requires THREE");
  const finiteVector=(value,label)=>{
    const xyz=Array.isArray(value)?value:value?.isVector3?value.toArray():null;
    if(!xyz||xyz.length!==3||!xyz.every(Number.isFinite))throw Error(`GAME ${label} must contain three finite coordinates`);
    return new THREE.Vector3(...xyz);
  };

  const sessions = new Set();
  let active = null, quality = startQuality;

  function create(spec = {}) {
    const verdict = validateGameSpec(spec);
    if (!verdict.ok) throw new Error(`Invalid game specification: ${verdict.errors.join("; ")}`);
    active?.dispose();

    const listeners = new Map();
    const actors = new Map();
    const triggers = new Map();
    const levels = new Map();
    const interactions = new Map();
    const collisions = createGameCollisions(THREE);
    const pressed = new Set();
    const justPressed = new Set();
    const initialState = {
      score: 0,
      health: 100,
      maxHealth: 100,
      lives: 3,
      elapsed: 0,
      ...(spec.state || {}),
    };
    const state = structuredClone(initialState);
    const objectives = (spec.objectives || []).map((objective) => ({
      target: 1,
      progress: 0,
      required: true,
      ...objective,
      complete: false,
    }));
    const clearGroups = (spec.clearGroups || []).map((group) => ({ mode: "all", objectiveIds: [], ...group, complete: false }));
    const checkpoints = new Map();
    const grounds = new Map();
    // The land the scene's ground was shaped into (terrain.js), once the scene is finished: the floor is that land,
    // wherever the game declared a level ground and the ground there has been given knolls and hollows since.
    let land = null;
    const groundAt = (x, z) => {
      const ground = grounds.get(session.activeLevelId) ?? grounds.get(""), level = typeof ground === "function" ? ground(x, z) : ground ?? 0;
      return land ? level + land.rise(x, z, level) : level;
    };
    // Whatever moves without a declared ground keeps the height it was given above the land, and goes up and down with it.
    const follow = (actor, from) => {
      if (actor.rose === undefined) actor.rose = land.rise(from.x, from.z, from.y);
      const world = actor.object.getWorldPosition(new THREE.Vector3()), rise = land.rise(world.x, world.z, world.y - actor.rose);
      actor.object.position.y += rise - actor.rose; actor.rose = rise;
    };
    // ── Loose things ─────────────────────────────────────────────────────────
    // A game made with `physics: 'realistic'` has the things it declares with `game.body` simulated as rigid
    // bodies (gamePhysics.js): they fall, roll, stack, are pushed by whoever walks into them and thrown by a
    // blow. Any other game never loads that code, and a body declared in it is what a crate always was: a solid
    // in the way. So is every body of a game with physics until its world is ready, a moment after it starts.
    const realistic = spec.physics === "realistic";
    const loose = new Map();
    let world = null, groundKey = 0;
    const adopt = (entry) => {
      collisions.solids.delete(entry.id);
      try { world.add(entry.id, entry.object, entry.options); } catch (error) { console.warn(`[GAME] ${entry.id} could not be made a body: ${error.message}`); }
    };
    // How high whoever walks is carried up by what they walk onto: the player under gravity, by a step.
    const climbs = (actor) => actor.id === "player" && actor.gravity ? .35 : 0;
    const frameOf = (actor) => actor.frame ??= collisions.size(actor.object, { radius: actor.radius, height: actor.height });
    // The top of a loose thing under the feet, for whoever stands on one.
    const carried = (actor, feet) => world ? world.support(feet.x, feet.z, feet.y, { radius: actor.radius ?? .3, mass: actor.mass }) : -Infinity;
    function simulate(dt) {
      if (!world) return;
      for (const actor of actors.values()) {
        if (actor.id !== "player" && !actor.behavior) continue;
        const size = frameOf(actor);
        world.place(actor.id, actor.object, { radius: actor.radius ?? size.radius, height: actor.height ?? size.height, step: climbs(actor), present: actor.health !== 0 && !actor.collected && (shown(actor.object) || actor.id === "player" && cameraMode === "first") });
      }
      world.step(dt, { solids: collisions.solids, levelId: session.activeLevelId, ground: groundAt, groundKey, floor: spec.killY ?? -25 });
    }
    let autonomous = null;
    let phase = "ready";
    let disposed = false;
    let startedAt = 0;
    let startLevelId = null;
    let hud = null;

    let cameraMode = 'third', yaw = 0, pitch = 0, lookPointer = null;
    // The view with nothing shaking it: where the camera is, what it looks at, where each was heading a frame ago and
    // how far it is drawn in from its full boom. A shake is laid over this and is never written back into it.
    const rig = { position: new THREE.Vector3(), look: new THREE.Vector3(), goal: new THREE.Vector3(), aim: new THREE.Vector3(), pull: 0, held: false };
    let shaking = null, lock = null;
    const quake = (dt) => { if (shaking && (shaking.clock += dt) >= shaking.seconds) shaking = null; };
    const canvas = renderer?.domElement;
    const previousControls = controls ? { enabled: controls.enabled, autoRotate: controls.autoRotate } : null;
    // What the camera's boom is tested against: the meshes of the level's solids, read as someone on foot reads
    // them (walkSurface.js). Leaves, grass, water, sprites and drifting points pull no camera in, and only the parts
    // the boom can touch are asked, where one ray used to go through every triangle of the level each frame.
    const sights = new Map();
    let sighted = -Infinity;
    function boomMeets(from, direction, length) {
      const stale = now() - sighted > 2000;
      if (stale) sighted = now();
      const live = new Set();
      for (const solid of collisions.solids.values()) if (!solid.levelId || solid.levelId === session.activeLevelId) live.add(solid.object);
      for (const object of sights.keys()) if (!live.has(object)) sights.delete(object);
      let nearest = null;
      for (const object of live) {
        let sight = sights.get(object);
        if (!sight) sights.set(object, sight = createWalkSurface(object)); else if (stale) sight.refresh();
        const met = sight.hit(from, direction, length);
        if (met && (nearest === null || met.distance < nearest)) nearest = met.distance;
      }
      return nearest;
    }
    const onPointerDown = event => {
      if (phase !== 'running' || event.button !== 0) return;
      lookPointer = event.pointerId;
      canvas?.setPointerCapture?.(lookPointer);
      canvas?.focus?.({ preventScroll: true });
    };
    const onPointerMove = event => {
      if (lookPointer !== event.pointerId || phase !== 'running') return;
      yaw -= (event.movementX || 0) * .004;
      pitch = clamp(pitch - (event.movementY || 0) * .004, -.9, .9);
      updateCamera(0, true);
    };
    const onPointerUp = () => {
      if (lookPointer != null && canvas?.hasPointerCapture?.(lookPointer)) canvas.releasePointerCapture(lookPointer);
      lookPointer = null;
    };
    canvas?.addEventListener?.('pointerdown', onPointerDown);
    canvas?.addEventListener?.('pointermove', onPointerMove);
    canvas?.addEventListener?.('pointerup', onPointerUp);
    canvas?.addEventListener?.('pointercancel', onPointerUp);

    function updateCamera(dt = 0, immediate = false) {
      const player = actors.get('player');
      if (!camera || !player || player.camera === false) return;
      if (controls) { controls.enabled = false; controls.autoRotate = false; }
      player.object.updateWorldMatrix(true, false);
      const target = player.object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, player.eyeHeight ?? 1.35, 0));
      // Locked on, the view comes round to put the target beyond the player and looks part of the way towards it.
      let aim = target;
      if (lock) {
        const focus = lock.actor.object.getWorldPosition(new THREE.Vector3()), dx = target.x - focus.x, dz = target.z - focus.z, apart = Math.hypot(dx, dz);
        if (apart > .2) yaw += turn(Math.atan2(dx, dz) - yaw) * (1 - Math.exp(-8 * dt));
        focus.y += (lock.actor.height ?? 1.6) * .6;
        aim = target.clone().lerp(focus, Math.min(.5, 3 / Math.max(apart, 1e-6)));
      }
      const rotation = new THREE.Euler(pitch, yaw, 0, 'YXZ');
      if (cameraMode === 'first') {
        camera.position.copy(target);
        camera.lookAt(target.clone().add(new THREE.Vector3(0, 0, -1).applyEuler(rotation)));
        rig.held = false;
      } else {
        const goal = target.clone().add((player.cameraOffset || new THREE.Vector3(0, 1.8, 5.5)).clone().applyEuler(rotation)), snap = immediate || !rig.held;
        // Place and aim are eased apart, each from the player's pose of this very tick.
        if (snap) { rig.position.copy(goal); rig.look.copy(aim); }
        else { easeTo(rig.position, rig.goal, goal, 10, dt); easeTo(rig.look, rig.aim, aim, 16, dt); }
        rig.goal.copy(goal); rig.aim.copy(aim); rig.held = true;
        // The ray runs to where the camera really is. What it meets draws the camera in at once, so it is never
        // behind a wall, and the boom is let out again slowly, so the view does not jump back when the wall is gone.
        const boom = rig.position.clone().sub(target), length = boom.length();
        let need = 0;
        if (length > 1e-4) {
          // A level's colliders are often boxes declared on one merged mesh: it is tested once, not once per box.
          const met = boomMeets(target, boom.divideScalar(length), length);
          if (met !== null) need = Math.max(0, length - Math.max(.25, met - .2));
        }
        rig.pull = snap || need >= rig.pull ? need : need + (rig.pull - need) * Math.exp(-3 * dt);
        camera.position.copy(target).addScaledVector(boom, length - rig.pull);
        camera.lookAt(rig.look);
      }
      controls?.target?.copy(target);
      if (shaking) {
        const fade = 1 - shaking.clock / shaking.seconds, power = shaking.strength * fade * fade, time = shaking.clock;
        camera.translateX(power * Math.sin(time * 67 + 1));
        camera.translateY(power * Math.sin(time * 89 + 2));
        camera.rotateZ(power * .15 * Math.sin(time * 53));
      }
      // Ten centimetres: nothing a player's body lets the eye come nearer to, and twice the depth of five (renderQuality.nearPlaneFor).
      camera.near = .1;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    function unlock(reason) {
      const { actor } = lock;
      lock = null;
      emit('lock-off', { actor, reason });
    }

    const emit = (type, detail = {}) => {
      for (const listener of listeners.get(type) || []) listener(detail, session);
      for (const listener of listeners.get("*") || []) listener({ type, ...detail }, session);
    };

    const onKeyDown = (event) => {
      if(event.target?.closest?.('input, textarea, select, [contenteditable="true"]'))return;
      // A finished run must be replayable from the keyboard: there is no other restart control.
      if ((phase === "won" || phase === "lost") && !event.repeat && (inputMap.restart || []).includes(event.code)) {
        event.preventDefault?.();
        session.restart();
        return;
      }
      if (phase !== "running" && phase !== "paused") return;
      if (Object.values(inputMap).some(codes => codes.includes(event.code))) event.preventDefault?.();
      const fresh = !pressed.has(event.code);
      if (fresh) justPressed.add(event.code);
      pressed.add(event.code);
      if (fresh && actionDown("pause")) {
        event.preventDefault?.();
        phase === "running" ? session.pause() : session.resume();
      }
    };
    const onKeyUp = (event) => pressed.delete(event.code);
    const onBlur = () => { pressed.clear(); justPressed.clear(); onPointerUp(); };
    eventTarget?.addEventListener?.("keydown", onKeyDown);
    eventTarget?.addEventListener?.("keyup", onKeyUp);
    eventTarget?.addEventListener?.("blur", onBlur);

    const inputMap = { ...DEFAULT_INPUT, ...(spec.input || {}) };
    const actionDown = (action) => (inputMap[action] || []).some((code) => pressed.has(code));
    const actionPressed = (action) => (inputMap[action] || []).some((code) => justPressed.has(code));

    function createHud() {
      const parent = renderer?.domElement?.parentElement;
      if (!parent || typeof document === "undefined") return null;
      parent.style.position ||= "relative";
      const element = document.createElement("section");
      element.className = "bonzai-game-hud";
      element.setAttribute("aria-live", "polite");
      element.innerHTML = `
        <div class="bonzai-game-hud__status">
          <strong data-game-title></strong>
          <span data-game-objective></span>
        </div>
        <div class="bonzai-game-hud__metrics">
          <span>Health <b data-game-health></b></span>
          <span>Score <b data-game-score></b></span>
          <span data-game-time-wrap>Time <b data-game-time></b></span>
          <button type="button" class="bonzai-game-hud__sound" data-game-sound></button>
        </div>
        <div class="bonzai-game-hud__message" data-game-message hidden></div>`;
      const sound = element.querySelector("[data-game-sound]");
      const label = () => { sound.textContent = audio?.muted ? "Sound off" : "Sound on"; sound.setAttribute("aria-pressed", String(!audio?.muted)); };
      if (audio) { sound.addEventListener("click", () => { audio.setMuted(!audio.muted); label(); sound.blur(); }); label(); } else sound.remove();
      parent.appendChild(element);
      return element;
    }

    function syncHud(message = "") {
      if (!hud) return;
      const activeGroup = clearGroups.find((group) => group.id === session.activeLevelId);
      const pending = objectives.find((objective) =>
        !objective.complete && (!activeGroup || activeGroup.objectiveIds.includes(objective.id)),
      );
      hud.querySelector("[data-game-title]").textContent = spec.title;
      hud.querySelector("[data-game-objective]").textContent =
        phase === "won" ? "Complete" : phase === "lost" ? "Run ended" : pending?.label || "";
      hud.querySelector("[data-game-health]").textContent = `${Math.ceil(state.health)}/${state.maxHealth}`;
      hud.querySelector("[data-game-score]").textContent = String(state.score);
      hud.querySelector("[data-game-time]").textContent = `${Math.floor(state.elapsed)}s`;
      const messageNode = hud.querySelector("[data-game-message]");
      messageNode.hidden = !message;
      messageNode.textContent = message;
      hud.dataset.phase = phase;
    }

    function updateObjectives(eventType, detail = {}) {
      if (phase !== 'running') return;
      for (const objective of objectives) {
        if (objective.complete) continue;
        let next = objective.progress;
        if (objective.type === "score") next = state.score;
        if (objective.type === "survive") next = state.elapsed;
        if (objective.type === "collect" && eventType === "collect" && (!objective.tag || objective.tag === detail.tag)) next += detail.amount || 1;
        if (objective.type === "defeat" && eventType === "defeat" && (!objective.tag || objective.tag === detail.tag)) next += detail.amount || 1;
        if (objective.type === "reach" && eventType === "reach" && objective.trigger === detail.id) next = objective.target;
        if (objective.type === "custom" && eventType === objective.event) next += detail.amount || 1;
        objective.progress = next;
        if (next >= objective.target) {
          objective.complete = true;
          emit("objective", { objective });
          syncHud(objective.completeMessage || objective.label);
        }
      }
      if (clearGroups.length) {
        for (const group of clearGroups) {
          if (group.complete || group.id !== session.activeLevelId) continue;
          const members = group.objectiveIds.map((id) => objectives.find((objective) => objective.id === id)).filter(Boolean);
          const complete = group.mode === "any" ? members.some((objective) => objective.complete) : members.every((objective) => objective.complete);
          if (!members.length || !complete) continue;
          group.complete = true;
          emit("level-clear", { group });
          if (group.nextLevelId) session.goToLevel(group.nextLevelId);
          else session.win(spec.winMessage || `${spec.title} complete`);
        }
      } else if (objectives.some((objective) => objective.required) &&
          objectives.filter((objective) => objective.required).every((objective) => objective.complete)) {
        session.win();
      }
    }

    function intersects(a, b) {
      if (!a?.object || !b?.object) return false;
      if (a.radius || b.radius) {
        const ar = a.radius || 0.5;
        const br = b.radius || 0.5;
        return a.object.getWorldPosition(new THREE.Vector3())
          .distanceToSquared(b.object.getWorldPosition(new THREE.Vector3())) <= (ar + br) ** 2;
      }
      return new THREE.Box3().setFromObject(a.object).intersectsBox(new THREE.Box3().setFromObject(b.object));
    }

    // Who has a body others cannot stand in: whatever moves or fights, while it is there to be met. A pickup, a
    // hazard and scenery are walked over as before; `solid: false` on an actor says the same of it.
    const bodily = (actor) => !!actor.behavior && actor.solid !== false && !actor.pickup && !actor.collected && actor.health !== 0 && shown(actor.object);
    // Who can be made to give way: not one standing its ground, nor one in the middle of a swing.
    const mobile = (actor) => (actor.behavior?.speed ?? 2) > 0 && actor.behavior?.type !== "static" && !SWINGING.has(actor.combat?.state);
    const girth = (actor) => actor.radius || (actor.id === "player" ? .3 : .6);
    // How near the player may come to another: inside the distance a touch is counted at, so a touch still happens,
    // and inside the distance that one stops at by itself, so it never shoves the player by arriving.
    const room = (actor, player) => Math.min(.6 * (girth(actor) + girth(player)), .9 * (actor.radius || .65), .8 * (actor.behavior.stop ?? Infinity));

    // Shared by the player and by behaviours, so enemies respect the same walls.
    function travel(actor, move, turns = true) {
      const walks = actor.id === "player" ? !actor.gravity : !grounds.size, from = land && walks ? actor.object.getWorldPosition(new THREE.Vector3()) : null;
      // Loose things first: a light one is pushed along, a heavy one or one against a wall stops the step.
      if (world) { const size = frameOf(actor); world.walk(actor.id, actor.object, move, { radius: actor.radius ?? size.radius, height: actor.height ?? size.height, mass: actor.mass, step: climbs(actor), dt: pulse }); }
      // Whoever is carried by what they walk onto (the player, under gravity) walks over a kerb or up a stair.
      if (collisions.solids.size) move.copy(collisions.move(actor.object, move, { radius: actor.radius, height: actor.height, levelId: session.activeLevelId, climb: climbs(actor) > 0, settled: measured }));
      else actor.object.position.add(move);
      if (turns && move.lengthSq() > 1e-10) actor.object.rotation.y = Math.atan2(move.x, move.z);
      if (actor.id !== "player" && grounds.size) {
        const world = actor.object.getWorldPosition(new THREE.Vector3());
        actor.object.position.y += groundAt(world.x, world.z) - world.y + (actor.hover || 0);
      }
      if (from) follow(actor, from);
    }

    // ── Enemies that fight ───────────────────────────────────────────────────
    // An actor whose behavior names sight, fov, forget, leash or attacks is given a mind (actor.combat). Its states,
    // and the one thing that takes it from each to the next:
    //   idle → pursue      the player is seen: in sight and fov, with no solid between
    //   pursue → windup    an attack is legal (player seen and in its range, off cooldown) and the cap on attackers has room
    //   windup → attack    the wind-up has run its length;  attack → recover  the window has closed
    //   recover → pursue   the recovery has run its length
    //   windup or recover → stagger   it was hurt and the attack has no armor;  stagger → pursue  the stagger is over
    //   pursue → return    the player went unseen for `forget` seconds, or it has gone past its leash
    //   return → idle      it is home;  any → defeated  its health reached zero
    // A state is kept for at least DWELL seconds (a move, for its own length), so nothing flickers at a boundary.
    const DWELL = { idle: .2, pursue: .15, return: .4 }, SWINGING = new Set(["windup", "attack", "recover", "stagger"]);
    const maxAttackers = Number.isFinite(spec.maxAttackers) && spec.maxAttackers >= 1 ? Math.floor(spec.maxAttackers) : 2;
    const fights = (behavior) => !!behavior && (Array.isArray(behavior.attacks) || behavior.sight != null || behavior.fov != null || behavior.forget != null || behavior.leash != null);
    const here = new THREE.Vector3(), there = new THREE.Vector3(), pace = new THREE.Vector3(), eyes = new THREE.Vector3(), mark = new THREE.Vector3(), ahead = new THREE.Vector3();
    const heading = (object) => { object.getWorldDirection(ahead); return Math.atan2(ahead.x, ahead.z); };
    // three.js writes a turn of more than a quarter circle back as two half turns about the other axes; setting the
    // bearing alone on top of those would mirror it, so they are cleared.
    const face = (actor, angle) => {
      const rotation = actor.object.rotation, flipped = Math.abs(Math.abs(rotation.x) - Math.PI) < 1e-6 && Math.abs(Math.abs(rotation.z) - Math.PI) < 1e-6;
      if (flipped) rotation.set(0, angle, 0); else rotation.y = angle;
    };
    const chest = (actor) => actor.eyeHeight ?? (actor.height ?? 1.6) * .7;
    const footing = (actor, at) => grounds.size ? groundAt(at.x, at.z) : at.y - (actor.hover || 0);
    const go = (combat, next) => { combat.state = next; combat.since = state.elapsed; };
    const swinging = (self) => { let count = 0; for (const other of actors.values()) if (other !== self && (other.combat?.state === "windup" || other.combat?.state === "attack")) count++; return count; };

    function mind(actor) {
      const combat = actor.combat ??= { state: "idle", since: state.elapsed, attack: null, action: null, seen: false, facing: heading(actor.object), swings: 0,
        attacks: [], reach: null, source: null, ready: {}, lastSeen: -Infinity, known: null, home: null, leashed: false, move: null, t: 0, landed: false, reel: 0, stuck: null, tell: null };
      const attacks = actor.behavior.attacks;
      if (combat.source !== attacks) {
        combat.source = attacks;
        combat.attacks = Array.isArray(attacks) ? attacks.map(attackOf) : [];
        combat.reach = combat.attacks.length ? Math.min(...combat.attacks.map((attack) => attack.range[1])) : null;
      }
      return combat;
    }

    // The warning the engine draws itself, for an enemy whose model has none: it swells and leans back, its emissive
    // warms, and a ring on the ground shows where the blow will reach and fills as the wind-up runs out.
    const WARM = new THREE.Color(0xff5a1f), LEAN = new THREE.Quaternion(), ACROSS = new THREE.Vector3(1, 0, 0);
    // What each material looked like before it was warmed, and how many enemies are warming it: two that share one
    // material hand it back once, as it was.
    const warmed = new Map();
    let ringLooks = null;
    function sector(inner, outer, half, segments, bound) {
      const positions = new Float32Array((segments + 1) * 6), normals = new Float32Array((segments + 1) * 6), index = [];
      for (let i = 0; i <= segments; i++) {
        const angle = -half + 2 * half * i / segments, x = Math.sin(angle), z = Math.cos(angle);
        positions.set([x * inner, 0, z * inner, x * outer, 0, z * outer], i * 6);
        normals[i * 6 + 1] = normals[i * 6 + 4] = 1;
        if (i < segments) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geometry.setIndex(index);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), bound);
      return geometry;
    }
    function telegraph(actor, move, position) {
      if (actor.behavior.telegraph === false) return;
      const combat = actor.combat, object = actor.object, parent = object.parent, materials = [];
      object.traverse((node) => {
        if (node.isMesh) for (const material of [].concat(node.material)) if (material?.emissive?.isColor && Number.isFinite(material.emissiveIntensity) && !materials.includes(material)) materials.push(material);
      });
      for (const material of materials) {
        if (!warmed.has(material)) warmed.set(material, { emissive: material.emissive.clone(), intensity: material.emissiveIntensity, users: 0 });
        warmed.get(material).users++;
      }
      // Under reduced motion the ring and the warmth stay; the pose is left alone.
      const sign = combat.tell = { materials, pose: calm() ? null : { rotation: object.rotation.clone(), quaternion: object.quaternion.clone(), scale: object.scale.clone() },
        ring: null, fill: null, inner: move.range[0], reach: move.range[1] + move.lunge, half: move.arc * Math.PI / 360 };
      if (!parent) return;
      ringLooks ??= [.16, .5].map((opacity) => new THREE.MeshBasicMaterial({ color: WARM, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: false }));
      const segments = Math.max(6, Math.ceil(move.arc / 10)), ring = sign.ring = new THREE.Group();
      ring.name = "attack_telegraph";
      sign.fill = new THREE.Mesh(sector(sign.inner, sign.inner, sign.half, segments, sign.reach), ringLooks[1]);
      for (const mesh of [new THREE.Mesh(sector(sign.inner, sign.reach, sign.half, segments, sign.reach), ringLooks[0]), sign.fill]) {
        mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 2;
        // Never in the way of a ray: the camera's, or an editor's pick.
        mesh.raycast = () => {};
        ring.add(mesh);
      }
      // Flat on the ground under the enemy and turned the way it faces, whatever its parent is doing.
      parent.updateWorldMatrix(true, false);
      ring.matrix.copy(parent.matrixWorld).invert().multiply(new THREE.Matrix4().makeRotationY(combat.facing).setPosition(position.x, footing(actor, position) + .04, position.z));
      ring.matrixAutoUpdate = false; ring.matrixWorldNeedsUpdate = true;
      parent.add(ring);
    }
    function telegraphed(actor, t) {
      const sign = actor.combat.tell;
      if (!sign) return;
      const swell = t * t * (3 - 2 * t), object = actor.object;
      for (const material of sign.materials) {
        const kept = warmed.get(material);
        material.emissive.copy(kept.emissive).lerp(WARM, .5 * swell);
        material.emissiveIntensity = kept.intensity + (Math.max(kept.intensity, 1) - kept.intensity) * swell;
      }
      if (sign.pose) {
        object.quaternion.copy(sign.pose.quaternion).multiply(LEAN.setFromAxisAngle(ACROSS, -.16 * swell));
        object.scale.copy(sign.pose.scale).multiplyScalar(1 + .06 * swell);
      }
      if (sign.fill) {
        const rim = sign.fill.geometry.attributes.position, radius = sign.inner + (sign.reach - sign.inner) * t, segments = rim.count / 2 - 1;
        for (let i = 0; i <= segments; i++) { const angle = -sign.half + 2 * sign.half * i / segments; rim.setXYZ(i * 2 + 1, Math.sin(angle) * radius, 0, Math.cos(angle) * radius); }
        rim.needsUpdate = true;
      }
    }
    function untelegraph(actor) {
      const sign = actor.combat?.tell;
      if (!sign) return;
      actor.combat.tell = null;
      const object = actor.object;
      if (sign.pose) {
        // Handed back through whichever of the two three.js had derived the other from, so both are exactly as they were.
        object.rotation.copy(sign.pose.rotation);
        if (!object.quaternion.equals(sign.pose.quaternion)) object.quaternion.copy(sign.pose.quaternion);
        object.scale.copy(sign.pose.scale);
      }
      for (const material of sign.materials) {
        const kept = warmed.get(material);
        if (!kept || --kept.users > 0) continue;
        material.emissive.copy(kept.emissive); material.emissiveIntensity = kept.intensity;
        warmed.delete(material);
      }
      if (sign.ring) { sign.ring.removeFromParent(); for (const mesh of sign.ring.children) mesh.geometry.dispose(); }
    }

    // Whatever it was doing is over: on a restart, on its defeat, or when its level is put away.
    function settle(actor, next = "idle") {
      const combat = actor.combat;
      if (!combat) return;
      untelegraph(actor);
      Object.assign(combat, { attack: null, action: null, seen: false, lastSeen: -Infinity, known: null, move: null, t: 0, landed: false, stuck: null });
      go(combat, next);
    }
    // Hurt while winding up or recovering, an enemy without armor loses its swing and reels for a moment.
    function flinch(actor, source) {
      const combat = actor.combat, move = combat.move, seconds = actor.behavior?.stagger ?? .4;
      if (combat.state !== "windup" && combat.state !== "recover" || !move || move.armor || !(seconds > 0)) return;
      const { attack, action } = combat;
      untelegraph(actor);
      combat.ready[move.id] = state.elapsed + move.cooldown;
      Object.assign(combat, { move: null, attack: null, action: null, reel: seconds });
      go(combat, "stagger");
      emit("stagger", { actor, attack, action, seconds, source });
    }
    function windup(actor, player, move, position, dx, dz) {
      const combat = actor.combat;
      // Turned to the player once, here. From now until the swing is over it cannot follow a player who steps aside.
      if (dx * dx + dz * dz > 1e-12) face(actor, combat.facing = Math.atan2(dx, dz));
      // One id for the whole swing, from its warning to its recovery: it can land once, and the next swing has another.
      Object.assign(combat, { move, t: 0, landed: false, attack: move.id, action: `${actor.id}:${move.id}:${++combat.swings}` });
      go(combat, "windup");
      telegraph(actor, move, position);
      const middle = move.lunge + (move.range[0] + move.range[1]) / 2;
      emit("windup", { actor, target: player, attack: move.id, action: combat.action, lands: move.windup, facing: combat.facing, range: [move.range[0], move.range[1] + move.lunge], arc: move.arc,
        at: new THREE.Vector3(position.x + Math.sin(combat.facing) * middle, footing(actor, position), position.z + Math.cos(combat.facing) * middle) });
    }

    /** One tick of a fighting actor. Returns how far it now stands from the player, on the ground. */
    function fight(actor, player, dt) {
      const combat = mind(actor), behavior = actor.behavior, object = actor.object, now = state.elapsed;
      const origin = player.object.getWorldPosition(there), position = object.getWorldPosition(here);
      if (combat.state === "defeated") go(combat, "idle");
      combat.home ??= position.clone();
      const dx = origin.x - position.x, dz = origin.z - position.z, distance = Math.hypot(dx, dz), leash = behavior.leash ?? Infinity;
      // At rest it looks wherever its model points, so a scene that turns a sentry turns what the sentry sees.
      if (combat.state === "idle") combat.facing = heading(object);
      const sightline = () => !collisions.blocks(eyes.copy(position).setY(position.y + chest(actor)), mark.copy(origin).setY(origin.y + chest(player)), { levelId: session.activeLevelId });
      let seen = Math.abs(origin.y - position.y) < 2.5 && distance <= (behavior.sight ?? behavior.range ?? 12);
      if (seen && distance > 1e-6 && (behavior.fov ?? 360) < 360) seen = Math.abs(turn(Math.atan2(dx, dz) - combat.facing)) <= behavior.fov * Math.PI / 360;
      if (seen) seen = sightline();
      combat.seen = seen;
      if (seen) { combat.lastSeen = now; (combat.known ??= new THREE.Vector3()).copy(origin); }
      const dwelt = now - combat.since >= (DWELL[combat.state] ?? 0);
      // Walks towards a point, stopping `keep` short of it, and says how far off it still is.
      const walk = (x, z, keep) => {
        const gx = x - position.x, gz = z - position.z, gap = Math.hypot(gx, gz), speed = behavior.speed ?? 2;
        if (gap > keep + 1e-6 && speed > 0) travel(actor, pace.set(gx, 0, gz).multiplyScalar(Math.min(gap - keep, speed * dt) / gap));
        if (gap > .05) face(actor, combat.facing = Math.atan2(gx, gz));
        object.getWorldPosition(position);
        return Math.hypot(x - position.x, z - position.z);
      };

      if (combat.state === "idle") {
        // Brought home by its leash, it leaves the player alone until they come back inside it: no running out and back for ever.
        if (seen && dwelt && !(combat.leashed && Math.hypot(origin.x - combat.home.x, origin.z - combat.home.z) > leash)) { combat.leashed = false; go(combat, "pursue"); }
        else if (behavior.type === "patrol" && behavior.points?.length) {
          const target = behavior.points[(behavior.index ||= 0) % behavior.points.length];
          pace.set(target[0] - object.position.x, 0, target[2] - object.position.z);
          if (pace.length() < 0.15) behavior.index++;
          else travel(actor, pace.normalize().multiplyScalar((behavior.speed ?? 2) * dt));
        }
      } else if (combat.state === "pursue") {
        const strayed = Math.hypot(position.x - combat.home.x, position.z - combat.home.z) > leash;
        if (dwelt && (strayed || !seen && now - combat.lastSeen >= (behavior.forget ?? 3))) {
          Object.assign(combat, { leashed: strayed, known: null, lastSeen: -Infinity, stuck: null });
          go(combat, "return");
        } else {
          // Over the cap, it waits a step outside its reach for its turn, so a crowd cannot land a chain nobody could avoid.
          const crowded = combat.reach !== null && swinging(actor) >= maxAttackers;
          const move = seen && dwelt && !crowded ? combat.attacks.find((attack) => distance >= attack.range[0] && distance <= attack.range[1] && now >= (combat.ready[attack.id] ?? 0)) : null;
          if (move) windup(actor, player, move, position, dx, dz);
          else if (seen) walk(origin.x, origin.z, behavior.stop ?? (combat.reach === null ? .7 : crowded ? combat.reach + 1 : combat.reach * .8));
          else if (combat.known) walk(combat.known.x, combat.known.z, .1);
        }
      } else if (combat.move) {
        const move = combat.move, before = combat.t, was = sampleAttack(move, before), is = sampleAttack(move, combat.t += dt);
        if (combat.state === "windup") {
          if (is.phase === "windup") telegraphed(actor, is.t);
          else {
            untelegraph(actor); go(combat, "attack"); emit("attack", { actor, target: player, attack: move.id, action: combat.action });
            // What stands loose in the path of the blow is thrown by it, harder the harder the blow.
            world?.strike(object.getWorldPosition(mark), combat.facing, move.range[1] + move.lunge, move.arc, 60 + 8 * move.damage + 40 * move.knockback);
          }
        }
        if (combat.state === "attack" && combat.move === move) {
          const opens = move.windup, closes = opens + move.active;
          // It steps in as it swings, by the share of the window this tick covers; walls stop it as they stop a walk.
          const share = move.active > 0 ? clamp((Math.min(combat.t, closes) - Math.max(before, opens)) / move.active, 0, 1) : Number(was.phase === "windup");
          if (move.lunge > 0 && share > 0) {
            const fx = Math.sin(combat.facing), fz = Math.cos(combat.facing);
            object.getWorldPosition(position); player.object.getWorldPosition(origin);
            // A player still in its path stops it at arm's length: it lands in front of them, not through them.
            const along = (origin.x - position.x) * fx + (origin.z - position.z) * fz, aside = Math.abs((origin.x - position.x) * fz - (origin.z - position.z) * fx), room = (actor.radius || .6) + (player.radius || .3) + .05;
            const stride = along > 0 && aside < room ? Math.min(move.lunge * share, Math.max(0, along - room)) : move.lunge * share;
            if (stride > 0) { travel(actor, pace.set(fx, 0, fz).multiplyScalar(stride)); face(actor, combat.facing); }
          }
          // Decided here, from where the two stand and the way it faced when it wound up, never from what a mesh looks
          // like: on every tick the window is open, and once when a slow frame steps right over it.
          if (!combat.landed && (is.active || was.phase === "windup")) {
            object.getWorldPosition(position); player.object.getWorldPosition(origin);
            const hx = origin.x - position.x, hz = origin.z - position.z, gap = Math.hypot(hx, hz);
            const inside = gap >= move.range[0] && gap <= move.range[1] && Math.abs(origin.y - position.y) < 2.5
              && (move.arc >= 360 || gap < 1e-6 || Math.abs(turn(Math.atan2(hx, hz) - combat.facing)) <= move.arc * Math.PI / 360 + 1e-9);
            if (inside && sightline()) {
              combat.landed = true;
              emit("hit", { actor, target: player, attack: move.id, action: combat.action, damage: move.damage });
              if (move.knockback > 0) (player.knock ??= new THREE.Vector3()).add(pace.set(gap > 1e-6 ? hx / gap : Math.sin(combat.facing), 0, gap > 1e-6 ? hz / gap : Math.cos(combat.facing)).multiplyScalar(move.knockback));
              session.damage("player", move.damage, actor.id);
            }
          }
          if (!is.active && combat.move === move && phase === "running") {
            if (!combat.landed) emit("miss", { actor, target: player, attack: move.id, action: combat.action });
            // `seconds` is what is left of the opening from this tick, which is the first one after the window closed.
            if (combat.move === move) { go(combat, "recover"); emit("recover", { actor, attack: move.id, action: combat.action, seconds: Math.max(0, closes + move.recover - combat.t) }); }
          }
        }
        if (combat.state === "recover" && combat.move === move && is.phase === "done") {
          combat.ready[move.id] = now + move.cooldown;
          Object.assign(combat, { move: null, attack: null, action: null });
          go(combat, "pursue");
        }
      } else if (combat.state === "stagger") {
        if (now - combat.since >= combat.reel) go(combat, "pursue");
      } else if (combat.state === "return") {
        const gap = walk(combat.home.x, combat.home.z, 0), stuck = combat.stuck ??= { gap, since: now };
        if (gap < stuck.gap - .05) { stuck.gap = gap; stuck.since = now; }
        // Home; or no nearer to it for a while, and then it stays where it stands instead of pushing at a wall for good.
        if (dwelt && (gap < .2 || now - stuck.since >= 1.5)) {
          if (gap < .2) object.quaternion.copy(actor.spawnQuaternion);
          combat.stuck = null;
          go(combat, "idle");
        }
      }
      object.getWorldPosition(position); player.object.getWorldPosition(origin);
      return Math.hypot(origin.x - position.x, origin.z - position.z);
    }

    // Whether the solids were measured for the tick that is running (collisions.refresh).
    let measured = false, pulse = 1 / 60;
    function tick(frame = {}) {
      const ran = !disposed && phase === "running";
      try { advance(frame); } finally { measured = false; }
      // The loose things of a game with physics move once everybody else has: a paused or finished game holds them still.
      if (ran && !disposed) simulate(clamp(frame.deltaTime ?? 0, 0, 1 / 20));
    }
    function advance({ deltaTime = 0, time = 0 } = {}) {
      if (disposed || phase !== "running") {
        // A blow that ends or pauses the run still shakes the view, and the shake still dies away over the held frame.
        if (shaking && !disposed && phase !== "ready" && actors.get("player")?.controller !== false) { quake(clamp(deltaTime, 0, 1 / 20)); updateCamera(0); }
        justPressed.clear();
        return;
      }
      const dt = clamp(deltaTime, 0, 1 / 20);
      state.elapsed += dt; pulse = dt;

      for (const actor of actors.values()) {
        actor.update?.({ dt, time, state, input: session.input, actor, game: session });
        if (phase !== 'running') { justPressed.clear(); return; }
      }
      // Every solid is measured where it stands now, once, for all who move this tick.
      collisions.refresh(); measured = true;

      const player = actors.get("player");
      if (player && player.controller !== false) {
        const move = new THREE.Vector3();
        if (autonomous?.enabled) {
          const pending = objectives.find((objective) => objective.required && !objective.complete);
          let target = null;
          if (pending?.type === "reach") target = triggers.get(pending.trigger);
          if (pending?.type === "collect" || pending?.type === "defeat") {
            target = [...actors.values()].find((actor) =>
              actor.id !== "player" &&
              actor.object.visible &&
              (!pending.tag || actor.tags.has(pending.tag)),
            );
          }
          if (target?.object) {
            const playerPosition = player.object.getWorldPosition(new THREE.Vector3());
            const targetPosition = target.object.getWorldPosition(new THREE.Vector3());
            const distance = playerPosition.distanceTo(targetPosition);
            if (distance > (target.radius || 0.65)) {
              move.copy(targetPosition.sub(playerPosition)).setY(0);
            } else if (pending?.type === "collect") {
              session.collect(target.id, 1, pending.tag);
            } else if (pending?.type === "defeat") {
              session.damage(target.id, autonomous.damage || 25, "companion");
            }
          }
        } else {
          move.set(
            Number(actionDown("right")) - Number(actionDown("left")),
            0,
            Number(actionDown("backward")) - Number(actionDown("forward")),
          ).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        }
        if (move.lengthSq()) {
          move.normalize().multiplyScalar((player.speed ?? 3) * (actionDown("sprint") ? player.sprintMultiplier || 1.75 : 1) * dt);
          travel(player, move);
          emit("move", { actor: player, movement: move });
        }
        // A blow pushes the player back over a few frames, through the same walls as a walk and without turning them.
        if (player.knock) {
          const push = pace.copy(player.knock).multiplyScalar(1 - Math.exp(-16 * dt));
          player.knock.sub(push);
          if (player.knock.lengthSq() < 1e-6) { push.add(player.knock); player.knock = null; }
          travel(player, push, false);
        }
        // Nobody is walked through: whoever stands in the way puts the player back where there is room.
        const stood = player.object.getWorldPosition(here);
        for (const actor of actors.values()) {
          if (actor === player || !bodily(actor)) continue;
          const other = actor.object.getWorldPosition(there), dx = stood.x - other.x, dz = stood.z - other.z, gap = Math.hypot(dx, dz), need = room(actor, player);
          if (gap >= need || Math.abs(stood.y - other.y) >= 2.5) continue;
          travel(player, (gap > 1e-6 ? pace.set(dx / gap, 0, dz / gap) : pace.set(Math.sin(yaw), 0, Math.cos(yaw))).multiplyScalar(need - gap), false);
          player.object.getWorldPosition(stood);
        }
        if (actionPressed("action")) {
          const playerPosition = player.object.getWorldPosition(new THREE.Vector3());
          const target = [...actors.values()]
            .filter((actor) => actor.id !== "player" && actor.object.visible)
            .map((actor) => ({
              actor,
              distance: playerPosition.distanceTo(actor.object.getWorldPosition(new THREE.Vector3())),
            }))
            .filter(({ distance }) => distance <= 2)
            .sort((a, b) => a.distance - b.distance)[0]?.actor;
          if (target) session.interact("player", target.id);
          // The same key strikes what is loose and within arm's reach in front.
          world?.strike(playerPosition, heading(player.object), 1.6, 110, player.strike ?? 140);
        }
      }

      if (player?.gravity && player.controller !== false) {
        const feet = player.object.getWorldPosition(new THREE.Vector3());
        if (player.jump > 0 && player.grounded && actionPressed("jump")) {
          player.vy = Math.sqrt(2 * GRAVITY * player.jump);
          player.grounded = false;
          emit("jump", { actor: player });
        }
        const rising = player.vy || 0;
        player.vy = rising - GRAVITY * dt;
        const floor = Math.max(groundAt(feet.x, feet.z), collisions.support(feet.x, feet.z, feet.y, { radius: player.radius, levelId: session.activeLevelId }), carried(player, feet));
        // By the mean of the speed it had and the speed it has: the same arc however a second is cut into frames,
        // so a jump is as high at twenty frames a second as at a hundred and twenty.
        let y = feet.y + (rising + player.vy) / 2 * dt;
        // What is overhead stops a jump at its underside. Without this a head went through a low slab, and feet
        // that rose to within a step of its top were stood on it.
        if (y > feet.y && collisions.solids.size) {
          const tall = player.height ?? collisions.size(player.object, { radius: player.radius, height: player.height }).height;
          const roof = collisions.ceiling(feet.x, feet.z, feet.y + tall, { radius: player.radius, levelId: session.activeLevelId });
          if (y + tall > roof) { y = Math.max(feet.y, roof - tall); player.vy = Math.min(player.vy, 0); }
        }
        // Walking downhill follows the ground instead of repeatedly falling a few centimetres.
        if (y <= floor || player.grounded && player.vy <= 0 && y - floor < 0.4) { y = floor; player.vy = 0; player.grounded = true; }
        else player.grounded = false;
        player.object.position.y += y - feet.y;
        if (y < (spec.killY ?? -25) && !player.fell) { player.fell = true; emit("fall", { actor: player }); }
        if (phase !== "running") { justPressed.clear(); return; }
      }

      // A lock is let go when its target is gone, or has stayed hidden or behind a wall for too long.
      if (lock) {
        const target = lock.actor;
        if (target.health === 0 || target.collected || actors.get(target.id) !== target) unlock("defeated");
        else if (shown(target.object) && !(player && collisions.blocks(eyes.copy(player.object.getWorldPosition(there)).setY(there.y + (player.eyeHeight ?? 1.35)), mark.copy(target.object.getWorldPosition(here)).setY(here.y + chest(target)), { levelId: session.activeLevelId }))) lock.unseen = 0;
        else if ((lock.unseen += dt) >= lock.forget) unlock("lost");
      }
      // The view is taken once the player's whole move of this tick is known (walk, push, jump and fall), so it
      // never follows a pose that is a frame old.
      if (player && player.controller !== false) { quake(dt); updateCamera(dt); }

      if (player) {
        const origin = player.object.getWorldPosition(new THREE.Vector3()), position = new THREE.Vector3(), step = new THREE.Vector3(), crowd = [];
        for (const actor of actors.values()) {
          if (actor === player || actor.collected || actor.health === 0 || !(actor.pickup || actor.behavior || actor.contactDamage) || !shown(actor.object)) {
            // Put away with its level, hidden or collected, a fighter stops what it was doing and frees its turn.
            if (actor.combat && actor.health !== 0 && actor.combat.state !== "idle") settle(actor);
            continue;
          }
          actor.object.getWorldPosition(position);
          let distance = Math.hypot(origin.x - position.x, origin.z - position.z);
          const near = Math.abs(origin.y - position.y) < 2.5, behavior = actor.behavior;
          if (fights(behavior)) {
            distance = fight(actor, player, dt);
            if (phase !== "running") { justPressed.clear(); return; }
          } else if (behavior?.type === "chase" && near && distance <= (behavior.range ?? 12) && distance > (behavior.stop ?? 0.7)) {
            step.set(origin.x - position.x, 0, origin.z - position.z).normalize().multiplyScalar(Math.min(distance, (behavior.speed ?? 2) * dt));
            travel(actor, step);
            distance -= step.length();
          } else if (behavior?.type === "patrol" && behavior.points?.length) {
            const target = behavior.points[(behavior.index ||= 0) % behavior.points.length];
            step.set(target[0] - actor.object.position.x, 0, target[2] - actor.object.position.z);
            if (step.length() < 0.15) behavior.index++;
            else travel(actor, step.normalize().multiplyScalar((behavior.speed ?? 2) * dt));
            distance = Math.hypot(origin.x - actor.object.position.x, origin.z - actor.object.position.z);
          }
          if (bodily(actor)) crowd.push(actor);
          const reach = (actor.radius || 0.6) + (player.radius || 0.3);
          if (!near || distance > reach) continue;
          if (actor.pickup) {
            if (actor.heal) { player.health = clamp(player.health + actor.heal, 0, player.maxHealth); state.health = player.health; }
            session.collect(actor.id, 1, [...actor.tags][0]);
          } else if (actor.contactDamage && !SWINGING.has(actor.combat?.state) && state.elapsed - (actor.lastHit ?? -Infinity) >= (actor.contactCooldown ?? 0.8)) {
            actor.lastHit = state.elapsed;
            session.damage("player", actor.contactDamage, actor.id);
          }
          if (phase !== "running") { justPressed.clear(); return; }
        }
        // Two that came for the same spot stand side by side: of two that overlap, the one further from the
        // player gives way. They used to stop at the same distance on the same line, one drawn through the other.
        for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) {
          const a = crowd[i], b = crowd[j], at = a.object.getWorldPosition(here), to = b.object.getWorldPosition(there);
          const dx = to.x - at.x, dz = to.z - at.z, gap = Math.hypot(dx, dz), need = .75 * (girth(a) + girth(b));
          if (gap >= need || Math.abs(at.y - to.y) >= 2.5) continue;
          const further = Math.hypot(to.x - origin.x, to.z - origin.z) >= Math.hypot(at.x - origin.x, at.z - origin.z);
          const yields = further ? (mobile(b) ? b : mobile(a) ? a : null) : (mobile(a) ? a : mobile(b) ? b : null);
          if (!yields) continue;
          const sign = yields === b ? 1 : -1;
          travel(yields, (gap > 1e-6 ? step.set(dx / gap, 0, dz / gap) : step.set(Math.sin((i + j) * 2.4), 0, Math.cos((i + j) * 2.4))).multiplyScalar(sign * (need - gap)), false);
        }
      }

      for (const trigger of triggers.values()) {
        if (
          !player ||
          trigger.once && trigger.fired ||
          trigger.levelId && trigger.levelId !== session.activeLevelId ||
          trigger.cooldown && state.elapsed - (trigger.lastFired ?? -Infinity) < trigger.cooldown
        ) continue;
        if (intersects(player, trigger)) {
          trigger.fired = true;
          trigger.lastFired = state.elapsed;
          emit("reach", { id: trigger.id, trigger });
          updateObjectives("reach", { id: trigger.id });
          trigger.onEnter?.(session, trigger);
          if (phase !== 'running') break;
        }
      }

      if (phase === 'running') updateObjectives("tick");
      // A finished run keeps its result and replay hint on screen.
      if (phase === 'running') syncHud();
      justPressed.clear();
    }
    addUpdateCallback?.(tick);
    const audio = typeof makeAudio === "function" ? makeAudio() : null;

    const session = {
      /** The session's sound: effects, music and the mute switch. Null in a silent runtime. */
      audio,
      /** Plays one of the engine's effects by name: session.sound('hit', { volume, pitch }). The standard events already play theirs. */
      sound(name, options) {
        // A game is never stopped by a sound it asked for by the wrong name.
        try { audio?.play(name, options); } catch (error) { console.warn(`[GAME] ${error.message}`); }
        return session;
      },
      /** Changes the music: session.music({ mood: 'tense' }), or session.music(false) for none. */
      music(options = {}) { options === false ? audio?.stopMusic() : audio?.music(options); return session; },
      spec,
      state,
      objectives,
      actors,
      triggers,
      levels,
      interactions,
      solids: collisions.solids,
      solid: (id, object, options) => collisions.add(id, object, options),
      /**
       * A loose thing: a crate, a barrel, a ball, a piece of debris. In a game made with `physics: 'realistic'` it is
       * a rigid body with the shape, weight, grip and bounce of what it is (`options`: shape, material, mass,
       * friction, restitution, type, levelId; see gamePhysics.js). In any other game it is a solid that stays put.
       */
      body(id, object, options = {}) {
        if (!id || !object?.isObject3D) throw new Error("GAME.body requires an id and THREE.Object3D");
        const entry = { id, object, options: { ...options } };
        loose.set(id, entry);
        if (world) adopt(entry); else collisions.add(id, object, { levelId: options.levelId });
        return entry;
      },
      /**
       * The physics of this game. `mode` is 'realistic' or 'arcade'; `ready` resolves once loose things are simulated
       * (at once, with null, in an arcade game); `live` says whether they are now. The rest act on loose things and
       * do nothing in an arcade game: `impulse(id, [x, y, z])` in N·s, `launch(id, [x, y, z])` in m/s, `strike` and
       * `blast` (gamePhysics.js), and `stats` for what the world holds.
       */
      physics: {
        mode: realistic ? "realistic" : "arcade",
        ready: null,
        get live() { return !!world; },
        get stats() { return world?.stats ?? null; },
        get bodies() { return world?.bodies ?? new Map(); },
        impulse: (id, vector, at) => world?.impulse(id, vector, at) ?? false,
        launch: (id, velocity, spin) => world?.launch(id, velocity, spin) ?? false,
        strike: (origin, facing, reach, arc, strength) => world?.strike(origin, facing, reach, arc, strength) ?? [],
        blast: (centre, radius, strength) => world?.blast(centre, radius, strength) ?? [],
      },
      /**
       * The land under the game, once its ground has been shaped: (x, z, near) => height, with `rise` (terrain.js).
       * Called by the viewer after the scene is finished, when everything standing on the land has been moved with it:
       * where each actor stands now is where it starts again.
       */
      terrain(sampler) {
        land = typeof sampler?.rise === "function" ? sampler : null; groundKey++;
        for (const actor of actors.values()) { actor.spawn = actor.object.position.clone(); actor.rose = undefined; if (actor.combat) actor.combat.home = null; }
        // So does each loose thing: it was moved with the land, and a body left where it was would pull it back.
        if (world) for (const entry of loose.values()) adopt(entry);
        return session;
      },
      /** Height the player stands on: a number or (x, z) => y, optionally for one level. */
      ground(height, levelId = "") {
        if (typeof height !== "function" && !Number.isFinite(height)) throw new Error("GAME.ground requires a height or a (x, z) => height function");
        grounds.set(levelId, height); groundKey++;
        const player = actors.get("player");
        if (player) player.gravity = true;
        return session;
      },
      input: {
        down: actionDown,
        pressed: actionPressed,
        axis(negative, positive) {
          return Number(actionDown(positive)) - Number(actionDown(negative));
        },
      },
      agent(options = {}) {
        autonomous = {
          enabled: true,
          companionId: String(options.companionId || "companion"),
          damage: Number(options.damage || 25),
        };
        emit("agent-start", { ...autonomous });
        return session;
      },
      stopAgent() {
        if (autonomous) emit("agent-stop", { ...autonomous });
        autonomous = null;
        return session;
      },
      get agentic() {
        return autonomous ? { ...autonomous } : null;
      },
      get phase() { return phase; },
      on(type, listener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(listener);
        return () => listeners.get(type)?.delete(listener);
      },
      emit(type, detail = {}) {
        emit(type, detail);
        updateObjectives(type, detail);
      },
      start() {
        if (phase === "running") return session;
        phase = "running";
        startedAt = now();
        startLevelId = session.activeLevelId;
        updateCamera(0, true);
        hud ||= createHud();
        syncHud(spec.startMessage || "");
        emit("start", { startedAt });
        return session;
      },
      get cameraMode() { return cameraMode; },
      setCameraMode(mode) {
        if (!['first', 'third'].includes(mode)) throw Error('Unknown camera mode');
        cameraMode = mode;
        const player = actors.get('player');
        if (player) player.object.visible = mode === 'first' ? false : player.spawnVisible;
        updateCamera(0, true);
      },
      framePlayer() { updateCamera(0, true); },
      /**
       * Shakes the view: `strength` metres at its worst, dying away over `seconds`. It is laid over the camera and
       * never moves it for good; a weaker shake does not replace a stronger one still running. Nothing happens for a
       * player who asked for reduced motion.
       */
      shake(strength = .12, seconds = .3) {
        if (!(strength > 0) || !(seconds > 0) || calm()) return session;
        const running = shaking ? shaking.strength * (1 - shaking.clock / shaking.seconds) ** 2 : 0;
        if (strength >= running) shaking = { strength: Math.min(strength, 1), seconds: Math.min(seconds, 3), clock: 0 };
        return session;
      },
      /**
       * Keeps an actor in frame with the player: session.lockOn('guard'), and session.lockOn(null) to let go.
       * Returns whether it is locked. Let go of by itself when the target is defeated, or stays hidden for `forget` seconds.
       */
      lockOn(id = null, { forget = 3 } = {}) {
        const actor = id == null ? null : actors.get(id);
        if (lock && lock.actor !== actor) unlock("cleared");
        if (!actor || actor.id === "player" || actor.health === 0 || actor.collected || !shown(actor.object)) return false;
        if (!lock) { lock = { actor, forget: forget > 0 ? forget : 3, unseen: 0 }; emit("lock-on", { actor }); }
        return true;
      },
      get lockedOn() { return lock?.actor.id ?? null; },
      pause() {
        if (phase !== "running") return;
        phase = "paused";
        onBlur();
        syncHud("Paused");
        emit("pause");
      },
      resume() {
        if (phase !== "paused" && phase !== "ready") return;
        phase = "running";
        syncHud();
        emit("resume");
      },
      restart() {
        for(const key of Object.keys(state))delete state[key];
        Object.assign(state, structuredClone(initialState));
        pressed.clear(); justPressed.clear(); checkpoints.clear();
        startedAt = now();
        objectives.forEach((objective) => {
          objective.progress = 0;
          objective.complete = false;
        });
        clearGroups.forEach((group) => { group.complete = false; });
        shaking = null;
        if (lock) unlock("cleared");
        for (const actor of actors.values()) {
          // A swing in progress gives the pose and the colours back before the spawn is restored over them.
          settle(actor);
          if (actor.combat) Object.assign(actor.combat, { swings: 0, ready: {}, home: null, leashed: false });
          if (actor.spawn) actor.object.position.copy(actor.spawn);
          if (actor.spawnQuaternion) actor.object.quaternion.copy(actor.spawnQuaternion);
          if (actor.spawnScale) actor.object.scale.copy(actor.spawnScale);
          actor.object.visible = actor.spawnVisible;
          actor.health = actor.maxHealth;
          actor.collected = false;
          actor.lastHit = undefined; actor.vy = 0; actor.fell = false; actor.rose = undefined; actor.knock = null;
          if (actor.behavior) actor.behavior.index = 0;
        }
        for(const trigger of triggers.values()){trigger.fired=false;trigger.lastFired=undefined;}
        // Everything loose goes back to where it was declared, at rest.
        world?.reset();
        if(startLevelId)session.goToLevel(startLevelId);
        phase = "running";
        session.setCameraMode(cameraMode);
        syncHud();
        emit("restart");
      },
      actor(id, object, options = {}) {
        if (!id || !object?.isObject3D) throw new Error("GAME.actor requires an id and THREE.Object3D");
        const actor = {
          id,
          object,
          health: options.health ?? 100,
          maxHealth: options.health ?? 100,
          spawn: object.position.clone(),
          spawnQuaternion: object.quaternion.clone(),
          spawnScale: object.scale.clone(),
          spawnVisible: object.visible,
          ...options,
          tags: new Set(options.tags || []),
        };
        actors.set(id, actor);
        if (fights(actor.behavior)) mind(actor);
        return actor;
      },
      player(object, options = {}) {
        const health=options.health??state.health;
        if(!Number.isFinite(health)||health<=0)throw Error('GAME player health must be a positive finite number');
        const cameraOffset=options.cameraOffset==null?undefined:finiteVector(options.cameraOffset,'cameraOffset');
        // The actor, HUD and restart snapshot must use the same health scale.
        state.health=health;initialState.health=health;
        state.maxHealth=health;initialState.maxHealth=health;
        const jump=options.jump??0;
        if(!Number.isFinite(jump)||jump<0)throw Error('GAME player jump must be a non-negative height in metres');
        // Space jumps when the player can jump, so it must stop doubling as the interact key.
        if(jump>0&&!spec.input?.action)inputMap.action=inputMap.action.filter(code=>code!=='Space');
        return session.actor("player", object, { tags: ["player"], ...options,health,cameraOffset,jump,gravity:options.gravity??(jump>0||grounds.size>0),grounded:true,vy:0 });
      },
      trigger(id, object, options = {}) {
        const trigger = { id, object, radius: 1, once: true, fired: false, ...options };
        triggers.set(id, trigger);
        return trigger;
      },
      interaction(sourceId, targetId, options = {}) {
        const key = `${sourceId}:${targetId}`;
        interactions.set(key, { sourceId, targetId, type: "activates", amount: 1, ...options });
        return interactions.get(key);
      },
      interact(sourceId, targetId) {
        const interaction = interactions.get(`${sourceId}:${targetId}`);
        if (!interaction) return false;
        if (interaction.type === "collects") session.collect(targetId, interaction.amount);
        if (interaction.type === "damages") session.damage(targetId, interaction.amount, sourceId);
        if (interaction.type === "unlocks") {
          actors.get(targetId)?.object?.traverse?.((node) => { node.visible = true; });
        }
        interaction.onInteract?.(session, interaction);
        session.emit("interaction", interaction);
        return true;
      },
      level(id, object, options = {}) {
        if (!id || !object?.isObject3D) {
          throw new Error("GAME.level requires an id and THREE.Object3D");
        }
        const level = { id, object, ...options,entry:options.entry==null?new THREE.Vector3():finiteVector(options.entry,'level entry') };
        levels.set(id, level);
        object.visible = levels.size === 1;
        if(levels.size===1)session.activeLevelId=id;
        return level;
      },
      goToLevel(id) {
        const next = levels.get(id);
        if (!next) throw new Error(`Unknown game level ${id}`);
        for (const level of levels.values()) level.object.visible = level.id === id;
        const player = actors.get("player");
        if (player) {
          // A player placed in level one must not disappear with that level.
          if (player.object.parent !== next.object) next.object.attach(player.object);
          if (next.entry) player.object.position.copy(next.entry);
          player.vy = 0; player.grounded = true; player.fell = false; player.knock = null;
        }
        session.activeLevelId = id;
        updateCamera(0, true);
        emit("level-change", { id, level: next });
        return next;
      },
      activeLevelId: null,
      collect(id, amount = 1, tag = "collectible") {
        const actor = actors.get(id);
        if (!actor || actor.collected) return false;
        actor.collected = true;
        actor.object.visible = false;
        state.score += actor.score || amount;
        session.emit("collect", { id, tag, amount });
        return true;
      },
      damage(id, amount, source = null) {
        const actor = actors.get(id);
        if (!actor) return 0;
        actor.health = clamp(actor.health - amount, 0, actor.maxHealth);
        if (id === "player") state.health = actor.health;
        emit("damage", { actor, amount, source });
        // A blow is felt: small, over in a moment, and laid over the view rather than moving it.
        if (id === "player" && amount > 0) session.shake(Math.min(.16, .05 + .3 * amount / (actor.maxHealth || 100)), .25);
        if (actor.combat && actor.health > 0 && amount > 0) flinch(actor, source);
        if (actor.health === 0) {
          if (actor.combat) settle(actor, "defeated");
          if (lock?.actor === actor) unlock("defeated");
          actor.object.visible = false;
          if (id === "player") session.lose("You were defeated");
          emit("defeat", { actor, tag: [...actor.tags][0] });
          updateObjectives("defeat", { tag: [...actor.tags][0] });
        }
        return actor.health;
      },
      score(amount, reason = "") {
        state.score += amount;
        emit("score", { amount, reason, score: state.score });
        updateObjectives("score");
        return state.score;
      },
      checkpoint(id) {
        const player = actors.get("player");
        checkpoints.set(id, {
          state: structuredClone(state),
          position: player?.object.position.clone(),
        });
      },
      restore(id) {
        const point = checkpoints.get(id);
        if (!point) return false;
        Object.assign(state, structuredClone(point.state));
        if (point.position && actors.get("player")) { actors.get("player").object.position.copy(point.position); actors.get("player").rose = undefined; }
        syncHud();
        return true;
      },
      win(message = spec.winMessage || "Objective complete") {
        if (phase === "won" || phase === "lost" || disposed) return;
        phase = "won";
        syncHud(`${message} · Press R to play again`);
        emit("win", { score: state.score, elapsed: state.elapsed });
      },
      lose(message = spec.loseMessage || "Run ended") {
        if (phase === "lost" || phase === "won" || disposed) return;
        phase = "lost";
        syncHud(`${message} · Press R to try again`);
        emit("lose", { score: state.score, elapsed: state.elapsed });
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        phase = "disposed";
        eventTarget?.removeEventListener?.("keydown", onKeyDown);
        eventTarget?.removeEventListener?.("keyup", onKeyUp);
        eventTarget?.removeEventListener?.("blur", onBlur);
        onPointerUp();
        canvas?.removeEventListener?.('pointerdown', onPointerDown);
        canvas?.removeEventListener?.('pointermove', onPointerMove);
        canvas?.removeEventListener?.('pointerup', onPointerUp);
        canvas?.removeEventListener?.('pointercancel', onPointerUp);
        if (controls && previousControls) Object.assign(controls, previousControls);
        const player = actors.get('player');
        if (player) player.object.visible = player.spawnVisible;
        // No ring, pose or warmth of a wind-up outlives the game that drew it.
        for (const actor of actors.values()) untelegraph(actor);
        ringLooks?.forEach((material) => material.dispose());
        ringLooks = null; shaking = null; lock = null;
        hud?.remove();
        audio?.dispose();
        listeners.clear();
        actors.clear();
        triggers.clear();
        interactions.clear();
        levels.clear(); checkpoints.clear(); collisions.clear(); grounds.clear(); land = null;
        world?.dispose(); world = null; loose.clear(); sights.clear();
        sessions.delete(session);
        if (active === session) active = null;
      },
    };

    // Every game sounds: its events play effects, and music in the mood of its own words loops under them.
    audio?.bind(session, { title: spec.title, mood: spec.music?.mood ?? spec.mood,
      about: [spec.description, spec.startMessage, ...(Array.isArray(spec.objectives) ? spec.objectives.map(objective => objective?.label) : [])].filter(Boolean).join('. ') });
    session.physics.ready = !realistic ? Promise.resolve(null) : Promise.resolve().then(loadPhysics).then((module) => module.createGamePhysics({ THREE, quality, gravity: spec.gravity })).then((made) => {
      if (disposed) { made.dispose(); return null; }
      world = made;
      for (const entry of loose.values()) adopt(entry);
      emit("physics", { physics: session.physics });
      return session.physics;
    }).catch((error) => {
      // The game goes on as an arcade one: its loose things stay solids.
      console.warn(`[GAME] physics could not start: ${error?.message ?? error}`);
      return null;
    });
    session.setQuality = (level) => { world?.setQuality(level); return session; };
    sessions.add(session);
    active = session;
    return session;
  }

  return {
    create,
    validate: validateGameSpec,
    get active() { return active; },
    get quality() { return quality; },
    /** The viewer's quality ('low', 'medium', 'high', 'ultra'): how many loose things may move at once. */
    setQuality(level) {
      quality = level;
      for (const session of sessions) session.setQuality(level);
    },
    dispose() {
      for (const session of [...sessions]) session.dispose();
    },
  };
}
