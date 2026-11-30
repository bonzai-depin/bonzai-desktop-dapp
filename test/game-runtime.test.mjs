import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  createGameRuntime,
  validateGeneratedGameCode,
  validateGameSpec,
} from "../src/components/gen3d/gameRuntime.js";

function keyEvent(type, code) {
  const event = new Event(type);
  Object.defineProperty(event, "code", { value: code });
  return event;
}

test("game specifications fail before runtime creation when objectives are malformed", () => {
  const result = validateGameSpec({
    title: "Test",
    objectives: [{ id: "goal", type: "unknown" }],
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /unsupported/);
});

test("generated game gate rejects scenes that only look playable", () => {
  const result = validateGeneratedGameCode(`
    const game = GAME.create({ title: "Arena", objectives: [] });
    game.start();
  `);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, [
    "a registered player",
    "at least one objective",
    "an interaction or trigger",
    "a fail path",
  ]);
});

test("player input, collection and required objectives form a complete game loop", () => {
  let update;
  const events = new EventTarget();
  const runtime = createGameRuntime({
    THREE,
    eventTarget: events,
    addUpdateCallback(callback) {
      update = callback;
    },
  });
  const game = runtime.create({
    title: "Relic Run",
    objectives: [
      { id: "relics", type: "collect", label: "Collect two relics", target: 2, tag: "relic" },
    ],
  });
  const player = new THREE.Group();
  game.player(player, { speed: 4, camera: false });
  game.actor("relic-a", new THREE.Group(), { score: 10 });
  game.actor("relic-b", new THREE.Group(), { score: 10 });
  game.start();

  events.dispatchEvent(keyEvent("keydown", "KeyW"));
  update({ deltaTime: 0.25, time: 1 });
  events.dispatchEvent(keyEvent("keyup", "KeyW"));
  assert.equal(player.position.z, -0.2);

  assert.equal(game.collect("relic-a", 1, "relic"), true);
  assert.equal(game.phase, "running");
  assert.equal(game.collect("relic-b", 1, "relic"), true);
  assert.equal(game.phase, "won");
  assert.equal(game.state.score, 20);
});

test("creating a new session disposes the previous session and its input", () => {
  const events = new EventTarget();
  const runtime = createGameRuntime({ THREE, eventTarget: events });
  const first = runtime.create({ title: "First" });
  const second = runtime.create({ title: "Second" });
  assert.equal(first.phase, "disposed");
  assert.equal(runtime.active, second);
  runtime.dispose();
  assert.equal(second.phase, "disposed");
  assert.equal(runtime.active, null);
});

test("ordered levels switch visibility and move the player to the level entry", () => {
  const runtime = createGameRuntime({ THREE, eventTarget: new EventTarget() });
  const game = runtime.create({ title: "World" });
  const player = new THREE.Group();
  game.player(player);
  const first = new THREE.Group();
  const second = new THREE.Group();
  game.level("one", first, { entry: new THREE.Vector3(0, 0, 0) });
  game.level("two", second, { entry: new THREE.Vector3(4, 0, -2) });
  game.goToLevel("two");
  assert.equal(first.visible, false);
  assert.equal(second.visible, true);
  assert.deepEqual(player.position.toArray(), [4, 0, -2]);
});

test("a companion autonomously reaches and collects objective actors", () => {
  let update;
  const runtime = createGameRuntime({
    THREE,
    eventTarget: new EventTarget(),
    addUpdateCallback(callback) { update = callback; },
  });
  const game = runtime.create({
    title: "Agent run",
    objectives: [{ id: "relic", type: "collect", label: "Relic", target: 1, tag: "relic" }],
  });
  const player = new THREE.Group();
  const relic = new THREE.Group();
  relic.position.set(0.4, 0, 0);
  game.player(player, { speed: 4, camera: false });
  game.actor("relic", relic, { tags: ["relic"], radius: 0.1 });
  game.agent({ companionId: "aurore" }).start();
  for (let index = 0; index < 10 && game.phase === "running"; index += 1) {
    update({ deltaTime: 0.05, time: index * 0.05 });
  }
  assert.equal(game.phase, "won");
  assert.equal(game.agentic.companionId, "aurore");
});

test("authored object interactions execute through the runtime graph", () => {
  const runtime = createGameRuntime({ THREE, eventTarget: new EventTarget() });
  const game = runtime.create({
    title: "Interaction graph",
    objectives: [{ id: "relic", type: "collect", label: "Relic", target: 1 }],
  });
  game.player(new THREE.Group());
  game.actor("relic", new THREE.Group());
  game.interaction("player", "relic", { type: "collects", amount: 1 });
  game.start();
  assert.equal(game.interact("player", "relic"), true);
  assert.equal(game.actors.get("relic").object.visible, false);
  assert.equal(game.phase, "won");
});

test("level clear groups support alternate conditions and advance the campaign", () => {
  const runtime = createGameRuntime({ THREE, eventTarget: new EventTarget() });
  const game = runtime.create({
    title: "Campaign",
    objectives: [
      { id: "relic", type: "collect", label: "Find the relic", target: 1, tag: "relic" },
      { id: "score", type: "score", label: "Score 10", target: 10 },
      { id: "final", type: "score", label: "Score 20", target: 20 },
    ],
    clearGroups: [
      { id: "one", mode: "any", objectiveIds: ["relic", "score"], nextLevelId: "two" },
      { id: "two", mode: "all", objectiveIds: ["final"] },
    ],
  });
  game.player(new THREE.Group());
  game.level("one", new THREE.Group());
  game.level("two", new THREE.Group());
  game.actor("relic", new THREE.Group());
  game.goToLevel("one");
  game.start();

  game.collect("relic", 1, "relic");
  assert.equal(game.activeLevelId, "two");
  assert.equal(game.phase, "running");
  game.score(19);
  assert.equal(game.phase, "won");
});

// Shared harness for the behaviours below: a session whose update loop is driven by the test.
function session(spec = {}) {
  let update;
  const events = new EventTarget();
  const runtime = createGameRuntime({ THREE, eventTarget: events, addUpdateCallback(callback) { update = callback; } });
  const game = runtime.create({ title: "Arena", objectives: [{ id: "end", type: "custom", label: "End", event: "end" }], ...spec });
  const body = () => new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6).translate(0, 0.8, 0));
  const run = (seconds, step = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += step) update({ deltaTime: step, time: t }); };
  const key = (type, code) => events.dispatchEvent(keyEvent(type, code));
  return { game, body, run, key };
}

test("an enemy with a chase behaviour pursues the player and hurts on contact once per cooldown", () => {
  // Enemies used to stand still and never hurt the player, so a placed enemy was scenery.
  const { game, body, run } = session();
  game.player(body(), { speed: 4, camera: false });
  const enemy = body();
  enemy.position.set(6, 0, 0);
  game.actor("guard", enemy, { tags: ["enemy"], behavior: { type: "chase", speed: 3, range: 10 }, contactDamage: 20, contactCooldown: 1 });
  game.start();
  run(1);
  assert.ok(enemy.position.x < 3.1 && enemy.position.x > 2.9, "the enemy closes the distance at its own speed");
  assert.equal(game.state.health, 100);
  run(2.5);
  assert.equal(game.state.health, 60, "two seconds in contact is two hits, not one hit per frame");
});

test("an enemy outside its range leaves the player alone", () => {
  const { game, body, run } = session();
  game.player(body(), { camera: false });
  const enemy = body();
  enemy.position.set(30, 0, 0);
  game.actor("guard", enemy, { behavior: { type: "chase", speed: 3, range: 10 }, contactDamage: 20 });
  game.start();
  run(2);
  assert.equal(enemy.position.x, 30);
});

test("a pickup is collected by walking over it and a healing pickup restores health", () => {
  // Collecting used to need the interact key within two metres; a pickup the player walks through was ignored.
  const { game, body, run, key } = session({ objectives: [{ id: "gems", type: "collect", label: "Gems", target: 1, tag: "collectible" }, { id: "end", type: "custom", label: "End", event: "end" }] });
  const player = body();
  game.player(player, { speed: 4, camera: false });
  const gem = body(), orb = body();
  gem.position.set(0, 0, -3); orb.position.set(0, 0, -6);
  game.actor("gem", gem, { tags: ["collectible"], pickup: true });
  game.actor("orb", orb, { tags: ["buff"], pickup: true, heal: 30 });
  game.start();
  game.damage("player", 50);
  key("keydown", "KeyW");
  run(1);
  assert.equal(gem.visible, false);
  assert.equal(game.objectives[0].complete, true);
  run(1);
  assert.equal(game.state.health, 80);
});

test("actors of a hidden level neither collect nor attack", () => {
  const { game, body, run } = session();
  const first = new THREE.Group(), second = new THREE.Group();
  game.level("one", first); game.level("two", second);
  game.player(body(), { camera: false });
  const gem = body(), guard = body();
  second.add(gem, guard);
  game.actor("gem", gem, { pickup: true });
  game.actor("guard", guard, { contactDamage: 50 });
  game.start();
  run(1);
  assert.equal(gem.visible, true);
  assert.equal(game.state.health, 100);
});

test("a repeating trigger with a cooldown fires once per interval while the player stands in it", () => {
  // A trap compiled without a cooldown removed its damage every frame: 20 damage became instant defeat.
  const { game, body, run } = session();
  game.player(body(), { camera: false });
  let hits = 0;
  game.trigger("spikes", new THREE.Group(), { radius: 1, once: false, cooldown: 1, onEnter: () => { hits++; } });
  game.start();
  run(2.5);
  assert.equal(hits, 3);
  game.restart();
  run(0.1);
  assert.equal(hits, 4, "a restart clears the cooldown");
});

test("the player jumps with Space, lands again, and Space stops doubling as interact", () => {
  const { game, body, run, key } = session();
  const player = body();
  game.player(player, { camera: false, jump: 1.2 });
  let interactions = 0;
  const lever = body();
  lever.position.set(1, 0, 0);
  game.actor("lever", lever);
  game.interaction("player", "lever", { onInteract: () => { interactions++; } });
  game.start();
  run(0.1);
  key("keydown", "Space");
  let apex = 0;
  for (let i = 0; i < 90; i++) { run(1 / 60); apex = Math.max(apex, player.position.y); }
  key("keyup", "Space");
  assert.ok(Math.abs(apex - 1.2) < 0.08, `apex ${apex} should match the requested jump height`);
  assert.equal(player.position.y, 0);
  assert.equal(interactions, 0);
  key("keydown", "KeyE");
  run(0.05);
  assert.equal(interactions, 1);
});

test("the player follows registered ground and falling out of the world is reported once", () => {
  const { game, body, run, key } = session({ killY: -5 });
  const player = body();
  game.ground((x, z) => z < -4 ? -100 : -z * 0.5);
  game.player(player, { speed: 4, camera: false });
  let falls = 0;
  game.on("fall", () => { falls++; });
  game.start();
  key("keydown", "KeyW");
  run(0.5);
  assert.ok(Math.abs(player.position.y - 1) < 0.05, "two metres forward on a 1:2 slope is one metre up");
  run(3);
  assert.equal(falls, 1);
});

test("declared boxes let one object carry many colliders for the player and for enemies", () => {
  // A merged or instanced level mesh has one envelope; measuring it would seal every doorway.
  const { game, body, run, key } = session();
  const level = new THREE.Group(), player = body(), enemy = body();
  game.level("one", level);
  game.solid("west", level, { levelId: "one", box: [-5, 0, -10, -4, 3, 10] });
  game.solid("east", level, { levelId: "one", box: [4, 0, -10, 5, 3, 10] });
  enemy.position.set(8, 0, 0);
  game.player(player, { speed: 4, camera: false });
  game.actor("guard", enemy, { behavior: { type: "chase", speed: 3, range: 20 } });
  game.start();
  key("keydown", "KeyA");
  run(3);
  assert.ok(player.position.x > -4 && player.position.x < -3.6, `player stops at the west wall, got ${player.position.x}`);
  assert.ok(enemy.position.x >= 5, "the enemy cannot pass the east wall either");
  assert.throws(() => game.solid("bad", level, { box: [0, 0, 0, 1, 1] }), /six finite numbers/);
});

test("a finished run restarts from the keyboard", () => {
  // Nothing else in the interface restarts a game after a win or a defeat.
  const { game, body, run, key } = session();
  game.player(body(), { camera: false });
  game.start();
  game.damage("player", 100);
  assert.equal(game.phase, "lost");
  key("keydown", "KeyR");
  assert.equal(game.phase, "running");
  assert.equal(game.state.health, 100);
  key("keyup", "KeyR");
  run(0.1);
  key("keydown", "KeyR");
  assert.equal(game.phase, "running", "R does nothing during a run");
});

test('playtest owns a framed camera, supports both views and restores editor controls', () => {
  let update;
  const events = new EventTarget(), canvas = new EventTarget();
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 1000);
  camera.position.set(500, 100, 500);
  const controls = { enabled: true, autoRotate: true, target: new THREE.Vector3() };
  const runtime = createGameRuntime({ THREE, camera, controls, eventTarget: events,
    renderer: { domElement: canvas }, addUpdateCallback: cb => { update = cb; } });
  const game = runtime.create({ title: 'Camera test' });
  const player = new THREE.Group(); player.position.set(10, 0, -10);
  game.player(player, { speed: 4 }); game.start();
  assert.ok(camera.position.distanceTo(player.position) < 8);
  assert.equal(controls.enabled, false);
  assert.equal(controls.autoRotate, false);
  const target = player.position.clone().add(new THREE.Vector3(0, 1.35, 0));
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).dot(target.sub(camera.position).normalize()) > .999);
  game.setCameraMode('first');
  assert.equal(player.visible, false);
  assert.ok(Math.abs(camera.position.y - 1.35) < .001);
  const pointer = (type, props) => { const e = new Event(type); Object.assign(e, props); canvas.dispatchEvent(e); };
  pointer('pointerdown', { pointerId: 1, button: 0 });
  pointer('pointermove', { pointerId: 1, movementX: 100, movementY: 0 });
  events.dispatchEvent(keyEvent('keydown', 'KeyW'));
  update({deltaTime:.1,time:1});
  assert.ok(player.position.x > 10, 'forward follows the direction the player is looking');
  assert.ok(player.position.z < -10);
  game.setCameraMode('third'); assert.equal(player.visible, true);
  game.dispose(); assert.equal(controls.enabled, true); assert.equal(controls.autoRotate, true);
});

test('a placed player survives level changes and first-person restart stays unobstructed', () => {
  const runtime=createGameRuntime({THREE,addUpdateCallback(){}});
  const game=runtime.create({title:'Two levels'});
  const first=new THREE.Group(),second=new THREE.Group(),player=new THREE.Group();
  first.add(player);game.player(player);
  game.level('first',first,{entry:new THREE.Vector3(1,0,1)});
  game.level('second',second,{entry:new THREE.Vector3(4,0,4)});
  game.goToLevel('first');game.start();game.setCameraMode('first');
  game.goToLevel('second');
  assert.equal(first.visible,false);assert.equal(player.parent,second);
  assert.deepEqual(player.position.toArray(),[4,0,4]);
  game.restart();
  assert.equal(player.parent,first);assert.equal(player.visible,false);
  runtime.dispose();
});

// ── Collision glitches ───────────────────────────────────────────────────────

const slab = (x, y, z, w, h, d) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); mesh.position.set(x, y, z); return mesh; };

test("stairs are walked up: what is no higher than a step lifts the player instead of stopping them", () => {
  // Every solid was a wall to the feet, so a doorstep, a kerb or a flight of stairs could only be jumped.
  const { game, body, run, key } = session();
  const player = body();
  game.ground(0);
  for (let i = 0; i < 4; i++) game.solid(`stair-${i}`, slab(-2 - i * .6, (i + 1) * .125, 0, .6, (i + 1) * .25, 4));
  game.solid("crate", slab(4, .5, 0, 1, 1, 4));
  game.player(player, { speed: 3, camera: false });
  game.start();
  key("keydown", "KeyA");
  run(1.2);
  key("keyup", "KeyA");
  assert.ok(Math.abs(player.position.y - 1) < 1e-6, `after four steps of 25 cm the feet are at ${player.position.y.toFixed(2)} m`);
  key("keydown", "KeyD");
  run(4);
  assert.ok(player.position.x < 3.21 && player.position.y === 0, "back down, and a crate a metre high still stops the walk");
});

test("a jump stops at what is overhead and never comes out on top of it", () => {
  // Rising to within a step of the top of a slab counted as standing on it: a jump under a low platform ended on the platform.
  const { game, body, run, key } = session();
  const player = body();
  game.ground(0);
  game.solid("slab", slab(0, 2.1, 0, 4, .2, 4));
  game.player(player, { camera: false, jump: 2 });
  game.start();
  run(.1);
  key("keydown", "Space");
  let apex = 0;
  for (let i = 0; i < 120; i++) { run(1 / 60); apex = Math.max(apex, player.position.y); }
  assert.ok(apex <= .4 + 1e-6, `the head (1.6 m) went ${(apex + 1.6 - 2).toFixed(2)} m into a slab whose underside is at 2 m`);
  assert.equal(player.position.y, 0, "and the player is back on the floor, not on the slab");
});

test("a jump is as high on a slow machine as on a fast one", () => {
  // The fall was added up frame by frame, so at 20 frames a second a jump was 15 % lower and a ledge out of reach.
  const apex = (step) => {
    const { game, body, run, key } = session();
    const player = body();
    game.player(player, { camera: false, jump: 1.1 });
    game.start();
    run(step, step);
    key("keydown", "Space");
    let top = 0;
    for (let t = 0; t < 1.5; t += step) { run(step, step); top = Math.max(top, player.position.y); }
    return top;
  };
  const fast = apex(1 / 120), slow = apex(1 / 20);
  assert.ok(Math.abs(fast - 1.1) < .01, `at 120 frames a second the jump reached ${fast.toFixed(3)} m`);
  assert.ok(Math.abs(slow - fast) < .03, `at 20 frames a second it reached ${slow.toFixed(3)} m, against ${fast.toFixed(3)} m`);
});

test("two enemies after the same player do not end up in the same place, and the player cannot walk through one", () => {
  // They stopped at the same distance on the same line: one enemy drawn twice, flickering through itself.
  const { game, body, run, key } = session();
  const player = body(), first = body(), second = body(), guard = body();
  first.position.set(6, 0, 0); second.position.set(7.5, 0, 0); guard.position.set(-3, 0, 0);
  game.player(player, { speed: 4, camera: false });
  game.actor("first", first, { behavior: { type: "chase", speed: 3, range: 20 } });
  game.actor("second", second, { behavior: { type: "chase", speed: 3, range: 20 } });
  game.actor("guard", guard, { behavior: { type: "chase", speed: 0, range: 0 } });
  game.start();
  run(4);
  const apart = first.position.distanceTo(second.position);
  assert.ok(apart > .8, `the two stand ${apart.toFixed(2)} m apart`);
  assert.ok(first.position.length() < 1.2 && second.position.length() < 2.2, "and both still came for the player");
  key("keydown", "KeyA");
  run(3);
  assert.ok(player.position.x > guard.position.x, `the player walked through the guard to ${player.position.x.toFixed(2)}`);
  assert.equal(guard.position.x, -3, "who was not shoved along either");
});

test("an enemy that rounds the end of a wall does not cut through its corner", () => {
  // Turning made its box wider, the wider box reached into the wall, and a wall that a body already overlapped
  // stopped nothing: a chaser following a player past the end of a wall came through the wall, 43 cm deep.
  const { game, body, run, key } = session();
  const level = new THREE.Group(), player = body(), chaser = body();
  game.level("one", level);
  game.solid("wall", level, { levelId: "one", box: [2, 0, -1, 2.5, 3, 6] });
  chaser.position.set(7, 0, 1);
  game.player(player, { speed: 4, camera: false });
  game.actor("chaser", chaser, { behavior: { type: "chase", speed: 2.5, range: 20, stop: .5 } });
  game.start();
  let deepest = 0;
  const watch = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      run(1 / 60);
      // How far the body (60 cm square) reaches into the wall, on the ground plane.
      const inX = Math.min(chaser.position.x + .3 - 2, 2.5 - (chaser.position.x - .3)), inZ = Math.min(chaser.position.z + .3 + 1, 6 - (chaser.position.z - .3));
      deepest = Math.max(deepest, Math.min(inX, inZ));
    }
  };
  watch(1); key("keydown", "KeyW"); watch(1.5); key("keyup", "KeyW"); key("keydown", "KeyD"); watch(1); key("keyup", "KeyD"); watch(4);
  assert.ok(deepest < 1e-3, `the chaser was ${(deepest * 100).toFixed(1)} cm inside the wall on its way round`);
  assert.ok(chaser.position.distanceTo(player.position) < .6, "and it still reached the player");
});
