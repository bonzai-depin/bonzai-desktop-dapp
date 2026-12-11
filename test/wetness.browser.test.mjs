// Rain on a street on both renderers, in a real browser (gen3d/wetness.js).
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/wetness.browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;
const M = (color, roughness = .6, metalness = 0) => `new THREE.MeshStandardMaterial({color:${color},roughness:${roughness},metalness:${metalness}})`;
const part = (name, geometry, material, [x, y, z]) => `{const m=new THREE.Mesh(${geometry},${material});m.name='${name}';m.position.set(${x},${y},${z});m.castShadow=m.receiveShadow=true;root.add(m);}`;
// A street between two rows of houses: a cambered road with kerbs and pavements, a canopy over part of it, and a sign.
const STREET = { kind: 'level', brief: 'A street with a canopy', code: `setObjectInfo({title:'Street',description:'A street with a canopy'});root.userData.worldScale=true;root.userData.weathering=false;
  ${part('ground', 'new THREE.BoxGeometry(80,2,80)', M('0x6f6a60', .92), [0, -1.02, 0])}
  {const across=[-3.5,-2.6,-1.75,-.9,0,.9,1.75,2.6,3.5],rows=41,length=60,positions=[],indices=[];
   for(let r=0;r<rows;r++)for(const x of across)positions.push(x,.07*(1-(x/3.5)**2),-length/2+r*length/(rows-1));
   for(let r=0;r+1<rows;r++)for(let c=0;c+1<across.length;c++){const a=r*across.length+c,b=a+1,d=a+across.length,e=d+1;indices.push(a,d,b,b,d,e);}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();
   const road=new THREE.Mesh(g,${M('0x3a3b3f', .9)});road.name='road';road.receiveShadow=true;root.add(road);}
  ${part('kerb_west', 'new THREE.BoxGeometry(.3,.14,60)', M('0x8d8a84', .85), [-3.65, .07, 0])}
  ${part('kerb_east', 'new THREE.BoxGeometry(.3,.14,60)', M('0x8d8a84', .85), [3.65, .07, 0])}
  ${part('pavement_west', 'new THREE.BoxGeometry(4,.14,60)', M('0x9a968c', .9), [-5.8, .07, 0])}
  ${part('pavement_east', 'new THREE.BoxGeometry(4,.14,60)', M('0x9a968c', .9), [5.8, .07, 0])}
  ${part('house_west', 'new THREE.BoxGeometry(8,9,50)', M('0xb9a58a', .9), [-11.8, 4.5, 0])}
  ${part('house_east', 'new THREE.BoxGeometry(8,9,50)', M('0xa9b0b8', .9), [11.8, 4.5, 0])}
  ${part('canopy', 'new THREE.BoxGeometry(11,.3,9)', M('0x5a3a2a', .8), [2.2, 3.4, 6])}
  ${part('sign', 'new THREE.BoxGeometry(2.2,1,.12)', 'new THREE.MeshStandardMaterial({color:0x111111,emissive:0x3fd0ff,emissiveIntensity:6})', [-7.5, 3.2, -6])}
  root.userData.entry={x:0,y:1.7,z:16};` };

async function open(browser, graphics) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL|surveyed|light probe/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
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

test('rain wets what it reaches, pools in the gutters and leaves the ground under a canopy dry, on both renderers', { skip: !url, timeout: 300000 }, async t => {
  const browser = await launch();
  try {
    const seen = {};
    for (const graphics of ['webgpu', 'webgl']) {
      const page = await open(browser, graphics === 'webgpu' ? 'auto' : 'webgl');
      if (graphics === 'webgpu' && !await hasAdapter(page)) { t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried'); continue; }
      const result = await page.evaluate(async scene => {
        const v = window.viewer; v.describeScene(scene.brief);
        await v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind });
        await window.wait(2500);
        // Standing in the road, looking along it under the canopy.
        v.camera.position.set(1.2, 1.7, 22); v.controls.target.set(-1.5, .2, 2); v.controls.update();
        await window.wait(600);
        const points = { crown: [0, .07, 12], gutter: [-3.3, .01, 12], pavement: [-5.8, .14, 12], sheltered: [1.5, .06, 6], shelteredPavement: [5.5, .14, 6] };
        const road = v.scene.getObjectByName('road'), before = !!road.geometry.getAttribute('wetLow');
        const dry = await window.seenAt(points);
        // A downpour, hurried along until the gutters have filled: the light is left as it was, so that only the water
        // changes the picture.
        const rain = v._wet.rain;
        v._wet.rain = (hard, dt, time) => rain(1, 60, time);
        for (let i = 0; i < 100 && v._wet.pool < 1; i++) await window.wait(100);
        await window.wait(400);
        const wet = await window.seenAt(points);
        return { backend: v.backend, why: v.backendWhy, before, told: !!road.geometry.getAttribute('wetLow'), film: v._wet.film, pool: v._wet.pool, dry, wet };
      }, STREET);
      assert.equal(result.backend, graphics);
      if (graphics === 'webgpu') assert.deepEqual(result.why, [], 'a level that takes the rain is still drawn by nodes');
      assert.deepEqual(page.problems, []);
      // The ground is surveyed for hollows when it first rains, not before: most scenes never see a drop.
      assert.equal(result.before, false); assert.equal(result.told, true);
      assert.equal(result.film, 1); assert.equal(result.pool, 1);
      const { dry, wet } = result;
      // Dry, a road is one grey from kerb to kerb.
      assert.ok(Math.abs(dry.crown - dry.gutter) < 6, `dry, the gutter (${dry.gutter.toFixed(0)}) already differs from the crown (${dry.crown.toFixed(0)})`);
      // Rain darkens the stone and tarmac it reaches.
      assert.ok(wet.pavement < dry.pavement * .9, `the pavement went from ${dry.pavement.toFixed(0)} to ${wet.pavement.toFixed(0)}`);
      assert.ok(wet.crown < dry.crown * .9, `the crown of the road went from ${dry.crown.toFixed(0)} to ${wet.crown.toFixed(0)}`);
      // Water stands in the gutter and mirrors the houses; the crown it ran off is only wet.
      assert.ok(wet.gutter > wet.crown + 6, `the gutter (${wet.gutter.toFixed(0)}) shows no more than the crown (${wet.crown.toFixed(0)})`);
      // Under the canopy nothing changed: the same road, the same pavement, as dry as before.
      assert.ok(Math.abs(wet.sheltered - dry.sheltered) < 4, `the road under the canopy went from ${dry.sheltered.toFixed(0)} to ${wet.sheltered.toFixed(0)}`);
      assert.ok(Math.abs(wet.shelteredPavement - dry.shelteredPavement) < 4, `the pavement under the canopy went from ${dry.shelteredPavement.toFixed(0)} to ${wet.shelteredPavement.toFixed(0)}`);
      seen[graphics] = wet;
      await page.close();
    }
    // A person must not be able to tell which renderer drew the wet street.
    if (seen.webgpu && seen.webgl) for (const name of Object.keys(seen.webgl)) {
      assert.ok(Math.abs(seen.webgpu[name] - seen.webgl[name]) <= 10, `${name} is ${seen.webgpu[name].toFixed(0)} drawn by nodes and ${seen.webgl[name].toFixed(0)} drawn by GLSL`);
    }
  } finally { await browser.close(); }
});
