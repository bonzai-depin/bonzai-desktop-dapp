// Horizontal swept AABB movement for the default grounded GAME controller.
// Register individual solid pieces, not a hollow building's envelope. Slopes,
// jumping and rigid-body simulation belong to P/custom player controllers.
export function createGameCollisions(THREE) {
  const solids = new Map();
  const body = new THREE.Box3(), position = new THREE.Vector3(), destination = new THREE.Vector3();
  const worldStep = new THREE.Vector3(), accepted = new THREE.Vector3();
  const epsilon = 1e-5;
  function visible(node) {
    for (let current = node; current; current = current.parent) if (!current.visible) return false;
    return true;
  }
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
      const solid = { id, object, bounds, local, levelId: options.levelId, surface: typeof options.surface === 'function' ? options.surface : null };
      solids.set(id, solid); return solid;
    },
    move(object, delta, { radius = .3, height = 1.6, step = .35, levelId } = {}) {
      if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(height) || height <= 0 || !delta.toArray().every(Number.isFinite)) throw Error('GAME player collision dimensions and movement must be finite');
      object.updateWorldMatrix(true, true);object.getWorldPosition(position);
      body.setFromObject(object);
      // Abstract controller groups still need a bounded footprint.
      if (body.isEmpty()) {
        body.min.set(position.x-radius,position.y,position.z-radius);
        body.max.set(position.x+radius,position.y+height,position.z+radius);
      }
      for (const solid of solids.values()) {
        if (solid.local) { solid.bounds.copy(solid.local).applyMatrix4(solid.object.matrixWorld); continue; }
        solid.object.updateWorldMatrix(true,true);
        solid.bounds.setFromObject(solid.object);
      }
      accepted.set(0,0,0);
      for (const axis of ['x','z']) {
        const other = axis === 'x' ? 'z' : 'x';
        let distance = delta[axis];
        for (const solid of solids.values()) {
          const box = solid.bounds;
          if (!visible(solid.object) || solid.levelId && solid.levelId !== levelId || box.isEmpty()) continue;
          if (body.max.y <= box.min.y+epsilon || body.min.y >= box.max.y-epsilon || body.max[other] <= box.min[other]+epsilon || body.min[other] >= box.max[other]-epsilon) continue;
          // Land is walked onto wherever it lies no higher than a step; only where it stands above that is it a wall.
          if (solid.surface) {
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
      destination.copy(position).add(accepted);
      if(object.parent)object.parent.worldToLocal(destination);
      object.position.copy(destination);object.updateWorldMatrix(false,true);
      return accepted;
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
