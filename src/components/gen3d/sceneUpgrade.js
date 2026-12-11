// What a model draws when it does not reach for the engine, made into what the
// engine can do. Asked for an island, a model lays down a flat blue sheet and
// stands green balls on brown sticks; the water that is seen through and the
// trees that are grown exist a helper call away, and it did not make the call.
// The scene still says plainly what was meant, so those stand-ins are
// recognised and the real thing is put in their place: the sheet becomes a
// water surface over the same area, each ball on a stick a grown tree of the
// same height on the same spot, and ground painted one flat colour the
// photographed grass, sand, earth or snow it stands for.
//
// It is a matter of how the scene is shown. The stand-ins stay in the graph,
// hidden, so the scene's own animation and gameplay still find what they
// refer to, and saved source is never rewritten. A brief that asks for a
// drawn style (low-poly, voxel, toon) keeps exactly what was modelled, as
// does anything marked `userData.asAuthored`.

import * as THREE from 'three';
import { waterSurface, waterUniforms, waterCell, carryToHorizon, relayWater, supposeBed, waterSwell, waterClarity, fallingWater, fallSheet, faceFall, churnWater, soundWater, BED_CELLS } from './water.js';
import { createSurvey, surveyMesh, topAt } from './wetness.js';
import { treeKind } from './vegetation.js';
import { slabOf } from './terrain.js';
import { surfaceTone } from './surfaceMaterials.js';
import { vehicle, vehicleKind } from './vehicles.js';

const STYLES = /low[\s-]?poly|voxel|blocky|flat[\s-]?shaded|cartoon|\btoon|cel[\s-]?shaded|stylis|styliz|minimalis|pixel|papercraft|origami|lego|wireframe|schematic|isometric diagram/i;

/** Whether a brief asks for a drawn style, where a flat sheet and a faceted tree are the point. */
export const keepsAuthoredLook = text => STYLES.test(String(text ?? ''));
/**
 * Whether a scene is to be left as it was modelled. The brief decides: a model
 * that calls its own island "low-poly" or "stylized" in the title it gives it
 * was not asked for a drawn style, and its flat blue sheet is still meant as
 * the sea. Only a scene shown with no brief at all is taken at its own word.
 */
export const keepsAuthoredScene = ({ brief, title, description } = {}) => keepsAuthoredLook(String(brief ?? '').trim() || `${title ?? ''} ${description ?? ''}`);

// A brief rarely says "water" when it means it: an island, a harbour and a beach all stand in the sea.
const OPEN_WATER = /\bsea\b|seaside|\bocean|\bisland|\bislet|\batoll|\bbeach|\bcoast|\bshore|\blagoon|\blake|\bharbou?r|\bbay\b|\bcove\b|\bfjord|\bpier\b|\bboat|\bship\b|shipwreck|\bpirate|\bile\b|\bilot\b|\bmer\b|\bplage|\blac\b|\bport\b|\bbateau|\bnavire|\blagune|\bcote\b|\bbaie\b/i;
/**
 * Whether a scene is about open water, by what was asked for (or, with no
 * brief, by what its model called it): there a dark sheet under everything is
 * the sea at dusk, where elsewhere it is the floor of a night scene.
 */
export const aboutOpenWater = ({ brief, title, description } = {}) => OPEN_WATER.test((String(brief ?? '').trim() || `${title ?? ''} ${description ?? ''}`).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
/**
 * Whether a level already holds a broad water of its own: a sheet at least a
 * quarter the size of its ground (or of the level, with no ground). Such a
 * level keeps the sea or the lake it drew; none is laid round it.
 */
export function holdsBroadWater(root) {
  const { solids, waters } = sortWater(root), area = box => (box.max.x - box.min.x) * (box.max.z - box.min.z);
  const grounds = findPlainGround(root, {}).map(({ node }) => area(boxOf(node.geometry, node.matrixWorld)));
  const whole = new THREE.Box3();
  for (const { box } of solids) whole.union(box);
  const measure = grounds.length ? Math.max(...grounds) : whole.isEmpty() ? 0 : area(whole);
  return waters.some(node => !node.userData?.flow && node.name !== 'water_horizon' && area(boxOf(node.geometry, node.matrixWorld)) >= measure * .25);
}

// What stands in the sea and comes down to it as sand: a level about one of these is surrounded by the sea, drawn or not.
const SEA_LAND = /\bisland|\bislet|\bisle\b|\batoll|\barchipelago|\blagoon|\bbeach|\bcaribbean|\bile\b|\bilot|\barchipel|\blagon|\bplage|\bisla\b|\bplaya/i;
// An island that is furniture or street, not land: a kitchen's, a road's.
const NOT_SEA_LAND = /\b(?:kitchen|traffic|centre|center|counter|cooking|prep|ilot\s+(?:central|de\s+cuisine))\s+island|\bisland\s+(?:counter|bench|unit|cabinet|worktop|top|hood)|\bilot\s+(?:central|de\s+cuisine)/gi;
const SEA_LAND_WORDS = new Set(['island', 'islet', 'isle', 'atoll', 'archipelago', 'lagoon', 'beach', 'ile', 'ilot', 'lagon', 'plage', 'isla', 'playa']);
/**
 * Whether a level wants the sea round it: what was asked for is an island, a
 * beach or a lagoon (or, with no brief, what its model called it), or its own
 * ground is named as one. A level that only mentions a lake, a port or a boat
 * does not: its water is the one it drew. `root` is the level, read before its
 * ground is upgraded.
 */
export function wantsSea({ brief, title, description } = {}, root = null) {
  const said = (String(brief ?? '').trim() || `${title ?? ''} ${description ?? ''}`).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (SEA_LAND.test(said.replace(NOT_SEA_LAND, ' '))) return true;
  // Only ground counts: a kitchen island or a beach towel is not land.
  return !!root && findPlainGround(root, {}).some(({ node }) => any(named(node, root), SEA_LAND_WORDS));
}

const WATER_WORDS = new Set(['water', 'sea', 'ocean', 'lake', 'pond', 'river', 'lagoon', 'moat', 'waves', 'canal', 'creek', 'stream', 'brook', 'rapids', 'bay', 'cove', 'fjord', 'loch', 'tarn',
  'estuary', 'inlet', 'gulf', 'strait', 'shallows', 'surf', 'tide', 'swamp', 'marsh', 'bog', 'wetland', 'waterway', 'eau', 'mer', 'lac', 'riviere', 'etang', 'lagune', 'baie', 'marais', 'mare',
  'ruisseau', 'fleuve', 'agua', 'acqua', 'wasser', 'lago', 'rio', 'laguna', 'meer', 'fluss', 'teich']);
// Names shared with what holds the water: a block called `pool` is the pool's shell, a group called `harbour` holds
// its quays. These count on a thin or see-through sheet that is itself called so, and never by the group it is in.
const HELD_WATER = new Set(['pool', 'swimmingpool', 'harbor', 'harbour', 'reservoir', 'puddle', 'piscine', 'flaque']);
// Water that is green or brown by nature.
const MURKY = new Set(['swamp', 'marsh', 'bog', 'wetland', 'marais', 'mare']);
// Things named after water that are not its surface, and surfaces that happen to be blue.
const NOT_WATER = new Set(['table', 'cue', 'bed', 'floor', 'bank', 'shore', 'bottom', 'wall', 'edge', 'rim', 'tower', 'wheel', 'tank', 'lily', 'rock', 'stone', 'sand', 'dock', 'pier', 'bridge',
  'bottle', 'glass', 'pipe', 'mill', 'bucket', 'barrel', 'drop', 'droplet', 'jet', 'spray', 'splash', 'foam', 'mist', 'fall', 'falls', 'waterfall', 'cooler', 'slide', 'ice', 'frozen',
  'ground', 'court', 'carpet', 'rug', 'mat', 'tile', 'tiles', 'road', 'path', 'field', 'pitch', 'roof', 'ceiling', 'platform', 'deck', 'stage', 'sky', 'screen', 'panel', 'board', 'plate',
  'base', 'pad', 'terrain', 'land', 'grass', 'window', 'door', 'sign', 'flag', 'cloth', 'sail', 'tarp', 'solar', 'island', 'isle', 'islet', 'ile', 'ilot', 'hill', 'beach', 'coast', 'cliff',
  'basin', 'shell', 'liner', 'coping', 'trough', 'lane', 'line', 'stripe', 'marking', 'track', 'runway', 'awning', 'canopy', 'umbrella', 'parasol', 'trampoline', 'helipad', 'lava', 'billiard',
  'billiards', 'snooker', 'felt', 'rink']);
const TREE_WORDS = new Set(['tree', 'trees', 'oak', 'pine', 'pines', 'palm', 'palms', 'fir', 'birch', 'maple', 'willow', 'cypress', 'spruce', 'cedar', 'sapling', 'forest', 'grove', 'woods', 'orchard',
  'arbre', 'arbres', 'sapin', 'palmier', 'foret', 'vegetation', 'bonsai']);
const LEAF_WORDS = new Set(['leaf', 'leaves', 'foliage', 'canopy', 'crown', 'treetop', 'needles', 'frond', 'fronds', 'blossom', 'feuillage', 'feuilles', 'cime']);
const TRUNK_WORDS = new Set(['trunk', 'stem', 'bark', 'log', 'tronc']);
const BLOBS = new Set(['SphereGeometry', 'IcosahedronGeometry', 'DodecahedronGeometry', 'OctahedronGeometry', 'TetrahedronGeometry', 'ConeGeometry', 'CapsuleGeometry']);
const INTERIORS = new Set(['dungeon', 'station', 'temple', 'interior', 'cave']);

const words = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const named = (node, root) => {
  const found = [];
  for (let at = node; at && at !== root; at = at.parent) found.push(...words(at.name));
  for (const material of [].concat(node.material ?? [])) found.push(...words(material?.name));
  return found;
};
const any = (list, set) => list.some(word => set.has(word));
const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored) return false; if (at === root) break; } return true; };
// Hue, saturation and lightness of the colour as it was written (0x5fa043), not of the linear light it is stored as.
const hslOf = color => color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
const tone = material => material?.color?.isColor ? hslOf(material.color) : null;
const single = node => Array.isArray(node.material) ? null : node.material;
const boxOf = (geometry, matrix) => { if (!geometry.boundingBox) geometry.computeBoundingBox(); return new THREE.Box3().copy(geometry.boundingBox).applyMatrix4(matrix); };

/** Takes a stand-in out of the picture and out of the way of the pointer, and leaves it in the graph. */
function retire(node, reason) {
  node.visible = false; node.layers.disableAll();
  node.userData.retired = reason;
}

// ── Water ────────────────────────────────────────────────────────────────────

// Group names that say where a thing lies, not what it is: the sea kept in a group called `terrain` is still the sea.
const PLACES = new Set(['ground', 'terrain', 'land', 'base', 'field', 'shore', 'bank', 'sand', 'grass', 'rock', 'stone', 'island', 'isle', 'islet', 'ile', 'ilot', 'hill', 'beach', 'coast', 'cliff', 'basin']);
// Outlines nobody gives a floor: a disc, a ring or a drawn shape.
const ROUND = new Set(['CircleGeometry', 'RingGeometry', 'CylinderGeometry', 'ShapeGeometry', 'ExtrudeGeometry']);
// The material a sheet shows on top: its own, the one all its faces share, or the top face of a box.
const topMaterial = node => {
  if (!Array.isArray(node.material)) return node.material;
  if (node.material.length && node.material.every(material => material === node.material[0])) return node.material[0];
  return node.geometry?.type === 'BoxGeometry' ? node.material[2] ?? null : null;
};
// What a material is called beside what it is of: `waterMat` is water, not a mat.
const MATERIAL_WORDS = new Set(['mat', 'material', 'mtl']);
// One of several pieces: `sea_tile` is a tile of the sea, where `pool_tile` is what a pool is lined with.
const PIECES = new Set(['tile', 'tiles']);
// Water that falls or runs downhill. None of it is a level sheet, so none of these names a pond; on a sheet that
// slopes or stands they name what it is.
const FALLS = new Set(['fall', 'falls', 'waterfall', 'waterfalls', 'cascade', 'cascades', 'cataract', 'rapids', 'weir', 'chute', 'cascada', 'wasserfall']);
// The least a sheet slopes to be a stream that runs down it, and the most before it is water that falls.
const RUNS = .045, FALLS_AT = .96;
// How far a sheet of falling water tilts from level before it is taken to fall free of the rock, and not to slide down it.
const UPRIGHT = 1.4;

// How a mesh lies, from its triangles: `slope` when nearly all of it faces up or down, `fall` when nearly all of it
// stands. With that, the direction it faces, the way down it and the way across it, how far it runs each way, how
// thick it is, the middle of its upper edge, and how far it tilts from level. Null for a solid that is neither.
function lieOf(node) {
  const flat = new THREE.Vector3(), steep = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
  let level = 0, upright = 0, first = null;
  eachTriangle(node, (a, b, c) => {
    n.crossVectors(e.subVectors(b, a), f.subVectors(c, a));
    const area = n.length() / 2;
    if (!(area > 0)) return;
    n.divideScalar(area * 2);
    if (Math.abs(n.y) >= .57) { level += area; flat.addScaledVector(n, n.y < 0 ? -area : area); }
    else { first ??= n.clone(); upright += area; steep.addScaledVector(n, n.dot(first) < 0 ? -area : area); }
  });
  const total = level + upright, kind = upright >= total * .8 ? 'fall' : level >= total * .8 ? 'slope' : null;
  if (!(total > 0) || !kind) return null;
  const normal = (kind === 'fall' ? steep : flat).normalize();
  if (normal.y < 0) normal.negate();
  const tilt = Math.acos(Math.min(1, Math.abs(normal.y))), down = new THREE.Vector3(0, -1, 0).addScaledVector(normal, normal.y);
  if (down.lengthSq() < 1e-8) return { kind, normal, tilt: 0 };
  down.normalize();
  const across = new THREE.Vector3().crossVectors(normal, down).normalize(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  eachTriangle(node, (a, b, c) => { for (const point of [a, b, c]) [down, across, normal].forEach((axis, i) => { const d = point.dot(axis); if (d < lo[i]) lo[i] = d; if (d > hi[i]) hi[i] = d; }); });
  const lip = new THREE.Vector3().addScaledVector(down, lo[0]).addScaledVector(across, (lo[1] + hi[1]) / 2).addScaledVector(normal, (lo[2] + hi[2]) / 2);
  return { kind, normal, down, across, tilt, length: hi[0] - lo[0], width: hi[1] - lo[1], thick: hi[2] - lo[2], lip, area: kind === 'fall' ? upright : level };
}

/**
 * The level sheets under `root` that stand for open water: named for it, or,
 * outdoors, blue and either glossy or see-through, or the blue sheet the whole
 * scene stands in, or a blue disc or a long blue strip lying on the ground. A
 * block of water counts by its top: a sea is often modelled as a slab metres
 * deep. `strict` takes only the named ones: on a single object a blue glass
 * table top is not a pond. `wet` says the brief is about water (an island, a
 * harbour, a lake): there the dark sheet a scene stands in is its sea at dusk,
 * not a floor. Returns { node, box, material } for each, widest first.
 */
export function findWaterSheets(root, { strict = false, wet = false } = {}) {
  root.updateWorldMatrix(true, true);
  const mood = root.userData?.atmosphere, indoors = !!mood?.interior || INTERIORS.has(String(mood?.preset ?? mood ?? '').toLowerCase());
  const scene = new THREE.Box3(), meshes = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.excludeFromBBox || !shown(node, root)) return;
    const box = boxOf(node.geometry, node.matrixWorld);
    if (node.isInstancedMesh) { node.computeBoundingBox?.(); if (node.boundingBox) box.copy(node.boundingBox).applyMatrix4(node.matrixWorld); }
    scene.union(box); meshes.push({ node, box });
  });
  if (scene.isEmpty()) return [];
  const all = scene.getSize(new THREE.Vector3()), found = [];
  // A sea laid as tiles is judged as the sheet the tiles make: thin level sheets of one colour, at one level, that touch.
  const whole = new Map(), flats = new Map();
  for (const tile of meshes) {
    const size = tile.box.getSize(new THREE.Vector3()), color = topMaterial(tile.node)?.color;
    if (tile.node.isInstancedMesh || !color?.isColor || !(Math.min(size.x, size.z) > 0) || size.y > Math.min(size.x, size.z) * .12) continue;
    const key = `${color.getHexString()}:${Math.round(tile.box.max.y / Math.max(1e-6, Math.min(size.x, size.z) * .004))}`;
    if (!flats.has(key)) flats.set(key, []);
    flats.get(key).push({ ...tile, size, reach: Math.min(size.x, size.z) * .03, set: null });
  }
  for (const tiles of flats.values()) {
    if (tiles.length < 2 || tiles.length > 400) continue;
    for (const tile of tiles) tile.set = [tile];
    for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) {
      const a = tiles[i], b = tiles[j], reach = Math.min(a.reach, b.reach);
      if (a.set === b.set || Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x) > reach || Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z) > reach) continue;
      const moved = b.set; for (const tile of moved) { tile.set = a.set; a.set.push(tile); }
    }
    for (const set of new Set(tiles.map(tile => tile.set))) {
      if (set.length < 2) continue;
      const over = new THREE.Box3(); for (const tile of set) over.union(tile.box);
      const sheet = { span: over.getSize(new THREE.Vector3()), nodes: new Set(set.map(tile => tile.node)) }; for (const tile of set) whole.set(tile.node, sheet);
    }
  }
  for (const { node, box } of meshes) {
    const material = topMaterial(node);
    if (!material || node.isInstancedMesh || node.isSkinnedMesh || waterUniforms(material)) continue;
    if (node.userData.isWaterPlane || node.userData.isWaterfall || node.userData.fluid || node.userData.fluidContainer || node.userData.retired) continue;
    const size = box.getSize(new THREE.Vector3()), wide = Math.min(size.x, size.z), long = Math.max(size.x, size.z);
    const thin = wide > 0 && size.y <= Math.max(wide * .12, long * 1e-4);
    // What the sheet itself is called decides before what it was put in.
    const own = [...words(node.name), ...words(material.name).filter(word => !MATERIAL_WORDS.has(word))], above = [];
    for (let at = node.parent; at && at !== root; at = at.parent) above.push(...words(at.name));
    // What its own name says it is not, unless that only says it is a piece of the water it is named for.
    const not = own.filter(word => NOT_WATER.has(word) && !(PIECES.has(word) && any(own, WATER_WORDS)));
    const kept = above.some(word => NOT_WATER.has(word) && !PLACES.has(word)), barred = not.length > 0 || kept;
    const hsl = tone(material);
    const blue = !!hsl && hsl.h > .44 && hsl.h < .7 && hsl.s >= .2 && hsl.l > .06 && hsl.l < .9;
    // Named water may be the green of a sea or the indigo of a lake at dusk, and a swamp the olive of what grows in it.
    const watery = blue || (!!hsl && hsl.h > (any(own, MURKY) ? .12 : .36) && hsl.h < .72 && hsl.s >= .15 && hsl.l > .04 && hsl.l < .92);
    const clear = (material.transparent && material.opacity < 1) || material.transmission > 0;
    const glossy = clear || (material.roughness ?? 1) <= .45;
    // `water_base` that can be seen through is the water, not what it lies on.
    const placed = clear && not.every(word => PLACES.has(word));
    const held = (thin || clear) && !kept && any(own, HELD_WATER);
    const called = ((any(own, WATER_WORDS) || held) && (!not.length || placed)) || (!barred && any(above, WATER_WORDS));
    const guess = !strict && !indoors && blue && !barred;
    // How far up the rest of the scene the top of the sheet lies, and how much of that rest stands out of it: a
    // block of sea reaches down further than anything in it, and is still at the foot of what matters.
    let low = box.max.y, others = 0, out = 0, rests = 0;
    if (guess) {
      // Whether it lies on something across its breadth: the ground a pond is drawn on, not the pole under a parasol.
      const lay = Math.max(.15, long * .03), spots = [[0, 0], [.55, 0], [-.55, 0], [0, .55], [0, -.55]].map(([dx, dz]) => [(box.min.x + box.max.x) / 2 + dx * size.x / 2, (box.min.z + box.max.z) / 2 + dz * size.z / 2, false]);
      for (const other of meshes) {
        // The other tiles of the same sheet are not what stands in it.
        if (other.node === node || whole.get(node)?.nodes.has(other.node)) continue;
        low = Math.min(low, other.box.min.y); others++;
        if (other.box.max.y > box.max.y + long * 1e-4) out++;
        if (other.box.min.y <= box.max.y && other.box.max.y >= box.min.y - lay) for (const spot of spots) if (other.box.min.x <= spot[0] && other.box.max.x >= spot[0] && other.box.min.z <= spot[1] && other.box.max.z >= spot[1]) spot[2] = true;
      }
      rests = spots.filter(spot => spot[2]).length;
    }
    const rise = (box.max.y - low) / Math.max(scene.max.y - low, 1e-6);
    // A sheet that slopes is a stream running down the ground, and one that stands is a waterfall. Both have to say
    // what they are (a blue wall is glass, a blue ramp a slide), but for a long strip in the blue of water that lies
    // down a slope across half the level, which is a river whatever it was called.
    if (!thin && !engineMade(node, root)) {
      const besides = not.filter(word => !FALLS.has(word)), holds = above.some(word => NOT_WATER.has(word) && !PLACES.has(word) && !FALLS.has(word));
      const said = !besides.length && (any(own, WATER_WORDS) || any(own, FALLS) || (!holds && (any(above, WATER_WORDS) || any(above, FALLS))));
      const lie = said || guess ? lieOf(node) : null;
      if (lie?.kind === 'fall' && lie.tilt >= FALLS_AT) {
        const pale = !!hsl && hsl.l >= .7;
        if (said && (watery || clear || pale || material.isShaderMaterial) && lie.thick <= Math.min(lie.length, lie.width) * .2 + 1e-6) found.push({ node, box, material, area: lie.area, murky: false, lie });
        continue;
      }
      if (lie?.kind === 'slope' && lie.tilt > RUNS) {
        const strip = lie.length >= lie.width * 4 && lie.length >= Math.max(all.x, all.z) * .5 && lie.tilt <= .44;
        if ((said && (watery || clear || material.isShaderMaterial)) || (guess && strip && rests >= 4 && hsl.s >= .3 && hsl.l >= .2 && hsl.l <= .8 && lie.thick <= lie.width * .5)) found.push({ node, box, material, area: lie.area, murky: false, lie });
        continue;
      }
    }
    // Level and thin: a sheet, or a slab whose top is the surface. A block up to a third as deep as it is wide may
    // still be a sea or a pool modelled as a volume, if it says so or the scene stands in it.
    if (!(wide > 0) || size.y > wide * .35) continue;
    // Shining or see-through, a good part of the scene across, and not up where a skylight would be.
    // A tile is as wide as the sheet it is a tile of.
    const span = whole.get(node)?.span ?? size;
    const shining = guess && thin && glossy && Math.max(span.x, span.z) >= Math.max(all.x, all.z) * .2 && rise <= .6;
    // What the rest of the scene stands in: nearly as wide as all of it, at its foot, and the blue of water by day, not of a floor
    // at night, unless the brief was about water: then the dark sheet under an island is its sea.
    const underfoot = guess && hsl.s >= (wet ? .25 : .35) && hsl.l >= (wet ? .07 : .25) && hsl.l <= .85 && span.x >= all.x * .7 && span.z >= all.z * .7 && (rise <= .35 || (others > 0 && out >= others * .7));
    // Lying on the ground in the blue of water, in a shape no floor is given: a disc a couple of metres across is a pond,
    // and a strip that runs half the level a river. A blue rectangle may be a court or a tarpaulin and has to say what it is.
    const vivid = guess && thin && rests >= 4 && hsl.s >= .3 && hsl.l >= .2 && hsl.l <= .8 && rise <= .35;
    const pond = vivid && ROUND.has(node.geometry.type) && wide >= 2 && long <= wide * 3;
    const river = vivid && long >= wide * 4 && long >= Math.max(all.x, all.z) * .5;
    if ((called && (watery || clear || material.isShaderMaterial)) || shining || underfoot || pond || river) found.push({ node, box, material, area: size.x * size.z, murky: any(own, MURKY) });
  }
  return found.sort((a, b) => b.area - a.area);
}

// Whether a helper of the engine built this: a fountain's own falling sheet is already water.
const engineMade = (node, root) => { for (let at = node; at && at !== root; at = at.parent) if (at.userData?.engineBuilt) return true; return false; };

// A level sheet over the top of `node`, in its own coordinates, cut finely enough to carry waves. `across` is a box
// in those coordinates to lay it over instead of the node's own: the whole of a sea of which the node is one tile.
function sheetOver(node, { whole = false, across = null, facing = null, disc = false } = {}) {
  const geometry = node.geometry, q = geometry.parameters ?? {};
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = across ?? geometry.boundingBox, extent = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
  // The top of a sheet is the side that looks up; of one that lies down a slope, the side it faces (`facing`, in the world).
  const up = (facing?.clone() ?? new THREE.Vector3(0, 1, 0)).transformDirection(node.matrixWorld.clone().invert());
  const axis = Math.abs(up.x) > Math.abs(up.y) && Math.abs(up.x) > Math.abs(up.z) ? 0 : Math.abs(up.y) >= Math.abs(up.z) ? 1 : 2, sign = Math.sign(up.getComponent(axis)) || 1;
  // The plane's own x and y, laid along the two axes the surface lies in, facing up.
  let [first, second] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1];
  if (sign < 0) [first, second] = [second, first];
  const unit = index => new THREE.Vector3().setComponent(index, 1);
  const top = centre.clone().setComponent(axis, sign > 0 ? bounds.max.getComponent(axis) : bounds.min.getComponent(axis));
  const lay = sheet => sheet.applyMatrix4(new THREE.Matrix4().makeBasis(unit(first), unit(second), unit(axis).multiplyScalar(sign)).setPosition(top));
  const cell = waterCell(Math.max(extent.x, extent.y, extent.z, 1e-3)), cut = length => Math.min(220, Math.max(1, Math.ceil(length / cell)));
  // (A plane that was given heights to follow a slope is no longer a rectangle to lay again.)
  const plane = geometry.type === 'PlaneGeometry' && geometry.attributes.position.count === ((q.widthSegments ?? 1) + 1) * ((q.heightSegments ?? 1) + 1)
    && (!facing || extent.getComponent(axis) <= Math.max(extent.x, extent.y, extent.z) * 1e-4);
  const round = (geometry.type === 'CylinderGeometry' && axis === 1) || geometry.type === 'CircleGeometry' || geometry.type === 'RingGeometry';
  // `whole` asks for the rectangle over everything the sheet covers, whatever its outline: a sea has no outline to keep.
  // With `disc` it is laid round instead: a square of open water is given a shore of its own like any drawn pond.
  if (!(whole && disc) && (plane || (geometry.type === 'BoxGeometry' && geometry.attributes.position.count === 24) || (whole && !round))) {
    const a = extent.getComponent(first), b = extent.getComponent(second);
    return lay(new THREE.PlaneGeometry(a, b, cut(a), cut(b)));
  }
  if (geometry.type === 'CylinderGeometry' && axis === 1) {
    const radius = (sign > 0 ? q.radiusTop : q.radiusBottom) || Math.max(q.radiusTop ?? 0, q.radiusBottom ?? 0);
    if (radius > 0) return lay(new THREE.RingGeometry(0, radius, Math.max(48, q.radialSegments ?? 32), cut(radius)));
  }
  if (geometry.type === 'CircleGeometry' && axis === 2 && q.radius > 0) return new THREE.RingGeometry(0, q.radius, Math.max(48, q.segments ?? 32), cut(q.radius), q.thetaStart ?? 0, q.thetaLength ?? Math.PI * 2);
  if (whole) { const radius = Math.max(extent.getComponent(first), extent.getComponent(second)) / 2; if (radius > 0) return lay(new THREE.RingGeometry(0, radius, 64, cut(radius))); }
  // Any other shape: the faces that look up are the surface. A sheet with no thickness is all surface.
  const flat = extent.getComponent(axis) <= Math.max(extent.x, extent.y, extent.z) * 1e-5;
  const source = geometry.index ? geometry.toNonIndexed() : geometry, at = source.attributes.position, kept = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i + 2 < at.count; i += 3) {
    a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2);
    normal.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const facing = normal.dot(up);
    if (facing > .5) kept.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    // A sheet with no thickness that was laid face down is turned over.
    else if (flat && facing < -.5) kept.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  }
  if (source !== geometry) source.dispose();
  if (!kept.length) return null;
  const sheet = new THREE.BufferGeometry();
  sheet.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
  sheet.computeVertexNormals();
  return sheet;
}

/** The colour of deep water of the hue a model painted its sheet: sky blue stays blue, pond green stays green, and `murky` water the olive of a swamp. */
export function deepWaterColor(color, { murky = false } = {}) {
  const hsl = color?.isColor ? hslOf(color) : null;
  if (!hsl || hsl.s < .08) return new THREE.Color(murky ? 0x2c3a1c : 0x0d5f6e);
  return murky ? new THREE.Color().setHSL(Math.min(.5, Math.max(.2, hsl.h)), .42, .15, THREE.SRGBColorSpace)
    : new THREE.Color().setHSL(Math.min(.61, Math.max(.4, hsl.h)), .78, .24, THREE.SRGBColorSpace);
}

// A swamp is still and clouded: the bed is lost within a stride.
const MURKY_WATER = { waves: .05, clarity: .7 };

/**
 * Puts a real water surface over every sheet that stands for water under
 * `root`. A second sheet lying on the first (a painted foam or caustics
 * layer) is dropped: the surface has its own. Returns how many were made.
 */
export function upgradeWater(root, { strict = false, wet = false } = {}) {
  const sheets = findWaterSheets(root, { strict, wet }), made = [], falls = [];
  const place = (water, node, name) => {
    water.name = name;
    water.position.copy(node.position); water.quaternion.copy(node.quaternion); water.scale.copy(node.scale);
    water.receiveShadow = true; water.renderOrder = node.renderOrder;
    node.parent.add(water);
    retire(node, 'water');
  };
  for (const { node, box, material, murky, lie } of sheets) {
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3()), unit = Math.max(1e-6, node.matrixWorld.getMaxScaleOnAxis());
    const color = deepWaterColor(material?.color, { murky });
    if (lie?.kind === 'fall') {
      // The sheet as it was drawn, falling. Where it lies is said in its own coordinates, in which it is kept.
      const into = node.matrixWorld.clone().invert(), lip = lie.lip.clone().applyMatrix4(into);
      const far = (direction, length) => lie.lip.clone().addScaledVector(direction, length).applyMatrix4(into).sub(lip);
      const down = far(lie.down, lie.length), across = far(lie.across, lie.width);
      // A fall drawn as one flat upright sheet is given the depth falling water has: sheets of it, one behind another, cut
      // finely enough to curve clear of the rock. Any other shape (a curved curtain, a chute down a slope) is kept as drawn.
      const deep = lie.tilt >= UPRIGHT && lie.thick <= Math.max(lie.width, lie.length) * .01 + 1e-4 * unit;
      // A fall painted white or pale says nothing of the water it falls from.
      const fall = fallingWater(deep ? fallSheet({ lip, down, across }) : node.geometry, { color: material?.color?.isColor && hslOf(material.color).l < .7 ? color : deepWaterColor(null), lip, down, across, width: across.length(), height: down.length() });
      fall.userData.sharp = true;
      if (deep) fall.userData.deep = true;
      place(fall, node, node.name ? `${node.name}_fall` : 'Waterfall');
      falls.push({ fall, lie });
      made.push({ box, size, fall: true });
      continue;
    }
    // The same water drawn twice covers about the same area at about the same level. A pond on an island in the sea is its own water.
    const over = !lie && made.find(done => !done.fall && done.box.min.x <= centre.x && done.box.max.x >= centre.x && done.box.min.z <= centre.z && done.box.max.z >= centre.z
      && size.x >= done.size.x * .5 && size.z >= done.size.z * .5 && Math.abs(done.box.max.y - box.max.y) <= Math.max(size.x, size.z) * .015 + 1e-3);
    if (over) { retire(node, 'water'); continue; }
    const sheet = sheetOver(node, { facing: lie?.normal });
    if (!sheet) continue;
    // A river is as rough as it is wide, not as it is long: a strip of water carries ripples, where a sea of the
    // same length would carry a swell. Its breadth is its area over its length.
    const reach = lie ? lie.length : Math.max(size.x, size.z), breadth = (lie ? lie.width : sheetCover(node) * size.x * size.z / Math.max(reach, 1e-6)) / unit;
    const narrow = reach / unit >= breadth * 3 ? { wavelength: Math.min(16, Math.max(.08, breadth * .3)), waves: .2, clarity: Math.min(8, Math.max(.4, breadth * .35)) } : {};
    // Down a slope it runs: faster and whiter the steeper it lies, carrying its ripples the way it goes.
    const pace = lie ? Math.min(3.5, .5 + 5 * Math.sin(lie.tilt)) : 0, way = lie ? new THREE.Vector2(lie.down.x, lie.down.z).normalize() : null;
    const running = lie ? { flow: [way.x * pace, way.y * pace], rapids: Math.min(1, Math.max(0, (lie.tilt - .07) / .3)), sloped: true, direction: [way.x, way.y], waves: .12 } : {};
    const water = waterSurface(sheet, { color, ...(murky ? MURKY_WATER : {}), ...narrow, ...running });
    if (murky) water.userData.murky = true;
    if (lie) {
      // It lies on the hillside like a rug, so it is given the depth of a stream, and keeps to the sheet it was drawn as.
      water.userData.flow = { tilt: +lie.tilt.toFixed(4) };
      waterUniforms(water.material).uWaterHeave.value.set(0, 0, 0, 0);
      supposeBed(water, { basin: waterClarity(water) * .6 });
    }
    place(water, node, node.name ? `${node.name}_surface` : 'Water');
    made.push({ box, size });
  }
  joinWater(root);
  if (falls.length) churn(root, falls);
  return made.length;
}

// Where a waterfall comes down into level water, the water under it is white with air: the surface it falls into
// is told where, and draws its own foam there.
function churn(root, falls) {
  root.updateWorldMatrix(true, true);
  const pools = [], solids = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root) || node.name === 'water_horizon') return;
    if (waterUniforms(single(node))) { if (!node.userData?.flow) pools.push({ node, box: boxOf(node.geometry, node.matrixWorld) }); return; }
    if (!node.isInstancedMesh && !node.userData?.isWaterfall && !node.userData?.excludeFromBBox && !node.userData?.cover) solids.push(boxOf(node.geometry, node.matrixWorld));
  });
  for (const { fall, lie } of falls) {
    const foot = lie.lip.clone().addScaledVector(lie.down, lie.length), drop = lie.length * Math.abs(lie.down.y), reach = lie.width * .5;
    const pool = pools.filter(({ box }) => box.min.x - reach <= foot.x && box.max.x + reach >= foot.x && box.min.z - reach <= foot.z && box.max.z + reach >= foot.z
      && box.max.y >= foot.y - drop * .15 - 1e-3 && box.max.y <= foot.y + drop * .5).sort((a, b) => b.box.max.y - a.box.max.y)[0];
    // A fall that drops free comes clear of the rock: towards the water it falls into, or else away from whatever
    // stands behind it. Where neither side is the open one it hangs where it was drawn.
    if (fall.userData.deep) {
      const facing = new THREE.Vector3(lie.normal.x, 0, lie.normal.z);
      if (facing.lengthSq() > 1e-8) {
        facing.normalize();
        const middle = lie.lip.clone().addScaledVector(lie.down, lie.length * .5), probe = Math.max(.6, lie.width * .12);
        const behind = sign => { const at = middle.clone().addScaledVector(facing, sign * probe); return solids.filter(box => box.containsPoint(at)).length; };
        const open = pool ? facing.dot(pool.box.getCenter(new THREE.Vector3()).sub(foot)) : 0, front = behind(1), back = behind(-1);
        const sign = front !== back ? (front < back ? 1 : -1) : Math.abs(open) > probe ? Math.sign(open) : 0;
        if (sign) faceFall(fall, facing.multiplyScalar(sign), Math.min(1.3, .45 + .07 * drop));
      }
    }
    if (!pool) continue;
    // White all along the line the fall lands on, spreading further the further the water has fallen; a thin thread from a height does not whiten a lake.
    const metre = Math.max(1e-6, pool.node.matrixWorld.getMaxScaleOnAxis()), radius = Math.min(14 * metre, Math.max(.5 * metre, Math.min(drop * .4, lie.width * 1.5 + metre)));
    if (churnWater(pool.node, new THREE.Vector3(foot.x, pool.box.max.y, foot.z), radius, { along: lie.across, half: lie.width * .5 })) fall.userData.pool = true;
  }
}

// The least a thing measures each way, in metres, to be land a swell can break on when nothing says it is ground:
// a boat, a jetty or a buoy stands in the water without being a shore.
const LAND_ACROSS = 10;

/**
 * Sounds every water under `root` that has surf: tells it how deep it is off
 * its shores, so its swell breaks on the land and nowhere else. Land is what
 * the scene made as ground or rock, and anything else wide enough to be a
 * shore; what floats or stands in the water on legs is not. Call it once the
 * land has its shape, and again when that changes. Returns how many waters
 * were sounded.
 */
export function soundSeas(root) {
  root.updateWorldMatrix(true, true);
  const seas = [], lands = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    const uniforms = waterUniforms(single(node));
    if (uniforms) { if (uniforms.uWaterBedMap?.value && uniforms.uWaterFoam.value.y > 0 && node.name !== 'water_horizon') seas.push(node); return; }
    if (node.isInstancedMesh || node.userData?.isWaterfall || node.userData?.excludeFromBBox || node.userData?.cover) return;
    lands.push({ node, box: worldBox(node) });
  });
  let sounded = 0;
  for (const sea of seas) {
    const unit = Math.max(1e-6, sea.matrixWorld.getMaxScaleOnAxis()), water = boxOf(sea.geometry, sea.matrixWorld), level = water.max.y;
    // Room off the shores for the swell to gather, and for a supposed shelf to fall away to deep water before the map ends.
    const reach = waterUniforms(sea.material).uWaterFoam.value.y * 2 * unit, room = Math.max(25, waterUniforms(sea.material).uWaterBed.value.w * 3) * unit;
    const shores = lands.filter(({ node, box }) => box.min.y <= level && box.max.y >= level - reach * 3
      && box.max.x >= water.min.x && box.min.x <= water.max.x && box.max.z >= water.min.z && box.min.z <= water.max.z
      && (node.userData?.landform || node.userData?.groundFrom || Math.min(box.max.x - box.min.x, box.max.z - box.min.z) >= LAND_ACROSS * unit));
    if (!shores.length) continue;
    // The stretch to sound: the water's shores, with room off them for the swell to gather, and no more of the open sea than that.
    const over = new THREE.Box3();
    for (const { box } of shores) over.union(box);
    const min = [Math.max(water.min.x, over.min.x - room), Math.max(water.min.z, over.min.z - room)], max = [Math.min(water.max.x, over.max.x + room), Math.min(water.max.z, over.max.z + room)];
    const size = [max[0] - min[0], max[1] - min[1]];
    if (!(size[0] > 0) || !(size[1] > 0)) continue;
    const survey = createSurvey(min, size, { cells: BED_CELLS * 2, finest: 0 });
    for (const { node } of shores) surveyMesh(survey, node);
    // The coast the shallows run along is the land's: a boat, a pier or a buoy has none round it.
    const coast = createSurvey(min, size, { cells: BED_CELLS * 2, finest: 0 });
    for (const { node } of shores) if ((node.userData?.landform || node.userData?.groundFrom || node.userData?.rockFrom) && !any(named(node, root), NOT_SHORE)) surveyMesh(coast, node);
    if (soundWater(sea, { min, size }, (x, z) => topAt(survey, x, z) ?? -Infinity, (x, z) => topAt(coast, x, z) ?? -Infinity)) sounded++;
  }
  return sounded;
}

/**
 * Makes one sheet of water that was laid as tiles. A sea is as often a grid
 * of planes, or four strips around an island, as it is one sheet; each tile
 * alone is a square of water with an edge to it, and none of them lies around
 * the land. Level rectangles of the same water that touch are laid again as
 * the one rectangle over all of them, where that floods nothing: whatever the
 * tiles left uncovered has to be land that stands out of the water. Returns
 * how many sheets were made of tiles.
 */
export function joinWater(root) {
  root.updateWorldMatrix(true, true);
  const tiles = [], solids = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    const uniforms = waterUniforms(single(node));
    if (!uniforms) { if (!node.userData?.excludeFromBBox && !node.userData?.cover && !node.userData?.isWaterfall) solids.push({ node, box: worldBox(node) }); return; }
    if (node.name === 'water_horizon' || node.getObjectByName('water_horizon') || node.userData.excludeFromBBox || node.userData.flow || uniforms.uWaterBed.value.w !== 0) return;
    const box = boxOf(node.geometry, node.matrixWorld), size = box.getSize(new THREE.Vector3());
    // A tile is a level rectangle: it fills its box.
    if (!(size.x > 0 && size.z > 0) || size.y > Math.max(size.x, size.z) * 1e-3 || sheetCover(node) < .97) return;
    tiles.push({ node, box, size, tint: uniforms.uWaterTint.value, group: tiles.length });
  });
  if (tiles.length < 2) return 0;
  // The same water: at one level, of one colour, and touching, edge to edge or corner to corner.
  const lead = tile => { while (tiles[tile.group] !== tile) tile = tiles[tile.group]; return tile; };
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) {
    const a = tiles[i], b = tiles[j], least = Math.min(a.size.x, a.size.z, b.size.x, b.size.z), reach = Math.max(1e-4, least * .03);
    if (Math.abs(a.box.max.y - b.box.max.y) > Math.max(1e-4, least * .002) || Math.hypot(a.tint.r - b.tint.r, a.tint.g - b.tint.g, a.tint.b - b.tint.b) > .03) continue;
    if (Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x) > reach || Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z) > reach) continue;
    const first = lead(a), second = lead(b);
    if (first !== second) second.group = tiles.indexOf(first);
  }
  const groups = new Map();
  for (const tile of tiles) { const first = lead(tile); if (!groups.has(first)) groups.set(first, []); groups.get(first).push(tile); }
  let joined = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const all = new THREE.Box3(), level = Math.max(...group.map(tile => tile.box.max.y));
    for (const tile of group) all.union(tile.box);
    const size = all.getSize(new THREE.Vector3()), reach = Math.min(...group.map(tile => Math.min(tile.size.x, tile.size.z))) * .03;
    // What the tiles do not cover, on a grid over all of them: land that stands out of the water there keeps it dry.
    const N = 24, open = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = all.min.x + (i + .5) / N * size.x, z = all.min.z + (j + .5) / N * size.z;
      if (!group.some(({ box }) => box.min.x - reach <= x && box.max.x + reach >= x && box.min.z - reach <= z && box.max.z + reach >= z)) open.push({ x, z, i, j, top: -Infinity });
    }
    if (open.length) {
      const cell = new Map(open.map(spot => [spot.i * N + spot.j, spot]));
      for (const solid of solids) {
        const { box, node } = solid;
        if (box.max.y <= level || box.max.x < all.min.x || box.min.x > all.max.x || box.max.z < all.min.z || box.min.z > all.max.z) continue;
        if (node.isInstancedMesh || node.isSkinnedMesh) continue;
        // The height of the mesh over each open spot its triangles lie over.
        eachTriangle(node, (a, b, c) => {
          const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - all.min.x) / size.x * N - .5)), i1 = Math.min(N - 1, Math.floor((Math.max(a.x, b.x, c.x) - all.min.x) / size.x * N - .5));
          const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - all.min.z) / size.z * N - .5)), j1 = Math.min(N - 1, Math.floor((Math.max(a.z, b.z, c.z) - all.min.z) / size.z * N - .5));
          for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const spot = cell.get(i * N + j);
            if (!spot) continue;
            const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
            if (Math.abs(d) < 1e-12) continue;
            const u = ((b.z - c.z) * (spot.x - c.x) + (c.x - b.x) * (spot.z - c.z)) / d, v = ((c.z - a.z) * (spot.x - c.x) + (a.x - c.x) * (spot.z - c.z)) / d, w = 1 - u - v;
            if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
            spot.top = Math.max(spot.top, u * a.y + v * b.y + w * c.y);
          }
        });
      }
    }
    if (open.filter(spot => !(spot.top > level)).length > N * N * .04) continue;
    // The largest tile says how the sheet lies; the sheet is made for the size of the whole.
    const keep = group.reduce((best, tile) => (tile.size.x * tile.size.z > best.size.x * best.size.z ? tile : best)).node;
    const into = keep.matrixWorld.clone().invert(), across = new THREE.Box3();
    for (const [x, z] of [[all.min.x, all.min.z], [all.max.x, all.min.z], [all.max.x, all.max.z], [all.min.x, all.max.z]]) across.expandByPoint(new THREE.Vector3(x, level, z).applyMatrix4(into));
    const sheet = sheetOver(keep, { whole: true, across });
    if (!sheet) continue;
    const tint = waterUniforms(keep.material).uWaterTint.value, murky = group.every(tile => tile.node.userData.murky);
    const water = waterSurface(sheet, { color: tint.clone().multiplyScalar(5), ...(murky ? MURKY_WATER : {}) });
    water.name = keep.name || 'Water';
    water.position.copy(keep.position); water.quaternion.copy(keep.quaternion); water.scale.copy(keep.scale);
    water.receiveShadow = true; water.renderOrder = keep.renderOrder;
    if (murky) water.userData.murky = true;
    water.userData.joined = group.length;
    keep.parent.add(water);
    for (const tile of group) retire(tile.node, 'tile');
    joined++;
  }
  return joined;
}

// Things that stand in the sea without being land: no beach runs out from a hull or a pier.
const NOT_SHORE = new Set(['boat', 'ship', 'raft', 'canoe', 'kayak', 'barge', 'yacht', 'vessel', 'hull', 'buoy', 'pier', 'dock', 'jetty', 'bridge', 'platform', 'rig', 'wreck', 'crate', 'barrel',
  'post', 'pile', 'piling', 'pillar', 'tower', 'lighthouse', 'bateau', 'navire', 'pont', 'ponton', 'quai', 'phare']);
// A floor that says it is the sea's own may be laid wider than the sheet over it.
const SEA_FLOORS = new Set(['seabed', 'seafloor', 'oceanfloor']), SEAS = new Set(['sea', 'ocean', 'underwater', 'mer', 'marin']), FLOORS = new Set(['floor', 'bed', 'bottom', 'fond']);
const seaFloor = names => any(names, SEA_FLOORS) || (any(names, SEAS) && any(names, FLOORS));
const worldBox = node => {
  if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); if (node.boundingBox) return new THREE.Box3().copy(node.boundingBox).applyMatrix4(node.matrixWorld); }
  return boxOf(node.geometry, node.matrixWorld);
};
// Everything shown under `root`, sorted into water and the rest.
function sortWater(root) {
  root.updateWorldMatrix(true, true);
  const solids = [], waters = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.userData?.excludeFromBBox || node.userData?.isWaterfall || !shown(node, root)) return;
    if (waterUniforms(single(node))) waters.push(node); else solids.push({ node, box: worldBox(node) });
  });
  return { solids, waters };
}
// Every triangle of a mesh, in the world. Very dense meshes are sampled.
function eachTriangle(node, visit) {
  const geometry = node.geometry, at = geometry.attributes.position, index = geometry.index, count = (index ? index.count : at.count) / 3 | 0, step = Math.max(1, Math.ceil(count / 120000));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < count; i += step) {
    a.fromBufferAttribute(at, index ? index.getX(i * 3) : i * 3).applyMatrix4(node.matrixWorld);
    b.fromBufferAttribute(at, index ? index.getX(i * 3 + 1) : i * 3 + 1).applyMatrix4(node.matrixWorld);
    c.fromBufferAttribute(at, index ? index.getX(i * 3 + 2) : i * 3 + 2).applyMatrix4(node.matrixWorld);
    visit(a, b, c);
  }
  return step;
}
/**
 * How much of its bounding rectangle a level sheet covers, 0 to 1: all of it
 * for a plane, three quarters for a disc, a small part for a river that winds
 * across a level or a moat around a keep. What a sheet's box holds is under
 * that water only where the sheet fills its box.
 */
export function sheetCover(node) {
  if (node.geometry.type === 'PlaneGeometry') return 1;
  const box = boxOf(node.geometry, node.matrixWorld), size = box.getSize(new THREE.Vector3());
  if (!(size.x > 0 && size.z > 0)) return 0;
  // Faces that look up and faces that look down are counted apart: a slab of water has both, and is one surface.
  let up = 0, down = 0;
  const step = eachTriangle(node, (a, b, c) => { const area = ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2; if (area > 0) up += area; else down -= area; });
  return Math.min(1, Math.max(up, down) * step / (size.x * size.z));
}
// The least of its box a sheet covers and still lies over what the box holds: a three-cornered sea covers half.
const COVERS = .45;
// The part of a solid that stands out of water at `level`: its whole box when all of it does, and otherwise the box of
// what is left of it above the waterline. A terrain that dips under the sea towards its edges is an island, though its
// box reaches the rim of the sheet.
function standsOut(node, box, level) {
  if (box.min.y >= level || node.isInstancedMesh || node.isSkinnedMesh) return box;
  const out = new THREE.Box3(), cut = new THREE.Vector3();
  const cross = (p, q) => { if ((p.y > level) !== (q.y > level)) out.expandByPoint(cut.lerpVectors(p, q, (level - p.y) / (q.y - p.y))); };
  eachTriangle(node, (a, b, c) => {
    if (a.y <= level && b.y <= level && c.y <= level) return;
    for (const point of [a, b, c]) if (point.y > level) out.expandByPoint(point);
    cross(a, b); cross(b, c); cross(c, a);
  });
  return out.isEmpty() ? box : out;
}
// Level on top: a slab, a disc or an untouched sheet, not a heightfield whose hills happen to stop under the surface.
const flatTopped = (node, box) => {
  const type = node.geometry.type, size = box.getSize(new THREE.Vector3());
  if (node.isInstancedMesh || node.isSkinnedMesh) return false;
  return type === 'BoxGeometry' || type === 'CylinderGeometry' || ((type === 'PlaneGeometry' || type === 'CircleGeometry') && size.y <= Math.max(size.x, size.z) * 1e-3);
};
// Where a solid with upright sides meets the water: a circle for a drum or a cone, a rectangle for a block. Null for any other
// shape, whose own flanks run down into the water and are the shore already.
function footprint(node, box, level) {
  const type = node.geometry.type, q = node.geometry.parameters ?? {}, size = box.getSize(new THREE.Vector3()), matrix = node.matrixWorld;
  if (node.isInstancedMesh || node.isSkinnedMesh) return null;
  // Land that was given an outline of its own says what rectangle fits inside its shore.
  const shore = node.geometry.userData?.shore;
  if (shore) {
    const [middle, across, along] = shore.map(spot => new THREE.Vector3().fromArray(spot).applyMatrix4(matrix));
    return { at: middle.clone().setY(level), width: middle.distanceTo(across) * 2, depth: middle.distanceTo(along) * 2, along: across.sub(middle).setY(0).normalize() };
  }
  const up = new THREE.Vector3().setFromMatrixColumn(matrix, 1);
  if (Math.abs(up.y) < up.length() * .97) return null;
  if (type === 'CylinderGeometry' || type === 'ConeGeometry') {
    const top = type === 'ConeGeometry' ? 0 : q.radiusTop ?? 1, bottom = type === 'ConeGeometry' ? q.radius ?? 1 : q.radiusBottom ?? 1, widest = Math.max(top, bottom, 1e-6);
    const t = Math.min(1, Math.max(0, (level - box.min.y) / Math.max(size.y, 1e-6)));
    return { at: box.getCenter(new THREE.Vector3()).setY(level), radius: Math.max(size.x, size.z) / 2 * (up.y > 0 ? bottom + (top - bottom) * t : top + (bottom - top) * t) / widest };
  }
  if (type !== 'BoxGeometry') return null;
  const along = new THREE.Vector3().setFromMatrixColumn(matrix, 0), across = new THREE.Vector3().setFromMatrixColumn(matrix, 2);
  return { at: box.getCenter(new THREE.Vector3()).setY(level), width: (q.width ?? 1) * along.length(), depth: (q.depth ?? 1) * across.length(), along: along.setY(0).normalize() };
}

/**
 * Finds the water that is a sea: a surface the land of the scene stands
 * inside, with nothing above the water reaching as far as its edge. Each is
 * carried on to the horizon and left out of the scene's bounds, so the level
 * is framed on its land. Land is what stands out of the water: a floor laid
 * under the whole sea does not make it a pool. Where such a floor lies just
 * under the surface it is hidden, for it would come up through every trough
 * and turn the sea to foam, and where the land drops sheer into the water
 * (a drum or a block for an island) sand is supposed to fall away from its
 * shore. Returns how many seas were opened.
 */
export function openSeas(root, { reach = 3000 } = {}) {
  const { solids, waters } = sortWater(root);
  let opened = 0;
  for (const sea of waters) {
    if (sea.name === 'water_horizon' || sea.getObjectByName('water_horizon') || sea.userData.flow) continue;
    const box = boxOf(sea.geometry, sea.matrixWorld), size = box.getSize(new THREE.Vector3()), margin = Math.min(size.x, size.z) * .02, slack = Math.min(size.x, size.z) * .1;
    const level = box.max.y, unit = Math.max(1e-6, sea.matrixWorld.getMaxScaleOnAxis()), land = new THREE.Box3(), world = box.clone(), dry = [], beds = [];
    // A river that winds from corner to corner has the whole level in its box and is no sea.
    if (sheetCover(sea) < COVERS) continue;
    for (const solid of solids) {
      world.union(solid.box);
      if (solid.box.max.y > level + Math.max(size.x, size.z) * 1e-4) { const out = standsOut(solid.node, solid.box, level); land.union(out); dry.push({ ...solid, out }); } else beds.push(solid);
    }
    // A sea lies around all there is: clear of what stands in it, and over whatever is under it. A pond on a plateau,
    // a pool on a roof and the surf along a beach each have ground reaching out from under them, and stay where they
    // end; only a floor named as the sea's own may reach further than the sheet.
    const within = (other, give) => box.min.x - give <= other.min.x && box.max.x + give >= other.max.x && box.min.z - give <= other.min.z && box.max.z + give >= other.max.z;
    const around = (land.isEmpty() || within(land, -margin)) && beds.every(bed => within(bed.box, slack) || seaFloor(named(bed.node, root)));
    // The four sides of the sheet, as [axis, sign]. Something lies beyond a side when it reaches out past it there.
    const SIDES = [['x', -1], ['x', 1], ['z', -1], ['z', 1]];
    const past = (other, [axis, sign]) => (sign > 0 ? other.max[axis] - box.max[axis] : box.min[axis] - other.min[axis]) > slack;
    const beyond = side => [...dry.map(solid => solid.box), ...beds.filter(bed => !seaFloor(named(bed.node, root))).map(bed => bed.box)].filter(other => past(other, side));
    let open = SIDES.map(() => true);
    if (!around) {
      // Or it is the sea off a coast: it takes one whole side of the level, with nothing beyond that side and no land
      // standing along it, runs a good way in from there, and lies at the foot of the scene, not on a roof.
      const least = Math.max(4 * unit, Math.min(size.x, size.z) * .04), all = world.getSize(new THREE.Vector3());
      const shore = dry.filter(({ node, out }) => Math.min(out.max.x - out.min.x, out.max.z - out.min.z) >= least && !any(named(node, root), NOT_SHORE));
      const clear = SIDES.map(side => {
        const [axis, sign] = side, across = axis === 'x' ? 'z' : 'x', band = size[axis] * .1;
        if (beyond(side).length || Math.min(box.max[across], world.max[across]) - Math.max(box.min[across], world.min[across]) < all[across] * .9 || size[axis] < all[axis] * .25) return false;
        return shore.every(({ out }) => (sign > 0 ? box.max[axis] - out.max[axis] : out.min[axis] - box.min[axis]) >= band);
      });
      if (!clear.some(Boolean) || level - world.min.y > all.y * .5 || sea.geometry.type === 'RingGeometry') continue;
      // It runs on through every side, unless ground that lies lower than the water reaches out past one: the dry
      // sand a sheet was stopped short of would be flooded.
      const flooded = SIDES.map(side => beyond(side).some(other => other.max.y <= level + least * .1));
      if (flooded.some(Boolean)) open = SIDES.map((side, i) => !flooded[i] && !beyond(side).length);
      if (!open.some(Boolean)) continue;
    }
    // Only a rectangle or a disc can be carried on. Water laid over a block, a polygon or a cut-up slab is the
    // sea all the same, and is laid again as the sheet over all it covered.
    if (!['PlaneGeometry', 'RingGeometry'].includes(sea.geometry.type)) { const sheet = sheetOver(sea, { whole: true }); if (sheet) relayWater(sea, sheet); }
    // The sides it runs on through, in the sheet's own axes.
    const sides = {};
    if (open.some(side => !side)) {
      const closed = SIDES.filter((side, i) => !open[i]), axes = [0, 1, 2].map(axis => new THREE.Vector3().setComponent(axis, 1).transformDirection(sea.matrixWorld));
      let aligned = true;
      for (const [axis, sign] of closed) {
        const local = axes.findIndex(direction => Math.abs(direction[axis]) > .999);
        if (local < 0) { aligned = false; break; }
        sides[`${'xyz'[local]}${Math.sign(axes[local][axis]) * sign > 0 ? '+' : '-'}`] = false;
      }
      if (!aligned) continue;
    }
    if (!carryToHorizon(sea, reach, { sides })) continue;
    opened++;
    const shoal = (waterSwell(sea) * 1.5 + waterUniforms(sea.material).uWaterFoam.value.x * 2) * unit;
    let sand = null;
    for (const { node, box: under } of beds) {
      const across = Math.min(under.max.x, box.max.x) - Math.max(under.min.x, box.min.x), along = Math.min(under.max.z, box.max.z) - Math.max(under.min.z, box.min.z);
      if (level - under.max.y > shoal || across < size.x * .5 || along < size.z * .5 || !flatTopped(node, under)) continue;
      const color = single(node)?.color;
      if (!sand && color?.isColor && groundKind(color) === 'sand') sand = color.clone();
      retire(node, 'seabed');
    }
    shelve(sea, root, { dry, level, least: Math.max(4 * unit, Math.min(size.x, size.z) * .04), sand });
  }
  return opened;
}

// Sand falls away under the water from each shore of `sea`: the land that stands in it (`dry`, the solids standing out of
// it at `level`), at least `least` across, and not a hull or a pier. The water then shades from the colour of sand over
// the shallows to its own deep colour as it deepens. Returns whether a shelf was supposed.
function shelve(sea, root, { dry, level, least, sand = null }) {
  const shores = dry.filter(({ node, box: stood }) => stood.min.y <= level && Math.min(stood.max.x - stood.min.x, stood.max.z - stood.min.z) >= least && !any(named(node, root), NOT_SHORE))
    .map(({ node, box: stood }) => ({ shape: footprint(node, stood, level), area: (stood.max.x - stood.min.x) * (stood.max.z - stood.min.z) }))
    .filter(shore => shore.shape).sort((a, b) => b.area - a.area);
  return shores.length > 0 && supposeBed(sea, { shelf: waterClarity(sea) * 2.5, shapes: shores.slice(0, 4).map(shore => shore.shape), ...(sand ? { color: sand } : {}) });
}

/**
 * Gives depth to water that was laid on the ground like a rug: a pond drawn
 * as a blue disc a few centimetres above the grass. With nothing under it but
 * the ground it rests on, such a sheet is all shore. Where most of a sheet
 * lies on something, a basin is supposed under it, so its middle is deep and
 * only its banks are shallow. Water with real depth under it, and a sea that
 * was carried to the horizon, are left as they are. Returns how many were dug.
 */
export function settlePonds(root) {
  const { solids, waters } = sortWater(root), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  let dug = 0;
  for (const water of waters) {
    if (water.name === 'water_horizon' || water.getObjectByName('water_horizon') || waterUniforms(water.material).uWaterBed.value.w !== 0) continue;
    const box = boxOf(water.geometry, water.matrixWorld), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3()), span = Math.max(size.x, size.z);
    if (!(span > 0) || size.y > span * .02) continue;
    const unit = Math.max(1e-6, water.matrixWorld.getMaxScaleOnAxis()), lay = Math.max(.15 * unit, span * .03), top = box.max.y;
    let rests = 0;
    for (const [dx, dz] of [[0, 0], [.55, 0], [-.55, 0], [0, .55], [0, -.55], [.4, .4], [-.4, .4], [.4, -.4], [-.4, -.4]]) {
      const x = centre.x + dx * size.x / 2, z = centre.z + dz * size.z / 2;
      const under = solids.filter(({ box: b }) => b.min.x <= x && b.max.x >= x && b.min.z <= z && b.max.z >= z && b.max.y >= top - lay && b.min.y <= top + lay * .2).map(solid => solid.node);
      if (!under.length) continue;
      ray.set(new THREE.Vector3(x, top + lay * .2, z), down); ray.far = lay * 1.2;
      if (ray.intersectObjects(under, false).length) rests++;
    }
    if (rests >= 6 && supposeBed(water, { basin: waterClarity(water) * .6 })) {
      dug++;
      // A sheet a hand above the lawn is at the lawn's depth from far off, and the grass would flash through it.
      water.material.polygonOffset = true; water.material.polygonOffsetFactor = -1; water.material.polygonOffsetUnits = -2;
    }
  }
  return dug;
}

// ── What surrounds a level ───────────────────────────────────────────────────

// How far under the ground of its level a sea laid round it lies, in metres: near enough for the land to come down
// to it as a shore, far enough that no swell washes over the grass.
const SEA_DROP = .3;
// Whether a box lies round a level: over its middle and out past most of its reach on every side.
const surrounds = (box, [x, z], radius) => box.min.x <= x - radius * .6 && box.max.x >= x + radius * .6 && box.min.z <= z - radius * .6 && box.max.z >= z + radius * .6;

/**
 * The sea a backdrop lays round its level, made the level's own before the
 * level is finished: its land then comes down to the water as a shore, reeds
 * and shells are found along it, fish swim in it and it runs on to the
 * horizon, as for a level that was written with its sea. `home` is the level
 * and `backdrop` what was built to surround it, set aside from it (given back
 * as it came). `centre` ([x, z]) and `radius` say where the level stands.
 *
 * A model asked for surroundings draws its sea as a ring that stops short of
 * the level, at the height of the level's own ground, twice, or not at all.
 * So the sheet is laid whole, under the level; it lies a step below the
 * ground the level was drawn on; a second sheet round the level is dropped;
 * and where surroundings that are about the sea (`wanted`: an atoll, a
 * coast) came with none, one is laid. A level that already stands in a sea
 * of its own keeps that one. Returns the water, or null.
 */
export function layBackdropSea(home, backdrop, { centre = [0, 0], radius = 14, wanted = false } = {}) {
  home.updateWorldMatrix(true, true);
  let own = false;
  home.traverse(node => {
    if (own || !node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.name === 'water_horizon' || node.userData?.flow || !waterUniforms(single(node))) return;
    if (surrounds(boxOf(node.geometry, node.matrixWorld), centre, radius)) own = true;
  });
  // The ground the level stands on, as it was drawn: the top of its widest slab.
  const slabs = findPlainGround(home, {}).map(({ node }) => boxOf(node.geometry, node.matrixWorld)).sort((a, b) => (b.max.x - b.min.x) * (b.max.z - b.min.z) - (a.max.x - a.min.x) * (a.max.z - a.min.z));
  const ground = slabs.length ? slabs[0].max.y : null;
  // Looked at where it will stand, among the level's own coordinates.
  home.add(backdrop);
  try {
    const drawn = findWaterSheets(backdrop, { wet: true }).filter(sheet => !sheet.lie && surrounds(sheet.box, centre, radius));
    if (own) { for (const { node } of drawn) retire(node, 'water'); return null; }
    let sheet = drawn[0]?.node ?? null;
    for (const { node } of drawn.slice(1)) retire(node, 'water');
    if (!sheet) {
      if (!wanted) return null;
      const span = Math.max(radius * 4, radius + 120) * 2;
      sheet = new THREE.Mesh(new THREE.PlaneGeometry(span, span), new THREE.MeshStandardMaterial({ color: 0x1f86a8, roughness: .2 }));
      sheet.name = 'sea'; sheet.rotation.x = -Math.PI / 2;
      sheet.position.set(centre[0], (ground ?? 0) - SEA_DROP, centre[1]);
    }
    // Among the level's own things, where it was put (`attach` keeps a thing where it is in the world).
    if (sheet.parent) home.attach(sheet); else { home.add(sheet); sheet.position.applyMatrix4(home.matrixWorld.clone().invert()); }
    sheet.updateWorldMatrix(true, false);
    if (ground !== null) {
      const top = boxOf(sheet.geometry, sheet.matrixWorld).max.y;
      // At the ground's own height it floods the level; metres under it, the level hangs in the air.
      if (top > ground - SEA_DROP * .5 || top < ground - 1) { sheet.position.y -= (top - (ground - SEA_DROP)) / Math.max(1e-6, home.getWorldScale(new THREE.Vector3()).y); sheet.updateWorldMatrix(true, false); }
    }
    const laid = sheetOver(sheet, { whole: true, disc: true });
    if (!laid) return null;
    const water = waterSurface(laid, { color: deepWaterColor(topMaterial(sheet)?.color) });
    water.name = sheet.name || 'sea';
    water.position.copy(sheet.position); water.quaternion.copy(sheet.quaternion); water.scale.copy(sheet.scale);
    water.receiveShadow = true; water.userData.backdropSea = true;
    home.add(water);
    retire(sheet, 'water');
    water.updateWorldMatrix(true, false);
    // The level's own land stands in this sea: sand shelves away from its shores, so the water is pale over the shallows
    // and deepens to its own colour, as it does round any island.
    const level = boxOf(water.geometry, water.matrixWorld).max.y, unit = Math.max(1e-6, water.matrixWorld.getMaxScaleOnAxis());
    const dry = sortWater(home).solids.filter(({ node, box }) => node !== water && !backdrop.getObjectById(node.id) && box.max.y > level).map(solid => ({ ...solid, out: standsOut(solid.node, solid.box, level) }));
    shelve(water, home, { dry, level, least: Math.max(4 * unit, radius * .08) });
    return water;
  } finally { home.remove(backdrop); }
}

/**
 * What a backdrop drew that the sea round its level (`sea`, from
 * layBackdropSea) has made needless or would spoil: a lagoon or a second sea
 * at the level of that sea, which lies there already, and a floor laid just
 * under its surface, which would come up through every trough. Called with
 * the backdrop back in its place, its own water already made. Returns how
 * many things were put away.
 */
export function settleBackdrop(backdrop, sea = null) {
  if (!sea?.geometry) return 0;
  backdrop.updateWorldMatrix(true, true); sea.updateWorldMatrix(true, false);
  const level = boxOf(sea.geometry, sea.matrixWorld).max.y, unit = Math.max(1e-6, sea.matrixWorld.getMaxScaleOnAxis());
  const shoal = Math.max(.5, (waterSwell(sea) * 1.5 + waterUniforms(sea.material).uWaterFoam.value.x * 2) * unit), away = [];
  backdrop.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.isInstancedMesh || node.isSkinnedMesh || node.name === 'water_horizon') return;
    const box = boxOf(node.geometry, node.matrixWorld), size = box.getSize(new THREE.Vector3());
    if (waterUniforms(single(node))) { if (!node.userData.flow && !node.userData.isWaterfall && size.y <= Math.max(size.x, size.z) * .02 && Math.abs(box.max.y - level) <= shoal) away.push([node, 'water']); return; }
    if (box.max.y <= level + 1e-3 && level - box.max.y <= shoal && Math.min(size.x, size.z) >= 20 && flatTopped(node, box)) away.push([node, 'seabed']);
  });
  for (const [node, reason] of away) retire(node, reason);
  return away.length;
}

// ── Ground ───────────────────────────────────────────────────────────────────

const GROUND_WORDS = { grass: ['grass', 'lawn', 'meadow', 'turf', 'herbe', 'pelouse'], sand: ['sand', 'beach', 'dune', 'sable', 'plage'], earth: ['dirt', 'soil', 'mud', 'earth', 'terre'], snow: ['snow', 'neige'] };
const NOT_GROUND = new Set(['floor', 'carpet', 'rug', 'court', 'table', 'roof', 'wall', 'mat', 'felt', 'ceiling', 'deck', 'platform', 'stage', 'screen', 'panel', 'board', 'plate', 'sign', 'flag',
  'cloth', 'leaf', 'leaves', 'foliage', 'canopy', 'crown', 'bush', 'hedge', 'water', 'sea', 'ocean', 'lake', 'pond', 'river', 'road', 'street', 'track', 'tile', 'tiles', 'paint', 'painted']);

// What a level is built on, whatever it is made of: brown land named for what it is is earth, not a timber deck.
const LAND_WORDS = new Set(['ground', 'terrain', 'land', 'island', 'isle', 'islet', 'ile', 'ilot', 'hill', 'mound', 'plateau', 'mainland', 'shoreline', 'sol']);

// How far each photographed ground is pulled towards the colour it replaces.
const GROUND_TINT = { grass: .7, sand: .35, earth: .35, snow: .2 };

/** Metres one tile of photographed ground covers: wide enough that its repeat does not show as a grid from above. */
export const GROUND_TILE = 5;

// Ground the scene drew itself, with MAT.surface('ground' | 'sand' | 'dirt' | 'moss' …): textured, and still the ground.
const DRAWN_GROUND = /^surface:(ground|sand)$/;
const DRAWN_AS = [['forest', /forest|moss|undergrowth|litter|peat|loam|humus/], ['grass', /grass|turf|lawn|meadow|field|pasture/], ['sand', /sand|beach|dune|desert|shore/], ['snow', /snow|neige/]];

/**
 * The ground a material made by MAT.surface stands for, or null when it is
 * not one of the two profiles ground is drawn with. The word the scene asked
 * for says most ("moss" is forest floor, "turf" grass); then its colour, when
 * the scene gave it one; bare earth when nothing says more.
 */
export function drawnGround(material) {
  const profile = DRAWN_GROUND.exec(material?.name ?? '')?.[1];
  if (!profile) return null;
  const asked = String(material.userData?.surfaceAsked ?? '');
  const said = DRAWN_AS.find(([, words]) => words.test(asked))?.[0];
  if (said) return said;
  if (profile === 'sand') return 'sand';
  return (material.color?.isColor ? groundKind(material.color) : null) ?? 'earth';
}

/** The ground a plain colour stands for: grass, sand, earth or snow, or null for anything else. */
export function groundKind(color, names = []) {
  if (any(names, NOT_GROUND)) return null;
  for (const [kind, list] of Object.entries(GROUND_WORDS)) if (names.some(word => list.includes(word))) return kind;
  const hsl = color?.isColor ? hslOf(color) : null;
  if (!hsl) return null;
  if (hsl.l >= .88 && hsl.s <= .25) return 'snow';
  if (hsl.h > .19 && hsl.h < .43 && hsl.s >= .22 && hsl.l > .14 && hsl.l < .68) return 'grass';
  if (hsl.h >= .085 && hsl.h <= .17 && hsl.s >= .22 && hsl.l >= .52 && hsl.l < .88) return 'sand';
  if (hsl.h >= .03 && hsl.h <= .12 && hsl.s >= .18 && hsl.l > .12 && hsl.l < .5) return 'earth';
  return null;
}

/**
 * The broad ground of a level that was painted one flat colour: wide, low in
 * the scene, matte and untextured, in the green of grass, the yellow of sand,
 * the brown of earth or the white of snow. Returns { node, kind } for each.
 * `strict` is for a single object, where a green slab may be a cutting mat:
 * there ground is what is named for it, or, once the object has shown itself
 * to be a small landscape (`landscape`: it held trees or water), what is
 * coloured like it and spans a good part of the piece.
 */
export function findPlainGround(root, { strict = false, landscape = false, scanned = false } = {}) {
  root.updateWorldMatrix(true, true);
  const mood = root.userData?.atmosphere;
  if (mood?.interior || INTERIORS.has(String(mood?.preset ?? mood ?? '').toLowerCase())) return [];
  const scene = new THREE.Box3(), meshes = [], solids = [], waters = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    // Only water that fills its box lies over all the box holds: a river crossing a level drowns none of it.
    if (waterUniforms(single(node))) { if (node.name !== 'water_horizon' && !node.userData.flow && sheetCover(node) >= COVERS) waters.push(boxOf(node.geometry, node.matrixWorld)); return; }
    if (node.userData?.excludeFromBBox) return;
    const box = worldBox(node);
    solids.push(box);
    if (!node.isInstancedMesh && !node.isSkinnedMesh) meshes.push({ node, box });
  });
  // What lies wholly under water is its bed, not the foot of the level: an island is the ground of its scene, not the sea floor.
  const drowned = box => waters.some(water => { const slack = (water.max.x - water.min.x + water.max.z - water.min.z) * .01;
    return box.max.y <= water.max.y && box.min.x >= water.min.x - slack && box.max.x <= water.max.x + slack && box.min.z >= water.min.z - slack && box.max.z <= water.max.z + slack; });
  for (const box of solids) if (!drowned(box)) scene.union(box);
  if (scene.isEmpty()) return [];
  const all = scene.getSize(new THREE.Vector3()), found = [];
  for (const { node, box } of meshes) {
    if (drowned(box)) continue;
    const material = single(node);
    // Ground that already wears its photograph is still the ground, to whoever asks for all of it.
    const worn = scanned ? /^scanned:(grass|sand|earth|snow|forest)$/.exec(material?.name ?? '')?.[1] : null;
    // Ground the scene drew with MAT.surface has a texture, and is ground all the same: it was asked for by that name.
    const drawn = worn ? null : drawnGround(material);
    if (!worn) {
      if (!material?.isMeshStandardMaterial && !material?.isMeshLambertMaterial && !material?.isMeshPhongMaterial) continue;
      if ((!drawn && (material.map || material.normalMap)) || material.transparent || material.transmission > 0 || material.vertexColors || (material.metalness ?? 0) > .3 || (material.roughness ?? 1) < .55 || waterUniforms(material)) continue;
      if (material.emissive?.isColor && (material.emissiveIntensity ?? 1) > .2 && hslOf(material.emissive).l > .05) continue;
    }
    const size = box.getSize(new THREE.Vector3()), wide = Math.min(size.x, size.z);
    // Broad and low: something walked on, not a wall, a roof or a prop. A scene that is itself flat has no roof to mistake.
    const low = all.y <= Math.min(all.x, all.z) * .25 || box.max.y - scene.min.y <= Math.max(all.y * .6, size.y * 1.01);
    if (wide < (strict ? Math.min(all.x, all.z) * .35 : Math.max(4, Math.min(all.x, all.z) * .12)) || size.y > wide * .5 || !low) continue;
    // What the scene asked MAT.surface for is a name as much as the mesh's own: "floor" and "track" are no more ground there
    // than here. Not where it named a ground outright: a forest floor is one.
    const asked = drawn ? String(material.userData?.surfaceAsked ?? '') : '';
    const names = [...named(node, root), ...(asked && !DRAWN_AS.some(([, said]) => said.test(asked)) ? words(asked) : [])], spoken = groundKind(null, names);
    const kind = spoken ?? (worn ? (any(names, NOT_GROUND) ? null : worn) : drawn ? (any(names, NOT_GROUND) ? null : drawn) : groundKind(strict && !landscape ? null : material.color, names));
    // Green is nearly always growth and pale yellow sand. Brown is as often a timber deck and white a paved square:
    // by colour alone those two are taken only as the ground a whole level stands on, never on a single object.
    const base = !strict && size.x >= all.x * .7 && size.z >= all.z * .7 && box.min.y - scene.min.y <= all.y * .1;
    if (!kind || (!spoken && !worn && !drawn && (kind === 'earth' || kind === 'snow') && !base && !(any(words(node.name), LAND_WORDS) && !strict))) continue;
    found.push({ node, kind, size, worn: !!worn });
  }
  return found;
}

/**
 * Gives the plain-coloured ground of a level the photographed surface it
 * stands for, keeping a little of the colour it was painted. `scanned(id,
 * options)` resolves to a bundled material (MAT.scanned). Primitive ground is
 * then laid at its real size by the texel pass; any other shape is tiled here.
 * Returns how many surfaces were changed.
 */
export async function upgradeGround(root, { scanned, strict = false, landscape = false } = {}) {
  if (typeof scanned !== 'function') return 0;
  const found = findPlainGround(root, { strict, landscape }), made = new Map();
  let changed = 0;
  for (const { node, kind, size } of found) {
    // Ground given an outline of its own is laid by the metre like the slab it was.
    const plain = node.material, laid = (['BoxGeometry', 'PlaneGeometry', 'CylinderGeometry', 'ConeGeometry'].includes(node.geometry.type) || node.geometry.userData?.shaped) && node.geometry.attributes.uv;
    const key = `${plain.uuid}:${laid ? '' : `${size.x.toFixed(1)}x${size.z.toFixed(1)}`}`;
    if (!made.has(key)) {
      // A level is laid in real metres. A tabletop landscape is a model of one: its ground is laid a few tiles across the piece,
      // or a single blade of the photograph would be as long as its bench.
      const tile = strict ? Math.min(GROUND_TILE, Math.max(.02, Math.min(size.x, size.z) * .45)) : GROUND_TILE;
      const scan = await Promise.resolve(scanned(kind, laid ? {} : { repeat: [Math.max(1, Math.round(size.x / tile)), Math.max(1, Math.round(size.z / tile))] })).catch(() => null);
      if (scan?.color?.isColor) {
        scan.userData.span = tile; scan.userData.tone = plain.color.getHex();
        // The photograph leans towards the hue that was painted. Grass leans furthest and is lifted a little:
        // the scan of it is half fallen leaves, and what was asked for is a lawn. Ground drawn by MAT.surface in the
        // brown of its profile was given no colour at all.
        const profile = DRAWN_GROUND.exec(plain.name ?? '')?.[1], unpainted = !!profile && plain.color.getHex() === surfaceTone(profile);
        // Asked for as grass and left that brown, it is painted the green a lawn is drawn in; any other keeps its photograph's own.
        const painted = unpainted ? (kind === 'grass' ? new THREE.Color(0x5f9a42) : null) : plain.color;
        scan.color.setRGB(1, 1, 1);
        if (painted) { const peak = Math.max(painted.r, painted.g, painted.b, 1e-3); scan.color.lerp(new THREE.Color(painted.r / peak, painted.g / peak, painted.b / peak), GROUND_TINT[kind] ?? .35); }
        if (kind === 'grass') scan.color.multiplyScalar(1.25);
      }
      made.set(key, scan);
    }
    const scan = made.get(key);
    if (!scan) continue;
    node.material = scan; node.userData.groundFrom = kind;
    changed++;
  }
  return changed;
}

// ── Rocks ────────────────────────────────────────────────────────────────────

const ROCK_WORDS = new Set(['rock', 'rocks', 'boulder', 'boulders', 'stone', 'stones', 'rocher', 'rochers', 'roche', 'roches', 'pierre', 'pierres', 'crag', 'outcrop', 'menhir', 'megalith', 'monolith']);
// Things made of stone, or named after it, that were shaped by a mason and keep their corners.
const NOT_ROCK = new Set(['wall', 'walls', 'floor', 'path', 'road', 'bridge', 'statue', 'pillar', 'column', 'brick', 'bricks', 'slab', 'step', 'steps', 'stair', 'stairs', 'tile', 'tiles', 'bench',
  'altar', 'arch', 'well', 'tower', 'house', 'cobble', 'cobblestone', 'paving', 'tablet', 'tomb', 'grave', 'gravestone', 'tombstone', 'headstone', 'fence', 'pedestal', 'plinth', 'fountain', 'oven',
  'fireplace', 'chimney', 'base', 'foundation', 'platform', 'lintel', 'beam', 'door', 'gate', 'table', 'seat', 'throne', 'obelisk', 'sign', 'lantern', 'lamp', 'bowl', 'basin', 'rim', 'border',
  'kerb', 'curb', 'trim', 'frame', 'roof', 'gem', 'crystal', 'ore', 'mur', 'pont', 'banc', 'marche', 'dalle']);
const ROCK_SHAPES = new Set(['BoxGeometry', 'SphereGeometry', 'IcosahedronGeometry', 'DodecahedronGeometry', 'OctahedronGeometry', 'TetrahedronGeometry']);
const PART_WORDS = new Set(['mesh', 'part', 'piece', 'chunk', 'block', 'box', 'sphere', 'cube', 'ico', 'icosahedron', 'object', 'item', 'big', 'small', 'large', 'grey', 'gray', 'dark', 'mossy']);

/**
 * The boxes and balls under `root` that stand for rocks: named for one, or
 * unnamed inside a group that is, in a plain colour stone could be, and a
 * lump and not a slab. `scale` is the size of a metre. `strict` is for a
 * single object, where only a part that is itself called a rock is one.
 * Returns { node, material } for each.
 */
export function findBlockRocks(root, { strict = false, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [];
  root.traverse(node => {
    const geometry = node.geometry, material = node.isMesh ? single(node) : null;
    if (!material || node.isSkinnedMesh || !geometry?.attributes?.position || !ROCK_SHAPES.has(geometry.type) || geometry.userData?.rock || node.userData?.retired || !shown(node, root)) return;
    if ((!material.isMeshStandardMaterial && !material.isMeshLambertMaterial && !material.isMeshPhongMaterial) || waterUniforms(material)) return;
    if (material.map || material.normalMap || material.transparent || material.transmission > 0 || material.vertexColors || (material.metalness ?? 0) > .5 || (geometry.parameters?.detail ?? 0) > 2) return;
    if (material.emissive?.isColor && (material.emissiveIntensity ?? 1) > .2 && hslOf(material.emissive).l > .05) return;
    const own = [...words(node.name), ...words(material.name)], near = words(node.parent && node.parent !== root ? node.parent.name : '');
    const called = any(own, ROCK_WORDS) || (!strict && any(near, ROCK_WORDS) && !any(near, NOT_ROCK) && own.every(word => PART_WORDS.has(word)));
    const hsl = tone(material);
    if (!called || any(own, NOT_ROCK) || (hsl && hsl.s > .6)) return;
    const size = worldBox(node).getSize(new THREE.Vector3()), big = Math.max(size.x, size.y, size.z), least = Math.min(size.x, size.y, size.z);
    if (!(big > 0) || least < big * .12 || (!strict && (big < .12 * scale || big > 16 * scale))) return;
    found.push({ node, material });
  });
  return found;
}

/**
 * Puts a boulder in the place of every box or ball that stands for a rock,
 * filling the same space and keeping the mesh it was, so whatever the scene
 * does with that mesh it still does. `make` is a rock maker (rocks.js).
 * Returns how many were changed.
 */
export function upgradeRocks(root, { make, strict = false, scale = 1 } = {}) {
  if (typeof make?.geometry !== 'function' || typeof make?.material !== 'function') return 0;
  const found = findBlockRocks(root, { strict, scale });
  if (!found.length) return 0;
  // Stone among trees and grass carries moss and lichen; on bare ground it is bare.
  let green = false;
  root.traverse(node => { if (node.userData?.groundFrom === 'grass' || node.userData?.groundFrom === 'forest' || /^trees_/.test(node.name)) green = true; });
  const place = new THREE.Vector3();
  for (const { node, material } of found) {
    const from = node.geometry;
    from.computeBoundingBox();
    const size = from.boundingBox.getSize(new THREE.Vector3()), centre = from.boundingBox.getCenter(new THREE.Vector3());
    place.setFromMatrixPosition(node.matrixWorld);
    const pick = Math.sin(place.x * 12.9898 + place.y * 4.1414 + place.z * 78.233) * 43758.5453, seed = 1 + Math.floor((pick - Math.floor(pick)) * 6);
    const rock = make.geometry({ size: [size.x, size.y, size.z], seed, metre: node.matrixWorld.getMaxScaleOnAxis() / Math.max(scale, 1e-9) });
    node.geometry = centre.lengthSq() > 1e-10 * size.lengthSq() ? rock.clone().translate(centre.x, centre.y, centre.z) : rock;
    node.material = make.material(material.color, { green });
    node.userData.rockFrom = from.type; node.castShadow = true; node.receiveShadow = true;
  }
  return found.length;
}

// ── Built surfaces ───────────────────────────────────────────────────────────

// What a part is called says what it is made of. The first list of each row is the material itself and holds for any
// scene; the second is things made of it, trusted only in a level or a game, where a part named `bench` is a bench.
const SURFACE_WORDS = [
  ['roofing', ['shingle', 'shingles', 'slate', 'rooftile', 'rooftiles', 'tuile', 'tuiles'], ['roof', 'roofs', 'rooftop', 'toit', 'toiture']],
  ['brick', ['brick', 'bricks', 'brique', 'briques', 'brickwork'], ['chimney', 'cheminee', 'kiln']],
  ['cobblestone', ['cobble', 'cobbles', 'cobblestone', 'cobblestones', 'paving', 'paves'], ['street', 'plaza', 'pavement', 'courtyard', 'path', 'pathway', 'walkway']],
  ['asphalt', ['asphalt', 'tarmac', 'bitume'], ['road', 'highway', 'runway', 'route']],
  ['concrete', ['concrete', 'cement', 'beton'], ['bunker', 'curb', 'kerb', 'sidewalk', 'barrier', 'foundation']],
  ['stone', ['stone', 'stones', 'rock', 'granite', 'masonry', 'pierre', 'roche'], ['rampart', 'battlement', 'ruin', 'ruins', 'keep', 'pillar', 'column', 'plinth', 'well', 'statue', 'tomb', 'altar', 'obelisk']],
  ['plaster', ['plaster', 'stucco', 'render', 'enduit', 'crepi'], ['wall', 'walls', 'facade', 'mur', 'murs', 'gable']],
  ['fabric', ['cloth', 'canvas', 'fabric', 'linen', 'textile', 'tissu', 'toile'], ['canopy', 'awning', 'tent', 'sail', 'curtain', 'tarp', 'tarpaulin', 'parasol', 'blanket', 'cushion', 'pillow', 'mattress', 'sack', 'hammock']],
  ['wood', ['wood', 'wooden', 'timber', 'timbers', 'plank', 'planks', 'lumber', 'bois', 'planche', 'planches'],
    ['beam', 'beams', 'post', 'posts', 'fence', 'crate', 'crates', 'barrel', 'cart', 'wagon', 'table', 'bench', 'stool', 'shelf', 'dock', 'pier', 'jetty', 'signpost', 'ladder', 'stall', 'counter',
      'rafter', 'rafters', 'truss', 'cabin', 'barn', 'shed', 'pallet', 'trough', 'bridge', 'railing', 'stake', 'pole', 'poutre', 'cloture', 'tonneau', 'charrette', 'banc', 'ponton']],
];
// Named for a material and still not a surface of it.
const NOT_SURFACE = new Set(['water', 'glass', 'window', 'pane', 'light', 'lamp', 'glow', 'flame', 'fire', 'smoke', 'cloud', 'sky', 'leaf', 'leaves', 'foliage', 'flag', 'rope', 'metal', 'iron',
  'steel', 'gold', 'crystal', 'gem', 'ice', 'player', 'enemy', 'npc', 'character', 'collectible', 'coin', 'pickup', 'trigger', 'marker', 'helper', 'collider', 'paint', 'painted']);
// Stands that are roofed in cloth: a thin coloured sheet among their parts is the cloth.
const COVERED = new Set(['stall', 'stalls', 'market', 'kiosk', 'booth', 'tent', 'gazebo', 'pavilion', 'marquee', 'bazaar', 'etal', 'marche']);
// The mean linear brightness of a scan of each kind, near enough to keep a part as dark or as pale as it was painted.
const SURFACE_LEVEL = { wood: .34, plaster: .55, stone: .28, brick: .25, roofing: .22, cobblestone: .3, asphalt: .12, concrete: .4, fabric: .18 };
const SURFACE_SHAPES = new Set(['BoxGeometry', 'PlaneGeometry', 'CylinderGeometry', 'RoundedBoxGeometry']);
// Which scan of a family suits a colour: roofs and walls are the surfaces a level is recognised by.
const SURFACE_SCANS = {
  roofing: hsl => hsl.s < .18 ? 'grey_roof_01' : hsl.h < .09 || hsl.h > .93 ? 'roof_tiles_14' : hsl.h < .16 ? 'ceramic_roof_01' : 'grey_roof_01',
  plaster: hsl => hsl.s > .22 && hsl.h > .5 && hsl.h < .7 ? 'blue_plaster_weathered' : hsl.s > .3 && (hsl.h < .06 || hsl.h > .94) ? 'red_plaster_weathered' : hsl.l > .7 ? 'white_stucco' : 'plastered_wall',
  stone: () => 'stacked_stone_wall', brick: hsl => hsl.l > .7 ? 'white_bricks' : hsl.l < .2 ? 'dark_brick_wall' : 'red_brick',
  // A grey weave takes any dye.
  fabric: () => 'poly_wool_herringbone',
  wood: () => 'black_walnut_veneer_01', cobblestone: () => 'cobblestone_floor_01', asphalt: () => 'asphalt_01', concrete: () => 'brushed_concrete',
};

/** What a plain part is built from, by its own name and its parent's, or null. In a single object (`strict`) only the name of a material counts. */
export function surfaceKind(names, { strict = false } = {}) {
  if (any(names, NOT_SURFACE)) return null;
  for (const [kind, materials] of SURFACE_WORDS) if (materials.some(word => names.includes(word))) return kind;
  if (!strict) for (const [kind, , things] of SURFACE_WORDS) if (things.some(word => names.includes(word))) return kind;
  return null;
}

/**
 * The parts under `root` that were painted one plain colour and are plainly
 * built of something: named for it, or, in a level, a brown or dark length of
 * timber. Returns [{ node, kind }]. Metal, glass, anything lit or see-through
 * and anything already textured is left as it was made.
 */
export function findPlainSurfaces(root, { strict = false, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [];
  root.traverse(node => {
    if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh || node.userData?.retired || node.userData?.excludeFromBBox || node.userData?.groundFrom || node.userData?.dressedFrom || !shown(node, root)) return;
    const material = single(node), geometry = node.geometry;
    if (!material?.isMeshStandardMaterial || !geometry?.attributes?.uv || !SURFACE_SHAPES.has(geometry.type)) return;
    if (material.map || material.normalMap || material.vertexColors || material.transparent || material.transmission > 0 || (material.metalness ?? 0) > .4 || waterUniforms(material)) return;
    if (material.emissive?.getHex() > 0 && (material.emissiveIntensity ?? 1) > 0) return;
    if (/^(scanned|surface):/.test(material.name ?? '') || node.userData.isWaterPlane || node.userData.fluid) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const extent = geometry.boundingBox.getSize(new THREE.Vector3());
    const metres = [0, 1, 2].map(i => extent.getComponent(i) * new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i).length()).sort((a, b) => a - b);
    // Too small for its grain to be seen: a nail head gains nothing from a photograph of oak.
    if (metres[2] < .35 * scale) return;
    const own = [...words(node.name), ...words(material.name)], near = words(node.parent && node.parent !== root ? node.parent.name : ''), names = [...own, ...near], hsl = tone(material);
    let kind = surfaceKind(names, { strict });
    // What a part is called itself is a statement. What it belongs to is a hint, and its colour can overrule it:
    // the red sheet over a market stall is its awning, and a blue board on a cart is a painted board.
    if (kind && !strict && hsl && !surfaceKind(own)) {
      const brown = hsl.h > .02 && hsl.h < .13 && hsl.l < .45 && hsl.s < .7, dyed = hsl.s > .35 && hsl.l > .12 && !brown;
      if (dyed && any(near, COVERED) && metres[0] <= Math.max(.12 * scale, metres[1] * .08)) kind = 'fabric';
      else if (kind === 'wood' && dyed && hsl.s > .45) kind = null;
    }
    if (!kind && !strict && hsl && !any(names, NOT_SURFACE)) {
      // A length of timber says so by its shape and colour: long for its section, and brown or stained dark.
      const long = metres[2] >= Math.max(metres[1], 1e-6) * 3 && metres[1] <= .45 * scale && metres[1] > 0;
      const brown = hsl.h > .02 && hsl.h < .13 && hsl.s > .2 && hsl.l > .06 && hsl.l < .5, dark = hsl.l < .11 && hsl.s < .5;
      if (long && (brown || dark)) kind = 'wood';
    }
    if (!kind || !hsl) return;
    // Paint is a decision: a wall may be any colour, but bright red timber or blue stone is paint, and stays paint.
    if (kind !== 'plaster' && kind !== 'roofing' && kind !== 'fabric' && hsl.s > .62 && hsl.l > .2) return;
    if ((kind === 'stone' || kind === 'concrete' || kind === 'cobblestone' || kind === 'asphalt') && hsl.s > .4) return;
    found.push({ node, kind, hsl });
  });
  return found;
}

/**
 * Gives each plainly painted part the photographed surface of what it is built
 * from, leaning towards the colour it was painted and as dark or pale as it
 * was. Parts painted the same share one material. Returns how many changed.
 */
export async function upgradeSurfaces(root, { scanned, strict = false, scale = 1 } = {}) {
  if (typeof scanned !== 'function') return 0;
  const found = findPlainSurfaces(root, { strict, scale }), made = new Map();
  let changed = 0;
  for (const { node, kind, hsl } of found) {
    const plain = node.material, id = SURFACE_SCANS[kind](hsl), key = `${id}:${plain.color.getHexString()}`;
    if (!made.has(key)) {
      const scan = await Promise.resolve(scanned(id, {})).catch(() => null);
      if (scan?.color?.isColor) {
        const peak = Math.max(plain.color.r, plain.color.g, plain.color.b, 1e-3), luma = plain.color.r * .2126 + plain.color.g * .7152 + plain.color.b * .0722;
        // A scan chosen for the colour already has it; the others lean towards the paint.
        const lean = /weathered|roof_tiles|ceramic|red_brick|white_/.test(id) ? .3 : kind === 'wood' ? .45 : kind === 'fabric' ? .9 : .6;
        scan.color.setRGB(1, 1, 1).lerp(new THREE.Color(plain.color.r / peak, plain.color.g / peak, plain.color.b / peak), lean);
        // As bright as it was painted: a strong dye is dark by itself, so the tint's own brightness is taken out before the scan's is.
        const tint = scan.color.r * .2126 + scan.color.g * .7152 + scan.color.b * .0722;
        scan.color.multiplyScalar(Math.min(kind === 'fabric' ? 2.2 : 1.5, Math.max(.3, luma / ((SURFACE_LEVEL[kind] ?? .3) * Math.max(tint, .2)))));
        scan.userData.tone = plain.color.getHex();
      }
      made.set(key, scan);
    }
    const scan = made.get(key);
    if (!scan) continue;
    node.material = scan; node.userData.surfaceFrom = kind;
    changed++;
  }
  return changed;
}

// ── Trees ────────────────────────────────────────────────────────────────────

const isCone = geometry => geometry.type === 'ConeGeometry' || (geometry.type === 'CylinderGeometry'
  && Math.min(geometry.parameters?.radiusTop ?? 1, geometry.parameters?.radiusBottom ?? 1) < .25 * Math.max(geometry.parameters?.radiusTop ?? 1, geometry.parameters?.radiusBottom ?? 1));

function roleOf(node, material, names) {
  const geometry = node.geometry, hsl = tone(material);
  if (!hsl || material.isShaderMaterial) return null;
  // A gem, a lamp or a glass ball is not foliage, whatever its colour.
  const lit = material.emissive?.isColor && (material.emissiveIntensity ?? 1) > .2 && hslOf(material.emissive).l > .05;
  const matte = !(material.transmission > 0) && (material.metalness ?? 0) < .4 && !lit && !(material.transparent && material.opacity < .6);
  const woody = (hsl.h <= .14 || hsl.h >= .97) && hsl.s >= .12 && hsl.l <= .62;
  if ((BLOBS.has(geometry.type) || isCone(geometry)) && matte) {
    const leafy = hsl.h > .14 && hsl.h < .5 && hsl.s >= .18 && hsl.l > .06 && hsl.l < .8;
    if (leafy || any(names, LEAF_WORDS) || (any(names, TREE_WORDS) && !any(names, TRUNK_WORDS) && !woody)) return 'crown';
  }
  if (['CylinderGeometry', 'BoxGeometry', 'CapsuleGeometry'].includes(geometry.type) && !isCone(geometry) && matte) {
    if (woody || any(names, TRUNK_WORDS) || /bark|wood/i.test(material.name ?? '')) return 'wood';
  }
  return null;
}

/**
 * The trees under `root` that are a stick with balls or cones on it. Each is
 * { base: {x, y, z}, height, spread, kind, color, parts } in world space,
 * where parts are the meshes (or instances) that drew it. `strict` asks for a
 * name that says tree, or more than one of them: a single wooden staff with a
 * green knob is not vegetation.
 */
export function findBlobTrees(root, { strict = false, limit = 6000 } = {}) {
  root.updateWorldMatrix(true, true);
  const parts = [], others = [], matrix = new THREE.Matrix4(), totals = new Map();
  let crowded = false;
  root.traverse(node => {
    if (crowded || !node.isMesh || node.isSkinnedMesh || !node.geometry?.attributes?.position || node.userData?.retired || !shown(node, root)) return;
    const material = single(node), names = material ? named(node, root) : [], role = material ? roleOf(node, material, names) : null;
    const count = node.isInstancedMesh ? node.count : 1;
    if (!role) { if (!node.isInstancedMesh) others.push(boxOf(node.geometry, node.matrixWorld).getCenter(new THREE.Vector3())); return; }
    if (parts.length + count > limit) { crowded = true; return; }
    totals.set(node, count);
    for (let index = 0; index < count; index++) {
      if (node.isInstancedMesh) { node.getMatrixAt(index, matrix); matrix.premultiply(node.matrixWorld); } else matrix.copy(node.matrixWorld);
      const box = boxOf(node.geometry, matrix), size = box.getSize(new THREE.Vector3());
      parts.push({ node, index, role, names, box, size, centre: box.getCenter(new THREE.Vector3()), width: Math.max(size.x, size.z), color: material.color, cone: isCone(node.geometry) });
    }
  });
  if (crowded) return [];
  const trunks = parts.filter(part => part.role === 'wood' && part.size.y >= part.width * 1.2).map(trunk => ({ trunk, crowns: [] }));
  if (!trunks.length) return [];
  for (const crown of parts) {
    if (crown.role !== 'crown') continue;
    let best = null, nearest = Infinity;
    for (const tree of trunks) {
      const trunk = tree.trunk, tall = trunk.size.y, away = Math.hypot(crown.centre.x - trunk.centre.x, crown.centre.z - trunk.centre.z);
      if (away >= nearest || away > Math.max(tall * .5, crown.width * .45) || crown.width < trunk.width * 1.3) continue;
      // Over the trunk's foot and up at its top, not a ball lying beside it.
      if (crown.centre.y < trunk.box.min.y + tall * .35 || crown.box.max.y < trunk.box.max.y - tall * .1) continue;
      best = tree; nearest = away;
    }
    best?.crowns.push(crown);
  }
  let trees = [];
  for (const { trunk, crowns: above } of trunks) {
    // A crown is one that sits on the trunk, or on a crown that does: balls are stacked, a balloon is not.
    const reach = box => box.clone().expandByScalar(Math.max(trunk.size.y * .12, 1e-4)), crowns = above.filter(crown => reach(crown.box).intersectsBox(trunk.box));
    for (let grown = true; grown;) {
      grown = false;
      for (const crown of above) if (!crowns.includes(crown) && crowns.some(joined => reach(joined.box).intersectsBox(crown.box))) { crowns.push(crown); grown = true; }
    }
    if (!crowns.length) continue;
    const whole = trunk.box.clone(), canopy = new THREE.Box3();
    for (const crown of crowns) { whole.union(crown.box); canopy.union(crown.box); }
    const height = whole.max.y - trunk.box.min.y, across = canopy.getSize(new THREE.Vector3()), spread = Math.max(across.x, across.z);
    if (!(height > 0) || spread < height * .12 || spread > height * 3) continue;
    // A decorated tree (baubles, fruit, a swing, a house in its branches) is a subject, not scenery: it is kept as made.
    if (others.some(point => canopy.containsPoint(point))) continue;
    // Boughs drawn as more sticks inside the crown go with the tree. A bench under it does not.
    const boughs = parts.filter(part => part.role === 'wood' && part !== trunk && canopy.containsPoint(part.centre));
    const names = [trunk, ...crowns].flatMap(part => part.names), spoken = treeKind(names.join(' ')), mean = new THREE.Color(0, 0, 0);
    for (const crown of crowns) mean.add(crown.color);
    trees.push({
      base: { x: trunk.centre.x, y: trunk.box.min.y, z: trunk.centre.z }, height, spread,
      // The name decides; without one a tree of cones is a conifer.
      kind: spoken !== 'broadleaf' ? spoken : crowns.every(crown => crown.cone) ? 'pine' : 'broadleaf',
      color: mean.multiplyScalar(1 / crowns.length).getHex(), called: any(names, TREE_WORDS) || any(names, LEAF_WORDS) || any(names, TRUNK_WORDS),
      parts: [trunk, ...crowns, ...boughs],
    });
  }
  // An instanced mesh is hidden whole or not at all: trees that would leave some of its instances behind stay as they are.
  for (let again = true; again;) {
    again = false;
    const used = new Map();
    for (const tree of trees) for (const part of tree.parts) used.set(part.node, (used.get(part.node) ?? new Set()).add(part.index));
    const partial = new Set([...used].filter(([node, indices]) => indices.size < totals.get(node)).map(([node]) => node));
    if (partial.size) { const kept = trees.filter(tree => !tree.parts.some(part => partial.has(part.node))); again = kept.length < trees.length; trees = kept; }
  }
  if (strict && trees.length < 2 && !trees.some(tree => tree.called)) return [];
  return trees;
}

/**
 * Grows a tree in place of every ball on a stick under `root`. `plant` is the
 * scene's planter (H.trees). Trees are planted in the root's own space, one
 * group per kind. Returns how many were replaced.
 */
export function upgradeTrees(root, { plant, strict = false } = {}) {
  if (typeof plant !== 'function') return 0;
  const trees = findBlobTrees(root, { strict });
  if (!trees.length) return 0;
  const inverse = root.matrixWorld.clone().invert(), shrink = new THREE.Vector3().setFromMatrixColumn(inverse, 1).length(), kinds = new Map();
  for (const tree of trees) {
    const at = new THREE.Vector3(tree.base.x, tree.base.y, tree.base.z).applyMatrix4(inverse);
    (kinds.get(tree.kind) ?? kinds.set(tree.kind, []).get(tree.kind)).push({ x: at.x, y: at.y, z: at.z, height: tree.height * shrink, color: tree.color });
    for (const part of tree.parts) retire(part.node, 'tree');
  }
  const entry = root.userData?.entry, focus = Number.isFinite(entry?.x) && Number.isFinite(entry?.z) ? { x: entry.x, z: entry.z } : undefined;
  for (const [kind, placements] of kinds) root.add(plant(kind, placements, { focus }));
  return trees.length;
}

// ── Landforms ────────────────────────────────────────────────────────────────

// What is only ever a landform, whatever else its name says: a "cliff wall" is a cliff.
const CLIFF_WORDS = new Set(['cliff', 'cliffs', 'cliffside', 'crag', 'crags', 'bluff', 'mesa', 'butte', 'escarpment', 'scarp', 'canyon', 'gorge', 'ravine', 'mountain', 'mountains', 'mountainside', 'massif', 'precipice', 'bedrock', 'falaise', 'falaises', 'montagne']);
// What is a landform when it is too big or too flat to be a boulder, and nothing says a mason made it.
const MASS_WORDS = new Set(['rock', 'rocks', 'rocky', 'stone', 'outcrop', 'ridge', 'ledge', 'plateau', 'hill', 'hillside', 'mound', 'terrace', 'shelf', 'rocher', 'roche', 'colline']);

/**
 * The blocks under `root` that stand for standing rock: a box or a drum with
 * its flat side up, painted one plain colour stone could be, and named for a
 * cliff, a mesa, a mountain, or for rock when it is too big to be a boulder.
 * `scale` is the size of a metre; `strict` is for a single object, where only
 * what is called a cliff outright is one. Returns { node, material } for each.
 */
export function findLandforms(root, { strict = false, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [];
  root.traverse(node => {
    const geometry = node.geometry, material = node.isMesh ? single(node) : null;
    if (!material || node.isInstancedMesh || node.isSkinnedMesh || !geometry?.attributes?.position || !(geometry.type === 'BoxGeometry' || geometry.type === 'CylinderGeometry') || node.userData?.retired || node.userData?.groundFrom || node.userData?.rockFrom || !shown(node, root)) return;
    if ((!material.isMeshStandardMaterial && !material.isMeshLambertMaterial && !material.isMeshPhongMaterial) || waterUniforms(material)) return;
    if (material.map || material.normalMap || material.transparent || material.transmission > 0 || material.vertexColors || (material.metalness ?? 0) > .5) return;
    if (material.emissive?.isColor && (material.emissiveIntensity ?? 1) > .2 && hslOf(material.emissive).l > .05) return;
    const own = [...words(node.name), ...words(material.name)], sure = any(own, CLIFF_WORDS);
    if (!(sure || (!strict && any(own, MASS_WORDS) && !any(own, NOT_ROCK) && !any(own, NOT_GROUND)))) return;
    // Green and pale yellow are grass and sand, and those are the ground's to make; rock is grey, brown, dark or white.
    const hsl = tone(material), grown = groundKind(material.color, []);
    if (grown === 'grass' || grown === 'sand' || (hsl && hsl.s > .6)) return;
    const size = worldBox(node).getSize(new THREE.Vector3());
    if (Math.min(size.x, size.z) < 3 * scale || size.y < .5 * scale || !slabOf(node, { steep: true })) return;
    found.push({ node, material });
  });
  return found;
}

/**
 * Makes standing rock of every block that stands for it: it takes the stone
 * of a rock maker (rocks.js) and is marked as rock ground, so that the land
 * pass (terrain.js) breaks its top into beds and its sides into a rock face.
 * Returns how many were changed.
 */
export function upgradeLandforms(root, { make, strict = false, scale = 1 } = {}) {
  if (typeof make?.material !== 'function') return 0;
  const found = findLandforms(root, { strict, scale });
  if (!found.length) return 0;
  let green = false;
  root.traverse(node => { if (node.userData?.groundFrom === 'grass' || node.userData?.groundFrom === 'forest' || /^trees_/.test(node.name)) green = true; });
  for (const { node, material } of found) {
    node.userData.groundFrom = 'rock'; node.userData.rockColor = material.color.getHex(); node.userData.rockGreen = green; node.userData.landformFrom = node.geometry.type;
    node.material = make.material(material.color, { green });
    node.castShadow = true; node.receiveShadow = true;
  }
  return found.length;
}

// ── Vehicles ─────────────────────────────────────────────────────────────────

// What a model calls a road vehicle. `car` alone says nothing of the kind: its shape does.
const VEHICLE_WORDS = new Set(['car', 'automobile', 'sedan', 'saloon', 'hatchback', 'coupe', 'suv', 'jeep', 'taxi', 'pickup', 'truck', 'lorry', 'van', 'minivan', 'bus', 'vehicle', 'voiture', 'camion', 'camionnette', 'autobus']);
const PLAIN_VEHICLE = new Set(['car', 'automobile', 'vehicle', 'voiture']);
// Named with one of those words and not one of them: a place for cars, a part of one, or a machine with a body of its
// own that a saloon would be a poor stand-in for.
const NOT_VEHICLE = new Set(['park', 'parking', 'lot', 'garage', 'wash', 'stop', 'station', 'shelter', 'depot', 'lane', 'road', 'sign', 'light', 'lights', 'track', 'tracks', 'bed', 'door', 'doors', 'wheel', 'wheels',
  'seat', 'window', 'roof', 'body', 'chassis', 'bumper', 'toy', 'wreck', 'wrecked', 'burnt', 'burned', 'crushed', 'scrap', 'cart', 'wagon', 'train', 'tram', 'cable', 'carriage', 'tank', 'kart', 'bike', 'boat',
  'food', 'ice', 'tow', 'dump', 'garbage', 'cement', 'mixer', 'monster', 'tanker', 'crane', 'forklift', 'tractor', 'trailer', 'caravan', 'hover', 'flying', 'space', 'futuristic', 'armored', 'armoured', 'military',
  'race', 'racing', 'formula', 'rally', 'buggy', 'limo', 'limousine', 'hearse', 'convertible', 'vintage', 'antique', 'classic', 'steam', 'horse', 'bumper']);
const IN_ENGLISH = { camion: 'truck', camionnette: 'van', autobus: 'bus' };
const WHEEL_WORDS = new Set(['wheel', 'wheels', 'tyre', 'tyres', 'tire', 'tires', 'roue', 'roues']);
// What a stand-in is stacked from. Anything else was modelled, and is kept.
const VEHICLE_SHAPES = new Set(['BoxGeometry', 'RoundedBoxGeometry', 'CylinderGeometry', 'SphereGeometry', 'CapsuleGeometry', 'TorusGeometry', 'PlaneGeometry', 'CircleGeometry']);
// Whether the words of a brief ask for road vehicles, and not for carts.
const TRAFFIC = /\b(cars?|traffic|taxis?|trucks?|lorr(?:y|ies)|vans?|bus(?:es)?|vehicles?|parking|car park|highway|motorway|voitures?|camions?)\b/i;

/**
 * The groups under `root` that stand for a road vehicle: a few boxes with wheels under them, named for a vehicle, or
 * unnamed in a scene whose `brief` asks for traffic and with a wheel at each corner. `scale` is the size of a metre.
 * `strict` is for a single object: there only a named vehicle that is a small part of the object is one, since an
 * object that is itself a car was modelled as its maker meant. Each is { node, parts, box, kind, paint, lit,
 * length, axis, front }: the group, the meshes that drew it, its bounds in the group's own space, and which way it
 * faces along `axis` ('x' or 'z').
 */
export function findBoxVehicles(root, { strict = false, scale = 1, brief = '' } = {}) {
  root.updateWorldMatrix(true, true);
  const found = [], expected = !strict && TRAFFIC.test(String(brief ?? '')), whole = strict ? new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()) : null;
  const inverse = new THREE.Matrix4(), matrix = new THREE.Matrix4(), size = new THREE.Vector3(), centre = new THREE.Vector3(), at = new THREE.Vector3();
  const made = node => { for (let up = node; up && up !== root.parent; up = up.parent) if (up.userData?.vehicle || up.userData?.asAuthored || up.userData?.engineBuilt || up.userData?.fixture || up.userData?.opening) return true; return false; };
  const visit = node => {
    if (node !== root && !node.isMesh && node.children.length && node.visible && !node.userData?.retired && !made(node)) {
      const own = words(node.name), called = any(own, VEHICLE_WORDS) && !any(own, NOT_VEHICLE);
      if ((called || (expected && !own.length)) && consider(node, own, called)) return;
    }
    for (const child of node.children) visit(child);
  };
  const consider = (node, own, called) => {
    const parts = []; let plain = true;
    node.traverse(part => {
      if (part === node || !plain) return;
      if (part.isLight || part.isCamera) return;
      if (!part.isMesh) { if (part.children.length && any(words(part.name), VEHICLE_WORDS)) plain = false; return; }
      if (!part.visible || part.userData?.retired) return;
      if (part.isSkinnedMesh || part.isInstancedMesh || Array.isArray(part.material) || !VEHICLE_SHAPES.has(part.geometry?.type) || part.material?.isShaderMaterial || waterUniforms(part.material)) { plain = false; return; }
      parts.push(part);
    });
    // A handful of plain solids: fewer is a crate, more was modelled with care.
    if (!plain || parts.length < 3 || parts.length > 48) return false;
    inverse.copy(node.matrixWorld).invert();
    const box = new THREE.Box3(), boxes = parts.map(part => { const b = boxOf(part.geometry, matrix.multiplyMatrices(inverse, part.matrixWorld)); box.union(b); return b; });
    box.getSize(size); box.getCenter(centre);
    const axis = size.x > size.z ? 'x' : 'z', across = axis === 'x' ? 'z' : 'x', long = size[axis], wide = size[across], metres = long * node.matrixWorld.getMaxScaleOnAxis() / Math.max(scale, 1e-9);
    if (!(long > 0) || long < wide * 1.35 || size.y > long * .95 || size.y < long * .16) return false;
    if (strict ? Math.max(size.x, size.y, size.z) * node.matrixWorld.getMaxScaleOnAxis() > Math.max(whole.x, whole.y, whole.z) * .6 : metres < 2.2 || metres > 14) return false;
    // Wheels: round, low, and out at the sides.
    const wheels = parts.filter((part, i) => (['CylinderGeometry', 'TorusGeometry'].includes(part.geometry.type) || any(words(part.name), WHEEL_WORDS))
      && boxes[i].getCenter(at).y < box.min.y + size.y * .45 && boxes[i].getSize(at).y < size.y * .7 && Math.abs(boxes[i].getCenter(at)[across] - centre[across]) > wide * .2);
    const sides = new Set(wheels.map(part => Math.sign(boxes[parts.indexOf(part)].getCenter(at)[across] - centre[across]))), ends = new Set(wheels.map(part => Math.sign(boxes[parts.indexOf(part)].getCenter(at)[axis] - centre[axis])));
    // Named, two wheels seen from one side will do; unnamed, it has one at each corner or it is not taken for a car.
    if (called ? wheels.length < 2 : wheels.length < 4 || sides.size < 2 || ends.size < 2) return false;
    // The body is the largest solid that is not a wheel, and its colour is the paint.
    let body = null, most = 0, cabin = null, top = -Infinity, lamps = 0, lampsAt = 0, lit = false;
    parts.forEach((part, i) => {
      if (wheels.includes(part)) return;
      const b = boxes[i], extent = b.getSize(at), volume = extent.x * extent.y * extent.z, names = words(part.name), glow = part.material.emissive?.isColor && (part.material.emissiveIntensity ?? 1) > .2 ? hslOf(part.material.emissive) : null;
      if (volume > most && part.geometry.type !== 'PlaneGeometry') { most = volume; body = part; }
      if (b.max.y > top + 1e-6 && extent[axis] < long * .85 && extent[axis] > long * .15) { top = b.max.y; cabin = b.getCenter(new THREE.Vector3()); }
      // Lamps say which end is which: white or yellow ahead, red behind.
      const along = b.getCenter(at)[axis] - centre[axis], ahead = any(names, new Set(['head', 'headlight', 'headlights', 'headlamp', 'front', 'grille'])) || (glow && glow.l > .05 && (glow.s < .35 || (glow.h > .08 && glow.h < .2)));
      const behind = any(names, new Set(['tail', 'taillight', 'taillights', 'rear', 'brake', 'back'])) || (glow && glow.l > .05 && glow.s >= .35 && (glow.h < .04 || glow.h > .95));
      if (glow && glow.l > .05) lit = true;
      if (Math.abs(along) > long * .3 && (ahead || behind) && !(ahead && behind)) { lamps++; lampsAt += Math.sign(along) * (ahead ? 1 : -1); }
    });
    if (!body || !body.material?.color?.isColor) return false;
    const said = own.filter(word => VEHICLE_WORDS.has(word) && !PLAIN_VEHICLE.has(word)).map(word => IN_ENGLISH[word] ?? word);
    const kind = said.length ? vehicleKind(said.join(' '))
      : metres > 9 ? 'bus' : metres > 6.2 ? 'truck' : size.y > long * .48 ? 'van' : size.y > long * .4 ? 'suv' : 'sedan';
    // Which end is the nose: the lamps say; failing them the cabin, which sits back on a car and forward on a truck.
    const lean = cabin ? cabin[axis] - centre[axis] : 0, forward = ['pickup', 'truck'].includes(kind);
    const front = lamps && lampsAt ? Math.sign(lampsAt) : Math.abs(lean) > long * .04 ? Math.sign(lean) * (forward ? 1 : -1) : 1;
    found.push({ node, parts, box: box.clone(), kind, paint: body.material.color.getHex(), lit, length: metres, axis, front });
    return true;
  };
  visit(root);
  return found;
}

/**
 * Puts a finished vehicle (gen3d/vehicles.js) in the place of every stack of boxes that stands for one: the same
 * length on the same spot, facing the same way, in the same paint. The boxes stay in their group, hidden, and the
 * vehicle joins them there, so whatever drives the group drives the vehicle. Returns how many were changed.
 */
export function upgradeVehicles(root, { strict = false, scale = 1, brief = '' } = {}) {
  const found = findBoxVehicles(root, { strict, scale, brief });
  // A street of them is seen from further off than one car is: the more there are, the lighter each is built.
  const detail = found.length <= 4 ? 'near' : found.length <= 12 ? 'mid' : 'far', place = new THREE.Vector3();
  let changed = 0;
  for (const { node, parts, box, kind, paint, lit, length, axis, front } of found) {
    place.setFromMatrixPosition(node.matrixWorld);
    const pick = Math.sin(place.x * 12.9898 + place.z * 78.233) * 43758.5453;
    let car;
    try { car = vehicle({ kind, length, paint, lights: lit ? 'on' : 'off', detail, seed: 1 + Math.floor((pick - Math.floor(pick)) * 997) }); } catch { continue; }
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    // As long as what it stands for, whatever a metre is in this group, and on the ground the boxes stood on.
    car.scale.setScalar(size[axis] / car.userData.vehicle.length);
    car.position.set(centre.x, box.min.y, centre.z);
    car.rotation.y = axis === 'z' ? (front > 0 ? 0 : Math.PI) : (front > 0 ? Math.PI / 2 : -Math.PI / 2);
    car.name = 'vehicle'; car.userData.vehicleFrom = parts.length;
    for (const part of parts) retire(part, 'vehicle');
    node.add(car);
    changed++;
  }
  return changed;
}

