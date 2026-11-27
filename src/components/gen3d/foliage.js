import * as THREE from 'three';

// Vegetation built from alpha-tested cards. A crown of a few dozen leaf cards
// reads as foliage and costs fewer triangles than the smooth blobs it replaces;
// grass is two crossed cards per tuft. Textures are generated as raw pixel
// data, so the same code builds worlds in the app and in headless tests.

function randomSource(seed) {
  let state = seed >>> 0 || 1;
  const next = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  next.range = (min, max) => min + (max - min) * next();
  return next;
}

// ── Wind ─────────────────────────────────────────────────────────────────────
// One clock for every swaying material. Each mesh advances it as it is drawn,
// so no render-loop wiring is needed and saved levels animate when reopened.
export const windClock = { value: 0 };
const tickWind = () => { windClock.value = (globalThis.performance?.now?.() ?? Date.now()) / 1000; };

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
    const [value, edge] = shade((x + .5) / size, (y + .5) / size), i = (y * size + x) * 4;
    // Transparent texels keep the leaf colour so filtering never bleeds a dark fringe.
    data[i] = value * .94; data[i + 1] = value; data[i + 2] = value * .9; data[i + 3] = 255 * Math.min(1, Math.max(0, CUTOFF + edge * size * .22));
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

/** A conifer bough: a stem with needles along both sides, growing toward +V. */
export function needleTexture(seed = 2, size = 256) {
  const random = randomSource(seed), needles = [];
  for (let t = .04; t < .98; t += .028) for (const side of [-1, 1]) {
    const reach = (.44 - t * .3) * random.range(.75, 1.05), lift = random.range(.05, .13);
    needles.push({ x0: .5, y0: t, x1: .5 + side * reach, y1: t + lift, width: .013 });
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
export function sways(mesh, depthMaterial) {
  mesh.onBeforeRender = tickWind;
  if (depthMaterial) mesh.customDepthMaterial = depthMaterial;
  // Cards shade by their baked occlusion. Receiving the shadow map as well
  // stripes every card with acne, because its normal is not the surface normal.
  mesh.receiveShadow = false; mesh.userData.receiveShadow = false;
  return mesh;
}
