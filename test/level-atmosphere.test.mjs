import test from 'node:test';
import assert from 'node:assert/strict';
import { ATMOSPHERES, resolveAtmosphere, hazeColor, hazeDensity, hazeFrom, levelLightBalance, findAtmosphere } from '../src/components/gen3d/atmosphere.js';
import { WORLD_THEMES, WORLD_SIZES } from '../src/components/gen3d/worldLayout.js';
import { sceneContract } from '../src/components/gen3d/generationContract.js';

const day = { main: { intensity: 3 }, hemisphere: { intensity: 1 }, skyTop: 0x1166dd, skyMid: 0x55aaff, skyBottom: 0xaaddff };
// Exponential-squared fog, as the renderer applies it.
const hidden = (density, distance) => 1 - Math.exp(-((density * distance) ** 2));

test('a level with a mistyped or missing mood still renders as a sunlit exterior', () => {
  for (const value of [undefined, null, 'no-such-mood', 42, { preset: 'typo' }]) {
    const mood = resolveAtmosphere(value);
    assert.equal(mood.interior, false);
    assert.ok(mood.sun > 0 && mood.haze > 0);
  }
  const wild = resolveAtmosphere({ preset: 'forest', haze: 99, sun: -4, ambient: NaN, clouds: 7, sky: 'blue' });
  assert.deepEqual([wild.haze, wild.sun, wild.clouds, wild.sky], [1, 0, 1, null]);
  assert.equal(wild.ambient, ATMOSPHERES.forest.ambient);
});

test('an interior has no sun, sky or clouds, so its own lamps light it', () => {
  for (const id of ['dungeon', 'station', 'temple', 'cave']) {
    const mood = resolveAtmosphere({ preset: id, sun: 3, clouds: 1 }), balance = levelLightBalance(day, mood);
    assert.equal(mood.interior, true);
    assert.deepEqual([mood.sun, mood.clouds, balance.main], [0, 0, 0], id);
    assert.equal(hazeColor(day, mood), mood.color, 'the dark beyond the walls is the void colour, not the sky');
  }
});

test('levels drop the object studio fills: one sun gives form, the sky fills the shade', () => {
  for (const id of ['clear', 'forest', 'desert', 'snow', 'misty', 'alien']) {
    const balance = levelLightBalance(day, resolveAtmosphere(id));
    assert.deepEqual([balance.fill, balance.fill2, balance.rim, balance.bounce], [0, 0, 0, 0], id);
    assert.ok(balance.main > balance.hemi * 2, `${id}: the sun must dominate`);
    assert.ok(balance.hemi > 0 && balance.environment > 0, `${id}: shade must not be black`);
  }
});

test('haze dissolves the distance and leaves the play area readable at every level size', () => {
  for (const [id, mood] of Object.entries(ATMOSPHERES)) {
    for (const { half } of Object.values(WORLD_SIZES)) {
      const extent = half * 2, density = hazeDensity(resolveAtmosphere(id), extent);
      assert.ok(hidden(density, extent / 2) < .2, `${id}: half a level away must stay clear`);
      if (!mood.interior) assert.ok(hidden(density, 1400) > .85, `${id}: the horizon must fade into the sky`);
    }
  }
  assert.equal(hazeDensity(resolveAtmosphere({ haze: 0 }), 100), 0);
});

test('an overview from outside the level looks through thinner haze than a player inside it', () => {
  const density = hazeDensity(resolveAtmosphere('forest'), 100);
  assert.equal(hazeFrom(density, 0, 100), density);
  assert.ok(hazeFrom(density, 150, 100) < density / 2);
  assert.ok(hazeFrom(density, 300, 100) < hazeFrom(density, 150, 100));
});

test('an airless world keeps its black sky at any time of day', () => {
  const moon = resolveAtmosphere(WORLD_THEMES.moon.atmosphere);
  assert.equal(moon.sky.length, 3);
  assert.ok(moon.sky.every(colour => colour < 0x202040));
  assert.equal(moon.clouds, 0);
  assert.equal(resolveAtmosphere('forest').sky, null, 'other moods follow the time-of-day sky');
});

test('every world theme declares a mood that matches its construction', () => {
  for (const [id, theme] of Object.entries(WORLD_THEMES)) {
    assert.ok(ATMOSPHERES[theme.atmosphere], `${id} names a known mood`);
    assert.equal(ATMOSPHERES[theme.atmosphere].interior, theme.layout !== 'terrain', `${id}: rooms are interiors, terrain is open air`);
  }
});

test('a mood is plain data found anywhere under the level root, and generated levels are told about it', () => {
  const root = { traverse(visit) { visit({ userData: {} }); visit({ userData: { atmosphere: 'cave' } }); visit({ userData: { atmosphere: 'forest' } }); } };
  assert.equal(findAtmosphere(root), 'cave');
  assert.equal(findAtmosphere(null), null);
  assert.deepEqual(JSON.parse(JSON.stringify(resolveAtmosphere('alien'))), resolveAtmosphere('alien'));
  const contract = sceneContract('level');
  assert.match(contract, /root\.userData\.atmosphere/);
  for (const id of Object.keys(ATMOSPHERES)) assert.ok(contract.includes(id), `the level contract lists ${id}`);
  assert.doesNotMatch(sceneContract('object'), /userData\.atmosphere/, 'objects keep the studio presentation');
});

test('a level lit by its own probe leans on the sun and its lamps, not on flat fill', () => {
  const preset = { main: { intensity: 1.8 }, hemisphere: { intensity: .8 }, skyBottom: 0x99bbdd, skyMid: 0x88aacc };
  const open = resolveAtmosphere('forest'), plain = levelLightBalance(preset, open), probed = levelLightBalance(preset, open, { probe: true });
  // The probe already holds the sky and the sunlit ground: counting them again would wash the shade out.
  assert.ok(probed.main / probed.hemi > plain.main / plain.hemi * 1.5, `${probed.main / probed.hemi} vs ${plain.main / plain.hemi}`);
  assert.ok(probed.environment > plain.environment && probed.exposure < plain.exposure);
  const sealed = resolveAtmosphere('dungeon'), dim = levelLightBalance(preset, sealed), lit = levelLightBalance(preset, sealed, { probe: true });
  assert.equal(lit.main, 0, 'no sun reaches a sealed room');
  assert.ok(lit.hemi < dim.hemi * .5 && lit.environment > dim.environment, 'lamp-lit stone lights the corners, not a sky the room cannot see');
});

test('air is the light caught in the haze, and an airless world has none', () => {
  assert.equal(resolveAtmosphere('forest').air, 1);
  assert.equal(resolveAtmosphere('alien').air, 0);
  assert.equal(resolveAtmosphere({ preset: 'dungeon', air: .4 }).air, .4);
  assert.equal(resolveAtmosphere({ preset: 'dungeon', air: 7 }).air, 1, 'out-of-range values are clamped, not thrown');
});
