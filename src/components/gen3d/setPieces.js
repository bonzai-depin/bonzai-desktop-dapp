// A level's objects, each built the way a single object is.
//
// Asked for a village, a model has one answer to spend on the ground, the
// street, six buildings and everything standing in it, and a cart comes out as
// a board on four discs. Asked for the cart alone, the same model builds
// spoked wheels, an axle, a shaft and planked sides, because the whole answer
// is the cart. So a level is built twice over: once as a layout, as before,
// and then each thing standing in it is asked for on its own, with the whole
// budget and the contract a single object gets, and put where its stand-in
// stood, at its size and facing its way.
//
// The stand-in stays in the graph with its drawing switched off and the piece
// is hung beneath it, so whatever the level's own code does to it by name or
// by reference (a door that swings, a crate that is collected, a solid the
// player walks into) now happens to the piece. The pieces travel with the
// level's source as one trailing statement, `await H.setPieces(root, [...])`,
// which is lifted off before the source is shown to a model again and put back
// after, and is left out of the seed the layout is scattered with.

import * as THREE from 'three';
import { assetBuilder, seededLevelMath, sourceForBuilder, splitSetPieces } from './levelEditing.js';
import { waterUniforms } from './water.js';

export { splitSetPieces };

/** How many different things in one level are built on their own. Each costs one more generation. */
export const SET_PIECE_LIMIT = 4;
/** A stand-in with more triangles than this was already built with care (or by the engine) and is left alone. */
export const SET_PIECE_TRIANGLES = 4000;
const MARK = '// ── SET PIECES ── each built on its own and hung where its stand-in stood';
/** The line of comment that introduces a scene's pieces in its source. */
export const SET_PIECES_MARK = MARK;

// What a level stands on, is lit by or is scattered with: never a piece.
const NOT_PIECES = new Set(['ground', 'terrain', 'floor', 'land', 'island', 'soil', 'grass', 'lawn', 'field', 'water', 'sea', 'ocean', 'lake', 'river', 'pond', 'sky', 'sun', 'moon', 'cloud', 'clouds', 'fog',
  'light', 'lights', 'lighting', 'ambient', 'path', 'paths', 'road', 'roads', 'street', 'track', 'trail', 'tree', 'trees', 'forest', 'bush', 'bushes', 'foliage', 'rocks', 'stones', 'pebbles', 'camera',
  'trigger', 'collider', 'colliders', 'spawn', 'marker', 'particles', 'sparkles', 'effect', 'effects', 'glow', 'helper', 'world', 'level', 'scene', 'environment', 'root', 'group', 'mesh', 'object',
  'player', 'hero', 'coin', 'coins', 'pickup', 'pickups', 'collectible', 'collectibles', 'shell', 'gem', 'star', 'key']);

// Land by name: never a piece, but what stands on it may be. An island's base or its ring of shore,
// detailed as a thing, came back with a sea of its own and was shrunk to fit its sketch.
const LAND = new Set(['ground', 'terrain', 'floor', 'land', 'island', 'islet', 'shore', 'shoreline', 'beach', 'coast', 'coastline', 'boundary', 'cliff', 'cliffs']);

const words = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
/** `market_stall_2` and `MarketStall` are both a "Market stall". */
export const pieceTitle = name => { const text = words(name).join(' '); return text ? text[0].toUpperCase() + text.slice(1) : ''; };
const stemOf = name => words(name).join(' ');

/**
 * A group the level's code never named is addressed by where it sits in the
 * graph that code built: `#2/0` is the first child of the root's third. The
 * viewer stamps these the moment the code returns, before the engine adds
 * anything of its own, and `H.setPieces` reads them at that same moment, so an
 * address always means the same node.
 */
export function stampAddresses(root, depth = 3) {
  const visit = (node, path, level) => node.children.forEach((child, index) => {
    if (!child.isGroup || child.userData?.setPiece) return;
    const at = path ? `${path}/${index}` : `${index}`;
    if (!child.name) child.userData.address = `#${at}`;
    if (level < depth) visit(child, at, level + 1);
  });
  visit(root, '', 0);
  return root;
}
export function nodeAt(root, target) {
  if (!String(target).startsWith('#')) return root.getObjectByName(target) ?? null;
  let node = root;
  for (const index of target.slice(1).split('/')) node = node?.children?.[Number(index)];
  // A group, or one mesh the person pointed at: an address is where a thing sits, whatever it is drawn with.
  return node && node !== root && (node.isGroup || node.isMesh) ? node : null;
}
// `crates@3` is the fourth of the crates drawn as one instanced mesh. Returns [node, index], index null for a whole node.
function placeAt(root, target) {
  const whole = nodeAt(root, target), split = whole ? null : /^(.+)@(\d+)$/.exec(String(target));
  if (!split) return [whole, null];
  const node = nodeAt(root, split[1]), index = Number(split[2]);
  return node?.isInstancedMesh && index < node.count ? [node, index] : [null, null];
}

// What a stand-in was sketched in, largest surface first: scans by id, paint by colour.
function madeOf(node, limit = 3) {
  const used = new Map(), size = new THREE.Vector3();
  node.traverse(child => {
    if (!child.isMesh || child.userData?.retired || child.userData?.dressedFrom || !child.geometry?.attributes?.position) return;
    for (let at = child; at && at !== node.parent; at = at.parent) if (!at.visible || at.userData?.opening) return;
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
    child.geometry.boundingBox.getSize(size).multiply(axisLengths(child));
    const area = size.x * size.y + size.y * size.z + size.x * size.z;
    for (const material of [].concat(child.material ?? [])) {
      if (!material || material.transparent || material.visible === false) continue;
      const key = material.name?.startsWith?.('scanned:') ? material.name.slice(8) : material.color ? `#${material.color.getHexString()}` : null;
      if (key) used.set(key, (used.get(key) ?? 0) + area);
    }
  });
  return [...used].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([key]) => key);
}

// An unnamed group says what it is only by what it is made of, and only a building says so plainly:
// it has a roof, or windows and doors the engine has just dressed.
const BUILDING_WORDS = new Set(['roof', 'wall', 'walls', 'door', 'window', 'chimney', 'gable', 'facade', 'toit', 'mur', 'porte', 'fenetre']);
function readBuilding(node, size) {
  let windows = 0, doors = 0, roof = false, walls = false;
  node.traverse(child => {
    const opening = child.userData?.opening?.kind;
    if (opening === 'window') windows++; else if (opening === 'door') doors++;
    if (child.userData?.roofTrim) roof = true;
    for (const word of words(child.name)) { if (word === 'roof' || word === 'toit') roof = true; else if (BUILDING_WORDS.has(word)) walls = true; }
  });
  if (!roof && !walls && windows + doors < 2) return null;
  if (size.y < 2 || Math.min(size.x, size.z) < 1.5) return null;
  const storeys = Math.max(1, Math.min(4, Math.round((size.y * (roof ? .75 : 1)) / 3)));
  const long = Math.max(size.x, size.z) / Math.max(Math.min(size.x, size.z), 1e-6) > 1.4;
  const parts = [`${storeys === 1 ? 'A single-storey' : `A ${storeys}-storey`} building${long ? ', longer than it is deep' : ''}`];
  if (windows || doors) parts.push(`with ${[windows && `${windows} window${windows > 1 ? 's' : ''}`, doors && `${doors} door${doors > 1 ? 's' : ''}`].filter(Boolean).join(' and ')}`);
  if (roof) parts.push('under its own roof');
  return { title: 'Building', stem: `building ${storeys}${long ? ' long' : ''}`, hint: `${parts.join(' ')}.` };
}

// The box of everything drawn under `node`, in the node's own coordinates.
function contentBounds(node) {
  node.updateWorldMatrix(true, true);
  const inverse = node.matrixWorld.clone().invert(), box = new THREE.Box3(), part = new THREE.Box3();
  let triangles = 0, meshes = 0, made = false, scattered = false;
  node.traverse(child => {
    if (child.userData?.trees || child.userData?.isWaterPlane || child.userData?.world || child.userData?.setPiece) made = true;
    if (!child.isMesh || !child.geometry?.attributes?.position || child.userData?.retired) return;
    // Joinery and roof boards the engine fitted are not part of the sketch being measured.
    for (let at = child; at && at !== node.parent; at = at.parent) if (!at.visible || at.userData?.opening || at.userData?.dressedFrom) return;
    if (child.isInstancedMesh) { if (child.count > 24) scattered = true; child.computeBoundingBox?.(); if (child.boundingBox) part.copy(child.boundingBox); else return; }
    else { if (!child.geometry.boundingBox) child.geometry.computeBoundingBox(); part.copy(child.geometry.boundingBox); }
    box.union(part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, child.matrixWorld)));
    triangles += (child.geometry.index ? child.geometry.index.count : child.geometry.attributes.position.count) / 3 * (child.isInstancedMesh ? child.count : 1);
    meshes++;
  });
  return { box, triangles, meshes, made, scattered };
}
const axisLengths = node => new THREE.Vector3(...[0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i).length()));

/**
 * The things standing in a level that could be built on their own: named
 * groups and meshes, not the ground, the water, the planting or the light, of
 * a size a player stands beside, and still a sketch. An unnamed group counts
 * when it reads as a building; its `name` is then its address (`#2/0`).
 * Returns [{ name, title, stem, hint, size: [x, y, z] metres, triangles, centre, materials }].
 */
export function findSetPieces(root, { minimum = .5, maximum = 45 } = {}) {
  root.updateWorldMatrix(true, true);
  const scene = new THREE.Box3().setFromObject(root), all = scene.getSize(new THREE.Vector3()), found = [], seen = new Set();
  const visit = (node, depth) => {
    for (const child of node.children) {
      if (!child.visible || child.userData?.retired || child.userData?.excludeFromBBox || child.userData?.asAuthored || child.isLight || child.isCamera) continue;
      const { box, triangles, meshes, made, scattered } = contentBounds(child);
      if (!meshes || box.isEmpty()) continue;
      const size = box.getSize(new THREE.Vector3()).multiply(axisLengths(child)), wide = Math.min(size.x, size.z), long = Math.max(size.x, size.y, size.z);
      const names = words(child.name);
      // A group that holds most of the level is a folder of things, not a thing: look inside it.
      const holds = child.children.filter(inner => inner.isGroup || inner.isMesh).length > 1 && size.x >= all.x * .5 && size.z >= all.z * .5;
      if (holds && depth < 3 && !made) { visit(child, depth + 1); continue; }
      if (names.some(word => LAND.has(word))) { if (depth < 3 && !made) visit(child, depth + 1); continue; }
      if (names.length && (names.every(word => NOT_PIECES.has(word)) || names.some(word => NOT_PIECES.has(word) && ['ground', 'terrain', 'floor', 'water', 'sea', 'sky', 'path', 'road', 'player', 'trigger', 'collider'].includes(word)))) continue;
      if (made || scattered || triangles > SET_PIECE_TRIANGLES || long < minimum || long > maximum) continue;
      // Flat and wide is something to stand on.
      if (size.y < wide * .06 && wide > 6) continue;
      // One thin mesh (a sign's board, a rail) is a part of something, and a whole thing cannot be fitted into it.
      if (!child.isGroup && Math.min(size.x, size.y, size.z) < long * .2) continue;
      // Named, it is what its name says. Unnamed, it is a piece only if it reads as a building and the viewer gave it an address.
      const read = names.length ? { title: pieceTitle(child.name), stem: stemOf(child.name), hint: '' } : child.isGroup && child.userData?.address ? readBuilding(child, size) : null;
      const address = names.length ? child.name : child.userData?.address;
      if (!read || !address || seen.has(address)) continue;
      seen.add(address);
      const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(child.matrixWorld);
      found.push({ name: address, ...read, size: size.toArray().map(value => Math.round(value * 100) / 100), triangles: Math.round(triangles), centre: centre.toArray(), materials: madeOf(child) });
    }
  };
  visit(root, 0);
  return found;
}

/**
 * Which things to build, and which stand-ins each one serves. Things of one
 * name (`house_1`, `house_2`) are one design built once and stood in every
 * place; the largest and nearest the entry are chosen first. `plan` is the
 * level's assembly plan, whose roles say more than a name does.
 * Returns [{ title, role, size, materials, targets: [names or addresses], seed }].
 */
export function planSetPieces(candidates, { plan = null, limit = SET_PIECE_LIMIT, entry = null } = {}) {
  const roles = new Map((plan?.parts ?? []).map(part => [part.id, part.role])), groups = new Map();
  for (const item of candidates) {
    const group = groups.get(item.stem) ?? groups.set(item.stem, { title: item.title, role: roles.get(item.name) ?? item.hint ?? '', size: item.size, materials: item.materials ?? [], targets: [], weight: 0 }).get(item.stem);
    const reach = Math.cbrt(Math.max(1e-3, item.size[0] * item.size[1] * item.size[2]));
    const near = entry ? 1 + 2 / (1 + Math.hypot(item.centre[0] - entry.x, item.centre[2] - entry.z) / 12) : 1;
    // A thing seen ten times is worth more than a thing seen once, but not ten times more.
    group.weight = Math.max(group.weight, reach * near) + (group.targets.length ? reach * .25 : 0);
    if (reach > Math.cbrt(group.size[0] * group.size[1] * group.size[2])) { group.size = item.size; group.materials = item.materials ?? group.materials; }
    if (group.targets.length < 12) group.targets.push(item.name);
    group.role ||= roles.get(item.name) ?? '';
  }
  return [...groups.values()].sort((a, b) => b.weight - a.weight).slice(0, Math.max(0, limit))
    .map(({ title, role, size, targets, materials }) => ({ title, role, size, targets, materials, seed: `piece:${targets[0]}` }));
}

/** The scans a level is already built from and where, so a piece built apart is built of the same things. */
export function levelPalette(root, limit = 8) {
  const used = new Map();
  root.traverse(node => {
    if (!node.isMesh || node.userData?.retired) return;
    for (const material of [].concat(node.material ?? [])) {
      const id = material?.name?.startsWith?.('scanned:') ? material.name.slice(8) : null;
      if (!id) continue;
      const where = used.get(id) ?? used.set(id, new Set()).get(id);
      for (let at = node; at && at !== root && where.size < 3; at = at.parent) { const label = words(at.name).join(' '); if (label) { where.add(label); break; } }
    }
  });
  return [...used].slice(0, limit).map(([id, where]) => ({ id, where: [...where] }));
}

/** The brief one piece is generated from: the thing itself, the level it belongs to, its real size and the level's materials. */
export function setPieceBrief(piece, { brief = '', palette = [] } = {}) {
  const [x, y, z] = piece.size, lines = [
    `Create one original game asset: ${piece.title}.${piece.role ? ` ${piece.role}` : ''}`,
    `It stands in this level, and must look made for it: ${String(brief).replace(/\s+/g, ' ').slice(0, 600)}`,
    `Its real size is about ${x} m wide (X), ${y} m tall (Y) and ${z} m deep (Z). Keep those proportions; build at any convenient scale, the engine fits it to its place. Front faces +Z, base at y = 0, centred on the origin.`,
    'Build it as the hero of its own generation: the real construction of the thing, with thickness, joints, openings, fittings and wear, not a sketch of boxes. A player will walk up to it.',
    'Build only this one thing. No ground, terrain, sky, water, surrounding props, cameras, controls or GAME session. Animate only what moves by nature (a flame, a flag, a water wheel).',
  ];
  if (piece.materials?.length) lines.push(`Where it stands it was sketched in ${piece.materials.map(key => key.startsWith('#') ? `paint ${key}` : `the scan ${key}`).join(', ')} (largest surface first). Keep those materials and colours for the same parts, so it still matches its neighbours.`);
  if (palette.length) lines.push(`LEVEL MATERIALS (reuse these same scans where they suit, so the piece belongs to the level): ${palette.map(({ id, where }) => where.length ? `${id} (${where.join(', ')})` : id).join('; ')}.`);
  return lines.join('\n');
}

/** The level's source with its pieces as one trailing statement. `pieces` is [{ title, targets, seed, code }]; none leaves the level as it was. */
export function composeSetPieces(code, pieces = []) {
  const level = sourceForBuilder(splitSetPieces(code).level).trimEnd();
  if (!pieces.length) return level;
  const items = pieces.map(piece => `{title:${JSON.stringify(piece.title)},targets:${JSON.stringify(piece.targets)},seed:${JSON.stringify(piece.seed ?? piece.title)},build:${assetBuilder(piece.code)}}`);
  return `${level}\n${MARK}\nawait H.setPieces(root,[\n${items.join(',\n')}\n]);\n`;
}
/** Puts back the statement `splitSetPieces` lifted off, after the level's source was revised. */
export const rejoinSetPieces = (level, pieces) => pieces ? `${sourceForBuilder(splitSetPieces(level).level).trimEnd()}\n${MARK}\n${pieces.trim()}\n` : level;

// The drawing of a stand-in switched off, itself left where it is.
const UNDRAWN = new THREE.MeshBasicMaterial({ visible: false });
UNDRAWN.name = 'set_piece_stand_in';
function undraw(node) {
  node.traverse(child => {
    if (child === node || child.userData?.setPiece) return;
    if (child.isMesh || child.isLine || child.isPoints) { child.visible = false; child.layers.disableAll(); child.userData.retired = 'piece'; }
  });
  if (node.isMesh) { node.userData.standIn = true; node.userData.retired = 'piece'; node.material = UNDRAWN; node.castShadow = false; }
}

/**
 * Hangs `piece` beneath `node`, filling the box the node's own drawing filled:
 * standing on its floor, centred, turned so that long lies along long, at one
 * even scale however the node itself was stretched. Returns the holder.
 */
export function standIn(node, piece, { size: room = null } = {}) {
  const { box } = contentBounds(node);
  if (box.isEmpty()) throw new Error('The stand-in has no geometry to fit');
  shedSurroundings(piece);
  const holder = hang(piece, box, axisLengths(node), room);
  holder.name = `${node.name || 'piece'}_detail`;
  undraw(node);
  node.add(holder);
  return holder;
}

/**
 * The same for one of the things an instanced mesh draws: the piece fills the
 * box that instance filled and hangs beneath the mesh, and the instance is
 * drawn no more. Returns the holder.
 */
export function standInInstance(node, index, piece, { size: room = null } = {}) {
  if (!node?.isInstancedMesh || !(index >= 0 && index < node.count)) throw new Error('The stand-in is no longer in the level');
  if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
  const placed = new THREE.Matrix4();
  node.getMatrixAt(index, placed);
  const box = node.geometry.boundingBox.clone().applyMatrix4(placed);
  if (box.isEmpty() || box.getSize(new THREE.Vector3()).lengthSq() < 1e-12) throw new Error('The stand-in has no geometry to fit');
  node.updateWorldMatrix(true, false);
  shedSurroundings(piece);
  const holder = hang(piece, box, axisLengths(node), room);
  holder.name = `${node.name || 'piece'}_${index}_detail`;
  undrawInstance(node, index);
  node.add(holder);
  return holder;
}
function undrawInstance(node, index) {
  node.setMatrixAt(index, new THREE.Matrix4().makeScale(0, 0, 0));
  node.instanceMatrix.needsUpdate = true;
  node.computeBoundingBox?.(); node.computeBoundingSphere?.();
}

/**
 * A piece is asked for no ground or water, and a model sometimes builds the sea round
 * it anyway. Water wider than everything else the piece holds is that sea, not part of
 * the thing (a fountain's water lies inside its basin): the level has its own. Kept,
 * it set the piece's size, so the thing was shrunk to fit its sketch, and it was laid
 * as a second sea at the piece's floor, over the land around it. Returns how many went.
 */
export function shedSurroundings(piece) {
  piece.updateMatrixWorld(true);
  const sheets = [], rest = new THREE.Box3();
  piece.traverse(node => {
    if (!node.isMesh || !node.geometry) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const box = node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
    if (waterUniforms(Array.isArray(node.material) ? null : node.material)) sheets.push({ node, box }); else rest.union(box);
  });
  if (rest.isEmpty()) return 0;
  const room = rest.getSize(new THREE.Vector3()).multiplyScalar(.05), wider = rest.clone().expandByVector(new THREE.Vector3(room.x, 0, room.z));
  let shed = 0;
  for (const { node, box } of sheets) {
    if (box.min.x >= wider.min.x && box.max.x <= wider.max.x && box.min.z >= wider.min.z && box.max.z <= wider.max.z) continue;
    node.removeFromParent();
    shed++;
  }
  return shed;
}

// The holder of `piece`, sized and placed to fill `box` (in the coordinates of the node it will hang beneath, whose
// axes are stretched by `lengths`). `wanted` is the size in metres to fill instead of the box's own.
function hang(piece, box, lengths, wanted = null) {
  const size = Array.isArray(wanted) && wanted.length === 3 && wanted.every(side => side > 0) ? new THREE.Vector3(...wanted) : box.getSize(new THREE.Vector3()).multiply(lengths);
  piece.updateMatrixWorld(true);
  let made = new THREE.Box3().setFromObject(piece);
  if (made.isEmpty()) throw new Error('The piece contains no geometry');
  let extent = made.getSize(new THREE.Vector3());
  const turned = new THREE.Group(), lopsided = (a, b) => Math.max(a, b) / Math.max(Math.min(a, b), 1e-6) > 1.25;
  // Long lies along long: a cart built along X stands in for a cart laid along Z.
  if (lopsided(size.x, size.z) && lopsided(extent.x, extent.z) && (size.x > size.z) !== (extent.x > extent.z)) {
    turned.rotation.y = Math.PI / 2; turned.add(piece); turned.updateMatrixWorld(true);
    made = new THREE.Box3().setFromObject(turned); extent = made.getSize(new THREE.Vector3());
  } else turned.add(piece);
  // As long as the stand-in was long, unless that would push it far out of its place some other way. A sketch is
  // often thinner than the thing (a lamp post drawn as a pole), so each way is allowed half the longest side.
  const longest = Math.max(size.x, size.y, size.z), room = [size.x, size.y, size.z].map(side => Math.max(side * 1.35, longest * .5));
  const scale = Math.min(longest / Math.max(extent.x, extent.y, extent.z, 1e-6), ...[extent.x, extent.y, extent.z].map((side, axis) => room[axis] / Math.max(side, 1e-6)));
  const centre = made.getCenter(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
  turned.scale.setScalar(scale);
  turned.position.set(-centre.x * scale, -made.min.y * scale, -centre.z * scale);
  const holder = new THREE.Group();
  holder.userData.setPiece = true;
  // The node's own stretch is undone, so a piece hung under a box scaled 6 by 3 by 5 keeps its shape.
  holder.scale.set(1 / lengths.x, 1 / lengths.y, 1 / lengths.z);
  holder.position.set(middle.x, box.min.y, middle.z);
  holder.add(turned);
  return holder;
}

/** The pieces standing in a built scene under `title`: what `H.setPieces` hung there, wherever each one stands. */
export function piecesTitled(root, title) {
  const found = [];
  root?.traverse(node => {
    if (node.userData?.setPiece && !node.userData.background && node.children.some(turned => turned.children.some(piece => piece.name === title))) found.push(node);
  });
  return found;
}

/**
 * H.setPieces(root, pieces): builds each piece and stands it in for every
 * target it names. A piece that fails to build leaves its stand-in as it was
 * and says why in `root.userData.setPieces`; it never costs the level.
 */
export async function attachSetPieces(root, pieces, { addUpdateCallback = () => {} } = {}) {
  const report = [];
  for (const piece of Array.isArray(pieces) ? pieces : []) {
    const entry = { title: String(piece?.title ?? ''), ok: false, placed: 0 };
    report.push(entry);
    try {
      if (typeof piece?.build !== 'function') throw new Error('The piece has no builder');
      // What surrounds the level stands in for nothing: it is built where the level is and hung on its root.
      if (piece.background) {
        const made = new THREE.Group();
        await piece.build(made, seededLevelMath(`${piece.seed ?? entry.title}:background`), addUpdateCallback);
        made.updateMatrixWorld(true);
        if (new THREE.Box3().setFromObject(made).isEmpty()) throw new Error('The background contains no geometry');
        for (const old of root.children.filter(child => child.userData?.background)) root.remove(old);
        made.name = 'background';
        Object.assign(made.userData, { background: true, setPiece: true, title: entry.title });
        // The sky and the hour are the scene's to set, wherever the code that asked for them ran.
        if (made.userData.atmosphere != null) root.userData.atmosphere = made.userData.atmosphere;
        root.add(made);
        entry.placed = 1; entry.ok = true;
        continue;
      }
      for (const name of [].concat(piece.targets ?? [])) {
        const [node, index] = placeAt(root, name);
        if (!node || node.userData?.standIn || (index === null && node.children.some(child => child.userData?.setPiece))) continue;
        const made = new THREE.Group();
        made.name = entry.title || String(name).replace(/^#/, 'piece ');
        await piece.build(made, seededLevelMath(`${piece.seed ?? entry.title}:${name}`), addUpdateCallback);
        if (index === null) standIn(node, made, { size: piece.size }); else standInInstance(node, index, made, { size: piece.size });
        entry.placed++;
      }
      // What was drawn of the same thing apart from its stand-in (the crown of a tree whose trunk stood in) goes with it.
      if (entry.placed) for (const name of [].concat(piece.hides ?? [])) {
        const [node, index] = placeAt(root, name);
        if (!node || node.userData?.setPiece) continue;
        if (index === null) undraw(node); else undrawInstance(node, index);
      }
      entry.ok = entry.placed > 0;
      if (!entry.ok) entry.error = 'Its stand-in is no longer in the level';
    } catch (error) { entry.error = String(error?.message ?? error).slice(0, 600); }
  }
  // Plain data: it survives cloning, saved projects and GLB export.
  root.userData.setPieces = report;
  return report;
}

/**
 * Builds each planned piece in turn and keeps those that stand. `generate(piece)`
 * returns the source of one object; `render(code)` shows a composed level and
 * returns the report of `H.setPieces`; `repair({ piece, code, error })` may
 * return corrected source once. Returns { code, done, skipped }.
 */
export async function detailSetPieces({ code, pieces, generate, render, repair = null, onProgress = () => {}, cancelled = () => false }) {
  const level = splitSetPieces(code).level, done = [], skipped = [];
  let shown = null;
  const show = async candidate => { const report = await render(candidate); shown = candidate; return report; };
  for (const [index, piece] of pieces.entries()) {
    if (cancelled()) break;
    onProgress({ index, total: pieces.length, piece });
    try {
      let source = await generate(piece);
      for (let attempt = 0; ; attempt++) {
        let failure = null;
        try {
          const report = await show(composeSetPieces(level, [...done, { ...piece, code: source }]));
          // Two designs may share a title ("Building"); the report is in the order the pieces were given.
          const entry = (report ?? [])[done.length];
          if (!entry?.ok) failure = entry?.error ?? 'The piece was not placed';
        } catch (error) { failure = String(error?.message ?? error); }
        if (!failure) { done.push({ ...piece, code: source }); break; }
        if (attempt || !repair || cancelled()) throw new Error(failure);
        source = await repair({ piece, code: source, error: failure });
      }
    } catch (error) { skipped.push({ title: piece.title, reason: String(error?.message ?? error).slice(0, 300) }); }
  }
  const final = composeSetPieces(level, done);
  // Leave on screen exactly what is returned: a failed last piece is not left showing.
  if (shown !== final && (shown !== null || done.length)) await render(final);
  return { code: final, done, skipped };
}
