// A lamp in a level is three things that have to agree: a body that stands,
// hangs or is fixed somewhere, a lens that glows, and the light it throws.
// A model asked for a street writes `new THREE.PointLight` in mid air, or a
// grey cylinder named lamp that lights nothing: the street is lit from nowhere,
// or not at all, and a point light a hand's width from a wall burns a white
// hole in it.
//
// These are the fixtures a level has no words for. A street lamp is a base, a
// tapered post, an arm and a head with its lens underneath; a pendant is a
// rose, a cord and a shade over a bulb; a sconce, a batten, a lantern, a
// bollard, a floodlight and a lit sign are made the same way. Whatever is
// mounted on a surface throws its light away from that surface, as a real
// fitting does, so the pool lands on the floor and the wall behind is not
// burnt out. A scene may ask for them (H.lamp); a light a scene left in mid
// air is given the fixture its place calls for, and a lamp that was drawn but
// lights nothing is given its light (`settleLamps`).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** The fixtures H.lamp makes. */
export const LAMP_KINDS = Object.freeze(['street', 'wall', 'ceiling', 'strip', 'lantern', 'bollard', 'flood', 'sign']);
/** The most fixtures of one scene that carry a light of their own: every light is paid for by every surface it could reach. The rest glow and light nothing. */
export const LAMP_LIGHTS = 24;
/** The most stray lights given a fixture, and the most dark lamps given a light, in one scene. */
export const LAMP_FIXES = 12;
export const LAMP_ADDED = 6;

// What each kind throws by default: its colour, how strong (candela), how far, and how brightly its lens glows.
const THROWS = {
  street: { color: 0xffd9a8, power: 100, glow: 5 },
  wall: { color: 0xffd2a0, power: 16, glow: 4 },
  ceiling: { color: 0xffe2c0, power: 30, glow: 5 },
  strip: { color: 0xeaf2ff, power: 26, glow: 2.6 },
  lantern: { color: 0xffb060, power: 9, glow: 6 },
  bollard: { color: 0xfff0d8, power: 6, glow: 4 },
  flood: { color: 0xf4f8ff, power: 160, glow: 6 },
  sign: { color: 0x66d8ff, power: 6, glow: 1.8 },
};
const FINISHES = {
  iron: { color: 0x202326, roughness: .5, metalness: .85 },
  steel: { color: 0x8a9096, roughness: .42, metalness: .9 },
  brass: { color: 0xb08d4a, roughness: .36, metalness: 1 },
  white: { color: 0xe4e4de, roughness: .5, metalness: 0 },
};

// ── Parts ────────────────────────────────────────────────────────────────────

function toned(geometry, tone = 1) {
  const count = geometry.attributes.position.count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([tone, tone, tone], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
const box = (w, h, d, x, y, z, tone) => toned(new THREE.BoxGeometry(w, h, d).translate(x, y, z), tone);
const rod = (top, bottom, h, x, y, z, tone, sides = 12) => toned(new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y, z), tone);
const ball = (r, x, y, z, stretch = 1) => new THREE.SphereGeometry(r, 14, 10).scale(1, stretch, 1).translate(x, y, z);
function joined(parts, scale) {
  const merged = mergeGeometries(parts.map(part => { const plain = part.index ? part.toNonIndexed() : part; if (plain !== part) part.dispose(); return plain; }));
  if (scale !== 1) merged.scale(scale, scale, scale);
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  return merged;
}

/**
 * The geometry of one fixture and where its light goes, in the scene's units
 * (`scale` is the size of a metre). What stands (street, bollard, lantern)
 * stands on the origin; what is fixed to a wall (wall, flood, sign) has the
 * wall behind it at z = 0 and faces +Z; what hangs (ceiling, strip, and a
 * lantern with `hang`) has the ceiling above it at y = 0.
 *
 * Returns { body, lens, glass, light }: `light` is { spot, at, aim, angle,
 * penumbra, distance }, `aim` a unit vector or null for a light thrown all
 * round.
 */
export function lampParts({ kind = 'street', height, reach, width, length, drop, tilt, hang = false, scale = 1 } = {}) {
  const body = [], lens = [], glass = [];
  let light;
  const down = new THREE.Vector3(0, -1, 0);
  if (kind === 'street') {
    const h = Math.max(2.2, height ?? 5), r = Math.max(.3, reach ?? 1.3), foot = .45;
    body.push(rod(.11, .14, foot, 0, foot / 2, 0, 1), rod(.09, .09, .06, 0, foot + .03, 0, 1.5), rod(.045, .07, h - foot, 0, foot + (h - foot) / 2, 0, 1));
    const sweep = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, h - .04, 0), new THREE.Vector3(0, h + .3, r * .3), new THREE.Vector3(0, h + .13, r));
    body.push(toned(new THREE.TubeGeometry(sweep, 12, .032, 8), 1));
    body.push(box(.2, .085, .54, 0, h + .11, r + .2, 1), box(.16, .03, .5, 0, h + .16, r + .2, 1.3));
    lens.push(new THREE.BoxGeometry(.15, .024, .42).translate(0, h + .06, r + .21));
    light = { spot: true, at: [0, h + .03, r + .21], aim: down, angle: 1.08, penumbra: .8, distance: h * 5 };
  } else if (kind === 'bollard') {
    const h = Math.max(.5, height ?? .9);
    body.push(rod(.06, .066, h - .2, 0, (h - .2) / 2, 0, 1), rod(.03, .07, .05, 0, h - .025, 0, 1));
    for (const y of [.19, .135, .08]) body.push(rod(.07, .07, .012, 0, h - y, 0, 1.3, 16));
    lens.push(new THREE.CylinderGeometry(.05, .05, .13, 14).translate(0, h - .135, 0));
    light = { spot: false, at: [0, h - .135, 0], aim: null, distance: 6 };
  } else if (kind === 'lantern') {
    const h = Math.max(.25, height ?? .42), top = h - .1, mid = .025 + (top - .025) / 2, lift = hang ? -(h + .03) : 0;
    body.push(box(.2, .025, .2, 0, .0125 + lift, 0, 1), box(.2, .02, .2, 0, top + lift, 0, 1));
    for (const [x, z] of [[-.088, -.088], [.088, -.088], [-.088, .088], [.088, .088]]) body.push(box(.014, top - .025, .014, x, mid + lift, z, 1));
    body.push(toned(new THREE.ConeGeometry(.15, .08, 4).rotateY(Math.PI / 4).translate(0, top + .05 + lift, 0), 1), toned(new THREE.TorusGeometry(.034, .006, 6, 14).translate(0, top + .12 + lift, 0), 1.4));
    glass.push(new THREE.BoxGeometry(.165, top - .03, .165).translate(0, mid + lift, 0));
    lens.push(ball(.034, 0, .11 + lift, 0, 1.6));
    light = { spot: false, at: [0, mid + lift, 0], aim: null, distance: 8 };
  } else if (kind === 'wall') {
    body.push(box(.13, .24, .024, 0, 0, .012, 1), box(.028, .028, .13, 0, .07, .08, 1), rod(.035, .078, .045, 0, .062, .15, 1), rod(.012, .026, .03, 0, -.115, .15, 1.4));
    lens.push(ball(.068, 0, -.03, .15, 1.25));
    // Thrown down and out: the pool lands on the floor and scallops the wall below, and the wall behind is not burnt out.
    light = { spot: true, at: [0, -.02, .2], aim: new THREE.Vector3(0, -1, .42).normalize(), angle: 1.15, penumbra: .9, distance: 10 };
  } else if (kind === 'ceiling') {
    const d = Math.max(.22, drop ?? .7), cord = Math.max(.02, d - .17);
    body.push(rod(.05, .05, .025, 0, -.0125, 0, 1), rod(.006, .006, cord, 0, -.025 - cord / 2, 0, .6, 6));
    const profile = [[.026, 0], [.06, -.016], [.21, -.13], [.216, -.146], [.2, -.142], [.056, -.032], [.026, -.022]].map(([x, y]) => new THREE.Vector2(x, y));
    body.push(toned(new THREE.LatheGeometry(profile, 20).translate(0, -(d - .145), 0), 1));
    lens.push(ball(.045, 0, -d + .04, 0, 1.15));
    light = { spot: true, at: [0, -d - .02, 0], aim: down, angle: 1.22, penumbra: .9, distance: 14 };
  } else if (kind === 'strip') {
    const l = Math.max(.4, length ?? 1.2);
    body.push(box(l, .035, .09, 0, -.0175, 0, 1), box(.02, .055, .1, -l / 2, -.0275, 0, 1.3), box(.02, .055, .1, l / 2, -.0275, 0, 1.3));
    lens.push(new THREE.BoxGeometry(l - .05, .026, .07).translate(0, -.048, 0));
    light = { spot: true, at: [0, -.08, 0], aim: down, angle: 1.35, penumbra: 1, distance: 11 };
  } else if (kind === 'flood') {
    const lean = Math.min(1.4, Math.max(0, tilt ?? .6)), turn = part => part.rotateX(lean).translate(0, 0, .22);
    body.push(box(.12, .12, .02, 0, 0, .01, 1), box(.03, .03, .2, 0, 0, .11, 1));
    body.push(toned(turn(new THREE.BoxGeometry(.32, .22, .12)), 1), toned(turn(new THREE.BoxGeometry(.34, .012, .1).translate(0, .116, .1)), 1.3));
    lens.push(turn(new THREE.BoxGeometry(.28, .18, .012).translate(0, 0, .062)));
    const aim = new THREE.Vector3(0, -Math.sin(lean), Math.cos(lean));
    light = { spot: true, at: [aim.x * .09, aim.y * .09, .22 + aim.z * .09], aim, angle: .62, penumbra: .5, distance: 45 };
  } else if (kind === 'sign') {
    const w = Math.max(.3, width ?? 1.6), h = Math.max(.15, height ?? .5);
    body.push(box(w, h, .07, 0, 0, .035, 1));
    lens.push(new THREE.BoxGeometry(w - .06, h - .06, .012).translate(0, 0, .076));
    light = { spot: true, at: [0, 0, .12], aim: new THREE.Vector3(0, -.25, 1).normalize(), angle: 1.3, penumbra: 1, distance: 7 };
  } else throw new Error(`H.lamp: no fixture named "${kind}". Use one of ${LAMP_KINDS.join(', ')}.`);
  return {
    body: joined(body, scale), lens: joined(lens, scale), glass: glass.length ? joined(glass, scale) : null,
    light: { ...light, at: light.at.map(value => value * scale), distance: light.distance * scale },
  };
}

// ── The fixtures of one scene ────────────────────────────────────────────────

/**
 * Makes fixtures for one scene. All of them share a few materials: one body
 * per finish, one lens per colour. `limit` is how many may carry a light of
 * their own; `addUpdateCallback` lets a lamp that was asked to flicker do so.
 */
export function lampMaker({ limit = LAMP_LIGHTS, addUpdateCallback } = {}) {
  const bodies = new Map(), lenses = new Map(), flickering = [];
  let lights = 0, watching = false;
  const bodyOf = finish => {
    const key = FINISHES[finish] ? finish : 'iron';
    if (!bodies.has(key)) { const material = new THREE.MeshStandardMaterial({ ...FINISHES[key], vertexColors: true }); material.name = 'lamp_body'; bodies.set(key, material); }
    return bodies.get(key);
  };
  const lensOf = (color, glow) => {
    const key = `${color.getHex()}|${glow}`;
    if (!lenses.has(key)) {
      const material = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(.18), emissive: color.clone(), emissiveIntensity: glow, roughness: .3, metalness: 0 });
      material.name = 'lamp_lens'; material.userData.wet = false;
      lenses.set(key, material);
    }
    return lenses.get(key);
  };
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: .12, metalness: 0 }); dark.name = 'lamp_lens_off';
  const pane = new THREE.MeshStandardMaterial({ color: 0xdfe8ee, roughness: .08, metalness: 0, transparent: true, opacity: .16, depthWrite: false }); pane.name = 'lamp_glass';
  const mesh = (geometry, material, name, cast) => { const node = new THREE.Mesh(geometry, material); node.name = name; node.castShadow = cast; node.receiveShadow = cast; return node; };
  const sway = ({ time = 0 } = {}) => {
    for (const lamp of flickering) {
      // A flame gutters and a worn tube stutters: two slow waves and a fast one, never a regular blink.
      const level = lamp.steady * (.82 + .12 * Math.sin(time * 9.1 + lamp.phase) + .06 * Math.sin(time * 23.7 + lamp.phase * 3) + (Math.sin(time * 2.3 + lamp.phase * 7) > .93 ? -.35 : 0));
      if (lamp.light) lamp.light.intensity = lamp.power * level;
      lamp.lens.emissiveIntensity = lamp.glow * level;
    }
  };
  /**
   * One fixture as a Group. Options: kind, color, power (a multiple of the
   * kind's own), finish (iron, steel, brass, white), on, light (false for a
   * lamp that glows and lights nothing), flicker, and the sizes of
   * `lampParts`.
   */
  function lamp(options = {}) {
    const kind = options.kind ?? 'street', throws = THROWS[kind];
    const parts = lampParts({ ...options, kind }), group = new THREE.Group(), on = options.on !== false;
    const color = new THREE.Color(options.color ?? throws.color), power = throws.power * Math.max(0, options.power ?? 1), glow = throws.glow * Math.min(2, Math.max(.4, Math.sqrt(options.power ?? 1)));
    group.name = options.name ?? `${kind}_lamp`;
    group.add(mesh(parts.body, bodyOf(options.finish), 'lamp_body', true));
    let lensMaterial = on ? lensOf(color, glow) : dark;
    if (on && options.flicker) { lensMaterial = lensMaterial.clone(); lensMaterial.name = 'lamp_lens'; }
    group.add(mesh(parts.lens, lensMaterial, 'lamp_lens', false));
    if (parts.glass) group.add(mesh(parts.glass, pane, 'lamp_glass', false));
    let light = null;
    if (on && options.light !== false && power > 0 && lights < limit) {
      const { spot, at, aim, angle, penumbra, distance } = parts.light, far = options.distance ?? distance;
      light = spot ? new THREE.SpotLight(color, power, far, angle, penumbra, 2) : new THREE.PointLight(color, power, far, 2);
      light.name = 'lamp_light'; light.position.set(at[0], at[1], at[2]);
      group.add(light);
      if (spot) { light.target.position.set(at[0] + aim.x, at[1] + aim.y, at[2] + aim.z); light.target.name = 'lamp_aim'; group.add(light.target); }
      lights++;
    }
    if (on && options.flicker) {
      flickering.push({ light, lens: lensMaterial, power, glow, steady: 1, phase: flickering.length * 1.7 + 1 });
      if (!watching && typeof addUpdateCallback === 'function') { watching = true; addUpdateCallback(sway); }
    }
    group.userData.fixture = { kind, on, color: color.getHex(), lit: !!light };
    return group;
  }
  return { lamp, sway, get lights() { return lights; } };
}

// ── Lights left in mid air, and lamps that light nothing ─────────────────────

const SOURCE_WORDS = new Set(['lamp', 'lamps', 'lantern', 'lanterns', 'bulb', 'torch', 'torches', 'candle', 'candles', 'sconce', 'chandelier', 'streetlight', 'streetlamp', 'lamppost', 'brazier',
  'fire', 'campfire', 'fireplace', 'hearth', 'flame', 'flames', 'neon', 'spotlight', 'floodlight', 'beacon', 'lampe', 'lanterne', 'bougie', 'torche', 'feu', 'light', 'lights', 'fixture', 'pendant']);
// Lamps a person would expect to light the place they stand in.
const LAMP_WORDS = new Set(['lamp', 'lamps', 'lantern', 'lanterns', 'bulb', 'torch', 'torches', 'candle', 'candles', 'sconce', 'chandelier', 'streetlight', 'streetlamp', 'lamppost', 'brazier', 'campfire',
  'flame', 'flames', 'lampe', 'lanterne', 'bougie', 'torche']);
// Lights that were never meant to have a source: they stand for the sky, the moon, or light come back off a wall.
const FILL_WORDS = new Set(['fill', 'ambient', 'bounce', 'rim', 'key', 'moon', 'sun', 'sky', 'mood', 'accent', 'wash', 'helper', 'back', 'global', 'env', 'underglow', 'magic', 'aura', 'portal']);
const words = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const named = (node, root, depth = 3) => { const found = []; for (let at = node, i = 0; at && at !== root && i < depth; at = at.parent, i++) found.push(...words(at.name)); return found; };
const any = (list, set) => list.some(word => set.has(word));
const inFixture = node => { for (let at = node; at; at = at.parent) if (at.userData?.fixture || at.userData?.dressedFrom) return true; return false; };
const shown = node => { for (let at = node; at; at = at.parent) if (!at.visible) return false; return true; };
const shines = material => !!material?.emissive && material.emissiveIntensity > 0 && (material.emissive.r + material.emissive.g + material.emissive.b) * material.emissiveIntensity > .45;

/**
 * Has the lights and the lamps of a scene agree. A light with nothing to come
 * from is given the fixture its place calls for (a pendant under a ceiling, a
 * sconce by a wall, a post over open ground, a bollard or a lantern near it),
 * built by `build.lamp` and carrying no light of its own: the scene's light is
 * kept as written. A light the scene named as fill, or one with no reach set,
 * stands for the sky or a bounce and is left alone. A drawn lamp that glows
 * and lights nothing is given a light, the brightest first.
 *
 * Returns { fixtures, lights }: how many of each were added.
 */
export function settleLamps(root, { build, scale = 1, limit = LAMP_FIXES, add = LAMP_ADDED } = {}) {
  const done = { fixtures: 0, lights: 0 };
  if (!root || typeof build?.lamp !== 'function') return done;
  root.updateMatrixWorld(true);
  const lights = [], emitters = [], solids = [], bounds = new THREE.Box3(), size = new THREE.Vector3();
  root.traverse(node => {
    if (!shown(node)) return;
    if ((node.isPointLight || node.isSpotLight) && node.intensity > 0) { lights.push({ light: node, at: node.getWorldPosition(new THREE.Vector3()), made: inFixture(node) }); return; }
    if (!node.isMesh || !node.geometry?.attributes?.position || node.isInstancedMesh) return;
    const material = [].concat(node.material ?? [])[0];
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const box3 = bounds.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld).clone(), span = box3.getSize(size), widest = Math.max(span.x, span.y, span.z);
    const glows = shines(material), lampish = any(named(node, root), SOURCE_WORDS);
    if (glows || lampish) emitters.push({ node, box: box3, glows, lampish, lamp: any(named(node, root), LAMP_WORDS), made: inFixture(node), widest, material });
    if (!material?.transparent && !glows && widest > .5 * scale) solids.push(node);
  });
  const ray = new THREE.Raycaster(), hitOf = (from, way, far) => {
    ray.set(from, way); ray.near = .02 * scale; ray.far = far;
    return ray.intersectObjects(solids, false)[0] ?? null;
  };
  const facing = hit => hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
  const place = (fixture, at) => { fixture.position.copy(root.worldToLocal(at.clone())); fixture.userData.dressedFrom = 'light'; root.add(fixture); fixture.updateMatrixWorld(true); done.fixtures++; };
  const up = new THREE.Vector3(0, 1, 0), down = new THREE.Vector3(0, -1, 0), sides = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
  for (const { light, at, made } of lights) {
    if (made || done.fixtures >= limit) continue;
    // Something glowing or named as a lamp within arm's reach: the light has where to come from.
    if (emitters.some(source => source.box.distanceToPoint(at) < .7 * scale)) continue;
    if (any(named(light, root), FILL_WORDS) || !(light.distance > 0) || light.distance > 45 * scale) continue;
    const color = light.color.getHex(), common = { color, light: false, scale, name: 'lamp_fixture' };
    const above = hitOf(at, up, 1.7 * scale), overhead = above && facing(above), ceiling = above && overhead && overhead.y < -.5 ? above : null;
    let wall = null;
    for (const side of sides) { const hit = hitOf(at, side, .95 * scale), normal = hit && facing(hit); if (hit && normal && Math.abs(normal.y) < .35 && (!wall || hit.distance < wall.hit.distance)) wall = { hit, normal }; }
    // Whichever is nearer has the fitting: a light a hand from a wall is a sconce, however low the ceiling.
    if (wall && (!ceiling || wall.hit.distance < ceiling.distance)) {
      const sconce = build.lamp({ ...common, kind: 'wall' });
      // Fixed to the wall at the height of the light, facing the room.
      const out = wall.normal.clone().setY(0).normalize();
      if (out.dot(at.clone().sub(wall.hit.point)) < 0) out.negate();
      sconce.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out);
      place(sconce, wall.hit.point.clone().setY(at.y + .03 * scale));
      continue;
    }
    if (ceiling) { place(build.lamp({ ...common, kind: 'ceiling', drop: Math.max(.24, ceiling.distance / scale + .02) }), ceiling.point); continue; }
    const below = hitOf(at, down, 8 * scale);
    if (!below) continue;
    const high = below.distance / scale;
    if (high > 1.7) {
      // A post whose head stands where the light is.
      const reach = Math.min(1.3, Math.max(.4, high * .22)), post = build.lamp({ ...common, kind: 'street', height: Math.max(2.2, high - .08), reach });
      place(post, below.point.clone().add(new THREE.Vector3(0, 0, -(reach + .21) * scale)));
    } else if (high > .45) place(build.lamp({ ...common, kind: 'bollard', height: high + .135 }), below.point);
    else place(build.lamp({ ...common, kind: 'lantern' }), below.point);
  }
  // A lamp that glows and lights nothing. The largest first: a row of candles is not sixty lights.
  const room = Math.max(0, Math.min(add, 16 - lights.length));
  const unlit = emitters.filter(source => source.glows && source.lamp && !source.made && source.widest < 2.5 * scale && !lights.some(({ at }) => source.box.distanceToPoint(at) < 2.5 * scale))
    .sort((a, b) => b.widest - a.widest);
  const taken = [];
  for (const source of unlit) {
    if (done.lights >= room) break;
    const centre = source.box.getCenter(new THREE.Vector3());
    if (taken.some(at => at.distanceTo(centre) < 3 * scale)) continue;
    const tint = source.material.emissive.clone(), peak = Math.max(tint.r, tint.g, tint.b, 1e-3);
    const lit = new THREE.PointLight(tint.multiplyScalar(1 / peak), 9, 9 * scale, 2);
    lit.name = 'lamp_light'; lit.userData.dressedFrom = 'emitter';
    lit.position.copy(root.worldToLocal(centre.clone()));
    root.add(lit); taken.push(centre); done.lights++;
  }
  return done;
}
