import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GAME_TEMPLATES, GAME_DIFFICULTIES, GAME_RULES, createInstantGame, createInstantLevel, ruleCondition, addGamePieces } from '../src/components/gen3d/gameTemplates.js';
import { validateGameProject, compileGameProject, importLevelSnapshot, createGameProject, addLevel, placeObject, addClearCondition, removePlacement, ENEMY_ATTACKS } from '../src/components/gen3d/gameProject.js';
import { createGameRuntime, validateGeneratedGameCode, inspectGameSession } from '../src/components/gen3d/gameRuntime.js';
import { WORLD_THEMES, WORLD_SIZES } from '../src/components/gen3d/worldLayout.js';
import { worldHelpers } from '../src/components/gen3d/worldKit.js';
import { buildActor } from '../src/components/gen3d/actorKit.js';
import { levelEditingHelpers } from '../src/components/gen3d/levelEditing.js';

const MAT = { scanned: async (id, { repeat, normalStrength, aoIntensity, variant, ...rest } = {}) => new THREE.MeshStandardMaterial(rest) };
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

// Runs compiled project source against the real runtime, as the viewer's host module does.
async function play(project) {
  const callbacks = [], events = new EventTarget(), root = new THREE.Group();
  const addUpdateCallback = callback => callbacks.push(callback);
  const GAME = createGameRuntime({ THREE, eventTarget: events, addUpdateCallback });
  const H = { ...levelEditingHelpers, ...worldHelpers, actor: (kind, options) => buildActor(kind, options, addUpdateCallback) };
  await new AsyncFunction('THREE', 'root', 'H', 'MAT', 'GAME', 'addUpdateCallback', 'setObjectInfo', compileGameProject(project))(THREE, root, H, MAT, GAME, addUpdateCallback, () => {});
  root.updateMatrixWorld(true);
  const key = (type, code) => { const event = new Event(type); Object.defineProperty(event, 'code', { value: code }); events.dispatchEvent(event); };
  const run = seconds => { for (let t = 0; t < seconds; t += 1 / 60) for (const callback of callbacks) callback({ deltaTime: 1 / 60, time: t }); };
  return { game: GAME.active, root, key, run };
}

test('every template yields a publishable project whose objective can be completed', () => {
  for (const theme of Object.keys(WORLD_THEMES)) for (const size of Object.keys(WORLD_SIZES)) for (const { id } of GAME_TEMPLATES) for (const difficulty of GAME_DIFFICULTIES) for (let seed = 1; seed < 400; seed += 57) {
    const project = createInstantGame({ template: id, theme, size, difficulty, seed }), level = project.levels[0], label = `${id}/${theme}/${size}/${difficulty}/${seed}`;
    assert.deepEqual(validateGameProject(project), { ok: true, errors: [] }, label);
    assert.equal(validateGeneratedGameCode(compileGameProject(project)).ok, true, label);
    const count = role => level.placements.filter(placement => placement.role === role).length;
    assert.equal(count('player'), 1, label);
    assert.equal(count('goal'), 1, label);
    for (const condition of level.clearConditions) {
      if (condition.type === 'collect') assert.ok(condition.all && count('collectible') >= 1, `${label}: the objective counts crystals that exist`);
      if (condition.type === 'defeat') assert.ok(condition.all && count('enemy') >= 1, label);
      if (condition.type === 'reach') assert.ok(level.placements.some(placement => placement.id === condition.targetPlacementId), label);
    }
    assert.ok(count('enemy') >= 1, `${label}: a game needs a threat`);
  }
});

test('harder difficulties add threats without changing the objective', () => {
  const [easy, hard] = ['easy', 'hard'].map(difficulty => createInstantGame({ template: 'collect', theme: 'forest', size: 'large', difficulty, seed: 3 }).levels[0]);
  const enemies = level => level.placements.filter(placement => placement.role === 'enemy');
  assert.ok(enemies(hard).length > enemies(easy).length);
  assert.ok(enemies(hard)[0].settings.speed > enemies(easy)[0].settings.speed);
  assert.deepEqual(hard.clearConditions.map(condition => condition.type), easy.clearConditions.map(condition => condition.type));
  assert.throws(() => createInstantGame({ template: 'racing' }), /collect, hunt, survive, escape/);
  assert.throws(() => createInstantGame({ difficulty: 'brutal' }), /easy, normal or hard/);
});

test('an instant game is running, collidable and winnable in the real runtime', async () => {
  const project = createInstantGame({ prompt: 'a haunted castle dungeon', template: 'collect', difficulty: 'easy' });
  const { game, root, key, run } = await play(project);
  assert.deepEqual(inspectGameSession(game, root).errors, []);
  assert.ok(game.solids.size >= 20, 'the level walls are registered as solids');
  const player = game.actors.get('player').object, level = project.levels[0];
  assert.deepEqual(player.position.toArray(), [level.entry.x, level.entry.y, level.entry.z]);
  // Hold one direction far longer than the map is wide: the walls must stop the player inside it.
  key('keydown', 'KeyA');
  run(20);
  key('keyup', 'KeyA');
  const half = 13 * 4 / 2;
  assert.ok(Math.abs(player.position.x) < half && Math.abs(player.position.z) < half, `player left the map at ${player.position.x}`);
  for (const solid of game.solids.values()) assert.ok(!(player.position.x > solid.bounds.min.x && player.position.x < solid.bounds.max.x && player.position.z > solid.bounds.min.z && player.position.z < solid.bounds.max.z), 'player is inside a wall');
  // Touching each crystal and then the portal completes the level.
  game.restart();
  const crystals = level.placements.filter(placement => placement.role === 'collectible');
  for (const crystal of crystals) { player.position.set(crystal.position.x, crystal.position.y, crystal.position.z); run(0.05); }
  assert.equal(game.state.score, crystals.length);
  assert.equal(game.phase, 'running', 'crystals alone do not finish a collect-and-escape game');
  const portal = level.placements.find(placement => placement.role === 'goal');
  player.position.set(portal.position.x, portal.position.y, portal.position.z);
  run(0.05);
  assert.equal(game.phase, 'won');
});

test('terrain games keep the player and enemies on the ground they are drawn on', async () => {
  const project = createInstantGame({ template: 'survive', theme: 'forest', size: 'small', seed: 21 });
  const { game, run } = await play(project);
  const heightAt = worldHelpers.worldGround(game.levels.get(project.levels[0].id).object), player = game.actors.get('player').object;
  run(6);
  assert.ok(Math.abs(player.position.y - heightAt(player.position.x, player.position.z)) < 0.02);
  const chasers = [...game.actors.values()].filter(actor => actor.behavior && actor.object.position.distanceTo(actor.spawn) > 0.5);
  assert.ok(chasers.length > 0, 'enemies pursue in a survival game');
  for (const actor of chasers) assert.ok(Math.abs(actor.object.position.y - heightAt(actor.object.position.x, actor.object.position.z)) < 0.02);
});

test('a guardian of an instant game winds up where the player can see it before its blow lands, and misses one who steps away', async () => {
  for (const [theme, attack] of [['dungeon', 'strike'], ['forest', 'pounce']]) {
    const project = createInstantGame({ template: 'hunt', theme, size: 'small', seed: 5 }), { game, run } = await play(project);
    const player = game.actors.get('player'), guard = [...game.actors.values()].find(actor => actor.behavior?.attacks);
    assert.equal(guard?.behavior.attacks[0].id, attack, `${theme}: its guardians ${attack}`);
    const heard = [], move = ENEMY_ATTACKS[attack];
    game.on('*', event => { if (event.actor === guard) heard.push({ ...event, when: game.state.elapsed }); });
    const first = type => heard.find(event => event.type === type);
    const wait = type => { for (let i = 0; i < 600 && !first(type); i++) run(1 / 60); return first(type); };
    // The player walks up to it from whichever side is open.
    const at = guard.object.getWorldPosition(new THREE.Vector3());
    const side = [[0, 1.2], [1.2, 0], [0, -1.2], [-1.2, 0]].find(([x, z]) => { player.object.position.set(at.x + x, at.y, at.z + z); run(.05); return guard.combat.seen; });
    assert.ok(side, `${theme}: the guardian sees a player standing next to it`);
    const warned = wait('windup'), struck = wait('hit');
    assert.ok(warned && struck, `${theme}: it warned and it struck, heard ${heard.map(event => event.type)}`);
    assert.deepEqual(heard.filter(event => event.type === 'damage'), [], 'it hurt with its blow, not by standing near');
    const waited = struck.when - warned.when;
    assert.ok(waited >= move.windup - 1e-9 && waited < move.windup + 1 / 30, `${theme}: the blow came ${waited} s after the warning`);
    assert.equal(struck.damage, 20, 'for the damage of its difficulty');
    // The next time it winds up, the player is gone before the blow.
    wait('recover');
    heard.length = 0;
    assert.ok(wait('windup'), `${theme}: it swings again`);
    player.object.position.set(at.x + side[0] * 8, player.object.position.y, at.z + side[1] * 8);
    wait('recover');
    assert.ok(first('miss') && !first('hit'), `${theme}: a player who steps away is missed, heard ${heard.map(event => event.type)}`);
  }
  // A survival game is still the swarm it was: on the player's heels from anywhere, hurting by touch.
  const { game } = await play(createInstantGame({ template: 'survive', theme: 'dungeon', size: 'small', seed: 5 }));
  const pack = [...game.actors.values()].filter(actor => actor.tags.has('enemy'));
  assert.ok(pack.length > 0 && pack.every(actor => actor.behavior.type === 'chase' && actor.behavior.range === 60 && !actor.behavior.attacks && actor.combat === undefined));
});

test('adding instant levels to a project keeps one hero that stays visible in every level', async () => {
  const project = createInstantGame({ template: 'escape', theme: 'dungeon', size: 'small', seed: 2 }), next = createInstantGame({ template: 'escape', theme: 'forest', size: 'small', seed: 4 });
  const second = importLevelSnapshot(project, { level: next.levels[0], objects: next.objects, interactions: [] });
  assert.equal(project.levels.length, 2);
  const { game, root, run } = await play(project);
  const player = game.actors.get('player').object, shown = node => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true; };
  assert.equal(shown(player), true, 'the hero is visible in the first level');
  const portal = project.levels[0].placements.find(placement => placement.role === 'goal');
  player.position.set(portal.position.x, portal.position.y, portal.position.z);
  run(0.1);
  assert.equal(game.activeLevelId, second.id);
  assert.equal(shown(player), true, 'the hero moves with the active level instead of hiding with the old one');
  assert.equal(game.phase, 'running');
  assert.deepEqual(player.position.toArray().map(v => +v.toFixed(3)), [second.entry.x, second.entry.y, second.entry.z].map(v => +v.toFixed(3)));
});

test('an instant level is ordinary level source with its plan', () => {
  const level = createInstantLevel({ prompt: 'snowy mountain pass' });
  assert.equal(level.blueprint.theme, 'snow');
  assert.equal(level.title, 'snowy mountain pass');
  assert.match(level.code, /H\.world\(/);
  assert.notDeepEqual(createInstantLevel({ prompt: 'snowy mountain pass', variation: 1 }).blueprint.seed, level.blueprint.seed);
});

test('"every" objectives are counted from the level, so editing it cannot make the game unwinnable', async () => {
  // A fixed target went stale as soon as a crystal was added or removed in the editor.
  const project = createInstantGame({ template: 'collect', theme: 'station', size: 'small', seed: 8 }), level = project.levels[0];
  const crystals = () => level.placements.filter(placement => placement.role === 'collectible');
  const target = () => Number(compileGameProject(project).match(/"type":"collect","label":"Collect every crystal","target":(\d+)/)[1]);
  assert.equal(target(), crystals().length);
  removePlacement(project, level.id, crystals()[0].id);
  assert.equal(target(), crystals().length);
  for (const crystal of crystals()) removePlacement(project, level.id, crystal.id);
  assert.match(validateGameProject(project).errors.join(' '), /needs at least one collectible/);
});

test('a level becomes a game by hand: built-in pieces keep their role and rules need no model', async () => {
  const project = createGameProject({ title: 'Hand built' });
  const level = addLevel(project, { title: 'Yard', code: 'root.add(new THREE.Mesh(new THREE.BoxGeometry(30, 1, 30).translate(0, -.5, 0)));' });
  const pieces = addGamePieces(project), piece = title => project.objects.find(object => object.title === title);
  assert.deepEqual(pieces.map(item => item.role), ['player', 'enemy', 'enemy', 'collectible', 'collectible', 'buff', 'goal', 'trap', 'checkpoint', 'prop', 'prop', 'prop']);
  assert.deepEqual(addGamePieces(project), [], 'pieces are added once');
  const themed = createInstantGame({ prompt: 'castle dungeon', template: 'collect' });
  assert.equal(addGamePieces(themed).some(item => ['Hero', 'Crystal', 'Portal'].includes(item.title)), false, 'a themed piece the game already has is not offered twice');
  assert.throws(() => ruleCondition(level, 'collect'), /Place a collectible first/);
  assert.throws(() => ruleCondition(level, 'reach'), /Place a goal or set the finish position first/);
  assert.throws(() => ruleCondition(level, 'race'), new RegExp(GAME_RULES.join(', ')));
  // The editor places a palette piece with the role and tuning the asset carries.
  const drop = (title, x) => placeObject(project, level.id, piece(title).id, { position: { x, y: 0, z: 0 }, role: piece(title).role, settings: piece(title).settings });
  drop('Hero', 0); drop('Coin', 3); drop('Coin', 6); drop('Portal', 9);
  for (const rule of ['collect', 'reach']) addClearCondition(project, level.id, ruleCondition(level, rule));
  assert.deepEqual(validateGameProject(project), { ok: true, errors: [] });
  const { game, run, key } = await play(project);
  key('keydown', 'KeyD');
  run(1.5);
  assert.equal(game.state.score, 2, 'walking over the coins collects them');
  run(1.5);
  assert.equal(game.phase, 'won');
});
