import { sourceForBuilder, compileLevelParts, assetBuilder, validateTransform, sceneSourceSeed } from './levelEditing.js';
export const GAME_PROJECT_VERSION = "1.0.0";
export const ASSET_KINDS = Object.freeze({
  OBJECT: "object",
  LEVEL: "level",
  GAME: "game",
});
export const PLACEMENT_ROLES = Object.freeze([
  "player",
  "enemy",
  "trap",
  "collectible",
  "buff",
  "debuff",
  "checkpoint",
  "platform",
  "goal",
  "prop",
]);
export const CLEAR_CONDITION_TYPES = Object.freeze([
  "collect",
  "defeat",
  "reach",
  "survive",
  "score",
  "custom",
]);
// The attacks an enemy placement can be given by name (`settings.attack`). A name keeps a placement's settings
// short where they are read, and the timing a player has to learn in one place. Damage is the placement's own.
export const ENEMY_ATTACKS = Object.freeze({
  strike: Object.freeze({ id: "strike", range: [0, 1.9], arc: 110, windup: 0.55, recover: 0.7, knockback: 0.6 }),
  pounce: Object.freeze({ id: "pounce", range: [0, 1.4], arc: 80, windup: 0.6, active: 0.2, recover: 0.8, lunge: 1.2 }),
});
const enemyAttack = (setting) =>
  setting === true ? ENEMY_ATTACKS.strike
    : typeof setting === "string" ? (Object.hasOwn(ENEMY_ATTACKS, setting) ? ENEMY_ATTACKS[setting] : null)
      : setting && typeof setting === "object" && !Array.isArray(setting) ? setting : null;

/**
 * How far an enemy placement reaches, for whoever lays out a level: `sight` is how far off it notices the player,
 * and each of `attacks` is { id, range: [min, max], arc } in metres and degrees, its lunge counted into its reach.
 * Null for anything that is no enemy, and for one that neither moves nor attacks: it only hurts what touches it.
 * These are the numbers the compiled game is given, so the editor's drawing and the game cannot disagree.
 */
export function placementReach(placement) {
  if (placement?.role !== "enemy") return null;
  const settings = placement.settings || {}, attack = enemyAttack(settings.attack);
  if (settings.behavior === "static" && !attack) return null;
  const length = (value, fallback) => (Number.isFinite(value) && value >= 0 ? value : fallback);
  const attacks = [];
  if (attack) {
    const range = Array.isArray(attack.range) ? attack.range : [0, attack.range], min = length(range[0], 0);
    attacks.push({
      id: String(attack.id ?? "attack-1"),
      range: [min, Math.max(min, length(range[1], 1.8)) + length(attack.lunge, 0)],
      arc: Math.min(360, Math.max(1, length(attack.arc, 120))),
    });
  }
  return { sight: Number(settings.range || 11), attacks };
}

const id = (prefix) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const vector = (value = {}) => ({
  x: Number(value.x || 0),
  y: Number(value.y || 0),
  z: Number(value.z || 0),
});

export function createGameProject({ title = "Untitled game", description = "" } = {}) {
  return {
    schema: "bonzai.game-project",
    version: GAME_PROJECT_VERSION,
    id: id("game"),
    title,
    description,
    objects: [],
    levels: [],
    levelOrder: [],
    gameplay: {
      premise: "",
      player: { objectId: null, spawn: vector(), controls: "direct" },
      objectives: [],
      interactions: [],
    },
    ownership: { collectible: null, token: null },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function addObjectAsset(project, {
  title,
  code,
  source = "text",
  sourceInferenceId = "",
  thumbnail = "",
  collectible = null,
  role = "",
  settings = null,
} = {}) {
  if (!String(code || "").trim()) throw new Error("Object code is required");
  if (role && !PLACEMENT_ROLES.includes(role)) throw new Error(`Unsupported object role ${role}`);
  const asset = {
    id: id("object"),
    kind: ASSET_KINDS.OBJECT,
    title: String(title || `Object ${project.objects.length + 1}`),
    code: String(code),
    source,
    sourceInferenceId,
    thumbnail,
    collectible,
  };
  // A game piece knows what it is: placing it again keeps its role and tuning.
  if (role) { asset.role = role; asset.settings = { ...(settings || {}) }; }
  project.objects.push(asset);
  project.updatedAt = Date.now();
  return asset;
}

export function addLevel(project, {
  title,
  code,
  sourceInferenceId = "",
  thumbnail = "",
  collectible = null,
} = {}) {
  if (!String(code || "").trim()) throw new Error("Level code is required");
  const level = {
    id: id("level"),
    kind: ASSET_KINDS.LEVEL,
    title: String(title || `Level ${project.levels.length + 1}`),
    code: String(code),
    sourceInferenceId,
    thumbnail,
    collectible,
    placements: [],
    entry: vector(),
    exits: [],
    clearMode: "all",
    clearConditions: [],
  };
  project.levels.push(level);
  project.levelOrder.push(level.id);
  project.updatedAt = Date.now();
  return level;
}

export function addClearCondition(project, levelId, condition = {}) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  if (!level) throw new Error("Level not found");
  const type = String(condition.type || "collect");
  if (!CLEAR_CONDITION_TYPES.includes(type)) throw new Error(`Unsupported clear condition ${type}`);
  const clearCondition = {
    id: condition.id || id("condition"),
    type,
    label: String(condition.label || `Complete ${type} objective`),
    target: Math.max(1, Number(condition.target || 1)),
    tag: String(condition.tag || ""),
    targetPlacementId: String(condition.targetPlacementId || ""),
    event: String(condition.event || ""),
  };
  // "Every" follows the level: its target is counted when the game is compiled.
  if (condition.all && (type === "collect" || type === "defeat")) clearCondition.all = true;
  level.clearConditions ||= [];
  level.clearConditions.push(clearCondition);
  project.updatedAt = Date.now();
  return clearCondition;
}

/** Reopen an edited history snapshot with independent IDs and stable procedural seeds. */
export function importLevelSnapshot(project, snapshot, metadata = {}) {
  const source=JSON.parse(JSON.stringify(snapshot));
  if(!source.level?.code || !Array.isArray(source.objects)) throw new Error('Invalid editable level snapshot');
  const available=new Set(source.objects.map(object=>object.id));
  for(const item of source.level.placements || []) {
    if(!available.has(item.objectId)) throw new Error('Saved level has a missing asset');
    validateTransform(item);
  }
  const next=JSON.parse(JSON.stringify(project));
  const objectIds=new Map();
  for(const object of source.objects){
    const asset=addObjectAsset(next,object);
    asset.seed=object.seed || sceneSourceSeed(object.code);
    objectIds.set(object.id,asset.id);
  }
  const level=addLevel(next,{...source.level,...metadata});
  const placementIds=new Map();
  for(const item of source.level.placements || []){
    if(!objectIds.has(item.objectId)) throw new Error('Saved level has a missing asset');
    const placement=placeObject(next,level.id,objectIds.get(item.objectId),item);
    placement.settings={...item.settings};placementIds.set(item.id,placement.id);
  }
  level.seed=source.level.seed || sceneSourceSeed(source.level.code);
  level.partEdits=source.level.partEdits || {};
  level.entry=source.level.entry || vector();level.exits=source.level.exits || [];
  level.clearMode=source.level.clearMode || 'all';
  level.clearConditions=(source.level.clearConditions || []).map(condition=>({...condition,targetPlacementId:placementIds.get(condition.targetPlacementId)||condition.targetPlacementId}));
  for(const interaction of source.interactions || []){
    if(placementIds.has(interaction.sourcePlacementId)&&placementIds.has(interaction.targetPlacementId))addInteraction(next,{...interaction,sourcePlacementId:placementIds.get(interaction.sourcePlacementId),targetPlacementId:placementIds.get(interaction.targetPlacementId)});
  }
  Object.assign(project,next);
  return level;
}

export function removeClearCondition(project, levelId, conditionId) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  if (!level) throw new Error("Level not found");
  const index = (level.clearConditions || []).findIndex((condition) => condition.id === conditionId);
  if (index < 0) throw new Error("Clear condition not found");
  const [removed] = level.clearConditions.splice(index, 1);
  project.updatedAt = Date.now();
  return removed;
}

// How the loose things of a game behave. 'arcade' is every game made so far: scenery stays where it was put.
// 'realistic' makes rigid bodies of its props (gamePhysics.js): they fall, stack, and are pushed and struck.
export const GAME_PHYSICS = Object.freeze(["arcade", "realistic"]);

/** Chooses the physics of a game. Arcade is stored as nothing at all, so a game that never asked reads as it always did. */
export function setGamePhysics(project, mode) {
  if (!GAME_PHYSICS.includes(mode)) throw new Error(`Unsupported physics ${mode}`);
  if (mode === "realistic") project.gameplay.physics = "realistic"; else delete project.gameplay.physics;
  project.updatedAt = Date.now();
  return project;
}

// What a prop is as a body: what its author called it says what it is made of and how it is shaped, and they
// may pin it (`loose: false`) or say outright what it is made of or weighs.
const bodyOptions = (levelId, settings, title) => {
  const options = { levelId };
  if (title) options.name = String(title).slice(0, 80);
  if (settings.loose === false) options.type = "fixed";
  for (const key of ["shape", "material"]) if (typeof settings[key] === "string" && settings[key]) options[key] = settings[key];
  if (Number(settings.mass) > 0) options.mass = Number(settings.mass);
  return options;
};

export function applyGameplayPatch(project, patch = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Gameplay update must be an object");
  if (patch.premise != null) project.gameplay.premise = String(patch.premise).slice(0, 500);
  if (patch.physics != null) setGamePhysics(project, patch.physics);

  for (const update of patch.levelUpdates || []) {
    const level = project.levels.find((candidate) => candidate.id === update.levelId);
    if (!level) throw new Error(`Unknown level ${update.levelId}`);
    if (update.clearMode != null && !["all", "any"].includes(update.clearMode)) {
      throw new Error(`Unsupported clear mode ${update.clearMode}`);
    }
    if (update.title != null) level.title = String(update.title).slice(0, 80);
    if (update.clearMode != null) level.clearMode = update.clearMode;
    if (update.clearConditions != null) {
      if (!Array.isArray(update.clearConditions)) throw new Error("clearConditions must be an array");
      level.clearConditions = [];
      for (const condition of update.clearConditions) addClearCondition(project, level.id, condition);
    }
  }

  for (const update of patch.placementUpdates || []) {
    const level = project.levels.find((candidate) =>
      (candidate.placements || []).some((placement) => placement.id === update.placementId),
    );
    if (!level) throw new Error(`Unknown placement ${update.placementId}`);
    updatePlacement(project, level.id, update.placementId, {
      ...(update.role ? { role: update.role } : {}),
      ...(update.tags ? { tags: update.tags } : {}),
      ...(update.settings ? { settings: update.settings } : {}),
    });
  }

  if (patch.interactions != null) {
    if (!Array.isArray(patch.interactions)) throw new Error("interactions must be an array");
    project.gameplay.interactions = [];
    for (const interaction of patch.interactions) addInteraction(project, interaction);
  }
  project.updatedAt = Date.now();
  return project;
}

export function placeObject(project, levelId, objectId, transform = {}) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  if (!level) throw new Error(`Unknown level ${levelId}`);
  if (!project.objects.some((candidate) => candidate.id === objectId)) {
    throw new Error(`Unknown object ${objectId}`);
  }
  const placement = {
    id: id("placement"),
    objectId,
    position: vector(transform.position),
    rotation: vector(transform.rotation),
    scale: vector(transform.scale || { x: 1, y: 1, z: 1 }),
    role: transform.role || "prop",
    tags: Array.isArray(transform.tags) ? [...transform.tags] : [],
    settings: { ...(transform.settings || {}) },
  };
  level.placements.push(placement);
  project.updatedAt = Date.now();
  return placement;
}

export function updatePlacement(project, levelId, placementId, changes = {}) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  const placement = level?.placements.find((candidate) => candidate.id === placementId);
  if (!placement) throw new Error("Placed object not found");
  if (changes.role && !PLACEMENT_ROLES.includes(changes.role)) {
    throw new Error(`Unsupported object role ${changes.role}`);
  }
  if (changes.position) placement.position = vector(changes.position);
  if (changes.rotation) placement.rotation = vector(changes.rotation);
  if (changes.scale) placement.scale = vector(changes.scale);
  if (changes.role) placement.role = changes.role;
  if (changes.tags) placement.tags = [...changes.tags];
  if (changes.settings) placement.settings = { ...placement.settings, ...changes.settings };
  project.updatedAt = Date.now();
  return placement;
}

export function removePlacement(project, levelId, placementId) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  if (!level) throw new Error("Level not found");
  const index = level.placements.findIndex((candidate) => candidate.id === placementId);
  if (index < 0) throw new Error("Placed object not found");
  const [removed] = level.placements.splice(index, 1);
  project.gameplay.interactions = project.gameplay.interactions.filter(
    (interaction) => interaction.sourcePlacementId !== placementId && interaction.targetPlacementId !== placementId,
  );
  project.updatedAt = Date.now();
  return removed;
}

export function setLevelMarker(project, levelId, type, position) {
  const level = project.levels.find((candidate) => candidate.id === levelId);
  if (!level) throw new Error("Level not found");
  if (type === "start") level.entry = vector(position);
  else if (type === "finish") level.exits = [{ id: id("exit"), position: vector(position) }];
  else throw new Error("Unknown level marker");
  project.updatedAt = Date.now();
  return level;
}

export function moveLevel(project, levelId, direction) {
  const index = project.levelOrder.indexOf(levelId);
  const next = index + Number(direction);
  if (index < 0 || next < 0 || next >= project.levelOrder.length) return false;
  [project.levelOrder[index], project.levelOrder[next]] = [project.levelOrder[next], project.levelOrder[index]];
  project.updatedAt = Date.now();
  return true;
}

export function removeLevel(project, levelId) {
  const index = project.levels.findIndex((level) => level.id === levelId);
  if (index < 0) throw new Error("Level not found");
  const [removed] = project.levels.splice(index, 1);
  project.levelOrder = project.levelOrder.filter((id) => id !== levelId);
  const placementIds = new Set((removed.placements || []).map((placement) => placement.id));
  project.gameplay.interactions = project.gameplay.interactions.filter(
    (interaction) => !placementIds.has(interaction.sourcePlacementId) && !placementIds.has(interaction.targetPlacementId),
  );
  project.updatedAt = Date.now();
  return removed;
}

export function addInteraction(project, {
  sourcePlacementId,
  targetPlacementId,
  type = "activates",
  amount = 1,
} = {}) {
  const placementIds = new Set(project.levels.flatMap((level) => level.placements.map((placement) => placement.id)));
  if (!placementIds.has(sourcePlacementId) || !placementIds.has(targetPlacementId)) {
    throw new Error("Interaction objects must be placed in the project");
  }
  const interaction = {
    id: id("interaction"),
    sourcePlacementId,
    targetPlacementId,
    type,
    amount: Number(amount || 1),
  };
  project.gameplay.interactions.push(interaction);
  project.updatedAt = Date.now();
  return interaction;
}

export function validateGameProject(project, { requireClearConditions = true } = {}) {
  const errors = [];
  if (project?.schema !== "bonzai.game-project") errors.push("invalid project schema");
  if (project?.version !== GAME_PROJECT_VERSION) errors.push("unsupported project version");
  if (!String(project?.title || "").trim()) errors.push("title is required");
  if (!Array.isArray(project?.objects)) errors.push("objects must be an array");
  if (!Array.isArray(project?.levels) || project.levels.length === 0) {
    errors.push("at least one level is required");
  }
  const objectIds = new Set((project?.objects || []).map((asset) => asset.id));
  const placementIds = new Set((project?.levels || []).flatMap((level) =>
    (level.placements || []).map((placement) => placement.id),
  ));
  const levelIds = new Set((project?.levels || []).map((level) => level.id));
  for (const level of project?.levels || []) {
    if (requireClearConditions && (!Array.isArray(level.clearConditions) || level.clearConditions.length === 0)) {
      errors.push(`${level.id} needs at least one clear condition`);
    }
    if (!["all", "any"].includes(level.clearMode || "all")) errors.push(`${level.id} has an invalid clear mode`);
    for (const condition of level.clearConditions || []) {
      if (!CLEAR_CONDITION_TYPES.includes(condition.type)) errors.push(`${condition.id} has an unsupported clear condition`);
      if (condition.type === "reach" && condition.targetPlacementId && !placementIds.has(condition.targetPlacementId)) {
        errors.push(`${condition.id} references missing target placement`);
      }
      if (condition.type === "reach" && !condition.targetPlacementId && !level.exits?.length) {
        errors.push(`${condition.id} needs a target object or marker`);
      }
      if (condition.all && !(level.placements || []).some((placement) => (placement.tags?.length ? placement.tags : [placement.role]).includes(condition.tag))) {
        errors.push(`${condition.id} needs at least one ${condition.tag} in the level`);
      }
    }
    for (const placement of level.placements || []) {
      if (!objectIds.has(placement.objectId)) {
        errors.push(`${level.id} references missing object ${placement.objectId}`);
      }
    }
  }
  for (const levelId of project?.levelOrder || []) {
    if (!levelIds.has(levelId)) errors.push(`levelOrder references missing level ${levelId}`);
  }
  if (project?.gameplay?.physics != null && !GAME_PHYSICS.includes(project.gameplay.physics)) errors.push("unsupported physics");
  for (const interaction of project?.gameplay?.interactions || []) {
    if (!placementIds.has(interaction.sourcePlacementId)) {
      errors.push(`${interaction.id} references missing source placement`);
    }
    if (!placementIds.has(interaction.targetPlacementId)) {
      errors.push(`${interaction.id} references missing target placement`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const vecArgs = (value, fallback = { x: 0, y: 0, z: 0 }) => {
  const normalized = vector(value || fallback);
  return `${normalized.x}, ${normalized.y}, ${normalized.z}`;
};

/**
 * Compile independently generated level/object assets into one executable
 * GAME project. Asset source stays intact inside isolated builder functions,
 * preserving its geometry, shaders, animation and renderer integrations.
 */
export function compileGameProject(project) {
  const verdict = validateGameProject(project, { requireClearConditions: false });
  if (!verdict.ok) throw new Error(verdict.errors.join("; "));

  const orderedLevels = project.levelOrder.map((levelId) =>
    project.levels.find((level) => level.id === levelId),
  );
  const playerPlacement = orderedLevels
    .flatMap((level) => level.placements || [])
    .find((placement) => placement.role === "player");
  const runtimeId = (placementId) => placementId === playerPlacement?.id ? "player" : placementId;
  // Nothing of this reaches a game that did not ask: it compiles to the lines it always did.
  const realistic = project.gameplay?.physics === "realistic";
  // Counted here, so adding or removing a crystal in the editor cannot leave a level unwinnable.
  const every = (level, condition) => (level.placements || []).filter((placement) =>
    (placement.tags?.length ? placement.tags : [placement.role]).includes(condition.tag || (condition.type === "collect" ? "collectible" : "enemy"))).length;
  const objectiveRows = orderedLevels.flatMap((level) => (level.clearConditions || []).map((condition) => ({
    id: `${level.id}_${condition.id}`,
    type: condition.type,
    label: condition.label,
    target: Math.max(1, Number(condition.all ? every(level, condition) : condition.target || 1)),
    tag: condition.tag || undefined,
    event: condition.event || undefined,
    trigger: condition.type === "reach" ? `reach_${level.id}_${condition.id}` : undefined,
    group: level.id,
  })));
  const clearGroups = orderedLevels.filter((level) => level.clearConditions?.length).map((level) => {
    const index = orderedLevels.indexOf(level);
    const nextPlayableLevel = orderedLevels.slice(index + 1).find((candidate) => candidate.clearConditions?.length);
    return {
    id: level.id,
    label: level.title,
    mode: level.clearMode || "all",
    objectiveIds: (level.clearConditions || []).map((condition) => `${level.id}_${condition.id}`),
    nextLevelId: nextPlayableLevel?.id || null,
    };
  });
  if (!objectiveRows.length) {
    objectiveRows.push({
      id: "build_mode",
      type: "custom",
      label: "Designing gameplay",
      target: 1,
      event: "build-complete",
      required: false,
    });
  }
  const lines = [
    `setObjectInfo(${JSON.stringify(project.title)}, "BonzAI World Forge game");`,
    `const game = GAME.create({`,
    `  title: ${JSON.stringify(project.title)},`,
    `  startMessage: ${JSON.stringify(project.gameplay?.premise || "Explore the world and clear every level.")},`,
    `  objectives: [`,
    ...objectiveRows.map((objective) => `    ${JSON.stringify(objective)},`),
    `  ],`,
    `  clearGroups: ${JSON.stringify(clearGroups)},`,
    ...(realistic ? [`  physics: "realistic",`] : []),
    `});`,
    ``,
  ];

  project.objects.forEach((asset, index) => {
    lines.push(
      `const buildObject${index} = ${assetBuilder(asset.code)};`,
      ``,
    );
  });

  orderedLevels.forEach((level, index) => {
    lines.push(
      `const levelRoot${index} = new THREE.Group();`,
      `levelRoot${index}.name = ${JSON.stringify(level.title)};`,
      `root.add(levelRoot${index});`,
      `async function buildLevel${index}(root, Math) {`,
      sourceForBuilder(level.code).split("\n").map((line) => `  ${line}`).join("\n"),
      `  return root;`,
      `}`,
      `await buildLevel${index}(levelRoot${index}, H.seededLevelMath(${JSON.stringify(level.seed || sceneSourceSeed(level.code))}));`,
      compileLevelParts(level, `levelRoot${index}`),
      `game.level(${JSON.stringify(level.id)}, levelRoot${index}, { entry: new THREE.Vector3(${vecArgs(level.entry)}) });`,
      // Walls and terrain declared by the level become collision and footing; without
      // them the player walks through every wall of a compiled game.
      `H.worldColliders(levelRoot${index}).forEach((solid, i) => game.solid(${JSON.stringify(`${level.id}_solid_`)} + i, solid.object, { levelId: ${JSON.stringify(level.id)}, box: solid.box }));`,
      `{ const ground = H.worldGround(levelRoot${index}); if (ground) game.ground(ground, ${JSON.stringify(level.id)}); }`,
      ``,
    );

    for (const [placementIndex, placement] of (level.placements || []).entries()) {
      const assetIndex = project.objects.findIndex((asset) => asset.id === placement.objectId);
      const placementVariable = `placement${index}_${placementIndex}`;
      lines.push(
        `const ${placementVariable} = new THREE.Group();`,
        `await buildObject${assetIndex}(${placementVariable}, H.seededLevelMath(${JSON.stringify(project.objects[assetIndex].seed || sceneSourceSeed(project.objects[assetIndex].code))}), addUpdateCallback);`,
        `${placementVariable}.position.set(${vecArgs(placement.position)});`,
        `${placementVariable}.rotation.set(${vecArgs(placement.rotation)});`,
        `${placementVariable}.scale.set(${vecArgs(placement.scale, { x: 1, y: 1, z: 1 })});`,
        // A level hides its root when another one is active, so the player lives beside the levels.
        `${placement === playerPlacement ? "root" : `levelRoot${index}`}.add(${placementVariable});`,
      );
      const settings = placement.settings || {};
      // One hero plays the whole game; a later level's own hero placement is only its entry.
      if (placement.role === "player" && placement !== playerPlacement) { lines.push(`${placementVariable}.visible = false;`); continue; }
      if (placement.role === "player") {
        const camera = Array.isArray(settings.camera) && settings.camera.length === 3 && settings.camera.every(Number.isFinite) ? `, cameraOffset: [${settings.camera.join(", ")}]` : "";
        lines.push(`game.player(${placementVariable}, { speed: ${Number(settings.speed || 4.5)}, jump: ${Math.max(0, Number(settings.jump || 0))}${camera} });`);
      } else {
        // Roles carry their behaviour: pickups are collected on touch, enemies pursue and hurt on contact.
        const options = { tags: placement.tags?.length ? placement.tags : [placement.role], health: placement.role === "enemy" ? Number(settings.health || 100) : 1, controller: false };
        if (placement.role === "collectible" || placement.role === "buff") options.pickup = true;
        if (placement.role === "buff") options.heal = Number(settings.heal || 25);
        if (placement.role === "enemy") {
          options.contactDamage = Number(settings.damage || 20);
          if (settings.behavior !== "static") options.behavior = { type: "chase", speed: Number(settings.speed || 2.2), range: Number(settings.range || 11) };
          // With an attack it winds up and swings, which a player can read and avoid; one that stands still swings from where it stands.
          const attack = enemyAttack(settings.attack);
          if (attack) (options.behavior ??= { speed: 0, sight: Number(settings.range || 11) }).attacks = [{ ...attack, damage: Number(attack.damage ?? options.contactDamage) }];
        }
        lines.push(`game.actor(${JSON.stringify(placement.id)}, ${placementVariable}, ${JSON.stringify(options)});`);
      }
      if (placement.role === "collectible" || placement.role === "buff") {
        lines.push(
          `game.interaction("player", ${JSON.stringify(placement.id)}, { type: "collects", amount: 1 });`,
        );
      } else if (placement.role === "enemy") {
        lines.push(
          `game.interaction("player", ${JSON.stringify(placement.id)}, { type: "damages", amount: ${Number(settings.hit || 34)} });`,
        );
      } else if (placement.role === "platform") {
        lines.push(`game.solid(${JSON.stringify(placement.id)}, ${placementVariable}, { levelId: ${JSON.stringify(level.id)} });`);
      } else if (placement.role === "prop" && realistic) {
        // Scenery that was only looked at is now in the way, and gives way: a crate is pushed, a barrel knocked over.
        lines.push(`game.body(${JSON.stringify(placement.id)}, ${placementVariable}, ${JSON.stringify(bodyOptions(level.id, settings, project.objects[assetIndex].title))});`);
      } else if (placement.role === "trap" || placement.role === "debuff") {
        // The cooldown turns standing on a trap into repeated hits instead of one hit per frame.
        lines.push(
          `game.trigger(${JSON.stringify(`contact_${placement.id}`)}, ${placementVariable}, { levelId: ${JSON.stringify(level.id)}, radius: 0.8, once: false, cooldown: 1, onEnter: () => game.damage("player", ${Number(settings.damage || 20)}, ${JSON.stringify(placement.id)}) });`,
        );
      } else if (placement.role === "checkpoint") {
        lines.push(
          `game.trigger(${JSON.stringify(`checkpoint_${placement.id}`)}, ${placementVariable}, { levelId: ${JSON.stringify(level.id)}, radius: 0.9, onEnter: () => game.checkpoint(${JSON.stringify(placement.id)}) });`,
        );
      }
    }

    for (const [conditionIndex, condition] of (level.clearConditions || []).entries()) {
      if (condition.type !== "reach") continue;
      const placementIndex = (level.placements || []).findIndex((placement) => placement.id === condition.targetPlacementId);
      const triggerObject = placementIndex >= 0 ? `placement${index}_${placementIndex}` : `clearMarker${index}_${conditionIndex}`;
      if (placementIndex < 0) {
        lines.push(
          `const ${triggerObject} = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.08, 32), new THREE.MeshStandardMaterial({ color: 0xd5b45b, emissive: 0x6b4218, emissiveIntensity: 1.4 }));`,
          `${triggerObject}.position.set(${vecArgs(level.exits[0].position)});`,
          `levelRoot${index}.add(${triggerObject});`,
        );
      }
      lines.push(
        `game.trigger(${JSON.stringify(`reach_${level.id}_${condition.id}`)}, ${triggerObject}, { levelId: ${JSON.stringify(level.id)}, radius: 1.15 });`,
      );
    }
    lines.push("");
  });

  for (const interaction of project.gameplay?.interactions || []) {
    lines.push(
      `game.interaction(${JSON.stringify(runtimeId(interaction.sourcePlacementId))}, ${JSON.stringify(runtimeId(interaction.targetPlacementId))}, { type: ${JSON.stringify(interaction.type)}, amount: ${interaction.amount} });`,
    );
  }

  if (!playerPlacement) {
    lines.push(
      `const player = H.actor("hero");`,
      `root.add(player);`,
      `game.player(player, { speed: 4.5 });`,
    );
  }
  lines.push(
    `game.on("fall", () => game.damage("player", 100, "level"));`,
    `game.goToLevel(${JSON.stringify(orderedLevels[0].id)});`,
    // The game opens with its loose things already loose, not a moment after.
    ...(realistic ? [`await game.physics.ready;`] : []),
    `game.start();`,
  );

  return lines.join("\n");
}

export function buildGameCollectibleManifest(project) {
  const verdict = validateGameProject(project);
  if (!verdict.ok) throw new Error(verdict.errors.join("; "));
  return {
    schema: project.schema,
    version: project.version,
    kind: ASSET_KINDS.GAME,
    projectId: project.id,
    title: project.title,
    description: project.description,
    levelOrder: [...project.levelOrder],
    levels: project.levels.map(({ code, ...level }) => ({
      ...level,
      code,
    })),
    objects: project.objects.map(({ code, ...asset }) => ({
      ...asset,
      code,
    })),
    gameplay: structuredClone(project.gameplay),
    dependencyCollectibles: [
      ...project.objects.map((asset) => asset.collectible).filter(Boolean),
      ...project.levels.map((level) => level.collectible).filter(Boolean),
    ],
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}
