import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { leafTexture, needleTexture, grassTexture, cardCrown, tuftGeometry, cardMaterial, sways } from '../src/components/gen3d/foliage.js';

// The share of texels the alpha test keeps, as the card material applies it.
const coverage = ({ data }) => { let kept = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > .35 * 255) kept++; return kept / (data.length / 4); };

test('distant trees and grass keep their leaves: every mip level covers what the full texture covers', () => {
  for (const [name, texture] of Object.entries({ leaf: leafTexture(), needle: needleTexture(), grass: grassTexture() })) {
    const levels = texture.mipmaps, full = coverage(levels[0]);
    assert.equal(levels.at(-1).width, 1, `${name}: the chain must reach one texel or the texture is incomplete`);
    assert.equal(texture.generateMipmaps, false, 'the GPU would average the coverage away again');
    assert.ok(full > .15 && full < .75, `${name}: a card needs both foliage and gaps, covered ${full}`);
    // Down to 8x8 texels, where a tree is a few pixels tall.
    for (const level of levels.filter(level => level.width >= 8)) {
      assert.ok(Math.abs(coverage(level) - full) < .08, `${name} at ${level.width}px keeps ${coverage(level)} of ${full}`);
    }
  }
});

test('card outlines are a ramp, so a leaf filling the screen has a smooth edge', () => {
  const { data } = leafTexture().mipmaps[0];
  let partial = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0 && data[i] < 255) partial++;
  assert.ok(partial > data.length / 4 * .03, 'a stepped 0/255 alpha cuts a staircase when magnified');
});

test('a crown shades as one rounded volume and sways from the trunk outward', () => {
  const lobes = [[0, 3, 0, 1.2], [.8, 2.6, .2, .9]], crown = cardCrown(lobes, { cards: 40, seed: 3 });
  const position = crown.attributes.position, normal = crown.attributes.normal, sway = crown.attributes.sway, colour = crown.attributes.color;
  assert.equal(position.count, 40 * 4);
  const centre = new THREE.Vector3(.4, 2.8, .1), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).sub(centre).normalize(); n.fromBufferAttribute(normal, i);
    assert.ok(p.dot(n) > .999, 'normals point away from the crown centre, not along each flat card');
    assert.ok(sway.getX(i) >= 0 && sway.getX(i) <= 1);
    assert.ok(colour.getX(i) >= .5 && colour.getX(i) <= 1, 'inner cards are darker, never black');
  }
  assert.deepEqual(cardCrown(lobes, { cards: 40, seed: 3 }).attributes.position.array, position.array, 'the same seed builds the same tree');
});

test('grass is lit like the ground it grows from and stays rooted in the wind', () => {
  const tuft = tuftGeometry(.5, .3), normal = tuft.attributes.normal, sway = tuft.attributes.sway, position = tuft.attributes.position;
  for (let i = 0; i < normal.count; i++) {
    assert.deepEqual([normal.getX(i), normal.getY(i), normal.getZ(i)], [0, 1, 0]);
    assert.equal(sway.getX(i), position.getY(i) > 0 ? 1 : 0, 'only the tips move');
  }
});

test('swaying cards cast the shadow of their cutout and do not stripe themselves with shadow acne', () => {
  const { material, depth } = cardMaterial(leafTexture());
  assert.ok(material.alphaTest > 0 && depth.alphaTest === material.alphaTest && depth.map === material.map);
  assert.equal(material.side, THREE.DoubleSide);
  const mesh = sways(new THREE.Mesh(tuftGeometry(), material), depth);
  assert.equal(mesh.customDepthMaterial, depth);
  assert.equal(mesh.userData.receiveShadow, false, 'the opt-out must survive the renderer\'s surface pass');
  assert.equal(typeof mesh.onBeforeRender, 'function', 'the wind clock advances without render-loop wiring');
});
