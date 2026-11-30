// Wear for generated objects. A model built from clean primitives reads as a
// toy: every edge is as fresh as every face and nothing has ever stood on a
// floor. Real things are handled. Their edges rub bright or lose their paint,
// dirt settles in their creases, dust gathers towards the ground and no face
// keeps one even tone or lies perfectly flat. The surface is aged where it is
// drawn, from its own curvature and position, so it needs no authored masks and
// costs no geometry.
//
// It is a property of how the object is shown, not of the object: geometry,
// textures and saved projects are left as generated.

import { DoubleSide, Vector4 } from 'three';
import { Fn, abs, clamp, cross, dFdx, dFdy, dot, faceDirection, float, length, max, min, mix, normalViewGeometry, normalize, positionGeometry, positionView, positionWorld, sign, smoothstep, vec2, vec3, vec4 } from 'three/tsl';
import { dressAlike, drawn, hookOf, noise3, ofMaterial, pairHook } from './gpu.js';

const uniforms = new WeakMap();
// The four numbers of whichever material is being drawn, through one node: wear is then the same nodes on every
// material, and one shader for all that are alike, while each surface keeps its own amount, height and size.
let wearOf = null;
const WEAR = {};

const PARS = `
uniform vec4 uWear; // ground height, object height, amount, object size
varying vec3 vWearAt;
varying float vWearY;`;

const NOISE = `
float wearHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float wearNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( wearHash( i ), wearHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( wearHash( i + vec3( 0, 1, 0 ) ), wearHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( wearHash( i + vec3( 0, 0, 1 ) ), wearHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( wearHash( i + vec3( 0, 1, 1 ) ), wearHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}`;

const SURFACE = `
{
  float wearGrain = 28.0 / max( uWear.w, 0.05 );
  float wearBroad = wearNoise( vWearAt * wearGrain * 0.22 ), wearFine = wearNoise( vWearAt * wearGrain );
  // No face keeps one even tone or one even sheen.
  diffuseColor.rgb *= 1.0 + ( wearBroad * 0.7 + wearFine * 0.3 - 0.5 ) * 0.16 * uWear.z;
  roughnessFactor = clamp( roughnessFactor + ( wearBroad - 0.5 ) * 0.16 * uWear.z, 0.04, 1.0 );
  // Nor is it perfectly flat: the height that the lighting normal is tilted by further down.
  // Fine grain only. Anything broader reads as dents the moment light rakes across a flat face.
  wearBump = ( wearNoise( vWearAt * wearGrain * 3.1 ) * 0.5 + wearNoise( vWearAt * wearGrain * 7.7 ) * 0.5 ) * uWear.z;
  #ifndef FLAT_SHADED
    // Curvature from how the normal turns across the pixel: positive on an edge that sticks out, negative in a crease.
    vec3 wearN = normalize( vNormal ), wearPx = dFdx( vViewPosition ), wearPy = dFdy( vViewPosition );
    float wearCurve = - ( dot( dFdx( wearN ), wearPx ) + dot( dFdy( wearN ), wearPy ) ) / max( dot( wearPx, wearPx ) + dot( wearPy, wearPy ), 1e-10 ) * uWear.w;
    #ifdef DOUBLE_SIDED
      // The renderer's own facing sign is declared further down the shader.
      wearCurve *= gl_FrontFacing ? 1.0 : - 1.0;
    #endif
    // Edges are rubbed in patches, not along their whole length.
    float wearRubbed = smoothstep( 14.0, 70.0, wearCurve ) * mix( 0.1, 1.0, smoothstep( 0.4, 0.6, wearBroad * 0.65 + wearFine * 0.35 ) ) * uWear.z;
    // Metal rubs through to bright bare metal, however dark its finish; paint, wood and stone wear pale and dull.
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( diffuseColor.rgb * 1.32 + 0.035, max( diffuseColor.rgb * 1.7 + 0.03, vec3( 0.34 ) ), metalnessFactor ), wearRubbed * 0.8 );
    roughnessFactor = mix( roughnessFactor, mix( min( 1.0, roughnessFactor + 0.2 ), roughnessFactor * 0.55, metalnessFactor ), wearRubbed );
    float wearCrease = smoothstep( 14.0, 70.0, - wearCurve ) * uWear.z;
    diffuseColor.rgb *= 1.0 - 0.5 * wearCrease;
    roughnessFactor = min( 1.0, roughnessFactor + 0.25 * wearCrease );
  #endif
  // Dust and damp rise a little way from whatever the object stands on.
  float wearLow = ( 1.0 - smoothstep( 0.0, uWear.y * 0.14 + 0.01, vWearY - uWear.x ) ) * ( 0.55 + 0.45 * wearBroad ) * uWear.z;
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.72, 0.69, 0.65 ), wearLow );
  roughnessFactor = min( 1.0, roughnessFactor + 0.14 * wearLow );
}`;

// Handled surfaces are slightly uneven, which is what breaks a highlight up.
// The tilt fades out before its grain is smaller than the pixels drawing it.
const UNEVEN = `
#ifndef FLAT_SHADED
{
  vec3 wearSx = dFdx( vViewPosition ), wearSy = dFdy( vViewPosition );
  float wearCell = uWear.w * 0.0046 / max( 0.5 * ( length( wearSx ) + length( wearSy ) ), 1e-7 );
  vec3 wearR1 = cross( wearSy, normal ), wearR2 = cross( normal, wearSx );
  float wearDet = dot( wearSx, wearR1 ) * faceDirection;
  vec2 wearSlope = vec2( dFdx( wearBump ), dFdy( wearBump ) ) * uWear.w * 0.0011 * smoothstep( 2.0, 6.0, wearCell );
  normal = normalize( abs( wearDet ) * normal - sign( wearDet ) * ( wearSlope.x * wearR1 + wearSlope.y * wearR2 ) );
}
#endif`;

const WORLD = `
{
  vec4 wearWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wearWorld = instanceMatrix * wearWorld;
  #endif
  vWearY = ( modelMatrix * wearWorld ).y;
}`;

// The same wear for the node renderer (gpu.js), from the same four numbers: `SURFACE` and `UNEVEN` above, term for term.
function wearNodes(material) {
  const wear = wearOf ||= ofMaterial(new Vector4(0, 1, 0, 1), drawn => uniforms.get(drawn)?.value), amount = wear.z, size = wear.w, at = positionGeometry, grain = float(28).div(max(size, .05));
  const broad = noise3(at.mul(grain).mul(.22)), fine = noise3(at.mul(grain));
  const bump = noise3(at.mul(grain).mul(3.1)).mul(.5).add(noise3(at.mul(grain).mul(7.7)).mul(.5)).mul(amount);
  // The eye's side of the surface, as GLSL has it in vViewPosition.
  const view = positionView.negate(), base = { color: drawn.color(material), roughness: drawn.roughness(material), metalness: drawn.metalness(material), normal: drawn.normal(material) };
  // Curvature from how the normal turns across the pixel: positive on an edge that sticks out, negative in a crease.
  const curve = Fn(({ material: built }) => {
    if (built.flatShading) return float(0);
    const n = normalize(normalViewGeometry), px = dFdx(view), py = dFdy(view);
    const turn = dot(dFdx(n), px).add(dot(dFdy(n), py)).negate().div(max(dot(px, px).add(dot(py, py)), 1e-10)).mul(size);
    return built.side === DoubleSide ? turn.mul(faceDirection) : turn;
  })();
  const rubbed = smoothstep(14, 70, curve).mul(mix(.1, 1, smoothstep(.4, .6, broad.mul(.65).add(fine.mul(.35))))).mul(amount), crease = smoothstep(14, 70, curve.negate()).mul(amount);
  const low = smoothstep(0, wear.y.mul(.14).add(.01), positionWorld.y.sub(wear.x)).oneMinus().mul(broad.mul(.45).add(.55)).mul(amount);
  material.colorNode = Fn(() => {
    const toned = base.color.rgb.mul(broad.mul(.7).add(fine.mul(.3)).sub(.5).mul(.16).mul(amount).add(1));
    // Metal rubs through to bright bare metal, however dark its finish; paint, wood and stone wear pale and dull.
    const worn = mix(toned, mix(toned.mul(1.32).add(.035), max(toned.mul(1.7).add(.03), vec3(.34)), base.metalness), rubbed.mul(.8));
    return vec4(worn.mul(crease.mul(.5).oneMinus()).mul(mix(vec3(1), vec3(.72, .69, .65), low)), base.color.a);
  })();
  material.roughnessNode = Fn(() => {
    const toned = clamp(base.roughness.add(broad.sub(.5).mul(.16).mul(amount)), .04, 1);
    const worn = mix(toned, mix(min(1, toned.add(.2)), toned.mul(.55), base.metalness), rubbed);
    return min(1, min(1, worn.add(crease.mul(.25))).add(low.mul(.14)));
  })();
  // Handled surfaces are slightly uneven; the tilt fades out before its grain is smaller than the pixels drawing it.
  material.normalNode = Fn(({ material: built }) => {
    if (built.flatShading) return base.normal;
    const sx = dFdx(view), sy = dFdy(view), cell = size.mul(.0046).div(max(length(sx).add(length(sy)).mul(.5), 1e-7));
    const r1 = cross(sy, base.normal), r2 = cross(base.normal, sx), det = dot(sx, r1).mul(faceDirection);
    const slope = vec2(dFdx(bump), dFdy(bump)).mul(size).mul(.0011).mul(smoothstep(2, 6, cell));
    return normalize(abs(det).mul(base.normal).sub(sign(det).mul(r1.mul(slope.x).add(r2.mul(slope.y)))));
  })();
}

/** Whether a material is a surface that can wear: opaque, lit, and not opted out. */
export function wears(material) {
  return !!material?.isMeshStandardMaterial && !material.transparent && !(material.transmission > 0) && !(material.alphaTest > 0)
    && material.userData?.weathering !== false && !material.userData?.softNormals;
}

/** Adds wear to one material. Keeps whatever the material already does when it compiles. */
export function weatherMaterial(material, values) {
  if (!wears(material)) return false;
  // The four numbers are written into the vector both renderers already read.
  if (uniforms.has(material)) { uniforms.get(material).value.copy(values); return true; }
  const uniform = { value: values }, before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  uniforms.set(material, uniform);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.uniforms.uWear = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearAt = transformed;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}\nfloat wearBump = 0.0;\n${NOISE}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${SURFACE}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${UNEVEN}`);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|wear`;
  dressAlike(material, WEAR, 'wear', () => wearNodes(material));
  pairHook(material, under);
  material.needsUpdate = true;
  return true;
}

/** The size wear is scaled to in a level or a game: about that of the things a player stands next to, in metres. */
export const WORLD_WEAR_SIZE = 2.5;

/**
 * Ages every wearing surface under `root`. `bounds` is the object's box in
 * world space ({ min, max } with x, y, z). `amount` runs from 0 (as built) to
 * 1 (well used); `root.userData.weathering` overrides it with a number, or
 * switches it off with `false`, as does the same flag on a mesh or a material.
 * `world` is for a level or a game: grain and rubbed edges are sized to what a
 * player stands next to instead of to the whole map, and the band of dust is
 * left out, because the ground there is not one height.
 * Returns how many materials were aged.
 */
export function weatherSurfaces(root, bounds, { amount = .7, Vector4, world = false } = {}) {
  const wanted = root?.userData?.weathering;
  if (wanted === false || !bounds || !Vector4) return 0;
  const strength = Math.min(1, Math.max(0, Number.isFinite(wanted) ? wanted : amount));
  if (strength <= 0) return 0;
  const height = Math.max(1e-3, bounds.max.y - bounds.min.y), size = world ? WORLD_WEAR_SIZE : Math.max(1e-3, Math.hypot(bounds.max.x - bounds.min.x, height, bounds.max.z - bounds.min.z));
  // Far below anything in the level: nothing is close enough to that floor to gather its dust.
  const floor = world ? bounds.min.y - 1e6 : bounds.min.y;
  const seen = new Set();
  root.traverse(node => {
    if (!node.isMesh || node.userData?.weathering === false) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material && !seen.has(material) && weatherMaterial(material, new Vector4(floor, height, strength, size))) seen.add(material);
    }
  });
  return seen.size;
}
