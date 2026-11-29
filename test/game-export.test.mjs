import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { EXPORT_LIMIT, EXPORT_SCAN_SIZE, gamePage, pageFileName } from '../src/components/gen3d/gameExport.js';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// A stand-in for the built player: long enough to be one, and it records the game it was handed.
const player = { script: `/* player */ globalThis.__PLAYED__ = window.__BONZAI_GAME__; ${'/* padding */ '.repeat(100)}`, style: '#game{position:fixed;inset:0}' };
const code = `export default async function generate(params) { const { THREE } = params; const root = new THREE.Group(); return root; }`;
const scripts = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
// What a browser does with the page's scripts: run them in order, in one window.
const open = html => { const window = {}, context = vm.createContext({ window, globalThis: window }); for (const script of scripts(html)) vm.runInContext(script, context); return window; };

test('a game is one page that carries everything it needs', () => {
  const html = gamePage({ title: 'Island run', code, brief: 'Collect three shells', player, scans: { 'sand/diffuse.jpg': PIXEL }, paintings: [{ key: 'p0000abcd', url: PIXEL }], track: { key: 'm0000abcd', url: 'data:audio/wav;base64,UklGRg==' }, time: 'dusk', weather: 'rain' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<title>Island run<\/title>/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.ok(html.includes(player.style));
  assert.doesNotMatch(html, /(src|href)=["']/, 'nothing is fetched: no script, stylesheet, image or font is referenced by address');
  assert.equal(scripts(html).length, 2, 'the game, then the player that runs it');
  // Read back as data: the page's window is another realm, and what matters is what it holds.
  const game = JSON.parse(JSON.stringify(open(html).__PLAYED__));
  assert.deepEqual(game, { title: 'Island run', kind: 'game', code, brief: 'Collect three shells', scans: { 'sand/diffuse.jpg': PIXEL }, paintings: [{ key: 'p0000abcd', url: PIXEL }], track: { key: 'm0000abcd', url: 'data:audio/wav;base64,UklGRg==' }, time: 'dusk', weather: 'rain' });
});

test('nothing a model or a player wrote can break out of the page it is carried in', () => {
  const hostile = `${code}\n// </script><script>window.__OWNED__ = 1</script> <!-- \u2028 \u2029 <img src=x onerror=alert(1)>`;
  const html = gamePage({ title: '</title><script>window.__OWNED__ = 2</script>', code: hostile, brief: '</script><script>window.__OWNED__ = 3</script>', player: { ...player, script: `${player.script} var closing = "</script>"; var comment = "<!--";` } });
  assert.equal(scripts(html).length, 2, 'still two scripts: the page was not split');
  assert.doesNotMatch(html, /<title><\/title>/);
  assert.match(html, /<title>&lt;\/title&gt;&lt;script&gt;/);
  const window = open(html);
  assert.equal(window.__OWNED__, undefined, 'none of it ran');
  assert.equal(window.__PLAYED__.code, hostile, 'and the game arrives exactly as written, line separators included');
  assert.equal(window.__PLAYED__.brief, '</script><script>window.__OWNED__ = 3</script>');
  const data = scripts(html)[0];
  assert.ok(!data.includes('<') && !data.includes('\u2028') && !data.includes('\u2029'), 'no angle bracket or line separator survives in the data');
  assert.doesNotMatch(gamePage({ title: 'x', code, player: { ...player, style: `${player.style}</style><script>window.__OWNED__=4</script>` } }), /<\/style><script>window/);
});

test('a page is refused rather than exported broken', () => {
  assert.throws(() => gamePage({ title: 'x', code: '', player }), /its code is missing/);
  assert.throws(() => gamePage({ title: 'x', code: 'const root = new THREE.Group();', player }), /its code is missing/, 'only a whole generated scene is a game');
  assert.throws(() => gamePage({ title: 'x', code, player: { script: '', style: '' } }), /npm run build:player/, 'and says how to get the player');
  assert.throws(() => gamePage({ title: 'x', code }), /web player is missing/);
  assert.throws(() => gamePage({ title: 'x', code, player, scans: { 'sand/diffuse.jpg': '/assets/sand.jpg' } }), /sand\/diffuse\.jpg is not embedded/, 'a page that points at a file on this machine would open blank anywhere else');
  assert.throws(() => gamePage({ title: 'x', code, player, paintings: [{ key: 'p1', url: 'blob:abc' }] }), /not embedded/);
  assert.throws(() => gamePage({ title: 'x', code, player, track: { key: 'm1', url: 'http://127.0.0.1:65000/media/stream?path=a.wav' } }), /not embedded/);
});

test('long titles and briefs are trimmed, not exported whole', () => {
  const game = open(gamePage({ title: 'T'.repeat(500), brief: 'B'.repeat(9000), code, player })).__PLAYED__;
  assert.equal(game.title.length, 120);
  assert.equal(game.brief.length, 2000);
  assert.equal(game.kind, 'game');
  assert.equal(game.track, null);
});

test('the file is named for the game', () => {
  assert.equal(pageFileName('Harbour Run!'), 'harbour-run.html');
  assert.equal(pageFileName('  Île aux Trésors — Été  '), 'ile-aux-tresors-ete.html');
  assert.equal(pageFileName('../../etc/passwd'), 'etc-passwd.html', 'never a path');
  assert.equal(pageFileName(''), 'bonzai-game.html');
  assert.equal(pageFileName(null), 'bonzai-game.html');
  assert.equal(pageFileName('🎮'), 'bonzai-game.html');
  assert.ok(pageFileName('a'.repeat(300)).length <= 65);
});

test('scans are embedded at a size a browser downloads in seconds', () => {
  assert.equal(EXPORT_SCAN_SIZE, 1024);
  assert.ok(EXPORT_LIMIT >= 50 * 1024 * 1024 && EXPORT_LIMIT <= 512 * 1024 * 1024);
});
