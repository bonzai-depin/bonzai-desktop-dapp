// Edits made to a scene on show, one thing at a time.
//
// A click in the viewer's edit mode picks what is under the pointer: a thing
// standing in the scene (the part of the scene's own code it belongs to), the
// surface it was hit on, or, where the ray meets nothing, the background.
// Three things can then be asked for:
//
//   - the thing is written again from a prompt and stood where it stood, as a
//     piece of the scene (`H.setPieces`), fitted to the same place;
//   - what surrounds the level is written again from a prompt (the sea to the
//     horizon, a ring of mountains, a city), as the background piece of that
//     same statement;
//   - the surface is painted again by the image model, from another seed
//     (`H.repaint`).
//
// All three are kept in the scene's source, as its trailing statements, so an
// edited scene opens, exports and is minted as it was left. They are lifted
// off before the source is shown to a model again, put back after, and left
// out of the seed the layout is scattered with (levelEditing.js).
//
// Everything here is plain data and arithmetic on the scene graph: the model,
// the image pipeline and the viewer are given by the workspace.

import * as THREE from 'three';
import { parse } from 'acorn';
import { assetBuilder, sourceForBuilder, splitSetPieces } from './levelEditing.js';
import { SET_PIECES_MARK, nodeAt, pieceTitle } from './setPieces.js';
import { surfaceSaid } from './paintedSurfaces.js';

const words = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const round = value => Math.round(value * 100) / 100;

// ── The source ───────────────────────────────────────────────────────────────

const OPTIONS = { ecmaVersion: 'latest', sourceType: 'module', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true };
const literal = node => (node?.type === 'Literal' ? node.value : node?.type === 'ArrayExpression' ? node.elements.map(literal) : undefined);

/**
 * A scene's source read as what it is made of: its own code (`level`), the
 * pieces built for it ([{ title, targets, seed, size, hides, background,
 * build }], `build` being the text of the piece's builder) and the surfaces
 * painted again ([{ kind, description, seed, aspect, match }]).
 */
export function readSceneEdits(code) {
  const { level, pieces: text } = splitSetPieces(code), pieces = [], repaints = [];
  if (!text) return { level, pieces, repaints };
  let ast; try { ast = parse(text, OPTIONS); } catch { return { level, pieces, repaints }; }
  for (const statement of ast.body) {
    const said = statement.expression?.type === 'AwaitExpression' ? statement.expression.argument : statement.expression, call = said?.type === 'ChainExpression' ? said.expression : said, list = call?.arguments?.[1];
    if (call?.type !== 'CallExpression' || list?.type !== 'ArrayExpression') continue;
    if (call.callee.property?.name === 'repaint') {
      try { for (const entry of JSON.parse(text.slice(list.start, list.end))) if (entry && typeof entry.description === 'string') repaints.push(entry); } catch { /* written by hand: left out */ }
      continue;
    }
    for (const item of list.elements) {
      if (item?.type !== 'ObjectExpression') continue;
      const piece = { title: '', targets: [], seed: '' };
      for (const property of item.properties) {
        const name = property.key?.name ?? property.key?.value;
        if (name === 'build') piece.build = text.slice(property.value.start, property.value.end);
        else if (name) piece[name] = literal(property.value);
      }
      if (piece.build) pieces.push(piece);
    }
  }
  return { level, pieces, repaints };
}

/** The scene's source written again from what `readSceneEdits` read, or from what was changed in it. */
export function writeSceneEdits(level, { pieces = [], repaints = [] } = {}) {
  const body = sourceForBuilder(splitSetPieces(level).level).trimEnd();
  // What surrounds the level is built last, when everything it surrounds stands.
  const ordered = [...pieces.filter(piece => !piece.background), ...pieces.filter(piece => piece.background).slice(-1)];
  const said = piece => `{${[`title:${JSON.stringify(piece.title ?? '')}`, piece.background ? 'background:true' : `targets:${JSON.stringify(piece.targets ?? [])}`,
    piece.hides?.length ? `hides:${JSON.stringify(piece.hides)}` : '', piece.size?.length === 3 ? `size:${JSON.stringify(piece.size)}` : '',
    `seed:${JSON.stringify(piece.seed ?? piece.title ?? '')}`, `build:${piece.build ?? assetBuilder(piece.code)}`].filter(Boolean).join(',')}}`;
  const lines = [];
  if (ordered.length) lines.push(`await H.setPieces(root,[\n${ordered.map(said).join(',\n')}\n]);`);
  // Asked for only where the runtime knows how: a player from before surfaces could be painted again shows the scene as it was first painted.
  if (repaints.length) lines.push(`H.repaint?.(root,${JSON.stringify(repaints)});`);
  return lines.length ? `${body}\n${SET_PIECES_MARK}\n${lines.join('\n')}\n` : body;
}

/**
 * The source with one thing of the scene built again. `edit` is { title,
 * target, hides, size, seed, code }: `target` is the name or address of what
 * the piece stands in for, and whatever stood in for it before is dropped.
 * Returns { code, index }, `index` being the piece's place in the report of
 * `H.setPieces`.
 */
export function replacePart(code, edit) {
  const { level, pieces, repaints } = readSceneEdits(code), gone = new Set([edit.target, ...(edit.hides ?? [])]);
  const kept = pieces.map(piece => (piece.background ? piece : { ...piece, targets: (piece.targets ?? []).filter(target => !gone.has(target)) })).filter(piece => piece.background || piece.targets.length);
  const things = kept.filter(piece => !piece.background);
  // What was hidden with the thing when it was first replaced (the crown of a tree whose trunk stood in) stays hidden.
  const earlier = pieces.find(piece => !piece.background && (piece.targets ?? []).includes(edit.target));
  const piece = { title: edit.title, targets: [edit.target], hides: edit.hides?.length ? edit.hides : earlier?.hides ?? [], size: edit.size, seed: edit.seed ?? `edit:${edit.target}`, code: edit.code };
  return { code: writeSceneEdits(level, { pieces: [...things, piece, ...kept.filter(item => item.background)], repaints }), index: things.length };
}

/** The source with what surrounds the level built again: `edit` is { title, seed, code }. Returns { code, index }. */
export function replaceBackground(code, edit) {
  const { level, pieces, repaints } = readSceneEdits(code), things = pieces.filter(piece => !piece.background);
  return { code: writeSceneEdits(level, { pieces: [...things, { title: edit.title, background: true, seed: edit.seed ?? 'background', code: edit.code }], repaints }), index: things.length };
}

const sameSurface = (a, b) => (a.kind ?? 'surface') === (b.kind ?? 'surface') && String(a.description).trim().toLowerCase() === String(b.description).trim().toLowerCase() && (a.match?.part ?? '') === (b.match?.part ?? '');
/** The seed a surface is painted from in this source: 0 for one never painted again. */
export function repaintSeed(code, surface) {
  return Math.max(0, Math.floor(Number(readSceneEdits(code).repaints.find(entry => sameSurface(entry, surface))?.seed) || 0));
}
/** The source with one surface painted from `entry.seed`: `entry` is { kind, description, seed, aspect, match }. */
export function repaintSurface(code, entry) {
  const { level, pieces, repaints } = readSceneEdits(code);
  const kept = { kind: entry.kind === 'picture' ? 'picture' : 'surface', description: String(entry.description).trim(), seed: Math.max(0, Math.floor(Number(entry.seed) || 0)) };
  if (entry.aspect > 0 && kept.kind === 'picture') kept.aspect = round(entry.aspect);
  if (entry.match) kept.match = entry.match;
  return writeSceneEdits(level, { pieces, repaints: [...repaints.filter(other => !sameSurface(other, kept)), kept] });
}

// ── The scene graph ──────────────────────────────────────────────────────────

/**
 * Every node the scene's code built is told where it sits in the graph that
 * code built (`#2/0` is the first child of the root's third), the moment the
 * code returns and before the engine adds anything of its own. An address read
 * off a click long afterwards then means the node the source means by it.
 */
export function stampParts(root) {
  const visit = (node, path) => node.children.forEach((child, index) => {
    // A piece hung beneath its stand-in, and what surrounds the level, were not written by the scene's own code.
    if (child.userData?.setPiece || child.userData?.background) return;
    const at = path ? `${path}/${index}` : `${index}`;
    child.userData.editPath = `#${at}`;
    visit(child, at);
  });
  visit(root, '');
  return root;
}

/** The node an address or a name means in the scene as it stands now. */
export function partAt(root, address) {
  if (!String(address).startsWith('#')) return nodeAt(root, address);
  let found = null;
  root.traverse(node => { if (!found && node.userData?.editPath === address) found = node; });
  return found;
}

// What is scattered or alive on the ground is not a thing to edit: a click on it is a click on what lies beneath.
const LIFE = new Set(['cover', 'dust', 'wildlife']);
const isWater = node => !!node.userData?.isWaterPlane || !!node.material?.uniforms?.uWaterBed || node.name === 'water_horizon';

/**
 * What a ray meets in the scene, nearest first: meshes that are drawn, not the
 * grass, dust and animals the engine scattered, and not a pond's surface (the
 * click goes through to its bed). The sea to the horizon is kept: it is where
 * the level ends.
 */
export function editHits(root, raycaster) {
  return raycaster.intersectObject(root, true).filter(hit => {
    if (!hit.object.isMesh) return false;
    for (let at = hit.object; at; at = at.parent) {
      if (!at.visible || at.userData?.retired || at.userData?.cover || LIFE.has(at.userData?.generatedBy)) return false;
      if (at === root) break;
    }
    return !isWater(hit.object) || isOpenSea(hit.object, root);
  });
}
function isOpenSea(node, root) {
  for (let at = node; at && at !== root; at = at.parent) if (at.name === 'water_horizon' || at.getObjectByName?.('water_horizon') || at.userData?.background) return true;
  return false;
}

// What a level stands on or is surrounded by: it is painted, not built again as an object.
const GROUND_WORDS = new Set(['ground', 'terrain', 'floor', 'land', 'island', 'soil', 'grass', 'lawn', 'field', 'meadow', 'beach', 'sand', 'shore', 'water', 'sea', 'ocean', 'lake', 'river', 'pond',
  'path', 'paths', 'road', 'roads', 'street', 'track', 'trail', 'pavement', 'sol', 'plage', 'mer', 'route', 'chemin']);
// Names of groups that hold things and are not one themselves.
const FOLDER_WORDS = new Set(['world', 'level', 'scene', 'environment', 'root', 'group', 'props', 'objects', 'things', 'buildings', 'houses', 'village', 'town', 'city', 'trees', 'forest', 'rocks', 'decor', 'scenery', 'vegetation']);

function levelExtent(root) {
  const box = new THREE.Box3(), part = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position || node.userData?.excludeFromBBox || node.userData?.retired) return;
    for (let at = node; at && at !== root; at = at.parent) if (!at.visible || at.userData?.background) return;
    if (node.isInstancedMesh) { node.computeBoundingBox?.(); if (!node.boundingBox) return; part.copy(node.boundingBox); }
    else { if (!node.geometry.boundingBox) node.geometry.computeBoundingBox(); part.copy(node.geometry.boundingBox); }
    box.union(part.applyMatrix4(node.matrixWorld));
  });
  return box;
}
// A group that holds things: it spans most of the level, or is named as a collection, or holds only groups.
function isFolder(node, extent) {
  if (!node.isGroup || node.userData?.trees || node.userData?.standIn) return false;
  const kids = node.children.filter(child => !child.userData?.setPiece && (child.isGroup || child.isMesh));
  if (kids.length < 2) return false;
  const named = words(node.name);
  if (named.length && named.every(word => FOLDER_WORDS.has(word))) return true;
  if (kids.every(child => child.isGroup)) return true;
  const size = new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()), all = extent.getSize(new THREE.Vector3());
  return size.x >= all.x * .5 && size.z >= all.z * .5;
}
const isGround = node => !!(node.userData?.groundFrom || node.userData?.landform || ['path', 'road'].includes(node.userData?.surfaceFrom) || isWater(node))
  || (words(node.name).length > 0 && words(node.name).every(word => GROUND_WORDS.has(word)));

/** How the source names a node: by its name where that name is its alone, else by where it sits. */
export function addressOf(root, node) {
  const name = node.name;
  if (name && !name.startsWith('#') && !/@\d+$/.test(name) && root.getObjectByName(name) === node) return name;
  return node.userData?.editPath ?? null;
}

// The box of one thing as it is drawn, in metres: [x, y, z].
function sizeOf(node, index = null) {
  node.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  if (index !== null && node.isInstancedMesh) {
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const placed = new THREE.Matrix4(); node.getMatrixAt(index, placed);
    box.copy(node.geometry.boundingBox).applyMatrix4(placed.premultiply(node.matrixWorld));
  } else {
    const part = new THREE.Box3();
    node.traverse(child => {
      if (!child.isMesh || !child.geometry?.attributes?.position) return;
      // What a piece replaced is no longer what the thing looks like; what a tree's sketch was is what it stands for.
      if (child.userData?.retired === 'piece' || child.userData?.standIn) return;
      if (child.isInstancedMesh) { child.computeBoundingBox?.(); if (!child.boundingBox) return; part.copy(child.boundingBox); }
      else { if (!child.geometry.boundingBox) child.geometry.computeBoundingBox(); part.copy(child.geometry.boundingBox); }
      box.union(part.applyMatrix4(child.matrixWorld));
    });
  }
  return box;
}

// The sketch of a tree the engine grew a tree in place of, nearest to where the pointer met that tree.
function sketchedTree(root, point) {
  let best = null, nearest = Infinity;
  const centre = new THREE.Vector3();
  root.traverse(node => {
    if (node.userData?.retired !== 'tree' || !node.isMesh || node.isInstancedMesh || !node.userData?.editPath) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const box = new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld), size = box.getSize(new THREE.Vector3());
    box.getCenter(centre);
    const away = Math.hypot(centre.x - point.x, centre.z - point.z);
    // The trunk says where the tree stands: tall for its width, and under the pointer's tree.
    if (size.y < Math.max(size.x, size.z) * 1.2 || away >= nearest || away > Math.max(2.5, size.y)) return;
    best = node; nearest = away;
  });
  return best;
}

/**
 * What a click on the scene selects. `hit` is the nearest of `editHits`, or
 * null where the ray met nothing. Returns one of
 *   { kind: 'background', title }                      the sky, the sea to the horizon, what surrounds the level;
 *   { kind: 'object', title, node, target, hides, size, words, surface }   a thing that can be built again;
 *   { kind: 'surface', title, node, surface }          the ground, or a thing only its surface can be changed on.
 * `surface` is { kind, description, match, node } or null where nothing can be
 * painted; `target` and `hides` are how the source names the thing.
 */
export function resolveTarget(root, hit) {
  if (!hit?.object) return { kind: 'background', title: backgroundOf(root)?.userData?.title ?? '' };
  const chain = [];
  for (let at = hit.object; at && at !== root; at = at.parent) chain.unshift(at);
  if (chain.some(at => at.userData?.background) || isOpenSea(hit.object, root)) return { kind: 'background', title: backgroundOf(root)?.userData?.title ?? '' };
  const material = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] ?? hit.object.material[0] : hit.object.material;
  const paint = (title, part) => {
    const told = surfaceSaid(hit.object, material, title);
    if (!told) return null;
    // A material nobody named is told by its colour, and only within the thing that was clicked.
    const address = part ? addressOf(root, part) : null;
    return { ...told, match: told.match && !told.match.name && address ? { ...told.match, part: address } : told.match, node: hit.object };
  };
  const plain = (node, title = pieceTitle(node?.name)) => ({ kind: 'surface', title, node: node ?? hit.object, surface: paint(title, node) });

  // A tree of a planting: one of the trees an instanced stand draws, or the sketch a grown tree replaced.
  const stand = chain.find(at => at.userData?.trees);
  if (stand) {
    const title = `${pieceTitle(stand.userData.trees.kind)} tree`.trim(), index = hit.instanceId;
    if (stand.userData.editPath && hit.object.isInstancedMesh && hit.object.userData.editPath && Number.isInteger(index)) {
      // Trunks and crowns are drawn as two meshes, side by side, the same tree at the same place in each.
      const at = stand.children.indexOf(hit.object), other = stand.children[at ^ 1];
      const box = sizeOf(hit.object, index);
      if (other?.isInstancedMesh && other.count === hit.object.count && other.userData.editPath) box.union(sizeOf(other, index));
      return { kind: 'object', title, node: hit.object, instance: index, target: `${hit.object.userData.editPath}@${index}`,
        hides: other?.isInstancedMesh && other.count === hit.object.count && other.userData.editPath ? [`${other.userData.editPath}@${index}`] : [],
        size: box.getSize(new THREE.Vector3()).toArray().map(round), box, words: ['tree', ...words(stand.userData.trees.kind)], surface: null };
    }
    const trunk = sketchedTree(root, hit.point);
    if (!trunk) return plain(hit.object, title);
    const extent = levelExtent(root), lineage = [];
    for (let at = trunk; at && at !== root; at = at.parent) if (at.userData?.editPath) lineage.unshift(at);
    const part = lineage.find(at => !isFolder(at, extent)) ?? trunk, hides = [], box = new THREE.Box3();
    if (part === trunk) {
      // Drawn as loose meshes: the crown that stood on this trunk goes when the trunk is replaced.
      const foot = new THREE.Box3().copy(trunk.geometry.boundingBox).applyMatrix4(trunk.matrixWorld), middle = foot.getCenter(new THREE.Vector3()), reach = Math.max(foot.max.y - foot.min.y, 1) * .6;
      box.copy(foot);
      root.traverse(node => {
        if (node === trunk || node.userData?.retired !== 'tree' || !node.isMesh || node.isInstancedMesh || !node.userData?.editPath) return;
        const other = new THREE.Box3().copy(node.geometry.boundingBox ?? (node.geometry.computeBoundingBox(), node.geometry.boundingBox)).applyMatrix4(node.matrixWorld), centre = other.getCenter(new THREE.Vector3());
        if (Math.hypot(centre.x - middle.x, centre.z - middle.z) > reach) return;
        const address = addressOf(root, node);
        if (address) { hides.push(address); box.union(other); }
      });
    } else {
      const drawn = new THREE.Box3();
      part.traverse(child => { if (child.isMesh && child.geometry?.attributes?.position && !child.isInstancedMesh) { if (!child.geometry.boundingBox) child.geometry.computeBoundingBox(); box.union(drawn.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld)); } });
    }
    const target = addressOf(root, part);
    if (!target) return plain(hit.object, title);
    return { kind: 'object', title, node: part, target, hides, size: box.getSize(new THREE.Vector3()).toArray().map(round), box, words: ['tree', ...words(part.name)], surface: null };
  }

  const authored = chain.filter(at => at.userData?.editPath);
  if (!authored.length) return plain(hit.object);
  const extent = levelExtent(root), part = authored.find(at => !isFolder(at, extent)) ?? authored.at(-1), title = pieceTitle(part.name) || pieceTitle(hit.object.name);
  if (isGround(part) || isGround(hit.object)) return plain(part, title || pieceTitle(part.userData?.groundFrom));
  // One of the things an instanced mesh draws: that one is built again, the rest stay.
  const instance = part === hit.object && part.isInstancedMesh && Number.isInteger(hit.instanceId) ? hit.instanceId : null;
  const address = addressOf(root, part);
  if (!address) return plain(part, title);
  const box = sizeOf(part, instance);
  if (box.isEmpty()) return plain(part, title);
  return { kind: 'object', title, node: part, instance, target: instance === null ? address : `${part.userData.editPath ?? address}@${instance}`, hides: [],
    size: box.getSize(new THREE.Vector3()).toArray().map(round), box, words: [...new Set([...words(part.name), ...chain.flatMap(at => words(at.name))])], surface: paint(title, part) };
}

/** What surrounds the level, when it has been built: the group `H.setPieces` hung on the root. */
export const backgroundOf = root => root?.children?.find(child => child.userData?.background) ?? null;

/**
 * Where the level stands and how far it reaches, for what is to surround it:
 * { centre: [x, z], size: [x, z], radius, ground } in metres, measured on what
 * the level itself is made of (not its sea to the horizon, not an earlier
 * background).
 */
export function levelFootprint(root) {
  const box = levelExtent(root);
  if (box.isEmpty()) return { centre: [0, 0], size: [20, 20], radius: 14, ground: 0 };
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  // The ground is the widest thing the level is known to stand on.
  let ground = null, widest = 0;
  root.traverse(node => {
    if (!node.isMesh || !node.userData?.groundFrom || node.userData?.retired || node.userData?.background) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const slab = new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld), area = (slab.max.x - slab.min.x) * (slab.max.z - slab.min.z);
    if (area > widest) { widest = area; ground = slab.max.y; }
  });
  return { centre: [round(centre.x), round(centre.z)], size: [round(size.x), round(size.z)], radius: round(Math.hypot(size.x, size.z) / 2), ground: round(ground ?? box.min.y) };
}

/**
 * What the build leaves to be done once the engine has finished the scene:
 * what surrounds the level is kept out of the measure the camera, the shadows
 * and the review take of the level, and every surface the person had painted
 * again waits for the painting of its seed. `paintings` is the viewer's store.
 */
export function settleSceneEdits(root, paintings = null) {
  // A level set into a game brings its surroundings with it, a level deeper in the graph.
  const backdrops = [];
  root.traverse(node => { if (node.userData?.background) backdrops.push(node); });
  for (const backdrop of backdrops) backdrop.traverse(node => { if (node.isMesh || node.isPoints || node.isLine) node.userData.excludeFromBBox = true; });
  let asked = 0;
  if (typeof paintings?.repaint !== 'function') return asked;
  const lists = [];
  root.traverse(node => { if (Array.isArray(node.userData?.repaints)) lists.push([node, node.userData.repaints]); });
  for (const [scope, entries] of lists) for (const entry of entries) {
    const part = entry?.match?.part;
    let within = scope;
    if (part) { let marked = null; scope.traverse(node => { if (!marked && node.userData?.paintedPart === part) marked = node; }); within = marked ?? partAt(scope, part) ?? scope; }
    asked += paintings.repaint(within, [entry]).jobs.length;
  }
  return asked;
}

/**
 * `H.repaint(root, entries)` as a scene's source calls it, the moment its own
 * code has run: the surfaces to paint again are kept on the root they were
 * said of, as plain data, and each part one of them names is marked while the
 * graph is still as that code built it. A level set into a game says this of
 * its own root, so its addresses mean its own parts there too.
 */
export function noteRepaints(root, entries) {
  const kept = (Array.isArray(entries) ? entries : []).filter(entry => entry && typeof entry.description === 'string').map(entry => ({ ...entry }));
  root.userData.repaints = kept;
  for (const entry of kept) {
    const part = entry.match?.part, node = part ? nodeAt(root, part) : null;
    if (node) node.userData.paintedPart = part;
  }
  return kept;
}

// ── What is offered and what is asked ────────────────────────────────────────

// For a kind of thing, the things it is most often swapped for. Each is the key of a label (levelEditor.editOption_*).
const OFFERED = [
  [['tree', 'trees', 'palm', 'pine', 'oak', 'fir', 'birch', 'willow', 'trunk', 'crown', 'foliage', 'canopy', 'bush', 'shrub', 'plant', 'broadleaf', 'conifer', 'arbre', 'palmier', 'sapin', 'buisson'],
    ['oak', 'palm', 'pine', 'blossom', 'deadTree', 'willow']],
  [['house', 'hut', 'cabin', 'cottage', 'shed', 'barn', 'tower', 'shop', 'store', 'building', 'church', 'chapel', 'temple', 'castle', 'mill', 'inn', 'tavern', 'lighthouse', 'home', 'shack', 'shelter', 'tent', 'stall',
    'maison', 'cabane', 'hutte', 'tour', 'eglise', 'moulin', 'phare', 'abri'],
    ['cottage', 'watchtower', 'windmill', 'lighthouse', 'shrine', 'marketStall']],
  [['rock', 'rocks', 'boulder', 'boulders', 'stone', 'stones', 'crag', 'outcrop', 'menhir', 'rocher', 'pierre', 'caillou'],
    ['statue', 'well', 'campfire', 'standingStones', 'crystal', 'ruin']],
  [['boat', 'ship', 'cart', 'wagon', 'car', 'truck', 'raft', 'canoe', 'dinghy', 'sailboat', 'vehicle', 'bateau', 'barque', 'navire', 'chariot', 'charrette', 'voiture'],
    ['rowBoat', 'sailBoat', 'cart', 'raft', 'wreck']],
  [['lamp', 'lantern', 'torch', 'light', 'lamppost', 'streetlight', 'brazier', 'fire', 'campfire', 'bonfire', 'candle', 'lampe', 'lanterne', 'torche', 'feu'],
    ['lantern', 'streetLamp', 'brazier', 'campfire']],
  [['table', 'chair', 'bench', 'crate', 'crates', 'barrel', 'barrels', 'chest', 'box', 'shelf', 'bed', 'stool', 'sack', 'basket', 'banc', 'caisse', 'tonneau', 'coffre'],
    ['barrels', 'crates', 'chest', 'bench', 'marketStall', 'campfire']],
  [['bridge', 'fence', 'wall', 'gate', 'pier', 'dock', 'jetty', 'stairs', 'arch', 'pillar', 'column', 'sign', 'post', 'flag', 'pole', 'well', 'fountain', 'statue', 'monument', 'obelisk', 'totem',
    'pont', 'cloture', 'mur', 'portail', 'quai', 'ponton', 'puits', 'fontaine'],
    ['fountain', 'statue', 'well', 'stoneArch', 'woodenBridge', 'signpost']],
];
const ANYTHING = ['statue', 'fountain', 'well', 'campfire', 'oak', 'ruin'];
/** What a thing of these names is offered to become: keys of labels, the likeliest first. */
export function objectOptions(named = []) {
  const said = new Set(named.flatMap(word => words(word)));
  return (OFFERED.find(([names]) => names.some(name => said.has(name)))?.[1] ?? ANYTHING).slice();
}
/** What a level is offered to be surrounded with: keys of labels. */
export const BACKGROUND_OPTIONS = Object.freeze(['openSea', 'coralAtoll', 'mountains', 'snowyPeaks', 'cityskyline', 'forest', 'desertDunes', 'rollingHills', 'nightSky']);

const levelSaid = brief => String(brief ?? '').replace(/\s+/g, ' ').slice(0, 600);
/** The brief one thing is built again from: what was asked, the level it stands in, the room it has and the level's materials. */
export function partBrief({ title = '', prompt, size = [1, 1, 1] }, { brief = '', palette = [] } = {}) {
  const [x, y, z] = size, lines = [
    `Create one original game asset: ${String(prompt).trim()}.`,
    `It takes the place of ${title ? `the ${title.toLowerCase()}` : 'a thing'} that stood in this level, and must look made for it: ${levelSaid(brief)}`,
    `The place it stands in is about ${x} m wide (X), ${y} m tall (Y) and ${z} m deep (Z). Build to fill about that much room; build at any convenient scale, the engine fits it to its place. Front faces +Z, base at y = 0, centred on the origin.`,
    'Build it as the hero of its own generation: the real construction of the thing, with thickness, joints, openings, fittings and wear, not a sketch of boxes. A player will walk up to it.',
    'Build only this one thing. No ground, terrain, sky, water, surrounding props, cameras, controls or GAME session. Animate only what moves by nature (a flame, a flag, a water wheel).',
  ];
  if (palette.length) lines.push(`LEVEL MATERIALS (reuse these same scans where they suit, so it belongs to the level): ${palette.map(({ id, where }) => (where.length ? `${id} (${where.join(', ')})` : id)).join('; ')}.`);
  return lines.join('\n');
}
/** The brief what surrounds a level is built from: what was asked, where the level stands, and how far away to begin. */
export function backgroundBrief({ prompt, footprint }, { brief = '', palette = [] } = {}) {
  const { centre, size, radius, ground } = footprint, from = round(radius * 1.08), to = round(Math.max(radius * 4, radius + 120)), sea = round(ground - .3);
  const lines = [
    `Create the surroundings of an existing level: ${String(prompt).trim()}.`,
    `The level is already built and is not yours to change: ${levelSaid(brief)}`,
    `It covers about ${size[0]} m by ${size[1]} m around x = ${centre[0]}, z = ${centre[1]}, with its ground at y = ${ground}. Build ONLY what lies beyond it: nothing nearer than ${from} m from that point, and out to about ${to} m, all the way round. Lay no floor, ground or sea bed across the level itself or at the height of its ground: beyond the level the land lies a little lower and meets its edge there, so no gap shows.`,
    `Build it as real geometry in metres with the engine helpers, seen from inside the level: mountains and hills as solid landforms named "mountain" or "hill", islands, reefs and sandbanks as solid landforms that stand up out of the sea, a town as buildings named "building" with windows, a forest with H.trees, rocks with H.rocks.`,
    `Where the surroundings are by the sea (open sea, an island, a coast, a reef, an atoll, a harbour), the sea is the first thing you build: ONE flat sheet named "sea", in a blue or green of water, at y = ${sea}, as wide as everything you build, passing under the level. The engine joins it to the level's shore and gives it waves and a horizon.`,
    'Name every part for what it is. Largest forms first, then what breaks their outline. No sky dome, sun, fog, camera, controls, player or GAME session. To change the hour or the sky, set root.userData.atmosphere to a mood.',
  ];
  if (palette.length) lines.push(`LEVEL MATERIALS (reuse these same scans where they suit): ${palette.map(({ id }) => id).join('; ')}.`);
  return lines.join('\n');
}

/**
 * One edit of a scene, from the writing of its code to its showing. `compose(source)`
 * gives { code, index } for the scene with the new piece in it; `generate()`
 * returns the piece's source; `render(code)` shows a scene and returns the
 * report of `H.setPieces`; `repair({ code, error })` may return corrected
 * source once. A piece that cannot be made to stand leaves the scene as it
 * was, on show and in its source, and the reason is thrown.
 */
export async function buildSceneEdit({ code, compose, generate, render, repair = null, cancelled = () => false }) {
  const stopped = () => Object.assign(new Error('The edit was stopped'), { code: 'cancelled' });
  let source, shown = false;
  try {
    source = await generate();
    for (let attempt = 0; ; attempt++) {
      if (cancelled()) throw stopped();
      const next = compose(source);
      let failure = null;
      try {
        shown = true;
        const entry = ((await render(next.code)) ?? [])[next.index];
        if (!entry?.ok) failure = entry?.error ?? 'The piece was not placed';
      } catch (error) { failure = String(error?.message ?? error); }
      if (cancelled()) throw stopped();
      if (!failure) return { code: next.code, source };
      if (attempt || !repair) throw new Error(failure);
      source = await repair({ code: source, error: failure });
    }
  } catch (error) {
    // What was on show before is put back; a scene that will not even show again is the caller's to report.
    if (shown) await Promise.resolve(render(code)).catch(() => {});
    throw error;
  }
}
