// The shared failure rules the screens import (src/components/skills/serviceError.js), run as written against a
// test's own catalog. Its imports are supplied here: the test's i18n in place of the app's, and the size formatter as
// the app has it. An import this file does not know fails loudly, so a harness never runs the rules half bound.
import { readFileSync } from 'node:fs';
import { spaceSizes } from '../../src/utils/downloadPresentation.js';

const source = readFileSync(new URL('../../src/components/skills/serviceError.js', import.meta.url), 'utf8');
const supplied = { '../../i18n/index.js': ['i18n'], '../../utils/downloadPresentation.js': ['spaceSizes'] };
for (const [, names, from] of source.matchAll(/^import \{([^}]*)\} from ["']([^"']+)["'];?$/gm)) {
  const given = supplied[from];
  if (!given || names.split(',').map(name => name.trim()).some(name => !given.includes(name))) {
    throw new Error(`serviceError.js imports {${names.trim()}} from ${from}: supply it in test/helpers/failure-rules.mjs`);
  }
}
const body = source.replace(/^import[^\n]*\n/gm, '').replace(/^export /gm, '');
const exported = [...source.matchAll(/^export (?:const|function|async function) (\w+)/gm)].map(match => match[1]);

/** Every rule serviceError.js exports, with `i18n` as the test's catalog. */
export function failureRules(i18n) {
  return new Function('i18n', 'spaceSizes', `${body}; return { ${exported.join(', ')} };`)(i18n, spaceSizes);
}
