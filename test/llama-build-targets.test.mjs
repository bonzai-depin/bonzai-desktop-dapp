import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { rpcBuildTarget, selectGpuBackend, buildConfigurationMatches, assertWindowsGpuFiles,
  portableLinuxFlags, portableLibraryNames, assertLinuxPortableFiles, llamaPatchList, patchesMatch } from '../scripts/llama-build-targets.mjs';

test('recognizes legacy and renamed upstream RPC build targets', () => {
  assert.equal(rpcBuildTarget('set(TARGET rpc-server)\nadd_executable(${TARGET} rpc-server.cpp)'), 'rpc-server');
  assert.equal(rpcBuildTarget('set(TARGET ggml-rpc-server)\nadd_executable(${TARGET} rpc-server.cpp)'), 'ggml-rpc-server');
  assert.equal(rpcBuildTarget('set( TARGET "ggml-rpc-server" )'), 'ggml-rpc-server');
  assert.throws(() => rpcBuildTarget('set(TARGET unexpected-server)'), /Unrecognized/);
});

test('release builds honor their GPU backend and never silently fall back to CPU', () => {
  assert.equal(selectGpuBackend('vulkan', () => true), 'vulkan');
  assert.equal(selectGpuBackend(undefined, name => name === 'hip'), 'hip');
  assert.equal(selectGpuBackend(undefined, () => false), 'cpu');
  assert.throws(() => selectGpuBackend('vulkan', () => false), /unavailable/);
  assert.throws(() => selectGpuBackend('unknown', () => true), /Unsupported/);
});

test('a cached CPU or legacy build cannot satisfy a GPU build request', () => {
  const flags = ['-DGGML_VULKAN=ON', '-DGGML_BACKEND_DL=ON'];
  assert.equal(buildConfigurationMatches({ cmakeFlags: flags }, flags), true);
  assert.equal(buildConfigurationMatches({ cmakeFlags: ['-DGGML_VULKAN=OFF'] }, flags), false);
  assert.equal(buildConfigurationMatches({ sha: 'same-source' }, flags), false);
});

test('Windows packages include GPU acceleration and every native fallback dependency', () => {
  const files = ['llama-server.exe', 'rpc-server.exe', 'llama-quantize.exe', 'llama.dll',
    'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'ggml-rpc.dll', 'ggml-vulkan.dll'];
  assert.doesNotThrow(() => assertWindowsGpuFiles(files));
  for (const missing of files) {
    assert.throws(() => assertWindowsGpuFiles(files.filter(name => name !== missing)), /missing/);
  }
});

test('portable Linux builds load backends as plugins and are not tuned to the build host', () => {
  const flags = portableLinuxFlags('linux', true);
  for (const flag of ['-DGGML_BACKEND_DL=ON', '-DGGML_NATIVE=OFF', '-DGGML_CPU_ALL_VARIANTS=ON', '-DCMAKE_INSTALL_RPATH=$ORIGIN']) {
    assert.ok(flags.includes(flag), flag);
  }
  // Local builds and other platforms keep their existing single-file layout.
  assert.deepEqual(portableLinuxFlags('linux', false), []);
  assert.deepEqual(portableLinuxFlags('darwin', true), []);
  assert.deepEqual(portableLinuxFlags('win32', true), []);
});

test('each Linux library ships once under the name its consumer opens', () => {
  const built = ['llama-server', 'libllama.so', 'libllama.so.0', 'libllama.so.0.0.1234',
    'libggml-base.so', 'libggml-base.so.0', 'libggml-base.so.0.9.4',
    'libggml-cuda.so', 'libggml-cuda.so.0', 'libggml-cuda.so.0.9.4',
    'libggml-cpu-armv8.2_1.so', 'libmtmd.so'];
  assert.deepEqual(portableLibraryNames(built), [
    { source: 'libggml-base.so', name: 'libggml-base.so.0' },      // linked by SONAME
    { source: 'libggml-cpu-armv8.2_1.so', name: 'libggml-cpu-armv8.2_1.so' },
    { source: 'libggml-cuda.so', name: 'libggml-cuda.so' },        // discovered by scan
    { source: 'libllama.so', name: 'libllama.so.0' },
    { source: 'libmtmd.so', name: 'libmtmd.so' },
  ]);
});

test('ARM64 CUDA packages keep GPU acceleration, RPC pooling and a CPU fallback', () => {
  const files = ['llama-server', 'rpc-server', 'llama-quantize', 'libllama.so.0', 'libggml.so.0',
    'libggml-base.so.0', 'libggml-rpc.so', 'libggml-cuda.so', 'libggml-cpu-armv8.0_1.so'];
  assert.doesNotThrow(() => assertLinuxPortableFiles(files, 'cuda'));
  for (const missing of files) {
    assert.throws(() => assertLinuxPortableFiles(files.filter(name => name !== missing), 'cuda'), /missing/);
  }
  assert.doesNotThrow(() => assertLinuxPortableFiles(files.filter(name => name !== 'libggml-cuda.so'), 'cpu'));
});

test('binaries built without the current llama.cpp patches are rebuilt', () => {
  const files = { 'b.patch': 'second', 'a.patch': 'first', 'README.md': 'notes' };
  const patches = llamaPatchList(Object.keys(files), name => files[name]);
  assert.deepEqual(patches.map(entry => entry.name), ['a.patch', 'b.patch'], 'applied in name order, patches only');
  assert.equal(patchesMatch({ patches }, patches), true);
  assert.equal(patchesMatch({}, patches), false, 'a build from before the patches existed');
  const edited = llamaPatchList(Object.keys(files), name => name === 'a.patch' ? 'first, revised' : files[name]);
  assert.equal(patchesMatch({ patches }, edited), false, 'a revised patch');
  assert.equal(patchesMatch({}, []), true, 'no patches, nothing to match');
});

test('release builds use the llama.cpp commit the patches are written for, which the Mac binary was built from', () => {
  // A patch made for one commit may not apply to another, and the build stops when one does not.
  const marker = JSON.parse(readFileSync(new URL('../bin/macos-arm64/.llama-source.json', import.meta.url), 'utf8'));
  const workflows = readdirSync(new URL('../.github/workflows/', import.meta.url)).filter(name => /\.ya?ml$/.test(name));
  const pins = workflows.flatMap(name => [...readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')
    .matchAll(/LLAMA_CPP_REF:\s*([0-9a-f]{40})/g)].map(match => ({ name, sha: match[1] })));
  assert.ok(pins.length >= 4, 'macOS, Windows, Linux and Linux ARM64 releases pin llama.cpp');
  for (const pin of pins) assert.equal(pin.sha, marker.sha, pin.name);
  const patchDir = new URL('../scripts/llama-patches/', import.meta.url);
  const patches = llamaPatchList(readdirSync(patchDir), name => readFileSync(new URL(name, patchDir)));
  assert.ok(patchesMatch(marker, patches), 'the bundled Mac binary carries every current patch');
});
