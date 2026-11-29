// The 3D viewer on its two renderers, in a real browser: WebGPU drawing nodes and WebGL drawing GLSL.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/gpu-rendering.browser.test.mjs
// Tests that need a WebGPU adapter are skipped, with a note, on a machine that has none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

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
  // A keep written one box a block, in a drawn style: 488 boxes.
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
  page.on('console', message => { if (message.type() === 'error' || /THREE\.|TSL/.test(message.text()) && message.type() === 'warning') page.problems.push(message.text()); });
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:700px"></div></body></html>');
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
const launch = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });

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
    }
    return out;
  } finally { await browser.close(); }
}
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
