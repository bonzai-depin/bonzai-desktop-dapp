// The viewer's own backdrop, drawn by nodes: the sky dome, the cloud shell,
// the stars, the ground's rain and snow, the rain itself, and the gradient a
// studio is lit by.
// Each function takes the material the viewer made, GLSL and all, and hangs
// on it the nodes that draw the same picture from the same uniforms (gpu.js).

import { Fn, Loop, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cross, exp, float, floor, fract, max, min, mix, normalize, positionLocal, positionWorld, pow, select, sin, dot, smoothstep, abs, vec2, vec3, vec4, materialColor, materialRoughness, Discard } from 'three/tsl';
import { ownNodes, pairHook, shared } from './gpu.js';

/** The sky dome: three bands of colour, a glow along the horizon, and the grey of overcast weather. */
export function skyNodes(material) {
  const u = material.uniforms, y = normalize(positionWorld).y;
  const clear = select(y.greaterThan(.25), mix(shared(u.midColor), shared(u.topColor), smoothstep(.25, 1, y)),
    select(y.greaterThan(-.05), mix(shared(u.bottomColor), shared(u.midColor), smoothstep(-.05, .25, y)), shared(u.bottomColor)));
  const glow = exp(pow(abs(y).div(max(shared(u.horizonWidth), .001)), 1.15).negate()).mul(shared(u.horizonIntensity));
  const tint = shared(u.uWeatherTint), overcast = mix(tint.mul(1.12), tint.mul(.78), smoothstep(-.2, .8, y));
  material.colorNode = vec4(mix(mix(clear, shared(u.horizonColor), clamp(glow, 0, .75)), overcast, shared(u.uWeatherMix)).mul(shared(u.uWeatherDim)), 1);
  return ownNodes(material);
}

const cell = /*@__PURE__*/ Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const fbm = /*@__PURE__*/ Fn(([at]) => {
  const p = vec2(at).toVar(), sum = float(0).toVar(), weight = float(.5).toVar();
  Loop(5, () => {
    const k = floor(p), f = fract(p), s = f.mul(f).mul(f.mul(-2).add(3));
    sum.addAssign(weight.mul(mix(mix(cell(k), cell(k.add(vec2(1, 0))), s.x), mix(cell(k.add(vec2(0, 1))), cell(k.add(vec2(1, 1))), s.x), s.y)));
    p.mulAssign(2); weight.mulAssign(.5);
  });
  return sum;
});

/** The cloud shell: drifting cover that thickens with the weather and fades at the horizon. */
export function cloudNodes(material) {
  const u = material.uniforms, density = shared(u.uDensity), way = normalize(positionLocal);
  const cover = Fn(() => {
    Discard(density.lessThan(.01));
    const at = way.xz.div(max(way.y, .15)).mul(.35).add(shared(u.uWindDir).mul(shared(u.uTime)).mul(.6));
    const cloud = fbm(at).mul(.65).add(fbm(at.mul(2.4).add(vec2(12.7))).mul(.35)), from = mix(.65, .28, density);
    const cov = smoothstep(from, from.add(.22), cloud);
    return vec4(mix(shared(u.uColor), shared(u.uShadow), cov.mul(.5)), cov.mul(density).mul(smoothstep(.02, .25, way.y)));
  })();
  material.colorNode = cover.rgb; material.opacityNode = cover.a;
  return ownNodes(material);
}

/** The stars: each its own colour, all of them twinkling together and fading with the day. */
export function starNodes(material) {
  const u = material.uniforms;
  material.colorNode = attribute('color', 'vec3');
  material.opacityNode = sin(shared(u.t).mul(2.8)).mul(.2).add(.8).mul(shared(u.opacity));
  return ownNodes(material);
}

/** The viewer's ground under weather: darker and glossy when it rains, white and matte under snow. */
export function groundNodes(material, { uGroundWet, uGroundSnow }, before = null) {
  const wet = shared(uGroundWet), snow = shared(uGroundSnow);
  material.colorNode = vec4(mix(materialColor.rgb, vec3(.9, .93, .98), snow.mul(.95)).mul(mix(1, .72, wet)), materialColor.a);
  material.roughnessNode = mix(materialRoughness.mul(mix(1, .04, wet)), .95, snow);
  return pairHook(material, before);
}

/** The inside of the sphere a procedural environment is captured from: one colour overhead, another underfoot. */
export function gradientNodes(material) {
  const u = material.uniforms;
  material.colorNode = vec4(mix(shared(u.botCol), shared(u.topCol), normalize(positionLocal).y.mul(.5).add(.5)), 1);
  return ownNodes(material);
}

/**
 * Rain and snow (engine/weather/RainLines.js): thin strips that fall past the
 * camera and wrap around it, slanted by the wind, fewer of them in light weather.
 */
export function rainNodes(material) {
  const u = material.uniforms, seed = attribute('aSeed', 'float'), random = attribute('aRandom', 'float'), from = attribute('aBasePos', 'vec3');
  const eye = shared(u.uCameraPos), tile = shared(u.uTileSize), speed = shared(u.uLineSpeed), snow = shared(u.uSnowRatio);
  // The field of lines repeats around the camera, so it is never walked out of.
  const around = (value, centre) => { const shifted = value.sub(centre).add(tile.mul(.5)); return shifted.sub(tile.mul(floor(shifted.div(tile)))).sub(tile.mul(.5)).add(centre); };
  const fall = tile.mul(.6), top = eye.y.add(fall.mul(.5)), t = fract(shared(u.uTime).mul(speed).mul(.3).add(seed));
  const long = shared(u.uLineLength).mul(clamp(speed.mul(.3).mul(shared(u.uMotionBlur)).add(.8), .8, 2));
  const y = top.sub(t.mul(fall)).add(attribute('aHeight', 'float').mul(long)), wind = shared(u.uWindVec).xz.mul(top.sub(y)).mul(shared(u.uIncline));
  const line = vec3(around(from.x, eye.x).add(wind.x).add(random.sub(.5).mul(.04)), y, around(from.z, eye.z).add(wind.y).add(fract(random.mul(17.3)).sub(.5).mul(.04)));
  // Each strip is turned to face the camera; a snowflake is a wider, shorter one.
  const across = normalize(cross(vec3(0, 1, 0), normalize(eye.sub(line)))).mul(attribute('aSide', 'float')).mul(shared(u.uLineThickness)).mul(mix(1, 3, snow));
  material.vertexNode = select(fract(seed.mul(99.17)).greaterThan(shared(u.uVisibleRatio)), vec4(2, 2, 2, 1), cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(line.add(across), 1)));
  material.colorNode = shared(u.uColor);
  // Lines fade in at the top of their fall and out at the bottom.
  material.opacityNode = mix(.8, .95, snow).mul(min(smoothstep(0, .1, t), smoothstep(.9, 1, t).oneMinus()));
  return ownNodes(material);
}
