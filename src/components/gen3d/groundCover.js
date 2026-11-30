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
import { seedOf, tuftGeometry, rosetteGeometry, litterGeometry, cardMaterial, grassTexture, flowerTexture, reedTexture, needleTexture, leafTexture, sways } from './foliage.js';
import { waterUniforms } from './water.js';
import { onShapedGround } from './naturalOutline.js';
import { terrainOf, terrainUnder } from './terrain.js';
import { createSurvey, surveyMesh, topAt } from './wetness.js';
import { findAtmosphere, resolveAtmosphere } from './atmosphere.js';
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

// What each ground carries, to the square metre: tufts and stones, where tufts gather and the greens they come in; then
// what else belongs there. Flowers come in drifts of one colour, ferns and fallen leaves under trees, mushrooms where it
// is damp, shells and driftwood on sand. Reeds are counted to the square metre of bank, and stand only beside water.
const COVER = {
  grass: { tufts: 2.4, gather: .3, height: .34, stones: .12, greens: [0x5d7f35, 0x6f8f3a, 0x4f7030, 0x7b9440], flowers: .32, ferns: .012, leaves: .03, twigs: .012, mushrooms: .004, reeds: 2.2 },
  forest: { tufts: 1, gather: .45, height: .3, stones: .25, greens: [0x4f6a2f, 0x5d7a36, 0x6b7d3c], flowers: .04, ferns: .26, leaves: .5, twigs: .1, mushrooms: .03, reeds: 1.6 },
  earth: { tufts: .5, gather: .56, height: .27, stones: .3, greens: [0x8a8548, 0x74793d, 0x9a8f55, 0x667a3a], flowers: .02, ferns: .012, leaves: .04, twigs: .05, reeds: 1.2 },
  sand: { tufts: .06, gather: .7, height: .3, stones: .2, greens: [0xa39a5c, 0x8f9050], shells: .1, driftwood: .012, reeds: .5 },
};
// The most of each a level carries, however wide it is.
const MOST = { flowers: 4200, ferns: 2400, reeds: 1500, leaves: 4800, twigs: 1400, mushrooms: 420, shells: 1500 };
const PLANTS = Object.freeze(['flowers', 'ferns', 'reeds', 'leaves', 'twigs', 'mushrooms', 'shells', 'driftwood']);
const PETALS = [0xfff6e2, 0xffd84a, 0xf58fb6, 0xa78bf0, 0xf2553d, 0xffffff, 0x7fb4f5];
const FRONDS = [0x4f7a34, 0x5f8a3c, 0x44692f, 0x6f8f45];
const FALLEN = [0x9a6a32, 0xb7813a, 0x7a5330, 0xc9a04a, 0x8c4f2c, 0x6f6238];
const RUSHES = [0x8a9a4e, 0x7d8a45, 0x9aa25a, 0x6f8040];
const CAPS = [0xb2452f, 0xc9a276, 0x8a5a3a, 0xe8dcc0, 0xa8713f];
const SHELLS = [0xf4ead8, 0xf0c9b8, 0xffffff, 0xe6d3b0, 0xd9b6c4];
const FLAT_TOPS = new Set(['BoxGeometry', 'CylinderGeometry', 'PlaneGeometry', 'CircleGeometry']);
const AROUND = [[1, 0], [.7, .7], [0, 1], [-.7, .7], [-1, 0], [-.7, -.7], [0, -1], [.7, -.7]];

/** What a ground of this kind grows and gathers beside its grass and stones: a list of flowers, ferns, reeds, leaves, twigs, mushrooms, shells and driftwood. Empty for ground that stays bare (snow, rock, a floor). */
export const coverFor = kind => PLANTS.filter(plant => COVER[kind]?.[plant] > 0);

/** Where a sheet of water is, seen from above: (x, z) => whether that place in the world is inside its own outline, its disc or, for anything else, its box. `box` is its box in the world. */
export function insideWater(node, box) {
  const geometry = node.geometry, level = box.max.y, point = new THREE.Vector3(), inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
  if (geometry.userData?.outline) return (x, z) => onShapedGround(geometry, point.set(x, level, z).applyMatrix4(inverse));
  const q = geometry.parameters ?? {}, round = (geometry.type === 'RingGeometry' && !(q.innerRadius > 0)) || geometry.type === 'CircleGeometry' || geometry.type === 'CylinderGeometry';
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, rx = Math.max(1e-6, (box.max.x - box.min.x) / 2), rz = Math.max(1e-6, (box.max.z - box.min.z) / 2);
  if (round) return (x, z) => ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1;
  // A sheet laid at an angle (a river running across the level) is as wide as it was drawn, not as its box.
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const own = geometry.boundingBox, extent = own.getSize(new THREE.Vector3()), thin = extent.x <= extent.y && extent.x <= extent.z ? 0 : extent.y <= extent.z ? 1 : 2, [a, b] = [0, 1, 2].filter(axis => axis !== thin);
  const slack = 1e-6 * Math.max(extent.x, extent.y, extent.z);
  return (x, z) => {
    if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z) return false;
    point.set(x, level, z).applyMatrix4(inverse);
    return point.getComponent(a) >= own.min.getComponent(a) - slack && point.getComponent(a) <= own.max.getComponent(a) + slack && point.getComponent(b) >= own.min.getComponent(b) - slack && point.getComponent(b) <= own.max.getComponent(b) + slack;
  };
}

// Everything under `root` that ground can be judged against: the slabs of natural ground themselves, and all that
// stands, lies or floats there. `kinds` says which grounds are wanted.
function gather(root, kinds) {
  root.updateWorldMatrix(true, true);
  const grounds = [], others = [], copies = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    if (kinds(node.userData?.groundFrom) && (FLAT_TOPS.has(node.geometry.type) || node.geometry.userData?.outline) && !node.isInstancedMesh) grounds.push(node);
    else if (!node.isInstancedMesh && node.name !== 'water_horizon') others.push({ node, box: worldBox(node), sea: !!node.getObjectByName?.('water_horizon') });
    else if (node.isInstancedMesh) copies.push(node);
  });
  return { grounds, others, copies };
}

// One slab of ground as somewhere to put things: how high its top is at each place, which of it is open, where its
// banks are. Null for ground too steep to stand on.
function laidOut(ground, others, { entry = null, scale = 1 } = {}) {
  const point = new THREE.Vector3(), inverse = new THREE.Matrix4();
  const box = worldBox(ground), size = box.getSize(new THREE.Vector3()), top = box.max.y;
  const q = ground.geometry.parameters ?? {}, local = ground.geometry.boundingBox, round = ground.geometry.type === 'CylinderGeometry' ? q.radiusTop ?? 0 : ground.geometry.type === 'CircleGeometry' ? q.radius ?? 0 : 0;
  inverse.copy(ground.matrixWorld).invert();
  // The top of the ground is a plane, level or not: a lawn laid down a hillside grows its grass on the hillside, not in
  // the air at the height of its highest corner. Ground steeper than a scree grows none.
  const shape = ground.geometry.userData?.outline, lies = shape ? 3 - shape.axes[0] - shape.axes[1] : ground.geometry.type === 'PlaneGeometry' || ground.geometry.type === 'CircleGeometry' ? 2 : 1;
  const facing = new THREE.Vector3().setComponent(lies, 1).transformDirection(ground.matrixWorld), sign = facing.y < 0 ? -1 : 1;
  if (Math.abs(facing.y) < .6) return null;
  const anchor = local.getCenter(new THREE.Vector3()).setComponent(lies, sign > 0 ? local.max.getComponent(lies) : local.min.getComponent(lies)).applyMatrix4(ground.matrixWorld);
  // Ground that was made into land (terrain.js) is covered where the land is: on its knolls and down in its hollows.
  const land = terrainOf(ground), level = !land && Math.abs(facing.y) > .9998, plane = (x, z) => (level ? top : anchor.y - (facing.x * (x - anchor.x) + facing.z * (z - anchor.z)) / facing.y);
  if (land) anchor.y = land.level(anchor.x, anchor.z);
  const heightAt = land ? (x, z) => land.height(x, z) ?? plane(x, z) : plane;
  // Where something else touches the ground, cell by cell: `taken` by anything at all, `built` by all but water.
  const cell = .5 * scale, columns = Math.max(1, Math.ceil(size.x / cell)), rows = Math.max(1, Math.ceil(size.z / cell)), taken = new Uint8Array(columns * rows), built = new Uint8Array(columns * rows), waters = [], seas = [];
  for (const { node, box: other, sea } of others) {
    // A sea lies over the whole level and takes none of it; what it covers is told apart place by place, below.
    if (sea && waterUniforms(node.material)) seas.push({ level: other.max.y, inside: insideWater(node, other) });
    if (node === ground || sea || other.max.y < (level ? top : box.min.y) - .05 * scale || other.min.y > top + .6 * scale || other.max.x < box.min.x || other.min.x > box.max.x || other.max.z < box.min.z || other.min.z > box.max.z) continue;
    // A slab as broad as the ground itself is another layer of it, not something standing on it.
    const wet = !!waterUniforms(node.material);
    if (!wet && other.max.x - other.min.x >= size.x * .9 && other.max.z - other.min.z >= size.z * .9) continue;
    if (wet) waters.push({ node, box: other, inside: insideWater(node, other) });
    const pad = .3 * scale, c0 = Math.max(0, Math.floor((other.min.x - pad - box.min.x) / cell)), c1 = Math.min(columns - 1, Math.floor((other.max.x + pad - box.min.x) / cell));
    const r0 = Math.max(0, Math.floor((other.min.z - pad - box.min.z) / cell)), r1 = Math.min(rows - 1, Math.floor((other.max.z + pad - box.min.z) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { taken[r * columns + c] = 1; if (!wet) built[r * columns + c] = 1; }
  }
  const cellOf = (x, z) => Math.min(rows - 1, Math.max(0, Math.floor((z - box.min.z) / cell))) * columns + Math.min(columns - 1, Math.max(0, Math.floor((x - box.min.x) / cell)));
  // On the ground itself: within its edge, its disc or its outline, and not where the player starts.
  const within = (x, z) => {
    if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z) return false;
    if (entry && Math.hypot(x - entry.x, z - entry.z) < 1.6 * scale) return false;
    point.set(x, heightAt(x, z), z).applyMatrix4(inverse);
    const edge = .25 * scale / Math.max(1e-6, ground.matrixWorld.getMaxScaleOnAxis());
    if (round > 0) return Math.hypot(point.x, ground.geometry.type === 'CircleGeometry' ? point.y : point.z) <= round - edge;
    // Ground with an outline of its own grows nothing beyond it.
    if (ground.geometry.userData?.outline) return onShapedGround(ground.geometry, point);
    return point.x >= local.min.x + edge && point.x <= local.max.x - edge && (ground.geometry.type === 'PlaneGeometry' ? point.y >= local.min.y + edge && point.y <= local.max.y - edge : point.z >= local.min.z + edge && point.z <= local.max.z - edge);
  };
  // Under a sea: where the land has gone down below its surface. Nothing that grows on land grows there.
  const drowned = (x, z) => seas.some(({ level: sea, inside }) => heightAt(x, z) < sea + .04 * scale && inside(x, z));
  const open = (x, z) => !taken[cellOf(x, z)] && within(x, z) && !(seas.length && drowned(x, z));
  // A bank: dry ground with water lying no further than `band` from it. Nothing built stands there.
  const bank = (x, z, band) => !built[cellOf(x, z)] && waters.some(({ box: wet, inside }) => x > wet.min.x - band && x < wet.max.x + band && z > wet.min.z - band && z < wet.max.z + band
    && !inside(x, z) && AROUND.some(([dx, dz]) => inside(x + dx * band, z + dz * band) || inside(x + dx * band * .5, z + dz * band * .5))) && within(x, z);
  const area = size.x * size.z / (scale * scale), salt = Math.round(box.min.x * 7 + box.min.z * 13), lush = (x, z) => groundNoise(x / (9 * scale), z / (9 * scale), salt) * .72 + groundNoise(x / (2.7 * scale) + 31, z / (2.7 * scale) - 17, salt) * .28;
  // Which way the ground faces at a place, for what lies flat on it.
  const slope = (x, z, into) => { const d = .3 * scale; return into.set(heightAt(x - d, z) - heightAt(x + d, z), 2 * d, heightAt(x, z - d) - heightAt(x, z + d)).normalize(); };
  return { ground, kind: ground.userData.groundFrom, box, size, top, heightAt, open, within, bank, slope, waters, area, salt, lush, cell, columns, rows, taken, built, cellOf };
}

/**
 * The natural ground under `root` as places to stand: for each slab of grass,
 * forest floor, earth, sand or snow, { kind, box, area, heightAt(x, z),
 * open(x, z), bank(x, z, band), waters }, with `open` false wherever
 * something stands or lies, off the slab's own edge and where the player
 * starts. `trunks` also keeps what was planted in numbers (trees, boulders)
 * out of the way, which grass does not mind and an animal does.
 */
export function surveyGround(root, { scale = 1, trunks = false } = {}) {
  const { grounds, others, copies } = gather(root, kind => kind === 'snow' || !!COVER[kind]), entry = root.userData?.entry, found = [];
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  for (const ground of grounds) {
    const laid = laidOut(ground, others, { entry, scale });
    if (!laid) continue;
    if (trunks) for (const lot of copies) {
      // What grows on the ground or lies scattered over it is walked through; a trunk or a boulder is walked round.
      let cover = false; for (let up = lot; up && up !== root; up = up.parent) if (up.userData?.cover) cover = true;
      if (cover || lot.count > 6000) continue;
      const size = lot.geometry.boundingBox ?? (lot.geometry.computeBoundingBox(), lot.geometry.boundingBox), girth = Math.min(size.max.x - size.min.x, size.max.z - size.min.z);
      for (let i = 0; i < lot.count; i++) {
        lot.getMatrixAt(i, matrix); at.setFromMatrixPosition(matrix).applyMatrix4(lot.matrixWorld);
        if (at.x < laid.box.min.x || at.x > laid.box.max.x || at.z < laid.box.min.z || at.z > laid.box.max.z || Math.abs(at.y - laid.heightAt(at.x, at.z)) > 3 * scale) continue;
        // A crown is wide and its trunk is not: a tree keeps a pace clear, a rock what it covers.
        const reach = Math.min(1.5 * scale, Math.max(.5 * scale, girth * matrix.getMaxScaleOnAxis() * (/^trees?_|trunk|crown/.test(lot.name) ? .12 : .5))), span = Math.ceil(reach / laid.cell);
        const c = Math.floor((at.x - laid.box.min.x) / laid.cell), r = Math.floor((at.z - laid.box.min.z) / laid.cell);
        for (let dr = -span; dr <= span; dr++) for (let dc = -span; dc <= span; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < laid.rows && cc >= 0 && cc < laid.columns) laid.taken[rr * laid.columns + cc] = 1; }
      }
    }
    found.push(laid);
  }
  return found;
}

const lying = (() => { const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), lean = new THREE.Quaternion(), spin = new THREE.Quaternion(); return (laid, x, z, turn, into) => into.copy(lean.setFromUnitVectors(up, laid.slope(x, z, normal))).multiply(spin.setFromAxisAngle(up, turn)); })();

// A fallen twig: a stick with one fork, a hand long, lying along x.
function twigGeometry(metre) {
  const stick = new THREE.CylinderGeometry(.011 * metre, .017 * metre, .46 * metre, 5, 1).rotateZ(Math.PI / 2), fork = new THREE.CylinderGeometry(.007 * metre, .011 * metre, .2 * metre, 4, 1).rotateZ(Math.PI / 2).rotateY(.7).translate(.1 * metre, 0, -.07 * metre);
  const position = [], normal = [], uv = [];
  for (const part of [stick, fork]) { const flat = part.toNonIndexed(); position.push(...flat.attributes.position.array); normal.push(...flat.attributes.normal.array); uv.push(...flat.attributes.uv.array); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

// A mushroom: a stem and a domed cap, turned on a lathe.
const mushroomGeometry = metre => new THREE.LatheGeometry([[0, 0], [.014, 0], [.011, .05], [.012, .058], [.05, .056], [.046, .074], [.03, .09], [.012, .098], [0, .1]].map(([r, y]) => new THREE.Vector2(r * metre, y * metre)), 9);
// A shell: a ribbed fan lying on its flat side.
const shellGeometry = metre => { const fan = new THREE.SphereGeometry(.05 * metre, 9, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .42, .82); fan.computeVertexNormals(); return fan; };

/**
 * Grows and scatters what belongs on the level ground under `root`: every
 * flat-topped slab that was given photographed grass, earth, forest floor or
 * sand (`userData.groundFrom`). Tufts of grass and stones first; then, by
 * what the ground is (coverFor), drifts of wild flowers, ferns, fallen leaves
 * and twigs, mushrooms, shells and driftwood, and reeds along the bank of any
 * water that lies on it. Nothing is put where something stands or lies on
 * the ground (a path, a pond, a wall, a post) or where the player starts.
 * `make` is a rock maker (rocks.js); `scale` the size of a metre; `seed` the
 * scene's own, so two scenes laid out alike are not planted alike.
 * `density` is how thick all of it is scattered (1 as tuned), for the
 * performance setting the scene is built under (renderQuality.GEOMETRY).
 * Returns how many of each were placed: { tufts, stones, flowers, ferns,
 * reeds, leaves, twigs, mushrooms, shells }.
 */
export function scatterCover(root, { make, scale = 1, limit = 12000, seed = 0, density = 1 } = {}) {
  const thick = Math.min(3, Math.max(.1, Number(density) || 1));
  const { grounds, others } = gather(root, kind => !!COVER[kind]);
  const total = { tufts: 0, stones: 0, flowers: 0, ferns: 0, reeds: 0, leaves: 0, twigs: 0, mushrooms: 0, shells: 0 };
  if (!grounds.length) return total;
  const group = new THREE.Group(), entry = root.userData?.entry;
  group.name = 'ground_cover'; group.userData.cover = true; group.userData.generatedBy = 'cover';
  const point = new THREE.Vector3(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tone = new THREE.Color(), size3 = new THREE.Vector3();
  // What is gathered over the whole level and drawn once for each kind, however many grounds it has.
  const grown = { flowers: [], ferns: [], reeds: [], leaves: [], twigs: [], mushrooms: [], shells: [] };
  const pick = (list, value) => list[Math.floor(value * list.length) % list.length];
  for (const ground of grounds) {
    varyGround(ground.material);
    const laid = laidOut(ground, others, { entry, scale });
    if (!laid) continue;
    const cover = COVER[laid.kind], { box, size, heightAt, open, area, salt, lush } = laid;
    const tufts = [], stones = [];
    for (let i = 0, wanted = Math.min(Math.round(limit * thick), Math.round(area * cover.tufts * thick)); i < wanted; i++) {
      const x = box.min.x + hash(i, 1, salt) * size.x, z = box.min.z + hash(i, 2, salt) * size.z, growth = lush(x, z);
      if (growth >= cover.gather && open(x, z)) tufts.push({ x, z, s: (.7 + hash(i, 3, salt) * .8) * (.75 + growth * .5), r: hash(i, 4, salt) * Math.PI, c: cover.greens[Math.floor(hash(i, 5, salt) * cover.greens.length) % cover.greens.length], v: .8 + hash(i, 6, salt) * .4 });
    }
    for (let i = 0, wanted = Math.min(Math.round(1400 * thick), Math.round(area * cover.stones * thick)); make && i < wanted; i++) {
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

    // What else belongs on this ground. Each is thrown at random over the slab and kept where it would grow or come to rest.
    const mixed = salt + (seedOf(seed) % 9973) * 3, drift = (x, z, span, s) => groundNoise(x / (span * scale), z / (span * scale), mixed + s);
    const throwOver = (kind, per, channel, keep) => {
      const list = grown[kind], most = Math.round(MOST[kind] * thick);
      for (let i = 0, wanted = Math.min(most, Math.round(area * (per ?? 0) * thick)); i < wanted && list.length < most; i++) {
        const x = box.min.x + hash(i, channel, mixed) * size.x, z = box.min.z + hash(i, channel + 1, mixed) * size.z, item = keep(x, z, i);
        if (item && open(x, z)) list.push({ laid, x, z, y: heightAt(x, z), ...item });
      }
    };
    // Flowers come in drifts, each drift mostly one colour, where the grass is thick enough to hold them.
    throwOver('flowers', cover.flowers && cover.flowers * 2.6, 21, (x, z, i) => drift(x, z, 6, 41) > .56 && lush(x, z) >= cover.gather * .8
      ? { s: .7 + hash(i, 23, mixed) * .7, r: hash(i, 24, mixed) * Math.PI, c: hash(i, 25, mixed) < .72 ? pick(PETALS, drift(x, z, 13, 53)) : pick(PETALS, hash(i, 26, mixed)), v: .85 + hash(i, 27, mixed) * .25 } : null);
    // Ferns keep to the damp, shaded half of the ground.
    throwOver('ferns', cover.ferns && cover.ferns * 2, 31, (x, z, i) => drift(x, z, 7, 61) > .5 ? { s: .7 + hash(i, 33, mixed) * .9, r: hash(i, 34, mixed) * Math.PI * 2, c: pick(FRONDS, hash(i, 35, mixed)), v: .8 + hash(i, 36, mixed) * .35 } : null);
    throwOver('leaves', cover.leaves, 41, (x, z, i) => ({ s: .6 + hash(i, 43, mixed) * .9, r: hash(i, 44, mixed) * Math.PI * 2, c: pick(FALLEN, hash(i, 45, mixed)), v: .75 + hash(i, 46, mixed) * .4 }));
    throwOver('twigs', cover.twigs, 51, (x, z, i) => ({ s: .6 + hash(i, 53, mixed) * 1.1, r: hash(i, 54, mixed) * Math.PI * 2, c: 0x6a4d33, v: .7 + hash(i, 55, mixed) * .5 }));
    // Driftwood is a branch the sea brought in: long, bleached, and lying anywhere on the sand.
    throwOver('twigs', cover.driftwood, 57, (x, z, i) => ({ s: 2.4 + hash(i, 58, mixed) * 3.2, r: hash(i, 59, mixed) * Math.PI * 2, c: 0xb9ad9a, v: .85 + hash(i, 60, mixed) * .3 }));
    throwOver('mushrooms', cover.mushrooms && cover.mushrooms * 3, 63, (x, z, i) => drift(x, z, 5, 71) > .66 ? { s: .7 + hash(i, 65, mixed) * 1.3, r: hash(i, 66, mixed) * Math.PI * 2, c: pick(CAPS, drift(x, z, 9, 73)), v: .85 + hash(i, 67, mixed) * .3 } : null);
    throwOver('shells', cover.shells, 75, (x, z, i) => ({ s: .6 + hash(i, 77, mixed) * .9, r: hash(i, 78, mixed) * Math.PI * 2, c: pick(SHELLS, hash(i, 79, mixed)), v: .9 + hash(i, 80, mixed) * .2 }));
    // Reeds stand on the bank of whatever water lies on this ground, thickest at the water's edge.
    if (cover.reeds && laid.waters.length) {
      const band = 1.3 * scale, share = cover.reeds * laid.cell * laid.cell / (scale * scale) * thick;
      for (let r = 0; r < laid.rows && grown.reeds.length < MOST.reeds * thick; r++) for (let c = 0; c < laid.columns; c++) {
        if (hash(c, r, mixed + 81) >= share) continue;
        const x = box.min.x + (c + hash(c, r, mixed + 82)) * laid.cell, z = box.min.z + (r + hash(c, r, mixed + 83)) * laid.cell;
        if (laid.bank(x, z, band)) grown.reeds.push({ laid, x, z, y: heightAt(x, z), s: .65 + hash(c, r, mixed + 84) * .65, r: hash(c, r, mixed + 85) * Math.PI, c: pick(RUSHES, hash(c, r, mixed + 86)), v: .85 + hash(c, r, mixed + 87) * .3 });
      }
    }
  }

  // One draw for each kind, over every ground of the level.
  const stand = (name, list, geometry, material, { sink = .02, shaded = true, cards = true, lie = false, shadow = false } = {}) => {
    if (!list.length) return;
    const lot = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((item, index) => {
      if (lie) lying(item.laid, item.x, item.z, item.r, turn); else turn.setFromAxisAngle(up, item.r);
      lot.setMatrixAt(index, matrix.compose(point.set(item.x, item.y - sink * scale, item.z), turn, size3.set(item.s, item.s, item.s)));
      lot.setColorAt(index, tone.set(item.c).multiplyScalar(item.v));
    });
    lot.name = name; lot.instanceMatrix.needsUpdate = true; lot.instanceColor.needsUpdate = true;
    lot.computeBoundingBox(); lot.computeBoundingSphere();
    if (cards) { sways(lot, null, { shaded }); lot.castShadow = false; lot.userData.castShadow = false; } else { lot.castShadow = shadow; lot.receiveShadow = true; lot.userData.castShadow = shadow; }
    group.add(lot); total[name] = list.length;
  };
  stand('flowers', grown.flowers, tuftGeometry(.42 * scale, .34 * scale), cardMaterial(flowerTexture(), { wind: .07 }).material);
  stand('ferns', grown.ferns, rosetteGeometry({ fronds: 6, length: .52 * scale, width: .2 * scale, lift: .55 }), cardMaterial(needleTexture(7, 256, { every: .05, reach: [.42, .36], lift: [.05, .12], width: .021 }), { wind: .04 }).material);
  stand('reeds', grown.reeds, tuftGeometry(.5 * scale, 1.45 * scale), cardMaterial(reedTexture(), { wind: .13 }).material, { sink: .04 });
  if (grown.leaves.length) {
    // Leaves that have fallen lie still, a finger above the ground they fell on.
    const fallen = new THREE.MeshStandardMaterial({ map: leafTexture(5), alphaTest: .35, side: THREE.DoubleSide, vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: .3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    stand('leaves', grown.leaves, litterGeometry(.6 * scale), fallen, { sink: -.02, lie: true });
  }
  const solid = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .92, metalness: 0 });
  stand('twigs', grown.twigs, twigGeometry(scale), solid(), { sink: -.012, cards: false, lie: true, shadow: true });
  stand('mushrooms', grown.mushrooms, mushroomGeometry(scale), solid(), { sink: .004, cards: false });
  stand('shells', grown.shells, shellGeometry(scale), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .55, metalness: 0, flatShading: true }), { sink: .006, cards: false, lie: true });
  // Placed in the world, then handed to the scene in its own coordinates.
  if (group.children.length) { group.applyMatrix4(root.matrixWorld.clone().invert()); root.add(group); }
  return total;
}

// ── Growth keeps to the land ─────────────────────────────────────────────────

// What grows from the ground, and which of it is a tree. A rock lies where it fell.
const GROWN = new Set(['tree', 'trees', 'trunk', 'trunks', 'crown', 'crowns', 'foliage', 'bush', 'bushes', 'shrub', 'shrubs', 'hedge', 'hedges', 'plant', 'plants', 'flower', 'flowers', 'fern', 'ferns', 'grass', 'mushroom', 'mushrooms', 'cactus', 'cacti', 'palm', 'palms', 'pine', 'pines', 'fir', 'firs', 'oak', 'oaks', 'birch', 'sapling', 'saplings', 'bamboo']);
const TREES = new Set(['tree', 'trees', 'trunk', 'trunks', 'crown', 'crowns', 'palm', 'palms', 'pine', 'pines', 'fir', 'firs', 'oak', 'oaks', 'birch', 'sapling', 'saplings', 'bamboo']);
const MANY = new Set(['trees', 'trunks', 'crowns', 'bushes', 'shrubs', 'hedges', 'plants', 'flowers', 'ferns', 'mushrooms', 'cacti', 'palms', 'pines', 'firs', 'oaks', 'saplings', 'forest', 'grove', 'wood', 'woods', 'garden', 'vegetation']);
// What lives in the water, and so stays in it: a water lily, a lotus, algae, kelp, reeds at the edge. Told by any
// word of its name or by a part of one, since "waterlilies" and "seagrass" are written as one word as often as two.
const AQUATIC = new Set(['lily', 'lilies', 'lilypad', 'lilypads', 'lotus', 'lotuses', 'kelp', 'algae', 'alga', 'coral', 'corals', 'anemone', 'anemones', 'mangrove', 'mangroves', 'reed', 'reeds', 'rush', 'rushes', 'bulrush', 'bulrushes', 'cattail', 'cattails', 'papyrus']);
// And what a plant is called when it was meant for the water: a swamp tree, marsh grass, floating plants.
const OF_WATER = new Set(['aquatic', 'underwater', 'submerged', 'marsh', 'swamp', 'bog', 'floating', 'water', 'pond', 'sea', 'ocean', 'river', 'lake']);
const AQUATIC_PART = /water(lil|plant|weed|grass|fern|hyacinth|lettuce|cress|moss)|lil(y|ies)pad|seaweed|seagrass|eelgrass|duckweed|pondweed|nenuphar|nymphea|posidonia/;
// A plant someone put in a pot stands where the pot was put; a power plant is no plant.
const NOT_GROWN = new Set(['pot', 'pots', 'potted', 'planter', 'planters', 'vase', 'basket', 'bonsai', 'box', 'power', 'nuclear', 'factory', 'house', 'stump', 'stumps', 'log', 'logs']);
// What is built, and what is driven: no tree stands on it or in it.
const BUILT = new Set(['roof', 'roofs', 'house', 'houses', 'home', 'hut', 'cabin', 'cottage', 'building', 'buildings', 'tower', 'church', 'chapel', 'barn', 'shed', 'shop', 'store', 'garage', 'inn', 'tavern', 'car', 'cars', 'truck', 'bus', 'van', 'vehicle', 'boat', 'ship']);
// What is laid on the ground to be walked or driven along: where it crosses natural ground, the tree stands beside it.
const LAID = new Set(['road', 'roads', 'street', 'streets', 'highway', 'path', 'paths', 'pathway', 'footpath', 'walkway', 'trail', 'track', 'lane', 'driveway', 'bridge', 'pier', 'dock', 'jetty', 'boardwalk']);

/**
 * Growth keeps to the land. A model scatters its trees and bushes over a
 * level by chance, and some of them land in the lake, in the middle of the
 * road or inside a house. Every plant under `root`, drawn as copies or one by
 * one, is judged where it is rooted, and taken out when
 *   - water lies over the ground there, unless it lives in water: a water
 *     lily, a lotus, algae, kelp, seaweed, reeds and rushes, a mangrove;
 *   - it is a tree that would have to grow through what is built over it: a
 *     roof, a floor above, a bridge deck;
 *   - it is a tree rooted on or in something built (a house, its roof, a
 *     car) or on a road or a path that crosses natural ground.
 * A copy keeps its place in its list and is drawn as nothing, so whatever
 * names a tree by its number still names the same tree; a plant built one
 * by one is hidden. A potted plant, and anything the engine put there
 * itself, is left alone. `scale` is the size of a metre.
 * Returns how many were taken out for each reason: { water, roof, built }.
 */
export function keepGrowthOnLand(root, { scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const done = { water: 0, roof: 0, built: 0 }, metre = scale;
  const said = node => { const all = []; for (let at = node; at && at !== root; at = at.parent) all.push(...words(at.name)); return all; };
  const kept = node => { for (let at = node; at && at !== root; at = at.parent) if (at.userData?.cover || at.userData?.engineBuilt || at.userData?.asAuthored || at.userData?.world) return true; return false; };
  const copies = [], singles = [], waters = [], solids = [], grounds = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.name === 'water_horizon' || !shown(node, root)) return;
    const material = Array.isArray(node.material) ? node.material[0] : node.material;
    if (waterUniforms(material)) { if (!node.userData?.isWaterfall) waters.push(node); return; }
    if (node.userData?.isWaterfall || node.userData?.excludeFromBBox || node.isSkinnedMesh) return;
    const names = said(node), grown = names.some(word => GROWN.has(word) || AQUATIC.has(word) || AQUATIC_PART.test(word)) && !names.some(word => NOT_GROWN.has(word) || BUILT.has(word));
    if (grown && !kept(node)) { (node.isInstancedMesh ? copies : singles).push({ node, names, tree: names.some(word => TREES.has(word)), wet: names.some(word => AQUATIC.has(word) || OF_WATER.has(word) || AQUATIC_PART.test(word)) || AQUATIC_PART.test(names.join('')) }); return; }
    // Everything else that is solid and is not the land itself: what a tree may stand under, on or in.
    if (node.userData?.groundFrom && !node.isInstancedMesh) grounds.push(worldBox(node));
    if (grown || node.isInstancedMesh || node.userData?.groundFrom || node.userData?.cover || !material || material.visible === false || material.depthWrite === false || (material.transparent && (material.opacity ?? 1) < .35)) return;
    solids.push({ node, names });
  });
  if (!copies.length && !singles.length) return done;

  // Water, each sheet by its own outline and its own level.
  const land = terrainUnder(root), point = new THREE.Vector3();
  const wet = waters.map(node => {
    const box = worldBox(node);
    return { box, level: box.max.y, inside: insideWater(node, box), sea: !!node.getObjectByName('water_horizon') };
  });
  // A sea covers what has gone down under it. Inside the outline of a pond, a lake or a river nothing stands that does not stand clear of the water.
  const inWater = (x, y, z) => wet.some(({ box, level, inside, sea }) => {
    if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z || !inside(x, z)) return false;
    const ground = land?.(x, z, y, 3 * metre) ?? y;
    return sea ? ground < level - .02 * metre : ground <= level + .12 * metre;
  });

  // What is built, seen from above, for a tree to be measured against. Made only if there is a tree to measure.
  let survey = null;
  const builtOver = () => {
    if (survey !== null) return survey;
    const all = new THREE.Box3();
    for (const { node } of solids) all.union(worldBox(node));
    if (all.isEmpty()) return (survey = false);
    survey = createSurvey([all.min.x, all.min.z], [all.max.x - all.min.x, all.max.z - all.min.z], { cells: 640, finest: .2 * metre });
    for (const { node } of solids) surveyMesh(survey, node);
    return survey;
  };
  // Through a roof: what is built stands over the whole of the root, well above it, and lower than the tree is tall.
  const throughRoof = (x, y, z, tall) => {
    const seen = builtOver();
    if (!seen) return false;
    const reach = Math.max(.6 * metre, seen.step * 1.5);
    let lowest = Infinity;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const top = topAt(seen, x + dx * reach, z + dz * reach);
      if (top === null || top < y + 1.5 * metre) return false;
      lowest = Math.min(lowest, top);
    }
    return lowest <= y + tall - .3 * metre;
  };
  // On or in something built: within what it was drawn as, turned as it is turned.
  const frames = solids.filter(({ names }) => names.some(word => BUILT.has(word) || LAID.has(word))).map(({ node, names }) => {
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    return { box: worldBox(node), own: node.geometry.boundingBox, inverse: new THREE.Matrix4().copy(node.matrixWorld).invert(), laid: !names.some(word => BUILT.has(word)) };
  });
  const onBuilt = (x, y, z) => frames.some(({ box, own, inverse, laid }) => {
    if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z || y < box.min.y - .3 * metre || y > box.max.y + .4 * metre) return false;
    point.set(x, Math.min(box.max.y, Math.max(box.min.y, y)), z).applyMatrix4(inverse);
    if (!own.containsPoint(point)) return false;
    // A road is no place for a tree where there is ground beside it to stand on; a street of a town has its trees.
    if (laid) return grounds.some(ground => x >= ground.min.x && x <= ground.max.x && z >= ground.min.z && z <= ground.max.z && y >= ground.min.y - .5 * metre && y <= ground.max.y + 1.5 * metre);
    return true;
  });
  const judged = (x, y, z, tall, { tree, wet: aquatic }) => (!aquatic && inWater(x, y, z) ? 'water' : tree && throughRoof(x, y, z, tall) ? 'roof' : tree && onBuilt(x, y, z) ? 'built' : null);

  // Copies. A trunk and its crown are two lists of one stand: what is decided for one is decided for both.
  const matrix = new THREE.Matrix4(), place = new THREE.Vector3(), stands = new Map();
  for (const copy of copies) {
    if (copy.node.count > 20000) continue;
    const key = `${copy.node.parent?.uuid}:${copy.node.count}`;
    (stands.get(key) ?? stands.set(key, []).get(key)).push(copy);
  }
  for (const stand of stands.values()) {
    const count = stand[0].node.count, verdict = new Array(count).fill(null);
    const roots = stand.map(({ node }) => {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const top = node.geometry.boundingBox.max.y, at = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        node.getMatrixAt(i, matrix); matrix.premultiply(node.matrixWorld); place.setFromMatrixPosition(matrix);
        at.set([place.x, place.y, place.z, Math.max(0, top) * Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6])], i * 4);
      }
      return at;
    });
    // Lists rooted at the same places are one stand; the planter hangs several stands of the same number side by side.
    const sets = [];
    roots.forEach((at, index) => {
      const same = sets.find(set => { const first = roots[set[0]]; for (let i = 0; i < count; i++) if (Math.hypot(at[i * 4] - first[i * 4], at[i * 4 + 2] - first[i * 4 + 2]) > .5 * metre) return false; return true; });
      if (same) same.push(index); else sets.push([index]);
    });
    for (const set of sets) {
      for (let i = 0; i < count; i++) {
        // Rooted where the lowest of its parts is hung; as tall as the highest of them reaches.
        let x = 0, y = Infinity, z = 0, top = -Infinity;
        for (const index of set) { const at = roots[index]; if (at[i * 4 + 1] < y) { x = at[i * 4]; y = at[i * 4 + 1]; z = at[i * 4 + 2]; } top = Math.max(top, at[i * 4 + 1] + at[i * 4 + 3]); }
        if (top - y <= 1e-6 * metre) continue;
        verdict[i] = judged(x, land?.(x, z, y, 40 * metre) ?? y, z, top - y, { tree: set.some(index => stand[index].tree), wet: set.some(index => stand[index].wet) });
      }
      for (const index of set) {
        const { node } = stand[index];
        let changed = false;
        for (let i = 0; i < count; i++) {
          if (!verdict[i]) continue;
          node.getMatrixAt(i, matrix);
          for (const e of [0, 1, 2, 4, 5, 6, 8, 9, 10]) matrix.elements[e] = 0;
          node.setMatrixAt(i, matrix); changed = true;
        }
        if (changed) { node.instanceMatrix.needsUpdate = true; node.computeBoundingBox(); node.computeBoundingSphere(); }
      }
      for (let i = 0; i < count; i++) if (verdict[i]) { done[verdict[i]]++; verdict[i] = null; }
    }
  }

  // Plants built one by one. A tree is the group its parts were put in, as long as that group is one tree and not the wood.
  const plants = new Map();
  for (const single of singles) {
    let unit = single.node;
    for (let up = unit.parent; up && up !== root; up = up.parent) {
      const named = words(up.name);
      // "trees" is the wood; so is anything far wider than it is tall.
      if (!named.some(word => GROWN.has(word)) || named.some(word => MANY.has(word))) break;
      const wider = new THREE.Box3().setFromObject(up);
      if (Math.hypot(wider.max.x - wider.min.x, wider.max.z - wider.min.z) > (wider.max.y - wider.min.y) * 1.6 + 2 * metre) break;
      unit = up;
    }
    const plant = plants.get(unit) ?? plants.set(unit, { parts: [], tree: false, wet: false }).get(unit);
    plant.parts.push(single.node); plant.tree ||= single.tree; plant.wet ||= single.wet;
  }
  for (const [unit, plant] of plants) {
    const all = new THREE.Box3(); let foot = null;
    for (const part of plant.parts) { const box = worldBox(part); all.union(box); if (!foot || box.min.y < foot.min.y - 1e-4 * metre) foot = box; }
    // A hedge down the side of a garden is not one plant with one root.
    if (Math.max(all.max.x - all.min.x, all.max.z - all.min.z) > 14 * metre) continue;
    const x = (foot.min.x + foot.max.x) / 2, z = (foot.min.z + foot.max.z) / 2, y = all.min.y;
    const why = judged(x, land?.(x, z, y, 3 * metre) ?? y, z, all.max.y - all.min.y, plant);
    if (!why) continue;
    unit.visible = false; unit.userData.offLand = why; done[why]++;
  }
  return done;
}

// ── Dust in the air ──────────────────────────────────────────────────────────

/**
 * What hangs in the air over ground of these kinds ([kind, …] or
 * [{ kind, area }, …]): 'snow' over snow, 'pollen' where most of it grows,
 * 'dust' over bare earth and sand, null where there is no natural ground, in
 * an interior, or where there is no air to carry anything.
 */
export function moteKind(grounds = [], atmosphere = null) {
  if (atmosphere?.interior || atmosphere?.air === 0) return null;
  const share = { snow: 0, green: 0, bare: 0 };
  for (const ground of grounds) {
    const kind = ground?.kind ?? ground, area = Number.isFinite(ground?.area) ? ground.area : 1;
    if (kind === 'snow') share.snow += area; else if (kind === 'grass' || kind === 'forest') share.green += area; else if (kind === 'earth' || kind === 'sand') share.bare += area;
  }
  if (!(share.snow + share.green + share.bare > 0)) return null;
  return share.snow >= share.green && share.snow >= share.bare ? 'snow' : share.green >= share.bare ? 'pollen' : 'dust';
}

const MOTES = {
  pollen: { color: 0xfffbd6, size: .05, opacity: .72, fall: 0, wander: .35, wind: .12 },
  dust: { color: 0xf3e2c2, size: .045, opacity: .6, fall: 0, wander: .3, wind: .2 },
  snow: { color: 0xffffff, size: .07, opacity: .85, fall: .45, wander: .45, wind: .25 },
};

function moteTexture(size = 32) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fall = Math.max(0, 1 - Math.hypot((x + .5) / size - .5, (y + .5) / size - .5) * 2);
    data.set([255, 255, 255, 255 * fall * fall], (y * size + x) * 4);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace; texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

/**
 * Motes in the air over the natural ground under `root`: pollen over grass,
 * dust over bare earth and sand, a fine snow over snow (moteKind). There are
 * `count` of them, kept in a volume round whoever is looking and never
 * anywhere but over the ground, so a wide level costs what a small one does.
 * They are plain `Points`: the GLSL renderer draws them itself, and the node
 * renderer through their stand-in (pointSprites.js).
 * Returns { points, kind, update({ time }, camera) }, or null where nothing
 * hangs in the air; call `update` each frame with the camera that looks.
 */
export function raiseDust(root, { scale = 1, seed = 1, count = 420, atmosphere = resolveAtmosphere(findAtmosphere(root)), grounds = surveyGround(root, { scale }) } = {}) {
  const kind = moteKind(grounds, atmosphere);
  if (!kind || !grounds.length || !(count > 0)) return null;
  const mote = MOTES[kind], span = 26 * scale, high = (kind === 'snow' ? 7 : 4.5) * scale, total = Math.round(count), salt = seedOf(seed) % 9973;
  // The height of the ground, cell by cell, read without a single allocation while the level runs.
  const fields = grounds.map(laid => {
    const cell = 2 * scale, columns = Math.max(1, Math.ceil(laid.size.x / cell)), rows = Math.max(1, Math.ceil(laid.size.z / cell)), heights = new Float32Array(columns * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const x = laid.box.min.x + (c + .5) * cell, z = laid.box.min.z + (r + .5) * cell;
      heights[r * columns + c] = laid.within(x, z) ? laid.heightAt(x, z) : NaN;
    }
    return { x: laid.box.min.x, z: laid.box.min.z, cell, columns, rows, heights };
  });
  const groundAt = (x, z) => {
    let best = NaN;
    for (const field of fields) {
      const c = Math.floor((x - field.x) / field.cell), r = Math.floor((z - field.z) / field.cell);
      if (c < 0 || r < 0 || c >= field.columns || r >= field.rows) continue;
      const y = field.heights[r * field.columns + c];
      if (y === y && !(best >= y)) best = y;
    }
    return best;
  };
  const home = new Float32Array(total * 3), phase = new Float32Array(total * 2), position = new Float32Array(total * 3);
  for (let i = 0; i < total; i++) {
    home[i * 3] = hash(i, 1, salt) * span; home[i * 3 + 1] = .12 * scale + hash(i, 2, salt) ** 1.6 * high; home[i * 3 + 2] = hash(i, 3, salt) * span;
    phase[i * 2] = hash(i, 4, salt) * Math.PI * 2; phase[i * 2 + 1] = .5 + hash(i, 5, salt);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color: mote.color, size: mote.size * scale, map: moteTexture(), transparent: true, opacity: mote.opacity, depthWrite: false, sizeAttenuation: true }));
  points.name = 'air_motes'; points.frustumCulled = false; points.renderOrder = 3;
  Object.assign(points.userData, { generatedBy: 'dust', cover: true, excludeFromBBox: true, motes: kind, castShadow: false });
  // Built in the world, then handed to the scene in its own coordinates, as the cover is.
  root.updateWorldMatrix(true, false);
  points.applyMatrix4(root.matrixWorld.clone().invert());
  root.add(points);
  const eye = new THREE.Vector3(), wrap = (value, around) => { const off = (value - around) % span; return around + (off < -span / 2 ? off + span : off > span / 2 ? off - span : off); };
  const update = ({ time = 0 } = {}, camera = null) => {
    // Where the eye is, in the coordinates the ground was measured in: a scene that was moved or scaled takes its air with it.
    if (camera?.position) { eye.copy(camera.position); points.worldToLocal(eye); eye.applyMatrix4(points.matrix); } else eye.set(0, 0, 0);
    for (let i = 0; i < total; i++) {
      const a = phase[i * 2], pace = phase[i * 2 + 1];
      const x = wrap(home[i * 3] + time * mote.wind * pace * scale + Math.sin(time * .31 * pace + a) * mote.wander * scale, eye.x), z = wrap(home[i * 3 + 2] + time * mote.wind * .4 * scale + Math.cos(time * .27 * pace + a * 1.7) * mote.wander * scale, eye.z);
      const ground = groundAt(x, z);
      // Over nothing that is ground a mote is nowhere: far under the level, where nothing looks.
      if (ground !== ground) { position[i * 3] = x; position[i * 3 + 1] = -1e6; position[i * 3 + 2] = z; continue; }
      let lift = home[i * 3 + 1] + Math.sin(time * .43 * pace + a * 2.3) * .12 * scale;
      if (mote.fall) { lift = (home[i * 3 + 1] - time * mote.fall * pace * scale) % high; if (lift < 0) lift += high; }
      position[i * 3] = x; position[i * 3 + 1] = ground + lift; position[i * 3 + 2] = z;
    }
    geometry.attributes.position.needsUpdate = true;
  };
  update({ time: 0 });
  return { points, kind, update };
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
