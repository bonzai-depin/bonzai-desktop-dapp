// Rain on the world: what gets wet, and where water stands.
//
// Rain used to change the air and nothing else. Drops fell and the street
// under them stayed as dry as at noon, unless the scene had asked for a
// special wet material, and that one put its puddles wherever a noise said.
//
// Here rain wets what it reaches. A surface the sky is open over takes a film
// of water: stone and tarmac go dark, everything turns glossy, a wall takes
// less than a road and the underside of a balcony none. Under a roof, in an
// arcade, down a tunnel the ground stays dry, by the same measure of open sky
// the scene's shade is taken from (gen3d/shade.js).
//
// Water then stands where the ground is low. The scene is surveyed from above
// once, and every vertex of its ground is told how far it lies under the
// ground around it: the gutter of a cambered road, the hollow of a field, the
// foot of a kerb. Puddles fill those first and spread as the rain goes on. A
// floor with no shape of its own, one flat slab, pools in shallow patches the
// way a real pavement does. Standing water mirrors, and carries the rings of
// the drops falling into it.
//
// Nothing is added to what a material samples: the survey lives in a vertex
// attribute, the shelter in the texture the shade already reads.

import { BufferAttribute, DoubleSide, Matrix3, Vector3, Vector4 } from 'three';
import { Fn, If, abs, attribute, cameraViewMatrix, clamp, dot, faceDirection, float, floor, fract, fwidth, length, max, min, mix, normalWorldGeometry, normalize, positionWorld, pow, sin, smoothstep, texture3D, vec2, vec3, vec4 } from 'three/tsl';
import { dressAlike, drawn, hookOf, pairHook, shared } from './gpu.js';
import { SHADE_SPREAD, shadedBy } from './shade.js';

/** The attribute a ground vertex carries: how far it lies under the ground around it, in metres. */
export const LOW = 'wetLow';
// The survey: at most this many cells a side, none finer than this many metres.
const SURVEY_CELLS = 1024, SURVEY_FINEST = .08;
// Ground within this height of a place is the same ground; beyond it is a wall, which dams water and is no part of the mean.
const SAME_GROUND = .4;
// How far around a place the ground it is compared with reaches, in metres.
const AROUND = 1.5;
// Ground that stands above what is around it is told so, up to this many metres: water runs off a crown, and the
// shallow patches a flat floor pools in must not appear on one.
const RAISED = .05;
// A geometry is told its hollows when it has enough vertices to hold a shape and few enough to be worth the pass.
const FEWEST = 12, MOST = 600000;
// What a vertex buffer costs the node renderer: eight at most, and instancing takes its own.
const MOST_ATTRIBUTES = 7;

/** A survey of the scene from above over `min`..`min + size` (x and z): the height of the highest thing over each cell. */
export function createSurvey(min, size, { cells = SURVEY_CELLS, finest = SURVEY_FINEST } = {}) {
  const step = Math.max(finest, Math.max(size[0], size[1]) / cells), nx = Math.max(2, Math.ceil(size[0] / step)), nz = Math.max(2, Math.ceil(size[1] / step));
  return { nx, nz, step, min: [min[0], min[1]], top: new Float32Array(nx * nz).fill(-Infinity), low: null };
}

/** Lays one triangle (world space) into a survey: each cell under it keeps the highest thing seen there. */
export function surveyTriangle(survey, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const { nx, nz, step, min, top } = survey;
  const x0 = (ax - min[0]) / step, z0 = (az - min[1]) / step, x1 = (bx - min[0]) / step, z1 = (bz - min[1]) / step, x2 = (cx - min[0]) / step, z2 = (cz - min[1]) / step;
  const area = (x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0);
  // Seen from above a wall is a line: it holds no rain, and the top of it is some other triangle.
  if (Math.abs(area) < 1e-9) return;
  const fromX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), toX = Math.min(nx - 1, Math.ceil(Math.max(x0, x1, x2)));
  const fromZ = Math.max(0, Math.floor(Math.min(z0, z1, z2))), toZ = Math.min(nz - 1, Math.ceil(Math.max(z0, z1, z2)));
  const inv = 1 / area, slack = -.02;
  for (let iz = fromZ; iz <= toZ; iz++) {
    const pz = iz + .5;
    for (let ix = fromX; ix <= toX; ix++) {
      const px = ix + .5;
      const w1 = ((px - x0) * (z2 - z0) - (x2 - x0) * (pz - z0)) * inv, w2 = ((x1 - x0) * (pz - z0) - (px - x0) * (z1 - z0)) * inv, w0 = 1 - w1 - w2;
      if (w0 < slack || w1 < slack || w2 < slack) continue;
      const y = w0 * ay + w1 * by + w2 * cy, at = iz * nx + ix;
      if (y > top[at]) top[at] = y;
    }
  }
}

const corner = new Vector3(), other = new Vector3(), third = new Vector3();

/** Lays a mesh into a survey. Things placed by the thousand (grass, leaves) are left out: rain falls through them. */
export function surveyMesh(survey, mesh) {
  const geometry = mesh.geometry, position = geometry?.attributes?.position;
  if (!position || mesh.isInstancedMesh || position.isInterleavedBufferAttribute && !position.data) return false;
  const index = geometry.index, corners = index ? index.count : position.count, start = Math.max(0, geometry.drawRange?.start ?? 0), end = Math.min(corners, start + (geometry.drawRange?.count ?? Infinity));
  for (let i = start; i + 2 < end; i += 3) {
    corner.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    other.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
    third.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
    surveyTriangle(survey, corner.x, corner.y, corner.z, other.x, other.y, other.z, third.x, third.y, third.z);
  }
  return true;
}

/**
 * Works out, for every cell of a survey, how far its ground lies under the
 * ground around it (metres; a little below zero where it stands above it,
 * as the crown of a road does): the mean height of what lies
 * within `around` metres and is the same ground, less its own. A kerb, being
 * the same ground a step up, raises the mean beside it, and the gutter at its
 * foot comes out low. A house wall is not the same ground and changes nothing.
 */
export function settleSurvey(survey, { around = AROUND, same = SAME_GROUND } = {}) {
  const { nx, nz, step, top } = survey, reach = Math.max(1, Math.round(around / step)), along = new Float32Array(nx * nz), low = new Float32Array(nx * nz);
  // Across, then down: each pass takes the mean of the neighbours that are the same ground as the cell in the middle.
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const at = iz * nx + ix, here = top[at];
    if (here === -Infinity) { along[at] = -Infinity; continue; }
    let sum = 0, count = 0;
    for (let d = Math.max(0, ix - reach), last = Math.min(nx - 1, ix + reach); d <= last; d++) { const there = top[iz * nx + d]; if (there - here < same && here - there < same) { sum += there; count++; } }
    along[at] = sum / count;
  }
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const at = iz * nx + ix, here = top[at];
    if (here === -Infinity) continue;
    let sum = 0, count = 0;
    for (let d = Math.max(0, iz - reach), last = Math.min(nz - 1, iz + reach); d <= last; d++) { const there = top[d * nx + ix]; if (there - here < same && here - there < same) { sum += along[d * nx + ix]; count++; } }
    low[at] = Math.max(-RAISED, sum / count - here);
  }
  survey.low = low;
  return survey;
}

/**
 * How low the ground at a point is, read from a settled survey: zero unless
 * the point is on top of the scene there, since what lies under a roof or a
 * bridge deck was not what the survey saw.
 */
export function lowAt(survey, x, y, z) {
  const { nx, nz, step, min, top, low } = survey, fx = (x - min[0]) / step - .5, fz = (z - min[1]) / step - .5;
  if (!low || fx < -.5 || fz < -.5 || fx > nx - .5 || fz > nz - .5) return 0;
  const ix = Math.min(nx - 2, Math.max(0, Math.floor(fx))), iz = Math.min(nz - 2, Math.max(0, Math.floor(fz))), tx = Math.min(1, Math.max(0, fx - ix)), tz = Math.min(1, Math.max(0, fz - iz));
  let sum = 0, weight = 0;
  for (let dz = 0; dz <= 1; dz++) for (let dx = 0; dx <= 1; dx++) {
    const at = (iz + dz) * nx + ix + dx, share = (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz);
    // A neighbouring cell on a kerb, or one that saw a roof, says nothing of this ground.
    if (share <= 0 || Math.abs(top[at] - y) > .05) continue;
    sum += low[at] * share; weight += share;
  }
  return weight > 0 ? sum / weight : 0;
}

const world = new Vector3(), upward = new Vector3(), turn = new Matrix3();

/**
 * The height of the highest thing over a place, as the survey saw it from above: where a raindrop lands. Null beyond
 * the survey and where nothing stands, which leaves it to whoever asks to say where the rain ends there.
 */
export function topAt(survey, x, z) {
  if (!survey) return null;
  const { nx, nz, step, min, top } = survey, ix = Math.floor((x - min[0]) / step), iz = Math.floor((z - min[1]) / step);
  if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return null;
  const y = top[iz * nx + ix];
  return y === -Infinity ? null : y;
}

/**
 * Tells the ground of a scene where it is low. `meshes` are its solid
 * surfaces; `min` and `size` ([x, z]) the ground they cover. Each geometry
 * with a shape of its own gets an attribute (`LOW`) with a number for every
 * vertex that faces up. A geometry drawn in several places is left alone, as
 * one set of numbers cannot be right in two places, and so is a slab too
 * simple to have hollows. Returns how many geometries were told.
 */
export function bakeHollows(meshes, min, size, options = {}) {
  const uses = new Map(), ground = [];
  for (const mesh of meshes) { if (mesh?.geometry) uses.set(mesh.geometry, (uses.get(mesh.geometry) || 0) + 1); }
  const survey = createSurvey(min, size, options);
  for (const mesh of meshes) if (surveyMesh(survey, mesh)) ground.push(mesh);
  settleSurvey(survey, options);
  // Whoever lets the rain fall wants the same picture from above: where each drop lands (`topAt`).
  options.seen?.(survey);
  let told = 0;
  for (const mesh of ground) {
    const geometry = mesh.geometry, position = geometry.attributes.position, normal = geometry.attributes.normal, had = geometry.attributes[LOW];
    if (uses.get(geometry) > 1 || !normal || position.count < FEWEST || position.count > MOST || (!had && Object.keys(geometry.attributes).length >= MOST_ATTRIBUTES)) continue;
    const values = had?.count === position.count ? had.array : new Float32Array(position.count);
    turn.getNormalMatrix(mesh.matrixWorld);
    let any = false;
    for (let i = 0; i < position.count; i++) {
      upward.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      world.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const low = upward.y > .7 ? lowAt(survey, world.x, world.y, world.z) : 0;
      values[i] = low; if (low > .002) any = true;
    }
    // A geometry with no hollow anywhere keeps its buffers as they were: a kerb, a step, a crate.
    if (!any && !had) continue;
    if (had?.count === position.count) had.needsUpdate = true;
    else {
      geometry.setAttribute(LOW, new BufferAttribute(values, 1));
      // The node renderer reads an attribute only if it was there when the surface was built: built again, it is.
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (material) material.needsUpdate = true;
    }
    told++;
  }
  return told;
}

/**
 * How much of a place is under standing water (0 to 1), as the shaders have
 * it, less the patches a shapeless floor gets: `low` is how far the ground
 * lies under what is around it, `up` the height of its normal, `pool` how
 * much water has gathered (0 to 1).
 */
export function standingWater(low, up, pool) {
  const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const level = .04 + (.003 - .04) * pool;
  return ease(level, level + .006, low) * ease(.955, .992, up) * ease(0, .15, pool);
}

/**
 * How the weather moves the wet of the world on by `dt` seconds. `rain` is
 * how hard it is raining (0 to 1). A film of water comes in seconds and dries
 * in a minute; standing water gathers more slowly and is the last to go.
 */
export function wetAfter({ film = 0, pool = 0 } = {}, rain, dt) {
  const hard = Math.min(1, Math.max(0, +rain || 0)), step = Math.min(.5, Math.max(0, +dt || 0));
  return {
    film: hard > film ? Math.min(hard, film + step * hard / 5) : Math.max(hard, film - step / 70),
    pool: hard > pool ? Math.min(hard, pool + step * hard / 16) : Math.max(hard, pool - step / 140),
  };
}

const PARS_VERTEX = `
attribute float ${LOW};
varying float vWetLow;`;

const PARS = `
uniform vec4 uWet; // the film of water on what the rain reaches, the water standing, how hard it rains now, the time
varying float vWetLow;
// How open the sky is straight over a place, from the grid the shade is read from.
float wetSky( vec3 at ) {
  if ( uShadeLook.x <= 0.0 ) return 1.0;
  vec3 uvw = ( at + vec3( 0.0, uShadeCell.y * uShadeLook.y, 0.0 ) - uShadeMin ) * uShadeInv;
  vec3 edge = min( uvw, 1.0 - uvw );
  if ( min( min( edge.x, edge.y ), edge.z ) < 0.0 ) return 1.0;
  vec4 kept = texture( uShade, uvw );
  return clamp( kept.a + 0.6666667 * ( kept.g - 0.5 ) * ${SHADE_SPREAD.toFixed(1)}, 0.0, 1.0 );
}
float wetHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wetNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wetHash( i ), wetHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wetHash( i + vec2( 0.0, 1.0 ) ), wetHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// The rings of drops: one drop to a cell, at its own moment, summed over the cell and those round it.
float wetRings( vec2 at, float phase ) {
  vec2 cell = floor( at ), local = fract( at );
  float sum = 0.0;
  for ( int dy = - 1; dy <= 1; dy ++ ) for ( int dx = - 1; dx <= 1; dx ++ ) {
    vec2 id = cell + vec2( float( dx ), float( dy ) );
    float d = length( local - vec2( float( dx ), float( dy ) ) - vec2( wetHash( id ), wetHash( id + 3.7 ) ) );
    float age = fract( phase + wetHash( id + 7.1 ) );
    sum += sin( 34.0 * ( d - age * 0.55 ) ) * smoothstep( 0.12, 0.0, abs( d - age * 0.55 ) ) * ( 1.0 - age );
  }
  return sum;
}`;

const WET = `
if ( uWet.x + uWet.y > 0.002 ) {
  vec3 wetN = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );
  vec3 wetAt = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
  float wetOpen = smoothstep( 0.12, 0.45, wetSky( wetAt ) ), wetUp = smoothstep( 0.2, 0.8, wetN.y );
  // A film of water on what the rain reaches: all of what faces up, less of a wall, none of an underside.
  float wetFilm = uWet.x * wetOpen * smoothstep( - 0.25, 0.1, wetN.y ) * mix( 0.45, 1.0, wetUp );
  // Water stands where the ground is low and level. A floor with no shape of its own is given the shallow rise and
  // fall of a real pavement, a few millimetres over a few metres.
  float wetLevel = mix( 0.04, 0.003, uWet.y );
  float wetRise = ( wetNoise( wetAt.xz * 0.23 ) * 0.6 + wetNoise( wetAt.xz * 0.71 + 17.0 ) * 0.4 - 0.5 ) * 0.016;
  float wetPool = smoothstep( wetLevel, wetLevel + 0.006, vWetLow + wetRise ) * smoothstep( 0.955, 0.992, wetN.y ) * smoothstep( 0.0, 0.15, uWet.y ) * wetOpen;
  // Stone, tarmac, wood and earth drink the water and go dark; metal and glaze only shine.
  float wetPorous = clamp( ( roughnessFactor - 0.45 ) / 0.4, 0.0, 1.0 ) * ( 1.0 - metalnessFactor );
  // A colour is not always a colour: tints laid on by vertex can leave a channel a hair under nothing, and a power of
  // that is no number at all. One such pixel in the picture a level is lit by (gen3d/reflections.js) is spread over
  // all of it when the picture is blurred, and every surface went black the first time it rained.
  vec3 wetBase = max( diffuseColor.rgb, vec3( 0.0001 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, pow( wetBase, vec3( 1.4 ) ), wetFilm * wetPorous ) * mix( 1.0, 0.92, wetFilm ) * mix( 1.0, 0.55, wetPool );
  roughnessFactor = mix( mix( roughnessFactor, min( roughnessFactor, mix( 0.42, 0.2, wetUp ) ), wetFilm ), 0.03, wetPool );
  shadeMirror = wetPool;
  vec2 wetRing = vec2( 0.0 ), wetOn = wetAt.xz * 5.5;
  // Rings too far off to draw would only glitter: they fade out before they are smaller than the pixels showing them.
  float wetNear = 1.0 - smoothstep( 0.2, 0.55, fwidth( wetOn.x ) + fwidth( wetOn.y ) );
  if ( wetPool > 0.01 && uWet.z * wetNear > 0.01 ) {
    float wetPhase = uWet.w * 1.7, wetHere = wetRings( wetOn, wetPhase );
    wetRing = vec2( wetRings( wetOn + vec2( 0.03, 0.0 ), wetPhase ) - wetHere, wetRings( wetOn + vec2( 0.0, 0.03 ), wetPhase ) - wetHere ) * ( 0.4 * uWet.z * wetNear );
  }
  // Water fills the grain of what it wets, and lies level where it stands.
  vec3 wetLevelled = normalize( ( viewMatrix * vec4( normalize( vec3( - wetRing.x, 1.0, - wetRing.y ) ), 0.0 ) ).xyz );
  normal = normalize( mix( mix( normal, nonPerturbedNormal, wetFilm * 0.3 ), wetLevelled, wetPool ) );
}`;

// The same for the node renderer (gpu.js): `PARS` and `WET` above, term for term.
const hash = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const noise = Fn(([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
});
const rings = Fn(([at, phase]) => {
  const cell = floor(at), local = fract(at), sum = float(0).toVar();
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const id = cell.add(vec2(dx, dy)), d = length(local.sub(vec2(dx, dy)).sub(vec2(hash(id), hash(id.add(3.7)))));
    const age = fract(phase.add(hash(id.add(7.1)))), off = d.sub(age.mul(.55));
    sum.addAssign(sin(off.mul(34)).mul(smoothstep(.12, 0, abs(off))).mul(age.oneMinus()));
  }
  return sum;
});

function wetNodes(material, holder) {
  const wet = shared(holder.uniforms.uWet), s = holder.shade.uniforms, from = shared(s.uShadeMin), inv = shared(s.uShadeInv), cell = shared(s.uShadeCell), look = shared(s.uShadeLook);
  const base = { color: drawn.color(material), roughness: drawn.roughness(material), metalness: drawn.metalness(material), normal: drawn.normal(material) };
  // A geometry that was told nothing of its hollows has none: the attribute is read only where it exists.
  const low = Fn(({ geometry }) => (geometry?.attributes?.[LOW] ? attribute(LOW, 'float') : float(0)))();
  const sky = Fn(() => {
    const seen = float(1).toVar(), uvw = positionWorld.add(vec3(0, cell.y.mul(look.y), 0)).sub(from).mul(inv), edge = min(uvw, uvw.oneMinus());
    If(look.x.greaterThan(0).and(min(min(edge.x, edge.y), edge.z).greaterThanEqual(0)), () => {
      const kept = texture3D(holder.shade.texture, uvw);
      seen.assign(clamp(kept.a.add(kept.g.sub(.5).mul(SHADE_SPREAD * 2 / 3)), 0, 1));
    });
    return seen;
  })();
  const n = Fn(({ material: built }) => (built.side === DoubleSide ? normalWorldGeometry.mul(faceDirection) : normalWorldGeometry))();
  const up = smoothstep(.2, .8, n.y), at = positionWorld.xz;
  // The film of water on the place, and the water standing on it: nothing is looked up while the world is dry.
  const state = Fn(() => {
    const out = vec2(0).toVar();
    // The surface's normal is worked out here, before the branch. The renderer works a shared value out where it is
    // first read: read first inside the branch, it was worked out only while it rained, and everything that read it
    // afterwards (the shade, the roughness) found nothing in a dry world.
    const lean = n.y.toVar();
    If(wet.x.add(wet.y).greaterThan(.002), () => {
      const open = smoothstep(.12, .45, sky), level = mix(.04, .003, wet.y);
      const rise = noise(at.mul(.23)).mul(.6).add(noise(at.mul(.71).add(17)).mul(.4)).sub(.5).mul(.016);
      out.assign(vec2(wet.x.mul(open).mul(smoothstep(-.25, .1, lean)).mul(mix(.45, 1, smoothstep(.2, .8, lean))),
        smoothstep(level, level.add(.006), low.add(rise)).mul(smoothstep(.955, .992, lean)).mul(smoothstep(0, .15, wet.y)).mul(open)));
    });
    return out;
  })();
  const film = state.x, pool = state.y;
  material.colorNode = Fn(() => {
    const porous = clamp(base.roughness.sub(.45).div(.4), 0, 1).mul(base.metalness.oneMinus());
    // Never the power of a channel under nothing (see `wetBase` in the GLSL above).
    return vec4(mix(base.color.rgb, pow(max(base.color.rgb, vec3(.0001)), vec3(1.4)), film.mul(porous)).mul(mix(1, .92, film)).mul(mix(1, .55, pool)), base.color.a);
  })();
  material.roughnessNode = mix(mix(base.roughness, min(base.roughness, mix(.42, .2, up)), film), .03, pool);
  // A puddle mirrors the room it lies in and is not shaded a second time (see `shadeMirror` in shade.js).
  material.aoNode = mix(drawn.ao(material), 1, pool);
  material.normalNode = Fn(({ material: built }) => {
    const ring = vec2(0).toVar(), where = at.mul(5.5), near = smoothstep(.2, .55, fwidth(where.x).add(fwidth(where.y))).oneMinus();
    If(pool.greaterThan(.01).and(wet.z.mul(near).greaterThan(.01)), () => {
      const phase = wet.w.mul(1.7), here = rings(where, phase);
      ring.assign(vec2(rings(where.add(vec2(.03, 0)), phase).sub(here), rings(where.add(vec2(0, .03)), phase).sub(here)).mul(wet.z.mul(near).mul(.4)));
    });
    const levelled = normalize(cameraViewMatrix.mul(vec4(normalize(vec3(ring.x.negate(), 1, ring.y.negate())), 0)).xyz);
    const plain = cameraViewMatrix.mul(vec4(built.side === DoubleSide ? normalWorldGeometry.mul(faceDirection) : normalWorldGeometry, 0)).xyz;
    return normalize(mix(mix(base.normal, plain, film.mul(.3)), levelled, pool));
  })();
}

/** Whether a material gets wet: one that takes the scene's measured shade, and has not opted out. */
export const wets = (material, shade) => !!material && shadedBy(material) === shade && material.userData?.wet !== false && !material.userData?.wetSurface;

const dressed = new WeakSet();

/** Has a material get wet as `holder` says. Keeps whatever the material already does when it compiles. */
export function wetMaterial(material, holder) {
  if (dressed.has(material)) return true;
  if (!wets(material, holder.shade)) return false;
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  dressed.add(material);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, holder.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWetLow = ${LOW};`);
    shader.fragmentShader = shader.fragmentShader
      // After the shade's own declarations, which were put in after `common` and are read here.
      .replace('#include <dithering_pars_fragment>', `#include <dithering_pars_fragment>\n${PARS}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `${WET}\n#include <clearcoat_normal_fragment_begin>`);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|wet`;
  dressAlike(material, holder, 'wet', () => wetNodes(material, holder));
  pairHook(material, under);
  material.needsUpdate = true;
  return true;
}

/**
 * One viewer's rain on the ground: how wet the world is, and the means to
 * have its surfaces show it. `shade` is the viewer's measured shade, which
 * says where the sky is open.
 */
export function createWetness(shade) {
  const uniforms = { uWet: { value: new Vector4(0, 0, 0, 0) } };
  const holder = {
    uniforms, shade, film: 0, pool: 0,
    /** Moves the wet of the world on by `dt` seconds of rain falling `rain` hard (0 to 1), at `time` seconds. */
    rain(rain, dt, time = 0) {
      ({ film: holder.film, pool: holder.pool } = wetAfter(holder, rain, dt));
      uniforms.uWet.value.set(holder.film, holder.pool, Math.min(1, Math.max(0, +rain || 0)), time % 1000);
      return holder.film;
    },
    /** Sets how wet the world is at once: for a scene that opens in the rain, and for tests. */
    set({ film = holder.film, pool = holder.pool, rain = uniforms.uWet.value.z, time = uniforms.uWet.value.w } = {}) {
      holder.film = film; holder.pool = pool;
      uniforms.uWet.value.set(film, pool, rain, time);
    },
    /** Has every surface under `root` that takes the shade get wet too. Returns how many materials were dressed. */
    dress(root) {
      const seen = new Set();
      root?.traverse?.(node => {
        if (!node.isMesh || node.userData?.wet === false) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (material && !seen.has(material) && wetMaterial(material, holder)) seen.add(material);
      });
      return seen.size;
    },
  };
  return holder;
}
