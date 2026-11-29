import './scripts/load-protocol-config.mjs';
import { privateStorageBuildGuard } from './scripts/private-storage-build-guard.mjs';
import { defineConfig } from "vite";
import VuePlugin from "@vitejs/plugin-vue";
import tsconfigPaths from "vite-tsconfig-paths";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// The web player (vite.player.config.ts) is fetched by the app when a game is exported. A packaged app carries it
// beside the renderer; the dev server builds it the first time it is asked for.
const PLAYER_DIR = resolve(".vite/renderer/main_window/player");
function webPlayerDevServer() {
  let building: Promise<unknown> | null = null;
  return {
    name: "bonzai-web-player",
    apply: "serve" as const,
    configureServer(server: any) {
      server.middlewares.use("/player", async (req: any, res: any, next: any) => {
        const file = String(req.url || "").split("?")[0].replace(/^\//, "");
        if (!["player.js", "player.css"].includes(file)) return next();
        try {
          if (!existsSync(resolve(PLAYER_DIR, "player.js"))) {
            // One build however many requests arrive while it runs; a later request finds the files, or builds again.
            building ??= import("vite").then(({ build }) => build({ configFile: resolve("vite.player.config.ts"), logLevel: "warn", build: { outDir: PLAYER_DIR } })).finally(() => { building = null; });
            await building;
          }
          const body = await readFile(resolve(PLAYER_DIR, file));
          res.setHeader("Content-Type", file.endsWith(".css") ? "text/css" : "text/javascript");
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        } catch (error: any) { res.statusCode = 500; res.end(String(error?.message ?? error)); }
      });
    },
  };
}

// https://vitejs.dev/config
export default defineConfig({
  plugins: [
    privateStorageBuildGuard(),
    webPlayerDevServer(),
    VuePlugin(),
    tsconfigPaths(),
    nodePolyfills({
      // Polyfill stream + crypto for ethers.js and Web3 browser compat
      include: ['stream', 'crypto', 'buffer', 'process', 'util'],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  base: './', // Required for Electron file:// protocol
  optimizeDeps: {
    include: [
      '@reown/appkit',
      '@reown/appkit-adapter-ethers',
      '@reown/appkit/vue',
      '@reown/appkit/networks',
      '@reown/appkit-scaffold-ui',
      '@reown/appkit-scaffold-ui/w3m-modal',
      '@reown/appkit-scaffold-ui/send',
      '@reown/appkit-scaffold-ui/receive',
      '@reown/appkit-scaffold-ui/embedded-wallet',
      '@reown/appkit-scaffold-ui/email',
      '@reown/appkit-scaffold-ui/socials',
      '@reown/appkit-scaffold-ui/swaps',
      '@reown/appkit-scaffold-ui/onramp',
      '@reown/appkit-scaffold-ui/transactions',
      '@reown/appkit-scaffold-ui/pay-with-exchange',
      '@reown/appkit-scaffold-ui/reown-authentication/data-capture',
      '@reown/appkit-pay',
      // The 3D viewer's two renderers. Found one at a time, each of these made the dev server bundle three.js again
      // and reload the page with two copies of it.
      'three',
      'three/webgpu',
      'three/tsl',
      'three/addons/tsl/display/BloomNode.js',
      'three/addons/tsl/display/DenoiseNode.js',
      'three/addons/tsl/display/DepthOfFieldNode.js',
      'three/addons/tsl/display/GTAONode.js',
      'three/addons/tsl/display/SMAANode.js',
    ],
  },
  build: {
    target: 'esnext',
    rollupOptions: { input: { main: 'index.html', companyRuntime: 'company-runtime.html', worker3d: 'worker-3d-runtime.html' } },
    commonjsOptions: {
      include: [/node_modules/],
    },
  },
});
