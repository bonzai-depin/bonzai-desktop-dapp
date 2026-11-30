// Horizontal swept AABB movement for the default grounded GAME controller.
// Register individual solid pieces, not a hollow building's envelope. Slopes
// and jumping belong to the runtime's own vertical step; rigid bodies to
// gamePhysics.js, which a game asks for.
//
// What a walk must never do, and what keeps it from doing it:
// - go through a wall: each axis is swept, so no speed and no long frame steps over one;
// - grow into a wall by turning: a body keeps one width however it is turned (`frame`);
// - walk on through what it overlaps: a body found a little inside a solid is put back
//   out of it first (`MOST_INSIDE`), and only what it stands well inside of stops nothing;
// - catch on what lies on the floor: whatever is no higher than a step is walked over,
//   by whoever can climb (`climb`), and a rug or a plate by anyone (`TRIM`).

// How high a thing on the floor may be before it stops someone who cannot climb.
export const TRIM = .12;
// How often, in moves, a body is measured again: models load late and are given things to hold.
const MEASURED_EVERY = 240;

export function createGameCollisions(THREE) {
  const solids = new Map(), frames = new WeakMap();
  const body = new THREE.Box3(), position = new THREE.Vector3(), destination = new THREE.Vector3();
  const worldStep = new THREE.Vector3(), accepted = new THREE.Vector3(), pushed = new THREE.Vector3();
  const inverse = new THREE.Matrix4(), relative = new THREE.Matrix4(), part = new THREE.Box3(), centre = new THREE.Vector3(), scale = new THREE.Vector3(), point = new THREE.Vector3();
  const epsilon = 1e-5;
  function visible(node) {
    for (let current = node; current; current = current.parent) if (!current.visible) return false;
    return true;
  }
  // The box of a thing in its own space, whichever way it is turned in the world.
  function measure(object) {
    const local = new THREE.Box3();
    inverse.copy(object.matrixWorld).invert();
    object.traverse((node) => {
      if (!node.geometry) return;
      if (node.boundingBox !== undefined) { if (node.boundingBox === null) node.computeBoundingBox(); part.copy(node.boundingBox); }
      else { if (node.geometry.boundingBox === null) node.geometry.computeBoundingBox(); part.copy(node.geometry.boundingBox); }
      if (!part.isEmpty()) local.union(part.applyMatrix4(relative.multiplyMatrices(inverse, node.matrixWorld)));
    });
    return local;
  }
  /**
   * The upright box a body collides as: as wide as it is deep, the mean of the two, so that turning changes
   * nothing, and as high as the model. Measured once and kept, so a swinging arm does not move a wall's stop.
   */
  function frame(object, radius, height) {
    object.getWorldPosition(position);
    let kept = frames.get(object);
    if (!kept || kept.kids !== object.children.length || kept.local.isEmpty() || ++kept.moves >= MEASURED_EVERY) frames.set(object, kept = { local: measure(object), kids: object.children.length, moves: 0 });
    if (kept.local.isEmpty()) {
      // Abstract controller groups still need a bounded footprint.
      body.min.set(position.x - radius, position.y, position.z - radius);
      body.max.set(position.x + radius, position.y + height, position.z + radius);
      return body;
    }
    const local = kept.local;
    scale.setFromMatrixScale(object.matrixWorld);
    const half = ((local.max.x - local.min.x) * scale.x + (local.max.z - local.min.z) * scale.z) / 4;
    local.getCenter(centre);
    const low = point.set(centre.x, local.min.y, centre.z).applyMatrix4(object.matrixWorld).y, high = point.set(centre.x, local.max.y, centre.z).applyMatrix4(object.matrixWorld).y;
    centre.applyMatrix4(object.matrixWorld);
    body.min.set(centre.x - half, Math.min(low, high), centre.z - half);
    body.max.set(centre.x + half, Math.max(low, high), centre.z + half);
    return body;
  }
  function refresh() {
    for (const solid of solids.values()) {
      if (solid.local) solid.bounds.copy(solid.local).applyMatrix4(solid.object.matrixWorld);
      else { solid.object.updateWorldMatrix(true, true); solid.bounds.setFromObject(solid.object); }
      solid.live = visible(solid.object) && !solid.bounds.isEmpty();
    }
  }
  const stands = (solid, levelId) => solid.live && !(solid.levelId && solid.levelId !== levelId);
  return {
    solids,
    add(id, object, options = {}) {
      if (!id || !object?.isObject3D) throw Error('GAME.solid requires an id and THREE.Object3D');
      object.updateWorldMatrix(true, true);
      // A declared box (object-local [minX,minY,minZ,maxX,maxY,maxZ]) lets one merged or
      // instanced mesh carry many colliders without measuring its whole envelope.
      const local = options.box == null ? null : new THREE.Box3(new THREE.Vector3(...options.box.slice(0, 3)), new THREE.Vector3(...options.box.slice(3, 6)));
      if (local && (options.box.length !== 6 || !options.box.every(Number.isFinite) || local.isEmpty())) throw Error('GAME.solid box must be six finite numbers: min then max');
      const bounds = local ? local.clone().applyMatrix4(object.matrixWorld) : new THREE.Box3().setFromObject(object);
      if (bounds.isEmpty() || !bounds.min.toArray().concat(bounds.max.toArray()).every(Number.isFinite)) throw Error('GAME.solid requires finite visible geometry');
      // `surface` is the top of a solid that is land: (x, z) => its height there, null off it.
      const solid = { id, object, bounds, local, levelId: options.levelId, surface: typeof options.surface === 'function' ? options.surface : null, live: visible(object) };
      solids.set(id, solid); return solid;
    },
    /** Measures every solid where it stands now. A runtime does it once a frame and moves with `settled`. */
    refresh,
    /** How wide and how high a body collides, as { radius, height }: what `move` takes it for. */
    size(object, { radius = .3, height = 1.6 } = {}) {
      object.updateWorldMatrix(true, true);
      const box = frame(object, radius, height);
      return { radius: (box.max.x - box.min.x) / 2, height: box.max.y - box.min.y };
    },
    /**
     * Moves a body by `delta` on the ground plane and returns how much of it was made. `climb` says the body is
     * carried up by whatever it walks onto (see `support`), so nothing up to `step` high stops it.
     */
    move(object, delta, { radius = .3, height = 1.6, step = .35, climb = false, settled = false, levelId } = {}) {
      if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(height) || height <= 0 || !delta.toArray().every(Number.isFinite)) throw Error('GAME player collision dimensions and movement must be finite');
      object.updateWorldMatrix(true, true);
      frame(object, radius, height);
      object.getWorldPosition(position);
      if (!settled) refresh();
      const lift = climb ? step : Math.min(step, TRIM), half = (body.max.x - body.min.x) / 2;
      // What stops a body here: a solid of this level, at the height of the body, that is not walked over.
      const meets = (solid) => stands(solid, levelId) && !(body.max.y <= solid.bounds.min.y + epsilon || body.min.y + lift >= solid.bounds.max.y - epsilon);
      // Out of whatever it is a little inside of: by the shortest way, wall by wall.
      pushed.set(0, 0, 0);
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const solid of solids.values()) {
          const box = solid.bounds;
          if (solid.surface || !meets(solid)) continue;
          const west = body.max.x - box.min.x, east = box.max.x - body.min.x, north = body.max.z - box.min.z, south = box.max.z - body.min.z;
          if (west <= epsilon || east <= epsilon || north <= epsilon || south <= epsilon) continue;
          const alongX = Math.min(west, east) <= Math.min(north, south), depth = alongX ? Math.min(west, east) : Math.min(north, south);
          // Well inside something large, it is left where it is and the thing stops nothing: a room is walked about
          // in even when the whole building was registered as one solid.
          if (depth > half + Math.min(half, Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2) + epsilon) continue;
          worldStep.set(0, 0, 0);
          if (alongX) worldStep.x = (west < east ? -1 : 1) * (depth + epsilon); else worldStep.z = (north < south ? -1 : 1) * (depth + epsilon);
          body.translate(worldStep); pushed.add(worldStep); moved = true;
        }
        if (!moved) break;
      }
      accepted.set(0,0,0);
      for (const axis of ['x','z']) {
        const other = axis === 'x' ? 'z' : 'x';
        let distance = delta[axis];
        for (const solid of solids.values()) {
          const box = solid.bounds;
          if (!meets(solid) || body.max[other] <= box.min[other]+epsilon || body.min[other] >= box.max[other]-epsilon) continue;
          // Land is walked onto wherever it lies no higher than a step; only where it stands above that is it a wall.
          if (solid.surface) {
            if (body.min.y >= box.max.y - epsilon) continue;
            const ahead = (body.min[axis] + body.max[axis]) / 2 + distance, across = (body.min[other] + body.max[other]) / 2;
            const top = axis === 'x' ? solid.surface(ahead, across) : solid.surface(across, ahead);
            if (top === null || top <= body.min.y + step) continue;
          }
          if (distance > 0 && body.max[axis] <= box.min[axis]+epsilon) distance = Math.min(distance,Math.max(0,box.min[axis]-body.max[axis]-epsilon));
          if (distance < 0 && body.min[axis] >= box.max[axis]-epsilon) distance = Math.max(distance,Math.min(0,box.max[axis]-body.min[axis]+epsilon));
        }
        accepted[axis] = distance;
        worldStep.set(0,0,0);worldStep[axis]=distance;body.translate(worldStep);
      }
      destination.copy(position).add(accepted).add(pushed);
      if(object.parent)object.parent.worldToLocal(destination);
      object.position.copy(destination);object.updateWorldMatrix(false,true);
      return accepted;
    },
    /** The underside of the lowest solid over a footprint, at or above `headY`: Infinity under an open sky. */
    ceiling(x, z, headY, { radius = .3, levelId } = {}) {
      let low = Infinity;
      for (const solid of solids.values()) {
        const box = solid.bounds;
        if (solid.surface || !visible(solid.object) || solid.levelId && solid.levelId !== levelId || box.isEmpty()) continue;
        if (x + radius <= box.min.x || x - radius >= box.max.x || z + radius <= box.min.z || z - radius >= box.max.z) continue;
        if (box.min.y >= headY - epsilon && box.min.y < low) low = box.min.y;
      }
      return low;
    },
    /** Highest solid top under a footprint that the feet can stand on or step up to. */
    support(x, z, feetY, { radius = .3, step = .35, levelId } = {}) {
      let top = -Infinity;
      for (const solid of solids.values()) {
        const box = solid.bounds;
        if (!visible(solid.object) || solid.levelId && solid.levelId !== levelId || box.isEmpty()) continue;
        if (x + radius <= box.min.x || x - radius >= box.max.x || z + radius <= box.min.z || z - radius >= box.max.z) continue;
        // Land carries the feet at its own height where they stand, not at the height of its highest knoll.
        if (solid.surface) { const land = solid.surface(x, z); if (land !== null && land <= feetY + step && land > top) top = land; continue; }
        if (box.max.y <= feetY + step && box.max.y > top) top = box.max.y;
      }
      return top;
    },
    /**
     * Whether a solid stands between two points: what stops a walk also stops a look.
     * A solid that either point is inside of hides nothing, as it stops no walk begun inside it.
     */
    blocks(from, to, { levelId } = {}) {
      for (const solid of solids.values()) {
        const box = solid.bounds;
        if (!visible(solid.object) || solid.levelId && solid.levelId !== levelId || box.isEmpty()) continue;
        // Land hides what lies behind a rise of it, not everything inside its envelope.
        if (solid.surface) {
          const steps = Math.max(2, Math.min(24, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z))));
          for (let i = 1; i < steps; i++) {
            const t = i / steps, top = solid.surface(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
            if (top !== null && top > from.y + (to.y - from.y) * t) return true;
          }
          continue;
        }
        if (box.containsPoint(from) || box.containsPoint(to)) continue;
        let enter = 0, exit = 1;
        for (const axis of ['x', 'y', 'z']) {
          const span = to[axis] - from[axis];
          if (Math.abs(span) < epsilon) { if (from[axis] < box.min[axis] || from[axis] > box.max[axis]) { enter = 2; break; } continue; }
          const a = (box.min[axis] - from[axis]) / span, b = (box.max[axis] - from[axis]) / span;
          enter = Math.max(enter, Math.min(a, b)); exit = Math.min(exit, Math.max(a, b));
          if (enter > exit) break;
        }
        if (enter <= exit) return true;
      }
      return false;
    },
    clear() { solids.clear(); },
  };
}
