// The exported game: one page that plays in any current browser.
//
// The page carries everything in itself (`window.__BONZAI_GAME__`): the game's
// code, the few scans it uses, its painted textures and its music. Nothing is
// fetched from anywhere, so the page plays from a file, a static host or IPFS,
// and tells no one that it was opened.
import { createApp } from 'vue';
import '../assets/tokens.css';
import '../assets/themes.css';
import './player.css';
import Viewer from '../components/ThreeViewer.vue';

const game = globalThis.__BONZAI_GAME__ ?? {};
const text = (tag, className, content) => { const node = document.createElement(tag); node.className = className; node.textContent = content; return node; };

async function boot() {
  document.title = game.title || 'BonzAI game';
  const stage = document.getElementById('game') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'game' }));
  const cover = document.body.appendChild(document.createElement('div'));
  cover.className = 'bonzai-player-cover';
  const play = text('button', 'bonzai-player-cover__play', 'Play');
  play.type = 'button'; play.disabled = true;
  const note = text('p', 'bonzai-player-cover__note', 'Loading…');
  cover.append(text('h1', 'bonzai-player-cover__title', game.title || 'Untitled game'), play, note,
    text('p', 'bonzai-player-cover__keys', game.kind === 'game' ? 'Move: W A S D or arrows · Jump: Space · Act: E · Restart: R · Pause: Esc' : 'Look: drag · Move: W A S D'));
  const fail = error => { note.textContent = `This game could not start: ${String(error?.message ?? error).slice(0, 300)}`; note.dataset.failed = 'true'; play.disabled = true; cover.hidden = false; };

  let viewer;
  try {
    // The GLSL renderer always: a page like this is opened in browsers and on devices nobody could try it on.
    viewer = createApp(Viewer, { enablePhysics: false, hideUI: true, graphics: 'webgl', presentation: 'environment', initialTimeOfDay: game.time || 'day', initialWeather: game.weather || 'sunny' }).mount(stage);
    await new Promise((resolve, reject) => {
      const started = performance.now();
      const wait = () => viewer.isReady ? resolve() : performance.now() - started > 60000 ? reject(new Error('The 3D view did not start. This browser may not support WebGL 2.')) : setTimeout(wait, 50);
      wait();
    });
    // The music is handed over before the game exists, so the game starts with it.
    if (game.track?.url) await viewer.applySoundtrack(game.track.key, await (await fetch(game.track.url)).arrayBuffer());
  } catch (error) { fail(error); return; }
  note.textContent = '';
  play.disabled = false;
  // Inside somebody else's frame a page may not take the focus before the visitor has touched it.
  if (globalThis.self === globalThis.top) play.focus();

  play.addEventListener('click', async () => {
    play.disabled = true; note.textContent = 'Building the world…';
    try {
      // Built on the click: a browser lets sound begin only from one.
      await viewer.applyModuleCode(game.code, 'replace', { kind: game.kind || 'game', brief: game.brief || '' });
      for (const painting of game.paintings ?? []) {
        const image = await createImageBitmap(await (await fetch(painting.url)).blob());
        try { viewer.applyPainting(painting.key, image); } finally { image.close?.(); }
      }
      cover.hidden = true;
      stage.querySelector('canvas')?.focus?.();
    } catch (error) { fail(error); }
  }, { once: true });
}

boot();
