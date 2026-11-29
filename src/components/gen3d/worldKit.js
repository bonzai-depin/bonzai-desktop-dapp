import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { worldUV } from './productionGeometry.js';
import { layoutWorld, heightField, randomSource, noise2 } from './worldLayout.js';
import { cardCrown, tuftGeometry, cardMaterial, leafTexture, sprigTexture, needleTexture, grassTexture, blotTexture, sways } from './foliage.js';
import { treeModel, leafMaterial, applyTreeWind } from './trees.js';
import { waterSurface, carryToHorizon } from './water.js';

// Builds a planned world from bundled scanned materials. Static construction is
// merged per material and repeated detail is instanced, so a large level stays
// within a few dozen draw calls on integrated GPUs.

const at = (geometry, x, y, z) => geometry.translate(x, y, z);
const box = (w, h, d, x, y, z) => at(new THREE.BoxGeometry(w, h, d), x, y, z);
// Metre-scaled UVs must be baked after placement or neighbouring pieces restart the texture.
const merged = (geometries, tile) => {
  const geometry = worldUV(mergeGeometries(geometries.map(g => g.index ? g.toNonIndexed() : g)), tile);
  geometries.forEach(g => g.dispose());
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
};
function mesh(geometry, material, name, { cast = true } = {}) {
  const node = new THREE.Mesh(geometry, material);
  node.name = name; node.castShadow = cast; node.receiveShadow = true;
  return node;
}
function instanced(geometry, material, name, items, place) {
  const node = new THREE.InstancedMesh(geometry, material, items.length), matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color();
  node.name = name; node.castShadow = true; node.receiveShadow = true;
  items.forEach((item, index) => {
    const t = place(item, index);
    matrix.compose(new THREE.Vector3(...t.position), q.setFromEuler(new THREE.Euler(...(t.rotation || [0, 0, 0]))), new THREE.Vector3(...(t.scale || [1, 1, 1])));
    node.setMatrixAt(index, matrix);
    if (t.color != null) node.setColorAt(index, color.set(t.color));
  });
  node.instanceMatrix.needsUpdate = true; if (node.instanceColor) node.instanceColor.needsUpdate = true;
  node.computeBoundingBox(); node.computeBoundingSphere();
  return node;
}
// Coincident vertices get the same offset and the same normal, so a displaced
// solid stays closed and shades smoothly while keeping its original UVs.
function displaced(source, seed, amount) {
  const geometry = source.index ? source.toNonIndexed() : source, p = geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3.1 + seed) * Math.cos(v.y * 2.7 - seed * 1.7) + Math.sin(v.z * 3.7 + seed * .6) * .6 + Math.sin((v.x + v.y + v.z) * 7.3 + seed) * .25;
    v.multiplyScalar(1 + n * amount); p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal, sums = new Map(), id = i => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  for (let i = 0; i < p.count; i++) { const sum = sums.get(id(i)) || sums.set(id(i), new THREE.Vector3()).get(id(i)); sum.x += normal.getX(i); sum.y += normal.getY(i); sum.z += normal.getZ(i); }
  for (let i = 0; i < p.count; i++) { const sum = v.copy(sums.get(id(i))).normalize(); normal.setXYZ(i, sum.x, sum.y, sum.z); }
  return geometry;
}
const lathe = (points, segments = 20) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
const glow = (color, intensity = 2.5) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: intensity, roughness: .4 });

function lamp(light, parent, flicker = false) {
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.14, 16, 10), glow(light.color, 4));
  bulb.name = 'lamp_emitter'; bulb.castShadow = false; bulb.position.set(light.x, light.y, light.z);
  const point = new THREE.PointLight(light.color, light.intensity, light.range, 2);
  point.name = 'lamp_light'; point.position.copy(bulb.position);
  if (flicker) {
    // A flame never burns evenly. Two unrelated rates avoid a visible pulse.
    const phase = (light.x * 12.9898 + light.z * 78.233) % 6.283;
    bulb.onBeforeRender = () => { const t = (globalThis.performance?.now?.() ?? Date.now()) / 1000 + phase; point.intensity = light.intensity * (.88 + .08 * Math.sin(t * 9.1) + .05 * Math.sin(t * 23.7)); };
  }
  parent.add(bulb, point);
}

const PROPS = {
  crate: () => new RoundedBoxGeometry(1, 1, 1, 2, .05).translate(0, .5, 0),
  barrel: () => lathe([[0, 0], [.36, 0], [.42, .12], [.46, .5], [.42, .88], [.36, 1], [0, 1]]),
  canister: () => lathe([[0, 0], [.34, 0], [.38, .06], [.38, .84], [.3, .94], [.14, 1], [0, 1]], 24),
  urn: () => lathe([[0, 0], [.22, 0], [.26, .06], [.44, .42], [.38, .72], [.2, .86], [.27, 1], [.2, 1], [0, .9]], 24),
  rubble: () => mergeGeometries([[0, .22, 0, .42], [.42, .14, .2, .26], [-.3, .12, .34, .22]].map(([x, y, z, r], i) => at(displaced(new THREE.IcosahedronGeometry(r, 1), i * 2.3, .16), x, y, z))),
};

async function buildRooms(layout, MAT, root) {
  const { theme, walls, wallHeight: h } = layout;
  const [floor, wall, trim, prop] = await Promise.all([
    MAT.scanned(theme.floor), MAT.scanned(theme.wall, { normalStrength: 1 }), MAT.scanned(theme.trim), MAT.scanned(theme.prop)]);
  root.add(mesh(merged(layout.cells.map(c => at(new THREE.PlaneGeometry(layout.cell, layout.cell).rotateX(-Math.PI / 2), c.x, 0, c.z)), 2), floor, 'floor', { cast: false }));
  // The ceiling faces down only: it encloses the rooms from inside and from the
  // sun, while an overview from above still looks straight into the level.
  root.add(mesh(merged(layout.cells.map(c => at(new THREE.PlaneGeometry(layout.cell, layout.cell).rotateX(Math.PI / 2), c.x, h, c.z)), 2.5), trim, 'ceiling'));
  root.add(mesh(merged(walls.map(w => box(w.w, h, w.d, w.x, h / 2, w.z)), 2.5), wall, 'walls'));
  // A plinth and a coping give each wall a readable base and top edge instead of a bare extrusion.
  root.add(mesh(merged(walls.flatMap(w => [box(w.w + .14, .36, w.d + .14, w.x, .18, w.z), box(w.w + .2, .2, w.d + .2, w.x, h + .1, w.z)]), 1.5), trim, 'wall_trim'));
  if (theme.strips) root.add(mesh(mergeGeometries(walls.map(w => box(w.w + .03, .07, w.d + .03, w.x, 1.25, w.z))), glow(theme.strips, 1.6), 'light_strips', { cast: false }));

  const rooms = new Map();
  for (const cell of layout.cells) if (cell.room >= 0) {
    const r = rooms.get(cell.room) || rooms.set(cell.room, { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }).get(cell.room);
    r.minX = Math.min(r.minX, cell.x); r.maxX = Math.max(r.maxX, cell.x); r.minZ = Math.min(r.minZ, cell.z); r.maxZ = Math.max(r.maxZ, cell.z);
  }
  // Each room's lamp hangs from a beam, so the light has a visible, supported source.
  const beams = [...rooms.values()].slice(0, layout.lights.length).map((r, i) => {
    const light = layout.lights[i], alongX = r.maxX - r.minX <= r.maxZ - r.minZ, span = (alongX ? r.maxX - r.minX : r.maxZ - r.minZ) + layout.cell + .2;
    return [box(alongX ? span : .28, .3, alongX ? .28 : span, light.x, h - .15, light.z), box(.05, .42, .05, light.x, h - .5, light.z)];
  });
  root.add(mesh(merged(beams.flat(), 1.5), prop, 'ceiling_beams'));
  layout.lights.forEach(light => lamp(light, root, theme.flicker));

  for (const type of new Set(layout.props.map(p => p.type))) {
    const items = layout.props.filter(p => p.type === type);
    root.add(instanced(PROPS[type](), type === 'rubble' || type === 'urn' ? trim : prop, `props_${type}`, items, p => ({ position: [p.x, 0, p.z], rotation: [0, p.r, 0], scale: [p.s, p.s, p.s] })));
  }
  if (layout.pillars.length) {
    const column = lathe([[0, 0], [.44, 0], [.44, .16], [.36, .24], [.32, .4], [.3, h - .5], [.36, h - .34], [.46, h - .2], [.46, h], [0, h]], 24);
    root.add(instanced(column, trim, 'columns', layout.pillars, p => ({ position: [p.x, 0, p.z] })));
  }
  for (const [name, p] of [['start_inlay', layout.spawn], ['exit_dais', layout.exit]])
    root.add(mesh(at(new THREE.CylinderGeometry(1.5, 1.6, .08, 40), p.x, .04, p.z), trim, name, { cast: false }));
}

// Crystal growths stand in for trees where nothing grows.
function crystalParts() {
  const shard = (r, height, x, z, tilt) => at(new THREE.CylinderGeometry(0, r, height, 5).rotateZ(tilt), x, height / 2 - .1, z);
  return { trunk: displaced(new THREE.IcosahedronGeometry(.5, 1), 3, .2).scale(1, .45, 1), crown: mergeGeometries([shard(.3, 2.4, 0, 0, 0), shard(.2, 1.5, .34, .1, -.35), shard(.17, 1.2, -.28, -.16, .42)]) };
}

// Trees the player walks beside are grown in full; those across the level and
// beyond it are thinnings of the same tree, so the triangles go where they are seen.
const HERO_TREES = 30, MID_TREES = 110;
const CARD_TEXTURES = {
  sprig: () => sprigTexture(),
  needle: () => needleTexture(),
  frond: () => needleTexture(4, 256, { every: .034, reach: [.5, .16], lift: [.1, .2], width: .015 }),
};

const tint = (hex, gain) => new THREE.Color(hex).multiplyScalar(gain);

/**
 * Ground beyond the play area, out to distant hills. Without it a level is a
 * tile floating in the sky; with it the haze has something to dissolve.
 * Coarse and unshadowed, and left out of bounds so framing and shadows still
 * fit the playable level.
 */
function horizon(heightAt, half, theme, macro) {
  const inner = half + 22, lines = [];
  for (let i = -6; i <= 6; i++) lines.push(i / 6 * inner);
  for (let distance = inner, step = 14; distance < 1400; step *= 1.32) { distance += step; lines.push(distance); lines.unshift(-distance); }
  const n = lines.length, position = new Float32Array(n * n * 3), colors = new Float32Array(n * n * 3), index = [];
  const soil = new THREE.Color(theme.soil), land = new THREE.Color(theme.horizon), shade = new THREE.Color();
  // Hills grow with distance; the seam sits just under the detailed terrain.
  const ground = (x, z) => {
    const rise = Math.min(1, Math.max(0, (Math.hypot(x, z) - inner - 30) / 480)), fade = rise * rise * (3 - 2 * rise);
    // Around an island there are no hills: the bed stays under the sea all the way out.
    return heightAt(x, z) - .5 + (theme.sea ? 0 : fade * (55 + 120 * macro(x / 260 + 9, z / 260 - 4) * macro(x / 97, z / 97)));
  };
  lines.forEach((z, row) => lines.forEach((x, column) => {
    const i = row * n + column;
    position.set([x, ground(x, z), z], i * 3);
    // Bare soil at the seam, matching the detailed ground, then the colour of distant cover.
    shade.copy(soil).lerp(land, Math.min(1, Math.max(0, (Math.hypot(x, z) - inner) / 90))).multiplyScalar(.82 + .3 * macro(x / 60, z / 60));
    if (theme.sea) shade.multiplyScalar(depthShade(ground(x, z), theme.sea.level));
    colors.set([shade.r, shade.g, shade.b], i * 3);
  }));
  for (let row = 0; row < n - 1; row++) for (let column = 0; column < n - 1; column++) {
    const inside = v => Math.abs(v) <= inner + 1e-6;
    if (inside(lines[row]) && inside(lines[row + 1]) && inside(lines[column]) && inside(lines[column + 1])) continue;
    const i = row * n + column;
    index.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(index); geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  // Untextured on purpose: a tiling ground scan repeats into a visible weave at this range.
  const node = distant(mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), 'terrain_horizon', { cast: false }));
  node.receiveShadow = false; node.userData.receiveShadow = false;
  return { node, ground };
}

/** How much light a bed this far under the sea still gives back: sand in the shallows, near black in the deep. */
const depthShade = (y, level) => Math.min(1, Math.max(.06, 1 + (y - level) / 7));

/** Scenery outside the level: never framed, never fitted by the sun's shadow. */
function distant(node) {
  node.castShadow = false;
  Object.assign(node.userData, { excludeFromBBox: true, castShadow: false });
  return node;
}

/** Scattered trees past the tree line, thinning with distance, so the forest has no square edge. */
function outliers(layout, ground) {
  const { half, theme, blueprint } = layout, random = randomSource(blueprint.seed ^ 0x2C1B3C6D), reach = half + 85, found = [];
  for (let i = 0, wanted = Math.round(220 * Math.min(1, theme.density + .25)); i < wanted; i++) {
    const x = random.range(-reach, reach), z = random.range(-reach, reach), edge = Math.max(Math.abs(x), Math.abs(z)), s = random.range(.95, 1.8), r = random.range(0, Math.PI * 2);
    if (edge < half + 14 || random() < (edge - half - 14) / 71) continue;
    // The far ground is coarse, so a trunk is sunk a little to stay rooted between its vertices.
    found.push({ x, y: ground(x, z) - .45, z, s, r });
  }
  return found;
}

const GRASS_COVER = .3;

/** Instanced grass over the play area, thinning to bare ground on the track and in patches. */
function grassField(layout, heightAt, pathDistance, cover, random) {
  const { theme, half, spawn, exit } = layout, reach = half + 8;
  const wanted = Math.min(24000, Math.round((reach * 2) ** 2 * theme.grass.density)), blades = [];
  for (let i = 0; i < wanted; i++) {
    const x = random.range(-reach, reach), z = random.range(-reach, reach), lush = cover(x, z);
    if (lush < GRASS_COVER || pathDistance(x, z) < 1.7 || Math.hypot(x - spawn.x, z - spawn.z) < 2.6 || Math.hypot(x - exit.x, z - exit.z) < 3.4) continue;
    // Grass stops where the beach begins.
    if (theme.sea && heightAt(x, z) < theme.sea.level + .9) continue;
    blades.push({ x, z, s: random.range(.7, 1.5) * (.75 + lush * .5), r: random.range(0, Math.PI), c: theme.grass.colors[Math.floor(random() * theme.grass.colors.length)], v: random.range(.8, 1.2) });
  }
  if (!blades.length) return null;
  // Both faces keep the upward normal: a flipped back face would be lit from below.
  const { material } = cardMaterial(grassTexture(), { wind: .09 });
  const field = sways(instanced(tuftGeometry(.55, theme.grass.height), material, 'grass', blades,
    b => ({ position: [b.x, heightAt(b.x, b.z) - .03, b.z], rotation: [0, b.r, 0], scale: [b.s, b.s, b.s], color: tint(b.c, 1.5 * b.v) })));
  // Grass is lit by the ground it grows from; its own shadows would only add noise.
  field.castShadow = false; field.userData.castShadow = false; field.receiveShadow = true; field.userData.receiveShadow = true;
  return field;
}

async function buildTerrain(layout, MAT, root) {
  const { theme, blueprint, half } = layout, heightAt = heightField(blueprint), random = randomSource(blueprint.seed ^ 0x7F4A7C15);
  const [ground, rock, bark, stone] = await Promise.all([MAT.scanned(theme.ground, { vertexColors: true }), MAT.scanned(theme.rock, { repeat: [2, 2], normalStrength: 1 }), MAT.scanned(theme.bark, { repeat: [1, 2], vertexColors: true }), MAT.scanned(theme.stone)]);
  const size = (half + 24) * 2, segments = Math.min(150, Math.round(size / .9)), macro = noise2(blueprint.seed ^ 0x3C6EF372), patch = noise2(blueprint.seed ^ 0x1B873593);
  // Two scales: broad meadows with ragged edges.
  const cover = (x, z) => patch(x / 9, z / 9) * .72 + patch(x / 2.7 + 31, z / 2.7 - 17) * .28;
  const turfTint = theme.grass && new THREE.Color(theme.grass.colors[0]);
  const land = new THREE.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2), p = land.attributes.position, uv = land.attributes.uv, colors = new Float32Array(p.count * 3);
  const [a, mid, b] = layout.path, seg = (x, z, u, v) => { const dx = v.x - u.x, dz = v.z - u.z, t = Math.max(0, Math.min(1, ((x - u.x) * dx + (z - u.z) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - u.x - dx * t, z - u.z - dz * t); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, heightAt(x, z)); uv.setXY(i, x / 3, z / 3);
    // A worn track between start and finish tells the player where to go without a marker.
    const track = Math.min(seg(x, z, a, mid), seg(x, z, mid, b)), worn = 1 - .34 * Math.max(0, 1 - track / 2.2);
    const tone = worn * (.86 + .28 * macro(x / 21, z / 21));
    // Soil under turf takes the colour of the grass, so bare gaps between tufts do not read as holes.
    const rim = Math.min(1, Math.max(0, (half + 20 - Math.max(Math.abs(x), Math.abs(z))) / 9));
    const turf = turfTint ? .8 * rim * Math.min(1, Math.max(0, (cover(x, z) - GRASS_COVER) * 4)) * Math.min(1, Math.max(0, track / 2.4 - .6)) * Math.min(1, theme.grass.density / 3) : 0;
    const lit = theme.sea ? tone * depthShade(heightAt(x, z), theme.sea.level) : tone, soil = [lit, lit * .97, lit * .92];
    colors.set(turf ? [soil[0] * (1 + turf * (turfTint.r * 1.5 - 1)), soil[1] * (1 + turf * (turfTint.g * 1.9 - 1)), soil[2] * (1 + turf * (turfTint.b * 1.5 - 1))] : soil, i * 3);
  }
  land.setAttribute('color', new THREE.BufferAttribute(colors, 3)); land.computeVertexNormals();
  root.add(mesh(land, ground, 'terrain', { cast: false }));
  const far = horizon(heightAt, half, theme, macro);
  root.add(far.node);
  const pathDistance = (x, z) => Math.min(seg(x, z, a, mid), seg(x, z, mid, b));
  const turf = theme.grass && grassField(layout, heightAt, pathDistance, cover, random);
  if (turf) root.add(turf);

  const transform = t => ({ position: [t.x, t.y - .06, t.z], rotation: [0, t.r, 0], scale: [t.s, t.s * (.9 + (t.r % 1) * .25), t.s] });
  const species = t => theme.foliage[Math.floor(t.r * 7) % theme.foliage.length];
  const beyond = theme.sea ? [] : outliers(layout, far.ground);
  if (theme.sea) {
    // One sheet over the whole level at sea level. The terrain rising through it is the island; the same water goes on to the horizon.
    const sea = waterSurface(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), { color: theme.sea.color, clarity: 5, waves: .4 });
    sea.name = 'sea'; sea.position.y = theme.sea.level; sea.receiveShadow = true;
    sea.updateMatrixWorld();
    carryToHorizon(sea);
    root.add(sea);
  }
  let broadleaved = false;
  if (theme.tree === 'crystal') {
    const parts = crystalParts(), crystal = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: theme.foliage[0], emissiveIntensity: .7, roughness: .25, metalness: .1 });
    const plant = (items, suffix = '') => {
      if (!items.length) return [];
      const crowns = instanced(parts.crown, crystal, `tree_crowns${suffix}`, items, t => ({ ...transform(t), color: species(t) }));
      crowns.userData.castShadow = false;
      const nodes = [instanced(parts.trunk, rock, `tree_trunks${suffix}`, items, transform), crowns];
      root.add(...nodes);
      return nodes;
    };
    plant([...layout.trees, ...layout.backdrop]);
    plant(beyond, '_far').forEach(distant);
  } else {
    const kind = theme.tree === 'pine' || theme.tree === 'palm' ? theme.tree : 'broadleaf', snowy = blueprint.theme === 'snow';
    broadleaved = kind === 'broadleaf';
    const sample = treeModel(kind, { detail: 'far', snowy });
    // Card textures are light in value; the instance colour sets each tree's species.
    const leaves = leafMaterial(CARD_TEXTURES[sample.cards](), { thru: kind === 'pine' ? .45 : .85 });
    const limbs = applyTreeWind(bark);
    const plant = (items, detail, variant, suffix) => {
      if (!items.length) return [];
      const model = detail === 'far' && !variant ? sample : treeModel(kind, { detail, variant, snowy });
      const crowns = sways(instanced(model.foliage, leaves.material, `tree_crowns${suffix}`, items, t => ({ ...transform(t), color: tint(species(t), 1.75) })), leaves.depth, { shaded: detail === 'hero' });
      const nodes = [instanced(model.bark, limbs, `tree_trunks${suffix}`, items, transform), crowns];
      root.add(...nodes);
      return nodes;
    };
    const route = t => Math.min(pathDistance(t.x, t.z), Math.hypot(t.x - layout.spawn.x, t.z - layout.spawn.z), Math.hypot(t.x - layout.exit.x, t.z - layout.exit.z));
    const ranked = [...layout.trees, ...layout.backdrop].map(t => ({ t, d: route(t) })).sort((a, b) => a.d - b.d).map(entry => entry.t);
    plant(ranked.filter((_, index) => index < HERO_TREES && index % 2 === 0), 'hero', 0, '');
    plant(ranked.filter((_, index) => index < HERO_TREES && index % 2 === 1), 'hero', 1, '_b');
    plant(ranked.slice(HERO_TREES, HERO_TREES + MID_TREES), 'mid', 2, '_mid');
    plant(ranked.slice(HERO_TREES + MID_TREES), 'far', 0, '_low');
    plant(beyond, 'far', 0, '_far').forEach(distant);
  }
  if (beyond.length) {
    // The sun's shadow map covers the level only. A soft blot roots each distant tree; without it they float.
    const blot = new THREE.MeshBasicMaterial({ map: blotTexture(), transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const shade = distant(instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blot, 'tree_shade_far', beyond, t => ({ position: [t.x + t.s * .9, t.y + .5, t.z + t.s * .6], scale: [t.s * 5.2, 1, t.s * 5.2] })));
    shade.receiveShadow = false; shade.userData.receiveShadow = false;
    root.add(shade);
  }
  if (theme.bushes && broadleaved) {
    // Undergrowth fills the gap between grass and canopy, away from the track.
    const spots = layout.rocks.concat(layout.trees.filter((_, index) => index % 3 === 0)).slice(0, Math.round(layout.trees.length * theme.bushes))
      .map((p, index) => ({ x: p.x + Math.cos(index * 2.4) * 1.9, z: p.z + Math.sin(index * 2.4) * 1.9, s: .7 + (index % 5) * .14, r: index * 1.7 }))
      .filter(p => pathDistance(p.x, p.z) > 2.6);
    const { material, depth } = cardMaterial(leafTexture(11), { wind: .04 });
    if (spots.length) root.add(sways(instanced(cardCrown([[0, .55, 0, .62], [.4, .42, .15, .45]], { cards: 22, size: .8, seed: 13 }), material, 'bushes', spots,
      p => ({ position: [p.x, heightAt(p.x, p.z) - .05, p.z], rotation: [0, p.r, 0], scale: [p.s, p.s * .9, p.s], color: tint(theme.foliage[Math.floor(p.r) % theme.foliage.length], 1.55) })), depth));
  }
  for (let variant = 0; variant < 3; variant++) {
    const items = layout.rocks.filter((_, index) => index % 3 === variant);
    if (items.length) root.add(instanced(displaced(new THREE.IcosahedronGeometry(1, 2), variant * 5.1 + 1, .2), rock, `rocks_${variant}`, items, r => ({ position: [r.x, r.y + r.s * r.squash * .25, r.z], rotation: [0, r.r, 0], scale: [r.s, r.s * r.squash, r.s * (.8 + r.squash * .3)] })));
  }
  const columns = layout.columns.map(c => {
    const whole = c.h > 3, top = whole ? [[.4, c.h - .34], [.5, c.h - .2], [.5, c.h], [0, c.h]] : [[.3, c.h], [0, c.h - .12]];
    return at(lathe([[0, -.6], [.5, -.6], [.5, .16], [.4, .24], [.34, .4], [.32, c.h - .5], ...top], 20), c.x, c.y, c.z);
  });
  root.add(mesh(mergeGeometries(columns), stone, 'shrine_columns'));
  root.add(mesh(at(new THREE.CylinderGeometry(2.7, 2.9, .9, 48), layout.exit.x, layout.exit.y - .37, layout.exit.z), stone, 'exit_dais'));
  if (layout.ruins.length) root.add(mesh(merged(layout.ruins.flatMap(r => {
    const broken = random.range(.35, .7), along = r.w > r.d;
    return [box(r.w, r.h + 1, r.d, r.x, r.y + r.h / 2 - .5, r.z), box(along ? r.w * broken : r.w, .7, along ? r.d : r.d * broken, r.x + (along ? -r.w * (1 - broken) / 2 : 0), r.y + r.h + .35, r.z + (along ? 0 : -r.d * (1 - broken) / 2))];
  }), 2), stone, 'ruins'));
  layout.lights.forEach(light => lamp(light, root));
}

/** H.world(blueprint, MAT): a finished, lit, collidable level from a blueprint. */
export async function buildWorld(blueprint, MAT) {
  if (typeof MAT?.scanned !== 'function') throw new Error('H.world needs the MAT library: H.world(blueprint, MAT)');
  const layout = layoutWorld(blueprint), root = new THREE.Group();
  root.name = `world_${layout.blueprint.theme}`;
  await (layout.kind === 'rooms' ? buildRooms : buildTerrain)(layout, MAT, root);
  // Plain data only: it survives cloning, GLB export and saved projects.
  root.userData.world = { blueprint: layout.blueprint, kind: layout.kind, spawn: layout.spawn, exit: layout.exit, bounds: layout.bounds };
  root.userData.colliders = layout.colliders;
  if (layout.theme.atmosphere) root.userData.atmosphere = layout.theme.atmosphere;
  return root;
}

/** Colliders and ground declared anywhere under a level root, in that node's local space. */
export function worldColliders(root) {
  const found = [];
  root.traverse(node => { for (const box of node.userData?.colliders || []) if (Array.isArray(box) && box.length === 6 && box.every(Number.isFinite)) found.push({ object: node, box }); });
  return found;
}
export function worldGround(root) {
  let blueprint = null;
  root.traverse(node => { if (!blueprint && node.userData?.world?.kind === 'terrain') blueprint = node.userData.world.blueprint; });
  return blueprint ? heightField(blueprint) : null;
}

export const worldHelpers = { world: buildWorld, worldColliders, worldGround };
