// A generation outlives the page and the view that began it. Only the local model's answers and the application
// store are simulated (in this process, as the main process holds them: they survive a refresh of the window); the
// workspace, the journal of running tasks, the renderer and the history are the app's own.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/generation-resume.browser.test.mjs
//
// What this guards: a Scout Mech had been planned and was being written when the window refreshed. Nothing was left
// of it: no entry in the history, no object in the scene, and the model went on writing an answer for nobody. Whatever
// task is running has to be in its history, and what it had reached has to be gone on from.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;

const PROMPT = 'Model an original reusable game asset. Prioritize silhouette, actual cross-sections, openings, attached parts and believable material boundaries. Use meters consistently, ground at y=0 and put the pivot at its logical placement point.\nASSET: Scout Mech. A compact two-legged scout with articulated hips, feet, torso, sensor head and contrasting team panels.\nIntended use: Turn-based tactics.';
// The thirteen parts of the blueprint that "gave nothing", as boxes that stand where the plan puts them.
const PARTS = [['feet', .5, .08, .3, .04, 0], ['ankles', .4, .08, .1, .12, 0], ['shins', .4, .3, .1, .31, 0], ['knees', .42, .1, .12, .51, 0], ['thighs', .4, .26, .12, .69, 0], ['hip_guards', .56, .1, .2, .87, 0],
  ['torso_shell', .46, .24, .34, 1.04, 0], ['sensor_bay', .3, .06, .2, 1.19, 0], ['chest_panel', .3, .16, .02, 1.04, .18], ['backpack_pod', .3, .2, .1, 1.04, -.22], ['sensor_head', .22, .1, .22, 1.27, 0],
  ['sensor_aperture', .1, .05, .02, 1.27, .12], ['control_arm', .04, .2, .04, 1.02, .26]];
const PLAN = { version: 1, mechanism: 'Two-legged articulated scout mech: feet carry ankles, shins, knees and thighs up to hip guards under a torso shell with a sensor head.',
  parts: PARTS.map(([id, w, h, d, y, z]) => ({ id, role: `The ${id.replace('_', ' ')} of the scout mech`, surface: id === 'sensor_aperture' ? 'glass' : 'opaque', bounds: [[-w / 2, y - h / 2, z - d / 2], [w / 2, y + h / 2, z + d / 2]] })), relations: [] };
const line = ([id, w, h, d, y, z]) => `{ const m = new THREE.Mesh(new THREE.BoxGeometry(${w}, ${h}, ${d}), new THREE.MeshStandardMaterial({ color: 0x7d8790, roughness: .7, metalness: .4 })); m.name = '${id}'; m.position.set(0, ${y}, ${z}); root.add(m); }`;
const WHOLE = [`setObjectInfo({ title: 'Scout Mech', description: 'A compact two-legged scout' });`, ...PARTS.map(line)].join('\n');
// Up to here the model had written when the page went away: in the middle of the line of the ninth part.
const CUT = WHOLE.indexOf("m.name = 'chest_panel'") - 20;
const shown = prompt => prompt.slice(prompt.indexOf('SCENE SO FAR:') + 14, prompt.lastIndexOf('\n\nContinue from the next line now.'));
const kindOf = prompt => (prompt.startsWith('Design a coherent functional assembly') ? 'plan' : prompt.startsWith('You were writing the Three.js scene below') ? 'rest' : prompt.includes('\nMeasured issues: ') ? 'rebuild'
  : /\nRETRY: /.test(prompt) ? 'retry' : prompt.includes('ASSET: Scout Mech') && prompt.includes('ASSEMBLY PLAN (advisory)') ? 'scene' : 'other');

// What the main process holds for the window: the application store, and the requests the model is answering.
// A request a page began and never heard the end of is still being answered after that page is gone.
function mainProcess() {
  const main = { saved: {}, calls: [], answering: 0, stopped: 0, answers: {}, context: 32768 };
  main.handle = async (_source, method, ...given) => {
    if (method === 'get') return main.saved[given[0]] ?? null;
    if (method === 'set') { main.saved[given[0]] = given[1]; return true; }
    if (method === 'ask') {
      const [prompt, maxTokens] = given, kind = kindOf(prompt);
      main.calls.push({ kind, prompt, maxTokens, stoppedBefore: main.stopped, answeringBefore: main.answering });
      main.answering++;
      const answer = main.answers[kind];
      return typeof answer === 'function' ? answer(prompt) : answer ?? { text: '{"edits":[]}' };
    }
    if (method === 'done') { main.answering = Math.max(0, main.answering - 1); return true; }
    // model-abort-chat-stream: ends the oldest request of this window, and says whether there was one.
    if (method === 'abort') { if (!main.answering) return false; main.answering--; main.stopped++; return true; }
    throw new Error(`unknown ${method}`);
  };
  main.of = kind => main.calls.filter(call => call.kind === kind);
  return main;
}

const HTML = `<!doctype html><html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="app"></div><script type="module">
  const source = await fetch('/src/components/Generative3D.vue').then(r => r.text());
  const runtime = source.match(/from ["']([^"']*\\/vue\\.js(?:\\?[^"']*)?)["']/)[1];
  const { createApp } = await import(runtime), { default: Component } = await import('/src/components/Generative3D.vue');
  const { createI18nPlugin } = await import('/src/i18n/index.js'), { vTip } = await import('/src/services/guide/tooltip.js');
  window.openView = () => { window.app = createApp(Component).use(createI18nPlugin()).directive('tip', vTip); window.vm = window.app.mount('#app'); };
  window.closeView = () => { window.app.unmount(); window.vm = null; };
  window.openView();
</script></body></html>`;

// The window's side of the main process, installed before the app on every load of the page.
function preload() {
  const listeners = new Set(), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const say = async (text, from, to, { pace = 0, chunk = 40 }) => { for (let at = from; at < to; at += chunk) { const piece = text.slice(at, Math.min(to, at + chunk)); for (const heard of [...listeners]) heard(piece); if (pace) await wait(pace); } };
  window.release = () => {}; window.released = new Promise(resolve => { window.release = resolve; });
  window.electronAPI = {
    store: { get: async (key, fallback) => (await window.__main('get', key)) ?? fallback, set: async (key, value) => window.__main('set', key, JSON.parse(JSON.stringify(value))) },
    checkModel: async () => true, loadModel: async () => ({ success: true }), resetChat: async () => {}, getSystemInfo: async () => ({}),
    completionBudget: async (prompt, maxTokens) => { const promptTokens = Math.ceil(String(prompt).length / 3), available = 32768 - promptTokens - 256; if (available < 512) throw new Error(`This prompt needs ${promptTokens} tokens but the loaded model has 32768 context tokens.`); return { context: 32768, promptTokens, maxTokens: Math.min(Math.max(1, maxTokens), available), available }; },
    onChatToken: heard => { listeners.add(heard); return () => listeners.delete(heard); },
    chatStream: async (prompt, options = {}) => {
      const answer = await window.__main('ask', prompt, options.maxTokens ?? null);
      if (answer.error) { await window.__main('done'); throw new Error(answer.error); }
      const text = answer.text, pause = answer.pauseAt ?? text.length;
      await say(text, 0, pause, answer);
      // The model is in the middle of its answer: it goes on when the test lets it, or never (the page is refreshed).
      if (answer.pauseAt != null) { window.writing = true; await window.released; await say(text, pause, text.length, answer); }
      await window.__main('done');
      return { text, finishReason: answer.finishReason || 'stop', tokenCount: answer.tokenCount ?? Math.ceil(text.length / 3) };
    },
    abortChatStream: () => window.__main('abort'),
    analyzeLocalImage: async () => ({ response: JSON.stringify({ score: .9, silhouette: .9, proportions: .9, materials: .9, criticalDetails: .9, verdict: 'pass', defects: [] }) }),
  };
}

const READY = () => window.vm?.threeViewer?.isReady && window.vm.isModel && !window.vm.threeViewer.isGenerating && !!window.vm.threeViewer.scene.getObjectByName('GeneratedObject');
async function open(browser, main, { before } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.route('**/generation-resume.html', route => route.fulfill({ contentType: 'text/html', body: HTML }));
  await page.exposeBinding('__main', main.handle);
  await page.addInitScript(preload);
  if (before) { await page.goto(`${url}/src/assets/tokens.css`); await page.evaluate(before.run, before.given); }
  await page.goto(`${url}/generation-resume.html`);
  await page.waitForFunction(READY, null, { timeout: 90000 });
  return page;
}
const submit = (page, prompt = PROMPT) => page.evaluate(prompt => { const vm = window.vm; vm.creationMode = 'object'; vm.form.prompt = prompt; window.generation = vm.onSubmit(); }, prompt);
// What stands in the history and in the scene once nothing is running.
const settled = async page => {
  await page.waitForFunction(() => window.vm && !window.vm.isLoading && !window.vm.unfinishedTasks.some(task => task.status === 'running'), null, { timeout: 120000 });
  return page.evaluate(prompt => {
    const vm = window.vm, record = vm.objectInferences.find(item => item.prompt === prompt), root = vm.threeViewer.scene.getObjectByName('GeneratedObject');
    const standing = new Set(); root?.traverse(node => { if (node.name) standing.add(node.name); });
    return { saved: record ? { success: record.success, hasCode: /sensor_aperture/.test(record.code || '') } : null, records: vm.objectInferences.filter(item => item.prompt === prompt).length,
      standing: [...standing], tasks: vm.unfinishedTasks.map(task => ({ status: task.status, stage: task.stage, error: task.error })), rows: document.querySelectorAll('[data-task]').length,
      stored: JSON.parse(localStorage.getItem('bonzai.runningTasks.v1') || '[]').length, partials: Object.keys(localStorage).filter(key => key.startsWith('bonzai.runningTasks.partial:')).length, status: vm.lastStatus };
  }, PROMPT);
};
const rowOf = page => page.evaluate(() => { const row = document.querySelector('[data-task]'); return row ? { status: row.dataset.status, text: row.innerText.replace(/\s+/g, ' ').trim(), buttons: [...row.querySelectorAll('button')].map(button => button.getAttribute('aria-label') || button.innerText.trim()),
  // What the state line's tip says, as a screen reader is given it: the reason of a failure.
  reason: document.getElementById(row.querySelector('.bz-tasks__state')?.getAttribute('aria-describedby'))?.textContent ?? null, stateFocusable: row.querySelector('.bz-tasks__state')?.tabIndex === 0 } : null; });
const builtParts = result => PARTS.map(([id]) => id).filter(id => result.standing.includes(id));

test('a generation the window was refreshed in the middle of is in the history, and is gone on with from where it was', { skip: !url, timeout: 300000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const main = mainProcess(), page = await open(browser, main);
    main.answers = { plan: { text: JSON.stringify(PLAN) }, scene: { text: WHOLE, pace: 60, chunk: 30, pauseAt: CUT },
      // The rest of the scene, from the line after the last one the request shows.
      rest: prompt => ({ text: WHOLE.slice(shown(prompt).length + 1), pace: 2, chunk: 200 }) };
    await submit(page);

    // It is in the history from the moment it starts, under the name of what was asked for.
    await page.waitForSelector('[data-task][data-status="running"]', { timeout: 30000 });
    const running = await rowOf(page);
    assert.match(running.text, /^progress_activity Scout Mech /);
    assert.deepEqual(running.buttons, [], 'a task at work is neither resumed nor dismissed');
    // The model is part of the way through its answer, and what it has written is kept as it grows.
    await page.waitForFunction(() => window.writing && Object.entries(localStorage).some(([key, value]) => key.startsWith('bonzai.runningTasks.partial:') && value.length > 900), null, { timeout: 60000 });
    assert.equal(main.answering, 1);
    assert.deepEqual([main.of('plan').length, main.of('scene').length], [1, 1]);

    await page.reload();
    await page.waitForFunction(READY, null, { timeout: 90000 });
    const result = await settled(page);

    // The object the refresh interrupted is built, shown, and in the history proper. Nothing is left unfinished.
    assert.deepEqual(result.saved, { success: true, hasCode: true }, JSON.stringify(result));
    assert.equal(result.records, 1);
    assert.equal(builtParts(result).length, PARTS.length, `parts standing in the scene: ${builtParts(result)}`);
    assert.deepEqual([result.tasks, result.rows, result.stored, result.partials], [[], 0, 0, 0]);
    // The request the first page left the model answering was stopped before anything else was asked of it.
    assert.equal(main.stopped, 1);
    const [rest] = main.of('rest');
    assert.deepEqual([rest.stoppedBefore, rest.answeringBefore], [1, 0]);
    // It went on from what it had reached: the plan was not designed again, and the scene was not started again.
    assert.equal(main.of('plan').length, 1, 'the blueprint it already had was used');
    assert.equal(main.of('scene').length, 1, 'the scene was carried on, not asked for from the top');
    assert.equal(main.of('rest').length, 1);
    assert.match(shown(rest.prompt), /m\.name = 'feet'/);
    assert.match(shown(rest.prompt), /m\.name = 'thighs'/, 'what the model had written before the refresh is shown as written');
    assert.doesNotMatch(shown(rest.prompt), /m\.name = 'chest_panel'/, 'the line the refresh cut is not');
    assert.match(rest.prompt, /ASSEMBLY PLAN \(advisory\):[\s\S]*control_arm/, 'the parts still to build are named');
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a generation whose view was closed keeps what the model writes, and the next view builds it', { skip: !url, timeout: 300000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const main = mainProcess(), page = await open(browser, main);
    main.answers = { plan: { text: JSON.stringify(PLAN) }, scene: { text: WHOLE, pace: 20, chunk: 60, pauseAt: CUT } };
    await submit(page);
    await page.waitForFunction(() => window.writing, null, { timeout: 60000 });

    // Another tab of the app is opened: the 3D view is destroyed while the model writes. Then it is opened again.
    await page.evaluate(() => { window.closeView(); window.openView(); });
    await page.waitForFunction(READY, null, { timeout: 90000 });
    // The task is still at work, and the new view shows it so and starts nothing beside it.
    const during = await page.evaluate(() => ({ row: document.querySelector('[data-task]')?.dataset.status, elsewhere: window.vm.generatingElsewhere, loading: window.vm.isLoading }));
    assert.deepEqual(during, { row: 'running', elsewhere: true, loading: false });
    await page.evaluate(() => { window.vm.form.prompt = 'A second object meanwhile'; return window.vm.onSubmit(); });
    assert.equal(main.calls.length, 2, 'nothing is asked of the model beside the task at work');

    // The model finishes its answer for a view that is gone. The scene it wrote is kept, and built by the view that is there.
    await page.evaluate(() => window.release());
    const result = await settled(page);
    assert.deepEqual(result.saved, { success: true, hasCode: true }, JSON.stringify(result));
    assert.equal(builtParts(result).length, PARTS.length);
    assert.deepEqual([result.tasks, result.rows, result.stored], [[], 0, 0]);
    assert.deepEqual([main.of('plan').length, main.of('scene').length, main.of('rest').length, main.of('retry').length], [1, 1, 0, 0], 'the scene was written once');
    assert.equal(main.stopped, 0, 'the model was left to finish');
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a generation that fails stays in the history with its reason, to be tried again or dismissed', { skip: !url, timeout: 300000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const main = mainProcess(), page = await open(browser, main);
    main.answers = { plan: { text: JSON.stringify(PLAN) }, scene: { error: 'The model process ended unexpectedly.' } };
    await submit(page);
    await page.evaluate(() => window.generation);
    const failed = await rowOf(page);
    assert.equal(failed.status, 'failed');
    assert.match(failed.text, /Scout Mech/);
    // The row says in the reader's words that it stopped. The reason the model gave is not lost: it is the tip of
    // that line, which the keyboard reaches.
    assert.match(failed.text, /Stopped by an error/);
    assert.doesNotMatch(failed.text, /The model process ended unexpectedly/);
    assert.deepEqual([failed.reason, failed.stateFocusable], ['The model process ended unexpectedly.', true]);
    assert.deepEqual(failed.buttons, ['Try again', 'Remove from history']);

    // Trying again starts it afresh from its prompt.
    main.answers.scene = { text: WHOLE };
    await page.click('[data-task] .bz-btn');
    const result = await settled(page);
    assert.deepEqual(result.saved, { success: true, hasCode: true }, JSON.stringify(result));
    assert.deepEqual([result.tasks, result.rows], [[], 0]);
    assert.equal(main.of('plan').length, 2, 'a failed generation is started again, not resumed');

    // A failure the person does not want to try again is dismissed.
    main.answers.scene = { error: 'The model process ended unexpectedly.' };
    await submit(page, PROMPT.replace('Scout Mech', 'Scout Drone'));
    await page.evaluate(() => window.generation);
    assert.equal((await rowOf(page)).status, 'failed');
    await page.click('[data-task] .bz-iconbtn');
    await page.waitForFunction(() => !document.querySelector('[data-task]'));
    assert.equal(await page.evaluate(() => localStorage.getItem('bonzai.runningTasks.v1')), '[]');
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a generation found long after it was cut short waits to be resumed, and goes on from its blueprint', { skip: !url, timeout: 300000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const main = mainProcess();
    main.answers = { scene: { text: WHOLE } };
    // What a page that was closed two days ago in the middle of a generation left behind: a planned Scout Mech.
    const left = { id: 'left-two-days-ago', kind: 'object', status: 'running', lifetime: 'a page long gone', title: 'Scout Mech', prompt: PROMPT, mode: 'object', restart: false, replacedId: '', stage: 'Building Scene',
      checkpoint: { plan: PLAN, blueprint: JSON.stringify(PLAN) } };
    const page = await open(browser, main, { before: { given: left, run: task => { const at = Date.now() - 2 * 24 * 3600 * 1000; localStorage.setItem('bonzai.runningTasks.v1', JSON.stringify([{ ...task, startedAt: at, updatedAt: at }])); } } });
    await page.waitForSelector('[data-task][data-status="interrupted"]', { timeout: 30000 });
    // Time enough for a task that goes on by itself to have begun.
    await page.waitForTimeout(1500);
    const waiting = await rowOf(page);
    assert.equal(waiting.status, 'interrupted');
    assert.match(waiting.text, /Scout Mech/);
    assert.deepEqual(waiting.buttons, ['Resume', 'Remove from history']);
    assert.equal(main.calls.length, 0, 'nothing was asked of the model for a task found days later');

    await page.click('[data-task] .bz-btn');
    const result = await settled(page);
    assert.deepEqual(result.saved, { success: true, hasCode: true }, JSON.stringify(result));
    assert.equal(builtParts(result).length, PARTS.length);
    assert.deepEqual([result.tasks, result.rows, result.stored], [[], 0, 0]);
    assert.deepEqual([main.of('plan').length, main.of('scene').length], [0, 1], 'the blueprint it had was built from');
    assert.match(main.of('scene')[0].prompt, /control_arm/);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});
