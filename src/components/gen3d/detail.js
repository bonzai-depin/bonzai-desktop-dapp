// What is too small to see is not drawn. A town seen from its hill is a few
// thousand objects of which most are a pixel or two: a door ring, a bottle on
// a sill, the glazing bars of a window three streets away. Each still costs a
// draw, in the picture and again in every shadow.
//
// Everything small in a scene is measured against the screen as the camera
// moves: under a few pixels tall it is left out, and it comes back once it is
// clearly bigger than that, so nothing flickers on the threshold. A made
// window or a lamp goes and comes as one thing, not part by part; whatever
// glows is always drawn, because a lit lamp a mile off is still a point of
// light.
//
// Nothing here touches `visible`: a game hides and shows its own things, and
// the two must not undo each other. What is left out is taken off the layer
// the camera draws, which leaves it out of shadows too.

import { Box3, Sphere, Vector3 } from 'three';

/** Under how many pixels tall something is left out, at each quality. */
export const DETAIL_PIXELS = Object.freeze({ low: 4, medium: 3, high: 2.5, ultra: 1.5 });
/** How many times that it must be before it is drawn again. */
export const DETAIL_BACK = 1.4;
/** Nothing wider than this many units across is watched: it is never a few pixels where it matters. */
export const DETAIL_REACH = 12;

/**
 * How many pixels tall a ball of `radius` is, `distance` from a camera whose
 * picture is `height` pixels tall. Infinite when the camera is inside it.
 */
export function screenSize(camera, radius, distance, height) {
  if (camera?.isOrthographicCamera) return 2 * radius / Math.max(1e-6, (camera.top - camera.bottom) / (camera.zoom || 1)) * height;
  if (!(distance > radius)) return Infinity;
  return radius / (distance * Math.tan((camera?.fov ?? 50) * Math.PI / 360) / (camera?.zoom || 1)) * height;
}

/** Whether something stays drawn at `size` pixels: left out under `small`, and not back until `back` times that. */
export const detailShown = (shown, size, small, back = DETAIL_BACK) => (shown ? size >= small : size >= small * back);

const glows = material => [].concat(material ?? []).some(one => !!one?.emissive && one.emissiveIntensity > 0 && (one.emissive.r + one.emissive.g + one.emissive.b) * one.emissiveIntensity > .2);
// What is never left out: what is drawn many times over or bends (its bounds are not its own), what something else has
// already taken off the camera's layer, what glows, and what says so.
const fixed = mesh => mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.isBatchedMesh || !(mesh.layers.mask & 1) || mesh.userData?.detail === false
  || !mesh.geometry?.attributes?.position || glows(mesh.material);
const whole = node => !node.isMesh && !!(node.userData?.opening || node.userData?.fixture || node.userData?.detailUnit);

/**
 * The things of a scene that may be left out when small: every mesh by itself,
 * and every made window, door or lamp as one. Returns [{ object, parts,
 * centre, radius }], `centre` and `radius` in the object's own space so that
 * something a game moves about is measured where it now is.
 */
export function detailUnits(root, { reach = DETAIL_REACH } = {}) {
  const units = [], box = new Box3(), ball = new Sphere();
  if (!root) return units;
  root.updateMatrixWorld(true);
  const add = (object, parts) => {
    box.setFromObject(object);
    if (box.isEmpty()) return;
    box.getBoundingSphere(ball);
    const scale = object.matrixWorld.getMaxScaleOnAxis() || 1;
    if (!(ball.radius > 0) || ball.radius * 2 > reach) return;
    units.push({ object, parts, centre: object.worldToLocal(ball.center.clone()), radius: ball.radius / scale });
  };
  const walk = node => {
    if (node.userData?.detail === false || node.userData?.retired) return;
    if (whole(node)) {
      const parts = []; let kept = false;
      node.traverse(part => { if (part.isMesh) { if (fixed(part)) kept = true; else parts.push(part); } });
      // A lamp with a glowing lens stays whole: its post without its light, or its light without its post, is wrong.
      if (parts.length && !kept) add(node, parts);
      return;
    }
    if (node.isMesh && !fixed(node)) add(node, [node]);
    for (const child of node.children) walk(child);
  };
  walk(root);
  return units;
}

const countOf = root => { let count = 0; root?.traverse?.(() => { count++; }); return count; };

/**
 * One viewer's watch over what is too small to draw. `survey(root)` lists what
 * may be left out; `update(camera, height)` measures a share of it each frame
 * (all of it with `{ all: true }`, before a picture is taken from a new
 * place); `restore()` draws everything again.
 */
export function createDetail({ small = DETAIL_PIXELS.high, back = DETAIL_BACK, share = 6 } = {}) {
  let units = [], cursor = 0, hidden = 0, watched = null, counted = 0;
  const at = new Vector3(), eye = new Vector3();
  const show = (unit, on) => {
    if (unit.shown === on) return;
    unit.shown = on; hidden += on ? -1 : 1;
    for (const part of unit.parts) { if (on) part.layers.enable(0); else part.layers.disable(0); }
  };
  const holder = {
    small, back,
    get count() { return units.length; },
    get hidden() { return hidden; },
    survey(root) {
      holder.restore();
      units = detailUnits(root).map(unit => ({ ...unit, shown: true }));
      cursor = 0; watched = root ?? null; counted = countOf(root);
      return units.length;
    },
    /** Whether the scene under `root` is no longer the one that was surveyed: another root, or more or fewer things in it. */
    stale: root => root !== watched || countOf(root) !== counted,
    update(camera, height, { all = false } = {}) {
      if (!units.length || !camera || !(height > 0)) return hidden;
      eye.setFromMatrixPosition(camera.matrixWorld);
      for (let i = all ? units.length : Math.ceil(units.length / share); i > 0; i--) {
        const unit = units[cursor], world = unit.object.matrixWorld;
        cursor = (cursor + 1) % units.length;
        at.copy(unit.centre).applyMatrix4(world);
        show(unit, detailShown(unit.shown, screenSize(camera, unit.radius * world.getMaxScaleOnAxis(), at.distanceTo(eye), height), holder.small, holder.back));
      }
      return hidden;
    },
    restore() { for (const unit of units) show(unit, true); },
    clear() { holder.restore(); units = []; watched = null; counted = 0; cursor = 0; },
  };
  return holder;
}
