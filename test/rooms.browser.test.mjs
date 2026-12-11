// Rooms behind windows on both renderers, in a real browser (gen3d/rooms.js).
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/rooms.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;
// One house front with a row of windows; the middle one was drawn with its lamp on.
const HOUSE = { kind: 'level', brief: 'A house front', code: `setObjectInfo({title:'House',description:'A house front'});root.userData.worldScale=true;root.userData.weathering=false;
  root.userData.atmosphere={preset:'clear',clouds:0};root.userData.groundCover=false;root.userData.wildlife=false;root.userData.dust=false;
  {const m=new THREE.Mesh(new THREE.BoxGeometry(60,2,60),new THREE.MeshStandardMaterial({color:0x55524c,roughness:.92}));m.name='yard_floor';m.position.set(0,-1,0);m.receiveShadow=true;root.add(m);}
  {const m=new THREE.Mesh(new THREE.BoxGeometry(8,6,24),new THREE.MeshStandardMaterial({color:0xb9a58a,roughness:.9}));m.name='house';m.position.set(-10,3,0);m.castShadow=m.receiveShadow=true;root.add(m);}
  for(let i=0;i<5;i++){const w=H.window({width:1.5,height:1.6,lit:i===2?0xffb060:false});w.name='window_'+i;w.position.set(-5.99,1.9,-8+i*4);w.rotation.y=Math.PI/2;root.add(w);}
  root.userData.entry={x:0,y:1.7,z:10};` };

async function open(browser, graphics) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL|room|light probe/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:700px"></div></body></html>');
  await page.evaluate(async ([graphics, servedDeps]) => {
    const source = await fetch('/src/components/ThreeViewer.vue').then(r => r.text()), runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp } = await import(runtime), { default: Viewer } = await import('/src/components/ThreeViewer.vue');
    window.normalize = (await import('/src/components/Generative3D.vue')).normalizeLLMCode;
    window.viewer = createApp(Viewer, { enablePhysics: false, graphics }).mount('#app');
    window.wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    // How bright the frame is around each of several points of the level, as the person sees it (0 to 255).
    window.seenAt = async points => {
      const v = window.viewer, { Vector3 } = await import(`/node_modules/.vite/deps/three.js?v=${servedDeps}`);
      const shot = v.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 1100 });
      const picture = new Image(); picture.src = shot.dataUrl; await picture.decode();
      const canvas = document.createElement('canvas'); canvas.width = picture.naturalWidth; canvas.height = picture.naturalHeight;
      const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.drawImage(picture, 0, 0);
      const values = {};
      for (const [name, point] of Object.entries(points)) {
        const on = new Vector3(...point).project(v.camera), data = pen.getImageData(Math.round((on.x * .5 + .5) * canvas.width) - 3, Math.round((-on.y * .5 + .5) * canvas.height) - 3, 7, 7).data;
        let sum = 0; for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
        values[name] = sum / (49 * 3);
      }
      return values;
    };
  }, [graphics, await servedDepsVersion(url)]);
  await page.waitForFunction(() => window.viewer?.isReady, { timeout: 60000 });
  return page;
}
const hasAdapter = page => page.evaluate(async () => { try { const found = navigator.gpu && await navigator.gpu.requestAdapter(); return !!found && !(found.info?.isFallbackAdapter ?? found.isFallbackAdapter); } catch { return false; } });
const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] }).then((browser) => guardLocalServers(browser));

test('a window has a room behind it that lights up with the hour, on both renderers', { skip: !url, timeout: 300000 }, async t => {
  const browser = await launch();
  try {
    const seen = {};
    for (const graphics of ['webgpu', 'webgl']) {
      const page = await open(browser, graphics === 'webgpu' ? 'auto' : 'webgl');
      if (graphics === 'webgpu' && !await hasAdapter(page)) { t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried'); continue; }
      const result = await page.evaluate(async scene => {
        const v = window.viewer; v.describeScene(scene.brief);
        await v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind });
        await window.wait(1500); v.setTimeOfDay('night'); await window.wait(2000);
        const root = v.scene.getObjectByName('GeneratedObject'), glass = new Set();
        root.traverse(node => { if (node.name === 'window_pane') glass.add(node.material); });
        // Standing in the street in front of the house; each point is on a pane, clear of its glazing bars.
        v.camera.position.set(1, 1.9, 0); v.controls.target.set(-6, 1.9, 0); v.controls.update();
        const panes = { drawnLit: [-5.9, 2.2, .3], left: [-5.9, 2.2, 4.3], right: [-5.9, 2.2, -3.7] }, wall = { wall: [-5.99, 3.6, 2] };
        // The hour is held still, so that what is measured is one moment and not a street lighting up.
        const hour = v._rooms.hour; v._rooms.hour = () => v._rooms.lit;
        v._rooms.set(0); await window.wait(600);
        const dark = await window.seenAt({ ...panes, ...wall });
        v._rooms.set(1); await window.wait(600);
        const lit = await window.seenAt({ ...panes, ...wall });
        // A step to one side: the same point of the glass shows another part of the room.
        v.camera.position.set(1, 1.9, 2.4); v.controls.update(); await window.wait(600);
        const stepped = await window.seenAt(panes);
        v._rooms.hour = hour;
        return { backend: v.backend, why: v.backendWhy, materials: glass.size, dark, lit, stepped, share: v._rooms.lit };
      }, HOUSE);
      assert.equal(result.backend, graphics);
      if (graphics === 'webgpu') assert.deepEqual(result.why, [], 'a house with rooms behind its windows is still drawn by nodes');
      assert.deepEqual(page.problems, []);
      assert.equal(result.materials, 1, 'five windows, lit and unlit, are one glass');
      const { dark, lit } = result;
      // With every lamp off, only the room that was drawn lit shows; the others are dark glass in a dark wall.
      assert.ok(dark.drawnLit > 60, `the window drawn lit shows ${dark.drawnLit.toFixed(0)}`);
      assert.ok(dark.left < 30 && dark.right < 30, `unlit windows show ${dark.left.toFixed(0)} and ${dark.right.toFixed(0)} at night`);
      // When the hour has them all on, they all show, and the wall between them is as dark as it was.
      assert.ok(lit.left > 60 && lit.right > 60, `lit windows show ${lit.left.toFixed(0)} and ${lit.right.toFixed(0)}`);
      assert.ok(Math.abs(lit.drawnLit - dark.drawnLit) < 6, 'the hour changed a room that has its own lamp');
      assert.ok(Math.abs(lit.wall - dark.wall) < 6, `the wall went from ${dark.wall.toFixed(0)} to ${lit.wall.toFixed(0)}`);
      seen[graphics] = { ...lit, darkLeft: dark.left, steppedLeft: result.stepped.left, steppedRight: result.stepped.right };
      await page.close();
    }
    if (seen.webgpu && seen.webgl) for (const name of Object.keys(seen.webgl)) {
      assert.ok(Math.abs(seen.webgpu[name] - seen.webgl[name]) <= 12, `${name} is ${seen.webgpu[name].toFixed(0)} drawn by nodes and ${seen.webgl[name].toFixed(0)} drawn by GLSL`);
    }
  } finally { await browser.close(); }
});
