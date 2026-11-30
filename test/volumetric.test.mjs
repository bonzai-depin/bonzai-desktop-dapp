import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { VolumetricPass, coneSpan, pickGlows, MAX_GLOWS } from '../src/components/gen3d/volumetric.js';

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

test('the beam of a lamp that points is the stretch of each view ray that lies inside its cone', () => {
  // A street lamp 5 m up, shining straight down in a cone of 45 degrees either side.
  const apex = new THREE.Vector3(0, 5, 0), axis = new THREE.Vector3(0, -1, 0), cosine = Math.cos(Math.PI / 4);
  const inside = point => { const from = point.clone().sub(apex); return from.dot(axis) > cosine * from.length(); };
  // Checked against the plain question asked of points along the ray: no stretch of light is left out, none is made up.
  const rays = [
    [[-12, 1.7, 0], [1, 0, 0]],          // walking past it: through the beam and out again
    [[0, 1.7, 0], [0, 1, 0]],            // standing under it and looking up into it
    [[0, 9, 0], [0, -1, 0]],             // looking down through the lamp: lit only below it
    [[-12, 8, 0], [1, 0, 0]],            // passing over it: the cone opens downward, not up
    [[-12, 1.7, 9], [1, 0, 0]],          // passing beside it, out of reach
    [[-3, 1.7, 2], [.6, .3, -.74]],      // from inside the beam, looking out across it
    [[6, .2, -4], [-.7, .62, .35]],      // from outside, up through it
  ];
  for (const [eye, towards] of rays) {
    const from = new THREE.Vector3(...eye), way = new THREE.Vector3(...towards).normalize(), span = coneSpan(from.clone().sub(apex), way, axis, cosine);
    for (let t = .05; t < 40; t += .05) {
      const lit = inside(from.clone().addScaledVector(way, t)), said = !!span && t > span[0] + .06 && t < span[1] - .06, near = !!span && (Math.abs(t - span[0]) <= .06 || Math.abs(t - span[1]) <= .06);
      if (!near) assert.equal(said, lit, `from ${eye} towards ${towards}, ${t.toFixed(2)} m along: the cone ${lit ? 'holds' : 'does not hold'} it`);
    }
  }
  assert.equal(coneSpan(new THREE.Vector3(-12, 3, 0), new THREE.Vector3(1, 0, 0), axis, cosine), null, 'a ray over the lamp never meets its light');
});

test('a lamp that points is handed on with its beam, and one that shines all round with none', () => {
  const round = lamp(0, 30), spot = new THREE.SpotLight(0xffffff, 60, 20, 1, .5, 2); spot.position.set(1, 5, 0);
  const beam = { aim: new THREE.Vector3(0, -1, 0), cosine: Math.cos(1), span: 9 };
  const glows = pickGlows([round, spot], new THREE.Vector3(0, 2, 0), 1, light => light.position, light => (light === spot ? beam : null));
  assert.deepEqual(glows.map(glow => glow.aim), [null, beam.aim]);
  assert.equal(glows[0].cosine, -2, 'the shaders tell a round lamp by a cosine no angle has');
  assert.equal(glows[1].span, 9);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 500), pass = new VolumetricPass(camera);
  pass.glows = glows; pass.setSize(64, 64);
  pass.render({ setRenderTarget() {}, render() {} }, { texture: new THREE.Texture() }, {});
  assert.deepEqual(pass.march.uniforms.glowAim.value.map(aim => aim.w), [-2, Math.cos(1), -2, -2]);
  assert.equal(pass.march.uniforms.glowSpan.value[1], 9);
  // The same lamp, switched to shine all round, stops being a beam the next frame.
  pass.glows = [glows[0], { ...glows[1], aim: null }];
  pass.render({ setRenderTarget() {}, render() {} }, { texture: new THREE.Texture() }, {});
  assert.equal(pass.march.uniforms.glowAim.value[1].w, -2);
});
