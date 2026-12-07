import test from 'node:test';
import assert from 'node:assert/strict';
import { shotSettings, withShotTime, medianSeconds, estimateShots, overLimit, KEEP, DEFAULT_RENDER_LIMIT_MINUTES } from '../src/shared/renderEstimate.js';
import { runMediaProduction, shotParams, shotsLeft } from '../src/services/company/mediaProduction.js';
import { musicVideoForge, mangaToAnime } from '../src/skills/mediaProduction.js';

// A market proposal for rendering rests on one fact: how long a shot took on this device at the same
// settings. No measurement, no estimate, and no proposal from it.
test('a shot is timed per settings, and only a time measured at the same settings estimates it', () => {
  const music = shotSettings(shotParams(musicVideoForge.id, 10)), anime = shotSettings(shotParams(mangaToAnime.id, 10)), short = shotSettings(shotParams(musicVideoForge.id, 3.27));
  assert.equal(music, '512x288:240f:8s');
  assert.equal(anime, '512x512:240f:8s');
  assert.equal(short, '512x288:124f:8s', 'a short last shot still renders its minimum frames');
  let timings = {};
  for (const seconds of [300, 280, 900]) timings = withShotTime(timings, music, seconds);
  assert.equal(medianSeconds(timings, music), 300);
  assert.equal(medianSeconds(timings, anime), null, 'a time measured at other settings says nothing about these');
  assert.deepEqual(estimateShots(timings, [{ settings: music }, { settings: music }]), { shots: 2, seconds: 600, unmeasured: [] });
  assert.deepEqual(estimateShots(timings, [{ settings: music }, { settings: short }]), { shots: 2, seconds: null, unmeasured: [short] });
  timings = withShotTime(timings, music, 310);
  assert.equal(medianSeconds(timings, music), 305, 'an even count takes the middle two');
  assert.deepEqual(withShotTime(timings, music, 0), timings, 'a time that is not one is not kept');
  for (let i = 0; i < KEEP + 5; i++) timings = withShotTime(timings, anime, 100 + i);
  assert.equal(timings[anime].length, KEEP, 'only the latest measurements are kept');
  assert.throws(() => shotSettings({ width: 512 }), /size, frames and steps/);
});

test('the shots left are over the owner\'s limit only when measured, one hour by default', () => {
  assert.equal(DEFAULT_RENDER_LIMIT_MINUTES, 60);
  assert.equal(overLimit({ shots: 13, seconds: 3601, unmeasured: [] }), true);
  assert.equal(overLimit({ shots: 13, seconds: 3600, unmeasured: [] }), false);
  assert.equal(overLimit({ shots: 13, seconds: 3601, unmeasured: [] }, 120), false, 'the owner\'s own limit is the one compared');
  assert.equal(overLimit({ shots: 13, seconds: null, unmeasured: ['512x288:240f:8s'] }), false, 'unmeasured is never over: nothing is proposed from a guess');
  assert.equal(overLimit({ shots: 0, seconds: 0, unmeasured: [] }), false);
});

test('a production keeps its shot list with settings, and times each shot it renders here', async () => {
  const store = new Map(), recorded = [];
  const texts = [JSON.stringify({ title: 'Night Train', musicPrompt: 'Ambient piano', visualConcept: 'Blue train', lyrics: '' }),
    JSON.stringify({ shots: Array.from({ length: 3 }, (_, i) => ({ imagePrompt: `Scene ${i}`, motion: `Pan ${i}` })) })];
  let count = 0, failVideo = 2;
  const deps = {
    load: async key => structuredClone(store.get(key)), save: async (key, value) => { store.set(key, structuredClone(value)); },
    create: async (action) => {
      if (action.pipeline === 'video' && --failVideo === 0) throw new Error('H3 interrupted');
      return { pipeline: action.pipeline, payload: action.pipeline === 'text' ? texts.shift() : `/tmp/${++count}-${action.pipeline}`, meta: {} };
    },
    persist: async artifact => artifact, probe: async () => ({ durationSeconds: 23.27 }), imageBytes: async path => `bytes:${path}`,
    compose: async spec => ({ path: `/tmp/final.mp4`, durationSeconds: 23.27, spec }),
    recordShot: async (settings, seconds) => recorded.push({ settings, seconds }),
  };
  const context = { companyId: 'estimate', issueId: 'task' }, inputs = { brief: 'Night train', duration: 30, soundtrack: '/tmp/song.wav', h3Accepted: true };
  await assert.rejects(runMediaProduction(musicVideoForge.id, inputs, context, deps), /H3 interrupted/);
  const [state] = [...store.values()];
  assert.deepEqual(state.shots.map(s => s.settings), ['512x288:240f:8s', '512x288:240f:8s', '512x288:124f:8s']);
  assert.deepEqual(shotsLeft(state).map(s => s.index), [1, 2], 'the shot rendered before the failure is not left');
  assert.equal(recorded.length, 1, 'a failed render is not a measurement');
  await runMediaProduction(musicVideoForge.id, inputs, context, deps);
  assert.deepEqual(recorded.map(r => r.settings), ['512x288:240f:8s', '512x288:240f:8s', '512x288:124f:8s'], 'resuming times only the shots rendered now');
  assert.ok(recorded.every(r => r.seconds >= 0));
  assert.deepEqual(shotsLeft([...store.values()][0]), []);
});
