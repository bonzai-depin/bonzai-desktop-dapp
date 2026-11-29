// Bundled CC0 maps: no third-party requests, including in exported applications.
import { scanUrl } from './scanFiles.js';
import { resolveMaterial, RELIEF_DEPTH } from './materialCatalogue.js';
import { reliefFromNormal } from './relief.js';
import { grainAxis } from './texelDensity.js';
import { maxAnisotropy } from './gpu.js';


// Which way a photographed surface runs, read once from a small copy of the image.
function measureGrain(image) {
  if (typeof document === 'undefined' || !image) return undefined;
  try {
    const size = 128, canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, size, size);
    return grainAxis(context.getImageData(0, 0, size, size).data, size);
  } catch { return undefined; }
}

export function createScannedLibrary(THREE, renderer) {
  const loaded = new Map(), owned = new Set(), files = new Set();
  let disposed = false;
  const loader = new THREE.TextureLoader();
  async function load(kind) {
    const entry = resolveMaterial(kind);
    if (disposed) throw new Error('Material library disposed');
    if (!loaded.has(kind)) {
      const promise = Promise.all(['diffuse', 'normal-gl', 'roughness', 'ao', 'metalness'].map(async name => {
        if (!entry.maps[name]) return null;
        const url = scanUrl(entry.maps[name].file);
        if (!url) throw new Error(`Missing bundled material: ${kind}/${name}`);
        files.add(entry.maps[name].file);
        const texture = await loader.loadAsync(url);
        if (disposed) { texture.dispose(); throw new Error('Material library disposed'); }
        owned.add(texture);
        texture.colorSpace = name === 'diffuse' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = Math.min(16, maxAnisotropy(renderer));
        if (name === 'diffuse') texture.userData.grain = measureGrain(texture.image);
        if (name === 'normal-gl') reliefFromNormal(texture, RELIEF_DEPTH[entry.family] || 0, height => { if (disposed) height.dispose(); else owned.add(height); });
        return texture;
      }));
      loaded.set(kind, promise);
      // A missing map is an explicit generation error, not a silently flat material.
      promise.catch(() => { if (loaded.get(kind) === promise) loaded.delete(kind); });
    }
    return loaded.get(kind);
  }
  return {
    async material(kind, options = {}) {
      const { repeat = [1, 1], normalStrength = .5, aoIntensity = .65, variant = 0, relief = true, ...properties } = options;
      const entry = resolveMaterial(kind, variant);
      if (!Array.isArray(repeat) || repeat.length !== 2 || !repeat.every(v => Number.isFinite(v) && v > 0)
        || !Number.isFinite(normalStrength) || normalStrength < 0 || !Number.isFinite(aoIntensity) || aoIntensity < 0)
        throw new Error('Scanned material repeat must be positive; normalStrength and aoIntensity must be non-negative');
      const source = await load(entry.id);
      if (disposed) throw new Error('Material library disposed');
      // Separate transforms per material; image sources remain shared in memory.
      const [map, normalMap, roughnessMap, aoMap, metalnessMap] = source.map(original => {
        if (!original) return null;
        const texture = original.clone();
        texture.repeat.set(...repeat); texture.needsUpdate = true;
        owned.add(texture); return texture;
      });
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: metalnessMap ? 1 : 0,
        ...properties, map, normalMap, roughnessMap, aoMap, metalnessMap,
        normalScale: new THREE.Vector2(normalStrength, normalStrength), aoMapIntensity: aoIntensity });
      material.name = `scanned:${entry.id}`;
      // Timber, corrugated sheet and the like run one way; parts are mapped so that it follows their length.
      if (source[0]?.userData.grain) material.userData.grain = source[0].userData.grain;
      // `relief: false` keeps a surface flat, for a decal or a part too thin to have depth.
      if (relief === false) material.userData.relief = false;
      return material;
    },
    /** Every scan file this library has loaded: what an exported page must carry. */
    files: () => [...files],
    dispose() { disposed = true; for (const texture of owned) texture.dispose(); owned.clear(); loaded.clear(); },
  };
}
