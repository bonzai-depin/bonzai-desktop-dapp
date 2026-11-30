import { ATMOSPHERES } from './atmosphere.js';
import { constructionHelperContext } from './constructionCatalogue.js';
import { materialContext, materialFamilies } from './materialCatalogue.js';
import { constructionRecipes } from './constructionRecipes.js';
import { parse, tokenizer, tokTypes } from "acorn";

/** Bounded subject-specific API references, shared by generation and repair. */
export { focusedThreeReferences as selectThreeReferences } from './threeReferences.js';

export const SCENE_CONTRACT = `
RUNTIME: THREE, root (Group), H, MAT, TEX, SHADER, FLUID, FX, CELESTIAL, P, GAME,
addUpdateCallback(({time, deltaTime}) => {}), setObjectInfo({title,description}),
setAO, setBloom, setColorGrade, setDoF, setFilmGrain, setChromatic, setLensFlare.
These names are already declared. Output only the JavaScript body, starting with setObjectInfo().
Do not import, export, create a scene/renderer/camera/composer, fetch assets, access DOM, or start timers/render loops.
Add everything to root. The host attaches and returns root. Await all construction and material loads before finishing. Do not launch unawaited async IIFEs, async forEach callbacks or detached Promise chains; use top-level await and for...of loops. Use addUpdateCallback for animation; reuse vectors and buffers inside it.

BUILD QUALITY:
- Preserve the original brief over any inferred plan. Distinctive silhouette and physical construction come first.
- Choose a coherent visual language appropriate to the request, whether photorealistic, stylized, organic, manufactured, architectural or abstract. Do not default unrelated subjects to a shared composition or material palette.
- Named component hierarchy, coherent dimensions, visible thickness, contact at joints and no floating parts.
- Ground at y=0; object longest dimension about 1.5 units. Levels and games use world-scale dimensions.
- Author shaped profiles with LatheGeometry, bevelled ExtrudeGeometry and Shape holes. Use TubeGeometry with a Curve3 for pipes/cables; custom indexed BufferGeometry for bespoke surfaces.
- Use InstancedMesh for repetition (fasteners, foliage, ornaments). Share geometry/materials; compute bounds after transforms. Build instance transforms with Object3D position/rotation/scale, call updateMatrix(), then setMatrixAt(i,dummy.matrix); Matrix4.makeRotationY resets a transform, so do not use it after setting translation.
- Distinguish stone, metal, glass, wood and liquid through roughness, normal/bump detail and measured physical properties, not just colors. Roughness is not a quality score: stone stays rough, metal has metalness=1, water has metalness=0 and ior=1.333.
- Clone MAT presets before altering them. Custom MeshStandardMaterial / MeshPhysicalMaterial are encouraged when a preset does not match the brief.
- Transparent objects need real wall thickness and a visible interior. Do not replace transmission with emission. Non-luminous surfaces have zero emission.
- Detail must support the subject: bevels, seams, radial mouldings, supports, joints and wear at plausible scale. Do not add arbitrary gold rings or gems.
- Finish three scales of construction: primary silhouette, secondary assemblies/edge profiles, and selective tertiary surface detail. A blockout of flat-coloured primitives is not a finished asset. Use primitives as scaffolding and implement the defining shape, joinery and material response. Respect an explicitly requested low-poly or minimal style.
- Non-metal albedo should leave lighting headroom (avoid pure white). Use matched color + bump/normal + roughness maps where surface relief is relevant. Scale texels to the physical part, not one stretched texture across an entire level. Do not use random noise as a substitute for construction or flood every surface with wear.
- The viewer provides lighting, environment, shadows and neutral postprocessing. Add local lights only for actual sources. Bloom, particles, stars, lens flare, grain, chromatic aberration and fog are OPTIONAL artistic choices, never a quality checklist.
- Target a responsive laptop viewport: roughly <120 draw calls, <200k triangles, <=2 extra lights; instance repeated details. No new geometry/material/texture allocation every frame.
- Use THREE.Shape for filled ShapeGeometry/ExtrudeGeometry contours; THREE.Path is for holes or curves. Declare every variable (const/let); never assign undeclared aliases.\n- Self-check all API names, finite coordinates, material properties, attachment positions and animation lifetime before completing code. Never truncate a function.

EXISTING ENGINE TECHNIQUES (use only when relevant):
MAT: gold, silver, bronze, copper, iron, steel, brass, obsidian, marble, clay, glass, ruby, emerald, sapphire, diamond, wood-like textures via TEX.
await MAT.scanned(kind,{repeat:[u,v],normalStrength:.5,aoIntensity:.65}) loads bundled 2K photographic PBR (color, OpenGL normal, roughness, AO). On boxes, panels and cylinders leave repeat at [1,1]: the scan is then laid at its real size with the grain along each part. Use exact IDs from the local shortlist, or family aliases: ${materialFamilies.join(", ")}. Family aliases accept variant:0,1,2... for distinct scans. MAT.catalogue(query) returns matching IDs. Prefer scans for realistic surfaces; keep MAT.surface for custom/stylized surfaces. Metalness maps are applied when supplied by the source; AO is optional. Always await, share the result. No fetch/URL required. Use H.worldUV(geometry,2) for a 2-metre texture tile and repeat:[1,1]; do not stretch a single tile over an entire building. Default albedo is untinted; use color only for a deliberate tint. Do not use grass on stone or concrete on polished metal.
MAT.surface(kind,{color,roughness,metalness,repeat:[u,v],relief,seed}) returns a new MeshStandardMaterial with tileable, matched color/bump/roughness textures. Kinds: stone, concrete, wood, metal, fabric, ground, sand. relief is bump height in scene units (object examples .001-.006; architecture .01-.04). Reuse each material across modules; clone before changes. Color maps are sRGB, data maps linear. This is optional for polished/untextured surfaces, glass and deliberate stylization.
- H.framedPanels({radius,height,sides=6,rail=.02,clearance=.002,thickness=.004,y=height/2,glassMaterial,frameMaterial}) returns an OPEN polygonal chamber with frame and glazing groups. Glass dimensions derive from clear rail openings. No solid housing inside. Rename returned groups/panels to planned IDs. Glass does not cast an opaque shadow.
- H.radialPanels({radius,height,sides=6,thickness=.004,y=height/2,material,gap=0}) returns a Group of outward-facing glass panels; radius is the polygon apothem. Assign the assembly ID to the returned Group.
- H.strutBetween([x,y,z],[x,y,z],radius,material,segments=16) returns a cylinder aligned between exact endpoints.
- H.latheProfile([[radius,height],...],segments=64) returns LatheGeometry; radius must be non-negative, height is vertical. This is a radial cross-section, NOT points around an XY polygon. Trace outside AND inside profiles for hollow vessels, with an explicit rim and bottom thickness. THREE.Vector2(radius,height) points are also accepted.
- H.bevelPanel([[x,y],...],{depth:.1,bevel:.01,holes:[[[x,y],...]],segments:3}) returns an XY panel extruded along +Z, with real cutouts. Use openings for doors, windows and frames, not dark rectangles pasted onto solid walls.
- H.window({width,height,shutters:false,lit:false}) and H.door({width,height}) return finished joinery as a Group: casing, sill, sash with glazing bars and reflecting glass; planked leaf with ledges, iron straps, ring and step. Sizes are in the scene's own units. The wall is behind it at z = 0 and it faces +Z; a window is centred on its origin, a door stands on its threshold. Place one on a wall face and turn it with rotation.y. Use them for every window and door instead of a flat rectangle.
- H.lamp({kind:'street'|'wall'|'ceiling'|'strip'|'lantern'|'bollard'|'flood'|'sign', color, power:1, height, reach, drop, length, width, tilt, on:true, flicker:false}) returns a finished light fixture as a Group: its body, its glowing lens and its own light, thrown away from whatever it is fixed to. Do not add a PointLight for it. What stands (street, bollard, lantern) stands on its origin; wall, flood and sign have the wall behind at z = 0 and face +Z; ceiling and strip hang from y = 0. Use it for every lamp instead of a bare light or a glowing box.
- await MAT.generated('what the surface is', {like:'scan id or family', color, span:1.5}) returns a material at once and has this device's image model paint a seamless 2048 px surface for it afterwards (albedo, with normal and roughness read from it). The engine has the ground, the rock and the largest plain surfaces of every scene painted by itself; call this for what should be particular to this scene: the stone of its hero building, a paint scheme or livery, patterned cloth or wallpaper, mosaic, ornament, bark or hide, a creature's skin. Describe material, colour, pattern and wear in one phrase. \`like\` is what it wears until painted. At most 6 per scene.
- TEX.picture('what it shows', {aspect: width/height}) returns a map at once and has the image model paint it afterwards: a shop sign, poster, painting, banner, flag, label, rug, book cover, screen image. Put it on a flat panel: new THREE.MeshStandardMaterial({map: TEX.picture('A hand-painted bakery sign reading BREAD', {aspect: 3}), roughness: .8}). Never leave signage or pictures as a plain coloured board.
- H.worldUV(geometry,tileSize=1) returns a new geometry with baked metre-based UVs. Use for architectural modules of different sizes; use MAT.surface repeat:[1,1], tileSize matching this value. Texture coordinates survive GLB export. Reuse returned geometry for instances.
- MAT.surface also accepts tileSize (physical metres per tile) and resolution (128/256/512/1024, default512). Matched normal/color/roughness maps reveal material at close range. Relief is physical, not a substitute for silhouette geometry.
H.bevelBox(width,height,depth,radius,segments=3) returns centred rounded-box geometry; use it for manufactured edges and architectural blocks that catch light. Reuse this geometry for repeated modules. ExtrudeGeometry/LatheGeometry/TubeGeometry remain the tools for distinctive profiles, ornaments, curved shells and negative spaces.
Example of reusable architectural parts: const stone = MAT.surface('stone',{color:0xa69d8c,repeat:[2,2],relief:.02,seed:17}); const block = H.bevelBox(2,1,.8,.04,2); create repeated meshes/instances from this shared geometry and material. Scale dimensions, relief and palette to the actual brief.
Postprocessing signatures: setAO({radius,intensity,falloff}), setBloom({intensity,threshold}), setColorGrade({contrast,saturation}), setDoF({aperture,maxblur,focus}). The defaults already supply contact shading and HDR tone mapping. Leave depth of field disabled for a level overview; only use it for an explicitly requested photographic focus effect.
TEX: wood(base,grain), stone(base), marble(base,vein), metal(base), concrete(base), rust(base), fabric(base), leather(base), brick(base,mortar), waterNormal(size). Returns textures; set repeat/wrapping for physical scale.
SHADER: csm({base:THREE.MeshPhysicalMaterial,baseOpts:{color,roughness},vert,frag,uniforms,patchMap}) patches built-in PBR; wetSurface(opts), hologram(color,lineFreq,opts), lava(hot,cold,speed), iridescence(base), dissolve(base,edge,progress). Custom GLSL is possible but must compile on WebGL2 and preserve color management.

FX.batch(meshes,{material}) batches static geometry sharing one material. await FX.scatter(targetMesh,protoMesh,count,{scaleRange,alignToNormal,rotateY}) returns instanced surface scatter. FX.withGlow(mesh,color,{scale,intensity}) and FX.godRayCone({from,to,color,spread,intensity}) are optional emissive effects. CELESTIAL.starfield(opts), galaxy(opts), nebulaCloud(opts) are available for explicitly requested space scenes. Physics: await P.init() before P.body(mesh,opts); P.impulse/P.setLinvel operate on returned bodies. GAME is available for playable interactions.
`;

// Subject guidance selects techniques, not fixed meshes or canned compositions.
export function subjectTechniqueGuide(brief) {
  const guides = [];
  if (WATER_SUBJECTS.test(brief)) guides.push(WATER_TECHNIQUES);
  if (TREE_SUBJECTS.test(brief)) guides.push(TREE_TECHNIQUES);
  if (ROCK_SUBJECTS.test(brief)) guides.push(ROCK_TECHNIQUES);
  if (BLOCK_SUBJECTS.test(brief)) guides.push(BLOCK_TECHNIQUES);
  if (/creature|animal|character|human|dragon|tree|plant|flower|organic|foliage|personnage|arbre|fleur|végétal|feuillage/i.test(brief)) guides.push('ORGANIC FORMS: Use coherent anatomy or branching hierarchy, tapered custom surfaces, curved forms and smooth normals. Instance foliage/scales where suitable. Preserve pose, joint connections and recognizable silhouette; avoid assemblies of unrelated spheres. Animate hierarchically when requested.');
  if (/vehicle|robot|machine|engine|mechanic|clock|tool|device|spaceship|véhicule|moteur|mécanique|horloge|outil|appareil|vaisseau/i.test(brief)) guides.push('MECHANICAL FORMS: Use nested assemblies, shaped housings, bevelled panels, fasteners, aligned axles and plausible articulation. Make each moving part follow its physical pivot. Instance repetition and distinguish functional materials.');
  if (/building|house|castle|temple|architecture|room|interior|city|level|landscape|terrain|bâtiment|maison|château|pièce|intérieur|ville|niveau|paysage|atelier|cour/i.test(brief)) guides.push('ENVIRONMENTS: Establish overall massing, navigable space, landmarks and scale before detail. Use modular construction, openings with real thickness, instancing, coherent terrain topology and layered sightlines. Keep architectural styles and environmental choices faithful to the brief.');
  if (/cloth|fabric|dress|garment|cushion|sofa|chair|furniture|tissu|robe|vêtement|coussin|canapé|chaise|fauteuil|meuble/i.test(brief)) guides.push('FURNITURE / SOFT SURFACES: Model support structure, upholstery volume, seams, folds and joinery at appropriate scales. Use surface curvature and roughness variation; a patterned primitive alone is not a finished asset.');
  if (/abstract|sculpture|portal|magic|fantasy|cosmic|hologra|abstrait|portail|magie|fantastique|cosmique/i.test(brief)) guides.push('EXPRESSIVE FORMS: Develop an intentional composition and distinct spatial hierarchy. Custom shaders, emissive materials, particles and motion should reinforce the requested concept without obscuring the geometry.');
  if (/lantern|lamp|light fixture|luminaire|flashlight|torch|lanterne|torche/i.test(brief)) guides.push('LIGHT FIXTURES: The emitting chamber must be EMPTY around the light source, not a solid opaque CylinderGeometry with glass pasted over it. Build separate base, cap and open rails; H.framedPanels derives inset glazing and frames together. Keep reflectors behind/below the emitter, not as an opaque tube enclosing it. Pair a visible emissive surface with a nearby PointLight/SpotLight, inverse-square falloff and restrained intensity. The emitter must be visible through at least one real opening. Glass should not cast an opaque shadow in the shadow-map renderer; opaque rails can. No flare or bloom can replace unobstructed construction.');
  return guides.join('\n\n');
}

// A brief rarely says "water" when it means it: an island, a harbour and a beach all stand in the sea.
export const WATER_SUBJECTS = /water|fountain|liquid|pool|ocean|\bsea\b|seaside|river|lake|waterfall|basin|island|islet|atoll|beach|coast|shore|lagoon|pond|moat|harbou?r|\bdock|\bpier\b|\bboat|\bship\b|shipwreck|swamp|marsh|canal|creek|\bbay\b|\bcove\b|oasis|aquarium|fontaine|liquide|piscine|rivière|riviere|cascade|bassin|\bîle\b|\bile\b|\bmer\b|plage|\blac\b|étang|etang|\bport\b|bateau|navire|marais|lagune/i;
export const TREE_SUBJECTS = /\btrees?\b|forest|\bwoods?\b|woodland|jungle|grove|orchard|garden|\bpark\b|meadow|island|oasis|savanna|taiga|\bpalms?\b|\bpines?\b|\boaks?\b|\bfirs?\b|birch|maple|willow|spruce|cedar|conifer|countryside|village|farm|campsite|\bcamp\b|landscape|nature|arbres?\b|forêt|foret|\bbois\b|jardin|\bparc\b|prairie|palmier|sapin|chêne|chene|verger|paysage/i;

// A world made of cubes. One Mesh a block is a draw call a block; the engine keeps the cells and draws their shell.
export const BLOCK_SUBJECTS = /voxel|blocky|block[\s-]?world|world of (?:blocks|cubes)|made of (?:blocks|cubes)|cube[\s-]?world|en cubes|de cubes/i;
const BLOCK_TECHNIQUES = `BLOCKS: const world = H.voxels({size: 1, palette: {1: 0x5a9a3a, 2: 0x8a6a4a, 3: 0x8a8a8a}}) is a world of cubes of side size; each kind is a whole number from 1 with a colour or a material of its own. world.fill([x0, y0, z0], [x1, y1, z1], kind) fills a box of cells, world.set(x, y, z, kind) sets one (kind 0 clears it), world.get(x, y, z) reads one and world.heightAt(x, z) gives the top of the ground at a point. root.add(world.object) once. It is drawn as merged faces, a chunk at a time, however many blocks there are, and a block set later (dug, placed) is redrawn by itself. Never one Mesh or one BoxGeometry for each block.`;

// Stone that was built (a stone wall, a stone bridge) is not a rock, so the word alone does not ask for boulders.
export const ROCK_SUBJECTS = /\brocks?\b|rocky|boulder|\bcliffs?\b|\bcrags?\b|outcrop|quarry|\bcaves?\b|cavern|canyon|mountain|\bisland|\bislet|\bbeach|\bcoast|\bshore|\briver|waterfall|menhir|megalith|\brochers?\b|\broches?\b|falaise|montagne|grotte|\bîle\b|\bile\b|plage/i;
const ROCK_TECHNIQUES = `ROCKS: H.rocks(placements, {size, color}) returns one Group of weathered boulders in photographed stone, with broken faces and worn edges, no two neighbours alike. placements is [[x, groundY, z, size], ...] or [{x, y, z, size, rotation, color}, ...]; size is metres across or [width, height, depth] (in a single object, its own units). H.rock({size, color, seed}) returns one boulder standing on its own origin. Neither needs await, a material or geometry from you: root.add(H.rocks(spots, {color: 0x7d7a72})). Never stand a box, sphere or icosahedron in for a rock. Gather several sizes into groups that touch and sit a little into the ground; do not space equal ones evenly.`;

const TREE_TECHNIQUES = `TREES: H.trees(kind, placements, {height, color, snowy}) returns one Group of grown trees: a real trunk, boughs and thousands of leaves that move in the wind, instanced however many there are. kind is 'broadleaf', 'pine' or 'palm'. placements is [[x, groundY, z], ...] or [{x, y, z, height, rotation, color}, ...]; height is in the scene's own units (about 6 metres in a level; for a single object about 1.2). H.tree(kind, {height}) returns one tree standing at the origin of its Group. Neither needs await, a material or geometry from you: root.add(H.trees('palm', spots, {height: 7})). Never build a tree from a sphere, cone or icosahedron on a cylinder; that is a placeholder, and these two calls replace it. Seat every tree on the ground you built at that spot.`;

const WATER_TECHNIQUES = `FLUID: basinWater({radius,y,depth,color}) returns a clear animated water surface for a custom basin (position below the rim, radius inside its walls). fountainBasin({radius,y,depth,stoneColor,waterColor,rim}), tieredFountain({tiers,baseRadius,spacing,taper,stoneColor,waterColor,rim,pillarMat}), jet({from:Vector3,to:Vector3,radius,color}), oceanWater(geometry,{color,clarity,waves,wavelength}) returns the water Mesh for open water: a sea, lake, pond, pool or moat. Pass the sheet's geometry itself, not a Mesh: a PlaneGeometry (then turn the returned Mesh flat with rotation.x=-Math.PI/2 and set its position.y to the water level), or a ring or shape lying in XZ. It already has waves, sun glitter, see-through depth colour, caustics on the bed and foam where it meets a shore or a hull, so model the bed, the banks and whatever is submerged beneath it, and never add a reflection plane, caustics plane, foam mesh or second surface. color is the colour of deep water, clarity the metres until the bed is lost, waves 0 (still) to 1 (rough). A sea needs only a sheet somewhat wider than the land: the viewer carries water that surrounds a level on to the horizon. Never stand in for water with a blue plane and a plain or transparent material.
Fountain helpers are optional construction blocks, not substitutes for the requested architectural detail. Basin surfaces already contain water; never overlay caustics planes or a second water disc. Small cascades must use FLUID.jet with explicit start and landing Vector3 positions, not unscaled CylinderGeometry columns or particle walls. For custom fountain bowls use FLUID.basinWater at the planned fill elevation. stream is a stylized waterfall sheet. Narrow contained liquids: H.fillLiquid(containerMesh,color,{fillLevel}) then FLUID.upgradeFill(fill). Do not use H.fillLiquid for wide fountain basins.`;

// The same request in four lengths, for the context a model was loaded with (codeBudget.js). Every length carries the
// brief, the plan and the rules of the runtime; what is left out, a length at a time, is what a model can write a scene
// without: the API references, then the worked recipes and helper catalogue, then all but the essentials of the contract.
export const PROMPT_DETAILS = Object.freeze(['full', 'lean', 'compact', 'minimal']);

export function buildScenePrompt({ brief, plan = '', references = '', gameContract = '', variation = '', mode = 'object', detail = 'full' }) {
  const opening = `You are a precise procedural 3D artist and Three.js engineer. Build the requested asset, not a generic demo.\n\nORIGINAL BRIEF:\n${brief}\n\nASSEMBLY PLAN (advisory):\n${detail === 'minimal' ? shortPlan(plan, 2400) : plan}\n${variation}`;
  const closing = '\n\nOutput complete raw JavaScript now.';
  // The game contract is how a game is returned at all: it is in every length.
  if (detail === 'minimal') return `${opening}\n${contractAt(mode, detail)}\n${gameContract}${closing}`;
  if (detail === 'compact') return `${opening}\n${contractAt(mode, detail)}\n${CONSTRUCTION_CHECKLIST}\n${subjectTechniqueGuide(brief)}\n${gameContract}${closing}`;
  if (detail === 'lean') return `${opening}\n${sceneContract(mode)}\n${CONSTRUCTION_CHECKLIST}\n${materialContext(brief)}\n${subjectTechniqueGuide(brief)}\n${gameContract}${closing}`;
  return `${opening}\n${sceneContract(mode)}\n${CONSTRUCTION_CHECKLIST}\n${constructionHelperContext(brief,mode)}\n${constructionRecipes(brief,mode)}\n${materialContext(brief)}\n${subjectTechniqueGuide(brief)}\n${gameContract}\n\nRELEVANT THREE.JS REFERENCES:\n${references}${closing}`;
}

// A plan too long for the context it must be read in is shortened part by part: every part is still named and placed,
// with less said of what each is for. A plan in words is cut where it reaches the length.
function shortPlan(plan, most) {
  const whole = String(plan ?? '');
  if (whole.length <= most) return whole;
  try {
    const parsed = JSON.parse(whole);
    if (Array.isArray(parsed?.parts) && parsed.parts.length) {
      const each = Math.max(24, Math.floor((most - 400) / parsed.parts.length) - 90);
      return JSON.stringify({ ...parsed, mechanism: String(parsed.mechanism ?? '').slice(0, 300), parts: parsed.parts.map(part => ({ ...part, role: String(part?.role ?? '').slice(0, each) })) });
    }
  } catch { /* a plan in words */ }
  return `${whole.slice(0, most)}\n… (plan shortened)`;
}

// What a scene cannot be written without, in a page: the runtime, how a result is returned, and the scale of its kind.
function essentialContract(mode) {
  return `OUTPUT: raw JavaScript statements only, no markdown fence, no import or export, no commentary. Start with setObjectInfo({title, description}). Declare every value before it is used and finish every statement.\n${repairContract(mode)}`;
}

/** The rules of the runtime at a prompt length: the whole contract where there is room for it, its essentials otherwise. */
export function contractAt(mode = 'object', detail = 'full') {
  return detail === 'compact' || detail === 'minimal' ? essentialContract(mode) : sceneContract(mode);
}

/**
 * Asks for the rest of a scene whose code the model's context cut off:
 * `written` is the scene so far, up to its last whole line. The answer is
 * only what comes next.
 */
export function buildSceneContinuation({ brief, written, mode = 'object', detail = 'compact', plan = '', state = '' }) {
  // The plan names the parts still to be built: without it the rest of a scene is guessed at.
  const planned = plan ? `\nASSEMBLY PLAN (advisory):\n${shortPlan(plan, detail === 'minimal' ? 1600 : 6000)}\n` : '';
  return `You were writing the Three.js scene below and your answer was cut off. Write the REST of it: continue from the line after the last one shown, keep every name, material and coordinate already in use, and carry the scene through to its end so that every opened bracket is closed and every part of the brief is built. Output only the new lines of raw JavaScript: do not write any line that is already there, do not start the scene again, no markdown fence, no commentary.\n\nORIGINAL BRIEF:\n${brief}\n${planned}${detail === 'minimal' ? '' : `${essentialContract(mode)}\n${subjectTechniqueGuide(brief)}\n`}${state ? `\n${state}\n` : ''}\nSCENE SO FAR:\n${written}\n\nContinue from the next line now.`;
}

export function buildSceneRevision({ code, instruction, references = '', mode = 'object', detail = 'full' }) {
  const opening = `Revise the complete scene to address the requested change. Preserve unaffected geometry, materials, animation and gameplay. Do not exaggerate requested changes or remove animation. Return only complete raw JavaScript.\n\nCHANGE:\n${instruction}`;
  const scene = `\n\nCURRENT CODE:\n${code}`;
  if (detail === 'minimal' || detail === 'compact') return `${opening}\n${essentialContract(mode)}${detail === 'compact' ? `\n${subjectTechniqueGuide(instruction + " " + code)}` : ''}${scene}`;
  if (detail === 'lean') return `${opening}\n${sceneContract(mode)}\n${subjectTechniqueGuide(instruction + " " + code)}\n${materialContext(instruction)}${scene}`;
  return `${opening}\n${sceneContract(mode)}\n${constructionHelperContext(instruction + " " + code,mode)}\n${subjectTechniqueGuide(instruction + " " + code)}\n${materialContext(instruction)}\n${references}${scene}`;
}

export function buildSceneRepair({ code, error, brief = '', mode = 'object' }) {
  return `Repair this failed Three.js asset with minimal exact text edits. Return ONLY JSON of the form {"edits":[{"old":"exact unique existing code","new":"replacement code"}]}. At most 8 edits. Do not return a rewritten scene. Preserve geometry and intent. Match whitespace in old exactly.\nBRIEF: ${brief}\nFAILURE: ${error}\n${repairContract(mode)}\n${constructionHelperContext(brief + ' ' + error,mode)}\nCODE:\n${code}\nReturn JSON edits only.`;
}

// Repairs already contain the complete scene. Repeating the entire generation
// guide adds costly prefill without helping a local API/construction correction.
function repairContract(mode) {
  return `RUNTIME: THREE, root, H, MAT, TEX, SHADER, FLUID, FX, CELESTIAL, P, GAME and addUpdateCallback are injected. Do not redeclare them, import, access DOM, fetch assets, create a renderer/camera/scene or start another render loop. Add geometry to root. Await material/construction loads; no detached async work.
Preserve the original brief, named assemblies, unaffected geometry, materials, animation and gameplay. Keep coordinates finite, joints in contact, real openings, hollow interiors and physical material scale. Do not replace a failed detailed part with a primitive or remove it to bypass validation.
GEOMETRY: H.wheel, H.wheelAxle and H.spring return complete Object3D assemblies, not BufferGeometry. Clone them for repeated parts and add them directly; never wrap them in new THREE.Mesh. H.latheProfile([[radius,height],...],segments=64) returns geometry; THREE.Vector2(radius,height) points are accepted. Radius must be non-negative; these are radial cross-sections, NOT XY polygon outlines. A vessel profile traces the outside, rim and inside wall. H.bevelPanel([[x,y],...],{depth,bevel,holes:[[[x,y],...]]}) returns geometry extruded along +Z. H.bevelBox(width,height,depth,radius,segments=3) returns centred rounded-box geometry. H.strutBetween([x,y,z],[x,y,z],radius,material) returns an aligned mesh. THREE.Shape.absellipse(cx,cy,rx,ry,startAngle,endAngle,clockwise,rotation=0) draws an ellipse; Shape.ellipseCurve does not exist. Preserve both radii when repairing an ellipse.
H.framedPanels({radius,height,sides,rail,clearance,thickness,y,glassMaterial,frameMaterial}) returns an OPEN chamber with frame/glazing groups. Radius is the apothem; panes fit inside rail openings. y is the vertical CENTRE: bottom=y-height/2, top=y+height/2, not a bottom offset. To close a measured gap, adjust only that distance and preserve other joints; never move an entire chamber to the base's top coordinate. Share dimensions rather than independently sizing glass and frames. Transparent glass must not cast an opaque shadow. Pair visible emitters with a local light; keep the optical path open.
JOINERY AND PAINTING: H.window({width,height}) and H.door({width,height}) return a Group (wall behind at z = 0, facing +Z; a door stands on its threshold). H.lamp({kind}) returns a lit fixture as a Group that brings its own light. H.vehicle({kind}) returns a finished road vehicle as a Group, nose +Z. H.home({kind}) returns a whole furnished building as a Group, way in facing +Z; H.furnishedRoom({kind,width,depth,doors}) and H.furniture(kind) return what stands in a room. await MAT.generated(description,{like}) returns a material and TEX.picture(description,{aspect}) a map, both at once; the picture arrives later by itself. Keep these calls when repairing around them.
TREES AND WATER: H.trees(kind, placements, {height}) and H.tree(kind, {height}) return a Group of grown trees with no await; kind is 'broadleaf', 'pine' or 'palm'. FLUID.oceanWater(geometry, {color, clarity, waves}) returns a Mesh over a flat sheet. H.rocks([[x, groundY, z, size], ...], {color}) and H.rock({size, color}) return boulders, no await. Keep these calls when repairing around them; never replace them with primitives.
MATERIALS: await MAT.scanned(kind,options) loads bundled PBR. MAT.surface(kind,{color,roughness,metalness,repeat:[u,v],relief,seed}) supplies matched color, bump/normal and roughness maps. H.worldUV(geometry,tileSize) returns geometry with physical-scale UVs. Share materials and clone presets before changes. Preserve the intended palette; no emission on non-luminous surfaces. Use setAO/setBloom/setColorGrade with option objects only when needed.
${mode === 'level' || mode === 'game' ? 'WORLD: Use metres, preserve planned world dimensions and root.userData.worldScale=true. Maintain supporting ground, routes, connected architecture and foreground, midground and background. Offset/inset overlays to prevent z-fighting. Never normalize to object scale.' : 'OBJECT: Ground at y=0, longest dimension about 1.5 units.'}
${mode === 'level' ? 'The viewer supplies exploration controls. Do not create a GAME session or input handlers.' : mode === 'game' ? 'GAME: Preserve player, solid colliders, controls, required objectives, start, win/defeat and restart. All required objectives must complete. Locked exits need a custom objective and a once:false trigger that emits its completion event only after prerequisites are complete; a reach objective completes on ANY entry. Reach objectives require trigger IDs; custom objectives require event names. Actor/player update callbacks take ({dt,time,state,input,actor,game}), not a numeric dt. Input actions are forward, backward, left, right, sprint and action. Set cameraOffset in game.player; game.camera and a global camera are unavailable. Register pickup triggers calling game.collect(actorId,1,tag). game.damage updates health and emits {actor,amount,source}; never decrement health twice. Enemies fight as data, not update code: game.actor(id,obj,{tags:["enemy"],health,behavior:{speed,sight,fov,forget,leash,attacks:[{id,damage,range:[min,max],arc,windup,active,recover,cooldown,knockback,lunge}]}}) in metres, degrees and seconds; only damage is required. The runtime checks line of sight, shows each windup, lands a swing once and staggers an enemy hit while winding up, emitting windup, attack, hit, miss, recover and stagger: keep those fields, and never also hurt the player by touch or in update. game.lockOn(actorId|null) and game.shake(metres,seconds) move the camera. Keep game.start() after setup.' : ''}`;
}

export function applySceneEdits(code, response) {
  const text = String(response).trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
  const { edits } = JSON.parse(text);
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 8) throw new Error('Scene repair must contain 1–8 exact edits.');
  let result = code;
  for (const edit of edits) {
    if (typeof edit?.old !== 'string' || !edit.old.trim() || typeof edit.new !== 'string') throw new Error('Scene repair contains an invalid edit.');
    const index = result.indexOf(edit.old);
    if (index < 0 || result.indexOf(edit.old, index + 1) !== -1) throw new Error('Scene repair target is missing or ambiguous.');
    result = result.slice(0, index) + edit.new + result.slice(index + edit.old.length);
  }
  return result;
}

export function sceneContract(mode = 'object') {
  if(mode !== 'level' && mode !== 'game') return SCENE_CONTRACT;
  return SCENE_CONTRACT.replace('Ground at y=0; object longest dimension about 1.5 units. Levels and games use world-scale dimensions.',
    'Use metres and preserve the planned world dimensions. Ground at y=0. Set root.userData.worldScale = true. Never normalize a level to object scale.')
    .replace('roughly <120 draw calls, <200k triangles', 'roughly <160 draw calls, <600k triangles across visible modules') + WORLD_SURFACES + (mode === 'level' ? `
LEVEL CONSTRUCTION:
Build the entire environment under root, with terrain, clear routes, openings and named landmarks.
The viewer hides its object display floor for levels. Author the actual ground/floors that connect the playable space; paths and scattered grass patches do not replace terrain. Omit continuous ground only when the brief calls for disconnected platforms, open water or space. Check that a courtyard/room/landscape has a supporting surface before finishing.
Do not create a GAME session, player or input handlers; the viewer provides exploration controls.
Design a finished environment, not a layout diagram: foreground, midground and background with readable traversable routes and intentional sightlines. Match the requested world extent but concentrate detail at playable/visible scale.
Terrain uses shaped elevations, edge treatment, material transitions and grounded vegetation/rocks where appropriate. Architecture has foundations, openings, reveals, ledges, supports, roof/wall thickness and repeated modular detail. A green slab, poles and scattered spheres are only a blockout.
Build repeated structures with loops, shared geometry/materials and InstancedMesh. Finish the secondary architectural or organic forms before decorative effects. No coplanar overlays: inset or offset path, trim and decal surfaces to prevent z-fighting. Never hide weak geometry behind fog, bloom or arbitrary glowing markers.
Use a coherent material palette with visible roughness/relief differences. Repeat procedural textures at metre-scale; choose wall/floor module UVs deliberately. Anchor every prop to the local surface. Keep a single readable composition when viewed in orbit as well as from entry height.
Optional entry: root.userData.entry = {x, y, z} in world metres, positioned in open space at eye height. Never depend on unavailable terrain/navigation libraries.
Atmosphere: set root.userData.atmosphere to a mood ID (${Object.keys(ATMOSPHERES).join(', ')}) or {preset, haze:0-1, air:0-1, sun:0-3, ambient:0-2, clouds:0-1, interior:true}. The viewer supplies the sun, sky, clouds, distance haze, sun shafts and the halo and shadows of each lamp from it: do not add scene.fog, a sky dome, a sun light or glow sprites. An interior has no sun or sky, so give every room a lamp (H.lamp({kind:'ceiling'}) or 'wall', 'strip', 'lantern': each brings its light), and set root.userData.entry so the level's light is sampled where the player stands.
` : '');
}

// What every level and game is finished with, whatever its subject. Each of these is one call;
// the stand-in a model reaches for instead (a ball on a stick, a blue plane, a green slab) is what makes a level read as a mock-up.
export const WORLD_SURFACES = `
WORLD SURFACES (the engine's own; use them instead of stand-ins):
- Trees: root.add(H.trees('broadleaf' | 'pine' | 'palm', [[x, groundY, z], ...], {height: 7})). Grown, instanced, moving in the wind; no await. Never spheres, cones or icosahedra on cylinders.
- Rocks: root.add(H.rocks([[x, groundY, z, size], ...], {color})). Weathered boulders in photographed stone, several sizes gathered and touching; no await. Never grey boxes or spheres.
- Open water (sea, lake, river, pond, moat): const water = FLUID.oceanWater(sheetGeometry, {color, clarity, waves}) over a flat sheet (the geometry, not a mesh), placed at the water level, with the bed and banks modelled beneath it. Never a blue plane with a plain or transparent material.
- Water is level. A river that comes down a slope is a chain of level reaches joined by falls (FLUID.stream({from, to})), never one tilted sheet. Name each sheet for what it is: 'sea', 'lake', 'pond', 'river', 'pool'.
- Outlines: nothing natural is a perfect square or rectangle. Give islands, land, meadows, beaches, lakes and ponds an irregular outline: a THREE.Shape whose edge wanders (rotate it flat, extrude it for thickness), a many-sided CylinderGeometry, or terrain that falls away under the water towards its edges. A river bends. Only what is built (a pool, a canal, a court, a plaza, a field with a fence) has straight edges, and natural ground or water only when the brief asks for a square one.
- Ground: await MAT.scanned('grass' | 'sand' | 'earth' | 'snow' | 'forest' | 'gravel' | 'cobblestone' | ...) on terrain and paths, never one flat colour.
- Windows and doors: H.window({width, height}) and H.door({width, height}) on every wall that has one, never a dark rectangle. Roofs have thickness and overhang.
- Lamps: H.lamp({kind}) for every street lamp, sconce, pendant, lantern, floodlight and lit sign; it brings its light. Never a PointLight left in mid air.
- Road vehicles: root.add(H.vehicle({kind: 'sedan' | 'hatchback' | 'suv' | 'pickup' | 'van' | 'truck' | 'bus', paint, lights: 'on'})) for every car, van, lorry and bus, parked or driven; metres, on y = 0, nose along +Z, turned with rotation.y. Never boxes on cylinders.
- Buildings someone lives or works in: root.add(H.home({kind: 'house' | 'cottage' | 'shop' | 'tavern' | 'office' | 'workshop' | 'smithy', width, depth, seed})) for every house, shop and inn that can be walked into or looked into: real walls, door and window openings, rooms with a purpose, furnished, lit; metres, on y = 0, way in along +Z, turned with rotation.y, a different seed for each. In a room you built yourself, H.furnishedRoom({kind: 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'taproom' | 'shop' | 'office' | 'workshop', width, depth, doors: [{wall: 'N' | 'S' | 'E' | 'W', at}]}) or H.furniture('bed' | 'table' | 'chair' | 'sofa' | 'shelves' | 'counter' | ...). Never a box for a house, a bed, a table or a chair. In a game, H.home.solid(GAME, house) makes its walls solid and leaves its doorways open.
- Signs, posters, banners and rugs: a flat panel with map: TEX.picture('what it shows', {aspect}), never a plain board.
- Name every thing that stands in the world: group.name = 'bakery', 'well', 'hay_cart', 'market_stall' (the same name plus a number for copies: 'house_1', 'house_2'). After this pass each named thing is rebuilt on its own at full detail and stood exactly where you put it, so spend this pass on layout, scale, silhouette and materials, and give each thing its true footprint and height.
Only when the brief itself asks for a drawn style (low-poly, voxel, toon) model those yourself; what you call your own work in setObjectInfo does not change how it is finished.
`;

export function validateSceneBody(code) {
  if(!String(code || '').trim()) return {ok:false,reason:'No scene code was generated'};
  try { parse(`async function generatedScene(){\n${code}\n}`, {ecmaVersion:'latest',sourceType:'module'});return {ok:true,reason:''}; }
  catch(error) {
    // Where it is wrong, in the scene's own lines (the wrapper adds one above them), with the lines round it: a
    // correction is asked for by line, not by writing the scene again.
    const all = String(code).split('\n');
    let line = Number.isFinite(error?.loc?.line) ? error.loc.line - 1 : 0;
    // A bracket closed once too often ends the scene early, and the fault is then found past its last line: it is at that bracket.
    if (line > all.length) { const { extra } = bracketsOf(String(code)); if (extra >= 0) line = String(code).slice(0, extra).split('\n').length; }
    const from = Math.max(1, line - 2);
    const near = line > 0 && line <= all.length ? all.slice(from - 1, line + 1).map((text, index) => `${from + index}: ${text}`).join('\n') : '';
    return {ok:false,reason:`Invalid scene JavaScript: ${error.message}`,line,near};
  }
}

const parsesAsScene = code => { try { parse(`async function generatedScene(){\n${code}\n}`, {ecmaVersion:'latest',sourceType:'module'}); return true; } catch { return false; } };

// The brackets still open at each point of a scene, read token by token. Returns the stack at the end of what could be
// read, the offsets at which nothing was open and a line ended (where a statement can have ended), and where the first
// bracket that closes nothing is (-1 when there is none).
function bracketsOf(code) {
  const stack = [], ends = [];
  let last = 0, extra = -1;
  try {
    for (const token of tokenizer(code, { ecmaVersion: 'latest', sourceType: 'module' })) {
      if (!stack.length && last > 0 && code.slice(last, token.start).includes('\n')) ends.push(last);
      const type = token.type;
      if (type === tokTypes.braceL || type === tokTypes.dollarBraceL || type === tokTypes.parenL || type === tokTypes.bracketL) stack.push(token.start);
      else if (type === tokTypes.braceR || type === tokTypes.parenR || type === tokTypes.bracketR) { if (!stack.length && extra < 0) extra = token.start; stack.pop(); }
      // A template opens and closes with the same mark: it closes when the innermost thing open is a template.
      else if (type === tokTypes.backQuote) { if (stack.length && code[stack.at(-1)] === '`') stack.pop(); else stack.push(token.start); }
      last = token.end;
    }
    if (!stack.length && last > 0) ends.push(last);
  } catch { /* cut inside a string or a template: what was read before it stands */ }
  return { stack, ends, extra };
}

/**
 * What a scene that was cut off had finished: its code up to the end of its last complete statement. Going on from
 * the middle of a statement is where a carried-on scene most often breaks (the statement is begun again, or closed
 * twice), so the part of a statement the context cut is given up and written again whole. When that would give up
 * much of what was written (a scene built as one long block), the code is left as it is and gone on with inside it.
 */
export function wholeStatements(code, { keep = .7 } = {}) {
  const text = String(code ?? '').replace(/\s+$/, '');
  if (!text || parsesAsScene(text)) return text;
  const { ends } = bracketsOf(text);
  for (const end of ends.reverse().slice(0, 40)) {
    if (end < text.length * keep) break;
    const upTo = text.slice(0, end).replace(/\s+$/, '');
    if (parsesAsScene(upTo)) return upTo;
  }
  return text;
}

/**
 * Where a scene that is to be gone on with stands, said to the model asked to go on: that every statement shown is
 * complete, or which blocks are still open (so they are closed once, and nothing is begun again).
 */
export function continuationState(written) {
  const text = String(written ?? '');
  const names = 'Declare no name that is already declared above: use the ones that are there.';
  if (parsesAsScene(text)) return `WHERE IT STOPPED: every statement shown is complete. Begin with a new statement. ${names}`;
  const { stack } = bracketsOf(text);
  if (!stack.length) return `WHERE IT STOPPED: in the middle of a statement. Finish it first. ${names}`;
  const lineOf = offset => text.slice(0, offset).split('\n').length, all = text.split('\n');
  const open = [...new Set(stack.map(lineOf))].slice(-5).map(line => `  line ${line}: ${all[line - 1].trim().slice(0, 100)}`);
  return `WHERE IT STOPPED: inside ${open.length === 1 ? 'a block that is' : 'blocks that are'} still open, opened on (outermost first):\n${open.join('\n')}\nGo on inside the innermost one. Close each of them once, when its content is complete, and do not begin any of them again. ${names}`;
}


// Compact construction checklist shared with bounded corrections. Geometry is
// inspected from both sides and at close range; an attractive overview is insufficient.
export const CONSTRUCTION_CHECKLIST = `Build in this order: (1) authored cross-sections, negative space and connected structural forms; (2) secondary construction such as thickness, frames, seams, joints and repeated modules; (3) scale-correct PBR surfaces and restrained wear; (4) only requested animation/effects. Name meaningful groups for independent editing. Allocate most implementation to shape and construction, not particles or lighting. Verify exact component contacts with bounds/dimensions. Do not stop at a blockout, and do not add unrelated props to inflate detail. An explicit minimalist/low-poly brief still requires deliberate proportions and finished construction.`;
