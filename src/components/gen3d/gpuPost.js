// What is done to a finished frame when nodes draw the viewer: the same
// steps, in the same order, as the GLSL composer the viewer builds for WebGL
// (ambient occlusion, light in the air, bloom, depth of field, drops on the lens, the look of
// being under water, chromatic fringes, lens flare, colour grade, grain and
// vignette, tone mapping, antialiasing), written as nodes. The viewer's own
// setters (setBloom, setAO, setDoF, ...) reach both through the same names.
//
// A step whose value is nothing is not in the graph at all. Which steps are
// wanted is read from their values before each frame, and a graph is put
// together once for each set of steps that comes up.

import * as THREE from 'three';
import { PostProcessing } from 'three/webgpu';
import { Fn, Loop, abs, atan, clamp, convertToTexture, cos, dot, exp, float, floor, fract, getViewPosition, int, length, max, min, mix, normalize, pass, perspectiveDepthToViewZ,
  pow, renderOutput, rtt, screenCoordinate, screenSize, screenUV, select, sin, smoothstep, sqrt, step, texture, time, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { noise3 } from './gpu.js';
import { MAX_GLOWS } from './volumetric.js';
import { WaterLens } from './water.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';

// Screen coordinates as the GLSL effects had them: (0, 0) at the bottom left.
const glUV = /*@__PURE__*/ vec2(screenUV.x, screenUV.y.oneMinus());
// A frame read at such a coordinate.
const read = (frame, at) => frame.sample(vec2(at.x, at.y.oneMinus()));

const hash1 = /*@__PURE__*/ Fn(([p]) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453)));
const hash2 = /*@__PURE__*/ Fn(([p]) => fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(43758.5453)));

const rgbToHsv = /*@__PURE__*/ Fn(([c]) => {
  const p = mix(vec4(c.b, c.g, -1, 2 / 3), vec4(c.g, c.b, 0, -1 / 3), step(c.b, c.g));
  const q = mix(vec4(p.x, p.y, p.w, c.r), vec4(c.r, p.y, p.z, p.x), step(p.x, c.r));
  const d = q.x.sub(min(q.w, q.y));
  return vec3(abs(q.z.add(q.w.sub(q.y).div(d.mul(6).add(1e-10)))), d.div(q.x.add(1e-10)), q.x);
});
const hsvToRgb = /*@__PURE__*/ Fn(([c]) => {
  const p = abs(fract(vec3(c.x).add(vec3(1, 2 / 3, 1 / 3))).mul(6).sub(3));
  return c.z.mul(mix(vec3(1), clamp(p.sub(1), 0, 1), c.y));
});

// Where along its first step a ray of the march starts: an ordered tile of sixteen, which the four taps that lay the
// haze over the frame average away. Any noise that they do not average away shows as streaks in a clear sky.
const DITHER = /*@__PURE__*/ uniformArray([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
const bayer = /*@__PURE__*/ Fn(([p]) => {
  const cell = floor(p).sub(floor(p.div(4)).mul(4));
  return DITHER.element(int(cell.x.add(cell.y.mul(4)))).add(.5).div(16);
});

// The node occlusion darkens open ground and the foot of an object far more than the GLSL one does at the same radius
// and intensity. Measured on the same scenes, this share of the intensity gives the same frame.
const AO_MATCH = .12;
// How far from the camera occlusion is still worked out, in metres.
const AO_REACH = 600;

// The GLSL bloom averages its blurred levels where the node bloom sums five wider ones, so at the same intensity
// the node one throws far more light, and further. Measured on polished metal under studio lights, this share of the
// intensity lights the surroundings alike. The spread is told differently too: the GLSL one gives each wider level
// `radius` times the weight of the one before, the node one tilts five fixed weights, and below zero that tilt
// favours the tight levels as a small GLSL radius does.
const BLOOM_MATCH = .12;
const spreadOf = radius => (radius < .7 ? Math.max(-.25, radius - .65) : .05 + (Math.min(1, radius) - .7) / .3 * .95);
// How each quality of occlusion is sampled: rays, and the share of the frame's resolution it is worked out at.
const AO_QUALITY = { Performance: [8, .5], Low: [8, .5], Medium: [12, .5], High: [16, .5], Ultra: [16, 1] };

/**
 * The frame of `scene` seen by `camera`, finished by nodes on `renderer`
 * (a WebGPURenderer that has been initialised). Returns the pipeline:
 * render() draws a frame to the renderer's current target, and `passes`
 * holds what the viewer knows as its composer's passes (`bloom.intensity`,
 * `grain.uniforms.get('uStrength').value`, `ao.configuration.aoRadius`,
 * ...), so one set of setters moves both renderers.
 */
export function createGpuPost({ renderer, scene, camera }) {
  const post = new PostProcessing(renderer);
  // Tone mapping and the output colour space are a step of the graph, so antialiasing comes after them.
  post.outputColorTransform = false;

  const scenePass = pass(scene, camera);
  const lit = scenePass.getTextureNode('output'), depth = scenePass.getTextureNode('depth');

  // Occlusion reads the lie of a surface from depth, as the GLSL one does. A second target of normals would be
  // overwritten by every see-through shell drawn over a surface (only the first target is blended), and the shell
  // would be darkened as if it were solid.
  const occlusion = ao(depth, null, camera);
  occlusion.resolutionScale = .5;
  const u = {
    ao: uniform(1.35), aoColor: uniform(new THREE.Color(0x000000)),
    grain: uniform(0), vignette: uniform(0),
    chroma: uniform(0), chromaFalloff: uniform(2.2),
    hue: uniform(0), saturation: uniform(1), contrast: uniform(1), lift: uniform(new THREE.Color(0x000000)), gain: uniform(new THREE.Color(0xffffff)),
    flare: uniform(0), flareSun: uniform(new THREE.Vector2(-10, -10)), flareSeen: uniform(1), flareTint: uniform(new THREE.Color(0xffd8a8)), flareStreak: uniform(1),
    wet: uniform(0), wetColor: uniform(new THREE.Color(0x0a3c5a)), wetDistort: uniform(.004), wetRays: uniform(.35),
    drops: uniform(0), dropSpeed: uniform(.6), dropSize: uniform(.07),
    focus: uniform(5), focal: uniform(2), bokeh: uniform(0),
  };
  let glow = null;

  // Light in the air of a level (volumetric.js, as nodes). The view ray is marched at half resolution through a haze
  // that lies under a ceiling; every step asks the sun's shadow map whether the sun reaches it. Lamps add a halo in closed form.
  const air = { enabled: false, sun: null, glows: [], viewCamera: camera, density: .012, floor: 0, ceiling: 12, ceilingFade: 4, reach: 60, sunStrength: 1 };
  const spots = () => Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3());
  const h = { density: uniform(0), floor: uniform(0), top: uniform(12), fade: uniform(4), reach: uniform(60), sunWay: uniform(new THREE.Vector3(0, -1, 0)), sunColor: uniform(new THREE.Color(0)),
    shadowMatrix: uniform(new THREE.Matrix4()), unproject: uniform(camera.projectionMatrixInverse), toWorld: uniform(camera.matrixWorld), eye: uniform(new THREE.Vector3()),
    near: uniform(camera.near), far: uniform(camera.far), texel: uniform(new THREE.Vector2(1, 1)), glowAt: uniformArray(spots()), glowColor: uniformArray(spots()), glowAim: uniformArray(Array.from({ length: MAX_GLOWS }, () => new THREE.Vector4(0, -1, 0, -2))), glowSpan: uniformArray(Array.from({ length: MAX_GLOWS }, () => new THREE.Vector2())) };
  const size = new THREE.Vector2();
  let haze = null, hazeShadow = null;
  // The sun's shadow map once the renderer has made one; without it there is nothing to cut shafts with.
  const sunShadow = () => (air.sun?.castShadow && air.sun.intensity > 0 && air.sunStrength > 0 && air.sun.shadow?.map?.depthTexture?.compareFunction != null ? air.sun.shadow.map.depthTexture : null);
  // The stretch of a ray inside a cone, x > y where it misses: see inCone in volumetric.js, which this repeats line for line.
  const inCone = (q, way, axis, c) => {
    const dv = dot(way, axis), qv = dot(q, axis), c2 = c.mul(c), a0 = dv.mul(dv).sub(c2), a = select(abs(a0).lessThan(1e-5), select(a0.lessThan(0), float(-1e-5), float(1e-5)), a0);
    const b = dv.mul(qv).sub(c2.mul(dot(way, q))), k = qv.mul(qv).sub(c2.mul(dot(q, q))), disc = b.mul(b).sub(a.mul(k)), root = sqrt(max(disc, 0));
    const t0 = b.negate().sub(root).div(a), t1 = b.negate().add(root).div(a), first = min(t0, t1), last = max(t0, t1), miss = vec2(1, 0), cross = qv.negate().div(dv);
    const steep = select(disc.lessThan(0), select(dv.greaterThan(0), vec2(cross, 1e6), vec2(-1e6, cross)), select(dv.greaterThan(0), vec2(last, 1e6), vec2(-1e6, first)));
    const shallow = select(disc.lessThan(0), miss, select(qv.add(first.add(last).mul(.5).mul(dv)).greaterThan(0), vec2(first, last), miss));
    return select(a.greaterThan(0), steep, shallow);
  };
  const marched = shadow => Fn(() => {
    const at = uv(), seen = getViewPosition(at, depth.sample(at).r, h.unproject), ray = h.toWorld.mul(vec4(seen, 1)).xyz.sub(h.eye);
    const far = length(ray), way = ray.div(max(far, 1e-4));
    // A camera above the haze starts counting where its ray comes down into it.
    const start = select(h.eye.y.greaterThan(h.top).and(way.y.lessThan(-1e-4)), h.eye.y.sub(h.top).div(way.y.negate()), float(0));
    const span = clamp(far.sub(start), 0, h.reach), stride = span.div(16), jitter = bayer(screenCoordinate.xy);
    const scatter = vec3(0).toVar(), through = float(1).toVar();
    if (shadow) {
      // Forward scattering: shafts brighten when looking towards the sun.
      const cosine = dot(way, h.sunWay.negate()), g = .52, phase = float(1 - g * g).div(pow(float(1 + g * g).sub(cosine.mul(2 * g)), 1.5).mul(4 * Math.PI));
      const drift = vec3(time.mul(.035), time.mul(-.012), time.mul(.02)), flipped = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
      Loop(16, ({ i }) => {
        const p = h.eye.add(way.mul(start.add(float(i).add(jitter).mul(stride)))), cast = h.shadowMatrix.mul(vec4(p, 1)), c = cast.xyz.div(cast.w);
        const inside = c.x.greaterThan(0).and(c.x.lessThan(1)).and(c.y.greaterThan(0)).and(c.y.lessThan(1)).and(c.z.lessThan(1));
        const lit = select(inside, texture(shadow, vec2(c.x, c.y.oneMinus())).compare((flipped ? c.z.mul(2).sub(1) : c.z).sub(.0006)), float(1));
        // The haze belongs to the level: it thickens towards the ground and nothing scatters above its ceiling.
        const local = h.density.mul(noise3(p.mul(.4).add(drift)).mul(.9).add(.55)).mul(smoothstep(h.floor, h.floor.add(2.4), p.y).oneMinus().mul(.5).add(1)).mul(smoothstep(h.top.sub(h.fade), h.top, p.y).oneMinus());
        scatter.addAssign(h.sunColor.mul(through).mul(phase).mul(lit).mul(local).mul(stride));
        through.mulAssign(exp(local.mul(stride).mul(-.6)));
      });
    }
    // Closed-form in-scatter from point emitters along the ray.
    const end = min(far, start.add(h.reach));
    Loop(MAX_GLOWS, ({ i }) => {
      const q = h.eye.sub(h.glowAt.element(i)), b = dot(way, q), out = dot(q, q).sub(b.mul(b)), off = sqrt(max(out, .0025)), aim = h.glowAim.element(i);
      const round = atan(end.add(b).div(off)).sub(atan(b.div(off))).div(off);
      // A lamp that points is seen as its beam, as far as it goes before it lands: the same integral over the stretch of
      // the ray inside its cone (volumetric.js, inCone). Three cones, one inside the other, give it a soft edge.
      const within = sqrt(max(h.glowSpan.element(i).x.mul(h.glowSpan.element(i).x).sub(out), 0)), lo = max(float(0), b.negate().sub(within)), hi = min(end, b.negate().add(within));
      const beam = float(0).toVar();
      for (let j = 0; j < 3; j++) {
        const inside = inCone(q, way, aim.xyz, mix(aim.w, 1, j * .3)).toVar();
        beam.addAssign(max(atan(min(hi, inside.y).add(b).div(off)).sub(atan(max(lo, inside.x).add(b).div(off))), 0).div(off.mul(3)));
      }
      scatter.addAssign(h.glowColor.element(i).mul(select(aim.w.greaterThan(-1.5), beam, round)).mul(h.density));
    });
    return vec4(scatter, through);
  })();
  const aired = frame => Fn(() => {
    const at = screenUV, deep = d => perspectiveDepthToViewZ(d, h.near, h.far).negate(), centre = deep(depth.sample(at).r);
    const sum = vec4(0).toVar(), total = float(0).toVar();
    // Four taps cover the dither; depth weights stop haze bleeding over foreground edges.
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tap = at.add(vec2(x, y).mul(h.texel)), weight = float(1).div(abs(deep(depth.sample(tap).r).sub(centre)).div(max(centre, .1)).mul(12).add(.02));
      sum.addAssign(haze.sample(tap).mul(weight)); total.addAssign(weight);
    }
    const volume = sum.div(total);
    return vec4(frame.rgb.mul(volume.a).add(volume.rgb), frame.a);
  })();

  const shaded = frame => {
    // Far off, depth is too coarse to read the lie of a surface from, and the sky dome's facets showed as streaks of
    // shade. Nothing a few metres wide is seen that far away, so occlusion fades out before it.
    const near = smoothstep(AO_REACH * .5, AO_REACH, scenePass.getViewZNode().negate()).oneMinus();
    const light = mix(1, pow(denoise(occlusion.getTextureNode(), depth, null, camera).r, u.ao.mul(AO_MATCH)), near);
    return vec4(mix(u.aoColor, frame.rgb, light), frame.a);
  };
  const dropped = input => Fn(() => {
    const frame = convertToTexture(input), cell = glUV.mul(vec2(8, 5)), id = floor(cell), local = fract(cell).sub(.5), rnd = hash2(id);
    const fall = fract(time.mul(u.dropSpeed).mul(rnd.x.mul(.8).add(.6)).add(rnd.y)), centre = vec2(rnd.x.sub(.5).mul(.6), float(.5).sub(fall));
    const r = u.dropSize.mul(rnd.x.mul(.8).add(.6)), tear = length(local.sub(centre).mul(vec2(1, .6)));
    const mask = smoothstep(r, r.mul(.6), tear).mul(smoothstep(0, .1, fall)).mul(smoothstep(1, .8, fall)), bend = local.sub(centre).mul(mask).mul(.35);
    const at = glUV.add(bend.mul(.08).mul(u.drops));
    const through = vec3(read(frame, at.add(bend.mul(.006))).r, read(frame, at).g, read(frame, at.sub(bend.mul(.006))).b);
    const shine = smoothstep(.5, 1, mask).mul(pow(max(float(1).sub(length(bend).mul(4)), 0), 4)).mul(.4);
    return vec4(mix(read(frame, glUV).rgb, through.add(shine), clamp(mask.mul(u.drops).mul(2), 0, 1)), 1);
  })();
  const submerged = input => Fn(() => {
    const frame = convertToTexture(input);
    const at = glUV.add(vec2(sin(glUV.y.mul(40).add(time.mul(1.6))), sin(glUV.x.mul(30).add(time.mul(1.2)))).mul(u.wetDistort));
    const seen = read(frame, at), tinted = mix(seen.rgb, u.wetColor, u.wet.mul(.6)).mul(mix(1, .65, u.wet));
    const rays = sin(glUV.x.mul(40).add(sin(glUV.y.mul(3).add(time.mul(.4))).mul(2))).mul(.5).add(.5).mul(smoothstep(0, 1, glUV.y.oneMinus()));
    return vec4(mix(read(frame, glUV).rgb, tinted.add(vec3(.7, .9, 1).mul(rays).mul(u.wetRays).mul(u.wet)), step(.001, u.wet)), seen.a);
  })();
  const fringed = input => Fn(() => {
    const frame = convertToTexture(input), d = glUV.sub(.5), r = pow(length(d).mul(2), u.chromaFalloff).mul(u.chroma).mul(.04), way = normalize(d.add(1e-6));
    const middle = read(frame, glUV);
    return vec4(read(frame, glUV.sub(way.mul(r))).r, middle.g, read(frame, glUV.add(way.mul(r))).b, middle.a);
  })();
  const ghost = (scale, falloff, tint) => {
    const d = length(glUV.sub(vec2(.5).add(u.flareSun.sub(.5).mul(scale))));
    return vec3(...tint).mul(pow(max(float(1).sub(d.mul(falloff)), 0), 3.5));
  };
  const flared = frame => Fn(() => {
    const flare = ghost(.5, 22, [1, .86, .55]).add(ghost(.2, 35, [.55, .8, 1])).add(ghost(-.1, 28, [1, .55, .3])).add(ghost(-.3, 32, [.5, 1, .7])).add(ghost(-.5, 25, [.9, .5, .9])).add(ghost(-.8, 40, [.7, .7, 1])).toVar();
    const away = glUV.sub(u.flareSun);
    flare.addAssign(u.flareTint.mul(pow(max(float(1).sub(length(away).mul(3.2)), 0), 5)).mul(1.4));
    const streak = vec2(away.x.mul(.12), away.y.mul(18));
    flare.addAssign(u.flareTint.mul(exp(dot(streak, streak).negate())).mul(u.flareStreak).mul(1.2));
    const spoke = away.mul(vec2(screenSize.x.div(screenSize.y), 1)), bursts = pow(cos(atan(spoke.y, spoke.x).mul(8).add(time.mul(.3))).mul(.5).add(.5), 20);
    flare.addAssign(u.flareTint.mul(bursts).mul(exp(length(spoke).mul(-4))).mul(.8));
    return vec4(frame.rgb.add(flare.mul(u.flare).mul(u.flareSeen)), frame.a);
  })();
  const graded = frame => Fn(() => {
    const hsv = rgbToHsv(frame.rgb.max(0));
    const rgb = hsvToRgb(vec3(fract(hsv.x.add(u.hue.div(6.2831))), hsv.y.mul(u.saturation), hsv.z));
    return vec4(rgb.sub(.5).mul(u.contrast).add(.5).mul(u.gain).add(u.lift), frame.a);
  })();
  const grained = frame => Fn(() => {
    const speck = hash1(glUV.mul(vec2(1920, 1080)).add(time.mul(60))), v = glUV.sub(.5);
    return vec4(frame.rgb.add(speck.sub(.5).mul(u.grain)).mul(clamp(float(1).sub(dot(v, v).mul(u.vignette).mul(2.2)), 0, 1)), frame.a);
  })();

  // A graph for each set of steps that has been asked for, so coming back to one does not compile it again.
  const graphs = new Map();
  let built = null, aoEnabled = true, antialiased = true, focusOn = null;
  // Water draws itself in the scene; what is left for the frame is the water in front of a lens that is under it.
  const lens = new WaterLens(scene, camera);
  const neutral = () => u.hue.value === 0 && u.saturation.value === 1 && u.contrast.value === 1 && u.lift.value.getHex() === 0 && u.gain.value.getHex() === 0xffffff;
  // Which steps the values ask for now. A step at nothing is left out of the graph.
  const steps = () => ({ lens: lens.submerged, ao: aoEnabled && u.ao.value > 1e-3, air: air.enabled && air.density > 0 ? (sunShadow() ? 'sun' : 'lamps') : false, bloom: !!glow && glow.strength.value > 1e-5, dof: u.bokeh.value > .01, drops: u.drops.value > .001, wet: u.wet.value >= .001,
    chroma: u.chroma.value >= .001, flare: u.flare.value >= .001, grade: !neutral(), grain: u.grain.value > 1e-4 || u.vignette.value > 1e-4, smaa: antialiased });
  function build(on) {
    let frame = lit;
    if (on.lens) frame = lens.through(frame, depth);
    if (on.ao) frame = shaded(frame);
    if (on.air) {
      // Marched at half the frame's size. Made again when the sun's shadow map comes or goes.
      const shadow = on.air === 'sun' ? sunShadow() : null;
      if (!haze || hazeShadow !== shadow) { haze?.renderTarget.dispose(); haze = rtt(marched(shadow), 2, 2); hazeShadow = shadow; }
      frame = aired(frame);
    }
    // Laid over as a screen, as the GLSL bloom is: light is added, less where the frame is already bright.
    if (on.bloom) frame = vec4(frame.rgb.add(glow.rgb).sub(min(frame.rgb.mul(glow.rgb), 1)), frame.a);
    if (on.dof) frame = dof(frame, scenePass.getViewZNode(), u.focus, u.focal, u.bokeh);
    if (on.drops) frame = dropped(frame);
    if (on.wet) frame = submerged(frame);
    if (on.chroma) frame = fringed(frame);
    if (on.flare) frame = flared(frame);
    if (on.grade) frame = graded(frame);
    if (on.grain) frame = grained(frame);
    frame = renderOutput(frame);
    return on.smaa ? smaa(frame) : frame;
  }
  // Bloom is taken from the frame as it is lit, before anything is laid over it.
  let glowing = .8, spread = .7;
  glow = bloom(lit, glowing * BLOOM_MATCH, spreadOf(spread), .85);
  glow.smoothWidth.value = .2;

  // The passes of the GLSL composer, as the viewer knows them: the same names and the same values, moving these nodes.
  const held = map => ({ uniforms: new Map(Object.entries(map)) });
  const eye = new THREE.Vector3(), ahead = new THREE.Vector3();
  const passes = {
    grain: held({ uStrength: u.grain, uVignette: u.vignette }),
    chroma: held({ uStrength: u.chroma, uFalloff: u.chromaFalloff }),
    grade: held({ uHueShift: u.hue, uSaturation: u.saturation, uContrast: u.contrast, uLift: u.lift, uGain: u.gain }),
    flare: held({ uSunScreen: u.flareSun, uOcclusion: u.flareSeen, uStrength: u.flare, uTint: u.flareTint, uAnamorphic: u.flareStreak }),
    underwater: held({ uActive: u.wet, uColor: u.wetColor, uDistort: u.wetDistort, uRays: u.wetRays }),
    droplet: held({ uDensity: u.drops, uSpeed: u.dropSpeed, uSize: u.dropSize }),
    bloom: {
      get intensity() { return glowing; }, set intensity(value) { glowing = value; glow.strength.value = value * BLOOM_MATCH; },
      luminanceMaterial: { get threshold() { return glow.threshold.value; }, set threshold(value) { glow.threshold.value = value; },
        get smoothing() { return glow.smoothWidth.value; }, set smoothing(value) { glow.smoothWidth.value = Math.max(.001, value); } },
      mipmapBlurPass: { get radius() { return spread; }, set radius(value) { spread = value; glow.radius.value = spreadOf(value); } },
    },
    dof: {
      get bokehScale() { return u.bokeh.value; }, set bokehScale(value) { u.bokeh.value = value; },
      // What is held in focus: an object in the world, as the GLSL effect takes it.
      get target() { return focusOn; }, set target(object) { focusOn = object; },
    },
    ao: {
      configuration: {
        get aoRadius() { return occlusion.radius.value; }, set aoRadius(value) { occlusion.radius.value = value; },
        get intensity() { return u.ao.value; }, set intensity(value) { u.ao.value = value; },
        get distanceFalloff() { return occlusion.distanceFallOff.value; }, set distanceFalloff(value) { occlusion.distanceFallOff.value = Math.min(1, Math.max(.05, value * 1.5)); },
        get color() { return u.aoColor.value; }, set color(value) { u.aoColor.value.set(value); },
      },
      get enabled() { return aoEnabled; }, set enabled(value) { aoEnabled = !!value; },
      setQualityMode(quality) { if (AO_QUALITY[quality]) [occlusion.samples.value, occlusion.resolutionScale] = AO_QUALITY[quality]; },
    },
    volumetric: air,
    water: lens,
    // The last step before antialiasing, as on the composer: the renderer's own curve and exposure.
    toneMapping: { get mode() { return renderer.toneMapping; }, get exposure() { return renderer.toneMappingExposure; } },
  };

  return {
    post, scenePass, uniforms: u, passes,
    /** The steps in the graph that was last drawn. */
    get steps() { return built ? JSON.parse(built) : steps(); },
    render() {
      if (focusOn?.isObject3D && u.bokeh.value > .01) {
        const distance = focusOn.getWorldPosition(ahead).sub(camera.getWorldPosition(eye)).dot(camera.getWorldDirection(new THREE.Vector3()));
        u.focus.value = Math.max(camera.near, distance); u.focal.value = Math.max(.4, u.focus.value * .45);
      }
      lens.update();
      const on = steps();
      if (on.air) {
        const sun = air.sun, shadow = on.air === 'sun' ? sun.shadow : null;
        // The march is built around the shadow map it reads: when that is another texture, or none, it is built again.
        if (haze && hazeShadow !== (shadow ? sunShadow() : null)) { for (const key of [...graphs.keys()]) if (JSON.parse(key).air) graphs.delete(key); built = null; }
        if (shadow) {
          h.shadowMatrix.value.copy(shadow.matrix);
          h.sunWay.value.copy(sun.target.position).sub(sun.position).normalize();
          h.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity * air.sunStrength);
        }
        h.eye.value.setFromMatrixPosition(camera.matrixWorld); h.near.value = camera.near; h.far.value = camera.far;
        h.density.value = air.density; h.floor.value = air.floor; h.top.value = air.ceiling; h.fade.value = air.ceilingFade; h.reach.value = air.reach;
        for (let i = 0; i < MAX_GLOWS; i++) {
          const lamp = air.glows[i];
          if (lamp) { h.glowAt.array[i].copy(lamp.position); h.glowColor.array[i].set(lamp.color.r, lamp.color.g, lamp.color.b); } else h.glowColor.array[i].set(0, 0, 0);
          if (lamp?.aim) { h.glowAim.array[i].set(lamp.aim.x, lamp.aim.y, lamp.aim.z, lamp.cosine); h.glowSpan.array[i].x = lamp.span; } else h.glowAim.array[i].w = -2;
        }
      }
      const key = JSON.stringify(on);
      if (key !== built) {
        if (!graphs.has(key)) graphs.set(key, build(on));
        post.outputNode = graphs.get(key); post.needsUpdate = true; built = key;
      }
      if (on.air && haze) {
        renderer.getDrawingBufferSize(size);
        const wide = Math.max(1, Math.floor(size.x / 2)), high = Math.max(1, Math.floor(size.y / 2));
        if (haze.renderTarget.width !== wide || haze.renderTarget.height !== high) haze.setSize(wide, high);
        h.texel.value.set(1 / wide, 1 / high);
      }
      post.render();
    },
    setAntialiasing(enabled) { antialiased = !!enabled; },
    dispose() { post.dispose?.(); haze?.renderTarget.dispose(); graphs.clear(); },
  };
}
