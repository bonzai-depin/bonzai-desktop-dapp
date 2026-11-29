// Water for the node renderer (gpu.js). The GLSL in water.js is drawn in a
// pass of its own, over the finished frame; the node renderer has no such
// pass, so here a surface draws itself in the scene: it is sorted with what
// is see-through, after everything solid, and reads the frame and its depth
// as they stand at that moment. What it makes of them is the GLSL's, term
// for term, from the same uniforms.
//
// Three things are written here: the surface, falling water, and the water
// in front of the lens of a camera that has gone under.

import { PhysicalLightingModel } from 'three/webgpu';
import { Fn, If, Loop, abs, attribute, cameraPosition, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, clamp, cos, cross, dFdx, dFdy, diffuseColor, dot, exp, float, floor,
  fract, fwidth, getViewPosition, length, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, normalView, normalWorldGeometry, normalize, positionGeometry, positionView, positionWorld, pow,
  reflect, saturate, screenUV, select, sin, smoothstep, sqrt, step, uniform, vec2, vec3, vec4, viewportDepthTexture, viewportTexture } from 'three/tsl';
import { drawn, noise2, ownNodes, shared } from './gpu.js';

// ── The patterns of water.js (`PATTERN`), to the same constants ──────────────

const hash = /*@__PURE__*/ Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453))).setLayout({ name: 'waterHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

// Value noise with its slope: x is the height, yz how it changes.
const noise = /*@__PURE__*/ Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)), du = f.mul(f).mul(30).mul(f.mul(f.sub(2)).add(1));
  const a = hash(i), b = hash(i.add(vec2(1, 0))), c = hash(i.add(vec2(0, 1))), d = hash(i.add(vec2(1, 1))), k = a.sub(b).sub(c).add(d);
  return vec3(a.add(b.sub(a).mul(u.x)).add(c.sub(a).mul(u.y)).add(k.mul(u.x).mul(u.y)), du.mul(vec2(b.sub(a), c.sub(a)).add(u.yx.mul(k))));
}).setLayout({ name: 'waterNoise', type: 'vec3', inputs: [{ name: 'p', type: 'vec2' }] });

// Distance between the nearest two points of a drifting scatter: small along the lines where light gathers.
const cells = /*@__PURE__*/ Fn(([p, t]) => {
  const cell = floor(p), f = fract(p), near = float(8).toVar(), next = float(8).toVar();
  Loop(3, 3, ({ i, j }) => {
    const g = vec2(float(j), float(i)).sub(1), o = sin(t.add(vec2(hash(cell.add(g)), hash(cell.add(g).add(17.3))).mul(6.2831853))).mul(.42).add(.5);
    const d = length(g.add(o).sub(f)).toVar();
    If(d.lessThan(near), () => { next.assign(near); near.assign(d); }).ElseIf(d.lessThan(next), () => { next.assign(d); });
  });
  return next.sub(near);
}).setLayout({ name: 'waterCells', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 't', type: 'float' }] });

const caustic = /*@__PURE__*/ Fn(([p, t]) => {
  const q = p.add(vec2(sin(p.y.mul(1.3).add(t.mul(.6))), cos(p.x.mul(1.1).sub(t.mul(.5)))).mul(.35));
  const fine = smoothstep(0, .3, cells(q, t.mul(.9))).oneMinus().toVar(), broad = smoothstep(0, .42, cells(q.mul(.63).add(3.1), t.mul(.7).add(2))).oneMinus().toVar();
  // Light gathers where two sets of ripples focus together, which breaks the net into drifting streaks of uneven strength.
  return fine.mul(broad).mul(1.5).add(fine.mul(fine).mul(.22)).add(broad.mul(broad).mul(.3)).mul(noise(p.mul(.23).add(t.mul(.05))).x.add(.5));
}).setLayout({ name: 'waterCaustic', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 't', type: 'float' }] });

// One copy of the frame for every surface in it, taken when the first of them is drawn.
let seen = null;
const frame = () => (seen ??= viewportTexture());

// Two sheets alike in their settings would share what the node renderer built for the first, and be drawn with its
// uniforms: each is given a key of its own (gpu.js).
const apart = ownNodes;

// The lighting of a physical surface, with what water makes of it put in place of the plain sum.
class WaterLighting extends PhysicalLightingModel {
  constructor(surface, ...parts) { super(...parts); this.surface = surface; }
  finish(builder) {
    super.finish(builder);
    const { outgoingLight, reflectedLight } = builder.context;
    outgoingLight.assign(this.surface(reflectedLight));
  }
}

/**
 * The nodes of a water surface. `uniforms` is what its GLSL reads; `live`
 * gives what the GLSL pass works out each frame and nodes have to ask for
 * themselves: `unit(object)` the metres of the world to one of the water,
 * `sky(scene)` how much brighter the sky is than the scene shows it, and
 * `glow(scene, into)` the colour the water glows with under this scene's sun.
 */
export function surfaceNodes(material, uniforms, live) {
  const u = name => shared(uniforms[name]);
  const waves = u('uWaterWaves'), heave = u('uWaterHeave'), look = u('uWaterLook'), foam = u('uWaterFoam'), flow = u('uWaterFlow'), absorb = u('uWaterAbsorb'), tint = u('uWaterTint');
  const bed = u('uWaterBed'), shapes = u('uWaterShapes'), turns = u('uWaterTurns'), churn = u('uWaterChurn'), landed = u('uWaterChurnLine'), veiled = u('uWaterVeiled');
  // The water's own clock, which the frame moves (WaterLens): both renderers show the same wave at the same moment.
  const time = u('uWaterTime');
  const unit = uniform(1).onObjectUpdate(({ object }) => live.unit(object));
  const sky = uniform(1).onRenderUpdate(({ scene }) => live.sky(scene));
  const glow = uniform(uniforms.uWaterGlow.value.clone()).onRenderUpdate(({ scene }, self) => { live.glow(scene, self.value); });
  // 1 where the sheet must lie still: at the rim of an open sea, so the far water joins it without a step. Absent, it reads 0.
  const still = Fn(({ geometry }) => (geometry.hasAttribute('waterStill') ? attribute('waterStill', 'float') : float(0)))();

  // On the still surface, in the water's own metres; and where on the sheet, along the two directions it lies in.
  const at = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.div(unit).toVarying('vWaterAt');
  const on = vec2(dot(positionGeometry, u('uWaterAcross')), dot(positionGeometry, u('uWaterAlong'))).toVarying('vWaterOn');
  const phase = wave => { const k = float(6.2831853).div(wave.w); return k.mul(dot(wave.xy, at.xz).sub(sqrt(float(9.81).div(k)).mul(time))); };

  // The sheet heaves: each wave moves a vertex round a circle, in the world, wherever the sheet is cut finely enough to carry it.
  let moved = vec3(0);
  for (let i = 0; i < 4; i++) {
    const wave = waves.element(i), f = phase(wave), a = wave.z.mul(wave.w).div(6.2831853);
    moved = moved.add(vec3(wave.x.mul(a).mul(cos(f)), a.mul(sin(f)), wave.y.mul(a).mul(cos(f))).mul([heave.x, heave.y, heave.z, heave.w][i]));
  }
  material.positionNode = drawn.position(material).add(modelWorldMatrixInverse.mul(vec4(moved.mul(unit).mul(still.oneMinus()), 0)).xyz);

  // The way the sheet faces: straight up, but for a stream that comes down a slope.
  const lie = select(flow.w.greaterThan(.5), select(normalWorldGeometry.y.lessThan(0), normalWorldGeometry.negate(), normalWorldGeometry), vec3(0, 1, 0));
  // Seen from above or from below is a matter of where the eye is, not of which way a triangle was wound.
  const eye = cameraPosition.sub(positionWorld), top = dot(eye, lie).greaterThan(0);

  // The surface normal: waves first, then ripples. Both thin out before they are smaller than a pixel,
  // so a sea seen to the horizon settles into a sheen instead of breaking into stripes.
  const foot = length(fwidth(at.xz));
  let across = vec3(1, 0, 0), along = vec3(0, 0, 1), rise = float(0), steep = float(0), lost = float(0);
  for (let i = 0; i < 4; i++) {
    const wave = waves.element(i), fine = foot.div(wave.w), shown = smoothstep(.12, .4, fine).oneMinus();
    lost = lost.add(shown.oneMinus().mul(wave.z));
    // Open water runs in groups, not in ranks: seen from far enough to show the pattern, each train swells and dies away in patches.
    const group = mix(1, noise(at.xz.div(wave.w.mul(6)).add(i * 13.7).add(time.mul(.02))).x.mul(1.4).add(.3), smoothstep(.008, .05, fine));
    const f = phase(wave), s = wave.z.mul(sin(f)).mul(shown).mul(group), c = wave.z.mul(cos(f)).mul(shown).mul(group);
    across = across.add(vec3(wave.x.mul(wave.x).mul(s).negate(), wave.x.mul(c), wave.x.mul(wave.y).mul(s).negate()));
    along = along.add(vec3(wave.x.mul(wave.y).mul(s).negate(), wave.y.mul(c), wave.y.mul(wave.y).mul(s).negate()));
    rise = rise.add(s); steep = steep.add(wave.z);
  }
  const crest = select(steep.greaterThan(0), rise.div(max(steep, 1e-6)), 0);
  // A stream carries its ripples with it.
  const run = at.xz.sub(flow.xy.mul(time)), pixel = foot.mul(look.x);
  let slope = vec2(0), kept = float(0);
  for (let i = 0, scale = 1; i < 4; i++, scale *= 2.03) {
    const keep = smoothstep(.2, .6, pixel.mul(scale)).oneMinus();
    slope = slope.add(noise(run.mul(look.x).mul(scale).add(vec2(Math.cos(i * 2.4 + .5), Math.sin(i * 2.4 + .5)).mul(time).mul(.35 + .2 * i)).add(i * 19.7)).yz.mul(keep));
    kept = kept.add(keep);
  }
  const rippled = normalize(normalize(cross(along, across)).sub(vec3(slope.x, 0, slope.y).mul(look.y)).add(lie).sub(vec3(0, 1, 0)));
  // The back of a wave seen at a glance would mirror what is under the horizon, which is the ground of the sky's picture and
  // not the sea. It mirrors the horizon instead: the facet is turned just far enough to do so.
  const towards = normalize(eye), back = reflect(towards.negate(), rippled);
  const up = select(top.and(back.y.lessThan(.04)), normalize(towards.add(normalize(vec3(back.x, .04, back.z)))), rippled);
  material.normalNode = Fn(() => { const facing = normalize(cameraViewMatrix.mul(vec4(up, 0)).xyz); return select(top, facing, facing.negate()); })();
  // Ripples too small to draw still scatter the sun: the glint widens instead of flickering.
  material.roughnessNode = min(1, drawn.roughness(material).add(float(4).sub(kept).mul(.05)).add(lost.mul(.25)));

  // Metres from the nearest shape of a supposed bed: negative inside it, and very far when there is none.
  let away = float(1e5);
  for (let i = 0; i < 4; i++) {
    const shape = shapes.element(i), turn = turns.element(i), p = on.sub(shape.xy), q = abs(vec2(dot(p, turn.xy), dot(p, vec2(turn.y.negate(), turn.x)))).sub(shape.zw);
    away = min(away, select(turn.z.lessThan(.5), 1e5, select(shape.w.greaterThan(0), length(max(q, 0)).add(min(max(q.x, q.y), 0)), length(p).sub(shape.z))));
  }

  // What the eye gets from a pixel of water: `SURFACE` in water.js.
  const surface = reflected => Fn(() => {
    const normal = normalView, toEye = positionView.negate(), self = toEye.z;
    const facing = saturate(dot(normal, normalize(toEye))), mirror = pow(facing.oneMinus(), 5).mul(.98).add(.02);
    // What falls on the surface, then what the water itself returns of it.
    const light = reflected.directDiffuse.add(reflected.indirectDiffuse).div(max(diffuseColor.rgb, vec3(.004))).toVar(), lit = light.mul(tint);
    // The scene dims its sky light to balance shade; a mirror shows the sky as it is.
    const shine = reflected.directSpecular.add(reflected.indirectSpecular.mul(sky));
    // The frame behind the surface and how far away it is. What stands in front of the water has already hidden it.
    const here = getViewPosition(screenUV, viewportDepthTexture(screenUV).r, cameraProjectionMatrixInverse);
    const flat = cameraViewMatrix.mul(vec4(select(top, lie, lie.negate()), 0)).xyz, bend = normal.xy.sub(flat.xy).mul(look.z).mul(min(1, here.z.negate().sub(self).div(unit))).div(self.mul(.2).div(unit).add(1));
    // The screen is measured from its top, and a normal that leans up bends the view up.
    const bentUV = screenUV.add(vec2(bend.x, bend.y.negate())), bent = getViewPosition(bentUV, viewportDepthTexture(bentUV).r, cameraProjectionMatrixInverse);
    // Never bend the view onto something in front of the surface.
    const clear = bent.z.negate().greaterThanEqual(self), under = select(clear, bent, here).toVar();
    const ground = cameraWorldMatrix.mul(vec4(under, 1)).xyz.toVar();
    const behind = frame().sample(select(clear, bentUV, screenUV)).rgb.toVar(), deep = max(0, positionWorld.y.sub(ground.y)).div(unit).toVar();
    // Light comes down through the surface: it plays over what faces up, and a wall under water is not striped down its length.
    const lay = cross(dFdx(ground), dFdy(ground)), laid = select(dot(lay, lay).greaterThan(0), smoothstep(.2, .55, abs(normalize(lay).y)), 1).toVar();
    const path = under.z.negate().sub(self).mul(length(toEye)).div(max(self, .001)).div(unit).toVar(), spread = ground.xz.div(unit).toVar();
    const off = away.toVar();
    If(bed.w.greaterThan(0), () => {
      // Sand falls away from the shore of whatever stands in this water, gently and then steeply.
      // It is seen wherever nothing real lies nearer the surface, and the water hides it as it deepens.
      const out = max(0, off).div(bed.w), shelf = bed.w.mul(out.mul(.1).add(out.mul(out).mul(.24)));
      If(shelf.lessThan(deep), () => { deep.assign(shelf); path.assign(shelf.div(max(.3, facing))); spread.assign(at.xz.mul(1.6)); laid.assign(1); behind.assign(bed.rgb.mul(light).mul(.8)); });
    }).ElseIf(bed.w.lessThan(0), () => {
      // A sheet laid on the ground has no depth under it: a basin is supposed there, shelving in from the banks.
      const dug = select(off.greaterThan(9e4), bed.w.negate(), bed.w.negate().mul(exp(min(0, off).mul(1.2).div(bed.w.negate())).oneMinus()));
      deep.assign(max(deep, dug)); path.assign(max(path, dug.div(max(.3, facing))));
    });
    // Towards the rim of an open sea the bed is lost and the shore with it, so nothing ends where the far water begins.
    const passed = exp(absorb.mul(path).negate()).mul(still.oneMinus());
    behind.mulAssign(caustic(spread.mul(u('uWaterCells')), time).mul(look.w).mul(laid).mul(exp(deep.mul(-.3))).mul(smoothstep(0, .1, deep)).add(1));
    // Light scattered back out of a crest makes it glow against the trough.
    const body = select(top, behind.mul(passed).add(lit.mul(passed.oneMinus())), behind).add(lit.mul(max(crest, 0)).mul(1.2));
    const shore = smoothstep(0, max(1e-5, foam.x.mul(sin(time.mul(1.3).add(at.x.add(at.z).mul(foam.w).mul(.4))).mul(.25).add(.75))), deep).oneMinus().mul(still.oneMinus()).toVar();
    const grain = noise(run.mul(foam.w).add(time.mul(vec2(.11, .07)))).x.mul(.6).add(noise(run.mul(foam.w).mul(2.7).sub(time.mul(vec2(.09, .13)))).x.mul(.4)).toVar();
    // Under a waterfall the water is white with air: all foam at the foot, breaking into lace as it spreads, in rings that run outwards.
    for (let i = 0; i < 4; i++) {
      const fell = churn.element(i), line = landed.element(i), from = on.sub(fell.xy);
      // A fall lands along a line, as wide as it is: the water is white all along it.
      const out = length(from.sub(line.xy.mul(clamp(dot(from, line.xy), line.z.negate(), line.z)))).div(max(fell.z, 1e-6));
      shore.assign(max(shore, select(fell.z.greaterThan(0), fell.w.mul(smoothstep(.3, 1, out).oneMinus()).mul(sin(out.mul(19).sub(time.mul(3.2))).mul(.14).add(.86)), 0)));
    }
    // Lace, not paint: foam is solid only at the very edge and breaks into flecks away from it.
    // Whitecaps come in drifts across the sea, not on every crest of a regular swell.
    const white = saturate(smoothstep(shore.mul(-.5).add(.72), shore.mul(-.42).add(.9), grain).mul(sqrt(shore))
      .add(smoothstep(foam.y, 1, crest).mul(smoothstep(.45, .75, grain)).mul(smoothstep(.35, .7, noise(at.xz.mul(foam.w).mul(.013).add(time.mul(.01)).add(7.3)).x))).mul(foam.z)).toVar();
    If(flow.z.greaterThan(0), () => {
      // White water: air drawn into a fast stream runs down it in streaks, long the way it flows and narrow across.
      const way = normalize(flow.xy), lane = vec2(dot(run, way), dot(at.xz, vec2(way.y.negate(), way.x))).mul(foam.w);
      const streak = noise(lane.mul(vec2(.12, .9))).x.mul(.6).add(noise(lane.mul(vec2(.31, 2.3)).add(9.1)).x.mul(.4));
      white.assign(saturate(white.add(smoothstep(flow.z.mul(-.3).add(.66), flow.z.mul(-.12).add(.86), streak).mul(flow.z).mul(foam.z).mul(still.oneMinus()))));
    });
    const above = mix(body.mul(mirror.oneMinus()), light.mul(.85), white).add(shine.mul(white.mul(.8).oneMinus()));
    // From below, the sky is seen through a bright window overhead; beyond it the surface mirrors the deep.
    // The haze between is this surface's to lay, unless the lens of the camera lays it over the whole frame.
    const veil = mix(exp(absorb.mul(length(toEye)).div(unit).negate()), vec3(1), veiled);
    return select(top, above, mix(glow.mul(.5), body, smoothstep(.55, .75, facing)).mul(veil).add(glow.mul(veil.oneMinus())));
  })();

  // Read by the node renderer in place of its own: an own property, which it copies onto the material it draws with.
  material.setupLightingModel = function () {
    // What a surface lets through is the frame it reads here, not three's own transmission.
    return new WaterLighting(surface, this.useClearcoat, this.useSheen, this.useIridescence, this.useAnisotropy, false, false);
  };
  // Marks the surface as one that looks through itself, so it is drawn after what it looks at. With no light at all this is what shows.
  material.backdropNode = frame().rgb;
  return apart(material);
}

/**
 * The nodes of falling water: `FALL_SURFACE` in water.js. Its clock is the
 * frame's own and its scale that of the sheet being drawn, as the GLSL has
 * them from the material's call before each draw, which nodes do not get.
 */
export function fallNodes(material, uniforms) {
  const size = shared(uniforms.uFallSize), lip = shared(uniforms.uFallLip);
  const clock = uniform(0).onRenderUpdate(() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 % 3600);
  const unit = uniform(1).onObjectUpdate(({ object }) => Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis()));
  // Across from the middle, and down from the lip, in the sheet's own metres.
  const from = positionGeometry.sub(lip), on = vec2(dot(from, shared(uniforms.uFallAcross)), dot(from, shared(uniforms.uFallDown))).toVarying('vFallOn');
  material.colorNode = Fn(() => {
    const wide = max(size.x, 1e-4), high = max(size.y, 1e-4), t = clamp(on.y.div(high), 0, 1), x = on.x.div(wide);
    // Water that is this far below the lip left it a while ago: sqrt( 2 s / g ). What is seen at a height is what
    // went over the lip that long before, so the pattern stretches and quickens as it comes down, as falling water does.
    const metres = max(on.y, 0).mul(unit), left = clock.sub(sqrt(metres.add(.05).mul(2 / 9.81))), grain = on.x.mul(unit);
    const strand = noise2(vec2(grain.mul(2.3), left.mul(2.6))).mul(.5).add(noise2(vec2(grain.mul(6.1).add(3.7), left.mul(5.3))).mul(.3)).add(noise2(vec2(grain.mul(15).add(8.1), left.mul(9))).mul(.2)).toVar();
    // Clear and smooth where it goes over, broken and white once it has fallen a stride, and all spray at the foot.
    const broken = smoothstep(0, 1.2, metres).toVar(), foot = smoothstep(.8, 1, t).mul(size.w).toVar();
    const white = saturate(mix(.12, smoothstep(.3, .7, strand).mul(.65).add(.35), broken).add(foot));
    // It thins to strands towards its sides, and frays more the further it has fallen.
    const edge = smoothstep(broken.mul(-.12).add(.36), .5, abs(x).add(strand.sub(.5).mul(.22).mul(broken))).oneMinus().toVar();
    const body = mix(.82, smoothstep(.25, .6, strand).mul(.5).add(.5), broken.mul(.8));
    return vec4(mix(shared(uniforms.uFallTint), vec3(.93, .96, .98), white), saturate(body.mul(edge).add(foot.mul(edge).mul(.6))));
  })();
  return apart(material);
}

/**
 * The water in front of the lens of a camera that is under a surface: `FRAME`
 * in water.js. `color` is the finished frame and `depth` its depth, both as
 * the frame's own nodes; `uniforms` what WaterLens keeps for it. Distance
 * fades into the colour of the water, caustics play over what lies below, and
 * shafts of sun hang in the haze.
 */
export function lensNodes(color, depth, uniforms) {
  const u = name => shared(uniforms[name]);
  const eye = u('uEye'), absorb = u('uAbsorb'), glow = u('uGlow'), sun = u('uSun'), level = u('uLevel'), unit = u('uUnit'), grid = u('uCells'), time = u('uTime');
  return Fn(() => {
    const raw = float(depth.r), at = u('uCameraWorld').mul(vec4(getViewPosition(screenUV, raw, u('uProjectionInverse')), 1)).xyz.toVar();
    const away = at.sub(eye), far = length(away), ray = away.div(max(far, 1e-5)).toVar();
    // Only the stretch of the view that is under water counts: looking up, it ends at the surface.
    const reach = select(ray.y.greaterThan(1e-4), min(far, level.sub(eye.y).div(max(ray.y, 1e-4))), far).toVar(), deep = max(0, level.sub(at.y)).div(unit);
    const lay = cross(dFdx(at), dFdy(at)), laid = select(dot(lay, lay).greaterThan(0), smoothstep(.2, .55, abs(normalize(lay).y)), 1);
    // The underside of the surface is in this frame too, where the GLSL draws it over the lens: caustics play over what lies
    // under the water and not over it, and no shaft hangs in front of it. Far off, where the sky's own dome crosses the level
    // of the water, nothing is taken for the surface: a line would show along the horizon.
    const swell = u('uSwell'), solid = step(raw, .99999), surface = step(abs(at.y.sub(level)), swell).mul(smoothstep(50, 150, far.div(unit)).oneMinus());
    const lit = color.rgb.mul(laid.mul(step(at.y, level.sub(swell))).mul(solid).mul(caustic(at.xz.div(unit).mul(grid), time)).mul(1.1).mul(exp(deep.mul(-.25))).add(1));
    // Shafts gather along the water actually looked through, so something close to the lens is not striped.
    const stride = unit.mul(1.6);
    let shafts = float(0);
    for (let i = 1; i <= 5; i++) {
      const end = min(reach, stride.mul(i)), span = end.sub(min(reach, stride.mul(i - 1))), p = eye.add(ray.mul(end.sub(span.mul(.5))));
      const top = p.xz.add(sun.xz.mul(level.sub(p.y)).div(max(sun.y, .2)));
      shafts = shafts.add(smoothstep(0, .4, cells(top.div(unit).mul(grid).mul(.3), time.mul(.5))).oneMinus().mul(exp(level.sub(p.y).div(unit).mul(-.18))).mul(span).div(stride));
    }
    const through = exp(absorb.mul(reach).div(unit).negate());
    return vec4(lit.mul(through).add(glow.mul(through.oneMinus()).mul(shafts.mul(surface.oneMinus()).mul(.3).add(1))), color.a);
  })();
}
