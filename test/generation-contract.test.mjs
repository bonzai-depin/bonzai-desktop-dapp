import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { buildScenePrompt, buildSceneRevision, buildSceneRepair, selectThreeReferences, applySceneEdits, sceneContract, subjectTechniqueGuide } from '../src/components/gen3d/generationContract.js';
const files = Object.fromEntries(readdirSync('src/skills/threejs').filter(n => n.startsWith('threejs-')).map(n => [`${n}/CHEATSHEET.md`, readFileSync(`src/skills/threejs/${n}/CHEATSHEET.md`, 'utf8')]));
test('construction retains user intent when the planner omits a constraint', () => {
  const prompt = buildScenePrompt({ brief: 'A limestone fountain, no gold and exactly two tiers.', plan: 'Three tiers with gold.', references: selectThreeReferences('fountain water stone', files) });
  assert.match(prompt, /no gold and exactly two tiers/);
  assert.match(prompt, /Preserve the original brief/);
  assert.match(prompt, /FLUID.jet|jet\(/);
  assert.doesNotMatch(prompt, /Arcane Orrery|AT MINIMUM|EVERY subsystem/);
});
test('references expose geometry and relevant techniques without unbounded context', () => {
  const water = selectThreeReferences('fountain water stone', files);
  assert.match(water, /LatheGeometry/);
  assert.match(water, /InstancedMesh/);
  assert.ok(water.length < 14500);
  const furniture = selectThreeReferences('wooden chair', files);
  assert.doesNotMatch(furniture, /EffectComposer|requestAnimationFrame/);
});
test('refinement keeps animation and treats small changes as small changes', () => {
  const prompt = buildSceneRevision({ code: 'addUpdateCallback(tick);', instruction: 'Make the rim 5% thinner' });
  assert.match(prompt, /Preserve unaffected geometry, materials, animation and gameplay/);
  assert.match(prompt, /5% thinner/);
  assert.doesNotMatch(prompt, /NO ANIMATION|at least 50%|at least 2-3/);
});

test('bounded repairs preserve unaffected construction and reject ambiguous edits', () => {
  const code = 'const stone = makeStone();\nscene.addUpdateCallback(tick);';
  assert.equal(applySceneEdits(code, JSON.stringify({ edits: [{ old: 'scene.addUpdateCallback(tick);', new: 'addUpdateCallback(tick);' }] })), 'const stone = makeStone();\naddUpdateCallback(tick);');
  assert.throws(() => applySceneEdits('x(); x();', '{"edits":[{"old":"x();","new":"y();"}]}'), /ambiguous/);
  assert.throws(() => applySceneEdits(code, '{"edits":[{"old":"missing","new":"x"}]}'), /missing/);
});

test('subject-specific techniques do not steer unrelated assets toward fountains', () => {
  for (const brief of ['A wooden chair', 'A mechanical vehicle', 'An organic dragon', 'A stone castle interior', 'An abstract sculpture']) {
    const prompt = buildScenePrompt({brief});
    assert.doesNotMatch(prompt, /tieredFountain|fountainBasin/);
    assert.match(prompt, /appropriate to the request/);
  }
  assert.match(buildScenePrompt({brief:'An organic dragon'}), /coherent anatomy/);
  assert.match(buildScenePrompt({brief:'A mechanical vehicle'}), /aligned axles/);
  assert.match(buildScenePrompt({brief:'A stone castle interior'}), /navigable space/);
  assert.match(buildScenePrompt({brief:'An upholstered chair'}), /upholstery volume/);
});

test('production construction tools and surface scale survive level generation, revision and repair', () => {
  for (const prompt of [buildScenePrompt({mode:'level',brief:'A stone courtyard'}),
    buildSceneRevision({mode:'level',code:'root.add(terrain);',instruction:'Improve the walls'}),
    buildSceneRepair({mode:'level',code:'bad()',error:'Missing wall'})]) {
    assert.match(prompt,/MAT.surface/); assert.match(prompt,/H.bevelBox/);
    assert.match(prompt,/foreground, midground and background/);
    assert.match(prompt,/z-fighting/); assert.match(prompt,/matched color.*roughness/);
  }
});
test('construction patterns teach real openings and hollow profiles without substituting a scene',()=>{
 const architecture=buildScenePrompt({brief:'a station courtyard with arches',mode:'level'});
 const vessel=buildScenePrompt({brief:'a hollow ceramic vase'});
 const machine=buildScenePrompt({brief:'an industrial radio'});
 assert.match(architecture,/REAL OPENING \/ ARCH PATTERN/);assert.match(architecture,/holes:\[aperture\]/);
 assert.match(vessel,/HOLLOW PROFILE PATTERN/);assert.doesNotMatch(vessel,/REAL OPENING \/ ARCH PATTERN/);
 assert.match(machine,/MANUFACTURED PANEL/);assert.doesNotMatch(machine,/HOLLOW PROFILE PATTERN/);
});
test('generation, refinement and repair receive the same bounded construction API',()=>{
 for(const prompt of [buildScenePrompt({brief:'Emergency lantern with glass panes and LED'}),buildSceneRevision({instruction:'Repair the lantern glass',code:'const lamp = 1;'}),buildSceneRepair({brief:'Emergency lantern',code:'const lamp = 1;',error:'blocked light'})]){
  assert.match(prompt,/H\.assemble/);assert.match(prompt,/H\.lightSource/);assert.match(prompt,/H\.fittedWindow/);
 }
 const prompt=buildScenePrompt({brief:'A forest castle bridge',mode:'level'});assert.match(prompt,/H\.terrainPatch/);assert.match(prompt,/H\.seatedProp/);
});

test('French briefs receive the same functional construction guidance',()=>{
 assert.match(buildScenePrompt({brief:'Une chaise en chêne'}),/support structure, upholstery volume/);
 assert.match(buildScenePrompt({brief:'Une fontaine en pierre'}),/FLUID.jet/);
 assert.match(buildScenePrompt({brief:'Un atelier de maintenance',mode:'level'}),/navigable space/);
 const lantern=buildScenePrompt({brief:'Une lanterne avec six vitres'});
 assert.match(lantern,/FITTED POLYGONAL GLAZING/);assert.match(lantern,/H.framedPanels/);
 assert.doesNotMatch(buildScenePrompt({brief:'A walnut chair'}),/FITTED POLYGONAL GLAZING/);
});
test('runtime repairs retain physical construction rules with bounded prefill',()=>{
 const prompt=buildSceneRepair({brief:'Emergency lantern',code:'const body = H.latheProfile(points);',error:'Lathe radii cannot be negative'});
 assert.match(prompt,/non-negative/);assert.match(prompt,/NOT XY polygon outlines/);
 assert.match(prompt,/THREE.Vector2/);assert.match(prompt,/Do not replace a failed detailed part/);
 assert.ok(prompt.length<8500,'a local repair must not repeat the full generation guide');
 assert.match(buildSceneRepair({mode:'game',code:'game.start()',error:'missing player'}),/required objectives.*start.*restart/);
});

test('a game is told how to ask for an enemy that can be read and dodged, in few words', () => {
  // Without it a model hand-writes "touch the player, lose health": a hit nobody can see coming.
  const repair = buildSceneRepair({ mode: 'game', code: 'game.start()', error: 'missing player' }), rule = /GAME: Preserve[^\n]*/.exec(repair)[0];
  for (const prompt of [repair, buildScenePrompt({ brief: 'A crypt with skeleton guards', mode: 'game', detail: 'compact' }), buildScenePrompt({ brief: 'A crypt', mode: 'game', detail: 'minimal' }), buildSceneRevision({ code: 'game.start()', instruction: 'make the guards slower', mode: 'game', detail: 'minimal' })]) {
    assert.match(prompt, /behavior:\{speed,sight,fov,forget,leash,attacks:\[\{id,damage,range:\[min,max\],arc,windup,active,recover,cooldown,knockback,lunge\}\]\}/);
    assert.match(prompt, /metres, degrees and seconds/);
    assert.match(prompt, /never also hurt the player by touch/, 'the attack is the damage: a second, unannounced one would undo it');
    assert.match(prompt, /game\.lockOn\(actorId\|null\) and game\.shake\(metres,seconds\)/);
  }
  assert.ok(rule.length < 1600, `the whole game rule is ${rule.length} characters`);
  assert.ok(repair.length < 8500, `a game repair is ${repair.length} characters`);
  for (const mode of ['object', 'level']) assert.doesNotMatch(buildSceneRepair({ mode, code: 'bad()', error: 'x is not defined' }), /attacks:\[|lockOn/, `${mode}: nothing about fighting where nothing fights`);
});

test('a scene with rocks is told to ask the engine for boulders, and stone that was built is not', () => {
  // The island whose rocks came out as grey cubes: a model had nothing better to reach for.
  for (const brief of ['A small tropical island with a wooden dock', 'boulders on a hillside', 'A rocky canyon', 'Une plage avec des rochers', 'a mountain pass']) {
    const guide = subjectTechniqueGuide(brief);
    assert.match(guide, /H\.rocks\(placements, \{size, color\}\)/, brief);
    assert.match(guide, /Never stand a box, sphere or icosahedron in for a rock/, brief);
  }
  for (const brief of ['A stone bridge', 'A wooden chair', 'A rocket on its launch pad', 'A brass telescope']) assert.doesNotMatch(subjectTechniqueGuide(brief), /H\.rocks/, brief);
  // Levels and games carry it whatever the brief says, and a repair must not put the cubes back.
  for (const mode of ['level', 'game']) assert.match(sceneContract(mode), /- Rocks: root\.add\(H\.rocks\(/, mode);
  assert.doesNotMatch(sceneContract('object'), /- Rocks:/);
  for (const mode of ['object', 'level', 'game']) assert.match(buildSceneRepair({ mode, code: 'bad()', error: 'x is not defined' }), /H\.rocks\(\[\[x, groundY, z, size\]/, mode);
});

test('a scene with trees or open water is told to ask the engine for them, in every kind of generation', () => {
  // The island that came out as a blue square under green balls: neither word reached the water or the tree guidance.
  const island = subjectTechniqueGuide('A small tropical island with a wooden dock');
  assert.match(island, /oceanWater\(geometry/); assert.match(island, /H\.trees\(/);
  assert.match(island, /carries water that surrounds a level on to the horizon/);
  assert.match(island, /Never build a tree from a sphere, cone or icosahedron on a cylinder/);
  for (const brief of ['Une plage au bord de la mer', 'pirate cove', 'a pond in a park', 'A pine forest clearing', 'castle with a moat']) assert.match(subjectTechniqueGuide(brief), /oceanWater\(geometry|H\.trees/, brief);
  for (const brief of ['A wooden chair', 'A brass telescope', 'A spine-covered monster']) assert.doesNotMatch(subjectTechniqueGuide(brief), /H\.trees|oceanWater/, brief);
  // Levels and games carry the rule whatever the brief says: a model adds a tree or a pond to any outdoor scene unasked.
  for (const mode of ['level', 'game']) {
    const contract = sceneContract(mode);
    assert.match(contract, /H\.trees\('broadleaf' \| 'pine' \| 'palm'/, mode);
    assert.match(contract, /FLUID\.oceanWater/, mode);
    assert.match(contract, /MAT\.scanned/, mode);
    assert.match(contract, /drawn style/i, `${mode}: a low-poly brief is told how to keep its look`);
    assert.match(contract, /Only when the brief itself asks for a drawn style/, `${mode}: and that calling its own work low-poly keeps nothing back`);
    // Nobody asks for a square island: a model reaches for a box, and has to be told that land and water have outlines.
    assert.match(contract, /nothing natural is a perfect square or rectangle/i, mode);
    assert.match(contract, /only when the brief asks for a square one/i, `${mode}: a square that was asked for is still built`);
    assert.match(contract, /Water is level/, `${mode}: a tilted sheet is not a river`);
  }
  // An object does not pay for a paragraph about forests.
  assert.ok(sceneContract('level').length > sceneContract('object').length + 1500);
  assert.doesNotMatch(sceneContract('object'), /Open water \(sea, lake/);
  // A repair must not put the balls back.
  assert.match(buildSceneRepair({ mode: 'level', code: 'bad()', error: 'x is not defined' }), /H\.trees\(kind, placements/);
  assert.match(buildScenePrompt({ mode: 'level', brief: 'A small island' }), /H\.trees/);
});

test('the packaged recipes plant grown trees instead of teaching a ball on a stick', () => {
  const organic = readFileSync('src/skills/threejs/recipes/organic.md', 'utf8');
  assert.match(organic, /H\.trees\(kind/);
  assert.doesNotMatch(organic, /foliage[^\n]*(Icosahedron|SphereGeometry)|(Icosahedron|SphereGeometry)[^\n]*foliage/i);
});

test('a level or game is told to ask for its road vehicles, whatever its brief says, and a repair is told to keep them', () => {
  // A car stacked from boxes is the first thing that makes a street read as a sketch. The engine has a finished one;
  // the model has to know it does even when the brief never said "car" (a village still has a van parked in it).
  for (const mode of ['level', 'game']) {
    const prompt = buildScenePrompt({ mode, brief: 'A quiet village square at dusk' });
    assert.match(prompt, /Road vehicles: root\.add\(H\.vehicle\(\{kind:/, mode);
    assert.match(prompt, /nose along \+Z/, 'which way it faces is said, or every car is parked sideways');
  }
  assert.doesNotMatch(buildScenePrompt({ mode: 'object', brief: 'A wooden chair' }), /Road vehicles:/, 'a single object is not a street');
  // Asked for by name, the single object gets the helper and its measurements.
  assert.match(buildScenePrompt({ mode: 'object', brief: 'A red taxi' }), /H\.vehicle\(\{kind:'sedan'/);
  assert.match(buildSceneRepair({ brief: 'A street', code: "root.add(H.vehicle({kind:'van'}));", error: 'x is not defined' }), /H\.vehicle\(\{kind\}\) returns a finished road vehicle/);
});

