import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workflowScreenMessages } from '../src/i18n/workflow-screens.js';
import { smartWorkflowOutcomeMessages } from '../src/i18n/smartWorkflowOutcomeMessages.js';
import { smartAgentMessages } from '../src/i18n/smart-agents.js';

const locales = ['fr', 'es', 'ja', 'ko', 'zh', 'ru'];

test('a workflow screen label is written in every language of the app, not left in English', () => {
  const keys = Object.keys(workflowScreenMessages.fr);
  assert.ok(keys.length > 50);
  for (const locale of locales) for (const key of keys) assert.ok(workflowScreenMessages[locale][key]?.trim(), `${locale}: ${key}`);
});

test('the media workflows state their result, first step and review in every language', () => {
  const source = readFileSync(new URL('../src/services/company/workflowTeams.js', import.meta.url), 'utf8');
  for (const id of ['podcast-studio', 'music-video-forge', 'manga-to-anime']) {
    const line = source.split('\n').find(row => row.trimStart().startsWith(`'${id}':`));
    const texts = [...line.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(match => match[1]).filter(text => text.length > 12 && text !== id);
    assert.ok(texts.length >= 3, id);
    for (const text of texts) for (const locale of locales) assert.ok(smartWorkflowOutcomeMessages[locale][text], `${locale}: ${text}`);
  }
});

test('a task that waits for its owner and a queued production say so in every language', () => {
  for (const text of ['Continue', 'Production Progress', 'Your task is queued. Review any execution request in Review to begin.']) {
    for (const locale of locales) assert.ok(smartWorkflowOutcomeMessages[locale][text], `${locale}: ${text}`);
  }
});

test("a workflow's result is announced in the owner's language, never in English written by the page", () => {
  // The toast that confirms a workflow's result is read by the owner of a French or Japanese team too.
  const page = readFileSync(new URL('../src/components/SmartAgent.vue', import.meta.url), 'utf8');
  const calls = [...page.matchAll(/handleWorkflowResult\('[^']+', \$event, '([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(calls.length >= 4, 'the workflow screens no longer report their results');
  for (const key of calls) {
    assert.match(key, /^smartAgent\.result[A-Z]\w+$/, `a sentence passed instead of a catalog key: ${key}`);
    const name = key.split('.')[1];
    for (const locale of ['en', ...locales]) assert.ok(String(smartAgentMessages[locale]?.smartAgent?.[name] || '').trim(), `${locale}: ${key} is empty`);
    for (const locale of locales) assert.notEqual(smartAgentMessages[locale].smartAgent[name], smartAgentMessages.en.smartAgent[name], `${locale}: ${key} is still in English`);
  }
  assert.match(page, /const handleWorkflowResult = \(workflowId, result, messageKey\) => \{\s*showNotification\(t\(messageKey\), 'success'\);/);
});

test("a Smart Agents notice is a sentence from the catalog; a service's own words go to the console only", async () => {
  // A failed download stop, roster reload or team hire reads in the owner's language; an error's text can hold a path.
  const page = readFileSync(new URL('../src/components/SmartAgent.vue', import.meta.url), 'utf8');
  const { agentScreenMessages } = await import('../src/i18n/screen-agents.js');
  const calls = [...page.matchAll(/showNotification\(([^\n]*?),\s*'(?:success|danger|warning|info)'\)/g)].map((m) => m[1].trim());
  assert.ok(calls.length >= 5, 'the notices moved: update this test');
  for (const argument of calls) {
    assert.match(argument, /^(?:t\(messageKey\)|t\('agentScreen\.\w+'\)|failureText\(error, 'agentScreen\.\w+'\))$/, `a notice written by the page: ${argument}`);
  }
  assert.doesNotMatch(page, /showNotification\([^)]*(?:\.message|`|"[A-Z])/, 'a notice shows an error\'s own words or English');
  const keys = [...calls.join(' ').matchAll(/'agentScreen\.(\w+)'/g), ...page.matchAll(/screenError\('agentScreen\.(\w+)'\)/g)].map((m) => m[1]);
  assert.ok(keys.length >= 5);
  for (const key of keys) {
    for (const locale of ['en', ...locales]) assert.ok(String(agentScreenMessages[locale].agentScreen[key] || '').trim(), `${locale}: agentScreen.${key}`);
    for (const locale of locales) assert.notEqual(agentScreenMessages[locale].agentScreen[key], agentScreenMessages.en.agentScreen[key], `${locale}: agentScreen.${key} is still in English`);
  }
});
