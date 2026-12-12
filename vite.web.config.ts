// BonzAI on the web: the desktop renderer, built with the browser bridge in src/web.
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import renderer from "./vite.renderer.config";
// @ts-ignore: a plain module
import { bridgeShape, preloadModule } from "./scripts/bridge-shape.mjs";
// @ts-ignore: a plain module
import { buildWebMaterials, WEB_MATERIALS_CACHE } from "./scripts/build-web-materials.mjs";
import { cp, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const SHAPE = "virtual:bonzai-bridge-shape";
// The list of bridge members comes from the preload at build time, so the web can never lag behind it.
function bridgeShapeModule() {
  return {
    name: "bonzai-bridge-shape",
    resolveId: (id: string) => (id === SHAPE ? `\0${SHAPE}` : null),
    async load(id: string) { return id === `\0${SHAPE}` ? `export default ${JSON.stringify(await bridgeShape())};` : null; },
  };
}

// The desktop bundles its 2K material scans (about 1.8 GB). The web serves web-sized copies from
// /materials instead: nothing under src/assets/materials reaches this build.
const MATERIALS = "virtual:bonzai-web-materials";
function webMaterials() {
  const cache = resolve(WEB_MATERIALS_CACHE);
  const webScans = resolve("src/web/scanFiles.js");
  let files: Promise<string[]> | null = null;
  let outDir = "";
  const ready = () => (files ??= buildWebMaterials({ log: console.log }));
  return {
    name: "bonzai-web-materials",
    enforce: "pre" as const,
    configResolved(config: any) { outDir = resolve(config.root, config.build.outDir); },
    async resolveId(this: any, source: string, importer: string | undefined, options: any) {
      if (source === MATERIALS) return `\0${MATERIALS}`;
      if (!importer || !/scanFiles(\.js)?$/.test(source)) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      return found && /[\\/]components[\\/]gen3d[\\/]scanFiles\.js$/.test(found.id) ? webScans : null;
    },
    async load(id: string) { return id === `\0${MATERIALS}` ? `export default ${JSON.stringify(await ready())};` : null; },
    configureServer(server: any) {
      server.middlewares.use("/materials", async (req: any, res: any, next: any) => {
        const file = decodeURIComponent(String(req.url || "").split("?")[0]).replace(/^\//, "");
        if (!/^[\w.-]+\/[\w.-]+\.webp$/.test(file)) return next();
        try { await ready(); const body = await readFile(resolve(cache, file)); res.setHeader("Content-Type", "image/webp"); res.end(body); }
        catch { res.statusCode = 404; res.end(); }
      });
    },
    async closeBundle() { await ready(); await cp(cache, resolve(outDir, "materials"), { recursive: true }); },
  };
}

// The service worker that answers saved media: one plain file, served from the site's root.
function mediaWorker() {
  const source = () => readFile(resolve("src/web/mediaWorker.js"), "utf8");
  return {
    name: "bonzai-web-media-worker",
    configureServer(server: any) {
      server.middlewares.use("/web-media-sw.js", async (_req: any, res: any) => { res.setHeader("Content-Type", "text/javascript"); res.setHeader("Cache-Control", "no-store"); res.end(await source()); });
    },
    async generateBundle(this: any) { this.emitFile({ type: "asset", fileName: "web-media-sw.js", source: await source() }); },
  };
}

// The desktop's preload, bundled for a browser: src/web/main runs it on its own handlers.
const PRELOAD = "virtual:bonzai-preload";
function preloadSource() {
  return {
    name: "bonzai-web-preload",
    resolveId: (id: string) => (id === PRELOAD ? `\0${PRELOAD}` : null),
    async load(id: string) { return id === `\0${PRELOAD}` ? `export default ${JSON.stringify(await preloadModule())};` : null; },
  };
}

// What the desktop's main-process code imports, for a browser tab (src/web/main).
const inTab = (file: string) => resolve("src/web/main", file);
const MAIN_ALIASES = [
  { find: /^electron$/, replacement: inTab("electron.js") },
  { find: /^better-sqlite3$/, replacement: inTab("sqlite.js") },
  { find: /^sqlite-vec$/, replacement: inTab("sqliteVec.js") },
  // It listens on a local port for other programs: its dependencies are a Node HTTP server's.
  { find: /^\.\.\/agentConnectorServer\.js$/, replacement: inTab("agentConnectorServer.js") },
  { find: /^(node:)?(fs|fs\/promises|child_process|net|tls|http|https|http2|os|zlib|dgram|worker_threads)$/, replacement: inTab("nodeStubs.js") },
  { find: /^(node:)?url$/, replacement: inTab("url.js") },
  { find: /^(node:)?path$/, replacement: "path-browserify" },
];

// The renderer's Node polyfill plugin aliases `crypto` to its browser polyfill before any plugin is
// asked, for every importer. Main-process code needs what that polyfill lacks (randomUUID,
// timingSafeEqual): for importers under src/main, src/shared and src/web/main, the polyfill is
// answered with the stand-in, which wraps it. Libraries keep the plugin's own shim.
function mainCrypto() {
  return {
    name: "bonzai-web-main-crypto",
    enforce: "pre" as const,
    resolveId(source: string, importer: string | undefined) {
      if (!importer || !/(^|[\\/])crypto-browserify([\\/]|$)/.test(source)) return null;
      const from = importer.split("?")[0].replace(/\\/g, "/");
      return /\/src\/(main|shared|web\/main)\//.test(from) && !from.endsWith("/src/web/main/crypto.js") ? inTab("crypto.js") : null;
    },
  };
}

export default defineConfig({
  ...renderer,
  resolve: { ...((renderer as any).resolve || {}), alias: [...MAIN_ALIASES, ...(((renderer as any).resolve || {}).alias || [])] },
  // bonzai.sh serves the app's files from /app/ and its page at the root (scripts/pack-web.mjs).
  base: process.env.BONZAI_WEB_BASE || "/",
  define: { ...(renderer as any).define, __BONZAI_VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version) },
  plugins: [mainCrypto(), webMaterials(), mediaWorker(), ...((renderer as any).plugins || []), bridgeShapeModule(), preloadSource()],
  build: { ...(renderer as any).build, rollupOptions: { input: { main: "web.html" } } },
});
