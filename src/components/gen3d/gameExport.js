// A game as one web page.
//
// The page is the player (the viewer and game runtime, built once by
// `npm run build:player`), the game's own code, and what that code draws on:
// the scans it uses, reduced to a size a browser downloads in seconds, the
// textures painted for it and its music. All of it is written into the page
// itself, so one file is the whole game: it opens from a disk, from any static
// host and from IPFS, and asks nothing of any server once it has arrived.

/** The longer side an embedded scan is reduced to. The app's own are 2048. */
export const EXPORT_SCAN_SIZE = 1024;
/** A page larger than this is refused: something has gone wrong, or the game needs trimming first. */
export const EXPORT_LIMIT = 200 * 1024 * 1024;

const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, mark => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[mark]);
// Text placed inside a <script> element must never contain the sequence that ends one, or the one that opens a comment.
const inScript = text => String(text).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
// JSON inside a script: no angle bracket survives, and no line separator JavaScript would stop at.
const inJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** A file name for a game's page: "Harbour Run!" is "harbour-run.html". */
export const pageFileName = title => `${String(title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'bonzai-game'}.html`;

/**
 * The whole page as text.
 *   title, kind ('game' | 'level' | 'object'), code: the scene's module source
 *   player: { script, style }: the built web player
 *   scans: { 'red_brick/diffuse.jpg': dataUrl }, paintings: [{ key, url }], track: { key, url } | null
 */
export function gamePage({ title = 'Untitled game', kind = 'game', code, brief = '', player, scans = {}, paintings = [], track = null, time = 'day', weather = 'sunny' }) {
  if (typeof code !== 'string' || !/export default async function generate\s*\(/.test(code)) throw new Error('Only a generated scene can be exported: its code is missing');
  if (typeof player?.script !== 'string' || player.script.length < 1000) throw new Error('The web player is missing. Build it with: npm run build:player');
  for (const [file, url] of Object.entries(scans)) if (!/^data:image\//.test(url)) throw new Error(`Scan ${file} is not embedded`);
  for (const item of [...paintings, ...(track ? [track] : [])]) if (!item?.key || !/^data:(image|audio)\//.test(item.url ?? '')) throw new Error('A painted texture or the soundtrack is not embedded');
  const game = { title: String(title).slice(0, 120), kind, code, brief: String(brief).slice(0, 2000), scans, paintings, track, time, weather };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="BonzAI Desktop">
<title>${escapeHtml(game.title)}</title>
<style>${String(player.style ?? '').replace(/<\/(style)/gi, '<\\/$1')}</style>
</head>
<body>
<div id="game"></div>
<script>window.__BONZAI_GAME__=${inJson(game)};</script>
<script>${inScript(player.script)}</script>
</body>
</html>
`;
}
