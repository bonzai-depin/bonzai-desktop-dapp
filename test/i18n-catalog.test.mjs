import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { isSafeCatalogPhrase, translationIssue } from '../src/i18n/catalogQuality.js'
import { reviewedCatalogOverrides } from '../src/i18n/reviewed-catalog.js'

const catalog = JSON.parse(fs.readFileSync(new URL('../src/i18n/generated-ui.json', import.meta.url)))

test('catalogs reject executable Vue copy rather than translating expressions', () => {
  for (const expression of [
    "i18n.t('common.refresh')", "i18n.t ('common.refresh')", "$t('auth.connectWallet')",
    "isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'", 'ready ? label : fallback',
    "bonzaiRevenueRouterService.isConfigured() ? 'Register route' : 'Unavailable'",
    'cellValue(row[col])', 'new Date(row.timestamp * 1000).toISOString()', 'row.status',
    '`${model.name} is ready`', 'first && second', 'value === null', 'const name = value', 'return value',
  ]) assert.equal(isSafeCatalogPhrase(expression), false, expression)
})

test('ordinary UI prose and technical units are retained', () => {
  for (const phrase of ['Channel Slug', 'Upload', '0.005 ETH (~$10)', 'No model loaded (download one first)', 'Is this ready? Retry: yes', 'Describe the image…', 'Describe what you want and let AI fill in the details', 'These endpoints should return verifiable data']) {
    assert.equal(isSafeCatalogPhrase(phrase), true, phrase)
  }
})

test('all six translations reject copied English prose, with exact brand exceptions', () => {
  for (const locale of ['zh', 'ko', 'ja', 'es', 'fr', 'ru']) {
    assert.equal(translationIssue('Download failed · retry available', 'Download failed · retry available', locale), 'untranslated English prose')
    assert.equal(translationIssue('Microsoft Visual Studio Code', 'Microsoft Visual Studio Code', locale), null)
    assert.equal(translationIssue('Open Microsoft Visual Studio Code now', 'Open Microsoft Visual Studio Code now', locale), 'untranslated English prose')
  }
})

test('reviewed French corrections cannot silently regress to literal mistranslations', () => {
  assert.equal(catalog.fr['Asset Floors'], 'Prix planchers des actifs')
  assert.equal(catalog.fr['Channel Slug'], 'Identifiant du canal')
  assert.equal(catalog.fr.Upload, 'Importer')
  assert.equal(catalog.fr['Unique Viewers'], 'Spectateurs uniques')
  for (const [locale, corrections] of Object.entries(reviewedCatalogOverrides)) {
    for (const [source, expected] of Object.entries(corrections)) {
      if (source in catalog.en) assert.equal(catalog[locale][source], expected)
    }
  }
})

test('generated locales share safe keys and contain no flagged untranslated prose', () => {
  const sourcePhrases = Object.keys(catalog.en)
  for (const [locale, phrases] of Object.entries(catalog)) {
    assert.deepEqual(Object.keys(phrases), sourcePhrases)
    for (const source of sourcePhrases) assert.equal(translationIssue(source, phrases[source], locale), null, `${locale}: ${source}`)
  }
})

// What a Roleplay companion is doing while a reply is made reaches the owner as a status. The run says it as an English
// sentence for any caller and, beside it, a key of the Roleplay catalog with its values, which the view says in the
// owner's language. A status added without its key would reach every owner in English.
test('every status the roleplay run reports carries a Roleplay catalog key the catalog holds', async () => {
  const { roleplayChatMessages } = await import('../src/i18n/roleplay-chat.js')
  const held = new Set(Object.keys(roleplayChatMessages.en.roleplayChat))
  const source = fs.readFileSync(new URL('../src/skills/flagship.js', import.meta.url), 'utf8')
  const run = source.slice(source.indexOf('    async executeMessage('), source.indexOf('    async generateCompanion('))
  const media = source.slice(source.indexOf('async function regenerateMessageMedia('), source.indexOf('async function regenerateMessageMedia(') + 6000)
  // The scenario creator's steps, which the view shows while a scenario is written.
  const scenarioStart = source.indexOf('    async generateScenarioProgressive(')
  const scenario = source.slice(scenarioStart, source.indexOf('    regenerateMessageMedia,', scenarioStart))
  const callsIn = (text, opener) => {
    const calls = []
    for (let at = text.indexOf(opener); at !== -1; at = text.indexOf(opener, at + 1)) {
      let depth = 0
      for (let end = at + opener.indexOf('('); end < text.length; end += 1) {
        if (text[end] === '(' || text[end] === '{') depth += 1
        if (text[end] === ')' || text[end] === '}') depth -= 1
        if (depth === 0) { calls.push(text.slice(at, end + 1)); break }
      }
    }
    return calls
  }
  const statuses = [
    ...callsIn(run, 'updateStatus?.('),
    ...callsIn(run, 'onProgress?.({type:"media-status"').map((call) => call.replace(/^onProgress\?\.\(/, '')),
    ...callsIn(media, 'onProgress?.({').filter((call) => /type: "status"/.test(call)),
    ...callsIn(scenario, 'onProgress?.({'),
    ...callsIn(scenario, 'updateStatus?.('),
  ]
  assert.ok(statuses.length >= 31, `the run's and the scenario creator's statuses are found (${statuses.length})`)
  for (const call of statuses) {
    const keys = [...call.matchAll(/key\s*:\s*(?:[^"?]*\?\s*)?"([A-Za-z0-9]+)"(?:\s*:\s*"([A-Za-z0-9]+)")?/g)].flatMap((match) => match.slice(1).filter(Boolean))
    assert.ok(keys.length, `a status without its key: ${call.replace(/\s+/g, ' ').slice(0, 120)}`)
    for (const key of keys) assert.ok(held.has(key), `${key} is not in the Roleplay catalog`)
  }
})

test('the built-in Roleplay scenarios read in every language, and their English is the scenarios’ own text', async () => {
  // They are product copy, so the owner reads them in their language; the owner's own scenarios stay as written.
  const { DEFAULT_SCENARIOS } = await import('../src/skills/flagship.js')
  const { roleplayScenarioMessages, builtInScenarioIds } = await import('../src/i18n/roleplay-scenarios.js')
  assert.deepEqual(builtInScenarioIds, DEFAULT_SCENARIOS.map((scene) => scene.id), 'one entry for each built-in scenario, in its order')
  for (const scene of DEFAULT_SCENARIOS) {
    const en = roleplayScenarioMessages.en.roleplayScenarios[scene.id]
    // A relationship journey turns the first three activities and the first two story hooks into quests.
    const [activity0, activity1, activity2] = scene.metadata.activities
    const [hook0, hook1] = scene.metadata.narrativeHooks
    assert.deepEqual(en, { name: scene.name, description: scene.description, mood: scene.mood, activity0, activity1, activity2, hook0, hook1 }, scene.id)
    const moods = scene.mood.split(',').length
    for (const [locale, { roleplayScenarios }] of Object.entries(roleplayScenarioMessages)) {
      const copy = roleplayScenarios[scene.id]
      for (const field of Object.keys(en)) assert.ok(copy[field]?.trim(), `${locale} ${scene.id} ${field}`)
      if (locale !== 'en') for (const field of ['description', 'hook0', 'hook1']) assert.notEqual(copy[field], en[field], `${locale} ${scene.id} ${field} is translated`)
      // The card cycles through the moods one by one: each language lists as many.
      assert.equal(copy.mood.split(/[,，、]/).filter((mood) => mood.trim()).length, moods, `${locale} ${scene.id} moods`)
    }
  }
})
