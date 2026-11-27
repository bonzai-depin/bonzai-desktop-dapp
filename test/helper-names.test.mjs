import test from 'node:test';
import assert from 'node:assert/strict';
import { renameShadowedHelpers, HELPER_NAMES } from '../src/components/gen3d/helperNames.js';

// The build wrapper declares these names; a second top-level declaration is a load error.
const loads = code => { new Function(...HELPER_NAMES, 'root', `"use strict";${code}`); return true; };
const run = (code, scope = {}) => new Function(...HELPER_NAMES, `"use strict";${code}`)(...HELPER_NAMES.map(name => scope[name]));

test('a height named H no longer costs the whole build', () => {
  const source = `const W = 1.2, D = 0.8, H = 0.6;
const lid = H.roundedBox(W, H * 0.2, D);
const dims = { W, H };
return { lid, top: H / 2, dims };`;
  assert.throws(() => loads(source), /already been declared/);
  const fixed = renameShadowedHelpers(source);
  assert.ok(loads(fixed));
  const result = run(fixed, { H: { roundedBox: (...size) => size } });
  assert.deepEqual(result.lid, [1.2, 0.6 * 0.2, 0.8], 'H.roundedBox is still the helper library and receives the model\'s height');
  assert.equal(result.top, 0.3);
  assert.deepEqual(result.dims, { W: 1.2, H: 0.6 }, 'property names are untouched');
});

test('an object, array or function that takes a namespace name is renamed everywhere it is used', () => {
  const params = renameShadowedHelpers('const P = { w: 2, h: 3 };\nreturn H.box(P.w, P.h);');
  assert.deepEqual(run(params, { H: { box: (...size) => size } }), [2, 3]);
  const points = renameShadowedHelpers('function P(x, y) { return [x, y]; }\nreturn [P(0, 1), P(2, 3)];');
  assert.deepEqual(run(points), [[0, 1], [2, 3]]);
  assert.equal(run(renameShadowedHelpers('const H_ = 2, H = 1;\nreturn H + H_ * 10;')), 21, 'the new name never collides with an existing one');
});

test('code that only re-acquires or uses the namespaces is returned untouched', () => {
  for (const source of [
    'const H = helpers;\nconst MAT = params.MAT;\nroot.add(H.box(1, 1, 1));',
    'const body = H.box(1, 2, 3);\nfor (let i = 0; i < 3; i++) { const P = i * 2; root.add(body); }',
    'const mat = await MAT.scanned("wood");\nroot.add(new THREE.Mesh(H.bevelBox(1, 1, 1, .02), mat));',
    'const H = 0.6;\nthis is not javascript {{{',
    'const label = "H = 0.6"; // H = height',
  ]) assert.equal(renameShadowedHelpers(source), source);
});
