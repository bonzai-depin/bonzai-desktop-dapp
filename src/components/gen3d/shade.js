// Shade: how much of the open sky each place in a scene can see.
//
// A generated scene is lit by its sun, its lamps and the sky around it, and the
// sky's part used to reach everywhere alike: under a roof as on it, in the gap
// between two houses as on the open green. Nothing sat in the place it stood on,
// and a polished floor mirrored a sky it could not see. A shipped game bakes this
// into light maps; a scene made a moment ago has none.
//
// So the scene is measured once it is built. Its solid surfaces are laid into a
// coarse grid, and from every cell of the grid the sky is looked for in thirty-two
// directions. What comes back is kept as a mean and a direction, four numbers a
// cell, which is enough to say how much of its own half of the sky a surface
// facing any way can see. Sky light, ambient light and the environment's
// reflections are dimmed by that where they are drawn, and part of what is taken
// away is given back as light bounced off the ground, in the ground's colour, so
// shade keeps a tone of its own instead of going grey.
//
// The lighting model is that of enhance-shader-lighting (0beqz, MIT), which works
// from an authored light map: environment light obeys occlusion, and the occluded
// part takes a colour. Here the occlusion is measured instead of authored, and the
// shading is written for both renderers.

import { ClampToEdgeWrapping, Color, Data3DTexture, DoubleSide, LinearFilter, Matrix4, RGBAFormat, UnsignedByteType, Vector3, Vector4 } from 'three';
import { Fn, If, abs, clamp, diffuseColor, dot, faceDirection, float, floor, length, max, metalness, min, mix, normalWorldGeometry, positionWorld, smoothstep, texture3D, vec3 } from 'three/tsl';
import { dressAlike, drawn, hookOf, pairHook, shared } from './gpu.js';
import { isFluid } from './optics.js';

/** Cells along x, y and z. Fixed, so one texture serves every scene and is only ever written into. */
export const SHADE_CELLS = Object.freeze([48, 24, 48]);
/** Directions the sky is looked for in from each cell. */
export const SHADE_RAYS = 32;
// How far an occluder counts in a level, in cells of the grid's longest side, and where it starts to count for less:
// a ridge on the far side of the map takes no light from this side of it. An object is all one place, and everything
// in its grid counts in full.
const REACH = 14, NEAR = .6;
// A cell is never taken to be wholly closed: surfaces meet at corners the grid cannot see.
const CLOSED = .97;
// What a crown of leaves, and a box standing in for many small things, let through.
const LEAVES = .45, PROXY = .7;
// Past this many triangles an instanced mesh is laid in as the boxes of its instances.
const INSTANCED_TRIANGLES = 60000;
// Cells over which the shade thins out towards the sides of the grid, around an object and around a level.
const FADE_OBJECT = 7, FADE_LEVEL = 2;
// The linear part of what is kept never exceeds this (a half space gives 0.75): it is stored over that range.
const SPREAD = 1.5;
/** How far the stored lean of the open sky is spread, for whoever else reads the texture (gen3d/wetness.js). */
export const SHADE_SPREAD = SPREAD;
// How far before itself a wall looks for water, in cells, level with itself.
const WET_OUT = 1.5;

/**
 * Directions spread evenly over the sphere, the same every time. `variant` of
 * `variants` gives another such set that falls between the others, so a few
 * sets taken together are spread as evenly as one large one.
 */
export function shadeDirections(count = SHADE_RAYS, variant = 0, variants = 1) {
  const out = [], golden = Math.PI * (3 - Math.sqrt(5)), part = (variant + .5) / variants;
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + part) * 2 / count, r = Math.sqrt(Math.max(0, 1 - y * y)), turn = (i + part * count) * golden;
    out.push([Math.cos(turn) * r, y, Math.sin(turn) * r]);
  }
  return out;
}

/**
 * The box a scene is measured in. A level is taken with a margin of open air
 * around and above it; an object with the floor it stands on, far enough out
 * for that floor to show where the object stands.
 */
export function shadeBox(box, { object = false, cells = SHADE_CELLS } = {}) {
  const size = { x: Math.max(1e-3, box.max.x - box.min.x), y: Math.max(1e-3, box.max.y - box.min.y), z: Math.max(1e-3, box.max.z - box.min.z) };
  const wide = Math.max(size.x, size.z), side = object ? Math.max(wide, size.y) * .45 : wide * 3 / cells[0], over = object ? size.y * .25 : size.y * .12 + wide * .01;
  const under = size.y / cells[1];
  return {
    min: { x: box.min.x - side, y: box.min.y - under, z: box.min.z - side },
    size: { x: size.x + side * 2, y: size.y + under + over, z: size.z + side * 2 },
  };
}

/** An empty grid over a box: six numbers a cell, the area facing each way along each axis. */
export function createShadeGrid(min, size, cells = SHADE_CELLS) {
  const [nx, ny, nz] = cells, count = nx * ny * nz;
  return { cells: [nx, ny, nz], count, min: [min.x, min.y, min.z], size: [size.x, size.y, size.z], cell: [size.x / nx, size.y / ny, size.z / nz], cover: new Float32Array(count * 6), pieces: 0 };
}

const PILE = new Float64Array(9 * 512);

/**
 * Lays one triangle (world space) into the grid. A triangle larger than a cell
 * is cut until its pieces are not, and each piece adds the area it shows along
 * each axis to the cell it lies in: a wall closes the cell to light crossing it
 * and leaves it open to light running along it.
 */
export function depositTriangle(grid, ax, ay, az, bx, by, bz, cx, cy, cz, weight = 1) {
  const [nx, ny, nz] = grid.cells, [ox, oy, oz] = grid.min, [sx, sy, sz] = grid.cell, cover = grid.cover;
  let top = 0;
  PILE[0] = (ax - ox) / sx; PILE[1] = (ay - oy) / sy; PILE[2] = (az - oz) / sz;
  PILE[3] = (bx - ox) / sx; PILE[4] = (by - oy) / sy; PILE[5] = (bz - oz) / sz;
  PILE[6] = (cx - ox) / sx; PILE[7] = (cy - oy) / sy; PILE[8] = (cz - oz) / sz;
  top = 9;
  while (top > 0) {
    top -= 9;
    const x0 = PILE[top], y0 = PILE[top + 1], z0 = PILE[top + 2], x1 = PILE[top + 3], y1 = PILE[top + 4], z1 = PILE[top + 5], x2 = PILE[top + 6], y2 = PILE[top + 7], z2 = PILE[top + 8];
    // Nothing of it is in the grid.
    if (Math.max(x0, x1, x2) < 0 || Math.min(x0, x1, x2) > nx || Math.max(y0, y1, y2) < 0 || Math.min(y0, y1, y2) > ny || Math.max(z0, z1, z2) < 0 || Math.min(z0, z1, z2) > nz) continue;
    const e0 = (x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2, e1 = (x2 - x1) ** 2 + (y2 - y1) ** 2 + (z2 - z1) ** 2, e2 = (x0 - x2) ** 2 + (y0 - y2) ** 2 + (z0 - z2) ** 2, longest = Math.max(e0, e1, e2);
    if (longest > 1 && top + 18 <= PILE.length && grid.pieces < 3e6) {
      // Cut across its longest edge.
      let px, py, pz, qx, qy, qz, rx, ry, rz;
      if (longest === e0) { px = x0; py = y0; pz = z0; qx = x1; qy = y1; qz = z1; rx = x2; ry = y2; rz = z2; }
      else if (longest === e1) { px = x1; py = y1; pz = z1; qx = x2; qy = y2; qz = z2; rx = x0; ry = y0; rz = z0; }
      else { px = x2; py = y2; pz = z2; qx = x0; qy = y0; qz = z0; rx = x1; ry = y1; rz = z1; }
      const mx = (px + qx) / 2, my = (py + qy) / 2, mz = (pz + qz) / 2;
      PILE[top] = px; PILE[top + 1] = py; PILE[top + 2] = pz; PILE[top + 3] = mx; PILE[top + 4] = my; PILE[top + 5] = mz; PILE[top + 6] = rx; PILE[top + 7] = ry; PILE[top + 8] = rz;
      PILE[top + 9] = mx; PILE[top + 10] = my; PILE[top + 11] = mz; PILE[top + 12] = qx; PILE[top + 13] = qy; PILE[top + 14] = qz; PILE[top + 15] = rx; PILE[top + 16] = ry; PILE[top + 17] = rz;
      top += 18;
      continue;
    }
    const ix = Math.floor((x0 + x1 + x2) / 3), iy = Math.floor((y0 + y1 + y2) / 3), iz = Math.floor((z0 + z1 + z2) / 3);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) continue;
    // Half the cross product, in cells: the share of each of the cell's faces that the piece covers.
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0, vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    const fx = (uy * vz - uz * vy) * .5 * weight, fy = (uz * vx - ux * vz) * .5 * weight, fz = (ux * vy - uy * vx) * .5 * weight, at = ((iz * ny + iy) * nx + ix) * 6;
    cover[at + (fx < 0 ? 1 : 0)] += Math.abs(fx); cover[at + (fy < 0 ? 3 : 2)] += Math.abs(fy); cover[at + (fz < 0 ? 5 : 4)] += Math.abs(fz);
    grid.pieces++;
  }
}

/** Lays in a box of things too many or too small to lay in one by one, as so much cover in each cell it reaches. */
export function depositBox(grid, lo, hi, weight = PROXY) {
  const [nx, ny, nz] = grid.cells, [ox, oy, oz] = grid.min, [sx, sy, sz] = grid.cell, cover = grid.cover;
  const x0 = (lo[0] - ox) / sx, x1 = (hi[0] - ox) / sx, y0 = (lo[1] - oy) / sy, y1 = (hi[1] - oy) / sy, z0 = (lo[2] - oz) / sz, z1 = (hi[2] - oz) / sz;
  for (let iz = Math.max(0, Math.floor(z0)); iz < Math.min(nz, Math.ceil(z1)); iz++) {
    const lz = Math.min(z1, iz + 1) - Math.max(z0, iz);
    for (let iy = Math.max(0, Math.floor(y0)); iy < Math.min(ny, Math.ceil(y1)); iy++) {
      const ly = Math.min(y1, iy + 1) - Math.max(y0, iy);
      for (let ix = Math.max(0, Math.floor(x0)); ix < Math.min(nx, Math.ceil(x1)); ix++) {
        const lx = Math.min(x1, ix + 1) - Math.max(x0, ix), at = ((iz * ny + iy) * nx + ix) * 6;
        cover[at] += ly * lz * weight; cover[at + 2] += lx * lz * weight; cover[at + 4] += lx * ly * weight;
      }
    }
  }
  grid.pieces++;
}

/** A floor nothing drew: the viewer's own, which an object stands on. */
export function depositFloor(grid, y) {
  const [nx, ny, nz] = grid.cells, iy = Math.floor((y - grid.min[1]) / grid.cell[1] - 1e-6);
  if (iy < 0 || iy >= ny) return;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) grid.cover[((iz * ny + iy) * nx + ix) * 6 + 2] += 1;
}

const corner = /*@__PURE__*/ new Vector3(), other = /*@__PURE__*/ new Vector3(), third = /*@__PURE__*/ new Vector3(), placed = /*@__PURE__*/ new Matrix4();

/** Lays a mesh in: every triangle where it stands, or one box an instance when there are too many of them. */
export function depositMesh(grid, mesh, weight = 1) {
  const geometry = mesh.geometry, position = geometry?.attributes?.position;
  if (!position || position.isInterleavedBufferAttribute && !position.data) return;
  const index = geometry.index, corners = index ? index.count : position.count, start = Math.max(0, geometry.drawRange?.start ?? 0), end = Math.min(corners, start + (geometry.drawRange?.count ?? Infinity));
  const copies = mesh.isInstancedMesh ? mesh.count : 1;
  const lay = matrix => {
    for (let i = start; i + 2 < end; i += 3) {
      corner.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix);
      other.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(matrix);
      third.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(matrix);
      depositTriangle(grid, corner.x, corner.y, corner.z, other.x, other.y, other.z, third.x, third.y, third.z, weight);
    }
  };
  if (!mesh.isInstancedMesh) return lay(mesh.matrixWorld);
  if ((end - start) / 3 * copies <= INSTANCED_TRIANGLES) {
    for (let i = 0; i < copies; i++) { mesh.getMatrixAt(i, placed); lay(placed.premultiply(mesh.matrixWorld)); }
    return;
  }
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox, lo = [0, 0, 0], hi = [0, 0, 0];
  for (let i = 0; i < copies; i++) {
    mesh.getMatrixAt(i, placed); placed.premultiply(mesh.matrixWorld);
    lo[0] = lo[1] = lo[2] = Infinity; hi[0] = hi[1] = hi[2] = -Infinity;
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).applyMatrix4(placed);
      lo[0] = Math.min(lo[0], corner.x); lo[1] = Math.min(lo[1], corner.y); lo[2] = Math.min(lo[2], corner.z);
      hi[0] = Math.max(hi[0], corner.x); hi[1] = Math.max(hi[1], corner.y); hi[2] = Math.max(hi[2], corner.z);
    }
    depositBox(grid, lo, hi, weight * PROXY);
  }
}

/**
 * Looks for the sky from every cell and returns what it found, four bytes a
 * cell: where the open sky lies (three, around a half) and how much of it there
 * is. Light crossing a cell is dimmed by what the cell holds across its path,
 * and what lies far off counts for less than what stands close.
 */
export function bakeShade(grid, { rays = SHADE_RAYS, reach = REACH, whole = false } = {}) {
  const [nx, ny, nz] = grid.cells, cell = grid.cell, count = grid.count, cover = grid.cover, shut = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) for (let axis = 0; axis < 3; axis++) {
    const covered = Math.min(1, Math.max(cover[i * 6 + axis * 2], cover[i * 6 + axis * 2 + 1]));
    shut[i * 3 + axis] = covered > 0 ? Math.log(1 - Math.min(covered, CLOSED)) : 0;
  }
  const far = whole ? Math.hypot(grid.size[0], grid.size[1], grid.size[2]) : reach * Math.max(cell[0], cell[1], cell[2]), near = whole ? far : far * NEAR;
  // Eight sets of directions, one for each cell of a block of two by two by two: neighbours look different ways, and
  // evened with one another below they have looked in two hundred and fifty-six.
  const sets = Array.from({ length: 8 }, (_, variant) => shadeDirections(rays, variant, 8).map(([dx, dy, dz]) => {
    const sx = dx / cell[0], sy = dy / cell[1], sz = dz / cell[2], major = Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz));
    // One cell along its steepest axis at a time, so no wall across it is stepped over.
    const tx = sx / major, ty = sy / major, tz = sz / major;
    return { dx, dy, dz, tx, ty, tz, wx: Math.abs(tx), wy: Math.abs(ty), wz: Math.abs(tz), step: Math.hypot(tx * cell[0], ty * cell[1], tz * cell[2]) };
  }));
  let found = new Float32Array(count * 4);
  for (let iz = 0, at = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++, at++) {
    const paths = sets[ix & 1 | (iy & 1) << 1 | (iz & 1) << 2];
    let mean = 0, bx = 0, by = 0, bz = 0;
    for (const path of paths) {
      let px = ix + .5 + path.tx, py = iy + .5 + path.ty, pz = iz + .5 + path.tz, through = 1, blocked = 0;
      for (let gone = path.step; gone <= far; gone += path.step, px += path.tx, py += path.ty, pz += path.tz) {
        if (px < 0 || py < 0 || pz < 0 || px >= nx || py >= ny || pz >= nz) break;
        const c = (((pz | 0) * ny + (py | 0)) * nx + (px | 0)) * 3, closing = shut[c] * path.wx + shut[c + 1] * path.wy + shut[c + 2] * path.wz;
        if (closing === 0) continue;
        const counts = gone <= near ? 1 : 1 - (gone - near) / (far - near + 1e-9), left = through * Math.exp(closing);
        if (left < .02) { blocked += through * counts; break; }
        blocked += (through - left) * counts; through = left;
      }
      const seen = 1 - blocked;
      mean += seen; bx += seen * path.dx; by += seen * path.dy; bz += seen * path.dz;
    }
    found[at * 4] = 3 * bx / paths.length; found[at * 4 + 1] = 3 * by / paths.length; found[at * 4 + 2] = 3 * bz / paths.length; found[at * 4 + 3] = mean / paths.length;
  }
  // Each cell is evened with the ones beside it, but never through a surface standing between them: the shade under
  // a roof stays under the roof. Without this a plain wall shows the few directions each cell looked in as blotches.
  const open = new Float32Array(count * 3), stride = [1, nx, nx * ny];
  for (let i = 0; i < open.length; i++) open[i] = Math.exp(shut[i]);
  for (let axis = 0; axis < 3; axis++) {
    const evened = new Float32Array(count * 4), along = stride[axis], last = grid.cells[axis] - 1;
    for (let iz = 0, at = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++, at++) {
      const here = axis === 0 ? ix : axis === 1 ? iy : iz, way = open[at * 3 + axis];
      const before = here > 0 ? Math.min(way, open[(at - along) * 3 + axis]) : 0, after = here < last ? Math.min(way, open[(at + along) * 3 + axis]) : 0, all = 2 + before + after;
      for (let c = 0; c < 4; c++) evened[at * 4 + c] = (found[at * 4 + c] * 2 + (before ? found[(at - along) * 4 + c] * before : 0) + (after ? found[(at + along) * 4 + c] * after : 0)) / all;
    }
    found = evened;
  }
  const out = new Uint8Array(count * 4), byte = value => Math.max(0, Math.min(255, Math.round(value * 255)));
  for (let at = 0; at < count; at++) {
    out[at * 4] = byte(found[at * 4] / SPREAD + .5); out[at * 4 + 1] = byte(found[at * 4 + 1] / SPREAD + .5); out[at * 4 + 2] = byte(found[at * 4 + 2] / SPREAD + .5);
    out[at * 4 + 3] = byte(found[at * 4 + 3]);
  }
  return out;
}

/**
 * How much of its sky a surface sees, from what a cell kept (`toward` and
 * `mean`) and the way the surface faces. A surface facing up is judged by the
 * sky over it; one facing down has only the ground to look at, and is judged by
 * how open the place is; one in between by both. The same sum is in the two
 * shaders below.
 */
export function shadeSeen(toward, mean, normal) {
  const open = Math.min(1, Math.max(0, 2 * mean)), up = .5 + .5 * normal[1];
  const seen = Math.min(1, Math.max(0, (mean + 2 / 3 * (toward[0] * normal[0] + toward[1] * normal[1] + toward[2] * normal[2])) / Math.max(up, .08)));
  return open + (seen - open) * up;
}

// One channel of a grid of `stride` bytes a cell, read between cells at `u` (in cells) as a texture is.
function between(grid, data, stride, channel, u) {
  const [nx, ny, nz] = grid.cells, low = u.map((value, axis) => Math.floor(Math.min(Math.max(value - .5, 0), grid.cells[axis] - 1))), part = u.map((value, axis) => Math.min(1, Math.max(0, value - .5 - low[axis])));
  let sum = 0;
  for (let corner = 0; corner < 8; corner++) {
    const ix = Math.min(nx - 1, low[0] + (corner & 1)), iy = Math.min(ny - 1, low[1] + (corner >> 1 & 1)), iz = Math.min(nz - 1, low[2] + (corner >> 2 & 1));
    sum += data[((iz * ny + iy) * nx + ix) * stride + channel] / 255 * (corner & 1 ? part[0] : 1 - part[0]) * (corner & 2 ? part[1] : 1 - part[1]) * (corner & 4 ? part[2] : 1 - part[2]);
  }
  return sum;
}

/**
 * Reads a baked grid as the shaders do: between cells, one cell out along the
 * normal, open sky beyond the edge, and no shade on what `wet` (`waterCells`)
 * says water wets.
 */
export function readShade(grid, bytes, point, normal, { out = 1, fade = 1, wet = null } = {}) {
  const [nx, ny, nz] = grid.cells, reach = Math.hypot(normal[0] * grid.cell[0], normal[1] * grid.cell[1], normal[2] * grid.cell[2]) * out;
  const u = [0, 1, 2].map(axis => (point[axis] + normal[axis] * reach - grid.min[axis]) / grid.cell[axis]);
  const inside = Math.min(1, Math.max(0, Math.min(Math.min(u[0], nx - u[0], u[2], nz - u[2]) / fade, u[1], ny - u[1])));
  const kept = [0, 1, 2, 3].map(channel => between(grid, bytes, 4, channel, u));
  const seen = shadeSeen([(kept[0] - .5) * SPREAD, (kept[1] - .5) * SPREAD, (kept[2] - .5) * SPREAD], kept[3], normal), shade = 1 + (seen - 1) * inside;
  if (!wet) return shade;
  const here = [0, 1, 2].map(axis => (point[axis] - grid.min[axis]) / grid.cell[axis]);
  const cell = here.map((value, axis) => Math.min(grid.cells[axis] - 1, Math.max(0, Math.floor(value))));
  const eased = (from, to, value) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
  const up = eased(.5, .9, normal[1]), down = eased(.7, .95, -normal[1]), longest = Math.max(Math.abs(normal[0]), Math.abs(normal[2]), 1e-4);
  const before = between(grid, wet, 4, 3, [here[0] + normal[0] / longest * WET_OUT, here[1], here[2] + normal[2] / longest * WET_OUT]);
  const facing = up * between(grid, wet, 4, 0, here) + down * between(grid, wet, 4, 2, here) + (1 - up - down) * before, deep = wet[((cell[2] * ny + cell[1]) * nx + cell[0]) * 4 + 1] / 255;
  return shade + (1 - shade) * Math.min(1, Math.max(2 * facing, deep));
}

/** Whether a material is a surface that sky light is taken from: opaque, lit, and not opted out. */
export function shades(material) {
  return !!material?.isMeshStandardMaterial && !material.transparent && !(material.transmission > 0) && !(material.alphaTest > 0)
    && !material.waterUniforms && material.userData?.shade !== false && !material.userData?.softNormals;
}

/**
 * What stands in the way of the sky under `root`: every visible, solid mesh,
 * with how much of the light it stops. Water, glass and whatever is drawn by a
 * shader of its own let it all through; leaves stop about half; grass and
 * whatever `skip` names (a game's actors, which move) are left out.
 */
export function shadeCasters(root, { skip = null } = {}) {
  const out = [];
  const visit = node => {
    if (!node.visible || skip?.has(node) || node.userData?.excludeFromBBox) return;
    if (node.isMesh && node.geometry?.attributes?.position && node.name !== 'grass' && node.userData?.shade !== false) {
      const materials = (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean);
      const solid = materials.length && materials.every(material => material.visible !== false && !material.isShaderMaterial && !material.transparent && !(material.transmission > 0) && material.opacity !== 0);
      if (solid) out.push([node, materials.some(material => material.alphaTest > 0) ? LEAVES : 1]);
    }
    for (const child of node.children) visit(child);
  };
  if (root) visit(root);
  return out;
}

/**
 * The water of a scene: every mesh of it that is shown. Water is lit by
 * shaders of its own, and what is seen through it (a bed, a basin's floor, the
 * foot of a pier) has always been lit as if under open sky; `measure` keeps it
 * so, or every pool would read as deeper and murkier than it was made.
 */
export function shadeWaters(root) {
  const out = [];
  const visit = node => {
    if (!node.visible) return;
    if (node.isMesh && node.geometry?.attributes?.position) {
      const materials = (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean);
      if (materials.some(material => material.waterUniforms || isFluid(node, material) && (material.transparent || material.transmission > 0 || material.isShaderMaterial))) out.push(node);
    }
    for (const child of node.children) visit(child);
  };
  if (root) visit(root);
  return out;
}

// A cell holds water once this much of it is laid in, and water fills a column when it covers this much of it. A
// cell stops what crosses it when it and the cells around it are half covered across the way.
const SOME = 1e-3, FILLS = .8, SHUT = .5, PART = .5;

/**
 * Where the water of a scene is, in the grid's own cells: four bytes a cell.
 * The first says a surface here that faces up is wet (a bed); the third, one
 * that faces down (the bottom of a hull); the fourth is where the water is,
 * for a surface that faces sideways and looks for it before itself (a wall);
 * the second says the cell is deep in water and whatever is in it is wet.
 * `waters` are meshes (`shadeWaters`); `cast` tells how much each of them was
 * laid into the grid as a caster, so that a sheet is not taken for a floor.
 *
 * The measured shade is left as it is, and the shaders take none of it on what
 * is wet. So a vessel's wall is lit on the side the water is on and shaded on
 * the other, though both lie in one cell; and the floor a basin stands on, the
 * ground under a bridge the river is carried on, the room under a pool keep
 * the shade they have.
 *
 * From its surface each water is followed down until a floor stops it and
 * sideways until a wall does: under a hull or an arch, never into what stands
 * in it, never out from under its own surface, and never down the cells its
 * edge crosses, where the shore lies, or the outside of a vessel. Water that
 * has a depth of its own, or falls, fills what it fills. A bed is wet in the
 * cells the water fills, beside them and under them; the bottom of a hull in
 * those over them; a wall where the water is a cell and a half before it. So
 * nothing over the surface is, nor the underside of the floor water lies on.
 */
export function waterCells(grid, waters, { cast = null } = {}) {
  const [nx, ny, nz] = grid.cells, cover = grid.cover, count = grid.count, columns = nx * nz, slab = nx * ny, steps = [1, nx, slab], most = [nx - 1, ny - 1, nz - 1];
  const scratch = () => createShadeGrid({ x: grid.min[0], y: grid.min[1], z: grid.min[2] }, { x: grid.size[0], y: grid.size[1], z: grid.size[2] }, grid.cells);
  // Every water that was laid in as a caster, together: none of them is a floor to another.
  const sheets = scratch();
  for (const water of waters) { const weight = cast?.get(water) ?? 0; if (weight > 0) depositMesh(sheets, water, weight); }
  // What stands across each axis in each cell, water aside. A surface is laid in piece by piece and a cell may be given
  // more or less than its share, so a cell is judged with the eight around it in the plane across the axis.
  // `floors`: 1 for a surface facing up (water lies on it, and under it is the inside of something), 2 for one facing
  // down (the underside of a hull, a roof: under it is water again). `walls`: something stands in the cell, whichever
  // way it runs; water is not followed into it from the side.
  const floors = new Uint8Array(count), walls = new Uint8Array(count), at = [0, 0, 0];
  const across = (cell, axis, side) => Math.min(1, Math.max(0, cover[cell * 6 + axis * 2 + side] - sheets.cover[cell * 6 + axis * 2 + side]));
  const around = (cell, axis, side) => {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    let sum = 0, among = 0;
    for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
      if (at[u] + du < 0 || at[u] + du > most[u] || at[v] + dv < 0 || at[v] + dv > most[v]) continue;
      const share = (du ? 1 : 2) * (dv ? 1 : 2);
      sum += share * across(cell + du * steps[u] + dv * steps[v], axis, side); among += share;
    }
    return sum / among;
  };
  for (let iz = 0, cell = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++, cell++) {
    if (!(cover[cell * 6] || cover[cell * 6 + 1] || cover[cell * 6 + 2] || cover[cell * 6 + 3] || cover[cell * 6 + 4] || cover[cell * 6 + 5]) && !(ix && iy && iz && ix < most[0] && iy < most[1] && iz < most[2])) continue;
    at[0] = ix; at[1] = iy; at[2] = iz;
    const up = around(cell, 1, 0), down = around(cell, 1, 1);
    if (Math.max(up, down) >= SHUT) floors[cell] = up >= down ? 1 : 2;
    if (Math.hypot(Math.max(around(cell, 0, 0), around(cell, 0, 1)), Math.max(around(cell, 2, 0), around(cell, 2, 1))) >= SHUT) walls[cell] = 1;
  }
  const own = scratch(), laid = own.cover;
  // What a water is in a column. 1: its edge crosses it, or runs beside it. 2: it fills it and those around it. 3: it
  // has a depth of its own there. 4: the best covered of a water too small for the grid to tell its middle from its edge.
  const kind = new Uint8Array(columns), high = new Int16Array(columns), low = new Int16Array(columns), flat = new Float32Array(columns);
  // 1: water can be here. 2: it is, at the surface. 3: it is, reached from there. 4: this is inside what stands in it.
  const state = new Uint8Array(count), queue = new Int32Array(count), SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const wet = new Uint8Array(count * 4);
  for (const water of waters) {
    laid.fill(0); own.pieces = 0;
    depositMesh(own, water, 1);
    if (!own.pieces) continue;
    kind.fill(0); state.fill(0); flat.fill(0);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const column = iz * nx + ix;
      let top = -1, bottom = -1;
      for (let iy = ny - 1; iy >= 0; iy--) {
        const cell = ((iz * ny + iy) * nx + ix) * 6;
        if (laid[cell] + laid[cell + 1] + laid[cell + 2] + laid[cell + 3] + laid[cell + 4] + laid[cell + 5] <= SOME) continue;
        if (top < 0) top = iy;
        bottom = iy; flat[column] += Math.max(laid[cell + 2], laid[cell + 3]);
      }
      if (top < 0) continue;
      high[column] = top; low[column] = bottom; kind[column] = top - bottom >= 2 ? 3 : 1;
    }
    // How much of a column and of those around it the water covers: all of it only well away from its edge.
    const covers = (ix, iz) => {
      let sum = 0, among = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
        const share = (dx ? 1 : 2) * (dz ? 1 : 2);
        sum += share * flat[z * nx + x]; among += share;
      }
      return sum / among;
    };
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) if (kind[iz * nx + ix] === 1 && covers(ix, iz) >= FILLS) kind[iz * nx + ix] = 2;
    let head = 0, tail = 0;
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const column = iz * nx + ix;
      if (!kind[column]) continue;
      if (kind[column] === 1) {
        let beside = false;
        for (let dz = -1; dz <= 1 && !beside; dz++) for (let dx = -1; dx <= 1; dx++) {
          const x = ix + dx, z = iz + dz, other = x >= 0 && z >= 0 && x < nx && z < nz ? kind[z * nx + x] : 0;
          // (4 was 1 a moment ago: a neighbour already turned is no more filled than this one.)
          if (other === 2 || other === 3) { beside = true; break; }
        }
        if (!beside && covers(ix, iz) >= PART) kind[column] = 4;
      }
      // Under the surface water can be anywhere but inside what stands in it.
      let inside = false;
      for (let iy = high[column]; iy >= 0; iy--) {
        const cell = (iz * ny + iy) * nx + ix, surface = iy >= low[column];
        if (surface && kind[column] !== 1) { state[cell] = 2; if (kind[column] !== 3) queue[tail++] = cell; }
        else state[cell] = !inside || surface ? 1 : 4;
        if (floors[cell]) inside = floors[cell] === 1;
      }
    }
    while (head < tail) {
      const cell = queue[head++], ix = cell % nx, iy = (cell / nx | 0) % ny, iz = cell / slab | 0, what = kind[iz * nx + ix];
      // Down, where the water fills the column: onto a floor, not through it.
      if (iy > 0 && (what === 2 || what === 4) && state[cell - nx] === 1 && !floors[cell - nx] && !(state[cell] === 2 && floors[cell])) { state[cell - nx] = 3; queue[tail++] = cell - nx; }
      for (const [dx, dz] of SIDES) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
        const column = z * nx + x, beside = (z * ny + iy) * nx + x;
        if (!kind[column] || iy > high[column] || state[beside] !== 1 || walls[beside]) continue;
        state[beside] = 3; queue[tail++] = beside;
      }
    }
    for (let iz = 0, cell = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++, cell++) {
      if (state[cell] !== 2 && state[cell] !== 3) continue;
      const under = Math.max(0, iy - 1), over = state[cell] === 3 ? Math.min(ny - 1, iy + 1) : iy;
      wet[cell * 4 + 3] = wet[(cell + (under - iy) * nx) * 4 + 3] = 255;
      for (let z = Math.max(0, iz - 1); z <= Math.min(nz - 1, iz + 1); z++) for (let x = Math.max(0, ix - 1); x <= Math.min(nx - 1, ix + 1); x++) {
        wet[((z * ny + iy) * nx + x) * 4] = wet[((z * ny + under) * nx + x) * 4] = 255;
        wet[((z * ny + iy) * nx + x) * 4 + 2] = wet[((z * ny + over) * nx + x) * 4 + 2] = 255;
      }
      // Deep in it: under the surface, with water on three sides at least.
      if (state[cell] !== 3) continue;
      let sides = 0;
      for (const [dx, dz] of SIDES) { const x = ix + dx, z = iz + dz; if (x >= 0 && z >= 0 && x < nx && z < nz && state[(z * ny + iy) * nx + x] >= 2 && state[(z * ny + iy) * nx + x] <= 3) sides++; }
      if (sides >= 3) wet[cell * 4 + 1] = 255;
    }
  }
  return wet;
}

const PARS = `
uniform highp sampler3D uShade;
uniform vec3 uShadeMin;
uniform vec3 uShadeInv;
uniform vec3 uShadeCell;
uniform highp sampler3D uShadeWet;
uniform vec4 uShadeLook; // how much is taken, how far out along the normal a place is read (cells), how wide the fade at the sides is (cells), whether there is water
uniform vec3 uShadeBounce;
// How much of a mirror the surface is under standing water (gen3d/wetness.js sets it): a puddle shows the room it lies
// in, which the picture it mirrors already holds, and is not darkened a second time for standing in a narrow street.
float shadeMirror = 0.0;
float shadeSeen( vec3 at, vec3 n ) {
  vec3 uvw = ( at + n * ( length( n * uShadeCell ) * uShadeLook.y ) - uShadeMin ) * uShadeInv;
  vec4 kept = texture( uShade, uvw );
  vec3 toward = ( kept.rgb - 0.5 ) * ${SPREAD.toFixed(1)};
  float open = clamp( 2.0 * kept.a, 0.0, 1.0 ), up = 0.5 + 0.5 * n.y;
  float seen = clamp( ( kept.a + 0.6666667 * dot( toward, n ) ) / max( up, 0.08 ), 0.0, 1.0 );
  // Nothing was measured beyond the grid: open sky is taken for granted there. It is reached over a few cells at the
  // sides, so the grid's outline never shows on a floor, and over one above and below.
  vec3 one = uShadeInv * uShadeCell, edge = min( uvw, 1.0 - uvw ) / one;
  float shade = mix( 1.0, mix( open, seen, up ), clamp( min( min( edge.x, edge.z ) / uShadeLook.z, edge.y ), 0.0, 1.0 ) );
  if ( uShadeLook.w > 0.5 ) {
    // What water wets keeps its light: a bed, the bottom of a hull, a wall with water a cell and a half before it,
    // and whatever is deep in it.
    vec3 here = ( at - uShadeMin ) * uShadeInv;
    float up = smoothstep( 0.5, 0.9, n.y ), down = smoothstep( 0.7, 0.95, - n.y );
    vec2 way = n.xz / max( max( abs( n.x ), abs( n.z ) ), 0.0001 );
    vec4 lying = textureLod( uShadeWet, here, 0.0 );
    float wet = up * lying.r + down * lying.b + ( 1.0 - up - down ) * textureLod( uShadeWet, here + vec3( way.x, 0.0, way.y ) * ${WET_OUT.toFixed(1)} * one, 0.0 ).a;
    wet = max( 2.0 * wet, textureLod( uShadeWet, ( floor( here / one ) + 0.5 ) * one, 0.0 ).g );
    shade = mix( shade, 1.0, clamp( wet, 0.0, 1.0 ) );
  }
  return shade;
}`;

// After the surface's own occlusion map, and by the same sums three uses for one.
const TAKE = `
{
  vec3 shadeN = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );
  vec3 shadeAt = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
  float shade = mix( 1.0, shadeSeen( shadeAt, shadeN ), uShadeLook.x ), shadeLit = mix( shade, 1.0, shadeMirror );
  reflectedLight.indirectDiffuse *= shadeLit;
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= shadeLit;
  #endif
  #if defined( USE_SHEEN )
    sheenSpecularIndirect *= shadeLit;
  #endif
  #if defined( USE_ENVMAP ) && defined( STANDARD )
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), shadeLit, material.roughness );
  #endif
  // What the sky no longer gives is partly given back by the ground, in the ground's colour.
  totalEmissiveRadiance += material.diffuseContribution * uShadeBounce * ( 1.0 - shade );
}`;

// The same for the node renderer (gpu.js): `PARS` and `TAKE` above, term for term.
function shadeNodes(material, holder) {
  const u = holder.uniforms, from = shared(u.uShadeMin), inv = shared(u.uShadeInv), cell = shared(u.uShadeCell), look = shared(u.uShadeLook), bounce = shared(u.uShadeBounce);
  const shade = Fn(({ material: built }) => {
    const n = built.side === DoubleSide ? normalWorldGeometry.mul(faceDirection) : normalWorldGeometry;
    const uvw = positionWorld.add(n.mul(length(n.mul(cell)).mul(look.y))).sub(from).mul(inv), kept = texture3D(holder.texture, uvw);
    const toward = kept.rgb.sub(.5).mul(SPREAD), open = clamp(kept.a.mul(2), 0, 1), up = n.y.mul(.5).add(.5);
    const seen = clamp(kept.a.add(dot(toward, n).mul(2 / 3)).div(max(up, .08)), 0, 1);
    const one = inv.mul(cell), edge = min(uvw, uvw.oneMinus()).div(one);
    const taken = mix(1, mix(open, seen, up), clamp(min(min(edge.x, edge.z).div(look.z), edge.y), 0, 1)).toVar();
    If(look.w.greaterThan(.5), () => {
      const here = positionWorld.sub(from).mul(inv);
      const up = smoothstep(.5, .9, n.y), down = smoothstep(.7, .95, n.y.negate()), way = n.xz.div(max(max(abs(n.x), abs(n.z)), 1e-4)), lying = texture3D(holder.wet, here).level(0);
      const before = texture3D(holder.wet, here.add(vec3(way.x, 0, way.y).mul(WET_OUT).mul(one))).level(0).a;
      const wet = max(up.mul(lying.r).add(down.mul(lying.b)).add(up.add(down).oneMinus().mul(before)).mul(2), texture3D(holder.wet, floor(here.div(one)).add(.5).mul(one)).level(0).g);
      taken.assign(mix(taken, 1, clamp(wet, 0, 1)));
    });
    return mix(1, taken, look.x);
  })();
  const occluded = drawn.ao(material), lit = drawn.emissive(material);
  material.aoNode = occluded.mul(shade);
  material.emissiveNode = lit.add(diffuseColor.rgb.mul(metalness.oneMinus()).mul(vec3(bounce)).mul(float(1).sub(shade)));
}

const dressed = new WeakMap();

/** The shade a material was dressed to take (`createShade`), or null. */
export const shadedBy = material => dressed.get(material) ?? null;

/** Has a material take the shade `holder` measured. Keeps whatever the material already does when it compiles. */
export function shadeMaterial(material, holder) {
  if (!shades(material)) return false;
  if (dressed.has(material)) return true;
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  dressed.set(material, holder);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, holder.uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${TAKE}`);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|shade`;
  // The same nodes for every material that comes alike, so the node renderer builds one shader for them all.
  dressAlike(material, holder, 'shade', () => shadeNodes(material, holder));
  pairHook(material, under);
  material.needsUpdate = true;
  return true;
}

/**
 * One viewer's shade: the grid it measured last, as a texture both renderers
 * read, and the few numbers that say where the grid lies and how it is used.
 * Until something is measured nothing is taken from any surface.
 */
export function createShade({ cells = SHADE_CELLS } = {}) {
  const [nx, ny, nz] = cells, bytes = new Uint8Array(nx * ny * nz * 4), wetBytes = new Uint8Array(nx * ny * nz * 4);
  for (let i = 0; i < bytes.length; i += 4) { bytes[i] = bytes[i + 1] = bytes[i + 2] = 128; bytes[i + 3] = 255; }
  const grown = data => {
    const made = new Data3DTexture(data, nx, ny, nz);
    made.format = RGBAFormat; made.type = UnsignedByteType; made.minFilter = made.magFilter = LinearFilter;
    made.wrapS = made.wrapT = made.wrapR = ClampToEdgeWrapping; made.generateMipmaps = false; made.unpackAlignment = 1; made.needsUpdate = true;
    return made;
  };
  const texture = grown(bytes), wet = grown(wetBytes);
  const uniforms = {
    uShade: { value: texture }, uShadeWet: { value: wet }, uShadeMin: { value: new Vector3() }, uShadeInv: { value: new Vector3(1, 1, 1) }, uShadeCell: { value: new Vector3(1, 1, 1) },
    uShadeLook: { value: new Vector4(0, 1, 1, 0) }, uShadeBounce: { value: new Color(0x000000) },
  };
  const holder = {
    uniforms, texture, wet, grid: null, amount: 0, measured: false, watered: false,
    /**
     * Measures the scene: `casters` as `shadeCasters` lists them, in `box`
     * (`shadeBox`). `floor` is the height of a floor that is not among them;
     * `whole` is for an object, where everything in the grid counts in full;
     * `waters` (`shadeWaters`) are the meshes of water, which wets what it
     * wets and leaves that unshaded. Returns what it laid in and how long
     * that took.
     */
    measure(casters, box, { floor = null, whole = false, waters = [] } = {}) {
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const grid = createShadeGrid(box.min, box.size, cells);
      for (const [mesh, weight] of casters) depositMesh(grid, mesh, weight);
      if (Number.isFinite(floor)) depositFloor(grid, floor);
      bytes.set(bakeShade(grid, { whole }));
      texture.needsUpdate = true;
      if (waters.length) wetBytes.set(waterCells(grid, waters, { cast: new Map(casters) })); else if (holder.watered) wetBytes.fill(0);
      if (waters.length || holder.watered) wet.needsUpdate = true;
      holder.watered = waters.length > 0; uniforms.uShadeLook.value.w = holder.watered ? 1 : 0;
      uniforms.uShadeMin.value.set(grid.min[0], grid.min[1], grid.min[2]);
      uniforms.uShadeInv.value.set(1 / grid.size[0], 1 / grid.size[1], 1 / grid.size[2]);
      uniforms.uShadeCell.value.set(grid.cell[0], grid.cell[1], grid.cell[2]);
      holder.grid = grid; holder.measured = true;
      uniforms.uShadeLook.value.x = holder.amount;
      // An object's grid ends on the open floor around it, in plain sight: its shade thins out well before the edge.
      uniforms.uShadeLook.value.z = whole ? FADE_OBJECT : FADE_LEVEL;
      return { casters: casters.length, pieces: grid.pieces, ms: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) };
    },
    /** How much of the measured shade is taken (0 to 1), and the light the ground gives back where it is. */
    light({ amount, bounce } = {}) {
      if (Number.isFinite(amount)) { holder.amount = Math.min(1, Math.max(0, amount)); uniforms.uShadeLook.value.x = holder.measured ? holder.amount : 0; }
      if (bounce) uniforms.uShadeBounce.value.copy(bounce);
    },
    /** How much sky a place sees, as the shaders would have it: for tests and for whoever places things by light. */
    seen(point, normal = [0, 1, 0]) { return holder.grid ? readShade(holder.grid, bytes, point, normal, { out: uniforms.uShadeLook.value.y, fade: uniforms.uShadeLook.value.z, wet: holder.watered ? wetBytes : null }) : 1; },
    /** Has every solid surface under `root` take the shade. Returns how many materials were dressed. */
    dress(root) {
      const seen = new Set();
      root?.traverse?.(node => {
        if (!node.isMesh || node.userData?.shade === false) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (material && !seen.has(material) && shadeMaterial(material, holder)) seen.add(material);
      });
      return seen.size;
    },
    /** Forgets what was measured: an emptied scene, or one that keeps its drawn look. */
    clear() { holder.measured = false; holder.grid = null; uniforms.uShadeLook.value.x = 0; },
    dispose() { texture.dispose(); wet.dispose(); },
  };
  return holder;
}
