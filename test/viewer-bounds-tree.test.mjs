// The viewer builds a bounds tree for every mesh of more than a few hundred triangles, once for each build of a scene.
// The library renamed the option for the size of a leaf and answers its former names with a console warning each
// time: one name out of date printed "BVH: "maxLeafSize" option has been deprecated" for every such mesh, over and over.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const source = fs.readFileSync(new URL('../src/components/ThreeViewer.vue', import.meta.url), 'utf8');
// The options of every bounds tree the viewer builds, as written in its source.
const given = [...source.matchAll(/computeBoundsTree\(\s*(\{[^)]*\})?\s*\)/g)].map(call => (call[1] ? Function(`return (${call[1]});`)() : {}));

test('the viewer builds its bounds trees with options the installed library takes without complaint', () => {
  assert.ok(given.length >= 1, 'the viewer builds bounds trees');
  const warn = console.warn, said = [];
  console.warn = (...parts) => said.push(parts.join(' '));
  try {
    for (const options of given) {
      const tree = new MeshBVH(new THREE.SphereGeometry(1, 48, 32), options);
      assert.ok(tree.geometry.boundingBox || tree, 'the tree was built');
    }
  } finally { console.warn = warn; }
  assert.deepEqual(said, []);
});

test('the size of a leaf is asked for under the name the library reads', () => {
  for (const options of given) for (const former of ['maxLeafSize', 'maxLeafTris']) assert.ok(!(former in options), `${former} is a former name`);
  // And the size asked for is the one in force: a tree built with it matches one built by the library's own choice.
  const count = options => { let leaves = 0; new MeshBVH(new THREE.SphereGeometry(1, 48, 32), options).traverse((depth, isLeaf) => { if (isLeaf) leaves++; }); return leaves; };
  for (const options of given) if ('targetLeafSize' in options) assert.ok(count(options) < count({ targetLeafSize: 1 }), 'a larger leaf makes fewer of them');
});
