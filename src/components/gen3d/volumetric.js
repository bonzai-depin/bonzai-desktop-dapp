import * as THREE from 'three';
import { Pass } from 'postprocessing';

// Light in the air of a level. The view ray is marched at half resolution
// through a haze that lies under a ceiling; every step asks the sun's shadow
// map whether the sun reaches it, so trunks, crowns and walls cut real shafts.
// Lamps add a halo that is integrated in closed form and costs no steps; a
// lamp that points (a street lamp, a floodlight) is seen as its beam: the same
// integral, taken over the stretch of the ray that lies inside its cone.
// The result is laid over the frame in linear light, before bloom.

export const MAX_GLOWS = 4;

const VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }';

const MARCH = `
#define STEPS 16
#define MAX_GLOWS ${MAX_GLOWS}
uniform sampler2D tDepth;
#ifdef USE_SUN
  // The renderer keeps a comparison sampler for filtered shadows and a plain depth picture otherwise.
  #ifdef SHADOW_COMPARE
    uniform highp sampler2DShadow tShadow;
    #define sunReaches( at ) texture( tShadow, at )
  #else
    uniform highp sampler2D tShadow;
    #define sunReaches( at ) step( at.z, texture2D( tShadow, at.xy ).r )
  #endif
  uniform mat4 shadowMatrix;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
#endif
uniform mat4 projectionInverse;
uniform mat4 cameraWorld;
uniform vec3 eye;
uniform float density;
uniform float hazeFloor;
uniform float hazeTop;
uniform float hazeFade;
uniform float reach;
uniform float time;
uniform vec3 glowPosition[ MAX_GLOWS ];
uniform vec3 glowColor[ MAX_GLOWS ];
// Where a lamp points and the cosine of its half angle (below -1 for one that shines all round), and how far its beam goes.
uniform vec4 glowAim[ MAX_GLOWS ];
uniform float glowSpan[ MAX_GLOWS ];
varying vec2 vUv;
float bayer( vec2 p ) {
  ivec2 c = ivec2( mod( p, 4.0 ) );
  float pattern[ 16 ] = float[ 16 ]( 0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0 );
  return ( pattern[ c.x + c.y * 4 ] + 0.5 ) / 16.0;
}
float hash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float noise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( hash( i ), hash( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash( i + vec3( 0, 1, 0 ) ), hash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( hash( i + vec3( 0, 0, 1 ) ), hash( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash( i + vec3( 0, 1, 1 ) ), hash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// The stretch of a ray (from the eye, along direction) that lies inside a cone: q is the eye seen from its apex, axis
// where it points, c the cosine of its half angle. x > y where the ray misses it. (coneSpan below is the same in JS.)
vec2 inCone( vec3 q, vec3 direction, vec3 axis, float c ) {
  float dv = dot( direction, axis ), qv = dot( q, axis ), c2 = c * c;
  float a = dv * dv - c2, b = dv * qv - c2 * dot( direction, q ), k = qv * qv - c2 * dot( q, q );
  if ( abs( a ) < 1e-5 ) a = a < 0.0 ? - 1e-5 : 1e-5;
  float disc = b * b - a * k;
  // A ray steeper than the cone is in it from where it crosses on, for good; a shallower one crosses it and leaves.
  if ( disc < 0.0 ) return a > 0.0 ? ( dv > 0.0 ? vec2( - qv / dv, 1e6 ) : vec2( - 1e6, - qv / dv ) ) : vec2( 1.0, 0.0 );
  float root = sqrt( disc ), t0 = ( - b - root ) / a, t1 = ( - b + root ) / a, first = min( t0, t1 ), last = max( t0, t1 );
  if ( a > 0.0 ) return dv > 0.0 ? vec2( last, 1e6 ) : vec2( - 1e6, first );
  return qv + 0.5 * ( first + last ) * dv > 0.0 ? vec2( first, last ) : vec2( 1.0, 0.0 );
}
void main() {
  float depth = texture2D( tDepth, vUv ).x;
  vec4 view = projectionInverse * vec4( vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
  view /= view.w;
  vec3 ray = ( cameraWorld * view ).xyz - eye;
  float far = length( ray );
  vec3 direction = ray / max( far, 1e-4 );
  // A camera above the haze starts counting where its ray comes down into it.
  float start = eye.y > hazeTop && direction.y < - 1e-4 ? ( eye.y - hazeTop ) / - direction.y : 0.0;
  float span = clamp( far - start, 0.0, reach );
  float stride = span / float( STEPS ), jitter = bayer( gl_FragCoord.xy );
  vec3 scatter = vec3( 0.0 );
  float transmittance = 1.0;
  #ifdef USE_SUN
    // Forward scattering: shafts brighten when looking towards the sun.
    float cosine = dot( direction, - sunDirection ), g = 0.52;
    float phase = ( 1.0 - g * g ) / ( 4.0 * 3.14159 * pow( 1.0 + g * g - 2.0 * g * cosine, 1.5 ) );
    vec3 drift = vec3( time * 0.035, time * - 0.012, time * 0.02 );
    for ( int i = 0; i < STEPS; i ++ ) {
      vec3 p = eye + direction * ( start + ( float( i ) + jitter ) * stride );
      vec4 coordinate = shadowMatrix * vec4( p, 1.0 );
      coordinate.xyz /= coordinate.w;
      float lit = 1.0;
      if ( coordinate.x > 0.0 && coordinate.x < 1.0 && coordinate.y > 0.0 && coordinate.y < 1.0 && coordinate.z < 1.0 ) lit = sunReaches( vec3( coordinate.xy, coordinate.z - 0.0006 ) );
      float swirl = 0.55 + 0.9 * noise( p * 0.4 + drift );
      // The haze belongs to the level: it thickens towards the ground and nothing scatters above its ceiling.
      float local = density * swirl * ( 1.0 + 0.5 * smoothstep( hazeFloor + 2.4, hazeFloor, p.y ) ) * ( 1.0 - smoothstep( hazeTop - hazeFade, hazeTop, p.y ) );
      scatter += transmittance * sunColor * phase * lit * local * stride;
      transmittance *= exp( - local * stride * 0.6 );
    }
  #endif
  // Closed-form in-scatter from point emitters along the ray.
  float end = min( far, start + reach );
  for ( int i = 0; i < MAX_GLOWS; i ++ ) {
    vec3 q = eye - glowPosition[ i ];
    float b = dot( direction, q ), off = dot( q, q ) - b * b, h = sqrt( max( off, 0.0025 ) );
    float gathered = ( atan( ( end + b ) / h ) - atan( b / h ) ) / h;
    if ( glowAim[ i ].w > - 1.5 ) {
      // Its beam, as far as it goes before it lands. Three cones, one inside the other, give it a soft edge.
      float within = sqrt( max( glowSpan[ i ] * glowSpan[ i ] - off, 0.0 ) ), lo = max( 0.0, - b - within ), hi = min( end, - b + within );
      gathered = 0.0;
      for ( int j = 0; j < 3; j ++ ) {
        vec2 inside = inCone( q, direction, glowAim[ i ].xyz, mix( glowAim[ i ].w, 1.0, float( j ) * 0.3 ) );
        gathered += max( atan( ( min( hi, inside.y ) + b ) / h ) - atan( ( max( lo, inside.x ) + b ) / h ), 0.0 ) / ( h * 3.0 );
      }
    }
    scatter += glowColor[ i ] * gathered * density;
  }
  gl_FragColor = vec4( scatter, transmittance );
}`;

const BLEND = `
uniform sampler2D tDiffuse;
uniform sampler2D tVolume;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float near;
uniform float far;
varying vec2 vUv;
float linearDepth( float d ) { return near * far / ( far - d * ( far - near ) ); }
void main() {
  float centre = linearDepth( texture2D( tDepth, vUv ).x );
  vec4 sum = vec4( 0.0 );
  float total = 0.0;
  // Four taps cover the dither tile; depth weights stop haze bleeding over foreground edges.
  for ( int i = 0; i < 4; i ++ ) {
    vec2 offset = vec2( i == 0 || i == 2 ? - 1.0 : 1.0, i < 2 ? - 1.0 : 1.0 ) * texel;
    float tap = linearDepth( texture2D( tDepth, vUv + offset ).x );
    float weight = 1.0 / ( 0.02 + abs( tap - centre ) / max( centre, 0.1 ) * 12.0 );
    sum += texture2D( tVolume, vUv + offset ) * weight;
    total += weight;
  }
  vec4 volume = sum / total, scene = texture2D( tDiffuse, vUv );
  gl_FragColor = vec4( scene.rgb * volume.a + volume.rgb, scene.a );
}`;

/**
 * The stretch of a ray inside a cone, as the shaders work it out: `q` is the
 * eye seen from the cone's apex, `way` the ray's unit direction, `axis` where
 * the cone points, `cosine` that of its half angle. Returns [from, to] along
 * the ray (either may lie behind the eye or run on for ever), or null where
 * the ray misses the cone.
 */
export function coneSpan(q, way, axis, cosine) {
  const dv = way.dot(axis), qv = q.dot(axis), c2 = cosine * cosine;
  let a = dv * dv - c2;
  const b = dv * qv - c2 * way.dot(q), k = qv * qv - c2 * q.dot(q);
  if (Math.abs(a) < 1e-5) a = a < 0 ? -1e-5 : 1e-5;
  const disc = b * b - a * k;
  if (disc < 0) return a > 0 ? (dv > 0 ? [-qv / dv, Infinity] : [-Infinity, -qv / dv]) : null;
  const root = Math.sqrt(disc), t0 = (-b - root) / a, t1 = (-b + root) / a, first = Math.min(t0, t1), last = Math.max(t0, t1);
  if (a > 0) return dv > 0 ? [last, Infinity] : [-Infinity, first];
  return qv + .5 * (first + last) * dv > 0 ? [first, last] : null;
}

/**
 * The lamps whose halo is drawn this frame: the brightest as seen from the
 * camera. Returns at most `MAX_GLOWS` of `{ position, color, aim, cosine,
 * span }`; `aim` is null for a lamp that shines all round. `beamOf(light)`
 * gives { aim, cosine, span } for one that points.
 */
export function pickGlows(lights, eye, strength = 1, positionOf = light => light.position, beamOf = () => null) {
  return lights
    .filter(light => light.visible !== false && light.intensity > 0)
    .map(light => ({ light, weight: light.intensity / (1 + positionOf(light).distanceToSquared(eye)) }))
    .sort((a, b) => b.weight - a.weight).slice(0, MAX_GLOWS)
    .map(({ light }) => ({ position: positionOf(light), color: light.color.clone().multiplyScalar(light.intensity * strength), aim: null, cosine: -2, span: 0, ...beamOf(light) }));
}

export class VolumetricPass extends Pass {
  constructor(camera) {
    super('VolumetricPass');
    this.needsDepthTexture = true;
    this.viewCamera = camera;
    this.sun = null;
    this.glows = [];
    this.density = 0.012; this.floor = 0; this.ceiling = 12; this.ceilingFade = 4; this.reach = 60; this.sunStrength = 1;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.target.texture.name = 'Volumetric.Scatter';
    const zero = () => Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3());
    this.march = new THREE.ShaderMaterial({
      name: 'VolumetricMarch', vertexShader: VERTEX, fragmentShader: MARCH, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
      uniforms: { tDepth: { value: null }, tShadow: { value: null }, shadowMatrix: { value: new THREE.Matrix4() }, sunDirection: { value: new THREE.Vector3(0, -1, 0) }, sunColor: { value: new THREE.Color(0) },
        projectionInverse: { value: new THREE.Matrix4() }, cameraWorld: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() },
        density: { value: 0 }, hazeFloor: { value: 0 }, hazeTop: { value: 12 }, hazeFade: { value: 4 }, reach: { value: 60 }, time: { value: 0 },
        glowPosition: { value: zero() }, glowColor: { value: zero() }, glowAim: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector4(0, -1, 0, -2)) }, glowSpan: { value: new Array(MAX_GLOWS).fill(0) } },
    });
    this.blend = new THREE.ShaderMaterial({
      name: 'VolumetricBlend', vertexShader: VERTEX, fragmentShader: BLEND, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
      uniforms: { tDiffuse: { value: null }, tVolume: { value: this.target.texture }, tDepth: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, near: { value: .1 }, far: { value: 1000 } },
    });
    this.fullscreenMaterial = this.march;
  }
  set mainCamera(value) { this.viewCamera = value; }
  setDepthTexture(depthTexture) { this.march.uniforms.tDepth.value = depthTexture; this.blend.uniforms.tDepth.value = depthTexture; }
  setSize(width, height) {
    const w = Math.max(1, Math.floor(width / 2)), h = Math.max(1, Math.floor(height / 2));
    this.target.setSize(w, h);
    this.blend.uniforms.texel.value.set(1 / w, 1 / h);
  }
  render(renderer, inputBuffer, outputBuffer) {
    const camera = this.viewCamera, march = this.march.uniforms, blend = this.blend.uniforms, sun = this.sun;
    const shadow = sun?.castShadow && sun.intensity > 0 && this.sunStrength > 0 ? sun.shadow?.map?.depthTexture : null;
    // Without a shadow map there is nothing to cut shafts with, and an unbound comparison sampler is an error.
    const defines = this.march.defines, compare = !!shadow && shadow.compareFunction != null;
    if (!!shadow !== !!defines.USE_SUN || compare !== !!defines.SHADOW_COMPARE) {
      if (shadow) defines.USE_SUN = 1; else delete defines.USE_SUN;
      if (compare) defines.SHADOW_COMPARE = 1; else delete defines.SHADOW_COMPARE;
      this.march.needsUpdate = true;
    }
    if (shadow) {
      march.tShadow.value = shadow; march.shadowMatrix.value.copy(sun.shadow.matrix);
      march.sunDirection.value.copy(sun.target.position).sub(sun.position).normalize();
      march.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity * this.sunStrength);
    }
    march.projectionInverse.value.copy(camera.projectionMatrixInverse); march.cameraWorld.value.copy(camera.matrixWorld); march.eye.value.setFromMatrixPosition(camera.matrixWorld);
    march.density.value = this.density; march.hazeFloor.value = this.floor; march.hazeTop.value = this.ceiling; march.hazeFade.value = this.ceilingFade; march.reach.value = this.reach;
    march.time.value = (globalThis.performance?.now?.() ?? Date.now()) / 1000 % 3600;
    for (let i = 0; i < MAX_GLOWS; i++) {
      const glow = this.glows[i];
      if (glow) { march.glowPosition.value[i].copy(glow.position); march.glowColor.value[i].set(glow.color.r, glow.color.g, glow.color.b); } else march.glowColor.value[i].set(0, 0, 0);
      if (glow?.aim) { march.glowAim.value[i].set(glow.aim.x, glow.aim.y, glow.aim.z, glow.cosine); march.glowSpan.value[i] = glow.span; } else march.glowAim.value[i].w = -2;
    }
    blend.near.value = camera.near; blend.far.value = camera.far; blend.tDiffuse.value = inputBuffer.texture;
    this.fullscreenMaterial = this.march;
    renderer.setRenderTarget(this.target); renderer.render(this.scene, this.camera);
    this.fullscreenMaterial = this.blend;
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer); renderer.render(this.scene, this.camera);
  }
  dispose() { this.target.dispose(); this.march.dispose(); this.blend.dispose(); }
}
