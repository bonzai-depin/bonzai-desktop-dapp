// Rigid bodies for a game that asked for them: `GAME.create({ physics: 'realistic' })`.
//
// A game without that line never loads this file, and through it Rapier: the runtime imports it on demand
// (gameRuntime.js), and Rapier is the copy already installed with the app, its WebAssembly carried inside the
// module. Nothing is fetched from anywhere.
//
// What is simulated, and what is not:
// - loose things (`game.body`): crates, barrels, balls, debris. Each is given a shape, a mass, a friction and a
//   bounce from what it is made of and how large it is (`shapeOf`, `substanceOf`), falls, rolls, stacks, is knocked
//   over, and goes to sleep when it has come to rest;
// - the level: every solid the game registered (`game.solid`) and the ground it declared (`game.ground`, and the
//   land a scene's ground was shaped into) are what those things land on and are stopped by. Nothing is registered
//   twice: the boxes are the ones a walk is already tested against;
// - whoever walks (the player, an enemy) keeps the walk it has, against the same walls, steps and slopes. In this
//   world it is an upright cylinder that loose things cannot move, and its steps are tried against them first (`walk`): a
//   light thing is pushed along, a heavy one stops it, and a thing against a wall is not driven through it.
//
// Time runs in fixed steps of 1/60 s whatever the frame rate, and what is drawn lies between the last two steps,
// so a slow frame neither tunnels a ball through a floor nor shows it stutter.

/** How many loose things move at once, by the viewer's quality. Past it, the rest stand where they are. */
export const BODY_LIMITS = Object.freeze({ low: 24, medium: 48, high: 96, ultra: 192 });

/**
 * What a thing is made of, as far as falling and sliding go. `density` is in kg/m³ of the shape it collides as,
 * not of the stuff: a crate is boards round air, a drum a skin of steel, a ball a skin of rubber.
 */
export const SUBSTANCES = Object.freeze({
  wood: Object.freeze({ density: 150, friction: .55, restitution: .12 }),
  metal: Object.freeze({ density: 450, friction: .4, restitution: .2 }),
  stone: Object.freeze({ density: 2400, friction: .75, restitution: .05 }),
  rubber: Object.freeze({ density: 60, friction: .9, restitution: .8 }),
  glass: Object.freeze({ density: 500, friction: .3, restitution: .1 }),
  plastic: Object.freeze({ density: 120, friction: .4, restitution: .4 }),
  cloth: Object.freeze({ density: 160, friction: .95, restitution: 0 }),
  ice: Object.freeze({ density: 900, friction: .03, restitution: .05 }),
});
const WORDS = [
  ['rubber', /ball|rubber|tyre|tire|bouncy|inflat/],
  ['ice', /\bice|icicle|frozen|snowball/],
  ['cloth', /sack|bag|cloth|pillow|cushion|hay|bale|sandbag|mattress/],
  ['glass', /glass|bottle|ceramic|pottery|\bpot\b|vase|jar|lantern/],
  ['plastic', /plastic|toy|traffic.?cone|bucket|bin\b/],
  ['metal', /metal|steel|iron|drum|\bcan\b|pipe|anvil|chain|oil|barrel_metal|girder|safe\b/],
  ['stone', /stone|rock|brick|concrete|marble|boulder|rubble|debris|block|slab|masonry/],
  ['wood', /wood|crate|plank|barrel|log|timber|chest|cask|keg|box|pallet|chair|table|stool/],
];
const SHAPES = [
  ['ball', /ball|sphere|orb|boulder|melon|pumpkin/],
  ['cylinder', /barrel|drum|keg|cask|\bcan\b|log\b|pipe|tyre|tire|wheel|bucket|bin\b|jar/],
  ['box', /crate|box|chest|block|brick|pallet|slab|safe\b|bale/],
];
const ROUND = new Set(['SphereGeometry', 'IcosahedronGeometry', 'OctahedronGeometry', 'DodecahedronGeometry']);
const TURNED = new Set(['CylinderGeometry', 'CapsuleGeometry', 'LatheGeometry']);
const SQUARE = new Set(['BoxGeometry', 'RoundedBoxGeometry']);
const STEP = 1 / 60, MOST_STEPS = 4, WALKER_MASS = 75;
// How hard whoever walks into a thing leans on it, in newtons for each kilogram they weigh: a crate is shoved
// along, a full drum gives way slowly, a block of stone does not move.
const SHOVE = 10;
// The most a thing can weigh and still be loose, and the largest it can be: past either it is part of the level.
const MOST_MASS = 4000, MOST_SIZE = 3.2;

const named = (object) => { const names = []; object.traverse((node) => { names.push(node.name || ''); for (const material of [].concat(node.material || [])) names.push(material?.name || ''); }); return names.join(' ').toLowerCase(); };
const shown = (object) => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; };

/**
 * What a thing is made of: what was said of it, else what its names say (its own, and `options.name`, what its
 * author called it), else what its surface looks like.
 */
export function substanceOf(object, options = {}) {
  if (options.material && SUBSTANCES[options.material]) return options.material;
  const words = `${options.material || ''} ${String(options.name || '').toLowerCase()} ${named(object)}`;
  for (const [name, pattern] of WORDS) if (pattern.test(words)) return name;
  let look = null, most = 0;
  object.traverse((node) => {
    const count = node.geometry?.attributes?.position?.count ?? 0, material = [].concat(node.material || [])[0];
    if (node.isMesh && material && count > most) { most = count; look = material; }
  });
  if (!look) return 'wood';
  if ((look.transmission ?? 0) > .3 || look.transparent && (look.opacity ?? 1) < .6) return 'glass';
  if ((look.metalness ?? 0) >= .6) return 'metal';
  // Rough and grey is stone. Rough alone is every material nobody tuned: taking those for stone would make a
  // crate nobody named weigh a tonne, and nothing in a game could be pushed.
  const tint = look.color, bright = tint ? Math.max(tint.r, tint.g, tint.b) : 1, hue = tint ? bright - Math.min(tint.r, tint.g, tint.b) : 0;
  if ((look.roughness ?? .5) >= .88 && !look.map && hue < .1 && bright < .8) return 'stone';
  return 'wood';
}

/** The shape a thing collides as: 'box', 'ball', 'cylinder' (upright) or 'hull' (the least shape round its points). */
export function shapeOf(object, options = {}) {
  if (['box', 'ball', 'cylinder', 'hull'].includes(options.shape)) return options.shape;
  const words = `${String(options.name || '').toLowerCase()} ${named(object)}`;
  for (const [name, pattern] of SHAPES) if (pattern.test(words)) return name;
  const kinds = new Set(); let points = 0;
  object.traverse((node) => { if (node.isMesh && node.geometry?.attributes?.position) { kinds.add(node.geometry.type); points += node.geometry.attributes.position.count; } });
  if (kinds.size === 1) {
    const [kind] = kinds;
    if (ROUND.has(kind)) return 'ball';
    if (TURNED.has(kind)) return 'cylinder';
    if (SQUARE.has(kind)) return 'box';
  }
  return points > 0 && points <= 60000 ? 'hull' : 'box';
}

let loading = null;
/** Rapier, started once for the page. */
export function loadRapier() {
  return loading ??= import('@dimforge/rapier3d-compat').then(async (rapier) => {
    // Its own loader hands the WebAssembly over in a way its bindings call deprecated, on every start.
    const warn = console.warn;
    console.warn = (...args) => { if (!String(args[0] ?? '').includes('using deprecated parameters for the initialization function')) warn(...args); };
    try { await rapier.init(); } finally { console.warn = warn; }
    return rapier;
  }).catch((error) => { loading = null; throw error; });
}

/**
 * The world of a game's loose things. Returns { add, remove, walk, support, place, step, strike, blast, impulse,
 * launch, reset, setQuality, stats, bodies, dispose }. Everything is in metres, kilograms and seconds, in the
 * world space of the scene.
 */
export async function createGamePhysics({ THREE, quality = 'high', gravity = 9.81, rapier = null } = {}) {
  if (!THREE) throw new Error('createGamePhysics requires THREE');
  const R = rapier ?? await loadRapier();
  const world = new R.World({ x: 0, y: -Math.abs(Number.isFinite(gravity) ? gravity : 9.81), z: 0 });
  world.timestep = STEP;
  // A stack of crates stands still at this; at the default it creeps.
  world.numSolverIterations = 8;
  const controller = world.createCharacterController(.02);
  controller.setUp({ x: 0, y: 1, z: 0 });
  // What a walker does to the things in its way is decided here (`walk`): the controller's own push hands each
  // thing the walker's whole momentum again on every frame, and a child then slides a block of stone.
  controller.setApplyImpulsesToDynamicBodies(false);
  controller.setSlideEnabled(true);

  const props = new Map(), byCollider = new Map(), walkers = new Map(), statics = new Map(), weights = [];
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3(), point = new THREE.Vector3();
  const inverse = new THREE.Matrix4(), relative = new THREE.Matrix4(), part = new THREE.Box3(), down = { x: 0, y: -1, z: 0 };
  let limit = BODY_LIMITS[quality] ?? BODY_LIMITS.high, level = quality in BODY_LIMITS ? quality : 'high';
  let owed = 0, order = 0, land = null, stepped = 0, disposed = false;
  const loose = (collider) => byCollider.has(collider.handle);
  // Without this a ball that lands on the line between two triangles of a field is thrown sideways off it.
  const SMOOTH = R.HeightFieldFlags?.FIX_INTERNAL_EDGES;

  // The box of a thing in its own space, and the points of its meshes there.
  function measure(object, wantPoints) {
    const local = new THREE.Box3(), points = [];
    object.updateWorldMatrix(true, true);
    inverse.copy(object.matrixWorld).invert();
    object.traverse((node) => {
      const at = node.geometry?.attributes?.position;
      if (!node.isMesh || !at) return;
      relative.multiplyMatrices(inverse, node.matrixWorld);
      if (node.geometry.boundingBox === null) node.geometry.computeBoundingBox();
      if (!node.geometry.boundingBox.isEmpty()) local.union(part.copy(node.geometry.boundingBox).applyMatrix4(relative));
      if (wantPoints) for (let i = 0, every = Math.max(1, Math.ceil(at.count / 160)); i < at.count; i += every) points.push(point.fromBufferAttribute(at, i).applyMatrix4(relative).clone());
    });
    return { local, points };
  }

  function collide(prop) {
    const { object, options } = prop, kind = shapeOf(object, options), { local, points } = measure(object, kind === 'hull');
    object.matrixWorld.decompose(position, quaternion, scale);
    if (local.isEmpty()) local.set(new THREE.Vector3(-.25, 0, -.25), new THREE.Vector3(.25, .5, .25));
    const half = local.getSize(new THREE.Vector3()).multiply(scale).multiplyScalar(.5), centre = local.getCenter(new THREE.Vector3()).multiply(scale);
    half.set(Math.max(Math.abs(half.x), .01), Math.max(Math.abs(half.y), .01), Math.max(Math.abs(half.z), .01));
    let description = null, volume = 8 * half.x * half.y * half.z, shape = kind;
    if (kind === 'hull' && points.length >= 4) {
      const flat = new Float32Array(points.length * 3);
      points.forEach((p, i) => { flat[i * 3] = p.x * scale.x; flat[i * 3 + 1] = p.y * scale.y; flat[i * 3 + 2] = p.z * scale.z; });
      description = R.ColliderDesc.convexHull(flat);
      if (description) { centre.set(0, 0, 0); volume *= .55; }
    }
    if (!description && kind === 'ball') { const radius = (half.x + half.y + half.z) / 3; description = R.ColliderDesc.ball(radius); volume = 4 / 3 * Math.PI * radius ** 3; }
    if (!description && kind === 'cylinder') { const radius = (half.x + half.z) / 2; description = R.ColliderDesc.cylinder(half.y, radius); volume = Math.PI * radius * radius * 2 * half.y; }
    if (!description) { description = R.ColliderDesc.cuboid(half.x, half.y, half.z); shape = 'box'; }
    const substance = substanceOf(object, options), stuff = SUBSTANCES[substance];
    const mass = Math.max(.05, Number.isFinite(options.mass) && options.mass > 0 ? options.mass : stuff.density * volume);
    const friction = Number.isFinite(options.friction) ? Math.max(0, options.friction) : stuff.friction, restitution = Number.isFinite(options.restitution) ? Math.min(1, Math.max(0, options.restitution)) : stuff.restitution;
    // Each thing slides and bounces as it is made to, whatever it lands on: the level has no say in either.
    description.setTranslation(centre.x, centre.y, centre.z).setMass(mass).setFriction(friction).setRestitution(restitution)
      .setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    const size = 2 * Math.max(half.x, half.y, half.z), round = shape === 'ball' || shape === 'cylinder';
    // Past a size or a weight a thing is part of the level, unless its author said it is loose.
    const fixed = options.type === 'fixed' || options.type !== 'dynamic' && (size > MOST_SIZE || mass > MOST_MASS);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setRotation(quaternion)
      // A ball on a floor has nothing else to stop it rolling for ever.
      .setLinearDamping(.05).setAngularDamping(round ? .55 : .12).setCanSleep(true).setCcdEnabled(2 * Math.min(half.x, half.y, half.z) < .3));
    const collider = world.createCollider(description, body);
    Object.assign(prop, { body, collider, shape, substance, mass, friction, restitution, fixed, reach: Math.hypot(half.x, half.z), tall: half.y, half: half.clone(), offset: centre.clone(),
      before: { p: position.clone(), q: quaternion.clone() }, after: { p: position.clone(), q: quaternion.clone() }, drawn: false, on: true });
    byCollider.set(collider.handle, prop);
  }
  // Who moves: the first `limit` of those that may, in the order they were declared. The rest stand as part of the level.
  function ration() {
    let moving = 0;
    for (const prop of [...props.values()].sort((a, b) => a.order - b.order)) {
      const moves = !prop.fixed && moving < limit;
      if (moves) moving++;
      if (moves !== prop.dynamic) { prop.dynamic = moves; prop.body.setBodyType(moves ? R.RigidBodyType.Dynamic : R.RigidBodyType.Fixed, true); }
    }
  }
  // The height of the top of a thing as it lies now, however it has been tipped.
  function topOf(prop) {
    const r = prop.body.rotation(), t = prop.body.translation(), h = prop.half;
    // The middle row of the turn: how much of each of its own axes points up.
    const ux = 2 * (r.x * r.y + r.w * r.z), uy = 1 - 2 * (r.x * r.x + r.z * r.z), uz = 2 * (r.y * r.z - r.w * r.x);
    const rise = prop.shape === 'ball' ? (h.x + h.y + h.z) / 3 : prop.shape === 'cylinder' ? Math.abs(uy) * h.y + Math.sqrt(Math.max(0, 1 - uy * uy)) * (h.x + h.z) / 2 : Math.abs(ux) * h.x + Math.abs(uy) * h.y + Math.abs(uz) * h.z;
    return t.y + ux * prop.offset.x + uy * prop.offset.y + uz * prop.offset.z + rise;
  }
  const pose = (prop) => { const t = prop.body.translation(), r = prop.body.rotation(); prop.after.p.set(t.x, t.y, t.z); prop.after.q.set(r.x, r.y, r.z, r.w); };
  // Puts a thing's object where its body is, between the last two steps.
  function draw(prop, blend, parents) {
    const object = prop.object, parent = object.parent;
    position.copy(prop.before.p).lerp(prop.after.p, blend); quaternion.copy(prop.before.q).slerp(prop.after.q, blend);
    if (parent) {
      let frame = parents.get(parent);
      if (!frame) { parent.updateWorldMatrix(true, false); parents.set(parent, frame = { matrix: new THREE.Matrix4().copy(parent.matrixWorld).invert(), turn: parent.getWorldQuaternion(new THREE.Quaternion()).invert() }); }
      position.applyMatrix4(frame.matrix); quaternion.premultiply(frame.turn);
    }
    object.position.copy(position); object.quaternion.copy(quaternion);
  }

  // ── The level ──────────────────────────────────────────────────────────────
  const boxKey = (box) => `${box.min.x},${box.min.y},${box.min.z},${box.max.x},${box.max.y},${box.max.z}`;
  function field(sample, minX, minZ, maxX, maxZ, floor) {
    // Rapier lays a height field out centred on its body: rows along z, columns along x, the columns stored first.
    const wide = maxX - minX, long = maxZ - minZ, columns = Math.min(96, Math.max(4, Math.ceil(wide / .75))), rows = Math.min(96, Math.max(4, Math.ceil(long / .75)));
    const heights = new Float32Array((rows + 1) * (columns + 1));
    let low = Infinity, high = -Infinity;
    for (let column = 0; column <= columns; column++) for (let row = 0; row <= rows; row++) {
      const y = sample(minX + wide * column / columns, minZ + long * row / rows), height = Number.isFinite(y) ? y : floor;
      heights[column * (rows + 1) + row] = height; if (height < low) low = height; if (height > high) high = height;
    }
    return { heights, rows, columns, wide, long, low, high };
  }
  function ground(sample, key, floor) {
    // Under everything that can fall, and a way beyond: rebuilt when something rolls to within two metres of its edge.
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    const cover = (x, z) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; };
    for (const prop of props.values()) if (prop.on) { const at = prop.body.translation(); cover(at.x, at.z); }
    for (const walker of walkers.values()) if (walker.on) { const at = walker.body.translation(); cover(at.x, at.z); }
    if (minX === Infinity) cover(0, 0);
    if (land && land.key === key && (land.flat || minX >= land.minX + 2 && maxX <= land.maxX - 2 && minZ >= land.minZ + 2 && maxZ <= land.maxZ - 2)) return;
    if (land && land.key === key) { minX = Math.min(minX, land.minX + 16); maxX = Math.max(maxX, land.maxX - 16); minZ = Math.min(minZ, land.minZ + 16); maxZ = Math.max(maxZ, land.maxZ - 16); }
    minX -= 16; maxX += 16; minZ -= 16; maxZ += 16;
    // No field is wider than this: beyond it a thing falls out of the world, as a player does.
    const centreX = (minX + maxX) / 2, centreZ = (minZ + maxZ) / 2, spanX = Math.min(maxX - minX, 600), spanZ = Math.min(maxZ - minZ, 600);
    minX = centreX - spanX / 2; maxX = centreX + spanX / 2; minZ = centreZ - spanZ / 2; maxZ = centreZ + spanZ / 2;
    if (land) world.removeRigidBody(land.body);
    const made = field(sample, minX, minZ, maxX, maxZ, floor), flat = made.high - made.low < 1e-4;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(flat ? 0 : centreX, flat ? made.high - 1 : 0, flat ? 0 : centreZ));
    world.createCollider((flat ? R.ColliderDesc.cuboid(5000, 1, 5000) : R.ColliderDesc.heightfield(made.rows, made.columns, made.heights, { x: made.wide, y: 1, z: made.long }, SMOOTH)).setFriction(.8).setRestitution(0), body);
    land = { body, key, flat, minX, minZ, maxX, maxZ };
  }
  function readLevel(frame) {
    const { solids, levelId } = frame;
    for (const [solid, kept] of statics) if (solids.get(solid.id) !== solid) { world.removeRigidBody(kept.body); statics.delete(solid); }
    for (const solid of solids.values()) {
      if (props.has(solid.id)) continue;
      const box = solid.bounds, key = boxKey(box);
      let kept = statics.get(solid);
      if (kept && kept.key !== key && (kept.land || Math.abs((box.max.x - box.min.x) - kept.size.x) > 1e-4 || Math.abs((box.max.y - box.min.y) - kept.size.y) > 1e-4 || Math.abs((box.max.z - box.min.z) - kept.size.z) > 1e-4)) { world.removeRigidBody(kept.body); statics.delete(solid); kept = null; }
      if (!kept) {
        if (box.isEmpty()) continue;
        const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
        let body, description;
        if (solid.surface) {
          // Land: its own top, read once, down to its underside where it has none.
          const made = field(solid.surface, box.min.x, box.min.z, box.max.x, box.max.z, box.min.y - 50);
          body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(centre.x, 0, centre.z));
          description = R.ColliderDesc.heightfield(made.rows, made.columns, made.heights, { x: made.wide, y: 1, z: made.long }, SMOOTH);
        } else {
          body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(centre.x, centre.y, centre.z));
          description = R.ColliderDesc.cuboid(Math.max(size.x / 2, .005), Math.max(size.y / 2, .005), Math.max(size.z / 2, .005));
        }
        const collider = world.createCollider(description.setFriction(.8).setRestitution(0), body);
        statics.set(solid, kept = { body, collider, key, size, land: !!solid.surface, on: true });
      } else if (kept.key !== key) {
        // A door, a lift, a platform: it carries what rests on it, at the speed it moves.
        const centre = box.getCenter(point);
        if (!kept.moves) { kept.moves = true; kept.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true); }
        kept.body.setNextKinematicTranslation({ x: centre.x, y: centre.y, z: centre.z });
        kept.key = key;
      }
      const on = solid.live !== false && !(solid.levelId && solid.levelId !== levelId);
      if (on !== kept.on) { kept.on = on; kept.collider.setEnabled(on); }
    }
    if (typeof frame.ground === 'function') ground(frame.ground, `${frame.groundKey ?? 0}|${levelId ?? ''}`, (frame.floor ?? -25) - 50);
    else if (land) { world.removeRigidBody(land.body); land = null; }
  }

  // ── Whoever walks ──────────────────────────────────────────────────────────
  // A walker is an upright cylinder from as high as it can step to the top of its head: what it can walk onto passes
  // under it untouched, what it stands on is not pressed on by a body that nothing can move, and what it walks
  // into is met squarely, as by a shin, not ridden up over.
  function walker(id, object, { radius = .3, height = 1.6, step = 0 } = {}) {
    let kept = walkers.get(id);
    const lift = Math.min(Math.max(step, .1), height / 2), tall = height - lift, wide = Math.max(.05, radius);
    if (kept && (Math.abs(kept.radius - wide) > 1e-3 || Math.abs(kept.height - height) > 1e-3 || Math.abs(kept.lift - lift) > 1e-3)) { world.removeRigidBody(kept.body); walkers.delete(id); kept = null; }
    if (!kept) {
      object.getWorldPosition(position);
      const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y + lift + tall / 2, position.z));
      const collider = world.createCollider(R.ColliderDesc.cylinder(tall / 2, wide).setFriction(0).setRestitution(0), body);
      walkers.set(id, kept = { id, body, collider, radius: wide, height, lift, middle: lift + tall / 2, object, on: true, seen: stepped });
    }
    kept.object = object;
    return kept;
  }
  // The cylinder is where its owner is, whatever moved the owner since the last step: a restart, a new level, a fall.
  function settle(kept) {
    kept.object.getWorldPosition(position);
    const at = kept.body.translation(), y = position.y + kept.middle;
    if (Math.abs(at.x - position.x) + Math.abs(at.y - y) + Math.abs(at.z - position.z) < 1e-4) return;
    kept.body.setTranslation({ x: position.x, y, z: position.z }, false);
    world.propagateModifiedBodyPositionsToColliders();
  }

  const api = {
    rapier: R,
    world,
    /** The loose things, by id: { id, object, body, shape, substance, mass, friction, restitution, dynamic }. */
    bodies: props,
    /**
     * Declares a loose thing. `options`: `shape` ('box', 'ball', 'cylinder', 'hull'), `material` (a name of
     * SUBSTANCES), `name` (what its author calls it, read as its own names are), `mass` (kg), `friction`,
     * `restitution`, `type` ('dynamic', 'fixed'; unset, a thing too large or too heavy to be loose is fixed), `levelId`.
     */
    add(id, object, options = {}) {
      if (!id || !object?.isObject3D) throw new Error('A physics body requires an id and THREE.Object3D');
      if (props.has(id)) api.remove(id);
      const prop = { id, object, options: { ...options }, order: order++, dynamic: true, spawn: { position: object.position.clone(), quaternion: object.quaternion.clone() } };
      collide(prop);
      props.set(id, prop);
      ration();
      return prop;
    },
    remove(id) {
      const prop = props.get(id);
      if (!prop) return false;
      byCollider.delete(prop.collider.handle);
      world.removeRigidBody(prop.body);
      props.delete(id);
      ration();
      return true;
    },
    /**
     * Shortens a step on the ground plane to what the loose things allow, pushing those it meets by the weight
     * of whoever takes it. `move` is changed in place and returned. The level is not asked: the walk's own
     * collisions answer for walls.
     */
    walk(id, object, move, { radius, height, mass = WALKER_MASS, step = 0, dt = STEP } = {}) {
      if (!props.size || move.x === 0 && move.z === 0) return move;
      const kept = walker(id, object, { radius, height, step });
      if (!kept.on) return move;
      settle(kept);
      const feet = kept.body.translation().y - kept.middle, wanted = Math.hypot(move.x, move.z), weight = mass > 0 ? mass : WALKER_MASS;
      // What is no higher than a step is walked onto (`support` lifts the feet), not into. Which things those are
      // is settled before the controller asks: nothing may be read from the world while it is working.
      const inTheWay = new Set(), at = kept.body.translation(), near = wanted + kept.radius + .5;
      for (const prop of props.values()) {
        if (!prop.on) continue;
        const where = prop.body.translation();
        if (Math.hypot(where.x - at.x, where.z - at.z) <= near + prop.reach && topOf(prop) > feet + step + .01) inTheWay.add(prop.collider.handle);
      }
      if (!inTheWay.size) return move;
      controller.computeColliderMovement(kept.collider, { x: move.x, y: 0, z: move.z }, undefined, undefined, (collider) => inTheWay.has(collider.handle));
      const made = controller.computedMovement();
      // Each thing met is leaned on, once, with what a body of that weight can put behind a shove: never more
      // than would bring the thing to the walker's own pace.
      const met = new Set(), pace = dt > 0 ? wanted / dt : 0;
      for (let i = 0, count = controller.numComputedCollisions(); i < count; i++) {
        const hit = controller.computedCollision(i), prop = hit?.collider ? byCollider.get(hit.collider.handle) : null;
        if (!prop?.dynamic || !prop.on || met.has(prop)) continue;
        met.add(prop);
        const nx = -hit.normal1.x, nz = -hit.normal1.z, flat = Math.hypot(nx, nz);
        if (flat < .2) continue;
        const speed = prop.body.linvel(), closing = pace * Math.max(0, (move.x * nx + move.z * nz) / (wanted * flat)) - (speed.x * nx + speed.z * nz) / flat;
        if (closing <= 0) continue;
        const push = Math.min(SHOVE * weight * dt, closing * prop.mass * weight / (prop.mass + weight));
        // At the height of its middle: whether it slides or topples is then for its grip on the ground to say.
        prop.body.applyImpulseAtPoint({ x: nx / flat * push, y: 0, z: nz / flat * push }, { x: hit.witness1.x, y: prop.body.worldCom().y, z: hit.witness1.z }, true);
      }
      move.x = made.x; move.z = made.z;
      return move;
    },
    /**
     * The top of a loose thing under a footprint, no higher than a step above the feet: what there is to stand
     * on. -Infinity where there is none. Whoever stands on it weighs on it.
     */
    support(x, z, feetY, { radius = .3, step = .35, mass = WALKER_MASS } = {}) {
      if (!props.size) return -Infinity;
      let top = -Infinity, under = null;
      const from = feetY + step + .01, far = step + .45, ray = new R.Ray({ x, y: from, z }, down);
      for (const [dx, dz] of [[0, 0], [.7, 0], [-.7, 0], [0, .7], [0, -.7]]) {
        ray.origin.x = x + dx * radius; ray.origin.z = z + dz * radius;
        const hit = world.castRay(ray, far, true, undefined, undefined, undefined, undefined, loose);
        // A ray that starts inside a thing is beside or within it, not above it: that thing is a wall here.
        if (!hit || hit.timeOfImpact < 1e-4) continue;
        const y = from - hit.timeOfImpact;
        if (y > top) { top = y; under = { prop: byCollider.get(hit.collider.handle), x: ray.origin.x, z: ray.origin.z }; }
      }
      if (under?.prop.dynamic && Math.abs(feetY - top) < .03) weights.push({ prop: under.prop, x: under.x, y: top, z: under.z, mass: mass > 0 ? mass : WALKER_MASS });
      return top;
    },
    /** Says where a walker is and whether it is there to be met. Called once a frame for each, before `step`. */
    place(id, object, { radius, height, step, present = true } = {}) {
      const kept = walker(id, object, { radius, height, step });
      kept.seen = stepped;
      if (kept.on !== present) { kept.on = present; kept.body.setEnabled(present); }
      return kept;
    },
    /**
     * Advances the world by `dt` seconds of the game. `frame`: { solids, levelId, ground, groundKey, floor }:
     * the runtime's solids, the level being played, the height of its ground as (x, z) => y, a number that
     * changes when that ground does, and the height under which a thing has fallen out of the world.
     */
    step(dt, frame = {}) {
      if (disposed) return 0;
      if (frame.solids) readLevel(frame);
      const floor = (frame.floor ?? -25) - 40;
      for (const prop of props.values()) {
        const on = shown(prop.object) && !(prop.options.levelId && prop.options.levelId !== frame.levelId) && prop.after.p.y > floor;
        if (on !== prop.on) { prop.on = on; prop.body.setEnabled(on); }
      }
      for (const kept of walkers.values()) {
        // Whoever was not placed this frame is gone: defeated, collected, or of another game.
        if (kept.seen !== stepped && kept.on) { kept.on = false; kept.body.setEnabled(false); }
        if (!kept.on) continue;
        kept.object.getWorldPosition(position);
        kept.body.setNextKinematicTranslation({ x: position.x, y: position.y + kept.middle, z: position.z });
      }
      owed += Math.max(0, Math.min(dt, .25));
      let steps = 0;
      while (owed >= STEP - 1e-9 && steps < MOST_STEPS) {
        const g = Math.abs(world.gravity.y);
        for (const weight of weights) if (weight.prop.on && weight.prop.dynamic) weight.prop.body.applyImpulseAtPoint({ x: 0, y: -weight.mass * g * STEP, z: 0 }, { x: weight.x, y: weight.y, z: weight.z }, true);
        for (const prop of props.values()) if (prop.on && prop.dynamic) { prop.before.p.copy(prop.after.p); prop.before.q.copy(prop.after.q); }
        world.step();
        for (const prop of props.values()) if (prop.on && prop.dynamic && !prop.body.isSleeping()) { pose(prop); prop.drawn = false; }
        owed -= STEP; steps++;
      }
      // A frame that took longer than four steps slows the world down rather than owing it more each frame.
      if (steps === MOST_STEPS && owed > STEP) owed = STEP;
      weights.length = 0;
      const blend = Math.min(1, Math.max(0, owed / STEP)), parents = new Map();
      for (const prop of props.values()) {
        if (!prop.on || prop.drawn && prop.body.isSleeping()) continue;
        draw(prop, prop.dynamic ? blend : 1, parents);
        if (!prop.dynamic || prop.body.isSleeping()) { prop.before.p.copy(prop.after.p); prop.before.q.copy(prop.after.q); draw(prop, 1, parents); prop.drawn = true; }
      }
      stepped++;
      return steps;
    },
    /** Pushes a thing: `vector` in N·s, at its centre or at a point of the world. */
    impulse(id, vector, at = null) {
      const prop = props.get(id), v = Array.isArray(vector) ? { x: vector[0], y: vector[1], z: vector[2] } : vector;
      if (!prop?.dynamic || !prop.on || ![v?.x, v?.y, v?.z].every(Number.isFinite)) return false;
      if (at) prop.body.applyImpulseAtPoint({ x: v.x, y: v.y, z: v.z }, Array.isArray(at) ? { x: at[0], y: at[1], z: at[2] } : { x: at.x, y: at.y, z: at.z }, true);
      else prop.body.applyImpulse({ x: v.x, y: v.y, z: v.z }, true);
      return true;
    },
    /** Sends a thing off at a speed, in m/s: a throw. */
    launch(id, velocity, spin = null) {
      const prop = props.get(id), v = Array.isArray(velocity) ? { x: velocity[0], y: velocity[1], z: velocity[2] } : velocity;
      if (!prop?.dynamic || !prop.on || ![v?.x, v?.y, v?.z].every(Number.isFinite)) return false;
      prop.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
      if (spin) prop.body.setAngvel(Array.isArray(spin) ? { x: spin[0], y: spin[1], z: spin[2] } : { x: spin.x, y: spin.y, z: spin.z }, true);
      return true;
    },
    /**
     * A blow: every loose thing within `reach` metres of `origin`, inside `arc` degrees about the bearing
     * `facing`, is struck with `strength` N·s, a little above its middle so that it tips as well as slides.
     * Returns the ids of what was struck.
     */
    strike(origin, facing, reach, arc = 120, strength = 120) {
      const struck = [], half = Math.min(180, Math.max(1, arc)) * Math.PI / 360;
      for (const prop of props.values()) {
        if (!prop.dynamic || !prop.on) continue;
        const at = prop.body.translation(), dx = at.x - origin.x, dz = at.z - origin.z, apart = Math.hypot(dx, dz);
        if (apart > reach + prop.reach || Math.abs(at.y - origin.y) > 2.5 + prop.tall) continue;
        if (apart > 1e-6 && arc < 360 && Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - facing), Math.cos(Math.atan2(dx, dz) - facing))) > half + Math.atan2(prop.reach, apart)) continue;
        const nx = apart > 1e-6 ? dx / apart : Math.sin(facing), nz = apart > 1e-6 ? dz / apart : Math.cos(facing);
        prop.body.applyImpulseAtPoint({ x: nx * strength, y: strength * .3, z: nz * strength }, { x: at.x, y: at.y + prop.tall * .5, z: at.z }, true);
        struck.push(prop.id);
      }
      return struck;
    },
    /** A blast at a point: everything loose within `radius` is thrown from it, less the further off it is. */
    blast(centre, radius, strength = 400) {
      const thrown = [], c = Array.isArray(centre) ? { x: centre[0], y: centre[1], z: centre[2] } : centre;
      for (const prop of props.values()) {
        if (!prop.dynamic || !prop.on) continue;
        const at = prop.body.translation(), dx = at.x - c.x, dy = at.y - c.y + .3, dz = at.z - c.z, apart = Math.hypot(dx, dy, dz);
        if (apart > radius) continue;
        const power = strength * (1 - apart / radius) / Math.max(apart, .2);
        prop.body.applyImpulse({ x: dx * power, y: dy * power, z: dz * power }, true);
        thrown.push(prop.id);
      }
      return thrown;
    },
    /** Everything back where it was declared, at rest: a restart. */
    reset() {
      owed = 0;
      for (const prop of props.values()) {
        prop.object.position.copy(prop.spawn.position); prop.object.quaternion.copy(prop.spawn.quaternion);
        prop.object.updateWorldMatrix(true, false);
        prop.object.matrixWorld.decompose(position, quaternion, scale);
        if (!prop.on) { prop.on = true; prop.body.setEnabled(true); }
        prop.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
        prop.body.setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w }, true);
        prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true); prop.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        prop.before.p.copy(position); prop.after.p.copy(position); prop.before.q.copy(quaternion); prop.after.q.copy(quaternion); prop.drawn = false;
      }
    },
    get quality() { return level; },
    /** How many loose things move at once follows the viewer's quality (BODY_LIMITS). */
    setQuality(next) {
      if (!(next in BODY_LIMITS)) return api;
      level = next; limit = BODY_LIMITS[next];
      ration();
      return api;
    },
    /** What the world holds now: { bodies, moving, awake, standing, limit, steps }. */
    get stats() {
      let moving = 0, awake = 0;
      for (const prop of props.values()) if (prop.dynamic && prop.on) { moving++; if (!prop.body.isSleeping()) awake++; }
      return { bodies: props.size, moving, awake, standing: props.size - moving, limit, level: statics.size, walkers: walkers.size };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      props.clear(); byCollider.clear(); walkers.clear(); statics.clear(); weights.length = 0; land = null;
      world.removeCharacterController(controller);
      world.free();
    },
  };
  return api;
}
