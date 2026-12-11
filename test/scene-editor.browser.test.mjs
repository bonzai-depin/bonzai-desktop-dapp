// The viewer's edit mode, in the 3D workspace as the app mounts it. Only the local model's answers, the image
// pipeline's pictures and the application store are simulated; the workspace, the viewer, the engine, the journal of
// running tasks and the history are the app's own.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/scene-editor.browser.test.mjs
//
// What this guards: a level that is nearly right used to be asked for again whole, to change one hut, one wall or the
// empty horizon around it. A click now picks the thing, the surface or the surroundings; what is made for it stands
// where the old one stood and is written into the scene's own source, so the history entry, and whatever is
// exported or minted from it, carries the edit. An edit that fails or is stopped changes nothing.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;

// A yard as a model writes it: a ground, a hut of two parts, a boulder and a stack of crates.
const YARD = `setObjectInfo({title:'Harbour yard',description:'A yard with a hut, a boulder and crates'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(60,1,60),new THREE.MeshStandardMaterial({color:0x6f8f4f,roughness:.95}));ground.name='ground';ground.position.y=-.5;root.add(ground);
 const hut=new THREE.Group();hut.name='hut';
 const walls=new THREE.Mesh(new THREE.BoxGeometry(4,3,4),new THREE.MeshStandardMaterial({color:0x8a6a4a,roughness:.9}));walls.name='walls';walls.position.y=1.5;hut.add(walls);
 const roof=new THREE.Mesh(new THREE.ConeGeometry(3.4,2,4),new THREE.MeshStandardMaterial({color:0x7a3b2a,roughness:.8}));roof.name='roof';roof.position.y=4;roof.rotation.y=Math.PI/4;hut.add(roof);
 hut.position.set(7,0,-3);root.add(hut);
 const crates=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.MeshStandardMaterial({color:0xb08a52,roughness:.85}));crates.name='crates';crates.position.set(-7,1,-2);root.add(crates);
 root.userData.entry={x:0,y:1.7,z:14};`;

// What the model answers when asked for one thing to stand in the level, and for what surrounds it.
const TOWER = `setObjectInfo({title:'Watchtower',description:'A timber watchtower'});
 const shaft=new THREE.Mesh(new THREE.CylinderGeometry(.9,1.3,7,12),new THREE.MeshStandardMaterial({color:0x6d5b45,roughness:.9}));shaft.name='tower_shaft';shaft.position.y=3.5;root.add(shaft);
 const deck=new THREE.Mesh(new THREE.BoxGeometry(3.2,.3,3.2),new THREE.MeshStandardMaterial({color:0x8b7355,roughness:.9}));deck.name='tower_deck';deck.position.y=7.15;root.add(deck);`;
const ATOLL = `setObjectInfo({title:'Coral reef atoll',description:'A ring of reef around the level'});
 for(let i=0;i<14;i++){const a=i/14*Math.PI*2;const reef=new THREE.Mesh(new THREE.SphereGeometry(7,14,10),new THREE.MeshStandardMaterial({color:0xd9c79a,roughness:.95}));reef.name='reef_'+i;reef.scale.y=.25;reef.position.set(Math.cos(a)*80,-.4,Math.sin(a)*80);root.add(reef);}`;
const BROKEN = `setObjectInfo({title:'Lighthouse',description:'A lighthouse'});
 root.add(H.noSuchHelper());`;

const kindOf = prompt => (prompt.includes('Create the surroundings of an existing level') ? 'background' : prompt.includes('Create one original game asset') ? 'part' : 'other');

async function open(browser, viewport = { width: 1440, height: 1000 }) {
  const page = await browser.newPage({ viewport }); page.problems = []; page.painted = [];
  page.on('pageerror', error => page.problems.push(error.message));
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  // The media service of this device: it has the image model, and paints what it is asked.
  await page.route(/^http:\/\/(?:127\.0\.0\.1|localhost):65000\//, async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path === '/pipelines/plan') return route.fulfill({ status: page.imageModel === false ? 200 : 200, headers: cors, json: page.imageModel === false ? { ok: false, repos: [{ repo: 'black-forest-labs/flux-klein', ok: false, missing: ['transformer'] }], required_files: [] } : { ok: true } });
    // `page.pace` says how long this device takes over so many pixels; the service reports it with each image, as the real one does.
    if (path === '/image/turbo') {
      const asked = request.postDataJSON(), seconds = page.pace?.(asked.width * asked.height);
      page.painted.push(asked);
      return route.fulfill({ status: 200, headers: cors, json: { image: page.picture, mime_type: 'image/png', ...(seconds ? { load_seconds: 20, inference_seconds: seconds - 20 } : {}) } });
    }
    return route.fulfill({ status: 404, headers: cors, json: { error: 'not simulated' } });
  });
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body style="margin:0;background:var(--bz-bg);color:var(--bz-fg)"><div id="app"></div></body></html>');
  // A picture of a surface: fine grain with no horizon in it.
  page.picture = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), pen = canvas.getContext('2d');
    for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) { const v = 96 + ((x * 7 + y * 13) % 48); pen.fillStyle = `rgb(${v},${v - 20},${v - 40})`; pen.fillRect(x, y, 4, 4); }
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return page;
}

async function mount(page, { code, kind = 'level', prompt = 'A harbour yard with a hut and crates', nft = null, webgl = false }) {
  await page.evaluate(async ({ code, kind, prompt, nft, webgl }) => {
    const source = await fetch('/src/components/Generative3D.vue').then(r => r.text()); const runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    await import('/src/App.vue?vue&type=style&index=0&lang.css');
    const { createApp } = await import(runtime); const { default: Component, normalizeLLMCode } = await import('/src/components/Generative3D.vue');
    const { createI18nPlugin } = await import('/src/i18n/index.js');
    const picture = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="#b33"/></svg>');
    window.saved = { unifiedObjectInferences: [{ id: 'yard', type: 'object', timestamp: Date.now() - 60000, createdAt: new Date().toISOString(), nft, prompt, code: normalizeLLMCode(code), mode: kind, assetKind: kind, success: true,
      model: 'test-model', designSignature: 'kept', thumbnail: picture, screenshots: [{ name: 'preview', label: 'Preview', dataUrl: picture, quality: 'ultra' }] }] };
    window.prompts = []; window.answers = {}; window.pending = null; window.aborts = 0;
    window.electronAPI = { store: { get: async (k, f) => window.saved[k] ?? f, set: async (k, v) => { window.saved[k] = JSON.parse(JSON.stringify(v)); } }, checkModel: async () => true, loadModel: async () => ({ success: true }),
      resetChat: async () => {}, getSystemInfo: async () => ({}),
      abortChatStream: async () => { window.aborts++; window.pending?.({ text: 'setObjectInfo({title:', finishReason: 'abort' }); window.pending = null; return true; },
      chat: async prompt => {
        const kind = prompt.includes('Create the surroundings of an existing level') ? 'background' : prompt.includes('Create one original game asset') ? 'part' : 'other';
        const repair = /\bedits\b/.test(prompt) && !prompt.includes('ORIGINAL BRIEF:');
        window.prompts.push({ kind: repair ? 'repair' : kind, prompt });
        const answer = window.answers[repair ? 'repair' : kind];
        if (answer === 'hold') return new Promise(resolve => { window.pending = resolve; });
        return { text: answer ?? '{"edits":[]}' };
      } };
    const stores = await import('/src/stores/inferenceStore.js'); await stores.loadObjectInferences();
    window.journal = (await import('/src/stores/taskJournal.js')).taskJournal;
    const edits = await fetch('/src/components/gen3d/sceneEdits.js').then(r => r.text());
    window.THREE = await import(edits.match(/from ["']([^"']*\/three\.js(?:\?[^"']*)?)["']/)[1]);
    // The renderer of nodes is taken to have failed on this device: everything is drawn by the GLSL one.
    if (webgl) (await import('/src/components/gen3d/gpu.js')).gpuFailed('switched off for this test');
    window.app = createApp(Component).use(createI18nPlugin()); window.vm = window.app.mount('#app');
  }, { code, kind, prompt, nft, webgl });
  await page.waitForFunction(() => window.vm.threeViewer?.isReady && window.vm.isModel, null, { timeout: 60000 });
  await page.waitForSelector('.history-item');
  await page.evaluate(async () => { await window.vm.applyInference(window.vm.objectInferences.at(-1)); });
  await page.waitForSelector('[data-scene-edit-toggle]');
}

// Where a place of the scene is on the page: a named thing, or a point of the level.
const pointOf = (page, where, lift = .5) => page.evaluate(({ where, lift }) => {
  const viewer = window.vm.threeViewer, root = viewer.scene.getObjectByName('GeneratedObject'), at = new window.THREE.Vector3();
  if (Array.isArray(where)) at.fromArray(where);
  else { const box = new window.THREE.Box3().setFromObject(root.getObjectByName(where)); box.getCenter(at); at.y = box.min.y + (box.max.y - box.min.y) * lift; }
  viewer.camera.updateMatrixWorld();
  const rect = viewer.renderer.domElement.getBoundingClientRect(), seen = at.clone().project(viewer.camera);
  return { x: rect.left + (seen.x + 1) / 2 * rect.width, y: rect.top + (1 - seen.y) / 2 * rect.height };
}, { where, lift });
const look = page => page.evaluate(() => {
  document.querySelector('.viewer-wrapper').scrollIntoView({ block: 'center' });
  const viewer = window.vm.threeViewer; viewer.camera.position.set(0, 9, 26); viewer.controls.target.set(0, 2, 0); viewer.controls.update(); viewer.camera.updateMatrixWorld();
});
// The card that is open, as a person sees it.
const card = page => page.evaluate(() => {
  const popup = document.querySelector('.scene-editor__popup');
  if (!popup) return null;
  const box = popup.getBoundingClientRect(), frame = document.querySelector('.viewer-wrapper').getBoundingClientRect();
  return { kind: popup.dataset.sceneEditKind, title: popup.querySelector('.scene-editor__title').textContent, options: [...popup.querySelectorAll('[data-scene-edit-option]')].map(option => option.dataset.sceneEditOption),
    field: !!popup.querySelector('textarea'), repaint: !!popup.querySelector('[data-scene-edit-repaint]'), regenerate: !!popup.querySelector('[data-scene-edit-regenerate]'),
    left: box.left, top: box.top, inside: box.left >= frame.left && box.right <= frame.right + 1 && box.top >= frame.top && box.bottom <= frame.bottom + 1, focus: document.activeElement?.tagName };
});
const settled = (page, timeout = 180000) => page.waitForFunction(() => !window.vm.sceneEdit.busy && !window.vm.isLoading, null, { timeout });
// The scene on show and the scene in the history.
const scene = page => page.evaluate(() => {
  const viewer = window.vm.threeViewer, root = viewer.scene.getObjectByName('GeneratedObject'), THREE = window.THREE;
  const box = node => { const b = new THREE.Box3().setFromObject(node); return b.isEmpty() ? null : [...b.min.toArray(), ...b.max.toArray()].map(v => Math.round(v * 100) / 100); };
  const drawn = node => { let any = false; node?.traverse(part => { if (part.isMesh && part.visible && !part.userData.retired) { let shown = true; for (let up = part; up && up !== root; up = up.parent) if (!up.visible) shown = false; any ||= shown; } }); return any; };
  const hut = root.getObjectByName('hut'), detail = root.getObjectByName('hut_detail'), background = root.children.find(child => child.userData.background) ?? null, ground = root.getObjectByName('ground');
  const records = window.saved.unifiedObjectInferences;
  return { walls: drawn(root.getObjectByName('walls')), roof: drawn(root.getObjectByName('roof')), home: drawn(hut?.getObjectByName('home')), detail: detail ? { box: box(detail), parent: detail.parent?.name, shaft: !!detail.getObjectByName('tower_shaft') } : null,
    crates: root.getObjectByName('crates')?.position.toArray(), cratesDrawn: drawn(root.getObjectByName('crates')), hutAt: hut?.position.toArray(),
    background: !background ? null : { title: background.userData.title, reefs: background.children.filter(child => /^reef_/.test(child.name)).length || (() => { let n = 0; background.traverse(part => { if (/^reef_/.test(part.name)) n++; }); return n; })(), box: box(background) },
    painted: ground?.material?.userData?.generated ?? null, wanted: (root.userData.generatedAssets ?? []).map(job => [job.kind, job.description, job.key]),
    report: viewer.describeSetPieces().report.map(entry => [entry.title, entry.ok]),
    records: records.map(record => ({ id: record.id, prompt: record.prompt, kind: record.assetKind, kept: record.designSignature, picture: String(record.thumbnail).slice(0, String(record.thumbnail).indexOf(',') + 1), pieces: (record.code.match(/H\.setPieces\(root,\[/g) ?? []).length,
      hut: /targets:\["hut"\]/.test(record.code), shaft: record.code.includes('tower_shaft'), background: /background:true/.test(record.code), reef: record.code.includes('reef_'), repaint: record.code.match(/H\.repaint\?\.\(root,(\[.*\])\);/)?.[1] ?? null,
      yard: record.code.includes("ground.name='ground'") })),
    shown: window.vm.objectInferences.length, tasks: window.journal.tasks.value.map(task => [task.status, task.title, !!task.edit]), message: window.vm.sceneEdit.message, error: window.vm.sceneEdit.error, undo: window.vm.sceneEditUndo.length };
});

test('a click in edit mode changes one thing, one surface or the surroundings, and the stored scene carries it', { skip: !url, timeout: 900000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    await mount(page, { code: YARD });
    await look(page);
    const before = await scene(page);
    // The hut the scene sketched as a box under a cone stands as a home someone could live in (gen3d/furnishing.js): the
    // sketch is kept in the graph, undrawn, so what the scene does to the hut by name still happens to it.
    assert.deepEqual([before.walls, before.roof, before.home, before.detail, before.background], [false, false, true, null, null]);

    // Nothing is picked until editing is switched on.
    const toggle = page.locator('[data-scene-edit-toggle]');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    let hut = await pointOf(page, 'hut');
    await page.mouse.click(hut.x, hut.y);
    assert.equal(await card(page), null);
    await toggle.click();
    await page.waitForSelector('.scene-editor__hint');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('.scene-editor__hint').textContent(), /Click an object, a surface or the sky/);
    // The level is turned, not walked, while things are picked.
    assert.equal(await page.locator('.level-navigation button', { hasText: 'Explore' }).count(), 0);

    // ── A thing: the card opens beside the click, with what could stand there. ──
    await look(page); hut = await pointOf(page, 'hut');
    await page.mouse.click(hut.x, hut.y);
    await page.waitForSelector('.scene-editor__popup');
    let seen = await card(page);
    assert.deepEqual([seen.kind, seen.title, seen.field, seen.regenerate], ['object', 'Hut', true, true]);
    assert.ok(seen.options.includes('watchtower') && seen.options.includes('cottage'), `buildings are offered for a hut: ${seen.options}`);
    assert.ok(Math.abs(seen.left - (hut.x + 14)) < 2 && seen.top >= hut.y - 400 && seen.inside, `the card is beside the click and whole inside the viewer: ${JSON.stringify(seen)}`);
    assert.equal(seen.focus, 'TEXTAREA', 'the prompt is ready to be typed in');
    // Escape lets go of it; so does a press elsewhere on the page.
    await page.keyboard.press('Escape');
    assert.equal(await card(page), null);
    await page.mouse.click(hut.x, hut.y);
    await page.waitForSelector('.scene-editor__popup');
    await page.locator('.three-controls-layout').first().click({ position: { x: 4, y: 4 } });
    await look(page);
    assert.equal(await card(page), null);

    hut = await pointOf(page, 'hut');
    await page.mouse.click(hut.x, hut.y);
    await page.waitForSelector('.scene-editor__popup');
    const go = page.locator('[data-scene-edit-regenerate]');
    assert.ok(await go.isDisabled(), 'nothing is regenerated without a prompt');
    await page.locator('[data-scene-edit-option="watchtower"]').click();
    assert.equal(await page.locator('.scene-editor__popup textarea').inputValue(), 'Watchtower');
    await page.evaluate(tower => { window.answers.part = tower; }, TOWER);
    // Every band of light the viewer runs from here on is noted with where it stood.
    await page.evaluate(() => {
      const viewer = window.vm.threeViewer; window.swept = [];
      const watch = () => { for (const node of viewer.scene.children) if (node.name === 'sweep' && !node.userData.noted) { node.userData.noted = true; window.swept.push([node.position.x, node.position.z]); } window.sweepWatch = requestAnimationFrame(watch); };
      watch();
    });
    await go.click();
    await settled(page);
    // One band ran up the tower that was just built, where the hut stood, and was gone within moments.
    await page.waitForFunction(() => window.swept.length > 0 && !window.vm.threeViewer.scene.children.some(node => node.name === 'sweep'), null, { timeout: 8000 });
    const swept = await page.evaluate(() => { cancelAnimationFrame(window.sweepWatch); return window.swept; });
    assert.equal(swept.length, 1, 'only what was built again is shown to the eye');
    assert.ok(Math.abs(swept[0][0] - 7) < .3 && Math.abs(swept[0][1] + 3) < .3, `the band stood at ${swept[0]}`);
    let now = await scene(page);
    assert.equal(now.error, ''); assert.match(now.message, /Saved/);
    // The tower stands where the hut stood, on the same ground, and the hut is drawn no more. Nothing else moved.
    assert.deepEqual([now.walls, now.roof, now.home, now.detail?.parent, now.detail?.shaft], [false, false, false, 'hut', true], 'the tower stands in place of the hut, the home it had become included');
    const [minX, minY, minZ, maxX, , maxZ] = now.detail.box;
    assert.ok(Math.abs((minX + maxX) / 2 - 7) < .3 && Math.abs((minZ + maxZ) / 2 + 3) < .3, `it stands on the hut's place: ${now.detail.box}`);
    assert.ok(Math.abs(minY) < .35, `on the ground: ${minY}`);
    // The crates are where they were, and the hut's place is the same on the map. Its height is the land's to say: a house
    // keeps the ground level under it, where a tower as narrow as this one rides the land it stands on.
    assert.deepEqual([now.crates, now.cratesDrawn, now.hutAt[0], now.hutAt[2]], [before.crates, true, before.hutAt[0], before.hutAt[2]]);
    assert.deepEqual(now.report, [['Watchtower', true]]);
    // The entry in the history is this scene: same prompt and place, its source carrying the piece, its picture taken again.
    assert.equal(now.records.length, 1); assert.equal(now.shown, 1);
    const kept = now.records[0];
    assert.notEqual(kept.id, 'yard');
    assert.deepEqual([kept.prompt, kept.kind, kept.kept, kept.pieces, kept.hut, kept.shaft, kept.yard, kept.picture], ['A harbour yard with a hut and crates', 'level', 'kept', 1, true, true, true, 'data:image/jpeg;base64,']);
    // The model was asked for one thing, told what it replaces and the room it has; the task left the journal when it ended.
    const asked = await page.evaluate(() => window.prompts.map(entry => [entry.kind, /Create one original game asset: Watchtower\./.test(entry.prompt), /takes the place of the hut/.test(entry.prompt)]));
    assert.deepEqual(asked, [['part', true, true]]);
    assert.deepEqual(now.tasks, []);
    assert.equal(await card(page), null, 'the card is let go of when the edit is done');
    // Building a thing in edit mode paints nothing, with painting switched on as it is here: the image model is not run
    // until the person asks, and the bar says how much waits for it.
    const laid = page.painted.length;
    assert.equal(laid, 0, 'the edit ran the image model');
    assert.match(now.message, /not painted yet/);
    assert.match(await page.locator('[data-scene-edit-paint]').textContent(), /Paint \d+ surfaces?$/);

    // ── A surface: painted again from a new seed, and only that surface. ──
    await look(page);
    const lawn = await pointOf(page, [0, 0, 9]);
    await page.mouse.click(lawn.x, lawn.y);
    await page.waitForSelector('.scene-editor__popup');
    seen = await card(page);
    assert.deepEqual([seen.kind, seen.field, seen.regenerate, seen.repaint, seen.inside], ['surface', false, false, true, true]);
    await page.locator('[data-scene-edit-repaint]').click();
    await settled(page);
    now = await scene(page);
    assert.equal(now.error, ''); assert.match(now.message, /Saved/);
    assert.equal(page.painted.length, laid + 1, 'one picture, of that surface only, was asked of the image model');
    const repaint = JSON.parse(now.records[0].repaint), picture = page.painted.at(-1);
    assert.equal(repaint.length, 1);
    assert.ok(picture.prompt.toLowerCase().includes(repaint[0].description.toLowerCase().split(',')[0]), `the picture asked for is of that surface: ${picture.prompt} / ${repaint[0].description}`);
    assert.deepEqual([picture.auto_download, repaint[0].kind, repaint[0].seed > 0], [false, 'surface', true]);
    // Asked at the texture resolution chosen on this device: 1024 px where nobody chose another.
    assert.deepEqual([picture.width, picture.height], [1024, 1024]);
    assert.ok(now.wanted.some(([kind, description]) => kind === 'surface' && description === repaint[0].description), 'the scene on show wants that painting, so an export carries it');
    assert.deepEqual([now.records.length, now.records[0].pieces, now.records[0].hut, now.detail?.shaft, now.undo], [1, 1, true, true, 2], 'the tower is still there and both edits can be undone');
    const firstSeed = repaint[0].seed, firstKey = now.wanted.find(([, description]) => description === repaint[0].description)[2];

    // ── The sky: what surrounds the level. ──
    await look(page);
    const sky = await page.evaluate(() => { const rect = window.vm.threeViewer.renderer.domElement.getBoundingClientRect(); return { x: rect.left + rect.width * .82, y: rect.top + rect.height * .2 }; });
    await page.mouse.click(sky.x, sky.y);
    await page.waitForSelector('.scene-editor__popup');
    seen = await card(page);
    assert.deepEqual([seen.kind, seen.field, seen.repaint, seen.inside], ['background', true, false, true]);
    for (const option of ['openSea', 'coralAtoll', 'mountains', 'cityskyline', 'forest', 'desertDunes', 'snowyPeaks', 'nightSky']) assert.ok(seen.options.includes(option), `${option} is offered`);
    await page.locator('[data-scene-edit-option="coralAtoll"]').click();
    assert.equal(await page.locator('.scene-editor__popup textarea').inputValue(), 'Coral reef atoll');
    await page.evaluate(atoll => { window.prompts.length = 0; window.answers.background = atoll; }, ATOLL);
    await page.locator('.scene-editor__popup textarea').press('Enter');
    await settled(page);
    now = await scene(page);
    assert.equal(now.error, '');
    assert.deepEqual([now.background?.title, now.background?.reefs], ['Coral reef atoll', 14]);
    assert.ok(now.background.box[3] - now.background.box[0] > 150, `it lies around the level: ${now.background.box}`);
    assert.deepEqual([now.records.length, now.records[0].pieces, now.records[0].background, now.records[0].reef, now.records[0].hut, !!now.records[0].repaint, now.detail?.shaft], [1, 1, true, true, true, true, true]);
    assert.deepEqual(now.report, [['Watchtower', true], ['Coral reef atoll', true]]);
    const surround = await page.evaluate(() => window.prompts.map(entry => [entry.kind, /Create the surroundings of an existing level: Coral reef atoll\./.test(entry.prompt), /nothing nearer than/.test(entry.prompt)]));
    assert.deepEqual(surround, [['background', true, true]]);
    // The level is still framed and measured as itself: its surroundings are not its ground.
    const footprint = await page.evaluate(async () => { const { levelFootprint } = await import('/src/components/gen3d/sceneEdits.js'); return levelFootprint(window.vm.threeViewer.scene.getObjectByName('GeneratedObject')).size; });
    assert.ok(footprint[0] < 80 && footprint[1] < 80, `the level's own size: ${footprint}`);
    // The Background tool opens the same card without a click on the sky.
    await page.locator('[data-scene-edit-background]').click();
    assert.equal((await card(page)).kind, 'background');
    await page.keyboard.press('Escape');

    // ── An edit that cannot be built leaves everything as it was, and says why where it was asked and in the history. ──
    const good = now.records[0];
    await look(page);
    const crates = await pointOf(page, 'crates');
    await page.mouse.click(crates.x, crates.y);
    await page.waitForSelector('.scene-editor__popup');
    assert.equal((await card(page)).title, 'Crates');
    await page.locator('.scene-editor__popup textarea').fill('A lighthouse');
    await page.evaluate(broken => { window.prompts.length = 0; window.answers.part = broken; window.answers.repair = 'no edits'; }, BROKEN);
    await page.locator('[data-scene-edit-regenerate]').click();
    await settled(page);
    now = await scene(page);
    assert.match(now.error, /This edit could not be made: .*The scene is unchanged\./);
    assert.match(await page.locator('.scene-editor__popup [role="alert"]').textContent(), /could not be made/);
    assert.equal((await card(page)).inside, true, 'the card is still whole with the reason on it');
    assert.deepEqual(now.records, [good], 'the history entry is the one from before');
    assert.deepEqual([now.cratesDrawn, now.detail?.shaft, now.background?.reefs, now.undo], [true, true, 14, 3]);
    assert.deepEqual(now.tasks, [['failed', 'Edit: A lighthouse', true]]);
    assert.match(await page.locator('.bz-tasks__row--failed .bz-tasks__state').textContent(), /Failed/i);
    await page.locator('.bz-tasks__row--failed [aria-label="Dismiss"], .bz-tasks__row--failed .bz-iconbtn').first().click();
    await page.keyboard.press('Escape');

    // ── An edit that is stopped: the running state is on the card, with its way out. ──
    await look(page);
    const again = await pointOf(page, 'crates');
    await page.mouse.click(again.x, again.y);
    await page.waitForSelector('.scene-editor__popup');
    await page.locator('.scene-editor__popup textarea').fill('A rowing boat');
    await page.evaluate(() => { window.answers.part = 'hold'; });
    await page.locator('[data-scene-edit-regenerate]').click();
    await page.waitForSelector('[data-scene-edit-stop]');
    assert.match(await page.locator('.scene-editor__running p').textContent(), /Writing A rowing boat/);
    const running = await page.evaluate(() => ({ tasks: window.journal.tasks.value.map(task => [task.status, task.title]), toggle: document.querySelector('[data-scene-edit-toggle]').disabled, generate: window.vm.isLoading }));
    assert.deepEqual(running, { tasks: [['running', 'Edit: A rowing boat']], toggle: true, generate: true });
    await page.waitForFunction(() => !!window.pending);
    await page.locator('[data-scene-edit-stop]').click();
    await settled(page);
    now = await scene(page);
    assert.match(now.error, /Stopped\. The scene is unchanged\./);
    assert.deepEqual([now.records, now.tasks, now.cratesDrawn], [[good], [], true]);
    assert.equal(await page.evaluate(() => window.aborts), 1);
    await page.keyboard.press('Escape');

    // ── Undo puts back the scene from before the last edit: the surroundings go, the tower and the painted ground stay. ──
    await page.locator('[data-scene-edit-undo]').click();
    await settled(page);
    now = await scene(page);
    assert.match(now.message, /Edit undone/);
    assert.deepEqual([now.background, now.records.length, now.records[0].background, now.records[0].hut, !!now.records[0].repaint, now.detail?.shaft, now.undo], [null, 1, false, true, true, true, 2]);
    assert.ok(now.wanted.some(([, , key]) => key === firstKey), 'the ground keeps the painting it was given');

    // Painted again, the same surface gets another picture: a new seed, and a second request.
    await look(page);
    const lawnAgain = await pointOf(page, [0, 0, 9]);
    await page.mouse.click(lawnAgain.x, lawnAgain.y);
    await page.waitForSelector('[data-scene-edit-repaint]');
    await page.waitForTimeout(1100);
    await page.locator('[data-scene-edit-repaint]').click();
    await settled(page);
    now = await scene(page);
    const second = JSON.parse(now.records[0].repaint);
    assert.equal(now.error, '');
    assert.deepEqual([second.length, second[0].seed > firstSeed, page.painted.at(-1).prompt === picture.prompt, page.painted.at(-1).seed !== picture.seed], [1, true, true, true]);
    assert.ok(!now.wanted.some(([, , key]) => key === firstKey), 'the earlier painting is no longer wanted');

    // The stored scene is the whole of it: opened again from the history, it is built with the tower and the painting.
    await page.evaluate(async () => { await window.vm.applyInference(window.vm.objectInferences.at(-1)); });
    await page.waitForTimeout(500);
    now = await scene(page);
    assert.deepEqual([now.walls, now.detail?.shaft, now.background, now.report, now.undo], [false, true, null, [['Watchtower', true]], 0]);
    assert.ok(now.wanted.some(([, description]) => description === second[0].description));
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

// A small game: a ground, a wall to walk to, a player and something to collect.
const GAME_CODE = `setObjectInfo({title:'Market day',description:'A calm stroll to the bakery'});
 root.userData.worldScale=true;
 const ground=new THREE.Mesh(new THREE.BoxGeometry(40,1,40),new THREE.MeshStandardMaterial({color:0x5fa043,roughness:.95}));ground.position.y=-.5;ground.name='ground';root.add(ground);
 const wall=new THREE.Mesh(new THREE.BoxGeometry(6,3,.4),new THREE.MeshStandardMaterial({color:0x6f9fc0,roughness:.9}));wall.name='wall';wall.position.set(0,1.5,-4);root.add(wall);
 const hero=new THREE.Mesh(new THREE.CapsuleGeometry(.35,1,6,12),new THREE.MeshStandardMaterial({color:0xd94f3a}));hero.name='hero';hero.position.set(0,.9,6);root.add(hero);
 const session=GAME.create({title:'Market day',description:'A calm stroll to the bakery',objectives:[{id:'loaves',type:'collect',tag:'loaf',target:1,label:'Collect a loaf'}]});session.player(hero,{speed:5,camera:false});
 const loaf=new THREE.Mesh(new THREE.SphereGeometry(.25,12,8),new THREE.MeshStandardMaterial({color:0xd9a45a}));loaf.name='loaf';loaf.position.set(0,.5,2);root.add(loaf);
 session.actor('loaf',loaf,{tags:['loaf']});session.trigger('pick',loaf,{radius:.7,onEnter:g=>g.collect('loaf',1,'loaf')});session.start();`;

test('a game is edited in a narrow viewer, and a tokenized entry is kept as it was minted', { skip: !url, timeout: 600000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser, { width: 700, height: 1100 });
    await mount(page, { code: GAME_CODE, kind: 'game', prompt: 'A stroll to the bakery', nft: { tokenId: '7', contractAddress: '0x0000000000000000000000000000000000000001', transactionHash: '0x01' } });
    const minted = await page.evaluate(() => window.saved.unifiedObjectInferences[0].code);
    await page.locator('[data-scene-edit-toggle]').click();
    await page.waitForSelector('.scene-editor__hint');
    // The wall is put at the right edge of the view, where a card opened to the right of the click would be cut off.
    await page.evaluate(() => {
      document.querySelector('.viewer-wrapper').scrollIntoView({ block: 'center' });
      const viewer = window.vm.threeViewer; viewer.camera.position.set(-9, 7, 20); viewer.controls.target.set(-9, 1.5, 0); viewer.controls.update(); viewer.camera.updateMatrixWorld();
    });
    // The tools keep clear of the viewer's own controls and inside it.
    const layout = await page.evaluate(() => {
      const rect = selector => { const node = document.querySelector(selector); if (!node) return null; const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom }; };
      const bar = rect('.scene-editor__bar'), frame = rect('.viewer-wrapper'), hint = rect('.scene-editor__hint');
      const apart = other => !other || bar.right <= other.left || bar.left >= other.right || bar.bottom <= other.top || bar.top >= other.bottom;
      return { inside: bar.left >= frame.left && bar.right <= frame.right && hint.left >= frame.left && hint.right <= frame.right, navigation: apart(rect('.level-navigation')), fullscreen: apart(rect('.viewer-fullscreen')), hint: hint.top >= bar.bottom, width: frame.right - frame.left,
        background: !!document.querySelector('[data-scene-edit-background]') };
    });
    assert.ok(layout.width < 700, `a constrained viewer: ${layout.width}`);
    assert.deepEqual([layout.inside, layout.navigation, layout.fullscreen, layout.hint, layout.background], [true, true, true, true, true]);

    const wall = await pointOf(page, 'wall');
    await page.mouse.click(wall.x, wall.y);
    await page.waitForSelector('.scene-editor__popup');
    const seen = await card(page);
    assert.deepEqual([seen.kind, seen.title, seen.inside], ['object', 'Wall', true]);
    assert.ok(seen.options.length >= 4);
    await page.locator('.scene-editor__popup textarea').fill('A bakery stall');
    await page.evaluate(tower => { window.answers.part = tower; }, TOWER);
    await page.locator('[data-scene-edit-regenerate]').click();
    await settled(page);
    const now = await page.evaluate(() => {
      const viewer = window.vm.threeViewer, root = viewer.scene.getObjectByName('GeneratedObject'), records = window.saved.unifiedObjectInferences;
      return { error: window.vm.sceneEdit.error, piece: !!root.getObjectByName('wall_detail')?.getObjectByName('tower_shaft'), wallDrawn: root.getObjectByName('wall').visible && !root.getObjectByName('wall').userData.retired && !!root.getObjectByName('wall').material?.visible,
        report: viewer.describeSetPieces().report.map(entry => entry.ok), game: !!root.getObjectByName('hero') && !!root.getObjectByName('loaf'),
        records: records.map(record => ({ id: record.id, minted: !!record.nft, kind: record.assetKind, pieces: /H\.setPieces\(root,\[/.test(record.code), game: /GAME\.create\(/.test(record.code), order: record.code.indexOf('session.start()') < record.code.indexOf('H.setPieces(root,[') })), first: records[0].code };
    });
    assert.equal(now.error, '');
    assert.deepEqual([now.piece, now.report, now.game], [true, [true], true]);
    // The token points at the entry it was minted from: that one is as it was, and the edited game is an entry of its own.
    assert.equal(now.first, minted);
    assert.deepEqual(now.records.map(({ first, ...rest }) => rest), [{ id: 'yard', minted: true, kind: 'game', pieces: false, game: true, order: false },
      { id: now.records[1].id, minted: false, kind: 'game', pieces: true, game: true, order: true }]);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

// One object: a street lamp of three parts.
const LAMP = `setObjectInfo({title:'Street lamp',description:'A cast iron street lamp'});
 const base=new THREE.Mesh(new THREE.CylinderGeometry(.22,.3,.3,16),new THREE.MeshStandardMaterial({color:0x2c2f33,roughness:.6,metalness:.7}));base.name='base';base.position.y=.15;root.add(base);
 const post=new THREE.Mesh(new THREE.CylinderGeometry(.06,.08,2.6,12),new THREE.MeshStandardMaterial({color:0x2c2f33,roughness:.6,metalness:.7}));post.name='post';post.position.y=1.6;root.add(post);
 const lantern=new THREE.Mesh(new THREE.BoxGeometry(.4,.5,.4),new THREE.MeshStandardMaterial({color:0xf2d28a,roughness:.3,emissive:0x8a6a20}));lantern.name='lantern';lantern.position.y=3.1;root.add(lantern);`;

test('a single object has parts and surfaces but no surroundings, and repainting without the image model asks for it', { skip: !url, timeout: 600000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    await mount(page, { code: LAMP, kind: 'object', prompt: 'A cast iron street lamp' });
    await page.evaluate(() => document.querySelector('.viewer-wrapper').scrollIntoView({ block: 'center' }));
    await page.locator('[data-scene-edit-toggle]').click();
    await page.waitForSelector('.scene-editor__hint');
    assert.match(await page.locator('.scene-editor__hint').textContent(), /Click the object or one of its surfaces/);
    assert.equal(await page.locator('[data-scene-edit-background]').count(), 0, 'an object in a studio has no surroundings to ask for');
    // It holds still to be picked.
    assert.equal(await page.evaluate(() => window.vm.threeViewer.controls.autoRotate), false);
    // A click beside it selects nothing.
    const beside = await page.evaluate(() => { const rect = window.vm.threeViewer.renderer.domElement.getBoundingClientRect(); return { x: rect.left + rect.width * .08, y: rect.top + rect.height * .5 }; });
    await page.mouse.click(beside.x, beside.y);
    await page.waitForTimeout(200);
    assert.equal(await card(page), null);

    const lantern = await pointOf(page, 'lantern');
    await page.mouse.click(lantern.x, lantern.y);
    await page.waitForSelector('.scene-editor__popup');
    let seen = await card(page);
    // A lit lantern is a light, not a surface: it can be built again, not painted.
    assert.deepEqual([seen.kind, seen.title, seen.field, seen.repaint, seen.inside], ['object', 'Lantern', true, false, true]);
    assert.ok(seen.options.includes('lantern') || seen.options.includes('streetLamp'), `lights are offered for a lantern: ${seen.options}`);
    await page.keyboard.press('Escape');

    // The base and the post are the same iron. Painting the base again paints the base.
    const base = await pointOf(page, 'base');
    await page.mouse.click(base.x, base.y);
    await page.waitForSelector('[data-scene-edit-repaint]');
    seen = await card(page);
    assert.deepEqual([seen.kind, seen.title], ['object', 'Base']);
    await page.locator('[data-scene-edit-repaint]').click();
    await settled(page);
    const tagged = () => page.evaluate(() => {
      const root = window.vm.threeViewer.scene.getObjectByName('GeneratedObject'), record = window.saved.unifiedObjectInferences[0];
      const key = name => { let found = null; root.getObjectByName(name)?.traverse(node => { for (const material of [].concat(node.material ?? [])) found ??= material?.userData?.generated?.key ?? null; }); return found; };
      return { error: window.vm.sceneEdit.error, base: key('base'), post: key('post'), repaint: JSON.parse(record.code.match(/H\.repaint\?\.\(root,(\[.*\])\);/)?.[1] ?? '[]'), records: window.saved.unifiedObjectInferences.length };
    });
    let now = await tagged();
    assert.equal(now.error, '');
    assert.equal(page.painted.length, 1);
    assert.match(page.painted[0].prompt, /base/i);
    assert.ok(now.base && now.post !== now.base, `only the base wears the painting: ${JSON.stringify(now)}`);
    assert.deepEqual([now.records, now.repaint.length, now.repaint[0].match?.name, now.repaint[0].match?.color, typeof now.repaint[0].match?.part], [1, 1, '', '#2c2f33', 'string']);
    // Opened again from the history, the base is the one that wears it.
    const painted = now.base;
    await page.evaluate(async () => { await window.vm.applyInference(window.vm.objectInferences.at(-1)); });
    await page.waitForTimeout(500);
    now = await tagged();
    assert.deepEqual([now.base, now.post !== painted], [painted, true]);

    // The image model is not on this device. Repainting paints nothing and puts nothing else in its place: the model
    // is asked for, where every other download is.
    const source = await page.evaluate(() => window.saved.unifiedObjectInferences[0].code);
    page.imageModel = false;
    const post = await pointOf(page, 'base');
    await page.mouse.click(post.x, post.y);
    await page.waitForSelector('[data-scene-edit-repaint]');
    await page.locator('[data-scene-edit-repaint]').click();
    await settled(page);
    const after = await page.evaluate(() => ({ error: window.vm.sceneEdit.error, missing: window.vm.missingRequiredModels.map(model => model.category), needs: window.vm.needsDownload,
      code: window.saved.unifiedObjectInferences[0].code, records: window.saved.unifiedObjectInferences.length, text: document.querySelector('#app').textContent }));
    assert.match(after.error, /Repainting needs the Turbo image model\. It is listed under Download Required\./);
    assert.deepEqual([after.missing.includes('image'), after.needs, after.records, after.code === source, page.painted.length], [true, true, 1, true, 1]);
    assert.doesNotMatch(after.text, /fallback/i);
    assert.match(await page.locator('.scene-editor__popup [role="alert"]').textContent(), /Download Required/);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('the same clicks pick and edit on the GLSL renderer', { skip: !url, timeout: 600000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    await mount(page, { code: YARD, webgl: true });
    assert.equal(await page.evaluate(() => window.vm.threeViewer.backend), 'webgl');
    await look(page);
    await page.locator('[data-scene-edit-toggle]').click();
    await page.waitForSelector('.scene-editor__hint');
    await look(page);
    const hut = await pointOf(page, 'hut');
    await page.mouse.click(hut.x, hut.y);
    await page.waitForSelector('.scene-editor__popup');
    assert.deepEqual((({ kind, title, inside }) => [kind, title, inside])(await card(page)), ['object', 'Hut', true]);
    await page.locator('[data-scene-edit-option="cottage"]').click();
    await page.evaluate(tower => { window.answers.part = tower; }, TOWER);
    await page.locator('[data-scene-edit-regenerate]').click();
    await settled(page);
    let now = await scene(page);
    assert.equal(now.error, '');
    assert.deepEqual([now.walls, now.detail?.shaft, now.report, now.records[0].hut], [false, true, [['Stone cottage', true]], true]);
    assert.equal(await page.evaluate(() => window.vm.threeViewer.backend), 'webgl');
    const laid = page.painted.length;
    await look(page);
    const lawn = await pointOf(page, [0, 0, 9]);
    await page.mouse.click(lawn.x, lawn.y);
    await page.waitForSelector('[data-scene-edit-repaint]');
    assert.equal((await card(page)).kind, 'surface');
    await page.locator('[data-scene-edit-repaint]').click();
    await settled(page);
    now = await scene(page);
    assert.equal(now.error, '');
    assert.deepEqual([page.painted.length, JSON.parse(now.records[0].repaint).length], [laid + 1, 1]);
    const sky = await page.evaluate(() => { const rect = window.vm.threeViewer.renderer.domElement.getBoundingClientRect(); return { x: rect.left + rect.width * .82, y: rect.top + rect.height * .2 }; });
    await page.mouse.click(sky.x, sky.y);
    await page.waitForSelector('.scene-editor__popup');
    assert.equal((await card(page)).kind, 'background');
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('the texture resolution chosen is the size a painting is asked at, and the choice is kept', { skip: !url, timeout: 600000 }, async () => {
  // The setting was a time, from which the device worked out a size. A person thinks of a texture by its resolution:
  // that is what they choose now, and what it costs on this device is told beside each choice.
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    // A device that carries the image model from disk at every step: 512 px in 280 s, 1024 px in 700 s, 2048 px in forty minutes.
    page.pace = pixels => 140 + 140 * pixels / (512 * 512);
    await mount(page, { code: YARD });
    const choice = () => page.locator('[data-paint-size] .bz-3d-option').evaluateAll(buttons => buttons.map(button => [button.textContent.trim(), button.getAttribute('aria-pressed')]));
    assert.deepEqual(await choice(), [['512 px', 'false'], ['1024 px', 'true'], ['2048 px', 'false']]);
    assert.equal(await page.locator('[data-paint-time]').count(), 0, 'no time is asked for any more');
    await page.locator('[data-scene-edit-toggle]').click();
    await page.waitForSelector('.scene-editor__hint');
    // The lawn is painted again, and the size the image model was asked for is what comes back.
    const repainted = async () => {
      await look(page);
      const lawn = await pointOf(page, [0, 0, 9]);
      await page.mouse.click(lawn.x, lawn.y);
      await page.waitForSelector('[data-scene-edit-repaint]');
      await page.locator('[data-scene-edit-repaint]').click();
      await settled(page);
      assert.equal((await scene(page)).error, '');
      await page.keyboard.press('Escape');
      return [page.painted.at(-1).width, page.painted.at(-1).height];
    };
    // Nothing timed yet, then twelve minutes for one painting: the size is the one chosen both times. It no longer follows the clock.
    assert.deepEqual(await repainted(), [1024, 1024]);
    assert.deepEqual(await repainted(), [1024, 1024]);
    // What each resolution costs here is told once the device has timed a painting.
    const costs = await page.locator('[data-paint-size] .bz-3d-option').evaluateAll(buttons => buttons.map(button => Number(button.title.match(/About (\d+) min/)?.[1])));
    assert.ok(costs[0] < costs[1] && costs[1] < costs[2] && costs[1] === 12, `minutes a painting: ${costs}`);
    await page.locator('[data-paint-size] .bz-3d-option').nth(0).click();
    assert.deepEqual(await repainted(), [512, 512]);
    await page.locator('[data-paint-size] .bz-3d-option').nth(2).click();
    assert.deepEqual(await repainted(), [2048, 2048]);
    // The choice is this device's, kept for the next session.
    assert.equal(await page.evaluate(() => localStorage.getItem('bonzai-3d-paint-size')), '2048');
    await page.locator('[data-scene-edit-toggle]').click();
    await page.evaluate(() => window.app.unmount());
    await mount(page, { code: YARD });
    assert.deepEqual((await choice()).map(([, pressed]) => pressed), ['false', 'false', 'true']);
    // With nothing painted, and no edit mode to paint in by hand, there is no resolution to choose.
    await page.getByRole('switch', { name: 'Paint textures', exact: true }).click();
    assert.equal(await page.locator('[data-paint-size]').count(), 0);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('in edit mode a thing is built without a painting being made, and what waits is painted when the person asks', { skip: !url, timeout: 600000 }, async () => {
  // A painting is minutes of work for the image model. Every thing built in edit mode used to start one, while the
  // person was still trying things out. Nothing is painted there now until they choose Paint, which says how much waits.
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    await mount(page, { code: YARD });
    await page.locator('[data-scene-edit-toggle]').click();
    await page.waitForSelector('.scene-editor__hint');
    await look(page);
    const hut = await pointOf(page, 'hut');
    await page.mouse.click(hut.x, hut.y);
    await page.waitForSelector('.scene-editor__popup');
    await page.locator('[data-scene-edit-option="watchtower"]').click();
    await page.evaluate(tower => { window.answers.part = tower; }, TOWER);
    // Nothing the person sees while the thing is built speaks of painting.
    await page.evaluate(() => { window.said = new Set(); window.saying = setInterval(() => { window.said.add(window.vm.sceneEdit.status); window.said.add(window.vm.productionStage); }, 30); });
    await page.locator('[data-scene-edit-regenerate]').click();
    await settled(page);
    const state = () => page.evaluate(() => ({ error: window.vm.sceneEdit.error, message: window.vm.sceneEdit.message, waiting: window.vm.paintWaiting, button: document.querySelector('[data-scene-edit-paint]')?.textContent.replace('format_paint', '').trim() ?? null,
      tower: !!window.vm.threeViewer.scene.getObjectByName('GeneratedObject').getObjectByName('tower_shaft'), records: window.saved.unifiedObjectInferences.length, undo: window.vm.sceneEditUndo.length }));
    let now = await state();
    const said = await page.evaluate(() => { clearInterval(window.saying); return [...window.said].filter(text => /paint/i.test(String(text))); });
    assert.deepEqual([now.error, now.tower, page.painted.length, said], ['', true, 0, []], 'the tower stands, and the image model was not run for it');
    assert.match(now.message, /Saved\. What is new is not painted yet/);
    assert.ok(now.waiting >= 1, 'the scene has surfaces that wait for a painting');
    assert.equal(now.button, `Paint ${now.waiting} surface${now.waiting === 1 ? '' : 's'}`, 'the bar says how many');
    assert.match(await page.locator('[data-scene-edit-paint]').getAttribute('title'), /at 1024 px/);

    // The person asks: each is painted once, at the resolution chosen, and the entry in the history takes its new picture.
    const waiting = now.waiting;
    await page.locator('[data-scene-edit-paint]').click();
    await settled(page);
    now = await state();
    assert.deepEqual([now.error, now.waiting, now.button, now.records, now.undo], ['', 0, null, 1, 1]);
    assert.match(now.message, /Painted/);
    assert.deepEqual(page.painted.map(job => [job.width, job.height, job.auto_download]), Array.from({ length: waiting }, () => [1024, 1024, false]));
    assert.equal(new Set(page.painted.map(job => job.prompt)).size, waiting, 'each surface once');

    // A higher resolution: what was painted for less waits again. Choosing it paints nothing by itself.
    await page.locator('[data-paint-size] .bz-3d-option').nth(2).click();
    await page.waitForFunction(count => window.vm.paintWaiting === count, waiting);
    assert.equal(page.painted.length, waiting, 'choosing a resolution ran the image model');
    assert.match(await page.locator('[data-scene-edit-paint]').getAttribute('title'), /at 2048 px/);
    // Undo builds the scene from before the edit, and paints nothing either.
    await page.locator('[data-scene-edit-undo]').click();
    await settled(page);
    assert.equal(page.painted.length, waiting);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});
