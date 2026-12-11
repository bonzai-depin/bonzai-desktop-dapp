// Lamps as fixtures on both renderers, in a real browser (gen3d/lamps.js, and their beams in gen3d/volumetric.js).
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/lamps.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;
// Open ground on a misty night with no cloud to drift across the picture: one street lamp, and one light left in mid
// air beside a wall.
const YARD = { kind: 'level', brief: 'A yard on a misty night', code: `setObjectInfo({title:'Yard',description:'A yard on a misty night'});root.userData.worldScale=true;root.userData.weathering=false;
  root.userData.atmosphere={preset:'misty',haze:.9,air:1,clouds:0};root.userData.groundCover=false;root.userData.wildlife=false;root.userData.dust=false;
  {const m=new THREE.Mesh(new THREE.BoxGeometry(90,2,90),new THREE.MeshStandardMaterial({color:0x55524c,roughness:.92}));m.name='yard_floor';m.position.set(0,-1,0);m.receiveShadow=true;root.add(m);}
  {const m=new THREE.Mesh(new THREE.BoxGeometry(.4,4,10),new THREE.MeshStandardMaterial({color:0xa9a08e,roughness:.9}));m.name='wall';m.position.set(-14,2,0);m.castShadow=m.receiveShadow=true;root.add(m);}
  const post=H.lamp({kind:'street',height:5,reach:1.3});post.name='post';root.add(post);
  const stray=new THREE.PointLight(0xffc080,14,9);stray.name='light_a';stray.position.set(-13.3,2.2,0);root.add(stray);
  root.userData.entry={x:0,y:1.7,z:14};` };

async function open(browser, graphics) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL|lamp|light probe/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
  // What the graphics device would not draw. It says so as a warning and draws the rest: the picture is short of a
  // surface for a frame, and nothing throws.
  page.refused = [];
  page.on('console', message => { if (/GL_INVALID_OPERATION|WebGL: too many errors/.test(message.text())) page.refused.push(message.text().replace(/^\[[^\]]*\]\s*/, '').slice(0, 120)); });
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

test('a street lamp lights the ground and the air under it, not the air over it, on both renderers', { skip: !url, timeout: 300000 }, async t => {
  const browser = await launch();
  try {
    const seen = {};
    for (const graphics of ['webgpu', 'webgl']) {
      const page = await open(browser, graphics === 'webgpu' ? 'auto' : 'webgl');
      if (graphics === 'webgpu' && !await hasAdapter(page)) { t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried'); continue; }
      const result = await page.evaluate(async scene => {
        const v = window.viewer; v.describeScene(scene.brief);
        await v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind });
        await window.wait(1500); v.setTimeOfDay('night'); await window.wait(2500);
        const root = v.scene.getObjectByName('GeneratedObject'), post = root.getObjectByName('post'), light = post.getObjectByName('lamp_light');
        const fixtures = []; root.traverse(node => { if (node.userData?.fixture) fixtures.push(`${node.userData.fixture.kind}${node.userData.dressedFrom ? ' for a light' : ''}`); });
        // From low on the ground, looking up at the head of the lamp: the night sky is behind the air above and below it.
        v.camera.position.set(-1.5, .4, 9); v.controls.target.set(0, 4.6, 1.5); v.controls.update();
        await window.wait(900);
        const air = { under: [0, 3.6, 1.5], over: [0, 6.6, 1.5], aside: [-4.5, 4.4, 1.5] };
        const beam = await window.seenAt(air);
        // The same lamp drawn as one that shines all round, which is what it was before it had a beam; and with nothing
        // of it in the air at all. The sky behind is the same in all three.
        const lamps = v._levelLamps, beams = lamps.map(lamp => lamp.beam);
        lamps.forEach(lamp => { lamp.beam = null; }); await window.wait(500);
        const round = await window.seenAt(air);
        lamps.forEach((lamp, i) => { lamp.beam = beams[i]; });
        v._levelLamps = []; await window.wait(500);
        const none = await window.seenAt(air);
        v._levelLamps = lamps;
        // And the ground: under the lamp, and well away from it.
        v.camera.position.set(6, 3, 12); v.controls.target.set(0, 0, 3); v.controls.update();
        await window.wait(900);
        const ground = await window.seenAt({ pool: [0, .01, 1.5], away: [9, .01, 3] });
        return { backend: v.backend, why: v.backendWhy, fixtures, spot: light.isSpotLight, casts: light.castShadow, lands: lamps.find(lamp => lamp.light === light)?.beam?.span, beam, round, none, ground };
      }, YARD);
      assert.equal(result.backend, graphics);
      if (graphics === 'webgpu') assert.deepEqual(result.why, [], 'a level with made lamps is still drawn by nodes');
      assert.deepEqual(page.problems, []);
      // A lamp given a shadow has its map drawn by the next picture. Until it was, every surface the lamp lit read a
      // shadow with nothing behind it, and GLSL drew none of them for that picture.
      assert.deepEqual(page.refused, [], `${graphics}: the device refused to draw ${page.refused.length} times while the level's lamps were given their shadows`);
      // The light the scene left beside its wall has a sconce to come from; the lamp it asked for is as it asked.
      assert.deepEqual(result.fixtures.sort(), ['street', 'wall for a light']);
      assert.equal(result.spot, true); assert.equal(result.casts, true, 'the nearest lamp of a level casts shadows');
      // Its beam stops where it lands: about 5 m down, measured along the edge of the cone.
      assert.ok(result.lands > 5 && result.lands < 16, `the beam is ${result.lands} m long`);
      const { beam, round, none, ground } = result;
      assert.ok(ground.pool > ground.away + 12, `the ground under the lamp shows ${ground.pool.toFixed(0)}, the ground away from it ${ground.away.toFixed(0)}`);
      // The air under the head is lit; the air over it and beside it is the night it would be with no lamp there.
      assert.ok(beam.under > none.under + 6, `the air under the lamp shows ${beam.under.toFixed(0)}, and ${none.under.toFixed(0)} with no light in it`);
      assert.ok(Math.abs(beam.over - none.over) < 3, `the air over the lamp shows ${beam.over.toFixed(0)}, and ${none.over.toFixed(0)} with no light in it`);
      assert.ok(Math.abs(beam.aside - none.aside) < 3, `the air beside the lamp shows ${beam.aside.toFixed(0)}, and ${none.aside.toFixed(0)} with no light in it`);
      // Drawn as a lamp that shines all round, the same head lights the air above it: this is what the cone took away.
      assert.ok(round.over > none.over + 4, `with no beam the air over the lamp shows ${round.over.toFixed(0)} against ${none.over.toFixed(0)}: the test proves nothing`);
      seen[graphics] = { ...beam, ...ground };
      await page.close();
    }
    if (seen.webgpu && seen.webgl) for (const name of Object.keys(seen.webgl)) {
      assert.ok(Math.abs(seen.webgpu[name] - seen.webgl[name]) <= 10, `${name} is ${seen.webgpu[name].toFixed(0)} drawn by nodes and ${seen.webgl[name].toFixed(0)} drawn by GLSL`);
    }
  } finally { await browser.close(); }
});
