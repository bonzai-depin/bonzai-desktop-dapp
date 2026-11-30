// What a game sounds like.
//
// Every game the engine runs has sound without its code asking for any: the
// runtime's own events (a pickup, a hit, a jump, a win) each play an effect,
// and a piece of music loops underneath. The effects are synthesised here,
// from a few oscillators and filtered noise, because there is no sound-effect
// model on the device and a game must sound the same in the workspace, in an
// exported page and on a machine with nothing installed. The music is composed
// here too, from a mood, a scale and a seed, and is replaced by a track from
// the music model (ACE-Step, /audio/music) when the workspace has one made.
//
// Synthesis is plain arithmetic into Float32Arrays, so it can be heard in a
// browser and measured in a test. Only `createGameAudio` touches Web Audio.

const TAU = Math.PI * 2;
const NOTE = midi => 440 * 2 ** ((midi - 69) / 12);

function fnv(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return hash >>> 0;
}
const random = seed => { let state = (seed >>> 0) || 1; return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296; };
const WAVES = {
  sine: phase => Math.sin(phase),
  triangle: phase => 2 / Math.PI * Math.asin(Math.sin(phase)),
  // A square with its corners taken off, so it buzzes without hissing.
  square: phase => Math.tanh(Math.sin(phase) * 3),
  saw: phase => { const turn = phase / TAU; return 2 * (turn - Math.floor(turn + .5)); },
};

// One pitched voice added into `out`: a sweep from `from` to `to` hertz that starts sharply and dies away.
// `wrap` lets a tail run past the end and continue from the start, for a loop.
function tone(out, rate, { at = 0, length = .2, from = 440, to = from, wave = 'sine', gain = .2, attack = .004, curve = 4, partials = null, wrap = false }) {
  const start = Math.round(at * rate), count = Math.round(length * rate), shape = WAVES[wave] ?? WAVES.sine, ratio = to / from;
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const t = i / count, seconds = i / rate, frequency = from * ratio ** t;
    phase += TAU * frequency / rate;
    const envelope = Math.min(1, seconds / attack) * Math.exp(-curve * t) * Math.min(1, (count - i) / (rate * .008));
    let sample = shape(phase);
    if (partials) for (const [multiple, level] of partials) sample += Math.sin(phase * multiple) * level * Math.exp(-curve * t * 1.6);
    let index = start + i;
    if (index >= out.length) { if (!wrap) break; index %= out.length; }
    out[index] += sample * envelope * gain;
  }
}
// Noise through a low-pass filter that opens or closes: a thump, a hiss, a rush of air.
function noise(out, rate, { at = 0, length = .1, from = 2000, to = from, gain = .2, attack = .002, curve = 4, seed = 1, wrap = false }) {
  const start = Math.round(at * rate), count = Math.round(length * rate), next = random(seed), ratio = to / from;
  let held = 0;
  for (let i = 0; i < count; i++) {
    const t = i / count, cutoff = from * ratio ** t, mix = 1 - Math.exp(-TAU * cutoff / rate);
    held += (next() * 2 - 1 - held) * mix;
    const envelope = Math.min(1, i / rate / attack) * Math.exp(-curve * t) * Math.min(1, (count - i) / (rate * .008));
    let index = start + i;
    if (index >= out.length) { if (!wrap) break; index %= out.length; }
    out[index] += held * envelope * gain;
  }
}

const BELL = [[2.76, .22], [5.4, .08]], WARM = [[2, .3], [3, .12]];
// Each effect: how long it lasts, and the voices it is made of.
const SOUNDS = {
  collect: [.34, s => { s.tone({ from: NOTE(88), length: .09, gain: .2 }); s.tone({ at: .07, from: NOTE(93), length: .26, gain: .22, partials: [[2, .25], [3.01, .1]] }); }],
  score: [.2, s => s.tone({ from: NOTE(91), length: .18, gain: .18, partials: [[2, .2]] })],
  jump: [.2, s => s.tone({ from: 240, to: 560, length: .18, gain: .2, wave: 'triangle', curve: 3 })],
  land: [.12, s => { s.noise({ length: .09, gain: .3, from: 900, to: 150 }); s.tone({ from: 110, to: 60, length: .1, gain: .25 }); }],
  step: [.07, s => { s.noise({ length: .05, gain: .14, from: 1400, to: 300 }); s.tone({ from: 95, to: 70, length: .05, gain: .09 }); }],
  hit: [.11, s => { s.noise({ length: .07, gain: .3, from: 4000, to: 600 }); s.tone({ from: 180, to: 90, length: .09, gain: .22 }); }],
  damage: [.28, s => { s.noise({ length: .16, gain: .32, from: 3000, to: 400 }); s.tone({ from: 300, to: 85, length: .24, gain: .22, wave: 'saw', curve: 3 }); }],
  // An enemy's swing in three parts: it rises while there is still time to move, cuts the air, or breaks off.
  windup: [.38, s => { s.tone({ from: 150, to: 420, length: .34, gain: .16, wave: 'saw', attack: .12, curve: 1.5 }); s.noise({ length: .3, gain: .08, from: 400, to: 2400, attack: .2, curve: 1.2 }); }],
  swing: [.18, s => { s.noise({ length: .16, gain: .3, from: 900, to: 5000, attack: .03, curve: 2.5 }); s.tone({ from: 320, to: 140, length: .12, gain: .08, wave: 'triangle' }); }],
  stagger: [.24, s => { s.noise({ length: .05, gain: .3, from: 5000, to: 900 }); s.tone({ from: 520, to: 210, length: .2, gain: .18, wave: 'square', curve: 5 }); s.tone({ at: .02, from: 1240, to: 980, length: .12, gain: .07 }); }],
  defeat: [.5, s => { [0, .07, .14].forEach((at, i) => s.tone({ at, from: NOTE(72 - i * 5), to: NOTE(69 - i * 5), length: .14, gain: .17, wave: 'square' })); s.noise({ at: .12, length: .3, gain: .2, from: 2500, to: 200 }); }],
  shoot: [.16, s => { s.noise({ length: .1, gain: .26, from: 6000, to: 900 }); s.tone({ from: 880, to: 160, length: .13, gain: .16, wave: 'saw', curve: 5 }); }],
  open: [.4, s => { s.noise({ length: .32, gain: .14, from: 500, to: 1600, attack: .08, curve: 2 }); s.tone({ at: .26, from: 140, to: 90, length: .1, gain: .2 }); }],
  interact: [.14, s => { s.noise({ length: .02, gain: .2, from: 5000, to: 2000 }); s.tone({ at: .01, from: NOTE(81), length: .1, gain: .14 }); }],
  objective: [.86, s => { s.tone({ from: NOTE(79), length: .5, gain: .19, partials: BELL }); s.tone({ at: .12, from: NOTE(86), length: .7, gain: .19, partials: BELL }); }],
  levelClear: [1.1, s => [67, 72, 76, 79, 84].forEach((midi, i) => s.tone({ at: i * .08, from: NOTE(midi), length: i === 4 ? .75 : .14, gain: .18, partials: WARM, curve: i === 4 ? 3 : 6 }))],
  win: [1.5, s => { [72, 76, 79, 84].forEach((midi, i) => s.tone({ at: i * .11, from: NOTE(midi), length: i === 3 ? 1 : .2, gain: .19, partials: WARM, curve: i === 3 ? 3 : 5 })); s.tone({ at: .33, from: NOTE(60), length: 1, gain: .12, wave: 'triangle', curve: 2.5 }); }],
  lose: [1.4, s => [67, 63, 60].forEach((midi, i) => s.tone({ at: i * .22, from: NOTE(midi), to: NOTE(midi) * .985, length: i === 2 ? .9 : .32, gain: .2, wave: 'triangle', curve: 3 }))],
  fall: [.72, s => s.tone({ from: 620, to: 70, length: .7, gain: .2, wave: 'triangle', curve: 2 })],
  start: [.95, s => { s.noise({ length: .45, gain: .1, from: 300, to: 3200, attack: .3, curve: 1.5 }); s.tone({ at: .25, from: NOTE(67), length: .5, gain: .15, partials: WARM }); s.tone({ at: .33, from: NOTE(74), length: .6, gain: .15, partials: WARM }); }],
  pause: [.1, s => s.tone({ from: NOTE(76), to: NOTE(71), length: .08, gain: .12 })],
  resume: [.1, s => s.tone({ from: NOTE(71), to: NOTE(76), length: .08, gain: .12 })],
};
/** The effects a game can play by name. */
export const SOUND_NAMES = Object.freeze(Object.keys(SOUNDS));
// Which effect each of the runtime's own events plays.
export const EVENT_SOUNDS = Object.freeze({ collect: 'collect', score: 'score', jump: 'jump', damage: 'damage', defeat: 'defeat', interaction: 'interact', objective: 'objective',
  'level-clear': 'levelClear', win: 'win', lose: 'lose', fall: 'fall', start: 'start', pause: 'pause', resume: 'resume', reach: 'open',
  // A blow that lands is heard as the damage it does, so `hit` has no cue of its own to double it.
  windup: 'windup', attack: 'swing', stagger: 'stagger' });
const SWING_EVENTS = new Set(['windup', 'attack', 'stagger']);

/** One effect as mono samples between -1 and 1. */
export function renderSound(name, { sampleRate = 44100 } = {}) {
  const recipe = SOUNDS[name];
  if (!recipe) throw new Error(`Unknown sound "${name}". Use one of: ${SOUND_NAMES.join(', ')}`);
  const out = new Float32Array(Math.ceil(recipe[0] * sampleRate)), seed = fnv(name);
  recipe[1]({ tone: voice => tone(out, sampleRate, voice), noise: voice => noise(out, sampleRate, { seed, ...voice }) });
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > .9) for (let i = 0; i < out.length; i++) out[i] *= .9 / peak;
  return out;
}

// ── Music ────────────────────────────────────────────────────────────────────

// Each mood: tempo, the scale it is written in, four chords (as scale degrees) of two bars each,
// which voices play, and the words the music model is given for it.
const MOODS = {
  calm: { tempo: 76, scale: [0, 2, 4, 7, 9], root: 60, chords: [0, 3, 1, 4], drums: 0, pluck: .45, tags: 'gentle ambient, soft piano, warm pads, acoustic guitar, peaceful, slow' },
  playful: { tempo: 122, scale: [0, 2, 4, 5, 7, 9, 11], root: 62, chords: [0, 3, 4, 3], drums: .6, pluck: .9, tags: 'upbeat chiptune, bouncy marimba, playful, bright, cheerful, light percussion' },
  heroic: { tempo: 104, scale: [0, 2, 4, 5, 7, 9, 10], root: 57, chords: [0, 6, 3, 4], drums: .8, pluck: .6, tags: 'orchestral adventure, brass, strings, epic, heroic, driving drums' },
  tense: { tempo: 128, scale: [0, 2, 3, 5, 7, 8, 10], root: 57, chords: [0, 5, 3, 4], drums: 1, pluck: .8, tags: 'tense electronic, pulsing synth bass, urgent, dark, fast percussion' },
  dark: { tempo: 62, scale: [0, 1, 3, 5, 7, 8, 10], root: 50, chords: [0, 1, 0, 6], drums: 0, pluck: .25, tags: 'dark ambient, low drones, eerie, sparse, ominous, slow' },
  mystery: { tempo: 84, scale: [0, 2, 3, 5, 7, 9, 10], root: 55, chords: [0, 3, 6, 4], drums: .25, pluck: .55, tags: 'mysterious, ethereal pads, harp, celesta, ancient, wondrous, slow' },
};
const MOOD_WORDS = {
  dark: ['horror', 'dungeon', 'crypt', 'haunted', 'cave', 'graveyard', 'nightmare', 'catacomb', 'abandoned', 'ghost', 'creepy'],
  tense: ['escape', 'survive', 'survival', 'chase', 'zombie', 'shooter', 'battle', 'alarm', 'countdown', 'timer', 'stealth', 'enemy', 'enemies', 'hunt', 'race', 'lava', 'danger'],
  heroic: ['adventure', 'quest', 'hero', 'castle', 'knight', 'epic', 'kingdom', 'dragon', 'sword', 'fortress', 'pirate', 'viking', 'warrior'],
  mystery: ['puzzle', 'mystery', 'ancient', 'temple', 'ruins', 'space', 'alien', 'crystal', 'wizard', 'magic', 'library', 'observatory', 'underwater'],
  playful: ['platformer', 'candy', 'cartoon', 'toy', 'coins', 'bouncy', 'kart', 'party', 'funny', 'cute', 'arcade', 'circus'],
  calm: ['peaceful', 'calm', 'relax', 'garden', 'village', 'cozy', 'meadow', 'island', 'beach', 'farm', 'forest', 'harbour', 'harbor', 'picnic', 'stroll', 'collect'],
};
/** The moods music can be written in. */
export const MUSIC_MOODS = Object.freeze(Object.keys(MOODS));
/** The mood a game's own words suggest; calm when they suggest none. */
export function moodOf(text) {
  const said = String(text ?? '').toLowerCase().split(/[^a-z]+/);
  let best = 'calm', most = 0;
  for (const [mood, list] of Object.entries(MOOD_WORDS)) {
    const count = list.filter(word => said.includes(word)).length;
    if (count > most) { most = count; best = mood; }
  }
  return best;
}

/** A loop of eight bars for a mood, as plain data: { mood, tempo, seconds, notes: [{ voice, at, length, midi, gain }] }. */
export function musicPlan({ mood = 'calm', seed = 0 } = {}) {
  const spec = MOODS[mood] ?? MOODS.calm, next = random(fnv(`${mood}:${seed}`)), beat = 60 / spec.tempo, bars = 8, notes = [];
  const degree = step => spec.root + 12 * Math.floor(step / spec.scale.length) + spec.scale[((step % spec.scale.length) + spec.scale.length) % spec.scale.length];
  for (let bar = 0; bar < bars; bar++) {
    const chord = spec.chords[bar >> 1], at = bar * 4 * beat, tones = [chord, chord + 2, chord + 4];
    // A chord held for the bar, a bass under it, and a few plucked notes picked from it.
    for (const step of tones) notes.push({ voice: 'pad', at, length: 4 * beat, midi: degree(step), gain: .055 });
    for (const [offset, length] of spec.drums > .5 ? [[0, 1], [1.5, .5], [2, 1], [3, 1]] : [[0, 2.5], [2.5, 1.5]]) notes.push({ voice: 'bass', at: at + offset * beat, length: length * beat, midi: degree(chord) - 24, gain: .16 });
    for (let eighth = 0; eighth < 8; eighth++) {
      if (next() > spec.pluck) continue;
      const step = tones[Math.floor(next() * 3)] + (next() > .7 ? spec.scale.length : 0) + (next() > .85 ? 1 : 0);
      notes.push({ voice: 'pluck', at: at + eighth * beat / 2, length: beat * (1 + next()), midi: degree(step) + 12, gain: .07 + next() * .03 });
    }
    if (spec.drums > 0) for (let eighth = 0; eighth < 8; eighth++) {
      if (eighth % 4 === 0 && spec.drums > .5) notes.push({ voice: 'kick', at: at + eighth * beat / 2, length: .16, midi: 36, gain: .3 * spec.drums });
      if (eighth % 2 === 1 || next() < spec.drums * .3) notes.push({ voice: 'hat', at: at + eighth * beat / 2, length: .05, midi: 0, gain: .05 * spec.drums });
    }
  }
  return { mood: MOODS[mood] ? mood : 'calm', tempo: spec.tempo, seconds: bars * 4 * beat, notes };
}

/** A plan as mono samples that loop without a seam: every tail runs on into the start. */
export function renderMusic(plan, { sampleRate = 22050 } = {}) {
  const out = new Float32Array(Math.round(plan.seconds * sampleRate));
  for (const [index, note] of plan.notes.entries()) {
    const from = NOTE(note.midi), base = { at: note.at, gain: note.gain, wrap: true };
    if (note.voice === 'pad') {
      tone(out, sampleRate, { ...base, from: from * 1.003, length: note.length * 1.25, wave: 'triangle', attack: note.length * .3, curve: 1.2 });
      tone(out, sampleRate, { ...base, from: from * .997, length: note.length * 1.25, attack: note.length * .3, curve: 1.2 });
    } else if (note.voice === 'bass') tone(out, sampleRate, { ...base, from, length: note.length, attack: .01, curve: 2.2, partials: [[2, .25]] });
    else if (note.voice === 'pluck') tone(out, sampleRate, { ...base, from, length: note.length, curve: 5, partials: WARM });
    else if (note.voice === 'kick') tone(out, sampleRate, { ...base, from: 130, to: 45, length: note.length, curve: 5 });
    else noise(out, sampleRate, { ...base, length: note.length, from: 9000, to: 6000, curve: 6, seed: index + 1 });
  }
  // An echo three eighths behind, also wrapped, gives the loop a room to sit in.
  const delay = Math.round(60 / plan.tempo * .75 * sampleRate), dry = Float32Array.from(out);
  for (let i = 0; i < out.length; i++) out[i] += dry[(i - delay + out.length) % out.length] * .28 + dry[(i - 2 * delay + 2 * out.length) % out.length] * .1;
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > .8) for (let i = 0; i < out.length; i++) out[i] *= .8 / peak;
  return out;
}

/** What a game's own soundtrack is: its key, and what the music model is asked for. */
export function soundtrackFor({ title = '', about = '', mood = null, seconds = 30 } = {}) {
  const chosen = MOODS[mood] ? mood : moodOf(`${title} ${about}`), subject = `${title}. ${about}`.replace(/\s+/g, ' ').trim().slice(0, 240);
  const prompt = `instrumental video game background music, ${MOODS[chosen].tags}, seamless loop, no vocals. For a game: ${subject}`;
  const key = `m${fnv(`${prompt}|${seconds}`).toString(16).padStart(8, '0')}`;
  return { key, kind: 'music', mood: chosen, prompt, duration: Math.max(10, Math.round(seconds)), bpm: MOODS[chosen].tempo, seed: fnv(`seed:${key}`) % 2147483647 };
}

// ── Playing ──────────────────────────────────────────────────────────────────

// Tracks made by the music model, as the encoded audio they arrived as. A few are kept so a game restarted or rebuilt has its music at once.
const TRACKS = new Map();
export function keepTrack(key, bytes) {
  TRACKS.delete(key); TRACKS.set(key, bytes);
  while (TRACKS.size > 4) TRACKS.delete(TRACKS.keys().next().value);
}
export const trackFor = key => TRACKS.get(key) ?? null;

const MUTED_KEY = 'bonzai-3d-game-sound';
const storedMute = () => { try { return globalThis.localStorage?.getItem(MUTED_KEY) === 'off'; } catch { return false; } };

/**
 * The sound of one game session. Without Web Audio (a test, a server) every
 * method is a no-op. `bind(session, about)` plays the runtime's events and
 * starts music when the game starts.
 */
export function createGameAudio({ Context = globalThis.AudioContext ?? globalThis.webkitAudioContext, muted = storedMute() } = {}) {
  let context = null, master = null, effects = null, score = null, playing = null, disposed = false, wanted = null, lastStep = 0;
  const buffers = new Map(), unbind = [];
  const ensure = () => {
    if (!Context || disposed) return null;
    if (!context) {
      context = new Context();
      master = context.createGain(); master.gain.value = muted ? 0 : 1; master.connect(context.destination);
      effects = context.createGain(); effects.gain.value = .9; effects.connect(master);
      score = context.createGain(); score.gain.value = 0; score.connect(master);
    }
    if (context.state === 'suspended') context.resume?.().catch?.(() => {});
    return context;
  };
  const bufferOf = (samples, rate) => { const buffer = context.createBuffer(1, samples.length, rate); buffer.copyToChannel(samples, 0); return buffer; };

  function play(name, { volume = 1, pitch = 1 } = {}) {
    if (!SOUNDS[name]) throw new Error(`Unknown sound "${name}". Use one of: ${SOUND_NAMES.join(', ')}`);
    if (muted || !ensure()) return false;
    if (!buffers.has(name)) buffers.set(name, bufferOf(renderSound(name, { sampleRate: context.sampleRate }), context.sampleRate));
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffers.get(name);
    // Never quite the same twice: ten pickups in a row are ten notes, not one sample.
    source.playbackRate.value = Math.max(.25, Math.min(4, pitch)) * (.97 + Math.random() * .06);
    gain.gain.value = Math.max(0, Math.min(2, volume));
    source.connect(gain); gain.connect(effects); source.start();
    return true;
  }

  function loop(buffer, level) {
    const now = context.currentTime;
    if (playing) { const old = playing; old.gain.gain.setTargetAtTime(0, now, .4); setTimeout(() => { try { old.source.stop(); } catch { /* already stopped */ } }, 2500); }
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer; source.loop = true; gain.gain.value = 0; gain.gain.setTargetAtTime(level, now, .8);
    source.connect(gain); gain.connect(score); source.start();
    score.gain.setTargetAtTime(1, now, .2);
    playing = { source, gain };
  }
  /** Composes and loops music for a mood. A track from the music model, once given to `track`, takes its place. */
  function music({ mood = 'calm', seed = 0, volume = .5 } = {}) {
    if (!ensure()) return false;
    const plan = musicPlan({ mood, seed });
    loop(bufferOf(renderMusic(plan, { sampleRate: 22050 }), 22050), volume);
    return true;
  }
  /** Loops encoded audio (the bytes of a WAV or MP3) in place of the composed music. Resolves true once it plays. */
  async function track(bytes, { volume = .42 } = {}) {
    if (!bytes || !ensure()) return false;
    const buffer = await context.decodeAudioData(bytes.slice(0));
    if (disposed) return false;
    loop(buffer, volume);
    return true;
  }
  function stopMusic() { if (playing && context) { playing.gain.gain.setTargetAtTime(0, context.currentTime, .3); const old = playing; playing = null; setTimeout(() => { try { old.source.stop(); } catch { /* already stopped */ } }, 2000); } }

  /**
   * Plays the session's events. `about` is { title, about, mood, seed }: the
   * mood of the music, and what the workspace may have a track made for.
   */
  function bind(session, about = {}) {
    wanted = soundtrackFor(about);
    for (const [event, name] of Object.entries(EVENT_SOUNDS)) unbind.push(session.on(event, (detail) => {
      // A swing's cues are for swings the runtime made, which carry an action. An older game's own event of the
      // same name stays as silent as it was.
      if (SWING_EVENTS.has(event) && !detail?.action) return;
      if (event === 'start') {
        // The music begins a moment after the game does, so composing it never holds up the first frame.
        setTimeout(() => { if (disposed || muted || playing) return; const kept = trackFor(wanted.key); kept ? track(kept).catch(() => music({ mood: wanted.mood, seed: about.seed })) : music({ mood: wanted.mood, seed: about.seed }); }, 250);
      }
      if (event === 'pause' && context) score.gain.setTargetAtTime(.25, context.currentTime, .2);
      if (event === 'resume' && context) score.gain.setTargetAtTime(1, context.currentTime, .2);
      if ((event === 'win' || event === 'lose') && context) score.gain.setTargetAtTime(.2, context.currentTime, .3);
      try { play(name); } catch { /* a sound is never worth a crash */ }
    }));
    unbind.push(session.on('restart', () => { if (context) score.gain.setTargetAtTime(1, context.currentTime, .3); }));
    // A footfall every stride while the player walks on something.
    unbind.push(session.on('move', ({ actor } = {}) => {
      const time = context?.currentTime ?? 0;
      if (!context || muted || actor?.grounded === false || time - lastStep < .34) return;
      lastStep = time; play('step', { volume: .8 });
    }));
    return wanted;
  }

  return {
    play, music, track, stopMusic, bind,
    /** The track this game would like the music model to make: { key, kind, mood, prompt, duration, bpm, seed }, or null when it has it. */
    wanted: () => wanted && !trackFor(wanted.key) ? wanted : null,
    /** This game's soundtrack, made or not: { key, mood, prompt, … }. */
    get soundtrack() { return wanted; },
    get muted() { return muted; },
    setMuted(value) {
      muted = !!value;
      try { globalThis.localStorage?.setItem(MUTED_KEY, muted ? 'off' : 'on'); } catch { /* private mode */ }
      if (master) master.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, .05);
      if (!muted && ensure() && !playing && wanted) { const kept = trackFor(wanted.key); kept ? track(kept).catch(() => {}) : music({ mood: wanted.mood }); }
    },
    dispose() {
      disposed = true;
      for (const off of unbind) off?.();
      try { playing?.source.stop(); } catch { /* already stopped */ }
      playing = null; buffers.clear();
      context?.close?.().catch?.(() => {});
      context = null;
    },
  };
}
