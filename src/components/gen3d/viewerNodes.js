// The viewer's own backdrop, drawn by nodes: the sky dome, the cloud shell,
// the stars, the ground's rain and snow, the rain itself, and the gradient a
// studio is lit by.
// Each function takes the material the viewer made, GLSL and all, and hangs
// on it the nodes that draw the same picture from the same uniforms (gpu.js).

import { Fn, Loop, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, distance, exp, float, floor, fract, length, max, min, mix, normalize, positionGeometry, positionLocal, positionWorld, pow, select, sin, sqrt, step, dot, smoothstep, abs, vec2, vec3, vec4, materialColor, materialRoughness, Discard } from 'three/tsl';
import { FALL_RATE, FALL_SHARE } from '../../engine/weather/RainLines.js';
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

// What the two materials of the rain work out alike (engine/weather/RainLines.js): where a drop stands in the field
// that repeats around the camera, how heavy it is, how far through its fall, and whether it falls at all.
function rainDrop(u) {
  const seed = attribute('aSeed', 'float'), random = attribute('aRandom', 'float'), from = attribute('aBasePos', 'vec3'), ground = attribute('aGround', 'float');
  const eye = shared(u.uCameraPos), tile = shared(u.uTileSize);
  const around = (value, centre) => { const shifted = value.sub(centre).add(tile.mul(.5)); return shifted.sub(tile.mul(floor(shifted.div(tile)))).sub(tile.mul(.5)).add(centre); };
  const heavy = fract(random.mul(7.31)), rate = shared(u.uLineSpeed).mul(FALL_RATE).mul(mix(.8, 1.25, heavy));
  const span = tile.mul(FALL_SHARE), top = eye.y.add(span.mul(.5));
  return {
    seed, random, ground, eye, tile, heavy, rate, span, top, snow: shared(u.uSnowRatio), t: fract(shared(u.uTime).mul(rate).add(seed)),
    lean: shared(u.uWindVec).xz.mul(shared(u.uIncline)), jitter: vec2(random.sub(.5).mul(.04), fract(random.mul(17.3)).sub(.5).mul(.04)),
    falls: fract(seed.mul(99.17)).lessThanEqual(shared(u.uVisibleRatio)), flat: vec2(around(from.x, eye.x), around(from.z, eye.z)),
  };
}
const NOWHERE = vec4(2, 2, 2, 1);

/** Rain and snow: streaks that stop where they land, never thinner than a pixel and a half, soft at both ends. */
export function rainNodes(material) {
  const u = material.uniforms, d = rainDrop(u), quad = positionGeometry, time = shared(u.uTime), long = shared(u.uLineLength);
  const head = d.top.sub(d.t.mul(d.span));
  // The streak is the blur of the drop over the time the eye holds it; a flake is as long as it is wide.
  const streak = mix(long.mul(clamp(shared(u.uLineSpeed).mul(.3).mul(shared(u.uMotionBlur)).add(.8), .8, 2)).mul(mix(.55, 1.15, d.heavy)), long, d.snow);
  const y = head.add(quad.y.mul(streak));
  const wander = vec2(sin(time.mul(d.random.add(.6)).add(d.seed.mul(40))), cos(time.mul(d.random.mul(.7).add(.5)).add(d.seed.mul(23)))).mul(d.snow).mul(.3);
  const flat = d.flat.add(d.lean.mul(d.top.sub(y))).add(wander).add(d.jitter), line = vec3(flat.x, y, flat.y);
  const away = distance(d.eye, line), wide = mix(shared(u.uLineThickness).mul(mix(.7, 1.4, d.heavy)), streak, d.snow), drawn = max(wide, shared(u.uPixel).mul(1.5).mul(away));
  const at = line.add(normalize(cross(normalize(vec3(d.lean.x.negate(), 1, d.lean.y.negate())), normalize(d.eye.sub(line)))).mul(quad.x).mul(drawn));
  // It has landed once its head is under the highest thing there: nothing falls through a roof or under the ground.
  material.vertexNode = select(d.falls.and(head.greaterThanEqual(d.ground)), cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(at, 1)), NOWHERE);
  const fade = smoothstep(0, .08, d.t).mul(smoothstep(.8, 3.5, away)).mul(smoothstep(d.tile.mul(.34), d.tile.mul(.5), distance(d.eye.xz, at.xz)).oneMinus())
    .mul(pow(wide.div(drawn), .6)).mul(mix(.55, 1, fract(d.random.mul(3.7)))).toVarying();
  const across = quad.x.mul(2).toVarying(), up = quad.y.toVarying();
  const line_ = across.mul(across).oneMinus().mul(smoothstep(0, .18, up)).mul(smoothstep(.45, 1, up).oneMinus());
  const flake = smoothstep(.3, 1, length(vec2(across, up.mul(2).sub(1)))).oneMinus();
  material.colorNode = shared(u.uColor);
  material.opacityNode = mix(line_, flake, d.snow).mul(fade).mul(shared(u.uOpacity));
  return ownNodes(material);
}

/** Where a drop lands: a ring that spreads on the surface and a crown thrown up from it, when and where its streak ends. */
export function splashNodes(material) {
  const u = material.uniforms, d = rainDrop(u), quad = positionGeometry;
  const lands = d.top.sub(d.ground).div(d.span), age = d.t.sub(lands).div(d.rate.mul(shared(u.uLife))), aged = clamp(age, 0, 1);
  const flat = d.flat.add(d.lean.mul(d.top.sub(d.ground))).add(d.jitter), foot = vec3(flat.x, d.ground.add(shared(u.uLift)), flat.y), size = mix(.7, 1.3, d.heavy);
  const ring = foot.add(vec3(quad.x, 0, quad.y).mul(mix(.01, .055, sqrt(aged))).mul(size));
  const crown = foot.add(normalize(cross(vec3(0, 1, 0), normalize(d.eye.sub(foot)))).mul(quad.x).mul(mix(.014, .034, aged)).mul(size)).add(vec3(0, quad.y.mul(.05).mul(size), 0));
  const at = select(quad.z.lessThan(.5), ring, crown);
  const shown = d.falls.and(lands.greaterThan(.02)).and(lands.lessThan(1)).and(age.greaterThan(0)).and(age.lessThan(1));
  material.vertexNode = select(shown, cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(at, 1)), NOWHERE);
  const life = select(shown, aged.mul(step(.6, distance(d.eye, at))), 0).toVarying(), q = quad.toVarying(), gone = life.oneMinus(), far = length(q.xy);
  const edge = smoothstep(.6, .84, far).mul(smoothstep(.88, 1, far).oneMinus()).mul(gone).mul(gone).mul(.45);
  // Spray thrown up and falling back, soft all round: at the size it is seen, a drawn line reads as a sign on the ground.
  const rise = sin(life.mul(3.14159)), from = vec2(q.x, q.y.sub(rise.mul(.5)).mul(1.5));
  const cup = exp(dot(from, from).mul(-5)).mul(smoothstep(.75, 1, abs(q.x)).oneMinus()).mul(smoothstep(0, .1, q.y)).mul(gone).mul(.8);
  material.colorNode = shared(u.uColor);
  material.opacityNode = mix(edge, cup, step(.5, q.z)).mul(step(.0001, life)).mul(shared(u.uOpacity));
  return ownNodes(material);
}
