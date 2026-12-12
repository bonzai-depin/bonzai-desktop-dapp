#!/usr/bin/env node

/**
 * BonzAI — Build llama.cpp RPC binaries from upstream source
 *
 * Clones llama.cpp directly from the official GitHub repo and compiles
 * rpc-server and llama-server with GGML_RPC=ON + platform GPU backend.
 *
 * Why upstream instead of node-llama-cpp's bundled snapshot:
 * the bundle pins to whichever commit node-llama-cpp shipped (currently
 * b8179) which lags weeks behind. New model architectures (e.g. gemma4)
 * land on master before they reach a node-llama-cpp release.
 *
 * Usage:
 *   npm run build:rpc                              # latest master
 *   npm run build:rpc -- --clean                   # force rebuild
 *   npm run build:rpc -- --ref=master              # explicit ref
 *   LLAMA_CPP_REF=b8550 npm run build:rpc -- --clean
 *   BONZAI_LLAMA_PORTABLE=true BONZAI_LLAMA_BACKEND=cuda npm run build:rpc
 *                                                  # Linux release layout: backend
 *                                                  # plugins + shared libraries
 *
 * Output:
 *   bin/{platform}-{arch}/rpc-server
 *   bin/{platform}-{arch}/llama-server
 *   bin/{platform}-{arch}/llama-quantize       (for abliteration GGUF quantization)
 *   bin/{platform}-{arch}/.llama-source.json   (records ref + commit for staleness detection)
 */

import { execFileSync, execSync } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { rpcBuildTarget, selectGpuBackend, buildConfigurationMatches, assertWindowsGpuFiles, portableLinuxFlags, portableLibraryNames, assertLinuxPortableFiles, llamaPatchList, patchesMatch } from "./llama-build-targets.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

// ─────────────────────────────────────────────────────────────────────────────
// Platform detection
// ─────────────────────────────────────────────────────────────────────────────

const PLATFORM = process.platform; // darwin, win32, linux
const ARCH = process.arch;         // arm64, x64

const PLATFORM_KEY = {
  darwin: "macos",
  win32: "windows",
  linux: "linux",
}[PLATFORM] || PLATFORM;

const BIN_DIR = path.join(ROOT, "bin", `${PLATFORM_KEY}-${ARCH}`);
// Opt-in so local Linux builds keep their single-file, host-tuned binaries.
const PORTABLE_LINUX = PLATFORM === "linux" && /^(1|true)$/i.test(process.env.BONZAI_LLAMA_PORTABLE || "");
let selectedBackend = "cpu";
const SOURCE_MARKER = path.join(BIN_DIR, ".llama-source.json");
// BonzAI fixes applied on top of the checked-out llama.cpp (see docs/DESKTOP_RELEASES.md).
const PATCH_DIR = path.join(ROOT, "scripts", "llama-patches");
const PATCHES = llamaPatchList(fs.existsSync(PATCH_DIR) ? fs.readdirSync(PATCH_DIR) : [], name => fs.readFileSync(path.join(PATCH_DIR, name)));
const BUILD_DIR = path.join(os.tmpdir(), "bonzai-llama-rpc-build");
const SRC_DIR = path.join(BUILD_DIR, "llama-src");
const CMAKE_BUILD_DIR = path.join(BUILD_DIR, "build");

// ─────────────────────────────────────────────────────────────────────────────
// Source resolution — clone upstream llama.cpp at the requested ref.
// Default: master (latest). Override with --ref=<branch|tag|sha> or env var.
// ─────────────────────────────────────────────────────────────────────────────

const LLAMA_CPP_REPO = process.env.LLAMA_CPP_REPO || "https://github.com/ggml-org/llama.cpp.git";

function resolveRef(cliArgs) {
  const cliRef = cliArgs.find((a) => a.startsWith("--ref="));
  if (cliRef) return cliRef.slice("--ref=".length);
  return process.env.LLAMA_CPP_REF || "master";
}

function looksLikeSha(ref) {
  return /^[0-9a-f]{7,40}$/i.test(ref);
}

function resolveRemoteSha(ref) {
  if (looksLikeSha(ref)) return ref;
  try {
    const output = execSync(`git ls-remote "${LLAMA_CPP_REPO}" "${ref}" "refs/heads/${ref}" "refs/tags/${ref}"`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    const first = output.split(/\r?\n/).find(Boolean);
    return first?.split(/\s+/)[0] || null;
  } catch (err) {
    console.warn(`  Warning: could not resolve remote sha for '${ref}': ${err.message}`);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// cmake flags per platform
// ─────────────────────────────────────────────────────────────────────────────

function getCmakeFlags() {
  const flags = [
    "-DGGML_RPC=ON",
    "-DCMAKE_BUILD_TYPE=Release",
    "-DLLAMA_BUILD_TESTS=OFF",
    "-DLLAMA_BUILD_EXAMPLES=OFF",
    "-DLLAMA_BUILD_COMMON=ON",
    "-DLLAMA_BUILD_TOOLS=ON",
    "-DLLAMA_BUILD_SERVER=ON",
    "-DLLAMA_BUILD_APP=OFF",
    // BonzAI supplies the UI; do not download/build upstream's separate web app.
    "-DLLAMA_BUILD_UI=OFF",
    "-DLLAMA_USE_PREBUILT_UI=OFF",
    // BonzAI owns HTTPS downloads and serves inference over loopback/P2P.
    // Avoid a runtime dependency on the build host's OpenSSL installation.
    "-DLLAMA_OPENSSL=OFF",
    `-DBUILD_SHARED_LIBS=${PLATFORM === 'win32' || PORTABLE_LINUX ? 'ON' : 'OFF'}`,
    ...portableLinuxFlags(PLATFORM, PORTABLE_LINUX),
  ];

  if (PLATFORM === "darwin") {
    flags.push("-DGGML_METAL=ON");
    flags.push("-DGGML_BLAS=OFF");  // Accelerate BLAS conflicts with RPC — Metal handles everything
    flags.push("-DGGML_OPENMP=OFF"); // Do not depend on Homebrew libomp on users' Macs.
    flags.push("-DGGML_NATIVE=OFF"); // Avoid CMake run-probes hanging on Apple Silicon; Metal is the inference backend.
    // Apple Silicon: use native arch
    if (ARCH === "arm64") {
      flags.push("-DCMAKE_OSX_ARCHITECTURES=arm64");
    }
  } else if (PLATFORM === "linux" || PLATFORM === "win32") {
    if (PLATFORM === 'win32') {
      // Load GPU backends as plugins so a missing GPU driver cannot prevent
      // startup or CPU fallback. Ship the complete DLL set beside the EXEs.
      flags.push('-DGGML_BACKEND_DL=ON', '-DGGML_NATIVE=OFF',
        '-DGGML_OPENMP=OFF', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded');
    }
    // Backend selection priority (whichever toolchain is installed wins):
    //   1. CUDA (NVIDIA, both Linux and Windows — most common discrete GPU path)
    //   2. HIP (AMD ROCm on Linux, also AMD HIP-SDK on Windows)
    //   3. Vulkan (cross-vendor fallback on Linux when neither toolkit
    //      is around — slower than native but covers AMD users without
    //      the ROCm stack and integrated GPUs)
    //   4. CPU-only
    const probe = (cmd) => {
      try { execSync(cmd, { stdio: "ignore" }); return true; }
      catch { return false; }
    };
    const commands = { cuda: 'nvcc --version', hip: 'hipcc --version', vulkan: 'glslc --version' };
    const backend = selectGpuBackend(process.env.BONZAI_LLAMA_BACKEND, name => probe(commands[name]));
    selectedBackend = backend;

    if (backend === 'cuda') {
      flags.push("-DGGML_CUDA=ON");
      if (PORTABLE_LINUX) {
        // Single-GPU desktops do not need NCCL; never pick up a build-host copy.
        flags.push("-DGGML_CUDA_NCCL=OFF");
        // CUDA toolkits before 13.5 bundle a CCCL older than llama.cpp expects.
        if (process.env.BONZAI_LLAMA_CUDA_CCCL_VERSION) {
          flags.push(`-DGGML_CUDA_CCCL_VERSION=${process.env.BONZAI_LLAMA_CUDA_CCCL_VERSION}`);
        }
      }
      console.log("  CUDA detected — enabling GPU acceleration (NVIDIA)");
    } else if (backend === 'hip') {
      flags.push("-DGGML_HIP=ON");
      // RDNA2/3 GPUs use gfx1030/gfx1100/gfx1101/gfx1102. Override via
      // AMDGPU_TARGETS env if your card is older (e.g. gfx900 for Vega).
      const amdgpu = process.env.AMDGPU_TARGETS || "gfx1030;gfx1100;gfx1101;gfx1102";
      flags.push(`-DAMDGPU_TARGETS=${amdgpu}`);
      flags.push("-DCMAKE_C_COMPILER=hipcc");
      flags.push("-DCMAKE_CXX_COMPILER=hipcc");
      console.log(`  HIP detected — enabling GPU acceleration (AMD ROCm, targets=${amdgpu})`);
    } else if (backend === 'vulkan') {
      flags.push("-DGGML_VULKAN=ON");
      console.log("  Vulkan SDK detected — enabling cross-vendor GPU fallback");
    } else {
      console.log("  No GPU toolkit detected — CPU-only build");
    }
  }

  return flags;
}

// ─────────────────────────────────────────────────────────────────────────────
// Build steps
// ─────────────────────────────────────────────────────────────────────────────

function run(cmd, opts = {}) {
  console.log(`  $ ${cmd}`);
  execSync(cmd, { stdio: "inherit", ...opts });
}

function clean() {
  if (fs.existsSync(BUILD_DIR)) {
    console.log(`Cleaning ${BUILD_DIR}`);
    fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  }
}

function cloneSource(ref) {
  console.log(`Cloning llama.cpp from ${LLAMA_CPP_REPO} at ref '${ref}'...`);
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  // GitHub supports shallow fetching the pinned release commit. Avoid cloning
  // years of history merely to make native builds reproducible.
  if (looksLikeSha(ref)) {
    run(`git init "${SRC_DIR}"`);
    run(`git -C "${SRC_DIR}" remote add origin "${LLAMA_CPP_REPO}"`);
    run(`git -C "${SRC_DIR}" fetch --depth 1 origin ${ref}`);
    run(`git -C "${SRC_DIR}" checkout --detach FETCH_HEAD`);
  } else {
    run(`git clone --depth 1 --branch ${ref} "${LLAMA_CPP_REPO}" "${SRC_DIR}"`);
  }

  const headSha = execSync(`git -C "${SRC_DIR}" rev-parse HEAD`, { encoding: "utf8" }).trim();
  console.log(`  Checked out ${ref} → ${headSha.slice(0, 12)}`);

  // A patch that no longer applies stops the build: shipping without it would lose the fix.
  for (const { name } of PATCHES) {
    run(`git -C "${SRC_DIR}" apply --whitespace=nowarn "${path.join(PATCH_DIR, name)}"`);
    console.log(`  Applied ${name}`);
  }

  // Verify the build targets exist in the checked-out tree.
  const rpcSrc = path.join(SRC_DIR, "tools", "rpc", "rpc-server.cpp");
  const serverSrc = path.join(SRC_DIR, "tools", "server", "server.cpp");
  if (!fs.existsSync(rpcSrc)) {
    console.error(`ERROR: rpc-server.cpp not found at ${rpcSrc}`);
    console.error("This llama.cpp ref may not include RPC support.");
    process.exit(1);
  }
  if (!fs.existsSync(serverSrc)) {
    console.error(`ERROR: server.cpp not found at ${serverSrc}`);
    process.exit(1);
  }

  return { ref, sha: headSha, patches: PATCHES };
}

function readSourceMarker() {
  if (!fs.existsSync(SOURCE_MARKER)) return null;
  try {
    return JSON.parse(fs.readFileSync(SOURCE_MARKER, "utf8"));
  } catch {
    return null;
  }
}

function writeSourceMarker(info) {
  fs.mkdirSync(BIN_DIR, { recursive: true });
  fs.writeFileSync(
    SOURCE_MARKER,
    JSON.stringify({ ...info, builtAt: new Date().toISOString() }, null, 2)
  );
}

function configure(flags) {
  console.log("Configuring cmake...");
  fs.mkdirSync(CMAKE_BUILD_DIR, { recursive: true });

  const flagStr = flags.join(" ");
  console.log(`  cmake flags: ${flagStr}`);

  // AMDGPU_TARGETS is a CMake list containing semicolons. Passing it through
  // a shell splits the command and silently drops the source/build paths.
  execFileSync('cmake', [...flags, '-S', SRC_DIR, '-B', CMAKE_BUILD_DIR], { stdio: 'inherit' });
  const cache = fs.readFileSync(path.join(CMAKE_BUILD_DIR, 'CMakeCache.txt'), 'utf8');
  for (const flag of flags.filter(value => /^-DGGML_(VULKAN|CUDA|HIP|METAL|BACKEND_DL|CPU_ALL_VARIANTS)=ON$/.test(value))) {
    const key = flag.slice(2, flag.indexOf('='));
    if (!new RegExp(`^${key}:BOOL=ON$`, 'm').test(cache)) {
      throw new Error(`CMake did not enable requested capability ${key}`);
    }
  }
}

function compile(rpcTarget) {
  const cores = os.cpus().length;
  console.log(`Compiling rpc-server, llama-server, and llama-quantize (${cores} cores)...`);

  // Build only the targets we need
  run(`cmake --build "${CMAKE_BUILD_DIR}" --target ${rpcTarget} --config Release -j ${cores}`);
  run(`cmake --build "${CMAKE_BUILD_DIR}" --target llama-server --config Release -j ${cores}`);
  run(`cmake --build "${CMAKE_BUILD_DIR}" --target llama-quantize --config Release -j ${cores}`);
}

function copyBinaries(rpcTarget) {
  console.log(`Copying binaries to ${BIN_DIR}`);
  fs.mkdirSync(BIN_DIR, { recursive: true });

  const ext = PLATFORM === "win32" ? ".exe" : "";
  // MSVC puts binaries in bin/Release/ (multi-config generator), GCC/Clang in bin/
  const binaries = [
    { name: `rpc-server${ext}`, sourceName: `${rpcTarget}${ext}`, searchDirs: ["bin/Release", "bin", "tools/rpc/Release", "tools/rpc", "."] },
    { name: `llama-server${ext}`, searchDirs: ["bin/Release", "bin", "tools/server/Release", "tools/server", "."] },
    { name: `llama-quantize${ext}`, searchDirs: ["bin/Release", "bin", "tools/quantize/Release", "tools/quantize", "."] },
  ];

  for (const { name, sourceName = name, searchDirs } of binaries) {
    let found = false;
    for (const dir of searchDirs) {
      const src = path.join(CMAKE_BUILD_DIR, dir, sourceName);
      if (fs.existsSync(src)) {
        const dest = path.join(BIN_DIR, name);
        fs.copyFileSync(src, dest);
        if (PLATFORM !== "win32") {
          fs.chmodSync(dest, 0o755);
        }
        const sizeMB = (fs.statSync(dest).size / 1024 / 1024).toFixed(1);
        console.log(`  ${name} (${sizeMB} MB) → ${dest}`);
        found = true;
        break;
      }
    }
    if (!found) {
      console.error(`ERROR: Could not find compiled ${name} in build output`);
      console.error(`Searched in: ${searchDirs.map((d) => path.join(CMAKE_BUILD_DIR, d)).join(", ")}`);
      process.exit(1);
    }
  }

  if (PLATFORM === 'win32') {
    // Never leave stale GPU libraries from another configuration in a package.
    for (const name of fs.readdirSync(BIN_DIR).filter(name => /\.dll$/i.test(name))) {
      fs.unlinkSync(path.join(BIN_DIR, name));
    }
    for (const relative of ['bin', 'bin/Release']) {
      const directory = path.join(CMAKE_BUILD_DIR, relative);
      if (!fs.existsSync(directory)) continue;
      for (const name of fs.readdirSync(directory).filter(name => /\.dll$/i.test(name))) {
        fs.copyFileSync(path.join(directory, name), path.join(BIN_DIR, name));
        console.log(`  ${name} → ${BIN_DIR}`);
      }
    }
    if (process.env.BONZAI_LLAMA_BACKEND === 'vulkan') {
      assertWindowsGpuFiles(fs.readdirSync(BIN_DIR));
    }
  }

  // Never leave stale libraries from another configuration in a package.
  if (PLATFORM === 'linux') {
    for (const name of fs.readdirSync(BIN_DIR).filter(name => /^lib.+\.so(\.\d+)*$/.test(name))) {
      fs.rmSync(path.join(BIN_DIR, name), { force: true });
    }
  }
  if (PORTABLE_LINUX) {
    const directory = path.join(CMAKE_BUILD_DIR, 'bin');
    for (const { source, name } of portableLibraryNames(fs.readdirSync(directory))) {
      // copyFileSync follows the symlink chain to the real library.
      fs.copyFileSync(path.join(directory, source), path.join(BIN_DIR, name));
      console.log(`  ${name} → ${BIN_DIR}`);
    }
    assertLinuxPortableFiles(fs.readdirSync(BIN_DIR), selectedBackend);
  }

  const converter = path.join(SRC_DIR, "convert_hf_to_gguf.py");
  if (!fs.existsSync(converter)) {
    console.error(`ERROR: llama.cpp converter not found at ${converter}`);
    process.exit(1);
  }
  const converterDir = path.join(ROOT, "src", "server", "scripts");
  fs.mkdirSync(converterDir, { recursive: true });
  fs.copyFileSync(converter, path.join(converterDir, "convert_hf_to_gguf.py"));
  for (const name of ['conversion', 'gguf-py']) {
    fs.cpSync(path.join(SRC_DIR, name), path.join(converterDir, name), { recursive: true });
  }
  console.log(`  convert_hf_to_gguf.py and conversion modules → ${converterDir}`);
}

function verify() {
  console.log("Verifying binaries...");
  const ext = PLATFORM === "win32" ? ".exe" : "";
  if (PLATFORM === 'win32' && process.env.BONZAI_LLAMA_BACKEND === 'vulkan') {
    assertWindowsGpuFiles(fs.readdirSync(BIN_DIR));
  }
  if (PORTABLE_LINUX) {
    assertLinuxPortableFiles(fs.readdirSync(BIN_DIR), selectedBackend);
    // Executables must resolve every linked library from their own directory
    // or the base system — never from the build tree or a GPU toolkit.
    for (const name of ['rpc-server', 'llama-server', 'llama-quantize']) {
      const resolved = execFileSync('ldd', [path.join(BIN_DIR, name)], { encoding: 'utf8' });
      if (/not found/.test(resolved) || /lib(cuda|cudart|cublas)/.test(resolved)) {
        throw new Error(`${name} has unresolved or GPU-toolkit link dependencies:\n${resolved}`);
      }
    }
  }

  for (const name of [`rpc-server${ext}`, `llama-server${ext}`, `llama-quantize${ext}`]) {
    const binPath = path.join(BIN_DIR, name);
    if (!fs.existsSync(binPath)) {
      console.error(`ERROR: ${binPath} not found`);
      process.exit(1);
    }

    const stat = fs.statSync(binPath);
    if (stat.size === 0) {
      console.error(`ERROR: ${binPath} is empty`);
      process.exit(1);
    }
    if (PLATFORM !== "win32") {
      const isExecutable = (stat.mode & 0o111) !== 0;
      if (!isExecutable) {
        console.error(`ERROR: ${binPath} is not executable`);
        process.exit(1);
      }
    }
    console.log(`  ✓ ${name}`);
  }
  const converter = path.join(ROOT, "src", "server", "scripts", "convert_hf_to_gguf.py");
  if (!fs.existsSync(converter) || fs.statSync(converter).size === 0) {
    console.error("ERROR: packaged HF-to-GGUF converter is missing");
    process.exit(1);
  }
  console.log("  ✓ convert_hf_to_gguf.py");
  // A nonempty executable can still fail on launch because of missing libraries.
  execFileSync(path.join(BIN_DIR, `llama-server${ext}`), ['--version'], {
    stdio: 'inherit', timeout: 30000,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const shouldClean = args.includes("--clean");
const requestedRef = resolveRef(args);
const requestedSha = resolveRemoteSha(requestedRef);
const cmakeFlags = getCmakeFlags();

console.log("╔══════════════════════════════════════════════════════════════╗");
console.log("║  BonzAI — Build llama.cpp RPC binaries                     ║");
console.log("╚══════════════════════════════════════════════════════════════╝");
console.log(`Platform: ${PLATFORM_KEY}-${ARCH}`);
console.log(`Source:   ${LLAMA_CPP_REPO} @ ${requestedRef}`);
if (requestedSha) console.log(`Remote:   ${requestedSha.slice(0, 12)}`);
console.log(`Output:   ${BIN_DIR}`);
console.log();

if (shouldClean) clean();

// Skip if binaries already exist AND were built from the same ref. A ref
// change forces a rebuild even without --clean, so users get gemma4 (or
// whatever they bumped to) without manually remembering --clean.
const ext = PLATFORM === "win32" ? ".exe" : "";
const rpcBin = path.join(BIN_DIR, `rpc-server${ext}`);
const serverBin = path.join(BIN_DIR, `llama-server${ext}`);
const quantizeBin = path.join(BIN_DIR, `llama-quantize${ext}`);
const converterScript = path.join(ROOT, "src", "server", "scripts", "convert_hf_to_gguf.py");
const prevMarker = readSourceMarker();
const refMatches = prevMarker && prevMarker.ref === requestedRef;
const shaMatches = requestedSha && prevMarker?.sha === requestedSha;
const sourceMatches = requestedSha ? shaMatches : refMatches;
const configurationMatches = buildConfigurationMatches(prevMarker, cmakeFlags) && patchesMatch(prevMarker, PATCHES);

if (fs.existsSync(rpcBin) && fs.existsSync(serverBin) && fs.existsSync(quantizeBin) && fs.existsSync(converterScript) && fs.existsSync(path.join(path.dirname(converterScript), "conversion", "__init__.py")) && !shouldClean && sourceMatches && configurationMatches) {
  verify();
  console.log(`Binaries already built from ref '${requestedRef}' (${prevMarker.sha?.slice(0, 12)}).`);
  console.log("Use --clean to force a rebuild, or change --ref to bump the source.");
  console.log(`  ${rpcBin}`);
  console.log(`  ${serverBin}`);
  console.log(`  ${quantizeBin}`);
  process.exit(0);
}

if (fs.existsSync(rpcBin) && fs.existsSync(serverBin) && !sourceMatches) {
  console.log(
    `Existing binaries were built from '${prevMarker?.ref ?? "unknown"}' ` +
    `(${prevMarker?.sha?.slice(0, 12) ?? "unknown"}); requested '${requestedRef}'` +
    `${requestedSha ? ` (${requestedSha.slice(0, 12)})` : ""}. Rebuilding.`
  );
}

try {
  if (fs.existsSync(BUILD_DIR)) clean();
  const sourceInfo = cloneSource(requestedRef);
  const rpcTarget = rpcBuildTarget(fs.readFileSync(path.join(SRC_DIR, 'tools/rpc/CMakeLists.txt'), 'utf8'));
  configure(cmakeFlags);
  compile(rpcTarget);
  copyBinaries(rpcTarget);
  verify();
  writeSourceMarker({ ...sourceInfo, cmakeFlags });

  console.log();
  console.log("Build complete.");
  console.log(`  rpc-server:     ${path.join(BIN_DIR, `rpc-server${ext}`)}`);
  console.log(`  llama-server:   ${path.join(BIN_DIR, `llama-server${ext}`)}`);
  console.log(`  llama-quantize: ${path.join(BIN_DIR, `llama-quantize${ext}`)}`);
  console.log(`  converter:      ${path.join(ROOT, "src", "server", "scripts", "convert_hf_to_gguf.py")}`);
  console.log(`  source ref:     ${sourceInfo.ref} (${sourceInfo.sha.slice(0, 12)})`);
} finally {
  // Clean up temp build dir
  if (fs.existsSync(BUILD_DIR)) {
    fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  }
}
