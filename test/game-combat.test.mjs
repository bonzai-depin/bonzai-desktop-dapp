import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ATTACK_DEFAULTS, attackOf, createGameRuntime, sampleAttack, validateGeneratedGameCode } from "../src/components/gen3d/gameRuntime.js";

// A sixty-fourth of a second adds up without rounding, so a test can name the exact tick a window opens on.
const STEP = 1 / 64;
const SLASH = { id: "slash", range: [0, 2], arc: 90, windup: 0.5, active: 0.125, recover: 0.25, cooldown: 0.5, damage: 20 };

// A session whose clock the test drives. Bodies stand in one scene, as generated actors stand under root.
function arena({ spec = {}, camera = null } = {}) {
  let update, ticks = 0;
  const events = new EventTarget(), scene = new THREE.Group(), heard = [];
  const runtime = createGameRuntime({ THREE, camera, eventTarget: events, audio: null, addUpdateCallback(callback) { update = callback; } });
  const game = runtime.create({ title: "Arena", objectives: [{ id: "end", type: "custom", label: "End", event: "end" }], ...spec });
  const body = (x = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6).translate(0, 0.8, 0), new THREE.MeshStandardMaterial({ color: 0x555555 }));
    mesh.position.set(x, 0, z); scene.add(mesh);
    return mesh;
  };
  const tick = (count = 1, step = STEP) => { for (let i = 0; i < count; i++) update({ deltaTime: step, time: ticks++ * step }); };
  game.on("*", (event) => { if (event.type !== "move") heard.push({ ...event, when: game.state.elapsed }); });
  // Runs until the next event of a kind and returns it.
  const until = (type, seconds = 20) => {
    const from = heard.length;
    for (let i = 0; i < seconds / STEP; i++) { tick(); const found = heard.slice(from).find((event) => event.type === type); if (found) return found; }
    return assert.fail(`no ${type} event within ${seconds} s`);
  };
  const key = (type, code) => { const event = new Event(type); Object.defineProperty(event, "code", { value: code }); events.dispatchEvent(event); };
  const of = (type) => heard.filter((event) => event.type === type);
  return { game, runtime, scene, body, tick, until, key, heard, of };
}

// The usual fight: the player at the origin, one guard a metre and a half away that does not walk.
function duel(attack = SLASH, behavior = {}) {
  const ring = arena(), player = ring.body(0, 0), guard = ring.body(0, 1.5);
  ring.game.player(player, { camera: false });
  const actor = ring.game.actor("guard", guard, { tags: ["enemy"], behavior: { sight: 10, speed: 0, attacks: [attack], ...behavior } });
  ring.game.start();
  return { ...ring, player, guard, actor };
}

const reducedMotion = (run) => {
  globalThis.matchMedia = (query) => ({ matches: /prefers-reduced-motion: reduce/.test(query) });
  try { return run(); } finally { delete globalThis.matchMedia; }
};

test("a move is sampled as wind-up, an open window with both ends included, recovery, then nothing", () => {
  const at = (elapsed) => sampleAttack(SLASH, elapsed);
  assert.deepEqual(at(0), { phase: "windup", t: 0, active: false });
  assert.deepEqual(at(0.25), { phase: "windup", t: 0.5, active: false });
  assert.equal(at(0.5 - 1e-9).active, false, "just before the window");
  assert.deepEqual(at(0.5), { phase: "attack", t: 0, active: true });
  assert.deepEqual(at(0.625), { phase: "attack", t: 1, active: true });
  assert.deepEqual(at(0.625 + 1e-9).phase, "recover", "just after it");
  assert.deepEqual(at(0.75), { phase: "recover", t: 0.5, active: false });
  assert.deepEqual(at(0.875), { phase: "done", t: 1, active: false });
  // An attack written with only its damage is still a whole attack a player can read.
  assert.deepEqual(attackOf({ damage: 25 }), { id: "attack-1", range: [0, 1.8], arc: 120, windup: 0.5, active: 0.15, recover: 0.6, cooldown: 0.8, damage: 25, knockback: 0, lunge: 0, armor: false });
  assert.deepEqual(attackOf({ range: 3, windup: -1, arc: "wide" }, 1), { ...attackOf({}, 1), range: [0, 3] }, "a reach alone is a range from zero, and nonsense falls back to the usual");
  assert.equal(sampleAttack({ damage: 25 }, ATTACK_DEFAULTS.windup + ATTACK_DEFAULTS.active).active, true, "the last instant of the window still hits when the two lengths do not add up evenly");
});

test("an attack hurts only while its window is open: not a tick before it, not a tick after", () => {
  // The player stands in reach until the guard commits, steps away, and is back in reach for exactly one tick.
  const backFor = (ticks) => {
    const { game, player, tick, until, of } = duel();
    until("windup");
    player.position.z = -8;
    tick(ticks - 1);
    player.position.z = 0;
    tick();
    player.position.z = -8;
    tick(64);
    return { health: game.state.health, hits: of("hit").length, misses: of("miss").length };
  };
  const opens = SLASH.windup / STEP, closes = (SLASH.windup + SLASH.active) / STEP;
  assert.deepEqual(backFor(opens - 1), { health: 100, hits: 0, misses: 1 }, "a tick before the window opens the swing is still only a threat");
  assert.deepEqual(backFor(opens), { health: 80, hits: 1, misses: 0 }, "on the tick it opens");
  assert.deepEqual(backFor(closes), { health: 80, hits: 1, misses: 0 }, "on its last tick");
  assert.deepEqual(backFor(closes + 1), { health: 100, hits: 0, misses: 1 }, "a tick after it has closed the blow has gone by");
  for (const ticks of [opens - 1, opens, closes, closes + 1]) assert.equal(sampleAttack(SLASH, ticks * STEP).active, ticks >= opens && ticks <= closes, "the runtime and the sampler agree");
});

test("one swing hits once however long the player stays in it, and the next swing is another action", () => {
  const { game, until, tick, of } = duel();
  const first = until("windup"), landed = until("hit");
  tick(40);
  assert.equal(game.state.health, 80, "nine ticks inside the window are one blow, not nine");
  assert.equal(of("hit").length, 1);
  assert.equal(of("damage").length, 1);
  assert.equal(landed.action, first.action, "the blow is the swing that was announced");
  assert.equal(first.action, "guard:slash:1");
  const second = until("windup");
  assert.equal(second.action, "guard:slash:2");
  until("hit");
  assert.equal(game.state.health, 60);
  assert.deepEqual(of("hit").map((event) => event.action), ["guard:slash:1", "guard:slash:2"]);
});

test("stepping out of reach or out of the arc makes it miss, and the game says so", () => {
  const far = duel(), warned = far.until("windup");
  far.player.position.z = -8;
  const missed = far.until("miss");
  assert.equal(missed.action, warned.action);
  assert.equal(far.game.state.health, 100);
  assert.equal(far.of("hit").length, 0);

  // Still in reach, but round its side: it faced the player when it wound up and may not turn to follow.
  const side = duel(), facing = side.until("windup").facing;
  side.player.position.set(-1.5, 0, 1.5);
  side.until("miss");
  assert.equal(side.game.state.health, 100, "no instant turn-and-hit");
  assert.equal(side.actor.combat.facing, facing, "the facing was locked when the wind-up began");
  side.player.position.set(0, 0, 0);
  side.until("hit");
  assert.equal(side.game.state.health, 80, "the same player, back in front of it, is hit by the next swing");
});

test("the warning comes a wind-up's length before the blow, and says where it will land", () => {
  const { until, actor, player } = duel();
  const warned = until("windup"), struck = until("hit");
  assert.equal(struck.when - warned.when, SLASH.windup, "exactly the time the player was told they had");
  assert.equal(warned.lands, SLASH.windup);
  assert.equal(warned.actor, actor);
  assert.equal(warned.target.id, "player");
  assert.equal(warned.attack, "slash");
  assert.deepEqual([warned.range, warned.arc], [[0, 2], 90]);
  // The guard stands at z = 1.5 and faces the origin: the middle of its reach is a metre in front of it.
  assert.ok(warned.at.distanceTo(new THREE.Vector3(0, 0, 0.5)) < 1e-9, `lands at ${warned.at.toArray()}`);
  assert.ok(warned.at.distanceTo(player.position) <= 1, "the player is standing in the announced place");
  assert.deepEqual([struck.attack, struck.damage, struck.target.id], ["slash", 20, "player"]);
});

test("every phase of a swing is announced in order, so sound and effects can follow it", () => {
  const { game, until, tick, heard, actor } = duel();
  until("recover");
  const story = heard.filter((event) => ["windup", "attack", "hit", "miss", "recover", "stagger", "damage"].includes(event.type));
  assert.deepEqual(story.map((event) => event.type), ["windup", "attack", "hit", "damage", "recover"]);
  assert.deepEqual([...new Set(story.filter((event) => event.action).map((event) => event.action))], ["guard:slash:1"]);
  assert.equal(actor.combat.state, "recover");
  assert.equal(actor.combat.attack, "slash");
  // The opening it leaves lasts exactly as long as it says: time to hit back, to the tick.
  const opening = story.at(-1);
  assert.ok(opening.seconds > SLASH.recover - 2 * STEP && opening.seconds <= SLASH.recover, `it is open for ${opening.seconds} s`);
  tick(opening.seconds / STEP - 1);
  assert.equal(actor.combat.state, "recover");
  tick();
  assert.equal(actor.combat.state, "pursue");
  assert.equal(game.state.elapsed, opening.when + opening.seconds);
});

test("an enemy's states are there to be read, and it does not flicker between them", () => {
  const { actor, tick, player } = duel();
  assert.equal(actor.combat.state, "idle", "it has a state from the moment it is registered");
  const visited = [];
  let last = actor.combat.since, shortest = Infinity;
  for (let i = 0; i < 64 * 6; i++) {
    tick();
    // The player wavers in and out of reach at the worst possible rate.
    player.position.z = i % 2 ? 0 : -0.6;
    if (visited.at(-1) !== actor.combat.state) {
      if (visited.length) shortest = Math.min(shortest, actor.combat.since - last);
      last = actor.combat.since;
      visited.push(actor.combat.state);
    }
  }
  assert.deepEqual(visited.slice(0, 5), ["idle", "pursue", "windup", "attack", "recover"]);
  assert.ok(visited.every((state) => ["idle", "pursue", "windup", "attack", "recover", "stagger", "return", "defeated"].includes(state)));
  assert.ok(shortest >= 0.124, `no state lasted less than its dwell; the shortest was ${shortest}`);
});

test("a wall between an enemy and the player means the player is not seen", () => {
  const { game, scene, body, tick } = arena();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.4));
  wall.position.set(0, 1.5, 3); scene.add(wall);
  game.solid("wall", wall);
  game.player(body(0, 0), { camera: false });
  const guard = body(0, 6), actor = game.actor("guard", guard, { behavior: { sight: 12, speed: 3, attacks: [SLASH] } });
  game.start();
  tick(64 * 3);
  assert.equal(actor.combat.state, "idle", "six metres away, well inside its sight, and it has not noticed");
  assert.equal(actor.combat.seen, false);
  assert.equal(guard.position.z, 6);
  // The same guard with the wall out of the way.
  wall.visible = false;
  tick(64);
  assert.equal(actor.combat.seen, true);
  assert.equal(actor.combat.state, "pursue");
  assert.ok(guard.position.z < 4.5, `it comes for the player, got ${guard.position.z}`);
});

test("a blow does not land through a wall that has come between them", () => {
  const { game, scene, until, of } = duel();
  const door = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.4));
  door.position.set(0, 1.5, 0.75); door.visible = false; scene.add(door);
  game.solid("door", door);
  until("windup");
  // The player gets a door shut in time.
  door.visible = true;
  until("recover");
  assert.equal(game.state.health, 100, "cover is cover, even a step inside its reach");
  assert.equal(of("miss").length, 1);
  assert.equal(of("hit").length, 0);
});

test("an enemy looks where it faces: a player behind a narrow field of view is not seen", () => {
  const { game, body, tick } = arena();
  game.player(body(0, 0), { camera: false });
  // It faces +Z, away from the player behind it.
  const sentry = body(0, 4), actor = game.actor("sentry", sentry, { behavior: { sight: 12, fov: 90, speed: 3 } });
  game.start();
  tick(64 * 2);
  assert.equal(actor.combat.state, "idle");
  sentry.rotation.y = Math.PI;
  tick(32);
  assert.equal(actor.combat.state, "pursue", "turned round by its scene, it sees");
});

test("an enemy that loses sight of the player gives up after a while and goes home", () => {
  const { game, scene, body, tick } = arena();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.4));
  wall.position.set(0, 1.5, 3); wall.visible = false; scene.add(wall);
  game.solid("wall", wall);
  game.player(body(0, 0), { camera: false });
  const guard = body(0, 8), actor = game.actor("guard", guard, { behavior: { sight: 12, speed: 3, forget: 2 } });
  game.start();
  tick(48);
  assert.equal(actor.combat.state, "pursue");
  wall.visible = true;
  tick(64);
  assert.equal(actor.combat.state, "pursue", "it goes on to where it last saw the player");
  assert.ok(guard.position.z > 3.2 && guard.position.z < 4, `and is stopped by the wall, got ${guard.position.z}`);
  tick(64 * 2);
  assert.equal(actor.combat.state, "return", "two seconds unseen and it turns for home");
  tick(64 * 3);
  assert.equal(actor.combat.state, "idle");
  assert.ok(Math.abs(guard.position.z - 8) < 0.2, `home again, got ${guard.position.z}`);
});

test("an enemy drawn past its leash goes home and leaves the player alone until they come back", () => {
  const { game, body, tick } = arena();
  const player = body(0, 3);
  game.player(player, { camera: false });
  const guard = body(0, 0), actor = game.actor("guard", guard, { behavior: { sight: 12, leash: 4, speed: 3 } });
  game.start();
  tick(64);
  assert.equal(actor.combat.state, "pursue");
  // The player runs: in plain view, ten metres out.
  player.position.z = 10;
  const states = new Set();
  for (let i = 0; i < 64 * 4; i++) { tick(); states.add(actor.combat.state); assert.ok(guard.position.z < 4.2, `it never goes far past its leash, got ${guard.position.z}`); }
  assert.ok(states.has("return"));
  assert.equal(actor.combat.state, "idle");
  assert.ok(guard.position.length() < 0.2, "it is back where it started");
  tick(64 * 3);
  assert.equal(actor.combat.state, "idle", "it has forgotten a player who is still in sight but outside its leash");
  assert.ok(guard.position.length() < 0.2, "and does not run out and back for ever");
  player.position.z = 3;
  tick(32);
  assert.equal(actor.combat.state, "pursue", "inside the leash again, the player is fair game");
});

test("hitting an enemy while it winds up staggers it and that swing never lands", () => {
  // A long cooldown keeps its next swing well clear of the one that was broken.
  const { game, until, tick, actor, of } = duel({ ...SLASH, cooldown: 1.5 });
  const warned = until("windup");
  tick(10);
  game.damage("guard", 10, "player");
  assert.equal(actor.combat.state, "stagger");
  const reeled = of("stagger")[0];
  assert.deepEqual([reeled.action, reeled.attack, reeled.source, reeled.seconds], [warned.action, "slash", "player", 0.4]);
  // Well past the moment it would have landed, with the player still standing in it.
  tick(40);
  assert.equal(game.state.health, 100);
  assert.equal(of("attack").length + of("hit").length + of("miss").length, 0, "the interrupted swing is neither a hit nor a miss: it never happened");
  const next = until("windup");
  assert.notEqual(next.action, warned.action);
  until("hit");
  assert.equal(game.state.health, 80, "once it has its balance back it is dangerous again");
});

test("an enemy is also staggered while it recovers, but not while the blow is landing", () => {
  const { game, until, tick, actor, of } = duel();
  until("attack");
  game.damage("guard", 5, "player");
  assert.equal(actor.combat.state, "attack", "a swing already in the air is not called back");
  until("recover");
  tick(2);
  game.damage("guard", 5, "player");
  assert.equal(actor.combat.state, "stagger");
  assert.equal(of("stagger").length, 1);
});

test("an armoured attack is not interrupted by being hit", () => {
  const { game, until, tick, actor, of } = duel({ ...SLASH, armor: true });
  const warned = until("windup");
  tick(10);
  game.damage("guard", 10, "player");
  assert.equal(actor.combat.state, "windup");
  const struck = until("hit");
  assert.equal(struck.when - warned.when, SLASH.windup, "it lands when it said it would");
  assert.equal(of("stagger").length, 0);
  assert.equal(game.state.health, 80);
});

test("no more than two enemies swing at the player at once, and the rest wait their turn", () => {
  const crowd = (spec) => {
    const { game, body, tick, of } = arena({ spec });
    game.player(body(0, 0), { camera: false, health: 1000 });
    const guards = [[0, 1.5], [1.5, 0], [0, -1.5], [-1.5, 0]].map(([x, z], index) => game.actor(`guard-${index}`, body(x, z), { behavior: { sight: 10, speed: 2, attacks: [SLASH] } }));
    game.start();
    let most = 0;
    for (let i = 0; i < 64 * 8; i++) {
      tick();
      const busy = guards.filter((guard) => ["windup", "attack"].includes(guard.combat.state));
      most = Math.max(most, busy.length);
      if (busy.length) for (const guard of guards) if (!busy.includes(guard) && guard.combat.state === "pursue") assert.equal(guard.combat.attack, null, "a waiting guard holds: it has not begun a swing");
    }
    return { most, swung: new Set(of("windup").map((event) => event.actor.id)).size };
  };
  assert.deepEqual(crowd({}), { most: 2, swung: 4 }, "two at a time, and all four get their turn");
  assert.deepEqual(crowd({ maxAttackers: 1 }), { most: 1, swung: 4 }, "a game can ask for duels");
});

test("a waiting enemy holds outside its reach instead of crowding in", () => {
  const { game, body, tick } = arena({ spec: { maxAttackers: 1 } });
  game.player(body(0, 0), { camera: false, health: 1000 });
  game.actor("first", body(0, 1.5), { behavior: { sight: 20, speed: 0, attacks: [{ ...SLASH, windup: 4 }] } });
  const second = body(8, 0), waiting = game.actor("second", second, { behavior: { sight: 20, speed: 3, attacks: [SLASH] } });
  game.start();
  tick(64 * 3);
  assert.equal(waiting.combat.state, "pursue");
  assert.ok(Math.abs(second.position.x - 3) < 0.05, `a step outside its two-metre reach, got ${second.position.x}`);
});

test("an enemy that also hurts by touch does not do both at once: during a swing only the swing can hurt", () => {
  // Pressed right up against it, where touching it hurts.
  const { game, body, tick, until, of } = arena();
  game.player(body(0, 0), { camera: false, health: 1000 });
  game.actor("guard", body(0, 0.5), { contactDamage: 3, contactCooldown: 0.1, behavior: { sight: 10, speed: 0, attacks: [SLASH] } });
  game.start();
  const warned = until("windup"), over = until("recover");
  tick(over.seconds / STEP - 1);
  const amounts = (from, to) => of("damage").filter((event) => event.when >= from && event.when <= to).map((event) => event.amount);
  assert.ok(amounts(0, warned.when - STEP).includes(3), "between swings, touching it hurts as it always did");
  assert.deepEqual(amounts(warned.when, game.state.elapsed), [20], "from the warning to the end of the recovery, the blow is all there is to avoid");
  const done = game.state.elapsed;
  tick(16);
  assert.ok(amounts(done + STEP, game.state.elapsed).every((amount) => amount === 3) && amounts(done + STEP, game.state.elapsed).length > 0, "and it does again once the swing is over");
  assert.equal(over.action, warned.action);
});

test("a heavy blow pushes the player back, a lunge carries the enemy forward, and walls stop both", () => {
  const { game, scene, body, tick, until } = arena();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.4));
  wall.position.set(0, 1.5, -1.5); scene.add(wall);
  game.solid("wall", wall);
  const player = body(0, 0), guard = body(0, 1.5);
  game.player(player, { camera: false });
  game.actor("guard", guard, { behavior: { sight: 10, speed: 0, attacks: [{ ...SLASH, knockback: 3, lunge: 0.5 }] } });
  game.start();
  const facing = player.rotation.y;
  until("hit");
  assert.equal(player.position.z, 0, "the push is not a teleport on the frame of the blow");
  tick(64);
  assert.ok(Math.abs(guard.position.z - 1) < 1e-9, `the guard stepped in by its lunge, got ${guard.position.z}`);
  assert.ok(player.position.z < -0.9 && player.position.z > -1.01, `the player was pushed three metres' worth and the wall held them, got ${player.position.z}`);
  assert.equal(player.rotation.y, facing, "being pushed does not turn the player round");
});

test("a lunging enemy lands in front of the player, not through them, and sails past one who has stepped aside", () => {
  const leap = { ...SLASH, lunge: 3 };
  const still = duel(leap);
  still.until("recover");
  assert.ok(Math.abs(still.guard.position.z - 0.95) < 1e-9, `it stops at arm's length, got ${still.guard.position.z}`);
  assert.equal(still.game.state.health, 80, "and its blow lands");
  const aside = duel(leap);
  aside.until("windup");
  aside.player.position.x = 3;
  aside.until("recover");
  assert.ok(Math.abs(aside.guard.position.z + 1.5) < 1e-9 && Math.abs(aside.guard.position.x) < 1e-9, `the whole leap goes where it was aimed, got ${aside.guard.position.toArray()}`);
  assert.equal(aside.game.state.health, 100);
  assert.equal(aside.of("miss").length, 1);
});

test("the engine shows the warning itself, and takes every trace of it away again", () => {
  const { game, scene, until, tick, guard, actor } = duel();
  const material = guard.material, before = { emissive: material.emissive.getHex(), intensity: material.emissiveIntensity, rotation: guard.rotation.toArray(), quaternion: guard.quaternion.toArray(), scale: guard.scale.toArray() };
  const ring = () => scene.children.find((child) => child.name === "attack_telegraph");
  const untouched = (when) => {
    assert.equal(ring(), undefined, `${when}: no ring is left on the ground`);
    assert.equal(guard.material, material, `${when}: the enemy wears the material it came with`);
    assert.deepEqual({ emissive: material.emissive.getHex(), intensity: material.emissiveIntensity, scale: guard.scale.toArray() }, { emissive: before.emissive, intensity: before.intensity, scale: before.scale }, `${when}: no tint, no swell`);
  };
  untouched("before any swing");
  until("windup");
  // Facing the player is part of the fight and stays; the lean and the swell are what must come off again.
  const squared = { rotation: guard.rotation.toArray(), quaternion: guard.quaternion.toArray() };
  const filled = () => { const rim = ring().children[1].geometry.attributes.position; return Math.hypot(rim.getX(1), rim.getZ(1)); };
  tick(16);
  assert.ok(ring(), "a ring lies on the ground");
  assert.ok(Math.abs(filled() - 1) < 1e-6, `half way through the wind-up it is half full, got ${filled()}`);
  assert.ok(material.emissive.r > 0.1 && material.emissive.r > material.emissive.b, "the enemy warms");
  assert.ok(guard.scale.x > 1.02, "and swells");
  assert.notDeepEqual(guard.quaternion.toArray(), squared.quaternion, "and leans");
  const outline = ring().children[0].geometry.attributes.position;
  assert.ok(Math.abs(Math.hypot(outline.getX(1), outline.getZ(1)) - 2) < 1e-6, "the ring is as wide as the reach");
  assert.ok(Math.abs(Math.atan2(outline.getX(1), outline.getZ(1)) + Math.PI / 4) < 1e-6, "and as wide as the arc: 45 degrees to each side");
  tick(15);
  assert.ok(filled() > 1.9, "full as the blow lands");
  until("attack");
  untouched("once the blow is in the air");
  assert.deepEqual({ rotation: guard.rotation.toArray(), quaternion: guard.quaternion.toArray() }, squared, "its pose is exactly what it was");

  // Interrupted, restarted or disposed of in the middle of a warning.
  until("windup"); tick(8);
  game.damage("guard", 1, "player");
  untouched("staggered");
  until("windup"); tick(8);
  game.restart();
  untouched("restarted");
  // Adding zero folds the negative zero three.js derives into the zero the scene was written with.
  assert.deepEqual({ rotation: guard.rotation.toArray().slice(0, 3).map((angle) => angle + 0), quaternion: guard.quaternion.toArray() }, { rotation: before.rotation.slice(0, 3), quaternion: before.quaternion }, "a restart puts it back as it was placed");
  assert.equal(actor.combat.state, "idle");
  until("windup"); tick(8);
  game.dispose();
  untouched("disposed");
});

test("two enemies that share one material hand it back once, as it was", () => {
  const { game, body, tick, until } = arena();
  game.player(body(0, 0), { camera: false, health: 1000 });
  const shared = new THREE.MeshStandardMaterial({ color: 0x334455, emissive: 0x001020, emissiveIntensity: 0.5 });
  const guards = [body(0, 1.5), body(1.5, 0)];
  // The second winds up while the first is still warm.
  guards.forEach((guard, index) => { guard.material = shared; game.actor(`guard-${index}`, guard, { behavior: { sight: 10, speed: 0, attacks: [{ ...SLASH, windup: 0.5 + index * 0.25 }] } }); });
  game.start();
  until("windup"); tick(20);
  assert.notEqual(shared.emissive.getHex(), 0x001020);
  tick(64);
  assert.deepEqual([shared.emissive.getHex(), shared.emissiveIntensity], [0x001020, 0.5]);
});

test("a game can turn the built-in warning off and still be told of every swing", () => {
  const { scene, until, tick, guard } = duel(SLASH, { telegraph: false });
  const warned = until("windup");
  tick(16);
  assert.equal(scene.children.some((child) => child.name === "attack_telegraph"), false);
  assert.deepEqual([guard.material.emissive.getHex(), guard.scale.x], [0, 1]);
  assert.equal(warned.lands, SLASH.windup);
  until("hit");
});

test("under reduced motion the ring still warns and the enemy does not lean or swell", () => {
  reducedMotion(() => {
    const { scene, until, tick, guard } = duel();
    until("windup");
    const quaternion = guard.quaternion.toArray();
    tick(16);
    assert.ok(scene.children.some((child) => child.name === "attack_telegraph"));
    assert.deepEqual([guard.scale.toArray(), guard.quaternion.toArray()], [[1, 1, 1], quaternion]);
  });
});

test("enemies of a level that is put away stop mid-swing and free their turn", () => {
  const { game, body, tick, until } = arena({ spec: { maxAttackers: 1 } });
  const first = new THREE.Group(), second = new THREE.Group();
  game.level("one", first); game.level("two", second);
  game.player(body(0, 0), { camera: false, health: 1000 });
  const guard = body(0, 1.5);
  first.add(guard);
  const actor = game.actor("guard", guard, { behavior: { sight: 10, speed: 0, attacks: [SLASH] } });
  game.start();
  until("windup");
  game.goToLevel("two");
  tick(4);
  assert.equal(actor.combat.state, "idle");
  assert.equal(first.children.some((child) => child.name === "attack_telegraph"), false);
  assert.equal(game.state.health, 1000);
});

test("a game whose only danger is an enemy's attack is accepted as one that can be lost, and plays as written", () => {
  // What a model writes from the generation contract: the fight is data, and nothing calls game.damage by hand.
  const written = `
    const game = GAME.create({ title: "Crypt", objectives: [{ id: "out", type: "reach", label: "Reach the gate", trigger: "gate" }] });
    game.player(hero, { speed: 4, health: 30 });
    game.actor("guard", guard, { tags: ["enemy"], health: 40, behavior: { speed: 2, sight: 9, leash: 12, attacks: [{ id: "cleave", damage: 30, windup: 0.5 }] } });
    game.trigger("gate", gate, { radius: 1 });
    game.start();`;
  assert.deepEqual(validateGeneratedGameCode(written), { ok: true, missing: [], reason: "" });
  assert.deepEqual(validateGeneratedGameCode(written.replace(/, attacks: \[.*?\] \}/, " }")).missing, ["a fail path"], "without the attack nothing in it can hurt");
  let update;
  const GAME = createGameRuntime({ THREE, eventTarget: new EventTarget(), audio: null, addUpdateCallback(callback) { update = callback; } });
  const piece = (x, z) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6).translate(0, 0.8, 0), new THREE.MeshStandardMaterial()); mesh.position.set(x, 0, z); return mesh; };
  new Function("GAME", "hero", "guard", "gate", written)(GAME, piece(0, 0), piece(0, 5), piece(30, 0));
  const game = GAME.active, heard = [];
  game.on("*", (event) => heard.push(event.type));
  for (let i = 0; i < 64 * 6 && game.phase === "running"; i++) update({ deltaTime: STEP, time: i * STEP });
  assert.equal(game.phase, "lost", "a player who stands and takes it loses");
  assert.deepEqual(heard.filter((type) => ["windup", "attack", "hit", "damage", "lose"].includes(type)), ["windup", "attack", "hit", "damage", "lose"]);
});

test("games made before attacks existed play exactly as they did", () => {
  // Recorded from the runtime as it was before enemies could fight (commit f7c0411): a chaser behind a wall, a
  // patroller and a spike, all hurting on touch, through a walk, a restart and two frame rates.
  // The chaser's place from 2.5 s on, and so the moments it touches the player, were recorded again when a body
  // stopped growing into a wall as it turned: in the first recording it came round this wall's end 43 cm inside
  // the wall. Played with the old measure of a body, the runtime still gives the first recording to the last digit.
  const recorded = [
    "1s p=0.000000,0.000000,0.000000 c=4.525126,0.000000,0.646447/-1.712693 w=-1.914035,0.000000,-1.914035/0.785398 h=100",
    "2.5s p=0.000000,0.000000,-6.000000 c=2.575567,0.000000,-1.675783/-2.604404 w=0.464433,0.000000,-4.006004/2.647388 h=97",
    "3.5s p=4.000000,0.000000,-6.000000 c=2.564580,0.000000,-4.023909/2.513372 w=-0.931356,0.000000,-4.550723/-1.393219 h=97",
    "7.5s p=4.000000,0.000000,-6.000000 c=3.715505,0.000000,-5.608346/2.513372 w=0.446142,0.000000,-4.796340/-1.393567 h=48",
    "restart+.5 p=0.000000,0.000000,0.000000 c=5.762563,0.000000,0.823223/-1.712693 w=-2.974695,0.000000,-2.974695/0.785398 h=100",
    "start@0.0000:: damage@1.5333:3:spike damage@4.1333:7:chaser damage@4.6500:7:chaser damage@5.1667:7:chaser damage@5.6833:7:chaser damage@6.2000:7:chaser damage@6.7167:7:chaser damage@7.2333:7:chaser level-change@0.0000:: restart@0.0000::",
  ];
  let update;
  const events = new EventTarget();
  const runtime = createGameRuntime({ THREE, eventTarget: events, audio: null, addUpdateCallback(callback) { update = callback; } });
  const game = runtime.create({ title: "Arena", objectives: [{ id: "end", type: "custom", label: "End", event: "end" }] });
  const body = () => new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6).translate(0, 0.8, 0));
  const run = (seconds, step = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += step) update({ deltaTime: step, time: t }); };
  const key = (type, code) => { const event = new Event(type); Object.defineProperty(event, "code", { value: code }); events.dispatchEvent(event); };
  const level = new THREE.Group();
  game.level("one", level);
  game.solid("wall", level, { levelId: "one", box: [2, 0, -1, 2.5, 3, 6] });
  const player = body(), chaser = body(), walker = body(), spike = body();
  game.player(player, { speed: 4, camera: false });
  chaser.position.set(7, 0, 1); walker.position.set(-4, 0, -4); spike.position.set(0, 0, -3);
  const actors = [
    game.actor("chaser", chaser, { tags: ["enemy"], behavior: { type: "chase", speed: 2.5, range: 9, stop: 0.5 }, contactDamage: 7, contactCooldown: 0.5 }),
    game.actor("walker", walker, { behavior: { type: "patrol", speed: 3, points: [[-4, 0, -4], [-1, 0, -1], [1, 0, -5]] }, contactDamage: 11 }),
    game.actor("spike", spike, { contactDamage: 3 }),
  ];
  const log = [], played = [], six = (vector) => vector.toArray().map((value) => value.toFixed(6));
  game.on("*", (event) => { if (event.type !== "move") log.push(`${event.type}@${game.state.elapsed.toFixed(4)}:${event.amount ?? ""}:${event.source ?? ""}`); });
  const snap = (label) => played.push(`${label} p=${six(player.position)} c=${six(chaser.position)}/${chaser.rotation.y.toFixed(6)} w=${six(walker.position)}/${walker.rotation.y.toFixed(6)} h=${game.state.health}`);
  game.start();
  run(1); snap("1s");
  key("keydown", "KeyW"); run(1.5); snap("2.5s"); key("keyup", "KeyW");
  key("keydown", "KeyD"); run(1, 1 / 30); snap("3.5s"); key("keyup", "KeyD");
  run(4); snap("7.5s");
  game.restart(); run(0.5); snap("restart+.5");
  assert.deepEqual([...played, log.join(" ")], recorded);
  assert.ok(actors.every((actor) => actor.combat === undefined), "none of them was given a mind it did not ask for");
});

// A player walking away from the camera for one second, filmed frame by frame.
function filmed({ steps = 64, during = () => {} } = {}) {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const { game, body, tick, key } = arena({ camera });
  game.player(body(0, 0), { speed: 4 });
  game.start();
  key("keydown", "KeyW");
  const frames = [];
  for (let i = 0; i < steps; i++) {
    during(i, game);
    tick(1, 1 / steps);
    frames.push([...camera.position.toArray(), ...camera.quaternion.toArray()]);
  }
  return { camera, frames, game };
}
const apart = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));

test("the camera ends in the same place whether a second is drawn as sixty frames or as thirty", () => {
  const fine = filmed({ steps: 60 }).camera, coarse = filmed({ steps: 30 }).camera;
  assert.ok(fine.position.distanceTo(coarse.position) < 1e-6, `the two cameras are ${fine.position.distanceTo(coarse.position)} m apart`);
  assert.ok(fine.quaternion.angleTo(coarse.quaternion) < 1e-6);
  // It follows smoothly: a little behind a player who walks at four metres a second, never left behind.
  const trails = fine.position.z - (-4 + 5.5);
  assert.ok(trails > 0.39 && trails < 0.41, `it trails by ${trails} m`);
  assert.ok(Math.abs(fine.position.y - (1.35 + 1.8)) < 1e-9 && Math.abs(fine.position.x) < 1e-9, "and only along the way the player went");
});

test("a wall behind the player draws the camera in at once, never lets it through, and lets it out slowly", () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const { game, scene, body, tick, key } = arena({ camera });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 0.4));
  wall.position.set(0, 4, 3); scene.add(wall);
  game.solid("wall", wall);
  const player = body(0, -6), face = 2.8, eye = new THREE.Vector3();
  game.player(player, { speed: 4 });
  game.start();
  const boom = () => camera.position.distanceTo(eye.copy(player.position).setY(1.35));
  const full = Math.hypot(1.8, 5.5);
  assert.ok(Math.abs(boom() - full) < 1e-9, "in the open the camera is at its full distance");
  // Backing up to the wall.
  key("keydown", "KeyS");
  for (let i = 0; i < 64 * 3; i++) { tick(); assert.ok(camera.position.z < face, `frame ${i}: the camera is at z ${camera.position.z}, behind the wall face at ${face}`); }
  key("keyup", "KeyS");
  assert.ok(player.position.z > 2.4, "the player has their back to the wall");
  assert.ok(boom() < 0.5, `the camera is drawn right in, ${boom()} m from the player`);
  // The wall is taken away: the view must not jump back out.
  game.solids.delete("wall");
  const tight = boom();
  tick();
  assert.ok(boom() - tight > 0 && boom() - tight < 0.4, `one frame later it has let out ${boom() - tight} m of ${full - tight}`);
  let previous = boom();
  for (let i = 0; i < 64 * 4; i++) { tick(); assert.ok(boom() >= previous - 1e-9 && boom() - previous < 0.4, "it eases out without a jump"); previous = boom(); }
  assert.ok(Math.abs(boom() - full) < 0.01, "and comes back to its full distance");
});

test("a shake is laid over the camera and leaves it exactly where it would have been", () => {
  const still = filmed().frames;
  const shaken = filmed({ during: (frame, game) => { if (frame === 10) game.shake(0.3, 0.25); } }).frames;
  assert.deepEqual(shaken.slice(0, 10), still.slice(0, 10));
  assert.ok(apart(shaken[12], still[12]) > 0.01, "the view is shaken");
  assert.ok(Math.max(...shaken.slice(10, 27).map((frame, index) => apart(frame, still[10 + index]))) < 0.31, "by no more than it was asked");
  // A quarter of a second is sixteen frames: from the next one on, not a hair of it is left.
  assert.deepEqual(shaken.slice(27), still.slice(27));
  // Being hit shakes the view a little, by itself.
  const struck = filmed({ during: (frame, game) => { if (frame === 10) game.damage("player", 20, "test"); } }).frames;
  const jolt = Math.max(...struck.slice(10, 27).map((frame, index) => apart(frame, still[10 + index])));
  assert.ok(jolt > 0.005 && jolt < 0.2, `a blow shakes the view by ${jolt}`);
  assert.deepEqual(struck.slice(27), still.slice(27));
  // A second, weaker shake does not cut a stronger one short, and shakes do not add up.
  const twice = filmed({ during: (frame, game) => { if (frame === 10) game.shake(0.3, 0.25); if (frame === 12) game.shake(0.01, 2); } }).frames;
  assert.deepEqual(twice, shaken);
});

test("a player who asked for reduced motion is never shaken", () => {
  reducedMotion(() => {
    const still = filmed().frames;
    assert.deepEqual(filmed({ during: (frame, game) => { if (frame === 10) game.shake(0.3, 0.25); } }).frames, still);
    assert.deepEqual(filmed({ during: (frame, game) => { if (frame === 10) game.damage("player", 20, "test"); } }).frames, still);
  });
});

test("a shake from the blow that ends the run still dies away", () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const { game, body, tick } = arena({ camera });
  game.player(body(0, 0), { speed: 4 });
  game.start();
  tick(4);
  const rest = [...camera.position.toArray(), ...camera.quaternion.toArray()];
  game.damage("player", 100, "test");
  assert.equal(game.phase, "lost");
  tick(2);
  assert.ok(apart([...camera.position.toArray(), ...camera.quaternion.toArray()], rest) > 0.001);
  tick(32);
  assert.deepEqual([...camera.position.toArray(), ...camera.quaternion.toArray()], rest, "the view is not left knocked askew on the defeat screen");
});

test("locking on keeps the player and the target in frame and lets go when the target dies", () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const { game, body, tick, of } = arena({ camera });
  const player = body(0, 0), guard = body(6, 2);
  game.player(player);
  game.actor("guard", guard, { health: 50 });
  game.start();
  const inFrame = (object) => { const point = object.position.clone().setY(1).project(camera); return Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1; };
  tick(8);
  assert.equal(inFrame(guard), false, "off to the side, the guard is out of the picture");
  assert.equal(game.lockOn("nobody"), false);
  assert.equal(game.lockOn("player"), false);
  assert.equal(game.lockedOn, null);
  assert.equal(game.lockOn("guard"), true);
  assert.equal(game.lockedOn, "guard");
  tick(8);
  assert.equal(inFrame(player), true, "the view comes round without cutting");
  tick(64 * 2);
  assert.ok(inFrame(player) && inFrame(guard), "both are in the picture");
  // The target moves; the view goes with it.
  guard.position.set(-5, 0, -4);
  tick(64 * 2);
  assert.ok(inFrame(player) && inFrame(guard));
  game.damage("guard", 50, "player");
  assert.equal(game.lockedOn, null, "a defeated target is let go of at once");
  assert.deepEqual(of("lock-off").map((event) => [event.actor.id, event.reason]), [["guard", "defeated"]]);
  assert.equal(game.lockOn("guard"), false, "and cannot be locked on to again");
  assert.deepEqual(of("lock-on").map((event) => event.actor.id), ["guard"]);
});

test("a lock is let go when the target stays out of sight too long, or when the player says so", () => {
  const { game, scene, body, tick, of } = arena();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 0.4));
  wall.position.set(0, 1.5, 3); wall.visible = false; scene.add(wall);
  game.solid("wall", wall);
  game.player(body(0, 0), { camera: false });
  game.actor("guard", body(0, 6), { health: 50 });
  game.start();
  assert.equal(game.lockOn("guard"), true);
  tick(64 * 4);
  assert.equal(game.lockedOn, "guard", "in plain sight the lock holds");
  wall.visible = true;
  tick(64 * 2);
  assert.equal(game.lockedOn, "guard", "a moment behind a wall does not break it");
  wall.visible = false; tick(4); wall.visible = true;
  tick(64 * 2);
  assert.equal(game.lockedOn, "guard", "and being seen again starts the count afresh");
  tick(64 + 8);
  assert.equal(game.lockedOn, null);
  assert.equal(of("lock-off").at(-1).reason, "lost");
  assert.equal(game.lockOn("guard"), true);
  assert.equal(game.lockOn(null), false);
  assert.equal(of("lock-off").at(-1).reason, "cleared");
  assert.equal(game.lockOn("guard", { forget: 0.5 }), true);
  tick(40);
  assert.equal(game.lockedOn, null, "a game can ask for a shorter patience");
});

test("first-person view still looks where the player looks, and can be shaken", () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const { game, body, tick } = arena({ camera });
  const player = body(2, -3);
  game.player(player, { speed: 4 });
  game.start();
  game.setCameraMode("first");
  tick(8);
  assert.deepEqual(camera.position.toArray(), [2, 1.35, -3]);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-9);
  game.shake(0.2, 0.25);
  tick(4);
  assert.notDeepEqual(camera.position.toArray(), [2, 1.35, -3]);
  tick(16);
  assert.deepEqual(camera.position.toArray(), [2, 1.35, -3]);
  game.setCameraMode("third");
  assert.ok(Math.abs(camera.position.distanceTo(new THREE.Vector3(2, 1.35, -3)) - Math.hypot(1.8, 5.5)) < 1e-9, "the default offset is unchanged");
});
