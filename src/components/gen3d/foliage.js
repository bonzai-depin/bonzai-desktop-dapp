import * as THREE from 'three';
import { Fn, attribute, dot, instancedBufferAttribute, modelPosition, normalViewGeometry, sin, vec2, vec3 } from 'three/tsl';
import { drawn, pairHook, shared } from './gpu.js';

// Vegetation built from alpha-tested cards. A crown of a few dozen leaf cards
// reads as foliage and costs fewer triangles than the smooth blobs it replaces;
// grass is two crossed cards per tuft. Textures are generated as raw pixel
// data, so the same code builds worlds in the app and in headless tests.

export function randomSource(seed) {
  let state = seed >>> 0 || 1;
  const next = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  next.range = (min, max) => min + (max - min) * next();
  return next;
}

/** A whole number to seed with, from whatever a scene calls its seed: a number as it is, anything else by its text. */
export function seedOf(value) {
  if (Number.isFinite(value)) return Math.abs(Math.trunc(value)) >>> 0;
  let hash = 2166136261;
  for (const char of String(value ?? '')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

// ── Wind ─────────────────────────────────────────────────────────────────────
// One clock for every swaying material. Each mesh advances it as it is drawn,
// so no render-loop wiring is needed and saved levels animate when reopened.
export const windClock = { value: 0 };
const tickWind = () => { windClock.value = (globalThis.performance?.now?.() ?? Date.now()) / 1000; };

const columns = new WeakMap();

/**
 * One column of the matrix of the instance being drawn (0 to 2 its axes, 3
 * where it stands), for nodes that need to know where their instance is. Null
 * on a mesh that is not instanced. The node renderer places an instance after
 * a material's own nodes have run, as GLSL does after `begin_vertex`, and
 * keeps the matrix to itself, so it is read a second time, straight from the
 * mesh's own numbers.
 */
export function instanceColumn(object, column) {
  const matrix = object?.isInstancedMesh ? object.instanceMatrix : null;
  if (!matrix?.isInstancedBufferAttribute) return null;
  let view = columns.get(matrix);
  if (!view || view.array !== matrix.array) {
    view = new THREE.InstancedInterleavedBuffer(matrix.array, 16, 1);
    view.setUsage(matrix.usage);
    // Moved instances are sent again: the view is as new as the matrices it looks at.
    Object.defineProperty(view, 'version', { get: () => matrix.version, set() {} });
    columns.set(matrix, view);
  }
  return instancedBufferAttribute(view, 'vec4', 16, column * 4).setInstanced(true);
}

// The sway of `applyWind` for the node renderer (gpu.js): added to the card before its instance is placed, as the GLSL adds it.
function windNodes(material, amount) {
  const before = drawn.position(material), normal = drawn.normal(material), time = shared(windClock);
  material.positionNode = Fn(({ object }) => {
    const stands = instanceColumn(object, 3);
    const phase = dot(stands ? stands.xz : modelPosition.xz, vec2(.37, .23)).add(before.y.mul(.6));
    const gust = sin(time.mul(1.4).add(phase)).add(sin(time.mul(3.3).add(phase.mul(2.1))).mul(.45)).mul(attribute('sway', 'float')).mul(amount);
    return before.add(vec3(.8, 0, .45).mul(gust));
  })();
  // Card normals point away from the crown centre, on both faces: the normal as the geometry has it, never turned to face the eye.
  material.normalNode = Fn(({ material: built }) => (built.userData?.softNormals ? normalViewGeometry : normal))();
}

/** Sway by the `sway` vertex attribute: 0 stays rooted, 1 moves fully. */
export function applyWind(material, strength = 0.05) {
  const amount = strength.toFixed(4);
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = windClock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sway;\nuniform float uWindTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 windAnchor = instanceMatrix[3].xz;
        #else
          vec2 windAnchor = modelMatrix[3].xz;
        #endif
        float windPhase = dot(windAnchor, vec2(0.37, 0.23)) + transformed.y * 0.6;
        float gust = sin(uWindTime * 1.4 + windPhase) + 0.45 * sin(uWindTime * 3.3 + windPhase * 2.1);
        transformed.xz += vec2(0.8, 0.45) * gust * sway * ${amount};`);
    if (material.userData.softNormals) {
      // Card normals point away from the crown centre; flipping them on back
      // faces would light the far side of every card as if it faced the sun.
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
    }
  };
  material.customProgramCacheKey = () => `wind:${amount}:${material.userData.softNormals ? 1 : 0}`;
  // The node renderer takes a shadow from the material that casts it, never from a depth material.
  if (!material.isMeshDepthMaterial && !material.isMeshDistanceMaterial) { windNodes(material, +amount); pairHook(material); }
  return material;
}

// ── Textures ─────────────────────────────────────────────────────────────────
const CUTOFF = .35;

// Mipmaps that keep the share of opaque texels. Plain averaging thins leaves
// and blades with distance until the alpha test erases them, and a far tree
// turns into a bare trunk.
function coverageMipmaps(base, size) {
  const cutoff = CUTOFF * 255, levels = [{ data: base, width: size, height: size }];
  let wanted = 0;
  for (let i = 3; i < base.length; i += 4) if (base[i] > cutoff) wanted++;
  wanted /= size * size;
  for (let width = size >> 1, previous = base; width >= 1; width >>= 1) {
    const averaged = new Float32Array(width * width * 4), source = width * 2;
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++) {
      const i = (y * 2 * source + x * 2) * 4 + c;
      averaged[(y * width + x) * 4 + c] = (previous[i] + previous[i + 4] + previous[i + source * 4] + previous[i + source * 4 + 4]) / 4;
    }
    let low = .25, high = 16;
    for (let step = 0; step < 14; step++) {
      const scale = (low + high) / 2;
      let covered = 0;
      for (let i = 3; i < averaged.length; i += 4) if (averaged[i] * scale > cutoff) covered++;
      if (covered / (width * width) < wanted) low = scale; else high = scale;
    }
    const data = new Uint8Array(averaged.length);
    for (let i = 0; i < averaged.length; i++) data[i] = Math.min(255, i % 4 === 3 ? averaged[i] * high : averaged[i]);
    levels.push({ data, width, height: width });
    previous = averaged;
  }
  return levels;
}

// `shade` returns [value, edge]: edge is the signed distance into the shape in
// texels (negative outside). Alpha ramps across the outline rather than
// stepping, so the alpha test cuts a smooth curve when a card fills the screen.
function alphaTexture(size, shade) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // `warm` leans a texel towards yellow (young growth) or, below zero, towards blue-green. `own` is a colour of the
    // texel's own ([r, g, b], 0 to 255), for what is not one green: a petal beside its stem.
    const [value, edge, warm = 0, own = null] = shade((x + .5) / size, (y + .5) / size), i = (y * size + x) * 4;
    // Transparent texels keep the leaf colour so filtering never bleeds a dark fringe.
    if (own) { data[i] = own[0]; data[i + 1] = own[1]; data[i + 2] = own[2]; }
    else { data[i] = Math.min(255, value * (.94 + .12 * warm)); data[i + 1] = value; data[i + 2] = value * (.9 - .28 * warm); }
    data[i + 3] = 255 * Math.min(1, Math.max(0, CUTOFF + edge * size * .22));
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mipmaps = coverageMipmaps(data, size); texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A cluster of overlapping leaves. Light in value so instance colour sets the species. */
export function leafTexture(seed = 1, size = 256) {
  const random = randomSource(seed);
  // Separate leaves with sky between them: a card that is solid to its edge
  // reads as a polygon, not as foliage.
  const leaves = Array.from({ length: 56 }, () => {
    const a = random.range(0, Math.PI * 2), r = Math.sqrt(random()) * .41, turn = random.range(0, Math.PI * 2);
    return { x: .5 + Math.cos(a) * r, y: .5 + Math.sin(a) * r, c: Math.cos(turn), s: Math.sin(turn), length: random.range(.06, .09), width: random.range(.03, .044), value: random.range(170, 250) };
  });
  return alphaTexture(size, (u, v) => {
    let value = 215, edge = -1;
    for (const leaf of leaves) {
      const dx = u - leaf.x, dy = v - leaf.y, along = (dx * leaf.c + dy * leaf.s) / leaf.length, across = (-dx * leaf.s + dy * leaf.c) / leaf.width;
      // Pointed at both ends: the width tapers along the midrib.
      const inside = (1 - along * along - Math.abs(across)) * leaf.width;
      if (inside > edge) { edge = inside; value = leaf.value * (Math.abs(across) < .12 ? .86 : 1) * (.9 + .1 * along); }
    }
    return [value, edge];
  });
}

/**
 * Sprigs: a twig or two carrying a dozen leaves, one in each quarter of the
 * sheet, each growing from the middle of its cell's lower edge. A crown is
 * hundreds of these set along the twigs of a grown tree.
 */
export function sprigTexture(seed = 1, size = 512) {
  const random = randomSource(seed), cells = [];
  for (let cell = 0; cell < 4; cell++) {
    const twigs = [], leaves = [];
    const shoot = (x, y, angle, length, count) => {
      const dx = Math.sin(angle), dy = Math.cos(angle);
      twigs.push({ x0: x, y0: y, x1: x + dx * length, y1: y + dy * length });
      for (let k = 0; k <= count; k++) {
        // Leaves alternate up the twig and one ends it; they grow smaller towards the tip.
        const t = k === count ? 1 : .22 + .7 * k / count, side = k === count ? 0 : k % 2 ? 1 : -1, turn = angle + side * random.range(.7, 1.05) + random.range(-.12, .12);
        const half = random.range(.105, .14) * (1.08 - .3 * t), c = Math.sin(turn), s = Math.cos(turn);
        leaves.push({ x: x + dx * length * t + c * half * 1.12, y: y + dy * length * t + s * half * 1.12, c, s, length: half, width: half * random.range(.42, .52),
          value: random.range(176, 250), warm: random() < .18 ? random.range(.5, 1) : random.range(-.35, .3) });
      }
    };
    const lean = random.range(-.16, .16);
    shoot(.5, .02, lean, .6, 5 + cell % 2);
    shoot(.5 + Math.sin(lean) * .2, .02 + Math.cos(lean) * .2, lean + (cell % 2 ? .8 : -.8), .33, 3);
    if (cell > 1) shoot(.5 + Math.sin(lean) * .34, .02 + Math.cos(lean) * .34, lean + (cell % 2 ? -.75 : .75), .28, 2);
    // Lower leaves are drawn first, so each lies over the one beneath it.
    cells.push({ twigs, leaves: leaves.filter(leaf => Math.abs(leaf.x - .5) + leaf.length < .47 && leaf.y + leaf.length < .97 && leaf.y - leaf.length > .02).sort((a, b) => a.y - b.y) });
  }
  return alphaTexture(size, (u, v) => {
    const cell = cells[(v >= .5 ? 2 : 0) + (u >= .5 ? 1 : 0)], x = u * 2 % 1, y = v * 2 % 1;
    let value = 205, edge = -1, warm = 0, top = -1, shadow = 0;
    for (const twig of cell.twigs) {
      const dx = twig.x1 - twig.x0, dy = twig.y1 - twig.y0, t = Math.max(0, Math.min(1, ((x - twig.x0) * dx + (y - twig.y0) * dy) / (dx * dx + dy * dy)));
      const inside = .011 * (1.2 - t * .6) - Math.hypot(x - twig.x0 - dx * t, y - twig.y0 - dy * t);
      if (inside > edge) { edge = inside; value = 92; warm = .9; }
    }
    for (let i = 0; i < cell.leaves.length; i++) {
      const leaf = cell.leaves[i], dx = x - leaf.x, dy = y - leaf.y, along = (dx * leaf.c + dy * leaf.s) / leaf.length, across = (-dx * leaf.s + dy * leaf.c) / leaf.width;
      // Pointed at both ends: the width tapers along the midrib.
      const inside = (1 - along * along - Math.abs(across)) * leaf.width;
      if (inside > 0) {
        // One half of a blade is turned a little more to the light; veins and midrib are sunk.
        const vein = Math.abs((along * 3.1 + Math.abs(across) * 1.7 + 8) % 1 - .5) < .07 ? .9 : 1;
        top = i; shadow = 0; warm = leaf.warm;
        value = leaf.value * (Math.abs(across) < .09 ? .8 : vein) * (across > 0 ? 1.06 : .95) * (.86 + .14 * (along + 1) / 2);
      } else if (top >= 0 && inside > -.03) shadow = Math.max(shadow, 1 + inside / .03);
      if (inside > edge) edge = inside;
    }
    // A leaf lying above casts onto the one below.
    return [value * (1 - .34 * shadow), edge / 2, warm];
  });
}

/**
 * A rib with needles or leaflets raking off both sides, growing toward +V:
 * a conifer bough by default, a palm frond with longer, sparser blades.
 */
export function needleTexture(seed = 2, size = 256, { every = .028, reach = [.44, .3], lift = [.05, .13], width = .013 } = {}) {
  const random = randomSource(seed), needles = [];
  for (let t = .04; t < .98; t += every) for (const side of [-1, 1]) {
    const out = (reach[0] - t * reach[1]) * random.range(.75, 1.05), up = random.range(lift[0], lift[1]);
    needles.push({ x0: .5, y0: t, x1: .5 + side * out, y1: t + up, width });
  }
  needles.push({ x0: .5, y0: 0, x1: .5, y1: .98, width: .02 });
  return alphaTexture(size, (u, v) => {
    let value = 215, edge = -1;
    for (const n of needles) {
      const dx = n.x1 - n.x0, dy = n.y1 - n.y0, t = Math.max(0, Math.min(1, ((u - n.x0) * dx + (v - n.y0) * dy) / (dx * dx + dy * dy)));
      const inside = n.width * (1.15 - t * .5) - Math.hypot(u - n.x0 - dx * t, v - n.y0 - dy * t);
      if (inside > edge) { edge = inside; value = 200 + t * 45; }
    }
    return [value, edge];
  });
}

/** A tuft of grass blades rising from the bottom edge. */
export function grassTexture(seed = 3, size = 256) {
  const random = randomSource(seed);
  const blades = Array.from({ length: 20 }, () => ({ x: random.range(.1, .9), lean: random.range(-.24, .24), height: random.range(.4, .98), width: random.range(.016, .03), value: random.range(195, 250) }));
  return alphaTexture(size, (u, v) => {
    let value = 215, edge = -1;
    for (const blade of blades) {
      const t = v / blade.height;
      if (t > 1) continue;
      // Blades curve as they rise and narrow to a point; the base sits in shade.
      const inside = blade.width * (1 - t * .85) - Math.abs(u - (blade.x + blade.lean * t * t));
      if (inside > edge) { edge = inside; value = blade.value * (.7 + t * .3); }
    }
    return [value, edge];
  });
}

/**
 * A clump of wild flowers: thin stems rising from the bottom edge, each ending
 * in a bloom of pale petals round a yellow heart. The petals are near white,
 * so the colour of each instance is the colour of its flowers.
 */
export function flowerTexture(seed = 4, size = 256) {
  const random = randomSource(seed), stems = Array.from({ length: 9 }, (_, i) => {
    const height = random.range(.5, .86), lean = random.range(-.1, .1), x = Math.min(.86, Math.max(.14, .12 + i * .095 + random.range(-.03, .03)));
    return { x, lean, height, radius: random.range(.06, .092), petals: 5 + Math.floor(random() * 3), turn: random.range(0, Math.PI), shade: random.range(.82, 1) };
  });
  const stalk = [58, 96, 44], heart = [246, 196, 52];
  return alphaTexture(size, (u, v) => {
    let edge = -1, own = stalk;
    for (const stem of stems) {
      const t = v / stem.height;
      if (t <= 1) {
        const inside = .011 * (1 - t * .3) - Math.abs(u - (stem.x + stem.lean * t * t));
        if (inside > edge) { edge = inside; own = [stalk[0] * (.6 + t * .5), stalk[1] * (.6 + t * .5), stalk[2] * (.6 + t * .5)]; }
        // A leaf on each stem, a third of the way up.
        const lx = (u - stem.x - stem.lean * .1) * (stem.lean < 0 ? -1 : 1), ly = v - stem.height * .34, leaf = .034 - Math.hypot(lx - .04, ly * 1.9) ;
        if (leaf > edge) { edge = leaf; own = [70, 112, 50]; }
      }
      const dx = u - stem.x - stem.lean, dy = v - stem.height, far = Math.hypot(dx, dy);
      const reach = stem.radius * (.6 + .4 * Math.abs(Math.cos(Math.atan2(dy, dx) * stem.petals / 2 + stem.turn))), inside = reach - far;
      if (inside > edge || (inside > 0 && far < stem.radius * .3)) {
        edge = Math.max(edge, inside);
        const pale = 255 * stem.shade * (.84 + .16 * far / stem.radius);
        own = far < stem.radius * .3 ? heart : [pale, pale, pale];
      }
    }
    return [0, edge, 0, own];
  });
}

/** Reeds: long narrow blades standing nearly straight, a few of them carrying the dark head of a bulrush. */
export function reedTexture(seed = 6, size = 256) {
  const random = randomSource(seed);
  const blades = Array.from({ length: 11 }, () => ({ x: random.range(.12, .88), lean: random.range(-.12, .12), height: random.range(.62, .99), width: random.range(.011, .019), value: random.range(190, 250) }));
  const heads = Array.from({ length: 3 }, (_, i) => ({ x: .22 + i * .28 + random.range(-.05, .05), top: random.range(.74, .93) }));
  return alphaTexture(size, (u, v) => {
    let value = 215, edge = -1, warm = 0;
    for (const blade of blades) {
      const t = v / blade.height;
      if (t > 1) continue;
      const inside = blade.width * (1 - t * .8) - Math.abs(u - (blade.x + blade.lean * t * t));
      if (inside > edge) { edge = inside; value = blade.value * (.66 + t * .34); warm = 0; }
    }
    for (const head of heads) {
      // Its stalk, straight up, and the head it carries: a brown cylinder with a spike above it.
      const stalk = v <= head.top ? .007 - Math.abs(u - head.x) : -1;
      if (stalk > edge) { edge = stalk; value = 170; warm = .3; }
      const along = (v - head.top + .09) / .09, bulb = Math.abs(along) <= 1 ? .024 * Math.sqrt(1 - along * along * .55) - Math.abs(u - head.x) : -1;
      if (bulb > edge) { edge = bulb; value = 84; warm = 1; }
    }
    return [value, edge, warm];
  });
}

/** A soft round blot, for the shade under scenery the sun's shadow map does not reach. */
export function blotTexture(size = 32) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot((x + .5) / size - .5, (y + .5) / size - .5) * 2, fall = Math.max(0, 1 - d);
    data.set([0, 0, 0, 255 * fall * fall * (3 - 2 * fall)], (y * size + x) * 4);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

// ── Geometry ─────────────────────────────────────────────────────────────────
function cardBuffers() {
  const position = [], normal = [], uv = [], color = [], sway = [], index = [];
  return {
    quad(corners, normals, shade, sways) {
      const base = position.length / 3;
      corners.forEach((corner, i) => {
        position.push(corner.x, corner.y, corner.z); normal.push(normals[i].x, normals[i].y, normals[i].z);
        uv.push(i === 0 || i === 3 ? 0 : 1, i < 2 ? 0 : 1); color.push(shade[i], shade[i], shade[i]); sway.push(sways[i]);
      });
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
    geometry() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      geometry.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
      geometry.setIndex(index);
      geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      return geometry;
    },
  };
}

/**
 * Leaf cards spread over ellipsoid lobes ([x, y, z, radius]). Normals point
 * away from the crown centre, so the crown shades as one rounded volume
 * rather than as a pile of flat planes. Inner cards are darker: cheap self-shadowing.
 */
export function cardCrown(lobes, { cards = 60, size = 1.15, seed = 1 } = {}) {
  const random = randomSource(seed), buffers = cardBuffers();
  const centre = lobes.reduce((sum, [x, y, z]) => sum.add(new THREE.Vector3(x, y, z)), new THREE.Vector3()).divideScalar(lobes.length);
  const reach = Math.max(...lobes.map(([x, y, z, r]) => Math.hypot(x - centre.x, y - centre.y, z - centre.z) + r));
  const lowest = Math.min(...lobes.map(([, y, , r]) => y - r)), height = Math.max(...lobes.map(([, y, , r]) => y + r)) - lowest;
  const weights = lobes.map(([, , , r]) => r * r), total = weights.reduce((a, b) => a + b, 0);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), facing = new THREE.Vector3(), tangent = new THREE.Vector3(), bitangent = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    let pick = random() * total, lobe = lobes[0];
    for (let j = 0; j < lobes.length; j++) { pick -= weights[j]; if (pick <= 0) { lobe = lobes[j]; break; } }
    const [lx, ly, lz, radius] = lobe, y = random.range(-1, 1), angle = random.range(0, Math.PI * 2), ring = Math.sqrt(1 - y * y);
    dir.set(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
    // An outer shell of leaves around a solid core, not cards scattered through the volume.
    const middle = new THREE.Vector3(lx, ly, lz).addScaledVector(dir, radius * random.range(.78, 1.05));
    // Mostly facing outward, never edge-on to every viewpoint at once.
    facing.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).normalize().multiplyScalar(.75).add(dir).normalize();
    tangent.crossVectors(Math.abs(facing.y) > .9 ? new THREE.Vector3(1, 0, 0) : up, facing).normalize();
    bitangent.crossVectors(facing, tangent);
    const half = size * random.range(.4, .6);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => middle.clone().addScaledVector(tangent, a * half).addScaledVector(bitangent, b * half));
    buffers.quad(corners,
      corners.map(corner => corner.clone().sub(centre).normalize()),
      corners.map(corner => .5 + .5 * Math.min(1, corner.distanceTo(centre) / reach)),
      corners.map(corner => Math.min(1, Math.max(0, (corner.y - lowest) / height))));
  }
  return buffers.geometry();
}

/** Drooping conifer boughs in tiers around a trunk; tips carry the snow. */
export function boughCrown({ tiers = 7, base = 1.1, top = 5, radius = 1.7, seed = 1, snowy = false } = {}) {
  const random = randomSource(seed), buffers = cardBuffers();
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1), y = base + (top - base) * t, reach = radius * (1 - t * .86), count = Math.max(3, Math.round(7 - t * 4)), offset = random.range(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const angle = offset + i / count * Math.PI * 2 + random.range(-.2, .2), out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x);
      const droop = reach * random.range(.28, .42), width = reach * .5;
      const inner = new THREE.Vector3(0, y, 0), outer = out.clone().multiplyScalar(reach).add(new THREE.Vector3(0, y - droop, 0));
      const corners = [inner.clone().addScaledVector(side, -width * .35), inner.clone().addScaledVector(side, width * .35), outer.clone().addScaledVector(side, width), outer.clone().addScaledVector(side, -width)];
      const lit = out.clone().multiplyScalar(.55).add(new THREE.Vector3(0, .83, 0)).normalize(), tip = snowy ? 1.75 : 1.05;
      buffers.quad(corners, [lit, lit, lit, lit], [.6, .6, tip, tip], [0, 0, .5 + t * .5, .5 + t * .5]);
    }
  }
  return buffers.geometry();
}

/** Two crossed cards with upward normals, so a tuft is lit like the ground it grows from. */
export function tuftGeometry(width = .8, height = .6) {
  const buffers = cardBuffers(), up = new THREE.Vector3(0, 1, 0);
  for (const angle of [0, Math.PI / 2]) {
    const side = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(width / 2);
    const corners = [side.clone().negate(), side.clone(), side.clone().setY(height), side.clone().negate().setY(height)];
    buffers.quad(corners, [up, up, up, up], [.8, .8, 1, 1], [0, 0, 1, 1]);
  }
  return buffers.geometry();
}

/**
 * A rosette: `fronds` cards growing out of one root and arching up and away
 * from it, as a fern or a low shrub does. Each takes a texture that grows
 * toward +V (needleTexture). Lit from above, a little outward.
 */
export function rosetteGeometry({ fronds = 5, length = .5, width = .22, lift = .5, seed = 1 } = {}) {
  const random = randomSource(seed), buffers = cardBuffers(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < fronds; i++) {
    const angle = i / fronds * Math.PI * 2 + random.range(-.3, .3), rise = lift * random.range(.7, 1.25), reach = length * random.range(.8, 1.1);
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x).multiplyScalar(width / 2);
    const tip = out.clone().multiplyScalar(reach * Math.cos(rise)).setY(reach * Math.sin(rise)), lit = out.clone().multiplyScalar(.35).add(up).normalize();
    buffers.quad([side.clone().negate(), side.clone(), tip.clone().add(side), tip.clone().sub(side)], [lit, lit, lit, lit], [.68, .68, 1, 1], [0, 0, 1, 1]);
  }
  return buffers.geometry();
}

/** One card lying on the ground and lit as the ground is: fallen leaves, seen from above. It does not sway. */
export function litterGeometry(size = .6) {
  const buffers = cardBuffers(), up = new THREE.Vector3(0, 1, 0), half = size / 2;
  buffers.quad([new THREE.Vector3(-half, 0, half), new THREE.Vector3(half, 0, half), new THREE.Vector3(half, 0, -half), new THREE.Vector3(-half, 0, -half)], [up, up, up, up], [1, 1, 1, 1], [0, 0, 0, 0]);
  return buffers.geometry();
}

// ── Materials ────────────────────────────────────────────────────────────────
/** Alpha-tested, double-sided, wind-swayed. Returns the matching shadow material too. */
export function cardMaterial(map, { wind = .05, softNormals = true } = {}) {
  // Fully rough and with muted reflections: a glossy card catches the sky and
  // flashes white as a flat plane, which gives the trick away.
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: CUTOFF, side: THREE.DoubleSide, vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: .45 });
  material.userData.softNormals = softNormals;
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: CUTOFF, side: THREE.DoubleSide });
  return { material: applyWind(material, wind), depth: applyWind(depth, wind) };
}

/** Marks a mesh as swaying: advances the wind clock and gives shadows the same motion. */
export function sways(mesh, depthMaterial, { shaded = false } = {}) {
  mesh.onBeforeRender = tickWind;
  if (depthMaterial) mesh.customDepthMaterial = depthMaterial;
  // Large cards shade by their baked occlusion. Receiving the shadow map as
  // well stripes each one with acne, because its normal is not the surface
  // normal. Small sprigs take it: there the same noise reads as leaf shadow.
  mesh.receiveShadow = shaded; mesh.userData.receiveShadow = shaded;
  return mesh;
}
