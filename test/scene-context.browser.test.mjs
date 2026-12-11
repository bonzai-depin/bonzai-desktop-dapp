// A whole generation through the 3D workspace's Submit action on a model loaded with a small context. Only the local
// model's answers are simulated; the prompts, the budget arithmetic, the renderer and the history are the app's own.
// BONZAI_UI_URL=http://localhost:5173 node --test --test-concurrency=1 test/scene-context.browser.test.mjs
//
// What this guards: a level with a long plan left a 16k context about 4k tokens to be written in. The scene stopped
// mid-line, the retry was asked with the same prompt and more text, and the generation ended on
// "Only 4092 output tokens fit in the loaded 16384-token context". A generation must not end for want of room.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;

async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.problems = [];
  page.on('pageerror', error => page.problems.push(error.message));
  await page.route('**/*', route => (new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><body><div id="app"></div></body></html>');
  await page.evaluate(async () => {
    const source = await fetch('/src/components/Generative3D.vue').then(r => r.text());
    const runtime = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp } = await import(runtime), { default: Component } = await import('/src/components/Generative3D.vue');
    const { createI18nPlugin } = await import('/src/i18n/index.js');
    // A harbour of twenty parts, each said at length: the plan a planner writes for a level.
    const ids = Array.from({ length: 20 }, (_, i) => `part_${i}`);
    window.plan = { version: 1, mechanism: 'A sheltered harbour: a breakwater shields a marked channel that leads past an island to a berth. '.repeat(14).slice(0, 1500),
      parts: ids.map((id, i) => ({ id, role: `Part ${i} of the harbour, built as real geometry, standing on the bed and joined to its neighbours. `.repeat(3).slice(0, 300), surface: 'opaque', bounds: [[i * 3 - 30, 0, -2], [i * 3 - 28, 2, 2]] })),
      relations: [] };
    const piece = (id, i) => `{ const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 4), new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: .9 })); m.name = '${id}'; m.position.set(${i * 3 - 29}, 1, 0); root.add(m); }`;
    const lines = [`setObjectInfo({ title: 'Harbour', description: 'A sheltered harbour' });`, `root.userData.worldScale = true;`,
      `{ const ground = new THREE.Mesh(new THREE.BoxGeometry(90, 2, 40), new THREE.MeshStandardMaterial({ color: 0x4a6a4a, roughness: .95 })); ground.name = 'ground'; ground.position.y = -1; root.add(ground); }`,
      ...ids.map(piece), `root.userData.entry = { x: 0, y: 1.7, z: 14 };`];
    window.whole = lines.join('\n');
    // Cut in the middle of the line that builds the twelfth part, as a context that ran out cuts it.
    const at = window.whole.indexOf("m.name = 'part_11'");
    window.cut = window.whole.slice(0, at + 9);
    window.setup = ({ context, charsPerToken = 3, answers }) => { window.contextSize = context; window.charsPerToken = charsPerToken; window.answers = answers; window.calls = []; window.asked = []; };
    window.saved = {};
    const count = prompt => Math.ceil(String(prompt).length / window.charsPerToken);
    window.electronAPI = {
      store: { get: async (k, f) => window.saved[k] ?? f, set: async (k, v) => { window.saved[k] = JSON.parse(JSON.stringify(v)); } },
      checkModel: async () => true, loadModel: async () => ({ success: true }), resetChat: async () => {}, getSystemInfo: async () => ({}),
      // The arithmetic of src/main/modelContext.js completionBudget, on a prompt counted by its length.
      completionBudget: async (prompt, maxTokens) => {
        const promptTokens = count(prompt), available = Math.floor(window.contextSize - promptTokens - 256);
        if (available < 512) throw new Error(`This prompt needs ${promptTokens} tokens but the loaded model has ${window.contextSize} context tokens. Shorten the prompt or load a smaller model with more context.`);
        return { context: window.contextSize, promptTokens, maxTokens: Math.min(Math.max(1, maxTokens), available), available };
      },
      chat: async (prompt, options = {}) => {
        if (prompt.startsWith('Design a coherent functional assembly')) return { text: JSON.stringify(window.plan) };
        const kind = prompt.startsWith('You were writing the Three.js scene below') ? 'rest' : prompt.startsWith('Repair this failed Three.js asset') && prompt.includes('Syntax validation failed before rendering') ? 'correct' : prompt.includes('Create one original game asset:') ? 'piece' : prompt.includes('\nMeasured issues: ') ? 'rebuild' : /\nRETRY: /.test(prompt) ? 'retry' : prompt.includes('ASSEMBLY PLAN (advisory)') ? 'scene' : 'other';
        const left = Math.floor(window.contextSize - count(prompt) - 256);
        window.calls.push({ kind, promptTokens: count(prompt), left, maxTokens: options.maxTokens, full: prompt.includes('RELEVANT THREE.JS REFERENCES'), prompt: kind === 'rest' || kind === 'correct' ? prompt : undefined });
        // A real server refuses a request that cannot fit, and cuts an answer that asks for more than is left.
        if (left < 1 || options.maxTokens > left) throw new Error(`the request does not fit the context (${options.maxTokens} asked, ${left} left)`);
        // A part of the level detailed on its own, after the level is built: a small whole object.
        if (kind === 'piece') return { text: `setObjectInfo({ title: 'Piece' });\n{ const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2), new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: .9 })); m.name = 'detailed'; m.position.y = .5; root.add(m); }`, finishReason: 'stop', tokenCount: 60 };
        const answer = window.answers[kind];
        if (!answer) return { text: '{"edits":[]}' };
        window.asked.push(kind);
        return typeof answer === 'function' ? answer(prompt, window.asked.filter(k => k === kind).length) : answer;
      },
      analyzeLocalImage: async () => ({ response: JSON.stringify({ score: .9, silhouette: .9, proportions: .9, materials: .9, criticalDetails: .9, verdict: 'pass', defects: [] }) }),
    };
    window.vm = createApp(Component).use(createI18nPlugin()).mount('#app');
  });
  await page.waitForFunction(() => window.vm.threeViewer?.isReady && window.vm.isModel && !window.vm.threeViewer.isGenerating && window.vm.threeViewer.scene.getObjectByName('GeneratedObject'), null, { timeout: 90000 });
  return page;
}

const generate = (page, title) => page.evaluate(async title => {
  const vm = window.vm; vm.creationMode = 'level'; vm.form.prompt = title;
  await vm.onSubmit();
  const record = vm.objectInferences.at(-1), root = vm.threeViewer.scene.getObjectByName('GeneratedObject');
  // The parts of the plan that stand in the scene, by name (the engine may draw one part as several meshes).
  const built = new Set(); root?.traverse(node => { if (/^part_\d+$/.test(node.name)) built.add(node.name); });
  return { status: vm.lastStatus, loading: vm.isLoading, success: record?.prompt === title ? record.success : null, notes: record?.notes ?? null, built: built.size, entry: root?.userData.entry ?? null,
    calls: window.calls.map(({ prompt, ...call }) => call), asked: window.asked, rest: window.calls.filter(call => call.kind === 'rest').map(call => call.prompt), corrections: window.calls.filter(call => call.kind === 'correct').map(call => call.prompt) };
}, title);

test('a level whose plan fills a 16k context is asked with a prompt that leaves it room, and is built', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    await page.evaluate(() => window.setup({ context: 16384, answers: { scene: { text: window.whole, finishReason: 'stop', tokenCount: 1500 } } }));
    const result = await generate(page, 'A sheltered harbour with room');
    assert.equal(result.success, true, JSON.stringify({ status: result.status, notes: result.notes }));
    assert.equal(result.built, 20);
    const scene = result.calls.find(call => call.kind === 'scene');
    // The full prompt would have left about four thousand tokens; the one asked leaves a level's worth.
    assert.equal(scene.full, false, 'the references and recipes were left out to make room');
    assert.ok(scene.left >= 6144, `the prompt asked leaves ${scene.left} tokens`);
    assert.ok(scene.maxTokens >= 6144 && scene.maxTokens <= scene.left, `${scene.maxTokens} tokens were asked for`);
    assert.deepEqual(result.asked, ['scene'], 'one answer was enough: no retry, nothing to carry on');
    for (const call of result.calls) assert.ok(call.maxTokens <= call.left, `a ${call.kind} request asked for ${call.maxTokens} tokens with ${call.left} left`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a scene the context cut off is carried on from where it stopped, not thrown away', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    await page.evaluate(() => window.setup({ context: 16384, answers: {
      scene: { text: window.cut, finishReason: 'length', tokenCount: 4151 },
      // The model writes the line it was cut on again, then the rest.
      rest: prompt => { const shown = prompt.slice(prompt.indexOf('SCENE SO FAR:') + 14, prompt.lastIndexOf('\n\nContinue from the next line now.')); return { text: '```javascript\n' + window.whole.slice(shown.length + 1) + '\n```', finishReason: 'stop', tokenCount: 900 }; },
    } }));
    const result = await generate(page, 'A sheltered harbour cut short');
    assert.equal(result.success, true, JSON.stringify({ status: result.status, notes: result.notes }));
    // Every part is there: those written before the cut and those written after it.
    assert.equal(result.built, 20);
    assert.deepEqual(result.entry, { x: 0, y: 1.7, z: 14 });
    assert.deepEqual(result.asked, ['scene', 'rest'], 'the rest was asked for once, and nothing was started again');
    // The request for the rest shows the scene up to its last whole line and fits the context with room to answer.
    assert.equal(result.rest.length, 1);
    assert.match(result.rest[0], /m\.name = 'part_10'/);
    assert.doesNotMatch(result.rest[0], /m\.name = 'part_11'/, 'the line that was cut is not shown as written');
    // The model is told where it stands, so that it neither finishes a statement that is whole nor declares a name again.
    assert.match(result.rest[0], /WHERE IT STOPPED: every statement shown is complete\. Begin with a new statement\. Declare no name that is already declared above/);
    const rest = result.calls.find(call => call.kind === 'rest');
    assert.ok(rest.left >= 3072 && rest.maxTokens <= rest.left, `the request for the rest leaves ${rest.left} tokens`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

test('a first pass that cannot be run is asked again inside the context, on any size of context', { skip: !url, timeout: 300000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    // 16k is the context of the report; 8k cannot hold the full prompt at all; 6k leaves a level little room whatever is asked.
    for (const context of [16384, 8192, 6144]) {
      await page.evaluate(context => window.setup({ context, answers: {
        scene: { text: 'const unfinished = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1', finishReason: 'length', tokenCount: 40 },
        retry: { text: window.whole, finishReason: 'stop', tokenCount: 1500 },
      } }), context);
      const result = await generate(page, `A sheltered harbour on ${context}`);
      assert.equal(result.success, true, `${context}: ${JSON.stringify({ status: result.status, notes: result.notes })}`);
      assert.equal(result.built, 20, `${context}`);
      assert.deepEqual(result.asked, ['scene', 'retry'], `${context}`);
      // No request asked for more than the context had left, and the retry was not the first prompt with more added.
      for (const call of result.calls) assert.ok(call.maxTokens <= call.left, `${context}: a ${call.kind} request asked for ${call.maxTokens} tokens with ${call.left} left`);
      const [first, retry] = ['scene', 'retry'].map(kind => result.calls.find(call => call.kind === kind));
      assert.ok(retry.promptTokens <= first.promptTokens + 120, `${context}: the retry prompt (${retry.promptTokens} tokens) is no longer than the first (${first.promptTokens})`);
      assert.doesNotMatch(String(result.notes), /output tokens fit|context tokens/);
    }
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

// A level written in two answers over eleven minutes did not parse where the answers met, was reported as "truncated"
// and was written again from nothing. One line was wrong: that line is corrected, and what was written is kept.
test('a whole scene with one line that does not parse is corrected there, not written again', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    await page.evaluate(() => {
      // A name declared twice inside a function: the kind of fault the app does not put right by itself.
      const twice = 'function buildMarker() {\n  const marker = new THREE.Group();\n  const marker = new THREE.Group();\n  return marker;\n}\nroot.add(buildMarker());';
      window.setup({ context: 16384, answers: {
        scene: { text: window.whole.replace('root.userData.entry', `${twice}\nroot.userData.entry`), finishReason: 'stop', tokenCount: 1500 },
        // The model answers as it is asked to: the exact text that is wrong, and what replaces it.
        correct: prompt => { const wrong = prompt.match(/[ \t]*const marker = new THREE\.Group\(\);\n[ \t]*const marker = new THREE\.Group\(\);/)[0]; return { text: JSON.stringify({ edits: [{ old: wrong, new: wrong.split('\n')[0] }] }), finishReason: 'stop', tokenCount: 40 }; },
      } });
    });
    const result = await generate(page, 'A sheltered harbour with a name declared twice');
    assert.equal(result.success, true, JSON.stringify({ status: result.status, notes: result.notes }));
    assert.equal(result.built, 20, 'every part that was written stands');
    assert.deepEqual(result.asked, ['scene', 'correct'], 'the line was corrected once');
    assert.equal(result.calls.some(call => call.kind === 'retry'), false, 'the scene was not written again');
    // The correction is asked for with what is wrong and the lines it is on.
    assert.match(result.corrections[0], /Identifier 'marker' has already been declared/);
    assert.match(result.corrections[0], /The lines there:\n\d+: [^\n]*\n\d+:\s+const marker = new THREE\.Group\(\);\n\d+:\s+const marker = new THREE\.Group\(\);/);
    const correct = result.calls.find(call => call.kind === 'correct');
    assert.ok(correct.maxTokens <= correct.left, `the correction asked for ${correct.maxTokens} tokens with ${correct.left} left`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

// What a card of the 3D history says. It used to carry "Draft · not visually reviewed" or "AI review · check details",
// "Review details" and the name of the model. It says how the result was made instead: how fast, in how large a
// context, in how long, and the stages it went through with the time each began.
test('a card of the history says how its result was made, and nothing of drafts, reviews or the model', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    await page.evaluate(() => {
      window.setup({ context: 16384, answers: { scene: { text: window.whole, finishReason: 'stop', tokenCount: 1500, genMs: 60000 } } });
      // Every answer says how many tokens it was and how long they took, as the local server does: 25 a second throughout.
      const chat = window.electronAPI.chat; window.electronAPI.chat = async (...asked) => ({ tokenCount: 100, genMs: 4000, ...(await chat(...asked)) });
    });
    const result = await generate(page, 'A sheltered harbour for its card');
    assert.equal(result.success, true, JSON.stringify({ status: result.status, notes: result.notes }));
    const card = await page.evaluate(async () => {
      await new Promise(resolve => setTimeout(resolve, 200));
      const item = document.querySelector('.history-item'), log = item.querySelector('.generation-log'), record = window.vm.objectInferences.at(-1);
      return { text: item.innerText, facts: item.querySelector('[data-generation-facts]').innerText.replace(/\s+/g, ' ').trim(), model: record.model, context: record.contextSize, status: window.vm.lastStatus,
        summary: log?.querySelector('summary')?.innerText, lines: [...(log?.querySelectorAll('.generation-log__line') || [])].map(line => ({ time: line.querySelector('time').textContent, stage: line.querySelector('.generation-log__stage').textContent, detail: line.querySelector('.generation-log__detail')?.textContent || '' })) };
    });
    assert.doesNotMatch(card.text, /Draft|not visually reviewed|AI review|check details|Review details/i);
    assert.doesNotMatch(card.status, /Draft|review/i);
    if (card.model) assert.ok(!card.text.includes(card.model), `the model's name (${card.model}) is not on the card`);
    assert.equal(card.context, 16384, 'the context the scene was written in is kept with the result');
    assert.match(card.facts, /^speed\s*2\d\.\d tok\/s · 16K context · \d+ (sec|min)/, card.facts);
    assert.equal(card.summary, 'Generation log');
    const stages = card.lines.map(line => line.stage);
    for (const stage of ['Render', 'Saved to history']) assert.ok(stages.includes(stage), `${stage} is in the log: ${stages.join(', ')}`);
    assert.equal(stages.at(-1), 'Saved to history');
    for (const line of card.lines) assert.match(line.time, /\d{1,2}[:.]\d{2}[:.]\d{2}/, `every stage has the time it began at: ${JSON.stringify(line)}`);
    assert.ok(card.lines.some(line => /1500 tokens · 25\.0 tok\/s/.test(line.detail)), `the stage that wrote the scene says how much and how fast: ${JSON.stringify(card.lines)}`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});

// A generation takes minutes, and its viewer is often out of sight when it ends (another tab of the workspace, another
// view of the app). The viewer has no size then, and the picture kept for the history was one pixel stretched over its card.
test('a result made while the viewer is out of sight still gets a whole picture, and a spoiled one is replaced when the result is opened', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await open(browser);
    await page.evaluate(() => window.setup({ context: 16384, answers: { scene: { text: window.whole, finishReason: 'stop', tokenCount: 1500 } } }));
    await page.evaluate(async () => {
      const viewer = window.vm.threeViewer; viewer.$el.style.display = 'none';
      for (let i = 0; i < 100 && viewer.renderer.domElement.width > 8; i++) await new Promise(resolve => setTimeout(resolve, 50));
    });
    const result = await generate(page, 'A sheltered harbour made out of sight');
    assert.equal(result.success, true, JSON.stringify({ status: result.status, notes: result.notes }));
    const measure = () => page.evaluate(async () => {
      const record = window.vm.objectInferences.at(-1), image = new Image();
      if (!record.thumbnail) return { width: 0, height: 0, range: 0 };
      image.src = record.thumbnail; await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 }), pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0, 32, 32);
      const data = pen.getImageData(0, 0, 32, 32).data; let low = 255, high = 0; for (let i = 0; i < data.length; i += 4) { low = Math.min(low, data[i + 1]); high = Math.max(high, data[i + 1]); }
      return { width: image.naturalWidth, height: image.naturalHeight, range: high - low, canvas: window.vm.threeViewer.renderer.domElement.width };
    });
    const unseen = await measure();
    assert.ok(unseen.width >= 1280 && unseen.height >= 720, `the picture is a whole one (${unseen.width}x${unseen.height})`);
    assert.ok(unseen.range > 20, 'and shows the scene');
    assert.ok(unseen.canvas <= 8, 'the canvas itself is left as it was');
    // A record from before this, with a picture a few pixels across: its card shows none, and opening the result takes one.
    const healed = await page.evaluate(async () => {
      const viewer = window.vm.threeViewer; viewer.$el.style.display = '';
      for (let i = 0; i < 100 && viewer.renderer.domElement.width < 64; i++) await new Promise(resolve => setTimeout(resolve, 50));
      const tiny = Object.assign(document.createElement('canvas'), { width: 2, height: 2 }).toDataURL('image/png'), record = window.vm.objectInferences.at(-1);
      const { updateObjectPreview } = await import('/src/stores/inferenceStore.js');
      await updateObjectPreview(record.id, { thumbnail: tiny, screenshots: [{ label: 'Preview', dataUrl: tiny }] });
      await new Promise(resolve => setTimeout(resolve, 400));
      const shownBefore = !!document.querySelector('.history-item .three-history-preview img'), emptyBefore = !!document.querySelector('.history-item .three-history-preview__empty');
      await window.vm.applyInference(window.vm.objectInferences.at(-1));
      await new Promise(resolve => setTimeout(resolve, 400));
      return { shownBefore, emptyBefore, shownAfter: !!document.querySelector('.history-item .three-history-preview img') };
    });
    assert.deepEqual([healed.shownBefore, healed.emptyBefore], [false, true], 'a picture of a few pixels is not stretched over the card');
    assert.equal(healed.shownAfter, true);
    const after = await measure();
    assert.ok(after.width >= 640 && after.range > 20, `opening the result gave it a picture (${after.width}x${after.height})`);
    assert.deepEqual(page.problems, []);
  } finally { await browser.close(); }
});
