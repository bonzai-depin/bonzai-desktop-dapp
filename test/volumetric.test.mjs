import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { VolumetricPass, pickGlows, MAX_GLOWS } from '../src/components/gen3d/volumetric.js';

const lamp = (x, intensity, colour = 0xffaa55) => { const light = new THREE.PointLight(colour, intensity, 12, 2); light.position.set(x, 2, 0); return light; };

test('halos go to the lamps that matter from where the camera stands', () => {
  const lamps = [lamp(0, 30), lamp(4, 30), lamp(60, 30), lamp(2, 0), lamp(1, 30), lamp(3, 30), lamp(5, 30)];
  lamps[4].visible = false;
  const glows = pickGlows(lamps, new THREE.Vector3(0, 2, 0), .05);
  assert.equal(glows.length, MAX_GLOWS);
  // Nearest first; a lamp that is off, hidden or far across the level gives its place to one in view.
  assert.deepEqual(glows.map(glow => glow.position.x), [0, 3, 4, 5]);
  assert.ok(Math.abs(glows[0].color.r - new THREE.Color(0xffaa55).r * 1.5) < 1e-6, 'a halo is as strong as its lamp');
  const moved = pickGlows(lamps.slice(0, 2), new THREE.Vector3(0, 2, 0), 1, light => light.position.clone().setX(light.position.x + 100));
  assert.equal(moved[0].position.x, 100, 'lamps inside a moved level are found where they are in the world');
});

test('shafts are only cut when the sun has a shadow map to cut them with', () => {
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 500), pass = new VolumetricPass(camera), calls = [];
  const renderer = { setRenderTarget: target => calls.push(target), render() {} }, input = { texture: new THREE.Texture() }, output = {};
  pass.setSize(801, 601);
  assert.deepEqual([pass.target.width, pass.target.height], [400, 300], 'the march runs at half resolution');

  // Indoors there is no sun: an unbound comparison sampler would fail the whole frame to black.
  pass.render(renderer, input, output);
  assert.equal(pass.march.defines.USE_SUN, undefined);
  assert.deepEqual(calls, [pass.target, output], 'marched into its own target, then laid over the frame');

  const sun = new THREE.DirectionalLight(0xffffff, 4); sun.castShadow = true; sun.position.set(10, 20, 5);
  sun.shadow.map = { depthTexture: Object.assign(new THREE.DepthTexture(4, 4), { compareFunction: THREE.LessEqualCompare }) };
  pass.sun = sun; pass.sunStrength = 1;
  pass.render(renderer, input, output);
  assert.equal(pass.march.defines.USE_SUN, 1);
  assert.equal(pass.march.defines.SHADOW_COMPARE, 1, 'a comparison texture needs a comparison sampler');
  assert.ok(pass.march.uniforms.sunDirection.value.y < 0, 'the sun travels down');
  assert.equal(pass.march.uniforms.sunColor.value.r, 4);

  sun.shadow.map.depthTexture.compareFunction = null;
  pass.render(renderer, input, output);
  assert.equal(pass.march.defines.SHADOW_COMPARE, undefined, 'a plain depth picture is compared by hand');
  sun.intensity = 0;
  pass.render(renderer, input, output);
  assert.equal(pass.march.defines.USE_SUN, undefined, 'night or an interior switches the shafts off');
  pass.dispose();
});
