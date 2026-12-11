// The 3D viewer on its two renderers, in a real browser: WebGPU drawing nodes and WebGL drawing GLSL.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/gpu-rendering.browser.test.mjs
// Tests that need a WebGPU adapter are skipped, with a note, on a machine that has none.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { starved } from './helpers/shader-branches.mjs';

const url = process.env.BONZAI_UI_URL;
const M = (color, roughness = .6, metalness = 0) => `new THREE.MeshStandardMaterial({color:${color},roughness:${roughness},metalness:${metalness}})`;
const part = (name, geometry, material, [x, y, z]) => `{const m=new THREE.Mesh(${geometry},${material});m.name='${name}';m.position.set(${x},${y},${z});m.castShadow=m.receiveShadow=true;root.add(m);}`;

const SCENES = {
  // Worn surfaces, a polished ball for the lights to show in, and a matte one: wear, reflections, bloom and shadows.
  object: { kind: 'object', brief: 'A crate, two balls and a post', code: `setObjectInfo({title:'Things',description:'A crate, two balls and a post'});
    ${part('crate', 'new THREE.BoxGeometry(1,1,1)', M('0xb8864b', .8), [-1.2, .5, 0])}
    ${part('steel_ball', 'new THREE.SphereGeometry(.45,48,32)', M('0xc8ccd2', .08, 1), [0, .45, .4])}
    ${part('clay_ball', 'new THREE.SphereGeometry(.4,48,32)', M('0xb04030', .5), [.2, .4, -.9])}
    ${part('post', 'new THREE.CylinderGeometry(.12,.12,1.8,24)', M('0xd9d2c4', .7), [1.2, .9, 0])}` },
  // Two crates with nothing to tell their materials apart: one shader to the node renderer.
  twins: { kind: 'object', brief: 'Two crates', code: `setObjectInfo({title:'Twins',description:'Two crates alike'});
    ${part('left_crate', 'new THREE.BoxGeometry(1,1,1)', M('0xb8864b', .8), [-.8, .5, 0])}
    ${part('right_crate', 'new THREE.BoxGeometry(1,1,1)', M('0xb8864b', .8), [.8, .5, 0])}` },
  // Ground that is varied, a cliff and a hut that are worn, sky, clouds, haze and the sun's shadows.
  level: { kind: 'level', brief: 'A meadow under a rock outcrop', code: `setObjectInfo({title:'Meadow',description:'A meadow under a rock outcrop'});root.userData.worldScale=true;
    ${part('ground', 'new THREE.BoxGeometry(120,3,120)', M('0x4a7a3a', .95), [0, -1.5, 0])}
    ${part('cliff', 'new THREE.BoxGeometry(60,10,20)', M('0x7a7468', .95), [0, 5, -40])}
    ${part('hut', 'new THREE.BoxGeometry(6,4,5)', M('0xb9a58a', .95), [-10, 2, 10])}
    root.userData.entry={x:0,y:1.7,z:40};` },
  // What the engine makes of a plain scene: scanned ground with relief, a cliff, a road, a pond turned into water, and
  // trees that move in the wind and cast leaf-shaped shadows.
  village: { kind: 'level', brief: 'A quarry town under a cliff', code: `setObjectInfo({title:'Quarry town',description:'A town under a cliff'});root.userData.worldScale=true;
    ${part('ground', 'new THREE.BoxGeometry(180,3,150)', M('0x4a7a3a', .95), [0, -1.5, 0])}
    ${part('cliff', 'new THREE.BoxGeometry(110,12,30)', M('0x7a7468', .95), [0, 6, -55])}
    ${part('main_street', 'new THREE.BoxGeometry(8,.1,90)', M('0x33343a', .95), [40, .05, 10])}
    ${part('hut', 'new THREE.BoxGeometry(6,4,5)', M('0xb9a58a', .95), [-10, 2, 10])}
    ${part('pond_water', 'new THREE.CylinderGeometry(9,9,.1,40)', 'new THREE.MeshStandardMaterial({color:0x2f6fa8,roughness:.1})', [-40, .06, 25])}
    root.add(H.trees('broadleaf',[[-50,0,30],[-30,0,-12],[10,0,50]],{height:8}));
    root.userData.entry={x:0,y:1.7,z:40};` },
  // A lamp that starts dark, beside something for it to light.
  lamp: { kind: 'object', brief: 'A lamp by a block', code: `setObjectInfo({title:'Lamp',description:'A lamp by a block'});
    ${part('block', 'new THREE.BoxGeometry(1.2,1.2,1.2)', M('0xb0b0b0', .8), [0, .6, 0])}
    const lamp=new THREE.PointLight(0xffd0a0,0,12);lamp.name='lamp';lamp.position.set(.4,1.6,1.8);root.add(lamp);` },
  // A doll's house room with one wall open, and something standing in it: a place the sky does not reach.
  room: { kind: 'object', brief: 'A doll house room', code: `setObjectInfo({title:'Room',description:'A doll house room with one wall open'});root.userData.weathering=false;
    ${part('floor', 'new THREE.BoxGeometry(2,.06,2)', M('0xc9b79a', .8), [0, .03, 0])}
    ${part('roof', 'new THREE.BoxGeometry(2,.06,2)', M('0xe8e6e0', .8), [0, 1.43, 0])}
    ${part('back', 'new THREE.BoxGeometry(2,1.4,.06)', M('0xe8e6e0', .8), [0, .7, -.97])}
    ${part('left', 'new THREE.BoxGeometry(.06,1.4,2)', M('0xe8e6e0', .8), [-.97, .7, 0])}
    ${part('right', 'new THREE.BoxGeometry(.06,1.4,2)', M('0xe8e6e0', .8), [.97, .7, 0])}
    ${part('chest', 'new THREE.BoxGeometry(.6,.4,.5)', M('0x8060c0', .7), [.4, .26, -.5])}` },
  // A stone basin of clear water with pebbles in it, on the studio floor.
  basin: { kind: 'object', brief: 'A stone basin full of clear water', code: `setObjectInfo({title:'Stone basin',description:'A stone basin full of clear water'});root.userData.weathering=false;
    {const wall=new THREE.Mesh(new THREE.CylinderGeometry(1.1,1,.6,48,1,true),new THREE.MeshStandardMaterial({color:0x8d8a84,roughness:.9,side:THREE.DoubleSide}));wall.name='wall';wall.position.y=.3;root.add(wall);}
    ${part('base', 'new THREE.CylinderGeometry(1,1,.12,48)', M('0x7d7a74', .9), [0, .06, 0])}
    for(const [x,z,s] of [[.3,.2,.14],[-.4,.1,.1],[.1,-.5,.12]]){const pebble=new THREE.Mesh(new THREE.SphereGeometry(s,16,12),${M('0xc9b38a', .8)});pebble.position.set(x,.16,z);pebble.scale.y=.6;root.add(pebble);}
    root.add(FLUID.basinWater({radius:1.02,y:.48,depth:.36}));` },
  // Cut stones and a prism over bright and dark bars, beside a flask of something to drink.
  stones: { kind: 'object', brief: 'Cut gemstones on a dark tray', code: `setObjectInfo({title:'Gems',description:'Cut gemstones on a dark tray'});root.userData.weathering=false;
    ${part('tray', 'new THREE.BoxGeometry(3,.06,1.8)', M('0x202226', .5), [0, .03, 0])}
    for(let i=0;i<16;i++){const bar=new THREE.Mesh(new THREE.BoxGeometry(.07,1,.04),new THREE.MeshBasicMaterial({color:i%2?0xffffff:0x050505}));bar.position.set(-1.1+i*.14,.55,-.5);root.add(bar);}
    ${part('diamond', 'new THREE.IcosahedronGeometry(.28,0)', 'MAT.diamond', [-.8, .36, 0])}
    ${part('ruby', 'new THREE.OctahedronGeometry(.28,0)', 'MAT.ruby', [-.1, .36, 0])}
    ${part('prism', 'new THREE.CylinderGeometry(.3,.3,.7,3)', 'new THREE.MeshPhysicalMaterial({color:0xffffff,transmission:1,roughness:0,ior:1.5,thickness:.4})', [.6, .4, 0])}
    ${part('potion', 'new THREE.SphereGeometry(.2,32,16)', 'new THREE.MeshPhysicalMaterial({color:0x40c080,transmission:.9,roughness:.05,ior:1.5,thickness:.3,transparent:true})', [1.15, .26, .3])}` },
  // A street that takes everything the engine lays on a level: shade, rain, rooms behind its windows, lamps, and
  // reflections taken where its visitor stands.
  street: { kind: 'level', brief: 'A street between two rows of houses', code: `setObjectInfo({title:'Street',description:'A street between two rows of houses'});root.userData.worldScale=true;root.userData.weathering=false;
    ${part('ground', 'new THREE.BoxGeometry(60,2,60)', M('0x6f6a60', .92), [0, -1.02, 0])}
    ${part('road', 'new THREE.BoxGeometry(7,.1,50)', M('0x3a3b3f', .9), [0, .05, 0])}
    ${part('house_west', 'new THREE.BoxGeometry(8,9,40)', M('0xb9a58a', .9), [-9.5, 4.5, 0])}
    ${part('house_east', 'new THREE.BoxGeometry(8,9,40)', M('0xa9b0b8', .9), [9.5, 4.5, 0])}
    for(const z of [-10,0,10]){const w=H.window({width:1.4,height:1.6});w.position.set(-5.49,2.4,z);w.rotation.y=Math.PI/2;root.add(w);}
    {const post=H.lamp({kind:'street',height:5});post.position.set(4,.1,4);post.rotation.y=-Math.PI/2;root.add(post);}
    root.userData.entry={x:0,y:1.7,z:14};` },
  blocks: { kind: 'level', brief: 'A voxel keep on a chequered green', code: `setObjectInfo({title:'Voxel keep',description:'A voxel keep on a chequered green'});root.userData.worldScale=true;
    const palette=[0x8a8a8a,0x6f6f78,0x5a9a3a,0x8a6a4a];
    const put=(x,y,z,c)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:palette[c],roughness:.9}));b.position.set(x,y+.5,z);b.castShadow=b.receiveShadow=true;b.name='block_'+x+'_'+y+'_'+z;root.add(b);};
    for(let x=-8;x<=8;x++)for(let z=-8;z<=8;z++)put(x,0,z,(x+z)&1?2:3);
    for(let y=1;y<=6;y++)for(let x=-4;x<=4;x++)for(let z=-4;z<=4;z++){if(Math.abs(x)!==4&&Math.abs(z)!==4)continue;if(z===4&&Math.abs(x)<=1&&y<=3)continue;put(x,y,z,(x+y+z)&1?0:1);}
    for(let x=-4;x<=4;x+=2)for(let z=-4;z<=4;z+=2)if(Math.abs(x)===4||Math.abs(z)===4)put(x,7,z,0);
    root.userData.entry={x:0,y:1.7,z:14};` },
  // A shader of the scene's own, in plain sight in its source.
  ownShader: { kind: 'object', brief: 'A striped ball', code: `setObjectInfo({title:'Stripes',description:'A striped ball'});
    const stripes=new THREE.ShaderMaterial({vertexShader:'varying vec3 at;void main(){at=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'varying vec3 at;void main(){gl_FragColor=vec4(vec3(step(.5,fract(at.y*6.0))),1.0);}'});
    ${part('striped_ball', 'new THREE.SphereGeometry(.6,32,24)', 'stripes', [0, .6, 0])}` },
  // The same shader reached in a way the source does not show: only the built scene gives it away.
  hiddenShader: { kind: 'object', brief: 'A striped ball', code: `setObjectInfo({title:'Stripes',description:'A striped ball'});
    const Kind=THREE[['Shader','Material'].join('')];
    const stripes=new Kind({['vertex'+'Shader']:'varying vec3 at;void main(){at=position;'+'gl_'+'Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',['fragment'+'Shader']:'varying vec3 at;void main(){'+'gl_'+'FragColor=vec4(vec3(step(.5,fract(at.y*6.0))),1.0);}'});
    ${part('striped_ball', 'new THREE.SphereGeometry(.6,32,24)', 'stripes', [0, .6, 0])}` },
};

async function open(browser, props = {}, prepare = null) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL|BVH/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:700px"></div></body></html>');
  // Every graphics device the page is given is counted, and what it complains of is kept: a texture drawn from after
  // it was destroyed is said by the device, not thrown to the page.
  await page.evaluate(() => {
    window.__gpu = []; window.__devices = 0;
    if (typeof GPUAdapter === 'undefined') return;
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...given) {
      const device = await request.apply(this, given); window.__devices++;
      device.addEventListener('uncapturederror', event => window.__gpu.push(String(event.error?.message || event.error).split('\n')[0].slice(0, 200)));
      return device;
    };
  });
  if (prepare) await page.evaluate(prepare);
  await page.evaluate(async props => {
    const source = await fetch('/src/components/ThreeViewer.vue').then(r => r.text()), runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp } = await import(runtime), { default: Viewer } = await import('/src/components/ThreeViewer.vue');
    window.normalize = (await import('/src/components/Generative3D.vue')).normalizeLLMCode;
    window.viewer = createApp(Viewer, { enablePhysics: false, ...props }).mount('#app');
    // The frame as the person sees it, as an 8 by 8 grid of mean colours.
    window.frame = async () => {
      const shot = window.viewer.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 256 });
      const image = new Image(); image.src = shot.dataUrl; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
      const pen = canvas.getContext('2d'); pen.imageSmoothingQuality = 'high'; pen.drawImage(image, 0, 0, 8, 8);
      return [...pen.getImageData(0, 0, 8, 8).data].filter((_, i) => i % 4 !== 3);
    };
    window.shown = async (scene, wait = 2500) => {
      const v = window.viewer; v.describeScene(scene.brief);
      await v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind });
      await new Promise(resolve => setTimeout(resolve, wait));
      const root = v.scene.getObjectByName('GeneratedObject'); let meshes = 0;
      root?.traverse(node => { if (node.isMesh && node.visible) meshes++; });
      return { backend: v.backend, why: v.backendWhy, nodes: !!v.renderer.backend?.isWebGPUBackend, meshes, frame: await window.frame() };
    };
  }, props);
  await page.waitForFunction(() => window.viewer?.isReady, { timeout: 60000 });
  return page;
}

const hasAdapter = page => page.evaluate(async () => { try { const found = navigator.gpu && await navigator.gpu.requestAdapter(); return !!found && !(found.info?.isFallbackAdapter ?? found.isFallbackAdapter); } catch { return false; } });
// How far two frames are apart: the largest difference of the whole picture's mean colour, and of any one cell's.
function apart(a, b) {
  const mean = [0, 1, 2].map(c => Math.abs(a.filter((_, i) => i % 3 === c).reduce((s, x) => s + x, 0) - b.filter((_, i) => i % 3 === c).reduce((s, x) => s + x, 0)) / 64);
  return { overall: Math.max(...mean), cell: Math.max(...a.map((value, i) => Math.abs(value - b[i]))) };
}
const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] }).then((browser) => guardLocalServers(browser));

const CALLED = { object: 'an object', level: 'a level', village: 'a village with water and trees' };
for (const [name, props] of [['object', {}], ['object', { presentation: 'studio' }], ['level', {}], ['village', {}]]) {
  const where = props.presentation ? ' in the studio' : '';
  test(`nodes draw ${CALLED[name]}${where} as GLSL does`, { skip: !url, timeout: 240000 }, async t => {
    const browser = await launch();
    try {
      const nodes = await open(browser, { graphics: 'auto', ...props });
      if (!await hasAdapter(nodes)) return t.skip('this machine has no WebGPU adapter');
      const wait = name === 'village' ? 5000 : 2500;
      const drawn = await nodes.evaluate(([scene, wait]) => window.shown(scene, wait), [SCENES[name], wait]);
      // Asked to choose, the viewer gives a scene with no GLSL of its own to the node renderer, with nothing left over.
      assert.equal(drawn.backend, 'webgpu');
      assert.equal(drawn.nodes, true);
      assert.deepEqual(drawn.why, []);
      assert.deepEqual(nodes.problems, []);

      const glsl = await open(browser, { graphics: 'webgl', ...props });
      const before = await glsl.evaluate(([scene, wait]) => window.shown(scene, wait), [SCENES[name], wait]);
      assert.equal(before.backend, 'webgl');
      assert.equal(drawn.meshes, before.meshes);
      // A person must not be able to tell which renderer drew the scene: wear, light, shadow, haze and bloom agree.
      const gap = apart(drawn.frame, before.frame);
      assert.ok(gap.overall <= 3, `the frames differ by ${gap.overall.toFixed(1)} of 255 overall`);
      assert.ok(gap.cell <= 12, `one part of the frame differs by ${gap.cell} of 255`);
      // And it is a picture, not a blank or black frame.
      const spread = Math.max(...drawn.frame) - Math.min(...drawn.frame);
      assert.ok(spread > 40, `the node frame is nearly flat (${spread})`);
    } finally { await browser.close(); }
  });
}

// What is done to a finished scene, on each renderer in turn. `each` is given the page and the renderer's name.
async function onBoth(t, each) {
  const browser = await launch();
  try {
    const out = {};
    for (const graphics of ['webgpu', 'webgl']) {
      const page = await open(browser, { graphics });
      if (graphics === 'webgpu' && !await hasAdapter(page)) { t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried'); continue; }
      out[graphics] = await each(page, graphics);
      assert.deepEqual(page.problems, [], graphics);
      assert.deepEqual(await gpuSaid(page), [], graphics);
    }
    return out;
  } finally { await browser.close(); }
}
const gpuSaid = page => page.evaluate(() => [...new Set(window.__gpu)]);
const agree = (frames, overall = 3, cell = 12) => {
  if (!frames.webgpu) return;
  const gap = apart(frames.webgpu, frames.webgl);
  assert.ok(gap.overall <= overall, `the renderers differ by ${gap.overall.toFixed(1)} of 255 overall`);
  assert.ok(gap.cell <= cell, `one part of the frame differs by ${gap.cell} of 255 between the renderers`);
};

test('a place the sky does not reach is darker for it, on both renderers alike', { skip: !url, timeout: 300000 }, async t => {
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const lit = await window.shown({ ...scene, code: `${scene.code}root.userData.shade=false;` }, 2000);
    const shaded = await window.shown(scene, 2000), v = window.viewer;
    // Places on the built room, wherever the viewer stood it: just off the floor, the back wall and the roof.
    const at = (name, x, y, z) => { const mesh = v.scene.getObjectByName(name); return mesh.localToWorld(mesh.position.clone().set(x, y, z)).toArray(); };
    const seen = { inside: v._shade.seen(at('floor', 0, .031, -.3), [0, 1, 0]), wall: v._shade.seen(at('back', 0, 0, .031), [0, 0, 1]), roof: v._shade.seen(at('roof', 0, .031, 0), [0, 1, 0]), amount: v._shade.amount };
    return { backend: shaded.backend, lit: lit.frame, shaded: shaded.frame, seen };
  }, SCENES.room));
  for (const [graphics, { backend, lit, shaded, seen }] of Object.entries(drawn)) {
    assert.equal(backend, graphics);
    // The floor and back wall of the room see little of the sky; its roof sees all of it.
    assert.ok(seen.inside < .4 && seen.wall < .5, `${graphics}: inside ${seen.inside.toFixed(2)}, wall ${seen.wall.toFixed(2)}`);
    assert.ok(seen.roof > .95);
    assert.ok(seen.amount > .5);
    // And it shows: the part of the picture that changed most went darker, by a margin nobody would miss.
    const change = shaded.map((value, i) => value - lit[i]), most = Math.min(...change);
    assert.ok(most <= -18, `${graphics}: the darkest change is ${most}`);
    assert.ok(Math.max(...change) <= 6, `${graphics}: something grew brighter by ${Math.max(...change)}`);
  }
  agree({ webgpu: drawn.webgpu?.shaded, webgl: drawn.webgl.shaded });
});

test('water and what is seen through it look as they did; the floor a basin stands on is shaded round it', { skip: !url, timeout: 300000 }, async t => {
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const v = window.viewer, out = {};
    // The viewer turns an object slowly while it is shown, and eases to a stop. The two pictures are compared place by
    // place, so it is held still, and the second is taken from where the first was.
    v.controls.autoRotate = false; v.controls.enableDamping = false; v.controls.update();
    // The first time a page compiles the water's shader, a graphics driver may round the sines its ripples are made of
    // differently from every time after (Apple's Metal does), and the ripples fall elsewhere. The two pictures compared
    // are therefore both drawn after a first one that is not.
    await window.shown(scene, 1500);
    let held = null;
    for (const [label, code] of [['lit', `${scene.code}root.userData.shade=false;`], ['shaded', scene.code]]) {
      await window.shown({ ...scene, code }, 2000);
      held ??= { eye: v.camera.position.clone(), target: v.controls.target.clone() };
      v.camera.position.copy(held.eye); v.controls.target.copy(held.target); v.controls.update();
      // Water moves: both pictures are taken at the same moment of it.
      if (v._waterPass) Object.defineProperty(v._waterPass, 'time', { get: () => 5, set() {}, configurable: true });
      await new Promise(resolve => setTimeout(resolve, 400));
      const base = v.scene.getObjectByName('base'), place = (x, y, z) => base.localToWorld(base.position.clone().set(x, y - .06, z));
      const eye = base.worldToLocal(v.camera.position.clone()), turn = Math.atan2(eye.z, eye.x);
      const shot = v.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 512 }), image = new Image();
      image.src = shot.dataUrl; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0);
      // The mean colour of the picture around a place in the scene.
      const colour = point => {
        const p = point.project(v.camera), data = pen.getImageData(Math.round((p.x * .5 + .5) * image.width) - 2, Math.round((1 - (p.y * .5 + .5)) * image.height) - 2, 5, 5).data, sum = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c] / 25;
        return sum;
      };
      out[label] = {
        // On the water over the bed and over a pebble, at the foot of the basin on the side seen, and well out from it.
        water: [[0, 0], [.5, 0], [0, .5], [-.5, 0], [0, -.5], [.3, .2]].map(([x, z]) => colour(place(x, .48, z))),
        foot: [-.5, 0, .5].map(by => colour(place(Math.cos(turn + by) * 1.12, 0, Math.sin(turn + by) * 1.12))),
        away: [-.5, 0, .5].map(by => colour(place(Math.cos(turn + by) * 1.6, 0, Math.sin(turn + by) * 1.6))),
        frame: await window.frame(), backend: v.backend, waters: !!v._shade?.watered, eye: v.camera.position.toArray().map(value => Math.round(value * 1000)),
      };
    }
    return out;
  }, SCENES.basin));
  for (const [graphics, { lit, shaded }] of Object.entries(drawn)) {
    assert.equal(shaded.backend, graphics);
    assert.equal(shaded.waters, true, 'the water was found');
    assert.deepEqual(shaded.eye, lit.eye, 'both pictures are taken from the same place');
    // The water, the bed and the pebbles under it: nothing of the shade is laid on them.
    shaded.water.forEach((colour, i) => colour.forEach((value, c) => assert.ok(Math.abs(value - lit.water[i][c]) <= 2, `${graphics}: the water changed by ${(value - lit.water[i][c]).toFixed(1)} at place ${i}`)));
    // The floor is the viewer's, and dry: it is darker at the foot of the basin, and less so a step out.
    shaded.foot.forEach((colour, i) => {
      const atFoot = lit.foot[i][2] - colour[2], out = lit.away[i][2] - shaded.away[i][2];
      assert.ok(atFoot >= 10, `${graphics}: the floor at the foot of the basin is darker by ${atFoot.toFixed(1)} only`);
      assert.ok(out >= 0 && out < atFoot, `${graphics}: a step out it is darker by ${out.toFixed(1)}, at the foot by ${atFoot.toFixed(1)}`);
    });
  }
  agree({ webgpu: drawn.webgpu?.shaded.frame, webgl: drawn.webgl.shaded.frame });
});

test('a cut stone is given its depth and fire, a drink is left alone, and both renderers show the same', { skip: !url, timeout: 300000 }, async t => {
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const shown = await window.shown(scene, 2500), root = window.viewer.scene.getObjectByName('GeneratedObject'), kept = {};
    root.traverse(node => { if (node.isMesh && node.material.transmission > 0) kept[node.name] = { thickness: node.material.thickness, dispersion: node.material.dispersion, blended: node.material.transparent }; });
    return { backend: shown.backend, frame: shown.frame, kept };
  }, SCENES.stones));
  for (const [graphics, { backend, kept }] of Object.entries(drawn)) {
    assert.equal(backend, graphics);
    // A preset stone had no depth, so nothing bent in it; now it has half its own, and a diamond more fire than a ruby.
    for (const name of ['diamond', 'ruby']) assert.ok(kept[name].thickness > .1 && kept[name].thickness < .4, `${graphics} ${name}: thickness ${kept[name].thickness}`);
    assert.ok(kept.diamond.dispersion > kept.ruby.dispersion && kept.ruby.dispersion > .5);
    assert.ok(kept.prism.dispersion > .9 && kept.prism.thickness === .4);
    // Blended, a dispersing stone is drawn with coloured outlines by the node renderer.
    for (const name of ['diamond', 'ruby', 'prism']) assert.equal(kept[name].blended, false, `${graphics} ${name}`);
    assert.deepEqual(kept.potion, { thickness: .3, dispersion: 0, blended: true });
  }
  agree({ webgpu: drawn.webgpu?.frame, webgl: drawn.webgl.frame });
});

test('a level of stacked boxes is drawn as its shell and looks the same, until a box is moved', { skip: !url, timeout: 300000 }, async t => {
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const count = () => { let boxes = 0, shells = 0; window.viewer.scene.getObjectByName('GeneratedObject').traverse(node => { if (!node.isMesh || !node.visible) return; if (node.userData.mergedBlocks) shells++; else if (node.geometry.type === 'BoxGeometry') boxes++; }); return { boxes, shells }; };
    const apiece = await window.shown({ ...scene, code: `${scene.code}root.userData.mergeBlocks=false;` }, 2000), before = count();
    const merged = await window.shown(scene, 2000), after = count();
    // A script that kept hold of one block lifts it.
    window.viewer.scene.getObjectByName('block_4_7_4').position.y += 2;
    await new Promise(resolve => setTimeout(resolve, 1500));
    return { backend: merged.backend, apiece: apiece.frame, merged: merged.frame, before, after, moved: count() };
  }, SCENES.blocks));
  for (const [graphics, { backend, apiece, merged, before, after, moved }] of Object.entries(drawn)) {
    assert.equal(backend, graphics);
    assert.deepEqual(before, { boxes: 488, shells: 0 });
    assert.deepEqual(after, { boxes: 0, shells: 1 }, `${graphics}: 488 draw calls should be one`);
    // Nothing a person can see changed.
    const gap = apart(apiece, merged);
    assert.ok(gap.overall <= 1.5 && gap.cell <= 5, `${graphics}: merged differs by ${gap.overall.toFixed(1)} overall, ${gap.cell} in one part`);
    assert.deepEqual(moved, { boxes: 488, shells: 0 }, `${graphics}: a moved block must put the boxes back`);
  }
  agree({ webgpu: drawn.webgpu?.merged, webgl: drawn.webgl.merged });
});

test('a road is not speckled with the ground under it when seen from afar', { skip: !url, timeout: 300000 }, async t => {
  // Far off, depth cannot tell a road from the ground a few centimetres below; the one drawn last shows. Both renderers
  // must draw the road last, so its asphalt covers as much of the picture on one as on the other.
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const shown = await window.shown(scene, 5000), v = window.viewer;
    const shot = v.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 1024 }), image = new Image();
    image.src = shot.dataUrl; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0);
    const data = pen.getImageData(0, 0, canvas.width, canvas.height).data;
    let asphalt = 0;
    for (let i = 0; i < data.length; i += 4) { const r = data[i], g = data[i + 1], b = data[i + 2], top = Math.max(r, g, b), low = Math.min(r, g, b); if (top < 110 && top - low < 18 && top > 25) asphalt++; }
    return { backend: shown.backend, asphalt, pixels: data.length / 4 };
  }, SCENES.village));
  assert.ok(drawn.webgl.asphalt > drawn.webgl.pixels * .002, `the road is not in the picture (${drawn.webgl.asphalt} pixels)`);
  if (!drawn.webgpu) return;
  const share = drawn.webgpu.asphalt / drawn.webgl.asphalt;
  t.diagnostic(`asphalt pixels: ${drawn.webgpu.asphalt} on nodes, ${drawn.webgl.asphalt} on GLSL, of ${drawn.webgl.pixels}`);
  // Sorted by distance alone the node renderer showed 93%: about one pixel of the road in fourteen was grass.
  assert.ok(share > .96 && share < 1.04, `the node renderer shows ${(share * 100).toFixed(0)}% of the asphalt GLSL shows`);
});

test('nothing a surface reads in its shader was worked out only inside a branch', { skip: !url, timeout: 300000 }, async t => {
  // The node renderer writes a shared value where it is first read. The rain's nodes read the surface's normal first
  // inside "is it raining", so in a dry world the shade that read it afterwards found none: every shaded surface was
  // shaded as if it faced nowhere, on this renderer only, and only while nobody had a reason to look at the rain.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'webgpu' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const made = await page.evaluate(async scene => {
      const shown = await window.shown(scene, 4000), v = window.viewer, seen = new Map();
      // One thing drawn for each material: what the device is given is compiled from the pair. What is not drawn (the
      // points the node renderer shows as sprites instead) has no shader to read.
      v.scene.traverseVisible(node => { if ((node.isMesh || node.isPoints || node.isLine || node.isSprite) && node.layers.test(v.camera.layers) && node.material && !Array.isArray(node.material) && !seen.has(node.material)) seen.set(node.material, node); });
      const shaders = [];
      for (const [material, node] of seen) {
        const compiled = await v.renderer.debug.getShaderAsync(v.scene, v.camera, node);
        shaders.push({ name: node.name || node.type, key: String(material.customProgramCacheKey?.() ?? ''), vertex: compiled.vertexShader, fragment: compiled.fragmentShader });
      }
      return { backend: shown.backend, shaders };
    }, SCENES.street);
    assert.equal(made.backend, 'webgpu');
    // The street was laid with all of it: a check of bare materials would say nothing.
    for (const dress of ['shade', 'wet', 'room', 'probe']) assert.ok(made.shaders.some(shader => new RegExp(`\\|${dress}(\\||$)`).test(shader.key)), `nothing in the street takes the ${dress}`);
    t.diagnostic(`${made.shaders.length} shaders read`);
    for (const shader of made.shaders) {
      assert.deepEqual(starved(shader.fragment), [], `${shader.name}: read outside the branch that works it out, in the fragment stage`);
      assert.deepEqual(starved(shader.vertex), [], `${shader.name}: read outside the branch that works it out, in the vertex stage`);
    }
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('two crates alike are one shader to the node renderer, and each is drawn with its own wear', { skip: !url, timeout: 300000 }, async t => {
  // Materials dressed alike are built once (gen3d/gpu.js): a level was a shader for every material, and seconds of
  // building for each. What a material holds for itself is then read as each surface is drawn. Read once for the
  // shader, it had the second crate wear what the first does, on this renderer only.
  const drawn = await onBoth(t, async page => page.evaluate(async scene => {
    const shown = await window.shown(scene, 2000), v = window.viewer;
    const { weatherMaterial } = await import('/src/components/gen3d/weathering.js');
    const [left, right] = ['left_crate', 'right_crate'].map(name => v.scene.getObjectByName(name).material), key = left.nodesKey;
    // Dust all the way up a crate (its floor is put far above it), at full strength or not at all.
    const wear = async (onLeft, onRight) => {
      weatherMaterial(left, { x: 1e6, y: 1, z: onLeft, w: 1.7 }); weatherMaterial(right, { x: 1e6, y: 1, z: onRight, w: 1.7 });
      await new Promise(resolve => setTimeout(resolve, 400));
      return window.frame();
    };
    const clean = await wear(0, 0), onRight = await wear(0, 1), onLeft = await wear(1, 0);
    return { backend: shown.backend, apart: left !== right, alike: !!key && left.nodesKey === right.nodesKey, kept: left.nodesKey === key, clean, onRight, onLeft };
  }, SCENES.twins));
  const change = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
  for (const [graphics, { backend, apart, alike, kept, clean, onRight, onLeft }] of Object.entries(drawn)) {
    assert.equal(backend, graphics);
    assert.equal(apart, true, 'each crate has a material of its own: an edit to one must not reach the other');
    assert.equal(alike, true, `${graphics}: the two hold the same nodes, which is one shader to the node renderer`);
    assert.equal(kept, true, `${graphics}: wearing a crate more is a number changed, not a surface dressed again`);
    t.diagnostic(`${graphics}: dust on the right crate changes the picture by ${change(clean, onRight)} of 255, on the left by ${change(clean, onLeft)}, one for the other by ${change(onLeft, onRight)}`);
    assert.ok(change(clean, onRight) >= 8, `${graphics}: dust on the right crate does not show (${change(clean, onRight)})`);
    assert.ok(change(clean, onLeft) >= 8, `${graphics}: dust on the left crate does not show (${change(clean, onLeft)})`);
    assert.ok(change(onLeft, onRight) >= 8, `${graphics}: whichever crate is dusty, the picture is the same (${change(onLeft, onRight)})`);
  }
  agree({ webgpu: drawn.webgpu?.onRight, webgl: drawn.webgl.onRight });
  agree({ webgpu: drawn.webgpu?.onLeft, webgl: drawn.webgl.onLeft });
});

test('a scene that brings its own GLSL is drawn by the GLSL renderer, and says why', { skip: !url, timeout: 240000 }, async t => {
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    // In plain sight in the source: decided before anything is built.
    const plain = await page.evaluate(scene => window.shown(scene, 1200), SCENES.ownShader);
    assert.equal(plain.backend, 'webgl');
    assert.ok(plain.why.includes('a ShaderMaterial'), plain.why.join('; '));
    assert.equal(plain.meshes, 1);

    // A scene with none goes back to nodes on the same viewer.
    const next = await page.evaluate(scene => window.shown(scene, 1200), SCENES.object);
    assert.equal(next.backend, 'webgpu');

    // Not visible in the source: found in what was built, and the scene is built once more for GLSL.
    const hidden = await page.evaluate(scene => window.shown(scene, 1200), SCENES.hiddenShader);
    assert.equal(hidden.backend, 'webgl');
    assert.match(hidden.why.join('; '), /ShaderMaterial/);
    assert.equal(hidden.meshes, 1);
    // The shader draws its stripes: black and white are both in the frame.
    assert.ok(Math.min(...hidden.frame) < 90 && Math.max(...hidden.frame) > 150, 'the scene\'s own shader is not drawing');
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('an adapter that gives no device leaves the scene to GLSL, which draws it', { skip: !url, timeout: 240000 }, async t => {
  // Some drivers offer an adapter and then refuse the device. The app has to go on drawing and say what happened.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' }, () => { globalThis.GPUAdapter && (GPUAdapter.prototype.requestDevice = () => Promise.reject(new Error('refused for the test'))); });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const first = await page.evaluate(scene => window.shown(scene, 1200), SCENES.object);
    assert.equal(first.backend, 'webgl');
    assert.equal(first.nodes, false);
    assert.match(first.why.join(' '), /could not be used here/);
    assert.ok(first.meshes > 0 && Math.max(...first.frame) > 60, 'the scene is drawn all the same');
    // It is not tried again for the next scene.
    const next = await page.evaluate(scene => window.shown(scene, 1200), SCENES.level);
    assert.equal(next.backend, 'webgl');
    assert.match(next.why.join(' '), /could not be used here/);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#app canvas').length), 1);
  } finally { await browser.close(); }
});

test('a picture taken right after a light changes shows the change', { skip: !url, timeout: 240000 }, async t => {
  // Snapshots, review views and thumbnails are drawn in the middle of a frame, often right after something was set
  // for them. The node renderer reads its lights once for each animation frame, so such a picture showed the old light.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'webgpu', presentation: 'studio' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const lit = await page.evaluate(async scene => {
      const v = window.viewer; await window.shown(scene, 800);
      const lamp = v.scene.getObjectByName('lamp'), shot = () => v.captureSnapshot('frame', { quality: 'interactive', preserveView: true, maxEdge: 256 }).dataUrl;
      lamp.intensity = 0; const off = shot();
      lamp.intensity = 30; const on = shot();
      const sum = async data => {
        const image = new Image(); image.src = data; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0);
        return pen.getImageData(0, 0, canvas.width, canvas.height).data.reduce((total, value, i) => total + (i % 4 === 3 ? 0 : value), 0);
      };
      return { backend: v.backend, off: await sum(off), on: await sum(on) };
    }, SCENES.lamp);
    assert.equal(lit.backend, 'webgpu');
    assert.ok(lit.on > lit.off * 1.01, `the lamp was turned up and the picture did not get lighter: ${JSON.stringify(lit)}`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('changing renderer keeps the hour, the weather and the scene', { skip: !url, timeout: 240000 }, async t => {
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto', initialTimeOfDay: 'sunset', initialWeather: 'cloudy' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const kept = await page.evaluate(async ({ level, own }) => {
      const v = window.viewer, state = () => ({ backend: v.backend, time: v.currentTimeOfDay, weather: v.currentWeather, canvases: document.querySelectorAll('#app canvas').length });
      await window.shown(level, 800); const first = state();
      // Something that is not the scene's own and outlives the renderer that drew it, as an editor's gizmo does.
      const kept = v.scene.getObjectByName('hut').clone(); kept.material = kept.material.clone(); v.scene.add(kept);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await window.shown(own, 800); const second = state();
      // Disposing it after its renderer has gone must be as quiet as at any other time.
      kept.material.dispose(); kept.geometry.dispose();
      await window.shown(level, 800); const third = state();
      return [first, second, third];
    }, { level: SCENES.level, own: SCENES.ownShader });
    assert.deepEqual(kept.map(s => s.backend), ['webgpu', 'webgl', 'webgpu']);
    for (const state of kept) {
      assert.equal(state.time, 'sunset');
      assert.equal(state.weather, 'cloudy');
      assert.equal(state.canvases, 1, 'the canvas of the renderer left behind is still in the page');
    }
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('the viewer names the renderer drawing the scene, and says why when it is WebGL', { skip: !url, timeout: 300000 }, async () => {
  // Which renderer is at work cannot be seen in the picture, which is the point of having two. It is written beside
  // the frame rate, and a scene on WebGL says which of four things put it there.
  const pill = page => page.evaluate(() => {
    const note = document.querySelector('.perf-stats .stat-renderer');
    return note && { name: note.querySelector('span:last-child').textContent.trim(), why: note.title, read: note.getAttribute('aria-label'), drawn: note.dataset.renderer, seen: note.getBoundingClientRect().width > 0 };
  });
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    // A viewer opens on the renderer its scenes will be given, and says so before any scene: a first scene that had
    // to make the viewer again for WebGPU started twice.
    const adapter = await hasAdapter(page), first = await page.evaluate(() => { window.firstRenderer = window.viewer.renderer; return window.viewer.backend; }), opened = await pill(page);
    assert.equal(first, adapter ? 'webgpu' : 'webgl');
    assert.equal(opened.drawn, first);
    assert.match(opened.why, adapter ? /^This view is drawn with WebGPU\.$/ : /no WebGPU graphics adapter/);
    const plain = await page.evaluate(scene => window.shown(scene, 600), SCENES.object);
    let shown = await pill(page);
    assert.equal(shown.seen, true);
    // What is written is what draws.
    assert.equal(shown.drawn, plain.backend);
    assert.equal(shown.name, plain.nodes ? 'WebGPU' : 'WebGL');
    assert.match(shown.why, adapter ? /^This view is drawn with WebGPU\.$/ : /no WebGPU graphics adapter/);
    // The scene was built in the viewer that was open: nothing was made again for it.
    assert.equal(await page.evaluate(() => window.viewer.renderer === window.firstRenderer), true);
    assert.equal(shown.read, `${shown.name}. ${shown.why}`);

    // A shader of the scene's own sends it to WebGL, seen in its source or only once built, and the shader is named.
    for (const name of ['ownShader', 'hiddenShader']) {
      const own = await page.evaluate(scene => window.shown(scene, 600), SCENES[name]);
      shown = await pill(page);
      assert.equal(own.backend, 'webgl', name);
      assert.deepEqual([shown.name, shown.drawn], ['WebGL', 'webgl'], name);
      if (adapter) assert.match(shown.why, /only WebGL can draw \(.*ShaderMaterial.*\)\.$/, name);
    }
    // The next scene is judged afresh, and the pill follows.
    await page.evaluate(scene => window.shown(scene, 600), SCENES.object);
    assert.equal((await pill(page)).name, adapter ? 'WebGPU' : 'WebGL');
    assert.deepEqual(page.problems, []);

    // A view that is never given WebGPU says so, rather than blaming the device or the scene.
    const fixed = await open(browser, { graphics: 'webgl' });
    await fixed.evaluate(scene => window.shown(scene, 600), SCENES.object);
    shown = await pill(fixed);
    assert.equal(shown.name, 'WebGL');
    assert.equal(shown.why, 'This view always uses WebGL.');
    assert.deepEqual(fixed.problems, []);
  } finally { await browser.close(); }
});

// The Sheltered Harbor template as a model wrote it. It hands FLUID.oceanWater the mesh it put the sheet on, where a
// geometry is documented: the level failed to build on "Cannot read properties of undefined (reading 'getSize')".
const HARBOR = { kind: 'level', brief: 'A broad water route between buoys with a breakwater, small island and clearly marked docking berth',
  code: fs.readFileSync(new URL('./fixtures/gen3d/sheltered-harbor.js', import.meta.url), 'utf8') };
// Stars, a galaxy, a nebula and drifting motes: the point helpers the workspace opens with.
const POINTS = { kind: 'object', brief: 'Stars, a galaxy, a nebula and motes', code: `setObjectInfo({title:'Points',description:'Stars, a galaxy, a nebula and motes'});
    const stars=CELESTIAL.starfield({count:600,radius:9,size:14,twinkle:0.4});stars.name='stars';root.add(stars);
    const galaxy=CELESTIAL.galaxy({count:3000,radius:1.6,size:30});galaxy.name='galaxy';galaxy.position.set(-1.6,1.2,0);root.add(galaxy);
    const cloud=CELESTIAL.nebulaCloud({count:220,bounds:{x:1.2,y:.8,z:1.2},size:40});cloud.name='cloud';cloud.position.set(1.7,1.2,0);root.add(cloud);
    const motes=SHADER.flowParticles({count:900,bounds:{x:.8,y:.8,z:.8},size:30});motes.name='motes';motes.position.set(0,1.1,1.2);root.add(motes);
    ${part('ball', 'new THREE.SphereGeometry(.35,32,24)', M('0x8866ff', .4), [0, .35, 0])}` };
const BROKEN = { kind: 'object', brief: 'A thing that cannot be built', code: `setObjectInfo({title:'Broken',description:'A thing that cannot be built'});\nroot.add(notDeclaredAnywhere);` };

test('the harbor that handed its water a mesh is built and drawn on both renderers', { skip: !url, timeout: 300000 }, async t => {
  const frames = await onBoth(t, async (page, graphics) => {
    const drawn = await page.evaluate(scene => window.shown(scene, 4000), HARBOR);
    const seen = await page.evaluate(() => {
      const root = window.viewer.scene.getObjectByName('GeneratedObject'); let waters = 0, bare = 0;
      root.traverse(node => { if (node.userData?.isWaterPlane) waters++; else if (node.isMesh && node.geometry?.type === 'PlaneGeometry' && node.material?.type === 'MeshBasicMaterial') bare++; });
      return { waters, bare, entry: root.userData.entry };
    });
    assert.equal(drawn.backend, graphics);
    assert.ok(drawn.meshes > 20, `${drawn.meshes} meshes were built`);
    // The water was made, and the bare sheet it was asked with is not left lying under it.
    assert.ok(seen.waters >= 1, 'the harbor has its water');
    assert.equal(seen.bare, 0);
    assert.deepEqual(seen.entry, { x: -25, y: 3.2, z: 38 });
    const spread = Math.max(...drawn.frame) - Math.min(...drawn.frame);
    assert.ok(spread > 40, `the ${graphics} frame is nearly flat (${spread})`);
    return drawn.frame;
  });
  agree(frames, 6, 30);
});

test('stars and drifting motes are drawn by nodes, as GLSL draws them', { skip: !url, timeout: 300000 }, async t => {
  const browser = await launch();
  try {
    const nodes = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(nodes)) return t.skip('this machine has no WebGPU adapter');
    // The workspace opens on a scene of these helpers. While they had GLSL alone, it opened on WebGL and the first
    // scene asked of it had to make the viewer again.
    const drawn = await nodes.evaluate(scene => window.shown(scene, 3000), POINTS);
    assert.equal(drawn.backend, 'webgpu');
    assert.deepEqual(drawn.why, []);
    const standIns = await nodes.evaluate(() => {
      const root = window.viewer.scene.getObjectByName('GeneratedObject'), out = {};
      for (const name of ['stars', 'galaxy', 'cloud', 'motes']) {
        const points = []; root.getObjectByName(name).traverse(node => { if (node.isPoints) points.push(node); });
        out[name] = points.length > 0 && points.every(node => !!node.material.sizeNode && !!node.material.colorNode);
      }
      let sprites = 0; window.viewer.scene.traverse(node => { if (node.isSprite && node.count > 1) sprites++; });
      return { ...out, sprites };
    });
    // Each carries nodes beside its GLSL, and is drawn as sprites the size its shader gives (a node renderer draws a point as one pixel).
    assert.deepEqual({ stars: standIns.stars, galaxy: standIns.galaxy, cloud: standIns.cloud, motes: standIns.motes }, { stars: true, galaxy: true, cloud: true, motes: true });
    assert.ok(standIns.sprites >= 4, `${standIns.sprites} sets of points are drawn as sprites`);
    assert.deepEqual(nodes.problems, []);
    assert.deepEqual(await gpuSaid(nodes), []);

    const glsl = await open(browser, { graphics: 'webgl' });
    const before = await glsl.evaluate(scene => window.shown(scene, 3000), POINTS);
    assert.equal(before.backend, 'webgl');
    // Points that twinkle and drift are not where they were a moment ago: the pictures agree in the large.
    const gap = apart(drawn.frame, before.frame);
    assert.ok(gap.overall <= 6, `the frames differ by ${gap.overall.toFixed(1)} of 255 overall`);
    assert.ok(gap.cell <= 40, `one part of the frame differs by ${gap.cell} of 255`);
    assert.deepEqual(glsl.problems, []);
  } finally { await browser.close(); }
});

test('scenes asked for at once are built in turn, by one renderer', { skip: !url, timeout: 300000 }, async t => {
  // Two builds running together each made the viewer again for the renderer it wanted. Two renderers then stood behind
  // one viewer, each destroying shadow maps the other was drawing: "Destroyed texture [ShadowMap] used in a submit".
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const result = await page.evaluate(async ([own, harbor, plain, broken]) => {
      const v = window.viewer, wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const build = scene => { v.describeScene(scene.brief); return v.applyModuleCode(window.normalize(scene.code), 'replace', { kind: scene.kind }); };
      const title = () => v.scene.getObjectByName('GeneratedObject')?.children.some(node => node.name === 'crate') ? 'things' : 'other';
      // A shader of the scene's own takes the viewer to GLSL, so that what follows has to bring it back.
      await build(own);
      const onGlsl = v.backend, devices = window.__devices;
      const outcomes = await Promise.allSettled([build(harbor), build(harbor), build(plain)]);
      await wait(3000);
      const first = { outcomes: outcomes.map(outcome => outcome.status), backend: v.backend, devices: window.__devices - devices, canvases: document.querySelectorAll('#app canvas').length, shown: title() };
      // A scene that cannot be built gives its turn up: the one behind it is still built.
      const after = await Promise.allSettled([build(broken), build(plain)]);
      await wait(1500);
      return { onGlsl, first, after: after.map(outcome => outcome.status), shown: title(), ready: v.isReady, backend: v.backend, gpu: [...new Set(window.__gpu)] };
    }, [SCENES.ownShader, HARBOR, SCENES.object, BROKEN]);
    assert.equal(result.onGlsl, 'webgl');
    assert.deepEqual(result.first.outcomes, ['fulfilled', 'fulfilled', 'fulfilled']);
    assert.equal(result.first.backend, 'webgpu');
    // One renderer was made for the three of them, and one canvas shows it.
    assert.equal(result.first.devices, 1);
    assert.equal(result.first.canvases, 1);
    // The last one asked for is the one shown.
    assert.equal(result.first.shown, 'things');
    assert.deepEqual(result.after, ['rejected', 'fulfilled']);
    assert.equal(result.shown, 'things');
    assert.equal(result.ready, true);
    assert.deepEqual(result.gpu, []);
    assert.deepEqual(page.problems.filter(line => !/notDeclaredAnywhere/.test(line)), []);
  } finally { await browser.close(); }
});

test('a shadow map that loses its textures is made again, never drawn from', { skip: !url, timeout: 300000 }, async t => {
  // The node renderer keeps the views of a shadow map it has drawn into. A texture of that map destroyed without the
  // map itself (disposed alone, or marked changed) left those views pointing at it, and every frame after was refused
  // by the device. Whatever the cause, the map is drawn afresh.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    await page.evaluate(scene => window.shown(scene, 2500), SCENES.level);
    for (const how of ['the colour texture disposed', 'the depth texture disposed', 'both disposed', 'the colour texture marked changed', 'the depth texture marked changed']) {
      const result = await page.evaluate(async how => {
        const v = window.viewer, map = v._lights.main.shadow.map, before = window.__gpu.length;
        if (!map) return { map: false };
        if (/colour texture disposed|both/.test(how)) map.texture.dispose();
        if (/depth texture disposed|both/.test(how)) map.depthTexture.dispose();
        if (how === 'the colour texture marked changed') map.texture.needsUpdate = true;
        if (how === 'the depth texture marked changed') map.depthTexture.needsUpdate = true;
        await new Promise(resolve => setTimeout(resolve, 1500));
        return { map: true, said: [...new Set(window.__gpu.slice(before))], still: !!v._lights.main.shadow.map };
      }, how);
      assert.equal(result.map, true, 'the sun casts a shadow in this scene');
      assert.deepEqual(result.said, [], how);
      assert.equal(result.still, true, how);
    }
    // A change of quality resizes the map. The node renderer does that itself: a map taken from it was never given
    // back, and the level's air lost the shafts that are cut from it.
    const sized = await page.evaluate(async () => {
      const v = window.viewer, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), out = [];
      for (const quality of ['low', 'ultra', 'high']) {
        v.setRenderQuality(quality); await wait(1500);
        const shadow = v._lights.main.shadow;
        out.push({ quality, map: !!shadow.map, asked: shadow.mapSize.x, made: shadow.map?.width });
      }
      return { out, said: [...new Set(window.__gpu)] };
    });
    for (const step of sized.out) { assert.equal(step.map, true, step.quality); assert.equal(step.made, step.asked, `${step.quality}: the map is the size asked for`); }
    assert.ok(new Set(sized.out.map(step => step.asked)).size > 1, 'the qualities ask for maps of different sizes');
    assert.deepEqual(sized.said, []);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a sun that stops casting and casts again is drawn from a new shadow map, not the one that was freed', { skip: !url, timeout: 240000 }, async t => {
  // three r182 frees a light's shadow node the first time a surface is built while the light casts nothing, and finds
  // the shaders built before by their key as soon as the lights are what they were. A viewer's sun casts in the
  // studio, not in a dungeon, and again in the studio; the studio's floor, out of the picture in between, was then
  // drawn by its old shader, which updated a shadow map that was gone, and the picture was lost to a TypeError.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const first = await page.evaluate(scene => window.shown(scene, 2500), SCENES.level);
    const result = await page.evaluate(async () => {
      const v = window.viewer, sun = v._lights.main, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), before = window.__gpu.length;
      const root = v.scene.getObjectByName('GeneratedObject'); let away = null;
      root.traverse(node => { if (!away && node.isMesh && node.visible && node.receiveShadow && node.material?.isMeshStandardMaterial) away = node; });
      if (!sun.castShadow || !away) return { cast: sun.castShadow, away: !!away };
      const context = v.renderer.contextNode.version;
      // One surface is out of the picture while the sun casts nothing, as the studio's floor is during a dungeon.
      away.visible = false; sun.castShadow = false; await wait(1200);
      const dark = { cast: sun.castShadow, frame: await window.frame() };
      away.visible = true; sun.castShadow = true; sun.shadow.needsUpdate = true; await wait(1500);
      return { cast: true, away: true, name: away.name, dark, again: sun.castShadow, map: !!sun.shadow.map, retired: v.renderer.contextNode.version > context, frame: await window.frame(), said: [...new Set(window.__gpu.slice(before))] };
    });
    assert.equal(result.cast && result.away, true, 'the sun casts on a lit surface in this scene');
    assert.equal(result.dark.cast, false, 'the sun was left without its shadow for a while');
    assert.equal(result.again, true);
    assert.deepEqual(page.problems, [], `drawing ${result.name} again`);
    assert.deepEqual(result.said, []);
    assert.equal(result.retired, true, 'what was built before the sun stopped casting could still be found');
    assert.equal(result.map, true, 'the sun has a shadow map again');
    // The picture is what it was before: the surface is back, and so are the shadows on it.
    const back = apart(first.frame, result.frame), gone = apart(first.frame, result.dark.frame);
    assert.ok(back.cell < 14, `the picture did not come back as it was: ${JSON.stringify(back)}`);
    assert.ok(gone.cell > back.cell, `nothing changed while the sun cast no shadow: ${JSON.stringify({ gone, back })}`);
  } finally { await browser.close(); }
});

// A clearing with scanned ground, rock, sand and bark, a pond, and six lamps that all ask to cast shadows.
const LAMPS = { kind: 'level', brief: 'A forest clearing with a pond, a beach and watch towers', code: `setObjectInfo({title:'Clearing',description:'A forest clearing with a pond, a beach and watch towers'});root.userData.worldScale=true;
  ${part('ground', 'new THREE.BoxGeometry(180,3,150)', M('0x4a7a3a', .95), [0, -1.5, 0])}
  ${part('cliff', 'new THREE.BoxGeometry(110,12,30)', M('0x7a7468', .95), [0, 6, -55])}
  ${part('beach_sand', 'new THREE.BoxGeometry(40,.2,30)', 'MAT.surface("sand")', [50, .1, 40])}
  ${part('watch_tower', 'new THREE.CylinderGeometry(2,2.4,9,16)', M('0x8a8478', .9), [-10, 4.5, 10])}
  ${part('pond_water', 'new THREE.CylinderGeometry(9,9,.1,40)', 'new THREE.MeshStandardMaterial({color:0x2f6fa8,roughness:.1})', [-40, .06, 25])}
  root.add(H.trees('pine',[[-50,0,30],[-30,0,-12],[10,0,50],[20,0,-20]],{height:9}));
  for(let i=0;i<6;i++){const lamp=new THREE.PointLight(0xffd0a0,30+i*5,25);lamp.name='tower_lamp_'+i;lamp.position.set(-10+i*9,8,13);lamp.castShadow=true;root.add(lamp);}
  root.userData.entry={x:0,y:1.7,z:40};` };

test('a level with more lamps than its surfaces have room to take shadows from is drawn whole, on both renderers', { skip: !url, timeout: 420000 }, async t => {
  // Every light that casts a shadow costs a material two textures and two samplers on the node renderer, and a device
  // gives a shader 16 samplers. The High and Ultra tiers let three and five lamps cast beside the sun: a scanned
  // surface then asked for 17 and more, the device refused its pipeline, and the ground, rocks and trunks of the level
  // were not drawn at all. GLSL ran out of texture units the same way and warned on every draw.
  for (const quality of ['high', 'ultra']) {
    const seen = await onBoth(t, async (page, graphics) => page.evaluate(async ([scene, quality, graphics]) => {
      const v = window.viewer;
      v.setRenderQuality(quality);
      const shown = await window.shown(scene, 9000);
      const casting = []; v.scene.traverse(node => { if (node.isLight && node.castShadow) casting.push(node.name || 'sun'); });
      const adapter = graphics === 'webgpu' ? (await navigator.gpu.requestAdapter()).limits : null;
      return { frame: shown.frame, backend: shown.backend, casting, sun: v._lights.main.castShadow, budget: v.shadowBudget(), offered: adapter && { textures: adapter.maxSampledTexturesPerShaderStage, samplers: adapter.maxSamplersPerShaderStage } };
    }, [LAMPS, quality, graphics]));
    for (const [graphics, drawn] of Object.entries(seen)) {
      assert.equal(drawn.backend, graphics);
      // The sun's shadow is the one a level cannot lose, and some lamp still casts one.
      assert.equal(drawn.sun, true, `${graphics} at ${quality}: the sun casts its shadow`);
      assert.ok(drawn.casting.length >= 2, `${graphics} at ${quality}: ${drawn.casting.join(', ')} cast shadows`);
      // A picture of ground under a sky, not a frame with the ground missing from it.
      assert.ok(Math.max(...drawn.frame) - Math.min(...drawn.frame) > 40, `${graphics} at ${quality}: the frame is nearly flat`);
    }
    if (seen.webgpu) {
      const { budget, offered, casting } = seen.webgpu;
      // The device was asked for what its adapter offers, and nothing was built past what it gave.
      assert.equal(budget.limit.textures, Math.min(48, Math.max(16, offered.textures)));
      assert.equal(budget.limit.samplers, Math.min(32, Math.max(16, offered.samplers)));
      assert.ok(casting.length <= budget.room, `${casting.length} lights cast shadows where there is room for ${budget.room}`);
      assert.ok(budget.own.samplers + 2 * casting.length <= budget.limit.samplers, `the heaviest surface reads ${budget.own.samplers} and ${casting.length} shadows on top`);
      // No surface had to give up its shadows for the others to be drawn.
      assert.equal(budget.bare, 0);
      // With the ground refused, the two renderers showed different pictures: sky where GLSL drew grass.
      const gap = apart(seen.webgpu.frame, seen.webgl.frame);
      assert.ok(gap.overall <= 10, `${quality}: the renderers differ by ${gap.overall.toFixed(1)} of 255 overall`);
      assert.ok(gap.cell <= 40, `${quality}: one part of the frame differs by ${gap.cell} of 255 between the renderers`);
    } else t.diagnostic('this machine has no WebGPU adapter: the GLSL renderer alone was tried');
  }
});

test('a surface too heavy for a single shadow is drawn without one, and the device refuses nothing', { skip: !url, timeout: 420000 }, async t => {
  // Counting lights is not enough: a material can read so many textures of its own that even the sun's shadow does
  // not fit. It is then built without shadows before the device is asked for anything; the sun goes on casting for
  // everything else. The statuette is given one more map at a time until it is that heavy.
  const browser = await launch();
  try {
    const page = await open(browser, { graphics: 'auto' });
    if (!await hasAdapter(page)) return t.skip('this machine has no WebGPU adapter');
    const slots = ['map', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'normalMap', 'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'sheenColorMap',
      'sheenRoughnessMap', 'specularIntensityMap', 'specularColorMap', 'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap'];
    const scene = maps => ({ kind: 'object', brief: 'A lacquered statuette on a plinth', code: `setObjectInfo({title:'Statuette',description:'A lacquered statuette on a plinth'});root.userData.weathering=false;
      const lacquer=new THREE.MeshPhysicalMaterial({color:0xb04030,roughness:.5,metalness:.2,clearcoat:1,sheen:1,iridescence:1,anisotropy:1,emissive:0x101010});lacquer.name='lacquer';
      ${JSON.stringify(slots.slice(0, maps))}.forEach((slot,i)=>{const t=new THREE.DataTexture(new Uint8Array([200,120+i*8,128,255]),1,1);t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;lacquer[slot]=t;});
      ${part('statuette', 'new THREE.SphereGeometry(.5,48,32)', 'lacquer', [0, 1.1, 0])}
      ${part('plinth', 'new THREE.BoxGeometry(1.4,.6,1.4)', M('0xd9d2c4', .7), [0, .3, 0])}` });
    let heavy = null;
    for (let maps = 4; maps <= slots.length && !heavy; maps++) {
      const result = await page.evaluate(async scene => {
        const v = window.viewer, before = v.shadowBudget().bare, shown = await window.shown(scene, 2500);
        return { bare: v.shadowBudget().bare - before, sun: v._lights.main.castShadow, frame: shown.frame, backend: shown.backend, budget: v.shadowBudget() };
      }, scene(maps));
      assert.equal(result.backend, 'webgpu');
      // Whatever the statuette carries, the device has refused nothing and the page has thrown nothing.
      assert.deepEqual(await gpuSaid(page), [], `with ${maps} maps`);
      assert.deepEqual(page.problems, [], `with ${maps} maps`);
      if (result.bare > 0) heavy = { maps, ...result };
    }
    assert.ok(heavy, 'the statuette was never too heavy for the sun\'s shadow: give it more maps');
    assert.equal(heavy.sun, true, 'the sun goes on casting its shadow for everything else');
    assert.ok(Math.max(...heavy.frame) - Math.min(...heavy.frame) > 40, 'the frame is nearly flat');
    t.diagnostic(`with ${heavy.maps} maps the statuette was built without shadows; the device gives ${heavy.budget.limit.samplers} samplers`);
  } finally { await browser.close(); }
});

