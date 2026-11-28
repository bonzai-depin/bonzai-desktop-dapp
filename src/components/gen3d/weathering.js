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

const uniforms = new WeakMap();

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

/** Whether a material is a surface that can wear: opaque, lit, and not opted out. */
export function wears(material) {
  return !!material?.isMeshStandardMaterial && !material.transparent && !(material.transmission > 0) && !(material.alphaTest > 0)
    && material.userData?.weathering !== false && !material.userData?.softNormals;
}

/** Adds wear to one material. Keeps whatever the material already does when it compiles. */
export function weatherMaterial(material, values) {
  if (!wears(material)) return false;
  if (uniforms.has(material)) { uniforms.get(material).value = values; return true; }
  const uniform = { value: values }, before = material.onBeforeCompile, keyed = material.customProgramCacheKey;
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
  material.needsUpdate = true;
  return true;
}

/**
 * Ages every wearing surface under `root`. `bounds` is the object's box in
 * world space ({ min, max } with x, y, z). `amount` runs from 0 (as built) to
 * 1 (well used); `root.userData.weathering` overrides it with a number, or
 * switches it off with `false`, as does the same flag on a mesh or a material.
 * Returns how many materials were aged.
 */
export function weatherSurfaces(root, bounds, { amount = .7, Vector4 } = {}) {
  const wanted = root?.userData?.weathering;
  if (wanted === false || !bounds || !Vector4) return 0;
  const strength = Math.min(1, Math.max(0, Number.isFinite(wanted) ? wanted : amount));
  if (strength <= 0) return 0;
  const height = Math.max(1e-3, bounds.max.y - bounds.min.y), size = Math.max(1e-3, Math.hypot(bounds.max.x - bounds.min.x, height, bounds.max.z - bounds.min.z));
  const seen = new Set();
  root.traverse(node => {
    if (!node.isMesh || node.userData?.weathering === false) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material && !seen.has(material) && weatherMaterial(material, new Vector4(bounds.min.y, height, strength, size))) seen.add(material);
    }
  });
  return seen.size;
}
