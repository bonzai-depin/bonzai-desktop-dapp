// A level's reflections on both renderers, in a real browser (gen3d/reflections.js).
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/reflections.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;
const M = (color, roughness = .6, metalness = 0) => `new THREE.MeshStandardMaterial({color:${color},roughness:${roughness},metalness:${metalness}})`;
const part = (name, geometry, material, [x, y, z]) => `{const m=new THREE.Mesh(${geometry},${material});m.name='${name}';m.position.set(${x},${y},${z});m.castShadow=m.receiveShadow=true;root.add(m);}`;
// A hall 16 m by 5 by 10 with a polished floor and one bright panel on its north wall, near the east end. Its player
// starts at the west end.
const HALL = { kind: 'level', brief: 'A hall with a polished floor', code: `setObjectInfo({title:'Hall',description:'A hall with a polished floor'});root.userData.worldScale=true;root.userData.atmosphere='station';root.userData.weathering=false;
  ${part('floor', 'new THREE.BoxGeometry(16,.2,10)', M('0x8a8f96', .06, 1), [0, -.1, 0])}
  ${part('ceiling', 'new THREE.BoxGeometry(16,.2,10)', M('0x9a9a9a', .9), [0, 5.1, 0])}
  ${part('north', 'new THREE.BoxGeometry(16,5,.2)', M('0x70757c', .9), [0, 2.5, -5.1])}
  ${part('south', 'new THREE.BoxGeometry(16,5,.2)', M('0x70757c', .9), [0, 2.5, 5.1])}
  ${part('west', 'new THREE.BoxGeometry(.2,5,10)', M('0x70757c', .9), [-8.1, 2.5, 0])}
  ${part('east', 'new THREE.BoxGeometry(.2,5,10)', M('0x70757c', .9), [8.1, 2.5, 0])}
  ${part('panel', 'new THREE.BoxGeometry(1.6,1.2,.1)', 'new THREE.MeshStandardMaterial({color:0x111111,emissive:0xff7a20,emissiveIntensity:9})', [5, 1.6, -4.95])}
  const lamp=new THREE.PointLight(0xfff0dd,40,30);lamp.position.set(0,4.4,0);root.add(lamp);
  root.userData.entry={x:-5,y:1.7,z:2};` };

async function open(browser, graphics) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL|Reflections|light probe/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:700px"></div></body></html>');
  await page.evaluate(async ([graphics, servedDeps]) => {
    const source = await fetch('/src/components/ThreeViewer.vue').then(r => r.text()), runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp } = await import(runtime), { default: Viewer } = await import('/src/components/ThreeViewer.vue');
    window.normalize = (await import('/src/components/Generative3D.vue')).normalizeLLMCode;
    window.viewer = createApp(Viewer, { enablePhysics: false, graphics }).mount('#app');
    window.wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    // The mean colour of the frame around one point of the level, as the person sees it.
    window.seenAt = async point => {
      const v = window.viewer, { Vector3 } = await import(`/node_modules/.vite/deps/three.js?v=${servedDeps}`);
      const on = new Vector3(...point).project(v.camera);
      const shot = v.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 1100 });
      const picture = new Image(); picture.src = shot.dataUrl; await picture.decode();
      const canvas = document.createElement('canvas'); canvas.width = picture.naturalWidth; canvas.height = picture.naturalHeight;
      const pen = canvas.getContext('2d'); pen.drawImage(picture, 0, 0);
      const data = pen.getImageData(Math.round((on.x * .5 + .5) * canvas.width) - 4, Math.round((-on.y * .5 + .5) * canvas.height) - 4, 9, 9).data;
      let sum = 0; for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
      return sum / (81 * 3);
    };
  }, [graphics, await servedDepsVersion(url)]);
  await page.waitForFunction(() => window.viewer?.isReady, { timeout: 60000 });
  return page;
}
const hasAdapter = page => page.evaluate(async () => { try { const found = navigator.gpu && await navigator.gpu.requestAdapter(); return !!found && !(found.info?.isFallbackAdapter ?? found.isFallbackAdapter); } catch { return false; } });
const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] }).then((browser) => guardLocalServers(browser));

for (const graphics of ['webgpu', 'webgl']) {
  test(`a lamp mirrored in a polished floor stays under the lamp, and the picture follows a walk (${graphics})`, { skip: !url, timeout: 240000 }, async t => {
    const browser = await launch();
    try {
      const page = await open(browser, graphics === 'webgpu' ? 'auto' : 'webgl');
      if (graphics === 'webgpu' && !await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
      const seen = await page.evaluate(async scene => {
        const v = window.viewer; v.describeScene(scene.brief);
        await v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind });
        await window.wait(2500);
        const mirror = v._reflections, start = mirror?.held && [...mirror.held.at], room = mirror?.held?.room;
        // Seen from the west end, looking at the floor under the panel. The panel's image in a flat mirror stands as
        // far below the floor as the panel is above it.
        v.camera.position.set(-6.5, 2.2, 1.5); v.controls.target.set(4, 0, -2.5); v.controls.update();
        await window.wait(1500);
        const image = [5, -1.6, -4.95], stayed = mirror?.held && [...mirror.held.at];
        const bent = await window.seenAt(image);
        mirror.bend(false); await window.wait(300);
        const sliding = await window.seenAt(image);
        mirror.bend(true);
        // Someone walks to the east end: the picture is taken again there, and the image is still under the panel.
        v._reflectionPlace = () => ({ at: [6, 1.7, 3], stands: true });
        await window.wait(2500);
        const walked = [...mirror.held.at], after = await window.seenAt(image);
        let dressed = 0; v.scene.getObjectByName('GeneratedObject').traverse(node => { if (node.isMesh && node.material?.envNode) dressed++; });
        return { backend: v.backend, why: v.backendWhy, environment: v.scene.environment === mirror.texture, start, room, stayed, bent, sliding, walked, after, dressed, taking: mirror.taking, fading: mirror.fading };
      }, HALL);
      assert.equal(seen.backend, graphics);
      if (graphics === 'webgpu') assert.deepEqual(seen.why, [], 'a level with bent reflections is still drawn by nodes');
      assert.deepEqual(page.problems, []);
      // The level is lit by one picture of itself, taken where its player starts and bent to the hall's walls.
      assert.equal(seen.environment, true);
      assert.deepEqual(seen.start, [-5, 1.7, 2]);
      assert.deepEqual(seen.room.open, [false, false, false, false, false, false]);
      assert.ok(Math.abs(seen.room.min[0] + 8) < .6 && Math.abs(seen.room.max[0] - 8) < .6 && Math.abs(seen.room.min[1]) < .4);
      assert.ok(seen.dressed >= 7, `only ${seen.dressed} surfaces were bent to the room`);
      // Seen from the air, it keeps that picture: a camera turned by hand stands nowhere.
      assert.deepEqual(seen.stayed, [-5, 1.7, 2]);
      // The panel's image is where a mirror would put it. Unbent, the same floor shows something else there: the
      // reflection has slid away with the camera.
      assert.ok(seen.bent > 150, `the floor under the panel shows ${seen.bent.toFixed(0)} of 255 where its image should be`);
      assert.ok(seen.sliding < 80, `with no bend the image is still there (${seen.sliding.toFixed(0)}): the test proves nothing`);
      // After the walk the picture is another one, taken at the far end, and the image has not moved.
      assert.deepEqual(seen.walked, [6, 1.7, 3]);
      assert.equal(seen.taking, false); assert.equal(seen.fading, false);
      assert.ok(seen.after > 150, `after the walk the image is gone from under the panel (${seen.after.toFixed(0)})`);
    } finally { await browser.close(); }
  });
}
