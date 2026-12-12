// The material scans, sized for the web. The desktop app ships 172 sets of 2K JPEG maps (about
// 1.8 GB); a browser fetches a scan only when a scene uses it, and should fetch kilobytes.
// Colour and normal maps become 1K WebP, the single-channel maps (roughness, AO, metalness) 512 px.
// Output is cached: a map is converted again only when its source changed.
import { createRequire } from 'node:module';
import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SIZES = { 'diffuse.jpg': [1024, 78], 'normal-gl.jpg': [1024, 82] };
const SMALL = [512, 76];
export const WEB_MATERIALS_CACHE = 'node_modules/.cache/bonzai-web-materials';

function loadSharp(root) {
  const tried = [];
  for (const from of [root, process.env.BONZAI_SHARP_FROM].filter(Boolean)) {
    try { return createRequire(join(resolve(from), 'package.json'))('sharp'); } catch (error) { tried.push(`${from}: ${error.code || error.message}`); }
  }
  throw new Error(`The web build resizes the material scans with "sharp", which is not installed (${tried.join('; ')}). Add it to devDependencies, or set BONZAI_SHARP_FROM to a folder whose node_modules has it.`);
}

/** Converts what is stale and returns the bundled files by their desktop name: ["red_brick/diffuse.jpg", …]. */
export async function buildWebMaterials({ root = process.cwd(), outDir = join(root, WEB_MATERIALS_CACHE), log = () => {} } = {}) {
  const source = join(resolve(root), 'src/assets/materials');
  const files = [];
  const work = [];
  for (const scan of (await readdir(source, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()) {
    for (const map of (await readdir(join(source, scan))).filter(name => name.endsWith('.jpg')).sort()) {
      files.push(`${scan}/${map}`);
      const from = join(source, scan, map), to = join(outDir, scan, map.replace(/\.jpg$/, '.webp'));
      const [original, made] = await Promise.all([stat(from), stat(to).catch(() => null)]);
      if (!made || made.mtimeMs < original.mtimeMs) work.push({ from, to, map, dir: join(outDir, scan) });
    }
  }
  if (work.length) {
    const sharp = loadSharp(root);
    log(`Resizing ${work.length} material maps for the web…`);
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let job = work[next++]; job; job = work[next++]) {
        const [size, quality] = SIZES[job.map] || SMALL;
        await mkdir(job.dir, { recursive: true });
        // Written whole or not at all: an interrupted run never leaves a half file that looks fresh.
        const bytes = await sharp(job.from).resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality, effort: 5 }).toBuffer();
        await writeFile(`${job.to}.part`, bytes);
        await rename(`${job.to}.part`, job.to);
      }
    }));
  }
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const files = await buildWebMaterials({ log: console.log });
  console.log(`${files.length} maps ready in ${WEB_MATERIALS_CACHE}`);
}
