import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { treeModel, growTree, leafMaterial, applyTreeWind, TREE_KINDS, TREE_DETAILS } from '../src/components/gen3d/trees.js';
import { randomSource, sprigTexture, needleTexture } from '../src/components/gen3d/foliage.js';

const triangles = geometry => geometry.index.count / 3;
const each = (attribute, visit) => { for (let i = 0; i < attribute.count; i++) visit(i); };

test('every tree is a complete, finite, rooted model at each detail level', () => {
  for (const kind of TREE_KINDS) for (const detail of TREE_DETAILS) {
    const model = treeModel(kind, { detail });
    for (const part of [model.bark, model.foliage]) {
      for (const name of ['position', 'normal', 'uv', 'color', 'treeWind']) {
        assert.ok(part.attributes[name], `${kind}/${detail} lacks ${name}`);
        assert.ok(part.attributes[name].array.every(Number.isFinite), `${kind}/${detail} ${name} is not finite`);
      }
      assert.ok(part.index.array.every(i => i < part.attributes.position.count));
    }
    // The stem starts under the ground, so a tree on a slope never shows a gap at its foot.
    assert.ok(model.bark.boundingBox.min.y < -.1, `${kind}/${detail} stem starts at ${model.bark.boundingBox.min.y}`);
    const top = Math.max(model.bark.boundingBox.max.y, model.foliage.boundingBox.max.y);
    assert.ok(top > 3.5 && top < 9, `${kind}/${detail} is ${top} m tall`);
  }
});

test('detail levels thin one tree so a forest can afford hundreds of them', () => {
  for (const kind of TREE_KINDS) {
    const [hero, mid, far] = TREE_DETAILS.map(detail => treeModel(kind, { detail }));
    assert.ok(hero.triangles > mid.triangles && mid.triangles > far.triangles, `${kind}: ${hero.triangles} / ${mid.triangles} / ${far.triangles}`);
    // Thirty walked-by trees, a hundred across the level and several hundred beyond must fit a 300k frame.
    assert.ok(hero.triangles <= 2200 && mid.triangles <= 520 && far.triangles <= 260, `${kind}: ${hero.triangles} / ${mid.triangles} / ${far.triangles}`);
    assert.equal(treeModel(kind, { detail: 'hero' }).triangles, hero.triangles, 'the same request must build the same tree');
  }
  assert.throws(() => treeModel('broadleaf', { detail: 'huge' }), /detail/);
});

test('a grown tree tapers: no branch is stouter than the limb it leaves', () => {
  const spec = { height: 2, radius: .16, segments: 6, gnarl: .04, lean: .05, tall: 5.2, flex: .08, limber: .16, limbs: [
    { count: [5, 6], fork: 3, span: [.62, .92], angle: [.65, .95], length: [.9, 1.1], up: .03, gnarl: .09, segments: 6 },
    { count: [4, 6], fork: 2, span: [.2, .93], angle: [.6, 1], length: [.36, .5], up: .02, gnarl: .13, segments: 3 }] };
  const { limbs, trunk, groups } = growTree(spec, randomSource(3));
  assert.ok(groups >= 5, 'each scaffold is a mass of the crown');
  assert.ok(Math.abs(trunk.rad[0] - spec.radius * 1.14) < .02, `foot radius ${trunk.rad[0]}`);
  for (const limb of limbs) {
    for (let i = 1; i < limb.rad.length; i++) assert.ok(limb.rad[i] <= limb.rad[i - 1] + 1e-9, 'a limb thins towards its tip');
    for (const kid of limb.kids) {
      const at = Math.min(limb.rad.length - 1, Math.round(kid.t * (limb.rad.length - 1)));
      assert.ok(kid.shoot.rad[0] <= Math.max(limb.rad[at], limb.rad[Math.max(0, at - 1)]) + 1e-9, `level ${kid.shoot.level} branch ${kid.shoot.rad[0]} on limb ${limb.rad[at]}`);
    }
  }
});

test('a crown shades as one volume and moves from the ground up', () => {
  const { foliage, bark } = treeModel('broadleaf', { detail: 'hero' }), p = foliage.attributes.position, n = foliage.attributes.normal, c = foliage.attributes.color, w = foliage.attributes.treeWind;
  const centre = foliage.boundingBox.getCenter(new THREE.Vector3()), reach = foliage.boundingBox.getSize(new THREE.Vector3()).length() / 2, v = new THREE.Vector3(), normal = new THREE.Vector3();
  let outward = 0, inner = [0, 0], outer = [0, 0];
  each(p, i => {
    v.fromBufferAttribute(p, i).sub(centre); normal.fromBufferAttribute(n, i);
    assert.ok(Math.abs(normal.length() - 1) < 1e-3);
    if (normal.dot(v) > 0) outward++;
    const bucket = v.length() < reach * .4 ? inner : outer; bucket[0] += c.getY(i); bucket[1]++;
    assert.ok(c.getY(i) > .2 && c.getY(i) < 1.5, `leaf shade ${c.getY(i)}`);
  });
  // Card normals lean out of the crown, so the lit side of the tree is one side, not every other card.
  assert.ok(outward / p.count > .8, `${outward / p.count} of the normals point out of the crown`);
  // Leaves deep in the crown are in its own shade.
  assert.ok(inner[0] / inner[1] < outer[0] / outer[1] - .05, `inner ${inner[0] / inner[1]} outer ${outer[0] / outer[1]}`);
  // Each card's foot stays on its twig (no flutter there) while its free edge rocks.
  for (let i = 0; i < w.count; i += 4) assert.ok(Math.abs(w.getW(i)) + Math.abs(w.getW(i + 1)) < Math.abs(w.getW(i + 2)) + Math.abs(w.getW(i + 3)));
  const bp = bark.attributes.position, bw = bark.attributes.treeWind;
  each(bp, i => { if (bp.getY(i) <= 0) assert.ok(bw.getX(i) < 1e-6 && bw.getY(i) < 1e-6, 'the foot of the trunk stands still'); });
  let high = 0; each(bp, i => { if (bp.getY(i) > 3) high = Math.max(high, bw.getX(i) + bw.getY(i)); });
  assert.ok(high > .02, 'high limbs lean and sway');
});

test('snow lies on the ridge of a bough, not under it', () => {
  const colour = treeModel('pine', { detail: 'mid', snowy: true }).foliage.attributes.color, plain = treeModel('pine', { detail: 'mid' }).foliage.attributes.color;
  const peak = attribute => Math.max(...attribute.array), floor = attribute => Math.min(...attribute.array);
  assert.ok(peak(colour) > peak(plain) * 1.3, 'ridges whiten under snow');
  assert.ok(Math.abs(floor(colour) - floor(plain)) < .05, 'the skirts stay green');
});

test('tree wind and leaf light keep whatever a material already compiles', () => {
  const bark = new THREE.MeshStandardMaterial();
  let earlier = 0;
  bark.onBeforeCompile = shader => { earlier++; shader.vertexShader = `// earlier\n${shader.vertexShader}`; };
  bark.customProgramCacheKey = () => 'relief';
  applyTreeWind(bark);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  bark.onBeforeCompile(shader);
  assert.equal(earlier, 1);
  assert.ok(shader.vertexShader.startsWith('// earlier') && shader.vertexShader.includes('treeWind') && !shader.vertexShader.includes('#include <project_vertex>'));
  assert.ok(bark.customProgramCacheKey().includes('relief') && bark.customProgramCacheKey().includes('tree-wind'));
  assert.ok(shader.uniforms.uWindTime, 'one clock moves every tree');

  const { material, depth } = leafMaterial(sprigTexture(1, 64));
  const leaf = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(leaf);
  // Light through the blade, and no back-face flip: both faces of a card shade with the crown's normal.
  assert.ok(leaf.fragmentShader.includes('RE_Direct_Leaf') && leaf.fragmentShader.includes('leafFace') && leaf.vertexShader.includes('treeWind'));
  assert.ok(!leaf.fragmentShader.includes('#include <normal_fragment_begin>'));
  assert.ok(material.alphaTest > 0 && material.side === THREE.DoubleSide && depth.alphaTest === material.alphaTest, 'leaves cast leaf-shaped shadows');
  const shadow = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
  depth.onBeforeCompile(shadow);
  assert.ok(shadow.vertexShader.includes('treeWind') && !shadow.vertexShader.includes('objectNormal'), 'the depth pass has no object normal to lean on');
});

test('sprig and frond sheets keep open air between their leaves', () => {
  for (const [name, texture] of [['sprig', sprigTexture(1, 128)], ['frond', needleTexture(4, 128, { every: .034, reach: [.5, .16], lift: [.1, .2], width: .015 })]]) {
    const data = texture.image.data;
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 90) opaque++;
    const cover = opaque / (data.length / 4);
    assert.ok(cover > .12 && cover < .7, `${name} covers ${cover}`);
    assert.ok(texture.mipmaps.length > 4 && texture.generateMipmaps === false, `${name} keeps its coverage in the distance`);
  }
});
