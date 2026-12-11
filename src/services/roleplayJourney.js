/** Local story progression. Models propose stories/evidence; this reducer owns rewards. */
import { roleplayPanelMessages } from '../i18n/roleplay-panels.js';
export const HEART_THRESHOLDS = [20, 50, 90, 140, 200, 280];
export const BOND_NAMES = ['New acquaintance', 'Getting to know you', 'Shared interests', 'Growing trust', 'Close companions', 'Deep understanding', 'Lasting bond'];
export const ACTIVITIES = [
  { id: 'explore', title: 'Explore together', hearts: 0, instruction: 'Explore a nearby place in this scene together and notice something neither of us expected.' },
  { id: 'practice', title: 'Learn from each other', hearts: 1, instruction: 'Teach me a skill connected to what we are doing here, and let me try it.' },
  { id: 'reflect', title: 'Share a personal story', hearts: 2, instruction: 'Let us take a quiet break and share a personal memory connected to this experience.' },
  { id: 'collaborate', title: 'Create a keepsake', hearts: 3, instruction: 'Let us make a small keepsake of our time here together.' },
  { id: 'honesty', title: 'Work through a difficult choice', hearts: 5, instruction: 'Let us talk honestly about a difficult choice in this scene, even if we disagree, and find a way forward together.' },
  { id: 'milestone', title: 'Revisit a shared milestone', hearts: 6, instruction: 'Let us revisit a specific shared memory from our journal and create a new tradition around it in this scene.' },
  { id: 'future', title: 'Plan our next adventure', hearts: 4, instruction: 'Let us decide what we would like to experience together next, drawing on our shared memories.' },
];
export const hearts = track => HEART_THRESHOLDS.filter(n => (track?.points || 0) >= n).length;
export function newTrack(companionId, name = 'Our story', id = globalThis.crypto.randomUUID()) {
  return { id, companionId, name: name.trim().slice(0, 60) || 'Our story', points: 0, scenes: {}, journal: [], events: [], createdAt: Date.now() };
}
// A quest's words are the Roleplay catalog's rows (i18n/roleplay-panels.js): the English ones are the story's own, kept
// with the track and given to the model; RelationshipJourney words the same quests in the owner's language by passing
// its own `say`. Changing an English row changes the quests of new chapters, and saved ones keep the words they have.
const ENGLISH = roleplayPanelMessages.en.roleplayJourney;
const english = (key, params = {}) => ENGLISH[key].replace(/\{(\w+)\}/g, (hole, name) => params[name] ?? hole);
const capitalized = (text) => text[0].toUpperCase() + text.slice(1);
export function sceneChapter(scene, companion, say = english) {
  const a = scene.metadata?.activities || [];
  const h = scene.metadata?.narrativeHooks || [];
  const place = scene.name || say('questThisScene');
  const partner = companion.name || say('questYourCompanion');
  const situation = scene.description || scene.setting || say('questExplorePlace', { place });
  return { id: scene.id, title: place, source: 'scene', turns: [], completed: [], quests: [
    { id: 'arrival', title: say('questArrival', { place }), objective: say('questArrivalGoal', { name: partner, situation }) },
    { id: 'discovery', title: a[0] ? capitalized(a[0]) : say('questDiscovery'), objective: say('questDiscoveryGoal', { activity: a[0] || say('questExploreSetting') }) },
    { id: 'challenge', title: say('questChallenge'), objective: say('questChallengeGoal', { hook: h[0] || say('questChallengeHook', { place }) }) },
    { id: 'trust', title: say('questTrust'), objective: say('questTrustGoal', { name: partner }) },
    { id: 'breakthrough', title: a[1] ? capitalized(a[1]) : say('questBreakthrough'), objective: say('questBreakthroughGoal', { activity: a[1] || say('questSharedObjective') }) },
    { id: 'memory', title: say('questMemory'), objective: say('questMemoryGoal') },
  ...continuationQuests(scene, companion, say)].map(q => ({ ...q, points: 15 })) };
}
/** Stable continuation IDs let existing six-quest journals expand without losing evidence. */
const CONTINUATIONS = [['second-look', 'questSecondLook'], ['trade-skills', 'questTradeSkills'], ['local-voices', 'questLocalVoices'], ['small-project', 'questSmallProject'], ['new-obstacle', 'questNewObstacle'], ['disagreement', 'questDisagreement'], ['quiet-moment', 'questQuietMoment'], ['unexpected-help', 'questUnexpectedHelp'], ['role-reversal', 'questRoleReversal'], ['final-challenge', 'questFinalChallenge'], ['keepsake', 'questKeepsake'], ['next-chapter', 'questNextChapter']];
function continuationQuests(scene, companion, say = english) {
  const activities = scene.metadata?.activities || [];
  const hooks = scene.metadata?.narrativeHooks || [];
  const name = companion.name || say('questYourCompanion');
  const place = scene.name || say('questThisPlace');
  const activity = activities[2] || activities[0] || say('questExploringPlace', { place });
  const hook = hooks[1] || say('questChangedConditions');
  return CONTINUATIONS.map(([id, key]) => ({ id, title: say(key), objective: say(`${key}Goal`, { name, place, activity, hook }) }));
}
export function expandSceneChapter(chapter, scene, companion) {
  if (chapter.quests.length !== 6) return chapter;
  return { ...chapter, quests: [...chapter.quests, ...continuationQuests(scene, companion).map(q => ({ ...q, points: 15 }))] };
}
export function parseStoryJSON(raw) {
  if (typeof raw !== 'string') raw = raw?.response || raw?.content || JSON.stringify(raw);
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
}
export function validateQuestPlan(raw, fallback) {
  const data = parseStoryJSON(raw);
  if (!Array.isArray(data.quests) || data.quests.length !== fallback.quests.length) throw new Error(`The story must contain ${fallback.quests.length} quests.`);
  const quests = data.quests.map((q, i) => {
    if (typeof q.title !== 'string' || !q.title.trim() || q.title.length > 100 || typeof q.objective !== 'string' || q.objective.length < 15 || q.objective.length > 800) throw new Error('The story contains an incomplete quest.');
    return { ...fallback.quests[i], title: q.title.trim(), objective: q.objective.trim() };
  });
  return { ...fallback, quests, source: 'personalized' };
}
export function activeQuest(chapter) { return chapter?.quests.find(q => !chapter.completed.some(c => c.id === q.id)); }
export function reduceJourney(original, action) {
  const track = JSON.parse(JSON.stringify(original));
  if (track.events.includes(action.id)) return track;
  const chapter = track.scenes[action.sceneId];
  if (!chapter) throw new Error('Choose a scene first.');
  if (!action.id) throw new Error('An event identifier is required.');
  if (action.type === 'turn') {
    if (!action.user?.trim() || !action.assistant?.trim()) return track;
    chapter.turns.push({ id: action.id, user: action.user.slice(0, 6000), assistant: action.assistant.slice(0, 6000) });
    chapter.turns = chapter.turns.slice(-16);
  } else if (action.type === 'complete') {
    const quest = activeQuest(chapter);
    const evidence = action.evidence;
    const availableTurns = chapter.turns.filter(t => !chapter.completed.some(c => c.turnIds.includes(t.id)));
    if (!quest || quest.id !== action.questId || availableTurns.length < 2 || !Array.isArray(evidence) || evidence.length !== 2) throw new Error('Keep exploring this objective together before completing it.');
    // Require grounded evidence from BOTH participants. Never trust a model's reward numbers.
    for (const role of ['user', 'assistant']) {
      const e = evidence.find(e => e.role === role);
      if (!e || typeof e.quote !== 'string' || e.quote.trim().length < 12 || !availableTurns.some(t => t[role].includes(e.quote))) throw new Error('Quest evidence could not be verified.');
    }
    const memory = String(action.memory || quest.title).slice(0, 500);
    chapter.completed.push({ id: quest.id, evidence, memory, turnIds: availableTurns.map(t => t.id), at: Date.now() });
    track.points += quest.points;
    track.journal.push({ sceneId: chapter.id, title: quest.title, memory, at: Date.now() });
  } else throw new Error('Unknown journey action.');
  track.events.push(action.id);
  return track;
}
export function journeyContext(track, sceneId) {
  if (!track) return '';
  const chapter = track.scenes[sceneId]; const quest = activeQuest(chapter);
  return `ROLEPLAY STORY STATE (fictional, never a real purchase or obligation):\nRelationship track: ${track.name}; ${hearts(track)}/6 hearts (${BOND_NAMES[hearts(track)]}). Hearts express trust, not automatic romance or consent. Keep the character independent and respect boundaries.\nShared memories: ${JSON.stringify(track.journal.slice(-8))}\nScene chapter: ${chapter?.title || sceneId}. Completed: ${JSON.stringify(chapter?.completed.map(c => c.memory) || [])}.\nCurrent quest: ${quest ? `${quest.title}: ${quest.objective}` : 'Chapter complete. Enjoy free play or suggest another scene.'}\nOffer natural choices and meaningful shared actions, one beat at a time. Do not claim points or quest completion; the application handles these. Never finish the user\'s decisions for them.`;
}

// A separate, compact local journal keeps relationships independent of chat deletion.
const KEY = 'roleplayJourneysV1';
let queue = Promise.resolve();
const storage = () => globalThis.window?.electronAPI?.store;
export async function loadJourneys() {
  const raw = storage()?.get ? await storage().get(KEY, null) : JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null');
  if (raw == null) return { version: 1, tracks: [] };
  if (raw.version !== 1 || !Array.isArray(raw.tracks)) throw new Error('The relationship journal could not be read. Your saved data has not been replaced.');
  raw.tracks.forEach(validateJourney);
  return raw;
}
export function saveJourney(track) {
  const value = JSON.parse(JSON.stringify(track));
  const result = queue.then(async () => {
    const state = await loadJourneys();
    const i = state.tracks.findIndex(t => t.id === value.id);
    if (i < 0) state.tracks.push(value); else state.tracks[i] = value;
    if (storage()?.set) await storage().set(KEY, state);
    else { if (!globalThis.localStorage) throw new Error('Local storage is unavailable.'); globalThis.localStorage.setItem(KEY, JSON.stringify(state)); }
    return value;
  });
  queue = result.catch(() => {}); return result;
}

/** Imported journals are local fiction, never entitlements or real currency. */
export function validateJourney(track) {
  if (!track || typeof track.id !== 'string' || typeof track.companionId !== 'string' || typeof track.name !== 'string' || !Number.isSafeInteger(track.points) || track.points < 0 || !track.scenes || !Array.isArray(track.events) || !Array.isArray(track.journal)) throw new Error('Invalid relationship journal.');
  for (const c of Object.values(track.scenes)) {
    if (!c || !Array.isArray(c.quests) || ![6, 18].includes(c.quests.length) || !Array.isArray(c.turns) || !Array.isArray(c.completed)) throw new Error('Invalid scene chapter.');
    if (c.quests.some(q => typeof q.id !== 'string' || typeof q.title !== 'string' || typeof q.objective !== 'string' || q.points !== 15)) throw new Error('Invalid quest rewards.');
    if (c.completed.some(q => !Array.isArray(q.turnIds))) throw new Error('Invalid quest history.');
  }
  return track;
}
export async function importJourneys(tracks) {
  if (!Array.isArray(tracks) || tracks.length > 1000) throw new Error('Invalid relationship export.');
  tracks.forEach(validateJourney);
  const existing = await loadJourneys();
  for (const track of tracks) if (!existing.tracks.some(t => t.id === track.id)) { await saveJourney(track); existing.tracks.push(track); }
}
