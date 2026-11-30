// The check the browser suites run on compiled shaders (test/helpers/shader-branches.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { starved } from './helpers/shader-branches.mjs';

test('a value worked out only where it rains, and read where it is dry, is found', () => {
  // What the rain's nodes compiled to before the normal was worked out ahead of the branch.
  assert.deepEqual(starved(`
    // flow
    nodeVar0 = vec2<f32>( 0.0, 0.0 );
    if ( ( ( object.nodeUniform1.x + object.nodeUniform1.y ) > 0.002 ) ) {
      normalWorldGeometry = normalize( v_normalWorldGeometry );
      nodeVar0 = vec2<f32>( normalWorldGeometry.y, 0.0 );
    }
    Roughness = mix( 0.42, 0.2, smoothstep( 0.2, 0.8, normalWorldGeometry.y ) ) + nodeVar0.x;
  `), ['normalWorldGeometry']);
});

test('what every path assigns, what stays inside its branch, and what is assigned before it are left alone', () => {
  assert.deepEqual(starved(`
    // flow
    normalWorldGeometry = normalize( v_normalWorldGeometry );
    nodeVar0 = vec2<f32>( 0.0 );
    if ( wet > 0.002 ) {
      nodeVar1 = textureSample( kept, kept_sampler, at );
      nodeVar0 = vec2<f32>( nodeVar1.w * normalWorldGeometry.y );
    }
    if ( up > 0.25 ) {
      nodeVar2 = high;
    } else {
      if ( up > -0.05 ) {
        nodeVar3 = middle;
      } else {
        nodeVar3 = low;
      }
      nodeVar2 = nodeVar3;
    }
    DiffuseColor = vec4<f32>( nodeVar2 * nodeVar0.x, 1.0 );
    DiffuseColor.w = 1.0;
  `), []);
});

test('an if with no else does not count as every path, nor does a chain that ends on a condition', () => {
  const found = starved(`
    // flow
    if ( a ) {
      first = 1.0;
    }
    if ( b ) {
      second = 1.0;
    } else if ( c ) {
      second = 2.0;
    }
    outgoing = first + second;
  `);
  assert.deepEqual(found.sort(), ['first', 'second']);
  // Only the last flow of a shader is its main body; nothing before it is read as one.
  assert.deepEqual(starved('fn helper() {\n  if ( a ) {\n    x = 1.0;\n  }\n  y = x;\n}\n// flow\n  z = 1.0;'), []);
});
