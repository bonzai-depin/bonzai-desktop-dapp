import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STEER_LOCK, VEHICLE_FORWARD, VEHICLE_KINDS, monotoneCubic, setLights, spin, steer, vehicle, vehicleDesign, vehicleKind, vehicleSection } from '../src/components/gen3d/vehicles.js';
import { inspectScene } from '../src/components/gen3d/sceneInspection.js';
import { constructionHelpers } from '../src/components/gen3d/constructionHelpers.js';
import { assemble } from '../src/components/gen3d/parametricAssembly.js';
import { constructionHelperContext, selectConstructionHelpers } from '../src/components/gen3d/constructionCatalogue.js';

const TIERS = ['near', 'mid', 'far'];
const meshes = group => { const found = []; group.updateMatrixWorld(true); group.traverse(node => { if (node.isMesh) found.push(node); }); return found; };
const named = (group, name) => meshes(group).filter(mesh => mesh.name === name);
const points = mesh => { const p = mesh.geometry.attributes.position, out = []; for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)); return out; };
const box = (group, keep = () => true) => { const made = new THREE.Box3(); for (const mesh of meshes(group)) if (keep(mesh)) made.union(new THREE.Box3().setFromObject(mesh)); return made; };
const materials = group => [...new Set(meshes(group).flatMap(mesh => [].concat(mesh.material)))];
const drop = (group, x, z) => { group.updateMatrixWorld(true); return new THREE.Raycaster(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0)).intersectObject(group, true)[0]?.point.y; };

test('a curve through measured stations meets every station and never bulges between two of them, so a body is exactly as wide and tall as its table', () => {
  const tables = [
    [[0, 1, 2, 3, 4], [.6, .8, .8, .5, .9]], [[0, .1, .35, 1.05, 1.7, 2.6, 3.3, 3.83, 4.35, 4.6, 4.7], [.64, .79, .87, .905, .91, .91, .905, .895, .86, .78, .62]],
    [[0, 1], [3, -2]], [[-2, -1.9, 5, 5.001, 9], [0, 10, 10.5, -4, -4]], [[0, 1, 2, 3], [0, 1, 4, 9]], [[0, 1, 2, 3], [5, 5, 5, 5]],
    ...VEHICLE_KINDS.flatMap(kind => { const rows = vehicleDesign(kind).stations.filter((row, i, all) => !i || row[0] > all[i - 1][0]); return [1, 2, 3, 4].map(column => [rows.map(row => row[0]), rows.map(row => row[column])]); }),
  ];
  for (const [xs, ys] of tables) {
    const curve = monotoneCubic(xs, ys);
    xs.forEach((x, i) => assert.ok(Math.abs(curve(x) - ys[i]) < 1e-12, `passes through station ${i}`));
    for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k <= 64; k++) {
      const value = curve(xs[i] + (xs[i + 1] - xs[i]) * k / 64), low = Math.min(ys[i], ys[i + 1]), high = Math.max(ys[i], ys[i + 1]);
      assert.ok(value >= low - 1e-12 && value <= high + 1e-12, `overshoots between stations ${i} and ${i + 1}: ${value} outside ${low}..${high}`);
    }
    assert.equal(curve(xs[0] - 5), ys[0]);
    assert.equal(curve(xs[xs.length - 1] + 5), ys[ys.length - 1]);
  }
  // A straight run stays straight: nothing is invented between equal stations.
  const flat = monotoneCubic([0, 1, 2, 3], [1, 2, 2, 1]);
  for (let k = 0; k <= 20; k++) assert.equal(flat(1 + k / 20), 2);
  assert.throws(() => monotoneCubic([0, 0, 1], [1, 2, 3]), /increase/);
  assert.throws(() => monotoneCubic([0, 1], [1, NaN]), /finite/);
});

test('the section at any station gives the table\'s own width and heights, and a wheel opening a clearance larger than the tyre about each axle', () => {
  for (const kind of VEHICLE_KINDS) {
    const design = vehicleDesign(kind);
    for (const [z, halfWidth, deck, shoulder, sill] of design.stations.filter((row, i, all) => all.filter(other => other[0] === row[0]).length === 1)) {
      const section = vehicleSection(design, z);
      for (const [key, value] of Object.entries({ halfWidth, deck, shoulder, sill })) assert.ok(Math.abs(section[key] - value) < 1e-9, `${kind} ${key} at ${z}`);
    }
    for (const axle of design.axles) {
      const over = vehicleSection(design, axle.z).wheelOpening, edge = vehicleSection(design, axle.z + axle.opening * .999).wheelOpening;
      assert.ok(over > axle.radius * 2 + .04, `${kind}: the arch clears the top of the tyre`);
      assert.ok(Math.abs(over - (axle.radius + axle.opening)) < 1e-9 && edge < over && edge >= axle.radius, `${kind}: the opening is a circle about the axle`);
      assert.equal(vehicleSection(design, axle.z + axle.opening + .01).wheelOpening > axle.radius * 2, false);
    }
    const [rear, front] = [design.axles[0], design.axles[design.axles.length - 1]];
    assert.equal(vehicleSection(design, (rear.z + rear.opening + front.z - front.opening) / 2).wheelOpening, 0, `${kind}: between the wheels the lower edge is the sill`);
  }
});

test('every tyre stands on the ground and nothing sinks below it, so a vehicle neither floats nor is buried where it is put', () => {
  for (const kind of VEHICLE_KINDS) for (const detail of TIERS) {
    const group = vehicle({ kind, detail }), tyres = meshes(group).filter(mesh => mesh.name === 'tyre' || mesh.name === 'wheel');
    assert.equal(tyres.length, group.userData.vehicle.wheels.length, `${kind} ${detail}: a tyre on every wheel`);
    for (const tyre of tyres) assert.ok(Math.abs(new THREE.Box3().setFromObject(tyre).min.y) < 1e-4, `${kind} ${detail}: ${tyre.parent.name} touches y = 0`);
    assert.ok(box(group).min.y > -1e-4, `${kind} ${detail}: nothing below the ground`);
    for (const wheel of group.userData.vehicle.wheels) assert.ok(Math.abs(group.getObjectByName(wheel.name).getWorldPosition(new THREE.Vector3()).y - wheel.radius) < 1e-9);
  }
});

test('a front tyre turned to full lock either way stays inside its wheel arch instead of cutting through the wing', () => {
  for (const kind of VEHICLE_KINDS) {
    const group = vehicle({ kind }), design = vehicleDesign(kind), axle = design.axles[design.axles.length - 1];
    const liner = points(named(group, 'wheelhouse')[0]).filter(p => Math.abs(p.z - axle.z) < axle.opening), wall = Math.min(...liner.map(p => Math.abs(p.x)));
    assert.ok(liner.length && wall < axle.halfTrack, `${kind}: the front wheels have a wheelhouse`);
    for (const lock of [STEER_LOCK, -STEER_LOCK, 9]) {
      steer(group, lock);
      const front = meshes(group).filter(mesh => mesh.name === 'tyre' && /^wheel_f/.test(mesh.parent.name));
      assert.equal(front.length, 2);
      for (const p of front.flatMap(points)) {
        assert.ok(Math.hypot(p.y - axle.radius, p.z - axle.z) <= axle.opening - .015, `${kind}: the tyre reaches ${Math.hypot(p.y - axle.radius, p.z - axle.z).toFixed(3)} m from its axle in an arch of ${axle.opening.toFixed(3)} m`);
        assert.ok(Math.abs(p.x) >= wall + .015, `${kind}: the tyre reaches the wheelhouse wall`);
      }
    }
  }
});

test('the left side is the right side mirrored, so a vehicle reads the same from either pavement', () => {
  const sided = ['body', 'bumpers', 'grille', 'wheelhouse', 'floor_pan', 'shut_lines', 'windscreen', 'side_glass', 'rear_glass', 'window_seals', 'head_lamp_housing', 'head_lamp_emitter', 'head_lamp_lens', 'tail_lamp_housing', 'tail_lamp_emitter', 'tail_lamp_lens', 'door_mirrors'];
  for (const kind of VEHICLE_KINDS) for (const detail of TIERS) {
    const group = vehicle({ kind, detail });
    for (const mesh of meshes(group).filter(found => sided.includes(found.name))) {
      // Corners are sorted into 2 mm cells; a corner's twin is looked for in the cells about its mirror image, within a quarter of a millimetre.
      const all = points(mesh), cells = new Map(), cell = value => Math.round(value * 500);
      for (const p of all) { const key = `${cell(p.x)},${cell(p.y)},${cell(p.z)}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(p); }
      const twin = p => [-1, 0, 1].some(dx => [-1, 0, 1].some(dy => [-1, 0, 1].some(dz => (cells.get(`${cell(-p.x) + dx},${cell(p.y) + dy},${cell(p.z) + dz}`) ?? []).some(q => Math.hypot(q.x + p.x, q.y - p.y, q.z - p.z) < 2.5e-4))));
      const lone = all.filter(p => !twin(p));
      assert.equal(lone.length, 0, `${kind} ${detail} ${mesh.name}: ${lone.length} of ${all.length} corners have no twin across the centre line`);
    }
    const { wheels } = group.userData.vehicle;
    for (let i = 0; i < wheels.length; i += 2) assert.ok(wheels[i].x === -wheels[i + 1].x && wheels[i].z === wheels[i + 1].z && wheels[i].x > 0, `${kind}: wheels stand in mirrored pairs, left first`);
    assert.deepEqual(wheels.map(wheel => wheel.name), ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'], `${kind}: front pair first`);
  }
});

test('no geometry carries a NaN, a collapsed triangle or a lost normal, so every renderer, collider and exporter can take it', () => {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const kind of VEHICLE_KINDS) for (const detail of TIERS) {
    const group = vehicle({ kind, detail, steer: .3, beams: true }), report = inspectScene(group);
    assert.deepEqual(report.errors, [], `${kind} ${detail}`);
    for (const mesh of meshes(group)) {
      const { position, normal } = mesh.geometry.attributes, index = mesh.geometry.index, label = `${kind} ${detail} ${mesh.name}`;
      assert.ok(position.count > 0 && index.count > 0 && index.count % 3 === 0, `${label}: has triangles`);
      for (let i = 0; i < position.count * 3; i++) assert.ok(Number.isFinite(position.array[i]) && Number.isFinite(normal.array[i]), `${label}: a corner is not a number`);
      for (let i = 0; i < normal.count; i++) assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-3, `${label}: a normal is not of unit length`);
      for (let i = 0; i < index.count; i += 3) {
        const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        assert.ok(i0 !== i1 && i1 !== i2 && i0 !== i2, `${label}: a triangle uses one corner twice`);
        a.fromBufferAttribute(position, i0); b.fromBufferAttribute(position, i1); c.fromBufferAttribute(position, i2);
        assert.ok(b.sub(a).cross(c.sub(a)).length() > 1e-11, `${label}: a triangle has no area`);
      }
    }
  }
});

test('each kind has the silhouette its name promises', () => {
  const of = Object.fromEntries(VEHICLE_KINDS.map(kind => [kind, vehicle({ kind, detail: 'mid' })])), measured = Object.fromEntries(VEHICLE_KINDS.map(kind => [kind, of[kind].userData.vehicle]));
  const order = (key, ...kinds) => kinds.forEach((kind, i) => i && assert.ok(measured[kind][key] > measured[kinds[i - 1]][key] + .02, `${kind} should have more ${key} than ${kinds[i - 1]}: ${measured[kind][key]} against ${measured[kinds[i - 1]][key]}`));
  order('height', 'coupe', 'sedan', 'suv', 'pickup', 'van', 'bus', 'truck');
  order('length', 'hatchback', 'coupe', 'sedan', 'pickup', 'truck', 'bus');
  order('wheelbase', 'hatchback', 'sedan', 'pickup', 'van', 'truck', 'bus');
  order('clearance', 'coupe', 'sedan', 'suv', 'pickup');
  assert.ok(measured.van.height > measured.coupe.height + .8, 'a van stands far taller than a coupe');
  assert.ok(measured.hatchback.length < measured.sedan.length - .4, 'a hatchback is the short one');
  for (const kind of VEHICLE_KINDS) {
    const size = box(of[kind], mesh => !/mirror/.test(mesh.name)).getSize(new THREE.Vector3());
    assert.ok(Math.abs(size.z - measured[kind].length) < .025 && Math.abs(size.y - measured[kind].height) < .01 && Math.abs(size.x - measured[kind].width) < .02, `${kind}: the measurements given are the ones built`);
    assert.equal(measured[kind].kind, kind);
  }
  // A pickup has an open bed: from above, its floor lies well below the tops of its own sides and far below the cab roof.
  const design = vehicleDesign('pickup'), bed = design.stations.filter(row => row[2] < row[3] - .2).map(row => row[0]), middle = (Math.min(...bed) + Math.max(...bed)) / 2, section = vehicleSection(design, middle);
  assert.ok(bed.length >= 2 && middle < 0, 'the bed is behind the middle');
  const floor = drop(of.pickup, 0, middle), rail = drop(of.pickup, section.halfWidth - .03, middle), roof = drop(of.pickup, 0, (design.cabin.rearTop + design.cabin.screenTop) / 2);
  assert.ok(Math.abs(floor - section.deck) < .01 && rail > floor + .3 && roof > rail + .4, `pickup: bed floor ${floor}, side ${rail}, cab roof ${roof}`);
  // The others are closed on top: a van's load space is roofed at full height from tail to screen.
  assert.ok(drop(of.van, 0, vehicleDesign('van').stations[1][0] + .5) > measured.van.height - .1);
  // A saloon has a boot deck below its roof behind the cabin; a hatchback's roof runs on to the tail.
  const tail = kind => { const d = vehicleDesign(kind); return drop(of[kind], 0, d.stations[0][0] + .45) / measured[kind].height; };
  assert.ok(tail('sedan') < .75 && tail('hatchback') > .85, `sedan tail ${tail('sedan')}, hatchback tail ${tail('hatchback')}`);
});

test('head and tail lamps are each a housing, an element and a lens, and switching the lights changes only the elements', () => {
  const group = vehicle({ kind: 'sedan' }), state = () => new Map(materials(group).map(material => [material, JSON.stringify([material.color.getHex(), material.emissive?.getHex(), material.emissiveIntensity, material.opacity, material.roughness, material.metalness])]));
  for (const lamp of ['head_lamp', 'tail_lamp']) {
    const [housing, emitter, lens] = ['housing', 'emitter', 'lens'].map(part => named(group, `${lamp}_${part}`)[0]);
    assert.ok(housing && emitter && lens, `${lamp}: three separate meshes`);
    assert.equal(new Set([housing.material, emitter.material, lens.material]).size, 3);
    assert.ok(lens.material.transparent && lens.material.isMeshPhysicalMaterial && !lens.castShadow && emitter.castShadow && housing.castShadow);
    // The element sits behind the lens, in the housing: recessed, not painted on.
    const deep = mesh => Math.min(...points(mesh).map(p => Math.abs(p.z)));
    assert.ok(deep(housing) < deep(emitter) && deep(emitter) < deep(lens), `${lamp}: lens over element over housing`);
  }
  const [head, tail] = ['head_lamp_emitter', 'tail_lamp_emitter'].map(name => named(group, name)[0].material);
  assert.equal(group.userData.vehicle.lights, 'off');
  assert.equal(head.emissiveIntensity + tail.emissiveIntensity, 0);
  let before = state();
  for (const [lights, check] of [['on', () => head.emissiveIntensity > 2 && tail.emissiveIntensity > 1.5], ['brake', () => tail.emissiveIntensity > 2.5 * 2 && head.emissiveIntensity > 2], ['off', () => head.emissiveIntensity === 0 && tail.emissiveIntensity === 0]]) {
    assert.equal(setLights(group, lights), lights);
    const after = state(), changed = [...after.keys()].filter(material => after.get(material) !== before.get(material));
    assert.ok(check(), `lights ${lights}: head ${head.emissiveIntensity}, tail ${tail.emissiveIntensity}`);
    assert.ok(changed.length && changed.every(material => material === head || material === tail), `lights ${lights} changed ${changed.map(material => material.name)}`);
    assert.equal(group.userData.vehicle.lights, lights);
    before = after;
  }
  assert.throws(() => setLights(group, 'strobe'), /lights must be 'off', 'on' or 'brake'/);
  assert.throws(() => setLights(new THREE.Group(), 'on'), /Not a vehicle/);
  // No light is made unless asked for: a street may hold dozens of cars.
  let lights = 0;
  group.traverse(node => { if (node.isLight) lights++; });
  assert.equal(lights, 0);
  const lit = vehicle({ kind: 'sedan', beams: true, lights: 'on' }), beams = [];
  lit.traverse(node => { if (node.isSpotLight) beams.push(node); });
  assert.equal(beams.length, 2);
  for (const beam of beams) assert.ok(beam.intensity > 0 && beam.target.position.y < beam.position.y && beam.target.position.z > beam.position.z + 5 && beam.target.parent === lit, 'a beam is aimed forward and down');
  setLights(lit, 'off');
  for (const beam of beams) assert.ok(beam.intensity === 0 && !beam.visible);
  // Every tier keeps the lamps that say which way the car faces, and they sit at the right ends.
  for (const kind of VEHICLE_KINDS) for (const detail of TIERS) {
    const made = vehicle({ kind, detail, lights: 'on' }), front = named(made, 'head_lamp_emitter')[0], back = named(made, 'tail_lamp_emitter')[0];
    assert.ok(front && back && front.material.emissiveIntensity > 2 && back.material.emissiveIntensity > 1.5, `${kind} ${detail}: lamps lit`);
    assert.ok(new THREE.Box3().setFromObject(front).min.z > made.userData.vehicle.length * .3 && new THREE.Box3().setFromObject(back).max.z < -made.userData.vehicle.length * .3, `${kind} ${detail}: head lamps at the nose, tail lamps at the tail`);
  }
});

test('steering turns only the front pivots, and rolling turns every wheel by distance over radius while the calipers stay where they are', () => {
  for (const kind of ['coupe', 'truck']) {
    const group = vehicle({ kind }), { wheels } = group.userData.vehicle, turn = name => group.getObjectByName(name).rotation;
    for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) assert.ok(group.getObjectByName(name) && wheels.some(wheel => wheel.name === name), `${kind}: ${name} is a pivot`);
    for (const side of ['l', 'r']) assert.equal(group.getObjectByName(`wheel_f${side}`).parent.name, `steer_f${side}`);
    assert.equal(steer(group, .3), .3);
    assert.deepEqual([turn('steer_fl').y, turn('steer_fr').y], [.3, .3]);
    for (const name of ['wheel_rl', 'wheel_rr']) { const hub = group.getObjectByName(name).parent; assert.ok(hub.rotation.x === 0 && hub.rotation.y === 0 && hub.rotation.z === 0 && hub.parent === group, `${kind}: the rear wheels do not steer`); }
    assert.equal(steer(group, -4), -STEER_LOCK, 'steering stops at the lock the arches clear');
    assert.equal(group.userData.vehicle.steer, -STEER_LOCK);
    assert.throws(() => steer(group, NaN), /finite/);
    const calipers = named(group, 'caliper'), held = calipers.map(mesh => mesh.getWorldQuaternion(new THREE.Quaternion()));
    assert.equal(calipers.length, 4);
    spin(group, 1.5); spin(group, .5);
    for (const wheel of wheels) {
      const pivot = group.getObjectByName(wheel.name);
      assert.ok(Math.abs(pivot.rotation.x - 2 / wheel.radius) < 1e-12 && pivot.rotation.y === 0, `${kind}: ${wheel.name} turned ${pivot.rotation.x} for 2 m on a radius of ${wheel.radius}`);
      assert.ok(named(pivot, 'tyre').length && named(pivot, 'rim').length && named(pivot, 'brake_disc').length && !named(pivot, 'caliper').length, `${kind}: tyre, rim and disc turn together; the caliper does not`);
    }
    group.updateMatrixWorld(true);
    calipers.forEach((mesh, i) => assert.ok(mesh.getWorldQuaternion(new THREE.Quaternion()).angleTo(held[i]) < 1e-9));
    assert.throws(() => spin(group, Infinity), /finite/);
  }
  assert.equal(vehicle({ kind: 'van', steer: .2 }).getObjectByName('steer_fl').rotation.y, .2);
});

test('the three detail tiers are the same vehicle: length, height and wheels hold within a couple of centimetres while the triangles fall to a budget', () => {
  const budget = { near: 60000, mid: 15000, far: 3000 };
  for (const kind of VEHICLE_KINDS) for (const seed of [1, 2, 3, 4, 5]) {
    const [near, mid, far] = TIERS.map(detail => vehicle({ kind, detail, seed })), size = group => box(group, mesh => !/mirror/.test(mesh.name)).getSize(new THREE.Vector3());
    for (const [group, detail] of [[near, 'near'], [mid, 'mid'], [far, 'far']]) {
      const counted = meshes(group).reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
      assert.equal(group.userData.vehicle.triangles, counted);
      assert.ok(counted <= budget[detail], `${kind} ${detail} seed ${seed}: ${counted} triangles`);
      assert.equal(group.userData.vehicle.detail, detail);
    }
    assert.ok(near.userData.vehicle.triangles > mid.userData.vehicle.triangles * 2 && mid.userData.vehicle.triangles > far.userData.vehicle.triangles * 3, `${kind}: each tier is a real saving`);
    for (const other of [mid, far]) {
      const a = size(near), b = size(other);
      assert.ok(Math.abs(a.z - b.z) < .02 && Math.abs(a.y - b.y) < .02 && Math.abs(a.x - b.x) < .02, `${kind}: ${a.toArray()} against ${b.toArray()}`);
      assert.deepEqual(other.userData.vehicle.wheels, near.userData.vehicle.wheels);
      // The roofline and the wheel openings are the silhouette: the same from a distance as up close.
      const design = vehicleDesign(kind), front = design.axles[design.axles.length - 1];
      const { rearBase, rearTop, screenTop, screenBase } = design.cabin, tail = design.stations[0][0], nose = -tail;
      const along = [.25, .5, .75].map(share => rearTop + (screenTop - rearTop) * share).concat(nose - screenBase > .4 ? [(nose + screenBase) / 2] : [], rearBase - tail > .4 ? [(tail + rearBase) / 2] : []);
      for (const z of along) assert.ok(Math.abs(drop(near, 0, z) - drop(other, 0, z)) < .02, `${kind}: roofline at ${z}: ${drop(near, 0, z)} against ${drop(other, 0, z)}`);
      const skin = group => meshes(group).filter(mesh => ['body', 'bumpers', 'shut_lines'].includes(mesh.name));
      const beside = vehicleSection(design, front.z + front.opening + .08), waist = beside.sill + (beside.shoulder - beside.sill) * .45;
      const side = group => new THREE.Raycaster(new THREE.Vector3(9, waist, front.z + front.opening + .08), new THREE.Vector3(-1, 0, 0)).intersectObjects(skin(group), false)[0]?.point.x;
      const arch = group => new THREE.Raycaster(new THREE.Vector3(9, front.radius * 1.5, front.z), new THREE.Vector3(-1, 0, 0)).intersectObjects(skin(group), false)[0]?.point.x ?? 0;
      assert.ok(Math.abs(side(near) - side(other)) < .02 && Math.abs(side(near) - beside.halfWidth) < .02, `${kind}: the wing beside the arch is ${side(near)} and ${side(other)} from the centre line for a half-width of ${beside.halfWidth}`);
      assert.ok(arch(other) < front.halfTrack && arch(near) < front.halfTrack, `${kind}: the arch is open over the wheel at every tier`);
    }
  }
});

test('the same seed builds the same vehicle; another seed changes the plate, wheels or shade and never the proportions', () => {
  const print = group => JSON.stringify(meshes(group).map(mesh => [mesh.name, mesh.parent.name, mesh.geometry.index.count, Array.from(mesh.geometry.attributes.position.array.slice(0, 300)), [].concat(mesh.material).map(material => [material.name, material.color.getHex()])]));
  for (const kind of VEHICLE_KINDS) {
    const first = vehicle({ kind, seed: 7 }), again = vehicle({ kind, seed: 7 });
    assert.equal(print(first), print(again), `${kind}: seed 7 twice`);
    assert.deepEqual(first.userData.vehicle, again.userData.vehicle);
    const looks = new Set();
    for (const seed of [7, 8, 9, 10, 11, 12]) {
      const other = vehicle({ kind, seed }), { triangles, seed: used, ...measured } = other.userData.vehicle, { triangles: t, seed: s, ...expected } = first.userData.vehicle;
      assert.deepEqual(measured, expected, `${kind}: seed ${seed} keeps every measurement`);
      assert.equal(named(other, 'body')[0].geometry, named(first, 'body')[0].geometry, `${kind}: the body is the same shape whatever the seed`);
      looks.add(print(other));
    }
    assert.ok(looks.size >= 5, `${kind}: seeds give different vehicles (${looks.size} of 6)`);
  }
  const red = vehicle({ kind: 'sedan', paint: '#a01020', trim: 0x333333, seed: 3 }), paint = named(red, 'body')[0].material;
  assert.ok(paint.color.r > paint.color.b * 3 && paint.isMeshPhysicalMaterial && paint.clearcoat === 1 && paint.clearcoatRoughness <= .1, 'the paint asked for, under a clear coat');
  assert.equal(named(red, 'bumpers')[0].material.color.getHex(), 0x333333);
  assert.ok(named(vehicle('taxi'), 'body')[0].material.color.r > .7 && named(vehicle('taxi'), 'body')[0].material.color.b < .3, 'a taxi comes yellow unless told otherwise');
});

test('a bad measurement is refused with a message that names it, and an unknown word still builds a vehicle', () => {
  const sedan = vehicleDesign('sedan'), rows = sedan.stations.map(row => [...row]), with_ = (i, column, value) => rows.map((row, at) => at === i ? row.map((old, c) => c === column ? value : old) : row);
  for (const [options, message] of [
    [{ length: 0 }, /length must be a positive number of metres/], [{ length: -3 }, /length/], [{ length: NaN }, /length/], [{ length: 'long' }, /length/], [{ length: Infinity }, /length/],
    [{ seed: NaN }, /seed must be a finite number/], [{ steer: 'left' }, /steer must be a finite angle/], [{ detail: 'ultra' }, /detail must be one of 'near', 'mid', 'far'/], [{ lights: 'strobe' }, /lights must be one of 'off', 'on', 'brake'/],
    [{ paint: {} }, /paint must be a colour/], [{ trim: -1 }, /trim must be a colour/],
    [{ stations: 'wide' }, /stations must be a table of rows/], [{ stations: [rows[0]] }, /at least two stations/], [{ stations: with_(3, 1, NaN) }, /station 4 needs finite numbers for z, halfWidth, deck, shoulder, sill/],
    [{ stations: with_(3, 1, -1) }, /station 4: the half-width must be positive/], [{ stations: with_(3, 4, 2) }, /station 4: .*above the sill/], [{ stations: [...rows].reverse() }, /list stations from the tail to the nose/],
    // Axles and a cabin given on their own are measured as the kind's table is: in metres from the tail.
    [{ axles: [[1, .3, .2, .7]] }, /at least two axles/], [{ axles: [[1, .3, .2, .7], [99, .3, .2, .7]] }, /axle 2 needs .* between the tail and the nose/], [{ axles: [[1, .3, .2, .7], [3.8, 0, .2, .7]] }, /axle 2 needs a positive tyre radius/],
    [{ axles: [[1, .3, .2, 1.4], [3.8, .3, .2, .7]] }, /axle 1: the tyres stand outside the body/], [{ cabin: [.9, .5, 3.3, 2.5, 1.5, .9, .09] }, /roof must be above the belt/], [{ cabin: [.9, 1.4, 1, 2.5, 1.5, .9, .09] }, /from the tail, the rear glass meets the body/],
    [{ cabin: 5 }, /cabin must be/],
  ]) assert.throws(() => vehicle({ kind: 'sedan', ...options }), error => error.constructor === Error && message.test(error.message), `${JSON.stringify(options).slice(0, 60)} should be refused: ${message}`);
  assert.throws(() => vehicle(7), /options must be an object, or the kind as a word/);
  for (const word of ['spaceship', '', null, undefined, 42, {}, 'Táxi!!', 'a very long thing with wheels']) assert.ok(vehicle({ kind: word, detail: 'far' }).userData.vehicle.kind, `${word} builds something`);
  for (const [word, kind] of [['taxi', 'sedan'], ['car', 'sedan'], ['police car', 'sedan'], ['pickup truck', 'pickup'], ['city bus', 'bus'], ['school bus', 'bus'], ['lorry', 'truck'], ['delivery van', 'van'], ['racing car', 'coupe'], ['sports car', 'coupe'],
    ['SUV', 'suv'], ['jeep', 'suv'], ['hatchbak', 'hatchback'], ['sedane', 'sedan'], ['Truck', 'truck'], ['minibus', 'van'], ['fire truck', 'truck'], ['spaceship', 'sedan']]) assert.equal(vehicleKind(word), kind, word);
  assert.equal(vehicle('lorry').userData.vehicle.kind, 'truck', 'a word alone is enough');
  // Options a recipe carries for other helpers are no reason to fail.
  assert.ok(vehicle({ kind: 'van', detail: 'far', material: new THREE.MeshStandardMaterial(), radius: 3 }).userData.vehicle);
});

test('a length asked for is the length built, and a table of the caller\'s own is followed to the centimetre', () => {
  for (const [kind, length] of [['sedan', 5.1], ['sedan', 4.2], ['bus', 9], ['hatchback', 1], ['coupe', 40]]) {
    const group = vehicle({ kind, length, detail: 'mid' }), size = box(group, mesh => !/mirror/.test(mesh.name)).getSize(new THREE.Vector3()), usual = vehicle({ kind, detail: 'mid' }).userData.vehicle;
    assert.ok(Math.abs(size.z - length) < length * .006 && group.userData.vehicle.length === length, `${kind} at ${length} m is ${size.z} m`);
    for (const tyre of named(group, 'tyre')) assert.ok(Math.abs(new THREE.Box3().setFromObject(tyre).min.y) < 1e-4 * Math.max(1, length / usual.length));
    // A little longer is the same car stretched; much longer is the same car larger.
    const taller = group.userData.vehicle.height / usual.height, longer = length / usual.length;
    assert.ok(longer > .85 && longer < 1.2 ? Math.abs(taller - 1) < 1e-9 : Math.abs(taller - longer / (longer > 1 ? 1.2 : .85)) < 1e-9, `${kind} at ${length} m stands ${taller} times as tall`);
    assert.equal(vehicleDesign({ kind, length }).length, length);
  }
  // Plain rows, as a recipe would carry them: a short open-backed runabout nobody has a word for.
  const stations = [[0, .6, .7, .68, .3], [.1, .7, .72, .7, .26], [1.3, .72, .74, .72, .22], [2.5, .72, .72, .7, .22], [3.05, .68, .62, .58, .24], [3.2, .55, .55, .52, .28]], axles = [[.55, .28, .18, .6], [2.6, .28, .18, .6]], cabin = [.72, 1.32, 2.45, 1.95, 1.05, .8, .08];
  const group = vehicle({ kind: 'city car', stations, axles, cabin }), { length, height, wheelbase, track, wheels, width } = group.userData.vehicle;
  assert.ok(Math.abs(length - 3.2) < 1e-9 && Math.abs(height - 1.32) < 1e-9 && Math.abs(wheelbase - 2.05) < 1e-9 && Math.abs(track - 1.2) < 1e-9 && Math.abs(width - 1.44) < 1e-9);
  assert.ok(Math.abs(wheels[0].z - (2.6 - 1.6)) < 1e-9 && wheels[0].steers && wheels[0].name === 'wheel_fl' && Math.abs(wheels[3].z - (.55 - 1.6)) < 1e-9 && wheels[3].name === 'wheel_rr' && !wheels[3].steers);
  const size = box(group, mesh => !/mirror/.test(mesh.name)).getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.z - 3.2) < .02 && Math.abs(size.y - 1.32) < .01 && Math.abs(size.x - 1.44) < .02, `built ${size.toArray()}`);
  assert.ok(Math.abs(drop(group, 0, 1.5 - 1.6) - 1.32) < .03, 'the roof is where the cabin says');
  assert.deepEqual(inspectScene(group).errors, []);
  const named_ = vehicle({ kind: 'city car', stations: stations.map(([z, halfWidth, deck, shoulder, sill]) => ({ z, halfWidth, deck, shoulder, sill })), axles: axles.map(([z, radius, width, halfTrack]) => ({ z, radius, width, halfTrack })),
    cabin: { belt: .72, roof: 1.32, screenBase: 2.45, screenTop: 1.95, rearTop: 1.05, rearBase: .8, pillar: .08 } });
  assert.equal(named_.userData.vehicle.triangles, group.userData.vehicle.triangles, 'measurements by name build the same vehicle as rows');
  // Stations alone are enough: the kind lends its cabin and axles, carried onto the new body.
  assert.ok(vehicle({ kind: 'van', stations: vehicleDesign('van').stations.map(([z, w, deck, shoulder, sill]) => [z * 1.1, w, deck + .2, shoulder + .2, sill]) }).userData.vehicle.height > 2.45);
});

test('the nose points along +Z, the way the game runtime drives an actor it has not turned, and the parts carry plain names', () => {
  assert.equal(VEHICLE_FORWARD, '+z');
  for (const kind of VEHICLE_KINDS) {
    const group = vehicle({ kind }), data = group.userData.vehicle, design = vehicleDesign(kind);
    assert.ok(data.forward === '+z' && data.up === '+y' && data.left === '+x');
    assert.ok(data.wheels.filter(wheel => wheel.steers).every(wheel => wheel.z > 0) && data.wheels.filter(wheel => !wheel.steers).every(wheel => wheel.z < 0), `${kind}: the steered wheels lead`);
    assert.ok(design.cabin.screenBase > design.cabin.rearBase, `${kind}: the windscreen is ahead of the rear glass`);
    assert.ok(new THREE.Box3().setFromObject(named(group, 'windscreen')[0]).getCenter(new THREE.Vector3()).z > new THREE.Box3().setFromObject(named(group, 'rear_glass')[0]).getCenter(new THREE.Vector3()).z);
    assert.ok(group.getObjectByName('wheel_fl').getWorldPosition(new THREE.Vector3()).x > 0, `${kind}: left is +X`);
    // The body is centred on its own length and width, standing on the origin.
    const size = box(group, mesh => mesh.name === 'body');
    assert.ok(Math.abs(size.min.z + size.max.z) < .03 && Math.abs(size.min.x + size.max.x) < 1e-3);
    const names = new Set();
    group.traverse(node => names.add(node.name));
    for (const name of names) assert.match(name, /^[a-z]+(_[a-z0-9]+)*$/, `${kind}: ${name} is not a plain lower_snake name`);
    for (const name of ['body', 'windscreen', 'side_glass', 'rear_glass', 'tyre', 'rim', 'brake_disc', 'caliper', 'head_lamp_lens', 'tail_lamp_lens', 'bumpers', 'wheelhouse', 'floor_pan', 'shut_lines', 'interior', 'door_mirrors', 'number_plates', 'exhaust', 'wipers'])
      assert.ok(names.has(name), `${kind}: has a ${name}`);
    assert.equal(names.has('door_handles'), !['truck', 'bus'].includes(kind));
    assert.equal(group.userData.asAuthored, true, 'scene upgrades leave a finished vehicle alone');
  }
});

test('solid parts cast and take shadows, glass and lenses do not, and every surface is a stock material a plain exporter understands', () => {
  for (const kind of VEHICLE_KINDS) for (const detail of TIERS) {
    const group = vehicle({ kind, detail });
    for (const mesh of meshes(group)) {
      const clear = ['windscreen', 'side_glass', 'rear_glass', 'head_lamp_lens', 'tail_lamp_lens'].includes(mesh.name);
      assert.ok(mesh.castShadow === !clear && mesh.receiveShadow === !clear, `${kind} ${detail}: ${mesh.name} shadow`);
      for (const material of [].concat(mesh.material)) {
        assert.ok(material.isMeshStandardMaterial && !material.isShaderMaterial && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile, `${kind} ${detail}: ${mesh.name} uses a stock material`);
        assert.equal(material.side, THREE.FrontSide, `${mesh.name} is closed geometry, not a two-sided sheet`);
      }
    }
    const all = materials(group);
    assert.ok(all.length <= 18, `${kind} ${detail}: ${all.length} materials for the whole vehicle`);
    assert.ok(all.find(material => material.name === 'vehicle_paint').clearcoat === 1 && all.find(material => material.name === 'vehicle_glass').isMeshPhysicalMaterial);
  }
  // Up close the glass is seen through, onto seats and a wheel to steer by; far off it is dark and closed.
  assert.ok(named(vehicle('sedan'), 'windscreen')[0].material.transparent && named(vehicle('sedan'), 'seats').length === 1);
  assert.equal(meshes(vehicle({ kind: 'sedan', detail: 'far' })).some(mesh => [].concat(mesh.material).some(material => material.transparent)), false);
});

test('wheel arches are cut round the tyres and closed behind, so nothing shows through a wing', () => {
  for (const kind of VEHICLE_KINDS) {
    const group = vehicle({ kind }), design = vehicleDesign(kind), shell = meshes(group).filter(mesh => ['body', 'bumpers', 'wheelhouse', 'floor_pan', 'shut_lines'].includes(mesh.name));
    for (const axle of design.axles) {
      const from = (y, z) => new THREE.Raycaster(new THREE.Vector3(9, y, z), new THREE.Vector3(-1, 0, 0)).intersectObjects(shell, false)[0];
      if (vehicleSection(design, axle.z).sill > axle.radius * 2) continue;
      // Looking square at the wheel: above the tyre, inside the opening, the first thing met is the dark wheelhouse and not the far side or the sky.
      const inside = from(axle.radius + axle.opening - .03, axle.z), wing = from(axle.radius + axle.opening + .04, axle.z);
      assert.ok(inside && inside.object.name === 'wheelhouse' && inside.point.x < axle.halfTrack, `${kind}: the arch at ${axle.z} is closed by a wheelhouse`);
      assert.ok(wing && wing.object.name !== 'wheelhouse' && wing.point.x > inside.point.x + .05, `${kind}: above the opening the wing is whole`);
      // The lip of the arch keeps the wing's own facing: it does not turn in towards the cut.
      const normal = wing.face.normal;
      assert.ok(normal.x > .7, `${kind}: the wing above the arch faces outwards (${normal.toArray()})`);
    }
  }
});

test('the dashboard and seats stay inside the cabin, so no upholstery shows on the bonnet or in the arch above a tyre', () => {
  for (const kind of VEHICLE_KINDS) {
    const group = vehicle({ kind, detail: 'mid' }), design = vehicleDesign(kind);
    const shell = meshes(group).filter(mesh => ['body', 'wheelhouse', 'floor_pan', 'windscreen', 'side_glass', 'rear_glass', 'window_seals'].includes(mesh.name));
    const corners = [...new Map(named(group, 'seats').flatMap(points).map(point => [point.toArray().map(n => n.toFixed(3)).join(), point])).values()];
    assert.ok(corners.length > 16, `${kind}: the cabin is furnished`);
    for (const point of corners) {
      const where = point.toArray().map(n => n.toFixed(3));
      // Seen from straight above, the roof, the glass or the bonnet comes before any corner of the furniture.
      const over = new THREE.Raycaster(new THREE.Vector3(point.x, 20, point.z), new THREE.Vector3(0, -1, 0)).intersectObjects(shell, false)[0];
      assert.ok(over && over.point.y >= point.y - 1e-4, `${kind}: furniture at ${where} stands proud of the ${over?.object.name ?? 'body, which is missing above it'}`);
      // Seen from the middle of a wheel, the wheelhouse comes before it.
      for (const axle of design.axles) {
        if (Math.hypot(point.z - axle.z, point.y - axle.radius) > axle.opening + .15) continue;
        const hub = new THREE.Vector3(Math.sign(point.x || 1) * axle.halfTrack, axle.radius, axle.z), way = point.clone().sub(hub), reach = way.length();
        assert.ok(new THREE.Raycaster(hub, way.normalize(), 0, reach).intersectObjects(shell, false).length, `${kind}: furniture at ${where} is inside the wheel arch at ${axle.z.toFixed(2)}`);
      }
    }
  }
});

test('a brief that speaks of cars is handed the vehicle builder first, in every mode, and a brief that does not is spared it', () => {
  for (const brief of ['A yellow taxi', 'Two cars parked outside a diner', 'A delivery van', 'A dump truck', 'A city bus at a stop', 'Rush hour traffic', 'A parking lot at night', 'A rainy street', 'A racing game', 'An SUV', 'a police car chase'])
    for (const mode of ['object', 'level', 'game']) {
      const offered = selectConstructionHelpers(brief, mode).map(entry => entry.id);
      assert.ok(offered.includes('vehicle'), `${brief} (${mode}) is offered ${offered}`);
      assert.match(constructionHelperContext(brief, mode), /H\.vehicle\(\{kind:'sedan'/);
    }
  assert.equal(selectConstructionHelpers('A yellow taxi')[0].id, 'vehicle', 'the builder comes before the parts a model would stack by hand');
  for (const brief of ['A scarf on a hook', 'A business card', 'An advanced robot', 'A caravan of camels crossing dunes', 'A carved wooden chair', 'A busy beehive'])
    assert.equal(selectConstructionHelpers(brief).some(entry => entry.id === 'vehicle'), false, brief);
  // The line a model reads says what it needs to place one: units, where it stands, which way it faces, and how to drive it.
  const line = constructionHelperContext('A taxi').split('\n').find(text => text.startsWith('H.vehicle('));
  for (const said of [/'bus'/, /'taxi'/, /lights:'off'\|'on'\|'brake'/, /detail:'near'\|'mid'\|'far'/, /[Mm]etres/, /y=0/, /nose \+Z/, /wheel_fl/, /H\.vehicle\.steer/, /\.spin\(/, /\.setLights\(/]) assert.match(line, said);
  assert.ok(line.length < 620, `the line costs ${line.length} characters of every prompt that mentions a car`);
});

test('a recipe of plain data can ask for a vehicle, and it still steers, rolls and lights after the assembly renames its parts', () => {
  assert.equal(constructionHelpers.vehicle, vehicle);
  assert.ok(vehicle.steer === steer && vehicle.spin === spin && vehicle.setLights === setLights, 'generated code reaches the controls through the builder it is handed');
  const root = assemble({ parts: [
    { id: 'taxi', helper: 'vehicle', options: { kind: 'taxi', detail: 'mid', lights: 'on', seed: 4, steer: .2 }, position: [2, 0, 0], rotation: [0, 1, 0] },
    { id: 'bus', helper: 'vehicle', options: { kind: 'bus', detail: 'far', length: 10, paint: '#205080' } },
    { id: 'kart', helper: 'vehicle', options: { stations: [[0, .5, .5, .48, .2], [.2, .6, .52, .5, .16], [1.6, .6, .5, .48, .16], [2.2, .45, .4, .38, .2]], axles: [[.4, .2, .14, .5], [1.8, .2, .14, .5]], cabin: [.5, 1, 1.5, 1.2, .8, .6, .06], detail: 'mid' } },
  ] });
  assert.deepEqual(inspectScene(root).errors, []);
  const taxi = root.getObjectByName('taxi').children[0], bus = root.getObjectByName('bus').children[0], kart = root.getObjectByName('kart').children[0];
  assert.ok(taxi.userData.vehicle.kind === 'sedan' && bus.userData.vehicle.kind === 'bus' && bus.userData.vehicle.length === 10 && Math.abs(kart.userData.vehicle.length - 2.2) < 1e-9);
  assert.equal(root.getObjectByName('wheel_fl'), undefined, 'the assembly has renamed every part');
  const fronts = [], wheels = [];
  taxi.traverse(node => { if (/:steer_f[lr]:/.test(node.name)) fronts.push(node); if (/:wheel_[fr][lr]:/.test(node.name)) wheels.push(node); });
  assert.ok(fronts.length === 2 && wheels.length === 4 && fronts.every(node => node.rotation.y === .2));
  assert.equal(vehicle.steer(taxi, -.4), -.4);
  assert.ok(fronts.every(node => node.rotation.y === -.4));
  vehicle.spin(taxi, 1);
  assert.ok(wheels.every(node => Math.abs(node.rotation.x - 1 / taxi.userData.vehicle.wheels[0].radius) < 1e-12));
  const lamp = meshes(taxi).find(mesh => /:tail_lamp_emitter:/.test(mesh.name)).material, lit = lamp.emissiveIntensity;
  assert.equal(vehicle.setLights(taxi, 'brake'), 'brake');
  assert.ok(lit > 1 && lamp.emissiveIntensity > lit * 2);
  assert.throws(() => assemble({ parts: [{ id: 'car', helper: 'vehicle', options: { kind: 'sedan', onBuild: 'alert(1)' } }] }), /unknown option onBuild/);
  assert.throws(() => assemble({ parts: [{ id: 'car', helper: 'vehicle', options: { kind: 'sedan', length: -2 } }] }), /length must be a positive number of metres/);
});
