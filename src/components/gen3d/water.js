import * as THREE from 'three';
import { Pass } from 'postprocessing';

// Water that is drawn after the rest of the frame, so it can look through
// itself. The surface heaves with trochoidal waves and carries finer ripples
// that break the sun into glitter. Each pixel reads the finished frame and its
// depth: what lies beneath is bent, tinted by the distance light travels
// through the water (red goes first, so shallows are clear and depths turn
// teal), lit by moving caustics, and edged with foam where the bed comes up
// to meet the surface.
//
// Outside that pass (a light probe, a plain render) the same material falls
// back to its own lit colour, so a surface is never left undrawn.

export const WATER_LAYER = 20;

/** The live values of a water material, or undefined for any other. */
export const waterUniforms = material => material?.waterUniforms;
// Everything that is shown: the lights and the water under `node`.
const gather = (node, lights, water) => {
  if (!node.visible) return;
  if (node.isLight) lights.push(node);
  else if (node.isMesh && waterUniforms(node.material)) water.push(node);
  for (const child of node.children) gather(child, lights, water);
};

const SHARED = `
uniform float uWaterTime;
uniform float uWaterUnit;      // world metres per metre of water: a model shown at a tenth of its size has small waves too
uniform vec4 uWaterWaves[ 4 ]; // direction x, direction z, steepness, wavelength
varying vec3 vWaterAt;         // on the still surface, in the water's own metres
varying vec3 vWaterWorld;      // on the moving one, in the world`;

const VERTEX = `
uniform vec4 uWaterHeave;
vec3 waterWave( vec4 wave, vec3 p, float t ) {
  float k = 6.2831853 / wave.w, f = k * ( dot( wave.xy, p.xz ) - sqrt( 9.81 / k ) * t ), a = wave.z / k;
  return vec3( wave.x * a * cos( f ), a * sin( f ), wave.y * a * cos( f ) );
}`;

const PROJECT = `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 waterWorld = modelMatrix * mvPosition;
vWaterAt = waterWorld.xyz / uWaterUnit;
for ( int i = 0; i < 4; i ++ ) waterWorld.xyz += waterWave( uWaterWaves[ i ], vWaterAt, uWaterTime ) * uWaterHeave[ i ] * uWaterUnit;
vWaterWorld = waterWorld.xyz;
mvPosition = viewMatrix * waterWorld;
gl_Position = projectionMatrix * mvPosition;`;

const PATTERN = `
float waterHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// Value noise with its slope: x is the height, yz how it changes.
vec3 waterNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ), du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
  float a = waterHash( i ), b = waterHash( i + vec2( 1.0, 0.0 ) ), c = waterHash( i + vec2( 0.0, 1.0 ) ), d = waterHash( i + vec2( 1.0, 1.0 ) );
  return vec3( a + ( b - a ) * u.x + ( c - a ) * u.y + ( a - b - c + d ) * u.x * u.y, du * ( vec2( b - a, c - a ) + ( a - b - c + d ) * u.yx ) );
}
// Distance between the nearest two points of a drifting scatter: small along the lines where light gathers.
float waterCells( vec2 p, float t ) {
  vec2 i = floor( p ), f = fract( p );
  float near = 8.0, next = 8.0;
  for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
    vec2 g = vec2( float( x ), float( y ) ), o = 0.5 + 0.42 * sin( t + 6.2831853 * vec2( waterHash( i + g ), waterHash( i + g + 17.3 ) ) );
    float d = length( g + o - f );
    if ( d < near ) { next = near; near = d; } else if ( d < next ) next = d;
  }
  return next - near;
}
float waterCaustic( vec2 p, float t ) {
  vec2 q = p + 0.35 * vec2( sin( p.y * 1.3 + t * 0.6 ), cos( p.x * 1.1 - t * 0.5 ) );
  float fine = 1.0 - smoothstep( 0.0, 0.3, waterCells( q, t * 0.9 ) ), broad = 1.0 - smoothstep( 0.0, 0.42, waterCells( q * 0.63 + 3.1, t * 0.7 + 2.0 ) );
  // Light gathers where two sets of ripples focus together, which breaks the net into drifting streaks of uneven strength.
  return ( fine * broad * 1.5 + fine * fine * 0.22 + broad * broad * 0.3 ) * ( 0.5 + waterNoise( p * 0.23 + t * 0.05 ).x );
}`;

const FRAGMENT = `
uniform sampler2D uWaterFrame;
uniform sampler2D uWaterDepth;
uniform vec2 uWaterTexel;
uniform vec2 uWaterCamera;
uniform mat4 uWaterInverse;
uniform float uWaterLive;
uniform vec3 uWaterAbsorb;
uniform vec3 uWaterTint;
uniform float uWaterSky;
uniform vec3 uWaterGlow;
uniform vec4 uWaterLook; // ripples per metre, ripple slope, refraction, caustics
uniform vec4 uWaterFoam; // shore width, crest start, amount, grain per metre
uniform float uWaterCells;
float waterCrest = 0.0;
${PATTERN}
// Distance in front of the camera for a value read from the depth buffer.
float waterViewDepth( float depth ) {
  float near = uWaterCamera.x, far = uWaterCamera.y;
  return isOrthographic ? near + depth * ( far - near ) : near * far / ( far - ( far - near ) * depth );
}`;

// The surface normal: waves first, then ripples that thin out before they are smaller than a pixel.
const NORMAL = `
{
  vec3 waterAcross = vec3( 1.0, 0.0, 0.0 ), waterAlong = vec3( 0.0, 0.0, 1.0 );
  float waterRise = 0.0, waterSteep = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    vec4 w = uWaterWaves[ i ];
    float k = 6.2831853 / w.w, f = k * ( dot( w.xy, vWaterAt.xz ) - sqrt( 9.81 / k ) * uWaterTime ), s = w.z * sin( f ), c = w.z * cos( f );
    waterAcross += vec3( - w.x * w.x * s, w.x * c, - w.x * w.y * s );
    waterAlong += vec3( - w.x * w.y * s, w.y * c, - w.y * w.y * s );
    waterRise += s; waterSteep += w.z;
  }
  waterCrest = waterSteep > 0.0 ? waterRise / waterSteep : 0.0;
  vec3 waterUp = normalize( cross( waterAlong, waterAcross ) );
  vec2 waterP = vWaterAt.xz * uWaterLook.x, waterSlope = vec2( 0.0 );
  float waterPixel = length( fwidth( vWaterAt.xz ) ) * uWaterLook.x, waterKept = 0.0, waterScale = 1.0;
  for ( int i = 0; i < 4; i ++ ) {
    float keep = 1.0 - smoothstep( 0.2, 0.6, waterPixel * waterScale );
    vec2 drift = vec2( cos( float( i ) * 2.4 + 0.5 ), sin( float( i ) * 2.4 + 0.5 ) ) * uWaterTime * ( 0.35 + 0.2 * float( i ) );
    waterSlope += waterNoise( waterP * waterScale + drift + float( i ) * 19.7 ).yz * keep;
    waterKept += keep; waterScale *= 2.03;
  }
  waterUp = normalize( waterUp - vec3( waterSlope.x, 0.0, waterSlope.y ) * uWaterLook.y );
  // Ripples too small to draw still scatter the sun: the glint widens instead of flickering.
  roughnessFactor = min( 1.0, roughnessFactor + ( 4.0 - waterKept ) * 0.05 );
  normal = normalize( ( viewMatrix * vec4( waterUp, 0.0 ) ).xyz );
  if ( ! gl_FrontFacing ) normal = - normal;
}`;

const SURFACE = `
if ( uWaterLive > 0.5 ) {
  float waterFacing = saturate( dot( normal, normalize( vViewPosition ) ) );
  float waterMirror = 0.02 + 0.98 * pow( 1.0 - waterFacing, 5.0 );
  // What falls on the surface, then what the water itself returns of it.
  vec3 waterLight = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) / max( diffuseColor.rgb, vec3( 0.004 ) );
  vec3 waterLit = waterLight * uWaterTint;
  // The scene dims its sky light to balance shade; a mirror shows the sky as it is.
  vec3 waterShine = reflectedLight.directSpecular + reflectedLight.indirectSpecular * uWaterSky;
  vec3 waterBody = waterLit;
  float waterShore = 0.0;
  {
    vec2 waterUv = gl_FragCoord.xy * uWaterTexel;
    float waterSelf = vViewPosition.z, waterRaw = texture2D( uWaterDepth, waterUv ).x, waterScene = waterViewDepth( waterRaw );
    // Whatever stands in front of the water hides it.
    if ( waterScene < waterSelf - 0.02 * uWaterUnit ) discard;
    vec3 waterFlat = ( viewMatrix * vec4( 0.0, gl_FrontFacing ? 1.0 : - 1.0, 0.0, 0.0 ) ).xyz;
    vec2 waterBent = waterUv + ( normal.xy - waterFlat.xy ) * uWaterLook.z * min( 1.0, ( waterScene - waterSelf ) / uWaterUnit ) / ( 1.0 + waterSelf * 0.2 / uWaterUnit );
    float waterRawBent = texture2D( uWaterDepth, waterBent ).x, waterSceneBent = waterViewDepth( waterRawBent );
    // Never bend the view onto something in front of the surface.
    if ( waterSceneBent < waterSelf ) { waterBent = waterUv; waterRawBent = waterRaw; waterSceneBent = waterScene; }
    vec3 waterBehind = texture2D( uWaterFrame, waterBent ).rgb;
    vec4 waterBed = uWaterInverse * vec4( waterBent * 2.0 - 1.0, waterRawBent * 2.0 - 1.0, 1.0 );
    waterBed.xyz /= waterBed.w;
    float waterDeep = max( 0.0, vWaterWorld.y - waterBed.y ) / uWaterUnit;
    float waterPath = ( waterSceneBent - waterSelf ) * length( vViewPosition ) / max( waterSelf, 0.001 ) / uWaterUnit;
    vec3 waterThrough = exp( - uWaterAbsorb * waterPath );
    waterBehind *= 1.0 + waterCaustic( waterBed.xz / uWaterUnit * uWaterCells, uWaterTime ) * uWaterLook.w * exp( - waterDeep * 0.3 ) * smoothstep( 0.0, 0.1, waterDeep );
    waterBody = gl_FrontFacing ? waterBehind * waterThrough + waterLit * ( 1.0 - waterThrough ) : waterBehind;
    waterShore = 1.0 - smoothstep( 0.0, uWaterFoam.x * ( 0.75 + 0.25 * sin( uWaterTime * 1.3 + ( vWaterAt.x + vWaterAt.z ) * uWaterFoam.w * 0.4 ) ), waterDeep );
  }
  // Light scattered back out of a crest makes it glow against the trough.
  waterBody += waterLit * max( waterCrest, 0.0 ) * 1.2;
  float waterGrain = waterNoise( vWaterAt.xz * uWaterFoam.w + uWaterTime * vec2( 0.11, 0.07 ) ).x * 0.6 + waterNoise( vWaterAt.xz * uWaterFoam.w * 2.7 - uWaterTime * vec2( 0.09, 0.13 ) ).x * 0.4;
  // Lace, not paint: foam is solid only at the very edge and breaks into flecks away from it.
  float waterFoam = saturate( ( smoothstep( 0.72 - 0.5 * waterShore, 0.9 - 0.42 * waterShore, waterGrain ) * sqrt( waterShore )
    + smoothstep( uWaterFoam.y, 1.0, waterCrest ) * smoothstep( 0.45, 0.75, waterGrain ) ) * uWaterFoam.z );
  if ( gl_FrontFacing ) outgoingLight = mix( waterBody * ( 1.0 - waterMirror ), waterLight * 0.85, waterFoam ) + waterShine * ( 1.0 - waterFoam * 0.8 );
  // From below, the sky is seen through a bright window overhead; beyond it the surface mirrors the deep.
  else {
    vec3 waterVeil = exp( - uWaterAbsorb * length( vViewPosition ) / uWaterUnit );
    outgoingLight = mix( uWaterGlow * 0.5, waterBody, smoothstep( 0.55, 0.75, waterFacing ) ) * waterVeil + uWaterGlow * ( 1.0 - waterVeil );
  }
}`;

const span = geometry => {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  return Math.max(size.x, size.y, size.z, 1e-3);
};

/** How light fades in water of this colour: red first, then the rest, over about `clarity` metres. */
export function waterAbsorption(color, clarity) {
  const c = new THREE.Color(color), peak = Math.max(c.r, c.g, c.b, 1e-3);
  return new THREE.Vector3(...[c.r, c.g, c.b].map(channel => (0.35 - Math.log(Math.min(0.98, Math.max(0.02, channel / peak)))) / Math.max(0.05, clarity)));
}

/** Four waves fanned around a heading, each shorter and gentler than the last. */
export function waterWaves(wavelength, strength, direction = [1, 0.35]) {
  const heading = Math.atan2(direction[1], direction[0]);
  return [[0, 1, 0.2], [0.49, 0.62, 0.17], [-0.61, 0.37, 0.14], [1.06, 0.21, 0.11]].map(([turn, length, steepness]) =>
    new THREE.Vector4(Math.cos(heading + turn), Math.sin(heading + turn), steepness * Math.min(1.5, Math.max(0, strength)), wavelength * length));
}

/**
 * A water surface over `geometry` (a flat sheet lying in XZ, or a plane the
 * caller turns flat). Everything scales from the size of the sheet unless set:
 * `color` is the colour of deep water, `clarity` the metres at which the bed is
 * lost, `waves` 0 (still) to 1 (rough), `wavelength` the longest wave in metres.
 * `physical` passes further material properties through.
 */
export function waterSurface(geometry, options = {}) {
  const size = span(geometry);
  const wavelength = options.wavelength ?? Math.min(16, Math.max(0.08, size * 0.12));
  const strength = options.waves ?? (size < 6 ? 0.18 : size < 30 ? 0.35 : 0.55);
  const clarity = options.clarity ?? Math.min(8, Math.max(0.4, size * 0.25));
  const color = new THREE.Color(options.color ?? 0x0d5f6e);
  const waves = waterWaves(wavelength, strength, options.direction);
  // A wave is only raised where the sheet has enough vertices to carry it; it still shapes the light.
  // An untouched plane is cut finely enough for its waves; any other sheet is taken as it comes.
  const box = geometry.boundingBox.getSize(new THREE.Vector3()), plane = geometry.type === 'PlaneGeometry' ? geometry.parameters : null;
  const upright = plane && box.z < 1e-6 && Math.abs(box.x - plane.width) < 1e-6 && Math.abs(box.y - plane.height) < 1e-6;
  const flat = plane && box.y < 1e-6 && Math.abs(box.x - plane.width) < 1e-6 && Math.abs(box.z - plane.height) < 1e-6;
  let cell = Math.sqrt(Math.max(box.x * box.y, box.x * box.z, box.y * box.z) / Math.max(1, geometry.attributes.position.count));
  if ((upright || flat) && strength > 0) {
    const wanted = wavelength * 0.21 / 4, cut = length => Math.min(220, Math.max(1, Math.ceil(length / wanted)));
    geometry = new THREE.PlaneGeometry(plane.width, plane.height, cut(plane.width), cut(plane.height));
    if (flat) geometry.rotateX(-Math.PI / 2);
    cell = Math.max(plane.width / cut(plane.width), plane.height / cut(plane.height));
  }
  const uniforms = {
    uWaterTime: { value: 0 },
    uWaterUnit: { value: 1 },
    uWaterWaves: { value: waves },
    uWaterHeave: { value: new THREE.Vector4(...waves.map(wave => (cell <= wave.w / 4 ? 1 : 0))) },
    uWaterFrame: { value: null },
    uWaterDepth: { value: null },
    uWaterTexel: { value: new THREE.Vector2(1, 1) },
    uWaterCamera: { value: new THREE.Vector2(0.1, 1000) },
    uWaterInverse: { value: new THREE.Matrix4() },
    uWaterLive: { value: 0 },
    uWaterAbsorb: { value: waterAbsorption(color, clarity) },
    // Deep water returns only a few percent of the light that enters it.
    uWaterTint: { value: color.clone().multiplyScalar(0.2) },
    uWaterSky: { value: 1 },
    uWaterGlow: { value: new THREE.Color(0, 0, 0) },
    uWaterLook: { value: new THREE.Vector4(1 / (wavelength * 0.09), 0.1 * (options.ripples ?? 1), 0.07 * (options.refraction ?? 1), options.caustics ?? 0.8) },
    uWaterFoam: { value: new THREE.Vector4(options.shore ?? wavelength * 0.03, 0.55, options.foam ?? 0.7, 1 / (wavelength * 0.05)) },
    uWaterCells: { value: 1 / (wavelength * 0.13) },
  };
  const material = new THREE.MeshPhysicalMaterial({ color: color.clone().multiplyScalar(0.2), roughness: options.roughness ?? 0.07, metalness: 0, ior: 1.333, side: THREE.DoubleSide, ...options.physical });
  // Hidden from enumeration and kept out of userData, which must stay plain data for saving, cloning and export.
  Object.defineProperty(material, 'waterUniforms', { value: uniforms });
  material.userData.weathering = false;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SHARED}\n${VERTEX}`)
      .replace('#include <project_vertex>', PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SHARED}\n${FRAGMENT}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${NORMAL}`)
      .replace('#include <opaque_fragment>', `${SURFACE}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'water-surface';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Water';
  mesh.userData.isWaterPlane = true;
  mesh.userData.castShadow = false;
  mesh.castShadow = false;
  return mesh;
}

// Copies the frame for the surfaces to be drawn over. With the camera under a
// surface it is also the water in front of the lens: distance fades into the
// colour of the water, caustics play over whatever lies below, and shafts of
// sun hang in the haze.
const FRAME = `
uniform sampler2D tFrame;
uniform sampler2D tDepth;
uniform float uUnder;
uniform mat4 uInverse;
uniform vec3 uEye;
uniform vec3 uAbsorb;
uniform vec3 uGlow;
uniform vec3 uSun;
uniform float uLevel;
uniform float uUnit;
uniform float uTime;
uniform float uCells;
varying vec2 vUv;
${PATTERN}
void main() {
  vec4 frame = texture2D( tFrame, vUv );
  if ( uUnder > 0.5 ) {
    float raw = texture2D( tDepth, vUv ).x;
    vec4 at = uInverse * vec4( vUv * 2.0 - 1.0, raw * 2.0 - 1.0, 1.0 );
    at.xyz /= at.w;
    vec3 ray = at.xyz - uEye;
    float far = length( ray );
    ray /= max( far, 1e-5 );
    // Only the stretch of the view that is under water counts: looking up, it ends at the surface.
    float reach = ray.y > 1e-4 ? min( far, ( uLevel - uEye.y ) / ray.y ) : far;
    float deep = max( 0.0, uLevel - at.y ) / uUnit;
    vec3 lit = frame.rgb * ( 1.0 + step( at.y, uLevel ) * step( raw, 0.99999 ) * waterCaustic( at.xz / uUnit * uCells, uTime ) * 1.1 * exp( - deep * 0.25 ) );
    // Shafts gather along the water actually looked through, so something close to the lens is not striped.
    float shafts = 0.0, stride = 1.6 * uUnit;
    for ( int i = 1; i <= 5; i ++ ) {
      float end = min( reach, float( i ) * stride ), span = end - min( reach, float( i - 1 ) * stride );
      vec3 p = uEye + ray * ( end - span * 0.5 );
      vec2 top = p.xz + uSun.xz * ( uLevel - p.y ) / max( uSun.y, 0.2 );
      shafts += ( 1.0 - smoothstep( 0.0, 0.4, waterCells( top / uUnit * uCells * 0.3, uTime * 0.5 ) ) ) * exp( - ( uLevel - p.y ) / uUnit * 0.18 ) * span / stride;
    }
    vec3 through = exp( - uAbsorb * reach / uUnit );
    frame.rgb = lit * through + uGlow * ( 1.0 - through ) * ( 1.0 + shafts * 0.3 );
  }
  gl_FragColor = frame;
}`;

// Runs before the scene is drawn: takes the water out of it for this frame.
class WaterHold extends Pass {
  // The owner is not enumerable: a pass disposes every pass it can list, and these two refer to each other.
  constructor(owner) { super('WaterHold'); Object.defineProperty(this, 'owner', { value: owner }); this.needsSwap = false; }
  render() {
    const owner = this.owner;
    // A frame that was never finished must not leave its water hidden.
    for (const mesh of owner.held) mesh.visible = true;
    owner.held.length = 0; owner.lights.length = 0;
    // Found by their material each frame, so a copy of a water mesh is water too.
    gather(owner.world, owner.lights, owner.held);
    for (const mesh of owner.held) mesh.visible = false;
    owner.enabled = owner.held.length > 0;
  }
}

/**
 * Draws every water surface of `scene` over the finished frame. Add `pass.hold`
 * to the composer before the scene is rendered and the pass itself right after.
 */
export class WaterPass extends Pass {
  constructor(scene, camera) {
    super('WaterPass');
    this.world = scene; this.viewCamera = camera;
    this.needsDepthTexture = true;
    this.enabled = false;
    this.held = []; this.lights = []; this.depth = null; this.time = 0;
    this.inverse = new THREE.Matrix4();
    this.submerged = false;
    this.hold = new WaterHold(this);
    this.frame = new THREE.ShaderMaterial({
      uniforms: { tFrame: { value: null }, tDepth: { value: null }, uUnder: { value: 0 }, uInverse: { value: this.inverse }, uEye: { value: new THREE.Vector3() },
        uAbsorb: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uLevel: { value: 0 }, uUnit: { value: 1 }, uTime: { value: 0 }, uCells: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }',
      fragmentShader: FRAME, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.fullscreenMaterial = this.frame;
  }
  setDepthTexture(depthTexture) { this.depth = depthTexture; }
  render(renderer, inputBuffer, outputBuffer, deltaTime = 1 / 60) {
    const meshes = this.held.splice(0), camera = this.viewCamera, world = this.world, frame = this.frame.uniforms;
    for (const mesh of meshes) mesh.visible = true;
    this.time += Math.min(0.1, deltaTime || 0);
    // The sun, for the colour the water glows with and the slant of its shafts.
    let sun = null;
    for (const light of this.lights) { light.layers.enable(WATER_LAYER); if (light.isDirectionalLight && light.intensity > (sun?.intensity ?? 0)) sun = light; }
    const slant = sun ? sun.getWorldPosition(new THREE.Vector3()).sub(sun.target.getWorldPosition(new THREE.Vector3())).normalize() : new THREE.Vector3(0, 1, 0);
    const shone = sun ? sun.color.clone().multiplyScalar(sun.intensity * 0.22 * Math.max(0.25, slant.y)) : new THREE.Color(0, 0, 0);
    let under = null;
    if (camera && this.depth) {
      camera.updateMatrixWorld();
      this.inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      const eye = camera.getWorldPosition(frame.uEye.value), box = new THREE.Box3();
      for (const mesh of meshes) {
        const u = waterUniforms(mesh.material), unit = Math.max(1e-4, mesh.matrixWorld.getMaxScaleOnAxis());
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        u.uWaterFrame.value = inputBuffer.texture; u.uWaterDepth.value = this.depth; u.uWaterLive.value = 1;
        u.uWaterTexel.value.set(1 / outputBuffer.width, 1 / outputBuffer.height);
        u.uWaterCamera.value.set(camera.near, camera.far);
        u.uWaterInverse.value.copy(this.inverse);
        u.uWaterTime.value = this.time; u.uWaterUnit.value = unit;
        u.uWaterSky.value = Math.min(2.5, 1 / Math.max(0.2, world.environmentIntensity ?? 1));
        // Clear water lit from above glows with its own colour.
        u.uWaterGlow.value.copy(u.uWaterTint.value).multiplyScalar(8).multiply(shone.clone().addScalar(0.15));
        mesh.layers.enable(WATER_LAYER);
        if (eye.y < box.max.y && eye.x > box.min.x && eye.x < box.max.x && eye.z > box.min.z && eye.z < box.max.z && (!under || box.max.y > under.level)) under = { u, unit, level: box.max.y };
      }
    }
    this.submerged = !!under;
    frame.tFrame.value = inputBuffer.texture; frame.tDepth.value = this.depth; frame.uUnder.value = under ? 1 : 0;
    if (under) {
      frame.uAbsorb.value.copy(under.u.uWaterAbsorb.value); frame.uGlow.value.copy(under.u.uWaterGlow.value); frame.uSun.value.copy(slant);
      frame.uLevel.value = under.level; frame.uUnit.value = under.unit; frame.uTime.value = this.time; frame.uCells.value = under.u.uWaterCells.value;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer);
    renderer.render(this.scene, this.camera);
    if (!meshes.length || !camera || !this.depth) return;
    // Only the water is drawn, lit by the lights of the scene and shaded by the shadows already cast this frame.
    const mask = camera.layers.mask, background = world.background, autoClear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
    camera.layers.set(WATER_LAYER); world.background = null; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
    try {
      renderer.clearDepth();
      renderer.render(world, camera);
    } finally {
      camera.layers.mask = mask; world.background = background; renderer.autoClear = autoClear; renderer.shadowMap.autoUpdate = shadows;
      for (const mesh of meshes) { const u = waterUniforms(mesh.material); u.uWaterLive.value = 0; u.uWaterFrame.value = null; }
    }
  }
}
