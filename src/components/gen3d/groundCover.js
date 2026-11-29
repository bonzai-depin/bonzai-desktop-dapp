// Ground that has depth. A model lays a level on one flat slab and draws its
// paths as rectangles lying on it; photographed earth on that slab is still a
// billiard table with a pattern. What makes ground read as ground is what
// stands on it and how its parts meet: tufts of grass that come in patches,
// stones scattered where nothing walks, broad lighter and darker stretches
// that no tile repeats, and a path that is worn into the ground with ragged
// edges and stones along them, not cut out with a ruler.
//
// All of it is added to how a scene is shown. The slab and the path strips
// keep their meshes, so the scene's own code still finds them.

import * as THREE from 'three';
import { tuftGeometry, cardMaterial, grassTexture, sways } from './foliage.js';
import { waterUniforms } from './water.js';
import { onShapedGround } from './naturalOutline.js';
import { terrainOf, terrainUnder } from './terrain.js';
import { Fn, dot, float, materialReference, max, mix, positionWorld, vec3, vec4 } from 'three/tsl';
import { drawn, hookOf, noise2, pairHook } from './gpu.js';

const hash = (x, z, salt) => { const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return s - Math.floor(s); };
const ease = t => t * t * (3 - 2 * t);
/** Smooth noise over the ground, 0 to 1. */
export function groundNoise(x, z, salt = 0) {
  const xi = Math.floor(x), zi = Math.floor(z), u = ease(x - xi), v = ease(z - zi);
  const a = hash(xi, zi, salt), b = hash(xi + 1, zi, salt), c = hash(xi, zi + 1, salt), d = hash(xi + 1, zi + 1, salt);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const words = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };
const worldBox = node => {
  if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); return new THREE.Box3().copy(node.boundingBox).applyMatrix4(node.matrixWorld); }
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  return new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
};

// ── Broad variation ──────────────────────────────────────────────────────────

/**
 * Lets a ground material vary over metres, not only within its tile: paler,
 * drier stretches and darker, damper ones, placed by where the surface is in
 * the world, so a field of one photograph stops reading as a grid of it.
 * Returns whether the material was changed.
 */
export function varyGround(material, { span = 11, depth = .2 } = {}) {
  if (!material?.isMeshStandardMaterial || material.userData.groundVaried) return false;
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGroundAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vGroundAt;
float groundHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float groundPatch( vec2 p ) { vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f ); return mix( mix( groundHash( i ), groundHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( groundHash( i + vec2( 0.0, 1.0 ) ), groundHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y ); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 groundP = vGroundAt / ${span.toFixed(2)};
  float groundBroad = groundPatch( groundP ) * 0.6 + groundPatch( groundP * 2.7 + 11.3 ) * 0.28 + groundPatch( groundP * 7.1 - 4.7 ) * 0.12 - 0.5;
  // The same photograph seen from much further off, laid over itself: its repeat is lost in a pattern four times its size.
  #ifdef USE_MAP
    diffuseColor.rgb *= mix( vec3( 1.0 ), texture2D( map, vMapUv * 0.23 + 0.31 ).rgb / max( texture2D( map, vMapUv, 12.0 ).rgb, vec3( 0.02 ) ), 0.55 );
  #endif
  // Dry ground is paler and has less colour in it; damp ground is darker and richer.
  diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), diffuseColor.rgb, 1.0 - groundBroad * 0.5 ) * ( 1.0 + groundBroad * ${(depth * 2).toFixed(2)} );
}`)
      // Shade is not grey. What a crevice hides from the ground's own bounce it does not hide from the sky: where the
      // photograph says a place is occluded, it keeps a part of its ambient light, in the colour of the sky.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
#ifdef USE_AOMAP
  reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse / max( ambientOcclusion, 0.05 ) * vec3( 0.34, 0.41, 0.55 ), reflectedLight.indirectDiffuse, ambientOcclusion );
#endif`);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|ground:${span}:${depth}:sky`;
  variedNodes(material, span, depth);
  pairHook(material, under);
  material.userData.groundVaried = true;
  material.needsUpdate = true;
  return true;
}

// The same variation for the node renderer (gpu.js), term for term with the GLSL above.
function variedNodes(material, span, depth) {
  const base = drawn.color(material), occluded = drawn.ao(material), at = positionWorld.xz.div(span);
  const broad = noise2(at).mul(.6).add(noise2(at.mul(2.7).add(11.3)).mul(.28)).add(noise2(at.mul(7.1).sub(4.7)).mul(.12)).sub(.5);
  material.colorNode = Fn(({ material: built }) => {
    let tone = base.rgb;
    if (built.map) {
      // The photograph from much further off, over its own average colour: the coarsest level of the map is that average.
      const far = materialReference('map', 'texture').context({ getUV: map => map.getDefaultUV().mul(.23).add(.31) });
      const average = materialReference('map', 'texture').context({ getTextureLevel: () => float(12) });
      tone = tone.mul(mix(vec3(1), far.rgb.div(max(average.rgb, vec3(.02))), .55));
    }
    return vec4(mix(vec3(dot(tone, vec3(.3, .59, .11))), tone, broad.mul(.5).oneMinus()).mul(broad.mul(depth * 2).add(1)), base.a);
  })();
  // What a crevice keeps of the sky's light. Nodes take one number for occlusion, so it is kept without the sky's blue.
  material.aoNode = occluded.mul(occluded).add(occluded.oneMinus().mul(.41));
}

// ── What grows and lies on it ────────────────────────────────────────────────

// Tufts and stones to the square metre for each ground, where tufts gather, and the greens they come in.
const COVER = {
  grass: { tufts: 2.4, gather: .3, height: .34, stones: .12, greens: [0x5d7f35, 0x6f8f3a, 0x4f7030, 0x7b9440] },
  forest: { tufts: 1, gather: .45, height: .3, stones: .25, greens: [0x4f6a2f, 0x5d7a36, 0x6b7d3c] },
  earth: { tufts: .5, gather: .56, height: .27, stones: .3, greens: [0x8a8548, 0x74793d, 0x9a8f55, 0x667a3a] },
  sand: { tufts: .06, gather: .7, height: .3, stones: .2, greens: [0xa39a5c, 0x8f9050] },
};
const FLAT_TOPS = new Set(['BoxGeometry', 'CylinderGeometry', 'PlaneGeometry', 'CircleGeometry']);

/**
 * Grows tufts and scatters stones over the level ground under `root`: every
 * flat-topped slab that was given photographed grass, earth, forest floor or
 * sand (`userData.groundFrom`). Nothing is put where something stands or
 * lies on the ground (a path, a pond, a wall, a post) or where the player
 * starts. `make` is a rock maker (rocks.js); `scale` the size of a metre.
 * Returns { tufts, stones }: how many of each were placed.
 */
export function scatterCover(root, { make, scale = 1, limit = 12000 } = {}) {
  root.updateWorldMatrix(true, true);
  const grounds = [], others = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    if (COVER[node.userData?.groundFrom] && (FLAT_TOPS.has(node.geometry.type) || node.geometry.userData?.outline) && !node.isInstancedMesh) grounds.push(node);
    else if (!node.isInstancedMesh && node.name !== 'water_horizon') others.push({ node, box: worldBox(node), sea: !!node.getObjectByName?.('water_horizon') });
  });
  const total = { tufts: 0, stones: 0 };
  if (!grounds.length) return total;
  const group = new THREE.Group(), entry = root.userData?.entry;
  group.name = 'ground_cover'; group.userData.cover = true;
  const point = new THREE.Vector3(), inverse = new THREE.Matrix4(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tone = new THREE.Color();
  for (const ground of grounds) {
    varyGround(ground.material);
    const cover = COVER[ground.userData.groundFrom], box = worldBox(ground), size = box.getSize(new THREE.Vector3()), top = box.max.y;
    const q = ground.geometry.parameters ?? {}, local = ground.geometry.boundingBox, round = ground.geometry.type === 'CylinderGeometry' ? q.radiusTop ?? 0 : ground.geometry.type === 'CircleGeometry' ? q.radius ?? 0 : 0;
    inverse.copy(ground.matrixWorld).invert();
    // The top of the ground is a plane, level or not: a lawn laid down a hillside grows its grass on the hillside, not in
    // the air at the height of its highest corner. Ground steeper than a scree grows none.
    const shape = ground.geometry.userData?.outline, lies = shape ? 3 - shape.axes[0] - shape.axes[1] : ground.geometry.type === 'PlaneGeometry' || ground.geometry.type === 'CircleGeometry' ? 2 : 1;
    const facing = new THREE.Vector3().setComponent(lies, 1).transformDirection(ground.matrixWorld), sign = facing.y < 0 ? -1 : 1;
    if (Math.abs(facing.y) < .6) continue;
    const anchor = local.getCenter(new THREE.Vector3()).setComponent(lies, sign > 0 ? local.max.getComponent(lies) : local.min.getComponent(lies)).applyMatrix4(ground.matrixWorld);
    // Ground that was made into land (terrain.js) is covered where the land is: on its knolls and down in its hollows.
    const land = terrainOf(ground), level = !land && Math.abs(facing.y) > .9998, plane = (x, z) => (level ? top : anchor.y - (facing.x * (x - anchor.x) + facing.z * (z - anchor.z)) / facing.y);
    if (land) anchor.y = land.level(anchor.x, anchor.z);
    const heightAt = land ? (x, z) => land.height(x, z) ?? plane(x, z) : plane;
    // Where something else touches the ground, cell by cell.
    const cell = .5 * scale, columns = Math.max(1, Math.ceil(size.x / cell)), rows = Math.max(1, Math.ceil(size.z / cell)), taken = new Uint8Array(columns * rows);
    for (const { node, box: other, sea } of others) {
      if (node === ground || sea || other.max.y < (level ? top : box.min.y) - .05 * scale || other.min.y > top + .6 * scale || other.max.x < box.min.x || other.min.x > box.max.x || other.max.z < box.min.z || other.min.z > box.max.z) continue;
      // A slab as broad as the ground itself is another layer of it, not something standing on it.
      if (!waterUniforms(node.material) && other.max.x - other.min.x >= size.x * .9 && other.max.z - other.min.z >= size.z * .9) continue;
      const pad = .3 * scale, c0 = Math.max(0, Math.floor((other.min.x - pad - box.min.x) / cell)), c1 = Math.min(columns - 1, Math.floor((other.max.x + pad - box.min.x) / cell));
      const r0 = Math.max(0, Math.floor((other.min.z - pad - box.min.z) / cell)), r1 = Math.min(rows - 1, Math.floor((other.max.z + pad - box.min.z) / cell));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) taken[r * columns + c] = 1;
    }
    const open = (x, z) => {
      if (taken[Math.min(rows - 1, Math.floor((z - box.min.z) / cell)) * columns + Math.min(columns - 1, Math.floor((x - box.min.x) / cell))]) return false;
      if (entry && Math.hypot(x - entry.x, z - entry.z) < 1.6 * scale) return false;
      point.set(x, heightAt(x, z), z).applyMatrix4(inverse);
      const edge = .25 * scale / Math.max(1e-6, ground.matrixWorld.getMaxScaleOnAxis());
      if (round > 0) return Math.hypot(point.x, ground.geometry.type === 'CircleGeometry' ? point.y : point.z) <= round - edge;
      // Ground with an outline of its own grows nothing beyond it.
      if (ground.geometry.userData?.outline) return onShapedGround(ground.geometry, point);
      return point.x >= local.min.x + edge && point.x <= local.max.x - edge && (ground.geometry.type === 'PlaneGeometry' ? point.y >= local.min.y + edge && point.y <= local.max.y - edge : point.z >= local.min.z + edge && point.z <= local.max.z - edge);
    };
    const area = size.x * size.z / (scale * scale), salt = Math.round(box.min.x * 7 + box.min.z * 13), lush = (x, z) => groundNoise(x / (9 * scale), z / (9 * scale), salt) * .72 + groundNoise(x / (2.7 * scale) + 31, z / (2.7 * scale) - 17, salt) * .28;
    const tufts = [], stones = [];
    for (let i = 0, wanted = Math.min(limit, Math.round(area * cover.tufts)); i < wanted; i++) {
      const x = box.min.x + hash(i, 1, salt) * size.x, z = box.min.z + hash(i, 2, salt) * size.z, growth = lush(x, z);
      if (growth >= cover.gather && open(x, z)) tufts.push({ x, z, s: (.7 + hash(i, 3, salt) * .8) * (.75 + growth * .5), r: hash(i, 4, salt) * Math.PI, c: cover.greens[Math.floor(hash(i, 5, salt) * cover.greens.length) % cover.greens.length], v: .8 + hash(i, 6, salt) * .4 });
    }
    for (let i = 0, wanted = Math.min(1400, Math.round(area * cover.stones)); make && i < wanted; i++) {
      const x = box.min.x + hash(i, 7, salt) * size.x, z = box.min.z + hash(i, 8, salt) * size.z;
      // Stones lie where grass is thin, a few of them the size of a head and the rest of a fist.
      if (lush(x, z) < cover.gather + .12 && open(x, z)) stones.push({ x, z, s: hash(i, 9, salt) < .06 ? .3 + hash(i, 10, salt) * .3 : .07 + hash(i, 10, salt) * .16, r: hash(i, 11, salt) * Math.PI * 2, k: i % 3 });
    }
    if (tufts.length) {
      const { material } = cardMaterial(grassTexture(), { wind: .09 }), field = new THREE.InstancedMesh(tuftGeometry(.55 * scale, cover.height * scale), material, tufts.length);
      tufts.forEach((tuft, index) => {
        field.setMatrixAt(index, matrix.compose(point.set(tuft.x, heightAt(tuft.x, tuft.z) - .03 * scale, tuft.z), turn.setFromAxisAngle(up, tuft.r), new THREE.Vector3(tuft.s, tuft.s, tuft.s)));
        field.setColorAt(index, tone.set(tuft.c).multiplyScalar(1.5 * tuft.v));
      });
      field.name = 'grass'; field.instanceMatrix.needsUpdate = true; field.instanceColor.needsUpdate = true;
      field.computeBoundingBox(); field.computeBoundingSphere();
      // Grass is lit by the ground it grows from; its own shadows would only add noise.
      sways(field, null, { shaded: true });
      field.castShadow = false; field.userData.castShadow = false;
      group.add(field); total.tufts += tufts.length;
    }
    for (let kind = 0; kind < 3 && stones.length; kind++) {
      const some = stones.filter(stone => stone.k === kind);
      if (!some.length) continue;
      const lot = new THREE.InstancedMesh(make.geometry({ size: [1, .55, .8], seed: kind + 11, detail: 1, metre: .25 * scale }), make.material(0x8d887c, { green: ground.userData.groundFrom !== 'sand' }), some.length);
      some.forEach((stone, index) => lot.setMatrixAt(index, matrix.compose(point.set(stone.x, heightAt(stone.x, stone.z) + stone.s * scale * .12, stone.z), turn.setFromAxisAngle(up, stone.r), new THREE.Vector3(stone.s * scale, stone.s * scale, stone.s * scale))));
      lot.name = 'stones'; lot.instanceMatrix.needsUpdate = true; lot.castShadow = true; lot.receiveShadow = true;
      lot.computeBoundingBox(); lot.computeBoundingSphere();
      group.add(lot); total.stones += some.length;
    }
  }
  // Placed in the world, then handed to the scene in its own coordinates.
  if (group.children.length) { group.applyMatrix4(root.matrixWorld.clone().invert()); root.add(group); }
  return total;
}

// ── Paths ────────────────────────────────────────────────────────────────────

const PATH_WORDS = new Set(['path', 'paths', 'pathway', 'footpath', 'walkway', 'trail', 'track', 'lane', 'chemin', 'sentier', 'allee']);
const NOT_PATH = new Set(['bridge', 'rail', 'rails', 'railing', 'sign', 'marker', 'light', 'lamp', 'edge', 'border', 'kerb', 'curb', 'wall', 'fence', 'water', 'river', 'race', 'racing', 'train']);
// The mean linear brightness of each path scan, so a path stays as pale or as dark as it was painted.
const PATH_SCANS = { coral_gravel: .19, cobblestone_floor_01: .234, coast_sand_01: .3, flower_scattered_gravel: .068 };

/** The photographed surface for a path painted `color`: paved when grey, sand when pale and yellow, a dirt track otherwise. */
export function pathScan(color) {
  const hsl = color?.isColor ? color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace) : null;
  if (!hsl || hsl.s < .14) return 'cobblestone_floor_01';
  if (hsl.h >= .085 && hsl.h <= .17 && hsl.l >= .6) return 'coast_sand_01';
  return hsl.l < .22 ? 'flower_scattered_gravel' : 'coral_gravel';
}

/**
 * The footpaths under `root` that were drawn as strips lying on the ground:
 * a thin level box or sheet, longer than wide, a pace to a few metres across,
 * painted one plain colour and named for a path. A strip with no name at all
 * is one too when it is the colour of earth, sand or stone, much longer than
 * wide, and lies on natural ground from end to end. Returns [{ node, axes }],
 * where `axes` are the strip's own length, width and thickness directions.
 */
export function findPathStrips(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [], grounds = [], waters = [];
  // What an unnamed strip is judged against: the natural ground it may lie on, and water it may cross as a bridge.
  root.traverse(node => {
    if (!node.isMesh || node.userData?.retired || !node.geometry?.attributes?.position) return;
    if (node.userData?.groundFrom) grounds.push(new THREE.Box3().setFromObject(node));
    else if (node.userData?.isWaterPlane && node.name !== 'water_horizon' && !node.getObjectByName('water_horizon')) waters.push(new THREE.Box3().setFromObject(node));
  });
  const over = (box, point) => point.x >= box.min.x && point.x <= box.max.x && point.z >= box.min.z && point.z <= box.max.z;
  root.traverse(node => {
    const geometry = node.geometry, material = node.isMesh && !Array.isArray(node.material) ? node.material : null;
    if (!material?.isMeshStandardMaterial || node.isInstancedMesh || node.isSkinnedMesh || !(geometry?.type === 'BoxGeometry' || geometry?.type === 'PlaneGeometry') || node.userData?.retired || !shown(node, root)) return;
    if (material.map || material.normalMap || material.transparent || material.vertexColors || (material.metalness ?? 0) > .4 || (material.emissive?.getHex() > 0 && (material.emissiveIntensity ?? 1) > 0)) return;
    const own = [...words(node.name), ...words(material.name)], near = words(node.parent && node.parent !== root ? node.parent.name : '');
    const called = own.some(word => PATH_WORDS.has(word)) || (!own.length && near.some(word => PATH_WORDS.has(word)));
    if ((!called && (own.length || near.length)) || [...own, ...near].some(word => NOT_PATH.has(word))) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const extent = geometry.boundingBox.getSize(new THREE.Vector3()), column = i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i);
    // The axis that points up is its thickness; of the other two the longer is its length.
    const thick = [0, 1, 2].reduce((best, i) => Math.abs(column(i).normalize().y) > Math.abs(column(best).normalize().y) ? i : best, 0);
    if (Math.abs(column(thick).normalize().y) < .985) return;
    const [a, b] = [0, 1, 2].filter(i => i !== thick), metres = i => extent.getComponent(i) * column(i).length();
    const long = metres(a) >= metres(b) ? a : b, wide = long === a ? b : a;
    if (metres(wide) < .4 * scale || metres(wide) > 8 * scale || metres(long) < metres(wide) * 1.5 || metres(thick) > Math.max(.2 * scale, metres(wide) * .15)) return;
    if (!called) {
      // Bare earth and sand are paths at three times their width; grey is as often a slab, so it must be a road's length.
      const hsl = material.color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace), grey = hsl.s < .14 && hsl.l > .15 && hsl.l < .8, earth = hsl.s >= .14 && hsl.h >= .03 && hsl.h <= .17;
      if (metres(wide) < .6 * scale || !(grey ? metres(wide) >= 1.5 * scale && metres(long) >= metres(wide) * 4 : earth && metres(long) >= metres(wide) * 3)) return;
      const box = new THREE.Box3().copy(geometry.boundingBox).applyMatrix4(node.matrixWorld), centre = box.getCenter(new THREE.Vector3()), run = column(long).normalize().multiplyScalar(metres(long) * .45);
      const rests = point => grounds.some(ground => over(ground, point) && box.min.y >= ground.max.y - .06 * scale && box.min.y <= ground.max.y + .12 * scale);
      if (![centre, centre.clone().add(run), centre.clone().sub(run)].every(rests) || waters.some(water => over(water, centre) && water.max.y >= box.min.y - .5 * scale)) return;
    }
    found.push({ node, axes: { long, wide, thick } });
  });
  return found;
}

/**
 * A path worn into the ground: the strip `length` by `width` (in the strip's
 * own units, `metre` metres each) as a ribbon whose edges wander and fade out
 * into the ground. `axes` say which of the strip's own directions is which,
 * `top` and `base` are its upper and lower faces along the thickness axis.
 */
export function pathRibbon({ length, width, top = 0, base = top, centre = [0, 0, 0], axes = { long: 2, wide: 0, thick: 1 }, flip = false, metre = 1, span = 2, seed = 1 } = {}) {
  const rows = Math.min(240, Math.max(2, Math.ceil(length * metre / .45))), half = width / 2, across = [-1, -.7, 0, .7, 1];
  const position = [], color = [], uv = [], index = [], at = new THREE.Vector3();
  for (let row = 0; row <= rows; row++) {
    const along = (row / rows - .5) * length, s = along * metre, end = Math.min(1, Math.min(row, rows - row) / 2);
    across.forEach((t, column) => {
      const side = Math.sign(t), rim = Math.abs(t) === 1;
      // The edge wanders by a hand or two; the line where the wear ends wanders by itself.
      const reach = half * Math.abs(t) * (1 + (groundNoise(s * (rim ? .45 : .8), side * 3.7 + column, seed) - .5) * (rim ? .34 : .22)), a = along + (groundNoise(s * .3, column * 5.1, seed + 3) - .5) * .12 / metre;
      at.set(0, 0, 0).setComponent(axes.long, a).setComponent(axes.wide, side * reach).setComponent(axes.thick, rim ? base : top);
      position.push(at.x + centre[0], at.y + centre[1], at.z + centre[2]);
      color.push(1, 1, 1, rim ? 0 : t === 0 ? 1 : end);
      uv.push(side * reach * metre / span + .5, s / span);
    });
  }
  for (let row = 0; row < rows; row++) for (let column = 0; column < across.length - 1; column++) {
    const a = row * across.length + column, b = a + 1, c = a + across.length, d = c + 1;
    if (flip) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.name = 'path'; geometry.userData = { path: true, texelFit: true };
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Wears every footpath strip under `root` into the ground: a ribbon with
 * wandering, fading edges in photographed dirt, sand or paving, and stones
 * lying along both sides. `scanned(id, options)` resolves to a bundled
 * material; `make` is a rock maker for the stones. Returns how many paths
 * were laid.
 */
export async function layPaths(root, { scanned, make, scale = 1 } = {}) {
  if (typeof scanned !== 'function') return 0;
  const found = findPathStrips(root, { scale }), made = new Map(), stones = [], world = new THREE.Vector3(), land = terrainUnder(root);
  let laid = 0;
  for (const { node, axes } of found) {
    const plain = node.material, id = pathScan(plain.color), key = `${id}:${plain.color.getHexString()}`;
    if (!made.has(key)) {
      const scan = await Promise.resolve(scanned(id, { vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })).catch(() => null);
      if (scan?.color?.isColor) {
        const peak = Math.max(plain.color.r, plain.color.g, plain.color.b, 1e-3), luma = color => color.r * .2126 + color.g * .7152 + color.b * .0722;
        scan.color.setRGB(1, 1, 1).lerp(new THREE.Color(plain.color.r / peak, plain.color.g / peak, plain.color.b / peak), .4);
        scan.color.multiplyScalar(Math.min(1.8, Math.max(.5, luma(plain.color) / ((PATH_SCANS[id] ?? .2) * Math.max(luma(scan.color), .2)))));
        scan.userData.tone = plain.color.getHex();
      }
      made.set(key, scan);
    }
    const scan = made.get(key);
    if (!scan) continue;
    const from = node.geometry, box = from.boundingBox, extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const column = i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i), up = column(axes.thick).y > 0, unit = column(axes.long).length();
    const top = up ? box.max.getComponent(axes.thick) : box.min.getComponent(axes.thick), base = up ? box.min.getComponent(axes.thick) : box.max.getComponent(axes.thick);
    world.setFromMatrixPosition(node.matrixWorld);
    const seed = Math.round(Math.abs(world.x * 7.3 + world.z * 3.1)) % 89 + 1, length = extent.getComponent(axes.long), width = extent.getComponent(axes.wide);
    // Which way round the triangles go so that the worn face looks up, whatever the strip's own axes are.
    const handed = new THREE.Vector3().crossVectors(column(axes.long), column(axes.wide)).y > 0;
    const middle = [centre.x, centre.y, centre.z]; middle[axes.thick] = 0;
    node.geometry = pathRibbon({ length, width, top, base, centre: middle, axes, flip: !handed, metre: unit / scale, seed });
    // Over land (terrain.js) a path lies on the land: worn into it along its middle, and gone into it at its edges.
    if (land) {
      const at = node.geometry.attributes.position, shade = node.geometry.attributes.color, sink = new THREE.Matrix3().setFromMatrix4(node.matrixWorld.clone().invert()), drop = new THREE.Vector3();
      let moved = false;
      for (let i = 0; i < at.count; i++) {
        world.fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld);
        const ground = land(world.x, world.z, world.y, 1.5 * scale);
        if (ground === null) continue;
        drop.set(0, ground + (shade.getW(i) > 0 ? .035 * scale : 0) - world.y, 0).applyMatrix3(sink);
        at.setXYZ(i, at.getX(i) + drop.x, at.getY(i) + drop.y, at.getZ(i) + drop.z); moved = true;
      }
      if (moved) { at.needsUpdate = true; node.geometry.computeVertexNormals(); node.geometry.computeBoundingBox(); node.geometry.computeBoundingSphere(); }
    }
    node.material = scan; node.userData.surfaceFrom = 'path'; node.castShadow = false; node.renderOrder = Math.max(node.renderOrder, 1);
    // Stones turned up by feet lie along both sides, where no one treads.
    for (let s = -length / 2, n = 0; make && s < length / 2 && stones.length < 600; n++) {
      s += (.7 + hash(n, seed, 1) * hash(n, seed, 6) * 5) * scale / unit;
      const side = hash(n, seed, 2) < .5 ? -1 : 1, size = (.07 + hash(n, seed, 3) * hash(n, seed, 7) * .3) * scale, out = width / 2 * (1 + (hash(n, seed, 4) - .2) * .25);
      const spot = new THREE.Vector3().fromArray(middle).setComponent(axes.long, centre.getComponent(axes.long) + s).setComponent(axes.wide, centre.getComponent(axes.wide) + side * out).setComponent(axes.thick, top);
      spot.applyMatrix4(node.matrixWorld);
      if (land) spot.y = land(spot.x, spot.z, spot.y, 1.5 * scale) ?? spot.y;
      stones.push({ at: spot, size, turn: hash(n, seed, 5) * Math.PI * 2, kind: n % 3 });
    }
    laid++;
  }
  if (stones.length && make) {
    root.updateWorldMatrix(true, false);
    const group = new THREE.Group(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    group.name = 'path_stones'; group.userData.cover = true;
    for (let kind = 0; kind < 3; kind++) {
      const some = stones.filter(stone => stone.kind === kind);
      if (!some.length) continue;
      const lot = new THREE.InstancedMesh(make.geometry({ size: [1, .6, .8], seed: kind + 21, detail: 1, metre: .2 * scale }), make.material(0x8d887c, { green: true }), some.length);
      some.forEach((stone, index) => lot.setMatrixAt(index, matrix.compose(stone.at.clone().setY(stone.at.y + stone.size * .1), turn.setFromAxisAngle(up, stone.turn), new THREE.Vector3(stone.size, stone.size, stone.size))));
      lot.name = 'stones'; lot.instanceMatrix.needsUpdate = true; lot.castShadow = true; lot.receiveShadow = true;
      lot.computeBoundingBox(); lot.computeBoundingSphere();
      group.add(lot);
    }
    group.applyMatrix4(root.matrixWorld.clone().invert());
    root.add(group);
  }
  return laid;
}
