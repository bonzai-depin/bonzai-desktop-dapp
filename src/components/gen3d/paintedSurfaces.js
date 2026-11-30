// The viewer's side of painting on demand: the materials and textures a scene
// is given at once, and the laying of a painting over them when it arrives.
//
// `MAT.generated(description, options)` returns a material straight away,
// wearing the scan named in `like` or a flat colour, and notes that a painting
// is wanted. `TEX.picture(description, options)` does the same for a map: a
// sign, a poster, a rug. The workspace asks the viewer what is wanted, has the
// image model paint it, and hands each image back to `apply`, which makes it
// tile, reads a normal and a roughness map off it, and puts it on every
// material that asked. A painting made once is kept for as long as the viewer
// lives, so a scene built again (a review pass, a revision) is finished at once.
// A painting is laid at the size it arrives at, which is the resolution the
// person chose: it is never drawn up to the size it was named at, which would
// cost sixteen times the memory of a 512 px painting and show nothing more.

import * as THREE from 'three';
import { PAINT_LIMIT, deriveNormal, deriveRoughness, findPaintable, makeTileable, paintingAt, paintingKey, paintingPrompt, paintingSeed, paintingSize } from './generatedAssets.js';
import { maxAnisotropy } from './gpu.js';

const MAP_SLOTS = ['map', 'emissiveMap', 'alphaMap'];

function swatch(color, width = 4, height = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const pen = canvas.getContext('2d');
  pen.fillStyle = `#${new THREE.Color(color).getHexString()}`; pen.fillRect(0, 0, width, height);
  return canvas;
}
function drawn(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, width, height);
  return canvas;
}
function fromPixels(pixels, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas;
}
function textureOf(canvas, { colour = false, repeat = true, anisotropy = 8 } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

// What each ground and surface is, said to a painter.
const SAID = {
  grass: 'Meadow grass seen from directly above, dense short blades with clover and a few tiny wildflowers',
  forest: 'Forest floor seen from directly above, fallen leaves, moss, twigs and small roots',
  earth: 'Bare trodden earth seen from directly above, small stones, dry cracks and scattered straw',
  sand: 'Fine beach sand seen from directly above, soft wind ripples and a few tiny shells',
  snow: 'Fresh snow seen from directly above, soft wind-blown ripples',
  rock: 'Weathered natural rock face, layered strata, cracks, lichen and patches of moss',
  path: 'Trodden dirt path seen from directly above, packed earth, fine gravel and small stones',
  road: 'Worn asphalt road surface seen from directly above, fine cracks, patched repairs and embedded gravel',
  asphalt: 'Worn asphalt surface seen from directly above, fine cracks, patched repairs and embedded gravel',
  brick: 'Old brick wall, weathered bricks in running bond with lime mortar',
  cobblestone: 'Cobblestone paving seen from directly above, rounded worn stones with sand in the joints',
  concrete: 'Weathered cast concrete, hairline cracks, water stains and faint board marks',
  stone: 'Rough-cut stone masonry wall, irregular blocks with deep mortar joints and lichen',
  plaster: 'Old lime plaster wall, hairline cracks, patches and faint water stains',
  wood: 'Weathered wooden planks, visible grain, knots and worn edges',
  roofing: 'Overlapping clay roof tiles, weathered, with moss in the joints',
  fabric: 'Heavy woven canvas cloth, visible weave and soft creases',
};
// What has one colour only, or takes its colour from what it is.
const TONELESS = new Set(['snow']);

/** A colour as a painter would be told it: "dark green", "pale ochre", "grey". Empty when there is none to tell. */
export function colourSaid(hex) {
  if (!Number.isFinite(hex)) return '';
  const { h, s, l } = new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const depth = l < .2 ? 'very dark ' : l < .36 ? 'dark ' : l > .78 ? 'pale ' : l > .62 ? 'light ' : '';
  if (s < .12) return l > .88 ? 'white' : l < .1 ? 'black' : `${depth}grey`;
  const hue = h < .03 || h >= .95 ? 'red' : h < .09 ? (l < .5 ? 'brown' : 'orange') : h < .17 ? (s < .65 || l < .5 ? 'ochre' : 'yellow') : h < .22 ? 'yellowish green' : h < .4 ? 'green' : h < .45 ? 'bluish green'
    : h < .52 ? 'teal' : h < .7 ? 'blue' : h < .83 ? 'purple' : 'pink';
  return `${depth}${hue}`;
}

const said = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const nameSaid = text => String(text ?? '').replace(/^[a-z]+:/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z]+/g, ' ').trim().toLowerCase();
/** The colour a material was drawn in, as it was written: the tint its scan replaced, or its own. `#5fa043`. */
export const toneOf = material => `#${new THREE.Color(Number.isFinite(material?.userData?.tone) ? material.userData.tone : material?.color?.getHex?.() ?? 0xffffff).getHexString()}`;
/** Whether a material is one a painting can be laid on: opaque, lit, and not a light or a pane of glass itself. */
export const paintable = material => !!material?.isMeshStandardMaterial && !material.transparent && !(material.transmission > 0) && !(material.opacity < 1)
  && !(material.emissive?.getHex?.() > 0 && (material.emissiveIntensity ?? 1) > 0 && !material.emissiveMap) && !material.uniforms?.uWaterBed;

/**
 * What one surface is, said to a painter, whether or not the engine chose to
 * paint it: what it was already asked as, else what the engine knows it to be
 * (ground, rock, a wall of brick), else its scan or its own name, in the
 * colour it was drawn. `title` names the thing it belongs to. Returns
 * { kind, description, match }, `match` being how the same material is found
 * again when the scene is built anew, or null for what cannot be painted.
 */
export function surfaceSaid(node, material, title = '') {
  const wants = material?.userData?.generated;
  if (wants?.description) return { kind: wants.kind === 'picture' ? 'picture' : 'surface', description: wants.description, match: null };
  const picture = MAP_SLOTS.map(slot => material?.[slot]?.userData?.generated).find(tag => tag?.description);
  if (picture) return { kind: 'picture', description: picture.description, match: null };
  if (!paintable(material)) return null;
  const known = node?.userData?.landform === 'cliff' ? 'rock' : SAID[node?.userData?.groundFrom] ? node.userData.groundFrom : node?.userData?.rockFrom ? 'rock' : node?.userData?.surfaceFrom;
  const name = String(material.name ?? ''), scan = /^scanned:/.test(name) ? nameSaid(name) : '', drawn = /^surface:/.test(name) ? nameSaid(name) : '';
  const what = SAID[known] ?? SAID[drawn] ?? (scan || drawn ? `${scan || drawn}${title ? `, the surface of ${nameSaid(title)}` : ''}` : nameSaid(node?.name) || nameSaid(title));
  if (!what) return null;
  const tone = TONELESS.has(known) ? '' : colourSaid(Number.isFinite(material.userData?.tone) ? material.userData.tone : scan ? NaN : material.color?.getHex?.());
  // A named material is the same wherever it is used; one nobody named is told by its colour.
  return { kind: 'surface', description: (tone ? `${what}, ${tone}` : what).slice(0, 300), match: name ? { name } : { name: '', color: toneOf(material) } };
}

// The size a painting is laid at: the image's own, and never more than the size it was named at.
function laidSize(job, image) {
  const width = Number(image.naturalWidth || image.videoWidth || image.width), height = Number(image.naturalHeight || image.videoHeight || image.height);
  return width > 0 && height > 0 ? [Math.min(job.width, Math.round(width)), Math.min(job.height, Math.round(height))] : [job.width, job.height];
}

/**
 * One store of paintings for a viewer. `scanned(id, options)` resolves a
 * bundled scan, for the material a painted surface wears while it waits.
 */
export function createPaintings({ scanned } = {}) {
  const painted = new Map();
  let asked = new Map();

  const note = (kind, description, { seed = 0, aspect = 1 } = {}) => {
    if (typeof description !== 'string' || !description.trim()) throw new Error('A painted surface needs a description of what to paint');
    const [width, height] = paintingSize(kind, aspect), key = paintingKey({ kind, description, seed, width, height });
    if (!asked.has(key)) asked.set(key, { key, kind, description: description.trim().slice(0, 300), width, height });
    return key;
  };
  // A material wearing its painting: the photograph, the relief read off it, and nothing left of what it wore before.
  const wear = (material, set) => {
    Object.assign(material, { map: set.map, normalMap: set.normalMap ?? null, roughnessMap: set.roughnessMap ?? null, aoMap: null, metalnessMap: null, metalness: 0 });
    if (set.normalMap) { material.normalScale?.set(.7, .7); material.roughness = 1; }
    material.color.set(0xffffff);
    material.needsUpdate = true;
  };

  /**
   * The engine's own asking. The surfaces a scene shows most of (its ground,
   * its rock, its road, the walls and roofs of what stands in it) wear a
   * bundled photograph: the same one in every scene. Each of the largest is
   * given a painting to wait for, described as what it is and in the colour it
   * was drawn, and wears its photograph until the painting arrives. Returns
   * how many were asked for.
   */
  function surfaces(root, { limit = 3 } = {}) {
    const seen = new Map(), size = new THREE.Vector3(), mine = new Set();
    if (!root) return 0;
    root.updateWorldMatrix(true, true);
    root.traverse(node => {
      if (!node.isMesh || !node.visible || node.userData?.retired || !node.geometry?.attributes?.position) return;
      const material = Array.isArray(node.material) ? node.material[0] : node.material;
      // What was asked for on an earlier pass over this scene counts towards its share.
      if (material?.userData?.generated?.over === 'scan') mine.add(material.userData.generated.key);
      if (!material?.isMeshStandardMaterial || !/^scanned:/.test(material.name ?? '') || material.userData?.generated || material.transparent) return;
      const kind = SAID[node.userData?.landform === 'cliff' ? 'rock' : node.userData?.groundFrom] ? (node.userData.landform === 'cliff' ? 'rock' : node.userData.groundFrom) : node.userData?.rockFrom ? 'rock' : node.userData?.surfaceFrom;
      if (!SAID[kind]) return;
      if (node.isInstancedMesh) { if (!node.boundingBox) node.computeBoundingBox(); size.copy(node.boundingBox.getSize(size)); } else { if (!node.geometry.boundingBox) node.geometry.computeBoundingBox(); new THREE.Box3().copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld).getSize(size); }
      // Ground is seen from above and all at once; anything else by the faces it turns to whoever walks round it.
      const area = node.userData?.groundFrom ? size.x * size.z : (size.x * size.y + size.y * size.z + size.z * size.x) * .6, entry = seen.get(material) ?? seen.set(material, { material, kind, area: 0 }).get(material);
      entry.area += area;
    });
    let count = 0;
    for (const { material, kind } of [...seen.values()].sort((a, b) => b.area - a.area)) {
      const tone = TONELESS.has(kind) ? '' : colourSaid(material.userData?.tone), description = tone ? `${SAID[kind]}, ${tone}` : SAID[kind];
      const [width, height] = paintingSize('surface'), wanted = paintingKey({ kind: 'surface', description, seed: 0, width, height });
      // The top of a rock and its face are one stone and one painting: a share is a painting, not a material.
      if (!mine.has(wanted) && (mine.size >= limit || (!asked.has(wanted) && asked.size >= PAINT_LIMIT))) continue;
      const key = note('surface', description);
      material.userData.generated = { key, kind: 'surface', description: asked.get(key).description, over: 'scan' };
      if (painted.has(key)) wear(material, painted.get(key));
      if (!mine.has(key)) { mine.add(key); count++; }
    }
    return count;
  }

  /** MAT.generated(description, { like, color, span, seed }): a surface that will be painted, built now from what is to hand. */
  async function material(description, options = {}) {
    const { like = null, color = null, span = 1.5, seed = 0, ...properties } = options ?? {};
    if (!(span > 0) || !Number.isFinite(span)) throw new Error('A painted surface needs a positive span in metres');
    const key = note('surface', description, { seed });
    let made = null;
    if (like && typeof scanned === 'function') made = await Promise.resolve(scanned(like, {})).catch(() => null);
    if (!made?.isMaterial) made = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .85, metalness: 0, ...properties, map: textureOf(swatch(color ?? 0x8f8c86), { colour: true }) });
    else if (color !== null) made.color.set(color);
    made.name = `generated:${key}`;
    // Plain data: it survives cloning, saved projects and export.
    made.userData.generated = { key, kind: 'surface', description: asked.get(key).description };
    made.userData.span = span;
    if (painted.has(key)) wear(made, painted.get(key));
    return made;
  }

  /** TEX.picture(description, { aspect, color, seed }): a map that will be painted, a flat colour until then. */
  function picture(description, options = {}) {
    const { aspect = 1, color = 0xb9b2a4, seed = 0 } = options ?? {};
    const key = note('picture', description, { seed, aspect }), job = asked.get(key);
    const texture = painted.has(key) ? painted.get(key).map.clone() : textureOf(swatch(color, 4, 4), { colour: true, repeat: false });
    texture.userData.generated = { key, kind: 'picture', description: job.description };
    return texture;
  }

  /**
   * The net: a flat panel named for a picture (a sign, a poster, a rug) and
   * painted one plain colour is given a picture to wait for. It looks as it
   * was made until the picture arrives. Returns how many were found.
   */
  function dress(root, { scale = 1, limit = 4 } = {}) {
    let count = 0;
    for (const { node, description, aspect } of findPaintable(root, { limit: Math.max(0, Math.min(limit, PAINT_LIMIT - asked.size)), scale })) {
      const texture = picture(description, { aspect, color: 0xffffff });
      const material = node.material.clone();
      material.map = texture;
      material.userData.generated = { ...texture.userData.generated, over: true };
      node.material = material;
      // A picture is mapped once across each face of its panel; a bevel would cut it up.
      node.userData.sharp = true; node.userData.paintedFrom = 'picture';
      count++;
    }
    return count;
  }

  /**
   * Lays one painting over everything under `root` that asked for it. `image`
   * is anything a canvas can draw, and is laid at its own size, up to the size
   * the painting was named at. The same painting arriving at another size (the
   * person chose another resolution) takes the place of the one laid before.
   * Returns how many materials changed.
   */
  function apply(root, key, image, renderer = null) {
    const job = asked.get(key) ?? [...painted.values()].find(item => item.key === key);
    if (!job || !image) return 0;
    const [width, height] = laidSize(job, image), before = painted.get(key);
    if (!before || before.laid[0] !== width || before.laid[1] !== height) {
      const anisotropy = Math.min(8, renderer ? maxAnisotropy(renderer) : 8), named = { key: job.key, kind: job.kind, description: job.description, width: job.width, height: job.height, laid: [width, height] };
      if (job.kind === 'surface') {
        const source = drawn(image, width, height).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height);
        const tile = makeTileable(source.data, width, height);
        painted.set(key, { ...named, map: textureOf(fromPixels(tile, width, height), { colour: true, anisotropy }),
          normalMap: textureOf(fromPixels(deriveNormal(tile, width, height), width, height), { anisotropy }),
          roughnessMap: textureOf(fromPixels(deriveRoughness(tile, width, height), width, height), { anisotropy }) });
      } else painted.set(key, { ...named, map: textureOf(drawn(image, width, height), { colour: true, repeat: false, anisotropy }) });
    }
    const set = painted.get(key), replaced = new Set();
    // What was laid at another size is let go of once everything wears this one.
    if (before && before !== set) for (const slot of ['map', 'normalMap', 'roughnessMap']) if (before[slot]) replaced.add(before[slot]);
    let changed = 0;
    root?.traverse(node => {
      for (const material of [].concat(node.material ?? [])) {
        if (!material?.isMaterial) continue;
        const wants = material.userData?.generated;
        if (wants?.key === key && wants.kind === 'surface') { wear(material, set); changed++; continue; }
        for (const slot of MAP_SLOTS) {
          const texture = material[slot];
          if (texture?.userData?.generated?.key !== key) continue;
          // A new texture, not a new image in the old one: the renderer sized the old one for a swatch.
          const fresh = set.map.clone();
          fresh.repeat.copy(texture.repeat); fresh.offset.copy(texture.offset); fresh.center.copy(texture.center); fresh.rotation = texture.rotation;
          fresh.userData.generated = texture.userData.generated;
          material[slot] = fresh; replaced.add(texture);
          // A panel the engine chose to paint was showing its old colour through a white map: now it shows the picture.
          if (wants?.over && slot === 'map') material.color.set(0xffffff);
          material.needsUpdate = true; changed++;
        }
      }
    });
    for (const texture of replaced) texture.dispose();
    return changed;
  }

  /**
   * What the person asked to have painted again, or painted at all. `entries`
   * are [{ kind, description, seed, aspect, match }]: every material under
   * `root` that waits for a painting of that description, and every one
   * `match` names ({ name } or { name: '', color }) that waits for none, is
   * given the painting of that seed to wait for, and wears it at once if it is
   * already made. Returns { jobs, undo }: the paintings now wanted, ready for
   * the image model, and a way to put everything back as it was.
   */
  function repaint(root, entries = []) {
    const jobs = [], touched = [], dropped = [], added = [];
    const tag = (holder, value) => { touched.push([holder, holder.generated]); holder.generated = value; };
    for (const entry of [].concat(entries ?? [])) {
      const kind = entry?.kind === 'picture' ? 'picture' : 'surface', description = String(entry?.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300), seed = Math.max(0, Math.floor(Number(entry?.seed) || 0));
      if (!description) continue;
      // A picture keeps the shape it was asked in.
      const earlier = [...asked.values(), ...painted.values()].find(job => job.kind === kind && said(job.description) === said(description));
      const [width, height] = earlier ? [earlier.width, earlier.height] : paintingSize(kind, entry.aspect);
      const key = paintingKey({ kind, description, seed, width, height }), match = entry.match;
      let carried = 0;
      root?.traverse(node => {
        for (const material of [].concat(node.material ?? [])) {
          if (!material?.isMaterial) continue;
          const wants = material.userData?.generated;
          let mine = false;
          if (wants && said(wants.description) === said(description)) { if (wants.key !== key) tag(material.userData, { ...wants, key }); mine = true; }
          else if (!wants && kind === 'surface' && match && String(material.name ?? '') === String(match.name ?? '') && (match.color == null || toneOf(material) === match.color) && paintable(material)) {
            tag(material.userData, { key, kind, description, over: 'chosen' }); mine = true;
          }
          for (const slot of MAP_SLOTS) {
            const texture = material[slot], waits = texture?.userData?.generated;
            if (!waits || said(waits.description) !== said(description)) continue;
            if (waits.key !== key) tag(texture.userData, { ...waits, key });
            mine = true;
          }
          if (mine) carried++;
        }
      });
      if (!carried) continue;
      for (const [other, job] of [...asked]) if (other !== key && job.kind === kind && said(job.description) === said(description)) { asked.delete(other); dropped.push(job); }
      if (!asked.has(key)) { asked.set(key, { key, kind, description, width, height, chosen: true }); added.push(key); }
      else if (!asked.get(key).chosen) { const job = asked.get(key); asked.set(key, { ...job, chosen: true }); dropped.push(job); }
      const job = asked.get(key);
      jobs.push({ ...job, prompt: paintingPrompt(job), seed: paintingSeed(key) });
      // A painting this device already made is worn at once.
      if (painted.has(key)) root?.traverse(node => { for (const material of [].concat(node.material ?? [])) if (material?.userData?.generated?.key === key && kind === 'surface') wear(material, painted.get(key)); });
    }
    return { jobs, undo() {
      for (const [holder, value] of touched.reverse()) { if (value === undefined) delete holder.generated; else holder.generated = value; }
      for (const key of added) asked.delete(key);
      for (const job of dropped) asked.set(job.key, job);
    } };
  }

  return {
    material, picture, dress, surfaces, apply, repaint,
    /** A new scene is about to be built: what it asks for is counted afresh. */
    begin() { asked = new Map(); },
    /** What the scene asked for, as plain data to keep with it. */
    asked: () => [...asked.values()].map(({ key, kind, description }) => ({ key, kind, description })),
    /**
     * The paintings still wanted, ready for the image model: [{ key, kind, description, prompt, width, height, seed }].
     * `width` and `height` are the size a painting is named at; what it is painted at is the resolution's doing. With
     * `resolution`, a painting laid with fewer pixels than that resolution gives it is wanted again; with `all`, every
     * painting the scene asked for is listed, laid or not, for them to be laid again at another resolution.
     */
    pending: ({ resolution = null, all = false } = {}) => {
      const wanted = job => {
        const laid = painted.get(job.key)?.laid;
        if (!laid || all) return true;
        if (!resolution) return false;
        const [width, height] = paintingAt([job.width, job.height], resolution);
        return laid[0] * laid[1] < width * height;
      };
      // What the person asked for by hand is not counted against what a scene may ask for by itself.
      const waiting = [...asked.values()].filter(wanted);
      return [...waiting.filter(job => job.chosen), ...waiting.filter(job => !job.chosen).slice(0, PAINT_LIMIT)].map(job => ({ ...job, prompt: paintingPrompt(job), seed: paintingSeed(job.key) }));
    },
    has: key => painted.has(key),
    dispose() { for (const set of painted.values()) for (const slot of ['map', 'normalMap', 'roughnessMap']) set[slot]?.dispose(); painted.clear(); asked.clear(); },
  };
}
