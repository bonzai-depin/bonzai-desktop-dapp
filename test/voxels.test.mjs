import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHUNK, LEAST_BLOCKS, createVoxels, findBlockBuilds, greedyQuads, mergeBlocks, quadBuffers, unmergeBlocks, watchBlocks } from '../src/components/gen3d/voxels.js';

const grid = (dims, filled) => (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2] ? 0 : filled(x, y, z));
const area = quads => quads.reduce((sum, quad) => sum + quad.w * quad.h, 0);
const lit = (color = 0x808080) => new THREE.MeshStandardMaterial({ color, roughness: .9 });
// A wall of blocks, written the way a model writes one: a box and a material of its own for every block.
const wall = ({ wide = 12, high = 8, size = 1, at = [0, 0, 0], color = () => 0x808080, parent = new THREE.Group() } = {}) => {
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), lit(color(x, y)));
    block.position.set(at[0] + x * size, at[1] + y * size + size / 2, at[2]); block.castShadow = true; block.name = `block_${x}_${y}`;
    parent.add(block);
  }
  return parent;
};
const surface = geometry => {
  // The area of what is drawn, and the box it fills.
  const position = geometry.attributes.position, index = geometry.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let total = 0;
  for (let i = 0; i < index.count; i += 3) { a.fromBufferAttribute(position, index.getX(i)); b.fromBufferAttribute(position, index.getX(i + 1)); c.fromBufferAttribute(position, index.getX(i + 2)); total += b.sub(a).cross(c.sub(a)).length() / 2; }
  return total;
};

test('a solid mass of blocks is drawn as its six sides, not its blocks', () => {
  const dims = [8, 4, 6], quads = greedyQuads(grid(dims, () => 1), dims);
  // 192 blocks, 2,304 triangles as boxes: six rectangles, twelve triangles.
  assert.equal(quads.length, 6);
  assert.equal(area(quads), 2 * (8 * 4 + 4 * 6 + 8 * 6));
  assert.deepEqual(quads.map(quad => `${quad.axis}${quad.back ? '-' : '+'}${quad.at}`).sort(), ['0+8', '0-0', '1+4', '1-0', '2+6', '2-0']);
});

test('only faces that meet open air are drawn, and faces of another kind are not joined', () => {
  // A floor of two kinds in stripes: no face between two blocks, and each stripe its own rectangle.
  const dims = [4, 1, 4], quads = greedyQuads(grid(dims, x => 1 + (x >> 1)), dims), top = quads.filter(quad => quad.axis === 1 && !quad.back);
  assert.equal(top.length, 2);
  assert.deepEqual(top.map(quad => quad.id).sort(), [1, 2]);
  assert.equal(area(top), 16);
  assert.equal(area(quads), 2 * 16 + 4 * 4);
  // A hole through the middle bares the faces around it.
  const holed = [3, 3, 3], ring = greedyQuads(grid(holed, (x, y, z) => (x === 1 && z === 1 ? 0 : 1)), holed);
  assert.equal(area(ring), 6 * 9 - 2 + 4 * 3);
  // One block alone is a box.
  assert.equal(greedyQuads(grid([1, 1, 1], () => 7), [1, 1, 1]).length, 6);
  assert.equal(greedyQuads(grid([2, 2, 2], () => 0), [2, 2, 2]).length, 0);
});

test('a face on the edge of a chunk is drawn by the chunk its block is in, once', () => {
  // Two chunks side by side, filled: the wall between them is drawn by neither.
  const whole = (x, y, z) => (y < 0 || y >= 4 || z < 0 || z >= 4 || x < -4 || x >= 4 ? 0 : 1);
  const left = greedyQuads((x, y, z) => whole(x - 4, y, z), [4, 4, 4]), right = greedyQuads((x, y, z) => whole(x, y, z), [4, 4, 4]);
  assert.equal(area(left) + area(right), 2 * (8 * 4 + 4 * 4 + 8 * 4));
  // With the right chunk empty, the left one draws that wall and the right one draws nothing.
  const alone = (x, y, z) => (y < 0 || y >= 4 || z < 0 || z >= 4 || x < -4 || x >= 0 ? 0 : 1);
  assert.equal(area(greedyQuads((x, y, z) => alone(x - 4, y, z), [4, 4, 4])), 6 * 16);
  assert.equal(greedyQuads((x, y, z) => alone(x, y, z), [4, 4, 4]).length, 0);
});

test('faces look outward, are sized in blocks and carry a texture once a block', () => {
  const buffers = quadBuffers(greedyQuads(grid([2, 3, 1], () => 1), [2, 3, 1]), { size: [.5, .5, .5], origin: [10, 0, -1] });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3)); geometry.setIndex(new THREE.BufferAttribute(buffers.index, 1));
  geometry.computeBoundingBox();
  assert.deepEqual(geometry.boundingBox.min.toArray(), [10, 0, -1]);
  assert.deepEqual(geometry.boundingBox.max.toArray(), [11, 1.5, -.5]);
  // Every triangle winds the way its normal points.
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), position = geometry.attributes.position;
  for (let i = 0; i < buffers.index.length; i += 3) {
    a.fromBufferAttribute(position, buffers.index[i]); b.fromBufferAttribute(position, buffers.index[i + 1]); c.fromBufferAttribute(position, buffers.index[i + 2]);
    const faces = b.sub(a).cross(c.sub(a)).normalize(), said = new THREE.Vector3().fromArray(buffers.normal, buffers.index[i] * 3);
    assert.ok(faces.dot(said) > .999);
  }
  // The front is two blocks wide and three high, and so is its texture.
  const front = [...buffers.uv].slice(0, buffers.uv.length), spans = [];
  for (let quad = 0; quad < front.length / 8; quad++) spans.push([Math.max(...[0, 2, 4, 6].map(k => front[quad * 8 + k])), Math.max(...[1, 3, 5, 7].map(k => front[quad * 8 + k]))].join('x'));
  assert.ok(spans.includes('2x3'));
  assert.deepEqual(buffers.groups, [{ id: 1, start: 0, count: 36 }]);
});

test('a voxel world remakes only the chunk a block changed in', () => {
  const world = createVoxels({ size: .5, palette: { 1: 0x55aa55, 2: 0x8a6a4a } });
  world.fill([0, 0, 0], [39, 1, 39], 2).fill([0, 2, 0], [39, 2, 39], 1);
  assert.equal(world.count, 40 * 40 * 3);
  assert.equal(world.build(), 9);
  const drawn = world.stats();
  // 4,800 blocks are 57,600 triangles as boxes.
  assert.ok(drawn.triangles < 400, `triangles ${drawn.triangles}`);
  assert.equal(drawn.meshes, 9);
  assert.equal(world.object.children.length, 9);
  assert.equal(world.object.children[0].material.length, 2);
  assert.equal(world.heightAt(3.2, 4.9), 1.5);
  assert.equal(world.heightAt(-5, 0), -Infinity);
  // Digging one block out of the middle of a chunk remakes that chunk alone.
  world.set(8, 2, 8, 0);
  assert.equal(world.build(), 1);
  assert.equal(world.heightAt(4.2, 4.2), 1);
  assert.ok(world.stats().triangles > drawn.triangles);
  // One on the edge of a chunk remakes its neighbour too, whose face it bared.
  world.set(CHUNK, 2, 5, 0);
  assert.equal(world.build(), 2);
  assert.equal(world.build(), 0);
  world.fill([0, 0, 0], [39, 2, 39], 0);
  world.build();
  assert.equal(world.count, 0);
  assert.equal(world.object.children.length, 0);
});

test('boxes stacked by hand are drawn as their shell, and kept', () => {
  const root = new THREE.Group(), build = wall({ color: (x, y) => (y < 2 ? 0x8a6a4a : 0x55aa55) });
  build.name = 'tower'; root.add(build);
  const loose = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lit()); loose.position.set(40, .5, 0); loose.name = 'crate'; root.add(loose);
  root.updateMatrixWorld(true);
  const merges = mergeBlocks(root);
  assert.equal(merges.length, 1);
  const { shell, blocks } = merges[0];
  assert.equal(blocks.length, 96);
  assert.equal(shell.parent, build, 'it goes where its blocks are, and moves with them');
  assert.equal(shell.name, 'tower_shell');
  assert.equal(shell.material.length, 2, 'ninety-six materials made alike are two');
  assert.equal(shell.castShadow, true);
  // 1,152 triangles as boxes. As a shell: the front and back in two colours, and four edges.
  assert.ok(merges[0].triangles <= 28, `triangles ${merges[0].triangles}`);
  assert.ok(Math.abs(surface(shell.geometry) - (2 * 12 * 8 + 2 * 12 + 2 * 8)) < 1e-6);
  shell.geometry.computeBoundingBox();
  assert.deepEqual(shell.geometry.boundingBox.min.toArray(), [-.5, 0, -.5]);
  assert.deepEqual(shell.geometry.boundingBox.max.toArray(), [11.5, 8, .5]);
  // The boxes are still there for whatever holds them, out of the picture and out of the pointer's way.
  assert.equal(build.children.length, 97);
  assert.ok(blocks.every(({ node }) => !node.visible && node.layers.mask === 0 && node.userData.retired === 'block'));
  assert.equal(loose.visible, true);
  assert.equal(mergeBlocks(root).length, 0, 'merged once');
});

test('things set out on a grid, and blocks a scene means to use, keep their own meshes', () => {
  const few = new THREE.Group(); few.add(wall({ wide: 5, high: 5 }));
  assert.equal(findBlockBuilds(few).length, 0, `fewer than ${LEAST_BLOCKS} is not worth the handles`);
  // A hundred crates two blocks apart are a hundred things, not a build.
  const yard = new THREE.Group();
  for (let i = 0; i < 100; i++) { const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lit()); crate.position.set((i % 10) * 2, .5, Math.floor(i / 10) * 2); yard.add(crate); }
  assert.equal(findBlockBuilds(yard).length, 0);
  // Glass, a block with a shader of its own, a turned one and one the scene tagged are left out of a build.
  const mixed = wall({ wide: 12, high: 9 }), [glass, patched, turned, tagged, named] = mixed.children;
  glass.material = new THREE.MeshStandardMaterial({ transparent: true, opacity: .4 });
  patched.material.onBeforeCompile = () => {};
  turned.rotation.y = .3;
  tagged.userData.breakable = true;
  const found = findBlockBuilds(mixed);
  assert.equal(found.length, 1);
  assert.equal(found[0].blocks.length, 108 - 4);
  assert.equal(findBlockBuilds(mixed, { skip: new Set([named]) })[0].blocks.length, 108 - 5);
  assert.equal(findBlockBuilds(mixed, { skip: new Set([mixed]) }).length, 0);
  // Blocks of another size, or half a block off the grid, are another build or none.
  const off = wall({ wide: 12, high: 8 }); off.children.forEach((block, n) => { if (n % 2) block.position.x += .37; });
  assert.equal(findBlockBuilds(off).length, 0);
});

test('a block the scene moves, hides, recolours or takes away puts its build back as boxes', () => {
  for (const change of [
    block => { block.position.y += .25; },
    block => { block.rotation.z = .2; },
    block => { block.scale.setScalar(.5); },
    block => { block.material.color.set(0xff0000); },
    block => { block.material = lit(0x0000ff); },
    block => { block.parent.remove(block); },
    block => { block.visible = true; },
  ]) {
    const root = new THREE.Group(), build = wall(); root.add(build);
    const merges = mergeBlocks(root), check = watchBlocks(merges), shell = merges[0].shell;
    assert.equal(check(), 0);
    change(merges[0].blocks[40].node);
    assert.equal(check(), 1, String(change));
    assert.equal(shell.parent, null);
    assert.ok(merges[0].blocks.filter(({ node }) => node.parent).every(({ node }) => node.visible && node.layers.mask === 1 && !node.userData.retired));
    assert.equal(check(), 0);
  }
  // Moving the whole build moves its shell with it and undoes nothing.
  const root = new THREE.Group(), build = wall(); root.add(build);
  const merges = mergeBlocks(root), check = watchBlocks(merges);
  build.position.set(3, 1, 2); build.rotation.y = 1;
  assert.equal(check(), 0);
  unmergeBlocks(merges[0]);
  assert.equal(build.children.length, 96);
});
