import { i18n } from '../i18n/index.js';
import { MINIMUM_COMPANION_AGE, MAXIMUM_COMPANION_AGE } from '../skills/flagship.js';

// The catalog's words for each rule checkCompanion and validateCompanionAge name, in the reader's language: the
// creator and an import say why a companion was not kept in the same words, never the rules' English.
export const COMPANION_RULES = Object.freeze({
  notCompanion: 'agentScreen.ruleNotCompanion',
  notHuman: 'agentScreen.ruleNotHuman',
  ageRange: 'agentScreen.ruleAgeRange',
  minorWords: 'agentScreen.ruleMinorWords',
  minorAge: 'agentScreen.ruleMinorAge',
});
/** Why a companion was not kept, from a verdict of checkCompanion or validateCompanionAge. */
export function companionRuleText(verdict) {
  return i18n.t(COMPANION_RULES[verdict?.code] || COMPANION_RULES.minorWords, { min: MINIMUM_COMPANION_AGE, max: MAXIMUM_COMPANION_AGE });
}
