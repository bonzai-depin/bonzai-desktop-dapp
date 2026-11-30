// The room behind a window. A pane of glass on a house is a flat thing: by
// day a dark mirror, by night a yellow rectangle. A real one has a room behind
// it, and the room stays where it is while the person walks past: the far wall
// slides behind the frame, the floor comes into view from above, a curtain
// hangs at the glass and does not move at all.
//
// No room is built. Each pane knows the size of its opening and a number of
// its own (two vertex attributes); the shader follows the eye's ray through
// the glass into a box behind it and paints what the ray lands on: the far
// wall with a picture and something standing against it, the side walls, the
// floor, the ceiling, lit by one lamp under the ceiling. Every room differs by
// its number: its size, its colours, its curtains, whether a screen lights it.
//
// By day the room is a dim depth behind the reflection of the sky. As the hour
// goes, rooms light up one at a time, each at its own moment, and a street at
// night has people living in it. Nothing here reads a texture: a window costs
// what it cost before.

import { BufferAttribute, Color, Vector4 } from 'three';
import { Fn, abs, attribute, cameraPosition, distance, exp, float, floor, fract, max, min, mix, modelWorldMatrixInverse, normalize, positionLocal, select, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { drawn, hookOf, pairHook, shared } from './gpu.js';

/** The attributes a pane carries: the half width and half height of its opening, its own number and the size of a metre; and the colour of its lamp with whether it is always on. */
export const ROOM = 'roomBox';
export const ROOM_LIGHT = 'roomLight';
/** The share of rooms with their lamps on at each hour the viewer knows. */
export const ROOMS_LIT = Object.freeze({ day: 0, sunrise: .12, sunset: .3, night: .58 });
/** How brightly a lit room shows through its glass. */
export const ROOM_GLOW = 1.6;

const hashOf = n => { const value = Math.sin(n * 91.3458) * 47453.5453; return value - Math.floor(value); };

/**
 * Tells a pane what lies behind it: `width` and `height` of its clear opening
 * (the pane is centred on its own origin and faces +Z), a `seed` that makes
 * its room its own, the size of a metre, and `lit`: false for a room that
 * follows the hour, true or a colour for one drawn with its lamp on.
 */
export function roomBehind(geometry, { width = 1, height = 1.3, seed = 0, scale = 1, lit = false } = {}) {
  const count = geometry.attributes.position.count, box = new Float32Array(count * 4), light = new Float32Array(count * 4);
  // The number is kept small and fractional: the shader hashes it again, and a float holds it exactly.
  const id = Math.round(hashOf(seed * 1.37 + width * 7.1 + height * 3.3) * 4096) / 16;
  const tint = new Color(lit && lit !== true ? lit : 0xffc670);
  for (let i = 0; i < count; i++) { box.set([width / 2, height / 2, id, scale], i * 4); light.set([tint.r, tint.g, tint.b, lit ? 1 : 0], i * 4); }
  geometry.setAttribute(ROOM, new BufferAttribute(box, 4));
  geometry.setAttribute(ROOM_LIGHT, new BufferAttribute(light, 4));
  return geometry;
}

/**
 * What the shaders work out for one point of a pane, in plain numbers: where
 * the eye's ray lands in the room and on what. `at` is the point on the pane
 * and `eye` the viewer, both in the pane's own space; `box` is what
 * `roomBehind` stored. Returns null where no room is seen (from behind, or
 * edge on), else { hit: [x, y, z], on: 'back' | 'floor' | 'ceiling' | 'side',
 * lo, hi, lit } with `lit` whether its lamp is on when `share` of rooms are.
 */
export function roomSeen(at, eye, box, { share = 0, always = false } = {}) {
  const [halfW, halfH, id, m] = box, way = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], length = Math.hypot(...way);
  for (let i = 0; i < 3; i++) way[i] /= length;
  if (!(halfW > 0) || way[2] >= -.02) return null;
  const h = [1, 2, 3, 4].map(n => hashOf(id + n)), half = Math.max(halfW * 1.5, 1.5 * m);
  const lo = [-half - h[0] * m, -halfH - .9 * m, -(2.6 + 1.6 * h[1]) * m], hi = [half + h[2] * m, Math.max(halfH + .25 * m, lo[1] + 2.5 * m), 0];
  const p = [at[0], at[1], 0], far = way.map((d, i) => ((d >= 0 ? hi[i] : lo[i]) - p[i]) / (d + (d >= 0 ? 1e-5 : -1e-5))), t = Math.min(...far);
  const on = far[2] <= Math.min(far[0], far[1]) ? 'back' : far[1] < far[0] ? (way[1] < 0 ? 'floor' : 'ceiling') : 'side';
  return { hit: p.map((value, i) => value + way[i] * t), on, lo, hi, lit: always || hashOf(id + 9) <= share };
}

// ── GLSL ─────────────────────────────────────────────────────────────────────

const PARS_VERTEX = `
attribute vec4 ${ROOM};
attribute vec4 ${ROOM_LIGHT};
varying vec3 vRoomAt;
varying vec3 vRoomEye;
varying vec4 vRoomBox;
varying vec4 vRoomLight;`;

// Everything is worked out in the pane's own space, where the glass lies in the plane z = 0 and the room is behind it.
const SET_VERTEX = `
vRoomAt = position;
vRoomEye = ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
vRoomBox = ${ROOM};
vRoomLight = ${ROOM_LIGHT};`;

const PARS = `
uniform vec4 uRooms;
varying vec3 vRoomAt;
varying vec3 vRoomEye;
varying vec4 vRoomBox;
varying vec4 vRoomLight;
float roomHash( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }`;

const SEEN = `
{
  vec3 roomWay = normalize( vRoomAt - vRoomEye );
  if ( vRoomBox.x > 0.0 && roomWay.z < - 0.02 ) {
    float roomM = vRoomBox.w, roomId = vRoomBox.z;
    vec4 roomH = vec4( roomHash( roomId + 1.0 ), roomHash( roomId + 2.0 ), roomHash( roomId + 3.0 ), roomHash( roomId + 4.0 ) );
    // The room is wider than its window, its floor a sill's height below it, and as deep as a room is.
    float roomHalf = max( vRoomBox.x * 1.5, 1.5 * roomM );
    vec3 roomLo = vec3( - roomHalf - roomH.x * roomM, - vRoomBox.y - 0.9 * roomM, - ( 2.6 + 1.6 * roomH.y ) * roomM );
    vec3 roomHi = vec3( roomHalf + roomH.z * roomM, max( vRoomBox.y + 0.25 * roomM, roomLo.y + 2.5 * roomM ), 0.0 );
    vec3 roomP = vec3( vRoomAt.xy, 0.0 ), roomAhead = step( vec3( 0.0 ), roomWay );
    vec3 roomFar = ( mix( roomLo, roomHi, roomAhead ) - roomP ) / ( roomWay + mix( vec3( - 1e-5 ), vec3( 1e-5 ), roomAhead ) );
    vec3 roomHit = roomP + roomWay * min( min( roomFar.x, roomFar.y ), roomFar.z );
    vec3 roomWall = mix( mix( vec3( 0.78, 0.72, 0.62 ), vec3( 0.55, 0.63, 0.68 ), roomH.x ), vec3( 0.70, 0.52, 0.42 ), step( 0.78, roomH.w ) );
    vec3 roomFloor = mix( vec3( 0.32, 0.22, 0.14 ), vec3( 0.42, 0.38, 0.33 ), roomH.y );
    float roomBack = step( roomFar.z, min( roomFar.x, roomFar.y ) ), roomLevel = ( 1.0 - roomBack ) * step( roomFar.y, roomFar.x );
    vec3 roomShown = mix( mix( roomWall * 0.82, mix( roomFloor, vec3( 0.86 ), roomAhead.y ), roomLevel ), roomWall, roomBack );
    // On the far wall: a picture at the height of the eye, and something standing against it.
    vec2 roomOn = ( roomHit.xy - roomLo.xy ) / ( roomHi.xy - roomLo.xy );
    float roomPicture = roomBack * step( abs( roomOn.x - ( 0.25 + 0.5 * roomH.z ) ), 0.09 ) * step( abs( roomOn.y - 0.6 ), 0.1 );
    roomShown = mix( roomShown, vec3( roomH.y, roomH.x, roomH.z ) * 0.5 + 0.15, roomPicture );
    float roomChest = roomBack * step( abs( roomOn.x - ( 0.2 + 0.6 * roomH.x ) ), 0.2 ) * step( roomOn.y, 0.32 );
    roomShown = mix( roomShown, roomWall * 0.3, roomChest );
    // Lit by one lamp under its ceiling, brightest near it. By day it is lit through its own window, less the deeper in.
    vec3 roomLamp = vec3( mix( roomLo.x, roomHi.x, 0.35 + 0.3 * roomH.y ), roomHi.y - 0.5 * roomM, roomLo.z * 0.5 );
    float roomFall = distance( roomHit, roomLamp ) / roomM, roomLit = 1.15 / ( 1.0 + roomFall * roomFall * 0.9 ) + 0.1;
    float roomDay = 0.16 * exp( roomHit.z / ( 2.0 * roomM ) );
    // Curtains hang at the glass and have no depth.
    float roomDrawn = 0.12 + 0.3 * roomH.w;
    float roomCurtain = step( 0.3, roomH.z ) * smoothstep( 1.0 - roomDrawn - 0.02, 1.0 - roomDrawn, abs( vRoomAt.x ) / vRoomBox.x );
    vec3 roomCloth = mix( vec3( 0.75, 0.7, 0.6 ), vec3( 0.5, 0.2, 0.2 ), roomH.y ) * ( 0.72 + 0.28 * sin( vRoomAt.x / roomM * 48.0 ) );
    // Its lamp is on because it was drawn lit, or because of the hour: each room has its own moment. A few are lit by a screen.
    float roomOnNow = max( vRoomLight.a, step( roomHash( roomId + 9.0 ), uRooms.x ) );
    vec3 roomTint = mix( mix( vec3( 1.0, 0.78, 0.5 ), vec3( 1.0, 0.9, 0.75 ), roomH.x ), vRoomLight.rgb, step( 0.5, vRoomLight.a ) );
    roomTint = mix( roomTint, vec3( 0.55, 0.7, 1.0 ) * ( 0.6 + 0.4 * roomHash( floor( uRooms.y * 6.0 ) + roomId ) ), step( vRoomLight.a, 0.5 ) * step( 0.9, roomH.w ) );
    diffuseColor.rgb = mix( diffuseColor.rgb + roomShown * roomDay, roomCloth * 0.8, roomCurtain );
    totalEmissiveRadiance += mix( roomShown * roomLit, roomCloth * 0.4, roomCurtain ) * roomTint * roomOnNow * uRooms.z;
  }
}`;

// ── The same for the node renderer (gpu.js): `SEEN` above, term for term ─────

const hash = Fn(([n]) => fract(sin(n.mul(91.3458)).mul(47453.5453)));

function roomNodes(material, holder) {
  const rooms = shared(holder.uniforms.uRooms), base = { color: drawn.color(material), emissive: drawn.emissive(material) };
  // A pane that was told nothing has no room: the attributes are read only where they exist.
  const box = Fn(({ geometry }) => (geometry?.attributes?.[ROOM] ? attribute(ROOM, 'vec4') : vec4(0)))();
  const light = Fn(({ geometry }) => (geometry?.attributes?.[ROOM_LIGHT] ? attribute(ROOM_LIGHT, 'vec4') : vec4(0)))();
  const at = positionLocal, way = normalize(at.sub(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz));
  const seen = box.x.greaterThan(0).and(way.z.lessThan(-.02));
  const m = max(box.w, 1e-5), id = box.z, h = vec4(hash(id.add(1)), hash(id.add(2)), hash(id.add(3)), hash(id.add(4)));
  const half = max(box.x.mul(1.5), m.mul(1.5));
  const lo = vec3(half.negate().sub(h.x.mul(m)), box.y.negate().sub(m.mul(.9)), h.y.mul(1.6).add(2.6).mul(m).negate());
  const hi = vec3(half.add(h.z.mul(m)), max(box.y.add(m.mul(.25)), lo.y.add(m.mul(2.5))), 0);
  const p = vec3(at.xy, 0), ahead = step(vec3(0), way);
  const far = mix(lo, hi, ahead).sub(p).div(way.add(mix(vec3(-1e-5), vec3(1e-5), ahead)));
  const hit = p.add(way.mul(min(min(far.x, far.y), far.z)));
  const wall = mix(mix(vec3(.78, .72, .62), vec3(.55, .63, .68), h.x), vec3(.70, .52, .42), step(.78, h.w));
  const ground = mix(vec3(.32, .22, .14), vec3(.42, .38, .33), h.y);
  const back = step(far.z, min(far.x, far.y)), level = back.oneMinus().mul(step(far.y, far.x));
  const plain = mix(mix(wall.mul(.82), mix(ground, vec3(.86), ahead.y), level), wall, back);
  const on = hit.xy.sub(lo.xy).div(max(hi.xy.sub(lo.xy), vec2(1e-5)));
  const picture = back.mul(step(abs(on.x.sub(h.z.mul(.5).add(.25))), .09)).mul(step(abs(on.y.sub(.6)), .1));
  const hung = mix(plain, vec3(h.y, h.x, h.z).mul(.5).add(.15), picture);
  const chest = back.mul(step(abs(on.x.sub(h.x.mul(.6).add(.2))), .2)).mul(step(on.y, .32));
  const shown = mix(hung, wall.mul(.3), chest);
  const lamp = vec3(mix(lo.x, hi.x, h.y.mul(.3).add(.35)), hi.y.sub(m.mul(.5)), lo.z.mul(.5));
  const fall = distance(hit, lamp).div(m), lit = float(1.15).div(fall.mul(fall).mul(.9).add(1)).add(.1);
  const day = exp(hit.z.div(m.mul(2))).mul(.16);
  const pulled = h.w.mul(.3).add(.12);
  const curtain = step(.3, h.z).mul(smoothstep(pulled.oneMinus().sub(.02), pulled.oneMinus(), abs(at.x).div(max(box.x, 1e-5))));
  const cloth = mix(vec3(.75, .7, .6), vec3(.5, .2, .2), h.y).mul(sin(at.x.div(m).mul(48)).mul(.28).add(.72));
  const now = max(light.w, step(hash(id.add(9)), rooms.x));
  const own = mix(mix(vec3(1, .78, .5), vec3(1, .9, .75), h.x), light.xyz, step(.5, light.w));
  const tint = mix(own, vec3(.55, .7, 1).mul(hash(floor(rooms.y.mul(6)).add(id)).mul(.4).add(.6)), step(light.w, .5).mul(step(.9, h.w)));
  material.colorNode = vec4(select(seen, mix(base.color.rgb.add(shown.mul(day)), cloth.mul(.8), curtain), base.color.rgb), base.color.a);
  material.emissiveNode = base.emissive.add(select(seen, mix(shown.mul(lit), cloth.mul(.4), curtain).mul(tint).mul(now).mul(rooms.z), vec3(0)));
}

const dressed = new WeakSet();

/** Has a pane's material show the room behind it as `holder` says. Keeps whatever the material already does when it compiles. */
export function roomMaterial(material, holder) {
  if (!material?.isMeshStandardMaterial) return false;
  if (dressed.has(material)) return true;
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  dressed.add(material);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, holder.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SET_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <dithering_pars_fragment>', `#include <dithering_pars_fragment>\n${PARS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SEEN}`);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|room`;
  roomNodes(material, holder);
  pairHook(material, under);
  material.needsUpdate = true;
  return true;
}

/**
 * The rooms of one viewer: how many have their lamps on, and the means to have
 * a pane show its room. `hour(name, dt)` moves the share of lit rooms towards
 * that of the named hour, slowly: lamps come on one window at a time.
 */
export function createRooms() {
  const uniforms = { uRooms: { value: new Vector4(0, 0, ROOM_GLOW, 0) } };
  const holder = {
    uniforms,
    get lit() { return uniforms.uRooms.value.x; },
    /** Sets the share of lit rooms at once (0 to 1). */
    set(share) { uniforms.uRooms.value.x = Math.min(1, Math.max(0, +share || 0)); },
    hour(name, dt = 0, time = 0) {
      const wanted = ROOMS_LIT[name] ?? 0, value = uniforms.uRooms.value;
      // A whole street takes a quarter of a minute to light up, and as long to go dark.
      value.x += Math.sign(wanted - value.x) * Math.min(Math.abs(wanted - value.x), Math.max(0, dt) * .04);
      value.y = time % 1000;
      return value.x;
    },
    dress: material => roomMaterial(material, holder),
  };
  return holder;
}
