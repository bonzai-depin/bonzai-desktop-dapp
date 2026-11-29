import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import VuePlugin from '@vitejs/plugin-vue';

// The web player: the 3D viewer and game runtime as one script and one style
// sheet, which the desktop app writes into every exported game page
// (src/components/gen3d/gameExport.js). Built by `npm run build:player`.
const playerScans = fileURLToPath(new URL('./src/player/scanFiles.js', import.meta.url));

export default defineConfig({
  plugins: [
    VuePlugin(),
    // An exported page carries the few scans its game uses; the 1.7 GB library stays in the app.
    { name: 'bonzai-player-scans', enforce: 'pre', resolveId(source, importer) { return importer && /[\\/]gen3d[\\/]scannedMaterials\.js$/.test(importer) && source === './scanFiles.js' ? playerScans : null; } },
  ],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  // The player is two files; nothing from the app's public folder belongs beside them.
  publicDir: false,
  build: {
    target: 'es2022',
    emptyOutDir: true,
    cssCodeSplit: false,
    // One file each way: the sky and every other asset are written into the script.
    assetsInlineLimit: () => true,
    lib: { entry: 'src/player/main.js', formats: ['iife'], name: 'BonzaiPlayer', fileName: () => 'player.js', cssFileName: 'player' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
