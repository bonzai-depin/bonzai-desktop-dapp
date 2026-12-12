// The material scans, sized for the web. The desktop app ships 172 sets of 2K JPEG maps (about
// 1.8 GB); a browser fetches a scan only when a scene uses it, and should fetch kilobytes.
// Colour and normal maps become 1K WebP, the single-channel maps (roughness, AO, metalness) 512 px.
// Output is cached: a map is converted again only when its source changed.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, open, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SIZES = { 'diffuse.jpg': [1024, 78], 'normal-gl.jpg': [1024, 82] };
const SMALL = [512, 76];
export const WEB_MATERIALS_CACHE = 'node_modules/.cache/bonzai-web-materials';

// sharp when the project has it, otherwise the `cwebp` tool (brew install webp, apt install webp).
function loadSharp(root) {
  for (const from of [root, process.env.BONZAI_SHARP_FROM].filter(Boolean)) {
    try { return createRequire(join(resolve(from), 'package.json'))('sharp'); } catch { /* try the next */ }
  }
  return null;
}
const hasCwebp = () => spawnSync('cwebp', ['-version'], { stdio: 'ignore' }).status === 0;

/** A JPEG's width and height, from its frame header. */
async function jpegSize(path) {
  const file = await open(path);
  try {
    const { buffer } = await file.read(Buffer.alloc(65536), 0, 65536, 0);
    for (let i = 2; i + 9 < buffer.length;) {
      if (buffer[i] !== 0xff) { i++; continue; }
      const marker = buffer[i + 1], length = buffer.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buffer.readUInt16BE(i + 7), buffer.readUInt16BE(i + 5)];
      i += 2 + length;
    }
  } finally { await file.close(); }
  return [0, 0];
}

/** The same result as sharp's resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp(). */
async function withCwebp(from, to, size, quality) {
  const [width, height] = await jpegSize(from);
  const resize = Math.max(width, height) > size ? (width >= height ? ['-resize', String(size), '0'] : ['-resize', '0', String(size)]) : [];
  const done = spawnSync('cwebp', ['-quiet', '-q', String(quality), '-m', '5', ...resize, from, '-o', to]);
  if (done.status !== 0) throw new Error(`cwebp could not convert ${from}: ${done.stderr}`);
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
    if (!sharp && !hasCwebp()) throw new Error('The web build resizes the material scans with sharp or the cwebp tool, and neither is installed. Install cwebp: brew install webp (macOS) or apt install webp (Linux).');
    log(`Resizing ${work.length} material maps for the web…`);
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let job = work[next++]; job; job = work[next++]) {
        const [size, quality] = SIZES[job.map] || SMALL;
        await mkdir(job.dir, { recursive: true });
        // Written whole or not at all: an interrupted run never leaves a half file that looks fresh.
        if (sharp) await writeFile(`${job.to}.part`, await sharp(job.from).resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality, effort: 5 }).toBuffer());
        else await withCwebp(job.from, `${job.to}.part`, size, quality);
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
