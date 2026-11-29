// Optics: the colours a cut stone, a prism or a block of glass splits light into.
//
// Glass bends blue light a little more than red. In a window that is nothing;
// in a prism it is the spectrum, and in a diamond it is the fire the stone is
// cut for. three.js draws it for a material that lets light through
// (`transmission`), has some depth for the light to cross (`thickness`) and is
// told how far its colours part (`dispersion`). Scenes are seldom written with
// all three: a ruby is given a colour and an index, and drawn as red glass
// with no depth at all, where nothing can bend.
//
// So a built scene is read once more. What is plainly a solid piece of clear
// material is given the depth of its own size if it has none, and the
// dispersion of what it is made of. Water and every other liquid is left
// exactly as it was made: it has shaders of its own, and no fire.

/**
 * Abbe numbers: how little a material parts the colours (the higher, the
 * less). Glasses from their makers' sheets; stones from the dispersion
 * gemmologists quote for them (the B to G interval), brought to the same
 * measure.
 */
export const ABBE = Object.freeze({
  glass: 59, quartz: 70, amethyst: 70, crystal: 36, emerald: 71, topaz: 76, spinel: 62, ruby: 73, sapphire: 73, zircon: 42, zirconia: 33, diamond: 55, moissanite: 27,
});

// What a material of some index most likely is, when nothing names it.
const BY_INDEX = [[1.6, 'glass'], [1.7, 'crystal'], [1.85, 'ruby'], [2.05, 'zircon'], [2.3, 'zirconia'], [2.55, 'diamond'], [Infinity, 'moissanite']];

/**
 * A stone's fire is made by light crossing it many times, parting further at
 * every facet. A renderer that bends each ray once shows a fraction of it, so
 * a stone is drawn with this many times what one crossing gives. three.js
 * takes values up to about one as realistic, and that is where this lands.
 * Plain glass keeps the true figure: a thick piece shows a fringe at its
 * edge, and a bottle or a pane shows nothing, as they do.
 */
export const FIRE = 3;
const MOST = 1.5;
// Light is let through, and the material is denser than any liquid a scene pours.
const CLEAR = .5, SOLID_INDEX = 1.4;
// A piece is thick enough to bend light visibly when its depth is this much of its smallest side.
const THICK = .25;
// The depth given to a stone that has none, as a share of its smallest side.
const DEPTH = .5;

const STONE_WORDS = new Set(['gem', 'gems', 'gemstone', 'gemstones', 'jewel', 'jewels', 'diamond', 'diamonds', 'ruby', 'rubies', 'emerald', 'emeralds', 'sapphire', 'sapphires', 'amethyst', 'topaz', 'quartz',
  'crystal', 'crystals', 'prism', 'prisms', 'shard', 'shards', 'zircon', 'spinel', 'moissanite', 'garnet', 'citrine', 'aquamarine', 'peridot', 'opal', 'gemme', 'gemmes', 'joyau', 'diamant', 'rubis', 'emeraude', 'saphir',
  'cristal', 'cristaux', 'prisme']);
const FLUID_WORDS = new Set(['water', 'sea', 'ocean', 'lake', 'pond', 'river', 'stream', 'pool', 'puddle', 'wave', 'waves', 'rain', 'drop', 'drops', 'droplet', 'droplets', 'fountain', 'waterfall', 'liquid', 'fluid',
  'potion', 'elixir', 'wine', 'beer', 'juice', 'drink', 'milk', 'tea', 'coffee', 'soup', 'broth', 'oil', 'honey', 'syrup', 'blood', 'ink', 'slime', 'acid', 'lava', 'bubble', 'bubbles', 'eau', 'mer', 'lac', 'vin']);
const FLUID_FLAGS = ['isWaterPlane', 'isWaterfall', 'fluid', 'liquid', 'waterForContainer', 'fluidFilled', 'fluidUpgraded'];
const FACETED = new Set(['OctahedronGeometry', 'IcosahedronGeometry', 'DodecahedronGeometry', 'TetrahedronGeometry', 'PolyhedronGeometry']);

const words = (...names) => names.flatMap(name => String(name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/)).filter(Boolean);

/** How far `kind` (a name in `ABBE`), or a material of index `ior`, parts the colours: three's `dispersion` for one crossing. */
export function dispersionOf(ior = 1.5, kind = null) {
  const named = kind && ABBE[kind] ? kind : BY_INDEX.find(([below]) => ior < below)[1];
  return 20 / ABBE[named];
}

/** Whether a mesh is water or another liquid, by how it was made or what it is called. Such a thing is never touched. */
export function isFluid(mesh, material = null) {
  for (let node = mesh; node; node = node.parent) if (FLUID_FLAGS.some(flag => node.userData?.[flag])) return true;
  if (material?.userData && FLUID_FLAGS.some(flag => material.userData[flag])) return true;
  return words(mesh?.name, material?.name).some(word => FLUID_WORDS.has(word));
}

/** Whether a mesh is a cut or grown stone: a preset that says so, a faceted solid, or a name that does. */
export function isStone(mesh, material = null) {
  if (material?.userData?.stone) return true;
  const geometry = mesh?.geometry;
  if (geometry && FACETED.has(geometry.type) && !(geometry.parameters?.detail > 0)) return true;
  return words(mesh?.name, material?.name).some(word => STONE_WORDS.has(word));
}

// The smallest side of a mesh's own shape, in the units its material's thickness is in.
function smallestSide(mesh) {
  const geometry = mesh.geometry;
  if (!geometry?.attributes?.position) return 0;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox, sides = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z].filter(side => Number.isFinite(side) && side > 1e-6);
  return sides.length === 3 ? Math.min(...sides) : 0;
}

/**
 * What the pass would do to `material` as it is drawn on meshes of smallest
 * side `side` (the mean, when several share it): `null` when it is no concern
 * of this pass, else the `thickness` and `dispersion` it should have and
 * whether it can stop being blended.
 */
export function opticsFor(material, { stone = false, side = 0, kind = null } = {}) {
  if (!material?.isMeshPhysicalMaterial || material.userData?.optics === false) return null;
  if (!(material.transmission >= CLEAR) || !(material.ior >= SOLID_INDEX) || material.opacity < 1) return null;
  const given = material.userData?.opticsDepth === material.thickness && material.thickness > 0;
  const thickness = stone && side > 0 && (material.thickness === 0 || given) ? side * DEPTH : material.thickness;
  const ours = material.userData?.opticsFire === material.dispersion && material.dispersion > 0;
  let dispersion = material.dispersion;
  if (dispersion === 0 || ours) {
    const one = dispersionOf(material.ior, kind ?? material.userData?.stone);
    dispersion = !(thickness > 0) ? 0 : stone ? Math.min(MOST, one * FIRE) : side > 0 && thickness >= side * THICK ? one : 0;
  }
  return { thickness, dispersion, opaque: dispersion > 0 && material.transparent === true };
}

/**
 * Reads a built scene and gives its stones, prisms and solid glass their
 * depth and fire. Returns how many materials were changed. Safe to run again:
 * what it set before is worked out afresh (a preset is shared between scenes
 * whose stones differ in size), and what a scene set for itself is kept.
 */
export function finishOptics(root) {
  const found = new Map();
  root?.traverse?.(mesh => {
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material?.isMeshPhysicalMaterial || !(material.transmission >= CLEAR)) continue;
      const entry = found.get(material) ?? { sides: 0, count: 0, stone: true, fluid: false, kind: null };
      const side = smallestSide(mesh);
      if (side > 0) { entry.sides += side; entry.count++; }
      entry.fluid ||= isFluid(mesh, material);
      // A material is a stone's only if every mesh that wears it is one.
      entry.stone &&= isStone(mesh, material);
      entry.kind ??= words(mesh.name, material.name).find(word => ABBE[word]) ?? null;
      found.set(material, entry);
    }
  });
  let changed = 0;
  for (const [material, entry] of found) {
    if (entry.fluid) continue;
    const want = opticsFor(material, { stone: entry.stone, side: entry.count ? entry.sides / entry.count : 0, kind: entry.kind });
    if (!want) continue;
    let touched = false;
    if (want.thickness !== material.thickness) { material.thickness = want.thickness; material.userData.opticsDepth = want.thickness; touched = true; }
    if (want.dispersion !== material.dispersion) { material.dispersion = want.dispersion; material.userData.opticsFire = want.dispersion; touched = true; }
    // A stone that lets its light through needs no blending, and the node renderer draws coloured outlines on a
    // dispersing material that is blended (three r182). What is see-through by its opacity stays as it is.
    if (material.dispersion > 0 && material.transparent === true && material.opacity >= 1) { material.transparent = false; touched = true; }
    if (touched) { material.needsUpdate = true; changed++; }
  }
  return changed;
}
