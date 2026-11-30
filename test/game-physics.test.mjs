// Optional, realistic physics for games (gamePhysics.js, switched on by `physics: 'realistic'`).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { createGameRuntime } from "../src/components/gen3d/gameRuntime.js";
import { BODY_LIMITS, SUBSTANCES, createGamePhysics, shapeOf, substanceOf } from "../src/components/gen3d/gamePhysics.js";
import { addLevel, addObjectAsset, compileGameProject, createGameProject, placeObject, setGamePhysics } from "../src/components/gen3d/gameProject.js";
import { addGamePieces } from "../src/components/gen3d/gameTemplates.js";
import { worldHelpers } from "../src/components/gen3d/worldKit.js";
import { levelEditingHelpers } from "../src/components/gen3d/levelEditing.js";
import { buildActor } from "../src/components/gen3d/actorKit.js";

function keyEvent(type, code) { const event = new Event(type); Object.defineProperty(event, "code", { value: code }); return event; }
// A session driven by the test, as in game-runtime.test.mjs. `loads` counts how often the physics code was asked for.
function session(spec = {}, options = {}) {
  let update, loads = 0;
  const events = new EventTarget();
  const runtime = createGameRuntime({ THREE, eventTarget: events, audio: null, addUpdateCallback(callback) { update = callback; },
    physics: () => { loads++; return import("../src/components/gen3d/gamePhysics.js"); }, ...options });
  const game = runtime.create({ title: "Yard", objectives: [{ id: "end", type: "custom", label: "End", event: "end" }], ...spec });
  const body = () => new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6).translate(0, 0.8, 0));
  const run = (seconds, step = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += step) update({ deltaTime: step, time: t }); };
  const key = (type, code) => events.dispatchEvent(keyEvent(type, code));
  return { runtime, game, body, run, key, loads: () => loads };
}
const named = (mesh, name, x, y, z) => { mesh.name = name; mesh.position.set(x, y, z); return mesh; };
const crate = (name, x, y, z, size = .8) => named(new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshStandardMaterial()), name, x, y, z);
const ball = (name, x, y, z, radius = .25) => named(new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), new THREE.MeshStandardMaterial()), name, x, y, z);
const slab = (x, y, z, w, h, d) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); mesh.position.set(x, y, z); return mesh; };
const about = (actual, expected, slack, message) => assert.ok(Math.abs(actual - expected) <= slack, `${message}: ${actual.toFixed(3)} for ${expected}`);

test("a game that did not ask for physics loads none of it, and its loose things are what they always were", async () => {
  // Physics is a megabyte and a half of WebAssembly: a game without it must not pay for it, in time or in memory.
  const { game, body, run, key, loads } = session();
  const player = body(), box = crate("crate", 3, .4, 0);
  game.player(player, { speed: 4, camera: false });
  game.body("crate", box);
  game.start();
  assert.equal(game.physics.mode, "arcade");
  assert.equal(await game.physics.ready, null);
  key("keydown", "KeyD"); run(2);
  assert.equal(loads(), 0, "the physics module was fetched for a game that never asked for it");
  assert.equal(game.physics.live, false);
  assert.deepEqual(box.position.toArray(), [3, .4, 0], "the crate stays where it was put");
  assert.ok(player.position.x < 2.31, "and stops the player as a solid does");
  assert.equal(game.physics.impulse("crate", [50, 0, 0]), false, "pushing it does nothing, and breaks nothing");
  // Nothing in the runtime names the module, or Rapier, except where it is asked for by a game.
  const source = readFileSync(new URL("../src/components/gen3d/gameRuntime.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^import[^\n]*(gamePhysics|rapier)/m);
  assert.match(source, /import\('\.\/gamePhysics\.js'\)/);
});

test("a crate pushed off a ledge falls and comes to rest on the ground", async () => {
  const { game, body, run, key, loads } = session({ physics: "realistic" });
  const player = body(), box = crate("crate", 2, 2.4, 0);
  game.ground(0);
  game.solid("ledge", slab(0, 1, 0, 6, 2, 4));
  player.position.set(0, 2, 0);
  game.player(player, { speed: 2.5, camera: false });
  game.body("crate", box);
  game.start();
  assert.equal(await game.physics.ready, game.physics, "the world of a game that asked for it is ready a moment after it starts");
  assert.equal(loads(), 1);
  run(.5);
  about(box.position.y, 2.4, .01, "the crate rests on the ledge");
  key("keydown", "KeyD"); run(1.25); key("keyup", "KeyD");
  assert.ok(player.position.x > 1.6 && player.position.x < 3 && player.position.y === 2, `the player pushed it along and is still on the ledge, at ${player.position.x.toFixed(2)}`);
  run(4);
  assert.ok(box.position.x > 3.3, `the crate went over the edge, to ${box.position.x.toFixed(2)}`);
  assert.ok(box.position.y > .35 && box.position.y < .6, `and lies on the ground, at ${box.position.y.toFixed(2)}`);
  const before = box.position.clone(); run(1);
  assert.ok(box.position.distanceTo(before) < 1e-6, "at rest");
  assert.equal(game.physics.stats.awake, 0, "and asleep, costing nothing");
});

test("a stack of crates stays standing", async () => {
  const { game, run } = session({ physics: "realistic" });
  game.ground(0);
  const stack = [0, 1, 2, 3, 4].map((i) => crate(`crate-${i}`, 0, .4 + i * .8, 0));
  stack.forEach((box, i) => game.body(`crate-${i}`, box));
  game.start(); await game.physics.ready;
  run(6);
  stack.forEach((box, i) => {
    about(box.position.y, .4 + i * .8, .03, `crate ${i} is at its height`);
    assert.ok(Math.hypot(box.position.x, box.position.z) < .03, `crate ${i} crept ${Math.hypot(box.position.x, box.position.z).toFixed(3)} m sideways`);
  });
  assert.equal(game.physics.stats.awake, 0, "the whole stack is asleep");
});

test("a ball bounces lower each time, and a crate hardly at all", async () => {
  const { game, run } = session({ physics: "realistic" });
  game.ground(0);
  const round = ball("ball", 0, 3, 0), box = crate("crate", 4, 3, 0, .5);
  game.body("ball", round); game.body("crate", box);
  game.start(); await game.physics.ready;
  const apexes = []; let last = round.position.y, rising = false, top = 0;
  for (let i = 0; i < 600; i++) {
    run(1 / 60);
    const y = round.position.y;
    if (y > last) { rising = true; top = y; } else if (rising) { apexes.push(top); rising = false; }
    last = y;
    if (i === 90) assert.ok(box.position.y < .5, `a wooden crate dropped from the same height is down, at ${box.position.y.toFixed(2)}`);
  }
  assert.ok(apexes.length >= 3, `the ball bounced ${apexes.length} times`);
  assert.ok(apexes[0] > 1.2 && apexes[0] < 2.6, `its first bounce reached ${apexes[0].toFixed(2)} m of the 3 it fell`);
  for (let i = 1; i < 4 && i < apexes.length; i++) assert.ok(apexes[i] < apexes[i - 1] - .02, `bounce ${i + 1} (${apexes[i].toFixed(2)} m) is not lower than bounce ${i} (${apexes[i - 1].toFixed(2)} m)`);
});

test("what a thing weighs, how it grips and how it bounces come from what it is made of and how large it is", async () => {
  const physics = await createGamePhysics({ THREE });
  const wooden = physics.add("crate", crate("crate", 0, 1, 0, 1)), small = physics.add("small", crate("small crate", 3, 1, 0, .5));
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .9, 16), new THREE.MeshStandardMaterial({ metalness: 1, roughness: .3 }));
  const steel = physics.add("drum", drum), rubber = physics.add("ball", ball("beach ball", 6, 1, 0));
  const rock = physics.add("rock", named(new THREE.Mesh(new THREE.DodecahedronGeometry(.4), new THREE.MeshStandardMaterial({ roughness: 1 })), "rubble", 9, 1, 0));
  assert.deepEqual([wooden.substance, steel.substance, rubber.substance, rock.substance], ["wood", "metal", "rubber", "stone"]);
  assert.deepEqual([wooden.shape, steel.shape, rubber.shape], ["box", "cylinder", "ball"]);
  about(wooden.mass, SUBSTANCES.wood.density, 1e-6, "a crate a metre each way");
  about(small.mass, wooden.mass / 8, 1e-6, "half the size is an eighth of the weight");
  about(steel.mass, SUBSTANCES.metal.density * Math.PI * .3 * .3 * .9, .5, "a drum weighs as a drum");
  assert.ok(rock.mass > wooden.mass / 2 && rubber.mass < 5, "stone is heavy for its size and a ball is light");
  assert.ok(rubber.restitution > .7 && wooden.restitution < .2 && rock.friction > rubber.restitution - 1);
  // What the author says wins over what the names say.
  const said = physics.add("said", crate("crate", 12, 1, 0), { material: "ice", mass: 12, shape: "ball" });
  assert.deepEqual([said.substance, said.mass, said.shape, said.friction], ["ice", 12, "ball", SUBSTANCES.ice.friction]);
  assert.equal(substanceOf(crate("oil drum", 0, 0, 0)), "metal");
  // A thing nobody named or tuned is taken for something that can be pushed; what its author called it is heard.
  const plain = () => new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8), new THREE.MeshStandardMaterial());
  assert.equal(substanceOf(plain()), "wood");
  assert.equal(substanceOf(plain(), { name: "Granite block" }), "stone");
  assert.equal(shapeOf(plain(), { name: "Powder keg" }), "cylinder");
  assert.equal(substanceOf(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 1 }))), "stone");
  assert.equal(shapeOf(crate("keg", 0, 0, 0)), "cylinder");
  // A thing too large to be loose is part of the level; one said to be loose is loose.
  assert.equal(physics.add("house", crate("shed", 20, 3, 0, 6)).dynamic, false);
  assert.equal(physics.add("giant", crate("giant crate", 30, 3, 0, 6), { type: "dynamic" }).dynamic, true);
  physics.dispose();
});

test("a light thing is pushed along, a heavy one stops the walk, and nothing is driven through a wall", async () => {
  const { game, body, run, key } = session({ physics: "realistic" });
  const player = body(), light = crate("crate", 2, .3, 0, .6), heavy = named(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()), "stone block", -2, .5, 0);
  game.ground(0);
  game.solid("wall", slab(6, 1.5, 0, .4, 3, 8));
  game.player(player, { speed: 3, camera: false });
  game.body("crate", light); game.body("block", heavy);
  game.start(); await game.physics.ready;
  run(.5);
  key("keydown", "KeyD"); run(1.5);
  assert.ok(light.position.x > 3.5, `the crate was pushed to ${light.position.x.toFixed(2)}`);
  assert.ok(player.position.x < light.position.x - .55, "and the player is behind it, not in it");
  run(4); key("keyup", "KeyD");
  // The wall's face is at 5.8: a crate 60 cm wide can come to 5.5 and no further, and the player stops behind it.
  assert.ok(light.position.x < 5.52, `the crate is at ${light.position.x.toFixed(2)}, in a wall whose face is at 5.8`);
  assert.ok(player.position.x < light.position.x - .55, `the player (${player.position.x.toFixed(2)}) walked into the crate (${light.position.x.toFixed(2)})`);
  key("keydown", "KeyA"); run(4); key("keyup", "KeyA");
  assert.ok(heavy.position.x > -2.2, `two and a half tonnes of stone slid ${(-2 - heavy.position.x).toFixed(2)} m`);
  assert.ok(player.position.x > -1.25, `and the player is at ${player.position.x.toFixed(2)}, inside it`);
});

test("a thing thrown at the player does not move them, least of all through a wall", async () => {
  const { game, body, run } = session({ physics: "realistic" });
  const player = body(), block = named(new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8), new THREE.MeshStandardMaterial()), "stone block", -6, .8, 0);
  game.ground(0);
  game.solid("wall", slab(.7, 1.5, 0, .4, 3, 8));
  player.position.set(.15, 0, 0);
  game.player(player, { camera: false });
  game.body("block", block);
  game.start(); await game.physics.ready;
  run(.2);
  assert.ok(game.physics.launch("block", [14, 1, 0]));
  let nearest = Infinity;
  for (let i = 0; i < 180; i++) { run(1 / 60); nearest = Math.min(nearest, player.position.x - block.position.x); }
  assert.deepEqual(player.position.toArray(), [.15, 0, 0], "the player was moved by what hit them");
  assert.ok(block.position.x < player.position.x, `the block ended at ${block.position.x.toFixed(2)}, beyond the player`);
  assert.ok(nearest > .55, `it came within ${nearest.toFixed(2)} m of the player's middle: through them`);
});

test("loose things are stood on, and struck by a blow", async () => {
  const { game, body, run, key } = session({ physics: "realistic" });
  const player = body(), low = named(new THREE.Mesh(new THREE.BoxGeometry(2, .3, 2), new THREE.MeshStandardMaterial()), "stone slab", 2.5, .15, 0), box = crate("crate", -1.2, .3, 0, .6);
  game.ground(0);
  game.player(player, { speed: 3, camera: false });
  game.body("slab", low); game.body("crate", box);
  game.start(); await game.physics.ready;
  run(.3);
  // The action key strikes what is loose in front: the player faces +Z as built, so the crate is turned to first.
  key("keydown", "KeyA"); run(.1); key("keyup", "KeyA");
  const before = box.position.x;
  key("keydown", "KeyE"); run(1 / 60); key("keyup", "KeyE"); run(1.5);
  assert.ok(box.position.x < before - .5, `a blow moved the crate ${(before - box.position.x).toFixed(2)} m`);
  key("keydown", "KeyD"); run(1.2); key("keyup", "KeyD"); run(.3);
  assert.ok(player.position.x > 1.8, "the player walked onto the slab");
  about(player.position.y, .3, .02, "and stands on top of it");
});

test("time runs in fixed steps: the same fall at any frame rate, drawn smoothly between steps", async () => {
  const fall = async (step) => {
    const { game, run } = session({ physics: "realistic" });
    const round = ball("ball", 0, 20, 0);
    game.ground(0); game.body("ball", round);
    game.start(); await game.physics.ready;
    const seen = [];
    for (let t = 0; t < 1 - 1e-9; t += step) { run(step, step); seen.push(round.position.y); }
    return seen;
  };
  const slow = await fall(1 / 20), even = await fall(1 / 60), fast = await fall(1 / 240);
  about(slow.at(-1), even.at(-1), .12, "after a second at 20 frames a second and at 60");
  about(fast.at(-1), even.at(-1), .12, "and at 240");
  // Four frames to a step: the ball still moves on every one of them, by a like amount.
  const moves = fast.slice(120, 160).map((y, i, all) => i ? all[i - 1] - y : null).slice(1);
  assert.ok(moves.every((move) => move > 0), "the ball stood still on a frame between two steps");
  assert.ok(Math.max(...moves) < Math.min(...moves) * 2.2, "and did not move in jerks");
});

test("the quality setting says how many loose things move at once", async () => {
  const { runtime, game, run } = session({ physics: "realistic" }, { quality: "low" });
  game.ground(0);
  const boxes = Array.from({ length: BODY_LIMITS.low + 6 }, (_, i) => crate(`crate-${i}`, (i % 10) * 1.5, 2, Math.floor(i / 10) * 1.5, .5));
  boxes.forEach((box, i) => game.body(`crate-${i}`, box));
  game.start(); await game.physics.ready;
  run(2);
  assert.deepEqual([game.physics.stats.moving, game.physics.stats.standing], [BODY_LIMITS.low, 6]);
  assert.ok(boxes[0].position.y < .3 && boxes.at(-1).position.y === 2, "the first fell; the last, over the limit, stands where it was put");
  runtime.setQuality("high");
  run(2);
  assert.equal(game.physics.stats.moving, boxes.length);
  assert.ok(boxes.at(-1).position.y < .3, "and falls once the setting allows it");
});

test("a restart puts every loose thing back, and a level put away takes its things with it", async () => {
  const { game, body, run } = session({ physics: "realistic" });
  const one = new THREE.Group(), two = new THREE.Group(), box = crate("crate", 1, .4, 1), other = crate("barrel", 0, 3, 0);
  one.add(box); two.add(other);
  game.ground(0);
  game.level("one", one); game.level("two", two);
  game.player(body(), { camera: false });
  game.body("crate", box, { levelId: "one" }); game.body("barrel", other, { levelId: "two" });
  game.start(); await game.physics.ready;
  run(.3);
  game.physics.launch("crate", [3, 4, 0]);
  run(2);
  assert.ok(box.position.x > 2, "the crate was thrown");
  assert.equal(other.position.y, 3, "what belongs to a level that is put away does not fall there");
  game.restart(); run(.2);
  assert.ok(box.position.distanceTo(new THREE.Vector3(1, .4, 1)) < .01, "and is back where it was declared");
  game.goToLevel("two"); run(2);
  assert.ok(other.position.y < .6, "the barrel falls when its level is the one played");
  game.dispose();
  assert.equal(game.physics.live, false);
});

// Runs the game a project compiles to against the real runtime, as the viewer's host module does.
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
async function play(project) {
  const callbacks = [], events = new EventTarget(), root = new THREE.Group();
  const addUpdateCallback = (callback) => callbacks.push(callback);
  const GAME = createGameRuntime({ THREE, eventTarget: events, audio: null, addUpdateCallback });
  const H = { ...levelEditingHelpers, ...worldHelpers, actor: (kind, options) => buildActor(kind, options, addUpdateCallback) };
  await new AsyncFunction("THREE", "root", "H", "MAT", "GAME", "addUpdateCallback", "setObjectInfo", compileGameProject(project))(THREE, root, H, {}, GAME, addUpdateCallback, () => {});
  root.updateMatrixWorld(true);
  const run = (seconds) => { for (let t = 0; t < seconds; t += 1 / 60) for (const callback of callbacks) callback({ deltaTime: 1 / 60, time: t }); };
  return { game: GAME.active, run, key: (type, code) => events.dispatchEvent(keyEvent(type, code)) };
}
const where = (game, id) => game.actors.get(id).object.position;

test("a game put together in the editor: with physics its scenery gives way to the hero, without it nothing has changed", async () => {
  // The switch in the editor is the whole of what an author does: the same level, the same crate placed as
  // scenery. It must be enough to make the crate something to push, and leaving it off must leave the game alone.
  const project = createGameProject({ title: "Yard" });
  const level = addLevel(project, { title: "Yard", code: "root.add(new THREE.Mesh(new THREE.BoxGeometry(40, .2, 40)).translateY(-.1));" });
  const hero = addObjectAsset(project, { title: "Hero", code: "root.add(new THREE.Mesh(new THREE.BoxGeometry(.6, 1.6, .6).translate(0, .8, 0)));" });
  const box = addObjectAsset(project, { title: "Crate", code: "root.add(new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8).translate(0, .4, 0), new THREE.MeshStandardMaterial()));" });
  placeObject(project, level.id, hero.id, { role: "player", settings: { speed: 3 } });
  const loose = placeObject(project, level.id, box.id, { position: { x: 3, y: 0, z: 0 } });
  const pinned = placeObject(project, level.id, box.id, { position: { x: 0, y: 0, z: 6 }, settings: { loose: false } });
  const plain = await play(project);
  assert.equal(plain.game.physics.live, false);
  plain.key("keydown", "KeyD"); plain.run(2);
  assert.deepEqual(where(plain.game, loose.id).toArray(), [3, 0, 0], "scenery of a game without physics is not moved");
  assert.ok(where(plain.game, "player").x > 5, "nor is it in the way: it never was");

  setGamePhysics(project, "realistic");
  const { game, run, key } = await play(project);
  assert.equal(game.physics.live, true, "the game starts with its world ready");
  assert.equal(game.physics.stats.bodies, 2);
  assert.equal(game.physics.stats.moving, 1, "the crate its author pinned is part of the level");
  run(.5);
  about(where(game, loose.id).x, 3, .01, "the crate waits where it was put");
  about(where(game, loose.id).y, 0, .01, "on the ground");
  key("keydown", "KeyD"); run(2); key("keyup", "KeyD");
  assert.ok(where(game, loose.id).x > 4.5, `the hero pushed the crate along, to ${where(game, loose.id).x.toFixed(2)}`);
  assert.ok(where(game, "player").x < where(game, loose.id).x - .6, "and did not walk through it");
  // The pinned one stops the hero and is not moved by a blow.
  where(game, "player").set(0, 0, 3);
  key("keydown", "KeyS"); run(2); key("keyup", "KeyS");
  assert.deepEqual(where(game, pinned.id).toArray(), [0, 0, 6]);
  assert.ok(where(game, "player").z < 5.4, `the hero is stopped by it, at ${where(game, "player").z.toFixed(2)}`);
  game.restart(); run(.2);
  about(where(game, loose.id).x, 3, .01, "a restart puts the crate back");
});

test("the built-in crate, barrel and ball are loose things an author can place without a model", async () => {
  // Switching physics on must give an author something to play with at once: the pieces the editor already
  // offers include things that are what they look like, and weigh what a hero can shift.
  const project = createGameProject({ title: "Yard" });
  const level = addLevel(project, { title: "Yard", code: "root.add(new THREE.Mesh(new THREE.BoxGeometry(40, .2, 40)).translateY(-.1));" });
  addGamePieces(project);
  const piece = (title) => project.objects.find((object) => object.title === title);
  const drop = (title, x, y = 0, z = 0) => placeObject(project, level.id, piece(title).id, { position: { x, y, z }, role: piece(title).role, settings: piece(title).settings });
  assert.deepEqual(["Crate", "Barrel", "Ball"].map((title) => piece(title)?.role), ["prop", "prop", "prop"]);
  drop("Hero", 0);
  const crate = drop("Crate", 3), barrel = drop("Barrel", 0, 0, 4), ball = drop("Ball", -4, 2), stacked = drop("Crate", -8, .8), under = drop("Crate", -8);
  setGamePhysics(project, "realistic");
  const { game, run, key } = await play(project);
  const body = (placement) => game.physics.bodies.get(placement.id);
  assert.deepEqual([crate, barrel, ball].map((placement) => [body(placement).shape, body(placement).substance]), [["box", "wood"], ["cylinder", "wood"], ["ball", "rubber"]]);
  for (const placement of [crate, barrel, ball]) assert.ok(body(placement).dynamic && body(placement).mass > 3 && body(placement).mass < 120, `${body(placement).shape} of ${body(placement).mass.toFixed(0)} kg can be shifted by a hero`);
  let highest = -Infinity, landed = false;
  for (let i = 0; i < 180; i++) { run(1 / 60); const y = where(game, ball.id).y; if (y < .05) landed = true; else if (landed) highest = Math.max(highest, y); }
  assert.ok(highest > .5 && highest < 1.9, `the ball dropped from two metres bounces, to ${highest.toFixed(2)}`);
  about(where(game, stacked.id).y, .8, .02, "a crate set on another stays on it");
  about(where(game, under.id).y, 0, .02, "and the one under it on the ground");
  key("keydown", "KeyD"); run(1.5); key("keyup", "KeyD");
  assert.ok(where(game, crate.id).x > 4, `the hero shoves the crate along, to ${where(game, crate.id).x.toFixed(2)}`);
  key("keydown", "KeyA"); run(.3); key("keyup", "KeyA");
  where(game, "player").set(0, 0, 1.5);
  key("keydown", "KeyS"); run(1.5); key("keyup", "KeyS");
  assert.ok(where(game, barrel.id).z > 4.5, `and the barrel, to ${where(game, barrel.id).z.toFixed(2)}`);
});

