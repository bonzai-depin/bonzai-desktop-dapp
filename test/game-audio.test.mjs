import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EVENT_SOUNDS, MUSIC_MOODS, SOUND_NAMES, createGameAudio, keepTrack, moodOf, musicPlan, renderMusic, renderSound, soundtrackFor, trackFor } from '../src/components/gen3d/gameAudio.js';
import { createGameRuntime } from '../src/components/gen3d/gameRuntime.js';

const peakOf = samples => { let peak = 0; for (const value of samples) peak = Math.max(peak, Math.abs(value)); return peak; };
const loudness = samples => { let sum = 0; for (const value of samples) sum += value * value; return Math.sqrt(sum / samples.length); };

// Web Audio as far as the engine uses it: what was started, and through what.
function fakeAudio() {
  const started = [], decoded = [];
  const gain = () => ({ gain: { value: 1, setTargetAtTime(value) { this.value = value; } }, connect() {} });
  class Context {
    constructor() { this.sampleRate = 8000; this.currentTime = 0; this.state = 'running'; this.destination = {}; this.closed = false; Context.made.push(this); }
    createGain() { return gain(); }
    createBuffer(channels, length, rate) { return { length, rate, copyToChannel() {} }; }
    createBufferSource() { const source = { playbackRate: { value: 1 }, loop: false, connect() {}, start() { started.push(source); }, stop() { source.stopped = true; } }; return source; }
    async decodeAudioData(bytes) { decoded.push(bytes.byteLength); return { length: 8000, rate: 8000, decoded: true }; }
    close() { this.closed = true; return Promise.resolve(); }
  }
  Context.made = [];
  return { Context, started, decoded };
}
const session = () => { const heard = new Map(); return { on(event, callback) { heard.set(event, [...(heard.get(event) ?? []), callback]); return () => heard.delete(event); }, emit(event, detail) { for (const callback of heard.get(event) ?? []) callback(detail); }, heard }; };
const settle = ms => new Promise(resolve => setTimeout(resolve, ms));

test('every effect a game can play is a real sound: audible, bounded and short', () => {
  assert.ok(SOUND_NAMES.length >= 18);
  for (const name of SOUND_NAMES) {
    const samples = renderSound(name, { sampleRate: 22050 });
    assert.ok(samples instanceof Float32Array && samples.length > 22050 * .03 && samples.length < 22050 * 3, `${name} lasts ${(samples.length / 22050).toFixed(2)} s`);
    assert.ok(samples.every(Number.isFinite), `${name} has no broken samples`);
    assert.ok(peakOf(samples) > .05 && peakOf(samples) <= .9001, `${name} peaks at ${peakOf(samples).toFixed(2)}`);
    assert.ok(Math.abs(samples.at(-1)) < .02, `${name} ends without a click`);
    assert.deepEqual(renderSound(name, { sampleRate: 22050 }), samples, `${name} is the same sound every time`);
  }
  assert.throws(() => renderSound('explosion'), /Unknown sound "explosion"\. Use one of: collect/);
});

test('each event the runtime raises has a sound of its own', () => {
  for (const event of ['collect', 'jump', 'damage', 'defeat', 'interaction', 'objective', 'level-clear', 'win', 'lose', 'fall', 'start']) assert.ok(SOUND_NAMES.includes(EVENT_SOUNDS[event]), event);
  assert.notEqual(EVENT_SOUNDS.win, EVENT_SOUNDS.lose);
  assert.ok(Object.values(EVENT_SOUNDS).every(name => SOUND_NAMES.includes(name)));
});

test('an enemy attack is heard coming: the wind-up, the swing and a broken swing each sound different', () => {
  const cues = ['windup', 'attack', 'stagger'].map(event => EVENT_SOUNDS[event]);
  assert.ok(cues.every(name => SOUND_NAMES.includes(name)), cues.join());
  assert.equal(new Set(cues).size, 3);
  // The warning is the long one: it has to be heard before the blow it warns of.
  assert.ok(renderSound(EVENT_SOUNDS.windup).length > renderSound(EVENT_SOUNDS.attack).length);
  // A landed blow already sounds as the damage it does; a second cue on the same frame would only be louder.
  assert.equal(EVENT_SOUNDS.hit, undefined);
  const { Context, started } = fakeAudio(), audio = createGameAudio({ Context, muted: false }), bound = session();
  audio.bind(bound);
  const swing = { action: 'guard:slash:1' };
  for (const event of ['windup', 'attack', 'stagger']) { const before = started.length; bound.emit(event, swing); assert.equal(started.length, before + 1, `${event} plays`); }
  for (const event of ['hit', 'miss', 'recover']) { const before = started.length; bound.emit(event, swing); assert.equal(started.length, before, `${event} is silent`); }
  // A game written before enemies could fight may raise an event of its own called "attack": it gains no sound.
  for (const event of ['windup', 'attack', 'stagger']) { const before = started.length; bound.emit(event); bound.emit(event, { by: 'player' }); assert.equal(started.length, before, `a game's own ${event} event is as silent as it was`); }
  audio.dispose();
});

test('music is written for a mood, the same for the same game, and loops without a seam', () => {
  assert.deepEqual([...MUSIC_MOODS].sort(), ['calm', 'dark', 'heroic', 'mystery', 'playful', 'tense']);
  for (const mood of MUSIC_MOODS) {
    const plan = musicPlan({ mood, seed: 7 });
    assert.deepEqual(musicPlan({ mood, seed: 7 }), plan, `${mood} is composed the same twice`);
    assert.notDeepEqual(musicPlan({ mood, seed: 8 }).notes, plan.notes, `${mood} differs from game to game`);
    assert.ok(plan.seconds > 10 && plan.seconds < 40 && plan.notes.length > 30);
    assert.ok(plan.notes.every(note => note.at >= 0 && note.at < plan.seconds), 'every note starts inside the loop');
    const samples = renderMusic(plan, { sampleRate: 8000 });
    assert.equal(samples.length, Math.round(plan.seconds * 8000));
    assert.ok(peakOf(samples) <= .8001 && loudness(samples) > .01, `${mood} is audible and never clips`);
    // The step from the last sample back to the first is no larger than the steps inside the loop.
    let inside = 0;
    for (let i = 1; i < samples.length; i++) inside = Math.max(inside, Math.abs(samples[i] - samples[i - 1]));
    assert.ok(Math.abs(samples[0] - samples.at(-1)) <= inside, `${mood} joins end to start`);
    // And the end is not a fade to nothing: a loop that dies away before it repeats is heard as a gap.
    assert.ok(loudness(samples.slice(-4000)) > loudness(samples) * .25, `${mood} still sounds where it repeats`);
  }
  assert.equal(musicPlan({ mood: 'polka' }).mood, 'calm', 'an unknown mood is a calm one');
  assert.ok(musicPlan({ mood: 'tense' }).tempo > musicPlan({ mood: 'dark' }).tempo);
});

test('a game is scored by its own words', () => {
  assert.equal(moodOf('Escape the haunted crypt before the ghost finds you'), 'dark');
  assert.equal(moodOf('A zombie survival shooter against the countdown'), 'tense');
  assert.equal(moodOf('A knight on a quest to the dragon castle'), 'heroic');
  assert.equal(moodOf('Solve the puzzle of the ancient temple'), 'mystery');
  assert.equal(moodOf('A cute candy platformer with coins'), 'playful');
  assert.equal(moodOf('Collect three shells on the beach of a quiet island'), 'calm');
  assert.equal(moodOf('Zxqv'), 'calm');
  assert.equal(moodOf(null), 'calm');
});

test('the track asked of the music model is named by the game, so it is made once', () => {
  const about = { title: 'Island run', about: 'Collect three shells on the beach' }, wanted = soundtrackFor(about);
  assert.deepEqual(soundtrackFor(about), wanted);
  assert.match(wanted.key, /^m[0-9a-f]{8}$/);
  assert.equal(wanted.mood, 'calm');
  assert.match(wanted.prompt, /^instrumental video game background music, .*seamless loop, no vocals\. For a game: Island run\. Collect three shells/);
  assert.equal(wanted.duration, 30);
  assert.equal(wanted.bpm, musicPlan({ mood: 'calm' }).tempo, 'the made track keeps the tempo of the one it replaces');
  assert.notEqual(soundtrackFor({ ...about, title: 'Harbour run' }).key, wanted.key);
  assert.equal(soundtrackFor({ ...about, mood: 'tense' }).mood, 'tense', 'a mood the game states wins over one guessed');
  assert.equal(soundtrackFor({ ...about, mood: 'polka' }).mood, 'calm');
  assert.ok(soundtrackFor({ title: 'x', about: 'y'.repeat(5000) }).prompt.length < 500);
});

test('a few made tracks are kept so a restarted game has its music at once', () => {
  for (let i = 0; i < 6; i++) keepTrack(`track-${i}`, new ArrayBuffer(8 + i));
  assert.equal(trackFor('track-0'), null);
  assert.equal(trackFor('track-1'), null);
  assert.equal(trackFor('track-5').byteLength, 13);
  assert.equal(trackFor('never-made'), null);
});

test('where there is no sound to play, a game runs silent rather than failing', () => {
  const audio = createGameAudio({ Context: undefined, muted: false }), bound = session();
  assert.equal(audio.play('collect'), false);
  assert.equal(audio.music({ mood: 'tense' }), false);
  const wanted = audio.bind(bound, { title: 'Island run' });
  assert.equal(wanted.kind, 'music');
  assert.doesNotThrow(() => { bound.emit('start'); bound.emit('collect'); bound.emit('move', { actor: { grounded: true } }); bound.emit('win'); });
  assert.throws(() => audio.play('explosion'), /Unknown sound/, 'a wrong name is still told to whoever asked');
  audio.dispose();
});

test('the events of a game are heard, its music starts with it, and the mute switch silences both', async () => {
  const { Context, started } = fakeAudio(), audio = createGameAudio({ Context, muted: false }), bound = session();
  audio.bind(bound, { title: 'Crypt', about: 'Escape the haunted crypt' });
  assert.equal(Context.made.length, 0, 'nothing is opened until there is something to play: browsers refuse sound before a gesture');
  bound.emit('collect');
  assert.equal(started.length, 1);
  assert.ok(started[0].playbackRate.value > .9 && started[0].playbackRate.value < 1.1 && !started[0].loop);
  bound.emit('start');
  await settle(320);
  const music = started.find(source => source.loop);
  assert.ok(music, 'music loops under the game a moment after it starts');
  assert.equal(audio.soundtrack.mood, 'dark');
  assert.equal(audio.wanted().key, audio.soundtrack.key, 'and the workspace is told which track would replace it');

  const before = started.length;
  bound.emit('move', { actor: { grounded: false } });
  assert.equal(started.length, before, 'no footfall in the air');
  Context.made[0].currentTime = 1;
  bound.emit('move', { actor: { grounded: true } });
  bound.emit('move', { actor: { grounded: true } });
  assert.equal(started.length, before + 1, 'one footfall a stride, not one a frame');

  audio.setMuted(true);
  assert.equal(audio.muted, true);
  bound.emit('collect'); bound.emit('win');
  assert.equal(started.length, before + 1, 'muted, nothing new is played');
  audio.setMuted(false);
  bound.emit('collect');
  assert.equal(started.length, before + 2);

  audio.dispose();
  assert.ok(Context.made[0].closed && music.stopped, 'leaving the game stops its sound');
  assert.equal(bound.heard.size, 0, 'and stops listening to it');
  assert.equal(audio.play('collect'), false);
});

test('a track made by the music model takes the place of the composed loop', async () => {
  const { Context, started, decoded } = fakeAudio(), audio = createGameAudio({ Context, muted: false }), bound = session();
  const wanted = audio.bind(bound, { title: 'Harbour', about: 'A stroll through a village' });
  keepTrack(wanted.key, new ArrayBuffer(64));
  assert.equal(audio.wanted(), null, 'once it is held, it is not asked for again');
  bound.emit('start');
  await settle(320);
  assert.deepEqual(decoded, [64]);
  assert.ok(started.some(source => source.loop && source.buffer.decoded), 'the made track is what loops');
  assert.equal(await audio.track(null), false);
  audio.dispose();
});

test('every game made by the runtime sounds, and a sound asked for by a wrong name never stops it', () => {
  const calls = [], warnings = [], warn = console.warn;
  const audio = { muted: false, bind(bound, about) { calls.push(['bind', about]); }, play(name) { if (name === 'explosion') throw new Error('Unknown sound "explosion"'); calls.push(['play', name]); }, music(options) { calls.push(['music', options]); }, stopMusic() { calls.push(['stopMusic']); }, setMuted() {}, dispose() { calls.push(['dispose']); } };
  const runtime = createGameRuntime({ THREE, eventTarget: new EventTarget(), audio: () => audio });
  const game = runtime.create({ title: 'Relic run', description: 'A quest through the ancient temple', objectives: [{ id: 'relics', type: 'collect', label: 'Collect two relics', target: 2, tag: 'relic' }] });
  assert.equal(game.audio, audio);
  assert.equal(calls[0][0], 'bind');
  assert.equal(calls[0][1].title, 'Relic run');
  assert.match(calls[0][1].about, /ancient temple.*Collect two relics/, 'the music is chosen from what the game says of itself');
  console.warn = message => warnings.push(message);
  try {
    assert.equal(game.sound('hit', { volume: .5 }), game);
    assert.doesNotThrow(() => game.sound('explosion'));
  } finally { console.warn = warn; }
  assert.match(warnings.join(' '), /Unknown sound "explosion"/, 'the mistake is reported where its author can see it');
  game.music({ mood: 'tense' }); game.music(false);
  assert.deepEqual(calls.slice(1).map(call => call[0]), ['play', 'music', 'stopMusic']);
  runtime.dispose();
  assert.equal(calls.at(-1)[0], 'dispose');
  assert.doesNotThrow(() => createGameRuntime({ THREE, eventTarget: new EventTarget(), audio: null }).create({ title: 'Silent' }).sound('hit'), 'a silent runtime is still a runtime');
});

test('a real game played through the real engine is heard: collecting, then winning', () => {
  const { Context, started } = fakeAudio();
  const runtime = createGameRuntime({ THREE, eventTarget: new EventTarget(), audio: () => createGameAudio({ Context, muted: false }) });
  const game = runtime.create({ title: 'Relic run', objectives: [{ id: 'relics', type: 'collect', label: 'Collect two relics', target: 2, tag: 'relic' }] });
  game.player(new THREE.Group(), { camera: false });
  game.actor('relic-a', new THREE.Group(), { score: 10 });
  game.actor('relic-b', new THREE.Group(), { score: 10 });
  game.start();
  const atStart = started.length;
  assert.ok(atStart >= 1, 'starting is heard');
  game.collect('relic-a', 1, 'relic');
  assert.ok(started.length > atStart, 'a pickup is heard');
  const beforeWin = started.length;
  game.collect('relic-b', 1, 'relic');
  assert.equal(game.phase, 'won');
  assert.ok(started.length >= beforeWin + 2, 'the last pickup and the win are both heard');
  runtime.dispose();
});
