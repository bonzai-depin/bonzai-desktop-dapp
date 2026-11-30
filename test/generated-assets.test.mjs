import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PAINT_LEAST, PAINT_LIMIT, PAINT_RESOLUTION, PAINT_RESOLUTIONS, PAINT_SIZE, PAINT_WORDING, chosenResolution, colourSpread, deriveNormal, deriveRoughness, findPaintable, looksLikeScene, makeTileable, notePace, paintAll, paintingAt, paintingKey, paintingPrompt, paintingSeconds, paintingSeed, paintingSize } from '../src/components/gen3d/generatedAssets.js';

const matte = color => new THREE.MeshStandardMaterial({ color });
const panel = (w, h, d, name, material = matte(0x6b4a2a)) => { const made = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); made.name = name; return made; };
// An image whose brightness is a function of where the pixel is.
const image = (width, height, value) => { const pixels = new Uint8ClampedArray(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4, v = value(x, y); pixels[i] = pixels[i + 1] = pixels[i + 2] = v; pixels[i + 3] = 255; } return pixels; };
// How far apart the two edges that meet when the image repeats are, on average.
const seam = (pixels, width, height) => {
  let across = 0, down = 0;
  for (let y = 0; y < height; y++) across += Math.abs(pixels[(y * width) * 4] - pixels[(y * width + width - 1) * 4]);
  for (let x = 0; x < width; x++) down += Math.abs(pixels[x * 4] - pixels[((height - 1) * width + x) * 4]);
  return [across / height, down / width];
};

test('the same words always name the same painting, so it is made once and found again', () => {
  const key = paintingKey({ description: 'Weathered teal ship planks' });
  assert.match(key, /^p[0-9a-f]{8}$/);
  assert.equal(paintingKey({ description: '  weathered   teal ship PLANKS ' }), key, 'spacing and case are not a different surface');
  assert.notEqual(paintingKey({ description: 'Weathered teal ship planks', seed: 1 }), key);
  assert.notEqual(paintingKey({ description: 'Weathered teal ship planks', kind: 'picture' }), key);
  assert.notEqual(paintingKey({ description: 'Weathered teal ship planks', width: 512 }), key);
  assert.equal(paintingSeed(key), paintingSeed(key), 'a painting lost from this device is painted the same again');
  assert.ok(Number.isInteger(paintingSeed(key)) && paintingSeed(key) >= 0 && paintingSeed(key) < 2 ** 31);
});

test('every painting is at least full HD at the top resolution: a tile is seen from a pace away and a sign fills the view', () => {
  assert.deepEqual(paintingSize('surface', 3), [PAINT_SIZE, PAINT_SIZE]);
  assert.ok(PAINT_SIZE >= 1920, 'a square surface is past full HD both ways');
  assert.deepEqual(paintingSize('picture', 2), [2176, 1088]);
  assert.deepEqual(paintingSize('picture', .5), [1088, 2176]);
  assert.deepEqual(paintingSize('picture', 16 / 9), [1936, 1088]);
  for (const aspect of [.01, .3, .77, 1, 1.37, 2.9, 50, NaN, -1]) {
    const [width, height] = paintingSize('picture', aspect);
    assert.ok(width % 16 === 0 && height % 16 === 0, `sides are multiples of 16 for ${aspect}`);
    assert.ok(Math.max(width, height) >= 1920 && Math.min(width, height) >= 1080, `${width}x${height} is at least full HD for ${aspect}`);
    assert.ok(Math.max(width, height) <= 4096, `${width}x${height} is a size the image model takes for ${aspect}`);
  }
});

// A flag was asked for as "A flag: Flag. ... It belongs to: Island Shelter, a small island with a shelter and a flag
// pole", and the image model painted an aerial view of the whole island, which was then hung on the pole.
test('a surface is asked for flat and seamless, a picture as the thing itself, and neither is told of the scene', () => {
  const surface = paintingPrompt({ kind: 'surface', description: 'mossy  cobbles', setting: 'A harbour village at dawn' });
  assert.match(surface, /^Seamless tileable texture of mossy cobbles\./);
  assert.match(surface, /no shadows/);
  assert.match(surface, /no text/);
  assert.match(surface, /no scene, no landscape, no sky/);
  assert.doesNotMatch(surface, /harbour|village|belongs/i, 'the place it is for is not something to paint');
  const picture = paintingPrompt({ kind: 'picture', description: 'A tavern sign: The Gilded Anchor', setting: 'A harbour village at dawn' });
  assert.match(picture, /^A tavern sign: The Gilded Anchor\./);
  assert.match(picture, /No surroundings, no scenery/);
  assert.doesNotMatch(picture, /harbour|village|belongs/i);
  // What was painted under the wording that named the scene is not found again under this one.
  assert.ok(PAINT_WORDING >= 2);
  assert.doesNotMatch(picture, /tileable|no text/, 'a sign may carry lettering');
  assert.ok(paintingPrompt({ description: 'x'.repeat(2000) }).length < 700, 'a long description does not become a long prompt');
});

test('a painting is made to repeat: its edges meet where they did not before', () => {
  const width = 64, height = 48, source = image(width, height, (x, y) => 20 + x * 2 + y * 2), before = seam(source, width, height);
  const made = makeTileable(source, width, height), after = seam(made, width, height);
  assert.ok(before[0] > 100 && before[1] > 80, 'the image as painted has a hard seam on both sides');
  assert.ok(after[0] < 8 && after[1] < 8, `no seam is left (${after.map(value => value.toFixed(1))})`);
  assert.notEqual(made, source);
  assert.equal(source[0], 20, 'the image it was made from is untouched');
  const centre = ((height >> 1) * width + (width >> 1)) * 4;
  assert.equal(made[centre], source[centre], 'and away from the edges it is the same image');
  assert.equal(made[3], 255);
  assert.throws(() => makeTileable(source, width, height + 1), /stated size/);
});

test('relief is read off a painting: a flat one stays flat, a ridge tilts either side of itself', () => {
  const flat = deriveNormal(image(16, 16, () => 140), 16, 16);
  for (let i = 0; i < flat.length; i += 4) assert.deepEqual([...flat.slice(i, i + 4)], [128, 128, 255, 255], 'straight up');
  const ridge = deriveNormal(image(32, 8, x => x >= 12 && x < 20 ? 230 : 30), 32, 8), at = x => [...ridge.slice((4 * 32 + x) * 4, (4 * 32 + x) * 4 + 3)];
  assert.ok(at(11)[0] < 100 && at(20)[0] > 155, 'the two sides of a ridge lean away from each other');
  assert.deepEqual(at(2), [128, 128, 255], 'and the flat beside it is flat');
  assert.ok(Math.abs(at(11)[1] - 128) < 3, 'a ridge that runs up the image tilts nothing up or down');
  // The map wraps as the image does: a ridge across the seam is one ridge.
  const wrapped = deriveNormal(image(32, 8, x => x < 4 || x >= 28 ? 230 : 30), 32, 8);
  assert.deepEqual([...wrapped.slice((4 * 32) * 4, (4 * 32) * 4 + 3)], [128, 128, 255], 'no false edge where the tile repeats');
});

test('how dull a painted surface is stays near what was asked: a photograph cannot say how shiny a thing was', () => {
  const flat = deriveRoughness(image(8, 8, () => 90), 8, 8, { level: .6 });
  assert.ok(flat.every((value, index) => index % 4 === 3 ? value === 255 : value === 153));
  const mixed = deriveRoughness(image(16, 16, (x, y) => (x + y) % 2 ? 250 : 5), 16, 16, { level: .8, range: .4 });
  const values = [...mixed].filter((_, index) => index % 4 === 0);
  assert.ok(Math.min(...values) >= .05 * 255 && Math.max(...values) <= 255);
  const grooves = deriveRoughness(image(32, 8, x => x >= 12 && x < 20 ? 230 : 30), 32, 8);
  assert.ok(grooves[(4 * 32 + 16) * 4] < grooves[(4 * 32 + 2) * 4], 'what stands proud and pale is smoother than what lies deep');
});

test('a plain panel named for a picture is found; what holds it up, and what is already painted, is not', () => {
  const root = new THREE.Group(), shop = new THREE.Group(), stall = new THREE.Group();
  shop.name = 'bakery'; stall.name = 'notice_board';
  const sign = panel(1.2, .6, .05, 'shop_sign'), post = panel(.1, 2, .1, 'sign_post'), rug = panel(2, .02, 3, 'rug'), board = panel(1, 1.4, .04, ''), lit = panel(1, .5, .05, 'neon_sign', new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff0000 }));
  const done = panel(1, 1, .05, 'poster', new THREE.MeshStandardMaterial({ map: new THREE.Texture() })), block = panel(1, 1, 1, 'sign'), wall = panel(4, 3, .2, 'wall'), kept = panel(1, 1, .05, 'banner'), keptGroup = new THREE.Group();
  sign.position.set(0, 2.5, 0); keptGroup.userData.asAuthored = true; keptGroup.add(kept);
  shop.add(sign, post, wall); stall.add(board);
  root.add(shop, stall, rug, lit, done, block, keptGroup);
  const found = findPaintable(root, { limit: 8 });
  assert.deepEqual(found.map(item => item.node), [rug, board, sign], 'largest first');
  assert.match(found[2].description, /shop sign.*: Shop sign$/);
  assert.equal(found[2].aspect, 2, 'as wide over its height as the panel is seen');
  assert.equal(found[0].aspect, 1.5, 'a rug is read from its short side');
  assert.match(found[1].description, /notice board.*: Notice board$/i, 'an unnamed panel takes the name of the thing it belongs to');
  assert.equal(findPaintable(root, { limit: 1 }).length, 1);
  sign.rotation.y = Math.PI / 2; sign.scale.set(2, 1, 1);
  assert.equal(findPaintable(root, { limit: 8 }).find(item => item.node === sign).aspect, 4, 'turned and stretched, it is measured as it stands');
  shop.visible = false;
  assert.ok(!findPaintable(root, { limit: 8 }).some(item => item.node === sign), 'nothing is painted for a thing that is not shown');
});

test('a scene is painted once: what this device already holds is laid on without asking the image model', async () => {
  const jobs = ['a', 'b', 'c'].map(key => ({ key, prompt: key })), kept = new Map([['b', 'kept-b']]), asked = [], laid = [], stored = [], progress = [];
  const result = await paintAll({ jobs, cached: async key => kept.get(key) ?? null, request: async job => { asked.push(job.key); return `new-${job.key}`; },
    store: async (key, picture) => { stored.push([key, picture]); }, apply: async (key, picture) => { laid.push([key, picture]); }, onProgress: step => progress.push([step.index, step.total]) });
  assert.deepEqual(asked, ['a', 'c']);
  assert.deepEqual(laid, [['a', 'new-a'], ['b', 'kept-b'], ['c', 'new-c']]);
  assert.deepEqual(stored, [['a', 'new-a'], ['c', 'new-c']], 'what was painted is kept for next time');
  assert.deepEqual(result, { painted: ['a', 'c'], reused: ['b'], skipped: [], unavailable: null });
  assert.deepEqual(progress, [[0, 3], [2, 3]], 'progress is shown only for what takes time');
});

test('without the image model installed nothing is downloaded and nothing more is asked, but what is kept is still laid on', async () => {
  const asked = [], laid = [];
  const result = await paintAll({ jobs: ['a', 'b', 'c'].map(key => ({ key })), cached: async key => key === 'c' ? 'kept-c' : null,
    request: async job => { asked.push(job.key); throw Object.assign(new Error('Qwen Image Turbo is not installed'), { code: 'unavailable' }); }, apply: async (key, picture) => { laid.push([key, picture]); } });
  assert.deepEqual(asked, ['a'], 'one refusal is the answer for the whole scene');
  assert.deepEqual(laid, [['c', 'kept-c']]);
  assert.equal(result.unavailable, 'Qwen Image Turbo is not installed');
  assert.deepEqual(result.skipped.map(item => item.key), ['a', 'b']);
});

test('a busy image model is waited for; one that keeps failing is left alone; a scene never asks for more than its share', async () => {
  let tries = 0;
  const waited = await paintAll({ jobs: [{ key: 'a' }], retry: 1, request: async () => { if (++tries < 3) throw Object.assign(new Error('Another generation is running'), { code: 'busy' }); return 'done'; }, apply: async () => {} });
  assert.equal(tries, 3);
  assert.deepEqual(waited.painted, ['a']);
  const impatient = await paintAll({ jobs: [{ key: 'a' }], retry: 1, patience: 2, request: async () => { throw Object.assign(new Error('Another generation is running'), { code: 'busy' }); }, apply: async () => {} });
  assert.deepEqual(impatient.skipped.map(item => item.key), ['a'], 'but not for ever');

  const asked = [];
  const failing = await paintAll({ jobs: ['a', 'b', 'c', 'd'].map(key => ({ key })), request: async job => { asked.push(job.key); throw new Error('out of memory'); }, apply: async () => {} });
  assert.deepEqual(asked, ['a', 'b'], 'two failures in a row and the rest are not attempted');
  assert.equal(failing.skipped.length, 4);

  const many = Array.from({ length: PAINT_LIMIT + 3 }, (_, index) => ({ key: `k${index}` })), made = [];
  const capped = await paintAll({ jobs: many, request: async job => { made.push(job.key); return 'x'; }, apply: async () => {} });
  assert.equal(made.length, PAINT_LIMIT);
  assert.equal(capped.skipped.length, 3);
  assert.match(capped.skipped[0].reason, /limit/);

  let done = 0;
  const stopped = await paintAll({ jobs: ['a', 'b', 'c'].map(key => ({ key })), request: async () => { done++; return 'x'; }, apply: async () => {}, cancelled: () => done >= 1 });
  assert.deepEqual(stopped.painted, ['a'], 'skipping keeps what is finished');
  assert.deepEqual(stopped.skipped.map(item => item.reason), ['cancelled', 'cancelled']);
});

// Pixels painted cell by cell: `tone(x, y)` gives [r, g, b] in 0..255, and `grain` is how far each pixel strays from it.
const painted = (width, height, tone, grain = 0) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  let state = 7; const stray = () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return (state / 0x7fffffff - .5) * 2 * grain; };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4, [r, g, b] = tone(x / width, y / height), by = stray(); pixels[i] = r + by; pixels[i + 1] = g + by; pixels[i + 2] = b + by; pixels[i + 3] = 255; }
  return pixels;
};
const SEA = [38, 118, 132], SAND = [214, 200, 160], GRASS = [92, 128, 54], SKY = [128, 178, 240];

test('a view of a place is told from a surface by its colours, and no surface is taken for one', () => {
  const side = 96;
  // Surfaces: one material edge to edge. Grain, planks of different depth, a dark crack, mossy patches on stone.
  const grass = painted(side, side, () => GRASS, 40);
  const planks = painted(side, side, x => { const depth = [1, .72, .9, .6, .82][Math.floor(x * 5)]; return [150 * depth, 108 * depth, 70 * depth]; }, 18);
  const cracked = painted(side, side, (x, y) => (Math.abs(x - y) < .06 ? [30, 28, 26] : [176, 170, 160]), 12);
  const mossy = painted(side, side, (x, y) => ((Math.floor(x * 8) + Math.floor(y * 8)) % 3 ? [128, 124, 116] : [104, 122, 84]), 14);
  for (const [name, pixels] of Object.entries({ grass, planks, cracked, mossy })) {
    assert.ok(colourSpread(pixels, side, side) < .2, `${name} is one colour throughout (${colourSpread(pixels, side, side).toFixed(3)})`);
    assert.equal(looksLikeScene(pixels, side, side), false, name);
  }
  // Views: sea round an island of sand and grass (what came back for the flag), and sky over a meadow.
  const island = painted(side, side, (x, y) => { const d = Math.hypot(x - .5, y - .5); return d > .42 ? SEA : d > .3 ? SAND : GRASS; }, 20);
  const meadow = painted(side, side, (x, y) => (y < .45 ? SKY : GRASS), 20);
  for (const [name, pixels] of Object.entries({ island, meadow })) assert.equal(looksLikeScene(pixels, side, side), true, `${name} (${colourSpread(pixels, side, side).toFixed(3)})`);
});

test('a painting that is a view of a place is never laid on a surface: it is asked for again, then left out', async () => {
  const laid = [], kept = new Map([['a', 'view-kept']]), asked = [];
  const accept = async (job, image) => !String(image).startsWith('view');
  // What this device kept from before is looked at too: a view kept under the old wording is painted over, not reused.
  const again = await paintAll({ jobs: [{ key: 'a', kind: 'surface', seed: 10 }], cached: async key => kept.get(key) ?? null, accept,
    request: async job => { asked.push(job.seed); return job.seed === 10 ? 'view-new' : 'surface-new'; }, store: async (key, image) => kept.set(key, image), apply: async (key, image) => laid.push(image) });
  assert.deepEqual(asked, [10, 11], 'asked once more, from the next seed');
  assert.deepEqual(laid, ['surface-new']);
  assert.equal(kept.get('a'), 'surface-new');
  assert.deepEqual(again.painted, ['a']);
  // The model paints the place whatever it is asked: the surface keeps the photograph it had, and the next one is still painted.
  laid.length = 0; asked.length = 0;
  const stubborn = await paintAll({ jobs: [{ key: 'b', kind: 'surface', seed: 1 }, { key: 'c', kind: 'surface', seed: 5 }], accept,
    request: async job => { asked.push(job.seed); return job.key === 'b' ? 'view' : 'surface-c'; }, apply: async (key, image) => laid.push(image) });
  assert.deepEqual(asked, [1, 2, 5]);
  assert.deepEqual(laid, ['surface-c']);
  assert.deepEqual(stubborn.painted, ['c']);
  assert.match(stubborn.skipped[0].reason, /view of a place/);
  // A check that cannot be made refuses nothing.
  const unchecked = await paintAll({ jobs: [{ key: 'd' }], accept: async () => { throw new Error('cannot decode'); }, request: async () => 'x', apply: async () => {} });
  assert.deepEqual(unchecked.painted, ['d']);
});

test('a painting that takes minutes is given up the moment the person skips, not after it', async () => {
  // The image model loads and paints for minutes; Skip that waited for it would look like a stage that never ends.
  let skipped = false, aborted = 0, asked = 0;
  setTimeout(() => { skipped = true; }, 60);
  const started = Date.now();
  const result = await paintAll({ jobs: ['a', 'b', 'c'].map(key => ({ key })), apply: async () => {}, cancelled: () => skipped,
    request: (job, { signal }) => { asked++; return new Promise((resolve, reject) => signal.addEventListener('abort', () => { aborted++; reject(new Error('aborted')); })); } });
  assert.ok(Date.now() - started < 1500, 'the wait ends with the click');
  assert.deepEqual([asked, aborted], [1, 1], 'the request in flight is told, and nothing more is asked');
  assert.deepEqual(result.painted, []);
  assert.deepEqual(result.skipped.map(item => item.reason), ['cancelled', 'cancelled', 'cancelled']);

  // What was finished before the click is kept; a busy model is not waited for once it is skipped.
  let done = 0, tries = 0;
  const partly = await paintAll({ jobs: ['a', 'b'].map(key => ({ key })), retry: 5, apply: async () => {}, cancelled: () => tries >= 2,
    request: async () => { if (!done) { done++; return 'x'; } tries++; throw Object.assign(new Error('Another image is being generated'), { code: 'busy' }); } });
  assert.deepEqual([partly.painted, partly.skipped.map(item => item.reason)], [['a'], ['cancelled']]);
});

test('a flag pole is given one flag: the panel that hangs, described as a flag and never as a pole', () => {
  // The image model was asked for "…a flag…: Flag pole. …no pole…" and the picture went on whichever flat part came first.
  const plain = color => new THREE.MeshStandardMaterial({ color, roughness: .9 });
  const root = new THREE.Group(), flagpole = new THREE.Group(); flagpole.name = 'Flag pole'; root.add(flagpole);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(.6, .05, .6), plain(0x777777));
  const small = new THREE.Mesh(new THREE.BoxGeometry(.4, .3, .02), plain(0xaa3333)); small.position.set(.3, 2, 0);
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.2, .8, .02), plain(0xaa3333)); cloth.position.set(.7, 4, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 5), plain(0xcccccc)); pole.position.y = 2.5;
  flagpole.add(plate, small, cloth, pole);
  const signpost = new THREE.Group(); signpost.name = 'sign_post'; signpost.position.x = 5; root.add(signpost);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1, .6, .05), plain(0x8a6a4a)); board.position.y = 2; signpost.add(board);
  const mapStand = new THREE.Group(); mapStand.name = 'map stand'; mapStand.position.x = -5; root.add(mapStand);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(1, .02, .7), plain(0xd8c9a0)); sheet.position.y = 1; mapStand.add(sheet);
  const named = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1, .02), plain(0x3344aa)); named.name = 'flag'; named.position.set(10, 3, 0); root.add(named);
  const found = findPaintable(root, { limit: 8 });
  assert.deepEqual(found.filter(item => item.node.parent === flagpole).map(item => item.node), [cloth], 'the cloth, not the plate the pole stands on nor a second panel');
  const said = found.find(item => item.node === cloth).description;
  assert.match(said, /flag.*: Flag$/i);
  assert.doesNotMatch(said, /pole/i, 'what holds a picture is no part of what is painted on it');
  assert.match(found.find(item => item.node === board).description, /sign.*: Sign$/i);
  assert.ok(found.some(item => item.node === sheet), 'a map lies flat on its stand, and is still the map');
  assert.match(found.find(item => item.node === named).description, /: Flag$/, 'a panel named for itself is taken as before');
});

test('a painting is made at the resolution the person chose, whatever that costs on this device', () => {
  // The setting used to be a time: how long one painting may take, with the device deciding the size from it. People
  // think of a texture by its resolution and could not tell what a time would give them. They choose the resolution
  // now; the time is what they are told it costs, and it decides nothing.
  const surface = paintingSize('surface'), picture = paintingSize('picture', 16 / 9);
  assert.deepEqual(PAINT_RESOLUTIONS, [512, 1024, 2048]);
  assert.deepEqual(PAINT_RESOLUTIONS.map(side => paintingAt(surface, side)), [[512, 512], [1024, 1024], [2048, 2048]], 'a surface is a square of the side chosen');
  // A picture keeps its shape, is the same share of its full size, and is never less than the least the image model paints well.
  assert.deepEqual(PAINT_RESOLUTIONS.map(side => paintingAt(picture, side)), [[912, 512], [976, 544], [1936, 1088]]);
  for (const side of PAINT_RESOLUTIONS) for (const [width, height] of [paintingAt(surface, side), paintingAt(picture, side)]) {
    assert.ok(width % 16 === 0 && height % 16 === 0 && Math.min(width, height) >= PAINT_LEAST, `${width}x${height}: the image pipeline takes multiples of 16`);
    assert.ok(width <= 4096 && height <= 4096 && width >= 256 && height >= 256, `${width}x${height}: within what the image pipeline takes`);
  }
  // A slow device and a quick one are asked for the same pixels: the size no longer follows the clock.
  const slow = notePace([], 512 * 512, 280), quick = notePace([], 512 * 512, 8);
  assert.ok(paintingSeconds(2048 * 2048, slow) > 30 * 60 && paintingSeconds(2048 * 2048, quick) < 2 * 60);
  assert.deepEqual(paintingAt(surface, 2048), [2048, 2048]);
  // What a resolution costs is still known from what earlier paintings took, to be told beside the choice.
  assert.equal(paintingSeconds(512 * 512, []), null, 'nothing is promised before a painting was timed');
  assert.equal(paintingSeconds(512 * 512, slow), 280);
  assert.equal(paintingSeconds(1024 * 1024, slow), 700, 'four times the pixels is not four times the wait: half of it is loading the model');
  // The latest time for a size replaces the earlier one, and nothing that is not a time is kept.
  assert.deepEqual(notePace(notePace(slow, 512 * 512, 200), 0, NaN), [{ pixels: 512 * 512, seconds: 200 }]);
  // Nonsense for a resolution is the default one, not a painting of no size.
  assert.deepEqual(paintingAt(surface, NaN), paintingAt(surface, PAINT_RESOLUTION));
});

test('a device that was given a painting time keeps painting at the size that time gave it', () => {
  // Nobody should find their scenes painted larger (an hour each) or smaller (blurred) the day the setting changed its name.
  const slow = notePace([], 512 * 512, 280), quick = notePace([], 512 * 512, 8);
  // A Mac that carries the image model from disk: five minutes gave 512 px, a quarter of an hour 1024 px, an hour 2048 px.
  assert.deepEqual(['300', '900', '3600'].map(time => chosenResolution({ time, pace: slow })), [512, 1024, 2048]);
  // One with room for the model painted the whole surface in any of them.
  assert.deepEqual(['300', '900', '3600'].map(time => chosenResolution({ time, pace: quick })), [2048, 2048, 2048]);
  // No time was ever chosen: every device was given five minutes, and keeps what five minutes gave it.
  assert.equal(chosenResolution({ pace: slow }), 512);
  assert.equal(chosenResolution({ pace: quick }), 2048);
  // One that turned out slower at a large size than its small paintings promised had stepped back down.
  assert.equal(chosenResolution({ pace: notePace(notePace([], 512 * 512, 30), 2048 * 2048, 420) }), 1024);
  // A time kept on a device that never painted gives what it was said to give; a device new to all of it starts in the middle.
  assert.deepEqual(['300', '900', '3600', null, 'soon'].map(time => chosenResolution({ time })), [512, 1024, 2048, PAINT_RESOLUTION, PAINT_RESOLUTION]);
  assert.equal(PAINT_RESOLUTION, 1024);
  // Once a resolution is chosen it is the answer, whatever time is still kept beside it and however the device paints.
  assert.equal(chosenResolution({ resolution: '2048', time: '300', pace: slow }), 2048);
  assert.equal(chosenResolution({ resolution: 512, time: '3600', pace: quick }), 512);
  assert.equal(chosenResolution({ resolution: '700', time: '900', pace: slow }), 1024, 'a size that is not offered is no choice');
});

test('a painting the device could not finish ends the painting of that scene', async () => {
  // The next one would take as long: three more waits of half an hour are not what the person stayed for.
  const asked = [], jobs = ['ground', 'rock', 'road'].map(key => ({ key, kind: 'surface', description: key, seed: 1, width: 2048, height: 2048 }));
  const outcome = await paintAll({ jobs, apply: async () => {}, request: async job => { asked.push(job.key); throw Object.assign(new Error('The image model on this device did not finish'), { code: 'slow' }); } });
  assert.deepEqual(asked, ['ground']);
  assert.deepEqual(outcome.skipped.map(item => item.key), ['ground', 'rock', 'road']);
  assert.match(outcome.skipped[0].reason, /did not finish/);
});
