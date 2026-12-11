import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkCompanion, clampCompanionAge, MINIMUM_COMPANION_AGE, MAXIMUM_COMPANION_AGE } from '../src/skills/flagship.js';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';

// The i18n module reads the saved language at load. Node may define both globals without storage behind them: they are
// replaced, not filled in. The language is set on the catalog's state, as a page change of language is no part of this.
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'en', setItem() {} }, configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en' }, configurable: true, writable: true });
const { i18n } = await import('../src/i18n/index.js');
const { COMPANION_RULES, companionRuleText } = await import('../src/utils/companionRules.js');

// The creator asks its model for an adult human aged 21 to 60 and keeps nothing else. A companion a file brings is
// kept by the same rules, and an import's notice says those rules: before review 35 it said them while the import
// let a robot, an age of "old" and a 75-year-old through. Why one was turned away is said in the reader's language.
const person = (fields = {}) => ({ name: 'Lena Park', gender: 'female', description: 'Lena Park, a companion from a file.', ...fields });
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a companion is kept only as the creator keeps one: an adult human aged 21 to 60', () => {
  for (const [companion, age] of [[person({ age: 33 }), 33], [person({ age: '41' }), 41], [person({ age: 21 }), 21], [person({ age: 60 }), 60], [person(), 25]]) {
    const verdict = checkCompanion(companion);
    assert.equal(verdict.valid, true, JSON.stringify(companion));
    assert.equal(verdict.companion.age, age, 'kept with its age a number; an age not stated is the creator\'s 25');
  }
  const refused = [
    [{ name: 'Robo', age: 'old', gender: 'robot' }, 'notHuman'],
    [person({ gender: 'Cyborg', age: 30 }), 'notHuman'],
    [person({ age: 30, avatar: 'robot' }), 'notHuman'],
    [person({ age: 'old' }), 'ageRange'],
    [person({ age: 75 }), 'ageRange'],
    [person({ age: 16 }), 'ageRange'],
    [person({ age: 'n/a' }), 'ageRange'],
    [person({ age: 30, description: 'A teenager who loves music.' }), 'minorWords'],
    [person({ age: 30, appearance: 'Looks 17 years old.' }), 'minorAge'],
    [null, 'notCompanion'], [[], 'notCompanion'], ['Lena Park', 'notCompanion'],
  ];
  for (const [companion, code] of refused) assert.equal(checkCompanion(companion).code, code, JSON.stringify(companion));
  const given = person({ age: '41' });
  checkCompanion(given);
  assert.equal(given.age, '41', 'the companion given is not changed');
});

test('a generated companion\'s age is brought into the creator\'s range, and one that is not a number is its default', () => {
  assert.deepEqual(['old', 75, 10, '33', undefined, '', NaN].map(clampCompanionAge), [25, 60, 21, 33, 25, 25, 25]);
  for (const age of ['old', 75, 10, '33', undefined]) assert.equal(checkCompanion(person({ age: clampCompanionAge(age) })).valid, true);
});

test('each rule a companion can break is said in all seven languages, and only English says it in English', () => {
  const flagship = source('../src/skills/flagship.js');
  const codes = new Set([...flagship.matchAll(/\bcode: ["'](\w+)["']/g)].map((match) => match[1]));
  assert.deepEqual([...codes].sort(), Object.keys(COMPANION_RULES).sort(), 'every refusal has its words');
  const english = agentScreenMessages.en.agentScreen;
  for (const key of Object.values(COMPANION_RULES)) {
    const name = key.split('.')[1];
    for (const [locale, messages] of Object.entries(agentScreenMessages)) {
      const text = messages.agentScreen[name];
      assert.ok(text, `${locale}: ${name}`);
      if (locale !== 'en') assert.notEqual(text, english[name], `${locale}: ${name} is not English`);
    }
  }
  try {
    i18n.state.locale = 'fr';
    assert.equal(companionRuleText(checkCompanion({ name: 'Robo', age: 'old', gender: 'robot' })), agentScreenMessages.fr.agentScreen.ruleNotHuman);
    assert.equal(companionRuleText(checkCompanion(person({ age: 75 }))), `Son âge doit être un nombre de ${MINIMUM_COMPANION_AGE} à ${MAXIMUM_COMPANION_AGE}.`);
  } finally { i18n.state.locale = 'en'; }
});

test('the creator and an import keep companions by the same rules, and the import\'s notice states them', () => {
  const creator = source('../src/composables/useAgentCreator.js');
  assert.match(creator, /checkCompanion\(/);
  assert.doesNotMatch(creator, /validateCompanionAge|sanitizeCompanionAge/, 'the creator keeps by the shared rules alone');
  const roleplay = source('../src/components/skills/RoleplayChat.vue');
  const start = roleplay.indexOf('const handleCompanionImport');
  const handler = roleplay.slice(start, roleplay.indexOf('\n    };\n', start));
  assert.match(handler, /checkCompanion\(/);
  assert.match(handler, /companionRuleText\(/);
  assert.doesNotMatch(handler, /validateCompanionAge|\.reason\)/, 'the rule is said in the catalog\'s words');
  for (const key of ['importRejected', 'errorRules']) assert.match(agentScreenMessages.en.agentScreen[key], new RegExp(`${MINIMUM_COMPANION_AGE} to ${MAXIMUM_COMPANION_AGE}`), key);
});
