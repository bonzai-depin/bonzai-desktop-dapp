// Exports the game on show as one web page, and publishes that page.
//
// Exporting writes a file and touches nothing outside this device. Publishing
// pins the page to IPFS through the storage the user has already set up
// (storage.service.js): it is public and cannot be withdrawn from everyone who
// has fetched it, so the workspace asks before it calls `publishGame`.

import { EXPORT_LIMIT, EXPORT_SCAN_SIZE, gamePage, pageFileName } from '../components/gen3d/gameExport.js';
import { scanUrl } from '../components/gen3d/scanFiles.js';
import { assetStore } from './sceneAssets.service.js';
import { storageStatus, uploadContent } from './storage.service.js';

let player = null;
/** The built web player: { script, style }. It ships with the app; in development the dev server builds it on first use. */
export async function loadPlayer() {
  player ??= (async () => {
    const [script, style] = await Promise.all(['player.js', 'player.css'].map(async file => {
      const response = await fetch(new URL(`./player/${file}`, document.baseURI));
      const text = response.ok ? await response.text() : '';
      // A dev server answers an unknown path with the app's own page.
      if (!response.ok || /^\s*<!doctype html/i.test(text)) throw new Error('The web player is not built. Run: npm run build:player');
      return text;
    }));
    return { script, style };
  })().catch(error => { player = null; throw error; });
  return player;
}

const dataUrl = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
async function reduced(url, size = EXPORT_SCAN_SIZE) {
  const image = await createImageBitmap(await (await fetch(url)).blob());
  try {
    const scale = Math.min(1, size / Math.max(image.width, image.height)), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .86);
  } finally { image.close?.(); }
}

/**
 * The scene on show in `viewer`, as one page. `meta` is { title, kind, code, brief, time, weather }.
 * Returns { blob, name, bytes, parts: { scans, paintings, track } }.
 */
export async function exportGame(viewer, meta, { onProgress = () => {} } = {}) {
  const wanted = viewer?.describeExport?.();
  if (!wanted) throw new Error('Load the game before exporting it');
  onProgress('Loading the web player…');
  const built = await loadPlayer();
  const scans = {};
  for (const [index, file] of wanted.scans.entries()) {
    onProgress(`Packing surfaces (${index + 1} of ${wanted.scans.length})…`);
    const url = scanUrl(file);
    if (url) scans[file] = await reduced(url);
  }
  onProgress('Packing painted textures and music…');
  const paintings = [];
  for (const key of wanted.paintings) { const blob = await assetStore.get(key); if (blob) paintings.push({ key, url: await dataUrl(blob) }); }
  const kept = wanted.track ? await assetStore.get(wanted.track) : null;
  const track = kept ? { key: wanted.track, url: await dataUrl(kept) } : null;
  const html = gamePage({ ...meta, player: built, scans, paintings, track });
  const blob = new Blob([html], { type: 'text/html' });
  if (blob.size > EXPORT_LIMIT) throw new Error(`The page would be ${Math.round(blob.size / 1048576)} MB, over the ${EXPORT_LIMIT / 1048576} MB limit`);
  return { blob, name: pageFileName(meta.title), bytes: blob.size, parts: { scans: Object.keys(scans).length, paintings: paintings.length, track: !!track } };
}

/** Whether publishing is possible: the user's own IPFS storage is set up. */
export const canPublish = async () => !!(await storageStatus().catch(() => null))?.configured;

/**
 * Pins an exported page to IPFS with the storage the user has set up, and
 * returns where it plays: { cid, url: 'ipfs://…', playUrl }. Public and lasting:
 * call it only after the user has said yes to exactly this.
 */
export async function publishGame(page, { title = '' } = {}) {
  if (!(page?.blob instanceof Blob)) throw new Error('Export the game before publishing it');
  const receipt = await uploadContent({ data: new File([page.blob], page.name, { type: 'text/html' }), contentType: 'text/html', generation: { type: 'game', prompt: String(title).slice(0, 200) } });
  // Any IPFS gateway serves the page; ipfs.io is the one the app already falls back to. Pinata's shared gateway does not serve pages.
  return { cid: receipt.cid, url: receipt.url, playUrl: `https://ipfs.io/ipfs/${receipt.cid}` };
}
