// Surfaces and pictures painted on demand.
//
// The bundled scans cover what a world is built of: stone, timber, plaster,
// tile, cloth. They cannot cover what a scene says: the sign over a shop, the
// poster on a wall, the pattern of one particular rug, the livery of one
// particular boat. Those are painted when a scene asks for them, by the turbo
// image model on this machine, and by nothing else: no download is started
// and no service is called.
//
// A scene never waits for a painting. It is built at once with the closest
// thing to hand (a scan, a flat colour) and the painting is laid over it when
// it arrives, some seconds later, and kept on this device so the same scene
// opens finished next time. Everything here is plain arithmetic on pixels and
// plain data; the canvas, the textures and the request live with the viewer
// and the workspace.

import * as THREE from 'three';

/** How many paintings one scene may ask for. Each is one run of the image model. */
export const PAINT_LIMIT = 6;
/**
 * The wording the image model is asked with. It is part of a painting's key: what was painted under an earlier wording
 * is not taken for what is asked for now. Wording 1 told the model what scene the painting belonged to, and the model
 * painted the scene (a flag came back as an aerial view of the island it flew over).
 */
export const PAINT_WORDING = 2;
/**
 * The least a painting is named at: full HD, 1920 by 1080 pixels, whichever way
 * round it hangs. The short side is 1088, the next size the image model takes.
 */
export const PAINT_LONG = 1920, PAINT_SHORT = 1088;
/** The side a square surface is named at, in pixels: past full HD both ways, and a size a tile repeats cleanly at. */
export const PAINT_SIZE = 2048;
// The longest side the image model takes, and so the most a picture can be longer than it is tall.
const PAINT_MOST = 4096, PAINT_STRETCH = 3.75;

const words = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const tidy = text => String(text ?? '').replace(/\s+/g, ' ').trim();

function fnv(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return hash >>> 0;
}

/**
 * The pixel size a painting is named at, and the most it is ever painted at: a
 * square surface, or a picture of the given width over height. Never less than
 * full HD, and each side a multiple of 16. It is part of the painting's key, so
 * the same surface is the same painting at every resolution (`paintingAt`).
 */
export function paintingSize(kind = 'surface', aspect = 1) {
  if (kind === 'surface' || !(aspect > 0) || !Number.isFinite(aspect)) return [PAINT_SIZE, PAINT_SIZE];
  const ratio = Math.min(PAINT_STRETCH, Math.max(1 / PAINT_STRETCH, aspect)), stretch = ratio >= 1 ? ratio : 1 / ratio, side = value => Math.round(value / 16) * 16;
  const long = Math.min(PAINT_MOST, Math.max(PAINT_LONG, side(PAINT_SHORT * stretch))), short = Math.max(PAINT_SHORT, side(long / stretch));
  return ratio >= 1 ? [long, short] : [short, long];
}

/**
 * The resolutions a painting can be made at: the side of a square surface, in pixels. The person chooses one, and that
 * is what the image model is asked for and what the scene wears. Each step is four times the pixels of the one before:
 * four times the memory a surface holds on the graphics card (its colour, its relief and its roughness: about 4 MB,
 * 16 MB and 64 MB a surface), and on a machine that carries the image model's weights from disk at every step (a Mac
 * with 32 GB, a 24 GB card) about five minutes, twelve, and the better part of an hour for one painting.
 */
export const PAINT_RESOLUTIONS = [512, 1024, 2048];
/** The resolution of a device on which nothing was chosen and nothing was painted yet. */
export const PAINT_RESOLUTION = 1024;
/** The least the image model is asked for, on the shorter side. */
export const PAINT_LEAST = 512;

/**
 * The size of a painting at a resolution: a surface is a square of that side; a picture, named at full HD or more, is
 * the same share of the size it was named at, and keeps its shape. Never less than PAINT_LEAST on the shorter side,
 * never more than the size it was named at, each side a multiple of 16. This is the size the image model is asked
 * for and the size the painting is laid at: nothing is drawn up to a size it was not painted at.
 */
export function paintingAt([width, height], resolution = PAINT_RESOLUTION) {
  const short = Math.min(width, height), side = value => Math.max(16, Math.round(value / 16) * 16);
  const scale = Math.min(1, Math.max((Number(resolution) || PAINT_RESOLUTION) / PAINT_SIZE, PAINT_LEAST / short));
  return [side(width * scale), side(height * scale)];
}

/**
 * How long a painting of so many pixels takes on this device, in seconds, from
 * what earlier ones took (`pace`: [{ pixels, seconds }]). Null before any was
 * timed. Half of a painting's time is taken not to depend on its size (loading
 * the model, reading the prompt, carrying weights to the processor), so a
 * larger one is not promised sooner than it comes and a smaller one not later.
 * It is what the person is told a resolution costs; it decides nothing.
 */
export function paintingSeconds(pixels, pace = []) {
  const timed = pace.filter(item => item?.pixels > 0 && item.seconds > 0);
  if (!timed.length || !(pixels > 0)) return null;
  const near = timed.reduce((best, item) => (Math.abs(Math.log(item.pixels / pixels)) < Math.abs(Math.log(best.pixels / pixels)) ? item : best));
  return near.seconds * (.5 + .5 * pixels / near.pixels);
}

// Before a resolution could be chosen, the time given to one painting was: five minutes unless the person gave it a
// quarter of an hour or an hour, and the device painted the largest size it finished in that time.
const PAINT_TIMES = { 300: 512, 900: 1024, 3600: 2048 };
/**
 * The resolution a device paints at: the one chosen there (`resolution`), and on a device where none was chosen yet,
 * the one it was painting at. That is the largest it finished in the painting time kept there (`time`, in seconds;
 * five minutes where none was kept) going by what its paintings took (`pace`), or before it timed any, what that time
 * was said to give. A device that never painted and was given no time starts at PAINT_RESOLUTION.
 */
export function chosenResolution({ resolution = null, time = null, pace = [] } = {}) {
  if (PAINT_RESOLUTIONS.includes(Number(resolution))) return Number(resolution);
  const given = PAINT_TIMES[Number(time)] ? Number(time) : null, seconds = given ?? 300;
  const timed = PAINT_RESOLUTIONS.map(side => [side, paintingSeconds(side * side, pace)]).filter(([, took]) => took !== null);
  if (!timed.length) return given ? PAINT_TIMES[given] : PAINT_RESOLUTION;
  return timed.filter(([, took]) => took <= seconds).at(-1)?.[0] ?? PAINT_RESOLUTIONS[0];
}

/** `pace` with one more painting timed: the latest time kept for each size, and no more than eight sizes. */
export function notePace(pace = [], pixels, seconds) {
  if (!(pixels > 0) || !(seconds > 0) || !Number.isFinite(seconds)) return pace;
  return [...pace.filter(item => item?.pixels > 0 && item.seconds > 0 && item.pixels !== pixels), { pixels, seconds: Math.round(seconds * 10) / 10 }].slice(-8);
}

/** One painting, named by what was asked for: the same words always give the same key, and so the same picture. */
export function paintingKey({ kind = 'surface', description, seed = 0, width = PAINT_SIZE, height = PAINT_SIZE }) {
  return `p${fnv(`${kind}|${tidy(description).toLowerCase()}|${seed}|${width}x${height}|w${PAINT_WORDING}`).toString(16).padStart(8, '0')}`;
}
/** The seed the image model is given for a key, so a painting lost from this device is painted the same again. */
export const paintingSeed = key => fnv(`seed:${key}`) % 2147483647;

/**
 * What the image model is asked for. A surface is photographed flat, evenly
 * lit and without edges, so it can be laid over anything and repeated; a
 * picture is the thing itself, square on, filling the frame. Nothing is said
 * of the scene the painting is for: an image model paints every place it is
 * told of, and a texture that "belongs to an island" comes back as the island.
 */
export function paintingPrompt({ kind = 'surface', description }) {
  const what = tidy(description).slice(0, 300);
  if (kind === 'surface') return `Seamless tileable texture of ${what}. A flat swatch of that one material, photographed straight down and square on, the same material filling the whole frame edge to edge. `
    + 'Even diffuse light with no shadows, no highlights and no perspective. One continuous surface: no scene, no landscape, no sky, no horizon, no buildings, no objects, no people, no border, no frame, no text.';
  return `${what}. The artwork alone, flat and seen straight on, filling the whole frame edge to edge. No surroundings, no scenery, no wall, no pole, no hands and no perspective. Even light, crisp detail.`;
}

/**
 * How far apart in colour the parts of an image are: it is cut into a grid,
 * each cell is averaged, the brightness is taken out of each average, and the
 * largest distance between two of them is returned (0 to about 1.4). A
 * surface is one material from edge to edge, so its cells differ in
 * brightness (a crack, a stain, a darker plank) far more than in colour: no
 * bundled photograph of a surface measures above .18. A view of a place is
 * blue here, green there and sand between. `pixels` is RGBA, row by row.
 */
export function colourSpread(pixels, width, height, grid = 4) {
  const cells = Array.from({ length: grid * grid }, () => [0, 0, 0, 0]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, cell = cells[Math.min(grid - 1, Math.floor(y * grid / height)) * grid + Math.min(grid - 1, Math.floor(x * grid / width))];
    cell[0] += pixels[i]; cell[1] += pixels[i + 1]; cell[2] += pixels[i + 2]; cell[3]++;
  }
  const tones = cells.filter(cell => cell[3]).map(([r, g, b, n]) => { const grey = (r + g + b) / 3; return [(r - grey) / n / 255, (g - grey) / n / 255, (b - grey) / n / 255]; });
  let spread = 0;
  for (const a of tones) for (const b of tones) spread = Math.max(spread, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  return spread;
}
/**
 * True for an image that is plainly a view of a place and not one surface:
 * sky over ground, sea round land. The measure is coarse on purpose. It lets
 * every real surface through, and a muted view may pass it too: what keeps a
 * painting a surface is how it is asked for, and this stops the flagrant miss.
 */
export const looksLikeScene = (pixels, width, height) => colourSpread(pixels, width, height) > .26;

/**
 * Removes the seams of an image so that it repeats: each edge is faded into
 * the image shifted by half its size, first across and then down, so both
 * edges of the tile show the same neighbourhood. `pixels` is RGBA, row by row;
 * a new array is returned. `blend` is the width of the fade as a share of a side.
 */
export function makeTileable(pixels, width, height, blend = .18) {
  if (pixels.length !== width * height * 4) throw new Error('makeTileable needs RGBA pixels of the stated size');
  const fade = (at, size) => { const t = Math.min(1, Math.min(at, size - 1 - at) / Math.max(1, size * blend)); return t * t * (3 - 2 * t); };
  const across = new Uint8ClampedArray(pixels.length), out = new Uint8ClampedArray(pixels.length), halfW = width >> 1, halfH = height >> 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const keep = fade(x, width), here = (y * width + x) * 4, there = (y * width + (x + halfW) % width) * 4;
    for (let c = 0; c < 4; c++) across[here + c] = pixels[here + c] * keep + pixels[there + c] * (1 - keep);
  }
  for (let y = 0; y < height; y++) {
    const keep = fade(y, height), row = ((y + halfH) % height) * width;
    for (let x = 0; x < width; x++) {
      const here = (y * width + x) * 4, there = (row + x) * 4;
      for (let c = 0; c < 4; c++) out[here + c] = across[here + c] * keep + across[there + c] * (1 - keep);
    }
  }
  return out;
}

// Brightness as height, softened once so that film grain does not become gravel.
function heights(pixels, width, height) {
  const raw = new Float32Array(width * height), soft = new Float32Array(width * height);
  for (let i = 0; i < raw.length; i++) raw[i] = (pixels[i * 4] * .2126 + pixels[i * 4 + 1] * .7152 + pixels[i * 4 + 2] * .0722) / 255;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += raw[((y + dy + height) % height) * width + (x + dx + width) % width];
    soft[y * width + x] = sum / 9;
  }
  return soft;
}

/**
 * A normal map read off an image: bright stands proud, dark lies deep, and the
 * slope between them tilts the surface. Edges wrap, as the image itself does.
 * Returns RGBA pixels in the convention three.js expects (green up).
 */
export function deriveNormal(pixels, width, height, strength = 2.2) {
  const h = heights(pixels, width, height), out = new Uint8ClampedArray(width * height * 4);
  const at = (x, y) => h[((y + height) % height) * width + (x + width) % width];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    // Image rows run downwards; the map's green runs up.
    const nx = -dx * strength, ny = dy * strength, length = Math.hypot(nx, ny, 1), i = (y * width + x) * 4;
    out[i] = (nx / length * .5 + .5) * 255; out[i + 1] = (ny / length * .5 + .5) * 255; out[i + 2] = (1 / length * .5 + .5) * 255; out[i + 3] = 255;
  }
  return out;
}

/**
 * A roughness map read off an image: what lies deep and dark is dull, what
 * stands proud and pale has been rubbed smoother. Kept around `level`, since a
 * photograph cannot say how shiny a thing was.
 */
export function deriveRoughness(pixels, width, height, { level = .8, range = .4 } = {}) {
  const h = heights(pixels, width, height), out = new Uint8ClampedArray(width * height * 4);
  let mean = 0;
  for (let i = 0; i < h.length; i++) mean += h[i];
  mean /= h.length;
  for (let i = 0; i < h.length; i++) {
    const value = Math.min(1, Math.max(.05, level - (h[i] - mean) * range * 2)) * 255;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = value; out[i * 4 + 3] = 255;
  }
  return out;
}

// ── What a scene shows that only a picture can ───────────────────────────────

// A flat panel named for one of these is a picture of something, whatever colour it was painted.
const PICTURES = [
  [['sign', 'signboard', 'shopsign', 'signage', 'enseigne', 'panneau'], 'A hand-painted wooden shop sign with lettering and an emblem'],
  [['poster', 'affiche', 'flyer'], 'A printed poster'],
  [['billboard'], 'A large advertising billboard'],
  [['notice', 'noticeboard', 'bulletin', 'placard'], 'A notice board covered in pinned papers'],
  [['painting', 'picture', 'tableau', 'artwork'], 'An oil painting'],
  [['portrait'], 'A painted portrait'],
  [['mural', 'fresco', 'fresque', 'graffiti'], 'A wall mural'],
  [['map', 'chart', 'carte'], 'An old hand-drawn map on parchment'],
  [['tapestry', 'tapisserie'], 'A woven tapestry'],
  [['rug', 'carpet', 'tapis', 'mat'], 'A woven patterned rug seen from directly above'],
  [['banner', 'banniere', 'pennant'], 'A cloth banner with a heraldic emblem'],
  [['flag', 'drapeau'], 'The flat design of a flag, bold simple shapes in two or three colours round one emblem'],
  [['menu', 'chalkboard', 'blackboard'], 'A chalkboard with hand-written chalk lettering'],
  [['label', 'etiquette'], 'A printed paper label'],
];
const NOT_PICTURES = new Set(['post', 'pole', 'frame', 'stand', 'holder', 'bracket', 'mount', 'arm', 'chain', 'rope', 'light', 'lamp', 'glow', 'screen', 'window', 'door', 'trigger', 'collider']);
// Pictures that lie flat. Every other one hangs or stands: a board lying on the ground under a flag is its base.
const LYING = new Set(['rug', 'carpet', 'tapis', 'mat', 'map', 'chart', 'carte']);
const PANELS = new Set(['BoxGeometry', 'PlaneGeometry', 'RoundedBoxGeometry']);
const title = name => { const text = words(name).join(' '); return text ? text[0].toUpperCase() + text.slice(1) : ''; };

/**
 * The flat panels under `root` that are named for a picture and were painted
 * one plain colour: a shop sign as a brown board, a rug as a red rectangle.
 * An unnamed panel is what its group is named for, with care where the group
 * is named for the picture and for what holds it ("flag pole", "sign post"):
 * there the picture is the one panel that hangs, the largest of them, not the
 * plate the pole stands on, and it is described as the picture alone (a flag,
 * never a "flag pole", which the image model would draw). Largest first.
 * Returns [{ node, description, aspect }], `aspect` being the panel's width
 * over its height as it is seen.
 */
export function findPaintable(root, { limit = 4, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [];
  root.traverse(node => {
    if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh || node.userData?.retired || node.userData?.excludeFromBBox || !PANELS.has(node.geometry?.type)) return;
    for (let at = node; at && at !== root.parent; at = at.parent) if (!at.visible || at.userData?.asAuthored) return;
    const material = node.material;
    if (!material?.isMeshStandardMaterial || material.map || material.transparent || material.transmission > 0 || (material.metalness ?? 0) > .4) return;
    if (material.emissive?.getHex() > 0 && (material.emissiveIntensity ?? 1) > 0) return;
    const own = words(node.name), parent = node.parent && node.parent !== root ? words(node.parent.name) : [];
    if (own.some(word => NOT_PICTURES.has(word))) return;
    const match = PICTURES.find(([names]) => names.some(word => own.includes(word))) ?? (own.length ? null : PICTURES.find(([names]) => names.some(word => parent.includes(word))));
    if (!match) return;
    // Named by a group that is also named for what holds the picture: only one of its panels is the picture.
    const held = !own.length && parent.some(word => NOT_PICTURES.has(word));
    const geometry = node.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const extent = geometry.boundingBox.getSize(new THREE.Vector3());
    const axes = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i)), metres = axes.map((axis, i) => extent.getComponent(i) * axis.length());
    const thin = metres.indexOf(Math.min(...metres)), wide = [0, 1, 2].filter(i => i !== thin);
    // A panel: thin for its face, and large enough for a picture on it to be read.
    if (metres[thin] > Math.min(metres[wide[0]], metres[wide[1]]) * .35 || Math.max(metres[wide[0]], metres[wide[1]]) < .25 * scale) return;
    // Which in-plane side is "up" as the panel is seen: the one standing most upright, or for a rug the shorter one.
    const upright = wide.map(i => Math.abs(axes[i].clone().normalize().y)), up = upright[0] === upright[1] ? (metres[wide[0]] <= metres[wide[1]] ? 0 : 1) : upright[0] > upright[1] ? 0 : 1;
    if (held && !match[0].some(word => LYING.has(word)) && Math.abs(axes[thin].clone().normalize().y) > .5) return;
    // What holds a picture is no part of what is painted on it.
    const name = title((own.length ? own : parent).filter(word => !NOT_PICTURES.has(word)).join(' '));
    found.push({ node, description: `${match[1]}: ${name}`, aspect: metres[wide[1 - up]] / Math.max(metres[wide[up]], 1e-6), area: metres[wide[0]] * metres[wide[1]], held: held ? node.parent : null });
  });
  found.sort((a, b) => b.area - a.area);
  const hung = new Set();
  return found.filter(({ held }) => !held || (!hung.has(held) && !!hung.add(held))).slice(0, Math.max(0, limit)).map(({ node, description, aspect }) => ({ node, description, aspect: Math.round(aspect * 100) / 100 }));
}

// ── Painting a scene's requests ──────────────────────────────────────────────

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Paints each job in turn, one at a time, since the image model serves one
 * request at a time. `cached(key)` returns a stored image or null;
 * `request(job)` runs the image model and returns an image, or throws an error
 * whose `code` is 'unavailable' (the model is not installed: nothing more is
 * asked), 'busy' (something else is being generated: asked again shortly),
 * 'slow' (the device could not finish it in time: nothing more is asked) or
 * anything else (that painting is skipped); `store(key, image)` keeps it;
 * `apply(key, image)` lays it on the scene. `accept(job, image)` says whether
 * an image is what was asked for (a surface, not a view of a place): one that
 * is not is never laid on or kept; it is asked for once more, from another
 * seed, and left out if that fails too. `cancelled()` is looked at all the
 * while: the moment it says so, the painting being waited for is given up
 * (`request` is handed `{ signal }`, aborted then, so it can let go of the
 * model) and nothing more is asked. Returns { painted, reused, skipped }.
 */
export async function paintAll({ jobs, cached = async () => null, request, store = async () => {}, apply, accept = async () => true, onProgress = () => {}, cancelled = () => false, limit = PAINT_LIMIT, retry = 2000, patience = 20 }) {
  // A check that cannot be made (an image that will not decode here) refuses nothing.
  const wanted = async (job, image) => { try { return (await accept(job, image)) !== false; } catch { return true; } };
  const painted = [], reused = [], skipped = [], queue = (jobs ?? []).slice(0, Math.max(0, limit));
  for (const job of (jobs ?? []).slice(queue.length)) skipped.push({ key: job.key, reason: 'over the limit for one scene' });
  let unavailable = null, failures = 0;
  // One request, given up the moment the person skips: a painting can take minutes, and Skip is not "after this one".
  const ask = job => {
    const control = typeof AbortController === 'function' ? new AbortController() : null;
    let watch = null;
    const given = new Promise((_, reject) => { watch = setInterval(() => { if (cancelled()) { control?.abort(); reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })); } }, 120); });
    const run = Promise.resolve().then(() => request(job, { signal: control?.signal }));
    // What the abandoned request says later is of no interest.
    run.catch(() => {});
    return Promise.race([run, given]).finally(() => clearInterval(watch));
  };
  for (const [index, job] of queue.entries()) {
    if (cancelled()) { skipped.push({ key: job.key, reason: 'cancelled' }); continue; }
    try {
      const kept = await cached(job.key);
      if (kept && await wanted(job, kept)) { await apply(job.key, kept); reused.push(job.key); continue; }
    } catch { /* an unreadable cache is an empty one */ }
    if (unavailable || failures >= 2) { skipped.push({ key: job.key, reason: unavailable ?? 'the image model kept failing' }); continue; }
    onProgress({ index, total: queue.length, job });
    try {
      let image = null;
      for (let again = 0; ; again++) {
        const asked = again ? { ...job, seed: (Number(job.seed) || 0) + again } : job;
        for (let attempt = 0; ; attempt++) {
          try { image = await ask(asked); break; }
          catch (error) { if (error?.code !== 'busy' || attempt >= patience || cancelled()) throw error; await wait(retry); }
        }
        if (await wanted(job, image)) break;
        if (again >= 1) throw Object.assign(new Error('The image model painted a view of a place, not a surface'), { code: 'scene' });
      }
      await apply(job.key, image);
      await Promise.resolve(store(job.key, image)).catch(() => {});
      painted.push(job.key); failures = 0;
    } catch (error) {
      const reason = String(error?.message ?? error).slice(0, 200);
      // A painting this device could not finish in time ends the stage: the next would take as long.
      if (error?.code === 'unavailable') unavailable = reason; else if (error?.code === 'slow') failures = 2; else if (!cancelled()) failures++;
      skipped.push({ key: job.key, reason: cancelled() ? 'cancelled' : reason });
    }
  }
  return { painted, reused, skipped, unavailable };
}
