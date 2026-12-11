import { readFile } from 'node:fs/promises';
import { init, parse } from 'es-module-lexer';

// A stand-in for one of the app's modules in a browser test, with every export the module has, read from its source
// with the parser Vite uses: the test's own stand-ins where it gives them, and for each of the rest a function that
// says it was not stood in for. An export added to the module is never missing from its stand-in, where it would stop
// the page loading ("does not provide an export named …") in whichever run first loads a module that imports it.
export async function moduleStub(path, body) {
  await init;
  const source = await readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
  const names = (code) => parse(code)[1].map((entry) => entry.n);
  const given = new Set(names(body));
  const rest = names(source).filter((name) => !given.has(name));
  return [body, ...rest.map((name) => name === 'default'
    ? 'export default undefined;'
    : `export const ${name} = () => { throw new Error(${JSON.stringify(`${path}: ${name} is not stood in for in this test`)}); };`)].join('\n');
}

/** The names a module exports, read from its source. */
export async function moduleExports(path) {
  await init;
  return parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8'))[1].map((entry) => entry.n);
}
