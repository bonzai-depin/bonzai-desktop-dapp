// Where the bundled CC0 scans are, by file ("red_brick/diffuse.jpg").
// Vite resolves hashed assets for both HTTP and packaged Electron file:// builds.
// The exported web player swaps this module for one that reads the few scans a
// game uses from the page itself (src/player/scanFiles.js).
const assets = import.meta.glob('../../assets/materials/*/*.jpg', { eager: true, query: '?url', import: 'default' });

/** The address of one map of one scan, or undefined when it is not bundled. */
export const scanUrl = file => assets[`../../assets/materials/${file}`];
