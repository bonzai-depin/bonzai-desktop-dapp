// Trees a generated scene asks for by name. A model left to draw a tree makes
// a ball on a stick, because a real one is thousands of lines it has no room
// to write. The trees the engine grows (gen3d/trees.js) are reached here with
// one call from an object, a level or a game: a kind, where they stand and how
// tall. Whatever the count they are drawn as a few instanced meshes, nearest in
// full and the rest as thinnings of the same tree.

import * as THREE from 'three';
import { treeModel, leafMaterial, applyTreeWind, TREE_KINDS } from './trees.js';
import { sprigTexture, needleTexture, sways } from './foliage.js';

/** The bundled bark scan each kind of tree wears. */
export const TREE_BARK = Object.freeze({ broadleaf: 'bark_brown_01', pine: 'bark_brown_01', palm: 'bark_willow' });

/** Leaf colours a stand is mixed from when the caller names none. */
export const TREE_GREENS = Object.freeze({
  broadleaf: [0x3f6b2f, 0x55803a, 0x2f5a2b], pine: [0x2f5240, 0x3d6350, 0x34583f], palm: [0x4f7636, 0x66883c, 0x456a30],
});

/** How many trees are grown in full, and how many more at middle detail. */
export const TREE_BUDGET = Object.freeze({ hero: 40, mid: 140 });

// Whole words or their beginnings only: a spine is not a pine.
const KIND_WORDS = [
  [/\b(palm|coco|tropic|banana|oasis)/, 'palm'],
  [/\b(pine|firs?\b|spruce|conifer|cedar|evergreen|christmas|larch|sapin|epicea|redwood|sequoia)/, 'pine'],
];

/** The kind of tree a name or a brief describes: palm, pine or, failing both, broadleaf. */
export function treeKind(text) {
  const words = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  if (TREE_KINDS.includes(words.trim())) return words.trim();
  return KIND_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? 'broadleaf';
}

const sizes = new Map();
/** Height above the ground and width of the crown of one kind of tree at scale 1, in metres. */
export function treeSize(kind) {
  if (!sizes.has(kind)) {
    const model = treeModel(kind, { detail: 'far' }), box = new THREE.Box3();
    for (const geometry of [model.bark, model.foliage]) { geometry.computeBoundingBox(); box.union(geometry.boundingBox); geometry.dispose(); }
    sizes.set(kind, { height: box.max.y, spread: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) });
  }
  return sizes.get(kind);
}

/**
 * A colour as a leaf would wear it. Models reach for pure, bright greens that
 * no leaf has; the hue is kept and the tone brought into the range of foliage.
 * Blossom and autumn colours keep more of their lightness.
 */
export function leafTone(color) {
  // As the colour was written, not as the linear light it is stored as.
  const hsl = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace), green = hsl.h > .15 && hsl.h < .48;
  return new THREE.Color().setHSL(hsl.h, Math.min(hsl.s, green ? .5 : .62), Math.min(green ? .34 : .58, Math.max(green ? .2 : .3, hsl.l)), THREE.SRGBColorSpace);
}

const hash = (x, z, salt) => { const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453; return s - Math.floor(s); };
const CARDS = {
  sprig: () => sprigTexture(),
  needle: () => needleTexture(),
  frond: () => needleTexture(4, 256, { every: .034, reach: [.5, .16], lift: [.1, .2], width: .015 }),
};

function place(entry, index, options, natural) {
  const list = Array.isArray(entry), x = Number(list ? entry[0] : entry?.x) || 0, y = Number(list ? entry[1] : entry?.y) || 0, z = Number(list ? entry[2] : entry?.z) || 0;
  const scale = list ? entry[3] : entry?.scale ?? entry?.s, height = list ? undefined : entry?.height, turn = list ? undefined : entry?.rotation ?? entry?.r;
  // A size the caller gave is kept exactly. Left open, each tree of a stand comes out a little different.
  const given = Number.isFinite(height) || Number.isFinite(scale), vary = given ? 1 : .86 + .3 * hash(x, z, 1 + index * .013);
  const tall = Number.isFinite(height) ? height : (options.height ?? natural) * (Number.isFinite(scale) ? scale : 1);
  return { x, y, z, tall: Math.max(1e-4, tall * vary), r: Number.isFinite(turn) ? turn : hash(x, z, 2 + index * .017) * Math.PI * 2, color: list ? undefined : entry?.color, index };
}

/**
 * A planter for one scene. `scanned(id, options)` resolves to a bundled
 * material (MAT.scanned); `foliage(kind)` may supply the leaf material and its
 * shadow material, which otherwise come from the engine's leaf cards.
 * Trees are whole the moment they are returned; `settled()` resolves once
 * their bark has its photograph. `budget` ({ hero, mid }) is how many trees
 * of a stand get the full model and how many more the lighter one, for the
 * performance setting the scene is built under (renderQuality.GEOMETRY).
 */
export function treePlanter({ scanned, foliage, budget = TREE_BUDGET } = {}) {
  const most = { hero: Math.max(0, Math.round(budget?.hero ?? TREE_BUDGET.hero)), mid: Math.max(0, Math.round(budget?.mid ?? TREE_BUDGET.mid)) };
  const leaves = new Map(), barks = new Map(), models = new Map(), pending = [];
  const model = (kind, detail, variant, snowy) => {
    const key = `${kind}:${detail}:${variant}:${snowy}`;
    if (!models.has(key)) {
      const parts = treeModel(kind, { detail, variant, snowy });
      // Each thinning of a tree comes out a slightly different height. Measured, so a tree asked to be nine metres is nine metres at any detail.
      for (const geometry of [parts.bark, parts.foliage]) geometry.computeBoundingBox();
      models.set(key, { ...parts, tall: Math.max(parts.bark.boundingBox.max.y, parts.foliage.boundingBox.max.y) });
    }
    return models.get(key);
  };
  const leavesOf = (kind, cards) => {
    if (!leaves.has(kind)) leaves.set(kind, foliage ? foliage(kind) : leafMaterial(CARDS[cards](), { thru: kind === 'pine' ? .45 : .85 }));
    return leaves.get(kind);
  };
  const barkOf = kind => {
    if (barks.has(kind)) return barks.get(kind);
    // Standing wood from the first frame; the scan replaces the flat brown when it has loaded.
    const material = applyTreeWind(new THREE.MeshStandardMaterial({ color: 0x6f5a48, roughness: 1, metalness: 0, vertexColors: true }));
    material.name = `scanned:${TREE_BARK[kind]}`;
    barks.set(kind, material);
    if (scanned) pending.push(Promise.resolve().then(() => scanned(TREE_BARK[kind], { repeat: [1, 2], vertexColors: true })).then(scan => {
      for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (scan?.[key]) material[key] = scan[key];
      if (scan?.normalScale) material.normalScale.copy(scan.normalScale);
      if (scan?.map) material.color.set(0xffffff);
      material.needsUpdate = true;
    }).catch(() => {}));
    return material;
  };

  /**
   * H.trees(kind, placements, options): a stand of trees as one group.
   * `placements` are [x, y, z], [x, y, z, scale] or { x, y, z, height, scale, rotation, color };
   * y is the ground under the tree. Options: `height` in metres (about 6 when left out),
   * `color` (one leaf colour or a list to mix), `snowy`, `seed`, and `focus` ({ x, z }),
   * the place the trees are mostly seen from.
   */
  function trees(kind = 'broadleaf', placements = [], options = {}) {
    const name = treeKind(kind), natural = treeSize(name).height, group = new THREE.Group();
    group.name = `trees_${name}`;
    const items = (Array.isArray(placements) ? placements : [placements]).filter(Boolean).map((entry, index) => place(entry, index, options, natural));
    if (!items.length) return group;
    const palette = (options.color == null ? TREE_GREENS[name] : [].concat(options.color)).map(leafTone), seed = Number(options.seed) || 0;
    const tone = item => (item.color != null ? leafTone(item.color) : palette[Math.floor(hash(item.x, item.z, 3 + seed) * palette.length) % palette.length]).clone().multiplyScalar(1.75);
    // Detail goes to the trees nearest where the scene is looked at from: its entry, or the middle of the stand.
    const focus = options.focus ?? { x: items.reduce((sum, item) => sum + item.x, 0) / items.length, z: items.reduce((sum, item) => sum + item.z, 0) / items.length };
    const ranked = items.length > most.hero ? [...items].sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z)) : items;
    const snowy = !!options.snowy, bark = barkOf(name), dummy = new THREE.Object3D();
    const plant = (list, detail, variant, suffix) => {
      if (!list.length) return;
      const parts = model(name, detail, variant, snowy), foliageOf = leavesOf(name, parts.cards);
      const build = (geometry, material, label, colored) => {
        const node = new THREE.InstancedMesh(geometry, material, list.length);
        node.name = `${label}${suffix}`; node.castShadow = true; node.receiveShadow = true;
        list.forEach((item, i) => {
          const s = item.tall / parts.tall;
          dummy.position.set(item.x, item.y - .06 * s, item.z); dummy.rotation.set(0, item.r, 0); dummy.scale.setScalar(s); dummy.updateMatrix();
          node.setMatrixAt(i, dummy.matrix);
          if (colored) node.setColorAt(i, tone(item));
        });
        node.instanceMatrix.needsUpdate = true; if (node.instanceColor) node.instanceColor.needsUpdate = true;
        node.computeBoundingBox(); node.computeBoundingSphere();
        return node;
      };
      group.add(build(parts.bark, bark, 'tree_trunks', false), sways(build(parts.foliage, foliageOf.material, 'tree_crowns', true), foliageOf.depth, { shaded: detail === 'hero' }));
    };
    const hero = ranked.slice(0, most.hero);
    plant(hero.filter((_, index) => index % 2 === 0), 'hero', 0, '');
    plant(hero.filter((_, index) => index % 2 === 1), 'hero', 1, '_b');
    plant(ranked.slice(most.hero, most.hero + most.mid), 'mid', 2, '_mid');
    plant(ranked.slice(most.hero + most.mid), 'far', 0, '_low');
    // Plain data: it survives saving, cloning and export.
    group.userData.trees = { kind: name, count: items.length };
    return group;
  }

  /** H.tree(kind, options): one tree standing at the origin of the group it returns. */
  const tree = (kind = 'broadleaf', options = {}) => trees(kind, [{ x: 0, y: 0, z: 0, height: options.height, scale: options.scale, rotation: options.rotation }], options);

  return { tree, trees, settled: () => Promise.all(pending.splice(0)) };
}
