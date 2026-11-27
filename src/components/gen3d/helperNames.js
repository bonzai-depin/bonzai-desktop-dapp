import { parse } from 'acorn';
import { fullAncestor } from 'acorn-walk';

// Generated code runs inside a wrapper that already declares the engine
// namespaces. A model that writes `const W = 1.2, D = 0.8, H = 0.6` for a
// width, depth and height therefore fails to load ("Identifier 'H' has already
// been declared"), and a whole build is lost to a naming accident. The model's
// own value is renamed instead; its calls into the namespace keep working.

export const HELPER_NAMES = Object.freeze(['H', 'helpers', 'MAT', 'TEX', 'SHADER', 'FLUID', 'P', 'CELESTIAL', 'FX', 'GAME', 'THREE', 'CANNON', 'physics']);

const isMath = node => node?.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'Math';
const numeric = node => !!node && ((node.type === 'Literal' && typeof node.value === 'number') || isMath(node)
  || (node.type === 'UnaryExpression' && numeric(node.argument)) || (node.type === 'BinaryExpression' && node.operator !== 'in' && node.operator !== 'instanceof'));
// `const H = helpers`, `const MAT = params.MAT`, `const H = await import(...)` and
// `const P = {}` re-acquire the namespace; the caller drops those lines.
const ownValue = node => !!node && (numeric(node) || node.type === 'Literal' || node.type === 'TemplateLiteral' || node.type === 'ArrayExpression'
  || node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || (node.type === 'ObjectExpression' && node.properties.length > 0));

/**
 * Renames top-level values that take an engine namespace's name.
 * A number keeps the namespace usable: after `const H = 0.6`, `H / 2` is the
 * model's height while `H.roundedBox(...)` is still the helper library.
 * Returns the code unchanged when nothing collides or it does not parse.
 */
export function renameShadowedHelpers(code, names = HELPER_NAMES) {
  if (typeof code !== 'string' || !new RegExp(`\\b(?:${names.join('|')})\\b\\s*(?:=[^=>]|\\()`).test(code)) return code;
  let ast;
  try { ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }); }
  catch { return code; }

  const shadowed = new Map();
  for (const statement of ast.body) {
    if (statement.type === 'VariableDeclaration') {
      for (const declarator of statement.declarations) {
        if (declarator.id.type === 'Identifier' && names.includes(declarator.id.name) && ownValue(declarator.init)) shadowed.set(declarator.id.name, numeric(declarator.init));
      }
    } else if ((statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') && names.includes(statement.id?.name)) {
      shadowed.set(statement.id.name, false);
    }
  }
  if (!shadowed.size) return code;

  const renamed = new Map([...shadowed.keys()].map(name => {
    let next = `${name}_`;
    while (new RegExp(`\\b${next}\\b`).test(code)) next += '_';
    return [name, next];
  }));
  const edits = [];
  fullAncestor(ast, (node, _state, ancestors) => {
    if (node.type !== 'Identifier' || !shadowed.has(node.name)) return;
    const parent = ancestors[ancestors.length - 2], above = ancestors[ancestors.length - 3];
    if (parent?.type === 'MemberExpression' && parent.object === node && shadowed.get(node.name)) return;
    // `{ H }` must keep its property name: it becomes `{ H: H_ }`.
    const property = parent?.type === 'Property' ? parent : parent?.type === 'AssignmentPattern' && above?.type === 'Property' ? above : null;
    const shorthand = property?.shorthand && property.key.start === node.start;
    edits.push({ start: node.start, end: node.end, text: shorthand ? `${node.name}: ${renamed.get(node.name)}` : renamed.get(node.name) });
  });
  let out = code;
  for (const edit of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}
