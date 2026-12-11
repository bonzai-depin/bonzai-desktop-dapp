import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { hookOf, pairHook } from './gpu.js';
import { CALM_FROM, CALM_OVER, COAST_REACH, fallNodes, lensNodes, mistNodes, surfaceNodes } from './waterNodes.js';

export { CALM_FROM, CALM_OVER, COAST_REACH };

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
//
// The node renderer has no such pass. Under it a surface draws itself in the
// scene from nodes that do the same from the same uniforms (waterNodes.js),
// and what is left of the pass is the lens of a camera under water (WaterLens).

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

// The sun of what is shown, for the colour water glows with and the slant of its shafts: the way to it, and its light on the water.
function sunlight(lights) {
  let sun = null;
  for (const light of lights) if (light.isDirectionalLight && light.intensity > (sun?.intensity ?? 0)) sun = light;
  const slant = sun ? sun.getWorldPosition(new THREE.Vector3()).sub(sun.target.getWorldPosition(new THREE.Vector3())).normalize() : new THREE.Vector3(0, 1, 0);
  return { slant, shone: sun ? sun.color.clone().multiplyScalar(sun.intensity * 0.22 * Math.max(0.25, slant.y)) : new THREE.Color(0, 0, 0) };
}
// Clear water lit from above glows with its own colour.
const glowing = (into, tint, shone) => into.copy(tint).multiplyScalar(8).multiply(shone.clone().addScalar(0.15));
// The scene dims its sky light to balance shade; a mirror shows the sky as it is.
const skyGain = world => Math.min(2.5, 1 / Math.max(0.2, world?.environmentIntensity ?? 1));
// How high the surface of `mesh` stands over `eye`, when the eye is under it; `box` is scratch. Null when it is not.
// The box of a stream that comes down a slope holds the whole hillside under it: nobody is under water there.
function levelOver(mesh, eye, box) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
  return waterUniforms(mesh.material).uWaterFlow.value.w < .5 && eye.y < box.max.y && eye.x > box.min.x && eye.x < box.max.x && eye.z > box.min.z && eye.z < box.max.z ? box.max.y : null;
}
// What the pass works out for every surface each frame, for nodes, which draw a surface without it. The sun is looked for once a frame.
const suns = new WeakMap();
// GLSL wants its numbers as floats.
const glsl = n => Number(n).toFixed(4);
const live = tint => ({
  unit: object => Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis()),
  sky: skyGain,
  glow(world, into) {
    if (!world) return;
    const stamp = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let found = suns.get(world);
    if (!found || stamp - found.stamp > 4) { const lights = []; gather(world, lights, []); suns.set(world, found = { stamp, ...sunlight(lights) }); }
    glowing(into, tint, found.shone);
  },
});

const SHARED = `
uniform float uWaterTime;
uniform float uWaterUnit;      // world metres per metre of water: a model shown at a tenth of its size has small waves too
uniform vec4 uWaterWaves[ 4 ]; // direction x, direction z, steepness, wavelength
varying vec3 vWaterAt;         // on the still surface, in the water's own metres
varying vec3 vWaterWorld;      // on the moving one, in the world`;

const VERTEX = `
uniform vec4 uWaterHeave;
uniform sampler2D uWaterBedMap;
uniform vec4 uWaterBedBox;
uniform vec4 uWaterFoam;
uniform vec3 uWaterAcross;
uniform vec3 uWaterAlong;
// 1 where the sheet must lie still: at the rim of an open sea, so the far water joins it without a step. Absent, it reads 0.
attribute float waterStill;
varying float vWaterStill;
varying vec2 vWaterOn;         // where on the sheet, along the two directions it lies in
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
// The swell dies down as the bed comes up under it, to nothing where there is land: no crest ever rises through the
// ground (the map of the bed, soundWater; a water not sounded heaves everywhere).
float waterCalm = 1.0;
vec2 waterSoundAt = ( vWaterAt.xz * uWaterUnit - uWaterBedBox.xy ) * uWaterBedBox.zw;
if ( uWaterBedBox.z > 0.0 && waterSoundAt.x >= 0.0 && waterSoundAt.y >= 0.0 && waterSoundAt.x <= 1.0 && waterSoundAt.y <= 1.0 ) {
  float waterHigh = 0.0;
  for ( int i = 0; i < 4; i ++ ) waterHigh += uWaterWaves[ i ].z * uWaterWaves[ i ].w / 6.2831853 * uWaterHeave[ i ];
  waterCalm = clamp( ( textureLod( uWaterBedMap, waterSoundAt, 0.0 ).r * 2.0 * uWaterFoam.y - ${glsl(CALM_FROM)} ) / max( ${glsl(CALM_OVER)} * waterHigh, 1e-4 ), 0.0, 1.0 );
}
for ( int i = 0; i < 4; i ++ ) waterWorld.xyz += waterWave( uWaterWaves[ i ], vWaterAt, uWaterTime ) * uWaterHeave[ i ] * uWaterUnit * ( 1.0 - waterStill ) * waterCalm;
vWaterWorld = waterWorld.xyz;
vWaterStill = waterStill;
vWaterOn = vec2( dot( transformed, uWaterAcross ), dot( transformed, uWaterAlong ) );
mvPosition = viewMatrix * waterWorld;
gl_Position = projectionMatrix * mvPosition;`;

const PATTERN = `
// Neither has a sine in it: the same on every graphics card, and no bands far from the middle of the scene.
float waterHash( vec2 p ) {
  vec3 q = fract( p.xyx * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
vec2 waterTilt( vec2 p ) {
  vec3 q = fract( p.xyx * vec3( 0.1031, 0.1030, 0.0973 ) );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.xx + q.yz ) * q.zy ) * 2.0 - 1.0;
}
// Noise with its slope: x is the height, 0 to 1 and a half on average, yz how it changes. Each corner of the grid gives a
// tilt and not a height, so its hills and hollows lie across the grid instead of along it: no square shows in the water.
vec3 waterNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ), du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
  vec2 ga = waterTilt( i ), gb = waterTilt( i + vec2( 1.0, 0.0 ) ), gc = waterTilt( i + vec2( 0.0, 1.0 ) ), gd = waterTilt( i + vec2( 1.0, 1.0 ) );
  float a = dot( ga, f ), b = dot( gb, f - vec2( 1.0, 0.0 ) ), c = dot( gc, f - vec2( 0.0, 1.0 ) ), d = dot( gd, f - vec2( 1.0, 1.0 ) ), k = a - b - c + d;
  return vec3( clamp( 0.5 + 1.3 * ( a + ( b - a ) * u.x + ( c - a ) * u.y + k * u.x * u.y ), 0.0, 1.0 ),
    1.3 * ( ga + ( gb - ga ) * u.x + ( gc - ga ) * u.y + ( ga - gb - gc + gd ) * u.x * u.y + du * ( vec2( b - a, c - a ) + k * u.yx ) ) );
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
}
// Foam is a raft of bubbles: white along the walls between them, all white where it is thick (\`full\` near 1), and
// opening into a net and then into scattered rags as it thins. It is never a stain of one tone.
// \`fine\` is how much of a bubble one pixel covers: past a bubble to the pixel the net is given as the white it adds up to,
// so foam seen from far off is a pale band and not a crawl of sparks.
float waterLace( vec2 p, float t, float full, float fine ) {
  vec3 swirl = waterNoise( p * 0.31 + t * vec2( 0.04, - 0.03 ) );
  // Large bubbles with small ones between them.
  vec2 q = p + swirl.yz * 0.9;
  float net = min( waterCells( q, t * 0.5 ), waterCells( q * 2.7 + 4.1, t * 0.8 + 1.7 ) * 0.55 + 0.02 );
  float walls = max( 1.0 - smoothstep( 0.02 + 0.16 * full * full, 0.08 + 0.5 * full, net ), smoothstep( 0.7, 1.0, full ) );
  float rags = smoothstep( 0.55 - 0.7 * full, 0.75 - 0.5 * full, swirl.x * 0.6 + waterNoise( p * 1.3 - t * 0.07 ).x * 0.4 );
  return mix( walls * rags, full * sqrt( full ), smoothstep( 0.5, 1.6, fine ) );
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
uniform vec4 uWaterFoam; // shore width, how deep the swell starts to break (0: it never does), amount, grain per metre
uniform float uWaterCells;
uniform vec4 uWaterBed;         // a bed that is supposed: its colour, and its scale in metres (above 0 a shelf falling away from land, below 0 a basin under the sheet)
uniform vec4 uWaterShapes[ 4 ]; // what the bed is measured from: centre on the sheet, then a radius, or two half sides
uniform vec4 uWaterTurns[ 4 ];  // the direction of the first side, and 1 when the shape is in use
uniform vec4 uWaterChurn[ 4 ];  // where water falls into the sheet: the spot on it, how far the white spreads, and how white
uniform vec4 uWaterChurnLine[ 4 ];  // the line it lands along: its direction on the sheet and half its length
uniform sampler2D uWaterBedMap; // the bed of a water with surf, seen from above: how deep (red, to twice the depth it breaks at) and how steep (green, to a rise of 2 in 1)
uniform vec4 uWaterBedBox;      // where that map lies in the world (x, z), and 1 over its size; all 0 until the bed is sounded
uniform vec4 uWaterFlow;        // a stream: its velocity over the ground (x, z), how white it runs (0 to 1), and 1 when the sheet lies on a slope
varying float vWaterStill;
varying vec2 vWaterOn;
float waterCrest = 0.0;
// The way the sheet faces: straight up, but for a stream that comes down a slope.
vec3 waterLie = vec3( 0.0, 1.0, 0.0 );
// Metres from the nearest shape: negative inside it, and very far when there is none.
float waterAway( vec2 at ) {
  float away = 1e5;
  for ( int i = 0; i < 4; i ++ ) {
    vec4 shape = uWaterShapes[ i ], turn = uWaterTurns[ i ];
    if ( turn.z < 0.5 ) continue;
    vec2 p = at - shape.xy, q = abs( vec2( dot( p, turn.xy ), dot( p, vec2( - turn.y, turn.x ) ) ) ) - shape.zw;
    away = min( away, shape.w > 0.0 ? length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) : length( p ) - shape.z );
  }
  return away;
}
// Seen from above or from below is a matter of where the eye is, not of which way a triangle was wound:
// a sheet laid upside down by its author is still water looked down on.
#define waterTop ( dot( cameraPosition - vWaterWorld, waterLie ) > 0.0 )
${PATTERN}
// Distance in front of the camera for a value read from the depth buffer.
float waterViewDepth( float depth ) {
  float near = uWaterCamera.x, far = uWaterCamera.y;
  return isOrthographic ? near + depth * ( far - near ) : near * far / ( far - ( far - near ) * depth );
}`;

// The surface normal: waves first, then ripples. Both thin out before they are smaller than a pixel,
// so a sea seen to the horizon settles into a sheen instead of breaking into stripes.
const NORMAL = `
{
  if ( uWaterFlow.w > 0.5 ) { waterLie = inverseTransformDirection( normal, viewMatrix ); if ( waterLie.y < 0.0 ) waterLie = - waterLie; }
  vec3 waterAcross = vec3( 1.0, 0.0, 0.0 ), waterAlong = vec3( 0.0, 0.0, 1.0 );
  float waterRise = 0.0, waterSteep = 0.0, waterFoot = length( fwidth( vWaterAt.xz ) ), waterLost = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    vec4 w = uWaterWaves[ i ];
    float waterSeen = 1.0 - smoothstep( 0.12, 0.4, waterFoot / w.w );
    waterLost += ( 1.0 - waterSeen ) * w.z;
    // Open water runs in groups, not in ranks: seen from far enough to show the pattern, each train swells and dies away in patches.
    waterSeen *= mix( 1.0, 0.3 + 1.4 * waterNoise( vWaterAt.xz / ( w.w * 6.0 ) + float( i ) * 13.7 + uWaterTime * 0.02 ).x, smoothstep( 0.008, 0.05, waterFoot / w.w ) );
    float k = 6.2831853 / w.w, f = k * ( dot( w.xy, vWaterAt.xz ) - sqrt( 9.81 / k ) * uWaterTime ), s = w.z * sin( f ) * waterSeen, c = w.z * cos( f ) * waterSeen;
    waterAcross += vec3( - w.x * w.x * s, w.x * c, - w.x * w.y * s );
    waterAlong += vec3( - w.x * w.y * s, w.y * c, - w.y * w.y * s );
    waterRise += s; waterSteep += w.z;
  }
  waterCrest = waterSteep > 0.0 ? waterRise / waterSteep : 0.0;
  vec3 waterUp = normalize( cross( waterAlong, waterAcross ) );
  // A stream carries its ripples with it.
  vec2 waterP = ( vWaterAt.xz - uWaterFlow.xy * uWaterTime ) * uWaterLook.x, waterSlope = vec2( 0.0 );
  float waterPixel = length( fwidth( vWaterAt.xz ) ) * uWaterLook.x, waterKept = 0.0, waterScale = 1.0;
  // Each finer set of ripples is turned against the last (by the angle of a 3-4-5 triangle), so no two run the same way.
  vec2 waterTurn = vec2( 1.0, 0.0 );
  for ( int i = 0; i < 4; i ++ ) {
    float keep = 1.0 - smoothstep( 0.2, 0.6, waterPixel * waterScale );
    vec2 drift = vec2( cos( float( i ) * 2.4 + 0.5 ), sin( float( i ) * 2.4 + 0.5 ) ) * uWaterTime * ( 0.35 + 0.2 * float( i ) );
    vec2 lean = waterNoise( vec2( waterTurn.x * waterP.x - waterTurn.y * waterP.y, waterTurn.y * waterP.x + waterTurn.x * waterP.y ) * waterScale + drift + float( i ) * 19.7 ).yz;
    waterSlope += vec2( waterTurn.x * lean.x + waterTurn.y * lean.y, waterTurn.x * lean.y - waterTurn.y * lean.x ) * keep;
    waterKept += keep; waterScale *= 2.03;
    waterTurn = vec2( 0.8 * waterTurn.x - 0.6 * waterTurn.y, 0.6 * waterTurn.x + 0.8 * waterTurn.y );
  }
  waterUp = normalize( waterUp - vec3( waterSlope.x, 0.0, waterSlope.y ) * uWaterLook.y + waterLie - vec3( 0.0, 1.0, 0.0 ) );
  // The back of a wave seen at a glance would mirror what is under the horizon, which is the ground of the sky's picture and
  // not the sea. It mirrors the horizon instead: the facet is turned just far enough to do so.
  if ( waterTop ) {
    vec3 waterEye = normalize( cameraPosition - vWaterWorld ), waterBack = reflect( - waterEye, waterUp );
    if ( waterBack.y < 0.04 ) { waterBack.y = 0.04; waterUp = normalize( waterEye + normalize( waterBack ) ); }
  }
  // Ripples too small to draw still scatter the sun: the glint widens instead of flickering.
  roughnessFactor = min( 1.0, roughnessFactor + ( 4.0 - waterKept ) * 0.05 + waterLost * 0.25 );
  normal = normalize( ( viewMatrix * vec4( waterUp, 0.0 ) ).xyz );
  if ( ! waterTop ) normal = - normal;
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
  float waterShore = 0.0, waterSurf = 0.0, waterFace = 0.0;
  {
    vec2 waterUv = gl_FragCoord.xy * uWaterTexel;
    float waterSelf = vViewPosition.z, waterRaw = texture2D( uWaterDepth, waterUv ).x, waterScene = waterViewDepth( waterRaw );
    // Whatever stands in front of the water hides it.
    if ( waterScene < waterSelf - 0.02 * uWaterUnit ) discard;
    vec3 waterFlat = ( viewMatrix * vec4( waterTop ? waterLie : - waterLie, 0.0 ) ).xyz;
    vec2 waterBent = waterUv + ( normal.xy - waterFlat.xy ) * uWaterLook.z * min( 1.0, ( waterScene - waterSelf ) / uWaterUnit ) / ( 1.0 + waterSelf * 0.2 / uWaterUnit );
    float waterRawBent = texture2D( uWaterDepth, waterBent ).x, waterSceneBent = waterViewDepth( waterRawBent );
    // Never bend the view onto something in front of the surface.
    if ( waterSceneBent < waterSelf ) { waterBent = waterUv; waterRawBent = waterRaw; waterSceneBent = waterScene; }
    vec3 waterBehind = texture2D( uWaterFrame, waterBent ).rgb;
    vec4 waterBed = uWaterInverse * vec4( waterBent * 2.0 - 1.0, waterRawBent * 2.0 - 1.0, 1.0 );
    waterBed.xyz /= waterBed.w;
    float waterDeep = max( 0.0, vWaterWorld.y - waterBed.y ) / uWaterUnit;
    // Light comes down through the surface: it plays over what faces up, and a wall under water is not striped down its length.
    vec3 waterLay = cross( dFdx( waterBed.xyz ), dFdy( waterBed.xyz ) );
    float waterLaid = dot( waterLay, waterLay ) > 0.0 ? smoothstep( 0.2, 0.55, abs( normalize( waterLay ).y ) ) : 1.0;
    float waterPath = ( waterSceneBent - waterSelf ) * length( vViewPosition ) / max( waterSelf, 0.001 ) / uWaterUnit;
    vec2 waterFloor = waterBed.xz / uWaterUnit;
    if ( uWaterBed.w > 0.0 ) {
      // Sand falls away from the shore of whatever stands in this water, gently and then steeply.
      // It is seen wherever nothing real lies nearer the surface, and the water hides it as it deepens.
      // Measured from the coast as it was sounded, where it was (soundWater); from the shapes the bed was supposed from elsewhere.
      float waterOff = waterAway( vWaterOn );
      vec2 waterCoastAt = ( vWaterAt.xz * uWaterUnit - uWaterBedBox.xy ) * uWaterBedBox.zw;
      if ( uWaterBedBox.z > 0.0 && waterCoastAt.x >= 0.0 && waterCoastAt.y >= 0.0 && waterCoastAt.x <= 1.0 && waterCoastAt.y <= 1.0 ) {
        vec4 waterCoast = texture2D( uWaterBedMap, waterCoastAt );
        if ( waterCoast.a > 0.5 ) waterOff = waterCoast.b * ${glsl(COAST_REACH)};
      }
      float waterOut = max( 0.0, waterOff ) / uWaterBed.w, waterShelf = uWaterBed.w * ( 0.1 * waterOut + 0.24 * waterOut * waterOut );
      if ( waterShelf < waterDeep ) { waterDeep = waterShelf; waterPath = waterShelf / max( 0.3, waterFacing ); waterFloor = vWaterAt.xz * 1.6; waterLaid = 1.0; waterBehind = uWaterBed.rgb * waterLight * 0.8; }
    } else if ( uWaterBed.w < 0.0 ) {
      // A sheet laid on the ground has no depth under it: a basin is supposed there, shelving in from the banks.
      float waterIn = waterAway( vWaterOn ), waterDug = waterIn > 9e4 ? - uWaterBed.w : - uWaterBed.w * ( 1.0 - exp( 1.2 * min( 0.0, waterIn ) / - uWaterBed.w ) );
      waterDeep = max( waterDeep, waterDug ); waterPath = max( waterPath, waterDug / max( 0.3, waterFacing ) );
    }
    // Towards the rim of an open sea the bed is lost and the shore with it, so nothing ends where the far water begins.
    vec3 waterThrough = exp( - uWaterAbsorb * waterPath ) * ( 1.0 - vWaterStill );
    waterBehind *= 1.0 + waterCaustic( waterFloor * uWaterCells, uWaterTime ) * uWaterLook.w * waterLaid * exp( - waterDeep * 0.3 ) * smoothstep( 0.0, 0.1, waterDeep );
    waterBody = waterTop ? waterBehind * waterThrough + waterLit * ( 1.0 - waterThrough ) : waterBehind;
    waterShore = ( 1.0 - smoothstep( 0.0, uWaterFoam.x * ( 0.75 + 0.25 * sin( uWaterTime * 1.3 + ( vWaterAt.x + vWaterAt.z ) * uWaterFoam.w * 0.4 ) ), waterDeep ) ) * ( 1.0 - vWaterStill );
    // A swell breaks where the ground shoals under it, and nowhere else: lines of foam that follow the shore in, one
    // behind another, each white at its front and trailing off behind, and washing up the land when it gets there.
    // Open water does not break, nor water over a level bed, nor a wave that meets a wall. How deep the water is
    // under a spot, and how steeply its bed shelves there, is read from a map of the bed made once from above (soundWater):
    // what the eye sees through the surface lies further off than the spot it is seen through, the more so the flatter
    // the look, and would put the surf of a beach looked along in the wrong place or nowhere.
    vec2 waterOnMap = ( vWaterAt.xz * uWaterUnit - uWaterBedBox.xy ) * uWaterBedBox.zw;
    if ( uWaterFoam.y > 0.0 && uWaterBedBox.z > 0.0 && waterOnMap.x >= 0.0 && waterOnMap.y >= 0.0 && waterOnMap.x <= 1.0 && waterOnMap.y <= 1.0 ) {
      vec2 waterSounded = texture2D( uWaterBedMap, waterOnMap ).rg;
      float waterSound = waterSounded.r * 2.0 * uWaterFoam.y, waterShoal = waterSounded.g * 2.0;
      float waterBreaks = smoothstep( 0.012, 0.05, waterShoal ) * ( 1.0 - smoothstep( 0.7, 1.4, waterShoal ) ) * ( 1.0 - vWaterStill );
      float waterIn = waterSound / uWaterFoam.y, waterNear = 1.0 - smoothstep( 0.5, 1.0, waterIn );
      // One comes in for every two of the swell, sooner here and later there along the beach.
      float waterBeat = uWaterTime * 0.5 * sqrt( 1.5613 / uWaterWaves[ 0 ].w ) + waterNoise( vWaterAt.xz * uWaterFoam.w * 0.045 + uWaterTime * 0.013 ).x * 1.6;
      // Its front is ragged: no wave breaks along a ruled line.
      float waterRoll = fract( waterIn * 2.2 + waterBeat + ( waterNoise( vWaterAt.xz * uWaterFoam.w * 0.5 + uWaterTime * 0.05 ).x - 0.5 ) * 0.16 );
      // Behind its front the broken water thins out; what is left of the last one still lies on the shallows when the next comes.
      waterSurf = max( 1.0 - smoothstep( 0.0, 0.6, waterRoll ), 0.22 * waterNear ) * waterNear * waterBreaks;
      // The face of the wave, ahead of its foam, is steep and darker for it.
      waterFace = smoothstep( 0.86, 1.0, waterRoll ) * waterNear * waterBreaks;
      float waterWash = pow( 1.0 - fract( waterBeat ), 3.0 );
      waterShore = max( waterShore, ( 1.0 - smoothstep( 0.0, uWaterFoam.x * ( 0.6 + 1.2 * waterWash ), waterSound ) ) * ( 0.45 + 0.55 * waterWash ) * ( 1.0 - vWaterStill ) );
    }
  }
  // Light scattered back out of a crest makes it glow against the trough.
  waterBody += waterLit * max( waterCrest, 0.0 ) * 1.2;
  waterBody *= 1.0 - 0.3 * waterFace;
  vec2 waterRun = vWaterAt.xz - uWaterFlow.xy * uWaterTime;
  // Under a waterfall the water is white with air: all foam at the foot, breaking into lace as it spreads, in rings that run outwards.
  for ( int i = 0; i < 4; i ++ ) {
    vec4 waterFell = uWaterChurn[ i ];
    if ( waterFell.z <= 0.0 ) continue;
    // A fall lands along a line, as wide as it is: the water is white all along it.
    vec2 waterFrom = vWaterOn - waterFell.xy;
    vec4 waterLanded = uWaterChurnLine[ i ];
    waterFrom -= waterLanded.xy * clamp( dot( waterFrom, waterLanded.xy ), - waterLanded.z, waterLanded.z );
    float waterOut = length( waterFrom ) / waterFell.z;
    waterShore = max( waterShore, waterFell.w * ( 1.0 - smoothstep( 0.3, 1.0, waterOut ) ) * ( 0.86 + 0.14 * sin( waterOut * 19.0 - uWaterTime * 3.2 ) ) );
  }
  // Lace, not paint: foam is solid only where it is thickest and opens into a net of bubbles away from there. There is
  // none on open water: a crest out at sea glows, and breaks only where it comes to land.
  float waterWhite = max( waterShore, waterSurf ), waterFoam = 0.0;
  float waterFine = length( fwidth( vWaterAt.xz ) ) * uWaterFoam.w;
  if ( waterWhite > 0.002 ) waterFoam = saturate( waterLace( waterRun * uWaterFoam.w, uWaterTime, waterWhite, waterFine ) * sqrt( waterWhite ) * mix( uWaterFoam.z, 1.0, waterSurf ) );
  if ( uWaterFlow.z > 0.0 ) {
    // White water: air drawn into a fast stream runs down it in streaks, long the way it flows and narrow across.
    vec2 waterWay = normalize( uWaterFlow.xy ), waterLane = vec2( dot( waterRun, waterWay ), dot( vWaterAt.xz, vec2( - waterWay.y, waterWay.x ) ) ) * uWaterFoam.w;
    float waterStreak = waterNoise( waterLane * vec2( 0.12, 0.9 ) ).x * 0.6 + waterNoise( waterLane * vec2( 0.31, 2.3 ) + 9.1 ).x * 0.4;
    waterFoam = saturate( waterFoam + smoothstep( 0.66 - 0.3 * uWaterFlow.z, 0.86 - 0.12 * uWaterFlow.z, waterStreak ) * uWaterFlow.z * uWaterFoam.z * ( 1.0 - vWaterStill ) );
  }
  if ( waterTop ) outgoingLight = mix( waterBody * ( 1.0 - waterMirror ), waterLight * 0.92, waterFoam ) + waterShine * ( 1.0 - waterFoam * 0.8 );
  // From below, the sky is seen through a bright window overhead; beyond it the surface mirrors the deep.
  else {
    vec3 waterVeil = exp( - uWaterAbsorb * length( vViewPosition ) / uWaterUnit );
    outgoingLight = mix( uWaterGlow * 0.5, waterBody, smoothstep( 0.55, 0.75, waterFacing ) ) * waterVeil + uWaterGlow * ( 1.0 - waterVeil );
  }
}`;

/**
 * How deep the water is where its swell starts to break, in the water's own
 * metres; 0 for water that never does. Surf needs a swell and room for it to
 * gather: a sea has it, where a pond, a canal, a marsh or a stream only laps
 * at its banks. `surf` says otherwise: a depth, or false for none.
 */
export function surfDepth(options = {}, { size = 0, wavelength = 1, strength = 0 } = {}) {
  if (options.surf === false || options.flow) return 0;
  if (typeof options.surf === 'number') return Math.max(0, options.surf);
  return options.surf === true || (size >= 30 && strength >= .3) ? wavelength * .09 : 0;
}

/** How many cells a side the map of a bed has. */
export const BED_CELLS = 256;

const bedMap = () => {
  // Red: how deep; green: how steep; blue: how far from the coast (COAST_REACH); alpha: whether the coast was found.
  const map = new THREE.DataTexture(new Uint8Array(BED_CELLS * BED_CELLS * 4).fill(255).map((v, i) => (i % 4 === 3 ? 0 : v)), BED_CELLS, BED_CELLS, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.magFilter = map.minFilter = THREE.LinearFilter; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping; map.generateMipmaps = false; map.colorSpace = THREE.NoColorSpace;
  map.needsUpdate = true;
  return map;
};

// The distance from each of `n` by `n` cells over `box` to the nearest one `dry(x, z)` says is land, in the water's
// own metres (`unit` world metres each), exactly: two passes of the lower envelope of parabolas, by rows then by
// columns (Felzenszwalb and Huttenlocher). Null when no cell is land.
function coastFrom(n, box, unit, dry) {
  const dx = box.size[0] / n / unit, dz = box.size[1] / n / unit, far = 1e20, field = new Float64Array(n * n);
  let any = false;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const land = dry(box.min[0] + (i + .5) / n * box.size[0], box.min[1] + (j + .5) / n * box.size[1]);
    field[j * n + i] = land ? 0 : far; any ||= land;
  }
  if (!any) return null;
  const line = new Float64Array(n), out = new Float64Array(n), hull = new Int32Array(n), edges = new Float64Array(n + 1);
  const pass = (step, along, across) => {
    for (let k = 0; k < n; k++) {
      for (let q = 0; q < n; q++) line[q] = field[along(k, q)];
      let top = 0; hull[0] = 0; edges[0] = -Infinity; edges[1] = Infinity;
      for (let q = 1; q < n; q++) {
        if (line[q] >= far) continue;
        while (true) {
          const r = hull[top], meet = ((line[q] + (q * step) ** 2) - (line[r] + (r * step) ** 2)) / (2 * step * step * (q - r));
          if (line[r] >= far || meet <= edges[top]) { if (top === 0) { hull[0] = q; edges[1] = Infinity; break; } top--; continue; }
          top++; hull[top] = q; edges[top] = meet; edges[top + 1] = Infinity; break;
        }
      }
      if (line[hull[0]] >= far) { for (let q = 0; q < n; q++) out[q] = far; }
      else for (let q = 0, h = 0; q < n; q++) { while (edges[h + 1] < q) h++; const r = hull[h]; out[q] = line[r] + ((q - r) * step) ** 2; }
      for (let q = 0; q < n; q++) field[along(k, q)] = out[q];
    }
  };
  pass(dx, (j, i) => j * n + i);
  pass(dz, (i, j) => j * n + i);
  const coast = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) coast[k] = Math.sqrt(field[k]);
  return coast;
}

/**
 * Sounds the bed of a water that has surf, so its swell breaks where the
 * ground really shoals, seen from anywhere. `heightAt(x, z)` gives the height
 * of the land at a place in the world, or nothing where there is none, and
 * `box` ({ min: [x, z], size: [x, z] }) the stretch of the world to sound:
 * the water's shores, with room off them for the swell to gather. The map
 * keeps, for each cell, how far the bed lies under the still surface, up to
 * twice the depth the swell starts to break at, and how steeply it shelves.
 * Land above the water is depth 0, and a bed that is supposed (supposeBed)
 * counts where nothing real lies nearer the surface, as it does to the eye.
 * It also keeps how far each cell lies from the coast, so a supposed shelf
 * shelves away from the land as its shore really runs and not from the shapes
 * it was supposed from: `coastAt(x, z)` gives the height of what counts as
 * coast (the ground, not a boat or a pier), and is `heightAt` when not given.
 * Call it again when the land has changed. Returns false for a water that
 * has no surf, which keeps no map.
 */
export function soundWater(water, box, heightAt, coastAt = heightAt) {
  const uniforms = waterUniforms(water?.material), map = uniforms?.uWaterBedMap?.value;
  if (!map || !(uniforms.uWaterFoam.value.y > 0) || !(box?.size?.[0] > 0) || !(box.size[1] > 0) || typeof heightAt !== 'function') return false;
  water.updateWorldMatrix(true, false);
  if (!water.geometry.boundingBox) water.geometry.computeBoundingBox();
  const n = map.image.width, data = map.image.data, unit = Math.max(1e-6, water.matrixWorld.getMaxScaleOnAxis());
  const level = new THREE.Box3().copy(water.geometry.boundingBox).applyMatrix4(water.matrixWorld).max.y, reach = uniforms.uWaterFoam.value.y * 2 * unit;
  // A shelf of sand supposed off the shores, as the surface draws it: `SURFACE`, to the same numbers.
  const bed = uniforms.uWaterBed.value.w, shapes = uniforms.uWaterShapes.value, turns = uniforms.uWaterTurns.value;
  const into = new THREE.Matrix4().copy(water.matrixWorld).invert(), across = uniforms.uWaterAcross.value, along = uniforms.uWaterAlong.value, spot = new THREE.Vector3();
  const awayAt = (x, z) => {
    spot.set(x, level, z).applyMatrix4(into);
    const onX = spot.dot(across), onY = spot.dot(along);
    let away = 1e5;
    for (let k = 0; k < 4; k++) {
      const shape = shapes[k], turn = turns[k];
      if (turn.z < .5) continue;
      const px = onX - shape.x, py = onY - shape.y, qx = Math.abs(px * turn.x + py * turn.y) - shape.z, qy = Math.abs(py * turn.x - px * turn.y) - shape.w;
      away = Math.min(away, shape.w > 0 ? Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) : Math.hypot(px, py) - shape.z);
    }
    return away;
  };
  // How far each cell lies from the coast, in the water's own metres: the land that stands out of the still water, as
  // its waterline really runs. Null when none does, and the shapes the shelf was supposed from are kept.
  const coast = coastFrom(n, box, unit, (x, z) => { const high = coastAt(x, z); return Number.isFinite(high) && high >= level; });
  const offAt = (x, z, i, j) => (coast ? coast[j * n + i] : awayAt(x, z));
  const shelfAt = (x, z, i, j) => { const out = Math.max(0, offAt(x, z, i, j)) / bed; return bed * (.1 * out + .24 * out * out) * unit; };
  // A sheet laid on the ground has the basin that was supposed under it: the lawn a hand under its surface is what it
  // was laid on, not its bed, and a lake is not one shoal from bank to bank.
  const dugAt = (x, z) => { const away = awayAt(x, z); return (away > 9e4 ? -bed : -bed * (1 - Math.exp(1.2 * Math.min(0, away) / -bed))) * unit; };
  let deep = new Float32Array(n * n), next = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = box.min[0] + (i + .5) / n * box.size[0], z = box.min[1] + (j + .5) / n * box.size[1], high = heightAt(x, z);
    const real = Number.isFinite(high) ? Math.min(reach, Math.max(0, level - high)) : reach;
    deep[j * n + i] = bed > 0 ? Math.min(real, shelfAt(x, z, i, j)) : bed < 0 && real > 0 ? Math.min(reach, Math.max(real, dugAt(x, z))) : real;
  }
  // A bed laid in triangles and read in cells comes out in steps: it is evened out, twice, so the surf runs in lines and not in stairs.
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let sum = 0, count = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) { sum += deep[b * n + a]; count++; }
      next[j * n + i] = sum / count;
    }
    [deep, next] = [next, deep];
  }
  const dx = box.size[0] / n, dz = box.size[1] / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = j * n + i, l = deep[j * n + Math.max(0, i - 1)], r = deep[j * n + Math.min(n - 1, i + 1)], d = deep[Math.max(0, j - 1) * n + i], u = deep[Math.min(n - 1, j + 1) * n + i];
    const steep = Math.hypot((r - l) / (dx * (i > 0 && i < n - 1 ? 2 : 1)), (u - d) / (dz * (j > 0 && j < n - 1 ? 2 : 1)));
    data[at * 4] = Math.round(255 * deep[at] / reach);
    data[at * 4 + 1] = Math.round(255 * Math.min(1, steep / 2));
    data[at * 4 + 2] = coast ? Math.round(255 * Math.min(1, coast[at] / COAST_REACH)) : 255;
    data[at * 4 + 3] = coast ? 255 : 0;
  }
  map.needsUpdate = true;
  uniforms.uWaterBedBox.value.set(box.min[0], box.min[1], 1 / box.size[0], 1 / box.size[1]);
  return true;
}

/**
 * How far apart the vertices of a sheet `size` metres across have to be for
 * its waves to be raised and not only drawn in the light: a quarter of the
 * shortest wave. `wavelength` is the longest, when the caller has set one.
 */
export const waterCell = (size, wavelength = Math.min(16, Math.max(0.08, size * 0.12))) => wavelength * 0.21 / 4;

const span = geometry => {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  return Math.max(size.x, size.y, size.z, 1e-3);
};

/**
 * The sheet a water helper is to cover, however a scene handed it over. The
 * helpers are documented as taking a geometry, and a scene written by a model
 * does not always pass one: it passes the mesh it put the sheet on (turned
 * flat and moved to the water level), a width and a depth, or the options
 * alone. Each of those says plainly enough what was meant, and none of them
 * is worth a scene that fails to build.
 *
 * Returns `geometry`, the `options` (every plain object given, merged) and
 * `place(mesh)`, which puts the water made from it where the scene meant it:
 * in the stead of the mesh given, or flat at `options.y`.
 */
export function waterSheet(...given) {
  let geometry = null, stead = null, among = null;
  const sizes = [], options = {};
  for (const item of given) {
    if (item == null) continue;
    if (item.isBufferGeometry) geometry ??= item;
    else if (item.isObject3D) {
      if (stead) continue;
      among = item;
      item.traverse(node => { if (!stead && node.isMesh && node.geometry?.isBufferGeometry && node.geometry.attributes.position?.count > 0) stead = node; });
    } else if (typeof item === 'number') { if (Number.isFinite(item) && item > 0) sizes.push(item); }
    else if (typeof item === 'object' && !Array.isArray(item)) Object.assign(options, item);
  }
  if (geometry?.isBufferGeometry && !(geometry.attributes.position?.count > 0)) geometry = null;
  if (geometry) stead = among = null;
  else if (stead) geometry = stead.geometry;
  const made = !geometry;
  if (made) {
    const positive = value => (Number.isFinite(value) && value > 0 ? value : null);
    const radius = positive(options.radius), width = sizes[0] ?? positive(options.width) ?? positive(options.size) ?? 20;
    geometry = radius ? new THREE.CircleGeometry(radius, 64).rotateX(-Math.PI / 2)
      : new THREE.PlaneGeometry(width, sizes[1] ?? positive(options.depth) ?? positive(options.length) ?? width).rotateX(-Math.PI / 2);
  }
  const place = mesh => {
    if (stead) {
      // Where the sheet stood, as seen from whatever holds what was given: the water is handed back to be added there.
      among.updateWorldMatrix(true, true);
      const inside = among.parent ? among.parent.matrixWorld.clone().invert().multiply(stead.matrixWorld) : stead.matrixWorld.clone();
      inside.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.renderOrder = stead.renderOrder;
      // One surface, not two: a sheet already in the scene gives its place up.
      const holder = among.parent;
      stead.removeFromParent();
      if (holder) holder.add(mesh);
    } else if (made && Number.isFinite(options.y)) mesh.position.y = options.y;
    return mesh;
  };
  return { geometry, options, place };
}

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
 * caller turns flat; anything else is read by `waterSheet`). Everything scales from the size of the sheet unless set:
 * `color` is the colour of deep water, `clarity` the metres at which the bed is
 * lost, `waves` 0 (still) to 1 (rough), `wavelength` the longest wave in metres.
 * `physical` passes further material properties through. A stream has a
 * `flow`, its velocity over the ground as [x, z] in metres a second, which
 * carries its ripples and foam along; `rapids` (0 to 1) is how white it runs,
 * and `sloped` says the sheet comes down a slope and faces the way it lies.
 */
export function waterSurface(geometry, options = {}) {
  // Handed a mesh, a size or nothing, the sheet is worked out from that and the water put where it was meant.
  if (!geometry?.isBufferGeometry || !(geometry.attributes.position?.count > 0)) {
    const sheet = waterSheet(geometry, options);
    return sheet.place(waterSurface(sheet.geometry, sheet.options));
  }
  const size = span(geometry);
  const wavelength = options.wavelength ?? Math.min(16, Math.max(0.08, size * 0.12));
  const strength = options.waves ?? (size < 6 ? 0.18 : size < 30 ? 0.35 : 0.55);
  const clarity = options.clarity ?? Math.min(8, Math.max(0.4, size * 0.25));
  const color = new THREE.Color(options.color ?? 0x0d5f6e);
  const waves = waterWaves(wavelength, strength, options.direction);
  // A wave is only raised where the sheet has enough vertices to carry it; it still shapes the light.
  // An untouched plane is cut finely enough for its waves; any other sheet is taken as it comes.
  const box = geometry.boundingBox.getSize(new THREE.Vector3()), plane = geometry.type === 'PlaneGeometry' ? geometry.parameters : null;
  // Untouched means where and how it was made: a plane that was moved or turned over is its author's and is kept.
  const facing = geometry.attributes.normal, home = plane && geometry.boundingBox.getCenter(new THREE.Vector3()).length() <= size * 1e-6;
  const upright = home && facing?.getZ(0) > .99 && box.z < 1e-6 && Math.abs(box.x - plane.width) < 1e-6 && Math.abs(box.y - plane.height) < 1e-6;
  const flat = home && facing?.getY(0) > .99 && box.y < 1e-6 && Math.abs(box.x - plane.width) < 1e-6 && Math.abs(box.z - plane.height) < 1e-6;
  let cell = Math.sqrt(Math.max(box.x * box.y, box.x * box.z, box.y * box.z) / Math.max(1, geometry.attributes.position.count));
  if ((upright || flat) && strength > 0) {
    const wanted = waterCell(size, wavelength), cut = length => Math.min(220, Math.max(1, Math.ceil(length / wanted)));
    geometry = new THREE.PlaneGeometry(plane.width, plane.height, cut(plane.width), cut(plane.height));
    if (flat) geometry.rotateX(-Math.PI / 2);
    cell = Math.max(plane.width / cut(plane.width), plane.height / cut(plane.height));
  }
  const surf = surfDepth(options, { size, wavelength, strength });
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
    uWaterFoam: { value: new THREE.Vector4(options.shore ?? wavelength * 0.03, surf, options.foam ?? 0.7, 1 / (wavelength * 0.05)) },
    // Only a water with surf keeps a map of its bed. It is blank, and nothing breaks, until the land is there to sound (soundWater).
    uWaterBedMap: { value: surf > 0 ? bedMap() : null },
    uWaterBedBox: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWaterCells: { value: 1 / (wavelength * 0.13) },
    uWaterBed: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWaterShapes: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uWaterTurns: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(1, 0, 0, 0)) },
    uWaterAcross: { value: new THREE.Vector3(1, 0, 0) },
    uWaterAlong: { value: new THREE.Vector3(0, 0, 1) },
    uWaterChurn: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uWaterChurnLine: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uWaterFlow: { value: new THREE.Vector4(options.flow?.[0] ?? 0, options.flow?.[1] ?? 0, options.flow && Math.hypot(options.flow[0], options.flow[1]) > 0 ? Math.min(1, Math.max(0, options.rapids ?? 0)) : 0, options.sloped ? 1 : 0) },
    // Read by nodes only: 1 while the lens of a camera under water lays the water's haze over the whole frame, this surface with it.
    uWaterVeiled: { value: 0 },
  };
  const material = new THREE.MeshPhysicalMaterial({ color: color.clone().multiplyScalar(0.2), roughness: options.roughness ?? 0.07, metalness: 0, ior: 1.333, side: THREE.DoubleSide, ...options.physical });
  // Hidden from enumeration and kept out of userData, which must stay plain data for saving, cloning and export.
  Object.defineProperty(material, 'waterUniforms', { value: uniforms });
  material.userData.weathering = false;
  const under = hookOf(material);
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
  surfaceNodes(material, uniforms, live(uniforms.uWaterTint.value));
  pairHook(material, under);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Water';
  mesh.userData.isWaterPlane = true;
  mesh.userData.castShadow = false;
  mesh.castShadow = false;
  return mesh;
}

const FALL_VERTEX = `
uniform vec3 uFallLip;
uniform vec3 uFallDown;
uniform vec3 uFallAcross;
uniform vec4 uFallOut;   // the way it is thrown clear of the rock, in the sheet's own coordinates, and how fast it leaves the lip (metres a second)
uniform vec4 uFallSize;
// 0 for the water against the rock, up to 1 for what falls furthest out. Absent, it reads 0.
attribute float fallLayer;
varying vec2 vFallOn;    // across from the middle, and down from the lip, in the sheet's own metres
varying float vFallLayer;
varying vec3 vFallSide;  // the way across the sheet, as the eye sees it`;

// Where a vertex of the sheet is drawn: thrown clear of the rock, further the further down.
const FALL_THROWN = `
vFallOn = vec2( dot( transformed - uFallLip, uFallAcross ), dot( transformed - uFallLip, uFallDown ) );
vFallLayer = fallLayer;
vFallSide = normalize( ( modelViewMatrix * vec4( uFallAcross, 0.0 ) ).xyz );
// Water leaves the lip at the speed it came to it and from there only falls, so it lands further out the further it
// drops, and what is in front the furthest: a fall has depth, and stands clear of the rock behind it.
transformed += uFallOut.xyz * ( uFallOut.w * ( 0.25 + 0.75 * fallLayer ) * sqrt( 2.0 * max( vFallOn.y, 0.0 ) * uFallSize.z / 9.81 ) / uFallSize.z );`;

const FALL_FRAGMENT = `
uniform float uFallTime;
uniform vec4 uFallSize;  // width, height, metres of the world to one of the sheet, how white the foot is
uniform vec3 uFallTint;
varying vec2 vFallOn;
varying float vFallLayer;
varying vec3 vFallSide;
float fallRough = 0.3, fallLean = 0.0;
${PATTERN}`;

const FALL_SURFACE = `
{
  float fallUnit = uFallSize.z, fallWide = max( uFallSize.x, 1e-4 ), fallHigh = max( uFallSize.y, 1e-4 );
  float fallT = clamp( vFallOn.y / fallHigh, 0.0, 1.0 ), fallX = vFallOn.x / fallWide, fallFront = clamp( vFallLayer, 0.0, 1.0 );
  // Water that is this far below the lip left it a while ago: sqrt( 2 s / g ). What is seen at a height is what
  // went over the lip that long before, so the pattern stretches and quickens as it comes down, as falling water does.
  float fallMetres = max( vFallOn.y, 0.0 ) * fallUnit, fallSince = sqrt( 2.0 * ( fallMetres + 0.05 ) / 9.81 ), fallLeft = uFallTime - fallSince;
  // Each sheet of it has strands of its own, and what is clear of the rock falls a little faster.
  float fallLane = vFallOn.x * fallUnit * ( 1.0 + 0.35 * fallFront ) + fallFront * 31.7, fallGone = fallLeft * ( 1.0 + 0.12 * fallFront );
  vec3 fallCoarse = waterNoise( vec2( fallLane * 1.3, fallGone * 2.2 ) ), fallFine = waterNoise( vec2( fallLane * 3.9 + 3.7, fallGone * 4.9 ) ), fallHair = waterNoise( vec2( fallLane * 11.0 + 8.1, fallGone * 9.5 ) );
  float fallStrand = fallCoarse.x * 0.5 + fallFine.x * 0.32 + fallHair.x * 0.18;
  // Clear and smooth where it goes over, broken and white once it has fallen a stride, and all spray at the foot.
  float fallBroken = smoothstep( 0.0, 1.4, fallMetres ), fallFoot = smoothstep( 0.82, 1.0, fallT ) * uFallSize.w;
  // Broken water does not come down as combed threads: it tears into bursts that chase each other down.
  float fallBurst = waterNoise( vec2( fallLane * 0.9 + 2.3, fallGone * 13.0 ) ).x * 0.6 + waterNoise( vec2( fallLane * 2.7, fallGone * 27.0 + 4.0 ) ).x * 0.4;
  // And more comes over the lip at one moment than at the next: it comes down in surges.
  float fallThick = mix( fallStrand, fallStrand * 0.55 + fallBurst * 0.45, fallBroken ) * 0.74 + waterNoise( vec2( fallLane * 0.3, fallGone * 0.8 ) + 5.3 ).x * 0.26;
  // What is against the rock is a whole sheet that tears lower down. What is thrown clear begins a little under the lip,
  // as strands, and thins to spray: between them the water behind shows, which is what gives a fall its depth.
  float fallNeed = mix( 0.3, 0.56, fallFront ) * fallBroken - 0.2 * ( 1.0 - fallBroken );
  float fallBorn = mix( 1.0, smoothstep( 0.25, 1.5, fallMetres ), step( 0.01, fallFront ) );
  float fallCover = smoothstep( fallNeed - 0.1, fallNeed + 0.1, fallThick ) * fallBorn;
  // It thins to strands towards its sides, and frays more the further it has fallen.
  float fallEdge = 1.0 - smoothstep( 0.36 - 0.12 * fallBroken, 0.5, abs( fallX ) * ( 1.0 + 0.2 * fallFront ) + ( fallThick - 0.5 ) * 0.24 * fallBroken );
  // At its foot it goes into the spray it raises, and ends in no line.
  float fallLands = 1.0 - smoothstep( 0.94, 1.0, fallT + ( fallThick - 0.5 ) * 0.08 );
  float fallWhite = saturate( mix( 0.1, 0.4 + 0.6 * smoothstep( 0.3, 0.72, fallThick ), fallBroken ) + fallFoot );
  // Thin water lets the shade behind it through, and water behind water stands in its shade.
  vec3 fallAir = mix( vec3( 0.66, 0.78, 0.86 ), vec3( 0.95, 0.97, 0.98 ), smoothstep( 0.3, 0.75, fallThick ) ) * mix( 0.82, 1.0, fallFront );
  diffuseColor.rgb = mix( uFallTint, fallAir, fallWhite );
  diffuseColor.a = saturate( max( fallCover, fallFoot * 0.7 ) * fallEdge * fallLands );
  // Glass where it is whole, and matt where it is full of air. Each strand is round: it takes the light on one side.
  fallRough = mix( 0.1, 0.62, fallWhite );
  fallLean = ( fallCoarse.y * 0.65 + fallFine.y * 1.25 + fallHair.y * 1.98 ) * 0.1 * fallBroken;
}`;

/** The live values of a falling-water material, or undefined for any other. */
export const fallUniforms = material => material?.fallUniforms;

/** How many sheets a fall with depth is drawn as: one against the rock, the others thrown clear of it. */
export const FALL_LAYERS = 3;

/**
 * The sheets of a fall that has depth, for a waterfall drawn as one flat
 * rectangle: `layers` of them lying in that rectangle, cut finely down their
 * length so each can curve away from the rock as it falls. `lip` is the
 * middle of the top edge, `down` and `across` the rectangle's two sides as
 * vectors of its height and width, all in the coordinates the fall is drawn
 * in. Each vertex says which sheet it is of (`fallLayer`, 0 to 1), and the
 * sheet against the rock is drawn first.
 */
export function fallSheet({ lip, down, across, layers = FALL_LAYERS, rows = 28, columns = 4 } = {}) {
  const count = Math.max(1, Math.round(layers)), positions = [], normals = [], uvs = [], layer = [], index = [];
  const facing = new THREE.Vector3().crossVectors(across, down).normalize(), at = new THREE.Vector3();
  for (let l = 0; l < count; l++) {
    const first = positions.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
      at.copy(lip).addScaledVector(across, c / columns - .5).addScaledVector(down, r / rows);
      positions.push(at.x, at.y, at.z); normals.push(facing.x, facing.y, facing.z); uvs.push(c / columns, 1 - r / rows); layer.push(count > 1 ? l / (count - 1) : 0);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const a = first + r * (columns + 1) + c, b = a + 1, d = a + columns + 1, e = d + 1;
      index.push(a, d, b, b, d, e);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('fallLayer', new THREE.Float32BufferAttribute(layer, 1));
  geometry.setIndex(index);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

const MIST_VERTEX = `
uniform float uMistTime;
uniform vec3 uMistFoot;    // the middle of the line the water lands on, in the fall's own coordinates
uniform vec3 uMistAcross;  // along that line
uniform vec3 uMistUp;
uniform float uMistFell;   // how far the water fell to get here, in the fall's own metres
uniform vec4 uFallOut;     // away from the rock, and how fast the water left the lip
uniform vec4 uMistSize;    // how wide the fall is, how high its spray rises, how large a cloud of it is, and metres of the world to one of the fall
attribute vec4 mist;       // where along the foot, when in its life, how large, and how it differs from the next
varying vec2 vMistAt;
varying float vMistFade;`;

// A cloud of spray: born at the foot, it rises fast and slows, drifts out from the rock, swells and thins.
const MIST_PLACE = `
float mistAge = fract( uMistTime * ( 0.11 + 0.07 * mist.w ) + mist.y ), mistRisen = 1.0 - ( 1.0 - mistAge ) * ( 1.0 - mistAge );
vec3 transformed = uMistFoot + uMistAcross * ( mist.x - 0.5 ) * uMistSize.x * ( 1.15 + 0.5 * mistAge )
  + uFallOut.xyz * ( ( 0.25 + mistAge * ( 0.9 + 1.4 * mist.w ) ) * uMistSize.y * 0.5 + uFallOut.w * 0.6 * sqrt( 2.0 * uMistFell * uMistSize.w / 9.81 ) / uMistSize.w )
  + uMistUp * uMistSize.y * mistRisen * ( 0.35 + 0.65 * mist.z );
vMistAt = position.xy;
vMistFade = smoothstep( 0.0, 0.12, mistAge ) * ( 1.0 - mistAge ) * ( 1.0 - mistAge );`;

const MIST_PROJECT = `
vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
// It faces whoever looks at it, and something this soft is not drawn right in front of the eye.
mvPosition.xy += position.xy * uMistSize.z * uMistSize.w * ( 0.55 + 1.6 * mistAge ) * ( 0.7 + 0.6 * mist.z );
vMistFade *= smoothstep( 0.8, 3.0, - mvPosition.z );
gl_Position = projectionMatrix * mvPosition;`;

const MIST_FRAGMENT = `
uniform float uMistAmount;
varying vec2 vMistAt;
varying float vMistFade;`;

const MIST_SURFACE = `
{
  float mistRim = 1.0 - smoothstep( 0.0, 0.5, length( vMistAt ) );
  diffuseColor.a *= mistRim * mistRim * vMistFade * uMistAmount;
}`;

/** The live values of the spray at the foot of a fall, or undefined for anything else. */
export const mistUniforms = material => material?.mistUniforms;

/**
 * The spray a fall raises where it lands: soft clouds that rise from its
 * foot, drift out from the rock and thin away. They take the light and the
 * shade of the place, and nothing can stand on or be stopped by them.
 * `uniforms` are the fall's own; `foot` is the middle of the line it lands
 * on and `across` and `up` the directions along it and away from the ground,
 * in the fall's coordinates; `width` and `height` the fall's size there.
 */
export function fallMist(uniforms, { foot, across, up, width = 1, height = 1, amount = 1 } = {}) {
  const puffs = Math.round(Math.min(64, Math.max(14, 14 + width * 5))), corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]];
  const positions = [], seeds = [], index = [];
  // The same clouds every time: a scene looks the same each time it is opened.
  let state = 0x9e3779b9;
  const random = () => ((state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x297a2d39 | 0, (state >>> 8) / 0x1000000));
  for (let i = 0; i < puffs; i++) {
    const seed = [(i + random()) / puffs, random(), random(), random()];
    for (const [x, y] of corners) { positions.push(x, y, 0); seeds.push(...seed); }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(positions.length).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  geometry.setAttribute('mist', new THREE.Float32BufferAttribute(seeds, 4));
  geometry.setIndex(index);
  // Spray rises a part of the way the water fell: more from a high fall, and never out of scale with a small one.
  const own = {
    uMistTime: { value: 0 },
    uMistFoot: { value: foot.clone() },
    uMistAcross: { value: across.clone().normalize() },
    uMistUp: { value: up.clone().normalize() },
    uMistFell: { value: height },
    uFallOut: uniforms.uFallOut,
    uMistSize: { value: new THREE.Vector4(width, Math.min(height * .3, 1.2 + height * .12), Math.min(height * .22, .8 + width * .12), 1) },
    uMistAmount: { value: .5 * amount },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  Object.defineProperty(material, 'mistUniforms', { value: own });
  material.userData.weathering = false;
  const under = hookOf(material);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${MIST_VERTEX}`)
      // Lit as the ground under it is, from above, whichever way the eye looks at it.
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\ntransformedNormal = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );')
      .replace('#include <begin_vertex>', MIST_PLACE)
      .replace('#include <project_vertex>', MIST_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${MIST_FRAGMENT}`)
      .replace('#include <alphatest_fragment>', `${MIST_SURFACE}\n#include <alphatest_fragment>`);
  };
  material.customProgramCacheKey = () => 'fall-mist';
  material.onBeforeRender = (renderer, scene, camera, drawn, object) => {
    own.uMistTime.value = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 % 3600;
    if (object?.matrixWorld) own.uMistSize.value.w = Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis());
  };
  mistNodes(material, own);
  pairHook(material, under);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Waterfall_mist';
  // Where its clouds are is worked out as they are drawn, so it is never taken to be out of sight; and it is nothing to
  // stand on, measure, mirror or pick.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  Object.assign(mesh.userData, { isWaterMist: true, engineBuilt: true, cover: true, excludeFromBBox: true, probeHidden: true, castShadow: false });
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Falling water over `geometry`: an upright or steep sheet, as a waterfall is
 * drawn. The sheet keeps its shape and place; what was a flat blue wall falls:
 * clear where it goes over the lip, breaking into white strands that quicken
 * on the way down, frayed at its sides and all spray at its foot. `lip` is the
 * middle of its top edge and `down` and `across` the two directions it lies
 * in, all in the geometry's own coordinates; `width` and `height` its size
 * there. `color` is the colour of the water it falls from.
 *
 * A fall has depth where it has room for it. `out` is the way clear of the
 * rock it comes over, in the same coordinates, and `speed` how fast the water
 * leaves the lip (metres a second): each sheet of a geometry made by
 * `fallSheet` is then thrown out along the curve water falls in, the front
 * the furthest. Without `out` it hangs flat where it was drawn; `faceFall`
 * says it later. `mist` (default true) raises spray at its foot.
 */
export function fallingWater(geometry, { color = 0x0d5f6e, lip = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), across = new THREE.Vector3(1, 0, 0), width = 1, height = 1, foot = 1, out = null, speed = 0, mist = true } = {}) {
  const tint = new THREE.Color(color);
  // Falling water is full of air and light: its own colour shows only where it is still whole.
  const hsl = tint.getHSL({ h: 0, s: 0, l: 0 });
  tint.setHSL(hsl.h, Math.min(.6, hsl.s), Math.min(.62, Math.max(.42, hsl.l + .25)));
  const way = out?.lengthSq?.() > 0 ? out.clone().normalize() : new THREE.Vector3();
  const uniforms = {
    uFallTime: { value: 0 },
    uFallSize: { value: new THREE.Vector4(width, height, 1, foot) },
    uFallTint: { value: tint },
    uFallLip: { value: lip.clone() },
    uFallDown: { value: down.clone().normalize() },
    uFallAcross: { value: across.clone().normalize() },
    uFallOut: { value: new THREE.Vector4(way.x, way.y, way.z, way.lengthSq() > 0 ? speed : 0) },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .32, metalness: 0, side: THREE.DoubleSide, transparent: true, alphaTest: .3 });
  Object.defineProperty(material, 'fallUniforms', { value: uniforms });
  material.userData.weathering = false;
  const under = hookOf(material);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FALL_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${FALL_THROWN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FALL_FRAGMENT}`)
      .replace('#include <alphatest_fragment>', `${FALL_SURFACE}\n#include <alphatest_fragment>`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = fallRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal - vFallSide * fallLean );');
  };
  material.customProgramCacheKey = () => 'falling-water';
  // The clock is the frame's own: whoever draws the sheet moves the water.
  material.onBeforeRender = (renderer, scene, camera, drawn, object) => {
    uniforms.uFallTime.value = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 % 3600;
    if (object?.matrixWorld) uniforms.uFallSize.value.z = Math.max(1e-4, object.matrixWorld.getMaxScaleOnAxis());
  };
  fallNodes(material, uniforms);
  pairHook(material, under);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Waterfall';
  mesh.userData.isWaterfall = true;
  mesh.userData.castShadow = false;
  mesh.castShadow = false; mesh.receiveShadow = true;
  if (mist) {
    const fell = uniforms.uFallDown.value.clone().multiplyScalar(height);
    mesh.add(fallMist(uniforms, { foot: lip.clone().add(fell), across, up: fell.clone().negate(), width, height, amount: foot }));
  }
  return mesh;
}

/**
 * Tells a fall which way is clear of the rock it comes over (`out`, in the
 * world) and how fast its water leaves the lip, once the scene around it is
 * known. Its sheets curve out that way and its spray drifts that way.
 */
export function faceFall(fall, out, speed = 1) {
  const uniforms = fallUniforms(fall?.material);
  if (!uniforms || !(out?.lengthSq?.() > 0)) return false;
  fall.updateWorldMatrix(true, false);
  const way = out.clone().transformDirection(new THREE.Matrix4().copy(fall.matrixWorld).invert());
  uniforms.uFallOut.value.set(way.x, way.y, way.z, Math.max(0, speed));
  // Sheets made here face the open side, as a drawn one does: a shadow is looked up a little way along the normal, and
  // one that pointed into the rock would find the fall in the dark of it.
  const normal = fall.geometry.attributes.normal;
  if (fall.geometry.attributes.fallLayer && normal && normal.getX(0) * way.x + normal.getY(0) * way.y + normal.getZ(0) * way.z < 0) {
    for (let i = 0; i < normal.array.length; i++) normal.array[i] = -normal.array[i];
    normal.needsUpdate = true;
  }
  return true;
}

/**
 * Lays `water` over another sheet, in its own coordinates, keeping its
 * material: the outline of a sea changes when it is opened. Its waves are
 * raised where the new sheet is cut finely enough to carry them.
 */
export function relayWater(water, geometry) {
  const uniforms = waterUniforms(water?.material);
  if (!uniforms || !geometry?.attributes?.position) return false;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox.getSize(new THREE.Vector3()), cell = Math.sqrt(Math.max(box.x * box.y, box.x * box.z, box.y * box.z) / Math.max(1, geometry.attributes.position.count));
  uniforms.uWaterHeave.value.set(...uniforms.uWaterWaves.value.map(wave => (cell <= wave.w / 4 ? 1 : 0)));
  water.geometry?.dispose?.();
  water.geometry = geometry;
  return true;
}

/** How far the surface of `water` rises and falls about its level, in its own metres. */
export function waterSwell(water) {
  const u = waterUniforms(water?.material);
  return u ? u.uWaterWaves.value.reduce((sum, wave, i) => sum + wave.z * wave.w / (Math.PI * 2) * u.uWaterHeave.value.getComponent(i), 0) : 0;
}

/**
 * Supposes a bed the scene does not have, so water drawn as a bare sheet still
 * has shallows and a shore. `shelf` is for a sea with land standing in it:
 * sand falls away from each of `shapes`, the footprints of that land in the
 * world as { at, radius } or { at, width, depth, along }, and is hidden as the
 * water deepens. `basin` is for a sheet laid on the ground: it is taken to be
 * dug that many metres deep, shelving in from the banks of a disc or a
 * rectangle; any other outline is that deep all over. Whatever really lies
 * under the surface still shows where it is nearer. Returns whether it was set.
 */
export function supposeBed(water, { shelf = 0, basin = 0, shapes = [], color = 0xd6c79c } = {}) {
  const uniforms = waterUniforms(water?.material), geometry = water?.geometry;
  if (!uniforms || !geometry?.attributes?.position || !(shelf > 0 || basin > 0)) return false;
  geometry.computeBoundingBox();
  const extent = geometry.boundingBox.getSize(new THREE.Vector3()), centre = geometry.boundingBox.getCenter(new THREE.Vector3());
  const up = extent.x <= extent.y && extent.x <= extent.z ? 0 : extent.y <= extent.z ? 1 : 2, [u, v] = [0, 1, 2].filter(axis => axis !== up);
  const flat = point => new THREE.Vector2(point.getComponent(u), point.getComponent(v)), list = [];
  if (basin > 0) {
    const q = geometry.parameters ?? {}, c = flat(centre);
    if (geometry.type === 'RingGeometry' && !(q.innerRadius > 0) && (q.thetaLength ?? Math.PI * 2) >= Math.PI * 2 - 1e-3) list.push([c.x, c.y, q.outerRadius, 0, 1, 0]);
    else if (geometry.type === 'PlaneGeometry') list.push([c.x, c.y, extent.getComponent(u) / 2, extent.getComponent(v) / 2, 1, 0]);
  } else {
    water.updateWorldMatrix(true, false);
    const inverse = water.matrixWorld.clone().invert(), unit = Math.max(1e-6, water.matrixWorld.getMaxScaleOnAxis());
    for (const shape of shapes.slice(0, 4)) {
      const at = flat(shape.at.clone().applyMatrix4(inverse));
      if (shape.radius > 0) { list.push([at.x, at.y, shape.radius / unit, 0, 1, 0]); continue; }
      const along = flat((shape.along ?? new THREE.Vector3(1, 0, 0)).clone().transformDirection(inverse));
      if (along.lengthSq() > 1e-8 && shape.width > 0 && shape.depth > 0) { along.normalize(); list.push([at.x, at.y, shape.width / 2 / unit, shape.depth / 2 / unit, along.x, along.y]); }
    }
    if (!list.length) return false;
  }
  uniforms.uWaterAcross.value.set(0, 0, 0).setComponent(u, 1); uniforms.uWaterAlong.value.set(0, 0, 0).setComponent(v, 1);
  for (let i = 0; i < 4; i++) {
    const shape = list[i];
    uniforms.uWaterShapes.value[i].set(shape?.[0] ?? 0, shape?.[1] ?? 0, shape?.[2] ?? 0, shape?.[3] ?? 0);
    uniforms.uWaterTurns.value[i].set(shape?.[4] ?? 1, shape?.[5] ?? 0, shape ? 1 : 0, 0);
  }
  const tone = new THREE.Color(color);
  uniforms.uWaterBed.value.set(tone.r, tone.g, tone.b, basin > 0 ? -basin : shelf);
  // Water held in a basin is sheltered: it ripples, it does not roll.
  if (basin > 0 && !water.userData.calmed) { for (const wave of uniforms.uWaterWaves.value) wave.z *= .35; water.userData.calmed = true; }
  return true;
}

// The axis a sheet has no thickness along, and the two it lies in.
const lying = geometry => {
  geometry.computeBoundingBox();
  const extent = geometry.boundingBox.getSize(new THREE.Vector3()), up = extent.x <= extent.y && extent.x <= extent.z ? 0 : extent.y <= extent.z ? 1 : 2;
  return [up, ...[0, 1, 2].filter(axis => axis !== up)];
};

/**
 * Whitens `water` where something falls into it: at `point` in the world, out
 * to `radius` metres, the surface is foam that breaks up as it spreads. A fall
 * lands along a line, not at a point: `along` is the way that line runs in the
 * world and `half` half its length, and the white keeps to all of it. Up to
 * four such places a sheet. Returns whether one was added.
 */
export function churnWater(water, point, radius, { amount = 1, along = null, half = 0 } = {}) {
  const uniforms = waterUniforms(water?.material), geometry = water?.geometry;
  if (!uniforms || !geometry?.attributes?.position || !(radius > 0)) return false;
  const at = uniforms.uWaterChurn.value.findIndex(spot => !(spot.z > 0));
  if (at < 0) return false;
  water.updateWorldMatrix(true, false);
  const [, u, v] = lying(geometry), inverse = water.matrixWorld.clone().invert(), spot = point.clone().applyMatrix4(inverse), metre = Math.max(1e-6, water.matrixWorld.getMaxScaleOnAxis());
  // The same two directions a supposed bed is measured along, so the two never disagree about where on the sheet a spot is.
  uniforms.uWaterAcross.value.set(0, 0, 0).setComponent(u, 1); uniforms.uWaterAlong.value.set(0, 0, 0).setComponent(v, 1);
  uniforms.uWaterChurn.value[at].set(spot.getComponent(u), spot.getComponent(v), radius / metre, Math.min(1, Math.max(0, amount)));
  const way = along && half > 0 ? along.clone().transformDirection(inverse) : null, flat = way ? Math.hypot(way.getComponent(u), way.getComponent(v)) : 0;
  if (flat > 1e-6) uniforms.uWaterChurnLine.value[at].set(way.getComponent(u) / flat, way.getComponent(v) / flat, half / metre, 0);
  else uniforms.uWaterChurnLine.value[at].set(0, 0, 0, 0);
  return true;
}

/** The metres over which light is lost in `water`, as it was made. */
export const waterClarity = water => { const a = waterUniforms(water?.material)?.uWaterAbsorb.value; return a ? .35 / Math.max(1e-6, Math.min(a.x, a.y, a.z)) : 0; };

const fade = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Carries an open sea on to the horizon. A sea drawn as a sheet a few hundred
 * metres across ends in a straight edge with sky beyond it; here the same
 * water goes on for `reach` metres as a few large still panels around the
 * sheet, whose waves die away towards its rim so the two join without a step.
 * `water` is a surface from waterSurface over a plane or a disc. The far water
 * is a child of it, left out of bounds so framing and shadows still fit the
 * land. `sides` names the sides it does not run on through, in the sheet's own
 * axes ({ 'x-': false }): off a coast the sea goes on out to sea and along the
 * shore, not over the land. Returns the far water, or null when the sheet has
 * another shape.
 */
export function carryToHorizon(water, reach = 3000, { sides = {} } = {}) {
  const geometry = water?.geometry, q = geometry?.parameters, round = geometry?.type === 'RingGeometry';
  if (!waterUniforms(water?.material) || !(geometry?.type === 'PlaneGeometry' || round) || water.getObjectByName('water_horizon')) return null;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox, extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  // The axis the sheet has no thickness along, and the two it lies in.
  const up = extent.x <= extent.y && extent.x <= extent.z ? 0 : extent.y <= extent.z ? 1 : 2, [u, v] = [0, 1, 2].filter(axis => axis !== up);
  const a = extent.getComponent(u) / 2, b = extent.getComponent(v) / 2, at = geometry.attributes.position, still = new Float32Array(at.count);
  if (!(a > 0 && b > 0)) return null;
  const rim = Math.min(a, b) * .14;
  for (let i = 0; i < at.count; i++) {
    const x = at.getComponent(i, u) - centre.getComponent(u), y = at.getComponent(i, v) - centre.getComponent(v);
    still[i] = 1 - fade(0, rim, round ? q.outerRadius - Math.hypot(x, y) : Math.min(a - Math.abs(x), b - Math.abs(y)));
  }
  geometry.setAttribute('waterStill', new THREE.BufferAttribute(still, 1));
  const unit = Math.max(1e-6, new THREE.Vector3().setFromMatrixColumn(water.matrixWorld, u).length()), far = Math.max(reach / unit, Math.max(a, b) * 2), points = [];
  const corner = (x, y) => { const p = centre.clone(); p.setComponent(u, p.getComponent(u) + x); p.setComponent(v, p.getComponent(v) + y); points.push(p.x, p.y, p.z); };
  const quad = (x0, y0, x1, y1) => { corner(x0, y0); corner(x1, y0); corner(x1, y1); corner(x0, y0); corner(x1, y1); corner(x0, y1); };
  if (round) {
    const sides = 64;
    for (let i = 0; i < sides; i++) {
      const t0 = i / sides * Math.PI * 2, t1 = (i + 1) / sides * Math.PI * 2, r = q.outerRadius;
      corner(Math.cos(t0) * r, Math.sin(t0) * r); corner(Math.cos(t0) * far, Math.sin(t0) * far); corner(Math.cos(t1) * far, Math.sin(t1) * far);
      corner(Math.cos(t0) * r, Math.sin(t0) * r); corner(Math.cos(t1) * far, Math.sin(t1) * far); corner(Math.cos(t1) * r, Math.sin(t1) * r);
    }
  } else {
    // The sheet's rectangle, run out through each side that is open.
    const shut = (axis, sign) => sides[`${'xyz'[axis]}${sign}`] === false;
    const u0 = shut(u, '-') ? -a : -far, u1 = shut(u, '+') ? a : far, v0 = shut(v, '-') ? -b : -far, v1 = shut(v, '+') ? b : far;
    if (u0 < -a) quad(u0, v0, -a, v1);
    if (u1 > a) quad(a, v0, u1, v1);
    if (v0 < -b) quad(-a, v0, a, -b);
    if (v1 > b) quad(-a, b, a, v1);
    if (!points.length) return null;
  }
  const panels = new THREE.BufferGeometry();
  panels.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  panels.setAttribute('waterStill', new THREE.BufferAttribute(new Float32Array(points.length / 3).fill(1), 1));
  panels.computeVertexNormals();
  const horizon = new THREE.Mesh(panels, water.material);
  horizon.name = 'water_horizon';
  horizon.castShadow = false; horizon.receiveShadow = false;
  Object.assign(horizon.userData, { isWaterPlane: true, castShadow: false, receiveShadow: false, excludeFromBBox: true });
  water.userData.excludeFromBBox = true;
  water.add(horizon);
  return horizon;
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
    vec3 lay = cross( dFdx( at.xyz ), dFdy( at.xyz ) );
    float laid = dot( lay, lay ) > 0.0 ? smoothstep( 0.2, 0.55, abs( normalize( lay ).y ) ) : 1.0;
    vec3 lit = frame.rgb * ( 1.0 + laid * step( at.y, uLevel ) * step( raw, 0.99999 ) * waterCaustic( at.xz / uUnit * uCells, uTime ) * 1.1 * exp( - deep * 0.25 ) );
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
    for (const light of this.lights) light.layers.enable(WATER_LAYER);
    const { slant, shone } = sunlight(this.lights);
    let under = null;
    if (camera && this.depth) {
      camera.updateMatrixWorld();
      this.inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      const eye = camera.getWorldPosition(frame.uEye.value), box = new THREE.Box3();
      for (const mesh of meshes) {
        const u = waterUniforms(mesh.material), unit = Math.max(1e-4, mesh.matrixWorld.getMaxScaleOnAxis()), level = levelOver(mesh, eye, box);
        u.uWaterFrame.value = inputBuffer.texture; u.uWaterDepth.value = this.depth; u.uWaterLive.value = 1;
        u.uWaterTexel.value.set(1 / outputBuffer.width, 1 / outputBuffer.height);
        u.uWaterCamera.value.set(camera.near, camera.far);
        u.uWaterInverse.value.copy(this.inverse);
        u.uWaterTime.value = this.time; u.uWaterUnit.value = unit;
        u.uWaterSky.value = skyGain(world);
        glowing(u.uWaterGlow.value, u.uWaterTint.value, shone);
        mesh.layers.enable(WATER_LAYER);
        if (level !== null && (!under || level > under.level)) under = { u, unit, level };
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

/**
 * The lens of a camera under water, for the node renderer. There every
 * surface draws itself in the scene, so of the pass above only this is left:
 * the water in front of the lens, laid over the finished frame. Call
 * `update()` before each frame is drawn; while it leaves `submerged` set,
 * put `through(colour, depth)` in place of the frame's colour, before
 * anything else is done to the frame. It carries the two fields a viewer
 * keeps on the pass: `viewCamera` and `submerged`.
 */
export class WaterLens {
  constructor(scene, camera) {
    this.world = scene; this.viewCamera = camera;
    // `enabled` says there is water to draw, as it does on the pass; `time` is the water's clock, moved by the frames.
    this.submerged = false; this.enabled = false; this.time = 0; this.last = null;
    this.uniforms = { uEye: { value: new THREE.Vector3() }, uAbsorb: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 },
      uLevel: { value: 0 }, uUnit: { value: 1 }, uCells: { value: 1 }, uSwell: { value: 0 }, uProjectionInverse: { value: new THREE.Matrix4() }, uCameraWorld: { value: new THREE.Matrix4() } };
  }
  /** Finds the surface the camera is under, if it is under one, and returns whether it is. */
  update() {
    const camera = this.viewCamera, frame = this.uniforms, meshes = [], lights = [];
    gather(this.world, lights, meshes);
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    this.time += Math.min(.1, Math.max(0, now - (this.last ?? now))); this.last = now;
    frame.uTime.value = this.time; this.enabled = meshes.length > 0;
    for (const mesh of meshes) waterUniforms(mesh.material).uWaterTime.value = this.time;
    let under = null;
    if (camera && meshes.length) {
      camera.updateMatrixWorld();
      const eye = camera.getWorldPosition(frame.uEye.value), box = new THREE.Box3(), { slant, shone } = sunlight(lights);
      for (const mesh of meshes) {
        const u = waterUniforms(mesh.material), level = levelOver(mesh, eye, box);
        glowing(u.uWaterGlow.value, u.uWaterTint.value, shone);
        if (level !== null && (!under || level > under.level)) under = { u, mesh, level, unit: Math.max(1e-4, mesh.matrixWorld.getMaxScaleOnAxis()) };
      }
      if (under) {
        frame.uAbsorb.value.copy(under.u.uWaterAbsorb.value); frame.uGlow.value.copy(under.u.uWaterGlow.value); frame.uSun.value.copy(slant);
        frame.uLevel.value = under.level; frame.uUnit.value = under.unit; frame.uCells.value = under.u.uWaterCells.value;
        // The underside of the surface moves within its swell of the level: nothing that near it is taken for the bed.
        frame.uSwell.value = (waterSwell(under.mesh) + .05) * under.unit;
        frame.uProjectionInverse.value.copy(camera.projectionMatrixInverse); frame.uCameraWorld.value.copy(camera.matrixWorld);
      }
    }
    // A surface seen from below lays its own haze, unless the lens lays it over the whole frame.
    for (const mesh of meshes) waterUniforms(mesh.material).uWaterVeiled.value = under ? 1 : 0;
    this.submerged = !!under;
    return this.submerged;
  }
  /** The frame as it is seen through the water in front of the lens: `color` and `depth` are the frame's own nodes. */
  through(color, depth) { return lensNodes(color, depth, this.uniforms); }
}
