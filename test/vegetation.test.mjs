import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TREE_BARK, TREE_BUDGET, leafTone, treeKind, treePlanter } from '../src/components/gen3d/vegetation.js';
import { resolveMaterial } from '../src/components/gen3d/materialCatalogue.js';

const meshes = group => { const found = []; group.traverse(node => { if (node.isInstancedMesh) found.push(node); }); return found; };
const placed = (node, index = 0) => {
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
  node.getMatrixAt(index, matrix); matrix.decompose(at, turn, scale);
  return { at, scale: scale.y };
};
const hsl = color => new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);

test('a scene asks for trees by kind and place and has grown ones the moment it asks', () => {
  // Generated code is not awaited line by line: the trees must be whole when the call returns.
  const stand = treePlanter().trees('palm', [[0, 0, 0], [5, 1, 2], [-4, .5, 3]]);
  assert.ok(stand.isGroup && !(stand instanceof Promise));
  const trunks = stand.getObjectByName('tree_trunks'), crowns = stand.getObjectByName('tree_crowns');
  assert.ok(trunks?.isInstancedMesh && crowns?.isInstancedMesh);
  assert.equal(meshes(stand).filter(node => node.name.startsWith('tree_crowns')).reduce((sum, node) => sum + node.count, 0), 3);
  // Limbs and leaf cards, not a ball: far more surface than the icosahedron a model would have drawn.
  assert.ok(crowns.geometry.index.count / 3 > new THREE.IcosahedronGeometry(1, 1).attributes.position.count / 3 * 4);
  assert.ok(crowns.material.alphaTest > 0 && crowns.customDepthMaterial, 'leaves are cut-out cards that cast the shadow of leaves');
  assert.ok(trunks.geometry.attributes.treeWind && crowns.geometry.attributes.treeWind, 'trunk and crown move in one wind');
  assert.ok(meshes(stand).every(node => node.castShadow));
  assert.deepEqual(stand.userData.trees, { kind: 'palm', count: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(stand.userData)), stand.userData, 'survives saving, cloning and GLB export');
});

test('a tree is as tall as it was asked to be and stands on the ground it was given', () => {
  // The top of each tree above the ground it was planted on: its highest leaf or, on a conifer, the tip of its leader.
  const tops = (group, ground) => {
    const found = new Map();
    for (const node of meshes(group)) {
      node.geometry.computeBoundingBox();
      for (let i = 0; i < node.count; i++) {
        const tree = placed(node, i), key = `${node.name.replace(/^tree_(trunks|crowns)/, '')}:${i}`;
        found.set(key, Math.max(found.get(key) ?? -Infinity, tree.at.y + node.geometry.boundingBox.max.y * tree.scale - ground));
      }
    }
    return [...found.values()];
  };
  for (const kind of ['broadleaf', 'pine', 'palm']) {
    const planter = treePlanter(), one = planter.trees(kind, [{ x: 3, y: 2, z: -1, height: 9 }]), root = placed(one.getObjectByName('tree_trunks')).at;
    // A model that replaces a nine-metre stand-in must not come out a seventh shorter.
    assert.ok(Math.abs(tops(one, 2)[0] - 9) < 9 * .03, `${kind}: ${tops(one, 2)[0]} m`);
    assert.ok(Math.abs(root.x - 3) < 1e-6 && Math.abs(root.z + 1) < 1e-6);
    // Rooted a little into the ground, so no trunk floats on a slope.
    assert.ok(root.y < 2 && root.y > 2 - .3, `${kind} stands at ${root.y}`);
    // A height for the whole stand is its average; each tree still differs a little from its neighbour,
    // and the lighter trees further off are no taller or shorter than the full ones beside them.
    const stand = planter.trees(kind, Array.from({ length: 12 }, (_, i) => [i * 4, 0, 0]), { height: 6 }), heights = tops(stand, 0);
    assert.equal(heights.length, 12);
    assert.ok(Math.min(...heights) > 6 * .8 && Math.max(...heights) < 6 * 1.2 && Math.max(...heights) - Math.min(...heights) > .2, `${kind}: ${heights.map(h => h.toFixed(1))}`);
    const wood = planter.trees(kind, Array.from({ length: 260 }, (_, i) => ({ x: i % 20 * 5, y: 0, z: Math.floor(i / 20) * 5, height: 7 })));
    assert.ok(tops(wood, 0).every(height => Math.abs(height - 7) < 7 * .03), `${kind}: every detail level is the height asked for`);
    // The one-tree form is the same tree at the origin of its own group, to be placed like any part.
    assert.ok(Math.abs(tops(planter.tree(kind, { height: 4 }), 0)[0] - 4) < 4 * .03, `${kind} single`);
  }
});

test('the words of a name choose the kind of tree, and a spine is not a pine', () => {
  assert.equal(treeKind('palm'), 'palm');
  assert.equal(treeKind('CoconutTree_3'), 'palm');
  assert.equal(treeKind('snowy fir'), 'pine');
  assert.equal(treeKind('sapin de Noël'), 'pine');
  assert.equal(treeKind('old oak'), 'broadleaf');
  assert.equal(treeKind('spine'), 'broadleaf');
  assert.equal(treeKind('first tree'), 'broadleaf');
  assert.equal(treeKind(undefined), 'broadleaf');
  // An unknown kind still plants something sensible instead of failing a generation.
  assert.equal(treePlanter().trees('baobab', [[0, 0, 0]]).userData.trees.kind, 'broadleaf');
  assert.equal(meshes(treePlanter().trees('pine', [])).length, 0, 'an empty stand is an empty group, not an error');
});

test('a forest of hundreds costs a handful of draws, with full detail where it is looked at from', () => {
  const placements = [];
  for (let x = 0; x < 20; x++) for (let z = 0; z < 15; z++) placements.push([x * 5, 0, z * 5]);
  const focus = { x: 0, z: 0 }, stand = treePlanter().trees('broadleaf', placements, { focus }), parts = meshes(stand);
  assert.ok(parts.length <= 8, `${parts.length} draws for ${placements.length} trees`);
  const count = prefix => parts.filter(node => node.name === prefix || node.name === `${prefix}_b`).reduce((sum, node) => sum + node.count, 0);
  assert.equal(count('tree_crowns'), TREE_BUDGET.hero);
  assert.equal(stand.getObjectByName('tree_crowns_mid').count, TREE_BUDGET.mid);
  assert.equal(stand.getObjectByName('tree_crowns_low').count, placements.length - TREE_BUDGET.hero - TREE_BUDGET.mid);
  const per = node => node.geometry.index.count / 3, mean = node => { let total = 0; for (let i = 0; i < node.count; i++) total += Math.hypot(placed(node, i).at.x - focus.x, placed(node, i).at.z - focus.z); return total / node.count; };
  const hero = stand.getObjectByName('tree_crowns'), mid = stand.getObjectByName('tree_crowns_mid'), low = stand.getObjectByName('tree_crowns_low');
  assert.ok(per(hero) > per(mid) && per(mid) > per(low), 'each ring is a thinning of the same tree');
  assert.ok(mean(hero) < mean(mid) && mean(mid) < mean(low), 'detail is spent nearest the entry');
  let triangles = 0;
  for (const node of parts) triangles += per(node) * node.count;
  assert.ok(triangles < 900000, `${Math.round(triangles)} triangles`);
});

test('the greens a model reaches for are brought into the range of real foliage', () => {
  const neon = hsl(leafTone(0x00ff00)), written = hsl(0x00ff00);
  assert.ok(Math.abs(neon.h - written.h) < .01 && neon.l <= .35 && neon.s <= .51, `pure green becomes ${JSON.stringify(neon)}`);
  // Blossom and autumn are a choice of the brief: their hue and most of their lightness stay.
  const blossom = hsl(leafTone(0xffb7c5));
  assert.ok(Math.abs(blossom.h - hsl(0xffb7c5).h) < .01 && blossom.l > .5);
  const stand = treePlanter().trees('broadleaf', [{ x: 0, y: 0, z: 0, color: 0xff6600 }, { x: 4, y: 0, z: 0 }]), tint = new THREE.Color();
  stand.getObjectByName('tree_crowns').getColorAt(0, tint);
  assert.ok(tint.r > tint.g && tint.g > tint.b, 'a tree given an autumn colour wears it');
});

test('bark wears its photograph when the library answers and still stands when it does not', async () => {
  const asked = [], map = new THREE.Texture();
  const planter = treePlanter({ scanned: async (id, options) => { asked.push([id, options]); return new THREE.MeshStandardMaterial({ map, normalMap: new THREE.Texture() }); } });
  const bark = planter.trees('pine', [[0, 0, 0]]).getObjectByName('tree_trunks').material;
  assert.equal(bark.map, null, 'the tree does not wait for a texture to exist');
  await planter.settled();
  assert.equal(bark.map, map);
  assert.ok(bark.normalMap && bark.vertexColors, 'the scan is laid over the shading grown into the limbs');
  assert.equal(asked[0][0], TREE_BARK.pine);
  for (const id of Object.values(TREE_BARK)) assert.equal(resolveMaterial(id).id, id, `${id} is a bundled scan`);
  planter.trees('pine', [[9, 0, 0]]);
  await planter.settled();
  assert.equal(asked.length, 1, 'one bark per kind, shared by every stand in the scene');
  const offline = treePlanter({ scanned: async () => { throw new Error('texture missing'); } }), bare = offline.trees('palm', [[0, 0, 0]]).getObjectByName('tree_trunks').material;
  await assert.doesNotReject(offline.settled());
  assert.equal(bare.map, null);
  assert.ok(bare.color.getHex() !== 0xffffff, 'without a scan the trunk keeps a bark colour');
});
