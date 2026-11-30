import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { colourSaid, createPaintings } from '../src/components/gen3d/paintedSurfaces.js';
import { PAINT_LIMIT, PAINT_SIZE } from '../src/components/gen3d/generatedAssets.js';

const scan = (id, tone) => { const made = new THREE.MeshStandardMaterial({ roughness: 1 }); made.name = `scanned:${id}`; made.map = new THREE.Texture(); if (tone !== undefined) made.userData.tone = tone; return made; };
const part = (geometry, material, name, data = {}, at = [0, 0, 0]) => { const made = new THREE.Mesh(geometry, material); made.name = name; made.position.set(...at); Object.assign(made.userData, data); return made; };

function village() {
  const root = new THREE.Group(), grass = scan('grass', 0x2f5a27), rock = scan('mossy_rock', 0x7a7468), brick = scan('red_brick', 0x9a4a3a), wood = scan('weathered_planks', 0x6b4a2a);
  root.add(part(new THREE.BoxGeometry(160, 2, 140), grass, 'ground', { groundFrom: 'grass' }, [0, -1, 0]),
    part(new THREE.BoxGeometry(80, 12, 4), rock, 'cliff_face', { landform: 'cliff' }, [0, 6, -70]),
    part(new THREE.BoxGeometry(8, 5, 6), brick, 'house_wall', { surfaceFrom: 'brick' }, [10, 2.5, 0]),
    part(new THREE.BoxGeometry(8, 5, 6), brick, 'house_wall_b', { surfaceFrom: 'brick' }, [-20, 2.5, 10]),
    part(new THREE.BoxGeometry(1, 1, 1), wood, 'crate', { surfaceFrom: 'wood' }, [3, .5, 3]),
    part(new THREE.CylinderGeometry(.3, .4, 6), scan('bark_brown_02'), 'trunk', {}, [30, 3, 0]));
  return { root, grass, rock, brick, wood };
}

test('the engine asks for the surfaces a scene shows most of to be painted, without being asked', () => {
  const paintings = createPaintings(), { root, grass, rock, brick, wood } = village();
  paintings.begin();
  assert.equal(paintings.surfaces(root, { limit: 3 }), 3, 'the ground, the cliff and the walls: the three largest');
  const jobs = paintings.pending();
  assert.equal(jobs.length, 3);
  // The business reason: scenes are textured by the local image model at HD, by default.
  for (const job of jobs) { assert.equal(job.kind, 'surface'); assert.deepEqual([job.width, job.height], [PAINT_SIZE, PAINT_SIZE]); assert.ok(PAINT_SIZE >= 2048); assert.match(job.prompt, /^Seamless tileable texture of /, 'each is asked for as a surface, with nothing said of this scene'); }
  assert.match(grass.userData.generated.description, /grass.*dark green/i);
  assert.match(rock.userData.generated.description, /rock face/i);
  assert.match(brick.userData.generated.description, /brick/i);
  assert.equal(wood.userData.generated, undefined, 'a crate is not one of them');
  for (const material of [grass, rock, brick]) {
    assert.equal(material.userData.generated.over, 'scan'); assert.match(material.name, /^scanned:/, 'it wears its photograph until the painting arrives');
    assert.ok(material.map, 'and is never left bare');
    assert.ok(jobs.some(job => job.key === material.userData.generated.key));
    assert.doesNotThrow(() => JSON.stringify(material.userData));
  }
  // Asked once: a second pass over the same scene asks for nothing more, and the scene records what it wants.
  assert.equal(paintings.surfaces(root, { limit: 3 }), 0);
  assert.deepEqual(paintings.asked().map(job => job.key).sort(), jobs.map(job => job.key).sort());
});

test('the same ground in the same colour is the same painting in another scene, and a different colour is another', () => {
  const key = tone => { const paintings = createPaintings(), root = new THREE.Group(), grass = scan('grass', tone); root.add(part(new THREE.BoxGeometry(50, 1, 50), grass, 'ground', { groundFrom: 'grass' })); paintings.begin(); paintings.surfaces(root); return grass.userData.generated.key; };
  assert.equal(key(0x2f5a27), key(0x2c5825), 'two dark greens share one painting, kept on this device');
  assert.notEqual(key(0x2f5a27), key(0xa9c46a));
  assert.equal(colourSaid(0x2f5a27), 'dark green'); assert.equal(colourSaid(0xd9c58a), 'light ochre'); assert.equal(colourSaid(0x808080), 'grey'); assert.equal(colourSaid(undefined), '');
});

test('a scene never asks for more than its share, and nothing without a photograph is painted over', () => {
  const paintings = createPaintings(), lot = tones => { const root = new THREE.Group(); tones.forEach((tone, i) => root.add(part(new THREE.BoxGeometry(40, 1, 40), scan('grass', tone), `ground_${i}`, { groundFrom: 'grass' }, [i * 50, 0, 0]))); return root; };
  paintings.begin();
  // Five places taken, as by signs and surfaces the scene's own code asked for.
  assert.equal(paintings.surfaces(lot([0x2f5a27, 0xa9c46a, 0xd9c58a, 0x808080, 0x6b4a2a]), { limit: 5 }), 5);
  assert.equal(paintings.surfaces(lot([0x112244, 0x993322, 0xeeeeee]), { limit: 3 }), PAINT_LIMIT - 5, 'one place left, one surface asked for');
  assert.equal(paintings.pending().length, PAINT_LIMIT);
  // Water, glass and whatever has no photograph are never painted over.
  const bare = new THREE.Group(), glass = scan('glass'); glass.transparent = true;
  bare.add(part(new THREE.BoxGeometry(9, 9, 1), glass, 'window', { surfaceFrom: 'glass' }), part(new THREE.BoxGeometry(50, 1, 50), new THREE.MeshStandardMaterial({ color: 0x2f5a27 }), 'ground', { groundFrom: 'grass' }));
  const fresh = createPaintings(); fresh.begin();
  assert.equal(fresh.surfaces(bare), 0);
});

// The page's canvas, as far as laying a painting needs it: a size, and pixels of that size. Nothing is drawn.
function withCanvas(run) {
  const real = { document: globalThis.document, ImageData: globalThis.ImageData };
  const pen = canvas => ({ drawImage() {}, putImageData() {}, fillRect() {}, getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4).fill(128), width, height }), set fillStyle(value) { canvas.filled = value; } });
  globalThis.document = { createElement: () => { const canvas = { width: 0, height: 0 }; canvas.getContext = () => pen(canvas); return canvas; } };
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  try { return run(); } finally { globalThis.document = real.document; globalThis.ImageData = real.ImageData; }
}

test('a scene wears a painting at the resolution it was painted at, and one painted smaller than is now chosen waits to be painted again', () => withCanvas(() => {
  // A 512 px painting used to be drawn up to 2048 px before it was laid: sixteen times the memory on the graphics
  // card, three maps a surface, for a picture no sharper. And a resolution chosen later changed nothing already laid.
  const paintings = createPaintings(), { root, grass } = village();
  paintings.begin();
  paintings.surfaces(root, { limit: 1 });
  const [job] = paintings.pending();
  assert.deepEqual([job.width, job.height], [PAINT_SIZE, PAINT_SIZE], 'named at its full size, whatever it is painted at');
  assert.ok(paintings.apply(root, job.key, { width: 512, height: 512 }) > 0);
  const first = { map: grass.map, normalMap: grass.normalMap, roughnessMap: grass.roughnessMap };
  for (const texture of Object.values(first)) assert.deepEqual([texture.image.width, texture.image.height], [512, 512], 'laid as it came, not drawn up');

  // Nothing waits at the resolution it was painted at, or at none; at a higher one it does, and everything can be listed.
  assert.deepEqual(paintings.pending(), []);
  assert.deepEqual(paintings.pending({ resolution: 512 }), []);
  assert.deepEqual(paintings.pending({ resolution: 1024 }).map(item => item.key), [job.key]);
  assert.deepEqual(paintings.pending({ all: true }).map(item => item.key), [job.key]);

  // The larger painting arrives: it takes the place of the smaller on everything that wore it, and the smaller is let go.
  const freed = []; for (const [slot, texture] of Object.entries(first)) texture.addEventListener('dispose', () => freed.push(slot));
  assert.ok(paintings.apply(root, job.key, { width: 1024, height: 1024 }) > 0);
  assert.deepEqual([grass.map.image.width, grass.normalMap.image.width, grass.roughnessMap.image.width], [1024, 1024, 1024]);
  assert.deepEqual(freed.sort(), ['map', 'normalMap', 'roughnessMap']);
  assert.deepEqual(paintings.pending({ resolution: 1024 }), []);
  // The same painting at the same size again changes no texture: a scene opened twice is not uploaded twice.
  const held = grass.map;
  paintings.apply(root, job.key, { width: 1024, height: 1024 });
  assert.equal(grass.map, held);
  // More pixels than it was named at are never laid, and a painting that says no size is laid at its named one.
  paintings.apply(root, job.key, { width: 4096, height: 4096 });
  assert.equal(grass.map.image.width, PAINT_SIZE);
  // A scene built again in the same viewer wears what is laid at once, at the size it was laid.
  const again = village();
  paintings.begin();
  paintings.surfaces(again.root, { limit: 1 });
  assert.equal(again.grass.map, grass.map);
  assert.deepEqual(paintings.pending({ resolution: 2048 }), []);
}));
