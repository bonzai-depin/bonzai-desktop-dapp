// The engine's shader helpers, drawn by nodes (gpu.js). Each function here
// takes the material a helper in engine.js made, GLSL and all, and hangs on it
// the nodes that draw the same picture from the same uniforms, so a scene that
// calls MAT.liquid, SHADER.hologram or FX.godRayCone can be given to the node
// renderer. Each is named after the helper it is the twin of, and follows that
// helper's GLSL term for term: where the two disagree, the GLSL is right.
//
// What has no twin is listed in GLSL_ONLY_HELPERS in engine.js.

import { Discard, Fn, Loop, abs, atan, cameraFar, cameraNear, cameraPosition, clamp, directionToFaceDirection, dot, exp, float, floor, fract, length, max, min, mix, mod,
  modelWorldMatrix, normalLocal, normalViewGeometry, normalize, output, positionGeometry, positionLocal, positionView, positionWorld, pow, screenDPR, select, sin, smoothstep, step,
  transformNormalToView, uv, varying, vec2, vec3, vec4, viewZToPerspectiveDepth } from 'three/tsl';
import { drawn, noise2, ownNodes, pairHook, shared } from './gpu.js';
import { perPoint } from './pointSprites.js';

// A function the shader keeps as a function: noise called a hundred times over is written once.
const fn = (name, type, inputs, body) => Fn(body).setLayout({ name, type, inputs: Object.entries(inputs).map(([input, kind]) => ({ name: input, type: kind })) });

// ── The engine's noise (GLSL_NOISE in engine.js), to the same constants ─────────

const hash = fn('engineHash', 'float', { p: 'vec3' }, ([p]) => fract(sin(dot(p, vec3(27.16, 57.1, 113.5))).mul(43758.5453)));
const noise = fn('engineNoise', 'float', { p: 'vec3' }, ([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3)), at = (x, y, z) => hash(i.add(vec3(x, y, z)));
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u.x), mix(at(0, 1, 0), at(1, 1, 0), u.x), u.y), mix(mix(at(0, 0, 1), at(1, 0, 1), u.x), mix(at(0, 1, 1), at(1, 1, 1), u.x), u.y), u.z);
});
const fbm = fn('engineFbm', 'float', { p: 'vec3' }, ([from]) => {
  const p = vec3(from).toVar(), sum = float(0).toVar(), weight = float(.5).toVar();
  Loop(5, () => { sum.addAssign(weight.mul(noise(p))); p.mulAssign(2.02); weight.mulAssign(.5); });
  return sum;
});
// One fbm swirls the ground another is read from: flowing patterns, not even turbulence.
const fbmWarped = fn('engineFbmWarped', 'float', { p: 'vec3', t: 'float' }, ([p, t]) => {
  const swirl = vec3(fbm(p.add(vec3(0, 0, t))), fbm(p.add(vec3(5.2, 1.3, t.mul(.7)))), fbm(p.add(vec3(-2.1, 3.4, t.mul(1.1)))));
  return fbm(p.add(swirl.mul(1.2)));
});
const hash2 = fn('engineHash2', 'vec2', { p: 'vec2' }, ([p]) => fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(43758.5453)));
// The squared distance to the nearest of the drifting cell points.
const worley = fn('engineWorley', 'float', { p: 'vec2', t: 'float' }, ([p, t]) => {
  const cell = floor(p), f = fract(p), near = float(1).toVar();
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const g = vec2(i, j), r = g.add(sin(t.add(hash2(cell.add(g)).mul(6.2831))).mul(.5).add(.5)).sub(f);
    near.assign(min(near, dot(r, r)));
  }
  return near;
});
// Light gathered by ripples: bright along the edges of the cells, dark inside them.
const caustic = fn('engineCaustic', 'float', { p: 'vec2', t: 'float' }, ([p, t]) => pow(smoothstep(0, .6, worley(p, t)).oneMinus(), 3));

// Five octaves over a plane, as the waterfall's GLSL has them.
const fbm2 = at => {
  let sum = float(0), p = at, weight = .5;
  for (let i = 0; i < 5; i++) { sum = sum.add(noise2(p).mul(weight)); p = p.mul(2); weight *= .5; }
  return sum;
};

// As these helpers' GLSL has them: the surface normal in view space against the way to the eye in world space.
const eyeWay = () => normalize(cameraPosition.sub(positionWorld));
const facing = () => dot(normalViewGeometry, eyeWay());
const rim = power => pow(clamp(facing(), 0, 1).oneMinus(), power);

// Two materials from one helper keep their own nodes and uniforms: each is given a key of its own (gpu.js).
const own = ownNodes;

// ── Unlit shells and surfaces ────────────────────────────────────────────────

/** MAT.fakeGlow, FX.withGlow: a halo that is brightest where the shell turns away from the eye. */
export function glowNodes(material) {
  const u = material.uniforms, edge = pow(abs(facing()).oneMinus(), shared(u.uPower));
  material.colorNode = vec4(shared(u.uColor).mul(edge).mul(shared(u.uIntensity)), edge);
  return own(material);
}

/** SHADER.fresnel: a rim of colour. */
export function fresnelNodes(material) {
  const u = material.uniforms, edge = rim(shared(u.uPower));
  material.colorNode = vec4(shared(u.uColor).mul(edge), edge.mul(shared(u.uOpacity)));
  return own(material);
}

/** SHADER.hologram: a rim, scanlines across it, a signal travelling up it and a blink. */
export function hologramNodes(material) {
  const u = material.uniforms, t = shared(u.uTime), y = positionWorld.y, edge = rim(shared(u.uFresnelPower));
  const scan = sin(y.mul(shared(u.uFreq))).mul(.5).add(.5), signal = smoothstep(.5, 1, sin(y.sub(t.mul(shared(u.uSignalSpeed))).mul(3)));
  const blink = shared(u.uBlink).mul(step(.95, fract(t.mul(shared(u.uBlinkRate))))).oneMinus();
  const mask = mix(mix(scan, 1, signal.mul(.8)), 1, shared(u.uFresnelOnly));
  material.colorNode = vec4(shared(u.uColor).mul(edge.mul(.8).add(.6).add(signal.mul(.4))), clamp(edge.mul(mask).mul(blink).mul(shared(u.uOpacity)), 0, 1));
  return own(material);
}

/** SHADER.nebula: drifting cloud that dies away from the centre of the mesh. */
export function nebulaNodes(material) {
  const u = material.uniforms, t = shared(u.uTime), at = positionLocal;
  const cloud = fbm(at.mul(2.5).add(vec3(t.mul(.04), t.mul(.05), t.mul(.03))));
  material.colorNode = vec4(mix(shared(u.uOuter), shared(u.uInner), pow(cloud, 1.6)).mul(smoothstep(0, 1.1, length(at)).oneMinus()), 1);
  return own(material);
}

/** SHADER.lava: a crust that churns, splits into glowing cracks and heaves where the hot rock rises. */
export function lavaNodes(material) {
  const u = material.uniforms, run = shared(u.uTime).mul(shared(u.uSpeed)), hot = shared(u.uHot), chroma = shared(u.uChroma);
  // In the vertex: the flow lifts the crust along its normal, and its slope tilts the normal the glow is shaded by.
  const flow = positionGeometry.mul(3).add(vec3(0, run, 0)), slow = run.mul(.8);
  const lift = fbmWarped(flow, slow), dx = fbmWarped(flow.add(vec3(.15, 0, 0)), slow).sub(lift), dz = fbmWarped(flow.add(vec3(0, 0, .15)), slow).sub(lift);
  material.positionNode = positionLocal.add(normalLocal.mul(lift.sub(.5)).mul(shared(u.uDisp)));
  const tilted = transformNormalToView(normalLocal.add(vec3(dx, 0, dz).mul(2.5))).toVarying();
  // In the fragment: two layers of crust, the finer one crawling faster.
  const at = positionLocal, fine = fbmWarped(at.mul(14).add(vec3(run.mul(2.2), 0, 0)), run.mul(1.3)).mul(.35);
  const crust = smoothstep(.3, .9, fbmWarped(at.mul(4).add(vec3(0, run, 0)), run).add(fine));
  // The glow splits by colour at the edges of the cracks.
  const red = smoothstep(.28, .88, fbmWarped(at.mul(4).add(vec3(chroma, 0, 0)), run).add(fine)), blue = smoothstep(.32, .92, fbmWarped(at.mul(4).add(vec3(chroma.negate(), 0, 0)), run).add(fine));
  const glow = mix(shared(u.uCold), hot, crust).add(vec3(red, crust, blue).mul(hot).mul(pow(crust, 3)).mul(shared(u.uEmissive)))
    .add(hot.mul(caustic(at.xz.mul(2.6), run.mul(1.4))).mul(crust.oneMinus()).mul(.9));
  material.colorNode = vec4(glow.mul(max(dot(normalize(tilted), eyeWay()), 0).mul(.25).add(.85)), 1);
  return own(material);
}

/** SHADER.dissolve: the mesh eaten away by noise, with a hot edge where it is going. */
export function dissolveNodes(material) {
  const u = material.uniforms, gone = shared(u.uProgress), grain = fbm(positionLocal.mul(5));
  material.colorNode = Fn(() => {
    Discard(grain.lessThan(gone));
    return vec4(mix(shared(u.uEdge), shared(u.uBase), smoothstep(gone, gone.add(.1), grain)), 1);
  })();
  return own(material);
}

/** SHADER.forcefield: a rim crossed by bands and rings that pulse. */
export function forcefieldNodes(material) {
  const u = material.uniforms, t = shared(u.uTime), freq = shared(u.uFreq), at = positionLocal;
  const bands = sin(at.y.mul(freq).add(t.mul(4))).mul(.5).add(.5), rings = sin(length(at).mul(freq).mul(.6).sub(t.mul(3))).mul(.5).add(.5);
  material.colorNode = vec4(shared(u.uColor), rim(2).mul(mix(bands, rings, .5)).mul(.85));
  return own(material);
}

/** SHADER.starfield: a night sky on the inside of a shell. */
export function starfieldNodes(material) {
  const u = material.uniforms, way = normalize(positionLocal), p = way.add(vec3(shared(u.uTime).mul(.002), 0, 0)).mul(shared(u.uDensity).mul(40));
  const star = smoothstep(0, .06, length(fract(p).sub(.5))).oneMinus().mul(step(.995, hash(floor(p))));
  material.colorNode = vec4(mix(vec3(.02, .02, .08), vec3(.04, .01, .12), way.y.mul(.5).add(.5)).add(star), 1);
  return own(material);
}

// ── Points sized by their shader ─────────────────────────────────────────────
// WebGPU draws a point as one pixel, so these are drawn as a square for each point (pointSprites.js), from the nodes
// hung here: how many pixels across a point is, what is painted on its square, and where it is when the shader moves it.
// `gl_PointSize` counts the pixels of the picture and a square's size those of the page, hence the division; no
// graphics card draws a point wider than a few hundred pixels, and neither does a square.
const pointPixels = size => min(size.div(positionView.z.negate()), 512).div(screenDPR);
// How far a pixel of the square is from its middle: 0 there, a half at the edge.
const fromMiddle = () => uv().sub(.5);

/** CELESTIAL.starfield, galaxy and nebulaCloud: a soft disc with a glint across it for each point, nearer ones larger, each twinkling in its own time. */
export function starPointNodes(points) {
  const material = points.material, u = material.uniforms, geometry = points.geometry;
  const seed = perPoint(geometry.getAttribute('aSeed'), 'float'), tint = perPoint(geometry.getAttribute('aColor'), 'vec3');
  const twinkle = varying(mix(1, sin(shared(u.uTime).mul(2).add(seed.mul(6.2831))).mul(.5).add(.5), shared(u.uTwinkle)));
  material.sizeNode = pointPixels(perPoint(geometry.getAttribute('aSize'), 'float').mul(shared(u.uSize)));
  const p = fromMiddle(), r = length(p), core = smoothstep(0, .5, r).oneMinus();
  const glare = max(0, abs(p.x).mul(24).oneMinus()).add(max(0, abs(p.y).mul(24).oneMinus())).mul(smoothstep(.15, .5, r).oneMinus());
  material.colorNode = vec4(varying(tint).mul(twinkle), core.mul(.8).add(glare.mul(.25)).mul(shared(u.uBrightness)));
  return own(material);
}

/** SHADER.flowParticles: motes carried round a volume by a flow of noise, each fading in and out. */
export function flowParticleNodes(points) {
  const material = points.material, u = material.uniforms, geometry = points.geometry;
  const seed = perPoint(geometry.getAttribute('aSeed'), 'float'), from = perPoint(geometry.getAttribute('position'), 'vec3'), bounds = shared(u.uBounds);
  const t = shared(u.uTime).mul(shared(u.uSpeed)), at = from.mul(.8), turn = seed.mul(6.28);
  // Three readings of the noise, one for each axis: a flow that curls.
  const flow = vec3(fbm(at.add(vec3(0, 0, t))), fbm(at.add(vec3(5.2, 1.3, t))), fbm(at.add(vec3(-2.1, 3.4, t)))).sub(.5);
  const carried = from.add(flow.mul(shared(u.uSwirl)).mul(sin(t.add(turn)).mul(.5).add(.5)));
  // Wrapped round the volume, so no mote ever leaves it.
  const p = mod(carried.add(bounds), bounds.mul(2)).sub(bounds).toVar();
  material.positionNode = p;
  material.sizeNode = pointPixels(shared(u.uSize).mul(length(p).div(length(bounds)).mul(.4).oneMinus()));
  const life = varying(sin(t.mul(1.7).add(turn)).mul(.5).add(.5)), soft = smoothstep(0, .5, length(fromMiddle())).oneMinus();
  material.colorNode = vec4(mix(shared(u.uColor), shared(u.uColor2), varying(seed)), soft.mul(life).mul(.75));
  return own(material);
}

/** SHADER.caustics: light gathered by ripples, split a little by colour. */
export function causticsNodes(material) {
  const u = material.uniforms, t = shared(u.uTime).mul(shared(u.uSpeed)), p = uv().mul(shared(u.uScale)), chroma = shared(u.uChroma), apart = vec2(chroma, chroma.mul(.4));
  const light = vec3(caustic(p.add(apart), t), caustic(p, t.mul(1.05)), caustic(p.sub(apart), t.mul(1.1)))
    .add(vec3(caustic(p.mul(2.1).add(.3), t.mul(1.3)), caustic(p.mul(2.1), t.mul(1.3)), caustic(p.mul(2.1).sub(.3), t.mul(1.3))).mul(.55)).mul(shared(u.uIntensity));
  material.colorNode = vec4(light.mul(mix(vec3(1), shared(u.uColor), .5)), clamp(max(max(light.r, light.g), light.b), 0, 1));
  return own(material);
}

/** SHADER.portal: a swirling disc with a bright rim. */
export function portalNodes(material) {
  const u = material.uniforms, run = shared(u.uTime).mul(shared(u.uSpeed)), one = shared(u.uColor), two = shared(u.uColor2);
  material.colorNode = Fn(() => {
    const p = uv().sub(.5), r = length(p).mul(2);
    Discard(r.greaterThan(1));
    // The disc is wound tighter towards its centre.
    const turn = fract(atan(p.y, p.x).div(6.2831).add(shared(u.uSwirl).mul(r.oneMinus())).add(run.mul(.15)));
    const swirl = fbmWarped(vec3(turn.mul(6), r.mul(4), run), run), glow = pow(r.oneMinus(), 2.2);
    const edge = smoothstep(.92, .98, r).mul(smoothstep(.98, 1.05, r).oneMinus()), bands = sin(r.mul(18).sub(run.mul(6))).mul(.5).add(.5);
    const colour = mix(mix(one.mul(.5), two.mul(.8), bands), mix(one.mul(1.2), two.mul(1.2), swirl), glow).add(two.mul(edge).mul(1.8)).mul(shared(u.uIntensity));
    return vec4(colour, clamp(glow.mul(1.2).add(edge.mul(1.3)), 0, 1));
  })();
  return own(material);
}

/** FX.godRayCone: a shaft of light, bright along its axis and at its source. */
export function shaftNodes(material) {
  const u = material.uniforms, across = abs(uv().x.sub(.5)).mul(2);
  const light = pow(max(across.oneMinus(), 0), 2.5).mul(pow(uv().y.oneMinus(), 1.4)).mul(shared(u.uIntensity));
  material.colorNode = vec4(shared(u.uColor).mul(light), light);
  return own(material);
}

// ── Falling water (FLUID.stream) ─────────────────────────────────────────────

/** The sheet of a waterfall: streaks that fall faster the further they have fallen, foam where it leaves the ledge and where it lands. */
export function waterfallNodes(material) {
  const u = material.uniforms, at = uv(), fallen = at.y.oneMinus();
  const scroll = shared(u.uTime).mul(mix(.4, 2.4, fallen.mul(fallen).mul(shared(u.uAccel))));
  const broad = fbm2(vec2(at.x.mul(6), at.y.mul(4).sub(scroll))), fine = fbm2(vec2(at.x.mul(12).add(3.7), at.y.mul(8).sub(scroll.mul(1.6))));
  // Strands of water, sharpened and then broken up by the noise.
  const strands = pow(sin(at.x.mul(42).add(broad.mul(4))).mul(.5).add(.5), 4);
  const water = max(smoothstep(.35, .85, broad.mul(.55).add(fine.mul(.45))), strands.mul(.55));
  const foam = clamp(max(smoothstep(0, .08, fallen).mul(smoothstep(.08, .2, fallen).oneMinus()).mul(1.5), smoothstep(.82, 1, fallen)), 0, 1);
  // The sheet fades at its sides, rises out of the ledge and gives way to mist where it lands.
  const sides = smoothstep(0, .08, at.x).mul(smoothstep(.92, 1, at.x).oneMinus()), ends = smoothstep(0, .05, fallen).mul(smoothstep(.97, 1, fallen).oneMinus());
  material.colorNode = vec4(mix(shared(u.uColor), shared(u.uFoam), water.mul(.65).add(foam.mul(.9))), sides.mul(water.mul(.55).add(.45).add(foam.mul(.45))).mul(ends));
  return own(material);
}

/** The foam where a waterfall lands: rings running outwards through froth. */
export function foamNodes(material) {
  const u = material.uniforms, t = shared(u.uTime);
  material.colorNode = Fn(() => {
    const p = uv().sub(.5), d = length(p).mul(2);
    Discard(d.greaterThan(1));
    const rings = sin(d.oneMinus().mul(18).sub(t.mul(3))).mul(.5).add(.5), froth = noise2(p.mul(8).add(t.mul(.8))).mul(.6).add(.4);
    return vec4(shared(u.uColor), smoothstep(0, 1, d).oneMinus().mul(rings.mul(.5).add(froth.mul(.5))).mul(.9));
  })();
  return own(material);
}

// ── Liquid (MAT.liquid, SHADER.water, FLUID.surface and everything built on them) ──

/**
 * The engine's liquid: a physical material whose surface heaves with two
 * swells of warped noise, is shaded by the slope of those swells, and has a
 * tint of depth, a coloured fringe at glancing angles, caustic light and foam
 * on its crests laid over the lit result. `u` is the helper's uniforms.
 */
export function liquidNodes(material, u) {
  const t = shared(u.uTime), amp = shared(u.uWaveAmp);
  const height = at => fbmWarped(at, t.mul(.5)).sub(.5).mul(.65).add(fbmWarped(at.mul(2.6).add(vec3(t.mul(1.3), 0, 0)), t.mul(.7)).sub(.5).mul(.35));
  const flow = positionGeometry.mul(shared(u.uWaveFreq)).add(shared(u.uFlow).mul(t).mul(.8));
  const wave = height(flow), dx = height(flow.add(vec3(.15, 0, 0))).sub(wave), dz = height(flow.add(vec3(0, 0, .15))).sub(wave);
  material.positionNode = positionLocal.add(normalLocal.mul(wave).mul(amp));
  // Without this the lighting would see the flat sheet the waves were raised from.
  const tilted = transformNormalToView(normalize(normalLocal.add(vec3(dx.negate(), 0, dz.negate()).mul(amp).mul(18)))).toVarying();
  material.normalNode = directionToFaceDirection(normalize(tilted));
  const crest = wave.toVarying(), slope = vec2(dx, dz).toVarying(), up = modelWorldMatrix.transformDirection(normalLocal).toVarying();
  material.outputNode = Fn(() => {
    const chroma = shared(u.uChroma), deep = clamp(viewZToPerspectiveDepth(positionView.z, cameraNear, cameraFar).mul(1.5), 0, 1);
    // Red bends less than blue, so the glancing edge of water shows a fringe of colour.
    const edge = max(dot(normalize(up.add(vec3(slope.x, 0, slope.y).mul(.4))), eyeWay()), 0).oneMinus();
    const fringe = vec3(pow(edge, chroma.mul(-20).add(3.4)), pow(edge, 3.8), pow(edge, chroma.mul(20).add(4.2)));
    const on = positionWorld.xz.mul(2.4).add(slope.mul(.8)), apart = vec2(chroma.mul(6), 0), run = t.mul(.7);
    const light = vec3(caustic(on.add(apart), run), caustic(on, run), caustic(on.sub(apart), run));
    const foam = smoothstep(shared(u.uFoamThreshold).sub(.1), shared(u.uFoamThreshold), abs(crest).mul(2.5));
    const lit = mix(output.rgb, shared(u.uDeep), deep.mul(.35)).add(fringe.mul(.22)).add(light.mul(shared(u.uCausticStrength)).mul(deep.mul(.6).oneMinus()));
    return vec4(mix(lit, shared(u.uFoam), foam.mul(.85)), clamp(output.a.add(foam.mul(.3)), 0, 1));
  })();
  return own(pairHook(material));
}

// ── Wet ground (SHADER.wetSurface) ───────────────────────────────────────────

const cellHash = fn('engineCellHash', 'float', { p: 'vec2' }, ([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
// Rings spreading from one drop in each cell of a grid, summed over the cell and its eight neighbours.
const ripples = fn('engineRipples', 'float', { at: 'vec2', phase: 'float' }, ([at, phase]) => {
  const cell = floor(at), local = fract(at), sum = float(0).toVar();
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const id = cell.add(vec2(dx, dy)), d = length(local.sub(vec2(dx, dy).add(vec2(cellHash(id), cellHash(id.add(3.7))))));
    sum.addAssign(exp(d.mul(-2.8)).mul(sin(d.mul(31).sub(phase.add(cellHash(id.add(7.1)).mul(6.283))))).mul(.5).add(.5).mul(smoothstep(0, .15, d)).mul(smoothstep(.6, 1, d).oneMinus()));
  }
  return sum.div(9);
});
// Simplex noise over a plane, and four octaves of it, as the gl-noise library the GLSL calls has them (gln_simplex, gln_sfbm).
const wrap289 = p => p.sub(floor(p.div(289)).mul(289)), shuffle = p => wrap289(p.mul(34).add(1).mul(p));
const simplex = fn('engineSimplex', 'float', { v: 'vec2' }, ([v]) => {
  const skew = .366025403784439, unskew = .211324865405187;
  const i = floor(v.add(dot(v, vec2(skew)))).toVar(), x0 = v.sub(i).add(dot(i, vec2(unskew))).toVar();
  const i1 = select(x0.x.greaterThan(x0.y), vec2(1, 0), vec2(0, 1)).toVar(), x1 = x0.add(unskew).sub(i1).toVar(), x2 = x0.sub(.577350269189626).toVar();
  const k = wrap289(i), p = shuffle(shuffle(vec3(0, i1.y, 1).add(k.y)).add(k.x).add(vec3(0, i1.x, 1)));
  const fall = max(vec3(.5).sub(vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2))), 0), fall2 = fall.mul(fall);
  const x = fract(p.mul(.024390243902439)).mul(2).sub(1).toVar(), h = abs(x).sub(.5).toVar(), a0 = x.sub(floor(x.add(.5))).toVar();
  const weight = fall2.mul(fall2).mul(a0.mul(a0).add(h.mul(h)).mul(-.85373472095314).add(1.79284291400159));
  return dot(weight, vec3(a0.x.mul(x0.x).add(h.x.mul(x0.y)), a0.y.mul(x1.x).add(h.y.mul(x1.y)), a0.z.mul(x2.x).add(h.z.mul(x2.y)))).mul(130);
});
const puddleNoise = fn('enginePuddles', 'float', { v: 'vec2' }, ([v]) => {
  const at = v.add(100);
  return simplex(at).add(simplex(at.mul(2)).mul(.5)).add(simplex(at.mul(4)).mul(.25)).add(simplex(at.mul(8)).mul(.125)).div(1.9375);
});

/**
 * SHADER.wetSurface: ground that takes rain. Puddles gather where the noise
 * says the ground is low, darken it, turn it glossy and carry the rings of
 * falling drops; all of it follows `uRainFactor`.
 */
export function wetNodes(material) {
  const u = material.uniforms, at = positionWorld.xz, low = shared(u.uPuddleBias);
  const puddle = smoothstep(low, low.add(.25), puddleNoise(at.mul(shared(u.uPuddleScale)).mul(.1))).mul(shared(u.uRainFactor));
  const on = at.mul(shared(u.uRippleScale)), phase = shared(u.uTime).mul(shared(u.uRippleSpeed)), strength = shared(u.uRippleStr).mul(puddle), nudge = .02;
  const h = ripples(on, phase).mul(strength), hx = ripples(on.add(vec2(nudge, 0)), phase).mul(strength), hz = ripples(on.add(vec2(0, nudge)), phase).mul(strength);
  const base = drawn.color(material);
  material.colorNode = vec4(base.rgb.mul(mix(1, .72, puddle)), base.a);
  material.roughnessNode = mix(1, .08, puddle);
  // The GLSL hands this to the lighting as it stands, and so does this.
  material.normalNode = normalize(mix(vec3(0, 1, 0), normalize(vec3(h.sub(hx), nudge, h.sub(hz)).div(nudge)), puddle));
  return own(pairHook(material));
}
