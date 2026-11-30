// What a building in a level is made of at the distance a player stands from it.
// A model asked for a town spends its whole answer on where things go: a house
// is a box, its windows and door are dark rectangles laid on the wall, its roof
// a slab as thin as paper. The same model asked for one house builds casings,
// glazing bars and a planked door, because the whole answer is that one house.
//
// These are the parts a level does not have the words for. A window is a casing
// that stands proud of the wall, a sash with glazing bars, glass that mirrors
// the sky, a sill and sometimes a blind; a door is a frame, planks, ledges,
// strap hinges, a ring and a step. A scene may ask for them (H.window, H.door),
// and a scene that pasted rectangles on its walls is given them at the same
// place and size. A roof slab is given the edge boards that make it read as
// thick. Everything is ordinary merged geometry: it exports, and one building's
// openings cost two or three draws however many there are.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { worldUV } from './productionGeometry.js';
import { roomBehind } from './rooms.js';

/** The bundled scan joinery is cut from. A pale veneer: grain and no board seams, so it suits a jamb, a plank and a fascia alike, and takes any stain. */
export const JOINERY_WOOD = 'black_walnut_veneer_01';
/** The stain over it: the brown of oiled oak. */
export const JOINERY_STAIN = 0xb59579;
/** The most openings dressed in one scene; the largest are done first. */
export const OPENING_LIMIT = 120;

const OPENING_WORDS = new Set(['window', 'windows', 'pane', 'glazing', 'fenetre', 'vitre', 'skylight', 'porthole']);
const DOOR_WORDS = new Set(['door', 'doors', 'doorway', 'gate', 'entrance', 'entry', 'porte', 'portail', 'hatch']);
// Flat things on a wall that are neither.
const NOT_OPENING = new Set(['sign', 'signboard', 'board', 'poster', 'painting', 'picture', 'banner', 'flag', 'shelf', 'step', 'steps', 'stair', 'mat', 'rug', 'carpet', 'plaque', 'screen', 'monitor', 'tv',
  'mirror', 'panel', 'vent', 'grille', 'grate', 'shutter', 'shutters', 'awning', 'canopy', 'beam', 'trim', 'frame', 'timber', 'post', 'plank', 'ledge', 'sill', 'lintel', 'chimney', 'roof', 'floor', 'ceiling',
  'ground', 'path', 'road', 'water', 'label', 'logo', 'target', 'map', 'clock', 'lamp', 'light', 'button', 'switch', 'lever', 'solar', 'crate', 'box', 'table', 'bench', 'blackboard', 'noticeboard']);
const ROOF_WORDS = new Set(['roof', 'roofs', 'rooftop', 'toit', 'toiture', 'shingle', 'shingles', 'eave', 'eaves', 'awning']);
const FLAT_SHAPES = new Set(['BoxGeometry', 'PlaneGeometry', 'RoundedBoxGeometry']);

const words = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const named = (node, root) => {
  const found = [];
  for (let at = node; at && at !== root; at = at.parent) found.push(...words(at.name));
  for (const material of [].concat(node.material ?? [])) found.push(...words(material?.name));
  return found;
};
// A node's own name and its material's, not those of the building it belongs to: 'house_window' is a window, a wall of 'window_shop' is not.
const own = node => [...words(node.name), ...[].concat(node.material ?? []).flatMap(material => words(material?.name))];
const any = (list, set) => list.some(word => set.has(word));
// Seen, not kept as authored, and not a part of joinery already made: the pane of a made window is not a rectangle pasted on a wall.
const shown = (node, root) => { for (let at = node; at; at = at.parent) { if (!at.visible || at.userData?.asAuthored || at.userData?.opening || at.userData?.dressedFrom) return false; if (at === root) break; } return true; };
const hslOf = color => color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
const hash = (x, y, z) => { const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return n - Math.floor(n); };

// ── Parts ────────────────────────────────────────────────────────────────────

// One board. `tone` multiplies the wood it is cut from: 1 is the wood itself, .15 wrought iron, above 1 a sun-bleached sill.
function board(w, h, d, x, y, z, tone = 1, bevel = 0) {
  const geometry = bevel > 0 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(bevel, Math.min(w, h, d) * .45)) : new THREE.BoxGeometry(w, h, d);
  geometry.translate(x, y, z);
  return toned(geometry, tone);
}
function toned(geometry, tone) {
  const count = geometry.attributes.position.count, colors = new Float32Array(count * 3), rgb = Array.isArray(tone) ? tone : [tone, tone, tone];
  for (let i = 0; i < count; i++) colors.set(rgb, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
// Merged, with the wood laid by the metre on every face.
function joined(parts, tile) {
  const merged = mergeGeometries(parts.map(part => part.index ? part.toNonIndexed() : part));
  parts.forEach(part => part.dispose());
  const geometry = worldUV(merged, tile);
  merged.dispose();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The geometry of a window `width` by `height`, centred on the origin with the
 * wall behind it at z = 0 and the street towards +Z. `scale` is the size of a
 * metre in the scene's units, so a house modelled 1.5 units long gets joinery
 * of its own size. Returns { frame, glass, cloth } geometries; cloth is null
 * where no blind is drawn.
 */
export function windowParts({ width = 1, height = 1.3, scale = 1, shutters = false, blind = 0, seed = 0 } = {}) {
  if (![width, height, scale].every(value => Number.isFinite(value) && value > 0)) throw new Error('A window needs a positive width, height and scale');
  const small = Math.min(width, height), casing = Math.min(small * .11, .1 * scale), proud = casing * .8, bar = casing * .34;
  const clearW = width - casing * 2, clearH = height - casing * 2, frame = [], bevel = casing * .12;
  // The casing stands proud of the wall; the head runs past the jambs and the sill throws a shadow under the opening.
  for (const side of [-1, 1]) frame.push(board(casing, height, proud, side * (width - casing) / 2, 0, proud / 2, .92, bevel));
  frame.push(board(width + casing * .7, casing * 1.15, proud * 1.2, 0, (height - casing) / 2 + casing * .08, proud * .6, .86, bevel));
  frame.push(board(clearW, casing * .8, proud * .8, 0, -(height - casing * .8) / 2, proud * .4, .9));
  frame.push(board(width + casing * 1.7, casing * .62, proud * 2.5, 0, -height / 2 - casing * .22, proud * 1.2, 1.12, bevel));
  // The sash: a thin frame against the glass, then bars dividing it into panes of a hand's reach.
  const sashZ = proud * .36, pane = Math.max(small * .46, .36 * scale);
  const columns = Math.max(1, Math.min(4, Math.round(clearW / pane))), rows = Math.max(1, Math.min(4, Math.round(clearH / pane)));
  for (const side of [-1, 1]) {
    frame.push(board(bar, clearH, bar, side * (clearW - bar) / 2, 0, sashZ, 1.05));
    frame.push(board(clearW - bar * 2, bar, bar, 0, side * (clearH - bar) / 2, sashZ, 1.05));
  }
  for (let i = 1; i < columns; i++) frame.push(board(bar * .7, clearH - bar * 2, bar * .8, -clearW / 2 + i * clearW / columns, 0, sashZ, 1.05));
  for (let i = 1; i < rows; i++) frame.push(board(clearW - bar * 2, bar * .7, bar * .8, 0, -clearH / 2 + i * clearH / rows, sashZ, 1.05));
  if (shutters) {
    // Open against the wall either side, boarded, with two ledges each.
    const leaf = clearW / 2, thick = proud * .45;
    for (const side of [-1, 1]) {
      const x = side * (width / 2 + leaf / 2 + casing * .15), slats = Math.max(2, Math.round(leaf / (.11 * scale)));
      for (let i = 0; i < slats; i++) frame.push(board(leaf / slats * .93, clearH, thick, x - leaf / 2 + (i + .5) * leaf / slats, 0, thick / 2, .7 + hash(seed, i, side) * .16));
      for (const level of [-.3, .3]) frame.push(board(leaf * .96, casing * .5, thick * .5, x, clearH * level, thick * 1.2, .62));
    }
  }
  const glass = new THREE.BoxGeometry(clearW, clearH, bar * .3).translate(0, 0, proud * .2);
  // A blind drawn part of the way down, behind the bars and against the glass.
  const drop = Math.min(.8, Math.max(0, blind)) * clearH;
  const cloth = drop > 0 ? new THREE.BoxGeometry(clearW - bar * 2, drop, bar * .2).translate(0, clearH / 2 - bar - drop / 2, proud * .2 + bar * .3) : null;
  return { frame: joined(frame, 1.2 * scale), glass, cloth, clear: { width: clearW, height: clearH }, panes: columns * rows };
}

/**
 * The geometry of a door `width` by `height`, centred on the origin with the
 * wall behind it at z = 0. A door wider than it is tall for one leaf is hung as
 * a pair. Returns { frame } and the number of leaves.
 */
export function doorParts({ width = 1, height = 2.1, scale = 1, seed = 0 } = {}) {
  if (![width, height, scale].every(value => Number.isFinite(value) && value > 0)) throw new Error('A door needs a positive width, height and scale');
  const small = Math.min(width, height), casing = Math.min(small * .1, .11 * scale), proud = casing * .85, parts = [], bevel = casing * .12;
  const clearW = width - casing * 2, clearH = height - casing, leaves = clearW > height * .72 ? 2 : 1, leafW = clearW / leaves, thick = proud * .5;
  for (const side of [-1, 1]) parts.push(board(casing, height, proud, side * (width - casing) / 2, 0, proud / 2, .82, bevel));
  parts.push(board(width + casing * .8, casing * 1.25, proud * 1.25, 0, (height - casing) / 2 + casing * .1, proud * .62, .76, bevel));
  // A worn step that stands out from the wall under the door.
  parts.push(board(width + casing * 1.4, casing * .7, proud * 3, 0, -height / 2 + casing * .35, proud * 1.5, 1.25, bevel));
  const bottom = -height / 2 + casing * .7, leafH = clearH - casing * .7, mid = bottom + leafH / 2;
  // A dark board behind the planks shows in the joints between them.
  parts.push(board(clearW, leafH, thick * .3, 0, mid, thick * .15, .28));
  for (let leaf = 0; leaf < leaves; leaf++) {
    const left = -clearW / 2 + leaf * leafW, planks = Math.max(3, Math.round(leafW / (.17 * scale))), plank = (leafW - casing * .08) / planks;
    for (let i = 0; i < planks; i++) parts.push(board(plank * .94, leafH, thick, left + casing * .04 + (i + .5) * plank, mid, thick * .65, .88 + hash(seed, i, leaf) * .24, plank * .06));
    // Hung on the outer edge of each leaf: straps run in from the hinge, the ring sits by the meeting edge.
    const hinge = leaves === 2 ? (leaf ? 1 : -1) : -1, centre = left + leafW / 2;
    for (const level of [.2, .8]) {
      const y = bottom + leafH * level;
      parts.push(board(leafW * .92, casing * .85, thick * .5, centre, y, thick * 1.35, .78, bevel));
      parts.push(board(leafW * .56, casing * .36, thick * .22, centre + hinge * leafW * .2, y, thick * 1.7, .16));
    }
    const ringX = centre - hinge * leafW * .32, ringY = bottom + leafH * .48, ring = casing * .42;
    parts.push(board(casing * .5, casing * .9, thick * .2, ringX, ringY + ring * .6, thick * 1.25, .16));
    parts.push(toned(new THREE.TorusGeometry(ring, ring * .16, 6, 16).translate(ringX, ringY - ring * .3, thick * 1.45), .14));
  }
  return { frame: joined(parts, 1.2 * scale), leaves };
}

// ── The materials every opening in a scene shares ────────────────────────────

/**
 * Builds windows and doors for one scene. `scanned(id, options)` resolves a
 * bundled scan; the joinery is made at once in a plain wood colour and takes
 * the scan when it arrives, so a scene never waits to exist. `settled()`
 * resolves when it has. With `rooms` (gen3d/rooms.js) every pane shows the
 * room behind it: one glass serves them all, lit or not, and each window is
 * told its own room.
 */
export function architect({ scanned, rooms = null } = {}) {
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a3c, roughness: .74, metalness: 0, vertexColors: true });
  wood.name = 'joinery';
  // Window glass by day is a dark mirror: it shows the sky, not the room.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1319, roughness: .06, metalness: 0, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.7 });
  glass.name = 'window_glass';
  if (rooms) rooms.dress(glass);
  let windows = 0;
  const lit = new Map();
  const cloth = new THREE.MeshStandardMaterial({ color: 0xcfc6b2, roughness: .96, metalness: 0 });
  cloth.name = 'window_blind';
  let pending = null;
  const want = () => {
    if (pending || typeof scanned !== 'function') return;
    pending = Promise.resolve().then(() => scanned(JOINERY_WOOD, { vertexColors: true })).then(scan => {
      if (!scan?.map) return;
      // The scan carries the grain and the stain its colour; the vertex tones still tell a jamb from a hinge.
      wood.color.set(JOINERY_STAIN);
      Object.assign(wood, { map: scan.map, normalMap: scan.normalMap, roughnessMap: scan.roughnessMap, roughness: 1 });
      if (scan.normalScale) wood.normalScale.copy(scan.normalScale);
      wood.needsUpdate = true;
    }).catch(() => {});
  };
  // A window that was painted as lit stays lit, in the colour it was given.
  const glow = color => {
    const key = color.getHex();
    if (!lit.has(key)) {
      const material = glass.clone();
      material.name = 'window_glass_lit'; material.emissive = color.clone(); material.emissiveIntensity = 1.6; material.color.copy(color).multiplyScalar(.25);
      lit.set(key, material);
    }
    return lit.get(key);
  };
  const mesh = (geometry, material, name, cast = true) => { const node = new THREE.Mesh(geometry, material); node.name = name; node.castShadow = cast; node.receiveShadow = true; return node; };
  function window(options = {}) {
    want();
    const { frame, glass: pane, cloth: blind, clear, panes } = windowParts(options), group = new THREE.Group();
    group.name = options.name ?? 'window';
    group.add(mesh(frame, wood, 'window_frame'));
    // With rooms, a lit window is a room with its lamp on; without, it is the flat glow it always was.
    if (rooms) roomBehind(pane, { width: clear.width, height: clear.height, seed: options.seed ?? ++windows * 17.3, scale: options.scale ?? 1, lit: options.lit ?? false });
    group.add(mesh(pane, rooms || !options.lit ? glass : glow(new THREE.Color(options.lit === true ? 0xffc670 : options.lit)), 'window_pane', false));
    if (blind) group.add(mesh(blind, cloth, 'window_blind', false));
    group.userData.opening = { kind: 'window', width: options.width ?? 1, height: options.height ?? 1.3, clear, panes };
    return group;
  }
  function door(options = {}) {
    want();
    const { frame, leaves } = doorParts(options), group = new THREE.Group();
    // A door stands on its threshold: it is placed where the floor meets the wall, as anything standing is.
    frame.translate(0, (options.height ?? 2.1) / 2, 0);
    group.name = options.name ?? 'door';
    group.add(mesh(frame, wood, 'door_leaf'));
    group.userData.opening = { kind: 'door', width: options.width ?? 1, height: options.height ?? 2.1, leaves };
    return group;
  }
  return { window, door, wood, glass, want, settled: () => pending ?? Promise.resolve() };
}

// ── Rectangles pasted on walls ───────────────────────────────────────────────

// A flat upright rectangle in the world: its centre, its two in-plane axes with their sizes, and the way it faces.
function upright(node, scale) {
  const geometry = node.geometry;
  if (!FLAT_SHAPES.has(geometry.type) || geometry.attributes.position.count > 400) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const extent = geometry.boundingBox.getSize(new THREE.Vector3()), centre = geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(node.matrixWorld);
  const axes = [0, 1, 2].map(i => { const axis = new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i), length = axis.length(); return { dir: axis.divideScalar(length || 1), size: extent.getComponent(i) * length }; });
  const order = [...axes].sort((a, b) => a.size - b.size), [thin, ...plane] = order;
  // Thin against its face, facing sideways, with one edge standing straight up.
  if (!(plane[0].size > 0) || thin.size > Math.max(.2 * scale, plane[0].size * .16) || Math.abs(thin.dir.y) > .2) return null;
  const up = plane.find(axis => Math.abs(axis.dir.y) > .9), across = plane.find(axis => axis !== up);
  if (!up || !across) return null;
  return { centre, normal: thin.dir.clone(), width: across.size, height: up.size, depth: thin.size, across: across.dir.clone() };
}

// The wall a rectangle lies on: a larger solid whose face it sits against. Returns how far the face is along the rectangle's normal, and the wall.
function wallBehind(panel, walls, scale) {
  let best = null;
  for (const wall of walls) {
    if (wall.node === panel.node || wall.node.parent === panel.node) continue;
    const local = panel.centre.clone().applyMatrix4(wall.inverse), box = wall.box, size = wall.size;
    // Which of the wall's faces the rectangle faces, and whether its centre lies within that face.
    const normal = panel.normal.clone().transformDirection(wall.inverse);
    const axis = Math.abs(normal.x) > Math.abs(normal.y) && Math.abs(normal.x) > Math.abs(normal.z) ? 0 : Math.abs(normal.y) >= Math.abs(normal.z) ? 1 : 2;
    if (Math.abs(normal.getComponent(axis)) < .96) continue;
    const others = [0, 1, 2].filter(i => i !== axis);
    if (others.some(i => local.getComponent(i) < box.min.getComponent(i) || local.getComponent(i) > box.max.getComponent(i))) continue;
    const span = wall.metres.getComponent(axis), unit = span / Math.max(size.getComponent(axis), 1e-9);
    const mid = (box.min.getComponent(axis) + box.max.getComponent(axis)) / 2, side = local.getComponent(axis) >= mid ? 1 : -1;
    const face = side > 0 ? box.max.getComponent(axis) : box.min.getComponent(axis), gap = (local.getComponent(axis) - face) * side * unit;
    // On the surface or let into it a little; not floating off it and not buried in the middle of a solid.
    if (gap > Math.max(.14 * scale, panel.depth) || gap < -Math.max(.3 * scale, panel.depth * 1.5)) continue;
    const faceArea = others.reduce((area, i) => area * wall.metres.getComponent(i), 1);
    if (faceArea < panel.width * panel.height * 2.2 || wall.height < panel.height * 1.05) continue;
    if (!best || faceArea < best.faceArea) best = { wall, axis, side, face, faceArea, out: new THREE.Vector3().setComponent(axis, side).transformDirection(wall.node.matrixWorld) };
  }
  return best;
}

/**
 * The rectangles under `root` that stand for windows and doors: flat, upright,
 * lying on the face of something larger, and either named for what they are or
 * painted the dark, glassy or lamplit colour a model gives an opening. `strict`
 * (a single object) takes only the named ones. `scale` is the size of a metre.
 * Returns [{ node, kind, width, height, centre, out, across, lit }], largest first.
 */
export function findPastedOpenings(root, { strict = false, scale = 1 } = {}) {
  root.updateWorldMatrix(true, true);
  const walls = [], panels = [];
  root.traverse(node => {
    if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh || !node.geometry?.attributes?.position || node.userData?.retired || node.userData?.excludeFromBBox || !shown(node, root)) return;
    const geometry = node.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox, size = box.getSize(new THREE.Vector3());
    const metres = new THREE.Vector3(...[0, 1, 2].map(i => size.getComponent(i) * new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i).length()));
    const world = new THREE.Box3().copy(box).applyMatrix4(node.matrixWorld);
    // Anything with three real dimensions can be a wall: a house body, a tower drum's flat side, a slab of masonry.
    if (Math.min(metres.x, metres.y, metres.z) > 0 && [...metres.toArray()].sort((a, b) => a - b)[1] >= .6 * scale)
      walls.push({ node, box, size, metres, inverse: node.matrixWorld.clone().invert(), height: world.max.y - world.min.y, floor: world.min.y });
    const flat = Array.isArray(node.material) ? null : upright(node, scale);
    if (flat) panels.push({ node, ...flat });
  });
  const found = [];
  for (const panel of panels) {
    const material = panel.node.material, names = own(panel.node), near = named(panel.node, root);
    const door = any(names, DOOR_WORDS), window = any(names, OPENING_WORDS), called = door || window;
    if (!called && (strict || any(names, NOT_OPENING) || material.map)) continue;
    // A rectangle nobody named is an opening only at the size openings come in. One named a door or a window is one at any size its wall allows:
    // on a single small building the metre is a guess, and a shed's door is most of its height.
    if (panel.width < .25 * scale || panel.height < .25 * scale || (!called && (panel.width > 6 * scale || panel.height > 4.5 * scale))) continue;
    const hsl = material.color?.isColor ? hslOf(material.color) : null, glow = material.emissive?.isColor && material.emissive.getHex() > 0 && (material.emissiveIntensity ?? 1) > 0;
    const dark = !!hsl && hsl.l < .2, glassy = !!hsl && hsl.h > .48 && hsl.h < .68 && hsl.s > .15 && ((material.roughness ?? 1) < .4 || (material.transparent && material.opacity < 1));
    if (!called && !dark && !glassy && !glow) continue;
    const host = wallBehind(panel, walls, scale);
    if (!host) continue;
    // A door stands on the floor of its wall and is taller than it is wide; anything else in a wall is a window.
    const sill = panel.centre.y - panel.height / 2 - host.wall.floor;
    const kind = door ? 'door' : window ? 'window' : sill < Math.max(.3 * scale, host.wall.height * .1) && panel.height > panel.width * 1.25 && panel.height >= 1.5 * scale && !glassy && !glow ? 'door' : 'window';
    if (!called && kind === 'window' && any(near, DOOR_WORDS) && !any(near, OPENING_WORDS) && sill < .3 * scale) continue;
    const out = host.out, across = panel.across.clone();
    // Seen from the street the unit's x runs to the right: x cross y must point out of the wall.
    if (new THREE.Vector3().crossVectors(across, new THREE.Vector3(0, 1, 0)).dot(out) < 0) across.negate();
    // On the face of the wall, wherever in its thickness the rectangle was put.
    const face = panel.centre.clone().applyMatrix4(host.wall.inverse).setComponent(host.axis, host.face).applyMatrix4(host.wall.node.matrixWorld);
    found.push({ node: panel.node, kind, width: panel.width, height: panel.height, centre: face, out, across, lit: glow ? material.emissive.clone() : null, host: host.wall.node });
  }
  return found.sort((a, b) => b.width * b.height - a.width * a.height);
}

/**
 * Puts a made window or door where each pasted rectangle was, the same size,
 * on the face of its wall, and takes the rectangle out of the picture. A pane
 * drawn inside a frame, or two panes side by side, become one window. Returns
 * how many openings were made.
 */
export function dressOpenings(root, { build, strict = false, scale = 1, limit = OPENING_LIMIT } = {}) {
  if (!build?.window || !build?.door) return 0;
  const found = findPastedOpenings(root, { strict, scale });
  // Rectangles that overlap on one wall are one opening: a frame behind its glass, or the two lights of a casement.
  const groups = [];
  for (const item of found) {
    const group = groups.find(other => other.host === item.host && other.kind === item.kind && other.out.dot(item.out) > .98 && overlaps(other, item, scale));
    if (group) merge(group, item); else groups.push({ ...item, nodes: [item.node] });
  }
  let made = 0;
  for (const item of groups.slice(0, limit)) {
    const seed = item.centre.x * 3.1 + item.centre.z * 7.7 + item.centre.y;
    // Where the metre is a guess (a single object), a door says what it is: a door is about two of them tall, and its planks are sized to match.
    const doorScale = strict ? Math.min(Math.max(scale, item.height / 2.6), item.height / 1.7) : scale;
    const unit = item.kind === 'door' ? build.door({ width: item.width, height: item.height, scale: doorScale, seed })
      : build.window({ width: item.width, height: item.height, scale, seed, lit: item.lit ?? false,
        // One window in three has a blind part drawn, and never the same height twice in a row.
        blind: !item.lit && hash(seed, 1, 2) < .34 ? .18 + hash(seed, 3, 4) * .4 : 0 });
    const at = item.kind === 'door' ? item.centre.clone().setY(item.centre.y - item.height / 2) : item.centre;
    const basis = new THREE.Matrix4().makeBasis(item.across, new THREE.Vector3(0, 1, 0), item.out).setPosition(at);
    const parent = item.nodes[0].parent ?? root;
    parent.updateWorldMatrix(true, false);
    unit.applyMatrix4(parent.matrixWorld.clone().invert().multiply(basis));
    unit.userData.dressedFrom = item.kind;
    parent.add(unit);
    for (const node of item.nodes) { node.visible = false; node.layers.disableAll(); node.userData.retired = item.kind; }
    made++;
  }
  return made;
}
function span(item) { const half = item.across.clone().multiplyScalar(item.width / 2); return { a: item.centre.clone().sub(half), b: item.centre.clone().add(half), y0: item.centre.y - item.height / 2, y1: item.centre.y + item.height / 2 }; }
function overlaps(a, b, scale) {
  const along = a.across, origin = a.centre, pa = span(a), pb = span(b), slack = .06 * scale;
  const [a0, a1] = [pa.a, pa.b].map(p => p.clone().sub(origin).dot(along)).sort((x, y) => x - y), [b0, b1] = [pb.a, pb.b].map(p => p.clone().sub(origin).dot(along)).sort((x, y) => x - y);
  return a0 <= b1 + slack && b0 <= a1 + slack && pa.y0 <= pb.y1 + slack && pb.y0 <= pa.y1 + slack;
}
function merge(group, item) {
  const along = group.across, origin = group.centre.clone(), pa = span(group), pb = span(item);
  const xs = [pa.a, pa.b, pb.a, pb.b].map(p => p.clone().sub(origin).dot(along)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(pa.y0, pb.y0), y1 = Math.max(pa.y1, pb.y1);
  group.centre.copy(origin).addScaledVector(along, (x0 + x1) / 2).setY((y0 + y1) / 2);
  group.width = x1 - x0; group.height = y1 - y0; group.lit ??= item.lit; group.nodes.push(item.node);
}

// ── Roof slabs ───────────────────────────────────────────────────────────────

/**
 * Gives every thin roof slab under `root` the boards that close its edges: a
 * fascia along each side, deeper than the slab, so the roof reads as rafters
 * under tiles and not as a sheet. A slab is a box named for a roof or covered
 * in a roofing scan. Returns how many were trimmed.
 */
export function trimRoofs(root, { build, scale = 1, limit = 80 } = {}) {
  if (!build?.wood) return 0;
  root.updateWorldMatrix(true, true);
  const slabs = [], floor = new THREE.Box3().setFromObject(root).min.y;
  root.traverse(node => {
    if (!node.isMesh || node.isInstancedMesh || node.userData?.retired || node.userData?.roofTrim || Array.isArray(node.material) || !shown(node, root)) return;
    const geometry = node.geometry;
    if (geometry.type !== 'BoxGeometry' && geometry.type !== 'RoundedBoxGeometry') return;
    // "castle_wall_slates" is a wall of slate, not a roof of it.
    const scan = node.material?.name ?? '';
    if (!any(named(node, root), ROOF_WORDS) && !(/^scanned:.*(roof|slate|shingle|riet|bitumen)/.test(scan) && !/wall|floor|brick|paving/.test(scan))) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const extent = geometry.boundingBox.getSize(new THREE.Vector3()), lengths = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(node.matrixWorld, i).length());
    const metres = [0, 1, 2].map(i => extent.getComponent(i) * lengths[i]), thin = metres.indexOf(Math.min(...metres)), wide = [0, 1, 2].filter(i => i !== thin);
    // A slab: thin for its width, and wide enough to roof something.
    if (metres[thin] > Math.max(.22 * scale, Math.min(metres[wide[0]], metres[wide[1]]) * .12) || Math.min(metres[wide[0]], metres[wide[1]]) < .8 * scale) return;
    // A roof is over something. A slab lying on the floor is a plinth, a step or a terrace.
    if (new THREE.Box3().setFromObject(node).min.y < floor + .5 * scale) return;
    slabs.push({ node, extent, lengths, metres, thin, wide, centre: geometry.boundingBox.getCenter(new THREE.Vector3()) });
  });
  let trimmed = 0;
  for (const { node, lengths, metres, thin, wide, centre } of slabs.slice(0, limit)) {
    // Built in metres in the slab's own frame, then returned to whatever scale the slab was stretched by.
    const deep = Math.max(.16 * scale, metres[thin] * 2.2), plank = .045 * scale, parts = [], lower = (metres[thin] - deep) / 2;
    for (const [along, cross] of [[wide[0], wide[1]], [wide[1], wide[0]]]) for (const side of [-1, 1]) {
      const size = [0, 0, 0], at = [0, 0, 0];
      size[along] = metres[along] + plank * 2; size[cross] = plank; size[thin] = deep;
      at[cross] = side * (metres[cross] + plank) / 2; at[thin] = lower;
      parts.push(board(size[0], size[1], size[2], at[0], at[1], at[2], .7 + hash(at[0], at[1], at[2]) * .12, plank * .2));
    }
    const fascia = new THREE.Mesh(joined(parts, 1.2 * scale), build.wood);
    fascia.name = 'roof_fascia'; fascia.castShadow = true; fascia.receiveShadow = true;
    fascia.position.copy(centre); fascia.scale.set(1 / lengths[0], 1 / lengths[1], 1 / lengths[2]);
    fascia.userData.dressedFrom = 'roof';
    node.add(fascia); node.userData.roofTrim = true;
    trimmed++;
  }
  // The same wood as the doors and windows, asked for once whichever is met first.
  if (trimmed) build.want?.();
  return trimmed;
}
