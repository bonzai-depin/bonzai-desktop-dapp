// Keeping a scene's code inside the context the loaded model has.
//
// A local model answers in what is left of its context once the prompt is in
// it. A scene prompt carries a long guide, so on a model loaded with a small
// context little is left, and a scene written in that little stops mid-line.
// Two things keep a generation from ending there. The prompt is asked in the
// fullest form that still leaves room for a whole scene (`fitPrompt`), and an
// answer that the context cut off is not thrown away: the rest is asked for
// from where it stopped and joined on (`writeWhole`). Nothing here raises the
// context a model was loaded with: that is sized to the memory the device has.

/** The room, in tokens, a whole scene of each kind is written in. A prompt that leaves less is asked in a shorter form. */
export const SCENE_ROOM = Object.freeze({ object: 4096, level: 6144, game: 6144 });
export const sceneRoom = mode => SCENE_ROOM[mode] ?? SCENE_ROOM.object;

/**
 * Picks the prompt to ask with. `prompts` are the same request from fullest
 * to shortest; `measure(prompt, wanted)` resolves to what the loaded context
 * leaves for the answer ({ maxTokens, context, ... }) and rejects when the
 * prompt alone does not fit. The fullest prompt that leaves `room` tokens is
 * taken, or else the one that leaves the most. Rejects, with the reason the
 * shortest prompt was refused, only when none fits at all.
 *
 * Resolves to { prompt, index, budget, tried }.
 */
export async function fitPrompt(prompts, measure, { wanted = 8192, room = SCENE_ROOM.object } = {}) {
  const list = [].concat(prompts).filter(prompt => typeof prompt === 'string' && prompt);
  if (!list.length) throw new Error('No prompt to ask with.');
  const need = Math.min(wanted, room), tried = [];
  let best = null, refused = null;
  for (let index = 0; index < list.length; index++) {
    let budget = null;
    try { budget = await measure(list[index], wanted); } catch (error) { refused = error; }
    const leaves = Number(budget?.maxTokens) || 0;
    tried.push({ index, leaves });
    if (!budget) continue;
    if (leaves >= need) return { prompt: list[index], index, budget, tried };
    if (!best || leaves > best.leaves) best = { prompt: list[index], index, budget, leaves };
  }
  if (!best) throw refused ?? new Error('No prompt fits the loaded context.');
  return { prompt: best.prompt, index: best.index, budget: best.budget, tried };
}

const unfenced = text => String(text ?? '').replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').replace(/^\s*```[a-zA-Z]*[ \t]*\r?\n/, '').replace(/\r?\n?```\s*$/, '');

/**
 * What an answer that was cut off had finished writing: its text without a
 * code fence, up to its last whole line. The line being written when the
 * context ran out is dropped, as half a number or half a name is worse than
 * none.
 */
export function wholeLines(text) {
  const code = unfenced(text), end = code.lastIndexOf('\n');
  return end < 0 ? '' : code.slice(0, end).replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
}

const lines = text => text.split(/\r?\n/);
const same = (a, b) => a.trim() === b.trim();

/**
 * Joins the rest of a scene to what was written before it. A model asked to
 * go on often writes the last lines again first: what it repeats is dropped.
 * One that starts the scene over is taken at its word when it gets further
 * than the first attempt did, and ignored otherwise.
 */
export function joinContinuation(written, next) {
  const before = lines(String(written ?? '').replace(/\n+$/, '')), after = lines(unfenced(next).replace(/^\n+/, '').replace(/\s+$/, ''));
  if (!after.length || (after.length === 1 && !after[0].trim())) return before.join('\n');
  const opening = before.filter(line => line.trim()).slice(0, 3);
  // The scene from its first line again.
  if (opening.length === 3 && opening.every((line, index) => same(line, after.filter(l => l.trim())[index] ?? '\u0000'))) return after.length > before.length ? after.join('\n') : before.join('\n');
  // The longest run of lines that ends what was written and begins what follows.
  for (let size = Math.min(80, before.length, after.length); size > 0; size--) {
    const tail = before.slice(-size), head = after.slice(0, size);
    if (tail.every((line, index) => same(line, head[index])) && tail.some(line => line.trim().length > 3)) return [...before, ...after.slice(size)].join('\n');
  }
  return [...before, ...after].join('\n');
}

/**
 * Sees a scene's code through to its end. `first` is the model's answer
 * ({ text, finishReason, tokenCount, elapsedMs }); while an answer was cut by
 * the context (`finishReason` 'length'), `ask(written, round)` is called for
 * the rest of the scene after `written` and its answer joined on, for at most
 * `rounds` further answers. An answer that adds nothing ends it: asking again
 * would only repeat it. `whole(text)` says what of a cut answer is gone on
 * from: its whole lines, unless the caller knows the code well enough to cut
 * it at the end of a statement.
 *
 * Resolves to the last answer's fields with the whole `text`, the tokens and
 * time of every answer added up, and `continued`, the number of further
 * answers that were needed.
 */
export async function writeWhole({ first, ask, rounds = 3, least = 200, whole = wholeLines }) {
  let result = { ...first }, continued = 0;
  const summed = ['tokenCount', 'elapsedMs', 'genMs'], total = {};
  const add = answer => { for (const key of summed) if (Number.isFinite(answer?.[key])) total[key] = (total[key] ?? 0) + answer[key]; };
  add(first);
  while (result.finishReason === 'length' && continued < rounds) {
    const written = whole(result.text);
    // Too little to go on from: the caller's own retry starts the scene again.
    if (written.length < least) break;
    const next = await ask(written, continued + 1);
    continued++;
    add(next);
    const joined = joinContinuation(written, next?.text), grew = joined.length > written.length;
    result = { ...result, ...next, text: grew ? joined : written, finishReason: grew ? next?.finishReason ?? null : 'stalled' };
  }
  // Still unfinished after going on: what stands is its whole lines, as it would be shown to the next request.
  if (continued && result.finishReason === 'length') result.text = wholeLines(result.text) || result.text;
  return { ...result, ...total, continued };
}

/**
 * The part of a long scene shown to a model that is asked to go on with it,
 * when the whole of it would leave no room to answer in: its opening, where
 * the materials and shared values are named, and its end, where it stopped.
 */
export function excerpt(written, maxChars) {
  const code = String(written ?? '');
  if (!(maxChars > 0) || code.length <= maxChars) return code;
  const all = lines(code), head = [], tail = [];
  let headRoom = Math.floor(maxChars * .35), tailRoom = Math.floor(maxChars * .65), from = 0, to = all.length;
  while (from < to && all[from].length + 1 <= headRoom) { headRoom -= all[from].length + 1; head.push(all[from++]); }
  while (to > from && all[to - 1].length + 1 <= tailRoom) { tailRoom -= all[to - 1].length + 1; tail.unshift(all[--to]); }
  if (to <= from) return code;
  return [...head, `// … ${to - from} lines already written are not shown here …`, ...tail].join('\n');
}
