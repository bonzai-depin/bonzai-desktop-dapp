// A scene's code has to fit the context its model was loaded with. A level
// with a long plan once left a 16k context 4k tokens to be written in: the
// scene stopped mid-line, the retry (the same prompt with a note added) was
// refused, and the generation ended on "Only 4092 output tokens fit". These
// tests hold the two things that prevent it: the prompt is asked at a length
// that leaves room, and a cut answer is carried on from where it stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fitPrompt, wholeLines, joinContinuation, writeWhole, excerpt, sceneRoom, SCENE_ROOM } from '../src/components/gen3d/codeBudget.js';
import { completionBudget } from '../src/main/modelContext.js';
import { buildScenePrompt, buildSceneRevision, buildSceneContinuation, wholeStatements, continuationState, validateSceneBody, contractAt, PROMPT_DETAILS } from '../src/components/gen3d/generationContract.js';

// The budget the app's main process gives, with a prompt counted at four characters a token.
const context = size => async (prompt, wanted) => completionBudget(size, Math.ceil(prompt.length / 4), wanted);
const BRIEF = 'A broad water route between buoys with a breakwater, small island and clearly marked docking berth';
const PLAN = JSON.stringify({ version: 1, mechanism: 'A sheltered harbour: a breakwater shields a marked channel that leads to a berth. '.repeat(12),
  parts: Array.from({ length: 20 }, (_, i) => ({ id: `part_${i}`, role: `Part ${i} of the harbour, built as real geometry and joined to its neighbours. `.repeat(3), surface: 'opaque', bounds: [[i, 0, 0], [i + 1, 2, 3]] })),
  relations: Array.from({ length: 19 }, (_, i) => ({ type: 'contact', a: `part_${i}`, b: `part_${i + 1}` })) });
const levelPrompts = () => PROMPT_DETAILS.map(detail => buildScenePrompt({ brief: BRIEF, plan: PLAN, mode: 'level', detail, references: 'Reference text. '.repeat(700) }));

test('the fullest prompt is asked when the context has room for it', async () => {
  const prompts = levelPrompts(), fit = await fitPrompt(prompts, context(65536), { wanted: 16384, room: sceneRoom('level') });
  assert.equal(fit.index, 0);
  assert.equal(fit.prompt, prompts[0]);
  assert.ok(fit.budget.maxTokens >= sceneRoom('level'));
});

test('a level on a 16k context is asked with a prompt that leaves it room to be written whole', async () => {
  const prompts = levelPrompts(), measure = context(16384), room = sceneRoom('level');
  // What went wrong: the full prompt leaves less than a level takes.
  assert.ok((await measure(prompts[0], 16384)).maxTokens < room, 'the fixture reproduces the squeeze');
  const fit = await fitPrompt(prompts, measure, { wanted: 16384, room });
  assert.ok(fit.index > 0, 'a shorter prompt is chosen');
  assert.ok(fit.budget.maxTokens >= room, `the chosen prompt leaves ${fit.budget.maxTokens} tokens`);
  // The fullest that fits, not simply the shortest.
  for (const earlier of fit.tried.slice(0, fit.index)) assert.ok(earlier.leaves < room);
});

test('a context too small for any prompt to leave full room still gets the prompt that leaves the most', async () => {
  const prompts = levelPrompts(), fit = await fitPrompt(prompts, context(6144), { wanted: 16384, room: sceneRoom('level') });
  assert.equal(fit.index, prompts.length - 1);
  assert.ok(fit.budget.maxTokens >= 512);
  assert.ok(fit.tried.every(entry => entry.leaves <= fit.budget.maxTokens));
});

test('a prompt that does not fit at all is passed over, and only a context nothing fits ends the request', async () => {
  const prompts = levelPrompts();
  // The full prompt alone overflows an 8k context: the main process refuses to measure it.
  await assert.rejects(context(8192)(prompts[0], 8192), /context tokens/);
  const fit = await fitPrompt(prompts, context(8192), { wanted: 8192, room: sceneRoom('level') });
  assert.ok(fit.index > 0);
  assert.equal(fit.tried[0].leaves, 0);
  await assert.rejects(fitPrompt(prompts, context(1024), { wanted: 8192 }), /context tokens/);
  await assert.rejects(fitPrompt([], context(8192)), /No prompt/);
});

test('each prompt length is shorter than the one before and still carries the brief, the plan and the runtime', () => {
  for (const mode of ['object', 'level', 'game']) {
    const gameContract = mode === 'game' ? 'GAMEPLAY CONTRACT: const game = GAME.create({title}); game.start();' : '';
    const prompts = PROMPT_DETAILS.map(detail => buildScenePrompt({ brief: BRIEF, plan: PLAN, mode, detail, gameContract, references: 'Reference text. '.repeat(700) }));
    for (let i = 1; i < prompts.length; i++) assert.ok(prompts[i].length < prompts[i - 1].length, `${mode}: ${PROMPT_DETAILS[i]} is shorter than ${PROMPT_DETAILS[i - 1]}`);
    for (const [i, prompt] of prompts.entries()) {
      assert.ok(prompt.includes(BRIEF), `${mode} ${PROMPT_DETAILS[i]} keeps the brief`);
      assert.match(prompt, /addUpdateCallback/, `${mode} ${PROMPT_DETAILS[i]} names the runtime`);
      assert.match(prompt, /root/, `${mode} ${PROMPT_DETAILS[i]} says where geometry goes`);
      // Every planned part is still named, so the assembly inspection can find it.
      for (let part = 0; part < 20; part++) assert.ok(prompt.includes(`"part_${part}"`), `${mode} ${PROMPT_DETAILS[i]} names part_${part}`);
      if (mode === 'game') assert.match(prompt, /GAME\.create/, `${PROMPT_DETAILS[i]} keeps the game contract`);
      if (mode !== 'object') assert.match(prompt, /worldScale/, `${mode} ${PROMPT_DETAILS[i]} keeps the world scale`);
    }
  }
  assert.ok(contractAt('level', 'minimal').length < contractAt('level', 'full').length / 3);
  assert.equal(contractAt('level', 'lean'), contractAt('level', 'full'));
});

test('a revision is asked at the same lengths and always carries the scene and the change', () => {
  const code = 'const hull = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 6), MAT.surface("wood"));\nroot.add(hull);', instruction = 'Make the hull longer';
  const prompts = PROMPT_DETAILS.map(detail => buildSceneRevision({ code, instruction, mode: 'object', detail, references: 'Reference text. '.repeat(500) }));
  for (let i = 1; i < prompts.length; i++) assert.ok(prompts[i].length < prompts[i - 1].length);
  for (const prompt of prompts) { assert.ok(prompt.includes(code)); assert.ok(prompt.includes(instruction)); }
});

test('a cut answer keeps its whole lines and loses only the line being written', () => {
  assert.equal(wholeLines('```javascript\nconst a = 1;\nconst b = new THREE.Mesh(new THREE.BoxGeom'), 'const a = 1;');
  assert.equal(wholeLines('const a = 1;\nroot.add(a);\n'), 'const a = 1;\nroot.add(a);');
  assert.equal(wholeLines('<think>plan</think>const a = 1;\nconst b = 2;\nconst c'), 'const a = 1;\nconst b = 2;');
  assert.equal(wholeLines('const onlyHalfALi'), '');
  assert.equal(wholeLines(''), '');
});

test('the rest of a scene is joined on without what the model repeats', () => {
  const written = 'setObjectInfo({title: "Harbor"});\nconst sea = FLUID.oceanWater(sheet, {});\nroot.add(sea);\nconst buoys = [];';
  // Only the new lines.
  assert.equal(joinContinuation(written, 'for (let i = 0; i < 6; i++) buoys.push(i);\nroot.userData.entry = {x: 0, y: 2, z: 30};'),
    `${written}\nfor (let i = 0; i < 6; i++) buoys.push(i);\nroot.userData.entry = {x: 0, y: 2, z: 30};`);
  // The last lines again, then the new ones; a fence around them.
  assert.equal(joinContinuation(written, '```js\nroot.add(sea);\nconst buoys = [];\nbuoys.push(1);\n```'), `${written}\nbuoys.push(1);`);
  // A long run of lines again (a model that goes back to the top of a block), then the new ones.
  const block = Array.from({ length: 30 }, (_, i) => `posts.push(new THREE.Vector3(${i}, 0, 0));`).join('\n');
  assert.equal(joinContinuation(`${written}\n${block}`, `${block}\nroot.add(rail);`), `${written}\n${block}\nroot.add(rail);`);
  // The scene from its first line again, and further than before: taken whole.
  const again = `${written}\nbuoys.push(1);\nroot.add(new THREE.Group());`;
  assert.equal(joinContinuation(written, again), again);
  // The scene from its first line again, and no further: what was written stands.
  assert.equal(joinContinuation(written, 'setObjectInfo({title: "Harbor"});\nconst sea = FLUID.oceanWater(sheet, {});\nroot.add(sea);'), written);
  // Nothing.
  assert.equal(joinContinuation(written, ''), written);
  assert.equal(joinContinuation(written, '```\n```'), written);
  // A closing brace that happens to end both is not a repeat.
  assert.equal(joinContinuation('function a() {\n  return 1;\n}', '}\nconst b = 2;'), 'function a() {\n  return 1;\n}\n}\nconst b = 2;');
});

const LONG = Array.from({ length: 40 }, (_, i) => `const part${i} = new THREE.Mesh(geometry${i}, material${i}); root.add(part${i});`).join('\n');

test('a scene the context cut off is carried on until it is whole', async () => {
  const asked = [];
  const result = await writeWhole({
    first: { text: `${LONG}\nconst half = new THREE.Mesh(new THREE.Bo`, finishReason: 'length', tokenCount: 4000, elapsedMs: 300000, genMs: 280000 },
    ask: async (written, round) => {
      asked.push({ written, round });
      return round === 1 ? { text: 'const half = new THREE.Mesh(box, stone);\nroot.add(half);\nconst more = new THR', finishReason: 'length', tokenCount: 3000, elapsedMs: 200000, genMs: 190000 }
        : { text: 'const more = new THREE.Group();\nroot.add(more);\nroot.userData.entry = {x: 0, y: 2, z: 30};', finishReason: 'stop', tokenCount: 500, elapsedMs: 40000, genMs: 35000 };
    },
  });
  assert.equal(result.continued, 2);
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.text, `${LONG}\nconst half = new THREE.Mesh(box, stone);\nroot.add(half);\nconst more = new THREE.Group();\nroot.add(more);\nroot.userData.entry = {x: 0, y: 2, z: 30};`);
  // Each request for the rest is shown the scene so far, without the cut line.
  assert.equal(asked[0].written, LONG);
  assert.equal(asked[1].written, `${LONG}\nconst half = new THREE.Mesh(box, stone);\nroot.add(half);`);
  // The time and tokens are those of the whole scene.
  assert.deepEqual([result.tokenCount, result.elapsedMs, result.genMs], [7500, 540000, 505000]);
});

test('a whole answer is left exactly as it was written', async () => {
  const first = { text: '```js\nroot.add(new THREE.Group());\n```', finishReason: 'stop', tokenCount: 12, elapsedMs: 900 };
  const result = await writeWhole({ first, ask: async () => { throw new Error('nothing to ask for'); } });
  assert.equal(result.text, first.text);
  assert.equal(result.continued, 0);
  assert.equal(result.tokenCount, 12);
  const unknown = await writeWhole({ first: { text: 'root.add(a);', finishReason: null, tokenCount: null, elapsedMs: null }, ask: async () => ({}) });
  assert.equal(unknown.tokenCount, null);
});

test('carrying on stops when it adds nothing or has gone on long enough', async () => {
  let asks = 0;
  const stalled = await writeWhole({ first: { text: `${LONG}\nconst cu`, finishReason: 'length' }, ask: async () => { asks++; return { text: '', finishReason: 'length' }; } });
  assert.equal(asks, 1);
  assert.equal(stalled.finishReason, 'stalled');
  assert.equal(stalled.text, LONG);
  asks = 0;
  const endless = await writeWhole({ first: { text: `${LONG}\nconst cu`, finishReason: 'length' }, rounds: 3, ask: async (_written, round) => { asks++; return { text: `const next${round} = ${round};\nconst cu`, finishReason: 'length' }; } });
  assert.equal(asks, 3);
  assert.equal(endless.continued, 3);
  assert.equal(endless.finishReason, 'length');
  assert.match(endless.text, /const next3 = 3;$/);
  // Too little was written to go on from: the caller starts the scene again instead.
  asks = 0;
  const empty = await writeWhole({ first: { text: 'const a', finishReason: 'length' }, ask: async () => { asks++; return { text: 'x' }; } });
  assert.equal(asks, 0);
  assert.equal(empty.finishReason, 'length');
});

test('the request for the rest shows the scene so far and asks only for what follows', () => {
  const prompt = buildSceneContinuation({ brief: BRIEF, written: LONG, mode: 'level' });
  assert.ok(prompt.includes(BRIEF));
  assert.ok(prompt.endsWith('Continue from the next line now.'));
  assert.ok(prompt.includes(LONG));
  assert.match(prompt, /do not start the scene again/);
  assert.match(prompt, /worldScale/);
  assert.ok(buildSceneContinuation({ brief: BRIEF, written: LONG, mode: 'level', detail: 'minimal' }).length < prompt.length);
});

test('a scene too long to show whole is shown by its opening and its end', () => {
  const shown = excerpt(LONG, 1200), lines = shown.split('\n');
  assert.ok(shown.length <= 1300);
  assert.equal(lines[0], LONG.split('\n')[0]);
  assert.equal(lines.at(-1), LONG.split('\n').at(-1));
  assert.match(shown, /\/\/ … \d+ lines already written are not shown here …/);
  assert.equal(excerpt(LONG, LONG.length), LONG);
  assert.equal(excerpt(LONG, 0), LONG);
  // Asked to go on from a long scene on a small context, a form of the request fits.
  const scene = Array.from({ length: 12 }, () => LONG).join('\n');
  return (async () => {
    const forms = [buildSceneContinuation({ brief: BRIEF, mode: 'level', written: scene }), buildSceneContinuation({ brief: BRIEF, mode: 'level', written: scene, detail: 'minimal' }),
      ...[.6, .35, .2].map(share => buildSceneContinuation({ brief: BRIEF, mode: 'level', written: excerpt(scene, Math.floor(scene.length * share)), detail: 'minimal' }))];
    await assert.rejects(context(8192)(forms[0], 8192), /context tokens/);
    const fit = await fitPrompt(forms, context(8192), { wanted: 8192, room: 3072 });
    assert.ok(fit.index >= 2, 'an excerpt is used');
    assert.ok(fit.budget.maxTokens >= 3072);
    assert.ok(fit.prompt.includes(scene.split('\n').at(-1)), 'the end of the scene, where it goes on from, is shown');
  })();
});

test('every kind of scene has room set aside for it', () => {
  assert.ok(SCENE_ROOM.level >= SCENE_ROOM.object);
  assert.equal(sceneRoom('game'), SCENE_ROOM.game);
  assert.equal(sceneRoom('unknown'), SCENE_ROOM.object);
});

test('the 3D workspace never ends a generation because little of the context is left', () => {
  const source = fs.readFileSync(new URL('../src/components/Generative3D.vue', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /output tokens fit in the loaded/);
  assert.doesNotMatch(source, /Try a shorter scene description/);
  // Every request that writes a whole scene goes through the call that fits its prompt and carries a cut answer on.
  const whole = [...source.matchAll(/await (callLLM|callSceneLLM)\(\s*(?:detail\s*=>\s*)?(buildScenePrompt|buildRefinePrompt|buildObjectPrompt|codePrompt)/g)];
  assert.ok(whole.length >= 4, `found ${whole.length} scene-writing calls`);
  assert.match(source, /const prompt = detail => buildRefinePrompt\([^\n]*\n[^\n]*\n[^\n]*\n\s*const result = await callSceneLLM\(\s*prompt,/, 'a revision is asked through callSceneLLM');
  for (const call of whole) assert.equal(call[1], 'callSceneLLM', `${call[2]} is asked through callSceneLLM`);
  assert.doesNotMatch(source, /callLLM\(\s*(?:tersePrompt|codePrompt)/);
  // The retry is asked at a prompt length, not with the first prompt and more text.
  assert.match(source, /detail => codePrompt\(detail\) \+ retryNote/);
  // A scene that does not parse is corrected where it is wrong before it is written again, and is not called truncated.
  const correcting = source.indexOf('_resetStream("Correcting Scene"'), retrying = source.indexOf('_resetStream("Retrying"');
  assert.ok(correcting > 0 && correcting < retrying, 'the correction comes before the rewrite');
  assert.doesNotMatch(source, /produced truncated code/);
  assert.match(source, /whole: text => wholeStatements\(wholeLines\(text\)\)/, 'a cut scene is gone on with from a whole statement');
});

// A level written in two answers over eleven minutes was thrown away and written again: where the answers met, the
// second began the statement the first was cut in, and the scene no longer parsed.
const CUT_IN_A_STATEMENT = `${LONG}\nconst wall = new THREE.Mesh(\n  new THREE.BoxGeometry(4, 3, .3),\n  stone,`;

test('a scene cut in the middle of a statement is gone on with from its last whole statement', async () => {
  assert.equal(wholeStatements(CUT_IN_A_STATEMENT), LONG);
  // A scene that is whole, or that ends on a whole statement, is left as it is.
  assert.equal(wholeStatements(LONG), LONG);
  assert.equal(wholeStatements(`${LONG}\n\n`), LONG);
  assert.equal(wholeStatements(''), '');
  // Cut inside a shader's text: nothing after the last statement before it can be read, and that statement stands.
  assert.equal(wholeStatements(`${LONG}\nconst glow = \`\n  varying vec2 vUv;\n  void main() {`), LONG);
  // A chain over several lines is one statement.
  assert.equal(wholeStatements(`${LONG}\nconst hut = H.bevelBox(2, 2, 2, .1)\n  .translate(0, 1, 0)\nconst door = new THREE.Mesh(\n  panel,`), `${LONG}\nconst hut = H.bevelBox(2, 2, 2, .1)\n  .translate(0, 1, 0)`);
  // A scene built as one long block has no statement to go back to that keeps most of it: it is gone on with inside the block.
  const block = `const posts = [];\nfor (let i = 0; i < 40; i++) {\n${LONG.replace(/^/gm, '  ')}\n  posts.push(i);`;
  assert.equal(wholeStatements(block), block);
  assert.equal(wholeStatements(`${LONG}\n${block}`, { keep: .4 }), `${LONG}\nconst posts = [];`, 'how much may be given up is the caller\'s to say');

  // The model begins the statement again, as it does: joined to a whole statement, the scene parses.
  const asked = [];
  const rest = 'const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, .3), stone);\nroot.add(wall);';
  const first = { text: `${CUT_IN_A_STATEMENT}\n  { roughn`, finishReason: 'length', tokenCount: 4000 };
  const byStatements = await writeWhole({ first, whole: text => wholeStatements(wholeLines(text)), ask: async written => { asked.push(written); return { text: rest, finishReason: 'stop', tokenCount: 60 }; } });
  assert.deepEqual(asked, [LONG]);
  assert.equal(byStatements.text, `${LONG}\n${rest}`);
  assert.equal(validateSceneBody(byStatements.text).ok, true);
  // Joined to the cut statement instead, it does not: this is the scene that was thrown away.
  const byLines = await writeWhole({ first, ask: async () => ({ text: rest, finishReason: 'stop', tokenCount: 60 }) });
  assert.equal(validateSceneBody(byLines.text).ok, false);
});

test('the request for the rest says where the scene stopped', () => {
  const complete = continuationState(LONG);
  assert.match(complete, /^WHERE IT STOPPED: every statement shown is complete\. Begin with a new statement\./);
  assert.match(complete, /Declare no name that is already declared above/);
  // Inside blocks: which ones, outermost first, each to be closed once.
  const inside = continuationState('const village = new THREE.Group();\nfunction buildHut(x, z) {\n  const hut = new THREE.Group();\n  for (const side of [-1, 1]) {\n    hut.add(post(side));');
  assert.match(inside, /still open, opened on \(outermost first\):\n  line 2: function buildHut\(x, z\) \{\n  line 4: for \(const side of \[-1, 1\]\) \{\n/);
  assert.match(inside, /Close each of them once/);
  assert.match(inside, /Declare no name that is already declared above/);
  assert.match(continuationState('const a = 1;\nconst b ='), /in the middle of a statement\. Finish it first\./);
  // It is said before the scene, which stays the last thing shown.
  const prompt = buildSceneContinuation({ brief: BRIEF, written: LONG, mode: 'level', state: complete });
  assert.ok(prompt.includes(`\n${complete}\n\nSCENE SO FAR:\n${LONG}\n\nContinue from the next line now.`));
  assert.ok(!buildSceneContinuation({ brief: BRIEF, written: LONG, mode: 'level' }).includes('WHERE IT STOPPED'));
});

test('a scene that does not parse says which line, so that line can be corrected', () => {
  const twice = validateSceneBody('const sea = 1;\nconst dock = 2;\nconst sea = 3;\nroot.add(dock);');
  assert.equal(twice.ok, false);
  assert.match(twice.reason, /^Invalid scene JavaScript: Identifier 'sea' has already been declared/);
  assert.equal(twice.line, 3);
  assert.equal(twice.near, '1: const sea = 1;\n2: const dock = 2;\n3: const sea = 3;\n4: root.add(dock);');
  const closedTwice = validateSceneBody(`${LONG}\nfor (const x of [1, 2]) {\n  root.add(part0);\n}\n}\nroot.add(part1);`);
  assert.equal(closedTwice.ok, false);
  // The fault is found after the scene's last line; the line said is the bracket that closes nothing.
  assert.equal(closedTwice.line, 44);
  assert.equal(closedTwice.near, '42:   root.add(part0);\n43: }\n44: }\n45: root.add(part1);');
  assert.deepEqual(validateSceneBody('root.add(new THREE.Group());'), { ok: true, reason: '' });
});
