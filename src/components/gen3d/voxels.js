// Voxels: a world of blocks drawn as the few large faces it shows.
//
// A build of blocks is the cheapest thing to describe and the dearest to draw
// as described: a thousand boxes are a thousand draw calls and twelve thousand
// triangles, nearly all of them faces pressed against another block where
// nobody will ever see them. Games made of blocks do not draw blocks. They
// keep the cells, and draw for each run of like faces in a plane one rectangle
// (greedy meshing), a chunk of the world at a time, so that changing a block
// remakes sixteen cells cubed and not the world.
//
// Two ways in. `createVoxels` is that world, for a scene that asks for it
// (`H.voxels`). `mergeBlocks` is for the scene that did not: it finds boxes of
// one size stacked on one grid and draws them as their shell, leaving the boxes
// in the graph, hidden; `watchBlocks` puts them back the moment the scene
// moves one, since a script may be holding any of them.

import * as THREE from 'three';
import { hookOf } from './gpu.js';

/** Cells along each side of a chunk of a voxel world. */
export const CHUNK = 16;
/** The fewest touching blocks worth merging: below it the draw calls saved do not pay for the lost handles. */
export const LEAST_BLOCKS = 96;
// The most cells a merged build may span, filled or not.
const MOST_CELLS = 4e6;
// The share of a build's blocks that must touch another for it to be a build and not things set out on a grid.
const TOUCHING = .6;

/**
 * Greedy meshing. `get(x, y, z)` gives the kind of block in a cell (0 for
 * none) and is asked one cell beyond `dims` on every side, for what lies next
 * door. Returns the rectangles to draw: for each plane across each axis, the
 * faces between a block and open air, joined into the largest runs of one
 * kind. A face belongs to the block inside `dims`, so neighbouring chunks
 * never draw the same one.
 */
export function greedyQuads(get, dims) {
  const quads = [];
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3, x = [0, 0, 0], q = [0, 0, 0], wide = dims[u], high = dims[v], mask = new Int32Array(wide * high);
    q[d] = 1;
    for (x[d] = -1; x[d] < dims[d];) {
      let n = 0;
      for (x[v] = 0; x[v] < high; x[v]++) for (x[u] = 0; x[u] < wide; x[u]++) {
        const a = get(x[0], x[1], x[2]), b = get(x[0] + q[0], x[1] + q[1], x[2] + q[2]);
        mask[n++] = a && !b ? (x[d] >= 0 ? a : 0) : !a && b ? (x[d] + 1 < dims[d] ? -b : 0) : 0;
      }
      x[d]++;
      n = 0;
      for (let j = 0; j < high; j++) for (let i = 0; i < wide;) {
        const kind = mask[n];
        if (!kind) { i++; n++; continue; }
        let w = 1, h = 1;
        while (i + w < wide && mask[n + w] === kind) w++;
        grow: for (; j + h < high; h++) for (let k = 0; k < w; k++) if (mask[n + k + h * wide] !== kind) break grow;
        quads.push({ axis: d, back: kind < 0, at: x[d], u: i, v: j, w, h, id: Math.abs(kind) });
        for (let l = 0; l < h; l++) for (let k = 0; k < w; k++) mask[n + k + l * wide] = 0;
        i += w; n += w;
      }
    }
  }
  return quads;
}

/**
 * The rectangles as buffers: positions (cells times `size`, from `origin`),
 * normals, texture coordinates that repeat once a block with the block's up
 * as the texture's, and indices sorted by kind with one group for each.
 */
export function quadBuffers(quads, { size = [1, 1, 1], origin = [0, 0, 0] } = {}) {
  const sorted = [...quads].sort((a, b) => a.id - b.id), position = new Float32Array(sorted.length * 12), normal = new Float32Array(sorted.length * 12), uv = new Float32Array(sorted.length * 8);
  const index = new Uint32Array(sorted.length * 6), groups = [], corners = [[0, 0], [1, 0], [1, 1], [0, 1]], at = [0, 0, 0];
  sorted.forEach((quad, n) => {
    const d = quad.axis, u = (d + 1) % 3, v = (d + 2) % 3;
    for (let c = 0; c < 4; c++) {
      const [cu, cv] = corners[quad.back ? 3 - c : c];
      at[d] = quad.at; at[u] = quad.u + cu * quad.w; at[v] = quad.v + cv * quad.h;
      for (let axis = 0; axis < 3; axis++) { position[n * 12 + c * 3 + axis] = origin[axis] + at[axis] * size[axis]; normal[n * 12 + c * 3 + axis] = axis === d ? (quad.back ? -1 : 1) : 0; }
      // Across the top the texture runs with x and z; up a side its height is the block's.
      const along = cu * quad.w, up = cv * quad.h;
      uv[n * 8 + c * 2] = d === 2 ? along : up; uv[n * 8 + c * 2 + 1] = d === 2 ? up : along;
    }
    index.set([n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3], n * 6);
    const last = groups[groups.length - 1];
    if (last?.id === quad.id) last.count += 6; else groups.push({ id: quad.id, start: n * 6, count: 6 });
  });
  return { position, normal, uv, index, groups };
}

function geometryOf(buffers) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(buffers.index, 1));
  buffers.groups.forEach((group, slot) => geometry.addGroup(group.start, group.count, slot));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/**
 * A world of blocks. `palette` gives each kind (a whole number from 1) a
 * colour or a material of its own; `size` is the side of a block. Blocks are
 * set and cleared a cell at a time or a box at a time, and `build()` draws
 * what changed, a chunk at a time. `object` is the Group to add to a scene.
 */
export function createVoxels({ size = 1, palette = {}, chunk = CHUNK, roughness = .9 } = {}) {
  const side = Math.max(1e-6, Number(size) || 1), chunks = new Map(), dirty = new Set(), materials = new Map(), object = new THREE.Group();
  object.name = 'voxels'; object.userData.voxels = true;
  const key = (cx, cy, cz) => `${cx},${cy},${cz}`, part = value => Math.floor(value / chunk), within = value => ((value % chunk) + chunk) % chunk;
  const materialOf = id => {
    if (!materials.has(id)) {
      const given = palette[id];
      materials.set(id, given?.isMaterial ? given : new THREE.MeshStandardMaterial({ color: given ?? 0x9a9a9a, roughness, metalness: 0 }));
    }
    return materials.get(id);
  };
  const world = {
    object, size: side, count: 0,
    /** The kind of block at a cell: 0 for none. */
    get(x, y, z) {
      const held = chunks.get(key(part(x), part(y), part(z)));
      return held ? held.cells[(within(z) * chunk + within(y)) * chunk + within(x)] : 0;
    },
    /** Puts a block of kind `id` in a cell, or clears it with 0. Drawn at the next `build()`. */
    set(x, y, z, id = 1) {
      x = Math.round(x); y = Math.round(y); z = Math.round(z); id = Math.max(0, Math.min(65535, Math.round(id) || 0));
      const cx = part(x), cy = part(y), cz = part(z), name = key(cx, cy, cz);
      let held = chunks.get(name);
      if (!held) { if (!id) return world; held = { at: [cx, cy, cz], cells: new Uint16Array(chunk ** 3), filled: 0, mesh: null }; chunks.set(name, held); }
      const slot = (within(z) * chunk + within(y)) * chunk + within(x), before = held.cells[slot];
      if (before === id) return world;
      held.cells[slot] = id; held.filled += (id ? 1 : 0) - (before ? 1 : 0); world.count += (id ? 1 : 0) - (before ? 1 : 0);
      dirty.add(name);
      // A block on the edge of a chunk hides or bares a face of the chunk next door.
      const local = [within(x), within(y), within(z)], near = [cx, cy, cz];
      for (let axis = 0; axis < 3; axis++) for (const step of [-1, 1]) {
        if (local[axis] !== (step < 0 ? 0 : chunk - 1)) continue;
        near[axis] += step; const beside = key(near[0], near[1], near[2]); near[axis] -= step;
        if (chunks.has(beside)) dirty.add(beside);
      }
      return world;
    },
    /** Fills the box of cells from `from` to `to`, both included. */
    fill(from, to, id = 1) {
      const lo = from.map((value, axis) => Math.round(Math.min(value, to[axis]))), hi = from.map((value, axis) => Math.round(Math.max(value, to[axis])));
      for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) world.set(x, y, z, id);
      return world;
    },
    /** The height of the ground at a point of the world (in its own units): the top of the highest block there, or `none`. */
    heightAt(x, z, none = -Infinity) {
      const cx = Math.floor(x / side), cz = Math.floor(z / side);
      let top = none;
      for (const held of chunks.values()) {
        if (!held.filled || held.at[0] !== part(cx) || held.at[2] !== part(cz)) continue;
        for (let y = chunk - 1; y >= 0; y--) if (held.cells[(within(cz) * chunk + y) * chunk + within(cx)]) { top = Math.max(top, (held.at[1] * chunk + y + 1) * side); break; }
      }
      return top;
    },
    /** Draws what changed since the last call. Returns how many chunks were remade. */
    build() {
      let made = 0;
      for (const name of dirty) {
        const held = chunks.get(name);
        if (!held) continue;
        const [cx, cy, cz] = held.at, quads = held.filled ? greedyQuads((x, y, z) => world.get(cx * chunk + x, cy * chunk + y, cz * chunk + z), [chunk, chunk, chunk]) : [];
        if (held.mesh) { held.mesh.geometry.dispose(); object.remove(held.mesh); held.mesh = null; }
        if (!held.filled) { chunks.delete(name); made++; continue; }
        if (quads.length) {
          const buffers = quadBuffers(quads, { size: [side, side, side], origin: [cx * chunk * side, cy * chunk * side, cz * chunk * side] });
          held.mesh = new THREE.Mesh(geometryOf(buffers), buffers.groups.map(group => materialOf(group.id)));
          held.mesh.name = `voxels_${name.replace(/,/g, '_')}`; held.mesh.castShadow = held.mesh.receiveShadow = true;
          // Its faces are flat and its corners square by design: nothing is to round them.
          held.mesh.userData.sharp = true;
          object.add(held.mesh);
        }
        made++;
      }
      dirty.clear();
      return made;
    },
    /** How it is drawn now: for a budget, or a test. */
    stats() {
      let triangles = 0, meshes = 0;
      for (const held of chunks.values()) if (held.mesh) { meshes++; triangles += held.mesh.geometry.index.count / 3; }
      return { blocks: world.count, chunks: chunks.size, meshes, triangles };
    },
    dispose() {
      for (const held of chunks.values()) if (held.mesh) { held.mesh.geometry.dispose(); object.remove(held.mesh); }
      for (const [id, material] of materials) if (!palette[id]?.isMaterial) material.dispose();
      chunks.clear(); dirty.clear(); materials.clear(); world.count = 0;
    },
  };
  return world;
}

// ── Boxes a scene stacked by hand ────────────────────────────────────────────

const PLAIN = ['isMeshStandardMaterial', 'isMeshLambertMaterial', 'isMeshPhongMaterial', 'isMeshToonMaterial', 'isMeshBasicMaterial'];
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'alphaMap', 'displacementMap', 'lightMap'];
// What a scene says of a block it means to use: such a block keeps its own mesh.
const HANDLED = /drag|interact|click|action|trigger|door|pick|collect|health|enemy|player|animat|spin|move|physics|body|break|mine|destroy/i;

// How a material looks, for two made alike to be drawn as one. Null for one that cannot be merged.
function lookOf(material) {
  if (!material || Array.isArray(material) || !PLAIN.some(kind => material[kind]) || material.transparent || material.opacity < 1 || material.alphaTest > 0 || material.wireframe || material.visible === false) return null;
  if (material.transmission > 0 || material.vertexColors || hookOf(material) || material.isNodeMaterial) return null;
  if (MAPS.some(slot => material[slot])) return `own:${material.uuid}`;
  return [material.type, material.color?.getHex?.() ?? 0, material.emissive?.getHex?.() ?? 0, material.emissiveIntensity ?? 1, material.roughness ?? 0, material.metalness ?? 0, material.flatShading ? 1 : 0, material.side, material.clearcoat ?? 0].join(':');
}

// What a script changes when it recolours, fades or hides a block. The finishing passes patch a material's shader
// without touching any of it, so this, and not the whole look, is what a merged build is watched by.
const tintOf = material => (material ? `${material.color?.getHex?.() ?? 0}:${material.emissive?.getHex?.() ?? 0}:${material.opacity}:${material.transparent ? 1 : 0}:${material.visible === false ? 0 : 1}` : '');

const plainBox = node => {
  const geometry = node.geometry, q = geometry?.parameters;
  if (!node.isMesh || node.isInstancedMesh || node.isSkinnedMesh || geometry?.type !== 'BoxGeometry' || node.children.length || node.userData?.retired || node.userData?.excludeFromBBox) return null;
  if (!(q?.width > 0 && q.height > 0 && q.depth > 0) || geometry.attributes.position?.count !== 24 || geometry.morphAttributes?.position) return null;
  if (!node.visible || node.matrixAutoUpdate === false || node.renderOrder !== 0) return null;
  const data = node.userData ?? {};
  if (Object.keys(data).some(name => HANDLED.test(name) || typeof data[name] === 'function')) return null;
  const turn = node.quaternion, scale = node.scale;
  if (Math.abs(turn.w) < 1 - 1e-6 || !(scale.x > 0 && scale.y > 0 && scale.z > 0)) return null;
  return [q.width * scale.x, q.height * scale.y, q.depth * scale.z];
};

/**
 * Finds the builds of blocks under `root`: boxes of one size, standing on one
 * grid under one parent, most of them touching another. `skip` names what
 * must keep its own mesh. Returns, for each build, its blocks with the cell
 * each stands in.
 */
export function findBlockBuilds(root, { skip = null, least = LEAST_BLOCKS } = {}) {
  const lots = new Map();
  root?.traverse?.(node => {
    if (skip?.has(node) || !node.parent) return;
    for (let at = node; at; at = at.parent) { if (!at.visible || skip?.has(at)) return; if (at === root) break; }
    const size = plainBox(node), look = size && lookOf(node.material);
    if (!look) return;
    // Blocks of one size whose places differ by whole blocks are on one grid: what is left over says which.
    const rest = axis => { const cells = node.position.getComponent(axis) / size[axis], over = cells - Math.floor(cells); return (over > 1 - 5e-4 ? 0 : over).toFixed(3); };
    const name = `${node.parent.uuid}|${size.map(value => value.toPrecision(6)).join('x')}|${rest(0)},${rest(1)},${rest(2)}`;
    if (!lots.has(name)) lots.set(name, { parent: node.parent, size, blocks: [] });
    lots.get(name).blocks.push({ node, look });
  });
  const builds = [];
  for (const lot of lots.values()) {
    if (lot.blocks.length < least) continue;
    // Each block's cell, counted from the first: on one grid they are whole blocks apart.
    const first = lot.blocks[0].node.position, cell = lot.blocks.map(({ node }) => lot.size.map((side, axis) => Math.round((node.position.getComponent(axis) - first.getComponent(axis)) / side)));
    const lo = [0, 1, 2].map(axis => Math.min(...cell.map(at => at[axis]))), hi = [0, 1, 2].map(axis => Math.max(...cell.map(at => at[axis])));
    const dims = lo.map((from, axis) => hi[axis] - from + 1);
    if (dims[0] * dims[1] * dims[2] > MOST_CELLS) continue;
    const taken = new Set(cell.map(at => at.join()));
    const touching = cell.filter(([x, y, z]) => taken.has(`${x + 1},${y},${z}`) || taken.has(`${x - 1},${y},${z}`) || taken.has(`${x},${y + 1},${z}`) || taken.has(`${x},${y - 1},${z}`) || taken.has(`${x},${y},${z + 1}`) || taken.has(`${x},${y},${z - 1}`)).length;
    if (touching < lot.blocks.length * TOUCHING) continue;
    builds.push({ parent: lot.parent, size: lot.size, lo, dims, corner: lot.size.map((side, axis) => first.getComponent(axis) - side / 2 + lo[axis] * side), blocks: lot.blocks.map((block, n) => ({ ...block, cell: cell[n] })) });
  }
  return builds;
}

/**
 * Draws every build of blocks under `root` as its shell: one mesh for a
 * build, a group of faces for each look. The blocks stay where they were,
 * hidden. Returns what was merged, for `watchBlocks` and for whoever counts.
 */
export function mergeBlocks(root, options = {}) {
  const merges = [];
  for (const build of findBlockBuilds(root, options)) {
    const { dims, lo, size } = build, cells = new Uint16Array(dims[0] * dims[1] * dims[2]), looks = new Map(), materials = [];
    for (const block of build.blocks) {
      if (!looks.has(block.look)) { looks.set(block.look, materials.length + 1); materials.push(block.node.material); }
      const [x, y, z] = block.cell;
      cells[((z - lo[2]) * dims[1] + (y - lo[1])) * dims[0] + (x - lo[0])] = looks.get(block.look);
    }
    const get = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2] ? 0 : cells[(z * dims[1] + y) * dims[0] + x]);
    const buffers = quadBuffers(greedyQuads(get, dims), { size, origin: build.corner });
    const shell = new THREE.Mesh(geometryOf(buffers), buffers.groups.map(group => materials[group.id - 1]));
    const first = build.blocks[0].node;
    shell.name = `${build.parent.name || first.name.replace(/[\s_-]*\d[\d\s_,-]*$/, '') || 'blocks'}_shell`;
    shell.castShadow = build.blocks.some(({ node }) => node.castShadow); shell.receiveShadow = build.blocks.some(({ node }) => node.receiveShadow);
    shell.userData.sharp = true; shell.userData.mergedBlocks = build.blocks.length;
    build.parent.add(shell);
    const kept = build.blocks.map(({ node }) => ({ node, layers: node.layers.mask, material: node.material, tint: tintOf(node.material), x: node.position.x, y: node.position.y, z: node.position.z, sx: node.scale.x, sy: node.scale.y, sz: node.scale.z }));
    for (const { node } of kept) { node.visible = false; node.layers.disableAll(); node.userData.retired = 'block'; }
    merges.push({ shell, parent: build.parent, blocks: kept, triangles: buffers.index.length / 3 });
  }
  return merges;
}

/** Puts a merged build back as the boxes it was made of. */
export function unmergeBlocks(merge) {
  if (!merge?.shell) return;
  merge.shell.parent?.remove(merge.shell); merge.shell.geometry.dispose(); merge.shell = null;
  for (const { node, layers } of merge.blocks) {
    if (node.userData.retired !== 'block') continue;
    node.visible = true; node.layers.mask = layers; delete node.userData.retired;
  }
}

/**
 * Returns a check to run now and then while the scene is shown. A script may
 * hold any block of a merged build and move, turn, recolour, show or take it
 * away; the first time one is found changed its whole build is put back as
 * boxes, and what the script does is seen. Returns how many builds it put back.
 */
export function watchBlocks(merges) {
  return function check() {
    let undone = 0;
    const tints = new Map(), now = material => { if (!tints.has(material)) tints.set(material, tintOf(material)); return tints.get(material); };
    for (const merge of merges) {
      if (!merge.shell) continue;
      const changed = merge.shell.parent !== merge.parent || merge.blocks.some(({ node, material, tint, x, y, z, sx, sy, sz }) => node.parent !== merge.parent || node.visible || node.material !== material
        || node.position.x !== x || node.position.y !== y || node.position.z !== z || node.scale.x !== sx || node.scale.y !== sy || node.scale.z !== sz || Math.abs(node.quaternion.w) < 1 - 1e-6 || now(material) !== tint);
      if (changed) { unmergeBlocks(merge); undone++; }
    }
    return undone;
  };
}
