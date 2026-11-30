import * as THREE from 'three';
import { Break, Fn, If, Loop, abs, clamp, cross, dFdx, dFdy, dot, float, length, max, mix, normalize, positionView, select, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { dressAlike, drawn, hookOf, ofMaterial, pairHook, shared } from './gpu.js';

// Relief: surfaces drawn with real depth. A material whose normal map has a
// height field on record is traced through that field for every pixel
// (parallax occlusion), so mortar sits behind the brick face and a cobble hides
// the joint beyond it, instead of both being shaded onto a flat sheet.
//
// The field is found by the normal map's image, so nothing about a material
// changes: the bundled photographic sets carry no height map, and one is worked
// out from their normals after they load.

const reliefs = new WeakMap();
let registered = 0;

/** Counts registrations, so a viewer knows when to look at its materials again. */
export const reliefRevision = () => registered;

/** Puts a height field (0 deepest, 1 the surface) on record for a normal map. `depth` is in metres. */
export function registerRelief(normalMap, height, channel, depth) {
  reliefs.set(normalMap.source, { height, channel, depth });
  registered++;
}

const TRACE = /* glsl */`
uniform float reliefDepth;
uniform sampler2D reliefMap;
vec2 reliefBase = vec2( 0.0 );
vec2 reliefShift = vec2( 0.0 );
// How far the texture slides under this pixel: the eye's ray is walked down into the height field
// until it goes under, and the last two steps are joined for the crossing.
vec2 reliefTrace() {
  vec2 uv = vNormalMapUv;
  reliefBase = uv;
  vec3 at = - vViewPosition;
  float fade = 1.0 - smoothstep( RELIEF_FAR * 0.5, RELIEF_FAR, length( at ) );
  if ( fade <= 0.0 ) return vec2( 0.0 );
  vec3 px = dFdx( at ), py = dFdy( at );
  vec2 ux = dFdx( uv ), uy = dFdy( uv );
  float det = ux.x * uy.y - uy.x * ux.y;
  if ( abs( det ) < 1e-14 ) return vec2( 0.0 );
  // Metres along the surface for one unit of each texture axis.
  vec3 T = ( px * uy.y - py * ux.y ) / det, B = ( py * ux.x - px * uy.x ) / det;
  vec3 N = normalize( cross( px, py ) ), V = normalize( vViewPosition );
  float nv = dot( N, V );
  if ( nv < 0.0 ) { N = - N; nv = - nv; }
  vec3 slide = ( N * nv - V ) / max( nv, 0.28 );
  float tt = dot( T, T ), bb = dot( B, B ), tb = dot( T, B ), gram = tt * bb - tb * tb;
  if ( gram < 1e-20 ) return vec2( 0.0 );
  vec2 span = vec2( dot( slide, T ) * bb - dot( slide, B ) * tb, dot( slide, B ) * tt - dot( slide, T ) * tb ) / gram * reliefDepth * fade;
  float layer = 1.0 / mix( float( RELIEF_STEPS ), float( RELIEF_STEPS ) * 0.34, nv );
  float ray = 0.0, last = 0.0, top = 1.0 - textureGrad( reliefMap, uv, ux, uy ).RELIEF_CH, before = top;
  for ( int i = 0; i < RELIEF_STEPS; i ++ ) {
    if ( ray >= top ) break;
    last = ray; before = top;
    ray += layer;
    top = 1.0 - textureGrad( reliefMap, uv + span * ray, ux, uy ).RELIEF_CH;
  }
  float a = before - last, b = top - ray;
  return span * ( a - b > 1e-5 ? mix( last, ray, clamp( a / ( a - b ), 0.0, 1.0 ) ) : ray );
}
`;

// The same trace for the node renderer (gpu.js): how far the texture slides under a pixel, in the mesh's own texture
// coordinates. Every map laid out like the normal map is then read that much further along.
// Nothing here is the material's own: how its normal map is laid is read from whichever material is being drawn, so
// every material on one height field holds the same nodes and the node renderer builds one shader for them all.
let laidOf = null;
function reliefNodes(material, relief, uniforms, { steps, far }) {
  const laid = laidOf ||= ofMaterial(new THREE.Matrix3(), drawing => drawing.normalMap?.matrix), depth = shared(uniforms.reliefDepth), base = uv(material.normalMap.channel);
  const onMap = at => laid.mul(vec3(at, 1)).xy;
  const shift = Fn(() => {
    const at = positionView, fade = smoothstep(far * .5, far, length(at)).oneMinus();
    const px = dFdx(at), py = dFdy(at), ux = dFdx(base), uy = dFdy(base), gx = dFdx(onMap(base)), gy = dFdy(onMap(base));
    const det = ux.x.mul(uy.y).sub(uy.x.mul(ux.y)), turn = select(abs(det).lessThan(1e-14), float(1), det);
    // Metres along the surface for one unit of each texture axis.
    const T = px.mul(uy.y).sub(py.mul(ux.y)).div(turn), B = py.mul(ux.x).sub(px.mul(uy.x)).div(turn);
    const V = normalize(at.negate()), facing = normalize(cross(px, py)), towards = dot(facing, V), N = select(towards.lessThan(0), facing.negate(), facing), nv = abs(towards);
    const slide = N.mul(nv).sub(V).div(max(nv, .28));
    const tt = dot(T, T), bb = dot(B, B), tb = dot(T, B), gram = tt.mul(bb).sub(tb.mul(tb));
    const traced = fade.greaterThan(0).and(abs(det).greaterThanEqual(1e-14)).and(gram.greaterThanEqual(1e-20));
    const span = vec2(dot(slide, T).mul(bb).sub(dot(slide, B).mul(tb)), dot(slide, B).mul(tt).sub(dot(slide, T).mul(tb))).div(max(gram, 1e-20)).mul(depth).mul(fade).toVar();
    const surface = at2 => texture(relief.height, onMap(at2)).grad(gx, gy)[relief.channel].oneMinus();
    const layer = float(1).div(mix(steps, steps * .34, nv)), ray = float(0).toVar(), last = float(0).toVar(), top = surface(base).toVar(), before = float(top).toVar();
    // The eye's ray is walked down into the height field until it goes under, and the last two steps are joined for the crossing.
    Loop(Math.round(steps), () => {
      If(ray.greaterThanEqual(top).or(traced.not()), () => { Break(); });
      last.assign(ray); before.assign(top);
      ray.addAssign(layer);
      top.assign(surface(base.add(span.mul(ray))));
    });
    const a = before.sub(last), b = top.sub(ray);
    return select(traced, span.mul(select(a.sub(b).greaterThan(1e-5), mix(last, ray, clamp(a.div(a.sub(b)), 0, 1)), ray)), vec2(0));
  })().toVar('reliefShift');
  // A map slides if it lies as the normal map does; anything else, such as a lightmap on other coordinates, stays put.
  // Asked of the material as it is when drawn, so a painting that replaces its photograph later slides too.
  const lies = (map, like) => !!map && !!like && (map === like || (map.channel === like.channel && map.repeat.equals(like.repeat) && map.offset.equals(like.offset) && map.rotation === like.rotation));
  const slid = { getUV: (map, { material: built }) => ([built.map, built.roughnessMap, built.metalnessMap, built.aoMap, built.normalMap].includes(map.value) && lies(map.value, built.normalMap) ? map.getDefaultUV().add(shift) : null) };
  for (const [slot, read] of [['colorNode', drawn.color], ['roughnessNode', drawn.roughness], ['metalnessNode', drawn.metalness], ['normalNode', drawn.normal], ['aoNode', drawn.ao]]) material[slot] = read(material).context(slid);
}

const hooked = new WeakMap();

/**
 * Gives a material relief if its normal map has a height field on record.
 * Whatever the material already does to its program is kept and runs first.
 * Returns whether it applied.
 */
export function reliefMaterial(material, { steps = 20, far = 16 } = {}) {
  const m = material;
  if (!m?.isMeshStandardMaterial || !m.normalMap || m.normalMapType !== THREE.TangentSpaceNormalMap || m.userData.relief === false) return false;
  const relief = reliefs.get(m.normalMap.source);
  if (!relief || hooked.get(m) === m.onBeforeCompile) return false;
  const normal = m.normalMap;
  // Only maps laid out like the normal map slide with it; a lightmap on other coordinates must stay put.
  const follows = t => !!t && t.channel === normal.channel && t.repeat.equals(normal.repeat) && t.offset.equals(normal.offset) && t.rotation === normal.rotation;
  const slots = [['USE_MAP', 'vMapUv', m.map], ['USE_ROUGHNESSMAP', 'vRoughnessMapUv', m.roughnessMap], ['USE_METALNESSMAP', 'vMetalnessMapUv', m.metalnessMap], ['USE_AOMAP', 'vAoMapUv', m.aoMap]]
    .filter(([, , texture]) => follows(texture));
  const defines = [`#define RELIEF_STEPS ${Math.round(steps)}`, `#define RELIEF_FAR ${far.toFixed(1)}`, `#define RELIEF_CH ${relief.channel}`].join('\n');
  const slide = ['#define vNormalMapUv ( vNormalMapUv + reliefShift )', ...slots.map(([flag, name]) => `#ifdef ${flag}\n#define ${name} ( ${name} + reliefShift )\n#endif`)].join('\n');
  const before = hookOf(m);
  const key = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey : null;
  const signature = `|relief:${Math.round(steps)}:${far}:${relief.channel}:${slots.map(([flag]) => flag).join(',')}`;
  // One pair for every material on this height field: both renderers read them, and nodes made from them are shared.
  const uniforms = relief.uniforms ||= { reliefDepth: { value: relief.depth }, reliefMap: { value: relief.height } };
  m.onBeforeCompile = (shader, renderer) => {
    before?.call(m, shader, renderer);
    if (!shader.fragmentShader.includes('void main() {') || shader.fragmentShader.includes('reliefTrace')) return;
    shader.uniforms.reliefDepth = uniforms.reliefDepth;
    shader.uniforms.reliefMap = uniforms.reliefMap;
    shader.fragmentShader = shader.fragmentShader
      // The tangent frame is taken from the texture as it lies, not as it slides.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('vNormalMapUv', 'reliefBase'))
      .replace('void main() {', `${defines}\n${TRACE}\n${slide}\nvoid main() {\n\treliefShift = reliefTrace();`);
  };
  m.customProgramCacheKey = () => (key ? key.call(m) : before ? before.toString() : '') + signature;
  dressAlike(m, relief, `relief:${Math.round(steps)}:${far}:${normal.channel}`, () => reliefNodes(m, relief, uniforms, { steps, far }));
  pairHook(m, before);
  m.userData.relief = relief.depth;
  hooked.set(m, m.onBeforeCompile);
  m.needsUpdate = true;
  return true;
}

/** Looks through a scene for materials that can take relief; call it again as things are added. */
export function createReliefWatch(scene, options) {
  const seen = new WeakSet();
  return () => {
    let applied = 0;
    scene.traverse(object => {
      if (!object.material) return;
      for (const one of Array.isArray(object.material) ? object.material : [object.material]) {
        if (seen.has(one)) continue;
        // A photographed set's height arrives after its picture, so a normal-mapped material
        // without one yet is looked at again next time.
        if (reliefMaterial(one, options)) { seen.add(one); applied++; }
        else if (!one.normalMap) seen.add(one);
      }
    });
    return applied;
  };
}

// ── Height from a normal map ─────────────────────────────────────────────────

/** In-place radix-2 transform of `n` values spaced `step` apart from `start`. */
function fft(re, im, start, step, n, cos, sin, inverse) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = start + i * step, b = start + j * step, r = re[a], q = im[a];
      re[a] = re[b]; im[a] = im[b]; re[b] = r; im[b] = q;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, stride = cos.length * 2 / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * stride], s = inverse ? sin[k * stride] : -sin[k * stride];
        const a = start + (i + k) * step, b = a + half * step;
        const r = re[b] * c - im[b] * s, q = re[b] * s + im[b] * c;
        re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q;
      }
    }
  }
}

function fft2(re, im, n, inverse) {
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) { cos[k] = Math.cos(2 * Math.PI * k / n); sin[k] = Math.sin(2 * Math.PI * k / n); }
  for (let y = 0; y < n; y++) fft(re, im, y * n, 1, n, cos, sin, inverse);
  for (let x = 0; x < n; x++) fft(re, im, x, n, n, cos, sin, inverse);
}

/**
 * The height field a tangent-space normal map (OpenGL convention) describes.
 * `pixels` is `size`² RGBA bytes with the first row at the top of the image, as
 * a canvas returns them; the result is `size`² bytes with the first row at v = 0.
 * The slopes are integrated in the frequency domain, which suits a map that
 * tiles; swells longer than a third of the tile are left out, since on a wall
 * they are only the photograph's drift and would use up the range.
 */
export function heightFromNormalPixels(pixels, size) {
  if (size < 2 || (size & (size - 1)) !== 0) throw new Error('Relief height needs a power-of-two size');
  const count = size * size, re = new Float32Array(count), im = new Float32Array(count);
  let meanP = 0, meanQ = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, to = (size - 1 - y) * size + x, nz = Math.max(.1, pixels[from + 2] / 127.5 - 1);
    const p = Math.max(-4, Math.min(4, -(pixels[from] / 127.5 - 1) / nz)), q = Math.max(-4, Math.min(4, -(pixels[from + 1] / 127.5 - 1) / nz));
    re[to] = p; im[to] = q; meanP += p; meanQ += q;
  }
  meanP /= count; meanQ /= count;
  for (let i = 0; i < count; i++) { re[i] -= meanP; im[i] -= meanQ; }
  fft2(re, im, size, false);
  const hr = new Float32Array(count), hi = new Float32Array(count), cut = Math.pow(2 * Math.PI * 3 / size, 2);
  for (let ky = 0; ky < size; ky++) for (let kx = 0; kx < size; kx++) {
    const i = ky * size + kx, j = ((size - ky) % size) * size + ((size - kx) % size);
    const wx = 2 * Math.PI * (kx <= size / 2 ? kx : kx - size) / size, wy = 2 * Math.PI * (ky <= size / 2 ? ky : ky - size) / size, w = wx * wx + wy * wy;
    if (w === 0) continue;
    const pr = (re[i] + re[j]) / 2, pi = (im[i] - im[j]) / 2, qr = (im[i] + im[j]) / 2, qi = -(re[i] - re[j]) / 2, gain = 1 / (w + cut);
    hr[i] = (wx * pi + wy * qi) * gain; hi[i] = -(wx * pr + wy * qr) * gain;
  }
  fft2(hr, hi, size, true);
  // Stretch between the 1st and 99th hundredths, so a stray pit does not flatten everything else.
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < count; i++) { if (hr[i] < low) low = hr[i]; if (hr[i] > high) high = hr[i]; }
  const bins = new Uint32Array(1024), scale = 1023 / Math.max(1e-9, high - low);
  for (let i = 0; i < count; i++) bins[Math.floor((hr[i] - low) * scale)]++;
  let from = 0, to = 1023;
  for (let sum = 0; from < 1023 && (sum += bins[from]) < count * .01; from++);
  for (let sum = 0; to > 0 && (sum += bins[to]) < count * .01; to--);
  const floor = low + from / scale, range = Math.max(1e-9, low + to / scale - floor), out = new Uint8Array(count);
  for (let i = 0; i < count; i++) out[i] = Math.max(0, Math.min(255, Math.round((hr[i] - floor) / range * 255)));
  return out;
}

/** Reads a loaded normal map through a canvas. Null where there is no canvas to read with. */
export function heightFromNormal(image, size = 512) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, size, size);
  return heightFromNormalPixels(context.getImageData(0, 0, size, size).data, size);
}

const waiting = [];
let working = false;
/**
 * Whether a height field is still being worked out. The surface it belongs to changes when it lands, so whoever
 * is about to build every surface of a level (the first capture of its light) does well to wait for it.
 */
export const reliefPending = () => working;
function next() {
  const job = waiting.shift();
  if (!job) { working = false; return; }
  working = true;
  setTimeout(() => { try { job(); } finally { next(); } }, 0);
}

/**
 * Works a height field out of a loaded normal map and puts it on record. One at
 * a time and off the loading path, so a build does not finish any later for it.
 */
export function reliefFromNormal(normalMap, depth, track = () => {}) {
  if (!(depth > 0) || reliefs.has(normalMap.source)) return;
  waiting.push(() => {
    const image = normalMap.image;
    if (!image?.width || reliefs.has(normalMap.source)) return;
    const size = 512, data = heightFromNormal(image, size);
    if (!data) return;
    const height = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.UnsignedByteType);
    height.wrapS = height.wrapT = THREE.RepeatWrapping;
    height.magFilter = THREE.LinearFilter;
    height.minFilter = THREE.LinearMipmapLinearFilter;
    height.generateMipmaps = true;
    height.needsUpdate = true;
    track(height);
    registerRelief(normalMap, height, 'r', depth);
  });
  if (!working) next();
}
