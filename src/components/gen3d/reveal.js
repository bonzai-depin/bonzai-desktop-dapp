// A sweep of light over a thing that has just been built again: one band that climbs it, so the eye finds what
// changed in a scene where everything else stayed where it was. It is drawn with plain materials beside the
// scene, never by touching a surface of it, so both renderers draw it alike and nothing has to be put back.
import * as THREE from 'three';

/** How long the band takes to climb a thing, in seconds. */
export const SWEEP_SECONDS = 0.9;
/** The colour of the editor's own selection outline: the sweep belongs to the editor, not to the scene. */
export const SWEEP_COLOR = 0x82aaff;

const ease = t => t * t * (3 - 2 * t);

/**
 * Where the band stands `elapsed` seconds in: `height` from 0 at the foot of the thing to 1 at its top,
 * `strength` from 0 to 1, and `done` once it has left. It comes in over the first tenth of its climb and
 * fades over the last quarter, so it neither appears nor vanishes at full strength.
 */
export function sweepAt(elapsed, seconds = SWEEP_SECONDS) {
  const t = Math.min(1, Math.max(0, (Number(elapsed) || 0) / Math.max(Number(seconds) || 0, 1e-3)));
  return { height: ease(t), strength: Math.min(1, t / .1, (1 - t) / .25), done: t >= 1 };
}

/**
 * The band for a thing whose bounds in the world are `box`. Returns { object, seconds, update(dt), dispose() }:
 * add `object` to the scene, call `update` each frame until it returns true, then remove and dispose it.
 */
export function createSweep(box, { color = SWEEP_COLOR, seconds = SWEEP_SECONDS } = {}) {
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  // Clear of the thing by a little, so the band is not fought over with its own faces.
  const margin = Math.max(.02, Math.max(size.x, size.z) * .03), hx = size.x / 2 + margin, hz = size.z / 2 + margin;
  const tall = Math.min(1.2, Math.max(.08, size.y * .18)), tint = new THREE.Color(color);
  // Four walls round the thing: bright along the top edge, which leads, and nothing at the bottom, which trails.
  const corners = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]], positions = [], colors = [], indices = [];
  corners.forEach(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % 4], at = positions.length / 3;
    positions.push(x, -tall, z, nx, -tall, nz, nx, 0, nz, x, 0, z);
    colors.push(0, 0, 0, 0, 0, 0, tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
  });
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  walls.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  walls.setIndex(indices);
  const light = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false };
  const band = new THREE.Mesh(walls, new THREE.MeshBasicMaterial({ ...light, vertexColors: true, side: THREE.DoubleSide }));
  band.name = 'sweep_band';
  // The plane the band rides on: where it cuts the thing, the thing shows through it as a line of light.
  const cut = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...light, color: tint, side: THREE.DoubleSide }));
  cut.name = 'sweep_cut';
  // A line that ends where it began: the node renderer draws no line loops (it logs an error for each one, every frame).
  const edge = new THREE.Line(new THREE.BufferGeometry().setFromPoints([...corners, corners[0]].map(([x, z]) => new THREE.Vector3(x, 0, z))), new THREE.LineBasicMaterial({ ...light, color: tint }));
  edge.name = 'sweep_edge';
  const object = new THREE.Group();
  object.name = 'sweep';
  object.add(band, cut, edge);
  for (const part of [object, band, cut, edge]) { part.userData.excludeFromBBox = true; part.frustumCulled = false; part.raycast = () => {}; }
  band.renderOrder = cut.renderOrder = edge.renderOrder = 900;
  let elapsed = 0;
  const place = () => {
    const { height, strength, done } = sweepAt(elapsed, seconds);
    object.position.set(centre.x, box.min.y + height * size.y, centre.z);
    band.material.opacity = strength; cut.material.opacity = strength * .22; edge.material.opacity = strength;
    object.visible = strength > 0;
    return done;
  };
  place();
  return {
    object, seconds,
    update(dt) { elapsed += Math.max(0, Number(dt) || 0); return place(); },
    dispose() { for (const part of [band, cut, edge]) { part.geometry.dispose(); part.material.dispose(); } },
  };
}
