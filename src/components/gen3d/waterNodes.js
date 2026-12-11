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
import { Fn, If, Loop, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, clamp, cos, cross, dFdx, dFdy, diffuseColor, dot, exp, float, floor,
  fract, fwidth, getViewPosition, length, max, min, mix, modelViewMatrix, modelWorldMatrix, modelWorldMatrixInverse, normalView, normalWorldGeometry, normalize, positionGeometry, positionView, positionWorld, pow,
  reflect, saturate, screenUV, select, sin, smoothstep, sqrt, step, texture, uniform, vec2, vec3, vec4, viewportDepthTexture, viewportTexture } from 'three/tsl';
import { drawn, ownNodes, shared } from './gpu.js';

// ── The patterns of water.js (`PATTERN`), to the same constants ──────────────

// Neither has a sine in it: the same on every graphics card, and no bands far from the middle of the scene.
const hash = /*@__PURE__*/ Fn(([p]) => {
  const q = fract(p.xyx.mul(.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}).setLayout({ name: 'waterHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

const tilt = /*@__PURE__*/ Fn(([p]) => {
  const q = fract(p.xyx.mul(vec3(.1031, .1030, .0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.xx.add(q.yz).mul(q.zy)).mul(2).sub(1);
}).setLayout({ name: 'waterTilt', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] });

// Noise with its slope: x is the height, 0 to 1 and a half on average, yz how it changes. Each corner of the grid gives a
// tilt and not a height, so its hills and hollows lie across the grid instead of along it: no square shows in the water.
const noise = /*@__PURE__*/ Fn(([p]) => {
  const i = floor(p), f = fract(p).toVar();
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar(), du = f.mul(f).mul(30).mul(f.mul(f.sub(2)).add(1));
  const ga = tilt(i).toVar(), gb = tilt(i.add(vec2(1, 0))).toVar(), gc = tilt(i.add(vec2(0, 1))).toVar(), gd = tilt(i.add(vec2(1, 1))).toVar();
  const a = dot(ga, f).toVar(), b = dot(gb, f.sub(vec2(1, 0))).toVar(), c = dot(gc, f.sub(vec2(0, 1))).toVar(), d = dot(gd, f.sub(vec2(1, 1))), k = a.sub(b).sub(c).add(d).toVar();
  return vec3(clamp(a.add(b.sub(a).mul(u.x)).add(c.sub(a).mul(u.y)).add(k.mul(u.x).mul(u.y)).mul(1.3).add(.5), 0, 1),
    ga.add(gb.sub(ga).mul(u.x)).add(gc.sub(ga).mul(u.y)).add(ga.sub(gb).sub(gc).add(gd).mul(u.x).mul(u.y)).add(du.mul(vec2(b.sub(a), c.sub(a)).add(u.yx.mul(k)))).mul(1.3));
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

// Foam is a raft of bubbles: white along the walls between them, all white where it is thick (`full` near 1), and
// opening into a net and then into scattered rags as it thins. It is never a stain of one tone.
// `fine` is how much of a bubble one pixel covers: past a bubble to the pixel the net is given as the white it adds up to,
// so foam seen from far off is a pale band and not a crawl of sparks.
const lace = /*@__PURE__*/ Fn(([p, t, full, fine]) => {
  const swirl = noise(p.mul(.31).add(t.mul(vec2(.04, -.03)))).toVar();
  // Large bubbles with small ones between them.
  const q = p.add(swirl.yz.mul(.9)).toVar(), net = min(cells(q, t.mul(.5)), cells(q.mul(2.7).add(4.1), t.mul(.8).add(1.7)).mul(.55).add(.02));
  const walls = max(smoothstep(full.mul(full).mul(.16).add(.02), full.mul(.5).add(.08), net).oneMinus(), smoothstep(.7, 1, full));
  const rags = smoothstep(full.mul(-.7).add(.55), full.mul(-.5).add(.75), swirl.x.mul(.6).add(noise(p.mul(1.3).sub(t.mul(.07))).x.mul(.4)));
  return mix(walls.mul(rags), full.mul(sqrt(full)), smoothstep(.5, 1.6, fine));
}).setLayout({ name: 'waterLace', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 't', type: 'float' }, { name: 'full', type: 'float' }, { name: 'fine', type: 'float' }] });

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


/** How far from its coast a sounded bed keeps the distance, in the water's own metres: past it, the shelf is deep water. */
export const COAST_REACH = 64;
// Where the swell dies down: from this depth of bed (the water's own metres) it heaves a little, and in full over a bed
// this many times as deep as its crests are high.
export const CALM_FROM = .05, CALM_OVER = 3;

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
  // The map of the bed, which only a water with surf keeps.
  const bedMap = uniforms.uWaterBedMap.value ? texture(uniforms.uWaterBedMap.value) : null, bedBox = u('uWaterBedBox');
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
  // The swell dies down as the bed comes up under it, to nothing where there is land: no crest ever rises through the
  // ground (`PROJECT` in water.js). A water not sounded heaves everywhere.
  let calm = float(1);
  if (bedMap) {
    const onMap = at.xz.mul(unit).sub(bedBox.xy).mul(bedBox.zw);
    const inside = bedBox.z.greaterThan(0).and(onMap.x.greaterThanEqual(0)).and(onMap.y.greaterThanEqual(0)).and(onMap.x.lessThanEqual(1)).and(onMap.y.lessThanEqual(1));
    let high = float(0);
    for (let i = 0; i < 4; i++) { const wave = waves.element(i); high = high.add(wave.z.mul(wave.w).div(6.2831853).mul([heave.x, heave.y, heave.z, heave.w][i])); }
    const bedUnder = bedMap.sample(onMap).level(0).r.mul(2).mul(foam.y);
    calm = select(inside, clamp(bedUnder.sub(CALM_FROM).div(max(high.mul(CALM_OVER), 1e-4)), 0, 1), 1);
  }
  material.positionNode = drawn.position(material).add(modelWorldMatrixInverse.mul(vec4(moved.mul(unit).mul(still.oneMinus()).mul(calm), 0)).xyz);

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
  // Each finer set of ripples is turned against the last (by the angle of a 3-4-5 triangle), so no two run the same way.
  for (let i = 0, scale = 1, turn = [1, 0]; i < 4; i++, scale *= 2.03, turn = [.8 * turn[0] - .6 * turn[1], .6 * turn[0] + .8 * turn[1]]) {
    const keep = smoothstep(.2, .6, pixel.mul(scale)).oneMinus(), [c, s] = turn, p = run.mul(look.x);
    const lean = noise(vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).mul(scale).add(vec2(Math.cos(i * 2.4 + .5), Math.sin(i * 2.4 + .5)).mul(time).mul(.35 + .2 * i)).add(i * 19.7)).yz;
    slope = slope.add(vec2(lean.x.mul(c).add(lean.y.mul(s)), lean.y.mul(c).sub(lean.x.mul(s))).mul(keep));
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
    // Measured from the coast as it was sounded, where it was (soundWater); from the shapes the bed was supposed from elsewhere.
    if (bedMap) {
      const onCoast = at.xz.mul(unit).sub(bedBox.xy).mul(bedBox.zw).toVar(), coast = bedMap.sample(onCoast).level(0).toVar();
      If(bed.w.greaterThan(0).and(bedBox.z.greaterThan(0)).and(onCoast.x.greaterThanEqual(0)).and(onCoast.y.greaterThanEqual(0)).and(onCoast.x.lessThanEqual(1)).and(onCoast.y.lessThanEqual(1)).and(coast.a.greaterThan(.5)), () => { off.assign(coast.b.mul(COAST_REACH)); });
    }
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
    const shore = smoothstep(0, max(1e-5, foam.x.mul(sin(time.mul(1.3).add(at.x.add(at.z).mul(foam.w).mul(.4))).mul(.25).add(.75))), deep).oneMinus().mul(still.oneMinus()).toVar();
    // A swell breaks where the ground shoals under it, and nowhere else: lines of foam that follow the shore in, one
    // behind another, each white at its front and trailing off behind, and washing up the land when it gets there.
    // Open water does not break, nor water over a level bed, nor a wave that meets a wall. How deep the water is
    // under a spot, and how steeply its bed shelves there, is read from a map of the bed made once from above (soundWater):
    // what the eye sees through the surface lies further off than the spot it is seen through, the more so the flatter
    // the look, and would put the surf of a beach looked along in the wrong place or nowhere.
    const surf = float(0).toVar(), face = float(0).toVar();
    if (bedMap) {
      const onMap = at.xz.mul(unit).sub(bedBox.xy).mul(bedBox.zw).toVar(), sounded = bedMap.sample(onMap).level(0).toVar();
      If(foam.y.greaterThan(0).and(bedBox.z.greaterThan(0)).and(onMap.x.greaterThanEqual(0)).and(onMap.y.greaterThanEqual(0)).and(onMap.x.lessThanEqual(1)).and(onMap.y.lessThanEqual(1)), () => {
        const sound = sounded.r.mul(2).mul(foam.y), shoal = sounded.g.mul(2);
        const breaks = smoothstep(.012, .05, shoal).mul(smoothstep(.7, 1.4, shoal).oneMinus()).mul(still.oneMinus());
        const inward = sound.div(foam.y), close = smoothstep(.5, 1, inward).oneMinus().mul(breaks).toVar();
        // One comes in for every two of the swell, sooner here and later there along the beach.
        const beat = time.mul(.5).mul(sqrt(float(1.5613).div(waves.element(0).w))).add(noise(at.xz.mul(foam.w).mul(.045).add(time.mul(.013))).x.mul(1.6)).toVar();
        // Its front is ragged: no wave breaks along a ruled line.
        const roll = fract(inward.mul(2.2).add(beat).add(noise(at.xz.mul(foam.w).mul(.5).add(time.mul(.05))).x.sub(.5).mul(.16))).toVar();
        // Behind its front the broken water thins out; what is left of the last one still lies on the shallows when the next comes.
        surf.assign(max(smoothstep(0, .6, roll).oneMinus(), smoothstep(.5, 1, inward).oneMinus().mul(.22)).mul(close));
        // The face of the wave, ahead of its foam, is steep and darker for it.
        face.assign(smoothstep(.86, 1, roll).mul(close));
        const wash = pow(fract(beat).oneMinus(), 3).toVar();
        shore.assign(max(shore, smoothstep(0, max(1e-5, foam.x.mul(wash.mul(1.2).add(.6))), sound).oneMinus().mul(wash.mul(.55).add(.45)).mul(still.oneMinus())));
      });
    }
    // Light scattered back out of a crest makes it glow against the trough.
    const body = select(top, behind.mul(passed).add(lit.mul(passed.oneMinus())), behind).add(lit.mul(max(crest, 0)).mul(1.2)).mul(face.mul(-.3).add(1));
    // Under a waterfall the water is white with air: all foam at the foot, breaking into lace as it spreads, in rings that run outwards.
    for (let i = 0; i < 4; i++) {
      const fell = churn.element(i), line = landed.element(i), from = on.sub(fell.xy);
      // A fall lands along a line, as wide as it is: the water is white all along it.
      const out = length(from.sub(line.xy.mul(clamp(dot(from, line.xy), line.z.negate(), line.z)))).div(max(fell.z, 1e-6));
      shore.assign(max(shore, select(fell.z.greaterThan(0), fell.w.mul(smoothstep(.3, 1, out).oneMinus()).mul(sin(out.mul(19).sub(time.mul(3.2))).mul(.14).add(.86)), 0)));
    }
    // Lace, not paint: foam is solid only where it is thickest and opens into a net of bubbles away from there. There is
    // none on open water: a crest out at sea glows, and breaks only where it comes to land.
    const full = max(shore, surf).toVar(), white = float(0).toVar();
    If(full.greaterThan(.002), () => { white.assign(saturate(lace(run.mul(foam.w), time, full, foot.mul(foam.w)).mul(sqrt(full)).mul(mix(foam.z, 1, surf)))); });
    If(flow.z.greaterThan(0), () => {
      // White water: air drawn into a fast stream runs down it in streaks, long the way it flows and narrow across.
      const way = normalize(flow.xy), lane = vec2(dot(run, way), dot(at.xz, vec2(way.y.negate(), way.x))).mul(foam.w);
      const streak = noise(lane.mul(vec2(.12, .9))).x.mul(.6).add(noise(lane.mul(vec2(.31, 2.3)).add(9.1)).x.mul(.4));
      white.assign(saturate(white.add(smoothstep(flow.z.mul(-.3).add(.66), flow.z.mul(-.12).add(.86), streak).mul(flow.z).mul(foam.z).mul(still.oneMinus()))));
    });
    const above = mix(body.mul(mirror.oneMinus()), light.mul(.92), white).add(shine.mul(white.mul(.8).oneMinus()));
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
 * The nodes of falling water: `FALL_THROWN` and `FALL_SURFACE` in water.js.
 * Its clock is the frame's own and its scale that of the sheet being drawn,
 * as the GLSL has them from the material's call before each draw, which
 * nodes do not get.
 */
export function fallNodes(material, uniforms) {
  const size = shared(uniforms.uFallSize), lip = shared(uniforms.uFallLip), thrown = shared(uniforms.uFallOut), sideways = shared(uniforms.uFallAcross), downward = shared(uniforms.uFallDown);
  const clock = uniform(0).onRenderUpdate(() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 % 3600);
  const unit = uniform(1).onObjectUpdate(({ object }) => Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis()));
  // 0 for the water against the rock, up to 1 for what falls furthest out. Absent, it reads 0.
  const sheet = Fn(({ geometry }) => (geometry.hasAttribute('fallLayer') ? attribute('fallLayer', 'float') : float(0)))();
  // Across from the middle, and down from the lip, in the sheet's own metres.
  const from = positionGeometry.sub(lip), fell = dot(from, downward), on = vec2(dot(from, sideways), fell).toVarying('vFallOn');
  // Water leaves the lip at the speed it came to it and from there only falls, so it lands further out the further it
  // drops, and what is in front the furthest: a fall has depth, and stands clear of the rock behind it.
  material.positionNode = drawn.position(material).add(thrown.xyz.mul(thrown.w.mul(sheet.mul(.75).add(.25)).mul(sqrt(max(fell, 0).mul(unit).mul(2 / 9.81))).div(unit)));
  const front = clamp(sheet.toVarying('vFallLayer'), 0, 1), side = normalize(modelViewMatrix.mul(vec4(sideways, 0)).xyz).toVarying('vFallSide');

  const wide = max(size.x, 1e-4), high = max(size.y, 1e-4), t = clamp(on.y.div(high), 0, 1), x = on.x.div(wide);
  // Water that is this far below the lip left it a while ago: sqrt( 2 s / g ). What is seen at a height is what
  // went over the lip that long before, so the pattern stretches and quickens as it comes down, as falling water does.
  const metres = max(on.y, 0).mul(unit), left = clock.sub(sqrt(metres.add(.05).mul(2 / 9.81)));
  // Each sheet of it has strands of its own, and what is clear of the rock falls a little faster.
  const lane = on.x.mul(unit).mul(front.mul(.35).add(1)).add(front.mul(31.7)), gone = left.mul(front.mul(.12).add(1));
  const coarse = noise(vec2(lane.mul(1.3), gone.mul(2.2))), fine = noise(vec2(lane.mul(3.9).add(3.7), gone.mul(4.9))), hair = noise(vec2(lane.mul(11).add(8.1), gone.mul(9.5)));
  const strand = coarse.x.mul(.5).add(fine.x.mul(.32)).add(hair.x.mul(.18));
  // Clear and smooth where it goes over, broken and white once it has fallen a stride, and all spray at the foot.
  const broken = smoothstep(0, 1.4, metres), foot = smoothstep(.82, 1, t).mul(size.w);
  // Broken water does not come down as combed threads: it tears into bursts that chase each other down.
  const burst = noise(vec2(lane.mul(.9).add(2.3), gone.mul(13))).x.mul(.6).add(noise(vec2(lane.mul(2.7), gone.mul(27).add(4))).x.mul(.4));
  // And more comes over the lip at one moment than at the next: it comes down in surges.
  const thick = mix(strand, strand.mul(.55).add(burst.mul(.45)), broken).mul(.74).add(noise(vec2(lane.mul(.3), gone.mul(.8)).add(5.3)).x.mul(.26));
  const white = saturate(mix(.1, smoothstep(.3, .72, thick).mul(.6).add(.4), broken).add(foot));
  material.colorNode = Fn(() => {
    // What is against the rock is a whole sheet that tears lower down. What is thrown clear begins a little under the lip,
    // as strands, and thins to spray: between them the water behind shows, which is what gives a fall its depth.
    const need = mix(.3, .56, front).mul(broken).sub(broken.oneMinus().mul(.2)), born = mix(1, smoothstep(.25, 1.5, metres), step(.01, front));
    const cover = smoothstep(need.sub(.1), need.add(.1), thick).mul(born);
    // It thins to strands towards its sides, and frays more the further it has fallen.
    const edge = smoothstep(broken.mul(-.12).add(.36), .5, abs(x).mul(front.mul(.2).add(1)).add(thick.sub(.5).mul(.24).mul(broken))).oneMinus();
    // At its foot it goes into the spray it raises, and ends in no line.
    const lands = smoothstep(.94, 1, t.add(thick.sub(.5).mul(.08))).oneMinus();
    // Thin water lets the shade behind it through, and water behind water stands in its shade.
    const air = mix(vec3(.66, .78, .86), vec3(.95, .97, .98), smoothstep(.3, .75, thick)).mul(mix(.82, 1, front));
    return vec4(mix(shared(uniforms.uFallTint), air, white), saturate(max(cover, foot.mul(.7)).mul(edge).mul(lands)));
  })();
  // Glass where it is whole, and matt where it is full of air. Each strand is round: it takes the light on one side.
  material.roughnessNode = mix(.1, .62, white);
  // Inside a normal of its own, `normalView` is the sheet's own normal turned to face the eye: a fall is seen from both sides.
  material.normalNode = normalize(normalView.sub(side.mul(coarse.y.mul(.65).add(fine.y.mul(1.25)).add(hair.y.mul(1.98)).mul(.1).mul(broken))));
  return apart(material);
}

/**
 * The nodes of the spray at the foot of a fall: `MIST_PLACE`, `MIST_PROJECT`
 * and `MIST_SURFACE` in water.js. `uniforms` are the spray's own.
 */
export function mistNodes(material, uniforms) {
  const u = name => shared(uniforms[name]), seed = attribute('mist', 'vec4'), quad = positionGeometry;
  const clock = uniform(0).onRenderUpdate(() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 % 3600);
  const unit = uniform(1).onObjectUpdate(({ object }) => Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis()));
  const size = u('uMistSize'), thrown = u('uFallOut');
  // A cloud of spray: born at the foot, it rises fast and slows, drifts out from the rock, swells and thins.
  const age = fract(clock.mul(seed.w.mul(.07).add(.11)).add(seed.y)), risen = age.oneMinus().mul(age.oneMinus()).oneMinus();
  const centre = u('uMistFoot').add(u('uMistAcross').mul(seed.x.sub(.5)).mul(size.x).mul(age.mul(.5).add(1.15)))
    .add(thrown.xyz.mul(age.mul(seed.w.mul(1.4).add(.9)).add(.25).mul(size.y).mul(.5).add(thrown.w.mul(.6).mul(sqrt(u('uMistFell').mul(unit).mul(2 / 9.81))).div(unit))))
    .add(u('uMistUp').mul(size.y).mul(risen).mul(seed.z.mul(.65).add(.35)));
  // It faces whoever looks at it, and something this soft is not drawn right in front of the eye.
  const seen = modelViewMatrix.mul(vec4(centre, 1)), puff = size.z.mul(unit).mul(age.mul(1.6).add(.55)).mul(seed.z.mul(.6).add(.7));
  material.positionNode = centre;
  material.vertexNode = cameraProjectionMatrix.mul(seen.add(vec4(quad.xy.mul(puff), 0, 0)));
  // Lit as the ground under it is, from above, whichever way the eye looks at it.
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);
  const fade = smoothstep(0, .12, age).mul(age.oneMinus()).mul(age.oneMinus()).mul(smoothstep(.8, 3, seen.z.negate())).toVarying('vMistFade'), at = quad.xy.toVarying('vMistAt');
  const rim = smoothstep(0, .5, length(at)).oneMinus();
  material.opacityNode = rim.mul(rim).mul(fade).mul(u('uMistAmount'));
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
