import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workflowScreenMessages } from '../src/i18n/workflow-screens.js';
import { smartWorkflowOutcomeMessages } from '../src/i18n/smartWorkflowOutcomeMessages.js';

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
