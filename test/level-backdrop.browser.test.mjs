// A level and what surrounds it, in a real browser: the level is finished as it was before it had surroundings.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/level-backdrop.browser.test.mjs
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.BONZAI_UI_URL;
const M = color => `new THREE.MeshStandardMaterial({color:${color},roughness:.95})`;
const part = (name, geometry, material, [x, y, z]) => `{const m=new THREE.Mesh(${geometry},${material});m.name='${name}';m.position.set(${x},${y},${z});m.castShadow=m.receiveShadow=true;root.add(m);}`;
// A clearing 30 m across, as a model writes it: grass, a patch of meadow, a hut, a boulder and three trees.
const CLEARING = `setObjectInfo({title:'Forest clearing',description:'A clearing with a hut'});root.userData.worldScale=true;
  ${part('ground', 'new THREE.BoxGeometry(30,1,30)', M('0x6f8f4f'), [0, -.5, 0])}
  ${part('meadow', 'new THREE.BoxGeometry(10,.1,10)', M('0x5f9a42'), [5, .05, 5])}
  ${part('hut', 'new THREE.BoxGeometry(4,3,4)', M('0x8a6a4a'), [-6, 1.5, -5])}
  ${part('boulder_rock', 'new THREE.BoxGeometry(2,1.4,2)', M('0x77736b'), [7, .7, -7])}
  root.add(H.trees('broadleaf',[[-10,0,8],[10,0,-2],[2,0,-11]],{height:7}));
  root.userData.entry={x:0,y:1.7,z:12};`;
// What a model answers when asked to surround it with a coral reef atoll: reefs out where it was told to reach, and
// its sea as a ring that stops short of the level, at the height of the level's own ground.
const ATOLL = `for(let i=0;i<14;i++){const a=i/14*Math.PI*2;const reef=new THREE.Mesh(new THREE.SphereGeometry(7,14,10),${M('0xd9c79a')});reef.name='reef_'+i;reef.scale.y=.25;reef.position.set(Math.cos(a)*141,-.4,Math.sin(a)*141);root.add(reef);}
  {const sea=new THREE.Mesh(new THREE.RingGeometry(23,160,64),new THREE.MeshStandardMaterial({color:0x1f8fb0,roughness:.3}));sea.name='sea';sea.rotation.x=-Math.PI/2;root.add(sea);}`;
// The same reefs with no sea drawn at all.
const REEFS = ATOLL.split('\n')[0];

async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error') page.problems.push(message.text()); });
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body style="margin:0"><div id="app" style="height:700px"></div></body></html>');
  await page.evaluate(async () => {
    const source = await fetch('/src/components/ThreeViewer.vue').then(r => r.text()), runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp } = await import(runtime), { default: Viewer } = await import('/src/components/ThreeViewer.vue');
    const { normalizeLLMCode } = await import('/src/components/Generative3D.vue'), { replaceBackground } = await import('/src/components/gen3d/sceneEdits.js');
    window.viewer = createApp(Viewer, { enablePhysics: false }).mount('#app');
    // The level as the engine finished it: what it took for ground, what grows and lives on it, its sea and its measure.
    window.built = async (level, surroundings = null) => {
      const v = window.viewer, code = surroundings ? replaceBackground(level, { title: surroundings.title, seed: 'b1', code: surroundings.code }).code : level;
      v.describeScene('A forest clearing with a hut');
      await v.applyModuleCode(normalizeLLMCode(code), 'replace', { kind: 'level' });
      const root = v.scene.getObjectByName('GeneratedObject'), backdrop = root.children.find(child => child.userData.background) ?? null;
      const inBackdrop = node => { for (let at = node; at && at !== root; at = at.parent) if (at.userData?.background) return true; return false; };
      const grounds = [], seas = [], animals = []; let cover = 0, relief = 0, reefs = 0, measured = 0, unmeasured = 0;
      root.updateMatrixWorld(true);
      root.traverse(node => {
        if (node.userData?.retired) return;
        if (inBackdrop(node)) { if (/^reef_/.test(node.name)) reefs++; if (node.isMesh) node.userData.excludeFromBBox ? unmeasured++ : measured++; return; }
        if (node.isMesh && node.userData.groundFrom) { grounds.push(`${node.name}:${node.userData.groundFrom}`); node.geometry.computeBoundingBox(); relief = Math.max(relief, node.geometry.attributes.position.count); }
        if (node.name === 'water_horizon') { const sea = node.parent; sea.geometry.computeBoundingBox(); seas.push(Math.round(sea.geometry.boundingBox.clone().applyMatrix4(sea.matrixWorld).max.y * 100) / 100); }
        if (node.userData?.generatedBy === 'wildlife' && node.userData.species) animals.push(node.userData.species);
      });
      root.getObjectByName('ground_cover')?.traverse(node => { if (node.isInstancedMesh) cover += node.count; });
      const size = v._levelBounds?.getSize(v._levelBounds.min.clone());
      return { grounds: grounds.sort(), cover, relief, animals: [...new Set(animals)].sort(), seas, reefs, backdrop: backdrop ? { title: backdrop.userData.title, measured, unmeasured } : null,
        across: size ? Math.round(Math.max(size.x, size.z)) : null, report: (root.userData.setPieces ?? []).map(entry => [entry.title, entry.ok]) };
    };
  });
  await page.waitForFunction(() => window.viewer?.isReady, { timeout: 60000 });
  return page;
}

test('a level surrounded with a coral reef atoll keeps its ground, its grass and its animals, and stands in a sea', { skip: !url, timeout: 420000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] }));
  try {
    const page = await open(browser);
    const alone = await page.evaluate(code => window.built(code), CLEARING);
    assert.deepEqual(alone.grounds, ['ground:grass', 'meadow:grass']);
    assert.ok(alone.cover > 500 && alone.relief > 100, `a clearing is grown over and rolls: ${alone.cover} plants, ${alone.relief} points of ground`);
    assert.deepEqual(alone.seas, []);

    // Finished together with its surroundings, this level lost all of it: 30 m is no part of a scene 290 m across,
    // and a sea drawn at the height of its ground made that ground a sea bed.
    const atoll = await page.evaluate(([level, code]) => window.built(level, { title: 'Coral reef atoll', code }), [CLEARING, ATOLL]);
    assert.deepEqual(atoll.report, [['Coral reef atoll', true]]);
    assert.deepEqual(atoll.grounds, alone.grounds, 'the level\'s ground is still its ground');
    assert.ok(atoll.relief >= alone.relief, 'and still land that rolls');
    assert.ok(atoll.cover >= alone.cover * .8, `it is still grown over: ${atoll.cover} plants where there were ${alone.cover}`);
    for (const species of alone.animals) assert.ok(atoll.animals.includes(species), `the ${species} that lived there still do: ${atoll.animals}`);
    assert.equal(atoll.seas.length, 1, 'one sea, on to the horizon');
    assert.ok(atoll.seas[0] < -.1 && atoll.seas[0] > -1, `a step below the level's ground, which it does not flood: ${atoll.seas[0]}`);
    assert.equal(atoll.reefs, 14);
    assert.deepEqual([atoll.backdrop.title, atoll.backdrop.measured], ['Coral reef atoll', 0], 'what surrounds the level is no part of its measure');
    assert.ok(atoll.across <= alone.across + 2, `the level is framed as it was: ${atoll.across} m across, ${alone.across} m before`);

    // Asked for an atoll, a model may draw the reef and no water: surroundings that are about the sea have one all the same.
    const dry = await page.evaluate(([level, code]) => window.built(level, { title: 'Coral reef atoll', code }), [CLEARING, REEFS]);
    assert.deepEqual([dry.grounds, dry.seas.length, dry.reefs], [alone.grounds, 1, 14]);
    assert.ok(dry.cover >= alone.cover * .8);
    // A ring of hills is not the sea, and is given none.
    const hills = await page.evaluate(([level, code]) => window.built(level, { title: 'Rolling hills', code }), [CLEARING, REEFS]);
    assert.deepEqual([hills.grounds, hills.seas, hills.reefs], [alone.grounds, [], 14]);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});
