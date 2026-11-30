// Reflections: what a surface mirrors is the place it stands in.
//
// A level used to be mirrored from one spot, the one its player starts on, and
// as if everything seen from there were infinitely far away. A wet road at the
// far end of a street showed the lamps of the square, and when the camera moved
// the reflections moved with it, sliding over the floor like a picture pasted on
// the lens. A shipped game places a reflection capture in every room by hand.
//
// A scene made a moment ago has nobody to place them, so the capture follows
// whoever is looking. It is taken again where they stand once they have walked
// out of the room the last one was taken for, one face of the cube a frame, and
// the old picture gives way to the new over half a second. Each capture comes
// with the box of the room around it, read from the grid the scene's shade was
// measured into (gen3d/shade.js), and a mirrored ray is followed to where it
// leaves that box before the picture is looked up: a lamp reflected in a puddle
// then stays under the lamp, wherever the puddle is seen from.
//
// One picture is the environment for as long as the level is shown. Captures
// are written into it; nothing ever swaps the texture, so neither renderer
// rebuilds a shader when the place changes.

import { CubeCamera, CubeUVReflectionMapping, HalfFloatType, LinearFilter, LinearSRGBColorSpace, NoBlending, PerspectiveCamera, RGBAFormat, ShaderChunk, ShaderMaterial, Vector3, Vector4, WebGLCubeRenderTarget, WebGLRenderTarget } from 'three';
import { Node, NodeMaterial, QuadMesh, RenderTarget } from 'three/webgpu';
import { max, min, mix, normalWorld, normalize, pmremTexture, positionWorld, smoothstep, step, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { dressAlike, hookOf, pairHook, shared } from './gpu.js';

/** How far a side with nothing on it is taken to be, in metres: far enough to be the sky, near enough to be eased towards. */
export const OPEN = 400;
/** The cube a capture is drawn into, a side, and the picture three makes of it (a 256 cube laid out for every roughness). */
export const PROBE_SIZE = 256;
const WIDE = 3 * PROBE_SIZE, HIGH = 4 * PROBE_SIZE;
// How closed a slab of cells must be, across the patch looked at, to be a wall.
const CLOSED = .42;
// How far a wall is looked for, in metres.
const REACH = 60;
// How far to each side of the line looked along a wall is looked for, in metres: wider than a doorway.
const PATCH = 1;
// Seconds the old picture takes to give way to the new one.
const FADE = .55;
// Metres outside its room over which a capture stops being bent to that room.
const MARGIN = 2.5;

const inside = (grid, point) => [0, 1, 2].map(axis => Math.min(grid.cells[axis] - 1, Math.max(0, Math.floor((point[axis] - grid.min[axis]) / grid.cell[axis]))));

/**
 * The room around `point` ([x, y, z], world metres), from the grid the scene's
 * solid surfaces were laid into: on each of the six sides, where the first
 * wall, floor or ceiling stands. A side is looked at over a patch of cells and
 * not along one line, so a doorway is still a wall and a lamp post is not. A
 * side with nothing on it within reach is open, and is put `OPEN` metres off.
 * `floor` is the height the viewer stands on, where it is known better than
 * the grid can say. Returns `{ min, max, open }`, `open` in the order -x, +x,
 * -y, +y, -z, +z.
 */
export function roomAround(grid, point, { reach = REACH, closed = CLOSED, floor = null } = {}) {
  const room = { min: [0, 0, 0], max: [0, 0, 0], open: [], back: 0 };
  const beyond = grid?.cover ? [0, 1, 2].some(axis => point[axis] < grid.min[axis] || point[axis] > grid.min[axis] + grid.size[axis]) : true;
  if (beyond) {
    // Nothing was laid in out here: the place is open on every side, down to the floor if one is known.
    for (let axis = 0; axis < 3; axis++) { room.min[axis] = point[axis] - OPEN; room.max[axis] = point[axis] + OPEN; room.open.push(true, true); }
    if (Number.isFinite(floor) && floor < point[1]) { room.min[1] = floor; room.open[2] = false; }
    return room;
  }
  const { cells, cell, cover } = grid, [nx, ny] = cells, at = inside(grid, point), wide = cell.map(size => Math.max(1, Math.round(PATCH / size)));
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const way of [-1, 1]) {
      let found = null, turned = false;
      for (let out = 0; out * cell[axis] <= reach; out++) {
        const along = at[axis] + way * out;
        if (along < 0 || along >= cells[axis]) break;
        let towards = 0, away = 0, among = 0;
        for (let du = -wide[u]; du <= wide[u]; du++) for (let dv = -wide[v]; dv <= wide[v]; dv++) {
          const where = [0, 0, 0];
          where[axis] = along; where[u] = at[u] + du; where[v] = at[v] + dv;
          if (where[u] < 0 || where[u] >= cells[u] || where[v] < 0 || where[v] >= cells[v]) continue;
          const here = ((where[2] * ny + where[1]) * nx + where[0]) * 6 + axis * 2;
          // A face looking back at the viewer is stored on the side opposite to the way looked along.
          towards += Math.min(1, cover[here + (way > 0 ? 1 : 0)]); away += Math.min(1, cover[here + (way > 0 ? 0 : 1)]);
          among++;
        }
        // In the viewer's own cell only what faces it counts: a floor under its feet is no ceiling. Further out a wall
        // counts whichever way it was wound.
        if (among && Math.min(among, out ? towards + away : towards) / among >= closed) { found = along; turned = away > towards * 2; break; }
      }
      const side = axis * 2 + (way > 0 ? 1 : 0);
      room.open[side] = found === null;
      if (turned) room.back++;
      // The wall is somewhere in its cell: taken at the middle, and never on the viewer's side of where they stand.
      const wall = found === null ? point[axis] + way * OPEN : grid.min[axis] + (found + .5) * cell[axis];
      const edge = way > 0 ? Math.max(wall, point[axis] + cell[axis] * .25) : Math.min(wall, point[axis] - cell[axis] * .25);
      if (way > 0) room.max[axis] = edge; else room.min[axis] = edge;
    }
  }
  if (Number.isFinite(floor) && floor < point[1]) { room.min[1] = floor; room.open[2] = false; }
  return room;
}

/**
 * Whether the place a room was read around is inside something solid, a rock
 * or a wall, and no room at all: shut on every side by surfaces that face
 * away from it. A camera turned about a level by hand passes through such
 * places; nobody walking does.
 */
export const buried = room => !!room && room.open.every(open => !open) && room.back >= 4;

/**
 * The height of the floor under `point`, from the same grid: the middle of
 * the first cell below it that is closed to light coming down. Null where
 * there is none. Coarse (half a cell); the viewer asks the ground itself where
 * it can.
 */
export function floorUnder(grid, point) {
  if (!grid?.cover) return null;
  const { cells, cell, cover } = grid, [nx, ny] = cells, at = inside(grid, point);
  for (let iy = at[1]; iy >= 0; iy--) {
    const here = ((at[2] * ny + iy) * nx + at[0]) * 6 + 2;
    if (cover[here] + cover[here + 1] >= .3) return grid.min[1] + (iy + .5) * cell[1];
  }
  return null;
}

const span = (room, axis) => (room.open[axis * 2] || room.open[axis * 2 + 1] ? Infinity : room.max[axis] - room.min[axis]);

/** Whether two rooms are the same room: every side open in both, or standing within a quarter of the room's width of where it stood. */
export function sameRoom(a, b) {
  if (!a || !b) return false;
  for (let side = 0; side < 6; side++) {
    if (a.open[side] !== b.open[side]) return false;
    if (a.open[side]) continue;
    const axis = side >> 1, slack = Math.max(1.5, .25 * Math.min(span(a, axis), 40));
    if (Math.abs((side & 1 ? a.max : a.min)[axis] - (side & 1 ? b.max : b.min)[axis]) > slack) return false;
  }
  return true;
}

/**
 * Whether the place is due a new capture. `held` is the last one (`{ at,
 * room }`), `place` and `room` where the viewer is now, `since` the seconds
 * since the last was finished. Inside the room it was taken for, a capture
 * bent to that room stays right, and only what the box does not hold (the
 * furniture, a street's far end) drifts: it is left alone until the viewer has
 * crossed half the room. In another room it is wrong at once.
 */
export function probeDue(held, place, room, { since = Infinity, rest = .9 } = {}) {
  if (!held) return true;
  if (since < rest) return false;
  const moved = Math.hypot(place[0] - held.at[0], place[1] - held.at[1], place[2] - held.at[2]);
  if (!sameRoom(held.room, room)) return moved > 1.2;
  const across = Math.min(span(held.room, 0), span(held.room, 2));
  if (Number.isFinite(across)) return moved > Math.min(14, Math.max(3, .5 * across));
  // In the open, what is mirrored is as far as the nearest thing: high over a level the picture hardly changes.
  let near = OPEN;
  for (let side = 0; side < 6; side++) if (!held.room.open[side]) near = Math.min(near, Math.abs((side & 1 ? held.room.max : held.room.min)[side >> 1] - held.at[side >> 1]));
  return moved > Math.max(14, .35 * near);
}

const eased = (a, b, t, centre0, centre1, centre) => {
  // A wall eases from where it stood to where it stands by how near it is, so one that opens to the sky does not fly off in a frame.
  const da = Math.max(.25, Math.abs(a - centre0)), db = Math.max(.25, Math.abs(b - centre1)), way = Math.sign(b - centre1) || Math.sign(a - centre0) || 1;
  return centre + way / ((1 - t) / da + t / db);
};

/** The room and the spot between two captures, `t` of the way from the first to the second. */
export function roomBetween(from, to, t) {
  if (!from || t >= 1) return { at: [...to.at], room: { min: [...to.room.min], max: [...to.room.max], open: [...to.room.open] } };
  const at = [0, 1, 2].map(axis => from.at[axis] + (to.at[axis] - from.at[axis]) * t), room = { min: [0, 0, 0], max: [0, 0, 0], open: [...to.room.open] };
  for (let axis = 0; axis < 3; axis++) {
    room.min[axis] = eased(from.room.min[axis], to.room.min[axis], t, from.at[axis], to.at[axis], at[axis]);
    room.max[axis] = eased(from.room.max[axis], to.room.max[axis], t, from.at[axis], to.at[axis], at[axis]);
  }
  return { at, room };
}

// A mirrored ray is followed to where it leaves the room, and the picture is looked up from the spot it was taken at
// towards that point.
const PARS = `
uniform vec3 uProbeAt;
uniform vec3 uProbeMin;
uniform vec3 uProbeMax;
uniform vec4 uProbeLook; // how much of the bend is taken, and over how many metres outside the room it is let go
vec3 probeLook( vec3 look ) {
  vec3 probeAt = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
  vec3 probeOut = max( uProbeMin - probeAt, probeAt - uProbeMax );
  float probeHeld = uProbeLook.x * ( 1.0 - smoothstep( 0.0, uProbeLook.y, max( max( probeOut.x, probeOut.y ), probeOut.z ) ) );
  if ( probeHeld <= 0.0 ) return look;
  vec3 probeAhead = step( vec3( 0.0 ), look ), probeWay = look + mix( vec3( - 1e-5 ), vec3( 1e-5 ), probeAhead );
  vec3 probeFar = ( mix( uProbeMin, uProbeMax, probeAhead ) - probeAt ) / probeWay;
  float probeReach = max( min( min( probeFar.x, probeFar.y ), probeFar.z ), 0.0 );
  return normalize( mix( look, normalize( probeAt + look * probeReach - uProbeAt ), probeHeld ) );
}`;
const PLAIN = 'reflectVec = inverseTransformDirection( reflectVec, viewMatrix );';
/** three's own lookup of a mirrored ray, with the ray bent to the room first. Null if this three no longer has that line. */
export const LOOKUP = ShaderChunk.envmap_physical_pars_fragment.includes(PLAIN)
  ? `${PARS}\n${ShaderChunk.envmap_physical_pars_fragment.replace(PLAIN, 'reflectVec = probeLook( inverseTransformDirection( reflectVec, viewMatrix ) );')}` : null;

// The same for the node renderer (gpu.js): `probeLook` above, term for term.
function bent(look, holder) {
  const u = holder.uniforms, at = positionWorld, low = shared(u.uProbeMin), high = shared(u.uProbeMax), how = shared(u.uProbeLook);
  const out = max(low.sub(at), at.sub(high)), held = how.x.mul(smoothstep(0, how.y, max(max(out.x, out.y), out.z)).oneMinus());
  const ahead = step(vec3(0), look), way = look.add(mix(vec3(-1e-5), vec3(1e-5), ahead));
  const far = mix(low, high, ahead).sub(at).div(way), reach = max(min(min(far.x, far.y), far.z), 0);
  return normalize(mix(look, normalize(at.add(look.mul(reach)).sub(shared(u.uProbeAt))), held));
}

/**
 * The environment of a material under the node renderer: the level's one
 * picture, looked up along the mirrored ray bent to the room. Light that
 * falls on a rough surface from all round is looked up along the normal and
 * left as it is, as the GLSL has it.
 */
class ProbeLight extends Node {
  static get type() { return 'ProbeLight'; }
  constructor(holder) {
    super('vec3');
    this.holder = holder;
    this.picture = pmremTexture(holder.texture);
  }
  setup(builder) {
    const outer = builder.context.getUV, holder = this.holder;
    return this.picture.context({ getUV: (node, building) => { const look = outer(node, building); return look === normalWorld ? look : bent(look, holder); } });
  }
}

/** Whether a material's reflections are bent to the room: lit, mirroring the scene's environment and not one of its own. */
export function reflects(material) {
  return !!material?.isMeshStandardMaterial && !material.envMap && !material.envNode && !material.waterUniforms && material.userData?.reflections !== false;
}

const dressed = new WeakSet();

/** Has a material mirror the place `holder` holds. Keeps whatever the material already does when it compiles. */
export function reflectMaterial(material, holder) {
  if (dressed.has(material)) return true;
  if (!LOOKUP || !reflects(material)) return false;
  const before = material.onBeforeCompile, under = hookOf(material), keyed = material.customProgramCacheKey;
  dressed.add(material);
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, holder.uniforms);
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', LOOKUP);
  };
  material.customProgramCacheKey = () => `${keyed ? keyed.call(material) : ''}|probe`;
  // One light for every surface of the level: materials that hold the same nodes are one shader to the node renderer.
  dressAlike(material, holder, 'probe', () => { material.envNode = new ProbeLight(holder); });
  pairHook(material, under);
  material.needsUpdate = true;
  return true;
}

const pictured = made => {
  made.texture.mapping = CubeUVReflectionMapping; made.texture.name = 'PMREM.cubeUv'; made.texture.isPMREMTexture = true;
  return made;
};
const laid = { magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false, type: HalfFloatType, format: RGBAFormat, colorSpace: LinearSRGBColorSpace, depthBuffer: false };

/** Whether `picture` is laid out as the captures here are, and so can be shown as it is. */
export const showable = picture => !!picture?.isTexture && picture.mapping === CubeUVReflectionMapping && picture.image?.width === WIDE && picture.image?.height === HIGH;

/**
 * One viewer's reflections: the picture every surface of the level mirrors
 * (`texture`, set as the scene's environment), the room it is bent to, and
 * the means to take it again somewhere else. `webgpu` says which renderer
 * draws; `pmrem` makes what prefilters a cube for it.
 */
export function createReflections({ renderer, webgpu = false, pmrem }) {
  const live = pictured(webgpu ? new RenderTarget(WIDE, HIGH, laid) : new WebGLRenderTarget(WIDE, HIGH, laid));
  const uniforms = { uProbeAt: { value: new Vector3() }, uProbeMin: { value: new Vector3(-OPEN, -OPEN, -OPEN) }, uProbeMax: { value: new Vector3(OPEN, OPEN, OPEN) }, uProbeLook: { value: new Vector4(0, MARGIN, 0, 0) } };
  // The pass that writes the picture. A capture is laid over the one shown, a larger share of it each frame, until it
  // is all there is. One texture is read at a time: the node renderer makes one input of two that begin on the same
  // texture, and a pass that read the old picture and the new would go on reading the old twice.
  const amount = { value: 1 };
  let quad, source, copy, blend;
  if (webgpu) {
    source = texture(live.texture, uv());
    const made = (node, more) => Object.assign(new NodeMaterial(), { fragmentNode: node, depthTest: false, depthWrite: false, toneMapped: false, ...more });
    copy = made(vec4(source.rgb, 1), { blending: NoBlending });
    blend = made(vec4(source.rgb, uniform(1).onRenderUpdate(() => amount.value)), { transparent: true });
    quad = new QuadMesh(copy);
  } else {
    source = { value: null };
    const made = more => new ShaderMaterial({
      uniforms: { tPicture: source, uShare: amount },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: 'uniform sampler2D tPicture; uniform float uShare; varying vec2 vUv; void main() { gl_FragColor = vec4( texture2D( tPicture, vUv ).rgb, uShare ); }',
      depthTest: false, depthWrite: false, toneMapped: false, ...more,
    });
    copy = made({ blending: NoBlending }); blend = made({ transparent: true });
    quad = new FullScreenQuad(copy);
  }
  // Lays `share` of `picture` over what is shown; all of it replaces what was there, whatever that was.
  const write = (picture, share = 1) => {
    amount.value = share; source.value = picture; quad.material = share >= 1 ? copy : blend;
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace?.() ?? 0, level = renderer.getActiveMipmapLevel?.() ?? 0, clears = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(live);
    quad.render(renderer);
    renderer.setRenderTarget(target, face, level);
    renderer.autoClear = clears;
  };

  let generator = null, cube = null, camera = null, eye = null, spare = null;
  // The cube, and what draws into it. One camera draws all six faces, turned to each in turn: the node renderer files
  // the shader it builds for a surface under the camera that drew it, so a cube's own six cameras had every surface
  // of a level built six times over, a second a face, in the middle of play.
  const stand = at => {
    generator ||= pmrem();
    // Both renderers draw into this one kind of cube.
    cube ||= new WebGLCubeRenderTarget(PROBE_SIZE, { type: HalfFloatType, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
    if (!camera) { camera = new CubeCamera(.1, 2400, cube); eye = new PerspectiveCamera(-90, 1, .1, 2400); }
    if (camera.coordinateSystem !== renderer.coordinateSystem) { camera.coordinateSystem = renderer.coordinateSystem; camera.updateCoordinateSystem(); }
    camera.position.set(at[0], at[1], at[2]); camera.updateMatrixWorld(true);
  };
  const shoot = (face, draw) => {
    const target = renderer.getRenderTarget(), active = renderer.getActiveCubeFace?.() ?? 0, level = renderer.getActiveMipmapLevel?.() ?? 0, clears = renderer.autoClear;
    renderer.autoClear = true;
    try {
      camera.children[face].matrixWorld.decompose(eye.position, eye.quaternion, eye.scale); eye.updateMatrixWorld(true);
      draw(eye, cube, face);
    } finally { renderer.setRenderTarget(target, active, level); renderer.autoClear = clears; }
  };
  // The cube prefiltered. The first capture a generator makes gives it its working surfaces; after that it writes over
  // its last, which has been laid into the picture shown and is needed no more.
  const prefilter = () => (spare = spare ? generator.fromCubemap(cube.texture, spare) : pictured(generator.fromCubemap(cube.texture))).texture;
  let fading = null, taking = null, held = null, since = Infinity;
  const place = ({ at, room }) => {
    uniforms.uProbeAt.value.set(at[0], at[1], at[2]);
    uniforms.uProbeMin.value.set(room.min[0], room.min[1], room.min[2]);
    uniforms.uProbeMax.value.set(room.max[0], room.max[1], room.max[2]);
  };

  const holder = {
    uniforms, texture: live.texture,
    /** The capture now shown, as `{ at, room }`, or null before the first. */
    get held() { return held; },
    get taking() { return !!taking; },
    get fading() { return !!fading; },
    /** Whether surfaces are bent to a room at all: off while a picture of the open sky is shown. */
    bend(on) { uniforms.uProbeLook.value.x = on ? 1 : 0; },
    /**
     * Shows `picture` at once: a prefiltered environment laid out as the
     * captures are (`showable`). With `at` and `room` it is a capture taken
     * there and surfaces are bent to that room; without, it is a sky, which is
     * nowhere.
     */
    show(picture, taken = null) {
      if (!showable(picture)) return false;
      fading = null; taking = null;
      write(picture);
      held = taken ? { at: [...taken.at], room: taken.room } : null;
      if (held) place(held);
      holder.bend(!!held);
      since = 0;
      return true;
    },
    /**
     * Begins a capture at `at` ([x, y, z]) for `room`. `draw(camera, target,
     * face)` is the viewer's: it draws the scene as a reflection should hold
     * it into one face of the cube. Six calls of `step` take it, one face
     * each; the seventh prefilters it and starts it showing.
     */
    begin(at, room, draw) {
      if (taking || fading) return false;
      stand(at);
      taking = { at: [...at], room, draw, face: 0 };
      return true;
    },
    /**
     * Takes a whole capture at `at` for `room` now and shows it at once: the
     * six faces, the prefilter and the picture in one call. For the capture
     * a level is first lit by, and the one taken again when its hour or its
     * weather has changed, which is waited for. It draws through the camera
     * the following captures use, so what it has the renderer build they
     * find built. Returns whether the picture was shown.
     */
    capture(at, room, draw) {
      fading = null; taking = null;
      stand(at);
      for (let face = 0; face < 6; face++) shoot(face, draw);
      const picture = prefilter();
      if (!showable(picture)) return false;
      write(picture);
      held = { at: [...at], room };
      place(held);
      holder.bend(true);
      since = 0;
      return true;
    },
    /** Called every frame with the seconds since the last: takes the next face of a capture under way, and moves a fade on. */
    step(dt = 0) {
      since += dt;
      if (taking) {
        if (taking.face < 6) shoot(taking.face++, taking.draw);
        else {
          fading = { to: prefilter(), t: 0, was: held, next: { at: taking.at, room: taking.room } };
          taking = null;
        }
      }
      if (fading) {
        const ease = t => t * t * (3 - 2 * t), before = ease(fading.t);
        fading.t = Math.min(1, fading.t + dt / FADE);
        const t = ease(fading.t);
        // What is shown already holds `before` of the new picture: the share laid over it brings that to `t`.
        write(fading.to, t >= 1 ? 1 : (t - before) / (1 - before));
        place(roomBetween(fading.was, fading.next, t));
        holder.bend(true);
        if (fading.t >= 1) { held = fading.next; fading = null; since = 0; }
      }
    },
    /** Seconds since the picture last changed. */
    get since() { return since; },
    /** Has every surface under `root` that mirrors the environment mirror this one. Returns how many materials were dressed. */
    dress(root) {
      const seen = new Set();
      root?.traverse?.(node => {
        if (!node.isMesh || node.userData?.reflections === false) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (material && !seen.has(material) && reflectMaterial(material, holder)) seen.add(material);
      });
      return seen.size;
    },
    /** Forgets the place: the picture stays, and nothing is bent to a room any more. */
    clear() { taking = null; fading = null; held = null; holder.bend(false); since = Infinity; },
    dispose() {
      holder.clear();
      live.dispose(); cube?.dispose(); spare?.dispose(); generator?.dispose();
      copy.dispose(); blend.dispose(); if (webgpu) quad.geometry.dispose(); else quad.dispose();
      generator = cube = camera = eye = spare = null;
    },
  };
  return holder;
}
